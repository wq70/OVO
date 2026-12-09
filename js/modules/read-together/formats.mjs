import DOMPurify from '../../vendor/reading/purify.es.mjs';
import { inLocalFile, localArchiveWorkerUrl, localPdfOptions, vendor } from './local-assets.mjs';

const extensionGroups = {
    text: ['txt', 'md', 'markdown', 'html', 'htm', 'xhtml', 'csv', 'tsv'],
    ebook: ['epub', 'kepub', 'mobi', 'azw', 'azw3', 'prc', 'fb2', 'fbz', 'fb2.zip'],
    document: ['doc', 'docx', 'rtf', 'odt', 'fodt', 'ppt', 'pptx', 'odp', 'xls', 'xlsx', 'ods'],
    scan: ['pdf', 'djvu', 'djv', 'chm'],
    image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'ico', 'jfif'],
    comic: ['cbz', 'cbr', 'cb7', 'cbt'],
    archive: ['zip', 'zipx', 'rar', '7z', 'tar', 'tar.gz', 'tgz', 'tar.bz2', 'tbz', 'tbz2', 'tar.xz', 'txz']
};

const extensions = new Map(Object.entries(extensionGroups).flatMap(([type, values]) => values.map(value => [value, type])));
export const acceptedFiles = [...extensions.keys()].map(value => '.' + value).join(',');
const imageTypes = { jpg: 'jpeg', jfif: 'jpeg', ico: 'x-icon' };
const maxFileSize = 100 * 1024 * 1024;
const maxExpandedSize = 256 * 1024 * 1024;
const maxEntries = 3000;
const sortByName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const loadedScripts = new Map();
const harmlessDataImage = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=]+$/i;

export function extension(name) {
    return String(name).toLowerCase().match(/\.(fb2\.zip|tar\.(?:gz|bz2|xz)|[^.]+)$/)?.[1] || '';
}

function filename(name) {
    return name.split(/[\\/]/).at(-1);
}

function titleOf(name) {
    return filename(name).slice(0, -extension(name).length - 1) || name;
}

function bookField(value) {
    if (typeof value === 'string') return value.trim().slice(0, 280);
    if (Array.isArray(value)) return value.map(bookField).filter(Boolean).join('、').slice(0, 280);
    if (value && typeof value === 'object') return bookField(value.name || value.zh || value['zh-CN'] || value.en || Object.values(value)[0]);
    return '';
}

export function decodeText(bytes) {
    const [first, second] = bytes;
    const encodings = first === 255 && second === 254 ? ['utf-16le']
        : first === 254 && second === 255 ? ['utf-16be']
            : bytes.includes(0) ? [] : ['utf-8', 'gb18030', 'big5', 'windows-1252'];
    for (const encoding of encodings) {
        try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
        catch { /* Continue with the next encoding. */ }
    }
    throw new Error('无法读取文件里的文字。');
}

export function safeMarkup(html) {
    const safe = DOMPurify.sanitize(html, {
        ALLOWED_TAGS: ['p', 'div', 'span', 'br', 'hr', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'b', 'strong', 'em', 'i', 'u', 's', 'del', 'sub', 'sup', 'small', 'ruby', 'rt', 'rp', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'pre', 'code', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'figure', 'figcaption', 'img'],
        ALLOWED_ATTR: ['src', 'alt', 'colspan', 'rowspan', 'scope', 'start', 'dir', 'lang'],
        ALLOWED_URI_REGEXP: /^(?:data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=]+)$/i,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
        FORBID_CONTENTS: ['script', 'style', 'head', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'template'],
        RETURN_DOM_FRAGMENT: true
    });
    for (const image of safe.querySelectorAll('img[src]')) {
        if (!harmlessDataImage.test(image.getAttribute('src'))) image.removeAttribute('src');
    }
    const holder = document.createElement('template');
    holder.content.append(safe);
    return holder.innerHTML;
}

function asDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

async function pictureBlob(blob) {
    if (!blob || blob.size >= 16 * 1024 * 1024) return null;
    if (blob.type.startsWith('image/')) return blob;
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const ascii = String.fromCharCode(...head);
    let mime;
    if (head[0] === 0xff && head[1] === 0xd8) mime = 'jpeg';
    else if (ascii.slice(1, 4) === 'PNG') mime = 'png';
    else if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) mime = 'gif';
    else if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') mime = 'webp';
    return mime ? new Blob([blob], { type: 'image/' + mime }) : null;
}

