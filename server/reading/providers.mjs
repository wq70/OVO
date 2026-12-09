import { parse, parseFragment } from 'parse5';
import { setTimeout as delay } from 'node:timers/promises';

export class ReadingError extends Error {
    constructor(message, status = 502) {
        super(message);
        this.status = status;
    }
}

const zongheng = 'https://book.zongheng.com';
const pepper = 'https://www.peppercarrot.com';
const mangadex = 'https://api.mangadex.org';
const chinese = ['zh', 'zh-hk'];
const languages = [...chinese, 'en'];
const idNumber = /^\d{1,12}$/;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const episode = /^ep(\d{2,3})_([\w-]+)$/;
const novelDirectories = new Map();

const attr = (node, key) => node.attrs?.find(item => item.name === key)?.value || '';
const hasClass = (node, name) => attr(node, 'class').split(/\s+/).includes(name);

function text(node) {
    if (node.nodeName === '#text') return node.value;
    if (node.nodeName === 'br') return '\n';
    return (node.childNodes || []).map(text).join('');
}

function* elements(node, match) {
    if (match(node)) yield node;
    for (const child of node.childNodes || []) yield* elements(child, match);
}

const first = (node, match) => elements(node, match).next().value;
const withParams = (url, params) => url + '?' + new URLSearchParams(params);

