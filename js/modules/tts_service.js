// js/modules/tts_service.js
// 多提供商 TTS 语音合成服务（保留 MinimaxTTSService 全局别名兼容旧调用）
// language_boost 取值见官方文档: https://platform.minimaxi.com/docs/api-reference/speech-t2a-http

const LANGUAGE_BOOST_MAP = {
    zh: 'Chinese',
    yue: 'Chinese,Yue',
    en: 'English',
    ja: 'Japanese',
    ko: 'Korean',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    ru: 'Russian',
    pt: 'Portuguese',
    it: 'Italian',
    ar: 'Arabic',
    th: 'Thai',
    vi: 'Vietnamese',
    id: 'Indonesian',
    tr: 'Turkish',
    nl: 'Dutch',
    uk: 'Ukrainian',
    pl: 'Polish', ro: 'Romanian', el: 'Greek', cs: 'Czech', fi: 'Finnish', hi: 'Hindi',
    bg: 'Bulgarian', da: 'Danish', he: 'Hebrew', ms: 'Malay', fa: 'Persian', sk: 'Slovak',
    sv: 'Swedish', hr: 'Croatian', fil: 'Filipino', hu: 'Hungarian', no: 'Norwegian',
    sl: 'Slovenian', ca: 'Catalan', nn: 'Nynorsk', ta: 'Tamil', af: 'Afrikaans'
};

// 仅列可显式传入的语言。不同平台的“语言”有时仅用于数字和日期的读法。
const TTS_LANGUAGE_CODES = {
    eleven_v4: 'ace af am gcf ar hy as ast az ban bci ba eu be bn bew bhb bik bs bg my yue ca ceb hr cs da doi nl en et ee fan fil fi fr ff gl ka de el gu ha he hi hu is ilo id ga it jam ja jv kab kam kn ks kk km rw kok ko ky lo lv lt lg luy lb mk mak mg ms ml mt zh mi mr mn mfe ne no oc or ryu pap ps fa pl pt pa ro ru sas sr sn sd si sk sl so ckb es suk su sw sv tg ta tt te th bo ti tn tr uk ur ug uz vi cy wo yo zza zu',
    eleven_v3: 'af ar hy as ast az be bn bs bg my yue ca ceb ny hr cs da nl en et fil fi fr gl ka de el gu ha he hi hu is id ga it ja jv kn kk ky ko lv ln lt lb mk ms ml mt zh mi mr mn ne no oc or ps fa pl pt pa ro ru sr sd sk sl so es sw sv tg ta te th tr uk ur uz vi cy yo',
    eleven_flash_v2_5: 'en ja zh de hi fr ko pt it es id nl tr fil pl sv bg ro ar cs el fi hr ms sk da ta uk ru hu no vi',
    volc3: 'af am ar as ast az be bg bn bs ca ceb ckb cs cy da de el en en-GB es es-MX et fa fi fil fr fuv gl gu ha he hi hr hu hy id ig is it ja jv ka kam kea kk km kn ko ky lb lg ln lo lt luo lv mi mk ml mn mr ms mt my ne nl no nso ny oc ory pa pl ps pt pt-BR ro ru sd sk sl sn sq sr sv sw ta te tg th tr uk umb ur uz vi wo xh yo yue zh zh-CN-x-beijing zh-CN-x-changsha zh-CN-x-dongbei zh-CN-x-henan zh-CN-x-hubei zh-CN-x-kejia zh-CN-x-minnan zh-CN-x-nanchang zh-CN-x-nanjing zh-CN-x-shaanxi zh-CN-x-shandong zh-CN-x-shanghai zh-CN-x-sichuan zh-CN-x-taiwan zh-CN-x-tangshan zh-CN-x-tianjin zu',
    volc2: 'zh en ja es-MX id pt-BR pt ko it de fr th vi ru fil ms ar pl tr sv nl no uk fi da cs hu el ro hi es-ES',
    fish2: 'zh zh-TW en ja ko es es-MX fr de it pt ru ar tr fil sv ms',
    fish3: 'zh en ja ko es fr de pt ru ar hi'
};
const FISH_BUILTIN_MODELS = new Set(['s3-pro-free', 's3-pro', 'drama-3', 'fish-audio/s2.1-pro-free', 'fish-audio/s2.1-pro', 'fish-audio/s2-pro']);

