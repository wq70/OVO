// --- 核心聊天逻辑 (js/chat.js) ---
// 此文件保留核心入口和胶水代码，具体功能已拆分至 js/modules/chat_*.js

async function saveCurrentChat() {
    if (currentChatType === 'group') {
        await saveGroup(currentChatId);
    } else {
        await saveCharacter(currentChatId);
    }
}

// 同一次触摸只能触发长按或引用。确认横滑后才查消息和测量气泡，普通滚动不做这些工作。
function setupMessageLongPress(messageArea) {
    const quoteDistance = 56;
    const edgeGuard = 24;
    let timer;
    let press = null;
    let suppressClick = null;
    let finishReturn;
    const isEditable = target => target.isContentEditable || target.closest('input, textarea, select, .ovo-image-action, .ovo-image-choose');
    const wrapperOf = target => target.closest('.message-wrapper, .node-divider-wrapper');
    const stopTimer = () => clearTimeout(timer);
    const sameMessage = () => press.chatId === currentChatId && press.chatType === currentChatType
        && messageArea.contains(press.wrapper) && press.wrapper.dataset.id === press.messageId;

    const beginSwipe = () => {
        const { target, wrapper, x, y, messageId } = press;
        if (!messageId || !isSwipeQuoteEnabled() || isInMultiSelectMode || isDebugMode || !sameMessage()
            || x < edgeGuard || x > window.innerWidth - edgeGuard || wrapper.matches('.system-notification, .node-divider-wrapper')) return;
        if (target.closest('button, a, label, summary, audio, video, iframe, [role="button"], [role="slider"], ' +
            '.ovo-interactive, .ovo-message-reactions, .message-info, .message-time, .group-nickname')) return;
        const bubble = target.closest('.message-bubble-row > :not(.group-msg-content), .group-msg-content > *');
        const row = bubble?.closest('.message-bubble-row');
        if (!row || !wrapper.contains(row)) return;
        // 可横向滚动的代码块、表格等保留原手势。
        for (let el = target; el !== row; el = el.parentElement) {
            if (el.scrollWidth > el.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return;
        }
        const info = getMessageActionInfo(messageId);
        if (!info?.canQuote || info.message.role === 'system') return;
        finishReturn?.();
        const bounds = row.getBoundingClientRect();
        const rect = bubble.getBoundingClientRect();
        const sent = wrapper.classList.contains('sent');
        // 箭头贴着滑动后空出来的那一侧，长消息也能在手指附近看到。
        row.style.setProperty('--quote-y', Math.max(14, Math.min(bounds.height - 14, y - bounds.top)) + 'px');
        row.classList.add('is-quote-swiping');
        return { row, left: sent ? rect.left - bounds.left : 0, right: sent ? bounds.width : rect.right - bounds.left };
    };
    const updateSwipe = dx => {
        const swipe = press.swipe;
        const distance = Math.abs(dx);
        const progress = Math.min(1, distance / quoteDistance);
        // 到达触发距离后减慢跟手速度，防止气泡滑出屏幕太远。
        const extra = Math.max(0, distance - quoteDistance);
        const offset = Math.sign(dx) * (progress * quoteDistance + Math.min(16, extra * 0.2));
        swipe.dx = dx;
        swipe.row.style.setProperty('--quote-shift', offset + 'px');
        swipe.row.style.setProperty('--quote-x', (dx > 0 ? swipe.left - 23 : swipe.right + 23) + 'px');
        swipe.row.style.setProperty('--quote-progress', progress);
        swipe.row.classList.toggle('is-quote-ready', progress === 1);
    };
    const cancelPress = () => {
        stopTimer();
        if (!press) return;
        press.cancelled = true;
        if (!press.swipe) return;
        const { row } = press.swipe;
        press.swipe = null;
        row.classList.add('is-quote-returning');
        row.style.setProperty('--quote-shift', '0px');
        row.style.setProperty('--quote-progress', '0');
        const cleanup = () => {
            clearTimeout(timeout);
            row.classList.remove('is-quote-swiping', 'is-quote-returning', 'is-quote-ready');
            for (const name of ['--quote-x', '--quote-y', '--quote-shift', '--quote-progress']) row.style.removeProperty(name);
            finishReturn = null;
        };
        const timeout = setTimeout(cleanup, 190);
        finishReturn = cleanup;
    };
    const openTouchMenu = () => {
        stopTimer();
        if (!press || press.cancelled || press.swipe || press.opened || isInMultiSelectMode || !messageArea.contains(press.wrapper)) return;
        press.opened = true;
        // A native selection must not veto a message action on touch screens.
        const selection = window.getSelection();
        if (selection && (messageArea.contains(selection.anchorNode) || messageArea.contains(selection.focusNode))) selection.removeAllRanges();
        suppressClick = { wrapper: press.wrapper, until: Date.now() + 1000 };
        handleMessageLongPress(press.wrapper, press.x, press.y);
    };

    messageArea.addEventListener('touchstart', e => {
        cancelPress();
        press = { cancelled: true, time: Date.now() };
        suppressClick = null;
        if (e.touches.length !== 1 || isInMultiSelectMode || isEditable(e.target)) return;
        const wrapper = wrapperOf(e.target);
        if (!wrapper) return;
        const touch = e.touches[0];
        press = {
            wrapper, target: e.target, messageId: wrapper.dataset.id, chatId: currentChatId, chatType: currentChatType,
            id: touch.identifier, x: touch.clientX, y: touch.clientY, time: Date.now()
        };
        timer = setTimeout(openTouchMenu, 400);
    }, { passive: true });
    messageArea.addEventListener('touchmove', e => {
        if (!press || press.opened || press.cancelled) return;
        const touch = e.touches[0];
        if (e.touches.length !== 1 || touch.identifier !== press.id) return cancelPress();
        const dx = touch.clientX - press.x, dy = touch.clientY - press.y;
        if (!press.swipe) {
            if (Math.hypot(dx, dy) <= 10) return;
            stopTimer();
            // 首次明显移动就确定方向，竖滑或斜滑之后不能再转成引用。
            if (Math.abs(dx) < Math.abs(dy) * 1.5) return cancelPress();
            press.swipe = beginSwipe();
            if (!press.swipe) return cancelPress();
        }
        if (Math.abs(dy) > Math.max(16, Math.abs(dx) * 0.75)) return cancelPress();
        // 部分窄屏的消息区本身也能横滚，只在确认是滑动引用后拦截。
        if (e.cancelable) e.preventDefault();
        updateSwipe(dx);
    }, { passive: false });
    messageArea.addEventListener('touchend', e => {
        const swipe = press?.swipe;
        const touch = e.changedTouches?.[0];
        let quote = false;
        if (swipe && !e.touches.length && !isInMultiSelectMode && !isDebugMode && sameMessage()
            && press.wrapper.contains(swipe.row) && isSwipeQuoteEnabled()) {
            const dx = touch ? touch.clientX - press.x : swipe.dx;
            quote = Math.abs(dx) >= quoteDistance && (!touch || (touch.identifier === press.id
                && Math.abs(touch.clientY - press.y) * 1.5 <= Math.abs(dx)));
        }
        cancelPress();
        if (press?.opened || swipe) {
            suppressClick = { wrapper: press.wrapper, until: Date.now() + 1000 };
            if (e.cancelable) e.preventDefault();
        }
        if (quote) startQuoteReply(press.messageId);
    }, { passive: false });
    messageArea.addEventListener('touchcancel', cancelPress, { passive: true });
    messageArea.addEventListener('scroll', cancelPress, { passive: true });

    messageArea.addEventListener('contextmenu', e => {
        const wrapper = wrapperOf(e.target);
        if (!wrapper || isEditable(e.target)) return;
        const fromTouch = e.pointerType === 'touch' || e.sourceCapabilities?.firesTouchEvents ||
            (!e.pointerType && press && Date.now() - press.time < 1500);
        if (fromTouch) {
            // Android browsers can emit this before OR after our 400 ms timer.
            e.preventDefault();
            if (!press) press = { wrapper, x: e.clientX, y: e.clientY };
            if (press.wrapper === wrapper) openTouchMenu();
            return;
        }
        stopTimer();
        if (isInMultiSelectMode || window.getSelection()?.isCollapsed === false) return;
        e.preventDefault();
        handleMessageLongPress(wrapper, e.clientX, e.clientY);
    });
    messageArea.addEventListener('click', e => {
        if (!suppressClick || Date.now() > suppressClick.until || !suppressClick.wrapper.contains(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressClick = null;
    }, true);
}

function setupStatusPanel() {
    const element = id => document.getElementById(id);
    const openBtn = element('char-status-btn');
    const overlay = element('char-status-overlay');
    if (!openBtn || !overlay) return;

    const content = element('char-status-content');
    const manage = element('status-manage-btn');
    const filter = element('status-favorites-filter');
    const favorite = element('status-favorite-btn');
    const edit = element('status-edit-btn');
    const previous = element('status-prev-btn');
    const next = element('status-next-btn');
    const indicator = element('status-indicator');
    const dialog = element('status-edit-dialog');
    const form = element('status-edit-form');
    const editor = element('status-edit-content');
    const editorFields = form.querySelector('.status-edit-fields');
    const hint = element('status-edit-hint');
    const error = element('status-edit-error');
    const cancelEdit = element('status-edit-cancel');
    const saveEdit = element('status-edit-save');
    const selectAll = element('status-select-all-btn');
    const deleteSelected = element('status-delete-selected-btn');
    const cancelSelect = element('status-cancel-multi-btn');
    let char, panel, fallback, editing;
    let visibleEntries = [], index = 0, swiper;
    let favoritesOnly = false, saving = false;

    const entries = () => panel.history?.length ? panel.history : fallback ? [fallback] : [];
    const active = () => visibleEntries[index];
    const isCurrentChat = () => currentChatType === 'private' && char && currentChatId === char.id && char.statusPanel === panel;

    function updateToolbar() {
        const entry = active();
        const selected = !!entry?.favorite;
        filter.setAttribute('aria-pressed', String(favoritesOnly));
        favorite.setAttribute('aria-pressed', String(selected));
        favorite.querySelector('span').textContent = selected ? '已收藏' : '收藏';
        const position = entry ? `${index + 1} / ${visibleEntries.length}` : '0 条';
        if (indicator.textContent !== position) indicator.textContent = position;
        previous.disabled = index <= 0;
        next.disabled = index >= visibleEntries.length - 1;
        favorite.disabled = edit.disabled = saving || !entry;
        manage.hidden = !entry;
        filter.disabled = manage.disabled = selectAll.disabled = cancelSelect.disabled = saving;
        cancelEdit.disabled = saveEdit.disabled = editor.disabled = saving;
        editorFields.inert = content.inert = saving;
        if (saving) deleteSelected.disabled = true;
        else updateStatusSelectCount();
    }

    function render(preferredEntry = active()) {
        visibleEntries = entries().filter(entry => !favoritesOnly || entry.favorite).reverse();
        const preferredIndex = visibleEntries.indexOf(preferredEntry);
        index = preferredIndex < 0 ? Math.max(0, visibleEntries.length - 1) : preferredIndex;
        content.replaceChildren();
        updateToolbar();
        if (!visibleEntries.length) {
            const empty = document.createElement('div');
            empty.className = 'status-empty';
            empty.textContent = favoritesOnly ? '还没有收藏的状态栏' : '暂无状态栏记录';
            content.append(empty);
            return;
        }

        const list = swiper = document.createElement('div');
        list.className = 'status-swiper';
        const slides = document.createDocumentFragment();
        for (const entry of visibleEntries) {
            const slide = document.createElement('div');
            slide.className = 'status-slide';
            slide.statusEntry = entry;
            const inner = document.createElement('div');
            inner.className = 'status-slide-inner';
            slide.append(inner);
            slides.append(slide);
        }
        list.append(slides);
        content.append(list);

        const loaded = new Set();
        function loadNearby() {
            for (let i = Math.max(0, index - 2); i <= Math.min(list.children.length - 1, index + 2); i++) {
                if (loaded.has(i)) continue;
                const slide = list.children[i];
                const inner = slide.firstElementChild;
                const html = slide.statusEntry.html || '';
                if (/<!doctype html|<html\b|<style\b/i.test(html)) {
                    const iframe = document.createElement('iframe');
                    iframe.title = '状态栏内容';
                    iframe.className = 'status-slide-frame';
                    iframe.srcdoc = processTemplate(html, char);
                    inner.append(iframe);
                } else {
                    inner.innerHTML = processTemplate(html, char);
                    inner.classList.toggle('status-slide-plain', !inner.firstElementChild);
                }
                loaded.add(i);
            }
            if (list.children.length <= 100) return;
            for (const i of loaded) {
                if (Math.abs(i - index) <= 2) continue;
                list.children[i].firstElementChild.replaceChildren();
                loaded.delete(i);
            }
        }

        list.scrollTo({ left: index * list.clientWidth, behavior: 'instant' });
        loadNearby();
        list.addEventListener('scroll', () => {
            if (!list.clientWidth || swiper !== list || !list.isConnected) return;
            index = Math.max(0, Math.min(list.children.length - 1, Math.round(list.scrollLeft / list.clientWidth)));
            loadNearby();
            updateToolbar();
        }, { passive: true });
    }

    async function persist(change) {
        if (saving || !isCurrentChat()) return false;
        const undo = change();
        saving = true;
        updateToolbar();
        try {
            if (await saveCharacter(char.id) === false) throw new Error('Status save failed');
            return true;
        } catch (e) {
            undo();
            return false;
        } finally {
            saving = false;
            updateToolbar();
        }
    }

    function updateEntry(entry, key, value) {
        const oldValue = entry[key];
        // Keep the original raw text for matching this entry to its source message.
        const wasCurrent = key === 'html' && entries().find(item =>
            item.html === panel.currentStatusHtml && (item.raw || '') === (panel.currentStatusRaw || '')
        ) === entry;
        const promote = entry === fallback && !panel.history?.length;
        if (promote) panel.history = [entry];
        entry[key] = value;
        if (wasCurrent) panel.currentStatusHtml = value;
        return () => {
            if (oldValue === undefined) delete entry[key];
            else entry[key] = oldValue;
            if (wasCurrent && panel.currentStatusHtml === value && (panel.currentStatusRaw || '') === (entry.raw || '')) {
                panel.currentStatusHtml = oldValue;
            }
            if (promote) panel.history = panel.history?.filter(item => item !== entry);
        };
    }

    function closePanel() {
        if (saving) return;
        if (overlay.classList.contains('multi-select-mode')) exitStatusMultiSelect();
        else overlay.classList.remove('visible');
    }

    openBtn.addEventListener('click', () => {
        if (saving || currentChatType !== 'private') return;
        char = db.characters.find(c => c.id === currentChatId);
        panel = char?.statusPanel;
        if (!panel) return;
        fallback = !panel.history?.length && panel.currentStatusHtml
            ? { html: panel.currentStatusHtml, raw: panel.currentStatusRaw || '', timestamp: Date.now() }
            : null;
        favoritesOnly = false;
        exitStatusMultiSelect();
        overlay.classList.add('visible');
        render(null);
        window.applyStatusManageBtnPosition?.();
    });
    element('close-status-panel-btn').addEventListener('click', closePanel);
    overlay.addEventListener('click', e => { if (e.target === overlay) closePanel(); });

    previous.addEventListener('click', () => swiper.scrollTo({ left: (index - 1) * swiper.clientWidth, behavior: 'smooth' }));
    next.addEventListener('click', () => swiper.scrollTo({ left: (index + 1) * swiper.clientWidth, behavior: 'smooth' }));
    filter.addEventListener('click', () => {
        favoritesOnly = !favoritesOnly;
        render();
    });
    favorite.addEventListener('click', async () => {
        const entry = active();
        if (!entry || !entries().includes(entry)) return;
        const selected = !entry.favorite;
        if (await persist(() => updateEntry(entry, 'favorite', selected))) {
            if (favoritesOnly) render();
            showToast(selected ? '已收藏状态栏' : '已取消收藏');
        } else showToast('收藏保存失败，请重试');
    });

    edit.addEventListener('click', () => {
        const entry = active();
        if (!entry || !isCurrentChat() || !entries().includes(entry)) return;
        const html = entry.html || '';
        const template = document.createElement('template');
        const textNodes = [];
        if (!/<(?:!doctype|html|head|body)\b/i.test(html)) {
            template.innerHTML = html;
            const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.data.trim() && !node.parentElement?.closest('style, script, textarea, title, noscript, svg')) {
                    textNodes.push(node);
                }
            }
        }

        const multiple = textNodes.length > 1;
        editorFields.replaceChildren();
        editorFields.hidden = !multiple;
        editor.parentElement.hidden = multiple;
        editor.value = textNodes[0]?.data || html;
        const fields = textNodes.map((node, i) => {
            if (!multiple) return editor;
            const label = document.createElement('label');
            const input = document.createElement('textarea');
            label.textContent = `第 ${i + 1} 段文字`;
            input.value = node.data;
            input.rows = 2;
            label.append(input);
            editorFields.append(label);
            return input;
        });
        editing = { entry, html, template, textNodes, fields, originalText: textNodes.map(node => node.data) };
        hint.textContent = textNodes.length
            ? '直接改文字，卡片原有的排版和样式会保留。'
            : '修改这条状态栏的显示内容，可使用 HTML。';
        editor.setCustomValidity('');
        error.hidden = true;
        dialog.showModal();
    });
    cancelEdit.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', e => { if (saving) e.preventDefault(); });
    form.addEventListener('input', () => {
        (editing.fields[0] || editor).setCustomValidity('');
        error.hidden = true;
    });
    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (saving) return;
        const { entry, html: original, template, textNodes, fields, originalText } = editing;
        if (!isCurrentChat() || !entries().includes(entry) || (entry.html || '') !== original) {
            error.textContent = '这条状态栏已变动，请关闭后重新打开。';
            error.hidden = false;
            return;
        }
        const inputs = fields.length ? fields : [editor];
        if (!inputs.some(input => input.value.trim())) {
            inputs[0].setCustomValidity('请输入状态栏内容');
            inputs[0].reportValidity();
            return;
        }
        let html = editor.value;
        if (textNodes.length) {
            textNodes.forEach((node, i) => { node.data = fields[i].value; });
            html = originalText.some((text, i) => text !== fields[i].value) ? template.innerHTML : original;
        }
        if (html !== original && !await persist(() => updateEntry(entry, 'html', html))) {
            error.textContent = '保存失败，请重试。';
            error.hidden = false;
            return;
        }
        dialog.close();
        render(entry);
        showToast('状态栏已更新');
    });

    initStatusManageBtnDrag(manage, overlay);
    element('reset-status-manage-btn-pos')?.addEventListener('click', () => {
        localStorage.removeItem('statusManageBtnPosition');
        manage.style.left = '';
        manage.style.top = '';
        manage.style.right = '';
        showToast('删除按钮位置已重置');
    });

    selectAll.addEventListener('click', () => {
        const checkboxes = [...content.querySelectorAll('.status-slide-checkbox')];
        const checked = !checkboxes.every(cb => cb.classList.contains('checked'));
        checkboxes.forEach(cb => cb.classList.toggle('checked', checked));
        selectAll.textContent = checked ? '取消全选' : '全选';
        updateStatusSelectCount();
    });
    cancelSelect.addEventListener('click', exitStatusMultiSelect);
    deleteSelected.addEventListener('click', async () => {
        const selected = new Set([...content.querySelectorAll('.status-slide-checkbox.checked')]
            .map(cb => cb.closest('.status-slide').statusEntry));
        const previousHistory = entries();
        const remaining = previousHistory.filter(entry => !selected.has(entry));
        const count = previousHistory.length - remaining.length;
        if (!count) return;
        if (!await persist(() => {
            const oldHistory = panel.history;
            const oldFallback = fallback;
            const oldRaw = panel.currentStatusRaw;
            const oldHtml = panel.currentStatusHtml;
            const raw = remaining[0]?.raw || '';
            const html = remaining[0]?.html || '';
            panel.history = remaining;
            fallback = null;
            panel.currentStatusRaw = raw;
            panel.currentStatusHtml = html;
            return () => {
                if (panel.history === remaining && remaining.length === previousHistory.length - count) panel.history = oldHistory;
                else panel.history = [...panel.history.filter(entry => !previousHistory.includes(entry)), ...previousHistory];
                fallback = oldFallback;
                if (panel.currentStatusRaw === raw && panel.currentStatusHtml === html) {
                    panel.currentStatusRaw = oldRaw;
                    panel.currentStatusHtml = oldHtml;
                }
            };
        })) {
            showToast('删除保存失败，请重试');
            return;
        }
        exitStatusMultiSelect();
        closePanel();
        showToast(`已删除 ${count} 条状态栏`);
    });

    content.addEventListener('click', e => {
        if (saving || overlay.classList.contains('multi-select-mode')) return;
        const msg = e.target.closest('[data-send-msg]')?.dataset.sendMsg;
        const input = element('message-input');
        if (!msg || !input) return;
        input.value = msg;
        element('send-message-btn').click();
        closePanel();
    });
}


