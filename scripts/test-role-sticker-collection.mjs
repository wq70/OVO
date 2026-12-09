import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const picture = { id: 'sticker-a', name: '害羞', data: 'data:image/png;base64,QUJD', description: '捂脸' };
const otherPicture = { ...picture, id: 'sticker-b', data: 'data:image/png;base64,REVG' };
const chat = { id: 'chat-a', realName: '林青', myName: '小雨', history: [], stickerGroups: '共享' };
const otherChat = { ...chat, id: 'chat-b', history: [] };
const saved = new Map();
let failSave = false;
const context = vm.createContext({
    console: { log() {}, error: console.error },
    db: { apiSettings: {}, characters: [chat, otherChat], myStickers: [picture, { ...otherPicture, group: '共享' }] },
    document: { getElementById: () => null },
    AbortController, Response, clearTimeout,
    setTimeout: (callback, delay) => { if (delay < 3000) callback(); return 0; },
    AudioManager: { unlock() {} },
    showApiError: error => { throw error; },
    getActiveWorldBooksContents: () => ({ before: '', middle: '', after: '' }),
    getEffectivePersona: character => character.persona || '',
    currentChatId: chat.id,
    currentChatType: 'private',
    addMessageBubble() {},
    showPanel() {},
    renderChatList() {},
    saveCharacter: async id => {
        if (failSave) return false;
        saved.set(id, structuredClone(context.db.characters.find(character => character.id === id)));
        return true;
    }
});
context.window = context;
context.saveData = () => context.saveCharacter(chat.id);

for (const file of [
    'js/generated/notification-policy.js',
    'js/core/ui-and-content-utils.js',
    'js/core/api-and-image-utils.js',
    'js/modules/sticker.js',
    'js/modules/chat-ai/prompt-helpers.js',
    'js/modules/chat-ai/prompt-studio.js',
    'js/modules/chat-ai/private-prompt.js',
    'js/modules/chat-ai/request-and-stream.js',
    'js/modules/chat-ai/response-and-control.js'
]) {
    vm.runInContext(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), context, { filename: file });
}

const collection = context.RoleStickerCollection;
const roundFor = (target = chat) => collection.prepareRound(target, context.getChatRequestHistory(target));
const reply = (text, round = roundFor(), options = {}) =>
    context.handleAiReplyContent(text, chat, chat.id, 'private', false, false, { roleStickerRound: round, ...options });

await context.sendSticker(picture);
const firstId = chat.history[0].id;
assert.equal(roundFor(), null);
assert.doesNotMatch(context.getOnlineOutputFormats(chat), /收藏表情/);
await reply('[收藏表情：' + firstId + ']');
assert.equal(chat.roleStickerCollection, undefined);
assert.equal(chat.history.length, 1);

chat.roleStickerCollectionEnabled = true;
let round = roundFor();
const rule = context.getOnlineLogicRules(chat, 4, round);
assert.match(rule, /✨重要✨ \*\*角色表情包收藏\*\*/);
assert.ok(rule.includes(firstId + '「害羞」（画面：捂脸）'));
assert.match(context.getOnlineOutputFormats(chat, '', '', round), /\[收藏表情：\{本轮消息ID\}\]/);
await reply('<thinking>[收藏表情：' + firstId + ']</thinking>[收藏表情：不存在]', round);
assert.equal(chat.roleStickerCollection, undefined);

failSave = true;
assert.equal(await reply('[收藏表情：' + firstId + ']', round), false);
assert.equal(chat.roleStickerCollection.length, 0);
failSave = false;
await reply('[收藏表情：' + firstId + '][发送收藏表情：' + firstId + '][林青的消息：好可爱]', round);
assert.equal(saved.get(chat.id).roleStickerCollection[0].data, picture.data);
assert.equal(chat.history.filter(message => message.roleStickerName).length, 0);
assert.match(chat.history.at(-1).content, /好可爱/);
assert.equal(roundFor(otherChat), null);

chat.history.push({ ...chat.history[0], id: 'duplicate' });
round = roundFor();
assert.equal(round.candidates.length, 0);
assert.match(context.getOnlineOutputFormats(chat, '', '', round), /\[发送收藏表情：\{收藏编号\}\]/);
await reply('[收藏表情：duplicate][发送收藏表情：' + firstId + ']', round);
assert.equal(chat.roleStickerCollection.length, 1);
assert.equal(chat.history.at(-1).stickerData, picture.data);
await reply('[林青的表情包：害羞]');
assert.equal(chat.history.at(-1).stickerData, otherPicture.data);

