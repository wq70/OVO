// js/modules/tts_settings.js
// TTS 设置管理

const TTSSettings = {
    init: function() {
        this.bindEvents();
        this.loadSettings();
    },

    bindEvents: function() {
        // 保存 TTS 配置按钮
        const saveTTSBtn = document.getElementById('save-minimax-tts-btn');
        if (saveTTSBtn) {
            saveTTSBtn.addEventListener('click', () => this.saveTTSConfig());
        }

        // 测试 TTS 按钮
        const testTTSBtn = document.getElementById('test-minimax-tts-btn');
        if (testTTSBtn) {
            testTTSBtn.addEventListener('click', () => this.testTTS());
        }
        document.getElementById('test-user-tts-btn')?.addEventListener('click', () => this.testTTS(true));
        for (const type of ['char', 'user']) {
            const prefix = type === 'user' ? 'elevenlabs-user-' : 'elevenlabs-';
            const user = type === 'user';
            for (const id of [user ? 'minimax-user-tts-model' : 'minimax-tts-model', user ? 'fish-user-model' : 'fish-model', prefix + 'model']) {
                const select = document.getElementById(id);
                select?.addEventListener('change', () => this.toggleManualModel(select, true));
            }
            document.getElementById(user ? 'volcengine-user-version' : 'volcengine-version')?.addEventListener('change', () => this.toggleVolcVersion(type));
            document.getElementById(prefix + 'select-voice')?.addEventListener('click', () => {
                try { VoiceSelector.showElevenModal(type, this.readElevenFields(type), prefix + 'voice-id'); }
                catch (error) { showToast(error.message); }
            });
            document.getElementById(prefix + 'load-models')?.addEventListener('click', () => this.loadElevenModels(type));
        }

        // 语速滑块实时显示
        const speedInput = document.getElementById('setting-tts-speed');
        const speedValueSpan = document.getElementById('setting-tts-speed-value');
        if (speedInput && speedValueSpan) {
            speedInput.addEventListener('input', () => { speedValueSpan.textContent = speedInput.value; });
        }
        const userSpeedInput = document.getElementById('setting-user-tts-speed');
        const userSpeedValueSpan = document.getElementById('setting-user-tts-speed-value');
        if (userSpeedInput && userSpeedValueSpan) {
            userSpeedInput.addEventListener('input', () => { userSpeedValueSpan.textContent = userSpeedInput.value; });
        }
    },

        toggleManualModel(select, focus = false) {
            if (!select) return;
            const row = document.getElementById(select.id + '-row');
            if (!row) return;
            row.hidden = select.value !== '__custom__';
            if (focus && !row.hidden) document.getElementById(select.id + '-custom')?.focus();
        },

        readModel(id, fallback) {
            const select = document.getElementById(id);
            if (select?.value !== '__custom__') return select?.value?.trim() || fallback;
            const input = document.getElementById(id + '-custom');
            const model = input?.value.trim();
            if (!model || model === '__custom__' || /[\r\n]/.test(model)) {
                const user = id.includes('-user-');
                const provider = document.getElementById(user ? 'user-tts-provider' : 'tts-provider')?.value || 'minimax';
                // 切换其他平台时，隐藏的空白自填框不能挡住当前配置的保存。
                if (!id.startsWith(provider + '-')) {
                    const old = user ? TTSService.userConfig : TTSService.config;
                    const field = id.startsWith('fish-') ? 'fishModel' : id.startsWith('elevenlabs-') ? 'elevenModel' : 'model';
                    return old[field] || fallback;
                }
                const details = input?.closest?.('details');
                if (details) details.open = true;
                input?.focus();
                throw new Error('请填写完整的自定义语音模型名，或改选列表中的模型');
            }
            return model;
        },

        setModel(select, value) {
            if (!select) return;
            const input = document.getElementById(select.id + '-custom');
            if (!input) return this.setSelectValue(select, value);
            const known = [...select.options].some(item => item.value === value && value !== '__custom__');
            select.value = known ? value : '__custom__';
            input.value = known ? '' : value;
            this.toggleManualModel(select);
        },

        // 加载 TTS 全局配置（角色 + 用户）
        loadSettings: function() {
            try {
                const config = MinimaxTTSService.config;
                const enabledInput = document.getElementById('minimax-tts-enabled');
                const providerSelect = document.getElementById('tts-provider');
                const groupIdInput = document.getElementById('minimax-group-id');
                const apiKeyInput = document.getElementById('minimax-api-key');
                const domainSelect = document.getElementById('minimax-domain');
                const modelSelect = document.getElementById('minimax-tts-model');
                
                if (enabledInput) enabledInput.checked = config.enabled || false;
                if (providerSelect) {
                    providerSelect.value = config.provider || 'minimax';
                    this.toggleProviderConfig('char', config.provider || 'minimax');
                    providerSelect.addEventListener('change', (e) => this.toggleProviderConfig('char', e.target.value));
                }

                if (groupIdInput) groupIdInput.value = config.groupId || '';
                if (apiKeyInput) apiKeyInput.value = config.apiKey || '';
                this.setSelectValue(domainSelect, config.domain || 'api.minimax.cn');
                this.setModel(modelSelect, config.model || 'speech-2.8-hd');
                this.loadVolcengineFields('char', config);
                this.loadElevenFields('char', config);
                this.loadFishFields('char', config);

                const userConfig = MinimaxTTSService.userConfig;
                const userEnabledInput = document.getElementById('minimax-user-tts-enabled');
                const userProviderSelect = document.getElementById('user-tts-provider');
                const userGroupIdInput = document.getElementById('minimax-user-group-id');
                const userApiKeyInput = document.getElementById('minimax-user-api-key');
                const userDomainSelect = document.getElementById('minimax-user-domain');
                const userModelSelect = document.getElementById('minimax-user-tts-model');

                if (userEnabledInput) userEnabledInput.checked = userConfig.enabled || false;
                if (userProviderSelect) {
                    userProviderSelect.value = userConfig.provider || 'minimax';
                    this.toggleProviderConfig('user', userConfig.provider || 'minimax');
                    userProviderSelect.addEventListener('change', (e) => this.toggleProviderConfig('user', e.target.value));
                }

                if (userGroupIdInput) userGroupIdInput.value = userConfig.groupId || '';
                if (userApiKeyInput) userApiKeyInput.value = userConfig.apiKey || '';
                this.setSelectValue(userDomainSelect, userConfig.domain || 'api.minimax.cn');
                this.setModel(userModelSelect, userConfig.model || 'speech-2.8-hd');
                this.loadVolcengineFields('user', userConfig);
                this.loadElevenFields('user', userConfig);
                this.loadFishFields('user', userConfig);
            } catch (err) {
                console.error('[TTSSettings] 加载设置失败:', err);
            }
        },

        toggleProviderConfig: function(type, provider) {
            const prefix = type === 'user' ? 'minimax-user-' : 'minimax-';
            const minimaxWrap = document.getElementById(`${prefix}tts-config-wrap`);
            const volcWrap = document.getElementById(type === 'user' ? 'volcengine-user-tts-config-wrap' : 'volcengine-tts-config-wrap');
            if (minimaxWrap) minimaxWrap.style.display = provider === 'minimax' ? 'block' : 'none';
            if (volcWrap) volcWrap.style.display = provider === 'volcengine' ? 'block' : 'none';
            const elevenWrap = document.getElementById(type === 'user' ? 'elevenlabs-user-tts-config-wrap' : 'elevenlabs-tts-config-wrap');
            if (elevenWrap) elevenWrap.style.display = provider === 'elevenlabs' ? 'block' : 'none';
            const fishWrap = document.getElementById(type === 'user' ? 'fish-user-config-wrap' : 'fish-config-wrap');
            if (fishWrap) {
                fishWrap.hidden = provider !== 'fish';
                if (fishWrap.hidden) fishWrap.open = false;
            }
        },

        readFishFields: function(type) {
            const prefix = type === 'user' ? 'fish-user-' : 'fish-';
            const read = id => document.getElementById(prefix + id)?.value.trim() || '';
            return { fishApiKey: read('api-key'), fishVoiceId: read('voice-id'),
                fishModel: this.readModel(prefix + 'model', 'fish-audio/s2.1-pro-free') };
        },

        loadFishFields: function(type, config) {
            const prefix = type === 'user' ? 'fish-user-' : 'fish-';
            for (const [id, value] of Object.entries({
                'api-key': config.fishApiKey || '',
                'voice-id': config.fishVoiceId || ''
            })) {
                const input = document.getElementById(prefix + id);
                if (input) input.value = value;
            }
            this.setModel(document.getElementById(prefix + 'model'), config.fishModel || 'fish-audio/s2.1-pro-free');
        },

        setSelectValue: function(select, value) {
            if (!select) return;
            if (![...select.options].some(option => option.value === value)) {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = value;
                select.appendChild(option);
            }
            select.value = value;
        },

        readElevenFields: function(type) {
            const prefix = type === 'user' ? 'elevenlabs-user-' : 'elevenlabs-';
            const read = suffix => document.getElementById(prefix + suffix)?.value?.trim() || '';
            return { elevenApiKey: read('api-key'), elevenModel: this.readModel(prefix + 'model', 'eleven_multilingual_v2'),
                elevenVoiceId: read('voice-id'), elevenUrl: read('url') || 'https://api.elevenlabs.io',
                elevenTagMode: read('tag-mode') === 'custom' ? 'custom' : 'preset',
                elevenShowTagsInTranscript: document.getElementById(prefix + 'show-tags')?.checked === true };
        },

        loadElevenFields: function(type, config) {
            const prefix = type === 'user' ? 'elevenlabs-user-' : 'elevenlabs-';
            const values = { 'api-key': config.elevenApiKey || '', 'voice-id': config.elevenVoiceId || '',
                'url': config.elevenUrl || 'https://api.elevenlabs.io' };
            Object.entries(values).forEach(([suffix, value]) => {
                const input = document.getElementById(prefix + suffix);
                if (input) input.value = value;
            });
            this.setModel(document.getElementById(prefix + 'model'), config.elevenModel || 'eleven_multilingual_v2');
            const tagMode = document.getElementById(prefix + 'tag-mode');
            if (tagMode) tagMode.value = config.elevenTagMode === 'custom' ? 'custom' : 'preset';
            const showTags = document.getElementById(prefix + 'show-tags');
            if (showTags) showTags.checked = config.elevenShowTagsInTranscript === true;
        },

        loadElevenModels: async function(type) {
            const prefix = type === 'user' ? 'elevenlabs-user-' : 'elevenlabs-';
            const button = document.getElementById(prefix + 'load-models');
            if (button?.disabled) return;
            const cfg = {
                elevenApiKey: document.getElementById(prefix + 'api-key')?.value.trim(),
                elevenUrl: document.getElementById(prefix + 'url')?.value.trim()
            };
            if (!cfg.elevenApiKey) return showToast('请先填写 ElevenLabs API Key');
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);
            if (button) { button.disabled = true; button.textContent = '读取中'; }
            try {
                const response = await fetch(`${TTSService._elevenBaseUrl(cfg)}/v1/models`, { ovoTrace: { path: '语音 › 读取模型列表' },
                    headers: { 'xi-api-key': cfg.elevenApiKey }, signal: controller.signal
                });
                if (!response.ok) throw await TTSService._elevenError(response);
                const models = await response.json();
                if (!Array.isArray(models)) throw new Error('模型列表格式不正确');
                const select = document.getElementById(prefix + 'model');
                const selected = select.value;
                for (const model of models.filter(item => item.can_do_text_to_speech && item.model_id && item.model_id !== '__custom__')) {
                    if (![...select.options].some(option => option.value === model.model_id)) {
                        const option = document.createElement('option');
                        option.value = model.model_id;
                        option.textContent = model.name || model.model_id;
                        select.insertBefore(option, select.querySelector('option[value="__custom__"]'));
                    }
                }
                select.value = selected;
                showToast('语音模型已读取');
            } catch (err) {
                showToast(err.name === 'AbortError' ? '读取模型超时，请重试或使用已有模型' : err.message);
            } finally {
                clearTimeout(timeout);
                if (button) { button.disabled = false; button.textContent = '读取'; }
            }
        },

        toggleVolcVersion(type) {
            const prefix = type === 'user' ? 'volcengine-user-' : 'volcengine-';
            const v3 = document.getElementById(prefix + 'version')?.value === '3';
            const newer = document.getElementById(prefix + 'v3');
            const legacy = document.getElementById(prefix + 'legacy');
            if (newer) newer.hidden = !v3;
            if (legacy) legacy.hidden = v3;
        },

        loadVolcengineFields: function(type, config) {
            const prefix = type === 'user' ? 'volcengine-user-' : 'volcengine-';
            const values = {
                version: config.volcVersion === '3' ? '3' : 'legacy',
                'v3-key': config.volcV3Key || '',
                'v3-voice': config.volcV3Voice || '',
                'app-id': config.volcAppId || '',
                'access-token': config.volcAccessToken || '',
                'resource-id': config.volcResourceId || 'seed-tts-2.0',
                'voice-type': config.volcVoiceType || '',
                'tts-url': config.volcUrl || 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
                'audio-format': config.volcFormat || 'mp3'
            };
            Object.entries(values).forEach(([suffix, value]) => {
                const element = document.getElementById(prefix + suffix);
                if (element) element.value = value;
            });
            this.toggleVolcVersion(type);
        },

        readVolcengineFields: function(type) {
            const prefix = type === 'user' ? 'volcengine-user-' : 'volcengine-';
            const read = suffix => document.getElementById(prefix + suffix)?.value?.trim() || '';
            return {
                volcVersion: read('version') === '3' ? '3' : 'legacy',
                volcV3Key: read('v3-key'), volcV3Voice: read('v3-voice'),
                volcAppId: read('app-id'), volcAccessToken: read('access-token'),
                volcResourceId: read('resource-id') || 'seed-tts-2.0',
                volcVoiceType: read('voice-type'),
                volcUrl: read('tts-url') || 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
                volcFormat: read('audio-format') || 'mp3'
            };
        },

        // 保存 TTS 全局配置（角色 + 用户）
        saveTTSConfig: function() {
            try {
                const enabledInput = document.getElementById('minimax-tts-enabled');
                const providerSelect = document.getElementById('tts-provider');
                const groupIdInput = document.getElementById('minimax-group-id');
                const apiKeyInput = document.getElementById('minimax-api-key');
                const domainSelect = document.getElementById('minimax-domain');
                const config = {
                    enabled: enabledInput?.checked || false,
                    provider: providerSelect?.value || 'minimax',
                    groupId: groupIdInput?.value?.trim() || '',
                    apiKey: apiKeyInput?.value?.trim() || '',
                    domain: domainSelect?.value || 'api.minimax.cn',
                    model: this.readModel('minimax-tts-model', 'speech-2.8-hd'),
                    ...this.readVolcengineFields('char'),
                    ...this.readElevenFields('char'),
                    ...this.readFishFields('char')
                };
                
                if (config.enabled) {
                    if (config.provider === 'minimax' && !config.apiKey) {
                        showToast('请填写角色 Minimax TTS API Key');
                        return false;
                    }
                    if (config.provider === 'volcengine' && !TTSService.isConfigComplete(config)) {
                        showToast('请填写完整的角色火山语音配置');
                        return false;
                    }
                    if (config.provider === 'elevenlabs' && !config.elevenApiKey) {
                        showToast('请填写角色 ElevenLabs API Key');
                        return false;
                    }
                    if (config.provider === 'elevenlabs') TTSService._elevenBaseUrl(config);
                }
                const userEnabledInput = document.getElementById('minimax-user-tts-enabled');
                const userProviderSelect = document.getElementById('user-tts-provider');
                const userGroupIdInput = document.getElementById('minimax-user-group-id');
                const userApiKeyInput = document.getElementById('minimax-user-api-key');
                const userDomainSelect = document.getElementById('minimax-user-domain');
                const userConfig = {
                    enabled: userEnabledInput?.checked || false,
                    provider: userProviderSelect?.value || 'minimax',
                    groupId: userGroupIdInput?.value?.trim() || '',
                    apiKey: userApiKeyInput?.value?.trim() || '',
                    domain: userDomainSelect?.value || 'api.minimax.cn',
                    model: this.readModel('minimax-user-tts-model', 'speech-2.8-hd'),
                    ...this.readVolcengineFields('user'),
                    ...this.readElevenFields('user'),
                    ...this.readFishFields('user')
                };

                if (userConfig.enabled) {
                    if (userConfig.provider === 'minimax' && !userConfig.apiKey) {
                        showToast('请填写用户 Minimax TTS API Key');
                        return false;
                    }
                    if (userConfig.provider === 'volcengine' && !TTSService.isConfigComplete(userConfig)) {
                        showToast('请填写完整的用户火山语音配置');
                        return false;
                    }
                    if (userConfig.provider === 'elevenlabs' && !userConfig.elevenApiKey) {
                        showToast('请填写用户 ElevenLabs API Key');
                        return false;
                    }
                    if (userConfig.provider === 'elevenlabs') TTSService._elevenBaseUrl(userConfig);
                }
                for (const [label, cfg] of [['角色', config], ['用户', userConfig]]) {
                    if (cfg.provider !== 'fish' || !cfg.enabled) continue;
                    if (!cfg.fishApiKey) {
                        showToast(`请展开 Fish Audio 设置并填写${label} API Key`);
                        return false;
                    }
                    if (!FISH_BUILTIN_MODELS.has(cfg.fishModel)) {
                        const previous = cfg === config ? TTSService.config : TTSService.userConfig;
                        if (!/^[a-zA-Z0-9._:/-]+$/.test(cfg.fishModel)) {
                            showToast('请检查 Fish Audio 模型名，不能包含空格或中文');
                            return false;
                        }
                        if ((previous.provider !== 'fish' || !previous.enabled || previous.fishConfirmedModel !== cfg.fishModel || previous.fishApiKey !== cfg.fishApiKey) &&
                            !confirm(`${label}语音将使用 Fish Audio 自填模型「${cfg.fishModel}」。名称错误时，平台可能按付费版 S3 Pro 计费。确认名称和计费方式后继续吗？`)) return false;
                        cfg.fishConfirmedModel = cfg.fishModel;
                    } else cfg.fishConfirmedModel = '';
                    try {
                        cfg.fishVoiceId = TTSService.parseFishVoiceId(cfg.fishVoiceId);
                    } catch (err) {
                        showToast(`${label} Fish Audio：${err.message}`);
                        return false;
                    }
                }
                if (!MinimaxTTSService.saveConfig(config) || !MinimaxTTSService.saveUserConfig(userConfig)) {
                    showToast('保存失败，请检查浏览器存储空间');
                    return false;
                }
    
                showToast('TTS 配置已保存');
                return true;
            } catch (err) {
                console.error('[TTSSettings] 保存配置失败:', err);
                showToast(err.message || '保存失败');
                return false;
            }
        },

    // 测试 TTS 播放
    testTTS: async function(forUser = false) {
        const button = document.getElementById(forUser ? 'test-user-tts-btn' : 'test-minimax-tts-btn');
        if (button?.disabled) return;
        if (button) button.disabled = true;
        try {
            // 先保存配置
            if (!this.saveTTSConfig()) return;

            // 检查配置
            if (forUser ? !MinimaxTTSService.isUserConfigured() : !MinimaxTTSService.isConfigured()) {
                showToast('请先填写完整配置');
                return;
            }

            // 测试按钮点击时激活音频上下文
            await MinimaxTTSService.activateAudioContext();

            showToast('🔊 正在测试 TTS...');

            const testText = '你好，这是一个语音合成测试。Hello, this is a text-to-speech test.';
            const cfg = forUser ? MinimaxTTSService.userConfig : MinimaxTTSService.config;
            const testVoiceId = cfg.provider === 'elevenlabs' ? cfg.elevenVoiceId
                : cfg.provider === 'fish' ? cfg.fishVoiceId
                : cfg.provider === 'volcengine' ? (cfg.volcVersion === '3' ? cfg.volcV3Voice : cfg.volcVoiceType) : 'female-shaonv';

            const played = await MinimaxTTSService.synthesizeAndPlay(testText, testVoiceId, 'auto', { forUser, inspectAction: '设置 › 试听音色' });
            if (played === false) return;
            showToast('✅ TTS 测试成功！');

        } catch (err) {
            console.error('[TTSSettings] 测试失败:', err);
            if (err.message.includes('API 请求失败')) {
                showToast('❌ API 请求失败，请检查接口地址和 API Key');
            } else if (err.message.includes('音频数据转换失败')) {
                showToast('❌ 音频数据格式错误');
            } else {
                showToast('❌ 测试失败: ' + err.message);
            }
        } finally {
            if (button) button.disabled = false;
        }
    },

    // 聊天设置统一保存角色，语音参数与其他选项在同一次写入中生效。
    chatVoiceKey(forUser) {
        const cfg = forUser ? TTSService.userConfig : TTSService.config;
        if (cfg.provider === 'volcengine' && cfg.volcVersion === '3') return forUser ? 'userVolcV3Voice' : 'volcV3Voice';
        if (cfg.provider === 'fish') return forUser ? 'userFishVoiceId' : 'fishVoiceId';
        if (cfg.provider === 'elevenlabs') return forUser ? 'userElevenCustomVoiceId' : 'elevenCustomVoiceId';
        return forUser ? 'userCustomVoiceId' : 'customVoiceId';
    },

    fillLanguages(select, cfg, saved) {
        if (!select) return;
        const { codes, hint } = TTSService.languageOptions(cfg);
        const labels = { zh: '中文（普通话）', yue: '中文（粤语）', 'zh-TW': '繁体中文', 'pt-BR': '葡萄牙语（巴西）',
            'es-MX': '西班牙语（墨西哥）', 'es-ES': '西班牙语（西班牙）', nn: '新挪威语', ory: '奥里亚语', fuv: '富拉语',
            beijing: '北京话', changsha: '长沙话', dongbei: '东北话', henan: '河南话', hubei: '湖北话', kejia: '客家话',
            minnan: '闽南语', nanchang: '南昌话', nanjing: '南京话', shaanxi: '陕西话', shandong: '山东话', shanghai: '上海话',
            sichuan: '四川话', taiwan: '台湾口音', tangshan: '唐山话', tianjin: '天津话' };
        const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('zh-CN', { type: 'language' }) : null;
        const first = ['zh', 'yue', ...codes.filter(c => c.startsWith('zh-CN-x-')), 'en', 'ja', 'ko', 'fr', 'es', 'de', 'ru'];
        select.replaceChildren(new Option('自动识别', 'auto'));
        for (const code of new Set([...first, ...codes])) {
            if (!codes.includes(code)) continue;
            const label = labels[code.replace('zh-CN-x-', '')] || names?.of(code) || code;
            select.add(new Option(label, code));
        }
        const unavailable = saved && saved !== 'auto' && !codes.includes(saved);
        select.value = unavailable ? 'auto' : saved || 'auto';
        select.disabled = !codes.length;
        // 切换平台后保留原语种，直到主动选择新语种。
        select.dataset.previousLanguage = unavailable ? saved : '';
        const note = document.getElementById(select.id + '-hint');
        const updateHint = () => {
            if (!note) return;
            note.textContent = (select.dataset.previousLanguage ? '原语言在此模型下暂用自动识别。' : '') + hint
                + (TTSService.fixedFishSpeed(cfg) ? '免费版语速固定为 1 倍。' : '');
            note.hidden = !note.textContent;
        };
        select.onchange = () => { select.dataset.previousLanguage = ''; updateHint(); };
        updateHint();
    },

    readChatTTSConfig: function(chat) {
        if (!chat.ttsConfig) chat.ttsConfig = {};

        const languageSelect = document.getElementById('setting-tts-language');
        const customVoiceIdInput = document.getElementById('setting-custom-voice-id');
        const speedInput = document.getElementById('setting-tts-speed');
        const chatTtsEnabledInput = document.getElementById('setting-chat-tts-enabled');
        const eleven = MinimaxTTSService.config.provider === 'elevenlabs';
        const userEleven = MinimaxTTSService.userConfig.provider === 'elevenlabs';
        const fish = MinimaxTTSService.config.provider === 'fish';
        const userFish = MinimaxTTSService.userConfig.provider === 'fish';
        chat.ttsConfig.language = languageSelect?.dataset?.previousLanguage || languageSelect?.value || 'auto';
        chat.ttsConfig[this.chatVoiceKey(false)] = customVoiceIdInput?.value?.trim() || '';
        if (!speedInput?.disabled) chat.ttsConfig[fish ? 'fishSpeed' : eleven ? 'elevenSpeed' : 'speed'] = eleven
            ? Math.min(1.2, Math.max(0.7, parseFloat(speedInput?.value) || 1))
            : Math.min(2, Math.max(0.5, parseFloat(speedInput?.value) || 1));
        chat.ttsConfig.chatTtsEnabled = chatTtsEnabledInput?.checked || false;

        const userLanguageSelect = document.getElementById('setting-user-tts-language');
        const userCustomVoiceIdInput = document.getElementById('setting-user-custom-voice-id');
        const userSpeedInput = document.getElementById('setting-user-tts-speed');
        if (userLanguageSelect && TTSService.userConfig.enabled) chat.ttsConfig.userLanguage = userLanguageSelect.dataset?.previousLanguage || userLanguageSelect.value || 'auto';
        if (userCustomVoiceIdInput && TTSService.userConfig.enabled) chat.ttsConfig[this.chatVoiceKey(true)] = userCustomVoiceIdInput.value?.trim() || '';
        if (userSpeedInput && !userSpeedInput.disabled && TTSService.userConfig.enabled) chat.ttsConfig[userFish ? 'userFishSpeed' : userEleven ? 'userElevenSpeed' : 'userSpeed'] = userEleven
            ? Math.min(1.2, Math.max(0.7, parseFloat(userSpeedInput.value) || 1))
            : Math.min(2, Math.max(0.5, parseFloat(userSpeedInput.value) || 1));
    },

    saveChatTTSConfig: async function() {
        const chat = db.characters.find(c => c.id === currentChatId);
        if (!chat) return;
        this.readChatTTSConfig(chat);
        return saveData();
    },

    // 加载角色 + 用户 TTS 配置到表单，并控制用户语音区块显隐
    loadChatTTSConfig: function(chatId) {
        try {
            if (typeof db === 'undefined' || !db.characters) return;
            const chat = db.characters.find(c => c.id === chatId);
            if (!chat) return;

            const eleven = MinimaxTTSService.config.provider === 'elevenlabs';
            const userEleven = MinimaxTTSService.userConfig.provider === 'elevenlabs';
            const fish = MinimaxTTSService.config.provider === 'fish';
            const userFish = MinimaxTTSService.userConfig.provider === 'fish';
            for (const [id, hide] of [['tts-voice-picker-row', fish || TTSService.config.provider === 'volcengine'], ['user-tts-voice-picker-row', userFish || TTSService.userConfig.provider === 'volcengine']]) {
                const row = document.getElementById(id);
                if (row) row.hidden = hide;
            }

            const languageSelect = document.getElementById('setting-tts-language');
            this.fillLanguages(languageSelect, TTSService.config, chat.ttsConfig?.language);
            const customVoiceIdInput = document.getElementById('setting-custom-voice-id');
            if (customVoiceIdInput) {
                customVoiceIdInput.value = chat.ttsConfig?.[this.chatVoiceKey(false)] || '';
                customVoiceIdInput.placeholder = fish ? 'ID 或分享链接' : this.chatVoiceKey(false) === 'volcV3Voice' ? '可选，需 3.0 音色' : '可选，优先使用';
            }
            const chatTtsEnabledInput = document.getElementById('setting-chat-tts-enabled');
            if (chatTtsEnabledInput) chatTtsEnabledInput.checked = (chat.ttsConfig && chat.ttsConfig.chatTtsEnabled) || false;
            const speedInput = document.getElementById('setting-tts-speed');
            const speedValueSpan = document.getElementById('setting-tts-speed-value');
            if (speedInput) speedInput.disabled = TTSService.fixedFishSpeed(TTSService.config);
            const charSpeed = speedInput?.disabled ? 1 : chat.ttsConfig?.[fish ? 'fishSpeed' : eleven ? 'elevenSpeed' : 'speed'] ?? 1;
            if (speedInput) { speedInput.min = eleven ? '0.7' : '0.5'; speedInput.max = eleven ? '1.2' : '2'; speedInput.value = charSpeed; }
            if (speedValueSpan) speedValueSpan.textContent = String(charSpeed);

            const voiceNameSpan = document.getElementById('current-voice-name');
            if (voiceNameSpan) {
                const voiceId = chat.ttsConfig?.[eleven ? 'elevenVoiceId' : 'voiceId'];
                if (voiceId) {
                    const voice = VoiceSelector.voices.find(v => v.id === voiceId);
                    voiceNameSpan.textContent = eleven ? chat.ttsConfig.elevenVoiceName || voiceId : voice ? voice.name : '选择音色';
                } else {
                    voiceNameSpan.textContent = '选择音色';
                }
            }

            // 用户语音区块：仅当 API 中启用用户 TTS 时显示
            const userWrap = document.getElementById('user-voice-settings-wrap');
            const userIncompleteHint = document.getElementById('user-voice-incomplete-hint');
            const userTTSEnabled = typeof MinimaxTTSService !== 'undefined' && MinimaxTTSService.userConfig && MinimaxTTSService.userConfig.enabled;

            if (userWrap) {
                userWrap.style.display = userTTSEnabled ? 'block' : 'none';
            }
            if (userTTSEnabled) {
                const userLanguageSelect = document.getElementById('setting-user-tts-language');
                this.fillLanguages(userLanguageSelect, TTSService.userConfig, chat.ttsConfig?.userLanguage);
                const userCustomInput = document.getElementById('setting-user-custom-voice-id');
                if (userCustomInput) {
                    userCustomInput.value = chat.ttsConfig?.[this.chatVoiceKey(true)] || '';
                    userCustomInput.placeholder = userFish ? 'ID 或分享链接' : this.chatVoiceKey(true) === 'userVolcV3Voice' ? '可选，需 3.0 音色' : '可选，优先使用';
                }
                const userSpeedInput = document.getElementById('setting-user-tts-speed');
                const userSpeedValueSpan = document.getElementById('setting-user-tts-speed-value');
                if (userSpeedInput) userSpeedInput.disabled = TTSService.fixedFishSpeed(TTSService.userConfig);
                const userSpeed = userSpeedInput?.disabled ? 1 : chat.ttsConfig?.[userFish ? 'userFishSpeed' : userEleven ? 'userElevenSpeed' : 'userSpeed'] ?? 1;
                if (userSpeedInput) { userSpeedInput.min = userEleven ? '0.7' : '0.5'; userSpeedInput.max = userEleven ? '1.2' : '2'; userSpeedInput.value = userSpeed; }
                if (userSpeedValueSpan) userSpeedValueSpan.textContent = String(userSpeed);

                const userVoiceNameSpan = document.getElementById('current-user-voice-name');
                if (userVoiceNameSpan) {
                    const uid = chat.ttsConfig?.[userEleven ? 'userElevenVoiceId' : 'userVoiceId'];
                    if (uid) {
                        const uVoice = VoiceSelector.voices.find(v => v.id === uid);
                        userVoiceNameSpan.textContent = userEleven ? chat.ttsConfig.userElevenVoiceName || uid : uVoice ? uVoice.name : '选择音色';
                    } else {
                        userVoiceNameSpan.textContent = '选择音色';
                    }
                }

                // 仅当启用但未配置完全时显示「未配置完全」
                const hasUserVoice = userEleven || TTSService.userConfig.provider === 'volcengine' ? !!VoiceSelector.getVoiceConfig(chatId, 'user')?.voiceId
                    : (chat.ttsConfig && (chat.ttsConfig.userVoiceId || (chat.ttsConfig.userCustomVoiceId && chat.ttsConfig.userCustomVoiceId.trim())));
                if (userIncompleteHint) userIncompleteHint.style.display = userFish || hasUserVoice ? 'none' : 'block';
            } else if (userIncompleteHint) {
                userIncompleteHint.style.display = 'none';
            }
        } catch (err) {
            console.error('[TTSSettings] 加载角色配置失败:', err);
        }
    }
};

// 导出全局变量
window.TTSSettings = TTSSettings;

// 页面加载时初始化
if (typeof window !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        TTSSettings.init();
    });
}
