import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { parse, parseFragment } from 'parse5';
import {
    bodyHtmlChunks,
    loaderInitScript,
    loaderMountScript,
    phoneHtmlChunks,
    renderChunkScript,
} from './html-chunks.mjs';

const root = path.resolve(import.meta.dirname, '..');
const failures = [];

function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function fail(message) {
    failures.push(message);
}

function collectFiles(directory, extension = '.js') {
    const result = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) result.push(...collectFiles(target, extension));
        else if (entry.name.endsWith(extension)) result.push(target);
    }
    return result;
}

function expandTemplate(template) {
    return template.replace(
        /^[ \t]*<!-- @include (.+?) -->\r?\n/gm,
        (_, includePath) => read(path.join('src', includePath)),
    );
}

function collectDocumentInfo(document) {
    const ids = [];
    const scripts = [];
    const styles = [];
    function walk(node) {
        if (node.attrs) {
            const id = node.attrs.find(attr => attr.name === 'id')?.value;
            if (id) ids.push(id);
            if (node.tagName === 'script') {
                const src = node.attrs.find(attr => attr.name === 'src')?.value;
                if (src) scripts.push(src);
            }
            if (node.tagName === 'link') {
                const rel = node.attrs.find(attr => attr.name === 'rel')?.value;
                const href = node.attrs.find(attr => attr.name === 'href')?.value;
                if (rel === 'stylesheet' && href) styles.push(href);
            }
        }
        for (const child of node.childNodes || []) walk(child);
    }
    walk(document);
    return { ids, scripts, styles };
}

function findNodeById(document, targetId) {
    let result = null;
    function walk(node) {
        if (result) return;
        const id = node.attrs?.find(attr => attr.name === 'id')?.value;
        if (id === targetId) {
            result = node;
            return;
        }
        for (const child of node.childNodes || []) walk(child);
    }
    walk(document);
    return result;
}

function nearestScreenId(node) {
    let current = node;
    while (current) {
        if (current.attrs?.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes('screen'))) {
            return current.attrs.find(attr => attr.name === 'id')?.value || '';
        }
        current = current.parentNode;
    }
    return '';
}

function getNonScriptDomSignature(document) {
    const entries = [];
    function walk(node) {
        if (node.tagName === 'script') return;
        if (node.parentNode?.tagName === 'head' && node.tagName === 'link'
            && node.attrs.some(attr => attr.name === 'rel' && attr.value === 'icon')) return;
        if (node.nodeName === '#text') {
            const text = node.value.replace(/\s+/g, ' ').trim();
            if (text) entries.push(`#text:${text}`);
        } else if (node.tagName) {
            const attrs = [...(node.attrs || [])]
                .sort((left, right) => left.name.localeCompare(right.name))
                .map(attr => `${attr.name}=${attr.value}`)
                .join('|');
            entries.push(`${node.tagName}[${attrs}]`);
        }
        for (const child of node.childNodes || []) walk(child);
    }
    walk(document);
    return createHash('sha256').update(entries.join('\n')).digest('hex');
}

const html = read('index.html');
const expectedHtml = expandTemplate(read('src/index.template.html'));
if (html !== expectedHtml) fail('index.html is stale; run npm run build');
const manifest = JSON.parse(read('manifest.json'));
if (manifest.display !== 'standalone') fail(`Expected standalone PWA display mode, found ${manifest.display}`);
if (Buffer.byteLength(html, 'utf8') >= 50 * 1024) {
    fail(`Compact index.html must stay below 50 KB; found ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB`);
}

const phoneMarkup = phoneHtmlChunks
    .flatMap(([, sources]) => sources)
    .map(source => read(path.join('src', source)))
    .join('');
const bodyMarkup = bodyHtmlChunks
    .flatMap(([, sources]) => sources)
    .map(source => read(path.join('src', source)))
    .join('');

const loaderTagPattern = /^[ \t]*<script data-ovo-html-loader src="[^"]+"><\/script>\r?\n/gm;
let logicalHtml = html.replace(loaderTagPattern, '');
logicalHtml = logicalHtml.replace(
    '<div class="phone-screen"></div>',
    `<div class="phone-screen">${phoneMarkup}</div>`,
);
if (!logicalHtml.includes('</body>')) {
    fail('Could not locate </body> in compact index.html');
} else {
    logicalHtml = logicalHtml.replace('</body>', bodyMarkup + '</body>');
}

const parseErrors = [];
const logicalDocument = parse(logicalHtml, {
    sourceCodeLocationInfo: true,
    onParseError: error => parseErrors.push(error),
});
// The legacy page contains one known literal "<" in visible text. Retain it
// during this structural-only change, but do not allow additional occurrences.
const seriousParseErrors = parseErrors.filter(error => ![
    'missing-doctype',
    'non-void-html-element-start-tag-with-trailing-solidus',
    'invalid-first-character-of-tag-name',
].includes(error.code));
if (seriousParseErrors.length) {
    fail(`Logical HTML parser reported ${seriousParseErrors.length} error(s): ${seriousParseErrors.slice(0, 5).map(e => e.code).join(', ')}`);
}
const retainedLegacyTagErrors = parseErrors.filter(error => error.code === 'invalid-first-character-of-tag-name');
if (retainedLegacyTagErrors.length > 1) {
    fail(`Expected at most one retained legacy text parsing issue, found ${retainedLegacyTagErrors.length}`);
}

const logicalInfo = collectDocumentInfo(logicalDocument);

// Check placement before the release comparison removes individual feature additions.
function expectSettingNeighbors(firstId, secondId, level = 'kkt-item') {
    let first = findNodeById(logicalDocument, firstId);
    while (first && level && !first.attrs?.some(a => a.name === 'class' && a.value.split(/\s+/).includes(level))) {
        first = first.parentNode;
    }
    const siblings = first?.parentNode?.childNodes.filter(node => node.tagName) || [];
    const next = siblings[siblings.indexOf(first) + 1];
    if (!next || !findNodeById(next, secondId)) fail(`Expected ${secondId} immediately after ${firstId}`);
}
expectSettingNeighbors('setting-reply-count-enabled', 'setting-reply-count-container');
expectSettingNeighbors('setting-reply-count-container', 'setting-reply-retry');
expectSettingNeighbors('setting-char-sticker-groups-container', 'setting-sticker-smart-match');
expectSettingNeighbors('setting-character-message-reactions', 'setting-poke-enabled');
expectSettingNeighbors('setting-chat-files-enabled', 'setting-link-preview');
expectSettingNeighbors('setting-music-together-invites', 'co-setting-invite', 'kkt-group');
expectSettingNeighbors('setting-group-poll-enabled', 'setting-group-poke-enabled', 'ovo-poll-settings');
expectSettingNeighbors('setting-group-auto-journal-interval', 'setting-group-auto-journal-visual-btn');
expectSettingNeighbors('setting-group-theme-color', 'setting-group-show-timestamp');
expectSettingNeighbors('setting-real-location-enabled', 'setting-weather-hide-location', 'kkt-group');
expectSettingNeighbors('setting-journal-auto-favorite', 'setting-auto-journal-visual-btn');
expectSettingNeighbors('gpt-artist-prompt', 'veo-role', 'kkt-group');
expectSettingNeighbors('image-provider-settings', 'veo-preferences', null);

const protectedDomSignature = 'acf0fdbf6941d00caf66673b3d82e527760cb7bc9fa20ccae76f48ace51ad7c1';
// Preserve the original release structure after excluding only the additive
// role API controls. Existing nodes, attributes and text remain protected.
const momentsMarkup = read('src/html/screens/moments.html');
const momentsTiles = logicalHtml.match(/<div class="menu-item" data-action="moments">/g);
const momentsBack = findNodeById(logicalDocument, 'moments-back-btn');
if (momentsTiles?.length !== 1 || !logicalHtml.includes(momentsMarkup)
    || !findNodeById(logicalDocument, 'moments-screen')
    || nearestScreenId(findNodeById(logicalDocument, 'moments-feed')) !== 'moments-screen'
    || nearestScreenId(momentsBack) !== 'moments-screen'
    || !momentsBack.attrs.some(attr => attr.name === 'data-target' && attr.value === 'more-screen')) {
    fail('The moments tile must open the new feed with a way back to More');
}
const retiredMomentsControls = ['moments-compose-screen', 'moments-post-dialog', 'moments-story-viewer', 'moments-settings-screen', 'moments-controls-screen', 'moments-contacts-screen', 'moments-ai-person-btn', 'moments-batch-generate'];
if (retiredMomentsControls.some(id => logicalInfo.ids.includes(id))
    || logicalInfo.scripts.some(source => ['js/modules/moments-controls.js', 'js/modules/moments.js'].includes(source))) {
    fail('The retired moments interface or controls are still loaded');
}
const relationshipMarkup = read('src/html/screens/character-relationships.html');
const inspectorMarkup = read('src/html/screens/api-call-inspector.html');
const inspectorIds = collectDocumentInfo(parseFragment(inspectorMarkup)).ids;
if (!logicalHtml.includes(inspectorMarkup) || !inspectorIds.includes('api-call-inspector-screen')
    || nearestScreenId(findNodeById(logicalDocument,'api-call-inspector-screen')?.parentNode) === 'api-settings-screen'
    || logicalInfo.ids.includes('token-request-ledger')
    || !logicalInfo.styles.includes('css/tools/api-call-inspector.css')
    || !['api-call-inspector', 'api-call-inspector-ui'].every(name=>logicalInfo.scripts.includes('js/modules/ai/'+name+'.js'))
    || inspectorIds.some(id=>logicalInfo.ids.filter(value=>value===id).length!==1)) {
    fail('Call inspector needs one mounted screen, scripts, styles and no duplicate legacy ledger');
}
const readingMarkup = read('src/html/screens/read-together.html');
const postMarkup = read('src/html/screens/north-pole-post.html');
const postIds = collectDocumentInfo(parseFragment(postMarkup)).ids;
const postEngine = logicalInfo.scripts.indexOf('js/modules/north-pole-post/engine.js');
const postUI = logicalInfo.scripts.indexOf('js/modules/north-pole-post/ui.js');
if (!logicalHtml.includes(postMarkup) || !postIds.includes('north-pole-post-app')
    || nearestScreenId(findNodeById(logicalDocument, 'np-main')) !== 'north-pole-post-app'
    || findNodeById(logicalDocument, 'np-modal')?.tagName !== 'dialog'
    || !logicalInfo.styles.includes('css/modules/north-pole-post.css') || postEngine < 0 || postUI <= postEngine
    || postIds.some(id => logicalInfo.ids.filter(value => value === id).length !== 1)) {
    fail('North Pole Post needs a single screen, a letter dialog and its engine before the UI');
}
const coupleSpaceMarkup = read('src/html/screens/couple-space.html');
const coupleSpaceIds = collectDocumentInfo(parseFragment(coupleSpaceMarkup)).ids;
if (!logicalHtml.includes(coupleSpaceMarkup)
    || !logicalInfo.styles.includes('css/modules/couple-space.css')
    || !logicalInfo.scripts.includes('js/modules/couple-space.js')
    || coupleSpaceIds.some(id => logicalInfo.ids.filter(occurrence => occurrence === id).length !== 1)) {
    fail('Couple space must be mounted once with its own resources');
}
const readingIds = collectDocumentInfo(parseFragment(readingMarkup)).ids;
if (!logicalHtml.includes(readingMarkup)
    || !logicalInfo.styles.includes('css/modules/read-together.css')
    || !logicalInfo.scripts.includes('js/modules/read-together/entry.js')
    || readingIds.some(id => logicalInfo.ids.filter(occurrence => occurrence === id).length !== 1)) {
    fail('The reading shelf and reader must be mounted once with their own resources');
}
const relationshipEntryId = 'character-relationships-entry';
const relationshipIds = [relationshipEntryId, ...collectDocumentInfo(parseFragment(relationshipMarkup)).ids];
const relationshipEntry = findNodeById(logicalDocument, relationshipEntryId);
if (!logicalHtml.includes(relationshipMarkup) || relationshipEntry?.tagName !== 'button'
    || nearestScreenId(relationshipEntry) !== 'chat-settings-screen'
    || !logicalInfo.styles.includes('css/modules/character-relationships.css')
    || !['js/modules/character-relationships.js', 'js/modules/character-relationships-ui.js'].every(source => logicalInfo.scripts.includes(source))
    || relationshipIds.some(id => logicalInfo.ids.filter(occurrence => occurrence === id).length !== 1)) {
    fail('Character relationships must have a unique entry in Chat Settings and a mounted screen with its own resources');
}
// Compare the surrounding application against the same baseline as before.
const protectedDocument = parse(logicalHtml.replace(inspectorMarkup, '')
    .replace(postMarkup, '').replace('<link rel="stylesheet" href="css/modules/north-pole-post.css">', '')
    .replace('<link rel="stylesheet" href="css/tools/api-call-inspector.css">', '')
    .replace('<h3 class="token-diagnostic-heading">自检与模拟</h3>', '<h3 class="token-diagnostic-heading">请求记录</h3><div id="token-request-ledger" class="token-method"></div><h3 class="token-diagnostic-heading">自检与模拟</h3>')
    .replace(momentsMarkup, '').replace(relationshipMarkup, '').replace(readingMarkup, '').replace(coupleSpaceMarkup, '')
    .replace(/<link rel="stylesheet" href="css\/modules\/read-together\.css">/, '')
    .replace(/<link rel="stylesheet" href="css\/modules\/couple-space\.css">/, '')
    .replace(/<link rel="stylesheet" href="css\/modules\/character-relationships\.css">/, '')
    .replace(/<link rel="stylesheet" href="css\/modules\/moments\.css">/, '')
    .replace('data-action="moments"', 'data-menu-placeholder="moments"'));
