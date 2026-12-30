function apiProviderToGenerationProtocol(provider) {
    if (provider === 'claude') return 'anthropic';
    if (provider === 'gemini') return 'gemini';
    if (provider === 'deepseek') return 'deepseek';
    return 'openai_chat';
}

function createApiGenerationParameterEditor(container, initialParams, options = {}) {
    if (!container) return null;
    const nodeMode = !!options.nodeMode;
    const controls = new Map();
    let params = normalizeApiGenerationParams(initialParams, nodeMode, options.legacyTemperature);
    let protocol = options.protocol || 'openai_chat';
    let nodeStrategy;
    let inheritedParams;

    const readValue = (input, def) => {
        const parsed = def.type === 'integer' ? Number.parseInt(input.value, 10) : Number.parseFloat(input.value);
        if (!Number.isFinite(parsed)) return def.defaultValue;
        return Math.min(def.max, Math.max(def.min, parsed));
    };
    const notify = () => {
        if (typeof options.onChange === 'function') options.onChange(controller.get());
    };
    const usesInheritedValue = state => nodeStrategy === 'inherit' || (nodeStrategy === 'custom' && state.value === 'inherit');
    const syncValue = ({ input, rangeInput }, value) => {
        input.value = value;
        if (rangeInput) rangeInput.value = input.value;
    };
    const updateRow = (key) => {
        const control = controls.get(key);
        if (!control) return;
        const active = nodeMode ? control.state.value === 'on' : control.state.checked;
        const inherited = nodeStrategy ? usesInheritedValue(control.state) : nodeMode && control.state.value === 'inherit';
        const supported = API_GENERATION_PARAMETER_DEFINITIONS[key].support.includes(protocol) || protocol === 'custom';
        const editable = nodeStrategy ? nodeStrategy === 'custom' && supported && (active || inherited) : active;
        control.input.disabled = !editable;
        if (control.rangeInput) control.rangeInput.disabled = !editable;
        if (nodeStrategy) {
            control.state.disabled = nodeStrategy !== 'custom' || !supported;
            control.reset.disabled = !editable || !active;
        }
        control.row.classList.toggle('is-disabled', !editable);
        control.row.classList.toggle('is-inherited', inherited);
        const isRequiredAnthropicMax = protocol === 'anthropic' && key === 'maxOutputTokens'
            && (nodeStrategy === 'provider' || (inherited && nodeStrategy ? !inheritedParams[key].enabled : !active && !inherited));
        control.support.textContent = isRequiredAnthropicMax
            ? 'Anthropic 必填，关闭时使用兼容值 4096'
            : !supported ? '当前协议不支持，将忽略'
            : nodeStrategy === 'provider' ? '交给渠道'
            : inherited ? (nodeStrategy ? '继承主 API' : '继承') : active ? '将发送' : '不发送';
        control.support.classList.toggle('is-warning', !supported && active);
    };
    const refreshRow = key => {
        const control = controls.get(key);
        if (nodeStrategy === 'inherit') control.state.value = 'inherit';
        if (nodeStrategy === 'provider') control.state.value = 'off';
        if (nodeStrategy === 'custom') control.state.value = params[key].mode;
        syncValue(control, usesInheritedValue(control.state) ? inheritedParams[key].value : params[key].value);
        updateRow(key);
    };
    const build = () => {
        container.replaceChildren();
        controls.clear();
        Object.entries(API_GENERATION_PARAMETER_DEFINITIONS).forEach(([key, def]) => {
            const entry = params[key];
            const row = document.createElement('div'); row.className = 'api-generation-row'; row.dataset.param = key;
            const heading = document.createElement('div'); heading.className = 'api-generation-row-heading';
            const titleBox = document.createElement('div'); titleBox.className = 'api-generation-row-title';
            const title = document.createElement('span'); title.textContent = def.label;
            const apiName = document.createElement('small'); apiName.textContent = def.apiName;
            titleBox.append(title, apiName);
            const state = nodeMode ? document.createElement('select') : document.createElement('input');
            state.className = 'api-generation-state';
            if (nodeMode) {
                state.setAttribute('aria-label', `${def.label}策略`);
                [['inherit', '继承'], ['on', '启用'], ['off', '禁用']].forEach(([value, label]) => {
                    const option = document.createElement('option'); option.value = value; option.textContent = label; state.appendChild(option);
                });
                state.value = entry.mode;
            } else {
                state.type = 'checkbox'; state.checked = !!entry.enabled; state.setAttribute('aria-label', `${def.label}开关`);
            }
            const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'api-generation-reset'; reset.textContent = '重置'; reset.title = `恢复 ${def.label} 建议值`;
            const actions = document.createElement('div'); actions.className = 'api-generation-row-actions'; actions.append(state, reset);
            heading.append(titleBox, actions);

            const input = document.createElement('input');
            input.type = 'number';
            input.min = def.min;
            input.max = def.max;
            input.step = def.step;
            input.className = 'api-generation-value';
            input.setAttribute('aria-label', def.label);
            const valueWrap = document.createElement('div'); valueWrap.className = 'api-generation-value-wrap';
            let rangeInput = null;
            if (key === 'temperature') {
                valueWrap.classList.add('has-range');
                rangeInput = document.createElement('input'); rangeInput.type = 'range'; rangeInput.className = 'api-generation-range';
                rangeInput.min = def.min; rangeInput.max = def.max; rangeInput.step = def.step;
                rangeInput.setAttribute('aria-label', def.label + '滑块');
                valueWrap.append(rangeInput);
            }
            valueWrap.append(input);
            const support = document.createElement('div'); support.className = 'api-generation-support';
            const control = { row, state, input, rangeInput, support, reset };
            const updateValue = (commit = false) => {
                if (nodeStrategy && input.disabled) return;
                entry.value = readValue(input, def);
                if (nodeStrategy === 'custom' && state.value === 'inherit') {
                    state.value = entry.mode = 'on';
                    updateRow(key);
                }
                if (commit) syncValue(control, entry.value);
                else if (rangeInput) rangeInput.value = entry.value;
                notify();
                if (commit) options.onCommit?.();
            };
            rangeInput?.addEventListener('input', () => { input.value = rangeInput.value; updateValue(); });
            if (options.onCommit) rangeInput?.addEventListener('change', () => updateValue(true));
            input.addEventListener('input', () => updateValue());
            input.addEventListener('change', () => updateValue(true));
            state.addEventListener('change', () => {
                if (nodeMode) entry.mode = state.value; else entry.enabled = state.checked;
                if (nodeStrategy) refreshRow(key);
                else updateRow(key);
                notify();
                options.onCommit?.();
            });
            reset.addEventListener('click', () => {
                entry.value = cloneApiGenerationValue(def.defaultValue);
                syncValue(control, entry.value);
                notify();
                options.onCommit?.();
            });
            row.append(heading, valueWrap, support); container.appendChild(row);
            controls.set(key, control);
            refreshRow(key);
        });
    };
    const controller = {
        get() {
            const result = normalizeApiGenerationParams(params, nodeMode);
            if (nodeStrategy) return result;
            controls.forEach((control, key) => {
                const def = API_GENERATION_PARAMETER_DEFINITIONS[key];
                result[key].value = readValue(control.input, def);
                if (nodeMode) result[key].mode = control.state.value; else result[key].enabled = control.state.checked;
            });
            return result;
        },
        set(nextParams, legacyTemperature) { params = normalizeApiGenerationParams(nextParams, nodeMode, legacyTemperature); build(); notify(); },
        setProtocol(nextProtocol) { protocol = nextProtocol || 'openai_chat'; controls.forEach((_, key) => updateRow(key)); },
        setNodeStrategy(mode, mainSettings) {
            nodeStrategy = mode;
            inheritedParams = normalizeApiGenerationParams(mainSettings?.generationParams, false, mainSettings?.temperature);
            controls.forEach((_, key) => refreshRow(key));
        },
        resetValues() {
            Object.entries(API_GENERATION_PARAMETER_DEFINITIONS).forEach(([key, def]) => { params[key].value = cloneApiGenerationValue(def.defaultValue); });
            build(); notify();
        },
        disableAll() {
            Object.values(params).forEach(entry => { if (nodeMode) entry.mode = 'off'; else entry.enabled = false; });
            build(); notify();
        },
        inheritAll() {
            if (!nodeMode) return;
            Object.values(params).forEach(entry => { entry.mode = 'inherit'; });
            build(); notify();
        }
    };
    build();
    return controller;
}

