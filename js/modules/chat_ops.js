// --- 消息操作模块 (编辑、撤回、多选、截图、历史记录管理) ---

let currentMultiSelectMode = 'delete'; // 'delete' or 'capture'
let messageReadAloudRequest = null;

// 只记录当前浏览器的聊天操作偏好，不写入会话或消息。
const swipeQuoteKey = 'ovo.swipeQuoteEnabled';
function isSwipeQuoteEnabled() {
    try {
        return localStorage.getItem(swipeQuoteKey) === 'true';
    } catch {
        return false;
    }
}

const messageMenuStyleKey = 'ovo.messageMenuStyle';
function getMessageMenuStyle() {
    try {
        return localStorage.getItem(messageMenuStyleKey) === 'classic' ? 'classic' : 'modern';
    } catch {
        return 'modern';
    }
}

function getMessageCopyBody(wrapper, x, y) {
    // 场景回复可能有多个气泡，只取按下的那一段，跳过旁白。
    if (wrapper.classList.contains('scene-reply')) {
        const bubble = document.elementFromPoint(x, y)?.closest('.message-bubble');
        if (bubble && wrapper.contains(bubble)) return bubble.querySelector(':scope > .bubble-content');
        return wrapper.querySelector('.message-bubble:focus > .bubble-content');
    }
    // 引用、时间、表态和双语译文都在正文之外。
    return wrapper.querySelector(
        '.message-bubble:not(.html-bubble) > .bubble-content, .bilingual-bubble > span:first-of-type'
    );
}

async function copyMessageText(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            // 旧浏览器只能复制选中的文字。
            const input = document.createElement('textarea');
            input.value = text;
            input.readOnly = true;
            input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
            const focused = document.activeElement;
            document.body.append(input);
            try {
                input.select();
                if (!document.execCommand('copy')) throw new Error('复制不可用');
            } finally {
                input.remove();
                focused?.focus({ preventScroll: true });
            }
        }
    } catch {
        showToast('复制失败，请检查浏览器的剪贴板权限');
        return;
    }
    showToast('已复制');
}

function createMessageReadAloudAction(chat, messageId, text) {
    const playKey = `read-aloud:${chat.id}:${messageId}`;
    const service = window.TTSService;
    const state = service?.getPlayState();
    let label = '朗读';
    if (state?.currentPlayKey === playKey) {
        label = state.isPaused ? '继续朗读' : '暂停朗读';
    } else if (messageReadAloudRequest?.playKey === playKey) {
        label = '正在生成语音';
    }

    return {
        label,
        action: async () => {
            if (!chat.ttsConfig?.chatTtsEnabled) {
                showToast('请在当前聊天的「语音设置」中启用 TTS 语音');
                return;
            }
            if (!service?.isConfigured()) {
                showToast('请在 API 设置中开启并配置「角色语音合成 (TTS)」');
                return;
            }
            if (service.getPlayState().currentPlayKey === playKey) {
                service.togglePause();
                return;
            }
            if (messageReadAloudRequest?.playKey === playKey) return;

            const voice = window.VoiceSelector?.getVoiceConfig(chat.id);
            if (!voice?.voiceId) {
                showToast('请在当前聊天的「语音设置」中选择角色音色');
                return;
            }
            if (!service.cleanText(text)) {
                showToast('这条消息没有可朗读的文字');
                return;
            }

            const request = { playKey };
            messageReadAloudRequest = request;
            showToast('正在生成语音…');
            void service.activateAudioContext();
            try {
                await service.synthesizeAndPlay(text, voice.voiceId, voice.language, { playKey, speed: voice.speed });
            } catch (error) {
                if (messageReadAloudRequest === request && currentChatType === 'private' && currentChatId === chat.id) {
                    showToast(error.name === 'NotAllowedError' ? '浏览器拦截了播放，请再次点击「朗读」' : '朗读失败，请检查语音服务后重试');
                }
            } finally {
                if (messageReadAloudRequest === request) messageReadAloudRequest = null;
            }
        }
    };
}

// 长按和滑动共用判断。松手时重新查找，避免引用已撤回或删除的消息。
function getMessageActionInfo(messageId) {
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    const message = chat?.history?.find(m => m.id === messageId);
    if (!message) return;

    // 互动卡片的源码里可能有示例指令，不能当成系统消息。
    const actionContent = window.InteractiveMessages?.sourceOf(message) ? '' : message.content || '';
    const isNotice = window.PollSystem?.isNotice(message);
    const isPoll = window.PollSystem?.isPoll(message);
    const isFileOrForward = window.OvoChatFiles?.isBatch(message) || window.OvoChatForward?.isCard(message);
    const isInvisibleMessage = /\[.*?(?:接收|退回).*?的转账\]|\[.*?已接收礼物\]|\[system:.*?\]|\[.*?邀请.*?加入了群聊\]|\[.*?修改群名为：.*?\]|\[system-display:.*?\]|\[avatar-action:.*?\]/.test(actionContent)
        || (!chat.showStatusUpdateMsg && /\[.*?更新状态为：.*?\]/.test(actionContent));
    const canQuote = !message.isWithdrawn && !message.isNodeBoundary && !isNotice && !isPoll
        && (isFileOrForward || !isInvisibleMessage);
    return { chat, message, actionContent, isNotice, isPoll, isFileOrForward, isInvisibleMessage, canQuote };
}

