// 预设和当前使用的样式分开写入。后者失败时可以直接重试应用。
async function saveBeautyFields(target, changes, persist) {
    const previous = new Map(Object.keys(changes).filter(key => Object.hasOwn(target, key)).map(key => [key, target[key]]));
    let saved = false;
    Object.assign(target, changes);
    try {
        saved = await persist();
        if (!saved) throw new Error('保存失败，请重试。');
    } finally {
        if (!saved) for (const key of Object.keys(changes)) {
            if (previous.has(key)) target[key] = previous.get(key);
            else delete target[key];
        }
    }
}

function nextBeautyPresetName(presets) {
    let number = 1;
    for (const preset of presets) {
        const match = /^美化存档([0-9]{1,15})$/.exec(String(preset?.name || '').trim());
        if (match) number = Math.max(number, Number(match[1]) + 1);
    }
    return '美化存档' + number;
}

function openBeautyPresetDialog({ trigger, key, preset, destination, isCurrent, refresh, preview, apply, notify = showToast, modeKind, chooseOnly = false }) {
    const dialog = document.getElementById('ovo-beauty-name');
    if (dialog.open || !isCurrent()) return;
    const form = dialog.querySelector('form');
    const title = dialog.querySelector('h2');
    const input = form.elements.namedItem('name');
    const hint = form.querySelector('.obr-import-hint');
    const status = form.querySelector('.obr-name-status');
    const close = form.querySelector('.obr-import-close');
    const cancel = form.querySelector('[data-obr-action="cancel-name"]');
    const save = form.querySelector('[value="save"]');
    const use = form.querySelector('[value="apply"]');
    const skip = form.querySelector('[value="preview"]');
    const importing = Boolean(preview) || chooseOnly;
    const modes = form.querySelector('.obr-import-mode');
    const work = modeKind === 'work';
    const paste = modeKind === 'paste';
    modes.hidden = !modeKind;
    modes.querySelector('[value="replace"]').checked = true;
    const notes = modes.querySelectorAll('small');
    notes[0].textContent = work
        ? '换成整套作品。作品不带代码时，停用原来的代码，保留原文。'
        : '启用新代码，清除美化室调整和本机位置。保留普通聊天背景。';
    notes[1].textContent = work
        ? '保留未改动的部件。相同项目用新作品的设置。'
        : '启用新代码，原来的美化室调色、壁纸和位置仍优先生效。';
    const presets = () => Array.isArray(db[key]) ? db[key] : [];
    let savedName = '';
    const autoArchive = importing && !chooseOnly;
    let busy = false;
    let hasBackEntry = false;
    let backdropPressed = false;

    dialog.toggleAttribute('data-import', importing);
    title.textContent = chooseOnly ? (work ? '预览美化作品' : paste ? '导入代码制作' : '应用聊天样式') : importing ? '美化导入成功' : '另存方案';
    title.autofocus = importing;
    input.autofocus = !importing;
    form.querySelector('label span').textContent = importing ? '存档名称' : '方案名称';
    input.value = importing ? nextBeautyPresetName(presets()) : '';
    input.readOnly = false;
    input.parentElement.hidden = chooseOnly;
    status.textContent = '';
    hint.hidden = use.hidden = close.hidden = !importing;
    if (chooseOnly) {
        hint.textContent = paste ? '选择后粘贴新代码。点「应用到当前聊天」才会保存。' : '「' + preset.name + '」';
    } else if (importing) {
        hint.textContent = '名称可以直接修改。保存后可在「' + destination + '」中找到。';
        if (modeKind) hint.textContent += work ? '仅保存不会改动当前聊天。' : '应用方式只在点「保存并应用」时生效。';
    }
    cancel.hidden = importing && !chooseOnly;
    skip.hidden = !importing || chooseOnly;
    skip.textContent = '仅导入，不存档';
    save.hidden = chooseOnly;
    save.textContent = importing ? '仅保存' : '保存';
    save.classList.toggle('btn-neutral', importing);
    save.classList.toggle('btn-primary', !importing);
    use.textContent = chooseOnly ? (work ? '预览' : paste ? '继续' : '应用') : '保存并应用';
    close.setAttribute('aria-label', '取消导入');

    const events = new AbortController();
    const options = { signal: events.signal };
    const dismiss = () => { if (!busy) dialog.close(); };
    cancel.addEventListener('click', dismiss, options);
    close.addEventListener('click', dismiss, options);
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); }, options);
    dialog.addEventListener('pointerdown', event => { backdropPressed = event.target === dialog; }, options);
    dialog.addEventListener('click', event => {
        if (backdropPressed && event.target === dialog) dismiss();
        backdropPressed = false;
    }, options);
    input.addEventListener('input', () => { status.textContent = ''; }, options);
    async function archive(name) {
        const previous = presets();
        if (!name || previous.some(item => item.name !== savedName && String(item?.name || '').trim() === name)) {
            throw new Error(name ? '已经有同名方案，请换一个名字。' : '请填写名称。');
        }
        const next = savedName
            ? previous.map(item => item.name === savedName ? { ...item, name } : item)
            : [...previous, { ...preset, name }];
        if (savedName && !previous.some(item => item.name === savedName)) throw new Error('存档已变动，请重新导入。');
        await saveBeautyFields(db, { [key]: next }, () => saveGlobalSettings([key]));
        savedName = name;
        if (isCurrent()) refresh(name);
    }
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        if (!isCurrent()) { status.textContent = '页面已切换，请重新导入。'; return; }
        const action = chooseOnly ? 'choose' : importing ? (event.submitter?.value || 'apply') : 'save';
        const mode = modeKind ? form.elements.namedItem('mode').value : undefined;
        const name = input.value.trim();
        if (!chooseOnly && action !== 'preview' && savedName !== name &&
            (!name || presets().some(item => String(item?.name || '').trim() === name))) {
            status.textContent = name ? '已经有同名方案，请换一个名字。' : '请填写名称。';
            status.scrollIntoView({ block: 'nearest' });
            return;
        }
        busy = true;
        modes.disabled = true;
        dialog.setAttribute('aria-busy', 'true');
        input.readOnly = true;
        for (const button of form.querySelectorAll('button')) button.disabled = true;
        status.textContent = '';
        try {
            if (chooseOnly) {
                await apply(preset.name, mode);
            } else if (action === 'preview') {
                preview(mode);
            } else {
                if (name !== savedName) await archive(name);
                if (action === 'apply') {
                    if (!isCurrent()) throw new Error('页面已切换。');
                    await apply(name, mode);
                }
            }
            dialog.close();
            if (savedName) notify('已保存「' + savedName + '」' + (action === 'apply' ? '并应用。' : '。'));
        } catch (error) {
            console.error('美化操作失败', error);
            if (savedName && savedName !== name) {
                status.textContent = '改名未成功，原存档仍保留。';
            } else if (savedName) {
                status.textContent = '存档已保存，应用失败。可以重试，也可以关闭窗口。';
                use.textContent = '重试应用';
                save.textContent = '关闭';
                close.setAttribute('aria-label', '关闭');
                skip.hidden = true;
            } else {
                status.textContent = action === 'preview' ? '导入失败，请重试。' : '未能保存，请重试。';
            }
            status.scrollIntoView({ block: 'nearest' });
        } finally {
            busy = false;
            modes.disabled = false;
            dialog.removeAttribute('aria-busy');
            input.readOnly = Boolean(savedName && !autoArchive);
            for (const button of form.querySelectorAll('button')) button.disabled = false;
        }
    }, options);

    // 美化室已有自己的返回处理。独立的设置页面只在弹窗打开时接管一次返回。
    const pushEntry = () => {
        try { history.pushState({ ...history.state, ovoBeautyImport: true }, ''); return true; }
        catch { return false; }
    };
    if (autoArchive) {
        busy = true;
        title.textContent = '正在自动存档…';
        input.readOnly = true;
        save.disabled = use.disabled = skip.disabled = true;
        close.disabled = true;
        archive(input.value).then(() => {
            title.textContent = '已自动保存';
            skip.textContent = work ? '预览作品' : '填入编辑区';
            hint.textContent = '已存入「' + destination + '」。关闭会保留存档，修改名称后请点完成。';
            save.textContent = '完成';
            use.textContent = '应用';
            close.setAttribute('aria-label','关闭');
        }).catch(() => {
            title.textContent = '自动存档失败';
            status.textContent = '请检查存储空间，或点「仅保存」重试。';
        }).finally(() => {
            busy = false;
            input.readOnly = save.disabled = use.disabled = skip.disabled = close.disabled = false;
        });
    }
    dialog.showModal();
    dialog.scrollTop = 0;
    hasBackEntry = !document.getElementById('ovo-beauty-room').open && pushEntry();
    if (hasBackEntry) {
        window.addEventListener('popstate', event => {
            event.stopImmediatePropagation();
            if (busy) { hasBackEntry = pushEntry(); return; }
            hasBackEntry = false;
            if (dialog.open) dismiss();
            else events.abort();
        }, { capture: true, signal: events.signal });
    }
    dialog.addEventListener('close', () => {
        if (hasBackEntry && history.state?.ovoBeautyImport) history.back();
        else events.abort();
        trigger?.focus({ preventScroll: true });
    }, { once: true });
}

