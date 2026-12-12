import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const replySource = fs.readFileSync(new URL('../js/modules/chat-ai/call-reply.js', import.meta.url), 'utf8');
const replyContext = vm.createContext({
    console,
    TextDecoder,
    window: {},
    globalThis: null
});
replyContext.globalThis = replyContext;
vm.runInContext(fs.readFileSync(new URL('../js/core/ui-and-content-utils.js', import.meta.url), 'utf8'), replyContext);
vm.runInContext(`${replySource}\nglobalThis.__callReplyTest = { normalizeCallResponseContent, extractCallResponseText, parseCallStreamBlock, readCallStreamResponse, getCallReply };`, replyContext);

const {
    normalizeCallResponseContent,
    extractCallResponseText,
    parseCallStreamBlock,
    readCallStreamResponse,
    getCallReply
} = replyContext.__callReplyTest;

assert.equal(normalizeCallResponseContent([{ type: 'text', text: '你' }, { type: 'text', text: '好' }]), '你好');
assert.equal(extractCallResponseText({ choices: [{ message: { content: [{ type: 'text', text: '数组内容' }] } }] }, 'newapi'), '数组内容');
assert.equal(extractCallResponseText({ candidates: [{ content: { parts: [{ text: 'Gemini' }, { text: '回复' }] } }] }, 'gemini'), 'Gemini回复');
assert.deepEqual(
    JSON.parse(JSON.stringify(parseCallStreamBlock('data: {"choices":[{"delta":{"content":"尾包"}}]}', 'custom-provider'))),
    { text: '尾包', parsed: true }
);

function makeResponse(chunks) {
    const encoder = new TextEncoder();
    return {
        body: new ReadableStream({
            start(controller) {
                chunks.forEach(chunk => controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk));
                controller.close();
            }
        })
    };
}

assert.equal(
    await readCallStreamResponse(makeResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\r\n\r\n',
        'data:{"choices":[{"delta":{"content":"好"}}]}'
    ]), 'unknown-provider'),
    '你好'
);
assert.equal(
    await readCallStreamResponse(makeResponse([
        'data:{"choices":[{"delta":{"content":"无"}}]}\n',
        'data:{"choices":[{"delta":{"content":"空行"}}]}'
    ]), 'newapi'),
    '无空行'
);
assert.equal(
    await readCallStreamResponse(makeResponse(['{"choices":[{"message":{"content":"一次性JSON"}}]}']), 'newapi'),
    '一次性JSON'
);
assert.equal(
    await readCallStreamResponse(makeResponse(['[{"candidates":[{"content":{"parts":[{"text":"Gemini流"}]}}]}]']), 'gemini'),
    'Gemini流'
);

replyContext.pad = value => String(value).padStart(2, '0');
replyContext.getLocalTimeInTimezone = () => null;
replyContext.getActiveWorldBooksContents = () => ({ before: '', middle: '', after: '' });
replyContext.getEffectivePersona = () => '测试人设';
replyContext.normalizeMessagesForProvider = messages => messages;
replyContext.getRandomValue = value => value;
const testChat = {
    myName: '用户',
    realName: '角色',
    status: '在线',
    history: [],
    maxMemory: 20
};
let capturedRequest;
replyContext.db = {
    apiSettings: {
        url: 'https://example.invalid',
        key: 'test-key',
        model: 'gemini-test',
        provider: 'gemini',
        streamEnabled: false
    }
};
replyContext.fetch = async (url, options) => {
    capturedRequest = { url, body: JSON.parse(options.body) };
    return {
        ok: true,
        async json() {
            return { candidates: [{ content: { parts: [{ text: '[角色的声音：Gemini非流式]' }] } }] };
        }
    };
};
assert.equal(await getCallReply(testChat, 'voice', [], () => {}), '[角色的声音：Gemini非流式]');
assert.match(capturedRequest.url, /:generateContent\?/);
assert.equal('stream' in capturedRequest.body, false);
assert.equal('model' in capturedRequest.body, false);
assert.equal(capturedRequest.body.generationConfig.temperature, 0.7);