function handleMessageLongPress(messageWrapper, x, y) {
    if (isInMultiSelectMode) return;
    const messageId = messageWrapper.dataset.id;
    const info = getMessageActionInfo(messageId);
    if (!info) return;
    const { chat, message, actionContent, isInvisibleMessage } = info;
    const quoteAction = { label: '引用', action: () => startQuoteReply(messageId) };

    let menuItems = [];
    if (message.apiUsage) menuItems.push({ label: 'API 调用详情', action: () => {
        const usage = message.apiUsage;
        customAlert(`API：${usage.name}\n模型：${usage.model}\n来源：${usage.source}\n${usage.fallback ? '本次使用备用配置' : '本次使用选定配置'}${usage.elapsedMs != null ? `\n耗时：${(usage.elapsedMs / 1000).toFixed(1)} 秒` : ''}`, 'API 调用详情');
    } });

    if (message.isNodeBoundary) {
        menuItems.push({
            label: '删除节点标记',
            action: async () => {
                if (confirm('确定要删除该节点标记吗？如果是开始标记，将同时删除该节点记录。')) {
                    const char = db.characters.find(c => c.id === currentChatId);
                    if (!char) return;
                    
                    if (message.nodeAction === 'start') {
                        if (char.nodes) {
                            char.nodes = char.nodes.filter(n => n.id !== message.nodeId);
                        }
                        if (char.activeNodeId === message.nodeId) {
                            char.activeNodeId = null;
                        }
                    } else if (message.nodeAction === 'end') {
                        if (char.nodes) {
                            const node = char.nodes.find(n => n.id === message.nodeId);
                            if (node) {
                                node.status = 'active';
                                char.activeNodeId = message.nodeId;
                            }
                        }
                    }
                    
                    char.history = char.history.filter(m => m.id !== messageId);
                    
                    await saveCurrentChat();
                    renderMessages(false, true);
                    if (typeof NodeSystem !== 'undefined') {
                        NodeSystem.checkActiveNodeUI();
                    }
                    showToast('节点标记已删除');
                }
            }
        });
        
        if (menuItems.length > 0) {
            triggerHapticFeedback('medium');
            createContextMenu(menuItems, x, y);
        }
        return;
    }

    if (info.isNotice) {
        createContextMenu([{ label: '删除', action: () => enterMultiSelectMode(messageId) }], x, y);
        return;
    }
    if (info.isPoll) {
        createContextMenu([
            { label: '投票详情', action: () => window.PollSystem.showDetails(message, chat) },
            { label: '删除', action: () => enterMultiSelectMode(messageId) }
        ], x, y);
        return;
    }
    if (info.isFileOrForward && info.canQuote) {
        const actions = [quoteAction];
        if (message.role === 'user') actions.push({ label: '撤回', action: () => withdrawMessage(messageId) });
        actions.push({ label: '删除', action: () => enterMultiSelectMode(messageId) });
        if (currentChatType !== 'private' || !window.OvoMessageReactions?.openMenu(messageWrapper, chat, message, actions)) {
            createContextMenu(actions, x, y);
        }
        return;
    }
    const isImageRecognitionMsg = message.parts && message.parts.some(p => p.type === 'image');
    const isVoiceMessage = /\[.*?的语音：.*?\]/.test(actionContent);
    const isStickerMessage = /\[.*?的表情包：.*?\]|\[.*?发送的表情包：.*?\]/.test(actionContent);
    const isPhotoVideoMessage = /^\[.*?发来的照片\/视频[：:][\s\S]*\]$/.test(actionContent);
    const isTransferMessage = /\[.*?给你转账：.*?\]|\[.*?的转账：.*?\]|\[.*?向.*?转账：.*?\]/.test(actionContent);
    const isGiftMessage = /\[.*?送来的礼物：.*?\]|\[.*?向.*?送来了礼物：.*?\]/.test(actionContent);
    const timeGapMatch = actionContent.match(/\[system-display:距离上次聊天已经过去 (.*?)\]/);
    
    const isWithdrawn = message.isWithdrawn; 
    const canRetryLocation = window.OvoChatLocation?.canRetry(message, chat.id, currentChatType);
    const locationTrigger = canRetryLocation && messageWrapper.querySelector('.ovo-location-lookup button, .ovo-location-card-button');
    let menuTrigger = locationTrigger || null;

    if (!isWithdrawn) {
        if (window.OvoVeo) {
            const actions = window.OvoVeo.actions(chat, message, messageWrapper, currentChatType);
            menuItems.push(...actions);
            if (actions.length) menuTrigger = messageWrapper.querySelector('.ovo-veo-clip, .image-bubble') || menuTrigger;
        }
        const beautyImage = currentChatType === 'private' && !isInvisibleMessage
            ? window.OvoBeautyRoom?.messageImage(message, messageWrapper) : null;
        if (beautyImage) menuItems.push({ label: '用这张图美化', action: () => window.OvoBeautyRoom.openWithImage(chat.id, beautyImage) });

        if (!message.veo && !isImageRecognitionMsg && !isVoiceMessage && !isStickerMessage && !isPhotoVideoMessage && !isTransferMessage && !isGiftMessage && !isInvisibleMessage) {
            menuItems.push({label: '编辑', action: () => startMessageEdit(messageId)});
        }
        
        if (!isInvisibleMessage) {
            if (!isImageRecognitionMsg && !message.isStatusUpdate && !message.isThinking && !message.hiddenFromDisplay) {
                const body = getMessageCopyBody(messageWrapper, x, y);
                const text = body?.innerText.trim();
                if (text) {
                    menuTrigger = body.parentElement;
                    if (!menuTrigger.hasAttribute('tabindex')) menuTrigger.tabIndex = -1;
                    menuItems.push({ label: '复制', requiresUserActivation: true, action: () => copyMessageText(text) });
                }
            }
            if (info.canQuote) menuItems.push(quoteAction);
        }

        if (currentChatType === 'private' && message.role === 'assistant' && actionContent &&
            !isInvisibleMessage && !isImageRecognitionMsg && !message.isStatusUpdate && !message.hiddenFromDisplay) {
            // 取气泡显示的正文，避开引用内容、译文和时间戳。
            const body = messageWrapper.querySelector('.message-bubble.received > .bubble-content, .bilingual-bubble > span:first-of-type');
            const text = body?.innerText.trim();
            if (text) menuItems.push(createMessageReadAloudAction(chat, messageId, text));
        }

        if (message.role === 'user') {
            menuItems.push({label: '撤回', action: () => withdrawMessage(messageId)});
        }
    }

    if (timeGapMatch) {
        menuItems.push({
            label: '编辑时间',
            action: async () => {
                const newTime = await customPrompt('修改经过的时间', timeGapMatch[1], '编辑时间');
                if (newTime !== null && newTime.trim() !== '') {
                    message.content = `[system-display:距离上次聊天已经过去 ${newTime.trim()}]`;
                    if (message.parts && message.parts.length > 0) {
                        message.parts = [{type: 'text', text: message.content}];
                    }
                    if (typeof saveCurrentChat === 'function') await saveCurrentChat();
                    renderMessages(false, true);
                    if (typeof showToast === 'function') showToast('时间已修改');
                }
            }
        });
    }

    if (!isInvisibleMessage) {
        menuItems.push({label: '收藏', action: () => { if (typeof addMessageToFavorites === 'function') addMessageToFavorites(messageId); }});
    }

    menuItems.push({
        label: isDebugMode ? '退出调试' : '进入调试',
        action: () => {
            isDebugMode = !isDebugMode;
            showToast(isDebugMode ? '已进入调试模式' : '已退出调试模式');
            renderMessages(false, true); 
        }
    });

    if (currentChatType === 'private') {
        menuItems.push({
            label: '插入节点',
            action: () => {
                // 优化：使用自定义弹窗代替原生 confirm
                const position = confirm('点击“确定”在此消息之后插入，点击“取消”在此消息之前插入') ? 'after' : 'before';
                if (typeof NodeSystem !== 'undefined') {
                    NodeSystem.insertNodeBoundary(messageId, position);
                }
            }
        });
    }

    // 下载语音：检查消息对应的角色/用户配置，并保留当前聊天语音开关
    if (!isWithdrawn && !isInvisibleMessage &&
        typeof MinimaxTTSService !== 'undefined' && (message.role === 'user' ? MinimaxTTSService.isUserConfigured() : MinimaxTTSService.isConfigured()) &&
        chat.ttsConfig && chat.ttsConfig.chatTtsEnabled &&
        typeof VoiceSelector !== 'undefined') {
        menuItems.push({
            label: '下载语音',
            action: async () => {
                const isUserMsg = message.role === 'user';
                const mode = isUserMsg ? 'user' : 'char';
                // 用户消息需要用户 TTS 也配置好
                if (isUserMsg && !MinimaxTTSService.isUserConfigured()) {
                    showToast('用户 TTS 未配置');
                    return;
                }
                const voiceConfig = VoiceSelector.getVoiceConfig(currentChatId, mode);
                if (!voiceConfig || !voiceConfig.voiceId) {
                    showToast('未设置' + (isUserMsg ? '用户' : '角色') + '音色');
                    return;
                }
                // 提取纯文本
                let text = message.content || '';
                const textMatch = text.match(/^\[.*?：([\s\S]*?)\]$/);
                if (textMatch && textMatch[1]) {
                    text = textMatch[1];
                }
                text = MinimaxTTSService.cleanText(text, isUserMsg ? MinimaxTTSService.userConfig : MinimaxTTSService.config);
                if (!text) {
                    showToast('消息内容为空');
                    return;
                }
                try {
                    showToast('🔊 正在生成语音...');
                    const opts = { speed: voiceConfig.speed };
                    if (isUserMsg) opts.forUser = true;
                    await MinimaxTTSService.download(text, voiceConfig.voiceId, voiceConfig.language || 'auto', opts);
                } catch (err) {
                    console.error('[ChatOps] 下载语音失败:', err);
                    showToast('❌ 下载失败: ' + err.message);
                }
            }
        });
    }

    // 生成图片/重新生图：无论是否开启，都显示选项，在点击时判断
    if (!isWithdrawn && !isInvisibleMessage && !message.veo) {
        menuItems.push({
            label: isPhotoVideoMessage ? '重新生图' : '生成图片',
            action: async () => {
                if (currentChatType === 'private' && typeof window.openChatImageStudio === 'function') {
                    window.openChatImageStudio({ chat, message, trigger: messageWrapper });
                    return;
                }
                if (!window.retryImageGen) {
                    window.showImageFailure?.('生图组件未就绪，请刷新后再试', { chat, preflight: true });
                    return;
                }
                window.retryImageGen(message.id, chat.id, currentChatType);
            }
        });
    }

    menuItems.push({label: '删除', action: () => enterMultiSelectMode(messageId)});
    if (!isInvisibleMessage) {
        menuItems.push({label: '多选收藏', action: () => enterMultiSelectMode(messageId, 'favorite')});
    }
    
    // 新增：转发选项
    menuItems.push({
        label: '转发',
        action: () => {
            enterMultiSelectMode(messageId, 'forward');
        }
    });
    if (canRetryLocation) {
        const type = currentChatType;
        menuItems.unshift({
            label: '重新查询',
            action: () => window.OvoChatLocation.retry(message, chat.id, type, locationTrigger)
        });
    }

    if (menuItems.length > 0) {
        triggerHapticFeedback('medium');
        if (currentChatType !== 'private' || isInvisibleMessage
            || !window.OvoMessageReactions?.openMenu(messageWrapper, chat, message, menuItems, menuTrigger)) {
            createContextMenu(menuItems, x, y, menuTrigger);
        }
    }
}

