// 任务只存在于当前网页。消息里只保存进度、结果和已隐藏敏感信息的错误。
const chatImageJobs = new Map();
const imageJobKey = (id, chatId, type) => JSON.stringify([type, chatId, id]);
const imageChat = (chatId, type) => (type === 'private' ? db.characters : db.groups).find(c => c.id === chatId);

function saveImageGenerationChat(chatId, chatType) {
    if (chatType === 'group' && typeof saveGroup === 'function') return saveGroup(chatId);
    if (chatType === 'private' && typeof saveCharacter === 'function') return saveCharacter(chatId);
    if (typeof saveData === 'function') return saveData();
    return Promise.resolve();
}

function refreshImageChat(chatId, type) {
    if (window.currentChatId === chatId && window.currentChatType === type) renderMessages(false, false);
}

function imageFailure(msg, chat, error, provider, preflight = false) {
    msg.isNovelAiGenerating = false;
    msg.novelAiError = safeImageError(error);
    msg.imageErrorProvider = error?.imageProvider || provider || '';
    msg.imageErrorBeforeSubmit = preflight || !!error?.preflight;
    window.showImageFailure?.(msg.novelAiError, { chat, provider: msg.imageErrorProvider, preflight: msg.imageErrorBeforeSubmit });
}

window.recoverChatImage = function(message, chat, type) {
    if (!message.isNovelAiGenerating || chatImageJobs.has(imageJobKey(message.id, chat.id, type))) return;
    imageFailure(message, chat, '上次生图等待已中断，未自动重试。请到生图站确认是否已出图。', message.imageErrorProvider);
    void saveImageGenerationChat(chat.id, type);
};

// 只在新消息进入聊天记录时判断一次，翻页、重绘、切回聊天均不收费。
window.autoChatImage = function(message, chat, type) {
    if (!chat || !message.id || !['assistant', 'char'].includes(message.role) || message.isWithdrawn ||
        message.isThinking || message.hiddenFromDisplay || message.isNovelAiGenerating || message.novelAiError ||
        message.novelAiImageUrl || message.imageAutoChecked || message.type === 'scene_reply' ||
        !chat.history.includes(message)) return;
    const match = String(message.content || '').trim().match(/^\[[^\]\n]*?发来的照片\/视频[：:]([\s\S]*)\]$/);
    if (!match) return;
    message.imageAutoChecked = true;
    const description = match[1].trim();
    if (type === 'private' && chat.useRealGallery && chat.gallery?.some(entry => entry.name === description)) return;
    if (!getImageProviderOrder().some(isImageProviderConfigured)) return;
    window._scheduleBackgroundNaiGen(message.id, chat.id, type, description);
};

function recordGeneratedImage(msg, result, preview, replacement) {
    if (msg.novelAiImageUrl) {
        const versions = msg._imageVersions ||= [];
        if (versions.at(-1)?.imageUrl !== msg.novelAiImageUrl) {
            versions.push({ imageUrl: msg.novelAiImageUrl, savedAt: Date.now(), metadata: msg.imageGenerationMeta || null });
        }
    }
    if (replacement) {
        msg.content = replacement;
        if (msg.parts?.[0]?.type === 'text') msg.parts[0].text = replacement;
    }
    const { imageUrl, images, originalImageUrl, ...metadata } = result;
    const original = originalImageUrl || imageUrl;
    msg.novelAiImageUrl = preview;
    msg.imageGenerationMeta = { ...metadata, faceLock: result.faceLock || null, generatedAt: Date.now() };
    if (original !== preview) msg.imageGenerationMeta.originalImageUrl = original;
    msg._currentImageIndex = msg._imageVersions?.length || 0;
    msg.novelAiError = null;
    delete msg.imageErrorProvider;
    delete msg.imageErrorBeforeSubmit;
}