// Check the private invitation and reader controls before comparing the older, surrounding UI.
const coReadingSettings = ['co-setting-invite','co-setting-memory','co-prompt-invite','co-prompt-memory'];
const coReadingControls = ['recent','style','preferences','latest','bar','partner','notes','reader-style','menu','float','bubble','avatar','selection','progress'].map(name => 'co-' + name);
const coReadingEntry = findNodeById(protectedDocument, 'co-invite-chat');
const coReadingGroup = findNodeById(protectedDocument, 'setting-tab-ext')?.childNodes.find(node =>
    node.attrs?.some(a => a.name === 'class' && a.value.split(/\s+/).includes('co-settings')));
const coReadingScripts = ['prompts.js','chat.js','entry.js'].map(name => logicalInfo.scripts.indexOf('js/modules/read-together/' + name));
if (coReadingEntry?.tagName !== 'button' || nearestScreenId(coReadingEntry) !== 'chat-room-screen'
    || !coReadingGroup || nearestScreenId(coReadingGroup) !== 'chat-settings-screen'
    || collectDocumentInfo(coReadingGroup).ids.join('|') !== coReadingSettings.join('|')
    || coReadingSettings.slice(0,2).some(id => !findNodeById(coReadingGroup,id)?.attrs.some(a => a.name === 'type' && a.value === 'checkbox'))
    || coReadingSettings.slice(2).some(id => findNodeById(coReadingGroup,id)?.tagName !== 'button')
    || coReadingControls.some((id,i) => nearestScreenId(findNodeById(logicalDocument,id)) !== (i < 4 ? 'read-together-app' : 'reading-reader-screen'))
    || coReadingScripts.some((index,i) => index < 0 || (i > 0 && index <= coReadingScripts[i-1]))) {
    fail('Co-reading requires the two private chat switches and prompt editors, shelf preferences and reader controls');
} else {
    for (const entry of [coReadingEntry, coReadingGroup]) entry.parentNode.childNodes = entry.parentNode.childNodes.filter(node => node !== entry);
}
const protectedRelationshipEntry = findNodeById(protectedDocument, relationshipEntryId);
if (protectedRelationshipEntry) {
    const parent = protectedRelationshipEntry.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== protectedRelationshipEntry);
}
const mainApiTestIds = [
    'api-main-model-row', 'api-main-test-open', 'api-main-test-dialog', 'api-main-test-title',
    'api-main-test-warning', 'api-main-test-prompt', 'api-main-test-status', 'api-main-test-result',
    'api-main-test-result-title', 'api-main-test-explanation', 'api-main-test-output', 'api-main-test-raw',
    'api-main-test-raw-output', 'api-main-test-close', 'api-main-test-confirm',
];
const mainApiTestDialog = findNodeById(protectedDocument, 'api-main-test-dialog');
const mainApiTestRow = findNodeById(protectedDocument, 'api-main-model-row');
const mainApiTestButton = mainApiTestRow && findNodeById(mainApiTestRow, 'api-main-test-open');
if (mainApiTestDialog?.tagName === 'dialog' && nearestScreenId(mainApiTestDialog) === 'api-settings-screen'
    && mainApiTestButton?.tagName === 'button' && nearestScreenId(mainApiTestButton) === 'api-settings-screen'
    && findNodeById(mainApiTestRow, 'api-model')) {
    for (const addition of [mainApiTestDialog, mainApiTestButton]) {
        const parent = addition.parentNode;
        parent.childNodes.splice(parent.childNodes.indexOf(addition), 1);
    }
    mainApiTestRow.attrs = mainApiTestRow.attrs.filter(attr => attr.name !== 'id');
} else {
    fail('Main API test dialog or model-row entry is missing');
}
// The workspace already contained other in-progress changes when this task
// began. This exact signature was checked against the saved, pre-edit sources.
const preexistingWorkspaceDomSignature = 'b6ab0e44a74d0842ed412bfa5a514b9d7f0c1261eeb173c4461b9abecc04f4f2';
// Authorized settings layout changes and search controls.
const settingsRedesignDomSignature = '06b1f4106a16cce7c686e8cf26d3358acec02931119b336205e78e776aa3a989';
const worldBookRedesignDomSignature = 'abcb7f09dcae53b83cb14a3a4dff2c1356cc91da5bb9065aafb1bebb4690588e';
function restoreLayoutNode(node, markup) {
    const nodeId = node.attrs?.find(attr => attr.name === 'id')?.value;
    const replacement = findNodeById(parse(markup), nodeId);
    if (!replacement || !node.parentNode) { fail('Cannot restore the layout baseline: ' + nodeId); return; }
    const parent = node.parentNode;
    parent.childNodes[parent.childNodes.indexOf(node)] = replacement;
    replacement.parentNode = parent;
}
function omitRoleApiAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const attr = name => child.attrs?.find(item => item.name === name)?.value;
        const id = attr('id');
        if (id === 'role-api-modal') return false;
        if (attr('data-role-api-open')) return false;
        if (attr('class')?.split(/\s+/).includes('role-api-toolbar')) return false;
        omitRoleApiAdditions(child);
        return true;
    });
}
omitRoleApiAdditions(protectedDocument);
// Restore the retired image selector only for comparison with the release baseline.
const nodeStreamRow = findNodeById(protectedDocument, 'api-node-stream')?.parentNode;
if (nodeStreamRow?.parentNode) {
    const options = [
        ['', '未选择'], ['openai_data_url', 'OpenAI Data URL'], ['anthropic_base64', 'Anthropic Base64'],
        ['gemini_inline', 'Gemini Inline Data'], ['url', '仅 URL'], ['description', '仅图片描述'], ['reject', '不发送图片']
    ].map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
    const [imageModeRow] = parseFragment(`<label class="kkt-item api-node-edit-row"><span class="kkt-item-label">图片发送</span><select id="api-node-image-mode">${options}</select></label>`).childNodes;
    const parent = nodeStreamRow.parentNode;
    imageModeRow.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(nodeStreamRow) + 1, 0, imageModeRow);
}
// Exclude only this task's additive NovelAI controls; retain the original release hash.
const novelAiAdditionIds = ["novelai-generation-mode","novelai-quality-preset","novelai-transparent-background","novelai-capability-tip","novelai-studio","nai-studio-action","nai-studio-prompt","nai-studio-text","nai-studio-count","nai-studio-source","nai-studio-upload","nai-studio-clear-source","nai-studio-file","nai-studio-canvas","nai-studio-mask-tools","nai-studio-clear-mask","nai-studio-undo-mask","nai-studio-brush","nai-studio-change","nai-studio-strength","nai-studio-noise","nai-studio-enhance","nai-studio-enhance-scale","nai-studio-mode-tip","nai-studio-run","nai-studio-cancel","nai-studio-status","nai-studio-request","nai-studio-gallery","nai-studio-clear-gallery"];
function omitNovelAiAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const id = child.attrs?.find(a => a.name === 'id')?.value;
        if (id === 'novelai-studio' || id === 'novelai-capability-tip') return false;
        if (child.tagName === 'option' && child.parentNode?.attrs?.some(a => a.name === 'id' && a.value === 'novelai-uc-preset') && child.attrs?.some(a => a.name === 'value' && a.value === '4')) return false;
        const classes = child.attrs?.find(a => a.name === 'class')?.value.split(/\s+/) || [];
        if (classes.includes('kkt-item') && ['novelai-generation-mode', 'novelai-quality-preset', 'novelai-transparent-background'].some(id => findNodeById(child, id))) return false;
        omitNovelAiAdditions(child);
        return true;
    });
}
omitNovelAiAdditions(protectedDocument);
// 只排除授权的状态栏入口，并还原两项提醒文案以比较既有布局。
// 继续使用原保护基线，不接受其他页面的结构变化。
const statusStorageAdditionIds = ['storage-status-open', 'setting-status-storage-open', 'storage-save-status', 'storage-save-retry'];
const onlineStatusControlIds = ['setting-online-status-prompt', 'reset-online-status-btn', 'setting-reset-status-on-new-game'];
function omitStatusStorageAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const id = child.attrs?.find(attr => attr.name === 'id')?.value;
        if (id === 'storage-status-open' || id === 'storage-save-status') return false;
        const classes = child.attrs?.find(attr => attr.name === 'class')?.value.split(/\s+/) || [];
        if (classes.includes('kkt-item')) {
            if (findNodeById(child, 'setting-status-storage-open')) return false;
            if (onlineStatusControlIds.some(controlId => findNodeById(child, controlId))) return false;
            const oldLabel = findNodeById(child, 'setting-status-retention-limit') ? '本地保留状态栏条数'
                : findNodeById(child, 'setting-status-retention-unlimited') ? '不限本地保留条数' : null;
            const label = child.childNodes?.find(item => item.attrs?.some(attr => attr.name === 'class' && attr.value === 'kkt-item-label'));
            if (oldLabel && label) label.childNodes = [{ nodeName: '#text', value: oldLabel, parentNode: label }];
        }
        omitStatusStorageAdditions(child);
        return true;
    });
}
omitStatusStorageAdditions(protectedDocument);
const storageChartAdditionIds = ['storage-chart-panel', 'storage-bar-chart'];
const storageChartPanel = findNodeById(protectedDocument, 'storage-chart-panel');
if (storageChartPanel?.parentNode && nearestScreenId(storageChartPanel) === 'storage-analysis-screen') {
    const parent = storageChartPanel.parentNode;
    const [originalChart] = parseFragment('<div id="storage-chart-container" style="width: 100%; height: 300px; flex-shrink: 0;"></div>').childNodes;
    parent.childNodes[parent.childNodes.indexOf(storageChartPanel)] = originalChart;
    originalChart.parentNode = parent;
}
// Exclude only the authorized additive TTS controls; keep the release baseline
// protecting every old provider, field, preset and unrelated screen.
const privacyAndVoiceIds = [
    'clear-block-history-btn', 'setting-weather-hide-location',
    'setting-tts-language-hint', 'setting-user-tts-language-hint',
    ...['minimax-tts-model', 'minimax-user-tts-model', 'fish-model', 'fish-user-model', 'elevenlabs-model', 'elevenlabs-user-model']
        .flatMap(id => [id + '-row', id + '-custom']),
    ...['volcengine-', 'volcengine-user-'].flatMap(prefix =>
        ['version', 'v3', 'v3-key', 'v3-voice', 'legacy'].map(key => prefix + key))
];
const ttsAdditionIds = ['test-user-tts-btn', ...['elevenlabs-', 'elevenlabs-user-'].flatMap(prefix =>
    ['tts-config-wrap', 'api-key', 'model', 'load-models', 'voice-id', 'select-voice', 'url', 'tag-mode', 'show-tags'].map(suffix => prefix + suffix)),
    ...['fish-', 'fish-user-'].flatMap(prefix => ['config-wrap', 'api-key', 'model', 'voice-id'].map(suffix => prefix + suffix)),
    'tts-voice-picker-row', 'user-tts-voice-picker-row'];
