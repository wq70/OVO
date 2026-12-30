const BACKUP_INTERVAL = {
    minHours: 1,
    maxHours: 8760,
    isValid(hours) {
        return Number.isInteger(hours) && hours >= this.minHours && hours <= this.maxHours;
    },
    get inputHint() {
        return '请输入 ' + this.minHours + ' 到 ' + this.maxHours + ' 之间的整小时数';
    }
};

async function createFullBackupData() {
    const backupData = JSON.parse(JSON.stringify(db));
    const keys = window.globalSettingKeysForBackup || [];
    if (dexieDB?.musicAssets) backupData.musicAssets = await dexieDB.musicAssets.toArray();
    if (dexieDB?.chatFileAssets) {
        backupData.chatFileAssets = [];
        for await (const asset of backupChatFiles(chatFileBackupIds(null))) backupData.chatFileAssets.push(asset);
    }
    keys.forEach(k => {
        if (db[k] !== undefined && backupData[k] === undefined) {
            try { backupData[k] = JSON.parse(JSON.stringify(db[k])); } catch (e) { backupData[k] = db[k]; }
        }
    });
    if (dexieDB?.naiVibeAssets) {
        backupData.naiVibeAssets = await dexieDB.naiVibeAssets.toArray();
        backupData.naiVibeEncodings = await dexieDB.naiVibeEncodings.toArray();
        backupData.naiVibeGroups = await dexieDB.naiVibeGroups.toArray();
    }
    backupData._exportVersion = '3.0';
    backupData._exportTimestamp = Date.now();
    return backupData;
}

// 小剧场相关的所有 db 键（用于分类导出/导入）
const THEATER_DB_KEYS = [
    'theaterScenarios', 'theaterPromptPresets',
    'theaterHtmlScenarios', 'theaterHtmlPromptPresets',
    'theaterMode', 'theaterApiSettings', 'theaterFontSize', 'theaterFontPreset'
];
const WORLD_BOOK_BACKUP_METADATA_KEYS = ['worldBookCollections', 'worldBookGroups'];

const PARTIAL_BACKUP_GROUPS = [
    ['会话与资料', [
        ['characters', '单聊角色', ['characters']],
        ['groups', '群聊', ['groups']],
        ['archives', '聊天存档', ['archives']],
        ['chatFolders', '聊天分组', ['chatFolders']],
        ['personas', '身份预设', ['myPersonaPresets', 'activePersonaId']],
        ['favorites', '消息收藏', ['favorites']]
    ]],
    ['内容与应用数据', [
        ['worldBooks', '世界书与目录', ['worldBooks', ...WORLD_BOOK_BACKUP_METADATA_KEYS, 'worldBookCategoryOrder']],
        ['myStickers', '表情包与分类', ['myStickers', 'stickerCategories']],
        ['forumData', '论坛账号、帖子与私信', ['forumPosts', 'forumBindings', 'forumUserProfile', 'forumSettings',
            'forumMessages', 'forumStrangerProfiles', 'forumFriendRequests', 'forumPendingRequestFromUser', 'forumAltAccounts',
            'forumActiveAccountId', 'forumAccountStates', 'forumRelationships', 'forumKnowledge', 'forumSocialEdges',
            'forumStoryThreads', 'forumEvents', 'forumNotifications', 'forumDrafts', 'forumSchemaVersion']],
        ['pomodoroData', '番茄钟任务、记录与设置', ['pomodoroTasks', 'pomodoroSettings', 'pomodoroRecords', 'pomodoroActiveSession']],
        ['musicData', '音乐曲库、歌单与本地音频', ['musicLibrary', 'musicAssets']],
        ['piggyBank', '存钱罐', ['piggyBank']],
        ['phoneControlRecycleBin', '角色回收站', ['phoneControlRecycleBin']]
    ]],
    ['小剧场', [
        ['theaterScenarios', '普通剧情', ['theaterScenarios']],
        ['theaterHtmlScenarios', 'HTML 剧情', ['theaterHtmlScenarios']],
        ['theaterPromptPresets', '普通剧情提示词预设', ['theaterPromptPresets']],
        ['theaterHtmlPromptPresets', 'HTML 剧情提示词预设', ['theaterHtmlPromptPresets']],
        ['theaterDisplay', '显示模式与字号', ['theaterMode', 'theaterFontSize', 'theaterFontPreset']],
        ['theaterApiSettings', '小剧场 API（含密钥）', ['theaterApiSettings']]
    ]],
    ['外观与声音', [
        ['wallpapers', '壁纸与壁纸显示设置', ['wallpaper', 'globalChatWallpaper', 'globalCallWallpaper', 'wallpaperAppearance', 'homeScreenMode']],
        ['themes', '全局主题、夜间模式与 CSS', ['themeSettings', 'themePresets', 'nightModeSettings', 'globalCss', 'globalCssPresets', 'moreProfileCardBg']],
        ['chatAppearance', '聊天外观与气泡预设', ['bubbleCssPresets', 'chatAppearancePresets']],
        ['icons', '应用图标、名称与个性签名', ['customIcons', 'customAppNames', 'namePresets', 'iconPresets', 'homeSignature']],
        ['widgets', '桌面布局、小组件与状态栏', ['homeLayoutMode', 'freeHomeLayout', 'insWidgetSettings', 'homeWidgetSettings',
            'homeWidgetPresets', 'widgetWallpaperPresets', 'freeHomeWidgetPresets', 'homeStatusBarSettings', 'galleryPresets']],
        ['fonts', '字体、字号与字体预设', ['fontUrl', 'localFontName', 'fontSizeScale', 'fontPresets', 'fontBuffer']],
        ['sounds', '聊天与来电提示音、音效预设', ['globalSendSound', 'globalReceiveSound', 'globalMessageSentSound',
            'globalIncomingCallSound', 'multiMsgSoundEnabled', 'soundPresets']]
    ]],
    ['API 与生图', [
        ['chatApi', '聊天 API、节点与路由（含密钥）', ['apiSettings', 'apiPresets', 'apiNodes', 'apiNodeRoutes']],
        ['summaryApi', '总结 API（含密钥）', ['summaryApiSettings', 'summaryApiPresets']],
        ['backgroundApi', '后台消息 API（含密钥）', ['backgroundApiSettings', 'backgroundApiPresets']],
        ['personaApi', '补充人设 API（含密钥）', ['supplementPersonaApiSettings', 'supplementPersonaApiPresets']],
        ['relationshipReviewApi', '人脉自动检查 API（含密钥）', ['relationshipReviewApiSettings', 'relationshipReviewApiPresets']],
        ['relationshipGenerationApi', '人脉生成 API（含密钥）', ['relationshipGenerationApiSettings', 'relationshipGenerationApiPresets']],
        ['peekApi', '查手机 API（含密钥）', ['peekApiSettings', 'peekApiPresets']],
        ['vectorApi', '向量 API（含密钥）', ['vectorApiSettings', 'vectorApiPresets']],
        ['recognitionApis', '识图与表情识别 API（含密钥）', ['imageRecognitionEnabled', 'imageRecognitionApiSettings', 'imageRecognitionApiPresets',
            'stickerRecognitionApiSettings', 'stickerRecognitionApiPresets', 'avatarRecognitionDetailLevel']],
        ['imageApis', '生图 API、模型与预设（含密钥）', ['novelAiSettings', 'novelAiPresets', 'gptImageSettings', 'gptImagePresets',
            'googleImageSettings', 'stabilityImageSettings', 'activeImageProvider', 'imageProviderOrder', 'autoCompressImage', 'imageGenTimeout']],
        ['imageReferences', '生图氛围组、参考图与 VIBE', ['imageAtmosphereGroups', 'activeImageAtmosphereId', 'novelAiVibeSettings',
            'novelAiPreciseReferenceSettings', 'naiVibeAssets', 'naiVibeEncodings', 'naiVibeGroups']],
        ['novelAiStudioWorks', 'NovelAI 创作作品', ['novelAiStudioWorks']],
        ['voiceApis', '语音合成与音色预设（可含密钥）', ['voicePresets', 'ttsPresets']],
        ['forumApiSettings', '论坛 API（含密钥）', ['forumApiSettings']],
        ['weatherApiSettings', '天气 API（含密钥）', ['weatherApiSettings']],
        ['musicServices', '音乐服务设置（含密钥）', ['musicSettings', 'musicSecrets']]
    ]],
    ['功能设置与模板', [
        ['magicRoom', '魔法屋', ['magicRoom']],
        ['promptPresets', '思维链与正则预设', ['cotSettings', 'cotPresets', 'regexFilterPresets']],
        ['memoryTemplates', '记忆表、向量记忆与节点模板', ['memoryTableTemplates', 'vectorMemoryTemplates', 'nodeTemplates', 'nodeSummaryText']],
        ['bilingualSettings', '双语显示偏好', ['bilingualSettings']],
        ['bilingualTranslations', '双语译文缓存', ['bilingualTranslations']],
        ['statusTemplates', '聊天状态栏模板与存储设置', ['statusBarPresets', 'statusStorageSettings']],
        ['keepAlive', '后台保活与音频库', ['keepAliveCodeEnabled', 'keepAliveAutoWakeEnabled', 'keepAliveAudioEnabled',
            'keepAliveAudioSrc', 'keepAliveAudioName', 'keepAliveAudioLibrary']],
        ['otherSettings', '键盘与其他系统偏好', ['savedKeyboardHeight', 'chatKeyboardSettings', 'hasSeenVideoCallDisclaimer', 'hasSeenVideoCallAvatarHint']]
    ]]
];
const partialBackupKeys = new Map(PARTIAL_BACKUP_GROUPS.flatMap(([, items]) => items.map(([id, , keys]) => [id, keys])));
const categorizedBackupKeys = new Set([...partialBackupKeys.values()].flat());
const BACKUP_ASSET_KEYS = new Set(['naiVibeAssets', 'naiVibeEncodings', 'naiVibeGroups', 'musicAssets']);
const SELF_HOSTED_BACKUP_TABLES = ['mcpConnections', 'mcpActivities', 'mcpSettings', 'mcpSecrets',
    'mcpSessions', 'mcpCapabilities', 'mcpSubscriptions', 'mcpTasks'];