function setupChatNarration() {
    const entry = document.getElementById('chat-narration-btn');
    const dialog = document.getElementById('chat-narration-dialog');
    if (!entry || !dialog) return;

    const enabled = document.getElementById('chat-narration-enabled');
    const modes = dialog.querySelector('.chat-narration-modes');
    const thirdPerson = document.getElementById('chat-narration-third-person');
    const personRow = document.getElementById('chat-narration-person-row');
    const close = document.getElementById('chat-narration-close');
    const error = dialog.querySelector('.chat-narration-error');
    let chat;
    let saving = false;

    function refresh() {
        enabled.checked = isChatNarrationEnabled(chat);
        modes.hidden = !enabled.checked;
        modes.disabled = saving;
        for (const option of modes.elements) option.checked = option.value === getChatNarrationMode(chat);
        thirdPerson.checked = chat?.narrationSettings?.thirdPerson === true;
        personRow.hidden = !enabled.checked;
        enabled.disabled = saving;
        thirdPerson.disabled = saving;
        close.disabled = saving;
    }

    async function save(field, value) {
        if (saving || currentChatType !== 'private' || currentChatId !== chat?.id) return;
        error.hidden = true;
        if (getActiveOfflineChatNode(chat) || isChatReplyBusy(chat.id, 'private') || window.OvoServerBackground?.hasPending?.(chat.id)) {
            error.textContent = getActiveOfflineChatNode(chat) ? '请先结束当前线下剧情。' : '请等当前回复结束再切换。';
            error.hidden = false;
            refresh();
            return;
        }
        const previous = chat.narrationSettings;
        const focused = document.activeElement;
        chat.narrationSettings = { ...previous, mode: getChatNarrationMode(chat), [field]: value };
        saving = true;
        refresh();
        let saved = false;
        try {
            saved = await saveCharacter(chat.id);
        } catch (cause) {
            console.error('Failed to save chat narration settings:', cause);
        } finally {
            saving = false;
        }
        if (!saved) {
            if (previous) chat.narrationSettings = previous;
            else delete chat.narrationSettings;
            error.textContent = '旁白设置保存失败，请重试。';
            error.hidden = false;
        }
        refresh();
        if (dialog.open && document.activeElement === document.body && dialog.contains(focused)) focused.focus();
    }

    entry.addEventListener('click', () => {
        if (currentChatType !== 'private' || dialog.open) return;
        chat = db.characters.find(character => character.id === currentChatId);
        if (!chat) return;
        if (getActiveOfflineChatNode(chat)) {
            showToast('请先结束当前线下剧情，再打开旁白。');
            return;
        }
        error.hidden = true;
        refresh();
        dialog.showModal();
    });
    enabled.addEventListener('change', () => void save('enabled', enabled.checked));
    modes.addEventListener('change', event => void save('mode', event.target.value));
    thirdPerson.addEventListener('change', () => void save('thirdPerson', thirdPerson.checked));
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    dialog.addEventListener('click', event => { if (!saving && event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
        if (entry.getClientRects().length) entry.focus({ preventScroll: true });
    });
}

function setupChatRoom() {
    const studioButton = document.getElementById('chat-create-image');
    studioButton?.addEventListener('click', () => window.openChatImageStudio({ trigger: studioButton }));
    window.OvoChatFiles?.setup();
    window.OvoChatViews?.setup();
    setupChatNarration();
    const memoryJournalBtn = document.getElementById('memory-journal-btn');
    const memoryTableBtn = document.getElementById('memory-table-btn');
    const vectorMemoryBtn = document.getElementById('vector-memory-btn');
    const deleteHistoryBtn = document.getElementById('delete-history-btn');
    const captureBtn = document.getElementById('capture-btn');
    const toggleExpansionBtn = document.getElementById('toggle-expansion-btn');
    setupStatusPanel();

    if (toggleExpansionBtn) {
        toggleExpansionBtn.addEventListener('click', () => {
            if (chatExpansionPanel.classList.contains('visible') && panelFunctionArea.style.display !== 'none') {
                showPanel('none');
            } else {
                showPanel('function');
            }
        });
    }

    if (memoryJournalBtn) {
        memoryJournalBtn.addEventListener('click', () => {
            renderJournalList();
            const backBtn = document.querySelector('#memory-journal-screen .back-btn');
            if (backBtn) backBtn.setAttribute('data-target', 'chat-room-screen');
            switchScreen('memory-journal-screen');
            const chat = currentChatType === 'private'
                ? db.characters.find(c => c.id === currentChatId)
                : db.groups.find(g => g.id === currentChatId);
            if (chat?.journalNewestFirst === true) {
                const content = document.querySelector('#memory-journal-screen .content');
                if (content) content.scrollTop = 0;
            }
            showPanel('none'); 
        });
    }

    if (memoryTableBtn) {
        memoryTableBtn.addEventListener('click', () => {
            if (currentChatType !== 'private') {
                showToast('结构化记忆暂时只支持单角色私聊');
                showPanel('none');
                return;
            }
            if (typeof renderMemoryTableScreen === 'function') {
                const backBtn = document.querySelector('#memory-table-screen .back-btn');
                if (backBtn) backBtn.setAttribute('data-target', 'chat-room-screen');
                renderMemoryTableScreen();
                switchScreen('memory-table-screen');
            } else {
                showToast('结构化记忆模块未加载');
            }
            showPanel('none');
        });
    }

    if (vectorMemoryBtn) {
        vectorMemoryBtn.addEventListener('click', () => {
            if (currentChatType !== 'private') {
                showToast('向量记忆暂时只支持单角色私聊');
                showPanel('none');
                return;
            }
            if (typeof renderVectorMemoryScreen === 'function') {
                const backBtn = document.querySelector('#vector-memory-screen .back-btn');
                if (backBtn) backBtn.setAttribute('data-target', 'chat-room-screen');
                renderVectorMemoryScreen();
                switchScreen('vector-memory-screen');
            } else {
                showToast('向量记忆模块未加载');
            }
            showPanel('none');
        });
    }

    if (deleteHistoryBtn) {
        deleteHistoryBtn.addEventListener('click', () => {
            openDeleteChunkModal();
            showPanel('none'); 
        });
    }

    if (captureBtn) {
        captureBtn.addEventListener('click', () => {
            enterMultiSelectMode(null, 'capture');
            showPanel('none');
        });
    }

    const shopBtn = document.getElementById('shop-btn');
    if (shopBtn) {
        shopBtn.addEventListener('click', () => {
            if (typeof openShopScreen === 'function') {
                openShopScreen();
                showPanel('none');
            } else {
                showToast('商城模块未加载');
            }
        });
    }

    const videoCallBtn = document.getElementById('video-call-btn');
    if (videoCallBtn) {
        videoCallBtn.addEventListener('click', () => {
            if (window.VideoCallModule) {
                window.VideoCallModule.showCallTypeModal();
                showPanel('none');
            } else {
                showToast('视频通话模块未加载');
            }
        });
    }

    const charGalleryManageBtn = document.getElementById('char-gallery-manage-btn');
    if (charGalleryManageBtn) {
        charGalleryManageBtn.addEventListener('click', () => {
            if (typeof openGalleryManager === 'function') {
                openGalleryManager();
                showPanel('none');
            } else {
                showToast('相册功能未加载');
            }
        });
    }

    document.getElementById('send-message-btn').addEventListener('click', sendMessage);
    document.getElementById('send-message-btn').addEventListener('touchend', (e) => {
        e.preventDefault();
        sendMessage();
        setTimeout(() => {
            messageInput.focus();
        }, 50);
    });
    messageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !isGenerating) sendMessage();
    });
    messageInput.addEventListener('input', () => {
        const views = window.OvoChatViews;
        if (views && currentChatType === 'private') {
            const chat = db.characters.find(item => item.id === currentChatId);
            if (chat && views.view(chat) !== 'together') {
                views.saveDraft(chat);
                return;
            }
        }
        window.OvoServerBackground?.storeDraft(messageInput, currentChatId, currentChatType);
    });

    // 监听输入框聚焦事件：自动收起底部面板，避免与键盘冲突
    messageInput.addEventListener('focus', () => {
        if (chatExpansionPanel.classList.contains('visible')) {
            // 立即禁用动画，防止键盘弹出时面板被顶起
            chatExpansionPanel.classList.add('no-transition');
            showPanel('none');
            // 恢复动画属性
            setTimeout(() => {
                chatExpansionPanel.classList.remove('no-transition');
            }, 100);
        }
    });

    getReplyBtn.addEventListener('click', () => {
        const room = window.OvoTavernBridge?.currentRoom();
        const story = room && window.OvoTavernBridge.active(room.chat, room.type);
        const chat = currentChatType === 'private' && db.characters.find(item => item.id === currentChatId);
        if (chat && window.OvoChatViews?.canSend(chat) === false) return;
        void getAiReply(currentChatId, currentChatType, false, false, false, false, {
            serverBackground: !story, manual: true, tavernLinkId: story?.id,
        });
    });
    document.getElementById('ovo-tavern-chat-entry')?.addEventListener('click', event => {
        window.OvoTavernBridge?.openManager(window.OvoTavernBridge.currentRoom(), event.currentTarget);
    });
    regenerateBtn.addEventListener('click', handleRegenerate);

    const abortReplyBtn = document.getElementById('abort-reply-btn');
    if (abortReplyBtn) {
        abortReplyBtn.addEventListener('click', async () => {
            const chatId = currentChatId;
            const chatType = currentChatType;
            if (!chatId) return;
            const key = chatReplyKey(chatId, chatType);
            if (cancellingChatReplies.has(key)) return;
            cancellingChatReplies.add(key);
            const controller = getForegroundChatReply(chatId, chatType)?.controller;
            try {
                controller?.abort();
                syncChatReplyControls(chatId, chatType);
                const serverCancelled = chatType === 'private' && await window.OvoServerBackground?.cancel(chatId)
                    .catch(() => { showToast('服务器任务暂时无法取消'); return false; });
                const clearedPersistedTask = await window.ReplyResilience?.cancelForChat(chatId, chatType)
                    .catch(error => { console.warn('[ReplyResilience] could not cancel persisted reply:', error); return false; });
                if (!controller && (clearedPersistedTask || serverCancelled) && isCurrentReplyChat(chatId, chatType)) {
                    showToast('已暂停调用');
                }
            } finally {
                cancellingChatReplies.delete(key);
                syncChatReplyControls(chatId, chatType, controller);
            }
        });
    }
    
    messageArea.addEventListener('click', (e) => {
        if (e.target.closest('.debug-thought-details summary, .ovo-image-action')) return;
        if (isDebugMode) {
            const messageWrapper = e.target.closest('.message-wrapper');
            if (messageWrapper) {
                startDebugEdit(messageWrapper.dataset.id);
                return; 
            }
        }

        if (chatExpansionPanel.classList.contains('visible')) {
            showPanel('none');
            return;
        }

        if (e.target && e.target.id === 'load-more-btn') {
            loadMoreMessages();
        } else if (e.target && e.target.id === 'load-newer-btn') {
            loadNewerMessages();
        } else if (isInMultiSelectMode) {
            const messageWrapper = e.target.closest('.message-wrapper');
            if (messageWrapper) {
                toggleMessageSelection(messageWrapper.dataset.id);
            }
        } else {
            const voiceBubble = e.target.closest('.voice-bubble');
            if (voiceBubble) {
                const wrapper = voiceBubble.closest('.message-wrapper');
                const transcript = wrapper ? wrapper.querySelector('.voice-transcript') : null;
                const voiceTranslation = wrapper ? wrapper.querySelector('.voice-translation') : null;
                if (transcript) {
                    transcript.classList.toggle('active');
                    if (voiceTranslation) voiceTranslation.classList.toggle('active');
                    const voiceText = voiceBubble.dataset.voiceText;
                    if (!voiceText) return;

                    const playKey = wrapper ? wrapper.dataset.id : null;
                    const svc = typeof MinimaxTTSService !== 'undefined' ? MinimaxTTSService : null;
                    const state = svc ? svc.getPlayState() : {};
                    const isUserMsg = wrapper && wrapper.classList.contains('sent');
                    transcript.textContent = svc?.formatVoiceTranscript(voiceText, isUserMsg) ?? voiceText;

                    // 对应的角色/用户 API 开关 + 当前聊天语音开关必须同时打开
                    // 任一未开启则静默忽略，不弹提示
                    if (!svc || !(isUserMsg ? svc.userConfig.enabled : svc.config.enabled)) return;
                    if (currentChatId && typeof db !== 'undefined' && db.characters) {
                        const _chat = db.characters.find(c => c.id === currentChatId);
                        if (!_chat || !_chat.ttsConfig || !_chat.ttsConfig.chatTtsEnabled) return;
                    }

                    // 当前正在播的就是这条：切换暂停/恢复，避免重复读
                    if (svc && state.currentPlayKey === playKey && state.isPlaying) {
                        svc.togglePause();
                        return;
                    }

                    const opts = { ...(playKey ? { playKey } : {}), inspectChat: db.characters.find(c => c.id === currentChatId),
                        inspectAction: isUserMsg ? '聊天 › 播放本人语音' : '聊天 › 播放角色语音' };
                    if (isUserMsg) {
                        if (svc && MinimaxTTSService.isUserConfigured && MinimaxTTSService.isUserConfigured() && typeof VoiceSelector !== 'undefined' && currentChatId) {
                            const userVoiceConfig = VoiceSelector.getVoiceConfig(currentChatId, 'user');
                            if (userVoiceConfig && userVoiceConfig.voiceId) {
                                Object.assign(opts, { forUser: true, speed: userVoiceConfig.speed });
                                MinimaxTTSService.synthesizeAndPlay(
                                    voiceText,
                                    userVoiceConfig.voiceId,
                                    userVoiceConfig.language || 'auto',
                                    opts
                                ).catch(err => {
                                    console.error('[Chat] 用户 TTS 播放失败:', err);
                                    if (!err.message.includes('未配置')) showToast('TTS 播放失败');
                                });
                            }
                        }
                    } else {
                        if (svc && MinimaxTTSService.isConfigured() && typeof VoiceSelector !== 'undefined' && currentChatId) {
                            const voiceConfig = VoiceSelector.getVoiceConfig(currentChatId);
                            if (voiceConfig && voiceConfig.voiceId) {
                                Object.assign(opts, { speed: voiceConfig.speed });
                                MinimaxTTSService.synthesizeAndPlay(
                                    voiceText,
                                    voiceConfig.voiceId,
                                    voiceConfig.language || 'auto',
                                    opts
                                ).catch(err => {
                                    console.error('[Chat] TTS 播放失败:', err);
                                    if (!err.message.includes('TTS 未配置')) {
                                        showToast('TTS 播放失败');
                                    }
                                });
                            }
                        }
                    }
                }
            }
            
            const bilingualBubble = e.target.closest('.bilingual-bubble');
            if (bilingualBubble) {
                const translationText = bilingualBubble.closest('.message-wrapper').querySelector('.translation-text');
                if (translationText) {
                    translationText.classList.toggle('active');
                }
            }

            const pvCard = e.target.closest('.pv-card');
            if (pvCard) {
                const imageOverlay = pvCard.querySelector('.pv-card-image-overlay');
                const footer = pvCard.querySelector('.pv-card-footer');
                imageOverlay.classList.toggle('hidden');
                footer.classList.toggle('hidden');
            }
            const giftCard = e.target.closest('.gift-card');
            if (giftCard) {
                const description = giftCard.closest('.message-wrapper').querySelector('.gift-card-description');
                if (description) {
                    description.classList.toggle('active');
                }
            }
            const transferCard = e.target.closest('.transfer-card.received-transfer');
            if (transferCard) {
                const messageWrapper = transferCard.closest('.message-wrapper');
                const messageId = messageWrapper.dataset.id;
                
                if (currentChatType === 'private') {
                    const character = db.characters.find(c => c.id === currentChatId);
                    const message = character.history.find(m => m.id === messageId);
                    if (message && (!message.transferStatus || message.transferStatus === 'pending')) {
                        handleReceivedTransferClick(messageId);
                    }
                } else if (currentChatType === 'group') {
                    const group = db.groups.find(g => g.id === currentChatId);
                    const message = group.history.find(m => m.id === messageId);
                    if (message && (!message.transferStatus || message.transferStatus === 'pending')) {
                        // 检查是否是发给用户的转账（角色向用户转账）
                        const groupTransferRegex = /\[(.*?)\s*向\s*(.*?)\s*转账[：:]([\d.,]+)元[；;]备注[：:](.*?)\]/;
                        const transferMatch = message.content.match(groupTransferRegex);
                        if (transferMatch) {
                            const to = transferMatch[2];
                            const myName = group.me.nickname;
                            // 只有发给用户的转账（角色向用户转账）可以点击接收
                            if (to === myName && message.role === 'assistant') {
                                handleReceivedTransferClick(messageId);
                            }
                        }
                    }
                }
            }

            const familyCardAcceptBtn = e.target.closest('.family-card-accept');
            const familyCardReturnBtn = e.target.closest('.family-card-return');
            if (familyCardAcceptBtn || familyCardReturnBtn) {
                const btn = familyCardAcceptBtn || familyCardReturnBtn;
                const msgId = btn.getAttribute('data-msg-id');
                if (msgId && typeof sendFamilyCardResponse === 'function') {
                    sendFamilyCardResponse(msgId, familyCardAcceptBtn ? 'accept' : 'return');
                }
            }
        }
    });

    // TTS 状态变化时更新所有语音条的播放/暂停样式
    function updateVoiceBubblesPlayState() {
        const state = typeof MinimaxTTSService !== 'undefined' ? MinimaxTTSService.getPlayState() : {};
        const key = state.currentPlayKey;
        const isPlaying = state.isPlaying;
        const isPaused = state.isPaused;
        const area = document.getElementById('message-area');
        if (!area) return;
        area.querySelectorAll('.voice-bubble').forEach(function(bubble) {
            const w = bubble.closest('.message-wrapper');
            const id = w ? w.dataset.id : null;
            bubble.classList.remove('playing', 'paused');
            if (id && id === key) {
                if (isPlaying && !isPaused) bubble.classList.add('playing');
                else if (isPaused) bubble.classList.add('paused');
            }
        });
    }
    document.addEventListener('ttsStateChange', updateVoiceBubblesPlayState);

    setupMessageLongPress(messageArea);
    
    const messageEditForm = document.getElementById('message-edit-form');
    if(messageEditForm) {
        messageEditForm.addEventListener('submit', (e) => {
            e.preventDefault();
            saveMessageEdit();
        });
    }

    const cancelEditModalBtn = document.getElementById('cancel-edit-modal-btn');
    if(cancelEditModalBtn) {
        cancelEditModalBtn.addEventListener('click', cancelMessageEdit);
    }

    const insertMessageBelowBtn = document.getElementById('insert-message-below-btn');
    if(insertMessageBelowBtn) {
        insertMessageBelowBtn.addEventListener('click', insertMessageBelow);
    }

    const insertMessageForm = document.getElementById('insert-message-form');
    if(insertMessageForm) {
        insertMessageForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await confirmInsertMessage();
        });
    }

    const cancelInsertModalBtn = document.getElementById('cancel-insert-modal-btn');
    if(cancelInsertModalBtn) {
        cancelInsertModalBtn.addEventListener('click', () => {
            document.getElementById('insert-message-modal').classList.remove('visible');
        });
    }

    const hideTimestampBtn = document.getElementById('hide-timestamp-btn');
    if (hideTimestampBtn) {
        hideTimestampBtn.addEventListener('click', () => {
            if (!editingMessageId) return;
            
            const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
            const messageIndex = chat.history.findIndex(m => m.id === editingMessageId);
            
            let targetTime;
            if (messageIndex > 0) {
                const prevMsg = chat.history[messageIndex - 1];
                targetTime = prevMsg.timestamp + 60000; 
            } else {
                targetTime = Date.now(); 
            }
            
            const date = new Date(targetTime);
            const Y = date.getFullYear();
            const M = String(date.getMonth() + 1).padStart(2, '0');
            const D = String(date.getDate()).padStart(2, '0');
            const h = String(date.getHours()).padStart(2, '0');
            const m = String(date.getMinutes()).padStart(2, '0');
            
            const timestampInput = document.getElementById('message-edit-timestamp');
            if (timestampInput) {
                timestampInput.value = `${Y}-${M}-${D}T${h}:${m}`;
            }
        });
    }

    document.getElementById('cancel-multi-select-btn').addEventListener('click', exitMultiSelectMode);
    document.getElementById('delete-selected-btn').addEventListener('click', deleteSelectedMessages);
    const favoriteSelectedBtn = document.getElementById('favorite-selected-btn');
    if (favoriteSelectedBtn) favoriteSelectedBtn.addEventListener('click', () => { if (typeof addFavoritesFromSelection === 'function') addFavoritesFromSelection(); });
    const favoriteMergeBtn = document.getElementById('favorite-merge-btn');
    if (favoriteMergeBtn) favoriteMergeBtn.addEventListener('click', () => { if (typeof addFavoritesFromSelectionMerged === 'function') addFavoritesFromSelectionMerged(); });
    const forwardSelectedBtn = document.getElementById('forward-selected-btn');
    if (forwardSelectedBtn) forwardSelectedBtn.addEventListener('click', () => { if (typeof openForwardModal === 'function') openForwardModal(); });
    document.getElementById('generate-capture-btn').addEventListener('click', generateCapture);
    document.getElementById('close-capture-modal-btn').addEventListener('click', () => {
        document.getElementById('capture-result-modal').classList.remove('visible');
    });
    document.getElementById('cancel-reply-btn').addEventListener('click', cancelQuoteReply);

    if (typeof setupLocationSystem === 'function') setupLocationSystem();
}

