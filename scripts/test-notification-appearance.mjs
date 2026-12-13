import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createBackgroundRuntime } from '../server/push/background.mjs';

const policy = globalThis.OvoNotificationPolicy;
const settings = policy.settings({
    global: { ...policy.preset('qq'), content: 'full', icon: 'preset', iconTheme: 'wechat' },
    quiet: { mode: 'schedule', start: '22:00', end: '08:00' }, zone: 'Asia/Shanghai',
    overrides: { quiet_role: { content: 'hidden', icon: 'avatar', quiet: { mode: 'always' } } }
});
const at = value => new Date(value).getTime();
assert.equal(policy.isQuiet(policy.resolve(settings, 'char_a'), at('2026-11-29T14:00Z')), true);
assert.equal(policy.isQuiet(policy.resolve(settings, 'char_a'), at('2026-11-29T23:55Z')), true);
assert.equal(policy.isQuiet(policy.resolve(settings, 'char_a'), at('2026-11-30T00:00Z')), false);
assert.equal(policy.isQuiet(policy.resolve(settings, 'quiet_role'), at('2026-11-30T04:00Z')), true);

const sentence = '实际回复';
const input = {
    sender: '安宁', room: '安宁', text: '<think>推理</think>【开始】不应外露【结束】[system:内部字段][安宁的消息：' + sentence + ']',
    reasoningTags: ['【开始】', '【结束】'], chat: 'char_a', type: 'private', id: 'fixture-a', avatarKey: 'char_a'
};
const full = policy.build(input, settings.global);
assert.deepEqual([full.title, full.body], ['安宁', sentence]);
assert.equal(full.appearance.iconTheme, 'wechat');
const hidden = policy.build(input, settings.overrides.quiet_role);
assert.deepEqual([hidden.title, hidden.body, hidden.appearance.icon], ['OVO', '有新消息', 'ovo']);
assert.equal(JSON.stringify(hidden).includes('安宁'), false);
assert.equal('avatarKey' in hidden.appearance, false);
const long = policy.build({ ...input, text: '一段表情和文本🙂'.repeat(1000) }, settings.global);
assert.ok(Buffer.byteLength(JSON.stringify(long)) <= 3650);
assert.ok(long.body.endsWith('…'));
assert.equal(long.body.includes('\uFFFD'), false);
assert.equal(policy.build({ ...input, text: '<uwuxjc><div>内部页面</div></uwuxjc>' }, settings.global).body, '发来一个互动页面');
assert.equal(policy.build({ ...input, text: '<poll-action>{"action":"vote","choices":["私有选项"]}</poll-action>\n' +
    '[PROFILE:characterRemark="备注]秘密"][MOMENT:view:123]\n[安宁的消息：可见回复]' }, settings.global).body, '可见回复');

const plainLines = ['还有十分钟下班 包都收好了就等铃响', '中午出去买饭冻得我怀疑人生', '刚在全家买了杯热可可续的命'];
const asReply = lines => lines.map(line => '[安宁的消息：' + line + ']').join('\n');
const bilingualLine = 'またね「回头见」';
const mixedLines = ['お疲れ様「辛苦了」', '马上就到 [下班后]', bilingualLine];
const status = '【当前主播】安宁\n【内心独白·原声】状态详情\n【状态结束】';
const statusPattern = '/【当前主播】.*?【状态结束】/g';
assert.deepEqual(policy.replyTexts(asReply(plainLines)), plainLines);
assert.deepEqual(policy.replyTexts(asReply(mixedLines)), mixedLines);
assert.deepEqual(policy.replyThinking('【推演】秘密【收束】' + asReply(plainLines), ['【推演】', '【收束】']),
    { text: asReply(plainLines), malformed: false });
assert.deepEqual(policy.replyThinking('开头丢失的思考</think>' + asReply(plainLines) + '<thinking>未结束的思考'),
    { text: asReply(plainLines), malformed: true });

