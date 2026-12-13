import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { StringDecoder } from 'node:string_decoder';

const blocked = new BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(address, bits, 'ipv6');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const maxFileReplyBytes = 2 * 1024 * 1024;
const maxTextReplyLength = 150_000;
const maxReasoningLength = 100_000;
const replyTimeoutMs = 300_000;

function relayError(message) { return Object.assign(new Error(message), { safeForClient: true }); }

function publicAddress(address, family) {
    return family === 4 ? !blocked.check(address, 'ipv4') : family === 6 && publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

const forbiddenHeaders = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'trailer', 'te', 'expect', 'keep-alive', 'cookie', 'origin', 'referer', 'forwarded', 'via', 'accept-encoding', 'user-agent']);

export function validatedRequest(value, allowLocal = false) {
    if (!value || typeof value.endpoint !== 'string' || value.endpoint.length > 4096) throw relayError('回复任务缺少有效的 API 地址');
    let url;
    try { url = new URL(value.endpoint); } catch { throw relayError('API 地址无效'); }
    if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(allowLocal && url.protocol === 'http:')) || (!allowLocal && url.port)) {
        throw relayError('公共后台只接受使用标准端口的 HTTPS API');
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!allowLocal && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || (isIP(host) && !publicAddress(host, isIP(host))))) {
        throw relayError('公共后台需要公网 API 地址');
    }
    if (!value.body || Array.isArray(value.body) || typeof value.body !== 'object' || Object.keys(value.headers || {}).length > 32) throw relayError('回复请求格式无效');
    const headers = Object.create(null);
    for (const [name, content] of Object.entries(value.headers || {})) {
        const key = name.toLowerCase();
        if (forbiddenHeaders.has(key) || key.startsWith('proxy-') || key.startsWith('x-forwarded-') || key.startsWith('sec-')) continue;
        if (!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(key) || typeof content !== 'string' || content.length > 8192 || /[\r\n\0]/.test(content)) throw relayError('API 请求头格式无效');
        headers[key] = content;
    }
    const provider = ['gemini', 'anthropic', 'deepseek'].includes(value.provider) ? value.provider : 'openai';
    return { endpoint: url.href, headers, body: value.body, provider };
}

function extractText(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(extractText).join('');
    return value && typeof value === 'object' ? extractText(value.text) || extractText(value.content) : '';
}

