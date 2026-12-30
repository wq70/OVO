async function fetchAiResponse(settings, requestBody, headers, endpoint, forceStream = false, requestOptions = null, trace = {}) {
    trace = { ...trace, op: trace.op || requestOptions?.requestMeta?.roundId || globalThis.ApiCallInspector?.operation() };
    if (settings?._roleBinding && !settings._roleAttempt) {
        const fallbacks = requestOptions?.allowRoleFallback === false ? [] : settings._roleBinding.fallbackConfigs || [];
        const candidates = [settings, ...fallbacks];
        let lastError;
        for (let index = 0; index < candidates.length; index++) {
            const candidate = candidates[index];
            try {
                if (candidate._bindingError) throw new Error(candidate._bindingError);
                const response = await fetchAiResponse({ ...candidate, _roleAttempt: true }, requestBody,
                    getApiConfigHeaders(candidate), getApiConfigEndpoint(candidate, forceStream), forceStream, requestOptions, { ...trace, retry: index ? '原接口未返回有效回复，尝试备用接口' : trace.retry });
                if (!String(response || '').trim()) throw new Error('绑定的 API 未返回有效内容');
                settings._lastRoleApiUsed = window.RoleApiBindings.describe(candidate);
                settings._lastRoleApiUsed.fallback ||= index > 0;
                return response;
            } catch (error) { lastError = error; if (requestOptions?.signal?.aborted || requestOptions?.isAllowed && !requestOptions.isAllowed()) throw error; }
        }
        throw lastError;
    }
    const prepared = prepareAiProviderRequest(settings, requestBody, headers, endpoint, forceStream);
    requestBody = prepared.body; headers = prepared.headers; endpoint = prepared.endpoint;
    const provider = prepared.provider;
    const streamEnabled = forceStream || settings.streamEnabled;

    // 1. 针对流式传输调整 Request Body 和 Endpoint
    if (streamEnabled) {
        if (provider === 'gemini') {
            if (endpoint.includes(':generateContent')) {
                endpoint = endpoint.replace(':generateContent', ':streamGenerateContent');
            }
        } else {
            requestBody.stream = true;
        }
    }

    if (requestOptions?.beforeRequest) await requestOptions.beforeRequest();
    // Token records are diagnostics only and do not change request parameters.
    const requestMeta = requestOptions?.requestMeta;
    const tokenRecord = requestMeta && typeof recordChatTokenRequest === 'function'
        ? recordChatTokenRequest(requestMeta.chat, requestMeta.chatType, requestBody, settings, requestMeta)
        : typeof recordAuxiliaryTokenRequest === 'function' ? recordAuxiliaryTokenRequest(settings, requestBody) : null;
    // 2. 发送请求
    let response;
    try { response = await fetch(endpoint, {
        ovoTrace: { ...trace, chat: trace.chat || requestMeta?.chat, op: trace.op || requestMeta?.roundId },
        method: 'POST',
        headers: headers,
        body: JSON.stringify(requestBody),
        ...(requestOptions?.signal ? { signal: requestOptions.signal } : {})
    }); } catch (error) { if (tokenRecord) tokenRecord.status = 'failed'; throw error; }

    if (tokenRecord) tokenRecord.status = response.ok ? 'responded' : 'failed';
    if (!response.ok) {
        const errorText = await response.text();
        const error = new Error(`API Error: ${response.status} ${errorText}`);
        error.response = response;
        throw error;
    }

    // 3. 处理响应
    // 优先检查响应头是否指示流式，或者我们是否显式请求了流式
    const contentType = response.headers.get('content-type') || '';
    const isStreamResponse = streamEnabled || contentType.includes('text/event-stream');

    if (isStreamResponse) {
        return await readStreamResponse(response, provider, tokenRecord);
    } else {
        // 普通 JSON 响应 (带容错处理)
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            // JSON 解析失败。检查是否是 SSE 格式的文本 (针对未设置 header 的流式响应)
            if (text.includes('data: ')) {
                console.warn("Received SSE response without header, parsing as text...");
                let fallbackContent = "";
                const lines = text.split('\n');
                for (const line of lines) {
                    if (line.startsWith('data: ') && !line.includes('[DONE]')) {
                        try {
                            const json = JSON.parse(line.substring(6));
                            if (tokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(null, json, tokenRecord);
                            fallbackContent += json.choices[0].delta?.content || "";
                        } catch (e2) {}
                    }
                }
                if (fallbackContent) return fallbackContent;
            }
            throw new Error(`Failed to parse JSON response: ${text.substring(0, 100)}...`);
        }

        if (tokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(null, data, tokenRecord);
        return extractAiProviderResponse(data, provider).content;
    }
}

async function readStreamResponse(response, provider, tokenRecord = null) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullResponse = "";
    let accumulatedChunk = "";

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulatedChunk += decoder.decode(value, { stream: true });

        if (provider !== 'gemini') {
            // OpenAI / Standard SSE logic
            const parts = accumulatedChunk.split("\n\n");
            accumulatedChunk = parts.pop();
            for (const part of parts) {
                if (part.startsWith("data: ")) {
                    const data = part.substring(6);
                    if (data.trim() !== "[DONE]") {
                        try {
                            const json = JSON.parse(data);
                            if (tokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(null, json, tokenRecord);
                            fullResponse += extractAiProviderResponse(json, provider, true).content;
                        } catch (e) {}
                    }
                }
            }
        }
    }

    // Handle remaining chunk for OpenAI
    if (provider !== 'gemini' && accumulatedChunk && accumulatedChunk.trim().length > 0) {
         if (accumulatedChunk.startsWith("data: ")) {
             const data = accumulatedChunk.substring(6);
             if (data.trim() !== "[DONE]") {
                 try {
                     const json = JSON.parse(data);
                            if (tokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(null, json, tokenRecord);
                     fullResponse += extractAiProviderResponse(json, provider, true).content;
                 } catch (e) {}
             }
         }
    }

    // Gemini logic (accumulate all and parse at the end)
    if (provider === 'gemini') {
        try {
            // 尝试解析为 JSON 数组
            const parsedStream = JSON.parse(accumulatedChunk);
            if (Array.isArray(parsedStream)) {
                fullResponse = parsedStream.map(item => { if (tokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(null, item, tokenRecord); return extractAiProviderResponse(item, provider, true).content; }).join('');
            }
        } catch (e) {
            console.error("Gemini stream parsing failed", e);
        }
    }

    return fullResponse;
}

// --- 图片查看器 ---
function setupStickerViewer(modal, img, sticker) {
    const caption = document.createElement('div');
    caption.className = 'sticker-view-caption';
    const title = document.createElement('strong');
    title.textContent = sticker.name;
    caption.append(title);
    if (sticker.description && sticker.description !== sticker.name) {
        const detail = document.createElement('p');
        detail.textContent = sticker.description;
        caption.append(detail);
    }
    img.after(caption);
    modal.classList.add('sticker-view');
    return caption;
}

function setupGlassViewer(modal, img, close, download, versions) {
    const container = img.parentElement;
    const actions = close.parentElement;
    const remove = container.querySelector('#delete-full-image-btn');
    const tint = document.createElement('canvas');
    tint.className = 'photo-tint';
    tint.setAttribute('aria-hidden', 'true');
    tint.width = tint.height = 64;
    const header = document.createElement('div');
    header.className = 'photo-header';
    const frame = document.createElement('div');
    frame.className = 'photo-frame';
    const label = document.createElement('span');
    label.textContent = '下载原图';
    download.append(label);
    modal.classList.add('glass-view');
    modal.prepend(tint);
    container.prepend(header, frame);
    if (remove && !remove.hidden) header.append(remove);
    header.append(versions, close);
    versions.querySelector('#full-image-prev-version-btn').setAttribute('aria-label', '上一版');
    versions.querySelector('#full-image-next-version-btn').setAttribute('aria-label', '下一版');
    frame.append(img);
    img.tabIndex = 0;
    img.setAttribute('role', 'button');

    // 用原图比例算出玻璃边框的大小，给上下工具栏和手机安全区留出空间。
    function fit() {
        const style = getComputedStyle(container);
        const room = container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
            - header.offsetHeight - actions.offsetHeight - 2 * parseFloat(style.rowGap);
        const rim = 2 * parseFloat(getComputedStyle(frame).borderTopWidth);
        const ratio = img.naturalWidth / img.naturalHeight || 1;
        const width = Math.max(1, Math.min(container.clientWidth - rim, (room - rim) * ratio));
        frame.style.width = (width + rim) + 'px';
        frame.style.height = (width / ratio + rim) + 'px';
        const buttonWidth = (remove?.offsetWidth || 0) + versions.offsetWidth + close.offsetWidth;
        header.style.width = Math.max(width + rim, buttonWidth + 16) + 'px';
        if (frame.classList.contains('zoomed')) {
            frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
            frame.scrollTop = (frame.scrollHeight - frame.clientHeight) / 2;
        }
    }
    function zoom(on) {
        frame.classList.toggle('zoomed', on);
        img.setAttribute('aria-label', on ? '还原图片' : '放大图片');
        img.setAttribute('aria-pressed', String(on));
        fit();
        if (!on) frame.scrollTo(0, 0);
    }
    function refresh() {
        // 只绘制一张低分辨率背景，不读取像素，也不再请求一次原图。
        const context = tint.getContext('2d');
        context.clearRect(0, 0, tint.width, tint.height);
        if (img.naturalWidth) context.drawImage(img, 0, 0, tint.width, tint.height);
        zoom(false);
    }
    // 触屏放大后用原生滚动，鼠标拖动结束时不触发还原。
    let drag = null;
    let moved = false;
    frame.onpointerdown = event => {
        moved = false;
        if (event.pointerType !== 'mouse' || event.button !== 0 || !frame.classList.contains('zoomed')) return;
        drag = { x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop };
        img.setPointerCapture(event.pointerId);
    };
    frame.onpointermove = event => {
        if (!drag) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (Math.hypot(dx, dy) > 4) moved = true;
        if (moved) frame.scrollTo(drag.left - dx, drag.top - dy);
    };
    frame.onlostpointercapture = () => { drag = null; };
    img.ondragstart = event => event.preventDefault();
    img.onclick = event => {
        if (!moved || !event.detail) zoom(!frame.classList.contains('zoomed'));
    };
    img.onkeydown = event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) img.click();
    };
    img.onload = refresh;
    img.onerror = () => {
        refresh();
        showToast('图片暂时无法显示');
    };
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    observer.observe(actions);
    if (img.complete) refresh();
    return () => {
        observer.disconnect();
        img.onload = img.onerror = img.onclick = img.onkeydown = img.ondragstart = null;
        for (const key of ['role', 'tabindex', 'aria-label', 'aria-pressed']) img.removeAttribute(key);
        actions.prepend(close);
        container.prepend(img, versions);
        if (remove) {
            remove.hidden = true;
            remove.onclick = null;
            versions.before(remove);
        }
        header.remove();
        frame.remove();
        label.remove();
        tint.remove();
        modal.classList.remove('glass-view');
    };
}

function setupImageViewerControls(modal, sticker, caption, msgId, closeModal) {
    // 删光生成图后，焦点回到原消息的描述卡或相册照片。
    const messageImage = () => msgId && document.querySelector(
        '#message-area [data-id="' + CSS.escape(msgId) + '"] :is(.image-bubble img, .pv-card)'
    );
    const trigger = sticker?.trigger || messageImage() || window.event?.target || document.activeElement;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', sticker?.name || '图片预览');
    const screen = trigger?.closest?.('.screen') || document.querySelector('.screen.active');
    const wasInert = screen?.inert;
    if (screen) screen.inert = true;
    const close = modal.querySelector('#close-full-image-btn');
    close.focus({ preventScroll: true });

    // 从主屏幕打开时，下载还可能在预览上方弹出系统保存选择面板。
    const savePanel = () => document.querySelector('body > div > [role="dialog"][aria-label="保存文件"]');
    let child = null;
    function openChild(panel, button, opener, focus = button, onDismiss) {
        modal.inert = true;
        panel.classList.add('visible');
        const dismiss = () => {
            if (panel.getAttribute('aria-busy') === 'true') return;
            panel.classList.remove('visible');
            if (panel.id === 'error-modal-overlay') panel.remove();
            panel.onclick = button.onclick = null;
            child = null;
            modal.inert = false;
            onDismiss?.();
            opener.focus({ preventScroll: true });
        };
        child = { panel, dismiss };
        button.onclick = dismiss;
        panel.onclick = event => {
            if (event.target === panel) dismiss();
        };
        focus.focus({ preventScroll: true });
        return dismiss;
    }
    const topPanel = () => savePanel() || document.getElementById('global-rescue-panel') || child?.panel;
    const dismissPanel = panel => {
        if (panel === child?.panel) child.dismiss();
        else panel.querySelector('#rescue-cancel-btn, button:last-child')?.click();
    };
    const onKey = event => {
        if (document.querySelector('dialog:modal')) return;
        const panel = topPanel();
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (panel) dismissPanel(panel);
            else closeModal();
        } else if (event.key === 'Tab') {
            event.preventDefault();
            const targets = [...(panel || modal).querySelectorAll('button:enabled, a[href], textarea:enabled, #full-image-view[tabindex]')]
                .filter(el => el.getClientRects().length);
            if (!panel && caption && caption.scrollHeight > caption.clientHeight) {
                caption.tabIndex = 0;
                targets.push(caption);
            }
            const index = targets.indexOf(document.activeElement);
            const next = index < 0 ? 0 : (index + (event.shiftKey ? -1 : 1) + targets.length) % targets.length;
            targets[next]?.focus({ preventScroll: !panel });
        }
    };
    const historyKey = sticker ? 'ovoStickerView' : 'ovoPhotoView';
    const onBack = () => {
        // 浏览器可能按注册顺序派发窗口回退事件。创作框收回自己的历史记录时保留预览。
        if (document.getElementById('chat-image-studio')?.dataset.busy) return;
        const panel = topPanel();
        if (panel) {
            dismissPanel(panel);
            history.pushState({ ...history.state, [historyKey]: true }, '');
        } else closeModal();
    };
    window.addEventListener('keydown', onKey, true);
    try {
        history.pushState({ ...history.state, [historyKey]: true }, '');
        window.addEventListener('popstate', onBack);
    } catch (error) {
        if (error.name !== 'SecurityError') throw error;
    }
    function dispose() {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('popstate', onBack);
        if (history.state?.[historyKey]) history.back();
        child?.dismiss();
        caption?.remove();
        modal.classList.remove('sticker-view');
        modal.removeAttribute('role');
        modal.removeAttribute('aria-modal');
        modal.removeAttribute('aria-label');
        if (screen) screen.inert = wasInert;
        const target = trigger?.isConnected ? trigger : messageImage();
        if (target instanceof HTMLElement) {
            const temporary = target.matches('img, .pv-card') && !target.hasAttribute('tabindex');
            if (temporary) target.tabIndex = -1;
            target.focus({ preventScroll: true });
            if (temporary) target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
        }
    }
    return { dispose, openChild };
}