async function importBeautyDocument(input, scope) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const global = scope === 'global';
    const chatId = global ? null : currentChatId;
    const isCurrent = () => input.isConnected && input.closest('.screen')?.classList.contains('active')
        && (global || (currentChatId === chatId && currentChatType === scope));
    try {
        if (!/\.(txt|docx|css)$/i.test(file.name)) {
            return showToast('请选择文本、样式代码或 Word 文档');
        }
        const css = (/\.docx$/i.test(file.name) ? await parseDocxFile(file) : await file.text()).trim();
        if (!isCurrent()) return;
        if (!css) return showToast('文档内容为空，未导入。');
        const group = scope === 'group';
        const prefix = global ? 'global-css' : group ? 'group-bubble-css' : 'bubble-css';
        const textarea = document.getElementById(global ? 'global-beautification-css'
            : group ? 'setting-group-custom-bubble-css' : 'setting-custom-bubble-css');
        openBeautyPresetDialog({
            trigger: document.getElementById(prefix + '-import-doc-btn'),
            key: global ? 'globalCssPresets' : 'bubbleCssPresets',
            destination: global ? '全局 CSS 预设' : '聊天样式预设',
            preset: { css },
            modeKind: global ? undefined : 'code',
            isCurrent,
            refresh(name) {
                if (global) populateGlobalCssPresetSelect();
                else {
                    populateBubblePresetSelect('bubble-preset-select');
                    populateBubblePresetSelect('group-bubble-preset-select');
                }
                const select = document.getElementById(global ? 'global-css-preset-select'
                    : group ? 'group-bubble-preset-select' : 'bubble-preset-select');
                select.value = name;
            },
            preview() {
                textarea.value = css;
                // 只更新文本框自带的预览，避免触发聊天设置整页自动保存。
                textarea.dispatchEvent(new Event('input'));
                showToast('已导入文档内容');
            },
            async apply(name, mode) {
                if (global) {
                    await saveBeautyFields(db, { globalCss: css }, () => saveGlobalSettings(['globalCss']));
                    textarea.value = css;
                    applyGlobalCss(css);
                } else {
                    await applyBubblePreset(scope, chatId, name, css, mode);
                }
            }
        });
    } catch (error) {
        showToast('导入失败：' + (error.message || '无法读取文档'));
    }
}

