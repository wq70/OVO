// --- Menu Screen & Status Bar Manager Logic ---

// 初始化 Menu 页面
function initMoreMenu() {
    // 初始化搜索模块
    if (window.SearchSystem) {
        window.SearchSystem.init();
        
        // 绑定搜索入口点击
        const searchEntry = document.querySelector('.search-bar-decoration');
        if (searchEntry) {
            searchEntry.addEventListener('click', () => {
                window.SearchSystem.open();
            });
        }
    }

    const menuGrids = document.querySelectorAll('.menu-grid');
    if (!menuGrids.length) return;
    const tavernEntry = document.querySelector('.menu-item[data-action="tavern-bridge"]');
    if (tavernEntry) {
        tavernEntry.setAttribute('role', 'button');
        tavernEntry.tabIndex = 0;
        tavernEntry.addEventListener('keydown', event => {
            if (!['Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            tavernEntry.click();
        });
    }

    menuGrids.forEach(menuGrid => {
    menuGrid.addEventListener('click', (e) => {
        const item = e.target.closest('.menu-item');
        if (!item) return;

        const action = item.dataset.action;
        if (action === 'status-bar') {
            openStatusBarManager();
        } else if (action === 'calendar') {
            showToast('日历功能开发中...');
        } else if (action === 'star') {
            if (typeof openFavoritesScreen === 'function') openFavoritesScreen();
            else showToast('收藏功能加载中…');
        } else if (action === 'regex-filter') {
            if (typeof openRegexFilterManager === 'function') openRegexFilterManager();
            else showToast('正则过滤功能加载中…');
        } else if (action === 'small-account') {
            showToast('小号功能正在开发中…');
        } else if (action === 'moments') {
            openMomentsHome();
        } else if (action === 'online') {
            showToast('联机功能正在开发中…');
        } else if (action === 'tavern-bridge') {
            window.OvoTavernBridge?.openManager(null, item);
        }
    });
    });

    // 绑定状态栏管理界面的按钮事件
    const addStatusPresetBtn = document.getElementById('add-status-preset-btn');
    document.getElementById('status-bar-preset-search')?.addEventListener('input', renderStatusBarManager);
    if (addStatusPresetBtn) {
        addStatusPresetBtn.addEventListener('click', () => {
            openStatusBarEditor();
        });
    }

    const saveStatusPresetBtn = document.getElementById('save-status-preset-btn');
    if (saveStatusPresetBtn) {
        saveStatusPresetBtn.addEventListener('click', saveStatusBarPreset);
    }

    const importStatusPresetBtn = document.getElementById('import-status-preset-btn');
    if (importStatusPresetBtn) importStatusPresetBtn.addEventListener('click', () => document.getElementById('status-preset-import-input').click());

    const statusPresetImportInput = document.getElementById('status-preset-import-input');
    if (statusPresetImportInput) statusPresetImportInput.addEventListener('change', importStatusBarPreset);

// 初始化编辑器预览逻辑
initStatusBarPreview();

    if (typeof initFavoritesScreen === 'function') initFavoritesScreen();

    // 初始化正则过滤模块
    if (typeof initRegexFilter === 'function') initRegexFilter();
    setupMomentsPersonaPicker();
    MomentsPublishing.init();
}

function openMomentsHome() {
    renderMomentsIdentity();
    MomentsPublishing.renderSignature();
    MomentsPublishing.renderFeed();
    switchScreen('moments-screen');
}

function getMomentsPersona() {
    const presets = db.myPersonaPresets || [];
    return (db.momentsPersonaId && presets.find(preset => preset.id === db.momentsPersonaId))
        || (db.activePersonaId && presets.find(preset => preset.id === db.activePersonaId))
        || presets[0];
}

function momentsAvatarFrameKey(personaId) {
    return personaId ? `persona:${personaId}` : 'default';
}

function getMomentsAvatarFrame(personaId) {
    return db.moments?.avatarFrames?.[momentsAvatarFrameKey(personaId)];
}

async function ensureMomentsPersonaId(preset) {
    if (preset.id) return preset.id;
    preset.id = generateUUID();
    let saved;
    try { saved = await saveGlobalSettings(['myPersonaPresets']); }
    finally { if (!saved) delete preset.id; }
    if (!saved) throw new Error('Could not save persona ID');
    return preset.id;
}

function setMomentsAvatar(avatar, source) {
    if (avatar.getAttribute('src') === (source || null)) return;
    avatar.hidden = true;
    avatar.onload = () => { avatar.hidden = false; };
    avatar.onerror = () => { avatar.hidden = true; };
    if (source) avatar.src = source;
    else avatar.removeAttribute('src');
}

function getMomentsIdentity() {
    const preset = getMomentsPersona();
    const explicit = preset?.id && preset.id === db.momentsPersonaId;
    const name = preset?.name?.trim() || (preset && explicit ? '未命名人设' : document.getElementById('more-my-name').textContent.trim()) || '我的动态';
    const source = preset?.avatar || (!explicit && document.getElementById('more-my-avatar').getAttribute('src'));
    return { personaId: preset?.id || '', name, avatar: source || '' };
}

function renderMomentsIdentity() {
    const { name, avatar, personaId } = getMomentsIdentity();
    document.getElementById('moments-hero-name').textContent = name;
    document.getElementById('moments-avatar-fallback').textContent = [...name][0];
    setMomentsAvatar(document.getElementById('moments-my-avatar'), avatar);
    const frame = personaId || !getMomentsPersona() ? getMomentsAvatarFrame(personaId) : undefined;
    window.OvoAvatarFrames?.decorate(document.getElementById('moments-avatar-btn'), frame);
}

function setupMomentsPersonaPicker() {
    const trigger = document.getElementById('moments-avatar-btn');
    const dialog = document.getElementById('moments-persona-dialog');
    const list = document.getElementById('moments-persona-list');
    const feedback = document.getElementById('moments-persona-feedback');
    const frameButton = document.getElementById('moments-avatar-frame-button');
    if (!trigger || !dialog) return;

    const portraits = new Map();
    let saving = false;
    let returningThroughHistory = false;
    let pressedBackdrop = false;

    function closePicker() {
        if (!dialog.open) return;
        dialog.close();
        if (history.state?.ovoMomentsPersonaPicker) {
            returningThroughHistory = true;
            history.back();
        }
    }

    async function selectPersona(preset) {
        if (saving || !db.myPersonaPresets.includes(preset)) return;
        saving = true;
        feedback.hidden = true;
        try {
            const personaId = await ensureMomentsPersonaId(preset);
            const previous = db.momentsPersonaId;
            db.momentsPersonaId = personaId;
            if (await saveGlobalSettings(['momentsPersonaId']) === false) {
                db.momentsPersonaId = previous;
                throw new Error('Could not save moments identity');
            }
            renderMomentsIdentity();
            closePicker();
        } catch (error) {
            console.warn('Could not select moments persona:', error);
            feedback.textContent = '人设切换没有保存，请重试。';
            feedback.hidden = false;
        } finally {
            saving = false;
        }
    }

    trigger.addEventListener('click', () => {
        if (dialog.open || returningThroughHistory || saving) return;
        list.replaceChildren();
        portraits.clear();
        feedback.hidden = true;
        pressedBackdrop = false;
        const current = getMomentsPersona();
        for (const preset of db.myPersonaPresets || []) {
            const name = preset.name?.trim() || '未命名人设';
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'moments-persona-option';
            option.setAttribute('aria-pressed', String(preset === current));
            const portrait = document.createElement('span');
            portrait.className = 'moments-persona-avatar';
            portrait.setAttribute('aria-hidden', 'true');
            portrait.textContent = [...name][0];
            const image = document.createElement('img');
            image.alt = '';
            image.hidden = true;
            setMomentsAvatar(image, preset.avatar);
            portrait.appendChild(image);
            const label = document.createElement('span');
            label.textContent = name;
            const check = document.createElement('span');
            check.setAttribute('aria-hidden', 'true');
            check.textContent = preset === current ? '✓' : '';
            option.append(portrait, label, check);
            portraits.set(preset, portrait);
            if (preset.id) window.OvoAvatarFrames?.decorate(portrait, getMomentsAvatarFrame(preset.id), true);
            option.addEventListener('click', () => selectPersona(preset));
            list.appendChild(option);
        }
        if (!list.children.length) {
            const empty = document.createElement('p');
            empty.textContent = '还没有已保存的人设，可以到「我的档案」添加。';
            list.appendChild(empty);
        }
        dialog.showModal();
        list.scrollTop = 0;
        const selected = list.querySelector('[aria-pressed="true"]');
        if (selected) list.scrollTop = Math.max(0, selected.offsetTop - list.offsetTop - list.clientHeight / 2);
        if (!history.state?.ovoMomentsPersonaPicker) {
            history.pushState({ ...history.state, ovoMomentsPersonaPicker: true }, '');
        }
    });

    frameButton?.addEventListener('click', () => {
        if (saving) return;
        const preset = getMomentsPersona();
        const { name, avatar, personaId } = getMomentsIdentity();
        window.OvoAvatarFrames?.openPicker({
            trigger: frameButton,
            heading: '动态头像框',
            avatar,
            initials: [...name][0],
            radius: '50%',
            adjustable: true,
            equipped: personaId || !preset ? getMomentsAvatarFrame(personaId) : undefined,
            memory: personaId || !preset ? db.moments?.avatarFrameAdjustments?.[momentsAvatarFrameKey(personaId)] : undefined,
            async save(frame, memory) {
                const key = momentsAvatarFrameKey(preset ? await ensureMomentsPersonaId(preset) : '');
                await updateStoredMoments(current => {
                    const avatarFrames = { ...current.avatarFrames };
                    const avatarFrameAdjustments = { ...current.avatarFrameAdjustments };
                    if (frame) avatarFrames[key] = frame;
                    else delete avatarFrames[key];
                    if (Object.keys(memory).length) avatarFrameAdjustments[key] = memory;
                    else delete avatarFrameAdjustments[key];
                    return { ...current, avatarFrames, avatarFrameAdjustments };
                });
                const portrait = portraits.get(preset);
                if (portrait) {
                    const scrollTop = list.scrollTop;
                    window.OvoAvatarFrames?.decorate(portrait, frame, true);
                    list.scrollTop = scrollTop;
                }
                renderMomentsIdentity();
                MomentsPublishing.refreshAvatarFrames();
                return true;
            },
        });
    });

    dialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        closePicker();
    });
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closePicker();
    });
    dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
    dialog.addEventListener('click', event => {
        if (pressedBackdrop && event.target === dialog) closePicker();
        pressedBackdrop = false;
    });
    dialog.addEventListener('close', () => {
        if (trigger.closest('.screen.active')) trigger.focus({ preventScroll: true });
    });
    window.addEventListener('popstate', event => {
        returningThroughHistory = false;
        if (dialog.open && !event.state?.ovoMomentsPersonaPicker) closePicker();
    });
    document.getElementById('moments-manage-personas').addEventListener('click', () => {
        if (saving) return;
        closePicker();
        openMyProfileScreen('moments-screen', getMomentsPersona());
    });
}

