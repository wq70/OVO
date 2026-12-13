(function () {
    const inviteType = 'character_group_invite';
    const groupAction = '保存角色群聊';
    const decisions = () => db.characterRelationships?.groupInviteDecisions || {};
    const model = () => window.CharacterRelationships;
    const text = (value, limit = 80) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
    const keyOf = value => text(value).normalize('NFKC').toLowerCase();
    const groupName = value => typeof value === 'string' && value.trim().length <= 80 && !/[\[\]\r\n]/.test(value) ? value.trim() : '';
    const commandPattern = /^\[([^[\]\r\n]+?)邀请([^[\]\r\n]+?)加入(已有)?群聊[：:]([^[\]\r\n]+)\]$/u;
    const contacts = (chat, owner) => owner.contacts.filter(person => !person.ended && model().displayName(person) &&
        (!person.linkedId || db.characters.some(character => character.id === person.linkedId && character.id !== chat.id)));
    const isInvite = (message, chat) => message?.type === inviteType && message.groupInvite?.ownerId === chat?.id &&
        typeof message.groupInvite.group?.id === 'string' && !message.isWithdrawn;
    const hasJoined = id => db.groups.some(group => group.id === id) ||
        Object.values(decisions()).some(decision => decision.groupId === id && decision.status === 'joined');

    function memberFromCharacter(character) {
        const member = groupMemberFromCharacter(character);
        member.realName ||= model().nameOf(character);
        member.groupNickname ||= member.realName;
        return member;
    }

    function memberList(chat, people, names, story = '') {
        if (!Array.isArray(names) || names.length > 12) return null;
        const members = [memberFromCharacter(chat)];
        const used = new Set([keyOf(chat.realName), keyOf(chat.myName)]);
        for (const name of names) {
            const key = keyOf(name);
            if (!key || used.has(key)) return null;
            const matches = people.filter(person => keyOf(model().displayName(person)) === key);
            if (matches.length === 0 && key.length > 1 && story.includes(text(name))) {
                const known = db.characters.filter(character => keyOf(character.realName) === key);
                if (known.length > 1) return null;
                members.push(known.length ? memberFromCharacter(known[0]) : {
                    id: 'member_group_only_' + generateUUID(), originalCharId: null,
                    realName: text(name), groupNickname: text(name), persona: '', avatar: ''
                });
                used.add(key);
                continue;
            }
            if (matches.length !== 1) return null;
            const person = matches[0];
            const character = db.characters.find(item => item.id === person.linkedId);
            if (character) members.push(memberFromCharacter(character));
            else {
                const name = model().displayName(person);
                const owner = model().nameOf(chat);
                const persona = [owner && person.label ? owner + '与' + name + '的关系为「' + person.label + '」。' : '', person.story].filter(Boolean).join('\n');
                members.push({
                    id: 'member_contact_' + person.id, originalCharId: null,
                    realName: name, groupNickname: name, persona, avatar: person.avatar || ''
                });
            }
            used.add(key);
        }
        return members;
    }

    function build(chat, name, members) {
        return { ...buildGroupRecord('group_' + generateUUID(), name, chat, members), roleGroupOwnerId: chat.id, avatar: oldGroupAvatar };
    }

    function knownGroups(chat, owner) {
        const groups = new Map((owner.groups || []).map(group => [group.id, group]));
        for (const message of chat.history || []) {
            if (isInvite(message, chat)) groups.set(message.groupInvite.group.id, message.groupInvite.group);
        }
        return [...groups.values()];
    }

    function plan(chat, owner, userLine, newPlot, plot) {
        const people = contacts(chat, owner);
        const groups = knownGroups(chat, owner);
        const roster = JSON.stringify(people.map(person => person.id).sort());
        const groupTopic = /群聊|群名|群成员|在.{0,12}群里|拉.{0,8}进群|建.{0,7}群|(?:兄弟|朋友|同事|家人|宿舍|家庭)群|「[^」]+」群/u;
        const mentionsNewGroup = [userLine, ...newPlot].find(line => line && groupTopic.test(line.正文) &&
            !groups.some(group => line.正文.includes(group.name)));
        const persona = text(getEffectivePersona(chat), 6000);
        const profileGroup = !groups.length && groupTopic.test(persona);
        const seed = 'contacts:' + roster;
        const reviewKey = mentionsNewGroup ? 'plot:' + keyOf(mentionsNewGroup.正文) : seed;
        if ((owner.groupReviews || []).includes(reviewKey) || (!mentionsNewGroup && (groups.length || (!people.length && !profileGroup)))) return;
        const prompt = [
            '【角色自己的群聊】',
            '根据' + model().nameOf(chat) + '已有的人脉和经历，判断是否已有适合长期联系的群，或现在是否适合建一个这样的群。',
            '给群取一个符合角色习惯的名字。成员沿用原来的人，至少填写一位，可以用所列人脉或剧情已明确提过的人名。当前私聊的另一位参与者不加入这个群。',
            '同一个群沿用原有记录。只保存有剧情依据的群。本轮没有合适的群就略过。',
            '现有人脉：' + JSON.stringify(people.map(person => model().displayName(person))),
            '已保存的群：' + JSON.stringify(groups.map(group => ({ 群名: group.name, 群成员: group.members.map(member => member.realName) }))),
            '保存群聊的动作格式：{"类型":"保存角色群聊","写入内容":{"群名":"","群成员":[]}}'
        ].join('\n');
        return { key: reviewKey, seed, prompt, story: [persona, ...plot.map(line => line.正文)].join('\n') };
    }

    function applyPlan(chat, owner, review, actions) {
        const next = { ...owner, groupReviews: [...new Set([...(owner.groupReviews || []), review.key, review.seed])].slice(-100) };
        const data = actions.find(action => action?.类型 === groupAction)?.写入内容;
        const name = groupName(data?.群名);
        if (!owner.ownGroups || !name) return next;
        const members = memberList(chat, contacts(chat, owner), data.群成员, review.story);
        if (!members || members.length < 2) return next;
        if (knownGroups(chat, owner).some(group => keyOf(group.name) === keyOf(name))) return next;
        return { ...next, groups: [...(owner.groups || []), build(chat, name, members)] };
    }

    function prompt(chat) {
        const owner = model().state(chat.id);
        const inviter = text(chat.realName);
        const invitee = text(chat.myName);
        if (!owner.groupInvites || !inviter || !invitee) return '';
        const people = contacts(chat, owner);
        const groups = knownGroups(chat, owner).filter(group => !hasJoined(group.id));
        return [
            '【建群邀请】',
            '想另开一个群聊时，可以自己取个群名，给' + invitee + '发一条入群邀请。',
            '想建两人群时，直接写：[' + inviter + '邀请' + invitee + '加入群聊：周末清单]',
            people.length ? '如果也想让人脉里认识的人参加，可以把他们写在群成员里：[' + inviter + '邀请' + invitee + '加入群聊：周末清单；群成员：姓名、姓名]' : '',
            people.length ? '可以选的人脉：' + JSON.stringify(people.map(person => model().displayName(person))) : '',
            '如果之前就有一个群，想让' + invitee + '加入，可以直接邀请：[' + inviter + '邀请' + invitee + '加入已有群聊：夜宵局]',
            groups.length ? '当前可以邀请加入的已有群聊：' + JSON.stringify(groups.map(group => group.name)) : '',
            '如果确实是剧情中已有、尚未保存的老群，可以用已有群聊格式，并在群名后加「；群成员：」和原来的成员姓名。',
            '一句邀请单独写一行。如果这轮带有剧情标签，邀请放在闭合的剧情标签后面。想说明缘由时，照常发单聊消息。已有待接受的邀请时，继续正常聊天。'
        ].filter(Boolean).join('\n');
    }

    function cleanReply(content, chat) {
        const inviter = text(chat.realName);
        const invitee = text(chat.myName);
        if (!inviter || !invitee) return content;
        return content.replace(/\[([^\[\]\r\n]+?)邀请([^\[\]\r\n]+?)加入(?:已有)?群聊[^\[\]\r\n]*\]?/g,
            (fragment, actor, recipient) => actor.trim() === inviter && recipient.trim() === invitee && !commandPattern.test(fragment) ? '' : fragment);
    }

    function readCommand(content, chat, allowed) {
        const match = commandPattern.exec(content.trim());
        if (!match) return null;
        const [, actor, recipient, existing, body] = match;
        const owner = model().state(chat.id);
        const inviter = text(chat.realName);
        const invitee = text(chat.myName);
        if (!allowed || !owner.groupInvites || !inviter || !invitee || actor !== inviter || recipient !== invitee) return { message: null };
        const [rawName, names] = body.split(/[；;]\s*群成员[：:]/u);
        const name = groupName(rawName);
        if (!name) return { message: null };
        const known = knownGroups(chat, owner);
        const matches = known.filter(group => keyOf(group.name) === keyOf(name));
        if (matches.length > 1 || db.groups.some(group => group.roleGroupOwnerId === chat.id && keyOf(group.name) === keyOf(name))) return { message: null };
        let group = matches[0];
        if (!group && (!existing || names)) {
            const story = existing ? [getEffectivePersona(chat), ...(chat.history || []).slice(-20)
                .filter(message => !message.isThinking && !message.isWithdrawn && !message.isContextDisabled && !message.excludeFromContext)
                .map(message => message.content)].join('\n') : '';
            const members = memberList(chat, contacts(chat, owner), names ? names.split(/[、，,]/u) : [], story);
            if (members && (!existing || members.length > 1)) group = build(chat, name, members);
        }
        if (!group || hasJoined(group.id) || (chat.history || []).some(message =>
            isInvite(message, chat) && message.groupInvite.group.id === group.id && status(message) === 'pending')) return { message: null };
        const message = {
            id: 'group_invite_' + generateUUID(), type: inviteType, role: 'assistant', senderId: chat.id,
            timestamp: Date.now(), groupInvite: { ownerId: chat.id, inviter, invitee, group },
            ...(chat.activeNodeId ? { nodeId: chat.activeNodeId } : {})
        };
        message.content = summary(message, 'pending');
        message.parts = [{ type: 'text', text: message.content }];
        return { message };
    }

    const status = message => decisions()[message.id]?.status || (hasJoined(message.groupInvite.group.id) ? 'joined' : 'pending');

    function summary(message, current = status(message)) {
        const { inviter, invitee, group } = message.groupInvite;
        const name = '「' + group.name + '」';
        if (current === 'joined') return invitee && inviter
            ? invitee + '接受了' + inviter + '的邀请，加入了' + name + '。' : name + '的入群邀请已接受。';
        if (current === 'declined') return invitee && inviter
            ? invitee + '拒绝了' + inviter + '发出的' + name + '入群邀请。' : name + '的入群邀请已拒绝。';
        return inviter && invitee ? inviter + '邀请' + invitee + '加入' + name + '。' : name + '发出了一条入群邀请。';
    }

    function historyMessage(message, chat) {
        if (!isInvite(message, chat)) return message;
        const content = '[system: ' + summary(message) + ']';
        return { ...message, role: 'system', content, parts: [{ type: 'text', text: content }] };
    }

    function element(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content) node.textContent = content;
        return node;
    }

    function button(label, click, primary = false) {
        const control = element('button', primary ? 'role-group-invite-primary' : '', label);
        control.type = 'button';
        control.addEventListener('click', click);
        return control;
    }

    function render(message, chat) {
        const current = status(message);
        const { group } = message.groupInvite;
        const joinedGroup = current === 'joined' ? db.groups.find(item => item.id === group.id) : null;
        const wrapper = element('div', 'message-wrapper received role-group-invite-message');
        wrapper.dataset.id = message.id;
        const card = element('section', 'role-group-invite');
        card.setAttribute('aria-label', '群聊邀请');
        const header = element('header', 'role-group-invite-header');
        const groupAvatar = element('img', 'role-group-invite-avatar group-avatar');
        groupAvatar.alt = '';
        setGroupChatAvatar(groupAvatar, joinedGroup?.avatar != null ? joinedGroup : group);
        const heading = element('div', 'role-group-invite-heading');
        heading.append(element('div', 'role-group-invite-label', '群聊邀请'), element('h3', 'role-group-invite-title', group.name));
        header.append(groupAvatar, heading);
        const body = element('div', 'role-group-invite-body');
        body.append(element('p', 'role-group-invite-summary', summary(message)));
        const members = (group.members || []).filter(member => member.groupNickname || member.realName);
        if (members.length) {
            const roster = element('div', 'role-group-invite-roster');
            const avatars = element('div', 'role-group-invite-members');
            avatars.setAttribute('aria-hidden', 'true');
            for (const member of members.slice(0, 4)) {
                const avatar = element('img');
                avatar.alt = '';
                setGroupAvatarImage(avatar, member.avatar, member.groupNickname || member.realName);
                avatars.append(avatar);
            }
            if (members.length > 4) avatars.append(element('span', '', '+' + (members.length - 4)));
            roster.append(avatars, element('div', 'role-group-invite-names', members.map(member => member.groupNickname || member.realName).join('、')));
            body.append(roster);
        }
        card.append(header, body);
        const actions = element('div', 'role-group-invite-actions');
        if (current === 'pending') {
            const finish = async decision => {
                for (const control of actions.children) control.disabled = true;
                try {
                    const result = await settleCharacterGroupInvite(chat.id, message.id, decision);
                    if (!result) throw new Error('邀请已经失效。');
                    renderChatList();
                    if (currentChatType === 'private' && currentChatId === chat.id && wrapper.isConnected) {
                        const replacement = render(message, chat);
                        wrapper.replaceWith(replacement);
                        if (replacement.querySelector('button')) replacement.querySelector('button').focus({ preventScroll: true });
                    }
                } catch (error) {
                    console.error('Could not settle group invite:', error);
                    showToast(error.message === '邀请已经失效。' ? error.message : '群聊邀请保存失败，请重试。');
                    for (const control of actions.children) control.disabled = false;
                }
            };
            actions.append(button('拒绝', () => finish('declined')), button('加入', () => finish('joined'), true));
        } else {
            actions.append(element('span', 'role-group-invite-status', current === 'joined' ? '已加入' : '已拒绝'));
            if (joinedGroup) {
                actions.append(button('打开群聊', () => openChatRoom(group.id, 'group'), true));
            }
        }
        card.append(actions);
        wrapper.append(card);
        return wrapper;
    }

    function pendingEntries() {
        return db.characters.flatMap(chat => (chat.history || [])
            .filter(message => isInvite(message, chat) && status(message) === 'pending')
            .map(message => ({ type: 'group-invite', folderId: chat.folderId, history: [message], chat, message })));
    }

    function renderPending({ chat, message }) {
        const { group } = message.groupInvite;
        const row = element('li', 'list-item role-group-pending');
        const open = button('', () => {
            window._searchScrollToMessageId = message.id;
            openChatRoom(chat.id, 'private');
        });
        open.className = 'role-group-pending-button';
        const avatar = element('img', 'chat-avatar group-avatar');
        avatar.alt = '';
        setGroupChatAvatar(avatar, group);
        const details = element('span', 'item-details');
        details.append(element('span', 'item-name', group.name), element('span', 'item-preview', '待加入 · ' + message.groupInvite.inviter + '的群聊邀请'));
        open.append(avatar, details);
        row.append(open);
        return row;
    }

    function versionFields(message) {
        if (message.type !== inviteType || !message.groupInvite) return {};
        return { id: message.id, type: inviteType, nodeId: message.nodeId, groupInvite: structuredClone(message.groupInvite) };
    }

    const isCommand = content => commandPattern.test(content.trim());
    window.CharacterGroupInvites = { isInvite, isCommand, prompt, plan, applyPlan, cleanReply, readCommand, summary, historyMessage, render, pendingEntries, renderPending, versionFields };
})();
