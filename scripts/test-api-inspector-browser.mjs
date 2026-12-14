import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createReadingServer } from '../server/reading/start.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = createReadingServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
const browser = await chromium.launch({headless:true,executablePath:process.env.OVO_TEST_CHROMIUM});
const page = await browser.newPage({ viewport:{width:Number(process.env.INSPECT_WIDTH)||360,height:Number(process.env.INSPECT_HEIGHT)||740},isMobile:true,hasTouch:true,serviceWorkers:'block' });
page.setDefaultTimeout(5500);
const errors = [];
page.on('pageerror', e=>{ errors.push(e.message); console.error(e.stack); });
const revision = readFileSync('js/data/defaults-and-state.js','utf8').match(/revision:\s*['"]([^'"]+)['"]/)?.[1] || '';
await page.addInitScript(value=>{
    localStorage.setItem('storage_persist_prompted','true');
    localStorage.setItem('lastSeenVersion','6.9.6');
    localStorage.setItem('lastSeenUpdateLogRevision',value);
},revision);
let sent=0;
await page.route('**/*', route=>{
    const url=route.request().url();
    if(!url.startsWith(origin+'/')) return route.abort();
    if(!url.includes('/mock/')) return route.continue();
    sent++;
    if (url.includes('/text-to-speech/')) return route.fulfill({contentType:'audio/mpeg',body:Buffer.from([0x49,0x44,0x33,0])});
    if (url.includes('/embeddings')) return route.fulfill({contentType:'application/json',body:JSON.stringify({data:[{index:0,embedding:[0.1,0.2,0.3]}]})});
    if(url.includes('/fail')) return route.fulfill({status:502,body:'上游错误'});
    if(url.includes('/stream')) return route.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"收到"}}]}\n\ndata: {"usage":{"prompt_tokens":11,"completion_tokens":7}}\n\ndata: [DONE]\n\n'});
    return route.fulfill({contentType:'application/json',headers:{'x-request-id':'provider-'+sent},body:JSON.stringify({id:'resp-'+sent,choices:[{message:{content:'答案 '+ '字'.repeat(100010)+'末尾'}}],usage:{prompt_tokens:9,completion_tokens:3}})});
});
const find=s=>page.locator(s);
const dialog=()=>find('dialog.ac-dialog').last();
const click=async name=>dialog().getByRole('button',{name,exact:true}).tap();
const shot=async()=>{
    if(!process.env.INSPECT_SHOT) return;
    await page.waitForTimeout(350);
    console.log('IMG'+(await page.screenshot({type:'jpeg',quality:89})).toString('base64')+'ENDIMG');
};
async function open(layout) {
    await page.evaluate(mode=>{db.homeLayoutMode=mode;setupHomeScreen();switchScreen('home-screen');},layout);
    if(layout==='free') {
        const tile=find('.free-home-page .free-home-app').filter({hasText:/^调用记录$/});
        assert.equal(await tile.count(),1);
        const index=await tile.evaluate(e=>e.closest('.free-home-page').dataset.pageIndex);
        await find('.free-home-dot[data-home-page="'+index+'"]').tap();
        await tile.waitFor({state:'visible'});
        await tile.tap();
    } else {
        const tile=find('#home-screen [data-target="api-call-inspector-screen"]');
        assert.equal(await tile.locator('img').evaluate(i=>i.complete && i.naturalWidth>0),true);
        await tile.tap();
    }
    await find('#api-call-inspector-screen.active').waitFor();
}
try {
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof db==='object' && document.querySelector('.app-icon'),undefined,{timeout:20000});
    await open('classic');
    await find('.ac-empty').waitFor();
    assert.equal(await find('#ac-rpm').innerText(),'0');
    await shot();
    await find('#ac-back').tap();
    await open('free');
    const samples=await page.evaluate(async ()=>{
        const msg='第一个字 \n  '+'长'.repeat(100100)+'尾部 <b>原文</b>';
        const body=JSON.stringify({model:'测试模型',messages:[{role:'system',content:'系统提示词'},{role:'user',content:msg}]});
        const call=(endpoint,path,extra={},payload=body)=>fetch('/mock/'+endpoint+'?key=private-key-value',{method:'POST',headers:{Authorization:'Bearer secret-12345'},body:payload,
            ovoTrace:{path,op:'group',chat:{id:'c',name:'测试角色'},...extra}}).then(r=>r.text());
        const answer=await call('reply','私聊 › 生成回复');
        await call('reply','私聊 › 生成回复');
        await call('reply','私聊 › 生成回复',{retry:'模拟重试'});
        await call('reply','私聊 › 生成回复',{},body.replace('尾部','尾巴'));
        await call('stream','日记 › 自动总结',{},'{"prompt":"小结"}');
        await call('fail','论坛 › 刷新 › 生成帖子',{},'{"apiKey":"secret-12345","prompt":"测试"}');
        await call('query','视频 › 查询任务进度',{query:true},'{}');
        await call('query','视频 › 查询任务进度',{query:true},'{}');
        return [body.length,answer.length];
    });
    await page.waitForFunction(async()=>{const a=await ApiCallInspector.list();return a.length===8 && a.every(r=>r.duration!=null);});
    await page.waitForFunction(()=>document.querySelectorAll('.ac-row').length===8);
    const check = await page.evaluate(async ()=>{
        const records=await ApiCallInspector.list(), item=records.find(r=>r.providerId==='provider-1');
        return [item.input.length,item.output.length,item.responseId,records.find(r=>r.feature.startsWith('日记')).usage.output,/secret-12345|private-key-value/.test(JSON.stringify(records))];
    });
    assert.deepEqual(check,[...samples,'resp-1',7,false]);
    assert.equal(await find('#ac-rpm').innerText(),'8');
    assert.equal(await find('#ac-duplicates').innerText(),'1');
    assert.equal(await find('#ac-retries').innerText(),'1');
    assert.ok((await find('#ac-wave').getAttribute('d')).includes(' C'));
    assert.match(await find('#ac-duration').innerText(),/毫秒|秒/);
    await shot();
    await find('[data-kind=duplicate]').tap();
    assert.equal(await find('.ac-row').count(),1);
    await find('.ac-row').tap();
    await dialog().evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
    assert.ok(await dialog().evaluate(d=>Math.abs(d.getBoundingClientRect().bottom-innerHeight)<2));
    await shot();
    await dialog().locator('summary').filter({hasText:'发送原文'}).tap();
    assert.ok((await dialog().locator('pre').first().textContent()).endsWith('<b>原文</b>"}]}'));
    const offset=await dialog().locator('.ac-panel').evaluate(p=>{p.scrollTop=45;return p.scrollTop;});
    assert.ok(offset>0);
    await click('逐字对比');
    await dialog().getByText(/两笔保存的文字完全相同/).waitFor();
    await dialog().locator('select').first().selectOption(await page.evaluate(async()=>(await ApiCallInspector.list()).find(r=>r.providerId==='provider-4').id));
    assert.equal(await dialog().locator('.ac-remove').first().textContent(),'巴');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.querySelectorAll('dialog.ac-dialog').length===1);
    assert.equal(await dialog().locator('details').first().evaluate(e=>e.open),true);
    assert.equal(await dialog().getByRole('button',{name:'逐字对比'}).evaluate(el=>el===document.activeElement),true);
    await page.goBack();
    await page.waitForFunction(()=>!document.querySelector('dialog.ac-dialog'));
    assert.ok(await find('.ac-row').first().evaluate(el=>el===document.activeElement));
    await find('#ac-reset').tap();
    await find('#ac-filter').tap();
    await dialog().locator('select').first().selectOption('日记 › 自动总结');
    await click('应用筛选');
    assert.equal(await find('.ac-row').count(),1);
    await find('#ac-reset').tap();
    await find('#ac-search-toggle').tap();
    await find('#ac-search').fill('尾巴');
    assert.equal(await find('.ac-row').count(),1);
    await find('#ac-export').tap();
    const download=page.waitForEvent('download');
    await click('保存到本机');
    const saved=await download;
    assert.equal(JSON.parse(readFileSync(await saved.path(),'utf8')).length,1);
    await saved.delete();
    await find('#ac-reset').tap();
    assert.equal(await find('#ac-searchbar').isVisible(),false);
    await page.evaluate(()=>document.body.classList.add('night-mode-active'));
    await find('#ac-options').tap();
    await shot();
    await dialog().locator('[type=number]').fill('5');
    await click('保存设置');
    await dialog().getByText('减少保留数量',{exact:true}).waitFor();
    await click('取消');
    assert.equal(await dialog().locator('[type=number]').inputValue(),'5');
    await click('清空调用记录');
    await page.touchscreen.tap(4,5);
    await page.waitForFunction(()=>document.querySelectorAll('dialog.ac-dialog').length===1);
    await click('清空调用记录');
    await click('确认清空');
    await page.waitForFunction(async()=>!(await ApiCallInspector.list()).length);
    await click('关闭');
    await find('.ac-empty').waitFor();
    assert.equal(sent,8);
    await page.evaluate(async origin=>{
        const cfg={url:origin+'/mock', key:'mock-only-credential',model:'sample-model',provider:'newapi'};
        await callChatCompletion({messages:[{role:'user',content:'写一段剧情'}]},cfg);
        await testApiNode({...cfg,id:'test-node',protocol:'openai_chat'});
        await testVectorApiConfiguration(cfg);
        await OvoVeoService.submit(cfg,{prompt:'测试视频',ratio:'9:16',mode:'text'},[]);
        await OvoVeoService.query(cfg,'task-abc');
        const audio=await MinimaxTTSService.synthesize('试听语音','reader','auto',{config:{enabled:true,provider:'elevenlabs',elevenUrl:cfg.url,elevenApiKey:cfg.key,elevenModel:'voice-test'}});
        URL.revokeObjectURL(audio);
    },origin);
    await page.waitForFunction(async()=>{const a=await ApiCallInspector.list();return a.length>=6 && a.every(r=>r.duration!=null);});
    const paths = await page.evaluate(async()=>(await ApiCallInspector.list()).map(r=>r.feature));
    console.log(paths);
    for (const expected of ['小剧场 › 生成剧情','接口设置 › 测试节点连接','向量记忆 › 测试连接','视频 › 提交生成','视频 › 查询任务进度','语音 › 试听音色 › elevenlabs']) assert.ok(paths.includes(expected));
    assert.equal(sent,14);
    await page.waitForFunction(()=>document.querySelectorAll('.ac-row').length===6);
    await shot();
    await find('.ac-row').filter({hasText:'试听音色'}).tap();
    await dialog().locator('audio').waitFor();
    await shot();
    await click('关闭');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof db==='object' && document.querySelector('.app-icon'));
    assert.equal(await page.evaluate(async()=>(await ApiCallInspector.list()).length),6);
    assert.equal(sent,14);
    // 再次进入后核对持久化、暂停、恢复及缩减保留数量。
    await open('classic');
    await find('#ac-options').tap();
    await dialog().locator('input[type=checkbox]').uncheck();
    await click('保存设置');
    await find('#ac-live').getByText('已暂停').waitFor();
    await page.evaluate(()=>fetch('/mock/paused',{method:'POST',body:'{}',ovoTrace:{path:'暂停测试'}}).then(r=>r.text()));
    assert.equal(await page.evaluate(async()=>(await ApiCallInspector.list()).length),6);
    await find('#ac-options').tap();
    await dialog().locator('input[type=checkbox]').check();
    await dialog().locator('input[type=number]').fill('2');
    await click('保存设置');
    await click('确认减少');
    await page.waitForFunction(async()=>ApiCallInspector.recording && (await ApiCallInspector.list()).length===2);
    await click('关闭');
    await page.evaluate(async()=>{
        const media=new FormData();
        media.append('prompt','图文测试');
        media.append('attachment',new Blob(['test'],{type:'image/png'}),'test.png');
        await fetch('/mock/media',{method:'POST',body:media,ovoTrace:{path:'图片 › 参考图测试'}}).then(r=>r.text());
    });
    await page.waitForFunction(async()=>{const a=await ApiCallInspector.list();return a[0].files?.[0]?.file?.size===4 && a[0].duration!=null;});
    assert.equal(sent,16);
    const upload = bytes=>page.evaluate(async bytes=>{
        const media=new FormData();
        media.append('prompt','图文测试');
        media.append('attachment',new Blob([bytes],{type:'image/png'}),'test.png');
        await fetch('/mock/media',{method:'POST',body:media,ovoTrace:{path:'图片 › 参考图测试'}}).then(r=>r.text());
    },bytes);
    await upload('xxxx');
    await page.waitForFunction(async()=>{const a=await ApiCallInspector.list();return a[0].providerId==='provider-17' && a[0].duration!=null;});
    await page.evaluate(()=>ApiCallInspector.open());
    assert.equal(await find('.ac-row .ac-danger').count(),0);
    await upload('xxxx');
    await page.waitForFunction(()=>document.querySelectorAll('.ac-row .ac-danger').length===1);
    await find('.ac-row .ac-danger').tap();
    await click('逐字对比');
    await dialog().getByText(/附件内容相同/).waitFor();
    await click('关闭');
    await click('关闭');
    await page.evaluate(async()=>{
        const store = new Dexie('EPhoneApiInspector');
        await store.open();
        await store.table('calls').bulkPut([
            {id:'legacy',timestamp:Date.now()+1,feature:'旧版功能',input:'旧版原文',trace:{chat:{name:'旧角色'},operationId:'past'}},
            {id:'interrupted',timestamp:Date.now()+2,feature:'长回复中断',op:'unfinished',input:'已发出',interrupted:true}
        ]);
        store.close();
        await ApiCallInspector.open();
    });
    await find('.ac-row').filter({hasText:'旧版功能'}).tap();
    await dialog().getByText(/旧版记录可能已截断/).waitFor();
    await click('关闭');
    await find('.ac-row').filter({hasText:'长回复中断'}).tap();
    await dialog().getByText(/没有保存到完成结果/).waitFor();
    await click('关闭');
    await page.evaluate(async()=>{
        const store=new Dexie('EPhoneApiInspector');
        await store.open();
        const now=Date.now();
        await ApiCallInspector.setRecordLimit(100);
        await ApiCallInspector.clearHistory();
        await store.table('calls').bulkPut([3,10,11,22,30,42,51,70].map((seconds,i)=>({
            id:'chart-'+i,op:'test',timestamp:now-seconds*1000,feature:'群聊 › 生成回复',
            actor:'长名称测试'.repeat(8),model:'m'.repeat(65),ok:true,duration:i===7 ? 8000 : 250+i*100
        })));
        store.close();
        await ApiCallInspector.open();
    });
    await find('#ac-records').tap();
    assert.equal(await find('#ac-rpm').innerText(),'7');
    assert.equal(await find('#ac-total').innerText(),'8');
    assert.match(await find('#ac-duration').innerText(),/550\s*毫秒/);
    assert.ok(await find('#ac-scroll').evaluate(el=>el.scrollWidth===el.clientWidth));
    await shot();
    await find('.ac-row').first().tap();
    assert.ok((await dialog().innerText()).includes('m'.repeat(65)));
    assert.ok(await dialog().locator('.ac-panel').evaluate(el=>el.scrollWidth===el.clientWidth));
    await click('关闭');
    assert.equal(sent,18);
    assert.deepEqual(errors,[]);
    console.log('调用记录测试通过');
} catch(e) {
    console.error(await page.evaluate(()=>[document.querySelector('.screen.active')?.id,document.body.innerText.slice(-490)]));
    await shot();
    throw e;
} finally {
    await browser.close();
    server.close();
}
