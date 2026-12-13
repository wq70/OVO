(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const clean = (value, max = 120) => typeof value === 'string' ? value.replace(/[\[\]<>\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';
    let initialized = false;

    function validate(value) {
        if (!value || !['role', 'device'].includes(value.source) || !Number.isFinite(value.lat) || Math.abs(value.lat) > 90
            || !Number.isFinite(value.lng) || Math.abs(value.lng) > 180 || !['wgs84', 'gcj02', 'bd09ll'].includes(value.coordinateSystem)) return null;
        const name = clean(value.name);
        if (!name) return null;
        return {
            source: value.source, name, address: clean(value.address, 220), lat: value.lat, lng: value.lng,
            coordinateSystem: value.coordinateSystem, city: clean(value.city, 80),
            ...(['amap', 'baidu', 'tencent', 'here', 'public'].includes(value.provider) ? { provider: value.provider } : {}),
            country: /^[A-Z]{2}$/.test(value.country || '') ? value.country : '',
            ...(value.source === 'role' && value.reference === true ? { reference: true } : {}),
            ...(value.source === 'device' && Number.isFinite(value.accuracy) && value.accuracy >= 0 ? { accuracy: Math.round(value.accuracy) } : {})
        };
    }

    const sharingEnabled = character => character?.realLocation?.enabled === true;

    function senders(chat, type, member) {
        if (type !== 'group') return [{ id: '', name: clean(chat.realName), character: chat }];
        return (member ? [member] : (chat.members || [])).map(item => ({
            id: item.id, name: clean(item.realName), alias: clean(item.groupNickname),
            character: db.characters.find(character => character.id === item.originalCharId)
        }));
    }

    const queryCommand = /^\[OVO-SEARCH[：:]\s*(\{[\s\S]*\})\]$/i;
    const activeLookups = new Map();
    const lookupLabels = { pending: '正在查询地点', 'no-match': '未找到匹配地点', timeout: '查询超时', failed: '查询失败' };
    const lookupKey = (message, chatId, type) => JSON.stringify([type, chatId, message.id]);
    const messageName = message => /^\[([^\[\]\r\n]+?)的位置[：:]/.exec(message.content)?.[1] || '';
    const findMessage = (message, chatId, type) => (type === 'group' ? db.groups : db.characters)
        .find(chat => chat.id === chatId)?.history?.find(entry => entry.id === message.id);
    let retryTarget;

    function prompt(chat, type, member) {
        const actors = senders(chat, type, member).filter(sender => sender.name && sharingEnabled(sender.character));
        if (!actors.length) return '';
        const names = JSON.stringify(actors.map(sender => sender.name));
        return '\n<ovo_place_search>\n' + [
            '真实地点查询优先于普通定位。已允许的发言姓名：' + names + '。',
            '需要分享现实中的公开场所时，在单独一行发送查询指令。当前剧情的实际位置优先，旧地点、行程计划、私人住址和其他人物的位置不能用来查询。',
            '格式：[OVO-SEARCH:{"actor":"发言姓名","city":"当地地图可搜索的城市名","country":"两位 ISO 国家代码","near":"公开地标，没有则留空","keyword":"场所原名或类别","exact":true,"reference":false}]',
            '已有具体地点时填写场所的完整原名并设置 exact:true。只有当前场所属于某类别而未指定具体名称时，才可用餐厅、咖啡馆、酒店、公园、博物馆或商场等类别并设置 exact:false。',
            '可以一起发送普通消息，但地图结果出来前，普通消息不得声称已经查到地点或给出未经核实的地址和距离。本轮同一姓名最多发一次查询。',
            '明确请求真实定位但上下文缺少搜索范围时，只发送 [OVO-SEARCH:{"actor":"发言姓名"}] 表明未能确定地点。架空、古代场景可以用普通剧情定位；明确发今天的现实遗址时，才设置 reference:true 和 exact:true。'
        ].join('\n') + '\n</ovo_place_search>\n';
    }

    function decorate(items, chat, type, member, enabled, serverLocation) {
        const actors = enabled ? senders(chat, type, member).filter(sender => sharingEnabled(sender.character)) : [];
        const queried = new Set();
        return items.flatMap(item => {
            const content = item.content.trim();
            if (item.type === 'html' || !/^\[OVO-SEARCH\b/i.test(content)) return [item];
            const match = queryCommand.exec(content);
            if (!match || !actors.length) return [];
            let command;
            try { command = JSON.parse(match[1]); } catch (_) { return []; }
            const name = clean(command?.actor);
            const candidates = actors.filter(actor => actor.name === name || actor.alias === name);
            if (candidates.length !== 1 || queried.has(candidates[0].id)) return [];
            const actor = candidates[0];
            queried.add(actor.id);
            const result = serverLocation?.actor === actor.name ? serverLocation : null;
            const location = result?.state === 'success' ? validate(result.place) : null;
            const plan = window.OvoLocationSearch?.plan(command);
            const state = location || plan ? 'pending'
                : (['timeout', 'no-match', 'failed'].includes(result?.state) ? result.state : 'no-match');
            return [{ ...item, char: actor.name, locationSenderId: actor.id,
                content: '[' + actor.name + '的位置：' + (location?.name || lookupLabels[state]) + ']',
                locationLookup: state, location, plan }];
        });
    }

    function cleanReply(text) {
        const marker = /\[OVO-SEARCH(?=[:：\s\]]|$)/gi;
        const nextMessage = /\[(?![\s"{\[])[^\[\]\r\n"{}]+[：:]|<\/?(?:think|thinking|scene_reply|poll-action)\b|OVOHTML[\da-f]+BLOCK\d+END/i;
        let cleaned = '';
        let cursor = 0;
        for (const match of text.matchAll(marker)) {
            if (match.index < cursor) continue;
            const stop = window.OvoNotificationPolicy.findClosingSquareBracket(text, match.index);
            const command = stop === -1 ? null : queryCommand.exec(text.slice(match.index, stop + 1));
            if (command) {
                try { JSON.parse(command[1]); continue; } catch { /* Discard the broken query below. */ }
            }
            const start = match.index + match[0].length;
            const following = text.slice(start);
            const boundary = following.search(nextMessage);
            const limit = boundary === -1 ? text.length : start + boundary;
            cleaned += text.slice(cursor, match.index);
            cursor = stop === -1 ? limit : Math.min(stop + 1, limit);
        }
        return cleaned + text.slice(cursor);
    }

    function updateVisibleCard(message, chatId, type) {
        if (typeof isCurrentReplyChat !== 'function' || !isCurrentReplyChat(chatId, type)) return;
        const list = document.getElementById('message-area');
        const wrapper = list?.querySelector('.message-wrapper[data-id="' + CSS.escape(message.id) + '"]');
        const previous = wrapper?.querySelector('.ovo-location-lookup, .ovo-real-location');
        if (!previous) return;
        const hadFocus = previous.contains(document.activeElement);
        const updated = message.location ? card(message.location, messageName(message)) : lookupCard(message, chatId, type);
        const quote = previous.querySelector(':scope > .quoted-message');
        if (quote) updated.prepend(quote);
        const time = previous.querySelector('.message-time');
        if (time) updated.append(time);
        previous.replaceWith(updated);
        if (hadFocus) (updated.querySelector('button') || updated.querySelector('[role="status"]'))?.focus({ preventScroll: true });
    }

    async function runLookup(message, chatId, type, name, query, retrying = false) {
        const lookupId = lookupKey(message, chatId, type);
        if (!query || activeLookups.has(lookupId)) return;
        const attempt = Symbol();
        activeLookups.set(lookupId, attempt);
        message.locationQuery = query;
        message.locationLookup = 'pending';
        delete message.location;
        message.excludeFromContext = true;
        message.content = '[' + name + '的位置：' + lookupLabels.pending + ']';
        message.parts = [{ type: 'text', text: message.content }];
        const pendingContent = message.content;
        const save = type === 'group' ? saveGroup : saveCharacter;
        const pendingSave = retrying ? save(chatId).catch(console.error) : undefined;
        try {
            updateVisibleCard(message, chatId, type);
            let result;
            try { result = await window.OvoLocationSearch.search(query); }
            catch (_) { result = { state: 'failed' }; }
            if (pendingSave) await pendingSave;
            const target = findMessage(message, chatId, type);
            if (target !== message || target.locationLookup !== 'pending' || target.isWithdrawn || target.content !== pendingContent) return;
            const location = result.state === 'success' ? validate(result.place) : null;
            if (location) {
                target.location = location;
                delete target.excludeFromContext;
                delete target.locationLookup;
            } else target.locationLookup = lookupLabels[result.state] ? result.state : 'failed';
            target.content = '[' + name + '的位置：' + (location?.name || lookupLabels[target.locationLookup]) + ']';
            target.parts = [{ type: 'text', text: target.content }];
            activeLookups.delete(lookupId);
            updateVisibleCard(target, chatId, type);
            await save(chatId);
        } finally {
            if (activeLookups.get(lookupId) === attempt) activeLookups.delete(lookupId);
        }
    }

    function canRetry(message, chatId, type) {
        return !message.isWithdrawn && !!(message.locationLookup || message.locationQuery)
            && !!messageName(message) && !activeLookups.has(lookupKey(message, chatId, type));
    }

    function retry(message, chatId, type, trigger, edit = false) {
        if (!canRetry(message, chatId, type) || findMessage(message, chatId, type) !== message) return;
        const query = window.OvoLocationSearch.plan(message.locationQuery);
        if (query && !edit) {
            void runLookup(message, chatId, type, messageName(message), query, true).catch(console.error);
            return;
        }
        const dialog = $('location-retry-modal');
        if (!dialog || dialog.open) return;
        retryTarget = { message, chatId, type, trigger, query };
        $('location-retry-country').value = query?.country || 'CN';
        $('location-retry-city').value = query?.city || '';
        $('location-retry-keyword').value = query?.keyword || '';
        $('location-retry-status').textContent = '';
        dialog.showModal();
        $('location-retry-city').focus();
    }

    function openSearchLink(query) {
        const term = [query.near, query.keyword].filter(Boolean).join(' ');
        if (query.country === 'CN') return 'https://uri.amap.com/search?' + new URLSearchParams({
            keyword: term, city: query.city, src: 'OVO', callnative: '0'
        });
        return 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: query.city + ' ' + term });
    }

    function lookupCard(message, chatId = typeof currentChatId === 'undefined' ? '' : currentChatId, type = typeof currentChatType === 'undefined' ? '' : currentChatType) {
        const root = document.createElement('div');
        const pending = message.locationLookup === 'pending' && activeLookups.has(lookupKey(message, chatId, type));
        const state = !pending && message.locationLookup === 'pending' ? 'interrupted' : message.locationLookup;
        root.className = 'location-card ovo-location-lookup' + (pending ? ' is-pending' : '');
        const status = document.createElement('span');
        status.className = 'ovo-location-lookup-status';
        status.setAttribute('role', 'status');
        status.tabIndex = -1;
        status.textContent = state === 'interrupted' ? '查询已中断' : lookupLabels[state] || lookupLabels.failed;
        root.append(status);
        if (pending) root.setAttribute('aria-busy', 'true');
        if (!canRetry(message, chatId, type)) return root;

        const query = window.OvoLocationSearch.plan(message.locationQuery);
        const note = document.createElement('span');
        note.className = 'ovo-location-hint';
        note.textContent = !query ? '原查询地点未保存，补填后可以重查。'
            : { timeout: '地图服务响应太慢，可以重试。', failed: '地图服务暂不可用，可以重试。',
                'no-match': '可补充完整地名或更换城市。' }[state] || '';
        if (note.textContent) root.append(note);
        const actions = document.createElement('div');
        actions.className = 'ovo-location-lookup-actions';
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '重新查询';
        button.addEventListener('click', event => {
            if (typeof isInMultiSelectMode !== 'undefined' && isInMultiSelectMode) return;
            event.stopPropagation();
            retry(message, chatId, type, button);
        });
        actions.append(button);
        if (query) {
            if (state === 'no-match') {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.textContent = '修改地点';
                edit.addEventListener('click', event => {
                    if (typeof isInMultiSelectMode !== 'undefined' && isInMultiSelectMode) return;
                    event.stopPropagation();
                    retry(message, chatId, type, edit, true);
                });
                actions.append(edit);
            }
            const link = document.createElement('a');
            link.href = openSearchLink(query);
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = '去地图里搜';
            link.addEventListener('click', event => {
                if (typeof isInMultiSelectMode !== 'undefined' && isInMultiSelectMode) event.preventDefault();
                else event.stopPropagation();
            });
            actions.append(link);
        }
        root.append(actions);
        return root;
    }

    function mapLinks(place, userAgent = navigator.userAgent) {
        const { lat, lng, coordinateSystem } = place;
        const point = lat.toFixed(6) + ',' + lng.toFixed(6);
        const ios = /iPhone|iPod|iPad/i.test(userAgent) || /Macintosh.*Mobile/i.test(userAgent);
        const android = /Android/i.test(userAgent);
        const tencentType = coordinateSystem === 'wgs84' ? '1' : '2';
        const markerPart = value => value.replace(/[;|:]/g, ' ');
        const marker = 'coord:' + point + ';title:' + markerPart(place.name) + ';addr:' + markerPart(place.address || place.name);
        const tencent = new URLSearchParams({ marker, coord_type: tencentType, referer: 'OVO' });
        const baidu = new URLSearchParams({ location: point, title: place.name, content: place.address || place.name,
            coord_type: coordinateSystem, src: (ios ? 'ios' : 'andr') + '.ovo.chat' });
        const links = [];
        if (coordinateSystem === 'gcj02' || (coordinateSystem === 'wgs84' && place.country === 'CN')) {
            links.push({ label: '高德地图', href: 'https://uri.amap.com/marker?' + new URLSearchParams({
                position: lng.toFixed(6) + ',' + lat.toFixed(6), name: place.name,
                coordinate: coordinateSystem, src: 'OVO', callnative: '0'
            }) });
        }
        if (coordinateSystem === 'wgs84') links.push({ label: 'OpenStreetMap', href: 'https://www.openstreetmap.org/?' + new URLSearchParams({ mlat: lat.toFixed(6), mlon: lng.toFixed(6) }) + '#map=18/' + lat.toFixed(6) + '/' + lng.toFixed(6) });
        if (ios && coordinateSystem === 'wgs84') links.push({ label: 'Apple 地图', href: 'https://maps.apple.com/?' + new URLSearchParams({ ll: point, q: place.name }) });
        if (ios || android) {
            if (coordinateSystem !== 'bd09ll') links.push({ label: '腾讯地图 App', href: 'qqmap://map/marker?' + tencent });
            links.push({ label: '百度地图 App', href: (android ? 'bdapp' : 'baidumap') + '://map/marker?' + baidu });
        }
        if (coordinateSystem !== 'bd09ll') links.push({ label: '腾讯地图网页版', href: 'https://apis.map.qq.com/uri/v1/marker?' + tencent });
        baidu.set('output', 'html');
        baidu.set('src', 'web.ovo.chat');
        links.push({ label: '百度地图网页版', href: 'https://api.map.baidu.com/marker?' + baidu });
        if (coordinateSystem === 'wgs84') links.push({ label: 'Google Maps', href: 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: point }) });
        return links;
    }

    function accuracyText(place) {
        return place.accuracy === undefined ? '设备定位' : '设备定位 · 精度约 ' + place.accuracy + ' 米';
    }

    function originText(place, name) {
        const sources = { amap: '高德地图', baidu: '百度地图', tencent: '腾讯地图', here: 'HERE', public: 'OpenStreetMap' };
        if (place.provider && sources[place.provider]) return (place.reference ? '现代位置参考' : name ? name + '分享 · 真实地点' : '真实地点') + ' · ' + sources[place.provider];
        if (place.reference) return '现代位置参考';
        return place.source === 'device' ? accuracyText(place) : name ? name + '分享 · 真实地点' : '真实地点';
    }

    let mapObserver, removalObserver;
    const mapEntries = new WeakMap();
    const activeMaps = new Map();

    function releaseMap(element) {
        const active = activeMaps.get(element);
        if (!active) return;
        activeMaps.delete(element);
        active.controller.abort();
        active.unmount?.();
    }

    async function loadMap(element) {
        if (!element.isConnected || activeMaps.has(element)) return;
        const { place, detail, container, unavailable } = mapEntries.get(element);
        for (const node of activeMaps.keys()) if (!node.isConnected) releaseMap(node);
        if (activeMaps.size >= 4) {
            if (!detail) return;
            const oldestPreview = [...activeMaps.keys()].find(node => !mapEntries.get(node).detail);
            if (!oldestPreview) return;
            releaseMap(oldestPreview);
        }
        const active = { controller: new AbortController() };
        unavailable.hidden = true;
        activeMaps.set(element, active);
        const unmount = await window.OvoBrowserMap?.mount(container, place, detail, active.controller.signal);
        if (activeMaps.get(element) !== active) { unmount?.(); return; }
        if (unmount) active.unmount = unmount;
        else { activeMaps.delete(element); unavailable.hidden = false; }
    }

    function createMap(place, detail = false) {
        const map = document.createElement('div');
        map.className = 'ovo-location-map' + (detail ? ' is-detail' : '') + (place.source === 'device' ? ' is-device' : '');
        if (detail && place.coordinateSystem === 'wgs84') map.classList.add('has-map-marker');
        map.setAttribute('aria-hidden', 'true');
        map.innerHTML = '<div class="ovo-location-basemap"></div><span class="ovo-location-pin"></span><span class="ovo-location-map-status" hidden>地图预览暂不可用</span>';
        mapEntries.set(map, { place, detail, container: map.firstElementChild, unavailable: map.lastElementChild });
        if (!removalObserver && window.MutationObserver) {
            removalObserver = new MutationObserver(() => {
                for (const element of activeMaps.keys()) if (!element.isConnected) {
                    releaseMap(element);
                    mapObserver?.unobserve(element);
                }
            });
            removalObserver.observe(document.body, { childList: true, subtree: true });
        }
        if (window.IntersectionObserver) {
            if (!mapObserver) mapObserver = new IntersectionObserver(entries => {
                for (const entry of entries) {
                    if (entry.isIntersecting) void loadMap(entry.target);
                    else {
                        releaseMap(entry.target);
                        if (!entry.target.isConnected) mapObserver.unobserve(entry.target);
                    }
                }
            });
            mapObserver.observe(map);
        } else requestAnimationFrame(() => void loadMap(map));
        return map;
    }

    function card(place, name, distance) {
        const root = document.createElement('div');
        root.className = 'location-card ovo-real-location' + (place.source === 'device' ? ' is-device' : '');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ovo-location-card-button';
        button.setAttribute('aria-label', '查看地图：' + place.name);
        button.innerHTML = '<span class="ovo-location-caption"><span class="ovo-location-source"></span><strong></strong><span class="ovo-location-address"></span></span><span class="ovo-location-card-action">查看地图 <span aria-hidden="true">›</span></span>';
        button.querySelector('.ovo-location-source').textContent = originText(place, name);
        button.querySelector('strong').textContent = place.name;
        button.querySelector('.ovo-location-address').textContent = [place.address === place.name ? '' : place.address, distance].filter(Boolean).join(' · ');
        button.addEventListener('click', event => {
            if (typeof isInMultiSelectMode !== 'undefined' && isInMultiSelectMode) return;
            event.stopPropagation();
            showDetails(place, name, button);
        });
        root.append(button);
        return root;
    }

    let mapMenuScroll = 0;
    function setApps(open, focus = true) {
        const list = $('location-app-options');
        const toggle = $('location-app-toggle');
        const detail = $('location-detail-modal');
        if (open) mapMenuScroll = detail.scrollTop;
        list.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (focus) {
            (open ? list.querySelector('a') : toggle)?.focus({ preventScroll: !open });
            if (!open) detail.scrollTop = mapMenuScroll;
        }
    }

    let detailPlace, detailTrigger;
    function showDetails(place, name, trigger) {
        const detail = $('location-detail-modal');
        if (!detail || detail.open) return;
        detailPlace = place;
        detailTrigger = trigger;
        const map = createMap(place, true);
        map.classList.toggle('is-device', place.source === 'device');
        $('location-detail-map').replaceChildren(map);
        $('location-detail-source').textContent = originText(place, name);
        $('location-detail-name').textContent = place.name;
        $('location-detail-address').textContent = place.address || '坐标可在地图中查看';
        $('location-copy-status').textContent = '';
        $('location-app-options').replaceChildren(...mapLinks(place).map(({ label, href }) => {
            const link = document.createElement('a');
            link.href = href;
            link.textContent = label;
            if (href.startsWith('https:')) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
            return link;
        }));
        setApps(false, false);
        detail.showModal();
    }

    function setup() {
        const sendDialog = $('send-location-modal');
        const detail = $('location-detail-modal');
        const retryDialog = $('location-retry-modal');
        const locationBtn = $('location-btn');
        if (initialized || !sendDialog || !detail || !locationBtn) return;
        initialized = true;
        window.OvoLocationSearch?.setupSettings();
        const form = $('send-location-form');
        const placeInput = $('location-place-input');
        const deviceBtn = $('location-device-btn');
        const status = $('location-device-status');
        const preview = $('location-device-preview');
        const options = $('location-app-options');
        let draft, draftTarget, acquisition;
        let submitting = false;

        function dismiss(dialog) {
            if (dialog === detail && !options.hidden) setApps(false);
            else dialog.close();
        }
        for (const dialog of [sendDialog, detail, retryDialog]) {
            dialog.querySelector('[data-close-location]').addEventListener('click', () => dismiss(dialog));
            dialog.addEventListener('click', event => { if (event.target === dialog) dismiss(dialog); });
            dialog.addEventListener('cancel', event => {
                event.preventDefault();
                dismiss(dialog);
            });
        }
        const country = $('location-retry-country');
        country.append(...window.OvoLocationSearch.countryOptions().map(([code, name]) => new Option(name, code)));
        $('location-retry-form').addEventListener('submit', event => {
            event.preventDefault();
            if (!retryTarget) return;
            const { message, chatId, type, query: previous, trigger } = retryTarget;
            const city = $('location-retry-city').value.trim();
            const keyword = $('location-retry-keyword').value.trim();
            const sameQuery = previous?.city === city && previous.keyword === keyword && previous.country === country.value;
            const query = sameQuery ? previous : window.OvoLocationSearch.plan({
                country: country.value, city, keyword, exact: true, reference: previous?.reference === true
            });
            if (!query) { $('location-retry-status').textContent = '请填写有效的城市和完整地点名称。'; return; }
            retryDialog.close();
            if (!isCurrentReplyChat(chatId, type) || findMessage(message, chatId, type) !== message || !canRetry(message, chatId, type)) return;
            trigger?.focus({ preventScroll: true });
            void runLookup(message, chatId, type, messageName(message), query, true).catch(console.error);
        });
        retryDialog.addEventListener('close', () => {
            if (retryTarget?.trigger?.isConnected) retryTarget.trigger.focus({ preventScroll: true });
            retryTarget = null;
        });
        $('location-app-toggle').addEventListener('click', () => setApps(options.hidden));
        $('location-copy').addEventListener('click', async () => {
            if (!detailPlace) return;
            try {
                await navigator.clipboard.writeText(detailPlace.address || detailPlace.lat.toFixed(6) + ', ' + detailPlace.lng.toFixed(6));
                $('location-copy-status').textContent = detailPlace.address ? '已复制地址' : '已复制坐标';
            } catch (_) { $('location-copy-status').textContent = '复制失败，请选中地址手动复制。'; }
        });
        detail.addEventListener('close', () => {
            setApps(false, false);
            $('location-detail-map').replaceChildren();
            detailPlace = null;
            if (detailTrigger?.isConnected) detailTrigger.focus({ preventScroll: true });
            detailTrigger = null;
        });
        locationBtn.tabIndex = 0;
        locationBtn.setAttribute('role', 'button');
        locationBtn.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            locationBtn.click();
        });
        locationBtn.addEventListener('click', () => {
            if (sendDialog.open) return;
            form.reset();
            draft = null;
            draftTarget = { id: currentChatId, type: currentChatType };
            status.textContent = '';
            preview.replaceChildren();
            preview.hidden = true;
            deviceBtn.disabled = false;
            submitting = false;
            sendDialog.showModal();
        });
        sendDialog.addEventListener('close', () => {
            acquisition?.abort();
            acquisition = null;
            if (locationBtn.isConnected) locationBtn.focus({ preventScroll: true });
        });
        placeInput.addEventListener('input', () => {
            acquisition?.abort();
            deviceBtn.disabled = false;
            if (!draft) { status.textContent = ''; return; }
            draft = null;
            preview.hidden = true;
            preview.replaceChildren();
            status.textContent = '已切换为手填地点';
        });
        deviceBtn.addEventListener('click', async () => {
            if (!navigator.geolocation || !window.isSecureContext) { status.textContent = '当前页面无法获取设备位置，可以手填地点。'; return; }
            acquisition?.abort();
            const controller = new AbortController();
            acquisition = controller;
            const active = () => !controller.signal.aborted && sendDialog.open;
            deviceBtn.disabled = true;
            status.textContent = '正在获取位置…';
            try {
                const { coords } = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: 0, enableHighAccuracy: true }));
                if (!active()) return;
                draft = validate({ source: 'device', name: '当前位置', lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, coordinateSystem: 'wgs84' });
                if (!draft) { status.textContent = '设备返回的位置无效，可以手填地点。'; return; }
                placeInput.value = draft.name;
                status.textContent = accuracyText(draft);
                preview.hidden = true;
                const result = await window.OvoBrowserMap?.reverse(draft, controller.signal);
                if (!active()) return;
                const address = clean(result?.address, 120);
                draft = validate({ ...draft, name: address || draft.name, address, city: result?.city, country: result?.country });
                placeInput.value = draft.name;
                preview.replaceChildren(createMap(draft));
                preview.hidden = false;
                status.textContent = accuracyText(draft) + (address ? '' : ' · 地址暂未解析，可按坐标发送');
            } catch (error) {
                if (active()) status.textContent = error?.code === 1 ? '定位权限未开启，可以手填地点。'
                    : error?.code === 3 ? '定位超时，可以重试或手填地点。' : '暂时无法获取设备位置，可以手填地点。';
            } finally { if (active()) deviceBtn.disabled = false; }
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            if (submitting) return;
            const place = clean(placeInput.value);
            if (!place) { status.textContent = '请输入地点或获取当前位置。'; placeInput.focus(); return; }
            if (!draftTarget?.id || draftTarget.id !== currentChatId || draftTarget.type !== currentChatType) { sendDialog.close(); return; }
            const loc = draft;
            const input = $('location-distance-input');
            const unit = $('location-unit-select').value;
            const distance = input.value && Number.isFinite(input.valueAsNumber) && input.valueAsNumber >= 0
                ? '；距你约 ' + input.valueAsNumber + unit : '';
            submitting = true;
            sendDialog.close();
            sendMyLocation('[我的位置：' + place + distance + ']', loc, draftTarget);
        });
    }

    window.OvoChatLocation = { setup, validate, card, prompt, cleanReply, decorate, runLookup, lookupCard, mapLinks, canRetry, retry };
})();
