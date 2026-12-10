import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const moduleSource = name => fs.readFileSync(new URL(name, root), 'utf8');
const chatId = 'old-chat';
const makeHistory = count => Array.from({ length: count }, (_, index) => ({
    id: 'message-' + index,
    role: index % 2 ? 'assistant' : 'user',
    content: 'message-' + index + '.',
    timestamp: 1000 + index
}));

function setup(shared = {}) {
    const chat = {
        id: chatId,
        realName: 'Lin',
        myName: 'Qing',
        history: makeHistory(30),
        autoJournalEnabled: true,
        autoJournalInterval: 10,
        memoryTables: { autoUpdateEnabled: true, autoUpdateInterval: 10, boundTemplateIds: ['test'] }
    };
    const timers = new Map();
    const calls = [];
    let nextTimer = 0;
    const save = async () => { shared.record = structuredClone(chat); return true; };
    const db = {
        characters: [chat],
        groups: [],
        apiSettings: { provider: 'newapi', url: 'https://api.test', key: 'fixture', model: 'fixture' },
        memoryTableTemplates: [{ id: 'test', name: 'Test template', tables: [{ id: 'table', name: 'Test table', columns: [] }] }]
    };
    const context = vm.createContext({
        console, db, Date, currentChatId: chatId, currentChatType: 'private', isGenerating: false, navigator: { locks: shared.locks },
        document: { getElementById: () => null, addEventListener() {} },
        setTimeout: callback => { timers.set(++nextTimer, callback); return nextTimer; },
        clearTimeout: timer => timers.delete(timer),
        showToast() {}, showApiError(error) { throw error; },
        renderChatList() {}, refreshCharacterList() {},
        saveData: save, saveCharacter: save,
        dexieDB: { characters: { get: async () => shared.record && structuredClone(shared.record), put: save } },
        getAiReply: async (...args) => { calls.push({ scope: args[6]?.backgroundReason }); return true; },
        DOMParser: class {
            parseFromString(xml) {
                assert.equal(xml, '<root><memory_updates></memory_updates></root>');
                return { querySelector: () => null, querySelectorAll: () => [] };
            }
        }
    });
    context.window = context;
    for (const name of ['js/core/ui-and-content-utils.js', 'js/modules/reminder.js', 'js/modules/journal/automatic-journal.js', 'js/modules/memory_table.js']) {
        vm.runInContext(moduleSource(name), context, { filename: name });
    }
    context.autoJournalRetryTimers = {};
    context.autoJournalActiveTasks = new Map();
    context.getApiConfigForFeature = (_feature, config) => config;
    context.fetchAiResponse = async (_config, body, _headers, _endpoint, _stream, options) => {
        calls.push({ scope: options.requestMeta.scope, prompt: body.messages[0].content, roundId: options.requestMeta.roundId });
        return '<memory_updates></memory_updates>';
    };
    context.generateJournal = async (start, end, _include, _silent, _node, options) => {
        calls.push({ scope: 'journal', start, end, roundId: options.requestRoundId });
        const rangeStartMessage = chat.history[start - 1];
        const rangeEndMessage = chat.history[end - 1];
        return {
            rangeEndMessage,
            journal: { id: 'journal-' + end, range: { start, end, startMessageId: rangeStartMessage.id, endMessageId: rangeEndMessage.id } }
        };
    };
    return { chat, context, calls, timers, save };
}

{
    const { chat, context, calls, timers } = setup();
    chat.showReminderMsg = false;
    chat.charReminderEnabled = false;
    const date = context.formatDateStr(new Date());
    const due = id => ({ id, date, time: '00:00', type: 'remindChar', title: 'Test reminder' });
    chat.reminders = ['a', 'b', 'c'].map(due);
    context.checkReminders();
    assert.equal(calls.length, 0);
    assert.equal(timers.size, 0, 'imported reminders cannot schedule paid replies with the feature off');
    assert.equal(chat.reminders.every(reminder => reminder.triggered), true);

    chat.charReminderEnabled = true;
    chat.reminders.push(due('d'));
    context.checkReminders();
    assert.equal(timers.size, 1);
    chat.charReminderEnabled = false;
    [...timers.values()][0]();
    assert.equal(calls.length, 0, 'turning off reminders before the timer runs prevents the request');

    timers.clear();
    chat.charReminderEnabled = true;
    chat.reminders.push(due('e'));
    context.checkReminders();
    [...timers.values()][0]();
    assert.deepEqual(calls, [{ scope: 'reminder' }]);
}

