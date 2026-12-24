import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({
    document: { addEventListener() {} },
    NORTH_POLE_POST_ENABLED: true,
    defaultWidgetSettings: {
        centralCircleImage: 'default-circle',
        topLeft: { emoji: 'A', text: 'top-left' }, topRight: { emoji: 'B', text: 'top-right' },
        bottomLeft: { emoji: 'C', text: 'bottom-left' }, bottomRight: { emoji: 'D', text: 'bottom-right' }
    },
    db: {
        homeWidgetSettings: { centralCircleImage: 'classic-circle', polaroidImage: 'classic-photo', topLeft: { emoji: '♥', text: 'classic label' } },
        homeSignature: 'classic signature',
        insWidgetSettings: { avatar1: 'classic-avatar-1', avatar2: 'classic-avatar-2', bubble1: 'hello', bubble2: 'world' }
    },
    Date,
    Math,
    Set,
    JSON,
    resolveHomeImage(url) { return url; },
    saveGlobalSettings() { return true; },
    showToast() {},
});
const freeHomeSource = fs.readFileSync(new URL('../js/modules/free-home.js', import.meta.url), 'utf8');
vm.runInContext(freeHomeSource, context);

function evaluate(expression) { return vm.runInContext(expression, context); }
const defaultAppIds = [
    'couple-space-app', 'read-together-app', 'watch-together-app',
    'script-app', 'arcade-app', 'observatory-app', 'north-pole-post-app', 'api-call-inspector-screen'
];
const asPlain = value => JSON.parse(JSON.stringify(value));

assert.equal(evaluate('freeHomeData().pages.length'), 2);
assert.equal(evaluate('freeHomeData().pages.flatMap(p => p.items).length'), 21);
assert.deepEqual(asPlain(evaluate('freeHomeData().pages[1].items.slice(5).map(item => item.appId)')), defaultAppIds);
assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);
evaluate(`{
    const original = db.freeHomeLayout;
    db.freeHomeLayout = { pages: [{ id: 'legacy', items: [
        { id: 'old-app', type: 'app', appId: 'xiaowu-app' },
        { id: 'old-folder', type: 'folder', name: '旧文件夹', apps: ['xiaowu-app', 'biekan-app'] }
    ] }], dock: [] };
    const cleaned = freeHomeData();
    if (cleaned.pages[0].items.length !== 9 || cleaned.pages[0].items[0].appId !== 'biekan-app') throw new Error('旧小屋图标未清除');
    db.freeHomeLayout = original;
}`);