function startDebugEdit(messageId) {
    exitMultiSelectMode();
    editingMessageId = messageId;
    isRawEditMode = true; 

    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    const message = chat.history.find(m => m.id === messageId);
    if (!message) return;

    const modal = document.getElementById('message-edit-modal');
    const textarea = document.getElementById('message-edit-textarea');
    const title = modal.querySelector('h3');
    const deleteBtn = document.getElementById('debug-delete-msg-btn'); 

    if (!modal.dataset.originalTitle) modal.dataset.originalTitle = title.textContent;
    title.textContent = "调试/编辑源码";

    const textMatch = message.content.match(/^\[(.*?)的消息：([\s\S]+?)\]$/);
    if (message.quote && textMatch) {
        const name = textMatch[1];
        const text = textMatch[2];
        const quoteContent = message.quote.content;
        textarea.value = `[${name}引用“${quoteContent}”并回复：${text}]`;
    } else if (window.InteractiveMessages?.sourceOf(message)) {
        textarea.value = message.parts[0].text;
    } else if (message.parts && message.parts.some(p => p.type !== 'text')) {
        // 如果是多模态消息，在调试模式下以 JSON 格式显示其结构，并保护 Base64 数据
        const partsCopy = JSON.parse(JSON.stringify(message.parts));
        partsCopy.forEach(p => {
            if (p.type === 'image' && p.data) {
                p.data = '[[BASE64_DATA_PRESERVED]]';
                if (!p.description) {
                    p.description = ''; // 预留空字段方便用户填写
                }
            }
        });
        textarea.value = JSON.stringify(partsCopy, null, 2);
    } else {
        textarea.value = message.content; 
    }

    const timestampInput = document.getElementById('message-edit-timestamp');
    const timestampGroup = document.getElementById('message-edit-timestamp-group');
    if (timestampInput && timestampGroup) {
        const date = new Date(message.timestamp);
        const Y = date.getFullYear();
        const M = String(date.getMonth() + 1).padStart(2, '0');
        const D = String(date.getDate()).padStart(2, '0');
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        timestampInput.value = `${Y}-${M}-${D}T${h}:${m}`;
        timestampInput.dataset.originalValue = timestampInput.value;
        timestampGroup.style.display = 'flex';
    }
    
    if (deleteBtn) {
        deleteBtn.style.display = 'block';
        const newDeleteBtn = deleteBtn.cloneNode(true);
        deleteBtn.parentNode.replaceChild(newDeleteBtn, deleteBtn);
        
        newDeleteBtn.addEventListener('click', async () => {
            if (confirm('【调试模式】确定要永久删除这条消息吗？')) {
                window.cancelImageGen?.(messageId, chat.id, currentChatType, true);
                chat.history = chat.history.filter(m => m.id !== messageId);
                
                if (currentChatType === 'private') {
                    recalculateChatStatus(chat);
                }

                await saveCurrentChat(); 
                renderMessages(false, true); 
                cancelMessageEdit(); 
                showToast('消息已删除');
            }
        });
    }

    window.InteractiveMessages?.setupEditor(message);
    modal.classList.add('visible');
    textarea.focus();
}

function startQuoteReply(messageId) {
    const info = getMessageActionInfo(messageId);
    if (!info?.canQuote || isInMultiSelectMode) return;
    const { chat, message } = info;

    let senderName = '';
    let senderId = '';
    if (message.role === 'user') {
        senderName = currentChatType === 'private' ? window.CharacterProfile?.getUserNickname(chat) || chat.myName : chat.me.nickname;
        senderId = 'user_me';
    } else { 
        if (currentChatType === 'private') {
            senderName = chat.remarkName;
            senderId = chat.id;
        } else {
            const sender = chat.members.find(m => m.id === message.senderId);
            senderName = sender ? sender.groupNickname : '未知成员';
            senderId = sender ? sender.id : 'unknown';
        }
    }
    
    let previewContent = window.InteractiveMessages?.contextText(message) || message.content;
    const textMatch = message.content.match(/\[.*?的消息：([\s\S]+?)\]/);
    if (window.InteractiveMessages?.contextText(message)) {
        previewContent = window.InteractiveMessages.contextText(message);
    } else if (textMatch) {
        previewContent = textMatch[1];
    } else if (/\[.*?的表情包：.*?\]/.test(message.content)) {
        previewContent = '[表情包]';
    } else if (/\[.*?的语音：.*?\]/.test(message.content)) {
        previewContent = '[语音]';
    } else if (/\[.*?发来的照片\/视频：.*?\]/.test(message.content)) {
        previewContent = '[照片/视频]';
    } else if (message.parts && message.parts.some(p => p.type === 'image')) {
        previewContent = '[图片]';
    }
    
    currentQuoteInfo = {
        id: message.id,
        senderId: senderId,
        senderName: senderName,
        content: previewContent.substring(0, 100) 
    };

    const previewBar = document.getElementById('reply-preview-bar');
    previewBar.querySelector('.reply-preview-name').textContent = `回复 ${senderName}`;
    previewBar.querySelector('.reply-preview-text').textContent = currentQuoteInfo.content;
    previewBar.classList.add('visible');
    
    messageInput.focus();
}

function cancelQuoteReply() {
    currentQuoteInfo = null;
    const previewBar = document.getElementById('reply-preview-bar');
    previewBar.classList.remove('visible');
}

function startMessageEdit(messageId) {
    exitMultiSelectMode();
    editingMessageId = messageId;
    isRawEditMode = false;
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    const message = chat.history.find(m => m.id === messageId);
    if (!message) return;

    const modal = document.getElementById('message-edit-modal');
    const textarea = document.getElementById('message-edit-textarea');

    let contentToEdit = window.InteractiveMessages?.sourceOf(message) ? message.parts[0].text : message.content;
    const plainTextMatch = contentToEdit.match(/^\[.*?：([\s\S]*)\]$/);
    if (!window.InteractiveMessages?.sourceOf(message) && plainTextMatch && plainTextMatch[1]) {
        contentToEdit = plainTextMatch[1].trim();
    }
    if (!window.InteractiveMessages?.sourceOf(message)) contentToEdit = contentToEdit.replace(/\[发送时间:.*?\]/g, '').trim();
    
    textarea.value = contentToEdit;

    const timestampInput = document.getElementById('message-edit-timestamp');
    const timestampGroup = document.getElementById('message-edit-timestamp-group');
    if (timestampInput && timestampGroup) {
        const date = new Date(message.timestamp);
        const Y = date.getFullYear();
        const M = String(date.getMonth() + 1).padStart(2, '0');
        const D = String(date.getDate()).padStart(2, '0');
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        timestampInput.value = `${Y}-${M}-${D}T${h}:${m}`;
        timestampInput.dataset.originalValue = timestampInput.value;
        timestampGroup.style.display = 'flex';
    }

    window.InteractiveMessages?.setupEditor(message);
    modal.classList.add('visible');
    textarea.focus();
}