function setupApiSettingsApp() {
    const fetchBtn = document.getElementById('fetch-models-btn');
    const modelSelect = document.getElementById('api-model');
    const providerSelect = document.getElementById('api-provider');
    const urlInput = document.getElementById('api-url');
    const keyInput = document.getElementById('api-key');
    const providerUrls = {
        newapi: '',
        deepseek: 'https://api.deepseek.com',
        claude: 'https://api.anthropic.com',
        gemini: 'https://generativelanguage.googleapis.com'
    };
    const behaviorControls = [
        ['onlineRoleEnabled', document.getElementById('online-role-switch'), true],
        ['chatTimeEnabled', document.getElementById('chat-time-switch'), true],
        ['timePerceptionEnabled', document.getElementById('time-perception-switch'), false],
        ['streamEnabled', document.getElementById('stream-switch'), true],
        ['quickReplyEnabled', document.getElementById('quick-reply-switch'), false],
        ['latestTurnProtectionEnabled', document.getElementById('latest-turn-protection-switch'), false]
    ];
    const settings = db.apiSettings || {};
    providerSelect.value = settings.provider || 'newapi';
    urlInput.value = settings.url || '';
    keyInput.value = settings.key || '';
    if (settings.model) modelSelect.replaceChildren(new Option(settings.model, settings.model));
    for (const [key, control, defaultValue] of behaviorControls) {
        control.checked = settings[key] === undefined ? defaultValue : settings[key];
    }

    const generationSummary = document.getElementById('api-generation-summary');
    const updateGenerationSummary = params => {
        if (!generationSummary) return;
        const enabled = Object.values(params || {}).filter(entry => entry.enabled).length;
        generationSummary.textContent = `${enabled} 项启用`;
    };
    const mainGenerationEditor = createApiGenerationParameterEditor(
        document.getElementById('api-generation-params'),
        settings.generationParams,
        {
            legacyTemperature: settings.temperature,
            protocol: apiProviderToGenerationProtocol(providerSelect.value),
            onChange: updateGenerationSummary,
            onCommit: saveMainApiSettings
        }
    );
    updateGenerationSummary(mainGenerationEditor?.get());
    window.setMainApiGenerationParams = (params, legacyTemperature) => mainGenerationEditor?.set(params, legacyTemperature);
    window.getMainApiGenerationParams = () => mainGenerationEditor?.get();
    window.updateMainApiGenerationProtocol = provider => mainGenerationEditor?.setProtocol(apiProviderToGenerationProtocol(provider));

    async function saveMainApiSettings() {
        if (!modelSelect.value) {
            showToast('请选择模型后保存！');
            return false;
        }
        if (BLOCKED_API_DOMAINS.some(domain => urlInput.value.includes(domain))) {
            showToast('该 API 站点已被屏蔽，无法保存！');
            return false;
        }
        const generationParams = mainGenerationEditor?.get() || normalizeApiGenerationParams(null, false);
        const changes = {
            provider: providerSelect.value,
            url: urlInput.value,
            key: keyInput.value,
            model: modelSelect.value,
            generationParams,
            temperature: Number(generationParams.temperature.value)
        };
        for (const [key, control] of behaviorControls) changes[key] = control.checked;

        return saveGlobalSettings(['apiSettings'], { apiSettings: changes });
    }
    window.saveMainApiSettings = saveMainApiSettings;

    document.getElementById('api-generation-reset-values')?.addEventListener('click', async () => {
        mainGenerationEditor?.resetValues();
        if (await saveMainApiSettings()) showToast('生成参数已恢复建议值');
    });
    document.getElementById('api-generation-disable-all')?.addEventListener('click', async () => {
        mainGenerationEditor?.disableAll();
        if (await saveMainApiSettings()) showToast('已关闭全部生成参数，由模型决定');
    });

    populateApiSelect();
    providerSelect.addEventListener('change', () => {
        urlInput.value = providerUrls[providerSelect.value] || '';
        mainGenerationEditor?.setProtocol(apiProviderToGenerationProtocol(providerSelect.value));
        saveMainApiSettings();
    });
    // 单独绑定模型的角色也可以使用时间设置，无需先填写默认主模型。
    for (const control of [urlInput, keyInput, modelSelect]) {
        control.addEventListener('change', saveMainApiSettings);
    }
    for (const [key, control, defaultValue] of behaviorControls) {
        if (key !== 'chatTimeEnabled' && key !== 'timePerceptionEnabled') {
            control.addEventListener('change', saveMainApiSettings);
            continue;
        }
        control.addEventListener('change', async () => {
            const checked = control.checked;
            const saved = await saveGlobalSettings(['apiSettings'], { apiSettings: { [key]: checked } });
            if (!saved && control.checked === checked) control.checked = db.apiSettings?.[key] ?? defaultValue;
        });
    }

    // 提取为全局函数以便复用
    window.fetchAndPopulateModels = async (showToastFlag = true) => {
        const provider = providerSelect.value;
        const enteredUrl = urlInput.value.trim();
        const apiKey = keyInput.value.trim();
        const connectionUnchanged = () => providerSelect.value === provider
            && urlInput.value.trim() === enteredUrl && keyInput.value.trim() === apiKey;

        if (!enteredUrl || !apiKey) {
            if (showToastFlag) showToast('请先填写API地址和密钥！');
            return;
        }

        if (BLOCKED_API_DOMAINS.some(domain => enteredUrl.includes(domain))) {
            if (showToastFlag) showToast('该 API 站点已被屏蔽，无法使用！');
            return;
        }

        const apiUrl = enteredUrl.replace(/\/$/, '');
        
        const endpoint = provider === 'gemini' 
            ? `${apiUrl}/v1beta/models?key=${getRandomValue(apiKey)}` 
            : `${apiUrl}/v1/models`;

        if (fetchBtn) {
            fetchBtn.classList.add('loading');
            fetchBtn.disabled = true;
        }

        try {
            const headers = provider === 'gemini' ? {} : { Authorization: `Bearer ${apiKey}` };
            const response = await fetch(endpoint, { ovoTrace: { path: '接口设置 › 主模型 › 读取模型列表' }, method: 'GET', headers });
            
            if (!response.ok) {
                const error = new Error(`网络响应错误: ${response.status}`);
                error.response = response;
                throw error;
            }

            const data = await response.json();
            if (!connectionUnchanged()) return;
            let models = [];
            
            if (provider !== 'gemini' && data.data) {
                models = data.data.map(e => e.id);
            } else if (provider === 'gemini' && data.models) {
                models = data.models.map(e => e.name.replace('models/', ''));
            }

            const currentModel = modelSelect.value;
            const options = models.map(model => new Option(model, model));
            if (!currentModel) {
                const placeholder = new Option(models.length ? '请选择模型' : '未找到任何模型', '');
                placeholder.disabled = true;
                options.unshift(placeholder);
            } else if (!models.includes(currentModel)) {
                options.unshift(new Option(currentModel, currentModel));
            }
            modelSelect.replaceChildren(...options);
            modelSelect.value = currentModel;
            if (showToastFlag) showToast(models.length ? '模型列表拉取成功！' : '未找到任何模型');
        } catch (err) {
            console.error(err);
            if (showToastFlag && connectionUnchanged()) showApiError(err);
        } finally {
            if (fetchBtn) {
                fetchBtn.classList.remove('loading');
                fetchBtn.disabled = false;
            }
        }
    };

    fetchBtn?.addEventListener('click', () => window.fetchAndPopulateModels(true));
    setupMainApiTest(() => ({
        provider: providerSelect.value,
        url: urlInput.value.trim(),
        key: keyInput.value.trim(),
        model: modelSelect.value
    }));
    
    // === 副API设置：总结API ===
    setupSubApiSettings('summary', 'summaryApiSettings', 'summaryApiPresets');
    
    // === 副API设置：后台活动API ===
    setupSubApiSettings('background', 'backgroundApiSettings', 'backgroundApiPresets');

    // === 副API设置：向量记忆 Embedding API ===
    setupSubApiSettings('vector', 'vectorApiSettings', 'vectorApiPresets');
    
    // === 副API设置：补齐人设API ===
    setupSubApiSettings('supplementPersona', 'supplementPersonaApiSettings', 'supplementPersonaApiPresets');
    
    setupSubApiSettings('relationshipReview', 'relationshipReviewApiSettings', 'relationshipReviewApiPresets');
    setupSubApiSettings('relationshipGeneration', 'relationshipGenerationApiSettings', 'relationshipGenerationApiPresets');

    // === 副API设置：偷看手机API ===
    setupSubApiSettings('peek', 'peekApiSettings', 'peekApiPresets');

    // === 副API设置：自动识图 API ===
    setupSubApiSettings('imageRecognition', 'imageRecognitionApiSettings', 'imageRecognitionApiPresets');
    
    if (db.imageRecognitionEnabled !== undefined) {
        document.getElementById('imageRecognition-enabled-switch').checked = db.imageRecognitionEnabled;
    } else {
        document.getElementById('imageRecognition-enabled-switch').checked = false; // 默认关闭
    }

    // === 副API设置：表情包识图 API ===
    setupSubApiSettings('stickerRecognition', 'stickerRecognitionApiSettings', 'stickerRecognitionApiPresets');

    // === 全局天气服务 API ===
    const weatherProviderEl = document.getElementById('weather-api-provider');
    const weatherKeyEl = document.getElementById('weather-api-key');
    const weatherKeyCont = document.getElementById('weather-api-key-container');
    const weatherSaveBtn = document.getElementById('weather-api-save-btn');

    if (weatherProviderEl) {
        if (db.weatherApiSettings) {
            weatherProviderEl.value = db.weatherApiSettings.provider || 'openmeteo';
            if (weatherKeyEl) weatherKeyEl.value = db.weatherApiSettings.key || '';
        }
        
        const updateWeatherKeyVisibility = () => {
            const provider = weatherProviderEl.value;
            if (provider === 'qweather' || provider === 'seniverse') {
                if (weatherKeyCont) weatherKeyCont.style.display = 'flex';
            } else {
                if (weatherKeyCont) weatherKeyCont.style.display = 'none';
            }
        };
        weatherProviderEl.addEventListener('change', updateWeatherKeyVisibility);
        updateWeatherKeyVisibility();

        if (weatherSaveBtn) {
            weatherSaveBtn.addEventListener('click', async () => {
                db.weatherApiSettings = {
                    provider: weatherProviderEl.value,
                    key: weatherKeyEl ? weatherKeyEl.value.trim() : ''
                };
                await saveGlobalSettings(['weatherApiSettings']);
                showToast('全局天气 API 设置已保存！');
            });
        }
    }

    // === NovelAI 生图 API 设置 ===
    setupNovelAiSettings();

    // === GPT 生图 API 设置 ===
    setupGptImageSettings();

    // === Google、Stability 与跨平台氛围组 ===
    setupAdditionalImageProviders();
    setupImageProviderOrder();
    setupImageAtmosphereGroups();

    // 自定义 API 节点与功能路由（旧 API 配置继续保留并作为未分配时的兼容路径）
    setupApiNodeManager();

    setupApiSettingsSearch();
    setupApiModelSearch();
}