function setupPresetFeatures() {
    for (const [prefix, scope] of [['bubble-css', 'private'], ['group-bubble-css', 'group']]) {
        const input = document.getElementById(prefix + '-import-file');
        if (input) input.accept = '.txt,.docx,.css';
        document.getElementById(prefix + '-import-doc-btn')?.addEventListener('click', () => input.click());
        input?.addEventListener('change', () => importBeautyDocument(input, scope));
    }
    setupChatAppearancePresets();
    const saveBtn = document.getElementById('api-save-preset');
    const manageBtn = document.getElementById('api-manage-presets');
    const applyBtn = document.getElementById('api-apply-preset');
    const select = document.getElementById('api-preset-select');
    const modalClose = document.getElementById('api-close-modal');
    const importBtn = document.getElementById('api-import-presets');
    const exportBtn = document.getElementById('api-export-presets');

    if (saveBtn) saveBtn.addEventListener('click', saveCurrentApiAsPreset);
    if (manageBtn) manageBtn.addEventListener('click', openApiManageModal);
    if (applyBtn) applyBtn.addEventListener('click', function(){ const v=select.value; if(!v) return showToast('请选择预设'); applyApiPreset(v); });
    if (modalClose) modalClose.addEventListener('click', () => closeApiPresetDialog(document.getElementById('api-presets-modal')));
    if (importBtn) importBtn.addEventListener('click', importApiPresets);
    if (exportBtn) exportBtn.addEventListener('click', exportApiPresets);
    
    // === TTS 预设管理 ===
    const ttsSaveBtn = document.getElementById('tts-save-preset');
    const ttsManageBtn = document.getElementById('tts-manage-presets');
    const ttsApplyBtn = document.getElementById('tts-apply-preset');
    const ttsSelect = document.getElementById('tts-preset-select');
    const ttsModalClose = document.getElementById('tts-close-modal');
    const ttsImportBtn = document.getElementById('tts-import-presets');
    const ttsExportBtn = document.getElementById('tts-export-presets');

    if (ttsSaveBtn) ttsSaveBtn.addEventListener('click', saveCurrentTTSAsPreset);
    if (ttsManageBtn) ttsManageBtn.addEventListener('click', openTTSManageModal);
    if (ttsApplyBtn) ttsApplyBtn.addEventListener('click', function(){ const v=ttsSelect.value; if(!v) return showToast('请选择预设'); applyTTSPreset(v); });
    if (ttsModalClose) ttsModalClose.addEventListener('click', () => closeApiPresetDialog(document.getElementById('tts-presets-modal')));
    if (ttsImportBtn) ttsImportBtn.addEventListener('click', importTTSPresets);
    if (ttsExportBtn) ttsExportBtn.addEventListener('click', exportTTSPresets);
    
    const bubbleApplyBtn = document.getElementById('apply-preset-btn');
    const bubbleSaveBtn = document.getElementById('save-preset-btn');
    const bubbleManageBtn = document.getElementById('manage-presets-btn');
    const bubbleModalClose = document.getElementById('close-presets-modal');

    const groupBubbleApplyBtn = document.getElementById('group-apply-preset-btn');
    const groupBubbleSaveBtn = document.getElementById('group-save-preset-btn');
    const groupBubbleManageBtn = document.getElementById('group-manage-presets-btn');

    if (bubbleApplyBtn) bubbleApplyBtn.addEventListener('click', () => {
        const select = document.getElementById('bubble-preset-select');
        const selVal = select ? select.value : '';
        if (!selVal) return showToast('请选择要应用的预设');
        applyPresetToCurrentChat(selVal);
    });
    if (bubbleSaveBtn) bubbleSaveBtn.addEventListener('click', saveCurrentTextareaAsPreset);
    if (bubbleManageBtn) bubbleManageBtn.addEventListener('click', openManagePresetsModal);
    if (bubbleModalClose) bubbleModalClose.addEventListener('click', () => {
        const modal = document.getElementById('bubble-presets-modal');
        if (modal) modal.style.display = 'none';
    });

    const allowCharSwitchCssCb = document.getElementById('setting-allow-char-switch-bubble-css');
    const bubbleBindingsWrap = document.getElementById('bubble-css-theme-bindings-wrap');
    if (allowCharSwitchCssCb && bubbleBindingsWrap) {
        allowCharSwitchCssCb.addEventListener('change', () => {
            bubbleBindingsWrap.style.display = allowCharSwitchCssCb.checked ? 'block' : 'none';
        });
    }
    const bubbleAddThemeBtn = document.getElementById('bubble-css-add-theme-binding-btn');
    const bubbleAddThemeModal = document.getElementById('bubble-add-theme-modal');
    const bubbleAddThemePresetSelect = document.getElementById('bubble-add-theme-preset-select');
    const bubbleAddThemeDescInput = document.getElementById('bubble-add-theme-desc-input');
    const bubbleAddThemeCancelBtn = document.getElementById('bubble-add-theme-cancel-btn');
    const bubbleAddThemeConfirmBtn = document.getElementById('bubble-add-theme-confirm-btn');
    if (bubbleAddThemeBtn) bubbleAddThemeBtn.addEventListener('click', () => {
        const char = db.characters.find(c => c.id === currentChatId);
        if (!char) return showToast('请先选择角色');
        const presets = _getBubblePresets();
        const boundNames = (char.bubbleCssThemeBindings || []).map(b => b.presetName);
        const available = presets.filter(p => !boundNames.includes(p.name));
        if (!bubbleAddThemePresetSelect) return;
        bubbleAddThemePresetSelect.innerHTML = '<option value="">— 选择预设 —</option>';
        available.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.name;
            opt.textContent = p.name;
            bubbleAddThemePresetSelect.appendChild(opt);
        });
        if (bubbleAddThemeDescInput) bubbleAddThemeDescInput.value = '';
        if (bubbleAddThemeModal) bubbleAddThemeModal.style.display = 'flex';
    });
    if (bubbleAddThemeCancelBtn) bubbleAddThemeCancelBtn.addEventListener('click', () => {
        if (bubbleAddThemeModal) bubbleAddThemeModal.style.display = 'none';
    });
    if (bubbleAddThemeConfirmBtn) bubbleAddThemeConfirmBtn.addEventListener('click', () => {
        const presetName = bubbleAddThemePresetSelect && bubbleAddThemePresetSelect.value;
        if (!presetName) return showToast('请选择预设');
        const char = db.characters.find(c => c.id === currentChatId);
        if (!char) return;
        if (!Array.isArray(char.bubbleCssThemeBindings)) char.bubbleCssThemeBindings = [];
        char.bubbleCssThemeBindings.push({
            presetName,
            description: (bubbleAddThemeDescInput && bubbleAddThemeDescInput.value) ? bubbleAddThemeDescInput.value.trim() : ''
        });
        populateBubbleThemeBindingsList(char.bubbleCssThemeBindings);
        if (bubbleAddThemeModal) bubbleAddThemeModal.style.display = 'none';
    });

    if (groupBubbleApplyBtn) groupBubbleApplyBtn.addEventListener('click', () => {
        const select = document.getElementById('group-bubble-preset-select');
        const selVal = select ? select.value : '';
        if (!selVal) return showToast('请选择要应用的预设');
        applyPresetToCurrentChat(selVal);
    });
    if (groupBubbleSaveBtn) groupBubbleSaveBtn.addEventListener('click', saveCurrentTextareaAsPreset);
    if (groupBubbleManageBtn) groupBubbleManageBtn.addEventListener('click', openManagePresetsModal);

    const personaSaveBtn = document.getElementById('mypersona-save-btn');
    const personaManageBtn = document.getElementById('mypersona-manage-btn');
    const personaApplyBtn = document.getElementById('mypersona-apply-btn');
    const personaSelect = document.getElementById('mypersona-preset-select');
    const personaModalClose = document.getElementById('mypersona-close-modal');

    if (personaSaveBtn) personaSaveBtn.addEventListener('click', saveCurrentMyPersonaAsPreset);
    if (personaManageBtn) personaManageBtn.addEventListener('click', openManageMyPersonaModal);
    if (personaApplyBtn) personaApplyBtn.addEventListener('click', function(){ const v = personaSelect ? personaSelect.value : ''; if(!v) return showToast('请选择要应用的预设'); applyMyPersonaPresetToCurrentChat(v); });
    if (personaModalClose) personaModalClose.addEventListener('click', function(){ const m = document.getElementById('mypersona-presets-modal'); if(m) m.style.display='none'; });

    const globalCssModalClose = document.getElementById('global-css-close-modal');
    if (globalCssModalClose) globalCssModalClose.addEventListener('click', () => {
        const m = document.getElementById('global-css-presets-modal');
        if(m) m.style.display = 'none';
    });

    const fontModalClose = document.getElementById('font-close-modal');
    if (fontModalClose) fontModalClose.addEventListener('click', () => {
        const m = document.getElementById('font-presets-modal');
        if (m) m.style.display = 'none';
    });

    const soundModalClose = document.getElementById('sound-close-modal');
    if (soundModalClose) soundModalClose.addEventListener('click', () => {
        const m = document.getElementById('sound-presets-modal');
        if(m) m.style.display = 'none';
    });

    const iconPresetModalClose = document.getElementById('icon-presets-close-modal');
    if (iconPresetModalClose) iconPresetModalClose.addEventListener('click', () => {
        const m = document.getElementById('icon-presets-modal');
        if (m) m.style.display = 'none';
    });

    const voicePresetModalClose = document.getElementById('voice-presets-close-modal');
    if (voicePresetModalClose) voicePresetModalClose.addEventListener('click', () => {
        const m = document.getElementById('voice-presets-modal');
        if(m) m.style.display = 'none';
    });

    const namePresetModalClose = document.getElementById('name-presets-close-modal');
    if (namePresetModalClose) namePresetModalClose.addEventListener('click', () => {
        const m = document.getElementById('name-presets-modal');
        if (m) m.style.display = 'none';
    });

    const widgetPresetModalClose = document.getElementById('widget-presets-close-modal');
    if (widgetPresetModalClose) widgetPresetModalClose.addEventListener('click', () => {
        const m = document.getElementById('widget-presets-modal');
        if (m) m.style.display = 'none';
    });

    const widgetWallpaperModalClose = document.getElementById('widget-wallpaper-presets-close-modal');
    if (widgetWallpaperModalClose) widgetWallpaperModalClose.addEventListener('click', () => {
        const m = document.getElementById('widget-wallpaper-presets-modal');
        if (m) m.style.display = 'none';
    });
}

