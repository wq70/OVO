import { createHash } from 'node:crypto';

const tencent = 'https://apis.map.qq.com';
const geonames = 'https://geocoding-api.open-meteo.com/v1/search';
const photon = 'https://photon.komoot.io/api/';
const categories = { restaurant: ['餐厅', 'restaurant'], cafe: ['咖啡店', 'cafe'], park: ['公园', 'park'], landmark: ['景点', 'tourist attraction'] };
const categoryPattern = {
    restaurant: /餐|饮食|飲食|美食|酒楼|酒樓|小吃|料理|食堂|レストラン|居酒屋|グルメ|restaurant|ristorante|restaurante|fast food|dining|bistro|pizzeria/i,
    cafe: /咖啡|コーヒー|カフェ|coffee|cafe|café/i,
    park: /公园|公園|park|garden/i
};
const overseasNames = new Map(Object.entries({
    '东京': 'Tokyo', '東京都': 'Tokyo', '大阪': 'Osaka', '京都': 'Kyoto', '横滨': 'Yokohama', '首尔': 'Seoul',
    '釜山': 'Busan', '新加坡': 'Singapore', '曼谷': 'Bangkok', '河内': 'Hanoi', '吉隆坡': 'Kuala Lumpur',
    '巴黎': 'Paris', '伦敦': 'London', '柏林': 'Berlin', '罗马': 'Rome', '阿姆斯特丹': 'Amsterdam',
    '马德里': 'Madrid', '纽约': 'New York City', '洛杉矶': 'Los Angeles', '旧金山': 'San Francisco',
    '温哥华': 'Vancouver', '多伦多': 'Toronto', '悉尼': 'Sydney', '墨尔本': 'Melbourne', '奥克兰': 'Auckland',
    '香港': 'Hong Kong', '澳门': 'Macao', '台北': 'Taipei'
}));
const trim = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const compact = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');
const validCoordinates = (lat, lng) => Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
const coordinates = (lat, lng) => lat.toFixed(6) + ',' + lng.toFixed(6);
const regionCodes = new Map();
for (const language of ['zh-Hans', 'en']) {
    const regions = new Intl.DisplayNames(language, { type: 'region', fallback: 'none' });
    for (let first = 65; first <= 90; first++) for (let second = 65; second <= 90; second++) {
        const code = String.fromCharCode(first, second);
        const name = regions.of(code);
        if (name && !['EU', 'UN', 'XA', 'XB', 'ZZ'].includes(code)) {
            regionCodes.set(compact(name), code);
            regionCodes.set(code.toLowerCase(), code);
        }
    }
}
for (const name of ['中国大陆', '中国内地', '中国大陆地区', '中华人民共和国', 'mainlandchina']) regionCodes.set(name, 'CN');
for (const [name, code] of [['中国香港', 'HK'], ['香港', 'HK'], ['中国澳门', 'MO'], ['澳门', 'MO'], ['中国台湾', 'TW'], ['台湾', 'TW'], ['韩国', 'KR'], ['英国', 'GB'], ['uk', 'GB']]) regionCodes.set(name, code);

class LocationError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function venueData(result, country, city, center) {
    const lat = result.location?.lat;
    const lng = result.location?.lng;
    const name = trim(result.title, 120);
    const address = trim(result.address, 220);
    if (!validCoordinates(lat, lng) || !name || !address || result.type >= 4) return null;
    if (center && (Math.abs(lat - center.lat) > center.latDelta || Math.abs(lng - center.lng) > center.lngDelta)) return null;
    return {
        id: trim(result.id, 100),
        name, address, lat, lng,
        coordinateSystem: country === 'CN' ? 'gcj02' : 'wgs84',
        country, city
    };
}