function openImageViewer(src, msgId = null, sticker = null) {
    const modal = document.getElementById('full-image-modal');
    const img = document.getElementById('full-image-view');
    const closeBtn = document.getElementById('close-full-image-btn');
    const downloadBtn = document.getElementById('download-full-image-btn');
    const deleteBtn = document.getElementById('delete-full-image-btn');
    const regenBtn = document.getElementById('regen-full-image-btn');
    const editBtn = document.getElementById('edit-full-image-btn');
    const logsBtn = document.getElementById('logs-full-image-btn');
    const versionSwitcher = document.getElementById('full-image-version-switcher');
    const prevVersionBtn = document.getElementById('full-image-prev-version-btn');
    const nextVersionBtn = document.getElementById('full-image-next-version-btn');
    const versionText = document.getElementById('full-image-version-text');
    
    if (!modal || !img) return;
    
    img.src = src;
    modal.classList.add('visible');

    // 图片操作始终指向打开时的会话。
    const ownerType = typeof currentChatType === 'undefined' ? null : currentChatType;
    let msgObj = null;
    let chatObj = null;
    if (msgId && typeof currentChatId !== 'undefined' && typeof currentChatType !== 'undefined') {
        chatObj = currentChatType === 'private' ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
        if (chatObj && chatObj.history) {
            msgObj = chatObj.history.find(m => m.id === msgId);
        }
    }

    // 处理图片版本切换逻辑
    let versionsCount = 1;
    let currentIdx = 0;
    
    const updateVersionUI = () => {
        if (versionsCount > 1) {
            versionSwitcher.style.display = 'flex';
            versionText.textContent = `${currentIdx + 1} / ${versionsCount}`;
        } else {
            versionSwitcher.style.display = 'none';
        }
    };

    const canDelete = !sticker && msgObj?.novelAiImageUrl && !msgObj.isWithdrawn && !msgObj.isNovelAiGenerating &&
        src === currentChatImage(msgObj);
    if (deleteBtn) deleteBtn.hidden = !canDelete;
    if (msgObj?.novelAiImageUrl && msgObj._imageVersions?.length) {
        versionsCount = msgObj._imageVersions.length + 1;
        currentIdx = chatImageIndex(msgObj);
        updateVersionUI();
    } else {
        if (versionSwitcher) versionSwitcher.style.display = 'none';
    }

    const handleVersionSwitch = (dir, event) => {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        if (versionsCount <= 1 || !msgObj) return;

        currentIdx += dir;
        if (currentIdx < 0) currentIdx = versionsCount - 1;
        if (currentIdx >= versionsCount) currentIdx = 0;

        msgObj._currentImageIndex = currentIdx;
        
        img.src = currentChatImage(msgObj);
        updateVersionUI();
        void saveImageGenerationChat(chatObj.id, ownerType);
        updateChatImageBubble(msgObj, chatObj.id, ownerType);
    };

    // 清理旧事件监听，防止多次绑定
    if (prevVersionBtn) {
        prevVersionBtn.onclick = (e) => handleVersionSwitch(-1, e);
    }
    if (nextVersionBtn) {
        nextVersionBtn.onclick = (e) => handleVersionSwitch(1, e);
    }

    // 根据消息状态显示/隐藏高级按钮
    const isAiGenerated = msgObj && (msgObj.novelAiImageUrl || msgObj.novelAiError || msgObj.isNovelAiGenerating || (msgObj.content && msgObj.content.match(/\[.*?发来的照片\/视频[：:]([\s\S]+?)\]/)));

    if (regenBtn) regenBtn.style.display = isAiGenerated ? 'flex' : 'none';
    if (editBtn) editBtn.style.display = isAiGenerated ? 'flex' : 'none';
    if (logsBtn) logsBtn.style.display = isAiGenerated ? 'flex' : 'none';
    
    const caption = sticker && setupStickerViewer(modal, img, sticker);
    const cleanupGlass = !sticker ? setupGlassViewer(modal, img, closeBtn, downloadBtn, versionSwitcher) : null;
    const closeModal = () => {
        modal.classList.remove('visible');
        controls.dispose();
        cleanupGlass?.();
        img.removeAttribute('src');
        src = null;
    };
    const controls = setupImageViewerControls(modal, sticker, caption, msgId, closeModal);
    
    if (closeBtn) closeBtn.onclick = closeModal;

    if (deleteBtn && canDelete) {
        deleteBtn.onclick = () => {
            if (!img.complete) {
                showToast('图片加载中，请稍后再试');
                return;
            }
            const panel = document.getElementById('delete-image-version-modal');
            const cancel = document.getElementById('delete-image-version-cancel');
            const confirm = document.getElementById('delete-image-version-confirm');
            const note = document.getElementById('delete-image-version-note');
            note.textContent = versionsCount > 1
                ? `只删除第 ${currentIdx + 1} 张，保留其他 ${versionsCount - 1} 张和聊天消息。删除后无法恢复。`
                : '这是最后一张生成的图片。删除后会保留聊天消息和图片描述，图片无法恢复。';
            const dismiss = controls.openChild(panel, cancel, deleteBtn, cancel, () => { confirm.onclick = null; });
            confirm.onclick = async () => {
                if (confirm.disabled) return;
                panel.setAttribute('aria-busy', 'true');
                cancel.disabled = confirm.disabled = true;
                confirm.textContent = '删除中…';
                let saved = false;
                try {
                    saved = await deleteChatImageVersion(chatObj, ownerType, msgObj, currentIdx, img.getAttribute('src'));
                } finally {
                    panel.removeAttribute('aria-busy');
                    cancel.disabled = confirm.disabled = false;
                    confirm.textContent = '删除';
                    dismiss();
                }
                if (!saved) {
                    showToast('删除失败，图片已保留');
                    return;
                }
                updateChatImageBubble(msgObj, chatObj.id, ownerType);
                if (!msgObj.novelAiImageUrl) {
                    closeModal();
                    return;
                }
                versionsCount = (msgObj._imageVersions?.length || 0) + 1;
                currentIdx = chatImageIndex(msgObj);
                src = currentChatImage(msgObj);
                img.src = src;
                updateVersionUI();
            };
        };
    }

    const openStudio = trigger => {
        if (ownerType !== 'private' || !window.openChatImageStudio) return false;
        window.openChatImageStudio({ chat: chatObj, message: msgObj, trigger, closeViewer: closeModal });
        return true;
    };
    if (regenBtn && isAiGenerated) {
        regenBtn.onclick = (e) => {
            e.stopPropagation();
            if (openStudio(regenBtn)) return;
            if (typeof window.retryImageGen === 'function') {
                if (window.retryImageGen(msgId, chatObj.id, ownerType)) closeModal();
            }
        };
    }

    if (editBtn && isAiGenerated) {
        editBtn.onclick = (e) => {
            e.stopPropagation();
            if (openStudio(editBtn)) return;
            const editModal = document.getElementById('edit-image-prompt-modal');
            const textarea = document.getElementById('edit-image-prompt-textarea');
            const confirmBtn = document.getElementById('edit-image-prompt-confirm-btn');
            const cancelBtn = document.getElementById('edit-image-prompt-cancel-btn');

            if (!editModal || !textarea) return;

            // 提取提示词
            const pvMatch = msgObj.content.match(/\[.*?发来的照片\/视频[：:]([\s\S]+)\]/);
            let originalPrompt = pvMatch ? pvMatch[1].trim() : '';

            // 去掉 {{ }} 包装以便于编辑
            const tagMatch = originalPrompt.match(/\{\{([\s\S]+?)\}\}/);
            if (tagMatch) originalPrompt = tagMatch[1].trim();
            const faceLock = window.OvoFaceLock;
            const parsedPrompt = faceLock?.parsePrompt(originalPrompt, currentChatType === 'private');
            if (parsedPrompt) originalPrompt = parsedPrompt.prompt;
            const referenceNote = document.getElementById('edit-image-face-lock-note');
            const referenceCharacter = faceLock?.messageCharacter(chatObj, currentChatType, msgObj);
            if (referenceNote) referenceNote.hidden = !faceLock?.enabledReferences(referenceCharacter, parsedPrompt?.subject).length;

            textarea.value = originalPrompt;
            const closeEditModal = controls.openChild(editModal, cancelBtn, editBtn, textarea);

            confirmBtn.onclick = () => {
                const newPrompt = faceLock ? faceLock.parsePrompt(textarea.value).prompt : textarea.value.trim();
                if (!newPrompt) {
                    window.showImageFailure?.('提示词不能为空', { chat: chatObj, preflight: true });
                    return;
                }
                const markedPrompt = [newPrompt, ...(parsedPrompt?.markers || [])].join(', ');

                // 只有生图成功才替换描述，失败保留原文和旧版本。
                if (!window.retryImageGen?.(msgId, chatObj.id, ownerType, '{{' + markedPrompt + '}}')) return;
                closeEditModal();
                closeModal();
                if (typeof showToast === 'function') showToast('已保存新提示词并重新生成...');
            };
        };
    }

    if (logsBtn && isAiGenerated) {
        logsBtn.onclick = (e) => {
            e.stopPropagation();
            if (msgObj.novelAiError) {
                if (typeof showErrorModal === 'function') {
                    window.showImageFailure?.(msgObj.novelAiError, { chat: chatObj, provider: msgObj.imageErrorProvider });
                    const errorModal = document.getElementById('error-modal-overlay');
                    const dismiss = errorModal?.querySelector('.btn-primary');
                    if (dismiss) controls.openChild(errorModal, dismiss, logsBtn);
                }
            } else {
                const logModal = document.getElementById('image-log-modal');
                const logContent = document.getElementById('image-log-content');
                const closeLogBtn = document.getElementById('close-image-log-btn');

                if (!logModal || !logContent) return;

                const activeMeta = currentIdx < (msgObj._imageVersions?.length || 0)
                    ? msgObj._imageVersions[currentIdx]?.metadata
                    : msgObj.imageGenerationMeta;
                let engine = activeMeta?.provider || db.activeImageProvider || '未知';

                const pvMatch = msgObj.content.match(/\[.*?发来的照片\/视频[：:]([\s\S]+)\]/);
                let promptRaw = pvMatch ? pvMatch[1].trim() : msgObj.content;
                let finalPrompt = promptRaw;

                const tagMatch = promptRaw.match(/\{\{([\s\S]+?)\}\}/);
                if (tagMatch) finalPrompt = tagMatch[1].trim();
                if (window.OvoFaceLock) finalPrompt = window.OvoFaceLock.parsePrompt(finalPrompt).prompt;
                if (activeMeta?.studio?.prompt) finalPrompt = activeMeta.studio.prompt;

                let logText = `引擎: ${engine.toUpperCase()}\n状态: 成功`;
                if (activeMeta?.model) logText += `\n模型: ${activeMeta.model}`;
                if (activeMeta?.size) logText += `\n尺寸/比例: ${activeMeta.size}`;
                if (activeMeta?.seed != null) logText += `\nSeed: ${activeMeta.seed}`;
                if (activeMeta?.faceLock) {
                    const labels = { both: '角色和本人（双人）', user: '本人' };
                    logText += `\n人物参考: 已发送${labels[activeMeta.faceLock.subject] || '角色'}参考图`;
                } else if (activeMeta?.provider) logText += '\n人物参考: 未使用聊天锁脸参考图';
                if (activeMeta?.vibeGroup) logText += `\nVIBE 组: ${activeMeta.vibeGroup}（${activeMeta.vibeCount || 0} 个）`;
                if (activeMeta?.correlationId) logText += `\n请求 ID: ${activeMeta.correlationId}`;
                logText += `\n\n[提取的提示词]\n${finalPrompt}`;

                if (engine === 'novelai' && activeMeta?.requestSnapshot) {
                    const snapshot = activeMeta.requestSnapshot;
                    logText += `\n\n[实际请求快照]\n${JSON.stringify(snapshot, null, 2)}`;
                } else if (engine === 'novelai' && db.novelAiSettings) {
                    // 兼容旧消息：没有请求快照时才展示当前设置，并明确它不是历史请求原文。
                    logText += '\n\n[当前设置（旧消息无历史快照）]';
                    if (db.novelAiSettings.systemPrompt) logText += `\n系统附加词: ${db.novelAiSettings.systemPrompt}`;
                    if (db.novelAiSettings.artistTags) logText += `\n画师附加词: ${db.novelAiSettings.artistTags}`;
                    if (db.novelAiSettings.negativePrompt) logText += `\n负面提示词: ${db.novelAiSettings.negativePrompt}`;
                } else if (engine === 'gpt' && db.gptImageSettings) {
                    if (db.gptImageSettings.systemPrompt) logText += `\n\n[系统附加词]\n${db.gptImageSettings.systemPrompt}`;
                    if (db.gptImageSettings.negativePrompt) logText += `\n\n[负面提示词]\n${db.gptImageSettings.negativePrompt}`;
                } else if (engine === 'google' && db.googleImageSettings) {
                    if (db.googleImageSettings.systemPrompt) logText += `\n\n[系统附加词]\n${db.googleImageSettings.systemPrompt}`;
                    if (db.googleImageSettings.negativePrompt) logText += `\n\n[避免内容]\n${db.googleImageSettings.negativePrompt}`;
                } else if (engine === 'stability' && db.stabilityImageSettings) {
                    if (db.stabilityImageSettings.systemPrompt) logText += `\n\n[系统附加词]\n${db.stabilityImageSettings.systemPrompt}`;
                    if (db.stabilityImageSettings.negativePrompt) logText += `\n\n[负面提示词]\n${db.stabilityImageSettings.negativePrompt}`;
                }

                logContent.textContent = logText;
                controls.openChild(logModal, closeLogBtn, logsBtn);
            }
        };
    }
    
    if (downloadBtn) {
        downloadBtn.onclick = async (e) => {
            e.stopPropagation(); // 阻止事件冒泡到 modal 上导致关闭
            try {
                const selectedMeta = msgObj
                    ? (currentIdx < (msgObj._imageVersions?.length || 0) ? msgObj._imageVersions[currentIdx]?.metadata : msgObj.imageGenerationMeta)
                    : null;
                const downloadSrc = selectedMeta?.originalImageUrl || img.src || src;
                downloadBtn.disabled = true;
                await OvoFileDownload.saveImage(downloadSrc, `OVO_Image_${Date.now()}.png`, [img.src || src]);
            } catch (err) {
                console.error('下载图片失败:', err);
                showToast('❌ 下载失败，可能是跨域问题，请长按图片保存');
            } finally {
                downloadBtn.disabled = false;
                if (modal.classList.contains('visible') && document.activeElement === document.body) {
                    downloadBtn.focus({ preventScroll: true });
                }
            }
        };
    }
    
    modal.onclick = (e) => {
        if (e.target === modal) closeModal();
    };
}

