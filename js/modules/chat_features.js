// --- 聊天辅助功能模块 ---

// 私聊的三个入口共用一个草稿。临时照片只留在本次打开的窗口里。
window.openChatImageStudio = function({ chat = imageChat(currentChatId, 'private'), message, trigger, closeViewer } = {}) {
    const dialog = document.getElementById('chat-image-studio');
    if (!dialog || dialog.open || dialog.dataset.busy || currentChatType !== 'private' || !chat || chat.id !== currentChatId) return;
    if (message && (!chat.history.includes(message) || message.isWithdrawn || message.isNovelAiGenerating)) {
        showToast('消息已变化或正在生图，请稍后再试');
        return;
    }
    const target = message && (message.novelAiImageUrl || /^\[.*?发来的照片\/视频[：:]/.test(message.content)) ? message : null;
    const displayed = target && currentChatImage(target);
    const oldVersion = target?._imageVersions?.[chatImageIndex(target)];
    const metadata = oldVersion ? oldVersion.metadata : target?.imageGenerationMeta;
    const face = window.OvoFaceLock;
    const draft = chatImageDraft(target, metadata);
    if (message && !target) draft.prompt = chatImageDescription(message);
    draft.images = Object.fromEntries(face.enabledReferences(chat, 'both').map(item => [item.subject, item.referenceImage]));
    const id = key => dialog.querySelector('#studio-' + key);
    const scroll = dialog.querySelector('.studio-scroll');
    const fields = id('fields'), prompt = id('prompt'), service = id('provider'), feedback = id('feedback');
    const labels = { self: '角色锁脸', user: '本人锁脸', both: '双人锁脸', other: '自由创作，不使用人物参考' };
    const events = new AbortController();
    const listen = (el, type, func, capture = false) => el?.addEventListener(type, func, { signal: events.signal, capture });
    let selection, processing = false, task = null, started = false, saving = false, applied = false;
    let output = null, preview = false, previousScroll = 0, fileOverlay;
    const current = () => dialog.open && !events.signal.aborted;
    const tell = (text = '', alert = false) => {
        feedback.textContent = text;
        feedback.dataset.alert = String(alert);
    };
    function refresh() {
        const waiting = !!task;
        fields.disabled = processing || waiting || saving;
        fields.hidden = preview;
        id('preview').hidden = !preview;
        id('generate').hidden = preview || waiting;
        id('return').hidden = preview || !output || waiting || processing;
        id('download').hidden = id('send').hidden = !preview || waiting;
        id('cancel').hidden = !waiting;
        id('retry').disabled = id('edit').disabled = waiting || saving;
        id('download').disabled = id('send').disabled = id('close').disabled = saving;
        id('layout').hidden = draft.subject !== 'both';
        for (const key of ['subject', 'layout', 'aspect']) {
            for (const button of fields.querySelectorAll('[data-' + key + ']')) {
                button.setAttribute('aria-pressed', String(button.dataset[key] === draft[key]));
            }
        }
        for (const ref of fields.querySelectorAll('[data-ref]')) {
            const key = ref.dataset.ref;
            ref.hidden = !face.subjects(draft.subject).includes(key);
            const image = ref.querySelector('img');
            const source = !ref.hidden && draft.images[key];
            image.hidden = !source;
            if (!source) image.removeAttribute('src');
            else if (image.getAttribute('src') !== source) image.src = source;
            ref.querySelector('small').textContent = source ? '临时更换' : '上传';
        }
        const plan = face.studioPlan(chat, draft);
        const status = id('status');
        status.hidden = preview || waiting || processing;
        status.dataset.tone = plan.tone || (plan.error ? 'error' : 'ready');
        status.textContent = plan.error || (draft.subject === 'other' ? labels.other : '已启用' + labels[draft.subject]);
        const providers = plan.providers?.map(engine => IMAGE_PROVIDERS[engine].label).join(' → ');
        id('notice').textContent = (providers ? '本次服务顺序为 ' + providers + '。' : '') +
            (draft.subject && draft.subject !== 'other' ? '生成时会把选中的参考图发给生图服务。临时更换仅本次有效。' : '') +
            '生图可能收费，预览不会自动发送。';
        id('generate').disabled = !!plan.error;
    }
    function showPreview(show) {
        if (show && !preview) previousScroll = scroll.scrollTop;
        preview = show;
        refresh();
        scroll.scrollTop = show ? 0 : previousScroll;
        if (show) id('edit').focus({ preventScroll: true });
        else prompt.focus({ preventScroll: true });
    }
    function cancelGeneration() {
        if (!task) return;
        task.abort();
        task = null;
        refresh();
        tell(started ? '已取消等待，服务可能已接单。请先核对生成记录。' : '已取消排队。');
    }
    async function generate(repeat) {
        if (!current() || task || processing || saving) return;
        const request = repeat ? output.request : {
            ...draft, images: { ...draft.images }, prompt: face.parsePrompt(prompt.value).prompt
        };
        const plan = face.studioPlan(chat, request, true);
        if (plan.error) { tell(plan.error, true); return; }
        if (!request.prompt) { prompt.focus(); tell('请填写画面描述', true); return; }
        const { images, ...studio } = request;
        const job = task = new AbortController();
        started = false;
        refresh();
        tell('正在排队…');
        id('cancel').focus({ preventScroll: true });
        try {
            const generated = await generateStudioImage(chat, target, plan, studio, job.signal, () => {
                started = true;
                tell('正在生成图片，请稍候…');
            });
            if (!current() || task !== job) return;
            task = null;
            output = { ...generated, request };
            const { result } = output;
            id('picture').src = result.originalImageUrl || result.imageUrl;
            id('result').textContent = [labels[studio.subject], IMAGE_PROVIDERS[result.provider].label, result.size].filter(Boolean).join(' · ');
            tell(result.temporary ? '这是临时链接，请尽快保存图片。' : '仅在这里预览，关闭前请保存或发送。');
            showPreview(true);
        } catch (error) {
            if (!current() || task !== job) return;
            task = null;
            refresh();
            tell(safeImageError(error) + (error.preflight ? '' : ' 请先核对生图记录，避免重复付费。'), true);
        }
    }

    id('context').textContent = (chat.remarkName || chat.realName || chat.name || '私聊') + ' · ' +
        (target ? (displayed ? '重画将保留旧版本' : '为原消息配图') : '仅在确认后发送');
    id('send').textContent = target ? (displayed ? '应用到原图' : '放回原消息') : '发送到聊天';
    prompt.value = draft.prompt;
    service.replaceChildren(new Option('跟随当前设置', ''));
    for (const key of getImageProviderOrder().filter(isImageProviderConfigured)) {
        service.add(new Option(IMAGE_PROVIDERS[key].label, key));
    }
    if (draft.service && ![...service.options].some(option => option.value === draft.service)) draft.service = '';
    service.value = draft.service;
    listen(service, 'change', () => { draft.service = service.value; tell(); refresh(); });
    listen(fields, 'click', event => {
        const button = event.target.closest('button');
        if (!button || fields.disabled) return;
        if (button.dataset.ref) {
            selection = button.dataset.ref;
            id('upload').click();
            return;
        }
        for (const key of ['subject', 'layout', 'aspect']) {
            if (button.dataset[key]) draft[key] = button.dataset[key];
        }
        tell();
        refresh();
    });
    listen(id('upload'), 'change', async event => {
        const file = event.target.files?.[0], key = selection;
        event.target.value = '';
        if (!file || !key || processing) return;
        processing = true;
        refresh();
        tell('正在处理参考图…');
        try {
            const data = await face.normalizeImage(file, events.signal);
            if (!current()) return;
            draft.images[key] = data;
            tell('已更换本次参考图，私聊设置保持不变。');
        } catch (error) {
            if (current()) tell(safeImageError(error), true);
        } finally {
            processing = false;
            if (current()) {
                refresh();
                fields.querySelector('[data-ref="' + key + '"]').focus({ preventScroll: true });
            }
        }
    });
    listen(id('generate'), 'click', () => generate(false));
    listen(id('retry'), 'click', () => generate(true));
    listen(id('edit'), 'click', () => { tell(); showPreview(false); });
    listen(id('return'), 'click', () => { tell(); showPreview(true); });
    listen(id('cancel'), 'click', cancelGeneration);
    listen(id('send'), 'click', async () => {
        if (saving || !output || task) return;
        if (target && currentChatImage(target) !== displayed) { tell('原图已变化，请先保存本次图片。', true); return; }
        saving = true;
        refresh();
        try {
            await applyStudioImage(chat, target, output);
            applied = true;
            dialog.close();
        } catch (error) { tell(safeImageError(error), true); }
        finally { saving = false; if (current()) refresh(); }
    });
    listen(id('download'), 'click', async () => {
        if (saving || !output || task) return;
        saving = true;
        refresh();
        // 主屏幕版的保存文件面板原本挂在页面根部。将它放进当前对话框，避免被浏览器顶层挡住。
        const observer = new MutationObserver(() => {
            const panel = document.querySelector('body > div > [role="dialog"][aria-label="保存文件"]');
            if (!panel || !current()) return;
            fileOverlay = panel.parentElement;
            panel.style.maxHeight = '100%';
            panel.style.overflowY = 'auto';
            fileOverlay.onclick = event => { if (event.target === fileOverlay) dismiss(); };
            dialog.append(fileOverlay);
            dialog.querySelector('.studio-sheet').inert = true;
            panel.querySelector('button')?.focus();
        });
        observer.observe(document.body, { childList: true });
        try {
            const { result } = output;
            const ok = await OvoFileDownload.saveImage(result.originalImageUrl || result.imageUrl, '图片创作_' + Date.now(), [output.preview]);
            tell(ok ? '已发起保存，请在设备上确认。' : '未完成保存，可长按图片保存。', !ok);
        } catch (error) { tell(safeImageError(error), true); }
        finally {
            observer.disconnect();
            fileOverlay = null;
            dialog.querySelector('.studio-sheet').inert = false;
            saving = false;
            refresh();
            id('download').focus({ preventScroll: true });
        }
    });

    const fit = () => {
        const viewport = window.visualViewport;
        dialog.style.setProperty('--studio-height', (viewport?.height || innerHeight) + 'px');
        dialog.style.setProperty('--studio-top', (viewport?.offsetTop || 0) + 'px');
    };
    listen(window.visualViewport || window, 'resize', fit);
    listen(window.visualViewport, 'scroll', fit);
    const key = 'studio-' + Date.now();
    let pushed = false, pressedOutside = false;
    function dismiss() {
        if (fileOverlay) { fileOverlay.querySelector('button:last-child')?.click(); return; }
        if (saving) return;
        if (task) { cancelGeneration(); return; }
        dialog.close();
    }
    listen(id('close'), 'click', dismiss);
    listen(dialog, 'cancel', event => { event.preventDefault(); dismiss(); });
    listen(dialog, 'pointerdown', event => { pressedOutside = event.target === dialog; });
    listen(dialog, 'click', event => {
        event.stopPropagation();
        if (pressedOutside && event.target === dialog) dismiss();
        pressedOutside = false;
    });
    function finish() {
        events.abort();
        delete dialog.dataset.busy;
        for (const image of dialog.querySelectorAll('img')) image.removeAttribute('src');
        prompt.value = '';
        output = null;
        if (applied && closeViewer) { closeViewer(); return; }
        const origin = trigger?.isConnected ? trigger : target && document.querySelector(
            '#message-area [data-id="' + CSS.escape(target.id) + '"] .image-bubble img');
        if (origin instanceof HTMLElement) {
            if (origin.tabIndex < 0 && !origin.hasAttribute('tabindex')) {
                origin.tabIndex = -1;
                origin.addEventListener('blur', () => origin.removeAttribute('tabindex'), { once: true });
            }
            origin.focus({ preventScroll: true });
        }
    }
    // 回退时只处理最上层。由预览打开时，消费本层的历史记录后才允许关闭父窗口。
    listen(window, 'popstate', event => {
        if (!pushed || event.state?.ovoImageStudio === key) return;
        event.stopImmediatePropagation();
        pushed = false;
        if (!dialog.open) { finish(); return; }
        dismiss();
        if (dialog.open) push();
    }, true);
    function push() {
        try { history.pushState({ ...history.state, ovoImageStudio: key }, ''); pushed = true; }
        catch { pushed = false; }
    }
    listen(dialog, 'close', () => {
        task?.abort();
        if (pushed && history.state?.ovoImageStudio === key) history.back();
        else finish();
    });
    tell();
    refresh();
    fit();
    dialog.showModal();
    dialog.dataset.busy = 'true';
    scroll.scrollTop = 0;
    push();
};

// 辅助功能
function setupVoiceMessageSystem() {
    const voiceMessageBtn = document.getElementById('voice-message-btn');
    const sendVoiceForm = document.getElementById('send-voice-form');
    const sendVoiceModal = document.getElementById('send-voice-modal');
    const voiceDurationPreview = document.getElementById('voice-duration-preview');
    const voiceTextInput = document.getElementById('voice-text-input');

    voiceMessageBtn.addEventListener('click', () => {
        sendVoiceForm.reset();
        voiceDurationPreview.textContent = '0"';
        sendVoiceModal.classList.add('visible');
    });
    sendVoiceForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMyVoiceMessage(voiceTextInput.value.trim());
    });
}

