// --- 消息渲染模块 ---

// 两个执行位置，避免单个慢请求阻塞所有聊天。相同消息由任务表去重。
const _naiAutoGenQueue = [];
let activeImageJobs = 0;
function appendChatBubble(container, bubble) {
    const previous = container.lastElementChild;
    if (bubble.classList.contains('debug-thought-visible') && previous?.classList.contains('debug-thought-visible')) {
        const previousRequestId = previous.dataset.replyRequestId;
        const nextRequestId = bubble.dataset.replyRequestId;
        const previousTime = Number(previous.dataset.debugTimestamp);
        const nextTime = Number(bubble.dataset.debugTimestamp);
        const sameReply = previousRequestId && nextRequestId
            ? previousRequestId === nextRequestId
            : previousTime > 0 && nextTime > 0 && Math.abs(nextTime - previousTime) < 60000;
        const previousBody = previous.querySelector('.debug-thought-body');
        const nextBody = bubble.querySelector('.debug-thought-body');
        if (sameReply && previousBody && nextBody) {
            while (nextBody.firstChild) previousBody.appendChild(nextBody.firstChild);
            previous.dataset.debugTimestamp = bubble.dataset.debugTimestamp;
            return previous;
        }
    }
    container.appendChild(bubble);
    return bubble;
}
function _naiAutoGenProcess() {
    while (activeImageJobs < 2 && _naiAutoGenQueue.length) {
        const next = _naiAutoGenQueue.shift();
        activeImageJobs++;
        next().catch(error => window.showImageFailure?.(error)).finally(() => {
            activeImageJobs--;
            _naiAutoGenProcess();
        });
    }
}

