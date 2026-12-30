(() => {
    const shelf = 'read-together-app';
    const reader = 'reading-reader-screen';
    const moduleUrl = new URL('app.mjs', document.currentScript.src).href;
    const localScriptUrl = new URL('local-app.js', document.currentScript.src).href;
    const previewOrigin = 'http://127.0.0.1:54364';
    const get = id => document.getElementById(id);
    let app;

    function showState(title, message, action) {
        get('reading-shelf-empty').hidden = false;
        get('reading-empty-title').textContent = title;
        get('reading-shelf-status').textContent = message;
        get('reading-empty-actions').replaceChildren(action);
    }

    function previewUrl(query = '') {
        const url = new URL(previewOrigin);
        url.searchParams.set('reading', query.trim().slice(0, 140));
        return url.href;
    }

    function loadApp() {
        if (location.protocol !== 'file:') return import(moduleUrl);
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = localScriptUrl;
            script.onload = () => {
                script.remove();
                const module = window.OVOReadingLocal;
                window.OVOReadingLocal = undefined;
                if (module) resolve(module);
                else reject(new Error('本地阅读工具没有启动。'));
            };
            script.onerror = () => {
                script.remove();
                reject(new Error('找不到本地阅读工具。'));
            };
            document.head.append(script);
        });
    }

    get('reading-search-form').addEventListener('submit', event => {
        event.preventDefault();
        const field = get('reading-filter');
        const query = field.value.trim();
        if (location.protocol === 'file:') {
            location.assign(previewUrl(query));
            return;
        }
        const trigger = document.activeElement === field ? field : get('reading-online');
        app?.then(module => {
            if (get(shelf).classList.contains('active')) module.onlineDialog(query, trigger);
        }).catch(() => {});
    });

    window.OVOReading = {
        load() {
            return app ||= loadApp().catch(error => { app = null; throw error; });
        },
        onScreen(screen) {
            if (!app && screen !== shelf && screen !== reader) return;
            const opening = !app;
            app ||= loadApp().catch(error => {
                app = null;
                throw error;
            });
            app.then(module => module.onScreen(screen)).catch(error => {
                console.error('一起读页面加载失败', error);
                if (screen !== shelf || !get(shelf).classList.contains('active')) return;
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'reading-pill';
                retry.textContent = '刷新页面';
                retry.addEventListener('click', () => location.reload());
                showState('书架暂时没能打开', '页面的阅读工具加载失败，刷新后可以重新打开书架。', retry);
            });
            if (opening && screen === shelf) {
                get('reading-empty-title').textContent = '正在打开书架';
                get('reading-shelf-status').textContent = '正在加载阅读工具…';
                get('reading-empty-actions').replaceChildren();
            }
        },

        openOnlinePreview(query) {
            location.assign(previewUrl(query));
        },

        openLocalPreview() {
            if (location.origin !== previewOrigin) return;
            const query = new URLSearchParams(location.search).get('reading');
            if (query === null) return;
            get('reading-filter').value = query.slice(0, 140);
            switchScreen(shelf);
            if (query.trim()) app?.then(() => {
                if (get(shelf).classList.contains('active')) get('reading-search-form').requestSubmit();
            }).catch(() => {});
        }
    };
})();
