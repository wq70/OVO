// Uses the built app, an isolated browser database, and local map/model fixtures.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(import.meta.dirname, '..');
const venue = { name: 'TOWER VIEW TERRACE', address: '东京都港区芝公园 3-3-1', country: 'JP', city: '东京',
    lat: 35.6594, lng: 139.7476, coordinateSystem: 'wgs84' };
const ios = process.env.OVO_LOCATION_TEST_IOS === '1';
const calls = [];
const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString());
        calls.push({ path: url.pathname, body });
        if (url.pathname === '/v1/query') {
            const isCity = body.params.q === 'tokyo';
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ features: [{ properties: isCity ? { name: '東京都', osm_value: 'province', countrycode: 'JP' } : { name: venue.name, city: venue.city, countrycode: 'JP' },
                geometry: { coordinates: isCity ? [139.75, 35.66] : [venue.lng, venue.lat] } }] }));
            return;
        }
        if (!url.pathname.endsWith('/completions')) { res.writeHead(404); res.end(); return; }
        const system = body.messages?.find(item => item.role === 'system')?.content || '';
        const input = body.messages?.at(-1)?.content || '';
        const query = { actor: '小悠', city: '东京', country: 'JP', near: '芝公园', keyword: '餐厅', exact: false, reference: false };
        const content = system.includes('ovo_place_search') && input.includes('在哪儿吃饭')
            ? '[OVO-SEARCH:' + JSON.stringify(query) + ']\n[小悠的消息：稍等，地图正在查。]'
            : system.includes('ovo_place_search') && input.includes('超时用例')
                ? '[OVO-SEARCH:' + JSON.stringify({ ...query, near: '', keyword: '超时用例', exact: true }) + ']'
                : '[小悠的位置：青云宗山门]';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } }));
        return;
    }
    if (url.pathname.endsWith('/models') || url.pathname === '/version.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
        return;
    }
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
    try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
        res.end(body);
    } catch (_) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    const executablePath = process.env.OVO_TEST_CHROMIUM
        || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined);
    browser = await chromium.launch({ headless: true, executablePath });
    const page = await browser.newPage({ viewport: { width: 360, height: 690 }, isMobile: true, hasTouch: true,
        userAgent: ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile Safari/604.1'
            : 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36',
        serviceWorkers: 'block' });
    const touch = await page.context().newCDPSession(page);
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack || error.message));
    let lastTap = 0;
    const tap = async locator => {
        // The production app has a five-rapid-tap style rescue gesture.
        const elapsed = Date.now() - lastTap;
        if (elapsed < 420) await new Promise(resolve => setTimeout(resolve, 420 - elapsed));
        await locator.tap();
        lastTap = Date.now();
    };
    const reroute = {
        'https://unpkg.com/dexie/dist/dexie.js': require.resolve('dexie'),
        'https://unpkg.com/dompurify@2.3.8/dist/purify.min.js': path.join(path.dirname(require.resolve('dompurify')), 'purify.min.js')
    };
    let timeoutCalls = 0;
    await page.route('https://**/*', async route => {
        const url = route.request().url();
        if (url.startsWith('https://www.openstreetmap.org/export/embed.html?')) {
            calls.push({ path: 'open-map', url });
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>地图标点</p>' });
        }
        if (url.startsWith('https://photon.komoot.io/api/')) {
            const query = new URL(url).searchParams;
            const term = query.get('q');
            const feature = (name, lng, lat, properties = {}) => ({ properties: { name, countrycode: 'JP', ...properties }, geometry: { coordinates: [lng, lat] } });
            calls.push({ path: 'photon', term });
            let features;
            if (term === 'tokyo') features = [feature('東京都', 139.75, 35.66, { osm_value: 'administrative' })];
            else if (term === '芝公园') features = [feature('芝公园', 139.748, 35.654)];
            else if (term === '超时用例' && timeoutCalls++ === 0) {
                await new Promise(resolve => setTimeout(resolve, 9800));
                features = [];
            } else {
                if (!term) await new Promise(resolve => setTimeout(resolve, 5000));
                features = [feature(term === '超时用例' ? term : venue.name, venue.lng, venue.lat,
                    { city: venue.city, district: '芝公园', street: '3-3-1' })];
            }
            return route.fulfill({ json: { features }, headers: { 'Access-Control-Allow-Origin': '*' } });
        }
        if (url.startsWith('https://apis.map.qq.com/ws/place/v1/search?')) {
            const query = new URL(url).searchParams;
            assert.equal(query.get('key'), 'fixture-tencent-browser');
            assert.equal(query.get('output'), 'jsonp');
            const callback = query.get('callback');
            assert.match(callback, /^ovoTencentPlace[0-9]+_[0-9]+$/);
            const data = { status: 0, data: [{ title: '上海博物馆', address: '人民大道', location: { lat: 31.23, lng: 121.47 }, ad_info: { city: '上海市' } }] };
            return route.fulfill({ contentType: 'application/javascript', body: callback + '&&' + callback + '(' + JSON.stringify(data) + ');' });
        }
        if (url.startsWith('https://api.map.baidu.com/api?')) {
            assert.match(url, /v=4\.0&ak=fixture(?:-baidu-browser)?&/);
            calls.push({ path: 'baidu-sdk' });
            const fixture = (poi => {
                class LocalSearch {
                    constructor(city, options) { this.city = city; this.options = options; }
                    getStatus() { return 0; }
                    results(pois) { queueMicrotask(() => this.options.onSearchComplete({ getCurrentNumPois: () => pois.length, getPoi: index => pois[index] })); }
                    search(keyword) {
                        window.fixtureMapCalls.push([this.city, keyword]);
                        if (keyword === '上海博物馆') this.results([{ title: keyword, address: '人民大道', city: '上海市', point: { lat: 31.23, lng: 121.47 } }]);
                        else this.results(keyword === '芝公园' ? [{ title: '芝公园', address: '东京都港区', point: { lat: 35.654, lng: 139.748 } }] : []);
                    }
                    searchNearby(keyword, point) {
                        window.fixtureMapCalls.push([this.city, keyword, point.lat]);
                        this.results(this.city === '东京' && keyword === '餐厅' ? [poi] : []);
                    }
                }
                window.fixtureMapCalls = [];
                window.BMap = {
                    LocalSearch,
                    Point: class { constructor(lng, lat) { this.lng = lng; this.lat = lat; } },
                    Convertor: class { translate(points, from, to, callback) { callback({ status: 0, points }); } },
                    Geocoder: class { getLocation(point, callback) { callback(window.fixtureRejectReverse ? null : { address: '芝公园附近', addressComponents: { city: '东京' } }); } },
                    Map: class {
                        constructor(element) { this.element = element; }
                        disableDragging() {}
                        disableScrollWheelZoom() {}
                        disableDoubleClickZoom() {}
                        centerAndZoom(point) { this.element.dataset.testMapCenter = point.lat + ',' + point.lng; }
                        destroy() { delete this.element.dataset.testMapCenter; }
                    }
                };
                window.ovoMapSdkReady();
            }).toString();
            return route.fulfill({ contentType: 'application/javascript', body: '(' + fixture + ')('
                + JSON.stringify({ title: venue.name, address: venue.address, point: { lat: venue.lat, lng: venue.lng } }) + ');' });
        }
        return reroute[url] ? route.fulfill({ path: reroute[url], contentType: 'application/javascript' }) : route.abort();
    });
    const defaults = await readFile(path.join(root, 'js/data/defaults-and-state.js'), 'utf8');
    const version = /const appVersion\s*=\s*["']([^"']+)/.exec(defaults)?.[1];
    const revision = /\brevision:\s*["']([^"']+)/.exec(defaults)?.[1] || '';
    await page.addInitScript(({ version, revision }) => {
        window.OVO_BAIDU_MAP_AK = 'fixture';
        navigator.geolocation.getCurrentPosition = resolve => queueMicrotask(() => resolve({
            coords: { latitude: 35.655789, longitude: 139.74898, accuracy: 31 }
        }));
        if (navigator.storage) navigator.storage.persisted = async () => true;
        localStorage.setItem('lastSeenVersion', version);
        localStorage.setItem('lastSeenUpdateLogRevision', revision);
        for (const guide of ['guide_search_entry', 'guide_char_gallery', 'guide_group_summary', 'guide_token_distribution']) localStorage.setItem(guide, 'true');
    }, { version, revision });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => typeof openChatRoom === 'function' && !!document.querySelector('#home-screen.active')
        && !!window.OvoChatLocation && window.saveData?.toString().includes('_isSaving'));
    await page.evaluate(async () => {
        db.apiSettings = { ...db.apiSettings, url: location.origin + '/fixture', key: 'fixture', model: 'fixture',
            provider: 'openai', streamEnabled: false, timePerceptionEnabled: false };
        db.characters.push({ id: 'test-char', realName: '小悠', remarkName: '小悠', myName: '小月', history: [
            { id: 'legacy', role: 'assistant', content: '[小悠的位置：青云宗山门]', timestamp: Date.now() },
            { id: 'old-timeout', role: 'assistant', content: '[小悠的位置：查询超时]', timestamp: Date.now(), locationLookup: 'timeout', excludeFromContext: true },
            { id: 'arrived', role: 'assistant', content: '[小悠的消息：刚到了东京芝公园。]', timestamp: Date.now() }
        ], theme: 'white_pink', worldBookIds: [], persona: '常住上海。', myPersona: '', maxMemory: 25, statusPanel: {} });
        await saveCharacter('test-char');
        openChatRoom('test-char', 'private');
    });
    await page.locator('.location-card').filter({ hasText: '青云宗山门' }).waitFor();
    assert.equal(await page.locator('.ovo-real-location').count(), 0);
    await tap(page.locator('#chat-settings-btn'));
    await tap(page.locator('[data-tab="setting-tab-ext"]'));
    const toggle = page.locator('#setting-real-location-enabled');
    const locationSettings = page.locator('#location-search-settings');
    const picker = locationSettings.locator('#location-search-picker');
    const add = locationSettings.getByRole('button', { name: '添加来源', exact: true });
    const source = name => locationSettings.getByRole('button', { name, exact: true }).and(locationSettings.locator('.ovo-location-provider-name'));
    const sources = () => locationSettings.locator('.ovo-location-provider-name').allTextContents();
    const chooseSource = async (trigger, name) => {
        await tap(trigger);
        await tap(picker.getByRole('button', { name, exact: true }));
    };
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await locationSettings.isVisible(), false);
    await tap(toggle.locator('..'));
    assert.equal(await locationSettings.isVisible(), true);
    assert.equal(await page.locator('#setting-real-location-city').count(), 0);
    const advanced = locationSettings.locator('#location-search-advanced summary');
    assert.equal(await add.isVisible(), false);
    await tap(advanced);
    const mode = page.locator('#location-search-mode');
    assert.equal(await mode.inputValue(), 'browser');
    assert.deepEqual(await sources(), ['公共服务']);
    assert.equal(await locationSettings.locator('.ovo-location-provider-order, input[type="password"], input[type="checkbox"]').count(), 0);
    await tap(add);
    await picker.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await picker.isVisible(), false);
    assert.equal(await add.evaluate(button => button === document.activeElement), true);
    assert.equal(await locationSettings.isVisible(), true);

    await chooseSource(source('公共服务'), '百度地图');
    assert.deepEqual(await sources(), ['百度地图']);
    const baiduKey = page.locator('#location-provider-baidu');
    const tencentKey = page.locator('#location-provider-tencent');
    const china = { city: '上海', country: 'CN', near: '', keyword: '上海博物馆', exact: true, reference: false };
    await baiduKey.fill('fixture-baidu-browser');
    await baiduKey.blur();
    assert.equal((await page.evaluate(query => window.OvoLocationSearch.search(query), china)).place.provider, 'baidu');
    await chooseSource(add, '腾讯地图');
    assert.deepEqual(await sources(), ['百度地图', '腾讯地图']);
    await tencentKey.fill('fixture-tencent-browser');
    await tencentKey.blur();
    assert.equal((await page.evaluate(query => window.OvoLocationSearch.search(query), china)).place.provider, 'baidu');
    await tap(locationSettings.getByRole('button', { name: '腾讯地图上移' }));
    assert.deepEqual(await sources(), ['腾讯地图', '百度地图']);
    assert.equal(await baiduKey.inputValue(), 'fixture-baidu-browser');
    assert.equal((await page.evaluate(query => window.OvoLocationSearch.search(query), china)).place.provider, 'tencent');
    assert.ok(await locationSettings.evaluate(panel => {
        const rect = panel.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && panel.scrollWidth <= panel.clientWidth;
    }));
    await tap(toggle.locator('..'));
    assert.equal(await locationSettings.isVisible(), false);
    await tap(toggle.locator('..'));
    assert.deepEqual(await sources(), ['腾讯地图', '百度地图']);

    await tap(mode);
    const modePicker = page.locator('.centered-select-overlay');
    await modePicker.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await modePicker.isVisible(), false);
    await page.waitForFunction(() => document.activeElement.id === 'location-search-mode');
    await tap(mode);
    await tap(modePicker.getByText('用自己的查询服务', { exact: true }));
    assert.deepEqual(await sources(), ['公共服务']);
    const address = page.locator('#location-search-address');
    await address.fill(await page.evaluate(() => location.origin));
    await address.blur();
    const own = await page.evaluate(() => window.OvoLocationSearch.search({ city: '东京', country: 'JP', near: '', keyword: 'TOWER VIEW TERRACE', exact: true, reference: false }));
    assert.equal(own.place?.name, venue.name);
    assert.ok(calls.some(call => call.path === '/v1/query' && call.body.operation === 'photon'));
    await chooseSource(source('公共服务'), '腾讯地图');
    assert.equal(await tencentKey.inputValue(), '');
    await mode.selectOption('browser');
    assert.deepEqual(await sources(), ['腾讯地图', '百度地图']);
    assert.equal(await tencentKey.inputValue(), 'fixture-tencent-browser');
    await tap(locationSettings.getByRole('button', { name: '百度地图移除' }));
    assert.deepEqual(await sources(), ['腾讯地图']);
    assert.equal(await locationSettings.locator('.ovo-location-provider-order').count(), 0);
    await chooseSource(add, '百度地图');
    assert.equal(await baiduKey.inputValue(), 'fixture-baidu-browser');
    await tap(locationSettings.getByRole('button', { name: '腾讯地图移除' }));
    await chooseSource(source('百度地图'), '公共服务');
    assert.deepEqual(await sources(), ['公共服务']);
    calls.length = 0;
    await page.locator('#chat-settings-form').evaluate(form => form.requestSubmit());
    await page.waitForFunction(() => db.characters[0].realLocation?.enabled === true);
    await page.evaluate(() => openChatRoom('test-char', 'private'));
    const send = async message => {
        const input = page.locator('#message-input');
        await input.fill(message);
        await input.press('Enter');
    };
    await send('你在哪儿吃饭？');
    await tap(page.locator('#get-reply-btn'));
    const placeholder = page.locator('.ovo-location-lookup.is-pending');
    await placeholder.waitFor();
    const messageId = await placeholder.evaluate(card => card.closest('.message-wrapper').dataset.id);
    await page.locator('#message-area').getByText('稍等，地图正在查。', { exact: true }).waitFor();
    assert.equal(await placeholder.isVisible(), true);
    const card = page.getByRole('button', { name: '查看地图：TOWER VIEW TERRACE' });
    await card.waitFor();
    assert.equal(await card.evaluate(element => element.closest('.message-wrapper').dataset.id), messageId);
    const model = calls.findIndex(call => call.path.endsWith('/completions'));
    assert.ok(model >= 0 && model < calls.findIndex(call => call.path === 'photon'));
    assert.match(JSON.stringify(calls[model].body), /常住上海/);
    assert.doesNotMatch(JSON.stringify(calls[model].body), /fixture-amap|TOWER VIEW TERRACE/);
    assert.equal(await card.locator('strong').innerText(), venue.name);
    assert.equal(await page.evaluate(id => db.characters[0].history.find(message => message.id === id).location.coordinateSystem, messageId), 'wgs84');
    await tap(card);
    const detail = page.locator('#location-detail-modal');
    await detail.waitFor();
    const publicMap = detail.locator('iframe[title="开放街图位置预览"]');
    await publicMap.waitFor();
    assert.match(await publicMap.getAttribute('src'), /marker=35\.6594%2C139\.7476/);
    await detail.frameLocator('iframe').getByText('地图标点').waitFor();
    await tap(detail.getByRole('button', { name: '用地图打开' }));
    assert.match(await detail.getByRole('link', { name: '百度地图 App' }).getAttribute('href'), ios ? /^baidumap:\/\/map\/marker/ : /^bdapp:\/\/map\/marker/);
    assert.match(await detail.getByRole('link', { name: '百度地图网页版' }).getAttribute('href'), /^https:/);
    assert.ok(await detail.evaluate(dialog => {
        const rect = dialog.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
            && dialog.scrollWidth <= dialog.clientWidth && document.elementFromPoint(0, 0) === dialog;
    }));
    await page.keyboard.press('Escape');
    assert.equal(await detail.isVisible(), true);
    assert.equal(await detail.getByRole('link', { name: '百度地图 App' }).isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'location-app-toggle');
    await page.keyboard.press('Escape');
    assert.equal(await detail.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), '查看地图：TOWER VIEW TERRACE');

    const openSend = async () => {
        if (!await page.locator('#chat-expansion-panel.visible').count()) await tap(page.locator('#toggle-expansion-btn'));
        await tap(page.locator('#location-btn'));
    };
    await openSend();
    const sender = page.locator('#send-location-modal');
    await tap(sender.getByRole('button', { name: '获取当前位置' }));
    await sender.locator('#location-device-preview').waitFor({ timeout: 14000 }).catch(async error => {
        throw new Error('设备定位状态：' + await sender.locator('#location-device-status').textContent(), { cause: error });
    });
    assert.match(await sender.getByRole('status').innerText(), /精度约 31 米/);
    assert.equal(await sender.locator('#location-place-input').inputValue(), '芝公园附近');
    await sender.locator('#location-distance-input').fill('3');
    await tap(sender.locator('#location-unit-select'));
    const unitChooser = page.locator('.centered-select-top-layer');
    await unitChooser.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await unitChooser.isVisible(), false);
    assert.equal(await sender.isVisible(), true);
    assert.equal(await sender.locator('#location-distance-input').inputValue(), '3');
    await tap(sender.getByRole('button', { name: '发送', exact: true }));
    await page.getByRole('button', { name: '查看地图：芝公园附近' }).waitFor();
    const sent = await page.evaluate(() => db.characters[0].history.at(-1));
    assert.equal(sent.location.source, 'device');
    assert.equal(sent.location.lat, 35.655789);
    assert.doesNotMatch(sent.content, /35\.655789|139\.74898/);
    await send('超时用例');
    await tap(page.locator('#get-reply-btn'));
    const pendingTimeout = page.locator('.ovo-location-lookup.is-pending');
    await pendingTimeout.waitFor();
    const timeoutId = await pendingTimeout.evaluate(card => card.closest('.message-wrapper').dataset.id);
    const timeoutCard = page.locator(`.message-wrapper[data-id="${timeoutId}"]`);
    await timeoutCard.getByText('查询超时', { exact: true }).waitFor({ timeout: 12000 });
    assert.match(await timeoutCard.getByRole('link', { name: '去地图里搜' }).getAttribute('href'), /google\.com\/maps\/search/);
    await tap(timeoutCard.getByRole('button', { name: '重新查询' }));
    await timeoutCard.getByRole('button', { name: '查看地图：超时用例' }).waitFor();
    assert.equal(await page.locator('#location-retry-modal').isVisible(), false);
    await send('今天天气怎么样？');
    await tap(page.locator('#get-reply-btn'));
    await page.waitForFunction(() => db.characters[0].history.at(-1)?.role === 'assistant');
    assert.doesNotMatch(JSON.stringify(calls.filter(call => call.path.endsWith('/completions')).at(-1).body), /35\.655789|139\.74898/);
    await page.reload();
    await page.waitForFunction(() => db.characters.some(item => item.id === 'test-char'));
    await page.evaluate(() => openChatRoom('test-char', 'private'));
    await page.getByRole('button', { name: '查看地图：芝公园附近' }).waitFor();
    await timeoutCard.getByRole('button', { name: '查看地图：超时用例' }).waitFor();

    const oldCard = page.locator('.message-wrapper[data-id="old-timeout"]');
    const oldRetry = oldCard.getByRole('button', { name: '重新查询' });
    const oldStatus = oldCard.getByText('查询超时', { exact: true });
    await oldStatus.scrollIntoViewIfNeeded();
    const box = await oldStatus.boundingBox();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 5, y: box.y + 5 }] });
    const retryMenuItem = page.getByRole('menuitem', { name: '重新查询' });
    await retryMenuItem.waitFor();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.keyboard.press('Enter');
    const retryDialog = page.locator('#location-retry-modal');
    await retryDialog.waitFor();
    assert.equal(await retryMenuItem.isVisible(), false);
    assert.equal(await retryDialog.evaluate(dialog => document.elementFromPoint(0, 0) === dialog), true);
    await tap(retryDialog.locator('#location-retry-country'));
    const countries = page.locator('.centered-select-top-layer');
    await countries.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await countries.isVisible(), false);
    assert.equal(await retryDialog.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await retryDialog.isVisible(), false);
    await page.waitForFunction(() => document.activeElement.textContent === '重新查询');
    await tap(oldRetry);
    await retryDialog.locator('#location-retry-country').selectOption('JP');
    await retryDialog.getByLabel('城市', { exact: true }).fill('东京');
    await retryDialog.getByLabel('地点名称').fill(venue.name);
    await tap(retryDialog.getByRole('button', { name: '查询地点' }));
    await oldCard.getByRole('button', { name: '查看地图：TOWER VIEW TERRACE' }).waitFor();
    const checkedMessage = await page.evaluate(() => db.characters[0].history.find(message => message.id === 'old-timeout'));
    assert.equal(checkedMessage.locationQuery.country, 'JP');
    assert.equal(checkedMessage.locationLookup, undefined);
    await tap(page.locator('#chat-settings-btn'));
    await tap(page.locator('[data-tab="setting-tab-ext"]'));
    assert.equal(await toggle.isChecked(), true);
    assert.equal(await locationSettings.isVisible(), true);
    assert.deepEqual(await sources(), ['公共服务']);
    await tap(advanced);
    await chooseSource(add, '百度地图');
    assert.equal(await baiduKey.inputValue(), 'fixture-baidu-browser');
    await tap(locationSettings.getByRole('button', { name: '百度地图移除' }));
    await tap(page.locator('#chat-settings-screen .back-btn'));
    await page.locator('#chat-settings-screen').waitFor({ state: 'hidden' });

    await openSend();
    await page.evaluate(() => { window.fixtureRejectReverse = true; });
    await tap(sender.getByRole('button', { name: '获取当前位置' }));
    await sender.locator('#location-device-preview').waitFor();
    assert.match(await sender.getByRole('status').innerText(), /地址暂未解析/);
    await tap(sender.getByRole('button', { name: '关闭发送定位' }));
    await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (_, reject) => reject({ code: 1 }); });
    await openSend();
    await tap(sender.getByRole('button', { name: '获取当前位置' }));
    await sender.getByRole('status').filter({ hasText: '手填地点' }).waitFor();
    await sender.locator('#location-place-input').fill('自填地点');
    await tap(sender.getByRole('button', { name: '发送', exact: true }));
    await page.locator('.location-card').filter({ hasText: '自填地点' }).waitFor();
    assert.equal(await page.evaluate(() => db.characters[0].history.at(-1).location), undefined);

    await page.evaluate(async name => {
        const group = { id: 'test-location-group', name: '周末群', me: { nickname: '小月' }, worldBookIds: [],
            members: [{ id: 'test-member', originalCharId: 'test-char', realName: '小悠', groupNickname: '悠' }], history: [
                { id: 'group-timeout', senderId: 'test-member', role: 'assistant', timestamp: Date.now(),
                    content: '[小悠的位置：查询超时]', locationLookup: 'timeout', excludeFromContext: true,
                    locationQuery: { country: 'JP', city: '东京', keyword: name, exact: true, reference: false } }
            ] };
        db.groups.push(group);
        await saveGroup(group.id);
        openChatRoom(group.id, 'group');
    }, venue.name);
    const groupCard = page.locator('.message-wrapper[data-id="group-timeout"]');
    await tap(groupCard.getByRole('button', { name: '重新查询' }));
    await groupCard.getByRole('button', { name: '查看地图：TOWER VIEW TERRACE' }).waitFor();
    await page.waitForFunction(async () => (await dexieDB.groups.get('test-location-group'))?.history[0]?.location?.source === 'role');
    const groupMessage = await page.evaluate(() => db.groups[0].history[0]);
    assert.equal(groupMessage.senderId, 'test-member');
    assert.equal(groupMessage.content, '[小悠的位置：TOWER VIEW TERRACE]');
    assert.deepEqual(errors, []);
    console.log('实际单聊与群聊入口通过超时重查、旧卡补填、免密钥地图、设备权限、历史重载和窄屏弹窗测试。');
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
