import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const events = new EventTarget(), notices = [], calls = [];
class AudioStub extends EventTarget {
    constructor() { super(); this.paused = true; this.currentTime = 0; this.duration = 240; this.readyState = 0; this.src = ''; }
    setAttribute() {}
    removeAttribute() { this.src = ''; }
    load() { this.readyState = this.src ? 1 : 0; if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))); }
    pause() { const was = this.paused; this.paused = true; if (!was) this.dispatchEvent(new Event('pause')); }
    async play() { this.paused = false; queueMicrotask(() => this.dispatchEvent(new Event('playing'))); }
}
const db = {};
const assets = new Map();
const saves = [], mediaActions = [];
const context = vm.createContext({ console, URL, URLSearchParams, Map, Set, Date, Math, JSON, String, Number, Array, Object, Promise, AbortController, DOMException, Event, CustomEvent, setTimeout, clearTimeout, queueMicrotask, Audio: AudioStub,
    db, document: Object.assign(new EventTarget(), { visibilityState: 'visible' }), navigator: { mediaSession: { setActionHandler: action => mediaActions.push(action), setPositionState() {} } }, MediaMetadata: class { constructor(v) { Object.assign(this, v); } },
    saveGlobalSettings: async keys => { saves.push(keys); return true; }, dexieDB: { musicAssets: { get: async id => assets.get(id), bulkPut: async rows => rows.forEach(a => assets.set(a.id, a)) }, globalSettings: { put: async () => {} }, transaction: async (...args) => args.at(-1)() },
    fetch: async url => { calls.push(url); return { ok: true, text: async () => JSON.stringify({ result: { songs: [{ id: 123, name: 'Song', artists: [{ name: 'Singer' }], album: { name: 'Album', picUrl: 'https://example.org/a.jpg' }, duration: 240000 }] }, code: 200 }) }; }
});
context.window = context; context.addEventListener = events.addEventListener.bind(events); context.dispatchEvent = events.dispatchEvent.bind(events); context.showToast = s => notices.push(s);
const loadMusic = file => vm.runInContext(fs.readFileSync(path.join(root, `js/modules/music/${file}.js`), 'utf8'), context);
loadMusic('core');
const enabledCore = context.OVOMusicCore;
assert.equal(enabledCore.playbackEnabled, true);
context.OVOMusicCore = { ...enabledCore, playbackEnabled: false };
const modules = ['providers', 'library', 'player'];
modules.forEach(loadMusic);
loadMusic('ui');
const track = { platform: 'local', id: 'saved-file', name: 'Saved song' };
const key = 'local:saved-file';
db.musicLibrary = {
    tracks: [track], liked: [key], recent: [key], playlists: [{ id: 'saved', keys: [key] }],
    current: key, queue: [key], position: 17,
};
db.musicSettings = { theme: 'dark' };
const oldData = structuredClone(db);
const pausedPlayer = context.MusicPlayer;
await context.MusicApp.init();
context.MusicApp.onScreen('music-screen');
pausedPlayer.init();
await pausedPlayer.play(key);
await pausedPlayer.resume();
pausedPlayer.next(false);
pausedPlayer.previous();
pausedPlayer.volume(0.5);
pausedPlayer.ownMedia();
await pausedPlayer.lyrics(track);
context.document.dispatchEvent(new CustomEvent('ttsStateChange', { detail: { isPlaying: false } }));
context.document.dispatchEvent(new CustomEvent('ovo-call-audio', { detail: { active: false } }));
context.document.dispatchEvent(new Event('visibilitychange'));
events.dispatchEvent(new Event('pagehide'));
assert.equal(pausedPlayer.audio, undefined);
assert.equal(pausedPlayer.current(), null);
assert.equal(pausedPlayer.holdsMedia(), false);
assert.deepEqual(db, oldData, 'paused music preserves saved data');
assert.deepEqual([calls, saves, mediaActions], [[], [], []], 'paused music makes no requests, writes or media claims');

