// Isolated browser integration, with production markup/styles and message/response adapters.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const settings = ['basics', 'features', 'extensions', 'avatar-system', 'prompts-media-node'].map(name => read(`src/html/screens/chat-settings/${name}.html`)).join('');
const harness = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${['base', 'layout', 'chat', 'settings', 'modules/polls'].map(name => `<link rel="stylesheet" href="/css/${name}.css">`).join('')}
<style>*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}.phone-screen{flex-shrink:0}#chat-room-screen{background:#f6f7f9}#chat-expansion-panel{height:140px;display:block}#panel-function-area{display:block}#message-area{min-height:0;overflow-y:auto}#chat-room-screen>.content{padding-bottom:0}.chat-input-wrapper{display:none}#chat-expansion-panel .expansion-item:not(#poll-expansion-btn){display:none}</style>
<div class="phone-screen">${read('src/html/screens/chat-core.html')}${settings}${read('src/html/screens/group-settings.html')}</div>
<script>
window.db={characters:[{id:'c',realName:'陆景',remarkName:'陆景',myName:'小月',history:[],theme:'white_pink',pollEnabled:false}],groups:[{id:'g',name:'周末摸鱼小分队',me:{nickname:'小月'},members:[{id:'m1',realName:'陆景',groupNickname:'陆景'},{id:'m2',realName:'许知',groupNickname:'许知'}],history:[],theme:'white_blue',pollEnabled:true,pollAllowCharacterInitiated:true}],magicRoom:{},apiSettings:{},worldBooks:[]};
window.currentChatId='c';window.currentChatType='private';window.isDebugMode=false;window.isInMultiSelectMode=false;window.currentPage=1;window.notices=[];window.snapshots=[];window.failSave=false;window.aiCalls=0;
window.showToast=text=>notices.push(text);window.renderChatList=()=>{};window.formatTimeDivider=()=> '今天 18:20';window.triggerHapticFeedback=()=>{};window.showPanel=()=>{};window.getAiReply=async()=>{aiCalls++};window.pad=v=>String(v).padStart(2,'0');
window.saveCharacter=async id=>{if(failSave)return false;snapshots.push(structuredClone(db.characters.find(c=>c.id===id)));return true};window.saveGroup=async id=>{if(failSave)return false;snapshots.push(structuredClone(db.groups.find(c=>c.id===id)));return true};
window.colorThemes={white_pink:{sent:{bg:'#ffcccc',text:'#A56767'}},white_blue:{sent:{bg:'#add8e6',text:'#4A6F8A'}}};
window.messageArea=document.getElementById('message-area');window.typingIndicator=document.getElementById('typing-indicator');
window.appendChatBubble=(host,bubble)=>host.appendChild(bubble);window._naiAutoGenNewMsgIds=new Set();window.DOMPurify={sanitize:text=>String(text).replace(/<[^>]*>/g,'')};
document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('active',s.id==='chat-room-screen'));
document.getElementById('chat-room-title').textContent='陆景';
</script>
<script src="/js/core/ui-and-content-utils.js"></script><script src="/js/modules/interactive-messages.js"></script><script src="/js/modules/polls.js"></script><script src="/js/modules/chat-render/message-bubble.js"></script><script src="/js/modules/chat-render/message-actions.js"></script><script src="/js/modules/chat-ai/response-and-control.js"></script>
<script>
window.processToastQueue=()=>{while(notificationQueue.length)notices.push(notificationQueue.shift())};
window.renderTest=()=>{messageArea.innerHTML='';const chat=(currentChatType==='group'?db.groups:db.characters).find(c=>c.id===currentChatId);for(const m of chat.history)if(PollSystem.isPoll(m)||PollSystem.isNotice(m))addMessageBubble(m,chat.id,currentChatType)};
window.openTest=(id,type)=>{PollSystem.closeOverlay();currentChatId=id;currentChatType=type;const chat=(type==='group'?db.groups:db.characters).find(c=>c.id===id);document.getElementById('chat-room-title').textContent=chat.name||chat.realName;PollSystem.updateUI(chat,type);renderTest()};
PollSystem.init();PollSystem.updateUI(db.characters[0],'private');window.ready=true;
</script></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.setHeader('Content-Type', 'text/html;charset=utf-8'); res.end(harness); return; }
    const target = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
    if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try { res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(target)); }
    catch (_) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true, ...(process.env.OVO_TEST_CHROMIUM ? { executablePath: process.env.OVO_TEST_CHROMIUM } : {}) });
