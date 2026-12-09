// Uses an isolated IndexedDB and a headless browser. Requires Playwright and Dexie on NODE_PATH.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(import.meta.dirname, '..');
const storage = await readFile(path.join(root, 'js/data/indexed-db.js'), 'utf8');
const storageRuntime = storage.slice(storage.indexOf('let saveDataPromise'), storage.indexOf('// 只复制媒体字段'));
const scripts = [
    'js/modules/worldbook/import-export.js',
    'js/modules/chat-render/message-bubble.js',
    'js/modules/tutorial/content-and-data-tools.js'
];
const styles = ['css/base.css', 'css/settings.css', 'css/modules/tutorial.css'];
const server = createServer(async (request, response) => {
    const file = request.url.slice(1);
    if (file === 'dexie.js' || scripts.includes(file) || styles.includes(file)) {
        const type = styles.includes(file) ? 'text/css' : 'application/javascript';
        response.setHeader('Content-Type', type + ';charset=utf-8');
        response.end(await readFile(file === 'dexie.js' ? require.resolve('dexie') : path.join(root, file)));
        return;
    }
    response.setHeader('Content-Type', 'text/html;charset=utf-8');
    response.end([
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
        ...styles.map(file => '<link rel="stylesheet" href="/' + file + '">'),
        '<script src="/dexie.js"></script>',
        '<script>' + storageRuntime + '</script>',
        ...scripts.map(file => '<script src="/' + file + '"></script>')
    ].join(''));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    const executablePath = process.env.OVO_TEST_CHROMIUM
        || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
    browser = await chromium.launch({ headless: true, executablePath });
    const page = await browser.newPage({ viewport: { width: 375, height: 720 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://**/*', route => route.abort());
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(async () => {
        window.loadingBtn = false;
        window.showToast = () => {};
        window.lastExport = null;
        window.OvoFileDownload = { async save(blob) { window.lastExport = JSON.parse(await blob.text()); return true; } };
        window.dexieDB = new Dexie('category-cleanup-browser');
        dexieDB.version(1).stores({ characters: '&id', groups: '&id', worldBooks: '&id', myStickers: '&id', archives: '&id', globalSettings: 'key' });
        window.failDelete = false;
        dexieDB.myStickers.hook('deleting', () => { if (window.failDelete) throw new Error('Cleanup rollback fixture'); });
        const tables = {
            characters: [{ id: 'person', realName: '城市向导', worldBookIds: ['keep', 'old'], offlineWorldBookIds: ['old'],
                journalStyleSettings: { customWorldBookIds: ['old', 'keep'] },
                nodes: [{ customConfig: { styleWorldBookIds: ['old'] } }],
                history: [{ id: 'sticker-msg', role: 'user', content: '[林晓发送的表情包：挥手]' },
                    { id: 'share', content: '[小剧场分享:html]' }] }],
            groups: [{ id: 'weekend', name: '周末群', history: [{ id: 'first' }] },
                { id: 'test', name: '测试群', history: [{ id: 'test-message' }] }],
            worldBooks: [{ id: 'old', collectionId: 'one', category: '设定/城市', name: '旧条目', isGlobal: true },
                { id: 'keep', collectionId: 'three', name: '保留条目' }],
            myStickers: [{ id: 'wave', name: '挥手', group: '旧图', data: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' },
                { id: 'other', name: '拥抱', group: '旧图' }],
            archives: [{ id: 'archive', snapshot: { history: [{ id: 'archived', role: 'user', content: '[林晓发送的表情包：挥手]' }] } }]
        };
        const settings = {
            worldBookCollections: [{ id: 'one', name: '城市', groupId: 'g1' }, { id: 'two', name: '空书', groupId: 'g2' }, { id: 'three', name: '保留书' }],
            worldBookGroups: [{ id: 'g1', name: '设定' }, { id: 'g2', name: '草稿' }],
            favorites: [{ id: 'favorite', chatId: 'person', chatName: '城市向导', content: '个人收藏原文' },
                { id: 'other-favorite', favoriteBy: 'character', characterId: 'person', characterName: '城市向导', content: '角色收藏原文' }],
            forumPosts: [{ id: 'post', title: '旧帖子', authorId: 'user', comments: [{ text: '回复' }] }],
            forumStrangerProfiles: { friend: { name: '同一联系人' } },
            forumAltAccounts: [{ id: 'alt', username: '小号' }],
            forumMessages: [{ id: 'main-dm', fromUserId: 'friend' }, { id: 'alt-dm', accountId: 'alt', fromUserId: 'friend' }],
            forumUserProfile: { username: '主账号名称', bio: '账号资料' },
            forumBindings: { worldBookIds: ['old', 'keep'], charIds: [], userPersonaIds: [] },
            forumDrafts: [{ id: 'draft', accountId: 'main', title: '草稿一' }],
            theaterScenarios: [{ id: 'txt', title: '保留剧情' }],
            theaterHtmlScenarios: [{ id: 'html', title: 'HTML 剧情' }],
            theaterPromptPresets: [{ id: 'preset', name: '普通提示词', worldBookIds: ['old', 'keep'] }],
            theaterHtmlPromptPresets: [{ id: 'html-preset', name: 'HTML 提示词' }]
        };
        window.db = { ...tables, ...settings };
        for (const [name, records] of Object.entries(tables)) await dexieDB[name].bulkPut(records);
        await dexieDB.globalSettings.bulkPut(Object.entries(settings).map(([key, value]) => ({ key, value })));
        getTutorialCleanupDialog().open();
    });
    const dialog = page.locator('#tutorial-cleanup-dialog');
    const action = dialog.locator('[data-cleanup-action]');
    const back = dialog.locator('[data-cleanup-back]');
    const openCategory = key => dialog.locator('[data-cleanup-category="' + key + '"]').click();
    const pick = name => dialog.locator('.tutorial-cleanup-picker-item > label').filter({ hasText: name }).getByRole('checkbox').check();
    await dialog.getByRole('button', { name: /按类别清理/ }).click();
    assert.equal(await action.isDisabled(), true);
    assert.equal(await dialog.locator('[data-cleanup-category]').count(), 6);

    await openCategory('worldBooks');
    await dialog.getByRole('searchbox').fill('城市');
    await pick('城市');
    await dialog.getByRole('searchbox').fill('空书');
    assert.match(await dialog.getByRole('status').innerText(), /1 项不在当前筛选中/);
    await pick('空书');
    await dialog.getByRole('button', { name: '查看已选' }).click();
    assert.equal(await dialog.locator('.tutorial-cleanup-picker-item > label input:checked').count(), 2);
    await action.click();

    await openCategory('chat');
    await pick('周末群');
    await dialog.getByRole('checkbox', { name: '聊天记录', exact: true }).check();
    await pick('测试群');
    await dialog.getByRole('checkbox', { name: '删除整个群聊', exact: true }).last().check();
    await action.click();

    await openCategory('myStickers');
    await dialog.getByRole('button', { name: '预览 挥手' }).click();
    const preview = page.getByRole('dialog', { name: '挥手' });
    await preview.waitFor();
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });
    assert.equal(await dialog.isVisible(), true);
    await pick('挥手');
    await action.click();

    await openCategory('favorites');
    await pick('个人收藏原文');
    await action.click();

    await openCategory('forum');
    await pick('旧帖子');
    await pick('同一联系人');
    await action.click();

    await openCategory('theater');
    await pick('HTML 剧情');
    await pick('HTML 提示词');
    await action.click();

    await action.click();
    assert.match(await dialog.locator('.tutorial-cleanup-confirm').innerText(), /影响 1 张聊天分享卡片/);
    await dialog.getByRole('button', { name: '导出所选 2 本' }).click();
    await page.waitForFunction(() => Boolean(window.lastExport));
    assert.deepEqual(await page.evaluate(() => lastExport.world_book_collections.map(book => book.id)), ['one', 'two']);
    await back.click();
    assert.match(await dialog.locator('[data-cleanup-category="worldBooks"]').innerText(), /2 本/);
    await action.click();

    await page.evaluate(() => { window.failDelete = true; });
    await action.click();
    await dialog.getByRole('button', { name: '重试清理' }).waitFor();
    assert.deepEqual(await page.evaluate(() => dexieDB.worldBooks.toCollection().primaryKeys()), ['keep', 'old']);
    assert.deepEqual(await page.evaluate(() => dexieDB.groups.toCollection().primaryKeys()), ['test', 'weekend']);

    await page.evaluate(async () => {
        window.failDelete = false;
        const chat = await dexieDB.groups.get('weekend');
        await dexieDB.groups.update('weekend', { history: [...chat.history, { id: 'new-message' }] });
        await dexieDB.worldBooks.put({ id: 'later', collectionId: 'new-book', name: '新导入的条目' });
    });
    await action.click();
    await dialog.getByText('数据已变化，请核对更新后的范围再确认。').waitFor();
    assert.deepEqual(await page.evaluate(() => dexieDB.worldBooks.toCollection().primaryKeys()), ['keep', 'later', 'old']);

    await page.evaluate(() => {
        document.querySelector('[data-cleanup-action]').click();
        window.parallelSave = saveGroup('test');
    });
    await dialog.getByRole('heading', { name: '清理完成' }).waitFor();
    assert.equal(await page.evaluate(() => parallelSave), false);
    const after = await page.evaluate(async () => {
        const stored = key => dexieDB.globalSettings.get(key).then(row => row.value);
        return {
            books: await dexieDB.worldBooks.toCollection().primaryKeys(),
            collections: (await stored('worldBookCollections')).map(book => book.id),
            folders: (await stored('worldBookGroups')).map(group => group.id),
            person: await dexieDB.characters.get('person'),
            groups: await dexieDB.groups.toArray(),
            sticker: await dexieDB.myStickers.toCollection().primaryKeys(),
            archive: await dexieDB.archives.get('archive'),
            favorites: (await stored('favorites')).map(favorite => favorite.id),
            posts: await stored('forumPosts'),
            messages: (await stored('forumMessages')).map(message => message.id),
            profile: await stored('forumUserProfile'),
            bindings: (await stored('forumBindings')).worldBookIds,
            drafts: (await stored('forumDrafts')).map(draft => draft.id),
            text: (await stored('theaterScenarios')).map(scenario => scenario.id),
            html: await stored('theaterHtmlScenarios'),
            presets: (await stored('theaterPromptPresets')).map(preset => preset.worldBookIds),
            htmlPresets: await stored('theaterHtmlPromptPresets')
        };
    });
    assert.deepEqual(after.books, ['keep', 'later']);
    assert.deepEqual(after.collections, ['three']);
    assert.deepEqual(after.folders, ['g1', 'g2']);
    assert.deepEqual(after.person.worldBookIds, ['keep']);
    assert.deepEqual(after.person.offlineWorldBookIds, []);
    assert.equal(after.person.offlineWorldBookSelectionExplicit, true);
    assert.deepEqual(after.person.journalStyleSettings.customWorldBookIds, ['keep']);
    assert.deepEqual(after.person.nodes[0].customConfig.styleWorldBookIds, []);
    assert.match(after.person.history[0].stickerData, /^data:image\/gif/);
    assert.match(after.archive.snapshot.history[0].stickerData, /^data:image\/gif/);
    assert.equal(after.person.history[1].content, '[小剧场分享:html]');
    assert.deepEqual(after.groups.map(group => [group.id, group.history.length]), [['weekend', 0]]);
    assert.deepEqual(after.sticker, ['other']);
    assert.deepEqual(after.favorites, ['other-favorite']);
    assert.deepEqual(after.posts, []);
    assert.deepEqual(after.messages, ['alt-dm']);
    assert.equal(after.profile.bio, '账号资料');
    assert.deepEqual(after.bindings, ['keep']);
    assert.deepEqual(after.drafts, ['draft']);
    assert.deepEqual(after.text, ['txt']);
    assert.deepEqual(after.html, []);
    assert.deepEqual(after.presets, [['keep']]);
    assert.deepEqual(after.htmlPresets, []);
    assert.deepEqual(errors, []);
    console.log('Category cleanup browser regression passed.');
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}