chat.history.push({
    id: 'legacy', role: 'user', content: '[小雨发送的表情包：害羞]',
    stickerData: otherPicture.data, timestamp: Date.now()
});
round = roundFor();
assert.equal(round.candidates[0].id, 'legacy');
chat.history.at(-1).isWithdrawn = true;
await reply('[收藏表情：legacy]', round);
assert.equal(chat.roleStickerCollection.length, 1);
delete chat.history.at(-1).isWithdrawn;
await reply('[收藏表情：legacy]', round);
assert.equal(chat.roleStickerCollection.length, 2);
await reply('[发送收藏表情：legacy]');
assert.equal(chat.history.at(-1).stickerData, otherPicture.data);

round = roundFor();
chat.roleStickerCollectionEnabled = false;
const before = chat.history.length;
await reply('[发送收藏表情：legacy]', round);
assert.equal(chat.history.length, before);
assert.equal(chat.roleStickerCollection.length, 2);
chat.roleStickerCollectionEnabled = true;
assert.equal(roundFor().available.length, 2);
chat.activeNodeId = 'offline';
chat.nodes = [{ id: 'offline', type: 'offline' }];
assert.equal(roundFor(), null);

context.db.magicRoom = {
    customPromptEnabled: true, promptEditMode: 'items', customPromptItems: context.PromptStudio.createDefaultItems()
};
context.db.apiSettings = { provider: 'openai', url: 'https://example.test', key: 'test', model: 'test', streamEnabled: false };
otherChat.history.push({ ...chat.history[0], id: 'request-sticker' });
const requests = [];
let modelReply = '[收藏表情：request-sticker]';
context.fetch = async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return new Response(JSON.stringify({ choices: [{ message: { content: modelReply } }] }));
};
const ask = options => context.getAiReply(otherChat.id, 'private', false, false, false, false, { manual: true, ...options });
assert.equal(await ask(), true);
assert.doesNotMatch(requests.at(-1).messages[0].content, /收藏表情/);
assert.equal(otherChat.roleStickerCollection, undefined);

otherChat.roleStickerCollectionEnabled = true;
assert.equal(await ask(), true);
const requestPrompt = requests.at(-1).messages[0].content;
assert.match(requestPrompt, /<logic_rules>[\s\S]*✨重要✨ \*\*角色表情包收藏\*\*/);
assert.match(requestPrompt, /<output_formats>[\s\S]*\[收藏表情：\{本轮消息ID\}\]/);
assert.equal(saved.get(otherChat.id).roleStickerCollection[0].id, 'request-sticker');

modelReply = '[发送收藏表情：request-sticker]';
assert.equal(await ask(), true);
assert.equal(otherChat.history.at(-1).stickerData, picture.data);
assert.match(requests.at(-1).messages[0].content, /\[发送收藏表情：\{收藏编号\}\]/);
const prepared = await ask({ prepareOnly: true });
assert.doesNotMatch(prepared.body.messages[0].content, /收藏表情/);

const fresh = { ...chat.history[0], id: 'background-sticker', stickerData: otherPicture.data,
    parts: [{ type: 'sticker', data: otherPicture.data }] };
otherChat.history.push(fresh);
let queued;
context.OvoServerBackground = {
    active: () => true,
    queuePrepared: async (_chat, request, _signal, features) => { queued = { request, features }; return true; }
};
assert.equal(await ask({ serverBackground: true }), true);
assert.match(queued.request.body.messages[0].content, /background-sticker/);
const snapshot = structuredClone(queued.features.stickerRound);
assert.deepEqual(snapshot.candidates, ['background-sticker']);
assert.doesNotMatch(JSON.stringify(snapshot), /data:image/);
otherChat.activeNodeId = 'later-node';
assert.equal(collection.restoreRound(otherChat, snapshot), null);
delete otherChat.activeNodeId;
const reopened = structuredClone(otherChat);
context.db.characters[1] = reopened;
const syncReply = (text, round, id) => context.handleAiReplyContent(text, reopened, reopened.id, 'private', true, false, {
    roleStickerRound: collection.restoreRound(reopened, round), serverJobId: id
});
await syncReply('[收藏表情：background-sticker][发送收藏表情：request-sticker]', snapshot, 'server_reply_one');
assert.equal(saved.get(reopened.id).roleStickerCollection.at(-1).data, otherPicture.data);
assert.equal(reopened.history.at(-1).stickerData, picture.data);
const nextSnapshot = collection.snapshotRound(roundFor(reopened));
await syncReply('[发送收藏表情：background-sticker]', nextSnapshot, 'server_reply_two');
assert.equal(reopened.history.at(-1).stickerData, otherPicture.data);
assert.equal(reopened.history.at(-1).replyRequestId, 'server_reply_two');

console.log('Role sticker collection passed: turn scope, disabled and offline modes, hidden controls, same-name images, de-duplication and failed saves.');
