(function () {
    'use strict';

    const positions = new Map();
    const drafts = new Map();
    const tabsByChat = new Map();

    function nodeMode(node) {
        return node?.customConfig?.baseMode || (node?.type === 'offline' ||
            (node?.type === 'spinoff' && node.spinoffMode === 'offline') ? 'offline' : 'online');
    }

    function activeNode(chat) {
        return chat?.nodes?.find(node => node.id === chat.activeNodeId);
    }

    function entries(chat) {
        const nodes = new Map((chat.nodes || []).map(node => [node.id, node]));
        let openNodeId;
        const result = [];
        for (const message of chat.history || []) {
            if (!message) continue;
            if (message.isNodeBoundary && message.nodeAction === 'start') openNodeId = message.nodeId;
            let nodeId = message.nodeId || message.nodeArchiveId;
            if (!nodeId && isNodeArchiveNotice(message)) {
                const name = message.content?.slice('[system-display:'.length, -' 节点已收纳]'.length);
                nodeId = (chat.nodes || []).findLast(node => node.status === 'archived' && node.name === name &&
                    (!node.closedAt || !message.timestamp || node.closedAt <= message.timestamp))?.id;
            } else if (!nodeId && !message.chatView) {
                nodeId = openNodeId;
            }
            result.push({ message, nodeId, view: message.chatView || nodeMode(nodes.get(nodeId)) });
            if (message.isNodeBoundary && message.nodeAction === 'end' && openNodeId === message.nodeId) openNodeId = undefined;
        }
        return result;
    }

    function view(chat) {
        return chat?.chatDisplayMode === 'separate' && !window.OvoTavernBridge?.active(chat, 'private')
            ? tabsByChat.get(chat.id) || (nodeMode(activeNode(chat)) === 'offline' ? 'offline' : 'online')
            : 'together';
    }

    function displayHistory(chat) {
        const history = filterArchivedNodeMessages(chat);
        const selected = view(chat);
        const visible = selected === 'together' ? history : inView(chat, new Set(history), selected);
        return chat.momentsSettings?.showActivityNarration ? visible : visible.filter(message => !message?.isMomentsActivity);
    }

    function inView(chat, history, selected) {
        return entries(chat).filter(entry => entry.view === selected && history.has(entry.message)).map(entry => entry.message);
    }

    function matchesNode(node, message) {
        if (!node || !message) return false;
        if (message.nodeId) return message.nodeId === node.id;
        return !message.chatView;
    }

    function scope(chat, selected) {
        if (!chat) return undefined;
        const node = activeNode(chat);
        const mode = selected === 'together' ? nodeMode(node) : selected;
        return { view: mode, nodeId: node && nodeMode(node) === mode ? node.id : null, separate: selected !== 'together' };
    }

    function replyHistory(chat, selected = view(chat)) {
        const node = activeNode(chat);
        const visible = new Set(filterArchivedNodeMessages(chat));
        const nodeId = node && nodeMode(node) === selected ? node.id : null;
        return entries(chat).filter(entry => visible.has(entry.message) && entry.view === selected &&
            (!nodeId || entry.nodeId === nodeId)).map(entry => entry.message);
    }

    function messageIsVisible(chat, message) {
        const selected = view(chat);
        return selected === 'together' || (message.chatView ? message.chatView === selected : displayHistory(chat).includes(message));
    }

    function tag(message, context) {
        if (!context || message.isNodeBoundary || message.nodeArchiveId || message.chatView) return;
        message.chatView = context.view;
        if (context.nodeId && !message.nodeId) message.nodeId = context.nodeId;
    }

    function versionFields(message) {
        return {
            ...(message.chatView && { chatView: message.chatView }),
            ...(message.nodeId && { nodeId: message.nodeId }),
            ...(message.isNodeSummaryMsg && { isNodeSummaryMsg: true }),
            ...(message.nodeSummary && { nodeSummary: message.nodeSummary })
        };
    }

    function requestChat(chat, context) {
        if (!context) return chat;
        const activeNodeId = context.nodeId;
        if (context.separate && context.view === 'online') {
            const history = chat.history || [];
            return { ...chat, activeNodeId, history: inView(chat, new Set(history), 'online') };
        }
        return activeNodeId === chat.activeNodeId ? chat : { ...chat, activeNodeId };
    }

    function canSend(chat) {
        if (view(chat) !== 'offline' || nodeMode(activeNode(chat)) === 'offline') return true;
        showToast('请先点开「＋」，开启线下剧情。');
        document.getElementById('toggle-expansion-btn')?.focus({ preventScroll: true });
        return false;
    }

    function saveDraft(chat) {
        const selected = view(chat);
        if (selected !== 'together') drafts.set(`${chat.id}:${selected}`, messageInput.value);
    }

    function updateUI(chat) {
        const selected = view(chat);
        if (selected !== 'together' && !tabsByChat.has(chat.id)) tabsByChat.set(chat.id, selected);
        chatRoomScreen.classList.toggle('chat-offline-view', selected === 'offline');
    }

    function restoreDraft(chat, fallback = '') {
        const selected = view(chat);
        if (selected !== 'together') messageInput.value = drafts.get(`${chat.id}:${selected}`) ?? fallback;
    }

    function redraw(chat, selected, latest = false) {
        updateUI(chat);
        const location = latest ? null : positions.get(`${chat.id}:${selected}`);
        currentPage = location?.page || 1;
        renderMessages(false, !location);
        if (location) messageArea.scrollTop = location.scrollTop;
    }

    function rememberPosition(chat, selected) {
        positions.set(`${chat.id}:${selected}`, { page: currentPage, scrollTop: messageArea.scrollTop });
    }

    function changeTab(chat, selected, latest = false) {
        const previous = view(chat);
        if (previous === 'together' || previous === selected) return false;
        const roomOpen = chatRoomScreen.classList.contains('active');
        if (roomOpen) rememberPosition(chat, previous);
        saveDraft(chat);
        tabsByChat.set(chat.id, selected);
        restoreDraft(chat);
        cancelQuoteReply();
        if (roomOpen) redraw(chat, selected, latest);
        return true;
    }

    function busy(chat) {
        return isGenerating || isInMultiSelectMode || isChatReplyBusy(chat.id, 'private') ||
            window.OvoServerBackground?.hasPending(chat.id) || window.NodeSystem?.startingNode || window.NodeSystem?.endingNode;
    }

    function setup() {
        const layout = document.getElementById('chat-view-layout');
        const layoutRow = document.getElementById('chat-view-layout-row');
        const page = document.getElementById('chat-view-page');
        const pageRow = document.getElementById('chat-view-page-row');
        const settingsButton = document.getElementById('chat-settings-btn');
        if (!layout || !layoutRow || !page || !pageRow || !settingsButton) return;
        let saving = false;
        let pendingRedraw;
        const currentPrivateChat = () => currentChatType === 'private' && db.characters.find(item => item.id === currentChatId);
        const refreshSettings = chat => {
            const selected = view(chat);
            layoutRow.hidden = !chat || !!window.OvoTavernBridge?.active(chat, 'private');
            layout.checked = chat?.chatDisplayMode === 'separate';
            pageRow.hidden = selected === 'together';
            if (!pageRow.hidden) page.value = selected;
        };
        const refreshRoom = () => {
            if (!pendingRedraw || !chatRoomScreen.classList.contains('active')) return;
            const chat = pendingRedraw;
            pendingRedraw = null;
            if (chat === currentPrivateChat()) redraw(chat, view(chat));
        };
        new MutationObserver(refreshRoom).observe(chatRoomScreen, { attributes: true, attributeFilter: ['class'] });
        settingsButton.addEventListener('click', () => {
            const chat = currentPrivateChat();
            refreshSettings(chat);
            if (chat) rememberPosition(chat, view(chat));
        }, { capture: true });
        layout.addEventListener('change', async () => {
            const chat = currentPrivateChat();
            if (!chat) return;
            const previous = chat.chatDisplayMode;
            if (busy(chat) || saving) {
                refreshSettings(chat);
                showToast('请完成当前操作后再切换。');
                return;
            }
            const draft = messageInput.value;
            saveDraft(chat);
            chat.chatDisplayMode = layout.checked ? 'separate' : 'together';
            saving = true;
            layout.disabled = true;
            page.disabled = true;
            try {
                if (await saveCharacter(chat.id) === false) throw new Error('Chat display preference was not saved');
                if (chat !== currentPrivateChat()) return;
                if (view(chat) !== 'together') restoreDraft(chat, draft);
                else messageInput.value = drafts.get(`${chat.id}:${scope(chat, 'together').view}`) ?? draft;
                cancelQuoteReply();
                pendingRedraw = chat;
                refreshRoom();
            } catch (error) {
                chat.chatDisplayMode = previous;
                if (chat === currentPrivateChat()) {
                    pendingRedraw = chat;
                    refreshRoom();
                }
                showToast('显示方式未保存，请重试。');
            } finally {
                saving = false;
                layout.disabled = false;
                page.disabled = false;
                refreshSettings(currentPrivateChat());
                if (chat === currentPrivateChat() && document.activeElement === document.body && layout.getClientRects().length) {
                    layout.focus({ preventScroll: true });
                }
            }
        });
        page.addEventListener('change', () => {
            const chat = currentPrivateChat();
            if (!chat || view(chat) === 'together') return;
            if (saving || busy(chat)) {
                refreshSettings(chat);
                showToast('请完成当前操作后再切换。');
                return;
            }
            if (changeTab(chat, page.value)) pendingRedraw = chat;
            switchScreen('chat-room-screen');
            refreshRoom();
            settingsButton.focus({ preventScroll: true });
        });
    }

    window.OvoChatViews = { entries, view, displayHistory, matchesNode, messageIsVisible, scope, tag, versionFields, requestChat, replyHistory, canSend, updateUI,
        saveDraft, restoreDraft, setup, selectTab: changeTab };
})();
