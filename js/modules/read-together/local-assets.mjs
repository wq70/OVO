export const vendor = new URL('../../vendor/reading/', import.meta.url);
export const inLocalFile = location.protocol === 'file:';
const assetsDir = new URL('local-assets/', import.meta.url);

// A file page can load a classic script next to it even when fetch and
// module imports from file URLs are blocked. The generated scripts carry
// bytes only and hand them back through their own script elements.
export function loadLocalAssets(name) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = new URL(name + '.js', assetsDir);
        script.onload = () => {
            const assets = script.readingAssets;
            script.remove();
            if (assets) resolve(assets);
            else reject(new Error('本地阅读工具文件不完整。'));
        };
        script.onerror = () => {
            script.remove();
            reject(new Error('找不到本地阅读工具文件。'));
        };
        document.head.append(script);
    });
}

export function localBytes(base64) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(base64);
    return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

const pdfResourceRoot = 'https://ovo-reading.invalid/pdf/';
let pdfWorker;
let archiveWorker;

async function loadWebPack(name) {
    const first = await loadLocalAssets('web-' + name + '.0');
    const { id, count } = first;
    if (!id || !Number.isInteger(count) || count < 1 || count > 128) throw new Error('阅读工具分包信息无效');
    const parts = [];
    // Bound simultaneous downloads when opening the reader before caching finishes.
    for (let start = 0; start < count; start += 4) {
        await Promise.all(Array.from({ length: Math.min(4, count - start) }, async (_, i) => {
            const index = start + i;
            const part = index ? await loadLocalAssets('web-' + name + '.' + index) : first;
            if (part.id !== id || part.count !== count || part.index !== index || typeof part.text !== 'string') {
                throw new Error('阅读工具文件版本不一致，请刷新后重试');
            }
            parts[index] = part.text;
        }));
    }
    return JSON.parse(parts.join(''));
}

async function localWorker(load, build) {
    const assets = await (inLocalFile ? loadLocalAssets(load) : loadWebPack(load));
    return URL.createObjectURL(new Blob(build(assets), { type: 'text/javascript' }));
}

export function localPdfOptions() {
    pdfWorker ||= localWorker('pdf', assets => {
        const { worker, ...resources } = assets;
        // These redirects run in the PDF worker. The synchronous path is
        // used for embedded image color profiles.
        const redirect = `
            const resources = ${JSON.stringify(resources)};
            function localPdfUrl(url) {
                const address = String(url);
                if (!address.startsWith(${JSON.stringify(pdfResourceRoot)})) return url;
                const name = address.slice(${pdfResourceRoot.length});
                const data = resources[name];
                const type = name.endsWith('.js') ? 'text/javascript'
                    : name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
                return data ? 'data:' + type + ';base64,' + data : url;
            }
            const fetch = (url, options) => globalThis.fetch(localPdfUrl(url), options);
            class XMLHttpRequest extends globalThis.XMLHttpRequest {
                open(method, url, ...options) {
                    return super.open(method, localPdfUrl(url), ...options);
                }
            }
        `;
        return [redirect, localBytes(worker)];
    }).catch(error => { pdfWorker = null; throw error; });
    return pdfWorker.then(workerSrc => ({
        workerSrc,
        cMapUrl: pdfResourceRoot + 'cmaps/',
        standardFontDataUrl: pdfResourceRoot + 'standard_fonts/',
        wasmUrl: pdfResourceRoot + 'wasm/',
        iccUrl: pdfResourceRoot + 'iccs/',
        useWorkerFetch: true
    }));
}

export function localArchiveWorkerUrl() {
    archiveWorker ||= localWorker('archive', ({ worker, wasm }) => [
        `const localArchiveWasm = "data:application/wasm;base64,${wasm}";\n`,
        localBytes(worker)
    ]).catch(error => { archiveWorker = null; throw error; });
    return archiveWorker;
}
