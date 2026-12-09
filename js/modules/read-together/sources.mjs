import { safeMarkup } from './formats.mjs';

const serviceUnavailable = '阅读服务暂时连不上，请稍后重试。';

async function request(url, signal, readingService = false) {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('阅读来源响应超时，请重试。')), 18_000);
    try {
        const response = await fetch(url, {
            credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
            cache: readingService ? 'no-store' : 'default'
        });
        if (readingService && !response.headers.get('Content-Type')?.includes('application/json')) {
            throw new Error(serviceUnavailable);
        }
        const data = await response.json().catch(error => {
            if (readingService && error instanceof SyntaxError) throw new Error(serviceUnavailable);
            throw error;
        });
        if (!response.ok) throw new Error(data.error || '阅读来源暂时无法访问。');
        return data;
    } catch (error) {
        if (controller.signal.aborted) throw controller.signal.reason;
        if (error instanceof TypeError) throw new Error(readingService ? serviceUnavailable : '暂时连不上阅读来源，请检查网络。');
        throw error;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

async function readingApi(action, params, signal) {
    const service = document.querySelector('meta[name="ovo-reading-service"]')?.content.trim();
    let base;
    try {
        base = new URL(service || location.origin);
        if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password
            || (location.protocol === 'https:' && base.protocol !== 'https:')) throw new Error();
    } catch {
        throw new Error(serviceUnavailable);
    }
    const url = new URL('/reading-api/' + action, base);
    url.search = new URLSearchParams(params);
    return request(url, signal, true);
}

export const searchBooks = (query, kind, signal) => readingApi('search', { q: query, kind }, signal);
export const onlineBookId = ({ source, id }) => 'online:' + source + ':' + id;

export async function getOnlineChapter(book, chapter, signal) {
    const data = await readingApi('chapter', { ...book, chapter }, signal);
    if (Array.isArray(data.pages) && data.pages.length) return data;
    if (Array.isArray(data.paragraphs) && data.paragraphs.length) {
        const holder = document.createElement('template');
        for (const text of data.paragraphs) {
            const paragraph = document.createElement('p');
            paragraph.textContent = text;
            holder.content.append(paragraph);
        }
        return { html: holder.innerHTML };
    }
    throw new Error('这个来源没有返回可读正文。');
}

export async function getOnlineBook(item, signal) {
    const remote = { source: item.source, id: item.id };
    const book = await readingApi('book', remote, signal);
    if (!book.chapters?.length) throw new Error('这个来源暂时没有可读章节。');
    const first = await getOnlineChapter(remote, book.chapters[0].id, signal);
    if (first.html) book.chapters[0].html = first.html;
    return {
        data: { title: item.title || book.title, author: item.author || book.author, kind: book.kind, format: book.label,
            source: book.url, total: book.chapters.length },
        body: { type: 'online', remote, chapters: book.chapters },
        preview: first.pages ? { index: 0, ...first } : null
    };
}

// Earlier bookshelf entries may still contain uncached Wikisource chapters.
export async function getWikiChapter(title, signal) {
    const url = new URL('https://zh.wikisource.org/w/api.php');
    url.search = new URLSearchParams({
        format: 'json', formatversion: '2', origin: '*', action: 'parse', page: title, prop: 'text',
        redirects: '1', disableeditsection: '1', disabletoc: '1', variant: 'zh-cn'
    });
    const response = await request(url, signal);
    if (!response.parse?.text) throw new Error('维基文库暂时没有提供这章正文。');
    const template = document.createElement('template');
    template.innerHTML = response.parse.text;
    template.content.querySelectorAll('.mw-editsection, .ws-noexport, .noprint, .navbox, .licenseContainer, .header, .ws-header, .ws-footer, .mw-indicators, .mw-references-wrap, link').forEach(node => node.remove());
    template.innerHTML = safeMarkup(template.innerHTML);
    if (!template.content.textContent.trim()) throw new Error('维基文库暂时没有提供这章正文。');
    return template.innerHTML;
}
