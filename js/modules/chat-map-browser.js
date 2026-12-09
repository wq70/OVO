(function () {
    'use strict';

    // Published sites may set a domain-restricted browser AK here. This is a public credential.
    const publishedBrowserAk = '';
    const key = () => String(window.OVO_BAIDU_MAP_AK ?? publishedBrowserAk).trim();
    const baiduCoordinates = new Set(['CN', 'HK', 'MO', 'TW']);
    let sdkPromise;

    function loadIn(scope, document, ak, signal) {
        if (!ak || signal?.aborted) return Promise.resolve(null);
        return new Promise(resolve => {
            const script = document.createElement('script');
            const callback = 'ovoMapSdkReady';
            let complete = false;
            const abort = () => finish(null);
            const timer = setTimeout(abort, 5000);
            function finish(sdk) {
                if (complete) return;
                complete = true;
                clearTimeout(timer);
                signal?.removeEventListener('abort', abort);
                if (sdk) delete scope[callback];
                else script.remove();
                resolve(sdk);
            }
            scope[callback] = () => finish(scope.BMap?.LocalSearch ? scope.BMap : null);
            script.onerror = abort;
            signal?.addEventListener('abort', abort, { once: true });
            script.referrerPolicy = 'origin';
            script.src = 'https://api.map.baidu.com/api?' + new URLSearchParams({ v: '4.0', ak, callback });
            document.head.append(script);
        });
    }

    function loadSdk() {
        if (window.BMap?.LocalSearch) return Promise.resolve(window.BMap);
        if (!key()) return Promise.resolve(null);
        if (!sdkPromise) sdkPromise = loadIn(window, document, key()).then(sdk => {
            if (!sdk) sdkPromise = null;
            return sdk;
        });
        return sdkPromise;
    }

    async function sdkCall(signal, action, load = loadSdk) {
        if (signal?.aborted) return null;
        const sdk = await load();
        if (!sdk || signal?.aborted) return null;
        return new Promise(resolve => {
            let finished = false;
            const done = value => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                signal?.removeEventListener('abort', abort);
                resolve(value);
            };
            const abort = () => done(null);
            const timer = setTimeout(abort, 4500);
            signal?.addEventListener('abort', abort, { once: true });
            try { action(sdk, done, () => !finished); } catch (_) { done(null); }
        });
    }

    async function search({ city, country, keyword, near, exact }, signal, ak) {
        if (!ak || signal?.aborted) return null;
        // Keep the search key separate from the key used for map previews.
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.title = '百度地图地点查询';
        document.body.append(frame);
        try {
            return await sdkCall(signal, (sdk, done, active) => {
                const coordinateSystem = baiduCoordinates.has(country) ? 'bd09ll' : 'wgs84';
                const local = new sdk.LocalSearch(city, {
                    pageCapacity: 20,
                    onSearchComplete(results) {
                        if (local.getStatus() !== 0) { done(local.getStatus() === 2 ? [] : null); return; }
                        if (!results?.getCurrentNumPois) { done([]); return; }
                        const pois = Array.from({ length: results.getCurrentNumPois() }, (_, index) => results.getPoi(index));
                        const cityKey = value => String(value ?? '').replace(/市$/u, '').trim();
                        done(pois.flatMap(poi => poi?.title && poi.address && (!poi.city || cityKey(poi.city) === cityKey(city)) && Number.isFinite(poi.point?.lat) && Number.isFinite(poi.point?.lng)
                            ? [{ name: poi.title, address: poi.address, city, country, lat: poi.point.lat, lng: poi.point.lng, coordinateSystem }] : []));
                    }
                });
                if (!near) { local.search(keyword, { forceLocal: true }); return; }
                const anchor = new sdk.LocalSearch(city, {
                    pageCapacity: 10,
                    onSearchComplete(results) {
                        if (anchor.getStatus() !== 0 || !results?.getCurrentNumPois) { done([]); return; }
                        const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');
                        const matches = Array.from({ length: results.getCurrentNumPois() }, (_, index) => results.getPoi(index))
                            .filter(poi => poi?.point && normalize(poi.title) === normalize(near));
                        if (matches.length !== 1 || !active()) { done([]); return; }
                        try { local.searchNearby(keyword, matches[0].point, exact ? 3500 : 2000); } catch (_) { done(null); }
                    }
                });
                anchor.search(near, { forceLocal: true });
            }, () => loadIn(frame.contentWindow, frame.contentDocument, ak, signal));
        } finally { frame.remove(); }
    }

    function withPoint(sdk, place, signal, done, use) {
        const point = new sdk.Point(place.lng, place.lat);
        if (place.coordinateSystem === 'bd09ll' || place.coordinateSystem === 'wgs84' && place.country && !baiduCoordinates.has(place.country)) {
            use(point);
            return;
        }
        if (!sdk.Convertor) { done(null); return; }
        new sdk.Convertor().translate([point], place.coordinateSystem === 'wgs84' ? 1 : 3, 5, result => {
            if (result?.status !== 0 || !result.points?.[0] || signal?.aborted) { done(null); return; }
            try { use(result.points[0]); } catch (_) { done(null); }
        });
    }

    function reverse(place, signal) {
        return sdkCall(signal, (sdk, done, active) => {
            if (!sdk.Geocoder) { done(null); return; }
            withPoint(sdk, place, signal, done, point => {
                if (!active()) return;
                new sdk.Geocoder().getLocation(point, location => done(location?.address ? {
                    address: location.address, city: location.addressComponents?.city
                } : null));
            });
        });
    }

    function mountOpenMap(element, place, signal) {
        if (signal.aborted) return null;
        const { lat, lng } = place;
        const width = 0.004 / Math.max(0.3, Math.cos(lat * Math.PI / 180));
        const bbox = [Math.max(-180, lng - width), Math.max(-90, lat - 0.004),
            Math.min(180, lng + width), Math.min(90, lat + 0.004)].join(',');
        const frame = document.createElement('iframe');
        frame.title = '开放街图位置预览';
        frame.tabIndex = -1;
        frame.referrerPolicy = 'origin';
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        return new Promise(resolve => {
            const remove = () => frame.remove();
            const timer = setTimeout(unavailable, 6500);
            function finish(unmount) {
                clearTimeout(timer);
                signal.removeEventListener('abort', unavailable);
                frame.removeEventListener('error', unavailable);
                frame.removeEventListener('load', loaded);
                resolve(unmount);
            }
            function unavailable() { remove(); finish(null); }
            function loaded() { finish(remove); }
            signal.addEventListener('abort', unavailable, { once: true });
            frame.addEventListener('error', unavailable, { once: true });
            frame.addEventListener('load', loaded, { once: true });
            frame.src = 'https://www.openstreetmap.org/export/embed.html?' + new URLSearchParams({
                bbox, layer: 'mapnik', marker: lat + ',' + lng
            });
            element.append(frame);
        });
    }

    function mount(element, place, detail, signal) {
        if (detail && place.coordinateSystem === 'wgs84') return mountOpenMap(element, place, signal);
        return sdkCall(signal, (sdk, done, active) => {
            withPoint(sdk, place, signal, done, point => {
                if (!element.isConnected || !active()) { done(null); return; }
                const map = new sdk.Map(element, { enableMapClick: false });
                try {
                    map.disableDragging();
                    map.disableDoubleClickZoom();
                    map.disableScrollWheelZoom();
                    map.centerAndZoom(point, detail ? 16 : 15);
                    done(() => { map.destroy?.(); element.replaceChildren(); });
                } catch (_) { map.destroy?.(); done(null); }
            });
        });
    }

    window.OvoBrowserMap = { available: () => !!(key() || window.BMap?.LocalSearch), search, reverse, mount };
})();
