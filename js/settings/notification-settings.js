(function () {
    'use strict';

    const policy = window.OvoNotificationPolicy;
    const runtime = window.OvoNotificationRuntime;
    const quietModes = { off: '关闭', schedule: '按时段', always: '始终免打扰' };
    const contentHelp = {
        hidden: '通知仅提示「有新消息」，同时隐藏角色名和头像。',
        name: '通知显示角色名，回复内容留在聊天里。',
        short: '通知显示角色名和一小段回复。',
        full: '尽量发送完整正文。长回复可能截断，点通知可看全文。'
    };
    const groupHelp = {
        separate: '每次回复发送一条，是否叠放由手机系统决定。',
        merge: '同一会话显示消息数和最新回复摘要，打开聊天后重新计数。',
        latest: '新回复替换同一会话的上一条通知。'
    };
    const exampleNames = ['示例角色', '另一位示例角色'];
    const examples = [
        '今晚见面时，可以一起看看新开的书店。',
        '我已经选好两本书，到时候一起翻翻。',
        '书店旁边还有一家咖啡馆，逛完可以坐一会儿。'
    ];
    const previews = new WeakMap();
    const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const previewSource = appleMobile
        ? document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content || 'OVO'
        : 'OVO';

    function element(tag, text, className) {
        const value = document.createElement(tag);
        if (text) value.textContent = text;
        if (className) value.className = className;
        return value;
    }

    function options(select, values) {
        select.replaceChildren(...Object.entries(values).map(([key, label]) => new Option(label, key)));
    }

    function setupScopePicker(app, trigger, getScopes, applyScopes) {
        const picker = app.querySelector('#ovo-notify-scope-picker');
        const part = name => picker.querySelector('[data-notify-scope-' + name + ']');
        const all = part('all');
        const list = part('list');
        const count = part('count');
        const confirm = part('confirm');
        let pending;
        let chats;
        let folders;

        function refresh() {
            for (const folder of folders) {
                let checked = 0;
                for (const chat of folder.chats) {
                    chat.checkbox.checked = pending.has(chat.id);
                    if (chat.checkbox.checked) checked++;
                }
                folder.checkbox.checked = checked === folder.chats.length;
                folder.checkbox.indeterminate = checked > 0 && !folder.checkbox.checked;
            }
            count.textContent = all.checked ? '全局设置' : `已选 ${pending.size} 个会话`;
            confirm.disabled = !all.checked && !pending.size;
        }

        function option(name, kind, onChange) {
            const label = element('label', '', 'ovo-notify-picker-option ovo-notify-picker-' + kind);
            const checkbox = element('input');
            checkbox.type = 'checkbox';
            checkbox.addEventListener('change', () => {
                all.checked = false;
                onChange(checkbox.checked);
                refresh();
            });
            label.append(checkbox, element('span', name));
            return { label, checkbox };
        }

        function toggle(id, checked) {
            if (checked) pending.add(id);
            else pending.delete(id);
        }

        trigger.addEventListener('click', () => {
            const unfiled = { name: '未分组', chats: [] };
            const byFolder = new Map((db.chatFolders || []).map(folder => [folder.id, { name: folder.name, chats: [] }]));
            const entries = [
                ...(db.characters || []).map(chat => [chat, chat.remarkName || chat.realName || '未命名角色']),
                ...(db.groups || []).map(chat => [chat, chat.name || '未命名群聊'])
            ];
            chats = new Map();
            for (const [{ id, folderId }, name] of entries) {
                if (!policy.validId(id) || chats.has(id)) continue;
                const chat = { id, name };
                chats.set(id, chat);
                (byFolder.get(folderId) || unfiled).chats.push(chat);
            }
            folders = [...byFolder.values(), unfiled].filter(folder => folder.chats.length);
            pending = new Set(getScopes().filter(id => chats.has(id)));
            all.checked = !pending.size;
            list.replaceChildren(...folders.map(folder => {
                const section = element('div', '', 'ovo-notify-picker-section');
                const group = option(folder.name, 'folder', checked => {
                    for (const chat of folder.chats) toggle(chat.id, checked);
                });
                folder.checkbox = group.checkbox;
                section.append(group.label);
                for (const chat of folder.chats) {
                    const row = option(chat.name, 'chat', checked => toggle(chat.id, checked));
                    chat.checkbox = row.checkbox;
                    section.append(row.label);
                }
                return section;
            }));
            refresh();
            picker.showModal();
            picker.querySelector('.ovo-notify-picker-body').scrollTop = 0;
        });

        all.addEventListener('change', () => {
            if (all.checked) pending.clear();
            refresh();
        });
        confirm.addEventListener('click', () => {
            const ids = [...chats.keys()].filter(id => pending.has(id));
            const label = ids.length > 1 ? `已选 ${ids.length} 个会话` : chats.get(ids[0])?.name || '全部会话';
            applyScopes(ids, label);
            picker.close();
        });
        part('cancel').addEventListener('click', () => picker.close());
        picker.addEventListener('click', event => {
            if (event.target !== picker) return;
            const rect = picker.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) picker.close();
        });
        picker.addEventListener('close', () => trigger.focus({ preventScroll: true }));
    }

    function exampleCards(config, scope, scene) {
        const scopeOptions = policy.resolve(config, scope);
        if (scene === 'quiet' && ['schedule', 'always'].includes(scopeOptions.quiet.mode)) return [];
        const messages = scene === 'sequence' ? [0, 1, 2] : scene === 'multiple' ? [0, 1, 2, 3] : [0];
        const result = new Map();
        for (const i of messages) {
            const alternate = i === 3;
            const id = alternate ? 'preview-b' : 'preview-a';
            const sender = exampleNames[Number(alternate)];
            const value = alternate ? config.global : scopeOptions;
            const output = policy.build({
                sender, room: alternate ? '读书会' : '周末约会',
                chat: id, type: 'private', avatarKey: 'ovo-notification-sample',
                text: scene === 'long' ? policy.testLong : examples[i % examples.length]
            }, { ...value, ...(scene === 'hidden' ? { content: 'hidden' } : {}) });
            const key = value.group === 'separate' ? 'reply-' + i : id;
            const count = value.group === 'merge' ? (result.get(key)?.count || 0) + 1 : 1;
            result.set(key, { output, count });
        }
        return [...result.values()].reverse();
    }

    async function renderPreview(target, config, scope = '', scene = 'single') {
        const revision = Symbol();
        previews.set(target, revision);
        const plans = exampleCards(config, scope, scene);
        const cards = await Promise.all(plans.map(async ({ output, count }) => {
            const card = element('article', '', 'ovo-notify-preview-card');
            card.dataset.notifyPreviewStyle = output.appearance.style;
            const head = element('div', '', 'ovo-notify-preview-source');
            // Only the preview follows the Home Screen identity. Keep the selected icon in the notification.
            const icon = await runtime.icon(appleMobile ? { icon: 'ovo' } : output.appearance);
            if (icon) {
                const image = element('img');
                image.alt = '';
                image.src = icon;
                image.addEventListener('error', () => image.remove(), { once: true });
                head.append(image);
            }
            head.append(element('span', previewSource), element('time', '现在'));
            const body = policy.countBody(output.body, count);
            card.append(head, element('strong', output.title), element('p', body));
            return card;
        }));
        if (previews.get(target) === revision) target.replaceChildren(...(cards.length ? cards : [
            element('p', '免打扰期间不会弹出通知，回复仍会出现在聊天里。', 'ovo-notify-hint')
        ]));
    }

    function setup(app) {
        const dialog = app.querySelector('[data-notify-dialog]');
        if (!dialog || dialog.dataset.ready) return;
        dialog.dataset.ready = 'true';

        const form = name => dialog.querySelector('[data-notify-' + name + ']');
        if (appleMobile) {
            form('preview-hint').textContent = '苹果设备通常显示主屏幕上的图标和名称。这里按默认图标和名称预览，实际显示以通知中心为准。';
            form('icon-hint').hidden = false;
        }
        const field = Object.fromEntries([
            'scope', 'scope-help', 'role-row', 'role', 'migration', 'fields', 'style', 'title', 'icon', 'icon-theme-row', 'icon-theme', 'upload-row', 'upload',
            'upload-status', 'content', 'content-help', 'group', 'group-help', 'renotify-row', 'renotify', 'in-chat',
            'quiet', 'times', 'start', 'end', 'quiet-help', 'scenario', 'preview', 'local-test', 'push-test', 'status', 'cancel', 'save'
        ].map(key => [key, form(key)]));
        const openers = [...app.querySelectorAll('[data-notify-open]')];
        const summaries = [...app.querySelectorAll('[data-notify-summary]')];
        const inline = app.querySelector('[data-notify-inline]');
        const background = window.OvoServerBackground;
        const ownedIcons = new Set();
        let draft;
        let source;
        let busy = false;
        let committed = false;
        let remoteWarning = '';
        let remoteError;
        let scopes = [];

        options(field.style, policy.styles);
        const presetList = form('preset-list');
        const presetButtons = new Map();
        for (const [style, name] of Object.entries(policy.styles)) {
            const button = element('button', name, 'ovo-notify-preset');
            button.type = 'button';
            button.addEventListener('click', () => {
                field.style.value = style;
                field.style.dispatchEvent(new Event('change'));
            });
            presetButtons.set(style, button);
            presetList?.append(button);
            const preset = policy.preset(style);
            void runtime.icon({ ...preset, iconTheme: style }).then(url => {
                if (!url) return;
                const icon = element('img');
                icon.src = url;
                icon.alt = '';
                button.prepend(icon);
            });
        }
        options(field.icon, policy.icons);
        options(field['icon-theme'], policy.styles);
        options(field.content, policy.contents);
        options(field.group, policy.groups);
        const selected = () => scopes.length ? scopes.map(id => draft.overrides[id]) : [draft.global];
        const effective = () => policy.resolve(draft, scopes[0]);
        const values = () => selected().map(value => value || draft.global);
        const quietValues = () => scopes.length ? selected().map(value => value?.quiet || { ...draft.quiet, mode: 'inherit' }) : [draft.quiet];
        const common = (items, key) => items.every(item => item[key] === items[0][key]) ? items[0][key] : undefined;
        const hasPush = () => background?.hasNotificationDevice() || !!db.magicRoom?.sysNotifPushDeviceId;
        const settingKeys = {
            style: 'style', title: 'title', icon: 'icon', 'icon-theme': 'iconTheme', content: 'content',
            group: 'group', renotify: 'renotify', 'in-chat': 'inChat'
        };

        function setScope(ids, label) {
            scopes = ids;
            field.scope.firstElementChild.textContent = label;
            fill();
        }

        setupScopePicker(app, field.scope, () => scopes, setScope);

        function updateSummary() {
            const config = runtime.editable();
            const legacy = !runtime.current() && runtime.legacyActive();
            const labels = [policy.styles[config.global.style], policy.contents[config.global.content]];
            for (const item of summaries) {
                const outdated = item.closest('[data-bg-notification-settings]') && background?.notificationNeedsUpdate();
                item.textContent = outdated ? '后台暂用已同步设置' : legacy ? '沿用原设置' : labels.join(' · ');
            }
            void renderPreview(inline, config);
        }

        function refreshPreview() {
            void renderPreview(field.preview, draft, scopes[0], field.scenario.value);
        }

        function status(value) {
            field.status.textContent = value || '';
            field.status.hidden = !value;
        }

        function updateVisibility() {
            const style = common(values(), 'style');
            for (const [key, button] of presetButtons) {
                button.setAttribute('aria-pressed', String(key === style));
                button.disabled = busy || (scopes.length > 0 && scopes.some(id => !draft.overrides[id]));
            }
            const items = values();
            const icon = common(items, 'icon');
            const group = common(items, 'group');
            const quiet = common(quietValues(), 'mode');
            const configured = scopes.filter(id => draft.overrides[id]).length;
            field.fields.disabled = busy || configured < scopes.length;
            field['role-row'].hidden = !scopes.length;
            field.role.checked = scopes.length > 0 && configured === scopes.length;
            field.role.indeterminate = configured > 0 && configured < scopes.length;
            field['scope-help'].hidden = scopes.length < 2;
            field['icon-theme-row'].hidden = icon !== 'preset';
            field['upload-row'].hidden = icon !== 'custom';
            field['upload-status'].textContent = items.every(value => value.customIcon) ? '已选图片。图片保存在当前设备。' : '支持 5 MB 以内的图片。';
            field['renotify-row'].hidden = group === 'separate';
            field.times.hidden = quiet !== 'schedule';
            field['content-help'].textContent = contentHelp[common(items, 'content')] || '';
            field['group-help'].textContent = groupHelp[group] || '';
            field['quiet-help'].textContent = quiet === 'schedule'
                ? '按本机时区（' + draft.zone + '）生效。跨午夜时结束时间在次日。'
                : quiet ? '免打扰期间照常收消息，结束后不补发通知。' : '';
            field['push-test'].hidden = !hasPush();
        }

        function fillValue(input, value) {
            if (input.type === 'checkbox') {
                input.checked = value === true;
                input.indeterminate = value === undefined;
                input.setAttribute('role', input.indeterminate ? 'checkbox' : 'switch');
                return;
            }
            if (input instanceof HTMLSelectElement) {
                input.querySelector('option[value=""]')?.remove();
                if (value === undefined) {
                    const mixed = new Option('各会话设置不同', '');
                    mixed.disabled = true;
                    input.prepend(mixed);
                }
            }
            input.value = value ?? '';
        }

        function fill() {
            const items = values();
            const quiet = quietValues();
            for (const [fieldKey, key] of Object.entries(settingKeys)) fillValue(field[fieldKey], common(items, key));
            field.title.placeholder = common(items, 'title') === undefined ? '各会话设置不同' : '按预设显示';
            options(field.quiet, scopes.length ? { inherit: '沿用全局', ...quietModes } : quietModes);
            fillValue(field.quiet, common(quiet, 'mode'));
            for (const key of ['start', 'end']) fillValue(field[key], common(quiet, key));
            field.upload.value = '';
            updateVisibility();
            refreshPreview();
        }

        function edit(key) {
            const items = selected();
            if (items.some(value => !value)) return;
            const input = field[key];
            if (key === 'style') {
                const { style, content, icon, iconTheme, title } = policy.preset(input.value);
                for (const value of items) Object.assign(value, { style, content, icon, iconTheme, title });
            } else if (Object.hasOwn(settingKeys, key)) {
                for (const value of items) value[settingKeys[key]] = input.type === 'checkbox' ? input.checked : input.value;
            } else {
                const property = key === 'quiet' ? 'mode' : key;
                for (const value of items) {
                    const quiet = policy.quietHours({ ...(scopes.length ? value.quiet : draft.quiet), [property]: input.value });
                    if (scopes.length) value.quiet = quiet;
                    else draft.quiet = quiet;
                }
            }
            if (key === 'title') {
                field.title.placeholder = '按预设显示';
                refreshPreview();
            } else fill();
        }

        function setBusy(value) {
            busy = value;
            for (const key of ['scope', 'role', 'style', 'scenario', 'local-test', 'push-test', 'cancel', 'save']) field[key].disabled = value;
            updateVisibility();
        }

        async function action(work) {
            setBusy(true);
            status('');
            try { await work(); }
            catch (error) {
                const detail = background?.explain(error) || error.message || '操作未完成，请重试。';
                status(detail);
                background?.feedback('通知操作未完成', detail, error);
            }
            finally { setBusy(false); }
        }

        function testOptions() {
            const value = effective();
            if (value.icon === 'custom' && !value.customIcon && field.scenario.value !== 'hidden') throw new Error('请先上传通知图标。');
            return { ...value, ...(field.scenario.value === 'hidden' ? { content: 'hidden' } : {}),
                ...(field.scenario.value === 'long' ? { sample: 'long' } : {}) };
        }

        for (const opener of openers) opener.addEventListener('click', () => {
            source = opener;
            committed = false;
            remoteWarning = '';
            remoteError = undefined;
            draft = runtime.editable();
            field.scenario.value = 'single';
            field.migration.hidden = !!runtime.current() || !runtime.legacyActive();
            status('');
            setScope([], '全部会话');
            dialog.showModal();
            dialog.querySelector('.ovo-notify-body').scrollTop = 0;
            dialog.querySelector('h2').focus({ preventScroll: true });
        });

        field.scenario.addEventListener('change', refreshPreview);
        field.role.addEventListener('change', () => {
            if (field.role.checked) {
                const missing = scopes.filter(id => !draft.overrides[id]);
                if (Object.keys(draft.overrides).length + missing.length > 500) {
                    updateVisibility();
                    background?.feedback('无法添加更多会话', '最多可为 500 个会话单独设置，请减少选择后重试。', new Error('通知会话覆盖数量达到上限'));
                    return;
                }
                for (const id of missing) draft.overrides[id] = { ...draft.global, quiet: { ...draft.quiet, mode: 'inherit' } };
            } else {
                for (const id of scopes) delete draft.overrides[id];
            }
            status('');
            fill();
        });
        for (const key of [...Object.keys(settingKeys), 'quiet', 'start', 'end']) {
            field[key].addEventListener(key === 'title' ? 'input' : 'change', () => edit(key));
        }
        field.upload.addEventListener('change', () => {
            const file = field.upload.files[0];
            if (!file) return;
            void action(async () => {
                const id = await runtime.uploadIcon(file);
                ownedIcons.add(id);
                for (const value of selected()) value.customIcon = id;
                field.upload.value = '';
                refreshPreview();
            });
        });
        field['local-test'].addEventListener('click', () => void action(async () => {
            await runtime.send(policy.testPayload(testOptions()));
            background?.feedback('已发送本机测试', '请查看系统通知中心。');
        }));
        field['push-test'].addEventListener('click', () => void action(async () => {
            const value = testOptions();
            const saved = db.magicRoom;
            const result = background?.hasNotificationDevice()
                ? await background.testNotification(value)
                : await OvoPush.test({ url: saved.sysNotifServerUrl, key: saved.sysNotifServerKey }, saved.sysNotifPushDeviceId, value);
            background?.feedback('已发送测试推送', result.styled ? '请查看系统通知中心。' : '服务器已发送通用测试通知，请查看系统通知中心。');
        }));

        field.save.addEventListener('click', () => void action(async () => {
            const data = policy.settings(draft);
            for (const value of [data.global, ...Object.values(data.overrides)]) {
                if (value.icon === 'custom' && !value.customIcon) throw new Error('选中「上传的图片」后，请先选择通知图标。');
            }
            for (const quiet of [data.quiet, ...Object.values(data.overrides).map(value => value.quiet)]) {
                if (quiet.mode === 'schedule' && quiet.start === quiet.end) throw new Error('免打扰的开始和结束时间需不同，全天可选「始终免打扰」。');
            }
            const saved = db.magicRoom || (db.magicRoom = {});
            const previous = saved.sysNotifAppearance;
            saved.sysNotifAppearance = data;
            try {
                if (await saveGlobalSettings(['magicRoom']) === false) throw new Error('通知设置保存失败，请重试。');
            } catch (error) {
                if (previous) saved.sysNotifAppearance = previous;
                else delete saved.sysNotifAppearance;
                throw error;
            }
            runtime.broadcast();
            if (background?.hasNotificationDevice()) {
                try {
                    if (await background.syncNotification(data) !== true) throw new Error('后台未确认保存通知样式。');
                } catch (error) {
                    remoteWarning = '本机已应用新样式，后台推送暂时沿用之前的样式。';
                    remoteError = error;
                }
            }
            committed = true;
            dialog.close();
        }));
        field.cancel.addEventListener('click', () => dialog.close());
        dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
        dialog.addEventListener('click', event => {
            if (event.target !== dialog || busy) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
        });
        dialog.addEventListener('close', () => {
            const latest = runtime.current();
            const inUse = new Set(latest ? [latest.global, ...Object.values(latest.overrides)].map(value => value.customIcon) : []);
            for (const id of ownedIcons) {
                if (!inUse.has(id)) void runtime.forgetIcon(id);
            }
            ownedIcons.clear();
            if (source?.isConnected) source.focus({ preventScroll: true });
            updateSummary();
            if (committed) background?.feedback('通知设置已保存', remoteWarning || '新样式已应用。', remoteError);
        });
        window.addEventListener('ovo-notification-settings', updateSummary);
        updateSummary();
    }

    window.OvoNotificationSettings = { setup };
})();