// 根据时间戳格式设置生成时间字符串
function formatTimestampByFormat(timestamp, chat) {
    const d = new Date(timestamp);
    const fmt = chat.timestampFormat || 'hm';
    if (fmt === 'hms') {
        return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
    if (fmt === 'ymd') {
        return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
    }
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function appendUserTransferResult(message, chat) {
    if (!message.transferResult) return;
    if (currentPage > 1) {
        currentPage = 1;
        renderMessages(false, true);
        return;
    }
    const bubble = createMessageBubbleElement(message);
    if (!bubble) return;
    const previous = chat.history.at(-2);
    if (!previous || message.timestamp - previous.timestamp > 10 * 60 * 1000 ||
        new Date(message.timestamp).toDateString() !== new Date(previous.timestamp).toDateString()) {
        messageArea.appendChild(createChatTimeDivider(message.timestamp));
    }
    appendChatBubble(messageArea, bubble);
    messageArea.scrollTop = messageArea.scrollHeight;
}

function createChatTimeDivider(timestamp) {
    const divider = document.createElement('div');
    divider.className = 'message-wrapper system-notification time-divider';
    divider.innerHTML = `<div class="system-notification-bubble" style="background-color: transparent; color: var(--ovo-night-muted, #999); font-size: 12px; padding: 2px 8px;">${formatTimeDivider(timestamp)}</div>`;
    return divider;
}

function collectLegacyTransferResults(displayHistory, chat, chatType) {
    const actionPattern = /^\[([^\[\]\n]+?)(接收|退回)([^\[\]\n]+?)的转账\]$/;
    const linkedTransfers = new Set(chat.history.map(message => message?.transferResult?.transferId).filter(Boolean));
    const candidates = new Map();
    const results = new Map();
    const isGroup = chatType === 'group';
    const memberIds = new Map();
    if (isGroup) {
        for (const member of chat.members) {
            for (const name of [member.realName, member.groupNickname]) {
                if (name) memberIds.set(name.trim(), member.id);
            }
        }
    }
    const memberKey = name => isGroup ? memberIds.get(name) || name : name;
    const keyFor = (userPaid, status, payer, recipient) => JSON.stringify([
        userPaid, status, userPaid ? payer : memberKey(payer), userPaid ? memberKey(recipient) : recipient
    ]);

    for (const message of displayHistory) {
        if (message.isWithdrawn || message.isThinking || message.hiddenFromDisplay || message.transferResult) continue;
        const isUser = message.role === 'user';
        if (!isUser && message.role !== 'assistant') continue;
        if (Object.hasOwn(chatTransferResultLabels, message.transferStatus) && !linkedTransfers.has(message.id)) {
            const match = message.content?.match(isGroup ? chatTransferGroupPattern : isUser ? chatTransferSentPattern : chatTransferReceivedPattern);
            if (!match) continue;
            const userName = isGroup ? chat.me.nickname : chat.myName;
            const payer = isGroup ? match[1].trim() : match[0].slice(1, match[0].indexOf(isUser ? '给你转账' : '的转账')).trim();
            const recipient = isGroup ? match[2].trim() : isUser ? chat.realName : userName;
            if (isGroup && (isUser ? payer : recipient) !== userName) continue;
            const key = keyFor(isUser, message.transferStatus, payer, recipient);
            const matchingTransfers = candidates.get(key) || [];
            matchingTransfers.push(message);
            candidates.set(key, matchingTransfers);
            continue;
        }

        const action = message.content?.trim().match(actionPattern);
        if (!action) continue;
        const status = action[2] === '接收' ? 'received' : 'returned';
        const key = keyFor(!isUser, status, action[3].trim(), action[1].trim());
        const matchingTransfers = candidates.get(key);
        if (!matchingTransfers?.length) continue;
        if (matchingTransfers.length === 1 && matchingTransfers[0]) {
            const result = createTransferResult(matchingTransfers[0], status);
            if (result) results.set(message, result);
        } else {
            // 旧记录没有原转账编号，无法确定金额时不补结果卡。
            matchingTransfers.fill(null);
        }
        matchingTransfers.pop();
        if (!matchingTransfers.length) candidates.delete(key);
    }
    return results;
}

function renderMessages(isLoadMore = false, forceScrollToBottom = false) {
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat || !chat.history) return;
    const oldScrollHeight = messageArea.scrollHeight;
    
    const views = currentChatType === 'private' ? window.OvoChatViews : null;
    views?.updateUI(chat);
    // 节点系统：过滤掉已收纳节点的消息
    let displayHistory = views ? views.displayHistory(chat) : (currentChatType === 'private' && chat.nodes?.length
        ? filterArchivedNodeMessages(chat) : chat.history);
    const selectedView = views?.view(chat);
    if (selectedView && selectedView !== 'together' && !isDebugMode && !chat.showDebugContent &&
        chat.history.some(message => message?.transferResult?.view)) {
        const visibleMessages = new Set(displayHistory);
        displayHistory = filterArchivedNodeMessages(chat).filter(message => message.transferResult?.view
            ? message.transferResult.view === selectedView : visibleMessages.has(message));
    }
    if (!views && currentChatType === 'private' && !chat.momentsSettings?.showActivityNarration) displayHistory = displayHistory.filter(message => !message.isMomentsActivity);
    // 隐藏的思考不要占用分页条数，也不要留下单独的时间分隔线。
    if (currentChatType === 'group' && !isDebugMode && !chat.showGroupThinking) {
        displayHistory = displayHistory.filter(message => !(message.isThinking || /^\s*<think(?:ing)?>/i.test(message.content))
            || (chat.showGroupThinking == null && ['summary', 'detail'].includes(message.thinkingDisplay)));
    }
    const legacyTransferResults = collectLegacyTransferResults(displayHistory, chat, currentChatType);

    const totalMessages = displayHistory.length;
    
    // 确保 MESSAGES_PER_PAGE 存在
    const pageSize = (typeof MESSAGES_PER_PAGE !== 'undefined') ? MESSAGES_PER_PAGE : 20;

    const end = totalMessages - (currentPage - 1) * pageSize;
    const start = Math.max(0, end - pageSize);
    const messagesToRender = displayHistory.slice(start, end);
    if (!isLoadMore && !window.InteractiveMessages) messageArea.innerHTML = '';
    const fragment = document.createDocumentFragment();
    
    let lastMsgTime = 0;
    
    if (start > 0) {
        lastMsgTime = displayHistory[start - 1].timestamp;
    }

    messagesToRender.forEach((msg, index) => {
        const currentMsgTime = msg.timestamp;
        const timeDiff = currentMsgTime - lastMsgTime;
        const isSameDay = new Date(currentMsgTime).toDateString() === new Date(lastMsgTime).toDateString();
        
        if (timeDiff > 10 * 60 * 1000 || !isSameDay || lastMsgTime === 0) {
            fragment.appendChild(createChatTimeDivider(currentMsgTime));
        }
        lastMsgTime = currentMsgTime;

        let isContinuous = false;
        
        let invisibleRegex;
        if (chat.showStatusUpdateMsg) {
            invisibleRegex = /\[.*?(?:接收|退回).*?的转账\]|\[.*?(?:接收|退还).*?的亲属卡\]|\[.*?(?:冻结|解冻|收回)了(?:给.*?的)?亲属卡\]|\[.*?调整(?:给.*?的)?亲属卡额度为：.*?\]|\[.*?已接收礼物\]|\[system:.*?\]|\[.*?邀请.*?加入了群聊\]|\[.*?修改群名为：.*?\]|\[system-display:.*?\]|\[.*?同意了.*?的代付请求\]|\[.*?拒绝了.*?的代付请求\]|\[avatar-action:.*?\]|<thinking>[\s\S]*?<\/thinking>|^<thinking>[\s\S]*/;
        } else {
            invisibleRegex = /\[.*?(?:接收|退回).*?的转账\]|\[.*?(?:接收|退还).*?的亲属卡\]|\[.*?(?:冻结|解冻|收回)了(?:给.*?的)?亲属卡\]|\[.*?调整(?:给.*?的)?亲属卡额度为：.*?\]|\[.*?更新状态为：.*?\]|\[.*?已接收礼物\]|\[system:.*?\]|\[.*?邀请.*?加入了群聊\]|\[.*?修改群名为：.*?\]|\[system-display:.*?\]|\[.*?同意了.*?的代付请求\]|\[.*?拒绝了.*?的代付请求\]|\[avatar-action:.*?\]|<thinking>[\s\S]*?<\/thinking>|^<thinking>[\s\S]*/;
        }

        const isSystemMsg = /\[system:.*?\]|\[system-display:.*?\]/.test(msg.content) || msg.isNodeBoundary || msg.type === 'poke' || isNodeArchiveNotice(msg);
        
        if (!isSystemMsg) {
            let prevMsg = null;
            let currentIndexInHistory = start + index;
            
            for (let i = currentIndexInHistory - 1; i >= 0; i--) {
                const candidate = displayHistory[i];
                // 跳过隐藏的上下文消息（如角色自知消息），不影响连续消息判断
                if (candidate.hiddenFromDisplay || candidate.isNodeBoundary || candidate.type === 'poke' || isNodeArchiveNotice(candidate)) continue;
                if (candidate.transferResult || legacyTransferResults.has(candidate) || !invisibleRegex.test(candidate.content)) {
                    prevMsg = candidate;
                    break;
                }
            }

            if (prevMsg) {
                const currentSender = msg.role === 'user' ? 'user' : (msg.senderId || 'assistant');
                const prevSender = prevMsg.role === 'user' ? 'user' : (prevMsg.senderId || 'assistant');
                
                const timeGap = msg.timestamp - prevMsg.timestamp;
                const isTimeClose = timeGap < 10 * 60 * 1000;

                if (currentSender === prevSender && isTimeClose) {
                    isContinuous = true;
                }
            }
        }

        const bubble = createMessageBubbleElement(msg, isContinuous, msg.transferResult || legacyTransferResults.get(msg));
        if (bubble) {
            appendChatBubble(fragment, bubble);
            
            // 节点系统：渲染独立摘要
            if (msg.nodeSummary) {
                // 判断是否是连续带有相同摘要的最后一条消息
                let isLastSummaryMsg = true;
                let currentIndexInHistory = start + index;
                
                // 往后找下一条可见消息
                for (let i = currentIndexInHistory + 1; i < displayHistory.length; i++) {
                    const nextMsg = displayHistory[i];
                    // 跳过隐藏消息
                    if (nextMsg.hiddenFromDisplay || nextMsg.isNodeBoundary || isNodeArchiveNotice(nextMsg) || (nextMsg.isThinking && nextMsg.thinkingDisplay !== 'summary' && nextMsg.thinkingDisplay !== 'detail')) continue;
                    
                    // 如果下一条消息是同一个发送者，且带有相同的摘要，则当前消息不是最后一条
                    const currentSender = msg.role === 'user' ? 'user' : (msg.senderId || 'assistant');
                    const nextSender = nextMsg.role === 'user' ? 'user' : (nextMsg.senderId || 'assistant');
                    
                    if (currentSender === nextSender && nextMsg.nodeSummary === msg.nodeSummary) {
                        isLastSummaryMsg = false;
                    }
                    break; // 只看下一条可见消息
                }

                if (isLastSummaryMsg) {
                    const summaryText = db.nodeSummaryText || '摘要';
                    const summaryWrapper = document.createElement('div');
                    const roleClass = msg.role === 'user' ? 'sent' : 'received';
                    summaryWrapper.className = `message-wrapper system-notification independent-summary-wrapper ${roleClass}`;
                    summaryWrapper.style.margin = '10px 0';
                    
                    const summaryEl = document.createElement('div');
                    summaryEl.className = 'node-summary-container independent-summary';
                    summaryEl.style.maxWidth = '90%';
                    
                    summaryEl.innerHTML = `
                        <div class="node-summary-toggle">
                            <span class="node-summary-star spin">☆</span>
                            <span>${DOMPurify.sanitize(summaryText)}</span>
                        </div>
                        <div class="node-summary-content" style="display:none;">${DOMPurify.sanitize(msg.nodeSummary)}</div>
                    `;
                    summaryEl.querySelector('.node-summary-toggle').addEventListener('click', () => {
                        const content = summaryEl.querySelector('.node-summary-content');
                        content.style.display = content.style.display === 'none' ? 'block' : 'none';
                    });
                    
                    summaryWrapper.appendChild(summaryEl);
                    fragment.appendChild(summaryWrapper);
                }
            }
        }
    });
    const existingLoadBtn = document.getElementById('load-more-btn');
    if (existingLoadBtn) existingLoadBtn.remove();
    const existingLoadNewerBtn = document.getElementById('load-newer-btn');
    if (existingLoadNewerBtn) existingLoadNewerBtn.remove();
    if (window.InteractiveMessages) window.InteractiveMessages.commit(messageArea, fragment, isLoadMore);
    else messageArea.prepend(fragment);
    
    if (totalMessages > currentPage * pageSize) {
        const loadMoreButton = document.createElement('button');
        loadMoreButton.id = 'load-more-btn';
        loadMoreButton.className = 'load-more-btn';
        loadMoreButton.textContent = '加载更早的消息';
        messageArea.prepend(loadMoreButton);
    }
    // 当不在最新页时，显示"加载更新的消息"按钮
    if (currentPage > 1) {
        const loadNewerButton = document.createElement('button');
        loadNewerButton.id = 'load-newer-btn';
        loadNewerButton.className = 'load-more-btn';
        loadNewerButton.textContent = '加载更新的消息';
        messageArea.appendChild(loadNewerButton);
    }
    if (forceScrollToBottom) {
        setTimeout(() => {
            messageArea.scrollTop = messageArea.scrollHeight;
        }, 0);
    } else if (isLoadMore) {
        // 临时禁用平滑滚动以防止位置跳动
        messageArea.style.scrollBehavior = 'auto';
        messageArea.scrollTop = messageArea.scrollHeight - oldScrollHeight;
        // 恢复平滑滚动 (使用 setTimeout 确保渲染周期完成)
        setTimeout(() => {
            messageArea.style.scrollBehavior = '';
        }, 0);
    }
}

function loadMoreMessages() {
    currentPage++;
    renderMessages(true, false);
}

function loadNewerMessages() {
    if (currentPage > 1) {
        currentPage--;
        renderMessages(false, false);
        // 滚动到顶部以便用户从上往下阅读
        const area = document.getElementById('message-area');
        if (area) area.scrollTop = 0;
    }
}