function populateGlobalCssPresetSelect() {
    const select = document.getElementById('global-css-preset-select');
    if (!select) return;
    select.innerHTML = '<option value="">— 选择预设 —</option>';
    (db.globalCssPresets || []).forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.name;
        opt.textContent = p.name;
        select.appendChild(opt);
    });
}

function openGlobalCssManageModal() {
    const modal = document.getElementById('global-css-presets-modal');
    const list = document.getElementById('global-css-presets-list');
    if (!modal || !list) return;
    list.innerHTML = '';
    const presets = db.globalCssPresets || [];
    if (!presets.length) list.innerHTML = '<p style="color:var(--ovo-night-muted, #888);margin:6px 0;">暂无预设</p>';
    
    presets.forEach((p, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.padding = '8px 0';
        row.style.borderBottom = '1px solid #f0f0f0';
        
        const nameDiv = document.createElement('div');
        nameDiv.style.flex = '1';
        nameDiv.style.whiteSpace = 'nowrap';
        nameDiv.style.overflow = 'hidden';
        nameDiv.style.textOverflow = 'ellipsis';
        nameDiv.textContent = p.name;
        row.appendChild(nameDiv);

        const btnWrap = document.createElement('div');
        btnWrap.style.display = 'flex';
        btnWrap.style.gap = '6px';

        const renameBtn = document.createElement('button');
        renameBtn.className = 'btn';
        renameBtn.style.padding = '6px 8px';
        renameBtn.textContent = '重命名';
        renameBtn.onclick = function() {
            const newName = prompt('输入新名称：', p.name);
            if (!newName || newName === p.name) return;
            db.globalCssPresets[idx].name = newName;
            saveData();
            openGlobalCssManageModal();
            populateGlobalCssPresetSelect();
        };

        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-danger';
        delBtn.style.padding = '6px 8px';
        delBtn.textContent = '删除';
        delBtn.onclick = function() {
            if (!confirm('确定删除预设 "' + p.name + '" ?')) return;
            db.globalCssPresets.splice(idx, 1);
            saveData();
            openGlobalCssManageModal();
            populateGlobalCssPresetSelect();
        };

        btnWrap.appendChild(renameBtn);
        btnWrap.appendChild(delBtn);
        row.appendChild(btnWrap);
        list.appendChild(row);
    });
    modal.style.display = 'flex';
}