// 简单的 HTML 转义函数
function escapeHtml(text) {
    if (!text) return text;
    return text
        .replace(/&/g, "&")
        .replace(/</g, "<")
        .replace(/>/g, ">")
        .replace(/"/g, '"')
        .replace(/'/g, "&#039;");
}

// --- Status Bar Manager ---

// 打开状态栏管理界面
function openStatusBarManager() {
    renderStatusBarManager();
    switchScreen('status-bar-manager-screen');
}

// 渲染状态栏预设列表
function renderStatusBarManager() {
    const listContainer = document.getElementById('status-bar-preset-list');
    listContainer.innerHTML = '';

    const query = document.getElementById('status-bar-preset-search')?.value.trim().toLowerCase() || '';
    const presets = (db.statusBarPresets || []).filter(preset => !query ||
        [preset.name, preset.promptSuffix].some(text => String(text || '').toLowerCase().includes(query)));

    if (presets.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'placeholder-text';
        empty.style.gridColumn = '1 / -1';
        empty.setAttribute('role', 'status');
        empty.textContent = query ? '没有找到匹配的状态栏预设' : '暂无预设，点击右上角“+”添加';
        listContainer.appendChild(empty);
        return;
    }

    presets.forEach(preset => {
        const div = document.createElement('div');
        div.className = 'preset-card';
        div.onclick = (e) => {
            // 如果点击的是按钮，不触发编辑
            if (e.target.closest('.preset-action-btn')) return;
            openStatusBarEditor(preset.id);
        };
        div.innerHTML = `
            <div class="preset-info-col">
                <div class="preset-name">${preset.name}</div>
                <div class="preset-desc">${preset.promptSuffix || '无 Prompt 后缀'}</div>
            </div>
            <div class="preset-actions-col">
                <button class="preset-action-btn" title="导出" onclick="exportStatusBarPreset('${preset.id}')">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
                </button>
                <button class="preset-action-btn delete" title="删除" onclick="deleteStatusBarPreset('${preset.id}', event)">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
            </div>
        `;
        listContainer.appendChild(div);
    });
}

// 打开状态栏编辑器（新增或编辑）
window.openStatusBarEditor = function(presetId = null) {
    const title = document.getElementById('status-bar-editor-title');
    const nameInput = document.getElementById('sb-preset-name');
    const promptInput = document.getElementById('sb-preset-prompt');
    const regexInput = document.getElementById('sb-preset-regex');
    const htmlInput = document.getElementById('sb-preset-html');
    const idInput = document.getElementById('sb-preset-id');
    const testInput = document.getElementById('sb-test-input');

    if (presetId) {
        const preset = db.statusBarPresets.find(p => p.id === presetId);
        if (preset) {
            title.textContent = '编辑预设';
            nameInput.value = preset.name;
            promptInput.value = preset.promptSuffix;
            regexInput.value = preset.regexPattern;
            htmlInput.value = preset.replacePattern;
            idInput.value = preset.id;
        }
    } else {
        title.textContent = '新建预设';
        nameInput.value = '';
        promptInput.value = '';
        regexInput.value = '';
        htmlInput.value = '';
        idInput.value = '';
    }

    // 重置测试输入和预览
    testInput.value = '';
    updateStatusBarPreview(); // 触发一次预览更新

    switchScreen('status-bar-editor-screen');
};

// 初始化状态栏预览逻辑
function initStatusBarPreview() {
    const inputs = ['sb-test-input', 'sb-preset-regex', 'sb-preset-html'];
    inputs.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', updateStatusBarPreview);
        }
    });
}

