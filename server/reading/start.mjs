import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anyReader } from './any-reader.mjs';
import { builtinProviders, matchScore, ReadingError } from './providers.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const runtimeDirectories = /^\/(?:assets|css|js)\/(?:[\w .@-]+\/)*[\w .@-]+$/u;
const runtimeFiles = /^\/(?:index\.html|manifest\.json|sw-assets\.js|[\w-]+\.(?:js|css)|tavern-extension\/transport\.js)$/;
const mime = new Map(Object.entries({
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
    '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
    '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
    '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg'
}));

function send(response, status, data) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
}

async function servePage(request, response, pathname) {
    const name = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    if ((!runtimeDirectories.test(name) && !runtimeFiles.test(name)) || name.split('/').some(part => part.startsWith('.'))) {
        response.writeHead(404).end();
        return;
    }
    try {
        const file = await realpath(path.join(root, name));
        const attributes = await stat(file);
        if (!file.startsWith(root + path.sep) || !attributes.isFile()) throw new Error();
        response.writeHead(200, {
            'Content-Type': mime.get(path.extname(file)) || 'application/octet-stream',
            'Content-Length': attributes.size, 'Cache-Control': 'no-cache'
        });
        if (request.method === 'HEAD') response.end();
        else createReadStream(file).on('error', () => response.destroy()).pipe(response);
    } catch { response.writeHead(404).end(); }
}

export function createReadingServer({ providers = builtinProviders, publicOrigins = null } = {}) {
    const allowedOrigins = publicOrigins === null ? null : new Set(publicOrigins);
    const recentSearches = new Map();
    return createServer(async (request, response) => {
        const { host, origin } = request.headers;
        const port = request.socket.localPort;
        const localOrigin = `http://${host}`;
        if (!allowedOrigins && ![`127.0.0.1:${port}`, `localhost:${port}`].includes(host)) {
            response.writeHead(403).end();
            return;
        }
        let address;
        try {
            address = new URL(request.url, 'http://localhost');
        } catch {
            send(response, 400, { error: '阅读请求地址无效。' });
            return;
        }
        const { pathname, searchParams } = address;
        if (!pathname.startsWith('/reading-api/')) {
            if (allowedOrigins) send(response, 404, { error: '找不到这个阅读入口。' });
            else if (request.method !== 'GET' && request.method !== 'HEAD') response.writeHead(405).end();
            else await servePage(request, response, pathname).catch(() => response.writeHead(400).end());
            return;
        }
        response.setHeader('X-Content-Type-Options', 'nosniff');
        if (allowedOrigins) {
            response.setHeader('Vary', 'Origin');
            if (allowedOrigins.has(origin)) response.setHeader('Access-Control-Allow-Origin', origin);
        }
        const denied = allowedOrigins ? origin && !allowedOrigins.has(origin) :
            (origin && origin !== localOrigin) || ['same-site', 'cross-site'].includes(request.headers['sec-fetch-site']);
        if (denied) {
            response.writeHead(403).end();
            return;
        }
        if (request.method !== 'GET') {
            response.setHeader('Allow', 'GET');
            send(response, 405, { error: '阅读服务只接受查询请求。' });
            return;
        }
        const controller = new AbortController();
        response.on('close', () => { if (!response.writableEnded) controller.abort(); });
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
        try {
            if (pathname === '/reading-api/search') {
                const query = searchParams.get('q')?.trim();
                const kind = searchParams.get('kind');
                if (!query || query.length > 140 || !['all', 'book', 'comic'].includes(kind)) throw new ReadingError('请输入有效的作品名称。', 400);
                const key = `${kind}:${query}`;
                const recent = recentSearches.get(key);
                if (recent && Date.now() < recent.expires) {
                    send(response, 200, recent.result);
                    return;
                }
                const sources = [...providers].filter(([, provider]) => kind === 'all' || provider.kind === kind);
                const replies = await Promise.allSettled(sources.map(async ([source, provider]) =>
                    (await provider.search(query, signal)).map(item => ({
                        id: item.id, title: item.title, author: item.author, kind: provider.kind, source, label: item.label || provider.name
                    }))));
                const warnings = replies.flatMap((result, index) => result.status === 'rejected' ? [sources[index][1].name] : []);
                if (warnings.length === sources.length) throw new ReadingError('暂时连不上阅读来源，请检查网络后重试。');
                const works = replies.flatMap(result => result.value || []);
                works.sort((a, b) => matchScore(query, b.title, b.author) - matchScore(query, a.title, a.author));
                const result = { works: works.slice(0, 30), warnings };
                if (works.length) {
                    if (recentSearches.size >= 50) recentSearches.delete(recentSearches.keys().next().value);
                    recentSearches.set(key, { result, expires: Date.now() + (warnings.length ? 5000 : 30_000) });
                }
                if (!response.destroyed) send(response, 200, result);
                return;
            }
            const provider = providers.get(searchParams.get('source'));
            const id = searchParams.get('id');
            if (!provider || !id || id.length > 4096) throw new ReadingError('阅读来源或作品无效。', 400);
            if (pathname === '/reading-api/book') {
                const book = await provider.book(id, signal);
                if (!response.destroyed) send(response, 200, { ...book, kind: provider.kind, label: book.label || provider.name });
            } else if (pathname === '/reading-api/chapter') {
                const chapter = searchParams.get('chapter');
                if (!chapter || chapter.length > 4096) throw new ReadingError('章节编号无效。', 400);
                const body = await provider.chapter(id, chapter, signal);
                if (!response.destroyed) send(response, 200, body);
            } else send(response, 404, { error: '找不到这个阅读入口。' });
        } catch (error) {
            if (response.destroyed) return;
            const known = error instanceof ReadingError;
            const message = known ? error.message : signal.aborted ? '读取超时，请重试。' : '这个阅读来源暂时没有响应，请重试。';
            send(response, known ? error.status : 502, { error: message });
        }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const publicMode = process.env.OVO_READING_PUBLIC === '1';
    const providers = new Map(builtinProviders);
    if (!publicMode && process.env.OVO_ANY_READER_URL) {
        for (const [slug, provider] of anyReader(process.env.OVO_ANY_READER_URL, process.env.OVO_ANY_READER_PASSWORD)) {
            providers.set(slug, provider);
        }
    }
    const publicOrigins = publicMode ? (process.env.OVO_READING_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean) : null;
    if (publicOrigins?.some(value => !URL.canParse(value) || new URL(value).origin !== value || !value.startsWith('https://'))) {
        throw new Error('OVO_READING_ORIGINS 只接受以 https:// 开头的网址来源，无需填写路径或末尾斜杠。');
    }
    const server = createReadingServer({ providers, publicOrigins });
    const port = Number(process.env.OVO_READING_PORT || 54364);
    const host = publicMode ? process.env.OVO_READING_HOST || '127.0.0.1' : '127.0.0.1';
    server.listen(port, host, () => {
        const url = `http://${host}:${server.address().port}`;
        console.log(publicMode ? `一起读公开阅读服务 ${url}/reading-api/` : `一起读本机预览 ${url}/?reading=`);
    });
}