function omitTtsAdditions(node) {
    const ownId = node.attrs?.find(attr => attr.name === 'id')?.value;
    if (['minimax-group-id', 'minimax-user-group-id'].includes(ownId)) {
        const placeholder = node.attrs?.find(attr => attr.name === 'placeholder');
        if (placeholder) placeholder.value = '输入 GroupId';
    }
    node.childNodes = (node.childNodes || []).filter(child => {
        const id = child.attrs?.find(attr => attr.name === 'id')?.value;
        if (['elevenlabs-tts-config-wrap', 'elevenlabs-user-tts-config-wrap', 'fish-config-wrap', 'fish-user-config-wrap'].includes(id)) return false;
        if (child.attrs?.some(attr => attr.name === 'class' && attr.value === 'api-actions-row') && findNodeById(child, 'test-user-tts-btn')) return false;
        if (child.tagName === 'option') {
            const value = child.attrs?.find(attr => attr.name === 'value')?.value;
            if (['tts-provider', 'user-tts-provider'].includes(ownId) && ['elevenlabs', 'fish'].includes(value)) return false;
            if (['minimax-domain', 'minimax-user-domain'].includes(ownId) && ['api.minimax.cn', 'api.minimax.io'].includes(value)) return false;
            if (['minimax-tts-model', 'minimax-user-tts-model'].includes(ownId) && ['speech-01-hd', 'speech-01-turbo'].includes(value)) return false;
        }
        omitTtsAdditions(child);
        return true;
    });
}
omitTtsAdditions(findNodeById(protectedDocument, 'api-pane-tts'));
// Normalize the two voice disclosures while keeping their original form fields protected.
for (const [rowId, title, description, user] of [
    ['tts-voice-picker-row', '语音设置', '通话时的语音合成设置', false],
    ['user-tts-voice-picker-row', '用户语音设置', '播放「我的」消息时使用的音色', true]
]) {
    const row = findNodeById(protectedDocument, rowId);
    const parent = row?.parentNode;
    const isRoleVoiceOptions = !user && parent?.attrs?.some(attr => attr.name === 'id' && attr.value === 'chat-settings-role-voice-options');
    const group = isRoleVoiceOptions ? parent.parentNode : parent;
    const summary = group?.childNodes.find(node => node.tagName === 'summary');
    if (group?.tagName !== 'details' || !summary) {
        fail('Missing chat TTS disclosure: ' + rowId);
        continue;
    }
    row.attrs = row.attrs.filter(attr => attr.name !== 'id');
    group.tagName = group.nodeName = 'div';
    group.attrs.find(attr => attr.name === 'class').value = 'kkt-group';
    if (user) group.attrs.find(attr => attr.name === 'style').value = 'margin-top: 20px; display: none;';
    const header = parseFragment(`<div style="margin-bottom: 15px; padding-top: 5px; padding-left: 8px;">
        <div class="kkt-item-label" style="font-weight: bold; color: var(--primary-color);">${title}</div>
        <p style="font-size: 11px; color: #999; margin: 5px 0 0;">${description}</p>
        ${user ? '<p id="user-voice-incomplete-hint" style="font-size: 11px; color: #e65100; margin: 5px 0 0; display: none;">未配置完全：请选择用户音色并保存</p>' : ''}
    </div>`).childNodes[0];
    group.childNodes[group.childNodes.indexOf(summary)] = header;
    header.parentNode = group;
    if (user) group.childNodes = group.childNodes.filter(node => !node.attrs?.some(attr => attr.name === 'id' && attr.value === 'user-voice-incomplete-hint'));
}
// Restore only the authorized Pomodoro roots; the release hash still protects all other UI.
const pomodoroLayoutBaseline = JSON.parse(read('scripts/fixtures/pomodoro-layout-before.json'));
for (const [id, markup] of Object.entries(pomodoroLayoutBaseline)) {
    const node = findNodeById(protectedDocument, id);
    if (!node) fail('Missing preserved Pomodoro root: ' + id);
    else restoreLayoutNode(node, markup);
}
const pomodoroHistoryNode = findNodeById(protectedDocument, 'pomodoro-history-modal');
if (pomodoroHistoryNode?.parentNode) pomodoroHistoryNode.parentNode.childNodes = pomodoroHistoryNode.parentNode.childNodes.filter(node => node !== pomodoroHistoryNode);
// 只排除本次授权新增的锁脸设置和编辑提示，继续保护全部既有节点。
const faceLockPrefixes = ['setting-face-lock-', 'setting-user-face-lock-'];
for (const prefix of faceLockPrefixes) {
    let faceLockGroup = findNodeById(protectedDocument, prefix + 'enabled');
    while (faceLockGroup && !faceLockGroup.attrs?.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes('face-lock-settings'))) faceLockGroup = faceLockGroup.parentNode;
    if (faceLockGroup?.parentNode) faceLockGroup.parentNode.childNodes = faceLockGroup.parentNode.childNodes.filter(node => node !== faceLockGroup);
    else fail('Missing face lock settings group: ' + prefix);
}
const faceLockEditNote = findNodeById(protectedDocument, 'edit-image-face-lock-note');
if (faceLockEditNote?.parentNode) faceLockEditNote.parentNode.childNodes = faceLockEditNote.parentNode.childNodes.filter(node => node !== faceLockEditNote);
// Exclude only the additive interactive-message editor; the existing dialog stays protected.
const interactiveControls = findNodeById(protectedDocument, 'message-edit-html-controls');
if (interactiveControls?.parentNode) interactiveControls.parentNode.childNodes = interactiveControls.parentNode.childNodes.filter(node => node !== interactiveControls);
else fail('Missing interactive message editor controls');
// Restore only the authorized Magic Room redesign for the release DOM comparison.
const magicRoomBaseline = JSON.parse(read('scripts/fixtures/magic-room-layout-before.json'))['magic-room-screen'];
const magicRoomBefore = findNodeById(parse(magicRoomBaseline), 'magic-room-screen');
const retiredMagicRoomIds = new Set(['magic-room-save-btn', 'sysnotif-sender-name', 'sysnotif-show-avatar', 'sysnotif-in-chat-enabled', 'sysnotif-show-content', 'prompt-studio-preview-character']);
const magicRoomAfter = findNodeById(protectedDocument, 'magic-room-screen');
if (!magicRoomAfter) fail('Missing Magic Room screen');
else {
    function checkMagicRoomControls(node) {
        const id = node.attrs?.find(attr => attr.name === 'id')?.value;
        if (id === 'magic-room-moments-prompts') return;
        if (id && !retiredMagicRoomIds.has(id)) {
            const current = findNodeById(magicRoomAfter, id);
            if (!current || current.tagName !== node.tagName) fail(`Missing or changed Magic Room control: ${id}`);
            else for (const name of ['type', 'accept']) {
                const before = node.attrs.find(attr => attr.name === name)?.value;
                const after = current.attrs.find(attr => attr.name === name)?.value;
                if (before !== after) fail(`Changed Magic Room ${name} contract: ${id}`);
            }
        }
        for (const child of node.childNodes || []) checkMagicRoomControls(child);
    }
    checkMagicRoomControls(magicRoomBefore);
    restoreLayoutNode(magicRoomAfter, magicRoomBaseline);
}
// The music app is an additive screen; existing screens retain their release comparison.
const musicRoot = findNodeById(protectedDocument, 'music-screen');
if (musicRoot?.parentNode) musicRoot.parentNode.childNodes = musicRoot.parentNode.childNodes.filter(node => node !== musicRoot);
else fail('Missing music screen');
function omitMusicStyles(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        if (child.tagName === 'link' && child.attrs?.some(a => a.name === 'href' && a.value === 'css/modules/music.css')) return false;
        omitMusicStyles(child); return true;
    });
}
omitMusicStyles(protectedDocument);
// Only omit the additive profile rows; retain every other setting in the release comparison.
const characterProfileAdditionIds = [
    'setting-user-remark', 'setting-allow-character-remark-update', 'setting-allow-user-remark-update',
    'setting-allow-character-poke-update', 'setting-allow-user-poke-update',
    'setting-user-nickname-enabled', 'setting-user-nickname', 'setting-user-nickname-visible',
    'setting-notify-character-remark-change',
];
function omitCharacterProfileAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const classes = child.attrs?.find(attr => attr.name === 'class')?.value.split(/\s+/) || [];
        if (classes.includes('kkt-item') && characterProfileAdditionIds.some(id => findNodeById(child, id))) return false;
        omitCharacterProfileAdditions(child);
        return true;
    });
}
omitCharacterProfileAdditions(protectedDocument);
// Exclude only the new peek conversation display setting from the release DOM comparison.
const peekConversationDisplayId = 'setting-bilingual-peek-conversation-display';
const peekConversationDisplayRow = findNodeById(protectedDocument, peekConversationDisplayId)?.parentNode;
if (peekConversationDisplayRow?.tagName === 'label' && peekConversationDisplayRow.parentNode) {
    const parent = peekConversationDisplayRow.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== peekConversationDisplayRow);
} else fail('Missing peek conversation display setting row');
// Exclude only the additive chat context settings from the protected DOM comparison.
const peekContextIds = ['peek-chat-context-settings', 'peek-context-title', 'peek-context-limit'];
const peekContextCard = findNodeById(protectedDocument, peekContextIds[0]);
if (peekContextCard?.parentNode && peekContextIds.slice(1).every(id => findNodeById(peekContextCard, id))) {
    const parent = peekContextCard.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== peekContextCard);
} else fail('Missing peek chat context settings');
const peekResponseFormat = findNodeById(protectedDocument, 'peek-response-format');
const peekResponseFormatRow = peekResponseFormat?.parentNode;
if (peekResponseFormat?.tagName === 'select' && peekResponseFormatRow?.parentNode) {
    const parent = peekResponseFormatRow.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== peekResponseFormatRow);
} else fail('Missing peek response format selector');
const forumClassicPromptIds = ['forum-char-alt-classic-row', 'forum-char-alt-classic-prompt', 'forum-char-alt-classic-description'];
const classicPromptRow = findNodeById(protectedDocument, forumClassicPromptIds[0]);
const classicPromptDescription = findNodeById(protectedDocument, forumClassicPromptIds[2]);
if (classicPromptRow?.parentNode && classicPromptDescription?.parentNode === classicPromptRow.parentNode && findNodeById(classicPromptRow, forumClassicPromptIds[1])) {
    const parent = classicPromptRow.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== classicPromptRow && node !== classicPromptDescription);
} else fail('Missing classic forum DM prompt controls');
const forumCustomPromptIds = ['forum-custom-prompt-settings', 'forum-public-custom-prompt', 'forum-private-custom-prompt'];
const forumCustomPromptGroup = findNodeById(protectedDocument, forumCustomPromptIds[0]);
if (forumCustomPromptGroup?.parentNode && forumCustomPromptIds.slice(1).every(id => findNodeById(forumCustomPromptGroup, id)?.tagName === 'textarea')) {
    const parent = forumCustomPromptGroup.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== forumCustomPromptGroup);
} else fail('Missing forum custom prompt fields');
// Normalize the forum's former intensity controls for comparison with the protected baseline.
const autoAdvanceFrequency = findNodeById(protectedDocument, 'forum-proactive-intensity');
const autoAdvanceFrequencyRow = autoAdvanceFrequency?.parentNode?.parentNode;
const retiredForumIntensityIds = ['forum-romance-intensity', 'forum-conflict-intensity'].flatMap(id => [id, `${id}-value`]);
if (autoAdvanceFrequencyRow?.parentNode && retiredForumIntensityIds.every(id => !findNodeById(protectedDocument, id))) {
    const parent = autoAdvanceFrequencyRow.parentNode;
    const legacyRows = [['proactive', '主动互动强度', 50], ['romance', '恋爱剧情倾向', 50], ['conflict', '冲突剧情强度', 35]].map(([kind, label, value]) => {
        const id = `forum-${kind}-intensity`;
        const [row] = parseFragment(`<div class="kkt-item"><div class="kkt-item-label">${label}</div><div class="kkt-item-control forum-range-control"><input type="range" id="${id}" min="0" max="100" value="${value}"><span id="${id}-value">${value}</span></div></div>`).childNodes;
        row.parentNode = parent;
        return row;
    });
    parent.childNodes.splice(parent.childNodes.indexOf(autoAdvanceFrequencyRow), 1, ...legacyRows);
} else fail('Missing forum auto-update frequency or found retired intensity controls');
// Exclude only the user-authorized additive poll controls and their new stylesheet.
// All pre-existing DOM, attributes and text remain compared against the release baseline.
const pollAdditionIds = ['poll-expansion-btn', 'setting-poll-enabled', 'setting-poll-options', 'setting-poll-proactive', 'setting-group-poll-enabled', 'setting-group-poll-options', 'setting-group-poll-proactive'];
function omitPollAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const id = child.attrs?.find(attr => attr.name === 'id')?.value;
        const classes = child.attrs?.find(attr => attr.name === 'class')?.value.split(/\s+/) || [];
        if (id === 'poll-expansion-btn' || classes.includes('ovo-poll-settings')) return false;
        if (child.tagName === 'link' && child.attrs?.some(attr => attr.name === 'href' && attr.value === 'css/modules/polls.css')) return false;
        omitPollAdditions(child);
        return true;
    });
}
omitPollAdditions(protectedDocument);
const chatForwardId = 'setting-chat-forward-enabled';
const chatForwardInput = findNodeById(protectedDocument, chatForwardId);
const chatForwardRow = chatForwardInput?.parentNode?.parentNode?.parentNode;
const chatForwardStyle = protectedDocument.childNodes.find(node => node.tagName === 'html')?.childNodes
    .find(node => node.tagName === 'head')?.childNodes
    .find(node => node.tagName === 'link' && node.attrs?.some(attr => attr.name === 'href' && attr.value === 'css/modules/chat-forward.css'));