export function httpsUrl(value, base) {
    try {
        const url = base ? new URL(value, base) : new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
}

export async function upstream(url, signal, options) {
    const response = await fetch(url, { ...options, signal });
    if (!response.ok) {
        if (response.status === 404) throw new ReadingError('来源没有提供这部分内容。', 404);
        throw new ReadingError('这个来源暂时连不上，请稍后重试。');
    }
    return response;
}

async function json(url, signal) {
    return (await upstream(url, signal)).json();
}

async function html(url, signal) {
    return parse(await (await upstream(url, signal)).text());
}

function requireId(id, pattern) {
    if (!pattern.test(id || '')) throw new ReadingError('作品或章节编号无效。', 400);
}

function unavailable() {
    return new ReadingError('这个来源目前没有可读的章节。', 404);
}

function normalize(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function matchScore(query, title, author = '') {
    const q = normalize(query);
    const name = normalize(title);
    const writer = normalize(author);
    if (!q) return 0;
    if (name === q) return 5;
    if (writer === q) return 4;
    if (name.startsWith(q)) return 3;
    if (name.includes(q)) return 2;
    return writer.includes(q) ? 1 : 0;
}

async function zonghengBook(id, signal) {
    requireId(id, idNumber);
    const saved = novelDirectories.get(id);
    if (saved && Date.now() < saved.expires) return saved.book;
    const dom = await html(`${zongheng}/showchapter/${id}.html`, signal);
    const title = first(dom, node => node.nodeName === 'h1');
    const author = first(dom, node => node.nodeName === 'a' && /\/author\/\d+/.test(attr(node, 'href')));
    const lists = elements(dom, node => node.nodeName === 'ul' && hasClass(node, 'chapter-list'));
    const chapters = new Map();
    for (const list of lists) {
        for (const item of list.childNodes.filter(node => node.nodeName === 'li' && !hasClass(node, 'vip'))) {
            const link = first(item, node => node.nodeName === 'a');
            const match = link && attr(link, 'href').match(/\/chapter\/(\d+)\/(\d+)\.html(?:$|[?#])/);
            if (match?.[1] === id) chapters.set(match[2], { id: match[2], title: text(link).trim() });
        }
    }
    if (!title || !chapters.size) throw unavailable();
    const book = {
        title: text(title).trim(), author: author ? text(author).trim() : '',
        url: `${zongheng}/book/${id}.html`, chapters: [...chapters.values()]
    };
    if (novelDirectories.size >= 80) novelDirectories.delete(novelDirectories.keys().next().value);
    novelDirectories.set(id, { book, expires: Date.now() + 60_000 });
    return book;
}

const zonghengProvider = {
    name: '纵横小说 · 公开章节',
    kind: 'book',
    async search(query, signal) {
        const data = await json(withParams('https://search.zongheng.com/search/book', {
            keyword: query, pageNo: '1', pageNum: '20'
        }), signal);
        if (data.code !== 0 || !Array.isArray(data.data?.datas?.list)) throw new ReadingError('纵横小说搜索暂时不可用。');
        const hits = data.data.datas.list.map(item => ({
            id: String(item.bookId), title: text(parseFragment(item.name || '')).trim(),
            author: text(parseFragment(item.authorName || '')).trim()
        })).filter(item => idNumber.test(item.id) && matchScore(query, item.title, item.author))
            .sort((a, b) => matchScore(query, b.title, b.author) - matchScore(query, a.title, a.author)).slice(0, 8);
        const checked = await Promise.allSettled(hits.map(item => zonghengBook(item.id, signal)));
        if (hits.length && checked.every(item => item.status === 'rejected' && item.reason?.status !== 404)) {
            throw new ReadingError('纵横小说目录暂时无法访问。');
        }
        return hits.filter((_, index) => checked[index].status === 'fulfilled');
    },
    book: zonghengBook,
    async chapter(id, chapter, signal) {
        requireId(id, idNumber);
        requireId(chapter, idNumber);
        const url = `https://read.zongheng.com/chapter/${id}/${chapter}.html`;
        const dom = await html(url, signal);
        const reader = first(dom, node => attr(node, 'data-vip') !== '');
        const body = first(dom, node => hasClass(node, 'content') && node.attrs?.some(item => item.name === 'data-decoder'));
        if (!reader || attr(reader, 'data-vip') !== '0' || !body || attr(body, 'data-decoder')) throw unavailable();
        const paragraphs = [...elements(body, node => node.nodeName === 'p')].map(node => text(node).trim()).filter(Boolean);
        if (!paragraphs.length) throw unavailable();
        return { paragraphs };
    }
};

const pepperBook = {
    id: 'pepper-carrot', title: '辣椒和胡萝卜', author: 'David Revoy',
    aliases: ['胡椒和胡萝卜', '小辣椒和胡萝卜', '小魔女', 'Pepper & Carrot', 'Pepper and Carrot', '漫画']
};
const pepperIndex = signal => json(`${pepper}/0_sources/episodes.json`, signal);
const pepperUrl = `${pepper}/zh/webcomics/peppercarrot.html`;

const pepperProvider = {
    name: 'Pepper & Carrot · 中文绘本',
    kind: 'comic',
    async search(query, signal) {
        const hit = [pepperBook.title, pepperBook.author, ...pepperBook.aliases].some(value => matchScore(query, value));
        if (!hit) return [];
        await pepperProvider.book(pepperBook.id, signal);
        return [pepperBook];
    },
    async book(id, signal) {
        if (id !== pepperBook.id) throw unavailable();
        const episodes = await pepperIndex(signal);
        const chapters = episodes.filter(item => episode.test(item.name) && item.translated_languages?.includes('cn'))
            .map(item => {
                const [, number, name] = item.name.match(episode);
                return { id: item.name, title: `第 ${Number(number)} 话 · ${name.replaceAll('-', ' ')}` };
            });
        if (!chapters.length) throw unavailable();
        return { ...pepperBook, url: pepperUrl, chapters };
    },
    async chapter(id, chapter, signal) {
        if (id !== pepperBook.id) throw unavailable();
        requireId(chapter, episode);
        const item = (await pepperIndex(signal)).find(item => item.name === chapter);
        if (!item?.translated_languages?.includes('cn') || !Number.isInteger(item.total_pages) || item.total_pages < 1 || item.total_pages > 100) {
            throw unavailable();
        }
        const [, number] = chapter.match(episode);
        return {
            pages: Array.from({ length: item.total_pages + 1 }, (_, index) =>
                `${pepper}/0_sources/${chapter}/low-res/cn_Pepper-and-Carrot_by-David-Revoy_E${number}P${String(index).padStart(2, '0')}.jpg`),
            credit: '绘制 David Revoy · 开放授权 CC BY 4.0'
        };
    }
};

let nextMangaRequest = 0;
async function mangaApi(route, params, signal) {
    while (nextMangaRequest > Date.now()) {
        await delay(nextMangaRequest - Date.now(), undefined, { signal });
    }
    signal.throwIfAborted();
    nextMangaRequest = Date.now() + 225;
    return json(params ? withParams(mangadex + route, params) : mangadex + route, signal);
}
const localized = (title, langs = languages) => langs.map(lang => title?.[lang]).find(Boolean) || '';

function mangaTitle(attributes, query = '') {
    const titles = [attributes.title, ...(attributes.altTitles || [])];
    const ranked = titles.flatMap(item => Object.values(item || {})).filter(name => matchScore(query, name) >= 3);
    return ranked.find(name => matchScore(query, name) === 5)
        || titles.map(item => localized(item, chinese)).find(Boolean)
        || localized(attributes.title) || Object.values(attributes.title || {})[0] || ranked[0] || '';
}

const mangaFeed = (id, offset, signal, limit = 100) => mangaApi(`/manga/${id}/feed`, [
    ['limit', limit], ['offset', offset], ['includeExternalUrl', '0'], ['order[chapter]', 'asc'], ['order[volume]', 'asc'],
    ...languages.map(lang => ['translatedLanguage[]', lang])
], signal);
const readableManga = ({ id, attributes }) => uuid.test(id) && attributes.pages > 0 && !attributes.externalUrl;
const authorNames = item => (item.relationships || []).filter(link => link.type === 'author' && link.attributes?.name)
    .map(link => link.attributes.name).join('、');
const ratings = ['safe', 'suggestive'];

const mangaProvider = {
    name: 'MangaDex',
    kind: 'comic',
    async search(query, signal) {
        const { data } = await mangaApi('/manga', [
            ['title', query], ['limit', 12], ['includes[]', 'author'],
            ...ratings.map(value => ['contentRating[]', value])
        ], signal);
        if (!Array.isArray(data)) throw new ReadingError('MangaDex 搜索暂时不可用。');
        const candidates = data.filter(item => uuid.test(item.id)
            && item.attributes.availableTranslatedLanguages?.some(lang => languages.includes(lang))).slice(0, 6);
        const attempts = await Promise.allSettled(candidates.map(async item => {
            const { data: chapters } = await mangaFeed(item.id, 0, signal, 25);
            const first = chapters?.find(readableManga);
            if (!first) return false;
            try {
                await mangaProvider.chapter(item.id, first.id, signal);
                return true;
            } catch (error) {
                if (error.status === 404) return false;
                throw error;
            }
        }));
        if (attempts.length && attempts.every(item => item.status === 'rejected')) throw new ReadingError('MangaDex 目录暂时无法访问。');
        return candidates.filter((_, index) => attempts[index].value).map(item => ({
            id: item.id, title: mangaTitle(item.attributes, query), author: authorNames(item)
        })).filter(item => item.title);
    },
    async book(id, signal) {
        requireId(id, uuid);
        const [details, firstPage] = await Promise.all([
            mangaApi(`/manga/${id}`, [['includes[]', 'author']], signal), mangaFeed(id, 0, signal)
        ]);
        const item = details.data;
        if (!ratings.includes(item?.attributes?.contentRating)) throw unavailable();
        const chapters = firstPage.data || [];
        const total = Math.min(2000, firstPage.total || 0);
        // Fetch later pages in small batches to stay below the source's request limits.
        for (let offset = 100; offset < total; offset += 300) {
            const offsets = [offset, offset + 100, offset + 200].filter(value => value < total);
            const batch = await Promise.all(offsets.map(value => mangaFeed(id, value, signal)));
            chapters.push(...batch.flatMap(page => page.data || []));
        }
        const best = new Map();
        for (const item of chapters.filter(readableManga)) {
            const { translatedLanguage: lang, chapter, volume } = item.attributes;
            const key = chapter == null ? item.attributes.title || item.id : `${volume || ''}:${chapter}`;
            const existing = best.get(key);
            if (!existing || languages.indexOf(lang) < languages.indexOf(existing.attributes.translatedLanguage)) best.set(key, item);
        }
        const directory = [...best.values()].map(({ id, attributes: item }) => {
            const label = chinese.includes(item.translatedLanguage) ? '中文' : '英文';
            const heading = [item.chapter != null ? `第 ${item.chapter} 话` : '', item.title].filter(Boolean).join(' · ');
            return { id, title: `${heading || '单篇'} · ${label}` };
        });
        if (!directory.length) throw unavailable();
        return {
            title: mangaTitle(item.attributes), author: authorNames(item), url: `https://mangadex.org/title/${id}`, chapters: directory
        };
    },
    async chapter(id, chapter, signal) {
        requireId(id, uuid);
        requireId(chapter, uuid);
        const { baseUrl, chapter: data } = await mangaApi(`/at-home/server/${chapter}`, null, signal);
        const base = httpsUrl(baseUrl);
        if (!base || !/^[a-f\d]{32}$/i.test(data?.hash || '')) throw unavailable();
        const low = data.dataSaver?.length > 0;
        const files = low ? data.dataSaver : data.data;
        const pages = (files || []).filter(file => /^[\w.-]+\.(?:jpe?g|png|webp|gif)$/i.test(file))
            .map(file => new URL(`/${low ? 'data-saver' : 'data'}/${data.hash}/${file}`, base).href);
        if (!pages.length) throw unavailable();
        return { pages };
    }
};

export const builtinProviders = new Map([
    ['zongheng', zonghengProvider], ['mangadex', mangaProvider], ['pepper-carrot', pepperProvider]
]);
