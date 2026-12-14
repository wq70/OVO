import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const normalize = body => body.toString().replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const sha = body => createHash('sha256').update(normalize(body)).digest('hex');
const generated = { self: {} };
vm.runInNewContext(read('sw-assets.js'), generated);
const generatedManifest = generated.self.__OVO_SW_MANIFEST;
for (const asset of generatedManifest.assets) {
    const contents = fs.readFileSync(path.join(root, asset));
    // November clients decode every download as UTF-8 before comparing hashes.
    assert.equal(generatedManifest.integrity[asset], sha(contents), 'November update would reject ' + asset);
}
assert.ok(generatedManifest.assets.includes('js/vendor/pako.min.js'));
for (const name of ['pdf', 'archive']) {
    const prefix = 'js/modules/read-together/local-assets/web-' + name + '.';
    const parts = generatedManifest.assets.filter(p => p.startsWith(prefix)).map(p => {
        const document = { currentScript: {} };
        assert.ok(Buffer.byteLength(read(p)) <= 256 * 1024, 'oversized update part: ' + p);
        vm.runInNewContext(read(p), { document });
        const part = document.currentScript.readingAssets;
        assert.equal(p, prefix + part.index + '.js');
        return part;
    }).sort((a, b) => a.index - b.index);
    assert.ok(parts.length > 0);
    const data = parts.map(part => part.text).join('');
    for (const [index, part] of parts.entries()) {
        assert.equal(part.index, index);
        assert.equal(part.count, parts.length);
        assert.equal(part.id, sha(data).slice(0, 16));
    }
    const packed = JSON.parse(data);
    const dir = 'js/vendor/reading/' + name + '/';
    const files = fs.readdirSync(path.join(root, dir), { recursive: true });
    for (const file of files.filter(p => /\.(?:wasm|bcmap|pfb|ttf|icc)$/i.test(p))) {
        const relative = file.split(path.sep).join('/');
        assert.ok(!generatedManifest.assets.includes(dir + relative));
        const key = name === 'archive' ? 'wasm' : relative;
        assert.equal(packed[key], fs.readFileSync(path.join(root, dir, file)).toString('base64'), file);
    }
}
assert.equal(generatedManifest.version, createHash('sha256')
    .update(JSON.stringify(generatedManifest.integrity))
    .update(normalize(read('sw.js'))).digest('hex').slice(0, 16));

function release(version) {
    const files = { 'index.html': `<html>${version}</html>`, 'js/app.js': `app-${version}`,
        'css/app.css': `style-${version}\n`, 'js/vendor/tokenizer/dictionary.js': `dictionary-${version}` };
    return { files, manifest: { version: version.repeat(16), assets: Object.keys(files),
        integrity: Object.fromEntries(Object.entries(files).map(([name, body]) => [name, sha(body)])) } };
}