export function createLocationService({ key, secret, dailyLimit = 2000, fetcher = fetch, now = Date.now }) {
    if (!key) return null;
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) throw new Error('OVO_LOCATION_DAILY_LIMIT 须为正整数');
    let quotaDay = -1;
    let calls = 0;
    const cities = new Map();

    function quota() {
        const day = Math.floor(now() / 86400000);
        if (quotaDay !== day) { quotaDay = day; calls = 0; }
        if (calls >= dailyLimit) throw new LocationError(429, '地点服务今日额度已用完');
        calls++;
    }

    async function request(url, signal) {
        const timeout = AbortSignal.timeout(4200);
        try {
            const result = await fetcher(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error' });
            if (result.ok) return result;
        } catch (_) { /* The key and upstream query stay out of public errors. */ }
        throw new LocationError(502, '地图服务暂时不可用');
    }

    async function tencentRequest(path, params, signal) {
        quota();
        const url = new URL(path, tencent);
        url.search = new URLSearchParams({ ...params, key });
        if (secret) url.searchParams.set('sig', createHash('md5').update(url.pathname + url.search + secret).digest('hex'));
        return request(url, signal);
    }

    async function tencentJson(path, params, signal) {
        const response = await tencentRequest(path, params, signal);
        const result = await response.json();
        if (result.status !== 0) throw new LocationError(502, '地图服务暂时不可用或尚未开通对应权限');
        return result;
    }

    async function cityCenter(city, country, signal) {
        const cacheKey = country + ':' + city;
        const cached = cities.get(cacheKey);
        if (cached?.expires > now()) return cached.value;
        const [name, qualifier] = city.split(/[,，]/, 2).map(value => value.trim());
        const localized = /^([^()（）]+)[(（]([^()（）]+)[)）]$/.exec(name);
        const searchName = (localized?.[2] || overseasNames.get(name) || name).trim();
        quota();
        const url = new URL(geonames);
        url.search = new URLSearchParams({ name: qualifier ? searchName + ',' + qualifier : searchName,
            countryCode: country, language: /^[\x00-\x7f]+$/.test(searchName) ? 'en' : 'zh', count: '12' });
        const { results } = await (await request(url, signal)).json();
        const names = value => compact(value).replace(/(?:市|都|县|州|区|prefecture|city)$/u, '');
        const matching = (results || []).filter(row => row.country_code === country && /^(PPL|ADM[1-4]$)/.test(row.feature_code)
            && [row.name, row.admin1, row.admin2].some(name => names(name) === names(searchName) || names(name) === names(localized?.[1] || city))
            && validCoordinates(row.latitude, row.longitude));
        if (!matching.length) return null;
        // The geocoder may return both a city and its containing administrative area.
        const [first, ...rest] = matching;
        if (rest.some(row => Math.abs(row.latitude - first.latitude) > 0.45 || Math.abs(row.longitude - first.longitude) > 0.45)) return null;
        const value = { lat: first.latitude, lng: first.longitude, latDelta: 0.065,
            lngDelta: 0.065 / Math.max(0.4, Math.cos(first.latitude * Math.PI / 180)) };
        if (cities.size >= 256) cities.delete(cities.keys().next().value);
        cities.set(cacheKey, { value, expires: now() + 3600000 });
        return value;
    }

    async function search(body, signal) {
        const country = regionCodes.get(compact(trim(body.country, 60)));
        const city = trim(body.city, 80);
        const term = trim(body.name, 70);
        const category = Object.hasOwn(categories, body.category) ? categories[body.category] : null;
        const mainland = country === 'CN';
        if (!country || !city || !term && !category || /[\r\n\0]/.test(city) || mainland && /[(),，]/.test(city)) throw new LocationError(400, '地点查询需要明确的国家或地区、城市和地点');
        const center = mainland ? null : await cityCenter(city, country, signal);
        if (!mainland && !center) return [];
        const district = /(?:区|县|旗)$/.test(city) || /^\d{4}(?!00)\d{2}$/.test(city);
        const boundary = mainland ? 'region(' + city + ',' + (district ? '2' : '0') + ')'
            : 'rectangle(' + coordinates(center.lat - center.latDelta, center.lng - center.lngDelta) + ','
                + coordinates(center.lat + center.latDelta, center.lng + center.lngDelta) + ')';
        const lookup = keyword => tencentJson('/ws/place/v1/search', {
            keyword, boundary, page_size: 15, page_index: 1, ...(mainland ? {} : { language: country === 'JP' ? 'cn' : 'local' })
        }, signal);
        let { data = [] } = await lookup(term || category[mainland || country === 'JP' ? 0 : 1]);
        const categoryFilter = term ? null : categoryPattern[body.category];
        let places = data.filter(item => !categoryFilter || categoryFilter.test(item.category || '')).map(item => venueData(item, country, city, center)).filter(Boolean);
        if (term) {
            const exactMatch = place => compact(place.name) === compact(term);
            places = places.filter(exactMatch);
            if (!places.length && !mainland && country === 'JP') {
                ({ data = [] } = await tencentJson('/ws/place/v1/search', { keyword: term, boundary, page_size: 15, language: 'local' }, signal));
                places = data.map(item => venueData(item, country, city, center)).filter(place => place && exactMatch(place));
            }
            const unique = new Map(places.map(place => [place.id || coordinates(place.lat, place.lng), place]));
            return unique.size === 1 ? [...unique.values()] : [];
        }
        return [...new Map(places.map(place => [place.id || coordinates(place.lat, place.lng), place])).values()].slice(0, 3);
    }

    async function publicVenue(query, signal) {
        const find = async params => {
            quota();
            const url = new URL(photon);
            url.search = new URLSearchParams({ countrycode: query.country, limit: 12, ...params });
            return (await (await request(url, signal)).json()).features || [];
        };
        const city = overseasNames.get(query.city) || query.city;
        const cityName = value => compact(value).replace(/(?:city|市|都|府)$/u, '');
        const centers = (await find({ q: city })).filter(feature =>
            ['city', 'town', 'village', 'municipality', 'administrative', 'province', 'state', 'county'].includes(feature.properties?.osm_value) &&
            cityName(feature.properties?.name) === cityName(city) && feature.properties?.countrycode === query.country &&
            validCoordinates(feature.geometry?.coordinates?.[1], feature.geometry?.coordinates?.[0]));
        const [lng, lat] = centers[0]?.geometry.coordinates || [];
        if (!Number.isFinite(lng) || centers.some(feature => Math.abs(feature.geometry.coordinates[0] - lng) > 0.6
            || Math.abs(feature.geometry.coordinates[1] - lat) > 0.5)) return null;
        const box = (x, y, radius) => {
            const width = radius / Math.max(0.3, Math.cos(y * Math.PI / 180));
            return [Math.max(-180, x - width), Math.max(-90, y - radius), Math.min(180, x + width), Math.min(90, y + radius)].join(',');
        };
        let bbox = box(lng, lat, 0.22);
        if (query.near) {
            const anchors = (await find({ q: query.near, bbox })).filter(feature => compact(feature.properties?.name) === compact(query.near)
                && validCoordinates(feature.geometry?.coordinates?.[1], feature.geometry?.coordinates?.[0]));
            const [x, y] = anchors[0]?.geometry.coordinates || [];
            if (!Number.isFinite(x) || anchors.some(feature => Math.abs(feature.geometry.coordinates[0] - x) > 0.025
                || Math.abs(feature.geometry.coordinates[1] - y) > 0.018)) return null;
            bbox = box(x, y, 0.028);
        }
        const osm = { 餐厅: 'amenity.restaurant', 咖啡馆: 'amenity.cafe', 酒店: 'tourism.hotel', 公园: 'leisure.park', 博物馆: 'tourism.museum', 商场: 'shop.mall' };
        const category = !query.exact && Object.hasOwn(osm, query.keyword) ? osm[query.keyword] : '';
        const results = await find({ bbox, lat, lon: lng, ...(category ? { include: 'osm.' + category } : { q: query.keyword }) });
        const matches = new Map();
        for (const feature of results) {
            const fields = feature.properties || {};
            const [x, y] = feature.geometry?.coordinates || [];
            const name = trim(fields.name, 120);
            if (!name || !validCoordinates(y, x) || fields.countrycode !== query.country ||
                (query.exact && compact(name) !== compact(query.keyword))) continue;
            if (['house', 'residential', 'footway', 'steps', 'entrance'].includes(fields.osm_value)) continue;
            const address = [...new Set([fields.state, fields.city, fields.district, [fields.street, fields.housenumber].filter(Boolean).join(' ')].filter(Boolean))].join(' ');
            const id = [compact(name), y.toFixed(4), x.toFixed(4)].join('|');
            matches.set(id, { name, address, lat: y, lng: x, coordinateSystem: 'wgs84', provider: 'public' });
        }
        return query.exact && matches.size !== 1 ? null : matches.values().next().value;
    }

    async function findRoleVenue(value, signal) {
        const query = {
            city: trim(value.city, 70), country: trim(value.country, 2).toUpperCase(),
            keyword: trim(value.keyword, 80), near: trim(value.near, 70), exact: value.exact, reference: value.reference
        };
        if (!query.city || !/^[A-Z]{2}$/.test(query.country) || !query.keyword ||
            /[\[\]<>\x00-\x1f]/.test(query.city + query.keyword + query.near) || /[(),]/.test(query.city) ||
            typeof query.exact !== 'boolean' || typeof query.reference !== 'boolean' || (query.reference && !query.exact)) return { state: 'no-match' };
        let place;
        if (key && query.exact && !query.near) {
            try {
                const [result] = await search({ country: query.country, city: query.city, name: query.keyword }, signal);
                if (result) place = { ...result, provider: 'tencent' };
            } catch (_) {}
        }
        place ||= await publicVenue(query, signal);
        return place ? { state: 'success', place: { ...place, source: 'role', city: query.city, country: query.country, reference: query.reference } }
            : { state: 'no-match' };
    }

    async function mapCoordinates(body, signal) {
        if (!validCoordinates(body.lat, body.lng) || !['wgs84', 'gcj02'].includes(body.coordinateSystem)) throw new LocationError(400, '坐标无效');
        if (body.coordinateSystem === 'gcj02' || body.country && body.country !== 'CN') return coordinates(body.lat, body.lng);
        const data = await tencentJson('/ws/coord/v1/translate', { locations: coordinates(body.lat, body.lng), type: 1 }, signal);
        const point = data.locations?.[0];
        if (!validCoordinates(point?.lat, point?.lng)) throw new LocationError(502, '地图坐标转换失败');
        return coordinates(point.lat, point.lng);
    }

    return async (operation, body, signal) => {
        if (operation === 'role-venue') return findRoleVenue(body, signal);
        if (operation === 'search') return { places: await search(body, signal) };
        const point = await mapCoordinates(body, signal);
        if (operation === 'reverse') {
            const data = await tencentJson('/ws/geocoder/v1/', { location: point, get_poi: 0 }, signal);
            const result = data.result || {};
            const address = trim(result.address || result.formatted_addresses?.standard_address, 220);
            const city = trim(result.address_component?.city, 80);
            const country = regionCodes.get(compact(result.address_component?.nation)) || '';
            return { address, city, country };
        }
        const response = await tencentRequest('/ws/staticmap/v2/', {
            center: point, zoom: body.detail === true ? 16 : 15, size: body.detail === true ? '620*350' : '500*220',
            scale: 1, maptype: 'roadmap'
        }, signal);
        const type = response.headers.get('content-type')?.split(';')[0];
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new LocationError(502, '地图预览暂时不可用');
        const image = Buffer.from(await response.arrayBuffer());
        if (!image.length || image.length > 2 * 1024 * 1024) throw new LocationError(502, '地图预览暂时不可用');
        return { image, type };
    };
}
