(function () {
    const categories = ['朋友', '家人', '同事', '其他'];
    const actionTypes = ['添加人脉', '改变关系', '断绝关系', '写关系寄语'];
    const latestRuns = new Map();
    const changes = new EventTarget();
    const empty = () => ({ talk: false, auto: false, ownGroups: false, groupInvites: false, autoVersion: 0, revision: 0, contacts: [], log: [], reviewed: [] });
    const field = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
    const cast = id => db.characters?.find(character => character.id === id);
    const nameOf = character => field(character?.realName || character?.remarkName, 80);
    const getOwner = (store, id) => store?.owners && Object.hasOwn(store.owners, id) ? store.owners[id] : empty();
    const state = id => getOwner(db.characterRelationships, id);
    const displayName = person => nameOf(cast(person.linkedId)) || person.name;
    const sameName = (a, b) => a.normalize('NFKC').toLowerCase() === b.normalize('NFKC').toLowerCase();

    function categoryFor(label) {
        if (/家人|兄|弟|姐|妹|父|母|表亲|亲戚|配偶|丈夫|妻子|儿子|女儿/.test(label)) return '家人';
        if (/同事|搭档|上司|下属|同僚|合作/.test(label)) return '同事';
        if (/朋友|发小|同学|知己|书友/.test(label)) return '朋友';
        return '其他';
    }

    async function migrateLegacy() {
        const legacy = db.moments?.contacts;
        if (!Array.isArray(legacy) || !legacy.length || db.characterRelationships?.legacyMigrated) return;
        await updateStoredCharacterRelationships(current => {
            if (current?.legacyMigrated) return current;
            const owners = { ...current?.owners };
            const actorId = id => db.characters?.find(person => (person.momentsActorId || `char:${person.id}`) === id)?.id || '';
            function copy(item, ownerId, linkedId, label, suffix = '') {
                if (!cast(ownerId) || ownerId === linkedId) return;
                const id = `legacy:${item.id || item.actorId}:${ownerId}${suffix}`;
                const owner = getOwner({ owners }, ownerId);
                const name = nameOf(cast(linkedId)) || field(item.name || item.realName || item.nickname, 80);
                if (!name || owner.contacts.some(person => person.id === id || (linkedId && person.linkedId === linkedId))) return;
                const contact = {
                    id, name, linkedId, label: label || '未分类', kind: categoryFor(label), ended: false,
                    story: field(item.experience || item.extra?.experience || item.extras?.experience || item.persona, 3000),
                    note: field(item.note, 400), avatar: typeof item.avatar === 'string' ? item.avatar : ''
                };
                Object.defineProperty(owners, ownerId, { value: { ...owner, contacts: [...owner.contacts, contact] }, enumerable: true, configurable: true, writable: true });
            }
            for (const item of legacy) {
                if (!item || !['linked', 'npc'].includes(item.kind)) continue;
                const linkedId = item.kind === 'linked' ? actorId(item.actorId) : '';
                copy(item, item.ownerCharId, linkedId, field(item.relationship, 80));
            }
            for (const item of legacy) {
                if (item?.kind !== 'linked') continue;
                copy(item, actorId(item.actorId), item.ownerCharId, field(item.reverseRelationship, 80), ':reverse');
            }
            return { ...current, owners, legacyMigrated: true };
        });
    }

    async function write(ownerId, mutate) {
        const changed = await updateStoredCharacterRelationships(current => {
            if (!cast(ownerId)) return current;
            const previous = getOwner(current, ownerId);
            const next = mutate(previous);
            if (!next || next === previous) return current;
            const changedRelations = next.contacts !== previous.contacts || next.log !== previous.log || next.groups !== previous.groups;
            return { ...current, owners: { ...current?.owners, [ownerId]: { ...next, revision: previous.revision + Number(changedRelations) } } };
        });
        changes.dispatchEvent(new CustomEvent('change', { detail: ownerId }));
        return changed;
    }

    function setOption(ownerId, key, value) {
        if (!['talk', 'auto', 'ownGroups', 'groupInvites'].includes(key)) return false;
        return write(ownerId, owner => owner[key] === value ? owner : {
            ...owner, [key]: value, autoVersion: owner.autoVersion + Number(key === 'auto' || key === 'ownGroups')
        });
    }

    function normalizePerson(ownerId, data, before) {
        const linkedId = field(data.linkedId ?? before?.linkedId, 150);
        const linked = cast(linkedId);
        if (linkedId && (linkedId === ownerId || (!linked && before?.linkedId !== linkedId))) return null;
        const name = nameOf(linked) || field(data.name ?? before?.name, 80);
        const label = field(data.label ?? before?.label, 80);
        const kind = data.kind ?? before?.kind;
        if (!name || !label || !categories.includes(kind)) return null;
        return {
            ...before, id: before?.id || data.id || generateUUID(), name, linkedId, label, kind,
            story: field(data.story ?? before?.story, 3000), note: field(data.note ?? before?.note, 400),
            ended: data.ended ?? before?.ended ?? false
        };
    }

    function isDuplicate(owner, person) {
        return owner.contacts.some(other => other.id !== person.id &&
            ((person.linkedId && person.linkedId === other.linkedId) || sameName(displayName(other), displayName(person))));
    }

    function canUndo(owner, event) {
        if (event.type === '撤销变化') return false;
        const undone = new Set(owner.log.map(item => item.reverts).filter(Boolean));
        return !undone.has(event.id) && owner.log.find(item => item.contactId === event.contactId && item.type !== '撤销变化' && !undone.has(item.id)) === event;
    }

    function withChange(owner, before, after, type, options = {}) {
        const contactId = after?.id || before.id;
        const contacts = before ? owner.contacts.flatMap(item => item.id === contactId ? (after ? [after] : []) : [item]) : [after, ...owner.contacts];
        const log = [{ id: generateUUID(), contactId, type, before, after, at: Date.now(), ...options }, ...owner.log];
        return { ...owner, contacts, log };
    }

    function savePerson(ownerId, data, expected) {
        return write(ownerId, owner => {
            const before = data.id ? owner.contacts.find(person => person.id === data.id) : null;
            if (data.id && (!before || JSON.stringify(before) !== JSON.stringify(expected))) throw new Error('这段关系已更新，请重新打开再编辑。');
            const next = normalizePerson(ownerId, data, before);
            if (!next) throw new Error('请检查姓名、关联角色和关系称呼。');
            if (isDuplicate(owner, next)) throw new Error('这位人物已在人脉网中。');
            if (JSON.stringify(before) === JSON.stringify(next)) return owner;
            return withChange(owner, before, next, before ? '编辑关系' : '添加人脉');
        });
    }

    function setEnded(ownerId, id, ended, reason = '') {
        return write(ownerId, owner => {
            const before = owner.contacts.find(person => person.id === id);
            if (!before || before.ended === ended) return owner;
            return withChange(owner, before, { ...before, ended }, ended ? '断绝关系' : '恢复关系', { reason });
        });
    }

    function undo(ownerId, eventId) {
        return write(ownerId, owner => {
            const event = owner.log.find(item => item.id === eventId);
            if (!event || !canUndo(owner, event)) {
                throw new Error('这段关系后来又发生了变化，请先处理最新的一条。');
            }
            const current = owner.contacts.find(item => item.id === event.contactId);
            if (!current || isDuplicate(owner, event.before || current)) throw new Error('这条变化现在无法撤销。');
            return withChange(owner, current, event.before, '撤销变化', { reverts: event.id });
        });
    }

    function summary(ownerName, event) {
        const other = displayName(event.after || event.before);
        if (!ownerName || !other) return `关系记录新增一项${event.type}`;
        if (event.type === '添加人脉') return `${ownerName}添加了${other}`;
        if (event.type === '写关系寄语') return `${ownerName}给${other}写了关系寄语`;
        if (event.type === '断绝关系') return `${ownerName}与${other}断绝了关系`;
        if (event.type === '恢复关系') return `${ownerName}恢复了与${other}的关系`;
        if (event.type === '撤销变化') return `${ownerName}撤销了与${other}的关系变更`;
        return `${ownerName}更新了与${other}的关系`;
    }

    const noteRule = name => `用「${name}」的语气，为这段具体关系写下想留下的话。可以是还没说出口的话、想记住的一件小事，或对这段关系现在的感受。允许亲近、疏远、复杂或有保留，语气跟着性格和经历走。没有自然的内容时，留空。

寄语正文属于人物写下的话，可以用第一人称。系统记录和变化摘要使用人物真名和第三人称。`;

    function relationData(person, includeId = false) {
        return {
            ...(includeId ? { 关系编号: person.id, 关联编号: person.linkedId } : {}),
            姓名: displayName(person), 关系分类: person.kind, 关系称呼: person.label,
            状态: person.ended ? '已断交' : '往来中', 认识经过: person.story,
            ...(person.note ? { 关系寄语: person.note } : {})
        };
    }

    function conversationText(message) {
        if (!message || !['user', 'assistant', 'char'].includes(message.role) || message.isContextDisabled ||
            message.isThinking || message.isWithdrawn || message.isNodeSummaryMsg || message.isMomentsActivity || message.isBlockedMessage || message.excludeFromContext) return '';
        const text = Array.isArray(message.parts) ? message.parts.filter(part => part.type === 'text' || !part.type).map(part => part.text || '').join('\n') : '';
        return field(text || message.content, 1600);
    }

    function chatPrompt(character, history = character.history || []) {
        const owner = state(character.id);
        const name = nameOf(character);
        if (!owner.talk || !name || !owner.contacts.length) return '';
        const topic = history.slice(-12).map(conversationText).filter(Boolean).slice(-6).join('\n');
        const general = /人脉|关系网|认识谁|认识什么人|交际圈|朋友圈/.test(topic);
        const terms = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter('zh-CN', { granularity: 'word' }).segment(topic)]
            .filter(part => part.isWordLike && part.segment.length > 1 && !/^(今天|明天|昨天|现在|最近|时候|已经|可以|一起|没有|还有|什么|怎么|说话|事情|觉得|想要|知道|这个|那个)$/u.test(part.segment))
            .map(part => part.segment) : [];
        const matches = owner.contacts.filter(person => {
            const name = displayName(person);
            if (name && topic.includes(name)) return true;
            if (person.label && topic.includes(person.label)) return true;
            return !person.ended && (general || topic.includes(person.kind) && person.kind !== '其他' || terms.some(term => person.story.includes(term)));
        });
        if (!matches.length) return '';
        return `以下是「${name}」当前知道的人际关系。

${JSON.stringify(matches.slice(0, 14).map(person => relationData(person)))}

在话题自然涉及这些人物时，按已经确认的关系、称呼和共同经历交流。只有与当前话题有关时才提起人脉。已经断交的人仍可能出现在回忆里，提起近况时以角色实际知道的内容为准。

寄语属于写下它的人。只把该人物自己的寄语当作理解其感受的线索。其他人物的私下感受、聊天和寄语，只有在剧情明确传达后才算已知。`;
    }

    function lookupCharacters(ownerId) {
        return (db.characters || []).filter(character => character.id !== ownerId && nameOf(character));
    }

    function structuredItem(item) {
        return { name: item?.姓名, kind: item?.关系分类, label: item?.关系称呼, story: item?.认识经过, note: item?.关系寄语, linkedId: item?.关联编号 };
    }

    async function request(character, feature, instruction, context, { signal, action, op }) {
        const dedicated = db[feature + 'ApiSettings'];
        const base = isApiConfigReady(dedicated) ? dedicated : getApiConfigForFeature('chat', db.apiSettings, character);
        const config = getApiConfigForFeature(feature, base, character);
        if (!isApiConfigReady(config)) throw new Error(config?._bindingError || `请先为「${API_NODE_FEATURES[feature]}」或私聊配置可用的模型。`);
        const endpoint = getApiConfigEndpoint(config, config.streamEnabled);
        const body = { model: config.model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: context }], temperature: config.temperature ?? .75 };
        const output = await fetchAiResponse(config, body, getApiConfigHeaders(config), endpoint, false, { signal }, { path: '人脉 › ' + action, chat: character, op });
        if (typeof output !== 'string') throw new Error('模型的生成结果为空，请重试。');
        try {
            const data = JSON.parse(output.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
            return data;
        } catch {
            throw new Error('模型没有返回可读取的关系资料，请重试。');
        }
    }

    async function generate(ownerId, { mode, count, preference, signal }) {
        const character = cast(ownerId);
        const name = nameOf(character);
        if (!name) throw new Error('请先填写角色真名。');
        const owner = state(ownerId);
        const world = getActiveWorldBooksContents(character);
        const instruction = `为「${name}」拟定一批可供确认的人脉候选。

如果选择「生成一套关系网」，从角色实际拥有的生活场景出发，拟出一组彼此有区别、能自然进入剧情的人物。如果选择「补充现有人脉」，优先补足已有关系里缺少的生活圈，或按指定关系生成。朋友、家人、同事不需要凑齐。

以已确认的身份、经历和关系为准。角色设定已经写明的人物，沿用原有姓名和关系。与已有角色是同一人时，填写提供的关联编号。确实是新人物时才取新名字，关联编号留空。已经保存过的人脉不重复生成，已断交的人物不重新包装成新人。

每位候选都要有姓名、关系分类、关系称呼和认识经过。分类从朋友、家人、同事、其他里选择。关系称呼写具体。认识经过写清两人如何认识，以及现在为什么还有联系。用人物姓名写第三人称。寄语可留空。

${noteRule(name)}

只产生候选，由页面展示并勾选保存。如果现有设定只能支持较少的人选，就少生成几位。

只输出以下格式，不加说明文字。
{"候选":[{"姓名":"","关系分类":"","关系称呼":"","认识经过":"","关系寄语":"","关联编号":""}]}`;
        const context = `角色设定与已知经历\n${getEffectivePersona(character)}\n${recentPlot(character, character.history || []).slice(-8).map(message => `${message.发言者}：${message.正文}`).join('\n')}

世界书里的相关背景设定\n${[world.before, world.middle, world.after].filter(Boolean).join('\n')}

已保存的人脉与历史关系\n${JSON.stringify(owner.contacts.map(person => relationData(person, true)))}

可关联的已有角色\n${JSON.stringify(lookupCharacters(ownerId).map(person => ({ 关联编号: person.id, 姓名: nameOf(person) })))}

生成方式、人数和补充要求\n${mode === 'full' ? '生成一套关系网' : '补充现有人脉'}，最多 ${count} 位。${preference || ''}`;
        const result = await request(character, 'relationshipGeneration', instruction, context, {
            signal, action: mode === 'full' ? '生成一套关系网' : '补充现有人脉'
        });
        if (!Array.isArray(result.候选)) throw new Error('模型没有返回候选人物，请重试。');
        const candidates = [];
        for (const item of result.候选) {
            const person = normalizePerson(ownerId, structuredItem(item));
            if (!person?.story || isDuplicate({ contacts: [...owner.contacts, ...candidates] }, person)) continue;
            candidates.push(person);
            if (candidates.length >= count) break;
        }
        return candidates;
    }

    function saveCandidates(ownerId, candidates) {
        return write(ownerId, owner => {
            let next = owner;
            for (const candidate of candidates) {
                const person = normalizePerson(ownerId, candidate);
                if (!person?.story) throw new Error('请补齐所选人物的姓名、关系称呼和认识经过。');
                if (isDuplicate(next, person) || next.contacts.some(item => item.id === person.id)) {
                    throw new Error('所选人物有重复，请取消勾选重复的人物。');
                }
                next = withChange(next, null, person, '添加人脉');
            }
            return next;
        });
    }

    function recentPlot(character, history) {
        const personaName = field(character.myName, 80);
        return history.flatMap(message => {
            const content = conversationText(message);
            if (!message?.id || !content) return [];
            return [{ 编号: String(message.id), ...(message.role === 'user' ? (personaName ? { 发言者: personaName } : {}) : { 发言者: nameOf(character) }), 正文: content }];
        });
    }

    function autoPrompt(character, owner, plot, reviewRelations, groupPlan) {
        const name = nameOf(character);
        return `「${name}」会因为生活中发生的剧情主动管理自己的关系。

角色设定
${getEffectivePersona(character)}

已保存的关系与近期变化
${JSON.stringify({ 关系: owner.contacts.map(person => relationData(person, true)), 变化: owner.log.slice(0, 16).map(event => ({ 变化摘要: summary(name, event), 依据消息编号: event.evidence || [], 原因: event.reason || '' })) })}

这次已发生的剧情，附消息编号
${JSON.stringify(plot)}

本次允许的动作
${[...(reviewRelations ? actionTypes : []), ...(groupPlan ? ['保存角色群聊'] : [])].join('、')}

${groupPlan?.prompt || ''}

只提出已开启的动作。为每个人脉变化附上相关消息编号。旧剧情可以帮助理解关系，但本次没有出现新的依据，或同一件事已经记过，就不重复提出人脉变化。把假设、玩笑、转述和未来计划与已经发生的事区分开。没有合适的动作时，返回 {"动作":[]}。

「添加人脉」适用于刚建立联系，或刚确认一个确实存在于角色经历中的人。优先使用剧情中已有的姓名。剧情已经确认角色认识了一个还没有姓名的新人物时，可以拟定候选名字。已有的同一人物用原关系记录处理。

「改变关系」适用于双方的实际相处或明确决定已经发生变化，例如普通同事逐渐成为朋友，或一段关系明显疏远。只填写需要改的内容，保留原来的认识经过。

「断绝关系」需要有足够的剧情依据，让这个决定符合角色一贯的性格和经历。一次冷淡、暂时没回消息或普通争吵不足以支持断交。写清断交原因，历史关系继续保留。

「写关系寄语」适用于刚发生了值得记下的互动，或角色对这段关系有了新的想法。按寄语规则写。已有寄语已经表达同一件事时，保留原文。

已有关系填写原关系编号。添加新人时，填写与候选人脉相同的字段。变化摘要用人物真名写第三人称。证据不充分时省略对应动作。

只输出以下格式，不加说明文字。
{"动作":[{"类型":"","关系编号":"","依据消息编号":[],"写入内容":{},"变化摘要":""}]}`;
    }

    function applyAuto(ownerId, owner, action, available, fresh) {
        const type = action?.类型;
        if (!actionTypes.includes(type) || !Array.isArray(action.依据消息编号)) return owner;
        const evidence = [...new Set(action.依据消息编号)];
        if (!evidence.length || !evidence.every(id => available.has(id)) || !evidence.some(id => fresh.has(id))) return owner;
        const data = action.写入内容;
        if (!data || typeof data !== 'object' || Array.isArray(data)) return owner;
        const before = owner.contacts.find(person => person.id === action.关系编号);
        let after;
        if (type === '添加人脉') {
            if (action.关系编号) return owner;
            after = normalizePerson(ownerId, structuredItem(data));
            if (!after?.story || isDuplicate(owner, after)) return owner;
        } else {
            if (!before || before.ended) return owner;
            if (owner.log.some(event => event.contactId === before.id && event.type === type && event.evidence?.some(id => evidence.includes(id)))) return owner;
            if (type === '断绝关系') {
                if (!field(data.断交原因, 400)) return owner;
                after = { ...before, ended: true };
            } else if (type === '写关系寄语') {
                const note = field(data.关系寄语, 400);
                if (!note || note === before.note) return owner;
                after = { ...before, note };
            } else {
                const label = field(data.关系称呼, 80) || before.label;
                const kind = categories.includes(data.关系分类) ? data.关系分类 : before.kind;
                if (label === before.label && kind === before.kind) return owner;
                after = { ...before, label, kind };
            }
        }
        return withChange(owner, before, after, type, { source: 'auto', evidence, reason: type === '断绝关系' ? field(data.断交原因, 400) : '' });
    }

    function afterReply(character, history, newMessages, isBackground, inspectOp) {
        const id = character.id;
        const initial = state(id);
        if ((!initial.auto && !initial.ownGroups) || !nameOf(character)) return;
        const newPlot = recentPlot(character, newMessages);
        if (!newPlot.length) return;
        const isUserMessage = message => message?.role === 'user' && conversationText(message);
        const anchor = isBackground ? null : history.findLast(isUserMessage) || character.history.findLast(message =>
            isUserMessage(message) && (message.nodeId || null) === (character.activeNodeId || null));
        const key = String(anchor?.id || newPlot[0].编号);
        const plot = recentPlot(character, history.slice(-35)).slice(-20);
        const available = new Set(plot.map(message => message.编号));
        const fresh = new Set(newPlot.map(message => message.编号));
        if (anchor?.id) fresh.add(String(anchor.id));
        const isCurrent = () => cast(id) === character && newPlot.every(message => character.history.some(item => String(item?.id) === message.编号 && conversationText(item) === message.正文));
        const pending = (latestRuns.get(id) || Promise.resolve()).then(async () => {
            const owner = state(id);
            if (!isCurrent() || owner.autoVersion !== initial.autoVersion) return;
            const reviewRelations = owner.auto && !owner.reviewed.includes(key);
            const groupPlan = owner.ownGroups && window.CharacterGroupInvites?.plan(character, owner, plot.find(item => item.编号 === String(anchor?.id)), newPlot, plot);
            if (!reviewRelations && !groupPlan) return;
            const instruction = autoPrompt(character, owner, plot, reviewRelations, groupPlan);
            const context = `寄语规则\n${noteRule(nameOf(character))}\n\n写入内容格式\n添加人脉使用姓名、关系分类、关系称呼、认识经过、关系寄语、关联编号。改变关系可用关系分类和关系称呼。断绝关系填写断交原因。写关系寄语填写关系寄语。`;
            const result = await request(character, 'relationshipReview', instruction, context, {
                action: groupPlan ? '自动检查关系与群聊邀请' : '自动检查关系变化', op: inspectOp
            });
            if (!Array.isArray(result.动作) || !isCurrent()) return;
            await write(id, current => {
                if (!isCurrent() || current.revision !== owner.revision || current.autoVersion !== owner.autoVersion) return current;
                const actions = result.动作.slice(0, 12);
                let next = current;
                if (reviewRelations && !current.reviewed.includes(key)) {
                    next = actions.reduce((value, action) => applyAuto(id, value, action, available, fresh), current);
                    next = { ...next, reviewed: [...next.reviewed, key] };
                }
                if (groupPlan && !(current.groupReviews || []).includes(groupPlan.key)) {
                    next = window.CharacterGroupInvites.applyPlan(character, next, groupPlan, actions);
                }
                return next;
            });
        }).catch(error => console.warn('[CharacterRelationships] Could not review relationship changes:', error.message));
        latestRuns.set(id, pending);
        void pending.finally(() => { if (latestRuns.get(id) === pending) latestRuns.delete(id); });
        return pending;
    }

    window.CharacterRelationships = {
        categories, changes, state, nameOf, displayName, lookupCharacters, summary, migrateLegacy,
        setOption, savePerson, setEnded, canUndo, undo, generate, saveCandidates, chatPrompt, afterReply
    };
})();
