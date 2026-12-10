// --- 联系人界面逻辑 (js/contacts.js) ---

let currentPersonaIndex = 0;
let currentEditingBindingCharId = null;
const personaBindingDrafts = new WeakMap();
let activeProfileOverlay;
let returningFromProfileOverlay = false;

// 联系人屏幕初始化
function setupContactsScreen() {
    renderMyProfile();
    renderContactList();

    // 绑定我的名片点击事件 -> 跳转到新的“我的档案”页面
    const myProfileSection = document.getElementById('my-profile-section');
    if (myProfileSection) {
        myProfileSection.addEventListener('click', () => {
            openMyProfileScreen('contacts-screen');
        });
    }
    document.querySelector('#my-profile-screen .back-btn')?.addEventListener('click', event => {
        if (event.currentTarget.dataset.target !== 'moments-screen') return;
        event.stopPropagation();
        openMomentsHome();
        document.getElementById('moments-avatar-btn').focus({ preventScroll: true });
    });

    // 点击遮罩关闭 Profile Card
    const profileCardModal = document.getElementById('profile-card-modal');
    if (profileCardModal) {
        profileCardModal.addEventListener('click', (e) => {
            if (e.target === profileCardModal) {
                profileCardModal.classList.remove('visible');
            }
        });
    }

    // 资料卡中的“发消息”按钮
    const pcMessageBtn = document.getElementById('pc-message-btn');
    if (pcMessageBtn) {
        pcMessageBtn.addEventListener('click', () => {
            const charId = pcMessageBtn.dataset.charId;
            if (charId) {
                document.getElementById('profile-card-modal').classList.remove('visible');
                currentChatId = charId;
                currentChatType = 'private';
                const char = db.characters.find(c => c.id === charId);
                if (char) {
                    updateCustomBubbleStyle(currentChatId, char.customBubbleCss, char.useCustomBubbleCss);
                }
                openChatRoom(currentChatId, currentChatType);
            }
        });
    }
    
    // 初始化资料卡设置按钮
    const pcSettingsBtn = document.getElementById('pc-settings-btn');
    if (pcSettingsBtn) {
        pcSettingsBtn.addEventListener('click', () => {
            const charId = document.getElementById('pc-message-btn').dataset.charId;
            if (charId) {
                document.getElementById('profile-card-modal').classList.remove('visible');
                currentChatId = charId;
                currentChatType = 'private';
                loadSettingsToSidebar();
                switchScreen('chat-settings-screen');
            }
        });
    }

    // 点击 Token 数字打开 Token 分布弹窗
    const pcStatTokenClick = document.getElementById('pc-stat-token-click');
    if (pcStatTokenClick) {
        pcStatTokenClick.addEventListener('click', () => {
            const charId = document.getElementById('pc-message-btn').dataset.charId;
            if (charId && typeof getChatTokenBreakdown === 'function') {
                openTokenDistributionModal(charId);
            }
        });
    }

    // 从对话用量进入存储分析页。
    const tokenDistCloseBtn = document.getElementById('token-distribution-close-btn');
    const tokenDistModal = document.getElementById('token-distribution-modal');
    tokenDistCloseBtn?.addEventListener('click', () => tokenDistModal._tokenDialogs?.close());
    document.getElementById('token-storage-link')?.addEventListener('click', () => {
        tokenDistModal._tokenDialogs?.close(() => switchScreen('storage-analysis-screen'));
    });

    // --- My Profile Screen Listeners ---
    // 资料卡背景图更换功能
    setupBannerChangeListeners();

    const mpSaveBtn = document.getElementById('mp-save-btn');
    if (mpSaveBtn) mpSaveBtn.addEventListener('click', saveCurrentPersona);

    const mpAddBindingBtn = document.getElementById('mp-add-binding-btn');
    if (mpAddBindingBtn) mpAddBindingBtn.addEventListener('click', openCharSelectModal);

    const mpDeletePersonaBtn = document.getElementById('mp-delete-persona-btn');
    if (mpDeletePersonaBtn) mpDeletePersonaBtn.addEventListener('click', deleteCurrentPersona);

    const mpSetActiveBtn = document.getElementById('mp-set-active-btn');
    if (mpSetActiveBtn) mpSetActiveBtn.addEventListener('click', setAsActivePersona);

    // Carousel Avatar Upload
    const mpAvatarUpload = document.getElementById('mp-carousel-avatar-upload');
    if (mpAvatarUpload) {
        mpAvatarUpload.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            const preset = db.myPersonaPresets?.[currentPersonaIndex];
            if (file && preset) {
                try {
                    const compressedUrl = await compressImage(file, {quality: 0.8, maxWidth: 300, maxHeight: 300});
                    const index = db.myPersonaPresets.indexOf(preset);
                    if (index < 0) return;
                    preset.avatar = compressedUrl;
                    const image = document.getElementById('mp-carousel').children[index]?.querySelector('img');
                    if (image) image.src = compressedUrl;
                    if (index === currentPersonaIndex) updateBgBlur(compressedUrl);
                } catch (err) {
                    showToast('头像处理失败');
                } finally {
                    e.target.value = '';
                }
            }
        });
    }

    // Exclusive Panel Buttons
    document.getElementById('mp-panel-close-btn')?.addEventListener('click', closeExclusivePanel);
    setupProfileOverlay('mp-exclusive-sheet', closeExclusivePanel);
    
    document.getElementById('mp-panel-confirm-btn')?.addEventListener('click', confirmExclusiveSetting);
    document.getElementById('mp-panel-unbind-btn')?.addEventListener('click', unbindCharacter);

    // Char Select Modal Buttons
    document.getElementById('mp-char-select-cancel')?.addEventListener('click', closeProfileOverlay);
    document.getElementById('mp-char-select-confirm')?.addEventListener('click', confirmCharSelection);
    setupProfileOverlay('mp-char-select-modal', closeProfileOverlay);
    window.addEventListener('popstate', event => {
        returningFromProfileOverlay = false;
        if (activeProfileOverlay && !event.state?.ovoProfileOverlay) activeProfileOverlay.onClose();
    });
    
    // 监听输入框变化，实时更新内存数据 (name, persona)
    document.getElementById('mp-name-input')?.addEventListener('input', (e) => {
        if (db.myPersonaPresets[currentPersonaIndex]) {
            db.myPersonaPresets[currentPersonaIndex].name = e.target.value;
        }
    });
    document.getElementById('mp-persona-input')?.addEventListener('input', (e) => {
        if (db.myPersonaPresets[currentPersonaIndex]) {
            db.myPersonaPresets[currentPersonaIndex].persona = e.target.value;
        }
    });
}

