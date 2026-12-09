(() => {
    const dialog = document.getElementById('ovo-beauty-room');
    if (!dialog) return;
    const style = window.OvoBeautyStyle;
    const by = selector => dialog.querySelector(selector);
    const nameDialog = document.getElementById('ovo-beauty-name');
    const nameForm = nameDialog.querySelector('form');
    const colorDialog = by('[data-obr-color-dialog]');
    const colorTitle = colorDialog.querySelector('h2');
    const colorBoard = colorDialog.querySelector('[data-obr-color-board]');
    const hueInput = colorDialog.querySelector('[data-obr-color-hue]');
    const colorValue = colorDialog.querySelector('[data-obr-color-value]');
    const colorError = colorDialog.querySelector('.obr-color-error');
    const frame = by('.obr-scene');
    const editing = by('.obr-editing');
    const filterMode = by('[data-obr-filter-mode]');
    const colorLabels = {
        background: '聊天背景', sent: '自己的气泡', received: '对面的气泡', sentText: '自己的字', receivedText: '对面的字',
        header: '标题栏底色', headerText: '标题栏文字', composer: '输入框底色', composerText: '输入框文字', border: '气泡边框颜色'
    };
    const shapeLabels = { radius: '气泡圆角', stroke: '边框宽度', opacity: '气泡不透明度', avatar: '头像圆角' };
    const filterLabels = { strength: '强度', brightness: '明暗', saturation: '颜色浓淡' };
    const layerLabels = { x: '左右位置', y: '上下位置', size: '大小', angle: '角度', opacity: '不透明度' };
    const wallpaperLabels = { x: '壁纸左右位置', y: '壁纸上下位置', scale: '壁纸缩放' };
    const storedDrafts = new Map();
    let session;
    let gesture;
    let filePurpose;
    let liveHost;
    let liveSurface;
    let previewDocument;
    let scene;
    let stage;
    let sampled;
    let movingWallpaper = false;
    let backdropPressed = false;
    let returningFromRoom = false;
    let closingFocus = null;
    let colorEdit;

    function actionButton(action) { return by(`[data-obr-action="${action}"]`); }
    function currentChat() {
        if (typeof currentChatType === 'undefined') return;
        if (currentChatType === 'group') return db.groups.find(chat => chat.id === currentChatId);
        if (currentChatType === 'private') return db.characters.find(chat => chat.id === currentChatId);
    }
    function cssSettings(chat, type) {
        const group = type === 'group';
        const settings = document.getElementById(group ? 'group-settings-screen' : 'chat-settings-screen');
        const textarea = document.getElementById(group ? 'setting-group-custom-bubble-css' : 'setting-custom-bubble-css');
        const toggle = document.getElementById(group ? 'setting-group-use-custom-css' : 'setting-use-custom-css');
        const saved = { text: chat.customBubbleCss || '', enabled: Boolean(chat.useCustomBubbleCss) };
        const draft = settings?.classList.contains('active') && textarea && toggle
            ? { text: textarea.value, enabled: toggle.checked }
            : saved;
        return { saved, draft, textarea };
    }
    function hasCssChanges() {
        return session.css.text !== session.savedCss.text || session.css.enabled !== session.savedCss.enabled;
    }
    function renderSource() {
        const { text, enabled } = session.css;
        by('[data-obr-source]').textContent = (text.trim()
            ? enabled ? '以此聊天 CSS 为底稿' : '此聊天 CSS 未启用'
            : '当前聊天原样 · 未填写 CSS') + (hasCssChanges() ? ' · 应用时一并保存' : '');
    }
    function presets() { return Array.isArray(db.beautyRoomPresets) ? db.beautyRoomPresets : []; }
    function variant() { return session.draft[session.mode]; }
    function selectedLayer() { return variant().layers[session.selected]; }
    function announce(message) { by('.obr-status').textContent = message; }
    function element(tag, className, text, doc = document) {
        const node = doc.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }
    function makeFields(container, labels, group, ranges) {
        for (const [key, text] of Object.entries(labels)) {
            const label = element('div', 'obr-field', text);
            const input = element('input');
            input.type = 'range';
            input.dataset.obrField = key;
            input.dataset.obrGroup = group;
            [input.min, input.max] = ranges[key];
            input.setAttribute('aria-label', text);
            const number = element('input', 'obr-number');
            number.type = 'number';
            number.inputMode = 'numeric';
            number.min = input.min;
            number.max = input.max;
            number.setAttribute('aria-label', `${text}数值`);
            number.dataset.obrField = key;
            number.dataset.obrGroup = group;
            label.append(number, input);
            container.append(label);
        }
    }
    function makeColorFields(container, labels, group) {
        for (const [key, text] of Object.entries(labels)) {
            const button = element('button', 'obr-field obr-color-field', text);
            button.type = 'button';
            button.dataset.obrColor = key;
            button.dataset.obrGroup = group;
            button.setAttribute('aria-haspopup', 'dialog');
            const swatch = element('span', 'obr-color-swatch');
            swatch.setAttribute('aria-hidden', 'true');
            button.append(swatch);
            container.append(button);
        }
    }
    makeColorFields(by('[data-obr-colors]'), colorLabels, 'theme');
    makeFields(by('[data-obr-shape]'), shapeLabels, 'theme', style.shapes);
    makeColorFields(by('[data-obr-filter-tint]'), { tint: '偏色' }, 'filter');
    makeFields(by('[data-obr-filter-sliders]'), filterLabels, 'filter', style.filterRanges);
    makeFields(by('[data-obr-layer-controls]'), layerLabels, 'layer', style.positions);
    makeFields(by('[data-obr-wallpaper-controls]'), wallpaperLabels, 'wallpaper', style.wallpaperRanges);

    const imageRatios = new Map();
    function wallSource(host, config, chat) {
        const personal = style.wallpaper(chat?.chatBg);
        const global = personal ? '' : style.wallpaper(db.globalChatWallpaper);
        if (config.wallpaper) return { url: style.url(config.wallpaper), settings: null };
        const view = host.ownerDocument.defaultView;
        for (const node of [host.querySelector('#message-area'), host.querySelector('main.content'), host]) {
            const match = /^url\("(.*)"\)$/.exec(view.getComputedStyle(node).backgroundImage);
            if (match && style.wallpaper(match[1])) {
                if (global && match[1] === new URL(global, location.href).href) break;
                return { url: match[1], settings: null };
            }
        }
        return { url: personal || global, settings: getWallpaperAppearance('globalChatWallpaper', global) };
    }

    function wallFrame(config, source) {
        const settings = source.settings;
        return config.wallpaperFrame || { x: 50 - (settings?.x || 0) * 50, y: 50 - (settings?.y || 0) * 50, scale: settings?.scale || 100 };
    }

    function paintRoomWallpaper(host, surface, config, source) {
        const node = surface.querySelector('.obr-wallpaper');
        const active = Boolean(config.wallpaper || config.wallpaperFrame && source.url);
        host.toggleAttribute('data-obr-wall', active);
        if (!active) {
            paintWallpaperBackground(node, '', null);
            return;
        }
        const { x, y, scale } = wallFrame(config, source);
        const options = { x: 1 - x / 50, y: 1 - y / 50, scale, ratio: source.settings?.ratio || 0, dim: source.settings?.dim || 0 };
        node.obrWallpaperOptions = options;
        paintWallpaperBackground(node, source.url, options);
        if (scale <= 100 || options.ratio || !source.url) return;
        if (!imageRatios.has(source.url)) {
            if (imageRatios.size >= 16) imageRatios.delete(imageRatios.keys().next().value);
            imageRatios.set(source.url, readImage(source.url).then(image => image.naturalWidth / image.naturalHeight, () => 0));
        }
        void imageRatios.get(source.url).then(ratio => {
            if (ratio && node.isConnected && node.obrWallpaperOptions === options && host.hasAttribute('data-obr-wall')) {
                paintWallpaperBackground(node, source.url, { ...options, ratio });
            }
        });
    }

    function place(node, layer) {
        node.style.setProperty('--obr-x', `${layer.x}%`);
        node.style.setProperty('--obr-y', `${layer.y}%`);
        node.style.setProperty('--obr-size', `${layer.size}%`);
        node.style.setProperty('--obr-angle', `${layer.angle}deg`);
        node.style.setProperty('--obr-layer-alpha', layer.opacity / 100);
    }

    function playEffect(node, layer) {
        if (layer.effect === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const target = node.querySelector('img');
        target.getAnimations().forEach(animation => animation.cancel());
        const animation = layer.effect === 'sweep'
            ? [{ filter: 'brightness(1)', clipPath: 'inset(0)' }, { filter: 'brightness(1.7)', clipPath: 'inset(0)', offset: .45 }, { filter: 'brightness(1)' }]
            : [{ filter: 'brightness(1)' }, { filter: 'brightness(1.65) contrast(1.2)', offset: .35 }, { filter: 'brightness(1)' }];
        target.animate(animation, { duration: layer.effect === 'sweep' ? 740 : 430, easing: 'ease-in-out' });
        if (layer.effect === 'sweep') {
            const shine = node.querySelector('.obr-shine');
            shine.getAnimations().forEach(running => running.cancel());
            shine.animate([{ transform: 'translateX(-135%)' }, { transform: 'translateX(135%)' }], { duration: 720, easing: 'ease-out' });
        }
    }

    function renderLayers(surface, layers, preview) {
        const planes = { back: surface.querySelector('.obr-behind'), front: surface.querySelector('.obr-front') };
        Object.values(planes).forEach(plane => plane.replaceChildren());
        layers.forEach((layer, index) => {
            const doc = surface.ownerDocument;
            const node = element(preview || layer.effect !== 'none' ? 'button' : 'div', 'obr-layer', null, doc);
            if (node.tagName === 'BUTTON') {
                node.type = 'button';
                node.setAttribute('aria-label', layer.name);
            }
            const image = element('img', null, null, doc);
            image.src = style.url(layer.image);
            image.alt = '';
            image.draggable = false;
            node.append(image, element('span', 'obr-shine', null, doc));
            node.dataset.obrIndex = index;
            place(node, layer);
            if (preview) node.setAttribute('aria-pressed', String(index === session.selected));
            else if (layer.effect !== 'none') node.addEventListener('click', () => playEffect(node, layer));
            planes[layer.plane].append(node);
        });
    }

    function ensureSurfaces(surface) {
        if (surface.querySelector(':scope > .obr-wallpaper')) return;
        const doc = surface.ownerDocument;
        const wall = element('div', 'obr-wallpaper obr-live', null, doc);
        wall.setAttribute('aria-hidden', 'true');
        surface.prepend(wall, element('div', 'obr-decorations obr-behind obr-live', null, doc));
        surface.append(element('div', 'obr-decorations obr-front obr-live', null, doc));
    }

    function renderChat(chat, type) {
        const host = document.getElementById('chat-room-screen');
        const surface = host?.querySelector('main.content');
        if (!surface) return;
        if (!liveHost || liveHost !== host) {
            liveHost = host;
            liveSurface = surface;
            surface.addEventListener('click', event => {
                if (host.dataset.ovoBeauty !== 'live' || (event.target !== surface && event.target.id !== 'message-area')) return;
                const candidates = [...surface.querySelectorAll('.obr-behind button.obr-layer')].reverse();
                const target = candidates.find(node => {
                    const bounds = node.getBoundingClientRect();
                    return event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
                });
                target?.click();
            });
        }
        if ((type !== 'private' && type !== 'group') || !chat?.beautyRoomStyle) {
            delete host.dataset.ovoBeauty;
            delete host.dataset.obrTuned;
            host.removeAttribute('data-obr-wall');
            liveSurface.querySelectorAll(':scope > .obr-live').forEach(node => node.remove());
            return;
        }
        const theme = style.normalize(chat.beautyRoomStyle, chat);
        const config = theme[style.isNight() ? 'dark' : 'light'];
        host.dataset.ovoBeauty = 'live';
        style.apply(host, config);
        ensureSurfaces(surface);
        host.removeAttribute('data-obr-wall');
        paintRoomWallpaper(host, surface, config, wallSource(host, config, chat));
        renderLayers(liveSurface, config.layers, false);
    }

    const messages = {
        normal: [['received', '今天想试试哪种配色？'], ['sent', '这套看起来很舒服。']],
        long: [['received', '试试这段比较长的消息。壁纸有很多细节时，小字和浅色气泡容易混在一起。这里可以一起看换行、圆角和字色。'], ['sent', '看看文字有没有被装饰挡住。']],
        burst: [['received', '先看一眼白天版。'], ['received', '还有夜间版。'], ['sent', '两套看起来都很清楚。']],
        image: [['received', '图片消息'], ['sent', '图片和气泡能一起看。']]
    };

    function renderSample(chat) {
        if (!stage) return;
        const sample = stage.querySelector('#message-area');
        const example = by('[data-obr-preview]').value;
        const { text, enabled } = session.css;
        const entry = { type: session.type, chat: { ...chat, customBubbleCss: text, useCustomBubbleCss: enabled } };
        sample.replaceChildren();
        let previous;
        for (const [index, [side, text]] of messages[example].entries()) {
            const message = { role: side === 'sent' ? 'user' : 'assistant', senderId: chat.members?.[0]?.id };
            appendWallpaperPreviewMessage(sample, entry, { message, text }, previous);
            const row = sample.lastElementChild;
            const avatar = row.querySelector('.message-avatar');
            if (avatar && session.type === 'private') window.OvoAvatarFrames?.decorate(avatar, side === 'sent' ? chat.myAvatarFrame : chat.characterAvatarFrame);
            if (example === 'image' && index === 0) {
                const image = element('img', 'obr-message-image', null, previewDocument);
                image.src = style.assets['@moon'];
                image.alt = '示例图片消息';
                row.querySelector('.bubble-content').replaceChildren(image);
            }
            previous = message;
        }
    }

    function mountPreview(chat) {
        if (!previewDocument) return;
        const { text, enabled } = session.css;
        const entry = {
            type: session.type, name: chat.remarkName || chat.realName || chat.name,
            chat: { ...chat, customBubbleCss: text, useCustomBubbleCss: enabled, history: [] }
        };
        scene = buildWallpaperChatPreview(previewDocument, entry);
        scene.dataset.ovoBeauty = 'preview';
        stage = scene.querySelector('main.content');
        const header = scene.querySelector('#chat-room-header-default');
        header.inert = true;
        const scroll = element('div', 'obr-preview-scroll', null, previewDocument);
        scroll.tabIndex = 0;
        scroll.setAttribute('role', 'region');
        scroll.setAttribute('aria-label', '聊天预览内容');
        scroll.append(header, stage.querySelector('#message-area'));
        stage.append(scroll);
        scene.querySelector('.chat-input-wrapper').inert = true;
        const phone = element('div', 'phone-screen', null, previewDocument);
        phone.append(scene);
        previewDocument.body.replaceChildren(phone);
        setWallpaperBackground(scene, chat.chatBg || db.globalChatWallpaper, chat.chatBg ? undefined : 'globalChatWallpaper');
        ensureSurfaces(stage);
        bindDrag(stage);
        renderSample(chat);
        refreshPreview();
    }

    frame.addEventListener('load', async () => {
        const doc = frame.contentDocument;
        if (!doc?.querySelector('meta[name="wallpaper-scene-preview"]')) return;
        doc.documentElement.classList.add('obr-preview-document');
        doc.documentElement.style.cssText = document.documentElement.style.cssText;
        doc.body.className = document.body.className;
        doc.body.classList.remove('has-statusbar');
        await copyWallpaperPreviewStyles(doc);
        if (frame.contentDocument !== doc) return;
        previewDocument = doc;
        doc.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !dialog.open || colorDialog.open || session?.busy) return;
            event.preventDefault();
            dialog.close();
        });
        if (session && dialog.open) mountPreview(currentChat());
    });

    function sampleAppearance() {
        const view = previewDocument.defaultView;
        const css = selector => view.getComputedStyle(scene.querySelector(selector));
        const sent = css('.message-bubble.sent');
        const received = css('.message-bubble.received');
        const header = css('#chat-room-header-default');
        const title = css('#chat-room-title');
        const composer = css('#message-input');
        const area = css('#message-area');
        const background = [area.backgroundColor, view.getComputedStyle(stage).backgroundColor, view.getComputedStyle(scene).backgroundColor]
            .find(color => color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)');
        const colorValues = {
            background, sent: sent.backgroundColor, received: received.backgroundColor,
            sentText: css('.message-bubble.sent .bubble-content').color, receivedText: css('.message-bubble.received .bubble-content').color,
            header: header.backgroundColor, headerText: title.color, composer: composer.backgroundColor, composerText: composer.color,
            border: sent.borderTopColor
        };
        const defaults = style.defaults(currentChat())[session.mode];
        for (const [key, value] of Object.entries(colorValues)) colorValues[key] = style.toHex(value, defaults[key]);
        const avatar = scene.querySelector('.message-avatar');
        const radius = avatar && view.getComputedStyle(avatar).borderTopLeftRadius;
        const avatarRadius = radius?.endsWith('%') ? parseFloat(radius) : parseFloat(radius) / avatar?.offsetWidth * 100;
        return { ...colorValues, radius: parseFloat(sent.borderTopLeftRadius) || 0, stroke: parseFloat(sent.borderTopWidth) || 0,
            opacity: Math.round(Number(sent.opacity) * 100), avatar: Number.isFinite(avatarRadius) ? avatarRadius : defaults.avatar };
    }

    let sourceWallpaper = { url: '', settings: null };
    function refreshPreview() {
        if (scene) {
            previewDocument.documentElement.dataset.ovoTheme = session.mode;
            previewDocument.body.classList.toggle('night-mode-active', session.mode === 'dark');
            delete scene.dataset.obrTuned;
            scene.removeAttribute('data-obr-wall');
            sampled = sampleAppearance();
            sourceWallpaper = wallSource(scene, variant(), currentChat());
        }
        renderStage();
        renderControls();
    }

    function displayedConfig() {
        const config = variant();
        if (!sampled) return config;
        return { ...config, ...Object.fromEntries(Object.entries(sampled).filter(([key]) =>
            !config.tuned.includes(key) && (config.filter.mode === 'none' || !style.filterColors.includes(key))
        )) };
    }

    function renderContrast() {
        const config = displayedConfig();
        const weak = style.lowContrast(config) || config.opacity < 80;
        by('[data-obr-contrast]').textContent = weak ? '部分文字可能不够清楚' : '文字对比度正常';
        actionButton('contrast').hidden = !weak;
    }

    function renderStage() {
        if (!scene) return;
        const config = variant();
        style.apply(scene, config);
        paintRoomWallpaper(scene, stage, config, sourceWallpaper);
        stage.classList.toggle('obr-moving-wallpaper', movingWallpaper && Boolean(sourceWallpaper.url));
        renderLayers(stage, config.layers, true);
        renderContrast();
    }

    function fieldTarget(input) {
        switch (input.dataset.obrGroup) {
            case 'layer': return selectedLayer();
            case 'filter': return variant().filter;
            case 'wallpaper': return variant().wallpaperFrame;
            default: return variant();
        }
    }

    function renderControls() {
        dialog.querySelectorAll('[data-obr-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.obrMode === session.mode)));
        const config = variant();
        const layer = selectedLayer();
        const filter = config.filter;
        const custom = filter.mode === 'custom';
        const displayed = displayedConfig();
        filterMode.value = filter.mode;
        by('[data-obr-filter-controls]').hidden = filter.mode === 'none';
        by('[data-obr-filter-tint]').hidden = !custom;
        for (const key of ['brightness', 'saturation']) by(`[data-obr-field="${key}"]`).parentElement.hidden = !custom;
        by('[data-obr-layer-editor]').hidden = !layer;
        by('[data-obr-wallpaper-editor]').hidden = !sourceWallpaper.url;
        by('[data-obr-layer-hint]').hidden = !config.layers.length;
        actionButton('move-wallpaper').setAttribute('aria-pressed', String(movingWallpaper));
        by('[data-obr-picked]').hidden = !session.picked;
        for (const input of dialog.querySelectorAll('[data-obr-field]')) {
            const group = input.dataset.obrGroup;
            const fields = group === 'theme' ? displayed : group === 'wallpaper' ? wallFrame(config, sourceWallpaper) : fieldTarget(input);
            const value = fields?.[input.dataset.obrField];
            if (value === undefined) continue;
            input.value = Math.round(value);
        }
        dialog.querySelectorAll('[data-obr-color]').forEach(button => {
            const fields = button.dataset.obrGroup === 'theme' ? displayed : filter;
            button.style.setProperty('--obr-picked-color', fields[button.dataset.obrColor]);
        });
        if (layer) dialog.querySelectorAll('[data-obr-layer-field]').forEach(input => { input.value = layer[input.dataset.obrLayerField]; });
        const options = by('[data-obr-layers]');
        options.replaceChildren();
        config.layers.forEach((item, index) => {
            const button = element('button', 'btn btn-small btn-neutral', item.name);
            button.type = 'button';
            button.dataset.obrSelect = index;
            button.setAttribute('aria-pressed', String(index === session.selected));
            options.append(button);
        });
        actionButton('undo').disabled = !session.undo.length;
        updateApplyButton();
    }

    function matchesSettings(draft, saved) {
        if (draft === saved) return true;
        if (!draft || !saved || typeof draft !== 'object' || typeof saved !== 'object') return false;
        return Object.keys(draft).length === Object.keys(saved).length
            && Object.entries(saved).every(([key, value]) => key === 'tuned'
                ? draft.tuned.length === value.length && value.every(field => draft.tuned.includes(field))
                : matchesSettings(draft[key], value));
    }

    function hasChanges() {
        if (hasCssChanges()) return true;
        if (session.useOriginal) return !session.baselineOriginal;
        return !matchesSettings(session.draft, session.baseline);
    }

    function updateApplyButton() {
        actionButton('apply').disabled = session.busy || !hasChanges();
    }

    function renderPresets() {
        const list = by('[data-obr-presets]');
        const items = presets();
        list.replaceChildren();
        items.forEach((item, index) => {
            const button = element('button', 'obr-link kkt-item');
            button.type = 'button';
            button.dataset.obrPreset = index;
            const arrow = element('span', 'kkt-arrow', '›');
            arrow.setAttribute('aria-hidden', 'true');
            button.append(element('span', 'kkt-item-label', item.name), arrow);
            list.append(button);
        });
        by('[data-obr-mix-options]').hidden = !items.length;
        by('[data-obr-presets-empty]').hidden = Boolean(items.length);
    }

    function removeBuiltInButterfly(theme) {
        let removed = false;
        for (const variant of Object.values(theme)) {
            const layers = variant.layers.filter(layer => layer.image !== '@butterfly' && layer.image !== style.assets['@butterfly']);
            if (layers.length === variant.layers.length) continue;
            variant.layers = layers;
            removed = true;
        }
        return removed;
    }

    function snapshot() {
        return { draft: structuredClone(session.draft), selected: session.selected, mode: session.mode, useOriginal: session.useOriginal };
    }

    function remember() {
        session.undo.push(snapshot());
        if (session.undo.length > 24) session.undo.shift();
    }

    function edit(update) {
        editingField = null;
        remember();
        session.useOriginal = false;
        update();
        refreshPreview();
    }

    function setTuned(config, keys, input = displayedConfig()) {
        for (const key of keys) {
            config[key] = input[key];
            if (!config.tuned.includes(key)) config.tuned.push(key);
        }
    }

    function renderColorPicker(hex) {
        const { hue, saturation, brightness } = colorEdit;
        colorDialog.style.setProperty('--obr-picked-color', hex);
        colorBoard.style.setProperty('--obr-picker-hue', hue);
        colorBoard.style.setProperty('--obr-picker-x', `${saturation * 100}%`);
        colorBoard.style.setProperty('--obr-picker-y', `${(1 - brightness) * 100}%`);
        hueInput.value = Math.floor(hue);
        colorValue.removeAttribute('aria-invalid');
        colorError.hidden = true;
    }

    function setPickerHex(hex) {
        const [red, green, blue] = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);
        const max = Math.max(red, green, blue);
        const delta = max - Math.min(red, green, blue);
        if (delta) {
            let sector;
            if (max === red) sector = (green - blue) / delta;
            else if (max === green) sector = 2 + (blue - red) / delta;
            else sector = 4 + (red - green) / delta;
            colorEdit.hue = (sector * 60 + 360) % 360;
        }
        colorEdit.saturation = max ? delta / max : 0;
        colorEdit.brightness = max;
        renderColorPicker(hex);
    }

    function updatePickerColor() {
        const { hue, saturation, brightness } = colorEdit;
        const channels = [5, 3, 1].map(offset => {
            const phase = (offset + hue / 60) % 6;
            const channel = brightness * (1 - saturation * Math.max(0, Math.min(phase, 4 - phase, 1)));
            return Math.round(channel * 255).toString(16).padStart(2, '0');
        });
        colorValue.value = '#' + channels.join('');
        colorEdit.reset = false;
        renderColorPicker(colorValue.value);
    }

    function openColorPicker(trigger) {
        const { obrColor: key, obrGroup } = trigger.dataset;
        const isFilter = obrGroup === 'filter';
        const original = (isFilter ? variant().filter : displayedConfig())[key].toLowerCase();
        colorEdit = { trigger, key, isFilter, original, hue: 0, reset: false, backdropPressed: false };
        colorTitle.textContent = isFilter ? '偏色' : colorLabels[key];
        colorDialog.setAttribute('aria-label', colorTitle.textContent);
        colorValue.value = original;
        setPickerHex(original);
        colorDialog.showModal();
    }

    function baselineColor() {
        const { key, isFilter } = colorEdit;
        const baseline = session.baseline[session.mode];
        if (isFilter) return baseline.filter[key];
        const filtered = baseline.filter.mode !== 'none' && style.filterColors.includes(key);
        return baseline.tuned.includes(key) || filtered ? baseline[key] : sampled?.[key] ?? baseline[key];
    }

    function applyPickerColor(hex) {
        const { key, isFilter, reset, original } = colorEdit;
        const config = variant();
        if (isFilter) {
            if (config.filter[key] !== hex) edit(() => { config.filter[key] = hex; });
            return;
        }
        if (reset) {
            const baseline = session.baseline[session.mode];
            const tuned = baseline.tuned.includes(key);
            const usesSample = !tuned && baseline.filter.mode === 'none' && config.filter.mode !== 'none' && style.filterColors.includes(key);
            const restored = usesSample ? hex : baseline[key];
            if (config[key] !== restored || config.tuned.includes(key) !== tuned) {
                edit(() => {
                    config[key] = restored;
                    if (tuned) setTuned(config, [key], { [key]: restored });
                    else config.tuned = config.tuned.filter(field => field !== key);
                });
            }
        } else if (hex !== original) {
            edit(() => setTuned(config, [key], { [key]: hex }));
        }
    }

    function pickerHexInput() {
        const value = colorValue.value.trim();
        return /^(?:#)?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
            ? style.toHex('#' + value.replace(/^#/, '').toLowerCase()) : '';
    }

    function pickBoardColor(event) {
        const bounds = colorBoard.getBoundingClientRect();
        colorEdit.saturation = style.clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
        colorEdit.brightness = style.clamp(1 - (event.clientY - bounds.top) / bounds.height, 0, 1);
        updatePickerColor();
    }

    colorBoard.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        colorBoard.setPointerCapture(event.pointerId);
        pickBoardColor(event);
    });
    colorBoard.addEventListener('pointermove', event => {
        if (colorBoard.hasPointerCapture(event.pointerId)) pickBoardColor(event);
    });
    colorBoard.addEventListener('keydown', event => {
        const adjustments = { ArrowLeft: ['saturation', -.02], ArrowRight: ['saturation', .02],
            ArrowDown: ['brightness', -.02], ArrowUp: ['brightness', .02] };
        const adjustment = adjustments[event.key];
        if (!adjustment) return;
        event.preventDefault();
        const [field, amount] = adjustment;
        colorEdit[field] = style.clamp(colorEdit[field] + amount, 0, 1);
        updatePickerColor();
    });
    hueInput.addEventListener('input', () => {
        colorEdit.hue = Number(hueInput.value);
        updatePickerColor();
    });
    colorValue.addEventListener('input', () => {
        colorEdit.reset = false;
        const hex = pickerHexInput();
        if (hex) setPickerHex(hex);
    });
    colorDialog.querySelector('[data-obr-color-reset]').addEventListener('click', () => {
        const hex = baselineColor().toLowerCase();
        colorValue.value = hex;
        colorEdit.reset = true;
        setPickerHex(hex);
    });
    colorDialog.querySelector('[data-obr-color-cancel]').addEventListener('click', () => colorDialog.close());
    colorDialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        const hex = pickerHexInput();
        if (!hex) {
            colorValue.setAttribute('aria-invalid', 'true');
            colorError.hidden = false;
            colorValue.focus();
            return;
        }
        applyPickerColor(hex);
        colorDialog.close();
    });
    function isColorBackdrop(event) {
        if (event.target !== colorDialog) return false;
        const { left, right, top, bottom } = colorDialog.getBoundingClientRect();
        return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    }
    colorDialog.addEventListener('pointerdown', event => {
        colorEdit.backdropPressed = isColorBackdrop(event);
    });
    colorDialog.addEventListener('click', event => {
        if (colorEdit.backdropPressed && isColorBackdrop(event)) colorDialog.close();
        colorEdit.backdropPressed = false;
    });
    colorDialog.addEventListener('close', () => {
        if (colorDialog.open) return;
        if (dialog.open) colorEdit.trigger.focus({ preventScroll: true });
        colorEdit = null;
    });

    function open(trigger = document.activeElement) {
        const chat = currentChat();
        if (returningFromRoom || !chat || dialog.open) return Boolean(chat && dialog.open);
        const type = currentChatType;
        const key = `${type}:${chat.id}`;
        const baseline = style.normalize(chat.beautyRoomStyle, chat);
        session = storedDrafts.get(key) || { key, type, id: chat.id, draft: structuredClone(baseline), selected: -1, mode: style.isNight() ? 'dark' : 'light', useOriginal: !chat.beautyRoomStyle, undo: [] };
        const retiredDecoration = removeBuiltInButterfly(session.draft);
        if (retiredDecoration) session.selected = -1;
        session.baseline = baseline;
        session.baselineOriginal = !chat.beautyRoomStyle;
        session.trigger = trigger;
        const css = cssSettings(chat, type);
        session.css = css.draft;
        session.savedCss = css.saved;
        movingWallpaper = false;
        sampled = null;
        sourceWallpaper = { url: '', settings: null };
        renderPresets();
        renderSource();
        announce(retiredDecoration ? '已从预览移除内置装饰，点「应用到当前聊天」后生效。' : '');
        dialog.showModal();
        if (!frame.hasAttribute('srcdoc')) frame.srcdoc = wallpaperSceneDocument;
        if (previewDocument) mountPreview(chat);
        else renderControls();
        rememberBackEntry();
        editing.scrollTop = 0;
        return true;
    }

    function rememberBackEntry() {
        if (history.state?.ovoBeautyRoom) return;
        try { history.pushState({ ...history.state, ovoBeautyRoom: true }, ''); }
        catch (error) { if (error.name !== 'SecurityError') throw error; }
    }

    function addLayer(image, name) {
        if (variant().layers.length >= style.maxLayers) { announce('当前光线最多放 6 个装饰。'); return; }
        const layer = style.layer({ image, name });
        if (!layer) return;
        edit(() => { session.selected = variant().layers.push(layer) - 1; });
    }

    function selectLayer(index) {
        session.selected = index;
        renderControls();
        stage?.querySelectorAll('.obr-layer').forEach(node => node.setAttribute('aria-pressed', String(index === Number(node.dataset.obrIndex))));
    }

    function moveLayer(delta) {
        const index = session.selected;
        const next = index + delta;
        if (!selectedLayer() || !variant().layers[next]) return;
        edit(() => {
            const list = variant().layers;
            [list[index], list[next]] = [list[next], list[index]];
            session.selected = next;
        });
    }

    let editingField = null;
    dialog.addEventListener('input', event => {
        const input = event.target;
        if (!input.dataset.obrField || !session || session.busy) return;
        if (input.type === 'number' && (!input.value || !input.validity.valid)) return;
        const { obrGroup: group, obrField: key } = input.dataset;
        const config = variant();
        if (!fieldTarget(input) && group !== 'wallpaper') return;
        if (editingField !== input) { remember(); editingField = input; }
        session.useOriginal = false;
        if (group === 'wallpaper') config.wallpaperFrame ||= wallFrame(config, sourceWallpaper);
        if (group === 'theme') setTuned(config, key === 'opacity' ? ['sent', 'received', key] : [key]);
        const target = fieldTarget(input);
        target[key] = Number(input.value);
        if (group === 'layer') {
            const node = stage?.querySelector(`.obr-layer[data-obr-index="${session.selected}"]`);
            if (node) place(node, target);
        } else if (scene) {
            style.apply(scene, config);
            if (group === 'wallpaper') paintRoomWallpaper(scene, stage, config, sourceWallpaper);
            renderContrast();
        }
        const linked = input.parentElement.querySelector(input.type === 'range' ? '[type="number"]' : '[type="range"]');
        if (linked) linked.value = input.value;
        actionButton('undo').disabled = false;
        updateApplyButton();
    });

    dialog.addEventListener('change', event => {
        const input = event.target;
        if (!session || session.busy) return;
        if (input === editingField) editingField = null;
        if (input.type === 'number' && input.dataset.obrField && (!input.value || !input.validity.valid)) renderControls();
        if (input === filterMode && input.value !== variant().filter.mode) {
            edit(() => {
                const config = variant();
                const displayed = displayedConfig();
                for (const key of style.filterColors) config[key] = displayed[key];
                config.filter.mode = input.value;
            });
        }
        if (input.matches('[data-obr-preview]')) {
            renderSample(currentChat());
            refreshPreview();
        }
        if (input.dataset.obrLayerField && selectedLayer()) {
            edit(() => { selectedLayer()[input.dataset.obrLayerField] = input.value; });
        }
    });

    function startDrag(event) {
        const node = event.target.closest('.obr-layer');
        const wallpaper = movingWallpaper && Boolean(sourceWallpaper.url);
        if ((!node && !wallpaper) || !event.isPrimary || event.button !== 0 || gesture || session?.busy) return;
        editingField = null;
        const target = wallpaper ? stage : node;
        const index = Number(node?.dataset.obrIndex);
        const position = wallpaper ? { ...wallFrame(variant(), sourceWallpaper) } : variant().layers[index];
        if (!wallpaper) selectLayer(index);
        gesture = { node: target, id: event.pointerId, position, wallpaper, x: event.clientX, y: event.clientY,
            originalX: position.x, originalY: position.y, moved: false };
        target.setPointerCapture(event.pointerId);
    }

    function moveDrag(event) {
        if (gesture?.id !== event.pointerId) return;
        const { node, position, wallpaper, originalX, originalY } = gesture;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.moved) {
            if (Math.hypot(dx, dy) < 5) return;
            remember();
            session.useOriginal = false;
            gesture.moved = true;
            node.dataset.dragging = '';
            if (wallpaper) variant().wallpaperFrame = position;
        }
        const bounds = stage.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const marginX = wallpaper ? 0 : Math.min(50, 50 * rect.width / bounds.width);
        const marginY = wallpaper ? 0 : Math.min(50, 50 * rect.height / bounds.height);
        const direction = wallpaper ? -1 : 1;
        position.x = style.clamp(originalX + direction * 100 * dx / bounds.width, marginX, 100 - marginX);
        position.y = style.clamp(originalY + direction * 100 * dy / bounds.height, marginY, 100 - marginY);
        if (wallpaper) paintRoomWallpaper(scene, stage, variant(), sourceWallpaper);
        else place(node, position);
    }

    function finishDrag(event) {
        if (gesture?.id !== event.pointerId) return;
        const { node, position, wallpaper, moved } = gesture;
        gesture = null;
        delete node.dataset.dragging;
        if (!wallpaper && !moved && event.type === 'pointerup') playEffect(node, position);
        if (moved) renderControls();
    }
    function moveLayerWithKeys(event) {
        const node = event.target.closest('.obr-layer');
        const movement = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[event.key];
        if (!node || !Array.isArray(movement) || session?.busy) return;
        event.preventDefault();
        const index = Number(node.dataset.obrIndex);
        const layer = variant().layers[index];
        remember();
        session.useOriginal = false;
        const bounds = stage.getBoundingClientRect();
        const art = node.getBoundingClientRect();
        const x = Math.min(50, 50 * art.width / bounds.width);
        const y = Math.min(50, 50 * art.height / bounds.height);
        layer.x = style.clamp(layer.x + movement[0], x, 100 - x);
        layer.y = style.clamp(layer.y + movement[1], y, 100 - y);
        place(node, layer);
        selectLayer(index);
    }

    function previewLayerClick(event) {
        const node = event.target.closest('.obr-layer');
        if (!node || event.detail !== 0) return;
        const index = Number(node.dataset.obrIndex);
        selectLayer(index);
        playEffect(node, variant().layers[index]);
    }

    function bindDrag(stage) {
        stage.addEventListener('pointerdown', startDrag);
        stage.addEventListener('pointermove', moveDrag);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, finishDrag);
        stage.addEventListener('keydown', moveLayerWithKeys);
        stage.addEventListener('click', previewLayerClick);
    }

    function readImage(imageUrl) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('打不开这张图片。'));
            image.src = imageUrl;
        });
    }

    async function localImage(blob) {
        if (!blob.type.startsWith('image/') || blob.size > 20 * 1024 * 1024) throw new Error('请选择 20 MB 以内的图片。');
        const objectUrl = URL.createObjectURL(blob);
        try {
            const image = await readImage(objectUrl);
            const ratio = Math.min(1, 1024 / Math.max(image.naturalHeight, image.naturalWidth));
            const output = document.createElement('canvas');
            output.width = Math.max(1, Math.round(image.naturalWidth * ratio));
            output.height = Math.max(1, Math.round(image.naturalHeight * ratio));
            output.getContext('2d').drawImage(image, 0, 0, output.width, output.height);
            let result = style.source(output.toDataURL('image/webp', .85));
            if (!result) result = style.source(output.toDataURL('image/webp', .62));
            if (!result) throw new Error('图片压缩后仍然太大，请换一张较小的图片。');
            return result;
        } finally { URL.revokeObjectURL(objectUrl); }
    }

    async function pickColors(source) {
        const image = await readImage(style.url(source));
        const board = document.createElement('canvas');
        board.width = 40;
        board.height = 40;
        const context = board.getContext('2d');
        context.drawImage(image, 0, 0, 40, 40);
        return style.colorsFromPixels(context.getImageData(0, 0, 40, 40).data, session.mode === 'dark');
    }

    async function busy(operation) {
        if (!session || session.busy) return;
        const current = session;
        current.busy = true;
        updateApplyButton();
        dialog.setAttribute('aria-busy', 'true');
        try { await operation(current); }
        catch (error) { announce(error?.message || '美化室操作未完成。'); }
        finally {
            current.busy = false;
            dialog.removeAttribute('aria-busy');
            if (session === current) updateApplyButton();
        }
    }

    function useImage(purpose, image, name) {
        if (purpose === 'wallpaper') edit(() => {
            variant().wallpaper = image;
            variant().wallpaperFrame = null;
        });
        if (purpose === 'decoration') addLayer(image, name);
        if (purpose === 'palette') return usePalette(image);
    }

    async function usePalette(image) {
        const colors = await pickColors(image);
        edit(() => setTuned(variant(), Object.keys(colors), colors));
        announce('已把图片配色放进预览。');
    }

    const imageFile = by('[data-obr-image-file]');
    imageFile.addEventListener('change', () => {
        const file = imageFile.files[0];
        imageFile.value = '';
        if (file) void busy(async () => {
            const image = await localImage(file);
            await useImage(filePurpose, image, file.name.replace(/\.[^.]+$/, ''));
        });
    });

    const importFile = by('[data-obr-import-file]');
    importFile.addEventListener('change', () => {
        const file = importFile.files[0];
        importFile.value = '';
        if (!file) return;
        void busy(async () => {
            if (file.size > style.maxPackage) throw new Error('这份方案太大，无法读取。');
            let data;
            try { data = JSON.parse(await file.text()); }
            catch (_) { throw new Error('无法读出美化室方案。'); }
            if (data?.format !== 'ovo-beauty-room' || data.version !== 1 || !data.theme?.light || !data.theme?.dark) {
                throw new Error('请选择从美化室导出的方案文件。');
            }
            edit(() => {
                session.draft = style.normalize(data.theme, currentChat());
                removeBuiltInButterfly(session.draft);
                session.selected = -1;
            });
            announce('方案已放入预览，点「应用」后生效。');
        });
    });

    function mixPreset(index) {
        const preset = presets()[index];
        if (!preset) return;
        const part = by('[data-obr-mix-part]').value;
        const theme = style.normalize(preset.theme, currentChat());
        removeBuiltInButterfly(theme);
        const parts = {
            wallpaper: ['wallpaper', 'wallpaperFrame', 'background'], bubbles: ['sent', 'received', 'sentText', 'receivedText', 'border', 'radius', 'stroke', 'opacity'],
            header: ['header', 'headerText'], composer: ['composer', 'composerText'], layers: ['layers']
        };
        edit(() => {
            if (part === 'all') session.draft = theme;
            else {
                const config = variant();
                const preset = theme[session.mode];
                for (const key of parts[part]) config[key] = preset[key];
                config.tuned = [...config.tuned.filter(key => !parts[part].includes(key)), ...preset.tuned.filter(key => parts[part].includes(key))];
            }
            session.selected = -1;
        });
        announce(part === 'all' ? `正在预览「${preset.name}」。` : `已从「${preset.name}」取用所选部件。`);
    }

    function exportDraft() {
        const theme = structuredClone(session.draft);
        for (const variant of Object.values(theme)) {
            variant.wallpaper = style.url(variant.wallpaper);
            for (const layer of variant.layers) layer.image = style.url(layer.image);
        }
        const file = new Blob([JSON.stringify({ format: 'ovo-beauty-room', version: 1, theme })], { type: 'application/json' });
        return window.OvoFileDownload.save(file, '美化室方案.ovo-theme');
    }

    async function applyDraft() {
        if (!hasChanges()) return;
        const chat = currentChat();
        const { type, id } = session;
        if (currentChatType !== type || chat?.id !== id) throw new Error('当前聊天已切换，请重新打开美化室。');
        const fields = ['beautyRoomStyle', 'customBubbleCss', 'useCustomBubbleCss'];
        const previous = new Map(fields.filter(key => Object.hasOwn(chat, key)).map(key => [key, chat[key]]));
        const updateCss = hasCssChanges();
        const next = session.useOriginal ? null : style.normalize(session.draft, chat);
        if (next) chat.beautyRoomStyle = next;
        else delete chat.beautyRoomStyle;
        if (updateCss) {
            chat.customBubbleCss = session.css.text;
            chat.useCustomBubbleCss = session.css.enabled;
        }
        let saved = false;
        try { saved = await (type === 'group' ? saveGroup(id) : saveCharacter(id)); }
        finally {
            if (!saved) {
                for (const key of fields) {
                    if (previous.has(key)) chat[key] = previous.get(key);
                    else delete chat[key];
                }
            }
        }
        if (!saved) throw new Error('保存失败，当前聊天样式没有更新。');
        session.baseline = style.normalize(next, chat);
        session.baselineOriginal = !next;
        session.savedCss = session.css;
        renderSource();
        if (currentChatType === type && currentChat()?.id === id) {
            if (updateCss && document.getElementById('chat-room-screen').classList.contains('active')) {
                updateCustomBubbleStyle(id, chat.customBubbleCss, chat.useCustomBubbleCss);
            }
            renderChat(chat, type);
        }
        announce('已应用到当前聊天。');
    }

    function showLegacy() {
        const isGroup = session.type === 'group';
        const chatSettings = document.getElementById(isGroup ? 'group-settings-screen' : 'chat-settings-screen');
        dialog.close('legacy');
        if (!chatSettings.classList.contains('active')) document.getElementById('chat-settings-btn')?.click();
        if (!isGroup) chatSettings.querySelector('[data-tab="setting-tab-style"]')?.click();
        const css = cssSettings(currentChat(), session.type);
        const target = css.draft.enabled ? css.textarea : document.getElementById(isGroup ? 'setting-group-use-custom-css' : 'setting-use-custom-css');
        target?.scrollIntoView({ block: 'center' });
        target?.focus({ preventScroll: true });
    }

    function restoreBaseline() {
        remember();
        session.draft = structuredClone(session.baseline);
        removeBuiltInButterfly(session.draft);
        session.useOriginal = session.baselineOriginal;
        session.selected = -1;
        movingWallpaper = false;
        refreshPreview();
        announce('已恢复到当前聊天保存的样式。');
    }

    const actions = {
        close: () => dialog.close(),
        undo: () => {
            if (!session.undo.length) return;
            editingField = null;
            Object.assign(session, session.undo.pop());
            movingWallpaper = false;
            refreshPreview();
        },
        wallpaper: () => { filePurpose = 'wallpaper'; imageFile.click(); },
        'move-wallpaper': () => {
            movingWallpaper = !movingWallpaper;
            actionButton('move-wallpaper').setAttribute('aria-pressed', String(movingWallpaper));
            stage?.classList.toggle('obr-moving-wallpaper', movingWallpaper);
        },
        decoration: () => { filePurpose = 'decoration'; imageFile.click(); },
        'palette-file': () => { filePurpose = 'palette'; imageFile.click(); },
        palette: () => {
            const image = selectedLayer()?.image || variant().wallpaper || sourceWallpaper.url;
            if (image) return busy(() => usePalette(image));
            actions['palette-file']();
        },
        'use-picked-wallpaper': () => useImage('wallpaper', session.picked),
        'use-picked-layer': () => useImage('decoration', session.picked, '聊天图片'),
        'use-picked-palette': () => busy(() => usePalette(session.picked)),
        'reset-colors': () => edit(() => {
            const keys = Object.keys(colorLabels);
            const baseline = session.baseline[session.mode];
            for (const key of keys) variant()[key] = baseline[key];
            variant().tuned = [...variant().tuned.filter(key => !keys.includes(key)), ...baseline.tuned.filter(key => keys.includes(key))];
            variant().filter = { ...baseline.filter };
        }),
        'reset-shape': () => edit(() => {
            const keys = Object.keys(shapeLabels);
            const baseline = session.baseline[session.mode];
            for (const key of keys) variant()[key] = baseline[key];
            variant().tuned = [...variant().tuned.filter(key => !keys.includes(key)), ...baseline.tuned.filter(key => keys.includes(key))];
        }),
        'reset-wallpaper': () => edit(() => {
            const baseline = session.baseline[session.mode];
            variant().wallpaper = baseline.wallpaper;
            variant().wallpaperFrame = structuredClone(baseline.wallpaperFrame);
            movingWallpaper = false;
        }),
        contrast: () => edit(() => {
            const config = displayedConfig();
            style.improveContrast(config);
            setTuned(variant(), ['sent', 'received', 'sentText', 'receivedText', 'headerText', 'composerText', 'opacity'], config);
        }),
        'layer-copy': () => {
            const destination = session.mode === 'dark' ? 'light' : 'dark';
            if (!selectedLayer()) return;
            const layers = session.draft[destination].layers;
            if (layers.length >= style.maxLayers) { announce('另一种光线的装饰已满。'); return; }
            edit(() => layers.push({ ...selectedLayer() }));
            announce('已把装饰和位置复制到另一种光线。');
        },
        'layer-delete': () => edit(() => { variant().layers.splice(session.selected, 1); session.selected = -1; }),
        'layer-back': () => moveLayer(-1),
        'layer-front': () => moveLayer(1),
        reset: restoreBaseline,
        original: () => {
            edit(() => { session.draft = style.defaults(currentChat()); session.selected = -1; session.useOriginal = true; });
            announce('已在预览中清除美化调整，点「应用到当前聊天」后生效。');
        },
        legacy: showLegacy,
        import: () => importFile.click(),
        save: () => {
            nameForm.reset();
            nameForm.querySelector('.obr-name-status').textContent = '';
            nameDialog.showModal();
        },
        export: () => busy(exportDraft),
        apply: () => busy(applyDraft)
    };

    dialog.addEventListener('pointerdown', event => { backdropPressed = event.target === dialog; });
    dialog.addEventListener('click', event => {
        if (!session || session.busy || colorDialog.contains(event.target)) return;
        const button = event.target.closest('button');
        if (button?.dataset.obrMode) {
            editingField = null;
            session.mode = button.dataset.obrMode;
            session.selected = -1;
            movingWallpaper = false;
            refreshPreview();
        } else if (button?.dataset.obrColor !== undefined) openColorPicker(button);
        else if (button?.dataset.obrSelect !== undefined) selectLayer(Number(button.dataset.obrSelect));
        else if (button?.dataset.obrPreset !== undefined) mixPreset(Number(button.dataset.obrPreset));
        else if (button?.dataset.obrAction) actions[button.dataset.obrAction]?.();
        else if (backdropPressed && event.target === dialog) {
            const bounds = dialog.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
        }
        backdropPressed = false;
    });

    dialog.addEventListener('cancel', event => { if (session?.busy) event.preventDefault(); });
    dialog.addEventListener('close', () => {
        if (colorDialog.open) colorDialog.close();
        if (!session) return;
        storedDrafts.set(session.key, session);
        const trigger = dialog.returnValue === 'legacy' ? null : session.trigger;
        dialog.returnValue = '';
        session = null;
        editingField = null;
        gesture = null;
        if (history.state?.ovoBeautyRoom) {
            returningFromRoom = true;
            closingFocus = trigger;
            history.back();
        } else requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    });

    window.addEventListener('popstate', () => {
        const trigger = closingFocus;
        closingFocus = null;
        if (trigger) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
        returningFromRoom = false;
        if (!dialog.open || history.state?.ovoBeautyRoom) return;
        const picker = document.querySelector('.centered-select-top-layer[open]');
        if (picker) {
            picker.dispatchEvent(new Event('cancel', { cancelable: true }));
            rememberBackEntry();
        } else if (colorDialog.open) {
            colorDialog.close();
            rememberBackEntry();
        } else if (nameDialog.open || session?.busy) {
            if (!session?.busy) nameDialog.close();
            rememberBackEntry();
        } else dialog.close();
    });

    nameDialog.querySelector('[data-obr-action="cancel-name"]').addEventListener('click', () => {
        if (!session?.busy) nameDialog.close();
    });
    nameDialog.addEventListener('cancel', event => { if (session?.busy) event.preventDefault(); });
    nameDialog.addEventListener('close', () => { if (dialog.open) actionButton('save').focus({ preventScroll: true }); });
    nameForm.addEventListener('submit', event => {
        event.preventDefault();
        const name = String(new FormData(nameForm).get('name') || '').trim();
        if (!name || session?.busy) return;
        const info = nameForm.querySelector('.obr-name-status');
        if (presets().some(preset => preset.name === name)) { info.textContent = '已经有同名方案，请换一个名字。'; return; }
        void busy(async () => {
            const previous = db.beautyRoomPresets;
            db.beautyRoomPresets = [...presets(), { name, theme: structuredClone(session.draft) }];
            let saved = false;
            try { saved = await saveGlobalSettings(['beautyRoomPresets']); }
            finally { if (!saved) db.beautyRoomPresets = previous; }
            if (!saved) { info.textContent = '未能保存方案，请重试。'; return; }
            nameDialog.close();
            renderPresets();
            announce(`已保存「${name}」。`);
        });
    });

    function messageImage(message, wrapper) {
        const image = wrapper.querySelector('.image-bubble img');
        const part = message.parts?.find(item => item.type === 'image');
        return style.wallpaper(image?.currentSrc || image?.src || part?.data);
    }

    function openWithImage(chatId, image) {
        if (currentChat()?.id !== chatId || !open()) return;
        void busy(async () => {
            const blob = await window.OvoFileDownload.readMedia(image, 'image');
            session.picked = await localImage(blob);
            renderControls();
            by('[data-obr-panel="layers"]').open = true;
            by('[data-obr-picked]').scrollIntoView({ block: 'nearest' });
            actionButton('use-picked-wallpaper').focus({ preventScroll: true });
            announce('已带入聊天图片。');
        });
    }

    for (const id of ['open-beauty-room', 'open-group-beauty-room']) {
        document.getElementById(id)?.addEventListener('click', event => open(event.currentTarget));
    }
    document.addEventListener('ovo:appearance-change', () => renderChat(currentChat(), currentChatType));
    window.OvoBeautyRoom = { renderChat, messageImage, openWithImage };
})();
