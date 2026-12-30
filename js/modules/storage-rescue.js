// 数据救援只从来源读取。副本拥有独立的数据库、浏览器设置和附属资料。
// 打开哪个副本仅保存在当前标签页；不改变其他窗口的保存目标。
(() => {
    'use strict';
    const ORIGINAL = '章鱼喷墨机DB_ee';
    const LEGACY = 'gemini-chat-app-db';
    const ACTIVE = 'ovo:rescue:active';
    const READY = 'ovo:rescue:ready:';
    const COPY = 'OVO-rescue-';
    const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
    const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    const allowed = ['characters', 'groups', 'worldBooks', 'myStickers', 'archives', 'globalSettings',
        'naiVibeAssets', 'naiVibeEncodings', 'naiVibeGroups', 'musicAssets', 'chatFileAssets', 'callAudio'];
    const auxiliary = new Map([
        ['EPhoneApiInspector', '调用记录'], ['OvoAvatarFrames', '头像框'], ['ovo-reading', '阅读书库'],
        ['OVONorthPolePost', '北极邮局'], ['ovo-veo-files', '视频文件']
    ]);
    const labels = {
        characters: '私聊与角色', groups: '群聊', archives: '聊天存档', worldBooks: '世界书',
        myStickers: '表情包', musicAssets: '本地音乐', chatFileAssets: '聊天附件', callAudio: '通话录音',
        globalSettings: '设置与其他资料', naiVibeAssets: '绘图素材', naiVibeEncodings: '绘图编码',
        naiVibeGroups: '绘图分组', pendingReplies: '未完成的回复', storage: '旧版整包'
    };
    const settingLabels = {
        phoneControlRecycleBin: '角色回收站', favorites: '收藏', moments: '动态', novelAiStudioWorks: '绘图作品',
        wallpaper: '壁纸', fontBuffer: '字体', keepAliveAudioLibrary: '保活音频', musicLibrary: '音乐资料'
    };
    const importName = name => 'import' + name[0].toUpperCase() + name.slice(1);
    const staging = new Map(allowed.map(key => [importName(key), key]));
    const supportedSetting = key => typeof key === 'string' && window.globalSettingKeysForBackup?.includes(key);
    const cancel = signal => {
        if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    };
    const pause = () => new Promise(resolve => setTimeout(resolve, 0));
    const handles = new WeakMap();
    let native, prefs, session, active = '', protection = '', busy = false, switching = false, setupError = '';
    try { native = window.indexedDB; } catch (_) {}
    try { prefs = window.localStorage; } catch (_) {}
    try {
        session = window.sessionStorage;
        active = session.getItem(ACTIVE) || '';
    } catch (_) {}
    if (window.OvoAppearance?.copyMode && !active) setupError = '无法确认副本身份，已停止打开。请重新载入网页。';
    const databaseName = active ? COPY + active : ORIGINAL;

    function registered(id) {
        if (!validId(id)) return null;
        try {
            const record = JSON.parse(prefs.getItem(READY + id));
            return record?.id === id && record.verified === true ? { ...record, active: id === active } : null;
        } catch (_) { return null; }
    }
    function copies() {
        try {
            return Object.keys(prefs).filter(key => key.startsWith(READY))
                .map(key => registered(key.slice(READY.length))).filter(Boolean).sort((a, b) => b.created - a.created);
        } catch (_) { return []; }
    }

    // 旧模块通过 getItem、下标及 Object.keys 使用本地设置。在副本内统一限定到对应前缀。
    function scopedStorage(storage, prefix) {
        const keys = () => Object.keys(storage).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
        const methods = Object.assign(Object.create(null), {
            key: i => keys()[i] ?? null,
            getItem: key => storage.getItem(prefix + key),
            setItem: (key, value) => storage.setItem(prefix + key, value),
            removeItem: key => storage.removeItem(prefix + key),
            clear: () => keys().forEach(key => methods.removeItem(key))
        });
        return new Proxy(Object.create(null), {
            get: (_, key) => typeof key !== 'string' ? undefined : key === 'length' ? keys().length :
                methods[key] || (methods.getItem(key) ?? undefined),
            set: (_, key, value) => { methods.setItem(key, value); return true; },
            deleteProperty: (_, key) => { methods.removeItem(key); return true; },
            ownKeys: keys,
            has: (_, key) => typeof key === 'string' && (key in methods || methods.getItem(key) !== null),
            getOwnPropertyDescriptor: (_, key) => typeof key === 'string' && methods.getItem(key) !== null
                ? { configurable: true, enumerable: true, writable: true, value: methods.getItem(key) } : undefined
        });
    }

    function isolateCopy() {
        if (!validId(active) || !registered(active) || !native || !prefs || !session) throw new Error();
        const prefix = databaseName + ':';
        const isolate = name => name === databaseName ? name : prefix + name;
        // Dexie 在入口脚本前已加载，原生数据库和 Dexie 的打开路径均需隔离。
        const factory = new Proxy(native, {
            get(target, key) {
                if (key === 'open') return (name, ...rest) => target.open(isolate(name), ...rest);
                if (key === 'deleteDatabase') return name => target.deleteDatabase(isolate(name));
                if (key === 'databases' && target.databases) return async () => (await target.databases())
                    .filter(db => db.name === databaseName || db.name?.startsWith(prefix))
                    .map(db => ({ ...db, name: db.name === databaseName ? db.name : db.name.slice(prefix.length) }));
                const value = target[key];
                return typeof value === 'function' ? value.bind(target) : value;
            }
        });
        for (const [key, value] of Object.entries({
            localStorage: scopedStorage(prefs, prefix), sessionStorage: scopedStorage(session, prefix), indexedDB: factory
        })) Object.defineProperty(window, key, { value, configurable: true });
        if (window.Dexie) Dexie.dependencies.indexedDB = factory;
    }
    if (active) {
        try { isolateCopy(); }
        catch (_) { setupError = '无法安全隔离这份副本，已停止打开。请切回原档或重新检查资料。'; }
    }

    function protect(reason) {
        if (protection) return;
        protection = reason;
        window.OvoRescueUI?.open(reason);
    }

    function switchTo(id) {
        if (busy || switching) throw new Error('请先等待检查或恢复完成。');
        if (!session) throw new Error('当前浏览器不允许保存标签页设置，无法切换。');
        if (id === null) session.removeItem(ACTIVE);
        else {
            if (!registered(id)) throw new Error('副本未经核验或已经不存在。');
            session.setItem(ACTIVE, id);
        }
        // 离开旧页面时会触发自动保存。禁止把该页的旧状态写回刚检查过的资料。
        switching = true;
        try { location.reload(); }
        catch (error) {
            switching = false;
            if (active) session.setItem(ACTIVE, active);
            else session.removeItem(ACTIVE);
            throw error;
        }
    }

    // 没有传入版本号。来源不存在时终止隐式建库，禁止自动升级或迁移。
    function openExisting(name, signal) {
        cancel(signal);
        if (!native) throw new Error('浏览器不允许读取本机数据库。');
        return new Promise((resolve, reject) => {
            const request = native.open(name);
            let missing = false, settled = false;
            const stop = () => finish(null, new DOMException('已取消', 'AbortError'));
            const timer = setTimeout(() => finish(null, new Error('数据库打开超时，请关闭其他正在更新的页面后重试。')), 12000);
            function finish(database, error) {
                if (settled) return database?.close();
                settled = true;
                clearTimeout(timer);
                signal?.removeEventListener('abort', stop);
                if (database) database.onversionchange = () => database.close();
                if (error) reject(error);
                else resolve(database);
            }
            signal?.addEventListener('abort', stop, { once: true });
            request.onupgradeneeded = () => { missing = true; request.transaction.abort(); };
            request.onerror = event => {
                event.preventDefault();
                finish(null, missing ? null : request.error);
            };
            request.onblocked = () => finish(null, new Error('数据库暂时被占用。'));
            request.onsuccess = () => finish(request.result);
        });
    }

    async function prepare() {
        try {
            if (setupError) throw new Error(setupError);
            if (active) {
                const database = await openExisting(databaseName);
                if (!database) throw new Error('找不到已选副本。请切回原档或重新检查。');
                try {
                    if (!database.objectStoreNames.contains('characters') || !database.objectStoreNames.contains('globalSettings')) {
                        throw new Error('副本结构不完整，请切回原档。');
                    }
                } finally { database.close(); }
            } else if (prefs?.getItem(LEGACY)) {
                // 首次从老版本进入时保留旧整包。只有原应用完全无资料时才主动打开救援。
                const database = await openExisting(ORIGINAL);
                try {
                    if (!database || !database.objectStoreNames.contains('characters')) {
                        throw new Error('检测到旧版整包。请先检查并恢复到副本，原记录会保留。');
                    }
                } finally { database?.close(); }
            }
            return true;
        } catch (error) {
            protect(error?.message || '无法确认正在打开哪份资料，已暂停写入。');
            return false;
        }
    }

    // 每次事务只读一小批，遇到大记录立即释放事务，让手机可以响应取消。
    async function* records(database, store, signal) {
        if (!database.objectStoreNames.contains(store)) return;
        let lastKey, more = true;
        while (more) {
            cancel(signal);
            const rows = [];
            await new Promise((resolve, reject) => {
                const tx = database.transaction(store, 'readonly');
                const request = tx.objectStore(store).openCursor(lastKey === undefined ? null : IDBKeyRange.lowerBound(lastKey, true));
                const abort = () => { try { tx.abort(); } catch (_) {} };
                signal?.addEventListener('abort', abort, {once:true});
                tx.onabort = tx.oncomplete = event => {
                    signal?.removeEventListener('abort', abort);
                    if (event.type === 'abort') reject(tx.error || new DOMException('读取已中止', 'AbortError'));
                    else resolve();
                };
                const limit = /characters|groups|archives|settings|storage|assets|contents|calls|media/i.test(store) ? 1 : 12;
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) { more = false; return; }
                    rows.push(cursor.value);
                    lastKey = cursor.primaryKey;
                    if (rows.length < limit) cursor.continue();
                };
            });
            for (const row of rows) { cancel(signal); yield row; }
        }
    }

    // 估算的是可读取的内容字节数，不能用来倒推压缩后的磁盘占用。
    const encoder = new TextEncoder();
    async function measure(root, signal) {
        const seen = new Set(), stack = [root];
        let bytes = 0, nextPause = 8 * 1024 * 1024, visited = 0;
        while (stack.length) {
            if (bytes >= nextPause || ++visited % 30000 === 0) {
                await pause();
                cancel(signal);
                nextPause = bytes + 8 * 1024 * 1024;
            }
            const value = stack.pop();
            if (typeof value === 'string') {
                for (let i = 0; i < value.length;) {
                    let end = Math.min(i + 262144, value.length);
                    if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
                    bytes += encoder.encode(value.slice(i, end)).length;
                    i = end;
                    if (bytes >= nextPause) { await pause(); cancel(signal); nextPause = bytes + 8 * 1024 * 1024; }
                }
                bytes += 2;
            } else if (!value || typeof value !== 'object') bytes += String(value).length;
            else if (!seen.has(value)) {
                seen.add(value);
                if (value instanceof Blob) bytes += value.size;
                else if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) bytes += value.byteLength;
                else if (value instanceof Date) bytes += 24;
                else if (Array.isArray(value)) {
                    bytes += value.length + 1;
                    for (const entry of value) stack.push(entry);
                } else if (value instanceof Map || value instanceof Set) {
                    for (const entry of value) stack.push(entry);
                } else {
                    bytes += 2;
                    for (const key of Object.keys(value)) { bytes += key.length + 4; stack.push(value[key]); }
                }
            }
        }
        return bytes;
    }

    function candidate(label, spec, warning = '') {
        const source = { id: uid(), label, warning, characters: 0, groups: 0, archives: 0, messages: 0, bytes: 0, names: [] };
        handles.set(source, { ...spec, rows: 0, tables: new Map() });
        return source;
    }
    function record(source, table, value, bytes) {
        const spec = handles.get(source);
        spec.rows++;
        spec.tables.set(table, (spec.tables.get(table) || 0) + 1);
        source.bytes += bytes;
        if (table === 'characters' || table === 'groups') {
            source[table]++;
            source.messages += Array.isArray(value.history) ? value.history.length : 0;
            const name = value.remarkName || value.realName || value.name;
            if (typeof name === 'string' && source.names.length < 5) source.names.push(name.slice(0, 60));
        }
        if (table === 'archives') source.archives++;
    }
    function goodRow(table, row) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
        if (table === 'globalSettings') return supportedSetting(row.key) && Object.hasOwn(row, 'value') && row.value !== undefined;
        if (table === 'callAudio') return row.chatId != null && row.recordId != null && row.line != null;
        if (typeof row.id !== 'string' && typeof row.id !== 'number') return false;
        if (table === 'groups' || table === 'characters') return row.history == null || Array.isArray(row.history);
        return true;
    }
    function* legacyRows(raw) {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!data || typeof data !== 'object') throw new Error('旧资料格式不完整');
        for (const table of allowed) {
            if (table === 'globalSettings') continue;
            if (Array.isArray(data[table])) for (const value of data[table]) {
                if (goodRow(table, value)) yield { table, value };
            }
        }
        for (const key of Object.keys(data)) if (supportedSetting(key)) {
            yield { table: 'globalSettings', value: { key, value: data[key] } };
        }
    }
    async function describe(source, rows, signal) {
        for await (const { table, value } of rows) {
            cancel(signal);
            if (!allowed.includes(table) || !goodRow(table, value)) throw new Error('救援资料中有无法识别的记录。');
            record(source, table, value, await measure(value, signal));
        }
        if (!handles.get(source).rows) throw new Error('没有可恢复的记录。');
        return source;
    }
    const dbTitle = name => name === ORIGINAL ? '原档' : name === databaseName ? '正在使用的副本' :
        name.startsWith(COPY) ? '恢复副本 ' + name.slice(COPY.length, COPY.length + 6) : name;
    function classify(name, store, value) {
        const extra = auxiliary.get(name) || (name.startsWith(COPY) && auxiliary.get(name.split(':')[1]));
        if (extra) return extra;
        if (store.startsWith('import')) return '未完成的导入';
        if (store.startsWith('mcp')) return '工具连接与活动';
        if (store === 'globalSettings') {
            if (Object.hasOwn(settingLabels, value?.key)) return settingLabels[value.key];
            if (/^forum/.test(value?.key)) return '论坛';
        }
        return Object.hasOwn(labels, store) ? labels[store] : '其他本机资料';
    }
    function addSize(report, label, bytes, count = 1) {
        let item = report.categories.find(row => row.label === label);
        if (!item) { item = {label, bytes: 0, count: 0}; report.categories.push(item); }
        item.bytes += bytes;
        item.count += count;
    }
    function appendReady(report, source) {
        const spec = handles.get(source);
        if (spec.rows) {
            if (spec.skipped) source.warning += ' 已跳过 ' + spec.skipped + ' 条不兼容记录。';
            report.sources.push(source);
        }
    }

    // 独立恢复一个角色时只带上它引用的附件，找不到的文件不能用同名文件代替。
    function linkFiles(source, chat, store) {
        const spec = handles.get(source);
        spec.fileStore = store;
        spec.references ??= new Set();
        for (const id of window.OvoChatFiles?.references([chat]) || []) spec.references.add(id);
    }
    function includeLinkedFiles(source, assets) {
        const spec = handles.get(source);
        if (!spec.references?.size) return;
        spec.files = new Set();
        for (const id of spec.references) {
            const bytes = assets.get(spec.fileStore)?.get(id);
            if (bytes === undefined) continue;
            spec.files.add(id);
            record(source, 'chatFileAssets', null, bytes);
        }
        const missing = spec.references.size - spec.files.size;
        if (missing) source.warning += ' 另有 ' + missing + ' 个引用的附件未找到。';
    }
    function checkVisibleChats(stored) {
        if (protection || !window.db) return;
        const loaded = new Map(['characters','groups'].flatMap(key =>
            (db[key] || []).map(row => [key + ':' + row.id, row.history?.length || 0])));
        const missing = [...stored].filter(([id, count]) => !loaded.has(id) || (count && !loaded.get(id)));
        if (missing.length) protect('本机有 ' + missing.length + ' 个会话或其消息未载入页面。为防覆盖，已暂停保存。');
    }

    // 手动重试前先单独核对聊天，避免在尚未点击「开始检查」时写回空记录。
    async function allowRetry() {
        if (busy || protection || switching) return false;
        let database;
        try {
            database = await openExisting(databaseName);
            const stored = new Map();
            for (const store of ['characters','groups']) {
                if (!database?.objectStoreNames.contains(store)) throw new Error();
                for await (const row of records(database, store)) {
                    if (!goodRow(store, row)) throw new Error();
                    stored.set(store + ':' + row.id, row.history?.length || 0);
                }
            }
            checkVisibleChats(stored);
        } catch (_) { protect('重试前未能读全已保存的聊天，已暂停保存。请先检查资料。'); }
        finally { database?.close(); }
        return !protection && !switching;
    }

    async function scanDatabase(database, report, {signal, onProgress}) {
        const name = database.name;
        const title = dbTitle(name);
        const stores = Array.from(database.objectStoreNames);
        const known = name === ORIGINAL || name.startsWith('章鱼喷墨机') || name.startsWith(COPY) ||
            stores.includes('characters') || stores.includes('groups') || stores.includes('importCharacters');
        const partial = name.startsWith(COPY) && !registered(name.slice(COPY.length));
        const main = candidate(title + ' · 已保存资料', { kind: 'db', name },
            partial ? '未找到完整核验记录，可能是中断后留下的资料。请核对内容，只能另建副本。' : '');
        const staged = candidate(title + ' · 导入暂存', { kind: 'staging', name }, '导入可能没有完成，请核对消息数量。');
        const recycle = candidate(title + ' · 角色回收站', { kind: 'recycle', name }, '单独找回被移入回收站的角色。');
        const extras = [];
        const existingIds = new Map();
        const assets = new Map();
        for (const store of stores) {
            cancel(signal);
            const table = staging.get(store) || store;
            const source = staging.has(store) ? staged : main;
            const isCurrent = name === databaseName;
            const before = { ...source, names: source.names.slice() };
            const spec = handles.get(source);
            const rowsBefore = spec.rows;
            onProgress?.('正在检查' + title + ' · ' + (labels[table] || '其他资料'));
            try {
                for await (const value of records(database, store, signal)) {
                    const bytes = await measure(value, signal);
                    const label = classify(name, store, value);
                    addSize(report, known ? title + ' · ' + label : auxiliary.has(name) ? label : title + ' · ' + label, bytes);
                    if (store === 'storage' && ['章鱼喷墨机', LEGACY].includes(value?.key)) {
                        try {
                            const old = candidate(title + ' · 旧版整包', { kind:'legacy', name, key:value.key });
                            extras.push(await describe(old, legacyRows(value.value), signal));
                        } catch (_) { cancel(signal); report.warnings.push(title + '的旧版整包无法完整解析。'); }
                    }
                    if (!known || !allowed.includes(table)) continue;
                    if (!goodRow(table, value)) {
                        spec.skipped = (spec.skipped || 0) + 1;
                        if (['characters','groups'].includes(store) && isCurrent) protect('发现格式异常的会话，已暂停保存。');
                        continue;
                    }
                    record(source, table, value, bytes);
                    if (table === 'chatFileAssets') {
                        if (!assets.has(store)) assets.set(store, new Map());
                        assets.get(store).set(value.id, bytes);
                    }
                    if (store === 'characters' || store === 'groups') existingIds.set(store + ':' + value.id, value.history?.length || 0);
                    if (store === 'globalSettings' && value.key === 'phoneControlRecycleBin' && Array.isArray(value.value)) {
                        for (const chat of value.value) if (goodRow('characters', chat)) {
                            record(recycle, 'characters', chat, await measure(chat, signal));
                            linkFiles(recycle, chat, 'chatFileAssets');
                        }
                    }
                    if (table === 'archives' && goodRow('characters', value.snapshot)) {
                        const snap = value.snapshot;
                        const chatName = snap.remarkName || snap.realName || snap.name || '未命名角色';
                        const archive = candidate(title + ' · 存档「' + (value.name || chatName) + '」',
                            { kind:'snapshot', name, store, archiveId:value.id }, '将这次存档作为单独的角色恢复。');
                        record(archive, 'characters', snap, await measure(snap, signal));
                        linkFiles(archive, snap, staging.has(store) ? 'importChatFileAssets' : 'chatFileAssets');
                        extras.push(archive);
                    }
                }
            } catch (error) {
                cancel(signal);
                report.warnings.push(title + '的' + (labels[table] || store) + '未能读完，统计可能不全。');
                if (isCurrent && allowed.includes(store)) protect('部分本机记录无法读取，已暂停保存。');
                // 一个表损坏不应挡住其他表。整张失败的表都不计入可恢复条数。
                if (allowed.includes(table)) {
                    Object.assign(source, before);
                    spec.rows = rowsBefore;
                    spec.tables.delete(table);
                    spec.excluded ??= new Set();
                    spec.excluded.add(table);
                    source.warning += ' 未包含读取失败的' + labels[table] + '。';
                }
            }
        }
        if (name === databaseName) checkVisibleChats(existingIds);
        for (const source of [main, staged, recycle, ...extras]) {
            includeLinkedFiles(source, assets);
            appendReady(report, source);
        }
    }
    async function scanFiles(report, {signal, onProgress}) {
        try {
            onProgress?.('正在统计离线文件…');
            if (window.caches) for (const name of await caches.keys()) {
                cancel(signal);
                const cache = await caches.open(name);
                for (const request of await cache.keys()) {
                    cancel(signal);
                    const response = await cache.match(request);
                    if (!response || response.type === 'opaque') {
                        if (!report.warnings.includes('部分离线文件大小不可见。')) report.warnings.push('部分离线文件大小不可见。');
                        continue;
                    }
                    const bytes = (await response.blob()).size;
                    addSize(report, name.startsWith('ovo-app-') ? '小手机离线网页' : '其他缓存文件', bytes);
                }
            }
        } catch (_) { cancel(signal); report.warnings.push('无法完整统计离线缓存。'); }
        try {
            if (navigator.storage?.getDirectory) {
                const visit = async dir => {
                    for await (const file of dir.values()) {
                        cancel(signal);
                        if (file.kind === 'directory') await visit(file);
                        else addSize(report, '网站本地文件', (await file.getFile()).size);
                    }
                };
                await visit(await navigator.storage.getDirectory());
            }
        } catch (_) { cancel(signal); report.warnings.push('浏览器未提供网站文件明细。'); }
    }

    async function scan({signal, onProgress} = {}) {
        cancel(signal);
        const report = {usage: null, quota: null, categories: [], details: [], warnings: [], sources: [], copies: copies()};
        try {
            const estimate = await navigator.storage.estimate();
            report.usage = estimate.usage;
            report.quota = estimate.quota;
            const kinds = { indexedDB:'数据库', caches:'离线缓存', serviceWorkerRegistrations:'离线程序', fileSystem:'本地文件',
                other:'其他', sharedStorage:'共享资料' };
            for (const [key, bytes] of Object.entries(estimate.usageDetails || {})) {
                if (Number.isFinite(bytes)) report.details.push({label: kinds[key] || key, bytes});
            }
            const remaining = report.usage - report.details.reduce((sum, entry) => sum + entry.bytes, 0);
            if (report.details.length && remaining > 1) report.details.push({label:'浏览器未分类', bytes:remaining});
        } catch (_) { report.warnings.push('浏览器未提供网站总用量。'); }
        if (!report.details.length) report.warnings.push('浏览器未给出分类用量，以下为可读取内容的估算。');
        let names;
        try { names = (await native.databases()).map(item => item.name).filter(Boolean); }
        catch (_) {
            names = [ORIGINAL, ...auxiliary.keys(), ...copies().map(copy => COPY + copy.id)];
            report.warnings.push('浏览器不能列出全部数据库，只检查已知位置，可能遗漏其他旧库。');
        }
        for (const name of new Set([databaseName, ...names])) {
            cancel(signal);
            let database;
            try {
                database = await openExisting(name, signal);
                if (database) await scanDatabase(database, report, {signal,onProgress});
                else if (name === databaseName && !protection) protect('找不到当前资料库，已暂停保存。');
            } catch (_) {
                cancel(signal);
                report.warnings.push(dbTitle(name) + '无法打开，未计入结果。');
                if (name === databaseName) protect('当前资料库无法读取，已暂停保存。');
            } finally { database?.close(); }
        }
        if (!prefs) report.warnings.push('浏览器设置不可读取。');
        else try {
            for (const key of Object.keys(prefs)) {
                cancel(signal);
                const raw = prefs.getItem(key);
                if (raw == null) continue;
                addSize(report, key === LEGACY ? '旧版浏览器整包' : '浏览器本地设置', await measure(raw, signal));
                if (key === LEGACY) {
                    const old = candidate('旧版浏览器整包', {kind:'local'});
                    report.sources.push(await describe(old, legacyRows(raw), signal));
                }
            }
        } catch (_) { cancel(signal); report.warnings.push('部分旧版资料无法解析，已保留原内容。'); }
        await scanFiles(report, {signal,onProgress});
        report.categories.sort((a,b) => b.bytes - a.bytes);
        return report;
    }

    async function inspectFile(file, options) {
        const source = candidate('救援文件 · ' + file.name, {kind:'file', file}, '只打开自己保存、来源可信的文件。');
        return describe(source, window.readRescueBackup(file, options), options.signal);
    }

    async function* readSource(spec, options) {
        const {signal} = options;
        if (spec.kind === 'file') {
            yield* window.readRescueBackup(spec.file, options);
            return;
        }
        if (spec.kind === 'local') {
            yield* legacyRows(prefs.getItem(LEGACY));
            return;
        }
        const database = await openExisting(spec.name, signal);
        if (!database) throw new Error('原资料已不可用，请重新检查。');
        try {
            if (spec.kind === 'legacy') {
                for await (const item of records(database, 'storage', signal)) {
                    if (item?.key === spec.key) yield* legacyRows(item.value);
                }
            } else if (spec.kind === 'snapshot') {
                for await (const item of records(database, spec.store, signal)) {
                    if (item.id === spec.archiveId) yield {table:'characters', value:item.snapshot};
                }
            } else if (spec.kind === 'recycle') {
                for await (const item of records(database, 'globalSettings', signal)) {
                    if (item.key === 'phoneControlRecycleBin') for (const chat of item.value) {
                        if (goodRow('characters', chat)) yield {table:'characters', value:chat};
                    }
                }
            } else {
                for (const table of allowed) {
                    if (spec.excluded?.has(table)) continue;
                    const store = spec.kind === 'staging' ? importName(table) : table;
                    for await (const value of records(database, store, signal)) {
                        if (goodRow(table, value)) yield {table, value};
                    }
                }
            }
            if (spec.files?.size) {
                for await (const value of records(database, spec.fileStore, signal)) {
                    if (spec.files.has(value.id)) yield {table:'chatFileAssets', value};
                }
            }
        } finally { database.close(); }
    }

    async function* verifiedRows(source, options) {
        const spec = handles.get(source);
        if (!spec || !spec.rows) throw new Error('请先重新检查这份资料。');
        const counts = new Map(spec.tables);
        let messages = 0, bytes = 0;
        for await (const row of readSource(spec, options)) {
            cancel(options.signal);
            const {table, value} = row;
            if (!counts.get(table) || !goodRow(table, value)) throw new Error('来源发生变化，请重新检查。');
            counts.set(table, counts.get(table) - 1);
            if (table === 'characters' || table === 'groups') messages += value.history?.length || 0;
            bytes += await measure(value, options.signal);
            yield row;
        }
        if ([...counts.values()].some(n => n !== 0) || messages !== source.messages || bytes !== source.bytes) {
            throw new Error('检查后原资料有变化，已停止。请重新检查。');
        }
    }

    // 逐项比较回读结果。附件按块比较，避免将多份大文件复制到内存。
    async function matches(left, right, signal) {
        const stack = [[left, right]], seen = new WeakMap();
        let visited = 0;
        while (stack.length) {
            if (++visited % 16000 === 0) { await pause(); cancel(signal); }
            const [a,b] = stack.pop();
            if (Object.is(a,b)) continue;
            if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
                Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
            if (seen.has(a)) {
                if (seen.get(a) !== b) return false;
                continue;
            }
            seen.set(a,b);
            if (a instanceof Blob) {
                if (a.size !== b.size || a.type !== b.type || a.name !== b.name || a.lastModified !== b.lastModified) return false;
                for (let at = 0; at < a.size; at += 524288) {
                    cancel(signal);
                    const [x,y] = await Promise.all([a,b].map(v => v.slice(at,at + 524288).arrayBuffer()));
                    const data = new Uint8Array(y);
                    if (!new Uint8Array(x).every((byte,i) => byte === data[i])) return false;
                }
            } else if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer) {
                const view = x => new Uint8Array(x.buffer || x, x.byteOffset || 0, x.byteLength);
                const data = view(b);
                if (a.byteLength !== b.byteLength || !view(a).every((byte,i) => byte === data[i])) return false;
            } else if (a instanceof Date) {
                if (+a !== +b) return false;
            } else if (a instanceof Set || a instanceof Map) stack.push([[...a],[...b]]);
            else {
                const keys = Object.keys(a);
                if (keys.length !== Object.keys(b).length) return false;
                for (const key of keys) {
                    if (!Object.hasOwn(b,key)) return false;
                    stack.push([a[key],b[key]]);
                }
            }
        }
        return true;
    }

    async function restore(source, options) {
        const {signal, onProgress} = options;
        cancel(signal);
        const spec = handles.get(source);
        if (!spec || !spec.rows) throw new Error('请重新检查后选择有效的来源。');
        if (!native || !prefs || !session || !window.Dexie) throw new Error('浏览器不支持独立副本，请先导出救援文件。');
        onProgress?.('正在检查可用空间…');
        cancel(signal);
        let estimate;
        try { estimate = await navigator.storage.estimate(); } catch (_) {}
        if (estimate && estimate.quota - estimate.usage < source.bytes * 1.15 + 65536) {
            throw new Error('可用空间不足以保留原档并创建新副本。请先导出救援文件。');
        }
        const id = uid(), name = COPY + id;
        if (registered(id)) throw new Error('副本名称冲突，请重试。');
        // 即便名称碰撞也拒绝升级已有库。在确认新建完成前不能写入或清理任何库。
        let created = false, committed = false;
        const factory = new Proxy(native, {
            get(target, key) {
                if (key === 'open') return (dbName, version) => {
                    if (dbName !== name) throw new Error('副本名称无效。');
                    const request = target.open(name,version);
                    request.addEventListener('upgradeneeded', event => {
                        if (event.oldVersion !== 0) request.transaction.abort();
                        else request.transaction.addEventListener('complete', () => { created = true; });
                    });
                    return request;
                };
                if (key === 'deleteDatabase') return () => { throw new Error('救援不允许删除已有资料。'); };
                const v = target[key];
                return typeof v === 'function' ? v.bind(target) : v;
            }
        });
        const target = new Dexie(name, {indexedDB:factory, IDBKeyRange, autoOpen:false});
        configureOvoDatabase(target);
        try {
            cancel(signal);
            await target.open();
            if (!created) throw new Error('目标不是全新副本，已停止恢复。');
            let done = 0;
            for await (const {table,value} of verifiedRows(source, options)) {
                cancel(signal);
                if (done % 12 === 0) onProgress?.('正在写入并核对新副本 · ' + done + ' / ' + spec.rows + ' 条记录');
                cancel(signal);
                const dest = target.table(table);
                const key = await dest.add(value);
                const saved = await dest.get(key);
                if (!await matches(value,saved,signal)) throw new Error('新副本读回内容与原记录不一致，已停止。');
                done++;
            }
            for (const [table,count] of spec.tables) {
                if (await target.table(table).count() !== count) throw new Error('新副本条数不一致，已停止。');
            }
            cancel(signal);
            const {label,characters,groups,messages,archives} = source;
            const info = {id, label, created:Date.now(), characters, groups, messages, archives, verified:true};
            prefs.setItem(READY + id, JSON.stringify(info));
            committed = true;
            return info;
        } catch (error) {
            if (/QuotaExceeded/.test(error?.name)) throw new Error('空间不足，恢复已停止。请先导出救援文件。');
            if (/Constraint/.test(error?.name)) throw new Error('这份来源内部有重复编号，已停止恢复，原档未改动。');
            throw error;
        } finally {
            target.close();
            // 只清理由本次操作创建且尚未交付的临时库，绝不操作来源。
            if (created && !committed) await new Promise(resolve => {
                const request = native.deleteDatabase(name);
                request.onsuccess = request.onerror = request.onblocked = resolve;
            });
        }
    }

    async function exclusive(task) {
        if (busy) throw new Error('请等待当前救援操作完成。');
        busy = true;
        try { return await task(); }
        finally { busy = false; }
    }
    window.OvoRescue = Object.freeze({
        databaseName, isCopy: !!active, get locked() { return !!protection || switching; }, get busy() { return busy; },
        prepare, protect, switchTo, copies, allowRetry,
        scan: options => exclusive(() => scan(options)),
        restore: (source, options = {}) => exclusive(() => restore(source, options)),
        inspectFile: (file, options = {}) => exclusive(() => inspectFile(file, options)),
        exportSource: (source, options = {}) => exclusive(() =>
            window.exportRescueBackup(verifiedRows(source, options), {...options, label:source.label}))
    });
})();
