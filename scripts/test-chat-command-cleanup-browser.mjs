// Exercise model replies, the chat timeline, browser storage, and outgoing history without external services.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const scripts = [
    'data/defaults-and-state', 'data/indexed-db', 'ui', 'generated/notification-policy',
    'core/ui-and-content-utils', 'core/bilingual-content', 'group-chat/runtime-and-private-chat',
    'modules/interactive-messages', 'modules/chat-forward', 'modules/character-relationships',
    'modules/chat-render/message-bubble', 'modules/chat-render/message-list',
    'modules/chat-render/message-reactions', 'modules/chat-files', 'modules/polls', 'modules/poke',
    'modules/more_menu', 'modules/moments-publishing', 'modules/chat-location', 'modules/character-group-invites',
    'modules/chat-ai/prompt-helpers', 'modules/chat-ai/response-and-control', 'modules/chat-ai/request-and-stream'
];
const harness = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${['base', 'layout', 'chat', 'modules/chat-files', 'modules/polls', 'modules/moments'].map(css => `<link rel="stylesheet" href="/css/${css}.css">`).join('')}
<div class="phone-screen">${read('src/html/screens/chat-core.html')}${read('src/html/screens/moments.html')}</div>
<script src="/test-dexie.js"></script>
${scripts.map(file => `<script src="/js/${file}.js"></script>`).join('')}
<script type="module">
import DOMPurify from '/js/vendor/reading/purify.es.mjs';
window.DOMPurify = DOMPurify;
window.renderChatList = () => {};
window.processToastQueue = () => { notificationQueue.length = 0; };
window.triggerHapticFeedback = () => {};
window.initDatabase();
await dexieDB.open();
window.geoPlans = 0;
window.OvoLocationSearch = { plan: () => { geoPlans++; return null; } };

function render(chat) {
    messageArea.replaceChildren();
    for (const message of chat.history) {
        const bubble = renderMessageBubble(message, false, null, chat);
        if (!bubble) continue;
        messageArea.append(bubble);
        if (currentChatType === 'private') OvoMessageReactions.decorate(bubble, chat, message);
    }
}
window.addMessageBubble = () => {};
window.openFixture = async ({ id, type, scene = false }) => {
    const user = { id: 'user-message', role: 'user', content: '[林桥的消息：测试开场]', timestamp: Date.now() };
    const person = {
        id: type === 'private' ? id : id + '-person', realName: '许禾', remarkName: '许禾', myName: '林桥',
        history: type === 'private' ? [user] : [], narrationSettings: { enabled: scene },
        characterMessageReactionsEnabled: true, chatFilesEnabled: true, momentsPostEnabled: true,
        pollEnabled: true, pollAllowCharacterInitiated: true, pokeEnabled: true, realLocation: { enabled: true }
    };
    db.characters = [person];
    db.groups = type === 'private' ? [] : [{
        id, name: '测试群', me: { nickname: '林桥' }, history: [user],
        members: [{ id: 'member', realName: '许禾', groupNickname: '许禾', originalCharId: person.id }],
        pollEnabled: true, pollAllowCharacterInitiated: true, pokeEnabled: true
    }];
    if (id === 'group-invite') await CharacterRelationships.setOption(person.id, 'groupInvites', true);
    currentChatId = id;
    currentChatType = type;
    const chat = type === 'private' ? person : db.groups[0];
    window.fixtureChat = chat;
    document.getElementById('moments-screen').classList.remove('active');
    chatRoomScreen.classList.add('active');
    render(chat);
};

window.receiveFixture = async (reply, options) => {
    await handleAiReplyContent(reply, fixtureChat, currentChatId, currentChatType, !options.allowRealLocationLookup, false, {
        suppressAutoTasks: true, ...options
    });
    render(fixtureChat);
};

