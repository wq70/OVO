// --- 消息版本管理模块 (js/modules/msg_version.js) ---
// 重说时保存的AI回复版本存储在用户消息的 _regenVersions 数组中
// 每个版本: { replies: [{content, role, senderId, timestamp, parts}], savedAt }

const MsgVersion = {
    init() {
        this.bindEvents();
    },

    bindEvents() {
        const entryBtn = document.getElementById('msg-version-btn');
        if (entryBtn) {
            entryBtn.addEventListener('click', () => {
                if (currentChatType === 'group') return GroupReplyVersions.open(this._getChat(), entryBtn);
                this.openVersionModal();
                if (typeof showPanel === 'function') showPanel('none');
            });
        }

        const closeBtn = document.getElementById('msg-version-close-btn');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                document.getElementById('msg-version-modal').classList.remove('visible');
            });
        }

        const modal = document.getElementById('msg-version-modal');
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('visible');
            });
        }

        const detailBackBtn = document.getElementById('msg-version-detail-back-btn');
        if (detailBackBtn) {
            detailBackBtn.addEventListener('click', () => {
                document.getElementById('msg-version-detail-modal').classList.remove('visible');
                document.getElementById('msg-version-modal').classList.add('visible');
                this.renderVersionList();
            });
        }

        const detailModal = document.getElementById('msg-version-detail-modal');
        if (detailModal) {
            detailModal.addEventListener('click', (e) => {
                if (e.target === detailModal) detailModal.classList.remove('visible');
            });
        }

        const regenCancelBtn = document.getElementById('regen-save-cancel-btn');
        if (regenCancelBtn) {
            regenCancelBtn.addEventListener('click', () => {
                document.getElementById('regen-save-confirm-modal').classList.remove('visible');
            });
        }
        const regenModal = document.getElementById('regen-save-confirm-modal');
        if (regenModal) {
            regenModal.addEventListener('click', (e) => {
                if (e.target === regenModal) regenModal.classList.remove('visible');
            });
        }
    },

    _getChat() {
        return (currentChatType === 'private')
            ? db.characters.find(c => c.id === currentChatId)
            : db.groups.find(g => g.id === currentChatId);
    },

    /** 获取有重说版本的用户消息列表 */
    getMessagesWithVersions() {
        const chat = this._getChat();
        if (!chat || !chat.history) return [];
        return chat.history.filter(m => m._regenVersions && m._regenVersions.length > 0);
    },

    /** 恢复某个版本：删除当前AI回复，插入旧版本的回复 */
    async restoreVersion(userMsgId, versionIndex) {
        const chat = this._getChat();
        if (!chat) return;
        const userMsgIdx = chat.history.findIndex(m => m.id === userMsgId);
        if (userMsgIdx === -1) return;
        const userMsg = chat.history[userMsgIdx];
        if (!userMsg._regenVersions || !userMsg._regenVersions[versionIndex]) return;

        const version = userMsg._regenVersions[versionIndex];
        const views = currentChatType === 'private' && chat.history.some(message => message.chatView) ? window.OvoChatViews : null;
        const entries = views?.entries(chat);
        const anchor = entries?.find(entry => entry.message === userMsg);
        const currentRepliesByView = new Set();
        if (anchor) {
            const start = entries.indexOf(anchor);
            for (const entry of entries.slice(start + 1)) {
                const { message } = entry;
                if (entry.view !== anchor.view || entry.nodeId !== anchor.nodeId) continue;
                if (message.role === 'user' || message.isNodeBoundary) break;
                if (!message.isCharacterRemarkNotice && !isNodeArchiveNotice(message)) currentRepliesByView.add(message);
            }
        }

        // 找到当前AI回复的范围（从用户消息之后到下一个用户消息之前）
        let endIdx = chat.history.length;
        for (let i = userMsgIdx + 1; i < chat.history.length; i++) {
            if (!anchor && (chat.history[i].role === 'user' || (chat.history[i].isNodeBoundary && chat.history[i].nodeAction === 'start'))) {
                endIdx = i;
                break;
            }
        }

        // 保存当前AI回复为新版本（如果和已有版本不同）
        const currentReplies = [];
        for (let i = userMsgIdx + 1; i < endIdx; i++) {
            if (chat.history[i].isCharacterRemarkNotice) continue;
            if (anchor && !currentRepliesByView.has(chat.history[i])) continue;
            currentReplies.push({
                content: chat.history[i].content,
                role: chat.history[i].role,
                senderId: chat.history[i].senderId,
                timestamp: chat.history[i].timestamp,
                ...views?.versionFields(chat.history[i]),
                parts: chat.history[i].parts ? JSON.parse(JSON.stringify(chat.history[i].parts)) : undefined,
                interactive: chat.history[i].interactive ? JSON.parse(JSON.stringify(chat.history[i].interactive)) : undefined,
                ...window.OvoChatFiles?.versionFields(chat.history[i]),
                ...window.OvoChatForward?.versionFields(chat.history[i]),
                ...window.PollSystem?.versionFields(chat.history[i]),
                ...window.CharacterGroupInvites?.versionFields(chat.history[i]),
                ...window.MusicTogetherChat?.versionFields(chat.history[i]),
                ...window.OvoCoRead?.versionFields(chat.history[i]),
                ...window.OvoTavernBridge?.versionFields(chat.history[i])
            });
        }
        if (currentReplies.length > 0) {
            const baseKey = window.OvoChatFiles?.versionKey || (messages => messages.map(message => message.content).join(''));
            const versionKey = messages => window.OvoChatForward?.versionKey(messages, baseKey) ?? baseKey(messages);
            const currentContent = versionKey(currentReplies);
            const alreadySaved = userMsg._regenVersions.some(v => versionKey(v.replies) === currentContent);
            if (!alreadySaved) {
                userMsg._regenVersions.push({
                    replies: currentReplies,
                    savedAt: Date.now()
                });
            }
        }

        const currentMessages = anchor ? [...currentRepliesByView] : chat.history.slice(userMsgIdx + 1, endIdx);
        const notices = currentMessages.filter(message => message.isCharacterRemarkNotice);
        window.PollSystem?.undoActions(chat, currentMessages.filter(message => !message.isCharacterRemarkNotice));

        // 插入旧版本的回复
        const newMsgs = version.replies.map(r => ({
            id: generateUUID(),
            content: r.content,
            role: r.role,
            senderId: r.senderId,
            timestamp: r.timestamp,
            ...views?.versionFields(r),
            parts: r.parts ? JSON.parse(JSON.stringify(r.parts)) : undefined,
            interactive: r.interactive ? JSON.parse(JSON.stringify(r.interactive)) : undefined,
            ...window.OvoChatFiles?.versionFields(r),
            ...window.OvoChatForward?.versionFields(r),
            ...window.PollSystem?.versionFields(r),
            ...window.CharacterGroupInvites?.versionFields(r),
            ...window.MusicTogetherChat?.versionFields(r),
                ...window.OvoCoRead?.versionFields(r),
            ...window.OvoTavernBridge?.versionFields(r)
        }));
        if (anchor) for (const message of newMsgs) views.tag(message, { view: anchor.view, nodeId: anchor.nodeId });
        const restoredMessages = notices.length ? [...newMsgs, ...notices].sort((a, b) => a.timestamp - b.timestamp) : newMsgs;
        if (anchor) chat.history = chat.history.filter(message => !currentRepliesByView.has(message));
        chat.history.splice(userMsgIdx + 1, anchor ? 0 : currentMessages.length, ...restoredMessages);
        window.PollSystem?.replayActions(chat, newMsgs);

        if (currentChatType === 'private' && typeof recalculateChatStatus === 'function') {
            recalculateChatStatus(chat);
        }

        await saveData();
        if (typeof renderMessages === 'function') {
            currentPage = 1;
            renderMessages(false, true);
        }
    },

    /** 删除某个版本 */
    async deleteVersion(userMsgId, versionIndex) {
        const chat = this._getChat();
        if (!chat) return;
        const msg = chat.history.find(m => m.id === userMsgId);
        if (!msg || !msg._regenVersions) return;
        msg._regenVersions.splice(versionIndex, 1);
        if (msg._regenVersions.length === 0) delete msg._regenVersions;
        await saveData();
    },

    openVersionModal() {
        this.renderVersionList();
        document.getElementById('msg-version-modal').classList.add('visible');
    },

    renderVersionList() {
        const container = document.getElementById('msg-version-list');
        const messages = this.getMessagesWithVersions();

        if (messages.length === 0) {
            container.innerHTML = '<div class="msg-version-empty">暂无保存的消息版本<br><span style="font-size:12px;color:var(--ovo-night-muted, #bbb);">开启「保留重说消息」后，重说时可保存旧版本</span></div>';
            return;
        }

        const chat = this._getChat();
        container.innerHTML = '';

        messages.forEach(msg => {
            const card = document.createElement('div');
            card.className = 'msg-version-card';

            let senderName = '';
            if (msg.role === 'user') {
                senderName = (currentChatType === 'private') ? (chat.myName || '我') : '我';
            }

            const preview = (msg.content || '').replace(/\[.*?\]/g, '').trim().substring(0, 50);
            const time = new Date(msg.timestamp);
            const timeStr = `${time.getMonth()+1}/${time.getDate()} ${String(time.getHours()).padStart(2,'0')}:${String(time.getMinutes()).padStart(2,'0')}`;

            card.innerHTML = `
                <div class="msg-version-card-header">
                    <span class="msg-version-card-role">${senderName || '我'} · ${timeStr}</span>
                    <span class="msg-version-card-count">${msg._regenVersions.length} 个旧版本</span>
                </div>
                <div class="msg-version-card-preview">${this._escapeHtml(preview || '[消息]')}…</div>
            `;

            card.addEventListener('click', () => {
                document.getElementById('msg-version-modal').classList.remove('visible');
                this.openDetailModal(msg.id);
            });

            container.appendChild(card);
        });
    },

    openDetailModal(userMsgId) {
        const chat = this._getChat();
        if (!chat) return;
        const msg = chat.history.find(m => m.id === userMsgId);
        if (!msg || !msg._regenVersions) return;

        // 获取角色名
        let charName = '';
        if (currentChatType === 'private') {
            charName = chat.remarkName || '角色';
        } else {
            charName = 'AI';
        }

        document.getElementById('msg-version-detail-title').textContent = `重说版本记录`;
        const container = document.getElementById('msg-version-detail-list');
        container.innerHTML = '';

        // 显示用户消息作为上下文
        const userPreview = (msg.content || '').replace(/\[.*?\]/g, '').trim();
        const ctxDiv = document.createElement('div');
        ctxDiv.style.cssText = 'background:#f0f4ff;border-radius:10px;padding:10px 12px;margin-bottom:14px;font-size:12px;color:#666;';
        ctxDiv.innerHTML = `<span style="color:var(--primary-color);font-weight:600;">我的消息：</span>${this._escapeHtml(userPreview.substring(0, 80))}`;
        container.appendChild(ctxDiv);

        // 当前AI回复
        const userMsgIdx = chat.history.findIndex(m => m.id === userMsgId);
        let endIdx = chat.history.length;
        for (let i = userMsgIdx + 1; i < chat.history.length; i++) {
            if (chat.history[i].role === 'user' || (chat.history[i].isNodeBoundary && chat.history[i].nodeAction === 'start')) {
                endIdx = i;
                break;
            }
        }
        const currentReplies = chat.history.slice(userMsgIdx + 1, endIdx);
        if (currentReplies.length > 0) {
            const currentItem = document.createElement('div');
            currentItem.className = 'msg-version-item active';
            const currentText = currentReplies.map(r => (r.content || '').replace(/\[.*?\]/g, '').trim()).join('\n');
            currentItem.innerHTML = `
                <div class="msg-version-item-header">
                    <span class="msg-version-item-label">当前回复 <span class="msg-version-active-badge">使用中</span></span>
                </div>
                <div class="msg-version-item-content">${this._escapeHtml(currentText)}</div>
            `;
            container.appendChild(currentItem);
        }

        // 历史版本（倒序，最新在前）
        const sorted = msg._regenVersions.map((v, i) => ({ ...v, _index: i })).reverse();

        sorted.forEach(ver => {
            const item = document.createElement('div');
            item.className = 'msg-version-item';
            const verText = ver.replies.map(r => (r.content || '').replace(/\[.*?\]/g, '').trim()).join('\n');
            const timeStr = this._formatTime(ver.savedAt);

            item.innerHTML = `
                <div class="msg-version-item-header">
                    <span class="msg-version-item-label">旧版本 ${ver._index + 1}</span>
                    <span class="msg-version-item-time">保存于 ${timeStr}</span>
                </div>
                <div class="msg-version-item-content">${this._escapeHtml(verText)}</div>
                <div class="msg-version-item-actions">
                    <button class="btn btn-small btn-danger msg-ver-delete-btn">删除</button>
                    <button class="btn btn-small btn-primary msg-ver-switch-btn">恢复此版本</button>
                </div>
            `;

            item.querySelector('.msg-ver-switch-btn').addEventListener('click', async (e) => {
                e.stopPropagation();
                await this.restoreVersion(userMsgId, ver._index);
                document.getElementById('msg-version-detail-modal').classList.remove('visible');
                showToast('已恢复到选定版本');
            });

            item.querySelector('.msg-ver-delete-btn').addEventListener('click', async (e) => {
                e.stopPropagation();
                if (confirm('确定删除此版本？')) {
                    await this.deleteVersion(userMsgId, ver._index);
                    this.openDetailModal(userMsgId);
                    showToast('版本已删除');
                }
            });

            container.appendChild(item);
        });

        document.getElementById('msg-version-detail-modal').classList.add('visible');
    },

    _formatTime(ts) {
        const d = new Date(ts);
        return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
    },

    _escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
};

