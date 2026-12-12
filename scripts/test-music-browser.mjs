// Isolated browser fixture: no user database, music account, or model API is accessed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createPushServer } from '../server/push/server.mjs';
import { createSpotifyRelay, spotifyRelayPath } from '../server/push/spotify-relay.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const files = ['together-chat', 'providers', 'library', 'player', 'ui'];
function tone(seconds) {
    const buffer = Buffer.alloc(44 + 8000 * 2 * seconds);
    buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(buffer.length - 44, 40);
    return buffer;
}
const wav = tone(60), fullWav = tone(240);
const harness = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/layout.css"><link rel="stylesheet" href="/css/chat.css"><link rel="stylesheet" href="/css/modules/music.css">
<style>body{margin:0}.phone-screen{height:100vh}.screen{min-height:0}#music-screen{animation:none}</style>
<div class="phone-screen"><div id="home-screen" class="screen active"></div>
<div id="chat-room-screen" class="screen"><div id="message-area"></div>
    <input type="checkbox" id="setting-music-together-invites" aria-label="允许角色主动邀请一起听">
</div>
<div id="contacts-screen" class="screen">
    <button type="button" id="music-test-open-modal">打开弹窗</button>
    <div id="music-test-modal" class="modal-overlay">
        <div class="modal-window"><button type="button" id="music-test-close-modal">关闭弹窗</button></div>
    </div>