// 更新预览
function updateStatusBarPreview() {
    const testText = document.getElementById('sb-test-input').value;
    const regexStr = document.getElementById('sb-preset-regex').value;
    const htmlTpl = document.getElementById('sb-preset-html').value;
    const statusTag = document.getElementById('sb-match-status');
    const previewContainer = document.getElementById('sb-preview-container');

    if (!testText || !regexStr) {
        statusTag.textContent = '等待输入';
        statusTag.className = 'status-tag';
        previewContainer.innerHTML = '<span style="color:var(--ovo-night-text, #ccc);">请输入测试文本和正则...</span>';
        return;
    }

    try {
        const regex = new RegExp(regexStr);
        const match = testText.match(regex);

        if (match) {
            statusTag.textContent = '匹配成功';
            statusTag.className = 'status-tag success';
            
            let resultHtml = htmlTpl;
            // 替换 $1, $2 等变量
            // 注意：match[0] 是完整匹配，match[1] 是第一个捕获组
            // 用户习惯用 $1 代表第一个捕获组
            
            // 倒序替换，防止 $1 误伤 $10
            for (let i = match.length - 1; i >= 1; i--) {
                // 对捕获内容进行 HTML 转义，防止破坏布局
                const safeContent = escapeHtml(match[i]);
                resultHtml = resultHtml.replace(new RegExp('\\$' + i, 'g'), safeContent);
            }
            
            previewContainer.innerHTML = resultHtml;
        } else {
            statusTag.textContent = '未匹配';
            statusTag.className = 'status-tag';
            previewContainer.innerHTML = '<span style="color:var(--ovo-night-muted, #999);">正则未匹配到内容</span>';
        }
    } catch (e) {
        statusTag.textContent = '正则错误';
        statusTag.className = 'status-tag error';
        previewContainer.innerHTML = `<span style="color:red;">${e.message}</span>`;
    }
}