// === NovelAI 生图 API ===

// Blob 转 DataURL 辅助函数
function _nai_blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// 从 ZIP Blob 中提取图片，返回 DataURL
async function _nai_extractPngFromZipBlob(zipBlob, allImages = false) {
    const arrayBuffer = await zipBlob.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);

    // 标准 ZIP 中图片通常经过 deflate 压缩，不能只在压缩字节里搜索 PNG 签名。
    const view = new DataView(arrayBuffer);
    const extracted = [];
    for (let offset = 0; offset <= uint8.length - 46; offset++) {
        if (view.getUint32(offset, true) !== 0x02014b50) continue;
        const method = view.getUint16(offset + 10, true);
        const compressedSize = view.getUint32(offset + 20, true);
        const fileNameLength = view.getUint16(offset + 28, true);
        const extraLength = view.getUint16(offset + 30, true);
        const commentLength = view.getUint16(offset + 32, true);
        const localOffset = view.getUint32(offset + 42, true);
        const fileName = new TextDecoder().decode(uint8.slice(offset + 46, offset + 46 + fileNameLength));
        if (/\.(?:png|jpe?g|webp)$/i.test(fileName) && localOffset + 30 <= uint8.length && view.getUint32(localOffset, true) === 0x04034b50) {
            const localNameLength = view.getUint16(localOffset + 26, true);
            const localExtraLength = view.getUint16(localOffset + 28, true);
            const dataStart = localOffset + 30 + localNameLength + localExtraLength;
            const compressed = uint8.slice(dataStart, dataStart + compressedSize);
            let imageBytes = compressed;
            if (method === 8 && typeof DecompressionStream !== 'undefined') {
                const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
                imageBytes = new Uint8Array(await new Response(stream).arrayBuffer());
            } else if (method !== 0) {
                offset += 45 + fileNameLength + extraLength + commentLength;
                continue;
            }
            const mime = /\.jpe?g$/i.test(fileName) ? 'image/jpeg' : /\.webp$/i.test(fileName) ? 'image/webp' : 'image/png';
            const url = await _nai_blobToDataUrl(new Blob([imageBytes], { type: mime }));
            if (!allImages) return url;
            extracted.push(url);
        }
        offset += 45 + fileNameLength + extraLength + commentLength;
    }

    if (allImages) return extracted;
    // 在 zip 字节流中定位 PNG 签名 (89 50 4E 47)
    let pngStart = -1;
    for (let i = 0; i < uint8.length - 8; i++) {
        if (uint8[i] === 0x89 && uint8[i+1] === 0x50 && uint8[i+2] === 0x4E && uint8[i+3] === 0x47) {
            pngStart = i;
            break;
        }
    }

    if (pngStart >= 0) {
        // 找到 PNG IEND 标记来精确截取
        let pngEnd = uint8.length;
        for (let i = pngStart + 8; i < uint8.length - 8; i++) {
            // IEND chunk: 49 45 4E 44
            if (uint8[i] === 0x49 && uint8[i+1] === 0x45 && uint8[i+2] === 0x4E && uint8[i+3] === 0x44) {
                pngEnd = i + 8; // IEND(4) + CRC(4)
                break;
            }
        }
        const pngBlob = new Blob([uint8.slice(pngStart, pngEnd)], { type: 'image/png' });
        return await _nai_blobToDataUrl(pngBlob);
    }

    // 没找到 PNG，尝试找 JPEG 签名 (FF D8 FF)
    for (let i = 0; i < uint8.length - 3; i++) {
        if (uint8[i] === 0xFF && uint8[i+1] === 0xD8 && uint8[i+2] === 0xFF) {
            const jpgBlob = new Blob([uint8.slice(i)], { type: 'image/jpeg' });
            return await _nai_blobToDataUrl(jpgBlob);
        }
    }

    // 异常响应不能伪装成已生成的图片。
    throw new Error('NovelAI 返回的文件中未找到可读取的图片');
}

// 从 base64 字符串解析为图片 DataURL
function _image_base64Kind(b64) {
    const value = String(b64 || '').replace(/^data:[^,]+,/, '').trim();
    if (value.startsWith('iVBOR')) return 'image/png';
    if (value.startsWith('/9j/')) return 'image/jpeg';
    if (value.startsWith('UklGR')) return 'image/webp';
    if (value.startsWith('R0lGOD')) return 'image/gif';
    if (value.startsWith('UEsDB')) return 'application/zip';
    return '';
}

function parseOvoImageDataUrl(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
    return match ? { mediaType: match[1].toLowerCase(), data: match[2] } : null;
}

function normalizeMultimodalPart(part, protocol) {
    if (!part || typeof part !== 'object') return part;
    if (part.type === 'text') return protocol === 'gemini' ? { text: part.text || '' } : { type: 'text', text: part.text || '' };
    if (protocol === 'anthropic' && part.type === 'image' && part.source) return part;
    if (protocol === 'gemini' && (part.inlineData || part.fileData)) return part;
    const raw = part.image_url?.url || part.url || '';
    const data = parseOvoImageDataUrl(raw);
    if (protocol === 'anthropic') {
        if (data) return { type: 'image', source: { type: 'base64', media_type: data.mediaType, data: data.data } };
        return { type: 'image', source: { type: 'url', url: raw } };
    }
    if (protocol === 'gemini') {
        if (data) return { inlineData: { mimeType: data.mediaType, data: data.data } };
        return { fileData: { fileUri: raw } };
    }
    return part;
}

function applyConfiguredImageMode(messages, mode) {
    if (!mode) return messages;
    return (messages || []).map(message => ({
        ...message,
        content: Array.isArray(message.content) ? message.content.map(part => {
            if (part?.type !== 'image_url') return part;
            const raw = part.image_url?.url || '';
            const data = parseOvoImageDataUrl(raw);
            if (mode === 'reject' || mode === 'description') throw new Error(mode === 'reject' ? '当前 API 节点被用户设置为不发送图片' : '当前 API 节点只接收图片描述，但本次调用没有可替代的描述');
            if (mode === 'url') {
                if (data) throw new Error('当前 API 节点被用户设置为仅发送图片 URL，但本次图片只有 Base64 数据');
                return part;
            }
            if (mode === 'anthropic_base64' && data) return { type: 'image', source: { type: 'base64', media_type: data.mediaType, data: data.data } };
            if (mode === 'gemini_inline' && data) return { inlineData: { mimeType: data.mediaType, data: data.data } };
            return part;
        }) : message.content
    }));
}

