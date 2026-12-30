function renderTutorialContent() {
    const tutorialContentArea = document.getElementById('tutorial-content-area');
    const mode = typeof getAppearanceMode === 'function' ? getAppearanceMode() : 'classic';
    const isModern = mode === 'modern';
    const isRabbit = mode === 'rabbit';
    
    // 应用自定义 CSS
    if (typeof applyCustomTutorialCss === 'function') applyCustomTutorialCss();
    
    tutorialContentArea.innerHTML = '';
    
    // 清理可能遗留的旧 class
    tutorialContentArea.classList.remove('tutorial-modern-layout', 'tutorial-rabbit-layout');
    
    if (isModern) {
        tutorialContentArea.classList.add('tutorial-modern-layout');
    } else if (isRabbit) {
        tutorialContentArea.classList.add('tutorial-rabbit-layout');
    }

    let modernGroups = {};
    if (isModern) {
        const createGroup = (title) => {
            const group = document.createElement('div');
            group.className = 'tutorial-modern-group';
            if (title) {
                const titleEl = document.createElement('div');
                titleEl.className = 'tutorial-modern-group-title';
                titleEl.textContent = title;
                group.appendChild(titleEl);
            }
            const list = document.createElement('div');
            list.className = 'tutorial-modern-list';
            group.appendChild(list);
            tutorialContentArea.appendChild(group);
            return list;
        };
        modernGroups.docs = createGroup('使用说明');
        modernGroups.data = createGroup('数据管理');
        modernGroups.clean = createGroup('本地数据');
        modernGroups.github = createGroup('云端备份');
    }

    const docsContainer = isModern ? modernGroups.docs : tutorialContentArea;

    renderUpdateLog(docsContainer);
    renderTutorialGuideEntries(docsContainer, mode);
    renderCrashTroubleshooting(docsContainer);

    const createActionItem = (tag, text, classicClass, isDanger = false) => {
        const el = document.createElement(tag);
        if (isModern) {
            el.className = 'tutorial-modern-action' + (isDanger ? ' danger' : '');
            el.innerHTML = `<span>${text}</span><span class="arrow">›</span>`;
        } else if (isRabbit) {
            el.className = 'tutorial-rabbit-action' + (isDanger ? ' danger' : ' neutral');
            el.textContent = text;
        } else {
            el.className = classicClass;
            el.textContent = text;
            el.style.marginTop = '10px';
            el.style.display = 'block';
        }
        return el;
    };

    const clearDataBtn = createActionItem('button', '清除所有数据', 'btn btn-danger', true);
    clearDataBtn.disabled = loadingBtn;

    clearDataBtn.addEventListener('click', async () => {
        if (window.OvoRescue?.isCopy || window.OvoRescue?.locked) {
            showToast('救援期间不能清空原档。');
            return;
        }
        const msg = '确定要清除本项目的所有本地数据吗？\n\n将清除：聊天记录、角色、设置等（仅限本小手机项目）。\n不会影响浏览器中其他网站的数据。\n\n此操作不可恢复，请确认已备份重要数据。';
        let confirmed = await customConfirm(msg, '清除所有数据');
        if (!confirmed) return;
        confirmed = await customConfirm('再次确认：即将清除本项目全部数据并刷新页面，确定继续？', '严重警告');
        if (!confirmed) return;

        try {
            // 仅清除本项目的 localStorage 键（不影响其他网站）
            const projectLocalStorageKeys = [
                'lastSeenVersion',
                'lastSeenUpdateLogRevision',
                'gh_config',
                'ovo_self_hosted_backup',
                'ovo_self_hosted_backup_expanded',
                'storage_persist_prompted',
                'imgbb_api_key',
                'gemini-chat-app-db'
            ];
            const keysToRemove = [...projectLocalStorageKeys];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith('guide_')) keysToRemove.push(key);
            }
            keysToRemove.forEach(k => localStorage.removeItem(k));

            // 删除本项目的 IndexedDB（章鱼喷墨机DB_ee），不影响其他网站
            const dbName = '章鱼喷墨机DB_ee';
            const req = indexedDB.deleteDatabase(dbName);
            req.onsuccess = () => {
                showToast('已清除本项目数据，即将刷新…');
                setTimeout(() => window.location.reload(), 800);
            };
            req.onerror = () => {
                showToast('清除数据库时出错，请重试或手动清除');
            };
            req.onblocked = () => {
                showToast('请关闭其他标签页中打开的同一页面后重试');
            };
        } catch (e) {
            console.error(e);
            showToast('清除失败: ' + e.message);
        }
    });

    const { openBackup, openPartial } = getTutorialDataDialogs();
    const dataContainer = isModern ? modernGroups.data : tutorialContentArea;
    for (const [label, openDialog] of [['备份与导入', openBackup], ['分类导入与导出', openPartial]]) {
        const button = createActionItem('button', label, 'btn btn-primary');
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', openDialog);
        dataContainer.appendChild(button);
    }

    const cleanupBtn = createActionItem('button', '数据清理', 'btn btn-neutral');
    cleanupBtn.type = 'button';
    cleanupBtn.setAttribute('aria-haspopup', 'dialog');
    cleanupBtn.querySelector('.arrow')?.setAttribute('aria-hidden', 'true');
    cleanupBtn.addEventListener('click', () => {
        if (!loadingBtn) getTutorialCleanupDialog().open();
    });
    const cleanContainer = isModern ? modernGroups.clean : tutorialContentArea;
    cleanContainer.append(cleanupBtn, clearDataBtn);

    // GitHub Backup UI
    const githubSection = document.createElement('div');
    const iconEyeOpen = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
    const iconEyeClosed = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

    githubSection.innerHTML = `
        ${isModern ? '' : (isRabbit ? '<div style="font-size:16px; font-weight:500; color:var(--ovo-night-text, #555); margin:20px 0 12px; text-align:center; letter-spacing:1px;">云端备份 (GitHub)</div>' : '<div style="font-size:0.89rem; color:var(--ovo-night-muted, #999); margin:20px 0 8px;">云端备份 (GitHub)</div>')}
        <div class="${isModern ? 'tutorial-modern-gh-card' : (isRabbit ? 'tutorial-rabbit-card' : 'btn-white')}" style="${isModern || isRabbit ? '' : 'display:block; cursor:default; background:var(--ovo-night-surface, #fff); border:1px solid var(--ovo-night-line, #e0e0e0); border-radius:8px; padding:12px;'}">
            <div id="gh-collapse-header" style="display:flex; justify-content:space-between; align-items:center; cursor:pointer; padding:${isRabbit ? '16px 20px' : '0 0 5px 0'};">
                <div style="display:flex; align-items:center;">
                    <span style="color:${isRabbit ? '#444' : '#333'}; font-weight:500;">${isModern ? '配置参数' : (isRabbit ? '配置参数' : '🔧 配置参数')}</span>
                    <div id="gh-help-btn" style="margin-left:8px; display:flex; align-items:center; padding:2px; cursor:pointer;">
                        <svg style="width:16px; height:16px; color:${isRabbit ? '#ccc' : '#1890ff'};" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                    </div>
                </div>
                <svg class="toggle-icon" style="width:14px; height:14px; color:var(--ovo-night-muted, #999); transition:transform 0.3s;" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>
            </div>

            <div id="gh-config-area" style="display:none; padding:${isRabbit ? '0 20px 20px' : '10px 0 0 0'}; border-top:${isRabbit ? '1px solid #fcfafb' : '1px dashed #eee'};">
                <div style="margin-bottom:10px; margin-top:${isRabbit ? '16px' : '0'};">
                    <div style="font-size:0.81rem; color:var(--ovo-night-text, #666); margin-bottom:5px;">GitHub Token</div>
                    <div style="position:relative;">
                        <input type="password" id="gh-token-input" placeholder="ghp_xxxx..." style="width:100%; border:1px solid var(--ovo-night-control, #eee); padding:8px; padding-right:35px; border-radius:4px; font-size:0.89rem;">
                        <div id="gh-eye-btn" style="position:absolute; right:10px; top:50%; transform:translateY(-50%); color:var(--ovo-night-muted, #999); cursor:pointer; display:flex;">
                            ${iconEyeClosed}
                        </div>
                    </div>
                </div>
                <div style="margin-bottom:10px;">
                    <div style="font-size:0.81rem; color:var(--ovo-night-text, #666); margin-bottom:5px;">仓库路径 (用户名/仓库名)</div>
                    <input type="text" id="gh-repo-input" placeholder="username/repo" style="width:100%; border:1px solid var(--ovo-night-control, #eee); padding:8px; border-radius:4px; font-size:0.89rem;">
                </div>
                <div style="margin-bottom:10px;">
                    <div style="font-size:0.81rem; color:var(--ovo-night-text, #666); margin-bottom:5px;">备份文件名 (可选，填则覆盖)</div>
                    <input type="text" id="gh-filename-input" placeholder="例如: my_backup.ee" style="width:100%; border:1px solid var(--ovo-night-control, #eee); padding:8px; border-radius:4px; font-size:0.89rem;">
                </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px; padding:0 ${isRabbit ? '20px' : '0'}; border-top:1px solid #f5f5f5; padding-top:10px;">
                <span>自动备份开关</span>
                <label class="switch" style="position:relative; display:inline-block; width:40px; height:24px;">
                    <input type="checkbox" id="gh-auto-switch" style="opacity:0; width:0; height:0;">
                    <span style="position:absolute; cursor:pointer; top:0; left:0; right:0; bottom:0; background-color:var(--ovo-night-surface, #ccc); transition:.4s; border-radius:24px;" id="gh-switch-slider"></span>
                    <style>
                        #gh-auto-switch:checked + #gh-switch-slider { background-color: ${isModern ? '#34c759' : (isRabbit ? '#e8dfe1' : '#333')}; }
                        #gh-switch-slider:before { position:absolute; content:""; height:16px; width:16px; left:4px; bottom:4px; background-color:white; transition:.4s; border-radius:50%; }
                        #gh-auto-switch:checked + #gh-switch-slider:before { transform: translateX(16px); }
                    </style>
                </label>
            </div>

            <div id="gh-interval-setting" style="display:none; justify-content:space-between; align-items:center; margin-top:10px; padding:0 ${isRabbit ? '20px' : '0'};">
                <label for="gh-interval-select" style="font-size:0.89rem; color:var(--ovo-night-secondary, #666);">备份频率</label>
                <select id="gh-interval-select" style="border:1px solid var(--ovo-night-control, #eee); padding:5px; border-radius:4px; font-size:0.89rem; background:var(--ovo-night-input, #fff);">
                    <option value="24">每 24 小时</option>
                    <option value="36">每 36 小时</option>
                    <option value="48">每 48 小时</option>
                    <option value="custom">自定义</option>
                </select>
            </div>
            <div id="gh-custom-interval" hidden style="margin-top:8px; padding:0 ${isRabbit ? '20px' : '0'};">
                <label for="gh-interval-hours" style="font-size:0.89rem; color:var(--ovo-night-secondary, #666);">自定义间隔（小时）</label>
                <input id="gh-interval-hours" type="number" min="${BACKUP_INTERVAL.minHours}" max="${BACKUP_INTERVAL.maxHours}"
                    step="1" inputmode="numeric" aria-describedby="gh-interval-error"
                    style="box-sizing:border-box; width:100%; margin-top:5px; border:1px solid var(--ovo-night-line, #eee); padding:8px; border-radius:4px; font-size:0.89rem;">
                <small id="gh-interval-error" role="alert" hidden style="color:var(--ovo-night-danger, #b42318);"></small>
            </div>

            <div style="margin-top:15px; padding:0 ${isRabbit ? '20px' : '0'}; display:flex; gap:10px;">
                <div id="gh-backup-btn" class="gh-btn" style="flex:1; background:${isModern ? '#000' : (isRabbit ? '#f5f0f1' : '#333')}; color:${isRabbit ? '#555' : '#fff'}; text-align:center; padding:8px; border-radius:4px; font-size:0.89rem; cursor:pointer;">立即备份</div>
                <div id="gh-restore-btn" class="gh-btn" style="flex:1; background:${isRabbit ? '#fff' : '#1890ff'}; color:${isRabbit ? '#555' : '#fff'}; border:${isRabbit ? '1px solid #f0eaeb' : 'none'}; text-align:center; padding:8px; border-radius:4px; font-size:0.89rem; cursor:pointer;">恢复最新</div>
                <div id="gh-check-btn" class="gh-btn" style="flex:1; background:${isRabbit ? '#fdfbfb' : '#f5f5f5'}; color:var(--ovo-night-text, #666); border:${isRabbit ? '1px solid #f0eaeb' : 'none'}; text-align:center; padding:8px; border-radius:4px; font-size:0.89rem; cursor:pointer;">检查状态</div>
            </div>
            
            <div id="gh-status-msg" style="margin-top:10px; padding:0 ${isRabbit ? '20px' : '0'} 16px; font-size:0.74rem; color:var(--ovo-night-muted, #999);"></div>
        </div>
    `;

    // 文件更新入口紧接仓库备份，三套外观复用现有次要操作样式。
    const fileUpdateSection = document.createElement('div');
    fileUpdateSection.className = 'ovo-file-update';
    const fileUpdateButton = createActionItem('button', '拉取最新文件', 'btn btn-neutral');
    fileUpdateButton.id = 'ovo-file-update-btn';
    fileUpdateButton.type = 'button';
    fileUpdateButton.setAttribute('aria-describedby', 'ovo-file-update-status');
    fileUpdateButton.addEventListener('click', () => window.OVOFileUpdate.run());
    const fileUpdateStatus = document.createElement('div');
    fileUpdateStatus.id = 'ovo-file-update-status';
    fileUpdateStatus.className = 'ovo-file-update-status';
    fileUpdateStatus.setAttribute('role', 'status');
    fileUpdateStatus.setAttribute('aria-live', 'polite');
    fileUpdateSection.append(fileUpdateButton, fileUpdateStatus);

    // 全局消息弹窗开关
    const bgToastSection = document.createElement('div');
    if (isRabbit) {
        bgToastSection.innerHTML = `
            <div class="tutorial-rabbit-card">
                <div style="padding:16px 20px; display:flex; justify-content:space-between; align-items:center;">
                    <div style="flex:1;">
                        <div style="color:var(--ovo-night-text, #444); font-weight:500; font-size:15px; margin-bottom:4px;">全局消息弹窗通知</div>
                        <div style="font-size:13px; color:var(--ovo-night-muted, #aaa);">开启后，允许接收消息的弹窗通知</div>
                    </div>
                    <label class="kkt-switch" style="margin-left:16px;">
                        <input type="checkbox" id="setting-bg-toast-enabled" ${db.globalToastEnabled !== false ? 'checked' : ''}>
                        <span class="kkt-slider"></span>
                    </label>
                </div>
            </div>
        `;
    } else if (isModern) {
        bgToastSection.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:14px 16px; background:var(--ovo-night-surface, #fff); border-bottom:1px solid var(--ovo-night-line, #e5e5ea);">
                <div style="flex:1;">
                    <div style="color:var(--ovo-night-text, #000); font-size:16px; margin-bottom:2px;">全局消息弹窗通知</div>
                    <div style="font-size:13px; color:var(--ovo-night-muted, #8e8e93);">开启后，允许接收消息的弹窗通知</div>
                </div>
                <label class="kkt-switch" style="margin-left:12px;">
                    <input type="checkbox" id="setting-bg-toast-enabled" ${db.globalToastEnabled !== false ? 'checked' : ''}>
                    <span class="kkt-slider"></span>
                </label>
            </div>
        `;
    } else {
        bgToastSection.innerHTML = `
            <div style="margin-top:12px; display:block; background:var(--ovo-night-surface, #fff); border:1px solid var(--ovo-night-line, #e0e0e0); border-radius:8px; padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="flex:1;">
                        <div style="color:var(--ovo-night-text, #333); font-weight:500; font-size:0.89rem; margin-bottom:3px;">全局消息弹窗通知</div>
                        <div style="font-size:0.81rem; color:var(--ovo-night-muted, #888);">开启后，允许接收消息的弹窗通知</div>
                    </div>
                    <label class="kkt-switch" style="margin-left:12px;">
                        <input type="checkbox" id="setting-bg-toast-enabled" ${db.globalToastEnabled !== false ? 'checked' : ''}>
                        <span class="kkt-slider"></span>
                    </label>
                </div>
            </div>
        `;
    }
    
    // 触感反馈开关
    const hapticSection = document.createElement('div');
    
    if (isRabbit) {
        hapticSection.innerHTML = `
            <div style="font-size:16px; font-weight:500; color:var(--ovo-night-text, #555); margin:20px 0 12px; text-align:center; letter-spacing:1px;">移动端触感</div>
            <div class="tutorial-rabbit-card">
                <div style="padding:16px 20px; display:flex; justify-content:space-between; align-items:center;">
                    <div style="flex:1;">
                        <div style="color:var(--ovo-night-text, #444); font-weight:500; font-size:15px; margin-bottom:4px;">触感反馈</div>
                        <div style="font-size:13px; color:var(--ovo-night-muted, #aaa);">开启后，点击、长按等操作会有震动反馈</div>
                    </div>
                    <label class="haptic-switch" style="position:relative; display:inline-block; width:44px; height:26px; margin-left:16px;">
                        <input type="checkbox" id="haptic-feedback-switch" style="opacity:0; width:0; height:0;">
                        <span style="position:absolute; cursor:pointer; top:0; left:0; right:0; bottom:0; background-color:var(--ovo-night-surface, #e8e8e8); transition:.3s; border-radius:26px;" id="haptic-switch-slider"></span>
                        <style>
                            #haptic-feedback-switch:checked + #haptic-switch-slider { background-color: #e8dfe1; }
                            #haptic-switch-slider:before { position:absolute; content:""; height:20px; width:20px; left:3px; bottom:3px; background-color:white; transition:.3s; border-radius:50%; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
                            #haptic-feedback-switch:checked + #haptic-switch-slider:before { transform: translateX(18px); }
                        </style>
                    </label>
                </div>
            </div>
        `;
    } else if (isModern) {
        hapticSection.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:14px 16px; background:var(--ovo-night-surface, #fff); border-bottom:1px solid var(--ovo-night-line, #e5e5ea);">
                <div style="flex:1;">
                    <div style="color:var(--ovo-night-text, #000); font-size:16px; margin-bottom:2px;">触感反馈</div>
                    <div style="font-size:13px; color:var(--ovo-night-muted, #8e8e93);">开启后，点击、长按等操作会有震动反馈</div>
                </div>
                <label class="haptic-switch" style="position:relative; display:inline-block; width:40px; height:24px; margin-left:12px;">
                    <input type="checkbox" id="haptic-feedback-switch" style="opacity:0; width:0; height:0;">
                    <span style="position:absolute; cursor:pointer; top:0; left:0; right:0; bottom:0; background-color:var(--ovo-night-surface, #ccc); transition:.4s; border-radius:24px;" id="haptic-switch-slider"></span>
                    <style>
                        #haptic-feedback-switch:checked + #haptic-switch-slider { background-color: #34c759; }
                        #haptic-switch-slider:before { position:absolute; content:""; height:16px; width:16px; left:4px; bottom:4px; background-color:white; transition:.4s; border-radius:50%; }
                        #haptic-feedback-switch:checked + #haptic-switch-slider:before { transform: translateX(16px); }
                    </style>
                </label>
            </div>
        `;
    } else {
        hapticSection.innerHTML = `
            <div style="margin-top:12px; display:block; background:var(--ovo-night-surface, #fff); border:1px solid var(--ovo-night-line, #e0e0e0); border-radius:8px; padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="flex:1;">
                        <div style="color:var(--ovo-night-text, #333); font-weight:500; font-size:0.89rem; margin-bottom:3px;">触感反馈</div>
                        <div style="font-size:0.81rem; color:var(--ovo-night-muted, #888);">开启后，点击、长按等操作会有震动反馈</div>
                    </div>
                    <label class="haptic-switch" style="position:relative; display:inline-block; width:40px; height:24px; margin-left:12px;">
                        <input type="checkbox" id="haptic-feedback-switch" style="opacity:0; width:0; height:0;">
                        <span style="position:absolute; cursor:pointer; top:0; left:0; right:0; bottom:0; background-color:var(--ovo-night-surface, #ccc); transition:.4s; border-radius:24px;" id="haptic-switch-slider"></span>
                        <style>
                            #haptic-feedback-switch:checked + #haptic-switch-slider { background-color: #333; }
                            #haptic-switch-slider:before { position:absolute; content:""; height:16px; width:16px; left:4px; bottom:4px; background-color:white; transition:.4s; border-radius:50%; }
                            #haptic-feedback-switch:checked + #haptic-switch-slider:before { transform: translateX(16px); }
                        </style>
                    </label>
                </div>
            </div>
        `;
    }
    
    const feedbackSection = document.createElement('div');
    feedbackSection.className = `sakura-feedback-entries uwu-feedback-entries ${isRabbit ? 'is-rabbit' : isModern ? 'is-modern' : 'is-classic'}`;
    feedbackSection.innerHTML = `
        <div class="sakura-feedback-entries-title">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            <span>心之信箱 · 许愿与反馈</span>
        </div>
        <button type="button" class="sakura-feedback-entry uwu-feedback-entry" data-sakura-feedback-mode="private" data-uwu-feedback-mode="private">
            <span><strong>私密信件</strong><small>仅你与作者可见，支持往来回信交流</small></span>
            <span class="sakura-entry-badge uwu-feedback-entry-badge" aria-hidden="true">›</span>
        </button>
        <button type="button" class="sakura-feedback-entry uwu-feedback-entry" data-sakura-feedback-mode="public" data-uwu-feedback-mode="public">
            <span><strong>公开信件</strong><small>审核通过后公开展出，支持往来回信交流</small></span>
            <span class="sakura-entry-badge uwu-feedback-entry-badge" aria-hidden="true">›</span>
        </button>`;
    feedbackSection.querySelectorAll('[data-sakura-feedback-mode], [data-uwu-feedback-mode]').forEach(button => {
        button.addEventListener('click', () => (window.SakuraFeedback || window.UWUFeedback)?.open(button.dataset.sakuraFeedbackMode || button.dataset.uwuFeedbackMode));
    });

    const selfHostedBackup = window.OVOSelfBackupUI.mount();
    if (isModern) {
        modernGroups.github.appendChild(githubSection);
        modernGroups.github.appendChild(selfHostedBackup);
        modernGroups.github.appendChild(fileUpdateSection);
        modernGroups.github.appendChild(bgToastSection);
        modernGroups.github.appendChild(hapticSection);
        modernGroups.github.appendChild(feedbackSection);
    } else {
        tutorialContentArea.appendChild(githubSection);
        tutorialContentArea.appendChild(selfHostedBackup);
        tutorialContentArea.appendChild(fileUpdateSection);
        tutorialContentArea.appendChild(bgToastSection);
        tutorialContentArea.appendChild(hapticSection);
        tutorialContentArea.appendChild(feedbackSection);
    }
    window.UWUFeedback?.refreshIndicators();
    window.OVOFileUpdate.renderState();

    const existingOverlay = document.getElementById('gh-help-overlay');
    if (existingOverlay) existingOverlay.remove();

    const helpOverlay = document.createElement('div');
    helpOverlay.id = 'gh-help-overlay';
    helpOverlay.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 9999; display: none; align-items: center; justify-content: center;';
    
    helpOverlay.onclick = function(e) { 
        if(e.target === this) this.style.display = 'none'; 
    };
    
    helpOverlay.innerHTML = `
        <div class="modal-window" style="width: 85%; max-height: 80vh; overflow-y: auto; background: var(--ovo-night-overlay, #fff); padding: 20px; border-radius: 12px; box-shadow: 0 5px 20px var(--ovo-night-shadow, rgba(0,0,0,0.2));">
            <h3 style="margin-top:0; margin-bottom:15px; text-align:center; font-size:1.1rem; color: var(--primary-color);">GitHub 配置指南</h3>
            
            <h4 style="margin:10px 0 5px; color:var(--ovo-night-text, #333);">1. 获取 Token</h4>
            <ol style="padding-left:20px; font-size:0.89rem; color:var(--ovo-night-text, #555); line-height:1.6;">
                <li>登录 GitHub，点击头像 → <strong>Settings</strong></li>
                <li>左侧菜单到底 → <strong>Developer settings</strong></li>
                <li><strong>Personal access tokens</strong> → <strong>Tokens (classic)</strong></li>
                <li>Generate new token (classic)</li>
                <li>Expiration 选 <strong>No expiration</strong></li>
                <li><strong style="color:var(--ovo-night-danger, #d32f2f);">Scopes 必须勾选 repo (包含所有子项)</strong></li>
                <li>点击 Generate，复制 ghp_ 开头的字符。<br><strong style="color:var(--ovo-night-danger, #d32f2f);">一定要现在复制并保存好！一旦刷新页面，你就再也看不到它了。</strong></li>
            </ol>

            <h4 style="margin:15px 0 5px; color:var(--ovo-night-text, #333);">2. 创建仓库</h4>
            <ol style="padding-left:20px; font-size:0.89rem; color:var(--ovo-night-text, #555); line-height:1.6;">
                <li>右上角 + 号 → <strong>New repository</strong></li>
                <li>Repository name 填个名字</li>
                <li>建议选 <strong>Private</strong> (私有)</li>
                <li>点击 Create repository</li>
            </ol>

            <h4 style="margin:15px 0 5px; color:var(--ovo-night-text, #333);">3. 填写示例</h4>
            <ul style="padding-left:20px; font-size:0.89rem; color:var(--ovo-night-text, #555); line-height:1.6;">
                <li>Token: <code>ghp_xxxxxxxxxxxx...</code></li>
                <li>仓库路径: <code>用户名/仓库名</code></li>
            </ul>

            <div style="margin-top:20px; text-align: center;">
                <button class="btn btn-primary" onclick="document.getElementById('gh-help-overlay').style.display='none'">我学会了</button>
            </div>
        </div>
    `;
    document.body.appendChild(helpOverlay);

    document.getElementById('gh-collapse-header').addEventListener('click', function() {
        const area = document.getElementById('gh-config-area');
        const icon = this.querySelector('.toggle-icon');
        if (area.style.display === 'none') {
            area.style.display = 'block';
            icon.style.transform = 'rotate(180deg)';
        } else {
            area.style.display = 'none';
            icon.style.transform = 'rotate(0deg)';
        }
    });

    document.getElementById('gh-help-btn').addEventListener('click', function(e) {
        e.stopPropagation(); 
        document.getElementById('gh-help-overlay').style.display = 'flex';
    });

    document.getElementById('gh-eye-btn').addEventListener('click', function() {
        const input = document.getElementById('gh-token-input');
        if (input.type === 'password') {
            input.type = 'text';
            this.innerHTML = iconEyeOpen;
        } else {
            input.type = 'password';
            this.innerHTML = iconEyeClosed;
        }
    });

    const saveHandler = () => { if(window.GitHubMgr) window.GitHubMgr.saveConfig(); };
    document.getElementById('gh-token-input').addEventListener('change', saveHandler);
    document.getElementById('gh-repo-input').addEventListener('change', saveHandler);
    document.getElementById('gh-filename-input').addEventListener('change', saveHandler);
    document.getElementById('gh-auto-switch').addEventListener('change', saveHandler);
    document.getElementById('gh-interval-select').addEventListener('change', saveHandler);
    document.getElementById('gh-interval-hours').addEventListener('change', saveHandler);

    document.getElementById('gh-backup-btn').addEventListener('click', event => window.GitHubMgr.testUpload(event.currentTarget));
    document.getElementById('gh-restore-btn').addEventListener('click', () => window.GitHubMgr.restoreLatest());
    document.getElementById('gh-check-btn').addEventListener('click', () => window.GitHubMgr.checkStatus());

    // 触感反馈开关事件监听
    const hapticSwitch = document.getElementById('haptic-feedback-switch');
    if (hapticSwitch) {
        // 初始化开关状态
        hapticSwitch.checked = db.hapticEnabled !== false; // 默认开启
        
        hapticSwitch.addEventListener('change', (e) => {
            db.hapticEnabled = e.target.checked;
            saveData();
            
            // 触发一次触感反馈让用户感受效果
            if (e.target.checked && typeof triggerHapticFeedback === 'function') {
                triggerHapticFeedback('medium');
            }
            
            showToast(e.target.checked ? '触感反馈已开启' : '触感反馈已关闭');
        });
    }

    if(window.GitHubMgr && !window.OvoRescue?.isCopy && !window.OvoRescue?.locked) {
        window.GitHubMgr.init();
    }
}