function workerHarness(repo, { stores = new Map(), builtin = release('1') } = {}) {
    const scope = `https://example.test/${repo ? repo + '/' : ''}`;
    const handlers = new Map();
    let server = builtin;
    let broken = null;
    let stale = null;
    let paused = null;
    let calls = [];
    let notifications = 0;
    let activations = 0;
    let windows = [];
    const cacheApi = {
        async open(name) {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name);
            return {
                async match(key) { return store.get(typeof key === 'string' ? key : key.url)?.clone(); },
                async put(key, response) { store.set(typeof key === 'string' ? key : key.url, response.clone()); },
                async delete(key) { return store.delete(key); }
            };
        },
        async keys() { return [...stores.keys()]; },
        async delete(name) { return stores.delete(name); }
    };
    const sandbox = {
        URL, Request, Response, AbortController, Uint8Array, TextEncoder, setTimeout, clearTimeout,
        crypto: webcrypto, caches: cacheApi, console: { log() {}, warn() {} },
        clients: { async claim() {}, async matchAll() { return windows; } },
        importScripts() { sandbox.self.__OVO_SW_MANIFEST = builtin.manifest; },
        self: { registration: { scope, async showNotification() { notifications++; } },
            location: new URL(scope), async skipWaiting() { activations++; },
            addEventListener(type, fn) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(fn); } },
        async fetch(input, options = {}) {
            const url = new URL(typeof input === 'string' ? input : input.url);
            assert.equal(url.origin, 'https://example.test');
            assert.ok(url.pathname.startsWith(new URL(scope).pathname), 'must use current repository deployment path');
            const asset = url.pathname.slice(scope.length - url.origin.length);
            calls.push({ asset, cache: options.cache, url: url.href });
            if (asset === paused) await new Promise((resolve, reject) => {
                if (options.signal?.aborted) reject(new Error('aborted'));
                options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
            });
            if (asset === broken) return new Response('unavailable', { status: 503 });
            if (asset === 'sw-assets.js') return new Response(`self.__OVO_SW_MANIFEST=${JSON.stringify(server.manifest)};`);
            const body = asset === stale ? '<html>redirect fallback</html>' : server.files[asset];
            return new Response(body || 'missing', { status: body ? 200 : 404 });
        }
    };
    vm.runInNewContext(read('sw.js'), sandbox, { filename: 'sw.js' });
    async function dispatch(type, extra = {}) {
        const pending = [];
        let response;
        const event = { waitUntil(promise) { pending.push(promise); }, respondWith(promise) { response = promise; }, ...extra };
        for (const fn of handlers.get(type) || []) fn(event);
        await Promise.all(pending);
        return response ? await response : undefined;
    }
    async function message(type, token = 'test', client = 'client-1') {
        const output = [];
        await dispatch('message', { data: { type, token }, source: { id: client, url: scope },
            ports: [{ postMessage(value) { output.push(value); } }] });
        return output;
    }
    const stateName = `ovo-app-state-${encodeURIComponent(scope)}`;
    const activeKey = new URL('__ovo_active_shell__', scope).href;
    return { scope, stores, calls, dispatch, message,
        set server(value) { server = value; }, set broken(value) { broken = value; },
        set stale(value) { stale = value; }, set paused(value) { paused = value; },
        set windows(value) { windows = value; },
        async active() { return (await (await cacheApi.open(stateName)).match(activeKey)).json(); },
        async asset(name) { return dispatch('fetch', { request: { method: 'GET', url: new URL(name, scope).href, mode: 'cors' } }); },
        get notifications() { return notifications; },
        get activations() { return activations; }
    };
}

for (const repo of ['OVO', 'xinOVO', 'TUT', '']) {
    const h = workerHarness(repo);
    h.stores.set(`ovo-app-shell-${encodeURIComponent('https://example.test/Other/')}-existing`, new Map());
    await h.dispatch('install');
    await h.dispatch('activate');
    assert.ok([...h.stores.keys()].some(name => name.includes('Other')), 'other site cache must survive');
    assert.equal(h.calls.some(call => call.asset.includes('tokenizer')), false, 'dictionary stays lazy');
    assert.ok(h.calls.every(call => call.cache === 'no-store' && call.url.includes('ovo-update=')));
    const before = await h.active();
    h.server = release('2');
    const staged = await h.message('OVO_UPDATE_PREPARE', 'new-release');
    assert.equal(staged.at(-1).type, 'done');
    assert.equal(staged.filter(msg => msg.type === 'progress').at(-1).completed, 3);
    assert.equal((await h.active()).name, before.name, 'download alone must not change active cache');
    assert.equal(await (await h.asset('js/app.js')).text(), 'app-1');
    const nav = await h.dispatch('fetch', { request: { method: 'GET', url: h.scope, mode: 'navigate' } });
    assert.equal(await nav.text(), '<html>1</html>', 'new navigation must not mix with old scripts');
    assert.equal((await h.message('OVO_UPDATE_APPLY', 'new-release')).at(-1).type, 'done');
    assert.equal(await (await h.asset('js/app.js')).text(), 'app-2');
    assert.equal(h.stores.has(before.name), false, 'old own cache is removed after success');
    const dictionary = await h.asset('js/vendor/tokenizer/dictionary.js');
    assert.equal(await dictionary.text(), 'dictionary-2');
    assert.ok([...h.stores.keys()].some(name => name.includes('Other')));
}