function toAnthropicMessages(messages) {
    const system = [];
    const converted = [];
    (messages || []).forEach(message => {
        if (message.role === 'system' || message.role === 'developer') {
            const content = typeof message.content === 'string' ? message.content : (message.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n');
            if (content) system.push(content); return;
        }
        const role = message.role === 'assistant' ? 'assistant' : 'user';
        const content = Array.isArray(message.content) ? message.content.map(part => normalizeMultimodalPart(part, 'anthropic')) : message.content;
        const previous = converted[converted.length - 1];
        const sourceIds = message.__ovoMessageId ? [message.__ovoMessageId] : (message.__ovoMessageIds || []);
        if (previous?.role === role) {
            const oldParts = Array.isArray(previous.content) ? previous.content : [{ type: 'text', text: previous.content || '' }];
            const newParts = Array.isArray(content) ? content : [{ type: 'text', text: content || '' }];
            previous.content = oldParts.concat(newParts);
            if (sourceIds.length) previous.__ovoMessageIds = [...(previous.__ovoMessageIds || []), ...sourceIds];
        } else converted.push({ role, content, ...(sourceIds.length ? { __ovoMessageIds: sourceIds } : {}) });
    });
    return { system: system.join('\n\n'), messages: converted };
}

function toGeminiContents(messages) {
    const system = [];
    const contents = [];
    (messages || []).forEach(message => {
        if (message.role === 'system' || message.role === 'developer') {
            const text = typeof message.content === 'string' ? message.content : (message.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n');
            if (text) system.push(text); return;
        }
        const role = message.role === 'assistant' ? 'model' : 'user';
        const parts = Array.isArray(message.content) ? message.content.map(part => normalizeMultimodalPart(part, 'gemini')) : [{ text: message.content || '' }];
        const previous = contents[contents.length - 1];
        const sourceIds = message.__ovoMessageId ? [message.__ovoMessageId] : (message.__ovoMessageIds || []);
        const prefill = message.__ovoReplyPrefill;
        if (previous?.role === role && !prefill && !previous.__ovoReplyPrefill) {
            previous.parts.push(...parts);
            if (sourceIds.length) previous.__ovoMessageIds = [...(previous.__ovoMessageIds || []), ...sourceIds];
        } else contents.push({ role, parts, ...(prefill ? { __ovoReplyPrefill: prefill } : {}), ...(sourceIds.length ? { __ovoMessageIds: sourceIds } : {}) });
    });
    return { systemInstruction: system.length ? { parts: [{ text: system.join('\n\n') }] } : undefined, contents };
}

function getLatestConversationTurnIds(history) {
    const list = Array.isArray(history) ? history : [];
    let lastAssistantIndex = -1;
    list.forEach((message, index) => {
        if (message && (message.role === 'assistant' || message.role === 'char')) lastAssistantIndex = index;
    });
    return list.slice(lastAssistantIndex + 1)
        .filter(message => message && message.role === 'user' && message.id && !message.excludeFromContext && !message.isContextDisabled)
        .map(message => message.id);
}

function protectLatestConversationTurn(messages, latestTurnIds) {
    const ids = new Set((latestTurnIds || []).filter(Boolean));
    if (!ids.size) return { messages: Array.isArray(messages) ? messages : [], protectedCount: 0 };
    const list = Array.isArray(messages) ? [...messages] : [];
    const currentTurn = [];
    const remaining = [];
    list.forEach(message => {
        if (message && ids.has(message.__ovoMessageId)) currentTurn.push(message);
        else remaining.push(message);
    });
    if (currentTurn.length !== ids.size) return { messages: list, protectedCount: currentTurn.length };

    // Real assistant prefill must remain the final message. Other injected rules/triggers
    // belong before the real current user turn so they cannot displace it as the trigger.
    let prefill = null;
    for (let index = remaining.length - 1; index >= 0; index--) {
        const message = remaining[index];
        if (message && message.role === 'assistant' && !message.__ovoMessageId) {
            prefill = remaining.splice(index, 1)[0];
            break;
        }
    }
    remaining.push(...currentTurn);
    if (prefill) remaining.push(prefill);
    return { messages: remaining, protectedCount: currentTurn.length };
}

function validateAndStripLatestTurnProtection(body, protocol, latestTurnIds) {
    const expected = new Set((latestTurnIds || []).filter(Boolean));
    const entries = protocol === 'gemini' ? (body && body.contents || []) : (body && body.messages || []);
    const positions = [];
    entries.forEach((entry, index) => {
        const ids = entry && (entry.__ovoMessageIds || (entry.__ovoMessageId ? [entry.__ovoMessageId] : []));
        ids.forEach(id => { if (expected.has(id)) positions.push({ id, index, role: entry.role }); });
    });
    const found = new Set(positions.map(item => item.id));
    const missingIds = [...expected].filter(id => !found.has(id));
    const lastProtectedIndex = positions.length ? Math.max(...positions.map(item => item.index)) : -1;
    const laterConversational = entries.slice(lastProtectedIndex + 1).filter(entry => {
        if (!entry) return false;
        if (protocol === 'gemini') return entry.role === 'user';
        return entry.role === 'user';
    });
    const valid = expected.size > 0 && missingIds.length === 0 && laterConversational.length === 0;

    stripLatestTurnProtectionMetadata(body);
    return { valid, missingIds, protectedCount: found.size, roles: entries.map(entry => entry && entry.role || '') };
}

function stripLatestTurnProtectionMetadata(value) {
    if (!value || typeof value !== 'object') return value;
    delete value.__ovoMessageId;
    delete value.__ovoMessageIds;
    Object.values(value).forEach(stripLatestTurnProtectionMetadata);
    return value;
}

const GEMINI_4_MODEL = /(?:^|[^a-z0-9])gemini-4(?=$|[^a-z0-9])/i;

function getGeminiThinkingLevels(model) {
    const name = String(model || '').toLowerCase();
    if (/(?:^|[^a-z0-9])gemini-4-(?:argon|carbon)(?=$|[^a-z0-9])/.test(name)) return ['low', 'medium', 'high'];
    if (/(?:^|[^a-z0-9])gemini-4-(?:hydrogen|neon)(?=$|[^a-z0-9])/.test(name)) return ['low', 'medium', 'high', 'max'];
    if (!/gemini-3/.test(name)) return null;
    if (/gemini-3\.(?:7|8)-flash/.test(name) || /gemini-3\.1-pro/.test(name)) return ['low', 'medium', 'high'];
    if (/gemini-3-pro/.test(name)) return ['low', 'high'];
    if (/gemini-3\.1-flash-lite-image/.test(name)) return ['minimal', 'high'];
    return ['minimal', 'low', 'medium', 'high'];
}

function applyNativeThinkingConfig(body, protocol, model, thinking) {
    if (!thinking || typeof thinking !== 'object') return;
    const enabled = thinking.enabled !== false;
    const effort = thinking.effort || 'auto';
    if (protocol === 'anthropic') {
        if (!enabled) {
            delete body.thinking;
            delete body.output_config;
        } else if (/claude-(?:3[-.]7|3-5|3\.5)/i.test(model || '')) {
            const budgets = { minimal: 1024, low: 2048, medium: 4096, high: 8192, max: 16384 };
            const budget_tokens = effort === 'auto' ? 4096 : (budgets[effort] || 4096);
            body.thinking = { type: 'enabled', budget_tokens };
            body.max_tokens = Math.max(body.max_tokens || 4096, budget_tokens + 1024);
        } else {
            body.thinking = { type: 'adaptive' };
            if (effort !== 'auto') body.output_config = { ...(body.output_config || {}), effort };
        }
    } else if (protocol === 'gemini') {
        body.generationConfig ||= {};
        const isGemini4 = GEMINI_4_MODEL.test(model || '');
        const supported = getGeminiThinkingLevels(model);
        if (supported) {
            if (enabled && effort === 'auto') {
                // "由模型决定" means omitting the level, not forcing high.
                delete body.generationConfig.thinkingConfig;
                return;
            }
            let level = enabled ? effort : 'minimal';
            if (!supported.includes(level)) {
                const incompatible = thinking.incompatible || 'error';
                if (incompatible === 'lowest') level = supported[0];
                else if (incompatible === 'provider_default') {
                    delete body.generationConfig.thinkingConfig;
                    return;
                } else {
                    throw new Error(`${model || '当前 Gemini 模型'} 不支持思考等级“${level}”，请在思维链设置中选择兼容处理方式`);
                }
            }
            // 设置页的“最高”保存为 max，Gemini 4 原生接口使用 XHIGH。
            if (isGemini4) level = level === 'max' ? 'XHIGH' : level.toUpperCase();
            body.generationConfig.thinkingConfig = { thinkingLevel: level };
        }
        else if (!isGemini4) {
            const budgets = { minimal: 0, low: 1024, medium: 4096, high: 8192, max: 16384 };
            body.generationConfig.thinkingConfig = enabled ? (effort === 'auto' ? { includeThoughts: true } : { thinkingBudget: budgets[effort] ?? 4096, includeThoughts: true }) : { thinkingBudget: 0 };
        }
    } else if (protocol === 'deepseek') {
        body.thinking = { type: enabled ? 'enabled' : 'disabled' };
        if (enabled && effort !== 'auto') body.reasoning_effort = effort;
    } else if (enabled && effort !== 'auto') body.reasoning_effort = effort;
}

function applyApiGenerationParams(body, settings, protocol) {
    if (!settings?.generationParams || typeof settings.generationParams !== 'object') return body;
    const params = normalizeApiGenerationParams(settings.generationParams, false, settings.temperature);
    const isGemini = protocol === 'gemini';
    const isAnthropic = protocol === 'anthropic';
    const target = isGemini ? (body.generationConfig ||= {}) : body;
    const mappings = isGemini ? {
        temperature: 'temperature', topP: 'topP', topK: 'topK', maxOutputTokens: 'maxOutputTokens',
        frequencyPenalty: 'frequencyPenalty', presencePenalty: 'presencePenalty', seed: 'seed'
    } : isAnthropic ? {
        temperature: 'temperature', topP: 'top_p', topK: 'top_k', maxOutputTokens: 'max_tokens'
    } : {
        temperature: 'temperature', topP: 'top_p', topK: 'top_k', minP: 'min_p', maxOutputTokens: 'max_tokens',
        frequencyPenalty: 'frequency_penalty', presencePenalty: 'presence_penalty', repetitionPenalty: 'repetition_penalty',
        seed: 'seed'
    };
    const managedFields = isGemini
        ? ['temperature', 'topP', 'topK', 'minP', 'maxOutputTokens', 'frequencyPenalty', 'presencePenalty', 'repetitionPenalty', 'seed']
        : ['temperature', 'top_p', 'top_k', 'min_p', 'max_tokens', 'max_completion_tokens', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'seed'];
    managedFields.forEach(field => {
        if (!(isAnthropic && field === 'max_tokens')) delete target[field];
    });
    Object.entries(params).forEach(([key, entry]) => {
        const field = mappings[key];
        if (!field || !entry.enabled) return;
        const value = entry.value;
        if (value === '' || value === null || value === undefined || (Array.isArray(value) && !value.length)) return;
        target[field] = value;
    });
    if (isAnthropic && !params.maxOutputTokens?.enabled) body.max_tokens ||= 4096;
    return body;
}

function getReplyPrefillSupport(protocol, model) {
    const name = String(model || '').toLowerCase();
    if (GEMINI_4_MODEL.test(name) || /(?:^|[^a-z0-9])(?:gemini-3\.[678]-flash|claude-mythos-preview)(?=$|[^a-z0-9])/.test(name)) return 'unsupported';
    const claude = name.match(/(?:^|[^a-z0-9])claude-(?:(?:opus|sonnet|haiku|fable|mythos)-)?(\d+)(?:[.-](\d{1,2}))?(?=$|[^a-z0-9])(?![.-]\d{1,2}[a-z])/);
    if (!claude) return 'unknown';
    const major = Number(claude[1]);
    const minor = Number(claude[2] || 0);
    if (major >= 5 || (major === 4 && minor >= 6)) return 'unsupported';
    return protocol === 'anthropic' && major <= 4 ? 'supported' : 'unknown';
}

function buildCotReplyPrefill(quick) {
    return {
        role: 'assistant',
        content: quick ? '<thinking>\n跳过cot，专注回复\n</thinking>\n[finire]' : '<thinking>',
        __ovoReplyPrefill: quick ? 'quick' : 'builtin'
    };
}

function resolveReplyPrefill(body, protocol, model, retryMode, simulatedText, anthropicOptions) {
    const field = Array.isArray(body.messages) ? 'messages' : 'contents';
    const entries = body[field];
    if (!Array.isArray(entries) || !entries.some(entry => entry?.__ovoReplyPrefill)) return {};
    let support = getReplyPrefillSupport(protocol, model);
    if (support === 'supported' && (anthropicOptions?.output_config?.format || (anthropicOptions?.thinking && anthropicOptions.thinking.type !== 'disabled'))) {
        support = 'unsupported';
    }
    const kept = [];
    const instructions = [];
    let sent = false;
    let simulated = false;
    let quick = false;
    for (const entry of entries) {
        const kind = entry?.__ovoReplyPrefill;
        if (!kind) { kept.push(entry); continue; }
        const { __ovoReplyPrefill, ...message } = entry;
        quick ||= kind === 'quick';
        if (!retryMode && (support === 'supported' || (kind === 'custom' && support === 'unknown'))) {
            sent = true;
            kept.push(message);
            continue;
        }
        if (kind === 'quick') instructions.push('直接给出回复，省略思考过程。');
        if (retryMode === 'retry_simulated' || (!retryMode && kind === 'custom')) {
            const parts = message.parts || message.content;
            const text = Array.isArray(parts) ? parts.map(part => part?.text || '').join('') : parts;
            const instruction = retryMode && simulatedText?.trim() ? simulatedText : text;
            if (instruction && (kind === 'custom' || simulatedText?.trim())) {
                instructions.push(`请按以下开头或格式回复：\n${instruction}`);
                simulated = true;
            }
        }
    }
    body[field] = kept;
    if (!sent) {
        const lastTurn = kept.findLast(entry => entry && entry.role !== 'system' && entry.role !== 'developer');
        if (!lastTurn || lastTurn.role === 'assistant' || lastTurn.role === 'model') {
            const text = '[继续对话。]';
            kept.push(field === 'messages' ? { role: 'user', content: text } : { role: 'user', parts: [{ text }] });
        }
    }
    if (instructions.length) {
        const text = instructions.join('\n\n');
        if (field === 'messages') {
            kept.unshift({ role: 'system', content: text });
        } else {
            const system = body.systemInstruction || body.system_instruction || {};
            body.systemInstruction = { ...system, parts: [...(system.parts || []), { text }] };
            delete body.system_instruction;
        }
    }
    return { sent, simulated, quick };
}

function applyReplyThinkingConfig(body, protocol, model, thinking, prefill) {
    if (prefill.quick && protocol === 'gemini') {
        const levels = getGeminiThinkingLevels(model);
        thinking = levels ? { enabled: true, effort: levels[0] } : null;
    }
    applyNativeThinkingConfig(body, protocol, model, thinking);
}

async function sendWithReplyPrefillRetry(prepared, send, prepareRetry, cotRuntime, notify = true) {
    if (notify && prepared.prefill?.simulated) showToast('当前模型已改用提示词模拟预填');
    const response = await send(prepared);
    let mode = cotRuntime?.prefillFailure || 'auto';
    if (response.status !== 400 || !prepared.prefill?.sent || mode === 'error' || mode === 'fallback') return response;
    const error = await response.clone().text();
    const rejectedPrefill = /does not support (?:assistant message |model )?prefill|prefill[^\n]{0,60}(?:unsupported|not supported)|(?:must|should|ensure[^\n]{0,40})\s+end with (?:an? |the )?['"`\\]*user\b|last (?:message|turn) must (?:be|have(?: the)? role) (?:an? |the )?['"`\\]*user\b/i;
    if (!rejectedPrefill.test(error)) return response;
    if (mode === 'ask') mode = await resolveCotPerRequestChoice('预填不兼容处理', ['retry_without', 'retry_simulated', 'error']);
    if (mode === 'error') return response;
    const retry = prepareRetry(mode === 'auto' ? 'retry_without' : mode);
    if (notify && retry.prefill?.simulated) showToast('当前模型已改用提示词模拟预填');
    return send(retry);
}

function prepareAiProviderRequest(settings = {}, originalBody = {}, originalHeaders = {}, originalEndpoint = '', forceStream = false, prefillRetry = null) {
    if (originalBody.__ovoOutboundHistoryImages) originalBody = applyOutboundHistoryImagePolicy(originalBody, settings);
    if (settings._roleBinding) {
        if (settings._bindingError) throw new Error(settings._bindingError);
        originalBody = { ...originalBody, model: settings.model };
        if (!originalBody.messages && Array.isArray(originalBody.contents)) {
            const instruction = originalBody.systemInstruction || originalBody.system_instruction;
            originalBody.messages = [
                ...(instruction ? [{ role: 'system', content: (instruction.parts || []).map(part => part.text || '').join('\n') }] : []),
                ...originalBody.contents.map(content => ({ role: content.role === 'model' ? 'assistant' : 'user', content: (content.parts || []).map(part => {
                    if (part.text !== undefined) return { type: 'text', text: part.text };
                    const inline = part.inlineData || part.inline_data;
                    if (inline) return { type: 'image_url', image_url: { url: `data:${inline.mimeType || inline.mime_type};base64,${inline.data}` } };
                    return part.fileData?.fileUri ? { type: 'image_url', image_url: { url: part.fileData.fileUri } } : null;
                }).filter(Boolean), ...(content.__ovoReplyPrefill ? { __ovoReplyPrefill: content.__ovoReplyPrefill } : {}) }))
            ];
            const temperature = originalBody.generationConfig?.temperature;
            delete originalBody.contents; delete originalBody.systemInstruction; delete originalBody.system_instruction;
            delete originalBody.generationConfig;
            if (temperature !== undefined) originalBody.temperature = temperature;
        }
        originalEndpoint = getApiConfigEndpoint(settings, forceStream);
        originalHeaders = getApiConfigHeaders(settings);
    }
    const protocol = settings.apiProtocol || (settings.provider === 'gemini' ? 'gemini' : 'openai_chat');
    const provider = protocol === 'anthropic' ? 'anthropic' : protocol === 'gemini' ? 'gemini' : protocol === 'deepseek' ? 'deepseek' : (settings.provider || 'newapi');
    let body = JSON.parse(JSON.stringify(originalBody || {}));
    let endpoint = settings.chatEndpoint || originalEndpoint;
    let headers = { ...(originalHeaders || {}), ...(settings.customHeaders || {}) };
    const thinking = body.__ovoThinking; delete body.__ovoThinking;
    const prefill = resolveReplyPrefill(body, protocol, settings.model, prefillRetry?.mode, prefillRetry?.simulatedText, settings.customBody);
    const messages = applyConfiguredImageMode(Array.isArray(body.messages) ? body.messages : [], settings.imageMode || '');
    if (protocol === 'anthropic') {
        const converted = toAnthropicMessages(messages);
        body = { model: body.model || settings.model, max_tokens: body.max_tokens || body.maxTokens || 4096, messages: converted.messages, ...(converted.system ? { system: converted.system } : {}), ...(originalBody.temperature !== undefined ? { temperature: originalBody.temperature } : {}), stream: forceStream || settings.streamEnabled, ...(settings.customBody || {}) };
        endpoint = endpoint && /\/messages(?:\?|$)/.test(endpoint) ? endpoint : `${settings.url.replace(/\/$/, '')}/v1/messages`;
        delete headers.Authorization;
        headers['x-api-key'] ||= getRandomValue(settings.key || ''); headers['anthropic-version'] ||= '2023-06-01'; headers['Content-Type'] = 'application/json';
    } else if (protocol === 'gemini') {
        if (messages.length) {
            const converted = toGeminiContents(messages);
            const { messages: _messages, ...extras } = body;
            body = { ...extras, contents: converted.contents, ...(converted.systemInstruction ? { systemInstruction: converted.systemInstruction } : {}), generationConfig: { ...(originalBody.generationConfig || {}), ...(originalBody.temperature !== undefined ? { temperature: originalBody.temperature } : {}) }, ...(settings.customBody || {}) };
        } else {
            body = { ...body, ...(settings.customBody || {}) };
            if (body.system_instruction && !body.systemInstruction) {
                body.systemInstruction = body.system_instruction;
                delete body.system_instruction;
            }
            if (Array.isArray(body.contents)) {
                body.contents = body.contents.map(content => ({
                    ...content,
                    parts: (content.parts || []).map(part => {
                        if (!part?.inline_data) return part;
                        const inline = part.inline_data;
                        const { inline_data: _legacyInline, ...rest } = part;
                        return { ...rest, inlineData: { mimeType: inline.mime_type || inline.mimeType, data: inline.data } };
                    })
                }));
            }
        }
        const method = forceStream || settings.streamEnabled ? 'streamGenerateContent' : 'generateContent';
        if (!endpoint || !/:generateContent|:streamGenerateContent/.test(endpoint)) endpoint = `${settings.url.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(settings.model)}:${method}?key=${encodeURIComponent(getRandomValue(settings.key || ''))}`;
        else endpoint = endpoint.replace(/:(?:streamGenerateContent|generateContent)/, `:${method}`);
    } else {
        body.messages = normalizeMessagesForProvider(messages, settings.provider);
        body = { ...body, ...(settings.customBody || {}) };
    }
    if (settings.chatEndpoint) endpoint = settings.chatEndpoint.replace(/\{model\}/g, encodeURIComponent(settings.model || '')).replace(/\{key\}/g, encodeURIComponent(getRandomValue(settings.key || '')));
    if (settings.authMode === 'none' || settings.authMode === 'custom') {
        delete headers.Authorization;
        delete headers['x-api-key'];
        endpoint = endpoint.replace(/([?&])(?:key|api_key)=[^&]*&?/i, (match, separator) => separator === '?' ? '?' : '').replace(/[?&]$/, '');
    }
    if (settings.authMode === 'x-api-key') {
        delete headers.Authorization;
        headers['x-api-key'] = getRandomValue(settings.key || '');
    } else if (settings.authMode === 'bearer' && settings.key) {
        headers.Authorization = `Bearer ${getRandomValue(settings.key)}`;
    } else if (settings.authMode === 'query' && settings.key && !/[?&](?:key|api_key)=/.test(endpoint)) {
        delete headers.Authorization;
        endpoint += `${endpoint.includes('?') ? '&' : '?'}key=${encodeURIComponent(getRandomValue(settings.key))}`;
    }
    applyApiGenerationParams(body, settings, protocol);
    applyReplyThinkingConfig(body, protocol, settings.model, thinking, prefill);
    if (protocol === 'anthropic' && /(?:^|[^a-z0-9])claude-(?:opus-(?:4[-.][78]|5)|sonnet-5|haiku-5|fable-5|mythos)(?=$|[^a-z0-9])/i.test(settings.model || '')) {
        // These Claude models reject custom sampling values, including the app's defaults.
        delete body.temperature;
        delete body.top_p;
        delete body.top_k;
    }
    if (settings.customBody?.[protocol === 'gemini' ? 'contents' : 'messages']) prefill.sent = false;
    return { body, headers, endpoint, provider, protocol, prefill };
}

function extractAiProviderResponse(data, provider, delta = false) {
    if (provider === 'gemini') {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        return {
            content: parts.filter(part => !part.thought).map(part => part.text || '').join(''),
            reasoning: parts.filter(part => part.thought).map(part => part.text || '').join(''),
            thoughtSignatures: parts.map(part => part.thoughtSignature).filter(Boolean)
        };
    }
    if (provider === 'anthropic') {
        const blocks = Array.isArray(data?.content) ? data.content : (data?.delta ? [data.delta] : []);
        return {
            content: blocks.filter(block => block.type === 'text' || block.type === 'text_delta').map(block => block.text || '').join(''),
            reasoning: blocks.filter(block => block.type === 'thinking' || block.type === 'thinking_delta').map(block => block.thinking || '').join('')
        };
    }
    const message = delta ? data?.choices?.[0]?.delta : data?.choices?.[0]?.message;
    const reasoningText = value => {
        if (typeof value === 'string') return value;
        if (Array.isArray(value)) return value.map(reasoningText).join('');
        if (value && typeof value === 'object') return reasoningText(value.text) || reasoningText(value.content);
        return '';
    };
    return {
        content: message?.content || '',
        reasoning: reasoningText(message?.reasoning_content) || reasoningText(message?.reasoning)
            || reasoningText(message?.reasoning_text) || reasoningText(message?.reasoning_details)
    };
}

function getApiConfigEndpoint(settings, stream = false) {
    if (settings.chatEndpoint) return settings.chatEndpoint;
    const url = String(settings.url || '').replace(/\/$/, '');
    if (settings.apiProtocol === 'anthropic') return `${url}/v1/messages`;
    if (settings.apiProtocol === 'gemini' || settings.provider === 'gemini') return `${url}/v1beta/models/${encodeURIComponent(settings.model || '')}:${stream ? 'streamGenerateContent' : 'generateContent'}?key=${encodeURIComponent(getRandomValue(settings.key || ''))}`;
    return `${url}/v1/chat/completions`;
}

function getApiConfigHeaders(settings) {
    if (settings.apiProtocol === 'gemini' || settings.provider === 'gemini') return { 'Content-Type': 'application/json' };
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${getRandomValue(settings.key || '')}` };
}

function _nai_resolveBase64Image(b64) {
    if (!b64 || typeof b64 !== 'string') return null;
    const value = b64.trim();
    if (/^https?:\/\//i.test(value) || value.startsWith('blob:')) return value;
    if (value.startsWith('data:image/')) return value;
    const mime = _image_base64Kind(value);
    return mime.startsWith('image/') ? `data:${mime};base64,${value.replace(/^data:[^,]+,/, '')}` : null;
}

function _image_base64ToBlob(b64, mimeType) {
    const value = String(b64 || '').replace(/^data:[^,]+,/, '').replace(/\s/g, '');
    const raw = atob(value);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: mimeType || _image_base64Kind(value) || 'application/octet-stream' });
}

function safeImageError(error, secrets = []) {
    let message = String(error?.message || error || '未收到生图结果');
    for (const secret of secrets) {
        if (secret?.trim?.().length >= 4) message = message.split(secret.trim()).join('[已隐藏]');
    }
    for (const config of [db.gptImageSettings, db.novelAiSettings, db.googleImageSettings, db.stabilityImageSettings]) {
        for (const value of [config?.key, config?.token]) {
            if (value?.trim?.().length >= 4) message = message.split(value.trim()).join('[已隐藏]');
        }
    }
    return message.replace(/https?:\/\/[^\s"<>]+/gi, '[链接已隐藏]')
        .replace(/(bearer\s+|sk-|AIza)[\w.+/=-]+/gi, '[已隐藏]')
        .replace(/((?:api[-_ ]?key|access_token|authorization|token|secret|key)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[已隐藏]')
        .replace(/[A-Za-z0-9+/=_-]{100,}/g, '[已隐藏长数据]').slice(0, 1800);
}
window.safeImageError = safeImageError;

// 只有明确拒绝的请求才允许继续换站。已提交但超时、断网、解析失败均不能再次自动扣费。
async function submitImageRequest(endpoint, options, settings) {
    const attempt = settings._requestState;
    if (options.signal?.aborted) throw options.signal.reason;
    if (attempt) attempt.submitted = true;
    const response = await fetch(endpoint, { ...options, ovoTrace: attempt?.trace || { path: '图片 › 生成图片' } });
    if (!response.ok) {
        if (attempt && [400, 401, 402, 403, 404, 405, 413, 415, 422, 429].includes(response.status)) attempt.submitted = false;
        return response;
    }
    return response;
}

function imageDelay(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const cancel = () => { clearTimeout(timer); reject(signal.reason); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
        signal?.addEventListener('abort', cancel, { once: true });
    });
}

// 只访问服务明确给出的同站查询地址。不同站的任务编号没有通用查询规则。
async function readImageResponse(response, endpoint, headers, signal, provider) {
    let query, task;
    for (let n = 0; ; n++) {
        const type = (response.headers?.get?.('content-type') || '').toLowerCase();
        if (type.startsWith('image/') || type.includes('application/octet-stream')) {
            const blob = await response.blob();
            if (type.startsWith('image/')) return { url: await _nai_blobToDataUrl(blob) };
            const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
            const mime = _image_base64Kind(btoa(String.fromCharCode(...bytes)));
            if (!mime.startsWith('image/')) throw new Error('生图站没有返回可识别的图片文件');
            return { url: await _nai_blobToDataUrl(blob.slice(0, blob.size, mime)) };
        }
        let data;
        try { data = response.status === 202 && !type.includes('json') ? JSON.parse(await response.text() || '{}') : await response.json(); }
        catch { throw new Error('生图站返回的内容无法解析，请检查生图地址和返回格式'); }
        const info = data?.data && !Array.isArray(data.data) && typeof data.data === 'object' ? data.data : data;
        const status = String(info?.status || data?.status || info?.state || '').toLowerCase();
        task = info?.task_id || info?.taskId || info?.job_id || data?.task_id || task;
        const note = task ? '（任务编号 ' + String(task).slice(0, 100) + '）' : '';
        if (data?.error || /^(failed|error|cancelled|canceled|rejected)$/.test(status)) {
            throw new Error((data?.error?.message || data?.message || info?.message || '生图站报告任务失败') + note);
        }
        const pending = /^(queued|pending|running|in_progress|processing|submitted|waiting|starting)$/.test(status);
        const path = info?.status_url || info?.poll_url || data?.status_url || data?.poll_url || data?.urls?.get ||
            (response.status === 202 && response.headers?.get?.('location'));
        if (!pending && !path && !task && !query && response.status !== 202) return data;
        if (!pending && (data?.candidates || await _image_extractFromJson(data))) return data;
        if (/^(completed|succeeded|success|done)$/.test(status)) throw new Error('任务已完成，但无法读取返回的图片' + note);
        if (path) {
            const base = new URL(endpoint, window.location?.href);
            const next = new URL(path, query || base);
            if (next.origin !== base.origin || next.username || next.password || !/^https?:$/.test(next.protocol)) {
                throw new Error('任务查询地址与生图站不一致，请到原站查看' + note);
            }
            query = next.href;
        }
        if (!query) throw new Error('生图站已受理，但没有提供可用的查询地址，请到原站核对' + note);
        if (n >= 90) throw new Error('等待任务结果超时，请到原站核对' + note);
        await imageDelay(Math.min(5000, 1500 + n * 500), signal);
        const auth = {};
        for (const [key, value] of Object.entries(headers || {})) {
            if (/^(authorization|x-goog-api-key|x-api-key)$/i.test(key)) auth[key] = value;
        }
        response = await fetch(query, { ovoTrace: { path: '图片 › 查询任务进度 › ' + provider }, method: 'GET', headers: auth, redirect: 'error', cache: 'no-store', signal });
        if (!response.ok) throw await _imageReadError(response, provider);
    }
}

async function validateImageResult(result, signal) {
    const src = result?.imageUrl;
    if (typeof src !== 'string' || !/^(data:image\/(?:png|jpe?g|webp|gif|avif);base64,|https?:\/\/|blob:)/i.test(src)) {
        throw new Error('返回内容不是可显示的图片，请检查生图站的生成记录');
    }
    if (typeof Image === 'undefined') return result;
    // 尽量将短期链接转成本地数据。站点禁止跨域读取时仍验证浏览器能否显示。
    const remote = !src.startsWith('data:');
    const controller = new AbortController();
    const stop = () => controller.abort(signal.reason);
    if (signal?.aborted) throw signal.reason;
    signal?.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('读取生图结果超时')), 45000);
    try {
        if (remote) {
            try {
                const response = await fetch(src, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
                if (!response.ok) throw new Error('图片下载失败');
                const blob = await response.blob();
                if (/^image\/(png|jpe?g|webp|gif|avif)$/i.test(blob.type)) {
                    result.imageUrl = await _nai_blobToDataUrl(blob);
                    if (result.originalImageUrl === src) result.originalImageUrl = result.imageUrl;
                }
            } catch { /* 允许无法跨域下载、但仍可显示的链接 */ }
            if (result.imageUrl === src) result.temporary = true;
        }
        await new Promise((resolve, reject) => {
            const image = new Image();
            const abort = () => { image.removeAttribute('src'); reject(controller.signal.reason); };
            if (controller.signal.aborted) return abort();
            controller.signal.addEventListener('abort', abort, { once: true });
            image.referrerPolicy = 'no-referrer';
            image.onload = () => image.naturalWidth && image.naturalHeight ? resolve() : image.onerror();
            image.onerror = () => reject(new Error('图片损坏或链接无法打开，请到生图站核对原图'));
            image.src = result.imageUrl;
        });
        return result;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
    }
}

async function _image_resolveCandidate(candidate) {
    if (!candidate) return null;
    if (typeof candidate === 'object') {
        candidate = candidate.b64_json || candidate.base64 || candidate.image_url?.url || candidate.image_url ||
            candidate.url || candidate.image || candidate.result || candidate.data;
    }
    if (typeof candidate !== 'string') return null;
    const value = candidate.trim();
    if (/^https?:\/\//i.test(value) || value.startsWith('blob:') || value.startsWith('data:image/')) return value;
    const kind = _image_base64Kind(value);
    if (kind === 'application/zip') return _nai_extractPngFromZipBlob(_image_base64ToBlob(value, kind));
    return _nai_resolveBase64Image(value);
}

async function _image_extractFromJson(data) {
    if (typeof data === 'string') return _image_resolveCandidate(data);
    const candidates = [
        Array.isArray(data?.data) ? data.data[0] : data?.data,
        ...(Array.isArray(data?.output) ? data.output : [data?.output]),
        data?.images?.[0], data?.result?.images?.[0], data?.result?.output?.[0], data?.data?.images?.[0],
        data?.data?.output?.[0], data?.data?.result?.images?.[0], data?.data?.result?.image,
        data?.choices?.[0]?.message?.images?.[0], data?.image_url, data?.result?.image_url, data?.data?.result,
        ...(Array.isArray(data?.data) ? data.data.slice(1) : []),
        data?.result?.image, data?.result, data?.image, data?.url, data?.b64_json
    ];
    for (const candidate of candidates) {
        const resolved = await _image_resolveCandidate(candidate);
        if (resolved) return resolved;
    }
    return null;
}

function _imageJoinUrl(base, path) {
    const value = String(base || '').trim();
    if (!value) return '';
    if (/\/(?:images\/(?:generations|edits)|generateContent|generate\/core|generate\/ultra)(?:\?|$)/i.test(value)) return value;
    if (value.replace(/\/$/, '').endsWith('/v1') && path.startsWith('/v1/')) return value.replace(/\/$/, '') + path.slice(3);
    return value.replace(/\/$/, '') + path;
}

function _imageGetAtmosphere(provider) {
    const groups = Array.isArray(db?.imageAtmosphereGroups) ? db.imageAtmosphereGroups : [];
    const group = groups.find(item => item && item.id === db.activeImageAtmosphereId && item.enabled !== false);
    if (!group) return { prompt: '', negativePrompt: '', name: '' };
    const providerPrompt = group.providerPrompts && group.providerPrompts[provider];
    return {
        name: group.name || '',
        prompt: [group.prompt, providerPrompt].filter(Boolean).join(', '),
        negativePrompt: group.negativePrompt || ''
    };
}

function _imageMergePrompt(basePrompt, provider, systemPrompt, negativePrompt) {
    // 历史“文字氛围组”继续保留在设置中供查看/编辑/导入导出，但它不是任何平台的
    // 原生 VIBE 能力，不能再跨平台静默改写用户的提示词。
    return {
        prompt: [systemPrompt, basePrompt].filter(Boolean).join(', '),
        negativePrompt: negativePrompt || '',
        atmosphere: ''
    };
}

async function _imageReadError(response, providerName) {
    let detail = '';
    try {
        const text = await response.text();
        try {
            const json = JSON.parse(text);
            detail = json?.error?.message || json?.message || json?.error || json?.code || text;
        } catch (_) {
            detail = text;
        }
    } catch (_) {}
    detail = String(detail || '').replace(/(?:Bearer\s*;?\s*|sk-)[A-Za-z0-9._-]{8,}/gi, '[已隐藏密钥]').slice(0, 300);
    const correlation = response.headers?.get?.('x-correlation-id');
    const suffix = correlation ? `；请求 ID：${correlation}` : '';
    if (response.status === 401 || response.status === 403) return new Error(`${providerName} 鉴权失败，请检查密钥和服务权限 (${response.status})${suffix}`);
    if (response.status === 402) return new Error(`${providerName} 额度不足 (402)${suffix}`);
    if (response.status === 429) return new Error(`${providerName} 请求过于频繁，请稍后再试 (429)${suffix}`);
    return new Error(`${providerName} 请求失败 (${response.status})${detail ? `：${detail}` : ''}${suffix}`);
}

// 仅调整本次请求，保留已保存的尺寸和第三方自定义模型的设置。
function _gptGenerationSize(modelId, size) {
    const dimensions = /^(\d+)x(\d+)$/.exec(size);
    const width = Number(dimensions?.[1] || 0);
    const height = Number(dimensions?.[2] || 0);
    const square = '1024x1024';
    if (modelId === 'dall-e-2') return ['256x256', '512x512', square].includes(size) ? size : square;
    if (modelId === 'dall-e-3') {
        if (width === height) return square;
        return width > height ? '1792x1024' : '1024x1792';
    }
    if (size === 'auto') return size;
    if (/^gpt-image-2(?:[.-]|$)/.test(modelId)) {
        const pixels = width * height;
        const longest = Math.max(width, height);
        if (width % 16 === 0 && height % 16 === 0 && longest <= 3840 &&
            longest <= 3 * Math.min(width, height) && pixels >= 655360 && pixels <= 8294400) return size;
    } else if (!/^gpt-image-1(?:[.-]|$)/.test(modelId) && modelId !== 'chatgpt-image-latest') {
        return size;
    }
    if (width === height) return square;
    return width > height ? '1536x1024' : '1024x1536';
}

// 按 GIF 数据块检查画面数量。扩展块和压缩像素中也可能出现图像分隔符。
function _gptIsAnimatedGif(bytes) {
    if (!/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) return false;
    const paletteSize = flags => flags & 128 ? 3 << ((flags & 7) + 1) : 0;
    let pos = 13 + paletteSize(bytes[10]);
    let frames = 0;
    while (pos < bytes.length) {
        const block = bytes[pos++];
        if (block === 0x3b) return frames >= 2;
        if (block === 0x2c) {
            pos += 9 + paletteSize(bytes[pos + 8]) + 1; // 图像描述、局部色表、初始码长
            if (!bytes[pos]) return false;
            frames++;
        } else if (block === 0x21) {
            pos++; // 扩展标签
        } else {
            return false;
        }
        while (bytes[pos]) pos += bytes[pos] + 1;
        pos++;
    }
    return false;
}

async function _gptReadAnimation(response, signal, endpoint, headers) {
    let blob;
    if (/^(image\/|application\/octet-stream)/i.test(response.headers?.get('content-type') || '')) {
        blob = await response.blob();
    } else {
        const data = await readImageResponse(response, endpoint, headers, signal, 'GPT');
        const source = await _image_extractFromJson(data);
        if (!source) throw new Error('生图服务没有返回动图，请确认模型和服务已开通 GIF 功能');
        if (source.startsWith('data:')) {
            blob = _image_base64ToBlob(source, 'image/gif');
        } else {
            // 中转服务返回的链接可能过期，先保存原文件，不向图片地址传递密钥。
            try {
                const file = await fetch(source, { signal, credentials: 'omit' });
                if (!file.ok) throw new Error();
                blob = await file.blob();
            } catch (error) {
                if (signal?.aborted) throw error;
                throw new Error('无法读取动图链接，请检查链接是否过期，或让生图服务直接返回图片数据');
            }
        }
    }
    if (!_gptIsAnimatedGif(new Uint8Array(await blob.arrayBuffer()))) {
        throw new Error('服务未返回有效的多帧 GIF，可能只生成了静态图。请检查模型和中转服务是否支持动图');
    }
    return _nai_blobToDataUrl(blob.slice(0, blob.size, 'image/gif'));
}

/**
 * 调用 GPT (DALL-E格式) 图像生成 API
 * @param {string} prompt - 提示词
 * @param {object} [overrideSettings] - 可选，覆盖 db.gptImageSettings 的参数
 * @returns {Promise<{imageUrl: string}>} - 返回图片 URL 或 DataURL
 */
async function generateGptImage(prompt, overrideSettings = {}, signal = null) {
    const settings = overrideSettings._hasCharacterContext ? Object.assign({}, overrideSettings) : Object.assign({}, db.gptImageSettings || {}, overrideSettings);
    const url = settings.url;
    const key = settings.key;
    if (!url) throw new Error('GPT生图 API URL 未配置');
    if (!key) throw new Error('GPT生图 API Key 未配置');
    if (!prompt || !prompt.trim()) throw new Error('提示词不能为空');

    const model = settings.model || 'dall-e-3';
    const modelId = model.split('/').pop().toLowerCase();
    const animated = settings.outputFormat === 'gif';
    const gifFields = {};
    if (animated) {
        if (/^(?:dall-e(?:-|$)|gpt-image-1(?:[.-]|$)|gpt-image-2(?:-|$|\.[0-5](?:-|$)))/.test(modelId)) {
            throw new Error('该模型不支持动图，请选择 gpt-image-2.6-flare 或 gpt-image-2.6-sunburst');
        }
        gifFields.output_format = 'gif';
        gifFields.frame_count = Number(settings.frameCount ?? 9);
        gifFields.frame_duration_ms = Number(settings.frameDurationMs ?? 200);
        if (!Number.isInteger(gifFields.frame_count) || gifFields.frame_count < 2 || gifFields.frame_count > 16 ||
            !Number.isInteger(gifFields.frame_duration_ms) || gifFields.frame_duration_ms < 20 || gifFields.frame_duration_ms > 2000) {
            throw new Error('动图需要 2 到 16 张画面，每张停留 0.02 到 2 秒');
        }
    }
    const faceReference = settings._faceLock ? await window.OvoFaceLock.reference(settings, 'gpt', signal) : null;
    
    // 优先读取角色覆盖尺寸
    let finalSize = settings.size;
    if (settings._hasCharacterContext || (typeof currentChatId !== 'undefined' && typeof currentChatType !== 'undefined' && currentChatType === 'private')) {
        const charObj = settings._hasCharacterContext ? settings._character : (typeof db !== 'undefined' && db.characters ? db.characters.find(c => c.id === currentChatId) : null);
        if (charObj && charObj.gptImageSizeOverride && charObj.gptImageSizeOverride.trim() !== '') {
            finalSize = charObj.gptImageSizeOverride;
        }
    }
    
    let defaultSize = '512x512';
    const sizeDefaults = settings._hasCharacterContext ? settings : db.gptImageSettings;
    if (sizeDefaults && Object.keys(sizeDefaults).length > 0 && !sizeDefaults.size) {
        defaultSize = '1024x1024';
    }
    let size = finalSize || defaultSize;
    if (animated) {
        size = 'auto'; // 由模型按画面数量分配尺寸，不套用静态图的像素下限。
    } else if (faceReference) {
        const dimensions = String(size).match(/^(\d+)x(\d+)$/);
        if (/^gpt-image-1/.test(modelId)) {
            if (!['auto', '1024x1024', '1024x1536', '1536x1024'].includes(size)) size = 'auto';
        } else if (size !== 'auto' && (!dimensions || Number(dimensions[1]) * Number(dimensions[2]) < 655360)) size = 'auto';
    } else {
        size = _gptGenerationSize(modelId, size);
    }
    const systemPrompt = settings.systemPrompt || '';
    const negativePrompt = settings.negativePrompt || '';

    // 智能拼接提示词（保留旧系统词与角色画师词）
    const promptParts = [];
    if (systemPrompt) promptParts.push(systemPrompt);
    
    if (settings._hasCharacterContext || (typeof currentChatId !== 'undefined' && typeof currentChatType !== 'undefined' && currentChatType === 'private')) {
        const charObj = settings._hasCharacterContext ? settings._character : (typeof db !== 'undefined' && db.characters ? db.characters.find(c => c.id === currentChatId) : null);
        if (charObj && charObj.gptArtistPrompt) {
            promptParts.push(charObj.gptArtistPrompt);
        }
    }
    
    promptParts.push(prompt.trim());

    const merged = _imageMergePrompt(promptParts.filter(Boolean).join(', '), 'gpt', '', negativePrompt);
    let finalPrompt = merged.prompt;
    if (merged.negativePrompt) finalPrompt = `${finalPrompt} --no ${merged.negativePrompt}`;
    if (faceReference) finalPrompt += _imageFaceReferenceInstruction(faceReference.images);

    const endpoint = faceReference && /\/images\/generations(?:\?|$)/i.test(url)
        ? url.replace(/\/images\/generations(?=\?|$)/i, '/images/edits')
        : _imageJoinUrl(url, faceReference ? '/v1/images/edits' : '/v1/images/generations');
    const headers = { Authorization: `Bearer ${key.trim()}` };
    let body;
    if (faceReference) {
        body = new FormData();
        body.append('model', model);
        body.append('prompt', finalPrompt);
        body.append('n', '1');
        body.append('size', size);
        for (const [name, value] of Object.entries(gifFields)) body.append(name, String(value));
        const imageField = faceReference.images.length > 1 ? 'image[]' : 'image';
        for (const { data, mimeType, subject } of faceReference.images) {
            const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
            body.append(imageField, _image_base64ToBlob(data, mimeType), `${subject}-reference.${extension}`);
        }
        if (/^gpt-image-1(?:\.5)?$/.test(modelId)) body.append('input_fidelity', 'high');
    } else {
        headers['Content-Type'] = 'application/json';
        const request = { model, prompt: finalPrompt, n: 1, size, ...gifFields };
        // GPT Image 默认返回图片编码，显式指定旧版返回格式会被拒绝。
        if (!animated && !modelId.startsWith('gpt-image-') && modelId !== 'chatgpt-image-latest') {
            request.response_format = 'b64_json';
        }
        body = JSON.stringify(request);
    }

    console.log('[GPT Image] 发送生图请求:', { endpoint, model, size, prompt: finalPrompt });

    const response = await submitImageRequest(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: signal
    }, settings);

    if (!response.ok) {
        const error = await _imageReadError(response, animated ? 'GIF 动图' : 'GPT 生图');
        if (animated && [400, 403, 422].includes(response.status)) {
            error.message = '请确认所选模型和服务已开通 GIF 动图。' + error.message;
        }
        throw error;
    }

    const imageUrl = animated ? await _gptReadAnimation(response, signal, endpoint, headers) : await _image_extractFromJson(await readImageResponse(response, endpoint, headers, signal, 'GPT'));

    if (!imageUrl) {
        throw new Error('响应数据中没有有效的图片链接或Base64数据');
    }

    console.log('[GPT Image] ✅ 生图成功');
    return { imageUrl, provider: 'gpt', model, size, atmosphere: merged.atmosphere, faceLock: faceReference?.metadata || null,
        ...(animated ? { mimeType: 'image/gif' } : {}) };
}

const IMAGE_PROVIDERS = {
    gpt: { settingsKey: 'gptImageSettings', label: 'GPT / DALL-E', callSetting: 'vcGptDrawEnabled' },
    novelai: { settingsKey: 'novelAiSettings', label: 'NovelAI', callSetting: 'vcNovelAiEnabled' },
    google: { settingsKey: 'googleImageSettings', label: 'Google Gemini', callSetting: 'vcGoogleImageEnabled' },
    stability: { settingsKey: 'stabilityImageSettings', label: 'Stability AI', callSetting: 'vcStabilityImageEnabled' }
};

function getImageProviderOrder() {
    const providers = Object.keys(IMAGE_PROVIDERS);
    if (Array.isArray(db.imageProviderOrder)) {
        return [...new Set(db.imageProviderOrder.filter(provider => providers.includes(provider)))];
    }
    // 旧设置按原来的单服务路由选出首选项，空数组则明确表示全部关闭。
    const enabled = providers.filter(provider => db[IMAGE_PROVIDERS[provider].settingsKey]?.enabled);
    return enabled.includes(db.activeImageProvider) ? [db.activeImageProvider] : enabled.slice(0, 1);
}

function isImageProviderConfigured(provider) {
    const settings = db[IMAGE_PROVIDERS[provider].settingsKey];
    if (provider === 'novelai') return !!settings?.token || settings?.authMode === 'none';
    if (provider === 'gpt') return !!(settings?.url && settings?.key);
    return !!settings?.key;
}

function getVideoCallImageProviders(chat) {
    return getImageProviderOrder().filter(provider => chat?.[IMAGE_PROVIDERS[provider].callSetting] && isImageProviderConfigured(provider));
}

async function generateImageAttempt(generator, prompt, settings, signal, timeoutMs) {
    if (signal?.aborted) throw signal.reason;
    if (!(timeoutMs > 0) && !signal) return generator(prompt, settings);

    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(new Error('生图请求超时')), timeoutMs) : null;
    const interrupted = new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    try {
        return await Promise.race([interrupted, generator(prompt, settings, controller.signal)]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

async function generateImageDispatch(prompt, signal = null, context = null, inspect = {}) {
    const op = inspect.op || globalThis.ApiCallInspector?.operation();
    const generators = { gpt: generateGptImage, novelai: generateNovelAiImage, google: generateGoogleImage, stability: generateStabilityImage };
    const attempts = context == null ? getImageProviderOrder().map(provider => ({ provider, settings: {} }))
        : Array.isArray(context) ? context : [context];
    const selected = attempts.filter(({ provider }) => Object.hasOwn(generators, provider));
    if (!selected.length) throw new Error('未开启任何生图引擎，请先在 API 设置中选择生图服务');
    if (!prompt?.trim()) throw new Error('提示词不能为空');

    const timeoutMs = Number(db.imageGenTimeout) * 1000;
    const failures = [];
    for (const { provider, settings } of selected) {
        const state = { submitted: false, trace: { ...inspect, op,
            path: (inspect.path || (context && !Array.isArray(context) ? '生图设置 › 测试生成' : '图片 › 生成图片')) + ' › ' + provider,
            retry: failures.length ? '前一服务未接单，切换服务' : '' } };
        const label = IMAGE_PROVIDERS[provider].label;
        try {
            if (signal?.aborted) throw signal.reason;
            if (settings._faceLock && !window.OvoFaceLock.supported(provider, settings)) {
                throw new Error('当前生图模型不支持锁脸，请选择支持人物参考的模型，或关闭对应的生图锁脸');
            }
            const result = await generateImageAttempt(async (text, config, abort) => {
                const output = await generators[provider](text, config, abort);
                return validateImageResult(output, abort);
            }, prompt, { ...settings, _requestState: state }, signal, timeoutMs);
            if (signal?.aborted) throw signal.reason;
            if (!result?.imageUrl) throw new Error('生图接口没有返回图片');
            return result;
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            const detail = safeImageError(error, [settings.key, settings.token]);
            error = Object.assign(new Error(detail), { imageProvider: label });
            if (state.submitted) throw error;
            error.preflight = true;
            // 已请求动图时，不能悄悄改用其他服务生成静态图。
            const gptSettings = settings._hasCharacterContext ? settings : { ...db.gptImageSettings, ...settings };
            if (selected.length === 1 || (provider === 'gpt' && gptSettings.outputFormat === 'gif')) throw error;
            failures.push(`${IMAGE_PROVIDERS[provider].label}：${error?.message || '生图失败'}`);
        }
    }
    throw Object.assign(new Error(failures.join('\n')), { preflight: true });
}

/**
 * 调用 NovelAI 图像生成 API
 * @param {string} prompt - 正面提示词 (英文 tag)
 * @param {object} [overrideSettings] - 可选，覆盖 db.novelAiSettings 的参数
 * @returns {Promise<{imageUrl: string}>} - 返回图片 DataURL
 */
async function generateNovelAiImage(prompt, overrideSettings = {}, signal = null) {
    const settings = overrideSettings._hasCharacterContext ? Object.assign({}, overrideSettings) : Object.assign({}, db.novelAiSettings || {}, overrideSettings);
    const token = settings.token;
    const authMode = settings.authMode || 'bearer';
    if (!token && authMode !== 'none') throw new Error('NovelAI Token 未配置');
    if (!prompt || !prompt.trim()) throw new Error('提示词不能为空');

    // 清理 Token 中可能的特殊字符
    const cleanToken = String(token || '').trim().replace(/[\r\n]/g, '');

    const customUrlEnabled = settings.customUrlEnabled || false;
    const customUrl = (settings.customUrl || '').trim();

    let model = settings.model || 'nai-diffusion-4-curated-preview';
    const resolution = settings.resolution || '832x1216';
    const [widthStr, heightStr] = resolution.split('x');
    const width = parseInt(widthStr) || 832;
    const height = parseInt(heightStr) || 1216;
    const sampler = settings.sampler || 'k_euler_ancestral';
    const steps = Number.isFinite(Number(settings.steps)) ? Number(settings.steps) : 28;
    const scale = Number.isFinite(Number(settings.scale)) ? Number(settings.scale) : 5;
    const systemPrompt = settings.systemPrompt || '';
    const artistTags = settings.artistTags || '';
    const negativePrompt = settings.negativePrompt || '';

    // 拼接最终 prompt：系统基础 Prompt + 画师串 + 用户 prompt。VIBE 走独立图片引用字段。
    const merged = _imageMergePrompt([artistTags, prompt].filter(Boolean).join(', '), 'novelai', systemPrompt, negativePrompt);
    const compat = window.NovelAiCompat;
    if (!compat) throw new Error('NovelAI 适配模块未加载，请刷新页面');
    const modernModel = /nai-diffusion-[45]/.test(model);
    const expanded = modernModel ? compat.prompts(merged.prompt, merged.negativePrompt, model, settings) : { prompt: merged.prompt, negativePrompt: merged.negativePrompt };
    const fullPrompt = expanded.prompt;
    const fullNegativePrompt = expanded.negativePrompt;
    if (modernModel && compat.catalog[model]) {
        if (!compat.catalog[model].quality.some(item => item.id === expanded.quality)) throw new Error('当前模型不支持所选质量预设，请使用 Standard 或关闭质量增强');
        if (!compat.catalog[model].negative.some(item => item.id === expanded.uc)) throw new Error('当前模型不支持所选负面预设，请调整负面预设后重试');
    }

    console.log('[NovelAI] 最终 Prompt:', fullPrompt);

    // inpainting 模型不能直接生成，回退到同版本普通模型
    if (model === 'nai-diffusion-3-inpainting') model = 'nai-diffusion-3';

    const modelFamily = window.NovelAiVibe?.modelFamily?.(model) || compat.family(model);
    const isV4 = modelFamily === 'v4';
    const isV5 = modelFamily === 'v5';
    const isModern = isV4 || isV5;
    const faceReference = settings._faceLock ? await window.OvoFaceLock.reference(settings, 'novelai', signal) : null;
    const configuredSeed = settings.seed === '' || settings.seed == null ? null : Number(settings.seed);
    if (configuredSeed !== null && (!Number.isInteger(configuredSeed) || configuredSeed < 0 || configuredSeed > 4294967295)) throw new Error('Seed 必须是 0 到 4294967295 的整数，或留空随机');
    const commonSeed = Number.isFinite(configuredSeed) ? Math.max(0, Math.trunc(configuredSeed)) : Math.floor(Math.random() * 0x100000000);
    const vibe = !faceReference && window.NovelAiVibe?.resolveForGeneration
        ? await window.NovelAiVibe.resolveForGeneration(model, settings, signal)
        : { images: [], information: [], strengths: [], groupName: '' };
    const precise = faceReference
        ? { images: [await compat.fitImage(faceReference.images[0].dataUrl, undefined, undefined, 'black', signal)], strengths: [0.8], fidelity: [1], descriptions: ['character'] }
        : window.NovelAiVibe?.resolvePreciseReferences
        ? await window.NovelAiVibe.resolvePreciseReferences(model, settings, signal)
        : { images: [], strengths: [], fidelity: [], descriptions: [] };
    const noiseSchedule = isV5 ? 'karras' : (settings.noiseSchedule || (isModern ? 'karras' : 'native'));
    const sampleCount = Math.max(1, Math.min(4, Math.trunc(Number(settings.nSamples) || 1)));
    if (isV5 && (!Number.isFinite(scale) || scale < 0 || scale > 10)) throw new Error('V5 的 Guidance 必须在 0 到 10 之间；请调整当前数值后重试');
    const qualityToggle = settings.qualityToggle !== false;
    const ucPreset = Number.isFinite(Number(settings.ucPreset)) ? Number(settings.ucPreset) : 0;
    if (!isModern && (ucPreset > 3 || settings.qualityPresetId === 'light')) throw new Error('V3 不支持所选预设，请使用原有负面预设与 Standard 质量预设');

    // 根据模型版本构建不同的请求体
    let requestBody;
    if (isModern) {
        requestBody = {
            input: fullPrompt,
            model: model,
            action: 'generate',
            parameters: {
                params_version: 4,
                width, height, scale, sampler, steps,
                seed: commonSeed,
                n_samples: sampleCount,
                ucPreset,
                qualityToggle,
                autoSmea: !!settings.autoSmea,
                dynamic_thresholding: false,
                controlnet_strength: 1,
                legacy: false,
                add_original_image: true,
                cfg_rescale: Number(settings.cfgRescale) || 0,
                noise_schedule: noiseSchedule,
                legacy_v3_extend: false,
                skip_cfg_above_sigma: null,
                use_coords: false,
                legacy_uc: false,
                normalize_reference_strength_multiple: true,
                characterPrompts: [],
                v4_prompt: {
                    caption: { base_caption: fullPrompt, char_captions: [] },
                    use_coords: false,
                    use_order: true
                },
                v4_negative_prompt: {
                    caption: { base_caption: fullNegativePrompt, char_captions: [] },
                    legacy_uc: false
                },
                negative_prompt: fullNegativePrompt,
                deliberate_euler_ancestral_bug: false,
                prefer_brownian: true
            }
        };
        requestBody.parameters.sm = !!settings.smea;
        requestBody.parameters.sm_dyn = !!settings.smeaDyn;
        const characterLimit = isV5 ? 22 : 6;
        const characters = (Array.isArray(settings.characterPrompts) ? settings.characterPrompts : [])
            .filter(item => item?.enabled !== false && String(item?.prompt || '').trim())
            .map(item => {
                const x = Number(item.center?.x);
                const y = Number(item.center?.y);
                return {
                    prompt: String(item.prompt).trim(), uc: String(item.uc || '').trim(),
                    center: {
                        x: Number.isFinite(x) ? (isV5 ? Math.min(1, Math.max(0, x)) : (Math.round(Math.min(0.9, Math.max(0.1, x)) * 5 - 0.5) * 2 + 1) / 10) : 0.5,
                        y: Number.isFinite(y) ? (isV5 ? Math.min(1, Math.max(0, y)) : (Math.round(Math.min(0.9, Math.max(0.1, y)) * 5 - 0.5) * 2 + 1) / 10) : 0.5
                    }
                };
            });
        if (characters.length > characterLimit) throw new Error(`当前模型最多 ${characterLimit} 个角色提示，已有 ${characters.length} 个；请调整角色列表，原数据不会被删除`);
        if (characters.length) {
            const useCoords = !!settings.characterUseCoords;
            requestBody.parameters.use_coords = useCoords;
            requestBody.parameters.characterPrompts = characters;
            requestBody.parameters.v4_prompt.use_coords = useCoords;
            requestBody.parameters.v4_prompt.use_order = settings.characterUseOrder !== false;
            requestBody.parameters.v4_prompt.caption.char_captions = characters.map(item => ({ char_caption: item.prompt, centers: [item.center] }));
            requestBody.parameters.v4_negative_prompt.caption.char_captions = characters.map(item => ({ char_caption: item.uc, centers: [item.center] }));
        }
        if (vibe.images.length) {
            requestBody.parameters.reference_image_multiple = vibe.images;
            requestBody.parameters.reference_strength_multiple = vibe.strengths;
        }
        if (precise.images.length) {
            requestBody.parameters.director_reference_images = precise.images;
            requestBody.parameters.director_reference_descriptions = precise.descriptions.map(description => ({ caption: { base_caption: description, char_captions: [] }, legacy_uc: false }));
            requestBody.parameters.director_reference_information_extracted = precise.images.map(() => 1);
            requestBody.parameters.director_reference_strength_values = precise.strengths;
            requestBody.parameters.director_reference_secondary_strength_values = precise.fidelity.map(value => 1 - value);
        }
        requestBody.parameters.tag_hint_qt = compat.hints[expanded.quality] ?? 0;
        requestBody.parameters.tag_hint_uc_preset = compat.hints[expanded.uc] ?? 0;
        delete requestBody.parameters.ucPreset;
        delete requestBody.parameters.qualityToggle;
        if (isV5) {
            requestBody.parameters.straight_alpha = settings.straightAlpha !== false;
            requestBody.parameters.tag_hint_transparent_background = !!settings.transparentBackground;
            requestBody.parameters.image_format = settings.imageFormat || 'png';
            delete requestBody.parameters.sm;
            delete requestBody.parameters.sm_dyn;
            delete requestBody.parameters.autoSmea;
            delete requestBody.parameters.skip_cfg_above_sigma;
        }
    } else {
        // V3 请求格式
        requestBody = {
            input: fullPrompt,
            model: model,
            action: 'generate',
            parameters: {
                width, height, scale, sampler, steps,
                seed: commonSeed,
                n_samples: sampleCount,
                ucPreset,
                qualityToggle,
                sm: !!settings.smea,
                sm_dyn: !!settings.smeaDyn,
                dynamic_thresholding: false,
                controlnet_strength: 1,
                legacy: false,
                add_original_image: false,
                cfg_rescale: Number(settings.cfgRescale) || 0,
                noise_schedule: noiseSchedule,
                negative_prompt: fullNegativePrompt
            }
        };
        if (vibe.images.length) {
            requestBody.parameters.reference_image_multiple = vibe.images;
            requestBody.parameters.reference_information_extracted_multiple = vibe.information;
            requestBody.parameters.reference_strength_multiple = vibe.strengths;
        }
    }

    const action = settings.action || 'generate';
    if (!['generate', 'img2img', 'infill'].includes(action)) throw new Error('不支持的 NovelAI 创作操作');
    requestBody.action = action;
    if (action !== 'generate') {
        if (!settings.initImage) throw new Error('请先选择原图');
        requestBody.parameters.image = await compat.fitImage(settings.initImage, width, height, isV5 ? 'transparent' : 'white', signal);
        requestBody.parameters.strength = Math.min(1, Math.max(0, Number.isFinite(Number(settings.strength)) ? Number(settings.strength) : 0.7));
        requestBody.parameters.noise = Math.min(1, Math.max(0, Number(settings.noise) || 0));
        requestBody.parameters.extra_noise_seed = commonSeed;
        if (!isV5) { requestBody.parameters.sm = false; requestBody.parameters.sm_dyn = false; }
        if (action === 'infill') {
            if (!settings.mask) throw new Error('请在原图上涂抹需要重绘的区域');
            requestBody.parameters.mask = await compat.fitImage(settings.mask, width, height, 'black', signal);
            if (isModern) requestBody.parameters.img2img = { strength: requestBody.parameters.strength, color_correct: true };
            const inpaintingModels = { 'nai-diffusion-4-curated-preview': 'nai-diffusion-4-curated-inpainting', 'nai-diffusion-5-curated': 'nai-diffusion-4-5-curated-inpainting' };
            requestBody.model = inpaintingModels[model] || model + '-inpainting';
            if (model === 'nai-diffusion-5-curated') throw new Error('V5 Curated 当前使用 V4.5 Curated 重绘；请在模型设置中明确选择 V4.5 Curated 后重试');
        }
    }
    if (settings.enhanceMax) {
        if (!isV5 || action !== 'img2img') throw new Error('Max Enhance 仅支持 V5 图生图');
        requestBody.parameters.upscaled_enhance = true;
    }
    const useStream = settings.generationMode === 'stream' || (settings.generationMode !== 'normal' && isModern);
    if (useStream) requestBody.parameters.stream = 'sse';
    const apiUrl = compat.endpoint(settings, useStream ? 'stream' : 'generate');
    const requestHeaders = compat.headers(settings, useStream ? 'text/event-stream' : 'application/json');
    const correlationId = requestHeaders['x-correlation-id'];
    console.log('[NovelAI] 发送生图请求:', { model: requestBody.model, modelFamily, width, height, steps, scale, sampler, correlationId });

    const response = await submitImageRequest(apiUrl, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(requestBody),
        signal: signal
    }, settings);

    console.log(`[NovelAI] 响应状态: ${response.status}, Content-Type: ${response.headers.get('content-type')}`);

    if (!response.ok) {
        const error = await _imageReadError(response, 'NovelAI');
        if (!error.message.includes(correlationId)) error.message += `；请求 ID：${correlationId}`;
        throw error;
    }

    // === 根据响应 Content-Type 选择解析策略 ===
    const contentType = response.headers.get('content-type') || '';
    let imageDataUrl = null;
    let imageResults = [];

    if (contentType.includes('text/event-stream') || contentType.includes('application/x-ndjson')) {
        try { imageResults = await compat.readSSE(response, settings.onProgress, signal); }
        catch (error) { if (error.name !== 'AbortError') error.message += `；请求 ID：${correlationId}`; throw error; }
        imageDataUrl = imageResults[0]?.imageUrl;
    } else if (contentType.includes('application/json') || response.status === 202) {
        // === JSON 响应（某些代理会返回 JSON） ===
        console.log('[NovelAI] 解析 JSON 响应...');
        const jsonData = await readImageResponse(response, apiUrl, requestHeaders, signal, 'NovelAI');
        if (Array.isArray(jsonData.images)) {
            for (const [index, item] of jsonData.images.entries()) {
                const image = await _image_resolveCandidate(item);
                if (image) imageResults.push({ imageUrl: image, seed: item?.seed, index: item?.index ?? index });
            }
        }
        imageDataUrl = imageResults[0]?.imageUrl || await _image_extractFromJson(jsonData);
        if (!imageDataUrl) {
            throw new Error('JSON 响应中未找到图片数据');
        }

    } else {
        // === 默认当 ZIP / 二进制 Blob 处理（V3 常见）===
        console.log('[NovelAI] 解析二进制/ZIP 响应...');
        const blob = await response.blob();
        const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
        const looksLikeImage = (head[0] === 0x89 && head[1] === 0x50)
            || (head[0] === 0xff && head[1] === 0xd8)
            || (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46);
        if ((blob.type && blob.type.startsWith('image/')) || looksLikeImage) {
            let typedBlob = blob;
            if (!blob.type.startsWith('image/')) {
                const mime = head[0] === 0xff ? 'image/jpeg' : (head[0] === 0x52 ? 'image/webp' : 'image/png');
                typedBlob = new Blob([await blob.arrayBuffer()], { type: mime });
            }
            imageDataUrl = await _nai_blobToDataUrl(typedBlob);
        } else {
            if (sampleCount > 1) {
                const urls = await _nai_extractPngFromZipBlob(blob, true);
                imageResults = urls.map((imageUrl, index) => ({ imageUrl, index }));
                imageDataUrl = imageResults[0]?.imageUrl;
            } else imageDataUrl = await _nai_extractPngFromZipBlob(blob);
        }
    }

    if (!imageDataUrl) {
        throw new Error('未能从响应中获取图片');
    }

    if (!imageResults.length) imageResults = [{ imageUrl: imageDataUrl, seed: commonSeed, index: 0 }];
    for (const result of imageResults) {
        if (!result.imageUrl.startsWith('http')) continue;
        try {
            const imgRes = await fetch(result.imageUrl, { signal });
            if (!imgRes.ok) throw new Error('图片下载失败');
            result.imageUrl = await _nai_blobToDataUrl(await imgRes.blob());
        } catch (error) {
            if (error.name === 'AbortError') throw error;
            console.warn('[NovelAI] 原图持久化失败，保留原链接');
        }
    }
    imageDataUrl = imageResults[0].imageUrl;

    console.log('[NovelAI] ✅ 生图成功');
    const snapshotParameters = { ...requestBody.parameters };
    delete snapshotParameters.reference_image_multiple;
    delete snapshotParameters.director_reference_images;
    delete snapshotParameters.image;
    delete snapshotParameters.mask;
    return {
        imageUrl: imageDataUrl, originalImageUrl: imageDataUrl, images: imageResults.length ? imageResults : [{ imageUrl: imageDataUrl, seed: commonSeed, index: 0 }], provider: 'novelai', model: requestBody.model,
        size: resolution, seed: imageResults[0]?.seed ?? commonSeed, vibeGroup: vibe.groupName || '', vibeCount: vibe.images.length,
        faceLock: faceReference?.metadata || null,
        mimeType: /^data:([^;,]+)/.exec(imageDataUrl)?.[1] || '', correlationId,
        requestSnapshot: {
            input: requestBody.input, model: requestBody.model, action: requestBody.action,
            parameters: snapshotParameters,
            referenceCount: vibe.images.length,
            preciseReferenceCount: precise.images.length,
            referenceStrengths: vibe.strengths,
            referenceInformationExtracted: isV4 ? undefined : vibe.information
        }
    };
}

function _imageFaceReferenceInstruction(images) {
    const identities = images.map(({ subject }, index) => `参考图 ${index + 1} 对应 ${subject === 'user' ? 'USER' : 'CHAR'}`);
    const pair = images.length === 2 ? '分别保留各自的脸型、五官、发型，不交换或融合两人的外貌。不要把人物代号写进画面。' : '';
    return '\n' + identities.join('，') + '。每张参考图只用于对应人物的身份与面部特征，其他出镜者各自保持独立的外貌。' + pair + '人物数量、位置、服装、表情、动作、背景和构图按上述场景描述生成。';
}

/** 使用 Google Gemini 原生图片模型生成图片。 */
async function generateGoogleImage(prompt, overrideSettings = {}, signal = null) {
    const settings = overrideSettings._hasCharacterContext ? Object.assign({}, overrideSettings) : Object.assign({}, db.googleImageSettings || {}, overrideSettings);
    const key = String(settings.key || '').trim();
    const baseUrl = String(settings.url || 'https://generativelanguage.googleapis.com').trim();
    const model = settings.model || 'gemini-3.1-flash-image';
    if (!key) throw new Error('Google 生图 API Key 未配置');
    if (!prompt || !prompt.trim()) throw new Error('提示词不能为空');
    const faceReference = settings._faceLock ? await window.OvoFaceLock.reference(settings, 'google', signal) : null;

    const merged = _imageMergePrompt(prompt.trim(), 'google', settings.systemPrompt || '', settings.negativePrompt || '');
    let finalPrompt = merged.prompt;
    if (merged.negativePrompt) finalPrompt += `\n\n画面中不要出现：${merged.negativePrompt}`;
    if (faceReference) finalPrompt += _imageFaceReferenceInstruction(faceReference.images);
    const endpoint = /:generateContent(?:\?|$)/.test(baseUrl)
        ? baseUrl
        : `${baseUrl.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const generationConfig = { responseModalities: ['TEXT', 'IMAGE'] };
    if (settings.aspectRatio) generationConfig.imageConfig = { aspectRatio: settings.aspectRatio };

    const inputParts = [{ text: finalPrompt }];
    for (const { mimeType, data } of faceReference?.images || []) inputParts.push({ inlineData: { mimeType, data } });
    const response = await submitImageRequest(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: inputParts }], generationConfig }),
        signal
    }, settings);
    if (!response.ok) throw await _imageReadError(response, 'Google 生图');
    const data = await readImageResponse(response, endpoint, { 'x-goog-api-key': key }, signal, 'Google Gemini');
    const parts = data?.candidates?.flatMap(candidate => candidate?.content?.parts || []) || [];
    const imagePart = parts.find(part => {
        const value = part?.inlineData || part?.inline_data;
        return value?.data && /^image\//i.test(value.mimeType || value.mime_type || 'image/png');
    });
    const inline = imagePart?.inlineData || imagePart?.inline_data;
    if (!inline?.data) {
        const compatible = await _image_extractFromJson(data);
        if (compatible) return { imageUrl: compatible, provider: 'google', model, faceLock: faceReference?.metadata || null };
        const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;
        throw new Error(reason ? `Google 未返回图片：${reason}` : 'Google 响应中未找到图片数据');
    }
    const mimeType = inline.mimeType || inline.mime_type || 'image/png';
    return {
        imageUrl: `data:${mimeType};base64,${inline.data}`,
        provider: 'google', model, size: settings.aspectRatio || '', atmosphere: merged.atmosphere,
        faceLock: faceReference?.metadata || null
    };
}

