// js/modules/video_call.js

const CAMERA_ON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" class="bi bi-camera-video" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M0 5a2 2 0 0 1 2-2h7.5a2 2 0 0 1 1.983 1.738l3.11-1.382A1 1 0 0 1 16 4.269v7.462a1 1 0 0 1-1.406.913l-3.111-1.382A2 2 0 0 1 9.5 13H2a2 2 0 0 1-2-2V5zm11.5 5.175 3.5 1.556V4.269l-3.5 1.556v4.35zM2 4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h7.5a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H2z"/></svg>`;
const CAMERA_OFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" class="bi bi-camera-video-off" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M10.961 12.365a1.99 1.99 0 0 0 .522-1.103l3.11 1.382A1 1 0 0 0 16 11.731V4.269a1 1 0 0 0-1.406-.913l-3.111 1.382A2 2 0 0 0 9.5 3H4.272l.714 1H9.5a1 1 0 0 1 1 1v6a1 1 0 0 1-.144.518l.605.847zM1.428 4.18A.999.999 0 0 0 1 5v6a1 1 0 0 0 1 1h5.014l.714 1H2a2 2 0 0 1-2-2V5c0-.675.334-1.272.847-1.634l.58.814zM15 11.73l-3.5-1.555v-4.35L15 4.269v7.462zm-4.407 3.56-10-14 .814-.58 10 14-.814.58z"/></svg>`;

