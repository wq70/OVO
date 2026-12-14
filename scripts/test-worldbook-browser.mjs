// Isolated Edge profile and IndexedDB; never opens the user's application database.
// Requires playwright and dexie on NODE_PATH, like the other browser checks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const storage = read('js/data/indexed-db.js');
const saveCode = storage.slice(storage.indexOf('let saveDataPromise'), storage.indexOf('/**', storage.indexOf('const saveData =')));
const imageUtils = read('js/core/ui-and-content-utils.js');
const imageCompressionCode = imageUtils.slice(imageUtils.indexOf('async function compressImage'), imageUtils.indexOf('// 数字补零'));
const theaterHtml = read('src/html/screens/archive-theater.html');
const menus = theaterHtml.slice(theaterHtml.indexOf('<!-- 新建世界书菜单 -->'), theaterHtml.indexOf('<div id="theater-detail-screen"'));
const fixture = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/layout.css"><link rel="stylesheet" href="/css/chat.css">
<link rel="stylesheet" href="/css/settings.css"><link rel="stylesheet" href="/css/modules/worldbook.css">
<style>.screen{animation:none}.modal-overlay:not(.visible){display:none}</style>
<div class="phone-screen">${read('src/html/screens/worldbook.html')}${menus}</div>
<script src="/dexie.js"></script><script>
var db={characters:[],groups:[],worldBooks:[],myStickers:[]}, globalSettingKeys=["worldBookCollections", "worldBookGroups"]; window.globalSettingKeysForBackup=globalSettingKeys;
var currentEditingWorldBookId=null,isWorldBookMultiSelectMode=false,selectedWorldBookIds=new Set();
window.notices=[];window.exports=[];window.failSave=false;
window.showToast=text=>notices.push(text);
window.switchScreen=id=>document.querySelectorAll('.screen').forEach(el=>el.classList.toggle('active',el.id===id));
// Match main.js: the global back handler also sees buttons without a data-target.
document.body.addEventListener('click', event => {
    const back = event.target.closest('.back-btn');
    if (back) switchScreen(back.getAttribute('data-target'));
});
window.OvoFileDownload={save:async(blob,name)=>{exports.push({name,data:JSON.parse(await blob.text())});return true}};
window.dexieDB=new Dexie('worldbook-regression');
var tables={};
for(const name of ['characters','groups','worldBooks','myStickers','naiVibeAssets','naiVibeEncodings','naiVibeGroups']){
 tables[name]='&id';tables['import'+name[0].toUpperCase()+name.slice(1)]='&id';
}
tables.globalSettings='key';tables.importGlobalSettings='key';dexieDB.version(1).stores(tables);
dexieDB.worldBooks.hook('updating',()=>{if(failSave)throw Error('fixture save failure')});
window.reloadFixture=async()=>{for(const key of ['characters','groups','worldBooks','myStickers'])db[key]=await dexieDB[key].toArray();for (const key of globalSettingKeys) db[key]=(await dexieDB.globalSettings.get(key))?.value};
window.filterArchivedNodeMessages=chat=>chat.history || [];
${saveCode}
${imageCompressionCode}
</script><script src="/js/modules/tutorial/backup-and-restore.js"></script>
${['import-export','setup','render'].map(name=>`<script src="/js/modules/worldbook/${name}.js"></script>`).join('')}
<script src="/js/modules/chat-ai/context-and-image.js"></script><script src="/js/group-chat/settings-and-prompt.js"></script>
<script>window.ready=(async()=>{await dexieDB.open();await reloadFixture();setupWorldBookApp();renderWorldBookList();switchScreen('world-book-screen')})();</script></html>`;
const server = http.createServer((req,res)=>{
    const name = decodeURIComponent(req.url.split('?')[0]);
    if(name==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(fixture);return;}
    const target = name==='/dexie.js' ? require.resolve('dexie') : path.resolve(root,'.'+name);
    if(name!=='/dexie.js' && !target.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    try{res.setHeader('Content-Type',target.endsWith('.css')?'text/css':'application/javascript');res.end(fs.readFileSync(target));}
    catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
    browser = await chromium.launch({headless:true,executablePath:process.env.OVO_TEST_CHROMIUM || (process.platform==='win32'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined)});
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',route=>route.abort());
    const origin=`http://127.0.0.1:${server.address().port}`;
    await page.goto(origin);await page.evaluate(()=>ready);
    const books=[
        {id:'a',name:'正常条目',content:'原始正文\n第二行',legacyField:{keep:true}},
        {id:'b',name:'空分类',category:'',content:'空分类正文'},
        {id:'c',name:'空格分类',category:'  ',content:'空格正文'},
        {id:'d',name:'带空格未分类',category:' 未分类 ',content:'带空格正文'},
        {id:'e',name:'空路径分类',category:' / \\ / ',content:'空路径正文'},
        {id:'f',name:'缺失正文'},
        {id:'g',name:'对象正文',content:{text:'不能丢失',length:80}},
        {id:'h',name:'空值正文',category:null,content:null},
        {id:'i',name:'数字分类',category:123,content:'保留数字分类原值'},
        {id:'j',name:'嵌套条目',category:' / 设定 \\ 城市 / ',content:'城市正文'},
        {id:'k',name:'特殊分类',category:'__proto__',content:'特殊名称'},
        {id:'l',name:'<b>字面名称</b>',category:'设定/地区',content:'<img src=x onerror="window.injected=true">',tags:[123,'<标签>']},
        ...Array.from({ length: 12 }, (_, index) => ({
            id: `manual-${String(index + 1).padStart(2, '0')}`, name: '说明', category: `设备手册 ${index + 1}`, content: '操作说明'
        }))
    ];
    const backup={worldBooks:books,characters:[{id:'char',worldBookIds:books.map(b=>b.id),history:[]}],groups:[{id:'group',worldBookIds:['a','g'],history:[]}],myStickers:[]};
    await page.evaluate(async data=>{await stageBackupObject(data,false);await reloadFixture();renderWorldBookList()},backup);
    assert.deepEqual(await page.evaluate(()=>db.worldBooks),books,'backup import preserves the original records');
    await page.evaluate(async()=>{
        const blob=await createCompressedBackupBlob();
        const result=await importStreamBackupData(blob);
        if(!result.success)throw Error(result.error);
        await reloadFixture();renderWorldBookList();
    });
    assert.deepEqual(await page.evaluate(()=>db.worldBooks),books,'compressed backup round trip preserves malformed entries too');
    const loc = selector => page.locator(selector);
    const click = selector => loc(selector).click();
    const openBook = async (name, id) => {
        const button = id ? loc(`[data-open-book="${id}"]`) : page.getByRole('button', { name: '打开' + name, exact: true });
        await button.click();
        await loc('#world-book-detail-screen.active').waitFor();
    };
    const back = () => click('.screen.active .back-btn');
    const activeBook = () => page.evaluate(() => currentWorldBookCollectionId);
    const entryCount = () => loc('#world-book-detail-list-container > .spell-entry').count();
    const editEntry = async id => {
        await click(`[data-open-entry="${id}"]`);
        await click(`[data-edit-entry="${id}"]`);
    };
    const confirm = async () => {
        await click('#wb-dialog-confirm');
        await loc('#wb-dialog.visible').waitFor({ state: 'hidden' });
    };
    const importBook = async (name, data, destination) => {
        await click('#add-world-book-btn');
        const chooserReady = page.waitForEvent('filechooser');
        await click('#wb-method-import-btn');
        await (await chooserReady).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
        await loc('#wb-dialog.visible').waitFor();
        if (destination !== undefined) await loc('#wb-import-destination').selectOption(destination);
        await confirm();
    };

    const shelfSearch = await loc('#world-book-search-input').boundingBox();
    const shelfCard = await loc('#world-book-list-container .card-tray').boundingBox();
    assert.ok(shelfSearch.width > 100 && shelfCard.y > shelfSearch.y + shelfSearch.height, 'the toolbar fits above the shelf');
    const shelfTitle = await loc('#world-book-screen h1').evaluate(title => ({
        matchesAppFont: getComputedStyle(title).fontFamily === getComputedStyle(document.body).fontFamily,
        weight: getComputedStyle(title).fontWeight
    }));
    assert.deepEqual(shelfTitle, { matchesAppFont: true, weight: '700' });
    const ungrouped = loc('.hex-plaque[data-toggle-wb-group=""]');
    await ungrouped.click();
    await page.reload();
    await page.evaluate(() => ready);
    assert.equal(await ungrouped.getAttribute('aria-expanded'), 'false', 'ungrouped stays collapsed across reloads');
    assert.equal(await ungrouped.evaluate(el => document.getElementById(el.getAttribute('aria-controls')).inert), true);
    const search = loc('#world-book-search-input');
    await search.fill('未命名世界书');
    assert.equal(await ungrouped.getAttribute('aria-expanded'), 'true', 'matching books are visible during search');
    await search.fill('');
    assert.equal(await ungrouped.getAttribute('aria-expanded'), 'false', 'clearing search restores the saved state');
    await ungrouped.click();
    await page.reload();
    await page.evaluate(() => ready);
    assert.equal(await ungrouped.getAttribute('aria-expanded'), 'true', 'manually opening a group clears the saved collapse');
    await page.evaluate(async () => {
        await saveWorldBookChanges({ collections: [{ id: 'legacy', name: '旧世界书', disabled: true }] });
        if (db.worldBooks.some(isWorldBookEntryEnabled)) throw Error('A disabled legacy book must stay disabled during name recovery');
        if (worldBookCollections().some(book => book.name === '旧世界书')) throw Error('The obsolete aggregate must not appear');
        await saveWorldBookChanges({ collections: [{ id: 'legacy', name: '旧世界书' }] });
        renderWorldBookList();
    });
    for (let index = 1; index <= 12; index++) {
        assert.equal(await page.getByRole('button', { name: `打开设备手册 ${index}`, exact: true }).count(), 1);
    }
    const recoveredImports = await page.evaluate(() => parseWorldBookImport({
        world_book_collections: [{ id: 'legacy', name: '旧世界书', disabled: true }],
        custom_entries: [{ name: '正文', category: '航海手册/操作', content: '使用说明' },
            { name: '正文', category: '设备手册', content: '设备说明' }]
    }, '导入文件').map(book => [book.name, book.entries.length, book.disabled]));
    assert.deepEqual(recoveredImports, [['航海手册', 1, true], ['设备手册', 1, true]]);
    assert.equal(await page.evaluate(() => parseWorldBookImport({
        author: '航海编者', custom_entries: [{ name: '正文', content: '使用说明' }]
    }, '导入文件')[0].author), '航海编者');
    await page.getByRole('button', { name:'管理分组：未分组' }).click();
    assert.equal(await loc('#wb-dialog-title').evaluate(title => getComputedStyle(title).textAlign), 'center');
    assert.equal(await loc('#wb-group-add').evaluate(button => getComputedStyle(button).borderRadius), '10px');
    await click('#wb-dialog-cancel');
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => document.documentElement.style.setProperty('--app-font-scale', '1.5'));
    assert.ok(await loc('#world-book-screen h1').evaluate(title => title.scrollWidth <= title.clientWidth),
        'shelf title fits at the largest app text size on a narrow screen');
    await page.evaluate(() => document.documentElement.style.removeProperty('--app-font-scale'));
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const bookButton = page.getByRole('button', { name: '打开未命名世界书', exact: true });
        const draw = await bookButton.evaluate(button => {
            const card = button.closest('.ccs-card');
            const restingTop = card.getBoundingClientRect().top;
            const tray = card.closest('.tray-surface-inner').getBoundingClientRect();
            button.click();
            const animation = card.getAnimations()[0];
            animation.pause();
            animation.currentTime = 240;
            const raised = card.getBoundingClientRect();
            return {
                lifted: raised.top < restingTop,
                contained: raised.top >= tray.top && raised.left >= tray.left
                    && raised.right <= tray.right && raised.bottom <= tray.bottom,
            };
        });
        assert.deepEqual(draw, { lifted: true, contained: true }, `card lifts without tray clipping at ${width}px`);
        await loc('#world-book-detail-screen.active').waitFor();
        if (width === 320) await back();
    }
    assert.equal(await entryCount(), 9, 'opening a book lists its entries directly');
    assert.equal(await loc('#wb-entry-list-heading').innerText(), '全部条目');
    assert.equal(await loc('#wb-entry-list-count').innerText(), '9 条');
    assert.ok(await loc('.codex-stage').isVisible(), 'portrait retains the animated cover');
    assert.equal(await loc('#world-book-detail-screen [data-open-category], #wb-category-list, .wb-entry-meta').count(), 0);
    const detailSearch = loc('#world-book-detail-search-input');
    const detailOffset = () => page.evaluate(() => worldBookDetailScroll().scrollTop);
    await detailSearch.fill('正文');
    await click('[data-wb-filter="constant"]');
    for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 720 });
        const press = button => width === 390 ? button.tap() : button.click();
        for (const id of ['e', 'd']) {
            const disclosure = loc(`[data-open-entry="${id}"]`);
            const readButton = loc(`[data-read-entry="${id}"]`);
            await press(disclosure);
            // A tap may scroll the button into view. Measure at the actual click.
            await readButton.evaluate(button => button.addEventListener('click', () => {
                button.dataset.offsetAtRead = worldBookDetailScroll().scrollTop;
            }, { once: true }));
            await press(readButton);
            const offset = Number(await readButton.getAttribute('data-offset-at-read'));
            assert.ok(await loc('#world-book-reader-screen.active').isVisible());
            assert.equal(await loc('#wb-reader-content').textContent(), books.find(book => book.id === id).content);
            await press(loc('#wb-reader-back'));
            assert.ok(await loc('#world-book-detail-screen.active').isVisible(), `reader returns to the list at ${width}px`);
            assert.equal(await detailSearch.inputValue(), '正文');
            assert.equal(await loc('[data-wb-filter="constant"]').getAttribute('aria-pressed'), 'true');
            assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
            assert.equal(await detailOffset(), offset);
            assert.ok(await readButton.evaluate(el => el === document.activeElement));
            await press(disclosure);
        }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await detailSearch.fill('');
    await click('[data-wb-filter="all"]');
    await click('[data-open-entry="f"]');
    await click('[data-open-entry="g"]');
    await click('[data-open-entry="h"]');
    assert.equal(await loc('#world-book-detail-list-container [role=status]').count(), 3);
    await page.evaluate(() => document.body.classList.add('night-mode-active'));
    const previewColors = await loc('[data-id="a"] .wb-entry-preview').evaluate(preview => [
        getComputedStyle(preview).color, getComputedStyle(preview.closest('.spell-entry').querySelector('.wb-entry-link')).color
    ]);
    assert.equal(previewColors[0], previewColors[1], 'entry text uses the worldbook text color in night mode');
    await page.evaluate(() => document.body.classList.remove('night-mode-active'));
    await click('[data-edit-entry="g"]');
    assert.equal(await loc('#edit-world-book-screen.active').count(), 0);
    assert.match(await page.evaluate(() => notices.at(-1)), /原始数据已保留/);
    await editEntry('a');
    assert.equal(await loc('#world-book-category').count(), 0);
    assert.equal(await loc('input[name=world-book-position]:checked').inputValue(), 'before');
    await loc('#world-book-content').fill('失败后重试并保存');
    await page.evaluate(() => { failSave = true; });
    await click('#edit-world-book-form button[type=submit]');
    await page.waitForFunction(() => notices.some(notice => notice.includes('保存失败')));
    assert.equal(await loc('#edit-world-book-screen.active').count(), 1);
    assert.equal(await page.evaluate(() => db.worldBooks.find(entry => entry.id === 'a').content), books[0].content);
    await page.evaluate(() => { failSave = false; });
    await click('#edit-world-book-form button[type=submit]');
    await loc('#world-book-detail-screen.active').waitFor();
    assert.equal(await loc('#world-book-detail-title').innerText(), '未命名世界书');
    assert.match(await loc('[data-id="a"] .wb-entry-preview').innerText(), /失败后重试并保存/);
    const saved = await page.evaluate(() => db.worldBooks);
    assert.deepEqual(saved.slice(1), books.slice(1));
    assert.deepEqual(saved[0].legacyField, { keep: true });
    assert.deepEqual(await page.evaluate(() => db.characters[0].worldBookIds), backup.characters[0].worldBookIds);

    await back();
    await openBook('设定');
    assert.equal(await entryCount(), 2, 'entries in historical subpaths are shown on the original book page');
    await click('[data-open-entry="l"]');
    assert.equal(await loc('[data-id="l"] .wb-entry-preview img').count(), 0);
    assert.equal(await loc('[data-id="l"] .wb-entry-name b').count(), 0);
    await click('#detail-add-world-book-btn');
    assert.equal(await loc('#wb-editor-book').innerText(), '设定');
    await back();
    assert.equal(await entryCount(), 2);

    await page.reload();
    await page.evaluate(() => ready);
    const exportedStory = {
        categories: [
            { name: '人物', entries: [{ name: '守门人', content: '雾港北门巡逻。' }] },
            { name: '地点', children: [{ name: '城区', entries: [{ name: '北门', content: '旧城石门。' }] }] }
        ]
    };
    await importBook('雾港纪事.json', exportedStory);
    const harborId = await activeBook();
    await back();
    await importBook('群星旅记.json', { categories: [{ name: '人物', entries: [{ name: '领航员', content: '星舰航线。' }] }] });
    const starsId = await activeBook();
    assert.deepEqual(await loc('#world-book-detail-list-container .wb-entry-name').allTextContents(), ['领航员']);
    await back();
    await search.fill('地点/城区');
    assert.deepEqual(await loc('#world-book-list-container [data-open-book]').evaluateAll(buttons =>
        buttons.map(button => button.dataset.openBook)), [harborId]);
    await openBook('雾港纪事');
    assert.equal(await loc('#world-book-detail-search-input').inputValue(), '地点/城区');
    assert.deepEqual(await loc('#world-book-detail-list-container .wb-entry-name').allTextContents(), ['北门']);
    await back();
    await loc('#world-book-search-input').fill('旧城石门');
    await openBook('雾港纪事');
    assert.equal(await loc('#world-book-detail-search-input').inputValue(), '旧城石门');
    assert.equal(await entryCount(), 1);

    await click('#wb-detail-select-btn');
    await click('#world-book-detail-select-all-btn');
    await click('#detail-move-selected-world-books-btn');
    await loc('#wb-dialog.visible').waitFor();
    await loc('#wb-move-book').selectOption(starsId);
    assert.equal(await loc('#wb-dialog-category').count(), 0);
    await confirm();
    assert.equal(await entryCount(), 0);
    await loc('#world-book-detail-search-input').fill('');
    assert.equal(await entryCount(), 1);
    assert.equal(await loc('#detail-cancel-wb-multi-select-btn').isVisible(), false);
    assert.equal(await page.evaluate(id => worldBookEntries(id).find(entry => entry.name === '北门').category, starsId), '地点/城区');

    await page.reload();
    await page.evaluate(() => ready);
    await openBook('群星旅记');
    const editBookPresentation = async () => {
        await click('#wb-manage-book-btn');
        await click('#wb-book-presentation');
    };
    const uploadCover = async (color) => {
        const base64 = await page.evaluate(fill => {
            const canvas = document.createElement('canvas');
            canvas.width = 48;
            canvas.height = 76;
            const context = canvas.getContext('2d');
            context.fillStyle = fill;
            context.fillRect(0, 0, canvas.width, canvas.height);
            return canvas.toDataURL().split(',')[1];
        }, color);
        const chooser = page.waitForEvent('filechooser');
        await click('#wb-dialog-cover-upload');
        await (await chooser).setFiles({ name: '封面.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
        await loc('#wb-dialog-cover-preview').waitFor();
        await loc('#wb-dialog-confirm:enabled').waitFor();
        return loc('#wb-dialog-cover-preview').getAttribute('src');
    };
    const assertCover = async (card, source) => {
        const image = card.locator('.card-cover-image');
        assert.equal(await image.getAttribute('src'), source);
        assert.deepEqual(await image.evaluate(async element => {
            await element.decode();
            return { fit: getComputedStyle(element).objectFit,
                fillsCard: element.clientWidth === element.parentElement.clientWidth &&
                    element.clientHeight === element.parentElement.clientHeight };
        }), { fit: 'cover', fillsCard: true });
        assert.equal(await card.locator('.card-surface, .card-svg-overlay, .card-holo-sheen').count(), 0);
    };
    const detailCard = loc('#wb-detail-cover .ccs-card');
    assert.equal(await loc('#wb-detail-author').isVisible(), false);
    assert.ok(await detailCard.locator('.card-surface').isVisible());
    await editBookPresentation();
    const resetCover = loc('#wb-dialog-cover-reset');
    assert.equal(await resetCover.innerText(), '重置封面');
    assert.equal(await resetCover.isVisible(), true);
    assert.equal(await resetCover.isDisabled(), true);
    const starsAuthor = '星图 <绘者>';
    await loc('#wb-dialog-author').fill('  ' + starsAuthor + '  ');
    const firstCover = await uploadCover('#327d7c');
    assert.match(firstCover, /^data:image\/jpeg;base64,/);
    assert.equal(await resetCover.isEnabled(), true);
    await confirm();
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    assert.equal(await loc('#wb-detail-author').locator('*').count(), 0);
    await assertCover(detailCard, firstCover);
    assert.equal(await loc('#world-book-detail-screen .magic-ring-outer').isVisible(), false);
    await editBookPresentation();
    const starsCover = await uploadCover('#aa5269');
    assert.notEqual(starsCover, firstCover);
    await confirm();
    await assertCover(detailCard, starsCover);
    await page.reload();
    await page.evaluate(() => ready);
    await assertCover(loc(`[data-open-book="${starsId}"]`).locator('..'), starsCover);
    await openBook('群星旅记');
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    await click('#wb-manage-book-btn');
    await click('#wb-book-export');
    await page.waitForFunction(() => exports.length === 1);
    const exportData = await page.evaluate(() => exports[0].data);
    assert.deepEqual(exportData.world_book_collections, [{ id: starsId, name: '群星旅记', author: starsAuthor, cover: starsCover }]);
    assert.equal(exportData.character_book.author, starsAuthor);
    assert.deepEqual(exportData.custom_entries.map(entry => entry.category).sort(), ['人物', '地点/城区'].sort());
    await click('#wb-dialog-cancel');
    await back();
    await importBook('群星旅记.json', {
        ...exportData, world_book_collections: [{ ...exportData.world_book_collections[0], author: '另一位编者', cover: firstCover }]
    });
    assert.equal(await activeBook(), starsId);
    assert.equal(await page.evaluate(id => worldBookEntries(id).length, starsId), 2, 'identical imports into the same book are skipped');
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    await assertCover(detailCard, starsCover);
    await back();
    await importBook('群星旅记副本.json', exportData, '');
    const starsCopy = await activeBook();
    assert.notEqual(starsCopy, starsId);
    assert.equal(await entryCount(), 2);
    assert.equal(await loc('#world-book-detail-title').innerText(), '群星旅记');
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    await assertCover(detailCard, starsCover);
    await editBookPresentation();
    await click('#wb-dialog-cover-reset');
    assert.equal(await resetCover.isVisible(), true);
    assert.equal(await resetCover.isDisabled(), true);
    assert.equal(await loc('#wb-dialog-cover-preview').isVisible(), false);
    await loc('#wb-dialog-author').fill('');
    await click('#wb-dialog-cancel');
    await assertCover(detailCard, starsCover);
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    await editBookPresentation();
    await click('#wb-dialog-cover-reset');
    await confirm();
    await page.reload();
    await page.evaluate(() => ready);
    await openBook('群星旅记', starsCopy);
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    assert.ok(await detailCard.locator('.card-surface').isVisible());
    await back();
    await importBook('群星旅记.json', exportData, starsCopy);
    assert.equal(await loc('#wb-detail-author').textContent(), starsAuthor);
    await assertCover(detailCard, starsCover);

    await page.reload();
    await page.evaluate(() => ready);
    await importBook('来源文件.json', { name: '海潮手记', author: '潮汐编者', cover: 'data:image/png;base64,AAAA', entries: { 0: {
        comment: '潮汐契约', content: '潮印出现时读取', key: ['潮印'], constant: false, disable: true, position: 1, order: 17
    } } });
    const tideId = await activeBook();
    assert.equal(await loc('#world-book-detail-title').innerText(), '海潮手记');
    assert.equal(await loc('#wb-detail-author').textContent(), '潮汐编者');
    assert.ok(await detailCard.locator('.card-surface').isVisible());
    assert.match(await loc('.wb-badges').innerText(), /关键词触发/);
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'false');
    assert.equal(await page.getByRole('switch').innerText(), '已停用');
    await loc('.wb-entry-name').click();
    await loc('[data-edit-entry]').click();
    assert.equal(await loc('#world-book-always-on').isChecked(), false);
    assert.equal(await loc('#world-book-keywords').inputValue(), '潮印');
    assert.equal(await loc('input[name=world-book-position]:checked').inputValue(), 'after');
    assert.equal(await loc('#world-book-weight').inputValue(), '17');
    assert.equal(await loc('#world-book-weight-enabled').isChecked(), true, 'a previously configured weight stays active');
    assert.ok(await page.evaluate(id => worldBookEntries(id)[0].disabled, tideId));
    await back();
    await click('#wb-manage-book-btn');
    await click('#wb-book-rename');
    await loc('#wb-dialog-name').fill('海潮手记 · 修订');
    await confirm();

    await page.evaluate(async () => {
        const blob = await createCompressedBackupBlob({ selectedKeys: ['worldBooks'] });
        await dexieDB.globalSettings.put({ key: 'worldBookCollections', value: [{ id: 'empty-other', name: '其他空书' }] });
        const result = await importStreamBackupData(blob, { requirePartial: true });
        if (!result.success) throw Error(result.error);
        await reloadFixture();
    });
    const collections = await page.evaluate(() => worldBookCollections());
    assert.ok(collections.some(book => book.id === 'empty-other'));
    assert.ok(collections.some(book => book.id === harborId && book.name === '雾港纪事'));
    assert.ok(collections.some(book => book.id === tideId && book.name === '海潮手记 · 修订' && book.author === '潮汐编者'));
    assert.ok(collections.some(book => book.id === starsId && book.author === starsAuthor && book.cover === starsCover));
    assert.deepEqual(await page.evaluate(() => db.groups[0].worldBookIds), ['a', 'g']);

    await page.reload();
    await page.evaluate(() => ready);
    await openBook('设定');
    assert.equal(await loc('#world-book-detail-title').innerText(), '设定');
    assert.equal(await entryCount(), 2);
    assert.deepEqual(await page.evaluate(() => db.characters[0].worldBookIds), backup.characters[0].worldBookIds);
    await back();
    await openBook('__proto__');
    await click('[data-open-entry="k"]');
    await click('[data-delete-entry="k"]');
    await confirm();
    assert.equal(await entryCount(), 0);
    assert.deepEqual(await page.evaluate(() => db.characters[0].worldBookIds), backup.characters[0].worldBookIds.filter(id => id !== 'k'));

    await page.evaluate(() => openWorldBookShelf());
    for (const name of ['叙事资料', '其他资料']) {
        await click('#add-world-book-btn');
        await click('#wb-method-group-btn');
        await loc('#wb-dialog-name').fill(name);
        await confirm();
    }
    const groupId = await page.evaluate(() => worldBookGroups().find(group => group.name === '叙事资料').id);
    const primaryGroup = page.getByRole('region', { name: '叙事资料', exact: true });
    for (const id of [harborId, starsId]) {
        await openBook(null, id);
        await click('#wb-manage-book-btn');
        await click('#wb-book-move');
        await loc('#wb-dialog-group').selectOption(groupId);
        await confirm();
        assert.equal(await loc('#wb-detail-group').innerText(), '叙事资料');
        await back();
    }
    const groupBooks = primaryGroup.locator('.ccs-card');
    assert.equal(await groupBooks.count(), 2);
    await page.setViewportSize({ width: 320, height: 740 });
    const cardBounds = await groupBooks.evaluateAll(cards => cards.map(card => card.getBoundingClientRect().toJSON()));
    assert.equal(cardBounds[0].top, cardBounds[1].top, 'portrait shows two cards on one row');
    assert.ok(cardBounds[0].left >= 0 && cardBounds[1].right <= 320);
    const toggle = primaryGroup.locator('.hex-plaque');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await page.reload();
    await page.evaluate(() => ready);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'named groups also stay collapsed after a reload');
    assert.equal(await ungrouped.getAttribute('aria-expanded'), 'true', 'folding one group does not fold other groups');
    await search.fill('叙事');
    assert.equal(await loc('#world-book-list-container .card-tray').count(), 1);
    assert.equal(await groupBooks.count(), 2, 'matching a group shows all of its books');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await search.fill('');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'clearing the query restores the group state');
    await primaryGroup.getByRole('button', { name: '随机查看' }).click();
    await loc('#world-book-detail-screen.active').waitFor();
    assert.equal(await loc('#wb-detail-group').innerText(), '叙事资料');
    await back();

    const injected = await page.evaluate(async ({ starsId, tideId }) => {
        const [global, bound] = worldBookEntries(starsId);
        const alreadyDisabled = worldBookEntries(tideId)[0];
        await saveWorldBookChanges({ puts: [
            { ...global, content: 'GROUP_TEST_GLOBAL', position: 'middle', isGlobal: true },
            { ...bound, content: 'GROUP_TEST_BOUND', position: 'after', alwaysOn: true },
            { ...alreadyDisabled, collectionId: starsId, disabled: true, isGlobal: true, content: 'GROUP_TEST_DISABLED' }
        ] });
        return bound.id;
    }, { starsId, tideId });
    const checkPrompts = enabled => page.evaluate(({ enabled, injected }) => {
        const chat = { name: '资料组', me: { nickname: '林' }, members: [], history: [],
            worldBookIds: [injected], offlineWorldBookIds: [], offlineWorldBookSelectionExplicit: true,
            nodes: [{ id: 'offline', type: 'offline' }] };
        const modes = [chat, { ...chat, activeNodeId: 'offline' }];
        for (const [index, mode] of modes.entries()) {
            const privateBook = getActiveWorldBooksContents(mode);
            const groupPrompt = generateGroupSystemPrompt(mode);
            if (privateBook.middle.includes('GROUP_TEST_GLOBAL') !== enabled ||
                groupPrompt.includes('GROUP_TEST_GLOBAL') !== enabled ||
                privateBook.after.includes('GROUP_TEST_BOUND') !== (enabled && index === 0) ||
                groupPrompt.includes('GROUP_TEST_BOUND') !== (enabled && index === 0) ||
                JSON.stringify(privateBook).includes('GROUP_TEST_DISABLED') || groupPrompt.includes('GROUP_TEST_DISABLED')) {
                throw Error('Worldbook did not preserve the expected private/group injection for mode ' + index);
            }
        }
    }, { enabled, injected });
    await checkPrompts(true);
    const power = primaryGroup.locator(`[data-toggle-wb-book="${starsId}"]`);
    await power.click();
    await page.waitForFunction(id => worldBookCollections().find(book => book.id === id).disabled, starsId);
    await page.reload();
    await page.evaluate(() => ready);
    await checkPrompts(false);
    await power.click();
    await page.waitForFunction(id => !worldBookCollections().find(book => book.id === id).disabled, starsId);
    await checkPrompts(true);

    await page.evaluate(async () => {
        const blob = await createCompressedBackupBlob({ selectedKeys: ['worldBooks'] });
        await dexieDB.globalSettings.put({ key: 'worldBookGroups', value: [{ id: 'other-group', name: '另外的分组' }] });
        const result = await importStreamBackupData(blob, { requirePartial: true });
        if (!result.success) throw Error(result.error);
        await reloadFixture();
        renderWorldBookList();
    });
    assert.ok(await page.evaluate(() => worldBookGroups().some(group => group.id === 'other-group')));
    assert.equal(await groupBooks.count(), 2);
    await primaryGroup.getByRole('button', { name: '管理分组：叙事资料' }).click();
    await click('#wb-group-export');
    await page.waitForFunction(() => exports.length === 1);
    const groupExport = await page.evaluate(() => exports[0].data);
    assert.equal(groupExport.world_book_collections.length, 2);
    assert.deepEqual(groupExport.world_book_groups, [{ id: groupId, name: '叙事资料' }]);
    await click('#wb-dialog-cancel');
    await primaryGroup.getByRole('button', { name: '管理分组：叙事资料' }).click();
    await click('#wb-group-remove');
    await confirm();
    assert.equal(await primaryGroup.count(), 0);
    assert.equal(await page.getByRole('region', { name: '未分组', exact: true }).locator(`[data-open-book="${starsId}"]`).count(), 1);
    await importBook('分组往返.json', groupExport);
    assert.equal(await groupBooks.count(), 2);
    assert.notEqual(await primaryGroup.locator('[data-open-book]').first().getAttribute('data-open-book'), harborId);

    await page.evaluate(() => openWorldBookShelf());
    const longContent = '旧城档案逐段保留原始换行。\n\n'.repeat(2000) + '<img src=x> 卷末';
    await importBook('长文档案.json', { categories: [{ name: '1', entries: [{ name: '城史', content: longContent }] }] });
    const entrySwitch = page.getByRole('switch', { name: '启用条目 城史' });
    const entryDisclosure = loc('[data-open-entry]');
    await entrySwitch.click();
    await loc('[data-toggle-entry][aria-checked=false]').waitFor();
    assert.equal(await entryDisclosure.getAttribute('aria-expanded'), 'false', 'toggling the entry leaves its preview collapsed');
    await entrySwitch.click();
    await loc('[data-toggle-entry][aria-checked=true]').waitFor();
    await entryDisclosure.click();
    assert.ok((await loc('.wb-entry-preview').textContent()).length < 400, 'inline preview stays short for long entries');
    await click('[data-read-entry]');
    await loc('#world-book-reader-screen.active').waitFor();
    assert.equal(await loc('#wb-reader-content').textContent(), longContent);
    assert.equal(await loc('#wb-reader-content img').count(), 0);
    const readerScroll = await loc('.wb-reader-scroll').evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return { top: el.scrollTop, overflowX: el.scrollWidth > el.clientWidth };
    });
    assert.ok(readerScroll.top > 500 && !readerScroll.overflowX, 'long text scrolls vertically at 320px');
    await back();
    assert.equal(await entryDisclosure.getAttribute('aria-expanded'), 'true');
    assert.equal(await loc('[data-read-entry]').evaluate(el => document.activeElement === el), true);
    await click('[data-edit-entry]');
    const editorContent = loc('#world-book-content');
    assert.equal(await editorContent.inputValue(), longContent);
    assert.equal(await loc('#wb-editor-book').innerText(), '长文档案');
    assert.equal(await loc('#edit-world-book-title').evaluate(title =>
        getComputedStyle(title).fontFamily === getComputedStyle(document.body).fontFamily), true);
    assert.equal(await editorContent.evaluate(el => getComputedStyle(el).backgroundImage.includes('repeating-linear-gradient')), false);
    assert.equal(await loc('#world-book-weight-enabled').isChecked(), false);
    assert.equal(await loc('#world-book-weight').isVisible(), false);
    await click('[data-wb-help-topic="position"]');
    assert.deepEqual(await loc('#wb-editor-help[open] dt').allTextContents(), ['前', '中', '后']);
    await click('#wb-editor-help-close');
    await click('[data-wb-help-topic="weight"]');
    assert.match(await loc('#wb-editor-help[open]').innerText(), /从小到大[\s\S]*默认值 100/);
    await click('#wb-editor-help-close');

    await editorContent.evaluate(el => el.setSelectionRange(2, 6));
    await click('#wb-editor-expand');
    const draft = loc('#wb-expanded-editor[open] #wb-expanded-draft');
    assert.equal(await draft.inputValue(), longContent);
    assert.deepEqual(await draft.evaluate(el => [el.selectionStart, el.selectionEnd]), [2, 6]);
    const modalBounds = await loc('#wb-expanded-editor[open]').boundingBox();
    assert.ok(modalBounds.x >= 0 && modalBounds.x + modalBounds.width <= 320 && modalBounds.y + modalBounds.height <= 740);
    await draft.fill('取消这次改动');
    await page.keyboard.press('Escape');
    assert.equal(await editorContent.inputValue(), longContent);

    const editedContent = longContent + '\n卷末补记';
    await click('#wb-editor-expand');
    await draft.fill(editedContent);
    await click('#wb-expanded-apply');
    assert.equal(await editorContent.inputValue(), editedContent);
    assert.equal(await page.evaluate(() => worldBookEntries()[0].content.endsWith('卷末补记')), false, 'completion only updates the form');
    const toggleWeight = () => click('label:has(> #world-book-weight-enabled)');
    await toggleWeight();
    await loc('#world-book-weight').fill('20');
    await toggleWeight();
    await click('#edit-world-book-form button[type=submit]');
    await loc('#world-book-detail-screen.active').waitFor();
    const privateWeights = () => page.evaluate(() => {
        const entry = worldBookEntries()[0];
        const probe = { id: 'weight-probe', content: '排序对照', position: entry.position, weight: 50 };
        const originalEntries = db.worldBooks;
        db.worldBooks = [...originalEntries, probe];
        try {
            const prompt = getActiveWorldBooksContents({ worldBookIds: [entry.id, probe.id] })[entry.position];
            return { stored: entry.weight, enabled: entry.weightEnabled, probeFirst: prompt.startsWith(probe.content) };
        } finally {
            db.worldBooks = originalEntries;
        }
    });
    assert.deepEqual(await privateWeights(), { stored: 20, enabled: false, probeFirst: true });
    await click('[data-read-entry]');
    assert.equal(await loc('#wb-reader-content').textContent(), editedContent);
    await back();
    await click('[data-edit-entry]');
    await toggleWeight();
    assert.equal(await loc('#world-book-weight').inputValue(), '20');
    await click('#edit-world-book-form button[type=submit]');
    await loc('#world-book-detail-screen.active').waitFor();
    assert.deepEqual(await privateWeights(), { stored: 20, enabled: true, probeFirst: false });
    assert.deepEqual(errors, []);
    console.log('Worldbook browser checks passed: legacy backup, groups and books, portrait layout, authors and covers, preview and editor, import and export, binding preservation, and private/group injection.');
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
