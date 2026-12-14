import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const load = (context, path) => vm.runInContext(fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), context);
const clean = value => JSON.parse(JSON.stringify(value));
const legacy = { url: 'https://legacy.test', key: 'old', model: 'legacy', provider: 'newapi', streamEnabled: false };
const node = (id, protocol = 'openai_chat') => ({ id, name: id, enabled: true, protocol, url: `https://${id}.test`, key: `key-${id}`, model: `model-${id}`, features: [], streamEnabled: false });
const bind = (nodeId, features, extra = {}) => ({ defaultNodeId: nodeId, features, overrides: {}, ...extra });
function runtime() {
    const context = vm.createContext({ console, Date, Math, JSON, TextDecoder, TextEncoder, AbortController, DOMException, Response,
        setTimeout, clearTimeout, navigator: {}, document: { addEventListener() {}, getElementById() { return null; } },
        db: { apiSettings: { ...legacy }, apiNodes: [node('a'), node('b', 'anthropic'), node('c', 'gemini')], apiNodeRoutes: {}, characters: [], groups: [] },
        getRandomValue: value => value, showToast() {}, showErrorModal() {}, pad: value => value,
        isGenerating: false, currentChatId: 'other-chat', currentChatType: 'private', currentReplyAbortController: null,
        getReplyBtn: {}, regenerateBtn: {}, typingIndicator: { style: {} },
        saveGroup: async () => true, saveCharacter: async () => true, renderMessages() {},
        customPrompt: async () => null, customAlert() {}, normalizeMessagesForProvider: messages => messages
    });
    context.window = context;
    load(context, 'js/core/ui-and-content-utils.js');
    load(context, 'js/core/api-and-image-utils.js');
    load(context, 'js/core/role-api-routing.js');
    load(context, 'js/group-chat/member-api-runtime.js');
    return context;
}

{
    const ctx = runtime();
    const a = { id: 'alice', apiBinding: bind('a', ['chat', 'groupChat', 'background']) };
    const b = { id: 'bob', apiBinding: bind('b', ['chat']) };
    ctx.db.characters.push(a, b);
    assert.deepEqual(clean(ctx.getApiConfigForFeature('chat', legacy)), legacy);
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, a).model, 'model-a');
    assert.equal(ctx.getApiConfigForFeature('webSearch', legacy, a).model, 'model-a', 'search-enabled chat still uses the character chat API unless explicitly overridden');
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, b).apiProtocol, 'anthropic');
    assert.deepEqual(clean(ctx.getApiConfigForFeature('call', legacy, a)), legacy, 'unchecked features preserve old routing');
    a.apiBinding.overrides.chat = { nodeId: 'c' };
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, a).model, 'model-c');
    ctx.db.apiNodes[2].name = 'renamed';
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, a).sourceApiNodeName, 'renamed');
    const snapshot = ctx.getApiConfigForFeature('chat', legacy, a);
    ctx.db.apiNodes[2].model = 'new-model';
    assert.equal(snapshot.model, 'model-c', 'running requests keep a configuration snapshot');
    a.apiBinding.overrides.chat = { nodeId: 'system' };
    assert.deepEqual(clean(ctx.getApiConfigForFeature('chat', legacy, a)), legacy);
    ctx.db.apiNodes[0].features = ['chat'];
    ctx.db.apiNodes[0].ownerCharacterId = 'alice';
    assert.deepEqual(clean(ctx.getApiConfigForFeature('chat', legacy)), legacy, 'private nodes cannot affect unbound roles');
    a.apiBinding.overrides = {};
    const member = { id: 'member-alice', originalCharId: a.id };
    const group = { id: 'g', members: [member], apiBinding: bind('c', ['groupChat']) };
    assert.equal(ctx.MemberApiRuntime.isIndependent({ id: 'unbound', members: [] }), false, 'unbound groups retain global unified generation');
    assert.equal(ctx.MemberApiRuntime.isIndependent(group), true, 'an individual member binding overrides the global group request');
    assert.equal(ctx.MemberApiRuntime.isIndependent({ ...group, memberApiSettings: { mode: 'legacy' } }), false, 'explicit unified generation remains available');
    assert.equal(ctx.getApiConfigForFeature('groupChat', legacy, { chat: group, member }).model, 'model-a');
    member.apiBinding = bind('b', ['groupChat']);
    assert.equal(ctx.getApiConfigForFeature('groupChat', legacy, { chat: group, member }).model, 'model-b');
    member.apiBinding = { inheritRole: false, features: [] };
    assert.equal(ctx.getApiConfigForFeature('groupChat', legacy, { chat: group, member }).model, 'new-model');
    a.apiBinding.defaultNodeId = 'missing';
    assert.match(ctx.getApiConfigForFeature('chat', legacy, a)._bindingError, /删除/);
    a.apiBinding.failureMode = 'system';
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, a).model, 'legacy');
    a.apiBinding = bind('b', ['callVision']);
    ctx.db.apiNodes[1].capabilities = ['text'];
    assert.match(ctx.getApiConfigForFeature('callVision', legacy, a)._bindingError, /图片理解/);
    const targets = [{ id: 'one', apiBinding: bind('a', ['chat']) }, { id: 'two' }];
    ctx.RoleApiBindings.bindTargets(targets, 'b', ['chat', 'call']);
    assert.equal(ctx.RoleApiBindings.selection(targets[0], 'chat').nodeId, 'a');
    assert.equal(ctx.RoleApiBindings.selection(targets[0], 'call').nodeId, 'b');
    ctx.RoleApiBindings.bindTargets(targets, 'c', ['chat'], true);
    assert.equal(ctx.RoleApiBindings.selection(targets[0], 'chat').nodeId, 'c');
    assert.equal(ctx.RoleApiBindings.selection(targets[0], 'call').nodeId, 'b');
}

