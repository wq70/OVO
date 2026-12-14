(function () {
    'use strict';

    const HANDSHAKE_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
    const CURRENT_VERSION = '2026-07-28';
    const CLIENT_INFO = { name: 'OVO MCP', version: '2.0.0' };
    const TERMUX_PREFERRED_VERSION = '2025-06-18';
    const TERMUX_HANDSHAKE_VERSIONS = [
        TERMUX_PREFERRED_VERSION,
        ...HANDSHAKE_VERSIONS.filter(version => version !== TERMUX_PREFERRED_VERSION)
    ];
    const BLOCKED_HEADERS = new Set([
        'host', 'origin', 'cookie', 'content-length', 'accept', 'content-type',
        'authorization', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id'
    ]);

    function uid(prefix) {
        const random = window.crypto && typeof window.crypto.randomUUID === 'function'
            ? window.crypto.randomUUID()
            : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
        return `${prefix}_${random}`;
    }

    function timeoutError(ms) {
        const error = new Error(`连接超时（${Math.round(ms / 1000)} 秒）`);
        error.name = 'McpTimeoutError';
        return error;
    }

    function normalizeHeaders(value) {
        if (!value) return {};
        const source = typeof value === 'string' ? JSON.parse(value) : value;
        if (!source || Array.isArray(source) || typeof source !== 'object') {
            throw new Error('附加 Headers 必须是 JSON 对象。');
        }
        const output = {};
        Object.entries(source).forEach(([name, headerValue]) => {
            const normalized = String(name).trim();
            if (!normalized || BLOCKED_HEADERS.has(normalized.toLowerCase())) {
                throw new Error(`不允许覆盖请求头 ${normalized || '(空名称)'}。`);
            }
            if (typeof headerValue !== 'string') throw new Error(`请求头 ${normalized} 的值必须是字符串。`);
            output[normalized] = headerValue;
        });
        return output;
    }

    function buildHeaders(connection, secret, initialized, options) {
        const headers = {
            Accept: 'application/json, text/event-stream',
            'Content-Type': 'application/json',
            ...normalizeHeaders(connection.customHeaders)
        };
        if (['bearer', 'oauth'].includes(connection.authType) && secret) headers.Authorization = `Bearer ${secret}`;
        if (['api_key', 'custom', 'header'].includes(connection.authType) && connection.headerName && secret) {
            headers[connection.headerName] = secret;
        }
        if (initialized && connection.protocolVersion) headers['MCP-Protocol-Version'] = connection.protocolVersion;
        if (initialized && connection.sessionId) headers['Mcp-Session-Id'] = connection.sessionId;
        if (connection.pairingCode) headers['X-MCP-Pairing-Code'] = connection.pairingCode;
        if (options && options.lastEventId) headers['Last-Event-ID'] = options.lastEventId;
        return headers;
    }

    function parseSseEvents(text) {
        const events = [];
        String(text || '').split(/\r?\n\r?\n/).forEach(block => {
            if (!block.trim()) return;
            let id = '';
            let event = 'message';
            const data = [];
            block.split(/\r?\n/).forEach(line => {
                if (line.startsWith('id:')) id = line.slice(3).trim();
                else if (line.startsWith('event:')) event = line.slice(6).trim();
                else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
            });
            if (!data.length) return;
            let payload = data.join('\n');
            try { payload = JSON.parse(payload); } catch (error) { /* Keep diagnostic text. */ }
            events.push({ id, event, data: payload });
        });
        return events;
    }

    async function readEventStream(response, handleEvent) {
        if (!response.body?.getReader) throw new Error('服务器没有返回可读取的事件流。');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) return;
                buffer += decoder.decode(value, { stream: true });
                const blocks = buffer.split(/\r?\n\r?\n/);
                buffer = blocks.pop();
                for (const event of parseSseEvents(blocks.join('\n\n'))) {
                    if (handleEvent(event)) return;
                }
            }
        } finally {
            reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    function describeNetworkError(error) {
        if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(error && error.message || '')) {
            const failure = new Error('浏览器无法访问服务地址。请检查地址、浏览器跨站访问权限和桥接器是否正在运行。');
            failure.name = 'McpNetworkError';
            return failure;
        }
        return error;
    }

    async function checkHttpResponse(response) {
        if (response.ok) return;
        const body = await response.text();
        const error = new Error(`服务器返回 ${response.status}${body ? `：${body.slice(0, 300)}` : ''}`);
        error.status = response.status;
        error.wwwAuthenticate = response.headers.get('WWW-Authenticate') || '';
        error.retryAfter = response.headers.get('Retry-After') || '';
        try {
            const { error: rpcError } = JSON.parse(body);
            error.code = rpcError?.code;
            error.data = rpcError?.data;
        } catch { /* Older endpoints may return plain text. */ }
        throw error;
    }

    function rpcResult(payload, requestId) {
        if (!payload || (payload.id !== requestId && !(payload.id == null && payload.error))) {
            throw new Error('服务器没有返回对应的 MCP 响应。');
        }
        if (payload.error) {
            const error = new Error(payload.error.message || `MCP 错误 ${payload.error.code || ''}`.trim());
            error.code = payload.error.code;
            error.data = payload.error.data;
            throw error;
        }
        return payload.result;
    }

    function encodeHeaderValue(value) {
        const text = String(value);
        if (/^[\t\x20-\x7e]*$/.test(text) && text.trim() === text && !/^=\?base64\?.*\?=$/.test(text)) return text;
        const bytes = new TextEncoder().encode(text);
        return `=?base64?${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}?=`;
    }

    function modernRequest(connection, headers, message) {
        const { method, params = {} } = message;
        const name = method === 'resources/read' ? params.uri : params.name;
        const requestHeaders = new Headers(headers);
        requestHeaders.set('MCP-Protocol-Version', CURRENT_VERSION);
        requestHeaders.set('Mcp-Method', method);
        requestHeaders.delete('Mcp-Session-Id');
        requestHeaders.delete('Mcp-Name');
        if (['tools/call', 'resources/read', 'prompts/get'].includes(method) && typeof name === 'string') {
            requestHeaders.set('Mcp-Name', encodeHeaderValue(name));
        }
        if (method === 'tools/call') {
            const tool = connection.capabilities?.tools?.find(item => item.name === name);
            addToolHeaders(requestHeaders, tool?.inputSchema, params.arguments);
        }
        const body = {
            ...message,
            params: {
                ...params,
                _meta: {
                    ...params._meta,
                    'io.modelcontextprotocol/protocolVersion': CURRENT_VERSION,
                    'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
                    'io.modelcontextprotocol/clientCapabilities': {}
                }
            }
        };
        return { headers: requestHeaders, body };
    }

    function addToolHeaders(headers, schema, args) {
        for (const [key, property] of Object.entries(schema?.properties || {})) {
            if (!property || !args || !Object.hasOwn(args, key)) continue;
            const value = args[key];
            const name = property['x-mcp-header'];
            if (typeof name === 'string' && /^[a-z0-9-]+$/i.test(name)
                && (typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value))) {
                headers.set(`Mcp-Param-${name}`, encodeHeaderValue(value));
            }
            addToolHeaders(headers, property, value);
        }
    }

    function createClient(options) {
        const connection = options.connection;
        const getSecret = options.getSecret || (() => '');
        const timeoutMs = () => Math.max(1000, Number(options.getTimeout && options.getTimeout()) || 20000);
        const onMessage = options.onMessage || (() => {});
        let initialization = null;
        let activeTransport = null;
        let legacyStream = null;
        let streamController = null;
        let lastEventId = '';

        async function withTimeout(signal, action) {
            const controller = new AbortController();
            const abortExternal = () => controller.abort();
            if (signal?.aborted) controller.abort();
            else signal?.addEventListener('abort', abortExternal, { once: true });
            const ms = timeoutMs();
            const timeout = setTimeout(() => controller.abort(), ms);
            try {
                controller.signal.throwIfAborted();
                return await action(controller.signal);
            } catch (error) {
                if (signal?.aborted) signal.throwIfAborted();
                if (controller.signal.aborted) throw timeoutError(ms);
                throw describeNetworkError(error);
            } finally {
                clearTimeout(timeout);
                signal?.removeEventListener('abort', abortExternal);
            }
        }

        function isReady() {
            return !!activeTransport && (activeTransport !== 'sse' || !!legacyStream?.endpoint);
        }

        function readLegacyStream(stream, headers) {
            return new Promise((resolve, reject) => {
                (async () => {
                    const response = await fetch(connection.endpoint, {
                        method: 'GET', headers, signal: stream.controller.signal, cache: 'no-store', redirect: 'error'
                    });
                    await checkHttpResponse(response);
                    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
                        throw new Error('服务未提供旧式 SSE 事件流。');
                    }
                    await readEventStream(response, event => {
                        if (event.event === 'endpoint' && !stream.endpoint) {
                            const source = new URL(connection.endpoint);
                            const endpoint = new URL(event.data, source);
                            // The stream can choose the path, but must not send credentials to another origin.
                            if (typeof event.data !== 'string' || endpoint.origin !== source.origin || endpoint.username || endpoint.password) {
                                throw new Error('旧式 SSE 返回了不安全的发送地址。');
                            }
                            stream.endpoint = endpoint.href;
                            resolve();
                        } else if (event.event === 'message' && event.data && typeof event.data === 'object') {
                            const message = event.data;
                            if (!message.method && stream.pending.has(message.id)) stream.pending.get(message.id).resolve(message);
                            else if (message.method) onMessage(message, event);
                        }
                    });
                    throw new Error('旧式 SSE 连接已断开。');
                })().catch(error => {
                    if (legacyStream === stream) legacyStream = null;
                    reject(error);
                    for (const pending of stream.pending.values()) pending.reject(error);
                });
            });
        }

        async function openLegacyStream(signal) {
            const stream = { controller: new AbortController(), endpoint: '', pending: new Map() };
            legacyStream = stream;
            try {
                await withTimeout(signal, async requestSignal => {
                    const headers = buildHeaders(connection, await getSecret(connection.id), false);
                    headers.Accept = 'text/event-stream';
                    delete headers['Content-Type'];
                    const abort = () => stream.controller.abort(requestSignal.reason);
                    requestSignal.addEventListener('abort', abort, { once: true });
                    try {
                        requestSignal.throwIfAborted();
                        await readLegacyStream(stream, headers);
                    } finally {
                        requestSignal.removeEventListener('abort', abort);
                    }
                });
            } catch (error) {
                stream.controller.abort();
                if (legacyStream === stream) legacyStream = null;
                throw error;
            }
        }

        async function postLegacy(stream, message, headers, signal, expectReply, opts) {
            if (!stream?.endpoint) throw new Error('旧式 SSE 连接已断开。');
            const { id } = message;
            const post = async legacyResult => {
                const response = await fetch(stream.endpoint, {
                    ovoTrace: { ...opts.inspect, tool: message, server: connection.name, taskId: message.id, legacyResult },
                    method: 'POST', headers, body: JSON.stringify(message), signal, cache: 'no-store', redirect: 'error'
                });
                await checkHttpResponse(response);
                await response.body?.cancel();
            };
            if (!expectReply) return post();

            const reply = new Promise((resolve, reject) => stream.pending.set(id, { resolve, reject }));
            const abort = () => stream.pending.get(id)?.reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
            try {
                const [, payload] = await Promise.all([post(reply), reply]);
                return rpcResult(payload, id);
            } finally {
                signal.removeEventListener('abort', abort);
                stream.pending.delete(id);
            }
        }

        async function postMessage(message, transport, opts = {}, expectReply = true) {
            return withTimeout(opts.signal, async signal => {
                const secret = await getSecret(connection.id);
                signal.throwIfAborted();
                const initializing = message.method === 'initialize';
                const headers = buildHeaders(connection, secret, !initializing && transport === 'http', opts);
                if (transport === 'sse') return postLegacy(legacyStream, message, headers, signal, expectReply, opts);

                const request = transport === 'modern' ? modernRequest(connection, headers, message) : { headers, body: message };
                const response = await fetch(connection.endpoint, {
                    ovoTrace: { ...opts.inspect, tool: message, server: connection.name, taskId: message.id },
                    method: 'POST', headers: request.headers, body: JSON.stringify(request.body), signal, cache: 'no-store'
                });
                await checkHttpResponse(response);
                if (initializing) connection.sessionId = response.headers.get('Mcp-Session-Id') || '';
                if (!expectReply) {
                    await response.body?.cancel();
                    return null;
                }
                if (!response.headers.get('content-type')?.includes('text/event-stream')) {
                    const text = await response.text();
                    let payload;
                    try { payload = JSON.parse(text); }
                    catch { throw new Error('服务器返回了无法解析的 MCP 响应。'); }
                    return rpcResult(payload, message.id);
                }
                let payload;
                await readEventStream(response, event => {
                    const item = event.data;
                    if (!item || typeof item !== 'object') return false;
                    if (item.method) onMessage(item, event);
                    else if (item.id === message.id) {
                        payload = item;
                        return true;
                    }
                    return false;
                });
                return rpcResult(payload, message.id);
            });
        }

        function rawRequest(method, params, opts = {}, transport = activeTransport) {
            const message = { jsonrpc: '2.0', method };
            if (!opts.notification) message.id = uid('rpc');
            if (params !== undefined) message.params = params;
            return postMessage(message, transport, opts, !opts.notification);
        }

        async function sendResponse(id, result, rpcError) {
            if (id == null || !isReady() || activeTransport === 'modern') return;
            await postMessage({ jsonrpc: '2.0', id, ...(rpcError ? { error: rpcError } : { result }) }, activeTransport, {}, false);
        }

        function setServerInfo(result, protocolVersion, serverInfo) {
            connection.protocolVersion = protocolVersion;
            connection.serverInfo = serverInfo || {};
            connection.serverCapabilities = result.capabilities || {};
            connection.instructions = result.instructions || '';
        }

        async function handshake(transport, versions, signal) {
            let lastError;
            for (const protocolVersion of versions) {
                try {
                    const result = await rawRequest('initialize', {
                        protocolVersion,
                        capabilities: {
                            roots: { listChanged: true },
                            experimental: { ovoActivityCards: true }
                        },
                        clientInfo: CLIENT_INFO
                    }, { signal }, transport);
                    if (!result || !result.protocolVersion) throw new Error('服务器没有返回有效初始化结果。');
                    setServerInfo(result, result.protocolVersion, result.serverInfo);
                    await rawRequest('notifications/initialized', undefined, { notification: true, signal }, transport);
                    activeTransport = transport;
                    return result;
                } catch (error) {
                    lastError = error;
                    connection.sessionId = '';
                    connection.protocolVersion = '';
                    if (![400, 404, 406].includes(error.status) && error.code !== -32602) break;
                }
            }
            throw lastError || new Error('MCP 初始化失败。');
        }

        async function negotiate(signal) {
            if (!connection.endpoint) throw new Error('请先填写 MCP 端点。');
            let versions = connection.type === 'termux' ? TERMUX_HANDSHAKE_VERSIONS : HANDSHAKE_VERSIONS;
            if (connection.type !== 'termux' && connection.transport !== 'bridge') {
                try {
                    const result = await rawRequest('server/discover', undefined, { signal }, 'modern');
                    if (!Array.isArray(result?.supportedVersions) || !result.supportedVersions.includes(CURRENT_VERSION)) {
                        throw new Error('服务器没有返回有效的新版本信息。');
                    }
                    setServerInfo(result, CURRENT_VERSION, result._meta?.['io.modelcontextprotocol/serverInfo']);
                    activeTransport = 'modern';
                    return result;
                } catch (error) {
                    if (error.code === -32022) {
                        const supported = Array.isArray(error.data?.supported) ? error.data.supported : [];
                        versions = versions.filter(version => supported.includes(version));
                        if (!versions.length) throw error;
                    } else if (signal?.aborted || [-32020, -32021].includes(error.code) ||
                        (error.status && ![400, 404, 405, 406, 415, 501].includes(error.status))) {
                        throw error;
                    }
                }
            }
            try {
                return await handshake('http', versions, signal);
            } catch (error) {
                const couldBeSse = [400, 404, 405, 406, 415].includes(error.status) || error.name === 'McpNetworkError';
                if (signal?.aborted || !couldBeSse || connection.transport === 'streamable_http' || connection.type === 'termux') throw error;
                try {
                    await openLegacyStream(signal);
                } catch (streamError) {
                    if ([404, 405].includes(streamError.status) && error.name !== 'McpNetworkError') throw error;
                    throw streamError;
                }
                try {
                    return await handshake('sse', ['2024-11-05'], signal);
                } catch (handshakeError) {
                    legacyStream?.controller.abort();
                    legacyStream = null;
                    throw handshakeError;
                }
            }
        }

        function initialize(signal, { force = false } = {}) {
            if (initialization) return initialization;
            if (!force && isReady()) return Promise.resolve();
            legacyStream?.controller.abort();
            legacyStream = null;
            streamController?.abort();
            lastEventId = '';
            activeTransport = null;
            connection.sessionId = '';
            connection.protocolVersion = '';
            initialization = negotiate(signal).finally(() => { initialization = null; });
            return initialization;
        }

        async function request(method, params, requestOptions) {
            const opts = requestOptions || {};
            await initialize(opts.signal);
            const sessionId = connection.sessionId;
            try {
                return await rawRequest(method, params, opts);
            } catch (error) {
                const expired = sessionId && [400, 404, 410].includes(error.status);
                if (!expired || opts.noReconnect || opts.signal?.aborted) throw error;
                await initialize(opts.signal, { force: connection.sessionId === sessionId });
                return rawRequest(method, params, { ...opts, inspect: { ...opts.inspect, retry:'工具会话失效，重新连接后重试' } });
            }
        }

        async function listPaged(method, key, signal, limit) {
            let cursor;
            const seen = new Set();
            const output = [];
            const max = Math.max(1, Number(limit) || 2000);
            do {
                const result = await request(method, cursor ? { cursor } : {}, { signal });
                if (!Array.isArray(result?.[key])) throw new Error('服务器返回的列表格式有误。');
                output.push(...result[key]);
                cursor = result && result.nextCursor;
                if (cursor && seen.has(cursor)) throw new Error(`${method} 返回了重复分页游标。`);
                if (cursor) seen.add(cursor);
            } while (cursor && output.length < max);
            return output.slice(0, max);
        }

        async function discover(signal) {
            const declared = connection.serverCapabilities || {};
            const probeUnlisted = activeTransport !== 'modern'
                && (connection.transport === 'bridge' || connection.type === 'termux') && !Object.keys(declared).length;
            const specs = [
                ['tools', 'tools/list', 'tools'],
                ['resources', 'resources/list', 'resources'],
                ['resourceTemplates', 'resources/templates/list', 'resourceTemplates'],
                ['prompts', 'prompts/list', 'prompts']
            ];
            const capabilities = { tools: [], resources: [], resourceTemplates: [], prompts: [], errors: {} };
            await Promise.all(specs.map(async ([name, method, key]) => {
                const declaredKey = name === 'resourceTemplates' ? 'resources' : name;
                if (!probeUnlisted && !declared[declaredKey]) return;
                try { capabilities[name] = await listPaged(method, key, signal); }
                catch (error) {
                    if (signal?.aborted) throw error;
                    if (!declared[declaredKey] && error.code === -32601) return;
                    capabilities.errors[name] = error.message || String(error);
                }
            }));
            connection.capabilities = capabilities;
            return capabilities;
        }

        async function openServerStream(handler, signal) {
            if (activeTransport !== 'http') return false;
            if (streamController) streamController.abort();
            const controller = new AbortController();
            streamController = controller;
            const externalAbort = () => controller.abort();
            if (signal?.aborted) controller.abort();
            else signal?.addEventListener('abort', externalAbort, { once: true });
            try {
                const response = await fetch(connection.endpoint, {
                    method: 'GET',
                    headers: buildHeaders(connection, await getSecret(connection.id), true, { lastEventId }),
                    signal: controller.signal,
                    cache: 'no-store'
                });
                if (response.status === 405 || response.status === 404) return false;
                if (!response.ok) throw new Error(`服务器事件流返回 ${response.status}`);
                if (!response.headers.get('content-type')?.includes('text/event-stream')) {
                    await response.body?.cancel();
                    return false;
                }
                await readEventStream(response, event => {
                    if (event.id) lastEventId = event.id;
                    if (handler) handler(event.data, event);
                    onMessage(event.data, event);
                });
                return true;
            } finally {
                if (streamController === controller) streamController = null;
                signal?.removeEventListener('abort', externalAbort);
            }
        }

        async function close() {
            if (streamController) streamController.abort();
            legacyStream?.controller.abort();
            legacyStream = null;
            activeTransport = null;
            const sessionId = connection.sessionId;
            connection.sessionId = '';
            if (!sessionId) return;
            try {
                await withTimeout(undefined, async signal => {
                    const headers = buildHeaders(connection, await getSecret(connection.id), true);
                    headers['Mcp-Session-Id'] = sessionId;
                    const response = await fetch(connection.endpoint, {
                        method: 'DELETE', headers, signal, cache: 'no-store'
                    });
                    await response.body?.cancel();
                });
            } catch (error) { /* Best effort session cleanup. */ }
        }

        return { connection, isReady, initialize, discover, request, listPaged, openServerStream, sendResponse, close };
    }

    window.McpProtocol = {
        HANDSHAKE_VERSIONS,
        createClient,
        normalizeHeaders,
        parseSseEvents,
        buildHeaders
    };
})();
