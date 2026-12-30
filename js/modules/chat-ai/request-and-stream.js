// Repeat the original request only before any usable response is received.
async function sendManualReplyWithRetry(send, config, signal, notify) {
    const max = config?.enabled === true ? Math.min(5, Math.max(1, Math.floor(+config.count || 2))) : 0;
    for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted();
        let response;
        try {
            response = await send(attempt ? '失败自动重回 ' + attempt + '/' + max : '');
        } catch (error) {
            if (attempt >= max || signal?.aborted || !['TypeError','NetworkError','TimeoutError'].includes(error.name)) throw error;
        }
        if (response) {
            if (attempt >= max || ![408,425,429,500,502,503,504,520,521,522,523,524].includes(response.status)) return response;
            let detail;
            try { detail = await response.clone().text(); } catch { return response; }
            if (/quota|insufficient|billing|credit|balance|unauth|invalid.?key|余额|额度不足|欠费|密钥|鉴权|无权限|["'](?:choices|candidates|output_text)["']/i.test(detail)) return response;
        }
        const retryAfter = response?.headers?.get('Retry-After');
        const delay = Math.max(Math.min(120,Math.max(1,+config.delay || 5)), Number(retryAfter) || (Date.parse(retryAfter)-Date.now())/1000 || 0);
        if (delay > 120) return response;
        signal?.throwIfAborted();
        notify(Math.ceil(delay)+' 秒后自动重回（'+(attempt+1)+'/'+max+'），可暂停调用');
        try {
            await new Promise((resolve,reject) => {
                const cancel = () => { clearTimeout(timer); reject(signal.reason); };
                const timer = setTimeout(() => { signal?.removeEventListener('abort',cancel); resolve(); }, delay*1000);
                signal?.addEventListener('abort', cancel, { once:true });
            });
        } finally { notify(''); }
    }
}
const OVO_REPLY_IDLE_TIMEOUT_MS = 90 * 1000;
const OVO_REPLY_TOTAL_TIMEOUT_MS = 10 * 60 * 1000;
const foregroundChatReplies = new Map();
const automaticReplies = new Map();
const cancellingChatReplies = new Set();

function chatReplyKey(chatId, chatType) {
    return JSON.stringify([chatType, chatId]);
}

function isCurrentReplyChat(chatId, chatType) {
    return currentChatId === chatId && currentChatType === chatType;
}

function getForegroundChatReply(chatId, chatType) {
    return foregroundChatReplies.get(chatReplyKey(chatId, chatType))
        || (chatType === 'group' ? window.MemberApiRuntime?.getForegroundReply?.(chatId) : null);
}

function isChatReplyBusy(chatId, chatType) {
    return !!getForegroundChatReply(chatId, chatType) || cancellingChatReplies.has(chatReplyKey(chatId, chatType));
}

function syncChatReplyControls(chatId, chatType, finishedController = null) {
    if (!isCurrentReplyChat(chatId, chatType)) {
        if (currentChatId == null && finishedController && currentReplyAbortController === finishedController) {
            currentReplyAbortController = null;
            isGenerating = false;
        }
        return;
    }
    const reply = getForegroundChatReply(chatId, chatType);
    const recovering = !!window.ReplyResilience?.hasActive(chatId, chatType);
    const cancelling = cancellingChatReplies.has(chatReplyKey(chatId, chatType));
    currentReplyAbortController = reply?.controller || null;
    isGenerating = !!reply || recovering || cancelling;
    getReplyBtn.disabled = isGenerating;
    regenerateBtn.disabled = isGenerating;
    regenerateBtn.setAttribute?.('aria-disabled', String(isGenerating));
    if (!typingIndicator || typingIndicator.getAttribute('data-theater-generating') === 'true') return;
    if (reply || recovering) {
        const chat = (chatType === 'private' ? db.characters : db.groups).find(item => item.id === chatId);
        const name = chatType === 'private' ? chat?.remarkName || chat?.realName || chat?.name : chat?.name;
        typingIndicator.textContent = reply?.indicator || (name ? '“' + name + '”正在输入中...' : '正在等待回复…');
        typingIndicator.style.display = 'block';
    } else {
        typingIndicator.style.display = 'none';
    }
}

// Shared by request sending and token preview; preserve the existing filtering and serialization order.
function getChatRequestHistory(chat, chatType = 'private', tavernStory = null, targetMember = null) {
    const includeTime = window.OvoChatTime?.enabled(chat, targetMember) !== false;
    const rawLimit = Number(chat.maxMemory);
    const historyLimit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 20;
    const isRequestMessage = message => message && !message.isMomentsActivity && !message.isUserNicknameNotice
        && message.type !== 'poll_action' && !isNodeArchiveNotice(message)
        && (includeTime || !window.OvoChatTime.isGapNotice(message));
    const pollHistory = history => window.PollSystem?.contextHistory(chat, history) || history;
    const requestMessage = message => {
        if (chatType !== 'private') return message;
        const current = window.CharacterGroupInvites?.historyMessage(message, chat) || message;
        if (window.OvoCoRead?.valid(current)) return window.OvoCoRead.historyMessage(current, chat);
        return window.MusicTogetherChat?.historyMessage(current, chat) || current;
    };
    const sliceHistory = history => {
        const recent = history.slice(-historyLimit);
        if (chatType !== 'private') return recent;
        // 记忆条数较少时，仍保留尚未收到角色回复的最近一条备注旁白。
        const firstRecentIndex = history.length - recent.length;
        for (let index = history.length - 1; index >= 0; index--) {
            const message = history[index];
            if (message.isThinking || message.isContextDisabled || message.excludeFromContext || message.isWithdrawn) continue;
            if (message.role === 'assistant' || message.role === 'char') break;
            if (message.isCharacterRemarkNotice && message.nodeId === (chat.activeNodeId || undefined)) {
                if (index < firstRecentIndex) recent.unshift(message);
                else if (firstRecentIndex > 0) recent.unshift(history[firstRecentIndex - 1]);
                break;
            }
        }
        return recent;
    };
    const rawHistory = chatType === 'private' && chat.nodes?.length
        ? filterArchivedNodeMessages(chat)
        : chat.history || [];
    const requestHistory = window.OvoTavernBridge?.filterHistory(chat, rawHistory, tavernStory) || rawHistory;
    let historySlice = sliceHistory(pollHistory(requestHistory).filter(isRequestMessage));

    // 节点系统：上下文截断与记忆隔离
    if (chatType === 'private' && chat.activeNodeId && chat.nodes) {
        const activeNode = chat.nodes.find(n => n.id === chat.activeNodeId);
        if (activeNode) {
            let startIndex = -1;
            for (let i = requestHistory.length - 1; i >= 0; i--) {
                const m = requestHistory[i];
                if (m.isNodeBoundary && m.nodeAction === 'start' && m.nodeId === chat.activeNodeId) {
                    startIndex = i;
                    break;
                }
            }
            if (startIndex !== -1) {
                // 无论是否开启 readMemory，当前对话视口严格只保留节点内的消息
                const nodeHistory = requestHistory.slice(startIndex + 1).filter(message =>
                    window.OvoChatViews?.matchesNode(activeNode, message) !== false);
                const nodeMsgs = pollHistory(nodeHistory).filter(isRequestMessage);
                historySlice = sliceHistory(nodeMsgs);

                // 上下文截断 (保留摘要)
                if (activeNode.enableSummary) {
                    const summaryFloor = db.nodeSummaryFloor || 10;
                    const nodeMsgsInSlice = historySlice.filter(m => !m.isNodeBoundary);
                    if (nodeMsgsInSlice.length > summaryFloor) {
                        const msgsToSummarize = nodeMsgsInSlice.slice(0, nodeMsgsInSlice.length - summaryFloor);
                        historySlice = historySlice.map(m => {
                            if (msgsToSummarize.includes(m)) {
                                if (m.isNodeSummaryMsg) {
                                    return { ...m, content: `[过往剧情摘要：${m.content}]`, parts: [{type: 'text', text: `[过往剧情摘要：${m.content}]`}] };
                                } else if (m.nodeSummary) {
                                    // 替换为摘要消息
                                    return { ...m, content: `[过往剧情摘要：${m.nodeSummary}]`, parts: [{type: 'text', text: `[过往剧情摘要：${m.nodeSummary}]`}] };
                                } else {
                                    // 没有摘要的旧消息直接丢弃
                                    return { ...m, isContextDisabled: true };
                                }
                            }
                            return m;
                        });

                        // 去重连续的相同摘要
                        let lastSummary = null;
                        historySlice = historySlice.filter(m => {
                            if (m.content && typeof m.content === 'string' && m.content.startsWith('[过往剧情摘要：')) {
                                if (m.content === lastSummary) return false;
                                lastSummary = m.content;
                                return true;
                            }
                            lastSummary = null;
                            return true;
                        });
                    }
                }
            }
        }
    }

    // 使用工具函数进行过滤（包含深度克隆、屏蔽过滤、双语修正、状态栏剔除）
    historySlice = filterHistoryForAI(chat, historySlice, false, includeTime);
    // MCP 状态卡只供用户查看，所有模型供应商都不得把它当作聊天上下文。
    historySlice = historySlice.filter(isOutboundHistoryMessage);
    // 【新增】过滤掉不应进入上下文的消息（如思考过程、被撤回的消息标记等）
    historySlice = historySlice.filter(m => !m.isContextDisabled);

    // 【双重保险】再次过滤掉内容匹配 <thinking> 的消息，防止 isContextDisabled 属性丢失
    historySlice = historySlice.filter(m => {
        if (m.isThinking) return false;
        if (m.content && typeof m.content === 'string' && m.content.trim().startsWith('<thinking>')) return false;
        return true;
    });
    return historySlice.map(requestMessage);
}

function getOutboundChatParts(message) {
    if (message.parts?.length) return collapseStickerPartsForAI(message.parts);
    const legacy = getLegacyOutboundImage(message);
    return legacy ? [legacy] : [];
}

// 在发送前按当前时间补充进度，不把会过期的状态写进聊天记录。
function shopExpressContext(message, includeTime) {
    if (message.isWithdrawn || typeof message.content !== 'string' || !message.content.includes('快递配送') ||
        !/\[[^\[\]\n]*为[^\[\]\n]*下单了[：:]\s*快递配送\s*\|[^|\]\n]+\|[^\]\n]+\]/.test(message.content)) return '';
    if (message.shopPaymentStatus === 'failed') return '\n[system: 快递订单未支付成功，未发货。]';
    const schedule = getShopExpressSchedule(message);
    if (!schedule) return '';
    const { status, detail } = getShopExpressProgress(schedule);
    return `\n[system: 该快递订单当前进度为${status}${includeTime ? '，' + detail : ''}。]`;
}

