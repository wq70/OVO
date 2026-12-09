import { ReadingError, httpsUrl, upstream } from './providers.mjs';

const sourceId = /^[a-z\d_-]{1,100}$/i;

function encodeId(rule, url) {
    return Buffer.from(JSON.stringify([rule, url])).toString('base64url');
}

function decodeId(id) {
    try {
        const [rule, url] = JSON.parse(Buffer.from(id, 'base64url').toString());
        if (sourceId.test(rule) && typeof url === 'string' && url.length <= 2000 && httpsUrl(url)) return [rule, url];
    } catch { /* Invalid stored identifier. */ }
    throw new ReadingError('书源编号无效。', 400);
}

export function anyReader(origin, password = '') {
    const base = new URL(origin);
    if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
        || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
        throw new Error('AnyReader 地址需为本机网页地址。');
    }
    let cookie = '';
    let login;
    const cache = new Map();

    const post = (route, data, signal, session) => upstream(new URL(route, base), signal, {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', ...(session ? { Cookie: session } : {}) },
        body: JSON.stringify(data)
    });

    async function signIn() {
        if (!password) throw new ReadingError('请在本机阅读服务中设置 AnyReader 网页密码。');
        const response = await post('/login', { password }, AbortSignal.timeout(5000));
        if ((await response.json()).code !== 0) throw new ReadingError('AnyReader 登录失败，请检查本机设置。');
        cookie = response.headers.getSetCookie().map(header => header.split(';', 1)[0]).join('; ');
        if (!cookie) throw new ReadingError('AnyReader 没有返回登录信息。');
    }

    async function call(route, data, signal) {
        const session = cookie;
        let result = await (await post(route, data, signal, session)).json();
        if (result.code === 401) {
            if (cookie === session) {
                login ||= signIn().finally(() => { login = null; });
                await login;
            }
            result = await (await post(route, data, signal, cookie)).json();
        }
        if (result.code !== 0) throw new ReadingError('AnyReader 暂时没有返回可读内容。');
        return result.data;
    }

    function createProvider(kind, types) {
        const name = 'AnyReader';

        async function directory(ruleId, filePath, signal) {
            const list = await call('/rule-manager/chapter', { ruleId, filePath }, signal);
            return (Array.isArray(list) ? list : []).flatMap(chapter => {
                const url = httpsUrl(chapter.chapterPath || chapter.url, filePath);
                return url ? [{ id: encodeId(ruleId, url), title: String(chapter.name || '正文') }] : [];
            }).slice(0, 4000);
        }

        return {
            name, kind,
            async search(keyword, signal) {
                const rules = await call('/resource-rule/list', {}, signal);
                const eligible = (Array.isArray(rules) ? rules : [])
                    .filter(rule => sourceId.test(rule.id) && types.includes(rule.contentType) && rule.enableSearch).slice(0, 12);
                const batches = await Promise.allSettled(eligible.map(async rule => {
                    const result = await call('/rule-manager/search-by-rule-id', { ruleId: rule.id, keyword }, signal);
                    const hits = (Array.isArray(result) ? result : []).filter(row => row.name && row.url).slice(0, 2);
                    const works = await Promise.allSettled(hits.map(async row => {
                        const url = httpsUrl(row.url, rule.host);
                        if (!url) return null;
                        const chapters = await directory(rule.id, url, signal);
                        if (!chapters.length) return null;
                        const id = encodeId(rule.id, url);
                        const details = { id, url, title: String(row.name), author: String(row.author || ''), label: String(rule.name || name), chapters };
                        if (cache.size >= 100) cache.delete(cache.keys().next().value);
                        cache.set(id, details);
                        return details;
                    }));
                    return works.flatMap(item => item.value ? [{
                        id: item.value.id, title: item.value.title, author: item.value.author, label: item.value.label
                    }] : []);
                }));
                if (batches.length && batches.every(item => item.status === 'rejected')) {
                    throw new ReadingError('AnyReader 书源暂时无法搜索。');
                }
                return batches.flatMap(item => item.value || []);
            },
            async book(id, signal) {
                const [rule, url] = decodeId(id);
                const details = cache.get(id);
                if (!details) throw new ReadingError('请重新搜索这部作品，再打开目录。', 404);
                const chapters = await directory(rule, url, signal);
                if (!chapters.length) throw new ReadingError('这个书源目前没有可读的章节。', 404);
                return { ...details, chapters };
            },
            async chapter(id, chapter, signal) {
                const [ruleId, filePath] = decodeId(id);
                const [chapterRule, chapterPath] = decodeId(chapter);
                if (ruleId !== chapterRule) throw new ReadingError('章节与作品来源不一致。', 400);
                const result = await call('/rule-manager/content', { ruleId, filePath, chapterPath }, signal);
                const content = Array.isArray(result?.content) ? result.content.filter(item => typeof item === 'string') : [];
                const reading = kind === 'comic'
                    ? { pages: content.map(page => httpsUrl(page, chapterPath)).filter(Boolean).slice(0, 250) }
                    : { paragraphs: content.flatMap(block => block.split(/\r?\n/)).filter(item => item.trim()) };
                if (!Object.values(reading)[0].length) throw new ReadingError('这个书源没有返回正文或漫画图片。', 404);
                return reading;
            }
        };
    }

    return [
        ['any-reader-book', createProvider('book', [1, 5])],
        ['any-reader-comic', createProvider('comic', [0])]
    ];
}
