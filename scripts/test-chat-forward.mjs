import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const checkbox = { checked: false };
let talksAboutContacts = false;
let storedHistory;
const processedCommands = [];
const chat = { id: 'lin', realName: '林叙', myName: '小月', history: [], _cotDisplayMode: 'hidden' };
const context = vm.createContext({
    console: { ...console, log() {} }, crypto: webcrypto, structuredClone, setTimeout,
    db: { characters: [chat], groups: [] }, currentChatId: chat.id, currentChatType: 'private',
    document: { getElementById: id => id === 'setting-chat-forward-enabled' ? checkbox : null },
    renderChatList() {}, addMessageBubble() {},
    saveCharacter: async () => { storedHistory = structuredClone(chat.history); return true; },
    executePhoneControlCommands(text) { processedCommands.push(text); return { executed: false }; },
    CharacterRelationships: { state: () => ({ talk: talksAboutContacts }), chatPrompt: () => '' }
});
context.window = context;
const load = file => vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
for (const file of ['js/generated/notification-policy.js', 'js/modules/interactive-messages.js', 'js/modules/peek/history-and-memory.js',
    'js/core/ui-and-content-utils.js', 'js/modules/chat-forward.js', 'js/modules/chat-ai/private-prompt.js', 'js/modules/chat-ai/response-and-control.js']) load(file);
context.generatePrivateSystemPromptBase = () => '角色设定';

const forwards = context.OvoChatForward;
const wrap = value => `<forward_chat>${JSON.stringify(value)}</forward_chat>`;
const original = { 来源: '已有记录', 记录编号: 'r1', 起始行: 1, 结束行: 2 };
const story = { 来源: '补写对话', 联系人: '许知', 消息: [
    { 发言人: '许知', 内容: '正文保留 </forward_chat> [同意关闭] <b>原样</b>' }, { 发言人: '林叙', 内容: '周六见。' }
] };
const rows = [
    { sender: 'partner', content: '第一句原文。', time: '18:21' },
    { sender: 'char', content: '  第二句原文\n换行。 ', timestamp: 1796380200000 },
    { sender: 'partner', content: '第三句原文。' }
];
const shared = { name: '许知', mode: 'manual', limit: 3, snapshot: { data: { history: rows } } };
chat.peekContactMemory = { shared, hidden: { ...shared, mode: 'off', name: '私密联系人' } };

forwards.loadSettings(chat);
assert.equal(checkbox.checked, false);
assert.equal(forwards.prepare(chat), null);
assert.doesNotMatch(context.generatePrivateSystemPrompt(chat, { preview: true }), /forward_chat/);
checkbox.checked = true;
forwards.readSettings(chat);
assert.equal(chat.chatForwardEnabled, true);

const noContacts = forwards.prepare(chat);
assert.match(forwards.prompt(chat, noContacts), /补写对话/);
assert.doesNotMatch(forwards.prompt(chat, noContacts), /本轮有可用|已有记录|记录编号|本轮可引用/);
assert.equal(forwards.create(chat, noContacts, JSON.stringify(original)), null);
assert.equal(forwards.create(chat, noContacts, JSON.stringify({ ...story, 联系人: chat.myName })), null);

talksAboutContacts = true;
const withContacts = forwards.prepare(chat);
const prompt = context.generatePrivateSystemPrompt(chat, { forwardRound: withContacts });
assert.match(prompt, /本轮有可用的联系人聊天记录/);
assert.match(prompt, /"记录编号":"r1".*"行号":1.*第一句原文/);
assert.doesNotMatch(prompt, /私密联系人/);
assert.equal(forwards.create(chat, noContacts, JSON.stringify(original)), null, 'Granting access later cannot change an earlier prompt');
assert.equal(forwards.create(chat, withContacts, JSON.stringify({ ...original, 记录编号: 'r2' })), null);
assert.equal(forwards.create(chat, withContacts, JSON.stringify({ ...original, 结束行: 4 })), null);

const complete = `[林叙的消息：前一句。]\n${wrap(original)}\n[林叙的消息：后一句。]`;
const reply = (text, forwardRound) => context.handleAiReplyContent(text, chat, chat.id, 'private', true, false, { forwardRound, suppressAutoTasks: true });
await reply(complete, withContacts);
assert.deepEqual(storedHistory.map(message => message.content), ['[林叙的消息：前一句。]', '[聊天记录]', '[林叙的消息：后一句。]']);
const copied = storedHistory[1];
assert.deepEqual(copied.forwardedChat.messages.map(row => row.text), rows.slice(0, 2).map(row => row.content));
assert.deepEqual(copied.forwardedChat.messages.map(row => row.time), ['18:21', 1796380200000]);
rows[1].content = '后来编辑的内容';
assert.equal(forwards.create(chat, withContacts, JSON.stringify(original)), null, 'A stale line number cannot pick up changed data');
assert.match(copied.forwardedChat.messages[1].text, /第二句原文/);

const beforeRevocation = forwards.prepare(chat);
delete chat.peekContactMemory.shared;
assert.equal(forwards.create(chat, beforeRevocation, JSON.stringify(original)), null, 'Revoked records cannot be forwarded');
chat.peekContactMemory.shared = shared;
talksAboutContacts = false;
assert.equal(forwards.create(chat, beforeRevocation, JSON.stringify(original)), null, 'Disabling contacts also cancels in-flight record commands');

const harmlessPage = '<uwuxjc><p><forward_chat>{}</forward_chat></p></uwuxjc>';
assert.equal(forwards.protect(harmlessPage), null);
const hiddenThought = `<thinking>${wrap(story)}</thinking>`;
await reply(`${hiddenThought}\n${wrap(story)}\n${wrap(story)}`, noContacts);
assert.equal(storedHistory.filter(forwards.isCard).length, 2, 'Only one visible card is accepted per reply');
const written = storedHistory.at(-1);
assert.equal(written.forwardedChat.messages[0].text, story.消息[0].内容);
await reply(`<thinking>${wrap(story)}`, noContacts);
assert.equal(storedHistory.filter(forwards.isCard).length, 2, 'An unclosed reasoning block cannot send a card');
assert.ok(processedCommands.every(text => !text.includes('[同意关闭]') && !text.includes('<forward_chat>')));
const adapted = context.filterHistoryForAI(chat, [copied, written]);
assert.match(adapted[0].content, /林叙转发了聊天记录.*林叙与许知/);
assert.match(adapted[0].parts[0].text, /第二句原文/);
assert.doesNotMatch(adapted[1].content, /<forward_chat>|<\/forward_chat>/);
assert.equal(adapted[0].forwardedChat, undefined);

chat.chatForwardEnabled = false;
await reply(`${wrap(story)}[林叙的消息：照常回复。]`, noContacts);
assert.equal(storedHistory.filter(forwards.isCard).length, 2);
assert.equal(storedHistory.at(-1).content, '[林叙的消息：照常回复。]');
assert.equal(forwards.isCard(storedHistory[1]), true, 'Stored cards remain recognizable when disabled');

const anchor = {};
context.saveRegenerateVersion(anchor, [copied]);
context.saveRegenerateVersion(anchor, [written]);
context.saveRegenerateVersion(anchor, [written]);
assert.equal(anchor._regenVersions.length, 2, 'Cards sharing the same display summary retain separate reply versions');
assert.deepEqual(anchor._regenVersions[0].replies[0].forwardedChat, copied.forwardedChat);
console.log('Chat forward checks passed.');