evaluate(`{
    const original = db.freeHomeLayout;
    const apps = FREE_HOME_APPS.slice(0, 10).map((appId, i) => ({ id: appId, type: 'app', appId, row: Math.floor(i / 4), col: i % 4 }));
    const folder = { id: 'folder', type: 'folder', name: '收藏', apps: ['couple-space-app', 'biekan-app'], row: 3, col: 0 };
    const note = { id: 'note', type: 'widget', widget: 'note', row: 0, col: 1, settings: { text: '留下这条' } };
    const photo = { id: 'photo', type: 'widget', widget: 'photo', row: 2, col: 2, settings: freeHomeWidgetSnapshot('photo') };
    db.freeHomeLayout = { pages: [{ id: 'note-page', items: [note] }, { id: 'last-page', items: [...apps, folder, photo] }], dock: [] };
    const before = JSON.stringify(db.freeHomeLayout.pages);
    const upgraded = freeHomeData();
    if (JSON.stringify([upgraded.pages[0], { ...upgraded.pages[1], items: upgraded.pages[1].items.slice(0, 12) }]) !== before) throw new Error('旧布局被移动');
    if (upgraded.pages[1].items[12]?.appId !== 'read-together-app') throw new Error('没有使用最后一页的剩余空位');
    const saved = JSON.stringify(upgraded);
    if (JSON.stringify(freeHomeData()) !== saved) throw new Error('重复添加了占位应用');
    if (!freeHomeValidLayout(upgraded)) throw new Error('升级后的布局无法导入');
    db.freeHomeLayout = original;
}`);
assert.deepEqual(asPlain(evaluate(`{
    const original = db.freeHomeLayout;
    db.freeHomeLayout = { pages: [{ id: 'old-page', items: [
        { id: 'old-folder', type: 'folder', apps: ['couple-space-app', 'watch-together-app'], row: 3, col: 1 },
        { id: 'old-app', type: 'app', appId: 'read-together-app', row: 1, col: 2 }
    ] }], dock: [] };
    const before = JSON.stringify(db.freeHomeLayout.pages[0].items);
    const page = freeHomeData().pages[0];
    if (JSON.stringify(page.items.slice(0, 2)) !== before) throw new Error('已有的占位应用被移动');
    const added = page.items.slice(2).map(item => item.appId);
    db.freeHomeLayout = original;
    added;
}`)), defaultAppIds.slice(3));
evaluate(`{
    const original = db.freeHomeLayout;
    const previousPageLimit = FREE_HOME_MAX_PAGES + 2;
    db.freeHomeLayout = { pages: Array.from({ length: previousPageLimit }, (_, page) => ({
        id: 'page-' + page, items: [0, 2].map(row => ({ id: 'clock-' + page + '-' + row, type: 'widget', widget: 'clock', row, col: 0 }))
    })), dock: [] };
    const before = JSON.stringify(db.freeHomeLayout.pages);
    const upgraded = freeHomeData();
    if (JSON.stringify(upgraded.pages.slice(0, previousPageLimit)) !== before) throw new Error('已占满的旧布局被移动');
    if (upgraded.pages.at(-1).items.length !== 8 || !freeHomeValidLayout(upgraded)) throw new Error('已占满的旧布局缺少新增入口');
    db.freeHomeLayout = original;
}`);
assert.equal(evaluate('FREE_WIDGETS.clock.legacy && FREE_WIDGETS.note.legacy'), true);
// 旧桌面在观星台前后都有空位。观星台位于文件夹时也按同一顺序找，避免挤走原有应用。
for (const inFolder of [true, false]) {
    const original = context.db.freeHomeLayout;
    const items = [
        { id: 'obs', row: 1, col: 2, ...(inFolder
            ? { type: 'folder', apps: ['music-screen', 'observatory-app'], name: '常用' }
            : { type: 'app', appId: 'observatory-app' }) },
        { id: 'next', type: 'app', appId: 'api-call-inspector-screen', row: 1, col: 3 }
    ];
    const before = asPlain(items);
    context.db.freeHomeLayout = { pages: [{ id: 'mine', items }, { id: 'last', items: [] }], dock: [] };
    const layout = context.freeHomeData();
    assert.deepEqual(asPlain(layout.pages[0].items.slice(0, 2)), before);
    const postal = layout.pages[0].items.find(item => item.appId === 'north-pole-post-app');
    assert.deepEqual([postal.row, postal.col], [2, 0]);
    const once = asPlain(layout);
    assert.deepEqual(asPlain(context.freeHomeData()), once);
    const hidden = vm.createContext({
        document: context.document, saveGlobalSettings() {}, NORTH_POLE_POST_ENABLED: false,
        db: { freeHomeLayout: once }, switchScreen() { throw new Error('不应自动打开邮局'); }
    });
    vm.runInContext(freeHomeSource, hidden);
    assert.equal(hidden.freeHomeValidLayout(once), true);
    assert.deepEqual(asPlain(hidden.freeHomeData().pages[0].items), before);
    context.db.freeHomeLayout = original;
}
context.switchScreen = id => id;
assert.equal(context.freeHomeOpenApp('north-pole-post-app'), 'north-pole-post-app');
assert.equal(evaluate('FREE_WIDGETS.memory.legacy === undefined && FREE_WIDGETS.ins.legacy === undefined && FREE_WIDGETS.photo.legacy === undefined'), true);
const memorySettings = evaluate('freeHomeWidgetSnapshot("memory")');
const insSettings = evaluate('freeHomeWidgetSnapshot("ins")');
assert.equal(memorySettings.topLeft.text, 'classic label');
assert.equal(insSettings.avatar1, 'classic-avatar-1');
evaluate('db.homeWidgetSettings.topLeft.text = "changed classic"; db.insWidgetSettings.avatar1 = "changed avatar"');
assert.equal(memorySettings.topLeft.text, 'classic label');
assert.equal(insSettings.avatar1, 'classic-avatar-1');
assert.equal(evaluate('freeHomeWidgetSnapshot("photo").image'), 'classic-photo');

const movingPreview = { parentElement: null };
const targetGrid = { querySelector() { return null; }, append(node) { node.parentElement = this; } };
context.homeScreen = { querySelector() { return movingPreview; } };
context.targetGrid = targetGrid;
assert.equal(evaluate('freeHomeMovePreviewToGrid(targetGrid).parentElement === targetGrid'), true);
evaluate('freeHomeData().pages[0].items.push({id:"independent-widget",type:"widget",widget:"ins",settings:{bubble1:"my message"}})');
assert.equal(evaluate('freeHomeData().pages[0].items.at(-1).settings.avatar1'), 'changed avatar');
assert.equal(evaluate('freeHomeData().pages[0].items.at(-1).settings.bubble1'), 'my message');
evaluate('db.insWidgetSettings.avatar1 = "another classic avatar"');
assert.equal(evaluate('freeHomeData().pages[0].items.at(-1).settings.avatar1'), 'changed avatar');
assert.equal(evaluate('freeHomeData().pages[0].items.every(item => Number.isInteger(item.row) && Number.isInteger(item.col))'), true);
assert.equal(evaluate('freeHomePositionsValid(freeHomeData().pages[0].items)'), true);
assert.equal(evaluate('freeHomeCanFit([{type:"widget",widget:"clock"},{type:"widget",widget:"memory"}])'), true);
assert.equal(evaluate('freeHomeCanFit([{type:"widget",widget:"clock"},{type:"widget",widget:"memory"},{type:"app"}])'), false);
assert.equal(evaluate('freeHomeClassifyDrop({type:"app"},{type:"app"},.5,.5).intent'), 'swap');
assert.equal(evaluate('freeHomeClassifyDrop({type:"app"},{type:"app"},.5,.5,true).intent'), 'folder');
assert.equal(evaluate('freeHomeClassifyDrop({type:"app"},{type:"app"},.08,.5).intent'), 'insert');
assert.equal(evaluate('freeHomeClassifyDrop({type:"app"},{type:"app"},.92,.5).after'), true);

