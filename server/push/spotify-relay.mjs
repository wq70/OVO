import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const spotifyRelayPath = '/public/music/spotify/search';

export async function relaySpotifySearch(req, fetchUpstream = fetch) {
    const key = /^Bearer ([\x21-\x7e]{1,512})$/.exec(req.headers.authorization || '')?.[1];
    if (!key) return [401, { error: '请填写自己的 ScrapeSocial 密钥' }];
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return [415, { error: '需要 JSON 请求体' }];
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
        size += chunk.length;
        if (size <= 2048) chunks.push(chunk);
        else return [413, { error: '搜索请求过大' }];
    }
    let query;
    try { query = JSON.parse(Buffer.concat(chunks).toString('utf8'))?.query; }
    catch (_) { return [400, { error: '搜索请求格式无效' }]; }
    if (typeof query !== 'string' || !query.trim() || query.length > 120) return [400, { error: '搜索词长度须为 1 到 120 个字符' }];

    const url = new URL('https://api.scrapesocial.ai/v1/spotify/search');
    url.search = new URLSearchParams({ query: query.trim(), type: 'tracks' });
    try {
        const response = await fetchUpstream(url, { headers: { 'x-api-key': key, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(11000) });
        if ([401, 402, 403, 429].includes(response.status)) return [response.status, { error: '请检查 ScrapeSocial 密钥或可用额度' }];
        if (!response.ok) return [502, { error: 'ScrapeSocial 暂时无法返回歌曲' }];
        const data = await response.json();
        const tracks = data?.tracks ?? data?.data?.tracks;
        if (data?.success === false || !Array.isArray(tracks)) return [502, { error: 'ScrapeSocial 返回的歌曲列表无效' }];
        return [200, { tracks: tracks.slice(0, 20) }];
    } catch (_) {
        return [502, { error: '暂时无法连接 ScrapeSocial' }];
    }
}

export function createSpotifyRelay({ allowedOrigins, fetchUpstream = fetch }) {
    if (!allowedOrigins.length || allowedOrigins.some(value => {
        try { const url = new URL(value); return url.origin !== value || !['https:', 'http:'].includes(url.protocol); }
        catch (_) { return true; }
    })) throw new Error('请在 OVO_ALLOWED_ORIGINS 填写 OVO 网页的协议和域名，多个来源以逗号分隔');
    const server = http.createServer(async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Vary', 'Origin, Access-Control-Request-Private-Network');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const reply = (status, data) => { res.writeHead(status); res.end(JSON.stringify(data)); };
        const route = req.url?.split('?')[0];
        if (route === '/healthz' && req.method === 'GET') return reply(200, { ok: true });
        if (route !== spotifyRelayPath) return reply(404, { error: '接口不存在' });
        const origin = req.headers.origin;
        if (!allowedOrigins.includes(origin)) return reply(403, { error: '未允许的网站来源' });
        res.setHeader('Access-Control-Allow-Origin', origin);
        if (req.method === 'OPTIONS') {
            res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
            if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('Access-Control-Allow-Private-Network', 'true');
            res.writeHead(204); res.end(); return;
        }
        if (req.method !== 'POST') return reply(405, { error: '请求方式无效' });
        try { return reply(...await relaySpotifySearch(req, fetchUpstream)); }
        catch (_) { if (!res.destroyed) reply(500, { error: '转发服务暂时不可用' }); }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const host = process.env.OVO_RELAY_HOST || '127.0.0.1';
    const port = Number(process.env.OVO_RELAY_PORT || 8788);
    const allowedOrigins = (process.env.OVO_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
    const server = createSpotifyRelay({ allowedOrigins });
    server.listen(port, host, () => console.log(`Spotify 搜索转发已启动：${host}:${server.address().port}`));
}
