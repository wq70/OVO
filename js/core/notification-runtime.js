(function () {
    'use strict';

    const policy = window.OvoNotificationPolicy;
    const scope = new URL('./', location.href).href;
    const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
    const current = () => db.magicRoom?.sysNotifAppearance || null;
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ovo-notifications:' + scope) : null;
    const settingsEvent = () => window.dispatchEvent(new Event('ovo-notification-settings'));

    function broadcast() {
        channel?.postMessage({ appearance: current(), enabled: !!db.magicRoom?.sysNotifEnabled });
        settingsEvent();
    }

    channel?.addEventListener('message', event => {
        if (typeof db === 'undefined' || !db.magicRoom || !event.data || typeof event.data.enabled !== 'boolean') return;
        const { appearance, enabled } = event.data;
        if (appearance) db.magicRoom.sysNotifAppearance = policy.settings(appearance);
        db.magicRoom.sysNotifEnabled = enabled;
        settingsEvent();
    });

    function legacyActive() {
        const old = db.magicRoom || {};
        return !!(old.sysNotifEnabled || old.sysNotifSenderName || old.sysNotifShowContent === false
            || old.sysNotifShowAvatar === false || old.sysNotifInChatEnabled || typeof window.OvoServerBackground?.legacyPreview() === 'boolean');
    }

    function editable() {
        const saved = current();
        if (saved) return policy.settings({ ...saved, zone: zone() });
        const old = db.magicRoom || {};
        const backend = window.OvoServerBackground?.legacyPreview();
        const global = { ...policy.preset('ovo'), inChat: old.sysNotifInChatEnabled === true };
        if (legacyActive()) {
            global.content = old.sysNotifShowContent === false || backend === false ? 'hidden' : 'short';
            global.icon = old.sysNotifShowAvatar === false ? 'system' : 'avatar';
            global.title = old.sysNotifSenderName || '';
        }
        return policy.settings({ global, zone: zone() });
    }

    async function storeIcon(key, source) {
        const cache = await caches.open(policy.iconCache(scope));
        await cache.put(policy.iconRequest(scope, key), new Response(source));
    }

    async function resizeImage(file) {
        if (!file || !/^image\/(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(file.type) || file.size > 5 * 1024 * 1024) {
            throw new Error('请选择 5 MB 以内的 PNG、JPG、WebP、GIF、AVIF 或 BMP 图片。');
        }
        const url = URL.createObjectURL(file);
        try {
            const img = new Image();
            img.src = url;
            await img.decode();
            const size = Math.min(img.naturalWidth, img.naturalHeight);
            if (!size) throw new Error('这张图片无法读取。');
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 128;
            canvas.getContext('2d').drawImage(img, (img.naturalWidth - size) / 2, (img.naturalHeight - size) / 2, size, size, 0, 0, 128, 128);
            return canvas.toDataURL('image/png');
        } finally { URL.revokeObjectURL(url); }
    }

    async function uploadIcon(file) {
        const id = crypto.randomUUID();
        await storeIcon('custom-' + id, await resizeImage(file));
        return id;
    }

    async function forgetIcon(id) {
        if (!policy.customId(id)) return;
        try {
            const cache = await caches.open(policy.iconCache(scope));
            await cache.delete(policy.iconRequest(scope, 'custom-' + id));
        } catch (_) { /* Disk storage can be unavailable after the page becomes inactive. */ }
    }

    const recentAvatars = new Map();
    async function rememberAvatar(key, avatar) {
        if (!policy.validId(key) || recentAvatars.get(key) === avatar) return;
        try {
            if (typeof avatar !== 'string' || !avatar) {
                const cache = await caches.open(policy.iconCache(scope));
                await cache.delete(policy.iconRequest(scope, 'avatar-' + key));
                recentAvatars.delete(key);
                return;
            }
            let source;
            if (/^data:image\/(?:png|jpe?g|webp|gif|avif|bmp);base64,/i.test(avatar) && avatar.length <= 524288) {
                source = avatar;
            } else if (/^(?:blob:|data:image\/)/i.test(avatar)) {
                const file = await (await fetch(avatar)).blob();
                source = await resizeImage(file);
            } else {
                const url = new URL(avatar, scope);
                if (url.protocol === 'https:' || url.origin === location.origin) {
                    const response = await fetch(url, { signal: AbortSignal.timeout(1800), credentials: 'same-origin' });
                    if (response.ok) source = await resizeImage(await response.blob());
                }
            }
            if (!source) throw new Error('Avatar is unavailable');
            await storeIcon('avatar-' + key, source);
            if (recentAvatars.size >= 64) recentAvatars.clear();
            recentAvatars.set(key, avatar);
        } catch (_) {
            try {
                const cache = await caches.open(policy.iconCache(scope));
                await cache.delete(policy.iconRequest(scope, 'avatar-' + key));
                recentAvatars.delete(key);
            } catch (_) { /* The notification falls back to OVO when disk storage is unavailable. */ }
        }
    }

    async function send(payload) {
        if (!window.Notification || Notification.permission !== 'granted') throw new Error('请先申请系统通知权限。');
        if (!navigator.serviceWorker) throw new Error('此设备暂时无法发送本机通知。');
        let timer;
        try {
            const registration = await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('通知服务尚未就绪，请重开 OVO 后重试。')), 4000);
            })]);
            if (!registration.active) throw new Error('通知服务尚未就绪，请重开 OVO 后重试。');
            if (!payload.appearance) {
                registration.active.postMessage({ type: 'SHOW_NOTIFICATION', payload });
                return;
            }
            await new Promise((resolve, reject) => {
                clearTimeout(timer);
                const channel = new MessageChannel();
                channel.port1.onmessage = event => {
                    channel.port1.close();
                    if (event.data?.shown) resolve();
                    else reject(new Error('设备没有显示这条通知，请检查系统通知设置。'));
                };
                timer = setTimeout(() => {
                    channel.port1.close();
                    reject(new Error('通知服务尚未确认显示，请检查通知栏或更新 OVO。'));
                }, 4500);
                registration.active.postMessage({ type: 'SHOW_NOTIFICATION', payload }, [channel.port2]);
            });
        } finally { clearTimeout(timer); }
    }

    async function showChat(input, viewing) {
        const config = current();
        if (!config) return;
        const options = policy.resolve(policy.settings({ ...config, zone: zone() }), input.chat);
        if ((viewing && !options.inChat) || policy.isQuiet(options)) return;
        if (options.icon === 'avatar' && options.content !== 'hidden') await rememberAvatar(input.avatarKey, input.avatar);
        await send(policy.build(input, options));
    }

    async function showReply(messages, original, reasoningTags) {
        const last = messages.at(-1);
        if (!last) return;
        const viewing = () => document.visibilityState === 'visible' && currentChatId === last.chat && currentChatType === last.type
            && document.getElementById('chat-room-screen')?.classList.contains('active');
        const thinking = typeof original === 'string' ? policy.replyThinking(original, reasoningTags) : null;
        const allowed = thinking?.malformed ? policy.replyTexts(thinking.text) : null;
        for (const item of messages) {
            if (allowed) {
                // The chat may keep malformed thinking as text. Only notify for known dialogue in this case.
                const index = allowed.indexOf(item.previewText);
                if (index < 0) continue;
                allowed.splice(index, 1);
            }
            if (!db.magicRoom?.sysNotifEnabled) break;
            if (current()) await showChat(item, viewing()).catch(() => {});
            else if (item.legacy && (!viewing() || db.magicRoom?.sysNotifInChatEnabled)) await window.showSystemNotification?.(item.legacy);
        }
    }

    function markRead(chat, type) {
        if (!current() || !policy.validId(chat) || !['private', 'group'].includes(type)) return;
        navigator.serviceWorker?.controller?.postMessage({ type: 'OVO_NOTIFICATION_READ', chat, chatType: type });
    }

    window.OvoNotificationRuntime = { current, editable, legacyActive, zone, uploadIcon, forgetIcon, rememberAvatar, send, showChat, showReply, markRead, broadcast,
        icon: appearance => policy.getIcon(appearance, scope) };
})();
