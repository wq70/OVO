(function () {
    function estimateTokens(text) {
        const value = String(text || '');
        const chinese = (value.match(/[\u4e00-\u9fa5]/g) || []).length;
        return Math.ceil(chinese * 1.2 + (value.length - chinese) * 0.4);
    }

    // Keep tools in the viewport and preserve the background's focus and scroll.
    // A nested variable picker only disables the editor beneath it.
    function createPromptDialog(screen, id, title, subtitle, onClose = () => {}) {
        const modal = document.createElement('div');
        modal.id = id;
        modal.className = 'modal-overlay prompt-studio-modal';
        modal.innerHTML = `
            <section class="prompt-studio-dialog" role="dialog" aria-modal="true" aria-labelledby="${id}-title" tabindex="-1">
                <header class="prompt-studio-dialog-head">
                    <div><span></span><h2 id="${id}-title"></h2></div>
                    <button type="button" class="prompt-studio-dialog-close" aria-label="关闭${title}">×</button>
                </header>
                <div class="prompt-studio-dialog-body"></div>
            </section>`;
        const dialog = modal.querySelector('[role="dialog"]');
        const heading = modal.querySelector('h2');
        heading.textContent = title;
        modal.querySelector('header span').textContent = subtitle;
        const body = modal.querySelector('.prompt-studio-dialog-body');
        screen.append(modal);
        let opened = false;
        let inertNodes = [];
        let returnFocus = null;
        function syncViewport() {
            const viewport = window.visualViewport;
            if (!viewport) return;
            modal.style.top = `${viewport.offsetTop}px`;
            modal.style.height = `${viewport.height}px`;
        }
        function close(restoreFocus = true) {
            if (!opened) return;
            opened = false;
            modal.classList.remove('visible');
            inertNodes.forEach(node => { node.inert = false; });
            inertNodes = [];
            window.visualViewport?.removeEventListener('resize', syncViewport);
            window.visualViewport?.removeEventListener('scroll', syncViewport);
            onClose();
            if (restoreFocus && returnFocus?.isConnected && !returnFocus.closest('[inert]')) returnFocus.focus({ preventScroll: true });
        }
        function open(trigger = document.activeElement) {
            if (opened) return;
            opened = true;
            returnFocus = trigger;
            modal.inert = false;
            inertNodes = [...screen.children].filter(node => node !== modal && !node.inert);
            inertNodes.forEach(node => { node.inert = true; });
            modal.style.zIndex = String(10000 + screen.querySelectorAll('.modal-overlay.visible').length);
            modal.classList.add('visible');
            syncViewport();
            window.visualViewport?.addEventListener('resize', syncViewport);
            window.visualViewport?.addEventListener('scroll', syncViewport);
            dialog.focus({ preventScroll: true });
        }
        modal.querySelector('header button').addEventListener('click', () => close());
        modal.addEventListener('click', event => { if (event.target === modal) close(); });
        modal.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
            if (event.key !== 'Tab') return;
            const controls = [...dialog.querySelectorAll('button, input, select, textarea')].filter(node => !node.disabled && node.getClientRects().length);
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first?.focus(); }
        });
        new MutationObserver(() => { if (opened && !modal.classList.contains('visible')) close(); })
            .observe(modal, { attributes: true, attributeFilter: ['class'] });
        return { modal, dialog, body, heading, open, close, isOpen: () => opened };
    }

    function movePromptDrawer(screen, panel, closeButton, title, subtitle, onClose = () => {}) {
        const overlay = createPromptDialog(screen, `${panel.id}-modal`, title, subtitle, () => {
            panel.hidden = true;
            onClose();
        });
        const head = panel.querySelector('.prompt-studio-drawer-head');
        const note = head.querySelector('p');
        if (note) panel.prepend(note);
        head.hidden = true;
        closeButton.className = 'prompt-studio-dialog-close';
        overlay.modal.querySelector('header button').replaceWith(closeButton);
        overlay.body.append(panel);
        closeButton.addEventListener('click', () => overlay.close());
        return { ...overlay, open(trigger) { panel.hidden = false; overlay.open(trigger); } };
    }

    function setupPromptStudioEditor(onChange) {
        const studio = window.PromptStudio;
        const room = db.magicRoom || (db.magicRoom = {});
        const root = document.getElementById('magic-room-prompt-editor');
        if (!studio || !root) return null;
        if (root.dataset.promptStudioReady === 'true') return window.PromptStudioUI || null;
        root.dataset.promptStudioReady = 'true';

        const itemPanel = document.getElementById('prompt-studio-items-panel');
        const sourcePanel = document.getElementById('prompt-studio-source-panel');
        const itemList = document.getElementById('prompt-studio-item-list');
        const status = document.getElementById('prompt-studio-status');
        const sourceTextarea = document.getElementById('magic-room-custom-prompt');
        const variablesDrawer = document.getElementById('prompt-studio-variables');
        const variableList = document.getElementById('prompt-studio-variable-list');
        const previewPanel = document.getElementById('prompt-studio-preview-panel');
        const previewButton = document.getElementById('prompt-studio-preview');
        const previewScope = document.getElementById('prompt-studio-preview-scope');
        const previewTarget = document.getElementById('prompt-studio-preview-target');
        const previewContent = document.getElementById('prompt-studio-preview-content');
        const previewMeta = document.getElementById('prompt-studio-preview-meta');
        const previewWarnings = document.getElementById('prompt-studio-preview-warnings');
        const previewSelections = new Map();
        const modeButtons = [...root.querySelectorAll('[data-prompt-mode]')];

        let { mode, items } = studio.getRoomDraft(room);
        let activeTextarea = null;
        let editing = null;
        let insertAfterId = '';
        const openGroups = new Set();
        const screen = document.getElementById('magic-room-screen');
        const variablesDialog = movePromptDrawer(screen, variablesDrawer, document.getElementById('prompt-studio-close-variables'), '变量库', '系统提示词');
        let returningFromPreview = false;
        const previewDialog = movePromptDrawer(screen, previewPanel, document.getElementById('prompt-studio-close-preview'), '最终提示词预览', '系统提示词', () => {
            if (!history.state?.ovoPromptPreview) return;
            returningFromPreview = true;
            history.back();
        });
        window.addEventListener('popstate', event => {
            returningFromPreview = false;
            if (!event.state?.ovoPromptPreview) previewDialog.close();
        });
        const editorDialog = createPromptDialog(screen, 'prompt-studio-editor-modal', '编辑条目', '系统提示词', () => {
            variablesDialog.close(false);
            editing = null;
            activeTextarea = null;
            editorDialog.body.replaceChildren();
        });
        const footer = document.createElement('footer');
        footer.className = 'prompt-studio-dialog-footer';
        footer.innerHTML = '<p>点「完成」后自动保存。</p><div><button type="button" class="btn btn-secondary" data-editor-cancel>取消</button><button type="button" class="btn btn-primary" data-editor-done>完成</button></div>';
        editorDialog.dialog.append(footer);
        footer.querySelector('[data-editor-cancel]').addEventListener('click', () => editorDialog.close());
        footer.querySelector('[data-editor-done]').addEventListener('click', commitEditor);

        function setMode(nextMode) {
            mode = nextMode === 'source' ? 'source' : 'items';
            modeButtons.forEach(button => {
                const selected = button.dataset.promptMode === mode;
                button.classList.toggle('active', selected);
                button.setAttribute('aria-selected', String(selected));
            });
            itemPanel.hidden = mode !== 'items';
            sourcePanel.hidden = mode !== 'source';
            editorDialog.close();
            variablesDialog.close();
            previewDialog.close();
        }

        function categoryOptions(selected) {
            const fragment = document.createDocumentFragment();
            Object.entries(studio.CATEGORY_LABELS).forEach(([value, label]) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                option.selected = value === selected;
                fragment.appendChild(option);
            });
            return fragment;
        }

        function conditionOptions(selected) {
            const conditions = [
                ['always', '始终生效'], ['characterTime', '已开启角色年龄或时区'], ['onlineRole', '开启纯线上角色'],
                ['weather', '有天气信息'], ['activeNode', '存在当前节点'], ['worldBefore', '世界书·前不为空'],
                ['worldMiddle', '世界书·中不为空'], ['worldAfter', '世界书·后不为空'], ['userContext', '用户设定不为空'],
                ['relationshipContext', '存在关系/手机功能上下文'], ['enhancementContext', '存在提醒/头像/活人运转'],
                ['memory', '共同回忆不为空'], ['statusPanel', '已开启状态栏'], ['bilingual', '已开启双语模式'],
                ['autoFavorite', '已开启角色自主收藏'], ['userFavorites', '角色可感知用户收藏']
            ];
            const fragment = document.createDocumentFragment();
            conditions.forEach(([value, label]) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                option.selected = value === selected;
                fragment.appendChild(option);
            });
            return fragment;
        }

        function createButton(text, className, onClick) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = className;
            button.textContent = text;
            button.addEventListener('click', onClick);
            return button;
        }

        async function confirmAction(message, title) {
            if (typeof customConfirm === 'function') return customConfirm(message, title);
            return false;
        }

        function renderItems() {
            itemList.replaceChildren();
            let group = null;
            let groupCategory = null;
            let groupSize = 0;
            let groupEnabled = 0;
            // Fold consecutive runs only: visual order and cross-category moves
            // must continue to match the exact order used by the prompt compiler.
            items.forEach((entry, index) => {
                if (!group || groupCategory !== entry.category) {
                    groupCategory = entry.category;
                    groupSize = 0;
                    groupEnabled = 0;
                    group = document.createElement('details');
                    group.className = 'prompt-studio-category-group';
                    group.dataset.groupId = entry.id;
                    const summary = document.createElement('summary');
                    const label = document.createElement('span');
                    label.className = 'prompt-studio-category-name';
                    label.textContent = studio.CATEGORY_LABELS[entry.category] || '自定义';
                    const count = document.createElement('span');
                    count.className = 'prompt-studio-category-count';
                    const chevron = document.createElement('span');
                    chevron.className = 'prompt-studio-category-chevron';
                    chevron.setAttribute('aria-hidden', 'true');
                    summary.append(label, count, chevron);
                    group.appendChild(summary);
                    group.open = openGroups.has(entry.id);
                    const currentGroup = group;
                    currentGroup.addEventListener('toggle', () => {
                        // Ignore toggle events queued for a group removed by a render.
                        if (!itemList.contains(currentGroup)) return;
                        if (currentGroup.open) openGroups.add(currentGroup.dataset.groupId);
                        else openGroups.delete(currentGroup.dataset.groupId);
                    });
                    itemList.appendChild(group);
                }
                const card = document.createElement('div');
                card.className = 'prompt-studio-item';
                card.dataset.itemId = entry.id;

                const head = document.createElement('div');
                head.className = 'prompt-studio-item-head';
                const order = document.createElement('div');
                order.className = 'prompt-studio-order';
                const up = createButton('↑', '', () => moveItem(index, -1));
                const down = createButton('↓', '', () => moveItem(index, 1));
                up.setAttribute('aria-label', `上移条目：${entry.name}`);
                down.setAttribute('aria-label', `下移条目：${entry.name}`);
                up.disabled = index === 0;
                down.disabled = index === items.length - 1;
                order.append(up, down);

                const summary = document.createElement('div');
                summary.className = 'prompt-studio-item-summary';
                const name = document.createElement('div');
                name.className = 'prompt-studio-item-name';
                const position = createButton(String(index + 1), 'prompt-studio-position-btn', async () => {
                    const target = await choosePromptItemPosition(entry.name, index, items.length);
                    if (target !== null && items[index] === entry) moveItem(index, target - index);
                });
                position.title = '移到指定位置';
                position.setAttribute('aria-label', `移动条目：${entry.name}（第 ${index + 1} 条）`);
                position.disabled = items.length < 2;
                name.append(position, document.createTextNode(entry.name));
                const meta = document.createElement('div');
                meta.className = 'prompt-studio-item-meta';
                const category = document.createElement('span');
                category.textContent = studio.CATEGORY_LABELS[entry.category] || '自定义';
                const token = document.createElement('span');
                token.textContent = `约 ${estimateTokens(entry.content)} Token`;
                const condition = document.createElement('span');
                condition.textContent = entry.condition === 'always' ? '始终' : '条件生效';
                meta.append(category, token, condition);
                summary.append(name, meta);

                const toggleLabel = document.createElement('label');
                toggleLabel.className = 'kkt-switch prompt-studio-item-toggle';
                const toggle = document.createElement('input');
                toggle.type = 'checkbox';
                toggle.setAttribute('aria-label', `启用条目：${entry.name}`);
                toggle.checked = entry.enabled;
                const slider = document.createElement('span');
                slider.className = 'kkt-slider';
                toggle.addEventListener('change', () => {
                    entry.enabled = toggle.checked;
                    onChange();
                    renderItems();
                });
                toggleLabel.append(toggle, slider);
                const edit = createButton('编辑', 'btn btn-small btn-secondary prompt-studio-edit-btn', () => openEditor(entry, edit));
                edit.setAttribute('aria-label', `编辑条目：${entry.name}`);
                edit.setAttribute('aria-haspopup', 'dialog');
                head.append(order, summary, toggleLabel, edit);
                card.appendChild(head);

                group.appendChild(card);
                groupSize += 1;
                if (entry.enabled) groupEnabled += 1;
                group.querySelector('.prompt-studio-category-count').textContent = `${groupSize} 条 · 已启用 ${groupEnabled}`;
            });
            const enabledCount = items.filter(entry => entry.enabled).length;
            status.textContent = `${items.length} 个条目，已启用 ${enabledCount} 个`;
        }

        function openEditor(entry, trigger) {
            if (editing) return;
            editing = studio.clone(entry);
            insertAfterId = '';
            editorDialog.heading.textContent = items.some(item => item.id === entry.id) ? '编辑条目' : '新增条目';
            renderEditor();
            editorDialog.open(trigger);
        }

        function commitEditor() {
            if (!editing) return;
            if (!editing.name.trim()) {
                showToast('请填写条目名称');
                editorDialog.body.querySelector('input').focus();
                return;
            }
            const entry = studio.clone(editing);
            entry.name = entry.name.trim();
            const index = items.findIndex(item => item.id === entry.id);
            if (index >= 0) items[index] = entry;
            else {
                const sourceIndex = items.findIndex(item => item.id === insertAfterId);
                items.splice(sourceIndex >= 0 ? sourceIndex + 1 : items.length, 0, entry);
            }
            editorDialog.close(false);
            onChange();
            renderItems();
            const card = [...itemList.querySelectorAll('[data-item-id]')].find(node => node.dataset.itemId === entry.id);
            const group = card.closest('details');
            group.open = true;
            openGroups.add(group.dataset.groupId);
            card.scrollIntoView({ block: 'nearest' });
            card.querySelector('.prompt-studio-edit-btn').focus({ preventScroll: true });
        }

        function renderEditor() {
            const entry = editing;
            const editor = document.createElement('div');
            editor.className = 'prompt-studio-dialog-fields';
            function field(title, control, suffix) {
                const wrapper = createField(title);
                control.id = `prompt-studio-edit-${suffix}`;
                control.setAttribute('aria-label', title);
                wrapper.firstElementChild.htmlFor = control.id;
                wrapper.append(control);
                return wrapper;
            }
            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.value = entry.name;
            nameInput.addEventListener('input', () => { entry.name = nameInput.value; });
            const nameField = field('条目名称', nameInput, 'name');
            nameField.classList.add('prompt-studio-dialog-name');

            const categorySelect = document.createElement('select');
            categorySelect.append(categoryOptions(entry.category));
            categorySelect.addEventListener('change', () => { entry.category = categorySelect.value; });
            const conditionSelect = document.createElement('select');
            conditionSelect.append(conditionOptions(entry.condition));
            conditionSelect.addEventListener('change', () => { entry.condition = conditionSelect.value; });

            const textarea = document.createElement('textarea');
            textarea.value = entry.content;
            textarea.placeholder = '在这里编写提示词，可插入变量…';
            textarea.spellcheck = false;
            activeTextarea = textarea;
            const contentField = field('提示词内容', textarea, 'content');
            contentField.classList.add('prompt-studio-dialog-content');
            const toolbar = document.createElement('div');
            toolbar.className = 'prompt-studio-content-toolbar';
            toolbar.append(contentField.firstElementChild, createButton('插入变量', 'btn btn-small btn-secondary', () => {
                activeTextarea = textarea;
                variablesDrawer.querySelector('p').textContent = '点击变量可插入当前条目的光标位置，关闭后继续编辑。';
                variablesDialog.open();
            }));
            contentField.prepend(toolbar);
            const count = document.createElement('div');
            count.className = 'prompt-studio-dialog-token-count';
            const updateCount = () => { count.textContent = `约 ${estimateTokens(entry.content)} Token`; };
            updateCount();
            textarea.addEventListener('input', () => { entry.content = textarea.value; updateCount(); });
            contentField.append(count);

            const actions = document.createElement('div');
            actions.className = 'prompt-studio-editor-actions';
            const defaultEntry = studio.createDefaultItems().find(item => item.id === entry.id);
            if (defaultEntry) actions.append(createButton('恢复本条默认', 'btn btn-small btn-secondary', async () => {
                if (!await confirmAction(`确定恢复“${entry.name}”的默认内容和条件吗？`, '恢复条目') || editing !== entry) return;
                editing = studio.clone(defaultEntry);
                renderEditor();
            }));
            actions.append(createButton('复制条目', 'btn btn-small btn-secondary', () => {
                if (items.some(item => item.id === entry.id)) insertAfterId = entry.id;
                editing = { ...studio.clone(entry), id: studio.uid('prompt-item'), name: `${entry.name} 副本`, protected: false };
                editorDialog.heading.textContent = '新增条目';
                renderEditor();
                editorDialog.body.scrollTop = 0;
                editorDialog.dialog.focus({ preventScroll: true });
            }));
            if (!entry.protected && items.some(item => item.id === entry.id)) actions.append(createButton('删除', 'btn btn-small btn-danger', async () => {
                if (!await confirmAction(`确定删除条目“${entry.name}”吗？`, '删除条目') || editing !== entry) return;
                items = items.filter(item => item.id !== entry.id);
                editorDialog.close(false);
                onChange();
                renderItems();
                document.getElementById('prompt-studio-add-item').focus({ preventScroll: true });
            }));
            editor.append(nameField, field('条目分类', categorySelect, 'category'), field('生效条件', conditionSelect, 'condition'), contentField, actions);
            editorDialog.body.replaceChildren(editor);
        }

        function createField(labelText) {
            const field = document.createElement('div');
            field.className = 'prompt-studio-field';
            const label = document.createElement('label');
            label.textContent = labelText;
            field.appendChild(label);
            return field;
        }

        function moveItem(index, delta) {
            const target = index + delta;
            if (!delta || target < 0 || target >= items.length) return;
            const [entry] = items.splice(index, 1);
            items.splice(target, 0, entry);
            onChange();
            renderItems();
            const moved = itemList.querySelector(`[data-item-id="${CSS.escape(entry.id)}"]`);
            const group = moved.closest('details');
            group.open = true;
            openGroups.add(group.dataset.groupId);
            moved.scrollIntoView({ block: 'nearest' });
        }

        function renderVariables() {
            variableList.replaceChildren();
            studio.VARIABLE_CATALOG.forEach(([, title, variables]) => {
                const group = document.createElement('div');
                group.className = 'prompt-studio-variable-group';
                const heading = document.createElement('div');
                heading.className = 'prompt-studio-variable-title';
                heading.textContent = title;
                const buttons = document.createElement('div');
                buttons.className = 'prompt-studio-variable-buttons';
                variables.forEach(([key, label]) => {
                    const button = createButton(`${label} ${key}`, 'prompt-studio-variable-btn', async () => {
                        if (activeTextarea && document.body.contains(activeTextarea)) { insertVariable(key); return; }
                        try {
                            await navigator.clipboard.writeText(key);
                            showToast('已复制变量');
                        } catch {
                            showToast('复制失败，请在编辑条目中使用「插入变量」');
                        }
                    });
                    button.title = key;
                    buttons.appendChild(button);
                });
                group.append(heading, buttons);
                variableList.appendChild(group);
            });
        }

        function insertVariable(key) {
            if (!activeTextarea || !document.body.contains(activeTextarea)) {
                showToast('请在编辑条目中点击「插入变量」，再选择变量');
                return;
            }
            const start = activeTextarea.selectionStart ?? activeTextarea.value.length;
            const end = activeTextarea.selectionEnd ?? start;
            activeTextarea.setRangeText(key, start, end, 'end');
            activeTextarea.dispatchEvent(new Event('input', { bubbles: true }));
            activeTextarea.focus();
        }

        function previewTargets() {
            return (previewScope.value === 'group' ? db.groups : db.characters) || [];
        }

        function populatePreviewTargets() {
            const isGroup = previewScope.value === 'group';
            const targets = previewTargets().filter(target => target && target.id);
            const previous = previewSelections.get(previewScope.value);
            previewTarget.labels[0].textContent = isGroup ? '群聊' : '角色';
            previewTarget.replaceChildren();
            targets.forEach(target => {
                const option = document.createElement('option');
                option.value = target.id;
                option.textContent = isGroup ? target.name || '未命名群聊' : target.remarkName || target.realName || '未命名角色';
                previewTarget.appendChild(option);
            });
            previewTarget.disabled = !targets.length;
            if (targets.some(target => String(target.id) === previous)) previewTarget.value = previous;
        }

        function getPreviewText(target, scope) {
            if (scope === 'group') {
                return { prompt: generateGroupSystemPrompt(target), label: '群聊通用系统提示词' };
            }

            const activeNode = target.nodes?.find(node => node.id === target.activeNodeId);
            const nodeMode = activeNode?.customConfig?.baseMode ||
                (activeNode?.type === 'offline' || (activeNode?.type === 'spinoff' && activeNode.spinoffMode === 'offline') ? 'offline' : 'online');
            const isOffline = nodeMode === 'offline';
            const options = { preview: true };
            if (scope === 'offline') {
                if (isOffline) {
                    return { prompt: generatePrivateSystemPrompt(target, options), label: `当前线下剧情 · ${activeNode.name || '未命名剧情'}` };
                }

                const example = {
                    id: 'magic-room-offline-example', name: '线下', type: 'offline', readMemory: true,
                    prompt: '[System Directive: 当前已进入线下模式。请根据用户的引导展开剧情。]'
                };
                const character = { ...target, activeNodeId: example.id, nodes: [...(target.nodes || []), example] };
                return { prompt: generatePrivateSystemPrompt(character, options), label: '默认线下示例' };
            }

            const character = isOffline ? { ...target, activeNodeId: null } : target;
            if (db.magicRoom?.customPromptEnabled && mode === 'items') {
                const { prompt, unresolved } = studio.compileItems(character, items, options);
                return { prompt: studio.withStatusRequirement(character, prompt), label: '当前编辑条目', unresolved };
            }
            return { prompt: generatePrivateSystemPrompt(character, options), label: '单聊系统提示词' };
        }

        function renderPreview() {
            const scope = previewScope.value;
            const target = previewTargets().find(entry => entry?.id && String(entry.id) === previewTarget.value);
            previewDialog.body.scrollTop = 0;
            previewWarnings.textContent = '';
            previewContent.hidden = true;
            previewContent.textContent = '';
            if (!target) {
                previewMeta.textContent = scope === 'group' ? '当前没有可预览的群聊。' : '当前没有可预览的角色。';
                return;
            }
            try {
                const { prompt, label, unresolved = [] } = getPreviewText(target, scope);
                previewMeta.textContent = label;
                previewContent.textContent = prompt || '（系统提示词为空）';
                previewContent.hidden = false;
                if (unresolved.length) previewWarnings.textContent = `未识别变量：${unresolved.map(key => `{{${key}}}`).join('、')}`;
            } catch (error) {
                console.error('System prompt preview failed:', error);
                previewMeta.textContent = '暂时无法生成预览。';
            }
        }

        modeButtons.forEach(button => button.addEventListener('click', () => {
            const nextMode = button.dataset.promptMode;
            if (nextMode === mode) return;
            setMode(nextMode);
            onChange();
        }));
        document.getElementById('prompt-studio-add-item').addEventListener('click', () => {
            if (editing) return;
            const entry = { id: studio.uid('prompt-item'), name: '新条目', category: 'custom', content: '', condition: 'always', enabled: true, protected: false };
            openEditor(entry, document.getElementById('prompt-studio-add-item'));
        });
        document.getElementById('prompt-studio-open-variables').addEventListener('click', () => {
            activeTextarea = null;
            variablesDrawer.querySelector('p').textContent = '点击变量可复制；编辑条目时，可用「插入变量」直接插入正文。';
            variablesDialog.open();
        });
        function refreshPreviewTargets() {
            populatePreviewTargets();
            renderPreview();
        }
        previewButton.addEventListener('click', () => {
            if (returningFromPreview || previewDialog.isOpen()) return;
            if (!history.state?.ovoPromptPreview) {
                try {
                    history.pushState({ ...history.state, ovoPromptPreview: true }, '');
                } catch (error) {
                    if (error.name !== 'SecurityError') throw error;
                }
            }
            previewDialog.open(previewButton);
            refreshPreviewTargets();
        });
        previewScope.addEventListener('change', refreshPreviewTargets);
        previewTarget.addEventListener('change', () => {
            previewSelections.set(previewScope.value, previewTarget.value);
            renderPreview();
        });
        document.getElementById('prompt-studio-reset-items').addEventListener('click', async () => {
            if (!await confirmAction('确定恢复全部默认条目吗？当前条目修改会被替换。', '恢复默认条目')) return;
            items = studio.createDefaultItems();
            editorDialog.close();
            onChange();
            renderItems();
        });
        sourceTextarea.addEventListener('input', event => {
            if (!event.isComposing) onChange(true);
        });
        sourceTextarea.addEventListener('compositionend', () => onChange(true));

        const api = {
            getDraft() {
                return { mode, items: studio.clone(items), template: sourceTextarea.value };
            },
            loadPreset(preset) {
                if (!preset) return;
                mode = preset.mode || (Array.isArray(preset.items) && preset.items.length ? 'items' : 'source');
                if (Array.isArray(preset.items) && preset.items.length) {
                    items = studio.normalizeItems(studio.clone(preset.items));
                    if (preset.source === 'sillytavern' && items.length) openGroups.add(items[0].id);
                }
                sourceTextarea.value = preset.template || '';
                editorDialog.close();
                setMode(mode);
                renderItems();
                return onChange();
            }
        };
        window.PromptStudioUI = api;
        renderVariables();
        setMode(mode);
        renderItems();
        return api;
    }

    window.setupPromptStudioEditor = setupPromptStudioEditor;
})();

async function choosePromptItemPosition(name, index, count) {
    const message = `「${name}」要移到第几条？输入 1–${count}。`;
    const value = typeof customPrompt === 'function'
        ? await customPrompt(message, String(index + 1), '移动提示词条目')
        : prompt(message, String(index + 1));
    if (value === null) return null;
    const position = Number(value);
    if (Number.isInteger(position) && position >= 1 && position <= count) return position - 1;
    showToast(`请输入 1–${count} 之间的整数`);
    return null;
}