function openChatRoom(chatId, type, { focusMessageId } = {}) {
    const chat = (type === 'private') ? db.characters.find(c => c.id === chatId) : db.groups.find(g => g.id === chatId);
    if (!chat) return;

    const previousChat = currentChatType === 'private' && db.characters.find(item => item.id === currentChatId);
    if (previousChat) window.OvoChatViews?.saveDraft(previousChat);
    currentChatId = chatId;
    currentChatType = type;
    const narrationEntry = document.getElementById('chat-narration-btn');
    if (document.querySelector('#panel-function-area .function-swiper-container')) setupFunctionPanelSwiper();
    if (narrationEntry) narrationEntry.hidden = type !== 'private';
    window.OvoNotificationRuntime?.markRead(chatId, type);

    // 迁移旧的私聊数据 (仅群聊)
    if (type === 'group' && chat.privateSessions && typeof migratePrivateSessionsToHistory === 'function') {
        migratePrivateSessionsToHistory(chat);
        if (typeof saveGroup === 'function') saveGroup(chatId); // 迁移后立即保存当前群
        else saveData();
    }

    if (chat.unreadCount && chat.unreadCount > 0) {
        chat.unreadCount = 0;
        saveCurrentChat();
        renderChatList(); 
    }
    exitMultiSelectMode();
    cancelMessageEdit();
    window.OvoServerBackground?.restoreDraft(messageInput, chatId, type);
    if (typeof chatRoomTitle !== 'undefined' && chatRoomTitle) {
        chatRoomTitle.textContent = (type === 'private') ? (chat.remarkName || chat.realName || chat.name) : chat.name;
    }
    if (window.PokeSystem) window.PokeSystem.updateTriggerUI(chat, type);
    window.PollSystem?.updateUI(chat, type);
    window.OvoChatFiles?.updateUI(chat, type);
    window.OvoTavernBridge?.updateChat(chat, type);
    window.OvoChatViews?.updateUI(type === 'private' ? chat : null);
    if (type === 'private') window.OvoChatViews?.restoreDraft(chat);
    const subtitle = document.getElementById('chat-room-subtitle');
    if (type === 'private') {
        subtitle.style.display = (chat.showStatus !== false) ? 'flex' : 'none';
        chatRoomStatusText.textContent = chat.status || '在线';
    } else {
        subtitle.style.display = 'none';
    }
    getReplyBtn.style.display = 'inline-flex';
    setWallpaperBackground(chatRoomScreen, chat.chatBg || db.globalChatWallpaper, chat.chatBg ? undefined : 'globalChatWallpaper');
    syncChatReplyControls(chatId, type);
    currentPage = 1;
    chatRoomScreen.className = chatRoomScreen.className.replace(/\bchat-active-[^ ]+\b/g, '');
    chatRoomScreen.classList.add(`chat-active-${chatId}`);
    
    const avatarRadius = chat.avatarRadius !== undefined ? chat.avatarRadius : 50;
    document.documentElement.style.setProperty('--chat-avatar-radius', `${avatarRadius}%`);

    if (chat.bubbleBlurEnabled === false) {
        chatRoomScreen.classList.add('disable-blur');
    } else {
        chatRoomScreen.classList.remove('disable-blur');
    }

    if (chat.showTimestamp) {
        chatRoomScreen.classList.add('show-timestamp');
    } else {
        chatRoomScreen.classList.remove('show-timestamp');
    }
    chatRoomScreen.classList.remove('timestamp-side');

    chatRoomScreen.classList.remove('timestamp-style-bubble', 'timestamp-style-avatar');
    chatRoomScreen.classList.add(`timestamp-style-${chat.timestampStyle || 'bubble'}`);

    const header = document.getElementById('chat-room-header-default');
    if (chat.titleLayout === 'center') {
        header.classList.add('title-centered');
    } else {
        header.classList.remove('title-centered');
    }

    const journalBtnLabel = document.querySelector('#memory-journal-btn .expansion-item-name');
    if (journalBtnLabel) {
        journalBtnLabel.textContent = (type === 'group') ? '总结' : '日记';
    }
    const memoryTableBtn = document.getElementById('memory-table-btn');
    if (memoryTableBtn) {
        memoryTableBtn.style.display = type === 'private' ? '' : 'none';
    }

    const starBtn = document.getElementById('char-status-btn');
    if (starBtn) {
        if (type === 'private' && chat.statusPanel && chat.statusPanel.enabled) {
            starBtn.style.display = 'flex';
        } else {
            starBtn.style.display = 'none';
        }
    }

    const peekBtn = document.getElementById('peek-btn');
    if (peekBtn) {
        if (type === 'private') {
            peekBtn.style.display = 'flex';
            peekBtn.classList.remove('has-unread');
            const badge = document.getElementById('gossip-badge');
            if (badge) badge.style.display = 'none';
        } else {
            // 群聊
            if (chat.allowGossip) {
                peekBtn.style.display = 'flex';
                // 检查未读
                const hasUnread = Object.values(gossipUnreadMap || {}).some(count => count > 0);
                const badge = document.getElementById('gossip-badge');
                if (hasUnread) {
                    peekBtn.classList.add('has-unread');
                    if (badge) badge.style.display = 'block';
                } else {
                    peekBtn.classList.remove('has-unread');
                    if (badge) badge.style.display = 'none';
                }
            } else {
                peekBtn.style.display = 'none';
            }
        }
    }

    updateCustomBubbleStyle(chatId, chat.customBubbleCss, chat.useCustomBubbleCss);
    renderMessages(false, true);
    switchScreen('chat-room-screen');
    if (window.ReplyResilience) window.ReplyResilience.scheduleSessionSave();

    // 角色拉黑用户时的输入区覆盖层：仅根据当前角色状态显示，不修改输入框，避免跨角色污染
    var charBlockedOverlay = document.getElementById('char-blocked-overlay');
    if (charBlockedOverlay) {
        charBlockedOverlay.style.display = (type === 'private' && chat.isBlockedByChar) ? 'flex' : 'none';
    }

    if (focusMessageId || window._searchScrollToMessageId) {
        const messageId = focusMessageId || window._searchScrollToMessageId;
        window._searchScrollToMessageId = null;
        const pageSize = (typeof MESSAGES_PER_PAGE !== 'undefined') ? MESSAGES_PER_PAGE : 50;
        setTimeout(() => {
            if (currentChatId !== chatId || currentChatType !== type) return;
            const curChat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
            if (!curChat || !curChat.history) return;
            let visibleHistory = currentChatType === 'private' ? window.OvoChatViews?.displayHistory(curChat) || curChat.history : curChat.history;
            if (currentChatType === 'private' && window.OvoChatViews?.view(curChat) !== 'together' && !visibleHistory.some(message => message.id === messageId)) {
                const target = window.OvoChatViews?.entries(curChat).find(entry => entry.message.id === messageId);
                if (target) window.OvoChatViews.selectTab(curChat, target.view);
                visibleHistory = window.OvoChatViews?.displayHistory(curChat) || curChat.history;
            }
            const msgIndex = visibleHistory.findIndex(m => m.id === messageId);
            if (msgIndex === -1) return;
            const targetPage = Math.ceil((visibleHistory.length - msgIndex) / pageSize);
            currentPage = targetPage;
            renderMessages(false, false);
            setTimeout(() => {
                if (currentChatId !== chatId || currentChatType !== type) return;
                const el = messageArea?.querySelector('.message-wrapper[data-id="' + CSS.escape(messageId) + '"]');
                if (!el) return;
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                if (focusMessageId) (el.querySelector('button') || el).focus({ preventScroll: true });
            }, 50);
        }, 100);
    }

    requestAnimationFrame(() => {
        void document.body.offsetHeight;
    });
}