function _getSoundPresets() {
    return db.soundPresets || [];
}
function _saveSoundPresets(arr) {
    db.soundPresets = arr || [];
    saveData();
}

function populateSoundPresetSelect() {
    const sel = document.getElementById('sound-preset-select');
    if (!sel) return;
    const presets = _getSoundPresets();
    sel.innerHTML = '<option value="">— 选择预设 —</option>';
    presets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.name;
        opt.textContent = p.name;
        sel.appendChild(opt);
    });
}

function saveCurrentSoundAsPreset() {
    const sendUrl = document.getElementById('global-send-sound-url').value.trim();
    const receiveUrl = document.getElementById('global-receive-sound-url').value.trim();
    const messageSentUrl = (document.getElementById('global-message-sent-sound-url')?.value || '').trim();
    const incomingCallUrl = (document.getElementById('global-incoming-call-sound-url')?.value || '').trim();
    
    if (!sendUrl && !receiveUrl && !messageSentUrl && !incomingCallUrl) return showToast('提示音配置为空，无法保存');
    
    let name = prompt('请输入预设名称（将覆盖同名预设）：');
    if (!name) return;
    
    const presets = _getSoundPresets();
    const idx = presets.findIndex(p => p.name === name);
    const preset = { name, sendSound: sendUrl, receiveSound: receiveUrl, messageSentSound: messageSentUrl, incomingCallSound: incomingCallUrl };
    
    if (idx >= 0) presets[idx] = preset; 
    else presets.push(preset);
    
    _saveSoundPresets(presets);
    populateSoundPresetSelect();
    showToast('提示音预设已保存');
}