const refresh = workerHarness('OVO');
await refresh.dispatch('install');
await refresh.dispatch('activate');
const browserReload = () => refresh.dispatch('fetch', { request: {
    method: 'GET', url: refresh.scope, mode: 'navigate', cache: 'reload'
} });
const upgrade = release('2');
upgrade.files['css/app.css'] = 'style-1\n';
upgrade.manifest.integrity['css/app.css'] = sha(upgrade.files['css/app.css']);
refresh.server = upgrade;
refresh.broken = 'js/app.js';
assert.equal(await (await browserReload()).text(), '<html>1</html>', 'failed refresh keeps the complete old version');
assert.equal(await (await refresh.asset('js/app.js')).text(), 'app-1');
assert.equal([...refresh.stores.keys()].some(name => name.includes('pull-refresh-')), false);
refresh.broken = null;
const beforeReload = refresh.calls.length;
assert.equal(await (await browserReload()).text(), '<html>2</html>', 'normal refresh loads the complete new version');
assert.equal(await (await refresh.asset('js/app.js')).text(), 'app-2');
assert.equal(refresh.calls.slice(beforeReload).some(call => call.asset === 'css/app.css'), false, 'reuse unchanged assets');
refresh.broken = 'sw-assets.js';
assert.equal(await (await browserReload()).text(), '<html>2</html>', 'offline refresh opens the cached version');

const h = workerHarness('xinOVO');
await h.dispatch('install');
await h.dispatch('activate');
const original = await h.active();
h.broken = 'css/app.css';
assert.equal((await h.message('OVO_UPDATE_PREPARE', 'failed')).at(-1).type, 'error');
assert.equal((await h.active()).name, original.name);
assert.equal([...h.stores.keys()].some(name => name.endsWith('pull-failed')), false);
h.broken = null;
h.stale = 'js/app.js';
assert.match((await h.message('OVO_UPDATE_PREPARE', 'stale')).at(-1).message, /尚未同步/);
assert.equal((await h.active()).name, original.name);
h.stale = null;
const windowsRelease = release('1');
windowsRelease.files['css/app.css'] = 'style-1\r\n';
h.server = windowsRelease;
await h.message('OVO_UPDATE_PREPARE', 'same-version');
await h.message('OVO_UPDATE_APPLY', 'same-version');
assert.notEqual((await h.active()).name, original.name, 'same version must be re-downloadable');
await h.message('OVO_UPDATE_PREPARE', 'tab-a');
await h.message('OVO_UPDATE_PREPARE', 'tab-b');
assert.equal((await h.message('OVO_UPDATE_APPLY', 'tab-a')).at(-1).type, 'done');
assert.match((await h.message('OVO_UPDATE_APPLY', 'tab-b')).at(-1).message, /其他页面/);
await h.message('OVO_UPDATE_DISCARD', 'tab-b');
const valid = await h.active();
const installer = workerHarness('xinOVO', { stores: h.stores, builtin: release('3') });
installer.broken = 'css/app.css';
await assert.rejects(installer.dispatch('install'), /下载失败/);
assert.equal((await h.active()).name, valid.name, 'failed auto install must preserve current cache');
installer.broken = null;
await installer.dispatch('install');
assert.equal(installer.activations, 0, 'a complete installation waits for a refresh request');
assert.equal((await h.active()).name, valid.name);
const waiting = workerHarness('xinOVO', { stores: installer.stores, builtin: release('3') });
const otherWindow = { id: 'other-app', url: 'https://example.test/TUT/' };
waiting.windows = [{ id: 'client-2', url: waiting.scope }, otherWindow];
assert.match((await waiting.message('OVO_UPDATE_ACTIVATE')).at(-1).message, /其他网页/);
assert.equal(waiting.activations, 0);
waiting.windows = [otherWindow];
assert.equal((await waiting.message('OVO_UPDATE_ACTIVATE')).at(-1).type, 'done');
assert.equal(waiting.activations, 1);
await waiting.dispatch('activate');
assert.equal(await (await waiting.asset('js/app.js')).text(), 'app-3', 'activation survives a restarted waiting worker');
assert.ok(waiting.stores.has(valid.name), 'keep the previously working cache');
const currentlyActive = await h.active();
h.paused = 'js/app.js';
const cancelling = h.message('OVO_UPDATE_PREPARE', 'cancelled');
while (!h.calls.some(call => call.asset === 'js/app.js' && call.url.includes('cancelled'))) {
    await new Promise(resolve => setTimeout(resolve, 0));
}
assert.equal((await h.message('OVO_UPDATE_PREPARE', 'double-click')).at(-1).type, 'error');
await h.message('OVO_UPDATE_DISCARD', 'cancelled');
assert.equal((await cancelling).at(-1).type, 'error');
assert.equal((await h.active()).name, currentlyActive.name);
assert.equal([...h.stores.keys()].some(name => name.endsWith('pull-cancelled')), false);
await h.dispatch('message', { data: { type: 'SHOW_NOTIFICATION', payload: { title: 'existing notification' } } });
await h.dispatch('push', { data: { json() { return { title: 'existing push' }; } } });
assert.equal(h.notifications, 2, 'existing notification and push behavior must remain');