function sendMyVoiceMessage(text) {
    if (!text) return;
    document.getElementById('send-voice-modal').classList.remove('visible');
    setTimeout(() => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (!chat.history) chat.history = [];

        // --- 添加时间感知逻辑 ---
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

                    chat.history.push(visualMessage);
                    addMessageBubble(visualMessage, currentChatId, currentChatType);
                }
            }
            chat.lastUserMessageTimestamp = now.getTime();
        }
        // ----------------------

        const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;
        const content = `[${myName}的语音：${text}]`;
        const message = {
            id: `msg_${Date.now()}`,
            role: 'user',
            content: content,
            parts: [{type: 'text', text: content}],
            timestamp: Date.now()
        };
        if (currentChatType === 'group') {
            message.senderId = 'user_me';
        }
        chat.history.push(message);
        addMessageBubble(message, currentChatId, currentChatType);
        saveCurrentChat();
        renderChatList();
    }, 100);
}

function setupPhotoVideoSystem() {
    const photoVideoBtn = document.getElementById('photo-video-btn');
    const sendPvForm = document.getElementById('send-pv-form');
    const sendPvModal = document.getElementById('send-pv-modal');
    const pvTextInput = document.getElementById('pv-text-input');

    photoVideoBtn.addEventListener('click', () => {
        sendPvForm.reset();
        sendPvModal.classList.add('visible');
    });
    sendPvForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMyPhotoVideo(pvTextInput.value.trim());
    });
}