// 渲染联系人页面的“我的名片”
function renderMyProfile() {
    let myName = 'User Name';
    let myStatus = '';
    let myAvatar = 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg';

    let activePersona = null;
    if (db.activePersonaId) {
        activePersona = db.myPersonaPresets.find(p => p.id === db.activePersonaId);
    }
    
    // 如果没有指定的 activePersona，回退到第一个
    if (!activePersona && db.myPersonaPresets && db.myPersonaPresets.length > 0) {
        activePersona = db.myPersonaPresets[0];
    }

    if (activePersona) {
        myName = activePersona.name || 'User';
        myStatus = activePersona.persona || '';
        myAvatar = activePersona.avatar || myAvatar;
    } else if (db.characters && db.characters.length > 0) {
        const firstChar = db.characters[0];
        myName = firstChar.myName || 'User Name';
        myStatus = firstChar.myPersona ? firstChar.myPersona.substring(0, 30) : ''; 
        myAvatar = firstChar.myAvatar || 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg';
    }

    const avatarEl = document.getElementById('contacts-my-avatar');
    const nameEl = document.getElementById('contacts-my-name');
    const statusEl = document.getElementById('contacts-my-status');

    if (avatarEl) avatarEl.src = myAvatar;
    if (nameEl) nameEl.textContent = myName;
    if (statusEl) {
        statusEl.textContent = ''; // 清空内容
        statusEl.style.display = 'none'; // 隐藏元素
    }
}

// 渲染联系人列表
function renderContactList() {
    const listContainer = document.getElementById('contacts-list');
    const countEl = document.getElementById('friends-count');
    if (!listContainer) return;

    listContainer.innerHTML = '';
    
    // 过滤掉可能残留在内存里但已经被删除（无ID或ID异常）的幽灵角色
    // 确保这里的列表和聊天列表 (chat_list) 保持数据一致性
    const allContacts = (db.characters || []).filter(c => c && c.id);
    
    if (countEl) countEl.textContent = allContacts.length;

    // 按名称排序
    const sortedContacts = [...allContacts].sort((a, b) => {
        return (a.remarkName || a.realName || '').localeCompare(b.remarkName || b.realName || '');
    });

    sortedContacts.forEach(char => {
        const li = document.createElement('li');
        li.className = 'profile-item';
        
        const statusText = char.status || (char.persona ? char.persona.substring(0, 20) + '...' : '');

        li.innerHTML = `
            <img src="${char.avatar}" alt="" class="profile-avatar squircle">
            <div class="profile-info">
                <div class="profile-name"></div>
                <div class="profile-status">${statusText}</div>
            </div>
        `;
        
        li.querySelector('.profile-avatar').alt = char.remarkName || '';
        li.querySelector('.profile-name').textContent = char.remarkName || '';
        li.addEventListener('click', () => {
            openProfileCard(char.id);
        });

        listContainer.appendChild(li);
    });
}

// 资料卡背景图更换
function setupBannerChangeListeners() {
    const header = document.getElementById('pc-header');
    const modal = document.getElementById('pc-banner-modal');
    const fileInput = document.getElementById('pc-banner-file-input');
    const urlInput = document.getElementById('pc-banner-url-input');
    const preview = document.getElementById('pc-banner-preview');
    const form = document.getElementById('pc-banner-form');
    if (!header || !modal) return;

    const DEFAULT_BANNER = 'https://i.postimg.cc/g0ZZDXfg/Camera_1040g3k031kbtbqsdk8105o6u9s3g8jicmr9oq9g.jpg';
    const getCharId = () => document.getElementById('pc-message-btn')?.dataset?.charId;

    const updatePreview = (url) => {
        if (url) {
            preview.style.backgroundImage = `url('${url}')`;
            preview.querySelector('span').style.display = 'none';
        } else {
            preview.style.backgroundImage = '';
            preview.querySelector('span').style.display = '';
        }
    };

    const applyBannerToHeader = (imageUrl) => {
        const h = document.getElementById('pc-header');
        const src = imageUrl || DEFAULT_BANNER;
        h.style.background = `linear-gradient(to bottom, rgba(0,0,0,0.4), transparent), url('${src}') center/cover`;
    };

    const closeModal = () => {
        modal.classList.remove('visible');
        if (urlInput) urlInput.value = '';
        updatePreview('');
        if (fileInput) fileInput.value = '';
    };

    // 点击背景图打开弹窗
    header.addEventListener('click', (e) => {
        if (e.target.closest('.pc-avatar')) return;
        const charId = getCharId();
        if (!charId) return;
        const char = db.characters.find(c => c.id === charId);
        if (char?.bannerImage) {
            urlInput.value = char.bannerImage;
            updatePreview(char.bannerImage);
        }
        modal.classList.add('visible');
    });

    // 点击遮罩关闭
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    // URL输入实时预览
    urlInput?.addEventListener('input', () => {
        updatePreview(urlInput.value.trim());
    });

    // 本地上传
    fileInput?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            showToast('正在处理图片...');
            const compressedUrl = await compressImage(file, { quality: 0.85, maxWidth: 1080, maxHeight: 720 });
            urlInput.value = compressedUrl;
            updatePreview(compressedUrl);
        } catch (err) {
            showToast('图片处理失败');
        }
    });

    // 保存
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const charId = getCharId();
        if (!charId) return;
        const char = db.characters.find(c => c.id === charId);
        if (!char) return;
        const url = urlInput.value.trim();
        char.bannerImage = url || '';
        applyBannerToHeader(url);
        await saveCharacter(charId);
        closeModal();
        showToast('背景图已更新');
    });

    // 重置
    document.getElementById('pc-banner-reset-btn')?.addEventListener('click', async () => {
        const charId = getCharId();
        if (!charId) return;
        const char = db.characters.find(c => c.id === charId);
        if (!char) return;
        char.bannerImage = '';
        applyBannerToHeader('');
        await saveCharacter(charId);
        closeModal();
        showToast('背景图已重置');
    });
}