const screenshotDir = process.env.OVO_TEST_SCREENSHOT_DIR;
if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    page.setDefaultTimeout(12000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.ready);
    assert.equal(await page.locator('#poll-expansion-btn').isVisible(), false);
    await page.evaluate(async () => {
        PollSystem.loadSettings(db.characters[0], 'private');
        const input=document.getElementById('setting-poll-enabled');input.checked=true;input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await page.waitForFunction(() => db.characters[0].pollEnabled===true && snapshots.length>0);
    assert.equal(await page.locator('#poll-expansion-btn').isVisible(), true);
    await page.locator('#poll-expansion-btn').click();
    await page.locator('[data-poll-action="more"]').click();
    assert.equal(await page.locator('.ovo-poll-participants').count(),0,'Private composer has no member picker');
    assert.equal(await page.locator('[data-poll-setting="anonymous"]').count(),0,'Anonymous ballot is a group-only control');
    assert.equal(await page.locator('[data-mode="award"]').count(),0);
    assert.ok(!(await page.locator('.ovo-poll-sheet-body').innerText()).includes('成员'));
    assert.ok((await page.locator('.ovo-poll-sheet-body').innerText()).includes('想问对方什么'));
    await page.locator('[data-poll-action="more"]').click();
    await page.locator('#ovo-poll-question').fill('今晚一起吃什么？');
    await page.locator('[data-poll-field="option"][data-index="0"]').fill('火锅');
    await page.locator('[data-poll-field="option"][data-index="1"]').fill('烤肉');
    await page.locator('[data-poll-action="add-option"]').click();
    await page.locator('[data-poll-field="option"][data-index="2"]').fill('寿司');
    if (screenshotDir) await page.screenshot({ path:path.join(screenshotDir,'poll-composer.png') });
    assert.equal(await page.locator('#ovo-poll-question').evaluate(el=>getComputedStyle(el).appearance),'none');
    assert.equal(await page.locator('[data-poll-action="send"]').evaluate(el=>getComputedStyle(el).appearance),'none');
    await page.locator('[data-poll-action="send"]').click();
    await page.locator('.ovo-poll-card').waitFor();
    assert.equal(await page.locator('.ovo-poll-overlay').count(),0);
    await page.locator('[data-poll-action="select"][data-option="o1"]').click();
    await page.waitForFunction(()=>db.characters[0].history[0].poll.votes.user_me?.[0]==='o1');
    await page.locator('[data-poll-action="select"][data-option="o2"]').click();
    await page.waitForFunction(()=>db.characters[0].history[0].poll.votes.user_me?.[0]==='o2');
    await page.locator('.ovo-poll-notice').last().filter({hasText:'将选择改为「烤肉」'}).waitFor();
    assert.equal(await page.evaluate(()=>aiCalls),0,'Sending and clicking polls never calls the AI');
    // Command-only replies go through the real response parser, including thinking protection.
    await page.evaluate(async()=>{
        const chat=db.characters[0], id=chat.history[0].id;
        await handleAiReplyContent('<thinking><poll-action>{"action":"vote","actor":"陆景","pollId":"'+id+'","choices":["o3"]}</poll-action></thinking><poll-action>{"action":"vote","actor":"陆景","pollId":"'+id+'","choices":["o1"]}</poll-action>',chat,chat.id,'private',false,false,{suppressAutoTasks:true});
    });
    await page.waitForFunction(()=>db.characters[0].history[0].poll.votes.c?.[0]==='o1');
    assert.equal(await page.locator('.ovo-poll-card').count(),1,'Action records do not create visible bubbles');
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('陆景'));
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('当前票数'));
    if (screenshotDir) await page.screenshot({ path:path.join(screenshotDir,'poll-chat.png') });
    await page.evaluate(()=>failSave=true);
    await page.locator('[data-poll-action="select"][data-option="o3"]').click();
    await page.waitForFunction(()=>notices.some(t=>t.includes('保存失败')));
    assert.equal(await page.locator('[data-option="o2"]').getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>{failSave=false;openTest('g','group')});
    await page.locator('#poll-expansion-btn').click();
    await page.locator('[data-poll-action="mode"][data-mode="award"]').click();
    assert.equal(await page.locator('[data-poll-field="option"]').count(),3);
    await page.locator('[data-poll-action="more"]').click();
    assert.equal(await page.locator('.ovo-poll-participants .ovo-poll-person').count(),3,'Group composer contains only this group');
    await page.locator('[data-poll-setting="multiple"]').check();
    await page.locator('[data-poll-setting="anonymous"]').check();
    await page.locator('[data-poll-action="send"]').click();
    await page.locator('.ovo-poll-card').waitFor();
    await page.locator('[data-option="o1"]').click();await page.locator('[data-option="o2"]').click();
    await page.locator('[data-poll-action="submit"]').click();
    await page.waitForFunction(()=>db.groups[0].history[0].poll.votes.user_me?.length===2);
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('匿名选票'));
    assert.ok(!(await page.locator('.ovo-poll-notice').last().innerText()).includes('小月在'));
    assert.ok(!(await page.locator('.ovo-poll-notice').last().innerText()).includes('小月选择'));
    await page.locator('[data-poll-action="details"]').click();
    assert.ok((await page.locator('.ovo-poll-sheet-body').innerText()).includes('匿名投票只展示汇总'));
    assert.equal(await page.locator('.ovo-poll-detail-people').count(),0);
    await page.keyboard.press('Escape');
    await page.locator('#poll-expansion-btn').click();
    await page.locator('[data-poll-action="mode"][data-mode="match"]').click();
    await page.locator('[data-poll-action="send"]').click();
    const matchCard=page.locator('.ovo-poll-message').last();
    await matchCard.locator('[data-option="o2"]').click();
    await page.waitForFunction(()=>db.groups[0].history.filter(m=>m.type==='poll').at(-1).poll.votes.user_me?.[0]==='o2');
    assert.ok(!(await page.locator('.ovo-poll-notice').last().innerText()).includes('在家看电影'));
    assert.match(await matchCard.locator('.ovo-poll-progress').innerText(), /已收到 1 份答案，还差 2 人提交/);
    assert.match(await page.locator('.ovo-poll-notice').last().innerText(), /^小月已提交.*\n答案已封存 · 已收到 1 份答案，还差 2 人提交/);
    if (screenshotDir) await page.locator('.ovo-poll-notice').last().screenshot({ path: path.join(screenshotDir, 'poll-match-progress.png') });
    await page.evaluate(() => {
        const oldNotice = db.groups[0].history.at(-1);
        oldNotice.content = oldNotice.content.replace('小月已提交', '你已提交').replace('已收到 1 份答案，还差 2 人提交', '1/3 已提交');
        renderTest();
    });
    assert.match(await page.locator('.ovo-poll-notice-progress').last().innerText(), /还差 2 人提交/);
    assert.match(await page.locator('.ovo-poll-notice-headline').last().innerText(), /^小月已提交/);
    assert.equal(await matchCard.locator('[data-poll-action="reveal"]').isDisabled(),true);
    await page.evaluate(async()=>{
        const chat=db.groups[0], id=chat.history.filter(m=>m.type==='poll').at(-1).id;
        const commands=['陆景','许知'].map(actor=>'<poll-action>'+JSON.stringify({action:'vote',actor,pollId:id,choices:['o2']})+'</poll-action>').join('\n');
        await handleAiReplyContent(commands,chat,chat.id,'group',false,false,{suppressAutoTasks:true});
    });
    assert.match(await page.locator('.ovo-poll-notice-progress').last().innerText(), /答案已全部提交，可以揭晓/);
    await matchCard.locator('[data-poll-action="reveal"]').click();
    await matchCard.locator('.ovo-poll-match-result').waitFor();
    assert.ok((await matchCard.innerText()).includes('心有灵犀'));
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('已揭晓'));
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('在家看电影'));
    await page.evaluate(()=>{db.groups[0]=JSON.parse(JSON.stringify(db.groups[0]));renderTest()});
    assert.equal(await page.locator('.ovo-poll-match-result').count(),1,'Cards survive persistence/reload');
    assert.ok((await page.locator('.ovo-poll-notice').last().innerText()).includes('已揭晓'),'Narration survives reload');
    for(const width of [320,390,768]){
        await page.setViewportSize({width,height:844});
        for(const night of [false,true]){
            await page.evaluate(night=>document.body.classList.toggle('night-mode-active',night),night);
            await page.locator('#poll-expansion-btn').click();
            await page.locator('[data-poll-action="more"]').click();
            const layout=await page.locator('.ovo-poll-sheet').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:document.documentElement.clientWidth,scroll:el.scrollWidth,client:el.clientWidth,bg:getComputedStyle(el).backgroundColor};});
            assert.ok(layout.left>=-1&&layout.right<=width+1&&layout.top>=0&&layout.bottom<=845,JSON.stringify(layout));
            assert.ok(layout.scroll<=layout.client+1,'No horizontal overflow');
            assert.equal(layout.bg,night?'rgb(44, 55, 64)':'rgb(255, 255, 255)');
            if(screenshotDir&&width===320&&night)await page.screenshot({path:path.join(screenshotDir,'poll-mobile-night.png')});
            await page.keyboard.press('Escape');
        }
    }
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>aiCalls),0);
    console.log('Poll browser checks passed: production cards/parser/settings, no automatic requests, local voting/revoting, sealed reveal, anonymous multi-select, rollback, persisted reload, themed custom controls and 320/390/768px day/night layouts.');
} finally { await browser.close();await new Promise(resolve=>server.close(resolve)); }
