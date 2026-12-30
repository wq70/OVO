(function () {
    'use strict';

    const settingsKey = 'ovo-server-background';
    const draftPrefix = 'ovo-server-background-draft:';
    const replyViewKey = settingsKey + ':reply-views';
    const replyViews = new Map();
    const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
    let settings = null;
    let pending = Promise.resolve();
    let syncing = false;
    let pollTimer;
    let previousDraftWasManaged = false;
    let statusElement;
    let renderSettingsPanel;
    let publicAccessProblem;
    const chats = () => typeof db === 'undefined' ? [] : db.characters || [];
    const publicAccessBlocked = () => settings?.mode === 'public' && publicAccessProblem?.profile === settings.profile;
    const active = id => settings?.handoff === true && !publicAccessBlocked() && (settings.allChats === true || settings.chats.includes(id));
    const showStatus = value => {
        if (!statusElement) return;
        if (statusElement.textContent !== value) statusElement.textContent = value;
        statusElement.hidden = !value;
    };

    let feedbackDialog;
    let feedbackSource;
    function feedback(title, detail, error, busy = false, source = document.activeElement) {
        if (!feedbackDialog) {
            feedbackDialog = document.createElement('dialog');
            feedbackDialog.className = 'settings-dialog ovo-bg-result';
            feedbackDialog.setAttribute('aria-labelledby', 'ovo-bg-result-title');
            feedbackDialog.innerHTML = '<div class="settings-dialog-frame"><header class="settings-dialog-header"><h2 id="ovo-bg-result-title"></h2></header><div class="settings-dialog-body ovo-bg-result-body"><p></p><div class="ovo-bg-result-error" hidden><strong>原始报错</strong><pre></pre></div></div><footer class="settings-dialog-footer"><button class="btn btn-primary" type="button" autofocus>知道了</button></footer></div>';
            feedbackDialog.querySelector('button').onclick = () => feedbackDialog.close();
            feedbackDialog.addEventListener('cancel', event => { if (feedbackDialog.dataset.busy === 'true') event.preventDefault(); });
            feedbackDialog.addEventListener('close', () => {
                if (feedbackSource?.isConnected) feedbackSource.focus({ preventScroll: true });
                feedbackSource = undefined;
            });
            document.body.append(feedbackDialog);
        }
        const raw = error && String(error.raw || [error.name, error.message].filter(Boolean).join(': ') || error).replace(/(Bearer\s+)[^\s,;]+/gi, '$1[已隐藏]')
            .replace(/([?&](?:key|token|api_key)=)[^&\s]+/gi, '$1[已隐藏]').slice(0, 1200);
        feedbackDialog.querySelector('h2').textContent = title;
        feedbackDialog.querySelector('p').textContent = detail;
        feedbackDialog.querySelector('pre').textContent = raw || '';
        feedbackDialog.querySelector('.ovo-bg-result-error').hidden = !raw;
        feedbackDialog.querySelector('footer').hidden = busy;
        feedbackDialog.dataset.busy = String(busy);
        if (!feedbackDialog.open) {
            feedbackSource = source;
            feedbackDialog.showModal();
        }
        if (!busy) feedbackDialog.querySelector('button').focus({ preventScroll: true });
    }

    function explain(error) {
        if (error?.code === 'request_timeout' || error?.code === 'request_aborted') return error.message;
        const source = [error?.name, error?.raw || error?.message || error].filter(Boolean).join(' ');
        if (/Registration failed.*push service|AbortError.*subscription/i.test(source)) return '浏览器的推送服务未能完成登记。当前设备暂时收不到关页通知。';
        if (/NotAllowedError|permission denied|permission was not granted/i.test(source)) return '系统没有允许 OVO 发送通知。请在设备的通知设置中打开 OVO 的权限。';
        if (/Failed to fetch|NetworkError|certificate/i.test(source)) return '无法连到后台服务。请检查网络、HTTPS 地址和证书。';
        if (error?.status === 401) return '服务器连接凭据已失效。请重新连接后台服务。';
        return error?.message || '操作没有完成，请重试。';
    }

    function readSettings() {
        try {
            const value = JSON.parse(localStorage.getItem(settingsKey));
            if (!value || !validId(value.profile) || !Array.isArray(value.chats)) return null;
            if (typeof value.pushEnabled !== 'boolean') {
                value.pushEnabled = !!value.deviceId && !!db.magicRoom?.sysNotifEnabled;
                try { localStorage.setItem(settingsKey, JSON.stringify(value)); } catch (_) {}
            }
            return value;
        } catch (_) { return null; }
    }

    function saveSettings(value) {
        if (value) localStorage.setItem(settingsKey, JSON.stringify(value));
        else localStorage.removeItem(settingsKey);
        if (value?.profile !== settings?.profile) publicAccessProblem = undefined;
        settings = value;
        updatePolling();
    }

    function updatePolling() {
        if (settings?.handoff && !pollTimer) pollTimer = setInterval(refresh, 3000);
        if (!settings?.handoff && pollTimer) {
            clearInterval(pollTimer);
            pollTimer = undefined;
        }
    }

    function serial(task) {
        const operation = pending.then(task);
        pending = operation.catch(() => {});
        return operation;
    }

    const pendingChats = new Map();
    const submittingChats = new Set();
    const importing = new Set();
    let notificationWrites = Promise.resolve();
    let syncedNotification;
    let unsupportedNotificationProfile;
    let fileReplyProfile;
    let serverCapabilities;
    let checkingCapabilities;

    function publicAccessError(info) {
        if (info.passwordProtected !== true) return '公共后台正在更新，暂时无法验证访问密码。';
        if (info.passwordConfigured !== true) return '公共后台暂未开放。';
        if (info.passwordRequired !== false) return '此设备需要验证公共后台访问密码。';
        return '';
    }

    function rememberPublicAccess(connection, message) {
        if (connection.mode !== 'public' || !connection.profile || settings?.profile !== connection.profile) return;
        if (publicAccessProblem?.profile === connection.profile && publicAccessProblem.message === message) return;
        if (!message && !publicAccessProblem) return;
        publicAccessProblem = message ? { profile: connection.profile, message } : undefined;
        pendingChats.clear();
        showStatus(message);
        renderSettingsPanel?.();
    }

    async function capabilities(connection, signal) {
        if (serverCapabilities?.profile === connection.profile && Date.now() - serverCapabilities.at < 60_000) return serverCapabilities.info;
        if (!checkingCapabilities || checkingCapabilities.profile !== connection.profile) {
            const check = { profile: connection.profile };
            check.promise = OvoPush.request(connection, '/background/status', 'GET', undefined, { signal }).then(info => {
                if (settings?.profile === connection.profile) serverCapabilities = { profile: connection.profile, info, at: Date.now() };
                if (connection.mode === 'public') rememberPublicAccess(connection, publicAccessError(info));
                return info;
            }).finally(() => { if (checkingCapabilities === check) checkingCapabilities = undefined; });
            checkingCapabilities = check;
        }
        return checkingCapabilities.promise;
    }

    function syncNotification(config, enabled = settings?.pushEnabled === true) {
        const connection = settings;
        if (!connection?.handoff) return Promise.resolve(null);
        const runtime = window.OvoNotificationRuntime;
        const appearance = config || runtime?.current() || runtime?.editable();
        const data = window.OvoNotificationPolicy.settings({ ...appearance, zone: runtime?.zone() });
        const revision = JSON.stringify({ enabled, config: data });
        const operation = notificationWrites.then(async () => {
            if (settings?.profile !== connection.profile) return null;
            if (syncedNotification?.profile === connection.profile && syncedNotification.revision === revision) return true;
            try {
                const result = await scopedRequest(connection, 'notification-settings', { enabled, config: data });
                if (result.saved !== true) throw new Error('服务器未确认保存通知设置');
                syncedNotification = { profile: connection.profile, revision };
                unsupportedNotificationProfile = undefined;
                return true;
            } catch (error) {
                if (error.status === 404) {
                    unsupportedNotificationProfile = connection.profile;
                    return false;
                }
                throw error;
            }
        });
        notificationWrites = operation.catch(() => {});
        return operation;
    }

    function viewingChat() {
        return document.visibilityState === 'visible' && typeof currentChatType !== 'undefined' && currentChatType === 'private'
            && document.getElementById('chat-room-screen')?.classList.contains('active') ? currentChatId : '';
    }

    async function testNotification(appearance) {
        if (!settings || !deviceFor(settings)) throw new Error('请先开启后台推送。');
        const connection = settings;
        await requirePublicAccess(connection);
        return OvoPush.test(connection, connection.deviceId, appearance);
    }

    async function requirePublicAccess(connection, signal) {
        if (connection.mode !== 'public') return;
        const problem = publicAccessError(await capabilities(connection, signal));
        if (problem) throw Object.assign(new Error(problem), { code: 'public_password_required' });
    }

    async function scopedRequest(connection, route, body, options) {
        await requirePublicAccess(connection, options?.signal);
        try {
            return await OvoPush.request(connection, '/background/' + route, 'POST', { profile: connection.profile, ...body }, options);
        } catch (error) {
            if (connection.mode === 'public' && error.code === 'public_password_required') {
                serverCapabilities = undefined;
                rememberPublicAccess(connection, error.message);
            }
            throw error;
        }
    }

    function deviceFor(connection) {
        return connection?.pushEnabled && window.Notification?.permission === 'granted' ? (connection.deviceId || '') : '';
    }

    function storedReplyViews() {
        try { return JSON.parse(localStorage.getItem(replyViewKey) || '{}') || {}; }
        catch (_) { return {}; }
    }

    function storeReplyView(id, scope) {
        if (scope) {
            replyViews.set(id, scope);
            if (replyViews.size > 128) replyViews.delete(replyViews.keys().next().value);
        } else replyViews.delete(id);
        try {
            const stored = storedReplyViews();
            if (scope) stored[id] = scope;
            else delete stored[id];
            localStorage.setItem(replyViewKey, JSON.stringify(Object.fromEntries(Object.entries(stored).slice(-128))));
        } catch (_) { /* The current tab still remembers the reply's view. */ }
    }

    async function supportsMessageReactions(chatId, signal) {
        if (!active(chatId)) return false;
        const connection = settings;
        try {
            const info = await capabilities(connection, signal);
            return connection === settings && info.messageReactions === true;
        } catch (error) {
            if (signal?.aborted) throw error;
            return false;
        }
    }

    async function queuePrepared(chat, prepared, signal, features = {}, diagnostics) {
        const connection = settings;
        if (!connection || pendingChats.has(chat.id) || submittingChats.has(chat.id)) throw new Error('这个聊天已有一条服务器回复在处理');
        if (signal?.aborted) throw signal.reason;
        const id = crypto.randomUUID();
        if (diagnostics?.chatViewScope) storeReplyView(id, diagnostics.chatViewScope);
        pendingChats.set(chat.id, id);
        submittingChats.add(chat.id);
        const appearance = notificationData(chat, connection);
        const body = { id, chat: chat.id, ...appearance, ...features, request: requestPayload(prepared) };
        try {
            if (features.allowChatFiles && fileReplyProfile !== connection.profile) {
                const info = await OvoPush.request(connection, '/background/status', 'GET', undefined, { signal });
                if (info.fileReplies !== true) throw new Error('当前服务器版本不支持后台文件互发，请更新后台服务。');
                fileReplyProfile = connection.profile;
            }
            if (features.stickerRound && !(await capabilities(connection, signal)).roleStickerReplies) {
                throw new Error('当前服务器版本不支持后台偷表情包，请更新后台服务。');
            }
            if (features.locationActor && !(await capabilities(connection, signal)).locationReplies) {
                throw new Error('当前服务器版本不支持后台地点查询，请更新后台服务。');
            }
            if (features.backgroundTools && !(await capabilities(connection, signal)).toolReplies) {
                throw new Error('当前服务器版本不支持后台外部工具，请更新后台服务。');
            }
            if (!features.characterMonologue && window.FollowUpReply?.ensureSettings(chat).enabled && !chat.isBlocked) {
                try {
                    if (!(await capabilities(connection, signal)).followUpReplies) throw new Error('当前服务器版本不支持后台追发，请更新后台服务。');
                    body.followUp = await followUpRule(chat);
                } catch (error) {
                    if (signal?.aborted) throw signal.reason;
                    showStatus(explain(error));
                    if (typeof showToast === 'function') showToast('这次回复仍会发送。后台追发未能准备。');
                }
            }
            body.activity = lastUserActivity(chat);
            const payloadSize = () => new TextEncoder().encode(JSON.stringify(body)).byteLength;
            if (body.alternates?.length && payloadSize() > 4 * 1024 * 1024 - 256) delete body.alternates;
            if (body.followUp && payloadSize() > 4 * 1024 * 1024 - 256) {
                delete body.followUp;
                if (typeof showToast === 'function') showToast('这次回复仍会发送。内容太大，追发将在重开网页后安排。');
            }
            let accepted;
            try { accepted = await scopedRequest(connection, 'jobs', body, { keepalive: true, signal }); }
            catch (error) {
                if (signal?.aborted || error.status) throw error;
                accepted = await scopedRequest(connection, 'jobs', body, { keepalive: true, signal });
            }
            if (accepted.accepted !== id) throw new Error('服务器未确认收到回复任务');
            if (diagnostics && typeof recordChatTokenRequest === 'function') {
                const entry = recordChatTokenRequest(chat, 'private', prepared.body, diagnostics.settings,
                    { ...diagnostics, roundId: id });
                if (entry) {
                    entry.status = 'responded';
                    await saveCharacter(chat.id);
                }
            }
            showStatus('服务器已接单，关闭网页后仍会继续等回复。');
            void refresh();
            return true;
        } catch (error) {
            if (pendingChats.get(chat.id) === id) pendingChats.delete(chat.id);
            throw error;
        } finally { submittingChats.delete(chat.id); }
    }

    function seen() {
        try { return JSON.parse(localStorage.getItem(settingsKey + ':seen') || '[]'); }
        catch (_) { return []; }
    }

    async function applyEvent(item) {
        if (!validId(item.id)) return true;
        const chat = chats().find(character => character.id === item.chat);
        if (!chat) return true;
        const views = window.OvoChatViews;
        const storedViews = storedReplyViews();
        const savedView = replyViews.get(item.id) || (Object.hasOwn(storedViews, item.id) ? storedViews[item.id] : undefined);
        const chatViewScope = savedView || (item.automatic && chat.chatDisplayMode === 'separate'
            ? views?.scope(chat, 'together') : undefined);
        if (item.error && !item.reminder) { feedback('后台回复未完成', item.error, { raw: item.rawError || item.error }); return true; }
        if (typeof item.content !== 'string' && !item.reminder) return false;
        const apply = async () => {
            if (seen().includes(item.id) || chat.history.some(message => message.replyRequestId === item.id)) return true;
            const original = new Set(chat.history);
            const originalUsage = chat._lastTokenUsage;
            const originalRequests = chat._tokenRequests;
            const tokenRecord = originalRequests?.find(record => record.roundId === item.id);
            const tokenState = tokenRecord && { usage: tokenRecord.usage, status: tokenRecord.status };
            let content = item.content || '';
            const notifyLocally = !(item.pushHandled ?? Boolean(deviceFor(settings)));
            if (!notifyLocally) importing.add(chat.id);
            let restoreReminder;
            let restoreCreatedReminders;
            try {
                if (item.reminder) {
                    restoreReminder = window.OvoReminderTasks?.apply(chat, item.reminder, item.id, item.timestamp, notifyLocally);
                    if (!restoreReminder) {
                        // The reminder was removed or changed before its result was imported.
                        return true;
                    }
                }
                if (item.createdReminders?.length) {
                    const imported = window.OvoReminderTasks?.importCreated(chat, item.createdReminders, item.id, item.timestamp);
                    if (imported) restoreCreatedReminders = imported;
                    for (const created of item.createdReminders) {
                        const index = content.lastIndexOf(created.command);
                        if (index !== -1) content = content.slice(0, index) + content.slice(index + created.command.length);
                    }
                }
                if (item.reasoning) content = '<thinking>' + item.reasoning + '</thinking>\n' + content;
                if (item.usage && typeof captureChatTokenUsage === 'function') {
                    const entry = tokenRecord || { id: 'token-' + item.id, roundId: item.id, at: item.startedAt || item.timestamp,
                        scope: item.requestScope || 'background', model: item.requestModel || '', protocol: item.requestProvider || 'openai',
                        details: [], estimatedInput: 0, messageCount: 0, method: '接口实际用量', status: 'responded' };
                    if (!tokenRecord) chat._tokenRequests = [...(originalRequests || []).slice(-29), entry];
                    captureChatTokenUsage(chat, { usage: item.usage }, entry);
                }
                for (const [index, task] of (item.toolActivity || []).entries()) {
                    const id = 'mcp_' + item.id + '_' + index;
                    const label = task.status === 'success' ? '调用完成' : '调用失败';
                    const message = { id, replyRequestId: item.id, type: 'mcp_activity', role: 'assistant', content: label,
                        timestamp: item.timestamp || Date.now(), excludeFromContext: true, mcpActivity: { ...task, id, summary: label } };
                    views?.tag(message, chatViewScope);
                    chat.history.push(message);
                }
                const saved = await (content.trim() ? handleAiReplyContent(content, chat, chat.id, 'private', !!item.automatic, item.characterMonologue === true, {
                    serverJobId: item.id, notifyLocally, allowChatFiles: item.allowChatFiles === true, chatViewScope,
                    roleStickerRound: window.RoleStickerCollection?.restoreRound(chat, item.stickerRound),
                    reactionRound: window.OvoMessageReactions?.restoreRound(item.reactionIds),
                    allowRealLocationLookup: Boolean(item.locationActor),
                    serverLocation: item.location, requestRoundId: item.id, apiStartedAt: item.startedAt || item.timestamp,
                    apiUsage: item.replyIdentity ? { ...item.replyIdentity, elapsedMs: Math.max(0, item.timestamp - item.startedAt) } : undefined
                }) : saveCharacter(chat.id))
                    .catch(error => { console.error('Could not import server reply:', error); return false; });
                if (saved === false) {
                    restoreReminder?.();
                    restoreCreatedReminders?.();
                    chat._lastTokenUsage = originalUsage;
                    chat._tokenRequests = originalRequests;
                    if (tokenRecord) Object.assign(tokenRecord, tokenState);
                    chat.history = chat.history.filter(message => message.replyRequestId !== item.id || original.has(message));
                    if (viewingChat() === chat.id) renderMessages(false, false);
                    return false;
                }
                try { localStorage.setItem(settingsKey + ':seen', JSON.stringify([...seen(), item.id].slice(-128))); } catch (_) {}
                if (item.reminder && item.error) feedback('提醒已送达，角色回复未完成', item.error, { raw: item.rawError || item.error });
                const replies = chat.history.filter(message => !original.has(message));
                if ((item.toolActivity?.length || item.createdReminders?.length) && viewingChat() === chat.id) renderMessages(false, false);
                if (item.followUpIndex && window.FollowUpReply) {
                    const rule = window.FollowUpReply.ensureSettings(chat);
                    if (rule.pending?.id === item.id) rule.pending = null;
                    rule.lastSuccessAt = item.timestamp || Date.now();
                    chat.lastBackgroundMessageAt = rule.lastSuccessAt;
                    await saveCharacter(chat.id);
                } else if (!item.characterMonologue && !item.automatic && !item.managedFollowUp && window.FollowUpReply) {
                    await window.FollowUpReply.scheduleAfterReply(chat.id, replies).catch(() => {});
                }
                return true;
            } finally { importing.delete(chat.id); }
        };
        return navigator.locks?.request ? navigator.locks.request('ovo-background-reply:' + item.id, apply) : apply();
    }

    function requestPayload(prepared) {
        return { endpoint: prepared.endpoint, headers: prepared.headers, body: prepared.body, provider: prepared.provider };
    }

    // 网页重新准备后台任务时，不能复用关闭时间感知前已带日期的提示。
    const lastUserActivity = chat => {
        const id = chat.history?.findLast(message => message.role === 'user' && !message.isReminderMsg)?.id || '';
        return window.OvoChatTime?.enabled(chat) === false ? 'no-time_' + id : id;
    };
    const quietRule = chat => chat.autoReply?.quietHours?.enabled
        ? { start: chat.autoReply.quietHours.start, end: chat.autoReply.quietHours.end, zone: window.OvoNotificationRuntime?.zone() } : null;

    async function followUpRule(chat) {
        const rule = window.FollowUpReply.ensureSettings(chat);
        let sourceError;
        const prepared = await getAiReply(chat.id, 'private', true, false, false, false, {
            prepareOnly: true, serverSchedule: true, backgroundReason: 'followUp', onError: error => { sourceError = error; }
        });
        if (!prepared) throw sourceError || new Error('无法准备追发，请检查角色的接口配置。');
        return { minimum: rule.delayMode === 'fixed' ? rule.fixedDelayMinutes : rule.minDelayMinutes,
            maximum: rule.delayMode === 'fixed' ? rule.fixedDelayMinutes : rule.maxDelayMinutes,
            limit: rule.maxFollowUps, probability: rule.probability, quiet: quietRule(chat),
            ...prepared.features, request: requestPayload(prepared), trigger: prepared.trigger };
    }

    const acknowledgedActivity = new Map();
    const queueActivity = createWriteQueue(false);
    const parkedFollowUps = new Map();
    const reminderSchedules = new Map();
    const reminderRetries = new Map();
    const reminderWarning = '提醒计划暂未同步，稍后会自动重试。';

    // Share a pending pass. Once it starts, allow one more pass to read the latest state.
    function createWriteQueue(serializeAll) {
        const writes = new Map();
        let tail;
        return (key, task) => {
            const queued = writes.get(key);
            if (queued && !queued.started) return queued.promise;
            const entry = { started: false };
            const previous = serializeAll ? tail : queued?.promise;
            entry.promise = (previous?.catch(() => {}) || Promise.resolve()).then(() => {
                entry.started = true;
                return task();
            }).finally(() => {
                if (writes.get(key) === entry) writes.delete(key);
                if (tail === entry.promise) tail = undefined;
            });
            writes.set(key, entry);
            if (serializeAll) tail = entry.promise;
            return entry.promise;
        };
    }

    async function syncReminders(connection, chat) {
        if (!window.OvoReminderTasks) return;
        const enabled = active(chat.id);
        const items = enabled ? window.OvoReminderTasks.items(chat) : [];
        const previous = reminderSchedules.get(chat.id);
        const canReply = enabled && !!chat.charReminderEnabled && !chat.isBlocked;
        const retry = reminderRetries.get(chat.id);
        if (enabled && !items.length && !canReply && previous?.profile !== connection.profile && !retry) return;
        if (!(await capabilities(connection)).reminderSchedules) return;
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const appearance = notificationData(chat, connection);
        // Keep a template for reminders created while offline. Only a scheduled reply needs
        // its context refreshed with every conversation change. Self-tasks never use it.
        const plan = JSON.stringify([connection.profile, enabled, zone, items, canReply, chat.showReminderMsg, appearance,
            canReply && [chat.persona, chat.myPersona, chat.activeNodeId, chat.roleApiBindings, window.OvoChatTime?.enabled(chat),
                db.backgroundApiSettings?.url, db.backgroundApiSettings?.model, db.backgroundApiSettings?.key,
                db.apiSettings?.url, db.apiSettings?.model, db.apiSettings?.key]]);
        const context = canReply && items.some(item => item.type !== 'toSelf')
            ? JSON.stringify([lastUserActivity(chat), chat.history?.at(-1)?.id]) : '';
        if (!retry && previous?.plan === plan && previous.context === context) return;
        // Back off only for the failed plan. Edits and cancellations must go through immediately.
        if (retry?.plan === plan && Date.now() < retry.after) return;
        const postpone = () => {
            const delay = retry?.plan === plan ? Math.min(retry.delay * 2, 120_000) : 15_000;
            reminderRetries.set(chat.id, { plan, delay, after: Date.now() + delay });
        };
        const prepared = canReply ? await getAiReply(chat.id, 'private', true, false, false, false, {
            prepareOnly: true, serverSchedule: true, backgroundReason: 'reminder'
        }) : null;
        if (settings?.profile !== connection.profile || active(chat.id) !== enabled) return;
        try {
            const result = await scopedRequest(connection, 'reminder-schedules', { chat: chat.id, items, zone, enabled, ...appearance,
                showMessage: chat.showReminderMsg !== false, ...prepared?.features, request: prepared && requestPayload(prepared) });
            if (result.saved !== true) throw new Error('服务器未确认保存提醒计划。');
        } catch (error) {
            if (settings?.profile !== connection.profile) return;
            postpone();
            if (!['request_timeout', 'request_aborted', 'network_error'].includes(error.code)
                && ![429, 502, 503, 504].includes(error.status)) throw error;
            showStatus(reminderWarning + explain(error));
            return;
        }
        if (settings?.profile !== connection.profile) return;
        if (canReply && !prepared) postpone();
        else reminderRetries.delete(chat.id);
        if (retry && !reminderRetries.size && statusElement?.textContent.startsWith(reminderWarning)) showStatus('');
        reminderSchedules.set(chat.id, { profile: connection.profile, plan, context,
            ids: new Set(items.map(item => item.id)) });
    }
    async function syncFollowUp(connection, chat) {
        if (!window.FollowUpReply || !(await capabilities(connection)).followUpReplies) return;
        const activity = lastUserActivity(chat);
        const rule = window.FollowUpReply.ensureSettings(chat);
        const stop = !active(chat.id) || !rule.enabled || !!chat.isBlocked;
        const signature = JSON.stringify([connection.profile, activity, stop]);
        if (acknowledgedActivity.get(chat.id) !== signature) {
            await scopedRequest(connection, 'chat-activity', { chat: chat.id, activity, stop }, { keepalive: true });
            if (acknowledgedActivity.has(chat.id)) parkedFollowUps.delete(chat.id);
            acknowledgedActivity.set(chat.id, signature);
        }
        const pending = rule.pending;
        if (stop || !pending || window.FollowUpReply.backgroundInvalid(chat, pending) || parkedFollowUps.get(chat.id) === pending.id) return;
        const preparedRule = await followUpRule(chat);
        if (settings?.profile !== connection.profile || rule.pending !== pending || lastUserActivity(chat) !== activity) return;
        await scopedRequest(connection, 'follow-up', { chat: chat.id, id: pending.id, due: Math.max(pending.dueAt, pending.retryAt || 0),
            rule: preparedRule, ...notificationData(chat, connection) });
        parkedFollowUps.set(chat.id, pending.id);
    }

    function syncChatTasks(chatId) {
        const connection = settings;
        if (!connection?.automationConsent || publicAccessBlocked()) return;
        if (!active(chatId) && !acknowledgedActivity.has(chatId) && !reminderSchedules.has(chatId) && !reminderRetries.has(chatId)) return;
        return queueActivity(JSON.stringify([connection.profile, chatId]), async () => {
            const chat = chats().find(item => item.id === chatId);
            if (!chat || settings?.profile !== connection.profile || publicAccessBlocked()) return;
            const results = await Promise.allSettled([syncFollowUp(settings, chat), syncReminders(settings, chat)]);
            const failure = results.find(result => result.status === 'rejected');
            if (failure) throw failure.reason;
        });
    }

    function notificationData(chat, connection) {
        const runtime = window.OvoNotificationRuntime;
        const config = runtime?.current();
        const deviceId = deviceFor(connection);
        const sender = String(chat.realName || chat.remarkName || '').slice(0, 70);
        const reasoningTags = [chat._cotTagStart, chat._cotTagEnd].every(tag => typeof tag === 'string' && tag.length > 0 && tag.length <= 120)
            ? [chat._cotTagStart, chat._cotTagEnd] : null;
        const statusPattern = chat.statusPanel?.enabled ? chat.statusPanel.regexPattern || '' : '';
        if (config && deviceId && window.OvoNotificationPolicy.resolve(config, chat.id).icon === 'avatar') {
            void runtime.rememberAvatar(chat.id, chat.avatar).catch(() => {});
        }
        return { deviceId, notification: { sender, reasoningTags, statusPattern } };
    }

    const automationSignatures = new Map();
    const queueAutomation = createWriteQueue(true);
    let automationPollAt = 0;
    function syncAutomatic(onlyChat) {
        const connection = settings;
        if (!connection?.automationConsent || publicAccessBlocked()) return Promise.resolve(false);
        const onlyId = onlyChat?.id;
        return queueAutomation(JSON.stringify([connection.profile, onlyId]), async () => {
            if (settings?.profile !== connection.profile || publicAccessBlocked()) return false;
            const current = settings;
            const candidates = onlyId ? chats().filter(chat => chat.id === onlyId) : chats();
            const previousIds = current.automationIds || [];
            const currentIds = new Set(previousIds);
            const version = connection.profile;
            for (const chat of candidates) {
                await syncChatTasks(chat.id);
                const rule = chat.autoReply;
                const enabled = active(chat.id) && rule?.enabled && !chat.isBlocked;
                if (!enabled) {
                    if (currentIds.has(chat.id)) {
                        await scopedRequest(connection, 'automatic-replies', { chat: chat.id, enabled: false });
                        currentIds.delete(chat.id);
                    }
                    automationSignatures.delete(chat.id);
                    continue;
                }
                const fixed = Math.max(1, Math.min(43200, Number(rule.interval) || 60));
                const lo = Math.max(1, Math.min(43200, Number(rule.minInterval) || 60));
                const hi = Math.max(1, Math.min(43200, Number(rule.maxInterval) || 180));
                const minimum = rule.mode === 'random' ? Math.min(lo, hi) : fixed;
                const maximum = rule.mode === 'random' ? Math.max(lo, hi) : fixed;
                const last = chat.history?.at(-1);
                const anchor = Number(last?.timestamp || rule.serverEnabledAt) || 0;
                const signature = notification => JSON.stringify([version, last?.id, anchor, minimum, maximum, notification, chat.persona,
                    chat.myPersona, chat.realName, chat.remarkName, chat.history?.length, chat.chatTimeMode,
                    db.backgroundApiSettings, db.apiSettings, db.apiNodes, db.apiNodeRoutes, chat.roleApiBindings, rule.quietHours,
                    chat.characterMessageReactionsEnabled, chat.roleStickerCollectionEnabled, chat.roleStickerCollection?.map(item => item.id),
                    chat.activeNodeId, chat.realLocation, chat.chatFilesEnabled]);
                if (automationSignatures.get(chat.id) === signature(notificationData(chat, connection))) continue;
                let sourceError;
                const prepared = await getAiReply(chat.id, 'private', true, false, false, false,
                    { prepareOnly: true, serverSchedule: true, onError: error => { sourceError = error; } });
                if (!prepared) throw sourceError || new Error('无法准备自动消息，请检查角色的 API 配置。');
                if (settings?.profile !== connection.profile) return false;
                const notification = notificationData(chat, connection);
                await scopedRequest(connection, 'automatic-replies', { chat: chat.id, enabled: true,
                    revision: crypto.randomUUID(), anchor, minimum, maximum, ...notification,
                    quiet: quietRule(chat),
                    ...prepared.features, request: requestPayload(prepared), trigger: prepared.trigger });
                automationSignatures.set(chat.id, signature(notification));
                currentIds.add(chat.id);
            }
            if (!onlyId) for (const id of currentIds) {
                if (candidates.some(chat => chat.id === id)) continue;
                await scopedRequest(connection, 'automatic-replies', { chat: id, enabled: false });
                currentIds.delete(id);
                automationSignatures.delete(id);
            }
            if (settings?.profile === connection.profile && [...currentIds].join() !== previousIds.join()) saveSettings({ ...settings, automationIds: [...currentIds] });
            return true;
        });
    }

    function ownsAutomatic(id) { return active(id) && !!settings?.automationConsent; }
    function canRefresh(connection) {
        return document.visibilityState === 'visible' ||
            (!!db.magicRoom?.sysNotifEnabled && window.Notification?.permission === 'granted' && !deviceFor(connection));
    }

    const browserToolsInProgress = new Set();
    const pendingToolResults = new Map();
    let lastWaitingTool = '';
    async function handleBrowserTool(connection, tool) {
        if (browserToolsInProgress.has(tool.id) || !validId(tool.id) || document.visibilityState !== 'visible' || viewingChat() !== tool.chat) return;
        if (document.querySelector('dialog[open]')) return;
        const chat = chats().find(item => item.id === tool.chat);
        if (!chat) return;
        browserToolsInProgress.add(tool.id);
        const claim = crypto.randomUUID();
        try {
            const accepted = await scopedRequest(connection, 'tool-claim', { id: tool.id, claim });
            if (accepted.accepted !== true) return;
            let result;
            try {
                const userText = chat.history.find(message => message.id === tool.sourceMessageId)?.content;
                result = await window.mcpManager.executeTool({ chat, actorId: tool.actorId, connectionId: tool.connectionId,
                    toolName: tool.toolName, arguments: tool.args, userText,
                    beforeExecute: async () => settings?.profile === connection.profile &&
                        (await scopedRequest(connection, 'tool-claim', { id: tool.id, claim })).accepted === true,
                    maxResultLength: window.mcpManager.getSettings().maxResultLength });
            } catch (_) { result = { ok: false, error: '网页没有完成外部工具调用。' }; }
            pendingToolResults.set(tool.id, { profile: connection.profile, id: tool.id, claim, result });
            await flushToolResults(connection);
            void refresh();
        } finally { browserToolsInProgress.delete(tool.id); }
    }

    async function flushToolResults(connection) {
        for (const [id, completion] of pendingToolResults) {
            if (completion.profile === connection.profile) {
                await scopedRequest(connection, 'tool-result', { id, claim: completion.claim, result: completion.result }, { keepalive: true });
            }
            pendingToolResults.delete(id);
        }
    }

    function refresh() {
        if (syncing || !settings?.handoff || !canRefresh(settings)) return;
        syncing = true;
        return serial(async () => {
            const current = settings;
            if (!current) return;
            await flushToolResults(current);
            const result = await scopedRequest(current, 'events', { viewing: viewingChat(), fileReplies: true });
            if (settings?.profile !== current.profile || !canRefresh(settings)) return;
            pendingChats.clear();
            for (const task of result.pending || []) pendingChats.set(task.chat, task.id);
            const tools = result.waitingTools || [];
            const currentTool = tools.find(tool => tool.chat === viewingChat());
            if (currentTool) void handleBrowserTool(current, currentTool).catch(error => showStatus(explain(error)));
            else if (tools.length && lastWaitingTool !== tools[0].id && document.visibilityState === 'visible') {
                lastWaitingTool = tools[0].id;
                if (typeof showToast === 'function') showToast('外部工具正在等待处理，请打开原聊天。');
            }

            const acknowledged = [];
            for (const item of result.events || []) if (await applyEvent(item)) acknowledged.push(item.id);
            if (acknowledged.length) {
                await scopedRequest(current, 'ack', { ids: acknowledged, viewing: viewingChat() });
                const stored = storedReplyViews();
                for (const id of acknowledged) if (validId(id) && (replyViews.has(id) || Object.hasOwn(stored, id))) storeReplyView(id);
            }
            if (current.deviceId && syncedNotification?.profile !== current.profile && unsupportedNotificationProfile !== current.profile) {
                void syncNotification().catch(() => {});
            }
            if (Date.now() >= automationPollAt) {
                automationPollAt = Date.now() + 10_000;
                void syncAutomatic().catch(error => showStatus(explain(error)));
            }
        }).catch(error => {
            showStatus(error.code === 'public_password_required' ? error.message : error.status === 401 && settings?.mode === 'public'
                ? '公共连接已过期。停用当前连接后即可重新连接。'
                : '暂时无法连接服务器，OVO 会继续尝试同步。');
        }).finally(() => { syncing = false; });
    }

    async function cancel(chatId) {
        const id = pendingChats.get(chatId);
        if (!settings || !id) return false;
        await scopedRequest(settings, 'cancel', { id });
        pendingChats.delete(chatId);
        if (replyViews.has(id) || Object.hasOwn(storedReplyViews(), id)) storeReplyView(id);
        return true;
    }

    function setup(panel) {
        if (!panel || panel.dataset.ready) return;
        panel.dataset.ready = 'true';
        const field = suffix => panel.querySelector(`#ovo-bg-${suffix}`);
        const part = name => panel.querySelector(`[data-bg-${name}]`);
        statusElement = field('status');
        const url = field('url');
        const key = field('key');
        const appearanceEntry = part('notification-settings');
        const modeInputs = [...panel.querySelectorAll('[name="ovo-bg-mode"]')];
        const picker = part('picker');
        const guide = field('guide');
        const guideTrigger = field('open-guide');
        const guideBody = guide.querySelector('.ovo-bg-guide-body');
        const search = picker.querySelector('input[type="search"]');
        const options = part('options');
        const fields = [url, key, appearanceEntry, field('chats'), field('connect'), field('subscribe'), part('push-retry'), field('test'), field('disconnect'), ...modeInputs];
        let mode = settings ? (settings.mode || 'self') : 'off';
        let selected = new Set(settings?.chats || []);
        let pendingSelection;
        let pushNeedsRetry = false;
        const connectionMode = () => settings ? (settings.mode || 'self') : 'off';
        const name = item => {
            const labels = [item.remarkName, item.realName].map(value => String(value || '').trim());
            return labels.find(value => /[\p{L}\p{N}]/u.test(value)) || labels.find(Boolean) || '未命名角色';
        };
        const filter = () => {
            const value = search.value.trim().toLocaleLowerCase();
            return chats().filter(item => validId(item.id) && (item.realName || item.remarkName) &&
                [name(item), item.realName].some(text => String(text || '').toLocaleLowerCase().includes(value)));
        };
        function render() {
            const connected = connectionMode();
            const accessBlocked = publicAccessBlocked();
            modeInputs.forEach(input => { input.checked = input.value === mode; });
            part('form').hidden = mode === 'off';
            part('off').hidden = mode !== 'off';
            part('off').textContent = accessBlocked ? '公共连接等待验证。' : settings ? '已保存的连接仍在运行。停用后，本机后台照常使用。' : '本机后台照常使用。';
            part('self').hidden = mode !== 'self';
            part('state').textContent = accessBlocked ? '公共 · 待验证' : settings?.handoff ? (connected === 'public' ? '公共 · 已连接' : '自建 · 已连接') : '已关闭';
            part('count').textContent = selected.size ? `已选 ${selected.size} 个` : '全部会话';
            part('privacy').textContent = '点击调用或重回后转交这次回复。已开启自动发送的会话会加密保存所需上下文与 API 凭据，关闭该功能后清除。';
            field('connect').textContent = mode === 'public' && accessBlocked ? '验证访问密码' : !settings || connected !== mode ? (mode === 'public' ? '启用公共后台' : '连接自建后台') : settings.automationConsent ? '应用所选会话' : '启用离线自动消息';
            const showPush = settings?.handoff === true && connected === mode && !accessBlocked;
            const hasPush = Boolean(deviceFor(settings));
            part('push-controls').hidden = !showPush;
            field('subscribe').checked = settings?.pushEnabled === true;
            part('push-retry').hidden = !showPush || hasPush || (!pushNeedsRetry && !settings?.pushEnabled);
            field('test').hidden = !showPush || !hasPush;
            part('push-state').textContent = hasPush ? '已开启。网页关闭后也能收到推送。'
                : (pushNeedsRetry || settings?.pushEnabled) ? '当前设备暂未开通推送，可重试。' : '关闭。需要关页后收通知时再开启。';
            field('disconnect').hidden = !settings;
        }
        function renderPicker() {
            const visible = filter();
            options.replaceChildren();
            for (const item of visible) {
                const label = document.createElement('label');
                const box = document.createElement('input');
                const caption = document.createElement('span');
                box.type = 'checkbox';
                box.value = item.id;
                box.checked = pendingSelection.has(item.id);
                caption.textContent = name(item);
                label.append(box, caption);
                options.append(label);
            }
            if (!visible.length) {
                const empty = document.createElement('p');
                empty.textContent = search.value ? '没有匹配的角色' : '创建私聊后可选择';
                options.append(empty);
            }
            part('select-visible').disabled = !visible.length;
            renderSelection();
        }
        function renderSelection() {
            part('selection').textContent = `已选 ${pendingSelection.size} 个`;
            part('clear').disabled = !pendingSelection.size;
        }
        field('chats').onclick = () => {
            pendingSelection = new Set(selected);
            search.value = '';
            renderPicker();
            options.scrollTop = 0;
            picker.showModal();
            search.focus({ preventScroll: true });
        };
        modeInputs.forEach(input => { input.onchange = () => { mode = input.value; showStatus(''); render(); }; });
        search.oninput = () => { renderPicker(); options.scrollTop = 0; };
        options.onchange = event => {
            const box = event.target;
            if (box.type !== 'checkbox') return;
            if (box.checked) pendingSelection.add(box.value); else pendingSelection.delete(box.value);
            renderSelection();
        };
        part('select-visible').onclick = () => { for (const item of filter()) pendingSelection.add(item.id); renderPicker(); };
        part('clear').onclick = () => { pendingSelection.clear(); renderPicker(); };
        part('cancel').onclick = () => picker.close();
        part('confirm').onclick = () => { selected = pendingSelection; picker.close(); render(); };
        picker.addEventListener('close', () => field('chats').focus({ preventScroll: true }));
        picker.addEventListener('click', event => {
            if (event.target !== picker) return;
            const rect = picker.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) picker.close();
        });
        const copyUpdate = part('copy-update');
        const copyStatus = part('copy-status');
        copyUpdate.onclick = async () => {
            const text = part('update-text').textContent;
            try {
                await navigator.clipboard.writeText(text);
                copyStatus.textContent = '已复制，去和 AI 聊天的地方粘贴就好。';
            } catch {
                copyStatus.textContent = '浏览器没能自动复制，请长按或选中上面的文字，点「复制」。';
            }
            copyStatus.scrollIntoView({ block: 'nearest' });
        };
        guideTrigger.onclick = () => {
            copyStatus.textContent = '';
            guide.showModal();
            guideBody.scrollTop = 0;
            if (!history.state?.ovoBackgroundGuide) history.pushState({ ...history.state, ovoBackgroundGuide: true }, '');
        };
        guide.querySelectorAll('[data-bg-guide-close]').forEach(button => { button.onclick = () => guide.close(); });
        guide.addEventListener('click', event => {
            if (event.target === guide) guide.close();
        });
        window.addEventListener('popstate', () => {
            if (guide.open && !history.state?.ovoBackgroundGuide) guide.close();
        });
        guide.addEventListener('close', () => {
            guideTrigger.focus({ preventScroll: true });
            if (history.state?.ovoBackgroundGuide) history.back();
        });
        if (settings) {
            if (mode === 'self') { url.value = settings.url; key.value = settings.key; }
        }
        renderSettingsPanel = render;
        render();
        function run(action, progress, errorTitle = '操作未完成') {
            return async () => {
                const source = document.activeElement;
                fields.forEach(input => { input.disabled = true; });
                try {
                    showStatus('');
                    feedback(progress, '请稍候。', null, true, source);
                    await action();
                    if (feedbackDialog.dataset.busy === 'true') feedback('操作完成', statusElement?.textContent || '设置已生效。');
                } catch (error) {
                    showStatus(explain(error));
                    feedback(errorTitle, explain(error), error);
                } finally { fields.forEach(input => { input.disabled = false; }); render(); }
            };
        }

        async function setPushEnabled(enabled) {
            const connection = settings;
            if (!connection?.handoff) throw new Error('请先连接服务器后台。');
            await requirePublicAccess(connection);
            if (!enabled) {
                if (await syncNotification(undefined, false) !== true) throw new Error('后台未能确认关闭推送，请重试。');
                saveSettings({ ...settings, pushEnabled: false });
                return;
            }
            if (!('Notification' in window)) throw new Error('当前环境不支持后台推送。iPhone 请先将 OVO 添加到主屏幕并从图标打开。');
            if (Notification.permission === 'default') await Notification.requestPermission();
            if (Notification.permission !== 'granted') throw new DOMException('Notification permission was not granted', 'NotAllowedError');
            const deviceId = await OvoPush.connect(connection);
            if (await syncNotification(undefined, true) !== true) throw new Error('服务器未能确认开启后台推送，请检查服务器版本。');
            saveSettings({ ...settings, deviceId, pushEnabled: true });
        }

        async function connect(password) {
            if (settings && connectionMode() !== mode) throw new Error('请先停用当前连接，再切换后台方式。');
            const publicUrl = window.OVO_PUBLIC_BACKGROUND_URL;
            if (mode === 'public' && !publicUrl) throw new Error('公共服务尚未配置可访问的地址。');
            const previous = settings;
            const values = mode === 'public'
                ? { ...OvoPush.config({ url: publicUrl, key: previous?.key || '', mode }, !previous), mode }
                : { ...OvoPush.config({ url: url.value, key: key.value }), mode };
            if (previous && (previous.url !== values.url || previous.key !== values.key)) throw new Error('请先停用旧服务器，再连接新服务器。');
            const allChats = !selected.size;
            const requested = chats().filter(item => allChats || selected.has(item.id)).map(item => item.id);
            const onboarding = mode === 'public' && !previous;
            const info = await OvoPush.request(values, '/background/status', 'GET', undefined, { anonymous: onboarding });
            if (!info.jobs) throw new Error('该服务不支持原 API 请求接力，请更新自建部署包。');
            if (mode === 'public') {
                const problem = publicAccessError(info);
                if (info.passwordProtected !== true || info.passwordConfigured !== true || (problem && !password)) {
                    if (previous) rememberPublicAccess(previous, problem);
                    throw new Error(problem);
                }
                if (previous && info.passwordRequired !== false) {
                    const result = await OvoPush.request(values, '/background/unlock', 'POST', { profile: previous.profile, password });
                    if (result.verified !== true) throw new Error('服务器未确认密码验证，请重试。');
                }
            }
            const enrollment = previous?.handoff ? null : await OvoPush.request(values, '/background/register', 'POST', onboarding ? { password } : {}, { anonymous: onboarding });
            const current = previous?.handoff ? previous : {
                profile: enrollment.profile,
                deviceId: '', pushEnabled: false, chats: []
            };
            if (!validId(current.profile)) throw new Error('服务器未返回有效后台连接');
            if (onboarding) {
                if (typeof enrollment.key !== 'string' || !/^[\w-]{43}$/.test(enrollment.key)) throw new Error('服务器未返回有效设备凭据');
                values.key = enrollment.key;
            }
            if (mode === 'public') info.passwordRequired = false;
            serverCapabilities = { profile: current.profile, info, at: Date.now() };
            const connection = { ...current, ...values };
            try {
                if (info.reminderSchedules) await scopedRequest(connection, 'chat-scope', { chats: allChats ? [] : requested, allChats });
                saveSettings({ ...connection, handoff: true, chats: requested, allChats, automationConsent: info.automaticReplies === true || current.automationConsent === true });
            } catch (error) {
                if (onboarding) await OvoPush.request(connection, '/background/stop', 'POST', { profile: current.profile }).catch(() => {});
                throw error;
            }
            rememberPublicAccess(connection, '');
            fileReplyProfile = info.fileReplies === true ? current.profile : undefined;
            showStatus('服务器后台已启用。');
            try { await syncAutomatic(); }
            catch (error) { feedback('服务器后台已启用', '有自动消息设置未同步。' + explain(error), error, false, field('connect')); }
            void refresh();
        }

        const connectButton = field('connect');
        const applyConnection = run(() => connect(), '正在启用后台');
        let accessDialog;
        function openPublicAccess() {
            if (!accessDialog) {
                accessDialog = document.createElement('dialog');
                accessDialog.className = 'settings-dialog ovo-bg-result ovo-bg-access';
                accessDialog.setAttribute('aria-labelledby', 'ovo-bg-access-title');
                accessDialog.setAttribute('aria-describedby', 'ovo-bg-access-notice');
                accessDialog.innerHTML = `<form class="settings-dialog-frame">
                    <header class="settings-dialog-header"><h2 id="ovo-bg-access-title">公共后台仅限受邀使用</h2></header>
                    <div class="settings-dialog-body ovo-bg-access-body">
                        <p id="ovo-bg-access-notice">为保护聊天隐私，公共后台暂不对外开放。启用后，服务器会处理生成回复所需的聊天内容和模型访问密钥。确认愿意使用后，请输入访问密码。</p>
                        <label>访问密码 <input type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="256" aria-describedby="ovo-bg-access-result" autofocus></label>
                        <p id="ovo-bg-access-result" role="status" aria-live="polite"></p>
                    </div>
                    <footer class="settings-dialog-footer"><button type="button" class="btn btn-neutral">取消</button><button type="submit" class="btn btn-primary">验证并启用</button></footer>
                </form>`;
                const form = accessDialog.querySelector('form');
                const input = form.querySelector('input');
                const result = form.querySelector('[role=status]');
                const cancelButton = form.querySelector('button[type=button]');
                const submit = form.querySelector('button[type=submit]');
                window.addEventListener('popstate', event => {
                    if (!accessDialog.open || event.state?.ovoPublicAccess) return;
                    if (submit.disabled) history.pushState({ ...history.state, ovoPublicAccess: true }, '');
                    else accessDialog.close();
                });
                cancelButton.onclick = () => accessDialog.close();
                accessDialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
                let backdropPress = false;
                accessDialog.addEventListener('pointerdown', event => { backdropPress = event.target === accessDialog; });
                accessDialog.addEventListener('click', event => {
                    if (backdropPress && event.target === accessDialog && !submit.disabled) accessDialog.close();
                    backdropPress = false;
                });
                accessDialog.addEventListener('close', () => {
                    form.reset();
                    result.textContent = '';
                    input.removeAttribute('aria-invalid');
                    if (!feedbackDialog?.open) connectButton.focus({ preventScroll: true });
                    if (history.state?.ovoPublicAccess) history.back();
                });
                input.oninput = () => { result.textContent = ''; input.removeAttribute('aria-invalid'); };
                form.onsubmit = async event => {
                    event.preventDefault();
                    if (submit.disabled) return;
                    let password = input.value;
                    input.value = '';
                    submit.disabled = cancelButton.disabled = input.readOnly = true;
                    result.textContent = '正在验证…';
                    try {
                        await connect(password);
                        accessDialog.close();
                    } catch (error) {
                        result.textContent = explain(error);
                        if (error.code === 'public_password_incorrect') input.setAttribute('aria-invalid', 'true');
                    } finally {
                        password = '';
                        submit.disabled = cancelButton.disabled = input.readOnly = false;
                        if (accessDialog.open) input.focus({ preventScroll: true });
                        render();
                    }
                };
                document.body.append(accessDialog);
            }
            accessDialog.showModal();
            if (!history.state?.ovoPublicAccess && /^https?:$/.test(location.protocol)) {
                history.pushState({ ...history.state, ovoPublicAccess: true }, '');
            }
        }
        connectButton.onclick = () => {
            if (mode === 'public' && (!settings || connectionMode() === mode) &&
                (!settings || publicAccessBlocked() || !serverCapabilities || publicAccessError(serverCapabilities.info))) openPublicAccess();
            else void applyConnection();
        };
        const changePush = enabled => run(async () => {
            try { await setPushEnabled(enabled); }
            catch (error) { pushNeedsRetry = enabled; throw error; }
            pushNeedsRetry = false;
            void syncAutomatic().catch(() => {});
            showStatus(enabled ? '后台推送已开启。可以发送一次测试。' : '后台推送已关闭。');
        }, '正在更新后台推送', '后台推送设置未完成')();
        field('subscribe').onchange = () => void changePush(field('subscribe').checked);
        part('push-retry').onclick = () => void changePush(true);
        field('test').onclick = run(async () => {
            if (!settings) throw new Error('请先连接服务器。');
            const config = window.OvoNotificationRuntime?.current();
            const result = await testNotification(config?.global);
            showStatus(config && !result.styled ? '服务器已发出通用测试通知。更新后台服务后可测试通知样式。'
                : '推送已受理，请查看手机通知栏确认实际收到。');
        }, '正在发送测试通知');
        field('disconnect').onclick = run(async () => {
            if (!settings) return;
            const old = settings;
            await OvoPush.request(old, '/background/stop', 'POST', { profile: old.profile });
            saveSettings(null);
            pendingChats.clear();

            selected.clear();
            mode = 'off';
            url.value = '';
            key.value = '';
            if (old.deviceId && old.deviceId !== db.magicRoom?.sysNotifPushDeviceId) {
                try { await OvoPush.disconnect(old, old.mode === 'public' ? '' : old.deviceId); }
                catch (_) { showStatus('服务器后台已停用。本机推送订阅未能取消，可在系统中关闭 OVO 通知。'); return; }
            }
            showStatus('已停止服务器自动发送和推送，本机聊天仍可使用。');
        }, '正在停用后台');
    }

    function restoreDraft(input, chatId, type) {
        try {
            const draft = localStorage.getItem(draftPrefix + type + ':' + chatId);
            const managed = active(chatId) && type === 'private';
            if (managed || previousDraftWasManaged || draft !== null) input.value = draft || '';
            previousDraftWasManaged = managed || draft !== null;
        } catch (_) { /* the chat remains available when local storage is full */ }
    }

    function storeDraft(input, chatId, type) {
        if (!active(chatId) || type !== 'private' || !input) return;
        try {
            const key = draftPrefix + type + ':' + chatId;
            if (input.value) localStorage.setItem(key, input.value);
            else localStorage.removeItem(key);
        } catch (_) { /* drafts do not block sending */ }
    }

    function openNotificationChat(chatId, type = 'private') {
        const list = type === 'group' ? (db.groups || []) : chats();
        if (validId(chatId) && list.some(chat => chat.id === chatId)) {
            openChatRoom(chatId, type === 'group' ? 'group' : 'private');
            if (type !== 'group') void refresh();
        }
    }

    function init() {
        settings = readSettings();
        updatePolling();
        window.addEventListener('online', refresh);
        window.addEventListener('storage', event => {
            if (event.key !== settingsKey && event.key !== null) return;
            const current = readSettings();
            if (current?.profile !== settings?.profile) publicAccessProblem = undefined;
            settings = current;
            renderSettingsPanel?.();
            pendingChats.clear();
            updatePolling();
            void refresh();
        });
        document.addEventListener('visibilitychange', () => { renderSettingsPanel?.(); void refresh(); });
        navigator.serviceWorker?.addEventListener('message', event => {
            if (event.data?.type === 'OVO_BACKGROUND_OPEN') openNotificationChat(event.data.chat, event.data.chatType);
        });
        const url = new URL(location.href);
        const route = /^#ovo(BackgroundChat|NotificationGroup)=([A-Za-z0-9_-]{1,128})$/.exec(url.hash);
        if (route) {
            url.hash = '';
            history.replaceState(history.state, '', url);
            openNotificationChat(route[2], route[1] === 'NotificationGroup' ? 'group' : 'private');
        }
        void refresh();
    }

    window.OvoServerBackground = { init, setup, active, supportsMessageReactions, queuePrepared, cancel, storeDraft, restoreDraft, refresh,
        hasPending: id => pendingChats.has(id) || submittingChats.has(id),
        syncNotification, testNotification, syncAutomatic, syncChatTasks, ownsAutomatic, feedback, explain,
        hasNotificationDevice: () => Boolean(deviceFor(settings)),
        ownsFollowUp: (id, task) => active(id) && parkedFollowUps.get(id) === task,
        ownsReminder: (id, task) => active(id) && reminderSchedules.get(id)?.profile === settings?.profile
            && reminderSchedules.get(id)?.ids.has(task),
        legacyPreview: () => settings?.handoff && typeof settings.preview === 'boolean' ? settings.preview : null,
        notificationNeedsUpdate: () => !!settings?.profile && settings.profile === unsupportedNotificationProfile,
        suppressLocalNotification: id => importing.has(id) };
})();
