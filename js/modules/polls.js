// Native chat polls. Cards and votes stay local; only concise, visibility-safe summaries enter requests.
(function () {
    'use strict';
    const USER = 'user_me', MAX_OPTIONS = 8, MAX_ACTIVE = 3;
    const queues = new Map(), drafts = new Map();
    let overlay = null, editor = null, lastFocus = null, initialized = false, expiryTimer = null;
    const copy = value => JSON.parse(JSON.stringify(value));
    const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
    const clean = (value, limit) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const uid = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const notice = text => { if (typeof showToast === 'function') showToast(text); };
    const getChat = (id, type) => (type === 'group' ? db.groups : db.characters)?.find(chat => chat.id === id);
    const current = () => typeof currentChatId === 'undefined' ? null : getChat(currentChatId, currentChatType);
    const typeOf = chat => {
        if (db.characters?.some(item => item === chat || item.id === chat.id)) return 'private';
        if (db.groups?.some(item => item === chat || item.id === chat.id)) return 'group';
        return Array.isArray(chat.members) ? 'group' : 'private';
    };
    const isPoll = message => message?.type === 'poll' && message.poll?.version === 1;
    const isNotice = message => message?.type === 'poll_notice' && !!message.pollNotice?.pollId;
    const inScope = (chat, message) => (!message.poll.chatId || message.poll.chatId === chat.id) && (!message.poll.chatType || message.poll.chatType === typeOf(chat));
    const eligibleMessage = (chat, message) => isPoll(message) && inScope(chat, message) && !message.isWithdrawn && !message.isContextDisabled && !message.excludeFromContext && (chat.activeNodeId ? message.nodeId === chat.activeNodeId : !message.nodeId);
    const findPoll = (chat, id) => (chat.history || []).find(message => isPoll(message) && message.id === id && !message.isWithdrawn);
    const modeName = poll => ({ normal: '常规投票', match: '默契投票', award: '群内颁奖' }[poll.mode] || '投票');

    const realName = (...values) => values.map(value => clean(value, 100)).find(value => value &&
        !/^(?:(?:你|您|我|他|她|它|ta)(?:们)?|自己|本人|(?:当前)?(?:用户|角色)|用户角色|user|user_me|ai|玩家|对方|群成员|未设置姓名的参与者)$/iu.test(value)) || '';
    function userName(chat, type) {
        const bound = (db.myPersonaPresets || []).filter(preset => own(preset.bindings, chat.id));
        return realName(type === 'group' ? chat.me?.realName : chat.myName, bound.length === 1 ? bound[0].name : '', type === 'group' ? chat.me?.nickname : '', chat.source === 'forum' ? db.forumUserProfile?.username : '');
    }
    function narrationName(chat, poll, id) {
        const person = poll.participants.find(person => person.id === id);
        const member = poll.chatType === 'group' || typeOf(chat) === 'group' ? chat.members?.find(member => member.id === id) : id === chat.id ? chat : null;
        return realName(person?.realName, id === USER ? userName(chat, poll.chatType || typeOf(chat)) : realName(member?.realName, member?.name));
    }

    function participants(chat, type) {
        const me = { id: USER, name: type === 'group' ? chat.me?.nickname || '我' : chat.myName || '我', realName: userName(chat, type), avatar: type === 'group' ? chat.me?.avatar : chat.myAvatar };
        const members = type === 'group' ? (chat.members || []).map(m => ({ id: m.id, name: m.groupNickname || m.realName || '群成员', realName: realName(m.realName), aiName: m.realName || m.groupNickname, avatar: m.avatar }))
            : [{ id: chat.id, name: chat.remarkName || chat.realName || chat.name || '角色', realName: realName(chat.realName, chat.name), aiName: chat.realName || chat.name || '角色', avatar: chat.avatar }];
        return [me, ...members].filter((p, index, list) => p.id && list.findIndex(other => other.id === p.id) === index);
    }
    const voted = poll => Object.keys(poll.votes).filter(id => poll.participants.some(p => p.id === id) && poll.votes[id]?.length);
    const complete = poll => poll.participants.length > 0 && voted(poll).length === poll.participants.length;
    const sealed = poll => poll.mode === 'match' && poll.status !== 'closed';
    const optionText = (poll, ids) => (ids || []).map(id => poll.options.find(o => o.id === id)?.text).filter(Boolean).join('、');
    const counts = poll => poll.options.map(option => voted(poll).filter(id => poll.votes[id].includes(option.id)).length);
    const expired = poll => !!poll.endsAt && Date.now() >= poll.endsAt;
    const closed = poll => poll.status === 'closed' || expired(poll);
    const readyLabel = '答案已全部提交，可以揭晓';

    function sealedProgress(submitted, total) {
        return submitted === total && total > 0
            ? readyLabel
            : `已收到 ${submitted} 份答案，还差 ${total - submitted} 人提交`;
    }
    function participationLabel(poll) {
        return `已投票 ${voted(poll).length} 人 · 共 ${poll.participants.length} 人`;
    }
    function namedChoices(chat, poll) {
        return voted(poll).flatMap(id => {
            const name = narrationName(chat, poll, id);
            return name ? [`${name}选择「${optionText(poll, poll.votes[id])}」`] : [];
        });
    }
    function namedVoteAction(title, event, visibility) {
        return visibility === 'sealed' ? `已提交${title}的默契答案` : `在${title}中${event === 'change' ? '将选择改为' : '选择了'}`;
    }
    function voteLead(title, name, event, visibility) {
        if (name) return name + namedVoteAction(title, event, visibility);
        if (visibility === 'sealed') return `${title}收到一份默契答案`;
        return `${title}${event === 'change' ? '收到改投选票，改为' : '收到一票'}`;
    }

    function summary(message) {
        if (!isPoll(message)) return null;
        const p = message.poll;
        const hidden = sealed(p) && !closed(p);
        const status = closed(p) ? '已结束' : hidden && complete(p) ? '待揭晓' : '进行中';
        const progress = hidden ? sealedProgress(voted(p).length, p.participants.length) : participationLabel(p);
        let text = `[${modeName(p)}：${p.question}；${status}；${progress}`;
        if (hidden) return `${text}；答案封存]`;
        text += `；${p.options.map((o, i) => `${o.text} ${counts(p)[i]}票`).join('，')}`;
        const chat = getChat(p.chatId, p.chatType) || { id: p.chatId };
        const choices = p.anonymous ? [] : namedChoices(chat, p);
        if (choices.length) text += `；${choices.join('，')}`;
        return `${text}]`;
    }
    function sync(message) {
        message.content = summary(message);
        message.parts = [{ type: 'text', text: message.content }];
    }
    function recordNotice(chat, message, event, actorId) {
        const p = message.poll, actorName = narrationName(chat, p, actorId);
        const title = `投票「${p.question}」`;
        const visibility = sealed(p) && !closed(p) ? 'sealed' : p.anonymous ? 'anonymous' : 'public';
        let text;
        if (event === 'reveal') text = actorName ? `${actorName}已揭晓${title}。` : `${title}已揭晓。`;
        else if (event === 'close') text = expired(p) ? `${title}已到期结束。` : p.anonymous || !actorName ? `${title}已结束。` : `${actorName}结束了${title}。`;
        else if (visibility === 'sealed') text = `${voteLead(title, actorName, event, visibility)}，答案已封存。${sealedProgress(voted(p).length, p.participants.length)}。`;
        else if (p.anonymous) text = `${title}${event === 'change' ? '收到一张更新的匿名选票' : '收到一张匿名选票'}。`;
        else text = `${voteLead(title, actorName, event, visibility)}「${optionText(p, p.votes[actorId])}」。`;
        if (visibility !== 'sealed') {
            if (closed(p) && !p.anonymous) {
                const choices = namedChoices(chat, p);
                if (choices.length) text += `${event === 'reveal' ? '' : '最终选择：'}${choices.join('；')}。`;
            }
            text += `${closed(p) && event !== 'close' && event !== 'reveal' ? '投票已结束。' : ''}${closed(p) ? '最终' : '当前'}票数：${p.options.map((option, i) => `${option.text} ${counts(p)[i]}票`).join('，')}。`;
        }
        const record = { id: uid('poll_notice'), type: 'poll_notice', role: 'system', senderId: actorId, timestamp: Date.now(), content: `[投票旁白：${text}]`, pollNotice: { pollId: message.id, event, actorId, visibility }, parts: [] };
        record.parts = [{ type: 'text', text: record.content }];
        if (message.nodeId) record.nodeId = message.nodeId;
        chat.history.push(record);
        return record;
    }
    function contextHistory(chat, history) {
        const seen = new Set();
        return [...(history || [])].reverse().filter(message => {
            if (isPoll(message)) return inScope(chat, message);
            if (!isNotice(message)) return true;
            const parent = findPoll(chat, message.pollNotice.pollId);
            if (!parent || !eligibleMessage(chat, parent) || message.isWithdrawn || message.isContextDisabled || message.excludeFromContext || seen.has(parent.id)) return false;
            seen.add(parent.id);
            return true;
        }).reverse();
    }
    function contextText(message, chat) {
        if (isPoll(message)) return summary(message);
        if (!isNotice(message)) return null;
        const parent = findPoll(chat, message.pollNotice.pollId);
        if (!parent || !inScope(chat, parent)) return '';
        // Re-check visibility after reply regeneration/version restoration too.
        if (parent.poll.anonymous && message.pollNotice.visibility !== 'anonymous' || sealed(parent.poll) && !closed(parent.poll) && message.pollNotice.visibility !== 'sealed') return `[投票旁白：${summary(parent).slice(1, -1)}]`;
        // Upgrade legacy display names without rebuilding historical choices from today's ballot.
        let text = message.content;
        if (!parent.poll.anonymous && message.pollNotice.visibility !== 'anonymous') {
            const { event, actorId, visibility } = message.pollNotice;
            const actorName = narrationName(chat, parent.poll, actorId);
            const title = `投票「${parent.poll.question}」`;
            const prefix = '[投票旁白：';
            const finalChoicesMarker = '。最终选择：';
            let choicesStart = -1;
            if (['vote', 'change'].includes(event)) {
                const oldLead = namedVoteAction(title, event, visibility);
                const lead = voteLead(title, actorName, event, visibility);
                const start = text.indexOf(oldLead, prefix.length);
                if (start >= prefix.length && !text.startsWith(prefix + lead)) {
                    text = prefix + lead + text.slice(start + oldLead.length);
                }
            }
            if (event === 'reveal' || event === 'close' && !expired(parent.poll)) {
                const action = event === 'reveal' ? '已揭晓' : '结束了';
                const eventLead = `${title}${event === 'reveal' ? '已揭晓' : '已结束'}。`;
                const namedLead = `${action}${title}。`;
                const lead = actorName ? `${actorName}${namedLead}` : eventLead;
                const start = text.indexOf(namedLead, prefix.length);
                if (text.startsWith(prefix + eventLead)) text = prefix + lead + text.slice(prefix.length + eventLead.length);
                else if (start >= prefix.length) text = prefix + lead + text.slice(start + namedLead.length);
                if (event === 'reveal' && text.startsWith(prefix + lead)) choicesStart = prefix.length + lead.length;
            }
            if (event !== 'reveal') {
                choicesStart = text.indexOf(finalChoicesMarker);
                if (choicesStart >= 0) choicesStart += finalChoicesMarker.length;
            }
            if (choicesStart >= 0) {
                let results = text.slice(choicesStart);
                for (const person of parent.poll.participants) {
                    const old = String(person.name || ''), name = narrationName(chat, parent.poll, person.id);
                    if (!old || old === name) continue;
                    const oldLead = `${old}选择「`, lead = name ? `${name}选择「` : '选项「';
                    if (results.startsWith(oldLead)) results = lead + results.slice(oldLead.length);
                    results = results.split(`」；${oldLead}`).join(`」；${lead}`);
                }
                text = text.slice(0, choicesStart) + results;
            }
        }
        if (message.pollNotice.visibility === 'sealed') {
            text = text.replace(/(，答案已封存。)(\d+)\/(\d+) 已提交(?:，可以揭晓)?。\]$/, (_, lead, submitted, total) =>
                `${lead}${sealedProgress(Number(submitted), Number(total))}。]`);
        }
        return text;
    }
    function activePolls(chat) {
        return (chat.history || []).filter(m => eligibleMessage(chat, m) && !closed(m.poll) && !(sealed(m.poll) && complete(m.poll))).slice(-MAX_ACTIVE);
    }
    function create(chat, type, actorId, input = {}, source = 'user') {
        if (chat.pollEnabled !== true) throw new Error('请先在聊天拓展中开启投票互动');
        if (typeOf(chat) !== type) throw new Error('单聊和群聊的投票不能混用');
        const people = participants(chat, type), actor = people.find(p => p.id === actorId);
        if (!actor || (source === 'ai' && (actorId === USER || chat.pollAllowCharacterInitiated !== true))) throw new Error('当前角色不能发起投票');
        if (activePolls(chat).length >= MAX_ACTIVE) throw new Error('最多同时进行 3 个投票，请先结束一个');
        const question = clean(input.question, 60), rawOptions = input.options;
        if (!question || !Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > MAX_OPTIONS) throw new Error('请填写问题和 2～8 个选项');
        const texts = rawOptions.map(o => clean(typeof o === 'string' ? o : o?.text, 40));
        if (texts.some(text => !text) || new Set(texts).size !== texts.length) throw new Error('选项不能为空或重复');
        const mode = ['normal', 'match', 'award'].includes(input.mode) ? input.mode : 'normal';
        if (mode === 'award' && type !== 'group') throw new Error('群内颁奖仅在群聊中可用');
        const invited = type === 'private' ? people : Array.isArray(input.participantIds) ? people.filter(p => input.participantIds.includes(p.id)) : people;
        if (!invited.length || (mode === 'match' && invited.length < 2)) throw new Error('请至少选择' + (mode === 'match' ? '两位参与者' : '一位参与者'));
        const multiple = mode !== 'match' && input.multiple === true;
        const poll = {
            version: 1, chatId: chat.id, chatType: type, mode, question, options: texts.map((text, i) => ({ id: `o${i + 1}`, text })), creatorId: actorId,
            participants: invited, multiple, maxChoices: multiple ? Math.max(2, Math.min(texts.length, Number(input.maxChoices) || 2)) : 1,
            anonymous: type === 'group' && mode !== 'match' && input.anonymous === true, allowChange: mode !== 'match' && input.allowChange !== false,
            closeMode: input.closeMode === 'all' ? 'all' : 'manual', status: 'open', votes: {},
            endsAt: [3600000, 86400000].includes(input.duration) && mode !== 'match' ? Date.now() + input.duration : null
        };
        const message = { id: uid('poll'), type: 'poll', role: actorId === USER ? 'user' : 'assistant', senderId: actorId, timestamp: Date.now(), poll, source };
        if (chat.activeNodeId) message.nodeId = chat.activeNodeId;
        sync(message);
        (chat.history ||= []).push(message);
        return message;
    }
    function vote(chat, id, actorId, choices) {
        const message = findPoll(chat, id), poll = message?.poll;
        if (chat.pollEnabled !== true || !poll || !eligibleMessage(chat, message)) throw new Error('这个投票当前不可参与');
        if (closed(poll)) throw new Error('投票已结束');
        if (!poll.participants.some(p => p.id === actorId) || !participants(chat, typeOf(chat)).some(p => p.id === actorId)) throw new Error('你不在本次投票的参与名单中');
        if (!Array.isArray(choices) || choices.some(id => typeof id !== 'string')) throw new Error('投票选项无效');
        const ids = [...new Set(choices)];
        if (ids.length < 1 || ids.length > poll.maxChoices || ids.some(id => !poll.options.some(o => o.id === id))) throw new Error(`请选择 1～${poll.maxChoices} 个有效选项`);
        const previous = poll.votes[actorId];
        if (previous && previous.length === ids.length && previous.every(id => ids.includes(id))) return false;
        if (previous && !poll.allowChange) throw new Error(poll.mode === 'match' ? '答案已封存，不能修改' : '本次投票不允许改票');
        poll.votes[actorId] = ids;
        if (poll.mode !== 'match' && poll.closeMode === 'all' && complete(poll)) { poll.status = 'closed'; poll.closedAt = Date.now(); }
        sync(message);
        recordNotice(chat, message, previous ? 'change' : 'vote', actorId);
        return true;
    }
    function end(chat, id, actorId) {
        const message = findPoll(chat, id), p = message?.poll;
        if (chat.pollEnabled !== true || !p || !eligibleMessage(chat, message)) throw new Error('这个投票当前不可操作');
        if (closed(p)) return false;
        if (p.mode === 'match' ? !complete(p) || actorId !== USER && !p.participants.some(person => person.id === actorId) : actorId !== USER && p.creatorId !== actorId) throw new Error(p.mode === 'match' ? '所有人提交答案后才可揭晓' : '角色只能结束自己发起的投票');
        p.status = 'closed'; p.closedAt = Date.now(); sync(message);
        recordNotice(chat, message, p.mode === 'match' ? 'reveal' : 'close', actorId);
        return true;
    }
    async function persist(chat, type) {
        const result = type === 'group' ? await saveGroup(chat.id) : await saveCharacter(chat.id);
        if (result === false) throw new Error('保存失败，操作未生效，请重试');
    }
    async function settleExpired(chat, type) {
        if (chat.pollEnabled !== true) return;
        const pending = (chat.history || []).filter(message => eligibleMessage(chat, message) && message.poll.status === 'open' && expired(message.poll));
        if (!pending.length) return;
        await transaction(chat, type, () => {
            for (const message of pending) if (message.poll.status === 'open' && expired(message.poll)) {
                message.poll.status = 'closed'; message.poll.closedAt = message.poll.endsAt;
                sync(message); recordNotice(chat, message, 'close', message.poll.creatorId);
            }
        });
        refresh(chat, type);
    }
    // Serialize poll writes. Failed saves restore only poll records, preserving concurrent ordinary replies.
    async function transaction(chat, type, mutate) {
        const key = `${type}:${chat.id}`, previous = queues.get(key) || Promise.resolve();
        const job = previous.catch(() => {}).then(async () => {
            const original = (chat.history || []).filter(isPoll).map(message => [message, copy(message)]);
            const ids = new Set((chat.history || []).map(m => m.id));
            try { const result = mutate(); await persist(chat, type); return result; }
            catch (error) {
                for (let i = (chat.history || []).length - 1; i >= 0; i--) if (!ids.has(chat.history[i].id) && (isPoll(chat.history[i]) || isNotice(chat.history[i]) || chat.history[i].type === 'poll_action')) chat.history.splice(i, 1);
                original.forEach(([message, snapshot]) => { for (const key of Object.keys(message)) delete message[key]; Object.assign(message, snapshot); });
                throw error;
            }
        });
        queues.set(key, job);
        try { return await job; } finally { if (queues.get(key) === job) queues.delete(key); }
    }
    function resolveActor(chat, type, name, memberId) {
        const people = participants(chat, type).filter(p => p.id !== USER);
        const named = people.filter(p => [p.id, p.name, p.aiName].includes(name));
        if (memberId) return named.length === 1 && named[0].id === memberId ? memberId : null;
        return named.length === 1 ? named[0].id : null;
    }
    function audit(chat, message, actorId, before) {
        const record = { id: uid('poll_action'), type: 'poll_action', role: 'assistant', senderId: actorId, timestamp: Date.now(), hiddenFromDisplay: true, excludeFromContext: true, isContextDisabled: true, content: '[投票操作]', parts: [{ type: 'text', text: '[投票操作]' }], pollAction: { pollId: message.id, actorId, before, after: copy(message.poll) } };
        const narration = chat.history.at(-1);
        if (isNotice(narration) && narration.pollNotice.pollId === message.id && narration.pollNotice.actorId === actorId) record.pollAction.notice = copy(narration);
        chat.history.push(record); return record;
    }
    async function consumeAiCommands(text, chat, type, options = {}) {
        const commands = [];
        const complete = /<poll-action\b[^>\r\n]*>((?:(?!<\/?poll-action\b|^[ \t]*\[[^\[\]\r\n]+[：:])[\s\S])*?)<\/poll-action>/gim;
        const unclosed = /<poll-action(?=[\s>]|$)(?:[^<>{}\[\]\r\n]*>)?(?:(?!\[(?![\s"{\[])[^\[\]\r\n"{}]+[：:])[^\r\n<])*(?:\r?\n[ \t]*(?!\[(?![\s"{\[])[^\[\]\r\n"{}]+[：:])(?=["'{\[\]},]|[\w-]+[ \t]*:)[^\r\n<]*)*/gi;
        const unopened = /(?:\{\s*"(?:action|actor|pollId|question)"\s*:[^{}<>]*\}\s*)?<\/poll-action(?=[\s>]|$)[ \t]*>?/gim;
        const cleaned = String(text || '').replace(complete, (_, body) => {
            if (commands.length < 20 && body.length <= 5000) {
                try { commands.push(JSON.parse(body)); } catch (_) { /* Invalid commands are discarded. */ }
            }
            return '';
        }).replace(unclosed, '').replace(unopened, '').replace(/\n{3,}/g, '\n\n').trim();
        if (!commands.length || chat.pollEnabled !== true) return { cleaned, messages: [], ok: true };
        const messages = [];
        try {
            await transaction(chat, type, () => {
                let created = false;
                for (const command of commands) {
                    if (options.shouldStop?.()) break;
                    if (!command || typeof command !== 'object') continue;
                    const actorId = resolveActor(chat, type, command.actor, options.memberId);
                    if (!actorId) continue;
                    try {
                        if (command.action === 'create' && !created) {
                            messages.push(create(chat, type, actorId, command, 'ai')); created = true;
                        } else if (command.action === 'vote' || command.action === 'close') {
                            const message = findPoll(chat, command.pollId);
                            if (!message) continue;
                            const before = copy(message.poll);
                            const changed = command.action === 'vote' ? vote(chat, message.id, actorId, command.choices) : end(chat, message.id, actorId);
                            if (changed) messages.push(audit(chat, message, actorId, before));
                        }
                    } catch (_) { /* Invalid ids, unauthorized actors and closed polls cannot mutate state. */ }
                }
            });
            refresh(chat, type);
            return { cleaned, messages, ok: true };
        } catch (error) { notice(error.message); return { cleaned, messages: [], ok: false }; }
    }
    function undoActions(chat, removed) {
        for (const record of [...removed].reverse()) {
            const action = record.pollAction, message = action && findPoll(chat, action.pollId);
            if (!message) continue;
            const p = message.poll, actor = action.actorId;
            // Keep later votes from other members or the user; undo this member's own contribution only.
            if (JSON.stringify(p.votes[actor]) === JSON.stringify(action.after.votes[actor])) {
                if (own(action.before.votes, actor)) p.votes[actor] = action.before.votes[actor]; else delete p.votes[actor];
                if (p.status === action.after.status && p.closedAt === action.after.closedAt && !action.before.closedAt) { p.status = action.before.status; delete p.closedAt; }
                sync(message);
                if (action.notice) {
                    const index = chat.history.findIndex(item => item.id === action.notice.id);
                    if (index >= 0) chat.history.splice(index, 1);
                }
            }
        }
    }
    function replayActions(chat, records) {
        for (const record of records) {
            const action = record.pollAction, message = action && findPoll(chat, action.pollId);
            if (!message) continue;
            const p = message.poll;
            if (own(action.after.votes, action.actorId)) p.votes[action.actorId] = copy(action.after.votes[action.actorId]);
            else delete p.votes[action.actorId];
            if (action.after.status === 'closed' && (action.before.status === 'closed' || complete(p) || action.after.creatorId === action.actorId)) { p.status = 'closed'; p.closedAt = action.after.closedAt; }
            sync(message);
            if (action.notice && !chat.history.some(item => item.id === action.notice.id)) chat.history.push(copy(action.notice));
        }
    }
    function versionFields(message) {
        if (!isPoll(message) && !isNotice(message) && message.type !== 'poll_action') return {};
        const result = {};
        for (const key of ['id', 'type', 'poll', 'pollNotice', 'pollAction', 'hiddenFromDisplay', 'excludeFromContext', 'isContextDisabled', 'nodeId', 'source']) if (message[key] !== undefined) result[key] = copy(message[key]);
        return result;
    }
    function prompt(chat, type, member = null) {
        if (chat.pollEnabled !== true) return '';
        const active = activePolls(chat), proactive = chat.pollAllowCharacterInitiated === true;
        if (!active.length && !proactive) return '';
        const actor = member?.realName || (type === 'private' ? chat.realName || chat.name : '{发言成员真名}');
        let result = `\n【投票互动】${type === 'private' ? '单聊投票固定两位参与者，操作以实际发言身份提交。' : '群聊投票以实际发言成员的身份提交，未发言成员保持未投票。'}仅使用独立行 <poll-action>{JSON}</poll-action> 操作；正常发言仍用原消息格式，禁止代投。投票旁白记录已经发生的操作与结果，按系统事件理解。\n`;
        if (proactive) result += `可低频发起投票，每轮最多一个，避免连续发起：<poll-action>{"action":"create","actor":${JSON.stringify(actor)},"question":"问题","options":["选项一","选项二"],"mode":"normal"}</poll-action>。mode 可为 normal、match${type === 'group' ? '、award' : ''}。\n`;
        if (active.length) {
            result += `参与时选符合人设的选项，不能编造结果：<poll-action>{"action":"vote","actor":${JSON.stringify(actor)},"pollId":"投票ID","choices":["o1"]}</poll-action>。可只投票或附简短理由。匿名投票不要在普通消息透露自己的选择；默契答案封存时不要透露或猜测他人答案。\n`;
            result += `结束自己发起的常规投票：<poll-action>{"action":"close","actor":${JSON.stringify(actor)},"pollId":"投票ID"}</poll-action>。\n`;
            for (const message of active) {
                const p = message.poll;
                const canVote = member ? p.participants.some(person => person.id === member.id) : type !== 'private' || p.participants.some(person => person.id === chat.id);
                if (!canVote) continue;
                const roster = p.participants.map(person => ({ id: person.id, name: narrationName(chat, p, person.id) || undefined }));
                result += `投票ID=${message.id}；${modeName(p)}；问题=${JSON.stringify(p.question)}；选项=${JSON.stringify(p.options)}；最多选${p.maxChoices}项；${p.allowChange ? '可改票' : '提交后锁定'}；参与者=${JSON.stringify(roster)}；已提交=${JSON.stringify(voted(p))}；${p.anonymous ? '匿名，只可见汇总' : sealed(p) ? '答案封存，不可见他人选择' : '公开结果见聊天摘要'}。\n`;
            }
        }
        return result;
    }

    const paths = {
        chart: '<path d="M5 20V12M12 20V4M19 20V8"/>', heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
        award: '<circle cx="12" cy="8" r="5"/><path d="m8 12-1 9 5-3 5 3-1-9"/>', x: '<path d="m6 6 12 12M6 18 18 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path d="m5 12 4 4L19 6"/>', down: '<path d="m6 9 6 6 6-6"/>', lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>', arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
    };
    const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.chart}</svg>`;
    const button = (action, text, className, extra = '') => `<button type="button" class="${className}" data-poll-action="${action}" ${extra}>${text}</button>`;
    const checkbox = (key, label, checked) => `<label class="ovo-poll-switch"><input type="checkbox" data-poll-setting="${key}" aria-label="${label}" ${checked ? 'checked' : ''}><span></span></label>`;
    function theme(element, chat) {
        if (typeof colorThemes !== 'undefined') {
            const selected = colorThemes[chat.theme || 'white_pink'];
            if (selected?.sent?.bg) element.style.setProperty('--poll-accent', selected.sent.bg);
            if (selected?.sent?.text) { element.style.setProperty('--poll-theme-mark', selected.sent.text); element.style.setProperty('--poll-action-ink', selected.sent.text); }
        }
    }
    function badge(person) {
        const src = /^(?:https?:\/\/|data:image\/|blob:)/i.test(person.avatar || '') ? person.avatar : '';
        return `<span class="ovo-poll-avatar" aria-label="${escape(person.name)}">${src ? `<img src="${escape(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : escape(person.name.slice(0, 1))}</span>`;
    }
    function renderMessage(message, chat, type, isContinuous = false) {
        if (!inScope(chat, message)) return null;
        scheduleExpiry(chat, type);
        const p = message.poll, done = closed(p), hidden = sealed(p) && !done;
        const readyToReveal = hidden && complete(p);
        const wrapper = document.createElement('div');
        wrapper.className = `message-wrapper ${message.role === 'user' ? 'sent' : 'received'} ovo-poll-message`;
        wrapper.dataset.id = message.id; wrapper.dataset.pollChat = chat.id; wrapper.dataset.pollType = type;
        wrapper.dataset.pollContinuous = String(isContinuous);
        theme(wrapper, chat);
        const sent = message.role === 'user';
        const person = participants(chat, type).find(person => person.id === (sent ? USER : message.senderId || chat.id)) || { name: '投票发起人' };
        const hasVoted = !!p.votes[USER]?.length;
        const available = !done && chat.pollEnabled === true && p.participants.some(person => person.id === USER) && (!hasVoted || p.allowChange) && eligibleMessage(chat, message);
        const draftKey = `${type}:${chat.id}:${message.id}`, choices = drafts.get(draftKey) || p.votes[USER] || [];
        const showCounts = !hidden && (hasVoted || done), resultCounts = counts(p);
        const options = p.options.map((option, i) => {
            const selected = choices.includes(option.id), amount = showCounts ? resultCounts[i] : 0;
            return button('select', `<span class="ovo-poll-choice-main"><span class="ovo-poll-choice-mark ${p.multiple ? 'is-multiple' : ''}">${selected ? icon('check') : ''}</span><span>${escape(option.text)}</span></span><span class="ovo-poll-count">${showCounts ? `${amount} 票` : hidden && selected ? '已封存' : ''}</span>`, 'ovo-poll-choice', `data-option="${option.id}" aria-pressed="${selected}" style="--poll-fill:${p.participants.length ? amount / p.participants.length * 100 : 0}%" ${available ? '' : 'disabled'}`);
        }).join('');
        let action = button('details', '投票详情', 'ovo-poll-text-button');
        if (hidden) action = button('reveal', icon(readyToReveal ? 'arrow' : 'lock') + ' 揭晓答案', 'ovo-poll-text-button', readyToReveal && chat.pollEnabled === true ? '' : 'disabled');
        const remaining = p.participants.filter(person => !own(p.votes, person.id));
        const pending = drafts.has(draftKey) && (choices.length !== (p.votes[USER] || []).length || choices.some(id => !p.votes[USER]?.includes(id)));
        const feedback = chat.pollEnabled !== true ? '投票互动已关闭，历史记录仍保留'
            : pending ? `已选 ${choices.length} 项，等待提交`
            : hidden ? hasVoted ? '你的答案已封存' : '先选好你的答案'
            : hasVoted ? '已记录你的选择' : remaining.length ? type === 'private' ? '等你和对方选择' : '等待群成员表态' : '';
        wrapper.innerHTML = `<section class="ovo-poll-card" aria-label="${escape(modeName(p))}">
                <div class="ovo-poll-card-top"><span class="ovo-poll-kind">${icon(p.mode === 'match' ? 'heart' : p.mode === 'award' ? 'award' : 'chart')}${modeName(p)}</span><span class="ovo-poll-status${readyToReveal ? ' is-ready' : ''}">${done ? '已结束' : readyToReveal ? '待揭晓' : '进行中'}</span></div>
                <h3>${escape(p.question)}</h3><p class="ovo-poll-meta">${hidden ? type === 'private' ? '双方答案先保密，提交后一起揭晓' : '答案先保密，提交后一起揭晓' : `${p.multiple ? `最多选 ${p.maxChoices} 项` : '每人一票'} · ${p.anonymous ? '匿名投票' : type === 'private' ? '双方可见' : '公开投票'}${p.allowChange ? ' · 可改票' : ''}`}</p>
                <div class="ovo-poll-choices">${options}</div>${p.multiple && available ? button('submit', hasVoted ? '更新我的选择' : '提交选择', 'ovo-poll-primary ovo-poll-submit', choices.length ? '' : 'disabled') : ''}
                <div class="ovo-poll-card-bottom">
                    <span class="ovo-poll-progress">${!p.anonymous ? `<span class="ovo-poll-voter-avatars">${p.participants.filter(person => own(p.votes, person.id)).slice(0, 3).map(badge).join('')}</span>` : ''}
                    <span>${hidden ? sealedProgress(voted(p).length, p.participants.length) : participationLabel(p)}</span></span>${action}
                </div>
                ${done && p.mode === 'match' ? `<div class="ovo-poll-match-result">${resultCounts.some(n => n === p.participants.length) ? type === 'private' ? '心有灵犀，你们选到一起了。' : '心有灵犀，大家选到一起了。' : '选择不一样，也是了解彼此的新机会。'}</div>` : ''}
                ${!done && !hidden && chat.pollEnabled === true ? `<div class="ovo-poll-manage">${button('end', '结束投票', 'ovo-poll-text-button')}</div>` : ''}
                <div class="ovo-poll-feedback" role="status" aria-live="polite">${feedback}</div>
            </section>`;
        const card = wrapper.firstElementChild;
        const row = document.createElement('div');
        row.className = 'message-bubble-row';
        const info = document.createElement('div');
        info.className = 'message-info';
        const avatar = document.createElement('img');
        avatar.className = 'message-avatar';
        avatar.src = person.avatar || '';
        avatar.setAttribute('aria-label', `${sent ? '我' : person.name}的头像，连点两次拍一拍`);
        avatar.dataset.pokeTargetId = sent ? USER : message.senderId || chat.id;
        if (chat.avatarMode === 'hidden' || (chat.avatarMode === 'kkt' && sent)) {
            avatar.classList.add('avatar-hidden');
            wrapper.classList.add('no-avatar-layout');
        } else if (isContinuous && (chat.avatarMode === 'merge' || chat.avatarMode === 'kkt')) {
            avatar.classList.add('avatar-invisible');
            wrapper.classList.add('avatar-invisible-layout');
        }
        info.appendChild(avatar);
        if (chat.timestampStyle === 'avatar' && typeof formatTimestampByFormat === 'function') {
            const time = document.createElement('span');
            time.className = 'message-time';
            time.textContent = formatTimestampByFormat(message.timestamp, chat);
            info.appendChild(time);
        }
        row.appendChild(info);
        if (type === 'group' && !sent) {
            wrapper.classList.add('group-message');
            const content = document.createElement('div');
            content.className = 'group-msg-content';
            const nickname = document.createElement('div');
            nickname.className = 'group-nickname';
            nickname.textContent = person.name;
            content.append(nickname, card);
            row.appendChild(content);
        } else row.appendChild(card);
        wrapper.appendChild(row);
        return wrapper;
    }
    function renderNotice(message, chat) {
        const text = contextText(message, chat);
        if (!text) return null;
        const wrapper = document.createElement('div');
        wrapper.className = 'message-wrapper system-notification ovo-poll-notice';
        wrapper.dataset.id = message.id;
        const content = document.createElement('span');
        content.className = 'system-notification-bubble ovo-poll-notice-text';
        const plainText = text.replace(/^\[投票旁白：/, '').replace(/\]$/, '');
        const sealedNotice = message.pollNotice.visibility === 'sealed' && plainText.match(
            /^(.*)，答案已封存。(.+)。$/u
        );
        if (sealedNotice) {
            const [, title, progress] = sealedNotice;
            const ready = progress === readyLabel;
            const headline = document.createElement('span');
            headline.className = 'ovo-poll-notice-headline';
            headline.textContent = title;
            const detail = document.createElement('span');
            detail.className = 'ovo-poll-notice-progress';
            detail.innerHTML = icon(ready ? 'check' : 'lock');
            detail.append(ready ? progress : `答案已封存 · ${progress}`);
            content.classList.add('is-sealed');
            content.append(headline, detail);
        } else {
            content.textContent = plainText;
        }
        wrapper.appendChild(content);
        return wrapper;
    }
    function refresh(chat, type) {
        if (typeof currentChatId === 'undefined' || currentChatId !== chat.id || currentChatType !== type) return;
        document.querySelectorAll('.ovo-poll-message').forEach(node => {
            if (node.dataset.pollChat !== chat.id || node.dataset.pollType !== type) return;
            const message = findPoll(chat, node.dataset.id);
            if (message) { const replacement = renderMessage(message, chat, type, node.dataset.pollContinuous === 'true'); if (replacement) node.replaceWith(replacement); else node.remove(); }
        });
        const area = document.getElementById('message-area');
        if (!area || !document.getElementById('chat-room-screen')?.classList.contains('active')) return;
        const rendered = new Set([...area.querySelectorAll('.message-wrapper[data-id]')].map(node => node.dataset.id));
        for (const message of (chat.history || []).slice(-100)) if (isNotice(message) && !message.isWithdrawn && !rendered.has(message.id)) {
            const node = renderNotice(message, chat);
            if (node) area.appendChild(node);
        }
        area.scrollTop = area.scrollHeight;
    }
    function scheduleExpiry(chat, type) {
        if (typeof currentChatId === 'undefined' || chat.id !== currentChatId || type !== currentChatType) return;
        clearTimeout(expiryTimer);
        const deadlines = (chat.history || []).filter(m => isPoll(m) && m.poll.status !== 'closed' && m.poll.endsAt > Date.now()).map(m => m.poll.endsAt);
        if (deadlines.length) expiryTimer = setTimeout(() => {
            settleExpired(chat, type).catch(error => { notice(error.message); refresh(chat, type); });
        }, Math.min(...deadlines) - Date.now() + 30);
    }
    function updateUI(chat, type) {
        const entry = document.getElementById('poll-expansion-btn');
        if (entry) { entry.hidden = chat?.pollEnabled !== true; entry.style.display = chat?.pollEnabled === true ? 'flex' : 'none'; }
        if (editor && (editor.chatId !== chat?.id || editor.type !== type || chat?.pollEnabled !== true)) closeOverlay();
        if (chat) { refresh(chat, type); settleExpired(chat, type).catch(error => notice(error.message)); }
    }
    function loadSettings(chat, type) {
        const prefix = type === 'group' ? 'setting-group-poll' : 'setting-poll';
        const enabled = document.getElementById(`${prefix}-enabled`), proactive = document.getElementById(`${prefix}-proactive`), options = document.getElementById(`${prefix}-options`);
        if (enabled) enabled.checked = chat.pollEnabled === true;
        if (proactive) proactive.checked = chat.pollAllowCharacterInitiated === true;
        if (options) options.hidden = chat.pollEnabled !== true;
    }
    function readSettings(chat, type) {
        const prefix = type === 'group' ? 'setting-group-poll' : 'setting-poll';
        const enabled = document.getElementById(`${prefix}-enabled`), proactive = document.getElementById(`${prefix}-proactive`);
        if (enabled) chat.pollEnabled = enabled.checked;
        if (proactive) chat.pollAllowCharacterInitiated = proactive.checked;
        updateUI(chat, type);
    }

    function closeOverlay() {
        overlay?.remove(); overlay = null; editor = null;
        if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
        lastFocus = null;
    }
    function mountOverlay(chat, title, content, footer = '') {
        closeOverlay(); lastFocus = document.activeElement;
        overlay = document.createElement('div'); overlay.className = 'ovo-poll-overlay';
        theme(overlay, chat);
        overlay.innerHTML = `<section class="ovo-poll-sheet" role="dialog" aria-modal="true" aria-labelledby="ovo-poll-dialog-title" tabindex="-1"><div class="ovo-poll-handle" aria-hidden="true"></div><header class="ovo-poll-sheet-header"><div><h2 id="ovo-poll-dialog-title">${title}</h2></div>${button('dismiss', icon('x'), 'ovo-poll-icon-button', 'aria-label="关闭投票面板"')}</header><div class="ovo-poll-sheet-body">${content}</div>${footer ? `<footer class="ovo-poll-sheet-footer">${footer}</footer>` : ''}</section>`;
        (document.querySelector('.phone-screen') || document.body).appendChild(overlay);
        overlay.addEventListener('click', event => { if (event.target === overlay || event.target.closest('[data-poll-action="dismiss"]')) closeOverlay(); });
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); closeOverlay(); return; }
            if (event.key !== 'Tab') return;
            const controls = [...overlay.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]')].filter(el => el.getClientRects().length);
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        });
        overlay.querySelector('.ovo-poll-sheet').focus({ preventScroll: true });
        fitViewport();
    }
    function fitViewport() {
        if (!overlay) return;
        const viewport = window.visualViewport;
        const container = overlay.parentElement.getBoundingClientRect();
        const available = Math.max(220, Math.min(container.height, (viewport ? viewport.height + viewport.offsetTop : window.innerHeight) - container.top));
        overlay.style.height = `${available}px`;
    }
    function preset(chat, type, mode) {
        if (mode === 'award') return { question: '谁是本群最会哄人的人？', options: participants(chat, type).map(p => p.name).slice(0, 8) };
        if (mode === 'match') return { question: '周末最想一起去哪？', options: ['海边散步', '在家看电影', '逛书店'] };
        return { question: '', options: ['', ''] };
    }
    function openComposer() {
        const chat = current(), type = typeof currentChatType !== 'undefined' ? currentChatType : 'private';
        if (!chat || chat.pollEnabled !== true) { notice('请先在聊天拓展中开启投票互动'); return; }
        if (typeof showPanel === 'function') showPanel('none');
        const draft = { chatId: chat.id, type, mode: 'normal', ...preset(chat, type, 'normal'), multiple: false, maxChoices: 2, anonymous: false, allowChange: true, closeMode: 'manual', duration: 0, participantIds: participants(chat, type).map(p => p.id), more: false };
        mountOverlay(chat, '发起投票', '', ''); editor = draft; renderComposer();
    }
    function renderComposer() {
        if (!editor || !overlay) return;
        const d = editor, chat = getChat(d.chatId, d.type);
        if (!chat || current() !== chat) { closeOverlay(); return; }
        const modes = [['normal', 'chart', '常规'], ['match', 'heart', '默契'], ...(d.type === 'group' ? [['award', 'award', '群内颁奖']] : [])];
        const optionMarkup = d.options.map((text, i) => `<div class="ovo-poll-option-editor"><span>${String.fromCharCode(65 + i)}</span><input type="text" data-poll-field="option" data-index="${i}" maxlength="40" value="${escape(text)}" placeholder="选项 ${i + 1}" aria-label="选项 ${i + 1}" autocomplete="off">${button('remove-option', icon('minus'), 'ovo-poll-icon-button', `data-index="${i}" aria-label="删除选项 ${i + 1}" ${d.options.length <= 2 ? 'disabled' : ''}`)}</div>`).join('');
        const segments = (key, choices) => `<div class="ovo-poll-segments">${choices.map(([value, label]) => button('config', label, 'ovo-poll-segment', `data-config="${key}" data-value="${value}" aria-pressed="${String(d[key]) === String(value)}"`)).join('')}</div>`;
        const group = d.type === 'group';
        const inviteControls = group ? `<div class="ovo-poll-config-row is-stacked"><span>参与的群成员</span><div class="ovo-poll-participants">${participants(chat, d.type).map(p => button('invite', badge(p) + escape(p.id === USER ? '我' : p.name), 'ovo-poll-person', `data-person="${escape(p.id)}" aria-pressed="${d.participantIds.includes(p.id)}"`)).join('')}</div></div>` : '';
        const advanced = d.more ? `<div class="ovo-poll-advanced">${d.mode === 'match' ? '' : `
            <div class="ovo-poll-config-row"><span>允许多选</span>${checkbox('multiple', '允许多选', d.multiple)}</div>
            ${d.multiple ? `<div class="ovo-poll-config-row"><span>最多选择</span>${segments('maxChoices', Array.from({ length: Math.min(4, d.options.length) - 1 }, (_, i) => [i + 2, `${i + 2} 项`]))}</div>` : ''}
            ${group ? `<div class="ovo-poll-config-row"><span>匿名投票</span>${checkbox('anonymous', '匿名投票', d.anonymous)}</div>` : ''}
            <div class="ovo-poll-config-row"><span>允许改票</span>${checkbox('allowChange', '允许改票', d.allowChange)}</div>
            <div class="ovo-poll-config-row"><span>结束方式</span>${segments('closeMode', [['manual', '手动结束'], ['all', group ? '全员投完' : '双方投完']])}</div>
            <div class="ovo-poll-config-row is-stacked"><span>截止时间</span>${segments('duration', [[0, '不限时'], [3600000, '1 小时'], [86400000, '24 小时']])}</div>`}${inviteControls}</div>` : '';
        overlay.querySelector('.ovo-poll-sheet-body').innerHTML = `
            <p class="ovo-poll-sheet-subtitle">${group ? '在当前群聊中，和群成员一起决定' : `只和${escape(chat.remarkName || chat.realName || chat.name || '对方')}一起做选择`}</p>
            <div class="ovo-poll-mode-list">${modes.map(([mode, name, label]) => button('mode', icon(name) + label, 'ovo-poll-mode', `data-mode="${mode}" aria-pressed="${mode === d.mode}"`)).join('')}</div>
            <label class="ovo-poll-field-label" for="ovo-poll-question">${d.mode === 'award' ? '颁奖主题' : group ? '想问大家什么？' : '想问对方什么？'}</label>
            <input id="ovo-poll-question" type="text" class="ovo-poll-question" data-poll-field="question" maxlength="60" placeholder="比如：今晚一起吃什么？" value="${escape(d.question)}" autocomplete="off">
            <div class="ovo-poll-options-heading"><span class="ovo-poll-field-label">${d.mode === 'award' ? '候选成员' : '投票选项'}</span><span>${d.options.length}/8</span></div>
            <div class="ovo-poll-option-list">${optionMarkup}</div>${button('add-option', icon('plus') + '添加选项', 'ovo-poll-add', d.options.length >= MAX_OPTIONS ? 'disabled' : '')}
            ${d.mode === 'match' ? `<div class="ovo-poll-sealed-hint">${icon('lock')}${group ? '所有参与者' : '你和对方都'}提交后，一起揭晓答案</div>` : ''}
            ${button('more', '<span>更多设置</span><span>'+ (d.mode === 'match' ? group ? `${d.participantIds.length} 人参与` : '双方参与' : `${d.multiple ? '多选' : '单选'} · ${group ? d.anonymous ? '匿名' : '公开' : '双方可见'}`) + icon('down') + '</span>', 'ovo-poll-more', `aria-expanded="${d.more}"`)}
            ${advanced}<p class="ovo-poll-error" role="alert"></p>`;
        let footer = overlay.querySelector('.ovo-poll-sheet-footer');
        if (!footer) { footer = document.createElement('footer'); footer.className = 'ovo-poll-sheet-footer'; overlay.querySelector('.ovo-poll-sheet').appendChild(footer); }
        footer.innerHTML = button('send', '发送投票 ' + icon('arrow'), 'ovo-poll-primary');
    }
    function showDetails(message, chat) {
        const p = message.poll, hidden = sealed(p) && !closed(p);
        let body = `<h3 class="ovo-poll-detail-question">${escape(p.question)}</h3><p class="ovo-poll-meta">${hidden ? sealedProgress(voted(p).length, p.participants.length) : participationLabel(p)}${p.endsAt ? ` · 截止 ${escape(new Date(p.endsAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}` : ''}</p>`;
        if (p.anonymous || hidden) body += `<p class="ovo-poll-detail-note">${hidden ? typeOf(chat) === 'private' ? '答案封存中，你和对方都提交后可一起揭晓。' : '答案封存中，所有人提交后可一起揭晓。' : '匿名投票只展示汇总，不公开个人选择。'}</p>`;
        if (!hidden) body += `<div class="ovo-poll-detail-counts">${p.options.map((o, i) => `<div><span>${escape(o.text)}</span><span>${counts(p)[i]} 票</span></div>`).join('')}</div>`;
        if (!p.anonymous) body += `<div class="ovo-poll-detail-people">${p.participants.map(person => `<div>${badge(person)}<span>${escape(person.name)}</span><span>${own(p.votes, person.id) ? hidden ? '已提交' : escape(optionText(p, p.votes[person.id])) : '未投票'}</span></div>`).join('')}</div>`;
        mountOverlay(chat, '投票详情', body);
    }
    async function onClick(event) {
        const target = event.target.closest('[data-poll-action]');
        if (!target || target.disabled) return;
        const action = target.dataset.pollAction;
        if (action === 'dismiss') return;
        event.stopPropagation();
        if (target.closest('.ovo-poll-overlay')) {
            if (!editor) return;
            const d = editor, chat = getChat(d.chatId, d.type);
            if (!chat || current() !== chat) { closeOverlay(); return; }
            if (action === 'mode') { d.mode = target.dataset.mode; Object.assign(d, preset(chat, d.type, d.mode)); d.multiple = false; d.maxChoices = 2; d.anonymous = false; d.participantIds = participants(chat, d.type).map(p => p.id); }
            if (action === 'add-option') { if (d.options.length < MAX_OPTIONS) d.options.push(''); }
            if (action === 'remove-option' && d.options.length > 2) { d.options.splice(Number(target.dataset.index), 1); d.maxChoices = Math.min(d.maxChoices, d.options.length); }
            if (action === 'more') d.more = !d.more;
            if (action === 'config') { const key = target.dataset.config; d[key] = ['maxChoices', 'duration'].includes(key) ? Number(target.dataset.value) : target.dataset.value; }
            if (action === 'invite' && d.type === 'group') { const id = target.dataset.person; d.participantIds = d.participantIds.includes(id) ? d.participantIds.filter(p => p !== id) : [...d.participantIds, id]; }
            if (action === 'send') {
                target.disabled = true;
                try {
                    const message = await transaction(chat, d.type, () => create(chat, d.type, USER, d));
                    if (editor === d) closeOverlay();
                    if (typeof addMessageBubble === 'function') addMessageBubble(message, chat.id, d.type);
                    if (typeof renderChatList === 'function') renderChatList();
                    notice('投票已发送，角色将在正常回复时参与');
                } catch (error) { if (editor === d && overlay) { overlay.querySelector('.ovo-poll-error').textContent = error.message; target.disabled = false; } }
                return;
            }
            renderComposer();
            if (action === 'add-option') overlay?.querySelector('.ovo-poll-option-editor:last-child input')?.focus();
            return;
        }
        const wrapper = target.closest('.ovo-poll-message');
        if (!wrapper) return;
        const chat = getChat(wrapper.dataset.pollChat, wrapper.dataset.pollType), message = chat && findPoll(chat, wrapper.dataset.id);
        if (!message || current() !== chat) return;
        const p = message.poll, type = wrapper.dataset.pollType, key = `${type}:${chat.id}:${message.id}`;
        if (action === 'details') { showDetails(message, chat); return; }
        if (action === 'select' && p.multiple) {
            const selected = [...(drafts.get(key) || p.votes[USER] || [])], id = target.dataset.option;
            if (selected.includes(id)) selected.splice(selected.indexOf(id), 1);
            else if (selected.length < p.maxChoices) selected.push(id); else { notice(`最多选择 ${p.maxChoices} 项`); return; }
            drafts.set(key, selected); refresh(chat, type); return;
        }
        target.disabled = true;
        try {
            if (action === 'select' || action === 'submit') await transaction(chat, type, () => vote(chat, message.id, USER, action === 'select' ? [target.dataset.option] : drafts.get(key) || p.votes[USER] || []));
            else if (action === 'end' || action === 'reveal') await transaction(chat, type, () => end(chat, message.id, USER));
            drafts.delete(key);
        } catch (error) { notice(error.message); }
        refresh(chat, type);
    }
    function init() {
        if (initialized) return; initialized = true;
        document.getElementById('poll-expansion-btn')?.addEventListener('click', openComposer);
        document.addEventListener('click', onClick);
        document.addEventListener('keydown', event => {
            if (!overlay) return;
            if (event.key === 'Escape') { event.preventDefault(); closeOverlay(); }
            else if (event.key === 'Tab' && !overlay.contains(document.activeElement)) { event.preventDefault(); overlay.querySelector('button:not(:disabled)')?.focus(); }
        });
        document.addEventListener('input', event => {
            const field = event.target;
            if (!editor || !field.closest('.ovo-poll-overlay')) return;
            if (field.dataset.pollField === 'question') editor.question = field.value;
            if (field.dataset.pollField === 'option') editor.options[Number(field.dataset.index)] = field.value;
        });
        document.addEventListener('change', async event => {
            const input = event.target;
            if (editor && input.closest('.ovo-poll-overlay') && input.dataset.pollSetting) { editor[input.dataset.pollSetting] = input.checked; renderComposer(); return; }
            if (!/^setting-(?:group-)?poll-(?:enabled|proactive)$/.test(input.id)) return;
            const type = input.id.includes('group-') ? 'group' : 'private', chat = current();
            if (!chat || typeOf(chat) !== type) return;
            const previous = { enabled: chat.pollEnabled, proactive: chat.pollAllowCharacterInitiated };
            const controls = [...input.closest('.ovo-poll-settings').querySelectorAll('input')];
            controls.forEach(control => { control.disabled = true; });
            readSettings(chat, type); loadSettings(chat, type);
            try { await persist(chat, type); }
            catch (error) {
                chat.pollEnabled = previous.enabled; chat.pollAllowCharacterInitiated = previous.proactive;
                if (current() === chat) { loadSettings(chat, type); updateUI(chat, type); }
                notice(error.message);
            } finally { controls.forEach(control => { control.disabled = false; }); }
        });
        window.visualViewport?.addEventListener('resize', fitViewport);
        window.visualViewport?.addEventListener('scroll', fitViewport);
        window.addEventListener('resize', fitViewport);
    }
    window.PollSystem = { init, isPoll, isNotice, participants, create, vote, end, settleExpired, summary, contextHistory, contextText, prompt, consumeAiCommands, undoActions, replayActions, versionFields, transaction, renderMessage, renderNotice, refresh, updateUI, loadSettings, readSettings, openComposer, closeOverlay, showDetails };
})();