// 导出单个预设
window.exportStatusBarPreset = async function(presetId) {
    const preset = db.statusBarPresets.find(p => p.id === presetId);
    if (!preset) return;

    const data = JSON.stringify(preset, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    await OvoFileDownload.save(blob, `status_preset_${preset.name}.json`);
};

// 导入预设
function importStatusBarPreset(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const imported = JSON.parse(event.target.result);
            // 简单校验结构
            if (imported.name && imported.regexPattern !== undefined) {
                // 可能是单个对象，也可能是数组（如果是批量导出的话，虽然目前只做了单个导出，但兼容一下数组更好）
                const presetsToAdd = Array.isArray(imported) ? imported : [imported];
                
                if (!db.statusBarPresets) db.statusBarPresets = [];

                let addedCount = 0;
                presetsToAdd.forEach(p => {
                    // 生成新ID避免冲突
                    p.id = Date.now().toString() + Math.random().toString(36).substr(2, 5);
                    db.statusBarPresets.push(p);
                    addedCount++;
                });

                await saveData();
                renderStatusBarManager();
                showToast(`成功导入 ${addedCount} 个预设`);
            } else {
                showToast('无效的预设文件');
            }
        } catch (error) {
            console.error(error);
            showToast('解析失败');
        }
    };
    reader.readAsText(file);
    e.target.value = ''; // 重置 input
}

