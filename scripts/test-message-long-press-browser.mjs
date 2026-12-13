// Isolated messages/profile; synthetic event ordering plus real Chromium touch input.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browsers = require('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const dialog = read('src/html/screens/chat-dialogs.html').split('<!-- Message Edit Modal -->')[1].split('<!-- Insert Message Modal -->')[0];
const fixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/css/chat.css"><link rel="stylesheet" href="/css/base.css">
<style>body{margin:0;font:16px sans-serif}#message-area{height:500px;overflow:auto;scroll-behavior:auto}.message-wrapper{padding:20px;background:#eee}.message-bubble{padding:12px}.modal-overlay{display:none}.modal-overlay.visible{display:flex}</style>
<div id="message-area"><div class="message-wrapper" data-id="m"><div class="message-bubble-row"><div class="message-bubble"><span id="text">偷笑什么：长按测试消息</span></div></div><input id="card-input" value="卡片输入"><div contenteditable="true" id="card-editor"><span>可编辑内容</span></div></div>
<div class="node-divider-wrapper" data-id="node">节点分隔线</div><div style="height:1200px">历史消息</div></div>${dialog}
<div id="chat-room-screen">
    <div id="chat-room-header-default"></div><div id="chat-room-header-select"></div>
    <div class="chat-input-wrapper"><input id="message-input"></div>
    <div id="reply-preview-bar"><span class="reply-preview-name"></span><span class="reply-preview-text"></span></div>
    <div id="multi-select-bar"><span id="multi-select-title"></span><span id="select-count"></span><button id="delete-selected-btn"></button></div>
</div>
<script>
window.selectedMessageIds=new Set();
window.db={characters:[{id:'c',realName:'角色',history:[{id:'m',role:'user',content:'[我的消息：偷笑什么]',timestamp:1000},{id:'node',isNodeBoundary:true,content:'节点',timestamp:2000}]}],groups:[{id:'g',me:{nickname:'我'},history:[{id:'m',role:'user',content:'[我的消息：群聊消息]',timestamp:1000}]}]};
window.currentChatId='c';window.currentChatType='private';window.isInMultiSelectMode=false;window.isDebugMode=false;window.editingMessageId=null;window.isRawEditMode=false;
window.triggerHapticFeedback=()=>{};window.recalculateChatStatus=()=>{};window.renderMessages=()=>{};window.renderChatList=()=>{};window.showToast=()=>{};
window.saved=0;window.saveCharacter=async()=>{saved++;return true};window.saveGroup=async()=>{saved++;return true};
</script><script src="/js/ui.js"></script><script src="/js/chat.js"></script><script src="/js/modules/chat_ops.js"></script><!-- Reactions -->
<script>
window.exitMultiSelectMode=()=>{isInMultiSelectMode=false};
window.menuCount=0;const originalMenu=createContextMenu;createContextMenu=(...args)=>{menuCount++;originalMenu(...args)};
setupMessageLongPress(messageArea);
if (window.OvoMessageReactions) {
    const chat = db.characters[0];
    chat.history[0].reactionEmoji = '🎉';
    const wrapper = document.querySelector('.message-wrapper');
    wrapper.classList.add('sent');
    OvoMessageReactions.decorate(wrapper, chat, chat.history[0]);
}
window.touch=(type,selector='#text',points=[[80,60]])=>{
 const target=document.querySelector(selector),touches=points.map(([clientX,clientY],identifier)=>({identifier,clientX,clientY,target}));
 const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,'touches',{value:touches});target.dispatchEvent(e);return e.defaultPrevented;
};
window.context=(selector='#text',pointerType='touch',button=2)=>{const e=new PointerEvent('contextmenu',{bubbles:true,cancelable:true,pointerType,button,clientX:80,clientY:60});document.querySelector(selector).dispatchEvent(e);return e.defaultPrevented};
window.selectText=()=>{const range=document.createRange();range.selectNodeContents(document.querySelector('#text'));getSelection().removeAllRanges();getSelection().addRange(range)};
</script>`;
const settingsFixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/css/settings.css">
<form id="customize-form"></form>
<script src="/js/modules/chat_ops.js"></script><script src="/js/settings/customize-settings.js"></script>
<script>
window.db = {};
window.DEFAULT_NIGHT_MODE_CSS = '';
window.HOME_PLACEHOLDER_APPS = {};
window.defaultIcons = new Proxy({}, { get: () => ({name:'应用', url:'data:,'}) });
window.resolveHomeImage = () => '';
for (const name of ['GlobalCss','Font','Sound','Widget','WidgetWallpaper','Icon','Name','Voice']) {
    window['populate' + name + 'PresetSelect'] = () => {};
}
window.setupNightModeBindings = window.setupStatusBarBindings = () => {};
setupCustomizeApp();
renderCustomizeForm();
</script>`;
const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(req.url.split('?')[0]);
    if (pathname === '/') {
        res.setHeader('Content-Type', 'text/html;charset=utf-8');
        const params = new URL(req.url, 'http://localhost').searchParams;
        if (params.has('settings')) return res.end(settingsFixture);
        const reactions = params.has('reactions');
        res.end(reactions ? fixture.replace('<!-- Reactions -->', '<script src="/js/modules/chat-render/message-reactions.js"></script><script src="/js/modules/interactive-messages.js"></script>') : fixture);
        return;
    }
    const target = path.resolve(root, '.' + pathname);
    if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try { res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(target)); }
    catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const engine = process.env.OVO_TEST_BROWSER === 'webkit' ? 'webkit' : 'chromium';
