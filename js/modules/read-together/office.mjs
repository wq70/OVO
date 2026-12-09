import assets from '../../vendor/reading/office/assets.mjs';
import { inLocalFile, loadLocalAssets, localBytes, vendor } from './local-assets.mjs';

const engineUrl = new URL('office/engine.html', vendor);
const binaries = new URL('bin/', engineUrl);
let loading;
let releaseTimer;

async function unpack(name, { parts, hash, type }) {
    const chunks = await Promise.all(parts.map(async part => {
        if (inLocalFile) {
            const { data } = await loadLocalAssets('office-' + part);
            return localBytes(data);
        }
        const url = new URL(part, binaries);
        url.searchParams.set('v', hash.slice(0, 12));
        const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(240_000) });
        if (!response.ok) throw new Error('文档读取工具下载失败，请联网后重试。');
        return response.arrayBuffer();
    }));
    const compressed = new Blob(chunks);
    const digest = await crypto.subtle.digest('SHA-256', await compressed.arrayBuffer());
    const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== hash) throw new Error('文档读取工具文件不完整，请刷新后重试。');
    const stream = compressed.stream().pipeThrough(new DecompressionStream('gzip'));
    const unpacked = await new Response(stream).arrayBuffer();
    return [name, new Blob([unpacked], { type })];
}

function officeAssets() {
    clearTimeout(releaseTimer);
    loading ||= Promise.all(Object.entries(assets).map(([name, spec]) => unpack(name, spec)))
        .then(entries => Object.fromEntries(entries))
        .catch(error => { loading = null; throw error; });
    return loading;
}

function runConversion(file, assets, onProgress, localEngine) {
    const urls = Object.fromEntries(Object.entries(assets).map(([name, blob]) => [name, URL.createObjectURL(blob)]));
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.setAttribute('aria-hidden', 'true');
    const origin = localEngine ? 'null' : engineUrl.origin;
    if (localEngine) frame.srcdoc = localEngine.replace('src="coop.js"', `src="${urls['coop.js']}"`);
    else frame.src = engineUrl.href;
    const token = crypto.randomUUID?.() || String(Math.random());
    const name = 'document.' + file.name.split('.').at(-1).toLowerCase();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(reject, new Error('文档转换耗时过长，请缩小文件后重试。')), 150_000);
        function finish(callback, value) {
            clearTimeout(timer);
            window.removeEventListener('message', receive);
            frame.remove();
            for (const url of Object.values(urls)) URL.revokeObjectURL(url);
            callback(value);
        }
        async function receive(event) {
            if (event.origin !== origin || event.source !== frame.contentWindow) return;
            if (event.data?.type === 'lo-ready') {
                onProgress?.('正在把文档转换成可翻页的版本');
                try {
                    const bytes = await file.arrayBuffer();
                    frame.contentWindow?.postMessage({
                        type: 'lo-run', id: token, assets: urls, files: [{ name, bytes }],
                        args: ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', '/tmp/out', '/tmp/in/' + name]
                    }, localEngine ? '*' : origin, [bytes]);
                } catch (error) { finish(reject, error); }
            }
            if (event.data?.type === 'lo-done' && event.data.id === token) {
                const output = event.data.files?.find(item => item.name === 'document.pdf');
                if (output?.bytes?.byteLength) finish(resolve, new Blob([output.bytes], { type: 'application/pdf' }));
                else finish(reject, new Error('文档转换失败，文件可能已加密、损坏或使用了旧版布局。'));
            }
        }
        frame.onerror = () => finish(reject, new Error('文档转换页面暂时无法打开。'));
        window.addEventListener('message', receive);
        document.body.append(frame);
    });
}

export async function convertOffice(file, onProgress) {
    if (typeof WebAssembly.Suspending !== 'function' || typeof DecompressionStream !== 'function') {
        throw new Error('当前浏览器无法读取这个文档格式。可在新版 Chrome 或 Edge 打开，或先转成 PDF。');
    }
    onProgress?.(inLocalFile ? '正在加载本地文档读取工具' : '正在准备文档读取工具，首次约需下载 80 MB');
    try {
        const files = await officeAssets();
        if (!inLocalFile) return await runConversion(file, files, onProgress);
        const { engine, coop, soffice, metadata } = await loadLocalAssets('office');
        const scripts = { type: 'text/javascript' };
        return await runConversion(file, {
            ...files,
            'coop.js': new Blob([localBytes(coop)], scripts),
            'soffice.js': new Blob([localBytes(soffice)], scripts),
            'soffice.data.js.metadata': new Blob([localBytes(metadata)], { type: 'application/json' })
        }, onProgress, new TextDecoder().decode(localBytes(engine)));
    }
    finally { releaseTimer = setTimeout(() => { loading = null; }, 30_000); }
}