let tutorialDataDialogs;

function getTutorialDataDialogs() {
    if (tutorialDataDialogs) return tutorialDataDialogs;

    const createDialog = (id, title, body, footer) => {
        const dialog = document.createElement('dialog');
        dialog.id = id;
        dialog.className = 'settings-dialog tutorial-data-dialog';
        dialog.setAttribute('aria-labelledby', `${id}-title`);
        dialog.innerHTML = `
            <div class="settings-dialog-frame">
                <header class="settings-dialog-header"><h2 id="${id}-title">${title}</h2></header>
                <div class="settings-dialog-body">${body}</div>
                <footer class="settings-dialog-footer">${footer}</footer>
            </div>
        `;
        dialog.querySelector('[data-close-dialog]').addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
        document.body.appendChild(dialog);
        return dialog;
    };
    const closeButton = '<button type="button" class="btn btn-neutral" data-close-dialog>关闭</button>';

    const backupDialog = createDialog('tutorial-backup-dialog', '备份与导入', `
        <div class="tutorial-data-actions">
            <button type="button" class="btn btn-primary" id="tutorial-backup-export">备份数据</button>
            <button type="button" class="btn btn-neutral" id="tutorial-backup-import">导入数据</button>
        </div>
    `, closeButton);
    const backupButton = backupDialog.querySelector('#tutorial-backup-export');
    const importButton = backupDialog.querySelector('#tutorial-backup-import');
    let activeBackupController = null;

    const saveBackup = (blob, kind) => {
        const now = new Date();
        const date = now.toISOString().slice(0, 10);
        const time = now.toTimeString().slice(0, 8).replace(/:/g, '');
        return OvoFileDownload.save(blob, `章鱼喷墨_${kind}_${date}_${time}.ee`);
    };

    backupButton.addEventListener('click', async () => {
        if (activeBackupController) {
            activeBackupController.abort();
            backupButton.textContent = '正在取消…';
            backupButton.disabled = true;
            return;
        }
        if (loadingBtn) return;

        loadingBtn = true;
        activeBackupController = new AbortController();
        const { signal } = activeBackupController;
        backupButton.textContent = '取消备份';
        importButton.disabled = true;
        try {
            showToast('正在准备导出数据...');
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            const blob = await createCompressedBackupBlob({ signal });
            if (signal.aborted) throw new DOMException('已取消备份', 'AbortError');
            activeBackupController = null;
            backupDialog.close();
            await saveBackup(blob, '备份数据');
        } catch (error) {
            backupDialog.close();
            if (error.name === 'AbortError') showToast('已取消备份');
            else {
                showToast(`导出失败, 发生错误: ${error.message}`);
                console.error('导出错误详情:', error);
            }
        } finally {
            loadingBtn = false;
            activeBackupController = null;
            backupButton.textContent = '备份数据';
            backupButton.disabled = false;
            importButton.disabled = false;
        }
    });

    const chatScopeOptions = [
        ['full', '完整会话', '导出会话资料、聊天记录、会话设置和附属数据。'],
        ['profile', '仅资料', '只导出资料，例如姓名、头像、人设和群聊成员资料。'],
        ['messages', '仅消息', '只导出聊天记录。导入时仅替换已有同 ID 会话的聊天记录。']
    ];
    const fullScopeLabel = chatScopeOptions[0][1];
    const chatScopeKeys = new Map();
    for (const [key, { table, kind }] of PARTIAL_CHAT_BACKUP) {
        if (!chatScopeKeys.has(table)) chatScopeKeys.set(table, { full: table });
        chatScopeKeys.get(table)[kind] = key;
    }
    const chatScopePicker = (id, label) => {
        if (!chatScopeKeys.has(id)) return '';
        return `
            <div class="tutorial-scope-controls">
                <button type="button" class="tutorial-scope-trigger" data-chat-scope="${id}" value="${id}"
                    aria-haspopup="dialog" aria-controls="tutorial-scope-dialog"
                    aria-labelledby="tutorial-backup-label-${id} tutorial-scope-value-${id}">
                    <span id="tutorial-scope-value-${id}">${fullScopeLabel}</span>
                </button>
                <button type="button" class="tutorial-scope-help" aria-haspopup="dialog" aria-controls="tutorial-scope-help-dialog"
                    aria-label="查看${label}导出范围说明"><span aria-hidden="true">?</span></button>
            </div>
        `;
    };
    const partialDialog = createDialog('tutorial-partial-dialog', '分类导入与导出', `
        <div class="tutorial-data-actions" id="tutorial-partial-actions">
            <button type="button" class="btn btn-primary" id="tutorial-partial-export">分类导出</button>
            <button type="button" class="btn btn-neutral" id="tutorial-partial-import">分类导入</button>
        </div>
        <div id="tutorial-partial-options" hidden>
            <div class="tutorial-data-actions">
                <button type="button" class="btn btn-secondary" id="tutorial-partial-select-all">全选</button>
                <button type="button" class="btn btn-secondary" id="tutorial-partial-select-none">取消全选</button>
            </div>
            <div class="tutorial-data-options">
                ${PARTIAL_BACKUP_GROUPS.map(([title, items], index) => `
                    <section class="tutorial-data-group">
                        <label class="tutorial-data-group-check">
                            <input type="checkbox" class="tutorial-data-check" data-backup-group aria-label="全选${title}" checked>
                        </label>
                        <details ${index === 0 ? 'open' : ''}>
                            <summary><span>${title}</span><span class="tutorial-data-count"></span></summary>
                            <div class="tutorial-data-choices">
                                ${items.map(([key, label]) => `
                                    <div class="tutorial-data-choice">
                                        <label>
                                            <input type="checkbox" class="tutorial-data-check" value="${key}" data-backup-item checked>
                                            <span id="tutorial-backup-label-${key}">${label}</span>
                                        </label>
                                        ${chatScopePicker(key, label)}
                                    </div>
                                `).join('')}
                            </div>
                        </details>
                    </section>
                `).join('')}
            </div>
        </div>
    `, `
        ${closeButton}
        <button type="button" class="btn btn-primary" id="tutorial-partial-confirm" hidden>导出选中</button>
        <button type="button" class="btn btn-neutral" id="tutorial-partial-back" hidden>返回</button>
    `);
    const partialTitle = partialDialog.querySelector('h2');
    const partialActions = partialDialog.querySelector('#tutorial-partial-actions');
    const exportOptions = partialDialog.querySelector('#tutorial-partial-options');
    const checkboxes = Array.from(exportOptions.querySelectorAll('[data-backup-item]'));
    const scopePickers = Array.from(exportOptions.querySelectorAll('[data-chat-scope]'));
    const scopeDialog = createDialog('tutorial-scope-dialog', '选择导出范围', `
        <div class="tutorial-scope-options">
            ${chatScopeOptions.map(([kind, label]) => `
                <button type="button" class="tutorial-scope-option" data-scope-kind="${kind}">${label}</button>
            `).join('')}
        </div>
    `, closeButton);
    const scopeHelpDialog = createDialog('tutorial-scope-help-dialog', '导出范围说明', `
        <dl class="tutorial-scope-definitions">
            ${chatScopeOptions.map(([, label, description]) => `
                <div><dt>${label}</dt><dd>${description}</dd></div>
            `).join('')}
        </dl>
    `, closeButton);
    const scopeOptions = Array.from(scopeDialog.querySelectorAll('[data-scope-kind]'));
    let activeScopePicker;
    for (const picker of scopePickers) {
        picker.addEventListener('click', () => {
            activeScopePicker = picker;
            const keys = chatScopeKeys.get(picker.dataset.chatScope);
            for (const option of scopeOptions) {
                option.value = keys[option.dataset.scopeKind];
                option.setAttribute('aria-pressed', String(option.value === picker.value));
            }
            picker.focus({ preventScroll: true });
            scopeDialog.showModal();
            scopeDialog.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        });
    }
    for (const option of scopeOptions) {
        option.addEventListener('click', () => {
            activeScopePicker.value = option.value;
            activeScopePicker.firstElementChild.textContent = option.textContent;
            scopeDialog.close();
        });
    }
    for (const helpButton of exportOptions.querySelectorAll('.tutorial-scope-help')) {
        helpButton.addEventListener('click', () => {
            helpButton.focus({ preventScroll: true });
            scopeHelpDialog.showModal();
        });
    }
    const groups = Array.from(exportOptions.querySelectorAll('.tutorial-data-group'), section => ({
        checkbox: section.querySelector('[data-backup-group]'),
        items: Array.from(section.querySelectorAll('[data-backup-item]')),
        count: section.querySelector('.tutorial-data-count')
    }));
    const checkboxFor = new Map(checkboxes.map(checkbox => [checkbox.value, checkbox]));
    const scopeFor = new Map(scopePickers.map(picker => [picker.dataset.chatScope, picker]));
    const partialExportButton = partialDialog.querySelector('#tutorial-partial-export');
    const exportSelectedButton = partialDialog.querySelector('#tutorial-partial-confirm');
    const backButton = partialDialog.querySelector('#tutorial-partial-back');
    const partialCloseButton = partialDialog.querySelector('[data-close-dialog]');

    const showExportOptions = (show) => {
        partialTitle.textContent = show ? '分类导出数据' : '分类导入与导出';
        partialActions.hidden = show;
        partialCloseButton.hidden = show;
        exportOptions.hidden = !show;
        exportSelectedButton.hidden = !show;
        backButton.hidden = !show;
    };
    const syncSelection = () => {
        for (const { checkbox, items, count } of groups) {
            const selected = items.filter(item => item.checked).length;
            checkbox.checked = selected === items.length;
            checkbox.indeterminate = selected > 0 && selected < items.length;
            count.textContent = `${selected}/${items.length}`;
            count.setAttribute('aria-label', `已选 ${selected} 项，共 ${items.length} 项`);
        }
        for (const picker of scopePickers) picker.disabled = !checkboxFor.get(picker.dataset.chatScope).checked;
        const count = checkboxes.filter(checkbox => checkbox.checked).length;
        exportSelectedButton.disabled = count === 0;
        exportSelectedButton.textContent = `导出选中（${count}）`;
    };
    const setAllChecked = (checked) => {
        checkboxes.forEach(checkbox => { checkbox.checked = checked; });
        syncSelection();
    };
    let partialExportFromCleanup = false;
    const preparePartialExport = () => {
        for (const picker of scopePickers) {
            picker.value = picker.dataset.chatScope;
            picker.firstElementChild.textContent = fullScopeLabel;
        }
        setAllChecked(true);
        showExportOptions(true);
        partialDialog.querySelector('#tutorial-partial-select-all').focus();
    };
    partialExportButton.addEventListener('click', preparePartialExport);
    backButton.addEventListener('click', () => {
        if (partialExportFromCleanup) {
            partialDialog.close();
            return;
        }
        showExportOptions(false);
        partialExportButton.focus();
    });
    partialDialog.querySelector('#tutorial-partial-select-all').addEventListener('click', () => setAllChecked(true));
    partialDialog.querySelector('#tutorial-partial-select-none').addEventListener('click', () => setAllChecked(false));
    for (const group of groups) {
        group.checkbox.addEventListener('change', () => {
            group.items.forEach(item => { item.checked = group.checkbox.checked; });
        });
    }
    exportOptions.addEventListener('change', syncSelection);

    exportSelectedButton.addEventListener('click', async () => {
        const selected = checkboxes.filter(checkbox => checkbox.checked)
            .map(checkbox => scopeFor.get(checkbox.value)?.value || checkbox.value);
        if (!selected.length || loadingBtn) return;

        loadingBtn = true;
        partialDialog.close();
        try {
            showToast('正在准备分类导出...');
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            const blob = await createCompressedBackupBlob({ selectedKeys: selected });
            await saveBackup(blob, '分类导出');
        } catch (error) {
            showToast(`分类导出失败: ${error.message}`);
            console.error('分类导出错误:', error);
        } finally {
            loadingBtn = false;
        }
    });

    const bindImport = (inputId, dialog, button, importFile) => {
        const input = document.getElementById(inputId);
        button.after(input);
        button.addEventListener('click', () => {
            if (!loadingBtn) input.click();
        });
        input.addEventListener('change', async () => {
            const file = input.files[0];
            input.value = '';
            if (!file || loadingBtn) return;

            dialog.close();
            loadingBtn = true;
            try {
                await importFile(file);
            } finally {
                loadingBtn = false;
            }
        });
    };
    const onProgress = message => showToast(message);

    document.getElementById('import-data-input').accept = '.ee,.ovobak';
    bindImport('import-data-input', backupDialog, importButton, async (file) => {
        try {
            if (await OVOSelfBackupFormat.hasMagic(file) || file.name.toLowerCase().endsWith('.ovobak')) {
                await OVOSelfBackupUI.restoreFile(file);
                return;
            }
            const confirmed = await customConfirm('此操作将覆盖当前所有聊天记录和设置。此操作不可撤销。确定要继续吗？', '确认导入');
            if (!confirmed) return;

            showToast('正在导入数据，请稍候...');
            const archiveInfo = await inspectBackupArchive(file);
            const result = archiveInfo.stream
                ? await importStreamBackupData(file, { onProgress })
                : await importBackupData(await readLegacyBackup(file));
            if (result.success) {
                showToast(`数据导入成功！${result.message} 应用即将刷新。`);
                setTimeout(() => window.location.reload(), 1500);
            } else {
                showToast(`导入失败: ${result.error}`);
            }
        } catch (error) {
            console.error('导入失败:', error);
            showToast(`解压或解析文件时发生错误: ${error.message}`);
        }
    });

    bindImport('import-partial-data-input', partialDialog, partialDialog.querySelector('#tutorial-partial-import'), async (file) => {
        try {
            const archiveInfo = await inspectBackupArchive(file);
            const legacyData = archiveInfo.stream ? null : await readLegacyBackup(file);
            const exportTables = archiveInfo.stream ? archiveInfo.header.exportTables : legacyData._exportTables;
            if (!Array.isArray(exportTables) || !exportTables.length) {
                showToast('请选择由「分类导出」生成的文件（.ee）');
                return;
            }
            const labels = new Map(PARTIAL_BACKUP_GROUPS.flatMap(([, items]) => items.map(([id, label]) => [id, label])));
            labels.set('theaterData', '小剧场（合并分类）');
            labels.set('globalSettings', '全局设置（合并分类）');
            const selectedLabels = [...new Set(exportTables.map(key => PARTIAL_CHAT_BACKUP.get(key)?.label || labels.get(key) || '其他数据'))];
            const notes = ['会导入以下分类，未包含的分类保留。相同 ID 的记录或同一项设置会按文件内容更新。'];
            if (exportTables.some(key => PARTIAL_CHAT_BACKUP.get(key)?.kind === 'messages')) {
                notes.push('仅消息只恢复到已有的同 ID 会话。');
            }
            const confirmed = await customConfirm(`${notes.join('\n')}\n\n${selectedLabels.join('、')}\n\n是否继续？`, '分类导入');
            if (!confirmed) return;

            showToast('正在分类导入...');
            const result = archiveInfo.stream
                ? await importStreamBackupData(file, { requirePartial: true, onProgress })
                : await importPartialBackupData(legacyData);
            if (result.success) {
                showToast(result.message + ' 应用即将刷新。');
                setTimeout(() => window.location.reload(), 1500);
            } else {
                showToast('分类导入失败: ' + result.error);
            }
        } catch (error) {
            console.error('分类导入失败:', error);
            showToast('解压或解析失败: ' + (error.message || String(error)));
        }
    });

    tutorialDataDialogs = {
        openBackup() {
            if (!loadingBtn || activeBackupController) backupDialog.showModal();
        },
        openPartialExport() {
            if (loadingBtn) return;
            partialExportFromCleanup = true;
            partialDialog.showModal();
            preparePartialExport();
        },
        openPartial() {
            if (loadingBtn) return;
            partialExportFromCleanup = false;
            showExportOptions(false);
            partialDialog.showModal();
        }
    };
    return tutorialDataDialogs;
}