let browser;
try {
    browser = await browsers[engine].launch({ headless: true, ...(engine === 'chromium' && process.env.OVO_TEST_CHROMIUM ? { executablePath: process.env.OVO_TEST_CHROMIUM } : {}) });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort());
    const reset = async () => { await page.goto(`http://127.0.0.1:${server.address().port}`); await page.waitForFunction(() => typeof touch === 'function'); };
    const count = () => page.evaluate(() => menuCount);
    await reset();
    assert.equal(await page.locator('#text').evaluate(el => getComputedStyle(el).getPropertyValue('user-select') || getComputedStyle(el).getPropertyValue('-webkit-user-select')), 'none');
    for (const selector of ['#card-input', '#card-editor span', '#message-edit-textarea']) {
        assert.notEqual(await page.locator(selector).evaluate(el => getComputedStyle(el).getPropertyValue('user-select') || getComputedStyle(el).getPropertyValue('-webkit-user-select')), 'none', selector);
    }

    // Android contextmenu before our timer must open once, even after selection starts.
    await page.evaluate(() => { touch('touchstart'); selectText(); });
    assert.equal(await page.evaluate(() => context()), true);
    await page.waitForTimeout(450);
    assert.equal(await count(), 1);
    assert.equal(await page.evaluate(() => getSelection().isCollapsed), true);
    assert.equal(await page.evaluate(() => context()), true);
    assert.equal(await count(), 1, 'late native contextmenu must not duplicate the menu');
    assert.equal(await page.evaluate(() => touch('touchend', '#text', [])), true);
    await page.evaluate(() => document.querySelector('#text').click());
    assert.equal(await page.locator('.context-menu').count(), 1, 'release click must not dismiss the menu');
    await page.locator('.context-menu').getByText('编辑', { exact: true }).waitFor();
    await page.locator('.context-menu').getByText('删除', { exact: true }).waitFor();

    // Actual edit action and persistence for private chat and group chat.
    for (const type of ['private', 'group']) {
        if (type === 'group') {
            await page.evaluate(() => { currentChatType='group';currentChatId='g';touch('touchstart');context();touch('touchend','#text',[]); });
        }
        await page.locator('.context-menu-item').filter({ hasText: /^编辑$/ }).click();
        assert.equal(await page.locator('#message-edit-modal').evaluate(el => el.classList.contains('visible')), true);
        await page.locator('#message-edit-textarea').fill('长按后修改成功');
        await page.evaluate(() => saveMessageEdit());
        assert.ok(await page.evaluate(() => (currentChatType==='group'?db.groups[0]:db.characters[0]).history[0].content.includes('长按后修改成功')));
    }
    assert.equal(await page.evaluate(() => saved), 2);

    // Timer path, existing selection, small jitter, and legacy MouseEvent-shaped contextmenu.
    await reset();
    await page.evaluate(() => { selectText();touch('touchstart');touch('touchmove','#text',[[82,62]]); });
    await page.waitForTimeout(450);
    assert.equal(await count(), 1);
    assert.equal(await page.evaluate(() => context('#text', '', 0)), true);
    assert.equal(await count(), 1);

    for (const cancel of ['move', 'end', 'cancel', 'multitouch', 'scroll', 'removed']) {
        await reset();
        await page.evaluate(kind => {
            touch('touchstart');
            if(kind==='move')touch('touchmove','#text',[[80,90]]);
            if(kind==='end')touch('touchend','#text',[]);
            if(kind==='cancel')touch('touchcancel','#text',[]);
            if(kind==='multitouch')touch('touchstart','#text',[[80,60],[100,60]]);
            if(kind==='scroll')document.querySelector('#message-area').dispatchEvent(new Event('scroll'));
            if(kind==='removed')document.querySelector('.message-wrapper').remove();
            if(kind!=='removed')context();
        }, cancel);
        await page.waitForTimeout(450);
        assert.equal(await count(), 0, cancel + ' must not open a menu');
    }
    await reset();
    await page.evaluate(() => { isInMultiSelectMode=true;touch('touchstart');context(); });
    await page.waitForTimeout(450);
    assert.equal(await count(), 0);
    for (const selector of ['#card-input', '#card-editor span']) {
        await reset();
        await page.evaluate(selector => touch('touchstart',selector), selector);
        assert.equal(await page.evaluate(selector => context(selector), selector), false);
        await page.waitForTimeout(450);
        assert.equal(await count(), 0, selector + ' keeps native editing');
    }
    await reset();
    await page.evaluate(() => { touch('touchstart','.node-divider-wrapper');context('.node-divider-wrapper'); });
    assert.equal(await count(), 1, 'node actions work');

    // Real Chromium input also exercises browser-generated events and touch scrolling.
    if (engine === 'chromium') {
        await reset();
        const cdp = await context.newCDPSession(page);
        const box = await page.locator('#text').boundingBox();
        const point = { x: box.x + 20, y: box.y + 8 };
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
        await page.waitForTimeout(600);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForTimeout(100);
        assert.equal(await count(), 1);
        assert.equal(await page.locator('.context-menu').count(), 1);
        await reset();
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:120,y:100}]});
        for (let y=90;y>=30;y-=10) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:120,y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForTimeout(450);
        assert.equal(await count(), 0);
        assert.ok(await page.locator('#message-area').evaluate(el => el.scrollTop > 0), 'touch scrolling still works');
    }
    const desktop = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    await desktop.goto(`http://127.0.0.1:${server.address().port}`);
    assert.notEqual(await desktop.locator('#text').evaluate(el => getComputedStyle(el).getPropertyValue('user-select') || getComputedStyle(el).getPropertyValue('-webkit-user-select')), 'none');
    await desktop.evaluate(() => selectText());
    assert.equal(await desktop.evaluate(() => context('#text','mouse')), false, 'desktop selected text keeps native menu');
    await desktop.evaluate(() => getSelection().removeAllRanges());
    assert.equal(await desktop.evaluate(() => context('#text','mouse')), true);
    assert.equal(await desktop.locator('.context-menu').count(), 1);

    const reactionUrl = `http://127.0.0.1:${server.address().port}/?reactions`;
    await page.setViewportSize({ width: 320, height: 430 });
    await page.goto(reactionUrl);
    const reactionDialog = page.getByRole('dialog', { name: '消息操作' });
    const toolbar = reactionDialog.getByRole('group', { name: '常用表情' });
    const actions = page.locator('.ovo-reaction-actions');
    const library = page.locator('.ovo-reaction-library');
    const more = toolbar.getByRole('button', { name: '更多表情' });
    const bubble = page.locator('.message-bubble');
    const badges = page.locator('.ovo-message-reactions');
    const plate = badges.locator('svg.ovo-message-reaction-plate');
    const badge = page.locator('.ovo-message-reaction');
    const badgeCount = page.locator('.ovo-message-reaction-count');
    const openWithTouch = async () => {
        await page.evaluate(() => { touch('touchstart'); context(); touch('touchend', '#text', []); });
        await reactionDialog.waitFor();
    };
    const closeAndRestoreFocus = async () => {
        await reactionDialog.waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement.matches('.message-bubble'));
    };

    assert.equal(await badge.textContent(), '🎉');
    assert.equal(await badgeCount.count(), 0);
    const badgeBox = await badge.boundingBox();
    const bubbleBox = await bubble.boundingBox();
    const clearBackground = 'rgba(0, 0, 0, 0)';
    assert.equal(badgeBox.width, badgeBox.height, 'the badge keeps its square touch target');
    assert.equal(await badge.evaluate(el => getComputedStyle(el).backgroundColor), clearBackground);
    assert.equal(await badge.evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
    assert.ok(badgeBox.y < bubbleBox.y && badgeBox.x < bubbleBox.x, 'sent badges sit at the upper left');
    assert.equal(await plate.count(), 1);
    assert.equal(await plate.locator('circle').count(), 1, 'only the small dot is a separate circle');
    assert.equal(await plate.locator('path').count(), 1);
    assert.equal((await plate.locator('path').getAttribute('d')).match(/\bM\b/g).length, 1,
        'the main circle and the middle dot share a single continuous outline');
    assert.deepEqual(await plate.locator('path').evaluate(el => {
        const style = getComputedStyle(el);
        return [style.fill, style.stroke, style.strokeWidth];
    }), ['rgba(255, 255, 255, 0.9)', 'rgb(255, 255, 255)', '1px']);
    assert.equal(await plate.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a), -1);
    assert.match(await badges.evaluate(el => getComputedStyle(el).filter), /drop-shadow\(rgba\(0, 0, 0, 0\.08\) 0px 4px 10px\)/);
    const longPressBubble = async () => {
        if (engine !== 'chromium') return openWithTouch();
        const cdp = await context.newCDPSession(page);
        const box = await page.locator('#text').boundingBox();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 15, y: box.y + 8 }] });
        await reactionDialog.waitFor();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        assert.equal(await reactionDialog.isVisible(), true);
    };
    await longPressBubble();
    assert.equal(await toolbar.getByRole('button').count(), 7);
    assert.deepEqual(await actions.getByRole('button').allTextContents(), [
        '引用', '编辑', '转发', '生成图片', '收藏', '多选收藏', '插入节点', '进入调试', '撤回', '删除'
    ]);
    assert.equal(await actions.locator('.ovo-reaction-action-group').count(), 3);
    assert.equal(await actions.locator('button > svg[aria-hidden="true"]').count(), 10);
    assert.notEqual(await page.locator('.ovo-reaction-shade').evaluate(el => getComputedStyle(el).clipPath), 'none');
    const toolbarBox = await toolbar.boundingBox();
    const actionsBox = await actions.boundingBox();
    assert.ok(toolbarBox.x >= 0 && toolbarBox.x + toolbarBox.width <= 320);
    assert.ok(actionsBox.y >= toolbarBox.y + toolbarBox.height || actionsBox.y + actionsBox.height <= toolbarBox.y);
    assert.ok(actionsBox.y + actionsBox.height <= 430);
    await actions.getByRole('button', { name: '删除' }).scrollIntoViewIfNeeded();
    const menuScroll = await actions.evaluate(el => el.scrollTop);
    assert.ok(menuScroll > 0, 'the final action is reachable by scrolling');
    await more.tap();
    await library.waitFor();
    await library.getByRole('button', { name: '不赞同' }).scrollIntoViewIfNeeded();
    assert.equal(await library.getByRole('button', { name: '不赞同' }).isVisible(), true);
    assert.equal(await actions.isVisible(), false);
    await page.keyboard.press('Escape');
    assert.equal(await library.isVisible(), false);
    assert.equal(await more.evaluate(el => el === document.activeElement), true);
    assert.equal(await actions.evaluate(el => el.scrollTop), menuScroll);
    await more.tap();
    await page.touchscreen.tap(2, 2);
    assert.equal(await library.isVisible(), false, 'the first backdrop tap collapses more reactions');
    assert.equal(await reactionDialog.isVisible(), true);
    await more.tap();
    await page.evaluate(() => history.back());
    await library.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => history.state?.ovoReactionMenu);
    await page.evaluate(() => history.back());
    await closeAndRestoreFocus();

    // Shared local library, nested editor and historical badges at 320px.
    await longPressBubble();
    await more.tap();
    const add = library.getByRole('button', { name: '添加表情' });
    const editor = page.locator('.ovo-reaction-editor');
    const field = editor.getByRole('textbox');
    const submit = editor.getByRole('button', { name: '添加', exact: true });
    const custom = library.getByRole('button', { name: '👩🏽‍💻' });
    assert.deepEqual((await library.locator('.ovo-reaction-emoji').allTextContents()).slice(-5), ['😋', '🫪', '😚', '😇', '🙄']);
    await add.tap();
    await field.fill('混入文字🥳');
    await submit.tap();
    assert.match(await editor.innerText(), /请只输入表情/);
    await field.fill('❤😋🙄');
    await submit.tap();
    assert.match(await editor.innerText(), /已经在表情库/);
    await field.fill('🥳🥳😋 🇨🇳1️⃣🐣🐤🐥🐝🪿🦉🦊🐢🦆🦋🐶🐯🐱🐰🦁🐸🐻🐼🦄🦚🐵👩🏽‍💻');
    await submit.tap();
    await editor.waitFor({ state: 'detached' });
    assert.equal(await add.evaluate(el => el === document.activeElement), true);
    assert.equal(await library.getByRole('button', { name: '🥳' }).count(), 1);
    assert.equal(await library.getByRole('button', { name: '🇨🇳' }).count(), 1);
    assert.equal(await library.getByRole('button', { name: '1️⃣' }).count(), 1);
    assert.equal(await custom.count(), 1);
    const scroll = await library.evaluate(el => el.scrollTop);
    assert.ok(scroll > 0);
    for (const action of ['escape', 'backdrop', 'back']) {
        await add.tap();
        assert.equal(await field.evaluate(el => el === document.activeElement), true);
        if (action === 'escape') await page.keyboard.press('Escape');
        if (action === 'backdrop') await page.touchscreen.tap(2, 2);
        if (action === 'back') await page.evaluate(() => history.back());
        await editor.waitFor({ state: 'detached' });
        assert.equal(await library.evaluate(el => el.scrollTop), scroll);
        assert.equal(await add.evaluate(el => el === document.activeElement), true);
    }
    await page.reload();
    await openWithTouch();
    await more.tap();
    if (engine === 'chromium') {
        const cdp = await context.newCDPSession(page);
        const box = await library.boundingBox();
        const point = { x: box.x + 55, y: box.y + box.height - 20 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        for (let n = 1; n <= 10; n++) await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ x: point.x, y: point.y - n * 13 }]
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForFunction(() => document.querySelector('.ovo-reaction-library').scrollTop > 0);
        await cdp.detach();
    }
    await custom.tap();
    await closeAndRestoreFocus();
    await page.waitForFunction(() => db.characters[0].history[0].selfReactionEmoji === '👩🏽‍💻');
    assert.ok(await page.evaluate(() => OvoMessageReactions.prompt(db.characters[0], [{text:'测试'}]).includes('👩🏽‍💻')));
    await openWithTouch();
    await more.tap();
    await custom.scrollIntoViewIfNeeded();
    if (engine === 'chromium') {
        const cdp = await context.newCDPSession(page);
        const box = await custom.boundingBox();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x:box.x+15, y:box.y+15}] });
        await editor.waitFor({ timeout: 3000 });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
    } else await custom.press('Delete');
    await editor.getByText('取消').tap();
    assert.equal(await custom.evaluate(el => el === document.activeElement), true);
    await custom.press('Delete');
    await editor.getByRole('button', { name: '移出', exact: true }).tap();
    assert.equal(await custom.count(), 0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await closeAndRestoreFocus();
    await page.evaluate(() => OvoMessageReactions.decorate(document.querySelector('.message-wrapper'), db.characters[0], db.characters[0].history[0]));
    assert.equal(await badges.getByText('👩🏽‍💻', { exact: true }).count(), 1);
    await page.evaluate(() => {
        const api = OvoMessageReactions;
        const chat = db.characters[0];
        chat.characterMessageReactionsEnabled = true;
        const { choice } = api.readReply('<表态>1 🍉</表态>');
        api.stageReply(chat, api.prepareRound(chat, chat.history), choice).finish(true);
    });
    await page.reload();
    await openWithTouch();
    await more.tap();
    assert.equal(await custom.count(), 0);
    await library.getByRole('button', { name: '🍉' }).tap();
    await closeAndRestoreFocus();
    await badges.getByText('🍉', { exact: true }).waitFor();
    await page.reload();
    console.log('Custom reaction library passed.');

    await openWithTouch();
    await toolbar.getByRole('button', { name: '庆祝' }).tap();
    await closeAndRestoreFocus();
    await badgeCount.waitFor();
    assert.equal(await badgeCount.textContent(), '2');
    assert.deepEqual(await badgeCount.evaluate(el => {
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.borderTopColor];
    }), ['rgb(247, 247, 247)', 'rgb(255, 255, 255)']);
    assert.equal(await badge.count(), 1);
    assert.equal(await plate.getAttribute('viewBox'), '0 0 28 38');
    assert.equal(await badge.getAttribute('aria-label'), '撤销表态：庆祝，共 2 个表态');
    await openWithTouch();
    assert.equal(await badgeCount.evaluate(el => {
        const shade = document.querySelector('.ovo-reaction-shade');
        const pathData = getComputedStyle(shade).clipPath.split('"')[1];
        const rect = el.getBoundingClientRect();
        const shadeRect = shade.getBoundingClientRect();
        const canvas = document.createElement('canvas').getContext('2d');
        return canvas.isPointInPath(new Path2D(pathData), rect.left - shadeRect.left + rect.width / 2,
            rect.top - shadeRect.top + rect.height / 2, 'evenodd');
    }), false, 'the open menu leaves the count inside the clear area of the shade');
    await page.touchscreen.tap(2, 2);
    await closeAndRestoreFocus();
    await page.getByRole('button', { name: /撤销表态：庆祝/ }).tap();
    await badgeCount.waitFor({ state: 'detached' });
    assert.equal(await badge.textContent(), '🎉');
    assert.equal(await page.evaluate(() => db.characters[0].history[0].reactionEmoji), '🎉');
    await openWithTouch();
    await more.tap();
    await library.getByRole('button', { name: '不赞同' }).tap();
    await closeAndRestoreFocus();
    await badge.first().filter({ hasText: '👎' }).waitFor();
    assert.deepEqual(await badge.allTextContents(), ['👎', '🎉']);
    assert.equal(await badgeCount.count(), 0);
    assert.equal(await plate.count(), 1, 'the two reactions share one plate');
    assert.equal(await plate.getAttribute('viewBox'), '-32 0 60 38');
    assert.equal(await plate.locator('circle').count(), 1);
    const ownBox = await badge.first().boundingBox();
    const roleBox = await badge.last().boundingBox();
    assert.ok(ownBox.x + ownBox.width <= roleBox.x && roleBox.x + roleBox.width <= 320);
    await page.evaluate(() => document.documentElement.dataset.ovoTheme = 'dark');
    await openWithTouch();
    assert.equal(await actions.evaluate(el => getComputedStyle(el).color), 'rgb(230, 237, 241)');
    assert.equal(await plate.locator('path').evaluate(el => getComputedStyle(el).fill), 'rgba(255, 255, 255, 0.9)');
    await page.touchscreen.tap(2, 2);
    await closeAndRestoreFocus();

    desktop.on('pageerror', error => errors.push(error.message));
    await desktop.goto(reactionUrl);
    await desktop.locator('#text').click({ button: 'right' });
    await desktop.getByRole('dialog', { name: '消息操作' }).getByRole('button', { name: '编辑', exact: true }).click();
    await desktop.locator('#message-edit-textarea').fill('新版菜单编辑成功');
    await desktop.evaluate(() => saveMessageEdit());
    assert.ok(await desktop.evaluate(() => db.characters[0].history[0].content.includes('新版菜单编辑成功')));
    await bubble.focus();
    await page.keyboard.press('Shift+F10');
    await reactionDialog.waitFor();
    await page.keyboard.press('Escape');
    await closeAndRestoreFocus();

    await page.evaluate(() => {
        const chat = db.characters[0];
        const message = { id: 'interactive', role: 'assistant', timestamp: 1000, reactionEmoji: '❤️', interactive: { disabled: true } };
        InteractiveMessages.apply(message, '<uwuxjc><button type="button">互动卡片</button></uwuxjc>', 'html');
        chat.history.push(message);
        const wrapper = InteractiveMessages.messageElement(message, chat, 'private', false);
        messageArea.prepend(wrapper);
        OvoMessageReactions.decorate(wrapper, chat, message);
    });
    const card = page.locator('[data-id="interactive"]');
    const cardBubble = card.locator('.ovo-interactive');
    const cardPlate = card.locator('.ovo-message-reaction-plate');
    const cardBadge = card.getByRole('button', { name: '撤销表态：爱心' });
    const cardBox = await cardBubble.boundingBox();
    const cardBadgeBox = await cardBadge.boundingBox();
    assert.ok(cardBadgeBox.y < cardBox.y && Math.abs(cardBadgeBox.x + cardBadgeBox.width - cardBox.x - cardBox.width) <= 8,
        'received card badges stay visible at the upper right, outside the clipped card');
    assert.equal(await cardPlate.evaluate(el => getComputedStyle(el).transform), 'none');
    await cardBadge.tap();
    await cardBadge.waitFor({ state: 'detached' });

    const settingsUrl = reactionUrl.replace('?reactions', '?settings');
    const systemTab = page.getByRole('button', { name: '系统美化' });
    const classic = page.getByRole('radio', { name: /经典版/ });
    const modern = page.getByRole('radio', { name: /新版/ });
    await page.goto(settingsUrl);
    await systemTab.tap();
    assert.equal(await modern.isChecked(), true);
    await page.getByText('经典版 · 旧版横排按钮').tap();
    assert.equal(await classic.isChecked(), true);
    await page.reload();
    await systemTab.tap();
    assert.equal(await classic.isChecked(), true, 'classic preference survives reload');
    await page.goto(reactionUrl);
    await longPressBubble();
    assert.deepEqual(await actions.getByRole('button').allTextContents(), [
        '编辑', '引用', '撤回', '收藏', '进入调试', '插入节点', '生成图片', '删除', '多选收藏', '转发'
    ]);
    const classicButtons = actions.locator('.context-menu-item');
    const editBox = await classicButtons.first().boundingBox();
    const quoteBox = await classicButtons.nth(1).boundingBox();
    assert.ok(quoteBox.x > editBox.x && quoteBox.y === editBox.y, 'classic buttons share a row');
    assert.ok(await actions.evaluate(el => el.scrollWidth === el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
    await page.setViewportSize({ width: 320, height: 340 });
    await classicButtons.last().scrollIntoViewIfNeeded();
    const classicScroll = await actions.evaluate(el => el.scrollTop);
    assert.ok(classicScroll > 0);
    await more.tap();
    await library.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await more.evaluate(el => document.activeElement === el), true);
    assert.equal(await actions.evaluate(el => el.scrollTop), classicScroll);
    await page.touchscreen.tap(2, 2);
    await closeAndRestoreFocus();
    await page.setViewportSize({ width: 320, height: 430 });
    await openWithTouch();
    await more.tap();
    await library.getByRole('button', { name: '不赞同' }).tap();
    await closeAndRestoreFocus();
    await badge.first().filter({ hasText: '👎' }).waitFor();
    await openWithTouch();
    await actions.getByRole('button', { name: '编辑', exact: true }).tap();
    await page.locator('#message-edit-textarea').fill('经典版编辑成功');
    await page.evaluate(() => saveMessageEdit());
    assert.ok(await page.evaluate(() => db.characters[0].history[0].content.includes('经典版编辑成功')));

    await desktop.goto(settingsUrl);
    await desktop.getByRole('button', { name: '系统美化' }).click();
    await desktop.getByRole('radio', { name: /经典版/ }).check();
    await desktop.goto(reactionUrl);
    await desktop.locator('#text').click({ button: 'right' });
    await desktop.locator('.ovo-reaction-actions.is-classic').waitFor();
    await desktop.getByRole('button', { name: '更多表情' }).click();
    await desktop.evaluate(() => history.back());
    await desktop.locator('.ovo-reaction-library').waitFor({ state: 'hidden' });
    await desktop.waitForFunction(() => history.state?.ovoReactionMenu);
    await desktop.keyboard.press('Escape');
    await desktop.waitForFunction(() => document.activeElement.matches('.message-bubble'));

    for (const style of ['classic', 'modern']) {
        await page.goto(reactionUrl);
        await openWithTouch();
        assert.equal(await classicButtons.count() > 0, style === 'classic');
        await actions.getByRole('button', { name: '引用' }).tap();
        await page.locator('#reply-preview-bar.visible').waitFor({ state: 'attached' });
        assert.equal(await page.locator('.reply-preview-text').textContent(), '偷笑什么');
        await page.reload();
        await openWithTouch();
        await actions.getByRole('button', { name: '删除' }).tap();
        await page.locator('.message-wrapper.multi-select-selected').waitFor();
        assert.equal(await page.evaluate(() => currentMultiSelectMode === 'delete' && selectedMessageIds.has('m')), true);
        if (style === 'classic') {
            await page.reload();
            await page.evaluate(() => { currentChatType = 'group'; currentChatId = 'g'; context(); });
            await page.locator('.context-menu').waitFor();
            assert.equal(await reactionDialog.count(), 0);
            await page.goto(settingsUrl);
            await systemTab.tap();
            await modern.check();
        }
    }
    assert.deepEqual(errors, []);
    console.log(`${engine}: menu preferences, classic and modern controls, editing, quote, delete selection, reactions, dark theme and nested dialog dismissal passed.`);
} finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
}