function plainChapter(text) {
    const body = document.createElement('div');
    for (const paragraph of text.split(/\r?\n/)) {
        const node = document.createElement('p');
        node.textContent = paragraph || '\u00a0';
        body.append(node);
    }
    return body.innerHTML;
}

function splitText(text) {
    const parts = [];
    let title = '';
    let lines = [];
    let chars = 0;
    function append() {
        if (lines.join('').trim()) parts.push({ title: title || `第 ${parts.length + 1} 节`, html: plainChapter(lines.join('\n')) });
        lines = [];
        chars = 0;
    }
    for (const line of text.split(/\r?\n/)) {
        const heading = /^(?:第\s*[\d一二三四五六七八九十百千零〇两]+\s*[章回节卷部]|chapter\s+\d+\b)/i.test(line.trim());
        if ((heading && chars) || chars > 10000) append();
        if (heading) title = line.trim().slice(0, 100);
        else if (!lines.length && parts.length && parts.at(-1).title === title) title = '';
        lines.push(line);
        chars += line.length;
    }
    append();
    return parts;
}

function chapter(title, html) {
    const cleaned = safeMarkup(html);
    const template = document.createElement('template');
    template.innerHTML = cleaned;
    return template.content.textContent.trim() || template.content.querySelector('img') ? { title, html: cleaned } : null;
}

function textual(file, chapters, metadata = {}) {
    const readable = chapters.filter(Boolean);
    if (!readable.length) throw new Error('文件没有可读的正文。');
    return {
        data: {
            title: bookField(metadata.title) || titleOf(file.name), author: bookField(metadata.author),
            kind: 'book', format: extension(file.name), total: readable.length, cover: metadata.cover || null
        },
        body: { type: 'text', chapters: readable }
    };
}

async function csvChapter(text, ext) {
    const separator = ext === 'tsv' ? '\t' : /,/.test(text.split(/\r?\n/, 1)[0]) ? ',' : ';';
    const rows = [];
    let row = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (char === '"' && quoted && text[index + 1] === '"') {
            value += '"';
            index++;
        } else if (char === '"' && (quoted || !value)) {
            quoted = !quoted;
        } else if (!quoted && (char === separator || char === '\n')) {
            row.push(value);
            value = '';
            if (char === '\n') { rows.push(row); row = []; }
        } else if (char !== '\r' || quoted) {
            value += char;
        }
    }
    if (row.length || value) rows.push([...row, value]);
    const chapters = [];
    for (let offset = 0; offset < rows.length; offset += 100) {
        const table = document.createElement('table');
        for (const cells of rows.slice(offset, offset + 100)) {
            const tr = table.insertRow();
            for (const value of cells) tr.insertCell().textContent = value;
        }
        chapters.push(chapter(`第 ${offset + 1}–${Math.min(rows.length, offset + 100)} 行`, table.outerHTML));
    }
    return chapters;
}

async function importText(file, ext) {
    const text = decodeText(new Uint8Array(await file.arrayBuffer()));
    if (ext === 'txt') return textual(file, splitText(text));
    if (ext === 'csv' || ext === 'tsv') return textual(file, await csvChapter(text, ext));
    if (ext === 'md' || ext === 'markdown') {
        const { marked } = await import('../../vendor/reading/marked.esm.js');
        return textual(file, [chapter('正文', marked.parse(text))]);
    }
    return textual(file, [chapter('正文', text)]);
}

function localScript(relative, symbol) {
    if (!loadedScripts.has(relative)) {
        loadedScripts.set(relative, new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = new URL(relative, vendor);
            script.onload = () => globalThis[symbol] ? resolve(globalThis[symbol]) : reject(new Error('文件读取工具没有正确启动。'));
            script.onerror = () => reject(new Error('文件读取工具加载失败。'));
            document.head.append(script);
        }).catch(error => {
            loadedScripts.delete(relative);
            throw error;
        }));
    }
    return loadedScripts.get(relative);
}

async function openZip(file) {
    const { BlobReader, BlobWriter, ZipReader, configure } = await import('../../vendor/reading/ebooks/zip.js');
    configure({ useWebWorkers: false });
    const reader = new ZipReader(new BlobReader(file));
    try {
        const entries = await reader.getEntries();
        if (entries.length > maxEntries || entries.reduce((size, entry) => size + entry.uncompressedSize, 0) > maxExpandedSize) {
            throw new Error('压缩包解开后超过浏览器可处理的大小。');
        }
        return {
            entries: entries.filter(entry => !entry.directory),
            load: (entry, type) => entry.getData(new BlobWriter(type)),
            close: () => reader.close()
        };
    } catch (error) {
        await reader.close();
        throw error;
    }
}