const SELF_HOSTED_PREFERENCES_ID = 'restored-preferences';
const SELF_HOSTED_RECORD_TYPES = new Set(['array-start', 'array-item', 'array-end', 'chat-start', 'chat-history',
    'chat-end', 'object-start', 'object-entry', 'object-end', 'value']);
const RESERVED_SELF_HOSTED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SELF_HOSTED_PREFERENCE_KEYS = new Set([
    'ovo_appearance_ui_mode', 'ovo_custom_tutorial_css', 'ovo_custom_tutorial_css_enabled',
    'minimax_tts_config', 'minimax_user_tts_config', 'statusManageBtnPosition', 'imgbb_api_key',
    'sakura_feedback_threads_v1', 'uwu_feedback_threads_v1', 'ephone_feedback_threads_v1',
    'sakura_feedback_draft_private_v1', 'sakura_feedback_draft_public_v1',
    'sakura_feedback_notice_ver', 'sakura_feedback_notice_ver_public'
]);

function formatBackupSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '未知';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let unit = 0;
    while (bytes >= 1024 && unit < units.length - 1) {
        bytes /= 1024;
        unit++;
    }
    return bytes.toLocaleString(undefined, { maximumFractionDigits: unit ? 1 : 0 }) + ' ' + units[unit];
}

function isSelfHostedPreference(key) {
    return SELF_HOSTED_PREFERENCE_KEYS.has(key) || ['ovo_worldbook_group_collapsed:',
        'sakura_feedback_reply_v2:', 'uwu_feedback_reply_v2:', 'ephone_feedback_reply_v2:']
        .some(prefix => key.startsWith(prefix));
}

function readSelfHostedPreferences() {
    return Object.fromEntries(Object.keys(localStorage).filter(isSelfHostedPreference).sort()
        .map(key => [key, localStorage.getItem(key)]));
}

async function applyRestoredSelfHostedPreferences() {
    const state = dexieDB.selfHostedBackupState;
    const restored = await state.get(SELF_HOSTED_PREFERENCES_ID);
    if (!restored) return;
    const before = readSelfHostedPreferences();
    try {
        for (const key of Object.keys(before)) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(restored.value)) localStorage.setItem(key, value);
    } catch (error) {
        for (const key of Object.keys(readSelfHostedPreferences())) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
        throw error;
    }
    await state.delete(SELF_HOSTED_PREFERENCES_ID);
}

// 独立记录键让只含资料或消息的会话备份与完整会话明确区分。
const PARTIAL_CHAT_BACKUP = new Map([
    ['characterProfiles', { table: 'characters', kind: 'profile', label: '单聊角色 · 仅资料' }],
    ['characterMessages', { table: 'characters', kind: 'messages', label: '单聊角色 · 仅消息' }],
    ['groupProfiles', { table: 'groups', kind: 'profile', label: '群聊 · 仅资料' }],
    ['groupMessages', { table: 'groups', kind: 'messages', label: '群聊 · 仅消息' }]
]);
const CHARACTER_PROFILE_FIELDS = ['id', 'realName', 'remarkName', 'avatar', 'persona', 'birthday', 'enableDynamicAge',
    'myName', 'myPersona', 'myAvatar', 'myBirthday', 'myEnableDynamicAge', 'worldBookIds'];
const GROUP_PROFILE_FIELDS = ['id', 'name', 'avatar', 'worldBookIds'];
const GROUP_MEMBER_PROFILE_FIELDS = ['id', 'originalCharId', 'realName', 'groupNickname', 'persona', 'avatar'];
const GROUP_IDENTITY_FIELDS = ['nickname', 'persona', 'avatar', 'birthday', 'enableDynamicAge'];

function pickBackupFields(source, fields) {
    return Object.fromEntries(fields.filter(field => source?.[field] !== undefined).map(field => [field, source[field]]));
}

function getChatBackupProfile(chat, table) {
    if (table === 'characters') return pickBackupFields(chat, CHARACTER_PROFILE_FIELDS);
    const profile = pickBackupFields(chat, GROUP_PROFILE_FIELDS);
    if (chat.me) profile.me = pickBackupFields(chat.me, GROUP_IDENTITY_FIELDS);
    if (Array.isArray(chat.members)) {
        profile.members = chat.members.filter(member => member?.id).map(member => pickBackupFields(member, GROUP_MEMBER_PROFILE_FIELDS));
    }
    return profile;
}

// 分类导出：只包含选中的表
async function createPartialBackupData(selectedKeys) {
    const keys = window.globalSettingKeysForBackup || [];
    const result = { _exportVersion: '3.0_partial', _exportTimestamp: Date.now(), _exportTables: selectedKeys };
    for (const key of selectedKeys) {
        if (key === 'globalSettings') {
            result.globalSettings = {};
            if (dexieDB?.musicAssets) result.globalSettings.musicAssets = await dexieDB.musicAssets.toArray();
            keys.forEach(k => { result.globalSettings[k] = db[k] !== undefined ? JSON.parse(JSON.stringify(db[k])) : undefined; });
            if (dexieDB?.naiVibeAssets) {
                result.globalSettings.naiVibeAssets = await dexieDB.naiVibeAssets.toArray();
                result.globalSettings.naiVibeEncodings = await dexieDB.naiVibeEncodings.toArray();
                result.globalSettings.naiVibeGroups = await dexieDB.naiVibeGroups.toArray();
            }
        } else if (key === 'theaterData') {
            result.theaterData = {};
            THEATER_DB_KEYS.forEach(k => { result.theaterData[k] = db[k] !== undefined ? JSON.parse(JSON.stringify(db[k])) : undefined; });
        } else if (db[key] !== undefined) {
            result[key] = JSON.parse(JSON.stringify(db[key]));
        }
    }
    if (selectedKeys.includes('worldBooks')) {
        for (const key of WORLD_BOOK_BACKUP_METADATA_KEYS) {
            if (db[key] !== undefined) result[key] = JSON.parse(JSON.stringify(db[key]));
        }
    }
    const fileIds = chatFileBackupIds(selectedKeys);
    if (fileIds.length) {
        result.chatFileAssets = [];
        for await (const asset of backupChatFiles(fileIds)) result.chatFileAssets.push(asset);
    }
    return result;
}

// 大数据备份采用逐记录 NDJSON + gzip。旧 .ee 仍由原导入逻辑读取。
// 记录保持足够小，避免同时创建完整 db 副本、完整 JSON 字符串和压缩输入。
const OVO_STREAM_BACKUP_FORMAT = 'ovo-stream-backup';
const OVO_STREAM_BACKUP_FORMAT_REVISION = 1;
const OVO_STREAM_HISTORY_BATCH_BYTES = 512 * 1024;
const OVO_STREAM_HISTORY_BATCH_COUNT = 50;

function chatFileBackupIds(selectedKeys) {
    if (!window.OvoChatFiles || !dexieDB?.chatFileAssets) return [];
    const roots = [];
    const characters = db.characters || [];
    if (!selectedKeys || selectedKeys.includes('characters')) roots.push(...characters);
    else if (selectedKeys.includes('characterMessages')) roots.push(...characters.map(chat => chat.history));
    if (!selectedKeys || selectedKeys.includes('archives')) roots.push(...(db.archives || []));
    return [...window.OvoChatFiles.references(roots)].sort();
}