const TUTORIAL_CLEANUP_CATEGORIES = [
    ['worldBooks', '世界书'],
    ['chat', '聊天'],
    ['myStickers', '表情包'],
    ['favorites', '收藏'],
    ['forum', '论坛'],
    ['theater', '小剧场']
];

const TUTORIAL_CONVERSATION_CLEANUP = [
    ['history', '聊天记录', '聊天记录'],
    ['statusPanel', '状态面板数据'],
    ['gallery', '相册'],
    ['callHistory', '通话记录', '通话记录'],
    ['peekData', '窥屏数据'],
    ['userAvatarLibrary', '用户头像库'],
    ['charAvatarLibrary', '角色头像库'],
    ['worldBookIds', '解除世界书绑定', '解除世界书绑定'],
    ['piggyBank', '钱包转账/亲属卡记录', '钱包转账记录']
];

const TUTORIAL_CANDIDATE_TYPES = [
    ['characters', '角色', '没有聊天记录'],
    ['groups', '群聊', '没有聊天记录'],
    ['worldBooks', '世界书条目', '未发现绑定或全局使用'],
    ['myStickers', '表情包', '没有图片数据或链接']
];

const TUTORIAL_WORLD_BOOK_REFERENCE_SETTINGS = [
    'forumBindings', 'pomodoroSettings', 'nodeTemplates', 'theaterPromptPresets',
    'theaterHtmlPromptPresets', 'theaterScenarios', 'theaterHtmlScenarios'
];