function applySoundPreset(name) {
    const presets = _getSoundPresets();
    const p = presets.find(x => x.name === name);
    if (!p) return showToast('未找到该预设');
    
    const sendInput = document.getElementById('global-send-sound-url');
    const receiveInput = document.getElementById('global-receive-sound-url');
    const incomingCallInput = document.getElementById('global-incoming-call-sound-url');
    
    if (sendInput) sendInput.value = p.sendSound || '';
    if (receiveInput) receiveInput.value = p.receiveSound || '';
    if (incomingCallInput) incomingCallInput.value = p.incomingCallSound || '';
    
    db.globalSendSound = p.sendSound || '';
    db.globalReceiveSound = p.receiveSound || '';
    db.globalIncomingCallSound = p.incomingCallSound || '';
    saveData();
    
    showToast('已应用提示音预设');
}

function openSoundManageModal() {
    const modal = document.getElementById('sound-presets-modal');
    const list = document.getElementById('sound-presets-list');
    if (!modal || !list) return;
    
    list.innerHTML = '';
    const presets = _getSoundPresets();
    if (!presets.length) list.innerHTML = '<p style="color:var(--ovo-night-muted, #888);margin:6px 0;">暂无预设</p>';
    
    presets.forEach((p, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.padding = '8px 0';
        row.style.borderBottom = '1px solid #f0f0f0';

        const nameDiv = document.createElement('div');
        nameDiv.style.flex = '1';
        nameDiv.style.whiteSpace = 'nowrap';
        nameDiv.style.overflow = 'hidden';
        nameDiv.style.textOverflow = 'ellipsis';
        nameDiv.textContent = p.name;
        row.appendChild(nameDiv);

        const btnWrap = document.createElement('div');
        btnWrap.style.display = 'flex';
        btnWrap.style.gap = '6px';

        const applyBtn = document.createElement('button');
        applyBtn.className = 'btn btn-primary';
        applyBtn.style.padding = '6px 8px;border-radius:8px';
        applyBtn.textContent = '应用';
        applyBtn.onclick = function(){ applySoundPreset(p.name); modal.style.display = 'none'; };

        const renameBtn = document.createElement('button');
        renameBtn.className = 'btn';
        renameBtn.style.padding = '6px 8px;border-radius:8px';
        renameBtn.textContent = '重命名';
        renameBtn.onclick = function(){
            const newName = prompt('输入新名称：', p.name);
            if (!newName) return;
            const all = _getSoundPresets();
            all[idx].name = newName;
            _saveSoundPresets(all);
            openSoundManageModal();
            populateSoundPresetSelect();
        };

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn';
        deleteBtn.style.padding = '6px 8px;border-radius:8px;color:#e53935';
        deleteBtn.textContent = '删除';
        deleteBtn.onclick = function(){
            if (!confirm('确认删除该预设？')) return;
            const all = _getSoundPresets();
            all.splice(idx,1);
            _saveSoundPresets(all);
            openSoundManageModal();
            populateSoundPresetSelect();
        };

        btnWrap.appendChild(applyBtn);
        btnWrap.appendChild(renameBtn);
        btnWrap.appendChild(deleteBtn);
        row.appendChild(btnWrap);

        list.appendChild(row);
    });

    modal.style.display = 'flex';
}

// ========== 音色预设库 ==========
function _getVoicePresets() {
    return db.voicePresets || [];
}
function _saveVoicePresets(arr) {
    db.voicePresets = arr || [];
    saveData();
}

function populateVoicePresetSelect() {
    const sel = document.getElementById('voice-preset-select');
    if (!sel) return;
    const presets = _getVoicePresets();
    sel.innerHTML = '<option value="">— 选择 —</option>';
    presets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.name;
        opt.textContent = p.name;
        sel.appendChild(opt);
    });
}