async function saveMessageEdit() {
    const newText = document.getElementById('message-edit-textarea').value.trim();
    if (!newText || !editingMessageId) {
        cancelMessageEdit();
        return;
    }

    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    const messageIndex = chat.history.findIndex(m => m.id === editingMessageId);
    if (messageIndex === -1) {
        cancelMessageEdit();
        return;
    }

    const editType = currentChatType;
    const editId = editingMessageId;
    const htmlMode = document.getElementById('message-edit-html-mode')?.value || 'auto';
    const htmlFound = htmlMode !== 'text' && window.InteractiveMessages?.extract(newText, htmlMode === 'html');
    const originalMessage = JSON.parse(JSON.stringify(chat.history[messageIndex]));
    if (htmlFound) {
        try {
            const resources = window.InteractiveMessages.editorResources();
            window.InteractiveMessages.apply(chat.history[messageIndex], newText, htmlMode);
            chat.history[messageIndex].interactive.resources = resources;
            const importedState = document.getElementById('message-edit-textarea').ovoImportedState;
            if (importedState !== undefined) {
                chat.history[messageIndex].interactive.state = JSON.parse(JSON.stringify(importedState));
                chat.history[messageIndex].interactive.summary = '';
            }
            chat.history[messageIndex].isStatusUpdate = false;
            delete chat.history[messageIndex].statusSnapshot;
        } catch (error) { showToast(error.message); return; }
    } else if (isRawEditMode) {
        // 尝试解析 JSON（处理多模态消息的编辑）
        let isJsonEdit = false;
        try {
            if (newText.trim().startsWith('[') && newText.trim().endsWith(']')) {
                const parsedParts = JSON.parse(newText);
                if (Array.isArray(parsedParts) && parsedParts.some(p => p.type)) {
                    isJsonEdit = true;
                    // 恢复 Base64 数据
                    const originalParts = chat.history[messageIndex].parts || [];
                    parsedParts.forEach((p, i) => {
                        if (p.type === 'image' && p.data === '[[BASE64_DATA_PRESERVED]]') {
                            const originalPart = originalParts.find(op => op.type === 'image' && op.data);
                            if (originalPart) {
                                p.data = originalPart.data;
                            }
                        }
                    });
                    chat.history[messageIndex].parts = parsedParts;
                    // 更新 content 为纯文本表示
                    chat.history[messageIndex].content = parsedParts.map(p => {
                        if (p.type === 'text' || p.type === 'html') return p.text;
                        if (p.type === 'image') return p.description ? `[图片描述：${p.description}]` : '[图片]';
                        return '';
                    }).join('');
                }
            }
        } catch (e) {
            // 不是合法的 JSON，按普通文本处理
        }

        if (!isJsonEdit) {
            const quoteRegex = /^\[(.*?)引用[“"]([\s\S]*?)[”"]并回复：([\s\S]*?)\]$/;
            const match = newText.match(quoteRegex);

            if (match) {
                const name = match[1];
                const quoteContent = match[2];
                const replyText = match[3];

                if (chat.history[messageIndex].quote) {
                    chat.history[messageIndex].quote.content = quoteContent;

                    const targetContent = quoteContent.trim();
                    const originalMessage = chat.history.slice().reverse().find(m => {
                        if (m.id === chat.history[messageIndex].id) return false;
                        let text = m.content;
                        const plainTextMatch = text.match(/^\[.*?：([\s\S]*)\]$/);
                        if (plainTextMatch && plainTextMatch[1]) {
                            text = plainTextMatch[1].trim();
                        }
                        text = text.replace(/\[发送时间:.*?\]$/, '').trim();
                        return text === targetContent;
                    });

                    if (originalMessage) {
                        let newSenderId;
                        if (originalMessage.role === 'user') {
                            newSenderId = 'user_me';
                        } else {
                            newSenderId = originalMessage.senderId || (currentChatType === 'private' ? chat.id : 'unknown');
                        }
                        chat.history[messageIndex].quote.senderId = newSenderId;
                        chat.history[messageIndex].quote.messageId = originalMessage.id;
                    }
                }
                chat.history[messageIndex].content = `[${name}的消息：${replyText}]`;
            } else {
                chat.history[messageIndex].content = newText;
            }

            if (chat.history[messageIndex].parts) {
                chat.history[messageIndex].parts = [{type: 'text', text: chat.history[messageIndex].content}];
            }
        }
    } else {
        const oldContent = chat.history[messageIndex].content;
        // 如果编辑的内容已经是 [xxx] 的形式（用户使用了插入模板等）直接应用新文本
        let newContent = newText;
        if (!newText.match(/^\[.*?\]$/)) {
            // 普通文本，沿用原消息的前缀
            const prefixMatch = oldContent.match(/(\[.*?：)[\s\S]*\]/);
            if (prefixMatch && prefixMatch[1]) {
                const prefix = prefixMatch[1];
                newContent = `${prefix}${newText}]`;
            } else if (oldContent.startsWith('[') && oldContent.endsWith(']')) {
                // 原文有括号但没匹配到冒号，尽量保留发送者名字前缀
                const nameMatch = oldContent.match(/^\[(.*?的消息：)/);
                if (nameMatch) {
                    newContent = `${nameMatch[1]}${newText}]`;
                }
            }
        }

        chat.history[messageIndex].content = newContent;
        if (chat.history[messageIndex].parts) {
            chat.history[messageIndex].parts = [{type: 'text', text: newContent}];
        }
    }

    if (!htmlFound) {
        if (htmlMode === 'text') {
            chat.history[messageIndex].interactive = { mode: 'text' };
            chat.history[messageIndex].parts = [{ type: 'text', text: chat.history[messageIndex].content }];
        }
        else delete chat.history[messageIndex].interactive;
    }
    const timestampInput = document.getElementById('message-edit-timestamp');
    if (timestampInput && timestampInput.value) {
        if (timestampInput.value !== timestampInput.dataset.originalValue) {
            const newTime = new Date(timestampInput.value).getTime();
            if (!isNaN(newTime)) {
                chat.history[messageIndex].timestamp = newTime;
                chat.history.sort((a, b) => a.timestamp - b.timestamp);
            }
        }
    }
    
    if (currentChatType === 'private') {
        recalculateChatStatus(chat);

        if (!htmlFound && chat.statusPanel && chat.statusPanel.enabled && chat.statusPanel.regexPattern) {
            try {
                let pattern = chat.statusPanel.regexPattern;
                let flags = 'gs'; 

                const matchParts = pattern.match(/^\/(.*?)\/([a-z]*)$/);
                if (matchParts) {
                    pattern = matchParts[1];
                    flags = matchParts[2] || 'gs';
                    if (!flags.includes('s')) flags += 's';
                }

                const regex = new RegExp(pattern, flags);
                const match = regex.exec(chat.history[messageIndex].content);
                
                if (match) {
                    const rawStatus = match[0];
                    
                    let html = chat.statusPanel.replacePattern;
                    
                    for (let i = 1; i < match.length; i++) {
                        html = html.replace(new RegExp(`\\$${i}`, 'g'), match[i]);
                    }

                    // 更新 history 中对应的旧条目
                    if (!chat.statusPanel.history) chat.statusPanel.history = [];
                    const oldRaw = chat.history[messageIndex].statusSnapshot
                        ? chat.history[messageIndex].statusSnapshot.oldRaw || ''
                        : '';
                    const existingIndex = chat.statusPanel.history.findIndex(h => h.raw === oldRaw || h.raw === rawStatus);
                    if (existingIndex !== -1) {
                        chat.statusPanel.history[existingIndex].raw = rawStatus;
                        chat.statusPanel.history[existingIndex].html = html;
                        chat.statusPanel.history[existingIndex].timestamp = Date.now();
                    } else {
                        // 之前不是状态消息，现在编辑成了状态消息，新增一条
                        chat.statusPanel.history.unshift({
                            raw: rawStatus,
                            html: html,
                            timestamp: Date.now()
                        });
                        const storedLimit = chat.statusPanel.historyRetentionLimit;
                        const retentionLimit = Number.isSafeInteger(storedLimit) && storedLimit >= 0 ? storedLimit : 20;
                        if (retentionLimit > 0 && chat.statusPanel.history.length === retentionLimit + 1) {
                            showToast('状态栏历史已超过参考数量，可在存储分析中手动整理');
                        }
                    }

                    chat.statusPanel.currentStatusRaw = rawStatus;
                    chat.statusPanel.currentStatusHtml = html;
                    
                    chat.history[messageIndex].isStatusUpdate = true;
                    chat.history[messageIndex].statusSnapshot = window.StatusStorage
                        ? window.StatusStorage.makeSnapshot(chat, pattern, rawStatus, chat.history[messageIndex].statusSnapshot) : {
                        regex: pattern,
                        replacePattern: chat.statusPanel.replacePattern,
                        oldRaw: rawStatus
                    };
                } else {
                    // 编辑后不再匹配状态，从 history 中移除旧条目
                    if (chat.history[messageIndex].isStatusUpdate && chat.statusPanel.history) {
                        const oldRaw = chat.history[messageIndex].statusSnapshot
                            ? chat.history[messageIndex].statusSnapshot.oldRaw || ''
                            : '';
                        if (oldRaw) {
                            const removeIndex = chat.statusPanel.history.findIndex(h => h.raw === oldRaw);
                            if (removeIndex !== -1) {
                                chat.statusPanel.history.splice(removeIndex, 1);
                            }
                        }
                        // 重新计算 currentStatus 为最新的 history 条目
                        if (chat.statusPanel.history.length > 0) {
                            chat.statusPanel.currentStatusRaw = chat.statusPanel.history[0].raw;
                            chat.statusPanel.currentStatusHtml = chat.statusPanel.history[0].html;
                        } else {
                            chat.statusPanel.currentStatusRaw = '';
                            chat.statusPanel.currentStatusHtml = '';
                        }
                    }
                    chat.history[messageIndex].isStatusUpdate = false;
                    delete chat.history[messageIndex].statusSnapshot;
                }
            } catch (e) {
                console.error("编辑时解析状态栏错误:", e);
            }
        }
    }

    const saved = editType === 'group' ? await saveGroup(chat.id) : await saveCharacter(chat.id);
    if (saved === false) {
        const index = chat.history.findIndex(message => message.id === editId);
        if (index !== -1) {
            const target = chat.history[index];
            for (const key of Object.keys(target)) delete target[key];
            Object.assign(target, originalMessage);
        }
        showToast('消息保存失败，编辑内容已保留，请重试');
        return;
    }
    window.InteractiveMessages?.clearDraft(editId, editType, chat.id);
    if (currentChatType !== editType || currentChatId !== chat.id || editingMessageId !== editId) return;
    currentPage = 1;
    renderMessages(false, true);
    renderChatList();
    
    cancelMessageEdit();
}

function cancelMessageEdit() {
    window.InteractiveMessages?.closeEditor();
    editingMessageId = null;
    isRawEditMode = false; 
    const modal = document.getElementById('message-edit-modal');
    const deleteBtn = document.getElementById('debug-delete-msg-btn');
    if (deleteBtn) deleteBtn.style.display = 'none';

    const timestampInput = document.getElementById('message-edit-timestamp');
    const timestampGroup = document.getElementById('message-edit-timestamp-group');
    if (timestampInput && timestampGroup) {
        timestampInput.value = '';
        timestampGroup.style.display = 'none';
    }

    if (modal) {
        modal.classList.remove('visible');
        const title = modal.querySelector('h3');
        if (modal.dataset.originalTitle) {
            title.textContent = modal.dataset.originalTitle;
        } else {
            title.textContent = "编辑消息";
        }
    }
}

function enterMultiSelectMode(initialMessageId, mode = 'delete') {
    isInMultiSelectMode = true;
    currentMultiSelectMode = mode;
    
    chatRoomHeaderDefault.style.display = 'none';
    chatRoomHeaderSelect.style.display = 'flex';
    document.querySelector('.chat-input-wrapper').style.display = 'none';
    
    const delBtn = document.getElementById('delete-selected-btn');
    const favBtn = document.getElementById('favorite-selected-btn');
    const mergeBtn = document.getElementById('favorite-merge-btn');
    const fwdBtn = document.getElementById('forward-selected-btn');

    if (mode === 'delete') {
        multiSelectBar.classList.add('visible');
        document.getElementById('multi-select-title').textContent = '选择消息';
        if (delBtn) delBtn.style.display = '';
        if (favBtn) favBtn.style.display = 'none';
        if (mergeBtn) mergeBtn.style.display = 'none';
        if (fwdBtn) fwdBtn.style.display = 'none';
    } else if (mode === 'capture') {
        document.getElementById('capture-mode-bar').classList.add('visible');
        document.getElementById('multi-select-title').textContent = '选择截图范围';
    } else if (mode === 'favorite') {
        multiSelectBar.classList.add('visible');
        document.getElementById('multi-select-title').textContent = '选择要收藏的消息';
        if (delBtn) delBtn.style.display = 'none';
        if (fwdBtn) fwdBtn.style.display = 'none';
        if (favBtn) { favBtn.style.display = ''; favBtn.disabled = selectedMessageIds.size === 0; }
        if (mergeBtn) { mergeBtn.style.display = ''; mergeBtn.disabled = selectedMessageIds.size === 0; }
    } else if (mode === 'forward') {
        multiSelectBar.classList.add('visible');
        document.getElementById('multi-select-title').textContent = '选择要转发的消息';
        if (delBtn) delBtn.style.display = 'none';
        if (favBtn) favBtn.style.display = 'none';
        if (mergeBtn) mergeBtn.style.display = 'none';
        if (fwdBtn) { fwdBtn.style.display = ''; fwdBtn.disabled = selectedMessageIds.size === 0; }
    }
    
    chatRoomScreen.classList.add('multi-select-active');
    selectedMessageIds.clear();
    if (initialMessageId) {
        toggleMessageSelection(initialMessageId);
    }
}

function exitMultiSelectMode() {
    isInMultiSelectMode = false;
    chatRoomHeaderDefault.style.display = 'flex';
    chatRoomHeaderSelect.style.display = 'none';
    document.querySelector('.chat-input-wrapper').style.display = 'block';
    
    multiSelectBar.classList.remove('visible');
    document.getElementById('capture-mode-bar').classList.remove('visible');
    const delBtn = document.getElementById('delete-selected-btn');
    const favBtn = document.getElementById('favorite-selected-btn');
    const mergeBtn = document.getElementById('favorite-merge-btn');
    const fwdBtn = document.getElementById('forward-selected-btn');
    if (delBtn) delBtn.style.display = '';
    if (favBtn) favBtn.style.display = 'none';
    if (mergeBtn) mergeBtn.style.display = 'none';
    if (fwdBtn) fwdBtn.style.display = 'none';
    
    chatRoomScreen.classList.remove('multi-select-active');
    selectedMessageIds.forEach(id => {
        const el = messageArea.querySelector(`.message-wrapper[data-id="${id}"]`);
        if (el) el.classList.remove('multi-select-selected');
    });
    selectedMessageIds.clear();
    currentMultiSelectMode = 'delete';
}

function toggleMessageSelection(messageId) {
    const el = messageArea.querySelector(`.message-wrapper[data-id="${messageId}"]`);
    if (!el) return;
    if (selectedMessageIds.has(messageId)) {
        selectedMessageIds.delete(messageId);
        el.classList.remove('multi-select-selected');
    } else {
        selectedMessageIds.add(messageId);
        el.classList.add('multi-select-selected');
    }
    
    if (currentMultiSelectMode === 'delete') {
        selectCount.textContent = `已选择 ${selectedMessageIds.size} 项`;
        deleteSelectedBtn.disabled = selectedMessageIds.size === 0;
    } else if (currentMultiSelectMode === 'capture') {
        document.getElementById('capture-select-count').textContent = `已选择 ${selectedMessageIds.size} 项`;
    } else if (currentMultiSelectMode === 'favorite') {
        selectCount.textContent = `已选择 ${selectedMessageIds.size} 项`;
        const favBtn = document.getElementById('favorite-selected-btn');
        const mergeBtn = document.getElementById('favorite-merge-btn');
        if (favBtn) favBtn.disabled = selectedMessageIds.size === 0;
        if (mergeBtn) mergeBtn.disabled = selectedMessageIds.size === 0;
    } else if (currentMultiSelectMode === 'forward') {
        selectCount.textContent = `已选择 ${selectedMessageIds.size} 项`;
        const fwdBtn = document.getElementById('forward-selected-btn');
        if (fwdBtn) fwdBtn.disabled = selectedMessageIds.size === 0;
    }
}

async function generateCapture() {
    if (selectedMessageIds.size === 0) return showToast('请至少选择一条消息');
    
    showToast('正在生成截图，请稍候...', 3000);
    
    // 1. 获取选中的消息元素并排序
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    const sortedMessages = chat.history.filter(m => selectedMessageIds.has(m.id));
    
    // 2. 创建临时容器
    const tempContainer = document.createElement('div');
    tempContainer.style.position = 'absolute';
    tempContainer.style.top = '-9999px';
    tempContainer.style.left = '0';
    tempContainer.style.width = '400px'; // 固定宽度模拟手机
    tempContainer.style.backgroundColor = 'var(--ovo-night-surface, #f5f5f5)'; // 默认背景
    if (chat.chatBg) {
        tempContainer.style.backgroundImage = `url(${chat.chatBg})`;
        tempContainer.style.backgroundSize = 'cover';
        tempContainer.style.backgroundPosition = 'center';
    } else if (chat.theme) {
        // 应用主题背景色
        const theme = colorThemes[chat.theme] || colorThemes['white_pink'];
        // 这里简单处理，如果需要更精确的主题背景，可能需要更多逻辑
    }
    
    tempContainer.style.padding = '20px';
    tempContainer.style.display = 'flex';
    tempContainer.style.flexDirection = 'column';
    
    // 3. 克隆并处理消息元素
    // 为了保证样式正确，我们需要重新渲染这些消息，或者克隆现有的 DOM
    // 这里选择重新渲染，因为现有的 DOM 可能包含多选状态的样式
    
    // 临时借用 createMessageBubbleElement，但需要注意它依赖全局状态
    // 我们可以手动构建或者克隆现有的 DOM 并移除 .multi-select-selected 类
    
    sortedMessages.forEach(msg => {
        const originalEl = messageArea.querySelector(`.message-wrapper[data-id="${msg.id}"]`);
        if (originalEl) {
            const clone = originalEl.cloneNode(true);
            clone.classList.remove('multi-select-selected');
            clone.style.marginBottom = '15px';
            
            // 处理一些可能在截图时显示不正常的元素
            // 例如：如果是 HTML 气泡，iframe 可能无法被 html2canvas 捕获
            // 这里暂时不做特殊处理，html2canvas 对 iframe 支持有限
            
            tempContainer.appendChild(clone);
        }
    });
    
    // 添加水印
    
    
    document.body.appendChild(tempContainer);
    
    try {
        // 4. 生成截图
        const canvas = await html2canvas(tempContainer, {
            useCORS: true, // 允许跨域图片
            scale: 2, // 提高清晰度
            backgroundColor: null // 透明背景
        });
        
        const imgUrl = canvas.toDataURL('image/png');
        
        // 5. 显示结果
        const previewContainer = document.getElementById('capture-preview-container');
        previewContainer.innerHTML = '';
        const img = document.createElement('img');
        img.src = imgUrl;
        previewContainer.appendChild(img);
        
        // 设置下载按钮
        const downloadBtn = document.getElementById('download-capture-btn');
        if (downloadBtn) {
            downloadBtn.onclick = () => OvoFileDownload.saveImage(imgUrl, `uwu_chat_${new Date().getTime()}.png`);
        }

        document.getElementById('capture-result-modal').classList.add('visible');
        exitMultiSelectMode();
        
    } catch (error) {
        console.error('截图生成失败:', error);
        showToast('截图生成失败，请重试');
    } finally {
        document.body.removeChild(tempContainer);
    }
}

async function deleteSelectedMessages() {
    if (selectedMessageIds.size === 0) return;
    const deletedCount = selectedMessageIds.size;
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);

    // 收集需要一并删除的关联消息 ID（思维链 + 状态栏消息）
    const idsToDelete = new Set(selectedMessageIds);

    for (const msgId of selectedMessageIds) {
        const msgIndex = chat.history.findIndex(m => m.id === msgId);
        if (msgIndex === -1) continue;
        const msg = chat.history[msgIndex];

        // 1. 如果删除的是普通 assistant 消息，查找紧邻其前面的 isThinking 消息一并删除
        if (msg.role === 'assistant' && !msg.isThinking) {
            for (let i = msgIndex - 1; i >= 0; i--) {
                const prev = chat.history[i];
                // 找到紧邻的思维链消息（时间差在 30 秒内，属于同一轮对话）
                if (prev.isThinking && prev.role === 'assistant' && (msg.timestamp - prev.timestamp) < 30000) {
                    idsToDelete.add(prev.id);
                }
                // 遇到非 thinking 的 assistant 消息或 user 消息就停止向前搜索
                if (!prev.isThinking) break;
            }
            // 同时查找紧邻其后面的 isStatusUpdate 消息
            for (let i = msgIndex + 1; i < chat.history.length; i++) {
                const next = chat.history[i];
                if (next.isStatusUpdate && next.role === 'assistant' && (next.timestamp - msg.timestamp) < 5000) {
                    idsToDelete.add(next.id);
                }
                if (!next.isStatusUpdate && !next.isThinking) break;
            }
        }

        // 2. 如果删除的消息带有状态栏快照，清理 statusPanel.history 中对应的条目
        if (msg.isStatusUpdate && msg.statusSnapshot && chat.statusPanel && chat.statusPanel.history) {
            const msgContent = msg.content;
            chat.statusPanel.history = chat.statusPanel.history.filter(h => {
                // 通过 raw 内容匹配：如果状态栏历史的 raw 文本包含在被删消息中，则移除
                return !msgContent.includes(h.raw);
            });
            // 更新当前状态为最新的历史记录，或清空
            if (chat.statusPanel.history.length > 0) {
                chat.statusPanel.currentStatusHtml = chat.statusPanel.history[0].html;
                chat.statusPanel.currentStatusRaw = chat.statusPanel.history[0].raw;
            } else {
                chat.statusPanel.currentStatusHtml = '';
                chat.statusPanel.currentStatusRaw = '';
            }
        }
    }

    for (const id of idsToDelete) window.cancelImageGen?.(id, chat.id, currentChatType, true);
    chat.history = chat.history.filter(m => !idsToDelete.has(m.id));

    if (currentChatType === 'private') {
        recalculateChatStatus(chat);
    }

    await saveCurrentChat();
    currentPage = 1;
    renderMessages(false, true);
    renderChatList();
    exitMultiSelectMode();
    showToast(`已删除 ${deletedCount} 条消息`);
}

