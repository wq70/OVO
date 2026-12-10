(function () {
    const root = document.getElementById('character-relationships-screen');
    const entry = document.getElementById('character-relationships-entry');
    if (!root || !entry) return;

    const model = window.CharacterRelationships;
    const { categories } = model;
    const el = id => root.querySelector(`#rel-${id}`);
    const buttonFor = (target, action) => target.querySelector(`[data-rel-action="${action}"]`);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const tones = { 朋友: 'jade', 家人: 'rose', 同事: 'amber', 其他: 'lilac' };
    const positions = [[], [[50, 17]], [[22, 21], [78, 21]], [[22, 21], [78, 21], [50, 84]],
        [[22, 19], [78, 19], [79, 78], [21, 78]], [[21, 19], [79, 19], [85, 63], [50, 83], [15, 63]],
        [[22, 16], [78, 16], [85, 52], [76, 83], [24, 83], [15, 52]]];
    const modalStack = [];
    const generationJobs = new Map();
    const maxGenerationCount = 8;
    let ownerId, session, selected, editing, confirmation;
    let view = 'map', filter = '全部', returning = false;
    const owner = () => model.state(ownerId);
    const character = id => db.characters?.find(person => person.id === id);
    const selectedPerson = () => owner().contacts.find(person => person.id === selected);
    const errorLine = '<p class="rel-copy rel-form-error" data-rel-error role="alert" hidden></p>';

    function avatarContent(name, source) {
        const safeImage = typeof source === 'string' && /^(https?:\/\/|data:image\/(?:jpeg|png|gif|webp|avif|bmp|apng);base64,)/i.test(source);
        return safeImage ? `<img src="${esc(source)}" alt="" referrerpolicy="no-referrer">` : esc([...name][0] || '');
    }

    function avatar(person) {
        const source = character(person.linkedId)?.avatar || person.avatar;
        return `<span class="rel-avatar" data-tone="${person.ended ? 'fog' : tones[person.kind] || 'fog'}" aria-hidden="true">${avatarContent(model.displayName(person), source)}</span>`;
    }

    function ownerAvatar() {
        const person = character(ownerId);
        return avatarContent(model.nameOf(person) || '角色', person?.avatar);
    }

    root.addEventListener('error', event => {
        const image = event.target;
        if (image.tagName !== 'IMG' || !image.parentElement.classList.contains('rel-avatar')) return;
        const wrapper = image.closest('[data-rel-person], .rel-person-head');
        const person = owner().contacts.find(item => item.id === (wrapper?.dataset.relPerson || selected));
        image.parentElement.textContent = [...(person ? model.displayName(person) : model.nameOf(character(ownerId)) || '角')][0];
    }, true);

    function focusBack(trigger, parent, action) {
        if (trigger?.isConnected) { trigger.focus({ preventScroll: true }); return; }
        if (parent?.open) {
            const target = (action && buttonFor(parent, action)) || (action === 'end' && buttonFor(parent, 'restore')) || buttonFor(parent, 'close');
            target.focus({ preventScroll: true });
            return;
        }
        const person = trigger?.dataset.relPerson;
        const fallback = person && [...root.querySelectorAll('[data-rel-person]')].find(button => button.dataset.relPerson === person);
        (fallback || buttonFor(root, view))?.focus({ preventScroll: true });
    }

    function screenBounds() {
        if (!session) return;
        const bounds = root.getBoundingClientRect();
        const visibleBottom = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : innerHeight;
        const visibleTop = window.visualViewport?.offsetTop || 0;
        const top = Math.max(visibleTop, bounds.top);
        const bottom = Math.min(visibleBottom, bounds.bottom);
        root.style.setProperty('--rel-sheet-width', `${bounds.width}px`);
        root.style.setProperty('--rel-sheet-top', `${top}px`);
        root.style.setProperty('--rel-sheet-bottom', `${Math.max(0, innerHeight - bottom)}px`);
        root.style.setProperty('--rel-sheet-height', `${Math.max(150, (bottom - top) * .9)}px`);
    }

    function openScreen() {
        if (session || currentChatType !== 'private' || !character(currentChatId)) return;
        ownerId = currentChatId;
        session = generateUUID();
        view = 'map';
        filter = '全部';
        el('status').hidden = true;
        history.pushState({ ...history.state, ovoRelationship: session, depth: 0 }, '');
        switchScreen(root.id);
        root.querySelector('.rel-body').scrollTop = 0;
        screenBounds();
        render();
        buttonFor(root, 'back').focus({ preventScroll: true });
    }

    function showDialog(id, trigger) {
        const dialog = el(id);
        if (returning || dialog.open) return;
        screenBounds();
        dialog.showModal();
        modalStack.push({ dialog, trigger, parent: trigger.closest('dialog'), action: trigger.dataset.relAction });
        history.pushState({ ...history.state, ovoRelationship: session, depth: modalStack.length }, '');
    }

    function requestBack() {
        if (returning || !session) return;
        returning = true;
        history.back();
    }

    window.addEventListener('popstate', event => {
        if (!session) return;
        returning = false;
        const open = event.state?.ovoRelationship === session;
        const depth = open ? event.state.depth : 0;
        let closed;
        while (modalStack.length > depth) {
            const item = modalStack.pop();
            item.dialog.close();
            closed = item;
        }
        if (!open) {
            session = ownerId = undefined;
            switchScreen('chat-settings-screen');
            entry.focus({ preventScroll: true });
            return;
        }
        if (closed) focusBack(closed.trigger, closed.parent, closed.action);
    });
    window.addEventListener('resize', screenBounds);
    window.visualViewport?.addEventListener('resize', screenBounds);
    window.visualViewport?.addEventListener('scroll', screenBounds);

    root.querySelectorAll('.rel-sheet').forEach(dialog => {
        let onBackdrop = false;
        dialog.addEventListener('cancel', event => {
            if (modalStack.at(-1)?.dialog !== dialog) return;
            event.preventDefault();
            requestBack();
        });
        dialog.addEventListener('pointerdown', event => { onBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (onBackdrop && event.target === dialog && modalStack.at(-1)?.dialog === dialog) requestBack();
            onBackdrop = false;
        });
    });

    function dateLabel(at) {
        return at ? new Date(at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
    }

    function activityRows(items, allowUndo = false) {
        if (!items.length) return '<p class="rel-empty">还没有关系变化。</p>';
        const data = owner();
        const name = model.nameOf(character(ownerId));
        return items.map(event => `<div class="rel-row"><span class="rel-history-dot" aria-hidden="true"></span><div class="rel-row-text">
            ${esc(model.summary(name, event))}${event.reason ? `<p class="rel-secondary">${esc(event.reason)}</p>` : ''}</div>
            <span class="rel-row-meta">${esc(dateLabel(event.at))}</span>
            ${allowUndo && model.canUndo(data, event) ? `<button type="button" class="rel-inline" data-rel-undo="${esc(event.id)}">撤销</button>` : ''}</div>`).join('');
    }

    function mapMarkup(active) {
        if (!active.length) return '<p class="rel-empty">还没有人脉，可以手动添加或一键生成。</p>';
        const shown = active.slice(0, 6);
        const coordinates = positions[shown.length];
        const lines = coordinates.map(([x, y]) => `<line x1="50" y1="44" x2="${x}" y2="${y - 3}" stroke="currentColor" stroke-width="1.25" vector-effect="non-scaling-stroke"/>`).join('');
        const nodes = shown.map((person, index) => {
            const [x, y] = coordinates[index];
            const name = esc(model.displayName(person));
            const label = esc(person.label);
            return `<button type="button" class="rel-node" data-rel-person="${esc(person.id)}" aria-label="${name}，${label}" style="--rel-x:${x}%;--rel-y:${y}%">
                ${avatar(person)}<span class="rel-node-name">${name}</span><span class="rel-node-relation">${label}</span>
            </button>`;
        }).join('');
        return `<div class="rel-map" aria-label="人脉网"><svg class="rel-map-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
            <div class="rel-map-name" style="--rel-x:50%;--rel-y:47%"><span class="rel-avatar rel-owner" aria-hidden="true">${ownerAvatar()}</span><span>${esc(model.nameOf(character(ownerId)) || '当前角色')}</span></div>${nodes}</div>
            ${active.length > shown.length ? `<p class="rel-copy rel-map-more">还有 ${active.length - shown.length} 位 <button type="button" class="rel-inline" data-rel-action="list">查看全部</button></p>` : ''}`;
    }

    function listMarkup(contacts) {
        const filters = ['全部', ...categories, '已断交'];
        const matches = contacts.filter(person => filter === '已断交' ? person.ended : !person.ended && (filter === '全部' || person.kind === filter));
        const rows = matches.map(person => `<button type="button" class="rel-row" data-rel-person="${esc(person.id)}">${avatar(person)}<span class="rel-row-text"><strong>${esc(model.displayName(person))}</strong><span class="rel-secondary">${esc(person.label)}${person.linkedId ? ' · 已关联角色' : ''}</span></span>${person.ended ? '<span class="rel-tag is-ended">已断交</span>' : ''}<span class="rel-chevron" aria-hidden="true">›</span></button>`).join('');
        return `<div class="rel-list"><div class="rel-filters" role="group" aria-label="按关系类别筛选">${filters.map(key => `<button type="button" data-rel-filter="${key}" aria-pressed="${filter === key}">${key}</button>`).join('')}</div>${rows || '<p class="rel-empty">这个分类还没有人脉。</p>'}</div>`;
    }

    function render() {
        const data = owner();
        const active = data.contacts.filter(person => !person.ended);
        const name = model.nameOf(character(ownerId)) || '当前角色';
        const focus = document.activeElement;
        el('owner-name').textContent = name;
        el('owner-avatar').innerHTML = ownerAvatar();
        el('count').textContent = `${active.length} 位人脉 · ${new Set(active.map(person => person.kind)).size} 类关系`;
        updateGenerationButton();
        el('settings-button').querySelector('.rel-indicator').classList.toggle('is-active', Boolean(data.talk || data.auto || data.ownGroups || data.groupInvites));
        buttonFor(root, 'map').setAttribute('aria-pressed', String(view === 'map'));
        buttonFor(root, 'list').setAttribute('aria-pressed', String(view === 'list'));
        const needsFocus = el('content').contains(focus);
        el('content').innerHTML = view === 'map' ? mapMarkup(active) : listMarkup(data.contacts);
        if (needsFocus) focusBack(focus);
        el('recent').innerHTML = activityRows(data.log.slice(0, 2));
    }

    function detailMarkup(person) {
        return `<div class="rel-person-head">${avatar(person)}<div><strong>${esc(model.displayName(person))}</strong><span class="rel-tag ${person.ended ? 'is-ended' : ''}">${esc(person.ended ? '已断交' : person.label)}</span>${person.linkedId ? ' <span class="rel-secondary">已关联角色</span>' : ''}</div></div>
            <div class="rel-block"><h3>认识经过</h3><p>${esc(person.story || '还没有填写')}</p></div>
            <div class="rel-block"><h3>${esc(model.nameOf(character(ownerId)) || '角色')}的关系寄语</h3><p>${esc(person.note || '还没有寄语')}</p></div>
            <section><h2>关系变化</h2>${activityRows(owner().log.filter(event => event.contactId === person.id), true)}</section>
            <div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="edit">编辑关系</button><button type="button" class="rel-btn ${person.ended ? 'rel-primary' : 'rel-danger'}" data-rel-action="${person.ended ? 'restore' : 'end'}">${person.ended ? '恢复关系' : '断绝关系'}</button></div>${errorLine}`;
    }

    function refreshDetail() {
        const body = el('detail-body');
        const person = selectedPerson();
        body.innerHTML = person ? detailMarkup(person) : '<p class="rel-empty">这段关系已撤销。</p>';
    }

    function relationFields(person, candidate = false) {
        const linked = person?.linkedId;
        return `<div class="rel-fields"><label class="rel-field" data-rel-name ${linked && !candidate ? 'hidden' : ''}>姓名<input name="name" maxlength="80" value="${esc(person?.name)}" ${candidate || linked ? '' : 'required'} ${linked ? 'readonly' : ''}></label>
            <label class="rel-field">关系分类<select name="kind" data-native-select="true">${categories.map(kind => `<option${kind === person?.kind ? ' selected' : ''}>${kind}</option>`).join('')}</select></label></div>
            <label class="rel-field">关系称呼<input name="label" maxlength="80" placeholder="例如发小、姐姐、搭档" value="${esc(person?.label)}" ${candidate ? '' : 'required'}></label>
            <label class="rel-field">认识经过<textarea name="story" rows="2" maxlength="3000">${esc(person?.story)}</textarea></label>
            <label class="rel-field">关系寄语 <span class="rel-copy">选填</span><textarea name="note" rows="2" maxlength="400">${esc(person?.note)}</textarea></label>`;
    }

    function showEdit(person, trigger) {
        editing = person;
        el('edit-title').textContent = person ? '编辑关系' : '添加人脉';
        const links = model.lookupCharacters(ownerId);
        const linkControls = person ? '' : `<label class="rel-field">添加方式<select name="source" data-native-select="true"><option value="new">新建人物</option><option value="linked"${links.length ? '' : ' disabled'}>关联已有角色</option></select></label>
            <label class="rel-field" data-rel-link hidden>选择角色<select name="linkedId" data-native-select="true">${links.map(item => `<option value="${esc(item.id)}">${esc(model.nameOf(item))}</option>`).join('')}</select></label>`;
        el('edit-body').innerHTML = `<form class="rel-options" data-rel-form="edit">${linkControls}${person?.linkedId ? `<p>${esc(model.displayName(person))} <span class="rel-copy">已关联角色</span></p>` : ''}
            ${relationFields(person)}${errorLine}<div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="close">取消</button><button type="submit" class="rel-btn rel-primary">保存关系</button></div></form>`;
        showDialog('edit', trigger);
    }

    function renderSettings() {
        const { talk, auto, ownGroups, groupInvites } = owner();
        el('settings-body').innerHTML = `<div class="rel-block">
            <label class="rel-switch"><span class="rel-switch-copy">聊天里能谈起人脉<span class="rel-copy">聊天时可以自然提起相关的已保存关系</span></span><input type="checkbox" role="switch" aria-label="聊天里能谈起人脉" data-rel-option="talk" ${talk ? 'checked' : ''}></label>
            <label class="rel-switch"><span class="rel-switch-copy">角色主动管理人脉<span class="rel-copy">随剧情添加人脉、改变关系、断交或写寄语</span></span><input type="checkbox" role="switch" aria-label="角色主动管理人脉" data-rel-option="auto" ${auto ? 'checked' : ''}></label>
            <label class="rel-switch"><span class="rel-switch-copy">角色可以拥有自己的群聊<span class="rel-copy">角色可以和人脉里的成员提前建群，收到邀请前群聊只属于角色</span></span><input type="checkbox" role="switch" aria-label="角色可以拥有自己的群聊" data-rel-option="ownGroups" ${ownGroups ? 'checked' : ''}></label>
            <label class="rel-switch"><span class="rel-switch-copy">角色可以邀请我进群<span class="rel-copy">角色可以发出新群或已有群的邀请</span></span><input type="checkbox" role="switch" aria-label="角色可以邀请我进群" data-rel-option="groupInvites" ${groupInvites ? 'checked' : ''}></label></div>
            ${errorLine}<div class="rel-actions"><button type="button" class="rel-btn rel-primary" data-rel-action="close">完成</button></div>`;
    }

    function updateGenerationButton() {
        const job = generationJobs.get(ownerId);
        const button = buttonFor(root, 'generate');
        if (job?.controller) button.textContent = '生成中 · 查看进度';
        else if (job?.people) button.textContent = '查看生成结果';
        else if (job?.error) button.textContent = '重试生成人脉';
        else button.textContent = '一键生成人脉';
    }

    function generationDialogVisible(id) {
        return ownerId === id && !returning && modalStack.at(-1)?.dialog === el('generate');
    }

    function generationForm({ mode = 'add', count = 3, preference = '', error } = {}) {
        el('generate-title').textContent = '一键生成人脉';
        const body = el('generate-body');
        body.innerHTML = `<form class="rel-options" data-rel-form="generate" novalidate>
            <p class="rel-copy">根据角色的设定和已有关系拟出候选人物。</p>
            <label class="rel-option"><input name="mode" type="radio" value="full" ${mode === 'full' ? 'checked' : ''}>生成一套关系网</label>
            <label class="rel-option"><input name="mode" type="radio" value="add" ${mode === 'add' ? 'checked' : ''}>补充现有人脉</label>
            <div class="rel-field">
                <label for="rel-generation-count">生成人数 <span class="rel-copy">（1 到 ${maxGenerationCount} 位）</span></label>
                <div class="rel-count-controls">
                    <input id="rel-generation-count" name="count" type="number" inputmode="numeric" min="1" max="${maxGenerationCount}" step="1" value="${count}" required>
                    <button type="button" class="rel-btn" data-rel-action="random-count">随机</button>
                </div>
            </div>
            <label class="rel-field">补充要求<textarea name="preference" rows="2" maxlength="500" placeholder="选填，例如补充两位同事">${esc(preference)}</textarea></label>
            ${errorLine}
            <div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="close">取消</button><button type="submit" class="rel-btn rel-primary">生成预览</button></div></form>`;
        if (error) showError(body, error);
    }

    function candidateResults({ people, saving, saveError }) {
        el('generate-title').textContent = '查看生成结果';
        const body = el('generate-body');
        body.innerHTML = `<form class="rel-options" data-rel-form="candidates"><p class="rel-copy">勾选要保存的人物，也可以先改设定。已有人脉会保留。</p>
            ${people.map((person, index) => `<div class="rel-candidate" data-rel-candidate="${index}"><label class="rel-option"><input type="checkbox" data-rel-choose checked>${avatar(person)}<span class="rel-option-body"><strong>${esc(model.displayName(person))} · ${esc(person.label)}</strong><span class="rel-secondary">${esc(person.story)}</span></span></label><details><summary>编辑候选</summary><div class="rel-options">${relationFields(person, true)}</div></details></div>`).join('') || '<p class="rel-empty">这次没有生成可用的新人脉，可以调整要求后重试。</p>'}
            ${errorLine}<div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="generation-back" ${saving ? 'disabled' : ''}>返回</button><button type="submit" class="rel-btn rel-primary" ${people.length && !saving ? '' : 'disabled'}>保存所选</button></div></form>`;
        if (saveError) showError(body, saveError);
    }

    function showGeneration(job) {
        if (job?.controller) {
            el('generate-title').textContent = '正在生成人脉';
            el('generate-body').innerHTML = `<p class="rel-copy" role="status">可以先去别的页面。生成完成后会提示，回到这里就能查看结果。</p>
                <div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="stop-generation">停止生成</button><button type="button" class="rel-btn rel-primary" data-rel-action="close">先去别处</button></div>`;
        } else if (job?.people) {
            candidateResults(job);
        } else {
            generationForm(job);
        }
    }

    async function generatePeople(id, form) {
        const count = form.elements.count.valueAsNumber;
        if (!Number.isInteger(count) || count < 1 || count > maxGenerationCount) {
            showError(form, { message: `请输入 1 到 ${maxGenerationCount} 之间的整数。` });
            form.elements.count.focus();
            return;
        }

        const controller = new AbortController();
        const job = { mode: form.elements.mode.value, count, preference: form.elements.preference.value.trim(), controller };
        generationJobs.set(id, job);
        updateGenerationButton();
        showGeneration(job);
        buttonFor(el('generate-body'), 'close').focus({ preventScroll: true });

        let people, failure;
        try {
            people = await model.generate(id, { mode: job.mode, count, preference: job.preference, signal: controller.signal });
        } catch (error) {
            failure = error || new Error('人脉生成失败，请重试。');
        }
        if (controller.signal.aborted || generationJobs.get(id) !== job) return;

        job.controller = null;
        job.people = people;
        job.error = failure;
        if (ownerId === id) updateGenerationButton();
        if (generationDialogVisible(id)) {
            showGeneration(job);
            buttonFor(el('generate'), 'close').focus({ preventScroll: true });
        } else {
            const name = model.nameOf(character(id));
            const subject = name ? `「${name}」的人脉` : '人脉';
            window.showToast?.(job.error ? `${subject}生成失败，回到角色关系可重试。` : `${subject}已生成，回到角色关系查看结果。`);
        }
    }

    function confirmAction(type, trigger, eventId) {
        const person = selectedPerson();
        const ending = type === 'end';
        confirmation = { type, id: ending ? person.id : eventId };
        el('confirm-title').textContent = ending ? '确认断绝关系？' : '确认撤销这条变化？';
        el('confirm-body').innerHTML = `<p>${ending ? `断交后，仍可在「已断交」找到${esc(model.displayName(person))}和原来的记录。` : '关系将恢复到这次变化之前，原记录仍可查看。'}</p>
            ${ending ? '<label class="rel-field">断交原因<textarea name="reason" rows="2" maxlength="400" placeholder="选填"></textarea></label>' : ''}${errorLine}
            <div class="rel-actions"><button type="button" class="rel-btn" data-rel-action="close" autofocus>取消</button><button type="submit" class="rel-btn ${ending ? 'rel-danger' : 'rel-primary'}">${ending ? '确认断交' : '确认撤销'}</button></div>`;
        showDialog('confirm', trigger);
    }

    function showError(container, error) {
        const line = container.querySelector('[data-rel-error]') || el('status');
        line.textContent = error.message || '操作未保存，请重试。';
        line.hidden = false;
    }

    async function changeSetting(input) {
        const value = input.checked;
        const key = input.dataset.relOption;
        input.disabled = true;
        try {
            await model.setOption(ownerId, key, value);
        } catch (error) {
            if (input.isConnected) showError(el('settings-body'), error);
        } finally {
            if (input.isConnected) {
                input.disabled = false;
                input.checked = owner()[key] === true;
            }
        }
    }

    function formFields(container) {
        return Object.fromEntries(['name', 'kind', 'label', 'story', 'note'].map(key => [key, container.querySelector(`[name="${key}"]`)?.value]));
    }

    async function submit(form) {
        if (returning) return;
        const submitButton = form.querySelector('button[type="submit"]');
        if (submitButton.disabled) return;
        const requestOwner = ownerId;
        const frame = modalStack.at(-1);
        submitButton.disabled = true;
        form.querySelector('[data-rel-error]').hidden = true;
        try {
            switch (form.dataset.relForm) {
            case 'edit': {
                const data = formFields(form);
                if (editing) data.id = editing.id;
                else if (form.elements.source.value === 'linked') data.linkedId = form.elements.linkedId.value;
                await model.savePerson(requestOwner, data, editing);
                if (el('detail').open) refreshDetail();
                break;
            }
            case 'generate': {
                await generatePeople(requestOwner, form);
                return;
            }
            case 'candidates': {
                const job = generationJobs.get(requestOwner);
                if (!job?.people || job.saving) return;
                const checked = [...form.querySelectorAll('[data-rel-choose]:checked')];
                if (!checked.length) throw new Error('请勾选要保存的人物。');
                const people = checked.map(input => {
                    const card = input.closest('[data-rel-candidate]');
                    return { ...job.people[Number(card.dataset.relCandidate)], ...formFields(card) };
                });
                job.saving = true;
                job.saveError = null;
                buttonFor(form, 'generation-back').disabled = true;
                try {
                    await model.saveCandidates(requestOwner, people);
                } catch (error) {
                    job.saveError = error;
                    if (generationDialogVisible(requestOwner)) {
                        const activeForm = el('generate-body').querySelector('form');
                        buttonFor(activeForm, 'generation-back').disabled = false;
                        activeForm.querySelector('button[type="submit"]').disabled = false;
                        showError(activeForm, error);
                    }
                    return;
                } finally {
                    job.saving = false;
                }
                generationJobs.delete(requestOwner);
                if (ownerId === requestOwner) updateGenerationButton();
                if (generationDialogVisible(requestOwner)) requestBack();
                return;
            }
            case 'confirm': {
                const { type, id } = confirmation;
                if (type === 'end') await model.setEnded(requestOwner, id, true, form.elements.reason.value.trim());
                else await model.undo(requestOwner, id);
                if (el('detail').open) refreshDetail();
                if (el('history').open) el('history-body').innerHTML = activityRows(owner().log, true);
                break;
            }
            }
            if (ownerId === requestOwner && modalStack.at(-1) === frame) requestBack();
        } catch (error) {
            if (error.name !== 'AbortError' && modalStack.at(-1) === frame) showError(form, error);
        } finally {
            submitButton.disabled = false;
        }
    }

    entry.addEventListener('click', openScreen);
    model.changes.addEventListener('change', event => { if (event.detail === ownerId && session) render(); });
    root.addEventListener('change', event => {
        const input = event.target;
        if (input.dataset.relOption) void changeSetting(input);
        if (input.name !== 'source') return;
        const linked = input.value === 'linked';
        input.form.querySelector('[data-rel-link]').hidden = !linked;
        const name = input.form.querySelector('[data-rel-name]');
        name.hidden = linked;
        name.querySelector('input').required = !linked;
    });
    root.addEventListener('submit', event => {
        if (!event.target.dataset.relForm) return;
        event.preventDefault();
        void submit(event.target);
    });
    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || returning) return;
        if (button.dataset.relPerson) {
            selected = button.dataset.relPerson;
            refreshDetail();
            showDialog('detail', button);
            return;
        }
        if (button.dataset.relFilter) {
            filter = button.dataset.relFilter;
            render();
            el('content').querySelector(`[data-rel-filter="${filter}"]`)?.focus({ preventScroll: true });
            return;
        }
        if (button.dataset.relUndo) { confirmAction('undo', button, button.dataset.relUndo); return; }
        const action = button.dataset.relAction;
        switch (action) {
        case 'back': case 'close': requestBack(); break;
        case 'map': case 'list': view = action; render(); buttonFor(root, view).focus({ preventScroll: true }); break;
        case 'settings': renderSettings(); showDialog('settings', button); break;
        case 'add': case 'edit': showEdit(action === 'edit' ? selectedPerson() : null, button); break;
        case 'generate':
            showGeneration(generationJobs.get(ownerId));
            showDialog('generate', button);
            break;
        case 'random-count':
            button.form.elements.count.value = 1 + Math.floor(Math.random() * maxGenerationCount);
            button.form.querySelector('[data-rel-error]').hidden = true;
            break;
        case 'stop-generation': {
            const job = generationJobs.get(ownerId);
            job.controller.abort();
            job.controller = null;
            updateGenerationButton();
            generationForm(job);
            el('generate-body').querySelector('button[type="submit"]').focus({ preventScroll: true });
            break;
        }
        case 'generation-back':
            generationForm(generationJobs.get(ownerId));
            el('generate-body').querySelector('input:checked').focus({ preventScroll: true });
            break;
        case 'history': el('history-body').innerHTML = activityRows(owner().log, true); showDialog('history', button); break;
        case 'end': confirmAction('end', button); break;
        case 'restore':
            void model.setEnded(ownerId, selected, false).then(() => {
                if (el('detail').open) {
                    refreshDetail();
                    buttonFor(el('detail'), 'end')?.focus({ preventScroll: true });
                }
            }).catch(error => { if (el('detail').open) showError(el('detail-body'), error); });
            break;
        }
    });
})();