</div>
<nav id="global-bottom-nav" class="bottom-nav" style="display:none">底部导航</nav>
${read('src/html/screens/music.html')}</div>
<script src="/js/data/defaults-and-state.js"></script>
<script>
const testModal = document.getElementById('music-test-modal');
document.getElementById('music-test-open-modal').onclick = () => testModal.classList.add('visible');
document.getElementById('music-test-close-modal').onclick = () => testModal.classList.remove('visible');
window.db={characters:[{id:'c1',realName:'测试角色',myName:'测试身份',persona:'温和的音乐爱好者',history:[]}],apiSettings:{url:'https://model.invalid',model:'test',key:'model-secret'},musicSecrets:{yaohu:'service-secret'}};
window.currentChatId=null;window.currentChatType=null;window.renderChatList=()=>{};
window.openChatRoom=(id,type,{focusMessageId}={})=>{
    currentChatId=id;currentChatType=type;switchScreen('chat-room-screen');
    const chat=db.characters.find(character=>character.id===id);
    messageArea.replaceChildren();
    for (const message of chat.history) addMessageBubble(message,id,type);
    if (focusMessageId) messageArea.querySelector('[data-id="'+CSS.escape(focusMessageId)+'"] button')?.focus();
};
window.addMessageBubble=(message,id)=>{
    if(currentChatId!==id)return;
    const bubble=renderMessageBubble(message,false,null,db.characters.find(c=>c.id===id));
    if(bubble)messageArea.append(bubble);
};
window.OVO_PUBLIC_BACKGROUND_URL=location.origin+'/ovo-background';
db.musicSettings=JSON.parse(sessionStorage.getItem('musicSettings') || '{}');
db.musicLibrary={tracks:[{id:'998',platform:'netease',name:'上次播放'}],current:'netease:998',queue:['netease:998'],position:24,recent:['netease:998']};
window.saved=[];window.notices=[];window.exports=[];window.aiRequests=[];window.assetMap=new Map();
window.saveGlobalSettings=async keys=>{saved.push(keys);if(keys.includes('musicSettings')){if(window.failMusicSettings)return false;sessionStorage.setItem('musicSettings',JSON.stringify(db.musicSettings))}return true};window.saveCharacter=async()=>true;window.showToast=v=>notices.push(v);window.customConfirm=async()=>true;
window.dexieDB={musicAssets:{get:async id=>assetMap.get(id),bulkPut:async a=>a.forEach(x=>assetMap.set(x.id,x)),delete:async id=>assetMap.delete(id)},globalSettings:{put:async()=>{}},transaction:async(...args)=>args.at(-1)()};
window.OvoFileDownload={save:async(blob,name)=>{exports.push({name,body:JSON.parse(await blob.text())});return true}};
window.fetchAiResponse=async(config,body,headers,endpoint,stream,options)=>{aiRequests.push(body);if(window.musicReplyFixture)return window.musicReplyFixture();await new Promise(r=>setTimeout(r,40));return '这首歌让人很放松。'};
</script>
<script src="/js/ui.js"></script><script src="/js/core/centered-select.js"></script><script src="/js/core/ui-and-content-utils.js"></script><script src="/js/core/bilingual-content.js"></script><script src="/js/generated/notification-policy.js"></script><script src="/js/modules/chat-render/message-bubble.js"></script><script src="/js/modules/chat-ai/response-and-control.js"></script><script src="/js/modules/custom-widgets.js"></script><script src="/js/modules/free-home.js"></script>
<script src="/js/modules/chat-render/message-list.js"></script>
<script src="/js/modules/chat-ai/private-prompt.js"></script>
<script src="/js/modules/chat-ai/request-and-stream.js"></script>
<script src="/js/modules/music/core.js"></script>
<script>if(location.search==='?paused') window.OVOMusicCore={...OVOMusicCore,playbackEnabled:false};</script>
${files.map(f=>`<script src="/js/modules/music/${f}.js"></script>`).join('')}
<script type="module">
import DOMPurify from '/js/vendor/reading/purify.es.mjs';
window.DOMPurify=DOMPurify;
window.processToastQueue=()=>{while(notificationQueue.length)notices.push(notificationQueue.shift())};
window.getApiConfigForFeature=(feature,config,owner)=>{window.lastRole=owner.character.id;return config};window.isApiConfigReady=c=>!!c.model;window.getApiConfigHeaders=()=>({});window.getApiConfigEndpoint=()=>'';
(async()=>{await MusicApp.init();if(OVOMusicCore.playbackEnabled)switchScreen('music-screen');window.ready=true})()
</script></html>`;
let musicServer;
const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]);
    if (name.startsWith('/ovo-background/public/music/')) {
        req.url = req.url.slice('/ovo-background'.length);
        musicServer.emit('request', req, res);
        return;
    }
    if (name === '/') { res.setHeader('Content-Type', 'text/html;charset=utf-8'); res.end(harness); return; }
    if (name === '/tone.wav' || name === '/full-tone.wav') { res.setHeader('Content-Type', 'audio/wav'); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Access-Control-Allow-Origin', '*'); res.end(name === '/full-tone.wav' ? fullWav : wav); return; }
    if (name === '/cover.svg') { res.setHeader('Content-Type', 'image/svg+xml'); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#345370"/><text x="30" y="160" fill="white" font-size="38">Music</text></svg>'); return; }
    const target = path.resolve(root, '.' + name); if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try { res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(target)); } catch (_) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const musicRequests = [];
const justin = { id: 35531, name: 'Justin Bieber', picUrl: origin + '/cover.svg' };
const nicki = { id: 70183, name: 'Nicki Minaj', picUrl: origin + '/cover.svg' };
const duet = { id: 18637990, name: 'Beauty And A Beat', ar: [justin, nicki], al: { picUrl: origin + '/cover.svg' } };
const otherSongs = Array.from({ length: 14 }, (_, index) => ({ id: 18700000 + index, name: `Justin 曲目 ${index + 1}`, ar: [justin], al: { picUrl: origin + '/cover.svg' } }));
const believe = { id: 35402356, name: 'Believe', artist: justin, size: 2, picUrl: 'https://p1.music.126.net/believe.jpg' };
const commuteSongs = [duet, ...Array.from({ length: 31 }, (_, index) => ({ id: 18701000 + index, name: `通勤曲目 ${index + 2}`, ar: [nicki] }))];
const commute = { id: 8458285200, name: '元气通勤路', creator: { nickname: '云音乐编辑' }, trackCount: commuteSongs.length, coverImgUrl: 'http://p1.music.126.net/commute.jpg', description: '通勤路上的歌' };
let retryPlaylistPage = true;
musicServer = createPushServer({
    clientToken: 'music-browser-client-test-token'.padEnd(32, '!'), sendToken: 'music-browser-sender-test-token'.padEnd(32, '!'), allowedOrigins: [origin],
    fetchMusic: async url => {
        musicRequests.push({ path: url.pathname, ...Object.fromEntries(url.searchParams) });
        if (url.pathname === '/api/v1/album/35402356') return Response.json({ code: 200, album: believe, songs: [duet, otherSongs[0]] });
        if (url.pathname === '/api/v6/playlist/detail') {
            return Response.json({ code: 200, playlist: { ...commute, tracks: [duet], trackIds: commuteSongs.map(({ id }) => ({ id })) } });
        }
        if (url.pathname === '/api/v3/song/detail') {
            const ids = new Set(JSON.parse(url.searchParams.get('c')).map(({ id }) => id));
            if (ids.has('18701030') && retryPlaylistPage) { retryPlaylistPage = false; return new Response(null, { status: 503 }); }
            return Response.json({ code: 200, songs: commuteSongs.filter(({ id }) => ids.has(String(id))).reverse() });
        }
        const type = url.searchParams.get('type');
        if (type === '10') return Response.json({ code: 200, result: { albumCount: 1, albums: [believe] } });
        if (type === '1000') return Response.json({ code: 200, result: { playlistCount: 1, playlists: [commute] } });
        const offset = url.searchParams.get('offset');
        if (url.searchParams.get('s') === 'Justin Bieber') {
            return Response.json({ code: 200, result: { artistCount: 31, artists: offset === '0' ? [justin, { id: 35532, name: 'Justin Bieber', alias: ['同名歌手'] }] : [{ id: 35533, name: 'Justin Bieber Tribute' }] } });
        }
        if (url.searchParams.get('s') === 'Nicki Minaj') return new Response(null, { status: 503 });
        return Response.json({ code: 200, result: { artistCount: 0 } });
    }
});
const executablePath = process.env.OVO_TEST_CHROMIUM || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const spotifyTrackId = '0VjIjW4GlUZAMYd2vXMi3b';
const spotifyPlaylistId = '37i9dQZF1DX4UtSsGT1Sbe';
const scrapeTrack = { id: spotifyTrackId, name: 'ScrapeSocial 测试歌曲', artists: [{ profile: { name: '测试歌手' } }], albumOfTrack: { name: '测试专辑' }, duration: { totalMilliseconds: 200000 } };
const relayCalls = [];
const relay = createSpotifyRelay({ allowedOrigins: [origin], fetchUpstream: async (url, init) => {
    relayCalls.push({ url, init });
    return Response.json({ success: true, tracks: [scrapeTrack] });
} });
await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
const relayOrigin = `http://127.0.0.1:${relay.address().port}`;
async function testFloatingDisc() {
    const page = await browser.newPage({ viewport: { width: 1000, height: 740 }, hasTouch: true });
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await page.goto(origin);
    await page.waitForFunction(() => window.ready);
    await page.evaluate(async () => {
        const audio = await (await fetch('/tone.wav')).blob();
        await MusicLibrary.importFiles([new File([audio], '唱片测试.wav', { type: audio.type })]);
        MusicApp.render();
    });
    await page.getByRole('button', { name: '音乐设置', exact: true }).click();
    const settings = page.getByRole('dialog', { name: '音乐设置', exact: true });
    const discStyle = settings.getByRole('button', { name: 'CD 唱片', exact: true });
    await discStyle.click();
    await page.waitForFunction(() => document.querySelector('[data-music-action="floating-player-style"][data-style="cd"]').getAttribute('aria-pressed') === 'true');
    await settings.getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('[data-music-page="library"]').click();
    await page.locator('[data-music-list="local"]').first().click();
    await page.locator('#music-list-tracks').getByRole('button', { name: /唱片测试/ }).click();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    await page.locator('#music-player [data-music-action="close-player"]').click();
    await page.locator('[data-music-page="home"]').click();
    await page.locator('#music-screen [data-music-action="exit"]').click();
    await page.evaluate(() => openChatRoom('c1', 'private'));

    const floating = page.locator('#music-floating-player');
    const disc = floating.getByRole('button', { name: '唱片播放控制' });
    const controls = floating.locator('#music-floating-controls');
    const play = controls.locator('[data-music-action="play"]');
    const enter = controls.getByRole('button', { name: '进入音乐' });
    const close = controls.getByRole('button', { name: '收起音乐控制' });
    const assertCollapsed = async () => {
        await controls.waitFor({ state: 'hidden' });
        assert.equal(await disc.getAttribute('aria-expanded'), 'false');
        assert.equal(await controls.getByRole('button').count(), 0);
    };
    await disc.waitFor();
    await assertCollapsed();
    await disc.press('Enter');
    assert.equal(await disc.getAttribute('aria-expanded'), 'true');
    assert.equal(await controls.getByRole('button').count(), 3);
    assert.equal(await page.locator('#chat-room-screen.active').count(), 1);
    await page.keyboard.press('Tab');
    assert.equal(await play.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await assertCollapsed();
    assert.equal(await disc.evaluate(el => el === document.activeElement), true);
    await disc.click();
    await disc.click();
    await assertCollapsed();
    await disc.click();
    await page.mouse.click(20, 200);
    await assertCollapsed();

    await page.setViewportSize({ width: 320, height: 640 });
    for (const [x, y] of [[0, 0], [319, 0], [0, 639], [319, 639]]) {
        const box = await disc.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 8 });
        await page.mouse.up();
        await assertCollapsed();
        await disc.tap();
        assert.equal(await controls.getAttribute('data-side'), x === 0 ? 'right' : 'left');
        assert.equal(await controls.getAttribute('data-tilt'), y === 0 ? 'down' : 'up');
        await controls.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
        for (const button of [play, enter, close]) {
            const { x: left, y: top, width, height } = await button.boundingBox();
            assert.ok(left >= 0 && left + width <= 320 && top >= 0 && top + height <= 640);
            assert.equal(await button.evaluate(el => {
                const rect = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
            }), true, 'each arc control is reachable at every viewport corner');
        }
    }
    await play.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'paused');
    assert.equal(await play.getAttribute('aria-label'), '播放');
    await play.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    await enter.tap();
    await page.locator('#music-screen.active').waitFor();
    await floating.waitFor({ state: 'hidden' });
    await page.locator('#music-screen [data-music-action="exit"]').click();
    await assertCollapsed();

    await page.evaluate(() => switchScreen('contacts-screen'));
    const contacts = page.locator('#contacts-screen');
    await contacts.evaluate(el => {
        el.style.overflowY = 'auto';
        const content = document.createElement('div');
        content.style.minHeight = '1200px';
        el.append(content);
    });
    await disc.tap();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 160, y: 440 }] });
    for (let y = 410; y >= 200; y -= 30) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 160, y }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await page.waitForFunction(() => document.getElementById('contacts-screen').scrollTop > 0);
    assert.equal(await controls.isVisible(), true, 'scrolling away from the controls still works on touch');
    await contacts.evaluate(el => { el.scrollTop = 0; });
    await page.locator('#music-test-open-modal').tap();
    assert.equal(await floating.isHidden(), true);
    await page.locator('#music-test-close-modal').tap();
    await disc.waitFor();
    await assertCollapsed();
    await disc.tap();
    await close.tap();
    await floating.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => MusicPlayer.audio.paused), false, 'closing the disc keeps the music playing');
    await page.close();
    console.log('Music floating disc: collapsed by default, keyboard and touch, four viewport corners, modal layering, playback, music entry, and dismissal passed.');
}
async function testFloatingLyrics() {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort());
    async function loadSongs() {
        await page.waitForFunction(() => window.ready);
        await page.evaluate(async () => {
            const audio = await (await fetch('/tone.wav')).blob();
            await MusicLibrary.importFiles([
                new File([audio], '歌词测试.wav', { type: audio.type }),
                new File(['[00:00.00]第一句\n[00:02.00]第二句\n[00:05.00]第三句'], '歌词测试.lrc'),
                new File([audio], '逐字测试.wav', { type: audio.type }),
                new File(['[00:00.00]<00:00.00>甲<00:01.00>乙<00:03.00>\n[00:04.00]下一行'], '逐字测试.lrc'),
                new File([audio], '纯文字测试.wav', { type: audio.type }),
                new File(['没有时间标记的歌词'], '纯文字测试.lrc'),
                new File([audio], '无歌词测试.wav', { type: audio.type })
            ]);
            MusicApp.render();
        });
        await page.locator('[data-music-page="library"]').click();
        await page.locator('[data-music-list="local"]').first().click();
    }
    const player = page.locator('#music-player');
    const playSong = async name => {
        await page.locator('#music-list-tracks .sp-track-name').getByText(name, { exact: true }).click();
        await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    };
    const floating = page.locator('#music-floating-lyrics');
    const line = floating.locator('.music-lyric-current');
    const nextLine = floating.locator('.music-lyric-next');
    const fills = () => line.locator('.music-lyric-word').evaluateAll(words => words.map(word => word.style.getPropertyValue('--music-lyric-fill')));
    const toggle = player.getByRole('button', { name: '悬浮歌词', exact: true });
    const style = player.getByRole('button', { name: '歌词样式', exact: true });
    const dialog = page.getByRole('dialog', { name: '歌词样式', exact: true });
    const swatch = dialog.getByRole('button', { name: '跟唱颜色', exact: true });
    const picker = page.getByRole('dialog', { name: '跟唱颜色', exact: true });
    const colorInput = picker.getByLabel('颜色值');
    const resetColor = picker.getByRole('button', { name: '恢复默认', exact: true });
    const colorControls = () => picker.evaluate(el => {
        const spectrum = el.querySelector('.music-karaoke-spectrum');
        return [el.querySelector('#music-karaoke-hue').value, ...['x', 'y'].map(axis => spectrum.style.getPropertyValue(`--music-karaoke-${axis}`))];
    });
    const closeLyrics = floating.getByRole('button', { name: '关闭悬浮歌词' });
    const assertCentered = async () => {
        await picker.waitFor();
        const { x, y, width, height } = await picker.boundingBox();
        const viewport = page.viewportSize();
        assert.ok(Math.abs(x + width / 2 - viewport.width / 2) <= 1);
        assert.ok(Math.abs(y + height / 2 - viewport.height / 2) <= 1);
        assert.ok(await picker.evaluate(el => el.matches(':modal')));
    };

    await page.goto(origin);
    await loadSongs();
    await playSong('歌词测试');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.ok(await floating.isHidden());
    await toggle.click();
    await floating.getByText('第一句', { exact: true }).waitFor();
    await player.getByRole('button', { name: '暂停', exact: true }).click();
    await player.getByRole('slider', { name: '播放进度' }).fill('3');
    await floating.getByText('第二句', { exact: true }).waitFor();
    await player.getByRole('button', { name: '歌词', exact: true }).click();
    assert.equal(await player.locator('#music-lyrics .current').textContent(), '第二句');

    await style.click();
    await dialog.waitFor();
    assert.ok(await floating.isHidden());
    assert.ok(await player.evaluate(el => el.inert));
    const secondLineOptions = dialog.getByRole('group', { name: '第二行显示' });
    assert.ok(await secondLineOptions.isHidden());
    await dialog.getByLabel('字体').selectOption('serif');
    await dialog.getByLabel('文字颜色').fill('#8ae2b1');
    await dialog.getByLabel('透明背景').check();
    await dialog.getByLabel('双行歌词').check();
    assert.ok(await secondLineOptions.getByRole('radio', { name: '下一句歌词' }).isChecked());
    await dialog.getByLabel('跟唱变色').check();
    const showClose = dialog.getByRole('switch', { name: '显示关闭按钮' });
    assert.ok(await showClose.isChecked());
    await showClose.uncheck();
    await swatch.click();
    await assertCentered();
    assert.equal(await colorInput.inputValue(), '#FFD45B');
    const defaultColorControls = await colorControls();
    const spectrum = picker.getByRole('group', { name: /颜色区域/ });
    await spectrum.click({ position: { x: 45, y: 49 } });
    assert.notEqual(await colorInput.inputValue(), '#FFD45B');
    await spectrum.press('ArrowRight');
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    assert.ok(await swatch.evaluate(el => el === document.activeElement));
    assert.equal(await swatch.locator('span').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 212, 91)');
    await swatch.click();
    await colorInput.fill('#f1b458');
    assert.equal(await picker.locator('.music-karaoke-color-value>span').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(241, 180, 88)');
    await picker.getByRole('button', { name: '取消', exact: true }).focus();
    await page.keyboard.press('Tab');
    assert.ok(await picker.getByRole('button', { name: '确定', exact: true }).evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    await picker.waitFor({ state: 'hidden' });
    assert.ok(await swatch.evaluate(el => el === document.activeElement));
    const appearance = locator => locator.evaluate(el => ({ color: getComputedStyle(el).color, font: getComputedStyle(el).fontFamily }));
    const sample = dialog.locator('.music-lyric-preview');
    const preview = await appearance(sample);
    assert.equal(preview.color, 'rgb(138, 226, 177)');
    assert.match(preview.font, /SimSun/);
    assert.equal(await sample.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.ok(await sample.locator('.music-lyric-next').isVisible());
    assert.match(await sample.locator('.music-lyric-word').evaluate(el => getComputedStyle(el).backgroundImage), /rgb\(241, 180, 88\)/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await style.evaluate(el => el === document.activeElement));
    assert.deepEqual(await appearance(line), preview);
    assert.deepEqual(await appearance(player.locator('#music-lyrics .current')), preview);
    assert.equal(await floating.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.ok(await closeLyrics.isHidden());
    await toggle.click();
    await floating.waitFor({ state: 'hidden' });
    await toggle.click();
    await line.waitFor();
    assert.equal(await nextLine.textContent(), '第三句');
    assert.ok((await nextLine.boundingBox()).y > (await line.boundingBox()).y);
    assert.deepEqual(await fills(), ['100.00%', '0.00%', '0.00%']);
    await player.getByRole('slider', { name: '播放进度' }).fill('4');
    await page.waitForFunction(() => document.querySelectorAll('#music-floating-lyrics .music-lyric-word')[1]?.style.getPropertyValue('--music-lyric-fill') === '100.00%');
    assert.deepEqual(await fills(), ['100.00%', '100.00%', '0.00%']);

    await page.evaluate(() => switchScreen('contacts-screen'));
    await floating.getByText('第二句', { exact: true }).waitFor();
    const beforeDrag = await floating.boundingBox();
    await page.mouse.move(beforeDrag.x + 30, beforeDrag.y + 22);
    await page.mouse.down();
    await page.mouse.move(240, 180, { steps: 8 });
    await page.mouse.up();
    assert.equal((await floating.boundingBox()).x, 210);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForFunction(() => {
        const { left, right } = document.querySelector('#music-floating-lyrics').getBoundingClientRect();
        return left >= 0 && right <= 320;
    });
    const narrow = await floating.boundingBox();
    await page.locator('#music-test-open-modal').tap();
    assert.ok(await floating.isHidden());
    await page.locator('#music-test-close-modal').tap();
    assert.deepEqual(await floating.boundingBox(), narrow);

    const touch = await page.context().newCDPSession(page);
    const start = { x: narrow.x + 30, y: narrow.y + 22 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let step = 1; step <= 8; step++) {
        const point = { x: start.x - step * 2, y: start.y + step * 12 };
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    const touched = await floating.boundingBox();
    assert.ok(touched.x < narrow.x && touched.y > narrow.y + 50);
    await page.waitForFunction(box => {
        const settings = JSON.parse(sessionStorage.getItem('musicSettings'));
        return settings.lyrics.position.x === box.x && settings.lyrics.position.y === box.y;
    }, touched);

    await page.reload();
    await loadSongs();
    await playSong('歌词测试');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await appearance(line), preview);
    assert.deepEqual(await floating.boundingBox(), touched);
    await style.tap();
    // Chromium can suppress the first touch click after the synthetic drag.
    if (!await dialog.isVisible()) await style.click();
    for (const name of ['透明背景', '双行歌词', '跟唱变色']) assert.ok(await dialog.getByLabel(name).isChecked());
    assert.ok(!await showClose.isChecked());
    await page.setViewportSize({ width: 320, height: 450 });
    await swatch.scrollIntoViewIfNeeded();
    const sheetScroll = await dialog.evaluate(el => el.scrollTop);
    assert.ok(sheetScroll > 0);
    await swatch.tap();
    await assertCentered();
    assert.equal(await colorInput.inputValue(), '#F1B458');
    await colorInput.fill('#227755');
    await resetColor.tap();
    assert.equal(await colorInput.inputValue(), '#FFD45B');
    assert.deepEqual(await colorControls(), defaultColorControls);
    assert.match(await sample.locator('.music-lyric-word').evaluate(el => getComputedStyle(el).backgroundImage), /rgb\(255, 212, 91\)/);
    await picker.getByRole('button', { name: '取消', exact: true }).tap();
    await picker.waitFor({ state: 'hidden' });
    assert.ok(await swatch.evaluate(el => el === document.activeElement));
    assert.equal(await dialog.evaluate(el => el.scrollTop), sheetScroll);
    assert.equal(await swatch.locator('span').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(241, 180, 88)');
    await swatch.tap();
    await resetColor.tap();
    await picker.getByRole('button', { name: '确定', exact: true }).tap();
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await swatch.locator('span').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 212, 91)');
    await swatch.tap();
    await page.touchscreen.tap(3, 3);
    await picker.waitFor({ state: 'hidden' });
    await showClose.check();
    await page.setViewportSize({ width: 320, height: 640 });
    await dialog.getByRole('button', { name: '关闭', exact: true }).tap();
    assert.ok(await style.evaluate(el => el === document.activeElement));
    assert.ok(await closeLyrics.isVisible());
    await player.getByRole('button', { name: '收起播放器' }).click();
    await playSong('逐字测试');
    await player.getByRole('button', { name: '暂停', exact: true }).click();
    await page.evaluate(() => MusicPlayer.seek(1.5));
    await page.waitForFunction(() => document.querySelectorAll('#music-floating-lyrics .music-lyric-word')[1]?.style.getPropertyValue('--music-lyric-fill') === '25.00%');
    assert.equal(await line.textContent(), '甲乙');
    assert.deepEqual(await fills(), ['100.00%', '25.00%']);
    await player.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(() => parseFloat(document.querySelectorAll('#music-floating-lyrics .music-lyric-word')[1]?.style.getPropertyValue('--music-lyric-fill')) > 30);
    await player.getByRole('slider', { name: '播放进度' }).fill('4');
    await page.waitForFunction(() => document.querySelector('#music-floating-lyrics .music-lyric-current')?.textContent === '下一行');
    assert.ok(await nextLine.isHidden());
    await player.getByRole('button', { name: '收起播放器' }).click();
    await playSong('纯文字测试');
    await floating.waitFor({ state: 'hidden' });
    await player.getByRole('button', { name: '歌词', exact: true }).click();
    await player.getByText('没有时间标记的歌词', { exact: true }).waitFor();
    await player.getByRole('button', { name: '收起播放器' }).click();
    await playSong('无歌词测试');
    await floating.waitFor({ state: 'hidden' });
    await player.getByRole('button', { name: '收起播放器' }).click();
    await playSong('歌词测试');
    await closeLyrics.tap();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.ok(await floating.isHidden());
    await style.tap();
    await secondLineOptions.getByRole('radio', { name: '当前句翻译' }).tap();
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('musicSettings')).lyrics.secondLine === 'translation');
    await page.reload();
    await loadSongs();
    await playSong('歌词测试');
    await style.tap();
    assert.ok(await secondLineOptions.getByRole('radio', { name: '当前句翻译' }).isChecked());
    await swatch.tap();
    assert.equal(await colorInput.inputValue(), '#FFD45B');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Music floating lyrics: centered color picker, color reset and persistence, close switch, karaoke timing, and dragging passed.');
}
async function testLyricFontImport() {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort());

    const player = page.locator('#music-player');
    const style = player.getByRole('button', { name: '歌词样式', exact: true });
    const toggle = player.getByRole('button', { name: '悬浮歌词', exact: true });
    const dialog = page.getByRole('dialog', { name: '歌词样式', exact: true });
    const sample = dialog.locator('.music-lyric-preview');
    const floating = page.locator('#music-floating-lyrics');
    const line = floating.locator('.music-lyric-current');
    const appearance = locator => locator.evaluate(el => ({ font: getComputedStyle(el).fontFamily }));
    async function loadSongs() {
        await page.waitForFunction(() => window.ready);
        await page.evaluate(async () => {
            const audio = await (await fetch('/tone.wav')).blob();
            await MusicLibrary.importFiles([
                new File([audio], '歌词测试.wav', { type: audio.type }),
                new File(['[00:00.00]First line'], '歌词测试.lrc')
            ]);
            MusicApp.render();
        });
        await page.locator('[data-music-page="library"]').click();
        await page.locator('[data-music-list="local"]').first().click();
    }
    async function playSong(name) {
        await page.locator('#music-list-tracks .sp-track-name').getByText(name, { exact: true }).click();
        await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    }
    await page.goto(origin);
    await loadSongs();
    await playSong('歌词测试');
    await style.tap();
    await dialog.waitFor();
    await page.setViewportSize({ width: 320, height: 450 });
    const fontField = page.locator('#music-lyric-font');
    const fontPicker = page.getByRole('dialog', { name: '字体', exact: true });
    const importFont = fontPicker.getByRole('option', { name: '导入字体…', exact: true });
    const fontError = page.locator('#music-lyric-font-error');
    const lyricSheet = page.locator('#music-sheet');
    const selectFont = async name => {
        await fontField.tap();
        await fontPicker.getByRole('option', { name, exact: true }).tap();
    };
    const chooseFontFile = async (file, keyboard = false) => {
        if (keyboard) await fontField.press('Enter');
        else await fontField.tap();
        assert.ok(await lyricSheet.evaluate(el => el.inert));
        const [chooser] = await Promise.all([
            page.waitForEvent('filechooser'),
            keyboard ? importFont.press('Enter') : importFont.tap()
        ]);
        await chooser.setFiles(file);
        await fontPicker.waitFor({ state: 'hidden' });
        assert.ok(!await lyricSheet.evaluate(el => el.inert));
    };
    const testFont = (name, variant) => ({
        name, mimeType: 'font/ttf',
        buffer: fs.readFileSync(path.join(root, 'js/vendor/reading/pdf/standard_fonts', `LiberationSans-${variant}.ttf`))
    });
    const firstFontName = '测试字体 & 预览.ttf';
    const replacementName = '替换字体.ttf';
    const waitForSelectedFont = name => page.waitForFunction(value =>
        document.querySelector('#music-lyric-font option:checked')?.textContent === value, name);
    const assertImportedAppearance = async locator => {
        assert.match((await appearance(locator)).font, /OVOMusicLyricCustom/);
        const faces = await page.evaluate(() => Array.from(document.fonts)
            .filter(face => face.family === 'OVOMusicLyricCustom').map(face => face.status));
        assert.deepEqual(faces, ['loaded']);
    };

    await fontField.tap();
    assert.ok(await lyricSheet.evaluate(el => el.inert));
    await page.keyboard.press('Escape');
    await fontPicker.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'music-lyric-font');
    assert.ok(await dialog.isVisible());
    await fontField.tap();
    await page.touchscreen.tap(3, 3);
    await fontPicker.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'music-lyric-font');
    assert.ok(await dialog.isVisible());
    await selectFont('宋体');
    await chooseFontFile([]);
    await waitForSelectedFont('宋体');
    await chooseFontFile(testFont(firstFontName, 'Regular'));
    await waitForSelectedFont(firstFontName);
    await assertImportedAppearance(sample);

    await chooseFontFile({ name: '坏字体.ttf', mimeType: 'font/ttf', buffer: Buffer.from('invalid font') });
    await fontError.waitFor();
    assert.match(await fontError.textContent(), /无法打开/);
    await waitForSelectedFont(firstFontName);

    await page.evaluate(() => { window.failMusicSettings = true; });
    await chooseFontFile(testFont(replacementName, 'Bold'));
    await fontError.waitFor();
    assert.match(await fontError.textContent(), /保存失败/);
    await waitForSelectedFont(firstFontName);
    await page.evaluate(() => { window.failMusicSettings = false; });

    await chooseFontFile(testFont(replacementName, 'Bold'), true);
    await waitForSelectedFont(replacementName);
    assert.equal(await fontField.locator('option[value="custom"]').count(), 1);
    await assertImportedAppearance(sample);
    await selectFont('默认字体');
    assert.doesNotMatch((await appearance(sample)).font, /OVOMusicLyricCustom/);
    await selectFont(replacementName);
    await assertImportedAppearance(sample);
    await dialog.getByRole('button', { name: '关闭', exact: true }).tap();
    assert.ok(await style.evaluate(el => el === document.activeElement));
    await toggle.tap();
    await floating.waitFor();
    await assertImportedAppearance(line);
    await player.getByRole('button', { name: '歌词', exact: true }).tap();
    await assertImportedAppearance(player.locator('#music-lyrics button').first());
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    await loadSongs();
    await playSong('歌词测试');
    await floating.waitFor();
    await assertImportedAppearance(line);
    await style.tap();
    await waitForSelectedFont(replacementName);
    await assertImportedAppearance(sample);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Music lyric font import: narrow-screen picker, cancel, invalid file, failed save, replace, and persistence passed.');
}

