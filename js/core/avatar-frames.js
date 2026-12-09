window.OvoAvatarFrames = (() => {
    // Original item numbers in the downloaded collection. Item 101576 has one frame.
    const ids = new Set([
        100192, 101547, 101576, 102539, 102954, 103908, 103918, 104263, 104491, 104904,
        105376, 105643, 107198, 107694, 109901, 110322, 110326, 114365, 122593, 126278,
        126447, 128245, 129082, 129663, 129799, 132837, 139939, 141354, 141438, 141992,
        142116, 142510, 143325, 143386, 144072, 145163, 145891, 147819, 147846, 150664,
        151358, 151669, 152199, 152344, 152544, 152758, 153357, 154851, 155704, 156281,
        156358, 158302, 158462, 159699, 160032, 160608, 161103, 162641, 164309, 164571,
        164996, 166778, 167517, 167637, 167669, 168516, 168733, 169836, 170414, 172262,
        180478, 181289, 181405, 181650, 181856, 182017, 182189, 182658, 183402, 184859,
        186578, 186602, 188294, 190943, 193721, 193850, 194481, 194833, 195220, 195745,
        197603, 198636, 198777, 198844, 199016, 199172, 199384, 199409, 199619, 199833,
        200013, 200242, 201209, 202046, 203070, 203359, 203654, 204150, 204487, 204594,
        204628, 204733,
    ]);
    const sides = {
        char: { field: 'characterAvatarFrame', title: '角色头像框' },
        my: { field: 'myAvatarFrame', title: '我的头像框' },
    };
    const artClass = 'ovo-avatar-frame-art';
    const slotClass = 'ovo-avatar-frame';
    const historyKey = 'ovoAvatarFramePicker';
    const assetRoot = 'assets/avatar-frames/';
    const staticFrameId = 101576;
    const defaultSize = 100;
    const minSize = 60;
    const maxSize = 150;
    let showPicker;

    function frameId(value) {
        const id = Number(value?.id ?? value);
        return ids.has(id) ? id : 0;
    }

    function frameSize(value) {
        const size = Number(value?.size ?? defaultSize);
        return Number.isFinite(size) ? Math.min(maxSize, Math.max(minSize, Math.round(size))) : defaultSize;
    }

    function applySize(slot, size) {
        if (size === defaultSize) slot.style.removeProperty('--ovo-avatar-frame-scale');
        else slot.style.setProperty('--ovo-avatar-frame-scale', size / defaultSize);
        slot.toggleAttribute('data-frame-enlarged', size > defaultSize);
    }

    const optionType = id => id === staticFrameId ? '静态' : '动态';
    const thumbnailSrc = id => `${assetRoot}${id}-thumb.webp`;
    const frameSrc = id => `${assetRoot}${id}.webp`;

    function setFrame(slot, value, lazy = false) {
        if (!slot) return null;
        const id = frameId(value);
        applySize(slot, id ? frameSize(value) : defaultSize);
        const previous = slot.querySelector(`:scope > .${artClass}`);
        if (previous?.dataset.frameId === String(id) && (!previous.complete || previous.naturalWidth)) return previous;
        previous?.remove();
        if (!id) return null;
        const art = document.createElement('img');
        art.className = artClass;
        art.alt = '';
        art.draggable = false;
        art.dataset.frameId = id;
        art.decoding = 'async';
        if (lazy) art.loading = 'lazy';
        art.src = frameSrc(id);
        slot.append(art);
        return art;
    }

    function decorate(avatar, value, lazy = avatar.classList.contains('message-avatar')) {
        const existing = avatar.parentElement;
        const wrapped = existing?.classList.contains(slotClass);
        const visible = !avatar.matches('.avatar-hidden, .avatar-invisible');
        if (!frameId(value) || !visible) {
            if (wrapped) existing.replaceWith(avatar);
            return avatar;
        }
        const slot = wrapped ? existing : document.createElement('span');
        if (!wrapped) {
            slot.className = slotClass;
            avatar.replaceWith(slot);
            slot.append(avatar);
        }
        setFrame(slot, value, lazy);
        return slot;
    }

    function updateMessages(root, chat) {
        if (!root) return;
        for (const avatar of root.querySelectorAll('.message-info .message-avatar')) {
            const sent = avatar.closest('.message-wrapper')?.classList.contains('sent');
            decorate(avatar, sent ? chat.myAvatarFrame : chat.characterAvatarFrame);
        }
    }

    function updateSettings(chat) {
        for (const [side, { field }] of Object.entries(sides)) {
            const avatar = document.getElementById(`setting-${side}-avatar-preview`);
            const button = document.getElementById(`setting-${side}-avatar-frame`);
            const id = frameId(chat[field]);
            setFrame(avatar?.parentElement?.closest(`.${slotClass}`), id);
            if (!button) continue;
            if (id) button.setAttribute('aria-description', '已戴上');
            else button.removeAttribute('aria-description');
            if (side === 'char') button.textContent = id ? '更换头像框' : '头像框';
            else button.querySelector('[data-frame-state]').textContent = id ? '已戴上' : '选择';
        }
    }

    function setupPicker() {
        if (showPicker) return showPicker;
        const dialog = document.getElementById('ovo-avatar-frame-picker');
        if (!dialog) return;
        const title = dialog.querySelector('h2');
        const preview = dialog.querySelector('.ovo-avatar-frame-demo .ovo-avatar-frame');
        const photo = preview.querySelector('.ovo-avatar-frame-demo-photo');
        const fallback = preview.querySelector('.ovo-avatar-frame-demo-fallback');
        const status = dialog.querySelector('.ovo-avatar-frame-status');
        const sizeControls = dialog.querySelector('.ovo-avatar-frame-size');
        const sizeInput = sizeControls.querySelector('input');
        const sizeOutput = sizeControls.querySelector('output');
        const sizeReset = sizeControls.querySelector('button');
        sizeInput.min = minSize;
        sizeInput.max = maxSize;
        const grid = dialog.querySelector('.ovo-avatar-frame-grid');
        const wear = dialog.querySelector('[data-frame-action="wear"]');
        const remove = dialog.querySelector('[data-frame-action="remove"]');
        const options = new Map();
        const playing = new Set();
        let session;
        let saving = false;
        let returning = false;
        let pressedBackdrop = false;
        let historyMarker = 0;

        // Use the scrolling grid as the viewport so off-screen cards do not keep decoding animations.
        const visibleRatio = 0.01;
        const visiblePreviews = new IntersectionObserver(entries => {
            if (!dialog.open) return;
            for (const { target, intersectionRatio } of entries) {
                setPlaying(target, intersectionRatio >= visibleRatio);
            }
        }, { root: grid, threshold: visibleRatio });

        function setPlaying(option, active) {
            if (playing.has(option) === active) return;
            const id = option.dataset.choice;
            if (active) playing.add(option);
            else playing.delete(option);
            option.firstElementChild.src = active ? frameSrc(id) : thumbnailSrc(id);
        }

        function populate() {
            for (const id of ids) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.choice = id;
                button.setAttribute('aria-label', `${optionType(id)}头像框 ${id}`);
                const image = document.createElement('img');
                image.alt = '';
                image.loading = 'lazy';
                image.decoding = 'async';
                image.src = thumbnailSrc(id);
                if (id !== staticFrameId) {
                    image.addEventListener('error', () => {
                        if (image.getAttribute('src') === frameSrc(id)) setPlaying(button, false);
                    });
                }
                button.append(image);
                options.set(id, button);
                grid.append(button);
            }
        }

        function refreshActions() {
            const { equipped, selected, ready, adjustable, size, equippedSize } = session;
            const sameFrame = selected === equipped;
            wear.textContent = adjustable && sameFrame && equipped ? '保存' : '戴上';
            wear.disabled = saving || !ready || (sameFrame && size === equippedSize);
            remove.disabled = saving || !equipped;
            sizeInput.disabled = saving || !selected;
            sizeReset.disabled = sizeInput.disabled || size === defaultSize;
        }

        function updatePreviewSize(size) {
            session.size = size;
            applySize(preview, size);
            sizeInput.value = size;
            sizeInput.setAttribute('aria-valuetext', `${size}%`);
            sizeOutput.textContent = `${size}%`;
        }

        function describePreview() {
            const { selected, equipped, size, equippedSize } = session;
            const worn = selected === equipped && size === equippedSize;
            status.textContent = `${worn ? '已戴上' : '试戴中'} · ${optionType(selected)}头像框`;
        }

        function choose(id) {
            const { equipped, equippedSize } = session;
            const size = id === session.selected ? session.size : id === equipped ? equippedSize : defaultSize;
            session.selected = id;
            session.ready = false;
            for (const [item, button] of options) button.setAttribute('aria-pressed', String(item === id));
            const art = setFrame(preview, { id, size });
            updatePreviewSize(size);
            refreshActions();
            status.textContent = id ? '加载中…' : '点一个头像框试戴';
            if (!art) return;
            art.decode().then(() => {
                if (!dialog.open || !preview.contains(art)) return;
                session.ready = true;
                describePreview();
                refreshActions();
            }).catch(() => {
                if (dialog.open && preview.contains(art)) status.textContent = '头像框加载失败，点选后重试';
            });
        }

        function moveFocus(option, focus = false) {
            grid.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
            option.tabIndex = 0;
            if (focus) option.focus();
        }

        function open({ trigger, heading, avatar, initials = '', radius = '', adjustable = false, equipped: frame, save }) {
            if (session || saving || returning) return;
            if (!options.size) populate();
            const equipped = frameId(frame);
            const equippedSize = adjustable && equipped ? frameSize(frame) : defaultSize;
            session = { equipped, equippedSize, adjustable, save, trigger, marker: ++historyMarker };
            title.textContent = heading;
            sizeControls.hidden = !adjustable;
            dialog.toggleAttribute('data-adjust-frame-size', adjustable);
            fallback.textContent = initials;
            photo.hidden = !avatar;
            fallback.hidden = Boolean(avatar);
            if (avatar) photo.src = avatar;
            else photo.removeAttribute('src');
            preview.style.borderRadius = radius;
            for (const [id, option] of options) {
                option.tabIndex = -1;
                option.toggleAttribute('data-equipped', equipped === id);
            }
            const firstOption = options.get(equipped) || options.values().next().value;
            moveFocus(firstOption);
            choose(equipped);
            pressedBackdrop = false;
            dialog.showModal();
            grid.scrollTop = Math.max(0, firstOption.offsetTop - grid.clientHeight / 2 + firstOption.offsetHeight / 2);
            for (const [id, option] of options) {
                if (id !== staticFrameId) visiblePreviews.observe(option);
            }
            history.pushState({ ...history.state, [historyKey]: session.marker }, '');
        }

        async function commit(id) {
            if (saving) return;
            const { save, size } = session;
            saving = true;
            refreshActions();
            status.textContent = '正在保存…';
            let saved;
            try { saved = await save(id, size); }
            catch (error) { console.error('Avatar frame save failed:', error); }
            saving = false;
            if (!saved) {
                if (dialog.open) {
                    status.textContent = '保存失败，请重试';
                    refreshActions();
                } else showToast('头像框保存失败，请重试');
                return;
            }
            if (dialog.open) dialog.close();
        }

        for (const [side, { field, title: heading }] of Object.entries(sides)) {
            const trigger = document.getElementById(`setting-${side}-avatar-frame`);
            trigger?.addEventListener('click', () => {
                if (currentChatType !== 'private') return;
                const chat = db.characters.find(character => character.id === currentChatId);
                if (!chat) return;
                const avatar = document.getElementById(`setting-${side}-avatar-preview`);
                const room = document.getElementById('chat-room-screen');
                const radius = room.dataset.ovoBeauty === 'live' ? '--obr-avatar' : '--chat-avatar-radius';
                open({
                    trigger, heading, equipped: chat[field], avatar: avatar.getAttribute('src'),
                    radius: getComputedStyle(room).getPropertyValue(radius).trim(),
                    save: id => saveChatFrame(chat, field, id),
                });
            });
        }
        photo.addEventListener('error', () => {
            photo.hidden = true;
            fallback.hidden = false;
        });
        function changeSize(size) {
            updatePreviewSize(size);
            if (session.ready) describePreview();
            refreshActions();
        }
        sizeInput.addEventListener('input', () => changeSize(Number(sizeInput.value)));
        sizeReset.addEventListener('click', () => {
            changeSize(defaultSize);
            sizeInput.focus({ preventScroll: true });
        });
        dialog.querySelector('.ovo-avatar-frame-close').addEventListener('click', () => dialog.close());
        wear.addEventListener('click', () => commit(session.selected));
        remove.addEventListener('click', () => commit(0));
        grid.addEventListener('click', event => {
            const option = event.target.closest('[data-choice]');
            if (!option || saving) return;
            moveFocus(option);
            choose(Number(option.dataset.choice));
        });
        grid.addEventListener('keydown', event => {
            const option = event.target.closest('[data-choice]');
            if (!option) return;
            const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
            const items = Array.from(options.values());
            const index = items.indexOf(option);
            const nextIndex = {
                ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - columns, ArrowDown: index + columns,
                Home: 0, End: items.length - 1,
            }[event.key];
            if (nextIndex === undefined) return;
            event.preventDefault();
            moveFocus(items[Math.max(0, Math.min(items.length - 1, nextIndex))], true);
        });
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) dialog.close();
            pressedBackdrop = false;
        });
        dialog.addEventListener('close', () => {
            const { trigger, marker } = session;
            session = null;
            visiblePreviews.disconnect();
            visiblePreviews.takeRecords();
            for (const option of playing) setPlaying(option, false);
            setFrame(preview, 0);
            if (history.state?.[historyKey] === marker) {
                returning = true;
                history.back();
            }
            trigger.focus({ preventScroll: true });
        });
        window.addEventListener('popstate', event => {
            returning = false;
            if (dialog.open && event.state?.[historyKey] !== session.marker) dialog.close();
        });
        showPicker = open;
        return showPicker;
    }

    async function saveChatFrame(chat, field, id) {
        const before = chat[field];
        if (id) chat[field] = id;
        else delete chat[field];
        let saved;
        try { saved = await saveCharacter(chat.id); }
        finally {
            if (!saved) {
                if (before === undefined) delete chat[field];
                else chat[field] = before;
            }
        }
        if (saved && currentChatType === 'private' && currentChatId === chat.id) {
            updateSettings(chat);
            updateMessages(document.getElementById('message-area'), chat);
        }
        return saved;
    }

    return { decorate, openPicker: config => setupPicker()?.(config), setupPicker, updateMessages, updateSettings };
})();