async function sendMessage() {
    const text = messageInput.value.trim();
    if (!text || isGenerating) return;
    const targetChatId = currentChatId;
    const targetChatType = currentChatType;
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);

    if (!chat) return;
    const views = targetChatType === 'private' ? window.OvoChatViews : null;
    if (views?.canSend(chat) === false) return;
    const selected = views?.view(chat) || 'together';
    const viewScope = selected !== 'together' ? views.scope(chat, selected) : null;
    let shareLink;
    if (targetChatType === 'private' && chat.linkPreview && window.OvoLinks?.prepare) {
        shareLink = await window.OvoLinks.prepare(chat, text, messageInput);
        if (shareLink === false || currentChatId !== targetChatId || currentChatType !== targetChatType ||
            isGenerating || messageInput.value.trim() !== text || (views?.view(chat) || 'together') !== selected) return;
    }
    messageInput.value = '';
    if (viewScope) views.saveDraft(chat);
    else window.OvoServerBackground?.storeDraft(messageInput, targetChatId, targetChatType);
    if (!chat.history) chat.history = [];

    if (db.apiSettings?.timePerceptionEnabled && window.OvoChatTime.enabled(chat)) {
        const now = new Date();
        const lastMessageTime = chat.lastUserMessageTimestamp;
        if (lastMessageTime) {
            const timeGap = now.getTime() - lastMessageTime;
            const thirtyMinutes = 30 * 60 * 1000; 

            if (timeGap > thirtyMinutes) {
                const displayContent = `[system-display:距离上次聊天已经过去 ${formatTimeGap(timeGap)}]`;
                const visualMessage = {
                    id: `msg_visual_timesense_${Date.now()}`,
                    role: 'system',
                    content: displayContent,
                    parts: [],
                    timestamp: now.getTime() - 2 
                };

                if (currentChatType === 'group') {
                    visualMessage.senderId = 'user_me';
                }

                views?.tag(visualMessage, viewScope);
                chat.history.push(visualMessage);
                addMessageBubble(visualMessage, currentChatId, currentChatType);
            }
        }
        chat.lastUserMessageTimestamp = now.getTime();
    }

    let messageContent;
    const systemRegex = /\[system:.*?\]|\[system-display:.*?\]/;
    const inviteRegex = /\[.*?邀请.*?加入群聊\]/;
    const renameRegex = /\[(.*?)修改群名为“(.*?)”\]/;
    const shopOrderRegex = /\[.*?为你下单的商品：.*?\]/;
    const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;

    if (renameRegex.test(text)) {
        const match = text.match(renameRegex);
        chat.name = match[2];
        chatRoomTitle.textContent = chat.name;
        messageContent = `[${chat.me.nickname}修改群名为“${chat.name}”]`;
    } else if (systemRegex.test(text) || inviteRegex.test(text) || shopOrderRegex.test(text)) {
        messageContent = text;
    } else {
        let userText = text;
        messageContent = `[${myName}的消息：${userText}]`;
    }

    const message = {
        id: `msg_${Date.now()}`,
        role: 'user',
        content: messageContent,
        parts: [{type: 'text', text: messageContent}],
        timestamp: Date.now()
    };

    if (currentQuoteInfo) {
        message.quote = {
            messageId: currentQuoteInfo.id,
            senderId: currentQuoteInfo.senderId, 
            content: currentQuoteInfo.content
        };
    }

    if (currentChatType === 'group') {
        message.senderId = 'user_me';
    }
    if (currentChatType === 'private' && chat.isBlocked) {
        message.sentWhileBlocked = true;
    }
    views?.tag(message, viewScope);
    window.OvoTavernBridge?.tagUser(chat, targetChatType, message);
    chat.history.push(message);
    if (shareLink && messageContent !== text) window.OvoLinks?.attach(chat, message, shareLink);
    addMessageBubble(message, currentChatId, currentChatType);
    if (db.globalMessageSentSound && typeof playSound === 'function') {
        playSound(db.globalMessageSentSound);
    }
    triggerHapticFeedback('success');

    if (chat.history.length > 0 && chat.history.length % 300 === 0) {
        promptForBackupIfNeeded('history_milestone');
    }

    await saveCurrentChat();
    if (targetChatType === 'private' && window.OvoServerBackground?.ownsAutomatic(targetChatId)) {
        void window.OvoServerBackground.syncAutomatic().catch(error => window.OvoServerBackground.feedback('后台计时未同步', window.OvoServerBackground.explain(error), error));
    }
    renderChatList();

    if (isCurrentReplyChat(targetChatId, targetChatType) && currentQuoteInfo) {
        cancelQuoteReply();
    }
}