function pageHarness({ confirmed = true, generating = false, saved = true, failDownload = false,
    pauseDownload = false, sameVersion = false, fresh = false } = {}) {
    let reloads = 0;
    let saves = 0;
    let anotherWindow = false;
    const events = [];
    const labels = { textContent: '拉取最新文件' };
    const elements = {
        'ovo-file-update-btn': { textContent: '', disabled: false, querySelector() { return labels; }, setAttribute() {}, focus() {} },
        'ovo-file-update-status': { textContent: '' },
        'custom-confirm-ok-btn': { textContent: '确定' }
    };
    class Channel {
        constructor() {
            this.port1 = { close() {} };
            this.port2 = { postMessage: data => queueMicrotask(() => this.port1.onmessage?.({ data })) };
        }
    }
    const legacy = { state: 'activated', postMessage() { events.push('unexpected message to old worker'); } };
    const worker = Object.assign(new EventTarget(), {
        state: 'installing',
        setState(state) { this.state = state; this.dispatchEvent(new Event('statechange')); },
        postMessage(message, [port]) {
            events.push(message.type);
            if (anotherWindow) {
                port.postMessage({ type: 'error', message: '请先关闭其他网页' });
                return;
            }
            registration.waiting = null;
            registration.active = this;
            port.postMessage({ type: 'done' });
            queueMicrotask(() => this.setState('activated'));
        }
    });
    const registration = Object.assign(new EventTarget(), {
        scope: 'https://example.test/TUT/', active: legacy, installing: null, waiting: null,
        async update() {
            events.push('check');
            if (sameVersion) return;
            this.installing = worker;
            this.dispatchEvent(new Event('updatefound'));
            if (pauseDownload) return;
            queueMicrotask(() => {
                this.installing = null;
                if (!failDownload) this.waiting = worker;
                worker.setState(failDownload ? 'redundant' : 'installed');
            });
        }
    });
    const data = { characters: [{ id: 'c', history: ['user data'] }], groups: [], apiSettings: { secret: 'existing' } };
    const initial = structuredClone(data);
    const sandbox = {
        URL, AbortController, MessageChannel: Channel, setTimeout, clearTimeout, queueMicrotask,
        navigator: { serviceWorker: Object.assign(new EventTarget(), { controller: legacy, async getRegistration(scope) {
            assert.equal(scope, registration.scope);
            return fresh ? undefined : registration;
        }, async register(url, options) {
            assert.equal(url, 'https://example.test/TUT/sw.js');
            assert.equal(options.scope, 'https://example.test/TUT/');
            assert.equal(options.updateViaCache, 'none');
            events.push('register');
            return registration;
        } }) },
        window: { isSecureContext: true }, location: { protocol: 'https:', reload() { reloads++; } },
        document: { currentScript: { src: 'https://example.test/TUT/js/modules/tutorial/file-update.js' },
            getElementById(id) { return elements[id] || null; } },
        db: data, isGenerating: generating, loadingBtn: false,
        async customConfirm(message) { assert.match(message, /备份/); return confirmed; },
        async saveData() { saves++; events.push('save'); return saved; },
        characterSaveQueues: new Map(), groupSaveQueues: new Map()
    };
    vm.runInNewContext(read('js/modules/tutorial/file-update.js'), sandbox);
    return { api: sandbox.window.OVOFileUpdate, events, elements, labels,
        get reloads() { return reloads; }, get saves() { return saves; },
        set anotherWindow(value) { anotherWindow = value; },
        preserved() { assert.deepEqual(data, initial); } };
}