async function withZip(file, callback) {
    const zip = await openZip(file);
    try { return await callback(zip.entries, zip.load); }
    finally { await zip.close(); }
}

async function imageMarkup(doc, getImage) {
    for (const img of doc.querySelectorAll('img')) {
        const src = img.getAttribute('src') || '';
        if (harmlessDataImage.test(src)) continue;
        try {
            const blob = await pictureBlob(await getImage(src));
            const data = blob ? await asDataUrl(blob) : '';
            if (harmlessDataImage.test(data)) { img.setAttribute('src', data); continue; }
        } catch { /* Keep the chapter readable when an illustration is missing. */ }
        img.removeAttribute('src');
    }
    const holder = document.createElement('template');
    holder.content.append(doc.cloneNode(true));
    return holder.innerHTML;
}

export async function openEbook(file, ext = extension(file.name)) {
    if (ext === 'epub' || ext === 'kepub') {
        const { EPUB } = await import('../../vendor/reading/ebooks/epub.js');
        const zip = await openZip(file);
        try {
            const files = new Map(zip.entries.map(entry => [entry.filename, entry]));
            const loadBlob = (name, type) => files.has(name) ? zip.load(files.get(name), type) : null;
            const loadText = async name => (await loadBlob(name))?.text() ?? null;
            const loader = { loadBlob, loadText, getSize: name => files.get(name)?.uncompressedSize || 0 };
            const book = await new EPUB(loader).init();
            return { book, close: async () => { book.destroy(); await zip.close(); } };
        } catch (error) { await zip.close(); throw error; }
    }
    if (['fb2', 'fbz', 'fb2.zip'].includes(ext)) {
        const { makeFB2 } = await import('../../vendor/reading/ebooks/fb2.js');
        const importFB2 = async blob => {
            const source = decodeText(new Uint8Array(await blob.arrayBuffer()));
            return makeFB2(new Blob([source], { type: 'application/xml' }));
        };
        const book = ext === 'fb2' ? await importFB2(file) : await withZip(file, (entries, load) => {
            const entry = entries.find(item => extension(item.filename) === 'fb2');
            if (!entry) throw new Error('压缩包里没有 FB2 电子书。');
            return load(entry).then(importFB2);
        });
        return { book, close: () => book.destroy?.() };
    }
    const [{ MOBI }, { unzlibSync }] = await Promise.all([
        import('../../vendor/reading/ebooks/mobi.js'), import('../../vendor/reading/ebooks/fflate.js')
    ]);
    const book = await new MOBI({ unzlib: unzlibSync }).open(file);
    return { book, close: () => book.destroy?.() };
}

export async function ebookPage(book, index) {
    const section = book.sections[index];
    const url = await section.load();
    try {
        if (!String(url).startsWith('blob:')) throw new Error('无法读取这个电子书章节。');
        const template = document.createElement('template');
        template.innerHTML = await (await fetch(url)).text();
        const doc = template.content;
        const title = doc.querySelector('h1, h2, h3, title')?.textContent.trim() || `第 ${index + 1} 节`;
        const html = await imageMarkup(doc, src => src.startsWith('blob:') ? fetch(src).then(response => response.blob()) : null);
        return { title, html: safeMarkup(html) };
    } finally { section.unload?.(); }
}

async function importEbook(file, ext) {
    const { book, close } = await openEbook(file, ext);
    try {
        if (!book.sections.length) throw new Error('电子书没有可读的章节。');
        if (book.sections.length > maxEntries) throw new Error('这本书的章节数超过浏览器处理上限。');
        const chapters = book.sections.map((_, index) => ({ title: `第 ${index + 1} 节` }));
        async function addTitles(items) {
            for (const item of items || []) {
                if (item.href) {
                    try {
                        const index = book.splitTOCHref?.(item.href)?.[0] ?? (await book.resolveHref?.(item.href))?.index;
                        if (chapters[index] && item.label) chapters[index].title = item.label;
                    } catch { /* A malformed link does not prevent reading other chapters. */ }
                }
                if (item.subitems?.length) await addTitles(item.subitems);
            }
        }
        await addTitles(book.toc);
        const cover = await pictureBlob(await book.getCover?.());
        const metadata = book.metadata || {};
        return {
            data: {
                title: bookField(metadata.title) || titleOf(file.name), author: bookField(metadata.author),
                kind: 'book', format: ext, total: chapters.length,
                cover: cover?.type.startsWith('image/') && cover.size < 8 * 1024 * 1024 ? cover : null
            },
            body: { type: 'ebook', blob: file, chapters }
        };
    } finally { await close(); }
}