async function withdrawMessage(messageId) {
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat) return;

    const messageIndex = chat.history.findIndex(m => m.id === messageId);
    if (messageIndex === -1) return;

    const message = chat.history[messageIndex];
    const messageTime = message.timestamp;
    const now = Date.now();

    if (now - messageTime > 2 * 60 * 1000) {
        showToast('超过2分钟的消息无法撤回');
        return;
    }

    if (message.isNovelAiGenerating) {
        window.cancelImageGen?.(message.id, chat.id, currentChatType, true);
        message.isNovelAiGenerating = false;
    }
    message.isWithdrawn = true;

    const cleanContentMatch = message.content.match(/\[.*?的消息：([\s\S]+?)\]/);
    const cleanOriginalContent = cleanContentMatch ? cleanContentMatch[1] : message.content;
    message.originalContent = cleanOriginalContent; 

    const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;

    message.content = `[${myName} 撤回了一条消息：${cleanOriginalContent}]`;

    if (currentChatType === 'private') {
        recalculateChatStatus(chat);
    }

    await saveCurrentChat();

    currentPage = 1;
    renderMessages(false, true);
    renderChatList();
    showToast('消息已撤回');
    triggerHapticFeedback('medium');
}

function openDeleteChunkModal() {
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat || !chat.history || chat.history.length === 0) {
        showToast('当前没有聊天记录可管理');
        return;
    }
    const totalMessages = chat.history.length;
    const rangeInfo = document.getElementById('delete-chunk-range-info');
    rangeInfo.textContent = `当前聊天总消息数: ${totalMessages}`;
    
    // 计算并显示已隐藏的范围
    updateHiddenRangesInfo(chat);
    
    document.getElementById('delete-chunk-form').reset();
    document.getElementById('delete-chunk-preview-box').innerHTML = '<p style="color: var(--ovo-night-muted, #999); text-align: center; margin-top: 30px;">输入范围以预览内容</p>';
    
    document.getElementById('delete-chunk-modal').classList.add('visible');
}