// 打开角色资料卡
function openProfileCard(charId) {
    const char = db.characters.find(c => c.id === charId);
    if (!char) return;

    document.getElementById('pc-avatar').src = char.avatar;
    document.getElementById('pc-name').textContent = char.realName || char.remarkName;
    document.getElementById('pc-remark').textContent = `@${char.remarkName}`;

    // 应用角色自定义背景图
    const header = document.getElementById('pc-header');
    const defaultBanner = "url('https://i.postimg.cc/g0ZZDXfg/Camera_1040g3k031kbtbqsdk8105o6u9s3g8jicmr9oq9g.jpg')";
    if (char.bannerImage) {
        header.style.background = `linear-gradient(to bottom, rgba(0,0,0,0.4), transparent), url('${char.bannerImage}') center/cover`;
    } else {
        header.style.background = `linear-gradient(to bottom, rgba(0,0,0,0.4), transparent), ${defaultBanner} center/cover`;
    }
    
    const msgCount = char.history ? char.history.length : 0;
    document.getElementById('pc-stat-msg-count').textContent = msgCount;

    let tokenCount = 0;
    if (typeof estimateChatTokens === 'function') {
        tokenCount = estimateChatTokens(char.id, 'private');
    }
    const memoryEl = document.getElementById('pc-stat-memory');
    if (memoryEl) memoryEl.textContent = tokenCount;
    if (window.ChatTokenStats) {
        try {
            const snapshot = getChatTokenBreakdown(char.id, 'private');
            if (snapshot.encoding && !snapshot.textExact) ChatTokenStats.refine(snapshot).then(() => {
                if (document.getElementById('pc-message-btn')?.dataset.charId !== char.id) return;
                const fresh = getChatTokenBreakdown(char.id, 'private');
                if (fresh.fingerprint === snapshot.fingerprint && memoryEl) memoryEl.textContent = fresh.total;
            }).catch(() => {});
        } catch (_) { if (memoryEl) memoryEl.textContent = '待检测'; }
    }

    let lastChat = '-';
    if (char.history && char.history.length > 0) {
        const lastMsg = char.history[char.history.length - 1];
        if (lastMsg.timestamp) {
            const date = new Date(lastMsg.timestamp);
            const now = new Date();
            if (date.toDateString() === now.toDateString()) {
                lastChat = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
            } else {
                lastChat = `${date.getMonth() + 1}/${date.getDate()}`;
            }
        }
    }
    document.getElementById('pc-stat-last-chat').textContent = lastChat;

    const personaText = char.persona || '暂无人设描述...';
    document.getElementById('pc-persona-text').textContent = personaText;

    const messageBtn = document.getElementById('pc-message-btn');
    messageBtn.dataset.charId = charId;

    document.getElementById('profile-card-modal').classList.add('visible');

    if (window.GuideSystem) {
        setTimeout(() => window.GuideSystem.check('guide_token_distribution'), 300);
    }
}

