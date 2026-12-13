import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8S8AAAAASUVORK5CYII=';
const imageA = 'data:image/png;base64,' + png;
const imageB = 'data:image/jpeg;base64,' + Buffer.from('reference-B').toString('base64');
const sent = [];
const context = vm.createContext({
    window: {}, document: { getElementById: () => null },
    db: { characters: [], groups: [], imageGenTimeout: 0, autoCompressImage: false },
    console: { log() {}, error() {}, warn() {} },
    crypto: webcrypto, Blob, FormData, Response, Uint8Array, DataView, TextDecoder, TextEncoder,
    AbortController, DOMException, URL, setTimeout, clearTimeout, atob, btoa,
    fetch: async (url, options) => {
        if (url.startsWith('data:')) return fetch(url, options);
        sent.push({ url, options });
        if (url.includes('generateContent')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] } }] }));
        return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { headers: { 'content-type': 'application/json' } });
    },
    showErrorModal() {}, showToast() {}, showAppConfirmDialog: async () => true,
    getRandomValue: value => value, pad: value => value, formatTimeGap: () => '',
    getLocalTimeInTimezone: () => '', filterHistoryForAI: value => value,
    writeOvoPngMetadata: async value => value, readOvoPngMetadata: () => null,
    saveCharacter: async () => {}, saveGroup: async () => {}, renderMessages() {},
    _naiAutoGenQueue: [], _naiAutoGenProcess() {}, currentChatId: 'B', currentChatType: 'private'
});
for (const file of ['js/core/face-lock.js', 'js/core/novelai-compat.js', 'js/core/api-and-image-utils.js', 'js/modules/chat-render/image-generation.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const face = context.window.OvoFaceLock;
const a = { id: 'A', avatar: imageA, myAvatar: imageB, gptArtistPrompt: 'style-A', imageFaceLock: { enabled: true, referenceImage: imageA }, history: [{ id: 'a-msg', role: 'assistant' }, { id: 'user-portrait', role: 'assistant' }, { id: 'pair', role: 'assistant' }] };
const b = { id: 'B', avatar: imageB, gptArtistPrompt: 'style-B', imageFaceLock: { enabled: true, referenceImage: imageB }, history: [{ id: 'b-msg', role: 'assistant' }] };
context.db.characters = [a, b];
context.db.gptImageSettings = { enabled: true, url: 'https://gpt.test/v1/images/generations', key: 'original-key', model: 'gpt-image-2', size: '512x512' };
context.db.googleImageSettings = { enabled: true, key: 'google-key', model: 'gemini-3.1-flash-image' };
context.db.activeImageProvider = 'gpt';

assert.equal(face.parsePrompt('selfie, ovo_subject_self').subject, 'self');
assert.equal(face.parsePrompt('selfie, ovo_subject_self').prompt, 'selfie');
assert.equal(face.parsePrompt('selfie, ovo_subject_self, smiling').prompt, 'selfie,  smiling');
assert.equal(face.parsePrompt('portrait, OVO_SUBJECT_USER').subject, 'user');
assert.equal(face.parsePrompt('portrait, OVO_SUBJECT_USER').prompt, 'portrait');
assert.match(face.subjectInstruction(true), /ovo_subject_user/);
assert.match(face.subjectInstruction(true), /ovo_subject_both/);
assert.doesNotMatch(face.subjectInstruction(), /ovo_subject_user/);
assert.doesNotMatch(face.subjectInstruction(), /ovo_subject_both/);
assert.equal(face.parsePrompt('CHAR and USER, ovo_subject_both').subject, 'both');
assert.equal(face.parsePrompt('CHAR and USER, ovo_subject_both', false).subject, 'other');
for (const prompt of ['a landscape', 'a cat, ovo_subject_other', 'group photo, ovo_subject_self, ovo_subject_other', 'group photo, ovo_subject_self, ovo_subject_user']) {
    assert.equal(face.parsePrompt(prompt).subject, 'other', 'unknown, scenery and contradictory subjects must not borrow a face');
    assert.equal(face.capture(a, face.parsePrompt(prompt).subject).settings._faceLock, undefined);
}
assert.equal(face.capture(null, 'self').settings._faceLock, undefined);
assert.equal(face.messageCharacter(a, 'private', { role: 'user' }), null);
const group = { id: 'G', members: [{ id: 'member_A', originalCharId: 'A' }], history: [{ id: 'group-msg', role: 'assistant', senderId: 'member_A' }] };
context.db.groups.push(group);
assert.equal(face.messageCharacter(group, 'group', group.history[0]).id, 'A');
assert.equal(face.messageCharacter(group, 'group', { role: 'assistant', senderId: 'missing' }), null);

// 两个开关独立，USER 默认取自己的头像，只有保存后才影响生成。
const controls = new Map();
for (const prefix of ['setting-face-lock-', 'setting-user-face-lock-']) {
    for (const suffix of ['enabled', 'reference', 'preview', 'empty', 'change', 'status', 'file', 'source']) {
        controls.set(prefix + suffix, { removeAttribute() {} });
    }
}
context.document.getElementById = id => controls.get(id);
context.compressImage = async () => imageB;
face.loadSettings(a);
const userToggle = controls.get('setting-user-face-lock-enabled');
assert.equal(userToggle.checked, false);
userToggle.checked = true;
await userToggle.onchange();
assert.equal(controls.get('setting-user-face-lock-preview').src, imageB);
assert.equal(controls.get('setting-face-lock-preview').src, imageA);
assert.equal(face.capture(a, 'user').settings._faceLock, undefined);
face.saveSettings(a);
assert.equal(a.userImageFaceLock.referenceImage, imageB);
assert.equal(face.capture(b, 'user').settings._faceLock, undefined);

// 实际排队后切换界面、模型、密钥和参考图；两个任务仍各用自己的排队快照。
context.window._scheduleBackgroundNaiGen('a-msg', 'A', 'private', '自拍{{selfie, ovo_subject_self}}');
context.window._scheduleBackgroundNaiGen('b-msg', 'B', 'private', '自拍{{selfie, ovo_subject_self}}');
context.window._scheduleBackgroundNaiGen('user-portrait', 'A', 'private', '你的单人照{{portrait, ovo_subject_user}}');
context.window._scheduleBackgroundNaiGen('group-msg', 'G', 'group', '你的单人照{{portrait, ovo_subject_user}}');
context.window._scheduleBackgroundNaiGen('pair', 'A', 'private', '我们的合照{{CHAR on the left, USER on the right, ovo_subject_both}}');
a.imageFaceLock.referenceImage = imageB;
a.userImageFaceLock.referenceImage = imageA;
a.gptArtistPrompt = 'changed-style';
context.db.gptImageSettings.key = 'changed-key';
context.db.gptImageSettings.model = 'dall-e-3';
context.db.activeImageProvider = 'google';
for (const task of context._naiAutoGenQueue.splice(0)) await task();
assert.equal(sent.length, 5);
for (const request of [...sent.slice(0, 3), sent[4]]) {
    assert.equal(request.url, 'https://gpt.test/v1/images/edits', 'full configured generation URLs must route to edits for references');
    assert.equal(request.options.headers.Authorization, 'Bearer original-key');
    assert.equal(request.options.body.get('model'), 'gpt-image-2');
    assert.equal(request.options.body.get('size'), 'auto', 'legacy small image dimensions must remain usable');
    assert.equal(request.options.body.get('input_fidelity'), null, 'models with native high fidelity must not receive unsupported parameters');
    assert.doesNotMatch(request.options.body.get('prompt'), /ovo_subject_|changed-style/);
}
assert.equal(await sent[0].options.body.get('image').text(), Buffer.from(png, 'base64').toString());
assert.equal(await sent[1].options.body.get('image').text(), 'reference-B');
assert.equal(await sent[2].options.body.get('image').text(), 'reference-B');
assert.equal(sent[3].url, 'https://gpt.test/v1/images/generations', 'group messages must not borrow a private USER reference');
assert.doesNotMatch(JSON.parse(sent[3].options.body).prompt, /ovo_subject_/);
assert.match(sent[0].options.body.get('prompt'), /style-A/);
assert.match(sent[1].options.body.get('prompt'), /style-B/);
assert.equal(a.history[0].imageGenerationMeta.faceLock.characterId, 'A');
assert.equal(b.history[0].imageGenerationMeta.faceLock.characterId, 'B');
assert.equal(a.history[1].imageGenerationMeta.faceLock.subject, 'user');
assert.equal(group.history[0].imageGenerationMeta.faceLock, null);
const pairRequest = sent[4].options.body;
const pairImages = pairRequest.getAll('image[]');
assert.deepEqual(pairImages.map(image => image.name), ['self-reference.png', 'user-reference.jpg']);
assert.equal(await pairImages[0].text(), Buffer.from(png, 'base64').toString());
assert.equal(await pairImages[1].text(), 'reference-B');
assert.match(pairRequest.get('prompt'), /参考图 1 对应 CHAR，参考图 2 对应 USER/);
assert.equal(a.history[2].imageGenerationMeta.faceLock.subject, 'both');
const pairMessage = a.history[2];
pairMessage.content = '[A发来的照片/视频：{{CHAR and USER at sunset, ovo_subject_both}}]';
context.window.retryImageGen('pair', 'A', 'private');
await context._naiAutoGenQueue.shift()();
const retryParts = JSON.parse(sent.at(-1).options.body).contents[0].parts;
assert.match(retryParts[0].text, /CHAR and USER at sunset/);
assert.deepEqual(retryParts.slice(1).map(part => part.inlineData.data), [imageB.split(',')[1], png]);
assert.equal(pairMessage.imageGenerationMeta.faceLock.subject, 'both');
assert.equal(JSON.parse(JSON.stringify(a)).imageFaceLock.referenceImage, imageB, 'ordinary character serialization retains the reference');

// Google 输入必须实际携带图片，返回数据保留人物参考使用信息。
a.imageFaceLock.referenceImage = imageA;
let result = await context.generateImageDispatch('portrait on a beach', null, face.capture(a, 'self', 'google'));
let body = JSON.parse(sent.at(-1).options.body);
assert.equal(body.contents[0].parts[1].inlineData.data, png);
assert.equal(result.faceLock.characterId, 'A');
a.userImageFaceLock.referenceImage = imageB;
const groupPrompt = face.parsePrompt('CHAR on the left, a friend in the middle, USER on the right, ovo_subject_both');
result = await context.generateImageDispatch(groupPrompt.prompt, null, face.capture(a, groupPrompt.subject, 'google'));
let parts = JSON.parse(sent.at(-1).options.body).contents[0].parts;
assert.match(parts[0].text, /friend in the middle/);
assert.match(parts[0].text, /参考图 1 对应 CHAR，参考图 2 对应 USER/);
assert.doesNotMatch(parts[0].text, /ovo_subject_/);
assert.deepEqual(parts.slice(1).map(part => part.inlineData.data), [png, imageB.split(',')[1]]);
assert.equal(result.faceLock.subject, 'both');
a.imageFaceLock.enabled = false;
result = await context.generateImageDispatch(groupPrompt.prompt, null, face.capture(a, groupPrompt.subject, 'google'));
parts = JSON.parse(sent.at(-1).options.body).contents[0].parts;
assert.match(parts[0].text, /参考图 1 对应 USER/);
assert.deepEqual(parts.slice(1).map(part => part.inlineData.data), [imageB.split(',')[1]]);
assert.equal(result.faceLock.subject, 'user');
a.imageFaceLock.enabled = true;
await context.generateImageDispatch('a landscape', null, face.capture(a, 'other', 'google'));
assert.equal(JSON.parse(sent.at(-1).options.body).contents[0].parts.length, 1);

// NovelAI 只覆盖本次请求；原有全局参考和 VIBE 都仍可独立使用。
context.db.novelAiSettings = { enabled: true, authMode: 'none', model: 'nai-diffusion-4-5-full', resolution: '832x1216' };
context.db.novelAiVibeSettings = { enabled: true, activeGroupId: 'old-group' };
context.db.novelAiPreciseReferenceSettings = { enabled: true, items: [{ assetId: 'old-reference' }] };
const beforeGlobal = JSON.stringify([context.db.novelAiVibeSettings, context.db.novelAiPreciseReferenceSettings]);
context.window.NovelAiCompat.fitImage = async data => data.replace(/^data:[^,]+,/, '');
let vibeCalls = 0;
let preciseCalls = 0;
context.window.NovelAiVibe = {
    modelFamily: context.window.NovelAiCompat.family,
    resolveForGeneration: async () => { vibeCalls++; return { images: ['legacy-vibe'], strengths: [0.4], information: [1] }; },
    resolvePreciseReferences: async () => { preciseCalls++; return { images: [], strengths: [], fidelity: [], descriptions: [] }; }
};
result = await context.generateImageDispatch('1girl, smiling', null, face.capture(a, 'self', 'novelai'));
body = JSON.parse(sent.at(-1).options.body);
assert.equal(body.parameters.director_reference_images[0], png);
assert.equal(body.parameters.director_reference_descriptions[0].caption.base_caption, 'character');
assert.equal(body.parameters.reference_image_multiple, undefined);
assert.equal(result.faceLock.characterId, 'A');
assert.equal(vibeCalls + preciseCalls, 0);
assert.equal(JSON.stringify([context.db.novelAiVibeSettings, context.db.novelAiPreciseReferenceSettings]), beforeGlobal);
assert.equal(result.requestSnapshot.parameters.director_reference_images, undefined, 'diagnostics must not duplicate image data');
a.userImageFaceLock.referenceImage = imageB;
result = await context.generateImageDispatch('portrait of the user', null, face.capture(a, 'user', 'novelai'));
body = JSON.parse(sent.at(-1).options.body);
assert.equal(body.parameters.director_reference_images[0], imageB.split(',')[1]);
assert.equal(result.faceLock.subject, 'user');
assert.equal(vibeCalls + preciseCalls, 0);
await context.generateImageDispatch('a cat', null, face.capture(a, 'other', 'novelai'));
assert.equal(vibeCalls, 1);
assert.equal(preciseCalls, 1);

// 不支持、参考丢失、服务拒绝均明确失败，不花费第二次请求进行静默降级。
const beforeFailures = sent.length;
await assert.rejects(context.generateImageDispatch(groupPrompt.prompt, null, face.capture(a, 'both', 'novelai')), /无法在合照中分别锁定/);
context.db.stabilityImageSettings = { enabled: true, key: 'stability-key' };
await assert.rejects(context.generateImageDispatch('portrait', null, face.capture(a, 'self', 'stability')), /不支持锁脸/);
await assert.rejects(context.generateImageDispatch('portrait', null, face.capture(a, 'self', 'gpt')), /不支持锁脸/);
a.imageFaceLock.referenceImage = '';
await assert.rejects(context.generateImageDispatch('portrait', null, face.capture(a, 'self', 'google')), /参考图已丢失/);
assert.equal(sent.length, beforeFailures);
a.imageFaceLock.referenceImage = imageA;
context.fetch = async () => { sent.push({ rejected: true }); return new Response(JSON.stringify({ error: { message: 'reference not supported' } }), { status: 400 }); };
await assert.rejects(context.generateImageDispatch('portrait', null, face.capture(a, 'self', 'google')), /reference not supported/);
assert.equal(sent.length, beforeFailures + 1);
assert.equal(a.imageFaceLock.enabled, true);

// 按保存的顺序尝试，锁脸信息随每次尝试一同保留，成功后停止。
const providerRequests = [];
context.db.imageProviderOrder = ['stability', 'gpt', 'google', 'novelai'];
context.db.gptImageSettings.model = 'gpt-image-2';
context.fetch = async (url, options) => {
    providerRequests.push({ url, options });
    if (url.includes('gpt.test')) return new Response(JSON.stringify({ error: { message: 'provider rejected request' } }), { status: 422 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] } }] }));
};
result = await context.generateImageDispatch('portrait', null, face.captureAttempts(a, 'self'));
assert.equal(result.provider, 'google');
assert.equal(result.faceLock.characterId, 'A');
assert.equal(providerRequests.length, 2, 'unsupported lock is skipped and later providers are untouched after success');
assert.match(providerRequests[0].url, /gpt\.test\/.*\/edits/);
assert.equal(JSON.parse(providerRequests[1].options.body).contents[0].parts[1].inlineData.data, png);