const ELEVEN_BRACKET_TEXT = /\[([^\[\]\r\n]*)\]|［([^［］\r\n]*)］/g;
const ELEVEN_CUSTOM_TAG = /^[a-z]+(?:[ \t,'-]+[a-z]+)*$/i;
const ELEVEN_PRESET_TAG = /^(?:whispers?|whispering|laughs?|laughing|chuckles?|sighs?|sighing|gasps?|excited|sad|angry|curious|sarcastic|crying|shouts?|shouting|nervous|calm|happy|thoughtful|cheerfully|pauses?|short pause|long pause|hesitates?|hesitant|soft|gentle|low|embarrassed|mischievously|clears throat|exhales)$/i;

const TTSService = {
    languageOptions(cfg) {
        const options = (codes, hint = '') => ({ codes: codes ? codes.split(' ') : [], hint });
        if (cfg.provider === 'volcengine') {
            return cfg.volcVersion === '3'
                ? options(TTS_LANGUAGE_CODES.volc3, '豆包 3.0 可指定方言。混合语言建议用自动识别。')
                : options(TTS_LANGUAGE_CODES.volc2, '部分语种仅限特定音色。指定后，其他语言的文字可能被跳过。');
        }
        if (cfg.provider === 'elevenlabs') {
            const model = cfg.elevenModel || 'eleven_multilingual_v2';
            const list = TTS_LANGUAGE_CODES;
            if (model === 'eleven_multilingual_v2') return options('', '多语言版第二代自动识别，不能指定朗读语言。');
            if (/^eleven_v4(?:_turbo)?$/.test(model)) return options(list.eleven_v4);
            if (/^eleven_v3(?:_conversational)?$/.test(model)) return options(list.eleven_v3);
            if (/^eleven_(?:flash|turbo)_v2_5$/.test(model)) return options(list.eleven_flash_v2_5);
            if (/^eleven_(?:flash|turbo)_v2$/.test(model)) return options('en');
            return options(list.eleven_v4, '自定义模型能否指定语言取决于服务商，建议先用自动识别。');
        }
        if (cfg.provider === 'fish') {
            const model = (cfg.fishModel || '').replace(/^fish-audio\//, '');
            const auto = '朗读根据原文自动识别语言。此处只影响数字、日期等的读法，不能指定口音。';
            if (/^s3-pro(?:-free)?$/.test(model)) return options(TTS_LANGUAGE_CODES.fish3, 'S3 Pro 可识别 68 种语言。' + auto);
            if (/^s2/.test(model)) return options(TTS_LANGUAGE_CODES.fish2, auto);
            return options('', '朗读根据原文自动识别语言和口音。');
        }
        const old = /^speech-0[12](?:-|$)/.test(cfg.model || '');
        return { codes: Object.keys(LANGUAGE_BOOST_MAP).filter(code => !old || !['fa', 'fil', 'ta'].includes(code)),
            hint: '帮助海螺识别朗读语言，不会翻译原文。' };
    },
    modelName(cfg) {
        if (cfg.provider === 'volcengine') return cfg.volcVersion === '3' ? 'doubao-seed-tts-3.0' : cfg.volcResourceId;
        return cfg.provider === 'fish' ? cfg.fishModel : cfg.provider === 'elevenlabs' ? cfg.elevenModel : cfg.model;
    },
    fixedFishSpeed(cfg) {
        return cfg.provider === 'fish' && /^(?:fish-audio\/)?(?:s2\.1|s3)-pro-free$/.test(cfg.fishModel);
    },
    // 角色 TTS 配置（从 localStorage 加载）
    config: {
        enabled: false,
        provider: 'minimax',
        // Minimax
        groupId: '',
        apiKey: '',
        domain: 'api.minimax.cn',
        model: 'speech-2.8-hd',
        volcAppId: '',
        volcAccessToken: '',
        volcResourceId: 'seed-tts-2.0',
        volcVoiceType: '',
        volcUrl: 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
        volcFormat: 'mp3',
        elevenApiKey: '',
        elevenModel: 'eleven_multilingual_v2',
        elevenTagMode: 'preset',
        elevenShowTagsInTranscript: false,
        elevenVoiceId: '',
        elevenUrl: 'https://api.elevenlabs.io',
        fishApiKey: '',
        fishModel: 'fish-audio/s2.1-pro-free',
        fishVoiceId: ''
    },

    // 用户 TTS 配置（独立存储）
    userConfig: {
        enabled: false,
        provider: 'minimax',
        // Minimax
        groupId: '',
        apiKey: '',
        domain: 'api.minimax.cn',
        model: 'speech-2.8-hd',
        volcAppId: '',
        volcAccessToken: '',
        volcResourceId: 'seed-tts-2.0',
        volcVoiceType: '',
        volcUrl: 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
        volcFormat: 'mp3',
        elevenApiKey: '',
        elevenModel: 'eleven_multilingual_v2',
        elevenTagMode: 'preset',
        elevenShowTagsInTranscript: false,
        elevenVoiceId: '',
        elevenUrl: 'https://api.elevenlabs.io',
        fishApiKey: '',
        fishModel: 'fish-audio/s2.1-pro-free',
        fishVoiceId: ''
    },

    // 音频缓存 (文本+音色ID作为key，用户缓存加 user_ 前缀)
    audioCache: new Map(),
    pendingSynthesis: new Map(),
    requestControllers: new Set(),
    playbackGeneration: 0,
    queueGeneration: 0,
    configGeneration: 0,
    finishPlayback: null,
    
    // 当前播放的音频对象
    currentAudio: null,
    // 当前播放对应的消息标识（用于聊天语音条暂停/恢复，由调用方传入 playKey）
    currentPlayKey: null,
    // 是否处于暂停状态（仅在有 currentAudio 时有效）
    isPaused: false,

    // 播放队列
    playQueue: [],
    isPlaying: false,

    // 音频上下文激活状态
    audioContextActivated: false,
    hasShownAutoplayTip: false,

    // 派发 TTS 状态变化，供聊天页更新语音条 UI
    _dispatchState: function() {
        try {
            document.dispatchEvent(new CustomEvent('ttsStateChange', {
                detail: {
                    currentPlayKey: this.currentPlayKey,
                    isPlaying: !!this.currentAudio,
                    isPaused: this.isPaused
                }
            }));
        } catch (e) {}
    },

    /**
     * 激活音频上下文 - 必须在用户交互时调用
     * 绕过浏览器的自动播放限制，确保后续TTS能自动播放
     */
    activateAudioContext: async function() {
        if (this.audioContextActivated) return true;
        
        try {
            // 播放一个极短的静音音频来激活音频播放权限
            const silentAudio = new Audio();
            // 使用一个极短的空白MP3（大约0.1秒）
            silentAudio.src = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAACAAADhAC7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7v////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////AAAA8UxhdmM1OC4xMzQAAAAAAAAAAAAAAAAkAAAAAAAAAAOEaGMGmgAAAAAAAAAAAAAAAAAAAAD/+xDEAAPAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==';
            silentAudio.volume = 0.01;
            await silentAudio.play();
            this.audioContextActivated = true;
            console.log('[TTS] 音频上下文已激活');
            return true;
        } catch (err) {
            console.warn('[TTS] 音频上下文激活失败（浏览器可能阻止自动播放）:', err);
            return false;
        }
    },

    // 初始化 - 从 localStorage 加载配置
    init: function() {
        this.loadConfig();
        this.loadUserConfig();
        console.log('[TTS] 服务已初始化', { provider: this.config.provider, enabled: this.config.enabled });
    },

    // 加载角色 TTS 配置
    loadConfig: function() {
        try {
            const saved = localStorage.getItem('minimax_tts_config');
            if (saved) {
                const parsed = JSON.parse(saved);
                this.config = { ...this.config, ...parsed };
            }
        } catch (err) {
            console.error('[TTS] 加载配置失败:', err);
        }
    },

    // 加载用户 TTS 配置
    loadUserConfig: function() {
        try {
            const saved = localStorage.getItem('minimax_user_tts_config');
            if (saved) {
                const parsed = JSON.parse(saved);
                this.userConfig = { ...this.userConfig, ...parsed };
            }
        } catch (err) {
            console.error('[TTS] 加载用户配置失败:', err);
        }
    },

    // 保存角色 TTS 配置
    saveConfig: function(newConfig) {
        try {
            const next = { ...this.config, ...newConfig };
            localStorage.setItem('minimax_tts_config', JSON.stringify(next));
            if (JSON.stringify(this.config) !== JSON.stringify(next)) this.configGeneration++;
            this.config = next;
            console.log('[TTS] 配置已保存', { provider: this.config.provider, enabled: this.config.enabled });
            return true;
        } catch (err) {
            console.error('[TTS] 保存配置失败:', err);
            return false;
        }
    },

    // 保存用户 TTS 配置
    saveUserConfig: function(newConfig) {
        try {
            const next = { ...this.userConfig, ...newConfig };
            localStorage.setItem('minimax_user_tts_config', JSON.stringify(next));
            if (JSON.stringify(this.userConfig) !== JSON.stringify(next)) this.configGeneration++;
            this.userConfig = next;
            console.log('[TTS] 用户配置已保存', { provider: this.userConfig.provider, enabled: this.userConfig.enabled });
            return true;
        } catch (err) {
            console.error('[TTS] 保存用户配置失败:', err);
            return false;
        }
    },

    // 检查角色 TTS 配置是否完整
    isConfigured: function() {
        return this.isConfigComplete(this.config);
    },

    // 检查用户 TTS 配置是否完整（仅当启用时要求配置）
    isUserConfigured: function() {
        return this.isConfigComplete(this.userConfig);
    },

    isConfigComplete: function(cfg) {
        if (!cfg?.enabled) return false;
        const provider = cfg.provider || 'minimax';
        if (provider === 'volcengine' && cfg.volcVersion === '3') return !!(cfg.volcV3Key && cfg.volcV3Voice);
        if (provider === 'volcengine') return !!(cfg.volcAppId && cfg.volcAccessToken && cfg.volcResourceId && cfg.volcVoiceType && cfg.volcUrl);
        if (provider === 'elevenlabs') return !!(cfg.elevenApiKey && cfg.elevenModel);
        if (provider === 'fish') return !!(cfg.fishApiKey && cfg.fishModel);
        if (provider === 'minimax') return !!cfg.apiKey;
        return false;
    },

    resolveVoiceId: function(voiceId, cfg) {
        if (cfg.provider === 'fish') return this.parseFishVoiceId(voiceId || cfg.fishVoiceId);
        if (cfg.provider !== 'elevenlabs') return voiceId;
        const isMinimaxVoice = globalThis.VoiceSelector?.voices?.some(item => item.id === voiceId);
        return (voiceId && !isMinimaxVoice ? voiceId : cfg.elevenVoiceId) || '';
    },

    // 合成语音。options.forUser === true 时使用用户 TTS 配置
    synthesize: async function(text, voiceId, language = 'auto', options = {}) {
        const forUser = !!options.forUser;
        const cfg = options.config || (forUser ? this.userConfig : this.config);

        if (options.config) {
            if (!this.isConfigComplete(cfg)) throw new Error('TTS 配置不完整');
        } else if (forUser) {
            if (!this.isUserConfigured()) {
                throw new Error('用户 TTS 未配置或未启用');
            }
        } else {
            if (!this.isConfigured()) {
                throw new Error('TTS 未配置或未启用');
            }
        }

        // 清理文本
        const cleanText = this.cleanText(text, cfg);
        if (!cleanText) {
            throw new Error('文本为空');
        }

        const provider = cfg.provider || 'minimax';
        if (!this.languageOptions(cfg).codes.includes(language)) language = 'auto';
        const speed = this.fixedFishSpeed(cfg) ? 1 : provider === 'elevenlabs'
            ? Math.min(1.2, Math.max(0.7, Number(options.speed) || 1))
            : Math.min(2, Math.max(0.5, Number(options.speed) || 1));
        voiceId = this.resolveVoiceId(voiceId, cfg);
        if (provider === 'elevenlabs' && !voiceId) throw new Error('请先选择 ElevenLabs 音色或填写 Voice ID');

        // 检查缓存（提供商也作为 key 的一部分）
        const cacheKey = JSON.stringify([forUser, this.configGeneration, provider, cleanText, voiceId, language, speed,
            cfg.model, cfg.domain, cfg.groupId, cfg.volcUrl, cfg.volcResourceId, cfg.volcVoiceType, cfg.volcFormat,
            this.modelName(cfg), cfg.elevenUrl, cfg.volcV3Voice]);
        if (!options.config && this.audioCache.has(cacheKey)) {
            console.log('[TTS] 使用音频缓存');
            return this.audioCache.get(cacheKey);
        }

        if (!options.config && this.pendingSynthesis.has(cacheKey)) return this.pendingSynthesis.get(cacheKey);
        const task = this._synthesizeAudio(cleanText, voiceId, language, speed, { ...cfg, _inspect: {
            path: '语音 › ' + (options.inspectAction || (options.config ? '试听音色' : forUser ? '合成本人语音' : '合成角色语音')) + ' › ' + provider,
            chat: options.inspectChat, taskId: voiceId, model: this.modelName(cfg)
        } }, cacheKey, !!options.config);
        if (!options.config) this.pendingSynthesis.set(cacheKey, task);
        try {
            return await task;
        } finally {
            if (this.pendingSynthesis.get(cacheKey) === task) this.pendingSynthesis.delete(cacheKey);
        }
    },

    _synthesizeAudio: async function(cleanText, voiceId, language, speed, cfg, cacheKey, uncached) {
        const provider = cfg.provider || 'minimax';
        const controller = new AbortController();
        this.requestControllers.add(controller);
        let timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 60000);
        const generation = this.configGeneration;

        try {
            let audioUrl;
            
            if (provider === 'volcengine' && cfg.volcVersion === '3') {
                audioUrl = await this._synthesizeVolc3(cleanText, voiceId, language, speed, cfg, controller.signal);
            } else if (provider === 'volcengine') {
                audioUrl = await this._synthesizeVolcengine(cleanText, voiceId, language, speed, cfg, controller.signal);
            } else if (provider === 'elevenlabs') {
                audioUrl = await this._synthesizeElevenLabs(cleanText, voiceId, language, speed, cfg, controller.signal);
            } else if (provider === 'fish') {
                audioUrl = await this._synthesizeFish(cleanText, voiceId, language, speed, cfg, controller.signal);
            } else if (provider === 'minimax') {
                // 默认使用 Minimax TTS 服务
                const url = `https://${cfg.domain || 'api.minimax.cn'}/v1/t2a_v2${cfg.groupId ? `?GroupId=${encodeURIComponent(cfg.groupId)}` : ''}`;
                const requestBody = {
                    model: cfg.model,
                    text: cleanText,
                    stream: false,
                    voice_setting: {
                        voice_id: voiceId,
                        speed: speed,
                        vol: 1,
                        pitch: 0
                    },
                    audio_setting: {
                        sample_rate: 32000,
                        bitrate: 128000,
                        format: 'mp3',
                        channel: 1
                    }
                };

                if (language && language !== 'auto') {
                    const apiValue = LANGUAGE_BOOST_MAP[language] || language;
                    requestBody.language_boost = apiValue;
                }

                const response = await fetch(url, { ovoTrace: cfg._inspect,
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${cfg.apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(requestBody),
                    signal: controller.signal
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    console.error('[TTS] API 错误:', response.status, errorText);
                    throw new Error(`API 请求失败: ${response.status}`);
                }

                const result = await response.json();
                
                if (result.base_resp && result.base_resp.status_code !== 0) {
                    console.error('[TTS] API 返回错误:', result.base_resp);
                    throw new Error(`API 错误: ${result.base_resp.status_msg || '未知错误'}`);
                }

                if (!result || !result.data || !result.data.audio) {
                    console.error('[TTS] 返回格式错误:', result);
                    throw new Error('API 返回格式错误');
                }

                const audioData = result.data.audio;
                const blob = this.hexToBlob(audioData, 'audio/mpeg');
                audioUrl = URL.createObjectURL(blob);
            } else {
                throw new Error('不支持的 TTS 提供商');
            }

            if (controller.signal.aborted) {
                URL.revokeObjectURL(audioUrl);
                throw new DOMException('语音合成已取消', 'AbortError');
            }

            // 存入缓存
            if (!uncached && generation === this.configGeneration) this.audioCache.set(cacheKey, audioUrl);
            
            // 限制缓存大小
            if (this.audioCache.size > 100) {
                const firstKey = this.audioCache.keys().next().value;
                const firstUrl = this.audioCache.get(firstKey);
                URL.revokeObjectURL(firstUrl); // 释放 Blob URL
                this.audioCache.delete(firstKey);
            }

            console.log('[TTS] 合成成功');
            return audioUrl;

        } catch (err) {
            if (timedOut) throw new Error('语音合成超时，请稍后重试');
            if (err.name !== 'AbortError') console.error('[TTS] 合成失败:', err);
            throw err;
        } finally {
            clearTimeout(timeout);
            this.requestControllers.delete(controller);
        }
    },

    parseFishVoiceId: function(value) {
        let id = String(value || '').trim();
        if (/^https?:\/\//i.test(id)) {
            const url = new URL(id);
            const match = url.pathname.match(/^\/(?:m|model|voice|app\/u)\/([^/]+)\/?$/);
            if (!/(^|\.)fish\.audio$/i.test(url.hostname) || !match) throw new Error('请填写 Fish 音色 ID 或音色分享链接');
            id = decodeURIComponent(match[1]);
        }
        if (/[\s/?#]/.test(id) || id.length > 200) throw new Error('Fish 音色 ID 格式不正确');
        return id;
    },

    _synthesizeFish: async function(text, voiceId, language, speed, cfg, signal) {
        // 旧预设继续使用原兼容地址。新型号使用官方原生地址，通过请求头指定模型。
        const model = cfg.fishModel.trim();
        const legacy = model.startsWith('fish-audio/');
        if (!FISH_BUILTIN_MODELS.has(model) && cfg.fishConfirmedModel !== model) {
            throw new Error('请先在语音设置中核对并确认 Fish Audio 自填模型的计费风险');
        }
        const body = legacy ? { model, input: text, voice: voiceId, response_format: 'mp3', speed }
            : { text, format: 'mp3', ...(voiceId && voiceId !== 'default' ? { reference_id: voiceId } : {}),
                ...(speed !== 1 ? { prosody: { speed } } : {}) };
        if (language && language !== 'auto') {
            if (legacy) body.provider = { options: { 'fish-audio': { language } } };
            else body.language = language;
        }
        let response;
        try {
            const url = legacy ? 'https://api.fish.audio/compat/v1/audio/speech' : 'https://api.fish.audio/v1/tts';
            response = await fetch(url, { ovoTrace: cfg._inspect,
                method: 'POST',
                headers: { Authorization: `Bearer ${cfg.fishApiKey}`, 'Content-Type': 'application/json', Accept: 'audio/mpeg',
                    ...(legacy ? {} : { model }) },
                body: JSON.stringify(body), signal
            });
        } catch (err) {
            if (err instanceof TypeError && !signal.aborted) throw new Error('无法连接 Fish Audio，请检查网络');
            throw err;
        }
        if (!response.ok) {
            const labels = { 401: 'API Key 无效或已过期', 402: '额度不足或免费模型不可用', 403: '账号或音色权限不足',
                404: '模型或音色不存在', 429: '请求过多或额度受限' };
            const error = await response.json().catch(() => null);
            const detail = error?.error?.message || error?.detail?.message || error?.detail || error?.message;
            throw new Error(`Fish Audio ${labels[response.status] || '请求失败'}（${response.status}）${typeof detail === 'string' ? ' · ' + detail.slice(0, 160) : ''}`);
        }
        const data = await response.blob();
        if (!data.size || /json|text\//i.test(data.type)) throw new Error('Fish Audio 未返回有效音频');
        return URL.createObjectURL(new Blob([data], { type: 'audio/mpeg' }));
    },

    _elevenBaseUrl: function(cfg) {
        const url = new URL(cfg.elevenUrl || 'https://api.elevenlabs.io');
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
            throw new Error('ElevenLabs 接口地址无效');
        }
        return url.href.replace(/\/+$/, '').replace(/\/v[12]$/, '');
    },

    _elevenError: async function(response) {
        let detail = '';
        try {
            const body = await response.json();
            detail = typeof body.detail === 'string' ? body.detail : body.detail?.message || body.message || '';
        } catch (_) {}
        const message = response.status === 401 ? 'ElevenLabs API Key 无效或已失效'
            : response.status === 403 ? 'ElevenLabs 权限不足，请检查账号、音色权限和 API Key'
            : response.status === 429 ? 'ElevenLabs 请求或额度受限，请稍后重试或检查余额'
            : response.status === 404 ? 'ElevenLabs 音色或接口不存在，请检查 Voice ID 和接口地址'
            : `ElevenLabs 请求失败 (${response.status})`;
        return new Error(`${message}${detail ? `：${detail.slice(0, 180)}` : ''}`);
    },

    _audioChunk(encoded) {
        return Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    },

    // v4 Turbo 使用实时对话服务。凭证只放在第一帧，不能写入网址。
    _elevenRealtime(text, voiceId, language, cfg, signal) {
        const url = new URL(this._elevenBaseUrl(cfg) + '/v1/text-to-dialogue/stream-input');
        if (url.protocol !== 'https:') throw new Error('实时语音需要 HTTPS 安全地址');
        url.protocol = 'wss:';
        url.searchParams.set('model_id', cfg.elevenModel);
        url.searchParams.set('output_format', 'mp3_44100_128');
        if (language !== 'auto') url.searchParams.set('language_code', language);
        return new Promise((resolve, reject) => {
            if (signal.aborted) return reject(new DOMException('已取消', 'AbortError'));
            const socket = new WebSocket(url.href);
            const chunks = [];
            let done = false;
            const finish = err => {
                if (done) return;
                done = true;
                signal.removeEventListener('abort', cancel);
                socket.close();
                if (err) return reject(err);
                const audio = new Blob(chunks, { type: 'audio/mpeg' });
                if (!audio.size) return reject(new Error('ElevenLabs 未返回有效音频'));
                resolve(URL.createObjectURL(audio));
            };
            const cancel = () => finish(new DOMException('已取消', 'AbortError'));
            signal.addEventListener('abort', cancel, { once: true });
            socket.onopen = () => {
                if (done) return;
                try {
                    socket.send(JSON.stringify({ voices: [voiceId], xi_api_key: cfg.elevenApiKey }));
                    socket.send(JSON.stringify({ inputs: [{ text, voice_id: voiceId, new_turn: false }] }));
                    socket.send(JSON.stringify({ close_socket: true }));
                } catch (err) { finish(err); }
            };
            socket.onmessage = event => {
                if (done) return;
                try {
                    const message = JSON.parse(event.data);
                    if (message.error || message.detail) return finish(new Error('ElevenLabs 实时语音请求失败，请检查模型和音色权限'));
                    if (message.audio) chunks.push(this._audioChunk(message.audio));
                    if (message.is_final) finish();
                } catch (err) { finish(err); }
            };
            socket.onerror = socket.onclose = () => finish(new Error('ElevenLabs 实时语音连接未完成，请检查网络或接口地址'));
        });
    },

    _synthesizeElevenLabs: async function(text, voiceId, language, speed, cfg, signal) {
        if (['eleven_v4_turbo', 'eleven_v3_conversational'].includes(cfg.elevenModel)) {
            return this._elevenRealtime(text, voiceId, language, cfg, signal);
        }
        const dialogue = cfg.elevenModel === 'eleven_v4';
        const body = dialogue
            ? { inputs: [{ text, voice_id: voiceId }], model_id: cfg.elevenModel }
            : { text, model_id: cfg.elevenModel || 'eleven_multilingual_v2', voice_settings: { speed } };
        if (language && language !== 'auto' && body.model_id !== 'eleven_multilingual_v2') body.language_code = language;
        const endpoint = dialogue ? 'text-to-dialogue' : 'text-to-speech/' + encodeURIComponent(voiceId);
        const response = await fetch(`${this._elevenBaseUrl(cfg)}/v1/${endpoint}?output_format=mp3_44100_128`, { ovoTrace: cfg._inspect,
            method: 'POST', headers: { 'xi-api-key': cfg.elevenApiKey, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
            body: JSON.stringify(body), signal
        });
        if (!response.ok) throw await this._elevenError(response);
        const data = await response.blob();
        if (!data.size || /json|text\//i.test(data.type)) throw new Error('ElevenLabs 未返回有效音频');
        return URL.createObjectURL(new Blob([data], { type: 'audio/mpeg' }));
    },

    listElevenLabsVoices: async function(cfg, signal) {
        if (!cfg.elevenApiKey) throw new Error('请先填写 ElevenLabs API Key');
        const voices = [];
        let next = '';
        const seen = new Set();
        const pages = new Set();
        do {
            if (pages.has(next)) break;
            pages.add(next);
            const query = new URLSearchParams({ page_size: '100' });
            if (next) query.set('next_page_token', next);
            const response = await fetch(`${this._elevenBaseUrl(cfg)}/v2/voices?${query}`, { ovoTrace: { path: '语音 › 加载音色' },
                headers: { 'xi-api-key': cfg.elevenApiKey }, signal
            });
            if (!response.ok) throw await this._elevenError(response);
            const data = await response.json();
            for (const voice of data.voices || []) {
                if (voice.voice_id && !seen.has(voice.voice_id)) { seen.add(voice.voice_id); voices.push(voice); }
            }
            const token = data.has_more ? data.next_page_token : '';
            if (token === next) break;
            next = token || '';
        } while (next);
        return voices;
    },

    _synthesizeVolc3: async function(text, voiceId, language, speed, cfg, signal) {
        const voice = voiceId || cfg.volcV3Voice;
        if (!voice || !cfg.volcV3Key) throw new Error('请填写豆包 3.0 密钥和音色编号');
        const url = 'https://voice.cn-beijing.volces.com/api/v3/text-to-speech/' + encodeURIComponent(voice) + '/streaming';
        const response = await fetch(url, {
            method: 'POST', signal, ovoTrace: cfg._inspect,
            headers: { 'Content-Type': 'application/json', 'X-Api-Key': cfg.volcV3Key },
            body: JSON.stringify({ text, model_id: 'doubao-seed-tts-3.0', language_code: language,
                voice_settings: { speed }, output_format: { format: 'mp3', sample_rate: 24000 } })
        });
        if (!response.ok) throw new Error(`豆包 3.0 请求失败（${response.status}），请检查密钥和 3.0 音色`);
        const chunks = [];
        let complete = false;
        // 每行一个独立事件，分别解码，防止填充字符截断后续音频。
        for (const line of (await response.text()).split(/\r?\n/)) {
            if (!line.trim()) continue;
            const item = JSON.parse(line);
            if (item.event === 'audio' && item.audio) chunks.push(this._audioChunk(item.audio));
            if (item.event === 'error') throw new Error('豆包 3.0 合成失败，请检查音色与语言');
            if (item.event === 'final') {
                complete = item.reason === 'TTS_STREAM_FINAL_REASON_CLOSED';
                break;
            }
        }
        if (!complete || !chunks.length) throw new Error('豆包 3.0 未返回完整音频');
        return URL.createObjectURL(new Blob(chunks, { type: 'audio/mpeg' }));
    },

    _synthesizeVolcengine: async function(text, voiceId, language, speed, cfg, signal) {
        const requestId = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function')
            ? globalThis.crypto.randomUUID()
            : `ovo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const format = cfg.volcFormat || 'mp3';
        const isMinimaxPreset = Array.isArray(globalThis.VoiceSelector?.voices)
            && globalThis.VoiceSelector.voices.some(item => item.id === voiceId);
        const selectedVoice = (voiceId && !isMinimaxPreset) ? voiceId : cfg.volcVoiceType;
        if (!selectedVoice) throw new Error('火山语音音色 ID 未配置');
        const body = {
            user: { uid: 'ovo-browser-user' },
            req_params: {
                text,
                speaker: selectedVoice,
                audio_params: {
                    format,
                    sample_rate: 24000,
                    speech_rate: Math.round((Math.min(2, Math.max(0.5, Number(speed) || 1)) - 1) * 100),
                    loudness_rate: 0
                },
                additions: JSON.stringify({ disable_markdown_filter: true, enable_language_detector: language === 'auto',
                    ...(language === 'auto' ? {} : { explicit_language: language === 'zh' ? 'zh-cn' : language.toLowerCase() }) })
            }
        };
        const headers = {
            'Content-Type': 'application/json',
            'X-Api-App-Key': cfg.volcAppId,
            'X-Api-Access-Key': cfg.volcAccessToken,
            'X-Api-Resource-Id': cfg.volcResourceId,
            'X-Api-Request-Id': requestId
        };
        const response = await fetch(cfg.volcUrl, { ovoTrace: cfg._inspect, method: 'POST', headers, body: JSON.stringify(body), signal });
        if (!response.ok) {
            const detail = (await response.text()).slice(0, 240);
            const logId = response.headers.get('x-tt-logid');
            const trace = logId ? `（请求 ID：${logId}）` : '';
            if (response.status === 401 || response.status === 403) throw new Error(`火山语音鉴权失败，请检查 App ID、Access Token 和 Resource ID${trace}`);
            if (response.status === 429) throw new Error('火山语音请求过于频繁，请稍后再试');
            throw new Error(`火山语音请求失败 (${response.status})${detail ? `：${detail}` : ''}${trace}`);
        }
        const contentType = response.headers.get('content-type') || '';
        let blob;
        if (contentType.includes('json') || contentType.includes('text/') || !contentType) {
            const textResponse = await response.text();
            const chunks = [];
            let lastMessage = '';
            for (const line of textResponse.split(/\r?\n/)) {
                const payload = line.trim().replace(/^data:\s*/, '');
                if (!payload || payload === '[DONE]') continue;
                try {
                    const item = JSON.parse(payload);
                    if (item.message) lastMessage = item.message;
                    if (item.data) chunks.push(new Uint8Array(await this.base64ToBlob(item.data).arrayBuffer()));
                } catch (_) {}
            }
            if (!chunks.length) {
                try {
                    const item = JSON.parse(textResponse);
                    if (item.data) chunks.push(new Uint8Array(await this.base64ToBlob(item.data).arrayBuffer()));
                    lastMessage = item.message || lastMessage;
                } catch (_) {}
            }
            if (!chunks.length) {
                const message = lastMessage || '未返回音频数据';
                if (/grant|authenticate|access denied|resource.*mismatch/i.test(message)) throw new Error(`火山语音权限或鉴权失败：${message}`);
                if (/quota|concurrency/i.test(message)) throw new Error(`火山语音额度或并发不足：${message}`);
                if (/voice|speaker|音色/i.test(message)) throw new Error(`火山语音音色不可用：${message}`);
                throw new Error(`火山语音合成失败：${message}`);
            }
            const mime = { mp3: 'audio/mpeg', ogg_opus: 'audio/ogg', wav: 'audio/wav', pcm: 'audio/pcm' }[format] || 'audio/mpeg';
            blob = new Blob(chunks, { type: mime });
        } else {
            blob = await response.blob();
        }
        if (format === 'pcm') blob = await this.pcmToWavBlob(blob, 24000, 1, 16);
        return URL.createObjectURL(blob);
    },

    // 播放音频。playKey 为可选，用于标识当前播放（如消息 id），便于聊天页暂停/恢复
    play: async function(audioUrl, playKey, playbackRate = 1) {
        return new Promise((resolve, reject) => {
            try {
                // 停止当前播放
                if (this.finishPlayback) this.finishPlayback();
                this.currentPlayKey = playKey || null;
                this.isPaused = false;

                const audio = new Audio(audioUrl);
                if (playbackRate !== 1) audio.playbackRate = playbackRate;
                this.currentAudio = audio;

                let settled = false;
                const finish = (error) => {
                    if (settled) return;
                    settled = true;
                    audio.pause();
                    audio.onended = null;
                    audio.onerror = null;
                    this.finishPlayback = null;
                    this.currentAudio = null;
                    this.currentPlayKey = null;
                    this.isPaused = false;
                    this._dispatchState();
                    if (![...this.audioCache.values()].includes(audioUrl)) URL.revokeObjectURL(audioUrl);
                    if (error) reject(error); else resolve();
                };
                this.finishPlayback = finish;
                audio.onended = () => finish();
                audio.onerror = () => finish(new Error('音频播放失败'));

                this._dispatchState();
                audio.play().catch(finish);

            } catch (err) {
                this.currentPlayKey = null;
                this.isPaused = false;
                reject(err);
            }
        });
    },

    // 暂停当前播放（不清空队列，仅聊天单条用）
    pause: function() {
        if (!this.currentAudio) return;
        this.currentAudio.pause();
        this.isPaused = true;
        this._dispatchState();
    },

    // 从暂停恢复
    resume: function() {
        if (!this.currentAudio || !this.isPaused) return;
        this.currentAudio.play().catch(function() {});
        this.isPaused = false;
        this._dispatchState();
    },

    // 切换暂停/恢复，返回当前是否已暂停（true=已暂停，false=正在播）
    togglePause: function() {
        if (!this.currentAudio) return null;
        if (this.isPaused) {
            this.resume();
            return false;
        }
        this.pause();
        return true;
    },

    // 供 UI 查询：当前播放 key、是否正在播、是否暂停
    getPlayState: function() {
        return {
            currentPlayKey: this.currentPlayKey,
            isPlaying: !!this.currentAudio,
            isPaused: this.isPaused
        };
    },

    // 停止播放（清空队列，离开聊天时调用）
    stop: function() {
        this.playbackGeneration++;
        this.queueGeneration++;
        for (const controller of this.requestControllers) controller.abort();
        this.pendingSynthesis.clear();
        if (this.finishPlayback) this.finishPlayback();
        if (this.currentAudio) {
            this.currentAudio.pause();
            this.currentAudio = null;
        }
        this.currentPlayKey = null;
        this.isPaused = false;
        this.playQueue = [];
        this.isPlaying = false;
        this._dispatchState();
    },

    // 合成并播放。options.forUser === true 时使用用户 TTS 配置；options.playKey 为当前条标识（用于暂停/恢复）
    synthesizeAndPlay: async function(text, voiceId, language = 'auto', options = {}) {
        const generation = ++this.playbackGeneration;
        const configGeneration = this.configGeneration;
        try {
            const audioUrl = await this.synthesize(text, voiceId, language, options);
            // 命中本机音频缓存时不会产生请求。
            if (generation !== this.playbackGeneration || configGeneration !== this.configGeneration || options.shouldPlay?.() === false) {
                if (![...this.audioCache.values()].includes(audioUrl)) URL.revokeObjectURL(audioUrl);
                return false;
            }
            // 通话模块只读取这次已合成的本地音频，不重复请求，也不阻塞播放。
            if (options.onAudioReady) options.onAudioReady(audioUrl);
            // 对话合成不接受普通朗读的语速字段，只在播放时应用倍速。
            const cfg = options.config || (options.forUser ? this.userConfig : this.config);
            const localSpeed = cfg.provider === 'elevenlabs' && ['eleven_v4', 'eleven_v4_turbo', 'eleven_v3_conversational'].includes(cfg.elevenModel);
            await this.play(audioUrl, options.playKey, localSpeed ? Math.min(1.2, Math.max(0.7, Number(options.speed) || 1)) : 1);
            return generation === this.playbackGeneration;
        } catch (err) {
            if (err.name === 'AbortError') return false;
            console.error('[TTS] 播放失败:', err);
            throw err;
        }
    },

    // 排队播放下一条（内部使用）
    _processQueue: function() {
        if (this.isPlaying || this.playQueue.length === 0) return;
        while (this.playQueue[0]?.options?.shouldPlay?.() === false) this.playQueue.shift();
        if (!this.playQueue.length) return;
        const item = this.playQueue.shift();
        const generation = this.queueGeneration;
        this.isPlaying = true;
        const self = this;
        const opts = item.options || (item.forUser ? { forUser: true } : {});
        this.synthesizeAndPlay(item.text, item.voiceId, item.language, opts)
            .catch(err => {
                console.error('[TTS] 队列播放失败:', err);
            })
            .finally(() => {
                if (generation !== self.queueGeneration) return;
                self.isPlaying = false;
                self._processQueue();
            });
    },

    /**
     * 排队合成并播放：若当前正在播放则加入队列，播完当前后按顺序播放下一条。
     * 用于语音/视频通话场景。options.forUser 为 true 时使用用户 TTS。
     */
    synthesizeAndPlayQueued: function(text, voiceId, language = 'auto', options = {}) {
        const forUser = !!options.forUser;
        if (forUser ? !this.isUserConfigured() : !this.isConfigured()) return;
        const cleanText = this.cleanText(text, forUser ? this.userConfig : this.config);
        if (!cleanText) return;

        const item = { text, voiceId, language: language || 'auto', forUser, options };
        if (this.isPlaying) {
            this.playQueue.push(item);
            return;
        }
        this.isPlaying = true;
        const generation = this.queueGeneration;
        const self = this;
        this.synthesizeAndPlay(text, voiceId, language, options)
            .catch(err => {
                console.error('[TTS] 队列首条播放失败:', err);
            })
            .finally(() => {
                if (generation !== self.queueGeneration) return;
                self.isPlaying = false;
                self._processQueue();
            });
    },

    formatVoiceTranscript: function(text, forUser = false) {
        const cfg = forUser ? this.userConfig : this.config;
        if (cfg.provider !== 'elevenlabs' || cfg.elevenShowTagsInTranscript === true) return text;
        return text.replace(ELEVEN_BRACKET_TEXT, (whole, ascii, wide) =>
            ELEVEN_CUSTOM_TAG.test((ascii ?? wide).trim()) ? '' : whole
        ).trim();
    },

    // 清理文本（移除特殊标记、旁白、双语翻译）
    cleanText: function(text, cfg = this.config) {
        if (!text) return '';
        
        // 移除方括号内容（如 [系统消息]）
        let cleaned;
        if (cfg.provider === 'elevenlabs') {
            const supportsTags = /^eleven_v[34](?:_|$)/.test(cfg.elevenModel || '');
            cleaned = text.replace(ELEVEN_BRACKET_TEXT, (_whole, ascii, wide) => {
                if (!supportsTags) return '';
                const tag = (ascii ?? wide).trim();
                const keep = cfg.elevenTagMode === 'custom'
                    ? ELEVEN_CUSTOM_TAG.test(tag)
                    : tag.split(',').every(part => ELEVEN_PRESET_TAG.test(part.trim()));
                return keep ? '[' + tag + ']' : '';
            });
        } else {
            cleaned = text.replace(/\[(.*?)\]/g, '');
        }
        
        // 移除圆括号和中文括号内容（旁白）
        const expressiveMinimax = (cfg.provider || 'minimax') === 'minimax' && /^speech-2\.8-/.test(cfg.model || '');
        const minimaxTags = /^(?:laughs|chuckle|coughs|clear-throat|groans|breath|pant|inhale|exhale|gasps|sniffs|sighs|snorts|burps|lip-smacking|humming|hissing|emm|sneezes)$/;
        cleaned = cleaned.replace(/[\(（](.*?)[\)）]/g, (whole, tag) => expressiveMinimax && minimaxTags.test(tag) ? whole : '');
        
        // 移除双语模式的「中文翻译」，只读原文
        cleaned = cleaned.replace(/「.*?」/g, '');
        
        // 移除多余空白
        cleaned = cleaned.trim();
        
        return cleaned;
    },

    // Hex 转 Blob（Minimax API 返回的是 hex 编码）
    hexToBlob: function(hex, mimeType = 'audio/mpeg') {
        try {
            // 移除可能的空格和换行
            hex = hex.replace(/\s/g, '');
            
            const byteArray = new Uint8Array(hex.length / 2);
            
            for (let i = 0; i < hex.length; i += 2) {
                byteArray[i / 2] = parseInt(hex.substr(i, 2), 16);
            }
            
            return new Blob([byteArray], { type: mimeType });
        } catch (err) {
            console.error('[TTS] Hex 转换失败:', err);
            throw new Error('音频数据转换失败');
        }
    },

    // Base64 转 Blob（备用，目前不使用）
    base64ToBlob: function(base64, mimeType = 'audio/mpeg') {
        try {
            const byteCharacters = atob(base64);
            const byteNumbers = new Array(byteCharacters.length);
            
            for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            
            const byteArray = new Uint8Array(byteNumbers);
            return new Blob([byteArray], { type: mimeType });
        } catch (err) {
            console.error('[TTS] Base64 转换失败:', err);
            throw new Error('音频数据转换失败');
        }
    },

    // 浏览器不能直接播放裸 PCM，补齐 WAV 文件头后再播放或下载
    pcmToWavBlob: async function(pcmBlob, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
        const pcm = new Uint8Array(await pcmBlob.arrayBuffer());
        const header = new ArrayBuffer(44);
        const view = new DataView(header);
        const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
        const byteRate = sampleRate * channels * bitsPerSample / 8;
        write(0, 'RIFF');
        view.setUint32(4, 36 + pcm.byteLength, true);
        write(8, 'WAVE');
        write(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, channels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, byteRate, true);
        view.setUint16(32, channels * bitsPerSample / 8, true);
        view.setUint16(34, bitsPerSample, true);
        write(36, 'data');
        view.setUint32(40, pcm.byteLength, true);
        return new Blob([header, pcm], { type: 'audio/wav' });
    },

    // 下载语音文件
    download: async function(text, voiceId, language, options = {}) {
        options = { ...options, inspectAction: '下载语音前合成' };
        try {
            const audioUrl = await this.synthesize(text, voiceId, language, options);
            // 从 blob URL 获取 blob
            const blob = await OvoFileDownload.readMedia(audioUrl, 'audio');
            const now = new Date();
            const ts = now.getFullYear().toString() +
                String(now.getMonth() + 1).padStart(2, '0') +
                String(now.getDate()).padStart(2, '0') + '_' +
                String(now.getHours()).padStart(2, '0') +
                String(now.getMinutes()).padStart(2, '0') +
                String(now.getSeconds()).padStart(2, '0');
            const extension = ({ 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac' })[blob.type] || 'mp3';
            const filename = '语音_' + ts + '.' + extension;
            return await OvoFileDownload.save(blob, filename);
        } catch (err) {
            console.error('[TTS] 下载失败:', err);
            throw err;
        }
    },

    // 清空缓存
    clearCache: function() {
        // 释放所有 Blob URL
        for (const url of this.audioCache.values()) {
            URL.revokeObjectURL(url);
        }
        this.audioCache.clear();
        console.log('[TTS] 缓存已清空');
    }
};

// 导出统一名称，并保留旧名称供现有聊天、通话和插件调用
const MinimaxTTSService = TTSService;
window.TTSService = TTSService;
window.MinimaxTTSService = TTSService;

// 页面加载时初始化
if (typeof window !== 'undefined') {
    // 延迟初始化，确保 DOM 和其他依赖已加载
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            TTSService.init();
        });
    } else {
        TTSService.init();
    }
}