{
    const ctx = runtime();
    const a = { id: 'alice', apiBinding: bind('a', ['chat'], { failureMode: 'backup', backupNodeIds: ['b', 'c'] }) };
    const config = ctx.getApiConfigForFeature('chat', legacy, a);
    const requests = [];
    ctx.fetch = async (url, options) => {
        requests.push({ url, body: JSON.parse(options.body), headers: options.headers });
        if (url.startsWith('https://a.')) throw new TypeError('network unavailable');
        return new Response(JSON.stringify({ content: [{ type: 'text', text: 'backup reply' }] }), { headers: { 'content-type': 'application/json' } });
    };
    assert.equal(await ctx.fetchAiResponse(config, { model: 'wrong', messages: [{ role: 'user', content: 'hello' }] }, {}, 'https://wrong.test'), 'backup reply');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].body.model, 'model-b');
    assert.equal(requests[1].headers['x-api-key'], 'key-b');
    assert.ok(config._lastRoleApiUsed.fallback);
    a.apiBinding.failureMode = 'error';
    requests.length = 0;
    await assert.rejects(() => ctx.fetchAiResponse(ctx.getApiConfigForFeature('chat', legacy, a), { messages: [] }, {}, ''), /network unavailable/);
    assert.equal(requests.length, 1, 'explicit bindings never silently use global automatic fallbacks');
    const anthro = ctx.getApiConfigForFeature('chat', legacy, { apiBinding: bind('b', ['chat']) });
    const prepared = ctx.prepareAiProviderRequest(anthro, { contents: [{ role: 'user', parts: [{ text: 'from Gemini' }] }], system_instruction: { parts: [{ text: 'system' }] } });
    assert.equal(prepared.body.messages[0].content[0].text, 'from Gemini');
    assert.equal(prepared.body.system, 'system');
}