context.db.imageProviderOrder = ['gpt', 'google'];
context.db.imageGenTimeout = 0.01;
const replyImage = context.fetch;
context.fetch = (url, options) => url.includes('gpt.test')
    ? new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
    : replyImage(url, options);
const beforeTimeout = providerRequests.length;
await assert.rejects(context.generateImageDispatch('portrait'), /超时/);
assert.equal(providerRequests.length, beforeTimeout, 'a submitted request must not start another provider after timeout');

context.db.imageGenTimeout = 0;
const cancel = new AbortController();
const beforeCancel = providerRequests.length;
const cancelled = context.generateImageDispatch('portrait', cancel.signal);
cancel.abort();
await assert.rejects(cancelled, { name: 'AbortError' });
assert.equal(providerRequests.length, beforeCancel, 'explicit cancellation stops fallback');

context.fetch = async () => new Response('{}');
await assert.rejects(context.generateImageDispatch('portrait'), /没有有效的图片/);
context.fetch = async () => new Response('{}', { status: 403 });
await assert.rejects(context.generateImageDispatch('portrait'), /GPT \/ DALL-E：[^\n]+\nGoogle Gemini：/);
context.db.imageProviderOrder = [];
await assert.rejects(context.generateImageDispatch('portrait'), /未开启任何生图引擎/);

