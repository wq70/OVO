// Set NODE_PATH to the Playwright installation and OVO_TEST_CHROMIUM to a browser executable if needed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createBackgroundRuntime } from '../server/push/background.mjs';
import { createPublicBackground } from '../server/push/public-background.mjs';
import { createPushServer } from '../server/push/server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const markup = read('src/html/screens/magic-storage-peek.html').split('        <div id="storage-analysis-screen"')[0];
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const close = server => new Promise(resolve => server.close(resolve));
const token = 'a'.repeat(64);
const deviceId = 'c'.repeat(64);
const password = process.env.OVO_VALIDATION_PUBLIC_PASSWORD || 'fixture-password';
class MemoryStore extends Map {
    entries() { return [...super.entries()]; }
    deleteWhere(matches) { for (const key of this.keys()) if (matches(key)) this.delete(key); }
}
const records = new MemoryStore();
const publicDevices = new MemoryStore();
const publicRooms = new MemoryStore();
const { promise: result, resolve: sendReply } = Promise.withResolvers();
const { promise: pushed, resolve: savePush } = Promise.withResolvers();
const { promise: publicResult, resolve: sendPublicReply } = Promise.withResolvers();
const { promise: publicPushed, resolve: savePublicPush } = Promise.withResolvers();
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/browser-fixture', keys: {
    p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)], 65).toString('base64url'), auth: Buffer.alloc(16).toString('base64url')
} };
const backend = createBackgroundRuntime({ store: records, execute: () => result, notify: async (device, payload) => {
    savePush({ device, payload });
    return 'accepted';
} });
const forwarded = [];
const publicTests = [];
const publicBackend = createPublicBackground({ sessions: publicDevices, rooms: publicRooms, execute: request => { forwarded.push(request); return publicResult; },
    sendNotification: async (_subscription, payload) => {
        const notice = JSON.parse(payload);
        if (notice.appearance?.test) publicTests.push(notice);
        else savePublicPush(notice);
    }, publicKey: '', password });
const harness = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/layout.css"><link rel="stylesheet" href="/css/settings.css">
<div class="phone-screen">${markup}<div id="chat-room-screen"><input id="draft"></div></div>
<script src="/js/generated/notification-policy.js"></script><script src="/js/core/notification-runtime.js"></script>
<script src="/js/core/push-notifications.js"></script><script src="/js/core/server-background.js"></script><script src="/js/settings/notification-settings.js"></script>
<script>
const first = {id:'char_an',realName:'安宁',persona:'温和',history:[]};
const second = {id:'char_lin',realName:'林雨',history:[]};
window.db={characters:[{...first,myName:'个人姓名',history:JSON.parse(localStorage.getItem('testHistory') || '[]')},second,
    ...Array.from({length:26},(_,index)=>({id:'char_'+index,realName:'测试角色 '+String(index+1).padStart(2,'0'),history:[]}))],magicRoom:{sysNotifEnabled:true,sysNotifAppearance:JSON.parse(localStorage.getItem('testAppearance') || 'null')}};