async function* backupChatFiles(ids) {
    for (let index = 0; index < ids.length; index += 2) {
        const assets = await dexieDB.chatFileAssets.bulkGet(ids.slice(index, index + 2));
        for (const asset of assets) if (asset) yield asset;
    }
}

function getBackupDataKeys(selectedKeys) {
    const allGlobalKeys = window.globalSettingKeysForBackup || [];
    const keys = new Set();

    if (!Array.isArray(selectedKeys)) {
        Object.keys(db || {}).forEach(key => keys.add(key));
        allGlobalKeys.forEach(key => {
            if (db[key] !== undefined) keys.add(key);
        });
        BACKUP_ASSET_KEYS.forEach(key => keys.add(key));
    } else {
        const scopes = getPartialChatScopes(selectedKeys);
        const add = key => {
            if (db[key] !== undefined || BACKUP_ASSET_KEYS.has(key)) keys.add(key);
        };
        selectedKeys.forEach(key => {
            if (key === 'globalSettings') {
                allGlobalKeys.forEach(add);
                BACKUP_ASSET_KEYS.forEach(add);
            } else if (key === 'theaterData') {
                THEATER_DB_KEYS.forEach(add);
            } else if (PARTIAL_CHAT_BACKUP.has(key)) {
                if (Array.isArray(db[PARTIAL_CHAT_BACKUP.get(key).table])) keys.add(key);
            } else {
                (partialBackupKeys.get(key) || [key]).forEach(add);
            }
            if (key === 'otherSettings') allGlobalKeys.filter(setting => !categorizedBackupKeys.has(setting)).forEach(add);
        });
        for (const table of scopes.keys()) {
            if (keys.has(table)) throw new Error('同一类会话只能选择一种导出范围');
        }
    }

    return Array.from(keys).filter(key => !key.startsWith('_export'));
}

function getPartialChatScopes(keys) {
    const scopes = new Map();
    for (const key of keys) {
        const scope = PARTIAL_CHAT_BACKUP.get(key);
        if (!scope) continue;
        if (scopes.has(scope.table)) throw new Error('同一类会话只能选择一种备份范围');
        scopes.set(scope.table, { ...scope, key });
    }
    return scopes;
}

function estimateBackupValueBytes(value, limit = OVO_STREAM_HISTORY_BATCH_BYTES) {
    if (value == null) return 4;
    if (typeof value === 'string') return Math.min(limit, value.length * 2 + 2);
    if (typeof value !== 'object') return 16;

    let total = 2;
    const stack = [value];
    const seen = new Set();
    while (stack.length && total < limit) {
        const current = stack.pop();
        if (!current || typeof current !== 'object' || seen.has(current)) continue;
        seen.add(current);
        const values = Array.isArray(current) ? current : Object.values(current);
        for (const item of values) {
            if (typeof item === 'string') total += item.length * 2 + 2;
            else if (item && typeof item === 'object') stack.push(item);
            else total += 16;
            if (total >= limit) break;
        }
    }
    return Math.min(total, limit);
}

async function* createBackupRecordStream(options = {}) {
    const selectedKeys = Array.isArray(options.selectedKeys) ? options.selectedKeys : null;
    const dataKeys = getBackupDataKeys(selectedKeys);
    const chatFileIds = chatFileBackupIds(selectedKeys);
    if (chatFileIds.length && !dataKeys.includes('chatFileAssets')) dataKeys.push('chatFileAssets');
    const selfHosted = !!options.selfHosted && !selectedKeys;
    let persistedSettings;
    if (selfHosted) {
        const rows = await dexieDB.globalSettings.toArray();
        persistedSettings = new Map(rows.filter(({ key }) => typeof key === 'string' &&
            !key.startsWith('_export') && !RESERVED_SELF_HOSTED_KEYS.has(key)).map(({ key, value }) => [key, value]));
        for (const key of persistedSettings.keys()) if (!dataKeys.includes(key)) dataKeys.push(key);
        dataKeys.sort();
    }
    let recordCount = 0;
    let processedItems = 0;
    let processedMessages = 0;

    const makeRecord = (record) => {
        recordCount++;
        return selfHosted ? OVOSelfBackupFormat.encodeRecord(record) : record;
    };

    yield makeRecord({
        type: 'header',
        format: OVO_STREAM_BACKUP_FORMAT,
        formatRevision: OVO_STREAM_BACKUP_FORMAT_REVISION,
        exportVersion: selectedKeys ? '3.0_partial' : '3.0',
        exportTimestamp: selfHosted ? 0 : Date.now(),
        ...(selfHosted ? { selfHosted: true } : {}),
        partial: !!selectedKeys,
        exportTables: selectedKeys || null,
        dataKeys
    });

    for (const key of dataKeys) {
        if (key === 'chatFileAssets') {
            yield makeRecord({ type: 'array-start', key });
            let index = 0;
            for await (const asset of backupChatFiles(chatFileIds)) {
                yield makeRecord({ type: 'array-item', key, index: index++, value: asset });
            }
            yield makeRecord({ type: 'array-end', key });
            continue;
        }
        const scope = PARTIAL_CHAT_BACKUP.get(key);
        const dataKey = scope?.table || key;
        const value = BACKUP_ASSET_KEYS.has(key) && dexieDB?.[key]
            ? await dexieDB[key].toArray()
            : Object.hasOwn(db, dataKey) ? db[dataKey] : persistedSettings?.get(dataKey);
        if (value === undefined) continue;

        if ((dataKey === 'characters' || dataKey === 'groups') && Array.isArray(value)) {
            yield makeRecord({ type: 'array-start', key });
            for (let chatIndex = 0; chatIndex < value.length; chatIndex++) {
                const chat = value[chatIndex];
                if (scope && !chat?.id) continue;
                let metadata;
                if (scope?.kind === 'profile') metadata = getChatBackupProfile(chat, dataKey);
                else if (scope?.kind === 'messages') metadata = { id: chat.id };
                else {
                    metadata = { ...chat };
                    delete metadata.history;
                }
                yield makeRecord({ type: 'chat-start', key, chatIndex, value: metadata });

                const history = scope?.kind !== 'profile' && Array.isArray(chat?.history) ? chat.history : [];
                let batch = [];
                let batchBytes = 0;
                for (let messageIndex = 0; messageIndex < history.length; messageIndex++) {
                    const message = history[messageIndex];
                    const estimatedBytes = estimateBackupValueBytes(message);
                    if (batch.length && (batch.length >= OVO_STREAM_HISTORY_BATCH_COUNT || batchBytes + estimatedBytes > OVO_STREAM_HISTORY_BATCH_BYTES)) {
                        yield makeRecord({ type: 'chat-history', key, chatIndex, value: batch });
                        processedMessages += batch.length;
                        batch = [];
                        batchBytes = 0;
                    }
                    batch.push(message);
                    batchBytes += estimatedBytes;
                }
                if (batch.length) {
                    yield makeRecord({ type: 'chat-history', key, chatIndex, value: batch });
                    processedMessages += batch.length;
                }
                yield makeRecord({ type: 'chat-end', key, chatIndex });
                processedItems++;
                if (typeof options.onProgress === 'function') {
                    options.onProgress({ key, processedItems, processedMessages, recordCount });
                }
                await yieldBackupTask();
            }
            yield makeRecord({ type: 'array-end', key });
        } else if (Array.isArray(value)) {
            yield makeRecord({ type: 'array-start', key });
            for (let index = 0; index < value.length; index++) {
                yield makeRecord({ type: 'array-item', key, index, value: value[index] });
                processedItems++;
                if (processedItems % 25 === 0) {
                    if (typeof options.onProgress === 'function') {
                        options.onProgress({ key, processedItems, processedMessages, recordCount });
                    }
                    await yieldBackupTask();
                }
            }
            yield makeRecord({ type: 'array-end', key });
        } else if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
            yield makeRecord({ type: 'object-start', key });
            let propertyIndex = 0;
            for (const [property, propertyValue] of Object.entries(value)) {
                yield makeRecord({ type: 'object-entry', key, property, value: propertyValue });
                propertyIndex++;
                processedItems++;
                if (propertyIndex % 25 === 0) await yieldBackupTask();
            }
            yield makeRecord({ type: 'object-end', key });
        } else {
            yield makeRecord({ type: 'value', key, value });
            processedItems++;
        }
    }

    if (selfHosted) {
        for (const table of SELF_HOSTED_BACKUP_TABLES) {
            for (const value of await dexieDB[table].toArray()) {
                yield makeRecord({ type: 'self-hosted-extra', table, value });
            }
        }
        yield makeRecord({ type: 'self-hosted-extra', table: 'preferences', value: readSelfHostedPreferences() });
    }

    yield {
        type: 'footer',
        recordCount,
        processedItems,
        processedMessages,
        completed: true
    };
}

