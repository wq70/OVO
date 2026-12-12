// Service Worker - 应用壳离线恢复与系统推送通知
try {
    // A new import URL also reaches users whose older page still uses the default HTTP cache policy.
    importScripts('./sw-assets.js?ovo-manifest=20261213-1');
} catch (error) {
    console.warn('Service worker asset manifest unavailable:', error);
}

const OVO_SW_MANIFEST = self.__OVO_SW_MANIFEST || { version: 'fallback', assets: ['index.html', 'manifest.json'] };
// CacheStorage is shared by all sites on an origin, including /OVO/, /xinOVO/ and /TUT/.
const OVO_SCOPE = self.registration.scope;
try {
    importScripts('./js/generated/notification-policy.js?v=' + OVO_SW_MANIFEST.version);
} catch (error) {
    console.warn('Notification appearance unavailable:', error);
}
const OVO_CACHE_PREFIX = `ovo-app-shell-${encodeURIComponent(OVO_SCOPE)}-`;
const OVO_CACHE_NAME = `${OVO_CACHE_PREFIX}${OVO_SW_MANIFEST.version}`;
const OVO_STATE_CACHE = `ovo-app-state-${encodeURIComponent(OVO_SCOPE)}`;
const OVO_ACTIVE_KEY = new URL('__ovo_active_shell__', OVO_SCOPE).href;
const ovoPulls = new Map();
let ovoRefresh;

async function readShell() {
    const response = await (await caches.open(OVO_STATE_CACHE)).match(OVO_ACTIVE_KEY);
    return response ? response.json() : { name: OVO_CACHE_NAME, manifest: OVO_SW_MANIFEST };
}

async function writeShell(shell) {
    await (await caches.open(OVO_STATE_CACHE)).put(OVO_ACTIVE_KEY, new Response(JSON.stringify(shell)));
}

function validateManifest(manifest) {
    if (!manifest || !/^[a-f0-9]{16}$/.test(manifest.version) || !Array.isArray(manifest.assets)
        || !manifest.assets.includes('index.html') || !manifest.integrity
        || new Set(manifest.assets).size !== manifest.assets.length) {
        throw new Error('更新文件清单不完整，请等待网站发布完成后重试');
    }
    for (const asset of manifest.assets) {
        const url = new URL(asset, OVO_SCOPE);
        if (typeof asset !== 'string' || url.origin !== self.location.origin
            || !url.href.startsWith(OVO_SCOPE) || url.search || url.hash
            || !/^[a-f0-9]{64}$/.test(manifest.integrity[asset] || '')) {
            throw new Error('更新文件清单无效');
        }
    }
    return manifest;
}