function updateHiddenRangesInfo(chat) {
    const hiddenInfo = document.getElementById('delete-chunk-hidden-info');
    if (!hiddenInfo) return;

    if (!chat.history || chat.history.length === 0) {
        hiddenInfo.textContent = '';
        return;
    }

    const ranges = [];
    let start = -1;

    for (let i = 0; i < chat.history.length; i++) {
        const isHidden = chat.history[i].isContextDisabled;
        if (isHidden) {
            if (start === -1) start = i; // Start of a range
        } else {
            if (start !== -1) {
                // End of a range
                ranges.push(start === i - 1 ? `${start + 1}` : `${start + 1}-${i}`);
                start = -1;
            }
        }
    }
    // Handle case where range goes until the end
    if (start !== -1) {
        ranges.push(start === chat.history.length - 1 ? `${start + 1}` : `${start + 1}-${chat.history.length}`);
    }

    if (ranges.length > 0) {
        hiddenInfo.textContent = `当前已隐藏范围: ${ranges.join(', ')}`;
        hiddenInfo.style.display = 'block';
    } else {
        hiddenInfo.textContent = '';
        hiddenInfo.style.display = 'none';
    }
}

function generateRangePreview(chat, startIndex, endIndex) {
    const previewBox = document.getElementById('delete-chunk-preview-box');
    if (!previewBox) return;

    if (startIndex < 0 || endIndex > chat.history.length || startIndex >= endIndex) {
        previewBox.innerHTML = '<p style="color: var(--ovo-night-muted, #999); text-align: center; margin-top: 30px;">无效的范围</p>';
        return;
    }

    const messagesToPreview = chat.history.slice(startIndex, endIndex);
    const totalToPreview = messagesToPreview.length;
    let previewHtml = '';

    if (totalToPreview === 0) {
        previewBox.innerHTML = '<p style="color: var(--ovo-night-muted, #999); text-align: center; margin-top: 30px;">范围为空</p>';
        return;
    }

    const renderMsg = (msg) => {
        const contentMatch = msg.content.match(/\[.*?的消息：([\s\S]+)\]/);
        let text = contentMatch ? contentMatch[1] : msg.content;
        text = text.replace(/</g, '<').replace(/>/g, '>'); // Escape HTML
        const sender = msg.role === 'user' ? '我' : (chat.remarkName || chat.name || '对方');
        const status = msg.isContextDisabled ? ' <span style="color:red; font-size:10px;">(已隐藏)</span>' : '';
        return `<div style="margin-bottom:4px; padding-bottom:4px; border-bottom:1px solid var(--ovo-night-line, #eee);">
            <span style="font-weight:600; color:var(--ovo-night-text, #555);">${sender}</span>${status}:
            <span style="color:var(--ovo-night-text, #666);">${text.substring(0, 60)}${text.length > 60 ? '...' : ''}</span>
        </div>`;
    };

    if (totalToPreview <= 5) {
        previewHtml = messagesToPreview.map(renderMsg).join('');
    } else {
        const firstThree = messagesToPreview.slice(0, 3);
        const lastTwo = messagesToPreview.slice(-2);
        
        previewHtml = firstThree.map(renderMsg).join('') + 
                      `<div style="text-align: center; color: var(--ovo-night-muted, #999); margin: 8px 0; font-size: 10px;">... 共 ${totalToPreview} 条 ...</div>` +
                      lastTwo.map(renderMsg).join('');
    }
    
    previewBox.innerHTML = previewHtml;
}