function yieldBackupTask() {
    return new Promise(resolve => setTimeout(resolve, 0));
}

function createBackupCompressionWorker() {
    if (typeof Worker === 'undefined' || typeof CompressionStream === 'undefined') return null;
    const source = `
        let writer = null;
        let readerTask = null;
        let chunks = [];
        const encoder = new TextEncoder();
        self.onmessage = async (event) => {
            const message = event.data || {};
            try {
                if (message.type === 'start') {
                    const compression = new CompressionStream('gzip');
                    writer = compression.writable.getWriter();
                    chunks = [];
                    readerTask = (async () => {
                        const reader = compression.readable.getReader();
                        while (true) {
                            const result = await reader.read();
                            if (result.done) break;
                            chunks.push(result.value);
                        }
                    })();
                    self.postMessage({ type: 'ready' });
                } else if (message.type === 'record') {
                    await writer.write(encoder.encode(JSON.stringify(message.record) + '\\n'));
                    self.postMessage({ type: 'ack' });
                } else if (message.type === 'finish') {
                    await writer.close();
                    await readerTask;
                    const blob = new Blob(chunks, { type: 'application/octet-stream' });
                    chunks = [];
                    self.postMessage({ type: 'done', blob });
                } else if (message.type === 'abort') {
                    if (writer) await writer.abort(new Error('Backup cancelled'));
                    chunks = [];
                    self.close();
                }
            } catch (error) {
                self.postMessage({ type: 'error', message: error && error.message ? error.message : String(error) });
            }
        };
    `;
    const workerUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
        const worker = new Worker(workerUrl);
        worker.__ovoWorkerUrl = workerUrl;
        return worker;
    } catch (error) {
        URL.revokeObjectURL(workerUrl);
        console.warn('备份 Worker 不可用，使用分块主线程兼容模式:', error);
        return null;
    }
}

function waitForBackupWorker(worker, expectedType, signal) {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
            if (signal) signal.removeEventListener('abort', onAbort);
        };
        const onMessage = event => {
            const message = event.data || {};
            if (message.type === 'error') {
                cleanup();
                reject(new Error(message.message || '备份后台任务失败'));
            } else if (message.type === expectedType) {
                cleanup();
                resolve(message);
            }
        };
        const onError = event => {
            cleanup();
            reject(event.error || new Error(event.message || '备份后台任务失败'));
        };
        const onAbort = () => {
            cleanup();
            reject(new DOMException('Backup cancelled', 'AbortError'));
        };
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        if (signal) {
            if (signal.aborted) return onAbort();
            signal.addEventListener('abort', onAbort, { once: true });
        }
    });
}

// Resolve relative to this script, including installations under a repository path.
const backupCodecUrl = typeof document !== 'undefined' && document.currentScript?.src
    ? new URL('../../vendor/pako.min.js', document.currentScript.src).href : 'js/vendor/pako.min.js';
let backupCodecPromise;
function loadBackupCodec() {
    if (!backupCodecPromise) {
        backupCodecPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = backupCodecUrl;
            script.onload = script.onerror = () => {
                script.remove();
                if (window.pako?.Deflate && window.pako?.Inflate) resolve(window.pako);
                else reject(new Error('备份工具未加载成功，请联网后重试'));
            };
            document.head.append(script);
        }).catch(error => {
            backupCodecPromise = null;
            throw error;
        });
    }
    return backupCodecPromise;
}

function encodeBackupLine(encoder, record, policy) {
    const bytes = encoder.encode(JSON.stringify(record, policy?.replacer) + '\n');
    policy?.checkSize(bytes.length);
    return bytes;
}

async function compressBackupWithCodec(recordStream, signal, policy) {
    const { Deflate } = await loadBackupCodec();
    const gzip = new Deflate({ gzip: true, level: 1, chunkSize: 64 * 1024 });
    const chunks = [];
    gzip.onData = chunk => chunks.push(chunk);
    const encoder = new TextEncoder();
    let lastYield = Date.now();
    const checkCancelled = () => {
        if (signal?.aborted) throw new DOMException('Backup cancelled', 'AbortError');
    };
    checkCancelled();
    for await (const record of recordStream) {
        const bytes = encodeBackupLine(encoder, record, policy);
        for (let start = 0; start < bytes.length; start += 65536) {
            checkCancelled();
            if (!gzip.push(bytes.subarray(start, start + 65536), false)) throw new Error('备份压缩失败');
            if (Date.now() - lastYield >= 16) {
                await yieldBackupTask();
                lastYield = Date.now();
            }
        }
    }
    checkCancelled();
    if (!gzip.push(new Uint8Array(0), true) || gzip.err) throw new Error('备份压缩失败');
    return new Blob(chunks, { type: 'application/octet-stream' });
}

async function openBackupStream(file) {
    if (typeof DecompressionStream === 'function' && typeof file.stream === 'function') {
        try {
            return file.stream().pipeThrough(new DecompressionStream('gzip'));
        } catch (_) { /* Some engines expose the constructor without gzip support. */ }
    }
    const { Inflate } = await loadBackupCodec();
    const gzip = new Inflate({ windowBits: 31, chunkSize: 64 * 1024 });
    let offset = 0;
    return new ReadableStream({
        start(controller) { gzip.onData = chunk => controller.enqueue(chunk); },
        async pull(controller) {
            // Feed small pieces on demand. Only the gzip trailer may finish the
            // stream: forcing a final flush could accept a truncated archive.
            // A partial input block may not produce any output. Keep feeding
            // until there is a queued chunk or the reader would wait forever.
            while (controller.desiredSize > 0) {
                const bytes = new Uint8Array(await file.slice(offset, offset + 4096).arrayBuffer());
                if (!controller.desiredSize) return;
                offset += bytes.length;
                if (!bytes.length || !gzip.push(bytes, false) || gzip.err || gzip.strm.avail_in ||
                    gzip.ended !== (offset === file.size)) {
                    throw new Error('备份文件损坏或不完整，请重新选择文件');
                }
                if (gzip.ended) {
                    controller.close();
                    return;
                }
            }
        }
    });
}

async function readLegacyBackup(file) {
    return JSON.parse(await new Response(await openBackupStream(file)).text());
}

async function compressBackupRecordsOnMainThread(recordStream, signal, policy) {
    let gzip;
    try {
        if (typeof CompressionStream === 'function') gzip = new CompressionStream('gzip');
    } catch (_) { /* Fall through to the bundled codec. */ }
    if (!gzip) return compressBackupWithCodec(recordStream, signal, policy);
    const encoder = new TextEncoder();
    const iterator = recordStream[Symbol.asyncIterator]();
    const readable = new ReadableStream({
        async pull(controller) {
            if (signal && signal.aborted) {
                controller.error(new DOMException('Backup cancelled', 'AbortError'));
                return;
            }
            const result = await iterator.next();
            if (result.done) controller.close();
            else controller.enqueue(encodeBackupLine(encoder, result.value, policy));
        },
        async cancel() {
            if (iterator.return) await iterator.return();
        }
    });
    return new Response(readable.pipeThrough(gzip)).blob();
}

async function createCompressedBackupBlob(options = {}) {
    const signal = options.signal;
    const worker = createBackupCompressionWorker();
    if (!worker) return compressBackupRecordsOnMainThread(createBackupRecordStream(options), signal);

    try {
        worker.postMessage({ type: 'start' });
        await waitForBackupWorker(worker, 'ready', signal);
        for await (const record of createBackupRecordStream(options)) {
            if (signal && signal.aborted) throw new DOMException('Backup cancelled', 'AbortError');
            worker.postMessage({ type: 'record', record });
            await waitForBackupWorker(worker, 'ack', signal);
        }
        worker.postMessage({ type: 'finish' });
        const result = await waitForBackupWorker(worker, 'done', signal);
        return result.blob;
    } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        console.warn('备份 Worker 执行失败，使用分块主线程兼容模式:', error);
        return compressBackupRecordsOnMainThread(createBackupRecordStream(options), signal);
    } finally {
        worker.terminate();
        if (worker.__ovoWorkerUrl) URL.revokeObjectURL(worker.__ovoWorkerUrl);
    }
}