async function verifyResponse(response, asset, manifest) {
    if (!response || !response.ok) throw new Error(`下载失败：${asset}`);
    const expected = manifest.integrity && manifest.integrity[asset];
    if (expected) {
        const copy = response.clone();
        const content = /\.(?:wasm|bcmap|pfb|ttf|icc)$/i.test(asset)
            ? await copy.arrayBuffer()
            : new TextEncoder().encode((await copy.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
        const digest = await crypto.subtle.digest('SHA-256', content);
        const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        if (actual !== expected) throw new Error(`文件尚未同步完成：${asset}，请稍后重试`);
    }
    return response;
}

async function fetchFresh(asset, nonce, signal) {
    const url = new URL(asset, OVO_SCOPE);
    url.searchParams.set('ovo-update', nonce);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal) {
        if (signal.aborted) cancel();
        signal.addEventListener('abort', cancel, { once: true });
    }
    const timer = setTimeout(cancel, 30000);
    try {
        // A fetch inside the worker bypasses its own cache-first fetch handler.
        const response = await fetch(url.href, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        if (!response.ok) throw new Error(`下载失败：${asset}`);
        // Keep the timeout/cancellation attached until the entire body has arrived.
        return new Response(await response.arrayBuffer(), {
            status: response.status, statusText: response.statusText, headers: response.headers
        });
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', cancel);
    }
}

async function loadFreshManifest(nonce, signal) {
    const response = await fetchFresh('sw-assets.js', nonce, signal);
    const match = (await response.text()).match(/^\s*self\.__OVO_SW_MANIFEST\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
    return validateManifest(match && JSON.parse(match[1]));
}

async function downloadShell(manifest, name, nonce, { signal, progress = () => {}, previous } = {}) {
    const cache = await caches.open(name);
    const previousCache = previous ? await caches.open(previous.name) : null;
    // Preserve lazy loading for the large tokenizer dictionaries.
    const assets = manifest.assets.filter(asset => !asset.startsWith('js/vendor/tokenizer/'));
    let next = 0;
    let completed = 0;
    let failure;
    progress({ completed, total: assets.length });
    await Promise.all(Array.from({ length: Math.min(4, assets.length) }, async () => {
        while (!failure && next < assets.length) {
            const asset = assets[next++];
            try {
                if (signal && signal.aborted) throw new Error('已取消拉取');
                const key = new URL(asset, OVO_SCOPE).href;
                const unchanged = previous?.manifest.integrity?.[asset] === manifest.integrity[asset];
                const cached = unchanged && previousCache ? await previousCache.match(key) : null;
                const response = cached || await verifyResponse(await fetchFresh(asset, nonce, signal), asset, manifest);
                if (signal && signal.aborted) throw new Error('已取消拉取');
                await cache.put(key, response);
                progress({ completed: ++completed, total: assets.length });
            } catch (error) {
                failure = error;
            }
        }
    }));
    if (failure) throw failure;
}

self.addEventListener('install', (event) => {
    console.log('Service worker installing...');
    event.waitUntil((async () => {
        validateManifest(OVO_SW_MANIFEST);
        const current = await readShell();
        const cached = await (await caches.open(current.name)).match(new URL('index.html', OVO_SCOPE).href);
        if (current.manifest.version !== OVO_SW_MANIFEST.version || !cached) {
            try {
                await downloadShell(OVO_SW_MANIFEST, OVO_CACHE_NAME, Date.now().toString(), { previous: current });
            } catch (error) {
                await caches.delete(OVO_CACHE_NAME);
                const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
                for (const client of windows) {
                    if (client.url.startsWith(OVO_SCOPE)) client.postMessage({ type: 'OVO_UPDATE_INSTALL_FAILED', message: error.message });
                }
                throw error;
            }
        }
        // The browser keeps this release waiting while the current page is open.
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const previous = await readShell();
        // The browser can stop a waiting worker and restart it for activation.
        const reusePrevious = previous.manifest.version === OVO_SW_MANIFEST.version
            && await (await caches.open(previous.name)).match(new URL('index.html', OVO_SCOPE).href);
        const shell = reusePrevious ? previous
            : { name: OVO_CACHE_NAME, manifest: OVO_SW_MANIFEST };
        await writeShell(shell);
        await clients.claim();
        // Retain the previous complete release and leave other sites' caches alone.
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith(OVO_CACHE_PREFIX)
            && name !== shell.name && name !== previous.name && !name.includes('-pull-')).map(name => caches.delete(name)));
    })());
});

function refreshOnReload() {
    if (ovoRefresh) return ovoRefresh;
    ovoRefresh = (async () => {
        const previous = await readShell();
        if (ovoPulls.size || self.registration.installing || self.registration.waiting) return previous;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const nonce = crypto.randomUUID();
        const name = OVO_CACHE_PREFIX + "pull-refresh-" + nonce;
        let committed = false;
        try {
            const manifest = await loadFreshManifest(nonce, controller.signal);
            if (manifest.version === previous.manifest.version) return previous;
            await downloadShell(manifest, name, nonce, { signal: controller.signal, previous });
            const current = await readShell();
            if (controller.signal.aborted || current.name !== previous.name || ovoPulls.size
                || self.registration.installing || self.registration.waiting) return current;
            const shell = { name, manifest };
            await writeShell(shell);
            committed = true;
            await caches.delete(previous.name).catch(() => {});
            return shell;
        } catch (_) {
            return readShell();
        } finally {
            clearTimeout(timer);
            if (!committed) await caches.delete(name).catch(() => {});
        }
    })().finally(() => { ovoRefresh = null; });
    return ovoRefresh;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // Only handle app files; API requests, uploads and remote resources keep their existing behavior.
    const relative = url.href.startsWith(OVO_SCOPE) ? url.pathname.slice(new URL(OVO_SCOPE).pathname.length) : '';
    if (request.mode !== 'navigate' && !/\.(?:js|mjs|css)$/.test(relative) && relative !== 'manifest.json'
        && !(relative.startsWith('js/vendor/reading/') && /\.(?:wasm|bcmap|pfb|ttf|icc|metadata|html)$/.test(relative))) return;
    event.respondWith((async () => {
        const reload = request.mode === 'navigate' && (relative === '' || relative === 'index.html')
            && url.href.startsWith(OVO_SCOPE) && (request.cache === 'reload' || request.cache === 'no-cache');
        const shell = reload ? await refreshOnReload() : await readShell();
        const cache = await caches.open(shell.name);
        const standalonePage = relative === 'wallpaper-recovery.html'
            || relative === 'js/vendor/reading/office/engine.html';
        const asset = request.mode === 'navigate' && !standalonePage ? 'index.html' : relative;
        if (!shell.manifest.assets.includes(asset)) return fetch(request);
        const key = new URL(asset, OVO_SCOPE).href;
        const cached = await cache.match(key);
        if (cached && (request.mode !== 'navigate' || reload)) return cached;
        try {
            // Keep online navigation, but never mix a new HTML entry with an older shell.
            const response = await verifyResponse(await fetch(request), asset, shell.manifest);
            await cache.put(key, response.clone());
            return response;
        } catch (_) {
            return cached || Response.error();
        }
    })());
});

