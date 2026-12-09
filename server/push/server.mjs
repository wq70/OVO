import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { relaySpotifySearch, spotifyRelayPath } from './spotify-relay.mjs';

const renameDelay = new Int32Array(new SharedArrayBuffer(4));
const backgroundJobBodyLimit = 4 * 1024 * 1024;
const backgroundRequestRoutes = new Set(['/background/jobs', '/background/automatic-replies', '/background/follow-up', '/background/reminder-schedules']);

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

import './notification-policy.js';

export class JsonSubscriptionStore {
    constructor(filename, codec = { encode: JSON.stringify, decode: JSON.parse }) {
        this.filename = path.resolve(filename);
        this.codec = codec;
        try { this.records = new Map(Object.entries(codec.decode(fs.readFileSync(this.filename, 'utf8')))); }
        catch (error) { if (error.code !== 'ENOENT') throw error; this.records = new Map(); }
    }
    get(id) { return this.records.get(id); }
    entries() { return [...this.records.entries()]; }
    set(id, value) { const next = new Map(this.records); next.set(id, value); this.commit(next); }
    delete(id) { const next = new Map(this.records); next.delete(id); this.commit(next); }
    deleteWhere(matches) { this.commit(new Map(this.entries().filter(([key]) => !matches(key)))); }
    commit(next) {
        fs.mkdirSync(path.dirname(this.filename), { recursive: true });
        const temporary = this.filename + '.tmp';
        fs.writeFileSync(temporary, this.codec.encode(Object.fromEntries(next)), { mode: 0o600 });
        for (let attempt = 0; ; attempt++) {
            try { fs.renameSync(temporary, this.filename); break; }
            catch (error) {
                if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 6) throw error;
                Atomics.wait(renameDelay, 0, 0, 15 * 2 ** attempt);
            }
        }
        this.records = next;
    }
}

export function validSubscription(value) {
    if (!value || typeof value.endpoint !== 'string' || value.endpoint.length > 2048) throw new HttpError(400, '订阅格式无效');
    let endpoint;
    try { endpoint = new URL(value.endpoint); } catch (_) { throw new HttpError(400, '订阅地址无效'); }
    // Only known browser push gateways may be contacted; never send requests to arbitrary URLs.
    const domains = ['fcm.googleapis.com', 'push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com'];
    if (endpoint.protocol !== 'https:' || endpoint.port || endpoint.username || endpoint.password || endpoint.hash ||
        !domains.some(domain => endpoint.hostname === domain || endpoint.hostname.endsWith('.' + domain))) {
        throw new HttpError(400, '订阅地址必须属于支持的浏览器推送网关');
    }
    const { p256dh, auth } = value.keys || {};
    if (typeof p256dh !== 'string' || !/^[\w-]{87}=?$/.test(p256dh) || Buffer.from(p256dh, 'base64url')[0] !== 4 ||
        typeof auth !== 'string' || !/^[\w-]{22}(==)?$/.test(auth)) throw new HttpError(400, '订阅密钥无效');
    return { endpoint: endpoint.href, keys: { p256dh, auth } };
}

function authorized(req, token) {
    const actual = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + token);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function readBody(req, limit = 16384) {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415, '需要 JSON 请求体');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) throw new HttpError(413, '请求体过大');
        chunks.push(chunk);
    }
    let result;
    try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch (_) { throw new HttpError(400, 'JSON 格式无效'); }
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new HttpError(400, '请求体必须是对象');
    return result;
}

const musicTypes = { artists: 100, albums: 10, playlists: 1000 };
const musicPageSize = 30;
const musicText = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const musicId = value => (typeof value === 'string' || Number.isSafeInteger(value)) && /^[1-9]\d{0,19}$/.test(value) ? String(value) : '';

