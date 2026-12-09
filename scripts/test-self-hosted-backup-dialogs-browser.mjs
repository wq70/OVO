import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { createBackupServer } from '../server/backup/server.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (_) { ({ chromium } = require('playwright-core')); }
const root = fs.realpathSync(path.resolve(import.meta.dirname, '..'));
const temporary = fs.mkdtempSync(path.join(root, '.ovo-backup-dialog-test-'));
process.env.TEMP = temporary;
process.env.TMP = temporary;

const fixture = [
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    ...['base', 'settings', 'modules/tutorial'].map(name => '<link rel="stylesheet" href="/css/' + name + '.css">'),
    '<label>普通页面选择<select id="outside-select"><option>默认项</option><option>其它项</option></select></label>',
    '<main id="test-tutorial"></main>',
    '<script src="/js/modules/tutorial/backup-and-restore.js"></script>',
    '<script>',
    "window.showToast = () => {}; window.deletions = [];",
    "window.OVOSelfBackupFormat = { MODES: { plain: '直接上传', password: '密码加密', key: '密钥文件加密' } };",
    '</script>',
    '<script src="/js/modules/tutorial/self-hosted-backup.js"></script>',
    '<script>',
    'Object.assign(window.OVOSelfBackup, {',
    "  STATE_EVENT: 'test-backup-state', state: {}, intervals: [6, 12, 24, 48, 72, 168],",
    "  config: () => ({ address: 'https://backup.example.com', token: 'fixture-token', device: 'aaaaaa', retention: { type: 'all' }, auto: { enabled: false, mode: 'password', hours: 24, remember: false } }),",
    "  list: async () => Array.from({ length: 28 }, (_, i) => ({ id: String(i), device: i % 2 === 0 ? 'aaaaaa' : 'bbbbbb', createdAt: 1_780_000_000_000 - i * 86400000, size: 100, mode: 'password' })),",
    "  changeRecord: async (id, method) => { if (method === 'DELETE') window.deletions.push(id); },",
    "  announce: fields => Object.assign(window.OVOSelfBackup.state, fields)",
    '});',
    '</script>',
    '<script src="/js/core/centered-select.js"></script>',
    '<script src="/js/modules/tutorial/self-hosted-backup-ui.js"></script>',
    '<script>document.getElementById("test-tutorial").append(OVOSelfBackupUI.mount());</script>'
].join('\n');

const served = new Set(['css/base.css', 'css/settings.css', 'css/modules/tutorial.css',
    'js/core/centered-select.js', 'js/modules/tutorial/self-hosted-backup-ui.js',
    'js/modules/tutorial/self-hosted-backup-format.js', 'js/modules/tutorial/self-hosted-backup.js',
    'js/modules/tutorial/backup-and-restore.js', 'js/modules/tutorial/content-and-data-tools.js',
    'js/modules/tutorial/github-backup.js']);
const token = randomBytes(32).toString('base64url');
const backupServer = await createBackupServer({ dataDir: path.join(temporary, 'data'), token,
    offlineAfterMs: 3_000, offlineCheckMs: 25 });
await new Promise(resolve => backupServer.listen(0, '127.0.0.1', resolve));
const address = 'http://127.0.0.1:' + backupServer.address().port;