window.MsgVersion = MsgVersion;

// 群聊的整轮与成员版本沿用原来的两种存储格式。只按本轮内的位置替换，不移动其他成员的消息。
const GroupReplyVersions = (() => {
    const thought = m => m.isThinking || (m.role === 'assistant' && /^\s*<think(?:ing)?>/i.test(m.content));
    const hasReply = messages => messages.some(m => !thought(m) && (m.pollAction || !m.hiddenFromDisplay));
    const field = memberId => memberId ? '_memberRegenVersions' : '_regenVersions';
    const versions = (anchor, memberId) => (anchor[field(memberId)] || []).filter(v => !memberId || v.memberId === memberId);
    const current = group => currentChatType === 'group' && currentChatId === group.id && db.groups.includes(group);
    const busy = group => isGenerating || isChatReplyBusy(group.id, 'group') || window.MemberApiRuntime?.isBusy?.(group.id);
    const memberName = (group, id) => {
        const member = group.members.find(m => m.id === id);
        return member?.groupNickname || member?.realName;
    };

    function round(group, anchor, memberId) {
        const start = group.history.indexOf(anchor);
        if (start < 0) return null;
        const messages = [], slots = [];
        let skipped = 0, end = start + 1;
        for (; end < group.history.length; end++) {
            const m = group.history[end];
            if (m.role === 'user' || (m.isNodeBoundary && m.nodeAction === 'start')) break;
            const actor = m.senderId || m.pollNotice?.actorId;
            if ((m.role === 'assistant' || m.role === 'char' || (m.pollNotice && actor !== 'user_me') || m.type === 'poke' || thought(m))
                && !m.isCharacterRemarkNotice && (!memberId || actor === memberId)) {
                messages.push(m);
                slots.push(skipped);
            } else skipped++;
        }
        return { group, anchor, memberId, messages, slots, start, end };
    }

    function remember(state) {
        const { anchor, memberId, messages, slots } = state;
        if (!hasReply(messages)) return;
        const prior = anchor[field(memberId)] || [];
        const last = versions(anchor, memberId).at(-1);
        if (last && JSON.stringify(last.messages || last.replies) === JSON.stringify(messages)
            && JSON.stringify(last.slots) === JSON.stringify(slots)) return;
        const copy = structuredClone(messages);
        const version = memberId ? { memberId, at: Date.now(), messages: copy, slots }
            : { savedAt: Date.now(), replies: copy, slots };
        anchor[field(memberId)] = [...prior, version];
    }

    // 投票撤销、重放会改写早先的投票卡。先在副本上处理，保存失败可以退回原记录。
    function withoutReplies(state) {
        const { group, messages } = state;
        const remove = new Set(messages);
        const draft = { ...group, history: group.history.filter(m => !remove.has(m))
            .map(m => m.poll ? { ...m, poll: structuredClone(m.poll) } : m) };
        window.PollSystem?.undoActions(draft, messages);
        return draft;
    }

    async function replace(state, additions, savedSlots, saveVersion) {
        const { group, anchor, memberId, messages, slots, start, end } = state;
        const old = group.history;
        const next = withoutReplies(state);
        const rest = next.history.slice(start + 1, next.history.length - (old.length - end));
        const slotCount = rest.length;
        const visibleSlots = slots.filter((_, i) => !thought(messages[i]));
        let index = 0, previous = 0;
        additions.forEach((m, i) => {
            // 旧版成员记录没有保存原位置，按当时的发言时间推断。
            let slot = savedSlots?.[i];
            if (slot == null && savedSlots === null && m.timestamp) {
                slot = rest.filter(other => other.timestamp <= m.timestamp).length;
            }
            if (slot == null) slot = visibleSlots[Math.min(index, visibleSlots.length - 1)] ?? slots[0] ?? slotCount;
            if (!thought(m)) index++;
            previous = Math.min(slotCount, Math.max(previous, slot));
            next.history.splice(start + 1 + previous + i, 0, m);
        });
        window.PollSystem?.replayActions(next, additions);
        const nextAnchor = next.history[start];
        const key = field(memberId);
        const previousVersions = nextAnchor[key];
        if (saveVersion) remember({ ...state, anchor: nextAnchor });
        const keep = new Set(next.history.filter(thought).slice(-50));
        group.history = next.history.filter(m => !thought(m) || keep.has(m));
        const assigned = group.history;
        const length = assigned.length;
        try {
            if (await saveGroup(group.id) === false) throw new Error('群聊保存失败');
            return true;
        } catch (error) {
            if (group.history === assigned) group.history = old.concat(assigned.slice(length));
            if (previousVersions) nextAnchor[key] = previousVersions;
            else delete nextAnchor[key];
            console.error('群聊回复保存失败', error);
            return false;
        }
    }

    async function prepare(group, anchor, memberId = '', keep, trigger = regenerateBtn) {
        const state = round(group, anchor, memberId);
        if (!state || state.end !== group.history.length || (!memberId && !hasReply(state.messages))) {
            showToast('没有可重回的回复');
            return null;
        }
        const original = group.history.slice(state.start);
        const unchanged = () => db.groups.includes(group) && group.history.length === state.start + original.length
            && original.every((m, i) => group.history[state.start + i] === m);
        if (keep === undefined && hasReply(state.messages) && (group.keepRegenVersions ?? !!memberId)) {
            keep = await confirmSave(group, memberId, trigger);
            if (keep == null) return null;
        }
        if (!current(group) || busy(group) || !unchanged()) return null;
        const draft = withoutReplies(state);
        const before = new Set(draft.history);
        return {
            group, draft, committed: false,
            async commit(work, options) {
                const additions = work.history.filter(m => !before.has(m));
                if (!unchanged()) throw new DOMException('群消息已变化，已保留原回复', 'AbortError');
                if (!hasReply(additions)) throw new Error('本轮没有可用的群聊回复');
                for (const message of additions) {
                    if (memberId) {
                        message.senderId = memberId;
                        message.memberApiRoundId = options.memberApiRoundId;
                    }
                    if (options.requestRoundId) message.replyRequestId = options.requestRoundId;
                }
                this.committed = await replace(state, additions, undefined, keep);
                return this.committed;
            }
        };
    }

    function preview(group, message) {
        if (thought(message) || message.hiddenFromDisplay || message.pollNotice || message.type === 'poll_action') return '';
        const text = String(message.content || '').trim();
        const match = text.match(/^\[([^\]\n]+?)的(?:消息|回复)[：:]([\s\S]*)\]$/);
        const name = message.role === 'user' ? '' : memberName(group, message.senderId) || match?.[1];
        let body = match ? match[2] : text;
        if (message.poll) body = '投票「' + message.poll.question + '」';
        if (message.interactive || /^<uwuxjc\b/i.test(text)) body = '[互动页面]';
        if (/^\[Private(?:-End)?:/i.test(text)) body = '[群内私聊]';
        return (name ? name + '：' : '') + (body || '[消息]');
    }

    const node = (tag, cls, text) => {
        const element = document.createElement(tag);
        element.className = cls;
        if (text != null) element.textContent = text;
        return element;
    };
    const button = (text, cls, click) => {
        const btn = node('button', 'btn ' + cls, text);
        btn.type = 'button';
        btn.onclick = click;
        return btn;
    };

    // 每一层都使用原生弹窗，浏览器返回、遮罩、取消和 Esc 只关闭最上层。
    let top = null, serial = 0;
    function panel(title, trigger, build) {
        return new Promise(resolve => {
            if (trigger && trigger.tabIndex < 0) trigger.tabIndex = -1;
            const parent = top;
            const dialog = node('dialog', 'group-version-dialog');
            const key = 'group-version-' + ++serial;
            const heading = node('h3', '', title);
            heading.id = key;
            dialog.setAttribute('aria-labelledby', key);
            const body = node('div', 'group-version-body');
            const footer = node('div', 'group-version-footer');
            const status = node('div', 'group-version-status');
            status.setAttribute('role', 'status');
            dialog.append(heading, body, status, footer);
            let closing = false;
            const state = { body, footer, status, dialog, close, busy: false };
            function push() {
                try { history.pushState({ ...history.state, groupReplyPanel: key }, ''); } catch {}
            }
            function onBack(event) {
                if (top !== state || event.state?.groupReplyPanel === key) return;
                event.stopImmediatePropagation();
                if (state.busy) push();
                else close(null, true);
            }
            function close(value = null, back = false) {
                if (closing || top !== state || state.busy) return;
                closing = true;
                window.removeEventListener('popstate', onBack, true);
                const finish = () => {
                    top = parent;
                    dialog.close();
                    dialog.remove();
                    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
                    resolve(value);
                };
                if (!back && history.state?.groupReplyPanel === key) {
                    window.addEventListener('popstate', finish, { once: true, capture: true });
                    history.back();
                } else finish();
            }
            build(state);
            dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
            dialog.addEventListener('click', event => {
                event.stopPropagation();
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
            });
            document.body.append(dialog);
            top = state;
            dialog.showModal();
            push();
            window.addEventListener('popstate', onBack, true);
        });
    }

    function chooseMember(candidates) {
        return panel('选择要重回的成员', regenerateBtn, ({ body, footer, close }) => {
            if (!candidates.length) body.append(node('p', '', '当前没有可发言的成员'));
            for (const member of candidates) {
                body.append(button(member.groupNickname || member.realName || '群成员', 'msg-version-card', () => close(member.id)));
            }
            footer.append(button('取消', 'btn-secondary', () => close()));
        });
    }

    function confirmSave(group, memberId, trigger) {
        const name = memberName(group, memberId);
        return panel('保留当前回复？', trigger, ({ body, footer, close }) => {
            body.append(node('p', '', name ? '是否保存' + name + '的当前回复？其他成员的发言会保留。' : '是否将本轮所有成员的回复保存到「版本」？'));
            footer.append(button('保存并重说', 'btn-primary', () => close(true)),
                button('直接重说', 'btn-secondary', () => close(false)), button('取消', 'btn-neutral', () => close()));
        });
    }

    function displayText(group, messages) {
        return messages.map(m => preview(group, m)).filter(Boolean).join('\n') || '暂无可预览的发言';
    }

    function details(group, anchorId, memberId, trigger) {
        const name = memberId ? memberName(group, memberId) || '已离群成员' : '整轮回复';
        return panel(name + ' · 版本记录', trigger, state => {
            const { body, footer, close, status } = state;
            footer.append(button('返回', 'btn-secondary', () => close()));
            const anchor = group.history.find(m => m.id === anchorId);
            const selected = round(group, anchor, memberId);
            if (!selected) return;
            body.append(node('div', 'group-version-question', preview(group, anchor).slice(0, 100)));
            const add = (title, messages, version) => {
                const item = node('div', 'msg-version-item' + (version ? '' : ' active'));
                item.append(node('div', 'msg-version-item-header', title),
                    node('div', 'msg-version-item-content', displayText(group, messages)));
                body.append(item);
                if (!version) return;
                const actions = node('div', 'msg-version-item-actions');
                item.append(actions);
                const canEdit = () => {
                    if (state.busy || top !== state) return false;
                    if (busy(group)) { status.textContent = '请等本轮回复结束后再操作'; return false; }
                    if (!current(group) || !group.history.includes(anchor) || !versions(anchor, memberId).includes(version)) {
                        status.textContent = '群消息已变化，请重新打开版本记录';
                        return false;
                    }
                    status.textContent = '';
                    return true;
                };
                const remove = button('删除', 'btn-danger', async () => {
                    if (!canEdit()) return;
                    const yes = await panel('删除这个旧版本？', remove, box => {
                        box.body.append(node('p', '', '当前聊天内容会保留，删除后无法恢复这个旧版本。'));
                        box.footer.append(button('取消', 'btn-secondary', () => box.close()), button('确认删除', 'btn-danger', () => box.close(true)));
                    });
                    if (!yes || !canEdit()) return;
                    state.busy = true;
                    const key = field(memberId);
                    const list = anchor[key];
                    anchor[key] = list.filter(v => v !== version);
                    if (!anchor[key].length) delete anchor[key];
                    let saved = false;
                    try { saved = await saveGroup(group.id) !== false; } catch {} finally { state.busy = false; }
                    if (!saved) {
                        anchor[key] = list;
                        status.textContent = '删除未保存，已保留旧版本';
                        return;
                    }
                    item.remove();
                    if (!versions(anchor, memberId).length) close('deleted');
                    else footer.firstChild.focus({ preventScroll: true });
                });
                const restore = button('恢复此版本', 'btn-primary', async () => {
                    if (!canEdit()) return;
                    const live = round(group, anchor, memberId);
                    const records = structuredClone(messages);
                    for (const m of records) {
                        m.id ||= generateUUID();
                        if (thought(m)) { m.isThinking = true; m.isContextDisabled = true; }
                    }
                    state.busy = true;
                    let saved = false;
                    try { saved = await replace(live, records, version.slots || null, true); }
                    finally { state.busy = false; }
                    if (!saved) { status.textContent = '恢复未保存，已保留当前回复'; return; }
                    if (current(group)) {
                        currentPage = 1;
                        renderMessages(false, true);
                        renderChatList();
                    }
                    close('restored');
                });
                actions.append(remove, restore);
            };
            add('当前回复', selected.messages);
            for (const version of versions(anchor, memberId).reverse()) {
                add('保存于 ' + new Date(version.at || version.savedAt).toLocaleString(), version.messages || version.replies, version);
            }
        });
    }

    async function open(group, trigger, directMemberId) {
        if (!current(group) || top) return;
        const anchor = group.history.findLast(m => m.role === 'user' && !m.excludeFromContext);
        if (directMemberId && anchor) {
            await details(group, anchor.id, directMemberId, trigger);
            if (trigger?.isConnected && !versions(anchor, directMemberId).length) {
                window.MemberApiRuntime?.draw(group);
                document.getElementById('msg-version-btn')?.focus({ preventScroll: true });
            }
            return;
        }
        await panel('群聊消息版本', trigger, ({ body, footer, close }) => {
            footer.append(button('关闭', 'btn-secondary', () => close()));
            function draw() {
                body.replaceChildren();
                for (const msg of [...group.history].reverse()) {
                    const ids = new Set((msg._memberRegenVersions || []).map(v => v.memberId));
                    if (msg._regenVersions?.length) ids.add('');
                    for (const memberId of ids) {
                        const label = memberId ? memberName(group, memberId) || '已离群成员' : '整轮回复';
                        const card = node('button', 'msg-version-card');
                        card.type = 'button';
                        const header = node('span', 'msg-version-card-header');
                        header.append(node('span', 'msg-version-card-role', label + ' · ' + MsgVersion._formatTime(msg.timestamp)),
                            node('span', 'msg-version-card-count', versions(msg, memberId).length + ' 个旧版本'));
                        card.append(header, node('span', 'msg-version-card-preview', preview(group, msg).slice(0, 80)));
                        card.onclick = async () => {
                            const result = await details(group, msg.id, memberId, card);
                            if (result === 'restored') return close();
                            const count = versions(msg, memberId).length;
                            if (count) header.lastChild.textContent = count + ' 个旧版本';
                            else {
                                card.remove();
                                if (!body.childElementCount) draw();
                                footer.firstChild.focus({ preventScroll: true });
                            }
                        };
                        body.append(card);
                    }
                }
                if (!body.childElementCount) body.append(node('div', 'msg-version-empty', '暂无旧版本。开启群聊设置里的「保留重说消息」，重回时选择「保存并重说」。'));
            }
            draw();
        });
        window.MemberApiRuntime?.draw(group);
    }
    return { prepare, open, chooseMember };
})();
window.GroupReplyVersions = GroupReplyVersions;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => MsgVersion.init());
} else {
    MsgVersion.init();
}