function musicImage(...candidates) {
    for (const value of candidates) {
        if (typeof value !== 'string' || value.length > 2000 || !/^https?:\/\//i.test(value)) continue;
        let url;
        try { url = new URL(value); } catch (_) { continue; }
        if (url.hostname.endsWith('.music.126.net')) url.protocol = 'https:';
        if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    }
    return '';
}

function musicEntry(kind, item) {
    const id = musicId(item?.idStr || item?.id);
    const name = musicText(item?.name, 200);
    if (!id || !name) return null;
    if (kind === 'artists') {
        const alias = [...(Array.isArray(item.alias) ? item.alias : []), ...(Array.isArray(item.transNames) ? item.transNames : []), item.trans]
            .map(value => musicText(value, 120)).filter(Boolean).slice(0, 10);
        return { id, name, alias, picUrl: musicImage(item.picUrl, item.img1v1Url) };
    }
    const album = kind === 'albums';
    const count = album ? item.size : item.trackCount;
    return { id, name, cover: musicImage(item.picUrl, item.coverImgUrl),
        byline: musicText(album ? item.artist?.name || item.artists?.[0]?.name : item.creator?.nickname, 200),
        count: Number.isSafeInteger(count) && count >= 0 ? count : null,
        description: musicText(item.description || item.briefDesc, 1000) };
}

function musicTrack(row) {
    const id = musicId(row?.id);
    const name = musicText(row?.name, 250);
    if (!id || !name) return null;
    const artists = Array.isArray(row.ar) ? row.ar : Array.isArray(row.artists) ? row.artists : [];
    const album = row.al || row.album;
    return { id, name, dt: Number(row.dt ?? row.duration) || 0,
        ar: artists.slice(0, 50).map(artist => ({ id: musicId(artist?.id), name: musicText(artist?.name, 200) })).filter(artist => artist.name),
        al: { name: musicText(album?.name, 250), picUrl: musicImage(album?.picUrl) } };
}

async function fetchNeteaseMusic(pathname, query, fetchMusic, signal) {
    const url = new URL(pathname, 'https://music.163.com');
    url.search = new URLSearchParams(query);
    const response = await fetchMusic(url, { redirect: 'error', signal });
    if (!response.ok) throw new Error('网易云返回错误状态');
    const data = await response.json();
    if (data?.code !== 200) throw new Error('网易云返回无效结果');
    return data;
}

async function searchNeteaseMusic(kind, keywords, page, fetchMusic, signal) {
    const offset = (page - 1) * musicPageSize;
    const { result } = await fetchNeteaseMusic('/api/search/get/web', { s: keywords, type: musicTypes[kind], limit: musicPageSize, offset }, fetchMusic, signal);
    if (!result || (result[kind] != null && !Array.isArray(result[kind]))) throw new Error('网易云返回无效结果');
    const entries = (result[kind] || []).slice(0, musicPageSize).map(item => musicEntry(kind, item)).filter(Boolean);
    const more = result.hasMore ?? (Number(result[`${kind.slice(0, -1)}Count`]) > offset + musicPageSize);
    return { code: 200, result: { [kind]: entries, hasMore: page < 100 && more === true } };
}

async function readNeteaseCollection(kind, id, page, fetchMusic, signal) {
    const offset = (page - 1) * musicPageSize;
    const end = offset + musicPageSize;
    if (kind === 'albums') {
        const { album, songs } = await fetchNeteaseMusic(`/api/v1/album/${id}`, {}, fetchMusic, signal);
        const entry = musicEntry(kind, album);
        if (entry?.id !== id || !Array.isArray(songs)) throw new Error('专辑数据无效');
        return { entry, tracks: songs.slice(offset, end).map(musicTrack).filter(Boolean), more: end < songs.length };
    }
    const { playlist } = await fetchNeteaseMusic('/api/v6/playlist/detail', { id, n: musicPageSize }, fetchMusic, signal);
    const entry = musicEntry(kind, playlist);
    if (entry?.id !== id || !Array.isArray(playlist.tracks)) throw new Error('歌单数据无效');
    const tracks = new Map(playlist.tracks.map(row => [musicId(row?.id), row]));
    const order = Array.isArray(playlist.trackIds) ? playlist.trackIds.map(track => musicId(track?.id)).filter(Boolean) : [...tracks.keys()].filter(Boolean);
    const pageIds = order.slice(offset, end);
    const missing = pageIds.filter(trackId => !tracks.has(trackId));
    if (missing.length) {
        const { songs } = await fetchNeteaseMusic('/api/v3/song/detail', { c: JSON.stringify(missing.map(trackId => ({ id: trackId }))) }, fetchMusic, signal);
        if (!Array.isArray(songs)) throw new Error('歌单曲目无效');
        for (const song of songs) tracks.set(musicId(song?.id), song);
    }
    return { entry, tracks: pageIds.map(trackId => musicTrack(tracks.get(trackId))).filter(Boolean), more: end < order.length };
}

export function createPushServer({ clientToken, sendToken, publicKey, allowedOrigins, store, sendNotification, background, publicBackground, locations, fetchMusic = fetch }) {
    if (typeof clientToken !== 'string' || typeof sendToken !== 'string' || clientToken.length < 32 || sendToken.length < 32 || clientToken === sendToken) {
        throw new Error('请使用两个不同的、至少 32 字符的随机 Token');
    }
    if (!Array.isArray(allowedOrigins) || !allowedOrigins.length || allowedOrigins.some(origin => {
        try { const url = new URL(origin); return url.origin !== origin || !/^https?:$/.test(url.protocol); } catch (_) { return true; }
    })) throw new Error('ALLOWED_ORIGINS 必须是网站来源列表（协议和域名，不含页面路径）');

    async function deliver(id, payload) {
        const subscription = store.get(id);
        if (!subscription) return 'missing';
        try { await sendNotification(subscription, JSON.stringify(payload)); return 'accepted'; }
        catch (error) {
            if ([404, 410].includes(error.statusCode)) { store.delete(id); return 'expired'; }
            return 'failed';
        }
    }

    let locationMinute = -1;
    let locationRequests = 0;
    let musicMinute = -1;
    let musicRequests = 0;
    const server = http.createServer(async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Vary', 'Origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const reply = (status, value) => { res.writeHead(status); res.end(JSON.stringify(value)); };
        try {
            const origin = req.headers.origin;
            if (origin && !allowedOrigins.includes(origin)) throw new HttpError(403, '未允许的网站来源');
            if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
            if (req.method === 'OPTIONS') {
                res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
                res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
                res.writeHead(204); res.end(); return;
            }
            const route = new URL(req.url, 'http://localhost').pathname;
            if (route === '/healthz' && req.method === 'GET') return reply(200, { ok: true });
            if (route === spotifyRelayPath && req.method === 'POST') {
                const sameOrigin = req.headers['sec-fetch-site'] === 'same-origin' && allowedOrigins.some(value => new URL(value).host === req.headers.host);
                if (!origin && !sameOrigin) throw new HttpError(403, '请从已允许的 OVO 网页查询 Spotify');
                return reply(...await relaySpotifySearch(req, fetchMusic));
            }
            const musicRoute = /^\/public\/music\/(?:(artists|albums|playlists)\/search|(albums|playlists)\/detail)$/.exec(route);
            if (musicRoute && req.method === 'POST') {
                const sameOrigin = req.headers['sec-fetch-site'] === 'same-origin' && allowedOrigins.some(value => new URL(value).host === req.headers.host);
                if (!origin && !sameOrigin) throw new HttpError(403, '请从 OVO 网页查询音乐');
                const body = await readBody(req, 2048);
                const [, searchKind, detailKind] = musicRoute;
                const keywords = typeof body.keywords === 'string' ? body.keywords.trim() : '';
                const id = musicId(body.id);
                const page = body.page ?? 1;
                const validInput = searchKind ? keywords && keywords.length <= 120 : id;
                if (!validInput || !Number.isInteger(page) || page < 1 || page > (searchKind ? 100 : 1000)) throw new HttpError(400, '音乐查询参数无效');
                const minute = Math.floor(Date.now() / 60000);
                if (musicMinute !== minute) { musicMinute = minute; musicRequests = 0; }
                if (++musicRequests > 150) throw new HttpError(429, '音乐查询过于频繁，请稍后使用');
                const controller = new AbortController();
                res.once('close', () => { if (!res.writableEnded) controller.abort(); });
                const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
                try {
                    const result = searchKind ? await searchNeteaseMusic(searchKind, keywords, page, fetchMusic, signal)
                        : await readNeteaseCollection(detailKind, id, page, fetchMusic, signal);
                    return reply(200, result);
                } catch (_) {
                    throw new HttpError(502, '暂时无法获取网易云音乐资料');
                }
            }
            const locationRoute = /^\/public\/locations\/(search|reverse|map)$/.exec(route);
            if (locationRoute && req.method === 'POST') {
                if (!origin) throw new HttpError(403, '请从 OVO 网页查询地点');
                if (!locations) throw new HttpError(503, '尚未配置地图服务');
                const minute = Math.floor(Date.now() / 60000);
                if (locationMinute !== minute) { locationMinute = minute; locationRequests = 0; }
                if (++locationRequests > 150) throw new HttpError(429, '地点查询过于频繁，请稍后使用');
                const body = await readBody(req, 4096);
                const controller = new AbortController();
                res.once('close', () => { if (!res.writableEnded) controller.abort(); });
                const result = await locations(locationRoute[1], body, controller.signal);
                if (result.image) {
                    res.setHeader('Content-Type', result.type);
                    res.writeHead(200);
                    res.end(result.image);
                    return;
                }
                return reply(200, result);
            }
            if (route.startsWith('/public/') && publicBackground) {
                const sameOrigin = req.headers['sec-fetch-site'] === 'same-origin' && allowedOrigins.some(value => new URL(value).host === req.headers.host);
                if (!origin && !sameOrigin) throw new HttpError(403, '请从 OVO 网页连接公共服务');
                const accessRoute = route === '/public/background/register' || route === '/public/background/unlock';
                const maxBodyBytes = accessRoute ? 4096 : backgroundRequestRoutes.has(route.slice('/public'.length)) ? backgroundJobBodyLimit : 1024 * 1024;
                const body = req.method === 'POST' || req.method === 'DELETE' ? await readBody(req, maxBodyBytes) : null;
                const [status, result] = await publicBackground.request(route.slice('/public'.length), req.method, req.headers.authorization, body);
                return reply(status, result);
            }
            if (!authorized(req, route === '/send' ? sendToken : clientToken)) throw new HttpError(401, 'Token 无效');
            if (route === '/vapid-public-key' && req.method === 'GET') return reply(200, { protocol: 'ovo-web-push-v1', publicKey });
            if (route.startsWith('/background/') && background) {
                const maxBodyBytes = backgroundRequestRoutes.has(route) ? backgroundJobBodyLimit : 1024 * 1024;
                const body = req.method === 'POST' ? await readBody(req, maxBodyBytes) : null;
                const [status, result] = background.request(route, req.method, body);
                return reply(status, result);
            }
            if (!['POST', 'DELETE'].includes(req.method)) throw new HttpError(404, '接口不存在');
            const body = await readBody(req);
            if (route === '/subscriptions' && req.method === 'POST') {
                const subscription = validSubscription(body.subscription);
                const id = createHash('sha256').update(subscription.endpoint).digest('hex');
                if (!store.get(id) && store.entries().length >= 100) throw new HttpError(409, '设备登记数量已达上限');
                store.set(id, subscription);
                return reply(200, { deviceId: id });
            }
            if (route === '/subscriptions' && req.method === 'DELETE') {
                if (typeof body.deviceId !== 'string' || !/^[a-f0-9]{64}$/.test(body.deviceId)) throw new HttpError(400, '设备 ID 无效');
                store.delete(body.deviceId);
                return reply(200, { removed: true });
            }
            if (route === '/test' && req.method === 'POST') {
                const styled = !!body.appearance && typeof body.appearance === 'object';
                const payload = styled ? globalThis.OvoNotificationPolicy.testPayload(body.appearance)
                    : { title: '服务器推送测试', body: '这条通知由 OVO 推送服务器发出，请以实际收到通知确认送达。' };
                const result = await deliver(body.deviceId, payload);
                if (result !== 'accepted') throw new HttpError(result === 'failed' ? 502 : 404, '设备已失效或推送发送失败');
                return reply(200, { accepted: true, ...(styled ? { styled: true } : {}) });
            }
            if (route === '/send' && req.method === 'POST') {
                if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 100 ||
                    typeof body.body !== 'string' || body.body.length > 500) throw new HttpError(400, '请提供通知标题（1–100 字符）和正文（最多 500 字符）');
                if (body.deviceId !== undefined && (typeof body.deviceId !== 'string' || !/^[a-f0-9]{64}$/.test(body.deviceId))) throw new HttpError(400, '设备 ID 无效');
                const ids = body.deviceId ? [body.deviceId] : store.entries().map(([id]) => id);
                if (!ids.length) throw new HttpError(404, '没有已登记的设备');
                const results = await Promise.all(ids.map(id => deliver(id, { title: body.title, body: body.body })));
                const counts = Object.fromEntries(['accepted', 'expired', 'failed', 'missing'].map(name => [name, results.filter(v => v === name).length]));
                return reply(counts.accepted ? 200 : (counts.failed ? 502 : 404), counts);
            }
            throw new HttpError(404, '接口不存在');
        } catch (error) {
            if (!res.headersSent) reply(error.status || 500, { error: error.status ? error.message : '服务内部错误' });
            else res.end();
        }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    if (background || publicBackground) {
        const timer = setInterval(() => {
            for (const runtime of [background, publicBackground]) {
                runtime?.tick().catch(() => console.error('后台任务暂时无法处理，请检查数据卷及磁盘空间。'));
            }
        }, 2000);
        timer.unref();
        server.on('close', () => clearInterval(timer));
    }
    return server;
}
