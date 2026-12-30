// 任务只存在于当前网页。消息里只保存进度、结果和已隐藏敏感信息的错误。
const chatImageJobs = new Map();
const pendingImageDeletes = new WeakSet();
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

// 气泡构建时会调用此入口，等本次渲染把卡片放进消息区后再附上操作。
function attachSubjectChoice(message, chat) {
    if (currentChatId !== chat.id || currentChatType !== 'private' || !message.imageNeedsSubject) return;
    const wrapper = document.querySelector('#message-area .message-wrapper[data-id="' + CSS.escape(message.id) + '"]');
    const card = wrapper?.querySelector('.pv-card');
    if (!card || wrapper.querySelector('.ovo-image-choose')) return;
    const box = document.createElement('div');
    box.className = 'ovo-image-status';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ovo-image-choose';
    button.textContent = '请选择出镜人物';
    button.onclick = event => {
        event.stopPropagation();
        window.openChatImageStudio({ chat, message, trigger: button });
    };
    card.replaceWith(box);
    box.append(card, button);
}

window.recoverChatImage = function(message, chat, type) {
    if (type === 'private' && message.imageNeedsSubject && !message.isWithdrawn && !message.novelAiImageUrl) {
        queueMicrotask(() => attachSubjectChoice(message, chat));
    }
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
    if (type === 'private' && (chat.imageFaceLock?.enabled || chat.userImageFaceLock?.enabled)) {
        const lock = window.OvoFaceLock;
        const parsed = lock.parsePrompt(imagePromptText(description));
        const count = lock.subjects(parsed.subject).length;
        const refs = lock.enabledReferences(chat, parsed.subject);
        if (parsed.prompt && (lock.uncertain(parsed) || refs.length !== count || refs.some(ref => !ref.referenceImage) ||
            (count && !getImageProviderOrder().some(engine =>
                isImageProviderConfigured(engine) && lock.compatible(chat, engine, count))))) {
            message.imageNeedsSubject = true;
            void saveImageGenerationChat(chat.id, type);
            return;
        }
    }
    window._scheduleBackgroundNaiGen(message.id, chat.id, type, description);
};

function imagePromptText(description) {
    return description.match(/\{\{([\s\S]*)\}\}/)?.[1] ?? description;
}

function chatImageDescription(msg) {
    const text = String(msg?.content || '').trim();
    return text.match(/^\[.*?[：:]([\s\S]*)\]$/)?.[1] ?? text.replace(/^\[([\s\S]*)\]$/, '$1');
}

function chatImageDraft(msg, metadata) {
    const parsed = window.OvoFaceLock.parsePrompt(imagePromptText(chatImageDescription(msg)));
    const saved = metadata?.studio;
    const known = metadata?.faceLock ? metadata.faceLock.subject || 'self' : '';
    return {
        prompt: saved?.prompt ?? parsed.prompt,
        subject: saved?.subject || (window.OvoFaceLock.uncertain(parsed) ? known : parsed.subject),
        aspect: saved?.aspect || 'auto', layout: saved?.layout || 'auto', service: saved?.service || ''
    };
}

async function chatImagePreview(result, signal) {
    if (db.autoCompressImage !== false && result.imageUrl.startsWith('data:image/') && !result.imageUrl.startsWith('data:image/gif')) {
        try {
            const blob = await (await fetch(result.imageUrl, { signal })).blob();
            return await compressImage(blob, { quality: 0.85, maxWidth: 1080, maxHeight: 1920 }) || result.imageUrl;
        } catch { /* 保留已校验的原图 */ }
    }
    return result.imageUrl;
}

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
    delete msg.imageNeedsSubject;
    delete msg.imageErrorProvider;
    delete msg.imageErrorBeforeSubmit;
}

function chatImageIndex(message) {
    const index = message._currentImageIndex;
    const versions = message._imageVersions;
    return Number.isInteger(index) && versions?.[index]?.imageUrl ? index : versions?.length || 0;
}

function currentChatImage(message) {
    return message._imageVersions?.[chatImageIndex(message)]?.imageUrl || message.novelAiImageUrl;
}

// 创作面板沿用聊天队列，但只把结果交给预览。选择发送或应用之前不动聊天记录。
function generateStudioImage(chat, message, plan, studio, signal, onStart) {
    return new Promise((resolve, reject) => {
        const stop = () => {
            const index = _naiAutoGenQueue.indexOf(run);
            if (index !== -1) _naiAutoGenQueue.splice(index, 1);
            reject(signal.reason);
        };
        async function run() {
            signal.removeEventListener('abort', stop);
            try {
                if (signal.aborted) throw signal.reason;
                onStart();
                const prompt = [studio.prompt, plan.instruction].filter(Boolean).join('\n');
                const result = await generateImageDispatch(prompt, signal, plan.attempts, {
                    path: '私聊 › 图片创作', chat, messageId: message?.id
                });
                const preview = await chatImagePreview(result, signal);
                if (signal.aborted) throw signal.reason;
                resolve({ result: { ...result, studio }, preview });
            } catch (error) { reject(error); }
        }
        signal.addEventListener('abort', stop, { once: true });
        _naiAutoGenQueue.push(run);
        _naiAutoGenProcess();
    });
}

