(function () {
    'use strict';
    const inviteType = 'music_together_invite';
    const shareType = 'music_track_share';
    const settingId = 'setting-music-together-invites';
    const invitationPrompt = [
        '【一起听邀请】',
        '当聊到音乐、想分享一首歌，或当前对话适合一起听时，可以主动邀请。',
        '一次回复最多发一张邀请卡。已有邀请待回应，或正在一起听时，不重复发。',
        '要发邀请时，另起一行输出：',
        '<music-invite>{"song":"歌名","artist":"歌手","message":"邀请语"}</music-invite>'
    ].join('\n');
    const strip = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
    const enabled = chat => window.OVOMusicCore?.playbackEnabled && chat?.musicTogetherInvitesEnabled === true;
    const active = chat => window.MusicApp?.ui?.together?.id === chat.id;
    const pending = chat => (db.characters?.find(character => character.id === chat.id)?.history || chat.history || []).some(message => message.type === inviteType &&
        !message.isWithdrawn && message.musicTrack?.status === 'pending');
    const prompt = chat => enabled(chat) && !active(chat) && !pending(chat) ? invitationPrompt : '';
    let openingTrack = false;

    function loadSettings(chat) {
        const input = document.getElementById(settingId);
        if (input) input.checked = chat.musicTogetherInvitesEnabled === true;
    }

    function readSettings(chat) {
        const input = document.getElementById(settingId);
        if (input) chat.musicTogetherInvitesEnabled = input.checked;
    }

    function readReply(response) {
        let invite;
        // Ignore examples in thinking blocks and fenced code. Only independent command lines can send a card.
        const pattern = /(<(think|thinking)>[\s\S]*?(?:<\/\2>|(?![\s\S]))|^[ \t]*(\x60{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:^[ \t]*\3[ \t]*\r?$|(?![\s\S])))|^[ \t]*<music-invite>([^\r\n]*)<\/music-invite>[ \t]*\r?$/gim;
        const text = response.replace(pattern, (whole, protectedText, _thinking, _fence, payload) => {
            if (protectedText) return whole;
            if (!invite && payload.length <= 2000) {
                try {
                    const data = JSON.parse(payload);
                    const song = strip(data?.song, 250);
                    const artist = strip(data?.artist, 400);
                    const message = strip(data?.message, 300);
                    if (song && artist && message && !/[\r\n]/.test(song + artist)) invite = { song, artist, message };
                } catch (_) { /* A malformed invite line is not a chat message. */ }
            }
            return '';
        });
        return { text, invite };
    }

    function summary(message, chat) {
        const { song, artist, status } = message.musicTrack;
        const title = '《' + song + '》（' + artist + '）';
        const sender = strip(chat.realName, 100);
        const receiver = strip(chat.myName, 100);
        if (status === 'joined') return receiver ? receiver + '接受了' + title + '的一起听邀请。' : title + '的一起听邀请已接受。';
        if (status === 'declined') return receiver ? receiver + '跳过了' + title + '的一起听邀请。' : title + '的一起听邀请已跳过。';
        return sender && receiver ? sender + '邀请' + receiver + '一起听' + title + '。'
            : sender ? sender + '发出' + title + '的一起听邀请。' : title + '收到一条一起听邀请。';
    }

    function createInvite(chat, invite) {
        if (!invite || !prompt(chat)) return null;
        const message = { id: 'music_invite_' + generateUUID(), type: inviteType, role: 'assistant', senderId: chat.id,
            timestamp: Date.now(), musicTrack: { ...invite, status: 'pending' } };
        message.content = summary(message, chat);
        message.parts = [{ type: 'text', text: message.content }];
        return message;
    }

    function createShare(chat, track) {
        const content = '[一起听音乐] ' + track.name + ' — ' + track.artist + (track.album ? '，专辑：' + track.album : '');
        const message = { id: 'music_share_' + generateUUID(), type: shareType, role: 'user',
            senderId: 'user_me', timestamp: Date.now(), content, parts: [{ type: 'text', text: content }],
            musicTrack: { key: track.key, song: track.name, artist: track.artist, cover: track.cover } };
        const views = window.OvoChatViews;
        views?.tag(message, views.scope(chat, views.view(chat)));
        return message;
    }

    function cardData(message) {
        if (message.isWithdrawn || message.hiddenFromDisplay) return null;
        if ([inviteType, shareType].includes(message.type) && message.musicTrack?.song && message.musicTrack?.artist) {
            return message.musicTrack;
        }
        const legacy = message.role === 'user' && /^music-/.test(message.id || '') &&
            /^\[一起听音乐\] (.+?) — (.+?)(?:，专辑：.*)?$/.exec(message.content || '');
        return legacy ? { song: legacy[1], artist: legacy[2] } : null;
    }

    function historyMessage(message, chat) {
        if (message.type !== inviteType || !cardData(message)) return message;
        const content = '[system: ' + summary(message, chat) + ']';
        return { ...message, role: 'system', content, parts: [{ type: 'text', text: content }] };
    }

    function versionFields(message) {
        if (!message.musicTrack || ![inviteType, shareType].includes(message.type)) return {};
        return { type: message.type, musicTrack: { ...message.musicTrack } };
    }

    function element(tag, className, value = '') {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = value;
        return node;
    }

    function artwork(className, fallback, source) {
        const holder = element('span', className, fallback);
        holder.setAttribute('aria-hidden', 'true');
        const url = window.OVOMusicCore.mediaUrl(source);
        if (url) {
            const image = document.createElement('img');
            image.alt = '';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('error', () => image.remove(), { once: true });
            image.src = url;
            holder.append(image);
        }
        return holder;
    }

    function render(message, chat, data) {
        const invite = message.type === inviteType;
        const wrapper = element('div', 'message-wrapper music-chat-message ' + (invite ? 'received' : 'sent'));
        wrapper.tabIndex = -1;
        wrapper.dataset.id = message.id;
        const main = element('div', 'music-chat-main');
        if (invite) {
            const initial = Array.from(strip(chat.realName || chat.name, 100))[0] || '♪';
            wrapper.append(artwork('music-chat-avatar', initial, chat.avatar));
            if (data.message) main.append(element('p', 'music-chat-invitation', data.message));
        }
        const card = element('section', 'music-chat-card');
        const heading = element('h3', 'music-chat-card-title');
        const icon = element('span', 'music-chat-card-icon', invite ? '♡' : '♪');
        icon.setAttribute('aria-hidden', 'true');
        heading.append(icon, document.createTextNode(invite ? '一起听邀请' : '分享歌曲'));
        card.append(heading);
        const track = element('div', 'music-chat-track');
        const cover = artwork('music-chat-cover', '♪', data.cover);
        const labels = element('div', 'music-chat-track-labels');
        labels.append(element('strong', '', data.song), element('small', '', data.artist));
        track.append(cover, labels);
        card.append(track);
        const actions = element('div', 'music-chat-actions');
        const feedback = element('span', 'music-chat-feedback');
        feedback.setAttribute('role', 'status');
        if (data.status === 'joined') feedback.textContent = '已加入一起听';
        if (data.status === 'declined') feedback.textContent = '已跳过邀请';
        actions.append(feedback);

        const stillHere = () => wrapper.isConnected && currentChatId === chat.id && currentChatType === 'private' && chat.history.includes(message);
        async function act(decision) {
            const startsMusic = decision !== 'declined';
            if (!stillHere() || (startsMusic && openingTrack)) return;
            if (startsMusic) openingTrack = true;
            const controls = [...actions.querySelectorAll('button')];
            controls.forEach(control => { control.disabled = true; });
            try {
                if (startsMusic) feedback.textContent = '正在找歌…';
                const found = startsMusic ? await window.MusicApp.resolveSharedTrack(data) : null;
                if (!stillHere()) return;
                if (decision !== 'open') {
                    const previous = { track: { ...data }, content: message.content, parts: message.parts };
                    data.status = decision;
                    if (found) { data.key = found.key; data.cover = found.cover; }
                    message.content = summary(message, chat);
                    message.parts = [{ type: 'text', text: message.content }];
                    let saved = false;
                    try { saved = await saveCharacter(chat.id); }
                    finally {
                        if (!saved) {
                            if (found) { delete data.key; delete data.cover; }
                            Object.assign(data, previous.track);
                            message.content = previous.content;
                            message.parts = previous.parts;
                        }
                    }
                    if (!saved) throw new Error('邀请状态保存失败，请重试');
                    if (!stillHere()) return;
                    const replacement = render(message, chat, data);
                    wrapper.replaceWith(replacement);
                    const focusTarget = replacement.querySelector('button') || replacement.querySelector('.music-chat-feedback');
                    focusTarget.tabIndex = focusTarget.tagName === 'BUTTON' ? 0 : -1;
                    focusTarget.focus({ preventScroll: true });
                    renderChatList();
                }
                if (found) window.MusicApp.openSharedTrack(found, chat.id, message.id, decision === 'joined');
            } catch (error) {
                feedback.textContent = error.message || '无法打开歌曲，请重试';
            } finally {
                controls.forEach(control => { control.disabled = false; });
                if (startsMusic) openingTrack = false;
            }
        }

        function button(label, decision, primary = false) {
            const control = element('button', primary ? 'music-chat-primary' : '', label);
            control.type = 'button';
            control.addEventListener('click', () => void act(decision));
            return control;
        }
        if (data.status === 'pending') actions.append(button('暂不加入', 'declined'), button('加入一起听', 'joined', true));
        else if (!invite || data.status === 'joined') actions.append(button('在音乐里打开', 'open'));
        card.append(actions);
        main.append(card);
        wrapper.append(main);
        return wrapper;
    }

    window.MusicTogetherChat = { loadSettings, readSettings, prompt, readReply, createInvite, createShare, cardData, historyMessage, versionFields, render };
})();