try {
    await testLyricFontImport();
    await testFloatingDisc();
    await testFloatingLyrics();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const routes = [];
    const neteaseArtwork = { id: '423406145', name: '过火', artist: ['张信哲'], album: '爱程集', pic_id: '2946691201348447' };
    const unavailableArtwork = { id: '2687490510', name: '过火(DJ版）', artist: ['DJ阿智'], pic_id: '109951170640626709' };
    const lyricTracks = [
        { id: 385781, name: '突然好想你', artists: [{ name: '五月天' }], album: { picUrl: origin + '/missing-cover.svg' }, duration: 240000, lyrics: { txt: '最怕空气突然安静\n突然好想你你会在哪里\n过得快乐或委屈' } },
        { id: 385782, name: '突然好想你 (Live)', artists: [{ name: '现场版歌手' }], duration: 240000, lyrics: { txt: '突然好想你\n你会在哪里' } },
    ];
    let releaseKugou;
    const kugouGate = new Promise(resolve => { releaseKugou = resolve; });
    let kugouAttempts = 0;
    await page.route('https://**/*', async route => {
        const url = new URL(route.request().url()); routes.push(url.href);
        const source = url.searchParams.get('server');
        const query = url.searchParams.get('id');
        if (url.hostname === '163.hyc.moe' && url.searchParams.get('type') === 'search') {
            const song = (id, name, album) => ({
                name, album, artist: 'Justin Bieber/Ludacris', pic: origin + '/cover.svg',
                url: `http://163.hyc.moe?server=netease&type=url&id=${id}`
            });
            const rows = url.searchParams.get('page') === '2'
                ? [song(1519149, 'Baby (Acoustic)', 'My Worlds Acoustic')]
                : [song(1519343, 'Baby', 'My World 2.0'), song(18638057, 'Baby', 'Baby'),
                    ...Array.from({ length: 28 }, (_, i) => song(20000 + i, `Baby 翻唱 ${i + 1}`, '翻唱'))];
            await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: rows }); return;
        }
        if (url.hostname === 'music-api.jerrynis.com') {
            if (url.pathname.endsWith('/search') && url.searchParams.get('keywords') === 'baby') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, result: { songs: [{ id: 94, name: '94' }] } } }); return;
            }
            if (url.pathname.endsWith('/song/lyric') && query === '385781') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {
                    lrc: { lyric: '[00:00.00]Original (Live)\n[00:01.00]Second original\n[00:01.20]Third original' },
                    tlyric: { lyric: '[00:01.07]第二句译词\n[00:01.20]第三句译词' },
                    yrc: { lyric: '[0,820](0,820,0)Original (Live)\n[820,380](820,150,0)Second (970,230,0)original\n[1200,500](1200,500,0)Third original' },
                } }); return;
            }
            if (url.pathname.endsWith('/search') && url.searchParams.get('type') === '1006') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, result: { songCount: 2, songs: lyricTracks } } }); return;
            }
            if (url.pathname.endsWith('/song/detail')) {
                const ids = url.searchParams.get('ids').split(',');
                const songs = [{ id: 998, name: '上次播放' }, ...lyricTracks, duet].filter(x => ids.includes(String(x.id))).map(x => ({ ...x, album: undefined, al: { picUrl: origin + '/cover.svg' } }));
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, songs } }); return;
            }
            if (url.pathname.endsWith('/artist/detail')) {
                const artist = query === String(nicki.id) ? nicki : { ...justin, id: Number(query) };
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, data: { artist } } }); return;
            }
            if (url.pathname.endsWith('/artist/top/song')) {
                const songs = query === String(nicki.id) ? [duet] : [duet, ...otherSongs];
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, songs } }); return;
            }
            if (url.pathname.endsWith('/search') && url.searchParams.get('type') === '100') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { code: 200, result: { artists: [{ id: 9911, name: '不相干歌手' }] } } }); return;
            }
        }
        if (url.hostname === 'musicapi.qijieya.cn') {
            const empty = url.searchParams.get('id') === '空结果';
            await route.fulfill({ status: empty ? 200 : 521, headers: { 'access-control-allow-origin': '*' }, body: empty ? '[]' : '' }); return;
        }
        if (url.hostname === 'meting.imlam.com') {
            if (query === '过火') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [] }); return;
            }
            if (query === '跨曲库' && source === 'kugou') {
                if (++kugouAttempts === 1) {
                    await kugouGate;
                    await route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } });
                } else await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [{ id: 600, name: '酷狗合奏', artist: '测试歌手' }] });
                return;
            }
            await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [{ id: 456, name: 'QQ 测试歌曲', artist: '测试歌手' }] }); return;
        }
        if (url.hostname === 'music-api.gdstudio.xyz' && url.searchParams.get('name') === '过火') {
            await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [neteaseArtwork, unavailableArtwork] }); return;
        }
        if (url.hostname === 'music-api.gdstudio.xyz' && url.searchParams.get('types') === 'url' && ['385781', '385782'].includes(query)) {
            const audio = query === '385781' ? { url: origin + '/full-tone.wav', br: 320 } : { url: origin + '/tone.wav', kind: 'preview' };
            await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: audio }); return;
        }
        if (url.hostname === 'api.qijieya.cn') {
            const type = url.searchParams.get('type');
            if (type === 'pic') {
                await route.fulfill(query === neteaseArtwork.pic_id ? { status: 302, headers: { location: origin + '/cover.svg' } } : { status: 404 }); return;
            }
            if (type === 'url') { await route.fulfill({ status: 302, headers: { location: origin + (query === '88261' ? '/full-tone.wav' : '/tone.wav'), 'access-control-allow-origin': '*' } }); return; }
            if (type === 'lrc') {
                await route.fulfill({ headers: { 'content-type': 'text/plain', 'access-control-allow-origin': '*' },
                    body: '[00:00.00]First line (第一句译词)\n[00:03.00]A longer original lyric that wraps on a narrow screen (第二句译词（合唱）)\n[00:05.00]Third line (Live)' });
                return;
            }
            if (type === 'search' && query === '过火') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [] }); return;
            }
            if (type === 'search' && query === 'baby') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [] }); return;
            }
            if (type === 'search' && query === '海边散步 测试歌手') {
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [
                    { id: 126, name: '海边散步', artist: '同名歌手' }, { id: 127, name: '海边散步', artist: '测试歌手' },
                ] }); return;
            }
            if (type === 'search' && query === '跨曲库') {
                const rows = source === 'tencent' ? [{ id: 700, name: 'QQ 合奏' }]
                    : url.searchParams.get('page') === '2' ? [{ id: 730, name: '网易云第 2 页' }]
                    : Array.from({ length: 30 }, (_, i) => ({ id: 700 + i, name: `网易云合奏 ${i + 1}` }));
                await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: rows }); return;
            }
            const body = [123, 124, 125].map((id, i) => ({ name: ['测试歌曲', 'Another Song', 'Third Song'][i], artist: '测试歌手', url: `https://api.qijieya.cn/meting/?type=url&id=${id}`, pic: origin + '/cover.svg' }));
            await route.fulfill({ headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }); return;
        }
        await route.abort();
    });
    await page.goto(origin + '?paused');
    await page.waitForFunction(() => window.ready);
    assert.equal(await page.evaluate(() => switchScreen('music-screen')), false);
    assert.equal(await page.evaluate(() => freeHomeOpenApp('music-screen')), false);
    assert.equal(await page.evaluate(() => notices.at(-1)), '音乐功能暂时关闭，完善后会重新开放。');
    await page.evaluate(() => {
        const item = { settings: {
            name: '音乐快捷入口',
            html: '<button id="open">打开音乐</button>',
            css: '',
            js: 'const button = document.getElementById("open");\n'
                + 'button.onclick = async () => { button.textContent = await ovo.openApp("music-screen") ? "已打开" : "暂时关闭"; };',
        } };
        document.getElementById('home-screen').append(customWidgetFrame(item));
    });
    const widget = page.frameLocator('.free-home-custom-frame');
    await widget.getByRole('button', { name: '打开音乐' }).press('Enter');
    await widget.getByRole('button', { name: '暂时关闭' }).waitFor();
    assert.equal(await page.locator('#home-screen.active').count(), 1);
    assert.equal(await page.locator('#music-screen.active, #music-floating-player').count(), 0);
    assert.equal(await page.evaluate(() => db.musicLibrary.current), 'netease:998');
    assert.equal(await page.evaluate(() => MusicPlayer.audio === undefined), true);
    assert.equal(routes.length, 0, 'paused app makes no music requests');

    await page.evaluate(() => sessionStorage.setItem('musicSettings', JSON.stringify({ provider: 'qijie', source: 'netease' })));
    await page.goto(origin);
    await page.waitForFunction(() => window.ready && !document.querySelector('#music-screen [role="status"].music-loading'));
    assert.equal(await page.locator('#music-mini').isHidden(), true);
    assert.equal(await page.evaluate(() => db.musicLibrary.recent[0]), 'netease:998');
    await page.locator('.sp-album').first().waitFor();
    await page.waitForFunction(() => MusicLibrary.find('netease:998')?.cover.endsWith('/cover.svg') && saved.some(keys => keys.includes('musicLibrary')));
    assert.equal(await page.locator('#music-screen').getAttribute('data-theme'), 'light');
    assert.equal(await page.locator('#music-screen').evaluate(el => getComputedStyle(el).color), 'rgb(23, 23, 23)');
    await page.locator('[data-music-action="theme"]').click();
    await page.waitForFunction(() => db.musicSettings.theme === 'dark');
    assert.equal(await page.locator('#music-screen').evaluate(el => getComputedStyle(el).color), 'rgb(230, 237, 241)');
    await page.locator('[data-music-action="theme"]').click();
    await page.locator('[data-music-page="search"]').click();
    const source = page.locator('#music-source');
    const sourcePicker = page.getByRole('dialog', { name: '搜索曲库', exact: true });
    const sourceDone = sourcePicker.getByRole('button', { name: '完成' });
    const sourceCheck = id => sourcePicker.locator(`input[value="${id}"]`);
    const sourceIds = async () => {
        await source.tap();
        const ids = await sourcePicker.getByRole('checkbox').evaluateAll(options => options.map(option => option.value));
        await page.keyboard.press('Escape');
        await sourcePicker.waitFor({ state: 'hidden' });
        return ids;
    };
    const chooseSources = async ids => {
        await source.tap();
        const choices = await sourcePicker.getByRole('checkbox').all();
        for (const choice of choices) await choice.setChecked(ids.includes(await choice.getAttribute('value')));
        await sourceDone.tap();
        await sourcePicker.waitFor({ state: 'hidden' });
    };
    assert.deepEqual(await sourceIds(), ['netease']);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    const trigger = page.locator('#music-provider');
    const parentSheet = page.locator('#music-sheet');
    const picker = page.getByRole('dialog', { name: '音乐服务', exact: true });
    const done = picker.getByRole('button', { name: '完成' });
    const check = id => picker.locator(`input[value="${id}"]`);
    await trigger.tap();
    assert.equal(await parentSheet.evaluate(el => el.inert), true);
    assert.equal(await page.locator('#music-content').evaluate(el => el.inert), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await done.evaluate(el => el === document.activeElement), true);
    assert.equal(await check('qijie').isChecked(), true);
    await check('qijie').press('Space');
    assert.equal(await done.isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.equal(await picker.count(), 0);
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    assert.equal(await parentSheet.evaluate(el => el.inert), false);
    assert.equal(await page.locator('#music-content').evaluate(el => el.inert), true);
    await trigger.tap();
    await check('qijie').press('Space');
    await page.getByRole('button', { name: '取消选择音乐服务' }).tap({ position: { x: 8, y: 8 } });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), ['qijie']);
    await trigger.tap();
    await check('qijie-old').tap();
    await check('openmusic').tap();
    assert.equal(await picker.getByText('第 1 项 · 播放首选').count(), 1);
    await done.scrollIntoViewIfNeeded();
    assert.equal(await picker.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0), true);
    await page.evaluate(() => { window.failMusicSettings = true; });
    await done.tap();
    await picker.getByRole('alert').waitFor();
    assert.equal(await check('openmusic').isChecked(), true);
    assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), ['qijie']);
    await page.evaluate(() => { window.failMusicSettings = false; });
    await done.tap();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    await parentSheet.getByRole('button', { name: '关闭' }).tap();
    assert.equal(await page.getByRole('button', { name: '音乐服务设置' }).evaluate(el => document.activeElement === el), true);
    assert.deepEqual(await sourceIds(), ['netease', 'tencent', 'kugou', 'qishui']);
    await page.reload();
    await page.waitForFunction(() => window.ready && !document.querySelector('#music-screen [role="status"].music-loading'));
    await page.locator('[data-music-page="search"]').click();
    assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), ['qijie', 'qijie-old', 'openmusic']);
    assert.deepEqual(await sourceIds(), ['netease', 'tencent', 'kugou', 'qishui']);
    await chooseSources(['tencent']);
    await page.locator('#music-query').fill('搜索QQ'); await page.locator('#music-search-form').press('Enter');
    await page.getByText('测试歌曲', { exact: true }).waitFor();
    assert.deepEqual(routes.map(u => new URL(u)).filter(u => u.searchParams.get('id') === '搜索QQ').map(u => u.hostname), ['api.qijieya.cn']);
    await chooseSources(['qishui']);
    await page.locator('#music-query').fill('搜索汽水'); await page.locator('#music-search-form').press('Enter');
    await page.getByText('QQ 测试歌曲', { exact: true }).waitFor();
    assert.deepEqual(routes.map(u => new URL(u)).filter(u => u.searchParams.get('id') === '搜索汽水').map(u => u.hostname), ['meting.imlam.com']);
    await page.setViewportSize({ width: 320, height: 360 });
    await source.tap();
    assert.equal(await page.locator('#music-content').evaluate(el => el.inert), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await sourceDone.evaluate(el => el === document.activeElement), true);
    assert.ok(await sourcePicker.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0));
    await sourceCheck('qishui').press('Space');
    assert.equal(await sourceDone.isDisabled(), true);
    await page.locator('#music-modal > .sp-scrim').tap({ position: { x: 6, y: 6 } });
    assert.equal(await source.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(await page.evaluate(() => db.musicSettings.sources), ['qishui']);
    await source.tap();
    await sourceCheck('qishui').tap();
    await sourceCheck('netease').tap();
    await sourceCheck('tencent').tap();
    await sourceCheck('kugou').tap();
    await page.evaluate(() => { window.failMusicSettings = true; });
    await sourceDone.tap();
    await sourcePicker.getByRole('alert').waitFor();
    assert.equal(await sourceCheck('kugou').isChecked(), true);
    assert.deepEqual(await page.evaluate(() => db.musicSettings.sources), ['qishui']);
    await page.evaluate(() => { window.failMusicSettings = false; });
    await sourceDone.tap();
    await sourcePicker.waitFor({ state: 'hidden' });
    assert.equal(await source.evaluate(el => el === document.activeElement), true);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    await page.waitForFunction(() => window.ready && !document.querySelector('#music-screen [role="status"].music-loading'));
    await page.locator('[data-music-page="search"]').click();
    assert.deepEqual(await page.evaluate(() => db.musicSettings.sources), ['netease', 'tencent', 'kugou']);
    assert.match(await source.innerText(), /已选 3 个曲库/);
    const queryInput = page.locator('#music-query');
    const netease = page.getByRole('region', { name: '网易云', exact: true });
    const tencent = page.getByRole('region', { name: 'QQ 音乐', exact: true });
    const kugou = page.getByRole('region', { name: '酷狗', exact: true });
    try {
        await queryInput.fill('跨曲库'); await queryInput.press('Enter');
        await netease.getByText('网易云合奏 1', { exact: true }).waitFor();
        await tencent.getByText('QQ 合奏', { exact: true }).waitFor();
        await kugou.getByRole('status').waitFor();
    } finally { releaseKugou(); }
    await kugou.getByRole('alert').waitFor();
    const requestsBeforeRetry = routes.length;
    await kugou.getByRole('button', { name: '重试' }).tap();
    await kugou.getByText('酷狗合奏', { exact: true }).waitFor();
    assert.deepEqual(routes.slice(requestsBeforeRetry).map(u => new URL(u)).filter(u => u.searchParams.get('type') === 'search').map(u => u.searchParams.get('server')), ['kugou']);
    await queryInput.fill('尚未提交的关键词');
    await netease.getByRole('button', { name: '加载更多' }).tap();
    await netease.getByText('网易云第 2 页', { exact: true }).waitFor();
    assert.equal(await netease.locator('.sp-track').count(), 31);
    assert.equal(await tencent.locator('.sp-track').count(), 1);
    assert.equal(await kugou.locator('.sp-track').count(), 1);
    assert.deepEqual(routes.map(u => new URL(u)).filter(u => u.searchParams.get('id') === '跨曲库' && u.searchParams.get('page') === '2').map(u => u.searchParams.get('server')), ['netease', 'netease']);
    await chooseSources(['netease']);
    await page.locator('#music-query').fill('空结果'); await page.locator('#music-search-form').press('Enter');
    await page.getByText('测试歌曲', { exact: true }).waitFor();
    assert.deepEqual(routes.map(u => new URL(u)).filter(u => u.searchParams.get('id') === '空结果').map(u => u.hostname), ['musicapi.qijieya.cn', 'api.qijieya.cn']);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    await trigger.tap();
    await check('gd').tap();
    await done.tap();
    await picker.waitFor({ state: 'detached' });
    await parentSheet.getByRole('button', { name: '关闭' }).tap();
    await queryInput.fill('过火'); await queryInput.press('Enter');
    const artworkSelector = `#music-search-results .sp-track:has([data-music-key="netease:${neteaseArtwork.id}"]) img`;
    const unavailableSelector = `#music-search-results .sp-track:has([data-music-key="netease:${unavailableArtwork.id}"]) img`;
    await page.waitForFunction(({ selector, artworkId }) => {
        const image = document.querySelector(selector);
        return image?.naturalWidth > 0 && new URL(image.src).searchParams.get('id') === artworkId;
    }, { selector: artworkSelector, artworkId: neteaseArtwork.pic_id });
    await page.waitForFunction(selector => {
        const image = document.querySelector(selector);
        return image?.naturalWidth > 0 && image.src.startsWith('data:image/svg+xml,');
    }, unavailableSelector);
    assert.ok(routes.some(url => new URL(url).searchParams.get('id') === unavailableArtwork.pic_id));
    await netease.getByRole('button', { name: /^过火 张信哲/ }).tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    await page.locator('#music-player [data-music-action="close-player"]').tap();
    await page.waitForFunction(artworkId => {
        const image = document.querySelector('#music-mini .sp-mini-song img');
        return image?.naturalWidth > 0 && new URL(image.src).searchParams.get('id') === artworkId;
    }, neteaseArtwork.pic_id);
    await page.setViewportSize({ width: 320, height: 640 });
    const modes = page.getByRole('group', { name: '搜索方式' });
    await modes.getByRole('button', { name: '歌词', exact: true }).tap();
    assert.equal(await modes.getByRole('button', { name: '歌词', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('searchbox', { name: '搜索歌词' }).fill('突然好想你 你会在哪里');
    await queryInput.press('Enter');
    await netease.getByText('突然好想你你会在哪里', { exact: true }).waitFor();
    await netease.getByText('突然好想你 / 你会在哪里', { exact: true }).waitFor();
    assert.equal(await page.locator('#music-search-results section').count(), 1);
    await page.waitForFunction(() => [385781, 385782].every(id => {
        const img = document.querySelector(`#music-search-results img[data-music-cover="netease:${id}"]`);
        return img?.naturalWidth > 0 && img.src.endsWith('/cover.svg');
    }));
    await netease.getByRole('button', { name: /^突然好想你 五月天/ }).tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.state.route === 'gd' && MusicPlayer.audio.duration === 240);
    assert.equal(await page.evaluate(() => MusicPlayer.state.trial), false);
    const lyricsToggle = page.locator('#music-player [data-music-action="lyrics"]');
    const lyricRows = page.locator('#music-lyrics [data-lyric-index]');
    await lyricsToggle.tap();
    await lyricRows.nth(2).locator('small').waitFor();
    assert.deepEqual(await lyricRows.locator('small').allTextContents(), ['第二句译词', '第三句译词']);
    assert.equal(await lyricRows.first().textContent(), 'Original (Live)');
    assert.equal(await lyricRows.nth(1).locator('small').textContent(), '第二句译词');
    const lyricStyle = page.getByRole('button', { name: '歌词样式', exact: true });
    const lyricStyleDialog = page.getByRole('dialog', { name: '歌词样式' });
    const floatingToggle = page.getByRole('button', { name: '悬浮歌词', exact: true });
    const floatingLyrics = page.getByRole('complementary', { name: '悬浮歌词' });
    const floatingOriginal = floatingLyrics.locator('.music-lyric-current');
    const floatingSecond = floatingLyrics.locator('.music-lyric-next');
    const secondLinePreview = lyricStyleDialog.locator('.music-lyric-next');
    const seekLyrics = time => page.evaluate(value => MusicPlayer.seek(value), time);
    await page.locator('#music-player').getByRole('button', { name: '暂停', exact: true }).tap();
    await floatingToggle.tap();
    await lyricStyle.tap();
    const twoLines = lyricStyleDialog.getByRole('switch', { name: '双行歌词' });
    const nextLineMode = lyricStyleDialog.getByRole('radio', { name: '下一句歌词' });
    const translationMode = lyricStyleDialog.getByRole('radio', { name: '当前句翻译' });
    await twoLines.check();
    assert.ok(await nextLineMode.isChecked());
    await nextLineMode.press('ArrowDown');
    assert.ok(await translationMode.isChecked());
    assert.equal(await secondLinePreview.textContent(), '当前句翻译');
    await twoLines.uncheck();
    assert.ok(await translationMode.isHidden());
    assert.ok(await secondLinePreview.isHidden());
    await twoLines.check();
    assert.ok(await translationMode.isChecked());
    await page.keyboard.press('Escape');
    await lyricStyleDialog.waitFor({ state: 'hidden' });
    assert.ok(await lyricStyle.evaluate(button => document.activeElement === button));
    await seekLyrics(0.4);
    await floatingOriginal.filter({ hasText: 'Original (Live)' }).waitFor();
    assert.ok(await floatingSecond.isHidden());
    await seekLyrics(1.02);
    await floatingSecond.getByText('第二句译词', { exact: true }).waitFor();
    await seekLyrics(1.22);
    await floatingSecond.getByText('第三句译词', { exact: true }).waitFor();
    await lyricStyle.tap();
    await lyricStyleDialog.getByRole('switch', { name: '跟唱变色' }).check();
    await lyricStyleDialog.getByRole('button', { name: '关闭', exact: true }).tap();
    await seekLyrics(0.86);
    await floatingSecond.getByText('第二句译词', { exact: true }).waitFor();
    assert.equal(await floatingOriginal.textContent(), 'Second original');
    assert.equal(await floatingOriginal.locator('.music-lyric-word').count(), 2);
    await lyricsToggle.tap();
    await page.locator('#music-player [data-music-action="close-player"]').tap();
    await netease.getByRole('button', { name: /^突然好想你 \(Live\)/ }).tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.state.trial && MusicPlayer.audio.duration === 60);
    await page.getByText('当前返回试听音源', { exact: false }).waitFor();
    await page.locator('#music-player [data-music-action="close-player"]').tap();
    await modes.getByRole('button', { name: '歌曲', exact: true }).tap();
    assert.equal(await source.isVisible(), true);
    assert.equal(await queryInput.inputValue(), '突然好想你 你会在哪里');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#music-query').fill('测试'); await page.locator('#music-search-form').press('Enter');
    await netease.getByText('测试歌曲', { exact: true }).waitFor();
    assert.deepEqual(routes.map(u => new URL(u)).filter(u => u.searchParams.get('id') === '测试').map(u => u.hostname), ['musicapi.qijieya.cn', 'api.qijieya.cn']);
    await page.locator('#music-search-results .sp-track-name').first().click();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    assert.equal(await page.evaluate(() => MusicPlayer.state.route), 'qijie-old', 'verified NetEase playback route takes priority');
    assert.ok(routes.some(u => u.includes('type=search')));
    await page.setViewportSize({ width: 320, height: 640 });
    await lyricsToggle.tap();
    const translatedRow = lyricRows.nth(1);
    await translatedRow.locator('small').waitFor();
    const layout = await translatedRow.evaluate(row => {
        const original = document.createRange();
        original.selectNode(row.firstChild);
        const translation = row.querySelector('small');
        return {
            original: original.toString(),
            wraps: original.getClientRects().length > 1,
            separateLine: translation.getBoundingClientRect().top >= original.getBoundingClientRect().bottom,
            translation: translation.textContent,
        };
    });
    assert.deepEqual(layout, {
        original: 'A longer original lyric that wraps on a narrow screen',
        wraps: true,
        separateLine: true,
        translation: '第二句译词（合唱）',
    });
    assert.equal(await lyricRows.nth(2).textContent(), 'Third line (Live)');
    await seekLyrics(3);
    await floatingSecond.getByText('第二句译词（合唱）', { exact: true }).waitFor();
    await seekLyrics(5);
    await floatingOriginal.filter({ hasText: 'Third line (Live)' }).waitFor();
    assert.ok(await floatingSecond.isHidden());
    await floatingToggle.tap();
    const songMenu = page.locator('#music-player [data-music-action="song-menu"]');
    await songMenu.tap();
    const lyricsMenu = page.getByRole('dialog', { name: '测试歌曲' });
    await lyricsMenu.getByRole('button', { name: '隐藏翻译' }).tap();
    assert.equal(await lyricRows.locator('small').count(), 0);
    assert.equal(await translatedRow.textContent(), layout.original);
    await lyricsMenu.getByRole('button', { name: '显示翻译' }).tap();
    assert.equal(await translatedRow.locator('small').textContent(), layout.translation);
    await page.keyboard.press('Escape');
    await lyricsMenu.waitFor({ state: 'hidden' });
    assert.equal(await songMenu.evaluate(button => document.activeElement === button), true);
    await translatedRow.tap();
    assert.ok(await page.evaluate(() => MusicPlayer.audio.currentTime >= 2.9));
    await lyricsToggle.tap();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#music-player [data-music-action="like-current"]').click();
    await page.waitForFunction(() => db.musicLibrary.liked.length === 1);
    await page.locator('#music-player [data-music-action="together"]').click();
    await page.locator('[data-invite="c1"]').click();
    const togetherSheet = page.locator('#music-sheet');
    const togetherInput = page.locator('#music-together-question');
    await page.setViewportSize({ width: 320, height: 640 });
    assert.ok(await togetherSheet.evaluate(sheet => {
        const form = sheet.querySelector('form');
        const input = form.querySelector('input').getBoundingClientRect();
        const button = form.querySelector('button').getBoundingClientRect();
        const track = sheet.querySelector('.music-together-track').getBoundingClientRect();
        const options = sheet.querySelector('.music-together-actions').getBoundingClientRect();
        return track.bottom <= input.top && input.right <= button.left &&
            input.width >= 175 && input.top === button.top && button.height >= 44 &&
            options.top >= button.bottom && sheet.scrollWidth <= sheet.clientWidth;
    }), 'The track, composer, and secondary actions stay on separate rows at 320px');
    assert.equal(await togetherSheet.locator('.music-together-signal').textContent(), '♥');
    assert.ok(await page.locator('#music-player').evaluate(player => player.inert));
    await togetherInput.fill('保留这段草稿');
    await page.keyboard.press('Escape');
    await togetherSheet.waitFor({ state: 'hidden' });
    assert.ok(await page.locator('#music-player [data-music-action="together"]').evaluate(button => button === document.activeElement));
    await page.locator('#music-player [data-music-action="together"]').tap();
    assert.equal(await togetherInput.inputValue(), '保留这段草稿');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#music-together-question').fill('你觉得这首歌怎么样？');
    await page.locator('#music-together-form').press('Enter');
    await page.waitForFunction(() => MusicApp.ui.together.messages.length === 2);
    assert.equal(await page.evaluate(() => lastRole), 'c1');
    assert.ok(!await page.evaluate(() => JSON.stringify(aiRequests).includes('model-secret')));
    const musicPrompt = await page.evaluate(() => ({
        text: aiRequests.at(-1).messages[0].content, song: MusicPlayer.current().name,
        artist: MusicPlayer.current().artist, lyric: MusicPlayer.state.lyricText
    }));
    assert.ok(musicPrompt.text.startsWith('测试角色和测试身份正在一起听音乐。以测试角色的身份回复。'));
    assert.ok(musicPrompt.text.includes(`当前歌曲：${musicPrompt.song}，歌手：${musicPrompt.artist}，正在播放。`));
    if (musicPrompt.lyric) assert.ok(musicPrompt.text.includes('提供的歌词片段：' + musicPrompt.lyric.slice(0, 2000)));
    assert.ok(musicPrompt.text.includes('Another Song（测试歌手）') && musicPrompt.text.includes('Third Song（测试歌手）'));
    assert.ok(musicPrompt.text.includes('3-8 条短消息'));

    const trackInTogether = togetherSheet.locator('.music-together-track');
    const togetherLog = togetherSheet.getByRole('log');
    const sendTogether = togetherSheet.getByRole('button', { name: '发送', exact: true });
    const commandLine = (action, song = undefined, artist = undefined) => `<music-control>${JSON.stringify({ action, song, artist })}</music-control>`;
    async function musicReply(question, reply) {
        await page.evaluate(text => { window.musicReplyFixture = () => text; }, reply);
        await togetherInput.fill(question);
        await sendTogether.tap();
        await sendTogether.waitFor();
        assert.ok(!(await togetherLog.textContent()).includes('<music-control'));
    }
    const currentMusic = () => page.evaluate(() => [MusicPlayer.current()?.name, MusicPlayer.state.status, MusicPlayer.audio.paused]);
    await page.setViewportSize({ width: 320, height: 640 });
    const setChatOptions = options => page.evaluate(options => Object.assign(db.characters[0], options), options);
    await setChatOptions({ bilingualModeEnabled: true, bilingualLanguage: '日语', replyCountEnabled: true, replyCountMin: 2, replyCountMax: 4 });
    const firstLine = '[测试角色的消息：いい曲だね。\nもう一度聴こう。「好听啊。\n再听一遍吧。」]';
    const bilingualReply = `${firstLine}\n[测试角色的回复：落ち着くね。（听着让人放松。）]\n[测试角色的消息：这首歌很舒服。]`;
    const beforeMessages = await togetherLog.locator('.sp-conversation').count();
    await musicReply('用日语聊两句', bilingualReply);
    assert.equal(await togetherLog.locator('.sp-conversation').count(), beforeMessages + 4);
    const translatedBubble = togetherLog.getByRole('button', { name: /いい曲だね/ });
    const translation = togetherLog.getByText('好听啊。 再听一遍吧。', { exact: true });
    assert.equal(await translatedBubble.textContent(), 'いい曲だね。\nもう一度聴こう。');
    assert.ok(await translation.isHidden());
    await translatedBubble.tap();
    assert.equal(await translatedBubble.getAttribute('aria-expanded'), 'true');
    assert.ok(await translation.isVisible());
    await translatedBubble.press('Space');
    assert.ok(await translation.isHidden());
    await translatedBubble.tap();
    assert.ok(await togetherLog.getByText('这首歌很舒服。', { exact: true }).isVisible());
    assert.match(await page.evaluate(() => aiRequests.at(-1).messages[0].content), /2-4 条短消息[\s\S]*日语/);
    assert.equal(await page.evaluate(content => {
        const chat = db.characters[0];
        const bubble = renderMessageBubble({ id: 'bilingual-check', role: 'assistant', content, timestamp: Date.now() }, false, null, chat);
        return bubble.querySelector('.translation-text')?.textContent;
    }, firstLine), '好听啊。\n再听一遍吧。');

    await setChatOptions({ autoExpandTranslation: true });
    await musicReply('继续听', '[测试角色的消息：まだ聴きたい。「还想再听。」]\n[测试角色的消息：いいね。「好啊。」]');
    assert.ok(await togetherLog.getByText('还想再听。', { exact: true }).isVisible());
    assert.ok(await translation.isVisible(), 'An open translation stays open across replies');
    assert.deepEqual(await page.evaluate(text => aiRequests.at(-1).messages.filter(message => message.content === text), bilingualReply),
        [{ role: 'assistant', content: bilingualReply }]);
    for (const style of ['inner', 'inner-no-line']) {
        await setChatOptions({ bilingualBubbleStyle: style });
        await musicReply('聊聊这句', '[测试角色的消息：いい曲だね。「真好听。」]');
        const inline = togetherLog.locator('.music-together-translation-inner').last();
        assert.equal(await inline.textContent(), '真好听。');
        assert.equal(await inline.evaluate(element => getComputedStyle(element).borderTopStyle), style === 'inner' ? 'solid' : 'none');
    }
    await setChatOptions({ bilingualModeEnabled: false, replyCountEnabled: false });
    await musicReply('还是说中文吧', '这次保留原文。\n包含一处 [现场版]。');
    assert.equal(await togetherLog.locator('.sp-conversation').last().textContent(), '这次保留原文。\n包含一处 [现场版]。');
    assert.equal(await togetherLog.locator('.music-together-translation-inner').count(), 0);

    await musicReply('先暂停一下', '好，休息一下。\n' + commandLine('pause'));
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'paused', true]);
    await trackInTogether.getByText('测试歌手 · 已暂停').waitFor();
    await togetherLog.getByText('测试角色暂停了播放。', { exact: true }).waitFor();
    await musicReply('接着听', commandLine('resume'));
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'playing', false]);
    await trackInTogether.getByText('测试歌手 · 正在播放').waitFor();
    await togetherLog.getByText('测试角色继续播放了《测试歌曲》。', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => aiRequests.at(-1).messages.some(message => message.role === 'system' && message.content === '测试角色暂停了播放。')));

    await musicReply('下一首', commandLine('next'));
    assert.deepEqual(await currentMusic(), ['Another Song', 'playing', false]);
    await musicReply('上一首', commandLine('previous'));
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'playing', false]);
    await musicReply('换成 Third Song', commandLine('change', 'Third Song', '测试歌手'));
    assert.deepEqual(await currentMusic(), ['Third Song', 'playing', false], 'A named song can skip the next song');
    await trackInTogether.getByText('Third Song', { exact: true }).waitFor();
    await togetherLog.getByText('测试角色换到了《Third Song》。', { exact: true }).waitFor();
    await musicReply('随便换首别的歌', commandLine('change'));
    assert.ok(['测试歌曲', 'Another Song'].includes((await currentMusic())[0]));

    const beforeNamedChange = routes.length;
    await musicReply('换成测试歌手的海边散步', commandLine('change', '海边散步', '测试歌手'));
    assert.deepEqual(await currentMusic(), ['海边散步', 'playing', false]);
    assert.equal(await page.evaluate(() => MusicPlayer.current()?.key), 'netease:127');
    assert.ok(routes.slice(beforeNamedChange).some(url => new URL(url).searchParams.get('id') === '海边散步 测试歌手'));
    await musicReply('换成查不到的歌', commandLine('change', '查不到的歌', '测试歌手'));
    await togetherLog.getByText('曲库里暂未找到这位歌手的同名歌曲', { exact: false }).waitFor();
    assert.deepEqual(await currentMusic(), ['海边散步', 'playing', false]);
    await musicReply('继续聊', `保持现在的歌。\n<think>\n${commandLine('pause')}\n</think>\n\`\`\`\n${commandLine('pause')}\n\`\`\``);
    await musicReply('继续聊', `保持现在的歌。\n${commandLine('pause')}\n${commandLine('next')}`);
    assert.deepEqual(await currentMusic(), ['海边散步', 'playing', false]);
    await musicReply('回到测试歌曲', commandLine('change', '测试歌曲'));
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'playing', false]);
    await togetherLog.hover();
    const logScroll = await togetherLog.evaluate(log => ({ top: log.scrollTop, max: log.scrollHeight - log.clientHeight }));
    assert.ok(logScroll.top > 0 && logScroll.max > 0, 'The role conversation scrolls on narrow screens');
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(top => document.querySelector('.music-conversations').scrollTop < top, logScroll.top);

    async function pauseReplyPending() {
        await page.evaluate(() => {
            window.releaseMusicReply = null;
            window.musicReplyFixture = () => new Promise(resolve => { window.releaseMusicReply = resolve; });
        });
        await togetherInput.fill('暂停一下');
        await sendTogether.tap();
        await page.waitForFunction(() => typeof window.releaseMusicReply === 'function');
    }
    await pauseReplyPending();
    await page.keyboard.press('Escape');
    await togetherSheet.waitFor({ state: 'hidden' });
    const playerAction = action => page.locator(`#music-player [data-music-action="${action}"]`);
    await playerAction('next').tap();
    await page.waitForFunction(() => MusicPlayer.current()?.name === 'Another Song' && MusicPlayer.state.status === 'playing');
    await playerAction('previous').tap();
    await page.waitForFunction(() => MusicPlayer.current()?.name === '测试歌曲' && MusicPlayer.state.status === 'playing');
    await playerAction('together').tap();
    await page.evaluate(reply => window.releaseMusicReply(reply), '好，稍等。\n' + commandLine('pause'));
    await sendTogether.waitFor();
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'playing', false], 'A delayed role reply cannot pause a manually reselected song');
    assert.equal(await togetherLog.getByText('测试角色暂停了播放。', { exact: true }).count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await togetherSheet.locator('[data-music-action="share-chat"]').click();
    await page.waitForFunction(() => db.characters[0].history.some(message => message.type === 'music_track_share'));
    const sharedMessage = await page.evaluate(() => db.characters[0].history.find(message => message.type === 'music_track_share'));
    await pauseReplyPending();
    await page.evaluate(() => { window.endedMusicSession = MusicApp.ui.together; });
    await page.locator('[data-music-action="end-together"]').click();
    await page.evaluate(reply => window.releaseMusicReply(reply), commandLine('pause'));
    await page.waitForFunction(() => !window.endedMusicSession.busy);
    assert.deepEqual(await currentMusic(), ['测试歌曲', 'playing', false]);
    await page.evaluate(() => { delete window.musicReplyFixture; });

    const playbackRequest = url => url.searchParams.get('id') === '124' &&
        (url.searchParams.get('type') === 'url' || url.searchParams.get('types') === 'url');
    const failedPlaybackHosts = [];
    const failPlayback = async route => {
        const { hostname } = new URL(route.request().url());
        failedPlaybackHosts.push(hostname);
        if (hostname === 'api.qijieya.cn') await route.fulfill({ contentType: 'text/html', body: '<!doctype html>Missing audio' });
        else await route.abort();
    };
    await page.route(playbackRequest, failPlayback);
    await playerAction('next').tap();
    await page.waitForFunction(() => MusicPlayer.current()?.key === 'netease:124' && MusicPlayer.state.error.includes('祈杰 Meting：'));
    const normalFailure = await page.evaluate(() => MusicPlayer.state.error);
    const normalPlaybackHosts = failedPlaybackHosts.slice();
    assert.ok(normalPlaybackHosts.length > 1, 'The player tries another service after the first one fails');
    await playerAction('together').tap();
    await page.locator('[data-invite="c1"]').tap();
    const retryTogether = trackInTogether.getByRole('button', { name: '重试播放' });
    assert.equal(await trackInTogether.getByRole('status').textContent(), normalFailure);
    const failedRevision = await page.evaluate(() => MusicPlayer.revision);
    await retryTogether.tap();
    await page.waitForFunction(revision => MusicPlayer.revision > revision && MusicPlayer.state.error.includes('祈杰 Meting：'), failedRevision);
    assert.deepEqual(failedPlaybackHosts.slice(normalPlaybackHosts.length), normalPlaybackHosts);
    assert.equal(await trackInTogether.getByRole('status').textContent(), normalFailure);
    await page.unroute(playbackRequest, failPlayback);
    await retryTogether.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.audio.currentTime > 0);
    assert.deepEqual(await currentMusic(), ['Another Song', 'playing', false]);
    await page.locator('#music-modal > .sp-scrim').tap({ position: { x: 8, y: 8 } });
    await togetherSheet.waitFor({ state: 'hidden' });
    assert.ok(await playerAction('together').evaluate(button => button === document.activeElement));
    await playerAction('together').tap();
    await page.locator('[data-music-action="end-together"]').tap();
    await playerAction('previous').tap();
    await page.waitForFunction(() => MusicPlayer.current()?.key === 'netease:123' && MusicPlayer.state.status === 'playing');

    await page.locator('#music-player [data-music-action="close-player"]').click();
    await page.locator('[data-music-page="library"]').click();
    await page.locator('[data-music-action="create"]').click();
    await page.locator('#music-playlist-name').fill('学习歌单');
    await page.locator('#music-playlist-description').fill('自己的音乐');
    await page.locator('#music-playlist-form button[type="submit"]').click();
    await page.waitForFunction(() => db.musicLibrary.playlists.some(p => p.name === '学习歌单'));
    await page.evaluate(async () => { await MusicLibrary.add(db.musicLibrary.playlists[0].id, ['netease:123']); MusicApp.render(); });
    assert.equal(await page.locator('#music-list-tracks .sp-track').count(), 1);
    await page.locator('[data-music-action="export-list"]').click();
    await page.locator('[data-music-action="export-confirm"]').click();
    await page.waitForFunction(() => exports.length === 1);
    assert.equal(await page.evaluate(() => exports[0].body.library.tracks.length), 1);
    assert.ok(!await page.evaluate(() => JSON.stringify(exports).includes('service-secret')));
    await page.evaluate(() => { MusicPlayer.pause(); MusicApp.ui.player=false; MusicApp.render(); });
    await page.locator('[data-music-page="library"]').click();
    await page.locator('[data-music-list="local"]').first().click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('[data-music-action="local-import"]').first().click();
    const chooser = await chooserPromise;
    await chooser.setFiles([{ name: 'Singer - Local Song.wav', mimeType: 'audio/wav', buffer: wav }, { name: 'Singer - Local Song.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00.00]Local lyrics\n[00:02.00]Next line') }]);
    await page.waitForFunction(() => db.musicLibrary.tracks.some(t=>t.platform==='local'));
    assert.equal(await page.evaluate(() => assetMap.size), 1);
    await page.locator('#music-list-tracks .sp-track-name').first().click();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.current().platform === 'local');
    await page.evaluate(() => { document.dispatchEvent(new CustomEvent('ttsStateChange',{detail:{isPlaying:true,isPaused:false}})); });
    assert.equal(await page.evaluate(() => MusicPlayer.state.status), 'paused');
    await page.evaluate(() => { MusicPlayer.pause(); document.dispatchEvent(new CustomEvent('ttsStateChange',{detail:{isPlaying:false}})); });
    assert.equal(await page.evaluate(() => MusicPlayer.state.status), 'paused');
    const packed = await page.evaluate(async () => MusicLibrary.exportData({audio:true}));
    assert.equal(packed.assets.length, 1); assert.ok(packed.assets[0].data.startsWith('data:audio/wav;'));
    const local = packed.library.tracks.find(t=>t.platform==='local'); assert.ok(local.lyric.includes('Local lyrics'));
    await page.evaluate(async p => { const plan=MusicLibrary.previewImport(p);await MusicLibrary.commitImport(plan); }, packed);
    assert.equal(await page.evaluate(() => db.musicLibrary.tracks.filter(t=>t.platform==='local').length), 1, 'reimport merges duplicate tracks');
    await page.locator('#music-player [data-music-action="close-player"]').click();
    await page.locator('[data-music-page="home"]').click();

    const floatingPlayer = page.locator('#music-floating-player');
    const floatingSong = floatingPlayer.getByRole('button', { name: '返回音乐' });
    const leaveMusic = page.locator('#music-screen [data-music-action="exit"]');
    await page.setViewportSize({ width: 1000, height: 740 });
    await leaveMusic.click();
    const dragWithMouse = async (x, y) => {
        const { x: left, y: top, height } = await floatingSong.boundingBox();
        await page.mouse.move(left + 16, top + height / 2);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 8 });
        await page.mouse.up();
    };
    assert.equal(await floatingPlayer.evaluate(el => getComputedStyle(el).right), '12px');
    await dragWithMouse(300, 250);
    let floatBox = await floatingPlayer.boundingBox();
    assert.ok(Math.abs(floatBox.x - 279) <= 1 && floatBox.y > 200 && floatBox.y < 250);
    assert.equal(await page.locator('#home-screen.active').count(), 1, 'mouse drag must not open music');
    await dragWithMouse(0, 0);
    floatBox = await floatingPlayer.boundingBox();
    assert.equal(floatBox.x, 0);
    assert.equal(floatBox.y, 0);
    await dragWithMouse(999, 739);
    floatBox = await floatingPlayer.boundingBox();
    assert.ok(Math.abs(floatBox.x + floatBox.width - 1000) <= 1);
    assert.ok(Math.abs(floatBox.y + floatBox.height - 740) <= 1);

    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => switchScreen('contacts-screen'));
    floatBox = await floatingPlayer.boundingBox();
    assert.ok(floatBox.x >= 0 && floatBox.x + floatBox.width <= 321);
    assert.ok(floatBox.y >= 0 && floatBox.y + floatBox.height <= 641);
    const floatingPlay = floatingPlayer.locator('[data-music-action="play"]');
    await floatingPlay.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    await floatingPlay.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'paused');

    await page.locator('#music-test-open-modal').tap();
    assert.equal(await floatingPlayer.isHidden(), true, 'the open modal blocks the floating controls');
    await page.locator('#music-test-close-modal').tap();
    assert.deepEqual(await floatingPlayer.boundingBox(), floatBox, 'closing the modal restores the floating position');

    const touch = await page.context().newCDPSession(page);
    const songBox = await floatingSong.boundingBox();
    const sendTouch = (type, x, y) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
    });
    const touchStart = { x: songBox.x + 16, y: songBox.y + 20 };
    await sendTouch('touchStart', touchStart.x, touchStart.y);
    for (let step = 1; step <= 10; step++) {
        await sendTouch('touchMove', touchStart.x + (56 - touchStart.x) * step / 10, touchStart.y + (240 - touchStart.y) * step / 10);
    }
    await page.waitForTimeout(120); // End a settled drag instead of simulating a fling.
    await sendTouch('touchEnd');
    await touch.detach();
    const touchPosition = await floatingPlayer.boundingBox();
    assert.ok(Math.abs(touchPosition.x - 35) <= 1 && Math.abs(touchPosition.y - 215) <= 1);
    assert.equal(await page.locator('#contacts-screen.active').count(), 1, 'touch drag must not open music');
    await floatingSong.tap();
    await page.locator('#music-screen.active').waitFor();
    assert.equal(await floatingPlayer.isHidden(), true);
    await leaveMusic.click();
    assert.deepEqual(await floatingPlayer.boundingBox(), touchPosition, 'leaving music again restores the dragged position');
    await floatingPlayer.getByRole('button', { name: '收起音乐控制' }).tap();
    await floatingPlayer.waitFor({ state: 'hidden' });
    await page.evaluate(() => switchScreen('music-screen'));

    if (process.env.OVO_MUSIC_SCREENSHOTS) {
        fs.mkdirSync(path.join(root,'docs'),{recursive:true});
        await page.locator('#music-screen').screenshot({path:path.join(root,'docs/music-day-preview.png')});
        await page.locator('[data-music-action="theme"]').click();
        await page.locator('#music-screen').screenshot({path:path.join(root,'docs/music-night-preview.png')});
    }
    await page.setViewportSize({width:320,height:640});
    await page.locator('#music-mini [data-music-action="player"]').click();
    const playerBox=await page.locator('#music-player').boundingBox();
    assert.ok(playerBox.width<=320);
    assert.ok(await page.locator('#music-screen').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await page.evaluate(()=>MusicPlayer.audio.paused),true,'restoring UI never auto-plays');

    const fullPlayer = page.locator('#music-player');
    const artistContent = page.locator('#music-artist-content');
    await fullPlayer.getByRole('button', { name: '收起播放器' }).tap();
    await page.locator('[data-music-page="search"]').tap();
    await page.getByRole('button', { name: '歌手', exact: true }).tap();
    await queryInput.fill('Justin Bieber'); await queryInput.press('Enter');
    const justinResult = netease.locator('[data-catalog-id="35531"]');
    await justinResult.waitFor();
    await netease.getByText('同名歌手', { exact: true }).waitFor();
    await netease.getByRole('button', { name: '加载更多' }).tap();
    await netease.getByText('Justin Bieber Tribute', { exact: true }).waitFor();
    assert.deepEqual(musicRequests.filter(request => request.type === '100').map(request => [request.s, request.offset]), [['Justin Bieber', '0'], ['Justin Bieber', '30']]);

    await justinResult.tap();
    await artistContent.getByRole('heading', { name: 'Justin Bieber' }).waitFor();
    await artistContent.getByRole('heading', { name: '热门歌曲' }).waitFor();
    assert.equal(await page.locator('#music-content').evaluate(el => el.scrollHeight > el.clientHeight), true);
    await page.getByRole('button', { name: '返回上一页' }).press('Escape');
    assert.equal(await queryInput.inputValue(), 'Justin Bieber');
    assert.equal(await justinResult.evaluate(el => document.activeElement === el), true);
    await justinResult.tap();
    await artistContent.getByRole('button', { name: /Beauty And A Beat/ }).tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.current().id === '18637990');
    const beforeJump = await page.evaluate(() => ({ source: MusicPlayer.audio.currentSrc, time: MusicPlayer.audio.currentTime }));

    const nickiCredit = fullPlayer.getByRole('button', { name: '查看歌手：Nicki Minaj' });
    await nickiCredit.tap();
    await artistContent.getByRole('heading', { name: 'Nicki Minaj' }).waitFor();
    await artistContent.getByRole('heading', { name: '热门歌曲' }).waitFor();
    await page.waitForFunction(time => MusicPlayer.audio.currentTime > time, beforeJump.time);
    assert.equal(await page.evaluate(() => MusicPlayer.audio.currentSrc), beforeJump.source);
    await page.getByRole('button', { name: '返回上一页' }).tap();
    await nickiCredit.waitFor();
    assert.equal(await nickiCredit.evaluate(el => document.activeElement === el), true);
    await fullPlayer.getByRole('button', { name: '查看歌手：Justin Bieber' }).tap();
    await artistContent.getByRole('heading', { name: 'Justin Bieber' }).waitFor();
    await page.getByRole('button', { name: '返回上一页' }).tap();

    await page.evaluate(() => {
        const song = MusicPlayer.current();
        delete song.artists;
        song.artist = 'Justin Bieber / Nicki Minaj';
        MusicApp.render();
    });
    await nickiCredit.tap();
    await artistContent.getByRole('heading', { name: '热门歌曲' }).waitFor();
    assert.equal(await page.evaluate(() => MusicPlayer.current().artists.find(artist => artist.name === 'Nicki Minaj').id), '70183');
    await page.locator('[data-music-page="search"]').tap();
    await queryInput.fill('Nicki Minaj'); await queryInput.press('Enter');
    await netease.getByRole('alert').waitFor();
    assert.equal(await netease.locator('[data-catalog-id="70183"]').count(), 1);
    assert.equal(await netease.getByText('不相干歌手', { exact: true }).count(), 0);

    const collectionContent = page.locator('#music-collection-content');
    await page.getByRole('button', { name: '专辑', exact: true }).tap();
    await queryInput.fill('Believe Justin Bieber'); await queryInput.press('Enter');
    const albumResult = netease.locator('[data-catalog-id="35402356"]');
    await albumResult.tap();
    await collectionContent.getByRole('heading', { name: 'Believe' }).waitFor();
    await collectionContent.getByRole('button', { name: '播放全部', exact: true }).tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.current().id === '18637990');
    assert.deepEqual(await page.evaluate(() => db.musicLibrary.queue), ['netease:18637990', 'netease:18700000']);
    await fullPlayer.getByRole('button', { name: '收起播放器' }).tap();
    await page.getByRole('button', { name: '返回上一页' }).tap();
    assert.equal(await albumResult.evaluate(el => document.activeElement === el), true);
    assert.equal(await queryInput.inputValue(), 'Believe Justin Bieber');

    await page.getByRole('button', { name: '歌单', exact: true }).tap();
    await queryInput.fill('通勤'); await queryInput.press('Enter');
    const playlistResult = netease.locator('[data-catalog-id="8458285200"]');
    await playlistResult.tap();
    await collectionContent.getByRole('heading', { name: '元气通勤路' }).waitFor();
    await collectionContent.getByRole('button', { name: '加载更多曲目' }).tap();
    await collectionContent.getByRole('alert').waitFor();
    assert.equal(await collectionContent.locator('.sp-track').count(), 30);
    await collectionContent.getByRole('button', { name: '重试', exact: true }).tap();
    const lastTrack = collectionContent.getByRole('button', { name: /通勤曲目 32/ });
    await lastTrack.waitFor();
    assert.equal(await collectionContent.locator('.sp-track').count(), 32);
    assert.match(await collectionContent.locator('.sp-track').last().innerText(), /通勤曲目 32/);
    await lastTrack.tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.current().id === '18701030');
    assert.equal(await page.evaluate(() => db.musicLibrary.queue.length), 32);
    assert.deepEqual(musicRequests.filter(request => ['10', '1000'].includes(request.type)).map(request => request.s), ['Believe Justin Bieber', '通勤']);

    await page.evaluate(() => sessionStorage.setItem('musicSettings', JSON.stringify({
        provider: 'qijie-old', providers: ['qijie-old'], sources: ['netease', 'tencent'], fallback: true
    })));
    await page.reload();
    await page.waitForFunction(() => window.ready);
    await page.locator('[data-music-page="search"]').tap();
    const searchRequests = () => routes.map(value => new URL(value)).filter(url =>
        ['id', 'keyword', 'keywords'].some(key => url.searchParams.get(key) === 'baby'));
    await queryInput.fill('baby'); await queryInput.press('Enter');
    await netease.getByText('祈杰 Meting未返回歌曲', { exact: true }).waitFor();
    await tencent.getByText('祈杰 Meting未返回歌曲', { exact: true }).waitFor();
    assert.deepEqual(searchRequests().map(url => [url.hostname, url.searchParams.get('server')]), [
        ['api.qijieya.cn', 'netease'], ['api.qijieya.cn', 'tencent']
    ]);

    await page.setViewportSize({ width: 320, height: 510 });
    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    await trigger.tap();
    const hyc = picker.getByRole('checkbox', { name: /HYC 搜索 · 祈杰播放/ });
    await hyc.waitFor();
    assert.equal(await parentSheet.evaluate(el => el.inert), true);
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    await trigger.tap();
    await check('qijie-old').tap();
    await hyc.tap();
    await check('qijie-old').tap();
    await done.tap();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    await parentSheet.getByRole('button', { name: '关闭' }).tap();
    await queryInput.press('Enter');
    const baby = netease.locator('[data-music-key="netease:1519343"]');
    await baby.waitFor();
    assert.match(await baby.innerText(), /Justin Bieber\/Ludacris · My World 2\.0/);
    assert.equal(await netease.locator('[data-music-key="netease:18638057"]').count(), 1);
    await netease.getByRole('button', { name: '加载更多' }).tap();
    await netease.getByText('Baby (Acoustic)', { exact: true }).waitFor();
    assert.equal(await netease.getByRole('button', { name: '加载更多' }).count(), 0);
    assert.deepEqual(searchRequests().filter(url => url.hostname === '163.hyc.moe').map(url =>
        Object.fromEntries(url.searchParams)), ['1', '2'].map(page => ({
        server: 'netease', type: 'search', id: '0', keyword: 'baby', page, limit: '30'
    })));
    const playing = page.waitForRequest(request => {
        const url = new URL(request.url());
        return url.hostname === 'api.qijieya.cn' && url.searchParams.get('type') === 'url' && url.searchParams.get('id') === '1519343';
    });
    await baby.tap();
    await playing;
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing' && MusicPlayer.current()?.key === 'netease:1519343');
    assert.equal(await page.evaluate(() => MusicPlayer.state.route), 'qijie-old');
    assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), ['hyc-qijie', 'qijie-old']);
    await fullPlayer.getByRole('button', { name: '收起播放器' }).tap();
    await page.evaluate(async () => {
        db.musicSettings.custom = [{ id: 'custom-reset', name: '测试自定义服务', protocol: 'meting', url: 'https://music.invalid/', sources: ['netease'] }];
        MusicLibrary.setProviders(['yaohu', 'qijie-old', 'custom-reset']);
        await MusicLibrary.save(['musicSettings']);
    });
    const savedProviders = ['yaohu', 'qijie-old', 'custom-reset'];
    const defaultProviders = ['qijie-old', 'hyc-qijie'];
    const reset = picker.getByRole('button', { name: '重置', exact: true });
    const selectedProviders = () => picker.locator('input[name="provider"]:checked').evaluateAll(inputs => inputs.map(input => input.value));
    const assertDefaultSelection = async () => {
        assert.deepEqual(await selectedProviders(), defaultProviders);
        const orderLabels = ['第 1 项 · 播放首选', '第 2 项'];
        for (const [index, id] of defaultProviders.entries()) {
            assert.equal(await check(id).locator('..').locator('small').textContent(), orderLabels[index]);
        }
    };
    const assertResetDraft = async () => {
        await assertDefaultSelection();
        assert.equal(await done.isEnabled(), true);
        assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), savedProviders);
    };

    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    const keyDraft = parentSheet.locator('#music-key-yaohu');
    assert.equal(await parentSheet.getByRole('link', { name: '前往 妖狐酷我 官网获取密钥' }).getAttribute('href'), 'https://api.yaohud.cn/user/api-list?type=2');
    await keyDraft.fill('unsaved-key-draft');
    const cancelPicker = [
        () => page.keyboard.press('Escape'),
        () => picker.getByRole('button', { name: '关闭', exact: true }).tap(),
        () => page.getByRole('button', { name: '取消选择音乐服务' }).tap({ position: { x: 8, y: 8 } }),
    ];
    for (const cancel of cancelPicker) {
        await trigger.tap();
        assert.deepEqual(await selectedProviders(), savedProviders);
        assert.equal(await parentSheet.evaluate(el => el.inert), true);
        await reset.scrollIntoViewIfNeeded();
        assert.equal(await picker.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0), true);
        await reset.tap();
        await assertResetDraft();
        await cancel();
        await picker.waitFor({ state: 'detached' });
        assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
        assert.equal(await keyDraft.inputValue(), 'unsaved-key-draft');
    }

    await trigger.tap();
    await reset.scrollIntoViewIfNeeded();
    const resetBox = await reset.boundingBox();
    const doneBox = await done.boundingBox();
    assert.ok(resetBox && doneBox && resetBox.x + resetBox.width <= doneBox.x && resetBox.y === doneBox.y);
    await reset.press('Enter');
    await assertResetDraft();
    await page.evaluate(() => { window.failMusicSettings = true; });
    await done.tap();
    await picker.getByRole('alert').waitFor();
    await assertResetDraft();
    await reset.press('Enter');
    assert.equal(await picker.getByRole('alert').count(), 0);
    await page.evaluate(() => { window.failMusicSettings = false; });
    await done.tap();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    assert.equal(await trigger.textContent(), '祈杰 Meting 等 2 项');
    assert.equal(await page.evaluate(() => db.musicSecrets.yaohu), 'service-secret');

    await page.reload();
    await page.waitForFunction(() => window.ready);
    await page.locator('[data-music-page="search"]').tap();
    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    await trigger.tap();
    await assertDefaultSelection();
    assert.equal(await check('custom-reset').count(), 1);
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });

    await page.evaluate(() => sessionStorage.removeItem('musicSettings'));
    await page.reload();
    await page.waitForFunction(() => window.ready);
    await page.locator('[data-music-page="search"]').tap();
    await page.getByRole('button', { name: '音乐服务设置' }).tap();
    await trigger.tap();
    await assertDefaultSelection();
    assert.deepEqual(await page.evaluate(() => db.musicSettings.providers), defaultProviders);

    // Real browser requests use a different secret for each provider. Only an opted-in relay sees the ScrapeSocial key.
    const spotifyRequests = [];
    await page.route('https://api.apify.com/**', async route => {
        spotifyRequests.push({ method: route.request().method(), key: route.request().headers().authorization, body: route.request().postDataJSON(), url: route.request().url() });
        await route.fulfill({ json: [{ id: spotifyTrackId, name: 'Apify 测试歌曲', duration_text: '3:20', artists: [{ name: '测试歌手' }], album: { name: '测试专辑' } }] });
    });
    await page.route('https://api.socialfetch.dev/**', async route => {
        spotifyRequests.push({ key: route.request().headers()['x-api-key'], url: route.request().url() });
        await route.fulfill({ json: { data: { tracks: [{ trackId: spotifyTrackId, title: 'Social Fetch 测试歌曲', artists: [{ displayName: '测试歌手' }] }] } } });
    });
    await page.route('https://api.scrapesocial.ai/**', async route => {
        spotifyRequests.push({ key: route.request().headers()['x-api-key'], url: route.request().url() });
        await route.abort();
    });
    let spotifyImports = 0;
    await page.route('https://playlistout-api.lengxiqwq.com/**', async route => {
        spotifyImports++;
        assert.equal(route.request().headers().authorization, undefined);
        assert.equal(new URL(route.request().url()).searchParams.get('url'), `https://open.spotify.com/playlist/${spotifyPlaylistId}`);
        const makeTrack = index => ({ id: String(index + 1).padStart(22, '0'), title: `Spotify 歌曲 ${index + 1}`, artist: '测试歌手', album: '测试专辑', durationMs: 200000 });
        const tracks = Array.from({ length: 150 }, (_, index) => makeTrack(index === 149 ? 0 : index));
        await route.fulfill({ json: { success: true, data: { platform: 'spotify', id: spotifyPlaylistId, name: 'Spotify 长歌单', tracks, trackCount: 150, retrieval: { mode: 'full' } } } });
    });
    await page.keyboard.press('Escape');
    const musicSettings = page.getByRole('dialog', { name: '音乐设置', exact: true });
    const spotifyForm = musicSettings.locator('#music-spotify-settings-form');
    const spotifyChoice = spotifyForm.getByLabel('Spotify 搜索服务');
    const saveSpotify = spotifyForm.getByRole('button', { name: '保存 Spotify 设置' });
    await musicSettings.getByText('Spotify 搜索设置', { exact: true }).tap();
    assert.ok(await musicSettings.getByText(/OVO 是非营利项目/).isVisible());
    assert.equal(await spotifyChoice.inputValue(), '');
    assert.equal(await spotifyForm.getByRole('link', { name: /获取密钥/ }).count(), 3);
    await saveSpotify.tap();
    assert.equal(spotifyRequests.length, 0);
    await spotifyForm.getByLabel('Apify 密钥', { exact: true }).fill('fake-apify-key');
    await spotifyForm.getByLabel('ScrapeSocial 密钥', { exact: true }).fill('fake-scrapesocial-key');
    await spotifyForm.getByLabel('Social Fetch 密钥', { exact: true }).fill('fake-socialfetch-key');
    const searchSpotifyThroughForm = async (provider, title) => {
        await spotifyChoice.selectOption(provider);
        await saveSpotify.tap();
        await spotifyForm.getByRole('status').getByText(/可在歌曲搜索中选择/).waitFor();
        await musicSettings.getByRole('button', { name: '关闭', exact: true }).tap();
        await page.locator('#music-query').fill('Blinding Lights');
        await page.locator('#music-query').press('Enter');
        const region = page.getByRole('region', { name: 'Spotify', exact: true });
        await region.getByText(title).waitFor();
    };
    await searchSpotifyThroughForm('apify', 'Apify 测试歌曲');
    assert.equal(spotifyRequests[0].key, 'Bearer fake-apify-key');
    assert.equal(new URL(spotifyRequests[0].url).searchParams.get('maxTotalChargeUsd'), '0.05');
    assert.equal(spotifyRequests[0].body.maxResultsPerQuery, 20);
    const settingsButton = page.getByRole('button', { name: '音乐服务设置' });
    await settingsButton.tap();
    await searchSpotifyThroughForm('socialfetch', 'Social Fetch 测试歌曲');
    assert.equal(spotifyRequests[1].key, 'fake-socialfetch-key');
    await settingsButton.tap();
    await searchSpotifyThroughForm('scrapesocial', /无法从网页直连/);
    assert.equal(relayCalls.length, 0);
    await settingsButton.tap();
    await spotifyForm.getByText('ScrapeSocial 可选转发与隐私说明').tap();
    const relayAddress = spotifyForm.getByLabel('转发服务地址（选填）');
    await relayAddress.fill(relayOrigin);
    await saveSpotify.tap();
    await spotifyForm.getByRole('alert').getByText(/勾选同意/).waitFor();
    assert.equal(await page.evaluate(() => MusicProviders.spotifySettings().relay), '');
    await spotifyForm.getByRole('checkbox', { name: /我同意/ }).check();
    await searchSpotifyThroughForm('scrapesocial', 'ScrapeSocial 测试歌曲');
    assert.equal(relayCalls.length, 1);
    assert.equal(relayCalls[0].url.origin, 'https://api.scrapesocial.ai');
    assert.equal(relayCalls[0].url.searchParams.get('type'), 'tracks');
    assert.equal(relayCalls[0].init.headers['x-api-key'], 'fake-scrapesocial-key');
    const blockedRelay = await fetch(relayOrigin + spotifyRelayPath, { method: 'POST', headers: { Origin: 'https://untrusted.example' } });
    assert.equal(blockedRelay.status, 403);
    await settingsButton.tap();
    await spotifyChoice.selectOption('');
    await relayAddress.fill('');
    await saveSpotify.tap();
    await spotifyForm.getByRole('status').getByText(/未启用/).waitFor();
    assert.equal(await page.evaluate(() => db.musicSettings.sources.includes('spotify')), false);
    await musicSettings.getByRole('button', { name: '关闭', exact: true }).tap();
    await page.locator('[data-music-page="library"]').tap();
    const transferButton = page.getByRole('button', { name: '导入与导出', exact: true });
    await transferButton.tap();
    const spotifyImportButton = page.getByRole('button', { name: '导入 Spotify 公开歌单' });
    await spotifyImportButton.tap();
    const spotifyImportDialog = page.getByRole('dialog', { name: '导入 Spotify 公开歌单' });
    assert.equal(await page.locator('#music-content').evaluate(el => el.inert), true);
    await page.keyboard.press('Escape');
    assert.equal(await spotifyImportButton.evaluate(el => document.activeElement === el), true);
    const importSpotify = async () => {
        await spotifyImportButton.tap();
        await spotifyImportDialog.getByLabel('Spotify 公开歌单链接').fill(`https://open.spotify.com/intl-en/playlist/${spotifyPlaylistId}?si=share`);
        await spotifyImportDialog.getByRole('button', { name: '预览歌单' }).tap();
        await spotifyImportDialog.getByRole('status').getByText('共 150 首歌曲').waitFor();
        await spotifyImportDialog.getByRole('button', { name: '导入为我的歌单' }).tap();
        await page.getByRole('heading', { name: 'Spotify 长歌单' }).waitFor();
    };
    await importSpotify();
    assert.equal(await page.locator('#music-list-tracks .sp-track').count(), 150);
    assert.equal(await page.getByRole('link', { name: '在 Spotify 打开原歌单' }).getAttribute('href'), `https://open.spotify.com/playlist/${spotifyPlaylistId}`);
    await page.getByRole('button', { name: '返回音乐库' }).tap();
    await transferButton.tap();
    await importSpotify();
    assert.equal(spotifyImports, 2);
    const exportedSpotify = await page.evaluate(() => MusicLibrary.exportData());
    const spotifyLists = exportedSpotify.library.playlists.filter(list => list.spotifyId === spotifyPlaylistId);
    assert.equal(spotifyLists.length, 1);
    assert.equal(spotifyLists[0].keys[0], spotifyLists[0].keys.at(-1));
    assert.equal(JSON.stringify(exportedSpotify).includes('fake-'), false);
    await page.evaluate(() => MusicLibrary.remember([{ platform: 'netease', id: '88261', name: 'Spotify 歌曲 1', artist: '测试歌手', album: '测试专辑', duration: 200 }]));
    await page.locator('#music-list-tracks').getByRole('button', { name: /^Spotify 歌曲 1 / }).first().tap();
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    assert.ok(routes.some(url => url.includes('type=url') && url.includes('id=88261')));
    await page.locator('#music-player').getByRole('button', { name: '下一首' }).tap();
    await page.locator('#music-player').getByText(/暂未找到同一版本/).waitFor();
    assert.ok(await page.locator('#music-player').getByRole('link', { name: '在 Spotify 打开原曲' }).isVisible());
    await page.setViewportSize({ width: 320, height: 700 });
    const approvedPrompt = '【一起听邀请】\n当聊到音乐、想分享一首歌，或当前对话适合一起听时，可以主动邀请。\n一次回复最多发一张邀请卡。已有邀请待回应，或正在一起听时，不重复发。\n要发邀请时，把整条邀请放在单独一行，不要包在普通消息、双语翻译、思考或代码块里。邀请格式如下：\n<music-invite>{"song":"歌名","artist":"歌手","message":"邀请语"}</music-invite>';
    const submitReply = reply => page.evaluate(async text => {
        const chat = db.characters[0];
        await handleAiReplyContent(text, chat, chat.id, 'private');
    }, reply);
    const command = (data, indent) => '<music-invite>' + JSON.stringify(data, null, indent) + '</music-invite>';
    const candidate = { song: 'ヒロイン', artist: 'back number', message: '冬の夜にぴったりの曲' };
    const dialogue = '[测试角色的消息：一緒に聴こ 片耳ずつね「一起听吧 一人一边耳机哦」]';
    const noRawInvite = /<\/?music-|invite>|"(?:song|artist|message)":|坏邀请残片|围栏里的邀请/;
    const getNextModelHistory = () => page.evaluate(() => {
        const chat = db.characters[0];
        const history = getChatRequestHistory(chat);
        return [serializeChatHistoryMessages(chat, 'private', history), serializeChatHistoryForGemini(chat, 'private', history)]
            .map(payload => payload.flatMap(message => message.parts?.map(part => part.text) || [message.content]).join('\n'));
    });
    const listenCard = page.locator('.music-chat-card').filter({ has: page.getByRole('heading', { name: '一起听邀请' }) }).last();
    await page.evaluate(message => {
        db.characters[0].history.push(message);
        db.characters[0].bilingualModeEnabled = true;
        db.characters[0].autoExpandTranslation = true;
        openChatRoom('c1', 'private');
        MusicTogetherChat.loadSettings(db.characters[0]);
    }, sharedMessage);
    await page.getByRole('heading', { name: '分享歌曲' }).waitFor();
    assert.equal(await page.locator('#setting-music-together-invites').isChecked(), false);
    assert.equal(await page.evaluate(() => MusicTogetherChat.prompt(db.characters[0])), '');
    await submitReply(command(candidate));
    assert.equal(await listenCard.count(), 0, 'Disabled setting suppresses unexpected commands');
    await page.locator('#setting-music-together-invites').check();
    assert.equal(await page.evaluate(() => {
        MusicTogetherChat.readSettings(db.characters[0]);
        return MusicTogetherChat.prompt(db.characters[0]);
    }), approvedPrompt);
    await submitReply([
        '<thinking>\n' + command(candidate) + '\n</thinking>',
        '```json\n' + command({ ...candidate, song: '围栏里的邀请' }) + '\n```',
        '<music-invite>{"song":"坏邀请残片",}</music-invite>',
        '<music-invite>{\n  "song":"坏邀请残片",\n  "artist":"back number"',
        '[测试角色的消息：こっちだよ「这句照常显示」]',
        '<music-invite>{\n  song: "坏邀请残片",\n  artist: "back number"\n}\n</music-',
        '{"song":"坏邀请残片","artist":"back number","message":"一起听？"}</music-invite>',
        '[测试角色的消息：<music-invite>{"song":"坏邀请残片"}</music-invite>]'
    ].join('\n'));
    assert.equal(await listenCard.count(), 0, 'Invalid and protected invitations never create cards');
    const timeline = page.locator('#message-area');
    await timeline.getByText('这句照常显示').waitFor();
    assert.doesNotMatch(await timeline.innerText(), noRawInvite);
    const stored = await page.evaluate(() => db.characters[0].history.slice(1));
    assert.equal(stored.length, 1, 'Only the surrounding dialogue is saved');
    assert.doesNotMatch(JSON.stringify(stored), noRawInvite);
    for (const outbound of await getNextModelHistory()) {
        assert.match(outbound, /这句照常显示/);
        assert.doesNotMatch(outbound, noRawInvite);
    }
    await submitReply(dialogue + command(candidate) + '\n' + command({ ...candidate, song: '重复的邀请' }));
    await listenCard.getByText(candidate.song).waitFor();
    await timeline.getByText('一緒に聴こ 片耳ずつね').waitFor();
    await timeline.getByText('一起听吧 一人一边耳机哦').waitFor();
    assert.doesNotMatch(await timeline.innerText(), noRawInvite);
    for (const outbound of await getNextModelHistory()) {
        assert.match(outbound, /测试角色邀请测试身份一起听《ヒロイン》/);
        assert.doesNotMatch(outbound, noRawInvite);
    }
    assert.equal(await page.getByRole('heading', { name: '一起听邀请' }).count(), 1);
    assert.equal(await page.evaluate(() => MusicTogetherChat.prompt(db.characters[0])), '');
    await submitReply(command(candidate));
    assert.equal(await page.getByRole('heading', { name: '一起听邀请' }).count(), 1, 'A pending invitation suppresses new cards');
    await listenCard.getByRole('button', { name: '加入一起听' }).tap();
    await listenCard.getByRole('status').filter({ hasText: '暂未找到' }).waitFor();
    assert.equal(await page.evaluate(() => db.characters[0].history.at(-1).musicTrack.status), 'pending');
    await listenCard.getByRole('button', { name: '暂不加入' }).tap();
    await listenCard.getByText('已跳过邀请').waitFor();
    assert.ok(await page.evaluate(() => MusicTogetherChat.historyMessage(db.characters[0].history.at(-1), db.characters[0]).content.includes('测试身份跳过了')));
    const playableInvite = { ...candidate, song: '测试歌曲', artist: '测试歌手' };
    await page.evaluate(() => {
        MusicLibrary.setProviders(['qijie-old']);
        db.musicLibrary.tracks = db.musicLibrary.tracks.filter(track => track.name !== '测试歌曲');
    });
    const beforeSearch = routes.length;
    await submitReply(command(playableInvite, 2));
    await listenCard.getByRole('button', { name: '加入一起听' }).waitFor();
    await listenCard.getByRole('button', { name: '加入一起听' }).tap();
    await page.locator('#music-sheet.music-together-sheet').getByText(playableInvite.song).waitFor();
    assert.ok(routes.slice(beforeSearch).some(value => {
        const { searchParams } = new URL(value);
        return searchParams.get('type') === 'search' && searchParams.get('id') === playableInvite.song + ' ' + playableInvite.artist;
    }), 'Joining searches an enabled music provider for the invited song and artist');
    await page.waitForFunction(() => MusicPlayer.state.status === 'playing');
    assert.equal(await page.evaluate(() => db.characters[0].history.at(-1).musicTrack.status), 'joined');
    assert.equal(await page.evaluate(() => MusicTogetherChat.prompt(db.characters[0])), '', 'The role cannot reinvite during an active session');
    await page.locator('#music-modal > .sp-scrim').tap({ position: { x: 6, y: 6 } });
    await page.locator('#music-modal').waitFor({ state: 'hidden' });
    await page.locator('#music-player [data-music-action="close-player"]').tap();
    await listenCard.getByText('已加入一起听').waitFor();
    assert.ok(await listenCard.getByRole('button', { name: '在音乐里打开' }).evaluate(el => el === document.activeElement));
    assert.deepEqual(errors,[]);
    console.log('Music browser: catalog, playback, lyrics, floating player, Spotify, and narrow-screen listen-together chat, role playback controls, and invitation flows passed.');
} finally { await browser.close(); await new Promise(r=>relay.close(r)); await new Promise(r=>server.close(r)); }