// 对话用量和明细共用浏览器的模态层，历史返回时只关闭当前一层。
function setupTokenDistributionDialogs(modal) {
    const entry = document.getElementById('pc-stat-token-click');
    const sourceDialog = document.getElementById('token-source-dialog');
    const diagnosticsDialog = document.getElementById('token-diagnostics-dialog');
    let session = null;
    let detail = null;
    let pendingClose = null;

    function rememberDepth(depth) {
        try {
            history.pushState({ ...history.state, ovoTokenDistribution: { session, depth } }, '');
        } catch (_) {
            // The native dialog can still close when browser history is unavailable.
        }
    }

    function closeTo(depth) {
        const closedDetail = detail;
        if (detail && depth < 2) {
            detail.dialog.close();
            detail = null;
        }
        if (depth === 0) {
            modal.classList.remove('visible');
            if (modal.open) modal.close();
            session = null;
            if (document.getElementById('profile-card-modal')?.classList.contains('visible')) {
                entry?.focus({ preventScroll: true });
            }
        } else if (closedDetail && !detail) {
            const source = closedDetail.sourceKey;
            const trigger = source ? [...modal.querySelectorAll('[data-token-source]')]
                .find(row => row.dataset.tokenSource === source) : closedDetail.trigger;
            (trigger || modal.querySelector('.token-dialog-close')).focus({ preventScroll: true });
        }
    }

    function requestClose(depth, afterClose) {
        if (pendingClose) return;
        const current = history.state?.ovoTokenDistribution;
        if (session && current?.session === session && current.depth > depth) {
            pendingClose = { afterClose };
            history.go(depth - current.depth);
            return;
        }
        closeTo(depth);
        afterClose?.();
    }

    window.addEventListener('popstate', event => {
        if (!session) return;
        const current = event.state?.ovoTokenDistribution;
        const depth = current?.session === session ? current.depth : 0;
        const callback = pendingClose?.afterClose;
        pendingClose = null;
        closeTo(depth);
        callback?.();
    });

    for (const dialog of [modal, sourceDialog, diagnosticsDialog]) {
        const depth = dialog === modal ? 0 : 1;
        const onBackdrop = event => {
            if (event.target !== dialog) return false;
            const rect = dialog.getBoundingClientRect();
            return event.clientX < rect.left || event.clientX >= rect.right ||
                event.clientY < rect.top || event.clientY >= rect.bottom;
        };
        let pressedBackdrop = false;
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = onBackdrop(event); });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && onBackdrop(event)) requestClose(depth);
            pressedBackdrop = false;
        });
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            requestClose(depth);
        });
        if (dialog !== modal) {
            dialog.querySelector('.token-dialog-close').addEventListener('click', () => requestClose(depth));
        }
    }

    const diagnosticsTrigger = document.getElementById('token-diagnostics-link');
    diagnosticsTrigger.addEventListener('click', () => openDetail(diagnosticsDialog, diagnosticsTrigger));

    function openDetail(dialog, trigger) {
        if (detail || pendingClose || !modal.classList.contains('visible')) return;
        if (typeof dialog.showModal !== 'function') return;
        dialog.showModal();
        detail = { dialog, trigger, sourceKey: trigger.dataset.tokenSource };
        if (session) rememberDepth(2);
    }

    // The shared screen switch removes the visible class from every overlay.
    new MutationObserver(() => {
        if (modal.open && !modal.classList.contains('visible')) requestClose(0);
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });

    return {
        show() {
            if (pendingClose || modal.classList.contains('visible')) return;
            modal.classList.add('visible');
            if (typeof modal.showModal === 'function') {
                modal.showModal();
                session = String(performance.now());
                rememberDepth(1);
            }
        },
        openSource(trigger) { openDetail(sourceDialog, trigger); },
        closeDetail() { if (detail) requestClose(1); },
        close(afterClose) { requestClose(0, afterClose); }
    };
}

function renderTokenDistributionModal(charId, data) {
    const modal = document.getElementById('token-distribution-modal');
    const list = document.getElementById('token-details-list');
    if (!modal || !list) return;
    modal._tokenDialogs ||= setupTokenDistributionDialogs(modal);

    const sourceDialog = document.getElementById('token-source-dialog');
    const owner = modal.dataset.chatType + ':' + charId;
    if (modal.dataset.tokenSourceOwner !== owner) {
        modal._tokenDialogs.closeDetail();
        delete sourceDialog.dataset.source;
        modal.dataset.tokenSourceOwner = owner;
    }

    const number = value => (value ?? 0).toLocaleString('zh-CN');
    const total = data?.total || 0;
    document.getElementById('token-distribution-total').textContent = number(total);
    document.getElementById('token-message-count').textContent = number(data?.messageCount);
    document.getElementById('token-image-count').textContent = number(data?.mediaCount);
    const actualUsage = document.getElementById('token-actual-usage');
    const usage = data?.actualUsage;
    actualUsage.hidden = !usage;
    actualUsage.textContent = usage ?
        '上次实际输入 ' + (usage.input == null ? '未返回' : number(usage.input)) +
        ' · 输出 ' + (usage.output == null ? '未返回' : number(usage.output)) +
        ' Token（' + new Date(usage.at).toLocaleTimeString() + (usage.model ? ' · ' + usage.model : '') + '）' : '';

    const mainBody = list.closest('.token-dialog-body');
    const previousScroll = modal.classList.contains('visible') ? mainBody.scrollTop : 0;
    const focusedKey = document.activeElement?.dataset.tokenSource;
    let nextFocus = null;
    const details = total ? [...data.details].sort((a, b) => b.value - a.value) : [];
    const rows = document.createDocumentFragment();

    for (const item of details) {
        const percentage = ((item.value / total) * 100).toFixed(1) + '%';
        const canOpen = Boolean(item.desc || item.sections?.length);
        const row = document.createElement(canOpen ? 'button' : 'div');
        row.className = 'token-detail-item';
        if (item.key === 'systemRules') row.classList.add('token-detail-primary');
        row.innerHTML = '<span class="token-detail-name"></span><span class="token-detail-value"></span><span class="token-detail-percent"></span>';
        row.children[0].textContent = item.name;
        row.children[1].textContent = number(item.value);
        const unit = document.createElement('span');
        unit.className = 'token-value-unit';
        unit.textContent = ' Token';
        row.children[1].append(unit);
        row.children[2].textContent = percentage;
        if (canOpen) {
            row.type = 'button';
            row.dataset.tokenSource = item.key;
            row.setAttribute('aria-haspopup', 'dialog');
            row.setAttribute('aria-controls', sourceDialog.id);
            const arrow = document.createElement('span');
            arrow.className = 'token-arrow';
            arrow.setAttribute('aria-hidden', 'true');
            row.append(arrow);
            row.addEventListener('click', () => {
                renderTokenSourceDetails(sourceDialog, item, percentage);
                modal._tokenDialogs.openSource(row);
            });
            if (item.key === focusedKey) nextFocus = row;
        }
        if (sourceDialog.open && sourceDialog.dataset.source === item.key) {
            renderTokenSourceDetails(sourceDialog, item, percentage);
        }
        rows.append(row);
    }

    if (!details.length) {
        const empty = document.createElement('p');
        empty.className = 'token-empty';
        empty.textContent = '暂无 Token 数据';
        rows.append(empty);
    }
    if (sourceDialog.open && !details.some(item => item.key === sourceDialog.dataset.source)) {
        modal._tokenDialogs.closeDetail();
    }
    list.replaceChildren(rows);
    mainBody.scrollTop = previousScroll;
    nextFocus?.focus({ preventScroll: true });
    modal._tokenDialogs.show();
}

