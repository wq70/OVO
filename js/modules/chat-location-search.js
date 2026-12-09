(function () {
    'use strict';

    const providers = [
        { id: 'amap', label: '高德地图', keyLabel: '地点搜索密钥', applicationUrl: 'https://console.amap.com/' },
        { id: 'baidu', label: '百度地图', keyLabel: '浏览器端密钥', relayKeyLabel: '服务端密钥',
            applicationUrl: 'https://lbs.baidu.com/apiconsole/key' },
        { id: 'tencent', label: '腾讯地图', keyLabel: '允许网页调用的密钥', relayKeyLabel: '服务端查询密钥',
            applicationUrl: 'https://lbs.qq.com/dev/console/application/mine' },
        { id: 'here', label: 'HERE 地图', keyLabel: '地点搜索密钥', applicationUrl: 'https://platform.here.com/access/apps' },
        { id: 'public', label: '公共服务' }
    ];
    const endpoints = {
        photon: 'https://photon.komoot.io/api/',
        amap: 'https://restapi.amap.com/v3/place/text',
        baidu: 'https://api.map.baidu.com/place/v3/region',
        tencent: 'https://apis.map.qq.com/ws/place/v1/search',
        hereGeocode: 'https://geocode.search.hereapi.com/v1/geocode',
        hereSearch: 'https://discover.search.hereapi.com/v1/discover'
    };
    const settingsKey = 'ovo-location-search-settings';
    const timeout = 15000;
    const publicTimeout = 9500;
    const areaCache = new Map();
    const mainland = country => country === 'CN';
    const clean = (value, max = 120) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\[\]<>]/g, ' ').trim().slice(0, max) : '';
    const normal = value => clean(value, 240).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');
    const cityAliases = new Map([
        ['东京', 'tokyo'], ['東京', 'tokyo'], ['大阪', 'osaka'], ['京都', 'kyoto'],
        ['伦敦', 'london'], ['倫敦', 'london'], ['纽约', 'newyork'], ['紐約', 'newyork'],
        ['巴黎', 'paris'], ['首尔', 'seoul'], ['首爾', 'seoul'], ['서울', 'seoul']
    ]);
    const cityName = value => {
        const original = normal(value);
        const core = original.replace(/(?:特别行政区|prefecture|municipality|city|市|都|府)$/u, '');
        return cityAliases.get(original) || cityAliases.get(core) || core;
    };
    const cityMatches = (value, city) => cityName(value) === cityName(city);

    function countryOptions() {
        const names = new Intl.DisplayNames(['zh-CN'], { type: 'region', fallback: 'none' });
        const options = [];
        for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
            for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
                const code = first + second;
                const name = new Intl.Locale('und-' + code).region === code ? names.of(code) : '';
                if (name && !['AA', 'EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ'].includes(code)) options.push([code, name]);
            }
        }
        return options.sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
    }

    function normalizeSettings(value) {
        const list = Array.isArray(value) ? value : (Array.isArray(value?.rows) ? value.rows : []);
        const rows = [];
        for (const row of [...list, ...providers]) {
            const provider = providers.find(item => item.id === row?.id);
            if (!provider || rows.some(item => item.id === provider.id)) continue;
            const previousKey = clean(row.key, 256);
            rows.push({ ...provider,
                browserKey: provider.keyLabel ? clean(row.browserKey ?? (provider.relayKeyLabel ? '' : previousKey), 256) : '',
                relayKey: provider.keyLabel ? clean(row.relayKey ?? (provider.relayKeyLabel ? previousKey : ''), 256) : ''
            });
        }
        const address = normalizeAddress(value?.address);
        const previousMode = value?.mode === 'self' && address ? 'self'
            : value?.mode === 'browser' || (Array.isArray(value) && rows.some(row => row.browserKey)) ? 'browser' : 'public';
        const mode = value?.mode === 'self' && (address || value.sources) ? 'self' : 'browser';

        function readSources(method, keyField) {
            const saved = value?.sources?.[method];
            if (Array.isArray(saved)) {
                const ids = [...new Set(saved)].filter(id => rows.some(row => row.id === id));
                return ids.length ? ids : ['public'];
            }
            const first = previousMode === method && rows.find(row => row.id === 'public' || row[keyField]);
            return [first?.id || 'public'];
        }

        return { rows, address, mode, sources: {
            browser: readSources('browser', 'browserKey'),
            self: readSources('self', 'relayKey')
        } };
    }

    function normalizeAddress(value) {
        try {
            const url = new URL(String(value || '').trim());
            const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
            if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) return '';
            const path = url.pathname.replace(/\/+$/, '');
            url.pathname = path.endsWith('/v1/query') ? path : path + '/v1/query';
            return url.href;
        } catch (_) { return ''; }
    }

    function loadSettings() {
        try { return normalizeSettings(JSON.parse(localStorage.getItem(settingsKey))); }
        catch (_) { return normalizeSettings(); }
    }

    function syncSettingsVisibility() {
        const panel = document.getElementById('location-search-settings');
        if (panel) panel.hidden = !document.getElementById('setting-real-location-enabled')?.checked;
    }

    function setupSettings() {
        const root = document.getElementById('location-search-providers');
        if (!root || root.dataset.initialized) return;
        root.dataset.initialized = 'true';
        const config = loadSettings();
        const { rows } = config;
        const panel = document.getElementById('location-search-settings');
        const toggle = document.getElementById('setting-real-location-enabled');
        const status = document.getElementById('location-search-settings-status');
        const mode = document.getElementById('location-search-mode');
        const ownAddress = document.getElementById('location-search-address');
        const ownGroup = document.getElementById('location-search-address-row');
        const add = document.getElementById('location-search-add');
        const hint = document.getElementById('location-search-order-hint');
        const picker = document.getElementById('location-search-picker');
        const pickerTitle = document.getElementById('location-search-picker-title');
        const pickerOptions = document.getElementById('location-search-picker-options');
        const advanced = document.getElementById('location-search-advanced');
        let pickerTrigger;
        mode.value = config.mode;
        ownAddress.value = config.address;
        advanced.open = config.mode === 'self' || config.sources.browser.some(id => id !== 'public');

        function addressStatus() {
            status.textContent = config.mode === 'self' && !config.address
                ? '请填写有效的查询网址。填写前使用公共服务。' : '';
        }

        function save() {
            try {
                localStorage.setItem(settingsKey, JSON.stringify({ mode: config.mode, address: config.address,
                    sources: config.sources,
                    rows: rows.map(({ id, browserKey, relayKey }) => ({ id, browserKey, relayKey })) }));
                addressStatus();
            } catch (_) { status.textContent = '浏览器无法保存地图查询设置。'; }
        }

        function closePicker(restoreFocus = false) {
            if (!pickerTrigger) return;
            pickerTrigger.setAttribute('aria-expanded', 'false');
            picker.hidden = true;
            panel.append(picker);
            if (restoreFocus) pickerTrigger.focus();
            pickerTrigger = null;
        }

        function showPicker(trigger, host, index) {
            if (pickerTrigger === trigger) {
                closePicker(true);
                return;
            }
            closePicker();
            const ids = config.sources[config.mode];
            const adding = index === undefined;
            pickerTitle.textContent = adding ? '添加地图来源' : '更换地图来源';
            pickerOptions.replaceChildren(...rows.filter(row => !ids.includes(row.id)).map(row => {
                const choice = document.createElement('button');
                choice.type = 'button';
                choice.textContent = row.label;
                choice.addEventListener('click', () => {
                    if (adding) ids.push(row.id);
                    else ids[index] = row.id;
                    save();
                    draw();
                    focusSource(row.id);
                });
                return choice;
            }));
            pickerTrigger = trigger;
            trigger.setAttribute('aria-expanded', 'true');
            host.append(picker);
            picker.hidden = false;
            pickerOptions.firstElementChild?.focus();
        }

        function focusSource(id) {
            const section = root.querySelector(`[data-source="${id}"]`);
            const target = section?.querySelector('.ovo-location-provider-name:not(:disabled), .ovo-location-provider-order button:not(:disabled)');
            (target || add).focus();
        }

        function draw() {
            closePicker();
            const ids = config.sources[config.mode];
            const multiple = ids.length > 1;
            const canAdd = ids.length < rows.length;
            root.replaceChildren(...ids.map((id, index) => {
                const row = rows.find(item => item.id === id);
                const section = document.createElement('li');
                section.className = 'ovo-location-provider';
                section.dataset.source = id;
                const header = document.createElement('div');
                header.className = 'ovo-location-provider-row';
                section.append(header);
                if (multiple) {
                    const position = document.createElement('span');
                    position.className = 'ovo-location-provider-position';
                    position.setAttribute('aria-hidden', 'true');
                    position.textContent = index + 1;
                    header.append(position);
                }
                const name = document.createElement('button');
                name.type = 'button';
                name.className = 'ovo-location-provider-name';
                name.textContent = row.label;
                name.disabled = !canAdd;
                name.setAttribute('aria-expanded', 'false');
                name.setAttribute('aria-controls', picker.id);
                name.addEventListener('click', () => showPicker(name, section, index));
                header.append(name);
                if (multiple) {
                    const actions = document.createElement('div');
                    actions.className = 'ovo-location-provider-order';
                    for (const [step, label, icon] of [[-1, '上移', '↑'], [1, '下移', '↓'], [0, '移除', '×']]) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = icon;
                        button.dataset.step = step;
                        button.setAttribute('aria-label', row.label + label);
                        const next = index + step;
                        button.disabled = next < 0 || next >= ids.length;
                        button.addEventListener('click', () => {
                            if (step) [ids[index], ids[next]] = [ids[next], ids[index]];
                            else ids.splice(index, 1);
                            save();
                            draw();
                            if (step) {
                                const moved = root.querySelector(`[data-source="${id}"]`);
                                const target = moved.querySelector(`[data-step="${step}"]:not(:disabled)`)
                                    || moved.querySelector(`[data-step="${-step}"]`);
                                target.focus();
                            } else focusSource(ids[Math.min(index, ids.length - 1)]);
                        });
                        actions.append(button);
                    }
                    header.append(actions);
                }
                if (row.keyLabel) {
                    const field = config.mode === 'self' ? 'relayKey' : 'browserKey';
                    const key = document.createElement('div');
                    key.className = 'ovo-location-provider-key';
                    const keyHeading = document.createElement('div');
                    keyHeading.className = 'ovo-location-provider-key-heading';
                    const label = document.createElement('label');
                    const applyLink = document.createElement('a');
                    applyLink.className = 'ovo-location-provider-apply';
                    applyLink.href = row.applicationUrl;
                    applyLink.target = '_blank';
                    applyLink.rel = 'noopener noreferrer';
                    applyLink.textContent = '申请密钥 ↗';
                    applyLink.setAttribute('aria-label', `申请密钥（${row.label}，在新标签页打开）`);
                    const input = document.createElement('input');
                    input.id = 'location-provider-' + id;
                    input.type = 'password';
                    input.autocomplete = 'off';
                    input.spellcheck = false;
                    input.placeholder = '填写后才会查询这家地图';
                    input.maxLength = 256;
                    input.value = row[field];
                    label.htmlFor = input.id;
                    label.textContent = config.mode === 'self' ? row.relayKeyLabel || row.keyLabel : row.keyLabel;
                    input.setAttribute('aria-label', row.label + label.textContent);
                    input.addEventListener('change', () => { row[field] = clean(input.value, 256); save(); });
                    keyHeading.append(label, applyLink);
                    key.append(keyHeading, input);
                    section.append(key);
                }
                return section;
            }));
            add.hidden = !canAdd;
            hint.hidden = !multiple && ids[0] === 'public';
        }

        function applyMode() {
            config.mode = mode.value;
            ownGroup.hidden = config.mode !== 'self';
            save();
            draw();
        }
        ownGroup.hidden = config.mode !== 'self';
        mode.addEventListener('change', applyMode);
        ownAddress.addEventListener('change', () => {
            config.address = normalizeAddress(ownAddress.value);
            if (config.address) ownAddress.value = config.address;
            save();
        });
        add.addEventListener('click', () => showPicker(add, add.parentElement));
        advanced.addEventListener('toggle', () => { if (!advanced.open) closePicker(); });
        document.getElementById('location-search-picker-cancel').addEventListener('click', () => closePicker(true));
        panel.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || picker.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            closePicker(true);
        });
        toggle.addEventListener('change', () => {
            closePicker();
            syncSettingsVisibility();
        });
        syncSettingsVisibility();
        addressStatus();
        draw();
    }

    function plan(value) {
        const city = clean(value?.city, 70);
        const country = clean(value?.country, 8).toUpperCase();
        const keyword = clean(value?.keyword, 80);
        const near = clean(value?.near, 70);
        if (!city || !/^[A-Z]{2}$/.test(country) || !keyword || /[(),]/.test(city)
            || typeof value.exact !== 'boolean' || typeof value.reference !== 'boolean' || (value.reference && !value.exact)) return null;
        return { city, country, keyword, near, exact: value.exact, reference: value.reference };
    }

    let tencentCallback = 0;
    function tencentBrowserRequest(url, signal) {
        return new Promise((resolve, reject) => {
            if (signal.aborted) { reject(signal.reason); return; }
            const script = document.createElement('script');
            const callback = 'ovoTencentPlace' + Date.now() + '_' + ++tencentCallback;
            let complete = false;
            const abort = () => finish(null, signal.reason);
            function finish(data, error) {
                if (complete) return;
                complete = true;
                signal.removeEventListener('abort', abort);
                delete window[callback];
                script.remove();
                if (error) reject(error);
                else resolve(data);
            }
            window[callback] = data => finish(data);
            script.onerror = () => finish(null, new Error('tencent search failed to load'));
            script.onload = () => finish(null, new Error('tencent search returned no result'));
            signal.addEventListener('abort', abort, { once: true });
            url.searchParams.set('output', 'jsonp');
            url.searchParams.set('callback', callback);
            script.referrerPolicy = 'origin';
            script.src = url.href;
            document.head.append(script);
        });
    }

    async function request(operation, params, key, signal, relay) {
        let response;
        if (relay) {
            response = await fetch(relay, {
                method: 'POST', signal, credentials: 'omit', redirect: 'error',
                headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
                body: JSON.stringify({ operation, params })
            });
        } else {
            const url = new URL(endpoints[operation]);
            url.search = new URLSearchParams(params);
            if (key) url.searchParams.set(operation.startsWith('here') ? 'apiKey' : 'key', key);
            if (operation === 'tencent') return tencentBrowserRequest(url, signal);
            response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin', redirect: 'error' });
        }
        if (!response.ok) throw new Error('location provider unavailable');
        return response.json();
    }

    function place(provider, query, name, address, lat, lng, coordinateSystem) {
        if (!clean(name) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        return { provider, source: 'role', name, address, lat, lng, coordinateSystem, city: query.city, country: query.country, reference: query.reference };
    }

    function photonParts(feature) {
        const fields = feature.properties || {};
        return [...new Set([fields.state, fields.city, fields.district, [fields.street, fields.housenumber].filter(Boolean).join(' ')].filter(Boolean))].join(' ');
    }

    function localBox(lat, lng, radius) {
        const width = radius / Math.max(0.3, Math.cos(lat * Math.PI / 180));
        return [Math.max(-180, lng - width), Math.max(-90, lat - radius), Math.min(180, lng + width), Math.min(90, lat + radius)].join(',');
    }

    async function findArea(key, lookup, signal) {
        const saved = areaCache.get(key);
        if (saved?.until > Date.now()) return saved.value;
        const value = await lookup();
        if (value && !signal.aborted) {
            areaCache.delete(key);
            if (areaCache.size >= 48) areaCache.delete(areaCache.keys().next().value);
            areaCache.set(key, { value, until: Date.now() + 10 * 60 * 1000 });
        }
        return value;
    }

    function uniqueArea(features, lngTolerance, latTolerance) {
        const [first, ...others] = features.filter(item => item.geometry?.coordinates?.length === 2
            && item.geometry.coordinates.every(Number.isFinite));
        if (!first) return null;
        const [lng, lat] = first.geometry.coordinates;
        if (others.some(item => Math.abs(item.geometry.coordinates[1] - lat) > latTolerance
            || Math.abs(item.geometry.coordinates[0] - lng) > lngTolerance)) return null;
        return first;
    }

    async function publicSearch(query, signal, relay) {
        const find = async (term, params) => (await request('photon', { ...(term ? { q: term } : {}), countrycode: query.country, limit: 12, ...params }, '', signal, relay)).features || [];
        const cityKey = JSON.stringify([relay, query.country, cityName(query.city)]);
        const city = await findArea(cityKey, async () => {
            const matches = (await find(cityAliases.get(normal(query.city)) || query.city, {})).filter(item =>
                cityMatches(item.properties?.name, query.city)
                && ['city', 'town', 'village', 'municipality', 'administrative', 'province', 'state', 'county'].includes(item.properties?.osm_value)
                && item.properties?.countrycode === query.country);
            return uniqueArea(matches, 0.6, 0.5);
        }, signal);
        if (!city) return [];
        let [lng, lat] = city.geometry.coordinates;
        const extent = city.properties.extent;
        const useExtent = Array.isArray(extent) && extent.length === 4 && extent.every(Number.isFinite)
            && Math.abs(extent[0] - extent[2]) < 4 && Math.abs(extent[1] - extent[3]) < 3;
        let bbox = useExtent
            ? [Math.min(extent[0], extent[2]), Math.min(extent[1], extent[3]), Math.max(extent[0], extent[2]), Math.max(extent[1], extent[3])].join(',')
            : localBox(lat, lng, 0.22);
        if (query.near) {
            const anchor = await findArea(JSON.stringify([cityKey, normal(query.near)]), async () => {
                const matches = (await find(query.near, { bbox })).filter(item => normal(item.properties?.name) === normal(query.near));
                return uniqueArea(matches, 0.025, 0.018);
            }, signal);
            if (!anchor) return [];
            [lng, lat] = anchor.geometry.coordinates;
            bbox = localBox(lat, lng, 0.028);
        }
        const category = { 餐厅: 'amenity.restaurant', 咖啡馆: 'amenity.cafe', 酒店: 'tourism.hotel', 公园: 'leisure.park', 博物馆: 'tourism.museum', 商场: 'shop.mall' }[query.keyword];
        const categorySearch = !query.exact && category;
        const hits = await find(categorySearch ? '' : query.keyword, { bbox, lat, lon: lng, ...(categorySearch ? { include: 'osm.' + category } : {}) });
        const transportation = /(?:站|駅|机场|空港|station|terminal|airport)$/iu.test(query.keyword);
        const results = transportation ? hits : hits.filter(item => !['bus_stop', 'subway_entrance', 'entrance', 'footway', 'steps'].includes(item.properties?.osm_value));
        return results.map(({ properties = {}, geometry = {} }) => place('public', query, properties.name, photonParts({ properties }), geometry.coordinates?.[1], geometry.coordinates?.[0], 'wgs84'));
    }

    async function commercialSearch(provider, query, key, signal, relay) {
        const get = (operation, params) => request(operation, params, key, signal, relay);
        const finish = (...fields) => place(provider, query, ...fields);
        const validRegion = (...names) => !names.some(Boolean) || names.some(name => cityMatches(name, query.city));
        if (provider === 'amap') {
            if (!mainland(query.country)) return [];
            const data = await get('amap', { keywords: query.keyword, city: query.city, citylimit: 'true', offset: 20, output: 'JSON' });
            if (data.status !== '1') throw new Error('amap search failed');
            return (data.pois || []).filter(row => validRegion(row.cityname, row.adname, row.pname)).map(row => {
                const [lng, lat] = typeof row.location === 'string' ? row.location.split(',').map(Number) : [];
                return finish(row.name, [row.adname, row.address].filter(value => typeof value === 'string').join(' '), lat, lng, 'gcj02');
            });
        }
        if (provider === 'baidu') {
            if (!['CN', 'HK', 'MO', 'TW'].includes(query.country)) return [];
            if (!relay) {
                const results = await window.OvoBrowserMap?.search(query, signal, key);
                if (!results) throw new Error('baidu search failed');
                return results.map(row => finish(row.name, row.address, row.lat, row.lng, row.coordinateSystem));
            }
            const data = await get('baidu', { query: query.keyword, region: query.city, region_limit: 'true', output: 'json', page_size: 20 });
            if (Number(data.status) !== 0) throw new Error('baidu search failed');
            return (data.results || []).filter(row => validRegion(row.city, row.area, row.province)).map(row => finish(
                row.name, [row.area, row.address].filter(Boolean).join(' '), row.location?.lat, row.location?.lng, 'bd09ll'));
        }
        if (provider === 'tencent') {
            if (!mainland(query.country)) return [];
            const data = await get('tencent', { keyword: query.keyword, boundary: 'region(' + query.city + ',0)', page_size: 20 });
            if (data.status !== 0) throw new Error('tencent search failed');
            return (data.data || []).filter(row => validRegion(row.ad_info?.city, row.ad_info?.district)).map(row => finish(
                row.title, row.address, row.location?.lat, row.location?.lng, 'gcj02'));
        }
        const DisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
        const country = DisplayNames.of(query.country);
        if (!country || country === query.country) return [];
        const { items: centers = [] } = await get('hereGeocode', { q: query.city + ', ' + country, limit: 6 });
        const center = centers.find(row => [row.address?.city, row.address?.county, row.address?.state, row.title?.split(',')[0]].some(name => cityMatches(name, query.city))
            && row.address?.countryName === country && Number.isFinite(row.position?.lat) && Number.isFinite(row.position?.lng));
        if (!center) return [];
        const { items = [] } = await get('hereSearch', { q: [query.keyword, query.near, query.city].filter(Boolean).join(', '), at: center.position.lat + ',' + center.position.lng, limit: 20 });
        return items.filter(row => row.resultType === 'place' && row.address?.countryCode === center.address.countryCode
            && validRegion(row.address?.city, row.address?.district, row.address?.county)).map(row => finish(
            row.title, row.address?.label, row.position?.lat, row.position?.lng, 'wgs84'));
    }

    function choose(places, query, source) {
        const unique = new Map();
        for (const result of places.filter(Boolean)) {
            if (query.exact && normal(result.name) !== normal(query.keyword)) continue;
            if (query.near && source !== 'public' && !normal(result.address).includes(normal(query.near))) continue;
            const id = [normal(result.name), result.lat.toFixed(4), result.lng.toFixed(4)].join('|');
            const previous = unique.get(id);
            if (!previous || (result.address?.length || 0) > (previous.address?.length || 0)) unique.set(id, result);
        }
        if (query.exact && unique.size !== 1) return null;
        return unique.values().next().value || null;
    }

    async function trySource(query, id, key, relay, time) {
        const control = new AbortController();
        let timer;
        try {
            const deadline = new Promise((_, reject) => {
                timer = setTimeout(() => {
                    control.abort();
                    reject(control.signal.reason);
                }, time);
            });
            const pending = id === 'public' ? publicSearch(query, control.signal, relay)
                : commercialSearch(id, query, key, control.signal, relay);
            const result = choose(await Promise.race([pending, deadline]), query, id);
            return result ? { state: 'success', place: result } : { state: 'no-match' };
        } catch (_) {
            return { state: control.signal.aborted ? 'timeout' : 'failed' };
        } finally {
            clearTimeout(timer);
        }
    }

    async function search(query, options = {}) {
        const { budget = timeout, perSource = 4800 } = options;
        const publicTime = options.perSource ?? publicTimeout;
        const { rows, mode, address, sources } = options.settings ? normalizeSettings(options.settings) : loadSettings();
        const relay = mode === 'self' ? address : '';
        const keyField = relay ? 'relayKey' : 'browserKey';
        const ids = mode === 'self' && !relay ? ['public'] : sources[mode];
        const selectedRows = ids.map(id => rows.find(row => row.id === id)).filter(row => row.id === 'public' || row[keyField]);
        if (!ids.includes('public')) selectedRows.push(rows.find(row => row.id === 'public'));
        const publicIndex = selectedRows.findIndex(row => row.id === 'public');
        const started = Date.now();
        const remaining = () => budget - (Date.now() - started);
        let publicResult;
        for (const [index, provider] of selectedRows.entries()) {
            if (remaining() <= 0) break;
            if (provider.id === 'public') {
                if (relay && ids.includes('public')) {
                    publicResult = await trySource(query, 'public', '', relay, Math.min(remaining(), Math.floor(publicTime / 2)));
                }
                if (!publicResult || ['failed', 'timeout'].includes(publicResult.state)) {
                    if (remaining() > 0) publicResult = await trySource(query, 'public', '', '', Math.min(remaining(), publicTime));
                }
                if (publicResult?.state === 'success') return publicResult;
                continue;
            }
            const available = remaining() - (index < publicIndex ? Math.min(budget, publicTime) : 0);
            if (available <= 0) continue;
            const result = await trySource(query, provider.id, provider[keyField], relay, Math.min(available, perSource));
            if (result.state === 'success') return result;
        }
        return publicResult || { state: 'timeout' };
    }

    window.OvoLocationSearch = { plan, search, countryOptions, setupSettings, syncSettingsVisibility, timeout };
})();
