const wallpaperSceneDocument = `<!doctype html><html lang="zh-CN"><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="wallpaper-scene-preview">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: file: data: blob:; style-src 'unsafe-inline' https: http: file:; font-src https: http: file: data: blob:; form-action 'none'; base-uri 'none'">
</head><body></body></html>`;

function getWallpaperPreviewChats() {
    const entries = [
        ...db.characters.map(chat => ({ chat, type: 'private' })),
        ...db.groups.map(chat => ({ chat, type: 'group' })),
    ];
    return entries.map(entry => {
        const { chat, type } = entry;
        return {
            ...entry,
            id: `${type}:${chat.id}`,
            name: chat.remarkName || chat.realName || chat.name || (type === 'group' ? '群聊' : '聊天'),
            lastActive: chat.history?.at(-1)?.timestamp || 0,
        };
    }).sort((a, b) => b.lastActive - a.lastActive);
}

function getWallpaperPreviewMessages(chat, type) {
    const history = type === 'private' ? filterArchivedNodeMessages(chat) : chat.history || [];
    const messages = [];

    for (let index = history.length - 1; index >= 0 && messages.length < 5; index--) {
        const message = history[index];
        if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') continue;
        if (message.hiddenFromDisplay || message.isThinking || message.isStatusUpdate || message.isTransferAction ||
            message.isMomentsActivity || message.isWithdrawn || message.interactive || message.poll || message.isNodeSummaryMsg) continue;
        if (message.type && message.type !== 'text') continue;

        const raw = message.content.replace(/\[发送时间[：:][^\]]*\]/g, '').trim();
        const wrapped = raw.match(/^\[[^\]\n]+?的消息[：:]([\s\S]*)\]$/);
        if (!raw || (raw.startsWith('[') && !wrapped) || /<\/?[a-z][^>]*>|^data:|^https?:\S+\.(?:jpg|jpeg|png|gif|webp|bmp|svg)(?:[?#]|$)/i.test(raw)) continue;
        const name = type === 'private' ? chat.myName : chat.me?.nickname;
        let text = (wrapped ? wrapped[1] : raw).trim();
        if (name) text = text.replaceAll('{{user}}', name);
        if (text) messages.unshift({ message, text });
    }

    return messages;
}

function appendWallpaperPreviewMessage(container, entry, item, previous) {
    const { chat, type } = entry;
    const { message, text } = item;
    const doc = container.ownerDocument;
    const sent = message.role === 'user';
    const side = sent ? 'sent' : 'received';
    const member = type === 'group' && !sent ? chat.members?.find(person => person.id === message.senderId) : null;
    const avatar = sent ? (chat.myAvatar || chat.me?.avatar) : (member?.avatar || chat.avatar);
    const theme = colorThemes[chat.theme] || colorThemes.white_pink;
    const groupMessage = type === 'group' && !sent;
    const continuous = previous?.role === message.role && previous?.senderId === message.senderId;

    const wrapper = doc.createElement('div');
    wrapper.className = `message-wrapper ${side}`;
    if (groupMessage) wrapper.classList.add('group-message');
    const row = doc.createElement('div');
    row.className = 'message-bubble-row';

    const info = doc.createElement('div');
    info.className = 'message-info';
    if (avatar && chat.avatarMode !== 'hidden' && !(sent && chat.avatarMode === 'kkt')) {
        const image = doc.createElement('img');
        image.className = 'message-avatar';
        image.alt = '';
        image.src = avatar;
        if (continuous && ['kkt', 'merge'].includes(chat.avatarMode)) image.classList.add('avatar-invisible');
        info.append(image);
    }
    if (info.childElementCount) row.append(info);

    const bubble = doc.createElement('div');
    bubble.className = `message-bubble ${side}`;
    if (!chat.useCustomBubbleCss || !chat.customBubbleCss) {
        applyBuiltInBubbleColors(bubble, theme, side);
    }
    const content = doc.createElement('span');
    content.className = 'bubble-content';
    content.textContent = text;
    bubble.append(content);
    if (chat.showTimestamp && message.timestamp) {
        const time = doc.createElement('span');
        time.className = 'message-time';
        time.textContent = formatTimestampByFormat(message.timestamp, chat);
        if (chat.timestampStyle === 'avatar') {
            info.append(time);
            if (!info.parentNode) row.append(info);
        } else {
            bubble.append(time);
        }
    }

    if (groupMessage) {
        const group = doc.createElement('div');
        group.className = 'group-msg-content';
        if (member?.groupNickname || member?.name) {
            const nickname = doc.createElement('div');
            nickname.className = 'group-nickname';
            nickname.textContent = member.groupNickname || member.name;
            group.append(nickname);
        }
        group.append(bubble);
        row.append(group);
    } else {
        row.append(bubble);
    }
    wrapper.append(row);
    container.append(wrapper);
}

function buildWallpaperChatPreview(frameDocument, entry) {
    const source = document.getElementById('chat-room-screen');
    const screen = frameDocument.importNode(source, false);
    screen.className = 'screen active';
    const header = frameDocument.importNode(source.querySelector('#chat-room-header-default'), true);
    const main = frameDocument.importNode(source.querySelector('main.content'), false);
    const messageArea = frameDocument.importNode(source.querySelector('#message-area'), false);
    const composer = frameDocument.importNode(source.querySelector('.chat-input-wrapper'), false);
    const input = frameDocument.importNode(source.querySelector('#message-input-default'), true);
    input.querySelector('#message-input').value = '';
    input.querySelector('#message-input').removeAttribute('value');
    input.querySelector('#get-reply-btn').style.display = '';
    input.querySelector('#send-message-btn').style.display = 'none';
    composer.append(input);

    const chat = entry?.chat;
    header.style.removeProperty('display');
    header.querySelector('#chat-room-title').textContent = entry?.name || '聊天';
    header.classList.toggle('title-centered', chat?.titleLayout === 'center');
    header.querySelector('#char-status-btn').style.display = entry?.type === 'private' && chat.statusPanel?.enabled ? 'flex' : 'none';
    header.querySelector('#gossip-badge').style.display = 'none';
    header.querySelector('#peek-btn').style.display = entry?.type !== 'group' || chat.allowGossip ? 'flex' : 'none';
    header.querySelector('#chat-room-subtitle').style.display = entry?.type === 'private' && chat.showStatus !== false ? 'flex' : 'none';
    header.querySelector('#chat-room-status-text').textContent = chat?.status || '在线';
    if (chat) {
        screen.classList.toggle('show-timestamp', Boolean(chat.showTimestamp));
        screen.classList.toggle('disable-blur', chat.bubbleBlurEnabled === false);
        screen.classList.add(chat.timestampStyle === 'avatar' ? 'timestamp-style-avatar' : 'timestamp-style-bubble');
        if (chat.id && !/\s/.test(chat.id)) screen.classList.add(`chat-active-${chat.id}`);
        screen.style.setProperty('--chat-avatar-radius', `${chat.avatarRadius ?? 50}%`);
        const messages = getWallpaperPreviewMessages(chat, entry.type);
        messages.forEach((message, index) => appendWallpaperPreviewMessage(messageArea, entry, message, messages[index - 1]?.message));
        if (chat.useCustomBubbleCss && chat.customBubbleCss) {
            const style = frameDocument.createElement('style');
            style.textContent = processTemplate(chat.customBubbleCss, chat, { css: true, chatType: entry.type });
            screen.append(style);
        }
    }

    main.append(messageArea);
    screen.append(header, main, composer);
    return screen;
}

function buildWallpaperCallPreview(frameDocument, entry) {
    const source = document.getElementById('vc-scene-call');
    const screen = frameDocument.importNode(source, false);
    screen.className = 'vc-scene';
    screen.style.removeProperty('display');
    screen.style.removeProperty('opacity');
    for (const selector of ['.vc-call-header', '#vc-chat-container', '#vc-chat-toggle-btn', '.vc-controls-wrapper']) {
        screen.append(frameDocument.importNode(source.querySelector(selector), true));
    }
    screen.querySelector('#vc-call-name').textContent = entry?.name || '通话';
    screen.querySelector('#vc-call-timer').textContent = '00:00:00';
    const avatar = entry?.chat.avatar;
    screen.querySelector('#vc-call-avatar').style.backgroundImage = avatar ? `url(${JSON.stringify(avatar)})` : 'none';
    screen.querySelector('#vc-minimize-btn')?.remove();
    screen.querySelector('#vc-chat-container').replaceChildren();
    screen.querySelector('#vc-chat-container').classList.remove('vc-chat-collapsed');
    return screen;
}

function mountWallpaperScene(frameDocument, scene, entry, draft) {
    let screen;
    if (scene === 'chat') screen = buildWallpaperChatPreview(frameDocument, entry);
    else if (scene === 'call') screen = buildWallpaperCallPreview(frameDocument, entry);
    else {
        screen = frameDocument.importNode(document.getElementById('home-screen'), true);
        screen.classList.add('active');
        screen.style.removeProperty('display');
    }

    // Only the pictured interface is mounted; action handlers and embedded apps are never run here.
    for (const element of screen.querySelectorAll('script, iframe, object, embed, audio, video, meta, base, link')) element.remove();
    const shell = frameDocument.createElement('div');
    shell.className = 'phone-screen';
    shell.inert = true;
    const statusBar = document.querySelector('.phone-screen > .home-top-statusbar');
    if (statusBar) shell.append(frameDocument.importNode(statusBar, true));
    shell.append(screen);

    const clip = document.getElementById('heart-clip')?.closest('svg');
    frameDocument.body.replaceChildren();
    if (clip) frameDocument.body.append(frameDocument.importNode(clip, true));
    frameDocument.body.append(shell);
    paintWallpaperBackground(screen, draft.src, draft.src ? draft : null);

    const messageArea = screen.querySelector('#message-area');
    if (messageArea) messageArea.scrollTop = messageArea.scrollHeight;
    return screen;
}

function copyWallpaperPreviewStyles(frameDocument) {
    const stylesReady = [];
    for (const node of document.head.querySelectorAll('style:not(.dynamic-chat-style-tag), link[rel="stylesheet"]')) {
        if (node.disabled) continue;
        const style = frameDocument.importNode(node, true);
        if (node.tagName === 'LINK') {
            style.href = node.href;
            if (new URL(node.href).origin === location.origin) {
                stylesReady.push(new Promise(resolve => {
                    style.addEventListener('load', resolve, { once: true });
                    style.addEventListener('error', resolve, { once: true });
                }));
            }
        }
        frameDocument.head.append(style);
    }

    const layout = frameDocument.createElement('style');
    layout.textContent = 'html, body, .phone-screen { width: 100%; height: 100%; margin: 0; } .phone-screen > .screen { animation: none; min-height: 0; }';
    frameDocument.head.append(layout);
    if (db.fontUrl?.startsWith('local')) {
        for (const font of document.fonts) {
            if (font.family === 'CustomGlobalFont') frameDocument.fonts.add(font);
        }
    }
    return Promise.all(stylesReady);
}

function makeWallpaperSceneFrame(frame) {
    const appearanceKeys = ['src', 'ratio', 'scale', 'x', 'y', 'dim'];
    let frameDocument;
    let mountedScreen;
    let requested;
    let rendered;

    function render() {
        if (!frameDocument || !requested) return;
        const { scene, entry, draft, refresh } = requested;
        frameDocument.documentElement.dataset.ovoTheme = document.documentElement.dataset.ovoTheme || 'light';
        frameDocument.body.classList.toggle('night-mode-active', document.body.classList.contains('night-mode-active'));
        if (refresh || rendered?.scene !== scene || rendered?.entry?.id !== entry?.id) {
            frameDocument.documentElement.style.cssText = document.documentElement.style.cssText;
            frameDocument.body.className = document.body.className;
            if (mountedScreen) paintWallpaperBackground(mountedScreen, '', null);
            mountedScreen = mountWallpaperScene(frameDocument, scene, entry, draft);
        } else if (appearanceKeys.some(key => rendered.draft[key] !== draft[key])) {
            paintWallpaperBackground(mountedScreen, draft.src, draft.src ? draft : null);
        }
        rendered = requested;
        frame.setAttribute('aria-busy', 'false');
    }

    frame.addEventListener('load', async () => {
        const doc = frame.contentDocument;
        if (!doc?.querySelector('meta[name="wallpaper-scene-preview"]')) return;
        await copyWallpaperPreviewStyles(doc);
        if (frame.contentDocument !== doc) return;
        frameDocument = doc;
        render();
    });
    document.addEventListener('ovo:appearance-change', render);

    return (scene, entry, draft, refresh = false) => {
        requested = { scene, entry, draft: { ...draft }, refresh: refresh || (!frameDocument && requested?.refresh) };
        if (!frame.hasAttribute('srcdoc')) {
            frame.setAttribute('aria-busy', 'true');
            frame.srcdoc = wallpaperSceneDocument;
        }
        render();
    };
}

function setupWallpaperScenePreview(root) {
    const phone = root.querySelector('.wp-phone');
    const compactFrame = root.querySelector('.wp-inline-frame');
    const fullscreenFrame = root.querySelector('.wp-live-frame');
    const compactPicker = root.querySelector('.wp-inline-contact');
    const fullscreenPicker = root.querySelector('.wp-live-contact');
    const open = root.querySelector('.wp-live-open');
    const title = root.querySelector('#wp-live-title');
    const dialog = root.querySelector('.wp-live-dialog');
    const drawCompact = makeWallpaperSceneFrame(compactFrame);
    const drawFullscreen = makeWallpaperSceneFrame(fullscreenFrame);
    const selectedChats = new Map();
    let session;

    function resizeCompactPreview() {
        if (!phone.clientWidth) return;
        // Lay out the real UI at normal phone width before scaling it down.
        const width = Math.min(520, document.querySelector('.phone-screen')?.clientWidth || 390);
        compactFrame.style.width = `${width}px`;
        compactFrame.style.height = `${width * 259 / 120}px`;
        compactFrame.style.transform = `scale(${phone.clientWidth / width})`;
    }

    if (typeof ResizeObserver === 'function') new ResizeObserver(resizeCompactPreview).observe(phone);
    else window.addEventListener('resize', resizeCompactPreview);

    function render(draft, refresh = false) {
        const { scene, label, chats, original } = session;
        const entry = chats.find(chat => chat.id === compactPicker.value);
        compactFrame.title = `${label}场景预览`;
        compactFrame.hidden = original;
        compactPicker.parentElement.hidden = original || chats.length < 2;
        open.disabled = original;
        if (!original) {
            resizeCompactPreview();
            drawCompact(scene, entry, draft, refresh);
        }
        if (dialog.open) drawFullscreen(scene, entry, draft, refresh);
    }

    for (const picker of [compactPicker, fullscreenPicker]) {
        picker.addEventListener('change', () => {
            if (!session) return;
            selectedChats.set(session.scene, picker.value);
            compactPicker.value = fullscreenPicker.value = picker.value;
            render(session.draft);
        });
    }

    open.addEventListener('click', () => {
        if (!session || session.original) return;
        title.textContent = `${session.label}预览`;
        fullscreenFrame.title = `${session.label}放大预览`;
        dialog.showModal();
        const entry = session.chats.find(chat => chat.id === fullscreenPicker.value);
        drawFullscreen(session.scene, entry, session.draft, true);
    });
    root.querySelector('.wp-live-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (!dialog.open) open.focus({ preventScroll: true });
    });

    return (scene, label, draft, { original, refresh }) => {
        if (refresh || session?.scene !== scene) {
            const chats = scene === 'home' ? [] : getWallpaperPreviewChats();
            const selected = selectedChats.get(scene);
            for (const picker of [compactPicker, fullscreenPicker]) {
                picker.replaceChildren(...chats.map(entry => new Option(entry.name, entry.id)));
                if (chats.some(entry => entry.id === selected)) picker.value = selected;
            }
            fullscreenPicker.parentElement.hidden = chats.length < 2;
            session = { scene, label, chats };
        }
        session.draft = draft;
        session.original = original;
        render(draft, refresh);
    };
}
