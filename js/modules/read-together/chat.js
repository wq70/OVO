(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const setting = key => $('co-setting-' + key);
    const flags = ['invite', 'memory'];
    const prompts = window.OvoReadingPrompts;
    const type = 'reading_invite';
    const valid = m => m?.type === type && !!m.reading && !m.hiddenFromDisplay && !m.isWithdrawn;
    const pending = c => (db.characters.find(person => person.id === c.id) || c).history
        ?.some(m => valid(m) && m.reading.status === 'pending');
    const current = c => currentChatType === 'private' && currentChatId === c.id && $('chat-room-screen').classList.contains('active');
    const promptButton = key => $('co-prompt-' + key);
    let settingsId;
    function promptStatus(c, key) {
        return prompts.text(c, key) === prompts[key] ? '内置' : '已修改';
    }
    function loadSettings(c) {
        settingsId = c.id;
        for (const key of flags) {
            setting(key).checked = c.coReading?.[key] === true;
            promptButton(key).firstElementChild.textContent = promptStatus(c, key);
        }
    }
    function readSettings(c) {
        if (settingsId !== c.id) return;
        const next = { ...c.coReading };
        for (const key of flags) next[key] = setting(key).checked;
        c.coReading = next;
    }
    for (const key of flags) {
        const trigger = promptButton(key);
        trigger.addEventListener('click', async () => {
            const id = settingsId;
            trigger.disabled = true;
            try {
                const module = await window.OVOReading.load();
                const c = db.characters.find(person => person.id === id);
                if (!c || settingsId !== id || !$('chat-settings-screen').classList.contains('active')) return;
                module.editPrompt(c, key, trigger, () => {
                    if (settingsId === id) trigger.firstElementChild.textContent = promptStatus(c, key);
                });
            } catch (error) { showToast(error.message); }
            finally { trigger.disabled = false; }
        });
    }
    const allowed = c => c.coReading?.invite === true && !pending(c) && !window.OvoCoRead.active;
    function prompt(c) {
        if (!allowed(c)) return '';
        return prompts.text(c, 'invite') + '\n\n【邀请卡格式】\n发卡时另起一行，写在消息、思考和代码块之外。\n<reading-invite>{"message":"邀请语"}</reading-invite>';
    }
    async function memory(c) {
        if (!c.coReading?.memory) return '';
        const rows = await (await window.OVOReading.load()).memories(c.id);
        return rows.length ? prompts.text(c, 'memory') + '\n\n' + JSON.stringify(rows) : '';
    }
    function parse(text) {
        let invite, fence = '', thinking = false;
        const lines = String(text).split(/\r?\n/).map(line => {
            const marker = line.match(/^\s*([~]{3,}|\x60{3,})/);
            if (marker) fence = fence ? (marker[1][0] === fence[0] ? '' : fence) : marker[1];
            if (/<think(?:ing)?>/i.test(line)) thinking = true;
            const tag = line.trim().match(/^<reading-invite>(.{1,1500})<\/reading-invite>$/i);
            if (!invite && !fence && !thinking && tag) {
                try {
                    const data = JSON.parse(tag[1]);
                    if (typeof data?.message === 'string') invite = data.message.trim().slice(0, 300);
                } catch { /* Malformed cards never become messages. */ }
            }
            if (/<\/think(?:ing)?>/i.test(line)) thinking = false;
            return line;
        });
        return { invite, text: lines.join('\n').replace(/<reading-invite\b[^>]*>(?:(?!^\s*\[)[\s\S])*?(?:<\/reading-invite>|(?=^\s*\[)|(?![\s\S]))|<\/reading-invite>/gim, '') };
    }
    function summary(m, c) {
        const { status, title } = m.reading;
        const usable = name => {
            const value = typeof name === 'string' ? name.trim() : '';
            return /^(?:你|您|你们|我|TA|他|她|用户|角色|玩家|对方|user|char)$/i.test(value) ? '' : value;
        };
        const sender = usable(m.role === 'user' ? c.myName : c.realName);
        const recipient = usable(m.role === 'user' ? c.realName : c.myName);
        const subject = title ? '《' + title + '》的共读邀请' : '共读邀请';
        if (status === 'declined') return subject + '已跳过。';
        if (status === 'joined') return title && sender && recipient ? sender + '和' + recipient + '开始共读《' + title + '》。' : subject + '已接受。';
        return sender && recipient ? sender + '向' + recipient + '发出' + subject + '。' : subject + '已发出。';
    }
    function describe(m, c) {
        m.content = summary(m, c);
        m.parts = [{ type: 'text', text: m.content }];
        return m;
    }
    function create(c, message, book) {
        if (!message || (!book && !allowed(c))) return null;
        return describe({ id: 'reading_' + generateUUID(), type, role: book ? 'user' : 'assistant',
            senderId: book ? 'user_me' : c.id, timestamp: Date.now(),
            reading: { bookId: book?.id, title: book?.title, message, status: 'pending' } }, c);
    }
    function historyMessage(m, c) {
        if (!valid(m)) return m;
        const content = '[system: ' + summary(m, c) + ']';
        return { ...m, role: 'system', content, parts: [{ type: 'text', text: content }] };
    }
    async function save(c, m, changes) {
        if (!current(c)) throw new Error('聊天已切换，请重新打开。');
        const previous = { ...m };
        if (changes) {
            if (!c.history.includes(m) || !valid(m) || m.reading.status !== 'pending') throw new Error('邀请已失效。');
            m.reading = { ...m.reading, ...changes };
            describe(m, c);
        } else {
            const views = window.OvoChatViews;
            views?.tag(m, views.scope(c, views.view(c)));
            c.history.push(m);
        }
        try {
            if (!await saveCharacter(c.id)) throw new Error('邀请未能保存，请重试。');
        } catch (error) {
            if (changes) Object.assign(m, previous);
            else c.history = c.history.filter(row => row !== m);
            throw error;
        }
        if (current(c)) renderMessages(false, true);
    }
    async function choose(c, trigger, m) {
        try {
            const app = await window.OVOReading.load();
            if (!current(c)) return;
            await app.chooseBook(c, trigger, m?.reading.bookId, async (book, message) => {
                if (!m) {
                    if (pending(c)) throw new Error('还有一张共读邀请待处理。');
                    const card = create(c, message || '一起读《' + book.title + '》吧。', book);
                    await save(c, card);
                    if (current(c)) showPanel('none');
                } else {
                    if (m.reading.status === 'pending') await save(c, m, { status: 'joined', bookId: book.id, title: book.title });
                    if (current(c)) await app.fromChat(c, book);
                }
            }, !!m);
        } catch (error) { showToast(error.message); }
    }
    function render(m, c) {
        const data = m.reading;
        const wrap = document.createElement('div');
        wrap.className = 'message-wrapper co-invitation ' + (m.role === 'user' ? 'sent' : 'received');
        wrap.dataset.id = m.id;
        wrap.tabIndex = -1;
        const card = document.createElement('section');
        card.className = 'co-card';
        wrap.append(card);
        const add = (tag, text) => {
            const el = document.createElement(tag);
            el.textContent = text;
            card.append(el);
            return el;
        };
        add('small', '一起读   /   共读邀请');
        if (data.bookId) {
            const preview = add('div', '');
            preview.className = 'co-invite-preview';
            window.OVOReading.load().then(app => app.decorateInvite(data.bookId, c.id, preview)).catch(() => {});
        }
        add('strong', data.title ? '《' + data.title + '》' : '一起挑本书');
        add('p', data.message);
        add('small', summary(m, c));
        const action = (label, work) => {
            const btn = add('button', label);
            btn.type = 'button';
            btn.onclick = async event => {
                event.stopPropagation();
                btn.disabled = true;
                try { await work(btn); } catch (error) { showToast(error.message); }
                finally { btn.disabled = false; }
            };
        };
        if (data.status === 'pending') action('暂时不了', () => save(c, m, { status: 'declined' }));
        if (data.status !== 'declined') action(data.status === 'joined' ? '继续共读' : '一起看', btn => choose(c, btn, m));
        if (window.OvoCoRead.styleCard) window.OvoCoRead.styleCard(c.id, card);
        else window.OVOReading.load().then(() => window.OvoCoRead.styleCard?.(c.id, card)).catch(() => {});
        return wrap;
    }
    $('co-invite-chat')?.addEventListener('click', event => {
        const c = db.characters.find(person => person.id === currentChatId);
        if (c && current(c)) void choose(c, event.currentTarget);
    });
    window.OvoCoRead = { loadSettings, readSettings, promptStatus, prompt, memory, parse, create, valid, render, historyMessage,
        versionFields: m => valid(m) ? { type, reading: { ...m.reading } } : {} };
})();
