// --- 表情包管理 (js/modules/sticker.js) ---

let currentLongPressCategory = null;
let categoryLongPressTimer = null;

window.RoleStickerCollection = (() => {
    const getCollection = chat => Array.isArray(chat.roleStickerCollection) ? chat.roleStickerCollection : [];
    const enabled = chat => chat.roleStickerCollectionEnabled === true;
    const isImage = data => typeof data === 'string' && /^(?:https?:\/\/|data:image\/)/i.test(data);

    function sentSticker(message) {
        if (message?.role !== 'user' || !message.id || message.isWithdrawn || message.isContextDisabled || message.excludeFromContext) return null;
        const name = /^\[[^\n]+?发送的表情包[：:]([\s\S]+)\]$/.exec(message.content)?.[1].trim();
        const part = message.parts?.find(item => item.type === 'sticker' && isImage(item.data));
        const data = part?.data || message.stickerData;
        return name && isImage(data) ? { id: message.id, name, data, description: part?.description || '' } : null;
    }

    function prepareRound(chat, history) {
        if (!enabled(chat)) return null;
        const nodeId = chat.activeNodeId || '';
        const node = chat.nodes?.find(item => item.id === nodeId);
        const mode = node?.customConfig?.baseMode ||
            (node?.type === 'offline' || (node?.type === 'spinoff' && node.spinoffMode === 'offline') ? 'offline' : 'online');
        if (mode === 'offline') return null;
        const latestIds = new Set(getLatestConversationTurnIds(history));
        const available = getCollection(chat);
        const candidates = history.filter(message => latestIds.has(message.id)).map(sentSticker)
            .filter(sticker => sticker && !available.some(saved => saved.data === sticker.data));
        return { nodeId, candidates, available };
    }

    function snapshotRound(round) {
        if (!round || (!round.candidates.length && !round.available.length)) return undefined;
        return {
            nodeId: round.nodeId,
            candidates: round.candidates.map(sticker => sticker.id),
            available: round.available.map(sticker => sticker.id)
        };
    }

    function restoreRound(chat, snapshot) {
        if (!snapshot || !enabled(chat) || (chat.activeNodeId || '') !== snapshot.nodeId) return null;
        const candidates = new Set(snapshot.candidates);
        const available = new Set(snapshot.available);
        return {
            nodeId: snapshot.nodeId,
            candidates: chat.history.filter(message => candidates.has(message.id)).map(sentSticker).filter(Boolean),
            available: getCollection(chat).filter(sticker => available.has(sticker.id))
        };
    }

    function rules(chat, round) {
        if (!round) return '';
        const describe = (sticker, includeDescription) => {
            const description = includeDescription && sticker.description ? `（画面：${sticker.description}）` : '';
            return `${sticker.id}「${sticker.name}」${description}`;
        };
        const lines = [];
        if (round.candidates.length) {
            lines.push('当本轮收到的表情包符合角色的喜好、觉得好玩或想以后使用时，可以自行挑选一张收藏。收藏指令单独输出，不显示为聊天消息。');
            lines.push(`本轮可收藏的表情包：${round.candidates.map(sticker => describe(sticker, true)).join('、')}。`);
        }
        if (round.available.length) {
            lines.push('合适时可以发送自己收藏过的表情包，按收藏编号选图。偶尔使用，避免连续重复。');
            lines.push(`已收藏的表情包：${round.available.map(sticker => describe(sticker, chat.stickerDescriptionEnabled)).join('、')}。`);
        }
        return lines.join('\n');
    }

    function formats(round) {
        const lines = [];
        if (round?.candidates.length) lines.push('- 收藏收到的表情包（可选，不显示）\n  [收藏表情：{本轮消息ID}]');
        if (round?.available.length) lines.push('- 发送已收藏的表情包（可选）\n  [发送收藏表情：{收藏编号}]');
        return lines.join('\n');
    }

    function readAction(text) {
        const match = /^\[(收藏表情|发送收藏表情)[：:]([^\[\]\r\n]*)\]$/.exec(text.trim());
        return match && { collect: match[1] === '收藏表情', id: match[2].trim() };
    }

    function stripActions(text) {
        return text.replace(/\[(?:收藏表情|发送收藏表情)[：:][^\[\]\r\n]*\]/g, '');
    }

    function active(chat, round) {
        return round && enabled(chat) && (chat.activeNodeId || '') === round.nodeId;
    }

    function canCollect(chat, round, id) {
        if (!active(chat, round)) return false;
        const candidate = round.candidates.find(sticker => sticker.id === id);
        const original = candidate && sentSticker(chat.history.find(message => message.id === id));
        return !!original && original.data === candidate.data
            && !getCollection(chat).some(sticker => sticker.id === id || sticker.data === original.data);
    }

    function collect(chat, round, id) {
        if (!canCollect(chat, round, id)) return null;
        const sticker = sentSticker(chat.history.find(message => message.id === id));
        chat.roleStickerCollection = [...getCollection(chat), sticker];
        return sticker;
    }

    function findForReply(chat, round, id) {
        if (!active(chat, round)) return null;
        const offered = round.available.find(sticker => sticker.id === id);
        return offered && getCollection(chat).includes(offered) && isImage(offered.data) ? offered : null;
    }

    function undoCollection(chat, sticker) {
        chat.roleStickerCollection = getCollection(chat).filter(item => item !== sticker);
    }

    function loadSettings(chat) {
        const checkbox = document.getElementById('setting-role-sticker-collection-enabled');
        const list = document.getElementById('setting-role-sticker-collection-list');
        if (!checkbox || !list) return;
        checkbox.checked = enabled(chat);
        list.replaceChildren();
        for (const sticker of getCollection(chat)) {
            const row = document.createElement('li');
            const image = document.createElement('img');
            image.alt = '';
            image.loading = 'lazy';
            if (isImage(sticker.data)) image.src = sticker.data;
            const name = document.createElement('span');
            name.textContent = sticker.name;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-neutral btn-small';
            const setRemoved = removed => {
                row.classList.toggle('is-removed', removed);
                row.dataset.removed = String(removed);
                button.textContent = removed ? '撤销' : '移除';
                button.setAttribute('aria-label', `${button.textContent}${sticker.name}`);
            };
            setRemoved(false);
            row.dataset.stickerId = sticker.id;
            button.addEventListener('click', () => setRemoved(row.dataset.removed !== 'true'));
            row.append(image, name, button);
            list.appendChild(row);
        }
        document.getElementById('setting-role-sticker-collection-empty').hidden = list.childElementCount > 0;
    }

    function saveSettings(chat) {
        const checkbox = document.getElementById('setting-role-sticker-collection-enabled');
        if (!checkbox) return () => {};
        const previousEnabled = chat.roleStickerCollectionEnabled;
        const previousCollection = chat.roleStickerCollection;
        const removedIds = new Set(Array.from(
            document.querySelectorAll('#setting-role-sticker-collection-list [data-removed="true"]'),
            row => row.dataset.stickerId
        ));
        chat.roleStickerCollectionEnabled = checkbox.checked;
        if (removedIds.size) chat.roleStickerCollection = getCollection(chat).filter(sticker => !removedIds.has(sticker.id));
        return () => {
            chat.roleStickerCollectionEnabled = previousEnabled;
            if (!removedIds.size) return;
            const restored = new Set(getCollection(chat));
            for (const sticker of previousCollection || []) {
                if (removedIds.has(sticker.id)) restored.add(sticker);
            }
            chat.roleStickerCollection = [...restored];
        };
    }

    return { prepareRound, snapshotRound, restoreRound, rules, formats, readAction, stripActions, canCollect, collect, findForReply, undoCollection, loadSettings, saveSettings };
})();

/**
 * 宽泛格式解析单行：支持 名称:URL、名称：URL、名称 URL、名称URL 等
 * 通过识别 http(s):// 提取 URL，其前为名称（自动去除末尾分隔符）
 */
function parseStickerLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return null;
    // 注释行
    if (/^\s*[#\/\/]/.test(trimmed)) return null;
    const urlMatch = trimmed.match(/(https?:\/\/[^\s]+)/);
    if (!urlMatch) return null;
    const url = urlMatch[0].replace(/[.,;:：，、]+$/, '').trim();
    if (!url.startsWith('http')) return null;
    const urlIndex = trimmed.indexOf(url);
    let name = trimmed.substring(0, urlIndex).trim();
    name = name.replace(/[:：\-|,，、\s]+$/, '').trim();
    if (!name) return null;
    return { name, url };
}

/**
 * 从整段文本解析出所有表情条（每行一条，宽泛格式）
 */
function parseStickerText(text) {
    if (!text || typeof text !== 'string') return [];
    const lines = text.split(/\r?\n/);
    const result = [];
    const seen = new Set();
    for (const line of lines) {
        const item = parseStickerLine(line);
        if (item && !seen.has(item.url)) {
            seen.add(item.url);
            result.push(item);
        }
    }
    return result;
}

async function setupStickerSystem() {
    const stickerMenuBtn = document.getElementById('sticker-menu-btn');
    const stickerMenuActionSheet = document.getElementById('sticker-menu-actionsheet');
    const stickerCategoryBar = document.getElementById('sticker-category-bar');
    
    const menuMultiSelectBtn = document.getElementById('menu-multi-select-btn');
    const menuBatchImportBtn = document.getElementById('menu-batch-import-btn');
    const menuAddNewBtn = document.getElementById('menu-add-new-btn');
    const menuCategoryManageBtn = document.getElementById('menu-category-manage-btn');
    const menuCancelBtn = document.getElementById('menu-cancel-btn');
    
    const batchRecognizeBtn = document.getElementById('batch-recognize-stickers-btn');
    const batchRecognizeModal = document.getElementById('batch-recognize-progress-modal');
    const batchRecognizeText = document.getElementById('batch-recognize-progress-text');
    const cancelBatchRecognizeBtn = document.getElementById('cancel-batch-recognize-btn');
    let isBatchRecognizing = false;
    let cancelBatchRecognizeFlag = false;

    const stickerCategoryManageModal = document.getElementById('sticker-category-manage-modal');
    const newStickerCategoryInput = document.getElementById('new-sticker-category-input');
    const addStickerCategoryBtn = document.getElementById('add-sticker-category-btn');
    const stickerCategoryManageList = document.getElementById('sticker-category-manage-list');
    const closeStickerCategoryManageBtn = document.getElementById('close-sticker-category-manage-btn');

    const stickerCategoryActionSheet = document.getElementById('sticker-category-actionsheet');
    const scRenameBtn = document.getElementById('sc-rename-btn');
    const scDissolveBtn = document.getElementById('sc-dissolve-btn');
    const scDeleteBtn = document.getElementById('sc-delete-btn');
    const scCancelBtn = document.getElementById('sc-cancel-btn');
    const stickerCategoryActionTitle = document.getElementById('sticker-category-action-title');

    const stickerCategoryRenameModal = document.getElementById('sticker-category-rename-modal');
    const scRenameOldName = document.getElementById('sc-rename-old-name');
    const scRenameNewName = document.getElementById('sc-rename-new-name');
    const scRenameConfirmBtn = document.getElementById('sc-rename-confirm-btn');
    const scRenameCancelBtn = document.getElementById('sc-rename-cancel-btn');

    const deleteSelectedStickersBtn = document.getElementById('delete-selected-stickers-btn');
    const moveStickerGroupBtn = document.getElementById('move-sticker-group-btn');
    const stickerManageBar = document.getElementById('sticker-manage-bar');
    const selectAllStickersBtn = document.getElementById('select-all-stickers-btn');

    const moveStickerModal = document.getElementById('move-sticker-modal');
    const moveTargetGroupInput = document.getElementById('move-target-group-input');
    const confirmMoveStickerBtn = document.getElementById('confirm-move-sticker-btn');
    const cancelMoveStickerBtn = document.getElementById('cancel-move-sticker-btn');
    const existingGroupsList = document.getElementById('existing-groups-list');

    const batchAddStickerModal = document.getElementById('batch-add-sticker-modal');
    const batchAddStickerForm = document.getElementById('batch-add-sticker-form');
    const stickerUrlsTextarea = document.getElementById('sticker-urls-textarea');
    const batchStickerGroupInput = document.getElementById('batch-sticker-group');
    const addStickerModal = document.getElementById('add-sticker-modal');
    const addStickerForm = document.getElementById('add-sticker-form');
    const stickerNameInput = document.getElementById('sticker-name');
    const stickerGroupInput = document.getElementById('sticker-group');
    const stickerDescInput = document.getElementById('sticker-description');
    const stickerEditIdInput = document.getElementById('sticker-edit-id');
    const stickerPreview = document.getElementById('sticker-preview');
    const stickerUrlInput = document.getElementById('sticker-url-input');
    const stickerFileUpload = document.getElementById('sticker-file-upload');
    const addStickerModalTitle = document.getElementById('add-sticker-modal-title');
    const stickerAiRecognizeBtn = document.getElementById('sticker-ai-recognize-btn');
    const cancelStickerEditBtn = document.getElementById('cancel-sticker-edit-btn');

    stickerMenuBtn.addEventListener('click', () => {
        if (isStickerManageMode) {
            exitStickerManageMode();
        } else {
            stickerMenuActionSheet.classList.add('visible');
        }
    });

    menuCancelBtn.addEventListener('click', () => stickerMenuActionSheet.classList.remove('visible'));

    menuMultiSelectBtn.addEventListener('click', () => {
        stickerMenuActionSheet.classList.remove('visible');
        enterStickerManageMode();
    });

    function enterStickerManageMode() {
        isStickerManageMode = true;
        stickerManageBar.style.display = 'block';
        
        stickerMenuBtn.innerHTML = '<span style="font-size:14px; font-weight:bold; color:var(--primary-color);">完成</span>';
        selectedStickerIds.clear();
        updateStickerSelectCount();
        renderStickerGrid(); 
    }

    function exitStickerManageMode() {
        isStickerManageMode = false;
        stickerManageBar.style.display = 'none';
        
        stickerMenuBtn.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3,6H21V8H3V6M3,11H21V13H3V11M3,16H21V18H3V16Z" /></svg>';
        selectedStickerIds.clear();
        renderStickerGrid();
    }

    function updateStickerSelectCount() {
        const count = selectedStickerIds.size;
        document.getElementById('sticker-select-count').textContent = `已选 ${count} 项`;
        deleteSelectedStickersBtn.disabled = count === 0;
        moveStickerGroupBtn.disabled = count === 0;
    }

    menuBatchImportBtn.addEventListener('click', () => {
        stickerMenuActionSheet.classList.remove('visible');
        batchAddStickerModal.classList.add('visible');
        stickerUrlsTextarea.value = '';
        batchStickerGroupInput.value = '';
    });

    setupStickerDocImportModal(batchAddStickerModal, stickerMenuBtn);
    setupStickerCheck(stickerMenuActionSheet, stickerMenuBtn);

    menuAddNewBtn.addEventListener('click', () => {
        stickerMenuActionSheet.classList.remove('visible');
        addStickerModalTitle.textContent = '添加新表情';
        addStickerForm.reset();
        stickerEditIdInput.value = '';
        stickerDescInput.value = '';
        stickerPreview.innerHTML = '<span>预览</span>';
        stickerUrlInput.disabled = false;
        addStickerModal.classList.add('visible');
    });

    cancelStickerEditBtn.addEventListener('click', () => {
        addStickerModal.classList.remove('visible');
    });

    // 单张智能识别
    stickerAiRecognizeBtn.addEventListener('click', async () => {
        const previewImg = stickerPreview.querySelector('img');
        if (!previewImg || !previewImg.src) {
            showToast('请先输入图片 URL 或上传图片');
            return;
        }
        
        // 优先使用表情包识图 API，如果没有配置，退回使用主 API
        let apiConfig = (db.stickerRecognitionApiSettings && db.stickerRecognitionApiSettings.url && db.stickerRecognitionApiSettings.key && db.stickerRecognitionApiSettings.model) ? db.stickerRecognitionApiSettings : db.apiSettings;
        apiConfig = typeof getApiConfigForFeature === 'function' ? getApiConfigForFeature('stickerVision', apiConfig) : apiConfig;
        
        const {url, key, model, provider} = apiConfig;
        if (typeof isApiConfigReady === 'function' ? !isApiConfigReady(apiConfig) : (!url || !key || !model)) {
            showToast('请先配置 API');
            return;
        }
        
        stickerAiRecognizeBtn.disabled = true;
        stickerAiRecognizeBtn.textContent = '识别中...';
        
        try {
            const description = await recognizeImageContent(previewImg.src, apiConfig);
            if (description) {
                stickerDescInput.value = description;
                showToast('识别成功');
            } else {
                showToast('未能生成有效描述');
            }
        } catch (error) {
            console.error('识别失败:', error);
            showToast('识别失败，请检查控制台或 API 设置');
        } finally {
            stickerAiRecognizeBtn.disabled = false;
            stickerAiRecognizeBtn.textContent = '识别画面描述';
        }
    });

    // 批量智能识别
    batchRecognizeBtn.addEventListener('click', async () => {
        if (selectedStickerIds.size === 0) return;
        
        // 优先使用表情包识图 API，如果没有配置，退回使用主 API
        let apiConfig = (db.stickerRecognitionApiSettings && db.stickerRecognitionApiSettings.url && db.stickerRecognitionApiSettings.key && db.stickerRecognitionApiSettings.model) ? db.stickerRecognitionApiSettings : db.apiSettings;
        apiConfig = typeof getApiConfigForFeature === 'function' ? getApiConfigForFeature('stickerVision', apiConfig) : apiConfig;
        
        const {url, key, model, provider} = apiConfig;
        if (typeof isApiConfigReady === 'function' ? !isApiConfigReady(apiConfig) : (!url || !key || !model)) {
            showToast('请先配置 API');
            return;
        }

        const idsArray = Array.from(selectedStickerIds);
        
        if (!confirm(`准备对选中的 ${idsArray.length} 个表情包进行画面识别。\n这会调用视觉大模型并消耗 Token。\n识别过程中请勿刷新页面，确定要继续吗？`)) {
            return;
        }

        isBatchRecognizing = true;
        cancelBatchRecognizeFlag = false;
        batchRecognizeModal.classList.add('visible');
        batchRecognizeText.textContent = `准备开始 (0/${idsArray.length})`;
        
        let successCount = 0;
        let failCount = 0;

        for (let i = 0; i < idsArray.length; i++) {
            if (cancelBatchRecognizeFlag) {
                break;
            }
            
            batchRecognizeText.textContent = `处理中: 第 ${i+1} 个 / 共 ${idsArray.length} 个`;
            
            const stickerId = idsArray[i];
            const sticker = db.myStickers.find(s => s.id === stickerId);
            
            if (!sticker || !sticker.data) {
                failCount++;
                continue;
            }

            // 如果已经有描述且不是空，则跳过（防止误覆盖用户自己写的）
            if (sticker.description && sticker.description.trim() !== '') {
                // 如果想要强制覆盖，可以在这里修改逻辑，但稳妥起见，有内容就不覆盖
                successCount++; // 算作成功，因为已经有描述了
                continue;
            }

            try {
                const description = await recognizeImageContent(sticker.data, apiConfig);
                if (description) {
                    sticker.description = description;
                    successCount++;
                } else {
                    failCount++;
                }
                
                // 每处理一个就保存一次，防止刷新丢失进度
                await saveData(); 
            } catch (error) {
                console.error(`表情 ${sticker.name} 识别失败:`, error);
                failCount++;
            }
            
            // 稍微停顿一下，防止并发太高被 API 限制
            if (i < idsArray.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 800));
            }
        }
        
        isBatchRecognizing = false;
        batchRecognizeModal.classList.remove('visible');
        
        if (cancelBatchRecognizeFlag) {
            showToast(`已中止。成功: ${successCount}, 失败或跳过: ${failCount}`);
        } else {
            showToast(`批量识别完成。成功: ${successCount}, 失败或跳过: ${failCount}`);
            // 退出管理模式
            exitStickerManageMode();
        }
    });

    cancelBatchRecognizeBtn.addEventListener('click', () => {
        if (isBatchRecognizing) {
            cancelBatchRecognizeFlag = true;
            cancelBatchRecognizeBtn.textContent = '正在中止...';
            cancelBatchRecognizeBtn.disabled = true;
        }
    });

    // 通用的调用 API 识别图片的函数
    async function recognizeImageContent(imageData, apiConfig) {
        let {url, key, model, provider} = apiConfig;
        if (url.endsWith('/')) url = url.slice(0, -1);

        // 如果是 HTTP 链接，为了兼容更多 API，尝试将其转换为 base64（对齐聊天里发图的效果）
        let processedImageData = imageData;
        if (imageData.startsWith('http')) {
            try {
                const img = new Image();
                img.crossOrigin = 'Anonymous';
                processedImageData = await new Promise((resolve, reject) => {
                    img.onload = () => {
                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        // 控制分辨率，防止 base64 过长导致请求体积过大
                        let w = img.naturalWidth;
                        let h = img.naturalHeight;
                        const max_size = 512;
                        if (w > max_size || h > max_size) {
                            const ratio = Math.min(max_size / w, max_size / h);
                            w = Math.floor(w * ratio);
                            h = Math.floor(h * ratio);
                        }
                        canvas.width = w;
                        canvas.height = h;
                        ctx.drawImage(img, 0, 0, w, h);
                        resolve(canvas.toDataURL('image/jpeg', 0.8));
                    };
                    img.onerror = () => reject(new Error('跨域或加载失败'));
                    img.src = imageData;
                });
            } catch (e) {
                console.warn('[sticker recognize] 图片转base64失败，将退回使用原始URL:', e);
            }
        }

        const prompt = "请用一句话简短地描述这张表情包图片的画面内容，包括人物动作、表情和任何带有的文字。请将描述内容包裹在 <image_description> 和 </image_description> 标签内，不要输出其他废话。";
        
        let requestBody;
        if (provider === 'gemini') {
            const parts = [{text: prompt}];
            const match = processedImageData.match(/^data:(image\/(.+));base64,(.*)$/);
            if (match) {
                if (match[1] === 'image/gif') {
                    // Gemini 暂时不支持 image/gif，此时放弃识图，退回返回空
                    return null;
                }
                parts.push({inline_data: {mime_type: match[1], data: match[3]}});
            } else if (processedImageData.startsWith('http')) {
                // 如果转 base64 失败，依然是 http 链接，由于 Gemini 可能不认 URL 参数，只能拼入文本
                parts.push({text: `图片地址: ${processedImageData}`});
            }
            requestBody = {
                contents: [{role: 'user', parts: parts}],
                generationConfig: { temperature: 0.2 }
            };
        } else {
            const content = [{type: 'text', text: prompt}];
            content.push({type: 'image_url', image_url: {url: processedImageData}});
            requestBody = {
                model: model,
                messages: [{role: 'user', content: content}],
                temperature: 0.2
            };
        }

        const endpoint = (provider === 'gemini') ? `${url}/v1beta/models/${model}:generateContent?key=${getRandomValue(key)}` : `${url}/v1/chat/completions`;
        const headers = (provider === 'gemini') ? {'Content-Type': 'application/json'} : {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`
        };

        let description = await fetchAiResponse(apiConfig, requestBody, headers, endpoint, false, null, { path: '表情包 › 识别图片含义' });

        if (description) {
            const match = description.match(/<image_description>([\s\S]*?)<\/image_description>/);
            if (match) {
                return match[1].trim();
            } else {
                return description.trim();
            }
        }
        return null;
    }

    // 分类管理功能
    menuCategoryManageBtn.addEventListener('click', () => {
        stickerMenuActionSheet.classList.remove('visible');
        renderStickerCategoryManageList();
        stickerCategoryManageModal.classList.add('visible');
    });

    closeStickerCategoryManageBtn.addEventListener('click', () => {
        stickerCategoryManageModal.classList.remove('visible');
        renderStickerCategories();
    });

    addStickerCategoryBtn.addEventListener('click', async () => {
        const catName = newStickerCategoryInput.value.trim();
        if (!catName) {
            showToast('请输入分类名称');
            return;
        }
        if (catName === 'recent' || catName === 'all' || catName === 'ungrouped' || catName === '最近使用' || catName === '全部' || catName === '未分类') {
            showToast('该名称为系统保留字，请换一个');
            return;
        }
        
        if (!db.stickerCategories) db.stickerCategories = [];
        
        if (db.stickerCategories.includes(catName)) {
            showToast('该分类已存在');
            return;
        }
        
        db.stickerCategories.push(catName);
        await saveData();
        newStickerCategoryInput.value = '';
        showToast('分类创建成功');
        renderStickerCategoryManageList();
        renderStickerCategories();
    });

    function renderStickerCategoryManageList() {
        stickerCategoryManageList.innerHTML = '';
        
        // 收集所有分类：保存的空分类 + 已有表情的分组
        let allCategories = new Set(db.stickerCategories || []);
        db.myStickers.forEach(s => {
            if (s.group) allCategories.add(s.group);
        });

        // 同步更新保存的列表
        db.stickerCategories = Array.from(allCategories);
        saveData(); // 静默保存一下同步状态

        if (allCategories.size === 0) {
            stickerCategoryManageList.innerHTML = '<div style="padding:15px; text-align:center; color:var(--ovo-night-muted, #999); font-size:13px;">暂无自定义分类</div>';
            return;
        }

        Array.from(allCategories).forEach(cat => {
            const item = document.createElement('div');
            item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #f0f0f0;';
            
            const nameSpan = document.createElement('span');
            nameSpan.textContent = cat;
            nameSpan.style.fontSize = '14px';
            
            const actionsDiv = document.createElement('div');
            actionsDiv.style.cssText = 'display:flex; gap:8px;';
            
            const renameBtn = document.createElement('button');
            renameBtn.textContent = '重命名';
            renameBtn.className = 'btn btn-small btn-neutral';
            renameBtn.style.padding = '4px 8px';
            renameBtn.onclick = () => openRenameCategoryModal(cat);
            
            const deleteBtn = document.createElement('button');
            deleteBtn.textContent = '删除';
            deleteBtn.className = 'btn btn-small btn-danger';
            deleteBtn.style.padding = '4px 8px';
            deleteBtn.onclick = () => deleteCategory(cat);
            
            actionsDiv.appendChild(renameBtn);
            actionsDiv.appendChild(deleteBtn);
            
            item.appendChild(nameSpan);
            item.appendChild(actionsDiv);
            
            stickerCategoryManageList.appendChild(item);
        });
    }

    // 长按分类操作
    scCancelBtn.addEventListener('click', () => {
        stickerCategoryActionSheet.classList.remove('visible');
    });

    scRenameBtn.addEventListener('click', () => {
        stickerCategoryActionSheet.classList.remove('visible');
        if (currentLongPressCategory) {
            openRenameCategoryModal(currentLongPressCategory);
        }
    });

    scDissolveBtn.addEventListener('click', async () => {
        stickerCategoryActionSheet.classList.remove('visible');
        if (!currentLongPressCategory) return;
        
        if (confirm(`确定要解散分类【${currentLongPressCategory === 'ungrouped' ? '未分类' : currentLongPressCategory}】吗？\n解散后，该分类下的表情将变为"未分类"状态。`)) {
            let count = 0;
            if (currentLongPressCategory === 'ungrouped') {
                showToast('未分类无法被解散，只能重命名或删除');
                return;
            } else {
                db.myStickers.forEach(s => {
                    if (s.group === currentLongPressCategory) {
                        s.group = '';
                        count++;
                    }
                });
                if (db.stickerCategories) {
                    db.stickerCategories = db.stickerCategories.filter(c => c !== currentLongPressCategory);
                }
            }
            
            await saveData();
            showToast(`已解散分类，${count}个表情移至未分类`);
            if (currentStickerCategory === currentLongPressCategory) {
                currentStickerCategory = 'all';
            }
            renderStickerCategories();
            renderStickerGrid();
            if (stickerCategoryManageModal.classList.contains('visible')) {
                renderStickerCategoryManageList();
            }
        }
    });

    scDeleteBtn.addEventListener('click', async () => {
        stickerCategoryActionSheet.classList.remove('visible');
        if (!currentLongPressCategory) return;
        
        const catNameDisplay = currentLongPressCategory === 'ungrouped' ? '未分类' : currentLongPressCategory;
        
        if (confirm(`🚨 警告：确定彻底删除分类【${catNameDisplay}】吗？\n这将同时删除该分类下的【所有表情包】，此操作不可恢复！`)) {
            let idsToDelete = [];
            
            if (currentLongPressCategory === 'ungrouped') {
                idsToDelete = db.myStickers.filter(s => !s.group).map(s => s.id);
            } else {
                idsToDelete = db.myStickers.filter(s => s.group === currentLongPressCategory).map(s => s.id);
                if (db.stickerCategories) {
                    db.stickerCategories = db.stickerCategories.filter(c => c !== currentLongPressCategory);
                }
            }
            
            if (idsToDelete.length > 0) {
                await dexieDB.myStickers.bulkDelete(idsToDelete);
                db.myStickers = db.myStickers.filter(s => !idsToDelete.includes(s.id));
            }
            
            await saveData();
            showToast(`已彻底删除分类及包含的 ${idsToDelete.length} 个表情`);
            if (currentStickerCategory === currentLongPressCategory) {
                currentStickerCategory = 'all';
            }
            renderStickerCategories();
            renderStickerGrid();
            if (stickerCategoryManageModal.classList.contains('visible')) {
                renderStickerCategoryManageList();
            }
        }
    });

    function openRenameCategoryModal(oldName) {
        scRenameOldName.value = oldName;
        scRenameNewName.value = oldName === 'ungrouped' ? '' : oldName;
        scRenameNewName.placeholder = oldName === 'ungrouped' ? '为所有未分类表情设置新分组名' : '新分类名称';
        stickerCategoryRenameModal.classList.add('visible');
        setTimeout(() => scRenameNewName.focus(), 50);
    }

    scRenameCancelBtn.addEventListener('click', () => {
        stickerCategoryRenameModal.classList.remove('visible');
    });

    scRenameConfirmBtn.addEventListener('click', async () => {
        const oldName = scRenameOldName.value;
        const newName = scRenameNewName.value.trim();
        
        if (!newName) {
            showToast('名称不能为空');
            return;
        }
        
        if (newName === oldName || newName === 'recent' || newName === 'all' || newName === 'ungrouped') {
            stickerCategoryRenameModal.classList.remove('visible');
            return;
        }
        
        let count = 0;
        if (oldName === 'ungrouped') {
            db.myStickers.forEach(s => {
                if (!s.group) {
                    s.group = newName;
                    count++;
                }
            });
        } else {
            db.myStickers.forEach(s => {
                if (s.group === oldName) {
                    s.group = newName;
                    count++;
                }
            });
            
            // 更新分类列表
            if (db.stickerCategories) {
                const idx = db.stickerCategories.indexOf(oldName);
                if (idx !== -1) {
                    db.stickerCategories[idx] = newName;
                } else if (!db.stickerCategories.includes(newName)) {
                    db.stickerCategories.push(newName);
                }
            }
        }
        
        // 如果新名字不在分类列表中，添加进去
        if (!db.stickerCategories) db.stickerCategories = [];
        if (!db.stickerCategories.includes(newName)) {
            db.stickerCategories.push(newName);
        }
        
        await saveData();
        showToast(`成功将 ${count} 个表情移至新分类`);
        
        if (currentStickerCategory === oldName) {
            currentStickerCategory = newName;
        }
        
        stickerCategoryRenameModal.classList.remove('visible');
        renderStickerCategories();
        renderStickerGrid();
        if (stickerCategoryManageModal.classList.contains('visible')) {
            renderStickerCategoryManageList();
        }
    });

    async function deleteCategory(cat) {
        if (confirm(`确定要彻底删除分类【${cat}】吗？\n如果你只想删除分类名称而保留表情，请选择取消，然后长按分类使用"解散"功能。`)) {
            const idsToDelete = db.myStickers.filter(s => s.group === cat).map(s => s.id);
            
            if (idsToDelete.length > 0) {
                await dexieDB.myStickers.bulkDelete(idsToDelete);
                db.myStickers = db.myStickers.filter(s => !idsToDelete.includes(s.id));
            }
            
            if (db.stickerCategories) {
                db.stickerCategories = db.stickerCategories.filter(c => c !== cat);
            }
            
            await saveData();
            showToast(`已删除分类及 ${idsToDelete.length} 个表情`);
            
            if (currentStickerCategory === cat) {
                currentStickerCategory = 'all';
            }
            
            renderStickerCategoryManageList();
            renderStickerCategories();
            renderStickerGrid();
        }
    }


    selectAllStickersBtn.addEventListener('click', () => {
        let stickersToSelect = [];
        
        if (currentStickerCategory === 'recent') {
            stickersToSelect = [...db.myStickers]
                .sort((a, b) => (b.lastUsedTime || 0) - (a.lastUsedTime || 0))
                .slice(0, 20);
        } else if (currentStickerCategory === 'all') {
            stickersToSelect = [...db.myStickers];
        } else if (currentStickerCategory === 'ungrouped') {
            stickersToSelect = db.myStickers.filter(s => !s.group);
        } else {
            stickersToSelect = db.myStickers.filter(s => s.group === currentStickerCategory);
        }

        stickersToSelect.forEach(s => selectedStickerIds.add(s.id));
        
        updateStickerSelectCount();
        renderStickerGrid();
        showToast(`已全选当前分组 ${stickersToSelect.length} 个表情`);
    });

    deleteSelectedStickersBtn.addEventListener('click', async () => {
        if (selectedStickerIds.size === 0) return;
        if (confirm(`确定要删除这 ${selectedStickerIds.size} 个表情吗？`)) {
            const idsToDelete = Array.from(selectedStickerIds);

            await dexieDB.myStickers.bulkDelete(idsToDelete);

            db.myStickers = db.myStickers.filter(s => !selectedStickerIds.has(s.id));
            
            await saveData();
            
            showToast('表情已彻底删除');
            exitStickerManageMode();
        }
    });

    moveStickerGroupBtn.addEventListener('click', () => {
        existingGroupsList.innerHTML = '';
        const groups = [...new Set(db.myStickers.map(s => s.group).filter(g => g))];
        groups.forEach(g => {
            const option = document.createElement('option');
            option.value = g;
            existingGroupsList.appendChild(option);
        });
        
        moveTargetGroupInput.value = '';
        moveStickerModal.classList.add('visible');
    });

    cancelMoveStickerBtn.addEventListener('click', () => moveStickerModal.classList.remove('visible'));

    confirmMoveStickerBtn.addEventListener('click', async () => {
        const newGroup = moveTargetGroupInput.value.trim();
        
        db.myStickers.forEach(s => {
            if (selectedStickerIds.has(s.id)) {
                s.group = newGroup;
            }
        });
        
        await saveData();
        showToast('分组已更新');
        moveStickerModal.classList.remove('visible');
        exitStickerManageMode();
        renderStickerCategories(); 
        renderStickerGrid();
    });

    stickerCategoryBar.addEventListener('click', (e) => {
        const item = e.target.closest('.sticker-category-item');
        if (item) {
            currentStickerCategory = item.dataset.category;
            renderStickerCategories(); 
            renderStickerGrid(); 
        }
    });

    batchAddStickerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const textInput = stickerUrlsTextarea.value.trim();
        const groupName = batchStickerGroupInput.value.trim();
        if (!textInput) return showToast('请输入数据');
        const parsed = parseStickerText(textInput);
        if (parsed.length === 0) return showToast('未解析到有效表情（需包含名称+http链接）');
        const newStickers = parsed.map(({ name, url }) => ({
            id: `sticker_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            name,
            data: url,
            group: groupName,
            lastUsedTime: Date.now()
        }));
        db.myStickers.push(...newStickers);
        await saveData();
        batchAddStickerModal.classList.remove('visible');
        showToast(`导入 ${newStickers.length} 个表情`);
        renderStickerCategories();
        renderStickerGrid();
    });

    addStickerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = stickerNameInput.value.trim();
        const group = stickerGroupInput.value.trim();
        const description = stickerDescInput.value.trim();
        const id = stickerEditIdInput.value;
        const previewImg = stickerPreview.querySelector('img');
        const data = previewImg ? previewImg.src : null;
        if (!name || !data) return showToast('请填写完整');
        
        const stickerData = { name, data, group, description, lastUsedTime: Date.now() };
        
        if (id) {
            const index = db.myStickers.findIndex(s => s.id === id);
            if (index > -1) db.myStickers[index] = { ...db.myStickers[index], ...stickerData };
        } else {
            stickerData.id = `sticker_${Date.now()}`;
            db.myStickers.push(stickerData);
        }
        await saveData();
        addStickerModal.classList.remove('visible');
        showToast('保存成功');
        renderStickerCategories();
        renderStickerGrid();
    });
    
    stickerUrlInput.addEventListener('input', (e) => {
        stickerPreview.innerHTML = `<img src="${e.target.value}" alt="预览">`;
        stickerFileUpload.value = '';
    });
    stickerFileUpload.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (file) {
            try {
                const compressedUrl = await compressImage(file, {quality: 0.8, maxWidth: 200, maxHeight: 200});
                stickerPreview.innerHTML = `<img src="${compressedUrl}" alt="预览">`;
                stickerUrlInput.value = '';
                stickerUrlInput.disabled = true;
            } catch (error) {
                showToast('压缩失败');
            }
        }
    });

    const stickerToggleBtn = document.getElementById('sticker-toggle-btn');
    stickerToggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const msgInput = document.getElementById('message-input');
        const isKeyboardOpen = (document.activeElement === msgInput);
        
        if (msgInput) msgInput.blur(); // 强制收起键盘

        if (isKeyboardOpen) {
             // 键盘 -> 面板：无动画
             showPanel('sticker', true);
        } else {
            if (chatExpansionPanel.classList.contains('visible') && panelStickerArea.style.display !== 'none') {
                showPanel('none'); // 面板 -> 关闭：默认有动画
            } else {
                // 关闭 -> 面板 或 面板(功能) -> 面板(表情)：默认有动画
                showPanel('sticker');
            }
        }
    });

    // 表情包智能匹配：输入框打字时在输入框上方显示匹配的表情，点击即发送
    const msgInput = document.getElementById('message-input');
    const smartMatchBar = document.getElementById('sticker-smart-match-bar');
    const smartMatchList = document.getElementById('sticker-smart-match-list');
    const SMART_MATCH_LIMIT = 12;
    let smartMatchDebounceTimer = null;

    function updateStickerSmartMatchBar() {
        if (!smartMatchBar || !smartMatchList || !msgInput) return;
        const text = (msgInput.value || '').trim().toLowerCase();
        const isPrivate = (typeof currentChatType !== 'undefined' && currentChatType === 'private');
        const character = isPrivate && typeof currentChatId !== 'undefined' && db.characters ? db.characters.find(c => c.id === currentChatId) : null;
        const enabled = character && (character.stickerSmartMatchEnabled === true);

        if (!enabled || !text) {
            smartMatchBar.style.display = 'none';
            smartMatchList.innerHTML = '';
            return;
        }

        const matched = (db.myStickers || []).filter(s => (s.name || '').toLowerCase().includes(text)).slice(0, SMART_MATCH_LIMIT);
        if (matched.length === 0) {
            smartMatchBar.style.display = 'none';
            smartMatchList.innerHTML = '';
            return;
        }

        smartMatchList.innerHTML = '';
        matched.forEach(sticker => {
            const item = document.createElement('div');
            item.className = 'sticker-smart-match-item';
            item.title = sticker.name;
            item.innerHTML = `<img><span class="sticker-smart-match-name"></span>`;
            setStickerThumbnail(item, sticker);
            item.addEventListener('click', () => {
                sendSticker(sticker);
                smartMatchBar.style.display = 'none';
                smartMatchList.innerHTML = '';
                msgInput.value = '';
            });
            smartMatchList.appendChild(item);
        });
        smartMatchBar.style.display = 'block';
    }

    if (msgInput) {
        msgInput.addEventListener('input', () => {
            clearTimeout(smartMatchDebounceTimer);
            smartMatchDebounceTimer = setTimeout(updateStickerSmartMatchBar, 200);
        });
        msgInput.addEventListener('blur', () => {
            clearTimeout(smartMatchDebounceTimer);
            setTimeout(() => {
                if (smartMatchBar && document.activeElement !== msgInput) {
                    smartMatchBar.style.display = 'none';
                }
            }, 150);
        });
        msgInput.addEventListener('focus', () => {
            updateStickerSmartMatchBar();
        });
    }
}

