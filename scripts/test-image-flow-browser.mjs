// Offline browser test. No server or real account. Intercept every request before it leaves Chromium.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const scripts = ['core/ui-and-content-utils','core/face-lock','core/novelai-compat','core/api-and-image-utils',
    'data/defaults-and-state','ui','modules/chat-render/message-list','modules/chat-render/message-bubble',
    'modules/chat-render/message-reactions','modules/chat-render/message-actions','modules/chat-render/image-generation',
    'modules/chat_ops','settings/image-api-settings','modules/video_call','modules/moments-publishing','chat'];
const markup = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${read('css/base.css')}\n${read('css/chat.css')}
body { margin:0 } #message-area {display:block;height:490px;overflow:auto;padding:12px}
#chat-room-screen {display:block} .message-wrapper {display:flex;min-width:200px}
</style><main id="chat-room-screen" class="active"><div id="message-area"></div></main><div id="chat-expansion-panel"></div>
<div id="vc-nai-bg"><img id="vc-nai-bg-img"></div><div id="toast-notification" hidden><span class="toast-avatar"></span><span class="toast-name"></span><span class="toast-message"></span></div>
<dialog id="parent"><input id="draft" value="输入保留"><button id="trigger">测试</button></dialog>
<div hidden>${read('src/html/screens/api-settings/image-apis.html')}</div>`;
const browser = await chromium.launch({ headless: true, executablePath: process.env.OVO_TEST_CHROMIUM || undefined });
try {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 640 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', err => { errors.push(err.message); console.error(err.stack); });
    await page.route('**/*', route => route.request().url() === 'https://local.test/'
        ? route.fulfill({ contentType: 'text/html', body: markup }) : route.abort());
    await page.goto('https://local.test/');
    for (const file of scripts) await page.addScriptTag({ content: read('js/' + file + '.js') });
    await page.evaluate(png => {
        window.fakePng = png;
        window.DOMPurify = { sanitize: s => s };
        window.isNodeArchiveNotice = () => false;
        window.renderChatList = () => {};
        window.saveCharacter = window.saveGroup = async () => true;
        window.setGroupAvatarImage = () => {};
        window.savedCalls = [];
        window.blocked = [];
        window.fetch = async (url, opts) => {
            savedCalls.push([url, opts.method]);
            if (typeof opts.body === 'string') window.sentBody = JSON.parse(opts.body);
            if (window.mode === 'hold') await new Promise(resolve => blocked.push(resolve));
            if (window.mode === 'bad') return Response.json({ error: { message: 'unknown model sk-fakeSECRET' } }, {status:400});
            if (window.mode === 'broken') return Response.json({data:[{b64_json:'iVBORbroken'}]});
            if (window.mode === 'job') return Response.json({task_id:'123'});
            if (window.mode === 'gemini') return Response.json({ candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png}}]}}] });
            if (window.mode === 'stability') return new Response(Uint8Array.from(atob(png),x=>x.charCodeAt(0)), {headers:{'Content-Type':'image/png'}});
            return Response.json({data:[{b64_json:png}]});
        };
        db.characters = ['A','B'].map(id => ({id, realName:id, remarkName:id, history:[], bgToastEnabled:false}));
        db.groups = [{id:'G',name:'G',me:{nickname:'M'},members:[{id:'a',originalCharId:'A',realName:'A',groupNickname:'A'}],history:[],bgToastEnabled:false}];
        db.gptImageSettings = {url:'https://mock.invalid', key:'fakeSECRET', model:'gpt-image-1'};
        db.googleImageSettings = {key:'fakeSECRET'};
        db.stabilityImageSettings = {key:'fakeSECRET'};
        db.novelAiSettings = {token:'fakeSECRET',model:'nai-diffusion-3',generationMode:'normal'};
        db.autoCompressImage = false;
        db.imageProviderOrder = ['gpt'];
        window.enter = (id='A') => {
            currentChatId = id;
            currentChatType = id === 'G' ? 'group' : 'private';
            renderMessages();
        };
        window.arrive = (id, room='A', content='[A发来的照片/视频：照片{{photo, [red], night}}]') => {
            const chat = room === 'G' ? db.groups[0] : db.characters.find(c => c.id === room);
            const msg = { id, timestamp:Date.now(), role:'assistant', content, parts:[{type:'text',text:content}], senderId:'a' };
            chat.history.push(msg);
            addMessageBubble(msg, room, room === 'G' ? 'group' : 'private');
        };
        setupMessageLongPress(messageArea);
        enter('B');
    }, png);
    const modal = page.locator('dialog.ovo-image-failure');
    const idle = () => page.waitForFunction(() => !activeImageJobs);
    const closed = async () => {
        await modal.waitFor({ state: 'detached' });
        await page.waitForFunction(() => !history.state?.ovoImageFailure);
    };
    await page.evaluate(() => arrive('other'));
    await idle();
    assert.equal(await page.locator('.image-bubble').count(),0);
    await page.evaluate(() => enter('A'));
    await page.locator('.image-bubble img').waitFor();
    await page.evaluate(() => {
        window.mode='hold'; arrive('running'); retryImageGen('running','A','private'); enter('B');
    });
    assert.equal(await page.evaluate(() => blocked.length),1);
    await page.evaluate(() => blocked.shift()());
    await idle();
    await page.evaluate(() => enter());
    assert.equal(await page.locator('.image-bubble img').count(),2);
    await page.evaluate(() => { db.imageProviderOrder=[]; arrive('old'); db.imageProviderOrder=['gpt']; renderMessages(); window.mode='job'; });
    assert.equal(await page.evaluate(() => savedCalls.length),2);
    const card = page.locator('[data-id="old"] .pv-card');
    await card.scrollIntoViewIfNeeded();
    const rect = await card.boundingBox();
    const touch = await ctx.newCDPSession(page);
    const point = {x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2)};
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await page.waitForTimeout(520);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.getByText('重新生成图片',{exact:true}).tap();
    await modal.waitFor();
    assert.match(await modal.innerText(),/查询地址/);
    await modal.locator('summary').tap();
    await modal.getByText('我知道了').tap();
    await closed();
    await page.locator('[data-id="old"] .ovo-image-action').tap();
    await modal.waitFor();
    await page.touchscreen.tap(5,5);
    await closed();
    await page.evaluate(() => {
        const parent = document.querySelector('#parent');
        parent.showModal();
        document.querySelector('#trigger').focus();
        window.mode='bad'; arrive('error1'); arrive('error2');
    });
    await idle();
    await modal.waitFor();
    const pos = await modal.boundingBox();
    assert.ok(Math.abs(pos.x + pos.width/2 - 187.5)<2 && Math.abs(pos.y+pos.height/2-320)<2);
    assert.ok(!(await modal.textContent()).includes('fakeSECRET'));
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(),1);
    await page.goBack();
    await closed();
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id,document.querySelector('#draft').value,document.querySelector('#parent').open]),['trigger','输入保留',true]);
    await page.evaluate(() => {
        document.querySelector('#parent').close();
        window.mode='broken'; arrive('invalid');
    });
    await modal.waitFor();
    await modal.getByText('我知道了').tap();
    await closed();
    await page.evaluate(() => { window.mode='hold'; arrive('cancel'); });
    await page.locator('[data-id="cancel"] .ovo-image-action').tap();
    await page.evaluate(() => blocked.shift()());
    await idle();
    assert.equal(await modal.count(),0);
    for (const [provider, mode] of [['google','gemini'],['stability','stability'],['novelai','novelai'],['gpt','ok']]) {
        await page.evaluate(([p,m]) => { db.imageProviderOrder=[p]; window.mode=m; enter('G'); arrive(p,'G'); }, [provider, mode]);
        await idle();
        assert.ok(await page.evaluate(p=>!!db.groups[0].history.find(m=>m.id===p).novelAiImageUrl,provider),provider);
    }
    await page.evaluate(() => {
        enter('A'); window.mode='ok';
        const a = db.characters[0];
        a.useRealGallery=true;
        a.gallery=[{name:'相册原图',url:'https://local.test/original'}];
        arrive('album','A','[A发来的照片/视频：相册原图]');
    });
    assert.equal(await page.locator('[data-id="album"] img[alt="相册原图"]').getAttribute('src'),'https://local.test/original');
    await page.evaluate(() => retryImageGen('album','A','private'));
    await idle();
    assert.match(await page.locator('[data-id="album"] .image-bubble img').getAttribute('src'),/^data:image/);
    await page.evaluate(() => { window.mode='bad'; retryImageGen('album','A','private'); });
    await idle();
    await modal.waitFor();
    assert.match(await page.locator('[data-id="album"] .image-bubble img').getAttribute('src'),/^data:image/);
    await modal.getByText('我知道了').tap();
    await closed();
    await page.evaluate(() => {
        const a=db.characters[0];
        a.vcGptDrawEnabled=true;
        VideoCallModule.state.currentChat=a;
        VideoCallModule.state.isCallActive=true;
        return VideoCallModule.startCallImage('video portrait');
    });
    await modal.waitFor();
    assert.match(await modal.innerText(),/视频通话/);
    await modal.getByText('我知道了').tap();
    await closed();
    await page.evaluate(() => {
        setupGptImageSettings();
        const parent = document.querySelector('#parent');
        parent.append(document.querySelector('#gpt-image-test-btn'));
        parent.showModal();
    });
    await page.locator('#gpt-image-test-btn').tap();
    await modal.waitFor();
    assert.match(await modal.innerText(),/测试生图/);
    await modal.getByText('我知道了').tap();
    await closed();
    await page.evaluate(() => {
        document.querySelector('#parent').close();
        showImageFailure('详细原因 '.repeat(320));
    });
    await modal.locator('summary').tap();
    assert.ok(await modal.evaluate(el => el.scrollHeight>el.clientHeight));
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:185,y:460}]});
    for (let y=440; y>=180; y-=20) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:185,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(()=>document.querySelector('.ovo-image-failure').scrollTop>0);
    await page.keyboard.press('Escape');
    await closed();
    const prompt = await page.evaluate(async () => {
        window.mode='ok';
        db.moments={posts:[]};
        window.getAvailablePrivateStickers=()=>[];
        window.updateStoredMoments=async fn=>{db.moments=fn(db.moments);};
        db.characters[0].gptArtistPrompt='style A';
        const b=db.characters[1];
        b.gptArtistPrompt='style B';
        b.momentsPostEnabled=true;
        await MomentsPublishing.publishRolePost(b,[{kind:'生图',value:'portrait'}],{requestRoundId:'post'});
        if (!db.moments.posts[0]?.media[0]?.data) throw Error('missing generated image');
        return sentBody.prompt;
    });
    assert.match(prompt,/style B/);
    assert.doesNotMatch(prompt,/style A/);
    await page.evaluate(() => {
        window.mode='bad';
        return MomentsPublishing.publishRolePost(db.characters[1],[{kind:'生图',value:'portrait'}],{requestRoundId:'failed'});
    });
    await modal.waitFor();
    assert.match(await modal.innerText(),/动态 · B/);
    await modal.getByText('我知道了').tap();
    await closed();
    await page.evaluate(() => {
        window.mode='ok'; window.saveCharacter=async()=>false;
        arrive('storage');
    });
    await modal.waitFor();
    assert.match(await modal.innerText(),/保存失败/);
    await modal.getByText('我知道了').tap();
    await closed();
    assert.deepEqual(errors,[]);
    console.log('Image flow, private and group, four providers, touch, retry, cancellation and modal stack passed.');
} finally { await browser.close(); }
