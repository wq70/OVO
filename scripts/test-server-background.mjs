import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { mock } from 'node:test';
import { createBackgroundRuntime } from '../server/push/background.mjs';
import { executeApiRequest, validatedRequest } from '../server/push/api-relay.mjs';
import { createPushServer, JsonSubscriptionStore } from '../server/push/server.mjs';
import { encryptedStoreCodec } from '../server/push/public-background.mjs';

const scratch = await mkdtemp(path.join(import.meta.dirname, '..', '.ovo-background-unit-'));
const filename = path.join(scratch, 'jobs.enc');
const codec = encryptedStoreCodec('c'.repeat(64));
const sent = [];
const calls = [];
const attachmentText = '文'.repeat(35_000) + 'a'.repeat(150_000);
const fileReply = '文件已准备。\n<<<OVO_FILES>>>\n' + JSON.stringify([{ name: 'fixture.txt', content: attachmentText }]);
const fileLimitPrefix = '文'.repeat(699_049) + 'x';
const fileLimitEmoji = '😀';
const streamedReply = '文'.repeat(20_000);
const streamedReasoning = '想'.repeat(100_000);
const previousResponseLimit = 4 * 1024 * 1024;
let time = Date.now();
const token = 'a'.repeat(64);
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));
const data = event => 'data: ' + JSON.stringify(event) + '\n\n';
const completion = delta => data({ choices: [{ delta }] });
const upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    calls.push({ url: req.url, headers: req.headers, body });
    if (body.model === 'disconnect-model') return res.destroy();
    if (body.model === 'slow-model' || body.model === 'stalled-model') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(completion({ content: '慢' }));
        if (body.model === 'slow-model') {
            await new Promise(resolve => setTimeout(resolve, 30));
            res.end(completion({ content: '回复' }));
        }
        return;
    }
    if (body.method) {
        assert.equal(req.headers.authorization, 'Bearer fixture-tool-key');
        if (body.method === 'notifications/initialized') { res.writeHead(202).end(); return; }
        const result = body.method === 'initialize' ? { protocolVersion: '2025-11-25' }
            : { content: [{ type: 'text', text: '工具查询结果' }] };
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'fixture-session' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
        return;
    }
    if (body.model === 'tool-model') {
        const toolMessage = body.messages.at(-1);
        const message = toolMessage.role === 'tool' ? { content: '已经使用工具：' + JSON.parse(toolMessage.content).result.content[0].text }
            : { role: 'assistant', content: null, tool_calls: [{ id: 'test-call', type: 'function',
                function: { name: 'mcp_tool_1', arguments: '{"query":"测试查询"}' } }] };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message }] }));
        return;
    }
    if (body.model === 'sticker-location-model') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(completion({ content: '[收藏表情：msg_fixture][发送收藏表情：msg_old]\n[OVO-SEARCH:{"actor":"安宁","city":"杭州","country":"CN","keyword":"西湖","exact":true,"reference":false}]' }));
        return;
    }
    if (body.model === 'create-reminder-model') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(completion({ content: '[创建待办：今天 00:00|整理资料]\n[安宁的消息：已经记下]' }));
        return;
    }
    if (body.model === 'unavailable-model') {
        res.writeHead(503, { 'Content-Type': 'text/plain' }).end('fixture model unavailable');
        return;
    }
    if (body.model === 'gemini-json-model') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([
            { candidates: [{ content: { parts: [{ thought: true, text: '思考' }] } }], metadata: 'x'.repeat(previousResponseLimit) },
            { candidates: [{ content: { parts: [{ text: '正文' }] } }] }
        ]));
        return;
    }
    if (body.model === 'anthropic-stream-model') {
        const events = Buffer.from('event: content_block_delta\r\n' +
            data({ delta: { type: 'thinking_delta', thinking: '思考' } }).replaceAll('\n', '\r\n') +
            'data: [invalid-json]\r\n\r\n' + data({ delta: { type: 'text_delta', text: '正文😀' } }).trimEnd());
        const emoji = events.indexOf('😀');
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.write(events.subarray(0, emoji + 2));
        await new Promise(resolve => setTimeout(resolve, 10));
        res.end(events.subarray(emoji + 2));
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (body.model === 'long-stream-model') {
        const metadataEvent = data({ metadata: 'x'.repeat(200) });
        const events = Array.from(streamedReply, content => metadataEvent + completion({ content })).join('');
        assert.ok(Buffer.byteLength(events) > previousResponseLimit);
        res.end(completion({ reasoning_content: streamedReasoning + '应当截掉' }) + events + 'data: [DONE]\n\n');
        return;
    }
    if (body.model === 'text-limit-model') {
        res.end(completion({ content: '文'.repeat(149_999) }) + completion({ content: '末尾' }));
        return;
    }
    if (body.model === 'file-limit-model' || body.model === 'over-file-limit-model') {
        res.end(completion({ content: fileLimitPrefix }) + completion({ content: fileLimitEmoji[0] }) +
            completion({ content: fileLimitEmoji[1] }) +
            (body.model === 'over-file-limit-model' ? completion({ content: 'x' }) : ''));
        return;
    }
    if (body.model === 'files-model') {
        const events = fileReply.match(/[\s\S]{1,12}/g).map(content => completion({ content })).join('');
        assert.ok(Buffer.byteLength(events) > 750_000);
        res.end(events + 'data: [DONE]\n\n');
        return;
    }
    res.end('data: {"choices":[{"delta":{"content":"已经"}}]}\n\ndata: {"choices":[{"delta":{"content":"回复"}}]}\n\ndata: [DONE]\n\n');
});
let server;
try {
    const endpoint = (await listen(upstream)) + '/user-configured/completions?project=test';
    const makeRuntime = () => createBackgroundRuntime({
        store: new JsonSubscriptionStore(filename, codec), allowLocal: true, now: () => time,
        findLocation: async query => ({ state: 'success', place: { source: 'role', name: query.keyword, provider: 'tencent',
            city: '杭州', lat: 30.25, lng: 120.14, coordinateSystem: 'gcj02' } }),
        execute: (request, signal, options) => executeApiRequest(request, signal, { ...options, allowLocal: true }),
        notify: async (device, payload) => { sent.push({ device, ...payload }); return 'accepted'; }
    });
    let runtime = makeRuntime();
    server = createPushServer({
        clientToken: token, sendToken: 'b'.repeat(64), publicKey: '', allowedOrigins: ['https://ovo.example.com'],
        store: new JsonSubscriptionStore(path.join(scratch, 'subscriptions.json')), sendNotification: () => assert.fail('Legacy send'),
        background: { request: (...args) => runtime.request(...args), tick: async () => {} }
    });
    const base = await listen(server);
    const request = async (route, body, authorized = true) => {
        const response = await fetch(base + '/background/' + route, {
            method: body ? 'POST' : 'GET',
            headers: { Origin: 'https://ovo.example.com', ...(authorized ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body && JSON.stringify(body)
        });
        return { status: response.status, ...(await response.json()) };
    };
    assert.equal((await request('status', null, false)).status, 401);
    assert.equal((await request('status')).jobs, true);
    assert.equal((await request('status')).fileReplies, true);
    const { profile } = await request('register', {});
    const second = (await request('register', {})).profile;
    const id = 'same_task_once';
    const deviceId = 'd'.repeat(64);
    const prepared = { endpoint, headers: { Authorization: 'Bearer fixture-user-key', 'X-Fixture-Route': 'choice' }, provider: 'newapi',
        body: { model: 'user-picked-model', stream: true, temperature: 0.61, messages: [{ role: 'user', content: '原对话' }] } };
    assert.throws(() => validatedRequest(prepared), /HTTPS API/);
    assert.throws(() => validatedRequest({ ...prepared, endpoint: 'https://127.0.0.1/api' }), /公网 API/);
    assert.throws(() => validatedRequest({ ...prepared, endpoint: 'https://[::1]/api' }), /公网 API/);
    const job = { profile, id, chat: 'char_one', deviceId, preview: true, name: '阿宁', request: prepared };
    assert.equal((await request('jobs', job)).status, 201);
    assert.equal((await request('jobs', job)).status, 200);
    assert.doesNotMatch(await readFile(filename, 'utf8'), /fixture-user-key|user-picked-model/);
    const at = time + 5;
    assert.equal((await request('reminders', { profile, deviceId, at, text: '定时提醒示例' })).status, 404);
    runtime = makeRuntime();
    time = at + 500;
    await runtime.tick();
    await runtime.tick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/user-configured/completions?project=test');
    assert.equal(calls[0].headers.authorization, prepared.headers.Authorization);
    assert.equal(calls[0].headers['x-fixture-route'], 'choice');
    assert.deepEqual(calls[0].body, prepared.body);
    const state = await request('events', { profile });
    assert.equal(state.events[0].content, '已经回复');
    assert.equal(state.events[0].pushHandled, true);
    assert.deepEqual(state.pending, []);
    assert.equal((await request('events', { profile: second })).events.length, 0);
    assert.doesNotMatch(JSON.stringify(sent), /定时提醒示例/);
    assert.match(JSON.stringify(sent), /已经回复/);
    const clear = codec.decode(await readFile(filename, 'utf8'));
    assert.doesNotMatch(JSON.stringify(clear), /fixture-user-key|原对话/);
    await request('ack', { profile, ids: [id] });
    assert.equal((await request('events', { profile })).events.length, 0);
    assert.equal((await request('jobs', job)).status, 200);
    const trigger = '[会话已间隔一段时间。安宁主动开启话题。]';
    const rule = await request('automatic-replies', { profile, chat: 'char_one', enabled: true, revision: 'first',
        minimum: 1, maximum: 1, anchor: time, deviceId, trigger, notification: { sender: '安宁' },
        request: { ...prepared, body: { ...prepared.body, messages: [{ role: 'user', content: trigger }] } } });
    assert.equal(rule.due, time + 60_000);
    runtime = makeRuntime();
    time += 59_000;
    await runtime.tick();
    assert.equal(calls.length, 1);
    time += 1_000;
    await runtime.tick();
    await runtime.tick();
    assert.equal(calls.length, 2);
    const automatic = (await request('events', { profile })).events[0];
    assert.equal(automatic.automatic, true);
    assert.equal(automatic.content, '已经回复');
    assert.equal((await request('automatic-replies', { profile, chat: 'char_one', enabled: false })).enabled, false);
    time += 120_000;
    await runtime.tick();
    assert.equal(calls.length, 2);
    await request('ack', { profile, ids: [automatic.id] });
    const longStreamJob = { ...job, id: 'long-stream', deviceId: '',
        request: { ...prepared, body: { ...prepared.body, model: 'long-stream-model' } } };
    assert.equal((await request('jobs', longStreamJob)).status, 201);
    await runtime.tick();
    const streamedEvent = (await request('events', { profile })).events.find(event => event.id === longStreamJob.id);
    assert.equal(streamedEvent.error, undefined);
    assert.equal(streamedEvent.content, streamedReply, 'complete text survives SSE overhead above the old raw limit');
    assert.equal(streamedEvent.reasoning, streamedReasoning, 'reasoning still has its own storage limit');
    await request('ack', { profile, ids: [longStreamJob.id] });

    const receive = (model, provider = 'openai', allowChatFiles = false) => executeApiRequest(
        { ...prepared, provider, body: { ...prepared.body, model } }, undefined, { allowLocal: true, allowChatFiles });
    assert.deepEqual(await receive('gemini-json-model', 'gemini'), { content: '正文', reasoning: '思考' });
    assert.deepEqual(await receive('anthropic-stream-model', 'anthropic'), { content: '正文😀', reasoning: '思考' });
    assert.equal((await receive('text-limit-model')).content, '文'.repeat(149_999) + '末');
    const fileAtLimit = (await receive('file-limit-model', 'openai', true)).content;
    assert.equal(Buffer.byteLength(fileAtLimit), 2 * 1024 * 1024);
    assert.equal(fileAtLimit, fileLimitPrefix + fileLimitEmoji);
    await assert.rejects(receive('over-file-limit-model', 'openai', true), /超过后台文件回复大小限制/);

    const fileJob = {
        ...job, id: 'file-reply', allowChatFiles: true,
        request: { ...prepared, body: { ...prepared.body, model: 'files-model',
            messages: [{ role: 'user', content: '附件正文\n' + 'x'.repeat(1_050_000) }] } }
    };
    assert.equal((await request('jobs', fileJob)).status, 201, 'self-hosted accepts file requests above 1 MiB');
    runtime = makeRuntime();
    const noticesBeforeFile = sent.length;
    await runtime.tick();
    await runtime.tick();
    assert.equal((await request('events', { profile })).events.length, 0, 'older clients cannot consume file replies');
    const fileEvent = (await request('events', { profile, fileReplies: true })).events.find(event => event.id === fileJob.id);
    assert.equal(fileEvent.allowChatFiles, true);
    assert.equal(fileEvent.content, fileReply, 'large file replies retain their complete attachment payload');
    assert.deepEqual(calls.at(-1).body, fileJob.request.body);
    assert.deepEqual(sent.slice(noticesBeforeFile).map(notice => notice.body), ['文件已准备。']);
    await request('ack', { profile, ids: [fileJob.id] });
    assert.equal((await request('notification-settings', { profile, enabled: false, config: {} })).saved, true);
    const previousDeliveries = sent.length;
    assert.equal((await request('jobs', { ...job, id: 'local-notice-fallback' })).status, 201);
    await runtime.tick();
    await runtime.tick();
    const localFallback = (await request('events', { profile })).events.find(event => event.id === 'local-notice-fallback');
    assert.equal(localFallback.pushHandled, false);
    assert.equal(sent.length, previousDeliveries);
    assert.equal((await request('stop', { profile })).stopped, true);
    assert.equal((await request('jobs', job)).status, 404);
    const featureProfile = (await request('register', {})).profile;
    const featureRequest = (id, model, options = {}) => request('jobs', { profile: featureProfile, id, chat: 'char_features',
        deviceId, preview: true, name: '安宁', notification: { sender: '安宁' },
        request: { ...prepared, body: { ...prepared.body, model } }, ...options });
    const featureEvents = () => request('events', { profile: featureProfile, fileReplies: true });
    const awaitTool = async () => {
        for (let step = 0; step < 50; step++) {
            const [tool] = (await featureEvents()).waitingTools;
            if (tool) return tool;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.fail('Browser tool was not queued');
    };
    const stickerRound = { nodeId: '', candidates: ['msg_fixture'], available: ['msg_old'] };
    const followTrigger = '[追发测试]';
    const followUp = { minimum: 5, maximum: 5, limit: 2, probability: 100, trigger: followTrigger,
        request: { ...prepared, body: { ...prepared.body, messages: [{ role: 'user', content: followTrigger }] } } };
    assert.equal((await featureRequest('sticker_location', 'sticker-location-model', { stickerRound, locationActor: '安宁', followUp, activity: 'msg_fixture' })).status, 201);
    runtime = makeRuntime();
    await runtime.tick();
    await runtime.tick();
    let event = (await featureEvents()).events.find(item => item.id === 'sticker_location');
    assert.deepEqual(event.stickerRound, stickerRound);
    assert.equal(event.location.place.name, '西湖');
    assert.equal(event.managedFollowUp, true);
    assert.doesNotMatch(JSON.stringify(sent), /msg_fixture|msg_old|OVO-SEARCH/);
    assert.match(JSON.stringify(sent), /发来一个表情包|西湖/);
    time += 5 * 60_000;
    await runtime.tick();
    event = (await featureEvents()).events.find(item => item.followUpIndex === 1);
    assert.equal(event.content, '已经回复');
    await request('chat-activity', { profile: featureProfile, chat: 'char_features', activity: 'new_user_message' });
    time += 10 * 60_000;
    await runtime.tick();
    assert.equal((await featureEvents()).events.some(item => item.followUpIndex === 2), false);

    const reminderTime = new Date(time + 60_000).toISOString();
    const reminder = { id: 'reminder_once', date: reminderTime.slice(0, 10), time: reminderTime.slice(11, 16),
        type: 'toUser', title: '喝水', repeat: 'daily' };
    const reminderPlan = { profile: featureProfile, chat: 'char_features', zone: 'UTC', items: [reminder], deviceId,
        request: { ...prepared, body: { ...prepared.body, messages: [{ role: 'user', content: '提醒到期：{{OVO_DUE_REMINDER}}' }] } } };
    assert.equal((await request('reminder-schedules', reminderPlan)).saved, true);
    time += 60_000;
    await runtime.tick();
    await runtime.tick();
    event = (await featureEvents()).events.find(item => item.reminder);
    assert.equal(event.reminder.title, '喝水');
    assert.ok(event.reminder.nextDate > event.reminder.date);
    assert.equal(calls.at(-1).body.messages[0].content, '提醒到期：喝水');
    assert.equal((await request('reminder-schedules', reminderPlan)).saved, true);
    await runtime.tick();
    assert.equal((await featureEvents()).events.filter(item => item.reminder).length, 1);
    assert.equal((await featureRequest('create_reminder', 'create-reminder-model', { reminderContext: { zone: 'UTC' } })).status, 201);
    await runtime.tick();
    event = (await featureEvents()).events.find(item => item.id === 'create_reminder');
    assert.equal(event.createdReminders[0].title, '整理资料');
    await runtime.tick();
    assert.ok((await featureEvents()).events.some(item => item.reminder?.id === event.createdReminders[0].id));
    assert.equal((await featureRequest('fallback_reply', 'unavailable-model', { alternates: [
        { request: prepared, identity: { name: '备用接口', fallback: true } }
    ] })).status, 201);
    await runtime.tick();
    event = (await featureEvents()).events.find(item => item.id === 'fallback_reply');
    assert.equal(event.content, '已经回复');
    assert.deepEqual(event.replyIdentity, { name: '备用接口', fallback: true });
    assert.equal((await request('automatic-replies', { profile: featureProfile, chat: 'char_automatic_file',
        enabled: true, revision: 'automatic_file', minimum: 1, maximum: 1, anchor: time, allowChatFiles: true,
        trigger, request: { ...prepared, body: { model: 'files-model', messages: [{ role: 'user', content: trigger }] } }
    })).saved, true);
    time += 60_000;
    await runtime.tick();
    const file = (await featureEvents()).events.find(item => item.chat === 'char_automatic_file');
    assert.equal(file.automatic, true);
    assert.equal(file.allowChatFiles, true);
    assert.equal(file.content, fileReply);
    await request('automatic-replies', { profile: featureProfile, chat: 'char_automatic_file', enabled: false });

    const definition = { name: 'mcp_tool_1', description: '查找资料', parameters: { type: 'object' } };
    const tool = { definition, connectionId: 'read_connection', connectionName: '测试查询', toolName: 'lookup',
        remote: { endpoint, headers: { Authorization: 'Bearer fixture-tool-key' } } };
    const backgroundTools = { tools: [tool], sourceMessageId: 'msg_fixture', showCards: true };
    assert.equal((await featureRequest('remote_tool', 'tool-model', { backgroundTools })).status, 201);
    await runtime.tick();
    event = (await featureEvents()).events.find(item => item.id === 'remote_tool');
    assert.match(event.content, /工具查询结果/);
    assert.equal(event.toolActivity[0].status, 'success');
    assert.doesNotMatch(JSON.stringify(event), /fixture-tool-key/);

    delete tool.remote;
    assert.equal((await featureRequest('browser_tool', 'tool-model', { backgroundTools })).status, 201);
    const processing = runtime.tick();
    const pending = await awaitTool();
    assert.equal(pending.toolName, 'lookup');
    assert.equal((await request('tool-claim', { profile: featureProfile, id: pending.id, claim: 'first_claim' })).accepted, true);
    assert.equal((await request('tool-claim', { profile: featureProfile, id: pending.id, claim: 'second_claim' })).accepted, false);
    assert.equal((await request('tool-result', { profile: featureProfile, id: pending.id, claim: 'first_claim',
        result: { ok: true, content: [{ text: '网页批准结果' }] } })).accepted, true);
    await processing;
    assert.match((await featureEvents()).events.find(item => item.id === 'browser_tool').content, /网页批准结果/);

    assert.equal((await featureRequest('cancel_tool', 'tool-model', { backgroundTools })).status, 201);
    const cancelling = runtime.tick();
    const cancelledTool = await awaitTool();
    await request('cancel', { profile: featureProfile, id: 'cancel_tool' });
    assert.equal((await request('tool-claim', { profile: featureProfile, id: cancelledTool.id, claim: 'late_claim' })).accepted, false);
    await cancelling;
    assert.equal((await featureEvents()).events.some(item => item.id === 'cancel_tool'), false);

    // Shorten only the model deadline in the fixture, keeping real local HTTP and streaming.
    const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
    const deadlines = [];
    const timer = mock.method(AbortSignal, 'timeout', ms => {
        if (ms >= 150_000) {
            deadlines.push(ms);
            return originalTimeout(500);
        }
        return originalTimeout(ms);
    });
    try {
        const runModel = async model => {
            assert.equal((await featureRequest(model, model)).status, 201);
            await runtime.tick();
            return (await featureEvents()).events.find(item => item.id === model);
        };
        assert.equal((await runModel('slow-model')).content, '慢回复');
        const timeout = await runModel('stalled-model');
        assert.match(timeout.error, /等待模型回复超时.*300 秒/);
        assert.doesNotMatch(timeout.error, /网络/);
        assert.match(timeout.rawError, /ABORT_ERR|aborted/i);
        assert.equal(timeout.content, undefined, 'a timed-out partial reply must not be delivered');
        assert.match((await runModel('disconnect-model')).error, /网络连接/);
        assert.deepEqual(deadlines, [300_000, 300_000, 300_000]);

        assert.equal((await featureRequest('cancel_stream', 'stalled-model')).status, 201);
        const stream = runtime.tick();
        for (let step = 0; step < 30 && calls.at(-1).body.model !== 'stalled-model'; step++) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        assert.equal(calls.at(-1).body.model, 'stalled-model');
        assert.equal((await request('cancel', { profile: featureProfile, id: 'cancel_stream' })).cancelled, true);
        await stream;
        assert.equal((await featureEvents()).events.some(item => item.id === 'cancel_stream'), false);
    } finally {
        timer.mock.restore();
    }
    console.log('Background reply actions, files, automatic replies, follow-up cancellation, reminders, tool claims and queue recovery passed.');
} finally {
    if (server) await close(server);
    await close(upstream);
    await rm(scratch, { recursive: true, force: true });
}