const source = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const notifications = new Map();
const listeners = new Map();
const history = [];
const opened = [];
const scope = 'https://example.test/ovo/';
const worker = vm.createContext({
    URL, TextEncoder, crypto, console,
    clients: {
        matchAll: async () => [],
        openWindow: async url => opened.push(url)
    },
    self: {
        crypto,
        registration: {
            scope,
            getNotifications: async ({ tag } = {}) => tag ? Array.from(notifications.values()).filter(item => item.tag === tag) : Array.from(notifications.values()),
            showNotification: async (title, data) => {
                const notice = { title, ...data, close: () => notifications.delete(data.tag) };
                notifications.set(data.tag, notice);
                history.push(notice);
            }
        },
        addEventListener(type, callback) { listeners.set(type, [...(listeners.get(type) || []), callback]); }
    }
});
worker.importScripts = url => {
    if (url.startsWith('./sw-assets.js')) vm.runInContext(source('sw-assets.js'), worker);
    else if (url.startsWith('./js/generated/notification-policy.js')) vm.runInContext(source('js/generated/notification-policy.js'), worker);
};
vm.runInContext(source('sw.js'), worker);
async function dispatch(type, event) {
    const work = [];
    for (const callback of listeners.get(type) || []) callback({ ...event, waitUntil: promise => work.push(promise) });
    await Promise.all(work);
}
const styled = (chat, id, group = 'merge', type = 'private') =>
    policy.build({ ...input, chat, id, type }, { ...settings.global, group, renotify: false });
const message = payload => dispatch('message', { data: { type: 'SHOW_NOTIFICATION', payload } });
const eventId = 'ovo_bg_1930a926-4013-486a-a3d4-ade4c3fb587c';
const push = payload => dispatch('push', { data: { json: () => ({ ...payload, eventId }) } });
await message(styled('char_a', 'local-1'));
await message(styled('char_b', 'local-2'));
await push(styled('char_a', eventId));
assert.equal(notifications.size, 2);
assert.equal(notifications.get('ovo-chat:private:char_a').body, '2 条新消息 · ' + sentence);
assert.equal(notifications.get('ovo-chat:private:char_a').renotify, false);
await push(styled('char_a', eventId));
assert.equal(history.length, 3, 'a repeated push must not add to the count');
await message(styled('char_a', 'local-3', 'latest'));
assert.equal(notifications.get('ovo-chat:private:char_a').body, sentence);
await message(styled('room', 'local-4', 'separate', 'group'));
await message(styled('room', 'local-5', 'separate', 'group'));
assert.equal(notifications.size, 4, 'separate messages should have distinct tags');
await dispatch('notificationclick', { notification: notifications.get('ovo-notice:local-5') });
assert.equal(opened[0], scope + '#ovoNotificationGroup=room');
await dispatch('message', { data: { type: 'OVO_NOTIFICATION_READ', chat: 'char_a', chatType: 'private' } });
assert.ok(!notifications.has('ovo-chat:private:char_a'));
assert.ok(notifications.has('ovo-chat:private:char_b'));

// Exercise both worker entry points, including the exact sample used by the settings dialog.
const appIcon = await policy.getIcon({ icon: 'ovo' }, scope);
const brandIcons = new Set();
for (const style of Object.keys(policy.styles)) {
    const preset = policy.preset(style);
    const expected = await policy.getIcon({ icon: 'preset', iconTheme: style }, scope);
    const branded = ['wechat', 'qq', 'dingtalk'].includes(style);
    if (branded) {
        assert.notEqual(expected, appIcon);
        brandIcons.add(expected);
    }
    for (const send of [message, push]) {
        await send(policy.testPayload(preset));
        assert.equal(history.at(-1).icon, branded ? expected : appIcon);
    }
}
assert.equal(brandIcons.size, 3);
const customIcon = crypto.randomUUID();
const sample = await policy.getIcon({ icon: 'avatar', avatarKey: 'ovo-notification-sample' }, scope);
worker.caches = { open: async name => {
    assert.equal(name, policy.iconCache(scope));
    return { match: async url => [policy.iconRequest(scope, 'custom-' + customIcon), policy.iconRequest(scope, 'avatar-char_a')].includes(url)
        ? { text: async () => sample } : undefined };
} };
for (const [icon, expected] of [['custom', sample], ['avatar', sample], ['system', undefined]]) {
    for (const send of [message, push]) {
        await send(policy.build({ ...input, id: crypto.randomUUID(), test: true }, { icon, customIcon }));
        assert.equal(history.at(-1).icon, expected);
    }
}