console.log('Face lock tests passed: reference payloads, queue isolation, ordered fallback, timeouts, cancellation and metadata.');

// 同一张图连续重试、撤消排队及删除排队消息，均不能多付一次费用。
context.db.imageProviderOrder = ['gpt', 'google'];
let billed = 0;
const reports = [];
context.window.showImageFailure = (detail, options) => reports.push({detail, options});
const photo = id => ({id, role:'assistant', content:'[A发来的照片/视频：描述{{photo, [red], night, ovo_subject_self}}]'});
const queued = ['keep', 'drop', 'gone'].map(photo);
a.history.push(...queued);
context.fetch = async (url, options) => {
    billed++;
    assert.match(url, /\/edits$/);
    assert.match(options.body.get('prompt'), /\[red\], night/);
    return Response.json({output: [{type:'image_generation_call',result:png}]});
};
for (const item of queued) context.window.autoChatImage(item, a, 'private');
assert.equal(context.window.retryImageGen('keep', 'A', 'private'), false);
context.window.cancelImageGen('drop', 'A', 'private');
a.history = a.history.filter(item => item.id !== 'gone');
for (const task of context._naiAutoGenQueue.splice(0)) await task();
assert.equal(billed,1);
assert.equal(queued[0].novelAiImageUrl,imageA);
assert.equal(queued[1].isNovelAiGenerating,false);
assert.equal(reports.length,0);
const text = {id:'ordinary', role:'assistant', content:'[A的消息：普通消息]', parts:[{type:'text',text:'[A的消息：普通消息]'}]};
a.history.push(text);
context.fetch = async () => { billed++; return Response.json({task_id:'known-task'}); };
for (const item of [text, queued[0]]) {
    context.window.retryImageGen(item.id, 'A', 'private');
    await context._naiAutoGenQueue.shift()();
}
assert.equal(billed,3,'accepted tasks must not be resubmitted to another service');
assert.equal(text.content,'[A的消息：普通消息]');
assert.equal(text.parts[0].text,text.content);
assert.equal(queued[0].novelAiImageUrl,imageA);
assert.match(text.novelAiError,/known-task/);
assert.equal(reports.length,2);
const interrupted = { ...photo('interrupted'), isNovelAiGenerating:true };
a.history.push(interrupted);
context.window.recoverChatImage(interrupted,a,'private');
context.window.recoverChatImage(interrupted,a,'private');
assert.equal(reports.length,3);
assert.equal(interrupted.isNovelAiGenerating,false);
assert.equal(context._naiAutoGenQueue.length,0);
const blank = {id:'blank',role:'assistant',content:'[A发来的照片/视频：{{ }}]'};
a.history.push(blank);
context.window.autoChatImage(blank,a,'private');
assert.equal(blank.isNovelAiGenerating,false);
assert.match(blank.novelAiError,/为空/);
assert.equal(context._naiAutoGenQueue.length,0);

