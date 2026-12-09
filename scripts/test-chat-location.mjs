import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const db = { characters: [], groups: [] };
const window = { OVO_LOCATION_SEARCH_URL: 'https://obsolete.example/v1/query' };
let tencentScript;
const calls = [];
const saved = [];
let lookupResolve;
let mode = 'success';
let locationSettings;
const feature = (name, coordinates, properties = {}) => ({ properties: { name, countrycode: 'JP', ...properties }, geometry: { coordinates } });
const venue = feature('TOWER VIEW TERRACE', [139.7476, 35.6594], { district: '芝公園', city: '東京都' });
const response = data => Response.json(data, { headers: { 'Access-Control-Allow-Origin': '*' } });
window.OvoBrowserMap = { async search(query, signal, key) {
    calls.push('baidu browser');
    assert.equal(key, 'fixture-baidu');
    assert.equal(query.city, '上海');
    return [{ name: '上海博物馆', address: '人民大道', lat: 31.2302, lng: 121.4709, coordinateSystem: 'bd09ll' }];
} };
const context = {
    document: { createElement: () => ({ remove() {} }), head: { append(script) {
        tencentScript = new URL(script.src);
        const callback = tencentScript.searchParams.get('callback');
        calls.push(tencentScript.hostname);
        window[callback]({ status: 0, data: [{ title: '上海博物馆', address: '人民大道', location: { lat: 31.23, lng: 121.47 }, ad_info: { city: '上海市' } }] });
    } } },
    window, db, URL, URLSearchParams, Intl, setTimeout, clearTimeout, AbortController,
    localStorage: { getItem: () => JSON.stringify(locationSettings) },
    saveCharacter: async id => { saved.push(id); }, saveGroup: async id => { saved.push(id); },
    fetch: async (url, init) => {
        const target = new URL(url);
        calls.push(target.hostname);
        if (mode === 'timeout') return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
        if (target.hostname === 'restapi.amap.com') return response({ status: mode === 'invalid-key' ? '0' : '1', pois: [] });
        if (target.hostname === 'own.example') {
            assert.deepEqual(JSON.parse(init.body).operation, 'baidu');
            assert.equal(init.headers.Authorization, 'Bearer fixture-relay-baidu');
            return response({ status: 0, results: [{ name: '上海博物馆', city: '上海市', location: { lat: 31.23, lng: 121.47 } }] });
        }
        if (target.hostname === 'geocode.search.hereapi.com') return response({ items: [{ title: '东京', address: { city: '东京', countryName: 'Japan', countryCode: 'JPN' }, position: { lat: 35.67, lng: 139.75 } }] });
        if (target.hostname === 'discover.search.hereapi.com') return response({ items: [{ title: 'TOWER VIEW TERRACE', resultType: 'place', address: { city: '东京', countryCode: 'JPN', label: '东京 芝公園' }, position: { lat: 35.65, lng: 139.74 } }] });
        const term = target.searchParams.get('q');
        if (target.searchParams.get('countrycode') === 'CN') {
            const city = term === '上海';
            return response({ features: [feature(city ? '上海市' : '上海博物馆', [121.47, 31.23],
                { countrycode: 'CN', ...(city ? { osm_value: 'city' } : { city: '上海市' }) })] });
        }
        const features = term === 'tokyo' ? [feature('東京都', [139.75, 35.67], { osm_value: 'administrative', extent: [139.5, 35.9, 139.95, 35.5] })]
            : term === '芝公園' ? [feature('芝公園', [139.748, 35.654])]
                : mode === 'ambiguous' ? [venue, feature(venue.properties.name, [139.749, 35.659], venue.properties)] : [venue];
        return response({ features });
    }
};
for (const file of ['../js/generated/notification-policy.js', '../js/modules/chat-location-search.js', '../js/modules/chat-location.js']) {
    runInNewContext(readFileSync(new URL(file, import.meta.url), 'utf8'), context);
}
const lookup = window.OvoLocationSearch;
const ui = window.OvoChatLocation;
const actor = { id: 'role', realName: '小悠', realLocation: { enabled: true }, history: [] };
const member = { id: 'member', originalCharId: actor.id, realName: actor.realName, groupNickname: '悠' };
const group = { id: 'group', members: [member], history: [] };
db.characters.push(actor);
db.groups.push(group);
const command = { actor: actor.realName, city: '东京', country: 'JP', near: '芝公園', keyword: venue.properties.name, exact: true, reference: false };
const format = data => '[OVO-SEARCH:' + JSON.stringify(data) + ']';
const parts = value => context.OvoNotificationPolicy.splitReplyParts(value);
assert.match(ui.prompt(actor, 'private'), /现实中的公开场所/);
assert.doesNotMatch(ui.prompt(actor, 'private'), /距你|用户|角色/);
const results = ui.decorate(parts(format(command) + '\n[小悠的消息：稍等。]\n' + format(command)), actor, 'private', null, true);
assert.equal(results.length, 2);
assert.equal(results[0].locationLookup, 'pending');
assert.equal(results[0].locationSenderId, '');
assert.equal(ui.decorate(parts(format({ actor: '陌生人' })), actor, 'private', null, true).length, 0);
assert.equal(ui.decorate(parts(format({ actor: actor.realName })), actor, 'private', null, true)[0].locationLookup, 'no-match');
assert.equal(ui.decorate(parts(format({ ...command, actor: '悠' })), group, 'group', member, true)[0].locationSenderId, member.id);
assert.equal(ui.decorate(parts(format(command)), actor, 'private', null, false).length, 0);
const backgroundFailure = ui.decorate(parts(format(command)), actor, 'private', null, true, { actor: actor.realName, state: 'timeout' })[0];
assert.equal(backgroundFailure.locationLookup, 'pending');
assert.equal(backgroundFailure.plan.keyword, command.keyword);
assert.equal(ui.decorate(parts('[小悠的位置：青云宗山门]'), actor, 'private', null, true)[0].locationLookup, undefined);
actor.realLocation.enabled = false;
assert.equal(ui.prompt(actor, 'private'), '');
actor.realLocation.enabled = true;