function renderTokenSourceDetails(dialog, item, percentage) {
    const body = dialog.querySelector('.token-dialog-body');
    const list = document.getElementById('token-rule-sections');
    const sameSource = dialog.dataset.source === item.key;
    const scroll = sameSource ? body.scrollTop : 0;
    const opened = new Set(sameSource ? [...list.querySelectorAll('details[open]')].map(row => row.dataset.sectionId) : []);
    const activeSection = sameSource ? document.activeElement?.closest('.token-rule-section') : null;
    const focusedSection = activeSection?.dataset.sectionId;
    dialog.dataset.source = item.key;
    document.getElementById('token-source-title').textContent = item.name + '明细';
    document.getElementById('token-source-count').textContent = item.value.toLocaleString('zh-CN') + ' Token';
    document.getElementById('token-source-share').textContent = '占预计输入 ' + percentage;
    document.getElementById('token-detail-desc').textContent = item.desc || '';

    const rows = document.createDocumentFragment();
    let nextFocus = null;
    for (const section of item.sections || []) {
        const row = document.createElement('details');
        row.className = 'token-rule-section';
        row.dataset.sectionId = section.id;
        row.innerHTML = '<summary><span></span><span class="token-rule-count"></span><span class="token-arrow" aria-hidden="true"></span><span class="token-rule-preview"></span></summary><pre></pre>';
        const heading = row.firstElementChild;
        heading.children[0].textContent = section.title || '未识别来源';
        heading.children[1].textContent = section.tokens.toLocaleString('zh-CN') + ' Token';
        heading.children[3].textContent = section.text.slice(0, 240).trim() + (section.text.length > 240 ? '…' : '');
        const original = row.lastElementChild;
        original.tabIndex = 0;
        const fill = () => { if (row.open && !original.firstChild) original.textContent = section.text; };
        row.open = opened.has(section.id);
        fill();
        row.addEventListener('toggle', fill);
        if (focusedSection === section.id) nextFocus = document.activeElement.localName === 'pre' ? original : heading;
        rows.append(row);
    }
    list.replaceChildren(rows);
    body.scrollTop = scroll;
    if (focusedSection) (nextFocus || dialog.querySelector('.token-dialog-close')).focus({ preventScroll: true });
}

// --- NEW My Profile Logic (Cover Flow) ---

function openMyProfileScreen(returnScreen, preset) {
    const back = document.querySelector('#my-profile-screen .back-btn');
    back.dataset.target = returnScreen;
    back.setAttribute('aria-label', returnScreen === 'moments-screen' ? '返回动态' : '返回联系人');
    switchScreen('my-profile-screen');
    setupMyProfileScreen(preset);
    back.focus({ preventScroll: true });
}

function setupMyProfileScreen(preset) {
    // 1. 数据检查与初始化
    if (!db.myPersonaPresets) {
        db.myPersonaPresets = [];
    }

    // 如果完全没有预设，尝试从第一个角色创建一个默认的
    if (db.myPersonaPresets.length === 0) {
        if (db.characters && db.characters.length > 0) {
            const c = db.characters[0];
            db.myPersonaPresets.push({
                id: generateUUID(),
                name: c.myName || 'User',
                avatar: c.myAvatar || 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg',
                persona: c.myPersona || '',
                bindings: {} // 初始为空，保存时才会建立连接
            });
        } else {
            // 完全新号
            db.myPersonaPresets.push({
                id: generateUUID(),
                name: 'User',
                avatar: 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg',
                persona: '',
                bindings: {}
            });
        }
    }

    // 2. 补全字段 (针对老数据)
    db.myPersonaPresets.forEach(p => {
        if (!p.id) p.id = generateUUID();
        if (!p.bindings) p.bindings = {};
    });

    currentPersonaIndex = Math.max(0, db.myPersonaPresets.indexOf(preset));
    renderPersonaCarousel();
    requestAnimationFrame(() => {
        const carousel = document.getElementById('mp-carousel');
        carousel.children[currentPersonaIndex]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
        updateCarouselVisuals();
        updatePersonaInfoArea(currentPersonaIndex);
    });
}

function renderPersonaCarousel() {
    const carousel = document.getElementById('mp-carousel');
    const indicators = document.getElementById('mp-carousel-indicators');
    carousel.innerHTML = '';
    indicators.innerHTML = '';

    // 计算 padding 以保证居中
    // 假设 Item Width = 100, 实际间距 = 60 (100 - 40)
    // 但 CSS 中设置了 scroll-snap-align: center，所以只要 padding 足够大即可
    const containerWidth = carousel.clientWidth || window.innerWidth;
    const itemWidth = 100; // CSS 固定
    const padding = (containerWidth - itemWidth) / 2;
    carousel.style.paddingLeft = `${padding}px`;
    carousel.style.paddingRight = `${padding}px`;

    // 渲染人设卡片
    db.myPersonaPresets.forEach((p, index) => {
        const item = document.createElement('div');
        item.className = 'mp-carousel-item';
        
        const img = document.createElement('img');
        img.src = p.avatar || 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg';
        img.className = 'mp-avatar-card';
        img.onclick = () => {
            if (item.classList.contains('active')) {
                document.getElementById('mp-carousel-avatar-upload').click();
            } else {
                item.scrollIntoView({ behavior: 'smooth', inline: 'center' });
            }
        };

        item.appendChild(img);
        carousel.appendChild(item);

        // Indicator
        const dot = document.createElement('div');
        dot.className = 'mp-indicator';
        indicators.appendChild(dot);
    });

    // 添加“新建”卡片
    const addItem = document.createElement('div');
    addItem.className = 'mp-carousel-item';
    addItem.innerHTML = `<div class="mp-add-card">+</div>`;
    addItem.onclick = createNewPersona;
    carousel.appendChild(addItem);

    // 监听滚动实现 Cover Flow 效果
    let isScrolling = false;
    
    const onScroll = () => {
        if (!isScrolling) {
            requestAnimationFrame(() => {
                updateCarouselVisuals();
                isScrolling = false;
            });
            isScrolling = true;
        }
    };
    
    carousel.removeEventListener('scroll', carousel._scrollHandler); // 移除旧监听器如果存在
    carousel._scrollHandler = onScroll;
    carousel.addEventListener('scroll', onScroll);
}