export async function openPdf(blob) {
    const pdf = await import('../../vendor/reading/pdf/pdf.min.mjs');
    const local = inLocalFile ? await localPdfOptions() : null;
    const { workerSrc, ...resources } = local || {
        workerSrc: new URL('pdf/pdf.worker.min.mjs', vendor).href,
        cMapUrl: new URL('pdf/cmaps/', vendor).href, standardFontDataUrl: new URL('pdf/standard_fonts/', vendor).href,
        wasmUrl: new URL('pdf/wasm/', vendor).href, iccUrl: new URL('pdf/iccs/', vendor).href
    };
    pdf.GlobalWorkerOptions.workerSrc = workerSrc;
    const task = pdf.getDocument({
        data: new Uint8Array(await blob.arrayBuffer()),
        ...resources, cMapPacked: true,
        isEvalSupported: false, enableXfa: false
    });
    try { return await task.promise; }
    catch (error) { await task.destroy(); throw error; }
}

export async function openDjvu(blob) {
    const djvu = await localScript('djvu/djvu.js', 'DjVu');
    const worker = new djvu.Worker();
    try {
        await worker.createDocument(await blob.arrayBuffer());
        return worker;
    } catch (error) {
        worker.terminate();
        throw error;
    }
}

async function scanned(file, blob, type) {
    let total;
    let metadata = {};
    if (type === 'pdf') {
        const pdf = await openPdf(blob);
        try {
            total = pdf.numPages;
            metadata = (await pdf.getMetadata().catch(() => null))?.info || {};
        } finally { await pdf.destroy(); }
    } else {
        const djvu = await openDjvu(blob);
        try { total = await djvu.doc.getPagesQuantity().run(); }
        finally { djvu.terminate(); }
    }
    if (!total) throw new Error('文件没有可读的页。');
    return {
        data: { title: bookField(metadata.Title) || titleOf(file.name), author: bookField(metadata.Author), kind: 'book', format: extension(file.name), total },
        body: { type, blob }
    };
}

async function importChm(file) {
    const { CHMReader } = await import('../../vendor/reading/chm/index.mjs');
    const reader = await CHMReader.open(file, { maxFileSize: 16 * 1024 * 1024 });
    try {
        const chapters = [];
        const pages = [...new Set([reader.getDefaultPage(), ...reader.listFiles().filter(path => /\.x?html?$/i.test(path))].filter(path => path && reader.exists(path)))];
        if (pages.length > maxEntries) throw new Error('电子手册包含的页面太多。');
        for (const path of pages) {
            const template = document.createElement('template');
            template.innerHTML = reader.readHTML(path);
            const doc = template.content;
            const html = await imageMarkup(doc, src => {
                const url = new URL(src, 'https://chm.invalid/' + path.replace(/^\//, ''));
                if (url.origin !== 'https://chm.invalid' || !extensionGroups.image.includes(extension(url.pathname))) return null;
                const imagePath = decodeURIComponent(url.pathname);
                return reader.exists(imagePath) ? new Blob([reader.readFile(imagePath)], { type: reader.getMimeType(imagePath) }) : null;
            });
            chapters.push(chapter(doc.querySelector('title')?.textContent || filename(path), html));
        }
        return textual(file, chapters, reader.getMetadata());
    } finally { reader.close(); }
}

async function extractArchive(file) {
    const ext = extension(file.name);
    if (ext === 'zip' || ext === 'cbz') {
        return withZip(file, async (entries, load) => {
            const found = [];
            for (const entry of entries.filter(item => usefulArchiveEntry(item.filename))) {
                found.push({ name: entry.filename, blob: await load(entry) });
            }
            return found;
        });
    }
    const { wrap, proxy } = await import('../../vendor/reading/archive/comlink.mjs');
    const worker = inLocalFile ? new Worker(await localArchiveWorkerUrl())
        : new Worker(new URL('archive/worker-bundle.js', vendor), { type: 'module' });
    const remote = wrap(worker);
    let timeout;
    const watchdog = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('解压超时，请拆成较小的压缩包。')), 60_000);
        worker.onerror = () => reject(new Error('压缩包读取工具启动失败。'));
    });
    async function unpack() {
        let ready;
        const started = new Promise(resolve => { ready = resolve; });
        const archive = await new remote(proxy(ready));
        await started;
        await new Promise((resolve, reject) => { archive.open(file, proxy(resolve)).catch(reject); });
        if (await archive.hasEncryptedData()) throw new Error('请先解开带密码的压缩包，再导入。');
        const entries = await archive.listFiles();
        if (entries.length > maxEntries || entries.some(entry => !Number.isSafeInteger(entry.size) || entry.size < 0)
            || entries.reduce((size, entry) => size + entry.size, 0) > maxExpandedSize) {
            throw new Error('压缩包解开后超过浏览器可处理的大小。');
        }
        const found = [];
        for (const entry of entries.filter(item => item.type === 'FILE' && usefulArchiveEntry(item.path))) {
            const extracted = await archive.extractSingleFile(entry.path);
            if (extracted?.fileData) found.push({ name: entry.path, blob: new Blob([extracted.fileData]) });
        }
        return found;
    }
    try { return await Promise.race([unpack(), watchdog]); }
    finally { clearTimeout(timeout); worker.terminate(); }
}