window.inspectFixture = async () => {
    const saved = await (currentChatType === 'private' ? dexieDB.characters : dexieDB.groups).get(currentChatId);
    let history = getChatRequestHistory(fixtureChat, currentChatType);
    if (currentChatType === 'private') history = await OvoChatFiles.historyForRequest(fixtureChat, history, { includeText: true });
    return {
        saved: saved?.history,
        messages: serializeChatHistoryMessages(fixtureChat, currentChatType, history),
        contents: serializeChatHistoryForGemini(fixtureChat, currentChatType, history)
    };
};
window.ready = true;
</script></html>`;

const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(harness);
        return;
    }
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    const contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
    try {
        const body = url.pathname === '/test-dexie.js' ? fs.readFileSync(require.resolve('dexie')) : fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': contentType }).end(body);
    } catch (_) { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

const actor = '许禾';
const before = '这句在指令前面';
const after = '这句在指令后面';
const say = text => `[${actor}的消息：${text}]`;
const poll = data => '<poll-action>' + JSON.stringify({ actor, ...data }) + '</poll-action>';
const place = { source: 'role', name: '测试图书馆', address: '测试路1号', city: '上海', lat: 31.2, lng: 121.5, coordinateSystem: 'wgs84' };
const locationOptions = { allowRealLocationLookup: true, serverLocation: { actor, state: 'success', place } };
const location = keyword => '[OVO-SEARCH:' + JSON.stringify({ actor, city: '上海', keyword, exact: true });
const file = content => JSON.stringify([{ name: '测试便签.txt', content }]);

let browser;
try {
    const executablePath = process.env.OVO_TEST_CHROMIUM || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    const page = await browser.newPage({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await page.goto(origin);
    await page.waitForFunction(() => window.ready);
    const timeline = page.locator('#message-area');
    const receive = (reply, options = {}) => page.evaluate(({ reply, options }) => receiveFixture(reply, options), { reply, options });
    const open = (id, type = 'private', scene = false) => page.evaluate(settings => openFixture(settings), { id, type, scene });
    async function verifyBlocked(reply, pattern, options) {
        const surrounding = await Promise.all([before, after].map(text => timeline.getByText(text, { exact: true }).count()));
        await receive(reply, options);
        assert.equal(await timeline.getByText(before, { exact: true }).count(), surrounding[0] + 1);
        assert.equal(await timeline.getByText(after, { exact: true }).count(), surrounding[1] + 1);
        assert.doesNotMatch(await timeline.innerText(), pattern);
        const record = await page.evaluate(() => inspectFixture());
        for (const result of Object.values(record)) {
            const data = JSON.stringify(result);
            assert.match(data, new RegExp(before));
            assert.match(data, new RegExp(after));
            assert.doesNotMatch(data, pattern);
        }
    }

    await open('reaction');
    const reactionOptions = { reactionRound: [{ id: 'user-message' }] };
    await verifyBlocked(say(before) + '<表态>1 👍</表态>\n' + say(after), /[<>]表态|\/表态/, reactionOptions);
    await verifyBlocked(say(before) + '\n<表态>1 👍\n' + say(after), /[<>]表态|\/表态/, reactionOptions);
    assert.equal(await page.evaluate(() => fixtureChat.history[0].reactionEmoji), undefined);
    await receive('<表态>1 🎉</表态>', reactionOptions);
    await timeline.getByText('🎉', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => fixtureChat.history[0].reactionEmoji), '🎉');
    const reactionPrompt = () => page.evaluate(() => OvoMessageReactions.prompt(fixtureChat,
        OvoMessageReactions.prepareRound(fixtureChat, fixtureChat.history)));
    await receive('<表态>1 👩🏽‍💻</表态>', reactionOptions);
    await timeline.getByText('👩🏽‍💻', { exact: true }).waitFor();
    assert.equal((await page.evaluate(() => inspectFixture())).saved[0].reactionEmoji, '👩🏽‍💻');
    await open('reaction-other');
    assert.match(await reactionPrompt(), /👩🏽‍💻/);
    await receive('<表态>1 👩🏽‍💻</表态>', reactionOptions);
    assert.equal((await reactionPrompt()).split('👩🏽‍💻').length, 2);
    for (const bad of ['💫💫', 'hello', '1', '💫abc']) {
        await receive('<表态>1 ' + bad + '</表态>', reactionOptions);
    }
    await receive('<表态>2 💫</表态>', reactionOptions);
    await page.evaluate(() => {
        const api = OvoMessageReactions;
        api.stageReply(fixtureChat, api.prepareRound(fixtureChat, fixtureChat.history),
            { index: 0, emoji: '💫' }).finish(false);
        fixtureChat.characterMessageReactionsEnabled = false;
    });
    await receive('<表态>1 💫</表态>', reactionOptions);
    assert.equal(await reactionPrompt(), '');
    await page.evaluate(() => { fixtureChat.characterMessageReactionsEnabled = true; });
    assert.doesNotMatch(await reactionPrompt(), /💫/);
    assert.equal(await page.evaluate(() => fixtureChat.history[0].reactionEmoji), '👩🏽‍💻');
    console.log('Message reactions passed.');

    await open('files');
    await verifyBlocked(say(before) + '<<<OVO_FILES>>>\n' + file('坏附件正文') + '\n' + say(after), /OVO_FILES|坏附件正文|测试便签\.txt/);
    await verifyBlocked(say(before) + '\n<<<OVO_FILES>>>\n[{"name":"坏附件正文"\n' + say(after), /OVO_FILES|坏附件正文/);
    assert.equal(await timeline.locator('.ovo-file-card').count(), 0);
    await receive('<<<OVO_FILES>>>\n' + file('正常附件正文，包含标记 <<<OVO_FILES>>>。'));
    await timeline.getByText('测试便签.txt').waitFor();
    const preview = timeline.getByRole('button', { name: '预览' });
    await preview.tap();
    const dialog = page.getByRole('dialog', { name: '文件预览' });
    await dialog.getByText('正常附件正文，包含标记 <<<OVO_FILES>>>。').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await preview.evaluate(button => button === document.activeElement));
    console.log('File attachments passed.');

    for (const type of ['private', 'group']) {
        await open('poll-' + type, type);
        const question = '正常投票';
        await verifyBlocked(say(before) + '\n<poll-action>' + JSON.stringify({ action: 'create', actor, question: '坏投票', options: ['甲', '乙'] }, null, 2) + '\n' + say(after), /poll-action|坏投票/);
        assert.equal(await timeline.locator('.ovo-poll-card').count(), 0);
        await receive(poll({ action: 'create', question, options: ['甲', '乙'] }));
        await timeline.getByText(question, { exact: true }).waitFor();
        const pollId = await page.evaluate(() => fixtureChat.history.find(message => message.type === 'poll').id);
        await receive(poll({ action: 'vote', pollId, choices: ['o1'] }));
        assert.deepEqual(await page.evaluate(() => Object.values(fixtureChat.history.find(message => message.type === 'poll').poll.votes)), [['o1']]);
        await receive(poll({ action: 'close', pollId }));
        assert.equal(await page.evaluate(() => fixtureChat.history.find(message => message.type === 'poll').poll.status), 'closed');
        console.log('Poll create, vote, close, and cleanup passed in ' + type + ' chat.');
    }

    await open('moments');
    const momentsOptions = { suppressAutoTasks: false, allowMomentsPost: true };
    await verifyBlocked(say(before) + '[发动态]\n正文：坏动态正文\n[结束动态]\n' + say(after), /发动态|结束动态|坏动态正文/, momentsOptions);
    await verifyBlocked(say(before) + '\n[发动态\n正文：坏动态正文\n' + say(after), /发动态|结束动态|坏动态正文/, momentsOptions);
    assert.equal(await page.evaluate(() => db.moments?.posts?.length || 0), 0);
    await receive('[发动态]\n正文：正常动态正文\n[结束动态]', momentsOptions);
    await page.waitForFunction(() => db.moments?.posts?.some(post => post.text === '正常动态正文'));
    await page.evaluate(() => { document.getElementById('moments-screen').classList.add('active'); MomentsPublishing.renderFeed(); });
    await page.locator('#moments-feed').getByText('正常动态正文').waitFor();
    console.log('Character moments passed.');

    for (const type of ['private', 'group']) {
        await open('poke-' + type, type);
        await verifyBlocked(say(before) + '[POKE:actor=许禾|target=]\n' + say(after), /POKE:|actor=|target=/);
        assert.equal(await page.evaluate(() => fixtureChat.history.filter(message => message.type === 'poke').length), 0);
        await receive('[POKE:actor=许禾|target=用户]');
        await timeline.getByText(/许禾拍了拍你/).waitFor();
        console.log('Poke passed in ' + type + ' chat.');

        await open('location-' + type, type);
        const plansBefore = await page.evaluate(() => geoPlans);
        await verifyBlocked(say(before) + '\n' + location('坏地点查询') + '\n' + say(after), /OVO-SEARCH|坏地点查询/, locationOptions);
        assert.equal(await page.evaluate(() => geoPlans), plansBefore);
        await receive(location('测试图书馆') + ']', locationOptions);
        await timeline.getByText('测试图书馆', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => geoPlans), plansBefore + 1);
        console.log('Location lookup passed in ' + type + ' chat.');
    }

    await open('group-invite');
    await verifyBlocked(say(before) + '\n[许禾邀请林桥加入群聊 坏邀请]\n' + say(after), /坏邀请|邀请林桥加入群聊/);
    assert.equal(await timeline.locator('.role-group-invite').count(), 0);
    await receive(say('想邀请林桥加入群聊的话，可以慢慢聊。'));
    await timeline.getByText('想邀请林桥加入群聊的话，可以慢慢聊。').waitFor();
    await receive('[许禾邀请林桥加入群聊：周末清单]', { suppressAutoTasks: false });
    const inviteCard = timeline.locator('.role-group-invite');
    await inviteCard.getByText('周末清单', { exact: true }).waitFor();
    await inviteCard.getByRole('button', { name: '加入', exact: true }).tap();
    await inviteCard.getByText('已加入', { exact: true }).waitFor();
    assert.ok(await page.evaluate(async () => (await dexieDB.groups.toArray()).some(group => group.name === '周末清单')));
    console.log('Group invitation passed.');

    await open('scene', 'private', true);
    const sceneMarkup = /<\/?(?:scene_reply|narration|dialogue|poll-action)\b|坏剧情片段|坏旁白后指令|POKE:|拍一拍事件/;
    await verifyBlocked(say(before) + '\n<scene_reply>\n<narration>坏剧情片段</narration>\n[POKE:actor=许禾|target=用户]\n' + say(after), sceneMarkup);
    await verifyBlocked('<scene_reply>\n<narration>许禾把书放在桌上。</narration>\n<dialogue>今天看这一页吧。</dialogue>\n</scene_reply>\n' + say(before) + '\n<poll-action>坏旁白后指令\n' + say(after), sceneMarkup);
    await timeline.locator('.scene-narration').getByText('许禾把书放在桌上。').waitFor();
    await timeline.locator('.scene-dialogue').getByText('今天看这一页吧。').waitFor();
    console.log('Scene replies passed.');
    assert.deepEqual(errors, []);
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