function renderStickerCategories() {
    const bar = document.getElementById('sticker-category-bar');
    
    // 保存搜索状态
    const existingSearchInput = document.getElementById('sticker-search-input');
    const searchValue = existingSearchInput ? existingSearchInput.value : '';
    const isSearchExpanded = existingSearchInput && (existingSearchInput.value || document.activeElement === existingSearchInput || existingSearchInput.closest('.sticker-search-tag.expanded'));

    bar.innerHTML = '';

    // 合并已有表情的 group 和 db.stickerCategories 中保存的空分类
    const activeGroups = new Set(db.myStickers.map(s => s.group).filter(g => g));
    if (db.stickerCategories) {
        db.stickerCategories.forEach(g => activeGroups.add(g));
    }
    const groups = [...activeGroups];
    
    // 1. 最近使用
    createCategoryItem(bar, { id: 'recent', name: '最近使用' });

    // 2. 搜索 Tag (插入在中间)
    const searchTag = document.createElement('div');
    searchTag.className = `sticker-category-item sticker-search-tag ${isSearchExpanded ? 'expanded' : ''}`;
    searchTag.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="search-icon"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" id="sticker-search-input" class="sticker-search-input" placeholder="搜索..." value="${searchValue}" autocomplete="off">
    `;
    
    const input = searchTag.querySelector('input');
    
    // 阻止 input 上的事件冒泡，防止被外层容器拦截（解决无法输入问题）
    ['mousedown', 'click', 'touchstart'].forEach(eventType => {
        input.addEventListener(eventType, (e) => {
            e.stopPropagation();
        });
    });

    // 点击 Tag 展开/收起
    searchTag.addEventListener('click', (e) => {
        // 如果点击的是 input，不要触发收起逻辑，保持聚焦
        if (e.target === input) {
            return;
        }
        
        if (searchTag.classList.contains('expanded')) {
            // 已展开 -> 收起
            searchTag.classList.remove('expanded');
            input.value = ''; // 清空内容
            input.blur(); // 移除焦点
            renderStickerGrid(); // 恢复显示所有表情
        } else {
            // 未展开 -> 展开
            searchTag.classList.add('expanded');
            // 稍微延迟聚焦，确保 CSS 动画开始，解决部分设备无法输入的问题
            setTimeout(() => input.focus(), 50);
        }
    });

    // 输入事件
    input.addEventListener('input', (e) => {
        renderStickerGrid(e.target.value); 
    });

    // 失去焦点且为空时收起
    input.addEventListener('blur', (e) => {
        if (!e.target.value) {
            searchTag.classList.remove('expanded');
            // 恢复当前分类显示
            renderStickerGrid();
        }
    });
    
    bar.appendChild(searchTag);

    // 3. 全部
    createCategoryItem(bar, { id: 'all', name: '全部' });

    // 4. 其他分组
    groups.forEach(g => createCategoryItem(bar, { id: g, name: g }));
    createCategoryItem(bar, { id: 'ungrouped', name: '未分类' });
}

function createCategoryItem(container, cat) {
    const item = document.createElement('div');
    item.className = `sticker-category-item ${currentStickerCategory === cat.id ? 'active' : ''}`;
    item.textContent = cat.name;
    item.dataset.category = cat.id;
    
    // 绑定长按事件 (仅对非固定分类和未分类生效)
    if (cat.id !== 'recent' && cat.id !== 'all') {
        item.addEventListener('touchstart', (e) => {
            currentLongPressCategory = cat.id;
            categoryLongPressTimer = setTimeout(() => {
                document.getElementById('sticker-category-action-title').textContent = `操作分类：${cat.name}`;
                
                // 根据分类类型调整菜单选项
                const scDissolveBtn = document.getElementById('sc-dissolve-btn');
                if (cat.id === 'ungrouped') {
                    scDissolveBtn.style.display = 'none'; // 未分类无法解散
                } else {
                    scDissolveBtn.style.display = 'block';
                }
                
                document.getElementById('sticker-category-actionsheet').classList.add('visible');
            }, 600); // 600ms 长按
        }, {passive: true});

        item.addEventListener('touchend', () => {
            clearTimeout(categoryLongPressTimer);
        });
        item.addEventListener('touchmove', () => {
            clearTimeout(categoryLongPressTimer);
        });

        // 兼容鼠标长按
        item.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return; // 仅左键
            currentLongPressCategory = cat.id;
            categoryLongPressTimer = setTimeout(() => {
                document.getElementById('sticker-category-action-title').textContent = `操作分类：${cat.name}`;
                
                const scDissolveBtn = document.getElementById('sc-dissolve-btn');
                if (cat.id === 'ungrouped') {
                    scDissolveBtn.style.display = 'none';
                } else {
                    scDissolveBtn.style.display = 'block';
                }
                
                document.getElementById('sticker-category-actionsheet').classList.add('visible');
            }, 600);
        });

        item.addEventListener('mouseup', () => {
            clearTimeout(categoryLongPressTimer);
        });
        item.addEventListener('mouseleave', () => {
            clearTimeout(categoryLongPressTimer);
        });
    }
    
    container.appendChild(item);
}

function setStickerThumbnail(item, sticker) {
    const [image, label] = item.children;
    image.src = sticker.data;
    image.alt = sticker.name;
    label.textContent = sticker.name;
}

function renderStickerGrid(searchQuery = '') {
    const container = document.getElementById('sticker-grid-container');
    container.innerHTML = '';

    let stickersToShow = [];

    if (searchQuery) {
        // 搜索模式：全局搜索
        const lowerQuery = searchQuery.toLowerCase();
        stickersToShow = db.myStickers.filter(s => s.name.toLowerCase().includes(lowerQuery));
        
        if (stickersToShow.length === 0) {
            container.innerHTML = '<p style="color:var(--ovo-night-muted, #aaa); text-align:center; grid-column:1/-1; padding:20px;">未找到匹配的表情</p>';
            return;
        }
    } else {
        // 正常分类模式
        if (currentStickerCategory === 'recent') {
            stickersToShow = [...db.myStickers]
                .sort((a, b) => (b.lastUsedTime || 0) - (a.lastUsedTime || 0))
                .slice(0, 20);
            if (stickersToShow.length === 0) {
                container.innerHTML = '<p style="color:var(--ovo-night-muted, #aaa); text-align:center; grid-column:1/-1; padding:20px;">还没有使用过表情包哦</p>';
                return;
            }
        } else if (currentStickerCategory === 'all') {
            stickersToShow = [...db.myStickers];
        } else if (currentStickerCategory === 'ungrouped') {
            stickersToShow = db.myStickers.filter(s => !s.group);
        } else {
            stickersToShow = db.myStickers.filter(s => s.group === currentStickerCategory);
        }

        if (stickersToShow.length === 0) {
            container.innerHTML = '<p style="color:var(--ovo-night-muted, #aaa); text-align:center; grid-column:1/-1; padding:20px;">该分组下没有表情</p>';
            return;
        }
    }

    stickersToShow.forEach(sticker => {
        const item = document.createElement('div');
        item.className = 'sticker-item';
        
        if (isStickerManageMode) {
            item.classList.add('is-managing');
            if (selectedStickerIds.has(sticker.id)) {
                item.classList.add('is-selected');
            }
        }
        
        item.innerHTML = `<img><span style="font-size:10px; margin-top:4px; color:var(--ovo-night-muted, #888); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; width:100%; text-align:center;"></span>`;
        setStickerThumbnail(item, sticker);

        // 长按触发编辑
        let touchTimer = null;
        const startPress = () => {
            if (isStickerManageMode) return;
            touchTimer = setTimeout(() => {
                openEditStickerModal(sticker);
            }, 500); // 500ms 长按
        };
        const cancelPress = () => {
            if (touchTimer) clearTimeout(touchTimer);
        };
        
        item.addEventListener('touchstart', startPress, {passive: true});
        item.addEventListener('touchend', cancelPress);
        item.addEventListener('touchmove', cancelPress);
        
        item.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return; // 仅响应左键
            startPress();
        });
        item.addEventListener('mouseup', cancelPress);
        item.addEventListener('mouseleave', cancelPress);

        item.addEventListener('click', () => {
            if (isStickerManageMode) {
                if (selectedStickerIds.has(sticker.id)) {
                    selectedStickerIds.delete(sticker.id);
                    item.classList.remove('is-selected');
                } else {
                    selectedStickerIds.add(sticker.id);
                    item.classList.add('is-selected');
                }
                const count = selectedStickerIds.size;
                document.getElementById('sticker-select-count').textContent = `已选 ${count} 项`;
                document.getElementById('delete-selected-stickers-btn').disabled = count === 0;
                document.getElementById('move-sticker-group-btn').disabled = count === 0;
            } else {
                sendSticker(sticker);
            }
        });

        container.appendChild(item);
    });
}

// 供内部调用打开编辑弹窗
function openEditStickerModal(sticker) {
    const addStickerModal = document.getElementById('add-sticker-modal');
    const addStickerModalTitle = document.getElementById('add-sticker-modal-title');
    const stickerNameInput = document.getElementById('sticker-name');
    const stickerGroupInput = document.getElementById('sticker-group');
    const stickerDescInput = document.getElementById('sticker-description');
    const stickerEditIdInput = document.getElementById('sticker-edit-id');
    const stickerPreview = document.getElementById('sticker-preview');
    const stickerUrlInput = document.getElementById('sticker-url-input');

    addStickerModalTitle.textContent = '编辑表情包';
    stickerEditIdInput.value = sticker.id;
    stickerNameInput.value = sticker.name;
    stickerGroupInput.value = sticker.group || '';
    stickerDescInput.value = sticker.description || '';
    stickerPreview.innerHTML = '<img alt="预览">';
    stickerPreview.firstElementChild.src = sticker.data;
    stickerUrlInput.value = '';
    stickerUrlInput.disabled = true; // 编辑时通常不改 URL
    
    // 如果在面板里点击，就收起面板
    const stickerMenuActionSheet = document.getElementById('sticker-menu-actionsheet');
    if(stickerMenuActionSheet) stickerMenuActionSheet.classList.remove('visible');
    
    addStickerModal.classList.add('visible');
}

function handleStickerLongPress(stickerId) {
    if (isStickerManageMode) return;
    clearTimeout(longPressTimer);
    currentStickerActionTarget = stickerId;
    document.getElementById('sticker-actionsheet').classList.add('visible');
}

// （废弃）原长按菜单里的编辑按钮监听器，保留以防有别的地方调用
const editStickerBtn = document.getElementById('edit-sticker-btn');
if (editStickerBtn) {
    editStickerBtn.addEventListener('click', () => {
        document.getElementById('sticker-actionsheet').classList.remove('visible');
        if (!currentStickerActionTarget) return;
        const sticker = db.myStickers.find(s => s.id === currentStickerActionTarget);
        if (sticker) {
            openEditStickerModal(sticker);
        }
    });
}

// （废弃）原长按菜单里的删除按钮监听器
const deleteStickerBtn = document.getElementById('delete-sticker-btn');
if (deleteStickerBtn) {
    deleteStickerBtn.addEventListener('click', async () => {
        document.getElementById('sticker-actionsheet').classList.remove('visible');
        if (!currentStickerActionTarget) return;
        if (confirm('确定要彻底删除该表情吗？')) {
            await dexieDB.myStickers.delete(currentStickerActionTarget);
            db.myStickers = db.myStickers.filter(s => s.id !== currentStickerActionTarget);
            await saveData();
            renderStickerCategories();
            renderStickerGrid();
            showToast('表情已删除');
        }
    });
}

async function sendSticker(sticker) {
    const dbSticker = db.myStickers.find(s => s.id === sticker.id);
    if (dbSticker) {
        dbSticker.lastUsedTime = Date.now();
    }

    const chat = (currentChatType === 'private') ? db.characters.find(c => c.id === currentChatId) : db.groups.find(g => g.id === currentChatId);
    if (!chat.history) chat.history = [];

    // --- 添加时间感知逻辑 ---
    if (db.apiSettings?.timePerceptionEnabled && window.OvoChatTime.enabled(chat)) {
        const now = new Date();
        const lastMessageTime = chat.lastUserMessageTimestamp;
        if (lastMessageTime) {
            const timeGap = now.getTime() - lastMessageTime;
            const thirtyMinutes = 30 * 60 * 1000;

            if (timeGap > thirtyMinutes) {
                const displayContent = `[system-display:距离上次聊天已经过去 ${formatTimeGap(timeGap)}]`;
                const visualMessage = {
                    id: `msg_visual_timesense_${Date.now()}`,
                    role: 'system',
                    content: displayContent,
                    parts: [],
                    timestamp: now.getTime() - 2
                };

                if (currentChatType === 'group') {
                    visualMessage.senderId = 'user_me';
                }

                chat.history.push(visualMessage);
                addMessageBubble(visualMessage, currentChatId, currentChatType);
            }
        }
        chat.lastUserMessageTimestamp = now.getTime();
    }
    // ----------------------

    const myName = (currentChatType === 'private') ? chat.myName : chat.me.nickname;
    
    const messageContentForAI = `[${myName}发送的表情包：${sticker.name}]`;
    const parts = [{type: 'text', text: messageContentForAI}];
    
    if (sticker.data) {
        parts.push({type: 'sticker', data: sticker.data, stickerId: sticker.id});
        if (dbSticker && dbSticker.description) {
             parts[1].description = dbSticker.description;
        }
    }

    const message = {
        id: `msg_${Date.now()}`,
        role: 'user',
        content: messageContentForAI,
        parts: parts,
        timestamp: Date.now(),
        stickerData: sticker.data 
    };
    if (currentChatType === 'group') {
        message.senderId = 'user_me';
    }
    chat.history.push(message);
    addMessageBubble(message, currentChatId, currentChatType);
    
    await saveData(); 
    renderChatList();
    
    showPanel('none');
}

// --- 文档导入表情包 ---
function parseStickerJson(text) {
    let payload;
    try {
        payload = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
        throw new Error('JSON 格式无效');
    }

    const entries = Array.isArray(payload) ? payload : payload?.stickers ?? payload?.myStickers;
    if (!Array.isArray(entries)) throw new Error('JSON 需要包含表情列表');

    const items = [];
    for (const entry of entries) {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        const image = entry?.url ?? entry?.data;
        const url = typeof image === 'string' ? image.trim() : '';
        if (!name || !url) continue;
        if (/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(url)) {
            items.push({ name, url });
        } else if (/^https?:\/\//i.test(url)) {
            try {
                items.push({ name, url: new URL(url).href });
            } catch {
                // 跳过无效的图片地址。
            }
        }
    }
    if (!items.length) throw new Error('JSON 中没有同时包含名称和有效图片地址的表情');
    return items;
}

async function readStickerImportFile(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === 'json') return parseStickerJson(await file.text());
    if (extension === 'zip') {
        const documents = await parseZipFile(file);
        return documents.flatMap(({ content }) => parseStickerText(content));
    }
    const content = extension === 'docx' ? await parseDocxFile(file) : await readFileAsText(file);
    return parseStickerText(content);
}

function setupStickerDocImportModal(batchModal, menuButton) {
    const get = id => document.getElementById('sticker-doc-' + id);
    const modal = get('import-modal');
    const preview = get('preview-modal');
    const openBtn = get('import-open-btn');
    const fileInput = get('import-file-input');
    const dropZone = get('import-drop-zone');
    const fileList = get('import-file-list');
    const startBtn = get('import-start-btn');
    const confirmBtn = get('preview-confirm-btn');
    const previewCancelBtn = get('preview-cancel-btn');
    const groupInput = get('preview-group');
    let selectedFiles = [];
    let parsedStickers = [];
    let saving = false;
    let returningThroughHistory = false;
    let fileListScrollTop = 0;

    function showDialog(current, next, focusTarget) {
        current.classList.remove('visible');
        next.classList.add('visible');
        focusTarget.focus({ preventScroll: true });
    }

    function renderFileList() {
        fileList.replaceChildren();
        startBtn.disabled = selectedFiles.length === 0;
        for (const file of selectedFiles) {
            const ext = file.name.split('.').pop().toLowerCase();
            const item = document.createElement('div');
            item.style.cssText = 'display:flex; align-items:center; gap:8px; padding:8px 10px; border-radius:8px; background:var(--ovo-night-surface, #f8f8f8); margin-bottom:6px;';
            item.innerHTML = [
                '<span style="font-size:18px;"></span>',
                '<span style="flex:1; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></span>',
                '<button type="button" style="background:none; border:none; color:var(--ovo-night-danger, #ff4d4f); cursor:pointer; font-size:16px; padding:2px 6px;">×</button>'
            ].join('');
            const [icon, filename, remove] = item.children;
            icon.textContent = ext === 'zip' ? '🗜️' : ext === 'docx' ? '📝' : '📄';
            filename.textContent = file.name;
            remove.setAttribute('aria-label', '移除 ' + file.name);
            remove.addEventListener('click', () => {
                selectedFiles = selectedFiles.filter(selected => selected !== file);
                renderFileList();
                dropZone.focus({ preventScroll: true });
            });
            fileList.appendChild(item);
        }
    }

    function handleFiles(files) {
        const incoming = Array.from(files);
        const allowed = incoming.filter(file => /\.(txt|docx|zip|json)$/i.test(file.name));
        if (allowed.length < incoming.length) showToast('请选择 TXT、DOCX、ZIP 或 JSON 文件');
        if (allowed.length === 0) return;
        const names = new Set(selectedFiles.map(file => file.name));
        const additions = allowed.filter(file => {
            if (names.has(file.name)) return false;
            names.add(file.name);
            return true;
        });
        if (additions.length === 0) return;
        selectedFiles = selectedFiles.concat(additions);
        renderFileList();
    }

    function markImportInHistory() {
        if (history.state?.ovoStickerDocImport) return;
        try {
            history.pushState({ ...history.state, ovoStickerDocImport: true }, '');
        } catch (error) {
            if (error.name !== 'SecurityError') throw error;
        }
    }

    function leaveImportHistory() {
        if (!history.state?.ovoStickerDocImport) return;
        returningThroughHistory = true;
        history.back();
    }

    function closePicker() {
        selectedFiles = [];
        parsedStickers = [];
        get('preview-list').replaceChildren();
        showDialog(modal, batchModal, openBtn);
        leaveImportHistory();
    }

    function closePreview() {
        if (saving) return;
        showDialog(preview, modal, startBtn);
        fileList.scrollTop = fileListScrollTop;
    }

    function bindDismiss(dialog, close) {
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            event.stopPropagation();
            close();
        });
        dialog.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            } else if (event.key === 'Tab') {
                const controls = dialog.querySelectorAll('button:not(:disabled), input:not([type="file"]):not(:disabled), [tabindex="0"]');
                const edge = event.shiftKey ? controls[0] : controls[controls.length - 1];
                if (event.target !== edge) return;
                event.preventDefault();
                (event.shiftKey ? controls[controls.length - 1] : controls[0]).focus();
            }
        });
    }

    window.addEventListener('popstate', event => {
        returningThroughHistory = false;
        if (event.state?.ovoStickerDocImport) return;
        if (preview.classList.contains('visible')) {
            closePreview();
            markImportInHistory();
        } else if (modal.classList.contains('visible')) {
            closePicker();
        }
    });

    openBtn.addEventListener('click', () => {
        if (returningThroughHistory) return;
        selectedFiles = [];
        parsedStickers = [];
        groupInput.value = '';
        fileInput.value = '';
        renderFileList();
        showDialog(batchModal, modal, dropZone);
        markImportInHistory();
    });
    async function chooseDocuments() {
        if (typeof window.showOpenFilePicker !== 'function') {
            fileInput.click();
            return;
        }

        const selection = selectedFiles;
        let handles;
        try {
            handles = await window.showOpenFilePicker({
                startIn: 'documents',
                multiple: true,
                excludeAcceptAllOption: true,
                types: [{
                    description: '表情包文档',
                    accept: {
                        'text/plain': ['.txt'],
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
                        'application/zip': ['.zip'],
                        'application/json': ['.json']
                    }
                }]
            });
        } catch (error) {
            // 取消时不再弹出第二个选择框。浏览器限制此功能时用普通文档输入框。
            if (error.name !== 'AbortError' && selectedFiles === selection) fileInput.click();
            return;
        }

        try {
            const files = await Promise.all(handles.map(handle => handle.getFile()));
            if (selectedFiles === selection) handleFiles(files);
        } catch {
            if (selectedFiles === selection) showToast('无法读取所选文档，请重新选择');
        }
    }

    dropZone.addEventListener('click', chooseDocuments);
    dropZone.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) chooseDocuments();
    });
    fileInput.addEventListener('change', () => {
        handleFiles(fileInput.files);
        fileInput.value = '';
    });
    dropZone.addEventListener('dragover', event => {
        event.preventDefault();
        dropZone.style.borderColor = 'var(--ovo-night-line, #4a90e2)';
    });
    dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = '';
    });
    dropZone.addEventListener('drop', event => {
        event.preventDefault();
        dropZone.style.borderColor = '';
        handleFiles(event.dataTransfer.files);
    });

    get('import-cancel-btn').addEventListener('click', closePicker);
    get('import-close-btn').addEventListener('click', closePicker);
    previewCancelBtn.addEventListener('click', closePreview);
    bindDismiss(modal, closePicker);
    bindDismiss(preview, closePreview);

    startBtn.addEventListener('click', async () => {
        const files = selectedFiles;
        if (!files.length) return;
        startBtn.disabled = true;
        dropZone.focus({ preventScroll: true });
        const itemsByUrl = new Map();
        for (const file of files) {
            try {
                const items = await readStickerImportFile(file);
                if (selectedFiles !== files) return;
                for (const item of items) {
                    if (!itemsByUrl.has(item.url)) itemsByUrl.set(item.url, item);
                }
            } catch (error) {
                if (selectedFiles !== files) return;
                startBtn.disabled = false;
                startBtn.focus({ preventScroll: true });
                showToast(file.name + '：' + error.message);
                return;
            }
        }
        startBtn.disabled = false;
        if (!itemsByUrl.size) {
            startBtn.focus({ preventScroll: true });
            showToast('未解析到有效表情，请检查名称和图片链接');
            return;
        }
        parsedStickers = [...itemsByUrl.values()];
        get('preview-count').textContent = parsedStickers.length;
        renderStickerImportPreview(get('preview-list'), parsedStickers);
        fileListScrollTop = fileList.scrollTop;
        showDialog(modal, preview, previewCancelBtn);
    });

    confirmBtn.addEventListener('click', async () => {
        if (saving || !parsedStickers.length) return;
        saving = true;
        preview.querySelector('[role="dialog"]').focus({ preventScroll: true });
        groupInput.readOnly = true;
        confirmBtn.disabled = true;
        previewCancelBtn.disabled = true;
        const group = groupInput.value.trim();
        const now = Date.now();
        const newStickers = parsedStickers.map(({ name, url }) => ({
            id: 'sticker_' + now + '_' + Math.random().toString(36).slice(2, 11),
            name,
            data: url,
            group,
            lastUsedTime: now
        }));
        try {
            await dexieDB.transaction('rw', dexieDB.myStickers, () => dexieDB.myStickers.bulkAdd(newStickers));
            db.myStickers = db.myStickers.concat(newStickers);
        } catch (error) {
            console.error('表情包导入保存失败', error);
            showToast('表情包保存失败，可重新确认导入');
            return;
        } finally {
            saving = false;
            groupInput.readOnly = false;
            confirmBtn.disabled = false;
            previewCancelBtn.disabled = false;
        }

        preview.classList.remove('visible');
        leaveImportHistory();
        menuButton.focus({ preventScroll: true });
        selectedFiles = [];
        parsedStickers = [];
        get('preview-list').replaceChildren();
        showToast('已导入 ' + newStickers.length + ' 个表情');
        renderStickerCategories();
        renderStickerGrid();
    });
}

// 与聊天面板一样直接加载图片，避免把不允许跨站读取内容的正常图片判为失效。
function loadStickerForCheck(source, signal) {
    return new Promise(resolve => {
        const image = new Image();
        const finish = result => {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            image.onload = image.onerror = null;
            image.removeAttribute('src');
            resolve(result);
        };
        const abort = () => finish('stopped');
        const timer = setTimeout(() => finish('timeout'), 12000);
        signal.addEventListener('abort', abort, { once: true });
        image.onload = () => finish('ok');
        image.onerror = () => finish('failed');
        image.src = source;
    });
}

async function checkStickerImages(items, signal, progress, network) {
    const jobs = new Map();
    for (const item of items) {
        if (!jobs.has(item.source)) jobs.set(item.source, []);
        jobs.get(item.source).push(item);
    }
    const queue = jobs.entries();
    let done = 0;
    let active = new AbortController();
    const interrupt = () => active.abort();
    const pause = () => {
        interrupt();
        network(true);
    };
    const resume = () => {
        active = new AbortController();
        network(false);
    };
    window.addEventListener('offline', pause, { signal });
    window.addEventListener('online', resume, { signal });
    signal.addEventListener('abort', interrupt);
    // 离线时不消耗重试次数。停止检测也会唤醒等待联网的任务。
    function waitForNetworkOrRetry(delay) {
        return new Promise(resolve => {
            let timer;
            const wake = () => {
                clearTimeout(timer);
                window.removeEventListener('online', wake);
                signal.removeEventListener('abort', wake);
                resolve();
            };
            if (delay) timer = setTimeout(wake, delay);
            else window.addEventListener('online', wake);
            signal.addEventListener('abort', wake);
        });
    }

    async function check(source) {
        if (!source) return 'broken';
        const local = /^data:image\//i.test(source);
        if (!local && !/^(https?:\/\/|blob:)/i.test(source)) return 'unknown';
        let timeout = false;
        for (let attempt = 0; attempt < 3;) {
            if (signal.aborted) return;
            if (!navigator.onLine || active.signal.aborted) {
                network(true);
                await waitForNetworkOrRetry();
                continue;
            }
            const result = await loadStickerForCheck(source, active.signal);
            if (result === 'stopped') continue;
            if (result === 'ok') return result;
            if (local && result === 'failed') return 'broken';
            timeout ||= result === 'timeout';
            if (++attempt < 3) await waitForNetworkOrRetry(600 * attempt);
        }
        return timeout ? 'timeout' : 'failed';
    }

    async function worker() {
        for (const [source, entries] of queue) {
            if (signal.aborted) return;
            const result = await check(source);
            if (signal.aborted) return;
            for (const item of entries) item.state = result;
            done += entries.length;
            progress(done);
        }
    }
    try {
        await Promise.all(Array.from({ length: 4 }, worker));
    } finally {
        window.removeEventListener('offline', pause);
        window.removeEventListener('online', resume);
        signal.removeEventListener('abort', interrupt);
    }
}

function setupStickerCheck(menu, trigger) {
    const dialog = document.getElementById('sticker-check');
    const get = key => document.getElementById('sticker-check-' + key);
    const confirmDialog = get('confirm');
    const scope = get('scope');
    const filter = get('filter');
    const list = get('list');
    const all = get('all');
    const remove = get('delete');
    const states = {
        broken: '数据缺失或损坏', failed: '多次加载失败', timeout: '加载超时',
        unknown: '无法识别的地址', pending: '未检测', ok: '正常加载'
    };
    const selected = new Set();
    let items = [];
    let filtered = [];
    let scan;
    let saving = false;

    function show(view) {
        for (const name of ['setup', 'running', 'results']) get(name).hidden = name !== view;
        dialog.scrollTop = 0;
    }

    function markHistory() {
        try {
            history.pushState({ ...history.state, ovoStickerCheck: true }, '');
        } catch (error) {
            if (error.name !== 'SecurityError') throw error;
        }
    }

    function closeTop() {
        if (saving) return;
        if (confirmDialog.open) {
            confirmDialog.close();
            remove.focus({ preventScroll: true });
            return;
        }
        scan?.abort();
        scan = null;
        dialog.close();
        items = filtered = [];
        selected.clear();
        list.replaceChildren();
        trigger.focus({ preventScroll: true });
        if (history.state?.ovoStickerCheck) history.back();
    }

    window.addEventListener('popstate', () => {
        if (!dialog.open || history.state?.ovoStickerCheck) return;
        if (confirmDialog.open) markHistory();
        closeTop();
    });
    for (const layer of [dialog, confirmDialog]) {
        layer.addEventListener('cancel', event => {
            event.preventDefault();
            closeTop();
        });
        layer.addEventListener('click', event => {
            if (event.target !== layer) return;
            const rect = layer.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) closeTop();
        });
    }
    get('close').onclick = get('cancel').onclick = closeTop;

    function setup() {
        const counts = new Map();
        for (const sticker of db.myStickers) {
            const group = sticker.group || '';
            counts.set(group, (counts.get(group) || 0) + 1);
        }
        const previous = scope.selectedIndex > 0 ? scope.value : null;
        scope.replaceChildren(new Option('全部表情包 · ' + db.myStickers.length + ' 张', ''));
        for (const [group, count] of counts) {
            scope.add(new Option((group || '未分类') + ' · ' + count + ' 张', group, false, group === previous));
        }
        get('start').disabled = !db.myStickers.length;
        show('setup');
        scope.focus();
    }

    document.getElementById('menu-check-stickers-btn').onclick = () => {
        menu.classList.remove('visible');
        scope.replaceChildren();
        setup();
        dialog.showModal();
        scope.focus();
        markHistory();
    };
    get('again').onclick = setup;

    function syncSelection() {
        all.disabled = !filtered.length || ['ok', 'pending'].includes(filter.value);
        all.checked = !!selected.size && selected.size === filtered.length;
        all.indeterminate = !!selected.size && !all.checked;
        remove.disabled = !selected.size;
        remove.textContent = selected.size ? '删除所选 (' + selected.size + ')' : '删除所选';
    }

    function appendRows(offset = 0) {
        const fragment = document.createDocumentFragment();
        const end = Math.min(offset + 40, filtered.length);
        for (const item of filtered.slice(offset, end)) {
            const row = document.createElement('label');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.disabled = all.disabled;
            box.checked = selected.has(item);
            box.onchange = () => {
                if (box.checked) selected.add(item);
                else selected.delete(item);
                syncSelection();
            };
            const text = document.createElement('span');
            const address = document.createElement('small');
            address.textContent = /^data:/i.test(item.source) ? '本地图片' : item.source || '没有图片地址';
            text.append((item.name || '未命名表情') + ' · ' + (item.group || '未分类'), address);
            row.append(box, text);
            fragment.append(row);
        }
        if (end < filtered.length) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'btn btn-neutral';
            more.textContent = '加载更多（剩余 ' + (filtered.length - end) + ' 张）';
            more.onclick = () => {
                more.remove();
                appendRows(end);
                list.focus({ preventScroll: true });
            };
            fragment.append(more);
        }
        list.append(fragment);
    }

    function renderList() {
        selected.clear();
        filtered = items.filter(item => item.state === filter.value);
        syncSelection();
        list.replaceChildren();
        list.scrollTop = 0;
        appendRows();
    }
    filter.onchange = renderList;
    all.onchange = () => {
        selected.clear();
        if (all.checked) filtered.forEach(item => selected.add(item));
        list.querySelectorAll('input').forEach(box => { box.checked = all.checked; });
        syncSelection();
    };

    function showResults(message) {
        const counts = {};
        for (const item of items) counts[item.state] = (counts[item.state] || 0) + 1;
        const checked = items.length - (counts.pending || 0);
        get('summary').textContent = message + ' · 正常 ' + (counts.ok || 0) + ' 张，待核对 ' + (checked - (counts.ok || 0)) + ' 张';
        get('note').textContent = counts.pending ? '还有 ' + counts.pending + ' 张未检测。可重新检测。'
            : checked > (counts.ok || 0) ? '加载失败不代表永久失效。切换类别会清空勾选。' : '未发现需要清理的表情包。';
        filter.replaceChildren();
        for (const [state, title] of Object.entries(states)) {
            if (counts[state]) filter.add(new Option(title + ' · ' + counts[state] + ' 张', state));
        }
        filter.parentElement.hidden = list.hidden = !items.length;
        show('results');
        renderList();
        (items.length ? filter : get('again')).focus({ preventScroll: true });
    }

    get('start').onclick = async () => {
        const controller = new AbortController();
        scan = controller;
        items = db.myStickers.filter(item => !scope.selectedIndex || (item.group || '') === scope.value)
            .map(({ id, name, group, data, url }) => ({
                id, name, group, data, url, source: String(data || '').trim() || String(url || '').trim(), state: 'pending'
            }));
        const progress = done => {
            get('count').textContent = '已检测 ' + done + ' / ' + items.length + ' 张';
            get('progress').value = done;
        };
        const network = offline => {
            get('network').textContent = offline ? '网络已断开，恢复后自动继续。' : '正在分批加载图片，失败时会自动重试。';
        };
        get('progress').max = items.length || 1;
        progress(0);
        network(!navigator.onLine);
        show('running');
        get('stop').focus();
        await checkStickerImages(items, controller.signal, progress, network);
        if (scan !== controller) return;
        scan = null;
        showResults('检测完成');
    };
    get('stop').onclick = () => {
        scan.abort();
        scan = null;
        showResults('已停止');
    };

    remove.onclick = () => {
        get('question').textContent = '删除 ' + selected.size + ' 张“' + states[filter.value] + '”表情包？';
        get('error').textContent = '';
        confirmDialog.showModal();
    };
    get('accept').onclick = async () => {
        if (saving || !selected.size) return;
        saving = true;
        get('cancel').disabled = get('accept').disabled = true;
        get('accept').textContent = '正在删除…';
        let deleted;
        try {
            deleted = await clearCheckedStickers([...selected]);
        } catch (error) {
            console.error('清理表情包失败', error);
            get('error').textContent = '保存失败，请返回检查或重试。';
            return;
        } finally {
            saving = false;
            get('cancel').disabled = get('accept').disabled = false;
            get('accept').textContent = '确认删除';
        }
        if (!deleted) {
            get('error').textContent = '表情包已变化，本次没有删除。请刷新页面后重新检测。';
            return;
        }
        confirmDialog.close();
        const count = selected.size;
        items = items.filter(item => !selected.has(item));
        showResults('已删除 ' + count + ' 张');
        if (!['recent', 'all', 'ungrouped'].includes(currentStickerCategory) &&
            !db.myStickers.some(item => item.group === currentStickerCategory) &&
            !db.stickerCategories?.includes(currentStickerCategory)) currentStickerCategory = 'recent';
        renderStickerCategories();
        renderStickerGrid(document.getElementById('sticker-search-input')?.value);
    };
}

function renderStickerImportPreview(list, items) {
    list.replaceChildren();
    for (const { name, url } of items) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; align-items:center; gap:10px; padding:6px 8px; border-radius:6px; background:var(--ovo-night-overlay, #fff); margin-bottom:4px; border:1px solid var(--ovo-night-line, #eee);';
        row.innerHTML = [
            '<img alt="" style="width:40px; height:40px; object-fit:contain; border-radius:4px; flex-shrink:0;">',
            '<div style="flex:1; min-width:0;">',
            '<div style="font-size:13px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></div>',
            '<div style="font-size:11px; color:var(--ovo-night-muted, #888); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></div>',
            '</div>'
        ].join('');
        const [image, details] = row.children;
        image.addEventListener('error', () => {
            image.style.background = 'var(--ovo-night-surface, #f0f0f0)';
            image.removeAttribute('src');
        }, { once: true });
        image.src = url;
        details.firstElementChild.textContent = name;
        details.lastElementChild.textContent = /^data:/i.test(url) ? '内嵌图片' : url;
        list.appendChild(row);
    }
}