async function applyStudioImage(chat, target, { result, preview }) {
    if (currentChatType !== 'private' || currentChatId !== chat.id || imageChat(chat.id, 'private') !== chat) {
        throw new Error('聊天已切换，请先保存图片。');
    }
    if (target && (!chat.history.includes(target) || target.isWithdrawn || target.isNovelAiGenerating || pendingImageDeletes.has(target))) {
        throw new Error('原消息已变化，请先保存图片。');
    }
    const timestamp = Date.now();
    const content = '[' + (chat.myName || '图片') + '发来的照片/视频：' + result.studio.prompt + ']';
    const msg = target || { role: 'user', id: 'msg_' + timestamp, content, parts: [{ type: 'text', text: content }], timestamp };
    // 对原图的编辑只更新版本资料，聊天文字和已发送给模型的描述不变。
    const changed = { ...msg, _imageVersions: msg._imageVersions?.slice() };
    recordGeneratedImage(changed, result, preview);
    changed.imageAutoChecked = true;
    const keys = ['_imageVersions', '_currentImageIndex', 'novelAiImageUrl', 'imageGenerationMeta', 'imageNeedsSubject',
        'imageAutoChecked', 'novelAiError', 'imageErrorProvider', 'imageErrorBeforeSubmit'];
    const original = { ...msg };
    const copyFields = source => {
        for (const key of keys) {
            if (source[key] === undefined) delete msg[key];
            else msg[key] = source[key];
        }
    };
    copyFields(changed);
    let saved = false;
    try {
        if (!target) {
            chat.history ||= [];
            chat.history.push(msg);
            addMessageBubble(msg, chat.id, 'private');
        }
        saved = await saveImageGenerationChat(chat.id, 'private') !== false;
    } finally {
        if (!saved) {
            if (target) copyFields(original);
            else {
                const index = chat.history.indexOf(msg);
                if (index !== -1) chat.history.splice(index, 1);
                refreshImageChat(chat.id, 'private');
            }
        }
    }
    if (!saved) throw new Error('聊天保存失败，图片仍在预览里，请先保存到设备。');
    if (target) updateChatImageBubble(msg, chat.id, 'private');
    if (typeof renderChatList === 'function') renderChatList();
}

async function deleteChatImageVersion(chat, type, message, index, displayedUrl) {
    // 预览打开后消息可能被撤回、替换或重新生成。只删除仍在看的那一版。
    if (imageChat(chat.id, type) !== chat || !chat.history.includes(message) || message.isWithdrawn ||
        !message.novelAiImageUrl || message.isNovelAiGenerating || pendingImageDeletes.has(message) ||
        chatImageIndex(message) !== index || currentChatImage(message) !== displayedUrl) return false;

    const versions = (message._imageVersions || []).slice();
    const lastImage = versions.length === 0;
    const changes = {};
    if (index < versions.length) {
        versions.splice(index, 1);
    } else if (versions.length) {
        // 最新一版单独存放，上一版的预览图、下载原图和生成信息要一起接替。
        const previous = versions.pop();
        if (!previous?.imageUrl) return false;
        changes.novelAiImageUrl = previous.imageUrl;
        changes.imageGenerationMeta = previous.metadata;
    } else {
        // 删完只保留原消息和描述，避免旧消息被当成待自动生图的新消息。
        changes.novelAiImageUrl = changes.imageGenerationMeta = undefined;
        changes.novelAiError = changes.imageErrorProvider = changes.imageErrorBeforeSubmit = undefined;
        changes.imageAutoChecked = true;
    }
    changes._imageVersions = versions.length ? versions : undefined;
    changes._currentImageIndex = lastImage ? undefined : Math.min(index, versions.length);

    const original = {};
    for (const key of Object.keys(changes)) {
        if (Object.hasOwn(message, key)) original[key] = message[key];
        if (changes[key] === undefined) delete message[key];
        else message[key] = changes[key];
    }
    pendingImageDeletes.add(message);
    try {
        if (await saveImageGenerationChat(chat.id, type) !== false) return true;
    } catch {
        // 保存失败时仅回退生图字段，保留同时写入的其他消息内容。
    } finally {
        pendingImageDeletes.delete(message);
    }
    for (const key of Object.keys(changes)) delete message[key];
    Object.assign(message, original);
    return false;
}

window._scheduleBackgroundNaiGen = function(msgId, chatId, chatType, pvContent, replacement) {
    const key = imageJobKey(msgId, chatId, chatType);
    const chat = imageChat(chatId, chatType);
    const msg = chat?.history.find(m => m.id === msgId);
    if (!msg || msg.isWithdrawn || pendingImageDeletes.has(msg)) return false;
    if (chatImageJobs.has(key)) {
        showToast('这张图正在排队或生成中，请勿重复提交');
        return false;
    }
    const original = msg.content;
    const raw = imagePromptText(pvContent);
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
            const preview = await chatImagePreview(result, controller.signal);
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
    if (!msg || pendingImageDeletes.has(msg)) return;

    const versionsCount = (msg._imageVersions ? msg._imageVersions.length : 0) + 1;
    if (versionsCount <= 1) return;

    let currentIdx = chatImageIndex(msg);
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
    const description = editedPrompt ?? photo?.[2] ?? chatImageDescription(msg);
    const sender = photo?.[1] || (msg.role === 'user' ? chat.myName || chat.me?.nickname :
        type === 'private' ? chat.realName || chat.remarkName || chat.name :
        chat.members?.find(m => m.id === msg.senderId)?.groupNickname);
    const replacement = photo && !editedPrompt ? null : '[' + (sender || '图片') + '发来的照片/视频：' + description + ']';
    const accepted = window._scheduleBackgroundNaiGen(id, chatId, type, description.trim(), replacement);
    refreshImageChat(chatId, type);
    return accepted;
};