const first = evaluate('freeHomeData().pages[0].items[0].id');
const second = evaluate('freeHomeData().pages[0].items[1].id');
context.sourceId = first;
context.targetId = second;
assert.equal(evaluate('freeHomeCommitMove(sourceId, targetId, 0, "swap")'), true);
assert.equal(evaluate('freeHomeData().pages[0].items[0].id'), second);
assert.equal(evaluate('freeHomeData().pages[0].items[1].id'), first);

evaluate('db.freeHomeLayout = freeHomeInitialLayout(); freeHomeLastSaved = JSON.stringify(db.freeHomeLayout)');
context.sourceId = evaluate('freeHomeData().pages[0].items[0].id');
context.targetId = evaluate('freeHomeData().pages[0].items[1].id');
assert.equal(evaluate('freeHomeCommitMove(sourceId, targetId, 0, "folder")'), true);
assert.equal(evaluate('freeHomeData().pages[0].items[0].type'), 'folder');
assert.equal(evaluate('freeHomeData().pages[0].items[0].apps.length'), 2);
assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);

evaluate('db.freeHomeLayout = freeHomeInitialLayout(); freeHomeLastSaved = JSON.stringify(db.freeHomeLayout)');
context.sourceId = evaluate('freeHomeData().pages[0].items[0].id');
assert.equal(evaluate('freeHomeMoveToCell(sourceId, 0, 2, 1)'), true);
assert.equal(evaluate('freeHomeFind(sourceId).item.row'), 2);
assert.equal(evaluate('freeHomeFind(sourceId).item.col'), 1);
assert.equal(evaluate('freeHomePositionsValid(freeHomeData().pages[0].items)'), true);
assert.equal(evaluate('freeHomePlace(freeHomeData().pages[0].items, {id:"new",type:"widget",widget:"clock"}, 3, 0)'), null);
assert.equal(evaluate('freeHomePlace(freeHomeData().pages[0].items, {id:"new",type:"widget",widget:"clock"}, 2, 0) !== null'), true);

const legacy = evaluate('JSON.parse(JSON.stringify(freeHomeData()))');
for (const page of legacy.pages) for (const item of page.items) { delete item.row; delete item.col; }
context.legacy = legacy;
assert.equal(evaluate('freeHomeValidLayout(legacy)'), true);
evaluate('db.freeHomeLayout = legacy');
assert.equal(evaluate('freeHomePositionsValid(freeHomeData().pages[0].items)'), true);

context.sourceId = evaluate('freeHomeData().pages[0].items[1].id');
assert.equal(evaluate('freeHomeCommitMove(sourceId, null, 1, "append")'), true);
assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);
assert.equal(evaluate('freeHomeData().pages[1].items.at(-1).id'), context.sourceId);

evaluate('db.freeHomeLayout = freeHomeInitialLayout(); freeHomeLastSaved = JSON.stringify(db.freeHomeLayout)');
context.sourceId = evaluate('freeHomeData().pages[0].items[0].id');
context.targetId = evaluate('freeHomeData().pages[0].items[2].id');
assert.equal(evaluate('freeHomeCommitMove(sourceId, targetId, 0, "insert", true)'), true);
assert.equal(evaluate('freeHomeData().pages[0].items[2].id'), context.sourceId);
assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);

evaluate('db.freeHomeLayout = freeHomeInitialLayout(); freeHomeLastSaved = JSON.stringify(db.freeHomeLayout)');
context.selectedIds = evaluate('freeHomeData().pages[0].items.slice(0,2).map(item => item.id)');
assert.equal(evaluate('freeHomeCreateFolderFromSelection(freeHomeData().pages[0], selectedIds)'), true);
assert.equal(evaluate('freeHomeData().pages[0].items[0].type'), 'folder');
assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);