function setupMainApiTest(readSettings) {
    const trigger = document.getElementById('api-main-test-open');
    const dialog = document.getElementById('api-main-test-dialog');
    if (!dialog || !trigger) return;

    const prompt = document.getElementById('api-main-test-prompt');
    const status = document.getElementById('api-main-test-status');
    const result = document.getElementById('api-main-test-result');
    const title = document.getElementById('api-main-test-result-title');
    const explanation = document.getElementById('api-main-test-explanation');
    const output = document.getElementById('api-main-test-output');
    const rawDetails = document.getElementById('api-main-test-raw');
    const rawOutput = document.getElementById('api-main-test-raw-output');
    const confirm = document.getElementById('api-main-test-confirm');
    const cancel = document.getElementById('api-main-test-close');
    const body = dialog.querySelector('.settings-dialog-body');
    let activeRequest;
    let returningThroughHistory = false;
    let pressedBackdrop = false;

    function resetResult() {
        result.hidden = true;
        output.textContent = rawOutput.textContent = '';
        rawDetails.open = false;
        status.textContent = '';
    }

    function showResult({ content, raw = '', reason = '' }, key) {
        const success = !reason;
        title.textContent = success ? '连接成功，模型已回复' : '测试失败';
        explanation.textContent = reason;
        explanation.hidden = success;
        output.textContent = maskMainApiTestKey(success ? content : raw, key);
        output.hidden = !output.textContent;
        rawOutput.textContent = success ? maskMainApiTestKey(raw, key) : '';
        rawDetails.hidden = !rawOutput.textContent;
        status.textContent = '';
        result.hidden = false;
        title.focus();
    }

    function closeDialog() {
        if (!dialog.open) return;
        activeRequest?.abort();
        activeRequest = null;
        dialog.close();
        trigger.focus({ preventScroll: true });
        resetResult();
        prompt.value = '';
        if (history.state?.ovoMainApiTest) {
            returningThroughHistory = true;
            history.back();
        }
    }

    trigger.addEventListener('click', () => {
        if (dialog.open || returningThroughHistory) return;
        resetResult();
        pressedBackdrop = false;
        prompt.value = '请回复 OK';
        prompt.removeAttribute('aria-invalid');
        prompt.readOnly = confirm.disabled = false;
        confirm.textContent = '确认测试';
        cancel.textContent = '取消';
        dialog.showModal();
        body.scrollTop = 0;
        if (!history.state?.ovoMainApiTest) {
            try {
                history.pushState({ ...history.state, ovoMainApiTest: true }, '');
            } catch (error) {
                if (error.name !== 'SecurityError') throw error;
            }
        }
    });

    prompt.addEventListener('input', () => {
        if (prompt.getAttribute('aria-invalid') !== 'true') return;
        prompt.removeAttribute('aria-invalid');
        status.textContent = '';
    });
    cancel.addEventListener('click', closeDialog);
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeDialog();
    });
    if (!('closedBy' in dialog)) {
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) closeDialog();
            pressedBackdrop = false;
        });
    }
    window.addEventListener('popstate', event => {
        returningThroughHistory = false;
        if (dialog.open && !event.state?.ovoMainApiTest) closeDialog();
    });

    confirm.addEventListener('click', async () => {
        if (!dialog.open || activeRequest) return;
        resetResult();
        const text = prompt.value;
        if (!text.trim()) {
            status.textContent = '请填写要发送的请求文字。';
            prompt.setAttribute('aria-invalid', 'true');
            prompt.focus();
            return;
        }

        const settings = readSettings();
        const request = new AbortController();
        activeRequest = request;
        prompt.readOnly = confirm.disabled = true;
        confirm.textContent = '测试中…';
        cancel.textContent = '关闭';
        status.textContent = '正在等待模型回复…';
        const timer = setTimeout(() => request.abort(new DOMException('测试请求超时（30 秒）', 'TimeoutError')), 30_000);
        try {
            const report = await requestMainApiTest(settings, text, request.signal);
            if (activeRequest === request) showResult(report, settings.key);
        } catch (error) {
            if (activeRequest === request) showResult({
                reason: request.signal.aborted
                    ? '30 秒内未收到完整回复。服务可能仍在处理这次请求。'
                    : '浏览器未能取得服务返回。请检查网络和接口地址，并确认服务允许从当前网页发起请求。',
                raw: String(error)
            }, settings.key);
        } finally {
            clearTimeout(timer);
            if (activeRequest === request) {
                activeRequest = null;
                prompt.readOnly = confirm.disabled = false;
                confirm.textContent = '确认测试';
            }
        }
    });
}