function saveCurrentVoiceAsPreset() {
    if (typeof currentChatId === 'undefined' || !currentChatId) return showToast('请先打开一个角色');
    const chat = db.characters && db.characters.find(c => c.id === currentChatId);
    if (!chat || !chat.ttsConfig) return showToast('当前角色无语音配置');

    const tc = chat.ttsConfig;
    const preset = {
        voiceId: tc.voiceId || '',
        customVoiceId: tc.customVoiceId || '',
        language: tc.language || 'auto',
        speed: tc.speed != null ? tc.speed : 1,
        userVoiceId: tc.userVoiceId || '',
        userCustomVoiceId: tc.userCustomVoiceId || '',
        userLanguage: tc.userLanguage || 'auto',
        userSpeed: tc.userSpeed != null ? tc.userSpeed : 1
    };
    for (const key of ['elevenVoiceId', 'elevenCustomVoiceId', 'elevenVoiceName', 'elevenSpeed',
        'userElevenVoiceId', 'userElevenCustomVoiceId', 'userElevenVoiceName', 'userElevenSpeed',
        'fishVoiceId', 'fishSpeed', 'userFishVoiceId', 'userFishSpeed']) {
        if (tc[key] != null) preset[key] = tc[key];
    }

    const name = prompt('请输入音色预设名称（将覆盖同名预设）：');
    if (!name) return;

    const presets = _getVoicePresets();
    const idx = presets.findIndex(p => p.name === name);
    const entry = { name, ...preset };
    if (idx >= 0) presets[idx] = entry;
    else presets.push(entry);

    _saveVoicePresets(presets);
    populateVoicePresetSelect();
    showToast('音色预设已保存');
}

function applyVoicePreset(name) {
    if (typeof currentChatId === 'undefined' || !currentChatId) return showToast('请先打开一个角色');
    const chat = db.characters && db.characters.find(c => c.id === currentChatId);
    if (!chat) return showToast('未找到角色');

    const presets = _getVoicePresets();
    const p = presets.find(x => x.name === name);
    if (!p) return showToast('未找到该预设');

    if (!chat.ttsConfig) chat.ttsConfig = {};
    chat.ttsConfig.voiceId = p.voiceId || '';
    chat.ttsConfig.customVoiceId = p.customVoiceId || '';
    chat.ttsConfig.language = p.language || 'auto';
    chat.ttsConfig.speed = p.speed != null ? p.speed : 1;
    chat.ttsConfig.userVoiceId = p.userVoiceId || '';
    chat.ttsConfig.userCustomVoiceId = p.userCustomVoiceId || '';
    chat.ttsConfig.userLanguage = p.userLanguage || 'auto';
    chat.ttsConfig.userSpeed = p.userSpeed != null ? p.userSpeed : 1;
    for (const key of ['elevenVoiceId', 'elevenCustomVoiceId', 'elevenVoiceName', 'elevenSpeed',
        'userElevenVoiceId', 'userElevenCustomVoiceId', 'userElevenVoiceName', 'userElevenSpeed',
        'fishVoiceId', 'fishSpeed', 'userFishVoiceId', 'userFishSpeed']) {
        if (p[key] != null) chat.ttsConfig[key] = p[key];
    }

    saveData();

    // 刷新表单 UI
    if (typeof TTSSettings !== 'undefined') TTSSettings.loadChatTTSConfig(currentChatId);

    showToast('已应用音色预设：' + name);
}

function openVoicePresetManageModal() {
    const modal = document.getElementById('voice-presets-modal');
    const list = document.getElementById('voice-presets-list');
    if (!modal || !list) return;

    list.innerHTML = '';
    const presets = _getVoicePresets();
    if (!presets.length) list.innerHTML = '<p style="color:var(--ovo-night-muted, #888);margin:6px 0;">暂无预设</p>';

    presets.forEach((p, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.padding = '8px 0';
        row.style.borderBottom = '1px solid #f0f0f0';

        const nameDiv = document.createElement('div');
        nameDiv.style.flex = '1';
        nameDiv.style.whiteSpace = 'nowrap';
        nameDiv.style.overflow = 'hidden';
        nameDiv.style.textOverflow = 'ellipsis';
        // 显示预设名 + 简要信息
        const voiceLabel = p.customVoiceId || p.voiceId || '未设置';
        nameDiv.innerHTML = '<div>' + p.name + '</div><div style="font-size:11px;color:var(--ovo-night-muted, #999);">' + voiceLabel + '</div>';
        row.appendChild(nameDiv);

        const btnWrap = document.createElement('div');
        btnWrap.style.display = 'flex';
        btnWrap.style.gap = '6px';

        const applyBtn = document.createElement('button');
        applyBtn.className = 'btn btn-primary';
        applyBtn.style.padding = '6px 8px;border-radius:8px';
        applyBtn.textContent = '应用';
        applyBtn.onclick = function () { applyVoicePreset(p.name); modal.style.display = 'none'; };

        const renameBtn = document.createElement('button');
        renameBtn.className = 'btn';
        renameBtn.style.padding = '6px 8px;border-radius:8px';
        renameBtn.textContent = '重命名';
        renameBtn.onclick = function () {
            const newName = prompt('输入新名称：', p.name);
            if (!newName) return;
            const all = _getVoicePresets();
            all[idx].name = newName;
            _saveVoicePresets(all);
            openVoicePresetManageModal();
            populateVoicePresetSelect();
        };

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn';
        deleteBtn.style.padding = '6px 8px;border-radius:8px;color:#e53935';
        deleteBtn.textContent = '删除';
        deleteBtn.onclick = function () {
            if (!confirm('确认删除该预设？')) return;
            const all = _getVoicePresets();
            all.splice(idx, 1);
            _saveVoicePresets(all);
            openVoicePresetManageModal();
            populateVoicePresetSelect();
        };

        btnWrap.appendChild(applyBtn);
        btnWrap.appendChild(renameBtn);
        btnWrap.appendChild(deleteBtn);
        row.appendChild(btnWrap);

        list.appendChild(row);
    });

    modal.style.display = 'flex';
}

