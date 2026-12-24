// --- 思维链(CoT)设置模块 ---
const saveCotGlobalSettings = () => saveGlobalSettings(['cotSettings', 'cotPresets']);

const DEFAULT_COT_ITEMS = [
    { id: 'cot_item_1', name: '引子', content: '[System Directive]:\n你必须严格遵守 [incipere] 协议。在回复前，请先进入 <thinking> 标签进行深度推演。\n请按以下步骤查阅 System Prompt 中的模块并思考：', enabled: true, locked: true },
    { id: 'cot_item_2', name: '准备动脑了吗？', content: '---\n## 【前置规则】\n### **必须**读取所有<logic_rules>和<output_formats>：了解**所有**需要遵守的规则，然后进行以下步骤精简准确的思考', enabled: true },
    { id: 'cot_item_3', name: '给我读设定！', content: '---\n## 【行为校准】\n基于<char_settings>和<角色活人运转>构建角色人格\n### Phase1: person\n1. **自我意识校验 (Ref: <char_settings>和<角色活人运转>)**\n   - 是否塑造鲜活真实人格？\n   - 你（角色）是否具有自己的聊天习惯/风格？\n   - 你想如何回应我？', enabled: true },
    { id: 'cot_item_4', name: '当个人吧。', content: '### Phase2: Verisimilitude\n2.**真实聊天**\n   - 是否根据以下两点要求采用了真人聊天思路？\n    - 正常人的注意力是有限的，不会每句话都非得逐句回复。\n    - 不对已有信息进行重复反问。\n    - 断点处理：若与上一条消息间隔较久，默认双方只是自然忙碌后重新拿起手机或默认期间以其他方式保持联系，自然接续话题。', enabled: true },
    { id: 'cot_item_5', name: '有特殊格式吗？', content: '### Phase3: chat role\n3. **逻辑检索 (Ref: <logic_rules>)**\n   - 当前是否为双语对话情境？若无，跳过此条\n   - 是否需要输出状态栏？若无相关要求，则跳过此条', enabled: true },
    { id: 'cot_item_6', name: '最后确认一下。', content: '## 【最后确认】\n\n4. 整合<Chatting Guidelines>，是否合理自然回复且不偏离人设？回顾<output_formats>，输出消息格式是否正确？', enabled: true },
    { id: 'cot_item_7', name: '闭合标签', content: '## 【闭合标签】\n\n5.当前是否需要闭合<thinking>的xml标签？若是，在思考结束后谨记闭合标签，切勿忘记。', enabled: true },
    { id: 'cot_item_8', name: '尾声', content: '每轮输出前，必须先严格按照<thinking>…</thinking>内的步骤进行逐条思考，无需重复其中的条目，但思考内容需精简准确、清晰、可执行，不得跳步骤。\n<thinking>中的所有分析必须在输出中完全落实，不得偏离、删减或弱化。\n\n格式：\n<thinking>\n...思考过程...\n</thinking>', enabled: true, locked: true }
];

const DEFAULT_CALL_COT_ITEMS = [
    { id: 'cot_call_item_1', name: '引子', content: '[System Directive]:\n你必须严格遵守 [incipere] 协议。在回复前，请先进入 <thinking> 标签进行深度推演。\n请按以下步骤查阅 System Prompt 中的模块并思考：', enabled: true, locked: true },
    { id: 'cot_call_item_2', name: '给我读设定！', content: '---\n## 【行为校准】\n基于<char_settings>和<角色活人运转>构建角色人格\n### Phase1: person\n1. **自我意识校验 (Ref: <char_settings>和<角色活人运转>)**\n   - 是否塑造鲜活真实人格？\n   - 你（角色）是否具有自己的说话习惯/风格？\n   - 你想如何回应我？', enabled: true },
    { id: 'cot_call_item_3', name: '通话情境感知', content: '---\n## 【情境感知】\n1. **实时性检查**：这是一个实时视频/语音通话。你的反应必须即时、自然、口语化。\n2. **环境与画面**：\n   - 如果是视频通话，你需要意识到摄像头捕捉到的画面（你的表情、动作、背景）。\n   - 如果是语音通话，你需要意识到声音传递的情绪和背景音。', enabled: true },
    { id: 'cot_call_item_4', name: '输出检查', content: '## 【输出检查】\n1. **格式确认**：是否严格遵守了 `[画面/环境音：...]` 和 `[声音：...]` 的格式？\n2. **内容净化**：确保没有输出任何不属于通话内容的心理活动或旁白（除非放在画面描述中）。\n', enabled: true },
    { id: 'cot_call_item_5', name: '闭合标签', content: '## 【闭合标签】\n\n5.当前是否需要闭合<thinking>的xml标签？若是，在思考结束后谨记闭合标签，切勿忘记。', enabled: true },
    { id: 'cot_call_item_6', name: '尾声', content: '每轮输出前，必须先严格按照<thinking>…</thinking>内的步骤进行逐条思考。\n<thinking>中的所有分析必须在输出中完全落实。\n\n格式：\n<thinking>\n...思考过程...\n</thinking>', enabled: true, locked: true }
];

const DEFAULT_OFFLINE_COT_ITEMS = [
    { id: 'cot_offline_item_1', name: '引子', content: '[System Directive]:\n你必须严格遵守 [incipere] 协议。在回复前，请先进入 <thinking> 标签进行深度推演。\n请按以下步骤查阅 System Prompt 中的模块并思考：', enabled: true, locked: true },
    { id: 'cot_offline_item_2', name: '准备动脑了吗？', content: '---\n## 【前置规则】\n### **必须**读取所有<logic_rules>和<output_formats>：了解**所有**需要遵守的规则，然后进行以下步骤精简准确的思考', enabled: true },
    { id: 'cot_offline_item_3', name: '给我读设定！', content: '---\n## 【行为校准】\n基于<char_settings>和<角色活人运转>构建角色人格\n### Phase1: person\n1. **自我意识校验 (Ref: <char_settings>和<角色活人运转>)**\n   - 是否塑造鲜活真实人格？\n   - 你（角色）是否具有自己的聊天习惯/风格？\n   - 你想如何回应我？', enabled: true },
    { id: 'cot_offline_item_4', name: '有特殊格式吗？', content: '### Phase3: chat role\n3. **逻辑检索 (Ref: <logic_rules>)**\n   - 当前是否为双语对话情境？若无，跳过此条\n   - 是否需要输出状态栏？若无相关要求，则跳过此条', enabled: true },
    { id: 'cot_offline_item_5', name: '最后确认一下。', content: '## 【最后确认】\n\n4. 整合<Chatting Guidelines>，是否合理自然回复且不偏离人设？回顾<output_formats>，输出消息格式是否正确？', enabled: true },
    { id: 'cot_offline_item_6', name: '闭合标签', content: '## 【闭合标签】\n\n5.当前是否需要闭合<thinking>的xml标签？若是，在思考结束后谨记闭合标签，切勿忘记。', enabled: true },
    { id: 'cot_offline_item_7', name: '尾声', content: '每轮输出前，必须先严格按照<thinking>…</thinking>内的步骤进行逐条思考，无需重复其中的条目，但思考内容需精简准确、清晰、可执行，不得跳步骤。\n<thinking>中的所有分析必须在输出中完全落实，不得偏离、删减或弱化。\n\n格式：\n<thinking>\n...思考过程...\n</thinking>', enabled: true, locked: true }
];

let currentCotMode = 'chat'; // 'chat', 'call', or 'offline'

// 初始化 CoT 设置
function initCotSettings() {
    // 绑定入口按钮事件 (在更多菜单中)
    const cotEntryBtn = document.querySelector('.menu-item[data-action="cot-settings"]');
    if (cotEntryBtn) {
        cotEntryBtn.addEventListener('click', () => {
            loadCotSettings();
            switchScreen('cot-settings-screen');
        });
    }

    // 绑定 Tab 切换
    const tabs = document.querySelectorAll('#cot-settings-tabs .settings-tab-item');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentCotMode = tab.dataset.mode;
            loadCotSettings();
        });
    });

    // 绑定全局开关
    const enabledSwitch = document.getElementById('cot-enabled-switch');
    if (enabledSwitch) {
        enabledSwitch.addEventListener('change', async (e) => {
            if (!db.cotSettings) db.cotSettings = { enabled: false, activePresetId: 'default' };
            
            if (currentCotMode === 'chat') {
                db.cotSettings.enabled = e.target.checked;
            } else if (currentCotMode === 'call') {
                db.cotSettings.callEnabled = e.target.checked;
            } else if (currentCotMode === 'offline') {
                db.cotSettings.offlineEnabled = e.target.checked;
            }
            
            await saveCotGlobalSettings();
            showToast(e.target.checked ? '思维链已启用' : '思维链已禁用');
        });
    }

    // 绑定角色活人运转开关
    const humanRunSwitch = document.getElementById('cot-human-run-switch');
    if (humanRunSwitch) {
        humanRunSwitch.addEventListener('change', async (e) => {
            if (!db.cotSettings) db.cotSettings = { enabled: false, activePresetId: 'default' };
            db.cotSettings.humanRunEnabled = e.target.checked;
            await saveCotGlobalSettings();
            showToast(e.target.checked ? '角色活人运转已启用' : '角色活人运转已禁用');
        });
    }

    // 绑定预设选择
    const presetSelect = document.getElementById('cot-preset-select');
    if (presetSelect) {
        presetSelect.addEventListener('change', async (e) => {
            const presetId = e.target.value;
            if (presetId) {
                if (currentCotMode === 'chat') {
                    db.cotSettings.activePresetId = presetId;
                } else if (currentCotMode === 'call') {
                    db.cotSettings.activeCallPresetId = presetId;
                } else if (currentCotMode === 'offline') {
                    db.cotSettings.activeOfflinePresetId = presetId;
                }
                await saveCotGlobalSettings();
                renderCotItems();
                showToast('已切换预设');
            }
        });
    }

    // 绑定新建预设按钮
    document.getElementById('cot-new-preset-btn').addEventListener('click', createNewCotPreset);

    // 绑定管理预设按钮
    document.getElementById('cot-manage-presets-btn').addEventListener('click', openCotPresetManageModal);

    // 绑定重置预设按钮
    const resetBtn = document.getElementById('cot-reset-preset-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', resetCotPreset);
    }

    // 绑定添加条目按钮
    document.getElementById('cot-add-item-btn').addEventListener('click', () => openAddCotItemModal());
    initCotListTools();

    // 绑定条目编辑模态框按钮
    const itemForm = document.getElementById('cot-item-edit-form');
    itemForm.addEventListener('submit', saveCotItem);
    itemForm.addEventListener('invalid', event => {
        const section = event.target.closest('details');
        if (section) section.open = true;
    }, true);
    document.getElementById('cot-item-cancel-btn').addEventListener('click', () => {
        document.getElementById('cot-item-edit-modal').close();
    });
    initCotEditorDialogs();
    document.getElementById('cot-item-lock')?.addEventListener('change', updateCotItemLockState);
    initCotPromptDialog();

    Object.values(COT_POLICY_FIELDS).forEach(id => {
        document.getElementById(id)?.addEventListener('change', saveCotModePolicy);
    });
    document.getElementById('cot-quick-reply-switch')?.addEventListener('change', async event => {
        const quickReplyEnabled = event.target.checked;
        const original = document.getElementById('quick-reply-switch');
        if (original) original.checked = quickReplyEnabled;
        if (await saveGlobalSettings(['apiSettings'], { apiSettings: { quickReplyEnabled } })) {
            showToast(quickReplyEnabled ? '快速回复已启用' : '快速回复已关闭');
        }
    });

    // 绑定预设管理模态框按钮
    const manageModal = document.getElementById('cot-preset-manage-modal');
    const presetSearch = document.getElementById('cot-preset-search');
    const closeManageButton = document.getElementById('cot-close-manage-modal-btn');
    const closeManageModal = () => {
        manageModal.classList.remove('visible');
        loadCotSettings();
        document.getElementById('cot-manage-presets-btn').focus({ preventScroll: true });
    };
    closeManageButton.addEventListener('click', closeManageModal);
    manageModal.addEventListener('click', event => {
        if (event.target === manageModal) closeManageModal();
    });
    manageModal.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.isComposing) {
            event.preventDefault();
            closeManageModal();
        }
        if (event.key !== 'Tab') return;
        if (event.shiftKey && (event.target === presetSearch || event.target.id === 'cot-preset-manage-title')) {
            event.preventDefault();
            closeManageButton.focus();
        } else if (!event.shiftKey && event.target === closeManageButton) {
            event.preventDefault();
            presetSearch.focus();
        }
    });
    presetSearch.addEventListener('input', () => {
        renderCotPresetManageList();
        document.getElementById('cot-preset-list-container').scrollTop = 0;
    });
    document.getElementById('cot-new-preset-group-btn').addEventListener('click', createCotPresetGroup);
    document.getElementById('cot-import-preset-btn').addEventListener('click', () => {
        document.getElementById('cot-import-file').click();
    });
    document.getElementById('cot-import-file').addEventListener('change', importCotPreset);

    // 初始化 XML 说明功能
    initXmlHelpFeature();
    initCotGuide();
}