// 备份提示
function promptForBackupIfNeeded(triggerType) {
    if (triggerType === 'history_milestone') {
        showToast('uwu提醒您：记得备份噢');
    }
}

// --- 状态栏管理按钮可拖动（移动端/电脑端通用，位置持久化）---

function initStatusManageBtnDrag(btn, overlay) {
    const STORAGE_KEY = 'statusManageBtnPosition';
    const BTN_SIZE = 38;
    const DRAG_THRESHOLD = 5;

    function getOverlayRect() { return overlay.getBoundingClientRect(); }

    function applyPosition(pct) {
        btn.style.left = pct.leftPct + '%';
        btn.style.top = pct.topPct + '%';
        btn.style.right = '';
    }

    function clampToOverlay(leftPct, topPct) {
        const r = getOverlayRect();
        if (r.width <= 0 || r.height <= 0) return { leftPct, topPct };
        const leftPx = (leftPct / 100) * r.width;
        const topPx = (topPct / 100) * r.height;
        const clampedLeftPx = Math.max(0, Math.min(r.width - BTN_SIZE, leftPx));
        const clampedTopPx = Math.max(0, Math.min(r.height - BTN_SIZE, topPx));
        return {
            leftPct: (clampedLeftPx / r.width) * 100,
            topPct: (clampedTopPx / r.height) * 100
        };
    }

    function getCurrentPosition() {
        const r = getOverlayRect();
        if (r.width <= 0 || r.height <= 0) return null;
        const leftVal = btn.style.left;
        const topVal = btn.style.top;
        if (leftVal && topVal) {
            return { leftPct: parseFloat(leftVal), topPct: parseFloat(topVal) };
        }
        const br = btn.getBoundingClientRect();
        return {
            leftPct: ((br.left - r.left) / r.width) * 100,
            topPct: ((br.top - r.top) / r.height) * 100
        };
    }

    function loadSavedPosition() {
        const r = getOverlayRect();
        if (r.width <= 0 || r.height <= 0) return;
        try {
            const s = localStorage.getItem(STORAGE_KEY);
            if (s) {
                const p = JSON.parse(s);
                const clamped = clampToOverlay(p.leftPct, p.topPct);
                applyPosition(clamped);
                return;
            }
        } catch (_) {}
        // 无保存位置时不写 inline，保留 CSS 默认 right/top
    }

    window.applyStatusManageBtnPosition = loadSavedPosition;

    let startX = 0, startY = 0, startLeftPct = 0, startTopPct = 0, isDrag = false;

    function onMove(e) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!isDrag && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
            isDrag = true;
            btn.classList.add('status-manage-btn-dragging');
        }
        if (!isDrag) return;
        e.preventDefault();
        const r = getOverlayRect();
        if (r.width <= 0 || r.height <= 0) return;
        const curLeftPx = (startLeftPct / 100) * r.width + dx;
        const curTopPx = (startTopPct / 100) * r.height + dy;
        const leftPct = (curLeftPx / r.width) * 100;
        const topPct = (curTopPx / r.height) * 100;
        const clamped = clampToOverlay(leftPct, topPct);
        applyPosition(clamped);
    }

    function onUp(e) {
        btn.releasePointerCapture(e.pointerId);
        btn.removeEventListener('pointermove', onMove);
        btn.removeEventListener('pointerup', onUp);
        btn.removeEventListener('pointercancel', onUp);
        btn.removeEventListener('pointerleave', onUp);
        btn.classList.remove('status-manage-btn-dragging');
        if (isDrag) {
            try {
                const leftPct = parseFloat(btn.style.left);
                const topPct = parseFloat(btn.style.top);
                if (!isNaN(leftPct) && !isNaN(topPct)) {
                    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leftPct, topPct }));
                }
            } catch (_) {}
        } else if (e.type === 'pointerup') {
            enterStatusMultiSelect();
        }
    }

    btn.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        const cur = getCurrentPosition();
        if (!cur) return;
        startX = e.clientX;
        startY = e.clientY;
        startLeftPct = cur.leftPct;
        startTopPct = cur.topPct;
        isDrag = false;
        btn.setPointerCapture(e.pointerId);
        btn.addEventListener('pointermove', onMove);
        btn.addEventListener('pointerup', onUp);
        btn.addEventListener('pointercancel', onUp);
        btn.addEventListener('pointerleave', onUp);
    });
    btn.addEventListener('click', e => { if (e.detail === 0) enterStatusMultiSelect(); });
}