async function groupScenario(execution = 'sequential') {
    const ctx = runtime();
    const a = { id: 'alice', apiBinding: bind('a', ['groupChat']) };
    const b = { id: 'bob', apiBinding: bind('b', ['groupChat']) };
    ctx.db.characters.push(a, b);
    const members = [{ id: 'ma', originalCharId: a.id, realName: 'Alice', groupNickname: 'A' }, { id: 'mb', originalCharId: b.id, realName: 'Bob', groupNickname: 'B' }];
    const group = { id: 'group', members, history: [{ id: 'u', role: 'user', content: 'hello' }], memberApiSettings: { mode: 'members', participants: 'all', execution, maxParticipants: 2 } };
    ctx.db.groups.push(group);
    const calls = [];
    ctx.getAiReply = async (id, type, background, summary, blocked, revoke, options) => {
        calls.push({ id: options.member.id, config: options.apiConfigSnapshot, history: clean(options.workingChat.history) });
        if (options.member.id === 'ma' && execution === 'parallel') await new Promise(resolve => setTimeout(resolve, 8));
        await options.onResult({ fullResponse: `reply-${options.member.id}`, runtimeChat: options.workingChat, apiUsage: ctx.RoleApiBindings.describe(options.apiConfigSnapshot) });
        return true;
    };
    ctx.handleAiReplyContent = async (text, chat, id, type, background, blocked, options) => chat.history.push({ id: `reply-${chat.history.length}`, role: 'assistant', senderId: options.memberId, content: text });
    assert.equal(await ctx.MemberApiRuntime.reply(group), true);
    assert.deepEqual(group.history.slice(1).map(item => item.senderId), ['ma', 'mb']);
    assert.deepEqual(calls.map(call => call.config.model), ['model-a', 'model-b']);
    assert.equal(calls[1].history.length, execution === 'sequential' ? 2 : 1);
    assert.equal(ctx.isGenerating, false);
    assert.equal(ctx.currentReplyAbortController, null);
    return { ctx, group, calls, members };
}
await groupScenario();
await groupScenario('parallel');
{
    const ctx = runtime();
    const a = { id: 'alice', apiBinding: bind('a', ['groupChat']), history: [{ role: 'user', content: 'Alice private secret' }] };
    const b = { id: 'bob', apiBinding: bind('b', ['groupChat']), history: [{ role: 'user', content: 'Bob private secret' }] };
    const members = [{ id: 'ma', originalCharId: a.id, realName: 'Alice', groupNickname: 'A' }, { id: 'mb', originalCharId: b.id, realName: 'Bob', groupNickname: 'B' }];
    const group = { id: 'real-request', name: 'Test group', realName: 'Test group', members, maxMemory: 20, history: [{ id: 'u1', role: 'user', content: 'hello', timestamp: Date.now() }], me: { nickname: 'User', persona: '' }, memberApiSettings: { mode: 'members', participants: 'all', maxParticipants: 2 } };
    ctx.db.characters.push(a, b); ctx.db.groups.push(group); ctx.db.worldBooks = [];
    ctx.isInQuietHours = () => false; ctx.AudioManager = { unlock() {} };
    ctx.generateGroupSystemPrompt = (chat, options) => `Only speak as ${options.targetMember.realName}`;
    ctx.formatTimeGap = () => ''; ctx.filterHistoryForAI = (chat, messages) => messages;
    ctx.handleAiReplyContent = async (text, chat, id, type, background, blocked, options) => chat.history.push({ id: `real-${chat.history.length}`, role: 'assistant', senderId: options.memberId, content: text });
    const sent = [];
    ctx.fetch = async (url, options) => {
        const body = JSON.parse(options.body); sent.push({ url, body });
        return new Response(JSON.stringify(url.startsWith('https://b.') ? { content: [{ type: 'text', text: '[Bob的消息：hello]' }] } : { choices: [{ message: { content: '[Alice的消息：hello]' } }] }), { headers: { 'content-type': 'application/json' } });
    };
    load(ctx, 'js/modules/chat-ai/request-and-stream.js');
    assert.equal(await ctx.MemberApiRuntime.reply(group), true);
    assert.equal(sent.length, 2, 'each member executes the actual provider request pipeline');
    assert.equal(sent[0].body.model, 'model-a');
    assert.equal(sent[1].body.model, 'model-b');
    assert.match(sent[1].url, /\/v1\/messages$/);
    assert.match(JSON.stringify(sent[1].body), /Alice的消息/);
    assert.deepEqual(group.history.slice(1).map(message => message.senderId), ['ma', 'mb']);
}
{
    const ctx = runtime();
    load(ctx, 'js/modules/chat-ai/prompt-studio.js');
    load(ctx, 'js/modules/chat-ai/private-prompt.js');
    load(ctx, 'js/modules/cot_settings.js');
    load(ctx, 'js/modules/chat-ai/request-and-stream.js');
    const preset = ctx.PromptStudio.importSillyTavernPreset({ prompts: [
        { identifier: 'first', content: 'FIRST {{char}}' },
        { identifier: 'disabled', content: 'DISABLED', enabled: false },
        { identifier: 'last', content: 'LAST' }
    ] }, 'Tavern.json', []);
    const chat = {
        id: 'tavern-chat', realName: 'Lin', myName: 'Qing', maxMemory: 20,
        history: [{ id: 'u1', role: 'user', content: 'hello', timestamp: Date.now() }],
        apiBinding: bind('a', ['chat'])
    };
    ctx.db.characters.push(chat);
    ctx.db.magicRoom = { customPromptEnabled: true, promptEditMode: 'items', customPromptItems: preset.items };
    ctx.db.worldBooks = [];
    ctx.getActiveWorldBooksContents = () => ({ before: '', middle: '', after: '' });
    ctx.getEffectivePersona = () => '';
    ctx.getOnlineLogicRules = () => '';
    ctx.getOnlineOutputFormats = () => '';
    ctx.getOfflineOutputFormats = () => '[剧情：长文本]';
    ctx.formatTimeGap = () => '';
    ctx.filterHistoryForAI = (_, messages) => messages;
    ctx.AudioManager = { unlock() {} };
    ctx.messageArea = {};
    ctx.typingIndicator.getAttribute = () => null;
    ctx.handleAiReplyContent = async () => {};
    const sent = [];
    ctx.fetch = async (url, options) => {
        sent.push(JSON.parse(options.body));
        const reply = url.startsWith('https://c.')
            ? { candidates: [{ content: { parts: [{ text: 'reply' }] } }] }
            : { choices: [{ message: { content: 'reply' } }] };
        return new Response(JSON.stringify(reply), { headers: { 'content-type': 'application/json' } });
    };
    const send = () => ctx.getAiReply(chat.id, 'private', false, false, false, false);
    await send();
    assert.equal(sent.at(-1).messages[0].content, 'FIRST {{char}}\n\nLAST');

    ctx.db.magicRoom.customPromptEnabled = false;
    ctx.db.cotPresets = [preset];
    ctx.db.cotSettings = { offlineEnabled: true, activeOfflinePresetId: preset.id };
    chat.activeNodeId = 'offline';
    chat.nodes = [{ id: 'offline', name: '线下', type: 'offline' }];
    preset.items.reverse();
    await send();
    assert.ok(sent.at(-1).messages.some(message => message.role === 'system' && message.content === 'LAST\n\nFIRST {{char}}'));
    assert.ok(!JSON.stringify(sent.at(-1)).includes('DISABLED'));
    assert.ok(!JSON.stringify(sent.at(-1)).includes('[incipere]'));

    chat.apiBinding.defaultNodeId = 'c';
    await send();
    assert.ok(sent.at(-1).systemInstruction.parts.map(part => part.text).join('\n').endsWith('LAST\n\nFIRST {{char}}'));
    assert.ok(!JSON.stringify(sent.at(-1)).includes('DISABLED'));

    ctx.db.cotSettings.modePolicies = {
        offline: { runMode: 'preset', nativeEffort: 'default', prefillMode: 'real', prefillContent: '自定义开头' }
    };
    const toastText = { style: {} };
    ctx.document.getElementById = id => id === 'toast-notification' ? {
        querySelector: selector => selector === '.toast-message' ? toastText : { style: {} },
        classList: { add() {}, remove() {} }
    } : null;
    ctx.db.apiNodes[2].model = 'gemini-4-argon';
    await send();
    assert.equal(sent.at(-1).contents.at(-1).role, 'user');
    assert.match(JSON.stringify(sent.at(-1).systemInstruction), /自定义开头/);
    assert.match(toastText.textContent, /模拟预填/);

    ctx.db.apiNodes[2].model = 'alias';
    const fetchSuccess = ctx.fetch;
    ctx.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        if (body.contents.at(-1).role === 'model') {
            sent.push(body);
            return new Response('Prefilled model turns are not supported', { status: 400 });
        }
        return fetchSuccess(url, options);
    };
    const beforeRetry = sent.length;
    await send();
    assert.equal(sent.length - beforeRetry, 2);
    assert.equal(sent.at(-1).contents.at(-1).role, 'user');
    assert.match(JSON.stringify(sent.at(-1).contents.at(-1)), /hello/);

    ctx.showApiError = () => {};
    const manual = () => ctx.getAiReply(chat.id, 'private', false, false, false, false, { manual: true });
    const beforeManual = sent.length;
    assert.equal(await manual(), false);
    assert.equal(sent.length - beforeManual, 1, 'manual reply must not repeat a rejected prefill');

    // 同一会话的定时检查和联网恢复可能同时到达。
    ctx.isInQuietHours = () => false;
    ctx.fetch = fetchSuccess;
    const beforeOverlap = sent.length;
    await Promise.all([
        ctx.getAiReply(chat.id,'private',true),
        ctx.getAiReply(chat.id,'private',true,false,false,false,{recoveryTaskId:'same-background-task'})
    ]);
    assert.equal(sent.length-beforeOverlap,1,'同一轮后台自动回复并发触发时只发一次');
    await ctx.getAiReply(chat.id,'private',true);
    assert.equal(sent.length-beforeOverlap,2,'前一轮完成后可以独立发起下一轮');
    const beforeIndependent = sent.length;
    chat.charReminderEnabled = true;
    await Promise.all([
        ctx.getAiReply(chat.id,'private',true),
        ctx.getAiReply(chat.id,'private',true,false,false,false,{backgroundReason:'reminder'})
    ]);
    assert.equal(sent.length-beforeIndependent,2,'独立的到期提醒不与主动回复合并');
    const queued = [];
    ctx.OvoServerBackground = { active: id => id === chat.id, queuePrepared: async (_chat, request) => { queued.push(request); return true; } };
    const localRequests = sent.length;
    assert.equal(await ctx.getAiReply(chat.id, 'private', false, false, false, false, { serverBackground: true }), true);
    assert.equal(sent.length, localRequests, 'the page must not also send the model request');
    assert.equal(queued.length, 1);
    assert.equal(queued[0].endpoint, 'https://c.test/v1beta/models/alias:generateContent?key=key-c');
    assert.match(queued[0].endpoint, /alias/);
    assert.equal(queued[0].provider, 'gemini');
}
{
    const { ctx, group, calls, members } = await groupScenario();
    const succeededIds = group.history.map(item => item.id);
    ctx.getAiReply = async (...args) => { args.at(-1).onError(new Error('bad key')); return false; };
    assert.equal(await ctx.MemberApiRuntime.reply(group, false, { memberIds: ['mb'], retry: true }), false, 'a failed retry must not be mistaken for a successful peer');
    assert.deepEqual(group.history.map(item => item.id), succeededIds);
    assert.equal(group.memberApiRun.tasks.find(task => task.memberId === 'mb').state, 'failed');
    group.history.push({ id: 'private', role: 'assistant', content: '[Private: Alice -> User: secret]' });
    assert.equal(ctx.MemberApiRuntime.visibleHistory(group, members[1], group.history).some(item => item.id === 'private'), false);
    assert.equal(ctx.MemberApiRuntime.allowedItem({ content: '[Bob的消息：forged]' }, members[0], group), false);
    assert.equal(ctx.MemberApiRuntime.allowedItem({ content: '[unknown的消息：plain]' }, members[0], group), true);
    assert.equal(ctx.MemberApiRuntime.guardCommands('[poke:actor=Bob|target=Alice]', members[0]), '');
    const chosen = ctx.MemberApiRuntime.chooseMembers({ ...group, history: [{ role: 'user', content: '@B please' }] }, { participants: 'natural', maxParticipants: 1 });
    assert.equal(chosen[0].id, 'mb');
    assert.equal(calls.length, 2);
}
{
    const { ctx, group } = await groupScenario();
    const count = group.history.length;
    ctx.getAiReply = async (...args) => {
        const options = args.at(-1);
        await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
        options.onError(new DOMException('stopped', 'AbortError'));
        return false;
    };
    const pending = ctx.MemberApiRuntime.reply(group);
    setTimeout(() => ctx.MemberApiRuntime.stop(group.id), 5);
    await pending;
    assert.equal(group.history.length, count, 'late or cancelled responses cannot write messages');
    assert.equal(ctx.isGenerating, false);
    assert.ok(group.memberApiRun.tasks.every(task => task.state === 'stopped' || task.state === 'failed'));
}