function updateCarouselVisuals() {
    const carousel = document.getElementById('mp-carousel');
    const items = Array.from(carousel.querySelectorAll('.mp-carousel-item'));
    const dots = document.querySelectorAll('.mp-indicator');
    
    const containerCenter = carousel.scrollLeft + carousel.clientWidth / 2;
    
    let minDistance = Infinity;
    let newActiveIndex = -1;

    items.forEach((item, index) => {
        const itemCenter = item.offsetLeft + item.offsetWidth / 2;
        const distance = Math.abs(containerCenter - itemCenter);
        
        // 动态样式计算 (Cover Flow)
        // 距离越远：Scale 越小 (0.8 -> 1.1)，Blur 越大 (2 -> 0)，Z-Index 越小
        
        // 归一化距离：相对于 itemWidth (约60-100)
        // 范围控制在 300px 内变化
        const range = 200; 
        let progress = Math.min(distance / range, 1); // 0 (center) -> 1 (far)
        
        const scale = 1.1 - (progress * 0.3); // 1.1 -> 0.8
        const blur = progress * 3; // 0 -> 3px
        const opacity = 1 - (progress * 0.4); // 1 -> 0.6
        const zIndex = 100 - Math.floor(progress * 100);
        
        item.style.transform = `scale(${scale})`;
        item.style.filter = `blur(${blur}px)`;
        item.style.opacity = opacity;
        item.style.zIndex = zIndex;

        // 找最近的 item 作为 active
        if (distance < minDistance) {
            minDistance = distance;
            newActiveIndex = index;
        }
    });

    // 只有当完全停下或者距离足够近时才切换数据上下文
    // 但为了响应性，这里实时高亮 index
    // 注意：最后一张是“新建按钮”，不算有效人设索引
    
    if (newActiveIndex !== -1) {
        items.forEach(it => it.classList.remove('active'));
        items[newActiveIndex].classList.add('active');
        
        // 更新 Indicator (注意 items 长度比 dots 多 1)
        dots.forEach((dot, idx) => {
            if (idx === newActiveIndex) dot.classList.add('active');
            else dot.classList.remove('active');
        });

        // 如果索引变了，且是有效人设索引，更新下方信息
        if (newActiveIndex !== currentPersonaIndex && newActiveIndex < db.myPersonaPresets.length) {
            currentPersonaIndex = newActiveIndex;
            updatePersonaInfoArea(currentPersonaIndex);
        }
    }
}

function updatePersonaInfoArea(index) {
    const p = db.myPersonaPresets[index];
    if (!p) return;

    // 更新 Input 值 (避免触发 input 事件导致循环更新，直接设 value)
    const nameInput = document.getElementById('mp-name-input');
    const personaInput = document.getElementById('mp-persona-input');
    if (nameInput.value !== p.name) nameInput.value = p.name || '';
    if (personaInput.value !== p.persona) personaInput.value = p.persona || '';
    
    updateBgBlur(p.avatar);
    renderBindingTags(p);

    // Update "Set as Active" button state
    const setActiveBtn = document.getElementById('mp-set-active-btn');
    if (setActiveBtn) {
        // 判断当前是否是“激活”状态
        // 1. db.activePersonaId 匹配
        // 2. 或者 db.activePersonaId 为空且 index 为 0 (默认第一个)
        const isDefaultActive = !db.activePersonaId && index === 0;
        const isExplicitActive = db.activePersonaId === p.id;
        
        if (isDefaultActive || isExplicitActive) {
            setActiveBtn.classList.add('active');
            setActiveBtn.title = '当前展示中';
        } else {
            setActiveBtn.classList.remove('active');
            setActiveBtn.title = '设为展示名片';
        }
    }
}

function setAsActivePersona() {
    const p = db.myPersonaPresets[currentPersonaIndex];
    if (!p) return;
    
    // Check if already active
    if (db.activePersonaId === p.id) return;
    if (!db.activePersonaId && currentPersonaIndex === 0) return;

    db.activePersonaId = p.id;
    saveGlobalSettings();
    renderMyProfile(); // 刷新联系人界面
    
    // 更新按钮状态
    updatePersonaInfoArea(currentPersonaIndex);
    
    showToast('已设为当前展示名片');
}

function updateBgBlur(url) {
    const bg = document.getElementById('mp-bg-blur');
    if (bg) {
        bg.style.backgroundImage = `url(${url})`;
    }
}

function renderBindingTags(preset) {
    const container = document.getElementById('mp-tags-container');
    const addBtn = document.getElementById('mp-add-binding-btn');
    container.replaceChildren();
    const bindings = getProfileBindings(preset);
    for (const [charId, binding] of Object.entries(bindings)) {
        const char = db.characters.find(c => c.id === charId);
        if (!char) continue;

        const tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'mp-tag';
        tag.classList.toggle('has-extra', Boolean(binding.extraPersona?.trim()));
        tag.dataset.charId = charId;
        const avatar = document.createElement('img');
        avatar.className = 'mp-tag-avatar';
        avatar.alt = '';
        if (char.avatar) avatar.src = char.avatar;
        const label = document.createElement('span');
        label.textContent = char.remarkName || char.realName || '未命名角色';
        tag.append(avatar, label);
        tag.addEventListener('click', () => openExclusivePanel(charId));
        container.appendChild(tag);
    }
    container.appendChild(addBtn);
}

