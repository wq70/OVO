import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let browsers;
try { browsers = require('playwright'); } catch { browsers = require('playwright-core'); }
const root = path.resolve(import.meta.dirname, '..');
const requests = [];
const mimeTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (request.method === 'GET' && pathname === '/fake-api/v1/models') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
        return;
    }
    if (request.method === 'POST' && pathname === '/fake-api/v1/chat/completions') {
        let content = '';
        for await (const chunk of request) content += chunk;
        const body = JSON.parse(content);
        requests.push(body);
        const script = JSON.stringify(body.messages[0]);
        const answer = script.includes('剧情演绎')
            ? '[剧情：长廊里，*鹿鸣把底片递过去*。\n> “请慢慢看。”]<summary>鹿鸣交还了底片。</summary>'
            : '[鹿鸣的消息：等会儿线上再聊。]';
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ choices: [{ message: { content: answer }, finish_reason: 'stop' }] }));
        return;
    }
    const file = path.resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
    }
    response.writeHead(200, { 'Content-Type': (mimeTypes[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    response.end(fs.readFileSync(file));
});

const profile = fs.mkdtempSync(path.join(root, '.ovo-chat-view-browser-'));
let browser;
try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await browsers.chromium.launchPersistentContext(profile, {
        headless: true, executablePath: process.env.OVO_TEST_CHROMIUM, viewport: { width: 980, height: 860 },
        serviceWorkers: 'block', reducedMotion: 'reduce', hasTouch: true
    });
    const page = browser.pages()[0];
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const defaults = fs.readFileSync(path.join(root, 'js/data/defaults-and-state.js'), 'utf8');
    await page.addInitScript(([version, revision]) => {
        localStorage.setItem('lastSeenVersion', version);
        localStorage.setItem('lastSeenUpdateLogRevision', revision);
        localStorage.setItem('storage_persist_prompted', 'true');
        localStorage.setItem('guide_char_gallery', 'true');
        // Automated clicks run close together and should not trigger the unrelated five-click rescue gesture.
        document.addEventListener('click', () => { globalRescueClickCount = 0; }, true);
    }, [defaults.match(/const appVersion = "([^"]+)"/)[1], defaults.match(/revision: "([^"]+)"/)[1]]);
    await page.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith(origin + '/')) return route.continue();
        if (url.includes('/dexie/') || url.includes('/dompurify@')) {
            const source = url.includes('/dexie/') ? require.resolve('dexie/dist/dexie.js') : require.resolve('dompurify/dist/purify.min.js');
            return route.fulfill({ path: source, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
        }
        return route.abort();
    });
    await page.goto(origin);
    const waitForApp = () => page.waitForFunction(() => typeof window.saveData === 'function' &&
        window.saveData.toString().includes('_origSaveData'));
    await waitForApp();
    const input = page.locator('#message-input');
    const settings = page.locator('#chat-settings-screen');
    const layout = settings.getByRole('switch', { name: '线下单独显示' });
    const layoutRow = settings.locator('#chat-view-layout-row');
    const currentPageControl = settings.getByLabel('当前页面', { exact: true });
    const picker = page.locator('.centered-select-overlay');
    const room = page.locator('#chat-room-screen');
    const area = page.locator('#message-area');
    const openSettings = async () => {
        await page.locator('#chat-settings-btn').tap();
        await settings.getByText('功能', { exact: true }).tap();
        await layoutRow.waitFor({ state: 'visible' });
    };
    const leaveSettings = async () => {
        await settings.locator('.back-btn[data-target="chat-room-screen"]').tap();
        await area.waitFor({ state: 'visible' });
    };
    const toggleSeparate = async () => {
        await layoutRow.locator('.kkt-switch').tap();
        await page.waitForFunction(() => !document.getElementById('chat-view-layout').disabled);
    };
    const expectOffline = async offline => {
        await page.waitForFunction(expected =>
            document.getElementById('chat-room-screen').classList.contains('chat-offline-view') === expected, offline);
    };
    const chatAppearance = async () => {
        const messageAppearance = id => area.locator('.message-wrapper[data-id="' + id + '"]').evaluate(wrapper => {
            const row = wrapper.querySelector('.message-bubble-row');
            const bubble = row.querySelector('.message-bubble');
            const avatar = row.querySelector('.message-avatar');
            const time = row.querySelector('.message-time');
            const avatarStyle = getComputedStyle(avatar);
            const bubbleStyle = getComputedStyle(bubble);
            return {
                layout: getComputedStyle(row).display,
                avatar: [avatarStyle.width, avatarStyle.height, avatarStyle.borderRadius, avatarStyle.filter],
                bubble: [bubbleStyle.backgroundColor, bubbleStyle.borderRadius, bubbleStyle.padding, bubbleStyle.fontFamily],
                timeParent: time.parentElement.className,
            };
        });
        return {
            sent: await messageAppearance('old-offline'),
            received: await messageAppearance('old-reply'),
            padding: await area.evaluate(element => getComputedStyle(element).padding),
            placeholder: await input.getAttribute('placeholder'),
        };
    };
    const choosePage = async name => {
        await openSettings();
        await currentPageControl.tap();
        await picker.getByRole('option', { name, exact: true }).tap();
        await area.waitFor({ state: 'visible' });
        await expectOffline(name === '线下');
    };
    const openNodeMenu = async () => {
        const functionPanel = page.locator('#chat-expansion-panel.visible #panel-function-area');
        if (!await functionPanel.isVisible()) await page.locator('#toggle-expansion-btn').tap();
        const nodeButton = functionPanel.locator('#node-system-btn');
        const slide = await nodeButton.evaluate(button => [...button.closest('.function-swiper-wrapper').children].indexOf(button.closest('.function-slide')));
        const dot = functionPanel.locator(`.function-pagination [data-page="${slide}"]:not(.active)`);
        if (await dot.isVisible()) await dot.tap();
        await nodeButton.tap();
    };
    const openOfflineConfig = async () => {
        await openNodeMenu();
        await page.locator('#node-entry-open-btn').tap();
        await page.locator('#node-entry-options button[data-type="offline"]').tap();
        await page.locator('#node-config-form').waitFor({ state: 'visible' });
    };
    await page.evaluate(async origin => {
        const t = Date.now() - 100_000;
        const avatar = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="250"><rect width="180" height="250" fill="tomato"/></svg>');
        const history = [
            { id: 'old-online', role: 'user', content: '[晓舟的消息：旧的线上聊天]', timestamp: t },
            { id: 'old-start', role: 'system', content: '[节点开启：画廊]', timestamp: t + 1, isNodeBoundary: true, nodeAction: 'start', nodeId: 'gallery' },
            { id: 'old-offline', role: 'user', content: '[晓舟的消息：*晓舟走进画廊*。]', timestamp: t + 2 },
            { id: 'old-reply', role: 'assistant', content: '[剧情：鹿鸣正在看底片。]', timestamp: t + 3, nodeSummary: '鹿鸣在画廊看底片。' }
        ];
        const chat = { id: 'test-chat-views', realName: '鹿鸣', remarkName: '鹿鸣', myName: '晓舟', avatar, myAvatar: avatar,
            history, memoryMode: 'journal', memoryJournals: [{ title: '共同回忆', content: '共同回忆验收内容', isFavorited: true }],
            persona: '鹿鸣在画廊工作。', myPersona: '晓舟喜欢摄影。', maxMemory: 30,
            nodes: [{ id: 'gallery', name: '画廊', type: 'offline', status: 'active', readMemory: true, enableSummary: true,
                prompt: '线下剧情继续。' }], activeNodeId: 'gallery' };
        db.characters.push(chat);
        db.worldBooks.push({ id: 'chat-views-style', name: '画廊文风', entries: [] });
        Object.assign(db.apiSettings, { url: origin + '/fake-api', model: 'fixture', key: 'local-test', provider: 'openai', streamEnabled: false });
        await saveCharacter(chat.id);
        openChatRoom(chat.id, 'private');
    }, origin);
    assert.equal(await page.locator('#chat-room-header-default select').count(), 0);
    assert.equal(await room.locator('#chat-view-tabs, [data-chat-view], #chat-view-start-offline').count(), 0);
    assert.match(await area.innerText(), /旧的线上聊天[\s\S]*晓舟走进画廊/);
    const sharedDesktopAppearance = await chatAppearance();

    await openSettings();
    assert.equal(await layout.isChecked(), false);
    assert.equal(await currentPageControl.isVisible(), false);
    assert.equal(await layoutRow.evaluate(row => row.previousElementSibling.querySelector('input').id), 'setting-max-memory');
    await toggleSeparate();
    assert.equal(await currentPageControl.inputValue(), 'offline');
    assert.equal(await currentPageControl.evaluate(control => getComputedStyle(control).borderTopWidth), '0px');
    await leaveSettings();
    await expectOffline(true);
    assert.doesNotMatch(await area.innerText(), /旧的线上聊天/);
    assert.match(await area.innerText(), /鹿鸣正在看底片/);
    assert.deepEqual(await chatAppearance(), sharedDesktopAppearance);
    assert.equal(await area.locator('.offline-story-page').count(), 0);
    await input.fill('线下草稿');
    await choosePage('线上');
    assert.equal(await input.inputValue(), '');
    assert.match(await area.innerText(), /旧的线上聊天/);
    assert.doesNotMatch(await area.innerText(), /鹿鸣正在看底片/);

    const reply = async () => {
        const result = page.waitForResponse(response => response.url().endsWith('/fake-api/v1/chat/completions'));
        await page.locator('#get-reply-btn').click();
        await result;
        await page.waitForFunction(() => !isGenerating);
    };
    await input.fill('新的线上消息');
    await input.press('Enter');
    await reply();
    assert.match(JSON.stringify(requests.at(-1)), /共同回忆验收内容/);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /鹿鸣正在看底片/);
    assert.match(await area.innerText(), /线上再聊/);
    await choosePage('线下');
    assert.equal(await input.inputValue(), '线下草稿');
    await input.press('Enter');
    await reply();
    assert.match(JSON.stringify(requests.at(-1)), /鹿鸣正在看底片/);
    assert.match(JSON.stringify(requests.at(-1)), /新的线上消息/);
    const latestReply = area.locator('.message-bubble.received .bubble-content').last();
    assert.match(await latestReply.innerText(), /鹿鸣把底片递过去[\s\S]*请慢慢看/);
    assert.equal(await area.locator('.node-summary-toggle').count(), 2);
    const latestSummary = area.locator('.node-summary-toggle').last();
    await latestSummary.click();
    assert.match(await area.innerText(), /鹿鸣交还了底片/);

    await choosePage('线上');
    await page.locator('#toggle-expansion-btn').click();
    await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/fake-api/v1/chat/completions')),
        page.locator('#regenerate-btn').click()
    ]);
    await page.waitForFunction(() => !isGenerating);
    assert.equal(await page.evaluate(() => db.characters[0].history.filter(message => message.chatView === 'offline' && message.role === 'assistant').length), 1);
    await page.setViewportSize({ width: 360, height: 800 });
    await choosePage('线下');
    const offlineMobileAppearance = await chatAppearance();
    assert.equal(await area.locator('.offline-story-page').count(), 0);
    assert.ok(await area.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    await openSettings();
    await currentPageControl.tap();
    await picker.waitFor({ state: 'visible' });
    assert.equal(await currentPageControl.evaluate(control => {
        const rect = control.getBoundingClientRect();
        return !control.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), true);
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement.id === 'chat-view-page');
    assert.equal(await currentPageControl.inputValue(), 'offline');
    await currentPageControl.tap();
    await picker.getByRole('option', { name: '线下', exact: true }).tap();
    await area.waitFor({ state: 'visible' });
    await expectOffline(true);
    await openSettings();
    await toggleSeparate();
    assert.equal(await currentPageControl.isVisible(), false);
    await leaveSettings();
    await expectOffline(false);
    assert.deepEqual(await chatAppearance(), offlineMobileAppearance);
    assert.match(await area.innerText(), /旧的线上聊天[\s\S]*晓舟走进画廊[\s\S]*新的线上消息[\s\S]*线下草稿/);

    await openSettings();
    await toggleSeparate();
    await leaveSettings();
    await openNodeMenu();
    await page.locator('#node-entry-open-btn').click();
    await page.locator('#node-end-archive-btn').click();
    await page.locator('#node-end-modal').waitFor({ state: 'hidden' });
    await choosePage('线上');
    assert.match(await area.innerText(), /新的线上消息/);
    await choosePage('线下');
    const archiveLink = area.getByRole('button', { name: /画廊.*查看记录/ });
    assert.equal(await archiveLink.isVisible(), true);
    await openOfflineConfig();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#node-config-modal').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.type), 'offline');
    await page.locator('#node-entry-close-btn').tap();
    await archiveLink.tap();
    await page.locator('#node-record-screen').waitFor({ state: 'visible' });
    const archived = await page.locator('#node-record-message-area').innerText();
    assert.match(archived, /鹿鸣正在看底片/);
    assert.doesNotMatch(archived, /新的线上消息/);
    await page.reload();
    await waitForApp();
    await page.evaluate(() => openChatRoom('test-chat-views', 'private'));
    await openSettings();
    assert.equal(await layout.isChecked(), true);
    assert.equal(await currentPageControl.inputValue(), 'online');
    await leaveSettings();
    assert.match(await area.innerText(), /新的线上消息/);
    await expectOffline(false);
    await input.fill('开线下前的线上草稿');
    await openOfflineConfig();
    await page.locator('#node-config-cancel-btn').tap();
    await page.locator('#node-entry-options button[data-type="offline"]').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.type), 'offline');
    await page.locator('#node-entry-close-btn').tap();
    await expectOffline(false);
    assert.equal(await page.evaluate(() => db.characters[0].activeNodeId), null);
    await openOfflineConfig();
    await page.locator('#node-config-name').fill('新场景');
    await page.locator('#node-config-style-wb-display').tap();
    await picker.getByText('画廊文风', { exact: true }).tap();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement.id === 'node-config-style-wb-display');
    assert.equal(await page.locator('#node-config-name').inputValue(), '新场景');
    assert.equal(await page.locator('#node-config-style-wb-options input').isChecked(), true);
    await page.locator('#node-config-form button[type="submit"]').tap();
    await expectOffline(true);
    assert.equal(await page.evaluate(() => db.characters[0].nodes.find(node => node.id === db.characters[0].activeNodeId)?.name), '新场景');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'toggle-expansion-btn');
    assert.doesNotMatch(await area.innerText(), /新的线上消息/);
    await choosePage('线上');
    assert.equal(await input.inputValue(), '开线下前的线上草稿');

    await openNodeMenu();
    await page.locator('#node-entry-open-btn').tap();
    await page.locator('#node-end-archive-btn').tap();
    await page.locator('#node-end-modal').waitFor({ state: 'hidden' });
    await openSettings();
    await toggleSeparate();
    await leaveSettings();
    await openOfflineConfig();
    await page.locator('#node-config-name').fill('一起用的场景');
    await page.locator('#node-config-form button[type="submit"]').tap();
    await page.locator('#node-config-modal').waitFor({ state: 'hidden' });
    await expectOffline(false);
    assert.equal(await page.evaluate(() => db.characters[0].nodes.find(node => node.id === db.characters[0].activeNodeId)?.name), '一起用的场景');
    assert.match(await area.innerText(), /新的线上消息/);
    assert.deepEqual(errors, []);
    console.log('Matching message layouts on desktop and mobile, settings, automatic offline switch, drafts, replies and archived history verified.');
} catch (error) {
    const errorModal = browser?.pages()[0]?.locator('#error-modal-overlay.visible');
    if (await errorModal?.isVisible()) console.error(await errorModal.innerText());
    throw error;
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    const resolved = fs.realpathSync(profile);
    assert.equal(path.dirname(resolved), root);
    assert.ok(path.basename(resolved).startsWith('.ovo-chat-view-browser-'));
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
