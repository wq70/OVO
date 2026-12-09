import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
// An isolated real SillyTavern installation can exercise the bridge when it reopens.
const tavernUrl = process.env.OVO_TEST_TAVERN_URL;

const requests = [];
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname === '/v1/chat/completions' && request.method === 'POST') {
        let body = '';
        for await (const chunk of request) body += chunk;
        requests.push(JSON.parse(body));
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ choices: [{ message: { content: '[林舟的消息：好，下次去旧书店。]' }, finish_reason: 'stop' }] }));
        return;
    }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
    }
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const ovoUrl = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.OVO_TEST_CHROMIUM || undefined });
const errors = [];

async function testPausedBridge() {
    const defaults = fs.readFileSync(path.join(root, 'js/data/defaults-and-state.js'), 'utf8');
    const version = defaults.match(/\bconst appVersion = "([^"]+)"/)[1];
    const revision = defaults.match(/\brevision: "([^"]+)"/)[1];
    for (const width of [320, 1280]) {
        const mobile = width < 500;
        const context = await browser.newContext({ viewport: { width, height: mobile ? 600 : 820 }, hasTouch: mobile, serviceWorkers: 'block' });
        await context.route('**/*', route => new URL(route.request().url()).origin === ovoUrl ? route.continue() : route.abort());
        await context.addInitScript(({ version, revision }) => {
            localStorage.setItem('lastSeenVersion', version);
            localStorage.setItem('lastSeenUpdateLogRevision', revision);
            localStorage.setItem('storage_persist_prompted', 'true');
            localStorage.setItem('guide_char_gallery', 'true');
            localStorage.setItem('guide_search_entry', 'true');
        }, { version, revision });
        const page = await context.newPage();
        const activate = locator => mobile ? locator.tap() : locator.click();
        await page.goto(ovoUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.OvoTavernBridge && document.querySelector('[data-action="tavern-bridge"][role="button"]'));
        await page.evaluate(() => {
            window.bridgeMessages = [];
            window.addEventListener('message', event => {
                if (event.data?.protocol === 'ovo-tavern/1') bridgeMessages.push(event.data);
            });
            switchScreen('more-screen');
        });
        const more = page.locator('[data-action="tavern-bridge"]');
        const dialog = page.getByRole('dialog', { name: '互通酒馆', exact: true });
        await more.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await activate(more);
        await dialog.getByText('互通功能还在开发中，等准备好了再开放。', { exact: true }).waitFor();
        assert.ok(await dialog.evaluate(el => el.matches(':modal') && el.scrollWidth <= el.clientWidth + 1));
        assert.deepEqual(await dialog.getByRole('button').allTextContents(), ['×', '知道了']);
        await activate(dialog.getByRole('button', { name: '知道了' }));
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !history.state?.ovoTavernNotice && document.activeElement?.matches('[data-action="tavern-bridge"]'));
        await more.press('Enter');
        await dialog.waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !history.state?.ovoTavernNotice);
        await activate(more);
        await page.evaluate(() => history.back());
        await dialog.waitFor({ state: 'hidden' });
        await page.evaluate(() => {
            const chat = { id: 'paused-tavern', realName: '林舟', history: [], tavernBridgeLinks: [{ id: 'saved', label: '旧连接' }] };
            db.characters.push(chat);
            openChatRoom(chat.id, 'private');
        });
        const expansion = page.locator('#toggle-expansion-btn');
        await activate(expansion);
        const entry = page.locator('#ovo-tavern-chat-entry');
        await activate(entry);
        await dialog.getByText('互通功能还在开发中，等准备好了再开放。', { exact: true }).waitFor();
        if (mobile) await page.touchscreen.tap(2, 2);
        else await activate(dialog.getByRole('button', { name: '关闭', exact: true }));
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !history.state?.ovoTavernNotice && document.activeElement?.id === 'ovo-tavern-chat-entry');
        assert.deepEqual(await page.evaluate(() => {
            const room = OvoTavernBridge.currentRoom();
            return [OvoTavernBridge.context(room.chat, room.type, 'saved'), room.chat.tavernBridgeLinks[0].id];
        }), [null, 'saved']);

        const popupPromise = page.waitForEvent('popup');
        await page.evaluate(() => window.open('/#' + new URLSearchParams({ 'ovo-tavern': 'a'.repeat(36), from: location.origin }), '_blank'));
        const popup = await popupPromise;
        await popup.waitForFunction(() => window.OvoTavernBridge && document.querySelector('[data-action="tavern-bridge"][role="button"]'));
        assert.deepEqual(await page.evaluate(() => bridgeMessages), [], 'An existing extension opener must receive no bridge handshake');
        await context.close();
    }
    console.log('Paused Tavern bridge: both OVO entries, overlay, keyboard, touch, focus and saved connections passed at 320px and 1280px.');
}