/** 使用 Stability Stable Image 接口生成图片。 */
async function generateStabilityImage(prompt, overrideSettings = {}, signal = null) {
    const settings = overrideSettings._hasCharacterContext ? Object.assign({}, overrideSettings) : Object.assign({}, db.stabilityImageSettings || {}, overrideSettings);
    if (settings._faceLock) throw new Error('当前 Stability 生图接口不支持锁脸，请选择支持人物参考的生图服务，或关闭该角色的生图锁脸');
    const key = String(settings.key || '').trim();
    const baseUrl = String(settings.url || 'https://api.stability.ai').trim();
    const service = settings.service === 'ultra' ? 'ultra' : 'core';
    if (!key) throw new Error('Stability API Key 未配置');
    if (!prompt || !prompt.trim()) throw new Error('提示词不能为空');

    const merged = _imageMergePrompt(prompt.trim(), 'stability', settings.systemPrompt || '', settings.negativePrompt || '');
    const endpoint = /\/stable-image\/generate\/(?:core|ultra)(?:\?|$)/.test(baseUrl)
        ? baseUrl
        : `${baseUrl.replace(/\/$/, '')}/v2beta/stable-image/generate/${service}`;
    const form = new FormData();
    form.append('prompt', merged.prompt);
    if (merged.negativePrompt) form.append('negative_prompt', merged.negativePrompt);
    form.append('output_format', settings.outputFormat || 'png');
    if (settings.aspectRatio) form.append('aspect_ratio', settings.aspectRatio);
    if (settings.stylePreset) form.append('style_preset', settings.stylePreset);
    if (settings.seed !== '' && settings.seed != null) form.append('seed', String(settings.seed));

    const response = await submitImageRequest(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, Accept: 'image/*' },
        body: form,
        signal
    }, settings);
    if (!response.ok) throw await _imageReadError(response, 'Stability');
    const contentType = response.headers.get('content-type') || '';
    let imageUrl;
    if (contentType.includes('application/json') || response.status === 202) imageUrl = await _image_extractFromJson(
        await readImageResponse(response, endpoint, { Authorization: 'Bearer ' + key }, signal, 'Stability'));
    else imageUrl = await _nai_blobToDataUrl(await response.blob());
    if (!/^(data:image\/|https?:\/\/|blob:)/i.test(imageUrl || '')) throw new Error('Stability 响应中未找到图片数据');
    return {
        imageUrl, provider: 'stability', model: `stable-image-${service}`,
        size: settings.aspectRatio || '', seed: settings.seed, atmosphere: merged.atmosphere
    };
}