function maskMainApiTestKey(text, keys) {
    const secrets = keys.split(',').map(key => key.trim()).filter(Boolean)
        .flatMap(key => [key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1)])
        .sort((first, second) => second.length - first.length);
    // Replace in a single pass, so short keys cannot alter the masking text.
    const pattern = [...new Set(secrets)].map(secret => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return pattern ? text.replace(new RegExp(pattern, 'g'), '【密钥已隐藏】') : text;
}

async function requestMainApiTest(settings, text, signal) {
    if (!settings.url || !settings.key || !settings.model) {
        return { reason: '请先填写接口地址和密钥，并选择模型。' };
    }
    let address;
    try { address = new URL(settings.url); } catch { /* Show the form hint below. */ }
    if (!address || !['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) {
        return { reason: '请输入以 https:// 或 http:// 开头的接口地址，把密钥填在密钥栏。' };
    }
    if (BLOCKED_API_DOMAINS.some(domain => settings.url.includes(domain) || address.href.includes(domain))) {
        return { reason: '该站点已被屏蔽。' };
    }

    // The official Claude address uses its native interface. Custom addresses retain the default chat format.
    const apiProtocol = settings.provider === 'claude' && address.hostname === 'api.anthropic.com'
        ? 'anthropic' : settings.provider === 'gemini' ? 'gemini' : 'openai_chat';
    const config = { ...settings, apiProtocol, streamEnabled: false };
    const messages = [{ role: 'user', content: text }];
    const requestBody = apiProtocol === 'gemini'
        ? { messages, generationConfig: { maxOutputTokens: 256 } }
        : { model: config.model, messages, max_tokens: 256, stream: false };
    const prepared = prepareAiProviderRequest(config, requestBody, getApiConfigHeaders(config), getApiConfigEndpoint(config));
    const response = await fetch(prepared.endpoint, { ovoTrace: { path: '接口设置 › 主模型 › 测试生成' },
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.body),
        signal,
        redirect: 'manual'
    });
    if (response.type === 'opaqueredirect' || [301, 302, 303, 307, 308].includes(response.status)) {
        return {
            reason: '接口地址发生了跳转。请在设置里填写服务商提供的最终地址。',
            raw: response.status ? ['HTTP', response.status, response.statusText].filter(Boolean).join(' ') : response.type
        };
    }
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { /* Some gateways return plain text or event streams. */ }
    if (!response.ok || data?.error) {
        const statusLine = ['HTTP', response.status, response.statusText].filter(Boolean).join(' ');
        return { reason: explainMainApiTestError(response, data?.error), raw: raw ? `${statusLine}\n\n${raw}` : statusLine };
    }

    let content;
    try {
        if (data !== undefined) {
            content = extractAiProviderResponse(data, prepared.provider).content;
        } else if (/^data:/m.test(raw)) {
            content = await readStreamResponse(new Response(raw.replace(/\r\n/g, '\n')), prepared.provider);
        } else if (raw) {
            return { reason: '服务返回的数据格式无法识别。请检查接口地址和服务商设置。', raw };
        }
    } catch {
        return { reason: '服务返回的数据格式无法识别。请检查接口地址和服务商设置。', raw };
    }
    if (typeof content === 'string' && content.trim()) return { content, raw };
    return {
        reason: data?.promptFeedback?.blockReason
            ? '服务已经响应，但拦截了这次发送的文字。'
            : '服务已经响应，但没有返回可显示的模型文字。',
        raw: raw || `HTTP ${response.status}（空响应）`
    };
}