function sendMyPhotoVideo(text) {
    if (!text) return;
    document.getElementById('send-pv-modal').classList.remove('visible');
    setTimeout(() => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (!chat.history) chat.history = [];

        // --- 添加时间感知逻辑 ---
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

                    chat.history.push(visualMessage);
                    addMessageBubble(visualMessage, currentChatId, currentChatType);
                }
            }
            chat.lastUserMessageTimestamp = now.getTime();
        }
        // ----------------------

        const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;
        const content = `[${myName}发来的照片\/视频：${text}]`;
        const message = {
            id: `msg_${Date.now()}`,
            role: 'user',
            content: content,
            parts: [{type: 'text', text: content}],
            timestamp: Date.now()
        };
        if (currentChatType === 'group') {
            message.senderId = 'user_me';
        }
        chat.history.push(message);
        addMessageBubble(message, currentChatId, currentChatType);
        saveCurrentChat();
        renderChatList();
    }, 100);
}

function setupImageRecognition() {
    const imageRecognitionBtn = document.getElementById('image-recognition-btn');
    const imageUploadInput = document.getElementById('image-upload-input');

    imageRecognitionBtn.addEventListener('click', () => {
        imageUploadInput.click();
    });
    imageUploadInput.addEventListener('change', async (e) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        const opts = { quality: 0.8, maxWidth: 1024, maxHeight: 1024 };
        try {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                try {
                    const compressedUrl = await compressImage(file, opts);
                    sendImageForRecognition(compressedUrl);
                } catch (err) {
                    console.error('Image compression failed:', err);
                    showToast(`第 ${i + 1} 张图片处理失败，请重试`);
                }
            }
            if (files.length > 1) {
                showToast(`已发送 ${files.length} 张图片`);
            }
        } finally {
            e.target.value = null;
        }
    });
}