function createReplyDecoder(provider, { allowChatFiles = false } = {}) {
    let content = '';
    let reasoning = '';
    const usage = {};
    let fileBytes = 0;
    let fileTail = '';
    let format;
    let fragments = [];

    function addContent(text) {
        if (!allowChatFiles) {
            content += text.slice(0, maxTextReplyLength - content.length);
        } else if (text) {
            // A surrogate pair can span two API deltas and must count as one UTF-8 character.
            fileBytes += Buffer.byteLength(fileTail + text) - Buffer.byteLength(fileTail);
            if (fileBytes > maxFileReplyBytes) throw relayError('API 回复超过后台文件回复大小限制');
            fileTail = text.slice(-1);
            content += text;
        }
    }

    function addReasoning(text) {
        reasoning += text.slice(0, maxReasoningLength - reasoning.length);
    }

    function add(value) {
        if (!value || typeof value !== 'object') return;
        const counts = value.usage || value.usageMetadata || value.message?.usage;
        if (counts) {
            for (const key of ['prompt_tokens', 'completion_tokens', 'input_tokens', 'output_tokens', 'promptTokenCount',
                'candidatesTokenCount', 'cachedContentTokenCount', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'thoughtsTokenCount']) {
                if (Number.isFinite(counts[key]) && counts[key] >= 0) usage[key] = counts[key];
            }
            for (const [field, key] of [['prompt_tokens_details', 'cached_tokens'], ['completion_tokens_details', 'reasoning_tokens']]) {
                if (Number.isFinite(counts[field]?.[key]) && counts[field][key] >= 0) usage[field] = { [key]: counts[field][key] };
            }
        }
        if (provider === 'gemini') {
            const parts = value.candidates?.[0]?.content?.parts || [];
            if (Array.isArray(parts)) for (const part of parts) {
                if (part?.thought) addReasoning(extractText(part.text));
                else addContent(extractText(part?.text));
            }
        } else if (provider === 'anthropic') {
            const blocks = Array.isArray(value.content) ? value.content : value.delta ? [value.delta] : value.content_block ? [value.content_block] : [];
            for (const block of blocks) {
                if (block?.type === 'text' || block?.type === 'text_delta') addContent(extractText(block.text));
                if (block?.type === 'thinking' || block?.type === 'thinking_delta') addReasoning(extractText(block.thinking));
            }
        } else {
            const message = value.choices?.[0]?.message || value.choices?.[0]?.delta;
            addContent(extractText(message?.content));
            addReasoning(extractText(message?.reasoning_content) || extractText(message?.reasoning) || extractText(message?.reasoning_text) || extractText(message?.reasoning_details));
        }
    }

    function addLine(line) {
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        let event;
        try { event = JSON.parse(payload); }
        catch { return; }
        add(event);
    }

    return {
        write(text) {
            if (!format) {
                // Some compatible APIs return a content type that does not match the payload.
                text = text.trimStart();
                if (!text) return;
                format = /^[\[{]/.test(text) ? 'json' : 'sse';
            }
            if (format === 'json') {
                fragments.push(text);
                return;
            }
            let start = 0;
            for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
                const line = text.slice(start, end);
                if (fragments.length) {
                    fragments.push(line);
                    addLine(fragments.join(''));
                    fragments = [];
                } else {
                    addLine(line);
                }
                start = end + 1;
            }
            if (start < text.length) fragments.push(text.slice(start));
        },
        finish() {
            if (format === 'json') {
                const data = JSON.parse(fragments.join(''));
                for (const value of Array.isArray(data) ? data : [data]) add(value);
            } else if (fragments.length) {
                addLine(fragments.join(''));
            }
            if (!content.trim()) throw relayError('API 未返回可显示的回复');
            return { content, reasoning, ...(Object.keys(usage).length && { usage }) };
        }
    };
}

export function decodeReply(raw, provider, options) {
    const reply = createReplyDecoder(provider, options);
    reply.write(raw);
    return reply.finish();
}

export async function executeApiRequest(value, signal, { allowLocal = false, allowChatFiles = false, rawResponse = false } = {}) {
    const request = validatedRequest(value, allowLocal);
    const url = new URL(request.endpoint);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
    if (!addresses.length || (!allowLocal && addresses.some(({ address, family }) => !publicAddress(address, family)))) throw relayError('API 地址未解析到可使用的公网服务');
    const chosen = addresses.find(item => item.family === 4) || addresses[0];
    const body = JSON.stringify(request.body);
    const deadline = AbortSignal.timeout(replyTimeoutMs);
    const requestSignal = signal ? AbortSignal.any([deadline, signal]) : deadline;
    return new Promise((resolve, reject) => {
        const requestImpl = url.protocol === 'https:' ? https.request : http.request;
        const outgoing = requestImpl(url, {
            method: 'POST', agent: false, signal: requestSignal,
            headers: { ...request.headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'accept-encoding': 'identity' },
            lookup(_hostname, options, callback) {
                if (options.all) callback(null, [chosen]);
                else callback(null, chosen.address, chosen.family);
            }
        }, async response => {
            try {
                if (rawResponse) {
                    let bytes = 0;
                    const chunks = [];
                    for await (const chunk of response) {
                        if ((bytes += chunk.length) > 8 * 1024 * 1024) throw relayError('服务返回的内容过大');
                        chunks.push(chunk);
                    }
                    resolve({ status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') });
                    return;
                }
                if (response.statusCode < 200 || response.statusCode >= 300) {
                    let detail = '';
                    for await (const chunk of response) {
                        detail += chunk.toString('utf8');
                        if (detail.length >= 1000) break;
                    }
                    const code = response.statusCode;
                    const explanation = { 400: 'API 拒绝当前请求，请检查模型和参数。', 401: 'API 密钥未通过验证。',
                        403: 'API 没有授权当前请求。', 404: '请检查 API 地址和模型名称。', 429: 'API 已限流或额度不足。' };
                    reject(Object.assign(relayError(explanation[code] || '上游 API 暂时不能完成回复。'),
                        { raw: ('HTTP ' + code + ' ' + (response.statusMessage || '') + '\n' + detail).trim().slice(0, 1100) }));
                    return;
                }
                const reply = createReplyDecoder(request.provider, { allowChatFiles });
                const utf8 = new StringDecoder('utf8');
                for await (const chunk of response) reply.write(utf8.write(chunk));
                reply.write(utf8.end());
                resolve(reply.finish());
            } catch (error) { reject(error); }
        });
        outgoing.on('error', reject);
        outgoing.end(body);
    }).catch(error => {
        // Node can report ABORT_ERR both before headers and while reading a streamed reply.
        if (deadline.aborted && requestSignal.reason === deadline.reason) {
            throw Object.assign(relayError(`等待模型回复超时（${replyTimeoutMs / 1000} 秒），请稍后重试或换用响应更快的模型。`),
                { raw: [error.code, error.message].filter(Boolean).join(' ') });
        }
        throw error;
    });
}