const VideoCallModule = {
    state: {
        isCallActive: false,
        callType: 'video', // 'video' or 'voice'
        timerInterval: null,
        seconds: 0,
        currentChat: null,
        currentCallContext: [], // 存储当前通话的消息记录
        startTime: 0,
        isAiSpeaking: false, // 防止用户连续输入
        isGenerating: false, // 标记是否正在请求AI生成
        replyRequestId: 0, // 防止已结束通话的旧回复写入新状态
        replyAbortController: null,
        initialAiResponse: null, // 存储开场白
        incomingChat: null, // 暂存来电对象
        isMinimized: false, // 是否处于悬浮窗模式
        hasEnteredCallScene: false, // 是否已进入通话界面（区分「等待中」与「已接通」）
        ringAudio: null, // 来电铃声 Audio 实例，用于循环播放与接通/拒绝时停止
        // 真实摄像头相关
        cameraStream: null,
        facingMode: 'user', // 'user' = 前置, 'environment' = 后置
        realCameraActive: false
    },

    stopRingSound: function() {
        if (this.state.ringAudio) {
            try {
                this.state.ringAudio.pause();
                this.state.ringAudio.currentTime = 0;
                this.state.ringAudio.src = '';
                this.state.ringAudio.load();
            } catch (e) {}
            this.state.ringAudio = null;
        }
    },

    // --- 真实摄像头相关 ---

    startRealCamera: async function() {
        const chat = this.state.currentChat;
        if (!chat || !chat.realCameraEnabled) return;
        if (this.state.callType !== 'video') return;

        const pip = document.getElementById('vc-user-camera-pip');
        const video = document.getElementById('vc-user-camera-video');
        if (!pip || !video) return;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: this.state.facingMode, width: { ideal: 480 }, height: { ideal: 640 } },
                audio: false
            });
            this.state.cameraStream = stream;
            this.state.realCameraActive = true;
            video.srcObject = stream;
            pip.style.display = 'block';

            // 初始化PIP拖拽
            this.initDraggable(pip);

            // 点击翻转摄像头
            pip.addEventListener('click', (e) => {
                if (pip.dataset.isDragging === 'true') return;
                this.flipCamera();
            });
        } catch (err) {
            console.error('[VideoCall] 摄像头启动失败:', err);
            showToast('摄像头启动失败，请检查权限设置');
            this.state.realCameraActive = false;
        }
    },

    stopRealCamera: function() {
        if (this.state.cameraStream) {
            this.state.cameraStream.getTracks().forEach(t => t.stop());
            this.state.cameraStream = null;
        }
        this.state.realCameraActive = false;
        this.state.facingMode = 'user';
        const pip = document.getElementById('vc-user-camera-pip');
        if (pip) {
            pip.style.display = 'none';
            pip.classList.remove('rear-camera');
        }
        const video = document.getElementById('vc-user-camera-video');
        if (video) video.srcObject = null;
    },

    flipCamera: async function() {
        if (!this.state.realCameraActive) return;

        // 切换方向
        this.state.facingMode = this.state.facingMode === 'user' ? 'environment' : 'user';

        // 停掉旧流
        if (this.state.cameraStream) {
            this.state.cameraStream.getTracks().forEach(t => t.stop());
        }

        const pip = document.getElementById('vc-user-camera-pip');
        const video = document.getElementById('vc-user-camera-video');

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: this.state.facingMode, width: { ideal: 480 }, height: { ideal: 640 } },
                audio: false
            });
            this.state.cameraStream = stream;
            video.srcObject = stream;

            if (this.state.facingMode === 'environment') {
                pip.classList.add('rear-camera');
            } else {
                pip.classList.remove('rear-camera');
            }
            showToast(this.state.facingMode === 'user' ? '已切换到前置摄像头' : '已切换到后置摄像头');
        } catch (err) {
            console.error('[VideoCall] 翻转摄像头失败:', err);
            showToast('切换摄像头失败');
            // 回退
            this.state.facingMode = this.state.facingMode === 'user' ? 'environment' : 'user';
        }
    },

    captureFrame: function() {
        if (!this.state.realCameraActive) return null;

        const video = document.getElementById('vc-user-camera-video');
        const canvas = document.getElementById('vc-camera-capture-canvas');
        if (!video || !canvas || video.readyState < 2) return null;

        // 压缩到 480 宽度
        const maxW = 480;
        const scale = Math.min(maxW / video.videoWidth, 1);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);

        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.6);
    },

    init: function() {
        // 绑定悬浮窗点击恢复
        const floatWindow = document.getElementById('vc-floating-window');
        if (floatWindow) {
            floatWindow.addEventListener('click', (e) => {
                // 如果是拖拽结束的点击，不触发恢复
                if (floatWindow.dataset.isDragging === 'true') return;
                this.maximizeCall();
            });
            
            // 初始化拖拽
            this.initDraggable(floatWindow);
        }

        // 绑定弹窗关闭按钮
        const closeBtn = document.getElementById('vc-type-close-btn');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.hideCallTypeModal());
        }

        // 绑定发起通话按钮
        const videoBtn = document.getElementById('vc-start-video-btn');
        if (videoBtn) {
            videoBtn.addEventListener('click', () => this.startCall('video'));
        }

        const voiceBtn = document.getElementById('vc-start-voice-btn');
        if (voiceBtn) {
            voiceBtn.addEventListener('click', () => this.startCall('voice'));
        }
        
        const historyBtn = document.getElementById('vc-history-btn');
        if (historyBtn) {
            historyBtn.addEventListener('click', () => {
                this.hideCallTypeModal();
                this.showHistoryModal();
            });
        }

        // 绑定挂断按钮
        const loadingHangupBtn = document.getElementById('vc-loading-hangup-btn');
        if (loadingHangupBtn) {
            loadingHangupBtn.addEventListener('click', () => this.endCall(true));
        }

        // 绑定加载场景最小化按钮（一拨出即可最小化）
        const loadingMinimizeBtn = document.getElementById('vc-loading-minimize-btn');
        if (loadingMinimizeBtn) {
            loadingMinimizeBtn.addEventListener('click', () => this.minimizeCall());
        }

        const callHangupBtn = document.getElementById('vc-call-hangup-btn');
        if (callHangupBtn) {
            callHangupBtn.addEventListener('click', () => this.endCall());
        }

        // 绑定摄像头开关 (模拟)
        const cameraBtn = document.getElementById('vc-camera-toggle-btn');
        if (cameraBtn) {
            cameraBtn.addEventListener('click', () => {
                const icon = cameraBtn.querySelector('.vc-c-icon-box');
                const isOff = icon.innerHTML.includes('bi-camera-video-off');
                
                if (isOff) {
                    icon.innerHTML = CAMERA_ON_SVG;
                    showToast('摄像头已开启');
                } else {
                    icon.innerHTML = CAMERA_OFF_SVG;
                    showToast('摄像头已关闭');
                }
            });
        }

        // 绑定说话按钮 -> 显示输入框
        const actionVoiceBtn = document.getElementById('vc-action-voice-btn');
        if (actionVoiceBtn) {
            actionVoiceBtn.addEventListener('click', () => {
                const overlay = document.getElementById('vc-input-overlay');
                const input = document.getElementById('vc-input-text');
                const chatArea = document.getElementById('vc-chat-container');
                
                overlay.style.display = 'flex';
                if (chatArea) {
                    // 稍微延迟滚动，等待 transition 开始
                    setTimeout(() => {
                        chatArea.scrollTo({ top: chatArea.scrollHeight, behavior: 'smooth' });
                    }, 50);
                }
                input.focus();
            });
        }

        // 绑定输入框发送 (仅回车) 和 帮助按钮
        const helpBtn = document.getElementById('vc-input-help-btn');
        const inputText = document.getElementById('vc-input-text');
        
        // 独立绑定帮助按钮
        if (helpBtn) {
            helpBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                showToast('括号()用来描述画面/环境音、点击头像触发回复');
            });
        }

        if (inputText) {
            const sendHandler = () => {
                const text = inputText.value.trim();
                if (text) {
                    this.sendUserAction(text);
                    inputText.value = '';
                    inputText.focus(); // 发送后保持聚焦
                }
            };

            // 绑定回车发送
            inputText.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') sendHandler();
            });
            
            // 点击遮罩层关闭
            document.getElementById('vc-input-overlay').addEventListener('click', (e) => {
                if (e.target.id === 'vc-input-overlay') {
                    e.target.style.display = 'none';
                }
            });
        }

        // 绑定保存NovelAI图片按钮
        const naiSaveBtn = document.getElementById('vc-nai-save-btn');
        if (naiSaveBtn) {
            naiSaveBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.saveNaiImage();
            });
        }

        // 绑定聊天区域收起/展开
        const chatToggleBtn = document.getElementById('vc-chat-toggle-btn');
        if (chatToggleBtn) {
            chatToggleBtn.addEventListener('click', () => this.toggleChatArea());
        }

        // 绑定头像点击触发回复
        const avatarBtn = document.getElementById('vc-call-avatar');
        if (avatarBtn) {
            avatarBtn.addEventListener('click', () => this.triggerAiReply());
        }

        // 绑定来电弹窗按钮
        const incomingAcceptBtn = document.getElementById('vc-incoming-accept-btn');
        if (incomingAcceptBtn) {
            incomingAcceptBtn.addEventListener('click', () => this.acceptCall());
        }

        const incomingRejectBtn = document.getElementById('vc-incoming-reject-btn');
        if (incomingRejectBtn) {
            incomingRejectBtn.addEventListener('click', () => this.rejectCall());
        }

        // --- 通话中断保护：监听页面退出/隐藏事件 ---
        const self = this;
        window.addEventListener('beforeunload', () => {
            self._saveInterruptData();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                self._saveInterruptData();
            }
        });
        // 启动时检查是否有中断的通话需要恢复
        this.restoreInterruptedCall();
    },

    // --- 通话中断保护方法 ---

    _saveInterruptData: function() {
        if (!this.state.isCallActive || !this.state.currentChat) return;
        if (!this.state.currentChat.saveCallOnInterrupt) return;
        if (this.state.currentCallContext.length === 0) return;

        const data = {
            chatId: this.state.currentChat.id,
            callType: this.state.callType,
            recordId: this.callAudio?.id,
            startTime: this.state.startTime,
            seconds: this.state.seconds,
            context: this.state.currentCallContext,
            savedAt: Date.now()
        };
        try {
            localStorage.setItem('vc_interrupt_data', JSON.stringify(data));
        } catch (e) {
            console.warn('[VideoCall] 保存中断数据失败:', e);
        }
    },

    _clearInterruptData: function() {
        try {
            localStorage.removeItem('vc_interrupt_data');
        } catch (e) {}
    },

    restoreInterruptedCall: async function() {
        let raw;
        try {
            raw = localStorage.getItem('vc_interrupt_data');
        } catch (e) { return; }
        if (!raw) return;

        // 立即清除，防止重复恢复
        this._clearInterruptData();

        let data;
        try {
            data = JSON.parse(raw);
        } catch (e) { return; }

        if (!data || !data.chatId || !data.context || data.context.length === 0) return;

        // 等待 db 加载完成
        const waitForDb = () => new Promise(resolve => {
            const check = () => {
                if (typeof db !== 'undefined' && db.characters) resolve();
                else setTimeout(check, 200);
            };
            check();
        });
        await waitForDb();

        let chat = db.characters.find(c => c.id === data.chatId);
        if (!chat) chat = (db.groups || []).find(g => g.id === data.chatId);
        if (!chat) return;
        if (!chat.saveCallOnInterrupt) return;

        // 检查是否已经有这个时间段的记录（避免重复）
        if (chat.callHistory && chat.callHistory.some(r => r.startTime === data.startTime)) return;

        const startTimeDate = new Date(data.startTime);
        const dateStr = `${startTimeDate.getFullYear()}/${startTimeDate.getMonth()+1}/${startTimeDate.getDate()} ${startTimeDate.getHours().toString().padStart(2,'0')}:${startTimeDate.getMinutes().toString().padStart(2,'0')}`;
        const durationStr = this.formatDuration(data.seconds);

        const callRecord = {
            id: data.recordId || Date.now().toString() + Math.random().toString(36).substr(2, 5),
            startTime: data.startTime,
            duration: data.seconds,
            type: data.callType,
            context: [...data.context],
            summary: "",
            interrupted: true
        };

        if (!chat.callHistory) chat.callHistory = [];
        chat.callHistory.push(callRecord);

        const summaryMsg = {
            id: `msg_${Date.now()}_${Math.random()}`,
            role: 'assistant',
            content: `[通话记录（非正常中断）：${dateStr}；${durationStr}；]`,
            timestamp: Date.now(),
            callRecordId: callRecord.id
        };
        chat.history.push(summaryMsg);

        if (typeof saveData === 'function') await saveData();

        if (typeof showToast === 'function') showToast('已恢复中断的通话记录，正在生成总结...');

        if (typeof renderMessages === 'function' && typeof currentChatId !== 'undefined' && currentChatId === chat.id) {
            renderMessages(false, true);
        }

        if (typeof generateCallSummary === 'function') {
            generateCallSummary(chat, data.context, '恢复中断通话后总结').then(async (summary) => {
                if (summary) {
                    callRecord.summary = summary;
                    summaryMsg.content = `[通话记录（非正常中断）：${dateStr}；${durationStr}；${summary}]`;
                    if (typeof saveData === 'function') await saveData();
                    if (typeof renderMessages === 'function' && typeof currentChatId !== 'undefined' && currentChatId === chat.id) {
                        renderMessages(false, false);
                    }
                    if (typeof showToast === 'function') showToast('中断通话总结已生成');
                }
            });
        }
    },

    // --- 悬浮窗逻辑 ---

    minimizeCall: function() {
        if (!this.state.isCallActive) return;

        this.state.isMinimized = true;

        const floatWindow = document.getElementById('vc-floating-window');
        const floatAvatar = document.getElementById('vc-float-avatar');
        const floatStatus = document.getElementById('vc-float-status');

        // 同步头像
        if (this.state.currentChat && floatAvatar) {
            const avatarUrl = this.state.currentChat.avatar || 'https://i.postimg.cc/1zsGZ85M/Camera_1040g3k831o3b7f1bkq105oaltnigkev8gp3kia8.jpg';
            floatAvatar.style.backgroundImage = `url('${avatarUrl}')`;
        }

        if (!this.state.hasEnteredCallScene) {
            // 拨出后等待中：隐藏加载场景，显示悬浮窗「正在连线…」
            const loadingScene = document.getElementById('vc-scene-loading');
            loadingScene.classList.add('vc-hidden');
            loadingScene.style.display = 'none';
            if (floatStatus) floatStatus.textContent = '正在连线...';
            if (floatWindow) {
                floatWindow.classList.remove('vc-float-connected');
                floatWindow.style.display = 'block';
            }
        } else {
            // 已接通：隐藏全屏通话界面，显示悬浮窗（计时）
            const callScene = document.getElementById('vc-scene-call');
            callScene.classList.add('vc-hidden');
            callScene.style.display = 'none';
            if (floatWindow) {
                floatWindow.classList.add('vc-float-connected');
                floatWindow.style.display = 'block';
            }
        }
    },

    maximizeCall: function() {
        if (!this.state.isCallActive) return;

        this.state.isMinimized = false;

        const floatWindow = document.getElementById('vc-floating-window');
        if (floatWindow) floatWindow.style.display = 'none';

        if (!this.state.hasEnteredCallScene) {
            // 等待中：恢复显示加载场景
            const loadingScene = document.getElementById('vc-scene-loading');
            loadingScene.style.display = 'flex';
            loadingScene.classList.remove('vc-hidden');
            loadingScene.style.opacity = 1;
        } else {
            // 已接通：检查是否需要切换回聊天室并显示通话界面
            if (this.state.currentChat && typeof currentChatId !== 'undefined') {
                if (currentChatId !== this.state.currentChat.id) {
                    if (typeof openChatRoom === 'function') {
                        let type = 'private';
                        if (this.state.currentChat.members) type = 'group';
                        openChatRoom(this.state.currentChat.id, type);
                    }
                }
            }
            const callScene = document.getElementById('vc-scene-call');
            callScene.style.display = 'flex';
            callScene.classList.remove('vc-hidden');
            callScene.style.opacity = 1;
        }
    },

    initDraggable: function(el) {
        let isDragging = false;
        let startX, startY, initialLeft, initialTop;
        let hasMoved = false;

        const onStart = (e) => {
            if (e.target.closest('.vc-minimize-btn')) return; // 忽略按钮点击
            
            isDragging = true;
            hasMoved = false;
            el.style.transition = 'none';
            
            const clientX = e.type === 'touchstart' ? e.touches[0].clientX : e.clientX;
            const clientY = e.type === 'touchstart' ? e.touches[0].clientY : e.clientY;
            
            startX = clientX;
            startY = clientY;
            
            const rect = el.getBoundingClientRect();
            initialLeft = rect.left;
            initialTop = rect.top;
            
            // 转换为 fixed 定位的 left/top (移除 right/bottom 影响)
            el.style.right = 'auto';
            el.style.bottom = 'auto';
            el.style.left = initialLeft + 'px';
            el.style.top = initialTop + 'px';
        };

        const onMove = (e) => {
            if (!isDragging) return;
            e.preventDefault();
            
            const clientX = e.type === 'touchmove' ? e.touches[0].clientX : e.clientX;
            const clientY = e.type === 'touchmove' ? e.touches[0].clientY : e.clientY;
            
            const dx = clientX - startX;
            const dy = clientY - startY;
            
            if (Math.abs(dx) > 5 || Math.abs(dy) > 5) hasMoved = true;
            
            el.style.left = (initialLeft + dx) + 'px';
            el.style.top = (initialTop + dy) + 'px';
        };

        const onEnd = () => {
            if (!isDragging) return;
            isDragging = false;
            el.style.transition = 'all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)';
            
            // 标记是否发生了拖拽，用于区分点击事件
            el.dataset.isDragging = hasMoved ? 'true' : 'false';
            setTimeout(() => el.dataset.isDragging = 'false', 100);

            // 吸附边缘逻辑
            const rect = el.getBoundingClientRect();
            const winWidth = window.innerWidth;
            const winHeight = window.innerHeight;
            
            let targetLeft = rect.left;
            let targetTop = rect.top;
            
            // 左右吸附
            if (rect.left + rect.width / 2 < winWidth / 2) {
                targetLeft = 10; // 左边距
            } else {
                targetLeft = winWidth - rect.width - 10; // 右边距
            }
            
            // 上下限制
            if (targetTop < 60) targetTop = 60; // 避开顶栏
            if (targetTop > winHeight - rect.height - 80) targetTop = winHeight - rect.height - 80; // 避开底栏
            
            el.style.left = targetLeft + 'px';
            el.style.top = targetTop + 'px';
        };

        el.addEventListener('mousedown', onStart);
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onEnd);
        
        el.addEventListener('touchstart', onStart, {passive: false});
        document.addEventListener('touchmove', onMove, {passive: false});
        document.addEventListener('touchend', onEnd);
    },

    openHistoryLayer(modal, isDelete = false) {
        const parent = document.getElementById('vc-history-modal');
        const trigger = isDelete ? document.activeElement : document.getElementById('video-call-btn');
        const marker = isDelete ? 'delete' : 'list';
        const controller = new AbortController();
        const options = { signal: controller.signal };
        const close = (fromBack = false) => {
            if (controller.signal.aborted) return;
            controller.abort();
            if (isDelete) {
                parent.inert = false;
                this.hideCallTypeModal();
            } else {
                this.stopHistoryAudio();
                modal.classList.remove('visible');
                modal.style.display = 'none';
            }
            if (!fromBack && history.state?.ovoCallLayer === marker) history.back();
            trigger?.focus({ preventScroll: true });
            if (!isDelete && document.activeElement !== trigger) document.getElementById('toggle-expansion-btn')?.focus({ preventScroll: true });
        };
        if (isDelete) {
            parent.inert = true;
            document.getElementById('vc-cancel-delete-btn').onclick = () => close();
        } else {
            document.getElementById('vc-history-close-btn').onclick = () => close();
        }
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', isDelete ? '删除通话记录' : '通话记录');
        modal.style.display = 'flex';
        modal.offsetHeight;
        modal.classList.add('visible');
        const first = document.getElementById(isDelete ? 'vc-cancel-delete-btn' : 'vc-history-close-btn');
        first.focus({ preventScroll: true });
        modal.addEventListener('click', e => {
            if (e.target === modal) close();
        }, options);
        document.addEventListener('keydown', e => {
            if (modal.inert) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopImmediatePropagation();
                close();
            } else if (e.key === 'Tab') {
                const focusable = [...modal.querySelectorAll('button:enabled,[tabindex="0"]')].filter(el => !el.closest('[inert]'));
                const index = focusable.indexOf(document.activeElement);
                if (index < 0 || (e.shiftKey ? index === 0 : index === focusable.length - 1)) {
                    e.preventDefault();
                    focusable[e.shiftKey ? focusable.length - 1 : 0]?.focus();
                }
            }
        }, { ...options, capture: true });
        try {
            history.pushState({ ...history.state, ovoCallLayer: marker }, '');
            window.addEventListener('popstate', () => {
                if (!modal.inert && history.state?.ovoCallLayer !== marker) close(true);
            }, options);
        } catch { /* 部分内嵌浏览器只支持按钮返回 */ }
        return close;
    },

    showCallTypeModal: function() {
        if (!currentChatId) {
            showToast('请先进入一个聊天室');
            return;
        }
        
        // 动态构建极简菜单
        const modal = document.getElementById('vc-type-modal');
        const sheet = modal.querySelector('.vc-type-sheet');
        
        // 重写内容为极简风格
        sheet.innerHTML = `
            <div class="vc-type-group">
                <button class="vc-type-btn" id="vc-start-video-btn-new">视频通话</button>
                <button class="vc-type-btn" id="vc-start-voice-btn-new">语音通话</button>
                <button class="vc-type-btn" id="vc-history-btn-new">通话记录</button>
            </div>
            <button class="vc-type-cancel" id="vc-type-cancel-btn">取消</button>
        `;
        
        // 重新绑定事件
        document.getElementById('vc-start-video-btn-new').addEventListener('click', () => this.startCall('video'));
        document.getElementById('vc-start-voice-btn-new').addEventListener('click', () => this.startCall('voice'));
        document.getElementById('vc-history-btn-new').addEventListener('click', () => {
            this.hideCallTypeModal();
            this.showHistoryModal();
        });
        document.getElementById('vc-type-cancel-btn').addEventListener('click', () => this.hideCallTypeModal());

        modal.style.display = 'flex';
        modal.offsetHeight; 
        modal.classList.add('visible');
    },

    hideCallTypeModal: function() {
        const modal = document.getElementById('vc-type-modal');
        modal.classList.remove('visible');
        if (modal.hasAttribute('aria-label')) {
            modal.style.display = 'none';
            modal.removeAttribute('aria-label');
            modal.removeAttribute('role');
            modal.removeAttribute('aria-modal');
        } else {
            setTimeout(() => {
                if (!modal.classList.contains('visible')) modal.style.display = 'none';
            }, 300);
        }
    },

    // 接收来电
    receiveCall: function(type, chatId) {
        let chat;
        if (chatId) {
            chat = db.characters.find(c => c.id === chatId);
            if (!chat) {
                chat = db.groups.find(g => g.id === chatId);
            }
        }
        
        if (!chat && typeof currentChatId !== 'undefined' && currentChatId) {
            if (currentChatType === 'private') {
                chat = db.characters.find(c => c.id === currentChatId);
            } else if (currentChatType === 'group') {
                chat = db.groups.find(g => g.id === currentChatId);
            }
        }

        if (!chat) return;
        
        this.state.incomingChat = chat;
        this.state.callType = type;

        const avatarUrl = chat.avatar || 'https://i.postimg.cc/1zsGZ85M/Camera_1040g3k831o3b7f1bkq105oaltnigkev8gp3kia8.jpg';
        const name = chat.remarkName || chat.name;
        const typeText = type === 'video' ? '邀请你进行视频通话...' : '邀请你进行语音通话...';

        document.getElementById('vc-incoming-avatar').style.backgroundImage = `url('${avatarUrl}')`;
        document.getElementById('vc-incoming-name').textContent = name;
        document.getElementById('vc-incoming-type').textContent = typeText;

        const modal = document.getElementById('vc-incoming-modal');
        modal.style.display = 'flex';
        modal.offsetHeight;
        modal.classList.add('visible');

        this.stopRingSound();
        if (db.globalIncomingCallSound) {
            try {
                const ring = new Audio();
                ring.preload = 'auto';
                ring.loop = true;
                ring.volume = 1;
                // 等待音频元数据加载完成后再播放，避免播放中断
                ring.addEventListener('canplaythrough', () => {
                    if (this.state.ringAudio === ring) {
                        ring.play().catch(() => {});
                    }
                }, { once: true });
                // 某些浏览器 loop 不可靠，手动监听 ended 事件兜底循环
                ring.addEventListener('ended', () => {
                    if (this.state.ringAudio === ring) {
                        try {
                            ring.currentTime = 0;
                            ring.play().catch(() => {});
                        } catch (e) {}
                    }
                });
                // 处理加载错误
                ring.addEventListener('error', () => {
                    console.warn('[VideoCall] 来电铃声加载失败');
                });
                ring.src = db.globalIncomingCallSound;
                ring.load();
                this.state.ringAudio = ring;
            } catch (e) {}
        }
    },

    acceptCall: function() {
        this.stopRingSound();
        const modal = document.getElementById('vc-incoming-modal');
        modal.classList.remove('visible');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 300);

        const chat = this.state.incomingChat || this.state.currentChat;
        if (!chat) return;

        this.startCall(this.state.callType, true, chat);
        
        if (typeof currentChatId === 'undefined' || currentChatId !== chat.id) {
            if (typeof loadChat === 'function') {
                loadChat(chat.id);
            }
        }
    },

    rejectCall: async function() {
        this.stopRingSound();
        const modal = document.getElementById('vc-incoming-modal');
        modal.classList.remove('visible');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 300);

        const chat = this.state.incomingChat || this.state.currentChat;

        if (chat) {
            const myName = chat.myName || (chat.me ? chat.me.nickname : '我');
            const targetName = chat.realName || chat.name;
            const typeText = this.state.callType === 'video' ? '视频' : '语音';

            const msg = {
                id: `msg_${Date.now()}`,
                role: 'system',
                content: `[${myName}拒绝了${targetName}的${typeText}通话]`,
                timestamp: Date.now()
            };
            chat.history.push(msg);
            await saveData();
            
            if (typeof renderMessages === 'function' && typeof currentChatId !== 'undefined' && currentChatId === chat.id) {
                renderMessages(false, true);
            }
        }
        
        this.state.incomingChat = null;
    },

    startCall: async function(type, isIncoming = false, chatObject = null) {
        this.hideCallTypeModal();
        this.cancelCallImage();
        this.state.replyRequestId += 1;
        if (this.state.replyAbortController) {
            this.state.replyAbortController.abort();
            this.state.replyAbortController = null;
        }
        document.getElementById('vc-call-avatar')?.classList.remove('processing');
        this.state.lastCapturedFrame = null;
        this.state.callType = type;
        this.state.isCallActive = true;
        document.dispatchEvent(new CustomEvent('ovo-call-audio', { detail: { active: true } }));
        this.state.hasEnteredCallScene = false;
        this.state.seconds = 0;
        this.state.currentCallContext = [];
        this.state.startTime = Date.now();
        this.stopHistoryAudio();
        this.callAudio = {
            id: Date.now().toString() + Math.random().toString(36).slice(2),
            context: this.state.currentCallContext,
            clips: new Map()
        };
        this.state.isAiSpeaking = false;
        this.state.isGenerating = false;
        this.state.initialAiResponse = null;

        let chat = chatObject;
        if (!chat) {
            if (currentChatType === 'private') {
                chat = db.characters.find(c => c.id === currentChatId);
            } else if (currentChatType === 'group') {
                chat = db.groups.find(g => g.id === currentChatId);
            }
        }

        if (!chat) {
            showToast('无法获取聊天对象信息');
            return;
        }
        this.state.currentChat = chat;

        if (!isIncoming) {
            const myName = chat.myName || (chat.me ? chat.me.nickname : '我');
            const targetName = chat.realName || chat.name; 
            const typeText = type === 'video' ? '视频' : '语音';
            const inviteMsg = {
                id: `msg_${Date.now()}_${Math.random()}`,
                role: 'user', 
                content: `[${myName}向${targetName}发起了${typeText}通话]`,
                timestamp: Date.now()
            };
            chat.history.push(inviteMsg);
            await saveData();
            if (typeof renderMessages === 'function') {
                renderMessages(false, true);
            }
        }

        const charAvatarUrl = chat.avatar || 'https://i.postimg.cc/1zsGZ85M/Camera_1040g3k831o3b7f1bkq105oaltnigkev8gp3kia8.jpg';
        
        // 动态获取用户头像 (优先使用当前聊天室的设置)
        let userAvatarUrl = 'https://i.postimg.cc/3wCK3KpF/Camera_1040g3k031ltndl58ku105pq1g7e7dme715cc1go.jpg';
        
        if (currentChatType === 'private') {
            if (chat.myAvatar) {
                userAvatarUrl = chat.myAvatar;
            }
        } else if (currentChatType === 'group') {
            if (chat.me && chat.me.avatar) {
                userAvatarUrl = chat.me.avatar;
            }
        }

        document.getElementById('vc-loading-char-avatar').style.backgroundImage = `url('${charAvatarUrl}')`;
        document.getElementById('vc-loading-user-avatar').style.backgroundImage = `url('${userAvatarUrl}')`;
        
        // 更新加载界面名称
        const loadingNameEl = document.getElementById('vc-loading-char-name');
        if (loadingNameEl) {
            loadingNameEl.textContent = currentChatType === 'private' ? chat.remarkName : chat.name;
        }

        document.getElementById('vc-call-avatar').style.backgroundImage = `url('${charAvatarUrl}')`;
        document.getElementById('vc-call-name').textContent = currentChatType === 'private' ? chat.remarkName : chat.name;

        // 插入缩小按钮 (如果不存在)
        const header = document.querySelector('.vc-call-header');
        if (header && !document.getElementById('vc-minimize-btn')) {
            const minBtn = document.createElement('button');
            minBtn.id = 'vc-minimize-btn';
            minBtn.className = 'vc-minimize-btn';
            minBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 9h-6c-.55 0-1-.45-1-1V5h7v7z"/></svg>`; // 简单的画中画图标
            minBtn.addEventListener('click', () => this.minimizeCall());
            header.appendChild(minBtn);
        }

        const loadingScene = document.getElementById('vc-scene-loading');
        loadingScene.classList.remove('vc-hidden');
        loadingScene.style.display = 'flex';
        loadingScene.style.opacity = 1;

        const controller = new AbortController();
        this.state.replyAbortController = controller;
        const callName = type === 'video' ? '视频通话' : '语音通话';
        const caller = isIncoming ? chat.realName : chat.myName;
        const opening = [{ role: 'user', content: caller ? `（${caller}发起的${callName}已接通。）` : `（${callName}已接通。）` }];
        const aiPromise = this.requestCallText(opening, controller, '接通后生成开场白').catch(() => {
            if (!controller.signal.aborted) showToast('开场回复失败，请点头像重试');
            return null;
        });
        await this.runConnectionSequence(aiPromise, isIncoming);
        if (this.state.replyAbortController === controller) this.state.replyAbortController = null;
    },

    requestCallText: async function(context, controller, inspectAction) {
        const { currentChat, callType, replyRequestId } = this.state;
        let timer;
        let text = '';
        try {
            const timeout = new Promise(resolve => {
                timer = setTimeout(() => {
                    if (this.state.replyRequestId === replyRequestId) showToast('通话回复超时，请点头像重试');
                    controller.abort();
                    resolve(null);
                }, 300000);
            });
            const result = await Promise.race([
                getCallReply(currentChat, callType, context, chunk => { text += chunk; }, { signal: controller.signal, inspectAction }),
                timeout
            ]);
            if (controller.signal.aborted || this.state.replyRequestId !== replyRequestId) return null;
            if (!text && typeof result === 'string') text = result;
            if (!text.trim()) {
                // 连接和设置错误已由请求层提示，空字符串单独提示。
                if (typeof result === 'string') showToast('没有收到有效回复，请点头像重试');
                return null;
            }
            return text;
        } finally {
            clearTimeout(timer);
        }
    },

    runConnectionSequence: async function(aiPromise, isIncoming) {
        const requestId = this.state.replyRequestId;
        const current = () => this.state.isCallActive && requestId === this.state.replyRequestId;
        const mainText = document.getElementById('vc-status-main');
        const subText = document.getElementById('vc-status-sub');
        
        const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
        if (!isIncoming) {
            mainText.textContent = "正在连线中...";
            subText.textContent = "HANDSHAKE_INIT";
            mainText.style.opacity = 1;
            await pause(1500);
            if (!current()) return;
            mainText.style.opacity = 0;
            await pause(200);
            if (!current()) return;
            mainText.textContent = "对方已收到邀请";
            subText.textContent = "WAITING_RESPONSE";
            mainText.style.opacity = 1;
            await pause(1500);
        } else {
            mainText.textContent = "正在接通...";
            subText.textContent = "CONNECTING...";
        }

        if (!current()) return;
        mainText.style.opacity = 0;
        await pause(200);
        if (!current()) return;
        mainText.textContent = "信号接通中...";
        subText.textContent = "SYNCING_PACKETS";
        mainText.style.opacity = 1;

        const aiResponse = await aiPromise;
        if (!current()) return;
        this.state.initialAiResponse = aiResponse;
        mainText.style.opacity = 0;
        await pause(200);
        if (!current()) return;
        mainText.textContent = "连接成功";
        subText.textContent = "LINK_ESTABLISHED";
        mainText.style.color = "var(--ovo-night-success, #34c759)";
        mainText.style.opacity = 1;
        
        setTimeout(() => { if (current()) this.transitionToCallScene(); }, 800);
    },

    transitionToCallScene: function() {
        if (!this.state.isCallActive) return;

        const session = this.callAudio;
        this.state.hasEnteredCallScene = true;

        const loadingScene = document.getElementById('vc-scene-loading');
        const callScene = document.getElementById('vc-scene-call');
        const floatWindow = document.getElementById('vc-floating-window');

        document.getElementById('vc-chat-container').innerHTML = '';

        // 设置通话背景
        const chat = this.state.currentChat;
        const callSceneEl = document.getElementById('vc-scene-call');
        const privateWallpaper = chat?.callWallpaper;
        setWallpaperBackground(callSceneEl, privateWallpaper || db.globalCallWallpaper, privateWallpaper ? undefined : 'globalCallWallpaper');

        // === 初始化 视频通话生图背景 ===
        const canGenerateImage = this.state.callType === 'video' && getVideoCallImageProviders(chat).length > 0;
        const bgEl = document.getElementById('vc-nai-bg');
        const bgImg = document.getElementById('vc-nai-bg-img');
        if (bgEl) {
            if (canGenerateImage) {
                bgEl.style.display = 'block';
                if (callSceneEl) callSceneEl.classList.add('vc-nai-active');
                if (bgImg) { bgImg.src = ''; bgImg.style.opacity = '0'; }
            } else {
                bgEl.style.display = 'none';
                if (callSceneEl) callSceneEl.classList.remove('vc-nai-active');
            }
        }

        if (this.state.isMinimized) {
            // 已处于悬浮窗：不展开全屏，只隐藏 loading、启动计时并更新悬浮窗为「已接通」
            loadingScene.style.opacity = 0;
            setTimeout(() => {
                if (session !== this.callAudio) return;
                loadingScene.classList.add('vc-hidden');
                loadingScene.style.display = 'none';
            }, 300);
            if (floatWindow) floatWindow.classList.add('vc-float-connected');
            this.startTimer();
            this.sendInitialMessage();
            this.startRealCamera();
            return;
        }

        // 未最小化：先显示通话界面，再淡出 loading
        callScene.style.display = 'flex';
        callScene.classList.remove('vc-hidden');
        callScene.style.opacity = 1;

        requestAnimationFrame(() => {
            if (session !== this.callAudio || !this.state.isCallActive) return;
            loadingScene.style.opacity = 0;
            setTimeout(() => {
                if (session !== this.callAudio || !this.state.isCallActive) return;
                loadingScene.classList.add('vc-hidden');
                loadingScene.style.display = 'none';
                this.startTimer();
                this.sendInitialMessage();
                this.startRealCamera();
            }, 500);
        });
    },

    startTimer: function() {
        const timerEl = document.getElementById('vc-call-timer');
        const floatTimerEl = document.getElementById('vc-float-timer');
        
        this.state.seconds = 0;
        const updateTime = () => {
            const h = Math.floor(this.state.seconds / 3600).toString().padStart(2, '0');
            const m = Math.floor((this.state.seconds % 3600) / 60).toString().padStart(2, '0');
            const s = (this.state.seconds % 60).toString().padStart(2, '0');
            const timeStr = `${h}:${m}:${s}`;
            
            if (timerEl) timerEl.textContent = timeStr;
            if (floatTimerEl) floatTimerEl.textContent = `${m}:${s}`; // 悬浮窗只显示分秒，节省空间
        };
        
        updateTime();
        
        this.state.timerInterval = setInterval(() => {
            this.state.seconds++;
            updateTime();
            // 每10秒更新一次中断保护数据
            if (this.state.seconds % 10 === 0) {
                this._saveInterruptData();
            }
        }, 1000);
    },

    sendInitialMessage: async function() {
        const { initialAiResponse, replyRequestId } = this.state;
        let text = initialAiResponse;
        if (!text || !this.parseCallMessages(text).messages.length) {
            if (text) showToast('开场没有可显示的内容，请点头像重试');
            text = this.state.callType === 'video'
                ? '[画面：镜头微微晃动，画面逐渐清晰。][声音：“……信号这下稳定了吗？让我看看你。”]'
                : '[环境音：听筒里传来轻微的电流声。][声音：“喂？听得到吗？”]';
        }
        this.state.isAiSpeaking = true;
        try {
            await this.parseAndAddAiResponse(text);
        } finally {
            if (this.state.replyRequestId === replyRequestId) this.state.isAiSpeaking = false;
        }
    },

    parseCallMessages: function(fullText) {
        const messages = [];
        const images = [];
        let usedFallback = false;
        const body = String(fullText || '')
            .replace(/<(thinking|think|analysis)>[\s\S]*?<\/\1>/gi, '')
            .replace(/<(?:thinking|think|analysis)>[\s\S]*$/i, '')
            .replace(/\[(?:incipere|finire)\]/gi, '')
            .replace(/^\s*```\w*[\t ]*|```\s*$/gm, '');

        const add = (type, value) => {
            const content = value.trim();
            if (!content) return;
            // 保留双语配对和完整引语。长段口语按句末停顿拆分。
            const split = type === 'voice' && !/[「」“”()（）]/.test(content);
            const parts = split ? content.split(/(?<=[。！？!?])(?=[^。！？!?])/u) : [content];
            for (const part of parts) {
                if (part.trim()) messages.push({ type, content: part.trim() });
            }
        };
        const addLines = (text, defaultType) => {
            for (let line of text.split(/\r?\n/)) {
                line = line.trim();
                if (!line) continue;
                if (!defaultType) usedFallback = true;
                const label = line.match(/^(?:[^：:\s]{1,40}的)?(环境音|旁白|动作|画面(?:\/环境音)?|声音|语音|台词|对白)\s*[：:]\s*(.*)$/);
                let type = defaultType || 'voice';
                if (label) {
                    type = /环境|旁白|动作|画面/.test(label[1]) ? 'visual' : 'voice';
                    line = label[2];
                }
                if (type === 'voice') {
                    // 只把句首括号当作旁白，避免拆开“原文（翻译）”。
                    line = line.replace(/^[（(]([^（）()]+)[）)]\s*/, (_, scene) => {
                        add('visual', scene);
                        return '';
                    });
                }
                add(type, line);
            }
        };

        // 逐段读取，保留标签之间的普通台词。一个标签不能跨过相邻的方括号。
        const tags = /[\[［【]([^\[\]［］【】\n：:]*?)[：:]([^\[\]［］【】]*)[\]］】]/g;
        let offset = 0;
        for (const match of body.matchAll(tags)) {
            addLines(body.slice(offset, match.index));
            offset = match.index + match[0].length;
            const [, label, value] = match;
            if (label.includes('画面生图')) {
                const prompt = value.trim().match(/^\{\{([\s\S]+?)\}\}$/)?.[1].trim();
                if (prompt) images.push(prompt);
            } else {
                addLines(value, /画面|环境|动作|旁白|音效/.test(label) ? 'visual' : 'voice');
            }
        }
        addLines(body.slice(offset));
        return { messages, images, usedFallback };
    },

    parseAndAddAiResponse: async function(fullText, beforeDisplay) {
        const { messages, images, usedFallback } = this.parseCallMessages(fullText);
        const requestId = this.state.replyRequestId;
        const current = () => this.state.isCallActive && requestId === this.state.replyRequestId;
        let renderedCount = 0;
        if (messages.length && current()) {
            beforeDisplay?.();
            // 生图独立完成，慢图和失败都不能占住头像或阻塞文字。
            if (images.length && this.state.callType === 'video') {
                this.startCallImage(images[0]).catch(error => window.showImageFailure?.(error, { source: '视频通话', chat: this.state.currentChat }));
            }
            for (const msg of messages) {
                await new Promise(resolve => setTimeout(resolve, renderedCount ? 1500 : 300));
                if (!current()) break;
                this.addMessage('ai', msg.type, msg.content);
                renderedCount++;
            }
        }
        return { renderedCount, usedFallback, imageInstructionCount: images.length };
    },

    cancelCallImage: function() {
        this.imageController?.abort();
        this.imageController = null;
        const loading = document.getElementById('vc-nai-bg-loading');
        if (loading) loading.style.display = 'none';
    },

    startCallImage: async function(tags) {
        const providers = getVideoCallImageProviders(this.state.currentChat);
        if (!providers.length) return;
        this.cancelCallImage();
        const controller = new AbortController();
        this.imageController = controller;
        const timer = setTimeout(() => {
            if (this.imageController === controller) {
                this.cancelCallImage();
                window.showImageFailure?.('视频通话生图超时', { source: '视频通话', chat: this.state.currentChat });
            }
        }, 300000);
        try {
            await this.generateVcImage(tags, providers, controller.signal);
        } finally {
            clearTimeout(timer);
            if (this.imageController === controller) this.imageController = null;
        }
    },

    generateVcImage: async function(tags, providers, signal) {
        const callCharacter = this.state.currentChat;
        const parsed = window.OvoFaceLock?.parsePrompt(tags);
        const attempts = window.OvoFaceLock?.captureAttempts(callCharacter, 'self', providers)
            ?? providers.map(provider => ({ provider, settings: {} }));

        const bgEl = document.getElementById('vc-nai-bg');
        const imgEl = document.getElementById('vc-nai-bg-img');
        const loadingEl = document.getElementById('vc-nai-bg-loading');
        if (!bgEl || !imgEl) return null;

        // 显示背景容器和加载指示器
        bgEl.style.display = 'block';
        if (loadingEl) loadingEl.style.display = 'flex';

        try {
            const result = await generateImageDispatch(parsed?.prompt || tags, signal, attempts, { path: '视频通话 › 生成画面' });
            if (signal.aborted || this.state.currentChat !== callCharacter || !this.state.isCallActive) return null;
            if (result?.imageUrl) {
                const session = this.callAudio;
                imgEl.onload = () => {
                    if (signal.aborted || session !== this.callAudio || !this.state.isCallActive) return;
                    imgEl.style.opacity = '1';
                    const saveBtn = document.getElementById('vc-nai-save-btn');
                    if (saveBtn) saveBtn.style.display = 'flex';
                };
                imgEl.onerror = () => {
                    if (!signal.aborted && session === this.callAudio && this.state.isCallActive) window.showImageFailure?.('图片无法显示', { source: '视频通话', chat: callCharacter });
                };
                imgEl.style.opacity = '0';
                imgEl.src = result.imageUrl;
                return result.imageUrl;
            }
        } catch (err) {
            if (signal?.aborted) return null;
            console.error('[VC-ImageGen] 生图失败:', err);
            window.showImageFailure?.(err, { source: '视频通话', chat: callCharacter });
        } finally {
            if (!signal.aborted && loadingEl) loadingEl.style.display = 'none';
        }
        return null;
    },

    addMessage: function(who, type, content) {
        const container = document.getElementById('vc-chat-container');
        const msgDiv = document.createElement('div');
        msgDiv.className = `vc-msg-row ${who}`;
        
        // 存储索引以便后续操作
        const index = this.state.currentCallContext.length;
        const message = { role: who, type, content, timestamp: Date.now() };
        const session = this.callAudio;
        msgDiv.dataset.index = index;

        if (type === 'visual') {
            msgDiv.innerHTML = `
                <div class="vc-deco-line"></div>
                <div class="vc-text-visual ${who}"></div>
            `;
            msgDiv.querySelector('.vc-text-visual').textContent = content;
        } else {
            // --- 双语解析逻辑 ---
            let displayContent = content;
            let translation = null;
            
            // 尝试匹配双语格式：原文「译文」 或 原文(译文)
            // 优先匹配「」
            const bracketMatch = content.match(/^(.+?)「(.+?)」$/);
            if (bracketMatch) {
                displayContent = bracketMatch[1];
                translation = bracketMatch[2];
            } else {
                // 尝试匹配 () 或 （）
                const parenMatch = content.match(/^(.+?)[\(（](.+?)[\)）]$/);
                if (parenMatch) {
                    displayContent = parenMatch[1];
                    translation = parenMatch[2];
                }
            }

            msgDiv.innerHTML = `<div class="vc-text-voice ${who}"></div>`;
            const voice = msgDiv.querySelector('.vc-text-voice');
            if (translation) {
                voice.innerHTML = '<span class="vc-voice-origin"></span><div class="vc-voice-trans"></div>';
                voice.querySelector('.vc-voice-origin').textContent = displayContent;
                voice.querySelector('.vc-voice-trans').textContent = translation;
            } else {
                voice.textContent = content;
            }

            // === TTS 点击播放功能 ===
            if (who === 'ai') {
                voice.style.cursor = 'pointer';
                voice.dataset.ttsContent = content; // 存储原始内容

                // 添加点击事件
                voice.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await this.handleTTSClick(content, false, session, index, message);
                });

                // === 自动播放 TTS（排队播放，播完一句再播下一句）===
                if (this.state.isCallActive) {
                    setTimeout(() => {
                        if (!this.state.isCallActive || this.callAudio !== session || session.context[index] !== message) return;
                        this.handleTTSClick(content, true, session, index, message).catch(err => {
                            console.error('[VideoCall] 自动播放 TTS 失败:', err);
                        });
                    }, 100);
                }
            }
        }

        // 绑定长按事件
        let pressTimer;
        const startPress = (e) => {
            // 忽略多点触控
            if (e.touches && e.touches.length > 1) return;
            
            pressTimer = setTimeout(() => {
                if (typeof navigator.vibrate === 'function') navigator.vibrate(50);
                const clientX = e.touches ? e.touches[0].clientX : e.clientX;
                const clientY = e.touches ? e.touches[0].clientY : e.clientY;
                this.showContextMenu(clientX, clientY, index);
            }, 1000); // 1秒长按
        };

        const cancelPress = () => {
            if (pressTimer) clearTimeout(pressTimer);
        };

        msgDiv.addEventListener('mousedown', startPress);
        msgDiv.addEventListener('touchstart', startPress, { passive: true });
        
        msgDiv.addEventListener('mouseup', cancelPress);
        msgDiv.addEventListener('mouseleave', cancelPress);
        msgDiv.addEventListener('touchend', cancelPress);
        msgDiv.addEventListener('touchmove', cancelPress);

        container.appendChild(msgDiv);
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });

        this.state.currentCallContext.push(message);
    },

    showContextMenu: function(x, y, messageIndex) {
        // 移除已存在的菜单
        const existingMenu = document.getElementById('vc-context-menu');
        if (existingMenu) existingMenu.remove();

        const menu = document.createElement('div');
        menu.id = 'vc-context-menu';
        menu.className = 'vc-context-menu';
        
        const regenerateBtn = document.createElement('div');
        regenerateBtn.className = 'vc-context-item';
        regenerateBtn.textContent = '重回';
        regenerateBtn.onclick = () => {
            this.handleRegenerate();
            menu.remove();
        };
        
        menu.appendChild(regenerateBtn);
        document.body.appendChild(menu);

        // 计算位置 (确保不溢出屏幕)
        const rect = menu.getBoundingClientRect();
        let top = y - rect.height - 10;
        let left = x - rect.width / 2;
        
        if (top < 10) top = y + 10;
        if (left < 10) left = 10;
        if (left + rect.width > window.innerWidth - 10) left = window.innerWidth - rect.width - 10;
        
        menu.style.top = top + 'px';
        menu.style.left = left + 'px';
        menu.classList.add('visible');

        // 点击外部关闭
        const closeMenu = (e) => {
            if (!menu.contains(e.target)) {
                menu.remove();
                document.removeEventListener('click', closeMenu);
            }
        };
        // 延迟绑定以避免立即触发
        setTimeout(() => document.addEventListener('click', closeMenu), 0);
    },

    handleRegenerate: function() {
        const context = this.state.currentCallContext;
        let start = context.length;
        while (start && context[start - 1].role === 'ai') start--;
        return this.triggerAiReply(start);
    },

    removeLastReply: function(startIndexToDelete) {
        this.cancelCallImage();
        const removed = this.state.currentCallContext.splice(startIndexToDelete);
        const session = this.callAudio;
        if (session) {
            const keys = removed.map((_, offset) => [this.state.currentChat.id, session.id, startIndexToDelete + offset]);
            for (const [, , line] of keys) session.clips.delete(line);
            Promise.resolve().then(() => dexieDB.callAudio.bulkDelete(keys))
                .catch(() => showToast('旧语音清理失败，请检查本机存储'));
        }

        // 同步移除上一轮的消息行。
        const container = document.getElementById('vc-chat-container');
        const msgs = container.querySelectorAll('.vc-msg-row');
        for (let i = startIndexToDelete; i < msgs.length; i++) {
            if (msgs[i]) msgs[i].remove();
        }
    },

    triggerAiReply: async function(replaceFrom = this.state.currentCallContext.length) {
        if (!this.state.isCallActive) return;
        // 1. 检查是否正在生成 (优先提示)
        if (this.state.isGenerating) {
            showToast("信号正在传输中...");
            return;
        }

        // 2. 检查是否正在说话
        if (this.state.isAiSpeaking) {
            showToast("对方正在说话...");
            return;
        }

        // 真实摄像头：点击头像触发时也截取一帧
        if (this.state.realCameraActive) {
            const frame = this.captureFrame();
            if (frame) {
                this.state.lastCapturedFrame = frame;
            }
        }

        this.state.isGenerating = true;
        this.state.isAiSpeaking = true; // 同时也标记为 speaking 以防其他操作干扰
        const requestId = ++this.state.replyRequestId;
        const abortController = new AbortController();
        this.state.replyAbortController = abortController;
        
        const avatar = document.getElementById('vc-call-avatar');
        
        // 点击反馈动画
        if (avatar) {
            avatar.style.transform = "scale(0.95)";
            setTimeout(() => avatar.style.transform = "scale(1)", 150);
        }
        
        // 添加处理中状态样式 (视觉反馈)
        if (avatar) avatar.classList.add('processing');

        try {
            if (typeof getCallReply !== 'function') {
                showToast('通话回复模块未加载');
                return;
            }
            const context = this.state.currentCallContext;
            const oldLength = context.length;
            const fullText = await this.requestCallText(context.slice(0, replaceFrom), abortController, replaceFrom < oldLength ? '手动重新生成' : '生成本轮回复');
            if (!fullText || !this.state.isCallActive || requestId !== this.state.replyRequestId) return;

            // 重回成功才替换。等待时若又发送了消息，保留新消息和原来的回复。
            if (replaceFrom < oldLength && context.length !== oldLength) {
                showToast('已有新消息，请点头像继续');
                return;
            }
            const result = await this.parseAndAddAiResponse(fullText, () => {
                if (replaceFrom < oldLength) this.removeLastReply(replaceFrom);
            });
            if (!result.renderedCount && this.state.isCallActive && requestId === this.state.replyRequestId) {
                showToast(result.imageInstructionCount ? '只收到了画面指令，请点头像重试' : '没有收到可显示的回复，请点头像重试');
            }
        } catch (e) {
            if (!abortController.signal.aborted && requestId === this.state.replyRequestId) {
                console.error('通话回复处理失败', e);
                showToast('通话回复处理失败，请点头像重试');
            }
        } finally {
            if (requestId === this.state.replyRequestId) {
                // 只允许当前请求清理当前通话状态，避免旧请求污染新通话。
                if (avatar) avatar.classList.remove('processing');
                this.state.isGenerating = false;
                this.state.isAiSpeaking = false;
                this.state.replyAbortController = null;
                // 清除已使用的摄像头截图
                this.state.lastCapturedFrame = null;
            }
        }
    },

    sendUserAction: async function(text) {
        if (!text) return;

        // 真实摄像头：发送时截取一帧
        if (this.state.realCameraActive) {
            const frame = this.captureFrame();
            if (frame) {
                this.state.lastCapturedFrame = frame;
            }
        }

        const parts = text.split(/([（\(].*?[）\)])/g);

        for (const part of parts) {
            if (!part.trim()) continue;

            const visualMatch = part.match(/^[（\(](.*?)[）\)]$/);
            
            if (visualMatch) {
                this.addMessage('user', 'visual', visualMatch[1].trim());
            } else {
                this.addMessage('user', 'voice', part.trim());
            }
        }
        
        if (!db.hasSeenVideoCallAvatarHint) {
            showToast("点击对方头像可触发回复");
            db.hasSeenVideoCallAvatarHint = true;
            saveData();
        }
    },

    endCall: async function(isLoading = false) {
        this._clearInterruptData();
        this.cancelCallImage();
        if (typeof MinimaxTTSService !== 'undefined' && MinimaxTTSService.currentPlayKey === 'call:' + this.callAudio?.id) {
            MinimaxTTSService.stop();
        }
        this.state.replyRequestId += 1;
        if (this.state.replyAbortController) {
            this.state.replyAbortController.abort();
            this.state.replyAbortController = null;
        }
        this.state.isGenerating = false;
        this.state.isAiSpeaking = false;
        this.state.isCallActive = false;
        document.dispatchEvent(new CustomEvent('ovo-call-audio', { detail: { active: false } }));
        this.state.isMinimized = false;
        this.state.hasEnteredCallScene = false;

        this.stopRingSound();
        this.stopRealCamera();

        // 清理 NovelAI 背景
        const bgEl = document.getElementById('vc-nai-bg');
        if (bgEl) bgEl.style.display = 'none';
        const bgImg = document.getElementById('vc-nai-bg-img');
        if (bgImg) { bgImg.src = ''; bgImg.style.opacity = '0'; }
        const naiSaveBtn = document.getElementById('vc-nai-save-btn');
        if (naiSaveBtn) naiSaveBtn.style.display = 'none';
        const callSceneEl = document.getElementById('vc-scene-call');
        if (callSceneEl) {
            callSceneEl.classList.remove('vc-nai-active');
            callSceneEl.style.backgroundImage = 'none';
        }

        // 恢复聊天区域展开状态
        const chatArea = document.getElementById('vc-chat-container');
        if (chatArea) chatArea.classList.remove('vc-chat-collapsed');
        const chatToggleBtn = document.getElementById('vc-chat-toggle-btn');
        if (chatToggleBtn) {
            const iconDown = chatToggleBtn.querySelector('.vc-toggle-icon-down');
            const iconUp = chatToggleBtn.querySelector('.vc-toggle-icon-up');
            if (iconDown) iconDown.style.display = 'block';
            if (iconUp) iconUp.style.display = 'none';
        }

        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
            this.state.timerInterval = null;
        }

        const loadingScene = document.getElementById('vc-scene-loading');
        const callScene = document.getElementById('vc-scene-call');
        const floatWindow = document.getElementById('vc-floating-window');

        // 隐藏悬浮窗
        if (floatWindow) floatWindow.style.display = 'none';

        if (isLoading) {
            loadingScene.style.opacity = 0;
            setTimeout(() => {
                loadingScene.classList.add('vc-hidden');
                loadingScene.style.display = 'none';
            }, 500);
        } else {
            callScene.style.opacity = 0;
            setTimeout(() => {
                callScene.classList.add('vc-hidden');
                callScene.style.display = 'none';
                callScene.style.opacity = 1;
            }, 500);
        }
        
        document.getElementById('vc-status-main').style.color = "var(--ovo-night-text, rgba(255,255,255,0.9))";

        if (this.state.currentCallContext.length > 0) {
            const callChat = this.state.currentChat;
            const startTimeDate = new Date(this.state.startTime);
            const dateStr = `${startTimeDate.getFullYear()}/${startTimeDate.getMonth()+1}/${startTimeDate.getDate()} ${startTimeDate.getHours().toString().padStart(2,'0')}:${startTimeDate.getMinutes().toString().padStart(2,'0')}`;
            const durationStr = this.formatDuration(this.state.seconds);

            const callRecord = {
                id: this.callAudio.id,
                startTime: this.state.startTime,
                duration: this.state.seconds,
                type: this.state.callType,
                context: [...this.state.currentCallContext],
                summary: ""
            };

            if (!this.state.currentChat.callHistory) {
                this.state.currentChat.callHistory = [];
            }
            this.state.currentChat.callHistory.push(callRecord);
            const audioSaved = this.finishCallAudio(this.callAudio, this.state.currentChat);
            
            const summaryMsg = {
                id: `msg_${Date.now()}_${Math.random()}`,
                role: 'assistant',
                content: `[视频通话记录：${dateStr}；${durationStr}；]`, 
                timestamp: Date.now(),
                callRecordId: callRecord.id
            };
            this.state.currentChat.history.push(summaryMsg);

            await Promise.all([saveData(), audioSaved]);
            showToast('通话结束，正在生成总结...');
            
            if (typeof renderMessages === 'function' && currentChatId === this.state.currentChat.id) {
                renderMessages(false, true);
            }

            if (typeof generateCallSummary === 'function') {
                generateCallSummary(callChat, callRecord.context).then(async (summary) => {
                    if (summary) {
                        callRecord.summary = summary;
                        summaryMsg.content = `[视频通话记录：${dateStr}；${durationStr}；${summary}]`;
                        
                        await saveData();
                        
                        if (typeof renderMessages === 'function' && currentChatId === this.state.currentChat.id) {
                            renderMessages(false, false);
                        }
                        showToast('通话总结已生成');
                    } else {
                        showToast('通话总结生成失败，可稍后重试');
                    }
                });
            }
        }
    },

    // 声音按本次通话和原始消息序号关联，不能按台词匹配（同一句可能出现多次）。
    pendingCallAudio: new Map(),

    captureCallAudio(session, chat, line, url) {
        if (session.clips.has(line)) return;
        // 合成服务返回临时地址。在地址被释放前读取，保留第一次播放的音色。
        const clip = { ready: fetch(url).then(response => {
            if (!response.ok) throw new Error('无法读取通话语音');
            return response.blob();
        }).catch(() => null) };
        session.clips.set(line, clip);
        if (chat.saveCallOnInterrupt) this.saveCallClip(session, chat.id, line, clip);
    },

    async saveCallClip(session, chatId, line, clip) {
        if (clip.write) return clip.write;
        clip.write = (async () => {
            const blob = await clip.ready;
            if (session.clips.get(line) !== clip) return;
            if (!blob?.size) throw new Error('通话声音为空');
            await dexieDB.callAudio.put({ chatId, recordId: session.id, line, blob });
            clip.ready = null;
        })().catch(error => {
            console.warn('[VideoCall] 原声保存失败', error);
            if (!session.warned) showToast('部分原声未能保存，请检查本机存储空间');
            session.warned = true;
        });
        return clip.write;
    },

    finishCallAudio(session, chat) {
        // 未开启中断保护时只在正常挂断后落盘。回放和删除都等待本次写入完成。
        const writes = Array.from(session.clips, ([line, clip]) => this.saveCallClip(session, chat.id, line, clip));
        const pending = Promise.all(writes).finally(() => {
            session.clips.clear();
            this.pendingCallAudio.delete(session.id);
        });
        this.pendingCallAudio.set(session.id, pending);
        return pending;
    },

    // --- 历史记录相关 (重构版 - iOS 风格 + 长按删除) ---

    renderCallLog(parent, chat, record) {
        const log = document.createElement('div');
        log.className = 'vc-detail-log';
        const controls = document.createElement('div');
        controls.className = 'vc-replay-controls';
        controls.innerHTML = '<button type="button" class="vc-replay-all">连续播放</button><span role="status"></span>';
        const all = controls.querySelector('button');
        const status = controls.querySelector('span');
        const lines = [];
        const view = { chat, record, lines, all, status };
        (record.context || []).forEach((msg, index) => {
            const row = document.createElement('span');
            row.className = 'vc-log-line';
            const role = document.createElement('span');
            role.className = 'vc-log-role ' + msg.role;
            role.textContent = msg.role === 'ai' ? 'TA' : 'YOU';
            const text = document.createElement('span');
            text.className = msg.type === 'visual' ? 'vc-log-visual' : 'vc-log-text';
            text.textContent = msg.content;
            row.append(role, text);
            if (msg.role === 'ai' && msg.type === 'voice' && msg.content?.trim()) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'vc-replay-line';
                button.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/></svg>';
                button.setAttribute('aria-label', '播放第' + (lines.length + 1) + '句');
                button.setAttribute('aria-pressed', 'false');
                const line = { index, button, text: msg.content };
                lines.push(line);
                button.onclick = () => this.playHistoryAudio(view, line);
                row.classList.add('vc-log-spoken');
                row.append(button);
            }
            log.append(row);
        });
        if (!log.childElementCount) log.textContent = '无详细记录';
        if (lines.length) {
            all.onclick = () => this.playHistoryAudio(view);
            parent.append(controls);
            this.describeCallAudio(view);
        }
        parent.append(log);
    },

    async describeCallAudio(view) {
        const { chat, record, lines, all, status } = view;
        all.disabled = true;
        for (const line of lines) line.button.disabled = true;
        try {
            await this.pendingCallAudio.get(record.id);
            const keys = await dexieDB.callAudio.where('[chatId+recordId]').equals([chat.id, record.id]).primaryKeys();
            const saved = new Set(keys.map(key => key[2]));
            for (const line of lines) {
                line.local = saved.has(line.index);
                line.button.title = line.local ? '播放原声' : '用当前音色朗读，可能消耗额度';
                line.button.classList.toggle('vc-replay-synthetic', !line.local);
            }
            const missing = lines.filter(line => !line.local).length;
            view.hint = missing ? (missing === lines.length ? '无原声' : '虚线图标为缺失原声的台词') + '，播放时用当前音色朗读，可能消耗额度' : '本机原声';
            all.disabled = false;
            for (const line of lines) line.button.disabled = false;
            status.textContent = view.hint;
        } catch {
            status.textContent = '读取本机语音失败，请重新打开记录';
        }
    },

    setReplayLine(view, line) {
        view.playing?.button.setAttribute('aria-pressed', 'false');
        line?.button.setAttribute('aria-pressed', 'true');
        view.playing = line;
    },

    stopHistoryAudio(record) {
        const active = this.historyAudio;
        if (!active || (record && active.view.record !== record)) return;
        this.historyAudio = null;
        const { view } = active;
        view.all.textContent = '连续播放';
        view.status.textContent = view.hint;
        this.setReplayLine(view, null);
        if (MinimaxTTSService.currentPlayKey === active.key ||
            (active.synthesizing && active.generation === MinimaxTTSService.playbackGeneration)) {
            MinimaxTTSService.stop();
        }
    },

    async playHistoryAudio(view, single) {
        const { chat, record, lines, all, status } = view;
        const previous = this.historyAudio;
        this.stopHistoryAudio();
        if (previous?.view === view && (single ? previous.line === single : !previous.single)) return;
        if (typeof MinimaxTTSService === 'undefined' || this.state.isCallActive) {
            status.textContent = this.state.isCallActive ? '请先结束当前通话' : '播放服务未加载';
            return;
        }

        const service = MinimaxTTSService;
        const active = { view, single, key: 'replay:' + record.id, generation: service.playbackGeneration };
        this.historyAudio = active;
        const current = () => this.historyAudio === active && active.generation === service.playbackGeneration;
        if (!single) all.textContent = '停止播放';
        let notice = '';
        let failedSynthesis = false;
        try {
            for (const line of single ? [single] : lines) {
                if (!current()) break;
                active.line = line;
                this.setReplayLine(view, line);
                status.textContent = line.local ? '正在播放原声' : '正在用当前音色朗读';
                let url;
                if (line.local) {
                    const clip = await dexieDB.callAudio.get([chat.id, record.id, line.index]);
                    if (!current()) break;
                    if (!clip?.blob?.size) {
                        notice = '原声已不存在，请重新打开记录';
                        continue;
                    }
                    url = URL.createObjectURL(clip.blob);
                } else {
                    // 断网或额度不足时仍可继续播放本机原声。
                    if (failedSynthesis) continue;
                    if (!chat.ttsConfig?.chatTtsEnabled || !service.isConfigured()) {
                        notice = '缺少原声的台词需要先开启并配置角色语音';
                        continue;
                    }
                    const voice = typeof VoiceSelector !== 'undefined' && VoiceSelector.getVoiceConfig(chat.id);
                    if (!voice?.voiceId) {
                        notice = '请先为角色设置语音音色';
                        continue;
                    }
                    active.synthesizing = true;
                    try {
                        url = await service.synthesize(line.text, voice.voiceId, voice.language, { speed: voice.speed, inspectAction: '通话 › 合成台词' });
                    } catch (error) {
                        if (error.name === 'AbortError') break;
                        failedSynthesis = true;
                        notice = '朗读失败，请检查语音设置或网络';
                        continue;
                    } finally {
                        active.synthesizing = false;
                    }
                    if (!current()) break;
                }
                await service.play(url, active.key);
            }
        } catch (error) {
            if (error.name !== 'AbortError') notice = '语音播放失败，请重试';
        } finally {
            if (this.historyAudio === active) {
                this.stopHistoryAudio();
                if (notice) status.textContent = notice;
            }
        }
    },

    showHistoryModal: function() {
        if (!currentChatId) return;
        
        let chat;
        if (currentChatType === 'private') {
            chat = db.characters.find(c => c.id === currentChatId);
        } else if (currentChatType === 'group') {
            chat = db.groups.find(g => g.id === currentChatId);
        }

        if (!chat) return;
        if (this.state.isCallActive) return showToast('请先结束当前通话');
        this.state.currentChat = chat;

        const modal = document.getElementById('vc-history-modal');
        const listContainer = document.getElementById('vc-history-list');
        listContainer.innerHTML = '';

        const history = chat.callHistory || [];

        if (history.length === 0) {
            listContainer.innerHTML = '<div class="vc-history-empty">暂无通话记录</div>';
        } else {
            const sortedHistory = [...history].sort((a, b) => b.startTime - a.startTime);
            
            sortedHistory.forEach((record, index) => {
                const date = new Date(record.startTime);
                const now = new Date();
                let dateStr;
                if (date.toDateString() === now.toDateString()) {
                    dateStr = `${date.getHours().toString().padStart(2,'0')}:${date.getMinutes().toString().padStart(2,'0')}`;
                } else {
                    dateStr = `${date.getMonth()+1}/${date.getDate()}`;
                }
                
                const durationStr = this.formatDuration(record.duration);
                const typeIcon = record.type === 'video' ? 
                    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M0 5a2 2 0 0 1 2-2h7.5a2 2 0 0 1 1.983 1.738l3.11-1.382A1 1 0 0 1 16 4.269v7.462a1 1 0 0 1-1.406.913l-3.111-1.382A2 2 0 0 1 9.5 13H2a2 2 0 0 1-2-2V5z"/></svg>` : 
                    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M3.654 1.328a.678.678 0 0 0-1.015-.063L1.605 2.3c-.483.484-.661 1.169-.45 1.77a17.568 17.568 0 0 0 4.168 6.608 17.569 17.569 0 0 0 6.608 4.168c.601.211 1.286.033 1.77-.45l1.034-1.034a.678.678 0 0 0-.063-1.015l-2.307-1.794a.678.678 0 0 0-.58-.122l-2.19.547a1.745 1.745 0 0 1-1.657-.459L5.482 8.062a1.745 1.745 0 0 1-.46-1.657l.548-2.19a.678.678 0 0 0-.122-.58L3.654 1.328z"/></svg>`;
                
                const typeTitle = record.type === 'video' ? '视频通话' : '语音通话';
                const typeClass = record.type;

                // 创建容器
                const container = document.createElement('div');
                container.className = `vc-history-item-container ${typeClass}`;

                // 内容包裹层
                const contentWrapper = document.createElement('div');
                contentWrapper.className = 'vc-history-content-wrapper';

                // 头部 (点击区域)
                const header = document.createElement('div');
                header.className = 'vc-history-header';
                header.tabIndex = 0;
                header.setAttribute('role', 'button');
                header.setAttribute('aria-expanded', 'false');
                header.onkeydown = e => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); header.click(); }
                    if (e.key === 'Delete') this.showDeleteConfirm(record.id, container);
                };
                header.innerHTML = `
                    <div class="vc-history-icon">${typeIcon}</div>
                    <div class="vc-history-info">
                        <div class="vc-history-title">${typeTitle}</div>
                        <div class="vc-history-subtitle">${durationStr}</div>
                    </div>
                    <div class="vc-history-right">
                        <div class="vc-history-date">${dateStr}</div>
                        <div class="vc-history-info-icon">i</div>
                    </div>
                `;

                // 详情区域 (默认折叠)
                const detail = document.createElement('div');
                detail.className = 'vc-history-detail';
                detail.inert = true;
                
                // 预先生成详情内容
                const detailContent = document.createElement('div');
                detailContent.className = 'vc-detail-content';
                
                // 1. 总结
                const generateBtnId = `vc-gen-summary-${record.id}`;
                const summaryText = record.summary || '';
                const btnText = record.summary ? '重新总结' : '生成总结';
                
                detailContent.innerHTML += `
                    <div class="vc-detail-summary" id="vc-summary-container-${record.id}">
                        <div class="vc-summary-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                            <div class="vc-summary-label" style="margin-bottom: 0;">通话总结</div>
                            <button class="vc-type-btn small" id="${generateBtnId}" style="margin: 0; width: auto; padding: 4px 12px; font-size: 12px;">${btnText}</button>
                        </div>
                        <div class="vc-summary-text" style="${summaryText ? '' : 'display:none;'}">${summaryText}</div>
                    </div>
                `;
                
                // 绑定生成事件
                setTimeout(() => {
                    const genBtn = document.getElementById(generateBtnId);
                    if (genBtn) {
                        genBtn.addEventListener('click', async (e) => {
                            e.stopPropagation(); // 防止触发折叠
                            
                            if (genBtn.disabled) return;
                            genBtn.disabled = true;
                            const originalText = genBtn.textContent;
                            genBtn.textContent = "生成中...";
                            
                            try {
                                if (typeof generateCallSummary === 'function') {
                                    const summary = await generateCallSummary(this.state.currentChat, record.context, '手动重新生成总结');
                                    
                                    if (summary) {
                                        // 1. 更新数据
                                        record.summary = summary;
                                        
                                        // 2. 更新聊天记录中的消息
                                        const chat = this.state.currentChat;
                                        const summaryMsg = chat.history.find(m => m.callRecordId === record.id);
                                        if (summaryMsg) {
                                            const date = new Date(record.startTime);
                                            const dateStr = `${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()} ${date.getHours().toString().padStart(2,'0')}:${date.getMinutes().toString().padStart(2,'0')}`;
                                            const durationStr = this.formatDuration(record.duration);
                                            summaryMsg.content = `[视频通话记录：${dateStr}；${durationStr}；${summary}]`;
                                        }
                                        
                                        await saveData();
                                        
                                        // 3. 更新界面
                                        const container = document.getElementById(`vc-summary-container-${record.id}`);
                                        if (container) {
                                            const textEl = container.querySelector('.vc-summary-text');
                                            if (textEl) {
                                                textEl.textContent = summary;
                                                textEl.style.display = 'block';
                                            }
                                            
                                            // 更新按钮文本
                                            genBtn.textContent = "重新总结";
                                            
                                            // 重新计算高度
                                            const detail = container.closest('.vc-history-detail');
                                            if (detail && detail.style.height !== '0px') {
                                                detail.style.height = 'auto';
                                            }
                                        }
                                        
                                        showToast('通话总结已生成');
                                        
                                        // 4. 刷新聊天界面
                                        if (typeof renderMessages === 'function' && currentChatId === chat.id) {
                                            renderMessages(false, false);
                                        }
                                    } else {
                                        showToast('生成失败，请重试');
                                        genBtn.textContent = originalText;
                                    }
                                } else {
                                    showToast('生成功能不可用');
                                    genBtn.textContent = originalText;
                                }
                            } catch (err) {
                                console.error(err);
                                showToast('发生错误');
                                genBtn.textContent = originalText;
                            } finally {
                                genBtn.disabled = false;
                            }
                        });
                    }
                }, 0);

                detail.appendChild(detailContent);

                // 绑定点击事件 (展开/收起)
                header.addEventListener('click', () => {
                    const isExpanded = container.classList.contains('expanded');
                    header.setAttribute('aria-expanded', String(!isExpanded));
                    detail.inert = isExpanded;
                    if (isExpanded) {
                        this.stopHistoryAudio(record);
                        // 收起
                        detail.style.height = detail.scrollHeight + 'px'; // 先设为具体高度
                        detail.offsetHeight; // 强制重绘
                        container.classList.remove('expanded');
                        detail.style.height = '0';
                        detail.style.overflow = 'hidden';
                    } else {
                        // 展开
                        if (!detailContent.querySelector('.vc-detail-log')) this.renderCallLog(detailContent, chat, record);
                        container.classList.add('expanded');
                        detail.style.height = detailContent.scrollHeight + 'px';
                        
                        // 动画结束后设为 auto
                        const transitionEndHandler = () => {
                            if (container.classList.contains('expanded')) {
                                detail.style.height = 'auto';
                                detail.style.overflow = 'visible';
                            }
                            detail.removeEventListener('transitionend', transitionEndHandler);
                        };
                        detail.addEventListener('transitionend', transitionEndHandler);
                        // 兜底
                        setTimeout(() => {
                             if (container.classList.contains('expanded')) {
                                detail.style.height = 'auto';
                                detail.style.overflow = 'visible';
                            }
                        }, 350);
                    }
                });

                // 长按松手时浏览器还会补一次点击，避免它落在新弹出的遮罩或删除按钮上。
                let pressTimer;
                let longPressed = false;
                const cancelPress = () => clearTimeout(pressTimer);
                header.addEventListener('touchstart', e => {
                    cancelPress();
                    longPressed = false;
                    if (e.touches.length !== 1) return;
                    pressTimer = setTimeout(() => {
                        if (!modal.classList.contains('visible') || modal.inert || !header.isConnected) return;
                        longPressed = true;
                        navigator.vibrate?.(50);
                        this.showDeleteConfirm(record.id, container);
                    }, 600);
                }, { passive: true });
                header.addEventListener('touchend', e => {
                    cancelPress();
                    if (longPressed && e.cancelable) e.preventDefault();
                    longPressed = false;
                }, { passive: false });
                header.addEventListener('touchmove', cancelPress, { passive: true });
                header.addEventListener('touchcancel', cancelPress);

                contentWrapper.appendChild(header);
                contentWrapper.appendChild(detail);
                
                container.appendChild(contentWrapper);
                listContainer.appendChild(container);
            });
        }

        this.openHistoryLayer(modal);
    },

    showDeleteConfirm: function(recordId, domElement) {
        this.stopHistoryAudio();
        domElement.querySelector('.vc-history-header').focus({ preventScroll: true });
        // 复用 vc-type-modal 结构，但临时修改内容
        const modal = document.getElementById('vc-type-modal');
        const sheet = modal.querySelector('.vc-type-sheet');
        
        // 备份原始内容（虽然每次 showCallTypeModal 都会重写，但为了安全）
        // 这里直接重写即可，因为 showCallTypeModal 会再次重写
        
        sheet.innerHTML = `
            <div class="vc-type-group">
                <div class="vc-type-label" style="padding: 16px; text-align: center; font-size: 13px; color: var(--ovo-night-muted, #8e8e93); border-bottom: 1px solid var(--ovo-night-line, rgba(0,0,0,0.1));">
                    确定要删除这条通话记录和本机原声吗？
                </div>
                <button class="vc-type-btn" id="vc-confirm-delete-btn" style="color: var(--ovo-night-danger, #ff3b30); font-weight: 600;">删除记录</button>
            </div>
            <button class="vc-type-cancel" id="vc-cancel-delete-btn">取消</button>
        `;
        
        const deleteBtn = document.getElementById('vc-confirm-delete-btn');
        const close = this.openHistoryLayer(modal, true);
        deleteBtn.onclick = () => {
            close();
            this.deleteCallRecord(recordId, domElement);
        };
    },

    deleteCallRecord: async function(recordId, domElement) {
        const chat = this.state.currentChat;
        if (!chat) return;
        const index = chat.callHistory.findIndex(r => r.id === recordId);
        if (index !== -1) {
            const [record] = chat.callHistory.splice(index, 1);
            const msgIndex = chat.history.findIndex(m => m.callRecordId === recordId);
            const removed = msgIndex < 0 ? [] : chat.history.splice(msgIndex, 1);
            this.stopHistoryAudio(record);
            domElement.inert = true;
            document.getElementById('vc-history-close-btn').focus({ preventScroll: true });
            if (await saveData() === false) {
                chat.callHistory.splice(index, 0, record);
                if (removed.length) chat.history.splice(msgIndex, 0, ...removed);
                domElement.inert = false;
                showToast('删除失败，请重试');
                return;
            }
            try {
                await this.pendingCallAudio.get(recordId);
                await dexieDB.callAudio.where('[chatId+recordId]').equals([chat.id, recordId]).delete();
            } catch {
                showToast('记录已删除，本机原声清理失败');
            }

            // 3. 移除 DOM
            domElement.style.height = domElement.offsetHeight + 'px';
            domElement.style.transition = 'height 0.3s ease, opacity 0.3s ease';
            requestAnimationFrame(() => {
                domElement.style.height = '0';
                domElement.style.opacity = '0';
            });
            setTimeout(() => {
                domElement.remove();
                // 如果列表空了，显示提示
                const listContainer = document.getElementById('vc-history-list');
                if (listContainer.children.length === 0) {
                    listContainer.innerHTML = '<div class="vc-history-empty">暂无通话记录</div>';
                }
            }, 300);

            // 刷新聊天界面
            if (typeof renderMessages === 'function' && currentChatId === this.state.currentChat.id) {
                renderMessages(false, false);
            }
        }
    },

    formatDuration: function(seconds) {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        if (m === 0) return `${s}秒`;
        return `${m}分${s}秒`;
    },

    // === 保存 NovelAI 生成的图片 ===
    saveNaiImage: async function() {
        const imgEl = document.getElementById('vc-nai-bg-img');
        if (!imgEl || !imgEl.src || imgEl.src === '' || imgEl.src === window.location.href) {
            showToast('当前没有可保存的图片');
            return;
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        await OvoFileDownload.saveImage(imgEl.src, `videocall_${timestamp}.png`);
    },

    // === 收起/展开聊天文本内容 ===
    toggleChatArea: function() {
        const chatArea = document.getElementById('vc-chat-container');
        const toggleBtn = document.getElementById('vc-chat-toggle-btn');
        if (!chatArea || !toggleBtn) return;

        const iconDown = toggleBtn.querySelector('.vc-toggle-icon-down');
        const iconUp = toggleBtn.querySelector('.vc-toggle-icon-up');

        if (chatArea.classList.contains('vc-chat-collapsed')) {
            // 当前是收起状态 → 展开
            chatArea.classList.remove('vc-chat-collapsed');
            iconDown.style.display = 'block';
            iconUp.style.display = 'none';
            toggleBtn.title = '收起聊天';
            setTimeout(() => {
                chatArea.scrollTo({ top: chatArea.scrollHeight, behavior: 'smooth' });
            }, 100);
        } else {
            // 当前是展开状态 → 收起
            chatArea.classList.add('vc-chat-collapsed');
            iconDown.style.display = 'none';
            iconUp.style.display = 'block';
            toggleBtn.title = '展开聊天';
        }
    },

    // === TTS 功能 ===
    // fromAutoPlay:  true = 通话中自动播放，使用排队接口且不弹 toast
    handleTTSClick: async function(content, fromAutoPlay, session, line, message) {
        try {
            if (typeof MinimaxTTSService === 'undefined') {
                console.error('[VideoCall] MinimaxTTSService 未加载');
                showToast('TTS 服务未加载');
                return;
            }

            // 两个开关必须同时打开才进行 TTS，任一未开启则静默忽略
            if (!MinimaxTTSService.config.enabled) return;

            const chatId = this.state.currentChat?.id;
            if (!chatId) {
                showToast('无法获取角色配置');
                return;
            }

            if (typeof db !== 'undefined' && db.characters) {
                const _chat = db.characters.find(c => c.id === chatId);
                if (!_chat || !_chat.ttsConfig || !_chat.ttsConfig.chatTtsEnabled) return;
            }

            // 两个开关都开了，但 API 配置不完整时才提示
            if (!MinimaxTTSService.isConfigured()) {
                showToast('TTS 配置不完整，请检查 API 设置');
                return;
            }

            if (typeof VoiceSelector === 'undefined') {
                console.error('[VideoCall] VoiceSelector 未加载');
                showToast('音色选择器未加载');
                return;
            }

            const voiceConfig = VoiceSelector.getVoiceConfig(chatId);
            if (!voiceConfig || !voiceConfig.voiceId) {
                showToast('请先为角色设置语音音色');
                return;
            }

            const voiceId = voiceConfig.voiceId;
            const language = voiceConfig.language;
            const speed = voiceConfig.speed;
            const opts = { speed: speed ?? undefined, inspectAction: '通话 › 播放台词', inspectChat:this.state.currentChat };
            if (session) {
                const chat = this.state.currentChat;
                opts.playKey = 'call:' + session.id;
                opts.shouldPlay = () => this.state.isCallActive && this.callAudio === session && session.context[line] === message;
                opts.onAudioReady = url => this.captureCallAudio(session, chat, line, url);
            }

            // 通话中：排队播放，播完一句再播下一句，不打断、不重复消耗
            if (fromAutoPlay && this.state.isCallActive) {
                MinimaxTTSService.synthesizeAndPlayQueued(content, voiceId, language, opts);
                return;
            }

            // 手动点击：立即播放并提示
            if (!fromAutoPlay) {
                showToast('🔊 正在播放...');
            }
            await MinimaxTTSService.synthesizeAndPlay(content, voiceId, language, opts);

        } catch (err) {
            console.error('[VideoCall] TTS 播放失败:', err);
            
            // 如果是自动播放被浏览器拦截
            if (fromAutoPlay && (err.name === 'NotAllowedError' || err.message.includes('play() request was interrupted'))) {
                // 首次失败时给出提示
                if (typeof MinimaxTTSService !== 'undefined' && !MinimaxTTSService.hasShownAutoplayTip) {
                    MinimaxTTSService.hasShownAutoplayTip = true;
                    showToast('浏览器阻止了自动播放，请点击消息手动播放，或在浏览器设置中允许本网站自动播放声音', 5000);
                }
                return; // 静默失败，不打断通话
            }
            
            // 手动点击时才显示详细错误提示
            if (!fromAutoPlay) {
                if (err.message.includes('TTS 未配置')) {
                    showToast('请先在 API 设置中配置 TTS');
                } else if (err.message.includes('API 请求失败')) {
                    showToast('TTS 服务请求失败，请检查配置');
                } else if (err.message.includes('文本为空')) {
                    showToast('无可播放的内容');
                } else {
                    showToast('播放失败，请重试');
                }
            }
        }
    }
};

// 导出全局变量
window.VideoCallModule = VideoCallModule;