replyContext.db.apiSettings = {
    url: 'https://example.invalid',
    key: 'test-key',
    model: 'compatible-test',
    provider: 'newapi',
    streamEnabled: true
};
replyContext.fetch = async () => ({
    ok: true,
    body: makeResponse(['data:{"choices":[{"delta":{"content":"[角色的声音：兼容流式]"}}]}']).body
});
let streamedText = '';
assert.equal(
    await getCallReply(testChat, 'voice', [], chunk => { streamedText += chunk; }),
    '[角色的声音：兼容流式]'
);
assert.equal(streamedText, '[角色的声音：兼容流式]');

replyContext.showErrorModal = () => {};
replyContext.showToast = () => {};
replyContext.formatTimeGap = () => '';
replyContext.filterHistoryForAI = (_, history) => history;
replyContext.showAppConfirmDialog = async () => true;
replyContext.writeOvoPngMetadata = value => value;
replyContext.readOvoPngMetadata = () => null;
vm.runInContext(fs.readFileSync(new URL('../js/core/api-and-image-utils.js', import.meta.url), 'utf8'), replyContext);
vm.runInContext(fs.readFileSync(new URL('../js/modules/cot_settings.js', import.meta.url), 'utf8'), replyContext);
replyContext.db.apiSettings = {
    url: 'https://example.invalid', key: 'test-key', model: 'gemini-4-argon', provider: 'gemini',
    streamEnabled: false, quickReplyEnabled: true
};
replyContext.db.cotSettings = { callEnabled: true };
replyContext.db.cotPresets = [{ id: 'default_call', items: [{ enabled: true, content: '通话规则' }] }];
replyContext.fetch = async (url, options) => {
    capturedRequest = { url, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[角色的声音：通话]' }] } }] }));
};
assert.equal(await getCallReply(testChat, 'voice', [{ role: 'user', type: 'voice', content: '你好' }], () => {}), '[角色的声音：通话]');
assert.equal(capturedRequest.body.contents.at(-1).role, 'user');
assert.equal(capturedRequest.body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
assert.doesNotMatch(JSON.stringify(capturedRequest.body), /__ovoReplyPrefill|thinkingBudget|\[finire\]/);

// 使用项目真实的服务响应读取函数，避免只测试简化分支。
assert.equal(extractCallResponseText({ choices: [{ message: { content: [{ text: '一' }, { text: '二' }] } }] }, 'newapi'), '一二');
assert.equal(extractCallResponseText({ candidates: [{ content: { parts: [{ thought: true, text: '隐藏' }] } }] }, 'gemini'), '');
const namedChat = { ...testChat, realName: '安宁', myName: '小林' };
const turns = [
    { role: 'ai', type: 'visual', content: '杯盖轻响。' },
    { role: 'ai', type: 'voice', content: '听得到吗？' },
    { role: 'user', type: 'voice', content: '听得到' }
];
replyContext.db.cotSettings.callEnabled = false;
await getCallReply(namedChat, 'voice', turns, () => {});
assert.deepEqual(capturedRequest.body.contents.map(turn => turn.role), ['user', 'model', 'user']);
assert.equal(capturedRequest.body.contents[1].parts[0].text, '[安宁的环境音：杯盖轻响。]\n[安宁的声音：听得到吗？]');
assert.match(JSON.stringify(capturedRequest.body), /旁白独占一行/);
await getCallReply(namedChat, 'video', turns, () => {});
assert.equal(capturedRequest.body.contents[1].parts[0].text, '[安宁的画面/环境音：杯盖轻响。]\n[安宁的声音：听得到吗？]');
assert.equal(capturedRequest.body.contents[2].parts[0].text, '[小林的声音：听得到]');

const videoSource = [
    '../src/js/modules/video-call/part-01.jsfrag',
    '../src/js/modules/video-call/part-02.jsfrag',
    '../src/js/modules/video-call/part-03.jsfrag'
].map(path => fs.readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');
const videoContext = vm.createContext({
    console,
    db: { hasSeenVideoCallAvatarHint: true },
    AbortController,
    window: {},
    document: {},
    showToast() {},
    setTimeout(callback, delay) { if (delay < 300000) callback(); return 1; },
    clearTimeout() {},
    globalThis: null
});
videoContext.globalThis = videoContext;
vm.runInContext(`${videoSource}\nglobalThis.__videoCallTest = VideoCallModule;`, videoContext);

const module = videoContext.__videoCallTest;
module.state.currentChat = {};
module.state.isCallActive = true;
const addMessage = module.addMessage;
module.addMessage = (who, type, content) => module.state.currentCallContext.push({ role: who, type, content });

module.state.currentCallContext = [];
let result = await module.parseAndAddAiResponse('[角色的声音：标准回复]');
assert.equal(result.renderedCount, 1);
assert.equal(result.usedFallback, false);
assert.equal(module.state.currentCallContext[0].content, '标准回复');

module.state.currentCallContext = [];
result = await module.parseAndAddAiResponse('没有使用通话标签的普通回复');
assert.equal(result.renderedCount, 1);
assert.equal(result.usedFallback, true);
assert.equal(module.state.currentCallContext[0].type, 'voice');

module.state.currentCallContext = [];
result = await module.parseAndAddAiResponse('<thinking>仅有内部思考</thinking>');
assert.equal(result.renderedCount, 0);
assert.equal(module.state.currentCallContext.length, 0);

const avatar = { querySelectorAll: () => [], style: {}, classList: { add() {}, remove() {} } };
const toastMessages = [];
videoContext.document.getElementById = () => avatar;
videoContext.showToast = message => toastMessages.push(message);
videoContext.getCallReply = async (chat, callType, callContext, onUpdate) => {
    onUpdate('头像点击得到的纯文本回复');
    return '头像点击得到的纯文本回复';
};
module.state.currentCallContext = [];
module.state.isGenerating = false;
module.state.isAiSpeaking = false;
module.state.isCallActive = true;
module.state.realCameraActive = false;
await module.triggerAiReply();
assert.equal(module.state.currentCallContext[0].content, '头像点击得到的纯文本回复');
assert.equal(module.state.isGenerating, false);
assert.equal(module.state.isAiSpeaking, false);

videoContext.getCallReply = async () => '';
module.state.currentCallContext = [];
module.state.isCallActive = true;
await module.triggerAiReply();
assert.equal(module.state.currentCallContext.length, 0);
assert.equal(toastMessages.at(-1), '没有收到有效回复，请点头像重试');

let resolveOldReply;
videoContext.getCallReply = () => new Promise(resolve => { resolveOldReply = resolve; });
module.state.isGenerating = false;
module.state.isAiSpeaking = false;
module.state.isCallActive = true;
const oldRequest = module.triggerAiReply();
await Promise.resolve();
module.state.replyRequestId += 1;
module.state.isGenerating = true;
module.state.isAiSpeaking = true;
resolveOldReply('已经失效的旧回复');
await oldRequest;
assert.equal(module.state.isGenerating, true);
assert.equal(module.state.isAiSpeaking, true);
module.state.isGenerating = false;
module.state.isAiSpeaking = false;

const parsed = text => Array.from(module.parseCallMessages(text).messages, item => [item.type, item.content]);
assert.deepEqual(parsed('（雨声）\n听得到吗？\n外面下雨了。'), [['visual', '雨声'], ['voice', '听得到吗？'], ['voice', '外面下雨了。']]);
assert.deepEqual(parsed('【旁白：轻笑声】在呢。你说。［安宁的声音：Yes!「是的！」］'), [
    ['visual', '轻笑声'], ['voice', '在呢。'], ['voice', '你说。'], ['voice', 'Yes!「是的！」']
]);
assert.deepEqual(parsed('<thinking>[声音：内部内容]</thinking>[声音：  ]<analysis>保密</analysis>'), []);
assert.deepEqual(parsed('[声音：原文（翻译）]'), [['voice', '原文（翻译）']]);
module.state.currentChat = namedChat;
module.state.currentCallContext = [];
module.state.callType = 'video';
module.state.initialAiResponse = '[安宁的声音：开场]';
await module.sendInitialMessage();
await module.sendUserAction('第一轮');
videoContext.getVideoCallImageProviders = () => ['mock'];
let imageSignal;
module.generateVcImage = async (prompt, providers, signal) => {
    imageSignal = signal;
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
};
videoContext.getCallReply = async () => '[安宁的声音：第一句][安宁的画面生图：{{smile}}]第二句';
await module.triggerAiReply();
assert.equal(imageSignal.aborted, false);
assert.equal(module.state.isGenerating, false);
assert.deepEqual(module.state.currentCallContext.map(m => m.content), ['开场', '第一轮', '第一句', '第二句']);
videoContext.getCallReply = async () => '[画面生图：{{sky}}]';
await module.handleRegenerate();
assert.match(toastMessages.at(-1), /只收到了画面指令/);
assert.equal(module.state.currentCallContext.at(-1).content, '第二句');
let retryContext;
videoContext.getCallReply = async (_, type, recent) => {
    retryContext = recent;
    return '[画面：灯亮了。][声音：新的答复]';
};
await module.handleRegenerate();
assert.equal(imageSignal.aborted, true);
assert.equal(retryContext.at(-1).content, '第一轮');
assert.deepEqual(module.state.currentCallContext.map(m => m.content), ['开场', '第一轮', '灯亮了。', '新的答复']);
await module.sendUserAction('第二轮');
module.generateVcImage = async () => { throw new Error('模拟生图失败'); };
videoContext.getCallReply = async () => '[画面生图：{{smile}}][声音：继续通话]';
await module.triggerAiReply();
assert.equal(module.state.currentCallContext.at(-1).content, '继续通话');
assert.equal(module.state.isGenerating, false);
videoContext.getCallReply = async () => '   ';
await module.triggerAiReply();
assert.match(toastMessages.at(-1), /没有收到有效回复/);
let fireTimeout;
videoContext.setTimeout = (fn, delay) => { if (delay === 300000) fireTimeout = fn; else fn(); };
videoContext.getCallReply = () => new Promise(() => {});
const hanging = module.triggerAiReply();
fireTimeout();
await hanging;
assert.match(toastMessages.at(-1), /超时/);
assert.equal(module.state.isGenerating, false);
videoContext.getCallReply = async () => '[声音：恢复]';
await module.triggerAiReply();
assert.equal(module.state.currentCallContext.at(-1).content, '恢复');

// 挂断并重拨时，分段定时器不能把上一通的第二句带到新通话。
let nextLine;
videoContext.setTimeout = (fn, delay) => { if (delay === 1500) nextLine = fn; else fn(); };
const pendingLines = module.parseAndAddAiResponse('[声音：第一句][声音：旧通话的第二句]');
await Promise.resolve();
module.state.replyRequestId++;
module.state.currentCallContext = [];
nextLine();
await pendingLines;
assert.equal(module.state.currentCallContext.length, 0);

// 模拟手机触摸事件，检查滑动取消长按，以及长按位置能传到重回菜单。
let press, openedAt;
const handlers = {};
const line = {
    dataset: {},
    addEventListener(name, fn) { handlers[name] = fn; },
    querySelector() { return {}; }
};
videoContext.navigator = {};
videoContext.document.createElement = () => line;
videoContext.document.getElementById = () => ({ appendChild() {}, scrollTo() {} });
videoContext.setTimeout = fn => { press = fn; return 7; };
videoContext.clearTimeout = id => { if (id === 7) press = null; };
module.showContextMenu = (...args) => { openedAt = args; };
addMessage.call(module, 'user', 'voice', '测试触摸');
const touch = { touches: [{ clientX: 41, clientY: 165 }] };
handlers.touchstart(touch);
handlers.touchmove();
assert.equal(press, null);
handlers.touchstart(touch);
press();
handlers.touchend();
assert.deepEqual(openedAt, [41, 165, 0]);

console.log('Call tests passed: streaming, history, multi-turn video, image stalls, regeneration, narration, translation, touch, timeout and recovery');
