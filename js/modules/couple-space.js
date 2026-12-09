(function () {
    'use strict';

    const root = document.getElementById('couple-space-app');
    if (!root) return;
    const scroll = root.querySelector('.couple-scroll');
    const dialog = root.querySelector('dialog');
    const dialogBody = dialog.querySelector('.couple-dialog-content');
    const fields = Object.fromEntries([...root.querySelectorAll('[data-couple-field]')]
        .map(element => [element.dataset.coupleField, element]));
    const number = new Intl.NumberFormat('zh-CN');
    const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
    let selectedId;
    let returnRoute;
    let dialogTrigger;
    let dialogEntry;
    let goingBack = false;
    let latestPhoto;
    let latestPoll;
    let photos = [];
    const chatScreens = new Set(['chat-room-screen', 'chat-settings-screen', 'memory-journal-screen']);

    const character = () => db.characters.find(chat => chat.id === selectedId);
    const nameOf = chat => chat.remarkName?.trim() || chat.realName?.trim() || chat.name?.trim() || '未命名联系人';
    const field = (key, value) => { fields[key].textContent = value; };

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function icon(name) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const use = document.createElementNS(svg.namespaceURI, 'use');
        svg.setAttribute('aria-hidden', 'true');
        use.setAttribute('href', `#couple-icon-${name}`);
        svg.append(use);
        return svg;
    }

    function imageUrl(value) {
        if (typeof value !== 'string' || !value.trim()) return '';
        try {
            const url = new URL(value, document.baseURI);
            if (['https:', 'http:', 'blob:'].includes(url.protocol) || /^data:image\/[a-z0-9.+-]+[;,]/i.test(value)) return url.href;
            if (url.protocol === 'file:' && !/^[a-z][a-z0-9+.-]*:/i.test(value)) return url.href;
        } catch { /* Invalid saved image. */ }
        return '';
    }

    function renderImage(container, url, placeholder, label = '') {
        container.replaceChildren(icon(placeholder));
        if (!url) return;
        const image = document.createElement('img');
        image.alt = label;
        image.decoding = 'async';
        image.addEventListener('error', () => image.remove(), { once: true });
        image.src = url;
        container.append(image);
    }

    function dateFor(value) {
        if (!value) return null;
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date : null;
    }

    function dateDay(date) {
        return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    }

    function renderJournal(journals) {
        const rows = journals.slice(0, 2).map(journal => {
            const row = element('button', 'couple-journal-row');
            row.type = 'button';
            row.dataset.coupleAction = 'journal';
            if (journal.id && journal.range && !journal.isGenerating) row.dataset.journalId = journal.id;
            const date = dateFor(journal.createdAt);
            const marker = element('span', 'couple-entry-date', date ? `${date.getMonth() + 1}月` : '日记');
            if (date) marker.append(element('b', '', String(date.getDate()).padStart(2, '0')));
            const copy = element('span', 'couple-entry-text');
            copy.append(element('strong', '', journal.title || '未命名日记'));
            if (journal.content) copy.append(element('small', '', journal.content));
            row.append(marker, copy);
            return row;
        });
        fields.journal.replaceChildren(...(rows.length ? rows : [element('p', 'couple-empty couple-empty-row', '还没有回忆日记')]));
    }

    function render() {
        const chat = character();
        const persona = db.myPersonaPresets?.find(item => item.id === db.activePersonaId) || db.myPersonaPresets?.[0];
        const ownName = chat ? chat.myName?.trim() : persona?.name?.trim();
        field('own-name', ownName || '当前身份');
        fields['own-name'].title = ownName || '';
        field('partner-name', chat ? nameOf(chat) : '还未选择');
        fields['partner-name'].title = chat ? nameOf(chat) : '';
        field('partner-status', chat?.showStatus !== false && chat?.status?.trim() || (chat ? '聊天对象' : '小窝对象'));
        fields['partner-status'].title = fields['partner-status'].textContent;
        field('pair-status', chat ? '双人小窝' : '等待选择');
        field('poke', '点爱心戳一戳');
        renderImage(fields['own-avatar'], imageUrl(chat ? chat.myAvatar : persona?.avatar), 'person');
        renderImage(fields['partner-avatar'], imageUrl(chat?.avatar), 'person');

        let history = chat?.history || [];
        let firstDay = Infinity;
        for (const message of history) {
            if (!message || message.isDeleted || message.isHidden) continue;
            const date = dateFor(message.timestamp);
            if (date && ['user', 'assistant'].includes(message.role) && !String(message.type || '').includes('notice') && message.type !== 'poke') {
                firstDay = Math.min(firstDay, dateDay(date));
            }
        }
        field('days', Number.isFinite(firstDay) ? number.format(Math.max(1, dateDay(new Date()) - firstDay + 1)) : '—');

        if (chat && window.OvoChatViews) history = window.OvoChatViews.displayHistory(chat);
        latestPhoto = latestPoll = undefined;
        photos = [];
        for (const message of history) {
            if (!message || message.isDeleted || message.isHidden) continue;
            const date = dateFor(message.timestamp);
            const timestamp = date?.getTime() || 0;
            if (window.PollSystem?.isPoll(message) && (!latestPoll || timestamp >= latestPoll.timestamp)) {
                latestPoll = { message, timestamp };
            }
            const version = message._imageVersions?.[message._currentImageIndex];
            const parts = Array.isArray(message.parts) ? message.parts : [];
            const images = parts.filter(part => part?.type === 'image').map(part => part.data);
            const urls = new Set([...images, version?.imageUrl || message.novelAiImageUrl].map(imageUrl).filter(Boolean));
            for (const url of urls) photos.push({ url, date, timestamp, id: message.id, sender: message.role === 'user' ? ownName : nameOf(chat) });
        }

        photos.sort((a, b) => b.timestamp - a.timestamp);
        latestPhoto = photos[0];
        field('photo-count', `${number.format(photos.length)} 张照片`);
        field('photo-caption', latestPhoto ? (latestPhoto.sender ? `${latestPhoto.sender}的照片` : '聊天照片') : '还没有聊天照片');
        field('photo-date', latestPhoto?.date ? shortDate.format(latestPhoto.date) : '');
        renderImage(fields.photo, latestPhoto?.url, 'camera', latestPhoto ? '最近一张聊天照片' : '');

        const poll = latestPoll?.message.poll;
        const ended = poll && (poll.status === 'closed' || (poll.endsAt > 0 && poll.endsAt <= Date.now()));
        field('poll-question', poll?.question || '下一次约会，想做什么？');
        field('poll-note', poll ? '最近一条聊天投票' : '用聊天投票一起做决定');
        field('poll-status', poll ? (ended ? '已结束' : '进行中') : '一起选');
        field('poll-button', poll ? '去看看' : '去提问');

        const journals = (chat?.memoryJournals || []).filter(Boolean).sort((a, b) => (dateFor(b.createdAt) || 0) - (dateFor(a.createdAt) || 0));
        const balance = db.piggyBank?.balance;
        field('balance', typeof balance === 'number' && Number.isFinite(balance) ? `¥${number.format(balance)}` : '存钱罐');
        field('journal-count', `${number.format(journals.length)} 篇日记`);
        renderJournal(journals);
    }

    function row(label, action) {
        const button = element('button', 'couple-dialog-row');
        button.type = 'button';
        button.dataset.coupleAction = action;
        button.append(element('span', '', label), icon('next'));
        return button;
    }

    function openDialog(title, rows, trigger) {
        if (goingBack) return;
        dialog.querySelector('h2').textContent = title;
        dialogBody.replaceChildren(...rows);
        dialogBody.scrollTop = 0;
        if (dialog.open) { dialog.querySelector('[data-couple-action="close"]').focus(); return; }
        dialogTrigger = trigger;
        dialog.showModal();
        dialogEntry = Date.now();
        window.history.pushState({ ...window.history.state, ovoCoupleDialog: dialogEntry }, '');
    }

    function closeDialog(fromHistory = false) {
        if (!dialog.open) return;
        dialog.close();
        dialogTrigger?.focus({ preventScroll: true });
        dialogTrigger = undefined;
        if (!fromHistory && window.history.state?.ovoCoupleDialog === dialogEntry) {
            goingBack = true;
            window.history.back();
        }
        dialogEntry = undefined;
    }

    window.addEventListener('popstate', event => {
        goingBack = false;
        if (dialog.open && event.state?.ovoCoupleDialog !== dialogEntry) closeDialog(true);
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
    dialog.addEventListener('click', event => { if (event.target === dialog) closeDialog(); });

    function choosePartner(trigger) {
        const rows = db.characters.map(chat => {
            const option = row(nameOf(chat), 'select-partner');
            option.dataset.partnerId = chat.id;
            option.setAttribute('aria-pressed', String(chat.id === selectedId));
            const avatar = element('span', 'couple-avatar');
            renderImage(avatar, imageUrl(chat.avatar), 'person');
            option.prepend(avatar);
            return option;
        });
        openDialog('选择小窝对象', rows.length ? rows : [element('p', 'couple-empty', '通讯录里还没有联系人。添加联系人后就可以在这里选择。')], trigger);
    }

    function openAlbum(trigger) {
        const rows = photos.map((photo, index) => {
            const label = [photo.sender, photo.date && shortDate.format(photo.date)].filter(Boolean).join(' · ');
            const item = row(label || '聊天照片', 'photo-message');
            item.dataset.photoIndex = index;
            const preview = element('span', 'couple-photo-preview');
            renderImage(preview, photo.url, 'camera');
            preview.querySelector('img')?.setAttribute('loading', 'lazy');
            item.prepend(preview);
            return item;
        });
        openDialog('聊天相册', rows.length ? rows : [element('p', 'couple-empty', '这段聊天还没有照片。')], trigger);
    }

    function leave(trigger, destination, open) {
        const focus = dialogTrigger || trigger;
        closeDialog();
        open();
        if (document.getElementById(destination)?.classList.contains('active')) {
            returnRoute = { destination, focus, chatId: chatScreens.has(destination) ? selectedId : undefined };
        }
    }

    function openChat(trigger, messageId, action) {
        const chat = character();
        leave(trigger, 'chat-room-screen', () => {
            openChatRoom(chat.id, 'private', { focusMessageId: messageId });
            action?.();
        });
    }

    function openJournal(trigger) {
        leave(trigger, 'memory-journal-screen', () => {
            openChatRoom(selectedId, 'private');
            document.getElementById('memory-journal-btn').click();
            if (trigger.dataset.journalId) {
                const entry = document.querySelector(`#memory-journal-screen .journal-card[data-id="${CSS.escape(trigger.dataset.journalId)}"]`);
                entry?.click();
                if (entry && document.getElementById('memory-journal-detail-screen')?.classList.contains('active')) {
                    returnRoute = { destination: 'memory-journal-screen', focus: trigger, chatId: selectedId };
                }
            }
        });
    }

    async function poke(trigger, chat) {
        if (!chat.pokeEnabled) { field('poke', '请先在聊天设置开启拍一拍'); return; }
        trigger.disabled = true;
        try {
            const message = await window.PokeSystem.sendFromCoupleSpace(chat.id);
            if (chat !== character() || !root.classList.contains('active')) return;
            field('poke', message ? '已戳一戳' : '这次没发出，稍后再试');
            if (!message) return;
            if (chat.pokeVibrationEnabled !== false) triggerHapticFeedback('light');
            const hearts = root.querySelector('.couple-hearts');
            for (const left of [32, 44, 56, 68]) {
                const heart = element('span', '');
                heart.style.left = `${left}%`;
                heart.append(icon('heart'));
                hearts.append(heart);
                setTimeout(() => heart.remove(), 900);
            }
        } catch (error) {
            if (chat === character()) field('poke', '这次没发出，稍后再试');
            console.error('情侣空间拍一拍失败', error);
        } finally {
            trigger.disabled = false;
        }
    }

    const tabs = { bank: 'piggy-bank-screen', reading: 'read-together-app', timer: 'pomodoro-screen' };
    const needsPartner = new Set(['compose', 'photos', 'photo-message', 'journal', 'chat', 'poke', 'poll', 'new-poll', 'send-photo', 'settings']);
    root.addEventListener('click', event => {
        const trigger = event.target.closest('[data-couple-action]');
        if (!trigger) return;
        const action = trigger.dataset.coupleAction;
        const chat = character();
        if (needsPartner.has(action) && !chat) { choosePartner(trigger); return; }
        if (Object.hasOwn(tabs, action)) { leave(trigger, tabs[action], () => switchScreen(tabs[action])); return; }
        switch (action) {
            case 'home': scroll.scrollTo({ top: 0 }); break;
            case 'timeline': root.querySelector('.couple-journal').scrollIntoView({ block: 'end' }); break;
            case 'partners': choosePartner(trigger); break;
            case 'select-partner': selectedId = trigger.dataset.partnerId; closeDialog(); render(); break;
            case 'close': closeDialog(); break;
            case 'compose': openDialog('新增互动', [row('发一张照片', 'send-photo'), row('发起投票', 'new-poll')], trigger); break;
            case 'photos': openAlbum(trigger); break;
            case 'photo-message': openChat(trigger, photos[Number(trigger.dataset.photoIndex)]?.id); break;
            case 'send-photo': openChat(trigger, undefined, () => document.getElementById('image-upload-input').click()); break;
            case 'poll':
                if (latestPoll) { openChat(trigger, latestPoll.message.id); break; }
                openChat(trigger, undefined, () => window.PollSystem.openComposer()); break;
            case 'new-poll': openChat(trigger, undefined, () => window.PollSystem.openComposer()); break;
            case 'journal': openJournal(trigger); break;
            case 'favorites': leave(trigger, 'favorites-screen', openFavoritesScreen); break;
            case 'settings':
                leave(trigger, 'chat-settings-screen', () => {
                    openChatRoom(chat.id, 'private');
                    document.getElementById('chat-settings-btn').click();
                });
                break;
            case 'chat': openChat(trigger); break;
            case 'poke': void poke(trigger, chat); break;
        }
    });

    window.OVOCoupleSpace = {
        onScreen(target, previous) {
            if (target !== root.id) {
                closeDialog();
                if (['home-screen', 'chat-list-screen', 'more-screen', 'contacts-screen'].includes(target)) returnRoute = undefined;
                return;
            }
            const focus = returnRoute?.destination === previous ? returnRoute.focus : undefined;
            returnRoute = undefined;
            render();
            if (focus) {
                const journal = focus.dataset.journalId;
                const target = focus.isConnected ? focus : journal && fields.journal.querySelector(`[data-journal-id="${CSS.escape(journal)}"]`);
                (target || root.querySelector(`[data-couple-action="${focus.dataset.coupleAction}"]`))?.focus({ preventScroll: true });
            } else {
                scroll.scrollTop = 0;
            }
            this.updateClock();
        },
        backTarget(button) {
            const screen = button?.closest('.screen.active');
            if (screen && screen.id === returnRoute?.destination && (!returnRoute.chatId || returnRoute.chatId === currentChatId)) return root.id;
        },
        updateClock(time = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })) {
            field('clock', time);
        },
    };
})();