if (chatForwardInput?.attrs?.some(attr => attr.name === 'type' && attr.value === 'checkbox')
    && chatForwardRow?.attrs?.some(attr => attr.name === 'class' && attr.value === 'kkt-item') && chatForwardStyle) {
    for (const node of [chatForwardRow, chatForwardStyle]) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
    }
} else fail('Missing chat forward setting or stylesheet');
const messageReactionSettingId = 'setting-character-message-reactions';
const messageReactionInput = findNodeById(protectedDocument, messageReactionSettingId);
const messageReactionRow = messageReactionInput?.parentNode?.parentNode?.parentNode;
if (messageReactionInput?.attrs?.some(attr => attr.name === 'type' && attr.value === 'checkbox')
    && messageReactionRow?.attrs?.some(attr => attr.name === 'class' && attr.value === 'kkt-item')
    && nearestScreenId(messageReactionRow) === 'chat-settings-screen') {
    messageReactionRow.parentNode.childNodes = messageReactionRow.parentNode.childNodes.filter(node => node !== messageReactionRow);
} else fail('Missing private chat message reaction switch');
const tavernBridgeIds = ['ovo-tavern-chat-mode', 'ovo-tavern-chat-entry'];
function omitTavernBridgeAdditions(node) {
    node.childNodes = (node.childNodes || []).filter(child => {
        const attr = name => child.attrs?.find(item => item.name === name)?.value;
        if (tavernBridgeIds.includes(attr('id')) || (child.tagName === 'link' && attr('href') === 'css/modules/tavern-bridge.css')) return false;
        omitTavernBridgeAdditions(child);
        return true;
    });
}
omitTavernBridgeAdditions(protectedDocument);
// Restore only the status-panel controls changed by the history toolbar.
const statusToolbarIds = [
    'status-toolbar', 'status-favorites-filter', 'status-prev-btn', 'status-indicator', 'status-next-btn',
    'status-favorite-btn', 'status-edit-btn', 'status-edit-dialog', 'status-edit-form', 'status-edit-title',
    'status-edit-hint', 'status-edit-content', 'status-edit-error', 'status-edit-cancel', 'status-edit-save',
];
const statusOverlay = findNodeById(protectedDocument, 'char-status-overlay');
const statusToolbar = findNodeById(statusOverlay, 'status-toolbar');
const statusEditDialog = findNodeById(statusOverlay, 'status-edit-dialog');
const statusManageButton = findNodeById(statusOverlay, 'status-manage-btn');
if (statusToolbar?.parentNode === statusOverlay && statusEditDialog?.parentNode === statusOverlay
    && statusManageButton?.parentNode === statusOverlay && findNodeById(statusToolbar, 'close-status-panel-btn')
    && statusToolbarIds.every(id => findNodeById(statusOverlay, id))) {
    const [oldManage, oldClose] = parseFragment('<button class="status-manage-btn" id="status-manage-btn" title="管理"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button><button class="close-status-panel" id="close-status-panel-btn">×</button>').childNodes;
    oldManage.parentNode = oldClose.parentNode = statusOverlay;
    statusOverlay.childNodes = statusOverlay.childNodes.filter(node => node !== statusToolbar);
    statusOverlay.childNodes[statusOverlay.childNodes.indexOf(statusManageButton)] = oldManage;
    statusOverlay.childNodes[statusOverlay.childNodes.indexOf(statusEditDialog)] = oldClose;
} else fail('Missing status history toolbar controls');
// Restore the original Prompt label and omit the new expansion controls for the release comparison.
const cotPromptAdditionIds = ['cot-item-expand-btn', 'cot-prompt-dialog', 'cot-prompt-dialog-title', 'cot-prompt-draft', 'cot-prompt-cancel', 'cot-prompt-apply'];
const cotItemModal = findNodeById(protectedDocument, 'cot-item-edit-modal');
const cotPromptField = findNodeById(cotItemModal, 'cot-item-content')?.parentNode;
const cotPromptHeader = findNodeById(cotItemModal, 'cot-item-expand-btn')?.parentNode;
const cotPromptLabel = cotPromptHeader?.childNodes.find(node => node.tagName === 'label');
const cotPromptDialog = findNodeById(protectedDocument, 'cot-prompt-dialog');
if (cotPromptField && cotPromptHeader?.parentNode === cotPromptField && cotPromptLabel
    && cotPromptDialog?.parentNode === cotItemModal.parentNode) {
    cotPromptLabel.attrs = cotPromptLabel.attrs.filter(attr => attr.name !== 'for' || attr.value !== 'cot-item-content');
    cotPromptLabel.parentNode = cotPromptField;
    cotPromptField.childNodes[cotPromptField.childNodes.indexOf(cotPromptHeader)] = cotPromptLabel;
    cotPromptDialog.parentNode.childNodes = cotPromptDialog.parentNode.childNodes.filter(node => node !== cotPromptDialog);
} else fail('Missing CoT Prompt expansion controls');

// Restore the original image headers for the release comparison while keeping each provider form protected.
const imageProviderOrderIds = ['image-provider-title', 'image-provider-options', 'image-provider-empty', 'image-provider-save-status', 'image-provider-settings'];
const imagePane = findNodeById(protectedDocument, 'api-pane-image');
const imageOrderCard = findNodeById(imagePane, 'image-provider-options')?.parentNode;
const imageProviderWrapper = findNodeById(imagePane, 'image-provider-settings');
const imageCards = imageProviderWrapper?.childNodes.filter(node => node.tagName === 'section') || [];
const imageProviderSwitches = { google: 'google-image-enabled', stability: 'stability-image-enabled', gpt: 'gpt-image-enabled', novelai: 'novelai-enabled' };
const imageTimeoutTip = findNodeById(imagePane, 'global-image-gen-timeout')?.parentNode.parentNode.childNodes
    .find(node => node.attrs?.some(attr => attr.value === 'kkt-item-label'))?.childNodes.find(node => node.tagName === 'span');
if (imageOrderCard?.parentNode === imagePane && imageProviderWrapper?.parentNode === imagePane && imageCards.length === 4 && imageTimeoutTip) {
    imageTimeoutTip.childNodes[0].value = '超过此时间自动终止；设为 0 表示不限制';
    for (const card of imageCards) {
        const provider = card.attrs.find(attr => attr.name === 'data-image-provider')?.value;
        const switchId = imageProviderSwitches[provider];
        const header = card.childNodes.find(node => node.attrs?.some(attr => attr.value === 'api-card-header'));
        if (!switchId || !header) { fail('Missing image provider settings header'); continue; }
        const [label] = parseFragment(`<label class="kkt-switch"><input type="checkbox" id="${switchId}"><span class="kkt-slider"></span></label>`).childNodes;
        label.parentNode = header;
        header.childNodes.push(label);
        card.attrs = card.attrs.filter(attr => !['hidden', 'data-image-provider'].includes(attr.name));
        card.parentNode = imagePane;
    }
    imagePane.childNodes = imagePane.childNodes.flatMap(node => node === imageProviderWrapper ? imageCards : node === imageOrderCard ? [] : [node]);
} else fail('Missing image provider order controls');

// Compare the generation card with the release layout while guarding its collapsed default.
const generationHeading = findNodeById(protectedDocument, 'api-generation-heading');
const generationSummary = generationHeading?.parentNode;
const generationCard = generationSummary?.parentNode;
const generationDescription = generationCard?.childNodes.find(node => node.tagName === 'p');
if (generationCard?.tagName === 'details' && !generationCard.attrs.some(attr => attr.name === 'open')
    && generationCard.childNodes.find(node => node.tagName) === generationSummary
    && generationSummary.tagName === 'summary' && generationDescription) {
    const [headingGroup] = parseFragment('<div></div>').childNodes;
    headingGroup.childNodes = [generationHeading, generationDescription];
    headingGroup.parentNode = generationSummary;
    generationHeading.parentNode = generationDescription.parentNode = headingGroup;
    generationSummary.childNodes[generationSummary.childNodes.indexOf(generationHeading)] = headingGroup;
    generationCard.childNodes = generationCard.childNodes.filter(node => node !== generationDescription);
    generationCard.tagName = generationCard.nodeName = 'section';
    generationSummary.tagName = generationSummary.nodeName = 'div';
} else fail('The generation parameter card must have a summary and start collapsed');

// Restore the retired CoT run mode row for comparison with the release baseline.
const cotNativeEffortRow = findNodeById(protectedDocument, 'cot-native-effort')?.parentNode?.parentNode;
if (cotNativeEffortRow?.parentNode) {
    const [retiredCotRunModeRow] = parseFragment(`
        <div class="kkt-item cot-config-row">
            <div class="kkt-item-label">运行方式<p>未选择时沿用现有思维链行为</p></div>
            <div class="kkt-item-control">
                <select id="cot-run-mode" class="cot-compact-select">
                    <option value="">未选择</option>
                    <option value="direct">直接回复</option>
                    <option value="native">模型原生思考</option>
                    <option value="preset">思维链预设</option>
                    <option value="native_preset">原生思考＋预设</option>
                    <option value="custom">完全自定义</option>
                </select>
            </div>
        </div>`).childNodes.filter(node => node.tagName);
    const parent = cotNativeEffortRow.parentNode;
    retiredCotRunModeRow.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(cotNativeEffortRow), 0, retiredCotRunModeRow);
}

// Restore the retired manual save button only for comparison with the release baseline.
const cotSaveButtonId = 'cot-save-policy-btn';
const cotPolicyStatus = findNodeById(protectedDocument, 'cot-policy-status');
if (cotPolicyStatus?.parentNode && !findNodeById(protectedDocument, cotSaveButtonId)) {
    const [button] = parseFragment(`<button type="button" id="${cotSaveButtonId}" class="btn btn-primary btn-small">保存当前场景设置</button>`).childNodes;
    const parent = cotPolicyStatus.parentNode;
    button.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(cotPolicyStatus), 0, button);
}

// 开启节点弹窗允许新增字数输入和键盘访问属性，其余结构仍与原基线比较。
const nodeConfig = findNodeById(protectedDocument, 'node-config-form');
const nodeWordCount = nodeConfig?.childNodes.find(node =>
    node.tagName === 'fieldset' && node.attrs.some(attr => attr.name === 'name' && attr.value === 'replyWordCount'));
if (!nodeWordCount) fail('Missing node reply word count controls');
else nodeConfig.childNodes = nodeConfig.childNodes.filter(node => node !== nodeWordCount);
for (const [node, addedAttrs] of [
    [nodeConfig?.parentNode, ['role', 'aria-modal', 'aria-labelledby']],
    [findNodeById(protectedDocument, 'node-config-title'), ['tabindex']],
    [findNodeById(protectedDocument, 'node-config-style-wb-display'), ['role', 'tabindex', 'aria-haspopup']]
]) {
    if (node) node.attrs = node.attrs.filter(attr => !addedAttrs.includes(attr.name));
}

const chatFileIds = ['chat-files-btn', 'setting-chat-files-enabled'];
const fileEntry = findNodeById(protectedDocument, chatFileIds[0]);
const fileSettings = findNodeById(protectedDocument, chatFileIds[1])?.parentNode?.parentNode?.parentNode;
const documentHead = protectedDocument.childNodes.find(node => node.tagName === 'html')?.childNodes.find(node => node.tagName === 'head');
const fileStyles = documentHead?.childNodes.find(node => node.tagName === 'link'
    && node.attrs.some(attr => attr.name === 'href' && attr.value === 'css/modules/chat-files.css'));
// Only remove the file row, since forwarding and link settings share its group.
for (const node of [fileEntry, fileSettings, fileStyles]) {
    if (!node?.parentNode) fail('Missing chat attachment controls or stylesheet');
    else node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
}

const journalAutoFavoriteIds = ['setting-journal-auto-favorite', 'setting-journal-auto-favorite-hint'];
const momentsChatSettingIds = ['setting-character-moments-post', 'setting-character-moments-reply'];
const momentsSettingsGroup = findNodeById(protectedDocument, momentsChatSettingIds[0])?.parentNode?.parentNode?.parentNode?.parentNode;
if (!momentsSettingsGroup?.parentNode || nearestScreenId(momentsSettingsGroup) !== 'chat-settings-screen'
    || !findNodeById(momentsSettingsGroup, momentsChatSettingIds[1])) {
    fail('Missing private chat moments switches');
} else {
    const parent = momentsSettingsGroup.parentNode;
    parent.childNodes = parent.childNodes.filter(child => child !== momentsSettingsGroup);
}
const journalAutoFavoriteRow = findNodeById(protectedDocument, journalAutoFavoriteIds[0])?.parentNode?.parentNode?.parentNode;
if (!journalAutoFavoriteRow?.parentNode || nearestScreenId(journalAutoFavoriteRow) !== 'chat-settings-screen') {
    fail('Missing private journal auto-favorite settings row');
} else {
    const parent = journalAutoFavoriteRow.parentNode;
    parent.childNodes = parent.childNodes.filter(child => child !== journalAutoFavoriteRow);
}

