import * as library from './library.mjs';
import { excerpt, interact, markPage } from './interaction.mjs';
import { setupStyles } from './styles.mjs';

const find = id => db.characters.find(c => c.id === id);
const nameOf = c => c?.remarkName || c?.realName || c?.name || '未填写姓名';
const chapter = () => document.getElementById('reading-chapter').textContent;
const time = seconds => [Math.floor(seconds / 60), seconds % 60].map(x => String(x).padStart(2, '0')).join(':');
const supported = book => book.kind !== 'comic' && !/^(pdf|djvu|djv|jpg|jpeg|png|webp|gif|avif|bmp|ico|tiff?)$/i.test(book.format);
const positionLabel = (book, position) => '第 ' + (position + 1) + ' / ' + book.total + ' 节';
const coChat = window.OvoCoRead;
const promptNames = {
    invite: '一起读邀请', memory: '共同阅读记忆', read: '共同阅读', talk: '阅读中的主动互动', note: '小说批注'
};
const rates = [
    [0, '安静陪伴', '暂停主动感想和批注，仍可手动聊天'],
    [300, '偶尔互动', '每 5 分钟'], [120, '沉浸共读', '每 2 分钟'],
    [45, '话痨模式', '每 45 秒'], [-1, '自定义间隔', '30 至 3600 秒']
];