async function testOpenBridge() {
    const width = Number(process.env.OVO_TEST_TAVERN_WIDTH) || 390;
    const dark = process.env.OVO_TEST_TAVERN_DARK === '1';
    const browserContext = await browser.newContext({ viewport: { width, height: 756 }, colorScheme: dark ? 'dark' : 'light', hasTouch: true, serviceWorkers: 'block' });
    if (process.env.OVO_TEST_DOMPURIFY) {
        await browserContext.route('https://unpkg.com/dompurify@2.3.8/dist/purify.min.js', route =>
            route.fulfill({ path: process.env.OVO_TEST_DOMPURIFY, contentType: 'application/javascript' }));
    }
    const tavern = await browserContext.newPage();
    const ovo = await browserContext.newPage();
    for (const [page, label] of [[tavern, '酒馆'], [ovo, 'OVO']]) page.on('pageerror', error => errors.push(`${label}: ${error.message}`));
    const ovoPage = process.env.OVO_TEST_TAVERN_FILE ? pathToFileURL(path.join(root, 'index.html')).href : ovoUrl;
    await Promise.all([tavern.goto(tavernUrl, { waitUntil: 'domcontentloaded' }), ovo.goto(ovoPage, { waitUntil: 'domcontentloaded' })]);
    if (process.env.OVO_TEST_TAVERN_INSTALL_LINK) {
        await tavern.waitForFunction(() => window.SillyTavern?.getContext()?.characters?.length);
        const toggle = tavern.locator('#extensions-settings-button .drawer-toggle');
        await toggle.tap();
        await tavern.locator('#third_party_extension_button').tap();
        const stockInstaller = tavern.locator('dialog[open]').filter({ has: tavern.locator('.popup-input') });
        await stockInstaller.locator('.popup-input').fill(process.env.OVO_TEST_TAVERN_INSTALL_LINK);
        const installed = tavern.waitForResponse(response => new URL(response.url()).pathname === '/api/extensions/install', { timeout: 60000 });
        await stockInstaller.locator('.popup-button-ok').tap();
        const sourceConfirmation = tavern.locator('dialog[open]').filter({ has: tavern.locator('#dontAskAgain') });
        await sourceConfirmation.locator('.popup-button-ok').tap();
        const response = await installed;
        assert.equal(response.status(), 200, await response.text());
        const registration = await response.json();
        assert.equal(registration.folderName, 'OVO-Tavern-Phone');
        assert.equal(registration.version, '1.1.0');
        await stockInstaller.waitFor({ state: 'hidden' });
        if (await tavern.locator('#rm_extensions_block.openDrawer').count()) await toggle.tap();
        console.log('Installed published extension by pasting the public URL in the stock SillyTavern installer.');
    }
    await tavern.waitForFunction(() => window.SillyTavern?.getContext()?.characters?.length && document.querySelector('.ovo-tavern-panel'));
    await tavern.evaluate(async () => {
        const context = SillyTavern.getContext();
        await context.selectCharacterById('0');
        const chat = SillyTavern.getContext().chat;
        chat.splice(0, chat.length,
            { name: '林舟', is_user: false, mes: '周六见面时，林舟买了栗子。', send_date: '2026-01-01T00:00:00Z' },
            { name: '林舟', is_user: false, mes: '两人分别。手机亮了。\n\n桌上的栗子还热着。', send_date: '2026-01-01T00:01:00Z' });
        const api = SillyTavern.getContext();
        await api.saveChat();
        await api.reloadCurrentChat();
    });
    await ovo.waitForFunction(() => typeof db !== 'undefined' && window.OvoTavernBridge && document.getElementById('ovo-tavern-chat-entry'));
    await ovo.evaluate(async base => {
        localStorage.setItem('guide_char_gallery', 'true');
        localStorage.setItem('guide_search_entry', 'true');
        db.characters.push({ id: 'tavern-fixture-room', realName: '林舟', remarkName: '林舟', myName: '许宁', history: [
            { id: 'private-old', role: 'user', content: '[许宁的消息：这条不选，保持私有。]', timestamp: 1500, parts: [] },
            { id: 'meeting', role: 'user', content: '[许宁的消息：下周还在车站见。]', timestamp: 1600, parts: [] },
        ] });
        db.apiSettings = { ...db.apiSettings, url: base, key: 'fixture', model: 'fixture', streamEnabled: false, onlineRoleEnabled: true };
        await saveCharacter('tavern-fixture-room');
    }, ovoUrl);
    if (dark) await ovo.evaluate(() => { document.documentElement.dataset.ovoTheme = 'dark'; });

    const floor = tavern.locator('#chat > .mes[mesid="1"]');
    const launcher = tavern.getByRole('button', { name: /打开悬浮小手机/ });
    const image = launcher.locator('img');
    await image.waitFor({ state: 'visible' });
    assert.ok(await image.evaluate(icon => icon.complete && icon.naturalWidth > 0));
    await launcher.tap();
    const floating = tavern.getByRole('dialog', { name: '悬浮小手机' });
    assert.equal(await floating.evaluate(dialog => getComputedStyle(dialog).backgroundColor), dark ? 'rgb(29, 37, 43)' : 'rgb(247, 251, 253)');
    if (process.env.OVO_TEST_TAVERN_SCREENSHOTS) await tavern.screenshot({ path: path.join(process.env.OVO_TEST_TAVERN_SCREENSHOTS, `phone-${width}-${dark}.png`) });
    const floatingInput = floating.getByRole('textbox', { name: '小手机消息' });
    await floatingInput.fill('从悬浮小手机发出的短信。');
    await floating.getByRole('button', { name: '发送', exact: true }).tap();
    await floating.getByText('从悬浮小手机发出的短信。', { exact: true }).waitFor();
    assert.equal(await tavern.locator('#chat .ovo-tavern-phone').count(), 0);
    await floatingInput.fill('还没发送的草稿');
    await floating.getByText('手机工具', { exact: true }).tap();
    const pinTrigger = floating.getByRole('button', { name: '放进正文某一楼' });
    await pinTrigger.tap();
    const pin = tavern.getByRole('dialog', { name: '选择要放手机的楼层' });
    await pin.getByLabel('酒馆楼层').selectOption('0');
    await pin.getByRole('button', { name: '放到这一楼' }).tap();
    await pin.waitFor({ state: 'hidden' });
    assert.equal(await floatingInput.inputValue(), '还没发送的草稿');
    assert.equal(await pinTrigger.evaluate(button => button === document.activeElement), true);
    await floating.getByRole('button', { name: '关闭', exact: true }).tap();
    await floating.waitFor({ state: 'hidden' });
    assert.equal(await launcher.evaluate(button => button === document.activeElement), true);
    const pinnedPhone = tavern.locator('#chat > .mes[mesid="0"] .ovo-tavern-phone');
    await pinnedPhone.locator(':scope > summary').tap();
    await pinnedPhone.getByText('从悬浮小手机发出的短信。', { exact: true }).waitFor();
    await pinnedPhone.locator(':scope > summary').tap();
    const extensionDrawer = tavern.locator('#extensions-settings-button .drawer-toggle');
    const extensionPanel = tavern.locator('.ovo-tavern-panel');
    async function closeExtensionDrawer() {
        if (await tavern.locator('#rm_extensions_block.openDrawer').count()) await extensionDrawer.click();
        await tavern.locator('#rm_extensions_block.openDrawer').waitFor({ state: 'detached' });
    }
    await extensionDrawer.click();
    await extensionPanel.locator('summary').click();
    await extensionPanel.getByRole('button', { name: '插入到最新楼层' }).click();
    const insert = tavern.getByRole('dialog', { name: '在这一楼插入 OVO 小手机' });
    await insert.getByLabel('插在什么位置').selectOption('1');
    await insert.getByRole('button', { name: '插入同层小手机' }).click();
    await insert.waitFor({ state: 'hidden' });
    await closeExtensionDrawer();
    const phone = floor.locator('.ovo-tavern-phone');
    await phone.locator(':scope > summary').click();
    await phone.getByText('手机工具', { exact: true }).tap();
    assert.equal(await floor.locator('.mes_text > p + details.ovo-tavern-phone').count(), 1);
    await phone.getByRole('textbox', { name: '小手机消息' }).fill('独立手机的第一条短信。');
    await phone.getByRole('button', { name: '发送', exact: true }).click();
    await phone.getByText('独立手机的第一条短信。', { exact: true }).waitFor();

    const manager = ovo.getByRole('dialog', { name: '互通酒馆', exact: true });
    async function exchangeCodes() {
        await tavern.bringToFront();
        await extensionDrawer.click();
        await tavern.getByRole('button', { name: '生成配对码' }).click();
        const invitation = tavern.getByRole('dialog', { name: '用配对码连接 OVO' });
        await tavern.waitForFunction(() => Array.from(document.querySelectorAll('dialog[open] textarea')).some(el => el.value.startsWith('ovo-pair-1.')));
        const offer = await invitation.getByLabel('酒馆配对码').inputValue();
        await ovo.bringToFront();
        await manager.getByRole('button', { name: '用酒馆配对码连接' }).tap();
        const answerDialog = ovo.getByRole('dialog', { name: '用酒馆配对码连接' });
        await answerDialog.getByRole('textbox', { name: '酒馆配对码' }).fill(offer);
        await answerDialog.getByRole('button', { name: '生成 OVO 回执码' }).tap();
        await ovo.waitForFunction(() => document.querySelector('textarea[aria-label="OVO 回执码"]')?.value.startsWith('ovo-pair-1.'));
        await invitation.getByLabel('OVO 回执码').fill(await answerDialog.getByRole('textbox', { name: 'OVO 回执码' }).inputValue());
        await invitation.getByRole('button', { name: '确认回执并连接' }).click();
        await invitation.waitFor({ state: 'hidden' });
        await closeExtensionDrawer();
        await answerDialog.getByRole('button', { name: '返回', exact: true }).tap();
    }
    await ovo.evaluate(() => switchScreen('more-screen'));
    await ovo.locator('[data-action=tavern-bridge]:visible').first().tap();
    assert.equal(await manager.getByRole('textbox', { name: '酒馆网址' }).count(), 0);
    assert.equal(await manager.evaluate(dialog => getComputedStyle(dialog).backgroundColor), dark ? 'rgb(29, 37, 43)' : 'rgb(251, 253, 254)');
    if (process.env.OVO_TEST_TAVERN_SCREENSHOTS) await ovo.screenshot({ path: path.join(process.env.OVO_TEST_TAVERN_SCREENSHOTS, `manager-${width}-${dark}.png`) });
    await manager.getByRole('button', { name: '安装酒馆扩展' }).tap();
    const installation = ovo.getByRole('dialog', { name: '安装 OVO 酒馆扩展' });
    if (process.env.OVO_TEST_TAVERN_SCREENSHOTS) await ovo.screenshot({ path: path.join(process.env.OVO_TEST_TAVERN_SCREENSHOTS, `install-${width}-${dark}.png`) });
    assert.equal(await installation.getByRole('textbox', { name: '扩展安装链接' }).inputValue(), 'https://github.com/wq70/OVO-Tavern-Phone');
    await installation.getByRole('button', { name: '复制安装链接' }).tap();
    await installation.getByRole('status').getByText(/已复制|手动复制/).waitFor();
    const installationAddress = installation.getByRole('textbox', { name: '酒馆地址' });
    assert.equal(await installationAddress.inputValue(), 'http://127.0.0.1:8000');
    await installation.getByRole('combobox', { name: '酒馆类型' }).selectOption('cloud');
    await installationAddress.fill(tavernUrl);
    const popup = ovo.waitForEvent('popup');
    await installation.getByRole('link', { name: '打开我的云酒馆' }).tap();
    const cloud = await popup;
    await cloud.waitForURL(tavernUrl);
    await cloud.close();
    await installation.getByRole('button', { name: '返回' }).tap();
    const installTrigger = manager.getByRole('button', { name: '安装酒馆扩展' });
    await installation.waitFor({ state: 'hidden' });
    assert.equal(await installTrigger.evaluate(button => button === document.activeElement), true);
    await installTrigger.tap();
    await installation.waitFor({ state: 'visible' });
    await ovo.touchscreen.tap(2, 2);
    await installation.waitFor({ state: 'hidden' });
    await manager.waitFor({ state: 'visible' });
    await exchangeCodes();
    await manager.getByRole('combobox', { name: '选择 OVO 聊天' }).selectOption({ label: '林舟' });
    await manager.getByRole('button', { name: '连接这段聊天' }).tap();
    await phone.getByText(/OVO 已连接/).waitFor();
    assert.equal(await phone.getByText(/保持私有|下周还在车站见/).count(), 0);

    await phone.getByRole('button', { name: '选正文' }).click();
    const share = tavern.getByRole('dialog', { name: '选小手机可以参考的正文' });
    await share.getByRole('checkbox', { name: /第 0 楼/ }).check();
    await share.getByRole('button', { name: '使用这些内容' }).click();
    await share.waitFor({ state: 'hidden' });
    await phone.getByRole('textbox', { name: '小手机消息' }).fill('到家了，下次换林舟挑地方。');
    await phone.getByRole('button', { name: '发送', exact: true }).click();
    await phone.getByText('到家了，下次换林舟挑地方。', { exact: true }).waitFor();
    await phone.getByRole('button', { name: '让角色回复' }).click();
    await phone.getByText('好，下次去旧书店。', { exact: true }).waitFor({ timeout: 25000 });
    assert.ok(requests.length);
    const sent = JSON.stringify(requests.at(-1));
    assert.match(sent, /周六见面时，林舟买了栗子/);
    assert.match(sent, /到家了，下次换林舟挑地方/);
    assert.doesNotMatch(sent, /保持私有|桌上的栗子还热着|没有任何线下关系/);

    await phone.getByRole('button', { name: '带短信续写' }).click();
    const writing = tavern.getByRole('dialog', { name: '选要带进续写的手机内容' });
    await writing.getByLabel(/好，下次去旧书店/).check();
    await writing.getByRole('button', { name: '带上选中内容' }).click();
    const tavernPrompt = await tavern.evaluate(async () => {
        const api = SillyTavern.getContext();
        await api.eventSource.emit(api.eventTypes.GENERATION_AFTER_COMMANDS, 'normal', {}, true);
        return api.extensionPrompts['ovo-tavern-phone']?.value;
    });
    assert.match(tavernPrompt, /好，下次去旧书店/);
    assert.doesNotMatch(tavernPrompt, /下次换林舟/);

    await ovo.bringToFront();
    await manager.getByRole('button', { name: '选共享消息' }).tap();
    const options = ovo.getByRole('dialog', { name: '选要共享的 OVO 消息' });
    await options.getByLabel(/下周还在车站见/).check();
    await options.press('Escape');
    await manager.getByRole('button', { name: '选共享消息' }).tap();
    assert.equal(await options.getByLabel(/下周还在车站见/).isChecked(), false);
    await options.getByLabel(/下周还在车站见/).check();
    await options.getByRole('button', { name: '确认' }).tap();
    await tavern.bringToFront();
    await phone.getByRole('button', { name: '手机设置' }).click();
    const phoneSettings = tavern.getByRole('dialog', { name: '同层小手机设置' });
    await phoneSettings.getByRole('button', { name: '打开最新消息' }).click();
    await phoneSettings.getByRole('button', { name: '返回' }).click();
    await phone.getByText('下周还在车站见。', { exact: true }).waitFor();
    assert.equal(await phone.getByText(/保持私有/).count(), 0);
    assert.equal(await tavern.locator('body').evaluate(body => body.scrollWidth > innerWidth + 1), false);

    await phone.getByRole('button', { name: '在 OVO 打开' }).click();
    const active = ovo.locator('#ovo-tavern-chat-mode');
    await active.waitFor({ state: 'visible' });
    const originalInput = ovo.locator('#message-input');
    await originalInput.fill('这条短信从独立 OVO 发出。');
    await originalInput.press('Enter');
    await tavern.bringToFront();
    await phone.getByText('这条短信从独立 OVO 发出。', { exact: true }).waitFor();
    await phone.locator(':scope > summary').click();
    await ovo.bringToFront();
    await active.getByRole('button', { name: '回到酒馆小手机' }).tap();
    await tavern.locator('#chat > .mes[mesid="1"] details[open].ovo-tavern-phone').waitFor();

    await active.getByRole('button', { name: '共享设置' }).tap();
    await manager.getByRole('button', { name: '选短信去酒馆续写' }).tap();
    const handoff = ovo.getByRole('dialog', { name: '选要带去酒馆续写的短信' });
    await handoff.getByRole('checkbox', { name: /这条短信从独立 OVO/ }).check();
    await handoff.getByRole('button', { name: '确认' }).tap();
    await handoff.waitFor({ state: 'hidden' });
    await tavern.waitForFunction(() => document.querySelector('.ovo-tavern-panel [role=status]')?.textContent.includes('OVO 已送来'));
    const handoffPrompt = await tavern.evaluate(async () => {
        const api = SillyTavern.getContext();
        await api.eventSource.emit(api.eventTypes.GENERATION_AFTER_COMMANDS, 'normal', {}, true);
        return api.extensionPrompts['ovo-tavern-phone']?.value;
    });
    assert.match(handoffPrompt, /这条短信从独立 OVO 发出/);
    assert.doesNotMatch(handoffPrompt, /保持私有|下次换林舟|下次去旧书店/);

    await ovo.bringToFront();
    await manager.getByRole('button', { name: '暂停互通' }).tap();
    await tavern.bringToFront();
    await phone.getByText(/已暂停/).waitFor();
    assert.equal(await phone.getByText(/下周还在车站见|独立 OVO 发出/).count(), 0);
    await ovo.bringToFront();
    await manager.getByRole('button', { name: '恢复互通' }).tap();
    await tavern.bringToFront();
    await phone.getByText(/独立 OVO 发出/).waitFor();

    await tavern.evaluate(async () => {
        const api = SillyTavern.getContext();
        api.chat[1].swipe_id = 1;
        await api.eventSource.emit(api.eventTypes.MESSAGE_SWIPED, 1);
    });
    await phone.waitFor({ state: 'detached' });
    await tavern.evaluate(async () => {
        const api = SillyTavern.getContext();
        api.chat[1].swipe_id = 0;
        await api.eventSource.emit(api.eventTypes.MESSAGE_SWIPED, 1);
    });
    await phone.waitFor({ state: 'attached' });
    await extensionDrawer.click();
    await extensionPanel.getByRole('button', { name: '暂停浏览器连接' }).click();
    await closeExtensionDrawer();
    await phone.getByText(/OVO 待连接/).waitFor();
    await exchangeCodes();
    await phone.getByText(/OVO 已连接/).waitFor();
    await phone.locator(':scope > summary').click();
    await phone.getByText(/这条短信从独立 OVO 发出/).waitFor();
    assert.equal(await manager.getByRole('button', { name: '连接这段聊天' }).count(), 0);
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`Passed real SillyTavern + OVO browser bridge at ${width}px (${dark ? 'dark' : 'light'}, ${process.env.OVO_TEST_TAVERN_FILE ? 'local file' : 'served page'}).`);
}

try {
    if (tavernUrl) await testOpenBridge();
    else await testPausedBridge();
} catch (error) {
    if (errors.length) console.error(errors.join('\n'));
    for (const page of browser.contexts().flatMap(context => context.pages())) {
        const status = await page.locator('.ovo-tavern-feedback:visible, .ovo-tavern-status:visible, .ovo-tavern-phone-note, .ovo-tavern-phone-history').allTextContents();
        if (status.length) console.error(new URL(page.url()).host, status);
    }
    throw error;
} finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