delete db.musicSettings;
context.OVOMusicCore = enabledCore;
modules.forEach(loadMusic);
const C = context.OVOMusicCore, P = context.MusicProviders, L = context.MusicLibrary, A = context.MusicPlayer;
delete db.musicLibrary;
assert.equal(A.holdsMedia(), false, 'keep-alive can initialize before the music library');
db.musicLibrary = structuredClone(oldData.musicLibrary);
L.init({ resetPlayback: true });
assert.deepEqual(Array.from(db.musicSettings.providers), ['qijie-old', 'hyc-qijie']);
assert.equal(db.musicSettings.provider, 'qijie-old');
assert.deepEqual(Array.from(P.candidates('netease', 'search'), provider => provider.id), ['qijie-old', 'hyc-qijie']);
assert.equal(L.data().current, '');
assert.equal(L.data().queue.length, 0);
assert.equal(L.data().position, 0);
assert.equal(L.data().liked[0], key);
assert.equal(L.data().playlists[0].keys[0], key);
assert.equal(L.data().tracks[0].assetId, track.id);
delete db.musicLibrary;
L.init();
assert.equal(db.musicSettings.theme, 'light');
assert.equal(C.track({ platform: 'unknown', id: '1' }), null);
assert.equal(C.mediaUrl('javascript:alert(1)'), '');
assert.equal(C.mediaUrl('https://user:password@example.org/a'), '');
const a = C.track({ platform: 'netease', id: '123', name: '<script>x</script>', artist: 'Singer', cover: 'javascript:bad' });
assert.equal(a.cover, ''); assert.ok(!C.escape(a.name).includes('<script>'));
const lyrics = C.lrc('[offset:-500]\n[00:01.00][00:02.50]Hello\n[00:04.005]World');
assert.equal(lyrics.length, 3); assert.equal(lyrics[0].time, .5); assert.equal(lyrics[1].time, 2); assert.equal(lyrics[2].time, 3.505);
const enhanced = C.lrc('[offset:-500]\n[00:01.00][00:04.00]<00:01.25>甲<00:01.75>乙<00:02.00>');
assert.deepEqual(JSON.parse(JSON.stringify(enhanced)), [
    { text: '甲乙', time: .5, words: [{ text: '甲', time: .75, end: 1.25 }, { text: '乙', time: 1.25, end: 1.5 }] },
    { text: '甲乙', time: 3.5, words: [{ text: '甲', time: 3.75, end: 4.25 }, { text: '乙', time: 4.25, end: 4.5 }] }
]);
assert.equal(C.lrc('[00:01.00]<00:00.50>倒序')[0].words, undefined);
const wordLyrics = C.yrc('[1000,2400](1250,500,0)甲(2500,750,0)乙\n[3500,500](3900,100,0)乙(3600,100,0)甲');
assert.deepEqual(JSON.parse(JSON.stringify(wordLyrics)), [
    { text: '甲乙', time: 1, words: [{ text: '甲', time: 1.25, end: 1.75 }, { text: '乙', time: 2.5, end: 3.25 }] }
]);
assert.equal(C.parseLink('https://music.163.com/#/playlist?id=123').id, '123');
assert.equal(C.parseLink('https://y.qq.com/n/ryqq/songDetail/abc123').kind, 'song');
assert.throws(() => C.parseLink('https://example.org/playlist?id=123'));
const normalized = P.normalize({ name: 'Song', artist: 'Singer', url: 'https://api.qijieya.cn/meting/?type=url&id=123', pic: 'https://example.org/a.jpg' }, P.get('qijie-old'), 'netease');
assert.equal(normalized.id, '123'); assert.equal(normalized.key, 'netease:123');
const gdTrack = { id: '423406145', name: '过火', album: '爱程集', pic_id: '2946691201348447' };
const gd = P.get('gd');
const artwork = new URL(P.normalize(gdTrack, gd, 'netease').cover);
assert.equal(artwork.origin, 'https://api.qijieya.cn');
assert.equal(artwork.searchParams.get('type'), 'pic');
assert.equal(artwork.searchParams.get('server'), 'netease');
assert.equal(artwork.searchParams.get('id'), gdTrack.pic_id);
assert.equal(P.normalize({ ...gdTrack, pic: 'https://example.org/a.jpg' }, gd, 'netease').cover, 'https://example.org/a.jpg');
assert.equal(P.normalize({ ...gdTrack, pic: 'javascript:bad', cover: 'https://example.org/a.jpg' }, gd, 'netease').cover, 'https://example.org/a.jpg');
assert.equal(P.normalize({ ...gdTrack, pic_id: '' }, gd, 'netease').cover, '');
assert.equal(P.normalize({ ...gdTrack, pic_id: '123&key=extra' }, gd, 'netease').cover, '');
assert.equal(P.normalize(gdTrack, gd, 'tencent').cover, '');
const result = await P.run('search', 'Song', 'netease', { provider: 'jerry', only: true });
assert.equal(result.tracks[0].duration, 240);
const lyricEndpoint = new URL(P.endpoint(P.get('jerry'), 'lyric-search', '突然好想你 你会在哪里', 'netease', 2));
assert.equal(lyricEndpoint.pathname, '/api/search');
assert.equal(lyricEndpoint.searchParams.get('type'), '1006');
assert.equal(lyricEndpoint.searchParams.get('offset'), '30');
assert.equal(lyricEndpoint.searchParams.get('keywords'), '突然好想你 你会在哪里');
assert.deepEqual(Array.from(P.candidates('netease', 'url'), p => p.id).slice(0, 2), ['qijie-old', 'gd']);
assert.equal(P.candidates('netease', 'url', 'qijie')[0].id, 'qijie', 'manual selection remains the first attempt');
db.musicSettings = { provider: 'openmusic', source: 'tencent', fallback: false };
L.init();
assert.deepEqual(Array.from(db.musicSettings.providers), ['openmusic']);
assert.equal(db.musicSettings.source, 'tencent');
assert.deepEqual(Array.from(db.musicSettings.sources), ['tencent']);
L.setProviders(['qijie', 'dream', 'unknown-id', 'openmusic', 'openmusic', 'yaohu']);
assert.deepEqual(Array.from(P.searchSources()), ['netease', 'tencent', 'kugou', 'qishui', 'kuwo']);
L.setSearchSources(['tencent', 'kuwo', 'tencent', 'unknown-source']);
assert.deepEqual(Array.from(db.musicSettings.sources), ['tencent', 'kuwo']);
L.init();
assert.deepEqual(Array.from(db.musicSettings.sources), ['tencent', 'kuwo']);
L.setProviders(['qijie', 'openmusic']);
assert.deepEqual(Array.from(db.musicSettings.sources), ['tencent']);
assert.deepEqual(Array.from(P.candidates('tencent', 'search'), p => p.id), ['openmusic']);
assert.deepEqual(Array.from(P.candidates('netease', 'url'), p => p.id), ['qijie']);
L.setProviders(['dream']);
assert.equal(db.musicSettings.source, '');
assert.deepEqual(Array.from(db.musicSettings.sources), []);
assert.throws(() => P.candidates('netease', 'search'), /不支持搜索/);
L.setProviders(['aiapi', 'yaohu', 'gd']);
assert.equal((await P.run('search', '缺少密钥时回退', 'kuwo')).provider, 'gd');
L.setProviders(['qijie']);
db.musicSettings.fallback = true;
L.remember([normalized, C.track({ platform: 'netease', id: '124', name: 'Other', artist: 'Singer' })]);
await L.like(normalized.key); const p = await L.create('List', [normalized.key]); await L.add(p.id, [normalized.key]); assert.equal(p.keys.length, 1);
db.musicSecrets = { yaohu: 'secret-never-export' };
const exported = await L.exportData(); assert.ok(!JSON.stringify(exported).includes('secret-never-export')); assert.ok(!JSON.stringify(exported).includes('type=url'));
const plan = L.previewImport(exported); assert.equal(plan.added, 0); assert.equal(plan.duplicates, 2);
assert.throws(() => L.previewImport({ format: 'other', version: 1, library: { tracks: [] } }));
assert.throws(() => L.previewImport({ ...exported, library: { tracks: [{ id: 'file', platform: 'local' }] }, assets: [{ id: 'file', data: 'data:text/html;base64,abcd' }] }));
await L.commitImport(plan); assert.equal(L.data().playlists.length, 1);
const originalFetch = context.fetch;
context.fetch = async url => new URL(url).searchParams.get('type') === 'lrc'
    ? { ok: true, text: async () => [
        '[offset:-500]',
        '[00:01.00][00:02.50]First line (第一句（附注）)',
        '[00:03.00]Second line (第二句 (附注))',
        '[00:04.00]Third line （第三句）',
        '[00:05.00]A line (Live)',
        '[00:06.00]原词（重复） (和声)',
        '[00:07.00]星が見える (看见星星)',
    ].join('\n') }
    : originalFetch(url);