function createNewPersona() {
    const newPersona = {
        id: generateUUID(),
        name: '新身份',
        avatar: 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg', 
        persona: '',
        bindings: {}
    };
    db.myPersonaPresets.push(newPersona);
    renderPersonaCarousel();
    
    setTimeout(() => {
        const carousel = document.getElementById('mp-carousel');
        const items = document.querySelectorAll('.mp-carousel-item');
        if (items.length >= 2) {
            items[items.length - 2].scrollIntoView({ behavior: 'smooth', inline: 'center' });
        }
    }, 100);
}

function deleteCurrentPersona() {
    if (db.myPersonaPresets.length <= 1) {
        showToast('至少保留一个档案');
        return;
    }
    
    if (confirm('确定删除当前人设档案吗？')) {
        db.myPersonaPresets.splice(currentPersonaIndex, 1);
        saveGlobalSettings();
        
        currentPersonaIndex = Math.max(0, currentPersonaIndex - 1);
        renderPersonaCarousel();
        
        setTimeout(() => {
            const carousel = document.getElementById('mp-carousel');
            const items = carousel.querySelectorAll('.mp-carousel-item');
            if (items[currentPersonaIndex]) {
               items[currentPersonaIndex].scrollIntoView({ inline: 'center' });
            }
        }, 50);
        
        showToast('已删除');
    }
}

// --- Tag & Binding Logic ---

function getProfileBindings(preset) {
    return personaBindingDrafts.get(preset) || preset.bindings || {};
}

function editProfileBindings(preset) {
    const draft = { ...getProfileBindings(preset) };
    personaBindingDrafts.set(preset, draft);
    return draft;
}

function setupProfileOverlay(id, onClose) {
    const overlay = document.getElementById(id);
    if (!overlay) return;
    const panel = overlay.firstElementChild;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', id === 'mp-char-select-modal' ? '选择要绑定的角色' : '角色专属设定');
    let pressedBackdrop = false;
    overlay.addEventListener('pointerdown', event => { pressedBackdrop = event.target === overlay; });
    overlay.addEventListener('click', event => {
        if (event.target === overlay) {
            event.stopPropagation();
            if (pressedBackdrop) onClose();
        }
        pressedBackdrop = false;
    });
    overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
        }
        if (event.key === 'Tab') {
            const controls = panel.querySelectorAll('input:not([disabled]), textarea:not([disabled]), button:not([disabled])');
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && event.target === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && event.target === last) {
                event.preventDefault();
                first.focus();
            }
        }
    });
}

function openProfileOverlay(id, focusId, onClose) {
    const overlay = document.getElementById(id);
    const siblings = Array.from(overlay.parentElement.children).filter(element => element !== overlay && !element.inert);
    activeProfileOverlay = { overlay, siblings, onClose };
    for (const element of siblings) element.inert = true;
    overlay.classList.add('visible');
    document.getElementById(focusId).focus({ preventScroll: true });
    if (!history.state?.ovoProfileOverlay) history.pushState({ ...history.state, ovoProfileOverlay: true }, '');
}

function closeProfileOverlay() {
    if (!activeProfileOverlay) return;
    const { overlay, siblings } = activeProfileOverlay;
    activeProfileOverlay = null;
    overlay.classList.remove('visible');
    for (const element of siblings) element.inert = false;
    document.getElementById('mp-add-binding-btn').focus({ preventScroll: true });
    if (history.state?.ovoProfileOverlay) {
        returningFromProfileOverlay = true;
        history.back();
    }
}

function openExclusivePanel(charId) {
    if (activeProfileOverlay || returningFromProfileOverlay) return;
    const p = db.myPersonaPresets[currentPersonaIndex];
    const binding = getProfileBindings(p)[charId];
    const char = db.characters.find(c => c.id === charId);
    
    if (!binding || !char) return;
    currentEditingBindingCharId = charId;

    document.getElementById('mp-panel-char-avatar').src = char.avatar;
    document.getElementById('mp-panel-char-name').textContent = char.remarkName;
    
    document.getElementById('mp-panel-input').value = binding.extraPersona || '';
    document.getElementById('mp-panel-override-check').checked = binding.override || false;

    openProfileOverlay('mp-exclusive-sheet', 'mp-panel-close-btn', closeExclusivePanel);
}

function closeExclusivePanel() {
    closeProfileOverlay();
    const trigger = Array.from(document.querySelectorAll('#mp-tags-container .mp-tag'))
        .find(tag => tag.dataset.charId === currentEditingBindingCharId) || document.getElementById('mp-add-binding-btn');
    currentEditingBindingCharId = null;
    trigger.focus({ preventScroll: true });
}

function confirmExclusiveSetting() {
    if (!currentEditingBindingCharId) return;
    
    const extra = document.getElementById('mp-panel-input').value;
    const override = document.getElementById('mp-panel-override-check').checked;
    
    const p = db.myPersonaPresets[currentPersonaIndex];
    const binding = getProfileBindings(p)[currentEditingBindingCharId];
    if (binding) {
        editProfileBindings(p)[currentEditingBindingCharId] = { ...binding, extraPersona: extra, override };
    }
    
    renderBindingTags(p);
    closeExclusivePanel();
}

function unbindCharacter() {
    if (!currentEditingBindingCharId) return;
    
    if (confirm('确定解除绑定？')) {
        const p = db.myPersonaPresets[currentPersonaIndex];
        delete editProfileBindings(p)[currentEditingBindingCharId];
        renderBindingTags(p);
        closeExclusivePanel();
    }
}

// --- Char Selection Modal ---