function serializeChatHistoryForGemini(chat, chatType, historySlice, apiConfig = {}, replyOptions = {}, latestTurnProtectionEnabled = false) {
    const includeTime = window.OvoChatTime?.enabled(chat, replyOptions.member) !== false;
    if (!includeTime) historySlice = historySlice.filter(message => !window.OvoChatTime.isGapNotice(message));
    let lastMsgTimeForAI = 0;
    const contents = historySlice.map(msg => {
        const role = (msg.role === 'assistant' || msg.role === 'char') && (!replyOptions.member || msg.senderId === replyOptions.member.id) ? 'model' : 'user';
        let prefix = '';
        const currentMsgTime = msg.timestamp;
        const timeDiff = currentMsgTime - lastMsgTimeForAI;
        const isSameDay = new Date(currentMsgTime).toDateString() === new Date(lastMsgTimeForAI).toDateString();

       if (includeTime && (lastMsgTimeForAI === 0 || timeDiff > 20 * 60 * 1000 || !isSameDay)) {
           const dateObj = new Date(currentMsgTime);
           const timeStr = `${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;

           prefix = `[system: ${timeStr}]`;

           if (db.apiSettings && db.apiSettings.timePerceptionEnabled && timeDiff > 30 * 60 * 1000 && lastMsgTimeForAI !== 0) {
               prefix += `\n[system: 距离上次互动已过去 ${formatTimeGap(timeDiff)}。话题可能已中断，请自然地开启新话题或对时间流逝做出反应。]`;
           }

           prefix += '\n';
       }
        lastMsgTimeForAI = currentMsgTime;

        let parts;
        const messageParts = getOutboundChatParts(msg);
        if (msg.role === 'user' && msg.quote) {
            const replyTextMatch = msg.content.match(/\[.*?的消息：([\s\S]+?)\]/);
            const replyText = replyTextMatch ? replyTextMatch[1] : msg.content;
            let content = `[${chat.myName}引用“${msg.quote.content}”并回复：${replyText}]`;
            parts = [{text: content}];
        } else if (messageParts.length > 0) {
            parts = messageParts.map(p => {
                if (p.type === 'text' || p.type === 'html') {
                    return {text: p.text};
                } else if (p.type === 'image') {
                    return normalizeMultimodalPart(outboundImagePart(p, apiConfig), 'gemini');
                }
                return null;
            }).filter(p => p);
        } else {
            let content = msg.content || '';
            // 展开小剧场分享卡片
            const theaterShareMatch = content.match(/\[小剧场分享[：:](.+?)\]/);
            if (theaterShareMatch) {
                const scenarioId = theaterShareMatch[1];
                let scenario = null;
                if (typeof db !== 'undefined' && db) {
                    if (Array.isArray(db.theaterScenarios)) {
                        scenario = db.theaterScenarios.find(s => s.id === scenarioId);
                    }
                    if (!scenario && Array.isArray(db.theaterHtmlScenarios)) {
                        scenario = db.theaterHtmlScenarios.find(s => s.id === scenarioId);
                    }
                }
                if (scenario) {
                    let readableContent = scenario.content || '';
                    if (scenario.mode === 'html' || /<[^>]+>/.test(readableContent)) {
                        readableContent = readableContent
                            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/\s{2,}/g, ' ')
                            .trim();
                    }
                    const title = scenario.title || '小剧场';
                    const excerpt = readableContent;
                    content = content.replace(
                        /\[小剧场分享[：:].+?\]/,
                        `（我刚刚写了一篇小剧场，标题是「${title}」。以下是我写的内容：\n${excerpt}）`
                    );
                }
            }
            parts = [{text: content}];
        }

        if (prefix) {
            if (parts.length > 0 && parts[0].text) {
                parts[0].text = prefix + parts[0].text;
            } else {
                parts.unshift({text: prefix});
            }
        }

        if (msg.role === 'user' && chatType === 'private' && chat.characterAutoFavoriteEnabled && parts.length > 0 && parts[0].text) {
            parts[0].text = '[id:' + (includeTime ? msg.id : window.OvoChatTime.favoriteRef(msg.id)) + ']\n' + parts[0].text;
        }

        const delivery = shopExpressContext(msg, includeTime);
        if (delivery) parts.push({ text: delivery });
        parts = parts.map(part => typeof part.text === 'string' ? { text: stripOutboundImageData(part.text) } : part);
        return { role, parts, ...(latestTurnProtectionEnabled && msg.id ? { __ovoMessageId: msg.id } : {}) };
    });

    return contents;
}

function serializeChatHistoryMessages(chat, chatType, historySlice, apiConfig = {}, replyOptions = {}, latestTurnProtectionEnabled = false) {
    const messages = [];
    const includeTime = window.OvoChatTime?.enabled(chat, replyOptions.member) !== false;
    if (!includeTime) historySlice = historySlice.filter(message => !window.OvoChatTime.isGapNotice(message));
    let lastMsgTimeForAI = 0;

    historySlice.forEach(msg => {
       let content;
       let prefix = '';

       const currentMsgTime = msg.timestamp;
       const timeDiff = currentMsgTime - lastMsgTimeForAI;
       const isSameDay = new Date(currentMsgTime).toDateString() === new Date(lastMsgTimeForAI).toDateString();

       if (includeTime && (lastMsgTimeForAI === 0 || timeDiff > 20 * 60 * 1000 || !isSameDay)) {
           const dateObj = new Date(currentMsgTime);
           const timeStr = `${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
           prefix = `[system: ${timeStr}]\n`;
       }
       lastMsgTimeForAI = currentMsgTime;

       const messageParts = getOutboundChatParts(msg);
       if (msg.role === 'user' && msg.quote) {
           const replyTextMatch = msg.content.match(/\[.*?的消息：([\s\S]+?)\]/);
           const replyText = replyTextMatch ? replyTextMatch[1] : msg.content;

           let textContent = `${prefix}[${chat.myName}引用“${msg.quote.content}”并回复：${replyText}]`;
           if (chatType === 'private' && chat.characterAutoFavoriteEnabled) {
               textContent = '[id:' + (includeTime ? msg.id : window.OvoChatTime.favoriteRef(msg.id)) + ']\n' + textContent;
           }
           content = [{type: 'text', text: textContent}];

       } else {
           if (messageParts.length > 0) {
               let prefixAdded = false;
               content = messageParts.map(p => {
                   if (p.type === 'text' || p.type === 'html') {
                       const textContent = (!prefixAdded) ? (prefix + p.text) : p.text;
                       prefixAdded = true;
                       return {type: 'text', text: textContent};
                   } else if (p.type === 'image') {
                       const part = outboundImagePart(p, apiConfig);
                       if (part.type === 'text' && !prefixAdded) {
                           part.text = prefix + part.text;
                           prefixAdded = true;
                       }
                       return part;
                   }
                   return null;
               }).filter(Boolean);
           } else {
               content = prefix + msg.content;
               const theaterShareMatch = content.match(/\[小剧场分享[：:](.+?)\]/);
               if (theaterShareMatch) {
                   const scenarioId = theaterShareMatch[1];
                   let scenario = null;
                   if (typeof db !== 'undefined' && db) {
                       if (Array.isArray(db.theaterScenarios)) {
                           scenario = db.theaterScenarios.find(s => s.id === scenarioId);
                       }
                       if (!scenario && Array.isArray(db.theaterHtmlScenarios)) {
                           scenario = db.theaterHtmlScenarios.find(s => s.id === scenarioId);
                       }
                   }
                   if (scenario) {
                       let readableContent = scenario.content || '';
                       if (scenario.mode === 'html' || /<[^>]+>/.test(readableContent)) {
                           readableContent = readableContent
                               .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                               .replace(/<[^>]+>/g, ' ')
                               .replace(/\s{2,}/g, ' ')
                               .trim();
                       }
                       const title = scenario.title || '小剧场';
                       const excerpt = readableContent;
                       content = content.replace(
                           /\[小剧场分享[：:].+?\]/,
                           `（我刚刚写了一篇小剧场，标题是「${title}」。以下是我写的内容：\n${excerpt}）`
                       );
                   }
               }
           }
           if (msg.role === 'user' && chatType === 'private' && chat.characterAutoFavoriteEnabled) {
               if (typeof content === 'string') {
                   content = '[id:' + (includeTime ? msg.id : window.OvoChatTime.favoriteRef(msg.id)) + ']\n' + content;
               } else if (Array.isArray(content) && content[0] && content[0].text) {
                   content[0].text = '[id:' + (includeTime ? msg.id : window.OvoChatTime.favoriteRef(msg.id)) + ']\n' + content[0].text;
               }
           }

           if (typeof content === 'string') {
               content = [{type: 'text', text: content}];
           }
       }

       const delivery = shopExpressContext(msg, includeTime);
       if (delivery) content.push({ type: 'text', text: delivery });
       content = content.map(part => part.type === 'text' ? { ...part, text: stripOutboundImageData(part.text) } : part);
       const role = (msg.role === 'assistant' || msg.role === 'char') && (!replyOptions.member || msg.senderId === replyOptions.member.id) ? 'assistant' : 'user';

       if (Array.isArray(content) && content.every(c => c.type === 'text')) {
            messages.push({ role: role, content: content.map(c => c.text).join(''), ...(latestTurnProtectionEnabled && msg.id ? { __ovoMessageId: msg.id } : {}) });
        } else {
            messages.push({ role: role, content: content, ...(latestTurnProtectionEnabled && msg.id ? { __ovoMessageId: msg.id } : {}) });
       }
    });

    return messages;
}

function restoreMissingThinkingStart(response, cotEnabled, chat) {
    if (!cotEnabled || !response) return response;
    const tagPairs = [['<thinking>', '</thinking>'], ['<think>', '</think>']];
    if (chat?._cotTagStart && chat?._cotTagEnd) tagPairs.push([chat._cotTagStart, chat._cotTagEnd]);
    const replyText = window.OvoChatFiles?.readReply(response, chat).text ?? response;
    const lowerResponse = replyText.toLowerCase();
    const missingStart = tagPairs
        .map(([start, end]) => ({ start, index: lowerResponse.indexOf(end.toLowerCase()) }))
        .filter(({ start, index }) => index >= 0 && !lowerResponse.slice(0, index).includes(start.toLowerCase()))
        .sort((a, b) => a.index - b.index)[0];
    return missingStart ? missingStart.start + response : response;
}

function collapseStickerPartsForAI(parts) {
    const result = [];
    for (const part of parts) {
        if (part.type !== 'sticker') {
            result.push(part);
            continue;
        }

        let nameIndex = -1;
        for (let i = result.length - 1; i >= 0; i--) {
            const item = result[i];
            if ((item.type === 'text' || item.type === 'html') &&
                typeof item.text === 'string' &&
                /\[[^\]]+(?:发送的|的)表情包[：:][^\]]+\]/.test(item.text)) {
                nameIndex = i;
                break;
            }
        }
        const description = typeof part.description === 'string' ? part.description.trim() : '';
        if (nameIndex >= 0) {
            if (description) {
                const namePart = result[nameIndex];
                result[nameIndex] = { ...namePart, text: `${namePart.text}（同一张表情包的画面：${description}）` };
            }
        } else {
            result.push({ type: 'text', text: description ? `[一个表情包，画面：${description}]` : '[一个表情包]' });
        }
    }
    return result;
}