await A.play(normalized.key, { queue: ['netease:123', 'netease:124'] }); assert.equal(A.state.status, 'playing');
await A.lyrics(normalized);
assert.deepEqual(Array.from(A.state.lyric, row => [row.time, row.text, row.translation]), [
    [0.5, 'First line', '第一句（附注）'],
    [2, 'First line', '第一句（附注）'],
    [2.5, 'Second line', '第二句 (附注)'],
    [3.5, 'Third line', '第三句'],
    [4.5, 'A line (Live)', undefined],
    [5.5, '原词（重复） (和声)', undefined],
    [6.5, '星が見える', '看见星星'],
]);
assert.ok(A.state.lyricText.includes('First line (第一句（附注）)'), 'raw lyrics remain available to existing consumers');
A.interrupt('tts', true); assert.equal(A.state.status, 'paused');
A.pause(); A.interrupt('tts', false); await new Promise(r => setTimeout(r, 0)); assert.equal(A.state.status, 'paused', 'manual pause prevents automatic resume');
await A.resume(); assert.equal(A.state.status, 'playing');
A.interrupt('tts', true); A.interrupt('call', true); A.interrupt('tts', false); assert.equal(A.state.status, 'paused');
A.interrupt('call', false); await new Promise(r => setTimeout(r, 0)); assert.equal(A.state.status, 'playing');
A.pause();
context.fetch = async url => new URL(url).pathname.endsWith('/song/lyric')
    ? { ok: true, text: async () => JSON.stringify({ lrc: { lyric: '[00:01.00]原词' }, yrc: { lyric: '[1000,1500](1100,400,0)原(1800,600,0)词' } }) }
    : originalFetch(url);
await A.lyrics({ ...normalized, provider: 'jerry' });
assert.equal(A.state.lyric[0].text, '原词');
assert.equal(A.state.wordLyrics[0].words[1].time, 1.8);
await A.lyrics(null);
assert.equal(A.state.wordLyrics.length, 0);
console.log('Music: temporary pause, data preservation, safe metadata, providers, import/export, playback, audio focus, and translated lyrics passed.');
