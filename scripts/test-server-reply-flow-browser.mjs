import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createBackgroundRuntime } from '../server/push/background.mjs';
import { createPushServer } from '../server/push/server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));
const token = 'a'.repeat(64);
const scripts = [
    'js/generated/notification-policy.js', 'js/core/ui-and-content-utils.js', 'js/core/api-and-image-utils.js',
    'js/modules/sticker.js', 'js/modules/chat-location.js', 'js/modules/reminder.js',
    'js/modules/chat-ai/response-and-control.js', 'js/core/push-notifications.js', 'js/core/server-background.js'
];
const picture = 'data:image/png;base64,QUJD';
const time = Date.now();
const contents = {
    first: '[收藏表情：msg_fixture]\n[安宁的消息：这张表情真可爱]',
    second: '[发送收藏表情：msg_fixture]\n[OVO-SEARCH:{"actor":"安宁","city":"杭州","country":"CN","keyword":"西湖","exact":true,"reference":false}]'
};
const runtime = createBackgroundRuntime({
    store: new Map(), execute: async request => ({ content: contents[request.body.model] }),
    notify: async () => 'accepted', now: () => time,
    findLocation: async () => ({ state: 'success', place: {
        name: '西湖', source: 'role', lat: 30.25, lng: 120.14, coordinateSystem: 'gcj02', country: 'CN'
    } })
});
const site = http.createServer((req, res) => {
    if (req.url === '/') {
        const data = scripts.map(name => '<script src="/' + name + '"></script>').join('');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><meta charset="utf-8">
            <main id="chat-room-screen" class="active"></main>
            <script>
            const initial = { id: 'local_chat', realName: '安宁', myName: '小雨', realLocation: { enabled: true },
                roleStickerCollectionEnabled: true, history: [{ id:'msg_fixture', role:'user',
                content:'[小雨发送的表情包：害羞]', stickerData:${JSON.stringify(picture)} }] };
            window.db = { characters:[JSON.parse(localStorage.getItem('fixture-chat') || 'null') || initial], groups:[], myStickers:[], apiSettings:{} };
            window.currentChatId = initial.id;
            window.currentChatType = 'private';
            window.renderMessages = window.renderChatList = window.addMessageBubble = window.showToast = () => {};
            window.saveCharacter = async () => { localStorage.setItem('fixture-chat', JSON.stringify(db.characters[0])); return true; };
            </script>${data}<script>
            OvoServerBackground.init();
            window.queueFixture = async model => {
                const [chat] = db.characters;
                const round = RoleStickerCollection.prepareRound(chat, chat.history);
                return OvoServerBackground.queuePrepared(chat, { endpoint:'https://fixture.example/api', provider:'openai',
                    headers:{}, body:{ model, messages:[] } }, undefined, {
                    stickerRound: RoleStickerCollection.snapshotRound(round),
                    ...(model === 'second' && { locationActor:'安宁' })
                });
            };
            </script>`);
        return;
    }
    const file = req.url.slice(1);
    if (!scripts.includes(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(readFileSync(new URL('../' + file, import.meta.url)));
});
const origin = await listen(site);
const server = createPushServer({ clientToken: token, sendToken: 'b'.repeat(64), publicKey: '',
    allowedOrigins: [origin], store: new Map(), sendNotification: async () => {}, background: { request: runtime.request, tick: async () => {} } });
let browser;
try {
    const service = await listen(server);
    const [, { profile }] = runtime.request('/background/register', 'POST', {});
    browser = await chromium.launch({ headless: true, executablePath: process.env.OVO_TEST_CHROMIUM });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await context.addInitScript(settings => {
        if (!localStorage.getItem('ovo-server-background')) localStorage.setItem('ovo-server-background', JSON.stringify(settings));
    }, { profile, handoff: true, chats: ['local_chat'], url: service, key: token });
    const errors = [];
    const openPage = async () => {
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin);
        return page;
    };
    let page = await openPage();
    assert.equal(await page.evaluate(() => queueFixture('first')), true);
    await page.close();
    await runtime.tick();
    page = await openPage();
    await page.waitForFunction(() => db.characters[0].roleStickerCollection?.length === 1);
    assert.equal(await page.evaluate(() => db.characters[0].roleStickerCollection[0].data), picture);
    await page.waitForFunction(() => !OvoServerBackground.hasPending('local_chat'));
    assert.equal(await page.evaluate(() => queueFixture('second')), true);
    await page.close();
    await runtime.tick();
    page = await openPage();
    await page.waitForFunction(() => db.characters[0].history.some(message => message.location?.name === '西湖'));
    const state = await page.evaluate(() => db.characters[0]);
    assert.equal(state.history.filter(message => message.roleStickerName === '害羞').length, 1);
    assert.equal(state.history.find(message => message.roleStickerName).stickerData, picture);
    assert.equal(state.roleStickerCollection.length, 1);
    assert.equal(state.history.find(message => message.location?.name === '西湖').location.lat, 30.25);
    await page.reload();
    await page.waitForFunction(() => db.characters[0].history.some(message => message.location?.name === '西湖'));
    assert.equal(await page.evaluate(() => db.characters[0].history.filter(message => message.roleStickerName).length), 1);
    assert.deepEqual(errors, []);
    console.log('Closed-browser reply, sticker persistence and reuse, server map results and replay deduplication passed.');
} finally {
    await browser?.close();
    await close(server);
    await close(site);
}