function setupCameraCapture() {
    const cameraCaptureBtn = document.getElementById('camera-capture-btn');
    const cameraUploadInput = document.getElementById('camera-upload-input');
    if (!cameraCaptureBtn || !cameraUploadInput) return;

    cameraCaptureBtn.addEventListener('click', () => {
        cameraUploadInput.click();
    });
    cameraUploadInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (file) {
            try {
                const compressedUrl = await compressImage(file, {
                    quality: 0.8,
                    maxWidth: 1024,
                    maxHeight: 1024
                });
                sendImageForRecognition(compressedUrl);
            } catch (error) {
                console.error('Image compression failed:', error);
                showToast('图片处理失败，请重试');
            } finally {
                e.target.value = null;
            }
        }
    });
}

async function sendImageForRecognition(base64Data) {
    if (!base64Data || isGenerating) return;
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat.history) chat.history = [];

    // --- 添加时间感知逻辑 ---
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

                chat.history.push(visualMessage);
                addMessageBubble(visualMessage, currentChatId, currentChatType);
            }
        }
        chat.lastUserMessageTimestamp = now.getTime();
    }
    // ----------------------

    const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;
    const textPrompt = `[${myName}发来了一张图片：]`;
    const message = {
        id: `msg_${Date.now()}`,
        role: 'user',
        content: textPrompt,
        parts: [{type: 'text', text: textPrompt}, {type: 'image', data: base64Data}],
        timestamp: Date.now(),
    };
    if (currentChatType === 'group') {
        message.senderId = 'user_me';
    }
    chat.history.push(message);
    addMessageBubble(message, currentChatId, currentChatType);
    await saveCurrentChat();
    renderChatList();
}

