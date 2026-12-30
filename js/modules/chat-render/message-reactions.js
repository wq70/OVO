window.OvoMessageReactions = (() => {
    const emojis = new Map([
        ['❤️', '爱心'], ['👍', '赞'], ['😂', '笑哭'], ['😮', '惊讶'], ['🥺', '可怜巴巴'], ['🎉', '庆祝'],
        ['🥰', '喜欢'], ['😍', '心动'], ['🫶', '比心'], ['🙌', '欢呼'], ['👏', '鼓掌'], ['🔥', '太棒了'],
        ['😆', '大笑'], ['🤣', '笑到打滚'], ['😅', '尴尬笑'], ['👀', '看一看'], ['🤔', '思考'], ['❓', '疑问'],
        ['🫂', '拥抱'], ['😢', '难过'], ['😭', '大哭'], ['🙏', '感谢'], ['😮‍💨', '叹气'], ['👎', '不赞同'],
        ['😋', '馋嘴'], ['🫪', '扭曲脸'], ['😚', '亲亲'], ['😇', '天使'], ['🙄', '翻白眼']
    ]);
    const emojiList = [...emojis.keys()];
    const libraryKey = 'ovo.messageReactions.custom.v1';
    // Keep joined emoji, skin tones, flags and keycaps intact, including newer pictographs.
    const glyph = /\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?/u;
    const sequence = new RegExp(
        String.raw`🏴[\u{E0020}-\u{E007E}]+\u{E007F}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|`
        + glyph.source + '(?:\\u200D' + glyph.source + ')*', 'gu');
    const singleEmoji = new RegExp('^(?:' + sequence.source + ')$', 'u');
    const emojiKey = emoji => emoji.replace(/\uFE0F/g, '');
    const defaults = new Map(emojiList.map(emoji => [emojiKey(emoji), emoji]));

    function validEmoji(value) {
        return typeof value === 'string' && value.length <= 64 && singleEmoji.test(value);
    }

    function customEmojis() {
        const custom = new Map();
        try {
            const stored = JSON.parse(localStorage.getItem(libraryKey) || '[]');
            if (Array.isArray(stored)) {
                for (const emoji of stored) {
                    if (validEmoji(emoji) && !defaults.has(emojiKey(emoji))) custom.set(emojiKey(emoji), emoji);
                }
            }
        } catch { /* Built-in reactions remain available without browser storage. */ }
        return custom;
    }

    function changeLibrary(additions, remove) {
        const custom = customEmojis();
        const before = custom.size;
        if (remove) custom.delete(emojiKey(remove));
        for (const emoji of additions) {
            if (!validEmoji(emoji)) continue;
            const key = emojiKey(emoji);
            if (!defaults.has(key) && !custom.has(key)) custom.set(key, emoji);
        }
        if (before === custom.size) return false;
        localStorage.setItem(libraryKey, JSON.stringify([...custom.values()]));
        return true;
    }

    const moreIcon = 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12h8m-4-4v8';
    const actionGroups = [
        [
            [['复制'], 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2'],
            [['引用'], 'M9 17l-5-5 5-5m-5 5h11a5 5 0 0 1 5 5v2'],
            [['编辑'], 'M12 20h9m-4.5-16.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
            [['转发'], 'm15 17 5-5-5-5m5 5H9a5 5 0 0 0-5 5v2'],
            [['生成图片', '重新生图'], 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm5 6a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Zm11 6-5-5-11 11'],
            [['朗读', '继续朗读', '暂停朗读', '正在生成语音'], 'M3 9v6h4l5 4V5L7 9Zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12'],
            [['下载语音'], 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4']
        ],
        [
            [['收藏'], 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z'],
            [['多选收藏'], 'M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2'],
            [['插入节点'], moreIcon],
            [['进入调试', '退出调试', 'API 调用详情'], 'm8 6-6 6 6 6m8-12 6 6-6 6'],
            [['编辑时间'], 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2'],
            [['重新查询'], 'M20 7v5h-5m5 0a8 8 0 1 0-2 5'],
            [['用这张图美化'], 'm12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z']
        ],
        [
            [['撤回'], 'M3 7v6h6m12 4a9 9 0 0 0-15-6.7L3 13'],
            [['删除'], 'M3 6h18M6 6l1 14h10l1-14M9 6V3h6v3m-5 4v6m4-6v6']
        ]
    ];
    const recentMessageLimit = 10;
    const playerSaves = new WeakSet();
    let activeMenu;
    let returningFromMenu = false;

    function eligible(message) {
        return Boolean(message?.id && ['user', 'assistant', 'char'].includes(message.role)
            && !message.isWithdrawn && !message.hiddenFromDisplay && !message.isThinking && !message.isStatusUpdate
            && !message.isNodeBoundary && !message.isNodeSummaryMsg && !message.isAvatarAction && !message.isMomentsActivity
            && !message.isVoiceCallMessage && !message.isUserNicknameNotice && !message.isCharacterRemarkNotice
            && !/^(?:poll(?:_action|_notice)?|poke|mcp_activity|character_group_invite)$/.test(message.type || '')
            && !/^\s*\[(?:system(?:-display)?|avatar-action):/i.test(message.content || ''));
    }

    function prepareRound(chat, history) {
        if (chat.characterMessageReactionsEnabled !== true) return null;
        const candidates = history.filter(message => eligible(message) && message.role === 'user').slice(-recentMessageLimit);
        if (!candidates.length) return null;
        return candidates.map(message => ({
            id: message.id,
            text: (typeof message.content === 'string' ? message.content.replace(/\s+/g, ' ').trim().slice(0, 220) : '')
                || '媒体消息'
        }));
    }

    // Keep the original numbering even if history changes before the cloud reply arrives.
    function validReactionIds(ids) {
        return Array.isArray(ids) && ids.length > 0 && ids.length <= recentMessageLimit
            && ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(id))
            && new Set(ids).size === ids.length;
    }

    function snapshotRound(round) {
        const ids = round?.map(message => message.id);
        return validReactionIds(ids) ? ids : undefined;
    }

    function restoreRound(ids) {
        return validReactionIds(ids) ? ids.map(id => ({ id })) : null;
    }

    function prompt(chat, round) {
        if (!round?.length) return '';
        const name = (chat.realName || chat.name || '').replace(/\s+/g, ' ').trim();
        const instruction = name ? `${name} 可以给列表中的一条消息选一个表情。` : '可以给列表中的一条消息选一个表情。';
        const candidates = round.map(({ text }, index) => `${index + 1} ${JSON.stringify(text)}`);
        return [
            '【消息表态】',
            instruction + '没有合适的时机就跳过，无需每轮都点，也无需解释为什么点。',
            '要表态时另起一行写 `<表态>3 🎉</表态>`。只能使用本轮给出的消息编号，编号后放一个表情。可以选表情库里的，也可以用更贴切的新表情，新表情会自动收录。',
            '表情库：' + [...emojiList, ...customEmojis().values()].join(' '),
            '本轮可表态消息：',
            ...candidates
        ].join('\n');
    }

    function readReply(text) {
        let choice = null;
        const examples = /<(thinking|think|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1>|(?![\s\S]))|```[\s\S]*?(?:```|(?![\s\S]))/;
        const standalone = /^[ \t]*<表态>([^<\[\r\n]*?)<\/表态>[ \t]*(?=\r?$)/;
        const misplaced = /<表态>(?:(?!<表态>|\[[^\[\]\r\n]+[：:])[\s\S])*?<\/表态>/;
        const fragments = /<表态(?=[\s>]|$)[ \t]*>?(?:[ \t]*\r?\n[ \t]*(?=\d))?[^\r\n<\[]*|<\/表态(?=[\s>]|$)[ \t]*>?/gim;
        const pattern = new RegExp([examples, standalone, misplaced, fragments].map(part => part.source).join('|'), 'gim');
        const cleaned = text.replace(pattern,
            (match, thinkingTag, payload) => {
                if (thinkingTag || match.startsWith('```')) return match.replace(fragments, '');
                if (payload === undefined) return '';
                const command = /^([1-9]\d*)[ \t]+(\S+)$/.exec(payload.trim());
                if (!choice && command && validEmoji(command[2])) {
                    const key = emojiKey(command[2]);
                    choice = { index: Number(command[1]) - 1, emoji: defaults.get(key) || customEmojis().get(key) || command[2] };
                }
                return '';
            });
        return { cleaned, choice };
    }

    function stageReply(chat, round, choice) {
        if (!choice || chat.characterMessageReactionsEnabled !== true || !validEmoji(choice.emoji)) return null;
        const id = round?.[choice.index]?.id;
        if (!id) return null;
        const message = chat.history.find(item => item.id === id);
        if (!eligible(message) || message.role !== 'user' || message.isContextDisabled || message.excludeFromContext
            || message.reactionEmoji === choice.emoji) return null;
        const previous = message.reactionEmoji;
        message.reactionEmoji = choice.emoji;
        return {
            finish(saved) {
                if (!saved && message.reactionEmoji === choice.emoji) {
                    if (previous === undefined) delete message.reactionEmoji;
                    else message.reactionEmoji = previous;
                }
                if (saved) {
                    try {
                        changeLibrary([choice.emoji]);
                    } catch (error) {
                        console.warn('新表情未能存入本机表情库', error);
                    }
                    refreshBadge(chat, message);
                }
            }
        };
    }

    function element(tag, className, label) {
        const node = document.createElement(tag);
        node.className = className;
        if (tag === 'button') node.type = 'button';
        if (label) node.textContent = label;
        return node;
    }

    function icon(pathData, className = 'ovo-reaction-icon', viewBox = '0 0 24 24') {
        const namespace = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(namespace, 'svg');
        svg.setAttribute('class', className);
        svg.setAttribute('viewBox', viewBox);
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(namespace, 'path');
        path.setAttribute('d', pathData);
        svg.append(path);
        return svg;
    }

    const reactionOutline = 'M 17.6 26.9 A 13.4 13.4 0 1 1 24.5 22.3 C 23.9 23.2 24.2 24.2 25 25.1 '
        + 'C 26.3 26.6 26.1 28.9 24.6 30.1 C 23 31.4 20.7 31.1 19.6 29.6 C 18.9 28.7 19 26.5 17.6 26.9 Z';
    const secondReactionOutline = 'M -4.6 14 A 13.4 13.4 0 1 1 -31.4 14 A 13.4 13.4 0 1 1 -4.6 14 Z';

    function updateReactionPlate(badges, paired) {
        const viewBox = paired ? '-32 0 60 38' : '0 0 28 38';
        const outline = paired ? `${reactionOutline} ${secondReactionOutline}` : reactionOutline;
        badges.classList.toggle('is-paired', paired);
        let plate = badges.querySelector(':scope > .ovo-message-reaction-plate');
        if (plate) {
            if (plate.getAttribute('viewBox') === viewBox) return;
            plate.setAttribute('viewBox', viewBox);
            plate.querySelector('path').setAttribute('d', outline);
            return;
        }
        plate = icon(outline, 'ovo-message-reaction-plate', viewBox);
        const dot = document.createElementNS(plate.namespaceURI, 'circle');
        dot.setAttribute('cx', '26');
        dot.setAttribute('cy', '34.5');
        dot.setAttribute('r', '1.8');
        plate.append(dot);
        badges.prepend(plate);
    }

    function bubbleFor(wrapper) {
        return wrapper?.querySelector('.message-bubble-row > :not(.message-info)');
    }

    function playerReactionField(message) {
        return message.role === 'user' ? 'selfReactionEmoji' : 'reactionEmoji';
    }

    function updateBadge(bubble, chat, message) {
        const ownEmoji = message[playerReactionField(message)];
        const roleEmoji = message.role === 'user' ? message.reactionEmoji : undefined;
        // Removing a library entry must not remove reactions from chat history.
        const hasOwn = validEmoji(ownEmoji);
        const hasRole = validEmoji(roleEmoji);
        const sharedEmoji = hasOwn && hasRole && emojiKey(ownEmoji) === emojiKey(roleEmoji);
        let badges = bubble.querySelector(':scope > .ovo-message-reactions');
        if (!hasOwn && !hasRole) {
            badges?.remove();
            bubble.classList.remove('ovo-message-reaction-anchor');
            return;
        }
        if (!badges) {
            badges = element('span', 'ovo-message-reactions');
            bubble.append(badges);
        }
        bubble.classList.add('ovo-message-reaction-anchor');
        updateReactionPlate(badges, !sharedEmoji && hasOwn && hasRole);

        for (const [kind, emoji] of [['own', ownEmoji], ['role', sharedEmoji ? undefined : roleEmoji]]) {
            let badge = badges.querySelector(`.is-${kind}`);
            if (!validEmoji(emoji)) {
                badge?.remove();
                continue;
            }
            const label = emojis.get(emoji) || emoji;
            const isOwn = kind === 'own';
            const interactive = isOwn && !bubble.closest('button, a, [role="button"]');
            if (!badge) {
                badge = element(interactive ? 'button' : 'span', `ovo-message-reaction is-${kind}`);
                if (!interactive) badge.setAttribute('role', 'img');
                if (isOwn) badges.prepend(badge);
                else badges.append(badge);
                if (interactive) {
                    badge.addEventListener('click', event => {
                        event.stopPropagation();
                        const live = chat.history.find(item => item.id === message.id);
                        if (!isInMultiSelectMode) void savePlayerReaction(chat, live, '', bubble);
                    });
                }
            }
            const name = (chat.realName || chat.name || '').trim();
            const showCount = isOwn && sharedEmoji;
            const description = (isOwn
                ? (interactive ? `撤销表态：${label}` : `已表态：${label}`)
                : (name ? `${name}的表态：${label}` : `消息收到表态：${label}`)) + (showCount ? '，共 2 个表态' : '');
            const glyph = element('span', 'ovo-message-reaction-glyph', emoji);
            glyph.setAttribute('aria-hidden', 'true');
            badge.replaceChildren(glyph);
            if (showCount) {
                const number = element('span', 'ovo-message-reaction-count', '2');
                number.setAttribute('aria-hidden', 'true');
                badge.append(number);
            }
            badge.setAttribute('aria-label', description);
            badge.title = description;
        }
    }

    function refreshBadge(chat, message) {
        if (currentChatType !== 'private' || currentChatId !== chat.id) return;
        const wrapper = document.querySelector(`#message-area .message-wrapper[data-id="${CSS.escape(String(message.id))}"]`);
        const bubble = bubbleFor(wrapper);
        if (bubble) updateBadge(bubble, chat, message);
    }

    async function savePlayerReaction(chat, message, emoji, focusTarget) {
        if (!eligible(message) || playerSaves.has(message) || (emoji && !validEmoji(emoji))
            || db.characters.find(character => character.id === chat.id) !== chat || !chat.history.includes(message)) return;
        const field = playerReactionField(message);
        const previous = message[field];
        const next = validEmoji(previous) && emojiKey(previous) === emojiKey(emoji) ? '' : emoji;
        if (!next && previous === undefined) return;
        playerSaves.add(message);
        if (next) message[field] = next;
        else delete message[field];
        let saved = false;
        try {
            saved = await saveCharacter(chat.id) !== false;
        } catch (error) {
            console.error('Could not save message reaction:', error);
        } finally {
            playerSaves.delete(message);
            if (!saved) {
                if (previous === undefined) delete message[field];
                else message[field] = previous;
            }
            refreshBadge(chat, message);
            if (saved && !next && focusTarget?.isConnected && document.activeElement === document.body) {
                focusTarget.focus({ preventScroll: true });
            }
        }
    }

    function decorate(wrapper, chat, message) {
        if (!eligible(message)) return;
        const bubble = bubbleFor(wrapper);
        if (!bubble) return;
        updateBadge(bubble, chat, message);
        const originalWrapper = bubble.closest('.message-wrapper');
        if (!originalWrapper) return;
        bubble.tabIndex = bubble.tabIndex < 0 ? 0 : bubble.tabIndex;
        bubble.setAttribute('aria-haspopup', 'dialog');
        bubble.addEventListener('keydown', event => {
            if (event.target !== bubble || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return;
            event.preventDefault();
            const rect = bubble.getBoundingClientRect();
            handleMessageLongPress(originalWrapper, rect.left, rect.top);
        });
    }

    function groupedActions(items) {
        const remaining = new Set(items);
        const menu = actionGroups.map(group => {
            const entries = [];
            for (const [labels, pathData] of group) {
                for (const item of remaining) {
                    if (!labels.includes(item.label)) continue;
                    entries.push({ item, pathData });
                    remaining.delete(item);
                }
            }
            return entries;
        });
        menu.splice(-1, 0, Array.from(remaining, item => ({ item })));
        return menu;
    }

    function bindRemoval(button, remove) {
        button.title = '长按移出表情库';
        button.setAttribute('aria-keyshortcuts', 'Delete');
        let timer;
        const cancel = () => clearTimeout(timer);
        button.addEventListener('pointerdown', event => {
            cancel();
            if (!event.isPrimary || event.button !== 0) return;
            const { clientX, clientY } = event;
            button.onpointermove = move => {
                if (Math.hypot(move.clientX - clientX, move.clientY - clientY) > 10) cancel();
            };
            timer = setTimeout(remove, 550);
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, cancel);
        button.addEventListener('contextmenu', event => {
            event.preventDefault();
            cancel();
            remove();
        });
        button.addEventListener('keydown', event => {
            if (event.key === 'Delete') {
                event.preventDefault();
                remove();
            }
        });
    }

    function openMenu(wrapper, chat, message, items, trigger) {
        const bubble = trigger?.matches('.message-bubble') ? trigger : bubbleFor(wrapper);
        if (!eligible(message) || !bubble || !bubble.isConnected) return false;
        if (activeMenu || returningFromMenu) return true;
        removeContextMenu();
        const dialog = element('dialog', 'ovo-reaction-dialog');
        dialog.setAttribute('aria-label', '消息操作');
        const shade = element('div', 'ovo-reaction-shade');
        shade.setAttribute('aria-hidden', 'true');
        const toolbar = element('div', 'ovo-reaction-toolbar');
        toolbar.setAttribute('role', 'group');
        toolbar.setAttribute('aria-label', '常用表情');
        const actions = element('div', 'ovo-reaction-actions');
        const library = element('div', 'ovo-reaction-library');
        library.hidden = true;
        library.id = 'ovo-reaction-library';
        const libraryHead = element('div', 'ovo-reaction-library-head');
        const less = element('button', 'ovo-reaction-less', '×');
        less.setAttribute('aria-label', '收起更多表情');
        libraryHead.append(element('strong', '', '更多表情'), less);
        const extra = element('div', 'ovo-reaction-extra');
        library.append(libraryHead, extra);
        const more = element('button', 'ovo-reaction-more');
        more.append(icon(moreIcon));
        more.setAttribute('aria-label', '更多表情');
        more.setAttribute('aria-controls', library.id);
        more.setAttribute('aria-expanded', 'false');
        const focusTrigger = trigger || bubble;
        const messageArea = wrapper.closest('#message-area');
        let afterClose;
        let dismissEditor;

        function choose(emoji) {
            afterClose = () => savePlayerReaction(chat, message, emoji, focusTrigger);
            dialog.close();
        }

        function emojiButton(emoji, custom = false) {
            const button = element('button', 'ovo-reaction-emoji', emoji);
            const current = message[playerReactionField(message)];
            button.setAttribute('aria-label', emojis.get(emoji) || emoji);
            button.setAttribute('aria-pressed', String(validEmoji(current) && emojiKey(current) === emojiKey(emoji)));
            button.addEventListener('click', () => { if (!dismissEditor) choose(emoji); });
            if (custom) bindRemoval(button, () => editLibrary(button, emoji));
            return button;
        }

        const add = element('button', 'ovo-reaction-add', '＋');
        add.setAttribute('aria-label', '添加表情');
        add.addEventListener('click', () => editLibrary(add));
        toolbar.append(...emojiList.slice(0, 6).map(emoji => emojiButton(emoji)), more);

        function renderLibrary() {
            extra.replaceChildren(...emojiList.slice(6).map(emoji => emojiButton(emoji)),
                ...Array.from(customEmojis().values(), emoji => emojiButton(emoji, true)), add);
        }

        function editLibrary(triggerButton, remove) {
            if (dismissEditor || !dialog.open || library.hidden || !triggerButton.isConnected) return;
            const overlay = element('dialog', 'ovo-reaction-editor');
            dismissEditor = dismiss;
            const title = remove ? '移出表情库' : '添加表情';
            overlay.setAttribute('aria-label', title);
            const form = element('form', 'ovo-reaction-form');
            const hint = element('div', 'ovo-reaction-hint', remove
                ? '移出 ' + remove + ' 吗？已发出的表态会保留。'
                : '可批量添加，长按自定义表情可移除。');
            const input = element('input', 'ovo-reaction-input');
            input.type = 'text';
            input.placeholder = '输入或粘贴表情';
            input.setAttribute('aria-label', input.placeholder);
            input.autocomplete = 'off';
            const error = element('div', 'ovo-reaction-error');
            error.setAttribute('role', 'alert');
            input.addEventListener('input', () => { error.textContent = ''; });
            const controls = element('div', 'ovo-reaction-controls');
            const cancel = element('button', '', '取消');
            const submit = element('button', remove ? 'danger' : '', remove ? '移出' : '添加');
            submit.type = 'submit';
            controls.append(cancel, submit);
            form.append(element('strong', '', title), hint);
            if (!remove) form.append(input);
            form.append(error, controls);
            overlay.append(form);
            dialog.append(overlay);

            const viewport = window.visualViewport;
            function fitEditor() {
                if (!viewport) return;
                overlay.style.height = viewport.height + 'px';
                overlay.style.top = viewport.offsetTop + 'px';
            }
            function dismiss(changed = false) {
                viewport?.removeEventListener('resize', fitEditor);
                viewport?.removeEventListener('scroll', fitEditor);
                const index = Array.from(extra.children).indexOf(triggerButton);
                const scroll = library.scrollTop;
                overlay.close();
                overlay.remove();
                dismissEditor = null;
                if (changed) {
                    renderLibrary();
                    position();
                    library.scrollTop = remove ? scroll : library.scrollHeight;
                }
                const target = triggerButton.isConnected ? triggerButton : extra.children[index] || add;
                target.focus({ preventScroll: true });
            }
            cancel.addEventListener('click', () => dismiss());
            overlay.addEventListener('cancel', event => {
                event.preventDefault();
                event.stopPropagation();
                dismiss();
            });
            let outside = false;
            overlay.addEventListener('pointerdown', event => { outside = event.target === overlay; });
            overlay.addEventListener('click', event => {
                event.stopPropagation();
                if (outside && event.target === overlay) dismiss();
            });
            form.addEventListener('submit', event => {
                event.preventDefault();
                const additions = input.value.match(sequence) || [];
                if (!remove && (!additions.length || input.value.replace(sequence, '').trim() || !additions.every(validEmoji))) {
                    error.textContent = '请只输入表情，多个表情之间可以留空格。';
                    input.focus();
                    return;
                }
                try {
                    if (!changeLibrary(additions, remove) && !remove) {
                        error.textContent = '这些表情已经在表情库里了。';
                        return;
                    }
                } catch {
                    error.textContent = '本机保存失败，请检查浏览器存储空间后重试。';
                    return;
                }
                dismiss(true);
            });
            viewport?.addEventListener('resize', fitEditor);
            viewport?.addEventListener('scroll', fitEditor);
            fitEditor();
            overlay.showModal();
            (remove ? cancel : input).focus({ preventScroll: true });
        }
        // 经典版按原始菜单顺序排布，共用表情栏、定位、关闭和焦点恢复逻辑。
        const classic = getMessageMenuStyle() === 'classic';
        if (classic) {
            actions.classList.add('is-classic');
            actions.classList.toggle('few-items', items.length <= 5);
        }
        const menu = classic ? [items.map(item => ({ item }))] : groupedActions(items);
        for (const entries of menu) {
            if (!entries.length) continue;
            const group = classic ? document.createDocumentFragment() : element('div', 'ovo-reaction-action-group');
            for (const { item, pathData } of entries) {
                const label = !classic && item.label === '重新生图' ? '重新生成图片' : item.label;
                const button = element('button', classic ? 'context-menu-item' : 'ovo-reaction-action', label);
                if (pathData) button.append(icon(pathData));
                if (item.danger || item.label === '删除') button.classList.add('danger');
                button.addEventListener('click', () => {
                    // 写入剪贴板必须在点击时发起，不能等浏览器返回上一条历史记录。
                    if (!item.requiresUserActivation) afterClose = item.action;
                    dialog.close();
                    if (item.requiresUserActivation) item.action();
                });
                group.append(button);
            }
            actions.append(group);
        }
        dialog.append(shade, toolbar, actions, library);

        function position() {
            if (!bubble.isConnected) {
                dialog.close();
                return;
            }
            const rect = bubble.getBoundingClientRect();
            const badges = bubble.querySelector(':scope > .ovo-message-reactions');
            const badge = badges?.getBoundingClientRect() || rect;
            const count = badges?.querySelector('.ovo-message-reaction-count')?.getBoundingClientRect() || badge;
            const width = dialog.clientWidth;
            const height = dialog.clientHeight;
            const gap = 10;
            const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
            const top = clamp(Math.min(rect.top, badge.top, count.top) - 2, 0, height);
            const bottom = clamp(rect.bottom + 2, top, height);
            const left = clamp(Math.min(rect.left, badge.left) - 2, 0, width);
            const right = clamp(Math.max(rect.right, badge.right, count.right) + 2, left, width);
            const radius = Math.min(12, (right - left) / 2, (bottom - top) / 2);
            const outside = `M0 0 H${width} V${height} H0 Z`;
            const cutout = `M${left + radius} ${top} H${right - radius} Q${right} ${top} ${right} ${top + radius}
                V${bottom - radius} Q${right} ${bottom} ${right - radius} ${bottom}
                H${left + radius} Q${left} ${bottom} ${left} ${bottom - radius}
                V${top + radius} Q${left} ${top} ${left + radius} ${top} Z`;
            shade.style.setProperty('--reaction-spotlight', `path(evenodd, "${outside} ${cutout.replace(/\s+/g, ' ')}")`);
            const sent = wrapper.classList.contains('sent');
            const align = panel => clamp(sent ? rect.right - panel.offsetWidth : rect.left, gap, width - panel.offsetWidth - gap);
            const toolbarHeight = toolbar.offsetHeight;
            const toolbarAbove = top >= toolbarHeight + 2 * gap;
            const barTop = clamp(toolbarAbove ? top - toolbarHeight - gap : bottom + gap, gap, height - toolbarHeight - gap);
            toolbar.style.left = `${align(toolbar)}px`;
            toolbar.style.top = `${barTop}px`;
            const panel = library.hidden ? actions : library;
            let below = Math.max(bottom, barTop + toolbarHeight) + gap;
            let above = Math.min(top, barTop) - gap;
            if (Math.max(height - gap - below, above - gap) < 96) {
                below = barTop + toolbarHeight + gap;
                above = barTop - gap;
            }
            const belowSpace = height - gap - below;
            const aboveSpace = above - gap;
            const showBelow = belowSpace >= panel.scrollHeight + 2 || belowSpace >= aboveSpace;
            panel.style.maxHeight = `${Math.max(0, showBelow ? belowSpace : aboveSpace)}px`;
            panel.style.top = `${clamp(showBelow ? below : above - panel.offsetHeight, gap, height - panel.offsetHeight - gap)}px`;
            panel.style.left = `${align(panel)}px`;
        }

        function setExpanded(expanded) {
            if (expanded) renderLibrary();
            library.hidden = !expanded;
            actions.hidden = expanded;
            more.setAttribute('aria-expanded', String(expanded));
            position();
            (expanded ? extra.firstElementChild : more).focus({ preventScroll: true });
        }

        more.addEventListener('click', () => setExpanded(library.hidden));
        less.addEventListener('click', () => setExpanded(false));
        let pressedBackdrop = false;
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) {
                if (library.hidden) dialog.close();
                else setExpanded(false);
            }
            pressedBackdrop = false;
        });
        dialog.addEventListener('cancel', event => {
            if (!library.hidden) {
                event.preventDefault();
                setExpanded(false);
            }
        });

        const historyKey = `reaction-${Date.now()}`;
        let addedHistory = false;
        const onBack = event => {
            if (!dialog.open || event.state?.ovoReactionMenu === historyKey) return;
            if (library.hidden) {
                dialog.close();
            } else {
                if (dismissEditor) dismissEditor();
                else setExpanded(false);
                history.pushState({ ...history.state, ovoReactionMenu: historyKey }, '');
            }
        };
        dialog.addEventListener('close', () => {
            dismissEditor?.();
            window.removeEventListener('resize', position);
            window.removeEventListener('popstate', onBack);
            messageArea?.removeEventListener('scroll', position);
            dialog.remove();
            activeMenu = null;
            const finish = () => {
                returningFromMenu = false;
                if (focusTrigger.isConnected) focusTrigger.focus({ preventScroll: true });
                afterClose?.();
            };
            if (addedHistory && history.state?.ovoReactionMenu === historyKey) {
                returningFromMenu = true;
                window.addEventListener('popstate', finish, { once: true });
                history.back();
            } else {
                finish();
            }
        }, { once: true });

        activeMenu = dialog;
        document.body.append(dialog);
        dialog.showModal();
        position();
        toolbar.firstElementChild.focus({ preventScroll: true });
        window.addEventListener('resize', position);
        messageArea?.addEventListener('scroll', position, { passive: true });
        try {
            history.pushState({ ...history.state, ovoReactionMenu: historyKey }, '');
            addedHistory = true;
            window.addEventListener('popstate', onBack);
        } catch (error) {
            if (error.name !== 'SecurityError') throw error;
        }
        return true;
    }

    return { decorate, openMenu, prepareRound, snapshotRound, restoreRound, prompt, readReply, stageReply };
})();