window.currentChatType='private';window.currentChatId='char_an';window.openChatRoom=(id,type)=>{window.opened=[id,type]};
window.renderMessages=()=>{};window.renderChatList=()=>{};window.showToast=()=>{};
window.saveGlobalSettings=async()=>{localStorage.setItem('testAppearance',JSON.stringify(db.magicRoom.sysNotifAppearance));return true};
window.saveCharacter=async id=>{if(id==='char_an') localStorage.setItem('testHistory',JSON.stringify(db.characters[0].history)); return true;};
window.handleAiReplyContent=async(content,chat,id,type,background,blocked,options)=>{
    chat.history.push({id:options.serverJobId,replyRequestId:options.serverJobId,role:'assistant',content});
    return saveCharacter(id);
};
Object.defineProperty(Notification,'permission',{value:'granted',configurable:true});
OvoPush.connect=async settings=>settings.mode==='public'?(await OvoPush.request(settings,'/subscriptions','POST',{ subscription:${JSON.stringify(subscription)} })).deviceId:${JSON.stringify(deviceId)};
OvoPush.disconnect=async()=>{};
OvoPush.test=async(settings,deviceId,appearance)=>OvoPush.request(settings,'/test','POST',{deviceId,appearance});
document.getElementById('magic-room-screen').classList.add('active');
document.querySelector('[data-magic-room-panel="prompts"]').hidden=true;
document.querySelector('[data-magic-room-panel="runtime"]').hidden=false;
OvoServerBackground.init(); OvoServerBackground.setup(document.getElementById('ovo-bg-panel'));
OvoNotificationSettings.setup(document.getElementById('magic-room-screen'));
</script></html>`;
const site = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(harness); return; }
    const files = ['/css/base.css', '/css/layout.css', '/css/settings.css', '/css/ovo-background-guide.css', '/css/ovo-background-guide-fonts.css', '/js/generated/notification-policy.js', '/js/core/notification-runtime.js', '/js/core/push-notifications.js', '/js/core/server-background.js', '/js/settings/notification-settings.js'];
    if (pathname === '/ovo-background-deployment.tar.gz') {
        res.setHeader('Content-Type', 'application/gzip');
        res.end(fs.readFileSync(path.join(root, pathname.slice(1))));
        return;
    }
    if (!files.includes(pathname)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
    res.end(read('.' + pathname));
});
let server;
let browser;
try {
    const origin = await listen(site);
    server = createPushServer({ clientToken: token, sendToken: 'b'.repeat(64), publicKey: '', allowedOrigins: [origin],
        store: new Map(), sendNotification: async () => {}, background: backend, publicBackground: publicBackend });
    const service = await listen(server);
    browser = await chromium.launch({ headless: true, ...(process.env.OVO_TEST_CHROMIUM ? { executablePath: process.env.OVO_TEST_CHROMIUM } : {}) });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await context.addInitScript(value => { window.OVO_PUBLIC_BACKGROUND_URL = value; }, service);
    let page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    assert.equal(records.size, 0, 'opening settings makes no server registration');
    assert.equal(await page.locator('#ovo-bg-panel').evaluate(panel => panel.parentElement.id), 'magic-room-panel-runtime');
    assert.equal(await page.locator('#ovo-bg-url').isVisible(), false);
    await page.getByRole('group', { name: '后台方式' }).getByText('自建服务器', { exact: true }).click();
    await page.locator('#ovo-bg-url').fill(service);
    await page.locator('#ovo-bg-key').fill(token);
    const guideTrigger = page.getByRole('button', { name: '部署说明', exact: true });
    const guide = page.getByRole('dialog', { name: '部署说明', exact: true });
    const guideBody = guide.getByRole('region', { name: '部署说明正文' });
    await page.setViewportSize({ width: 320, height: 540 });
    await guideTrigger.tap();
    assert.ok(await guide.evaluate(async dialog => {
        await document.fonts.ready;
        const fonts = [...document.fonts].filter(font => font.family.startsWith('OVO Guide'));
        const rect = dialog.getBoundingClientRect();
        return dialog.matches(':modal') && fonts.length === 2 && fonts.every(font => font.status === 'loaded') &&
            Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1 &&
            Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 1;
    }));
    assert.ok(await guide.getByRole('heading', { name: '部署说明' }).evaluate(title => title === document.activeElement));
    assert.ok(await guideBody.evaluate(body => body.scrollHeight > body.clientHeight && body.scrollWidth <= body.clientWidth));
    const download = page.waitForEvent('download');
    await guide.getByRole('link', { name: '下载部署包' }).tap();
    assert.equal((await download).suggestedFilename(), 'ovo-background-deployment.tar.gz');
    assert.equal(context.pages().length, 1);
    const checkGuideClosed = async () => {
        await guide.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !history.state?.ovoBackgroundGuide && document.activeElement?.id === 'ovo-bg-open-guide');
    };
    await guide.getByRole('button', { name: '关闭', exact: true }).tap();
    await checkGuideClosed();
    await guideTrigger.tap();
    await page.touchscreen.tap(5, 5);
    await checkGuideClosed();
    await guideTrigger.tap();
    await page.goBack();
    await checkGuideClosed();
    await guideTrigger.tap();
    await guide.getByRole('button', { name: '关闭部署说明' }).tap();
    await checkGuideClosed();
    await guideTrigger.tap();
    const touch = await context.newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 160, y: 385 }] });
    for (let y = 365; y >= 220; y -= 20) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 160, y }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await page.waitForFunction(() => document.querySelector('.ovo-bg-guide-body').scrollTop > 0);
    await page.keyboard.press('Escape');
    await checkGuideClosed();
    await guideTrigger.click();
    assert.equal(await guideBody.evaluate(body => body.scrollTop), 0);
    await page.keyboard.press('Escape');
    await checkGuideClosed();
    assert.equal(await page.locator('#ovo-bg-url').inputValue(), service);
    assert.equal(await page.locator('#ovo-bg-key').inputValue(), token);
    await page.setViewportSize({ width: 390, height: 844 });
    const choiceButton = page.locator('#ovo-bg-chats');
    const pick = () => page.getByRole('dialog', { name: '选择角色', exact: true });
    const picker = pick();
    const search = picker.getByRole('searchbox', { name: '搜索角色' });
    await choiceButton.tap();
    assert.ok(await picker.isVisible());
    assert.equal(await picker.getByRole('checkbox').count(), 28);
    assert.ok(await picker.locator('[data-bg-options]').evaluate(list => list.scrollHeight > list.clientHeight));
    assert.ok(await picker.getByRole('button', { name: '完成' }).isVisible());
    assert.ok(await search.evaluate(input => input === document.activeElement));
    await search.fill('测试角色 2');
    assert.equal(await picker.getByRole('checkbox').count(), 7);
    await picker.getByRole('button', { name: '全选当前结果' }).tap();
    assert.equal(await picker.getByRole('checkbox', { checked: true }).count(), 7);
    await page.keyboard.press('Escape');
    assert.equal(await picker.isVisible(), false);
    assert.equal(await choiceButton.locator('[data-bg-count]').textContent(), '全部会话');
    assert.ok(await choiceButton.evaluate(button => button === document.activeElement));
    await choiceButton.tap();
    await page.mouse.click(1, 1);
    assert.equal(await picker.isVisible(), false, 'backdrop closes the top dialog');
    await choiceButton.tap();
    await search.fill('安宁');
    await picker.getByRole('checkbox', { name: '安宁', exact: true }).check();
    await picker.getByRole('button', { name: '完成' }).tap();
    assert.equal(await choiceButton.locator('[data-bg-count]').textContent(), '已选 1 个');
    assert.equal(await page.locator('#ovo-bg-url').inputValue(), service, 'opening and closing picker preserves parent form');
    const editNotification = async (content, test = false) => {
        const opener = page.locator('[data-bg-notification-settings]');
        await opener.tap();
        const dialog = page.getByRole('dialog', {name:'通知外观与合并', exact:true});
        await dialog.getByRole('button', { name: '微信风', exact: true }).tap();
        await dialog.locator('[data-notify-content]').selectOption(content);
        if (test) {
            await dialog.getByRole('button', {name:'测试后台推送', exact:true}).tap();
            const result = page.locator('dialog.ovo-bg-result[open]');
            await result.waitFor({ state: 'visible' });
            assert.equal(await result.locator('h2').textContent(), '已发送测试推送', await result.textContent());
            await result.getByRole('button', { name: '知道了', exact: true }).tap();
        }
        await dialog.locator('[data-notify-save]').tap();
        await dialog.waitFor({state:'hidden'});
        await page.getByRole('dialog', { name: '通知设置已保存', exact: true }).getByRole('button', { name: '知道了', exact: true }).tap();
        assert.ok(await opener.evaluate(el => document.activeElement === el));
    };
    await editNotification('short');
    await page.locator('#ovo-bg-connect').click();
    await page.waitForFunction(() => OvoServerBackground.active('char_an'));
    await page.getByRole('button', { name: '知道了', exact: true }).tap();
    assert.equal(await page.evaluate(() => OvoServerBackground.active('char_lin')), false);
    await page.locator('#ovo-bg-subscribe').click();
    await page.waitForFunction(() => document.querySelector('[data-bg-push-state]').textContent.includes('已开启'));
    await page.getByRole('button', { name: '知道了', exact: true }).tap();
    await page.evaluate(async () => {
        const draft = document.getElementById('draft');
        draft.value = '草稿内容';
        OvoServerBackground.storeDraft(draft, 'char_an', 'private');
        db.characters[0].history.push({ id: 'msg_1', role: 'user', content: '今天过得怎样？', timestamp: Date.now() });
        await saveCharacter('char_an');
        if (!await OvoServerBackground.queuePrepared(db.characters[0], { endpoint:'https://original.example.com/v1/chat/completions', provider:'newapi', headers:{ Authorization:'Bearer private-fixture' }, body:{ model:'as-selected', messages:[{ role:'user', content:'今天过得怎样？' }] } })) throw Error('消息未交给服务器');
    });
    await page.close();
    sendReply({ content: '今天很好。' });
    const push = await Promise.race([pushed, new Promise((_, reject) => setTimeout(() => reject(new Error('关闭网页后未生成测试通知')), 8000).unref())]);
    assert.deepEqual([push.device, push.payload.title, push.payload.body], [deviceId, '安宁', '今天很好。']);
    assert.equal(push.payload.appearance.group, 'merge');
    assert.equal(push.payload.appearance.iconTheme, 'wechat');
    page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/#ovoBackgroundChat=char_an`);
    await page.waitForFunction(() => db.characters[0].history.some(message => message.content === '今天很好。'));
    assert.deepEqual(await page.evaluate(() => opened), ['char_an', 'private']);
    assert.equal(await page.evaluate(() => {
        const draft = document.getElementById('draft');
        OvoServerBackground.restoreDraft(draft, 'char_an', 'private');
        return draft.value;
    }), '草稿内容');
    await page.locator('#ovo-bg-disconnect').click();
    await page.waitForFunction(() => !OvoServerBackground.active('char_an'));
    await page.getByRole('button', { name: '知道了', exact: true }).tap();
    assert.equal(records.size, 0, 'stopping removes the server profile and its conversation');

    await page.getByText('公共服务', { exact: true }).tap();
    assert.equal(await page.locator('#ovo-bg-key').isVisible(), false, 'public setup does not ask the user for a token');
    assert.equal(publicDevices.size, 0, 'choosing public mode does not register until confirmed');
    await page.locator('#ovo-bg-chats').tap();
    await pick().getByRole('button', { name: '全选当前结果' }).tap();
    await pick().getByRole('button', { name: '清空已选' }).tap();
    await pick().getByRole('searchbox', { name: '搜索角色' }).fill('安宁');
    await pick().getByRole('checkbox', { name: '安宁', exact: true }).check();
    await pick().getByRole('button', { name: '完成' }).tap();
    const publicButton = page.getByRole('button', { name: '启用公共后台' });
    const accessDialog = page.getByRole('dialog', { name: '公共后台仅限受邀使用' });
    await publicButton.tap();
    await accessDialog.getByText('为保护聊天隐私', { exact: false }).waitFor();
    assert.ok(await accessDialog.evaluate(el => el.matches(':modal')));
    assert.equal(await accessDialog.getByLabel('访问密码').getAttribute('type'), 'password');
    const below = await publicButton.boundingBox();
    await page.touchscreen.tap(below.x + below.width / 2, below.y + below.height / 2);
    assert.equal(publicDevices.size, 0, 'the covered button cannot enable public service');
    if (!await accessDialog.isVisible()) {
        await page.waitForFunction(() => !history.state?.ovoPublicAccess);
        await publicButton.tap();
    }
    await page.keyboard.press('Escape');
    await accessDialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !history.state?.ovoPublicAccess && document.activeElement?.id === 'ovo-bg-connect');
    await publicButton.tap();
    await page.evaluate(() => history.back());
    await accessDialog.waitFor({ state: 'hidden' });
    await publicButton.tap();
    await accessDialog.getByLabel('访问密码').fill('wrong');
    await accessDialog.getByRole('button', { name: '验证并启用' }).tap();
    await accessDialog.getByText('密码不正确，请检查后重试。', { exact: true }).waitFor();
    assert.equal(publicDevices.size, 0);
    await accessDialog.getByLabel('访问密码').fill(password);
    await accessDialog.getByLabel('访问密码').press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-bg-state]').textContent === '公共 · 已连接');
    await accessDialog.waitFor({ state: 'hidden' });
    assert.equal(publicDevices.size, 1);
    assert.equal(await page.evaluate(() => Object.hasOwn(JSON.parse(localStorage.getItem('ovo-server-background')), 'password')), false);
    const room = publicRooms.entries()[0][1];
    assert.deepEqual(room.jobs, [], 'opening public setup uploads no conversation');
    await page.locator('#ovo-bg-subscribe').tap();
    await page.waitForFunction(() => document.querySelector('[data-bg-push-state]').textContent.includes('已开启'));
    await page.getByRole('button', { name: '知道了', exact: true }).tap();
    await editNotification('hidden', true);
    assert.deepEqual([publicTests[0].title, publicTests[0].body], ['OVO', '有新消息']);
    assert.equal(publicTests[0].appearance.iconTheme, 'wechat');
    const [deviceIndex, { accessProof, ...legacyDevice }] = publicDevices.entries()[0];
    publicDevices.set(deviceIndex, legacyDevice);
    await page.reload();
    await page.getByText('公共 · 待验证', { exact: true }).waitFor();
    await page.getByRole('button', { name: '验证访问密码' }).tap();
    await accessDialog.getByLabel('访问密码').fill(password);
    await accessDialog.getByRole('button', { name: '验证并启用' }).tap();
    await page.getByText('公共 · 已连接', { exact: true }).waitFor();
    await accessDialog.waitFor({ state: 'hidden' });
    assert.equal(publicDevices.get(deviceIndex).profile, legacyDevice.profile);
    assert.equal(publicDevices.get(deviceIndex).accessProof, accessProof);
    assert.equal(await page.locator('[data-bg-count]').textContent(), '已选 1 个');
    await page.evaluate(async () => {
        db.characters[0].history.push({ id: 'msg_public', role: 'user', content: '公共服务的短消息', timestamp: Date.now() });
        await saveCharacter('char_an');
        if (!await OvoServerBackground.queuePrepared(db.characters[0], { endpoint:'https://original.example.com/v1/chat/completions', provider:'newapi', headers:{ Authorization:'Bearer public-fixture' }, body:{ model:'as-selected', messages:[{ role:'user', content:'公共服务的短消息' }], stream:true } })) throw Error('服务器未确认收件');
    });
    await page.close();
    sendPublicReply({ content: '公共回复完成。' });
    const publicNotice = await Promise.race([publicPushed, new Promise((_, reject) => setTimeout(() => reject(new Error('关闭网页后未生成公共通知')), 8000).unref())]);
    assert.deepEqual([publicNotice.title, publicNotice.body], ['OVO', '有新消息']);
    assert.equal(publicNotice.appearance.iconTheme, 'wechat');
    assert.equal(forwarded[0].body.model, 'as-selected');
    assert.equal(forwarded[0].headers.authorization, 'Bearer public-fixture');
    page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/#ovoBackgroundChat=char_an`);
    await page.waitForFunction(() => db.characters[0].history.some(message => message.content === '公共回复完成。'));
    await page.locator('#ovo-bg-disconnect').tap();
    await page.waitForFunction(() => !OvoServerBackground.active('char_an'));
    await page.getByRole('button', { name: '知道了', exact: true }).tap();
    assert.equal(publicDevices.size, 0);
    assert.equal(publicRooms.size, 0);
    await page.setViewportSize({ width: 320, height: 600 });
    await page.getByText('公共服务', { exact: true }).tap();
    const narrowAccess = page.getByRole('dialog', { name: '公共后台仅限受邀使用' });
    await page.getByRole('button', { name: '启用公共后台' }).tap();
    assert.ok(await narrowAccess.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await narrowAccess.getByRole('button', { name: '取消' }).tap();
    await narrowAccess.waitFor({ state: 'hidden' });
    await page.locator('#ovo-bg-chats').tap();
    assert.ok(await pick().getByRole('button', { name: '完成' }).isVisible());
    assert.ok(await pick().locator('[data-bg-options]').evaluate(list => list.scrollHeight > list.clientHeight));
    await pick().getByRole('button', { name: '取消' }).tap();
    const narrowOpener = page.locator('[data-bg-notification-settings]');
    await narrowOpener.tap();
    const narrowDialog = page.getByRole('dialog', {name:'通知外观与合并', exact:true});
    assert.ok(await narrowDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= 445));
    const content = narrowDialog.getByRole('region', {name:'通知设置内容'});
    assert.ok(await content.evaluate(el => el.scrollHeight > el.clientHeight));
    assert.notEqual(await content.evaluate(el => getComputedStyle(el).scrollbarColor), 'auto');
    const toggle = narrowDialog.getByRole('switch', {name:'正在看这个聊天时也提醒'});
    await narrowDialog.getByText('正在看这个聊天时也提醒', {exact:true}).tap();
    assert.equal(await toggle.isChecked(), true);
    await toggle.focus();
    await page.keyboard.press('Space');
    assert.equal(await toggle.isChecked(), false);
    const iconSelect = narrowDialog.getByRole('combobox', {name:'通知图标', exact:true});
    await iconSelect.selectOption('ovo');
    await iconSelect.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await iconSelect.inputValue(), 'avatar');
    await iconSelect.selectOption('ovo');
    await page.waitForFunction(() => document.querySelector('[data-notify-preview] img')?.naturalWidth === 180);
    const scenario = narrowDialog.getByRole('combobox', {name:'预览场景'});
    await scenario.focus();
    assert.ok(await scenario.evaluate(el => document.activeElement === el));
    await scenario.selectOption('long');
    assert.ok(await narrowDialog.locator('[data-notify-save]').isVisible());
    await page.touchscreen.tap(3, 3);
    await narrowDialog.waitFor({state:'hidden'});
    assert.ok(await narrowOpener.evaluate(el => document.activeElement === el));
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.getByRole('button', { name: '启用公共后台' }).click();
    assert.ok(await narrowAccess.evaluate(el => el.matches(':modal') && el.scrollWidth <= el.clientWidth + 1));
    await narrowAccess.getByRole('button', { name: '取消' }).click();
    await page.waitForFunction(() => !history.state?.ovoPublicAccess && document.activeElement?.id === 'ovo-bg-connect');
    assert.deepEqual(errors, []);
    console.log('Server background at 320px, 390px and 1280px: password prompt, legacy unlock, keyboard, Back, touch, focus and public/self-hosted connections passed.');
} finally {
    if (browser) await browser.close();
    if (server) await close(server);
    await close(site);
}