// Validate the sticker checker independently, then compare the surrounding page to its existing baseline.
const stickerCheckEntryId = 'menu-check-stickers-btn';
const stickerCheckIds = [stickerCheckEntryId];
const stickerCheckEntry = findNodeById(protectedDocument, stickerCheckEntryId);
const stickerMultiSelect = findNodeById(protectedDocument, 'menu-multi-select-btn');
if (stickerCheckEntry?.tagName !== 'button' || stickerCheckEntry.parentNode !== stickerMultiSelect?.parentNode) {
    fail('Missing sticker checker in the sticker management menu');
} else {
    const parent = stickerCheckEntry.parentNode;
    parent.childNodes = parent.childNodes.filter(child => child !== stickerCheckEntry);
}
for (const [id, suffixes] of [
    ['sticker-check', ['title', 'close', 'setup', 'scope', 'start', 'running', 'count', 'progress', 'network', 'stop',
        'results', 'summary', 'note', 'filter', 'all', 'list', 'again', 'delete']],
    ['sticker-check-confirm', ['question', 'error', 'cancel', 'accept']]
]) {
    const dialog = findNodeById(protectedDocument, id);
    const controls = suffixes.map(name => 'sticker-check-' + name);
    stickerCheckIds.push(id, ...controls);
    if (dialog?.tagName !== 'dialog' || collectDocumentInfo(dialog).ids.join('|') !== [id, ...controls].join('|')
        || !dialog.attrs.some(attr => attr.name === 'aria-labelledby' && attr.value === controls[0])) {
        fail('Missing or misplaced sticker checker controls in #' + id);
        continue;
    }
    const parent = dialog.parentNode;
    parent.childNodes = parent.childNodes.filter(child => child !== dialog);
}

const roleStickerCollectionIds = [
    'setting-role-sticker-collection-enabled', 'setting-role-sticker-collection-empty', 'setting-role-sticker-collection-list'
];
const roleStickerSwitch = findNodeById(protectedDocument, roleStickerCollectionIds[0]);
const roleStickerList = findNodeById(protectedDocument, roleStickerCollectionIds[2]);
const roleStickerSwitchRow = roleStickerSwitch?.parentNode?.parentNode?.parentNode;
const roleStickerDetails = roleStickerList?.parentNode;
if (roleStickerSwitchRow?.attrs?.some(attr => attr.name === 'class' && attr.value === 'kkt-item') &&
    roleStickerDetails?.tagName === 'details' && roleStickerDetails.attrs.some(attr => attr.name === 'class' && attr.value === 'kkt-item role-sticker-collection')) {
    for (const node of [roleStickerSwitchRow, roleStickerDetails]) {
        const parent = node.parentNode;
        parent.childNodes = parent.childNodes.filter(child => child !== node);
    }
} else {
    fail('Missing role sticker collection switch or settings list');
}

const expandedTextEditorIds = [
    'expanded-text-editor', 'expanded-text-editor-title', 'expanded-text-editor-draft',
    'expanded-text-editor-cancel', 'expanded-text-editor-apply'
];
const beautyRoomRoots = ['open-beauty-room', 'open-group-beauty-room', 'ovo-beauty-room', 'ovo-beauty-name'];
const beautyRoomIds = [...beautyRoomRoots, 'ovo-beauty-heading', 'ovo-beauty-tools', 'ovo-beauty-color-title', 'ovo-beauty-name-title'];
const beautyRoomLink = documentHead?.childNodes.find(node => node.tagName === 'link'
    && node.attrs.some(attr => attr.name === 'href' && attr.value === 'css/modules/beauty-room.css'));
for (const node of [...beautyRoomRoots.map(id => findNodeById(protectedDocument, id)), beautyRoomLink]) {
    if (!node?.parentNode) fail('Missing Beauty Room entry, dialog, or stylesheet');
    else node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
}
// Check the new settings before reconstructing the protected layout.
const interactionIds=['setting-link-preview','setting-reply-retry','ovo-link-setting','ovo-retry-setting','expanded-css-undo','reminder-error'];
// Check both new relationship forms independently before comparing the surrounding release layout.
const relationshipFields = ['api-title','api-provider','api-url','api-key','api-model','fetch-models-btn','api-save-btn',
    'api-clear-btn','api-presets-control','api-preset-select','api-apply-preset','api-save-preset','api-manage-presets',
    'api-import-presets','api-export-presets','api-presets-modal','api-presets-list','api-close-modal'];
const relationshipForms = ['relationshipReview','relationshipGeneration'];
for (const name of relationshipForms) {
    const card=findNodeById(protectedDocument,name+'-api-title')?.parentNode?.parentNode?.parentNode;
    if (card?.tagName!=='section' || nearestScreenId(card)!=='api-settings-screen' ||
        collectDocumentInfo(card).ids.join('|')!==relationshipFields.map(field=>name+'-'+field).join('|')) {
        fail('Unexpected relationship model controls: '+name);
    } else card.parentNode.childNodes=card.parentNode.childNodes.filter(child=>child!==card);
}
for (const id of interactionIds) if (!findNodeById(protectedDocument,id)) fail('Missing interaction control: '+id);
const interactionSettings=findNodeById(protectedDocument,'ovo-link-setting');
const retrySettings=findNodeById(protectedDocument,'ovo-retry-setting');
if (!findNodeById(interactionSettings,'setting-link-preview') || !findNodeById(retrySettings,'setting-reply-retry') ||
    nearestScreenId(retrySettings)!=='chat-settings-screen' || findNodeById(interactionSettings,'setting-reply-retry'))
    fail('Link recognition and reply retry must have independent controls in private chat settings');
const interactionStyle=documentHead.childNodes.find(n=>n.attrs?.some(a=>a.name==='href' && a.value==='css/modules/chat-links.css'));
const taskDialog=findNodeById(protectedDocument,'reminder-form-modal');
const taskTabs=findNodeById(protectedDocument,'reminder-tabs');
const taskRow=taskDialog.childNodes?.find(n=>n.tagName==='div')?.childNodes.find(n=>n.childNodes?.some(k=>k.attrs?.some(a=>a.value==='reminder-type-selector')));
const taskSelector=taskRow?.childNodes.find(k=>k.attrs?.some(a=>a.value==='reminder-type-selector'));
if (taskDialog.tagName!=='dialog' || nearestScreenId(interactionSettings)!=='chat-settings-screen') fail('Incorrect settings or shared task dialog');
for (const added of [interactionSettings,retrySettings,interactionStyle,findNodeById(taskDialog,'reminder-error'),
    taskTabs?.childNodes.find(n=>n.attrs?.some(a=>a.name==='data-tab' && a.value==='shared')),
    taskSelector?.childNodes.find(n=>n.attrs?.some(a=>a.name==='data-type' && a.value==='shared'))]) {
    if (!added?.parentNode) fail('Missing shared task, link or retry control');
    else added.parentNode.childNodes=added.parentNode.childNodes.filter(node=>node!==added);
}
taskDialog.tagName=taskDialog.nodeName='div';
taskDialog.attrs=taskDialog.attrs.filter(a=>a.name!=='aria-labelledby');
taskDialog.attrs.push({name:'class',value:'modal-overlay'});
for (const editorId of ['setting-custom-bubble-css','setting-group-custom-bubble-css']) {
    const parent=findNodeById(protectedDocument,editorId)?.parentNode;
    const heading=parent?.childNodes.find(n=>n.childNodes?.some(child=>child.tagName==='button' && child.attrs.some(a=>a.name==='data-expand-textarea' && a.value===editorId)));
    const label=heading?.childNodes.find(n=>n.tagName==='label');
    if (!label) fail('Missing CSS expand button: '+editorId);
    else { parent.childNodes[parent.childNodes.indexOf(heading)]=label; label.parentNode=parent; }
}
for (const [editorId, previousTitle] of [['setting-custom-bubble-css', '气泡 CSS'], ['setting-group-custom-bubble-css', '']]) {
    const editor = findNodeById(protectedDocument, editorId);
    const parent = editor?.parentNode;
    const label = parent?.childNodes.find(node => node.tagName === 'label' && node.attrs.some(attr => attr.name === 'for' && attr.value === editorId));
    const title = label?.childNodes.find(node => node.nodeName === '#text');
    if (title?.value.trim() !== '此聊天 CSS') fail('Missing current chat CSS label: ' + editorId);
    else if (previousTitle) title.value = previousTitle;
    else parent.childNodes = parent.childNodes.filter(node => node !== label);
}
const expandedTextEditor = findNodeById(protectedDocument, expandedTextEditorIds[0]);
if (expandedTextEditor?.tagName === 'dialog' && expandedTextEditor.parentNode) {
    const parent = expandedTextEditor.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== expandedTextEditor);
} else {
    fail('Missing expanded text editor dialog');
}
// Reconstruct the original field headings so the release hash still covers their surroundings.
for (const [id, originalHeading] of [
    ['setting-char-persona', '<div class="kkt-item-label" style="margin-bottom:8px;">角色人设</div>'],
    ['setting-forum-supplement-persona-text', '<div class="kkt-item-label" style="margin-bottom:6px;">已补齐的人设</div>'],
    ['setting-my-persona', '<div class="kkt-item-label" style="margin-bottom:8px;">我的人设</div>'],
    ['setting-group-my-persona', '<div class="kkt-item-label" style="margin-bottom:8px;">我的人设</div>'],
    ['edit-member-persona', '<label for="edit-member-persona">人设</label>'],
    ['create-group-member-persona', '<label for="create-group-member-persona">人设</label>'],
    ['char-persona-input', '<label for="char-persona-input">角色描述</label>'],
    ['mp-persona-input', ''],
    ['mp-panel-input', '<label class="mp-label">专属设定 (附加在通用设定之后)</label>']
]) {
    const field = findNodeById(protectedDocument, id);
    const parent = field?.parentNode;
    const heading = parent?.childNodes.find(node => node.attrs?.some(attr => attr.name === 'class' && attr.value === 'expanded-editor-field-heading'));
    const label = heading?.childNodes.find(node => node.tagName === 'label' && node.attrs.some(attr => attr.name === 'for' && attr.value === id));
    const button = heading?.childNodes.find(node => node.tagName === 'button' && node.attrs.some(attr => attr.name === 'data-expand-textarea' && attr.value === id));
    if (field?.tagName !== 'textarea' || !label || !button) {
        fail('Missing expanded text editor entry: ' + id);
        continue;
    }
    const previousNodes = parseFragment(originalHeading).childNodes;
    for (const node of previousNodes) node.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(heading), 1, ...previousNodes);
}

const chatNarrationIds = [
    'chat-narration-btn', 'chat-narration-dialog', 'chat-narration-title', 'chat-narration-enabled',
    'chat-narration-person-row', 'chat-narration-third-person', 'chat-narration-close'
];
for (const id of ['chat-narration-btn', 'chat-narration-dialog']) {
    const element = findNodeById(protectedDocument, id);
    if (element?.parentNode) element.parentNode.childNodes = element.parentNode.childNodes.filter(child => child !== element);
    else fail('Missing chat narration entry: ' + id);
}

const chatViewIds = ['chat-view-layout-row', 'chat-view-layout', 'chat-view-page-row', 'chat-view-page'];
const layoutRow = findNodeById(protectedDocument, 'chat-view-layout-row');
const pageRow = findNodeById(protectedDocument, 'chat-view-page-row');
const memoryRow = findNodeById(protectedDocument, 'setting-max-memory')?.parentNode?.parentNode;
const chatFeatureRows = memoryRow?.parentNode?.childNodes.filter(node => node.tagName) || [];
const layoutRowIndex = chatFeatureRows.indexOf(layoutRow);
if (!layoutRow || !pageRow || nearestScreenId(layoutRow) !== 'chat-settings-screen'
    || chatFeatureRows[layoutRowIndex - 1] !== memoryRow || chatFeatureRows[layoutRowIndex + 1] !== pageRow
    || findNodeById(layoutRow, 'chat-view-layout')?.tagName !== 'input'
    || findNodeById(pageRow, 'chat-view-page')?.tagName !== 'select') {
    fail('Private chat view controls must follow the memory setting in the same group');
} else {
    memoryRow.parentNode.childNodes = memoryRow.parentNode.childNodes.filter(node => node !== layoutRow && node !== pageRow);
}
if (['chat-view-tabs', 'chat-view-start-offline'].some(id => findNodeById(logicalDocument, id))) {
    fail('Private chat view controls should only appear in Chat Settings');
}

const avatarFrameButtons = ['setting-char-avatar-frame', 'setting-my-avatar-frame'];
const avatarFrameIds = [...avatarFrameButtons, 'ovo-avatar-frame-picker', 'ovo-avatar-frame-title'];
const avatarFramePicker = findNodeById(protectedDocument, 'ovo-avatar-frame-picker');
const momentsAvatarFrameButton = findNodeById(logicalDocument, 'moments-avatar-frame-button');
if (avatarFramePicker?.tagName !== 'dialog' || avatarFramePicker.parentNode?.tagName !== 'body') {
    fail('The shared avatar frame picker must be a top-level dialog');
} else {
    avatarFramePicker.parentNode.childNodes = avatarFramePicker.parentNode.childNodes.filter(node => node !== avatarFramePicker);
}
if (momentsAvatarFrameButton?.tagName !== 'button' || nearestScreenId(momentsAvatarFrameButton) !== 'moments-screen'
    || !momentsAvatarFrameButton.attrs.some(attr => attr.name === 'aria-controls' && attr.value === 'ovo-avatar-frame-picker')
    || momentsAvatarFrameButton.attrs.some(attr => attr.name === 'disabled')) {
    fail('The Moments avatar frame button must open the shared picker');
}
const avatarFrameStylesheet = documentHead?.childNodes.find(node => node.tagName === 'link'
    && node.attrs.some(attr => attr.name === 'href' && attr.value === 'css/modules/avatar-frames.css'));