function _getWidgetPresets() {
    return db.homeWidgetPresets || [];
}
function _saveWidgetPresets(arr) {
    db.homeWidgetPresets = arr || [];
    saveData();
}

function populateWidgetPresetSelect() {
    const sel = document.getElementById('widget-preset-select');
    if (!sel) return;
    const presets = _getWidgetPresets();
    sel.innerHTML = '<option value="">— 选择预设 —</option>';
    presets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.name;
        opt.textContent = p.name;
        sel.appendChild(opt);
    });
}

function saveCurrentWidgetAsPreset() {
    const currentSettings = JSON.parse(JSON.stringify(db.homeWidgetSettings || {}));
    let name = prompt('请输入预设名称（将覆盖同名预设）：');
    if (!name) return;
    const presets = _getWidgetPresets();
    const idx = presets.findIndex(p => p.name === name);
    const preset = { name, settings: currentSettings };
    if (idx >= 0) presets[idx] = preset;
    else presets.push(preset);
    _saveWidgetPresets(presets);
    populateWidgetPresetSelect();
    showToast('小组件预设已保存');
}

function applyWidgetPreset(name) {
    const presets = _getWidgetPresets();
    const p = presets.find(x => x.name === name);
    if (!p) return showToast('未找到该预设');
    db.homeWidgetSettings = JSON.parse(JSON.stringify(p.settings));
    saveData();
    if (typeof setupHomeScreen === 'function') setupHomeScreen();
    if (typeof updatePolaroidImage === 'function' && db.homeWidgetSettings.polaroidImage) {
        updatePolaroidImage(db.homeWidgetSettings.polaroidImage);
    }
    showToast('已应用小组件预设');
}

function openWidgetManageModal() {
    const modal = document.getElementById('widget-presets-modal');
    const list = document.getElementById('widget-presets-list');
    if (!modal || !list) return;
    list.innerHTML = '';
    const presets = _getWidgetPresets();
    if (!presets.length) {
        list.innerHTML = '<p style="color:var(--ovo-night-muted, #888);margin:6px 0;">暂无预设</p>';
    }
    presets.forEach((p, idx) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #f0f0f0;';
        const nameDiv = document.createElement('div');
        nameDiv.style.cssText = 'flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        nameDiv.textContent = p.name;
        row.appendChild(nameDiv);
        const btnWrap = document.createElement('div');
        btnWrap.style.cssText = 'display:flex;gap:8px;';
        const applyBtn = document.createElement('button');
        applyBtn.className = 'btn btn-primary';
        applyBtn.style.cssText = 'padding:6px 8px;border-radius:8px;';
        applyBtn.textContent = '应用';
        applyBtn.onclick = function () { applyWidgetPreset(p.name); modal.style.display = 'none'; };
        const renameBtn = document.createElement('button');
        renameBtn.className = 'btn';
        renameBtn.style.cssText = 'padding:6px 8px;border-radius:8px;';
        renameBtn.textContent = '重命名';
        renameBtn.onclick = function () {
            const newName = prompt('输入新名称：', p.name);
            if (!newName) return;
            const all = _getWidgetPresets();
            all[idx].name = newName;
            _saveWidgetPresets(all);
            openWidgetManageModal();
            populateWidgetPresetSelect();
        };
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn';
        deleteBtn.style.cssText = 'padding:6px 8px;border-radius:8px;color:#e53935;';
        deleteBtn.textContent = '删除';
        deleteBtn.onclick = function () {
            if (!confirm('确认删除该预设？')) return;
            const all = _getWidgetPresets();
            all.splice(idx, 1);
            _saveWidgetPresets(all);
            openWidgetManageModal();
            populateWidgetPresetSelect();
        };
        btnWrap.appendChild(applyBtn);
        btnWrap.appendChild(renameBtn);
        btnWrap.appendChild(deleteBtn);
        row.appendChild(btnWrap);
        list.appendChild(row);
    });
    modal.style.display = 'flex';
}

// ---------- 主屏幕预设方案 ----------