class MemoryStore extends Map {
    entries() { return Array.from(super.entries()); }
}
let now = at('2026-11-29T14:00Z');
const deliveries = [];
const backend = createBackgroundRuntime({
    store: new MemoryStore(),
    now: () => now,
    execute: async () => ({ content: input.text }),
    notify: async (_, payload) => { deliveries.push(payload); return 'accepted'; }
});
const { profile } = backend.request('/background/register', 'POST', {})[1];
const request = (route, body) => backend.request('/background/' + route, 'POST', { profile, ...body });
const queue = (id, chat = 'char_a') => request('jobs', {
    id, chat, deviceId: 'a'.repeat(64), notification: { sender: input.sender, reasoningTags: input.reasoningTags },
    request: { endpoint: 'https://example.org/v1/chat/completions', provider: 'newapi', headers: {},
        body: { model: 'fixture', messages: [{ role: 'user', content: '你好' }] } }
});
assert.equal(request('notification-settings', { enabled: true, config: settings })[0], 200);
assert.equal(queue('quiet-job')[0], 201);
await backend.tick();
await backend.tick();
assert.equal(deliveries.length, 0, 'the server must not send a push during quiet hours');
assert.equal(request('events', {})[1].events[0].id, 'quiet-job');
now = at('2026-11-30T00:05Z');
await backend.tick();
assert.equal(deliveries.length, 0, 'quiet messages must not be sent later');

const visible = { ...settings, quiet: { mode: 'off' } };
assert.equal(request('notification-settings', { enabled: true, config: visible })[0], 200);
assert.equal(queue('shown-job')[0], 201);
await backend.tick();
assert.equal(request('ack', { ids: ['shown-job'] })[0], 200);
assert.equal(request('events', {})[1].events.some(item => item.id === 'shown-job'), false);
await backend.tick();
assert.equal(deliveries[0].body, sentence, 'syncing a reply must not cancel a pending notification');
assert.equal(queue('privacy-job')[0], 201);
assert.equal(request('notification-settings', { enabled: true, config: { ...visible, global: { content: 'hidden' } } })[0], 200);
await backend.tick();
await backend.tick();
assert.deepEqual([deliveries[1].title, deliveries[1].body], ['OVO', '有新消息'], 'pending replies must use current privacy preferences');

assert.equal(request('notification-settings', { enabled: true, config: visible })[0], 200);
assert.equal(queue('viewing-job')[0], 201);
request('events', { viewing: 'char_a' });
await backend.tick();
await backend.tick();
assert.equal(deliveries.length, 2, 'briefly defer while the chat is being viewed');
request('ack', { ids: ['viewing-job'], viewing: 'char_a' });
now += 6000;
await backend.tick();
assert.equal(deliveries.length, 2, 'a visible foreground reply needs no notification');

const repliesStore = new MemoryStore();
const attempts = [];
let response = asReply(plainLines);
let failSecond = false;
const makeRuntime = () => createBackgroundRuntime({
    store: repliesStore, now: () => now,
    execute: async () => ({ content: response, reasoning: 'API 单独返回的思考' }),
    notify: async (_, payload) => {
        attempts.push(payload);
        if (failSecond && payload.body === mixedLines[1]) {
            failSecond = false;
            return 'failed';
        }
        return 'accepted';
    }
});
let runtime = makeRuntime();
const repliesProfile = runtime.request('/background/register', 'POST', {})[1].profile;
const replyRequest = (route, body = {}) => runtime.request('/background/' + route, 'POST', { profile: repliesProfile, ...body });
const enqueue = (chat, group) => {
    const id = crypto.randomUUID();
    replyRequest('notification-settings', { enabled: true, config: { global: { content: 'full', group } } });
    assert.equal(replyRequest('jobs', {
        id, chat, deviceId: 'b'.repeat(64), notification: { sender: '安宁', reasoningTags: ['【推演】', '【收束】'], statusPattern },
        request: { endpoint: 'https://example.org/v1/chat/completions', provider: 'newapi', headers: {},
            body: { model: 'fixture', messages: [{ role: 'user', content: '你好' }] } }
    })[0], 201);
    return id;
};
enqueue('separate_private', 'separate');
await runtime.tick();
await runtime.tick();
assert.deepEqual(attempts.map(item => item.body), plainLines);
for (const payload of attempts) await dispatch('push', { data: { json: () => payload } });
assert.equal([...notifications.values()].filter(item => item.data.chat === 'separate_private').length, 3);