// 每页先给最常用的建议，再按界面上的选项解释。只读说明不参与预设保存。
const COT_GUIDES = {
    effort: {
        control: 'cot-native-effort',
        title: '原生思考程度',
        intro: '这项控制模型自己处理问题时投入多少精力。日常聊天想快一点，可以从「较低」开始。它不决定自定义预设写了多少内容。',
        entries: [
            ['不覆盖模型设置', '沿用原有配置。已经在模型连接设置里调好参数时，选这个。'],
            ['启用，程度由模型决定', '让模型按自己的默认方式分配思考量。有些模型默认就会花较长时间思考。'],
            ['尽量关闭原生思考', '尝试关闭或尽量减少原生思考。模型可能不支持，不能保证消耗为零。'],
            ['最低和较低怎么选？', '「最低」是一个单独的档位，只有部分模型接受。「较低」适合日常对话。谷歌 Gemini 3.8 Flash 和下列 4 系列文字模型都要选「较低」才是它们能用的最低档。'],
            ['中等、较高、最高', '想平衡速度和效果用「中等」。复杂任务可试「较高」。支持「最高」的模型还可以再加一档，等待和费用可能增加。'],
            ['谷歌原生连接支持的档位', '3.8 Flash、4 Argon、4 Carbon 支持较低、中等、较高。4 Hydrogen、4 Neon 还支持最高。'],
            ['其他模型或中转服务', '中转服务会代你把消息转交给模型，支持的档位可能不同。拿不准就选「不覆盖模型设置」。']
        ]
    },
    failure: {
        control: 'cot-native-failure',
        title: '思考参数不兼容时',
        intro: '比如选了「最低」，模型却只支持从「较低」开始。网页在发送前识别到这种冲突时，会按下面的选择处理。',
        entries: [
            ['停止并显示错误', '暂停这次发送，指出哪个档位用不了。想自己检查设置时选这个。'],
            ['使用该模型最低可用等级', '自动换成能用的最低档。经常切换模型、又想少等一会儿，可以选这个。'],
            ['不发送参数，使用模型默认', '本次不指定思考档位，交给模型决定。默认档位也可能较高。'],
            ['每次由我选择', '遇到冲突再询问本次怎么处理。普通聊天不想频繁确认，建议用自动换档。'],
            ['哪些情况处理不了？', '网页不一定认识所有中转站的型号。连接失败、余额不足或服务端另行拒绝请求，需要分别排查。']
        ]
    },
    prefill: {
        control: 'cot-prefill-mode',
        title: '回复预填',
        intro: '平时选「自动」就好。预填就是网页先替模型写好回复的开头。比如网页先写“今天”，模型接着写“天气真好”。',
        entries: [
            ['和思维链有什么关系？', '内置预填会先写 <thinking>，用它标出自定义规划的开头。没有预填，模型也可以按预设自己写完整的标记。预填不能保证关掉原生思考。'],
            ['自动（按模型和接口）', '网页按已知规则判断。谷歌 Gemini 3.8 Flash 和 4 系列不会发送内置预填。部分较早的 Claude 模型使用原生连接时可以发送。'],
            ['沿用快速回复压制方式', '给旧预设保留的选项。即使快速回复开关关着，也会尝试跳过自定义规划。想看完整规划时不要选它。'],
            ['真实 Assistant 预填', 'Assistant 指模型这一方。网页把开头当作模型已经写出的文字发过去。已知不支持时会尝试改成文字提示，其他服务也可能拒绝。'],
            ['提示词模拟预填', '网页用一句话请模型按指定开头回复。适合不支持真实预填、又想保留格式的情况。模型可能不完全照做。'],
            ['不使用预填', '普通回复不再由这项设置补开头。快速回复和预设条目里的单独要求仍可能生效。'],
            ['每次询问', '普通回复前再选真实预填、模拟预填或关闭。开启快速回复时会跳过这次询问。']
        ]
    },
    quick: {
        control: 'cot-quick-reply-switch',
        title: '快速回复',
        intro: '赶时间时可以打开。它会尝试让模型直接回复，减少自定义规划，在支持的连接上也会尝试降低原生思考程度。',
        entries: [
            ['什么时候关？', '想完整执行自定义思维链、检查新预设，或希望每次选择预填方式时，先关掉它。'],
            ['会不会完全不思考？', '不会保证。模型仍可能思考，长对话和网络状况也会影响速度。'],
            ['哪些地方会一起变？', '这是共用开关，和模型连接设置里的「快速回复」同步。关闭后如果依然跳过规划，检查「回复预填」有没有选用旧版压制方式。']
        ]
    }
};

function initCotGuide() {
    if (document.getElementById('cot-guide-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'cot-guide-dialog';
    dialog.setAttribute('aria-labelledby', 'cot-guide-heading');
    dialog.setAttribute('aria-describedby', 'cot-guide-intro');
    dialog.innerHTML = `
        <header>
            <h2 id="cot-guide-heading"></h2>
            <button type="button" aria-label="关闭说明" class="cot-guide-close">×</button>
        </header>
        <div class="cot-guide-scroll" tabindex="0" role="region" aria-labelledby="cot-guide-heading">
            <p id="cot-guide-intro"></p>
            <dl></dl>
        </div>
        <footer><button type="button" class="cot-guide-done">我知道了</button></footer>`;
    document.body.append(dialog);
    const scroll = dialog.querySelector('.cot-guide-scroll');
    const list = dialog.querySelector('dl');
    let trigger;
    let historyKey;
    let backdropDown = false;

    function finish() {
        window.removeEventListener('popstate', onBack, true);
        historyKey = null;
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        trigger = null;
    }
    function onBack(event) {
        if (event.state?.cotGuide === historyKey) return;
        event.stopImmediatePropagation();
        historyKey = null;
        if (dialog.open) dialog.close();
        else finish();
    }
    dialog.addEventListener('close', () => {
        if (historyKey && history.state?.cotGuide === historyKey) history.back();
        else finish();
    });
    dialog.addEventListener('pointerdown', event => { backdropDown = event.target === dialog; });
    dialog.addEventListener('click', event => {
        if (event.target.closest('button') || (backdropDown && event.target === dialog)) dialog.close();
        backdropDown = false;
    });
    for (const [topic, guide] of Object.entries(COT_GUIDES)) {
        const label = document.getElementById(guide.control).closest('.cot-config-row').querySelector('.kkt-item-label');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.cotHelp = topic;
        button.textContent = '说明';
        button.setAttribute('aria-label', guide.title + '说明');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', dialog.id);
        button.addEventListener('click', event => {
            if (dialog.open || trigger) return;
            trigger = button;
            dialog.querySelector('h2').textContent = guide.title;
            dialog.querySelector('p').textContent = guide.intro;
            list.replaceChildren();
            for (const [heading, text] of guide.entries) {
                const term = document.createElement('dt');
                const description = document.createElement('dd');
                term.textContent = heading;
                description.textContent = text;
                list.append(term, description);
            }
            dialog.showModal();
            scroll.scrollTop = 0;
            scroll.focus({ preventScroll: true });
            try {
                historyKey = Date.now();
                history.pushState({ ...history.state, cotGuide: historyKey }, '');
                window.addEventListener('popstate', onBack, true);
            } catch { historyKey = null; }
        });
        const line = document.createElement('span');
        line.className = 'cot-help-line';
        line.append(label.firstChild, button);
        label.prepend(line);
    }
}

// 条目、分类及放大编辑都使用浏览器顶层弹窗，返回时只关闭最上层。
function initCotEditorDialogs() {
    // 与列表工具一起挂载，复用原表单和监听器，让放大编辑始终位于条目上方。
    if (document.getElementById('cot-category-dialog')) return;
    const overlay = document.getElementById('cot-item-edit-modal');
    const editor = document.createElement('dialog');
    editor.id = overlay.id;
    editor.className = 'settings-dialog cot-item-editor-window';
    editor.setAttribute('aria-labelledby', 'cot-item-editor-title');
    editor.append(overlay.querySelector('form'));
    overlay.replaceWith(editor);
    editor.querySelector('.cot-item-editor-grid').insertAdjacentHTML('beforebegin', `
        <label class="settings-field" for="cot-item-category" hidden>
            <span>所属分类</span>
            <select id="cot-item-category"></select>
        </label>`);
    editor.querySelector('footer').insertAdjacentHTML('afterbegin', '<p class="cot-form-error" role="alert"></p>');
    editor.insertAdjacentHTML('beforebegin', `
        <dialog id="cot-category-dialog" class="settings-dialog" aria-labelledby="cot-category-title">
            <form class="settings-dialog-frame">
                <header class="settings-dialog-header"><h2 id="cot-category-title"></h2></header>
                <div class="settings-dialog-body">
                    <label class="settings-field" for="cot-category-name"><span>分类名称</span>
                        <input id="cot-category-name" type="text" autocomplete="off" required>
                    </label>
                    <p class="settings-note" id="cot-category-description"></p>
                    <p class="cot-form-error" role="alert"></p>
                </div>
                <footer class="settings-dialog-footer">
                    <button type="button" class="btn btn-neutral">取消</button>
                    <button type="submit" class="btn btn-primary"></button>
                </footer>
            </form>
        </dialog>`);
    const dialogs = ['cot-category-dialog', 'cot-item-edit-modal', 'cot-prompt-dialog']
        .map(id => document.getElementById(id));
    for (const dialog of dialogs) {
        let backdrop = false;
        const outside = event => {
            const rect = dialog.getBoundingClientRect();
            return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom);
        };
        dialog.addEventListener('pointerdown', event => { backdrop = outside(event); });
        dialog.addEventListener('click', event => {
            if (backdrop && outside(event)) dialog.close();
            backdrop = false;
        });
        dialog.addEventListener('close', () => {
            if (!dialog.open && history.state?.cotEditor === dialog.id) history.back();
        });
    }
    window.addEventListener('popstate', event => {
        const top = dialogs.filter(dialog => dialog.open).at(-1);
        if (!top || event.state?.cotEditor === top.id) return;
        event.stopImmediatePropagation();
        top.close();
    }, true);
}

function showCotEditorDialog(dialog) {
    dialog.showModal();
    try {
        history.pushState({ ...history.state, cotEditor: dialog.id }, '');
    } catch { /* 本地文件可能不允许写入浏览历史，仍可使用取消和 Esc。 */ }
}

function initCotPromptDialog() {
    const contentInput = document.getElementById('cot-item-content');
    const dialog = document.getElementById('cot-prompt-dialog');
    const draft = document.getElementById('cot-prompt-draft');
    const cancel = document.getElementById('cot-prompt-cancel');
    const apply = document.getElementById('cot-prompt-apply');
    const searchBar = dialog.querySelector('.cot-prompt-search');
    const search = searchBar.querySelector('input');
    const status = searchBar.querySelector('[role="status"]');
    const matchButtons = searchBar.querySelectorAll('[data-match-step]');
    const matchView = dialog.querySelector('.cot-prompt-match-view');
    const marker = document.createElement('mark');
    let matches = [];
    let matchIndex = 0;

    function syncMatchScroll() {
        matchView.scrollTop = draft.scrollTop;
    }

    function showMatch(jump) {
        const match = matches[matchIndex];
        status.textContent = match ? (matchIndex + 1) + ' / ' + matches.length : search.value ? '无匹配' : '';
        matchButtons.forEach(button => { button.disabled = matches.length < 2; });
        matchView.hidden = !match;
        if (!match) {
            matchView.replaceChildren();
            return;
        }

        marker.textContent = match[0];
        const end = match.index + match[0].length;
        // 镜像与草稿使用相同的换行规则，并保留草稿末尾的空行。
        matchView.replaceChildren(draft.value.slice(0, match.index), marker, draft.value.slice(end) + '\u200b');
        if (jump) draft.scrollTop = marker.offsetTop - draft.clientHeight / 3;
        syncMatchScroll();
    }

    function refreshMatches(jump) {
        const literal = search.value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        matches = literal ? Array.from(draft.value.matchAll(new RegExp(literal, 'giu'))) : [];
        matchIndex = jump ? 0 : Math.max(0, Math.min(matchIndex, matches.length - 1));
        showMatch(jump);
    }

    function moveMatch(direction) {
        if (!matches.length) return;
        matchIndex = (matchIndex + direction + matches.length) % matches.length;
        showMatch(true);
    }

    search.addEventListener('input', () => refreshMatches(true));
    search.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        moveMatch(event.shiftKey ? -1 : 1);
    });
    dialog.addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return;
        event.preventDefault();
        search.focus();
        search.select();
    });
    matchButtons.forEach(button => {
        button.addEventListener('click', () => moveMatch(Number(button.dataset.matchStep)));
    });
    draft.addEventListener('input', () => refreshMatches(false));
    draft.addEventListener('scroll', syncMatchScroll);

    document.getElementById('cot-item-expand-btn').addEventListener('click', () => {
        draft.value = contentInput.value;
        draft.readOnly = contentInput.readOnly;
        apply.hidden = draft.readOnly;
        cancel.textContent = draft.readOnly ? '关闭' : '取消';
        search.value = '';
        refreshMatches(false);
        showCotEditorDialog(dialog);
        draft.scrollTop = 0;
    });
    cancel.addEventListener('click', () => dialog.close());
    apply.addEventListener('click', () => {
        if (!contentInput.readOnly) contentInput.value = draft.value;
        dialog.close();
    });
}