const verified = await lookup.search(lookup.plan(command));
assert.equal(verified.place.name, venue.properties.name);
assert.equal(verified.place.provider, 'public');
assert.equal(verified.place.coordinateSystem, 'wgs84');
assert.equal(verified.place.lat, 35.6594);
assert.ok(calls.every(host => host === 'photon.komoot.io'));
calls.length = 0;
mode = 'ambiguous';
assert.equal((await lookup.search(lookup.plan(command))).state, 'no-match');
assert.deepEqual(calls, ['photon.komoot.io']);
mode = 'timeout';
assert.equal((await lookup.search(lookup.plan(command), { budget: 50, perSource: 50 })).state, 'timeout');
mode = 'success';
calls.length = 0;
const china = lookup.plan({ city: '上海', country: 'CN', keyword: '上海博物馆', exact: true, reference: false });
const amap = { id: 'amap', browserKey: 'fixture-amap' };
const baidu = { id: 'baidu', browserKey: 'fixture-baidu', relayKey: 'fixture-relay-baidu' };
const tencent = { id: 'tencent', browserKey: 'fixture-tencent' };
const publicSource = { id: 'public' };
const browser = (...ids) => ({ settings: {
    mode: 'browser',
    rows: [amap, baidu, tencent, { id: 'here', browserKey: 'fixture-here' }, publicSource],
    sources: { browser: ids }
} });
assert.equal((await lookup.search(china, browser('amap'))).place.provider, 'public');
assert.deepEqual(calls, ['restapi.amap.com', 'photon.komoot.io', 'photon.komoot.io']);
mode = 'invalid-key';
calls.length = 0;
assert.equal((await lookup.search(china, browser('amap'))).place.provider, 'public');
assert.deepEqual(calls, ['restapi.amap.com', 'photon.komoot.io']);
mode = 'success';
const noKey = { settings: { mode: 'browser', rows: [], sources: { browser: ['amap'] } } };
calls.length = 0;
assert.equal((await lookup.search(china, noKey)).place.provider, 'public');
assert.deepEqual(calls, ['photon.komoot.io']);
calls.length = 0;
assert.equal((await lookup.search(china, browser('amap', 'baidu', 'tencent'))).place.provider, 'baidu');
assert.deepEqual(calls, ['restapi.amap.com', 'baidu browser']);
calls.length = 0;
assert.equal((await lookup.search(china, browser('tencent', 'baidu'))).place.coordinateSystem, 'gcj02');
assert.deepEqual(calls, ['apis.map.qq.com']);
assert.equal(tencentScript.searchParams.get('output'), 'jsonp');
assert.equal(tencentScript.searchParams.get('key'), 'fixture-tencent');
assert.equal(Object.keys(window).some(key => key.startsWith('ovoTencentPlace')), false);
assert.equal((await lookup.search(lookup.plan({ ...command, near: '' }), browser('here'))).place.provider, 'here');
assert.equal((await lookup.search(china, { settings: { mode: 'self', address: 'https://own.example/v1/query', rows: [baidu] } })).place.provider, 'baidu');
locationSettings = { mode: 'browser', rows: [amap, baidu, publicSource] };
calls.length = 0;
assert.equal((await lookup.search(china)).place.provider, 'public');
assert.deepEqual(calls, ['restapi.amap.com', 'photon.komoot.io']);
locationSettings = { mode: 'browser', rows: [publicSource, baidu] };
assert.equal((await lookup.search(lookup.plan(command))).place.provider, 'public');
locationSettings = [amap, baidu, publicSource];
calls.length = 0;
assert.equal((await lookup.search(china)).place.provider, 'public');
assert.deepEqual(calls, ['restapi.amap.com', 'photon.komoot.io']);
locationSettings = { mode: 'browser', rows: [amap, baidu], sources: { browser: ['amap', 'bad', 'amap', 'baidu'] } };
calls.length = 0;
assert.equal((await lookup.search(china)).place.provider, 'baidu');
assert.deepEqual(calls, ['restapi.amap.com', 'baidu browser']);
locationSettings = undefined;

