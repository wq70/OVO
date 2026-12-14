import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildBackupPackage, writeDeploymentArchive } from './build-backup-package.mjs';
import { buildLocalReading } from './build-reading-local.mjs';
import {
    bodyHtmlChunks,
    loaderInitScript,
    loaderMountScript,
    phoneHtmlChunks,
    renderChunkScript,
} from './html-chunks.mjs';

const root = path.resolve(import.meta.dirname, '..');

function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function writeIfChanged(relativePath, content) {
    const target = path.join(root, relativePath);
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (current !== content) fs.writeFileSync(target, content, 'utf8');
}

const template = read('src/index.template.html');
const html = template.replace(
    /^[ \t]*<!-- @include (.+?) -->\r?\n/gm,
    (_, includePath) => read(path.join('src', includePath)),
);
writeIfChanged('index.html', html);

const generatedHtmlDirectory = path.join(root, 'js/generated/html');
fs.mkdirSync(generatedHtmlDirectory, { recursive: true });
const generatedHtmlFiles = new Set(['00-init.js', '99-mount.js']);
writeIfChanged('js/generated/html/00-init.js', loaderInitScript);
for (const [name, sources] of phoneHtmlChunks) {
    const output = `${name}.js`;
    generatedHtmlFiles.add(output);
    writeIfChanged(`js/generated/html/${output}`, renderChunkScript('phone', sources.map(source => read(path.join('src', source))).join('')));
}
for (const [name, sources] of bodyHtmlChunks) {
    const output = `${name}.js`;
    generatedHtmlFiles.add(output);
    writeIfChanged(`js/generated/html/${output}`, renderChunkScript('body', sources.map(source => read(path.join('src', source))).join('')));
}
writeIfChanged('js/generated/html/99-mount.js', loaderMountScript);
for (const file of fs.readdirSync(generatedHtmlDirectory)) {
    if (file.endsWith('.js') && !generatedHtmlFiles.has(file)) {
        fs.unlinkSync(path.join(generatedHtmlDirectory, file));
    }
}

const memoryParts = [
    'src/js/modules/memory-table/core.jsfrag',
    'src/js/modules/memory-table/rendering.jsfrag',
    'src/js/modules/memory-table/ai-update.jsfrag',
    'src/js/modules/memory-table/import-export.jsfrag',
    'src/js/modules/memory-table/events-and-api.jsfrag',
];
writeIfChanged('js/modules/memory_table.js', memoryParts.map(read).join(''));

const generatedBundles = [
    ['js/settings/chat-settings.js', [
        'src/js/settings/chat-settings/setup.jsfrag',
        'src/js/settings/chat-settings/theater-helpers.jsfrag',
        'src/js/settings/chat-settings/load.jsfrag',
        'src/js/settings/chat-settings/save.jsfrag',
    ]],
    ['js/modules/avatar_recognition.js', [
        'src/js/modules/avatar-recognition/part-01.jsfrag',
        'src/js/modules/avatar-recognition/part-02.jsfrag',
        'src/js/modules/avatar-recognition/part-03.jsfrag',
    ]],
    ['js/modules/video_call.js', [
        'src/js/modules/video-call/part-01.jsfrag',
        'src/js/modules/video-call/part-02.jsfrag',
        'src/js/modules/video-call/part-03.jsfrag',
    ]],
];
for (const [output, parts] of generatedBundles) {
    writeIfChanged(output, parts.map(read).join(''));
}

function collectRuntimeAssets(directory, relativePrefix = '') {
    const assets = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'src' || entry.name === 'scripts') continue;
        const absolute = path.join(directory, entry.name);
        const relative = path.posix.join(relativePrefix, entry.name);
        if (relative === 'js/modules/read-together/local-assets' || relative === 'js/modules/read-together/local-app.js') continue;
        if (entry.isDirectory()) {
            if (relative === 'js' || relative.startsWith('js/') || relative === 'css' || relative.startsWith('css/')) {
                assets.push(...collectRuntimeAssets(absolute, relative));
            }
            continue;
        }
        if (relative === 'sw.js' || relative === 'sw-assets.js') continue;
        // The two workers and their binary dependencies travel in the web packs.
        if (relative === 'js/vendor/reading/pdf/pdf.worker.min.mjs'
            || relative === 'js/vendor/reading/pdf/wasm/openjpeg_nowasm_fallback.js'
            || relative === 'js/vendor/reading/archive/worker-bundle.js') continue;
        if (relative === 'index.html' || relative === 'wallpaper-recovery.html' || relative === 'manifest.json'
            || /\.(?:js|mjs|css)$/i.test(relative)
            || (relative.startsWith('js/vendor/reading/') && /\.(?:metadata|html)$/i.test(relative))) assets.push(relative);
    }
    return assets.sort();
}

const webReadingParts = await buildLocalReading(root);
writeIfChanged('js/generated/notification-policy.js', read('server/push/notification-policy.js'));
const serviceWorkerAssets = [...collectRuntimeAssets(root), ...webReadingParts, 'tavern-extension/transport.js'].sort();
// Git may normalize Windows CRLF to LF when publishing; both represent the same text asset.
const runtimeText = asset => read(asset).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const runtimeDigest = asset => createHash('sha256')
    .update(/\.(?:wasm|bcmap|pfb|ttf|icc)$/i.test(asset) ? fs.readFileSync(path.join(root, asset)) : runtimeText(asset))
    .digest('hex');
const serviceWorkerIntegrity = Object.fromEntries(serviceWorkerAssets.map(asset => [asset, runtimeDigest(asset)]));
const serviceWorkerVersion = createHash('sha256')
    .update(JSON.stringify(serviceWorkerIntegrity))
    .update(runtimeText('sw.js'))
    .digest('hex')
    .slice(0, 16);
writeIfChanged('sw-assets.js', `self.__OVO_SW_MANIFEST=${JSON.stringify({ version: serviceWorkerVersion, assets: serviceWorkerAssets, integrity: serviceWorkerIntegrity })};\n`);
buildBackupPackage(root);

const backgroundFiles = ['.dockerignore', '.env.example', '.gitignore', 'Dockerfile', 'compose.yaml', 'deploy.sh', 'package.json', 'package-lock.json', 'server.mjs', 'start.mjs', 'setup.mjs', 'api-relay.mjs', 'background.mjs', 'reply-tools.mjs', 'public-background.mjs', 'notification-policy.js', 'location.mjs', 'spotify-relay.mjs'];
writeDeploymentArchive(path.join(root, 'ovo-background-deployment.tar.gz'), 'ovo-background', [
    ...backgroundFiles.map(name => [name, path.join(root, 'server', 'push', name)]),
    ['README.md', path.join(root, 'docs', 'server-background.md')]
]);

console.log('Built compact index.html, local HTML loaders, legacy runtime bundles, and the service-worker asset manifest.');