function setupDeleteHistoryChunk() {
    const deleteChunkModal = document.getElementById('delete-chunk-modal');
    const startInput = document.getElementById('delete-range-start');
    const endInput = document.getElementById('delete-range-end');
    
    // Real-time Preview Logic
    const updatePreview = () => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (!chat) return;
        
        const s = parseInt(startInput.value);
        const e = parseInt(endInput.value);
        
        if (!isNaN(s) && !isNaN(e) && s > 0 && e >= s && e <= chat.history.length) {
            generateRangePreview(chat, s - 1, e);
        }
    };

    startInput.addEventListener('input', updatePreview);
    endInput.addEventListener('input', updatePreview);

    // Button Actions
    const btnBlock = document.getElementById('btn-block-range');
    const btnRestore = document.getElementById('btn-restore-range');
    const btnDelete = document.getElementById('btn-delete-range');
    
    const getRange = () => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        const s = parseInt(startInput.value);
        const e = parseInt(endInput.value);
        if (!chat || isNaN(s) || isNaN(e) || s <= 0 || e < s || e > chat.history.length) {
            showToast('请输入有效的起止范围');
            return null;
        }
        return { chat, startIndex: s - 1, endIndex: e, count: e - s + 1 };
    };

    if (btnBlock) {
        btnBlock.addEventListener('click', async () => {
            const range = getRange();
            if (!range) return;
            
            let changedCount = 0;
            const modifiedIds = [];
            for (let i = range.startIndex; i < range.endIndex; i++) {
                if (!range.chat.history[i].isContextDisabled) {
                    range.chat.history[i].isContextDisabled = true;
                    modifiedIds.push(range.chat.history[i].id);
                    changedCount++;
                }
            }
            
            if (changedCount > 0) {
                await saveCurrentChat();
                showToast(`已屏蔽 ${changedCount} 条消息`);
                // Update DOM in-place
                modifiedIds.forEach(id => {
                    const el = document.querySelector(`.message-wrapper[data-id="${id}"]`);
                    if (el) el.classList.add('context-disabled');
                });
                updateHiddenRangesInfo(range.chat);
                generateRangePreview(range.chat, range.startIndex, range.endIndex);
            } else {
                showToast('选中范围内没有需要屏蔽的消息');
            }
        });
    }

    if (btnRestore) {
        btnRestore.addEventListener('click', async () => {
            const range = getRange();
            if (!range) return;
            
            let changedCount = 0;
            const modifiedIds = [];
            for (let i = range.startIndex; i < range.endIndex; i++) {
                const msg = range.chat.history[i];
                // 检查是否为思维链消息 (isThinking 标记或内容以 <thinking> 开头)
                const isThinkingMsg = msg.isThinking || (msg.content && typeof msg.content === 'string' && msg.content.trim().startsWith('<thinking>'));
                
                if (msg.isContextDisabled && !isThinkingMsg) {
                    msg.isContextDisabled = false;
                    modifiedIds.push(msg.id);
                    changedCount++;
                }
            }
            
            if (changedCount > 0) {
                await saveCurrentChat();
                showToast(`已恢复 ${changedCount} 条消息`);
                // Update DOM in-place
                modifiedIds.forEach(id => {
                    const el = document.querySelector(`.message-wrapper[data-id="${id}"]`);
                    if (el) el.classList.remove('context-disabled');
                });
                updateHiddenRangesInfo(range.chat);
                generateRangePreview(range.chat, range.startIndex, range.endIndex);
            } else {
                showToast('选中范围内没有被屏蔽的消息');
            }
        });
    }

    // Delete Logic (With Confirmation)
    const confirmDeleteModal = document.getElementById('delete-chunk-confirm-modal');
    const confirmDeleteBtn = document.getElementById('confirm-delete-chunk-btn');
    const cancelDeleteBtn = document.getElementById('cancel-delete-chunk-btn');
    
    let pendingDeleteRange = null;

    if (btnDelete) {
        btnDelete.addEventListener('click', () => {
            const range = getRange();
            if (range) {
                pendingDeleteRange = range;
                confirmDeleteModal.classList.add('visible');
            }
        });
    }

    if (confirmDeleteBtn) {
        confirmDeleteBtn.addEventListener('click', async () => {
            if (!pendingDeleteRange) return;
            
            const { chat, startIndex, count } = pendingDeleteRange;

            // 清理被删除消息中关联的状态栏历史
            if (currentChatType === 'private' && chat.statusPanel && chat.statusPanel.history) {
                const deletedMsgs = chat.history.slice(startIndex, startIndex + count);
                for (const msg of deletedMsgs) {
                    if (msg.isStatusUpdate && msg.statusSnapshot) {
                        chat.statusPanel.history = chat.statusPanel.history.filter(h => !msg.content.includes(h.raw));
                    }
                }
                if (chat.statusPanel.history.length > 0) {
                    chat.statusPanel.currentStatusHtml = chat.statusPanel.history[0].html;
                    chat.statusPanel.currentStatusRaw = chat.statusPanel.history[0].raw;
                } else {
                    chat.statusPanel.currentStatusHtml = '';
                    chat.statusPanel.currentStatusRaw = '';
                }
            }

            chat.history.splice(startIndex, count);

            if (currentChatType === 'private') {
                recalculateChatStatus(chat);
            }

            await saveCurrentChat();
            confirmDeleteModal.classList.remove('visible');
            deleteChunkModal.classList.remove('visible');
            showToast(`已永久删除 ${count} 条消息`);
            
            currentPage = 1;
            renderMessages(false, true);
            renderChatList();
            
            pendingDeleteRange = null;
        });
    }

    if (cancelDeleteBtn) {
        cancelDeleteBtn.addEventListener('click', () => {
            confirmDeleteModal.classList.remove('visible');
            pendingDeleteRange = null;
        });
    }

    document.getElementById('close-delete-modal-btn').addEventListener('click', () => {
        deleteChunkModal.classList.remove('visible');
    });
}

function setChatStatus(chat, status) {
    chat.status = status;
    if (currentChatId === chat.id) {
        const statusText = document.getElementById('chat-room-status-text');
        if (statusText) statusText.textContent = status || '在线';
    }
}

function resetChatStatus(chat) {
    chat.onlineStatusResetAt = Date.now();
    setChatStatus(chat, '在线');
}

// 编辑或删除消息后，只从本次重置之后的消息恢复状态。
function recalculateChatStatus(chat) {
    if (!chat?.realName || !chat.history) return;
    const escapedName = chat.realName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const updateStatusRegex = new RegExp(`\\[${escapedName}更新状态为[：:](.*?)\\]`);
    let foundStatus = '在线'; // 默认状态

    // 倒序遍历历史记录
    for (let i = chat.history.length - 1; i >= 0; i--) {
        const msg = chat.history[i];
        // 忽略被撤回的消息
        if (msg.isWithdrawn || window.InteractiveMessages?.sourceOf(msg)) continue;
        if (chat.onlineStatusResetAt && !(msg.timestamp > chat.onlineStatusResetAt)) continue;

        const match = msg.content?.match(updateStatusRegex);
        if (match) {
            foundStatus = match[1];
            break; // 找到最近的一个状态，停止遍历
        }
    }

    setChatStatus(chat, foundStatus);
}

// 快捷插入文本功能
window.insertFormatText = function(textareaId, type) {
    const textarea = document.getElementById(textareaId);
    if (!textarea) return;
    
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    
    // 确定发送者身份名称
    let senderName = chat ? (chat.remarkName || chat.name || '角色') : '角色';
    
    // 如果是在新增消息面板，判断选择了谁
    const senderRoleRadio = document.querySelector('input[name="insert-sender-role"]:checked');
    if (textareaId === 'insert-message-textarea' && senderRoleRadio && senderRoleRadio.value === 'user') {
        senderName = (currentChatType === 'private') ? (chat.myName || '我') : (chat.me ? chat.me.nickname : '我');
    } else if (textareaId === 'message-edit-textarea') {
        // 如果是普通编辑面板，尝试从已有消息推断角色名，或者直接用默认角色名
        const currentMessageIndex = chat.history.findIndex(m => m.id === editingMessageId);
        if (currentMessageIndex !== -1) {
            const msg = chat.history[currentMessageIndex];
            if (msg.role === 'user') {
                senderName = (currentChatType === 'private') ? (chat.myName || '我') : (chat.me ? chat.me.nickname : '我');
            }
        }
    }

    // 提取当前输入框中已有的话（如果本身有带[]的前缀，就把前缀清理掉提取纯文本）
    let currentText = textarea.value.trim();
    if (currentText.match(/^\[.*?：([\s\S]*)\]$/)) {
        currentText = currentText.match(/^\[.*?：([\s\S]*)\]$/)[1].trim();
    } else if (currentText.match(/^\[(.*?)\]$/)) {
        // 对于有些没冒号但带括号的特殊情况
        currentText = currentText.match(/^\[(.*?)\]$/)[1].trim();
    }
    
    let template = '';
    let newCursorPos = -1;
    
    switch(type) {
        case 'voice':
            template = `[${senderName}的语音：${currentText}]`;
            newCursorPos = template.length - 1; // 光标留在 ] 前
            break;
        case 'quote':
            // 引用的话，原本的话当做回复内容，引用的内容需要用户去填
            template = `[${senderName}引用“”并回复：${currentText}]`;
            // 光标留在第一个 ” 里
            newCursorPos = template.indexOf('”');
            break;
        case 'visual':
            template = `[${senderName}发来的照片/视频：${currentText}]`;
            newCursorPos = template.length - 1;
            break;
    }
    
    if (template) {
        textarea.value = template;
        textarea.focus();
        if (newCursorPos !== -1) {
            textarea.setSelectionRange(newCursorPos, newCursorPos);
        }
    }
};

// 在当前编辑的消息下方插入新消息
function insertMessageBelow() {
    if (!editingMessageId) {
        showToast('无法获取当前编辑的消息');
        return;
    }

    // 显示自定义插入消息弹窗
    const insertModal = document.getElementById('insert-message-modal');
    const insertTextarea = document.getElementById('insert-message-textarea');
    
    if (!insertModal || !insertTextarea) {
        showToast('弹窗元素不存在，请刷新页面');
        return;
    }
    
    insertTextarea.value = '';
    
    // 初始化选择发送者的radio
    const currentMessageIndex = ((currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId))?.history.findIndex(m => m.id === editingMessageId);
    if (currentMessageIndex !== undefined && currentMessageIndex !== -1) {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        const currentMessage = chat.history[currentMessageIndex];
        const isCharMessage = currentMessage.role === 'char' || currentMessage.role === 'assistant';
        if (isCharMessage) {
            document.getElementById('insert-sender-char').checked = true;
        } else {
            document.getElementById('insert-sender-me').checked = true;
        }
    }
    
    insertModal.classList.add('visible');
    insertTextarea.focus();
}

