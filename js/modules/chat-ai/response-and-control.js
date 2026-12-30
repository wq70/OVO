function getPhoneControlVisibleChats(controllingChar) {
    if (!controllingChar.phoneControlCharFilterEnabled || !controllingChar.phoneControlVisibleCharIds || controllingChar.phoneControlVisibleCharIds.length === 0) {
        return {
            characters: (db.characters || []).filter(c => c.id !== controllingChar.id),
            groups: db.groups || []
        };
    }
    const visibleIds = controllingChar.phoneControlVisibleCharIds;
    const characters = (db.characters || []).filter(c => {
        if (c.id === controllingChar.id) return false;
        if (visibleIds.includes(c.id)) return true;
        return false;
    });
    
    // 群聊如果包含任意一个可见角色，则也视为可见
    const groups = (db.groups || []).filter(g => {
        if (!g.members || g.members.length === 0) return false;
        // 群聊成员里有没有在可见角色列表中的
        return g.members.some(m => visibleIds.includes(m.originalCharId));
    });
    return { characters, groups };
}

/** 解析并执行 [phone-control:action|key:value...] 指令，返回清理后的文本与是否执行过指令 */
function executePhoneControlCommands(text, controllingChar) {
    if (!text || !controllingChar || !controllingChar.phoneControlEnabled) return { cleaned: text, executed: false };
    const regex = /\[phone-control:([^\|\]]+)(?:\|([^\]]*))?\]/g;
    let match;
    const toRemove = [];
    let executed = false;
    while ((match = regex.exec(text)) !== null) {
        const action = (match[1] || '').trim().toLowerCase();
        const paramStr = (match[2] || '').trim();
        const params = {};
        paramStr.split(/\|/).forEach(p => {
            const colon = p.indexOf(':');
            if (colon > 0) {
                const k = p.slice(0, colon).trim().toLowerCase();
                const v = p.slice(colon + 1).trim();
                params[k] = v;
            }
        });
        const targetName = (params.target || '').trim().replace(/^["'\s]+|["'\s]+$/g, '');
        const limit = Math.min(100, Math.max(5, parseInt(controllingChar.phoneControlViewLimit, 10) || 10));

        const pushHistory = (type, actionName, target, detail) => {
            if (!Array.isArray(controllingChar.phoneControlHistory)) controllingChar.phoneControlHistory = [];
            controllingChar.phoneControlHistory.push({ type, action: actionName, target: target || undefined, detail: detail || undefined, timestamp: Date.now() });
            if (typeof saveCharacter === 'function') saveCharacter(controllingChar.id);
            executed = true;
        };

        const { characters: visibleChars, groups: visibleGroups } = getPhoneControlVisibleChats(controllingChar);
        const findTargetChat = () => {
            const c = visibleChars.find(x => x.remarkName === targetName || x.realName === targetName);
            if (c) return { chat: c, chatId: c.id, chatType: 'private', name: c.remarkName || c.realName };
            const g = visibleGroups.find(x => x.name === targetName);
            if (g) return { chat: g, chatId: g.id, chatType: 'group', name: g.name };
            return null;
        };

        if (action === 'view-chat-list') {
            const pad = (n) => (n < 10 ? '0' + n : '' + n);
            const others = visibleChars;
            const groupList = visibleGroups;
            const chatItems = [
                ...others.map(c => ({ name: c.remarkName || c.realName || '未知', type: 'private', lastMsg: (c.history && c.history.length) ? c.history[c.history.length - 1] : null })),
                ...groupList.map(g => ({ name: g.name || '群聊', type: 'group', lastMsg: (g.history && g.history.length) ? g.history[g.history.length - 1] : null }))
            ].sort((a, b) => (b.lastMsg ? b.lastMsg.timestamp : 0) - (a.lastMsg ? a.lastMsg.timestamp : 0));
            let listText = '【用户聊天列表概览】\n';
            if (chatItems.length === 0) listText += '（暂无其他聊天）\n';
            else {
                chatItems.slice(0, 30).forEach(item => {
                    let preview = '…';
                    if (item.lastMsg) {
                        const raw = (item.lastMsg.content || '').trim();
                        const plain = raw.replace(/^\[.*?：([\s\S]*)\]$/, '$1').replace(/\[.*?\]/g, '').trim();
                        preview = plain.length > 25 ? plain.slice(0, 25) + '…' : plain || '…';
                    }
                    const t = window.OvoChatTime?.enabled(controllingChar) !== false && item.lastMsg?.timestamp ? new Date(item.lastMsg.timestamp) : null;
                    const timeStr = t ? `${pad(t.getMonth() + 1)}/${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}` : '';
                    listText += `- ${item.name}（${item.type === 'group' ? '群聊' : '私聊'}）：${preview} ${timeStr}\n`;
                });
            }
            controllingChar.phoneControlLastViewChatListResult = listText;
            pushHistory('view', 'view-chat-list', '', '聊天列表');
            toRemove.push(match[0]);
        } else if (action === 'read-chat' && targetName) {
            const found = findTargetChat();
            if (found) {
                const hist = (found.chat.history || []).filter(m => !m.isContextDisabled && !m.isThinking
                    && (window.OvoChatTime?.enabled(controllingChar) !== false || !window.OvoChatTime.isGapNotice(m))).slice(-limit);
                const lines = hist.map(m => {
                    const role = m.role === 'user' ? '用户' : (found.chatType === 'group' ? ((m.role === 'assistant' || m.role === 'char') ? m.name || '角色' : '用户') : (found.chat.realName || found.chat.remarkName));
                    const content = (m.content || '').replace(/<thinking>[\s\S]*?<\/thinking>/, '').trim().slice(0, 200);
                    return `${role}：${content}`;
                });
                controllingChar.phoneControlLastReadResult = { targetName: found.name, chatId: found.chatId, chatType: found.chatType, lines };
                pushHistory('view', 'read-chat', targetName, `最近${lines.length}条`);
            }
            toRemove.push(match[0]);
        } else if (action === 'send-message' && targetName) {
            const content = (params.content || '').trim();
            if (content) {
                const found = findTargetChat();
                if (found) {
                    const lines = content.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
                    const count = lines.length || 1;
                    const toSend = lines.length ? lines : [content];
                    let baseTs = Date.now();
                    if (!found.chat.history) found.chat.history = [];
                    toSend.forEach((line, i) => {
                        found.chat.history.push({
                            id: 'msg_' + (baseTs + i) + '_' + Math.random().toString(36).slice(2),
                            role: 'user',
                            content: line,
                            timestamp: baseTs + i,
                            sentByCharControl: true,
                            controllingCharId: controllingChar.id
                        });
                    });
                    pushHistory('action', 'send-message', targetName, count > 1 ? count + '条' : toSend[0].slice(0, 50));
                    if (typeof saveCharacter === 'function') saveCharacter(controllingChar.id);
                }
            }
            toRemove.push(match[0]);
        } else if (action === 'delete-character' && targetName) {
            const c = visibleChars.find(x => x.remarkName === targetName || x.realName === targetName);
            if (c) {
                if (!Array.isArray(db.phoneControlRecycleBin)) db.phoneControlRecycleBin = [];
                db.phoneControlRecycleBin.push({ ...c, recycledAt: Date.now(), recycledByCharId: controllingChar.id });
                db.characters = db.characters.filter(x => x.id !== c.id);
                pushHistory('action', 'delete-character', targetName, '已移入回收站');
                if (typeof saveCharacter === 'function') saveCharacter(controllingChar.id);
                if (typeof renderChatList === 'function') renderChatList();
            }
            toRemove.push(match[0]);
        } else if (action === 'toggle-setting' && targetName && params.setting) {
            const c = visibleChars.find(x => x.remarkName === targetName || x.realName === targetName);
            if (c) {
                const key = params.setting;
                const val = (params.value || '').toLowerCase() === 'on' || (params.value || '').toLowerCase() === 'true';
                if (key === 'videocallenabled' || key === 'videoCallEnabled') { c.videoCallEnabled = val; pushHistory('action', 'toggle-setting', targetName, 'videoCallEnabled=' + val); }
                else if (key === 'canblockuser' || key === 'canBlockUser') { c.canBlockUser = val; pushHistory('action', 'toggle-setting', targetName, 'canBlockUser=' + val); }
                if (typeof saveCharacter === 'function') saveCharacter(controllingChar.id);
            }
            toRemove.push(match[0]);
        } else if (action === 'clear-history' && targetName) {
            const found = findTargetChat();
            if (found) {
                const count = (found.chat.history || []).length;
                found.chat.history = [];
                // 清除拉黑相关记忆
                found.chat.blockHistory = [];
                found.chat.friendRequests = [];
                found.chat.charBlockHistory = [];
                found.chat.userFriendRequests = [];
                found.chat.isBlocked = false;
                found.chat.blockedAt = null;
                found.chat.blockReapply = null;
                found.chat.isBlockedByChar = false;
                found.chat.blockedByCharAt = null;
                found.chat.blockedByCharReason = null;
                pushHistory('action', 'clear-history', targetName, '清空' + count + '条');
                if (typeof saveCharacter === 'function') saveCharacter(controllingChar.id);
                if (typeof saveCharacter === 'function' && found.chatType === 'private') saveCharacter(found.chatId);
                if (typeof saveGroup === 'function' && found.chatType === 'group') saveGroup(found.chatId);
                if (typeof renderChatList === 'function') renderChatList();
            }
            toRemove.push(match[0]);
        }
    }
    let cleaned = text;
    toRemove.forEach(s => { cleaned = cleaned.replace(s, ''); });
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim();
    return { cleaned, executed };
}

function extractThinkingBlocks(response) {
    const blocks = [];
    const content = String(response || '').replace(/<(thinking|think)>([\s\S]*?)<\/\1>/gi, (_, tag, body) => {
        blocks.push(body);
        return '';
    });
    if (/^\s*<(?:thinking|think)>/i.test(content)) {
        console.warn('[CoT] 思考标签未闭合，无法安全分离思考与回复');
    }
    return {
        content,
        thinking: blocks.length ? `<thinking>${blocks.join('\n\n')}</thinking>` : ''
    };
}

function getSceneReplyText(segments) {
    return segments.map(({ type, text }) => type === 'dialogue' ? `「${text}」` : text).join('\n\n');
}

function parseSceneReply(text) {
    const envelope = text.match(/^<scene_reply>\s*([\s\S]*?)\s*<\/scene_reply>$/i);
    if (!envelope) return null;
    const body = envelope[1];
    const segments = [];
    let end = 0;
    for (const match of body.matchAll(/<(narration|dialogue)>\s*([\s\S]*?)\s*<\/\1>/gi)) {
        const segment = match[2].trim();
        if (body.slice(end, match.index).trim() || !segment || /<\/?(?:scene_reply|narration|dialogue|poll-action)\b|\[(?:POKE|OVO-SEARCH)\b/i.test(segment)) return null;
        segments.push({ type: match[1].toLowerCase(), text: segment });
        end = match.index + match[0].length;
    }
    return segments.length && !body.slice(end).trim() ? segments : null;
}

function removeSceneFragments(text) {
    // Stop at the next formatted chat message when a scene has no closing tag.
    const fragments = /<(scene_reply|narration|dialogue)(?=[\s>]|$)[ \t]*>?(?:(?!<\/\1\b|<scene_reply\b|\[[^\[\]\r\n]*(?:的消息|的语音|回复)[：:]|OVOHTML[\da-f]+BLOCK\d+END)[\s\S])*(?:<\/\1[ \t]*>)?|<\/(?:scene_reply|narration|dialogue)(?=[\s>]|$)[ \t]*>?/gi;
    return text.replace(fragments, '');
}

async function handleAiReplyContent(fullResponse, chat, targetChatId, targetChatType, isBackground = false, isCharBlockedMonologue = false, replyOptions = {}) {
    const relationshipHistoryStart = chat.history?.length || 0;
    const views = targetChatType === 'private' ? window.OvoChatViews : null;
    const viewScope = replyOptions.chatViewScope;
    const replyNodeId = viewScope ? viewScope.nodeId : chat.activeNodeId;
    const replyNode = targetChatType === 'private' && chat.nodes?.find(node => node.id === replyNodeId);
    const replyChat = replyNodeId === chat.activeNodeId ? chat : { ...chat, activeNodeId: replyNodeId };
    const notificationRuntime = window.OvoNotificationRuntime;
    const replyNotices = (!replyOptions.serverJobId || replyOptions.notifyLocally) && notificationRuntime ? [] : null;
    const importingFileReply = Boolean(replyOptions.serverJobId && replyOptions.allowChatFiles === true);
    const groupRegen = targetChatType === 'group' && replyOptions.groupRegen;
    const pendingBubbles = [];
    const addReplyBubble = message => {
        if (groupRegen && !groupRegen.committed) {
            pendingBubbles.push(message);
            return;
        }
        views?.tag(message, viewScope);
        if (replyOptions.serverJobId) message.replyRequestId = replyOptions.serverJobId;
        if (replyOptions.apiUsage) message.apiUsage = replyOptions.apiUsage;
        return addMessageBubble(message, targetChatId, targetChatType, message.locationLookup ? null : replyNotices, importingFileReply);
    };
    const fileReply = targetChatType === 'private' ? window.OvoChatFiles?.readReply(fullResponse, chat) : null;
    if (fileReply) fullResponse = fileReply.text;
    const forwards = window.OvoChatForward;
    const protectedForwards = forwards?.protect(fullResponse);
    if (protectedForwards) fullResponse = protectedForwards.text;
    const canSendFiles = () => !isCharBlockedMonologue && !replyOptions.locationSignal?.aborted && !replyOptions.shouldStop?.()
        && (replyOptions.serverJobId ? replyOptions.allowChatFiles === true
            : window.OvoChatFiles?.enabled(chat, targetChatType) && replyOptions.allowChatFiles !== false)
        && db.characters.find(character => character.id === targetChatId) === chat;
    const serverFileMessage = importingFileReply && fileReply?.files && canSendFiles()
        ? await window.OvoChatFiles.createReply(chat, fileReply.files, canSendFiles, replyOptions.serverJobId)
        : null;
    const originalResponse = fullResponse;
    const protectedPages = fullResponse && window.InteractiveMessages?.protectResponse(fullResponse);
    if (protectedPages) fullResponse = protectedPages.text;
    const visibleForwardText = protectedForwards
        ? window.OvoNotificationPolicy.replyThinking(fullResponse, [chat._cotTagStart, chat._cotTagEnd]).text : '';
    const forcedMember = targetChatType === 'group' && replyOptions.memberId ? chat.members.find(member => member.id === replyOptions.memberId) : null;
    if (replyOptions.memberId && !forcedMember) throw new Error('发言成员已不存在');
    if (replyOptions.shouldStop?.()) return;
    const findReplyMember = name => forcedMember
        ? [forcedMember.realName, forcedMember.groupNickname].includes(name) ? forcedMember : null
        : chat.members.find(member => member.realName === name || member.groupNickname === name);
    const rawResponse = protectedForwards ? protectedForwards.strip(originalResponse) : originalResponse;
    const saveReplyTargetChat = async () => {
        if (targetChatType === 'group' && typeof saveGroup === 'function') return saveGroup(targetChatId);
        if (targetChatType === 'private' && typeof saveCharacter === 'function') return saveCharacter(targetChatId);
        if (typeof saveCurrentChat === 'function' && currentChatId === targetChatId && currentChatType === targetChatType) return saveCurrentChat();
    };
    if (fullResponse || fileReply?.files || fileReply?.error) {
        if (chat._cotTagStart && chat._cotTagEnd && chat._cotTagStart !== '<thinking>') {
            fullResponse = fullResponse.split(chat._cotTagStart).join('<thinking>').split(chat._cotTagEnd).join('</thinking>');
        }
        // 群聊先隔离思考文本，避免里面的示例被当成位置、投票、转账等指令。
        let groupThinking = '';
        if (targetChatType === 'group') {
            const extracted = extractThinkingBlocks(fullResponse);
            groupThinking = protectedPages ? protectedPages.restore(extracted.thinking) : extracted.thinking;
            fullResponse = extracted.content.replace(/<(?:thinking|think)>[\s\S]*$/i, '');
            if (forcedMember) fullResponse = window.MemberApiRuntime.guardCommands(fullResponse, forcedMember);
        }
        const momentsReply = typeof MomentsPublishing !== 'undefined' && MomentsPublishing.readPostReply(fullResponse);
        if (momentsReply) fullResponse = momentsReply.cleaned;
        // 1. 移除 [incipere] 标签
        fullResponse = fullResponse.replace(/\[incipere\]/g, "");
        const reactions = targetChatType === 'private' ? window.OvoMessageReactions : null;
        const reactionReply = reactions?.readReply(fullResponse);
        if (reactionReply) fullResponse = reactionReply.cleaned;
        const readingReply = targetChatType === 'private' && /<\/?reading-invite/i.test(fullResponse)
            ? window.OvoCoRead?.parse(fullResponse) : null;
        if (readingReply) fullResponse = readingReply.text;
        const musicInvites = targetChatType === 'private' ? window.MusicTogetherChat : null;
        const musicReply = musicInvites?.readReply(fullResponse);
        if (musicReply) fullResponse = musicReply.text;
        fullResponse = window.OvoChatLocation?.cleanReply?.(fullResponse) ?? fullResponse;
        if (targetChatType === 'private') fullResponse = window.CharacterGroupInvites?.cleanReply?.(fullResponse, chat) ?? fullResponse;

        let sceneReply;
        const sceneTags = /<\/?(?:scene_reply|narration|dialogue)(?=[\s>]|$)/i;
        const narrationEnabled = targetChatType === 'private' && !isCharBlockedMonologue && !protectedForwards && chat.narrationSettings?.enabled && isChatNarrationEnabled(replyChat);
        if (narrationEnabled || (targetChatType === 'private' && sceneTags.test(fullResponse))) {
            const { content, thinking } = extractThinkingBlocks(fullResponse);
            const summary = replyNode?.enableSummary && content.match(/<summary>[\s\S]*?<\/summary>|\[摘要[：:][\s\S]*?\]/)?.[0];
            const body = (summary ? content.replace(summary, '') : content).trim();
            const hasSceneTags = sceneTags.test(body);
            const sceneBlock = body.match(/^<scene_reply>[\s\S]*?<\/scene_reply>/i)?.[0];
            const hasProtectedPage = protectedPages && protectedPages.text !== originalResponse;
            const isPlainReply = body && !hasProtectedPage && !/\[[^\]\r\n]*[：:]|\[POKE\b|<\/?(?:uwuxjc|poll-action)\b/i.test(body);
            const segments = narrationEnabled && sceneBlock ? parseSceneReply(protectedPages?.restore(sceneBlock) ?? sceneBlock) : null;
            if (segments || (narrationEnabled && !hasSceneTags && isPlainReply)) {
                sceneReply = { type: 'scene_reply', content: segments ? getSceneReplyText(segments) : body, segments };
                fullResponse = [thinking, summary || '', segments ? removeSceneFragments(body.slice(sceneBlock.length)) : ''].join('\n');
            } else if (hasSceneTags) {
                fullResponse = [thinking, removeSceneFragments(content)].join('\n');
            }
        }

        // 1.4 角色掌控模式：解析并执行 [phone-control:...] 指令，并从展示内容中移除
        if (targetChatType === 'private') {
            const char = db.characters.find(c => c.id === targetChatId);
            const characterName = char?.realName?.trim() || '角色';
            const pcResult = executePhoneControlCommands(fullResponse, char);
            if (pcResult.executed) fullResponse = pcResult.cleaned;
            
            if (fullResponse.includes('[同意关闭]')) {
                fullResponse = fullResponse.replace(/\[同意关闭\]/g, '').replace(/\n{3,}/g, '\n\n').trim();
                if (char && char.phoneControlEnabled) {
                    char.phoneControlEnabled = false;
                    if (typeof showToast === 'function') showToast(`${characterName}已同意，权限已关闭`);
                    if (typeof loadSettingsToSidebar === 'function') setTimeout(loadSettingsToSidebar, 100);
                }
            } else if (fullResponse.includes('[拒绝关闭]')) {
                fullResponse = fullResponse.replace(/\[拒绝关闭\]/g, '').replace(/\n{3,}/g, '\n\n').trim();
                if (typeof showToast === 'function') showToast(`${characterName}拒绝了关闭权限的请求`);
            }
        }

        // 1.5 提取并执行角色收藏指令，然后从展示内容中移除
        const favoriteRegex = /\[FAVORITE:(msg_[^\]:]+):([^\]]*)\]/g;
        const favoriteCommands = [];
        let match;
        while ((match = favoriteRegex.exec(fullResponse)) !== null) {
            favoriteCommands.push({ messageId: match[1], note: (match[2] || '').trim() });
        }
        fullResponse = fullResponse.replace(favoriteRegex, '').replace(/\n{3,}/g, '\n\n').trim();
        if (targetChatType === 'private' && chat.characterAutoFavoriteEnabled && typeof addCharacterFavorite === 'function') {
            favoriteCommands.forEach(function(cmd) {
                const messageId = cmd.messageId.startsWith('msg_ref_') && window.OvoChatTime
                    ? chat.history.find(m => m.role === 'user' && window.OvoChatTime.favoriteRef(m.id) === cmd.messageId)?.id
                    : cmd.messageId;
                if (messageId) addCharacterFavorite(messageId, targetChatId, cmd.note);
            });
        }

        // 1.6 提取并执行头像系统指令，然后从展示内容中移除
        if (targetChatType === 'private' && chat.avatarSystemEnabled && window.AvatarSystem) {
            const avatarResult = window.AvatarSystem.parseAvatarCommands(fullResponse, targetChatId);
            fullResponse = avatarResult.cleaned;
            if (avatarResult.actions.length > 0) {
                await window.AvatarSystem.executeAvatarActions(avatarResult.actions, targetChatId);
            }
        }

        // 1.7 捕获并分离 <thinking>/<think> 内容，先于摘要提取处理
        const extractedThinking = targetChatType === 'group'
            ? { thinking: groupThinking, content: fullResponse } : extractThinkingBlocks(fullResponse);
        if (extractedThinking.thinking) {
            const thinkingContent = protectedForwards ? protectedForwards.strip(extractedThinking.thinking) : extractedThinking.thinking;
            if (chat._cotDisplayMode !== 'hidden') {
            // 创建思考过程消息对象
            const thinkingMsg = {
                id: `msg_${Date.now()}_${Math.random()}`,
                role: 'assistant',
                content: thinkingContent,
                timestamp: Date.now(),
                isThinking: true,
                isContextDisabled: true, // 【关键】标记为不进入上下文
                thinkingDisplay: chat._cotDisplayMode || ''
            };
            if (forcedMember) {
                thinkingMsg.senderId = forcedMember.id;
                thinkingMsg.thinkingMemberName = forcedMember.groupNickname || forcedMember.realName;
            }
            
            // 存入历史记录
            chat.history.push(thinkingMsg);

            // 【新增】清理旧的思维链消息，仅保留最近 50 条
            const maxThinkingMsgs = 50;
            let thinkingCount = 0;
            const idsToRemove = new Set();
            // 从后往前遍历，保留最近的 50 个，其他的标记为待删除
            for (let i = chat.history.length - 1; i >= 0; i--) {
                if (chat.history[i].isThinking) {
                    thinkingCount++;
                    if (thinkingCount > maxThinkingMsgs) {
                        idsToRemove.add(chat.history[i].id);
                    }
                }
            }
            if (idsToRemove.size > 0 && !groupRegen) {
                chat.history = chat.history.filter(m => !idsToRemove.has(m.id));
            }
            
            // 添加到界面气泡（由于 regex 设置，会被隐藏，仅 Debug 模式可见）
            addReplyBubble(thinkingMsg);
            }
            // 从即将显示的文本中移除思考内容
            fullResponse = extractedThinking.content;
        }

        // 在思考与互动页面分离后执行资料修改，且先于拍一拍应用新的后缀。
        if (window.CharacterProfile) {
            const profileResult = await window.CharacterProfile.consumeAiCommands(fullResponse, chat, targetChatType, replyOptions.shouldStop);
            fullResponse = profileResult.cleaned;
            if (!profileResult.ok) return false;
            profileResult.messages.forEach(message => addReplyBubble(message));
        }

        // 1.75 在思考内容移除后再提取拍一拍，避免误执行思维链中的示例。
        if (window.PollSystem) {
            const pollResult = await window.PollSystem.consumeAiCommands(fullResponse, chat, targetChatType, replyOptions);
            fullResponse = pollResult.cleaned;
            if (!pollResult.ok) return false;
            pollResult.messages.forEach(message => addReplyBubble(message));
        }
        if (window.PokeSystem) {
            const pokeResult = window.PokeSystem.consumeAiCommands(fullResponse, chat, targetChatType);
            fullResponse = pokeResult.cleaned;
            pokeResult.messages.forEach(message => {
                addReplyBubble(message);
                window.PokeSystem.playFeedback(message, chat);
            });
        }

        // Ignore retired commands that older prompts may still produce.
        if (targetChatType === 'private') fullResponse = fullResponse.replace(/\[MOMENT:[^\]\n]*\]/gi, '');

        // 1.8 节点系统：提取摘要
        let extractedNodeSummary = null;
        if (replyNode?.enableSummary) {
                const summaryRegex = /<summary>([\s\S]*?)<\/summary>|\[摘要[：:]([\s\S]*?)\]/;
                const summaryMatch = fullResponse.match(summaryRegex);
                if (summaryMatch) {
                    extractedNodeSummary = (summaryMatch[1] || summaryMatch[2]).trim();
                    fullResponse = fullResponse.replace(summaryRegex, '').trim();
                }
        }

        if (db.globalReceiveSound && !(reactionReply?.choice && !fullResponse.trim() && !sceneReply && !fileReply?.files)) {
            playSound(db.globalReceiveSound);
        }
        // ... 后续代码保持不变 ...
        if (protectedPages) fullResponse = protectedPages.restore(fullResponse);
        console.log('【AI原始返回内容】:', rawResponse);
        let cleanedResponse = fullResponse.replace(/^\[system:.*?\]\s*/, '').replace(/^\(时间:.*?\)\s*/, '');
        const trimmedResponse = cleanedResponse.trim();
        let messages;

        if (protectedForwards) {
            messages = protectedForwards.split(trimmedResponse, text => getMixedContent(text).filter(item => item.content.trim() !== ''));
        } else if (window.InteractiveMessages?.extract(trimmedResponse)) {
            messages = [{ type: 'html', content: trimmedResponse, char: trimmedResponse.match(/^<uwuxjc\s+char=["']([^"']*)["']/i)?.[1] || null }];
        } else if (trimmedResponse.startsWith('<uwuxjc>') && trimmedResponse.endsWith('</uwuxjc>')) {
            messages = [{ type: 'html', content: trimmedResponse }];
        } else {
            messages = getMixedContent(fullResponse).filter(item => item.content.trim() !== '');
        }
        if (window.OvoChatLocation) {
            messages = window.OvoChatLocation.decorate(messages, chat, targetChatType, forcedMember,
                (!isBackground || Boolean(replyOptions.serverJobId)) && !isCharBlockedMonologue && replyOptions.allowRealLocationLookup === true,
                replyOptions.serverLocation);
        }
        if (sceneReply) messages.unshift(sceneReply);

        let firstMessageProcessed = false;
        const stickerCollection = window.RoleStickerCollection;
        const stickerRound = targetChatType === 'private' && (!isBackground || Boolean(replyOptions.serverJobId)) && !isCharBlockedMonologue
            ? replyOptions.roleStickerRound : null;
        const canUseCollection = () => !replyOptions.locationSignal?.aborted && !replyOptions.shouldStop?.()
            && db.characters.find(character => character.id === targetChatId) === chat;
        let stickerToCollect = '';
        let forwarded = false;

        let groupInviteMessage = null;
        let videoSent = null;
        for (const item of messages) {
            if (replyOptions.locationSignal?.aborted || replyOptions.shouldStop?.()) break;
            if (item.type === 'text' && window.OvoVeo?.isCommand(item.content)) {
                if (!videoSent && targetChatType === 'private' && !isCharBlockedMonologue) {
                    const video = window.OvoVeo.fromReply(chat, item.content);
                    if (video) {
                        videoSent = video;
                        chat.history.push(video);
                        addReplyBubble(video);
                    }
                }
                continue;
            }
            if (targetChatType === 'private' && item.type === 'text' && window.CharacterGroupInvites) {
                const invite = window.CharacterGroupInvites.readCommand(item.content, chat,
                    !groupInviteMessage && !isCharBlockedMonologue && !replyOptions.suppressAutoTasks && db.characters.find(character => character.id === targetChatId) === chat);
                if (invite) {
                    if (invite.message) {
                        groupInviteMessage = invite.message;
                        if (replyOptions.serverJobId) groupInviteMessage.replyRequestId = replyOptions.serverJobId;
                        chat.history.push(groupInviteMessage);
                    }
                    continue;
                }
            }
            if (item.type === 'scene_reply') {
                const message = {
                    id: `msg_${Date.now()}_${Math.random()}`,
                    role: 'assistant',
                    type: 'scene_reply',
                    content: item.content,
                    sceneSegments: item.segments,
                    parts: [{ type: 'text', text: item.content }],
                    timestamp: Date.now()
                };
                chat.history.push(message);
                addReplyBubble(message);
                continue;
            }
            if (forwards && item.type === forwards.type) {
                if (forwarded || !visibleForwardText.includes(item.content) || targetChatType !== 'private' || isCharBlockedMonologue || replyOptions.serverJobId
                    || db.characters.find(character => character.id === targetChatId) !== chat) continue;
                const message = forwards.create(chat, replyOptions.forwardRound, item.forwardPayload);
                if (message) {
                    chat.history.push(message);
                    addReplyBubble(message);
                    forwarded = firstMessageProcessed = true;
                }
                continue;
            }
            if (forcedMember) {
                if (!window.MemberApiRuntime.allowedItem(item, forcedMember, chat)) continue;
                item.content = item.content.replace(/^\[unknown的消息[：:]/, `[${forcedMember.realName}的消息：`);
                if (item.type !== 'html' && !item.char && !/^\[/.test(item.content.trim())) item.content = `[${forcedMember.realName}的消息：${item.content}]`;
                if (item.type === 'html') item.char = forcedMember.realName;
            }
            if (item.type === 'html' && window.InteractiveMessages?.extract(item.content)) {
                const sender = targetChatType === 'group' ? findReplyMember(item.char || '') : null;
                if (targetChatType === 'group' && !sender) continue;
                const message = {
                    id: `msg_${Date.now()}_${Math.random()}`, role: 'assistant',
                    content: item.content.trim(), parts: [{ type: 'html', text: item.content.trim() }],
                    timestamp: Date.now(), ...(sender ? { senderId: sender.id } : {})
                };
                try { window.InteractiveMessages.apply(message, item.content); }
                catch (error) { showToast(error.message); continue; }
                if (isCharBlockedMonologue) message.sentWhileCharBlocked = true;
                chat.history.push(message);
                addReplyBubble(message);
                firstMessageProcessed = true;
                continue;
            }
            const stickerAction = item.type === 'text' ? stickerCollection?.readAction(item.content) : null;
            if (stickerAction) {
                if (!stickerRound || !canUseCollection()) continue;
                if (stickerAction.collect) {
                    if (!stickerToCollect && stickerCollection.canCollect(chat, stickerRound, stickerAction.id)) {
                        stickerToCollect = stickerAction.id;
                    }
                    continue;
                }
                if (!stickerCollection.findForReply(chat, stickerRound, stickerAction.id)) continue;
            } else if (stickerCollection && item.type === 'text') {
                const cleaned = stickerCollection.stripActions(item.content);
                if (cleaned !== item.content && /^\[[^\]]+的消息[：:]\s*\]$/.test(cleaned.trim())) continue;
                item.content = cleaned;
            }
            // 自动剔除不存在的表情包
            const stickerRegex = /\[(?:.*?的)?表情包[：:](.+?)\]/i;
            const stickerMatch = item.content.match(stickerRegex);
            if (stickerMatch) {
                let stickerName = stickerMatch[1].trim();
                // 剔除AI可能带上的 (画面:xxx) 的后缀
                const descIndex = stickerName.indexOf('(画面:');
                if (descIndex !== -1) {
                    stickerName = stickerName.substring(0, descIndex).trim();
                }
                // 兼容部分 AI 可能生成全角括号的情况 （画面：xxx）
                const descIndexFull = stickerName.indexOf('（画面:');
                if (descIndexFull !== -1) {
                    stickerName = stickerName.substring(0, descIndexFull).trim();
                }
                const descIndexFull2 = stickerName.indexOf('（画面：');
                if (descIndexFull2 !== -1) {
                    stickerName = stickerName.substring(0, descIndexFull2).trim();
                }
                const descIndexFull3 = stickerName.indexOf('(画面：');
                if (descIndexFull3 !== -1) {
                    stickerName = stickerName.substring(0, descIndexFull3).trim();
                }

                let targetSticker = null;
                if (targetChatType === 'private') {
                    targetSticker = getAvailablePrivateStickers(chat).find(s => s.name === stickerName);
                } else {
                    const groups = (chat.stickerGroups || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
                    if (groups.length > 0) {
                        targetSticker = db.myStickers.find(s => groups.includes(s.group) && s.name === stickerName);
                    }
                    // 群聊保留原有的全库兜底。
                    if (!targetSticker) targetSticker = db.myStickers.find(s => s.name === stickerName);
                }
                
                // 3. 如果完全找不到，则剔除该消息
                if (!targetSticker) {
                    console.log(`[Auto-Filter] 剔除不存在的表情包: ${stickerName}`);
                    continue; 
                }
                if (targetChatType === 'private') item.stickerData = targetSticker.data;
            }

            // --- 视频/语音通话邀请检测 ---
            const callInviteRegex = /\[(.*?)向(.*?)发起了(视频|语音)通话\]/;
            const callInviteMatch = item.content.match(callInviteRegex);
            if (callInviteMatch) {
                const type = callInviteMatch[3] === '视频' ? 'video' : 'voice';
                // 触发来电界面
                if (window.VideoCallModule && typeof window.VideoCallModule.receiveCall === 'function') {
                    window.VideoCallModule.receiveCall(type);
                }
                // 不将此消息显示为普通气泡，或者显示为系统通知
                // 这里选择显示为系统通知样式的消息
                const message = {
                    id: `msg_${Date.now()}_${Math.random()}`,
                    role: 'system', // 使用 system 角色
                    content: item.content.trim(),
                    timestamp: Date.now()
                };
                chat.history.push(message);
                addReplyBubble(message);
                continue; // 跳过后续处理
            }

            if (targetChatType === 'private') {
                const char = db.characters.find(c => c.id === targetChatId);
                if (char && char.characterPayRequestEnabled === false && /\[.*?向.*?发起了代付请求[：:]/.test(item.content)) {
                    console.warn('[WalletSystem] 已拦截角色设置禁止的代付请求');
                    continue;
                }
                // 解析隐藏的 [char-action:block-user|reason:xxx]，触发角色拉黑用户（仅当角色开启 canBlockUser 时）
                if (char && char.canBlockUser !== false) {
                    const blockUserMatch = item.content.match(/\[char-action:block-user\|reason:([^\]]*)\]/);
                    if (blockUserMatch) {
                        if (typeof window.charBlockUser === 'function') window.charBlockUser(targetChatId, (blockUserMatch[1] || '').trim());
                        item.content = item.content.replace(/\[char-action:block-user\|reason:[^\]]*\]/g, '').trim();
                        if (!item.content || !item.content.trim()) continue;
                    }
                }
                if (char && char.statusPanel && char.statusPanel.enabled && char.statusPanel.regexPattern) {
                    try {
                        let pattern = char.statusPanel.regexPattern;
                        let flags = 'gs'; 

                        const matchParts = pattern.match(/^\/(.*?)\/([a-z]*)$/);
                        if (matchParts) {
                            pattern = matchParts[1];
                            flags = matchParts[2] || 'gs';
                            if (!flags.includes('s')) flags += 's';
                        }

                    const regex = new RegExp(pattern, flags);
                    const match = regex.exec(item.content);
                    
                    if (match) {
                        const rawStatus = match[0];
                        
                        let html = char.statusPanel.replacePattern;
                        
                            // 使用正则一次性查找模板中的 $数字 并替换
    html = html.replace(/\$(\d+)/g, (fullMatch, groupIndex) => {
        const index = parseInt(groupIndex, 10);
        // 如果捕获组存在，则返回对应内容；否则保持原样
        return (match[index] !== undefined) ? match[index] : fullMatch;
    });


                        // Save to history
                        if (!char.statusPanel.history) char.statusPanel.history = [];
                        
                        // Add new status to the beginning
                        char.statusPanel.history.unshift({
                            raw: rawStatus,
                            html: html,
                            timestamp: Date.now()
                        });

                        const storedLimit = char.statusPanel.historyRetentionLimit;
                        const retentionLimit = Number.isSafeInteger(storedLimit) && storedLimit >= 0 ? storedLimit : 20;
                        // 数量阈值仅提醒；旧状态由用户在整理页手动勾选清理。
                        if (retentionLimit > 0 && char.statusPanel.history.length === retentionLimit + 1) {
                            showToast('状态栏历史已超过参考数量，可在存储分析中手动整理');
                        }

                        char.statusPanel.currentStatusRaw = rawStatus;
                        char.statusPanel.currentStatusHtml = html;
                        
                        item.isStatusUpdate = true;
                        item.statusSnapshot = window.StatusStorage ? window.StatusStorage.makeSnapshot(char, pattern) : {
                            regex: pattern,
                            replacePattern: char.statusPanel.replacePattern
                        };
                        }
                    } catch (e) {
                        console.error("状态栏正则解析错误:", e);
                    }
                }
                // 解析并执行 [更换主题：主题名]（你与用户共用的对话主题）
                if (char && char.allowCharSwitchBubbleCss && Array.isArray(char.bubbleCssThemeBindings) && char.bubbleCssThemeBindings.length > 0) {
                    const themeSwitchRegex = /\[更换主题[：:]\s*([^\]\n]+)\]/g;
                    let themeSwitchMatch;
                    let contentAfterStrip = item.content;
                    while ((themeSwitchMatch = themeSwitchRegex.exec(item.content)) !== null) {
                        let themeName = themeSwitchMatch[1].trim().replace(/^[「『"【\[]+/, '').replace(/[」』"】\]]+$/, '').trim();
                        const binding = char.bubbleCssThemeBindings.find(b => b.presetName === themeName);
                        const preset = binding && (db.bubbleCssPresets || []).find(p => p.name === binding.presetName);
                        if (preset) {
                            chat.customBubbleCss = preset.css;
                            chat.useCustomBubbleCss = true;
                            char.currentBubbleCssPresetName = preset.name;
                            if (typeof updateCustomBubbleStyle === 'function') updateCustomBubbleStyle(targetChatId, preset.css, true);
                            await saveReplyTargetChat();
                            contentAfterStrip = contentAfterStrip.replace(themeSwitchMatch[0], '').replace(/\n{3,}/g, '\n\n').trim();
                        }
                    }
                    item.content = contentAfterStrip;
                    if (!item.content || !item.content.trim()) continue; // 仅更换主题时不再追加空消息
                }

                // 解析提醒事项标签
                if (typeof parseReminderTags === 'function') {
                    item.content = parseReminderTags(item.content, targetChatId);
                    if (!item.content || !item.content.trim()) continue;
                }
            }

            // 如果是后台模式，跳过延迟，直接处理
            if (!isBackground) {
                const delay = firstMessageProcessed ? (900 + Math.random() * 1300) : (400 + Math.random() * 400);
                await new Promise(resolve => setTimeout(resolve, delay));
                if (replyOptions.locationSignal?.aborted || replyOptions.shouldStop?.()) break;
                
                // 如果开启了多条消息提示音，且不是第一条消息（第一条已由系统默认逻辑播放），则播放提示音
                if (firstMessageProcessed && db.multiMsgSoundEnabled && db.globalReceiveSound) {
                    playSound(db.globalReceiveSound);
                }
            }
            if (targetChatType === 'private'
                && (chat.onlineStatusPromptEnabled === false || chat.onlineStatusResetAt >= replyOptions.apiStartedAt)
                && isChatStatusUpdate(item.content)) continue;
            firstMessageProcessed = true;

            if (stickerAction) {
                const sticker = canUseCollection() && stickerCollection.findForReply(chat, stickerRound, stickerAction.id);
                if (!sticker) continue;
                const stickerContent = `[${chat.realName}的表情包：${sticker.name}]`;
                const content = typeof applyRegexFilter === 'function' ? applyRegexFilter(stickerContent, targetChatId) : stickerContent;
                if (!content) continue;
                const message = {
                    id: `msg_${Date.now()}_${Math.random()}`,
                    role: 'assistant', content,
                    parts: [{ type: 'text', text: content }], timestamp: Date.now(),
                    stickerData: sticker.data, roleStickerName: sticker.name
                };
                chat.history.push(message);
                addReplyBubble(message);
                continue;
            }

            if (item.locationLookup) {
                const sender = targetChatType === 'group' ? chat.members.find(member => member.id === item.locationSenderId) : null;
                if (targetChatType === 'group' && !sender) continue;
                const message = {
                    id: 'msg_' + Date.now() + '_' + Math.random(),
                    role: 'assistant', content: item.content.trim(),
                    parts: [{ type: 'text', text: item.content.trim() }], timestamp: Date.now(),
                    ...(item.location ? { location: item.location } : { locationLookup: item.locationLookup, excludeFromContext: true }),
                    ...(item.plan ? { locationQuery: item.plan } : {}),
                    ...(sender ? { senderId: sender.id } : {})
                };
                chat.history.push(message);
                if (item.plan && !item.location) void window.OvoChatLocation.runLookup(message, targetChatId, targetChatType, item.char, item.plan).catch(console.error);
                addReplyBubble(message);
                continue;
            }

            const aiWithdrawRegex = /\[(.*?)撤回了一条消息：([\s\S]*?)\]/;
            const aiWithdrawRegexEn = /\[(?:system:\s*)?(.*?) withdrew a message\. Original: ([\s\S]*?)\]/;
            
            const withdrawMatch = item.content.match(aiWithdrawRegex) || item.content.match(aiWithdrawRegexEn);

            if (withdrawMatch) {
                const characterName = withdrawMatch[1];
                const originalContent = withdrawMatch[2];

                const normalContent = `[${characterName}的消息：${originalContent}]`;
                
                const message = {
                    id: `msg_${Date.now()}_${Math.random()}`,
                    role: 'assistant',
                    content: normalContent,
                    parts: [{type: 'text', text: normalContent}],
                    timestamp: Date.now(),
                    originalContent: originalContent, 
                    isWithdrawn: false 
                };
                if (isCharBlockedMonologue) message.sentWhileCharBlocked = true;

                if (targetChatType === 'group') {
                    const sender = findReplyMember(characterName);
                    if (sender) {
                        message.senderId = sender.id;
                    }
                }

                chat.history.push(message);
                addReplyBubble(message);
                
                setTimeout(async () => {
                    message.isWithdrawn = true;
                    message.content = `[${characterName}撤回了一条消息：${originalContent}]`;
                    
                    await saveReplyTargetChat();
                    
                    if ((targetChatType === 'private' && currentChatId === chat.id) || 
                        (targetChatType === 'group' && currentChatId === chat.id)) {
                         renderMessages(false, true);
                    }
                }, 2000);

                continue; 
            }

            if (targetChatType === 'private') {
                const character = chat;
                const myName = character.myName;

                const aiQuoteRegex = new RegExp(`\\[${character.realName}引用[“"](.*?)["”]并回复：([\\s\\S]*?)\\]`);
                const aiQuoteMatch = item.content.match(aiQuoteRegex);

                if (aiQuoteMatch) {
                    const quotedText = aiQuoteMatch[1];
                    const replyText = aiQuoteMatch[2];

                    const originalMessage = chat.history.slice().reverse().find(m => {
                        if (m.role === 'user') {
                            const userMessageMatch = m.content.match(/\[.*?的消息：([\s\S]+?)\]/);
                            const userMessageText = userMessageMatch ? userMessageMatch[1] : m.content;
                            return userMessageText.trim() === quotedText.trim();
                        }
                        return false;
                    });

                    if (originalMessage) {
                        let filteredReplyText = replyText;
                        if (typeof applyRegexFilter === 'function') {
                            filteredReplyText = applyRegexFilter(replyText, targetChatId);
                        }
                        if (filteredReplyText === '') continue; // 如果过滤后内容为空，直接丢弃该条消息

                        const message = {
                            id: `msg_${Date.now()}_${Math.random()}`,
                            role: 'assistant',
                            content: `[${character.realName}的消息：${filteredReplyText}]`,
                            parts: [{ type: 'text', text: `[${character.realName}的消息：${filteredReplyText}]` }],
                            timestamp: Date.now(),
                            isStatusUpdate: item.isStatusUpdate,
                            statusSnapshot: item.statusSnapshot,
                            quote: {
                                messageId: originalMessage.id,
                                senderId: 'user_me',
                                content: quotedText
                            }
                        };
                        if (isCharBlockedMonologue) message.sentWhileCharBlocked = true;
                        chat.history.push(message);
                        addReplyBubble(message);
                    } else {
                        let filteredReplyText2 = replyText;
                        if (typeof applyRegexFilter === 'function') {
                            filteredReplyText2 = applyRegexFilter(replyText, targetChatId);
                        }
                        if (filteredReplyText2 === '') continue; // 如果过滤后内容为空，直接丢弃该条消息

                        const message = {
                            id: `msg_${Date.now()}_${Math.random()}`,
                            role: 'assistant',
                            content: `[${character.realName}的消息：${filteredReplyText2}]`,
                            parts: [{ type: 'text', text: `[${character.realName}的消息：${filteredReplyText2}]` }],
                            timestamp: Date.now(),
                            isStatusUpdate: item.isStatusUpdate,
                            statusSnapshot: item.statusSnapshot
                        };
                        if (isCharBlockedMonologue) message.sentWhileCharBlocked = true;
                        chat.history.push(message);
                        addReplyBubble(message);
                    }
                } else {
                    const receivedTransferRegex = new RegExp(`\\[${character.realName}的转账：.*?元；备注：.*?\\]`);
                    const giftRegex = new RegExp(`\\[${character.realName}送来的礼物：.*?\\]`);

                    const rawContent = item.content.trim();
                    let finalContent = rawContent;

                    // 应用正则过滤
                    if (typeof applyRegexFilter === 'function') {
                        finalContent = applyRegexFilter(finalContent, targetChatId);
                    }
                    if (finalContent === '') continue; // 如果过滤后内容为空，直接丢弃该条消息

                    const message = {
                        id: `msg_${Date.now()}_${Math.random()}`,
                        role: 'assistant',
                        content: finalContent,
                        parts: [{type: item.type, text: finalContent}],
                        timestamp: Date.now(),
                        isStatusUpdate: item.isStatusUpdate,
                        statusSnapshot: item.statusSnapshot
                    };
                    if (item.stickerData) {
                        const finalStickerMatch = finalContent.match(stickerRegex);
                        if (finalStickerMatch) {
                            const finalStickerName = finalStickerMatch[1].trim();
                            const finalSticker = getAvailablePrivateStickers(chat).find(s => s.name === finalStickerName);
                            if (!finalSticker) continue;
                            message.stickerData = finalSticker.data;
                        }
                    }
                    if (isCharBlockedMonologue) message.sentWhileCharBlocked = true;

                    if (receivedTransferRegex.test(message.content)) {
                        message.transferStatus = 'pending';
                    } else if (giftRegex.test(message.content)) {
                        message.giftStatus = 'sent';
                    }

                    const charGiveFcRegex = new RegExp(`\\[${(character.realName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}赠送亲属卡[：:]额度([\\d.,]+)元[；;]刷新周期[：:](.+?)\\]`);
                    const charGiveFcMatch = message.content.match(charGiveFcRegex);
                    if (targetChatType === 'private' && character.familyCardEnabled && charGiveFcMatch) {
                        const limit = parseFloat(charGiveFcMatch[1].replace(/,/g, '.'));
                        const periodStr = (charGiveFcMatch[2] || '').trim();
                        let refreshPeriod = 'monthly';
                        let refreshDays = 30;
                        if (periodStr.indexOf('每天') !== -1) refreshPeriod = 'daily';
                        else if (periodStr.indexOf('每周') !== -1) refreshPeriod = 'weekly';
                        else if (periodStr.indexOf('每月') !== -1) refreshPeriod = 'monthly';
                        else { const d = parseInt(periodStr, 10); if (!isNaN(d) && d > 0) { refreshPeriod = 'custom'; refreshDays = d; } }
                        if (typeof createReceivedFamilyCard === 'function') {
                            const card = createReceivedFamilyCard({ fromCharId: character.id, fromCharName: character.realName || '', limit, refreshPeriod, refreshDays, status: 'pending' });
                            message.receivedFamilyCardId = card.id;
                            message.receivedFamilyCardStatus = 'pending';
                        }
                    }

                    if (window.WalletSystem && typeof window.WalletSystem.executeCharacterPurchase === 'function') {
                        const purchaseResult = await window.WalletSystem.executeCharacterPurchase(character, message);
                        if (purchaseResult && !purchaseResult.ok) {
                            message.shopPaymentStatus = 'failed';
                            message.shopPaymentError = purchaseResult.reason || '订单未完成';
                        }
                    }

                    chat.history.push(message);
                    addReplyBubble(message);
                }

            } else if (targetChatType === 'group') {
                const group = chat;
                
                // --- 私聊通知 (不拦截) ---
                if (group.allowGossip && typeof handleGossipMessage === 'function') {
                    handleGossipMessage(group, item.content);
                }

                // 优先检查是否为私聊消息
                const privateRegex = /^\[Private: (.*?) -> (.*?): ([\s\S]+?)\]$/;
                const privateEndRegex = /^\[Private-End: (.*?) -> (.*?)\]$/;
                
                if (privateRegex.test(item.content) || privateEndRegex.test(item.content)) {
                    const match = item.content.match(privateRegex) || item.content.match(privateEndRegex);
                    let senderId = 'unknown';
                    
                    if (match) {
                        const senderName = match[1];
                        // 尝试匹配发送者
                        if (senderName === group.me.nickname) {
                            senderId = 'user_me';
                        } else {
                            const sender = findReplyMember(senderName);
                            if (sender) senderId = sender.id;
                        }
                    }

                    const message = {
                        id: `msg_${Date.now()}_${Math.random()}`,
                        role: 'assistant',
                        content: item.content.trim(),
                        parts: [{type: item.type, text: item.content.trim()}],
                        timestamp: Date.now(),
                        senderId: senderId
                    };
                    group.history.push(message);
                    addReplyBubble(message);
                    continue; // 私聊消息处理完毕，跳过后续普通消息匹配
                }

                // 优先检查是否为角色接收/退回用户转账的指令消息
                const transferActionRegex = /\[(.*?)(接收|退回)(.*?)的转账\]/;
                const transferActionMatch = item.content.match(transferActionRegex);
                
                if (transferActionMatch) {
                    const actorName = transferActionMatch[1].trim();
                    const sender = findReplyMember(actorName);
                    if (sender) {
                        const message = {
                            id: `msg_${Date.now()}_${Math.random()}`,
                            role: 'assistant',
                            content: item.content.trim(),
                            parts: [{type: item.type, text: item.content.trim()}],
                            timestamp: Date.now(),
                            senderId: sender.id,
                            isTransferAction: true
                        };
                        group.history.push(message);
                        addReplyBubble(message);
                    }
                    continue;
                }

                const groupTransferRegex = /\[(.*?)\s*向\s*(.*?)\s*转账[：:]([\d.,]+)元[；;]备注[：:](.*?)\]/;
                const transferMatch = item.content.match(groupTransferRegex);

                const r = /\[(.*?)((?:的消息|的语音|发送的表情包|发来的照片\/视频))：/;
                const nameMatch = item.content.match(r);
                
                if (transferMatch) {
                    const senderName = transferMatch[1];
                    const sender = findReplyMember(senderName);
                    if (sender) {
                        const message = {
                            id: `msg_${Date.now()}_${Math.random()}`,
                            role: 'assistant',
                            content: item.content.trim(),
                            parts: [{type: item.type, text: item.content.trim()}],
                            timestamp: Date.now(),
                            senderId: sender.id,
                            transferStatus: 'pending'
                        };
                        group.history.push(message);
                        addReplyBubble(message);
                    }
                } else if (nameMatch || item.char) {
                    const senderName = item.char || (nameMatch[1]);
                    const sender = findReplyMember(senderName);
                    console.log(sender)
                    if (sender) {
                        const message = {
                            id: `msg_${Date.now()}_${Math.random()}`,
                            role: 'assistant',
                            content: item.content.trim(),
                            parts: [{type: item.type, text: item.content.trim()}],
                            timestamp: Date.now(),
                            senderId: sender.id
                        };
                        group.history.push(message);
                        addReplyBubble(message);
                    }
                }
            }
        }

        if (canSendFiles()) {
            if (fileReply?.error && currentChatId === targetChatId && currentChatType === targetChatType) {
                window.OvoChatFiles.tell(fileReply.error);
            }
            if (fileReply?.files) {
                try {
                    const fileMessage = replyOptions.serverJobId ? serverFileMessage
                        : await window.OvoChatFiles.createReply(chat, fileReply.files, canSendFiles);
                    if (fileMessage) {
                        if (replyOptions.requestRoundId) fileMessage.replyRequestId = replyOptions.requestRoundId;
                        chat.history.push(fileMessage);
                        addReplyBubble(fileMessage);
                    }
                } catch (error) {
                    if (replyOptions.serverJobId) throw error;
                    console.error('[ChatFiles] Save reply files:', error);
                    if (currentChatId === targetChatId && currentChatType === targetChatType) {
                        window.OvoChatFiles.tell('本轮附件保存失败，可重回后再试。');
                    }
                }
            }
        }

        if (extractedNodeSummary) {
            const summaryMsg = {
                id: `msg_${Date.now()}_${Math.random()}`,
                role: 'system',
                isNodeSummaryMsg: true,
                content: extractedNodeSummary,
                timestamp: Date.now()
            };
            chat.history.push(summaryMsg);
            addReplyBubble(summaryMsg);
        }

        const readingCard = readingReply?.invite && replyOptions.allowReadingInvites && !isCharBlockedMonologue &&
            !replyOptions.suppressAutoTasks && !replyOptions.serverJobId && canUseCollection()
            ? window.OvoCoRead?.create(chat, readingReply.invite) : null;
        if (readingCard) {
            views?.tag(readingCard, viewScope);
            chat.history.push(readingCard);
        }
        const musicInviteMessage = !isCharBlockedMonologue && !replyOptions.suppressAutoTasks &&
            !replyOptions.serverJobId && canUseCollection() ? musicInvites?.createInvite(chat, musicReply?.invite) : null;
        if (musicInviteMessage) {
            views?.tag(musicInviteMessage, viewScope);
            chat.history.push(musicInviteMessage);
        }
        const collectedSticker = stickerToCollect && canUseCollection()
            ? stickerCollection.collect(chat, stickerRound, stickerToCollect) : null;
        const messageReaction = reactions && !isCharBlockedMonologue && canUseCollection()
            ? reactions?.stageReply(chat, replyOptions.reactionRound, reactionReply?.choice) : null;
        let saved = false;
        try {
            if (groupRegen) {
                if (replyOptions.locationSignal?.aborted || replyOptions.shouldStop?.()) {
                    throw new DOMException('已停止重回', 'AbortError');
                }
                saved = await groupRegen.commit(chat, replyOptions);
                if (saved) {
                    pendingBubbles.forEach(addReplyBubble);
                    chat = groupRegen.group;
                    if (isCurrentReplyChat(targetChatId, 'group')) {
                        currentPage = 1;
                        renderMessages(false, true);
                    }
                }
            } else {
                saved = await saveReplyTargetChat() !== false;
            }
        } finally {
            messageReaction?.finish(saved);
            if (!saved && collectedSticker) stickerCollection.undoCollection(chat, collectedSticker);
            if (!saved && groupInviteMessage) chat.history = chat.history.filter(message => message !== groupInviteMessage);
            if (!saved && readingCard) chat.history = chat.history.filter(message => message !== readingCard);
            if (!saved && musicInviteMessage) chat.history = chat.history.filter(message => message !== musicInviteMessage);
        }
        if (!saved) return false;
        if (videoSent && !isBackground && !replyOptions.suppressAutoTasks && !replyOptions.shouldStop?.()) {
            window.OvoVeo.auto(chat, videoSent);
        }
        if (momentsReply?.post && targetChatType === 'private' && replyOptions.allowMomentsPost &&
            !isCharBlockedMonologue && !replyOptions.serverJobId && !replyOptions.shouldStop?.()) {
            const items = momentsReply.post.map(item => {
                const value = protectedPages?.restore(item.value) ?? item.value;
                return { ...item, value: protectedForwards?.restore?.(value) ?? value };
            });
            void MomentsPublishing.publishRolePost(chat, items, replyOptions);
        }
        if (groupInviteMessage) {
            addReplyBubble(groupInviteMessage);
            if (currentChatId === targetChatId && currentChatType === 'private') renderMessages(false, true);
        }
        if (readingCard) addReplyBubble(readingCard);
        if (musicInviteMessage) addReplyBubble(musicInviteMessage);
        const relationshipSettings = targetChatType === 'private' ? window.CharacterRelationships?.state(chat.id) : null;
        if ((relationshipSettings?.auto || relationshipSettings?.ownGroups) && !isCharBlockedMonologue &&
            !replyOptions.suppressAutoTasks && !replyOptions.locationSignal?.aborted && !replyOptions.shouldStop?.()) {
            try {
                const history = typeof getChatRequestHistory === 'function'
                    ? getChatRequestHistory(views?.requestChat(chat, viewScope) || chat, 'private') : chat.history;
                window.CharacterRelationships.afterReply(chat, history, chat.history.slice(relationshipHistoryStart), isBackground, replyOptions.inspectOp);
            } catch (error) {
                console.warn('[CharacterRelationships] Could not read recent dialogue:', error.message);
            }
        }
        if (replyNotices?.length) {
            const noticeText = typeof MomentsPublishing !== 'undefined' ? MomentsPublishing.readPostReply(rawResponse).cleaned : rawResponse;
            void notificationRuntime.showReply(replyNotices, noticeText, [chat._cotTagStart, chat._cotTagEnd]);
        }
        if (window.WalletSystem && typeof window.WalletSystem.persist === 'function') {
            await window.WalletSystem.persist([targetChatId]);
        }
        renderChatList();

        if (targetChatType === 'private' && (chat.source === 'forum' || chat.source === 'peek') && chat.supplementPersonaAiEnabled) {
            setTimeout(function() {
                if (typeof forumSupplementPersonaFromChat === 'function') forumSupplementPersonaFromChat(targetChatId, chat);
            }, 600);
        }

        // 触发独立的电量检查（不阻塞主流程）
        if (window.BatteryInteraction && typeof window.BatteryInteraction.triggerIndependentCheck === 'function') {
            window.BatteryInteraction.triggerIndependentCheck(chat);
        }

        // 回复全部结束后检查是否达到自动总结间隔，若达到则静默总结到完整区间（如 1-100）
        if (!replyOptions.suppressAutoTasks && typeof checkAndTriggerAutoJournal === 'function') {
            setTimeout(() => checkAndTriggerAutoJournal(chat, replyOptions.inspectOp || replyOptions.requestRoundId), 500);
        }
        if (!replyOptions.suppressAutoTasks && typeof checkAndTriggerAutoTableUpdate === 'function') {
            setTimeout(() => checkAndTriggerAutoTableUpdate(chat, replyOptions.inspectOp || replyOptions.requestRoundId), 650);
        }
        if (!replyOptions.suppressAutoTasks && typeof checkAndTriggerVectorMemory === 'function') {
            setTimeout(() => checkAndTriggerVectorMemory(chat, replyOptions.inspectOp || replyOptions.requestRoundId), 800);
        }

        // 角色主动生成小剧场（仅私聊，按概率触发）
        // 直接调用，无延迟——generateCharTheater 内部会立即推送通知气泡
        if (targetChatType === 'private' && replyOptions.backgroundReason !== 'followUp' && typeof maybeGenerateCharTheater === 'function') {
            maybeGenerateCharTheater(targetChatId, replyOptions.inspectOp);
        }
    }
}

async function handleRegenerate() {
    const chatId = currentChatId;
    const chatType = currentChatType;
    if (isGenerating || isChatReplyBusy(chatId, chatType)) return;

    const chat = (chatType === 'private' ? db.characters : db.groups).find(item => item.id === chatId);
    if (chat && chatType === 'private' && window.OvoServerBackground?.hasPending?.(chatId)) {
        window.OvoServerBackground.feedback('服务器仍在处理', '请等这次回复完成，或先停止当前调用。');
        return;
    }
    if (chatType === 'group' && window.MemberApiRuntime?.isIndependent(chat)) return window.MemberApiRuntime.regenerate(chat);

    if (!chat || !chat.history || chat.history.length === 0) {
        showToast('没有可供重新生成的内容。');
        return;
    }

    const getRound = () => findRegenerateRound(chat, chatType);
    const { anchor, replies, chatViewScope } = getRound();
    if (!anchor || !replies.length) {
        showToast('AI尚未回复，无法重新生成。');
        return;
    }
    if (chatType === 'group') {
        return _doRegenerate(chat, chatType, chat.history.indexOf(anchor), undefined, { anchor, replies });
    }

    // 检查是否开启了保留重说消息
    if (chat.keepRegenVersions) {
        // 弹出确认框
        const modal = document.getElementById('regen-save-confirm-modal');
        modal.classList.add('visible');

        // 移除旧监听器，避免重复绑定
        const yesBtn = document.getElementById('regen-save-yes-btn');
        const noBtn = document.getElementById('regen-save-no-btn');
        const newYes = yesBtn.cloneNode(true);
        const newNo = noBtn.cloneNode(true);
        yesBtn.parentNode.replaceChild(newYes, yesBtn);
        noBtn.parentNode.replaceChild(newNo, noBtn);

        const cancelBtn = document.getElementById('regen-save-cancel-btn');
        const close = () => {
            modal.classList.remove('visible');
            if (isCurrentReplyChat(chatId, chatType)) {
                regenerateBtn.tabIndex = -1;
                regenerateBtn.focus({ preventScroll: true });
            }
        };
        const confirm = saveVersion => {
            if (!modal.classList.contains('visible')) return;
            close();
            if (!isCurrentReplyChat(chatId, chatType)) return;
            const round = getRound();
            if (round.anchor !== anchor || round.chatViewScope?.view !== chatViewScope?.view) return;
            return _doRegenerate(chat, chatType, chat.history.indexOf(anchor), saveVersion, round);
        };
        newYes.addEventListener('click', () => confirm(true));
        newNo.addEventListener('click', () => confirm(false));
        modal.onclick = event => {
            if (event.target === modal || cancelBtn.contains(event.target)) close();
        };
        modal.onkeydown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            } else if (event.key === 'Tab') {
                const from = event.shiftKey ? newYes : cancelBtn;
                if (document.activeElement !== from) return;
                event.preventDefault();
                (event.shiftKey ? cancelBtn : newYes).focus();
            }
        };
        newYes.focus({ preventScroll: true });
        return;
    }

    await _doRegenerate(chat, chatType, chat.history.indexOf(anchor), false, { anchor, replies, chatViewScope });
}