response = '缺少起始标签的思考</thinking>\n' + asReply(mixedLines.slice(0, 2)) + '\n' + status +
    '\n【推演】自定义思考【收束】\n' + asReply(mixedLines.slice(2)) + '<analysis>未闭合的思考';
const mixedJob = enqueue('merged_private', 'merge');
failSecond = true;
await runtime.tick();
await runtime.tick();
const mixedAttempts = attempts.slice(3);
assert.deepEqual(mixedAttempts.map(item => item.body), mixedLines.slice(0, 2));
assert.equal(replyRequest('events')[1].events.find(item => item.id === mixedJob).content, response);
assert.equal(replyRequest('events')[1].events.find(item => item.id === mixedJob).pushHandled, true);
replyRequest('ack', { ids: [mixedJob] });
runtime = makeRuntime();
now += 60_000;
await runtime.tick();
assert.deepEqual(attempts.slice(5).map(item => item.body), mixedLines.slice(1));
assert.equal(attempts[4].appearance.id, attempts[5].appearance.id);
for (const payload of [attempts[6], attempts[3], attempts[5]]) await dispatch('push', { data: { json: () => payload } });
assert.equal(notifications.get('ovo-chat:private:merged_private').body, '3 条新消息 · ' + bilingualLine);

response = asReply(mixedLines);
enqueue('latest_private', 'latest');
await runtime.tick();
await runtime.tick();
for (const payload of attempts.slice(7).reverse()) await dispatch('push', { data: { json: () => payload } });
assert.equal(notifications.get('ovo-chat:private:latest_private').body, bilingualLine);
response = status + '<thinking>仅有思考</thinking>';
enqueue('empty_private', 'separate');
await runtime.tick();
await runtime.tick();
assert.equal(attempts.length, 10, 'status and thinking alone must not produce a notification');

const localMessages = [];
const local = vm.createContext({
    URL, TextEncoder, console, setTimeout, clearTimeout, location: { href: scope },
    currentChatId: 'other', currentChatType: 'private', Notification: { permission: 'granted' },
    document: { visibilityState: 'hidden', getElementById: () => null },
    db: { magicRoom: { sysNotifEnabled: true, sysNotifAppearance: { global: { group: 'separate' } } },
        characters: [{ id: 'local_chat', realName: '安宁', bgToastEnabled: false }], groups: [] },
    saveData() {}, renderChatList() {},
    navigator: { serviceWorker: { ready: Promise.resolve({ active: {
        postMessage: ({ payload }, [port]) => { localMessages.push(payload); port.onmessage({ data: { shown: true } }); }
    } }) } },
    MessageChannel: class {
        port1 = { close() {} };
        port2 = this.port1;
    }
});
local.window = local;
for (const file of ['js/generated/notification-policy.js', 'js/core/notification-runtime.js', 'js/modules/chat-render/message-actions.js']) {
    vm.runInContext(source(file), local, { filename: file });
}
const queued = [];
const addLocal = (content, flags = {}) => local.addMessageBubble(
    { id: crypto.randomUUID(), role: 'assistant', content, ...flags }, 'local_chat', 'private', queued);
addLocal('[安宁的消息：不应外露的思考]');
for (const line of mixedLines) addLocal(asReply([line]));
addLocal(status, { isStatusUpdate: true });
addLocal('<thinking>推理内容</thinking>', { isThinking: true });
assert.equal(queued.length, 4);
await local.OvoNotificationRuntime.showReply(queued, '[安宁的消息：不应外露的思考]</think>\n' + asReply(mixedLines));
assert.deepEqual(localMessages.map(item => item.body), mixedLines);
assert.equal(new Set(localMessages.map(item => item.appearance.id)).size, 3);

queued.length = 0;
local.db.magicRoom.sysNotifAppearance = null;
local.window.showSystemNotification = payload => localMessages.push(payload);
for (const line of plainLines) addLocal(asReply([line]));
addLocal(status, { isStatusUpdate: true });
await local.OvoNotificationRuntime.showReply(queued, asReply(plainLines) + status);
assert.deepEqual(localMessages.slice(3).map(item => item.body), plainLines);
assert.equal(new Set(localMessages.slice(3).map(item => item.tag)).size, 3);

console.log('Notifications: privacy, icons, per-message previews and retry, worker grouping and routing, local fallback, and quiet hours passed.');