// Accept activation from the new update button and finish pulls from older pages.
self.addEventListener('message', event => {
    const data = event.data;
    const port = event.ports && event.ports[0];
    if (!data || !String(data.type).startsWith('OVO_UPDATE_') || !port) return;
    if (!event.source || !event.source.url || !event.source.url.startsWith(OVO_SCOPE)) return;
    event.waitUntil((async () => {
        try {
            if (data.type === 'OVO_UPDATE_ACTIVATE') {
                const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
                const withinScope = windows.filter(client => client.url.startsWith(OVO_SCOPE));
                if (withinScope.some(client => client.id !== event.source.id)) {
                    throw new Error('请先关闭这个网站的其他网页或桌面窗口，再刷新更新。');
                }
                await self.skipWaiting();
                port.postMessage({ type: 'done' });
                return;
            }
            if (data.type === 'OVO_UPDATE_PING') {
                port.postMessage({ type: 'done', protocol: 1 });
                return;
            }
            if (!/^[a-z0-9-]{1,80}$/.test(data.token || '')) throw new Error('更新请求无效');
            const name = `${OVO_CACHE_PREFIX}pull-${data.token}`;
            const key = new URL(`__ovo_pull_${data.token}__`, OVO_SCOPE).href;
            const state = await caches.open(OVO_STATE_CACHE);
            if (data.type === 'OVO_UPDATE_PREPARE') {
                if (ovoPulls.size) throw new Error('另一个页面正在拉取，请稍后重试');
                const controller = new AbortController();
                ovoPulls.set(data.token, { controller, owner: event.source.id });
                try {
                    const manifest = await loadFreshManifest(data.token, controller.signal);
                    const previous = await readShell();
                    await downloadShell(manifest, name, data.token, {
                        signal: controller.signal,
                        progress: progress => port.postMessage({ type: 'progress', ...progress })
                    });
                    if (controller.signal.aborted) throw new Error('已取消拉取');
                    await state.put(key, new Response(JSON.stringify({ name, manifest, previous: previous.name, owner: event.source.id })));
                    if (controller.signal.aborted) throw new Error('已取消拉取');
                    port.postMessage({ type: 'done', version: manifest.version });
                } catch (error) {
                    await caches.delete(name);
                    await state.delete(key);
                    throw error;
                } finally {
                    ovoPulls.delete(data.token);
                }
            } else if (data.type === 'OVO_UPDATE_DISCARD') {
                const running = ovoPulls.get(data.token);
                if (running && running.owner === event.source.id) running.controller.abort();
                const staged = await state.match(key);
                if (staged && (await staged.json()).owner === event.source.id) {
                    await caches.delete(name);
                    await state.delete(key);
                }
                port.postMessage({ type: 'done' });
            } else if (data.type === 'OVO_UPDATE_APPLY') {
                const staged = await state.match(key);
                if (!staged) throw new Error('拉取结果已失效，请重新拉取');
                const prepared = await staged.json();
                const previous = await readShell();
                if (prepared.owner !== event.source.id || prepared.previous !== previous.name) {
                    throw new Error('其他页面已更新，请重新拉取');
                }
                if (!(await (await caches.open(name)).match(new URL('index.html', OVO_SCOPE).href))) {
                    throw new Error('更新缓存已被清理，请重新拉取');
                }
                await writeShell({ name, manifest: prepared.manifest });
                // The commit has succeeded; cleanup failure must not report the update as failed.
                await Promise.allSettled([state.delete(key), caches.delete(previous.name)]);
                port.postMessage({ type: 'done', version: prepared.manifest.version });
            }
        } catch (error) {
            port.postMessage({ type: 'error', message: error.message || '拉取失败，请检查网络后重试' });
        }
    })());
});

const validNotificationId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validNotificationType = value => value === 'private' || value === 'group';
let notificationQueue = Promise.resolve();

function queueNotification(task) {
    const result = notificationQueue.then(task);
    notificationQueue = result.catch(() => {});
    return result;
}