for (const id of avatarFrameButtons) {
    const node = findNodeById(protectedDocument, id);
    if (node?.tagName !== 'button' || nearestScreenId(node) !== 'chat-settings-screen') {
        fail(`Avatar frame button must belong to private Chat Settings: ${id}`);
    } else {
        node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
    }
}
if (!avatarFrameStylesheet) fail('Missing avatar frame stylesheet');
else documentHead.childNodes = documentHead.childNodes.filter(node => node !== avatarFrameStylesheet);
for (const [id, originalAlt] of [['setting-char-avatar-preview', 'Avatar'], ['setting-my-avatar-preview', null]]) {
    const image = findNodeById(protectedDocument, id);
    const slot = image?.parentNode;
    if (!slot?.attrs?.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes('ovo-avatar-frame'))) {
        fail('Missing frame wrapper for existing avatar: ' + id);
        continue;
    }
    if (originalAlt === null) image.attrs = image.attrs.filter(attr => attr.name !== 'alt');
    else image.attrs.find(attr => attr.name === 'alt').value = originalAlt;
    const parent = slot.parentNode;
    parent.childNodes[parent.childNodes.indexOf(slot)] = image;
    image.parentNode = parent;
}

const locationRetryDialog = findNodeById(protectedDocument, 'location-retry-modal');
const locationAdvancedSettings = findNodeById(protectedDocument, 'location-search-advanced');
const locationSettingsHeading = findNodeById(protectedDocument, 'location-search-heading')?.parentNode;
const locationSettingsNote = locationSettingsHeading?.childNodes.find(node => node.tagName === 'p');
const locationSourceOrder = findNodeById(locationAdvancedSettings || protectedDocument, 'location-search-order-hint');
if (locationRetryDialog?.tagName !== 'dialog' || locationAdvancedSettings?.tagName !== 'details' || !locationSettingsNote || !locationSourceOrder) {
    fail('Location retry dialog or advanced location settings are missing');
} else {
    const retryParent = locationRetryDialog.parentNode;
    retryParent.childNodes = retryParent.childNodes.filter(node => node !== locationRetryDialog);
    const settingsParent = locationAdvancedSettings.parentNode;
    const settings = locationAdvancedSettings.childNodes.filter(node => node.tagName !== 'summary');
    for (const node of settings) node.parentNode = settingsParent;
    settingsParent.childNodes.splice(settingsParent.childNodes.indexOf(locationAdvancedSettings), 1, ...settings);
    locationSettingsNote.childNodes = [{ nodeName: '#text', value: '来源设置适用于此浏览器里的所有聊天。', parentNode: locationSettingsNote }];
    locationSourceOrder.childNodes = [{ nodeName: '#text', value: '从上到下依次查询，查到就停止。', parentNode: locationSourceOrder }];
}

const musicInviteSettingId = 'setting-music-together-invites';
const musicInviteSwitch = findNodeById(protectedDocument, musicInviteSettingId);
const musicInviteGroup = musicInviteSwitch?.parentNode?.parentNode?.parentNode?.parentNode;
if (musicInviteSwitch?.tagName !== 'input' || musicInviteSwitch.attrs.find(attr => attr.name === 'type')?.value !== 'checkbox' ||
        !musicInviteGroup?.attrs?.find(attr => attr.name === 'class')?.value.split(/\s+/).includes('kkt-group')) {
    fail('Expected a private chat setting for role music invitations');
} else {
    const parent = musicInviteGroup.parentNode;
    parent.childNodes = parent.childNodes.filter(node => node !== musicInviteGroup);
}
const chatSearchOpen = findNodeById(protectedDocument, 'chat-settings-search-open');
const chatSearchDialog = findNodeById(protectedDocument, 'chat-settings-search-dialog');
const chatStyleTab = findNodeById(protectedDocument, 'setting-tab-style');
const chatSearchScreen = chatSearchOpen?.parentNode?.parentNode;
if (chatSearchOpen?.tagName !== 'button' || !chatSearchOpen.childNodes.some(node => node.tagName === 'svg') ||
        chatSearchOpen.parentNode.tagName !== 'header' || nearestScreenId(chatSearchOpen) !== 'chat-settings-screen' ||
        chatSearchDialog?.tagName !== 'dialog' || chatSearchDialog.parentNode !== chatSearchScreen || !chatStyleTab) {
    fail('Expected a header search button and dialog in private chat settings');
} else {
    // Restore the previous search markup for the protected DOM comparison.
    const placeholder = parseFragment('<div class="placeholder"></div>').childNodes[0];
    placeholder.parentNode = chatSearchOpen.parentNode;
    const headerNodes = placeholder.parentNode.childNodes;
    headerNodes[headerNodes.indexOf(chatSearchOpen)] = placeholder;
    chatSearchScreen.childNodes = chatSearchScreen.childNodes.filter(node => node !== chatSearchDialog);
    const oldSearch = parseFragment(`<div class="settings-search-bar">
        <div class="chat-style-search-field" role="search" aria-label="聊天美化">
            <span class="centered-select-search-icon" aria-hidden="true"></span>
            <input type="search" id="chat-style-search" class="settings-list-search" placeholder="搜索聊天美化选项" aria-label="搜索聊天美化选项" enterkeyhint="search" autocomplete="off">
            <button type="button" id="chat-style-search-btn">搜索</button>
        </div>
        <p id="chat-style-search-status" class="settings-search-status" role="status" hidden></p>
    </div>`).childNodes[0];
    oldSearch.parentNode = chatStyleTab;
    chatStyleTab.childNodes.unshift(oldSearch);
}
// 单张删除入口默认隐藏，二次确认和全屏预览同级。其余结构继续与旧版逐项对照。
const imageDeleteIds = [
    'delete-full-image-btn', 'delete-image-version-modal', 'delete-image-version-title',
    'delete-image-version-note', 'delete-image-version-cancel', 'delete-image-version-confirm',
];
const fullImageModal = findNodeById(protectedDocument, 'full-image-modal');
const imageDeleteButton = fullImageModal && findNodeById(fullImageModal, imageDeleteIds[0]);
const imageDeletePanel = findNodeById(protectedDocument, imageDeleteIds[1]);
if (imageDeleteButton?.tagName !== 'button' || !imageDeleteButton.attrs.some(attr => attr.name === 'hidden') ||
    !imageDeletePanel || imageDeletePanel.parentNode !== fullImageModal.parentNode ||
    !imageDeleteIds.slice(2).every(id => findNodeById(imageDeletePanel, id))) {
    fail('Missing or misplaced single-image deletion controls');
} else {
    for (const node of [imageDeleteButton, imageDeletePanel]) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
    }
}
// 单独核对私聊图片创作的入口、选项和完整控件列表。旧页面仍按原有结构比较。
const studioIds = ['chat-create-image', 'chat-image-studio', ...[
    'title', 'context', 'close', 'fields', 'upload', 'layout', 'prompt', 'provider', 'notice',
    'preview', 'picture', 'result', 'edit', 'retry', 'status', 'feedback', 'return', 'generate',
    'download', 'send', 'cancel'
].map(key => 'studio-' + key)];
const studioEntry = findNodeById(protectedDocument, studioIds[0]);
const studioDialog = findNodeById(protectedDocument, studioIds[1]);
const studioOptionValues = (node, name) => {
    const value = node.attrs?.find(attr => attr.name === name)?.value;
    return [...(value && node.tagName === 'button' ? [value] : []),
        ...(node.childNodes || []).flatMap(child => studioOptionValues(child, name))];
};
if (studioEntry?.tagName !== 'button' || nearestScreenId(studioEntry) !== 'chat-room-screen'
    || !studioEntry.attrs.some(attr => attr.name === 'aria-controls' && attr.value === studioIds[1])
    || studioEntry.parentNode.childNodes.filter(child => child.tagName)[3] !== studioEntry
    || studioDialog?.tagName !== 'dialog' || studioDialog.attrs.some(attr => attr.name === 'open')
    || collectDocumentInfo(studioDialog).ids.join('|') !== studioIds.slice(1).join('|')
    || studioOptionValues(studioDialog, 'data-subject').join('|') !== 'self|user|both|other'
    || studioOptionValues(studioDialog, 'data-ref').join('|') !== 'self|user'
    || studioOptionValues(studioDialog, 'data-layout').join('|') !== 'self|user|auto'
    || studioOptionValues(studioDialog, 'data-aspect').join('|') !== 'auto|square|portrait|landscape'
    || findNodeById(studioDialog, 'studio-prompt')?.tagName !== 'textarea'
    || findNodeById(studioDialog, 'studio-provider')?.tagName !== 'select'
    || !['generate', 'close', 'edit', 'retry', 'return', 'download', 'send', 'cancel'].every(key =>
        findNodeById(studioDialog, 'studio-' + key)?.tagName === 'button')) {
    fail('Missing or misplaced private image studio controls');
} else {
    for (const node of [studioEntry, studioDialog]) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
    }
}
// Check the shelf controls separately, keeping the existing page structure check intact.
const shelfBatchIds = ['mode', 'all', 'bar', 'count', 'review', 'clear', 'move', 'enable', 'disable', 'export', 'delete',
    'dialog', 'title', 'description', 'list', 'notice', 'backup', 'cancel', 'confirm'].map(key => 'wb-batch-' + key);