function tutorialCleanupChatName(table, chat) {
    return table === 'groups'
        ? String(chat.name || '').trim() || '未命名群聊'
        : String(chat.remarkName || '').trim() || String(chat.realName || '').trim() || '未命名角色';
}

function tutorialCleanupImageBytes(value, isImagePart = false) {
    if (typeof value !== 'string') return 0;
    const prefix = /^data:image\/[^,]+,/i.exec(value);
    if (!prefix && !isImagePart && (value.length <= 200 || !/^(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|Qk[0-9A-Za-z]|SUkqA|TU0AK)/.test(value))) return 0;
    const payload = prefix ? value.slice(prefix[0].length) : value;
    if (prefix && !/;base64,$/i.test(prefix[0])) return payload.replace(/%[\da-f]{2}/gi, '_').length;
    if (!prefix && !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return 0;
    const padding = payload.endsWith('==') ? 2 : Number(payload.endsWith('='));
    return Math.max(0, Math.floor(payload.length * 3 / 4) - padding);
}

function tutorialCleanupPhotoChanges(history, clear = false) {
    let bytes = 0;
    const edits = clear ? [] : null;
    for (const message of Array.isArray(history) ? history : []) {
        const contentBytes = tutorialCleanupImageBytes(message?.content, message?.type === 'image');
        let imagePartBytes = 0;
        const remainingParts = clear ? [] : null;
        for (const part of Array.isArray(message?.parts) ? message.parts : []) {
            const size = part?.type === 'image' ? tutorialCleanupImageBytes(part.data, true) : 0;
            imagePartBytes += size;
            if (clear && !size) remainingParts.push(part);
        }
        bytes += contentBytes + imagePartBytes;
        if (!clear) continue;
        if (!contentBytes && !imagePartBytes) {
            edits.push(message);
            continue;
        }
        const updated = { ...message };
        if (contentBytes || (!remainingParts.length && updated.content === undefined)) updated.content = '';
        if (imagePartBytes) updated.parts = remainingParts;
        edits.push(updated);
    }
    return { bytes, history: edits };
}

function formatTutorialCleanupBytes(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${bytes} B`;
}

const TUTORIAL_CLEANUP_CHAT_TABLES = ['characters', 'groups'];
const TUTORIAL_CLEANUP_THEATER_LISTS = [
    ['theaterScenarios', '普通剧情'],
    ['theaterHtmlScenarios', 'HTML 剧情'],
    ['theaterPromptPresets', '普通提示词预设'],
    ['theaterHtmlPromptPresets', 'HTML 提示词预设']
];
const TUTORIAL_CLEANUP_FORUM_LISTS = [
    ['forumPosts', '帖子'], ['forumMessages', '私信对话'], ['forumDrafts', '草稿'],
    ['forumNotifications', '通知'], ['forumFriendRequests', '好友请求']
];
const TUTORIAL_CLEANUP_FORUM_LIST_FIELDS = {
    forumFollowing: 'followingIds', forumBlocked: 'blockedIds', forumMuted: 'mutedTopicIds'
};
const TUTORIAL_CLEANUP_FORUM_PROFILE = {
    username: '', avatar: 'https://i.postimg.cc/GtbTnxhP/o-o-1.jpg', bio: '', joinDate: 0
};

function tutorialCategoryRow(table, id, name, groupId, group, extra = {}) {
    return { key: JSON.stringify([table, id]), table, id, name, groupId, group, ...extra };
}

function tutorialCleanupDate(value) {
    const timestamp = new Date(value);
    return value && Number.isFinite(timestamp.getTime()) ? timestamp.toLocaleDateString('zh-CN') : '';
}

function tutorialShortText(value) {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 96) : '';
}

function tutorialCleanupWorldBookBindings(data) {
    const bindings = [];
    const add = (label, record, keys, options = {}) => {
        if (record && (keys.some(key => Array.isArray(record[key]) && record[key].length) || options.paths?.length)) {
            bindings.push({ label, record, keys, ...options });
        }
    };
    for (const table of TUTORIAL_CLEANUP_CHAT_TABLES) {
        for (const chat of data[table] || []) {
            const name = tutorialCleanupChatName(table, chat);
            const parent = { table, id: chat.id };
            add('聊天 · ' + name, chat, ['worldBookIds'], { parent });
            add('线下模式 · ' + name, chat, ['offlineWorldBookIds'], { parent, offline: true });
            add('日记 · ' + name, chat, ['journalWorldBookIds'], { parent });
            add('日记样式 · ' + name, chat.journalStyleSettings, ['customWorldBookIds'], { parent });
            add('角色小剧场 · ' + name, chat, ['charTheaterWorldBookIds'], { parent });
            for (const node of Array.isArray(chat.nodes) ? chat.nodes : []) {
                add('节点 · ' + name, node?.customConfig, ['styleWorldBookIds'], { parent });
            }
        }
    }
    add('论坛绑定', data.forumBindings, ['worldBookIds'], { setting: 'forumBindings' });
    add('番茄钟', data.pomodoroSettings, ['globalWorldBookIds'], { setting: 'pomodoroSettings' });
    for (const template of data.nodeTemplates || []) {
        add('节点模板 · ' + (template.name || '未命名'), template.customConfig, ['styleWorldBookIds'], { setting: 'nodeTemplates' });
    }
    for (const [table, label] of TUTORIAL_CLEANUP_THEATER_LISTS) {
        for (const item of data[table] || []) {
            add(label + ' · ' + (item.title || item.name || '未命名'), item, ['worldBookIds'], { setting: table });
        }
    }
    return bindings;
}

function tutorialCleanupBookUsage(entries, bindings) {
    const ids = new Set(entries.map(entry => entry.id));
    const categories = [...new Set(entries.map(entry => worldBookCategoryPath(entry.category)))];
    return bindings.filter(binding => binding.keys.some(key => key !== 'excludedItemIds'
        && Array.isArray(binding.record[key]) && binding.record[key].some(id => ids.has(id)))
        || binding.paths?.some(path => categories.some(category => category === path || category.startsWith(path + '/'))))
        .map(binding => binding.label);
}

function tutorialCleanupForumRows(data) {
    const accountNames = new Map([['main', data.forumUserProfile?.username || '主账号']]);
    for (const account of data.forumAltAccounts || []) accountNames.set(account.id, account.username || '未命名小号');
    const rows = [];
    const row = (table, id, name, account, groupId, group, extra) => {
        rows.push(tutorialCategoryRow(table, id, name, groupId, group, { account, ...extra }));
    };
    for (const record of data.forumPosts || []) {
        const author = record.authorId === 'user' ? 'main' : record.authorId;
        const account = accountNames.has(author) ? author : (record.accountId || 'shared');
        const count = record.comments?.length || 0;
        row('forumPosts', record.id, record.title || '无标题帖子', account, 'posts', '帖子', {
            detail: [record.username || record.authorName, tutorialCleanupDate(record.timestamp || record.createdAt), count + ' 条评论'].filter(Boolean).join(' · '),
            search: record.content, records: [record], count
        });
    }
    const conversations = new Map();
    for (const message of data.forumMessages || []) {
        const account = message.accountId || 'main';
        const contact = message.fromUserId === 'user' ? message.toUserId : message.fromUserId;
        const id = JSON.stringify([account, contact]);
        if (!conversations.has(id)) {
            const name = data.forumStrangerProfiles?.[contact]?.name || accountNames.get(contact)
                || (message.fromUserId === 'user' ? message.toUserName : message.fromUserName) || '未命名联系人';
            conversations.set(id, { account, name, messages: [] });
        }
        conversations.get(id).messages.push(message);
    }
    for (const [id, { account, name, messages }] of conversations) {
        row('forumMessages', id, name, account, 'messages', '私信对话', {
            detail: messages.length + ' 条私信', records: messages, count: messages.length
        });
    }
    for (const [table, group] of TUTORIAL_CLEANUP_FORUM_LISTS.slice(2)) {
        for (const record of data[table] || []) {
            row(table, record.id, record.title || tutorialShortText(record.text || record.content)
                || data.forumStrangerProfiles?.[record.npcId]?.name || '未命名' + group, record.accountId || 'main', table, group, {
                detail: tutorialCleanupDate(record.updatedAt || record.createdAt), records: [record]
            });
        }
    }
    const profile = data.forumUserProfile;
    if (profile && Object.entries(TUTORIAL_CLEANUP_FORUM_PROFILE).some(([key, value]) => (profile[key] ?? value) !== value)) {
        row('forumUserProfile', 'main', '重置主账号资料', 'main', 'settings', '资料与设置', { detail: '昵称、头像、简介、加入日期' });
    }
    if (Object.values(data.forumBindings || {}).some(value => Array.isArray(value) && value.length)) {
        row('forumBindings', 'shared', '清除论坛绑定', 'shared', 'settings', '资料与设置', { detail: '世界书、角色、身份绑定' });
    }
    for (const [id] of accountNames) {
        const state = data.forumAccountStates?.[id];
        const labels = { forumFollowing: '清除关注名单', forumBlocked: '清除屏蔽名单', forumMuted: '清除静音主题' };
        for (const [table, field] of Object.entries(TUTORIAL_CLEANUP_FORUM_LIST_FIELDS)) {
            if (state?.[field]?.length) row(table, id, labels[table], id, 'settings', '资料与设置', { detail: state[field].length + ' 项' });
        }
    }
    for (const item of rows) {
        const name = accountNames.get(item.account) || (item.account === 'shared' ? '公共内容与设置' : '旧账号');
        item.filterId = item.account;
        item.filterName = name;
        item.groupId = JSON.stringify([item.account, item.groupId]);
        item.group = name + ' · ' + item.group;
    }
    return rows;
}

function tutorialCleanupCategoryRows(category, data = db) {
    if (category === 'worldBooks') {
        const entriesByBook = new Map();
        for (const entry of data.worldBooks || []) {
            const id = worldBookCollectionId(entry);
            if (!entriesByBook.has(id)) entriesByBook.set(id, []);
            entriesByBook.get(id).push(entry);
        }
        const groups = new Map((data.worldBookGroups || []).map(group => [group.id, group.name]));
        const bindings = tutorialCleanupWorldBookBindings(data);
        return Array.from(worldBookCollectionCatalog(data.worldBooks || [], data.worldBookCollections, '未命名世界书').values(), book => {
            const entries = entriesByBook.get(book.id) || [];
            const usage = tutorialCleanupBookUsage(entries, bindings);
            const global = entries.some(entry => entry.isGlobal);
            const detail = [entries.length + ' 条条目', worldBookAuthor(book.author), book.disabled && '已停用',
                global && '含全局条目', usage.length && '有绑定'].filter(Boolean).join(' · ');
            return tutorialCategoryRow('worldBooks', book.id, book.name, groups.has(book.groupId) ? book.groupId : '', groups.get(book.groupId) || '未分组',
                { detail, records: entries, book, usage, global });
        });
    }
    if (category === 'chat') {
        const folders = new Map((data.chatFolders || []).map(folder => [folder.id, folder.name]));
        return TUTORIAL_CLEANUP_CHAT_TABLES.flatMap(table => (data[table] || []).map(chat => tutorialCategoryRow(
            table, chat.id, tutorialCleanupChatName(table, chat), folders.has(chat.folderId) ? chat.folderId : '', folders.get(chat.folderId) || '未分组',
            { records: [chat], image: chat.avatar, search: chat.realName,
                detail: (table === 'groups' ? '群聊' : '角色') + ' · ' + (chat.history?.length || 0) + ' 条消息' }
        )));
    }
    if (category === 'myStickers') {
        return (data.myStickers || []).map(sticker => tutorialCategoryRow('myStickers', sticker.id, sticker.name || '未命名表情',
            sticker.group || '', sticker.group || '未分类', { image: sticker.data || sticker.url, detail: sticker.description, records: [sticker] }));
    }
    if (category === 'favorites') {
        return (data.favorites || []).map(favorite => {
            const byCharacter = favorite.favoriteBy === 'character';
            const type = byCharacter ? '角色收藏' : '个人收藏';
            const name = byCharacter ? (favorite.characterName || favorite.chatName || '未命名角色') : (favorite.chatName || '未命名会话');
            return tutorialCategoryRow('favorites', favorite.id, tutorialShortText(favorite.content) || '图片或其他消息',
                JSON.stringify([type, favorite.chatType, byCharacter ? favorite.characterId : favorite.chatId, name]),
                type + ' · ' + name + (!byCharacter && favorite.chatType === 'group' ? '（群聊）' : ''), {
                    filterId: type, filterName: type, search: favorite.content,
                    detail: [favorite.note, tutorialCleanupDate(favorite.favoriteTime)].filter(Boolean).join(' · '),
                    records: [favorite]
                });
        });
    }
    if (category === 'forum') return tutorialCleanupForumRows(data);
    const characterNames = new Map((data.characters || []).map(chat => [chat.id, tutorialCleanupChatName('characters', chat)]));
    return TUTORIAL_CLEANUP_THEATER_LISTS.flatMap(([table, label]) => (data[table] || []).map((item, index) =>
        tutorialCategoryRow(table, item.id ?? ['legacy', item.name, index], item.title || item.name || '未命名', table, label, {
            detail: [item.category, characterNames.get(item.charId), tutorialCleanupDate(item.updatedAt || item.createdAt || item.timestamp)]
                .filter(Boolean).join(' · '), records: [item]
        })));
}

function tutorialCleanupTheaterShares(data) {
    const shares = new Map();
    const textIds = new Set((data.theaterScenarios || []).map(item => item.id));
    const htmlIds = new Set((data.theaterHtmlScenarios || []).map(item => item.id));
    for (const table of TUTORIAL_CLEANUP_CHAT_TABLES) {
        for (const chat of data[table] || []) {
            for (const message of chat.history || []) {
                const id = message?.theaterScenarioId || /^\[小剧场分享[：:](.+?)\]$/.exec(message?.content)?.[1];
                if (!id) continue;
                if (!textIds.has(id) && !htmlIds.has(id)) continue;
                const preferHtml = message.theaterScenarioId && message.theaterScenarioMode === 'html';
                const list = htmlIds.has(id) && (preferHtml || !textIds.has(id)) ? 'theaterHtmlScenarios' : 'theaterScenarios';
                const key = JSON.stringify([list, id]);
                shares.set(key, (shares.get(key) || 0) + 1);
            }
        }
    }
    return shares;
}

function tutorialCleanupPreserveStickerImages(chat, stickers, removedIds, removedNames) {
    let changed = false;
    const history = (chat.history || []).map(message => {
        if (!message || message.stickerData) return message;
        const name = legacyChatStickerName(message.content, message.role === 'user');
        if (!name || !removedNames.has(name)) return message;
        const sticker = findChatStickerByName(name, chat, stickers);
        if (!sticker?.data || !removedIds.has(sticker.id)) return message;
        changed = true;
        return { ...message, stickerData: sticker.data };
    });
    return changed ? history : chat.history;
}

function tutorialCleanupCategoryPlan(selection, data = db) {
    const sections = [];
    const shares = selection.has('theater') ? tutorialCleanupTheaterShares(data) : null;
    const snapshot = [];
    for (const [category, label] of TUTORIAL_CLEANUP_CATEGORIES) {
        const requested = selection.get(category);
        if (!requested?.size) continue;
        const available = tutorialCleanupCategoryRows(category, data);
        const rows = available.filter(row => requested.has(row.key));
        const items = [];
        const counts = new Map();
        const addCount = (key, amount = 1) => counts.set(key, (counts.get(key) || 0) + amount);
        for (const row of rows) {
            const actions = requested.get(row.key);
            let detail = [row.group, row.detail].filter(Boolean).join(' · ');
            if (category === 'chat') {
                const chat = row.records[0];
                if (actions.has('delete')) {
                    addCount('整组删除');
                    detail = '删除' + (row.table === 'groups' ? '群聊' : '角色') + '及其会话资料 · ' + (chat.history?.length || 0) + ' 条消息';
                } else {
                    const { labels } = tutorialCleanupConversationEdits(row.table, chat, [...actions], { ...data.piggyBank });
                    if (!labels.length) continue;
                    addCount('清理会话数据');
                    detail = row.detail + ' · 清理' + labels.join('、') + ' · 保留会话';
                }
            } else if (category === 'worldBooks') {
                addCount('本');
                addCount('条条目', row.records.length);
                if (row.usage.length) detail += '\n关联范围 · ' + [...new Set(row.usage)].join('、');
            } else if (category === 'theater') {
                addCount(row.group);
                const count = shares.get(row.key) || 0;
                if (count) detail += ' · 影响 ' + count + ' 张聊天分享卡片';
            } else if (category === 'forum') {
                const kind = TUTORIAL_CLEANUP_FORUM_LISTS.find(([table]) => row.table === table)?.[1] || '资料与设置';
                addCount(kind);
            } else if (category === 'favorites') {
                addCount(row.filterName);
            } else {
                addCount('张');
            }
            items.push({ row, detail, actions });
            const records = (row.records || []).map(record => record.id ?? JSON.stringify(record));
            const usage = category === 'worldBooks' ? [...row.usage].sort() : undefined;
            snapshot.push(JSON.stringify([category, row.key, row.name, detail, [...actions].sort(), records.sort(), usage]));
        }
        if (!items.length) continue;
        let summary = [...counts].map(([kind, count]) => {
            if (category === 'worldBooks' || category === 'myStickers') return count + ' ' + kind;
            if (category === 'chat') return count + ' 个会话' + kind;
            if (category === 'favorites') return count + ' 条' + kind;
            return kind + ' ' + count + ' 项';
        }).join(' · ');
        const allBooks = category === 'worldBooks' && items.length === available.length;
        if (allBooks) summary = '全部 ' + summary;
        sections.push({ category, label, summary, items, allBooks });
        if (allBooks) snapshot.push('allBooks');
    }
    return { sections, signature: JSON.stringify(snapshot.sort()) };
}

// 检测期间可能在另一个页面替换了同一编号的图片。只删除核对过的版本。
async function clearCheckedStickers(stickers) {
    const expected = new Map(stickers.map(item => [item.id, item]));
    const matches = records => {
        let count = 0;
        for (const item of records) {
            const old = expected.get(item.id);
            if (!old) continue;
            if (old.data !== item.data || old.url !== item.url || old.name !== item.name || old.group !== item.group) return false;
            count++;
        }
        return count === stickers.length;
    };
    if (!stickers.length || !matches(db.myStickers)) return false;
    const rows = tutorialCleanupCategoryRows('myStickers').filter(row => expected.has(row.id));
    const selection = new Map([['myStickers', new Map(rows.map(row => [row.key, new Set(['delete'])]))]]);
    const preview = tutorialCleanupCategoryPlan(selection);
    const result = await clearTutorialCategorySelection(selection, preview, matches);
    return result.changed === true;
}

function clearTutorialCategorySelection(selection, preview, checkStickers) {
    const apply = async () => {
        const booksSelected = selection.has('worldBooks');
        const chatsSelected = selection.has('chat');
        const stickersSelected = selection.has('myStickers');
        const tables = new Set(['globalSettings']);
        const keys = new Set();
        if (booksSelected || chatsSelected || stickersSelected || selection.has('theater')) {
            for (const table of TUTORIAL_CLEANUP_CHAT_TABLES) tables.add(table);
            keys.add('chatFolders');
        }
        if (booksSelected) {
            tables.add('worldBooks');
            for (const key of [...TUTORIAL_WORLD_BOOK_REFERENCE_SETTINGS, 'worldBookCollections', 'worldBookGroups']) keys.add(key);
        }
        if (chatsSelected) for (const key of ['piggyBank', 'myPersonaPresets', 'forumBindings']) keys.add(key);
        if (stickersSelected) {
            tables.add('myStickers');
            if (dexieDB.archives) tables.add('archives');
        }
        if (selection.has('favorites')) keys.add('favorites');
        if (selection.has('theater')) for (const [key] of TUTORIAL_CLEANUP_THEATER_LISTS) keys.add(key);
        if (selection.has('forum')) {
            for (const [key] of TUTORIAL_CLEANUP_FORUM_LISTS) keys.add(key);
            for (const key of ['forumBindings', 'forumUserProfile', 'forumAltAccounts', 'forumStrangerProfiles', 'forumAccountStates']) keys.add(key);
        }

        const removed = new Map();
        const settings = new Map();
        const chatPatches = new Map(TUTORIAL_CLEANUP_CHAT_TABLES.map(table => [table, new Map()]));
        const archivePatches = new Map();
        let plan;
        let needsReview = false;
        const cleanupTables = [...tables].map(table => dexieDB[table]);
        if (chatsSelected && dexieDB.callAudio) cleanupTables.push(dexieDB.callAudio);
        await dexieDB.transaction('rw', cleanupTables, async () => {
            const settingKeys = [...keys];
            const savedSettings = await dexieDB.globalSettings.bulkGet(settingKeys);
            const data = Object.fromEntries(settingKeys.map((key, index) => [key, savedSettings[index]?.value]));
            const tableNames = [...tables].filter(table => table !== 'globalSettings');
            const lists = await Promise.all(tableNames.map(table => dexieDB[table].toArray()));
            tableNames.forEach((table, index) => { data[table] = lists[index]; });
            plan = tutorialCleanupCategoryPlan(selection, data);
            if (plan.signature !== preview.signature || (checkStickers && !checkStickers(data.myStickers))) {
                needsReview = true;
                return;
            }

            const remove = (table, ids) => {
                if (!removed.has(table)) removed.set(table, new Set());
                for (const id of ids) removed.get(table).add(id);
            };
            const set = (key, value) => {
                settings.set(key, value);
                data[key] = value;
            };
            const patchChat = (table, id, fields) => {
                if (!Object.keys(fields).length) return;
                const patches = chatPatches.get(table);
                patches.set(id, { ...patches.get(id), ...fields });
            };
            for (const section of plan.sections) {
                if (section.category === 'worldBooks') continue;
                for (const { row, actions } of section.items) {
                    if (section.category === 'chat') {
                        if (dexieDB.callAudio && (actions.has('delete') || actions.has('callHistory'))) {
                            await dexieDB.callAudio.where('chatId').equals(row.id).delete();
                        }
                        if (actions.has('delete')) {
                            remove(row.table, [row.id]);
                        } else {
                            const wallet = { ...data.piggyBank };
                            const { fields } = tutorialCleanupConversationEdits(row.table, row.records[0], [...actions], wallet);
                            patchChat(row.table, row.id, fields);
                            if (Object.keys(wallet).some(key => wallet[key] !== data.piggyBank?.[key])) set('piggyBank', wallet);
                        }
                    } else if (row.table === 'myStickers') {
                        remove(row.table, [row.id]);
                    } else if (row.records) {
                        if (!removed.has(row.table)) removed.set(row.table, new Set());
                        for (const record of row.records) removed.get(row.table).add(record);
                    } else if (row.table === 'forumUserProfile') {
                        set(row.table, { ...TUTORIAL_CLEANUP_FORUM_PROFILE });
                    } else if (row.table === 'forumBindings') {
                        set(row.table, { worldBookIds: [], charIds: [], userPersonaIds: [] });
                    } else {
                        const field = TUTORIAL_CLEANUP_FORUM_LIST_FIELDS[row.table];
                        const states = data.forumAccountStates;
                        set('forumAccountStates', { ...states, [row.id]: { ...states[row.id], [field]: [] } });
                    }
                }
            }
            for (const [table, targets] of removed) {
                if (!tables.has(table)) set(table, data[table].filter(item => !targets.has(item)));
            }

            const stickerIds = removed.get('myStickers');
            if (stickerIds?.size) {
                const names = new Set(data.myStickers.filter(sticker => stickerIds.has(sticker.id)).map(sticker => sticker.name));
                for (const table of TUTORIAL_CLEANUP_CHAT_TABLES) {
                    for (const chat of data[table]) {
                        const patch = chatPatches.get(table).get(chat.id);
                        if (removed.get(table)?.has(chat.id) || patch?.history) continue;
                        const history = tutorialCleanupPreserveStickerImages(chat, data.myStickers, stickerIds, names);
                        if (history !== chat.history) patchChat(table, chat.id, { history });
                    }
                }
                for (const archive of data.archives || []) {
                    if (!archive.snapshot) continue;
                    const history = tutorialCleanupPreserveStickerImages(archive.snapshot, data.myStickers, stickerIds, names);
                    if (history !== archive.snapshot.history) archivePatches.set(archive.id, { ...archive.snapshot, history });
                }
            }

            const deletedCharacters = removed.get('characters');
            if (deletedCharacters?.size) {
                const personas = (data.myPersonaPresets || []).map(preset => {
                    if (!preset.bindings || !Object.keys(preset.bindings).some(id => deletedCharacters.has(id))) return preset;
                    return { ...preset, bindings: Object.fromEntries(Object.entries(preset.bindings).filter(([id]) => !deletedCharacters.has(id))) };
                });
                if (personas.some((preset, index) => preset !== data.myPersonaPresets[index])) set('myPersonaPresets', personas);
                const forum = data.forumBindings;
                if (forum?.charIds?.some(id => deletedCharacters.has(id))) {
                    set('forumBindings', { ...forum, charIds: forum.charIds.filter(id => !deletedCharacters.has(id)) });
                }
            }

            const books = plan.sections.find(section => section.category === 'worldBooks');
            if (books) {
                const selectedMetadata = new Set(books.items.map(({ row }) => row.book));
                const ids = new Set(books.items.flatMap(({ row }) => row.records.map(record => record.id)));
                remove('worldBooks', ids);
                const metadata = data.worldBookCollections || [];
                if (metadata.some(book => selectedMetadata.has(book))) {
                    set('worldBookCollections', metadata.filter(book => !selectedMetadata.has(book)));
                }
                for (const table of TUTORIAL_CLEANUP_CHAT_TABLES) {
                    for (const chat of data[table]) Object.assign(chat, chatPatches.get(table).get(chat.id));
                }
                const rootFields = new Map([
                    ['styleWorldBookIds', 'nodes'], ['customWorldBookIds', 'journalStyleSettings']
                ]);
                for (const binding of tutorialCleanupWorldBookBindings(data)) {
                    if (binding.parent && removed.get(binding.parent.table)?.has(binding.parent.id)) continue;
                    const fields = {};
                    for (const key of binding.keys) {
                        const values = binding.record[key];
                        if (Array.isArray(values) && values.some(id => ids.has(id))) fields[key] = values.filter(id => !ids.has(id));
                    }
                    if (!Object.keys(fields).length) continue;
                    if (binding.offline && fields.offlineWorldBookIds?.length === 0) fields.offlineWorldBookSelectionExplicit = true;
                    Object.assign(binding.record, fields);
                    if (binding.setting) {
                        set(binding.setting, data[binding.setting]);
                    } else {
                        const { table, id } = binding.parent;
                        const rootField = rootFields.get(binding.keys[0]);
                        const parent = rootField ? data[table].find(chat => chat.id === id) : null;
                        patchChat(table, id, rootField ? { [rootField]: parent[rootField] } : fields);
                    }
                }
            }

            for (const [name, ids] of removed) {
                if (tables.has(name) && ids.size) await dexieDB[name].bulkDelete([...ids]);
            }
            for (const [table, patches] of chatPatches) {
                for (const [id, fields] of patches) await dexieDB[table].update(id, fields);
            }
            for (const [id, snapshot] of archivePatches) await dexieDB.archives.update(id, { snapshot });
            if (settings.size) await dexieDB.globalSettings.bulkPut(Array.from(settings, ([key, value]) => ({ key, value })));
        });
        if (needsReview) return { review: plan };
        for (const [name, ids] of removed) {
            if (tables.has(name)) db[name] = db[name].filter(item => !ids.has(item.id));
        }
        for (const [table, patches] of chatPatches) {
            for (const chat of db[table] || []) Object.assign(chat, patches.get(chat.id));
        }
        for (const archive of db.archives || []) {
            if (archivePatches.has(archive.id)) archive.snapshot = archivePatches.get(archive.id);
        }
        for (const [key, value] of settings) db[key] = value;
        return {
            changed: plan.sections.length > 0,
            message: plan.sections.map(section => section.label + '　已处理 ' + section.summary).join('\n')
                || '所选项目中没有可清理的数据。'
        };
    };
    return queueCategoryCleanupStorage(() => selection.has('worldBooks') ? queueWorldBookStorage(apply) : apply());
}

function tutorialCleanupWalletEdits(wallet, table, chat) {
    if (!wallet) return {};
    const name = table === 'groups' ? chat.name : chat.realName || chat.remarkName;
    const changes = {};
    const update = (key, keep) => {
        const source = wallet[key];
        if (!Array.isArray(source)) return;
        const filtered = source.filter(keep);
        if (filtered.length !== source.length) changes[key] = filtered;
    };
    if (name) update('transactions', item => item?.charName !== name);
    if (table === 'characters') {
        update('familyCards', card => card?.targetCharId !== chat.id);
        update('receivedFamilyCards', card => card?.fromCharId !== chat.id);
    }
    return changes;
}

function tutorialCleanupConversationEdits(table, chat, selected, wallet) {
    const fields = {};
    const labels = [];
    const isGroup = table === 'groups';
    for (const [key, privateLabel, groupLabel] of TUTORIAL_CONVERSATION_CLEANUP) {
        if (!selected.includes(key) || (isGroup && !groupLabel)) continue;
        if (key === 'piggyBank') {
            const edits = tutorialCleanupWalletEdits(wallet, table, chat);
            if (!Object.keys(edits).length) continue;
            Object.assign(wallet, edits);
        } else if (key === 'statusPanel') {
            const panel = chat.statusPanel;
            if (!panel || (!panel.history?.length && !panel.currentStatusRaw && !panel.currentStatusHtml && chat.status === '在线')) continue;
            fields.statusPanel = { ...panel, history: [], currentStatusRaw: '', currentStatusHtml: '' };
            fields.status = '在线';
        } else if (key === 'peekData') {
            if (![chat.peekData, chat.peekArchive, chat.peekContactMemory].some(value => value && Object.keys(value).length)) continue;
            const draft = { ...chat };
            window.PeekMemory?.clearFields(draft, null);
            fields.peekData = {};
            if (draft.peekArchive !== chat.peekArchive) fields.peekArchive = draft.peekArchive;
            if (draft.peekContactMemory !== chat.peekContactMemory) fields.peekContactMemory = draft.peekContactMemory;
        } else {
            if (!Array.isArray(chat[key]) || !chat[key].length) continue;
            fields[key] = [];
        }
        labels.push(isGroup ? groupLabel : privateLabel);
    }
    return { fields, labels };
}

async function clearTutorialCleanupChats(targets, { selected = [], photosOnly = false } = {}) {
    const tableNames = new Set(targets.map(target => target.table));
    const includeWallet = selected.includes('piggyBank');
    if (includeWallet) tableNames.add('globalSettings');
    const savedEdits = [];
    const report = [];
    let wallet;
    let walletChanged = false;
    let bytesRemoved = 0;
    const cleanupTables = [...tableNames].map(name => dexieDB[name]);
    if (selected.includes('callHistory') && dexieDB.callAudio) cleanupTables.push(dexieDB.callAudio);
    await dexieDB.transaction('rw', cleanupTables, async () => {
        if (includeWallet) {
            const current = (await dexieDB.globalSettings.get('piggyBank'))?.value || db.piggyBank;
            if (current) wallet = { ...current };
        }
        for (const { table, id, name } of targets) {
            const chat = await dexieDB[table].get(id);
            if (!chat) continue;
            if (photosOnly) {
                const { bytes, history } = tutorialCleanupPhotoChanges(chat.history, true);
                if (bytes) {
                    await dexieDB[table].update(id, { history });
                    savedEdits.push({ table, id, fields: { history } });
                    bytesRemoved += bytes;
                }
                continue;
            }
            const previousWallet = wallet && { ...wallet };
            const { fields, labels } = tutorialCleanupConversationEdits(table, chat, selected, wallet);
            if (wallet && Object.keys(wallet).some(key => wallet[key] !== previousWallet[key])) walletChanged = true;
            if (!labels.length) continue;
            if (fields.callHistory && dexieDB.callAudio) await dexieDB.callAudio.where('chatId').equals(id).delete();
            if (Object.keys(fields).length) {
                await dexieDB[table].update(id, fields);
                savedEdits.push({ table, id, fields });
            }
            report.push(`${name}（${table === 'groups' ? '群聊' : '角色'}）　${labels.join('、')}`);
        }
        if (walletChanged) await dexieDB.globalSettings.put({ key: 'piggyBank', value: wallet });
    });
    const changedChats = new Map([...tableNames].filter(name => name !== 'globalSettings')
        .map(name => [name, new Map(db[name].map(chat => [chat.id, chat]))]));
    for (const { table, id, fields } of savedEdits) {
        const current = changedChats.get(table).get(id);
        if (current) Object.assign(current, fields);
    }
    if (walletChanged) db.piggyBank = wallet;
    if (photosOnly) {
        return bytesRemoved ? {
            changed: true,
            message: `已清理 ${savedEdits.length} 个会话的本地图片，图片数据约 ${formatTutorialCleanupBytes(bytesRemoved)}。`
        } : { changed: false, message: '所选会话中没有可清理的本地图片。' };
    }
    return { changed: report.length > 0, message: report.join('\n') || '所选会话中没有匹配的数据。' };
}

function tutorialCleanupWorldBookReferences(data) {
    const ids = new Set();
    const paths = new Set();
    const add = values => {
        if (Array.isArray(values)) for (const id of values) ids.add(id);
    };
    const addChat = chat => {
        if (!chat) return;
        add(chat.worldBookIds);
        add(chat.offlineWorldBookIds);
        add(chat.journalWorldBookIds);
        add(chat.journalStyleSettings?.customWorldBookIds);
        add(chat.charTheaterWorldBookIds);
        if (Array.isArray(chat.nodes)) {
            for (const node of chat.nodes) add(node?.customConfig?.styleWorldBookIds);
        }
    };
    for (const chat of [...(data.characters || []), ...(data.groups || [])]) addChat(chat);
    add(data.forumBindings?.worldBookIds);
    add(data.pomodoroSettings?.globalWorldBookIds);
    for (const template of data.nodeTemplates || []) add(template?.customConfig?.styleWorldBookIds);
    for (const key of ['theaterPromptPresets', 'theaterHtmlPromptPresets', 'theaterScenarios', 'theaterHtmlScenarios']) {
        for (const item of data[key] || []) add(item?.worldBookIds);
    }
    return {
        addChat,
        protects(book) {
            if (book.isGlobal || ids.has(book.id)) return true;
            const path = String(book.category || '未分类').trim().replace(/^[\/\\]+|[\/\\]+$/g, '').replace(/\\/g, '/') || '未分类';
            return [...paths].some(parent => path === parent || path.startsWith(parent + '/'));
        }
    };
}

function isTutorialCleanupCandidate(table, record, bookReferences) {
    if (table === 'characters' || table === 'groups') return !record.history || record.history.length === 0;
    if (table === 'worldBooks') return bookReferences.every(references => !references.protects(record));
    return !String(record.data || '').trim() && !String(record.url || '').trim();
}

function getTutorialCleanupCandidates() {
    const references = tutorialCleanupWorldBookReferences(db);
    return TUTORIAL_CANDIDATE_TYPES.flatMap(([table, category, reason]) => (db[table] || [])
        .filter(record => record?.id != null && isTutorialCleanupCandidate(table, record, [references]))
        .map(record => ({
            table, category, reason, id: record.id,
            name: table === 'characters' || table === 'groups'
                ? tutorialCleanupChatName(table, record) : record.name || `未命名${category}`
        })));
}

async function clearTutorialCleanupCandidates(candidates) {
    const selected = new Map();
    for (const item of candidates) {
        if (!selected.has(item.table)) selected.set(item.table, []);
        selected.get(item.table).push(item);
    }
    const deletingWorldBooks = selected.has('worldBooks');
    const tableNames = new Set(selected.keys());
    if (deletingWorldBooks) {
        for (const name of ['characters', 'groups', 'globalSettings']) tableNames.add(name);
    }
    const apply = async () => {
        const removed = new Map();
        const cleanupTables = [...tableNames].map(name => dexieDB[name]);
        if (dexieDB.callAudio && (selected.has('characters') || selected.has('groups'))) cleanupTables.push(dexieDB.callAudio);
        await dexieDB.transaction('rw', cleanupTables, async () => {
            const bookReferences = [];
            if (deletingWorldBooks) {
                const settings = await dexieDB.globalSettings.bulkGet(TUTORIAL_WORLD_BOOK_REFERENCE_SETTINGS);
                const stored = Object.fromEntries(settings.filter(Boolean).map(({ key, value }) => [key, value]));
                const diskReferences = tutorialCleanupWorldBookReferences(stored);
                for (const name of ['characters', 'groups']) {
                    await dexieDB[name].each(diskReferences.addChat);
                }
                bookReferences.push(tutorialCleanupWorldBookReferences(db), diskReferences);
            }
            for (const [name, items] of selected) {
                const records = await dexieDB[name].bulkGet(items.map(item => item.id));
                const localRecords = new Map(db[name].filter(Boolean).map(record => [record.id, record]));
                const ids = [];
                records.forEach((record, index) => {
                    const id = items[index].id;
                    const localRecord = localRecords.get(id);
                    if (record && localRecord && isTutorialCleanupCandidate(name, record, bookReferences)
                        && isTutorialCleanupCandidate(name, localRecord, bookReferences)) ids.push(id);
                });
                if (dexieDB.callAudio && (name === 'characters' || name === 'groups')) {
                    await dexieDB.callAudio.where('chatId').anyOf(ids).delete();
                }
                await dexieDB[name].bulkDelete(ids);
                removed.set(name, new Set(ids));
            }
        });
        const messages = [];
        let count = 0;
        for (const [table, category] of TUTORIAL_CANDIDATE_TYPES) {
            const ids = removed.get(table);
            if (!ids?.size) continue;
            db[table] = db[table].filter(record => !ids.has(record?.id));
            messages.push(`已删除${category} ${ids.size} 项。`);
            count += ids.size;
        }
        if (count < candidates.length) messages.push(`有 ${candidates.length - count} 项已消失或不再符合条件，已跳过。`);
        return { changed: count > 0, message: messages.join('\n') };
    };
    return deletingWorldBooks ? queueWorldBookStorage(apply) : apply();
}


let tutorialCleanupDialog;

function getTutorialCleanupDialog() {
    if (tutorialCleanupDialog) return tutorialCleanupDialog;

    const modes = [
        ['photos', '清理聊天图片', '删除所选会话里的本地图片，保留聊天文字。', renderPhotos],
        ['conversations', '按会话清理', '选择角色或群聊和要清理的数据，保留角色和群聊。', renderConversations],
        ['candidates', '检查可清理数据', '查看没有消息的角色、群聊等候选项，再决定是否删除。', renderCandidates],
        ['categories', '按类别清理', '从世界书、聊天、表情包、收藏、论坛和小剧场中选择要清理的项目。', renderCategories]
    ];
    const dialog = document.createElement('dialog');
    dialog.id = 'tutorial-cleanup-dialog';
    dialog.className = 'settings-dialog tutorial-data-dialog tutorial-cleanup-dialog';
    dialog.setAttribute('aria-labelledby', 'tutorial-cleanup-title');
    dialog.innerHTML = `
        <div class="settings-dialog-frame">
            <header class="settings-dialog-header"><h2 id="tutorial-cleanup-title" tabindex="-1"></h2></header>
            <div class="settings-dialog-body">
                <div class="tutorial-cleanup-menu">
                    ${modes.map(([key, title, description]) => `
                        <button type="button" data-cleanup-mode="${key}">
                            <span><strong>${title}</strong><small>${description}</small></span>
                            <span class="tutorial-cleanup-chevron" aria-hidden="true">›</span>
                        </button>
                    `).join('')}
                </div>
                <div class="tutorial-cleanup-panel" hidden></div>
                <div class="tutorial-cleanup-confirm" hidden></div>
            </div>
            <footer class="settings-dialog-footer">
                <button type="button" class="btn btn-neutral" data-cleanup-back>关闭</button>
                <button type="button" class="btn btn-primary" data-cleanup-action hidden></button>
            </footer>
        </div>
    `;
    document.body.appendChild(dialog);
    const title = dialog.querySelector('h2');
    const menu = dialog.querySelector('.tutorial-cleanup-menu');
    const panel = dialog.querySelector('.tutorial-cleanup-panel');
    const confirmPanel = dialog.querySelector('.tutorial-cleanup-confirm');
    const back = dialog.querySelector('[data-cleanup-back]');
    const action = dialog.querySelector('[data-cleanup-action]');
    let view = 'menu';
    let currentMode;
    let readSelection;
    let pending;
    let running = false;
    let changed = false;
    let categorySelection;
    let editingCategory;
    let applyCategory;

    function choiceGroup(label, choices, bulkSelect = false) {
        const section = document.createElement('fieldset');
        section.className = 'tutorial-cleanup-choices';
        const legend = document.createElement('legend');
        legend.textContent = label;
        section.append(legend);
        if (bulkSelect) {
            const controls = document.createElement('div');
            controls.className = 'tutorial-cleanup-select';
            controls.innerHTML = '<button type="button" data-cleanup-select="all">全选</button><button type="button" data-cleanup-select="none">取消全选</button>';
            section.append(controls);
        }
        for (const { name, detail, value } of choices) {
            const row = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'tutorial-data-check';
            checkbox.value = value;
            const text = document.createElement('span');
            text.textContent = name;
            row.append(checkbox, text);
            if (detail) {
                const meta = document.createElement('small');
                meta.textContent = detail;
                row.append(meta);
            }
            section.append(row);
        }
        panel.append(section);
        return section;
    }

    function note(text, live = false) {
        const element = document.createElement('p');
        element.className = 'tutorial-cleanup-note';
        element.textContent = text;
        if (live) element.setAttribute('role', 'status');
        panel.append(element);
        return element;
    }

    function checked(container) {
        return [...container.querySelectorAll('input:checked:not(:disabled)')].map(input => input.value);
    }

    function chatChoices() {
        return ['characters', 'groups'].flatMap(table => (db[table] || []).map(chat => ({
            table, id: chat.id, name: tutorialCleanupChatName(table, chat), history: chat.history,
            detail: table === 'groups' ? '群聊' : '角色'
        })));
    }

    function renderPhotos() {
        note('只清理所选会话的本地图片。文字、外链图片、头像和相册会保留。');
        const rows = chatChoices().map(chat => ({ ...chat, bytes: tutorialCleanupPhotoChanges(chat.history).bytes }))
            .filter(chat => chat.bytes > 0).sort((a, b) => b.bytes - a.bytes);
        if (!rows.length) {
            note('当前没有包含本地图片的会话。');
            return () => null;
        }
        const list = choiceGroup('选择会话', rows.map((row, value) => ({
            name: row.name, detail: `${row.detail} · ${formatTutorialCleanupBytes(row.bytes)}`, value
        })), true);
        const summary = note('', true);
        return () => {
            const selected = checked(list).map(index => rows[index]);
            const bytes = selected.reduce((total, row) => total + row.bytes, 0);
            const summaryText = selected.length
                ? `已选 ${selected.length} 个会话，图片数据约 ${formatTutorialCleanupBytes(bytes)}。`
                : '请选择要清理图片的会话。';
            if (summary.textContent !== summaryText) summary.textContent = summaryText;
            if (!selected.length) return null;
            return {
                message: summary.textContent + '\n\n' + selected.map(row => `${row.name}（${row.detail}）`).join('\n')
                    + '\n\n所选会话中的本地图片将被删除。',
                run: () => clearTutorialCleanupChats(selected, { photosOnly: true })
            };
        };
    }

    function renderConversations() {
        note('清理所选数据后，角色和群聊本身会保留。');
        const rows = chatChoices();
        if (!rows.length) {
            note('当前没有角色或群聊。');
            return () => null;
        }
        const chats = choiceGroup('选择角色或群聊', rows.map((row, value) => ({
            name: row.name, detail: row.detail, value
        })), true);
        const fields = choiceGroup('选择要清理的数据', TUTORIAL_CONVERSATION_CLEANUP.map(([value, name]) => ({ name, value })), true);
        const fieldInputs = [...fields.querySelectorAll('input')];
        return () => {
            const selected = checked(chats).map(index => rows[index]);
            const hasPrivate = selected.some(chat => chat.table === 'characters');
            const hasGroup = selected.some(chat => chat.table === 'groups');
            fields.hidden = !selected.length;
            TUTORIAL_CONVERSATION_CLEANUP.forEach(([, privateLabel, groupLabel], index) => {
                const input = fieldInputs[index];
                const row = input.closest('label');
                input.disabled = !hasPrivate && !groupLabel;
                row.hidden = input.disabled;
                if (input.disabled) input.checked = false;
                row.lastElementChild.textContent = hasPrivate
                    ? privateLabel + (hasGroup && !groupLabel ? '（仅角色）' : '') : groupLabel || privateLabel;
            });
            const keys = checked(fields);
            if (!selected.length || !keys.length) return null;
            const lines = ['characters', 'groups'].flatMap(table => {
                const names = selected.filter(chat => chat.table === table).map(chat => chat.name);
                const labels = TUTORIAL_CONVERSATION_CLEANUP.flatMap(([key, label, groupLabel]) => {
                    const actualLabel = table === 'groups' ? groupLabel : label;
                    return keys.includes(key) && actualLabel ? [actualLabel] : [];
                });
                return names.length && labels.length ? [`${table === 'groups' ? '群聊' : '角色'}　${names.join('、')}\n${labels.join('、')}`] : [];
            });
            return {
                message: lines.join('\n\n') + '\n\n角色和群聊本身会保留。',
                run: () => clearTutorialCleanupChats(selected, { selected: keys })
            };
        };
    }

    function renderCandidates() {
        note('空会话可能是刚创建或刚清空记录的。请逐项核对，再勾选要删除的数据。');
        const rows = getTutorialCleanupCandidates();
        if (!rows.length) {
            note('未发现符合清理条件的数据。');
            return () => null;
        }
        for (const [table, category, reason] of TUTORIAL_CANDIDATE_TYPES) {
            const choices = rows.flatMap((row, value) => row.table === table ? [{ name: row.name, value, detail: reason }] : []);
            if (choices.length) choiceGroup(`${category}（${choices.length}）`, choices);
        }
        return () => {
            const selected = checked(panel).map(index => rows[index]);
            return selected.length ? {
                message: selected.map(row => `删除${row.category}「${row.name}」`).join('\n'),
                run: () => clearTutorialCleanupCandidates(selected)
            } : null;
        };
    }

    function renderCategoryHome(focusCategory) {
        applyCategory = null;
        panel.replaceChildren();
        show('selection', '按类别清理');
        note('打开类别并选定要处理的项目，最后一起核对。');
        const exportButton = document.createElement('button');
        exportButton.type = 'button';
        exportButton.className = 'tutorial-cleanup-export';
        exportButton.textContent = '分类导出';
        exportButton.setAttribute('aria-haspopup', 'dialog');
        exportButton.addEventListener('click', () => getTutorialDataDialogs().openPartialExport());
        panel.append(exportButton);

        const plan = tutorialCleanupCategoryPlan(categorySelection);
        const navigation = document.createElement('div');
        navigation.className = 'tutorial-cleanup-menu';
        const units = { worldBooks: '本', chat: '个会话', myStickers: '张', favorites: '条', forum: '项', theater: '项' };
        for (const [category, name] of TUTORIAL_CLEANUP_CATEGORIES) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.cleanupCategory = category;
            const content = document.createElement('span');
            const title = document.createElement('strong');
            title.textContent = name;
            const summary = document.createElement('small');
            const section = plan.sections.find(item => item.category === category);
            const available = tutorialCleanupCategoryRows(category).length;
            summary.textContent = section ? '已选 · ' + section.summary
                : available ? '共 ' + available + ' ' + units[category] + ' · 请选择' : '暂无可清理项目';
            button.disabled = !available;
            content.append(title, summary);
            const indicator = document.createElement('span');
            indicator.className = 'tutorial-cleanup-chevron';
            indicator.setAttribute('aria-hidden', 'true');
            indicator.textContent = '›';
            button.append(content, indicator);
            button.addEventListener('click', () => renderCategoryPicker(category, name));
            navigation.append(button);
        }
        panel.append(navigation);
        if (focusCategory) navigation.querySelector('[data-cleanup-category="' + focusCategory + '"]')?.focus();
    }

    function renderCategories() {
        categorySelection = new Map();
        renderCategoryHome();
        return () => {
            const selection = new Map(categorySelection);
            const plan = tutorialCleanupCategoryPlan(selection);
            return plan.sections.length ? {
                selection, plan
            } : null;
        };
    }

    function renderCategoryPicker(category, name) {
        editingCategory = category;
        panel.replaceChildren();
        show('category', '选择' + name);
        const rows = tutorialCleanupCategoryRows(category);
        const byKey = new Map(rows.map(row => [row.key, row]));
        const draft = new Map(Array.from(categorySelection.get(category) || [], ([key, actions]) => [key, new Set(actions)]));
        const filters = new Map(rows.map(row => [row.filterId ?? row.groupId, row.filterName ?? row.group]));
        const tools = document.createElement('div');
        tools.className = 'tutorial-cleanup-filter';
        const search = document.createElement('input');
        search.type = 'search';
        search.placeholder = { worldBooks: '搜索书名', chat: '搜索角色或群聊', myStickers: '搜索表情名称',
            favorites: '搜索内容或备注', forum: '搜索标题、联系人或内容', theater: '搜索剧情或预设' }[category];
        search.setAttribute('aria-label', search.placeholder);
        const filter = document.createElement('select');
        filter.setAttribute('aria-label', category === 'forum' ? '论坛账号' : '筛选分组');
        filter.add(new Option(category === 'forum' ? '所有账号及公共内容' : '全部分组', ''));
        for (const [id, label] of filters) filter.add(new Option(label, JSON.stringify(id)));
        if (category === 'forum' && filters.size > 1 && filters.has(db.forumActiveAccountId || 'main')) {
            filter.value = JSON.stringify(db.forumActiveAccountId || 'main');
        }
        filter.hidden = filters.size < 2;
        tools.append(search, filter);

        const controls = document.createElement('div');
        controls.className = 'tutorial-cleanup-select tutorial-cleanup-picker-controls';
        const button = (text, parent, listener) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.textContent = text;
            element.addEventListener('click', listener);
            parent.append(element);
            return element;
        };
        let selectedOnly = false;
        let visibleRows = rows;
        let shown = 80;
        let syncRows = [];
        const selectAll = button('', controls, () => {
            for (const row of visibleRows.filter(item => item.records)) select(row, true);
            refresh();
        });
        const clear = button('取消全部已选', controls, () => {
            draft.clear();
            if (selectedOnly) renderList();
            else refresh();
        });
        const review = button('查看已选', controls, () => {
            selectedOnly = !selectedOnly;
            review.setAttribute('aria-pressed', String(selectedOnly));
            review.textContent = selectedOnly ? '返回全部' : '查看已选';
            renderList();
        });
        review.setAttribute('aria-pressed', 'false');
        panel.append(tools, controls);
        const summary = note('', true);
        const chatNote = category === 'chat' ? note('勾选会话后，展开会话指定要清理的数据，或批量应用同一个操作。') : null;
        const editLabels = row => [
            ...TUTORIAL_CONVERSATION_CLEANUP.flatMap(([key, label, groupLabel]) =>
                row.table === 'groups' ? (groupLabel ? [[key, groupLabel]] : []) : [[key, label]]),
            ['delete', row.table === 'groups' ? '删除整个群聊' : '删除整个角色']
        ];

        let bulkAction;
        let bulkApply;
        if (chatNote) {
            const chatTools = document.createElement('div');
            chatTools.className = 'tutorial-cleanup-select tutorial-cleanup-chat-tools';
            bulkAction = document.createElement('select');
            bulkAction.setAttribute('aria-label', '给已选会话批量设置操作');
            bulkAction.add(new Option('选择批量操作', ''));
            for (const [key, label, groupLabel] of TUTORIAL_CONVERSATION_CLEANUP) {
                bulkAction.add(new Option(label + (groupLabel ? '' : '（仅角色）'), key));
            }
            bulkAction.add(new Option('删除整个会话', 'delete'));
            chatTools.append(bulkAction);
            bulkApply = button('应用到已选会话', chatTools, () => {
                for (const [key, actions] of draft) {
                    if (editLabels(byKey.get(key)).some(([value]) => value === bulkAction.value)) {
                        setChatAction(actions, bulkAction.value, true);
                    }
                }
                refresh();
            });
            bulkAction.addEventListener('change', refresh);
            panel.append(chatTools);
        }
        const list = document.createElement('div');
        list.className = 'tutorial-cleanup-picker-list';
        panel.append(list);

        function select(row, checked) {
            if (!checked) {
                draft.delete(row.key);
                return;
            }
            if (!draft.has(row.key)) draft.set(row.key, new Set());
        }

        function setChatAction(actions, key, checked) {
            if (checked && key === 'delete') actions.clear();
            if (checked && key !== 'delete') actions.delete('delete');
            if (checked) actions.add(key);
            else actions.delete(key);
        }

        function refresh() {
            const hidden = draft.size - visibleRows.filter(row => draft.has(row.key)).length;
            const count = visibleRows.filter(row => row.records).length;
            const scope = search.value.trim() || filter.value ? '当前结果' : '全部';
            const unit = category === 'worldBooks' ? '本' : category === 'myStickers' ? '张' : '项';
            selectAll.textContent = '选中' + scope + ' ' + count + ' ' + unit;
            selectAll.disabled = !count || selectedOnly;
            clear.disabled = !draft.size;
            review.disabled = !draft.size && !selectedOnly;
            const entryCount = category === 'worldBooks'
                ? ' · ' + [...draft.keys()].reduce((total, key) => total + (byKey.get(key)?.records.length || 0), 0) + ' 条条目'
                : '';
            const unconfigured = category === 'chat' ? [...draft.values()].filter(actions => !actions.size).length : 0;
            summary.textContent = '已选 ' + draft.size + ' ' + unit + entryCount
                + (hidden ? ' · ' + hidden + ' 项不在当前筛选中' : '')
                + (unconfigured ? ' · ' + unconfigured + ' 个会话待设置操作' : '');
            action.textContent = draft.size ? '应用选择（' + draft.size + '）' : '应用选择';
            action.disabled = Boolean(unconfigured);
            if (bulkApply) bulkApply.disabled = !draft.size || !bulkAction.value;
            for (const sync of syncRows) sync();
        }

        function renderList() {
            const filterId = filter.value;
            const query = search.value.trim().toLocaleLowerCase();
            visibleRows = rows.filter(row => (!filterId || JSON.stringify(row.filterId ?? row.groupId) === filterId)
                && (!query || [row.name, row.group, row.detail, row.search].some(value => String(value || '').toLocaleLowerCase().includes(query))));
            const results = selectedOnly ? rows.filter(row => draft.has(row.key)) : visibleRows;
            list.replaceChildren();
            syncRows = [];
            if (!results.length) {
                const empty = document.createElement('p');
                empty.className = 'tutorial-cleanup-note';
                empty.textContent = selectedOnly ? '暂无已选项目。' : '未找到符合条件的项目。';
                list.append(empty);
            }
            const groups = new Map();
            for (const row of results) {
                if (!groups.has(row.groupId)) groups.set(row.groupId, []);
                groups.get(row.groupId).push(row);
            }

            let remaining = shown;
            for (const groupRows of groups.values()) {
                if (remaining <= 0) break;
                const section = document.createElement('fieldset');
                section.className = 'tutorial-cleanup-choices tutorial-cleanup-picker-group';
                const legend = document.createElement('legend');
                legend.textContent = groupRows[0].group + '（' + groupRows.length + '）';
                section.append(legend);
                if (!selectedOnly && groupRows.length > 1 && groupRows.every(row => row.records)) {
                    const group = document.createElement('label');
                    group.className = 'tutorial-cleanup-group-control';
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.className = 'tutorial-data-check';
                    const label = document.createElement('span');
                    label.textContent = (query ? '选中本组结果 ' : '选中本组的 ') + groupRows.length + ' 项';
                    group.append(checkbox, label);
                    checkbox.addEventListener('change', () => {
                        for (const row of groupRows) select(row, checkbox.checked);
                        refresh();
                    });
                    syncRows.push(() => {
                        const count = groupRows.filter(row => draft.has(row.key)).length;
                        checkbox.checked = count === groupRows.length;
                        checkbox.indeterminate = count > 0 && count < groupRows.length;
                    });
                    section.append(group);
                }

                const groupList = document.createElement('div');
                groupList.className = category === 'myStickers' ? 'tutorial-cleanup-sticker-grid' : 'tutorial-cleanup-picker-items';
                for (const row of groupRows.slice(0, remaining)) {
                    const item = document.createElement('div');
                    item.className = 'tutorial-cleanup-picker-item';
                    const label = document.createElement('label');
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.className = 'tutorial-data-check';
                    label.append(checkbox);
                    const hasImage = typeof row.image === 'string' && /^(?:https?:\/\/|data:image\/|blob:)/i.test(row.image);
                    if (hasImage) {
                        const image = document.createElement('img');
                        image.alt = '';
                        image.src = row.image;
                        image.loading = 'lazy';
                        image.referrerPolicy = 'no-referrer';
                        label.append(image);
                    }
                    const content = document.createElement('span');
                    content.textContent = row.name;
                    label.append(content);
                    if (row.detail) {
                        const detail = document.createElement('small');
                        detail.textContent = row.detail;
                        label.append(detail);
                    }
                    checkbox.addEventListener('change', () => {
                        select(row, checkbox.checked);
                        if (selectedOnly && !checkbox.checked) renderList();
                        else {
                            if (category === 'chat' && checkbox.checked) item.querySelector('details').open = true;
                            refresh();
                        }
                    });
                    item.append(label);
                    if (hasImage && category === 'myStickers') {
                        const preview = button('预览', item, () => previewSticker(row));
                        preview.className = 'tutorial-cleanup-sticker-show';
                        preview.setAttribute('aria-label', '预览 ' + row.name);
                    }
                    syncRows.push(() => { checkbox.checked = draft.has(row.key); });

                    if (category === 'chat') {
                        const options = document.createElement('details');
                        const heading = document.createElement('summary');
                        options.append(heading);
                        for (const [key, label] of editLabels(row)) {
                            const option = document.createElement('label');
                            const input = document.createElement('input');
                            input.type = 'checkbox';
                            input.className = 'tutorial-data-check';
                            const name = document.createElement('span');
                            name.textContent = label;
                            option.append(input, name);
                            input.addEventListener('change', () => {
                                setChatAction(draft.get(row.key), key, input.checked);
                                refresh();
                            });
                            syncRows.push(() => { input.checked = Boolean(draft.get(row.key)?.has(key)); });
                            options.append(option);
                        }
                        syncRows.push(() => {
                            const actions = draft.get(row.key);
                            options.hidden = !actions;
                            heading.textContent = actions?.has('delete') ? '整组删除' : actions?.size ? '清理 ' + actions.size + ' 项数据' : '设置清理操作';
                        });
                        item.append(options);
                    }
                    groupList.append(item);
                }
                remaining -= groupRows.length;
                section.append(groupList);
                list.append(section);
            }
            if (shown < results.length) {
                const more = button('显示更多（还有 ' + (results.length - shown) + ' 项）', list, () => {
                    shown += 80;
                    renderList();
                    list.querySelector('[data-cleanup-more]')?.focus();
                });
                more.className = 'tutorial-cleanup-export';
                more.dataset.cleanupMore = '';
            }
            refresh();
        }

        function previewSticker(row) {
            const previous = panel.querySelector('.tutorial-cleanup-sticker-preview');
            previous?.remove();
            const preview = document.createElement('dialog');
            preview.className = 'tutorial-cleanup-sticker-preview';
            preview.setAttribute('aria-label', row.name);
            const image = document.createElement('img');
            image.src = row.image;
            image.alt = row.name;
            image.referrerPolicy = 'no-referrer';
            preview.append(image);
            button('关闭预览', preview, () => preview.close());
            preview.addEventListener('close', () => preview.remove(), { once: true });
            panel.append(preview);
            preview.showModal();
        }

        for (const [input, event] of [[search, 'input'], [filter, 'change']]) {
            input.addEventListener(event, () => {
                shown = 80;
                if (selectedOnly) {
                    selectedOnly = false;
                    review.textContent = '查看已选';
                    review.setAttribute('aria-pressed', 'false');
                }
                renderList();
            });
        }
        applyCategory = () => {
            const planned = new Map(Array.from(draft).filter(([key, actions]) => {
                if (category !== 'chat' || actions.has('delete')) return true;
                const row = byKey.get(key);
                return tutorialCleanupConversationEdits(row.table, row.records[0], [...actions], { ...db.piggyBank }).labels.length;
            }));
            if (planned.size !== draft.size) showToast('没有匹配数据的会话已从本次选择移除。');
            if (planned.size) categorySelection.set(category, planned);
            else categorySelection.delete(category);
            renderCategoryHome(category);
            syncSelection();
        };
        renderList();
        title.focus();
    }

    function showCategoryConfirmation(plan, notice = '') {
        confirmPanel.replaceChildren();
        if (notice) {
            const warning = document.createElement('p');
            warning.className = 'tutorial-cleanup-note';
            warning.setAttribute('role', 'status');
            warning.textContent = notice;
            confirmPanel.append(warning);
        }
        for (const section of plan.sections) {
            const block = document.createElement('section');
            block.className = 'tutorial-cleanup-confirm-section';
            const details = document.createElement('details');
            details.open = section.items.length <= 8;
            const summary = document.createElement('summary');
            summary.textContent = section.label + ' · ' + section.summary;
            details.append(summary);
            const list = document.createElement('ul');
            for (const { row, detail } of section.items) {
                const item = document.createElement('li');
                const title = document.createElement('strong');
                title.textContent = row.name;
                const impact = document.createElement('small');
                impact.textContent = detail;
                item.append(title, impact);
                list.append(item);
            }
            details.append(list);
            block.append(details);
            if (section.category === 'worldBooks') {
                const info = document.createElement('p');
                info.className = 'tutorial-cleanup-note';
                info.textContent = '重新导入可恢复书和条目，会话绑定需重新设置。';
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'tutorial-cleanup-export';
                button.textContent = '导出所选 ' + section.items.length + ' 本';
                button.addEventListener('click', async () => {
                    if (running || button.disabled) return;
                    button.disabled = true;
                    action.disabled = true;
                    try {
                        const entries = section.items.flatMap(({ row }) => row.records);
                        const books = section.items.map(({ row }) => row.book);
                        const groupIds = new Set(books.map(book => book.groupId));
                        await exportWorldBooks(entries, '所选世界书', books, worldBookGroups().filter(group => groupIds.has(group.id)));
                    } catch (error) {
                        console.error('世界书导出失败', error);
                        showToast('导出失败，可以重试。');
                    } finally {
                        button.disabled = false;
                        if (view === 'confirm') action.disabled = false;
                    }
                });
                block.append(button, info);
            }
            confirmPanel.append(block);
        }
        if (plan.sections.length) {
            const note = document.createElement('p');
            note.textContent = '此操作不可撤销。';
            confirmPanel.append(note);
        }
        show('confirm', '确认清理');
        action.disabled = !plan.sections.length;
        if (plan.sections.length === 1 && plan.sections[0].category === 'worldBooks') {
            const { allBooks, items } = plan.sections[0];
            action.textContent = '删除' + (allBooks ? '全部 ' : ' ') + items.length + ' 本世界书';
        }
    }

    function show(screen, heading) {
        view = screen;
        title.textContent = heading;
        menu.hidden = view !== 'menu';
        panel.hidden = view !== 'selection' && view !== 'category';
        confirmPanel.hidden = view !== 'confirm' && view !== 'result';
        back.textContent = view === 'menu' ? '关闭' : view === 'result' ? '完成' : '返回';
        action.hidden = view !== 'selection' && view !== 'category' && view !== 'confirm';
        action.classList.toggle('btn-danger', view === 'confirm');
        action.classList.toggle('btn-primary', view !== 'confirm');
        const deletesRecords = currentMode?.[0] === 'candidates';
        action.textContent = view === 'confirm' ? (deletesRecords ? '确认删除' : '确认清理') : '继续';
        dialog.querySelector('.settings-dialog-body').scrollTop = 0;
    }

    function showMenu() {
        applyCategory = null;
        show('menu', '数据清理');
        panel.replaceChildren();
        confirmPanel.replaceChildren();
        pending = null;
        if (!dialog.open) dialog.showModal();
        menu.querySelector(`[data-cleanup-mode="${currentMode?.[0] || 'photos'}"]`).focus();
    }

    function syncSelection() {
        if (view !== 'selection') return;
        action.disabled = currentMode[0] === 'categories' ? !categorySelection.size : !readSelection();
    }

    function goBack() {
        if (running) return;
        if (view === 'confirm') {
            pending = null;
            show('selection', currentMode[1]);
            syncSelection();
            action.focus();
        } else if (view === 'category') {
            renderCategoryHome(editingCategory);
            syncSelection();
        } else if (view === 'selection') {
            showMenu();
        } else {
            dialog.close();
            if (changed) window.location.reload();
        }
    }

    menu.addEventListener('click', event => {
        const button = event.target.closest('[data-cleanup-mode]');
        if (!button) return;
        currentMode = modes.find(([key]) => key === button.dataset.cleanupMode);
        panel.replaceChildren();
        show('selection', currentMode[1]);
        readSelection = currentMode[3]();
        syncSelection();
        title.focus();
    });
    panel.addEventListener('change', syncSelection);
    panel.addEventListener('click', event => {
        const control = event.target.closest('[data-cleanup-select]');
        if (!control) return;
        for (const input of control.closest('fieldset').querySelectorAll('input:not(:disabled)')) {
            input.checked = control.dataset.cleanupSelect === 'all';
        }
        syncSelection();
    });
    back.addEventListener('click', goBack);
    dialog.addEventListener('cancel', event => {
        if (event.target !== dialog) return;
        event.preventDefault();
        goBack();
    });
    dialog.addEventListener('click', event => {
        if (event.target === dialog && view === 'menu') goBack();
    });
    action.addEventListener('click', async () => {
        if (running || loadingBtn) return;
        if (view === 'category') {
            applyCategory();
            return;
        }
        if (view === 'selection') {
            pending = readSelection();
            if (!pending) return;
            if (pending.plan) showCategoryConfirmation(pending.plan);
            else {
                confirmPanel.textContent = pending.message + '\n\n此操作不可撤销。';
                show('confirm', '确认清理');
            }
            back.focus();
            return;
        }
        if (view !== 'confirm' || !pending) return;
        running = true;
        loadingBtn = true;
        back.disabled = true;
        action.disabled = true;
        action.textContent = '正在清理…';
        try {
            const result = pending.plan ? await clearTutorialCategorySelection(pending.selection, pending.plan) : await pending.run();
            if (result.review) {
                pending.plan = result.review;
                showCategoryConfirmation(pending.plan, pending.plan.sections.length
                    ? '数据已变化，请核对更新后的范围再确认。'
                    : '所选项目已经没有可清理的数据。');
                return;
            }
            changed = result.changed;
            if (changed) window.ChatTokenStats?.changed(null);
            confirmPanel.textContent = result.message;
            show('result', changed ? '清理完成' : '检查完成');
        } catch (error) {
            console.error('数据清理失败', error);
            if (pending.plan) showCategoryConfirmation(pending.plan, '保存清理结果失败。可以返回重新核对，或重试。');
            else confirmPanel.textContent = '保存清理结果失败。可以返回重新核对，或重试。\n\n' + pending.message;
            action.textContent = '重试清理';
        } finally {
            running = false;
            loadingBtn = false;
            back.disabled = false;
            action.disabled = view === 'confirm' && pending?.plan?.sections.length === 0;
            back.focus();
        }
    });

    tutorialCleanupDialog = {
        open() {
            currentMode = null;
            changed = false;
            showMenu();
        }
    };
    return tutorialCleanupDialog;
}

function renderCrashTroubleshooting(container) {
    const inner = document.createElement('details');
    inner.className = 'tutorial-troubleshooting';
    inner.setAttribute('data-crash-panel', '');
    inner.innerHTML = `
        <summary>故障排查</summary>
        <div class="ovo-run-settings">
        <div class="appearance-section-header">
            <h2 class="appearance-section-title"><label for="ios-watch-switch">苹果手机崩溃观察</label></h2>
            <label class="custom-css-switch">
                <input type="checkbox" id="ios-watch-switch" role="switch" aria-describedby="ios-watch-help">
                <span class="custom-css-switch-slider"></span>
            </label>
        </div>
        <p id="ios-watch-help">手动开启后，记录关键操作、页面状态和报错位置。仅在本机保留最近 8 次，每次最多 72 条操作和最近 8 条报错。不记录聊天、书名、正文或密钥。</p>
        <p id="ios-watch-status" role="status"></p>
        <details id="ios-watch-history">
            <summary>查看观察记录与苹果报告</summary>
            <div class="watch-tools">
                <button type="button" data-watch="older">较早</button>
                <span data-watch="position"></span>
                <button type="button" data-watch="newer">较新</button>
                <button type="button" data-watch="refresh">刷新</button>
            </div>
            <p data-watch="notice" hidden></p>
            <div class="watch-card">
                <h3 data-watch="title"></h3>
                <p data-watch="detail"></p>
                <details data-watch="timeline">
                    <summary>按时间查看操作</summary>
                    <pre data-watch="events" tabindex="0"></pre>
                </details>
            </div>
            <details class="watch-guide">
                <summary>怎样找到苹果系统报告？</summary>
                <p>在苹果手机的「设置 → 隐私与安全性 → 分析与改进 → 分析数据」里找接近白屏时间的文件。</p>
                <p>JetsamEvent 是系统回收内存时的报告，WebKit 或 Safari 是苹果网页引擎或浏览器的报告。点开文件，通过分享按钮存到「文件」，再回这里选择。系统不一定会生成报告。</p>
                <p>只在本页读取所选文件，不保存或上传原件。请勿直接分享系统原件。</p>
            </details>
            <input type="file" data-watch="file" hidden>
            <div class="watch-tools">
                <button type="button" data-watch="import">导入苹果系统报告</button>
                <button type="button" data-watch="copy">复制这份记录</button>
            </div>
            <p class="watch-card" data-watch="report" hidden></p>
            <p role="status" data-watch="feedback"></p>
            <textarea readonly rows="6" aria-label="可手动复制的观察记录" data-watch="manual" hidden></textarea>
        </details>
        </div>`;
    container.appendChild(inner);
    const watch = window.OvoCrashWatch;
    const toggle = inner.querySelector('#ios-watch-switch');
    const status = inner.querySelector('#ios-watch-status');
    const history = inner.querySelector('#ios-watch-history');
    const part = name => history.querySelector('[data-watch="' + name + '"]');
    let records = [], index = 0, report = null, text = '';
    function sync() {
        toggle.checked = !!watch?.enabled;
        status.textContent = !watch ? '观察功能加载失败，请重新打开网页。' :
            watch.failed ? '无法保存观察记录，已停止。请检查浏览器存储权限和剩余空间。' :
            toggle.checked ? '正在观察 · 重新打开网页后也会继续。' : '观察已关闭 · 不再记录新操作。';
    }
    function display() {
        const record = records[index];
        const { title, detail, events } = watch.describe(record);
        part('older').disabled = index >= records.length - 1;
        part('newer').disabled = !index;
        part('position').textContent = records.length ? (index + 1) + ' / ' + records.length : '0 / 0';
        const incomplete = records.findIndex(item => item.id !== watch.activeId && !item.end &&
            (item.pending?.length || item.failures || !item.state.background));
        const notice = part('notice');
        notice.hidden = incomplete === -1 || incomplete === index;
        notice.textContent = notice.hidden ? '' : '第 ' + (incomplete + 1) + ' 份记录没有离开信号，可点「' +
            (incomplete > index ? '较早' : '较新') + '」查看。';
        part('title').textContent = title;
        part('detail').textContent = detail;
        part('events').textContent = events;
        part('events').scrollTop = 0;
        part('timeline').hidden = !events;
        const summary = watch.reportSummary(report, record);
        part('report').hidden = !summary;
        part('report').textContent = summary;
        text = [record && title, record && detail, events, summary].filter(Boolean).join('\n\n');
        part('copy').disabled = !text;
        part('manual').hidden = true;
        part('manual').value = '';
        part('feedback').textContent = '';
    }
    function refresh(preferPrevious = false) {
        const id = records[index]?.id;
        records = watch.runs();
        const current = records.findIndex(item => item.id === (preferPrevious ? watch.activeId : id));
        index = preferPrevious ? (current === 0 && records.length > 1 ? 1 : 0) : Math.max(0, current);
        display();
    }
    sync();
    if (!watch) {
        toggle.disabled = history.hidden = true;
        return;
    }
    toggle.onchange = () => {
        watch.setEnabled(toggle.checked);
        sync();
        if (history.open) refresh();
    };
    history.ontoggle = () => { if (history.open) refresh(true); };
    part('older').onclick = () => { index++; display(); };
    part('newer').onclick = () => { index--; display(); };
    part('refresh').onclick = () => { sync(); refresh(); };
    part('import').onclick = () => part('file').click();
    part('file').onchange = async event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        report = null;
        display();
        if (file.size > 8 * 1024 * 1024) {
            part('feedback').textContent = '报告超过 8 兆字节，为避免网页负担过大，未读取。';
            return;
        }
        part('import').disabled = true;
        try {
            report = watch.parseReport(await file.text());
            display();
            part('feedback').textContent = '报告只在本页显示。复制时会附上系统摘要，请核对时间。';
        } catch {
            part('feedback').textContent = '无法识别这份文件，请选择苹果分析数据里的系统回收或崩溃报告。';
        } finally { part('import').disabled = false; }
    };
    part('copy').onclick = async () => {
        try {
            await navigator.clipboard.writeText(text);
            part('feedback').textContent = '已复制当前记录，可以粘贴给开发者。';
        } catch {
            const area = part('manual');
            area.value = text;
            area.hidden = false;
            area.focus();
            area.select();
            part('feedback').textContent = '浏览器不允许直接复制，请长按下方文字复制。';
        }
    };
    inner.addEventListener('ovo-watch-sync', () => { sync(); if (history.open) refresh(); });
}

window.addEventListener('ovo-crash-watch-change', () => {
    document.querySelector('#tutorial-content-area [data-crash-panel]')?.dispatchEvent(new Event('ovo-watch-sync'));
});