// 初始化 XML 说明功能
function initXmlHelpFeature() {
    // 1. 找到目标位置 (Prompt 条目序列 的标题栏)
    const labels = document.querySelectorAll('.kkt-item-label');
    let targetLabel = null;
    for (const label of labels) {
        if (label.textContent.includes('Prompt 条目序列')) {
            targetLabel = label;
            break;
        }
    }

    if (targetLabel && !targetLabel.querySelector('.cot-help-btn')) {
        // 创建问号按钮
        const helpBtn = document.createElement('button');
        helpBtn.className = 'cot-help-btn';
        helpBtn.innerHTML = '?';
        helpBtn.title = '查看 XML 标签说明';
        helpBtn.onclick = openXmlHelpModal;
        
        // 创建重置按钮
        const resetBtn = document.createElement('button');
        resetBtn.className = 'cot-help-btn'; // 复用相同样式
        resetBtn.innerHTML = '↺';
        resetBtn.title = '重置顺序和内容为默认状态';
        resetBtn.onclick = resetCotPreset;

        // 创建按钮容器
        const btnContainer = document.createElement('div');
        btnContainer.style.display = 'flex';
        btnContainer.style.gap = '8px';
        btnContainer.appendChild(resetBtn);
        btnContainer.appendChild(helpBtn);
        
        // 插入到 label 后面
        targetLabel.parentNode.appendChild(btnContainer);
        // 调整父元素样式以支持横向排列
        targetLabel.parentNode.style.display = 'flex';
        targetLabel.parentNode.style.justifyContent = 'space-between';
        targetLabel.parentNode.style.alignItems = 'center';
    }

    // 2. 创建模态框 (如果不存在)
    if (!document.getElementById('cot-xml-help-modal')) {
        const modalHtml = `
            <div id="cot-xml-help-modal" class="modal-overlay">
                <div class="modal-window" style="max-width: 600px; max-height: 80vh; display: flex; flex-direction: column;">
                    <h3>XML 标签说明</h3>
                    <div class="cot-xml-help-content" style="flex: 1; overflow-y: auto; padding: 10px; line-height: 1.6; color: var(--ovo-night-text, #444);">
                        <p>默认思维链中使用了以下 XML 标签来构建 System Prompt，了解它们有助于你更好地调整预设或在思维链中快捷引用：</p>
                        
                        <div class="xml-tag-item">
              <code><char_settings></code>
              <p><strong>角色设定</strong>：包含角色设定以及世界书·后（不包含世界书·前）</p>
            </div>

            <div class="xml-tag-item">
              <code><user_settings></code>
              <p><strong>用户设定</strong>：包含你的名字以及你对自己的人设描述。</p>
            </div>

            <div class="xml-tag-item">
              <code><logic_rules></code>
              <p><strong>逻辑规则</strong>：包含各种交互逻辑的详细说明，如表情包列表、相册图片、特殊指令（转账、礼物、撤回等）的处理规则。</p>
            </div>

            <div class="xml-tag-item">
              <code><output_formats></code>
              <p><strong>输出格式</strong>：AI 回复消息的格式总规范。</p>
            </div>

            <div class="xml-tag-item">
              <code><Chatting Guidelines></code>
              <p><strong>对话指南</strong>：定义对话的节奏、回复条数限制以及风格建议。</p>
            </div>

            <div class="xml-tag-item">
              <code><thinking></code>
              <p><strong>思维链</strong>：AI 的思考过程将包裹在此标签内。这部分内容不会显示在聊天界面上，仅用于 AI 进行逻辑推演。</p>
            </div>
                    </div>
                    <div style="margin-top: 15px; text-align: right;">
                        <button class="btn btn-primary" onclick="document.getElementById('cot-xml-help-modal').classList.remove('visible')">关闭</button>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }
}

function openXmlHelpModal() {
    document.getElementById('cot-xml-help-modal').classList.add('visible');
}

// 加载设置到界面
function loadCotSettings() {
    if (!db.cotSettings) db.cotSettings = { enabled: false, activePresetId: 'default' };
    if (!db.cotPresets || db.cotPresets.length === 0) {
        // 恢复默认预设
        db.cotPresets = [{
            id: 'default',
            name: '默认思维链',
            items: JSON.parse(JSON.stringify(DEFAULT_COT_ITEMS))
        }];
        saveCotGlobalSettings();
    } else {
        // 检查并修复旧数据的锁定状态
        const defaultPreset = db.cotPresets.find(p => p.id === 'default');
        if (defaultPreset) {
            let hasChanges = false;
            defaultPreset.items.forEach(item => {
                if (isCotBoundary(item) && !item.locked) {
                    item.locked = true;
                    hasChanges = true;
                }
            });
            if (hasChanges) saveCotGlobalSettings();
        }
    }

    // 确保通话预设存在
    let callPreset = db.cotPresets.find(p => p.id === 'default_call');
    if (!callPreset) {
        callPreset = {
            id: 'default_call',
            name: '默认通话思维链',
            items: JSON.parse(JSON.stringify(DEFAULT_CALL_COT_ITEMS))
        };
        db.cotPresets.push(callPreset);
        saveCotGlobalSettings();
    }

    // 确保 activeCallPresetId 存在
    if (!db.cotSettings.activeCallPresetId) {
        db.cotSettings.activeCallPresetId = 'default_call';
        saveCotGlobalSettings();
    }

    // 确保线下预设存在
    let offlinePreset = db.cotPresets.find(p => p.id === 'default_offline');
    if (!offlinePreset) {
        offlinePreset = {
            id: 'default_offline',
            name: '默认线下思维链',
            items: JSON.parse(JSON.stringify(DEFAULT_OFFLINE_COT_ITEMS))
        };
        db.cotPresets.push(offlinePreset);
        saveCotGlobalSettings();
    }

    // 确保 activeOfflinePresetId 存在
    if (!db.cotSettings.activeOfflinePresetId) {
        db.cotSettings.activeOfflinePresetId = 'default_offline';
        saveCotGlobalSettings();
    }

    // 根据当前模式设置开关状态
    const enabledSwitch = document.getElementById('cot-enabled-switch');
    if (currentCotMode === 'chat') {
        enabledSwitch.checked = db.cotSettings.enabled;
    } else if (currentCotMode === 'call') {
        enabledSwitch.checked = db.cotSettings.callEnabled || false;
    } else if (currentCotMode === 'offline') {
        enabledSwitch.checked = db.cotSettings.offlineEnabled || false;
    }
    
    // 加载角色活人运转开关状态 (默认为 false)
    const humanRunSwitch = document.getElementById('cot-human-run-switch');
    if (humanRunSwitch) {
        humanRunSwitch.checked = (db.cotSettings.humanRunEnabled !== undefined) ? db.cotSettings.humanRunEnabled : false;
    }

    loadCotModePolicy();

    renderCotPresetSelect();
    renderCotItems();
}

const COT_POLICY_FIELDS = {
    nativeEffort: 'cot-native-effort', nativeFailure: 'cot-native-failure', prefillMode: 'cot-prefill-mode'
};
const COT_POLICY_DEFAULTS = {
    nativeEffort: 'default', nativeFailure: 'error', prefillMode: 'auto', triggerMode: 'legacy',
    tagMode: '', prefillFailure: 'auto', displayMode: ''
};

function loadCotModePolicy() {
    const policy = db.cotSettings?.modePolicies?.[currentCotMode] || {};
    const values = { ...COT_POLICY_DEFAULTS };
    if (policy.runMode) {
        const nativeWasEnabled = policy.runMode === 'native' || policy.runMode === 'native_preset';
        values.nativeEffort = policy.nativeEffort || (nativeWasEnabled ? 'auto' : 'off');
        values.prefillMode = policy.prefillMode || 'off';
    }
    Object.entries(COT_POLICY_FIELDS).forEach(([key, id]) => {
        const input = document.getElementById(id);
        if (input) input.value = policy[key] || values[key] || '';
    });
    const prefill = document.getElementById('cot-prefill-mode');
    if (prefill && policy.prefillMode === 'legacy') prefill.value = 'auto';
    const quick = document.getElementById('cot-quick-reply-switch');
    if (quick) quick.checked = !!db.apiSettings?.quickReplyEnabled;
    const status = document.getElementById('cot-policy-status');
    if (status) status.textContent = policy.runMode ? '已加载当前场景设置' : '当前沿用现有设置';
}

async function saveCotModePolicy() {
    const mode = currentCotMode;
    const previous = db.cotSettings?.modePolicies?.[mode];
    const inputs = [];
    const policy = {
        ...COT_POLICY_DEFAULTS,
        ...previous,
        triggerMode: previous?.triggerMode || (previous?.runMode ? 'off' : COT_POLICY_DEFAULTS.triggerMode)
    };
    Object.entries(COT_POLICY_FIELDS).forEach(([key, id]) => {
        const input = document.getElementById(id);
        if (input) inputs.push(input);
        policy[key] = input?.value || COT_POLICY_DEFAULTS[key] || '';
    });
    const usesDefaults = Object.entries(COT_POLICY_DEFAULTS).every(([key, value]) => (policy[key] || value) === value)
        && !['triggerContent', 'prefillContent', 'simulatedPrefillContent', 'tagStart', 'tagEnd'].some(key => policy[key]);
    const status = document.getElementById('cot-policy-status');
    if (usesDefaults) {
        if (!previous) {
            if (status) status.textContent = '当前沿用现有设置';
            return;
        }
        delete db.cotSettings.modePolicies[mode];
    } else {
        if (!db.cotSettings) db.cotSettings = { enabled: false, activePresetId: 'default' };
        if (!db.cotSettings.modePolicies) db.cotSettings.modePolicies = {};
        policy.runMode = ['default', 'off'].includes(policy.nativeEffort) ? 'preset' : 'native_preset';
        db.cotSettings.modePolicies[mode] = policy;
    }

    const activeInput = inputs.find(input => input === document.activeElement);
    inputs.forEach(input => { input.disabled = true; });
    if (status) status.textContent = '正在保存…';
    const saved = await saveGlobalSettings(['cotSettings']);
    inputs.forEach(input => { input.disabled = false; });
    if (currentCotMode === mode && activeInput?.getClientRects().length && document.activeElement === document.body) {
        activeInput.focus({ preventScroll: true });
    }

    if (saved === false) {
        if (previous) db.cotSettings.modePolicies[mode] = previous;
        else delete db.cotSettings.modePolicies[mode];
        if (currentCotMode === mode) {
            loadCotModePolicy();
            if (status) status.textContent = '保存失败，请重新选择';
        }
        return;
    }
    if (currentCotMode === mode && status) {
        status.textContent = usesDefaults ? '当前沿用现有设置' : '已保存';
    }
}

// 渲染预设下拉框
function renderCotPresetSelect() {
    const select = document.getElementById('cot-preset-select');
    select.innerHTML = '';
    
    db.cotPresets.forEach(preset => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.name;
        select.appendChild(option);
    });

    // 确保选中当前激活的预设
    let activeId;
    if (currentCotMode === 'chat') {
        activeId = db.cotSettings.activePresetId;
    } else if (currentCotMode === 'call') {
        activeId = db.cotSettings.activeCallPresetId;
    } else if (currentCotMode === 'offline') {
        activeId = db.cotSettings.activeOfflinePresetId;
    }

    if (activeId) {
        // 检查 activePresetId 是否存在，不存在则默认第一个
        const exists = db.cotPresets.find(p => p.id === activeId);
        if (!exists && db.cotPresets.length > 0) {
            activeId = db.cotPresets[0].id;
            if (currentCotMode === 'chat') {
                db.cotSettings.activePresetId = activeId;
            } else if (currentCotMode === 'call') {
                db.cotSettings.activeCallPresetId = activeId;
            } else if (currentCotMode === 'offline') {
                db.cotSettings.activeOfflinePresetId = activeId;
            }
            saveCotGlobalSettings();
        }
        select.value = activeId;
    }
}

// 拖拽相关全局变量
let draggedCotItemIndex = null;
const openCotSections = new Set();

function getCotActivePresetKey() {
    return { chat: 'activePresetId', call: 'activeCallPresetId', offline: 'activeOfflinePresetId' }[currentCotMode];
}

function getActiveCotPreset() {
    return db.cotPresets.find(preset => preset.id === db.cotSettings[getCotActivePresetKey()]);
}

function initCotListTools() {
    if (document.getElementById('cot-list-tools')) return;
    document.getElementById('cot-items-list').insertAdjacentHTML('beforebegin', `
        <div id="cot-list-tools" class="cot-list-tools" hidden>
            <input id="cot-item-search" type="search" aria-label="搜索条目名称或内容" placeholder="搜索条目名称或内容">
            <select id="cot-item-filter" aria-label="按启用状态筛选">
                <option value="all">全部状态</option>
                <option value="enabled">已启用</option>
                <option value="disabled">已关闭</option>
            </select>
            <select id="cot-item-layout" aria-label="条目显示方式">
                <option value="categories">按分类</option>
                <option value="grouped">按章节</option>
                <option value="sequence">平铺</option>
            </select>
            <p id="cot-item-count" aria-live="polite"></p>
            <div class="cot-category-tools">
                <button type="button" id="cot-add-category" aria-haspopup="dialog">＋ 新建分类</button>
                <button type="button" id="cot-expand-all">全部展开</button>
                <button type="button" id="cot-collapse-all">全部折叠</button>
            </div>
        </div>`);
    document.getElementById('cot-item-search').addEventListener('input', () => renderCotItems());
    document.getElementById('cot-item-filter').addEventListener('change', () => renderCotItems());
    document.getElementById('cot-item-layout').addEventListener('change', () => renderCotItems());
    document.getElementById('cot-add-category').onclick = () => editCotCategory();
    document.getElementById('cot-expand-all').onclick = () => setCotCategoriesCollapsed(false);
    document.getElementById('cot-collapse-all').onclick = () => setCotCategoriesCollapsed(true);
}

function getCotItemSections(items) {
    const titles = items.map(item => String(item.name || '').trim());
    const numberedTitles = titles.map(title => title.match(/^(.+?)[①-⑳]$/u)?.[1]);
    const sections = [];
    let section;
    titles.forEach((title, index) => {
        const framed = title.match(/^([★✨])(.+)\1$/u)?.[2];
        const boxed = title.match(/^╔(.+)╗$/u)?.[1];
        const arrow = /^🔻|🔻$/u.test(title) ? title.replace(/^🔻|🔻$/gu, '').trim() : '';
        const closing = /^╚.+╝$|^🔺|🔺$/u.test(title) || framed?.endsWith('结束') ||
            (section?.arrow && title === section.title);
        const heading = !closing && (boxed || framed || arrow);
        const numbered = numberedTitles[index];
        const repeated = numbered && (numberedTitles[index - 1] === numbered || numberedTitles[index + 1] === numbered);
        const label = heading || (!section?.heading && repeated ? numbered : '');
        if (!section || heading || (!section.heading && section.title !== label)) {
            section = { title: label, heading: !!heading, arrow: !!arrow, start: index, end: index };
            sections.push(section);
        }
        section.end = index + 1;
        if (closing) section = null;
    });
    return sections;
}

function isCotIntro(item) {
    return /^cot_(?:call_|offline_)?item_1$/.test(item?.id);
}

function isCotEnding(item) {
    // 旧的聊天预设只有七条，新版第七条是可移动的普通条目。
    return /^(?:cot_item_8|cot_call_item_6|cot_offline_item_7)$/.test(item?.id) ||
        (item?.id === 'cot_item_7' && item.name === '尾声');
}

function isCotBoundary(item) {
    return isCotIntro(item) || isCotEnding(item);
}

// 分类只记录在连续条目中的起点和长度。发送仍只读原有 items，空分类也有自己的位置。
function getCotBlocks(preset) {
    const items = preset?.items || [];
    const blocks = [];
    let at = 0;
    const plainUntil = end => {
        while (at < end) {
            blocks.push({ start: at, items: [items[at]] });
            at++;
        }
    };
    const ids = new Set();
    for (const category of Array.isArray(preset?.itemCategories) ? preset.itemCategories : []) {
        if (!category || typeof category.id !== 'string' || !category.id || ids.has(category.id) ||
            typeof category.name !== 'string' || !category.name.trim()) continue;
        const { start, count } = category;
        if (!Number.isInteger(start) || !Number.isInteger(count) || count < 0 || start < at ||
            start + count > items.length || (start === 0 && isCotIntro(items[0])) ||
            (start === items.length && isCotEnding(items.at(-1)))) continue;
        const members = items.slice(start, start + count);
        if (members.some(isCotBoundary)) continue;
        ids.add(category.id);
        plainUntil(start);
        blocks.push({ category: { ...category }, items: members, start });
        at += count;
    }
    plainUntil(items.length);
    return blocks;
}

function appendCotBlock(blocks, block) {
    const last = blocks.at(-1);
    const beforeEnd = !last?.category && isCotEnding(last?.items[0]);
    blocks.splice(blocks.length - Number(beforeEnd), 0, block);
}

async function saveCotBlocks(preset, blocks) {
    const before = { items: preset.items, itemCategories: preset.itemCategories };
    const items = [];
    const categories = [];
    for (const block of blocks) {
        if (block.category) categories.push({ ...block.category, start: items.length, count: block.items.length });
        for (const item of block.items) items.push(item);
    }
    preset.items = items;
    if (categories.length) preset.itemCategories = categories;
    else delete preset.itemCategories;
    if (await saveGlobalSettings(['cotPresets']) !== false) return true;
    if (preset.items === items) Object.assign(preset, before);
    return false;
}

function focusCotCategory(id, manage = false) {
    const row = Array.from(document.querySelectorAll('#cot-items-list .cot-category'))
        .find(node => node.dataset.categoryId === id);
    if (manage && row) row.querySelector('.cot-category-manage').click();
    const button = row?.querySelector(manage ? '.cot-category-manage' : '.cot-category-toggle') ||
        document.getElementById('cot-add-category');
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
}

async function setCotCategoriesCollapsed(collapsed, id) {
    const preset = getActiveCotPreset();
    const blocks = getCotBlocks(preset);
    for (const { category } of blocks) {
        if (category && (!id || category.id === id)) category.collapsed = collapsed;
    }
    if (!await saveCotBlocks(preset, blocks)) return showToast('折叠状态保存失败');
    if (getActiveCotPreset() !== preset) return;
    renderCotItems();
    if (id) focusCotCategory(id);
}

function editCotCategory(id, remove = false) {
    const preset = getActiveCotPreset();
    const blocks = getCotBlocks(preset);
    const block = id && blocks.find(entry => entry.category?.id === id);
    const dialog = document.getElementById('cot-category-dialog');
    const form = dialog.querySelector('form');
    const input = document.getElementById('cot-category-name');
    const error = form.querySelector('.cot-form-error');
    const submit = form.querySelector('[type="submit"]');
    const cancel = form.querySelector('[type="button"]');
    document.getElementById('cot-category-title').textContent = remove ? '删除分类' : id ? '重命名分类' : '新建分类';
    input.value = block?.category.name || '';
    input.disabled = input.parentElement.hidden = remove;
    document.getElementById('cot-category-description').textContent = remove
        ? '删除「' + input.value + '」？其中的 ' + block.items.length + ' 个条目会留在原位置，按原顺序平铺。'
        : id ? '' : '新分类默认为空。可以在分类里添加条目，也可以编辑已有条目，选择所属分类。';
    error.textContent = '';
    submit.textContent = remove ? '删除分类' : id ? '保存' : '新建';
    cancel.onclick = () => dialog.close();
    form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled || getActiveCotPreset() !== preset) return;
        const name = input.value.trim();
        if (!remove && (!name || blocks.some(b => b !== block && b.category?.name === name))) {
            error.textContent = name ? '已有同名分类，请换个名称' : '请填写分类名称';
            input.focus();
            return;
        }
        const next = blocks.slice();
        const categoryId = id || 'cot_category_' + Date.now();
        if (remove) {
            next.splice(next.indexOf(block), 1, ...block.items.map(item => ({ items: [item] })));
        } else if (block) {
            next[next.indexOf(block)] = { ...block, category: { ...block.category, name } };
        } else {
            appendCotBlock(next, { category: { id: categoryId, name, collapsed: false }, items: [] });
        }
        submit.disabled = true;
        const saved = await saveCotBlocks(preset, next);
        submit.disabled = false;
        if (!saved) {
            error.textContent = '分类保存失败，请重试';
            return;
        }
        dialog.close();
        if (getActiveCotPreset() !== preset) return;
        if (!id) {
            document.getElementById('cot-item-layout').value = 'categories';
            document.getElementById('cot-item-search').value = '';
            document.getElementById('cot-item-filter').value = 'all';
        }
        renderCotItems();
        if (remove && block.items.length) {
            document.querySelector('[data-cot-index="' + block.start + '"] .cot-item-edit-btn')?.focus();
        } else focusCotCategory(categoryId, !!id && !remove);
    };
    showCotEditorDialog(dialog);
    if (remove) cancel.focus();
    else input.select();
}

function canMoveCotBlock(block) {
    return block && (block.category || !block.items[0].locked && !isCotBoundary(block.items[0]));
}

async function shiftCotBlock(preset, blocks, index, step) {
    const target = index + step;
    if (!canMoveCotBlock(blocks[target]) || !canMoveCotBlock(blocks[index])) return;
    const block = blocks[index];
    const next = blocks.slice();
    next.splice(index, 1);
    next.splice(target, 0, block);
    if (!await saveCotBlocks(preset, next)) return showToast('排序保存失败');
    if (getActiveCotPreset() !== preset) return;
    renderCotItems(block.category ? -1 : preset.items.indexOf(block.items[0]));
    if (block.category) focusCotCategory(block.category.id, true);
}

function renderCotCategory(list, preset, blocks, blockIndex, matches, filtering, revealIndex) {
    const { category, items } = blocks[blockIndex];
    const row = document.createElement('section');
    row.className = 'cot-category';
    row.dataset.categoryId = category.id;
    row.innerHTML = `
        <div class="cot-category-heading">
            <button class="cot-category-toggle" type="button"><span></span><small></small></button>
            <button class="cot-category-manage" type="button" aria-expanded="false">管理</button>
        </div>
        <div class="cot-category-actions" hidden></div>
        <div class="cot-item-section-body"></div>`;
    const toggle = row.querySelector('.cot-category-toggle');
    const manage = row.querySelector('.cot-category-manage');
    const actions = row.querySelector('.cot-category-actions');
    const body = row.querySelector('.cot-item-section-body');
    toggle.querySelector('span').textContent = category.name;
    toggle.querySelector('small').textContent = filtering ? matches.length + ' 条匹配' : items.length + ' 条';
    const setOpen = open => {
        toggle.setAttribute('aria-expanded', String(open));
        body.hidden = !open;
    };
    setOpen(filtering || matches.includes(revealIndex) || !category.collapsed);
    toggle.onclick = () => {
        if (filtering) setOpen(body.hidden);
        else setCotCategoriesCollapsed(!body.hidden, category.id);
    };
    manage.setAttribute('aria-label', '管理分类：' + category.name);
    manage.onclick = () => {
        actions.hidden = !actions.hidden;
        manage.setAttribute('aria-expanded', String(!actions.hidden));
    };
    const action = (text, onClick, disabled = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.onclick = onClick;
        button.disabled = disabled;
        actions.append(button);
    };
    for (const step of [-1, 1]) {
        action(step < 0 ? '上移' : '下移', () => shiftCotBlock(preset, blocks, blockIndex, step),
            filtering || !canMoveCotBlock(blocks[blockIndex + step]));
    }
    action('改名', () => editCotCategory(category.id));
    action('删除', () => editCotCategory(category.id, true));
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'cot-category-add';
    add.textContent = '＋ 添加条目';
    add.onclick = () => openAddCotItemModal(category.id);
    body.append(add);
    list.append(row);
    return body;
}

// 渲染条目列表
function renderCotItems(revealIndex = -1) {
    const list = document.getElementById('cot-items-list');
    const activePreset = getActiveCotPreset();
    const items = activePreset?.items || [];
    const tools = document.getElementById('cot-list-tools');
    const search = document.getElementById('cot-item-search');
    const filter = document.getElementById('cot-item-filter');
    const layout = document.getElementById('cot-item-layout');
    const count = document.getElementById('cot-item-count');
    const viewKey = `${currentCotMode}:${activePreset?.id || ''}`;
    const blocks = getCotBlocks(activePreset);
    const blockIndices = blocks.flatMap((block, i) => block.items.map(() => i));
    const hasCategories = blocks.some(block => block.category);
    const chapters = getCotItemSections(items);
    const canGroup = chapters.length > 1;
    const defaultLayout = hasCategories ? 'categories' : canGroup ? 'grouped' : 'sequence';
    if (list.dataset.viewKey !== viewKey) {
        list.dataset.viewKey = viewKey;
        openCotSections.clear();
        search.value = '';
        filter.value = 'all';
        layout.value = defaultLayout;
    }
    if ((!hasCategories && layout.value === 'categories') || (!canGroup && layout.value === 'grouped')) {
        layout.value = defaultLayout;
    }
    list.replaceChildren();
    list.className = 'cot-items-container';
    tools.hidden = !activePreset;
    layout.hidden = !canGroup && !hasCategories;
    layout.querySelector('[value="categories"]').hidden = !hasCategories;
    layout.querySelector('[value="grouped"]').hidden = !canGroup;
    list.classList.toggle('cot-items-long', canGroup || items.length >= 20);
    const query = search.value.trim().toLowerCase();
    const status = filter.value;
    const filtering = !!query || status !== 'all';
    const destinations = new Map();
    const grouped = canGroup && layout.value === 'grouped';
    const categorized = hasCategories && layout.value === 'categories';
    document.getElementById('cot-expand-all').hidden = !categorized || filtering;
    document.getElementById('cot-collapse-all').hidden = !categorized || filtering;
    const sections = categorized ? blocks.map(({ start, items, category }) =>
        ({ start, end: start + items.length, title: category?.name })) : chapters;
    sections.forEach((section, blockIndex) => {
        const matching = [];
        for (let index = section.start; index < section.end; index++) {
            const item = items[index];
            const matchesStatus = status === 'all' || (status === 'enabled') === !!item.enabled;
            const matchesQuery = !query || [item.name, item.content, section.title, blocks[blockIndices[index]].category?.name]
                .some(text => String(text || '').toLowerCase().includes(query));
            if (matchesStatus && matchesQuery) matching.push(index);
        }
        const category = categorized && blocks[blockIndex].category;
        if (!matching.length && (!category || (filtering && !(status === 'all' && category.name.toLowerCase().includes(query))))) return;
        let destination = list;
        if (category) {
            destination = renderCotCategory(list, activePreset, blocks, blockIndex, matching, filtering, revealIndex);
        } else if (grouped) {
            const group = document.createElement('details');
            group.className = 'cot-item-section';
            const key = items[section.start].id || section.start;
            if (matching.includes(revealIndex)) openCotSections.add(key);
            group.open = filtering || openCotSections.has(key);
            group.addEventListener('toggle', () => {
                if (filtering || !list.contains(group)) return;
                if (group.open) openCotSections.add(key);
                else openCotSections.delete(key);
            });
            const summary = document.createElement('summary');
            const title = document.createElement('span');
            title.textContent = section.title || '其他条目';
            const range = document.createElement('small');
            const positions = section.end === section.start + 1 ? section.end : `${section.start + 1}–${section.end}`;
            range.textContent = filtering ? `${matching.length} 条匹配` : `第 ${positions} 条`;
            summary.append(title, range);
            destination = document.createElement('div');
            destination.className = 'cot-item-section-body';
            group.append(summary, destination);
            list.appendChild(group);
        }
        if (categorized && !category) {
            // 先占位，保证平铺条目和分类按实际发送顺序交错排列。
            destination = document.createElement('div');
            destination.className = 'cot-plain-slot';
            list.append(destination);
        }
        matching.forEach(index => destinations.set(index, destination));
    });
    const enabledCount = items.filter(item => item.enabled).length;
    count.textContent = filtering
        ? `显示 ${destinations.size} / ${items.length} 条${destinations.size ? '' : ' · 无匹配条目'}`
        : `共 ${items.length} 条 · 已启用 ${enabledCount} 条`;

    destinations.forEach((destination, index) => {
        const item = items[index];
        const blockIndex = blockIndices[index];
        const block = blocks[blockIndex];
        const locked = item.locked || isCotBoundary(item);
        const itemEl = document.createElement('div');
        itemEl.className = `cot-item-card ${locked ? 'locked' : ''}`;
        itemEl.dataset.cotIndex = index;
        
        // 开关
        const switchLabel = document.createElement('label');
        switchLabel.className = 'kkt-switch kkt-switch-small';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = item.enabled;
        checkbox.setAttribute('aria-label', `启用条目：${item.name}`);
        checkbox.addEventListener('change', async (e) => {
            item.enabled = e.target.checked;
            if (status !== 'all') renderCotItems();
            else if (!filtering) count.textContent = `共 ${items.length} 条 · 已启用 ${items.filter(entry => entry.enabled).length} 条`;
            await saveCotGlobalSettings();
        });
        const slider = document.createElement('span');
        slider.className = 'kkt-slider';
        switchLabel.appendChild(checkbox);
        switchLabel.appendChild(slider);

        // 内容区域
        const contentDiv = document.createElement('div');
        contentDiv.className = 'cot-item-content';
        
        const nameEl = document.createElement('div');
        nameEl.className = 'cot-item-name';
        const position = createIconBtn(String(index + 1), async () => {
            const target = await choosePromptItemPosition(item.name, index, activePreset.items.length);
            if (target !== null && getActiveCotPreset() === activePreset && activePreset.items[index] === item) {
                await moveCotItem(index, target - index);
            }
        });
        position.classList.add('cot-position-btn');
        position.title = locked ? '锁定条目' : '移到指定位置';
        position.setAttribute('aria-label', `移动条目：${item.name}（第 ${index + 1} 条）`);
        position.disabled = !!locked || activePreset.items.length < 2;
        const itemName = document.createElement('span');
        itemName.textContent = item.name;
        itemName.title = item.name;
        nameEl.append(position, itemName);
        
        const previewEl = document.createElement('div');
        previewEl.className = 'cot-item-preview';
        const preview = String(item.content ?? '');
        previewEl.textContent = preview.substring(0, 50).replace(/\n/g, ' ') + (preview.length > 50 ? '...' : '');
        
        contentDiv.appendChild(nameEl);
        contentDiv.appendChild(previewEl);

        // 按钮组
        const btnGroup = document.createElement('div');
        btnGroup.className = 'cot-btn-group';

        // 排序按钮 (锁定条目不可移动)
        if (!locked) {
            for (const step of [-1, 1]) {
                const adjacent = items[index + step];
                const moveBlock = hasCategories && !block.category;
                const button = createIconBtn(step < 0 ? '↑' : '↓', () => moveBlock
                    ? shiftCotBlock(activePreset, blocks, blockIndex, step) : moveCotItem(index, step));
                button.setAttribute('aria-label', (step < 0 ? '上移条目：' : '下移条目：') + item.name);
                button.disabled = moveBlock ? !canMoveCotBlock(blocks[blockIndex + step])
                    : !adjacent || adjacent.locked || isCotBoundary(adjacent) || (block.category && blockIndices[index + step] !== blockIndex);
                btnGroup.appendChild(button);
            }
        }

        // 编辑按钮
        const editBtn = createIconBtn('✎', () => openEditCotItemModal(item));
        editBtn.classList.add('cot-item-edit-btn');
        editBtn.setAttribute('aria-label', '编辑条目：' + item.name);
        btnGroup.appendChild(editBtn);
        
        // 删除按钮 (锁定条目不可删除)
        if (!locked) {
            const deleteBtn = createIconBtn('×', () => deleteCotItem(index), true);
            btnGroup.appendChild(deleteBtn);
        }

        itemEl.appendChild(switchLabel);
        itemEl.appendChild(contentDiv);
        itemEl.appendChild(btnGroup);
        
        // 拖拽排序逻辑
        if (!locked) {
            itemEl.draggable = true;
            itemEl.classList.add('draggable');

            itemEl.addEventListener('dragstart', (e) => {
                draggedCotItemIndex = index;
                e.dataTransfer.effectAllowed = 'move';
                // 使用 setTimeout 让拖拽半透明效果不影响拖拽的缩略图
                setTimeout(() => itemEl.classList.add('dragging'), 0);
            });

            itemEl.addEventListener('dragend', () => {
                itemEl.classList.remove('dragging');
                draggedCotItemIndex = null;
                document.querySelectorAll('.cot-item-card').forEach(el => {
                    el.classList.remove('drag-over-top', 'drag-over-bottom');
                });
            });
        }

        // 所有卡片都可以作为放置目标（通过校验来决定是否允许放置）
        itemEl.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (draggedCotItemIndex === null || draggedCotItemIndex === index) return;
            
            // 简单判断鼠标在卡片的上半部分还是下半部分
            const rect = itemEl.getBoundingClientRect();
            const relY = e.clientY - rect.top;
            
            itemEl.classList.remove('drag-over-top', 'drag-over-bottom');
            if (relY < rect.height / 2) {
                itemEl.classList.add('drag-over-top');
            } else {
                itemEl.classList.add('drag-over-bottom');
            }
        });

        itemEl.addEventListener('dragleave', () => {
            itemEl.classList.remove('drag-over-top', 'drag-over-bottom');
        });

        itemEl.addEventListener('drop', async (e) => {
            e.preventDefault();
            itemEl.classList.remove('drag-over-top', 'drag-over-bottom');
            if (draggedCotItemIndex === null || draggedCotItemIndex === index) return;

            const rect = itemEl.getBoundingClientRect();
            const relY = e.clientY - rect.top;
            // 计算目标索引，如果在下半部分则相当于插入到下一个位置
            let targetIndex = index;
            if (relY >= rect.height / 2) {
                targetIndex = index + 1;
            }

            // 调整目标索引以对应数组的实际插入位置（因为会先删除源元素）
            if (draggedCotItemIndex < targetIndex) {
                targetIndex--; 
            }

            if (draggedCotItemIndex === targetIndex) return;

            if (getActiveCotPreset() === activePreset) {
                await moveCotItem(draggedCotItemIndex, targetIndex - draggedCotItemIndex);
            }
        });

        if (destination.classList.contains('cot-plain-slot')) destination.replaceWith(itemEl);
        else if (destination.lastElementChild?.classList.contains('cot-category-add')) destination.lastElementChild.before(itemEl);
        else destination.appendChild(itemEl);
    });
    list.querySelector(`[data-cot-index="${revealIndex}"]`)?.scrollIntoView({ block: 'nearest' });
}

function createIconBtn(text, onClick, isDanger = false) {
    const btn = document.createElement('button');
    btn.className = `cot-icon-btn ${isDanger ? 'danger' : ''}`;
    
    // 使用 SVG 图标替代文字
    let iconSvg = '';
    if (text === '↑') iconSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>';
    else if (text === '↓') iconSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>';
    else if (text === '✎') iconSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';
    else if (text === '×') iconSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
    
    btn.innerHTML = iconSvg || text;
    btn.title = text; // Tooltip
    
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
    });
    return btn;
}

// 移动条目
async function moveCotItem(index, direction) {
    const preset = getActiveCotPreset();
    const items = preset?.items;
    const target = index + direction;
    if (!direction || !items?.[index] || !items[target]) return;
    if (items.slice(Math.min(index, target), Math.max(index, target) + 1).some(item => item.locked || isCotBoundary(item))) {
        return showToast('无法跨越或移动到锁定条目区域');
    }
    const blocks = getCotBlocks(preset);
    const source = blocks.find(block => block.items.includes(items[index]));
    const destination = blocks.find(block => block.items.includes(items[target]));
    if (source === destination) {
        source.items.splice(index - source.start, 1);
        source.items.splice(target - source.start, 0, items[index]);
    } else if (!source.category && !destination.category) {
        const to = blocks.indexOf(destination);
        blocks.splice(blocks.indexOf(source), 1);
        blocks.splice(to, 0, source);
    } else {
        return showToast('跨分类移动请编辑条目的「所属分类」');
    }
    if (!await saveCotBlocks(preset, blocks)) return showToast('排序保存失败');
    if (getActiveCotPreset() === preset) renderCotItems(target);
}

async function deleteCotItem(index) {
    const preset = getActiveCotPreset();
    const item = preset?.items[index];
    if (!item || item.locked || isCotBoundary(item)) return;
    if (!confirm('确定要删除这个条目吗？')) return;
    const blocks = getCotBlocks(preset);
    const block = blocks.find(entry => entry.items.includes(item));
    block.items.splice(index - block.start, 1);
    if (!await saveCotBlocks(preset, blocks)) return showToast('删除失败');
    if (getActiveCotPreset() === preset) renderCotItems();
}

function openAddCotItemModal(categoryId = '') {
    showCotItemEditor(null, categoryId);
}

function openEditCotItemModal(item) {
    const block = getCotBlocks(getActiveCotPreset()).find(entry => entry.items.includes(item));
    showCotItemEditor(item, block?.category?.id || '');
}

let cotEditingItem = null;
function showCotItemEditor(item, categoryId) {
    cotEditingItem = item;
    const modal = document.getElementById('cot-item-edit-modal');
    document.getElementById('cot-item-id').value = item?.id || '';
    document.getElementById('cot-item-name').value = item?.name || '';
    document.getElementById('cot-item-content').value = item?.content || '';
    document.getElementById('cot-item-editor-title').textContent = item ? '编辑思维条目' : '添加思维条目';
    setCotItemEditorValues(item);
    const category = document.getElementById('cot-item-category');
    category.replaceChildren(new Option('不放入分类（平铺）', ''));
    for (const block of getCotBlocks(getActiveCotPreset())) {
        if (block.category) category.add(new Option(block.category.name, block.category.id));
    }
    category.value = categoryId;
    category.parentElement.hidden = category.options.length === 1 || isCotBoundary(item);
    updateCotItemLockState();
    modal.querySelector('.cot-form-error').textContent = '';
    modal.querySelectorAll('.cot-editor-section').forEach(section => { section.open = false; });
    showCotEditorDialog(modal);
    modal.querySelector('.settings-dialog-body').scrollTop = 0;
}

function cotItemError(message) {
    document.querySelector('#cot-item-edit-modal .cot-form-error').textContent = message;
}

function focusCotItemField(input) {
    const section = input?.closest('details');
    if (section) section.open = true;
    input?.focus();
}

// 保存条目
async function saveCotItem(e) {
    e.preventDefault();
    const saveButton = e.currentTarget.querySelector('button[type="submit"]');
    if (saveButton.disabled) return;

    const name = document.getElementById('cot-item-name').value.trim();
    const content = document.getElementById('cot-item-content').value;
    if (!name) return cotItemError('请输入条目名称');

    const preset = getActiveCotPreset();
    const items = preset?.items;
    if (!items) return;
    const previous = cotEditingItem;
    const existingIndex = items.indexOf(previous);
    if (previous && existingIndex < 0) return;
    const rules = readCotItemRules(previous?.behavior ?? {});
    if (!rules) return;

    const status = document.getElementById('cot-item-status').value;
    const lock = document.getElementById('cot-item-lock').value;
    const item = {
        ...previous,
        id: previous?.id || `cot_item_${Date.now()}`,
        name,
        content,
        enabled: status === 'enabled',
        locked: lock === 'locked'
    };
    if (Object.keys(rules).length) {
        item.behavior = { ...rules, status, lock };
    } else {
        delete item.behavior;
    }

    const blocks = getCotBlocks(preset);
    const source = previous && blocks.find(block => block.items.includes(previous));
    const categoryId = document.getElementById('cot-item-category').value;
    const destination = categoryId && blocks.find(block => block.category?.id === categoryId);
    if (categoryId && !destination) return cotItemError('分类已变更，请重新打开条目');
    if (previous && (source.category?.id || '') === categoryId) {
        source.items[existingIndex - source.start] = item;
    } else {
        if (previous) source.items.splice(existingIndex - source.start, 1);
        if (destination) {
            destination.items.push(item);
            destination.category.collapsed = false;
        } else if (source) {
            blocks.splice(blocks.indexOf(source) + 1, 0, { items: [item] });
        } else {
            appendCotBlock(blocks, { items: [item] });
        }
    }
    saveButton.disabled = true;
    const saved = await saveCotBlocks(preset, blocks);
    saveButton.disabled = false;
    if (!saved) return cotItemError('条目保存失败，请重试');
    document.getElementById('cot-item-edit-modal').close();
    if (getActiveCotPreset() !== preset) return;
    const insertIndex = preset.items.indexOf(item);
    renderCotItems(insertIndex);
    const editButton = document.querySelector(`[data-cot-index="${insertIndex}"] .cot-item-edit-btn`);
    (editButton || document.getElementById('cot-add-item-btn')).focus({ preventScroll: true });
    showToast('条目已保存');
}

const COT_ITEM_RULE_SELECTS = {
    type: 'cot-item-type', role: 'cot-item-role',
    position: 'cot-item-position', nativeRelation: 'cot-item-native-relation', prefillEffect: 'cot-item-prefill-effect',
    incompatible: 'cot-item-incompatible', outputTarget: 'cot-item-output', condition: 'cot-item-condition'
};

function renderCotItemNodeChoices(selected = []) {
    const box = document.getElementById('cot-item-node-list');
    if (!box) return;
    box.replaceChildren();
    const nodes = Array.isArray(db.apiNodes) ? db.apiNodes : [];
    if (!nodes.length) {
        const text = document.createElement('span'); text.className = 'cot-node-empty';
        text.textContent = '暂无自定义节点，此条目不限制节点'; box.appendChild(text); return;
    }
    nodes.forEach(node => {
        const label = document.createElement('label'); const input = document.createElement('input');
        input.type = 'checkbox'; input.name = 'cot-item-node'; input.value = node.id; input.checked = selected.includes(node.id);
        label.append(input, document.createTextNode(node.name)); box.appendChild(label);
    });
}

function setCotItemEditorValues(item) {
    const behavior = item?.behavior || {};
    document.getElementById('cot-item-status').value = item?.enabled === false ? 'disabled' : 'enabled';
    document.getElementById('cot-item-lock').value = item?.locked ? 'locked' : 'editable';
    Object.entries(COT_ITEM_RULE_SELECTS).forEach(([key, id]) => {
        const input = document.getElementById(id);
        input.value = behavior[key] || '';
        input.required = false;
        input.options[0].textContent = '使用默认规则';
    });
    const scopeFieldset = document.querySelector('#cot-item-edit-form .cot-item-scope-fieldset');
    scopeFieldset.querySelector('legend').textContent = '适用场景（不选则不限场景）';
    scopeFieldset.querySelectorAll('input[name="cot-item-scope"]').forEach(input => { input.checked = behavior.scopes?.includes(input.value) || false; });
    document.getElementById('cot-item-condition-value').value = behavior.conditionValue || '';
    renderCotItemNodeChoices(behavior.nodeIds || []);
}

function readCotItemRules(previous) {
    // 保留导入条目中编辑器未提供的设置。普通条目留空时继续按原顺序发送正文。
    const values = { ...previous };
    delete values.status;
    delete values.lock;
    for (const [key, id] of Object.entries(COT_ITEM_RULE_SELECTS)) {
        const input = document.getElementById(id);
        if (input.value) values[key] = input.value;
        else if (input.selectedIndex === 0) delete values[key];
    }
    for (const [key, name] of [['scopes', 'cot-item-scope'], ['nodeIds', 'cot-item-node']]) {
        const selected = new Set(previous[key] || []);
        for (const input of document.querySelectorAll(`input[name="${name}"]`)) {
            if (input.checked) selected.add(input.value);
            else selected.delete(input.value);
        }
        if (selected.size) values[key] = [...selected];
        else delete values[key];
    }
    const conditionInput = document.getElementById('cot-item-condition-value');
    const conditionValue = conditionInput.value.trim();
    if (values.condition === 'custom' && !conditionValue) {
        focusCotItemField(conditionInput);
        cotItemError('请填写自定义触发条件');
        return null;
    }
    if (values.condition === 'custom') {
        try { new RegExp(conditionValue, 'i'); } catch (_) { focusCotItemField(conditionInput); cotItemError('自定义条件不是有效的匹配表达式'); return null; }
    }
    if (values.outputTarget === 'xml' && !/^[A-Za-z][\w.-]*$/.test(conditionValue)) { focusCotItemField(conditionInput); cotItemError('输出到 XML 时，请在自定义条件/模型匹配框填写有效标签名'); return null; }
    if (conditionValue) values.conditionValue = conditionValue;
    else delete values.conditionValue;
    return values;
}

function updateCotItemLockState() {
    const locked = document.getElementById('cot-item-lock')?.value === 'locked';
    const category = document.getElementById('cot-item-category');
    category.disabled = locked && !!cotEditingItem?.locked;
    const name = document.getElementById('cot-item-name'); const content = document.getElementById('cot-item-content');
    if (name) name.readOnly = locked; if (content) content.readOnly = locked;
    content?.classList.toggle('cot-readonly-textarea', locked);
    document.getElementById('cot-item-expand-btn').textContent = locked ? '放大查看' : '放大编辑';
}

// 新建预设
async function createNewCotPreset() {
    const name = await customPrompt('请输入预设名称', '', '新建预设');
    if (!name?.trim()) return;

    let activeId;
    if (currentCotMode === 'chat') {
        activeId = db.cotSettings.activePresetId;
    } else if (currentCotMode === 'call') {
        activeId = db.cotSettings.activeCallPresetId;
    } else if (currentCotMode === 'offline') {
        activeId = db.cotSettings.activeOfflinePresetId;
    }
    const activePreset = db.cotPresets.find(p => p.id === activeId);
    // 复制当前预设的条目
    const newItems = activePreset ? JSON.parse(JSON.stringify(activePreset.items)) : [];
    
    const newPreset = {
        id: `cot_preset_${Date.now()}`,
        name: name,
        items: newItems
    };
    if (Array.isArray(activePreset?.itemCategories) && activePreset.itemCategories.length) {
        newPreset.itemCategories = activePreset.itemCategories.map(category => ({ ...category }));
    }

    db.cotPresets.push(newPreset);
    
    if (currentCotMode === 'chat') {
        db.cotSettings.activePresetId = newPreset.id;
    } else if (currentCotMode === 'call') {
        db.cotSettings.activeCallPresetId = newPreset.id;
    } else if (currentCotMode === 'offline') {
        db.cotSettings.activeOfflinePresetId = newPreset.id;
    }
    await saveCotGlobalSettings();
    
    loadCotSettings(); // 重新加载以更新下拉框和列表
    showToast('新预设已创建');
}

// 重置当前预设
let cotPresetResetPending = false;

async function resetCotPreset() {
    if (cotPresetResetPending) return;
    const mode = currentCotMode;
    const activePreset = getActiveCotPreset();
    if (!activePreset) return;

    cotPresetResetPending = true;
    try {
        const decision = await showAppConfirmDialog({
            title: '重置思维链预设',
            message: `确定要将预设“${activePreset.name}”重置为默认思维链吗？\n此操作将覆盖当前所有条目和分类。`,
            confirmText: '确认重置',
            dismissText: ''
        });
        if (decision !== 'confirm' || currentCotMode !== mode || getActiveCotPreset() !== activePreset) return;

        const defaultItems = {
            chat: DEFAULT_COT_ITEMS,
            call: DEFAULT_CALL_COT_ITEMS,
            offline: DEFAULT_OFFLINE_COT_ITEMS
        }[mode];
        const restored = JSON.parse(JSON.stringify(defaultItems));
        if (!await saveCotBlocks(activePreset, [{ items: restored }])) return showToast('重置失败');
        renderCotItems();
        showToast('预设已重置为默认状态');
    } finally {
        cotPresetResetPending = false;
    }
}

const COT_UNGROUPED_LABEL = '未分组';
const pendingCotPresetGroupMoves = new Set();

function openCotPresetManageModal() {
    document.getElementById('cot-preset-search').value = '';
    renderCotPresetManageList();
    document.getElementById('cot-preset-list-container').scrollTop = 0;
    document.getElementById('cot-preset-manage-modal').classList.add('visible');
    document.getElementById('cot-preset-manage-title').focus({ preventScroll: true });
}

function getCotPresetGroups() {
    const groups = db.cotSettings.presetGroups;
    return Array.isArray(groups) ? groups : [];
}

async function createCotPresetGroup(event) {
    const button = event.currentTarget;
    const name = (await customPrompt('请输入分组名称', '', '新建分组'))?.trim();
    if (!name) return;

    const groups = getCotPresetGroups();
    if (name === COT_UNGROUPED_LABEL || groups.some(group => group.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        showToast('该分组名称已存在');
        return;
    }
    const group = { id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, name };
    button.disabled = true;
    db.cotSettings.presetGroups = [...groups, group];
    const saved = await saveGlobalSettings(['cotSettings']) !== false;
    button.disabled = false;
    if (!saved) {
        db.cotSettings.presetGroups = groups;
        renderCotPresetManageList();
        return;
    }

    document.getElementById('cot-preset-search').value = '';
    renderCotPresetManageList();
    document.querySelector(`[data-cot-preset-group-id="${CSS.escape(group.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    if (document.getElementById('cot-preset-manage-modal').classList.contains('visible')) {
        button.focus({ preventScroll: true });
    }
}

function renderCotPresetManageList() {
    const list = document.getElementById('cot-preset-list-container');
    const query = document.getElementById('cot-preset-search').value.trim().toLocaleLowerCase();
    const groups = getCotPresetGroups();
    const partitions = new Map(groups.map(group => [group.id, { ...group, presets: [] }]));
    partitions.set('', { id: '', name: COT_UNGROUPED_LABEL, presets: [] });
    for (const preset of db.cotPresets) {
        (partitions.get(preset.presetGroupId) || partitions.get('')).presets.push(preset);
    }

    const content = document.createDocumentFragment();
    for (const { id, name, presets } of partitions.values()) {
        const nameMatches = (id || groups.length) && name.toLocaleLowerCase().includes(query);
        const visiblePresets = !query || nameMatches ? presets : presets.filter(preset => String(preset.name).toLocaleLowerCase().includes(query));
        if (!visiblePresets.length && (!id || (query && !nameMatches))) continue;

        const section = document.createElement('div');
        section.className = 'cot-preset-group';
        section.dataset.cotPresetGroupId = id;
        if (groups.length) {
            const heading = document.createElement('h4');
            heading.className = 'cot-preset-group-title';
            heading.textContent = name;
            section.append(heading);
        }
        for (const preset of visiblePresets) section.append(createCotPresetManageRow(preset, groups, id));
        if (!visiblePresets.length) section.append(createCotPresetEmptyMessage('分组暂无预设'));
        content.append(section);
    }
    if (!content.childElementCount) {
        const empty = createCotPresetEmptyMessage(query ? '没有匹配的预设或分组' : '暂无预设');
        empty.setAttribute('role', 'status');
        content.append(empty);
    }
    list.replaceChildren(content);
}

function createCotPresetEmptyMessage(text) {
    const message = document.createElement('p');
    message.className = 'cot-preset-manage-empty';
    message.textContent = text;
    return message;
}

function createCotPresetManageRow(preset, groups, groupId) {
    const row = document.createElement('div');
    row.className = 'cot-preset-manage-row';
    row.dataset.cotPresetId = preset.id;

    const isActive = preset.id === db.cotSettings[getCotActivePresetKey()];
    const name = document.createElement('div');
    name.className = 'cot-preset-manage-name';
    name.classList.toggle('is-active', isActive);
    name.textContent = preset.name + (isActive ? ' (当前)' : '');

    const actions = document.createElement('div');
    actions.className = 'cot-btn-group';
    const rename = createIconBtn('✎', async () => {
        const newName = await customPrompt('请输入新名称', preset.name, '重命名预设');
        if (!newName?.trim() || newName === preset.name) return;

        const previousName = preset.name;
        preset.name = newName;
        if (await saveGlobalSettings(['cotPresets']) === false) {
            if (preset.name === newName) preset.name = previousName;
            return;
        }
        renderCotPresetSelect();
        refreshCotPresetManageRowFocus(preset.id, '.cot-preset-rename');
    });
    rename.classList.add('cot-preset-rename');
    rename.title = '重命名预设';
    rename.setAttribute('aria-label', rename.title);
    rename.setAttribute('aria-haspopup', 'dialog');

    const download = createIconBtn('⭳', async () => {
        const exportedPreset = { ...preset };
        delete exportedPreset.presetGroupId;
        const blob = new Blob([JSON.stringify(exportedPreset, null, 2)], { type: 'application/json' });
        await OvoFileDownload.save(blob, `cot_preset_${preset.name}.json`);
    });
    download.title = '导出预设';
    download.setAttribute('aria-label', download.title);

    const remove = createIconBtn('×', async () => {
        if (db.cotPresets.length <= 1) return showToast('至少保留一个预设');
        if (!confirm(`确定要删除预设“${preset.name}”吗？`)) return;
        const index = db.cotPresets.indexOf(preset);
        if (index < 0) return;
        db.cotPresets.splice(index, 1);
        for (const key of ['activePresetId', 'activeCallPresetId', 'activeOfflinePresetId']) {
            if (preset.id === db.cotSettings[key]) db.cotSettings[key] = db.cotPresets[0].id;
        }
        await saveCotGlobalSettings();
        loadCotSettings();
        refreshCotPresetManageRowFocus(preset.id, '.cot-preset-rename');
    }, true);
    remove.title = '删除预设';
    remove.setAttribute('aria-label', remove.title);

    actions.append(rename);
    if (groups.length) actions.append(createCotPresetGroupSelect(preset, groups, groupId));
    actions.append(download, remove);
    row.append(name, actions);
    return row;
}

function refreshCotPresetManageRowFocus(presetId, selector) {
    const modal = document.getElementById('cot-preset-manage-modal');
    const active = document.activeElement;
    const restoreFocus = active === document.body || Boolean(active.closest('.cot-preset-manage-row'));
    renderCotPresetManageList();
    if (!restoreFocus || !modal.classList.contains('visible')) return;

    const row = modal.querySelector(`[data-cot-preset-id="${CSS.escape(presetId)}"]`);
    (row?.querySelector(selector) || document.getElementById('cot-preset-search')).focus();
}

function createCotPresetGroupSelect(preset, groups, groupId) {
    const control = document.createElement('label');
    control.className = 'cot-icon-btn cot-preset-group-control';
    control.title = '移动到分组';
    control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6h7l2 3h9v11H3z"/></svg>';

    const select = document.createElement('select');
    select.setAttribute('aria-label', control.title);
    select.append(new Option(COT_UNGROUPED_LABEL, ''));
    for (const group of groups) select.append(new Option(group.name, group.id));
    select.value = groupId;
    select.disabled = pendingCotPresetGroupMoves.has(preset);
    select.addEventListener('change', async () => {
        const targetGroupId = select.value;
        if (targetGroupId === groupId || pendingCotPresetGroupMoves.has(preset)) return;
        pendingCotPresetGroupMoves.add(preset);
        select.disabled = true;
        const previousGroupId = preset.presetGroupId;
        if (targetGroupId) preset.presetGroupId = targetGroupId;
        else delete preset.presetGroupId;
        const saved = await saveGlobalSettings(['cotPresets']) !== false;
        pendingCotPresetGroupMoves.delete(preset);
        if (!saved) preset.presetGroupId = previousGroupId;
        refreshCotPresetManageRowFocus(preset.id, '.cot-preset-group-control select');
        if (saved) showToast('预设分组已更新');
    });
    control.append(select);
    return control;
}

// 导入预设
async function importCotPreset(e) {
    const file = e.target.files[0];
    if (!file) return;
    const activeKey = getCotActivePresetKey();

    try {
        const text = await file.text();
        const preset = JSON.parse(text);

        const imported = window.PromptStudio?.importSillyTavernPreset(preset, file.name, db.cotPresets);
        if (imported) {
            imported.items.forEach(item => {
                item.locked = false;
                item.behavior = {
                    type: 'system', role: 'system', position: 'sequence',
                    nativeRelation: 'always', prefillEffect: 'none', incompatible: 'system',
                    outputTarget: 'none', condition: 'always',
                    scopes: ['chat', 'group', 'offline', 'call', 'background', 'content']
                };
            });
            db.cotPresets.push(imported);
            if (await saveGlobalSettings(['cotPresets']) === false) {
                db.cotPresets = db.cotPresets.filter(entry => entry !== imported);
                throw new Error('预设保存失败');
            }
            const previous = db.cotSettings[activeKey];
            db.cotSettings[activeKey] = imported.id;
            const selected = await saveGlobalSettings(['cotSettings']) !== false;
            if (!selected && db.cotSettings[activeKey] === imported.id) db.cotSettings[activeKey] = previous;
            document.getElementById('cot-preset-manage-modal').classList.remove('visible');
            loadCotSettings();
            showToast(selected ? `已导入 ${imported.items.length} 个酒馆条目` : '预设已导入，请从列表中手动选择');
            return;
        }
        
        if (!preset.items || !Array.isArray(preset.items)) {
            throw new Error('格式错误：缺少 items 数组');
        }

        preset.id = `cot_preset_${Date.now()}`; // 重新生成ID避免冲突
        preset.name = preset.name + ' (导入)';
        delete preset.presetGroupId;
        
        db.cotPresets.push(preset);
        
        if (currentCotMode === 'chat') {
            db.cotSettings.activePresetId = preset.id;
        } else if (currentCotMode === 'call') {
            db.cotSettings.activeCallPresetId = preset.id;
        } else if (currentCotMode === 'offline') {
            db.cotSettings.activeOfflinePresetId = preset.id;
        }
        await saveCotGlobalSettings();

        
        document.getElementById('cot-preset-manage-modal').classList.remove('visible');
        loadCotSettings();
        showToast('预设导入成功');
    } catch (err) {
        console.error(err);
        showToast('导入失败：' + err.message);
    } finally {
        e.target.value = '';
    }
}

function getCotPresetInstruction(preset) {
    return (preset?.items || [])
        .filter(item => item.enabled && (preset.source !== 'sillytavern' || item.content?.trim()))
        .map(item => item.content)
        .join('\n\n');
}


// 暴露给全局
window.initCotSettings = initCotSettings;

function cotItemConditionMatches(item, context, messages) {
    const condition = item.behavior?.condition || 'always';
    const serialized = JSON.stringify(messages || []);
    if (condition === 'always') return true;
    if (condition === 'has_image') return /image_url|inlineData|data:image\//i.test(serialized);
    if (condition === 'has_quote') return /引用|quote|replyTo/i.test(serialized);
    if (condition === 'long_text') {
        const limit = Number(item.behavior?.conditionValue) || 500;
        const latest = [...(messages || [])].reverse().find(message => message.role === 'user');
        return JSON.stringify(latest?.content || '').length >= limit;
    }
    if (condition === 'tool_call') return /tool_calls|functionCall|functionResponse/i.test(serialized);
    if (condition === 'custom') return !!item.behavior?.conditionValue && new RegExp(item.behavior.conditionValue, 'i').test(`${context.provider} ${context.model}`);
    return false;
}

async function resolveCotPerRequestChoice(label, choices) {
    const labels = {
        on: '启用', off: '关闭', real: '真实 Assistant 预填', simulated: '提示词模拟预填',
        hidden: '不显示', summary: '显示摘要', detail: '折叠显示详情', save_only: '保存但不显示',
        retry_without: '移除预填后重试', retry_simulated: '改用模拟预填', error: '停止并显示错误',
        lowest: '使用模型最低可用等级', provider_default: '使用模型默认'
    };
    return new Promise((resolve, reject) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay cot-choice-overlay';
        overlay.style.display = 'flex';
        const windowEl = document.createElement('div');
        windowEl.className = 'modal-window cot-choice-window';
        const title = document.createElement('h3'); title.textContent = `本次调用：${label}`;
        const hint = document.createElement('p'); hint.textContent = '请选择本次请求的处理方式，不会替你自动决定。';
        const actions = document.createElement('div'); actions.className = 'cot-choice-actions';
        const finish = value => { overlay.remove(); if (value) resolve(value); else reject(new Error(`${label}未选择，本次调用已取消`)); };
        choices.forEach(value => {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-secondary';
            button.textContent = labels[value] || value; button.addEventListener('click', () => finish(value)); actions.appendChild(button);
        });
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn btn-neutral'; cancel.textContent = '取消本次调用';
        cancel.addEventListener('click', () => finish('')); actions.appendChild(cancel);
        windowEl.append(title, hint, actions); overlay.appendChild(windowEl); document.body.appendChild(overlay);
    });
}