/**
 * 使用已保存的 NovelAI 设置生成图片（便捷方法）
 * @param {string} prompt - 正面提示词
 * @returns {Promise<{imageUrl: string}>}
 */
async function novelAiGenerate(prompt) {
    if (!getImageProviderOrder().includes('novelai')) {
        throw new Error('NovelAI 生图未启用，请在 API 设置中开启');
    }
    return generateImageDispatch(prompt, null, { provider: 'novelai', settings: {} });
}

// 暴露给全局
window.showErrorModal = showErrorModal;
window.openImageViewer = openImageViewer;
window.getRandomValue = getRandomValue;
window.pad = pad;
window.formatTimeGap = formatTimeGap;
window.getLocalTimeInTimezone = getLocalTimeInTimezone;
window.filterHistoryForAI = filterHistoryForAI;
window.showToast = showToast;
window.showAppConfirmDialog = showAppConfirmDialog;
window.playSound = (typeof playSound !== 'undefined') ? playSound : null; // 防止循环依赖
window.generateGptImage = generateGptImage;
window.generateImageDispatch = generateImageDispatch;
window.generateNovelAiImage = generateNovelAiImage;
window.generateGoogleImage = generateGoogleImage;
window.generateStabilityImage = generateStabilityImage;
window.novelAiGenerate = novelAiGenerate;
window.writeOvoPngMetadata = writeOvoPngMetadata;
window.readOvoPngMetadata = readOvoPngMetadata;