function openCharSelectModal() {
    if (activeProfileOverlay || returningFromProfileOverlay) return;
    const list = document.getElementById('mp-char-select-list');
    list.replaceChildren();
    
    const p = db.myPersonaPresets[currentPersonaIndex];
    const bindings = getProfileBindings(p);
    const availableChars = db.characters.filter(c => !Object.hasOwn(bindings, c.id));
    
    if (availableChars.length === 0) {
        list.innerHTML = '<div style="padding:20px;text-align:center;color:var(--ovo-night-muted, #999);">所有角色都已绑定</div>';
    } else {
        availableChars.forEach(char => {
            const item = document.createElement('label');
            item.className = 'mp-select-item';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'mp-select-checkbox';
            checkbox.value = char.id;
            const avatar = document.createElement('img');
            avatar.className = 'mp-select-avatar';
            avatar.alt = '';
            if (char.avatar) avatar.src = char.avatar;
            const name = document.createElement('span');
            name.className = 'mp-select-name';
            const previous = getOtherPersonaBindings(p, char.id);
            name.textContent = (char.remarkName || char.realName || '未命名角色')
                + (previous.length ? `（当前绑定：${previous.map(item => item.name || '未命名人设').join('、')}）` : '');
            item.append(checkbox, avatar, name);
            list.appendChild(item);
        });
    }

    openProfileOverlay('mp-char-select-modal', 'mp-char-select-cancel', closeProfileOverlay);
}

function getOtherPersonaBindings(preset, charId) {
    return db.myPersonaPresets.filter(other => other !== preset && Object.hasOwn(other.bindings || {}, charId));
}

function confirmCharSelection() {
    const checkboxes = document.querySelectorAll('#mp-char-select-list input:checked');
    const p = db.myPersonaPresets[currentPersonaIndex];
    if (checkboxes.length) {
        const bindings = editProfileBindings(p);
        for (const checkbox of checkboxes) {
            bindings[checkbox.value] = { extraPersona: '', override: false };
        }
        renderBindingTags(p);
    }
    closeProfileOverlay();
}

// --- Save & Sync Logic ---

async function saveCurrentPersona() {
    const p = db.myPersonaPresets[currentPersonaIndex];
    const button = document.getElementById('mp-save-btn');
    if (!p || button.disabled) return;

    const name = p.name = document.getElementById('mp-name-input').value;
    const persona = p.persona = document.getElementById('mp-persona-input').value;
    const avatar = p.avatar;
    const bindings = getProfileBindings(p);
    const priorBindings = new Map([[p, p.bindings]]);
    const replacements = [];
    const chats = [];
    for (const [charId, binding] of Object.entries(bindings)) {
        const char = db.characters.find(item => item.id === charId);
        if (!char) continue;
        chats.push({ char, binding });
        if (Object.hasOwn(p.bindings || {}, charId)) continue;
        const previous = getOtherPersonaBindings(p, charId);
        if (previous.length) {
            replacements.push({ char, previous });
            for (const preset of previous) priorBindings.set(preset, preset.bindings);
        }
    }
    if (replacements.length) {
        const details = replacements.map(({ char, previous }) => {
            const oldNames = previous.map(preset => `「${preset.name || '未命名人设'}」`).join('、');
            return `${char.remarkName || char.realName || '未命名角色'}：${oldNames} → 「${name || '未命名人设'}」`;
        });
        if (!confirm(`保存后将替换以下聊天绑定。\n\n${details.join('\n')}\n\n确定改绑？`)) return;
    }

    button.disabled = true;
    const changedChats = [];
    try {
        for (const { char, binding } of chats) {
            const previous = { myName: char.myName, myAvatar: char.myAvatar, myPersona: char.myPersona };
            const extra = binding.extraPersona || '';
            const next = { myName: name, myAvatar: avatar, myPersona: binding.override ? extra : [persona, extra].filter(Boolean).join('\n') };
            changedChats.push({ char, previous, next });
            Object.assign(char, next);
            if (await saveCharacter(char.id) === false) throw new Error('Could not save bound chat');
        }
        p.bindings = bindings;
        for (const { char, previous } of replacements) {
            for (const preset of previous) {
                const remaining = { ...preset.bindings };
                delete remaining[char.id];
                preset.bindings = remaining;
            }
        }
        if (await saveGlobalSettings(['myPersonaPresets']) === false) throw new Error('Could not save persona bindings');
    } catch (error) {
        for (const [preset, previous] of priorBindings) preset.bindings = previous;
        for (const { char, previous, next } of changedChats) {
            for (const key of Object.keys(previous)) {
                if (char[key] === next[key]) char[key] = previous[key];
            }
        }
        await Promise.all(changedChats.map(({ char }) => saveCharacter(char.id)));
        console.warn('Could not save persona:', error);
        showToast('人设保存失败，请重试。');
        button.disabled = false;
        return;
    }

    if (personaBindingDrafts.get(p) === bindings) personaBindingDrafts.delete(p);
    try {
        for (const { char, previous } of changedChats) {
            if (char.myAvatar !== avatar || !window.AvatarSystem) continue;
            if (avatar && avatar !== previous.myAvatar && char.charSenseAvatarChangeEnabled) {
                try {
                    await window.AvatarSystem.recognizeAndNotifyUserAvatarChange(char.id, previous.myAvatar, avatar);
                } catch (error) {
                    console.warn('Avatar recognize/notify failed for char', char.id, error);
                }
            }
            if (char.myAvatar === avatar && window.AvatarSystem.syncManualAvatarChange?.(char.id, avatar, undefined)) {
                await saveCharacter(char.id);
            }
        }
    } finally {
        button.disabled = false;
    }
    renderMyProfile();
    if (typeof currentChatId !== 'undefined' && currentChatType === 'private' && Object.hasOwn(bindings, currentChatId) && typeof renderMessages === 'function') {
        renderMessages(false, true);
    }
    showToast(`已保存并同步到 ${chats.length} 个角色`);
}