function explainMainApiTestError(response, error) {
    const code = [error?.code, error?.type, error?.status].join(' ');
    if (response.status === 402 || /insufficient_(?:\w+_)?quota|insufficient_balance|billing_hard_limit|quota_exceeded/i.test(code)) {
        return '服务商提示额度或余额不足，请检查账户的用量和余额。';
    }
    if (/model_not_found|invalid_model/i.test(code) || response.status === 404) {
        return '服务商找不到请求的模型或接口，请检查所选模型和接口地址。';
    }
    if (response.status === 429) return '请求频率或用量达到了服务商的限制，具体情况请查看原始报错。';
    if (response.ok) return '服务商返回了报错，具体原因请查看原始报错。';
    return getFriendlyErrorMessage({ response });
}

function setupApiSettingsSearch() {
    const screen = document.getElementById('api-settings-screen');
    const search = document.getElementById('api-settings-search-input');
    const status = document.getElementById('api-settings-search-status');
    if (!search || !status) return;
    const tabs = Array.from(screen.querySelectorAll('.api-seg-btn'));
    const panes = screen.querySelectorAll('.api-tab-pane');
    const cards = screen.querySelectorAll('.api-section-card');
    const scroller = screen.querySelector('.api-settings-scroll-content');
    const generationCard = screen.querySelector('details.api-generation-card');
    let generationOpenBeforeSearch;

    function renderSearch() {
        const query = search.value.trim().toLowerCase();
        const activeTab = tabs.find(tab => tab.classList.contains('active'))?.dataset.tab || 'chat';
        let matches = 0;
        for (const card of cards) {
            const values = Array.from(card.querySelectorAll('input[id$="-url"]:not([type="password"]), input[id$="-model"]:not([type="password"])'), input => input.value);
            const matching = !query || (!card.hidden && [card.textContent, ...values].some(text => text.toLowerCase().includes(query)));
            card.classList.toggle('settings-search-hidden', !matching);
            if (card === generationCard) {
                if (query && matching && generationOpenBeforeSearch === undefined) {
                    generationOpenBeforeSearch = generationCard.open;
                    generationCard.open = true;
                } else if ((!query || !matching) && generationOpenBeforeSearch !== undefined) {
                    generationCard.open = generationOpenBeforeSearch;
                    generationOpenBeforeSearch = undefined;
                }
            }
            if (matching) matches++;
        }
        for (const pane of panes) {
            pane.classList.toggle('active', query ? !!pane.querySelector('.api-section-card:not(.settings-search-hidden)') : pane.dataset.category === activeTab);
        }
        status.hidden = !query;
        status.textContent = matches ? `找到 ${matches} 组相关设置` : '没有找到匹配的 API 设置';
    }

    search.addEventListener('input', () => { renderSearch(); scroller.scrollTop = 0; });
    tabs.forEach(tab => tab.addEventListener('click', () => {
        tabs.forEach(button => button.classList.toggle('active', button === tab));
        search.value = '';
        renderSearch();
        scroller.scrollTop = 0;
    }));
    new MutationObserver(records => {
        if (search.value.trim() && records.some(record => record.target.closest?.('.api-section-card'))) renderSearch();
    }).observe(scroller, { childList: true, subtree: true, characterData: true });
}

function setupApiModelSearch() {
    const dialog = document.getElementById('api-model-search-dialog');
    if (!dialog) return;
    const search = document.getElementById('api-model-search-input');
    const status = document.getElementById('api-model-search-status');
    const results = document.getElementById('api-model-search-results');
    let modelSelect;
    const modelsObserver = new MutationObserver(renderModels);

    function renderModels() {
        const query = search.value.trim().toLowerCase();
        const models = Array.from(modelSelect.options).filter(option => option.value && !option.disabled);
        const matches = models.filter(option => option.label.toLowerCase().includes(query) || option.value.toLowerCase().includes(query));
        status.textContent = !models.length ? '请先拉取模型列表' : !matches.length ? '没有找到匹配的模型' : `显示 ${matches.length} / ${models.length} 个模型`;
        results.replaceChildren(...matches.map(option => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = option.label;
            button.setAttribute('aria-pressed', String(option.selected));
            button.addEventListener('click', () => {
                modelSelect.value = option.value;
                modelSelect.dispatchEvent(new Event('change', { bubbles: true }));
                dialog.close();
            });
            return button;
        }));
    }

    for (const [buttonId, selectId] of [['api-model-search-open', 'api-model'], ['api-node-model-search-open', 'api-node-model-results']]) {
        document.getElementById(buttonId)?.addEventListener('click', () => {
            modelSelect = document.getElementById(selectId);
            search.value = '';
            renderModels();
            modelsObserver.observe(modelSelect, { childList: true, subtree: true });
            dialog.showModal();
            search.focus();
        });
    }
    search.addEventListener('input', renderModels);
    dialog.addEventListener('close', () => modelsObserver.disconnect());
    document.getElementById('api-model-search-close').addEventListener('click', () => dialog.close());
}

const API_NODE_FEATURE_GROUPS = [
    ['聊天', ['chat', 'groupChat', 'background', 'call']],
    ['人脉', ['relationshipReview', 'relationshipGeneration']],
    ['内容', ['summary', 'journal', 'forum', 'theater', 'peek', 'shop', 'pomodoro', 'battery']],
    ['图片', ['imageChat', 'stickerVision', 'avatarVision', 'callVision']],
    ['扩展', ['memorySummary', 'webSearch']]
];