export function createCompanion(api) {
    const { get, el, button, choiceRow, showDialog, report, page, scroller, reader, dialogs, getSession, savePosition, showPage, openBook } = api;
    const partner = get('co-partner'), avatar = get('co-avatar'), floater = get('co-float'), bubble = get('co-bubble');
    const menu = get('co-menu'), selection = get('co-selection');
    let chat, pair, run, current, request, timer, delay, chatBox, selected, drag, moved, mountId = 0;
    const styles = setupStyles(api, () => chat);
    const textReady = () => getSession()?.status === 'ready' && page.dataset.mode === 'text';
    const store = () => pair && library.savePair(pair).catch(error => {
        report(error, dialogs.at(-1)?.querySelector('.co-error') || undefined);
        return false;
    });
    const close = () => { for (const d of dialogs.slice().reverse()) if (d.open) d.close(); };
    function panel(label, trigger, cls = '', characterId) {
        const d = showDialog(label, trigger);
        d.root.classList.add('co-dialog');
        if (cls) d.root.classList.add(cls);
        d.status = el('div', 'co-error');
        d.status.setAttribute('role', 'status');
        d.root.append(d.status);
        styles.decorate(d.root, characterId);
        return d;
    }
    function act(d, label, work, primary = false) {
        const btn = button(label, async () => {
            if (btn.disabled) return;
            d.status.textContent = '';
            btn.disabled = true;
            try { await work(btn); } catch (error) { report(error, d.status); }
            finally { btn.disabled = false; }
        }, primary);
        d.contents.append(btn);
        return btn;
    }
    function face(url, name) {
        const node = el('span', 'co-face', Array.from(name || '♡')[0]);
        if (url) {
            const img = el('img');
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            img.src = url;
            img.onerror = () => img.remove();
            node.append(img);
        }
        return node;
    }
    function row(d, title, desc, work, avatar) {
        const btn = act(d, '', work);
        btn.className = 'co-row';
        if (avatar) btn.append(avatar);
        const label = el('span');
        label.append(el('strong', null, title), el('small', null, desc));
        btn.append(label, el('span', null, '›'));
        return btn;
    }
    // Each control saves just its own change, even when the chat settings page is still open.
    async function savePreference(d, c, patch) {
        if (d.root.hasAttribute('aria-busy')) return false;
        d.status.textContent = '';
        if (find(c.id) !== c) {
            d.status.textContent = '角色已变更，请重新打开设置。';
            return false;
        }
        const previous = c.coReading;
        const next = { ...previous, ...patch };
        d.root.setAttribute('aria-busy', 'true');
        d.contents.inert = true;
        c.coReading = next;
        try {
            if (!await saveCharacter(c.id)) throw new Error('未能保存，请重试。');
            return true;
        } catch (error) {
            if (c.coReading === next) c.coReading = previous;
            report(error, d.status);
            return false;
        } finally {
            d.root.removeAttribute('aria-busy');
            d.contents.inert = false;
        }
    }
    function editPrompt(c, key, trigger, saved) {
        const defaults = window.OvoReadingPrompts;
        const d = panel(promptNames[key], trigger, 'co-prompt-editor', c.id);
        const field = el('textarea');
        field.value = defaults.text(c, key);
        field.setAttribute('aria-label', promptNames[key] + '提示词');
        field.spellcheck = false;
        const meta = el('p', 'co-caption');
        function updateLabel() {
            meta.textContent = nameOf(c) + ' · ' + (field.value === defaults[key] ? '内置提示词' : '自定义提示词');
        }
        field.oninput = () => { d.status.textContent = ''; updateLabel(); };
        updateLabel();
        const scroll = el('div', 'co-editor-scroll');
        scroll.append(meta, field);
        // The previous text box was an instruction appended to all reading interactions.
        // Keep it separate so restoring the built-in prompt never discards existing preferences.
        let extra;
        if (key === 'read' && c.coReading?.extra) {
            const label = el('label', 'co-caption', '原有补充要求 · 继续生效，清空后可移除');
            extra = el('textarea');
            extra.id = 'co-setting-extra';
            extra.rows = 2;
            extra.maxLength = 3000;
            extra.value = c.coReading.extra;
            label.append(extra);
            scroll.append(label);
        }
        const actions = el('div', 'co-actions');
        const reset = button('恢复默认', () => {
            field.value = defaults[key];
            field.scrollTop = scroll.scrollTop = 0;
            updateLabel();
            d.status.textContent = '已填入内置原文，点「保存」后生效。';
        });
        const save = button('保存', async () => {
            if (!field.value.trim()) {
                d.status.textContent = '提示词不能为空，可以点「恢复默认」。';
                field.focus();
                return;
            }
            const prompts = { ...c.coReading?.prompts };
            if (field.value === defaults[key]) delete prompts[key];
            else prompts[key] = field.value;
            const patch = { prompts };
            if (extra) patch.extra = extra.value.trim();
            if (await savePreference(d, c, patch)) {
                saved();
                d.root.close();
            }
        }, true);
        actions.append(reset, save);
        d.contents.append(scroll, actions);
    }
    function chooseRate(c, trigger, refresh) {
        const d = panel('主动互动频率', trigger, 'reading-sheet', c.id);
        const selected = c.coReading?.rate ?? 300;
        const custom = el('form', 'co-interval');
        const seconds = el('input');
        Object.assign(seconds, { type: 'number', inputMode: 'numeric', min: 30, max: 3600,
            step: 1, required: true, value: c.coReading?.interval || 180, id: 'co-setting-interval' });
        seconds.setAttribute('aria-label', '间隔秒数');
        const confirm = el('button', 'reading-pill reading-primary', '确定');
        confirm.type = 'submit';
        custom.noValidate = true;
        custom.hidden = selected !== -1;
        custom.append(seconds, el('span', '', '秒'), confirm);
        const apply = async patch => {
            if (!await savePreference(d, c, patch)) return;
            if (chat === c && run) run.since = 0;
            refresh();
            d.root.close();
        };
        custom.onsubmit = event => {
            event.preventDefault();
            if (!seconds.validity.valid) {
                d.status.textContent = '请输入 30 到 3600 之间的整数。';
                seconds.focus();
                return;
            }
            void apply({ rate: -1, interval: seconds.valueAsNumber });
        };
        for (const [rate, label, hint] of rates) {
            d.contents.append(choiceRow(label, hint, rate === selected, () => {
                if (rate !== -1) return apply({ rate });
                for (const option of d.contents.querySelectorAll('.reading-option')) {
                    option.setAttribute('aria-pressed', String(option === custom.previousElementSibling));
                }
                custom.hidden = false;
                seconds.focus();
                custom.scrollIntoView({ block: 'nearest' });
            }));
        }
        d.contents.append(custom);
        d.contents.querySelector('[aria-pressed=true]')?.focus();
    }
    function preferences(c, trigger) {
        const d = panel('共读设置', trigger, 'co-preferences', c.id);
        const person = el('div', 'co-person');
        person.append(face(c.avatar, nameOf(c)), el('strong', '', nameOf(c)), el('small', '', '仅对当前角色生效'));
        const group = el('div', 'co-preference-group');
        for (const [key, label] of [['talk','主动发表感想'], ['note','主动批注']]) {
            const toggle = button(label, async () => {
                const enabled = !c.coReading?.[key];
                if (await savePreference(d, c, { [key]: enabled })) {
                    toggle.setAttribute('aria-checked', String(enabled));
                    if (chat === c && run && enabled) run.since = 0;
                }
                toggle.focus({ preventScroll: true });
            });
            toggle.id = 'co-setting-' + key;
            toggle.className = 'co-pref-toggle';
            toggle.setAttribute('role', 'switch');
            toggle.setAttribute('aria-checked', String(!!c.coReading?.[key]));
            toggle.append(el('span'));
            group.append(toggle);
        }
        const frequency = button('主动互动频率', () => chooseRate(c, frequency, refresh));
        frequency.className = 'co-prompt-link';
        frequency.id = 'co-setting-rate';
        frequency.setAttribute('aria-haspopup', 'dialog');
        const currentRate = el('span');
        frequency.append(currentRate);
        function refresh() {
            const [value, title, hint] = rates.find(([rate]) => rate === c.coReading?.rate) || rates[1];
            currentRate.textContent = value === -1 ? '每 ' + (c.coReading.interval || 180) + ' 秒'
                : value === 0 ? title : title + ' · ' + hint.replace(/^每 /, '');
        }
        refresh();
        group.append(frequency);
        d.contents.append(person, group, el('p', 'co-caption',
            '只在阅读新片段时尝试互动。角色可以保持沉默，离开阅读页即暂停。'));
        const links = el('div', 'co-preference-group');
        for (const key of ['read', 'talk', 'note']) {
            const status = el('span', '', coChat.promptStatus(c, key));
            const link = button(promptNames[key], () => editPrompt(c, key, link, () => {
                status.textContent = coChat.promptStatus(c, key);
            }));
            link.className = 'co-prompt-link';
            link.id = 'co-prompt-' + key;
            link.setAttribute('aria-haspopup', 'dialog');
            link.append(status);
            links.append(link);
        }
        d.contents.append(el('h3', 'co-prompt-heading', '共读提示词'), links, el('p', 'co-caption',
            '互动时会将已读片段和近期讨论发给聊天服务。即使角色没有开口，也可能消耗额度。'));
    }
    get('co-preferences').onclick = event => {
        const d = panel('共读设置', event.currentTarget, 'co-people');
        d.contents.append(el('p', 'co-caption', db.characters.length ? '选择要设置的角色' : '先在通讯录里添加一位角色吧。'));
        for (const c of db.characters) {
            row(d, nameOf(c), '互动与提示词', btn => preferences(c, btn), face(c.avatar, nameOf(c)));
        }
    };
    async function decorateInvite(id, chatId, preview) {
        const [book, p] = await Promise.all([library.book(id), library.pair(id, chatId)]);
        if (!book || !preview.isConnected) return;
        const cover = el('span', 'co-mini-book', book.title.slice(0, 6));
        if (book.cover instanceof Blob) {
            const img = el('img');
            img.alt = '';
            const src = URL.createObjectURL(book.cover);
            img.onload = img.onerror = () => URL.revokeObjectURL(src);
            img.src = src;
            cover.append(img);
        }
        preview.append(cover, el('span', '', p?.chapter ? p.chapter + ' · 共读 ' + p.progress + '%' : '个人进度 ' + book.progress + '%'));
    }
    async function chooseBook(c, trigger, id, submit, joining) {
        const d = panel(joining ? '选择共读书籍' : '邀请' + nameOf(c) + '一起读', trigger);
        try {
            const books = (await library.books()).filter(supported);
            if (!d.root.open) return;
            if (!books.length) {
                d.contents.append(el('p', '', '书架里还没有文字书，先去添加一本吧。'));
                act(d, '打开书架', () => switchScreen('read-together-app'));
                return;
            }
            const field = el('textarea');
            if (!joining) {
                field.placeholder = '写一句邀请语（选填）';
                field.maxLength = 300;
                d.contents.append(field);
            }
            if (id && !books.some(b => b.id === id)) d.contents.append(el('p', '', '原书已移除，请重新选一本。'));
            let submitting = false;
            for (const b of books.filter(b => !books.some(item => item.id === id) || b.id === id)) {
                row(d, b.title, (b.author || b.format) + ' · ' + (joining ? '开始共读' : '发送邀请'), async () => {
                    if (submitting) return;
                    submitting = true;
                    try { await submit(b, field.value.trim()); d.root.close(); } finally { submitting = false; }
                });
            }
        } catch (error) { report(error, d.status); }
    }
    async function memories(chatId) {
        const list = (await library.pairsFor(chatId)).filter(p => p.chapter).slice(0, 3);
        return list.map(p => ({
            书名: p.title, 读至: p.chapter,
            讨论: p.messages.slice(-4).map(m => [m.role === 'user' ? find(chatId)?.myName : find(chatId)?.realName, m.text.slice(0, 150)]),
            批注: p.notes.filter(n => n.text).slice(-2).map(n => [n.quote.slice(0, 100), n.text.slice(0, 100)]),
            读后感: p.sessions.at(-1)?.reflection?.slice(0, 200)
        }));
    }
    const recent = async () => (await library.pairsFor()).filter(p => p.chatId && p.chapter && find(p.chatId));
    async function shelf(books) {
        const latest = get('co-latest');
        latest.hidden = true;
        latest.replaceChildren();
        try {
            const p = (await recent()).find(p => books.some(b => b.id === p.bookId));
            if (!p) return;
            const c = find(p.chatId);
            const btn = button('', () => void openBook(p.bookId, undefined, p.chatId));
            btn.className = 'co-row';
            const label = el('span');
            label.append(el('small', '', '最近共读 · ' + nameOf(c)), el('strong', '', '《' + p.title + '》 · ' + p.chapter));
            btn.append(face(c.avatar, nameOf(c)), label, el('span', '', '继续 ›'));
            latest.replaceChildren(btn);
            latest.hidden = false;
        } catch (error) { report(error, get('reading-shelf-status')); }
    }
    function recall(d, p) {
        if (!p.sessions.length && !p.messages.length && !p.notes.length) d.contents.append(el('p', '', '还没有留下共读回忆。'));
        for (const s of p.sessions.slice().reverse()) {
            const block = el('section', 'co-keepsake');
            block.append(el('small', '', new Date(s.date).toLocaleDateString() + ' · ' + time(s.seconds)),
                el('strong', '', s.chapter), el('p', '', s.reflection || s.stats));
            d.contents.append(block);
        }
        for (const n of p.notes) {
            d.contents.append(el('blockquote', '', n.quote), el('p', '', n.text || '划线'));
            for (const reply of n.replies) d.contents.append(line(reply, find(p.chatId)));
        }
        for (const m of p.messages) d.contents.append(line(m, find(p.chatId)));
    }
    get('co-recent').onclick = async event => {
        const d = panel('共读回忆', event.currentTarget);
        try {
            const all = await recent();
            if (!all.length) d.contents.append(el('p', '', '打开一本小说，点「邀请共读」，就可以一起读了。'));
            for (const p of all) {
                const c = find(p.chatId);
                row(d, p.title, nameOf(c) + ' · ' + p.chapter + ' · ' + time(p.seconds), btn => {
                    const detail = panel('和' + nameOf(c) + '的共读回忆', btn);
                    act(detail, '继续共读', () => openBook(p.bookId, undefined, p.chatId), true);
                    recall(detail, p);
                }, face(c.avatar, nameOf(c)));
            }
        } catch (e) { report(e, d.status); }
    };
    async function mount(session, chatId, personal = false) {
        const revision = ++mountId;
        const c = chatId && find(chatId);
        const book = session.book;
        const key = c?.id ?? '';
        const saved = await library.pair(book.id, key);
        if (session !== getSession() || mountId !== revision) return book;
        pair = saved || { bookId: book.id, chatId: key, title: book.title, notes: [], messages: [], snippets: [], sessions: [], seconds: 0 };
        chat = c || null;
        coChat.active = chat?.id;
        lastTick = Date.now();
        run = { seconds: 0, startNotes: pair.notes.length, startMessages: pair.messages.length, pages: new Set(), since: 0, last: '' };
        current = null;
        styles.apply();
        partner.replaceChildren();
        if (chat) {
            const label = el('span', 'co-label', nameOf(chat));
            partner.append(face(chat.myAvatar, chat.myName), face(chat.avatar, nameOf(chat)), label, el('span', 'co-time', '00:00'));
            avatar.replaceChildren(face(chat.avatar, nameOf(chat)));
            avatar.title = '和' + nameOf(chat) + '聊聊';
            floater.hidden = !!pair.hideAvatar;
            locate();
            if (saved && !personal && Number.isInteger(saved.position)) return saved;
        } else partner.textContent = '邀请共读';
        return book;
    }
    function position(change) {
        if (!chat || !pair) return false;
        Object.assign(pair, change, { chapter: chapter() });
        void store();
        return true;
    }
    function capture() {
        if (!chat || !textReady() || document.hidden) return;
        const view = excerpt(page, scroller);
        if (!view.text.trim()) { current = null; return; }
        current = view;
        const index = getSession().index;
        if (!pair.snippets.some(s => s.index === index && s.text === view.text)) {
            pair.snippets.push({ ...view, chapter: chapter(), index });
            pair.snippets = pair.snippets.slice(-8);
        }
    }
    function highlight() {
        if (textReady() && pair) markPage(page, pair.notes, getSession().index, notePanel, chat?.avatar);
    }
    function ready() {
        const ok = textReady() && page.textContent.trim();
        get('co-bar').hidden = !ok;
        if (!pair || !ok) return;
        menu.hidden = !chat;
        if (chat) {
            pair.chapter = chapter();
            run.pages.add(getSession().index);
            floater.hidden = !!pair.hideAvatar;
            avatar.hidden = false;
        }
        highlight();
        capture();
    }
    function pageLeaving() {
        request?.abort();
        request = null;
        current = null;
        selection.hidden = true;
        selected = null;
        bubble.hidden = floater.hidden = true;
        get('co-bar').hidden = true;
    }
    function stop() {
        ++mountId;
        if (chat) void store();
        clearTimeout(timer);
        drag = null;
        moved = false;
        pageLeaving();
        chat = pair = run = chatBox = null;
        coChat.active = null;
        reader.classList.remove('co-quiet');
        styles.apply();
    }
    async function change(id, personal) {
        const session = getSession();
        if (!session) return;
        savePosition();
        close();
        stop();
        session.status = 'loading';
        try {
            const point = await mount(session, id, personal);
            if (getSession() === session) await showPage(point.position || 0, point.offset || 0);
        } catch (error) { if (getSession() === session) report(error); }
    }
    function pick(trigger) {
        const d = panel('邀请共读', trigger);
        const book = getSession().book;
        d.contents.append(el('p', 'reading-status', '《' + book.title + '》 · 互动时会发送已读片段和讨论给聊天服务。'));
        if (!db.characters.length) d.contents.append(el('p', '', '先在通讯录里添加一位角色吧。'));
        for (const c of db.characters) {
            row(d, nameOf(c), c.id === chat?.id ? '正在共读' : '一起读这本书', async btn => {
                if (c.id === chat?.id) return close();
                const prior = await library.pair(book.id, c.id);
                if (!d.root.open) return;
                if (!prior) return change(c.id, true);
                const choice = panel('从哪里开始？', btn);
                row(choice, '继续上次共读', prior.chapter || positionLabel(book, prior.position), () => change(c.id, false));
                row(choice, '从个人进度开始', positionLabel(book, book.position), () => change(c.id, true));
            }, face(c.avatar, nameOf(c)));
        }
    }
    function line(m, c = chat) {
        const node = el('div', 'co-message ' + (m.role === 'user' ? 'co-mine' : 'co-theirs'));
        node.append(el('small', '', m.role === 'user' ? c?.myName || '' : nameOf(c)));
        if (m.quote) node.append(el('blockquote', '', m.quote));
        node.append(el('div', '', m.text));
        return node;
    }
    function popup(text) {
        if (!chat || chatBox?.root.open) return;
        bubble.textContent = text;
        bubble.hidden = false;
        floater.hidden = false;
        avatar.hidden = !!pair.hideAvatar;
        clearTimeout(timer);
        timer = setTimeout(() => {
            bubble.hidden = true;
            if (pair?.hideAvatar) floater.hidden = true;
        }, 6200);
    }
    function refreshLog() {
        if (!chatBox?.root.open) return;
        const { log } = chatBox;
        log.replaceChildren(...pair.messages.map(m => line(m)));
        if (!pair.messages.length) log.append(el('p', 'reading-status', '可以聊聊眼前的情节，也可以选中一句原文再来。'));
        log.scrollTop = log.scrollHeight;
    }
    async function ask(kind, note) {
        if (request) throw new Error('上一条还在回复，请稍等。');
        if (!chat || !textReady()) throw new Error('请先打开正文。');
        capture();
        const controller = request = new AbortController();
        const view = current || { start: 0, text: '' };
        const index = getSession().index;
        try {
            const result = await interact(chat, pair, kind, view, controller.signal, note);
            if (controller.signal.aborted || !chat || index !== getSession()?.index) return;
            run.since = 0;
            if (kind === 'end') return result.message;
            if (result.message && (kind !== 'auto' || chat.coReading?.talk)) {
                const msg = { role: 'assistant', text: result.message, index };
                if (note) note.replies.push(msg);
                else pair.messages.push(msg);
                refreshLog();
                if (kind === 'auto' || (!note && !chatBox?.root.open)) popup(msg.text);
            }
            if (result.note && chat.coReading?.note && page.textContent.startsWith(result.note.quote, result.note.start)) {
                pair.notes.push({ ...result.note, index });
                highlight();
                if (!result.message) popup('新批注 · ' + result.note.text);
            }
            await store();
        } finally { if (request === controller) request = null; }
    }
    function compose(trigger, quote = '') {
        const d = chatBox = panel('和' + nameOf(chat) + '聊聊', trigger, 'co-chat');
        bubble.hidden = true;
        const log = d.log = el('div', 'co-log');
        log.setAttribute('role', 'log');
        const form = el('form', 'co-send'), input = el('textarea');
        input.rows = 2;
        input.placeholder = '说说刚读到的这一段…';
        input.maxLength = 3000;
        input.value = pair.draft || '';
        input.oninput = () => { pair.draft = input.value; };
        const send = el('button', 'reading-pill reading-primary', '发送');
        send.type = 'submit';
        const citation = el('blockquote', '', quote);
        citation.hidden = !quote;
        form.append(input, send);
        d.contents.append(log, citation, form);
        const retry = act(d, '重新获取回复', () => reply());
        retry.hidden = pair.messages.at(-1)?.role !== 'user';
        const reply = async () => {
            retry.hidden = true;
            send.disabled = true;
            d.status.textContent = '正在回复…';
            try {
                await ask('chat');
                d.status.textContent = '';
            } catch (e) {
                if (d.root.open) { report(e, d.status); retry.hidden = false; }
            } finally { send.disabled = false; }
        };
        form.onsubmit = event => {
            event.preventDefault();
            if (send.disabled || !chat) return;
            if (request) { d.status.textContent = '上一条还在回复，请稍等。'; return; }
            const text = input.value.trim() || (quote ? '这句话你怎么看？' : '');
            if (!text) return;
            pair.messages.push({ role: 'user', text, quote, index: getSession().index });
            quote = pair.draft = input.value = '';
            citation.hidden = true;
            refreshLog();
            void store();
            void reply();
        };
        input.onkeydown = e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
        };
        refreshLog();
        d.root.addEventListener('close', () => {
            if (chatBox === d) { chatBox = null; if (pair) void store(); }
        });
        input.focus({ preventScroll: true });
    }
    function notePanel(n, trigger, fresh = false) {
        const d = panel(fresh ? '写批注' : '段落批注', trigger, 'co-note');
        d.contents.append(el('blockquote', '', n.quote));
        const entry = el('div', 'co-note-text');
        const replies = el('div', 'co-thread');
        const input = el('textarea');
        input.placeholder = fresh || !n.text ? '写下此刻的想法…' : '回复这条批注…';
        input.maxLength = 1600;
        const render = () => {
            entry.textContent = n.text || '';
            if (n.author === 'assistant') entry.prepend(face(chat?.avatar, nameOf(chat)));
            replies.replaceChildren(...n.replies.map(m => line(m)));
        };
        d.contents.append(entry, replies, input);
        render();
        const commit = async () => {
            const text = input.value.trim();
            if (!text) return;
            if (!n.text) n.text = text;
            else n.replies.push({ role: 'user', text });
            if (!pair.notes.includes(n)) pair.notes.push(n);
            input.value = '';
            render();
            highlight();
            if (await store() === false) throw new Error('批注暂时无法保存，请检查本机空间。');
            return true;
        };
        act(d, fresh || !n.text ? '保存批注' : '保存回复', async () => {
            if (await commit()) d.root.close();
        }, true);
        if (chat) act(d, '请' + nameOf(chat) + '回复', async btn => {
            await commit();
            if (!n.text) throw new Error('先写下一条批注吧。');
            d.status.textContent = '正在回复…';
            await ask('note', n);
            d.status.textContent = '';
            render();
            btn.scrollIntoView({ block: 'nearest' });
        });
        if (!fresh) {
            if (chat) act(d, '引用到共读聊天', btn => compose(btn, n.quote));
            act(d, '删除这条标记', btn => {
                const ask = panel('删除这条标记和回复？', btn);
                act(ask, '取消', () => ask.root.close());
                act(ask, '删除', async () => {
                    pair.notes = pair.notes.filter(item => item !== n);
                    highlight();
                    await store();
                    ask.root.close();
                    d.root.close();
                    trigger.closest?.('.co-row')?.remove();
                });
            });
        }
    }
    get('co-notes').onclick = event => {
        const d = panel('划线与批注', event.currentTarget);
        if (!pair.notes.length) d.contents.append(el('p', '', '长按或拖动选中一段文字，就能划线、写批注。'));
        for (const n of pair.notes) {
            row(d, n.quote, '第 ' + (n.index + 1) + ' 节 · ' + (n.text || '划线'), btn => notePanel(n, btn));
        }
    };
    document.addEventListener('selectionchange', () => {
        clearTimeout(delay);
        delay = setTimeout(() => {
            const s = getSelection();
            if (!textReady() || !pair || dialogs.some(d => d.open) || !s?.rangeCount || s.isCollapsed ||
                !page.contains(s.anchorNode) || !page.contains(s.focusNode)) {
                selection.hidden = true;
                return;
            }
            const range = s.getRangeAt(0);
            const prefix = document.createRange();
            prefix.selectNodeContents(page);
            prefix.setEnd(range.startContainer, range.startOffset);
            const quote = range.toString();
            if (!quote.trim()) return;
            selected = { quote, index: getSession().index, start: prefix.toString().length, text: '', author: 'user', replies: [] };
            selection.hidden = false;
            selection.lastElementChild.hidden = !chat;
        }, 100);
    });
    selection.onmousedown = e => e.preventDefault();
    [...selection.children].forEach((btn, i) => btn.onclick = async () => {
        const n = selected;
        if (!n || !pair) return;
        if (i === 0) {
            try { await navigator.clipboard.writeText(n.quote); }
            catch { report(new Error('复制失败，请使用系统复制。')); return; }
        }
        if (i === 3 && n.quote.length > 1600) { report(new Error('请选取 1600 字以内的片段。')); return; }
        selection.hidden = true;
        getSelection().removeAllRanges();
        if (i === 1) { pair.notes.push(n); highlight(); void store(); }
        if (i === 2) notePanel(n, get('co-notes'), true);
        if (i === 3 && chat) compose(partner, n.quote);
    });
    function locate() {
        const point = pair?.float;
        const w = reader.clientWidth, h = reader.clientHeight;
        const size = parseFloat(getComputedStyle(reader).getPropertyValue('--co-face')) || 50;
        floater.style.left = point ? Math.max(6, Math.min(w - size - 8, point.x * w)) + 'px' : '';
        floater.style.top = point ? Math.max(12, Math.min(h - size - 10, point.y * h)) + 'px' : '';
        floater.classList.toggle('co-top', !!point && point.y * h < 150);
        floater.classList.toggle('co-moved', !!point);
        floater.classList.toggle('co-left', !!point && point.x < .5);
    }
    window.addEventListener('resize', locate);
    avatar.onpointerdown = e => {
        drag = { x: e.clientX, y: e.clientY, left: floater.offsetLeft, top: floater.offsetTop };
        moved = false;
        avatar.setPointerCapture(e.pointerId);
    };
    avatar.onpointermove = e => {
        if (!drag || !pair) return;
        const x = e.clientX - drag.x, y = e.clientY - drag.y;
        if (Math.hypot(x, y) < 5 && !moved) return;
        moved = true;
        pair.float = { x: (drag.left + x) / reader.clientWidth, y: (drag.top + y) / reader.clientHeight };
        locate();
    };
    avatar.onlostpointercapture = () => { drag = null; if (moved) void store(); };
    avatar.onclick = e => { if (!moved || !e.detail) compose(avatar); moved = false; };
    bubble.onclick = () => compose(partner);
    partner.onclick = () => chat ? compose(partner) : pick(partner);
    page.addEventListener('click', e => {
        if (!textReady() || !getSelection().isCollapsed || e.target.closest('mark,button,a,img')) return;
        const rect = scroller.getBoundingClientRect();
        if (Math.abs(e.clientX - (rect.left + rect.width / 2)) < rect.width * .36 || reader.classList.contains('co-quiet')) {
            const old = scroller.scrollTop;
            reader.classList.toggle('co-quiet');
            scroller.scrollTop = old;
            capture();
        }
    });
    function finish(trigger) {
        const d = panel('共读纪念卡', trigger, 'co-summary');
        const stats = run.pages.size + ' 节 · ' + Math.max(0, pair.notes.length - run.startNotes) + ' 条标记 · ' +
            (pair.messages.length - run.startMessages) + ' 条消息';
        const record = { date: Date.now(), chapter: chapter(), seconds: run.seconds, stats, reflection: '' };
        const faces = el('div');
        faces.append(face(chat.myAvatar, chat.myName), el('span', '', ' ♡ '), face(chat.avatar, nameOf(chat)));
        const card = el('section', 'co-keepsake');
        const reflection = el('p');
        card.append(faces, el('strong', '', '《' + pair.title + '》'), el('p', '', '本次共读 ' + time(record.seconds)),
            el('small', '', stats), reflection);
        d.contents.append(card);
        const keep = async () => {
            if (!pair.sessions.includes(record)) pair.sessions.push(record);
            if (await store() === false) throw new Error('回忆还没存好，请稍后重试。');
        };
        const reflect = act(d, '请' + nameOf(chat) + '写读后感', async () => {
            d.status.textContent = '正在写读后感…';
            const text = await ask('end');
            if (!d.root.open || !text) return;
            d.status.textContent = '';
            reflection.textContent = record.reflection = text;
            if (pair.sessions.includes(record)) await store();
            reflect.hidden = true;
        });
        act(d, '查看回忆', btn => recall(panel('共读回忆', btn), pair));
        act(d, '继续阅读', close);
        act(d, '结束并保存到回忆', async () => {
            if (request) throw new Error('正在生成读后感，请稍等。');
            await keep();
            close();
            switchScreen('read-together-app');
        }, true);
    }
    menu.onclick = () => {
        const d = panel('共读选项', menu);
        d.contents.append(el('p', 'reading-status', nameOf(chat) + ' · 累计 ' + time(pair.seconds)));
        act(d, '共读设置', btn => preferences(chat, btn));
        act(d, '查看回忆', btn => recall(panel('共读回忆', btn), pair));
        act(d, '切换角色', pick);
        act(d, pair.hideAvatar ? '显示悬浮头像' : '隐藏悬浮头像', () => {
            floater.hidden = pair.hideAvatar = !pair.hideAvatar;
            avatar.hidden = false;
            bubble.hidden = true;
            void store();
            d.root.close();
        });
        if (pair.float) act(d, '恢复头像默认位置', () => {
            delete pair.float;
            locate();
            void store();
            d.root.close();
        });
        act(d, '回到个人进度', () => change(null));
        act(d, '结束共读', finish, true);
    };
    let lastTick = Date.now();
    function tick() {
        const now = Date.now();
        const elapsed = Math.floor((now - lastTick) / 1000);
        if (elapsed < 1) return;
        lastTick += elapsed * 1000;
        if (!chat || !textReady() || document.hidden || !reader.classList.contains('active')) return;
        if (dialogs.some(d => d.open && d.classList.contains('co-summary'))) return;
        pair.seconds += elapsed;
        run.seconds += elapsed;
        run.since += elapsed;
        partner.querySelector('.co-time').textContent = time(run.seconds);
        if (run.seconds % 20 === 0) void store();
        const prefs = chat.coReading || {};
        const wait = prefs.rate === -1 ? prefs.interval : prefs.rate ?? 300;
        if (request || !wait || run.since < wait || (!prefs.talk && !prefs.note) ||
            dialogs.some(d => d.open) || !selection.hidden || !current?.text || run.last === current.text) return;
        run.last = current.text;
        run.since = 0;
        void ask('auto').catch(error => { if (error.name !== 'AbortError') popup(error.message); });
    }
    setInterval(tick, 1000);
    document.addEventListener('visibilitychange', () => {
        lastTick = Date.now();
        if (document.hidden) {
            request?.abort();
            if (chat) void store();
        }
    });
    return { mount, stop, ready, capture, position, pageLeaving, chooseBook, memories, shelf, decorateInvite, editPrompt };
}