const success = pageHarness();
await success.api.run();
assert.equal(success.reloads, 0);
assert.equal(success.saves, 0);
assert.deepEqual(success.events, ['check'], 'never ask the old worker to check for updates');
assert.equal(success.labels.textContent, '刷新页面');
assert.match(success.elements['ovo-file-update-status'].textContent, /新版文件已准备好/);
await success.api.run();
assert.equal(success.reloads, 1);
assert.equal(success.saves, 1);
assert.deepEqual(success.events, ['check', 'save', 'OVO_UPDATE_ACTIVATE']);
assert.match(success.elements['ovo-file-update-status'].textContent, /数据已保存/);
success.preserved();
for (const options of [{ confirmed: false }, { generating: true }, { failDownload: true }]) {
    const page = pageHarness(options);
    await page.api.run();
    assert.equal(page.reloads, 0);
    assert.equal(page.events.includes('OVO_UPDATE_ACTIVATE'), false);
    assert.equal(page.elements['ovo-file-update-btn'].disabled, false, 'retry stays available');
    page.preserved();
}
const noUpdate = pageHarness({ sameVersion: true, fresh: true });
await noUpdate.api.run();
await noUpdate.api.run();
assert.deepEqual(noUpdate.events, ['register', 'check', 'save']);
assert.equal(noUpdate.reloads, 1);
const failedSave = pageHarness({ saved: false });
await failedSave.api.run();
await failedSave.api.run();
assert.deepEqual(failedSave.events, ['check', 'save']);
assert.equal(failedSave.reloads, 0);
assert.equal(failedSave.labels.textContent, '刷新页面');
const multiWindow = pageHarness();
multiWindow.anotherWindow = true;
await multiWindow.api.run();
await multiWindow.api.run();
assert.equal(multiWindow.reloads, 0);
assert.match(multiWindow.elements['ovo-file-update-status'].textContent, /关闭其他网页/);
multiWindow.anotherWindow = false;
await multiWindow.api.run();
assert.equal(multiWindow.reloads, 1);
const cancel = pageHarness({ pauseDownload: true });
const pending = cancel.api.run();
while (!cancel.events.includes('check')) await new Promise(resolve => setTimeout(resolve, 0));
await cancel.api.run();
await pending;
assert.equal(cancel.reloads, 0);
assert.match(cancel.elements['ovo-file-update-status'].textContent, /已取消/);
cancel.preserved();

// Exercise the real existing save queue: the new result must report failure without
// changing its coalescing behavior or introducing a database migration.
const dataSource = read('js/data/indexed-db.js');
const saveStart = dataSource.indexOf('let saveDataPromise = null;');
const saveEnd = dataSource.indexOf('/**', saveStart);
let writes = 0;
let shouldFail = false;
let releaseWrite;
const gate = new Promise(resolve => { releaseWrite = resolve; });
const table = { async bulkPut() { writes++; await gate; if (shouldFail) throw new Error('disk full'); } };
const saveSandbox = { navigator: {}, db: { characters: [], groups: [], worldBooks: [], myStickers: [] },
    dexieDB: { characters: table, groups: table, worldBooks: table, myStickers: table,
        globalSettings: { async put() {} } },
    globalSettingKeys: [], window: {}, console: { error() {} }, showToast() {} };
vm.createContext(saveSandbox);
vm.runInContext(dataSource.slice(saveStart, saveEnd) + '\nglobalThis.runSave = saveData;', saveSandbox);
const firstSave = saveSandbox.runSave();
const secondSave = saveSandbox.runSave();
releaseWrite();
assert.equal(await firstSave, true);
assert.equal(await secondSave, true);
assert.equal(writes, 8, 'two concurrent callers retain two ordered full-save passes');
shouldFail = true;
assert.equal(await saveSandbox.runSave(), false, 'disk failure stops the update');
shouldFail = false;
assert.equal(await saveSandbox.runSave(), true, 'save queue recovers after a failure');

const ui = normalize(read('js/modules/tutorial/content-and-data-tools.js'));
assert.ok(ui.includes("fileUpdateButton.addEventListener('click', () => window.OVOFileUpdate.run())"));
for (const parent of ['modernGroups.github', 'tutorialContentArea']) {
    assert.ok(ui.includes(`${parent}.appendChild(githubSection);\n        ${parent}.appendChild(selfHostedBackup);\n        ${parent}.appendChild(fileUpdateSection);`),
        'self-hosted backup must sit between repository backup and file update');
}
assert.ok(read('src/html/scripts.html').includes('js/modules/tutorial/file-update.js'));
assert.ok(read('css/modules/tutorial.css').includes('overflow-wrap: anywhere'));
console.log('File update tests passed: three deployment paths, atomic cache switching, integrity, weak network, cancellation, concurrency, save failure, backup reminder and existing notifications.');