async function getAiReply(chatId, chatType, isBackground = false, isSummary = false, isCharBlockedMonologue = false, isPhoneControlRevokeAttempt = false, replyOptions = {}) {
    // 定时检查和断网恢复都会启动后台回复。只合并同一会话、同一条消息上仍在执行的主动回复。
    const run = () => requestAiReply(chatId, chatType, isBackground, isSummary, isCharBlockedMonologue, isPhoneControlRevokeAttempt, replyOptions);
    if (!isBackground || chatType !== 'private' || isSummary || isCharBlockedMonologue || isPhoneControlRevokeAttempt ||
        replyOptions.memberTask || replyOptions.prepareOnly || (replyOptions.backgroundReason || 'inactivity') !== 'inactivity') return run();
    const owner = db.characters?.find(item => item.id === chatId);
    const last = owner?.history?.at(-1);
    const views = window.OvoChatViews;
    const view = owner && views?.view?.(owner);
    const scope = replyOptions.chatViewScope || (view && view !== 'together' ? views.scope(owner,'together') : null);
    const key = JSON.stringify([chatId, last?.id, last?.timestamp, scope?.view, scope?.nodeId]);
    if (automaticReplies.has(key)) return automaticReplies.get(key);
    const pending = Promise.resolve().then(run);
    automaticReplies.set(key,pending);
    try { return await pending; }
    finally { automaticReplies.delete(key); }
}