const shelfBatchNodes = ['mode', 'all', 'bar', 'dialog'].map(key => findNodeById(protectedDocument, 'wb-batch-' + key));
if (shelfBatchNodes.some((node, index) => node?.tagName !== ['button', 'button', 'footer', 'dialog'][index] ||
    nearestScreenId(node) !== 'world-book-screen') ||
    shelfBatchNodes.flatMap(node => collectDocumentInfo(node).ids).join('|') !== shelfBatchIds.join('|') ||
    !shelfBatchNodes[2].attrs.some(attr => attr.name === 'hidden') ||
    shelfBatchNodes[3].attrs.some(attr => attr.name === 'open')) {
    fail('Missing or misplaced world book shelf batch controls');
} else {
    for (const node of shelfBatchNodes) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter(child => child !== node);
    }
}
const actualDomSignature = getNonScriptDomSignature(protectedDocument);
const wallpaperRedesignDomSignature = '790a7f0c9d9f6ad5099c18df59aca4cb30be46529311fdf5c34d0545b0770d6c';
const worldBookShelfLayoutDomSignature = 'e5588dff6a673a4e94f819e9a10ccc563976c0c4c2a9cfed38ea4085f02635c3';
const groupedWorldBookDomSignature = 'e36a7697440ffe1f4e162b29d4b1406ace949e867a60d9782f6854aa48bc29df';
const cotDefaultOptionsDomSignature = 'd1cd8ce718f64f0026ca662b077d418803a6b870494803b8d24044a6b888b028';
const cotAutomaticPrefillDomSignature = '337ade64aa3ed21f0b7152b68fa305a437e54719aa046ebd65e5364b3ca6fb9e';
const cotPresetGroupsDomSignature = 'e9a9c5f4759a6fa474897b1a39fdb6cf61e20d156e2a5fb7ba30a5b3b12063a1';
const cotSettingsDomSignature = '664103f61817b18e02ab94a290ecdd833d875c6b8ce489109435d28d4fd6a39b';
const worldBookEntryReaderDomSignature = 'c47d68327668ad4cb5c049b44cc1fb6cfa17878e54bb41e431a9dae8f3616373';
const worldBookAuthorDomSignature = 'bacad7fa7682f9d9ad0c28896ad166de430e59d6a6b5e595a58e042baa4a281b';
const worldBookCategorySearchDomSignature = 'c18aba866032f0fedc120847ea765d55644e487db54f2ed5c089850b4dd911fe';
// The night theme adds first-paint colors in the head and replaces inline UI colors with token fallbacks.
const momentsRetirementDomSignature = 'e9ef7113e5faa26ad441d447a59222c9613c59b53d523e9a5693cb2f718ff8c2';
const nightThemeDomSignature = 'ad57849957df4f0965aa4a12c5827a511f97cf3aab0cefdf44c33a95e43d64df';
const locationSharingDomSignature = '79ff27c57f14cf481e18754a8fc64e709fe63cc67873f8b43b66acb67a41fd8a';
const locationProviderSettingsDomSignature = '00316afd741ca1ec5551e00603967a63c9f7bb2eb17d7735408418c6baa626d8';
const locationDirectSettingsDomSignature = '4caa2384db3c676bfbc846b4e225498ba741c461d4fe58b50721a138ed980f01';
const chatSettingsWithoutProfileHeadingsDomSignature = '9ce7946d15bcf722bd541f1784dd3af67f761a52c40d3d7f6b7c79e93b89f2d3';
const mainApiAutosaveDomSignature = '5a444a05ac92b17ac589a5e0e1ad768743b2ed9c42ef4f0fff6c3e994d7dc1f7';
const locationSourcePickerDomSignature = '7ed8a56d855ff6b2b8a6656b8a35113134ccfbe53c4d34bdc8d0caa702d91c18';
const chatStyleSearchDomSignature = 'c84852ee8f3759033791c2eb1c6aac1ead001a11ea863edae6b81104f8bde833';
const chatSettingsDisclosureDomSignature = 'e0d3d47cc9aebc6201397dc25d0549cdf617f43cdf947eae6cd6843298686b9e';
const decemberReleaseIdCounts = new Map([
    // 私聊、群聊和生图设置按用途归组，控件总数不变。
    ['a1bc64b43fc47d7189505dd403bf9104e36684d5adbaac1b6b7683f040bee72f', 2901 + 1 + privacyAndVoiceIds.length],
    // 26 个新增控件：拉黑历史、天气地点隐私、语音模型和语言。
    ['a43286a9401dc1fb1f6b37e3d7bb024d3448b2d32e02d640fc3384fc58ac650b', 2901 + 1 + privacyAndVoiceIds.length],
    // 时间感知总开关和角色选项。保留原有的加强开关。
    ['5d7fab920850c47b6d99f3a28d7ddffeb5c7b92f6a197c504103aedd1ef82bff', 2901 + 1],
    // Dec 13: 15 new controls across image generation, video, birthdays and shop settings.
    // The checker is validated separately. TUT retains two extra wallpaper controls.
    ['4aa9ca2bd98383f52b49e516a27627fd46b04ffbb03b3ce71207894035ebf1e2', 2899 + 1],
    ['46b12e0aba12bfe843e505fc37a9413e34a06a0ed4f46556e026f48b875a2253', 2901 + 1],
    ['58157b3466d04c42debfb6478e1e9dde0399c8e483fd191e4a9b4844a1ba828b', 2873],
    ['dfad15da46fe8b652b97ff3c06d14eafde393d4c8f524fbacb860ee26011e247', 2875],
    // Local page before the sticker checker, including the historical offset for the retired CoT button.
    ['394c980a496f3f8c646a85c0597ac6b524d5607495a6d075aa9d10f1c415f896', 2884 + 1],
]);
if (![protectedDomSignature, preexistingWorkspaceDomSignature, settingsRedesignDomSignature, worldBookRedesignDomSignature, wallpaperRedesignDomSignature, worldBookShelfLayoutDomSignature, groupedWorldBookDomSignature, cotDefaultOptionsDomSignature, cotAutomaticPrefillDomSignature, cotPresetGroupsDomSignature, cotSettingsDomSignature, worldBookEntryReaderDomSignature, worldBookAuthorDomSignature, worldBookCategorySearchDomSignature, nightThemeDomSignature, momentsRetirementDomSignature, locationSharingDomSignature, locationProviderSettingsDomSignature, locationDirectSettingsDomSignature, chatSettingsWithoutProfileHeadingsDomSignature, mainApiAutosaveDomSignature, locationSourcePickerDomSignature, chatStyleSearchDomSignature, chatSettingsDisclosureDomSignature].includes(actualDomSignature) && !decemberReleaseIdCounts.has(actualDomSignature)) {
    fail(`Assembled non-script DOM differs from the protected release structure: ${actualDomSignature}`);
}
const textualIds = [...logicalHtml.replace(inspectorMarkup, '<div id="token-request-ledger"></div>').replace(momentsMarkup, '').replace(relationshipMarkup, '').replace(coupleSpaceMarkup, '').replace(postMarkup, '').matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)]
    .map(match => match[1]).filter(id => id !== relationshipEntryId);
if (textualIds.includes(cotSaveButtonId)) fail('Unexpected manual save button for CoT scene settings');
if (textualIds.filter(id => id === chatForwardId).length !== 1) fail('Expected one chat forward switch');
for (const id of retiredMagicRoomIds) if (textualIds.includes(id)) fail(`Unexpected retired Magic Room control: ${id}`);
for (const id of textualIds) {
    if (/^(?:setting-moments-|magic-moments-|magic-room-(?:tab-|panel-)?moments)/.test(id)) fail('Unexpected moments control outside the moments screens: ' + id);
}
const duplicateIds = [...new Set(textualIds.filter((id, index) => textualIds.indexOf(id) !== index))];
const momentsIds = collectDocumentInfo(parseFragment(momentsMarkup)).ids;
const duplicateMomentsIds = momentsIds.filter(id => logicalInfo.ids.indexOf(id) !== logicalInfo.ids.lastIndexOf(id));
if (duplicateMomentsIds.length) fail('Duplicate moments IDs: ' + [...new Set(duplicateMomentsIds)].join(', '));
const settingsRedesignIds = [
    'bilingual-settings-open', 'bilingual-settings-dialog', 'bilingual-settings-title', 'bilingual-auto-expand-row', 'bilingual-settings-done',
    'world-book-injection-title', 'world-book-keywords-hint', 'role-api-bulk-preview',
    'api-settings-search-status', 'api-model-search-open', 'api-node-model-search-open',
    'api-model-search-dialog', 'api-model-search-title', 'api-model-search-input', 'api-model-search-status', 'api-model-search-results', 'api-model-search-close',
    'chat-settings-search-open', 'chat-settings-search-dialog', 'chat-settings-search-title', 'chat-settings-search-input',
    'chat-settings-search-status', 'chat-settings-search-results', 'chat-settings-search-close', 'status-bar-preset-search', 'chat-appearance-manage-search'
];
for (const id of ['chat-style-search', 'chat-style-search-btn', 'chat-style-search-status']) {
    if (textualIds.includes(id)) fail(`Unexpected retired chat style search control: ${id}`);
}
const retiredApiNodeIds = ['api-node-image-mode', 'api-node-owner-id', 'api-node-role-visibility'];
const retiredCotOptionIds = [
    'cot-advanced-toggle', 'cot-advanced-options', 'cot-trigger-mode', 'cot-trigger-content',
    'cot-prefill-content', 'cot-simulated-prefill-content', 'cot-tag-mode', 'cot-tag-start',
    'cot-tag-end', 'cot-prefill-failure', 'cot-display-mode'
];
const retiredSettingsIds = ['setting-bilingual-style-container', 'cot-run-mode', 'save-btn', ...retiredApiNodeIds, ...retiredCotOptionIds];
for (const id of retiredSettingsIds) if (textualIds.includes(id)) fail(`Unexpected retired settings control: ${id}`);
const retiredMomentsIds = 149;
const faceLockControls = ['enabled', 'reference', 'preview', 'empty', 'change', 'status', 'file', 'source'];
const faceLockAdditionIds = [...faceLockPrefixes.flatMap(prefix => faceLockControls.map(control => prefix + control)), 'edit-image-face-lock-note'];
const interactiveAdditionIds = ['message-edit-html-controls', 'message-edit-html-mode', 'message-edit-html-hint', 'message-edit-draft-hint', 'message-edit-restore-draft', 'message-edit-html-scripts', 'message-edit-html-styles', 'message-edit-html-connect', 'message-edit-html-preview', 'message-edit-html-preview-box', 'message-edit-html-example', 'message-edit-html-import', 'message-edit-html-include-state', 'message-edit-html-export',
    'message-edit-html-resources', 'message-edit-html-resources-title', 'message-edit-html-templates', 'message-edit-html-templates-title',
    'message-edit-html-example-hint', 'message-edit-html-example-status', 'message-edit-html-import-status', 'message-edit-html-export-status'];
const magicRoomAdditionIds = ['magic-room-tab-prompts', 'magic-room-tab-runtime', 'magic-room-panel-prompts', 'magic-room-panel-runtime', 'prompt-studio-mode-items', 'prompt-studio-mode-source'];
magicRoomAdditionIds.push('prompt-studio-preview-scope', 'prompt-studio-preview-target');
magicRoomAdditionIds.push('sysnotif-server-connect', 'sysnotif-server-test', 'sysnotif-server-disconnect', 'sysnotif-server-status');
magicRoomAdditionIds.push('uwu-pip-video', 'uwu-pip-toggle', 'uwu-pip-status');
magicRoomAdditionIds.push('ovo-bg-panel', 'ovo-bg-url', 'ovo-bg-key', 'ovo-bg-chats', 'ovo-bg-connect', 'ovo-bg-subscribe', 'ovo-bg-test', 'ovo-bg-disconnect', 'ovo-bg-status');
magicRoomAdditionIds.push('ovo-bg-open-guide', 'ovo-bg-guide', 'ovo-bg-guide-title', 'ovo-bg-guide-deploy', 'ovo-bg-guide-phone', 'ovo-bg-guide-public');
magicRoomAdditionIds.push('ovo-notify-scope-label', 'ovo-notify-scope-value', 'ovo-notify-scope-picker', 'ovo-notify-picker-title');
for (const id of interactiveAdditionIds) if (!textualIds.includes(id)) fail(`Missing interactive editor ID: ${id}`);
const musicAdditionIds = ['music-screen', 'music-content', 'music-mini', 'music-player', 'music-modal', 'music-sheet', 'music-live', musicInviteSettingId];
for (const id of pollAdditionIds) if (!textualIds.includes(id)) fail(`Missing poll control ID: ${id}`);
const groupedWorldBookIds = ['wb-detail-group', 'wb-detail-flip', 'wb-detail-cover', 'wb-detail-status', 'wb-detail-total',
    'wb-detail-types', 'wb-detail-filters', 'wb-method-group-btn', 'wb-detail-author'];
const worldBookEntryReaderIds = ['wb-entry-list-heading', 'wb-entry-list-count', 'world-book-reader-screen', 'wb-reader-back', 'wb-reader-title',
    'wb-reader-book', 'wb-reader-content', 'wb-editor-book', 'wb-editor-content-label', 'wb-editor-expand', 'world-book-weight-enabled',
    'wb-editor-weight-field', 'wb-expanded-editor', 'wb-expanded-editor-title', 'wb-expanded-draft', 'wb-expanded-cancel',
    'wb-expanded-apply', 'wb-editor-help', 'wb-editor-help-title', 'wb-editor-help-close'];
const retiredWorldBookCategoryIds = ['wb-breadcrumb', 'wb-manage-category-btn', 'world-book-category'];
for (const id of [...groupedWorldBookIds, ...worldBookEntryReaderIds]) {
    if (!textualIds.includes(id)) fail(`Missing worldbook control ID: ${id}`);
}
for (const id of retiredWorldBookCategoryIds) if (textualIds.includes(id)) fail(`Unexpected worldbook category control: ${id}`);
const worldBookRedesignIdDelta = -11 + groupedWorldBookIds.length - 1 + worldBookEntryReaderIds.length - retiredWorldBookCategoryIds.length;
const imageProviderOrderIdDelta = imageProviderOrderIds.length - Object.keys(imageProviderSwitches).length;
const wallpaperRedesignIds = [
    'wp-home-tab', 'wp-chat-tab', 'wp-call-tab', 'wp-panel', 'wp-source-heading', 'wp-link-form',
    'wp-url', 'wp-adjust-heading', 'wp-scale', 'wp-dim', 'wp-crop-editor', 'wp-crop-heading', 'wp-crop-help', 'wp-live-title',
];
const wallpaperRedesignIdDelta = wallpaperRedesignIds.length - 21;
const cotPresetManagerAdditionIds = ['cot-preset-manage-title', 'cot-preset-search', 'cot-new-preset-group-btn'];
for (const id of cotPresetManagerAdditionIds) if (!textualIds.includes(id)) fail(`Missing CoT preset manager ID: ${id}`);
const locationAdditionIds = [
    'setting-real-location-enabled', 'location-search-providers', 'location-search-settings-status', 'location-search-mode', 'location-search-address-row', 'location-search-address',
    'location-search-settings', 'location-search-heading', 'location-search-add', 'location-search-order-hint', 'location-search-address-hint',
    'location-search-picker', 'location-search-picker-title', 'location-search-picker-cancel', 'location-search-picker-options',
    'send-location-title', 'location-device-btn', 'location-device-status', 'location-device-preview',
    'location-detail-modal', 'location-detail-title', 'location-detail-map', 'location-detail-source', 'location-detail-name',
    'location-detail-address', 'location-copy', 'location-app-toggle', 'location-app-options', 'location-copy-status',
    'location-search-advanced', 'location-retry-modal', 'location-retry-title', 'location-retry-form',
    'location-retry-country', 'location-retry-city', 'location-retry-keyword', 'location-retry-status'
];
for (const id of locationAdditionIds) if (!textualIds.includes(id)) fail('Missing location sharing control: ' + id);
const chatSettingsDisclosureIds = [
    'chat-settings-character-birthday', 'chat-settings-character-remark', 'chat-settings-character-timezone',
    'chat-settings-user-birthday', 'chat-settings-user-remark', 'chat-settings-user-timezone',
    'setting-char-timezone-clock', 'setting-char-timezone-note', 'setting-my-timezone-clock', 'setting-my-timezone-note',
    'chat-settings-shopping-options', 'chat-settings-timestamp-options', 'chat-settings-bubble-editor',
    'chat-settings-auto-reply-options', 'chat-settings-role-voice-options', 'chat-settings-avatar-recognition-options',
];
const idsBeforeMessageReactions = textualIds.filter(id => id !== messageReactionSettingId && !momentsChatSettingIds.includes(id));
if (textualIds.length - idsBeforeMessageReactions.length !== 1 + momentsChatSettingIds.length) fail('Expected private chat reaction and moments switches');
// Include the retired CoT save button when comparing with historical ID counts.
const separateControlCount = interactionIds.length + stickerCheckIds.length + imageDeleteIds.length + studioIds.length + shelfBatchIds.length
    + coReadingSettings.length + 1 + relationshipForms.length * relationshipFields.length;