window._scheduleBackgroundNaiGen = function(msgId, chatId, chatType, pvContent, replacement) {
    const key = imageJobKey(msgId, chatId, chatType);
    const chat = imageChat(chatId, chatType);
    const msg = chat?.history.find(m => m.id === msgId);
    if (!msg || msg.isWithdrawn) return false;
    if (chatImageJobs.has(key)) {
        showToast('这张图正在排队或生成中，请勿重复提交');
        return false;
    }
    const original = msg.content;
    const raw = pvContent.match(/\{\{([\s\S]*)\}\}/)?.[1] ?? pvContent;
    const parsed = window.OvoFaceLock?.parsePrompt(raw, chatType === 'private');
    const prompt = (parsed?.prompt ?? raw).trim();
    const character = window.OvoFaceLock?.messageCharacter(chat, chatType, msg);
    const attempts = window.OvoFaceLock?.captureAttempts(character, parsed?.subject);
    const provider = attempts?.map(a => IMAGE_PROVIDERS[a.provider].label).join(' / ');
    if (!prompt || !getImageProviderOrder().some(isImageProviderConfigured)) {
        imageFailure(msg, chat, !prompt ? '画面描述为空，请先填写描述' : '请先开启并保存可用的生图服务', provider, true);
        void saveImageGenerationChat(chatId, chatType);
        return false;
    }
    const controller = new AbortController();
    const job = { controller, started: false };
    const current = () => imageChat(chatId, chatType)?.history.find(m => m.id === msgId);
    const valid = () => {
        const item = current();
        return chatImageJobs.get(key) === job && item && !item.isWithdrawn && item.content === original && !controller.signal.aborted;
    };
    msg.novelAiError = null;
    delete msg.imageErrorBeforeSubmit;
    msg.imageErrorProvider = provider;
    msg.isNovelAiGenerating = true;
    chatImageJobs.set(key, job);
    void saveImageGenerationChat(chatId, chatType);
    job.run = async () => {
        job.started = true;
        let generated = false;
        try {
            if (!valid()) return;
            const result = await generateImageDispatch(prompt, controller.signal, attempts, { path: replacement ? '聊天 › 重新生图' : '聊天 › 生成图片', chat, messageId: msgId });
            if (!valid()) return;
            let preview = result.imageUrl;
            if (db.autoCompressImage !== false && preview.startsWith('data:image/') && !preview.startsWith('data:image/gif')) {
                try {
                    const blob = await (await fetch(preview, { signal: controller.signal })).blob();
                    preview = await compressImage(blob, { quality: 0.85, maxWidth: 1080, maxHeight: 1920 }) || result.imageUrl;
                } catch { /* 保留已校验的原图 */ }
            }
            if (!valid()) return;
            recordGeneratedImage(current(), result, preview, replacement);
            generated = true;
            if (result.temporary) window.showImageFailure?.('生图站只返回了临时链接，网页无法下载原图。', {
                title: '图片可能会过期', chat, notice: '请尽快打开图片并另存。'
            });
        } catch (error) {
            if (valid()) imageFailure(current(), chat, error, provider);
        } finally {
            if (chatImageJobs.get(key) === job) {
                chatImageJobs.delete(key);
                const item = current();
                if (item) {
                    item.isNovelAiGenerating = false;
                    const saving = Promise.resolve(saveImageGenerationChat(chatId, chatType)).catch(() => false);
                    refreshImageChat(chatId, chatType);
                    if (await saving === false && generated) {
                        window.showImageFailure?.('当前图片尚未保存到本机，刷新可能丢失。', {
                            title: '图片保存失败', chat, notice: '请立即下载原图，并检查设备存储空间。'
                        });
                    }
                }
            }
        }
    };
    _naiAutoGenQueue.push(job.run);
    _naiAutoGenProcess();
    return true;
};

window.switchImageVersion = function(msgId, dir, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    if (typeof currentChatId === 'undefined' || typeof currentChatType === 'undefined') return;
    const chat = currentChatType === 'private' ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat || !chat.history) return;
    const msg = chat.history.find(m => m.id === msgId);
    if (!msg) return;

    const versionsCount = (msg._imageVersions ? msg._imageVersions.length : 0) + 1;
    if (versionsCount <= 1) return;

    let currentIdx = msg._currentImageIndex !== undefined ? msg._currentImageIndex : versionsCount - 1;
    currentIdx += dir;
    if (currentIdx < 0) currentIdx = versionsCount - 1;
    if (currentIdx >= versionsCount) currentIdx = 0;

    msg._currentImageIndex = currentIdx;
    
    saveImageGenerationChat(currentChatId, currentChatType);
    if (typeof renderMessages === 'function') renderMessages(false, false);
};

window.cancelImageGen = function(id, chatId = currentChatId, type = currentChatType, removed = false) {
    const key = imageJobKey(id, chatId, type);
    const job = chatImageJobs.get(key);
    if (!job) return;
    chatImageJobs.delete(key);
    const index = _naiAutoGenQueue.indexOf(job.run);
    if (index !== -1) _naiAutoGenQueue.splice(index, 1);
    job.controller.abort();
    const message = imageChat(chatId, type)?.history.find(m => m.id === id);
    if (!removed && message) {
        message.isNovelAiGenerating = false;
        delete message.imageErrorProvider;
        void saveImageGenerationChat(chatId, type);
        refreshImageChat(chatId, type);
        showToast(job.started ? '已取消等待，生图站可能仍在处理' : '已取消排队');
    }
};

window.retryImageGen = function(id, chatId, type, editedPrompt) {
    const chat = imageChat(chatId, type);
    const msg = chat?.history.find(m => m.id === id);
    if (!msg || msg.isWithdrawn) return false;
    const text = String(msg.content || '').trim();
    const photo = text.match(/^\[([^\]\n]*?)发来的照片\/视频[：:]([\s\S]*)\]$/);
    const description = editedPrompt ?? photo?.[2] ?? text.match(/^\[.*?[：:]([\s\S]*)\]$/)?.[1] ?? text.replace(/^\[([\s\S]*)\]$/, '$1');
    const sender = photo?.[1] || (msg.role === 'user' ? chat.myName || chat.me?.nickname :
        type === 'private' ? chat.realName || chat.remarkName || chat.name :
        chat.members?.find(m => m.id === msg.senderId)?.groupNickname);
    const replacement = photo && !editedPrompt ? null : '[' + (sender || '图片') + '发来的照片/视频：' + description + ']';
    const accepted = window._scheduleBackgroundNaiGen(id, chatId, type, description.trim(), replacement);
    refreshImageChat(chatId, type);
    return accepted;
};