async function requestAiReply(chatId, chatType, isBackground, isSummary, isCharBlockedMonologue, isPhoneControlRevokeAttempt, replyOptions) {
    if (isBackground && !replyOptions.prepareOnly && window.StorageSaveHealth?.canRunBackground() === false) return false;
    if (window.StatusStorage?.isChatLocked(chatType, chatId)) {
        if (!isBackground) showToast('此会话正在整理状态栏数据，请在操作完成后再调用');
        return;
    }
    const foreground = !isBackground && !replyOptions.memberTask;
    if (foreground && (isChatReplyBusy(chatId, chatType)
        || (isCurrentReplyChat(chatId, chatType) && isGenerating && !replyOptions.recoveryTaskId))) return;
    const manual = replyOptions.manual === true && !isBackground && !isSummary && !replyOptions.memberTask;
    if (chatType === 'group' && !isSummary && !replyOptions.memberTask && window.MemberApiRuntime) {
        const group = db.groups.find(item => item.id === chatId);
        if (window.MemberApiRuntime.isIndependent(group)) return window.MemberApiRuntime.reply(group, isBackground, replyOptions);
    }

    // 拉黑检查：被拉黑的角色不回复（角色拉黑用户后的「让TA说说」不在此列）
    if (chatType === 'private' && !isCharBlockedMonologue) {
        const char = db.characters.find(c => c.id === chatId);
        if (char && char.isBlocked) return;
    }

    // 免打扰时段检查：后台消息在免打扰时段内直接跳过
    if (isBackground && !replyOptions.prepareOnly && isInQuietHours(chatId)) return;

    if (!isBackground && !replyOptions.recoveryTaskId && !replyOptions.memberTask) {
        if (db.globalSendSound) {
            playSound(db.globalSendSound);
        } else {
            AudioManager.unlock();
        }
    }

    // === API选择逻辑：根据场景选择不同API ===
    let apiConfig;
    
    if (isSummary && db.summaryApiSettings && db.summaryApiSettings.url && db.summaryApiSettings.key && db.summaryApiSettings.model) {
        // 总结功能且已配置总结API：使用总结专用API
        apiConfig = db.summaryApiSettings;
    } else if (isBackground && db.backgroundApiSettings && db.backgroundApiSettings.url && db.backgroundApiSettings.key && db.backgroundApiSettings.model) {
        // 后台活动且已配置后台API：使用后台活动专用API
        apiConfig = db.backgroundApiSettings;
    } else {
        // 默认使用主API
        apiConfig = db.apiSettings;
    }
    const routeChat = replyOptions.workingChat || (chatType === 'private' ? db.characters.find(item => item.id === chatId) : db.groups.find(item => item.id === chatId));
    const apiFeature = isSummary ? 'summary' : isBackground ? 'background' : (!isSummary && !isBackground && chatType === 'private' && routeChat?.webSearchEnabled ? 'webSearch' : (chatType === 'group' ? 'groupChat' : 'chat'));
    const bindingFeature = replyOptions.backgroundReason === 'followUp' ? 'followUp' : apiFeature;
    const roleContext = replyOptions.member ? { chat: routeChat, member: replyOptions.member } : routeChat;
    const apiStartedAt = Date.now();
    replyOptions = { ...replyOptions, apiStartedAt };
    apiConfig = replyOptions.apiConfigSnapshot || (typeof getApiConfigForFeature === 'function'
        ? getApiConfigForFeature(bindingFeature, apiConfig, roleContext, { selectedOnly: manual }) : apiConfig);
    
    let {url, key, model, provider} = apiConfig;
    let streamEnabled = apiConfig.streamEnabled !== undefined ? apiConfig.streamEnabled : db.apiSettings.streamEnabled;
    
    if (typeof isApiConfigReady === 'function' ? !isApiConfigReady(apiConfig) : (!url || !key || !model)) {
        if (replyOptions.memberTask || replyOptions.prepareOnly) { replyOptions.onError?.(new Error(apiConfig._bindingError || 'API 尚未配置')); return false; }
        if (!isBackground) {
            if (replyOptions.serverBackground && window.OvoServerBackground?.active(chatId)) {
                const error = new Error(apiConfig._bindingError || 'API credentials or model are missing');
                window.OvoServerBackground.feedback('缺少 API 设置', '请先填写 API 地址和密钥，并选择模型。', error);
                return false;
            }
            showToast(apiConfig._bindingError || '请先在“api”应用中完成设置！');
            if (!replyOptions.recoveryTaskId) switchScreen('api-settings-screen');
        }
        return;
    }

    // 确保 BLOCKED_API_DOMAINS 存在
    const blockedDomains = (typeof BLOCKED_API_DOMAINS !== 'undefined') ? BLOCKED_API_DOMAINS : [];
    if (blockedDomains.some(domain => url.includes(domain))) {
        if (!isBackground) showToast('当前 API 站点已被屏蔽，无法发送消息！');
        return;
    }

    if (url.endsWith('/')) {
        url = url.slice(0, -1);
    }

    const chat = replyOptions.workingChat || ((chatType === 'private') ? db.characters.find(c => c.id === chatId) : db.groups.find(g => g.id === chatId));
    const linkedStory = !isBackground && !isSummary && window.OvoTavernBridge?.context(chat, chatType, replyOptions.tavernLinkId);
    const tavernStory = linkedStory && replyOptions.tavernSceneTime ? { ...linkedStory, sceneTime: replyOptions.tavernSceneTime } : linkedStory;
    if (!chat) return;
    const views = chatType === 'private' && !tavernStory && !isSummary ? window.OvoChatViews : null;
    const selectedView = views?.view(chat);
    const chatViewScope = replyOptions.chatViewScope || (selectedView && selectedView !== 'together'
        ? views.scope(chat, isBackground ? views.scope(chat, 'together').view : selectedView) : undefined);
    if (chatViewScope) replyOptions.chatViewScope = chatViewScope;
    const serverSchedule = replyOptions.prepareOnly && replyOptions.serverSchedule === true;
    const allowChatFiles = (!replyOptions.prepareOnly || serverSchedule) && !isSummary && !isCharBlockedMonologue && !isPhoneControlRevokeAttempt
        && window.OvoChatFiles?.enabled(chat, chatType);
    replyOptions.allowChatFiles = !!allowChatFiles;
    const serverHandoff = replyOptions.serverBackground && chatType === 'private' && !isBackground && !isSummary &&
        !isPhoneControlRevokeAttempt && !replyOptions.recoveryTaskId &&
        window.OvoServerBackground?.active(chatId);
    replyOptions.allowMomentsPost = chatType === 'private' && chat.momentsPostEnabled === true && !isSummary &&
        !isCharBlockedMonologue && !isPhoneControlRevokeAttempt && !replyOptions.prepareOnly &&
        !replyOptions.suppressAutoTasks && !serverHandoff && !tavernStory;
    if ((serverHandoff || (allowChatFiles && replyOptions.serverBackground)) && window.OvoServerBackground?.hasPending?.(chatId)) {
        showToast('此会话已有一轮回复正在处理。');
        return;
    }
    const backgroundReason = replyOptions.backgroundReason || 'inactivity';
    const requestScope = backgroundReason === 'reminder' ? 'reminder' : isBackground ? 'background' : isSummary ? 'summary' : 'chat';
    const backgroundSpeaker = replyOptions.member ? (replyOptions.member.groupNickname || replyOptions.member.realName) : chat.realName;
    const includeTime = window.OvoChatTime?.enabled(chat, replyOptions.member) !== false;
    const backgroundInstruction = backgroundReason === 'followUp'
        ? `[上一轮回复暂时没有收到回应。${String(backgroundSpeaker || '').trim()}可根据最近对话、人设和关系自然追发一条简短消息。可以补充新想法或继续上一话题。避免重复、催促和提及追发规则。]`
        : backgroundReason === 'reminder' && replyOptions.serverSchedule
            ? '[提醒到期：{{OVO_DUE_REMINDER}}。结合当前会话自然回应这条提醒。]'
            : !includeTime ? '[根据已有对话和剧情自然延续话题，或主动开启新话题。]'
            : (replyOptions.prepareOnly ? '[会话已间隔一段时间。' + (String(chat.realName || '').trim() ? String(chat.realName).trim() + '主动开启话题，或自然延续会话。' : '会话可开启新话题，或自然延续已有内容。') + ']' : `[系统通知：距离上次互动已有一段时间。请以${backgroundSpeaker}的身份主动发起新话题，或自然地延续之前的对话。]`);
    const latestTurnProtectionEnabled = !isBackground && !isSummary && !!db.apiSettings?.latestTurnProtectionEnabled;
    let latestTurnIds = [];
    const recordLatestTurnProtectionCheck = check => {
        try {
            const entries = JSON.parse(localStorage.getItem('ovo_latest_turn_protection_log_v1') || '[]');
            entries.push({ at: Date.now(), chatId, requestId: replyTask?.id || '', latestTurnIds, valid: check.valid, protectedCount: check.protectedCount, missingIds: check.missingIds, roles: check.roles });
            localStorage.setItem('ovo_latest_turn_protection_log_v1', JSON.stringify(entries.slice(-50)));
        } catch (_) { /* diagnostics must not affect chat */ }
    };
    let replyTask = null;
    let inspectOp = replyOptions.inspectOp || globalThis.ApiCallInspector?.operation();
    const inspectAction = replyOptions.inspectAction || (isSummary ? '生成对话总结' : isCharBlockedMonologue ? '拉黑后独白' : isPhoneControlRevokeAttempt ? '撤回后回应'
        : isBackground ? ({ reminder: '到期提醒', followUp: '追发消息', inactivity: '长时间未回复时主动发言' }[backgroundReason] || backgroundReason)
        : replyOptions.regenerate ? '手动重新生成' : tavernStory ? '酒馆剧情回复' : apiFeature === 'webSearch' ? '联网回复' : '生成回复');
    const inspectPath = (chatType === 'group' ? '群聊' + (replyOptions.memberTask ? ' › 第 ' + ((replyOptions.memberRound || 0) + 1) + ' 轮' : '') : '私聊') + (isBackground ? ' › 后台' : '') + ' › ' + inspectAction;
    let inspectMessage;
    const resilienceEnabled = !replyOptions.prepareOnly && !isSummary && !serverHandoff && window.ReplyResilience;
    let requestAbortController = null;
    let requestSent = false;
    const postReply = async (url, headers, body, step, retry) => {
        const serialized = JSON.stringify(body);
        if (requestAbortController?.signal.aborted) throw requestAbortController.signal.reason;
        if (backgroundReason === 'reminder' && (db.characters.find(character => character.id === chatId) !== chat || chat.charReminderEnabled !== true)) {
            throw new DOMException('提醒已停止', 'AbortError');
        }
        requestSent = true;
        const response = await fetch(url, {
            ovoTrace: { path: step ? inspectPath + ' › ' + step : inspectPath, chat, op: inspectOp, member: replyOptions.member?.groupNickname || replyOptions.member?.realName,
                trigger: replyOptions.recoveryTaskId ? '中断恢复' : inspectAction, retry: retry || (replyOptions.recoveryTaskId || replyTask?.attempt > 1 ? '恢复未完成的回复' : isBackground && backgroundReason === 'inactivity' && chat.autoReply?.retryAt ? '上次后台回复失败，到期重试' : ''), messageId: inspectMessage },
            method: 'POST', headers, body: serialized, signal: requestAbortController?.signal,
            ...(manual ? { redirect: 'manual' } : {})
        });
        if (manual && (response.type === 'opaqueredirect' || [301, 302, 303, 307, 308].includes(response.status))) {
            throw Object.assign(new Error('API 地址发生跳转，请在 API 设置中填写最终请求地址。'), { name: 'ReplyRedirectError' });
        }
        return response;
    };
    let replyIdleTimer = null;
    let replyTotalTimer = null;
    let replyWatchdogStarted = false;
    const abortForTimeout = message => {
        if (!requestAbortController || requestAbortController.signal.aborted) return;
        const timeoutError = new Error(message);
        timeoutError.name = 'TimeoutError';
        requestAbortController.abort(timeoutError);
    };
    const touchReplyProgress = () => {
        if (!replyWatchdogStarted || !requestAbortController || requestAbortController.signal.aborted) return;
        clearTimeout(replyIdleTimer);
        replyIdleTimer = setTimeout(() => abortForTimeout('回复连接长时间没有返回数据'), OVO_REPLY_IDLE_TIMEOUT_MS);
    };
    const startReplyWatchdog = () => {
        if (replyWatchdogStarted || !requestAbortController) return;
        replyWatchdogStarted = true;
        touchReplyProgress();
        replyTotalTimer = setTimeout(() => abortForTimeout('本次回复调用时间过长'), OVO_REPLY_TOTAL_TIMEOUT_MS);
    };
    const stopReplyWatchdog = () => {
        clearTimeout(replyIdleTimer);
        clearTimeout(replyTotalTimer);
        replyIdleTimer = null;
        replyTotalTimer = null;
    };
    const persistTargetChat = async () => {
        let saved;
        if (chatType === 'group' && typeof saveGroup === 'function') saved = await saveGroup(chatId);
        else if (chatType === 'private' && typeof saveCharacter === 'function') saved = await saveCharacter(chatId);
        else if (typeof saveCurrentChat === 'function' && currentChatId === chatId && currentChatType === chatType) saved = await saveCurrentChat();
        if (saved === false) throw Object.assign(new Error('回复已显示，但尚未保存到本机。请先导出备份，再重试保存。'), { name: 'StorageWriteError' });
    };
    let forwardRound = null;
    const finalizeReply = async (fullResponse) => {
        if (requestAbortController && requestAbortController.signal.aborted) {
            throw requestAbortController.signal.reason || new DOMException('The operation was aborted.', 'AbortError');
        }
        if (replyTask && window.ReplyResilience && !window.ReplyResilience.canFinalize(replyTask)) {
            const cancelledError = new Error('本次回复已停止，忽略延迟到达的响应');
            cancelledError.name = 'AbortError';
            throw cancelledError;
        }
        if (!String(fullResponse || '').trim()) {
            const emptyError = new Error('接口未返回可用的回复内容');
            emptyError.name = 'EmptyReplyError';
            throw emptyError;
        }
        if (backgroundReason === 'followUp' && window.FollowUpReply) {
            const canFinalize = await window.FollowUpReply.confirmBeforeFinalize(chatId, replyOptions.followUpTaskId || '');
            if (!canFinalize) {
                const cancelledError = new Error('追发任务已因用户新消息或对话状态变化取消');
                cancelledError.name = 'FollowUpCancelledError';
                throw cancelledError;
            }
        }
        if ((requestAbortController && requestAbortController.signal.aborted)
            || (replyTask && window.ReplyResilience && !window.ReplyResilience.canFinalize(replyTask))) {
            const cancelledError = new Error('本次回复已停止，忽略延迟到达的响应');
            cancelledError.name = 'AbortError';
            throw cancelledError;
        }
        if (replyTask) await window.ReplyResilience.markFinalizing(replyTask, fullResponse);
        if (replyOptions.memberTask && replyOptions.onResult) {
            await replyOptions.onResult({ fullResponse, replyTask, runtimeChat: chat, allowRealLocationLookup: replyOptions.allowRealLocationLookup, apiUsage: { ...window.RoleApiBindings.describe(apiConfig), elapsedMs: Date.now() - apiStartedAt } });
            return;
        }
        const historyLengthBefore = Array.isArray(chat.history) ? chat.history.length : 0;
        if (await handleAiReplyContent(fullResponse, chat, chatId, chatType, isBackground, isCharBlockedMonologue, {
            ...replyOptions, locationSignal: requestAbortController?.signal, requestRoundId: replyTask?.id, inspectOp, forwardRound
        }) === false) {
            throw Object.assign(new Error('回复已显示，但尚未保存到本机。请先导出备份，再重试保存。'), { name: 'StorageWriteError' });
        }
        if (requestAbortController?.signal.aborted) throw requestAbortController.signal.reason;
        if (apiConfig._roleBinding && Array.isArray(chat.history)) {
            chat.history.slice(historyLengthBefore).forEach(message => { message.apiUsage = { ...window.RoleApiBindings.describe(apiConfig), elapsedMs: Date.now() - apiStartedAt }; });
        }
        if (replyTask && Array.isArray(chat.history)) {
            chat.history.slice(historyLengthBefore).forEach(message => {
                if (message && !message.replyRequestId) message.replyRequestId = replyTask.id;
            });
        }
        if (tavernStory) {
            await window.OvoTavernBridge.finishReply(tavernStory, chat.history.slice(historyLengthBefore), replyOptions.tavernFloor);
        }
        if (apiConfig._roleBinding || replyTask || tavernStory) await persistTargetChat();
        if (replyTask) await window.ReplyResilience.complete(replyTask);
        if (!isBackground && !isSummary && chatType === 'private' && window.FollowUpReply) {
            try {
                await window.FollowUpReply.scheduleAfterReply(chatId, chat.history.slice(historyLengthBefore));
            } catch (followUpScheduleError) {
                // 追发任务属于附加能力，保存失败不能把已经成功展示的正常回复判为失败。
                console.warn('[FollowUpReply] could not schedule follow-up:', followUpScheduleError);
            }
        }
    };

    if (window.StatusStorage?.isChatLocked(chatType, chatId)) {
        if (!isBackground) showToast('此会话正在整理状态栏数据，请在操作完成后再调用');
        return;
    }
    requestAbortController = new AbortController();
    const replyKey = chatReplyKey(chatId, chatType);
    if (foreground) {
        foregroundChatReplies.set(replyKey, {
            controller: requestAbortController,
            indicator: serverHandoff ? '正在提交服务器回复任务…' : ''
        });
        if (isCurrentReplyChat(chatId, chatType)) {
            syncChatReplyControls(chatId, chatType);
            messageArea.scrollTop = messageArea.scrollHeight;
        }
    }
    const abortMemberRequest = () => requestAbortController.abort(replyOptions.signal.reason);
    if (replyOptions.signal) {
        if (replyOptions.signal.aborted) abortMemberRequest();
        else replyOptions.signal.addEventListener('abort', abortMemberRequest, { once: true });
    }

    try {
        if (replyOptions.beforeRequest && !await replyOptions.beforeRequest()) return false;
        if (requestAbortController.signal.aborted) throw requestAbortController.signal.reason;
        const requestChat = views?.requestChat(chat, chatViewScope) || chat;
        let historySlice = getChatRequestHistory(requestChat, chatType, tavernStory, replyOptions.member);
        if (resilienceEnabled) {
            try {
                const recoveryHistory = chatViewScope ? historySlice : chat.history || [];
                const latestUserMessage = recoveryHistory.findLast(message => message && message.role === 'user' && !message.excludeFromContext);
                replyTask = await window.ReplyResilience.begin({
                    chatId,
                    chatType,
                    userMessageId: latestUserMessage ? latestUserMessage.id : '',
                    provider,
                    model,
                    streamEnabled,
                    isBackground: !!isBackground,
                    allowAutomaticRetry: !manual && backgroundReason !== 'reminder',
                    reuseExisting: !manual,
                    recoveryTaskId: replyOptions.recoveryTaskId || '',
                    initialState: 'preparing',
                    memberId: replyOptions.member?.id || '', chatViewScope
                });
            } catch (resilienceError) {
                console.warn('[ReplyResilience] could not persist request start:', resilienceError);
            }
        }
        inspectOp = replyOptions.inspectOp || replyTask?.id || inspectOp;
        inspectMessage = historySlice.findLast(m => m.role === 'user')?.id;
        let requestBody;
        if (latestTurnProtectionEnabled) latestTurnIds = getLatestConversationTurnIds(historySlice);
        replyOptions.roleStickerRound = chatType === 'private' && (!isBackground || serverSchedule) && !isSummary &&
            !isCharBlockedMonologue && !isPhoneControlRevokeAttempt && (!replyOptions.prepareOnly || serverSchedule)
            ? window.RoleStickerCollection?.prepareRound(chat, historySlice) : null;

        let weatherText = '';
        if ((!replyOptions.prepareOnly || serverSchedule) && chatType === 'private' && window.WeatherService) {
            const charWeather = await window.WeatherService.getCharacterWeatherPrompt(chat);
            const userWeather = await window.WeatherService.getUserWeatherPrompt(chat);
            if (charWeather || userWeather) {
                weatherText = `\n<environment>\n${charWeather ? charWeather + '\n' : ''}${userWeather ? userWeather + '\n' : ''}</environment>\n`;
            }
        }

        const historyContext = createOutboundHistoryContext(apiConfig);
        let systemPrompt;
        let reactionIds;
        if (chatType === 'private') {
            if (chat.memoryMode === 'vector' && typeof prepareVectorMemoryContext === 'function') {
                try {
                    await prepareVectorMemoryContext(requestChat, { inspectOp });
                } catch (error) {
                    console.warn('[VectorMemory] failed to prepare prompt context:', error);
                }
            }
            if (!replyOptions.prepareOnly && !serverHandoff && !isSummary && !isCharBlockedMonologue && !isPhoneControlRevokeAttempt) {
                forwardRound = window.OvoChatForward?.prepare(chat);
            }
            replyOptions.reactionRound = (!replyOptions.prepareOnly || (serverSchedule && backgroundReason !== 'reminder')) && !isSummary &&
                !isCharBlockedMonologue && !isPhoneControlRevokeAttempt && !tavernStory
                ? window.OvoMessageReactions?.prepareRound(chat, historySlice) : null;
            if (replyOptions.reactionRound && (serverHandoff || serverSchedule)) {
                const ids = window.OvoMessageReactions.snapshotRound(replyOptions.reactionRound);
                if (ids && await window.OvoServerBackground?.supportsMessageReactions?.(chatId, requestAbortController?.signal)) {
                    reactionIds = ids;
                } else replyOptions.reactionRound = null;
            }
            replyOptions.allowReadingInvites = foreground && !tavernStory && !serverHandoff && !isSummary &&
                !isCharBlockedMonologue && !isPhoneControlRevokeAttempt && !replyOptions.prepareOnly && !replyOptions.suppressAutoTasks;
            systemPrompt = generatePrivateSystemPrompt(requestChat, {
                allowReadingInvites: replyOptions.allowReadingInvites,
                isPhoneControlRevokeAttempt, weatherText, isBackground, enableChatFiles: allowChatFiles,
                allowMomentsPost: replyOptions.allowMomentsPost,
                allowMusicInvites: !replyOptions.prepareOnly && !replyOptions.suppressAutoTasks &&
                    !serverHandoff && !isSummary && !isCharBlockedMonologue && !isPhoneControlRevokeAttempt,
                roleStickerRound: replyOptions.roleStickerRound, tavernStory, forwardRound, chatViewScope,
                reactionRound: replyOptions.reactionRound, historyContext,
                relationshipHistory: !isSummary && !isCharBlockedMonologue && !isPhoneControlRevokeAttempt ? historySlice : null,
            });
            if (replyOptions.allowReadingInvites && requestChat.coReading?.memory) {
                try {
                    const memory = await window.OvoCoRead?.memory(requestChat);
                    if (memory) systemPrompt += '\n\n' + memory;
                } catch { /* 本机书架不可用时，私聊仍可正常发送。 */ }
            }
            // 在角色预设编译完成后，仅为当前前台私聊附加已获准、已揭晓的节日记忆。
            if (foreground && !isSummary && !isCharBlockedMonologue && !isPhoneControlRevokeAttempt &&
                !tavernStory && !serverHandoff && !replyOptions.prepareOnly && window.NorthPolePost?.memory) {
                try {
                    const memory = await window.NorthPolePost.memory(requestChat, chatViewScope);
                    if (typeof memory === 'string' && memory.trim()) systemPrompt += '\n\n' + memory;
                } catch (_) { /* 邮局未能读取本机纪念册时，照常发送原私聊。 */ }
            }
        } else {
            if (typeof generateGroupSystemPrompt === 'function') {
                systemPrompt = generateGroupSystemPrompt(chat, { targetMember: replyOptions.member || null, historyContext });
            } else {
                systemPrompt = "Group chat system prompt not available.";
            }
            if (tavernStory) systemPrompt += '\n\n' + window.OvoTavernBridge.prompt(tavernStory);
        }

        if ((!replyOptions.prepareOnly || serverSchedule) && (!isBackground || serverSchedule) && !isSummary &&
            !isCharBlockedMonologue && !isPhoneControlRevokeAttempt && window.OvoChatLocation) {
            const locationPrompt = window.OvoChatLocation.prompt(chat, chatType, replyOptions.member);
            replyOptions.allowRealLocationLookup = Boolean(locationPrompt);
            systemPrompt += locationPrompt;
        }

        // 检查是否开启了后台自动识图
        if ((!replyOptions.prepareOnly || serverSchedule) && db.imageRecognitionEnabled) {
            if (replyOptions.featureConfigSnapshots ? replyOptions.featureConfigSnapshots.stickerBound : window.RoleApiBindings?.selection(roleContext, 'stickerVision')) {
                const message = [...historySlice].reverse().find(item => item.role === 'user');
                const stickers = message?.parts?.filter(part => part.type === 'sticker' && !part.description && part.data) || [];
                if (stickers.length && !message.roleStickerRecognitionAttempted) {
                    message.roleStickerRecognitionAttempted = true;
                    const config = replyOptions.featureConfigSnapshots?.sticker || getApiConfigForFeature('stickerVision', isApiConfigReady(db.stickerRecognitionApiSettings) ? db.stickerRecognitionApiSettings : db.apiSettings, roleContext);
                    const temporary = { id: message.id, parts: stickers.map(part => ({ ...part, type: 'image' })) };
                    await generateImageDescription(temporary, chat, config, inspectOp, '识图 › 识别消息中的表情包');
                    stickers.forEach((part, index) => { if (temporary.parts[index].description) part.description = temporary.parts[index].description; });
                }
            }
            let descApiConfig = (db.imageRecognitionApiSettings && db.imageRecognitionApiSettings.url && db.imageRecognitionApiSettings.key && db.imageRecognitionApiSettings.model) ? db.imageRecognitionApiSettings : db.apiSettings;
            descApiConfig = replyOptions.featureConfigSnapshots?.image || (typeof getApiConfigForFeature === 'function' ? getApiConfigForFeature('imageChat', descApiConfig, roleContext) : descApiConfig);
            
            // 从后往前找，只看开启之后的轮数（只找最新的一条用户消息）
            let lastUserMsg = null;
            for (let i = historySlice.length - 1; i >= 0; i--) {
                if (historySlice[i].role === 'user') {
                    lastUserMsg = historySlice[i];
                    break;
                }
            }

            if (lastUserMsg && lastUserMsg.parts) {
                const hasUnprocessedImage = lastUserMsg.parts.some(p => p.type === 'image' && !p.description);
                // 只有当有未处理图片且本消息还未触发过识图时才执行
                if (hasUnprocessedImage && !lastUserMsg.isImageRecognitionTriggered) {
                    const originalMsg = chat.history.find(m => m.id === lastUserMsg.id) || lastUserMsg;
                    // 打上标记，无论成功失败都只触发一次，避免死循环扣费
                    originalMsg.isImageRecognitionTriggered = true;
                    lastUserMsg.isImageRecognitionTriggered = true; 
                    
                    if (typeof saveCurrentChat === 'function') await saveCurrentChat(); // 先保存一下标记
                    
                    // 同步调用识图，等待结果后再继续，以便本轮主模型能看到图片描述
                    await generateImageDescription(originalMsg, chat, descApiConfig, inspectOp);
                    
                    // 同步描述到 historySlice 的 lastUserMsg 中
                    lastUserMsg.parts.forEach((p, idx) => {
                        if (p.type === 'image' && originalMsg.parts[idx] && originalMsg.parts[idx].description) {
                            p.description = originalMsg.parts[idx].description;
                        }
                    });
                }
            }
        }

        if (chatType === 'private' && window.OvoLinks) {
            historySlice = await window.OvoLinks.history(chat, historySlice, apiConfig);
        }
        if (chatType === 'private' && window.OvoChatFiles) {
            historySlice = await window.OvoChatFiles.historyForRequest(chat, historySlice, { includeText: allowChatFiles && (!isBackground || serverSchedule) });
        }

        const historyAttachment = historyContext.finish(systemPrompt);
        systemPrompt = historyAttachment.content;
        if (provider === 'gemini') {
            const contents = serializeChatHistoryForGemini(chat, chatType, historySlice, apiConfig, replyOptions, latestTurnProtectionEnabled);
            if (historyAttachment.images.length) contents.unshift({ role: 'user', parts: historyAttachment.images.map(part => normalizeMultimodalPart(part, 'gemini')) });

            if (contents.length > 0 && contents[contents.length - 1].role === 'model' && !isBackground && !isCharBlockedMonologue) {
                contents.push({
                    role: 'user',
                    parts: [{ text: '[继续对话。]' }]
                });
            }

            if (isBackground) {
                contents.push({
                    role: 'user',
                    parts: [{ text: backgroundInstruction }]
                });
            }
            if (isCharBlockedMonologue) {
                contents.push({
                    role: 'user',
                    parts: [{ text: '[用户正在查看对话框，你可以主动说些什么。]' }]
                });
            }

            requestBody = {
                contents: contents,
                system_instruction: {parts: [{text: systemPrompt}]},
                generationConfig: {
                    temperature: db.apiSettings.temperature !== undefined ? db.apiSettings.temperature : 1.0
                }
            };
            
            // --- Gemini 联网搜索支持 ---
            if (!isBackground && !isSummary && chatType === 'private' && chat.webSearchEnabled) {
                let customPayload = null;
                if (chat.webSearchPayload && chat.webSearchPayload.trim()) {
                    try {
                        customPayload = JSON.parse(chat.webSearchPayload.trim());
                    } catch (e) {
                        console.error("解析自定义联网参数 JSON 失败:", e);
                    }
                }
                if (customPayload && typeof customPayload === 'object') {
                    Object.assign(requestBody, customPayload);
                } else {
                    requestBody.tools = [{ googleSearch: {} }];
                }
            }
        } else {
            let messages = [{role: 'system', content: systemPrompt}];
            if (historyAttachment.images.length) messages.push({ role: 'user', content: historyAttachment.images });
            
            messages.push(...serializeChatHistoryMessages(chat, chatType, historySlice, apiConfig, replyOptions, latestTurnProtectionEnabled));

            if (messages.length > 1 && messages[messages.length - 1].role === 'assistant' && !isBackground && !isCharBlockedMonologue) {
                messages.push({
                    role: 'user',
                    content: '[继续对话。]'
                });
            }

            // === 【第三步：处理后台通知与 CoT 序列】 ===
            
            // 1. 如果是后台消息，先插入系统通知（作为任务输入）
            if (isBackground) {
                messages.push({
                    role: 'user',
                    content: backgroundInstruction
                });
            }
            if (isCharBlockedMonologue) {
                messages.push({
                    role: 'user',
                    content: '[用户正在查看对话框，你可以主动说些什么。]'
                });
            }

            // 2. 插入 CoT 序列（无论前台后台，只要开启就插入）
            let cotEnabled = false;
            let activePresetId = 'default';
            
            // 检查是否处于线下模式节点
            let isOfflineNode = false;
            if (!tavernStory && chatType === 'private' && requestChat.activeNodeId && requestChat.nodes) {
                const activeNode = requestChat.nodes.find(n => n.id === requestChat.activeNodeId);
                if (activeNode) {
                    let baseMode = (activeNode.customConfig && activeNode.customConfig.baseMode) ? activeNode.customConfig.baseMode : 
                                   (activeNode.type === 'offline' || (activeNode.type === 'spinoff' && activeNode.spinoffMode === 'offline') ? 'offline' : 'online');
                    if (baseMode === 'offline') {
                        isOfflineNode = true;
                    }
                }
            }

            // 判断单人 CoT 设置
            let useCharCot = false;
            if (chatType === 'private' && chat.cotSettings && chat.cotSettings.enabled) {
                useCharCot = true;
            }

            if (isOfflineNode) {
                if (useCharCot) {
                    cotEnabled = chat.cotSettings.offlineEnabled;
                    activePresetId = chat.cotSettings.activeOfflinePresetId || 'default_offline';
                } else {
                    cotEnabled = db.cotSettings && db.cotSettings.offlineEnabled;
                    activePresetId = (db.cotSettings && db.cotSettings.activeOfflinePresetId) || 'default_offline';
                }
            } else {
                if (useCharCot) {
                    cotEnabled = chat.cotSettings.chatEnabled;
                    activePresetId = chat.cotSettings.activePresetId || 'default';
                } else {
                    cotEnabled = db.cotSettings && db.cotSettings.enabled;
                    activePresetId = (db.cotSettings && db.cotSettings.activePresetId) || 'default';
                }
            }
            
            const cotPolicyMode = isOfflineNode ? 'offline' : 'chat';
            const hasExplicitCotPolicy = !!db.cotSettings?.modePolicies?.[cotPolicyMode]?.runMode;
            if (cotEnabled && !hasExplicitCotPolicy) {
                const preset = (db.cotPresets || []).find(p => p.id === activePresetId);
                const cotInstruction = getCotPresetInstruction(preset);

                if (cotInstruction) {
                    messages.push({ role: 'system', content: cotInstruction });
                }

                if (cotInstruction && preset.source !== 'sillytavern') {
                    // 2. 插入触发器
                    messages.push({
                        role: 'user',
                        content: '[incipere]'
                    });

                    // 3. 插入 Prefill (预填/强塞)
                    const quickReply = db.apiSettings && db.apiSettings.quickReplyEnabled;
                    messages.push(buildCotReplyPrefill(quickReply));
                }
            }

        if (typeof applyConfiguredCotPolicy === 'function') {
            const configured = await applyConfiguredCotPolicy(messages, {
                mode: isOfflineNode ? 'offline' : 'chat', provider, model, nodeId: apiConfig._nodeId || '',
                presetId: activePresetId, cotEnabled, quickReply: !!db.apiSettings?.quickReplyEnabled,
                scope: isBackground ? 'background' : (chatType === 'group' ? 'group' : 'chat')
            });
            messages = configured.messages;
            var activeCotRuntime = configured;
            chat._cotDisplayMode = configured.displayMode || '';
            chat._cotTagStart = configured.tagMode === 'on' ? configured.tagStart : '';
            chat._cotTagEnd = configured.tagMode === 'on' ? configured.tagEnd : '';
        }
        if (latestTurnProtectionEnabled && latestTurnIds.length) {
            const protectedTurn = protectLatestConversationTurn(messages, latestTurnIds);
            messages = protectedTurn.messages;
            if (protectedTurn.protectedCount !== latestTurnIds.length) throw new Error('最新轮次保护失败：当前用户消息在请求组装阶段缺失');
        }
        const outgoingMessages = normalizeMessagesForProvider(messages, provider);
        requestBody = {
            model: model, 
            messages: outgoingMessages, 
            stream: streamEnabled,
            temperature: db.apiSettings.temperature !== undefined ? db.apiSettings.temperature : 1.0
        };
        if (activeCotRuntime?.nativeThinking) requestBody.__ovoThinking = activeCotRuntime.nativeThinking;
        
        // --- 联网搜索支持 (仅为主聊天 API 请求启用) ---
        if (!isBackground && !isSummary && chatType === 'private' && chat.webSearchEnabled) {
            let customPayload = null;
            if (chat.webSearchPayload && chat.webSearchPayload.trim()) {
                try {
                    customPayload = JSON.parse(chat.webSearchPayload.trim());
                } catch (e) {
                    console.error("解析自定义联网参数 JSON 失败:", e);
                }
            }

            if (customPayload && typeof customPayload === 'object') {
                // 如果用户提供了自定义参数，将其合并进 requestBody
                Object.assign(requestBody, customPayload);
            } else {
                // 如果没有自定义参数，使用原生兼容方案
                if (provider === 'gemini') {
                    requestBody.tools = [{ googleSearch: {} }];
                } else {
                    requestBody.tools = [{ type: 'web_search' }];
                }
            }
        }
        }
        if (provider === 'gemini' && db.cotSettings) {
            let geminiCotMode = 'chat';
            if (chatType === 'private' && requestChat.activeNodeId && requestChat.nodes) {
                const activeNode = requestChat.nodes.find(node => node.id === requestChat.activeNodeId);
                const baseMode = activeNode?.customConfig?.baseMode || (activeNode?.type === 'offline' || (activeNode?.type === 'spinoff' && activeNode?.spinoffMode === 'offline') ? 'offline' : 'online');
                if (baseMode === 'offline') geminiCotMode = 'offline';
            }
            const geminiPolicy = db.cotSettings.modePolicies?.[geminiCotMode];
            const charCot = chatType === 'private' && chat.cotSettings?.enabled ? chat.cotSettings : null;
            const offline = geminiCotMode === 'offline';
            const geminiCotEnabled = offline ? (charCot ? charCot.offlineEnabled : db.cotSettings.offlineEnabled) : (charCot ? charCot.chatEnabled : db.cotSettings.enabled);
            const presetId = offline
                ? charCot?.activeOfflinePresetId || db.cotSettings.activeOfflinePresetId || 'default_offline'
                : charCot?.activePresetId || db.cotSettings.activePresetId || 'default';
            if (geminiPolicy?.runMode) {
                const systemText = requestBody.system_instruction?.parts?.map(part => part.text || '').join('\n') || requestBody.systemInstruction?.parts?.map(part => part.text || '').join('\n') || '';
                const pseudoMessages = systemText ? [{ role: 'system', content: systemText }] : [];
                (requestBody.contents || []).forEach(content => {
                    pseudoMessages.push({ role: content.role === 'model' ? 'assistant' : 'user', ...(content.__ovoMessageId ? { __ovoMessageId: content.__ovoMessageId } : {}), content: (content.parts || []).map(part => {
                        if (part.text !== undefined) return { type: 'text', text: part.text };
                        const inline = part.inline_data || part.inlineData;
                        if (inline) return { type: 'image_url', image_url: { url: `data:${inline.mime_type || inline.mimeType};base64,${inline.data}` } };
                        if (part.fileData?.fileUri) return { type: 'image_url', image_url: { url: part.fileData.fileUri } };
                        return { type: 'text', text: '' };
                    }) });
                });
                activeCotRuntime = await applyConfiguredCotPolicy(pseudoMessages, { mode: geminiCotMode, scope: isBackground ? 'background' : (chatType === 'group' ? 'group' : 'chat'), provider, model, nodeId: apiConfig._nodeId || '', presetId, cotEnabled: geminiCotEnabled, quickReply: !!db.apiSettings?.quickReplyEnabled });
                if (latestTurnProtectionEnabled && latestTurnIds.length) {
                    const protectedTurn = protectLatestConversationTurn(activeCotRuntime.messages, latestTurnIds);
                    activeCotRuntime.messages = protectedTurn.messages;
                    if (protectedTurn.protectedCount !== latestTurnIds.length) throw new Error('最新轮次保护失败：Gemini 请求组装阶段缺少当前用户消息');
                }
                chat._cotDisplayMode = activeCotRuntime.displayMode || '';
                chat._cotTagStart = activeCotRuntime.tagMode === 'on' ? activeCotRuntime.tagStart : '';
                chat._cotTagEnd = activeCotRuntime.tagMode === 'on' ? activeCotRuntime.tagEnd : '';
                const converted = toGeminiContents(activeCotRuntime.messages);
                requestBody.contents = converted.contents;
                if (converted.systemInstruction) requestBody.systemInstruction = converted.systemInstruction;
                delete requestBody.system_instruction;
                if (activeCotRuntime.nativeThinking) requestBody.__ovoThinking = activeCotRuntime.nativeThinking;
            } else if (geminiCotEnabled) {
                const preset = (db.cotPresets || []).find(entry => entry.id === presetId);
                const instruction = preset?.source === 'sillytavern' ? getCotPresetInstruction(preset) : '';
                if (instruction) {
                    const system = requestBody.systemInstruction || requestBody.system_instruction;
                    const parts = Array.isArray(system?.parts) ? system.parts : [{ text: systemPrompt }];
                    requestBody.systemInstruction = { parts: [...parts, { text: instruction }] };
                    delete requestBody.system_instruction;
                }
            }
        }
        if (replyTask) {
            replyTask.state = replyOptions.recoveryTaskId ? 'recovering' : 'requesting';
            replyTask.provider = provider;
            replyTask.model = model;
            replyTask.streamEnabled = !!streamEnabled;
            await window.ReplyResilience.flush(replyTask);
        }
        // 网页直连的手动回复和重回可以一直等，仍可点“暂停调用”结束。
        if (!manual || serverHandoff) startReplyWatchdog();
        let backgroundTools;
        if (!isBackground && !isSummary && window.McpChatOrchestrator && window.mcpManager) {
            const mcpHistory = chatViewScope ? historySlice : chat.history || [];
            const latestMcpUserMessage = mcpHistory.findLast(message => message && message.role === 'user' && !message.excludeFromContext);
            const mcpCatalog = window.McpChatOrchestrator.createCatalog(chat, latestMcpUserMessage);
            if (mcpCatalog.length && serverHandoff) {
                const mcpSettings = window.mcpManager.getChatSettings(chat);
                backgroundTools = {
                    sourceMessageId: latestMcpUserMessage?.id,
                    maxCalls: mcpSettings.maxCallsPerTurn,
                    maxResultLength: window.mcpManager.getSettings().maxResultLength,
                    showCards: mcpSettings.showActivityCards !== false && window.mcpManager.getSettings().showChatCards !== false,
                    tools: mcpCatalog.map(tool => ({
                        definition: window.McpChatOrchestrator.toFunctionDefinitions([tool])[0].function,
                        connectionId: tool.connectionId, connectionName: tool.connectionName, toolName: tool.toolName,
                        title: tool.title, actorId: tool.actorId, required: Boolean(tool.required || tool.permissionSettings?.mode === 'required'),
                        remote: window.mcpManager.backgroundConnection(tool)
                    }))
                };
            } else if (mcpCatalog.length) {
                const signal = requestAbortController ? requestAbortController.signal : undefined;
                const initialMessages = provider === 'gemini' ? [...(requestBody.contents || [])] : [...(requestBody.messages || [])];
                if (latestTurnProtectionEnabled && latestTurnIds.length) {
                    const check = validateAndStripLatestTurnProtection(
                        provider === 'gemini' ? { contents: initialMessages } : { messages: initialMessages },
                        provider === 'gemini' ? 'gemini' : 'openai_chat',
                        latestTurnIds
                    );
                    recordLatestTurnProtectionCheck(check);
                    if (!check.valid) throw new Error('最新轮次保护校验失败：MCP 请求未以本轮用户消息作为对话触发点');
                }
                const sendToolAwareRequest = async input => {
                    let toolRequestBody;
                    let toolEndpoint;
                    if (provider === 'gemini') {
                        const contents = input.messages.map(message => {
                            if (message && Array.isArray(message.parts)) return message;
                            if (message && message.role === 'tool') {
                                let responseValue;
                                try { responseValue = JSON.parse(message.content || '{}'); } catch (error) { responseValue = { result: String(message.content || '') }; }
                                return { role: 'user', parts: [{ functionResponse: { name: message.name, response: responseValue } }] };
                            }
                            return { role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '') }] };
                        });
                        const functionDeclarations = (input.tools || []).map(tool => tool.function).filter(Boolean).map(fn => ({ name: fn.name, description: fn.description, parameters: fn.parameters }));
                        const nativeTools = (requestBody.tools || []).filter(tool => !tool.functionDeclarations);
                        toolRequestBody = {
                            ...requestBody,
                            contents,
                            tools: functionDeclarations.length ? [...nativeTools, { functionDeclarations }] : nativeTools,
                            generationConfig: { ...(requestBody.generationConfig || {}) },
                            ...(input.requireTool && functionDeclarations.length ? { toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: functionDeclarations.map(item => item.name) } } } : {})
                        };
                        toolEndpoint = `${url}/v1beta/models/${model}:generateContent?key=${getRandomValue(key)}`;
                    } else {
                        toolRequestBody = {
                            ...requestBody,
                            messages: input.messages,
                            stream: false,
                            ...(input.tools && input.tools.length ? { tools: input.tools, tool_choice: input.forceFinal ? 'none' : input.requireTool ? 'required' : 'auto' } : { tools: undefined, tool_choice: undefined })
                        };
                        toolEndpoint = `${url}/v1/chat/completions`;
                    }
                    const toolProtocol = provider === 'gemini' ? 'gemini' : 'openai_chat';
                    const prepareToolRequest = mode => {
                        const { __ovoThinking: thinking, ...body } = applyOutboundHistoryImagePolicy(toolRequestBody, apiConfig);
                        if (body.generationConfig) body.generationConfig = { ...body.generationConfig };
                        const prefill = resolveReplyPrefill(body, toolProtocol, model, mode, activeCotRuntime?.simulatedPrefillContent);
                        applyReplyThinkingConfig(body, toolProtocol, model, thinking, prefill);
                        return { body, prefill };
                    };
                    let toolTokenRecord, toolAttempt = 0;
                    const sendToolRequest = async ({ body }) => {
                        toolTokenRecord = typeof recordChatTokenRequest === 'function' ? recordChatTokenRequest(chat, chatType, body, apiConfig, { history: historySlice, systemPrompt, scope: 'tools', roundId: replyTask?.id || '' }) : null;
                        try {
                            const response = await postReply(toolEndpoint, provider === 'gemini'
                                ? { 'Content-Type': 'application/json' }
                                : { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body,
                                    input.forceFinal ? '工具执行后生成最终回复' : '判断并调用工具', toolAttempt++ ? '工具回合预填不兼容' : '');
                            if (toolTokenRecord) toolTokenRecord.status = response.ok ? 'responded' : 'failed';
                            return response;
                        } catch (error) { if (toolTokenRecord) toolTokenRecord.status = 'failed'; throw error; }
                    };
                    const toolRequest = prepareToolRequest();
                    const toolResponse = manual ? await sendToolRequest(toolRequest)
                        : await sendWithReplyPrefillRetry(toolRequest, sendToolRequest, prepareToolRequest, activeCotRuntime);
                    if (toolTokenRecord) toolTokenRecord.status = toolResponse.ok ? 'responded' : 'failed';
                    touchReplyProgress();
                    if (!toolResponse.ok) throw new Error(`MCP 工具回合 API 错误：${toolResponse.status} ${(await toolResponse.text()).slice(0, 300)}`);
                    const payload = await toolResponse.json();
                    if (toolTokenRecord && typeof captureChatTokenUsage === 'function') captureChatTokenUsage(chat, payload, toolTokenRecord);
                    touchReplyProgress();
                    if (provider === 'gemini') {
                        const assistantMessage = payload.candidates?.[0]?.content || { role: 'model', parts: [] };
                        const parts = assistantMessage.parts || [];
                        return {
                            text: parts.filter(part => part && part.text).map(part => part.text).join(''),
                            assistantMessage,
                            toolCalls: parts.filter(part => part && part.functionCall).map((part, index) => ({ id: `gemini_${Date.now()}_${index}`, name: part.functionCall.name, arguments: part.functionCall.args || {} }))
                        };
                    }
                    const assistantMessage = payload.choices?.[0]?.message || {};
                    return {
                        text: typeof assistantMessage.content === 'string' ? assistantMessage.content : '',
                        assistantMessage,
                        toolCalls: (assistantMessage.tool_calls || []).map(call => ({ id: call.id, name: call.function && call.function.name, arguments: call.function && call.function.arguments }))
                    };
                };
                const mcpResponse = await window.McpChatOrchestrator.run({ chat, inspectOp, messages: initialMessages, signal, send: sendToolAwareRequest });
                if (replyTask) window.ReplyResilience.checkpoint(replyTask, mcpResponse || '', '', { state: 'finalizing' });
                await finalizeReply(mcpResponse || '');
                return true;
            }
        }
        console.log('[DEBUG] AutoReply Request:', provider, model,
            'messages:', (requestBody.contents || requestBody.messages || []).length);
        let endpoint = (provider === 'gemini') ? `${url}/v1beta/models/${model}:streamGenerateContent?key=${getRandomValue(key)}` : `${url}/v1/chat/completions`;
        let headers = (provider === 'gemini') ? {'Content-Type': 'application/json'} : {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`
        };
        requestBody.__ovoOutboundHistoryImages = true;
        // prepareAiProviderRequest 自己复制请求体；保留原对象供重试，避免额外序列化图片。
        const unpreparedRequestBody = requestBody;
        const preparedRequest = prepareAiProviderRequest(apiConfig, requestBody, headers, endpoint, streamEnabled);
        requestBody = preparedRequest.body; headers = preparedRequest.headers; endpoint = preparedRequest.endpoint; provider = preparedRequest.provider;
        if (latestTurnProtectionEnabled && latestTurnIds.length) {
            const check = validateAndStripLatestTurnProtection(requestBody, preparedRequest.protocol, latestTurnIds);
            stripLatestTurnProtectionMetadata(unpreparedRequestBody);
            recordLatestTurnProtectionCheck(check);
            if (!check.valid) throw new Error('最新轮次保护校验失败：最终请求未以本轮用户消息作为对话触发点');
        }
        if (serverHandoff || serverSchedule) {
            const replyIdentity = apiConfig._roleBinding && window.RoleApiBindings ? window.RoleApiBindings.describe(apiConfig) : undefined;
            let preparedBytes;
            const alternates = !manual && !backgroundTools && typeof getApiFallbackConfigsForFeature === 'function'
                ? getApiFallbackConfigsForFeature(bindingFeature, apiConfig._nodeId || '', apiConfig).slice(0, 3).flatMap(config => {
                    try {
                        const stream = config.streamEnabled ?? streamEnabled;
                        const request = prepareAiProviderRequest(config, unpreparedRequestBody,
                            getApiConfigHeaders(config), getApiConfigEndpoint(config, stream), stream);
                        const encoder = new TextEncoder();
                        preparedBytes ??= encoder.encode(JSON.stringify(preparedRequest)).byteLength;
                        const bytes = encoder.encode(JSON.stringify(request)).byteLength;
                        if (preparedBytes + bytes > 4 * 1024 * 1024 - 2048) return [];
                        preparedBytes += bytes;
                        return [{ request, identity: config._roleBinding && window.RoleApiBindings
                            ? { ...window.RoleApiBindings.describe(config), fallback: true } : undefined }];
                    } catch (_) { return []; }
                }) : [];
            const features = {
                ...(allowChatFiles && { allowChatFiles: true }),
                stickerRound: window.RoleStickerCollection?.snapshotRound(replyOptions.roleStickerRound),
                reactionIds,
                locationActor: replyOptions.allowRealLocationLookup ? chat.realName : undefined,
                reminderContext: !isCharBlockedMonologue && chat.charReminderEnabled === true
                    ? { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, showMessage: chat.showReminderMsg !== false } : undefined,
                backgroundTools, replyIdentity, requestScope, alternates, ...(isCharBlockedMonologue && { characterMonologue: true })
            };
            if (serverHandoff) {
                const diagnostics = { history: historySlice, systemPrompt, scope: requestScope, settings: apiConfig, chatViewScope };
                return await window.OvoServerBackground.queuePrepared(chat, preparedRequest, requestAbortController?.signal, features, diagnostics);
            }
            return { ...preparedRequest, features, trigger: backgroundInstruction };
        }
        if (replyOptions.prepareOnly) return { ...preparedRequest, trigger: backgroundInstruction };
        const sendPrepared = async (targetEndpoint, targetHeaders, targetBody, tokenSettings = apiConfig, retry = '') => {
            const tokenRecord = typeof recordChatTokenRequest === 'function' ? recordChatTokenRequest(chat, chatType, targetBody, tokenSettings, {
                history: historySlice, systemPrompt, scope: requestScope, memberId: replyOptions.member?.id || '', roundId: replyTask?.id || ''
            }) : null;
            try {
                const preparedResponse = await postReply(targetEndpoint, targetHeaders, targetBody, '', retry || (tokenSettings !== apiConfig ? '原接口失败，切换备用接口' : ''));
                if (tokenRecord) { tokenRecord.status = preparedResponse.ok ? 'responded' : 'failed'; preparedResponse._ovoTokenRecord = tokenRecord; }
                touchReplyProgress();
                return preparedResponse;
            } catch (error) { if (tokenRecord) tokenRecord.status = 'failed'; throw error; }
        };
        const sendCandidate = (prepared, settings, stream) => manual
            ? sendManualReplyWithRetry(
                reason => sendPrepared(prepared.endpoint, prepared.headers, prepared.body, settings, reason),
                !serverHandoff && chatType === 'private' ? chat.replyRetry : null, requestAbortController.signal,
                indicator => {
                    const active = foregroundChatReplies.get(replyKey);
                    if (active?.controller !== requestAbortController) return;
                    active.indicator = indicator;
                    syncChatReplyControls(chatId, chatType);
                })
            : sendWithReplyPrefillRetry(prepared,
                next => sendPrepared(next.endpoint, next.headers, next.body, settings, next !== prepared ? '模型不支持预填，调整后重试' : ''),
                mode => prepareAiProviderRequest(settings, unpreparedRequestBody, prepared.headers, prepared.endpoint, stream,
                    { mode, simulatedText: activeCotRuntime?.simulatedPrefillContent }),
                activeCotRuntime, !isBackground && !isSummary);
        let response;
        const triedRoleFallbacks = new Set();
        try { response = await sendCandidate(preparedRequest, apiConfig, streamEnabled); }
        catch (error) {
            if (manual || !apiConfig._roleBinding || requestAbortController?.signal.aborted) throw error;
            let lastError = error;
            for (const fallbackConfig of getApiFallbackConfigsForFeature(apiFeature, apiConfig._nodeId || '', apiConfig)) {
                triedRoleFallbacks.add(fallbackConfig._nodeId || 'system');
                try {
                    const fallbackStream = fallbackConfig.streamEnabled ?? streamEnabled;
                    const next = prepareAiProviderRequest(fallbackConfig, unpreparedRequestBody, getApiConfigHeaders(fallbackConfig), getApiConfigEndpoint(fallbackConfig, fallbackStream), fallbackStream);
                    response = await sendCandidate(next, fallbackConfig, fallbackStream);
                    if (response.ok) { streamEnabled = fallbackStream; provider = next.provider; apiConfig = { ...fallbackConfig, _roleBinding: { ...fallbackConfig._roleBinding, usedFallback: true } }; break; }
                } catch (fallbackError) { lastError = fallbackError; if (requestAbortController?.signal.aborted) throw fallbackError; }
            }
            if (!response) throw lastError;
        }
        if (!response.ok) {
            const firstErrorText = await response.text();
            if (!manual) {
                const fallbacks = typeof getApiFallbackConfigsForFeature === 'function' ? getApiFallbackConfigsForFeature(apiFeature, apiConfig._nodeId || '', apiConfig) : [];
                for (const fallbackConfig of fallbacks) {
                    if (triedRoleFallbacks.has(fallbackConfig._nodeId || 'system')) continue;
                    try {
                        const fallbackStream = apiConfig._roleBinding ? fallbackConfig.streamEnabled ?? streamEnabled : streamEnabled;
                        const fallbackEndpoint = getApiConfigEndpoint(fallbackConfig, fallbackStream);
                        const fallbackHeaders = getApiConfigHeaders(fallbackConfig);
                        const fallbackPrepared = prepareAiProviderRequest(fallbackConfig, unpreparedRequestBody, fallbackHeaders, fallbackEndpoint, fallbackStream);
                        response = await sendCandidate(fallbackPrepared, fallbackConfig, fallbackStream);
                        if (response.ok) { streamEnabled = fallbackStream; provider = fallbackPrepared.provider; apiConfig = { ...fallbackConfig, _roleBinding: fallbackConfig._roleBinding ? { ...fallbackConfig._roleBinding, usedFallback: true } : undefined }; break; }
                    } catch (fallbackError) { if (!apiConfig._roleBinding || requestAbortController?.signal.aborted) throw fallbackError; }
                }
            }
            if (!response.ok) {
                const errorText = response.bodyUsed ? firstErrorText : await response.text();
                const error = new Error(`API Error: ${response.status} ${errorText}`);
                error.response = response;
                throw error;
            }
        }
        
        if (streamEnabled) {
            const streamedResponse = await processStream(response, chat, provider, chatId, chatType, isBackground, isCharBlockedMonologue, replyTask, requestAbortController ? requestAbortController.signal : null, touchReplyProgress, requestChat);
            await finalizeReply(streamedResponse);
        } else {
            let result;
            try {
                result = await response.json();
                touchReplyProgress();
                if (typeof captureChatTokenUsage === 'function') captureChatTokenUsage(chat, result, response._ovoTokenRecord);
                console.log('【API完整响应数据】:', result);
            } catch (e) {
                const text = await response.text();
                console.error("Failed to parse JSON:", text);
                throw new Error(`API返回了非JSON格式数据 (可能是网页HTML)。请检查API地址是否正确。原始内容开头: ${text.substring(0, 50)}...`);
            }

            let fullResponse = "";
            const extracted = extractAiProviderResponse(result, provider);
            fullResponse = extracted.content;
            
            // === 【补丁：把被吃掉的开头补回来】 ===
            // 仅在 CoT 开启且检测到闭合标签时补全
            let isOfflineNode = false;
            if (chatType === 'private' && requestChat.activeNodeId && requestChat.nodes) {
                const activeNode = requestChat.nodes.find(n => n.id === requestChat.activeNodeId);
                if (activeNode) {
                    let baseMode = (activeNode.customConfig && activeNode.customConfig.baseMode) ? activeNode.customConfig.baseMode : 
                                   (activeNode.type === 'offline' || (activeNode.type === 'spinoff' && activeNode.spinoffMode === 'offline') ? 'offline' : 'online');
                    if (baseMode === 'offline') {
                        isOfflineNode = true;
                    }
                }
            }
            
            let useCharCot = false;
            if (chatType === 'private' && chat.cotSettings && chat.cotSettings.enabled) {
                useCharCot = true;
            }
            
            let cotEnabled = false;
            if (isOfflineNode) {
                cotEnabled = useCharCot ? chat.cotSettings.offlineEnabled : (db.cotSettings && db.cotSettings.offlineEnabled);
            } else {
                cotEnabled = useCharCot ? chat.cotSettings.chatEnabled : (db.cotSettings && db.cotSettings.enabled);
            }
            // 【修改】去掉了 !isBackground，确保后台模式也能正确补全标签
            fullResponse = restoreMissingThinkingStart(fullResponse, cotEnabled, chat);
            if (extracted.reasoning) {
                chat._lastNativeReasoning = extracted.reasoning;
                fullResponse = `<thinking>${extracted.reasoning}</thinking>\n${fullResponse}`;
            }
            // ===================================
            
            
            if (replyTask) window.ReplyResilience.checkpoint(replyTask, fullResponse, extracted.reasoning || '', { state: 'finalizing' });
            await finalizeReply(fullResponse);
        }

        return true;

    } catch (error) {
        if (replyOptions.prepareOnly) { replyOptions.onError?.(error); return false; }
        if (replyOptions.memberTask) replyOptions.onError?.(error);
        if (replyTask && window.ReplyResilience) {
            try {
                await window.ReplyResilience.fail(
                    replyTask,
                    error,
                    error.name === 'AbortError' || error.name === 'FollowUpCancelledError'
                );
            } catch (_) { /* preserve original error handling */ }
        }
        if (replyOptions.memberTask) {
            // Group orchestration owns per-member feedback and foreground controls.
        } else if (error.name === 'StorageWriteError') {
            // 保存入口已统一提示；保留恢复任务和页面回复，避免再弹 API 错误。
            console.error('Reply persistence failed:', error);
        } else if (error.name === 'AbortError') {
            if (serverHandoff) window.OvoServerBackground.feedback('调用已停止', '本次请求已停止。', error);
            else if (!isBackground && isCurrentReplyChat(chatId, chatType) && typeof showToast === 'function') showToast('已暂停调用');
        } else if (manual && error.name === 'ReplyRedirectError') {
            showToast(error.message);
        } else if (manual && requestSent && (!error.response || error.response.status >= 500 || error.response.status === 408)) {
            console.error('Manual reply did not finish:', error);
            showToast('本次未取得可用回复，重新请求可能再次计费。');
        } else if (error.name === 'TimeoutError') {
            if (serverHandoff) window.OvoServerBackground.feedback('服务器未接单', '后台请求等待超时，请重试。', error);
            else if (!isBackground && typeof showToast === 'function') showToast(error.message || '回复等待超时，请重试');
            else console.error('Background Auto-Reply Timeout:', error);
        } else if (error.name !== 'FollowUpCancelledError') {
            if (serverHandoff) window.OvoServerBackground.feedback('服务器未接单', window.OvoServerBackground.explain(error), error);
            else if (!isBackground) showApiError(error);
            else console.error("Background Auto-Reply Error:", error);
        }
        return false;
    } finally {
        if (replyOptions.signal) replyOptions.signal.removeEventListener('abort', abortMemberRequest);
        stopReplyWatchdog();
        if (replyTask && window.ReplyResilience) {
            try { await window.ReplyResilience.flush(replyTask); } catch (_) { /* best effort lifecycle checkpoint */ }
        }
        if (foregroundChatReplies.get(replyKey)?.controller === requestAbortController) {
            foregroundChatReplies.delete(replyKey);
            syncChatReplyControls(chatId, chatType, requestAbortController);
        }
    }
}

async function processStream(response, chat, apiType, targetChatId, targetChatType, isBackground = false, isCharBlockedMonologue = false, replyTask = null, signal = null, onProgress = null, requestChat = chat) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let fullResponse = "", fullReasoning = "", accumulatedChunk = "";
    const tokenRecord = response._ovoTokenRecord || null;
    let streamFinished = false;
    const processSseBlock = block => {
        const data = block.split(/\r?\n/)
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).replace(/^ /, ''))
            .join('\n');
        if (!data) return false;
        if (data.trim() === '[DONE]') return true;
        try {
            const parsed = JSON.parse(data);
            if (typeof captureChatTokenUsage === 'function') captureChatTokenUsage(chat, parsed, tokenRecord);
            const extracted = extractAiProviderResponse(parsed, apiType, true);
            fullResponse += extracted.content;
            fullReasoning += extracted.reasoning || '';
        } catch (error) {
            console.warn('[ReplyStream] ignored malformed SSE event:', error);
        }
        return false;
    };
    const abortStream = () => {
        void reader.cancel(signal && signal.reason ? signal.reason : undefined).catch(() => {});
    };
    if (signal) {
        if (signal.aborted) abortStream();
        else signal.addEventListener('abort', abortStream, { once: true });
    }
    try {
        for (; ;) {
            const {done, value} = await reader.read();
            if (done) break;
            if (typeof onProgress === 'function') onProgress();
            accumulatedChunk += decoder.decode(value, {stream: true});
            if (apiType !== "gemini") {
                const parts = accumulatedChunk.split(/\r?\n\r?\n/);
                accumulatedChunk = parts.pop();
                for (const part of parts) {
                    if (processSseBlock(part)) {
                        streamFinished = true;
                        break;
                    }
                }
                if (streamFinished) {
                    await reader.cancel().catch(() => {});
                    break;
                }
            }
            if (replyTask && window.ReplyResilience) {
                window.ReplyResilience.checkpoint(replyTask, fullResponse, fullReasoning, {
                    transportBytes: (replyTask.transportBytes || 0) + (value ? value.byteLength : 0)
                });
            }
        }
    } finally {
        if (signal) signal.removeEventListener('abort', abortStream);
    }
    if (signal && signal.aborted) {
        throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
    }
    accumulatedChunk += decoder.decode();
    if (apiType !== "gemini" && accumulatedChunk.trim() && !streamFinished) {
        streamFinished = processSseBlock(accumulatedChunk);
        if (streamFinished) {
            await reader.cancel().catch(() => {});
        }
    }
    if (apiType === "gemini") {
        try {
            const parsedStream = JSON.parse(accumulatedChunk);
            fullResponse = parsedStream.map(item => {
                if (typeof captureChatTokenUsage === 'function') captureChatTokenUsage(chat, item, tokenRecord);
                const extracted = extractAiProviderResponse(item, apiType, true);
                fullReasoning += extracted.reasoning || '';
                return extracted.content;
            }).join('');
        } catch (e) {
            console.error("Error parsing Gemini stream:", e, "Chunk:", accumulatedChunk);
            if (!isBackground) showToast("解析Gemini响应失败");
            throw e;
        }
    }
    if (replyTask && window.ReplyResilience) window.ReplyResilience.checkpoint(replyTask, fullResponse, fullReasoning);
    // === 【补丁：补全流式输出时丢失的开头标签】 ===
    // 无论前台后台，只要是CoT开启且被预填吃掉了开头，都要补回来
    let isOfflineNode = false;
    if (targetChatType === 'private' && requestChat.activeNodeId && requestChat.nodes) {
        const activeNode = requestChat.nodes.find(n => n.id === requestChat.activeNodeId);
        if (activeNode) {
            let baseMode = (activeNode.customConfig && activeNode.customConfig.baseMode) ? activeNode.customConfig.baseMode : 
                           (activeNode.type === 'offline' || (activeNode.type === 'spinoff' && activeNode.spinoffMode === 'offline') ? 'offline' : 'online');
            if (baseMode === 'offline') {
                isOfflineNode = true;
            }
        }
    }
    
    let useCharCot = false;
    if (targetChatType === 'private' && chat.cotSettings && chat.cotSettings.enabled) {
        useCharCot = true;
    }
    
    let cotEnabled = false;
    if (isOfflineNode) {
        cotEnabled = useCharCot ? chat.cotSettings.offlineEnabled : (db.cotSettings && db.cotSettings.offlineEnabled);
    } else {
        cotEnabled = useCharCot ? chat.cotSettings.chatEnabled : (db.cotSettings && db.cotSettings.enabled);
    }
    // 【修改】去掉了 !isBackground，确保后台模式也能正确补全标签
    fullResponse = restoreMissingThinkingStart(fullResponse, cotEnabled, chat);
    if (fullReasoning) {
        chat._lastNativeReasoning = fullReasoning;
        fullResponse = `<thinking>${fullReasoning}</thinking>\n${fullResponse}`;
    }

    // ===================
    return fullResponse;
}

/** 返回该角色在手机掌控下可见的角色与群聊（未开启角色过滤则返回全部，开启则只返回指定的角色及所在群聊） */
