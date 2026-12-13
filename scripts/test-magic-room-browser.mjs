// Requires Playwright on NODE_PATH, like test-interactive-messages-browser.mjs.
// Uses an isolated in-memory database; never reads the user's browser storage.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const { chromium, webkit } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const markup = read('src/html/screens/magic-storage-peek.html').split('        <div id="storage-analysis-screen"')[0];
const cotMarkup = read('src/html/screens/general-settings.html')
    .split('        <div id="cot-settings-screen"')[1]
    .split('        <div id="status-bar-manager-screen"')[0];
const initial = {
    magicRoom: { customPromptEnabled: false, momentsPrompts: { post: '保留的旧动态提示词' }, presets: [{name:'旧源码预设',template:'旧模板 {{角色名}}'}] },
    characters: [{id:'c1',realName:'测试角色',myName:'测试用户',persona:'测试人设',myPersona:'用户设定',history:[],nodes:[],memoryJournals:[]}],
    apiSettings:{}, groups:[],worldBooks:[],favorites:[],myStickers:[],piggyBank:{},forumSettings:{},cotSettings:{},bubbleCssPresets:{},forumMessages:[],
    keepAliveCodeEnabled:false,keepAliveAutoWakeEnabled:false,keepAliveAudioEnabled:false
};
const harness = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-title" content="UwU">
<link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/layout.css"><link rel="stylesheet" href="/css/settings.css"><link rel="stylesheet" href="/css/modules/cot_settings.css">
<div class="phone-screen">${markup}<div id="cot-settings-screen"${cotMarkup}</div><div id="keep-alive-audio-modal" class="modal-overlay"><div class="modal-window"><button id="close-keep-alive-audio-btn">关闭音频配置</button></div></div>
<script>
window.db=${JSON.stringify(initial)};window.notices=[];window.exports=[];window.saved=[];window.promptAnswers=[];window.confirmAnswer=true;
const storageKey='ovo-magic-room-test-settings';
Object.assign(db,JSON.parse(sessionStorage.getItem(storageKey)||'{}'));
window.persisted=structuredClone(db);
window.showToast=v=>notices.push(v);window.customConfirm=async()=>confirmAnswer;window.customPrompt=async()=>promptAnswers.shift();window.confirm=()=>confirmAnswer;
window.saveGlobalSettings=async keys=>{
    if(window.failNextSettingsWrite){window.failNextSettingsWrite=false;return false;}
    const values=Object.fromEntries(keys.map(key=>[key,structuredClone(db[key])]));
    if(window.pauseNextSettingsWrite){
        window.pauseNextSettingsWrite=false;
        await new Promise(resolve=>{window.releaseSettingsWrite=resolve;});
    }
    Object.assign(persisted,values);
    sessionStorage.setItem(storageKey,JSON.stringify(persisted));
    saved.push({keys,db:structuredClone(persisted)});
    return true;
};
window.saveData=async()=>true;
window.OvoFileDownload={save:async(blob,name)=>exports.push({name,text:await blob.text()})};
window.filterArchivedNodeMessages=(chat,history=chat.history)=>history;
window.getLocalTimeInTimezone=()=> '2026年10月22日 12:00';
window.getImageProviderOrder=()=>[];window.isImageProviderConfigured=()=>false;window.getAvailablePrivateStickers=()=>[];
window.getMemoryTableContextBlock=()=>'';window.getVectorMemoryContextBlock=()=>'';window.filterHistoryForAI=(_,h)=>h;window.pad=v=>String(v).padStart(2,'0');
window.showSystemNotification=async data=>{window.testNotification=data};
Object.defineProperty(window,'Notification',{configurable:true,value:class{static permission='default';static async requestPermission(){this.permission='granted';return 'granted'}}});
</script>
<script src="/js/generated/notification-policy.js"></script><script src="/js/core/notification-runtime.js"></script><script src="/js/settings/notification-settings.js"></script>
<script>OvoNotificationRuntime.send=async data=>{window.testNotification=data};</script>
<script src="/js/modules/worldbook/import-export.js"></script><script src="/js/modules/chat-ai/context-and-image.js"></script><script src="/js/modules/chat-ai/prompt-helpers.js"></script><script src="/js/modules/chat-ai/private-prompt.js"></script><script src="/js/group-chat/settings-and-prompt.js"></script>
<script src="/js/modules/chat-ai/prompt-studio.js"></script><script src="/js/settings/prompt-studio-settings.js"></script><script src="/js/settings/magic-room-settings.js"></script><script src="/js/modules/keep_alive.js"></script><script src="/js/modules/cot_settings.js"></script>
<script>document.getElementById('magic-room-screen').classList.add('active');setupMagicRoomApp();KeepAliveModule.bindEvents();KeepAliveModule.restoreSettings();</script></html>`;
let replayData=null;
const server=http.createServer((req,res)=>{
    if(req.url==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(harness);return;}
    if(req.url==='/replay'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(harness.replace('window.db='+JSON.stringify(initial),'window.db='+JSON.stringify(replayData)));return;}
    const file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));
    if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
    try{res.setHeader('Content-Type',file.endsWith('.css')?'text/css':'text/javascript');res.end(fs.readFileSync(file));}
    catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browserType=process.env.OVO_TEST_BROWSER==='webkit'?webkit:chromium;
const browser=await browserType.launch({headless:true,...(process.env.OVO_TEST_CHROMIUM?{executablePath:process.env.OVO_TEST_CHROMIUM}:{})}).catch(error=>{server.close();throw error;});
const screenshotDir=process.env.OVO_MAGIC_SCREENSHOTS;
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    await page.clock.setFixedTime(new Date('2026-10-25T04:00:00Z'));
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const previewErrors=[];
    page.on('console',message=>{
        if(message.type()==='error'&&message.text().startsWith('System prompt preview failed:')) previewErrors.push(message.text());
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const app=page.locator('#magic-room-screen');
    if(screenshotDir)await app.screenshot({path:path.join(screenshotDir,'magic-room-final.png'),animations:'disabled'});
    const draft=()=>page.evaluate(()=>PromptStudioUI.getDraft());
    const openItem=async id=>{
        const card=page.locator(`[data-item-id="${id}"]`);
        await card.evaluate(el=>{el.closest('details').open=true;});
        const button=card.locator('.prompt-studio-edit-btn');
        await button.click();
        const dialog=page.locator('#prompt-studio-editor-modal [role="dialog"]');
        assert.ok(await dialog.isVisible());
        assert.equal(await page.locator('#prompt-studio-item-list textarea').count(),0,'editing must not expand the list');
        return dialog;
    };
    const chooseTab=async name=>page.locator(`[data-magic-room-tab="${name}"]`).click();
    assert.equal(await page.locator('#magic-room-save-btn, .magic-room-savebar').count(),0);
    const customPromptSwitch=page.locator('#magic-room-custom-prompt-enabled');
    assert.equal(await page.evaluate(()=>PromptStudio.compile(db.characters[0],{preview:true})),null);

    // All three views share the preview dialog and work with customization switched off.
    await page.setViewportSize({width:320,height:640});
    const previewButton=page.locator('#prompt-studio-preview');
    const previewDialog=page.getByRole('dialog',{name:'最终提示词预览',exact:true});
    const previewScope=previewDialog.getByLabel('聊天类型');
    const previewText=previewDialog.locator('#prompt-studio-preview-content');
    const previewNote=previewDialog.getByRole('status');
    await previewButton.tap();
    assert.match(await previewText.innerText(),/测试角色/,previewErrors.join('\n'));
    assert.ok(await app.locator('main').evaluate(el=>el.inert));
    await previewScope.selectOption('group');
    assert.match(await previewNote.innerText(),/没有可预览的群聊/);
    assert.ok(await previewDialog.getByLabel('群聊',{exact:true}).isDisabled());
    await page.evaluate(()=>{
        const member={id:'m1',realName:'群成员甲',groupNickname:'小甲',persona:'爱收集邮票'};
        const group={id:'g1',name:'周末群',me:{nickname:'群主'},members:[member],showNotice:true,notice:'周六见面',worldBookIds:['group-book'],history:[]};
        db.groups.push(group,{...group,id:'g2',name:'书友群',notice:'周日读书'});
        db.worldBooks.push({id:'group-book',position:'before',content:'群聊世界书资料'},{id:'offline-book',position:'before',content:'线下世界书资料'});
        db.characters.push({
            ...db.characters[0],id:'c2',realName:'线下角色',activeNodeId:'saved-scene',offlineWorldBookIds:['offline-book'],
            nodes:[{id:'saved-scene',name:'雨天书店',type:'spinoff',spinoffMode:'offline',prompt:'雨天书店剧情说明',customConfig:{replyWordCount:{min:300,max:450}}}]
        });
        window.previewDataBefore=JSON.stringify(db);
    });
    await previewScope.selectOption('offline');
    assert.match(await previewNote.innerText(),/默认线下示例/,previewErrors.join('\n'));
    assert.match(await previewText.innerText(),/当前已进入线下模式/);
    await previewDialog.getByLabel('角色',{exact:true}).selectOption('c2');
    assert.match(await previewNote.innerText(),/当前线下剧情 · 雨天书店/);
    assert.match(await previewText.innerText(),/雨天书店剧情说明/);
    assert.match(await previewText.innerText(),/线下世界书资料/);
    assert.match(await previewText.innerText(),/300[^\n]*450/);
    await previewScope.selectOption('group');
    assert.match(await previewText.innerText(),/周六见面/);
    assert.match(await previewText.innerText(),/爱收集邮票/);
    assert.match(await previewText.innerText(),/群聊世界书资料/);
    await previewDialog.getByLabel('群聊',{exact:true}).selectOption('g2');
    assert.match(await previewText.innerText(),/周日读书/);
    const previewBody=previewDialog.locator('.prompt-studio-dialog-body');
    await previewBody.hover();
    await page.mouse.wheel(0,350);
    await page.waitForFunction(()=>document.querySelector('#prompt-studio-preview-panel-modal .prompt-studio-dialog-body').scrollTop>0);
    assert.ok(await previewDialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.keyboard.press('Escape');
    assert.ok(await previewDialog.isHidden());
    assert.ok(await previewButton.evaluate(el=>document.activeElement===el));
    await page.waitForFunction(()=>!history.state?.ovoPromptPreview);
    await previewButton.tap();
    assert.equal(await previewDialog.getByLabel('群聊',{exact:true}).inputValue(),'g2');
    await page.goBack();
    assert.ok(await previewDialog.isHidden());
    assert.ok(await previewButton.evaluate(el=>document.activeElement===el));
    assert.equal(await app.locator('main').evaluate(el=>el.inert),false);
    assert.ok(await page.evaluate(()=>JSON.stringify(db)===window.previewDataBefore));
    await previewButton.tap();
    await previewScope.selectOption('private');
    await previewDialog.getByLabel('角色',{exact:true}).selectOption('c2');
    assert.doesNotMatch(await previewText.innerText(),/雨天书店剧情说明|线下世界书资料/);
    await previewDialog.getByLabel('角色',{exact:true}).selectOption('c1');
    await page.locator('#prompt-studio-preview-panel-modal').tap({position:{x:2,y:2}});
    assert.ok(await previewDialog.isHidden());
    assert.ok(await previewButton.evaluate(el=>document.activeElement===el));
    await page.waitForFunction(()=>!history.state?.ovoPromptPreview);
    await page.evaluate(()=>{db.characters.pop();db.groups=[];db.worldBooks=[];});
    await page.setViewportSize({width:390,height:844});

    await customPromptSwitch.check();
    assert.equal(await page.evaluate(()=>persisted.magicRoom.customPromptEnabled),true);
    assert.equal(await page.evaluate(()=>persisted.magicRoom.customPromptItems),undefined);
    assert.match(await page.evaluate(()=>PromptStudio.compile(db.characters[0],{preview:true}).prompt),/测试角色/);
    assert.equal((await draft()).items.length,24);
    const originalDraft=await draft();
    assert.deepEqual(await page.locator('#prompt-studio-item-list .prompt-studio-item').evaluateAll(nodes=>nodes.map(n=>n.dataset.itemId)),originalDraft.items.map(i=>i.id),'folding must preserve execution order');
    const beforeCompile=await page.evaluate(()=>PromptStudio.compileItems(db.characters[0],PromptStudioUI.getDraft().items,{preview:true}).prompt);

    // Editing is transactional and every tool opens directly above the list.
    let card=await openItem('persona.character');
    assert.ok(await page.locator('#magic-room-screen > main').evaluate(el=>el.inert));
    await card.getByRole('textbox',{name:'提示词内容',exact:true}).fill('测试修改 {{角色名}}');
    assert.deepEqual(await draft(),originalDraft,'typing must stay in the editor buffer');
    await card.getByRole('button',{name:'插入变量',exact:true}).click();
    const variableDialog=page.getByRole('dialog',{name:'变量库',exact:true});
    assert.ok(await variableDialog.isVisible());
    assert.ok(await card.evaluate(el=>el.closest('.modal-overlay').inert),'nested picker disables the editor');
    await page.locator('#prompt-studio-variable-list button').filter({hasText:'{{用户称呼}}'}).first().click();
    assert.ok((await card.getByRole('textbox',{name:'提示词内容',exact:true}).inputValue()).includes('{{用户称呼}}'));
    assert.deepEqual(await draft(),originalDraft,'variable insertion is also buffered');
    await page.locator('#prompt-studio-close-variables').click();
    assert.equal(await card.evaluate(el=>el.closest('.modal-overlay').inert),false);
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'插入变量');
    await card.getByRole('button',{name:'完成',exact:true}).click();
    await page.waitForFunction(()=>persisted.magicRoom.customPromptItems?.find(item=>item.id==='persona.character').content.includes('测试修改'));
    await chooseTab('runtime');await chooseTab('prompts');
    card=await openItem('persona.character');
    assert.match(await card.getByRole('textbox',{name:'提示词内容',exact:true}).inputValue(),/测试修改/);
    await card.getByRole('button',{name:'取消',exact:true}).click();
    await page.locator('#prompt-studio-preview').click();
    assert.ok(await page.getByRole('dialog',{name:'最终提示词预览',exact:true}).isVisible());
    assert.ok((await page.locator('#prompt-studio-preview-content').innerText()).includes('测试角色'));
    await page.locator('#prompt-studio-close-preview').click();
    card=await openItem('persona.character');
    await card.getByRole('button',{name:'恢复本条默认',exact:true}).click();
    await card.getByRole('button',{name:'完成',exact:true}).click();
    assert.equal((await draft()).items.find(i=>i.id==='persona.character').content,originalDraft.items.find(i=>i.id==='persona.character').content);
    assert.equal(await page.evaluate(()=>PromptStudio.compileItems(db.characters[0],PromptStudioUI.getDraft().items,{preview:true}).prompt),beforeCompile);
    card=await openItem('persona.character');
    const writesBeforeCancel=await page.evaluate(()=>saved.length);
    await card.getByRole('textbox',{name:'提示词内容',exact:true}).fill('取消时不保存');
    await page.keyboard.press('Escape');
    assert.deepEqual(await draft(),originalDraft);
    assert.equal(await page.evaluate(()=>saved.length),writesBeforeCancel);
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'编辑条目：角色身份与人设');

    card=page.locator('[data-item-id="context.weather"]');
    await card.evaluate(el=>{el.closest('details').open=true;});
    const idsBefore=(await draft()).items.map(i=>i.id);
    await card.getByRole('button',{name:'上移条目：天气与环境',exact:true}).click();
    const idsAfter=(await draft()).items.map(i=>i.id);
    const oldIndex=idsBefore.indexOf('context.weather');
    assert.equal(idsAfter[oldIndex-1],'context.weather','cross-category sorting remains available');
    assert.deepEqual(await page.locator('#prompt-studio-item-list .prompt-studio-item').evaluateAll(nodes=>nodes.map(n=>n.dataset.itemId)),idsAfter);
    await page.locator('[data-item-id="context.weather"] input[type="checkbox"]').uncheck();
    assert.equal((await draft()).items.find(i=>i.id==='context.weather').enabled,false);
    assert.deepEqual(await page.evaluate(()=>persisted.magicRoom.customPromptItems),(await draft()).items);

    const beforeAdd=await draft();
    await page.locator('#prompt-studio-add-item').click({clickCount:3});
    card=page.locator('#prompt-studio-editor-modal [role="dialog"]');
    assert.ok(await card.isVisible(),'rapid taps open one editor immediately');
    await page.locator('#prompt-studio-add-item').evaluate(el=>{el.click();el.click();el.click();});
    assert.deepEqual(await draft(),beforeAdd,'repeated add does not create entries');
    await card.getByRole('textbox',{name:'条目名称',exact:true}).fill('取消的草稿');
    await card.getByRole('button',{name:'取消',exact:true}).click();
    assert.deepEqual(await draft(),beforeAdd,'cancel new entry leaves no blank entries');
    assert.equal(await page.locator('#magic-room-screen > main').evaluate(el=>el.inert),false);
    for(const dismissal of ['escape','backdrop','close']){
        await page.locator('#prompt-studio-add-item').click();
        if(dismissal==='escape')await page.keyboard.press('Escape');
        else if(dismissal==='backdrop')await page.locator('#prompt-studio-editor-modal').click({position:{x:2,y:2}});
        else await card.getByRole('button',{name:'关闭编辑条目',exact:true}).click();
        assert.deepEqual(await draft(),beforeAdd,dismissal+' cancels new entry');
    }
    const scrollBefore=await page.locator('#magic-room-screen > main').evaluate(el=>el.scrollTop);
    await page.locator('#prompt-studio-open-variables').click();
    assert.ok(await variableDialog.isVisible(),'variable library is in the viewport, not below the entries');
    await page.locator('#prompt-studio-close-variables').click();
    assert.equal(await page.locator('#magic-room-screen > main').evaluate(el=>el.scrollTop),scrollBefore,'tools preserve list position');

    await page.locator('#prompt-studio-add-item').click();
    await card.getByRole('textbox',{name:'条目名称',exact:true}).fill('自定义测试');
    await card.getByRole('combobox',{name:'条目分类',exact:true}).selectOption('persona');
    await card.getByRole('combobox',{name:'生效条件',exact:true}).selectOption('weather');
    await card.getByRole('textbox',{name:'提示词内容',exact:true}).fill('自定义 {{角色名}}');
    assert.deepEqual(await draft(),beforeAdd);
    await card.getByRole('button',{name:'完成',exact:true}).click();
    assert.equal((await draft()).items.length,beforeAdd.items.length+1);
    const added=(await draft()).items.at(-1);
    assert.equal(added.name,'自定义测试');assert.equal(added.category,'persona');assert.equal(added.condition,'weather');
    card=await openItem(added.id);
    await card.getByRole('button',{name:'复制条目',exact:true}).click();
    assert.equal((await draft()).items.length,beforeAdd.items.length+1,'copy waits for explicit confirmation');
    await card.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal((await draft()).items.length,beforeAdd.items.length+1,'cancel copy leaves no duplicate');
    card=await openItem(added.id);
    await card.getByRole('button',{name:'复制条目',exact:true}).click();
    await card.getByRole('button',{name:'完成',exact:true}).click();
    const copied=(await draft()).items.at(-1);
    assert.equal(copied.name,'自定义测试 副本');
    card=await openItem(copied.id);
    await card.getByRole('button',{name:'删除',exact:true}).click();
    assert.equal((await draft()).items.at(-1).name,'自定义测试');
    assert.deepEqual(await page.evaluate(()=>persisted.magicRoom.customPromptItems),(await draft()).items);

    assert.equal(await page.getByRole('tab', {name:'动态能力', exact:true}).count(), 0);
    await chooseTab('runtime');
    await page.locator('#sysnotif-enabled').check();
    const notificationDialog = page.getByRole('dialog', {name:'通知外观与合并', exact:true});
    const customize = page.getByRole('button', {name:'自定义', exact:true});
    const notificationField = name => notificationDialog.locator('[data-notify-' + name + ']');
    const apple = await browser.newPage({viewport:{width:320,height:600},hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'});
    await apple.goto(page.url());
    await apple.locator('#magic-room-tab-runtime').tap();
    await apple.locator('#sysnotif-enabled').check();
    const appleOpener = apple.getByRole('button',{name:'自定义',exact:true});
    await appleOpener.tap();
    const appleDialog = apple.locator('[data-notify-dialog]');
    await appleDialog.getByRole('button',{name:'微信风',exact:true}).tap();
    await apple.waitForFunction(() => document.querySelector('[data-notify-preview-style="wechat"] img')?.naturalWidth === 180);
    assert.equal(await appleDialog.locator('.ovo-notify-preview-source span').textContent(), 'UwU');
    assert.match(await appleDialog.locator('[data-notify-preview-hint]').innerText(), /主屏幕/);
    assert.ok(await appleDialog.locator('[data-notify-icon-hint]').isVisible());
    await appleDialog.locator('[data-notify-local-test]').tap();
    await apple.waitForFunction(() => window.testNotification?.appearance.iconTheme === 'wechat');
    await appleDialog.locator('[data-notify-scope]').tap();
    const applePicker = apple.getByRole('dialog',{name:'应用范围',exact:true});
    assert.ok(await applePicker.evaluate(el => el.matches(':modal')));
    await apple.keyboard.press('Escape');
    await applePicker.waitFor({state:'hidden'});
    await apple.waitForFunction(() => document.activeElement.matches('[data-notify-scope]'));
    assert.equal(await appleDialog.locator('[data-notify-icon-theme]').inputValue(), 'wechat');
    assert.ok(await appleDialog.locator('.ovo-notify-body').evaluate(el => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth + 1));
    await apple.touchscreen.tap(3,3);
    await appleDialog.waitFor({state:'hidden'});
    assert.ok(await appleOpener.evaluate(el => document.activeElement === el));
    await apple.close();
    await page.evaluate(() => {
        delete db.magicRoom.sysNotifAppearance;
        Object.assign(db.magicRoom, {sysNotifShowContent:false, sysNotifSenderName:'原通知名称'});
    });
    await customize.tap();
    assert.ok(await notificationDialog.evaluate(el => el.matches(':modal')));
    assert.equal(await notificationField('content').inputValue(), 'hidden', 'migration must preserve a hidden notification');
    assert.equal(await notificationField('title').inputValue(), '原通知名称');
    assert.equal(await notificationField('icon-hint').isVisible(), false);
    for (const name of ['微信风', 'QQ 风', '钉钉风']) {
        const button = notificationDialog.getByRole('button',{name,exact:true});
        await button.tap();
        const previewIcon = notificationField('preview').locator('img');
        await previewIcon.waitFor();
        assert.equal(await previewIcon.getAttribute('src'), await button.locator('img').getAttribute('src'));
        assert.ok(await previewIcon.evaluate(async img => { await img.decode(); return img.naturalWidth > 0; }));
    }
    await notificationField('title').fill('取消的标题');
    await page.keyboard.press('Escape');
    assert.equal(await notificationDialog.isVisible(), false);
    assert.ok(await customize.evaluate(el => document.activeElement === el));
    assert.equal(await page.evaluate(() => db.magicRoom.sysNotifAppearance), undefined);
    await page.evaluate(() => {
        delete db.magicRoom.sysNotifShowContent;
        delete db.magicRoom.sysNotifSenderName;
    });
    await page.locator('#sysnotif-custom-server').check();
    await page.locator('#sysnotif-server-url').fill('https://example.invalid/push');
    await page.locator('#sysnotif-server-key').fill('test-only-token');
    await page.locator('#sysnotif-request-permission').click();
    assert.ok((await page.locator('#sysnotif-permission-status').innerText()).includes('已授权'));
    await customize.tap();
    await notificationDialog.getByRole('button',{name:'QQ 风',exact:true}).tap();
    await notificationField('title').fill('测试通知名称');
    await notificationField('icon').selectOption('system');
    await notificationField('in-chat').check();
    await notificationField('quiet').selectOption('schedule');
    await notificationField('start').fill('22:00');
    await notificationField('end').fill('08:00');
    await notificationField('scenario').selectOption('multiple');
    await notificationDialog.getByText(/3 条新消息/).waitFor();
    assert.equal(await notificationField('preview').locator('article').count(), 2);
    await notificationField('scenario').selectOption('hidden');
    await notificationDialog.getByText('有新消息', {exact:true}).waitFor();
    assert.equal(await notificationField('preview').locator('img').count(), 0);
    await notificationField('content').selectOption('full');
    await notificationField('scenario').selectOption('long');
    await notificationField('preview').getByText(/新开的书店/).waitFor();
    await page.locator('#sysnotif-test-btn').tap();
    await page.waitForFunction(()=>window.testNotification);
    assert.equal(await page.evaluate(()=>testNotification.title),'测试通知名称');
    assert.ok((await page.evaluate(()=>testNotification.body)).length > 155);
    await notificationField('scope').tap();
    const scopePicker=page.getByRole('dialog',{name:'应用范围',exact:true});
    await scopePicker.getByRole('checkbox',{name:'测试角色',exact:true}).check();
    await scopePicker.getByRole('button',{name:'完成',exact:true}).tap();
    await notificationField('role').check();
    await notificationField('icon').selectOption('custom');
    const sampleIcon = await page.evaluate(() => OvoNotificationRuntime.icon({ icon:'avatar', avatarKey:'ovo-notification-sample' }));
    await notificationField('upload').setInputFiles({name:'sample.png', mimeType:'image/png', buffer:Buffer.from(sampleIcon.split(',')[1], 'base64')});
    await notificationDialog.getByText('已选图片。图片保存在当前设备。').waitFor();
    await notificationField('content').selectOption('hidden');
    await notificationField('quiet').selectOption('always');
    await notificationField('scenario').selectOption('quiet');
    await notificationDialog.getByText('免打扰期间不会弹出通知，回复仍会出现在聊天里。').waitFor();
    await notificationField('save').tap();
    await notificationDialog.waitFor({state:'hidden'});
    assert.ok(await customize.evaluate(el => document.activeElement === el));
    await page.locator('#keep-alive-auto-wake-enabled').check();
    assert.equal(await page.evaluate(()=>db.keepAliveAutoWakeEnabled),true);
    await page.locator('#open-keep-alive-audio-btn').click();
    assert.ok(await page.locator('#keep-alive-audio-modal').evaluate(e=>e.classList.contains('visible')));
    await page.locator('#close-keep-alive-audio-btn').click();
    const stored=await page.evaluate(()=>persisted.magicRoom);
    assert.deepEqual(stored.momentsPrompts,{post:'保留的旧动态提示词'});
    assert.equal(stored.momentsPromptItems,undefined);
    assert.equal(stored.sysNotifEnabled,true);
    assert.equal(stored.sysNotifAppearance.global.title,'测试通知名称');
    assert.equal(stored.sysNotifAppearance.global.icon,'system');
    assert.equal(stored.sysNotifAppearance.global.inChat,true);
    assert.equal(stored.sysNotifAppearance.global.content,'full');
    assert.deepEqual(stored.sysNotifAppearance.quiet, {mode:'schedule', start:'22:00', end:'08:00'});
    assert.equal(stored.sysNotifAppearance.overrides.c1.quiet.mode,'always');
    assert.equal(stored.sysNotifAppearance.overrides.c1.content,'hidden');
    assert.match(stored.sysNotifAppearance.overrides.c1.customIcon, /^[a-f0-9-]{36}$/);
    assert.equal(stored.sysNotifServerUrl,undefined,'the push draft only saves after connecting');
    assert.deepEqual(stored.customPromptItems,(await draft()).items);

    // Server tests must never be satisfied by a local notification or an unsaved URL.
    await page.evaluate(()=>{
        window.pushCalls=[];
        window.OvoPush={
            connect:async values=>{pushCalls.push(['connect',values]);return 'a'.repeat(64)},
            test:async(values,id)=>{pushCalls.push(['test',values,id])},
            disconnect:async(values,id)=>{pushCalls.push(['disconnect',values,id]);return '已断开服务器推送'}
        };
    });
    await page.locator('#sysnotif-server-connect').click();
    await page.waitForFunction(()=>persisted.magicRoom.sysNotifPushDeviceId==='a'.repeat(64));
    assert.ok((await page.locator('#sysnotif-server-status').innerText()).includes('设备已登记'));
    const persistedPush=await page.evaluate(()=>persisted.magicRoom);
    assert.equal(persistedPush.sysNotifCustomServer,true);
    assert.equal(persistedPush.sysNotifServerUrl,'https://example.invalid/push');
    assert.equal(persistedPush.sysNotifServerKey,'test-only-token');
    await page.locator('#sysnotif-server-test').click();
    assert.equal(await page.evaluate(()=>pushCalls.at(-1)[0]),'test');
    assert.ok((await page.locator('#sysnotif-server-status').innerText()).includes('不代表测试通过'));
    await page.locator('#sysnotif-server-url').fill('https://changed.invalid');
    await page.locator('#sysnotif-server-test').click();
    assert.ok((await page.locator('#sysnotif-server-status').innerText()).includes('先断开旧推送'));
    assert.equal(await page.evaluate(()=>pushCalls.length),2,'changed draft must not silently test old server');
    await page.locator('#sysnotif-server-url').fill('https://example.invalid/push');
    await page.locator('#sysnotif-server-disconnect').click();
    await page.waitForFunction(()=>persisted.magicRoom.sysNotifPushDeviceId==='');
    assert.equal(await page.evaluate(()=>pushCalls.at(-1)[0]),'disconnect');
    replayData=await page.evaluate(()=>persisted);
    await page.locator('#sysnotif-server-status').scrollIntoViewIfNeeded();
    if(screenshotDir)await app.screenshot({path:path.join(screenshotDir,'server-push-settings.png')});

    // Old presets, rename bindings, import/export formats, and raw source remain compatible.
    await chooseTab('prompts');
    const oldId=await page.evaluate(()=>db.magicRoom.presets[0].id);
    await page.locator('#magic-room-preset-select').selectOption(oldId);await page.locator('#magic-room-apply-preset').click();
    assert.equal(await page.locator('#magic-room-custom-prompt').inputValue(),'旧模板 {{角色名}}');
    assert.equal((await draft()).mode,'source');
    assert.equal(await page.evaluate(()=>persisted.magicRoom.promptEditMode),'source');
    assert.equal(await page.evaluate(()=>persisted.magicRoom.customPromptTemplate),'旧模板 {{角色名}}');
    const source=page.locator('#magic-room-custom-prompt');
    await page.evaluate(()=>{window.failNextSettingsWrite=true;});
    await source.fill('失败后仍可重试 {{角色名}}');
    const retry=page.getByRole('button',{name:'重试',exact:true});
    await retry.waitFor();
    assert.equal(await source.inputValue(),'失败后仍可重试 {{角色名}}');
    assert.equal(await page.evaluate(()=>db.magicRoom.customPromptTemplate),'旧模板 {{角色名}}');
    await retry.tap();
    await retry.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>persisted.magicRoom.customPromptTemplate),'失败后仍可重试 {{角色名}}');

    await source.fill('切换页签前的源码');
    await chooseTab('runtime');
    assert.equal(await page.evaluate(()=>persisted.magicRoom.customPromptTemplate),'切换页签前的源码');
    await chooseTab('prompts');
    await source.fill('自定义源码 {{角色名}}');
    await app.evaluate(el=>el.classList.remove('active'));
    await page.waitForFunction(()=>persisted.magicRoom.customPromptTemplate==='自定义源码 {{角色名}}');
    await app.evaluate(el=>{setupMagicRoomApp();el.classList.add('active');});
    assert.equal(await source.inputValue(),'自定义源码 {{角色名}}');
    await page.evaluate(()=>{promptAnswers.push('新预设');});
    await page.locator('#magic-room-save-preset').click();
    assert.equal(await page.locator('#magic-room-preset-select option').count(),3);
    await page.evaluate(id=>{db.characters[0].customPromptPreset=id;promptAnswers.push('旧预设改名');},oldId);
    await page.locator('#magic-room-manage-presets').click();
    const oldRow=page.locator('#magic-room-presets-list > div').filter({hasText:'旧源码预设'});
    await oldRow.getByRole('button',{name:'重命名',exact:true}).click();
    assert.equal(await page.evaluate(()=>db.characters[0].customPromptPresetId),oldId);
    assert.equal(await page.evaluate(()=>db.magicRoom.presets[0].name),'旧预设改名');
    await page.locator('#magic-room-presets-list > div').filter({hasText:'新预设'}).getByRole('button',{name:'删除',exact:true}).click();
    await page.locator('#magic-room-close-modal').click();
    await page.evaluate(()=>confirmAnswer=false);
    await page.locator('#magic-room-export-btn').click();
    await page.waitForFunction(()=>exports.length>0);
    const exported=await page.evaluate(()=>JSON.parse(exports.at(-1).text));
    assert.equal(exported.type,'ovo-system-prompt-template');assert.equal(exported.version,2);assert.equal(exported.mode,'source');assert.equal(exported.template,'自定义源码 {{角色名}}');
    const importFile=async data=>page.locator('#magic-room-import-input').setInputFiles({name:'template.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await page.locator('[data-prompt-mode="items"]').click();
    await importFile({type:'ovo-system-prompt-template',template:'旧版单模板 {{角色名}}'});
    await page.waitForFunction(()=>persisted.magicRoom.promptEditMode==='source'&&persisted.magicRoom.customPromptTemplate==='旧版单模板 {{角色名}}');
    assert.equal(await page.locator('#magic-room-custom-prompt').inputValue(),'旧版单模板 {{角色名}}');
    await importFile({type:'ovo-system-prompt-template',version:2,mode:'items',items:[{id:'imported',name:'导入条目',category:'custom',content:'导入内容',condition:'always',enabled:true}]});
    await page.waitForFunction(()=>persisted.magicRoom.customPromptItems[0].id==='imported');
    assert.equal((await draft()).mode,'items');assert.deepEqual((await draft()).items.map(i=>i.id),['imported']);
    await importFile([{name:'导入旧预设',template:'旧版源码'}]);
    await page.waitForFunction(()=>db.magicRoom.presets.some(p=>p.name==='导入旧预设'));
    await page.evaluate(()=>confirmAnswer=true);await page.locator('#magic-room-export-btn').click();
    await page.waitForFunction(()=>exports.length>0&&Array.isArray(JSON.parse(exports.at(-1).text)));
    assert.ok(Array.isArray(await page.evaluate(()=>JSON.parse(exports.at(-1).text))));
    await page.locator('#prompt-studio-reset-items').click();
    assert.deepEqual((await draft()).items,originalDraft.items);
    assert.deepEqual(await page.evaluate(()=>persisted.magicRoom.customPromptItems),originalDraft.items);
    const beforeToggle=await page.evaluate(()=>persisted.magicRoom);
    await page.evaluate(()=>{window.failNextSettingsWrite=true;});
    await customPromptSwitch.evaluate(el=>el.click());
    await page.waitForFunction(()=>notices.some(message=>message.includes('提示词开关保存失败')));
    assert.ok(await customPromptSwitch.isChecked());
    assert.deepEqual(await page.evaluate(()=>persisted.magicRoom),beforeToggle);
    await customPromptSwitch.uncheck();
    assert.equal(await page.locator('#magic-room-prompt-editor').isVisible(),false);
    assert.deepEqual(await page.evaluate(()=>persisted.magicRoom),{...beforeToggle,customPromptEnabled:false});
    await customPromptSwitch.check();
    assert.equal(await page.locator('#magic-room-prompt-editor').isVisible(),true);
    await customPromptSwitch.evaluate(el=>{window.pauseNextSettingsWrite=true;el.click();el.click();});
    await page.waitForFunction(()=>typeof window.releaseSettingsWrite==='function');
    await page.evaluate(()=>releaseSettingsWrite());
    await page.waitForFunction(()=>saved.at(-2)?.db.magicRoom.customPromptEnabled===false&&saved.at(-1)?.db.magicRoom.customPromptEnabled===true);
    assert.ok(await customPromptSwitch.isChecked());

    // Verify narrow phones, touch controls, larger text, dark mode and desktop.
    for(const width of [320,390,768,1280]){
        await page.setViewportSize({width,height:844});
        for(const tab of ['prompts','runtime']){
            await chooseTab(tab);
            const geometry=await app.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth,content:el.querySelector('main').scrollWidth}));
            if(geometry.scroll>geometry.client+1||geometry.content>geometry.client+1){
                console.error('Overflow details',geometry,await app.evaluate(el=>[...el.querySelectorAll('*')].map(n=>({tag:n.tagName,id:n.id,cls:n.className,right:n.getBoundingClientRect().right,width:n.getBoundingClientRect().width})).filter(n=>n.right>el.clientWidth+1).slice(0,12)));
                if(screenshotDir)await app.screenshot({path:path.join(screenshotDir,'overflow.png')});
            }
            assert.ok(geometry.scroll<=geometry.client+1&&geometry.content<=geometry.client+1,`${width}px ${tab} must not overflow`);
            assert.equal(await page.locator('.magic-room-savebar').count(),0);
            if(screenshotDir&&width===390)await app.screenshot({path:path.join(screenshotDir,`magic-room-${tab}.png`)});
        }
        await chooseTab('prompts');
        let systemDialog=await openItem('persona.character');
        const systemBounds=await systemDialog.boundingBox();
        assert.ok(systemBounds.x>=15&&systemBounds.y>=15&&systemBounds.x+systemBounds.width<=width-15&&systemBounds.y+systemBounds.height<=829,'system editor stays in viewport');
        assert.ok(await systemDialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'system editor must not overflow');
        const systemFooter=await systemDialog.locator('footer').boundingBox();
        assert.ok(systemFooter.y+systemFooter.height<=829,'cancel and done remain visible');
        const buffered=await systemDialog.getByRole('textbox',{name:'提示词内容',exact:true}).inputValue();
        if(screenshotDir&&width===390)await app.screenshot({path:path.join(screenshotDir,'system-prompt-dialog.png')});
        await systemDialog.getByRole('button',{name:'插入变量',exact:true}).click();
        const variableBounds=await variableDialog.boundingBox();
        assert.ok(variableBounds.x>=15&&variableBounds.y>=15&&variableBounds.x+variableBounds.width<=width-15&&variableBounds.y+variableBounds.height<=829,'variable library stays in viewport');
        if(screenshotDir&&width===390)await app.screenshot({path:path.join(screenshotDir,'system-prompt-variables.png')});
        await page.keyboard.press('Escape');
        assert.equal(await systemDialog.getByRole('textbox',{name:'提示词内容',exact:true}).inputValue(),buffered,'closing library keeps the editor buffer');
        await systemDialog.getByRole('button',{name:'完成',exact:true}).focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'关闭编辑条目');
        await page.keyboard.press('Escape');
    }
    await page.setViewportSize({width:390,height:480});
    await chooseTab('prompts');
    card=await openItem('persona.character');
    const systemShortFooter=await card.locator('footer').boundingBox();
    assert.ok(systemShortFooter.y+systemShortFooter.height<=465,'system editor footer survives keyboard-height viewport');
    assert.ok(await card.locator('.prompt-studio-dialog-body').evaluate(el=>el.scrollHeight>el.clientHeight),'system editor scrolls only its body');
    await page.locator('#prompt-studio-editor-modal').evaluate(el=>el.classList.remove('visible'));
    await page.waitForFunction(()=>!document.querySelector('#magic-room-screen > main').inert);
    for(const id of ['persona.character','context.weather','format.output']){
        if(!(await draft()).items.some(item=>item.id===id))continue;
        card=await openItem(id);
        await card.getByRole('button',{name:'取消',exact:true}).click();
    }
    await page.setViewportSize({width:320,height:844});
    await page.evaluate(()=>document.documentElement.style.setProperty('--app-font-scale','1.35'));
    for(const tab of ['prompts','runtime']){await chooseTab(tab);assert.ok(await app.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'large text must fit');}
    await page.evaluate(()=>document.body.classList.add('night-mode-active'));
    assert.equal(await app.evaluate(el=>getComputedStyle(el).getPropertyValue('--magic-surface').trim()),'#181b20');
    await chooseTab('prompts');
    card=await openItem('persona.character');
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'large text fits the system editor');
    assert.equal(await card.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(24, 27, 32)');
    if(screenshotDir)await app.screenshot({path:path.join(screenshotDir,'system-prompt-dialog-dark.png')});
    await card.getByRole('button',{name:'取消',exact:true}).click();
    await page.locator('#magic-room-tab-prompts').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#magic-room-tab-runtime').getAttribute('aria-selected'),'true');
    const replay=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    await replay.goto(`http://127.0.0.1:${server.address().port}/replay`);
    assert.deepEqual(await replay.evaluate(()=>PromptStudioUI.getDraft().items),stored.customPromptItems);
    await replay.locator('#magic-room-tab-runtime').tap();
    await replay.getByRole('button', {name:'自定义', exact:true}).tap();
    assert.equal(await replay.locator('[data-notify-title]').inputValue(),'测试通知名称');
    await replay.keyboard.press('Escape');
    assert.equal(await replay.locator('#sysnotif-server-key').inputValue(),'test-only-token');
    assert.equal(await replay.locator('#keep-alive-auto-wake-enabled').isChecked(),true);
    await replay.locator('#magic-room-tab-prompts').tap();
    await replay.locator('#prompt-studio-mode-source').tap();
    await replay.locator('#magic-room-custom-prompt').fill('');
    await replay.waitForFunction(()=>persisted.magicRoom.customPromptTemplate==='');
    await replay.locator('#magic-room-custom-prompt-enabled').uncheck();
    await replay.reload();
    assert.equal(await replay.locator('#magic-room-custom-prompt-enabled').isChecked(),false);
    await replay.locator('#magic-room-custom-prompt-enabled').check();
    assert.equal(await replay.locator('#prompt-studio-mode-source').getAttribute('aria-selected'),'true');
    assert.equal(await replay.locator('#magic-room-custom-prompt').inputValue(),'');
    await replay.close();

    const prompts = Array.from({ length: 80 }, (_, index) => ({
        identifier: `prompt-${index}`, name: `酒馆条目 ${index}`, content: `酒馆正文 ${index} {{char}}`
    }));
    prompts[5].name = '★文风选择★';
    prompts[6].name = '独特文风条目';
    prompts[7].name = '★文风结束★';
    const tavernPreset = {
        prompts,
        prompt_order: [{ character_id: 100001, order: [
            { identifier: 'prompt-79', enabled: true },
            { identifier: 'prompt-0', enabled: false },
            { identifier: 'prompt-78', enabled: true }
        ] }]
    };
    const tavernFile = { name: '酒馆长预设.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tavernPreset)) };
    await chooseTab('prompts');
    await page.locator('#magic-room-import-input').setInputFiles(tavernFile);
    await page.waitForFunction(() => persisted.magicRoom.customPromptItems[0]?.name === '酒馆条目 79');
    assert.equal((await draft()).items.filter(item => prompts.some(prompt => prompt.name === item.name)).length, 80);
    assert.equal((await draft()).items[1].enabled, false);
    await page.evaluate(() => promptAnswers.push('1'));
    await page.getByRole('button', { name: '移动条目：酒馆条目 78（第 3 条）', exact: true }).click();
    const compiledTavern = await page.evaluate(() => PromptStudio.compileItems(db.characters[0], PromptStudioUI.getDraft().items).prompt);
    assert.ok(compiledTavern.startsWith('酒馆正文 78 {{char}}\n\n酒馆正文 79 {{char}}'));
    assert.ok(!compiledTavern.includes('酒馆正文 0'));

    await page.evaluate(() => {
        document.getElementById('magic-room-screen').classList.remove('active');
        document.getElementById('cot-settings-screen').classList.add('active');
        initCotSettings();
        loadCotSettings();
    });
    await page.locator('#cot-settings-tabs [data-mode="offline"]').click();
    await page.locator('#cot-manage-presets-btn').click();
    await page.locator('#cot-import-file').setInputFiles(tavernFile);
    await page.waitForFunction(() => getActiveCotPreset()?.source === 'sillytavern');
    assert.equal(await page.locator('#cot-items-list .cot-item-card').count(), 80);
    const styleSection = page.locator('.cot-item-section').filter({ hasText: '文风选择' });
    assert.equal(await styleSection.count(), 1);
    assert.equal(await styleSection.evaluate(section => section.open), false);
    const cotSearch=page.getByRole('searchbox',{name:'搜索条目名称或内容'});
    await cotSearch.fill('独特文风');
    await page.locator('#cot-item-filter').selectOption('disabled');
    assert.equal(await page.locator('#cot-items-list .cot-item-card').count(), 1);
    assert.equal(await styleSection.evaluate(section => section.open), true);
    assert.equal(await page.evaluate(() => getCotPresetInstruction(getActiveCotPreset())), '酒馆正文 79 {{char}}\n\n酒馆正文 78 {{char}}');
    await page.locator('#cot-items-list .kkt-slider').click();
    assert.match(await page.locator('#cot-item-count').textContent(), /无匹配条目/);
    await page.locator('#cot-item-filter').selectOption('enabled');
    await page.locator('#cot-items-list .kkt-slider').click();
    await cotSearch.clear();
    await page.locator('#cot-item-filter').selectOption('all');
    assert.equal(await styleSection.evaluate(section => section.open), false);
    await styleSection.locator('summary').click();
    assert.equal(await styleSection.evaluate(section => section.open), true);
    await page.setViewportSize({ width: 320, height: 844 });
    assert.ok(await page.locator('#cot-settings-screen main').evaluate(main => main.scrollWidth <= main.clientWidth + 1));
    await page.locator('#cot-item-layout').selectOption('sequence');
    assert.equal(await page.locator('.cot-item-section').count(), 0);
    await page.evaluate(() => promptAnswers.push('1'));
    await page.getByRole('button', { name: '移动条目：酒馆条目 78（第 3 条）', exact: true }).click();
    assert.equal(await page.evaluate(() => getCotPresetInstruction(getActiveCotPreset())), '酒馆正文 78 {{char}}\n\n酒馆正文 79 {{char}}');
    assert.equal(await page.evaluate(() => saved.at(-1).db.cotPresets.find(preset => preset.id === db.cotSettings.activeOfflinePresetId).items[0].name), '酒馆条目 78');
    assert.deepEqual(errors,[]);
    assert.deepEqual(previewErrors,[]);
    console.log('Magic Room browser checks passed: autosave, retry, reload, transactional editing, rapid taps, nested dialogs, focus/scroll restoration, order, presets, import/export, keep-alive, tabs, responsive layout and dark mode.');
}finally{await browser.close();server.close();}