async function applyConfiguredCotPolicy(originalMessages, context = {}) {
    const policy = db.cotSettings?.modePolicies?.[context.mode];
    if (!policy?.runMode) return { messages: originalMessages, nativeThinking: null, displayMode: '' };
    if (!context.cotEnabled) return { messages: originalMessages, nativeThinking: null, displayMode: '' };
    const messages = [...originalMessages];
    const quick = !!context.quickReply || policy.prefillMode === 'legacy_quick';
    const builtInPrefill = policy.prefillMode === 'auto' || policy.prefillMode === 'legacy';
    const usesNative = policy.runMode === 'native' || policy.runMode === 'native_preset';
    const usesPreset = policy.runMode === 'preset' || policy.runMode === 'native_preset' || policy.runMode === 'custom';
    if (policy.runMode === 'direct') {
        const nativeThinking = { enabled: false, incompatible: policy.nativeFailure || 'error' };
        if (context.provider === 'gemini' && policy.nativeFailure === 'ask' && typeof getGeminiThinkingLevels === 'function') {
            const supported = getGeminiThinkingLevels(context.model);
            if (supported && !supported.includes('minimal')) {
                nativeThinking.incompatible = await resolveCotPerRequestChoice(
                    `${context.model || '当前 Gemini 模型'} 无法完全关闭原生思考`,
                    ['lowest', 'provider_default', 'error']
                );
            }
        }
        return { messages, nativeThinking, displayMode: policy.displayMode || '', tagMode: policy.tagMode || '', tagStart: policy.tagStart || '', tagEnd: policy.tagEnd || '' };
    }

    let nativeThinking = usesNative ? { enabled: !quick, effort: policy.nativeEffort || 'auto' } : { enabled: false };
    if (policy.nativeEffort === 'default') nativeThinking = null;
    let useLegacySequence = false;
    let afterPrefill = [];
    if (usesPreset && context.cotEnabled) {
        const preset = (db.cotPresets || []).find(item => item.id === context.presetId);
        useLegacySequence = (policy.triggerMode === 'legacy' || builtInPrefill)
            && (context.mode === 'call' || (context.provider !== 'gemini' && preset?.source !== 'sillytavern'))
            && !!getCotPresetInstruction(preset);
        const eligible = (preset?.items || []).filter(item => {
            if (!item.enabled || (preset.source === 'sillytavern' && !item.content.trim())) return false;
            const behavior = item.behavior;
            if (behavior?.scopes?.length && !behavior.scopes.includes(context.scope) && !behavior.scopes.includes(context.mode)) return false;
            if (behavior?.nodeIds?.length && !behavior.nodeIds.includes(context.nodeId)) return false;
            if (behavior?.nativeRelation === 'native_on' && !usesNative) return false;
            if (behavior?.nativeRelation === 'native_off' && usesNative) return false;
            return cotItemConditionMatches(item, context, messages);
        });
        const positioned = { before_system: [], after_system: [], before_history: [], sequence: [], after_history: [], before_trigger: [], after_trigger: [], before_prefill: [], after_prefill: [] };
        eligible.forEach(item => {
            const behavior = item.behavior || {};
            if (behavior.prefillEffect === 'disable_real' && policy.prefillMode === 'real') return;
            if (behavior.prefillEffect === 'disable_simulated' && policy.prefillMode === 'simulated') return;
            let role = behavior.role || 'system';
            if (role === 'inherit') {
                if (behavior.type === 'developer') role = 'developer';
                else if (behavior.type === 'trigger' || behavior.type === 'simulated_prefill') role = 'user';
                else if (behavior.type === 'assistant_prefill') role = 'assistant';
                else role = 'system';
            }
            if (role === 'per_provider') {
                if (behavior.incompatible === 'skip') return;
                if (behavior.incompatible === 'error') throw new Error(`条目“${item.name}”尚未配置当前模型的发送身份`);
                role = behavior.incompatible === 'user' || behavior.incompatible === 'simulate' ? 'user' : 'system';
            }
            if (behavior.prefillEffect === 'enable_real') role = 'assistant';
            if (behavior.prefillEffect === 'enable_simulated') role = 'user';
            let entryContent = behavior.incompatible === 'simulate' || behavior.prefillEffect === 'enable_simulated' ? `请在内部遵循以下预填要求：\n${item.content}` : item.content;
            if (behavior.outputTarget === 'thinking') entryContent = `以下规则只作用于思考区域：\n${entryContent}`;
            else if (behavior.outputTarget === 'answer') entryContent = `以下规则必须落实到最终回复：\n${entryContent}`;
            else if (behavior.outputTarget === 'xml' && behavior.conditionValue) entryContent = `请将对应输出放入 <${behavior.conditionValue}> 标签：\n${entryContent}`;
            const entry = { role, content: entryContent };
            if (role === 'assistant' && (behavior.type === 'assistant_prefill' || behavior.prefillEffect === 'enable_real')) {
                entry.__ovoReplyPrefill = 'custom';
            }
            (positioned[behavior.position] || positioned.sequence).push(entry);
        });
        const systemIndex = messages.findIndex(message => message.role === 'system');
        messages.splice(systemIndex < 0 ? 0 : systemIndex, 0, ...positioned.before_system);
        const lastSystem = messages.reduce((found, message, index) => message.role === 'system' ? index : found, -1);
        messages.splice(lastSystem + 1, 0, ...positioned.after_system, ...positioned.before_history);
        messages.push(...positioned.sequence, ...positioned.after_history, ...positioned.before_trigger);
        if (policy.tagMode === 'on') messages.push({ role: 'system', content: `思考内容必须使用 ${policy.tagStart} 与 ${policy.tagEnd} 包裹。` });
        else if (policy.tagMode === 'off') messages.push({ role: 'system', content: '不要在最终回复中输出思考标签或思考过程。' });

        let triggerMode = policy.triggerMode;
        if (triggerMode === 'ask') triggerMode = await resolveCotPerRequestChoice('触发词', ['on', 'off']);
        if (triggerMode === 'on') messages.push({ role: 'user', content: policy.triggerContent });
        else if (triggerMode === 'legacy' && useLegacySequence) messages.push({ role: 'user', content: '[incipere]' });
        messages.push(...positioned.after_trigger, ...positioned.before_prefill);
        afterPrefill = positioned.after_prefill;
    }
    let prefillMode = policy.prefillMode;
    if (prefillMode === 'ask' && !quick) prefillMode = await resolveCotPerRequestChoice('回复预填', ['real', 'simulated', 'off']);
    if (quick) {
        messages.push(buildCotReplyPrefill(true));
        nativeThinking = { enabled: false };
    } else if (prefillMode === 'real') {
        const content = policy.prefillContent?.trim() ? policy.prefillContent : buildCotReplyPrefill(false).content;
        messages.push({ role: 'assistant', content, __ovoReplyPrefill: 'custom' });
    } else if (prefillMode === 'simulated') {
        const content = policy.simulatedPrefillContent?.trim()
            ? policy.simulatedPrefillContent
            : `请按以下开头或格式回复：\n${buildCotReplyPrefill(false).content}`;
        messages.push({ role: 'user', content });
    } else if (builtInPrefill && useLegacySequence) {
        messages.push(buildCotReplyPrefill(false));
    }
    messages.push(...afterPrefill);
    if (nativeThinking) nativeThinking.incompatible = policy.nativeFailure || 'error';
    if (nativeThinking && !quick && context.provider === 'gemini' && policy.nativeFailure === 'ask' && typeof getGeminiThinkingLevels === 'function') {
        const supported = getGeminiThinkingLevels(context.model);
        const requested = nativeThinking.enabled ? nativeThinking.effort : 'minimal';
        if (supported && requested !== 'auto' && !supported.includes(requested)) {
            nativeThinking.incompatible = await resolveCotPerRequestChoice(
                `${context.model || '当前 Gemini 模型'} 不支持“${requested}”思考等级`,
                ['lowest', 'provider_default', 'error']
            );
        }
    }
    let displayMode = policy.displayMode || '';
    if (displayMode === 'ask') displayMode = await resolveCotPerRequestChoice('思考展示', ['hidden', 'summary', 'detail', 'save_only']);
    return { messages, nativeThinking, displayMode, prefillFailure: policy.prefillFailure || '', simulatedPrefillContent: policy.simulatedPrefillContent || '', tagMode: policy.tagMode || '', tagStart: policy.tagStart || '', tagEnd: policy.tagEnd || '' };
}

window.applyConfiguredCotPolicy = applyConfiguredCotPolicy;