// 拖动期间不能保存半成品，否则自动补齐会在最后一页生成副本。
const writes = [];
context.saveGlobalSettings = keys => {
    if (keys.includes('freeHomeLayout')) writes.push(asPlain(context.db.freeHomeLayout));
    return true;
};
context.renderFreeHomeScreen = () => {};
const allApps = asPlain(evaluate('FREE_HOME_APPS')).sort();
function checkUnique(layout) {
    const apps = layout.pages.flatMap(page => page.items.flatMap(item =>
        item.type === 'app' ? [item.appId] : item.type === 'folder' ? item.apps : []));
    assert.deepEqual(apps.sort(), allApps);
}
for (const appId of defaultAppIds) {
    evaluate('db.freeHomeLayout = freeHomeInitialLayout(); freeHomeLastSaved = JSON.stringify(freeHomeData())');
    const [firstPage, secondPage] = context.db.freeHomeLayout.pages;
    const source = secondPage.items.find(item => item.appId === appId);
    const target = secondPage.items.find(item => item.appId !== appId);
    writes.length = 0;
    assert.equal(context.freeHomeCommitMove(source.id, target.id, 1, 'folder'), true);
    const folder = secondPage.items.find(item => item.type === 'folder');
    assert.deepEqual(asPlain(folder.apps), [target.appId, appId]);
    assert.equal(writes.length, 1);
    checkUnique(writes[0]);
    context.freeHomeConfirmDissolve(folder.id);
    assert.equal(writes.length, 2);
    checkUnique(writes[1]);
    assert.equal(secondPage.items.every(item => item.type === 'app'), true);

    // 用勾选方式建文件夹，再从另一页拖入、撤销、重新拖入并解散。
    assert.equal(context.freeHomeCreateFolderFromSelection(firstPage, firstPage.items.slice(0, 2).map(i => i.id)), true);
    const beforeDrag = writes.at(-1);
    const drag = () => {
        const [to, from] = context.db.freeHomeLayout.pages;
        const id = from.items.find(i => i.appId === appId).id;
        assert.equal(context.freeHomeCommitMove(id, to.items[0].id, 0, 'folder'), true);
        assert.equal(to.items[0].apps.at(-1), appId);
        checkUnique(writes.at(-1));
    };
    drag();
    context.freeHomeUndo();
    assert.deepEqual(writes.at(-1), beforeDrag);
    drag();
    context.db.freeHomeLayout = asPlain(writes.at(-1));
    context.freeHomeConfirmDissolve(context.freeHomeData().pages[0].items[0].id);
    checkUnique(writes.at(-1));
    assert.equal(evaluate('freeHomeValidLayout(freeHomeData())'), true);
}

// 模拟旧桌面同时存在跨页副本、文件夹内重复、多个文件夹共享同一应用。
const oldLayout = asPlain(evaluate('freeHomeInitialLayout()'));
const [front, back] = oldLayout.pages;
// 新增邮局后，在第一页放置该图标，给第二页的四条历史重复记录留出格子。
front.items.push(back.items.splice(back.items.findIndex(item => item.appId === 'north-pole-post-app'), 1)[0]);
const note = { id: 'note', type: 'widget', widget: 'note', row: 2, col: 2, settings: { text: '保留位置' } };
front.items.push(note, { id: 'copy', type: 'app', appId: 'arcade-app' });
back.items.push(
    { id: 'keep', type: 'folder', name: '收藏', apps: ['arcade-app', 'watch-together-app', 'arcade-app'] },
    { id: 'single', type: 'folder', apps: ['arcade-app', 'script-app'] },
    { id: 'empty', type: 'folder', apps: ['watch-together-app', 'arcade-app'] },
    { id: 'extra', type: 'app', appId: 'music-screen' }
);
for (const page of oldLayout.pages) assert.equal(context.freeHomeEnsurePositions(page.items), true);
const expectedNote = asPlain(note);
const expectedMusic = asPlain(back.items.find(i => i.appId === 'music-screen'));
const expectedFolder = { ...back.items.find(i => i.id === 'keep'), apps: ['arcade-app', 'watch-together-app'] };
context.db.freeHomeLayout = oldLayout;
writes.length = 0;
context.freeHomeData();
assert.equal(writes.length, 1);
checkUnique(writes[0]);
assert.deepEqual(front.items.find(i => i.id === 'note'), expectedNote);
assert.deepEqual(back.items.find(i => i.id === 'keep'), expectedFolder);
assert.deepEqual(back.items.find(i => i.appId === 'music-screen'), expectedMusic);
assert.equal(back.items.find(i => i.id === 'single').appId, 'script-app');
assert.equal(back.items.some(i => i.id === 'empty'), false);
context.db.freeHomeLayout = asPlain(writes[0]);
assert.deepEqual(asPlain(context.freeHomeData()), writes[0]);
assert.equal(writes.length, 1);

console.log('Free home layout tests passed.');