a.novelAiOverrides = { model:'nai-diffusion-3', artistTags:'only A', resolution:'512x768' };
const settingsA = face.capture(a,'other','novelai').settings;
assert.equal(settingsA.artistTags,'only A');
assert.equal(settingsA.resolution,'512x768');
assert.equal(face.capture(b,'other','novelai').settings.model,context.db.novelAiSettings.model);
assert.notEqual(context.db.novelAiSettings.model,settingsA.model);
const queries = [];
context.fetch = async (url, options) => {
    queries.push([url,options.method]);
    if (options.method === 'POST') return Response.json({status:'queued',task_id:'123',status_url:'/jobs/123'},{status:202});
    return Response.json({status:'completed',output:[{result:png}]});
};
result = await context.generateImageDispatch('query existing task');
assert.equal(result.imageUrl,imageA);
assert.deepEqual(queries.map(item=>item[1]),['POST','GET']);
assert.equal(queries[1][0],'https://gpt.test/jobs/123');
context.fetch = async () => Response.json({task_id:'invalid',status_url:'https://external.test/jobs'});
await assert.rejects(context.generateImageDispatch('check origin'),/不一致/);
context.fetch = async () => new Response('<html>no image</html>',{headers:{'content-type':'text/html'}});
for (const provider of ['novelai','stability','google','gpt']) {
    await assert.rejects(context.generateImageDispatch('reject HTML',null, {provider,settings:{}}));
}
console.log('Image job cancellation, queue, refresh, prompt, polling, fallback and malformed results passed.');