const historicalIdsBeforeMessageReactions = idsBeforeMessageReactions.length + 1 - separateControlCount;
if (historicalIdsBeforeMessageReactions - 1 - readingIds.length - tavernBridgeIds.length - mainApiTestIds.length - beautyRoomIds.length - avatarFrameIds.length - chatNarrationIds.length - chatViewIds.length !== 2636 + novelAiAdditionIds.length + statusStorageAdditionIds.length + storageChartAdditionIds.length + onlineStatusControlIds.length - retiredMomentsIds + ttsAdditionIds.length + 35 + faceLockAdditionIds.length + interactiveAdditionIds.length + magicRoomAdditionIds.length - retiredMagicRoomIds.size + musicAdditionIds.length + characterProfileAdditionIds.length + 1 + peekContextIds.length + 1 + forumClassicPromptIds.length + forumCustomPromptIds.length - retiredForumIntensityIds.length + pollAdditionIds.length + statusToolbarIds.length + cotPromptAdditionIds.length + settingsRedesignIds.length - retiredSettingsIds.length + worldBookRedesignIdDelta + imageProviderOrderIdDelta + wallpaperRedesignIdDelta + cotPresetManagerAdditionIds.length + locationAdditionIds.length + chatFileIds.length + journalAutoFavoriteIds.length + roleStickerCollectionIds.length + expandedTextEditorIds.length + chatSettingsDisclosureIds.length
    && textualIds.length + 1 - separateControlCount - coReadingControls.length !== decemberReleaseIdCounts.get(actualDomSignature)) fail(`Unexpected assembled ID count after authorized additions: ${textualIds.length - separateControlCount}`);
if (duplicateIds.length) fail(`Duplicate assembled IDs: ${duplicateIds.join(', ')}`);

const requiredIds = [
    ...shelfBatchIds,
    'chat-time-switch', 'time-perception-switch', 'setting-char-chat-time',
    ...studioIds,
    ...imageDeleteIds,
    ...stickerCheckIds,
    ...chatViewIds,
    ...chatNarrationIds,
    ...beautyRoomIds,
    ...avatarFrameIds,
    ...tavernBridgeIds,
    ...mainApiTestIds,
    ...chatSettingsDisclosureIds,
    ...expandedTextEditorIds,
    ...roleStickerCollectionIds,
    ...chatFileIds,
    ...momentsChatSettingIds,
    ...journalAutoFavoriteIds,
    ...wallpaperRedesignIds,
    ...imageProviderOrderIds,
    ...settingsRedesignIds,
    'wb-manage-book-btn', 'wb-detail-select-btn', 'wb-dialog-form',
    ...cotPromptAdditionIds,
    ...onlineStatusControlIds,
    ...musicAdditionIds,
    ...magicRoomAdditionIds,
    ...faceLockAdditionIds,
    ...ttsAdditionIds,
    ...privacyAndVoiceIds,
    ...novelAiAdditionIds,
    ...statusStorageAdditionIds,
    ...storageChartAdditionIds,
    'role-api-modal', 'role-api-title', 'role-api-close', 'role-api-body', 'role-api-status', 'role-api-save',
    'home-screen', 'chat-list-screen', 'contacts-screen', 'chat-room-screen',
    'api-settings-screen', 'api-generation-params', 'api-generation-reset-values',
    'api-node-editor-screen', 'api-node-edit-form', 'api-node-generation-mode', 'api-node-generation-params',
    'chat-settings-screen', 'group-settings-screen', 'setting-show-debug-content',
    'setting-journal-newest-first', 'setting-group-journal-newest-first',
    'storage-audit-open', 'storage-audit-modal', 'storage-audit-title', 'storage-audit-close',
    'storage-audit-status', 'storage-audit-results', 'storage-audit-clean',
    'setting-bilingual-language', 'setting-bilingual-global-display', peekConversationDisplayId,
    'setting-auto-expand-translation', 'setting-group-auto-expand-translation',
    'memory-table-screen', 'forum-screen', 'peek-screen', 'node-system-screen',
    'peek-clear-modal', 'peek-clear-real-orders', 'peek-clear-cancel', 'peek-clear-confirm',
    'peek-manage-clear-real-orders',
    'storage-screen', 'mcp-screen', 'mcp-panel', 'mcp-sheet', 'mcp-import-input',
    'keep-alive-auto-wake-enabled', 'keep-alive-use-builtin-btn', 'keep-alive-playback-status',
    'keep-alive-page-status', 'keep-alive-wake-status', 'keep-alive-task-status',
    'setting-follow-up-enabled', 'setting-follow-up-options', 'setting-follow-up-probability',
    'setting-poke-enabled', 'setting-poke-options', 'setting-poke-char-suffix',
    ...characterProfileAdditionIds,
    'setting-group-poke-enabled', 'setting-group-poke-options', 'setting-group-poke-member-btn',
];
for (const id of requiredIds) {
    if (!logicalInfo.ids.includes(id)) fail(`Required assembled UI element is missing: #${id}`);
}
if (logicalInfo.ids.includes('api-node-edit-modal')) {
    fail('The API node editor must not regress to the nested modal structure');
}
if (/\bname\s*=\s*["']api-node-capability["']/i.test(logicalHtml)) {
    fail('The retired API node capability controls must stay removed');
}
const apiNodeEditor = findNodeById(logicalDocument, 'api-node-editor-screen');
const apiNodeForm = findNodeById(logicalDocument, 'api-node-edit-form');
if (apiNodeEditor && nearestScreenId(apiNodeEditor.parentNode)) {
    fail('#api-node-editor-screen must be a top-level screen, not nested inside another screen');
}
if (apiNodeForm && nearestScreenId(apiNodeForm) !== 'api-node-editor-screen') {
    fail('#api-node-edit-form must belong to #api-node-editor-screen');
}

const compactDocument = parse(html);
const compactInfo = collectDocumentInfo(compactDocument);
for (const resource of [...compactInfo.scripts, ...compactInfo.styles]) {
    if (/^(?:https?:)?\/\//.test(resource)) continue;
    const clean = resource.split(/[?#]/, 1)[0];
    if (!fs.existsSync(path.join(root, clean))) fail(`Missing local resource: ${resource}`);
}

const expectedLoaderSources = [
    'js/generated/html/00-init.js',
    ...phoneHtmlChunks.map(([name]) => `js/generated/html/${name}.js`),
    ...bodyHtmlChunks.map(([name]) => `js/generated/html/${name}.js`),
    'js/generated/html/99-mount.js',
];
const actualLoaderSources = compactInfo.scripts.filter(source => source.startsWith('js/generated/html/'));
if (JSON.stringify(actualLoaderSources) !== JSON.stringify(expectedLoaderSources)) {
    fail('HTML loader script order does not match the source fragment order');
}

if (read('js/generated/html/00-init.js') !== loaderInitScript) fail('Generated HTML init loader is stale');
for (const [name, sources] of phoneHtmlChunks) {
    const sourceHtml = sources.map(source => read(path.join('src', source))).join('');
    if (read(`js/generated/html/${name}.js`) !== renderChunkScript('phone', sourceHtml)) {
        fail(`Generated phone HTML loader is stale: ${name}.js`);
    }
}
for (const [name, sources] of bodyHtmlChunks) {
    const sourceHtml = sources.map(source => read(path.join('src', source))).join('');
    if (read(`js/generated/html/${name}.js`) !== renderChunkScript('body', sourceHtml)) {
        fail(`Generated body HTML loader is stale: ${name}.js`);
    }
}
if (read('js/generated/html/99-mount.js') !== loaderMountScript) fail('Generated HTML mount loader is stale');

// Execute the exact generated classic scripts against a minimal DOM contract.
// This validates file://-compatible synchronous ordering without a web server.
const mounted = { phone: '', body: '' };
const sandbox = {
    window: {},
    document: {
        querySelector: selector => selector === '.phone-screen' ? {
            insertAdjacentHTML: (_, value) => { mounted.phone += value; },
        } : null,
        body: {
            insertAdjacentHTML: (_, value) => { mounted.body += value; },
        },
        querySelectorAll: () => [],
    },
};
vm.createContext(sandbox);
for (const source of expectedLoaderSources) {
    vm.runInContext(read(source), sandbox, { filename: source });
}
if (mounted.phone !== phoneMarkup) fail('Synchronous loader did not mount the complete phone HTML in order');
if (mounted.body !== bodyMarkup) fail('Synchronous loader did not mount the complete body HTML in order');
if ('__OVO_HTML_CHUNKS__' in sandbox.window) fail('Synchronous loader did not release its temporary HTML store');

// 用模拟记录检查最终发给模型的两种消息格式，不访问浏览器数据库。
{
    const a = { id: 'a', characterAutoFavoriteEnabled: true };
    const b = { id: 'b', chatTimeMode: 'off' };
    const group = { members: [{ originalCharId: 'a' }, { originalCharId: 'b' }] };
    const context = vm.createContext({ window: {}, db: { characters: [a, b], apiSettings: { timePerceptionEnabled: true } } });
    for (const file of ['js/core/ui-and-content-utils.js', 'js/modules/chat-ai/request-and-stream.js']) {
        vm.runInContext(read(file), context, { filename: file });
    }
    const { enabled } = context.window.OvoChatTime;
    if (!enabled(a)) fail('Existing characters must keep time awareness by default');
    const history = [
        { role: 'system', id: 'msg_visual_timesense_1', content: '[system-display:距离上次聊天已经过去 2天]', timestamp: 1700000000000 },
        { role: 'user', id: 'msg_1700172800000', content: '剧情时间 11:23', timestamp: 1700172800000 },
    ];
    for (const global of [true, false]) {
        context.db.apiSettings.chatTimeEnabled = global;
        for (const [mode, expected] of [['inherit', global], ['on', true], ['off', false]]) {
            a.chatTimeMode = mode;
            if (enabled(a) !== expected || enabled(group) || enabled(group, group.members[0]) !== expected
                || enabled(group, group.members[1])) fail('Time awareness precedence failed for ' + mode);
            for (const format of [context.serializeChatHistoryMessages, context.serializeChatHistoryForGemini]) {
                const request = JSON.stringify(format(a, 'private', history));
                if (!request.includes('剧情时间 11:23') || request.includes('[system: ') !== expected
                    || request.includes('距离上次') !== expected || request.includes('1700172800000') !== expected) {
                    fail('Unexpected time information in ' + format.name + ' for ' + mode);
                }
            }
        }
    }
}

const forbiddenAuthMarkers = [
    'ephone_auth', 'puppy-subscription-api', 'renderLoginOverlay',
    'tryLogin', 'login-overlay',
];
const searchableFiles = [path.join(root, 'index.html'), ...collectFiles(path.join(root, 'js'))];
for (const marker of forbiddenAuthMarkers) {
    if (searchableFiles.some(file => fs.readFileSync(file, 'utf8').includes(marker))) {
        fail(`Removed authentication marker still exists: ${marker}`);
    }
}

for (const file of collectFiles(path.join(root, 'js'))) {
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (check.status !== 0) fail(`JavaScript syntax error in ${path.relative(root, file)}: ${check.stderr.trim()}`);
}

const generatedBundles = [
    ['js/settings/chat-settings.js', [
        'src/js/settings/chat-settings/setup.jsfrag',
        'src/js/settings/chat-settings/theater-helpers.jsfrag',
        'src/js/settings/chat-settings/load.jsfrag',
        'src/js/settings/chat-settings/save.jsfrag',
    ]],
    ['js/modules/memory_table.js', [
        'src/js/modules/memory-table/core.jsfrag',
        'src/js/modules/memory-table/rendering.jsfrag',
        'src/js/modules/memory-table/ai-update.jsfrag',
        'src/js/modules/memory-table/import-export.jsfrag',
        'src/js/modules/memory-table/events-and-api.jsfrag',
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
    if (parts.map(read).join('') !== read(output)) {
        fail(`Generated ${output} does not match its source fragments`);
    }
}

if (failures.length) {
    console.error('\nVerification failed:');
    for (const message of failures) console.error(`- ${message}`);
    process.exit(1);
}

console.log(
    `Verification passed: ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB index, `
    + `${textualIds.length} assembled IDs, ${actualLoaderSources.length} ordered HTML loaders, `
    + `${compactInfo.scripts.length} scripts, ${compactInfo.styles.length} stylesheets.`,
);
