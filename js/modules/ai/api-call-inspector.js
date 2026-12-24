/* API 调用记录在发送边界采集，保留原有接口和响应流。 */
(() => {
  'use strict';

  if (window.ApiCallInspector) return;
  const send = window.fetch.bind(window);
  const DEFAULT_RECORD_LIMIT = 100;
  const MAX_RECORD_LIMIT = 500;
  const storage = new Dexie('EPhoneApiInspector');
  storage.version(1).stores({ calls: '&id, timestamp', rules: '&scope' });
  storage.version(2).stores({ settings: '&id' });

  const events = new EventTarget();
  const pending = new Map();
  let serial = 0;
  const recent = new Map();
  const historySetting = 'history';
  const setting = 'ephone-api-inspector-disabled';
  let recording = true;
  try { recording = localStorage.getItem(setting) !== '1'; } catch (_) { /* 存储可能被禁用 */ }
  let epoch = 0;
  let recordLimit = DEFAULT_RECORD_LIMIT;
  let storageError = false;
  const ready = storage.settings.get(historySetting).then(history => {
    recordLimit = history?.limit ?? DEFAULT_RECORD_LIMIT;
  }).catch(() => { storageError = true; });

  const notify = () => events.dispatchEvent(new Event('change'));
  function frames(stack) {
    return String(stack).split('\n').flatMap(line => {
      const match = line.match(/\/((?:modules|js)\/[^?\s():]+\.js)(?:\?[^\s():]*)?:(\d+):(\d+)/);
      if (!match || /(?:api-call-inspector|mobile-console)\.js$/.test(match[1])) return [];
      const functionName = line.match(/^\s*at\s+(?:async\s+)?([^\s(]+)\s+\(/)?.[1]
        || line.match(/^([^@\s]+)@/)?.[1] || '';
      return [{ path: match[1], name: functionName, line: Number(match[2]), column: Number(match[3]) }];
    });
  }

  function newestFirst(a, b) {
    return b.timestamp - a.timestamp || (b.serial || 0) - (a.serial || 0);
  }

  function trimRecent() {
    if (recent.size <= recordLimit) return;
    for (const { id } of [...recent.values()].sort(newestFirst).slice(recordLimit)) recent.delete(id);
  }

  async function trimStored(limit) {
    const expired = await storage.calls.orderBy('timestamp').reverse().offset(limit).primaryKeys();
    await storage.calls.bulkDelete(expired);
    return expired;
  }

  async function setRecordLimit(limit, { trim = false } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RECORD_LIMIT) {
      throw new Error(`请输入 1 至 ${MAX_RECORD_LIMIT} 之间的整数。`);
    }
    const expired = await storage.transaction('rw', storage.calls, storage.settings, async () => {
      const current = await storage.settings.get(historySetting);
      if (!trim && limit < (current?.limit ?? DEFAULT_RECORD_LIMIT) && await storage.calls.count() > limit) return null;
      await storage.settings.put({ ...current, id: historySetting, limit });
      return trimStored(limit);
    });
    if (expired === null) return false;
    recordLimit = limit;
    trimRecent();
    notify();
    return true;
  }

  async function saveRecord(record, generation) {
    if (generation !== epoch) return;
    try {
      await storage.transaction('rw', storage.calls, storage.settings, async () => {
        const history = await storage.settings.get(historySetting);
        if (generation !== epoch) return;
        recordLimit = history?.limit ?? DEFAULT_RECORD_LIMIT;
        await storage.calls.put(record);
        return trimStored(recordLimit);
      });
    } catch (_) {
      storageError = true;
      if (generation === epoch) {
        recent.set(record.id, record);
        trimRecent();
      }
    } finally {
      pending.delete(record.id);
      notify();
    }
  }

  async function list() {
    await ready;
    let saved = [];
    try {
      saved = await storage.transaction('r', storage.calls, storage.settings, async () => {
        const history = await storage.settings.get(historySetting);
        recordLimit = history?.limit ?? DEFAULT_RECORD_LIMIT;
        return storage.calls.orderBy('timestamp').reverse().limit(recordLimit).toArray();
      });
    }
    catch (_) { storageError = true; }
    trimRecent();
    const rows = new Map(saved.map(record => [record.id, record]));
    recent.forEach((record, id) => rows.set(id, record));
    pending.forEach((record, id) => rows.set(id, record));
    return [...rows.values()].sort(newestFirst).slice(0, recordLimit);
  }

  async function clearHistory() {
    epoch++;
    pending.clear();
    recent.clear();
    await storage.calls.clear();
    notify();
  }

  // 每次传输只发送一次。记录只读取副本，永远不改写提示词或重发请求。
  function operation() { return globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random(); }
  function parse(text) { try { return JSON.parse(text); } catch { return null; } }
  function protect(url, headers, body) {
    const secrets = new Set();
    const sensitive = /(?:authorization|cookie|password|secret|token$|signature|(?:^|[_-])sig$|key$|credential|session[-_]id)/i;
    function add(value, name) {
      if (sensitive.test(name) && typeof value === 'string' && value) {
        const secret = value.replace(/^(?:bearer|basic)\s+/i, '');
        if (secret.length >= 4) { secrets.add(secret); secrets.add(encodeURIComponent(secret)); }
      }
    }
    url.searchParams.forEach(add);
    headers.forEach(add);
    if (body instanceof FormData) body.forEach(add);
    if (typeof body === 'string' && /^\s*\{/.test(body)) {
      for (const match of body.matchAll(/"((?:x-)?api[-_]?key|password|authorization|access[-_]?token|refresh[-_]?token|client[-_]?secret)"\s*:\s*"((?:[^"\\]|\\.)*)"/gi)) add(match[2],match[1]);
    }
    return value => {
      let text = String(value ?? '');
      for (const secret of secrets) text = text.replaceAll(secret, '[已隐藏]');
      return text.replace(/([?&](?:[\w-]*?(?:key|signature|credential|token)|sig|auth|password)=)[^&#\s"']+/gi, '$1[已隐藏]')
        .replace(/(\bBearer\s+)[\w./+=~-]+/gi, '$1[已隐藏]')
        .replace(/("(?:authorization|cookie|password|secret|api[-_]?key|x-api-key|access[-_]?token|refresh[-_]?token|token|key|signature|client_secret)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[已隐藏]"')
        .replace(/\bsk-[\w-]{16,}/g, '[已隐藏]');
    };
  }

  const queryKinds = /查询进度|查询任务|读取模型|模型列表|加载音色|下载结果|预计算数|握手|读取工具|初始化通知|上传参考/;
  function identify(meta, url, body, callers) {
    if (meta.tool) {
      const { method, params } = meta.tool;
      const action = ({'tools/call':'执行工具','tools/list':'读取工具','initialize':'握手','notifications/initialized':'初始化通知',
        'resources/read':'读取资源','prompts/get':'读取提示词','ping':'测试连接'})[method] || method || '发送工具结果';
      return ['外部工具', meta.server, action, params?.name || params?.uri].filter(Boolean).join(' › ');
    }
    if (meta.path) return meta.path;
    const source = callers[0];
    const action = /\/models\/?$/.test(url.pathname) ? '读取模型列表' : /embedding/i.test(url.pathname) ? '文本转向量'
      : /image/i.test(url.pathname) ? '生成图片' : /speech|tts|audio/i.test(url.pathname) ? '处理语音'
      : body?.tools ? '请求工具判断' : '请求生成内容';
    return [action, source?.name || source?.path || url.pathname].join(' › ');
  }

  async function digestFile(item) {
    try {
      const hash = await crypto.subtle.digest('SHA-256', await item.file.arrayBuffer());
      item.hash = Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    } catch { /* 无法校验内容时不根据文件名判断重复 */ }
  }

  function describeInput(raw, clean, record) {
    if (raw instanceof FormData) {
      const fields = [];
      for (const [key, value] of raw) {
        if (value instanceof Blob) {
          record.files.push({name: clean(value.name || key), file:value, side:'发送'});
          fields.push([key, {name:value.name, type:value.type, bytes:value.size}]);
        } else fields.push([key, /^(?:authorization|cookie|password|secret|api[-_]?key|access[-_]?token|token|key)$/i.test(key) ? '[已隐藏]' : value]);
      }
      return clean(JSON.stringify(fields, null, 2));
    }
    if (raw instanceof Blob) {
      record.files.push({name:'上传文件',file:raw,side:'发送'});
      return '[文件 ' + raw.size + ' 字节]';
    }
    return clean(raw);
  }

  // 兼容普通回复、逐段返回、缓存用量、厂商请求编号。没有返回用量不能算零。
  function inspectOutput(row) {
    const consume = obj => {
      if (!obj) return;
      if (Array.isArray(obj)) { obj.forEach(consume); return; }
      const data = obj.response || (typeof obj.message === 'object' && obj.message) || obj;
      row.responseId ||= data.id || obj.responseId || obj.request_id || obj.task_id || obj.data?.taskId || obj.data?.id || obj.name || '';
      if (obj.error || obj.type === 'error' || obj.base_resp?.status_code > 0) {
        row.error = obj.error?.message || obj.base_resp?.status_msg || '服务返回错误，详见原文';
        row.ok = false;
      }
      const usage = data.usageMetadata || obj.usage || data.usage;
      if (!usage) return;
      row.usage ||= {};
      const input = usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokenCount;
      const output = usage.completion_tokens ?? usage.output_tokens ?? usage.candidatesTokenCount;
      const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.input_tokens_details?.cached_tokens ?? usage.cache_read_input_tokens ?? usage.cachedContentTokenCount;
      for (const [key,num] of Object.entries({input,output,cached,total:usage.total_tokens ?? usage.totalTokenCount})) {
        if (Number.isFinite(num)) row.usage[key] = num;
      }
    };
    if (/^\s*[\[{]/.test(row.output)) consume(parse(row.output));
    else for (const line of row.output.split(/\r?\n/)) if (/^(?:data:|\{)/.test(line)) consume(parse(line.replace(/^data:\s*/,'')));
  }

  async function collect(record, copy, clean) {
    const type = copy.headers.get('content-type') || '';
    if (/^(?:audio|image|video)\/|^application\/(?:zip|octet-stream)/i.test(type)) {
      const file = await copy.blob();
      const item = {name:'返回附件',file,side:'接收'};
      record.files.push(item);
      await digestFile(item);
      record.output = '[' + type + ' · ' + file.size + ' 字节]';
    } else {
      const reader = copy.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      const parts = [];
      let tail = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const piece = decoder.decode(value,{stream:true});
          parts.push(piece);
          // 对端可能保留长连接，不能让记录副本阻塞聊天端取消读取。
          const boundary = tail + piece;
          if (/(?:^|\n)data:\s*\[DONE\]\s*$/.test(boundary)) {
            void reader.cancel().catch(()=>{});
            break;
          }
          tail = boundary.slice(-32);
        }
      } finally {
        parts.push(decoder.decode());
        record.output = clean(parts.join(''));
        inspectOutput(record);
      }
    }
  }

  // 只有最终发送正文中能逐字匹配的片段才归入来源。未匹配的内容仍保留于原文。
  function sourceMatches(input, chat, clean) {
    const matches = [];
    function add(label, text) {
      if (typeof text !== 'string' || !text.trim()) return;
      const literal = JSON.stringify(text).slice(1,-1);
      if (input.includes(literal)) matches.push({name:clean(label),content:clean(text)});
    }
    if (typeof db !== 'undefined') {
      for (const w of db?.worldBooks || []) add('世界书 · ' + (w.name || w.title || w.id),w.content);
      for (const preset of db?.cotPresets || []) for (const item of preset.items || []) {
        if (item.enabled) add('思维链指令 · ' + (item.name || preset.name || item.id),item.content);
      }
    }
    add('角色人设',chat?.persona);
    add('用户人设',chat?.myPersona || chat?.me?.persona);
    for (const m of chat?.members || []) add('群成员人设 · ' + (m.realName || m.name || m.id),m.persona);
    for (const j of chat?.memoryJournals || []) add('日记 · ' + (j.title || j.id),j.content);
    for (const v of chat?.vectorMemory?.entries || []) add('向量记忆 · ' + (v.title || v.id),v.text);
    return matches;
  }

  function capture(input, options, meta) {
    const req = input instanceof Request ? input : null;
    const method = (options?.method || req?.method || 'GET').toUpperCase();
    const url = new URL(req?.url || input, location.href);
    if (!/^https?:$/.test(url.protocol)) return;
    // 私人信件的正文不能进入发送快照、来源匹配或历史导出。只留下模型、状态和用量。
    const postal = meta?.northPoleLetter === true;
    const raw = postal ? undefined : options?.body;
    const path = url.pathname;
    if (!meta && !(/\/models\/?$/i.test(path) || method === 'POST' && /\/(?:chat\/completions|completions|responses|messages|embeddings|rerank|images\/(?:generations|edits)|audio\/(?:speech|transcriptions)|text-to-speech|t2a_v2|generate-image|videos)\/?$|:(?:streamGenerateContent|generateContent|embedContent|batchEmbedContents|predictLongRunning)$/i.test(path))) return;
    meta ||= {};
    const headers = new Headers(options?.headers || req?.headers);
    const clean = protect(url, headers, raw);
    const body = typeof raw === 'string' ? parse(raw) : null;
    const callers = frames(new Error().stack);
    const feature = clean(identify(meta,url,body,callers));
    const chat = meta.chat;
    const id = operation();
    const record = {
      id, serial: ++serial, timestamp: Date.now(), feature, method, endpoint: clean(url.origin + path),
      source: callers.map(c => (c.name || '') + ' · ' + c.path + ':' + c.line).join('\n'),
      model: clean(body?.model || body?.model_id || meta.model || raw?.get?.('model') || path.match(/\/models\/([^/:]+)/i)?.[1]),
      actor: clean([chat?.remarkName || chat?.realName || chat?.name || (typeof chat === 'string' ? chat : ''),meta.member].filter(Boolean).join(' · ')),
      outgoingId: clean(headers.get('x-api-request-id') || headers.get('x-request-id') || headers.get('x-client-request-id')),
      chatId: clean(chat?.id || meta.chatId), messageId: clean(meta.messageId), taskId: clean(meta.taskId),
      op: clean(meta.op || id), trigger: clean(meta.trigger), retry: clean(meta.retry),
      query: meta.query ?? (method === 'GET' || queryKinds.test(feature) || (!!meta.tool && meta.tool.method !== 'tools/call')),
      status:null, ok:null, duration:null, files:[], input:'', output:''
    };
    record.input = postal ? '[北极邮局 · 私人信件已隐藏]' : describeInput(raw,clean,record);
    if (record.files.length) {
      record.reading=true;
      Promise.all(record.files.map(digestFile)).finally(()=>{ delete record.reading; finishIfReady(); });
    }
    if (!postal && raw == null && req?.body) {
      record.reading = true;
      req.clone().text().then(text => { record.input = clean(text); }, () => { record.input = '[请求副本读取失败]'; })
        .finally(() => { delete record.reading; finishIfReady(); });
    }
    if (typeof raw === 'string' && (body?.messages || body?.contents || body?.input || body?.prompt)) {
      try { record.sources = sourceMatches(record.input,chat,clean); } catch { /* 不影响原始记录 */ }
    }
    const generation = epoch;
    pending.set(id,record);
    // 刷新或断网前先保存发出时间与正文，响应结束后以相同编号覆盖。
    const snapshot = { ...record, files:record.files.slice(), interrupted:true };
    delete snapshot.reading;
    void storage.transaction('rw',storage.calls,storage.settings, async () => {
      if (generation !== epoch) return;
      const history = await storage.settings.get(historySetting);
      await storage.calls.put(snapshot);
      await trimStored(history?.limit ?? DEFAULT_RECORD_LIMIT);
    }).catch(()=>{ storageError=true; });
    notify();
    function finishIfReady() {
      if (record.duration != null && !record.reading && generation === epoch) void saveRecord(record,generation);
    }
    return async (response, error) => {
      try {
        if (error) {
          record.ok = false;
          record.error = clean(error.name === 'AbortError' ? '已取消，是否计费未知' :
            postal ? '北极邮局请求未完成，是否计费未知' : error.message || error);
        } else {
          record.status = response.status;
          record.ok = response.ok;
          if (postal) {
            // pending 已可供界面读取。原文只在临时对象中解析，连异常回显也不能写进 record。
            const metrics = { files: [] };
            await collect(metrics,response.clone(),clean);
            if (metrics.usage) record.usage = metrics.usage;
            if (!response.ok || metrics.error) {
              record.error = '北极邮局请求未成功，错误正文已隐藏';
              record.ok = false;
            }
            record.output = '[北极邮局 · 私人信件已隐藏]';
            return;
          }
          record.providerId = clean(['x-request-id','request-id','x-tt-logid','x-goog-request-id','x-trace-id'].map(h=>response.headers.get(h)).find(Boolean));
          await collect(record,response.clone(),clean);
          if (response.ok && meta.legacyResult) {
            record.output = clean(JSON.stringify(await meta.legacyResult));
            inspectOutput(record);
          }
        }
      } catch {
        record.error = '未能完整读取响应，是否计费未知';
      } finally {
        record.duration = Date.now() - record.timestamp;
        finishIfReady();
      }
    };
  }

  window.fetch = function apiInspectorFetch(input, init) {
    const meta = init?.ovoTrace;
    if (meta) { const { ovoTrace, ...options } = init; init = options; }
    let finish;
    if (recording) {
      try { finish = capture(input, init, meta); } catch { storageError = true; }
    }
    let result;
    try { result = send(input, init); }
    catch (error) { if (finish) void finish(null,error); throw error; }
    if (finish) result.then(response => finish(response), error => finish(null,error));
    return result;
  };

  window.ApiCallInspector = {
    operation, events, list, setRecordLimit, clearHistory,
    get recording() { return recording; },
    get recordLimit() { return recordLimit; },
    maxRecordLimit: MAX_RECORD_LIMIT,
    get storageError() { return storageError; },
    setRecording(enabled) {
      recording = enabled;
      try { localStorage.setItem(setting, enabled ? '0' : '1'); } catch (_) { /* 本次会话仍可用 */ }
      notify();
    },
  };
})();
