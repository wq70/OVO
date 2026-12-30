(() => {
    const root = document.documentElement;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    // 此脚本早于数据层执行。副本不能读取原档主题后再把它写回。
    let copyMode = false;
    try { copyMode = !!sessionStorage.getItem('ovo:rescue:active'); } catch (_) {}
    const cacheKey = 'ovo:first-paint-appearance';
    let revision = 0;
    let active = false;

    function minutes(time, fallback) {
        const match = /^(\d{1,2}):(\d{1,2})(?::\d{2})?$/.exec(time || '');
        if (!match) return fallback;
        const hour = Number(match[1]);
        const minute = Number(match[2]);
        return hour < 24 && minute < 60 ? hour * 60 + minute : fallback;
    }

    function resolve(settings, now = new Date()) {
        if (!settings?.enabled) return false;
        if (!settings.auto) return true;
        const current = now.getHours() * 60 + now.getMinutes();
        const start = minutes(settings.startTime, 22 * 60);
        const end = minutes(settings.endTime, 7 * 60);
        return start > end ? current >= start || current < end : current >= start && current < end;
    }

    function mountBody() {
        document.body?.classList.toggle('night-mode-active', active);
    }

    function apply(settings) {
        revision++;
        const night = resolve(settings);
        const changed = root.dataset.ovoTheme !== (night ? 'dark' : 'light');
        active = night;
        root.dataset.ovoTheme = night ? 'dark' : 'light';
        // base.css reads the same theme-color values for the document canvas.
        if (themeColor) themeColor.content = night ? '#101417' : '#ffffff';
        mountBody();
        if (changed && document.body) document.dispatchEvent(new Event('ovo:appearance-change'));
        return night;
    }

    // IndexedDB remains authoritative. Keep only what the first paint needs in synchronous storage.
    function remember(settings) {
        try {
            const value = JSON.stringify({
                enabled: Boolean(settings?.enabled),
                auto: Boolean(settings?.auto),
                startTime: settings?.startTime,
                endTime: settings?.endTime,
            });
            if (localStorage.getItem(cacheKey) !== value) localStorage.setItem(cacheKey, value);
        } catch (_) { /* The app can still load the preference from IndexedDB. */ }
    }

    async function readLegacyPreference(expectedRevision) {
        if (copyMode) return;
        const databaseName = '章鱼喷墨机DB_ee';
        const idb = window.indexedDB;
        if (!idb?.databases) return;
        try {
            const databases = await idb.databases();
            if (revision !== expectedRevision || !databases.some(entry => entry.name === databaseName)) return;
            const request = idb.open(databaseName);
            request.onupgradeneeded = () => request.transaction.abort();
            request.onsuccess = () => {
                const database = request.result;
                database.onversionchange = () => database.close();
                if (!database.objectStoreNames.contains('globalSettings')) {
                    database.close();
                    return;
                }
                const txn = database.transaction('globalSettings', 'readonly');
                const read = txn.objectStore('globalSettings').get('nightModeSettings');
                read.onsuccess = () => {
                    if (revision !== expectedRevision) return;
                    const settings = read.result?.value;
                    remember(settings);
                    apply(settings);
                };
                txn.oncomplete = txn.onabort = () => database.close();
            };
        } catch (_) { /* Startup will reconcile with the regular database load. */ }
    }

    let cached = null;
    try { if (!copyMode) cached = JSON.parse(localStorage.getItem(cacheKey)); } catch (_) {}
    apply(cached);
    if (!cached) void readLegacyPreference(revision);
    window.OvoAppearance = { apply, mountBody, remember, copyMode };
})();