const lookupSearch = lookup.search;
lookup.search = () => new Promise(resolve => { lookupResolve = resolve; });
const message = { id: 'pending', locationLookup: 'pending', excludeFromContext: true, content: results[0].content };
actor.history.push(message);
const pending = ui.runLookup(message, actor.id, 'private', actor.realName, results[0].plan);
assert.equal(actor.history[0].locationLookup, 'pending');
lookupResolve(verified);
await pending;
assert.equal(actor.history[0].id, 'pending');
assert.equal(actor.history[0].locationLookup, undefined);
assert.equal(actor.history[0].excludeFromContext, undefined);
assert.equal(actor.history[0].location.name, verified.place.name);
assert.equal(actor.history[0].locationQuery.keyword, command.keyword);
assert.deepEqual(saved, ['role']);
const interrupted = { id: 'removed', locationLookup: 'pending', excludeFromContext: true, content: results[0].content };
actor.history.push(interrupted);
const removed = ui.runLookup(interrupted, actor.id, 'private', actor.realName, results[0].plan);
actor.history.pop();
lookupResolve(verified);
await removed;
assert.deepEqual(saved, ['role']);
lookup.search = lookupSearch;
assert.match(ui.mapLinks(verified.place, 'iPhone').find(item => item.label === 'OpenStreetMap').href, /mlat=35/);

console.log('地点查询指令、优先级回退、分店校验、限时和异步消息更新通过。');
