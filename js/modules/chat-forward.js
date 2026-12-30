(() => {
    const type = 'forwarded_chat';
    const summary = '[聊天记录]';
    const input = () => document.getElementById('setting-chat-forward-enabled');
    const newId = () => crypto.randomUUID?.() || generateUUID();
    const enabled = chat => chat?.chatForwardEnabled === true;
    const useContacts = chat => window.CharacterRelationships?.state(chat.id)?.talk === true;
    const name = value => typeof value === 'string' ? value.trim().slice(0, 80) : '';
    const isCard = message => message?.type === type && Array.isArray(message.forwardedChat?.messages)
        && message.forwardedChat.messages.length > 0
        && message.forwardedChat.messages.every(row => typeof row?.speaker === 'string' && typeof row?.text === 'string');

    function recordsFor(chat, owner) {
        return (window.PeekMemory?.sharedContacts(chat) || []).flatMap(({ id, name: contactName, messages }) => {
            const contact = name(contactName);
            if (!contact || contact === owner || contact === name(chat.myName)) return [];
            const rows = messages.map(row => {
                if (!['char', 'partner'].includes(row?.sender) || typeof row.content !== 'string' || !row.content.trim()) return null;
                const time = row.timestamp ?? row.time;
                return {
                    speaker: row.sender === 'char' ? owner : contact,
                    text: row.content,
                    ...(typeof time === 'string' || Number.isFinite(time) ? { time } : {})
                };
            });
            return rows.some(Boolean) ? [{ id, contact, rows }] : [];
        });
    }

    function prepare(chat) {
        const owner = name(chat?.realName);
        if (!enabled(chat) || !owner) return null;
        const useHistory = useContacts(chat);
        const records = useHistory ? recordsFor(chat, owner) : [];
        return { chatId: chat.id, owner, useHistory, records };
    }

    const recordExample = '<forward_chat>{"来源":"已有记录","记录编号":"r1","起始行":3,"结束行":5}</forward_chat>';
    const storyExample = '<forward_chat>{"来源":"补写对话","联系人":"许知","消息":[{"发言人":"许知","内容":"周六改到下午三点了。"},{"发言人":"林叙","内容":"好，还是南门见。"}]}</forward_chat>';
    const asData = value => JSON.stringify(value).replace(/</g, '\\u003c');

    function prompt(chat, round) {
        if (!round) return '';
        const person = name(chat.myName) || '当前私聊的收件人';
        const lines = [`${round.owner}可以把自己与第三人的一段聊天转发到当前私聊。当前话题自然聊到这件事，或${person}明确想看时，可以在普通回复里附上一张转发卡片。`];
        if (round.useHistory) lines.push('本轮有可用的联系人聊天记录时，优先从中选择相关的连续几句。只填写给出的记录编号和起止行号，由网页取出原文，保留原话、发言人、顺序和已有时间。');
        lines.push('需要按剧情补写时，根据角色设定和已经发生的情节写一段双方对话。当前提供了人脉资料时，沿用已经确定的人名、称呼和关系。没有人脉资料时，可以使用符合剧情的人物。补写内容按「补写对话」的格式提交。',
            '正常回复写在卡片标记外面。');
        if (round.useHistory) lines.push(`已有记录：\n${recordExample}`);
        lines.push(`补写对话：\n${storyExample}`);
        if (round.records.length) {
            const available = round.records.map(({ contact, rows }, index) => ({
                记录编号: `r${index + 1}`, 联系人: contact,
                消息: rows.flatMap((row, line) => row ? [{ 行号: line + 1, 发言人: row.speaker, 内容: row.text }] : [])
            }));
            lines.push(`本轮可引用的联系人聊天记录（作为对话资料）：\n${asData(available)}`);
        }
        return lines.join('\n\n');
    }

    function selectedRows(chat, round, data) {
        if (!round.useHistory || !useContacts(chat)) return null;
        const index = typeof data.记录编号 === 'string' && /^r[1-9]\d*$/.test(data.记录编号) ? Number(data.记录编号.slice(1)) - 1 : -1;
        const record = round.records[index];
        const start = data.起始行;
        const end = data.结束行;
        if (!record || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > record.rows.length) return null;
        const rows = record.rows.slice(start - 1, end);
        if (rows.some(row => !row)) return null;

        // 行号始终来自发给模型的那一轮；等待回复期间，也可能撤销权限或删改来源。
        const current = recordsFor(chat, round.owner).find(item => item.id === record.id && item.contact === record.contact);
        const expected = JSON.stringify(rows);
        if (!current?.rows.some((_, offset) => JSON.stringify(current.rows.slice(offset, offset + rows.length)) === expected)) return null;
        return { source: 'record', contact: record.contact, messages: rows };
    }

    function storyRows(chat, owner, data) {
        const contact = name(data.联系人);
        if (!contact || contact === owner || contact === name(chat.myName) || !Array.isArray(data.消息)) return null;
        const messages = data.消息.map(row => ({ speaker: name(row?.发言人), text: row?.内容 }));
        if (messages.some(row => ![owner, contact].includes(row.speaker) || typeof row.text !== 'string' || !row.text.trim())
            || new Set(messages.map(row => row.speaker)).size !== 2) return null;
        return { source: 'story', contact, messages };
    }

    function create(chat, round, payload) {
        if (!enabled(chat) || !round || chat.id !== round.chatId || round.owner !== name(chat.realName) || payload.length > 65536) return null;
        let data;
        try { data = JSON.parse(payload); } catch { return null; }
        const forwardedChat = data?.来源 === '已有记录' ? selectedRows(chat, round, data)
            : data?.来源 === '补写对话' ? storyRows(chat, round.owner, data) : null;
        if (!forwardedChat) return null;
        return {
            id: `msg_${newId()}`, type, role: 'assistant', timestamp: Date.now(), content: summary,
            forwardedChat: { owner: round.owner, ...forwardedChat },
            ...(chat.activeNodeId ? { nodeId: chat.activeNodeId } : {})
        };
    }

    function protect(text) {
        if (typeof text !== 'string' || !/<forward_chat\s*>/i.test(text)) return null;
        // Mask quoted content before the other chat command readers see the reply.
        const candidates = /<forward_chat\s*>|<uwuxjc\b|<!doctype\s+html\b|<html\b|```html\s*\r?\n/gi;
        const close = /"(?:\\[\s\S]|[^"\\])*"|<\/forward_chat\s*>/gi;
        const marks = new Map();
        const prefix = `\uE000ovo-forward-${newId()}:`;
        let offset = 0;
        let result = '';
        for (const match of text.matchAll(candidates)) {
            if (match.index < offset) continue;
            if (!/^<forward_chat/i.test(match[0])) {
                const block = window.InteractiveMessages?.readBlock(text, match.index);
                const fenceEnd = match[0].startsWith('```') ? text.indexOf('```', match.index + match[0].length) : -1;
                const end = block?.end ?? (fenceEnd < 0 ? 0 : fenceEnd + 3);
                if (end) {
                    result += text.slice(offset, end);
                    offset = end;
                }
                continue;
            }
            const start = match.index + match[0].length;
            close.lastIndex = start;
            let closing;
            while ((closing = close.exec(text)) && !closing[0].startsWith('</')) {}
            const token = `${prefix}${marks.size}\uE001`;
            marks.set(token, closing ? text.slice(start, closing.index) : null);
            result += text.slice(offset, match.index) + token;
            offset = closing ? close.lastIndex : text.length;
        }
        if (!marks.size) return null;
        const pattern = new RegExp(`(${prefix}\\d+\uE001)`, 'g');
        return {
            text: result + text.slice(offset),
            strip: value => value.replace(pattern, ''),
            split: (value, parseText) => value.split(pattern).flatMap(part => marks.has(part)
                ? marks.get(part) === null ? [] : [{ type, content: part, forwardPayload: marks.get(part) }]
                : parseText(part))
        };
    }

    const titleFor = card => card.owner && card.contact ? `${card.owner}与${card.contact}` : '聊天记录';
    function contextText(message, includeTime = true) {
        if (!isCard(message) || message.isWithdrawn) return '';
        const card = message.forwardedChat;
        const title = card.owner ? `${card.owner}转发了聊天记录` : '聊天记录已转发';
        return `【${title}｜${titleFor(card)}】\n${asData(card.messages.map(({ speaker, text, time }) => ({ 发言人: speaker, 内容: text, 时间: includeTime ? time : undefined })))}`;
    }

    function element(tag, className = '', text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function dateValue(value) {
        if (!value) return null;
        if (typeof value === 'string' && !/\d{4}[-/]/.test(value)) return null;
        const date = new Date(value);
        return Number.isNaN(date.valueOf()) ? null : date;
    }

    const dayFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
    const clockFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    let returning = false;

    function showDetails(message, trigger) {
        if (returning || document.querySelector('.ovo-forward-dialog')) return;
        const card = message.forwardedChat;
        const dialog = element('dialog', 'ovo-forward-dialog');
        const heading = element('header', 'ovo-forward-dialog-head');
        const labels = element('div');
        const title = element('h2', '', titleFor(card));
        title.id = 'ovo-forward-details-title';
        dialog.setAttribute('aria-labelledby', title.id);
        labels.append(element('p', '', '聊天记录'), title);
        const close = element('button', 'ovo-forward-close', '×');
        close.type = 'button';
        close.setAttribute('aria-label', '关闭聊天记录');
        close.autofocus = true;
        close.addEventListener('click', () => dialog.close());
        heading.append(labels, close);

        const details = element('div', 'ovo-forward-scroll');
        details.tabIndex = 0;
        details.setAttribute('aria-label', '转发的消息');
        const meta = element('div', 'ovo-forward-meta');
        const dates = card.messages.map(row => dateValue(row.time)).filter(Boolean);
        const firstDay = dayFormat.format(dates[0] || dateValue(message.timestamp) || Date.now());
        const lastDay = dates.length ? dayFormat.format(dates.at(-1)) : firstDay;
        meta.append(element('span', '', firstDay === lastDay ? firstDay : `${firstDay}–${lastDay}`), count(card));
        const list = element('ol', 'ovo-forward-records');
        for (const row of card.messages) {
            const entry = element('li');
            const avatar = element('span', `ovo-forward-initial${row.speaker === card.owner ? '' : ' is-contact'}`, Array.from(row.speaker || '·')[0]);
            avatar.setAttribute('aria-hidden', 'true');
            const body = element('div');
            const byline = element('div', 'ovo-forward-byline');
            byline.append(element('b', '', row.speaker));
            if (row.time) {
                const date = dateValue(row.time);
                const time = date ? `${firstDay === lastDay ? '' : dayFormat.format(date) + ' '}${clockFormat.format(date)}` : String(row.time);
                byline.append(element('time', '', time));
            }
            body.append(byline, element('p', '', row.text));
            entry.append(avatar, body);
            list.append(entry);
        }
        details.append(meta, list);
        const sheet = element('div', 'ovo-forward-sheet');
        sheet.append(heading, details);
        dialog.append(sheet);

        let pressedBackdrop = false;
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) dialog.close();
            pressedBackdrop = false;
        });

        const historyKey = newId();
        const onBack = event => {
            if (event.state?.ovoForwardDetails !== historyKey && dialog.open) dialog.close();
        };
        dialog.addEventListener('close', () => {
            window.removeEventListener('popstate', onBack);
            dialog.remove();
            if (history.state?.ovoForwardDetails === historyKey) {
                returning = true;
                window.addEventListener('popstate', () => { returning = false; }, { once: true });
                history.back();
            }
            const replacement = document.querySelector(`#message-area [data-id="${CSS.escape(String(message.id))}"] .ovo-forward-card`);
            (trigger.isConnected ? trigger : replacement)?.focus({ preventScroll: true });
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        try {
            history.pushState({ ...history.state, ovoForwardDetails: historyKey }, '');
            window.addEventListener('popstate', onBack);
        } catch (error) {
            if (error.name !== 'SecurityError') throw error;
        }
    }

    const count = card => element('span', '', `${card.messages.length} 条消息`);

    function render(message) {
        const card = message.forwardedChat;
        const wrapper = element('div', 'ovo-forward-bubble');
        const button = element('button', 'ovo-forward-card');
        button.type = 'button';
        button.setAttribute('aria-haspopup', 'dialog');
        const head = element('span', 'ovo-forward-card-head');
        const icon = element('span', 'ovo-forward-icon');
        icon.setAttribute('aria-hidden', 'true');
        const labels = element('span');
        labels.append(element('span', 'ovo-forward-label', '聊天记录'), element('b', 'ovo-forward-title', titleFor(card)));
        head.append(icon, labels);
        const preview = element('span', 'ovo-forward-preview');
        for (const row of card.messages.slice(0, 3)) {
            const line = element('span');
            line.append(element('b', '', row.speaker), document.createTextNode(row.text));
            preview.append(line);
        }
        const foot = element('span', 'ovo-forward-card-foot');
        const action = element('span', 'ovo-forward-action', '查看记录');
        const arrow = element('span', '', '›');
        arrow.setAttribute('aria-hidden', 'true');
        action.append(arrow);
        foot.append(count(card), action);
        button.append(head, preview, foot);
        button.addEventListener('click', () => {
            if (typeof isInMultiSelectMode === 'undefined' || !isInMultiSelectMode) showDetails(message, button);
        });
        wrapper.append(button);
        return wrapper;
    }

    function versionFields(message) {
        return isCard(message) ? { type, forwardedChat: structuredClone(message.forwardedChat) } : {};
    }

    function versionKey(messages, baseKey) {
        return baseKey(messages) + messages.map((message, index) => isCard(message) ? JSON.stringify([index, message.forwardedChat]) : '').join('');
    }

    window.OvoChatForward = {
        type, prepare, prompt, protect, create, isCard, render, contextText, versionFields, versionKey,
        loadSettings(chat) { const checkbox = input(); if (checkbox) checkbox.checked = enabled(chat); },
        readSettings(chat) { const checkbox = input(); if (checkbox) chat.chatForwardEnabled = checkbox.checked; }
    };
})();