function setupWalletSystem() {
    const walletBtn = document.getElementById('wallet-btn');
    const sendTransferForm = document.getElementById('send-transfer-form');
    const sendTransferModal = document.getElementById('send-transfer-modal');
    const transferAmountInput = document.getElementById('transfer-amount-input');
    const transferRemarkInput = document.getElementById('transfer-remark-input');
    const acceptTransferBtn = document.getElementById('accept-transfer-btn');
    const returnTransferBtn = document.getElementById('return-transfer-btn');

    walletBtn.addEventListener('click', () => {
        if (currentChatType === 'private') {
            sendTransferForm.reset();
            const methodList = document.getElementById('transfer-payment-methods');
            if (methodList) {
                const balance = typeof getPiggyBalance === 'function' ? getPiggyBalance() : 520;
                let html = '<label class="payment-method-item"><input type="radio" name="transfer-pay-method" value="balance" checked><span class="pm-name">余额</span><span class="pm-balance">' + balance + '</span></label>';
                const received = (db.piggyBank && db.piggyBank.receivedFamilyCards) ? db.piggyBank.receivedFamilyCards.filter(c => c.status === 'active') : [];
                if (received.length > 0) {
                    html += '<div class="fc-payment-section">';
                    html += '<div class="fc-payment-header" onclick="this.parentElement.classList.toggle(\'expanded\')"><span>亲属卡 (' + received.length + '张)</span><span class="fc-toggle-arrow">▶</span></div>';
                    html += '<div class="fc-payment-cards">';
                    received.forEach(c => {
                        const remaining = Math.max(0, c.limit - (c.usedAmount || 0));
                        html += '<label class="payment-method-item"><input type="radio" name="transfer-pay-method" value="' + c.id + '"><span class="pm-name">' + (c.fromCharName || '') + '的亲属卡</span><span class="pm-balance">剩余 ' + remaining + '</span></label>';
                    });
                    html += '</div></div>';
                }
                methodList.innerHTML = html;
            }
            sendTransferModal.classList.add('visible');
        } else if (currentChatType === 'group') {
            // currentGroupAction 应该在 group_chat.js 或全局定义
            if (typeof currentGroupAction !== 'undefined') {
                currentGroupAction.type = 'transfer';
            }
            renderGroupRecipientSelectionList('转账给');
            document.getElementById('group-recipient-selection-modal').classList.add('visible');
        }
    });
    sendTransferForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amountStr = (transferAmountInput.value || '').trim().replace(',', '.');
        const amount = parseFloat(amountStr);
        const remark = transferRemarkInput.value.trim();
        if (isNaN(amount) || amount <= 0) {
            showToast('请输入有效的金额');
            return;
        }
        let totalDeduct = amount;
        if (currentChatType === 'group' && typeof currentGroupAction !== 'undefined' && currentGroupAction.recipients && currentGroupAction.recipients.length > 1) {
            totalDeduct = amount * currentGroupAction.recipients.length;
        }
        const payMethodRadio = document.querySelector('input[name="transfer-pay-method"]:checked');
        const payMethod = payMethodRadio ? payMethodRadio.value : 'balance';
        if (payMethod !== 'balance' && db.piggyBank && db.piggyBank.receivedFamilyCards) {
            const card = db.piggyBank.receivedFamilyCards.find(c => c.id === payMethod);
            if (card && card.status === 'active') {
                const remaining = card.limit - (card.usedAmount || 0);
                if (remaining < totalDeduct) {
                    showToast('亲属卡额度不足');
                    return;
                }
            } else {
                showToast('请选择有效的支付方式');
                return;
            }
        }
        if (payMethod === 'balance') {
            if (typeof getPiggyBalance === 'function' && getPiggyBalance() < totalDeduct) {
                showToast('存钱罐余额不足，无法转账');
                return;
            }
            if (typeof addPiggyTransaction === 'function') {
                const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
                let toName = '';
                if (currentChatType === 'private') {
                    toName = chat && chat.realName;
                } else {
                    // 群聊中，获取所有接收转账的角色名称
                    if (typeof currentGroupAction !== 'undefined' && currentGroupAction.recipients && currentGroupAction.recipients.length > 0) {
                        const recipientNames = currentGroupAction.recipients.map(recipientId => {
                            const recipient = chat.members.find(m => m.id === recipientId);
                            return recipient ? (recipient.realName || recipient.groupNickname || '') : '';
                        }).filter(name => name).join('、');
                        toName = recipientNames || '';
                    } else {
                        toName = chat && chat.me && chat.me.nickname;
                    }
                }
                addPiggyTransaction({ type: 'expense', amount: totalDeduct, remark: remark || '转账', source: '转账', charName: toName || '' });
            }
        } else if (db.piggyBank && db.piggyBank.receivedFamilyCards) {
            const card = db.piggyBank.receivedFamilyCards.find(c => c.id === payMethod);
            if (card) {
                const chat = currentChatType === 'private' ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
                const toName = currentChatType === 'private' ? (chat && chat.realName) : (currentGroupAction && currentGroupAction.recipients && currentGroupAction.recipients.length ? (chat.members || []).map(m => m.realName).filter(Boolean).join('、') : '');
                if (window.WalletSystem && typeof window.WalletSystem.chargeReceivedFamilyCard === 'function') {
                    const chargeResult = await window.WalletSystem.chargeReceivedFamilyCard(card.id, {
                        amount: totalDeduct,
                        scene: '转账',
                        detail: `给“${toName}”转账，备注：“${remark || '无'}”`,
                        targetName: toName || ''
                    });
                    if (!chargeResult.ok) {
                        showToast(chargeResult.reason || '亲属卡支付失败');
                        return;
                    }
                }
            }
        }
        if (window.WalletSystem && typeof window.WalletSystem.persist === 'function') await window.WalletSystem.persist();
        sendMyTransfer(amountStr, remark);
    });
    acceptTransferBtn.addEventListener('click', () => respondToTransfer('received'));
    returnTransferBtn.addEventListener('click', () => respondToTransfer('returned'));
}

function sendMyTransfer(amount, remark) {
    document.getElementById('send-transfer-modal').classList.remove('visible');
    setTimeout(() => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (!chat.history) chat.history = [];

        // --- 添加时间感知逻辑 ---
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

                    chat.history.push(visualMessage);
                    addMessageBubble(visualMessage, currentChatId, currentChatType);
                }
            }
            chat.lastUserMessageTimestamp = now.getTime();
        }
        // ----------------------

        if (currentChatType === 'private') {
            const content = `[${chat.myName}给你转账：${amount}元；备注：${remark}]`;
            const message = {
                id: `msg_${Date.now()}`,
                role: 'user',
                content: content,
                parts: [{type: 'text', text: content}],
                timestamp: Date.now(),
                transferStatus: 'pending'
            };
            chat.history.push(message);
            addMessageBubble(message, currentChatId, currentChatType);
        } else { 
            if (typeof currentGroupAction !== 'undefined' && currentGroupAction.recipients) {
                currentGroupAction.recipients.forEach(recipientId => {
                    const recipient = chat.members.find(m => m.id === recipientId);
                    if (recipient) {
                        const content = `[${chat.me.nickname} 向 ${recipient.realName} 转账：${amount}元；备注：${remark}]`;
                        const message = {
                            id: `msg_${Date.now()}_${recipientId}`,
                            role: 'user',
                            content: content,
                            parts: [{type: 'text', text: content}],
                            timestamp: Date.now(),
                            senderId: 'user_me',
                            transferStatus: 'pending'
                        };
                        chat.history.push(message);
                        addMessageBubble(message, currentChatId, currentChatType);
                    }
                });
            }
        }
        saveCurrentChat();
        renderChatList();
    }, 100);
}