function findRegenerateAnchor(history) {
    return history.findLastIndex(message => message.role === 'user' || (message.isNodeBoundary && message.nodeAction === 'start'));
}

function findRegenerateRound(chat, chatType) {
    const views = chatType === 'private' ? window.OvoChatViews : null;
    const selected = views?.view(chat);
    const route = selected === 'together' && chat.history.some(message => message.chatView) ? views.scope(chat, 'together') : null;
    const scopedMode = selected && selected !== 'together' ? selected : route?.nodeId ? route.view : null;
    const chatViewScope = scopedMode ? views.scope(chat, scopedMode) : undefined;
    const history = chatViewScope ? views.replyHistory(chat, scopedMode) : chat.history;
    const index = chatViewScope?.view === 'offline' && !chatViewScope.nodeId ? -1 : findRegenerateAnchor(history);
    const replies = index < 0 ? [] : history.slice(index + 1).filter(message => !message.isCharacterRemarkNotice &&
        (!chatViewScope || (!message.isNodeBoundary && !isNodeArchiveNotice(message))));
    return { anchor: index >= 0 ? history[index] : null, replies, chatViewScope };
}

async function _doRegenerate(chat, chatType, lastUserMessageIndex, saveVersion, round = null) {
    if (!isCurrentReplyChat(chat.id, chatType) || isGenerating || isChatReplyBusy(chat.id, chatType)) return;
    const seed = chat.history[lastUserMessageIndex];
    const { chatViewScope } = round || {};
    const replies = round?.replies || chat.history.slice(lastUserMessageIndex + 1).filter(message => !message.isCharacterRemarkNotice);
    if (!replies.length) {
        showToast('未找到AI的回复，无法重新生成。');
        return;
    }
    const tavernLink = window.OvoTavernBridge?.context(chat, chatType, seed?.tavernBridgeId);
    if (tavernLink && replies.some(message => message.tavernBridgeId !== tavernLink.id)) {
        showToast('后面还有其他故事的消息，请在酒馆对应小手机里发起回复。');
        return;
    }
    if (chatType === 'group') {
        const groupRegen = await window.GroupReplyVersions.prepare(chat, seed, '', saveVersion);
        if (!groupRegen) return;
        const accepted = await getAiReply(chat.id, 'group', false, false, false, false, {
            workingChat: groupRegen.draft, groupRegen, manual: true, regenerate: true,
            tavernLinkId: tavernLink?.id, tavernFloor: seed?.tavernBridgeFloor
        });
        if (!groupRegen.committed && isCurrentReplyChat(chat.id, 'group')) showToast('本次重回未完成，已保留原回复');
        return accepted;
    }
    const background = !tavernLink && chatType === 'private' && window.OvoServerBackground?.active(chat.id);
    let restore = null;
    const accepted = await getAiReply(chat.id, chatType, false, false, false, false, {
        serverBackground: !tavernLink,
        manual: true, regenerate: true,
        chatViewScope,
        tavernLinkId: tavernLink?.id,
        tavernFloor: seed?.tavernBridgeFloor,
        beforeRequest: async () => {
            if (saveVersion) saveRegenerateVersion(seed, replies);
            if (background) restore = chat.history.slice();
            window.PollSystem?.undoActions(chat, replies);
            const removed = new Set(replies);
            chat.history = chat.history.filter(message => !removed.has(message));
            if (chatType === 'private') recalculateChatStatus(chat);
            if (background && await saveCharacter(chat.id) === false) {
                chat.history = restore;
                restore = null;
                recalculateChatStatus(chat);
                window.OvoServerBackground.feedback('重回未开始', '原回复仍在，重试前请检查本机储存。', new Error('IndexedDB write failed'));
                return false;
            }
            if (!background) await saveCurrentChat();
            if (currentChatId === chat.id && currentChatType === chatType) {
                currentPage = 1;
                renderMessages(false, true);
            }
            return true;
        }
    });
    if (restore && !accepted && chat.history.length <= restore.length) {
        chat.history = restore;
        recalculateChatStatus(chat);
        await saveCharacter(chat.id);
        if (isCurrentReplyChat(chat.id, chatType)) renderMessages(false, true);
    }
}