// --- 状态栏多选删除功能 ---

function enterStatusMultiSelect() {
    const overlay = document.getElementById('char-status-overlay');
    if (!overlay) return;
    overlay.classList.add('multi-select-mode');

    // 给每个 slide 添加 checkbox
    const slides = overlay.querySelectorAll('.status-slide');
    slides.forEach(slide => {
        if (slide.querySelector('.status-slide-checkbox')) return;
        const cb = document.createElement('div');
        cb.className = 'status-slide-checkbox';
        cb.addEventListener('click', (e) => {
            e.stopPropagation();
            cb.classList.toggle('checked');
            updateStatusSelectCount();
        });
        slide.appendChild(cb);
    });

    // 也允许点击 slide 本身来切换选中
    slides.forEach(slide => {
        slide._statusMultiSelectHandler = (e) => {
            if (e.target.closest('.status-slide-checkbox')) return;
            const cb = slide.querySelector('.status-slide-checkbox');
            if (cb) {
                cb.classList.toggle('checked');
                updateStatusSelectCount();
            }
        };
        slide.addEventListener('click', slide._statusMultiSelectHandler);
    });

    updateStatusSelectCount();
    if (typeof triggerHapticFeedback === 'function') triggerHapticFeedback('light');
}

function exitStatusMultiSelect() {
    const overlay = document.getElementById('char-status-overlay');
    if (!overlay) return;
    overlay.classList.remove('multi-select-mode');

    // 移除 checkbox 和事件
    const slides = overlay.querySelectorAll('.status-slide');
    slides.forEach(slide => {
        const cb = slide.querySelector('.status-slide-checkbox');
        if (cb) cb.remove();
        if (slide._statusMultiSelectHandler) {
            slide.removeEventListener('click', slide._statusMultiSelectHandler);
            delete slide._statusMultiSelectHandler;
        }
    });

    // 重置全选按钮文字
    const selectAllBtn = document.getElementById('status-select-all-btn');
    if (selectAllBtn) selectAllBtn.textContent = '全选';
}

function updateStatusSelectCount() {
    const overlay = document.getElementById('char-status-overlay');
    const checked = overlay ? overlay.querySelectorAll('.status-slide-checkbox.checked') : [];
    const countEl = document.getElementById('status-select-count');
    const deleteBtn = document.getElementById('status-delete-selected-btn');
    if (countEl) countEl.textContent = `已选 ${checked.length} 项`;
    if (deleteBtn) deleteBtn.disabled = checked.length === 0;
}