function handleReceivedTransferClick(messageId) {
    currentTransferMessageId = messageId;
    document.getElementById('receive-transfer-actionsheet').classList.add('visible');
}

function parseTransferAmountFromContent(content) {
    if (!content || typeof content !== 'string') return 0;
    const m = content.match(/转账[：:]\s*([\d.,]+)\s*元/);
    return m ? parseFloat(m[1].replace(/,/g, '.')) || 0 : 0;
}

async function respondToTransfer(action) {
    const transferMessageId = currentTransferMessageId;
    if (!transferMessageId) return;
    currentTransferMessageId = null;
    document.getElementById('receive-transfer-actionsheet').classList.remove('visible');
    
    if (currentChatType === 'private') {
        const character = db.characters.find(c => c.id === currentChatId);
        const message = character.history.find(m => m.id === transferMessageId);
        if (message) {
            message.transferStatus = action;
            const cardOnScreen = messageArea.querySelector(`.message-wrapper[data-id="${transferMessageId}"] .transfer-card`);
            if (cardOnScreen) {
                cardOnScreen.classList.remove('received', 'returned');
                cardOnScreen.classList.add(action);
                cardOnScreen.querySelector('.transfer-status').textContent = action === 'received' ? '已收款' : '已退回';
                cardOnScreen.style.cursor = 'default';
            }
            if (typeof addPiggyTransaction === 'function' && action === 'received') {
                const amount = parseTransferAmountFromContent(message.content);
                if (amount > 0) {
                    addPiggyTransaction({
                        type: 'income',
                        amount,
                        remark: '收款',
                        source: '聊天',
                        charName: character.realName || ''
                    });
                }
            }
            let contextMessageContent = (action === 'received') ? `[${character.myName}接收${character.realName}的转账]` : `[${character.myName}退回${character.realName}的转账]`;
            const transferResult = createTransferResult(message, action);
            const currentView = window.OvoChatViews?.view(character);
            if (transferResult && currentView && currentView !== 'together') transferResult.view = currentView;
            const contextMessage = {
                id: `msg_${Date.now()}`,
                role: 'user',
                content: contextMessageContent,
                parts: [{type: 'text', text: contextMessageContent}],
                timestamp: Date.now(),
                transferResult
            };
            character.history.push(contextMessage);
            appendUserTransferResult(contextMessage, character);
            await saveCurrentChat();
            renderChatList();
        }
    } else if (currentChatType === 'group') {
        const group = db.groups.find(g => g.id === currentChatId);
        const message = group.history.find(m => m.id === transferMessageId);
        if (message) {
            message.transferStatus = action;
            const cardOnScreen = messageArea.querySelector(`.message-wrapper[data-id="${transferMessageId}"] .transfer-card`);
            if (cardOnScreen) {
                cardOnScreen.classList.remove('received', 'returned');
                cardOnScreen.classList.add(action);
                cardOnScreen.querySelector('.transfer-status').textContent = action === 'received' ? '已收款' : '已退回';
                cardOnScreen.style.cursor = 'default';
            }
            
            // 解析转账信息（只处理用户接收角色转账的情况）
            const groupTransferRegex = /\[(.*?)\s*向\s*(.*?)\s*转账[：:]([\d.,]+)元[；;]备注[：:](.*?)\]/;
            const transferMatch = message.content.match(groupTransferRegex);
            if (transferMatch) {
                const from = transferMatch[1];
                const to = transferMatch[2];
                const amount = parseTransferAmountFromContent(message.content);
                const myName = group.me.nickname;
                
                // 只处理角色向用户转账的情况（用户接收角色转账）
                if (message.role === 'assistant' && to === myName) {
                    if (typeof addPiggyTransaction === 'function' && action === 'received' && amount > 0) {
                        // 用户接收角色转账
                        const sender = group.members.find(m => (m.realName === from || m.groupNickname === from));
                        addPiggyTransaction({
                            type: 'income',
                            amount,
                            remark: '收款',
                            source: '聊天',
                            charName: sender ? (sender.realName || '') : ''
                        });
                    }
                    
                    // 创建上下文消息
                    const contextMessageContent = (action === 'received') 
                        ? `[${myName}接收${from}的转账]` 
                        : `[${myName}退回${from}的转账]`;
                    const contextMessage = {
                        id: `msg_${Date.now()}`,
                        role: 'user',
                        content: contextMessageContent,
                        parts: [{type: 'text', text: contextMessageContent}],
                        timestamp: Date.now(),
                        senderId: 'user_me',
                        transferResult: createTransferResult(message, action)
                    };
                    group.history.push(contextMessage);
                    appendUserTransferResult(contextMessage, group);
                }
            }
            
            await saveCurrentChat();
            renderChatList();
        }
    }
}