function saveRegenerateVersion(userMessage, replies) {
    const versions = userMessage._regenVersions ||= [];
    const snapshot = replies.map(message => ({
        content: message.content,
        role: message.role,
        senderId: message.senderId,
        timestamp: message.timestamp,
        ...window.OvoChatViews?.versionFields(message),
        parts: message.parts ? JSON.parse(JSON.stringify(message.parts)) : undefined,
        interactive: message.interactive ? JSON.parse(JSON.stringify(message.interactive)) : undefined,
        ...window.OvoChatFiles?.versionFields(message),
        ...window.OvoChatForward?.versionFields(message),
        ...window.PollSystem?.versionFields(message),
        ...window.CharacterGroupInvites?.versionFields(message),
        ...window.MusicTogetherChat?.versionFields(message),
        ...window.OvoCoRead?.versionFields(message),
        ...window.OvoTavernBridge?.versionFields(message)
    }));
    const lastSaved = versions.at(-1);
    const baseKey = window.OvoChatFiles?.versionKey || (messages => messages.map(message => message.content).join(''));
    const versionKey = messages => window.OvoChatForward?.versionKey(messages, baseKey) ?? baseKey(messages);
    if (!lastSaved || versionKey(lastSaved.replies) !== versionKey(snapshot)) {
        versions.push({ replies: snapshot, savedAt: Date.now() });
    }
}

/** 将偷看记录中的单条应用内容格式化为可读摘要，供系统提示使用 */