async function showOvoNotification(payload, isPush) {
    const registration = self.registration;
    const { appearance, title, body, icon, badge } = payload;
    const eventId = typeof payload.eventId === 'string' && /^ovo_bg_[a-f0-9-]{36}$/.test(payload.eventId) ? payload.eventId : '';
    const chat = validNotificationId(payload.chat) ? payload.chat : '';
    const chatType = validNotificationType(payload.type) ? payload.type : 'private';
    const route = chat && (!isPush || eventId) ? { chat, chatType } : {};
    const policy = globalThis.OvoNotificationPolicy;
    const messageId = validNotificationId(appearance?.id) ? appearance.id : '';
    if (!appearance || !policy) {
        await registration.showNotification(title || 'OVO', {
            body: body || '', icon: icon || undefined, badge: badge || undefined,
            tag: (eventId && (messageId || eventId)) || payload.tag || (isPush ? 'ovo-push' : 'ovo-message'),
            ...(route.chat ? { data: route } : {}), renotify: true, vibrate: [200, 100, 200]
        });
        return;
    }
    const id = messageId || self.crypto.randomUUID();
    const grouped = !!route.chat && !appearance.test && ['merge', 'latest'].includes(appearance.group);
    const tag = grouped ? 'ovo-chat:' + chatType + ':' + chat : 'ovo-notice:' + id;
    const previous = (await registration.getNotifications({ tag }))[0];
    const oldIds = Array.isArray(previous?.data?.ids) ? previous.data.ids : [];
    if (oldIds.includes(id)) return;
    const merge = grouped && appearance.group === 'merge';
    const suffix = eventId && id.startsWith(eventId + '_') ? id.slice(eventId.length + 1) : '';
    const order = /^\d{1,5}$/.test(suffix) ? Number(suffix) : null;
    const lastReply = previous?.data?.lastReply;
    const older = order !== null && lastReply?.eventId === eventId && order < lastReply.order;
    if (older && !merge) return;
    const count = merge ? Math.min(999, (previous?.data?.count || 0) + 1) : 1;
    const preview = older ? lastReply.preview : body || '有新消息';
    const latest = grouped && order !== null ? (older ? lastReply : { eventId, order, preview }) : null;
    const renotify = !previous || (!older && appearance.renotify === true);
    await registration.showNotification((older ? previous.title : title) || 'OVO', {
        body: merge ? policy.countBody(preview, count) : preview,
        icon: (older ? previous.icon : await policy.getIcon(appearance, OVO_SCOPE)) || undefined, tag,
        data: { ...route, count, ids: [...oldIds, id].slice(-24), ...(latest ? { lastReply: latest } : {}) }, renotify,
        ...(renotify ? { vibrate: [200, 100, 200] } : {})
    });
}

self.addEventListener('message', event => {
    const message = event.data;
    if (message?.type === 'SHOW_NOTIFICATION' && message.payload) {
        const port = event.ports?.[0];
        event.waitUntil(queueNotification(() => showOvoNotification(message.payload, false))
            .then(() => port?.postMessage({ shown: true }), error => {
                if (port) port.postMessage({ shown: false });
                else throw error;
            }));
    }
    if (message?.type === 'OVO_NOTIFICATION_READ' && validNotificationId(message.chat) && validNotificationType(message.chatType)) {
        event.waitUntil(queueNotification(async () => {
            const notices = await self.registration.getNotifications();
            for (const notice of notices) {
                if (notice.data?.chat === message.chat && notice.data.chatType === message.chatType) notice.close();
            }
        }));
    }
});

self.addEventListener('push', event => {
    if (!event.data) return;
    let data;
    try { data = event.data.json(); }
    catch (_) { data = { title: 'OVO', body: event.data.text() }; }
    if (!data || typeof data !== 'object') data = { title: 'OVO', body: '有新消息' };
    event.waitUntil(queueNotification(() => showOvoNotification(data, true)));
});

// Open the conversation for both local and server notifications.
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clientList => {
            const { chat, chatType } = event.notification.data || {};
            const client = clientList.find(item => item.url.startsWith(OVO_SCOPE) && 'focus' in item);
            if (validNotificationId(chat)) {
                if (client) {
                    try {
                        const active = await client.focus();
                        if (active) { active.postMessage({ type: 'OVO_BACKGROUND_OPEN', chat, chatType }); return; }
                    } catch (_) { /* The target window may have closed. */ }
                }
                const target = new URL('./', OVO_SCOPE);
                target.hash = (chatType === 'group' ? 'ovoNotificationGroup=' : 'ovoBackgroundChat=') + chat;
                return clients.openWindow?.(target.href);
            }
            if (client) return client.focus();
            return clients.openWindow?.(OVO_SCOPE);
        })
    );
});