function usefulArchiveEntry(name) {
    const kind = extensions.get(extension(name));
    return kind && kind !== 'archive'
        && !name.split(/[\\/]/).some(part => part === '__MACOSX' || part.startsWith('.'));
}

function pictureBook(name, pictures) {
    const pages = pictures.toSorted((a, b) => sortByName.compare(a.name, b.name)).map(item => {
        const ext = extension(item.name);
        return new Blob([item.blob], { type: 'image/' + (imageTypes[ext] || ext) });
    });
    return {
        data: { title: titleOf(name), author: '', format: extension(name), kind: 'comic', total: pages.length, cover: pages[0] },
        body: { type: 'images', pages }
    };
}

export async function importChoices(files) {
    const candidates = [];
    const failed = [];
    const pictures = [];
    for (const file of files) {
        const ext = extension(file.name);
        const kind = extensions.get(ext);
        try {
            if (!file.size) throw new Error('文件是空的。');
            if (file.size > maxFileSize) throw new Error('单个文件超过 100 MB。');
            if (kind === 'archive' || kind === 'comic') {
                const entries = await extractArchive(file);
                const images = entries.filter(entry => extensionGroups.image.includes(extension(entry.name)));
                const documents = entries.filter(entry => !images.includes(entry));
                if (kind === 'comic' || (!documents.length && images.length)) {
                    if (!images.length) throw new Error('包里没有可读的漫画图片。');
                    candidates.push({ name: file.name, prepared: pictureBook(file.name, images) });
                } else {
                    if (!documents.length) throw new Error('压缩包里没有支持的书籍或文档。');
                    candidates.push(...documents.map(entry => ({
                        name: entry.name,
                        file: new File([entry.blob], filename(entry.name))
                    })));
                    if (images.length) candidates.push({
                        name: `${file.name} · 图片图册`, prepared: pictureBook(file.name, images)
                    });
                }
            } else if (kind === 'image') {
                pictures.push({ name: file.name, blob: file });
            } else {
                if (!kind && ext !== 'chm') throw new Error('暂时无法读取这个文件格式。');
                candidates.push({ name: file.name, file });
            }
        } catch (error) {
            failed.push(`${file.name}：${error.message}`);
        }
    }
    if (pictures.length) candidates.push({
        name: pictures.length === 1 ? pictures[0].name : `图片图册（${pictures.length} 页）`,
        prepared: pictureBook(pictures.length === 1 ? pictures[0].name : '图片图册.jpg', pictures)
    });
    return { candidates, failed };
}

export async function prepare(candidate, onProgress) {
    if (candidate.prepared) return candidate.prepared;
    const file = candidate.file;
    const ext = extension(file.name);
    const kind = extensions.get(ext);
    if (file.size > maxFileSize) throw new Error('单本书超过 100 MB。');
    if (kind === 'text') return importText(file, ext);
    if (kind === 'ebook') return importEbook(file, ext);
    if (ext === 'pdf' || ext === 'djvu' || ext === 'djv') return scanned(file, file, ext === 'pdf' ? 'pdf' : 'djvu');
    if (ext === 'chm') return importChm(file);
    if (ext === 'docx') {
        const mammoth = await localScript('mammoth.browser.min.js', 'mammoth');
        const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
        return textual(file, [chapter('正文', result.value)]);
    }
    const { convertOffice } = await import('./office.mjs');
    return scanned(file, await convertOffice(file, onProgress), 'pdf');
}
