const MomentsPublishing = (() => {
    const maxMedia = 9;
    const maxPhotoBytes = 10 * 1024 * 1024;
    const historyKey = 'ovoMomentsPublishing';
    const imageTypes = /^(?:jpeg|jpg|png|gif|webp|avif|bmp|apng)$/i;
    const clockFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const shortDateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
    const fullDateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
    const relativeTime = new Intl.RelativeTimeFormat('zh-CN');
    const el = id => document.getElementById(`moments-${id}`);
    const dialogs = [];
    const selectedPostIds = new Set();
    const postChecks = new Map();
    const commentRequests = new Map();
    const commentRewrites = new Map();
    const queuedUserComments = new Map();
    const pendingRolePosts = new Set();
    let returning = false;
    let busy = false;
    let draft;
    let audienceEdit;
    let confirmation;
    let menuPost;
    let coverCandidate;
    let coverPreviewRequest;

    function imageSource(value) {
        if (typeof value !== 'string') return '';
        if (/^https?:\/\//i.test(value)) return value;
        const mime = /^data:image\/([a-z0-9]+);base64,/i.exec(value);
        return mime && imageTypes.test(mime[1]) ? value : '';
    }

    function feedback(id, message = '') {
        const node = el(id);
        node.textContent = message;
        node.hidden = !message;
    }

    function storedSignature() {
        const signature = db.moments?.signature;
        return typeof signature === 'string' ? signature.trim() : '';
    }

    function renderSignature() {
        el('signature-text').textContent = storedSignature() || '点击填写个性签名';
    }

    function openSignatureEditor(event) {
        const input = el('signature-input');
        input.value = storedSignature();
        feedback('signature-feedback');
        if (openWindow('signature', event.currentTarget)) el('signature-form').scrollTop = 0;
    }

    async function saveSignature(event) {
        event.preventDefault();
        if (busy || dialogs.at(-1)?.name !== 'signature') return;
        const input = el('signature-input');
        const signature = input.value.trim();
        if (signature === storedSignature()) {
            closeWindows();
            return;
        }
        const save = el('signature-save');
        const cancel = el('signature-cancel');
        busy = input.readOnly = save.disabled = cancel.disabled = true;
        feedback('signature-feedback');
        try {
            await updateStoredMoments(current => ({ ...current, signature }));
            renderSignature();
            closeWindows();
        } catch {
            feedback('signature-feedback', '签名没有保存，请重试。');
        } finally {
            busy = input.readOnly = save.disabled = cancel.disabled = false;
            if (el('signature-window').open) input.focus({ preventScroll: true });
        }
    }

    function setCoverImage(id, source) {
        const image = el(id);
        if (image.getAttribute('src') === (source || null)) return;
        image.hidden = true;
        if (source) image.src = source;
        else image.removeAttribute('src');
    }

    function storedCover() {
        return imageSource(db.moments?.coverImage);
    }

    function setCoverPreview(source, message) {
        coverPreviewRequest = undefined;
        coverCandidate = source;
        setCoverImage('cover-preview-image', source ?? storedCover());
        el('cover-save').disabled = source === undefined || source === storedCover();
        feedback('cover-feedback', message);
    }

    function openCoverEditor(event) {
        if (!openWindow('cover', event.currentTarget)) return;
        const source = storedCover();
        el('cover-url').value = /^https?:\/\//i.test(source) ? source : '';
        setCoverPreview();
        el('cover-window').querySelector('.moments-persona-panel').scrollTop = 0;
    }

    async function previewCover(loadSource, failureMessage) {
        setCoverPreview(undefined, '正在读取图片…');
        const request = Symbol();
        coverPreviewRequest = request;
        try {
            const source = await loadSource();
            if (coverPreviewRequest === request && el('cover-window').open) setCoverPreview(source);
        } catch {
            if (coverPreviewRequest === request && el('cover-window').open) setCoverPreview(undefined, failureMessage);
        }
    }

    async function loadCoverLink(source) {
        const image = new Image();
        image.referrerPolicy = 'no-referrer';
        image.src = source;
        const timeout = setTimeout(() => image.removeAttribute('src'), 15000);
        try {
            await image.decode();
            return source;
        } finally {
            clearTimeout(timeout);
        }
    }

    function previewCoverLink(event) {
        event.preventDefault();
        if (busy) return;
        let source;
        try {
            const url = new URL(el('cover-url').value.trim());
            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported URL');
            source = url.href;
        } catch {
            setCoverPreview(undefined, '请输入以 https:// 或 http:// 开头的图片网址。');
            return;
        }
        previewCover(() => loadCoverLink(source), '图片打不开，请确认网址能直接打开图片。');
    }

    function previewCoverFile(event) {
        const input = event.currentTarget;
        const file = input.files[0];
        input.value = '';
        if (!file || busy || !el('cover-window').open) return;
        el('cover-url').value = '';
        if (file.size > maxPhotoBytes) {
            setCoverPreview(undefined, '请选择不超过 10 MB 的图片。');
            return;
        }
        previewCover(async () => (await readPhoto(file)).data, '图片打不开，请重新选择一张图片。');
    }

    async function saveCover() {
        const source = coverCandidate;
        if (busy || source === undefined || source === storedCover()) return;
        busy = true;
        const controls = el('cover-window').querySelectorAll('button, input');
        controls.forEach(control => { control.disabled = true; });
        feedback('cover-feedback', '正在保存背景…');
        try {
            await updateStoredMoments(current => ({ ...current, coverImage: source }));
            setCoverImage('cover-image', storedCover());
            closeWindows();
        } catch {
            feedback('cover-feedback', '背景没有保存，请重试。');
        } finally {
            busy = false;
            controls.forEach(control => { control.disabled = false; });
            if (el('cover-window').open) el('cover-save').focus({ preventScroll: true });
        }
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function button(text, action) {
        const node = element('button', '', text);
        node.type = 'button';
        node.addEventListener('click', action);
        return node;
    }

    function openWindow(name, trigger) {
        if (returning) return false;
        const dialog = el(`${name}-window`);
        const entry = { name, dialog, trigger };
        dialogs.push(entry);
        dialog.showModal();
        history.pushState({ ...history.state, [historyKey]: name }, '');
        return true;
    }

    function closeWindows(count = 1, fromBack = false) {
        const previous = dialogs.at(-1);
        let entry;
        for (let index = 0; index < count; index++) {
            entry = dialogs.pop();
            entry.dialog.close();
            if (entry.name === 'audience') audienceEdit = undefined;
        }
        if (entry.trigger.isConnected && !entry.trigger.disabled) entry.trigger.focus({ preventScroll: true });
        else if (dialogs.at(-1)?.name === 'publish') el('publish-text').focus({ preventScroll: true });
        else if (!dialogs.length) el('camera-btn').focus({ preventScroll: true });
        if (!fromBack && history.state?.[historyKey] === previous.name) {
            returning = true;
            history.go(-count);
        }
    }

    function hasContent() {
        return Boolean(el('publish-text').value.trim() || draft.media.length);
    }

    function requestClose(fromBack = false) {
        const top = dialogs.at(-1);
        if (!top || returning) return;
        if (busy || (top.name === 'publish' && (hasContent() || draft.savedId))) {
            if (fromBack) history.pushState({ ...history.state, [historyKey]: top.name }, '');
            if (!busy) {
                const active = document.activeElement;
                showConfirmation('draft', top.dialog.contains(active) ? active : top.dialog.querySelector('[data-moments-close]'));
            }
            return;
        }
        closeWindows(1, fromBack);
    }

    function setUpWindow(name) {
        const dialog = el(`${name}-window`);
        let pressedBackdrop = false;
        dialog.querySelectorAll('[data-moments-close]').forEach(control => control.addEventListener('click', () => requestClose()));
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            requestClose();
        });
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) requestClose();
            pressedBackdrop = false;
        });
    }

    function displayedMedia(media) {
        return Array.isArray(media) ? media.filter(item => {
            if (item?.type === 'text-image') return typeof item.description === 'string' && item.description.trim();
            if (item?.type === 'voice') return /^data:audio\/[\w.+-]+;base64,/i.test(item.data);
            if (item?.type === 'file') return typeof item.name === 'string' && typeof item.content === 'string';
            return item && ['image', 'sticker'].includes(item.type) && imageSource(item.data);
        }) : [];
    }

    function mediaImage(item) {
        const image = element('img');
        image.alt = item.name || (item.type === 'sticker' ? '表情包' : '动态图片');
        image.src = imageSource(item.data);
        return image;
    }

    function mediaPreview(item, lazy = false) {
        const preview = button('', () => showImage(item, preview));
        preview.className = 'moments-media-preview';
        preview.setAttribute('aria-haspopup', 'dialog');
        preview.setAttribute('aria-controls', 'moments-image-window');
        if (item.type === 'text-image') {
            preview.classList.add('is-text-image');
            preview.append(element('strong', '', '文字图片'), element('span', '', item.description));
        } else {
            if (item.type === 'sticker') preview.classList.add('is-sticker');
            const image = mediaImage(item);
            if (lazy) image.loading = 'lazy';
            preview.append(image);
        }
        return preview;
    }

    function authorPortrait(author, className) {
        const portrait = element('span', className, [...author.name][0]);
        portrait.setAttribute('aria-hidden', 'true');
        const image = element('img');
        image.alt = '';
        image.hidden = true;
        setMomentsAvatar(image, imageSource(author.avatar));
        portrait.append(image);
        if (!Object.hasOwn(author, 'personaId')) return portrait;
        portrait.dataset.momentsAvatarPersona = author.personaId || '';
        return window.OvoAvatarFrames?.decorate(portrait, getMomentsAvatarFrame(author.personaId), true) || portrait;
    }

    function refreshAvatarFrames() {
        for (const portrait of el('screen').querySelectorAll('[data-moments-avatar-persona]')) {
            window.OvoAvatarFrames?.decorate(portrait, getMomentsAvatarFrame(portrait.dataset.momentsAvatarPersona), true);
        }
    }

    function renderControls() {
        const full = draft.media.length >= maxMedia;
        el('publish-text').readOnly = busy;
        el('publish-audience').disabled = busy;
        el('publish-add-image').disabled = busy || full;
        el('publish-add-text-image').disabled = busy || full;
        el('publish-add-sticker').disabled = busy || full;
        el('publish-submit').disabled = busy || !hasContent();
        el('publish-count').textContent = `${draft.media.length}/${maxMedia}`;
        el('publish-media').querySelectorAll('.moments-remove-media').forEach(control => { control.disabled = busy; });
    }

    function renderDraftMedia() {
        const grid = el('publish-media');
        grid.replaceChildren();
        draft.media.forEach((item, index) => {
            const tile = element('div', 'moments-media-tile');
            const preview = mediaPreview(item);
            const remove = button('×', () => {
                draft.media.splice(index, 1);
                renderDraftMedia();
                const controls = grid.querySelectorAll('.moments-remove-media');
                const add = el(item.type === 'text-image' ? 'publish-add-text-image' : 'publish-add-image');
                (controls[Math.min(index, controls.length - 1)] || add).focus({ preventScroll: true });
            });
            remove.className = 'moments-remove-media';
            remove.setAttribute('aria-label', `移除${preview.querySelector('img')?.alt || '文字图片'}`);
            tile.append(preview, remove);
            grid.append(tile);
        });
        renderControls();
    }

    function audienceChoices(saved) {
        return {
            mode: saved?.mode === 'characters' ? 'characters' : 'groups',
            groupIds: new Set(saved?.groupIds),
            excludedIds: new Set(saved?.excludedIds),
            characterIds: new Set(saved?.characterIds)
        };
    }

    function characterActorId(character) {
        return character.momentsActorId || `char:${character.id}`;
    }

    function availableStickers(character) {
        const assigned = getAvailablePrivateStickers(character);
        const saved = character.roleStickerCollectionEnabled === true ? character.roleStickerCollection || [] : [];
        const sources = new Set();
        const list = new Map();
        for (const sticker of [...assigned, ...saved]) {
            const id = String(sticker?.id || '');
            if (!id || !sticker.name || !imageSource(sticker.data) || sources.has(sticker.data) || list.has(id)) continue;
            sources.add(sticker.data);
            list.set(id, { type: 'sticker', name: sticker.name, data: sticker.data, description: sticker.description });
        }
        return list;
    }

    function stickerPrompt(stickers, includeDescription) {
        const entries = Array.from(stickers, ([id, sticker]) =>
            JSON.stringify({ 编号: id, 名称: sticker.name, 描述: includeDescription && sticker.description || undefined }));
        return ['【可用表情包】', ...(entries.length ? entries : ['当前列表为空。'])].join('\n');
    }

    function postPrompt(character, allowFiles) {
        if (character.momentsPostEnabled !== true || !character.realName?.trim()) return '';
        const lines = [
            '【主动发动态】',
            character.realName + '可以主动发动态。',
            '决定发时，在回复里另起一行写 [发动态]，写完后另起一行写 [结束动态]。两行之间每行写一项，至少写一项。',
            '',
            '正文：要发布的文字',
            '表情包：从「可用表情包」列表里选，填写对应编号',
            '生图：要生成的画面',
            '文字图：用文字描述照片里的画面',
            '语音：要念出来的话',
            '',
            '只写打算发布的内容。可以只写一项，也可以把多项写进同一条动态。没有正文就省略正文行。'
        ];
        if (character.imageFaceLock?.enabled) lines.push('生图时若画面包含发布者本人，在画面描述末尾加 ovo_subject_self，否则加 ovo_subject_other。');
        if (allowFiles && window.OvoChatFiles?.enabled(character)) lines.push(
            '',
            '动态里也可以发文件。每份文件单独写一行，放在 [发动态] 和 [结束动态] 之间。可以只发文件，也可以和其他内容一起发。',
            '',
            '格式如下。name 填带后缀的文件名，content 填完整的文件内容。',
            '文件：{"name":"便签.txt","content":"明天记得带伞。"}'
        );
        return [...lines, '', stickerPrompt(availableStickers(character), character.stickerDescriptionEnabled)].join('\n');
    }

    function readPostReply(text) {
        if (!text?.includes('[发动态') && !text?.includes('[结束动态')) return { cleaned: text };
        let post = null;
        const parts = text.split(/(<thinking>[\s\S]*?(?:<\/thinking>|$)|<think>[\s\S]*?(?:<\/think>|$))/gi);
        const cleaned = parts.map((part, index) => {
            if (index % 2) return part;
            const result = readPostLines(part);
            post ||= result.post;
            return result.cleaned;
        }).join('');
        return { cleaned, post };
    }

    function readPostLines(text) {
        const itemLine = /^\s*(正文|表情包|生图|文字图|语音|文件)[：:]\s*(.+?)\s*$/;
        let inside = false;
        let validStart = false;
        let items = [];
        let post = null;
        const visible = [];
        for (const line of String(text || '').split(/\r?\n/)) {
            const item = inside && itemLine.exec(line);
            if (item) {
                items.push({ kind: item[1], value: item[2] });
                continue;
            }
            const chatStart = /^[ \t]*\[[^\[\]\r\n]+[：:]/.test(line) ? line.indexOf('[') : -1;
            const chatEnd = chatStart < 0 ? -1 : window.OvoNotificationPolicy?.findClosingSquareBracket(line, chatStart) ?? -1;
            if (chatEnd !== -1 && !line.slice(chatEnd + 1).trim()) {
                inside = false;
                visible.push(line);
                continue;
            }
            const tail = line.slice(chatEnd + 1);
            const start = /\[发动态(?:\]|(?=\s|$))/.exec(tail);
            const end = /\[结束动态(?:\]|(?=\s|$))/.exec(tail);
            if (!inside && !start && !end) {
                visible.push(line);
            } else if (start || end) {
                if (end && inside && validStart && line.trim() === '[结束动态]' && items.length && !post) post = items;
                const marker = start || end;
                const before = line.slice(0, chatEnd + 1 + marker.index);
                if (end && !start && !inside) {
                    while (itemLine.test(visible.at(-1) || '')) visible.pop();
                }
                if (!inside && before.trim()) visible.push(before);
                if (end) {
                    const after = tail.slice(end.index + end[0].length);
                    if (after.trim()) visible.push(after);
                    inside = false;
                    continue;
                }
                inside = true;
                validStart = line.trim() === '[发动态]';
                items = [];
            }
        }
        return { cleaned: visible.join('\n'), post };
    }

    async function voiceMedia(character, text) {
        const service = window.TTSService;
        const voice = window.VoiceSelector?.getVoiceConfig(character.id);
        if (!service?.isConfigured() || !voice?.voiceId) throw new Error('角色语音未配置');
        const url = await service.synthesize(text, voice.voiceId, voice.language, { speed: voice.speed, inspectAction: '生成朋友圈语音', inspectChat: character });
        const blob = await window.OvoFileDownload.readMedia(url, 'audio');
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        if (!displayedMedia([{ type: 'voice', data }]).length) throw new Error('语音格式无法播放');
        return { type: 'voice', description: text, data };
    }

    async function rolePostMedia(item, character, stickers, signal) {
        const { kind, value } = item;
        switch (kind) {
            case '表情包': return stickers.get(value);
            case '文字图': return { type: 'text-image', description: value };
            case '语音': return voiceMedia(character, value);
            case '生图': {
                const parsed = window.OvoFaceLock?.parsePrompt(value, false);
                const attempts = window.OvoFaceLock?.captureAttempts(character, parsed?.subject);
                const result = await generateImageDispatch(parsed?.prompt ?? value, signal, attempts, { path:'朋友圈 › 生成配图', chat:character });
                if (!imageSource(result.imageUrl)) throw new Error('无法读取生成的图片');
                return { type: 'image', name: '动态图片', data: result.imageUrl, description: parsed?.prompt ?? value };
            }
        }
    }

    async function publishRolePost(character, items, options) {
        const signal = options.locationSignal;
        const allowed = () => character.momentsPostEnabled === true && !!character.realName?.trim() && !signal?.aborted &&
            db.characters.find(item => item.id === character.id) === character;
        const filesAllowed = () => options.allowChatFiles === true && window.OvoChatFiles?.enabled(character);
        const actorId = characterActorId(character);
        const id = 'role-moment:' + actorId + ':' + (options.requestRoundId || generateUUID());
        if (!allowed() || pendingRolePosts.has(id) || postList(db.moments).some(post => post.id === id)) return;
        pendingRolePosts.add(id);
        try {
            const text = items.filter(item => item.kind === '正文').map(item => item.value).join('\n');
            const stickers = availableStickers(character);
            const files = [];
            const media = [];
            const requestedMedia = items.filter(item => item.kind !== '正文');
            let missing = requestedMedia.length > maxMedia;
            for (const item of requestedMedia.slice(0, maxMedia)) {
                if (!allowed()) return;
                if (item.kind === '文件') {
                    if (!filesAllowed()) continue;
                    try {
                        const { name, content } = JSON.parse(item.value);
                        const file = { type: 'file', name, content };
                        if (!window.OvoChatFiles.validGeneratedFiles([...files, file])) throw new Error('文件格式或大小不受支持');
                        files.push(file);
                        media.push(file);
                    } catch { missing = true; }
                    continue;
                }
                try {
                    const entry = await rolePostMedia(item, character, stickers, signal);
                    if (entry) media.push(entry);
                    else missing = true;
                } catch (error) {
                    missing = true;
                    if (item.kind === '生图' && !signal?.aborted) window.showImageFailure?.(error, { chat: character, source: '动态' });
                }
            }
            let published = false;
            await updateStoredMoments(current => {
                if (!allowed() || postList(current).some(post => post.id === id)) return current;
                const validMedia = filesAllowed() ? media : media.filter(item => item.type !== 'file');
                if (!text && !validMedia.length) return current;
                published = true;
                const post = {
                    id, kind: 'post', authorId: actorId,
                    authorSnapshot: { name: character.realName, avatar: character.avatar },
                    audienceIds: ['user', actorId], createdAt: Date.now(), text, media: validMedia
                };
                return { ...current, posts: [post, ...postList(current)] };
            });
            if (!allowed()) return;
            if (published && el('screen')?.classList.contains('active')) {
                const feed = el('feed');
                const post = postList(db.moments).find(item => item.id === id);
                if (post) {
                    feed.querySelector('.moments-feed-empty')?.remove();
                    feed.prepend(renderPost(post));
                }
            }
            if (missing) showToast(published ? '动态已发布，部分内容未生成。' : '动态内容未生成，请检查图片、语音或文件设置。');
        } catch (error) {
            console.warn('角色动态保存失败', error);
            if (allowed()) showToast('角色动态保存失败。');
        } finally {
            pendingRolePosts.delete(id);
        }
    }

    function audienceCharacters() {
        return (db.characters || []).filter(character => character?.id && characterIdentity(character).name);
    }

    function groupedAudience(characters, groupIds) {
        const existingGroups = (db.chatFolders || []).filter(group => groupIds.has(group.id));
        const selected = new Set(existingGroups.map(group => group.id));
        return characters.filter(character => selected.has(character.folderId));
    }

    function selectedAudience(choices, characters = audienceCharacters()) {
        const selected = choices.mode === 'groups'
            ? groupedAudience(characters, choices.groupIds).filter(character => !choices.excludedIds.has(character.id))
            : characters.filter(character => choices.characterIds.has(character.id));
        return [...new Map(selected.map(character => [characterActorId(character), character])).values()];
    }

    function audienceLabel(count) {
        return count ? `${count} 个角色可见` : '仅自己可见';
    }

    function renderAudienceSummary() {
        el('publish-audience-summary').textContent = audienceLabel(selectedAudience(draft.audience).length);
    }

    function audienceCheckbox(text, selection, id, onChange) {
        const label = element('label', 'moments-audience-option');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = selection.has(id);
        input.addEventListener('change', () => {
            if (input.checked) selection.add(id);
            else selection.delete(id);
            onChange();
        });
        label.append(input, element('span', '', text));
        return label;
    }

    function updateAudiencePicker() {
        const { choices, characters } = audienceEdit;
        const direct = choices.mode === 'characters';
        el('audience-group-panel').hidden = direct;
        el('audience-character-panel').hidden = !direct;
        const count = selectedAudience(choices, characters).length;
        el('audience-summary').textContent = audienceLabel(count);
        const all = el('audience-all');
        all.disabled = !characters.length;
        all.checked = characters.length > 0 && characters.every(character => choices.characterIds.has(character.id));
        all.indeterminate = !all.checked && characters.some(character => choices.characterIds.has(character.id));
    }

    function renderAudienceExclusions() {
        const { choices, characters } = audienceEdit;
        const grouped = groupedAudience(characters, choices.groupIds);
        el('audience-exclude-panel').hidden = !grouped.length;
        el('audience-exclusions').replaceChildren(...grouped.map(character =>
            audienceCheckbox(characterIdentity(character).name, choices.excludedIds, character.id, updateAudiencePicker)));
        updateAudiencePicker();
    }

    function renderAudienceCharacters() {
        const { choices, characters } = audienceEdit;
        const rows = characters.map(character => audienceCheckbox(characterIdentity(character).name,
            choices.characterIds, character.id, updateAudiencePicker));
        el('audience-characters').replaceChildren(...(rows.length ? rows : [element('p', '', '还没有角色')]));
        updateAudiencePicker();
    }

    function openAudiencePicker() {
        if (busy || dialogs.at(-1)?.name !== 'publish') return;
        const choices = audienceChoices(draft.audience);
        audienceEdit = { choices, characters: audienceCharacters() };
        el('audience-by-group').checked = choices.mode === 'groups';
        el('audience-by-character').checked = choices.mode === 'characters';
        const groups = (db.chatFolders || []).map(group =>
            audienceCheckbox(group.name, choices.groupIds, group.id, renderAudienceExclusions));
        el('audience-groups').replaceChildren(...(groups.length ? groups : [element('p', '', '还没有分组，可按角色选择')]));
        renderAudienceCharacters();
        renderAudienceExclusions();
        if (openWindow('audience', el('publish-audience'))) el('audience-scroll').scrollTop = 0;
    }

    function openPublisher() {
        if (returning || dialogs.length) return;
        const saved = db.moments?.draft;
        draft = {
            savedId: saved?.id,
            author: saved?.author?.name ? saved.author : getMomentsIdentity(),
            audience: audienceChoices(saved?.audience),
            media: displayedMedia(saved?.media).slice(0, maxMedia)
        };
        el('publish-text').value = saved?.text || '';
        el('publish-author').replaceChildren(authorPortrait(draft.author, 'moments-persona-avatar'), element('strong', '', draft.author.name));
        feedback('publish-feedback');
        renderDraftMedia();
        renderAudienceSummary();
        openWindow('publish', el('camera-btn'));
        el('publish-content').scrollTo(0, 0);
    }

    async function readPhoto(file) {
        if (!imageTypes.test(file.type.toLowerCase().replace(/^image\//, '')) || !file.size || file.size > maxPhotoBytes) {
            throw new Error('Unsupported image or file size');
        }
        let data;
        if (file.type === 'image/jpeg') {
            data = await compressImage(file, { maxWidth: 1600, maxHeight: 1600 });
        } else {
            // Keep the original bytes for transparent pictures and animated stickers or photos.
            data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(file);
            });
            if (!imageSource(data)) throw new Error('Unsupported image data');
            const image = new Image();
            image.src = data;
            await image.decode();
        }
        return { type: 'image', name: file.name, data };
    }

    async function addPhotos(event) {
        const input = event.currentTarget;
        const files = [...input.files];
        input.value = '';
        if (!files.length || busy || dialogs.at(-1)?.name !== 'publish') return;
        const remaining = maxMedia - draft.media.length;
        busy = true;
        renderControls();
        feedback('publish-feedback', '正在读取图片…');
        const results = await Promise.allSettled(files.slice(0, remaining).map(readPhoto));
        const added = results.filter(result => result.status === 'fulfilled');
        draft.media.push(...added.map(result => result.value));
        busy = false;
        renderDraftMedia();
        const messages = [];
        if (files.length > remaining) messages.push(`图片、文字图片和表情包合计最多 ${maxMedia} 张。`);
        if (added.length !== results.length) messages.push('有图片无法读取。请选择浏览器支持、单张不超过 10 MB 的图片。');
        feedback('publish-feedback', messages.join(''));
    }

    function openTextImage(event) {
        if (returning || busy || dialogs.at(-1)?.name !== 'publish' || draft.media.length >= maxMedia) return;
        el('text-image-description').value = '';
        el('text-image-apply').disabled = true;
        openWindow('text-image', event.currentTarget);
    }

    function addTextImage(event) {
        event.preventDefault();
        const top = dialogs.at(-1);
        if (returning || busy || top?.name !== 'text-image' || draft.media.length >= maxMedia) return;
        const description = el('text-image-description').value.trim();
        if (!description) return;
        draft.media.push({ type: 'text-image', description });
        renderDraftMedia();
        if (draft.media.length === maxMedia) top.trigger = el('publish-submit');
        closeWindows();
    }

    function updateStickerCount() {
        const count = draft.media.length;
        el('sticker-count').textContent = `已选 ${count}/${maxMedia} 张`;
        el('sticker-results').querySelectorAll('button').forEach(control => { control.disabled = count >= maxMedia; });
    }

    function renderStickers() {
        const results = el('sticker-results');
        const category = el('sticker-category').value;
        const query = el('sticker-search').value.trim().toLocaleLowerCase();
        const stickers = (db.myStickers || []).filter(item => imageSource(item?.data));
        results.replaceChildren();
        for (const sticker of stickers) {
            const name = sticker.name || '表情包';
            if (category && (sticker.group || '') !== category) continue;
            if (!name.toLocaleLowerCase().includes(query)) continue;
            const control = button('', () => {
                if (draft.media.length >= maxMedia) return;
                draft.media.push({ type: 'sticker', stickerId: sticker.id, name, data: sticker.data });
                renderDraftMedia();
                updateStickerCount();
                if (draft.media.length >= maxMedia) el('sticker-window').querySelector('.moments-action-primary').focus();
            });
            const image = mediaImage({ ...sticker, type: 'sticker' });
            image.alt = '';
            image.loading = 'lazy';
            control.append(image, element('span', '', name));
            results.append(control);
        }
        if (!results.children.length) {
            results.append(element('p', '', stickers.length ? '没有找到匹配的表情包' : '聊天表情库里还没有表情包'));
        }
        updateStickerCount();
    }

    function openStickers() {
        const categories = new Set((db.myStickers || []).map(sticker => sticker?.group).filter(Boolean));
        const select = el('sticker-category');
        select.replaceChildren(new Option('全部分类', ''), ...[...categories].map(group => new Option(group, group)));
        el('sticker-search').value = '';
        renderStickers();
        if (openWindow('sticker', el('publish-add-sticker'))) el('sticker-results').scrollTop = 0;
    }

    function showImage(item, trigger) {
        if (busy || returning) return;
        const image = el('full-image');
        const description = el('full-text-image');
        const textImage = item.type === 'text-image';
        el('image-title').textContent = textImage ? '文字图片' : '查看图片';
        image.hidden = textImage;
        description.hidden = !textImage;
        description.textContent = textImage ? item.description : '';
        feedback('image-feedback');
        if (textImage) {
            image.removeAttribute('src');
        } else {
            image.alt = item.name || '动态图片';
            image.src = imageSource(item.data);
        }
        openWindow('image', trigger);
        if (textImage) description.scrollTop = 0;
    }

    function showConfirmation(kind, trigger, postIds = [], selection) {
        const isDraft = kind === 'draft';
        confirmation = { kind, postIds, selection };
        el('confirm-title').textContent = isDraft ? '保留草稿？' : '删除动态？';
        let message = '删除后，这条动态会从列表移除。';
        if (isDraft) message = '下次打开「发动态」可以继续写。';
        if (kind === 'delete-selected') message = `确定删除已选的 ${postIds.length} 条动态吗？`;
        if (kind === 'delete-comment') {
            el('confirm-title').textContent = '删除这条评论？';
            message = '只删除这条评论，动态和其他回复都会保留。删除后无法恢复。';
        }
        el('confirm-text').textContent = message;
        el('confirm-discard').hidden = !isDraft;
        el('confirm-apply').textContent = isDraft ? '保留草稿' : '删除';
        feedback('confirm-feedback');
        openWindow('confirm', trigger);
    }

    function clearSavedDraft(current) {
        if (draft?.savedId && current.draft?.id === draft.savedId) delete current.draft;
    }

    function postList(current) {
        return Array.isArray(current?.posts) ? current.posts : [];
    }

    function canDeletePost(post) {
        return post?.kind === 'post' && post.authorId === 'user' && Boolean(post.id) && !post.deletedAt;
    }

    function hasSelfLike(post) {
        return Array.isArray(post.likes) && post.likes.includes('user');
    }

    function autoCommentEnabled(moments) {
        return moments?.settings?.autoCommentOnPublish !== false;
    }

    function renderCommentMode() {
        const auto = autoCommentEnabled(db.moments);
        el('comment-auto').checked = auto;
        el('comment-manual').checked = !auto;
    }

    function openCommentSettings() {
        renderCommentMode();
        feedback('settings-feedback');
        switchScreen(el('comment-settings-screen').id);
        el('settings-back').focus({ preventScroll: true });
    }

    async function saveCommentMode(event) {
        const control = event.target;
        const modes = event.currentTarget;
        modes.disabled = true;
        feedback('settings-feedback', '正在保存…');
        try {
            await updateStoredMoments(current => ({
                ...current,
                settings: { ...current.settings, autoCommentOnPublish: control.value === 'auto' }
            }));
            feedback('settings-feedback', '已保存。');
        } catch (error) {
            console.warn('动态评论设置保存失败', error);
            feedback('settings-feedback', '保存失败，请重试。');
        } finally {
            renderCommentMode();
            modes.disabled = false;
            if (el('comment-settings-screen').classList.contains('active') && document.activeElement === document.body) {
                modes.querySelector(':checked')?.focus({ preventScroll: true });
            }
        }
    }

    async function store(update, feedbackId, onSaved) {
        if (busy || returning) return;
        busy = true;
        const top = dialogs.at(-1);
        top.dialog.setAttribute('aria-busy', 'true');
        if (top.name === 'publish') renderControls();
        else top.dialog.querySelectorAll('button').forEach(control => { control.disabled = true; });
        feedback(feedbackId, '正在保存…');
        let saved;
        try {
            saved = await updateStoredMoments(current => {
                const next = { ...current };
                update(next);
                return next;
            });
        } catch (error) {
            console.warn('动态保存失败', error);
            feedback(feedbackId, '保存失败，请重试。');
        } finally {
            busy = false;
            top.dialog.removeAttribute('aria-busy');
            if (top.name === 'publish') renderControls();
            else top.dialog.querySelectorAll('button').forEach(control => { control.disabled = false; });
            if (top.name === 'post-menu') renderPostCommentControl(menuPost);
        }
        if (saved) onSaved(saved);
    }

    function finishPublish(message) {
        closeWindows();
        renderFeed();
        showToast(message);
        el('camera-btn').closest('.moments-scroll').scrollTo({ top: 0 });
    }

    function commentMedia(post, config) {
        const node = db.apiNodes?.find(item => item.id === config.sourceApiNodeId);
        const capabilities = node?.capabilities || [];
        const useImages = !['reject', 'description'].includes(config.imageMode)
            && config.apiProtocol !== 'deepseek' && config.provider !== 'deepseek'
            && (!capabilities.length || capabilities.includes('vision'));
        const images = [];
        const notes = displayedMedia(post.media).map((item, index) => {
            const description = item.description?.trim() || (['sticker', 'file'].includes(item.type) ? item.name : '');
            const source = useImages && imageSource(item.data);
            const attach = source && (config.imageMode !== 'url' || /^https?:\/\//i.test(source));
            if (attach) images.push({ type: 'image_url', image_url: { url: source } });
            const label = { sticker: '表情包', voice: '语音', file: '文件', 'text-image': '文字图片' }[item.type] || '图片';
            return `${index + 1}. ${label}${description ? `：${description}` : attach ? '（见附件）' : '（暂无文字说明）'}`;
        });
        const text = `动态正文：${post.text || '（无正文）'}\n动态里的其他内容：${notes.length ? `\n${notes.join('\n')}` : '（无）'}`;
        return images.length ? [{ type: 'text', text }, ...images] : text;
    }

    function readCommentTexts(response) {
        const text = String(response || '').trim().replace(/^```[^\n]*\n([\s\S]*?)\n```$/, '$1').trim();
        const list = text.match(/\[[\s\S]*\]/)?.[0];
        if (list) {
            try {
                const items = JSON.parse(list.replace(/,\s*]$/, ']'));
                return items.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean);
            } catch {
                if (/^\[\s*"/.test(text)) return [];
            }
        }
        return text.split(/\r?\n/).map(line => line.trim().replace(/^(?:[-*•]\s+|\d+[.)、]\s*)/, '')).filter(Boolean);
    }


    function liveComments(post) {
        return Array.isArray(post.comments) ? post.comments.filter(item => item && !item.deletedAt) : [];
    }

    function eligibleReplyTargets(post, character, requestedIds) {
        if (character.momentsReplyEnabled !== true) return [];
        const actorId = characterActorId(character);
        const comments = liveComments(post);
        const answered = new Set((Array.isArray(post.comments) ? post.comments : [])
            .filter(comment => comment?.authorId === actorId).map(comment => comment.replyTo));
        return comments.filter(comment => comment.id && comment.authorId !== actorId && !answered.has(comment.id)
            && (!requestedIds || requestedIds.has(comment.id)));
    }

    function replyContext(post, character, requestedIds) {
        const resolve = comment => feedAuthor(comment.authorId, comment.authorPersonaId, comment.authorSnapshot)?.name;
        return new Map(eligibleReplyTargets(post, character, requestedIds)
            .filter(comment => resolve(comment))
            .slice(-30)
            .map((comment, index) => [String(index + 1), { comment, name: resolve(comment) }]));
    }

    function commentInstruction(post, character, stickers, replyOnly, original) {
        const publisher = postAuthor(post).name;
        const publisherPersona = post.authorId === 'user'
            ? db.myPersonaPresets?.find(preset => preset.id && preset.id === post.authorPersonaId)?.persona
            : db.characters.find(item => characterActorId(item) === post.authorId)?.persona;
        const name = character.realName || characterIdentity(character).name;
        const fillNames = value => String(value || '').replace(/\{\{(char|user)\}\}/gi, (_, key) =>
            key.toLowerCase() === 'char' ? name : publisher).trim() || '（未填写）';
        const lines = [
            '【动态评论】',
            name + (original ? '正在重说一条' + (original.replyTo ? '回复。' : '动态评论。') : '可以主动评论这条动态。')
                + '可以只写文字、只发表情包，也可以一起发。',
            '',
            '表情包从「可用表情包」列表里选，填写对应编号，格式为 [表情包：编号]。',
            original ? '换一种自然的说法，不能照抄原文。只输出含一条新内容的字符串数组，不要解释或添加回复编号。'
                : '只输出方括号括起的评论列表，每项是一条评论。',
            '',
            '示例：["这张拍得真好[表情包：12]"]',
            '',
            '动态发布者：' + publisher,
            name + '的设定：' + fillNames(character.persona),
            publisher + '的设定：' + fillNames(publisherPersona),
            '',
            stickerPrompt(stickers, character.stickerDescriptionEnabled)
        ];
        if (original) {
            lines.push(original.replyTo ? '只回复原来的那条评论，不要更换回复对象。' : '只评论动态本身，不要回复其他评论。');
        } else if (character.momentsReplyEnabled === true) {
            lines.push(
                '',
                '可以回复这条动态下已有的评论。如果有想接的话，本次最多选一条来回复。已经回复过的评论跳过。',
                '要回复哪一条，就在该项开头写 [回复评论：编号]，后面接回复内容。回复可以只写文字、只发表情包，也可以一起发。',
                '',
                '示例：["[回复评论：7]我也是这么想的[表情包：12]"]'
            );
            if (replyOnly) lines.push('本次只回复下方可选评论。没有想接的话时输出 []。');
        }
        return lines.join('\n');
    }

    async function requestCommentTexts(post, character, signal, instruction, context, action) {
        const chatConfig = getApiConfigForFeature('chat', db.apiSettings, character);
        const config = getApiConfigForFeature('moments', chatConfig, character);
        if (!isApiConfigReady(config)) throw new Error('模型设置不完整');
        const media = commentMedia(post, config);
        const userContent = Array.isArray(media) ? [{ ...media[0], text: media[0].text + context }, ...media.slice(1)] : media + context;
        const body = {
            model: config.model,
            messages: [{ role: 'system', content: instruction }, { role: 'user', content: userContent }],
            temperature: config.temperature ?? 0.85
        };
        const response = await fetchAiResponse(config, body, getApiConfigHeaders(config),
            getApiConfigEndpoint(config, config.streamEnabled), false, { allowRoleFallback: false, signal }, { path: '朋友圈 › ' + action, chat: character, taskId: post.id });
        signal.throwIfAborted();
        if (!response?.trim()) throw new Error('没有收到评论正文');
        return readCommentTexts(response);
    }

    function commentContent(message, stickers) {
        const tags = [...message.matchAll(/\[表情包[：:]\s*([^\]\r\n]+)\]/g)];
        const sticker = tags.map(tag => stickers.get(tag[1].trim())).find(Boolean);
        const text = message.replace(/\[(?:表情包|回复评论)[：:][^\]\r\n]*\]/g, '').trim();
        return text || sticker ? { text, sticker } : null;
    }

    async function generateComments(post, character, signal, requestedIds) {
        const actorId = characterActorId(character);
        const replyOnly = Boolean(requestedIds) || post.authorId !== 'user';
        const targets = replyContext(post, character, requestedIds);
        if (replyOnly && !targets.size) return;
        const stickers = availableStickers(character);
        const instruction = commentInstruction(post, character, stickers, replyOnly);
        const context = targets.size ? '\n\n可回复的评论：\n' + Array.from(targets, ([id, { comment, name }]) =>
            JSON.stringify({ 编号: id, 姓名: name, 正文: comment.text, 表情包: comment.sticker?.name })).join('\n') : '';
        const values = await requestCommentTexts(post, character, signal, instruction, context, replyOnly ? '回复动态评论' : '生成动态评论');
        const comments = [];
        let hasReply = false;
        for (const value of values) {
            const reply = /^\[回复评论[：:]\s*([^\]\r\n]+)\]/.exec(value);
            const target = reply && targets.get(reply[1].trim());
            if ((reply && (!target || hasReply)) || (replyOnly && !target)) continue;
            const message = reply ? value.slice(reply[0].length) : value;
            const content = commentContent(message, stickers);
            if (!content) continue;
            comments.push({
                id: generateUUID(), authorId: actorId, authorSnapshot: characterIdentity(character),
                ...content, replyTo: target?.comment.id, createdAt: Date.now()
            });
            if (target) hasReply = true;
        }
        if (!comments.length) return;
        const next = await updateStoredMoments(current => {
            signal.throwIfAborted();
            if (!db.characters.includes(character)) return current;
            const posts = postList(current).map(item => {
                if (item?.id !== post.id || item.deletedAt || !item.audienceIds?.includes(actorId)) return item;
                const eligible = new Set(eligibleReplyTargets(item, character, requestedIds).map(comment => comment.id));
                const accepted = comments.filter(comment => comment.replyTo ? eligible.has(comment.replyTo) : item.authorId === 'user');
                if (!accepted.length) return item;
                return { ...item, comments: [...(Array.isArray(item.comments) ? item.comments : []), ...accepted] };
            });
            return { ...current, posts };
        });
        const saved = postList(next).find(item => item?.id === post.id && !item.deletedAt);
        if (saved) refreshPostInteractions(saved);
    }

    function postCommentCharacters(post, requestedIds) {
        const audience = new Set(Array.isArray(post.audienceIds) ? post.audienceIds : []);
        const replyOnly = Boolean(requestedIds) || post.authorId !== 'user';
        return [...new Map(audienceCharacters()
            .map(character => [characterActorId(character), character])
            .filter(([actorId, character]) => audience.has(actorId) &&
                (!replyOnly || eligibleReplyTargets(post, character, requestedIds).length))).values()];
    }

    function canReplyToUserComment(post, character, comment) {
        const parent = liveComments(post).find(item => item.id === comment.replyTo);
        return !parent || parent.authorId === 'user' || parent.authorId === characterActorId(character);
    }

    function queueRepliesToUserComment(post, comment) {
        if (!postCommentCharacters(post, new Set([comment.id])).some(character => canReplyToUserComment(post, character, comment))) return;
        const ids = queuedUserComments.get(post.id) || new Set();
        ids.add(comment.id);
        queuedUserComments.set(post.id, ids);
        runQueuedReplies(post.id);
    }

    function runQueuedReplies(postId) {
        const ids = queuedUserComments.get(postId);
        if (!ids || commentRequests.has(postId)) return;
        const post = postList(db.moments).find(item => item.id === postId && !item.deletedAt);
        if (post) {
            for (const id of ids) {
                ids.delete(id);
                const comment = liveComments(post).find(item => item.id === id);
                if (!comment) continue;
                const requested = new Set([id]);
                const characters = postCommentCharacters(post, requested).filter(character => canReplyToUserComment(post, character, comment));
                if (!characters.length) continue;
                if (!ids.size) queuedUserComments.delete(postId);
                void publishComments(post, characters, () => requested);
                return;
            }
        }
        queuedUserComments.delete(postId);
    }

    async function publishComments(post, characters, requestedFor) {
        if (!characters.length || commentRequests.has(post.id)) return;
        const controller = new AbortController();
        const { signal } = controller;
        commentRequests.set(post.id, controller);
        try {
            const results = await Promise.allSettled(characters.map(character =>
                generateComments(post, character, signal, requestedFor?.(character))));
            const failed = results.filter(result => result.status === 'rejected');
            if (!signal.aborted && failed.length && postList(db.moments).some(item => item?.id === post.id && !item.deletedAt)) {
                showToast(failed.length + ' 个角色的评论未生成。');
            }
        } finally {
            if (commentRequests.get(post.id) === controller) {
                commentRequests.delete(post.id);
                runQueuedReplies(post.id);
                if (dialogs.some(entry => entry.name === 'post-menu') && menuPost.id === post.id) {
                    renderPostCommentControl(menuPost);
                    positionPostMenu();
                }
            }
        }
    }

    function publish(event) {
        event.preventDefault();
        if (busy || returning || dialogs.at(-1)?.name !== 'publish' || !hasContent()) return;
        const { name, avatar, personaId } = draft.author;
        const characters = selectedAudience(draft.audience);
        const post = {
            id: generateUUID(), kind: 'post', authorId: 'user', authorPersonaId: personaId,
            authorSnapshot: { name, avatar }, createdAt: Date.now(), audienceIds: ['user', ...characters.map(characterActorId)],
            text: el('publish-text').value.trim(), media: [...draft.media]
        };
        void store(current => {
            current.posts = [post, ...postList(current)];
            clearSavedDraft(current);
        }, 'publish-feedback', saved => {
            finishPublish('动态已发布。');
            if (autoCommentEnabled(saved)) void publishComments(post, characters);
        });
    }

    function confirm(discard = false) {
        const { kind, postIds } = confirmation;
        if (kind === 'delete-comment') {
            deleteComment(confirmation.selection);
            return;
        }
        if (kind === 'delete' || kind === 'delete-selected') {
            const isBatch = kind === 'delete-selected';
            const ids = new Set(postIds);
            let deletedCount = 0;
            void store(current => {
                const posts = postList(current);
                current.posts = posts.filter(post => !canDeletePost(post) || !ids.has(post.id));
                deletedCount = posts.length - current.posts.length;
            }, 'confirm-feedback', () => {
                const nextControl = isBatch ? -1 : nextPostControl();
                closeWindows(isBatch ? 1 : 2);
                renderFeed();
                if (isBatch) {
                    (el('manage-bar').hidden ? el('manage-btn') : el('select-all')).focus();
                    showToast(deletedCount ? `已删除 ${deletedCount} 条动态。` : '所选动态已不在列表里。');
                    return;
                }
                const controls = el('feed').querySelectorAll('.moments-post-more');
                (controls[nextControl] || controls[controls.length - 1] || el('camera-btn')).focus({ preventScroll: true });
                showToast('动态已删除。');
            });
            return;
        }
        const keep = !discard && hasContent();
        if (!keep && !draft.savedId) {
            closeWindows(2);
            return;
        }
        void store(current => {
            if (keep) {
                const { mode, groupIds, excludedIds, characterIds } = draft.audience;
                current.draft = {
                    id: generateUUID(), author: draft.author, text: el('publish-text').value, media: [...draft.media],
                    audience: { mode, groupIds: [...groupIds], excludedIds: [...excludedIds], characterIds: [...characterIds] }
                };
            } else {
                clearSavedDraft(current);
            }
        }, 'confirm-feedback', () => {
            closeWindows(2);
            showToast(keep ? '草稿已保留。' : '草稿已放弃。');
        });
    }

    function nextPostControl() {
        const trigger = dialogs.find(entry => entry.name === 'post-menu')?.trigger;
        return [...el('feed').querySelectorAll('.moments-post-more')].indexOf(trigger);
    }

    function positionPostMenu() {
        const entry = dialogs.find(item => item.name === 'post-menu');
        if (!entry) return;
        const { dialog, trigger } = entry;
        const anchor = trigger.getBoundingClientRect();
        const screen = el('screen').getBoundingClientRect();
        const left = Math.max(8, screen.left + 8, anchor.left - dialog.offsetWidth - 6);
        const top = Math.max(8, Math.min(anchor.top + (anchor.height - dialog.offsetHeight) / 2,
            window.innerHeight - dialog.offsetHeight - 8));
        dialog.style.left = `${left}px`;
        dialog.style.top = `${top}px`;
    }

    function openPostMenu(postId, trigger) {
        const post = postList(db.moments).find(item => item?.id === postId);
        if (!canInteract(post)) return;
        el('post-like').hidden = el('post-delete').hidden = !canDeletePost(post);
        el('post-like').textContent = hasSelfLike(post) ? '取消点赞' : '点赞';
        renderPostCommentControl(post);
        feedback('post-menu-feedback');
        if (!openWindow('post-menu', trigger)) return;
        menuPost = post;
        positionPostMenu();
    }

    function renderPostCommentControl(post) {
        const control = el('post-comment');
        post = postList(db.moments).find(item => item?.id === post.id) || post;
        const generating = commentRequests.has(post.id);
        control.textContent = generating ? '暂停调用' : '让角色评论';
        control.disabled = busy || (!generating && postCommentCharacters(post).length === 0);
    }

    function handlePostComments() {
        if (busy || returning || dialogs.at(-1)?.name !== 'post-menu') return;
        const post = postList(db.moments).find(item => item?.id === menuPost.id);
        if (!canInteract(post)) return;
        const controller = commentRequests.get(post.id);
        if (controller) {
            commentRequests.delete(post.id);
            queuedUserComments.delete(post.id);
            controller.abort();
            closeWindows();
            showToast('已暂停调用');
            return;
        }
        const characters = postCommentCharacters(post);
        if (!characters.length) return;
        closeWindows();
        showToast('正在生成角色评论…');
        void publishComments(post, characters);
    }

    async function toggleSelfLike() {
        const entry = dialogs.at(-1);
        if (busy || returning || entry?.name !== 'post-menu') return;
        const postId = menuPost.id;
        const like = !hasSelfLike(menuPost);
        let savedPost;
        const saving = store(current => {
            current.posts = postList(current).map(post => {
                if (post?.id !== postId || !canDeletePost(post)) return post;
                const likes = Array.isArray(post.likes) ? post.likes.filter(id => id !== 'user') : [];
                if (like) likes.push('user');
                savedPost = { ...post, likes };
                if (like) savedPost.userLikePersonaId = post.authorPersonaId;
                else delete savedPost.userLikePersonaId;
                return savedPost;
            });
        }, 'post-menu-feedback', () => {
            closeWindows();
            if (!savedPost) {
                renderFeed();
                el('camera-btn').focus({ preventScroll: true });
                showToast('这条动态已不在列表里。');
                return;
            }
            const content = entry.trigger.closest('.moments-post-content');
            renderPostInteractions(content, savedPost, postAuthor(savedPost));
        });
        positionPostMenu();
        await saving;
        if (entry.dialog.open) {
            positionPostMenu();
            el('post-like').focus({ preventScroll: true });
        }
    }

    function updatePostManagement() {
        const count = selectedPostIds.size;
        el('selected-count').textContent = `已选 ${count} 条`;
        el('select-all').textContent = count && count === postChecks.size ? '取消全选' : '全选';
        el('delete-selected').disabled = count === 0;
    }

    function setPostManagement(active) {
        el('manage-bar').hidden = !active;
        el('manage-btn').setAttribute('aria-expanded', String(active));
        el('screen').classList.toggle('is-managing-posts', active);
        if (!active) {
            selectedPostIds.clear();
            for (const check of postChecks.values()) check.checked = false;
        }
        updatePostManagement();
    }

    function togglePostManagement() {
        const active = el('manage-bar').hidden;
        if (active && !postChecks.size) {
            showToast('没有可删除的动态。');
            return;
        }
        setPostManagement(active);
        (active ? el('select-all') : el('manage-btn')).focus();
    }

    function toggleAllPosts() {
        const shouldSelect = selectedPostIds.size < postChecks.size;
        selectedPostIds.clear();
        for (const [id, check] of postChecks) {
            check.checked = shouldSelect;
            if (shouldSelect) selectedPostIds.add(id);
        }
        updatePostManagement();
    }

    function renderPostCheck(post, date) {
        const label = element('label', 'moments-post-check');
        const check = element('input');
        check.type = 'checkbox';
        const excerpt = typeof post.text === 'string' ? post.text.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
        const description = excerpt || (date ? `${date.day} ${date.clock}` : '');
        check.setAttribute('aria-label', description ? `选择动态「${description}」` : '选择动态');
        check.checked = selectedPostIds.has(post.id);
        check.addEventListener('change', () => {
            if (check.checked) selectedPostIds.add(post.id);
            else selectedPostIds.delete(post.id);
            updatePostManagement();
        });
        postChecks.set(post.id, check);
        label.append(check);
        return label;
    }

    function postDate(timestamp, now) {
        if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return null;
        const date = new Date(timestamp);
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        const isCurrentYear = date.getFullYear() === now.getFullYear();
        let day = (isCurrentYear ? shortDateFormat : fullDateFormat).format(date);
        if (date.toDateString() === now.toDateString()) day = '今天';
        else if (date.toDateString() === yesterday.toDateString()) day = '昨天';
        const elapsedMinutes = Math.floor((now.getTime() - timestamp) / 60000);
        let relative = day;
        if (elapsedMinutes < 1) relative = '刚刚';
        else if (elapsedMinutes < 60) relative = relativeTime.format(-elapsedMinutes, 'minute');
        else if (elapsedMinutes < 1440) relative = relativeTime.format(-Math.floor(elapsedMinutes / 60), 'hour');
        return { dateTime: date.toISOString(), clock: clockFormat.format(date), day, relative };
    }

    function characterIdentity(character) {
        const baseName = db.moments?.settings?.characterNameSource === 'real'
            ? character.realName || character.remarkName : character.remarkName || character.realName;
        return { name: character.momentsProfile?.nickname || baseName, avatar: character.avatar };
    }

    function feedAuthor(actorId, personaId, snapshot) {
        if (actorId === 'user') {
            const preset = db.myPersonaPresets?.find(item => item.id && item.id === personaId);
            const legacy = db.moments?.legacyUserIdentity;
            const name = snapshot?.name || preset?.name || legacy?.name;
            return name ? { name, avatar: snapshot?.avatar ?? preset?.avatar ?? legacy?.avatar, personaId: personaId || '' } : null;
        }
        const character = db.characters?.find(item => actorId === characterActorId(item));
        if (character) {
            const identity = characterIdentity(character);
            if (identity.name) return identity;
        }
        const contacts = db.moments?.contacts;
        const contact = Array.isArray(contacts) ? contacts.find(item => item?.actorId === actorId && item.kind === 'npc') : null;
        const name = snapshot?.name || contact?.nickname || contact?.name;
        return name ? { name, avatar: snapshot?.avatar ?? contact?.avatar } : null;
    }

    function postAuthor(post) {
        if (typeof post.id === 'string' && post.id.startsWith('role-moment:') && post.authorSnapshot?.name) return post.authorSnapshot;
        return feedAuthor(post.authorId, post.authorPersonaId, post.authorSnapshot) || { name: '发帖身份未保存' };
    }

    function canInteract(post) {
        return post?.kind === 'post' && Boolean(post.id) && !post.deletedAt &&
            (post.authorId === 'user' || post.audienceIds?.includes?.('user'));
    }

    function commentKey(postId, commentId) {
        return JSON.stringify([postId, commentId]);
    }

    function commentTrigger(postId, commentId) {
        return el('feed').querySelector(`[data-post-id="${CSS.escape(postId)}"] [data-comment-id="${CSS.escape(commentId)}"]`);
    }

    function selectedComment(moments, { postId, original }) {
        const post = postList(moments).find(item => item?.id === postId);
        if (!canInteract(post)) return {};
        const comment = liveComments(post).find(item => item.id === original.id && item.authorId === original.authorId);
        return { post, comment };
    }

    function deleteComment(selection) {
        const { postId, original } = selection;
        let updated;
        void store(current => {
            const { post, comment } = selectedComment(current, selection);
            if (!comment) return;
            // Keep only the recipient identity when another reply still points here.
            const hasReplies = liveComments(post).some(item => item.replyTo === comment.id);
            const comments = post.comments.slice();
            const index = comments.indexOf(comment);
            if (hasReplies) {
                const { id, authorId, authorPersonaId, authorSnapshot } = comment;
                comments[index] = { id, authorId, authorPersonaId, authorSnapshot: { name: authorSnapshot?.name }, deletedAt: Date.now() };
            } else comments.splice(index, 1);
            updated = { ...post, comments };
            current.posts = postList(current).map(item => item === post ? updated : item);
        }, 'confirm-feedback', () => {
            commentRewrites.get(commentKey(postId, original.id))?.abort();
            closeWindows(2);
            if (updated) refreshPostInteractions(updated);
            else renderFeed();
            showToast(updated ? '已删除这条评论。' : '这条评论已不存在。');
        });
    }

    function rewriteContext(post, original) {
        const describe = comment => ({ 正文: comment.text, 表情包: comment.sticker?.name });
        const context = { 原内容: describe(original) };
        if (original.replyTo) {
            const parent = liveComments(post).find(item => item.id === original.replyTo);
            context.回复对象 = parent ? {
                姓名: feedAuthor(parent.authorId, parent.authorPersonaId, parent.authorSnapshot)?.name,
                ...describe(parent)
            } : '原评论已删除';
        }
        return '\n\n本次重说的内容：\n' + JSON.stringify(context);
    }

    function setRewriteStatus(selection, message = '') {
        const { postId, original } = selection;
        const pending = commentRewrites.has(commentKey(postId, original.id));
        const row = commentTrigger(postId, original.id)?.closest('.moments-post-comment');
        row?.classList.toggle('is-rewriting', pending);
        const menu = dialogs.find(entry => entry.name === 'comment-menu');
        if (menu?.selection?.postId === postId && menu.selection.original.id === original.id) {
            const { comment } = selectedComment(db.moments, selection);
            const name = row?.querySelector('.moments-post-person').textContent;
            if (comment && name) {
                el('comment-preview').textContent = name + '：' + (comment.text || '') + (comment.sticker ? ' [表情包]' : '');
            }
            const control = el('comment-rewrite');
            control.textContent = pending ? '重说中…' : '重说';
            control.disabled = pending;
            feedback('comment-menu-feedback', message);
        } else if (message) showToast(message);
    }

    async function rewriteComment(selection) {
        const { postId, original } = selection;
        const key = commentKey(postId, original.id);
        if (busy || returning || original.authorId === 'user' || commentRewrites.has(key)) return;
        const { post, comment } = selectedComment(db.moments, selection);
        const character = audienceCharacters().find(item => characterActorId(item) === original.authorId);
        if (!comment || !character || !post.audienceIds?.includes(original.authorId)) {
            feedback('comment-menu-feedback', '找不到原评论、原角色或角色已无法查看这条动态。');
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        commentRewrites.set(key, controller);
        closeWindows();
        setRewriteStatus(selection);
        let message = '';
        try {
            const stickers = availableStickers(character);
            const instruction = commentInstruction(post, character, stickers, false, comment);
            const values = await requestCommentTexts(post, character, signal, instruction, rewriteContext(post, comment), '重说动态评论');
            const replacement = values.map(value => commentContent(value, stickers)).find(Boolean);
            if (!replacement) throw new Error('没有收到有效的评论');
            if (replacement.text === (comment.text || '') && replacement.sticker?.data === comment.sticker?.data) {
                message = '这次内容和原来一样，可以再试一次。';
                return;
            }
            let updated;
            await updateStoredMoments(current => {
                signal.throwIfAborted();
                // Re-read inside the transaction so a late result cannot restore a deletion or overwrite a newer edit.
                const { post: latest, comment: target } = selectedComment(current, selection);
                if (!target || !db.characters.includes(character) || !latest.audienceIds?.includes(target.authorId)
                    || target.replyTo !== comment.replyTo || target.text !== comment.text
                    || target.sticker?.data !== comment.sticker?.data) return current;
                const comments = latest.comments.map(item => item === target ? { ...item, ...replacement } : item);
                updated = { ...latest, comments };
                return { ...current, posts: postList(current).map(item => item === latest ? updated : item) };
            });
            if (updated) refreshPostInteractions(updated);
            else message = '原评论或可见范围已变化，未替换。';
        } catch (error) {
            if (!signal.aborted) message = '重说失败，已保留原评论。请重试。';
        } finally {
            commentRewrites.delete(key);
            setRewriteStatus(selection, message);
        }
    }

    function openCommentMenu(row) {
        if (busy || returning || dialogs.length || !row.isConnected || !el('manage-bar').hidden) return;
        const trigger = row.querySelector('.moments-comment-reply');
        if (!trigger) return;
        const postId = row.closest('.moments-post').dataset.postId;
        const post = postList(db.moments).find(item => item?.id === postId);
        if (!canInteract(post)) return;
        const original = liveComments(post).find(item => item.id === trigger.dataset.commentId);
        if (!original) return;
        const selection = { postId, original };
        el('comment-preview').textContent = '';
        el('comment-rewrite').hidden = original.authorId === 'user';
        if (!openWindow('comment-menu', trigger)) return;
        dialogs.at(-1).selection = selection;
        setRewriteStatus(selection);
        el('comment-preview').scrollTop = 0;
    }

    function setUpCommentMenu() {
        const menu = element('dialog', 'moments-persona-dialog moments-publish-window moments-comment-menu');
        menu.id = 'moments-comment-menu-window';
        menu.setAttribute('aria-labelledby', 'moments-comment-menu-title');
        menu.setAttribute('aria-describedby', 'moments-comment-preview');
        menu.innerHTML = `<div class="moments-persona-panel">
            <header class="moments-persona-header"><h2 id="moments-comment-menu-title">评论操作</h2></header>
            <p id="moments-comment-preview"></p>
            <p id="moments-comment-menu-feedback" class="moments-feedback" role="status" hidden></p>
            <footer class="moments-confirm-actions">
                <button type="button" data-moments-close autofocus>取消</button>
                <button type="button" id="moments-comment-delete">删除</button>
                <button type="button" id="moments-comment-rewrite" class="moments-action-primary">重说</button>
            </footer>
        </div>`;
        el('screen').append(menu);
        setUpWindow('comment-menu');
        // A touch that started on a comment may end over a newly opened action.
        // Only a fresh press inside this dialog can activate a button. Keyboard clicks have detail 0.
        let menuPressed = false;
        menu.addEventListener('pointerdown', () => { menuPressed = true; }, true);
        menu.addEventListener('close', () => { menuPressed = false; });
        menu.addEventListener('click', event => {
            if (event.detail && !menuPressed) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
            menuPressed = false;
        }, true);
        el('comment-delete').addEventListener('click', event => {
            showConfirmation('delete-comment', event.currentTarget, [], dialogs.at(-1).selection);
        });
        el('comment-rewrite').addEventListener('click', () => void rewriteComment(dialogs.at(-1).selection));

        const feed = el('feed');
        let press;
        function cancelPress() {
            clearTimeout(press?.timer);
            press = null;
        }
        feed.addEventListener('pointerdown', event => {
            cancelPress();
            const row = event.target.closest('.moments-post-comment');
            if (!row || !event.isPrimary || event.button !== 0) return;
            const { pointerId, clientX, clientY } = event;
            const timer = setTimeout(() => {
                cancelPress();
                openCommentMenu(row);
            }, 500);
            press = { pointerId, clientX, clientY, timer };
        });
        feed.addEventListener('pointermove', event => {
            if (press && (press.pointerId !== event.pointerId ||
                Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 10)) cancelPress();
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) feed.addEventListener(type, cancelPress);
        feed.closest('.moments-scroll').addEventListener('scroll', cancelPress, { passive: true });
        window.addEventListener('blur', cancelPress);
        feed.addEventListener('contextmenu', event => {
            const row = event.target.closest('.moments-post-comment');
            if (!row) return;
            event.preventDefault();
            if (event.pointerType !== 'touch') {
                cancelPress();
                openCommentMenu(row);
            }
        });
        feed.addEventListener('keydown', event => {
            const row = event.target.closest('.moments-post-comment');
            if (!row || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
            event.preventDefault();
            openCommentMenu(row);
        });
    }

    function commentForm(content, postId) {
        const form = element('form', 'moments-comment-form');
        const input = element('textarea');
        input.rows = 2;
        input.required = true;
        const feedback = element('p', 'moments-feedback');
        feedback.setAttribute('role', 'status');
        feedback.hidden = true;
        const actions = element('div', 'moments-comment-actions');
        const cancel = button('取消', () => close());
        const submit = element('button', 'moments-action-primary', '发送');
        submit.type = 'submit';
        actions.append(cancel, submit);
        form.append(input, feedback, actions);
        let replyTo;
        let trigger;
        function close() {
            const currentContent = form.parentElement || content;
            form.remove();
            (trigger?.isConnected ? trigger : currentContent.querySelector('.moments-post-comment-open'))?.focus();
        }
        form.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !submit.disabled) {
                event.preventDefault();
                close();
            }
        });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const text = input.value.trim();
            if (!text || submit.disabled) return;
            const { name, avatar, personaId } = getMomentsIdentity();
            const comment = {
                id: generateUUID(), authorId: 'user', authorPersonaId: personaId,
                authorSnapshot: { name, avatar }, text, replyTo, createdAt: Date.now()
            };
            input.readOnly = cancel.disabled = submit.disabled = true;
            feedback.hidden = true;
            try {
                let updated;
                await updateStoredMoments(current => {
                    const posts = postList(current).map(post => {
                        if (post.id !== postId || !canInteract(post) ||
                            (replyTo && !liveComments(post).some(item => item.id === replyTo))) return post;
                        updated = { ...post, comments: [...(Array.isArray(post.comments) ? post.comments : []), comment] };
                        return updated;
                    });
                    return { ...current, posts };
                });
                if (!updated) throw new Error('动态或评论已找不到。');
                close();
                refreshPostInteractions(updated);
                queueRepliesToUserComment(updated, comment);
            } catch (error) {
                feedback.textContent = error.message === '动态或评论已找不到。' ? error.message : '评论没有保存，请重试。';
                feedback.hidden = false;
            } finally {
                input.readOnly = cancel.disabled = submit.disabled = false;
            }
        });
        form.openFor = (anchor, target, name) => {
            if (submit.disabled) return;
            trigger = anchor;
            replyTo = target;
            input.placeholder = name ? '回复 ' + name : '写评论';
            input.setAttribute('aria-label', input.placeholder);
            feedback.hidden = true;
            input.focus({ preventScroll: true });
        };
        return form;
    }

    function openCommentForm(post, trigger, target, name) {
        const content = trigger.closest('.moments-post-content');
        let form = content.querySelector('.moments-comment-form');
        if (!form) {
            form = commentForm(content, post.id);
            content.append(form);
        }
        form.openFor(trigger, target, name);
    }

    function feedInteractions(post, author) {
        const resolve = (actorId, personaId, snapshot) => feedAuthor(actorId, personaId, snapshot)
            || (actorId === post.authorId && (actorId !== 'user' || !personaId || personaId === post.authorPersonaId) ? author : null);
        const likes = Array.isArray(post.likes) ? post.likes.map(id => {
            const ownAuthor = id === 'user' && post.authorId === 'user' && post.userLikePersonaId === post.authorPersonaId;
            return ownAuthor ? author : resolve(id, post.userLikePersonaId);
        }).filter(Boolean) : [];
        const comments = liveComments(post);
        const rows = element('div', 'moments-post-comments');
        for (const comment of comments) {
            const speaker = resolve(comment.authorId, comment.authorPersonaId, comment.authorSnapshot);
            const sticker = displayedMedia([{ ...comment.sticker, type: 'sticker' }])[0];
            if (!speaker || (!comment.text && !sticker)) continue;
            const reply = comment.replyTo ? post.comments.find(item => item?.id === comment.replyTo) : null;
            const recipient = reply && resolve(reply.authorId, reply.authorPersonaId, reply.authorSnapshot);
            const row = element('div', 'moments-post-comment');
            row.append(element('span', 'moments-post-person', speaker.name));
            if (recipient) row.append(element('span', 'moments-post-reply', '回复'), element('span', 'moments-post-person', recipient.name));
            row.append(document.createTextNode(`：${comment.text || ''}`));
            if (sticker) row.append(mediaImage(sticker));
            if (canInteract(post) && comment.id) {
                row.title = '长按或右键打开评论操作';
                row.classList.toggle('is-rewriting', commentRewrites.has(commentKey(post.id, comment.id)));
                const replyButton = button('回复', () => openCommentForm(post, replyButton, comment.id, speaker.name));
                replyButton.className = 'moments-comment-reply';
                replyButton.dataset.commentId = comment.id;
                replyButton.setAttribute('aria-label', '回复 ' + speaker.name + ' 的评论');
                replyButton.setAttribute('aria-keyshortcuts', 'Shift+F10');
                row.append(replyButton);
            }
            rows.append(row);
        }
        if (!likes.length && !rows.children.length) return null;
        const box = element('div', 'moments-post-interactions');
        if (likes.length) {
            const bar = element('div', 'moments-post-likes');
            const heart = element('span', 'moments-post-heart', '♡');
            heart.setAttribute('aria-hidden', 'true');
            const avatars = element('span', 'moments-post-like-avatars');
            for (const liker of likes.slice(0, 3)) avatars.append(authorPortrait(liker, 'moments-post-avatar'));
            const names = element('span', 'moments-post-like-names', likes.map(liker => liker.name).join(', '));
            bar.append(heart, avatars, names);
            box.append(bar);
        }
        if (rows.children.length) box.append(rows);
        return box;
    }

    function renderPostInteractions(content, post, author) {
        const previous = content.querySelector('.moments-post-interactions');
        const interactions = feedInteractions(post, author);
        if (previous && interactions) previous.replaceWith(interactions);
        else if (interactions) content.insertBefore(interactions, content.querySelector('.moments-comment-form'));
        else previous?.remove();
    }

    function refreshPostInteractions(post) {
        const card = el('feed')?.querySelector('[data-post-id="' + CSS.escape(post.id) + '"]');
        if (!card) return;
        const content = card.querySelector('.moments-post-content');
        const focused = content.contains(document.activeElement) ? document.activeElement.dataset.commentId : '';
        renderPostInteractions(content, post, postAuthor(post));
        const menu = dialogs.find(entry => entry.name === 'comment-menu');
        const fallback = content.querySelector('.moments-post-comment-open');
        if (menu?.selection.postId === post.id) menu.trigger = commentTrigger(post.id, menu.selection.original.id) || fallback;
        if (focused) (commentTrigger(post.id, focused) || fallback)?.focus({ preventScroll: true });
    }

    function appendPostMedia(content, media) {
        const pictures = media.filter(item => ['image', 'sticker', 'text-image'].includes(item.type));
        if (pictures.length) {
            const grid = element('div', 'moments-post-media' + (pictures.length === 1 ? ' is-single' : ''));
            for (const item of pictures) grid.append(mediaPreview(item, true));
            content.append(grid);
        }
        for (const item of media) {
            if (item.type === 'voice') {
                const audio = element('audio', 'moments-post-audio');
                audio.controls = true;
                audio.preload = 'none';
                audio.src = item.data;
                audio.setAttribute('aria-label', '播放动态语音');
                const transcript = element('details', 'moments-post-transcript');
                transcript.append(element('summary', '', '查看语音文字'), element('p', '', item.description));
                content.append(audio, transcript);
            } else if (item.type === 'file') {
                const file = button('下载 ' + item.name, () => void window.OvoChatFiles.downloadGenerated(item));
                file.className = 'moments-post-file';
                content.append(file);
            }
        }
    }

    function renderPost(post, now = new Date()) {
        const author = postAuthor(post);
        const date = postDate(post.createdAt, now);
        const card = element('article', 'moments-post');
        if (post.id) card.dataset.postId = post.id;
        const rail = element('div', 'moments-post-rail');
        rail.append(authorPortrait(author, 'moments-post-avatar'));
        if (date) {
            const mark = element('div', 'moments-post-mark');
            const clock = element('time', '', date.clock);
            clock.dateTime = date.dateTime;
            mark.append(clock, element('span', 'moments-post-day', date.day));
            rail.append(mark);
        }
        const content = element('div', 'moments-post-content');
        card.append(rail, content);
        content.append(element('h2', 'moments-post-name', author.name));
        if (post.text) content.append(element('p', 'moments-post-text', post.text));
        appendPostMedia(content, displayedMedia(post.media));
        const location = typeof post.location === 'string' ? post.location.trim() : '';
        if (location) content.append(element('p', 'moments-post-location', location));
        const footer = element('footer', 'moments-post-footer');
        if (date) {
            const time = element('time', '', date.relative);
            time.dateTime = date.dateTime;
            footer.append(time);
        }
        if (canInteract(post)) {
            const write = button('评论', () => openCommentForm(post, write));
            write.className = 'moments-post-comment-open';
            footer.append(write);
            const more = button('··', () => openPostMenu(post.id, more));
            more.className = 'moments-post-more';
            more.setAttribute('aria-label', '动态操作');
            more.setAttribute('aria-haspopup', 'dialog');
            more.setAttribute('aria-controls', 'moments-post-menu-window');
            footer.append(more);
            if (canDeletePost(post)) card.append(renderPostCheck(post, date));
        }
        if (footer.children.length) content.append(footer);
        renderPostInteractions(content, post, author);
        return card;
    }

    function renderFeed() {
        setCoverImage('cover-image', storedCover());
        const feed = el('feed');
        const posts = postList(db.moments).filter(post => post?.kind === 'post' && !post.deletedAt &&
            (post.authorId === 'user' || post.audienceIds?.includes?.('user'))).sort((a, b) => b.createdAt - a.createdAt);
        postChecks.clear();
        feed.replaceChildren();
        if (!posts.length) {
            feed.append(element('p', 'moments-feed-empty', '还没有动态'));
        }
        const now = new Date();
        for (const post of posts) feed.append(renderPost(post, now));
        for (const id of selectedPostIds) {
            if (!postChecks.has(id)) selectedPostIds.delete(id);
        }
        if (postChecks.size) updatePostManagement();
        else setPostManagement(false);
    }

    function init() {
        if (!el('camera-btn')) return;
        setUpCommentMenu();
        for (const name of ['signature', 'cover', 'publish', 'audience', 'text-image', 'sticker', 'post-menu', 'confirm', 'image']) setUpWindow(name);
        if (history.state?.[historyKey]) {
            const state = { ...history.state };
            delete state[historyKey];
            history.replaceState(state, '');
        }
        window.addEventListener('popstate', event => {
            returning = false;
            const top = dialogs.at(-1);
            if (top && top.name !== event.state?.[historyKey]) requestClose(true);
        });
        el('signature').addEventListener('click', openSignatureEditor);
        el('signature-form').addEventListener('submit', saveSignature);
        el('cover-btn').addEventListener('click', openCoverEditor);
        el('cover-pick').addEventListener('click', () => el('cover-file').click());
        el('cover-file').addEventListener('change', previewCoverFile);
        el('cover-url').addEventListener('input', () => setCoverPreview());
        el('cover-link-form').addEventListener('submit', previewCoverLink);
        el('cover-reset').addEventListener('click', () => {
            el('cover-url').value = '';
            setCoverPreview('');
        });
        el('cover-save').addEventListener('click', saveCover);
        for (const id of ['cover-image', 'cover-preview-image']) {
            el(id).addEventListener('load', event => { event.currentTarget.hidden = false; });
            el(id).addEventListener('error', event => { event.currentTarget.hidden = true; });
        }
        el('camera-btn').addEventListener('click', openPublisher);
        el('settings-btn').addEventListener('click', openCommentSettings);
        el('settings-back').addEventListener('click', event => {
            event.stopPropagation();
            switchScreen(el('screen').id);
            el('settings-btn').focus({ preventScroll: true });
        });
        el('comment-modes').addEventListener('change', saveCommentMode);
        el('publish-audience').addEventListener('click', openAudiencePicker);
        for (const id of ['audience-by-group', 'audience-by-character']) {
            el(id).addEventListener('change', event => {
                audienceEdit.choices.mode = event.currentTarget.value;
                updateAudiencePicker();
                el('audience-scroll').scrollTop = 0;
            });
        }
        el('audience-all').addEventListener('change', event => {
            const { choices, characters } = audienceEdit;
            choices.characterIds.clear();
            if (event.currentTarget.checked) characters.forEach(character => choices.characterIds.add(character.id));
            renderAudienceCharacters();
        });
        el('audience-form').addEventListener('submit', event => {
            event.preventDefault();
            if (dialogs.at(-1)?.name !== 'audience' || returning) return;
            draft.audience = audienceEdit.choices;
            renderAudienceSummary();
            closeWindows();
        });
        el('publish-add-image').addEventListener('click', () => el('publish-files').click());
        el('publish-files').addEventListener('change', addPhotos);
        el('publish-add-text-image').addEventListener('click', openTextImage);
        el('text-image-form').addEventListener('submit', addTextImage);
        el('text-image-description').addEventListener('input', event => {
            el('text-image-apply').disabled = !event.currentTarget.value.trim();
        });
        el('publish-add-sticker').addEventListener('click', openStickers);
        el('publish-form').addEventListener('submit', publish);
        el('publish-text').addEventListener('input', renderControls);
        el('sticker-search').addEventListener('input', renderStickers);
        el('sticker-category').addEventListener('change', renderStickers);
        el('manage-btn').addEventListener('click', togglePostManagement);
        el('manage-done').addEventListener('click', togglePostManagement);
        el('back-btn').addEventListener('click', () => setPostManagement(false));
        el('select-all').addEventListener('click', toggleAllPosts);
        el('delete-selected').addEventListener('click', event => {
            if (selectedPostIds.size) showConfirmation('delete-selected', event.currentTarget, [...selectedPostIds]);
        });
        el('post-like').addEventListener('click', toggleSelfLike);
        el('post-comment').addEventListener('click', handlePostComments);
        el('post-delete').addEventListener('click', event => showConfirmation('delete', event.currentTarget, [menuPost.id]));
        window.addEventListener('resize', positionPostMenu);
        el('confirm-apply').addEventListener('click', () => confirm());
        el('confirm-discard').addEventListener('click', () => confirm(true));
        el('full-image').addEventListener('error', () => {
            if (!el('full-text-image').hidden) return;
            el('full-image').hidden = true;
            feedback('image-feedback', '这张图片暂时无法打开。');
        });
    }

    return { init, refreshAvatarFrames, renderFeed, renderSignature, postPrompt, readPostReply, publishRolePost };
})();