function setupApiNodeManager() {
    const list = document.getElementById('api-node-list');
    const editorScreen = document.getElementById('api-node-editor-screen');
    const form = document.getElementById('api-node-edit-form');
    if (!list || !editorScreen || !form || form.dataset.bound === '1') return;
    form.dataset.bound = '1';
    if (!Array.isArray(db.apiNodes)) db.apiNodes = [];
    if (!db.apiNodeRoutes || typeof db.apiNodeRoutes !== 'object') db.apiNodeRoutes = {};

    const featureBox = document.getElementById('api-node-feature-list');
    API_NODE_FEATURE_GROUPS.forEach(([groupName, keys]) => {
        const group = document.createElement('div');
        group.className = 'api-node-feature-group';
        const title = document.createElement('span');
        title.textContent = groupName;
        group.appendChild(title);
        keys.forEach(key => {
            const def = typeof API_NODE_FEATURES !== 'undefined' ? API_NODE_FEATURES[key] : null;
            if (!def) return;
            const label = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'checkbox'; input.name = 'api-node-feature'; input.value = key;
            label.append(input, document.createTextNode(def));
            group.appendChild(label);
        });
        featureBox.appendChild(group);
    });

    const fields = {
        id: 'api-node-id', name: 'api-node-name', protocol: 'api-node-protocol', url: 'api-node-url',
        key: 'api-node-key', model: 'api-node-model', enabled: 'api-node-enabled', streamMode: 'api-node-stream', authMode: 'api-node-auth',
        chatEndpoint: 'api-node-chat-endpoint', modelEndpoint: 'api-node-model-endpoint',
        customHeaders: 'api-node-headers', customBody: 'api-node-body', generationParamMode: 'api-node-generation-mode'
    };
    const el = key => document.getElementById(fields[key]);
    const status = document.getElementById('api-node-form-status');
    const setStatus = (message, error = false) => {
        status.textContent = message || '';
        status.classList.toggle('error', error);
    };
    const nodeGenerationEditor = createApiGenerationParameterEditor(
        document.getElementById('api-node-generation-params'), null,
        { nodeMode: true, protocol: 'openai_chat' }
    );
    const generationStrategy = el('generationParamMode');
    const generationHint = document.createElement('p');
    generationHint.id = 'api-node-generation-hint';
    generationHint.className = 'api-node-generation-hint';
    generationHint.setAttribute('aria-live', 'polite');
    generationStrategy.setAttribute('aria-describedby', generationHint.id);
    generationStrategy.closest('label').after(generationHint);
    const generationReset = document.getElementById('api-node-generation-reset');
    const updateNodeGenerationControls = () => {
        const mode = generationStrategy.value || 'inherit';
        nodeGenerationEditor?.setNodeStrategy(mode, db.apiSettings);
        generationReset.disabled = mode !== 'custom';
        generationHint.textContent = {
            inherit: '使用默认主 API 的参数。切换到「节点独立设置」可调整。',
            custom: '直接修改支持的参数即可启用该项，其他参数可继续继承。',
            provider: '生成参数由渠道决定。切换到「节点独立设置」可调整。'
        }[mode];
    };
    generationStrategy.addEventListener('change', updateNodeGenerationControls);
    el('protocol')?.addEventListener('change', () => nodeGenerationEditor?.setProtocol(el('protocol').value || 'openai_chat'));
    generationReset.addEventListener('click', () => { nodeGenerationEditor?.inheritAll(); showToast('节点参数已恢复为逐项继承'); });
    updateNodeGenerationControls();
    let editorSnapshot = '';
    let roleEditorContext = null;
    let ownerCharacterId = null;
    const snapshotEditor = () => JSON.stringify({
        fields: Object.keys(fields).map(key => el(key)?.value || ''),
        features: Array.from(document.querySelectorAll('input[name="api-node-feature"]')).map(input => input.checked),
        generationParams: nodeGenerationEditor?.get()
    });
    const close = async (force = false, savedNode = null) => {
        if (!force && editorScreen.classList.contains('active') && snapshotEditor() !== editorSnapshot) {
            if (typeof customConfirm !== 'function') return showToast('请先保存节点或使用页面内取消按钮');
            const discard = await customConfirm('当前节点有尚未保存的修改，确定放弃并返回吗？', '放弃修改');
            if (!discard) return;
        }
        setStatus('');
        if (typeof switchScreen === 'function') switchScreen(roleEditorContext?.returnScreen || 'api-settings-screen');
        const callback = roleEditorContext?.onClose;
        roleEditorContext = null;
        if (callback) callback(savedNode);
    };
    const open = (node, context = null) => {
        roleEditorContext = context;
        ownerCharacterId = node?.ownerCharacterId || context?.ownerCharacterId || null;
        form.reset();
        const resultRow = document.getElementById('api-node-model-results-row');
        if (resultRow) resultRow.hidden = true;
        Object.keys(fields).forEach(key => { if (el(key)) el(key).value = ''; });
        document.querySelectorAll('input[name="api-node-feature"]').forEach(input => { input.checked = false; });
        if (node) {
            Object.keys(fields).forEach(key => {
                if (!el(key)) return;
                if (key === 'enabled') el(key).value = node.enabled === true ? 'enabled' : 'paused';
                else if (key === 'streamMode') el(key).value = node.streamMode || (node.streamEnabled === true ? 'enabled' : node.streamEnabled === false ? 'disabled' : 'inherit');
                else if (key === 'customHeaders' || key === 'customBody') el(key).value = node[key] ? JSON.stringify(node[key], null, 2) : '';
                else el(key).value = node[key] || '';
            });
            el('generationParamMode').value = node.generationParamMode || 'inherit';
            nodeGenerationEditor?.set(node.generationParams);
            document.querySelectorAll('input[name="api-node-feature"]').forEach(input => {
                input.checked = Array.isArray(node.features) && node.features.includes(input.value);
            });
            document.getElementById('api-node-editor-title').textContent = '编辑 API 节点';
        } else {
            document.getElementById('api-node-editor-title').textContent = '新建 API 节点';
            el('generationParamMode').value = 'inherit';
            nodeGenerationEditor?.set(null);
        }
        nodeGenerationEditor?.setProtocol(el('protocol').value || 'openai_chat');
        updateNodeGenerationControls();
        if (typeof switchScreen === 'function') switchScreen('api-node-editor-screen');
        const content = editorScreen.querySelector('.content');
        if (content) content.scrollTop = 0;
        editorSnapshot = snapshotEditor();
    };

    const parseJson = (value, label) => {
        if (!value.trim()) return null;
        try { return JSON.parse(value); }
        catch (_) { throw new Error(`${label}不是有效 JSON`); }
    };
    const readDraft = () => ({
        id: el('id').value || `api_node_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: el('name').value.trim(), protocol: el('protocol').value, url: el('url').value.trim().replace(/\/$/, ''),
        key: el('key').value.trim(), model: el('model').value.trim(), enabled: el('enabled').value === 'enabled', streamMode: el('streamMode').value,
        streamEnabled: el('streamMode').value === 'enabled' ? true : el('streamMode').value === 'disabled' ? false : undefined,
        authMode: el('authMode').value, chatEndpoint: el('chatEndpoint').value.trim(), modelEndpoint: el('modelEndpoint').value.trim(),
        customHeaders: parseJson(el('customHeaders').value, '自定义请求头'),
        customBody: parseJson(el('customBody').value, '自定义请求体'),
        generationParamMode: el('generationParamMode').value || 'inherit',
        ownerCharacterId,
        generationParams: nodeGenerationEditor?.get() || normalizeApiGenerationParams(null, true),
        features: Array.from(document.querySelectorAll('input[name="api-node-feature"]:checked')).map(input => input.value)
    });

    const render = () => {
        list.replaceChildren();
        if (!db.apiNodes.length) {
            const empty = document.createElement('p'); empty.className = 'api-node-empty';
            empty.textContent = '尚未创建节点。下方原 API 配置仍照常使用。'; list.appendChild(empty);
        }
        db.apiNodes.forEach(node => {
            const card = document.createElement('article'); card.className = `api-node-card ${node.enabled ? '' : 'paused'}`;
            const body = document.createElement('div'); body.className = 'api-node-card-main';
            const heading = document.createElement('div'); heading.className = 'api-node-card-title';
            const name = document.createElement('strong'); name.textContent = node.name;
            const badge = document.createElement('span'); badge.className = 'api-node-state'; badge.textContent = node.enabled ? '启用' : '暂停';
            heading.append(name, badge);
            const meta = document.createElement('div'); meta.className = 'api-node-card-meta'; meta.textContent = `${node.protocol || '未选协议'} · ${node.model || '未选模型'}`;
            const features = document.createElement('div'); features.className = 'api-node-card-meta';
            features.textContent = node.features?.length ? node.features.map(k => API_NODE_FEATURES[k] || k).join('、') : '未分配功能';
            const generation = document.createElement('div'); generation.className = 'api-node-card-meta';
            const generationMode = node.generationParamMode || 'inherit';
            if (generationMode === 'inherit') generation.textContent = '生成参数：继承默认主 API';
            else if (generationMode === 'provider') generation.textContent = '生成参数：全部交给渠道';
            else {
                const enabledNames = Object.entries(normalizeApiGenerationParams(node.generationParams, true))
                    .filter(([, entry]) => entry.mode === 'on').map(([key]) => API_GENERATION_PARAMETER_DEFINITIONS[key].apiName);
                generation.textContent = enabledNames.length ? `节点参数：${enabledNames.join('、')}` : '节点参数：按项继承或禁用';
            }
            body.append(heading, meta, features, generation);
            if (typeof window.RoleApiBindings !== 'undefined') {
                const refs = window.RoleApiBindings.references(node.id);
                const bindings = document.createElement('div'); bindings.className = 'api-node-card-meta';
                bindings.textContent = refs.length ? `角色／群绑定：${refs.length} 处` : '尚未绑定角色';
                body.appendChild(bindings);
            }
            const actions = document.createElement('div'); actions.className = 'api-node-card-actions';
            const button = (text, handler) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-small'; b.textContent = text; b.addEventListener('click', handler); return b; };
            const bindButton = button('绑定', event => node.ownerCharacterId
                ? window.RoleApiSettings.open('role', { target: db.characters.find(char => char.id === node.ownerCharacterId) })
                : window.RoleApiSettings.open('bulk', { nodeId: node.id, trigger: event.currentTarget }));
            bindButton.dataset.apiNodeBind = node.id;
            actions.append(
                button('编辑', () => open(node)),
                bindButton,
                button('复制', async () => { db.apiNodes.push({ ...JSON.parse(JSON.stringify(node)), id: `api_node_${Date.now()}`, name: `${node.name} 副本`, features: [] }); await saveGlobalSettings(['apiNodes']); render(); showToast('已复制，功能分配留空'); }),
                button('删除', async e => {
                    if (e.currentTarget.dataset.confirm !== '1') {
                        const target = e.currentTarget;
                        target.dataset.confirm = '1'; target.textContent = '再点确认';
                        const count = window.RoleApiBindings?.references(node.id).length || 0;
                        if (count) showToast(`此 API 有 ${count} 处角色／群绑定，删除后将显示失效；可先替换绑定`, 6000);
                        setTimeout(() => { if (target.isConnected) { delete target.dataset.confirm; target.textContent = '删除'; } }, 3000);
                        return;
                    }
                    db.apiNodes = db.apiNodes.filter(item => item.id !== node.id);
                    Object.keys(db.apiNodeRoutes).forEach(key => { if (db.apiNodeRoutes[key]?.primaryNodeId === node.id) delete db.apiNodeRoutes[key].primaryNodeId; });
                    await saveGlobalSettings(['apiNodes', 'apiNodeRoutes']); render(); showToast('节点已删除，原 API 配置未受影响');
                })
            );
            card.append(body, actions); list.appendChild(card);
        });
        renderApiNodeConflicts();
    };

    form.addEventListener('submit', async event => {
        event.preventDefault();
        try {
            const draft = readDraft();
            const previous = db.apiNodes.find(item => item.id === draft.id);
            const node = { ...previous, ...draft };
            if (!node.name || !node.protocol || !node.url || !node.model || !el('enabled').value || !node.streamMode) throw new Error('请完成所有必选项');
            if (typeof BLOCKED_API_DOMAINS !== 'undefined' && BLOCKED_API_DOMAINS.some(domain => node.url.includes(domain))) throw new Error('该 API 站点已被屏蔽');
            const index = db.apiNodes.findIndex(item => item.id === node.id);
            if (index >= 0) db.apiNodes[index] = node; else db.apiNodes.push(node);
            const oldNodes = db.apiNodes.slice();
            if (index >= 0) oldNodes[index] = previous; else oldNodes.pop();
            if (await saveGlobalSettings(['apiNodes']) === false) { db.apiNodes = oldNodes; throw new Error('API 节点保存失败'); }
            await close(true, node); render(); showToast('API 节点已保存');
        } catch (error) { setStatus(error.message, true); }
    });
    document.getElementById('api-node-add-btn').addEventListener('click', () => open(null));
    document.getElementById('api-node-cancel-btn').addEventListener('click', () => close());
    document.getElementById('api-node-back-btn').addEventListener('click', event => {
        // This back button has draft-confirmation behavior of its own. Keep the
        // global delegated .back-btn handler from switching to a null target.
        event.preventDefault();
        event.stopPropagation();
        close();
    });
    document.getElementById('api-node-fetch-models').addEventListener('click', () => fetchApiNodeModels(readDraft, setStatus));
    document.getElementById('api-node-model-results').addEventListener('change', event => { el('model').value = event.target.value; });
    document.getElementById('api-node-test-btn').addEventListener('click', async () => {
        try { const node = readDraft(); await testApiNode(node); setStatus('连接成功，服务返回了有效响应'); }
        catch (error) { setStatus(`连接失败：${error.message}`, true); }
    });
    render();
    window.openApiNodeEditor = open;
    window.refreshApiNodeList = render;
}

function renderApiNodeConflicts() {
    const box = document.getElementById('api-node-conflicts');
    if (!box) return;
    box.replaceChildren();
    Object.keys(API_NODE_FEATURES).forEach(feature => {
        const nodes = (db.apiNodes || []).filter(node => !node.ownerCharacterId && node.enabled && node.features?.includes(feature));
        if (nodes.length < 2) return;
        const route = db.apiNodeRoutes?.[feature] || {};
        const row = document.createElement('div'); row.className = 'api-node-route';
        const label = document.createElement('span'); label.className = 'api-node-route-label'; label.textContent = `${API_NODE_FEATURES[feature]}有 ${nodes.length} 个节点，请指定路由`;
        const primary = document.createElement('select');
        primary.innerHTML = '<option value="">请选择主节点</option>';
        nodes.forEach(node => { const option = document.createElement('option'); option.value = node.id; option.textContent = node.name; primary.appendChild(option); });
        primary.value = nodes.some(node => node.id === route.primaryNodeId) ? route.primaryNodeId : '';
        const failure = document.createElement('select');
        failure.innerHTML = '<option value="">请选择失败处理</option><option value="manual">报错后由用户处理</option><option value="automatic">按节点列表自动尝试</option><option value="error">立即停止并报错</option>';
        failure.value = route.failureMode || '';
        const parameterMode = document.createElement('select');
        parameterMode.innerHTML = '<option value="node">参数跟随节点</option><option value="global">参数跟随主 API</option><option value="provider">参数交给渠道</option>';
        parameterMode.value = route.parameterMode || 'node';
        const save = async () => {
            db.apiNodeRoutes[feature] = { primaryNodeId: primary.value, failureMode: failure.value, parameterMode: parameterMode.value };
            await saveGlobalSettings(['apiNodeRoutes']); showToast('节点路由已保存');
        };
        primary.addEventListener('change', save); failure.addEventListener('change', save); parameterMode.addEventListener('change', save);
        row.append(label, primary, failure, parameterMode); box.appendChild(row);
    });
}

async function fetchApiNodeModels(readDraft, setStatus) {
    try {
        const node = readDraft();
        if (!node.protocol || !node.url) throw new Error('请先选择协议并填写地址');
        const result = await requestApiNodeModels(node);
        const select = document.getElementById('api-node-model-results'); select.replaceChildren();
        result.forEach(model => { const option = document.createElement('option'); option.value = model; option.textContent = model; select.appendChild(option); });
        const resultRow = document.getElementById('api-node-model-results-row');
        if (resultRow) resultRow.hidden = !result.length;
        if (result.length) { select.value = result[0]; document.getElementById('api-node-model').value = result[0]; }
        setStatus(result.length ? `已拉取 ${result.length} 个模型` : '接口未返回模型', !result.length);
    } catch (error) { setStatus(error.message, true); }
}

async function requestApiNodeModels(node) {
    let endpoint = node.modelEndpoint || `${node.url}/v1/models`;
    endpoint = endpoint.replace(/\{model\}/g, encodeURIComponent(node.model || '')).replace(/\{key\}/g, encodeURIComponent(getRandomValue(node.key || '')));
    if (node.protocol === 'gemini' && !node.modelEndpoint) endpoint = `${node.url}/v1beta/models?key=${encodeURIComponent(getRandomValue(node.key))}`;
    const headers = buildApiNodeHeaders(node, node.protocol !== 'gemini');
    const response = await fetch(endpoint, { ovoTrace: { path: '接口设置 › 节点 › 读取模型列表' }, headers });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${await response.text()}`);
    const data = await response.json();
    return node.protocol === 'gemini' ? (data.models || []).map(item => item.name?.replace('models/', '')).filter(Boolean) : (data.data || data.models || []).map(item => item.id || item.name).filter(Boolean);
}

function buildApiNodeHeaders(node, json = true) {
    const headers = json ? { 'Content-Type': 'application/json' } : {};
    if (node.authMode === 'x-api-key' || node.protocol === 'anthropic') headers['x-api-key'] = getRandomValue(node.key || '');
    else if (node.authMode !== 'none' && node.protocol !== 'gemini' && node.key) headers.Authorization = `Bearer ${getRandomValue(node.key)}`;
    if (node.protocol === 'anthropic') headers['anthropic-version'] = '2023-06-01';
    return Object.assign(headers, node.customHeaders || {});
}

async function testApiNode(node) {
    if (!node.protocol || !node.url || !node.model) throw new Error('请先完成协议、地址和模型');
    const config = { ...apiNodeToConfig(node), generationParams: null };
    let endpoint = config.chatEndpoint || `${config.url}/v1/chat/completions`;
    let headers = buildApiNodeHeaders(node);
    if (node.protocol === 'anthropic' && !config.chatEndpoint) endpoint = `${config.url}/v1/messages`;
    if (node.protocol === 'gemini' && !config.chatEndpoint) endpoint = `${config.url}/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(getRandomValue(config.key))}`;
    const body = { model: config.model, messages: [{ role: 'user', content: '请只回复 OK' }], max_tokens: 8, stream: false };
    await fetchAiResponse(config, body, headers, endpoint, false, null, { path: '接口设置 › 测试节点连接', taskId: node.id });
}

// 提取为全局函数以便复用
window.fetchAndPopulateGptModels = async (showToastFlag = true) => {
    const urlEl = document.getElementById('gpt-image-url');
    const keyEl = document.getElementById('gpt-image-key');
    const modelEl = document.getElementById('gpt-image-model');
    const modelSelectEl = document.getElementById('gpt-image-model-select');
    const fetchModelsBtn = document.getElementById('gpt-image-fetch-models-btn');

    // 如果是通过自动调用且没有 DOM，尝试从 db 中读取
    const apiUrl = urlEl ? urlEl.value.trim() : (db.gptImageSettings?.url || '');
    const apiKey = keyEl ? keyEl.value.trim() : (db.gptImageSettings?.key || '');

    if (!apiUrl || !apiKey) {
        if (showToastFlag) showToast('请先填写 GPT API 地址和 Key');
        return;
    }

    const blockedDomains = (typeof BLOCKED_API_DOMAINS !== 'undefined') ? BLOCKED_API_DOMAINS : [];
    if (blockedDomains.some(d => apiUrl.includes(d))) {
        if (showToastFlag) showToast('该API站点已被屏蔽');
        return;
    }

    const endpoint = `${apiUrl.replace(/\/$/, '')}/v1/models`;
    let origText = '';
    if (fetchModelsBtn) {
        fetchModelsBtn.disabled = true;
        origText = fetchModelsBtn.textContent;
        fetchModelsBtn.textContent = '拉取中…';
    }

    try {
        const resp = await fetch(endpoint, { ovoTrace: { path: '生图设置 › 读取模型列表' }, headers: { 'Authorization': `Bearer ${apiKey}` } });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        const models = (json.data || []).map(m => m.id).filter(Boolean).sort();
        
        if (!models.length) {
            if (showToastFlag) showToast('未找到可用模型');
            if (modelSelectEl) modelSelectEl.innerHTML = '<option value="">未找到任何模型</option>';
            return;
        }

        const cur = modelEl ? modelEl.value : (db.gptImageSettings?.model || '');
        if (modelSelectEl) {
            modelSelectEl.innerHTML = '<option value="">— 请选择 —</option>';
            models.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m;
                opt.textContent = m;
                modelSelectEl.appendChild(opt);
            });
            if (models.includes(cur)) modelSelectEl.value = cur;
        }
        if (showToastFlag) showToast(`成功拉取 ${models.length} 个模型`);
    } catch (err) {
        console.error('[GPT Image] 拉取模型失败:', err);
        if (showToastFlag) showToast('拉取模型失败：' + (err.message || '未知错误'));
        if (modelSelectEl) modelSelectEl.innerHTML = '<option value="">拉取失败</option>';
    } finally {
        if (fetchModelsBtn) {
            fetchModelsBtn.disabled = false;
            fetchModelsBtn.textContent = origText;
        }
    }
};

// --- 预设管理 ---