/**
 * 用户接收/退还角色发的亲属卡（私聊）
 * @param {string} msgId - 角色发送亲属卡的那条消息的 id
 * @param {'accept'|'return'} action
 */
window.sendFamilyCardResponse = async function(msgId, action) {
    if (currentChatType !== 'private') return;
    const character = db.characters.find(c => c.id === currentChatId);
    if (!character) return;
    const message = character.history.find(m => m.id === msgId);
    if (!message || !message.receivedFamilyCardId || message.receivedFamilyCardStatus !== 'pending') return;
    const receivedCardsSnapshot = db.piggyBank && Array.isArray(db.piggyBank.receivedFamilyCards)
        ? JSON.parse(JSON.stringify(db.piggyBank.receivedFamilyCards)) : [];
    const historyLengthBefore = character.history.length;

    const statusToSet = action === 'accept' ? 'accepted' : 'returned';
    message.receivedFamilyCardStatus = statusToSet;

    if (window.WalletSystem && typeof window.WalletSystem.respondToReceivedFamilyCard === 'function') {
        window.WalletSystem.respondToReceivedFamilyCard(character, message, action);
    } else if (action === 'return' && db.piggyBank && db.piggyBank.receivedFamilyCards) {
        const card = db.piggyBank.receivedFamilyCards.find(c => c.id === message.receivedFamilyCardId);
        if (card) card.status = 'returned';
    }

    const fcCardOnScreen = messageArea.querySelector(`.message-wrapper[data-id="${msgId}"] .family-card-receipt`);
    if (fcCardOnScreen) {
        fcCardOnScreen.classList.remove('accepted', 'returned');
        fcCardOnScreen.classList.add(statusToSet);
        const statusElem = fcCardOnScreen.querySelector('.family-card-status-text');
        if (statusElem) statusElem.textContent = statusToSet === 'accepted' ? '已接收' : '已退还';
        const actions = fcCardOnScreen.querySelector('.receipt-actions');
        if (actions) actions.remove();
    }

    const verb = action === 'accept' ? '接收' : '退还';
    const contextMessageContent = `[${character.myName}${verb}${character.realName}的亲属卡]`;
    const contextMessage = {
        id: 'msg_' + Date.now(),
        role: 'user',
        content: contextMessageContent,
        parts: [{ type: 'text', text: contextMessageContent }],
        timestamp: Date.now()
    };
    character.history.push(contextMessage);
    if (typeof addMessageBubble === 'function') addMessageBubble(contextMessage, currentChatId, currentChatType);
    let persisted = true;
    if (window.WalletSystem && typeof window.WalletSystem.persist === 'function') persisted = await window.WalletSystem.persist([character.id]);
    else if (typeof saveCurrentChat === 'function') await saveCurrentChat();
    if (!persisted) {
        db.piggyBank.receivedFamilyCards = receivedCardsSnapshot;
        message.receivedFamilyCardStatus = 'pending';
        character.history.splice(historyLengthBefore);
        if (typeof renderMessages === 'function') renderMessages(false, false);
        if (typeof showToast === 'function') showToast('亲属卡状态保存失败，请重试');
        return;
    }
    if (typeof renderChatList === 'function') renderChatList();
};

function setupGiftSystem() {
    const giftBtn = document.getElementById('gift-btn');
    const sendGiftForm = document.getElementById('send-gift-form');
    const sendGiftModal = document.getElementById('send-gift-modal');
    const giftDescriptionInput = document.getElementById('gift-description-input');

    giftBtn.addEventListener('click', () => {
        if (currentChatType === 'private') {
            sendGiftForm.reset();
            sendGiftModal.classList.add('visible');
        } else if (currentChatType === 'group') {
            if (typeof currentGroupAction !== 'undefined') {
                currentGroupAction.type = 'gift';
            }
            renderGroupRecipientSelectionList('送礼物给');
            document.getElementById('group-recipient-selection-modal').classList.add('visible');
        }
    });
    sendGiftForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMyGift(giftDescriptionInput.value.trim());
    });
}

function sendMyGift(description) {
    if (!description) return;
    document.getElementById('send-gift-modal').classList.remove('visible');
    setTimeout(() => {
        const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (!chat.history) chat.history = [];

        // --- 添加时间感知逻辑 ---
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

                    chat.history.push(visualMessage);
                    addMessageBubble(visualMessage, currentChatId, currentChatType);
                }
            }
            chat.lastUserMessageTimestamp = now.getTime();
        }
        // ----------------------

        if (currentChatType === 'private') {
            const content = `[${chat.myName}送来的礼物：${description}]`;
            const message = {
                id: `msg_${Date.now()}`,
                role: 'user',
                content: content,
                parts: [{type: 'text', text: content}],
                timestamp: Date.now(),
                giftStatus: 'sent'
            };
            chat.history.push(message);
            addMessageBubble(message, currentChatId, currentChatType);
        } else { 
            if (typeof currentGroupAction !== 'undefined' && currentGroupAction.recipients) {
                currentGroupAction.recipients.forEach(recipientId => {
                    const recipient = chat.members.find(m => m.id === recipientId);
                    if (recipient) {
                        const content = `[${chat.me.nickname} 向 ${recipient.realName} 送来了礼物：${description}]`;
                        const message = {
                            id: `msg_${Date.now()}_${recipientId}`,
                            role: 'user',
                            content: content,
                            parts: [{type: 'text', text: content}],
                            timestamp: Date.now(),
                            senderId: 'user_me'
                        };
                        chat.history.push(message);
                        addMessageBubble(message, currentChatId, currentChatType);
                    }
                });
            }
        }
        saveCurrentChat();
        renderChatList();
    }, 100);
}