const offlineFixture = [
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    ...['base', 'settings', 'modules/tutorial'].map(name => '<link rel="stylesheet" href="/css/' + name + '.css">'),
    '<main id="tutorial-content-area"></main><input type="file" id="import-data-input" hidden><input type="file" id="import-partial-data-input" hidden><script>',
    "const db = { characters: [{ id: 'fixture', history: [{ content: '离线备份测试消息' }] }] };",
    'const rows = new Map();',
    'const empty = { toArray: async () => [] };',
    'const dexieDB = new Proxy({ selfHostedBackupState: { get: async id => rows.get(id), put: async row => rows.set(row.id, row),',
    '    delete: async id => rows.delete(id) } }, { get: (target, key) => target[key] || empty });',
    'const saveData = async () => true; window.showToast = () => {}; window.loadingBtn = false;',
    'window.renderUpdateLog = window.renderTutorialGuideEntries = () => {}; window.OVOFileUpdate = { renderState() {} };',
    '</script>',
    ...['js/core/centered-select.js', 'js/modules/tutorial/self-hosted-backup-format.js',
        'js/modules/tutorial/backup-and-restore.js', 'js/modules/tutorial/content-and-data-tools.js',
        'js/modules/tutorial/github-backup.js', 'js/modules/tutorial/self-hosted-backup.js',
        'js/modules/tutorial/self-hosted-backup-ui.js'].map(file => '<script src="/' + file + '"></script>'),
    '<script>renderTutorialContent(); OVOSelfBackup.init();</script>'
].join('\n');
const server = http.createServer((request, response) => {
    if (request.url === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(fixture);
        return;
    }
    if (request.url === '/offline') {
        response.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(offlineFixture);
        return;
    }
    const file = request.url.slice(1);
    if (!served.has(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css' : 'application/javascript' });
    response.end(fs.readFileSync(path.join(root, file)));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

let browser;
try {
    browser = await chromium.launchPersistentContext(path.join(temporary, 'profile'), {
        headless: true, isMobile: true, hasTouch: true, viewport: { width: 360, height: 600 },
        ...(process.env.OVO_TEST_CHROMIUM ? { executablePath: process.env.OVO_TEST_CHROMIUM } : {})
    });
    const page = browser.pages()[0];
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = 'http://127.0.0.1:' + server.address().port;
    await browser.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.goto(origin);

    const backupCard = page.locator('.ovo-self-backup');
    const backupHeading = backupCard.locator('summary');
    const configure = backupCard.getByRole('button', { name: '配置服务器' });
    assert.equal(await backupCard.getAttribute('open'), null);
    assert.equal(await backupHeading.getByText('已配置服务器', { exact: true }).isVisible(), true);
    assert.equal(await configure.isVisible(), false);
    await backupHeading.tap();
    assert.equal(await configure.isVisible(), true);
    await page.reload();
    assert.equal(await configure.isVisible(), true, 'The card remembers manual expansion after reload');
    await backupHeading.press('Space');
    assert.equal(await configure.isVisible(), false);
    await page.reload();
    assert.equal(await configure.isVisible(), false, 'The card remembers manual collapse after reload');
    await backupHeading.press('Enter');
    assert.equal(await configure.isVisible(), true);

    function hitTest(locator) {
        return locator.evaluate(element => {
            const box = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2));
        });
    }

    await page.getByRole('button', { name: '备份设置' }).tap();
    const settings = page.getByRole('dialog', { name: '备份设置', exact: true });
    const automatic = settings.getByRole('switch', { name: '启用自动备份' });
    await automatic.press('Space');
    assert.equal(await automatic.isChecked(), true);
    const track = settings.locator('.ovo-backup-switch-track').first();
    assert.equal(await track.isVisible(), true);
    assert.notEqual(await track.evaluate(element => getComputedStyle(element, '::before').transform), 'none');
    const frequency = settings.getByLabel('备份频率');
    await frequency.tap();
    const picker = page.locator('dialog.centered-select-top-layer:modal');
    await picker.waitFor();
    const hourOption = picker.getByRole('option', { name: '每 48 小时', exact: true });
    assert.equal(await hitTest(hourOption), true, 'The picker must receive taps above the settings dialog');
    await hourOption.tap();
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await frequency.inputValue(), '48');
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-hours]'));

    await settings.locator('[data-password-value]').fill('测试密码');
    const retention = settings.getByLabel('服务器历史保留');
    await retention.scrollIntoViewIfNeeded();
    const body = settings.locator('.settings-dialog-body');
    const scrollPosition = () => body.evaluate(element => element.scrollTop);
    const settingsScroll = await scrollPosition();
    assert.ok(settingsScroll > 0, 'The short mobile viewport must exercise a scrolling dialog');
    await retention.tap();
    await picker.waitFor();
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-retention]'));
    assert.equal(await scrollPosition(), settingsScroll);
    assert.equal(await settings.locator('[data-password-value]').inputValue(), '测试密码');

    await page.keyboard.press('Enter');
    await picker.waitFor();
    await page.touchscreen.tap(4, 4);
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await settings.isVisible(), true, 'Tapping the picker backdrop closes only the picker');
    await settings.getByRole('button', { name: '保存设置' }).tap();
    const validation = settings.getByRole('alert');
    assert.match(await validation.innerText(), /两次输入的密码不一致/);
    assert.equal(await hitTest(validation), true, 'The validation alert remains visible above the footer');
    await settings.getByRole('button', { name: '取消' }).tap();

    await page.setViewportSize({ width: 360, height: 420 });
    await page.getByRole('button', { name: '配置服务器' }).tap();
    const connection = page.getByRole('dialog', { name: '配置服务器', exact: true });
    const connectionAddress = connection.getByLabel('服务地址');
    const connectionToken = connection.getByLabel('连接令牌');
    await connectionAddress.fill('https://draft.example.com');
    await connectionToken.fill('unsaved-token');
    const connectionBody = connection.locator('.settings-dialog-body');
    const connectionScroll = await connectionBody.evaluate(element => {
        element.scrollTop = 12;
        return element.scrollTop;
    });
    assert.ok(connectionScroll > 0);
    await page.evaluate(() => {
        const base = document.createElement('base');
        base.href = 'https://ovo.example.test/OVO/';
        document.head.append(base);
    });
    const openGuide = connection.getByRole('button', { name: '查看部署说明' });
    await openGuide.tap();
    const guide = page.getByRole('dialog', { name: '部署说明', exact: true });
    const guideTitle = guide.getByRole('heading', { name: '部署说明', exact: true });
    await guideTitle.waitFor();
    assert.equal(await guideTitle.evaluate(element => document.activeElement === element), true);
    assert.equal(await hitTest(guideTitle), true);
    assert.equal(await hitTest(page.locator('dialog[aria-label="配置服务器"] [data-address]')), false);
    assert.equal(await page.locator('dialog[aria-label="配置服务器"]').evaluate(element => element.matches(':modal')), true);

    const guideBody = guide.locator('.settings-dialog-body');
    const swipe = await guideBody.boundingBox();
    const touch = await browser.newCDPSession(page);
    const x = Math.round(swipe.x + swipe.width / 2);
    const startY = Math.round(swipe.y + swipe.height * .8);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] });
    for (let step = 1; step <= 6; step++) {
        const y = Math.round(startY - step * swipe.height / 10);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await page.waitForFunction(() => document.querySelector('.ovo-backup-guide').parentElement.scrollTop > 0);

    const routes = guide.locator('.ovo-backup-guide-route');
    assert.deepEqual(await routes.evaluateAll(elements => elements.map(route => [route.open, route.querySelector('ol').children.length])),
        [[true, 7], [false, 7], [false, 7]]);
    const recommended = routes.filter({ hasText: '已有 Linux 云服务器 · 推荐' });
    const download = recommended.locator('.ovo-backup-command').filter({ hasText: 'curl -fL' });
    await download.getByRole('button', { name: '复制命令' }).tap();
    await guide.getByText('命令已复制', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
        "curl -fL 'https://ovo.example.test/OVO/ovo-backup-deployment.tar.gz' -o ovo-backup-deployment.tar.gz");

    await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new Error('Clipboard blocked'); };
    });
    const setup = recommended.locator('.ovo-backup-command').filter({ hasText: 'node setup.mjs' });
    await setup.getByRole('button', { name: '复制命令' }).tap();
    const manualCopy = setup.getByRole('textbox', { name: '手动复制命令' });
    await manualCopy.waitFor();
    assert.equal(await manualCopy.inputValue(), 'node setup.mjs');
    await page.evaluate(() => {
        delete navigator.clipboard.writeText;
        document.querySelector('base').remove();
    });

    const exampleBackup = recommended.getByRole('heading', { name: '做一次备份' });
    await exampleBackup.scrollIntoViewIfNeeded();
    assert.equal(await hitTest(exampleBackup), true);
    const closeGuide = guide.getByRole('button', { name: '关闭', exact: true });
    assert.equal(await hitTest(closeGuide), true);
    await closeGuide.tap();
    await guide.waitFor({ state: 'hidden' });
    assert.equal(await openGuide.evaluate(element => document.activeElement === element), true);
    assert.equal(await connectionAddress.inputValue(), 'https://draft.example.com');
    assert.equal(await connectionToken.inputValue(), 'unsaved-token');
    assert.equal(await connectionBody.evaluate(element => element.scrollTop), connectionScroll);

    await page.keyboard.press('Enter');
    await guide.waitFor();
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'hidden' });
    assert.equal(await openGuide.evaluate(element => document.activeElement === element), true);
    await openGuide.tap();
    await guide.waitFor();
    await page.touchscreen.tap(4, 4);
    await guide.waitFor({ state: 'hidden' });
    assert.equal(await openGuide.evaluate(element => document.activeElement === element), true);

    const copyDeployment = connection.getByRole('button', { name: '复制部署说明' });
    await copyDeployment.scrollIntoViewIfNeeded();
    const copyScroll = await connectionBody.evaluate(element => element.scrollTop);
    await copyDeployment.tap();
    const copied = page.getByRole('dialog', { name: '部署说明已复制', exact: true });
    const closeCopied = copied.getByRole('button', { name: '关闭', exact: true });
    await copied.waitFor();
    const copyBox = await copied.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(Math.abs(copyBox.x + copyBox.width / 2 - viewport.width / 2) <= 1);
    assert.ok(Math.abs(copyBox.y + copyBox.height / 2 - viewport.height / 2) <= 1);
    assert.equal(await hitTest(closeCopied), true);
    assert.equal(await closeCopied.evaluate(element => document.activeElement === element), true);
    assert.equal(await hitTest(page.locator('dialog[aria-label="配置服务器"] [data-close]')), false);
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /将独立的 OVO 备份服务部署到现有服务器/);
    await closeCopied.tap();
    await copied.waitFor({ state: 'hidden' });
    assert.equal(await copyDeployment.evaluate(element => document.activeElement === element), true);
    assert.equal(await connectionAddress.inputValue(), 'https://draft.example.com');
    assert.equal(await connectionToken.inputValue(), 'unsaved-token');
    assert.equal(await connectionBody.evaluate(element => element.scrollTop), copyScroll);

    await page.keyboard.press('Enter');
    await copied.waitFor();
    await page.keyboard.press('Escape');
    await copied.waitFor({ state: 'hidden' });
    assert.equal(await copyDeployment.evaluate(element => document.activeElement === element), true);
    await copyDeployment.tap();
    await copied.waitFor();
    await page.touchscreen.tap(4, 4);
    await copied.waitFor({ state: 'hidden' });
    assert.equal(await copyDeployment.evaluate(element => document.activeElement === element), true);

    await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new Error('Clipboard blocked'); };
    });
    await copyDeployment.tap();
    const manualDeployment = connection.getByRole('textbox', { name: '部署说明', exact: true });
    await manualDeployment.waitFor();
    assert.match(await manualDeployment.inputValue(), /将独立的 OVO 备份服务部署到现有服务器/);
    assert.equal(await copied.count(), 0);
    await connection.getByRole('button', { name: '取消' }).tap();
    await page.setViewportSize({ width: 360, height: 600 });

    await page.getByRole('button', { name: '备份记录' }).tap();
    const history = page.locator('dialog[aria-label="备份记录"]');
    const device = history.getByLabel('设备');
    await device.tap();
    await picker.getByRole('option', { name: '设备 bbbbbb', exact: true }).tap();
    const remove = history.getByRole('button', { name: '删除', exact: true }).last();
    await remove.scrollIntoViewIfNeeded();
    const historyBody = history.locator('.settings-dialog-body');
    const historyScroll = await historyBody.evaluate(element => element.scrollTop);
    await remove.tap();
    const confirmation = page.getByRole('dialog', { name: '删除服务器备份', exact: true });
    const confirmButton = confirmation.getByRole('button', { name: '删除备份', exact: true });
    assert.equal(await history.evaluate(element => element.open), true);
    assert.equal(await hitTest(confirmButton), true, 'The confirmation must receive taps above the history dialog');
    await page.keyboard.press('Escape');
    await confirmation.waitFor({ state: 'hidden' });
    assert.equal(await device.inputValue(), 'bbbbbb');
    assert.equal(await historyBody.evaluate(element => element.scrollTop), historyScroll);
    assert.equal(await remove.evaluate(element => document.activeElement === element), true);
    assert.deepEqual(await page.evaluate(() => window.deletions), []);
    await remove.tap();
    await confirmButton.tap();
    await history.getByText('服务器备份已删除', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.deletions), ['27']);
    await history.getByRole('button', { name: '关闭', exact: true }).tap();

    await page.locator('#outside-select').tap();
    const ordinaryPicker = page.locator('body > .centered-select-overlay');
    await ordinaryPicker.getByRole('option', { name: '其它项', exact: true }).tap();
    assert.equal(await page.locator('#outside-select').inputValue(), '其它项');

    let githubUploads = 0;
    await page.route(/^https:\/\/api\.github\.com\/repos\/fixture\/backup(?:\/|$)/, route => {
        const method = route.request().method();
        if (method === 'PUT') githubUploads++;
        return route.fulfill({ json: { permissions: { push: true } } });
    });
    await page.clock.install();
    await page.goto(origin + '/offline');
    const startedAt = await page.evaluate(() => {
        const lastTime = Date.now();
        localStorage.setItem('gh_config', JSON.stringify({ token: 'fixture-token', repo: 'fixture/backup',
            auto: true, interval: 36, lastTime }));
        renderTutorialContent();
        return lastTime;
    });
    const repositoryFrequency = page.locator('#gh-interval-select');
    const repositoryHours = page.getByLabel('自定义间隔（小时）', { exact: true });
    const standardPicker = page.locator('body > .centered-select-overlay');
    assert.equal(await repositoryFrequency.inputValue(), '36');
    await repositoryFrequency.tap();
    await standardPicker.getByRole('option', { name: '自定义', exact: true }).tap();
    await page.waitForFunction(() => document.activeElement?.id === 'gh-interval-select');
    await repositoryHours.fill('0');
    await repositoryHours.press('Tab');
    assert.match(await page.locator('#gh-interval-error').innerText(), /整小时数/);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('gh_config')).interval), 36);
    await repositoryHours.fill('7');
    await repositoryHours.press('Tab');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('gh_config')).interval), 7);
    await page.reload();
    assert.equal(await repositoryFrequency.inputValue(), 'custom');
    assert.equal(await repositoryHours.inputValue(), '7');
    assert.equal(await configure.isVisible(), true);
    assert.equal(await backupHeading.getByText('未配置服务器', { exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('button', { name: '拉取最新文件' }).isVisible(), true);
    await page.clock.setSystemTime(startedAt + 6 * 3600_000);
    await page.clock.fastForward(300_000);
    assert.equal(githubUploads, 0);
    await page.clock.setSystemTime(startedAt + 7 * 3600_000);
    await page.clock.fastForward(300_000);
    await page.waitForFunction(startedAt => JSON.parse(localStorage.getItem('gh_config')).lastTime > startedAt, startedAt);
    assert.equal(githubUploads, 1);
    await page.evaluate(() => localStorage.removeItem('gh_config'));
    await page.clock.setSystemTime(Date.now());

    await page.evaluate(({ address, token }) => OVOSelfBackup.saveConnection(address, token), { address, token });
    await page.getByRole('button', { name: '备份设置' }).tap();
    const offlineDelay = settings.getByLabel('停止联络后等待');
    const offlineSeconds = settings.getByLabel('自定义等待时间（秒）');
    assert.equal(await offlineDelay.isVisible(), false);
    await settings.getByLabel('离线后额外备份').tap();
    assert.equal(await settings.getByText(/停止联络约 90 秒/).isVisible(), true);
    assert.equal(await offlineDelay.inputValue(), 'default');
    assert.equal(await offlineSeconds.isVisible(), false);
    assert.equal(await settings.getByLabel('启用自动备份').isChecked(), false);
    assert.equal(await settings.getByLabel('备份频率').isVisible(), false);
    await offlineDelay.tap();
    await picker.waitFor();
    assert.equal(await hitTest(picker.getByRole('option', { name: '自定义', exact: true })), true);
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await settings.isVisible(), true);
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-offline-delay]'));
    await offlineDelay.press('Enter');
    await picker.getByRole('option', { name: '自定义', exact: true }).tap();
    await offlineSeconds.fill('9');
    await settings.getByRole('button', { name: '保存设置' }).tap();
    assert.match(await settings.getByRole('alert').innerText(), /整数秒数/);
    assert.equal(await hitTest(settings.getByRole('alert')), true);
    await offlineSeconds.fill('10');
    assert.equal(await settings.getByText(/停止联络约 10 秒/).isVisible(), true);
    await settings.getByLabel('上传方式').tap();
    await picker.getByRole('option', { name: '直接上传', exact: true }).tap();
    await page.route(address + '/api/status', route => route.fulfill({ json: { offlineBackup: true } }));
    await settings.getByRole('button', { name: '保存设置' }).tap();
    assert.match(await settings.getByRole('alert').innerText(), /升级自建备份服务器/);
    assert.equal(await page.evaluate(() => OVOSelfBackup.config().auto.offlineSeconds), null);
    await page.unroute(address + '/api/status');
    await settings.getByRole('button', { name: '保存设置' }).tap();
    await settings.waitFor({ state: 'hidden' });
    await page.getByText(/离线备份已开启 · 最近同步/).waitFor();
    const offlineDevice = await page.evaluate(() => OVOSelfBackup.config().device);
    const readOfflinePolicy = () => JSON.parse(fs.readFileSync(path.join(temporary, 'data', 'offline', offlineDevice, 'meta.json'), 'utf8'));
    const policyAfterSave = readOfflinePolicy();
    assert.equal(policyAfterSave.offlineSeconds, 10);
    const readHistory = async () => {
        const response = await fetch(address + '/api/backups', { headers: { Authorization: 'Bearer ' + token } });
        assert.equal(response.status, 200);
        return (await response.json()).backups;
    };
    const heartbeatDeadline = Date.now() + 8_000;
    while (readOfflinePolicy().seenAt === policyAfterSave.seenAt && Date.now() < heartbeatDeadline) await delay(50);
    assert.ok(readOfflinePolicy().seenAt > policyAfterSave.seenAt, 'A short timeout must use a faster heartbeat');
    assert.deepEqual(await readHistory(), []);
    await page.close();
    const deadline = Date.now() + 15_000;
    let offlineRecord;
    do {
        [offlineRecord] = await readHistory();
        if (offlineRecord) break;
        await delay(50);
    } while (Date.now() < deadline);
    assert.equal(offlineRecord?.trigger, 'offline', 'The server must commit a snapshot with no open page');
    assert.ok(offlineRecord.savedAt - readOfflinePolicy().seenAt >= 10_000, 'The server must wait for the configured delay');

    const reopened = await browser.newPage();
    reopened.on('pageerror', error => errors.push(error.message));
    await reopened.clock.install();
    await reopened.goto(origin + '/offline');
    await reopened.getByRole('button', { name: '备份记录' }).tap();
    await reopened.getByText('此设备 · 离线备份', { exact: true }).waitFor();
    const message = await reopened.evaluate(async record => {
        const file = await OVOSelfBackup.download(record);
        const archive = await OVOSelfBackupFormat.unwrap(file, await OVOSelfBackupFormat.readHeader(file));
        const text = await new Response(archive.stream().pipeThrough(new DecompressionStream('gzip'))).text();
        return text.trim().split('\n').map(line => JSON.parse(line)).find(line => line.type === 'chat-history').value[0].content;
    }, offlineRecord);
    assert.equal(message, '离线备份测试消息');
    await reopened.getByRole('button', { name: '关闭', exact: true }).tap();
    await reopened.getByRole('button', { name: '备份设置' }).tap();
    const reopenedSettings = reopened.getByRole('dialog', { name: '备份设置', exact: true });
    const nestedPicker = reopened.locator('dialog.centered-select-top-layer:modal');
    const reopenedDelay = reopenedSettings.getByLabel('停止联络后等待');
    assert.equal(await reopenedDelay.inputValue(), 'custom');
    assert.equal(await reopenedSettings.getByLabel('自定义等待时间（秒）').inputValue(), '10');
    await reopenedDelay.tap();
    await nestedPicker.getByRole('option', { name: '90 秒（默认）' }).tap();
    await reopenedSettings.getByRole('button', { name: '保存设置' }).tap();
    await reopenedSettings.waitFor({ state: 'hidden' });
    assert.equal(readOfflinePolicy().offlineSeconds, undefined);
    await reopened.getByRole('button', { name: '备份设置' }).tap();
    assert.equal(await reopenedDelay.inputValue(), 'default');
    await reopenedSettings.getByLabel('离线后额外备份').tap();
    await reopened.evaluate(address => rows.set('latest:' + address, { checkedAt: Date.now(), record: {} }), address);
    await reopened.evaluate(() => {
        const settings = OVOSelfBackup.config();
        settings.auto.enabled = true;
        localStorage.setItem(OVOSelfBackup.CONFIG_KEY, JSON.stringify(settings));
    });
    await reopenedSettings.getByLabel('启用自动备份').tap();
    const serverFrequency = reopenedSettings.getByLabel('备份频率');
    await serverFrequency.tap();
    assert.equal(await hitTest(nestedPicker.getByRole('option', { name: '自定义', exact: true })), true);
    await nestedPicker.getByRole('option', { name: '自定义', exact: true }).tap();
    await reopened.waitForFunction(() => document.activeElement === document.querySelector('[data-hours]'));
    const serverHours = reopenedSettings.getByLabel('自定义间隔（小时）', { exact: true });
    await serverHours.fill('1.5');
    await reopenedSettings.getByRole('button', { name: '保存设置' }).tap();
    assert.match(await reopenedSettings.getByRole('alert').innerText(), /整小时数/);
    assert.equal(await hitTest(reopenedSettings.getByRole('alert')), true);
    await serverHours.fill('9');
    await reopenedSettings.getByRole('button', { name: '保存设置' }).tap();
    await reopenedSettings.waitFor({ state: 'hidden' });
    await reopened.getByText('自动备份已开启 · 每 9 小时', { exact: true }).waitFor();
    await reopened.getByRole('button', { name: '备份设置' }).tap();
    assert.equal(await serverFrequency.inputValue(), 'custom');
    assert.equal(await serverHours.inputValue(), '9');
    await reopenedSettings.getByRole('button', { name: '取消', exact: true }).tap();
    await reopened.clock.fastForward(8 * 3600_000);
    assert.equal((await readHistory()).length, 1);
    await reopened.clock.fastForward(3600_000 + 300_000);
    await reopened.getByText('完整备份已保存', { exact: true }).waitFor();
    assert.equal((await readHistory()).length, 2);
    assert.deepEqual(errors, []);
    console.log('Backup browser tests passed: mobile switches and modal layers, custom scheduling, and verified offline backup with a configurable timeout.');
} finally {
    try {
        await browser?.close();
        await new Promise(resolve => server.close(resolve));
        await new Promise(resolve => backupServer.close(resolve));
    } finally {
        const target = fs.realpathSync(temporary);
        assert.equal(path.dirname(target), root);
        assert.ok(path.basename(target).startsWith('.ovo-backup-dialog-test-'));
        fs.rmSync(target, { recursive: true, force: true });
    }
}