{
    const ctx = runtime();
    load(ctx, 'js/modules/chat-ai/response-and-control.js');
    ctx.getMixedContent = text => [{ type: 'text', content: text }];
    ctx.renderChatList = () => {};
    ctx.addMessageBubble = () => {};
    const member = { id: 'member', realName: 'Alice', groupNickname: 'A' };
    const group = { id: 'stop-during-display', members: [member], history: [] };
    let stopped = false;
    const pending = ctx.handleAiReplyContent('[Alice的消息：late reply]', group, group.id, 'group', false, false, { memberId: member.id, suppressAutoTasks: true, shouldStop: () => stopped });
    stopped = true;
    await pending;
    assert.equal(group.history.length, 0, 'stopping during the display delay prevents a late message write');
}

{
    const ctx = runtime();
    const primary = ctx.db.apiNodes[0];
    const backup = ctx.db.apiNodes[1];
    primary.features = backup.features = ['chat'];
    ctx.db.apiNodeRoutes.chat = { primaryNodeId: primary.id, failureMode: 'automatic' };
    const selectedOnly = { selectedOnly: true };
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, null, selectedOnly)._nodeId, primary.id);
    delete primary.enabled;
    assert.match(ctx.getApiConfigForFeature('chat', legacy, null, selectedOnly)._bindingError, /暂停/);
    const character = { id: 'manual', apiBinding: bind(primary.id, ['chat'], { failureMode: 'backup', backupNodeIds: [backup.id] }) };
    const selected = ctx.getApiConfigForFeature('chat', legacy, character, selectedOnly);
    assert.equal(selected._nodeId, primary.id);
    assert.match(selected._bindingError, /暂停/);
    primary.enabled = true;
    assert.equal(ctx.getApiConfigForFeature('chat', legacy, character, selectedOnly)._roleBinding.fallbackConfigs.length, 0);
}