// 保存预设
async function saveStatusBarPreset() {
    const id = document.getElementById('sb-preset-id').value;
    const name = document.getElementById('sb-preset-name').value.trim();
    const promptSuffix = document.getElementById('sb-preset-prompt').value;
    const regexPattern = document.getElementById('sb-preset-regex').value;
    const replacePattern = document.getElementById('sb-preset-html').value;

    if (!name) {
        showToast('请输入预设名称');
        return;
    }

    // 校验正则有效性
    try {
        new RegExp(regexPattern);
    } catch (e) {
        showToast('正则表达式无效，请检查');
        return;
    }

    if (!db.statusBarPresets) db.statusBarPresets = [];

    if (id) {
        // 编辑现有
        const index = db.statusBarPresets.findIndex(p => p.id === id);
        if (index !== -1) {
            db.statusBarPresets[index] = { id, name, promptSuffix, regexPattern, replacePattern };
        }
    } else {
        // 新增
        const newPreset = {
            id: Date.now().toString(),
            name,
            promptSuffix,
            regexPattern,
            replacePattern
        };
        db.statusBarPresets.push(newPreset);
    }

    await saveData();
    showToast('预设已保存');
    openStatusBarManager(); // 返回列表页
}

// 删除预设
window.deleteStatusBarPreset = async function(presetId, event) {
    event.stopPropagation(); // 阻止冒泡触发编辑
    if (confirm('确定要删除这个预设吗？')) {
        db.statusBarPresets = db.statusBarPresets.filter(p => p.id !== presetId);
        await saveData();
        renderStatusBarManager();
        showToast('预设已删除');
    }
};

// 填充设置页面的下拉框 (供 settings.js 调用)
function populateStatusBarPresetSelect() {
    const select = document.getElementById('setting-status-preset-select');
    if (!select) return;

    select.innerHTML = '<option value="">-- 选择预设自动填充 --</option>';
    const presets = db.statusBarPresets || [];
    
    presets.forEach(preset => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.name;
        select.appendChild(option);
    });

    // 绑定选择事件
    select.onchange = function() {
        const presetId = this.value;
        if (!presetId) return;

        const preset = db.statusBarPresets.find(p => p.id === presetId);
        if (preset) {
            document.getElementById('setting-status-prompt-suffix').value = preset.promptSuffix;
            document.getElementById('setting-status-regex').value = preset.regexPattern;
            document.getElementById('setting-status-replace').value = preset.replacePattern;
            showToast('已填充预设内容');
        }
    };

    // 绑定快速保存按钮事件
    const quickSaveBtn = document.getElementById('quick-save-status-preset-btn');
    if (quickSaveBtn) {
        quickSaveBtn.onclick = saveStatusBarPresetFromSettings;
    }
}

// 从设置界面快速保存预设
async function saveStatusBarPresetFromSettings() {
    const promptSuffix = document.getElementById('setting-status-prompt-suffix').value;
    const regexPattern = document.getElementById('setting-status-regex').value;
    const replacePattern = document.getElementById('setting-status-replace').value;

    if (!regexPattern && !replacePattern) {
        showToast('请先填写状态栏配置');
        return;
    }

    const name = prompt('请输入预设名称（同名将覆盖）：');
    if (!name) return;

    if (!db.statusBarPresets) db.statusBarPresets = [];

    const existingIndex = db.statusBarPresets.findIndex(p => p.name === name);
    
    const newPreset = {
        id: existingIndex !== -1 ? db.statusBarPresets[existingIndex].id : Date.now().toString(),
        name,
        promptSuffix,
        regexPattern,
        replacePattern
    };

    if (existingIndex !== -1) {
        db.statusBarPresets[existingIndex] = newPreset;
    } else {
        db.statusBarPresets.push(newPreset);
    }

    await saveData();
    showToast('预设已保存');
    populateStatusBarPresetSelect(); // 刷新下拉列表
    
    // 选中刚才保存的预设
    const select = document.getElementById('setting-status-preset-select');
    if (select) select.value = newPreset.id;
}

// 导出全局函数供 HTML 调用
window.openStatusBarEditor = openStatusBarEditor;
window.deleteStatusBarPreset = deleteStatusBarPreset;