// 确认插入新消息
async function confirmInsertMessage() {
    let newContent = document.getElementById('insert-message-textarea').value.trim();
    if (!newContent) {
        showToast('请输入消息内容');
        return;
    }

    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat) {
        showToast('无法获取聊天数据');
        return;
    }

    const currentMessageIndex = chat.history.findIndex(m => m.id === editingMessageId);
    if (currentMessageIndex === -1) {
        showToast('找不到当前消息');
        return;
    }

    const currentMessage = chat.history[currentMessageIndex];
    
    // 计算新消息的时间戳
    let newTimestamp;
    if (currentMessageIndex < chat.history.length - 1) {
        const nextMessage = chat.history[currentMessageIndex + 1];
        // 在当前消息和下一条消息之间插入（取中间时间）
        newTimestamp = Math.floor((currentMessage.timestamp + nextMessage.timestamp) / 2);
    } else {
        // 如果当前消息是最后一条，则在其后1分钟
        newTimestamp = currentMessage.timestamp + 60000;
    }

    // 获取选择的发送者身份
    const senderRole = document.querySelector('input[name="insert-sender-role"]:checked').value;
    const isCharMessage = senderRole === 'char';
    const myName = (currentChatType === 'private') ? (chat.myName || '我') : (chat.me ? chat.me.nickname : '我');
    const senderName = isCharMessage ? (chat.name || '角色') : myName;

    // 如果文本本身已经被 [] 包裹了(如用户使用了插入语音/引用格式), 就直接使用它，不再重复包裹
    // 但如果它是以 [xxx发送的xxx：开头这种特定格式就不重复包，否则还是包一下普通的
    let messageContent = newContent;
    if (!newContent.match(/^\[.*?\]$/)) {
        messageContent = `[${senderName}的消息：${newContent}]`;
    }

    const newMessage = {
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
        content: messageContent,
        parts: [{type: 'text', text: messageContent}],
        timestamp: newTimestamp,
        role: isCharMessage ? 'assistant' : 'user',
        senderId: isCharMessage ? (currentMessage.senderId || chat.id) : 'user_me'
    };

    try { window.InteractiveMessages?.apply(newMessage, newContent); }
    catch (error) { showToast(error.message); return; }

    // 插入新消息到数组
    chat.history.splice(currentMessageIndex + 1, 0, newMessage);

    // 保存数据
    if (currentChatType === 'private') {
        recalculateChatStatus(chat);
    }

    await saveCurrentChat();
    currentPage = 1;
    renderMessages(false, true);
    renderChatList();

    // 关闭插入弹窗和编辑弹窗
    document.getElementById('insert-message-modal').classList.remove('visible');
    cancelMessageEdit();
    
    showToast('新消息已插入');
}

// 打开转发选择目标弹窗
function openForwardModal() {
    if (selectedMessageIds.size === 0) {
        showToast('请至少选择一条要转发的消息');
        return;
    }

    const modal = document.getElementById('forward-message-modal');
    const targetList = document.getElementById('forward-target-list');
    const searchInput = document.getElementById('forward-search-input');
    if (!modal || !targetList) return;

    // 获取所有联系人(角色)和群聊
    let allTargets = [];
    db.characters.forEach(c => {
        allTargets.push({
            id: c.id,
            type: 'private',
            name: c.remarkName || c.realName || c.name,
            avatar: c.avatar || 'https://i.postimg.cc/Y96LPskq/o-o-2.jpg'
        });
    });
    db.groups.forEach(g => {
        allTargets.push({
            id: g.id,
            type: 'group',
            name: g.name,
            avatar: g.avatar || 'https://i.postimg.cc/mDMBh2R8/group-default.png'
        });
    });

    // 渲染列表函数
    const renderList = (targets) => {
        targetList.innerHTML = '';
        if (targets.length === 0) {
            targetList.innerHTML = '<div style="text-align: center; color: var(--ovo-night-muted, #999); padding: 20px;">没有找到联系人</div>';
            return;
        }

        targets.forEach(target => {
            const li = document.createElement('li');
            li.style.display = 'flex';
            li.style.alignItems = 'center';
            li.style.padding = '10px';
            li.style.borderBottom = '1px solid #f0f0f0';
            li.style.cursor = 'pointer';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = `${target.type}:${target.id}`;
            checkbox.className = 'forward-target-checkbox';
            checkbox.style.marginRight = '10px';
            checkbox.style.width = '18px';
            checkbox.style.height = '18px';

            const avatar = document.createElement('img');
            avatar.src = target.avatar;
            avatar.className = 'squircle';
            avatar.style.width = '40px';
            avatar.style.height = '40px';
            avatar.style.marginRight = '10px';
            avatar.style.objectFit = 'cover';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = target.name;
            nameSpan.style.flex = '1';
            nameSpan.style.fontSize = '14px';
            nameSpan.style.fontWeight = '500';

            li.appendChild(checkbox);
            li.appendChild(avatar);
            li.appendChild(nameSpan);

            // 点击整行触发选中
            li.addEventListener('click', (e) => {
                if (e.target !== checkbox) {
                    checkbox.checked = !checkbox.checked;
                }
            });

            targetList.appendChild(li);
        });
    };

    renderList(allTargets);

    // 搜索功能
    if (searchInput) {
        searchInput.value = '';
        searchInput.oninput = () => {
            const keyword = searchInput.value.toLowerCase();
            const filtered = allTargets.filter(t => t.name.toLowerCase().includes(keyword));
            renderList(filtered);
        };
    }

    modal.classList.add('visible');

    // 绑定确认/取消按钮
    document.getElementById('confirm-forward-btn').onclick = confirmForwardMessages;
    document.getElementById('cancel-forward-btn').onclick = () => modal.classList.remove('visible');
}

// 确认转发消息
async function confirmForwardMessages() {
    const checkboxes = document.querySelectorAll('.forward-target-checkbox:checked');
    if (checkboxes.length === 0) {
        showToast('请至少选择一个转发目标');
        return;
    }

    // 获取当前聊天中选中的消息
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat || !chat.history) return;

    // 按时间顺序获取选中的消息内容
    const messagesToForward = chat.history
        .filter(m => selectedMessageIds.has(m.id))
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    let forwardCount = 0;

    // 遍历选中的接收目标
    for (const cb of checkboxes) {
        const [targetType, targetId] = cb.value.split(':');
        const targetChat = (targetType === 'private') ? db.characters.find(c => c.id === targetId) : db.groups.find(g => g.id === targetId);
        
        if (!targetChat) continue;
        if (!targetChat.history) targetChat.history = [];

        // 获取用户在这个聊天里的名字
        const myName = (targetType === 'private') ? (targetChat.myName || '我') : (targetChat.me ? targetChat.me.nickname : '我');

        // 转发每条消息
        for (let i = 0; i < messagesToForward.length; i++) {
            const originalMsg = messagesToForward[i];
            let cleanText = '';

            // 提取纯文本内容，去掉原本的 [xxx的消息：...] 等
            if (typeof originalMsg.content === 'string') {
                const match = originalMsg.content.match(/^\[.*?：([\s\S]*?)\]$/);
                if (match && match[1]) {
                    cleanText = match[1].trim();
                } else {
                    // 如果不是标准格式，直接取原内容但需要稍微清理可能的括号
                    cleanText = originalMsg.content.replace(/^\[(.*?)\]$/, '$1').trim();
                }
            } else if (originalMsg.parts && originalMsg.parts.length > 0) {
                // 如果是复合消息(通常新版不会，但以防万一)
                cleanText = originalMsg.parts.map(p => p.text || '').join('');
                const match = cleanText.match(/^\[.*?：([\s\S]*?)\]$/);
                if (match && match[1]) cleanText = match[1].trim();
            }

            if (!cleanText) cleanText = "不支持转发的消息格式";

            const newContent = `[${myName}的消息：${cleanText}]`;
            
            // 为了保证时间戳递增，在当前时间基础上微加偏移
            const newTimestamp = Date.now() + i;

            const newMessage = {
                id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                role: 'user', // 转成用户发出的
                content: newContent,
                parts: [{type: 'text', text: newContent}],
                timestamp: newTimestamp,
                senderId: 'user_me'
            };

            if (window.InteractiveMessages?.sourceOf(originalMsg)) {
                window.InteractiveMessages.apply(newMessage, originalMsg.parts[0].text, 'html');
                // Forward templates, not private interaction progress.
                newMessage.interactive.resources = JSON.parse(JSON.stringify(originalMsg.interactive?.resources || {}));
            }

            if (window.OvoLinks?.valid(originalMsg)) newMessage.shareLink = structuredClone(originalMsg.shareLink);
            if (originalMsg.veo && !originalMsg.isWithdrawn) window.OvoVeo?.forward(originalMsg, newMessage, myName);
            targetChat.history.push(newMessage);
        }
        if (messagesToForward.some(message => message.veo || message.shareLink)) {
            await (targetType === 'private' ? saveCharacter(targetChat.id) : saveGroup(targetChat.id));
        }

        // 如果是私聊，更新一下状态
        if (targetType === 'private' && typeof recalculateChatStatus === 'function') {
            recalculateChatStatus(targetChat);
        }

        forwardCount++;
    }

    await saveCurrentChat();
    
    // 更新外层聊天列表显示
    if (typeof renderChatList === 'function') {
        renderChatList();
    }

    // 关闭弹窗和多选模式
    document.getElementById('forward-message-modal').classList.remove('visible');
    exitMultiSelectMode();

    showToast(`已成功转发 ${messagesToForward.length} 条消息给 ${forwardCount} 个联系人`);
}

// 供外部调用
window.openForwardModal = openForwardModal;