{
    const { chat, context, calls, timers } = setup();
    chat.autoJournalEnabled = false;
    chat.autoJournalPending = true;
    await context.flushPendingAutoJournal(chat.id);
    assert.equal(calls.length, 0);
    assert.equal(chat.autoJournalPending, false);

    chat.autoJournalEnabled = true;
    context.isGenerating = true;
    await context.checkAndTriggerAutoJournal(chat, 'round-before-disable');
    const pending = [...timers.values()][0];
    await context.applyAutoJournalToggleDecision(chat, false);
    assert.equal(timers.size, 0);
    context.isGenerating = false;
    pending();
    assert.equal(calls.length, 0, 'an old timer cannot resume a stopped journal job');

    chat.autoJournalEnabled = true;
    const generate = context.generateJournal;
    context.generateJournal = async (...args) => {
        const result = await generate(...args);
        chat.autoJournalEnabled = false;
        return result;
    };
    await context.checkAndTriggerAutoJournal(chat, 'round-journal');
    assert.deepEqual(calls, [{ scope: 'journal', start: 1, end: 10, roundId: 'round-journal' }]);
    assert.equal(chat.lastSummarizedMsgId, 'message-9');

    // A restored cursor can lag behind an already recorded batch.
    delete chat.lastSummarizedMsgId;
    delete chat.lastSummarizedMsgTimestamp;
    delete chat.lastAutoJournalIndex;
    chat.autoJournalEnabled = true;
    chat.history = chat.history.slice(0, 10);
    await context.checkAndTriggerAutoJournal(chat, 'round-restored');
    assert.equal(calls.length, 1);
}

{
    const { chat, context, calls, save } = setup();
    const firstSave = Promise.withResolvers();
    const resume = Promise.withResolvers();
    context.saveCharacter = async () => {
        if (chat.memoryTables.lastUpdateMsgId === 'message-9') {
            firstSave.resolve();
            await resume.promise;
        }
        return save();
    };
    const running = context.checkAndTriggerAutoTableUpdate(chat, 'round-table');
    await firstSave.promise;
    assert.equal(chat.memoryTables.autoUpdateState, 'running');
    await context.checkAndTriggerAutoTableUpdate(chat, 'overlapping-round');
    assert.equal(calls.length, 1, 'the next batch remains claimed while the current batch is saved');
    chat.memoryTables.autoUpdateEnabled = false;
    resume.resolve();
    await running;
    assert.equal(calls.length, 1, 'disabling during a batch prevents subsequent batches');
    assert.equal(calls[0].scope, 'memoryTable');
    assert.equal(calls[0].roundId, 'round-table');
    assert.equal(chat.memoryTables.lastUpdateMsgId, 'message-9');
    assert.equal(chat.memoryTables.autoUpdateState, 'idle');

    chat.memoryTables.autoUpdateEnabled = true;
    await context.checkAndTriggerAutoTableUpdate(chat, 'round-next');
    assert.equal(calls.length, 3, 're-enabling continues from the next batch');
    assert.equal(new Set(calls.map(call => call.prompt)).size, 3);
    assert.equal(chat.memoryTables.lastUpdateMsgId, 'message-29');
}

for (const scope of ['journal', 'memoryTable']) {
    const held = new Set();
    const shared = {
        locks: {
            async request(name, { ifAvailable }, action) {
                assert.equal(ifAvailable, true);
                if (held.has(name)) return action(null);
                held.add(name);
                try { return await action({ name }); }
                finally { held.delete(name); }
            }
        }
    };
    const first = setup(shared);
    const second = setup(shared);
    const enter = scope === 'journal' ? 'checkAndTriggerAutoJournal' : 'checkAndTriggerAutoTableUpdate';
    const send = scope === 'journal' ? 'generateJournal' : 'fetchAiResponse';
    const original = first.context[send];
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    first.context[send] = async (...args) => {
        const answer = await original(...args);
        started.resolve();
        await resume.promise;
        return answer;
    };
    const running = first.context[enter](first.chat);
    await started.promise;
    await second.context[enter](second.chat);
    assert.equal(second.calls.length, 0);
    resume.resolve();
    await running;
    assert.equal(first.calls.length, 3);
    await second.context[enter](second.chat);
    assert.equal(second.calls.length, 0, 'a stale tab must read the saved cursor before sending');
}

console.log('Chat extra request tests passed: restored reminders, pending journal, batch cancellation, overlap, and request labels.');