{
    const ctx = runtime();
    for (const file of ['context-and-image', 'prompt-helpers', 'prompt-studio', 'private-prompt', 'request-and-stream', 'token-stats']) {
        load(ctx, `js/modules/chat-ai/${file}.js`);
    }
    ctx.AudioManager = { unlock() {} };
    ctx.filterHistoryForAI = (_, history) => history;
    ctx.handleAiReplyContent = async () => true;
    const chat = {
        id: 'favorite-images', realName: '小林', myName: '安安', maxMemory: 20,
        history: [{ id: 'u1', role: 'user', content: '你好', timestamp: Date.now() }],
        charAwareUserFavorites: true
    };
    const oldImage = 'data:image/png;base64,' + 'A'.repeat(1_620_000);
    const smallImage = 'DATA:IMAGE/JPEG;name=photo;base64,cGhvdG8=';
    const favorites = [
        { favoriteBy: 'user', chatType: 'private', chatId: 'another-chat', content: oldImage, note: '另一场会话的收藏' },
        { favoriteBy: 'user', chatType: 'private', chatId: chat.id, content: `照片前 ${smallImage} 照片后\nNext line`, note: `寄语前 ${smallImage} 寄语后` },
        { favoriteBy: 'user', chatType: 'private', chatId: chat.id, content: '普通文字收藏', note: '普通寄语' },
        { favoriteBy: 'character', chatType: 'private', chatId: chat.id, content: '角色自己的收藏' }
    ];
    Object.assign(ctx.db, { worldBooks: [], myStickers: [], favorites });
    ctx.db.characters.push(chat);
    const originalFavorites = clean(favorites);
    const sent = [];
    ctx.fetch = async (_, options) => {
        sent.push(options.body);
        return new Response(JSON.stringify({ choices: [{ message: { content: '你好' } }] }));
    };
    const modes = [
        ['default', '核心规则', {}],
        ['legacy template', '旧版自定义模板', { customPromptEnabled: true, promptEditMode: 'source', customPromptTemplate: '旧版自定义模板 {{角色名}}' }],
        ['prompt items', '分项提示词模板', {
            customPromptEnabled: true, promptEditMode: 'items', customPromptItems: [
                { id: 'favorite-test', name: '收藏测试', content: '分项提示词模板\n{{用户收藏内容}}' }
            ]
        }]
    ];
    for (const [mode, marker, room] of modes) {
        ctx.db.magicRoom = room;
        for (const scope of ['all', 'current']) {
            chat.awareFavoriteScope = scope;
            const label = `${mode}, ${scope}`;
            const preview = ctx.getChatTokenBreakdown(chat.id);
            const beforeSend = sent.length;
            assert.equal(await ctx.getAiReply(chat.id, 'private', false, false, false, false, { manual: true }), true, label);
            assert.equal(sent.length, beforeSend + 1, label);
            const body = sent.at(-1);
            assert.ok(!/data:image\//i.test(body), `${label}: raw image data must stay out of the request`);
            const system = JSON.parse(body).messages.find(message => message.role === 'system').content;
            assert.ok(system.includes(marker), label);
            assert.ok(system.includes('照片前 [图片] 照片后\nNext line'), label);
            assert.ok(system.includes('寄语前 [图片] 寄语后'), label);
            assert.ok(system.includes('普通文字收藏 （用户寄语：普通寄语）'), label);
            assert.ok(!system.includes('角色自己的收藏'), label);
            assert.equal(system.includes('[图片] （用户寄语：另一场会话的收藏）'), scope === 'all', label);
            assert.equal(preview.encodedMediaText, 0, label);
            const requestEstimate = chat._tokenRequests.at(-1).estimatedInput;
            assert.ok(preview.total < 10_000 && requestEstimate < 10_000, `${label}: preview=${preview.total}, request=${requestEstimate}`);
            if (scope === 'all') console.log(`Favorite-image ${mode}: preview ${preview.total}, sent request estimate ${requestEstimate}.`);
        }
    }
    assert.deepEqual(favorites, originalFavorites);
}

{
    const ctx = runtime();
    ctx.console = { ...console, log() {} };
    ctx.document.querySelectorAll = () => [];
    for (const file of [
        'js/modules/worldbook/import-export.js', 'js/modules/interactive-messages.js',
        'js/core/bilingual-content.js',
        'js/group-chat/settings-and-prompt.js', 'js/modules/journal/automatic-journal.js',
        'js/modules/journal/render-and-generate.js', 'js/modules/memory_table.js',
        ...['context-and-image', 'prompt-helpers', 'prompt-studio', 'private-prompt', 'request-and-stream', 'token-stats', 'call-reply']
            .map(name => `js/modules/chat-ai/${name}.js`)
    ]) load(ctx, file);
    ctx.AudioManager = { unlock() {} };
    ctx.handleAiReplyContent = async () => true;
    ctx.DOMParser = class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } };

    const oversized = 'data:image/png;base64,' + 'A'.repeat(1_620_000);
    const originalImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a10kAAAAASUVORK5CYII=';
    const describedImage = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const cameraFrame = 'data:image/jpeg;base64,/9j/fixture=';
    const message = (id, content, fields = {}) => ({ id, content, role: 'user', timestamp: Date.now(), ...fields });
    const statusText = '只在页面显示的工具状态卡';
    const words = '应当继续发送的聊天文字';
    const description = '窗边有一株绿植';
    const cardText = `<div>网页卡片正常文字<img src="${oversized}"></div>`;
    const history = [
        message('old-picture', oversized),
        message('old-card', cardText, { parts: [{ type: 'html', text: cardText }] }),
        message('only-in-ui', statusText, { role: 'assistant', type: 'mcp_activity', excludeFromContext: true }),
        message('hidden', '只在页面显示的普通状态', { excludeFromContext: true }),
        message('photo', '原图', { parts: [{ type: 'image', data: originalImage }] }),
        message('described-photo', '识图', { parts: [{ type: 'image', data: describedImage, description }] }),
        message('words', words)
    ];
    const chat = { id: 'outbound-private', realName: '小林', myName: '安安', history, maxMemory: 30 };
    const group = { id: 'outbound-group', name: '群聊', members: [{ id: 'member', originalCharId: chat.id, realName: '小林', groupNickname: '小林' }],
        me: { nickname: '安安' }, history, maxMemory: 30 };
    Object.assign(ctx.db, { worldBooks: [], myStickers: [], favorites: [], cotSettings: {}, magicRoom: {} });
    ctx.db.characters.push(chat);
    ctx.db.groups.push(group);
    const baseline = ctx.ChatTokenStats.analyze({ messages: [{ role: 'user', content: oversized }] });
    assert.ok(baseline.total >= 648_000);
    const sent = [];
    ctx.fetch = async (_, options) => {
        const body = JSON.parse(options.body);
        sent.push(body);
        const content = '<journal><title>测试</title><content>测试结果</content></journal>';
        return new Response(JSON.stringify(body.contents ? { candidates: [{ content: { parts: [{ text: content }] } }] }
            : body.system ? { content: [{ type: 'text', text: content }] }
                : { choices: [{ message: { content } }] }));
    };
    const sendChat = (target = chat, type = 'private') => ctx.getAiReply(target.id, type, false, false, false, false, { manual: true });
    const check = async (label, send, { media = 1, camera = false, keepCard = true } = {}) => {
        const count = sent.length;
        const result = await send();
        assert.ok(result !== false, label);
        assert.equal(sent.length, count + 1, label);
        const body = sent.at(-1);
        const serialized = JSON.stringify(body);
        const stats = ctx.ChatTokenStats.analyze(body);
        const text = stats.docs.map(doc => doc.text).join('\n');
        assert.ok(!serialized.includes('A'.repeat(64)), label);
        assert.ok(!serialized.includes(statusText) && !serialized.includes('只在页面显示的普通状态'), label);
        assert.ok(!serialized.includes(describedImage.split(',')[1]), label);
        assert.ok(!serialized.includes('__ovoOutbound') && !text.includes('\u0001'), label);
        assert.equal(stats.encodedMediaText, 0, label);
        assert.equal(stats.mediaCount, media + Number(camera), label);
        assert.equal(serialized.includes(originalImage.split(',')[1]), media > 0, label);
        assert.equal(serialized.includes(cameraFrame.split(',')[1]), camera, label);
        assert.ok(text.includes(description) && text.includes(words), label);
        if (keepCard) assert.ok(text.includes('网页卡片正常文字'), label);
        assert.ok(stats.total < 10_000, `${label}: ${stats.total}`);
        console.log(`${label}: ${stats.total} estimated text tokens, ${stats.mediaCount} image parts`);
    };

    await check('Private chat', () => sendChat());
    const photo = history[4];
    history[4] = message('legacy-valid-photo', originalImage);
    await check('Private chat, displayable legacy photo', () => sendChat());
    history[4] = photo;
    await check('Group chat', () => sendChat(group, 'group'));
    for (const imageMode of ['reject', 'description', 'url']) {
        ctx.db.apiSettings.imageMode = imageMode;
        await check(`Private chat, ${imageMode}`, () => sendChat(), { media: 0 });
    }
    delete ctx.db.apiSettings.imageMode;
    const typedSettings = ctx.db.apiSettings;
    for (const provider of ['gemini', 'anthropic']) {
        ctx.db.apiSettings = { ...typedSettings, provider: provider === 'gemini' ? 'gemini' : 'newapi', apiProtocol: provider };
        await check(`Private chat, ${provider}`, () => sendChat());
    }
    ctx.db.apiSettings = typedSettings;
    ctx.db.apiSettings.capabilities = ['text'];
    await check('Private chat, text-only model', () => sendChat(), { media: 0 });
    delete ctx.db.apiSettings.capabilities;
    const primary = ctx.db.apiNodes[0];
    const backup = ctx.db.apiNodes[1];
    primary.capabilities = ['text', 'vision'];
    backup.capabilities = ['text'];
    chat.apiBinding = bind(primary.id, ['chat'], { failureMode: 'backup', backupNodeIds: [backup.id] });
    const mockFetch = ctx.fetch;
    ctx.fetch = async (url, options) => {
        if (url.startsWith('https://a.')) {
            assert.ok(options.body.includes(originalImage));
            return new Response('temporary failure', { status: 503 });
        }
        return mockFetch(url, options);
    };
    await check('Private chat, vision model to text-only fallback',
        () => ctx.getAiReply(chat.id, 'private'), { media: 0 });
    delete chat.apiBinding;
    ctx.fetch = mockFetch;

    chat.history = [message('ask', '继续')];
    chat.syncGroupMemory = true;
    ctx.db.apiSettings.latestTurnProtectionEnabled = true;
    await check('Group history in private chat', () => sendChat());
    delete ctx.db.apiSettings.latestTurnProtectionEnabled;
    ctx.db.magicRoom = { customPromptEnabled: true, promptEditMode: 'source', customPromptTemplate: '{{共同回忆}}' };
    await check('Group history in legacy template', () => sendChat());
    ctx.db.magicRoom = { customPromptEnabled: true, promptEditMode: 'items', customPromptItems: [{ id: 'memory', content: '{{共同回忆}}' }] };
    await check('Group history in prompt items', () => sendChat());
    ctx.db.magicRoom.customPromptItems = [{ id: 'text', content: '只使用文字规则' }];
    await sendChat();
    assert.equal(ctx.ChatTokenStats.analyze(sent.at(-1)).mediaCount, 0, 'unused template variables cannot send photos');
    ctx.db.magicRoom = {};
    chat.nodes = [{ id: 'offline', type: 'offline', name: '剧情', readMemory: true }];
    chat.activeNodeId = 'offline';
    await check('Group history in offline prompt', () => sendChat());
    delete chat.syncGroupMemory;
    chat.history = [...history, message('boundary', '进入线下', { isNodeBoundary: true, nodeAction: 'start', nodeId: 'offline' }), message('ask', '继续')];
    await check('Past online history in offline chat', () => sendChat());
    delete chat.activeNodeId;
    delete chat.nodes;
    chat.history = history;
    group.history = [message('ask', '继续')];
    group.syncPrivateMemory = true;
    await check('Private history in group chat', () => sendChat(group, 'group'));

    const callMessages = [{ role: 'user', type: 'voice', content: '通话文字' }];
    await check('Voice-call history', () => ctx.getCallReply(chat, 'voice', callMessages, () => {}));
    ctx.VideoCallModule = { state: { realCameraActive: true, lastCapturedFrame: cameraFrame } };
    await check('Video-call history and live frame', () => ctx.getCallReply(chat, 'video', callMessages, () => {}), { camera: true });
    delete ctx.VideoCallModule;
    await check('Call summary', () => ctx.generateCallSummary(chat, history), { keepCard: true });

    chat.journalStyleSettings = { mode: 'summary' };
    const journalOptions = { deferCommit: true, isAutoJournal: true };
    await check('Private journal summary', () => ctx.generateJournal(1, history.length, false, true, null,
        { ...journalOptions, targetChatId: chat.id, targetChatType: 'private' }));
    chat.journalStyleSettings.mode = 'default';
    await check('Private journal in diary style', () => ctx.generateJournal(1, history.length, false, true, null,
        { ...journalOptions, targetChatId: chat.id, targetChatType: 'private' }));
    group.history = history;
    await check('Group journal summary', () => ctx.generateJournal(1, history.length, false, true, null,
        { ...journalOptions, targetChatId: group.id, targetChatType: 'group' }));

    ctx.db.memoryTableTemplates = [{ id: 'audit', name: '测试模板', tables: [] }];
    chat.memoryTables = { boundTemplateIds: ['audit'], autoUpdateEnabled: true, autoUpdateInterval: 10 };
    chat.history = [...history, ...[1, 2, 3].map(id => message(`more-${id}`, '补充文字'))];
    await check('Memory table auto-update', () => ctx.checkAndTriggerAutoTableUpdate(chat));
    assert.equal(chat.memoryTables.autoUpdateState, 'idle');

    chat.history = [message('ask', '继续'), ...history.filter(item => item.id === 'photo' || item.id === 'described-photo' || item.id === 'only-in-ui')];
    ctx.db.characters.push({ id: 'other', history: chat.history });
    chat.history = [message('ask', '继续')];
    chat.charAwareUserFavorites = true;
    chat.awareFavoriteScope = 'all';
    ctx.db.favorites = [
        { favoriteBy: 'user', chatId: 'other', chatType: 'private', content: oversized },
        ...['photo', 'described-photo', 'only-in-ui'].map(id => ({ favoriteBy: 'user', chatId: 'other', chatType: 'private', messageId: id,
            content: id === 'only-in-ui' ? statusText : words }))
    ];
    await check('Favorites with identified photos', () => sendChat(), { keepCard: false });
    assert.equal(history[0].content, oversized);
    assert.equal(history[2].content, statusText);
}

console.log('Role API and outbound history request tests passed.');