async function* readGzipBackupLines(file, limits) {
    const stream = await openBackupStream(file);
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: !!limits });
    let bytesRead = 0;
    let buffer = '';
    try {
        while (true) {
            if (limits?.signal?.aborted) throw new DOMException('已取消', 'AbortError');
            const result = await reader.read();
            if (result.done) break;
            bytesRead += result.value.byteLength;
            if (bytesRead > limits?.maxBytes) throw new Error('救援文件解压后过大，已停止读取。');
            let offset = buffer.length;
            buffer += decoder.decode(result.value, { stream: true });
            let newlineIndex;
            while ((newlineIndex = buffer.indexOf('\n', offset)) !== -1) {
                if (newlineIndex > limits?.maxLine) throw new Error('救援文件单条记录过大，已停止读取。');
                offset = 0;
                const line = buffer.slice(0, newlineIndex);
                buffer = buffer.slice(newlineIndex + 1);
                if (line.trim()) yield line;
            }
            if (buffer.length > limits?.maxLine) throw new Error('救援文件单条记录过大，已停止读取。');
        }
        buffer += decoder.decode();
        if (buffer.trim()) yield buffer;
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

// 救援文件有独立标记，不能进入普通备份的覆盖式导入流程。
// 这里仅将外部提供的记录流与本地文件互转，不打开任何数据库。
(() => {
    const tables = new Set(['characters', 'groups', 'worldBooks', 'myStickers', 'archives',
        'globalSettings', ...BACKUP_ASSET_KEYS, 'chatFileAssets', 'callAudio']);
    const limits = { maxBytes: 4 * 1024 ** 3, maxLine: 64 * 1024 ** 2 };
    const maxRows = 1_000_000;
    const maxItems = 2_000_000;
    const invalid = () => { throw new Error('救援文件不完整或记录格式不正确，请重新选择原文件。'); };
    const abort = () => new DOMException('已取消', 'AbortError');
    const validId = id => (typeof id === 'string' && !!id && !RESERVED_SELF_HOSTED_KEYS.has(id))
        || Number.isSafeInteger(id);
    function safeKey(key, value) {
        if (RESERVED_SELF_HOSTED_KEYS.has(key)) invalid();
        return value;
    }

    function checkRow(table, value) {
        if (!tables.has(table) || !value || typeof value !== 'object' || Array.isArray(value)) invalid();
        if (table === 'globalSettings') {
            if (!window.globalSettingKeysForBackup?.includes(value.key) || value.value === undefined) invalid();
        } else if (table === 'callAudio') {
            if (!validId(value.chatId) || !validId(value.recordId) || !validId(value.line)
                    || !(value.blob instanceof Blob)) invalid();
        } else if (!validId(value.id)) invalid();
        if (table === 'characters' || table === 'groups') {
            if (value.history != null && !Array.isArray(value.history)) invalid();
        }
    }

    // 大会话、存档与数组型设置按条切片。二进制字段复用现有的文件/字节数组编码。
    function splitTarget(table, value) {
        if (table === 'globalSettings') return [value, 'value'];
        if (table === 'archives') return [value.snapshot, 'history'];
        if (table === 'characters' || table === 'groups') return [value, 'history'];
        return [];
    }

    async function* records(rows, signal, onProgress) {
        let count = 0;
        yield { type: 'header', format: 'ovo-rescue', version: 1 };
        for await (const { table, value } of rows) {
            if (signal?.aborted) throw abort();
            checkRow(table, value);
            if (++count > maxRows) invalid();
            const [object, field] = splitTarget(table, value);
            const items = object?.[field];
            if (!Array.isArray(items) || !items.length) {
                yield OVOSelfBackupFormat.encodeRecord({ type: 'row', table, value });
            } else {
                if (items.length > maxItems) invalid();
                const empty = { ...object, [field]: [] };
                const metadata = object === value ? empty : { ...value, snapshot: empty };
                yield OVOSelfBackupFormat.encodeRecord({ type: 'row', table, value: metadata, length: items.length });
                let start = 0;
                while (start < items.length) {
                    if (signal?.aborted) throw abort();
                    let end = start, size = 0;
                    while (end < items.length && end - start < OVO_STREAM_HISTORY_BATCH_COUNT
                            && size < OVO_STREAM_HISTORY_BATCH_BYTES) {
                        size += estimateBackupValueBytes(items[end++]);
                    }
                    yield OVOSelfBackupFormat.encodeRecord({ type: 'items', start, value: items.slice(start, end) });
                    start = end;
                }
            }
            if (count % 50 === 0) {
                onProgress?.('正在打包救援资料，已处理 ' + count + ' 条记录…');
                await yieldBackupTask();
            }
        }
        if (!count) throw new Error('未找到可导出的记录。');
        yield { type: 'footer', count };
    }

    // 既有保存面板挂在页面上，苹果桌面版需在当前顶层弹窗内完成第二次点按。
    async function saveFile(blob, filename, signal, onProgress) {
        const mount = document.getElementById('storage-rescue-download');
        const standalone = navigator.standalone === true ||
            ((/iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
                window.matchMedia?.('(display-mode: standalone)').matches);
        if (!standalone || !mount) {
            if (!await window.OvoFileDownload.save(blob, filename)) throw abort();
            return true;
        }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.textContent = '直接下载';
        link.className = 'rescue-action';
        link.style.cssText = 'text-align:center;text-decoration:none;box-sizing:border-box';
        const share = document.createElement('button');
        share.type = 'button';
        share.className = 'rescue-action rescue-primary';
        share.textContent = '保存到文件';
        let file;
        try {
            const candidate = new File([blob], filename, { type: 'application/octet-stream' });
            if (navigator.share && navigator.canShare?.({ files: [candidate] })) file = candidate;
        } catch (_) { /* 仍可直接下载。 */ }
        const previous = document.activeElement;
        let cancel;
        try {
            onProgress?.('救援文件已准备好，请选择保存方式。');
            mount.classList.add('rescue-actions');
            if (file) mount.append(share);
            mount.append(link);
            (file ? share : link).focus();
            return await new Promise((resolve, reject) => {
                cancel = () => reject(abort());
                if (signal?.aborted) return cancel();
                signal?.addEventListener('abort', cancel, { once: true });
                link.onclick = () => setTimeout(() => resolve(true), 0);
                share.onclick = async () => {
                    share.disabled = true;
                    try {
                        await navigator.share({ files: [file] });
                        resolve(true);
                    } catch (error) {
                        if (error.name === 'AbortError') cancel();
                        else if (!signal?.aborted) onProgress?.('系统保存未完成，请选择直接下载。');
                    } finally { share.disabled = false; }
                };
            });
        } finally {
            signal?.removeEventListener('abort', cancel);
            link.remove();
            share.remove();
            mount.classList.remove('rescue-actions');
            setTimeout(() => URL.revokeObjectURL(link.href), 60000);
            if (previous?.isConnected) previous.focus?.({ preventScroll: true });
        }
    }

    window.exportRescueBackup = async (rows, { signal, onProgress } = {}) => {
        if (signal?.aborted) throw abort();
        if (!window.OVOSelfBackupFormat) throw new Error('救援文件工具没有加载，请重新打开页面。');
        const source = records(rows, signal, onProgress);
        let total = 0;
        try {
            const blob = await compressBackupRecordsOnMainThread(source, signal, {
                replacer: safeKey,
                checkSize(bytes) {
                    total += bytes;
                    if (bytes > limits.maxLine || total > limits.maxBytes)
                        throw new Error('救援资料过大，无法安全导出。请改用本机恢复副本。');
                }
            });
            if (signal?.aborted) throw abort();
            return await saveFile(blob, 'OVO-数据救援-' + Date.now() + '.ovorescue', signal, onProgress);
        } finally {
            await source.return();
        }
    };

    // 仅允许本版本生成的表与设置。读到文件末尾并核对计数之前，副本不得开放。
    window.readRescueBackup = async function* (file, { signal, onProgress } = {}) {
        if (signal?.aborted) throw abort();
        if (!(file instanceof Blob) || !file.size || file.size > limits.maxBytes) invalid();
        if (!window.OVOSelfBackupFormat) throw new Error('救援文件工具没有加载，请重新打开页面。');
        let header = false, footer = false, pending = null, count = 0;
        for await (const line of readGzipBackupLines(file, { ...limits, signal })) {
            if (footer) invalid();
            let record;
            try { record = JSON.parse(line, safeKey); }
            catch (_) { invalid(); }
            if (!record || typeof record !== 'object' || Array.isArray(record)) invalid();
            if (!header) {
                if (record.type !== 'header' || record.format !== 'ovo-rescue' || record.version !== 1)
                    throw new Error('请选择通过「数据救援」导出的 .ovorescue 文件。');
                header = true;
                continue;
            }
            if (!pending && record.type === 'footer') {
                if (!count || record.count !== count) invalid();
                footer = true;
                continue;
            }
            if (pending) {
                if (record.type !== 'items' || record.start !== pending.items.length ||
                        !Array.isArray(record.value) || !record.value.length ||
                        record.value.length > OVO_STREAM_HISTORY_BATCH_COUNT ||
                        record.start + record.value.length > pending.length) invalid();
                pending.items.push(...OVOSelfBackupFormat.decodeRecord(record).value);
                if (pending.items.length < pending.length) continue;
                yield { table: pending.table, value: pending.value };
                pending = null;
            } else {
                if (record.type !== 'row' || !tables.has(record.table) || ++count > maxRows) invalid();
                const { table, value, length } = OVOSelfBackupFormat.decodeRecord(record);
                checkRow(table, value);
                if (length === undefined) {
                    yield { table, value };
                } else {
                    const [object, field] = splitTarget(table, value);
                    const items = object?.[field];
                    if (!Number.isSafeInteger(length) || length < 1 || length > maxItems ||
                            !Array.isArray(items) || items.length) invalid();
                    pending = { table, value, items, length };
                    continue;
                }
            }
            if (count % 50 === 0) {
                onProgress?.('正在读取救援文件，已核对 ' + count + ' 条记录…');
                await yieldBackupTask();
            }
        }
        if (!footer) invalid();
    };
})();

async function inspectBackupArchive(file) {
    try {
        const stream = await openBackupStream(file);
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        let prefix = '';
        while (prefix.length < 65536) {
            const result = await reader.read();
            if (result.done) break;
            prefix += decoder.decode(result.value, { stream: true });
            const newlineIndex = prefix.indexOf('\n');
            if (newlineIndex !== -1) {
                const firstRecord = JSON.parse(prefix.slice(0, newlineIndex));
                await reader.cancel();
                if (firstRecord && firstRecord.type === 'header' && firstRecord.format === OVO_STREAM_BACKUP_FORMAT) {
                    return { stream: true, header: firstRecord };
                }
                return { stream: false, header: null };
            }
        }
        await reader.cancel();
        // 旧格式是单个完整 JSON，通常没有换行；无需在探测阶段把它完整读入内存。
        return { stream: false, header: null };
    } catch (error) {
        if (error instanceof SyntaxError) return { stream: false, header: null };
        throw error;
    }
}

async function validateStreamBackup(file, onProgress, signal) {
    let header = null;
    let footer = null;
    let parsedRecordCount = 0;
    let uncompressedBytes = 0;
    for await (const line of readGzipBackupLines(file)) {
        signal?.throwIfAborted();
        uncompressedBytes += line.length * 2 + 2;
        const record = JSON.parse(line);
        if (!header) {
            if (record.type !== 'header' || record.format !== OVO_STREAM_BACKUP_FORMAT) {
                throw new Error('不是有效的大数据备份文件');
            }
            header = record;
        } else if (record.type === 'footer') {
            if (header.selfHosted && footer) throw new Error('备份包含重复的完成标记');
            footer = record;
        } else {
            if (header.selfHosted && (footer || record.type === 'header')) {
                throw new Error('自建备份记录顺序无效');
            }
            parsedRecordCount++;
            if (parsedRecordCount % 200 === 0 && typeof onProgress === 'function') {
                onProgress(`正在校验备份... ${parsedRecordCount} 条`);
                await yieldBackupTask();
            }
        }
    }
    if (!footer || !footer.completed) throw new Error('备份文件不完整，缺少完成标记');
    if (footer.recordCount !== parsedRecordCount + 1) throw new Error('备份文件记录数量校验失败');
    if (header.selfHosted && (header.formatRevision !== OVO_STREAM_BACKUP_FORMAT_REVISION ||
        !Array.isArray(header.dataKeys) || !['characters', 'groups', 'worldBooks'].every(key => header.dataKeys.includes(key)))) {
        throw new Error('自建备份的数据结构不兼容');
    }
    return { file, header, footer, uncompressedBytes };
}

async function ensureImportStorageCapacity(validation, isPartial) {
    if (isPartial || !navigator.storage || !navigator.storage.estimate) return;
    try {
        const estimate = await navigator.storage.estimate();
        if (!Number.isFinite(estimate.quota) || !Number.isFinite(estimate.usage)) return;
        const available = estimate.quota - estimate.usage;
        const required = Math.ceil(validation.uncompressedBytes * 1.15);
        if (available < required) {
            throw new Error(`存储空间不足：安全导入约需 ${formatBackupSize(required)} 可用空间，当前约剩余 ${formatBackupSize(Math.max(0, available))}`);
        }
    } catch (error) {
        if (error && error.message && error.message.startsWith('存储空间不足')) throw error;
    }
}

function getDexieTableForBackupKey(key, staging = false) {
    if (!dexieDB) return null;
    if (key === 'musicAssets' && dexieDB.musicAssets) return staging ? dexieDB.importMusicAssets : dexieDB.musicAssets;
    if (key === 'chatFileAssets' && dexieDB.chatFileAssets) return staging ? dexieDB.importChatFileAssets : dexieDB.chatFileAssets;
    if (key === 'characters') return staging ? dexieDB.importCharacters : dexieDB.characters;
    if (key === 'groups') return staging ? dexieDB.importGroups : dexieDB.groups;
    if (key === 'worldBooks') return staging ? dexieDB.importWorldBooks : dexieDB.worldBooks;
    if (key === 'myStickers') return staging ? dexieDB.importMyStickers : dexieDB.myStickers;
    if (key === 'archives' && dexieDB.archives) return staging ? dexieDB.importArchives : dexieDB.archives;
    if (key === 'naiVibeAssets' && dexieDB.naiVibeAssets) return staging ? dexieDB.importNaiVibeAssets : dexieDB.naiVibeAssets;
    if (key === 'naiVibeEncodings' && dexieDB.naiVibeEncodings) return staging ? dexieDB.importNaiVibeEncodings : dexieDB.naiVibeEncodings;
    if (key === 'naiVibeGroups' && dexieDB.naiVibeGroups) return staging ? dexieDB.importNaiVibeGroups : dexieDB.naiVibeGroups;
    return null;
}

function getImportStagingTables(selfHosted = false) {
    return [
        dexieDB.importCharacters,
        dexieDB.importGroups,
        dexieDB.importWorldBooks,
        dexieDB.importMyStickers,
        dexieDB.importArchives,
        dexieDB.importGlobalSettings,
        dexieDB.importNaiVibeAssets,
        dexieDB.importNaiVibeEncodings,
        dexieDB.importNaiVibeGroups,
        dexieDB.importMusicAssets,
        dexieDB.importChatFileAssets,
        selfHosted && dexieDB.importSelfHostedData
    ].filter(Boolean);
}

async function clearImportStaging(selfHosted = false) {
    await Promise.all(getImportStagingTables(selfHosted).map(table => table.clear()));
}

async function copyDexieTableRecords(source, target) {
    await source.toCollection().each(record => {
        return target.put(record);
    });
}

async function copyPartialChatRecords(source, target, scope) {
    if (!scope) {
        await copyDexieTableRecords(source, target);
        return 0;
    }

    let skipped = 0;
    let page = await source.orderBy('id').limit(10).toArray();
    while (page.length) {
        for (const record of page) {
            const existing = await target.get(record.id);
            if (scope.kind === 'messages') {
                if (existing) await target.put({ ...existing, history: record.history });
                else skipped++;
                continue;
            }

            const profile = getChatBackupProfile(record, scope.table);
            const updated = { history: [], theme: 'white_pink', maxMemory: 100, ...existing, ...profile };
            if (scope.table === 'groups') {
                updated.me = { ...existing?.me, ...profile.me };
                const existingMembers = Array.isArray(existing?.members) ? existing.members : [];
                if (profile.members) {
                    const membersById = new Map(existingMembers.filter(Boolean).map(member => [member.id, member]));
                    updated.members = profile.members.map(member => ({ ...membersById.get(member.id), ...member }));
                } else {
                    updated.members = existingMembers;
                }
            }
            await target.put(updated);
        }
        page = await source.where('id').above(page.at(-1).id).limit(10).toArray();
    }
    return skipped;
}

async function commitImportStaging(isPartial, partialChatScopes = new Map(), selfHosted = false) {
    const coreTables = [
        dexieDB.characters,
        dexieDB.groups,
        dexieDB.worldBooks,
        dexieDB.myStickers,
        dexieDB.globalSettings,
        dexieDB.archives,
        dexieDB.naiVibeAssets,
        dexieDB.naiVibeEncodings,
        dexieDB.naiVibeGroups,
        dexieDB.musicAssets,
        dexieDB.chatFileAssets
    ].filter(Boolean);
    const additionalTables = selfHosted ? SELF_HOSTED_BACKUP_TABLES.map(table => dexieDB[table]) : [];
    const stagingTables = getImportStagingTables(selfHosted);
    const targets = selfHosted ? [...coreTables, ...additionalTables, dexieDB.selfHostedBackupState] : coreTables;
    return dexieDB.transaction('rw', [...targets, ...stagingTables], async () => {
        if (!isPartial) await Promise.all(coreTables.map(table => table.clear()));
        const skippedCharacters = await copyPartialChatRecords(dexieDB.importCharacters, dexieDB.characters, partialChatScopes.get('characters'));
        const skippedGroups = await copyPartialChatRecords(dexieDB.importGroups, dexieDB.groups, partialChatScopes.get('groups'));
        await copyDexieTableRecords(dexieDB.importWorldBooks, dexieDB.worldBooks);
        await copyDexieTableRecords(dexieDB.importMyStickers, dexieDB.myStickers);
        if (dexieDB.archives && dexieDB.importArchives) {
            await copyDexieTableRecords(dexieDB.importArchives, dexieDB.archives);
        }
        await copyDexieTableRecords(dexieDB.importNaiVibeAssets, dexieDB.naiVibeAssets);
        await copyDexieTableRecords(dexieDB.importNaiVibeEncodings, dexieDB.naiVibeEncodings);
        await copyDexieTableRecords(dexieDB.importNaiVibeGroups, dexieDB.naiVibeGroups);
        if (dexieDB.musicAssets && dexieDB.importMusicAssets) await copyDexieTableRecords(dexieDB.importMusicAssets, dexieDB.musicAssets);
        if (dexieDB.chatFileAssets && dexieDB.importChatFileAssets) await copyDexieTableRecords(dexieDB.importChatFileAssets, dexieDB.chatFileAssets);
        if (isPartial) {
            for (const key of WORLD_BOOK_BACKUP_METADATA_KEYS) {
                const incoming = await dexieDB.importGlobalSettings.get(key);
                if (!Array.isArray(incoming?.value)) continue;
                const existing = (await dexieDB.globalSettings.get(key))?.value;
                const merged = new Map((Array.isArray(existing) ? existing : [])
                    .filter(book => typeof book?.id === 'string').map(book => [book.id, book]));
                incoming.value.forEach(book => {
                    if (typeof book?.id === 'string') merged.set(book.id, book);
                });
                await dexieDB.importGlobalSettings.put({ key: incoming.key, value: [...merged.values()] });
            }
        }
        await copyDexieTableRecords(dexieDB.importGlobalSettings, dexieDB.globalSettings);
        if (selfHosted) {
            const supplement = dexieDB.importSelfHostedData;
            for (const table of additionalTables) {
                await table.clear();
                await supplement.where('table').equals(table.name).each(record => table.put(record.value));
            }
            const preferences = await supplement.where('table').equals('preferences').first();
            await dexieDB.selfHostedBackupState.put({ id: SELF_HOSTED_PREFERENCES_ID, value: preferences.value });
        }
        await Promise.all(stagingTables.map(table => table.clear()));
        return skippedCharacters + skippedGroups;
    });
}

let activeBackupImport = Promise.resolve();

function withBackupImportLock(action) {
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request('ovo-backup-import', action);
    }
    const next = activeBackupImport.then(action);
    activeBackupImport = next.catch(() => {});
    return next;
}

function importStreamBackupData(file, options = {}) {
    return withBackupImportLock(() => importStreamBackupDataLocked(file, options));
}

async function importStreamBackupDataLocked(file, options) {
    const startTime = Date.now();
    const validation = options.validated?.file === file ? options.validated : await validateStreamBackup(file, options.onProgress);
    const isPartial = !!validation.header.partial;
    const selfHosted = validation.header.selfHosted === true;
    if (options.requireSelfHosted && !selfHosted) throw new Error('备份缺少自建备份的完整数据标记');
    if (selfHosted && isPartial) throw new Error('自建备份必须是完整备份');
    if (options.requirePartial && !isPartial) {
        return { success: false, error: '请选择由「分类导出」生成的文件（.ee）' };
    }
    if (!options.requirePartial && isPartial) {
        return { success: false, error: '这是分类导出文件，请使用「分类导入」' };
    }
    const { dataKeys } = validation.header;
    const selfHostedKeys = selfHosted ? new Set(dataKeys) : null;
    const partialChatScopes = getPartialChatScopes(isPartial && Array.isArray(dataKeys) ? dataKeys : []);
    await ensureImportStorageCapacity(validation, isPartial);

    try {
        if (typeof options.onProgress === 'function') options.onProgress('正在准备安全写入...');
        await clearImportStaging(selfHosted);

        let currentChat = null;
        let currentChatKey = null;
        const pendingCollections = new Map();
        const tableBuffers = new Map();
        let importedRecords = 0;
        let hasPreferences = false;

        const saveSetting = async (key, value) => {
            await dexieDB.importGlobalSettings.put({ key, value });
        };

        const flushTableBuffer = async (key) => {
            const buffer = tableBuffers.get(key);
            if (!buffer || !buffer.length) return;
            const table = getDexieTableForBackupKey(key, true);
            if (!table) return;
            await table.bulkPut(buffer);
            buffer.length = 0;
        };

        for await (const line of readGzipBackupLines(file)) {
            const parsed = JSON.parse(line);
            const record = selfHosted ? OVOSelfBackupFormat.decodeRecord(parsed) : parsed;
            if (record.type === 'header' || record.type === 'footer') continue;
            if (record.type === 'self-hosted-extra') {
                if (!selfHosted) throw new Error('备份包含未声明的补充数据');
                if (record.table === 'preferences') {
                    const value = record.value;
                    if (hasPreferences || !value || Array.isArray(value) || typeof value !== 'object' ||
                        !Object.entries(value).every(([key, text]) => isSelfHostedPreference(key) && typeof text === 'string')) {
                        throw new Error('浏览器设置备份无效');
                    }
                    hasPreferences = true;
                } else if (!SELF_HOSTED_BACKUP_TABLES.includes(record.table) || typeof record.value?.id !== 'string') {
                    throw new Error('补充数据表备份无效');
                }
                await dexieDB.importSelfHostedData.add({ table: record.table, value: record.value });
                continue;
            }
            if (selfHosted && (!selfHostedKeys.has(record.key) || RESERVED_SELF_HOSTED_KEYS.has(record.key) ||
                !SELF_HOSTED_RECORD_TYPES.has(record.type))) throw new Error('备份包含无效的数据记录');
            const scope = PARTIAL_CHAT_BACKUP.get(record.key);
            if (scope) {
                if (partialChatScopes.get(scope.table)?.key !== record.key
                    || !['array-start', 'array-end', 'chat-start', 'chat-history', 'chat-end'].includes(record.type)) {
                    throw new Error('会话备份范围与实际记录不符');
                }
            } else if (partialChatScopes.has(record.key)) {
                throw new Error('备份中同时包含完整会话与部分会话');
            }

            if (record.type === 'chat-start') {
                currentChatKey = record.key;
                currentChat = record.value || {};
                currentChat.history = [];
            } else if (record.type === 'chat-history') {
                if (!currentChat || currentChatKey !== record.key) throw new Error('聊天记录分块顺序异常');
                currentChat.history.push(...(record.value || []));
            } else if (record.type === 'chat-end') {
                if (!currentChat || currentChatKey !== record.key) throw new Error('聊天记录结束标记异常');
                if (!scope && !currentChat.theme) currentChat.theme = 'white_pink';
                if (scope && (!currentChat.id || typeof currentChat.id !== 'string')) throw new Error('会话备份缺少有效 ID');
                const table = getDexieTableForBackupKey(scope?.table || currentChatKey, true);
                if (!table) throw new Error(`找不到数据表: ${currentChatKey}`);
                await table.put(currentChat);
                currentChat = null;
                currentChatKey = null;
            } else if (record.type === 'array-start') {
                if (!scope && !getDexieTableForBackupKey(record.key, true)) pendingCollections.set(record.key, []);
            } else if (record.type === 'array-item') {
                const table = getDexieTableForBackupKey(record.key, true);
                if (table) {
                    if (!tableBuffers.has(record.key)) tableBuffers.set(record.key, []);
                    const buffer = tableBuffers.get(record.key);
                    buffer.push(record.value);
                    if (buffer.length >= (record.key === 'chatFileAssets' ? 2 : 50)) await flushTableBuffer(record.key);
                } else {
                    if (!pendingCollections.has(record.key)) pendingCollections.set(record.key, []);
                    pendingCollections.get(record.key).push(record.value);
                }
            } else if (record.type === 'array-end') {
                await flushTableBuffer(record.key);
                if (pendingCollections.has(record.key)) {
                    await saveSetting(record.key, pendingCollections.get(record.key));
                    pendingCollections.delete(record.key);
                }
            } else if (record.type === 'object-start') {
                pendingCollections.set(record.key, {});
            } else if (record.type === 'object-entry') {
                if (!pendingCollections.has(record.key)) pendingCollections.set(record.key, {});
                Object.defineProperty(pendingCollections.get(record.key), record.property,
                    { value: record.value, enumerable: true, writable: true, configurable: true });
            } else if (record.type === 'object-end') {
                await saveSetting(record.key, pendingCollections.get(record.key) || {});
                pendingCollections.delete(record.key);
            } else if (record.type === 'value') {
                await saveSetting(record.key, record.value);
            }

            importedRecords++;
            if (importedRecords % 100 === 0) {
                if (typeof options.onProgress === 'function') options.onProgress(`正在写入... ${importedRecords} 条`);
                await yieldBackupTask();
            }
        }

        if (currentChat) throw new Error('聊天记录未完整写入');
        if (selfHosted && !hasPreferences) throw new Error('备份缺少浏览器设置记录');
        for (const key of tableBuffers.keys()) await flushTableBuffer(key);
        if (!isPartial) {
            // 正式提交前释放旧的大数组；事务失败时会从正式库重新加载。
            db.characters = [];
            db.groups = [];
            db.worldBooks = [];
            db.myStickers = [];
            db.archives = [];
        }
        if (typeof options.onProgress === 'function') options.onProgress('正在提交已校验的数据...');
        const skippedChats = await commitImportStaging(isPartial, partialChatScopes, selfHosted);
        const skippedMessage = skippedChats ? `。有 ${skippedChats} 个会话在本机找不到相同 ID，已跳过其消息` : '';
        return {
            success: true,
            message: `${isPartial ? '分类导入' : '导入'}完成 (耗时${Date.now() - startTime}ms)${skippedMessage}`,
            header: validation.header
        };
    } catch (error) {
        console.error('流式导入失败:', error);
        try {
            await clearImportStaging(selfHosted);
            if (!isPartial && typeof loadData === 'function') await loadData();
        } catch (restoreError) {
            console.error('恢复当前数据视图失败:', restoreError);
        }
        return { success: false, error: error.message, duration: Date.now() - startTime };
    }
}

window.createCompressedBackupBlob = createCompressedBackupBlob;
window.inspectBackupArchive = inspectBackupArchive;
window.importStreamBackupData = importStreamBackupData;

async function stageBackupObject(data, isPartial) {
    await clearImportStaging();
    const tableKeys = new Set(['characters', 'groups', 'worldBooks', 'myStickers', 'archives', 'naiVibeAssets', 'naiVibeEncodings', 'naiVibeGroups', 'musicAssets', 'chatFileAssets']);
    try {
        for (const [key, value] of Object.entries(data)) {
            if (key.startsWith('_export') || key === '__chunks__' || value === undefined) continue;
            if (tableKeys.has(key)) {
                if (!Array.isArray(value)) continue;
                const table = getDexieTableForBackupKey(key, true);
                if (!table) continue;
                for (let index = 0; index < value.length; index += 25) {
                    const batch = value.slice(index, index + 25);
                    if (key === 'characters' || key === 'groups') {
                        batch.forEach(chat => {
                            if (!chat.theme) chat.theme = 'white_pink';
                        });
                    }
                    await table.bulkPut(batch);
                    await yieldBackupTask();
                }
            } else {
                await dexieDB.importGlobalSettings.put({ key, value });
            }
        }
        if (!isPartial) {
            db.characters = [];
            db.groups = [];
            db.worldBooks = [];
            db.myStickers = [];
            db.archives = [];
        }
        await commitImportStaging(isPartial);
    } catch (error) {
        await clearImportStaging();
        if (!isPartial && typeof loadData === 'function') await loadData();
        throw error;
    }
}

// 分类导入：只合并文件里包含的表，不覆盖其他数据
async function importPartialBackupData(data) {
    const startTime = Date.now();
    const tables = data._exportTables || [];
    if (tables.length === 0) return { success: false, error: '文件中没有可导入的分类' };
    try {
        const partialData = {};
        for (const key of tables) {
            if (key === 'globalSettings' && data.globalSettings) {
                Object.assign(partialData, data.globalSettings);
            } else if (key === 'theaterData' && data.theaterData) {
                Object.assign(partialData, data.theaterData);
            } else if (data[key] !== undefined) {
                partialData[key] = data[key];
            }
        }
        if (tables.includes('worldBooks')) {
            for (const key of WORLD_BOOK_BACKUP_METADATA_KEYS) {
                if (Array.isArray(data[key])) partialData[key] = data[key];
            }
        }
        if (Array.isArray(data.chatFileAssets) && tables.some(key => ['characters', 'characterMessages', 'archives'].includes(key))) {
            partialData.chatFileAssets = data.chatFileAssets;
        }
        showToast('正在写入...');
        await withBackupImportLock(() => stageBackupObject(partialData, true));
        const duration = Date.now() - startTime;
        return { success: true, message: `分类导入完成 (耗时${duration}ms)` };
    } catch (error) {
        console.error('分类导入失败:', error);
        return { success: false, error: error.message };
    }
}

// 导入备份数据
async function importBackupData(data) {
    const startTime = Date.now();
    try {
        let convertedData = data;

        if (data._exportVersion !== '3.0') {
            showToast('检测到旧版备份文件，正在转换格式...');
            
            const reassembleHistory = (chat, backupData) => {
                if (!chat.history || !Array.isArray(chat.history) || chat.history.length === 0) {
                    return [];
                }
                if (typeof chat.history[0] === 'object' && chat.history[0] !== null) {
                    return chat.history;
                }
                if (backupData.__chunks__ && typeof chat.history[0] === 'string') {
                    let fullHistory = [];
                    chat.history.forEach(key => {
                        if (backupData.__chunks__[key]) {
                            try {
                                const chunk = JSON.parse(backupData.__chunks__[key]);
                                fullHistory = fullHistory.concat(chunk);
                            } catch (e) {
                                console.error(`Failed to parse history chunk ${key}`, e);
                            }
                        }
                    });
                    return fullHistory;
                }
                return []; 
            };

            const newData = { ...data };

            if (newData.characters) {
                newData.characters = newData.characters.map(char => ({
                    ...char,
                    history: reassembleHistory(char, data)
                }));
            }
            if (newData.groups) {
                newData.groups = newData.groups.map(group => ({
                    ...group,
                    history: reassembleHistory(group, data)
                }));
            }
            
            convertedData = newData;
        }

        // 从备份恢复所有键（不限于当前 db 的键），避免漏掉主题预设、屏幕预设等。
        // 使用独立对象补全缺省值，不在文件校验和暂存成功前覆盖当前内存数据。
        const metaKeys = ['_exportVersion', '_exportTimestamp', '_exportTables'];
        const restoredData = {};
        Object.keys(convertedData).forEach(key => {
            if (metaKeys.includes(key)) return;
            if (convertedData[key] !== undefined) {
                restoredData[key] = convertedData[key];
            }
        });

        // 补全角色/群聊缺失字段（如主题等），避免旧版备份或残缺数据导致预设丢失
        (restoredData.characters || []).forEach(c => {
            if (c.theme === undefined || c.theme === null || c.theme === '') c.theme = 'white_pink';
        });
        (restoredData.groups || []).forEach(g => {
            if (g.theme === undefined || g.theme === null || g.theme === '') g.theme = 'white_pink';
        });

        if (!Array.isArray(restoredData.pomodoroRecords)) restoredData.pomodoroRecords = [];
        if (!restoredData.pomodoroActiveSession) restoredData.pomodoroActiveSession = null;
        if (!restoredData.pomodoroTasks) restoredData.pomodoroTasks = [];
        if (!restoredData.pomodoroSettings) restoredData.pomodoroSettings = { boundCharId: null, userPersona: '', focusBackground: '', taskCardBackground: '', encouragementMinutes: 25, pokeLimit: 5, globalWorldBookIds: [] };
        if (!restoredData.insWidgetSettings) restoredData.insWidgetSettings = { ...DEFAULT_INS_WIDGET };
        if (!restoredData.homeWidgetSettings) restoredData.homeWidgetSettings = JSON.parse(JSON.stringify(defaultWidgetSettings));
        if (!Array.isArray(restoredData.themePresets)) restoredData.themePresets = [];
        if (!restoredData.themeSettings || typeof restoredData.themeSettings !== 'object') restoredData.themeSettings = { global: {}, wallpapers: {}, bottomNav: {}, chatScreen: {} };
        if (!Array.isArray(restoredData.iconPresets)) restoredData.iconPresets = [];
        if (!Array.isArray(restoredData.homeWidgetPresets)) restoredData.homeWidgetPresets = [];
        if (!Array.isArray(restoredData.widgetWallpaperPresets)) restoredData.widgetWallpaperPresets = [];

        showToast('正在写入新数据...');
        await withBackupImportLock(() => stageBackupObject(restoredData, false));

        const duration = Date.now() - startTime;
        const message = `导入完成 (耗时${duration}ms)`;
        
        return { success: true, message: message };

    } catch (error) {
        console.error('导入数据失败:', error);
        return {
            success: false,
            error: error.message,
            duration: Date.now() - startTime
        };
    }
}

// GitHub Manager