function setupLocationSystem() {
    window.OvoChatLocation?.setup();
}

function sendMyLocation(content, location, target = { id: currentChatId, type: currentChatType }) {
    const { id, type } = target;
    setTimeout(() => {
        const chat = (type === 'private' ? db.characters : db.groups).find(item => item.id === id);
        if (!chat) return;
        if (!chat.history) chat.history = [];

        // --- 添加时间感知逻辑 ---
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

                    if (type === 'group') {
                        visualMessage.senderId = 'user_me';
                    }

                    chat.history.push(visualMessage);
                    addMessageBubble(visualMessage, id, type);
                }
            }
            chat.lastUserMessageTimestamp = now.getTime();
        }
        // ----------------------

        const message = {
            id: `msg_${Date.now()}`,
            role: 'user',
            content: content,
            parts: [{ type: 'text', text: content }],
            timestamp: Date.now(),
            ...(location ? { location } : {})
        };
        if (type === 'group') {
            message.senderId = 'user_me';
        }
        chat.history.push(message);
        addMessageBubble(message, id, type);
        if (type === 'private') saveCharacter(id);
        else saveGroup(id);
        renderChatList();
    }, 100);
}

function setupTimeSkipSystem() {
    const timeSkipBtn = document.getElementById('time-skip-btn');
    const timeSkipModal = document.getElementById('time-skip-modal');
    const timeSkipForm = document.getElementById('time-skip-form');
    const timeSkipInput = document.getElementById('time-skip-input');

    timeSkipBtn.addEventListener('click', () => {
        timeSkipForm.reset();
        timeSkipModal.classList.add('visible');
    });
    timeSkipModal.addEventListener('click', (e) => {
        if (e.target === timeSkipModal) timeSkipModal.classList.remove('visible');
    });
    timeSkipForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendTimeSkipMessage(timeSkipInput.value.trim());
    });
}

async function sendTimeSkipMessage(text) {
    if (!text) return;
    document.getElementById('time-skip-modal').classList.remove('visible');
    await new Promise(resolve => setTimeout(resolve, 100));
    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat) return;

    const visualMessage = {
        id: `msg_visual_${Date.now()}`,
        role: 'system',
        content: `[system-display:${text}]`,
        parts: [],
        timestamp: Date.now()
    };
    const contextMessage = {
        id: `msg_context_${Date.now()}`,
        role: 'user',
        content: `[system: ${text}]`,
        parts: [{type: 'text', text: `[system: ${text}]`}],
        timestamp: Date.now()
    };
    if (currentChatType === 'group') {
        contextMessage.senderId = 'user_me';
        visualMessage.senderId = 'user_me';
    }

    chat.history.push(visualMessage, contextMessage);
    addMessageBubble(visualMessage, currentChatId, currentChatType);
    await saveCurrentChat();
    renderChatList();
}

const AudioManager = {
    _audio: null,
    
    get audio() {
        if (!this._audio) {
            this._audio = new Audio();
            this._audio.addEventListener('ended', () => {
                if (typeof window.resumeMusicPlayback === 'function') {
                    window.resumeMusicPlayback();
                }
            });
            this._audio.addEventListener('error', (e) => {
                console.warn('Audio Object Error:', e);
            });
        }
        return this._audio;
    },

    play(source) {
        if (!source) return;
        const a = this.audio;
        
        // 如果当前正在播放且源相同，可以重置进度（打断重播）
        // 如果源不同，直接切换
        try {
            a.src = source;
            a.volume = 1.0; 
            a.currentTime = 0;
            
            const p = a.play();
            if (p && typeof p.catch === 'function') {
                p.catch(e => {
                    // 忽略 AbortError (被新的播放打断是正常的)
                    if (e.name !== 'AbortError') {
                        console.warn('播放提示音失败:', e);
                    }
                });
            }
        } catch (e) {
            console.warn('音频播放异常:', e);
        }
    },

    // 预热/解锁音频对象（用于在没有发送音效时获取播放权限）
    unlock() {
        if (db.globalReceiveSound) {
            const a = this.audio;
            // 记录当前状态
            const originalSrc = a.src;
            
            // 切换到接收音效进行预热
            if (!a.src || a.src !== db.globalReceiveSound) {
                 a.src = db.globalReceiveSound;
            }
            
            a.volume = 0; // 静音
            const p = a.play();
            if (p) {
                p.then(() => {
                    a.pause();
                    a.currentTime = 0;
                    a.volume = 1; 
                }).catch(e => {
                    // 预热失败也不影响流程
                    a.volume = 1;
                });
            }
        }
    }
};

function playSound(source) {
    AudioManager.play(source);
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupCameraCapture);
    } else {
        setupCameraCapture();
    }
}
