(() => {
    const dialog = document.getElementById('ovo-beauty-room');
    if (!dialog) return;
    const style = window.OvoBeautyStyle;
    const by = selector => dialog.querySelector(selector);
    const nameDialog = document.getElementById('ovo-beauty-name');
    const targetDialog = by('[data-obr-targets]');
    const fileDialog = by('[data-obr-file-dialog]');
    const modes = ['light', 'dark'];
    const colorEditor = by('[data-obr-color-editor]');
    const colorTitle = colorEditor.querySelector('h3');
    const colorBoard = colorEditor.querySelector('[data-obr-color-board]');
    const hueInput = colorEditor.querySelector('[data-obr-color-hue]');
    const colorValue = colorEditor.querySelector('[data-obr-color-value]');
    const colorError = colorEditor.querySelector('.obr-color-error');
    const scene = document.getElementById('chat-room-screen');
    const stage = scene.querySelector('main.content');
    const area = scene.querySelector('#message-area');
    const input = scene.querySelector('#message-input');
    const chatPane = by('[data-obr-chat-pane]');
    const editing = by('.obr-editing');
    const floatingSpace = by('[data-obr-floating-space]');
    const floatingPanel = by('[data-obr-floating-panel]');
    const orb = by('.obr-orb');
    const moveTitle = by('[data-obr-move-title]');
    const toolTabs = by('[data-obr-tool-tabs]');
    const toolScroll = new Map();
    let activeTool;
    const baselines = new Map();
    let preview;
    const strip = by('[data-filter-strip]');
    const colorLabels = {
        background: '聊天背景', sent: '自己的气泡', received: '对面的气泡', sentText: '自己的字', receivedText: '对面的字',
        header: '标题栏底色', headerText: '标题栏文字', composer: '输入框底色', composerText: '输入框文字', border: '气泡边框颜色'
    };
    const shapeLabels = { radius: '气泡圆角', stroke: '边框宽度', opacity: '气泡不透明度', avatar: '头像圆角' };
    const filterLabels = { strength: '强度', brightness: '明暗', saturation: '饱和度', contrast: '对比度' };
    const layerLabels = { x: '左右位置', y: '上下位置', size: '大小', angle: '角度', opacity: '不透明度' };
    const wallpaperLabels = { x: '壁纸左右位置', y: '壁纸上下位置', scale: '壁纸缩放' };
    const storedDrafts = new Map();
    let session;
    let gesture;
    let filePurpose;
    let sampled;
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
        return { saved, draft, textarea, toggle };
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
            const reset = control('↶', () => resetField(group,key),'obr-revert');
            reset.setAttribute('aria-label','重置' + text);
            label.append(number, reset, input);
            container.append(label);
        }
    }
    function makeColorFields(container, labels, group) {
        for (const [key, text] of Object.entries(labels)) {
            const button = element('button', 'obr-field obr-color-field', text);
            button.type = 'button';
            button.dataset.obrColor = key;
            button.dataset.obrGroup = group;
            const swatch = element('span', 'obr-color-swatch');
            swatch.setAttribute('aria-hidden', 'true');
            button.append(swatch);
            const wrap = element('div','obr-unit');
            const reset = control('↶', () => resetField(group,key),'obr-revert');
            reset.setAttribute('aria-label','重置' + text);
            wrap.append(button, reset);
            container.append(wrap);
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
        if (config.clean && !config.wallpaper && !config.followWallpaper) return {url:'',settings:null};
        const personal = style.wallpaper(chat?.chatBg);
        const global = personal ? '' : style.wallpaper(db.globalChatWallpaper);
        if (config.wallpaper) return { url: style.url(config.wallpaper), settings: null };
        if (config.followWallpaper) return { url: personal || global, settings: global ? getWallpaperAppearance('globalChatWallpaper', global) : null };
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
        const active = Boolean(config.wallpaper || (config.followWallpaper || config.wallpaperFrame || config.layout.wallpaper || painted?.device?.wallpaper) && source.url);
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

    function renderLayers(surface, layers) {
        const planes = { back: surface.querySelector('.obr-behind'), front: surface.querySelector('.obr-front') };
        Object.values(planes).forEach(plane => plane.replaceChildren());
        startFollowers(layers);
        layers.forEach((layer, index) => {
            if (layer.anchor) return;
            const doc = surface.ownerDocument;
            const node = element(layer.effect !== 'none' ? 'button' : 'div', 'obr-layer', null, doc);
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
            if (layer.effect !== 'none') node.addEventListener('click', () => playEffect(node, layer));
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

    function clearChatStyle() {
        sheet.textContent = '';
        stopFollowers();
        painted = null;
        delete scene.dataset.ovoBeauty;
        delete scene.dataset.obrTuned;
        scene.removeAttribute('data-obr-wall');
        stage.querySelectorAll(':scope > .obr-live').forEach(node => node.remove());
        for (const property of Array.from(scene.style)) {
            if (property.startsWith('--obr-') && !property.startsWith('--obr-mock-')) scene.style.removeProperty(property);
        }
    }

    stage.addEventListener('click', event => {
        if (scene.dataset.ovoBeauty !== 'live' || (event.target !== stage && event.target !== area)) return;
        const layers = [...stage.querySelectorAll('.obr-behind button.obr-layer')].reverse();
        const target = layers.find(node => {
            const bounds = node.getBoundingClientRect();
            return event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
        });
        target?.click();
    });

    function renderChat(chat, type) {
        if (preview) {
            if (chat?.id === session.id && type === session.type) return;
            closeRoom('navigation');
        }
        const device = readDevice(type + ':' + chat?.id);
        if (!chat || (type !== 'private' && type !== 'group') || (!chat.beautyRoomStyle && !Object.keys(device.light).length && !Object.keys(device.dark).length)) {
            clearChatStyle();
            return;
        }
        const theme = style.normalize(chat.beautyRoomStyle, chat);
        paintChatStyle(theme[style.isNight() ? 'dark' : 'light'], config => wallSource(scene, config, chat), device[style.isNight() ? 'dark' : 'light']);
    }

    function paintChatStyle(config, source, device = session?.local[session.mode]) {
        scene.dataset.ovoBeauty = 'live';
        style.apply(scene, config);
        ensureSurfaces(stage);
        scene.removeAttribute('data-obr-wall');
        paintAdjustments(config, device);
        paintRoomWallpaper(scene, stage, config, source(config));
        renderLayers(stage, config.layers);
    }

    function previewTheme() {
        const root = document.documentElement;
        const body = document.body;
        const nightStyle = document.getElementById('night-mode-custom-style');
        const theme = root.getAttribute('data-ovo-theme');
        const night = body.classList.contains('night-mode-active');
        const css = nightStyle?.textContent;
        const apply = () => {
            const dark = session.mode === 'dark';
            root.dataset.ovoTheme = session.mode;
            body.classList.toggle('night-mode-active', dark);
            const nextCss = dark ? db.nightModeSettings?.customCss || '' : '';
            if (nightStyle && nightStyle.textContent !== nextCss) nightStyle.textContent = nextCss;
        };
        const restore = () => {
            if (theme === null) root.removeAttribute('data-ovo-theme');
            else root.dataset.ovoTheme = theme;
            body.classList.toggle('night-mode-active', night);
            if (nightStyle) nightStyle.textContent = css;
        };
        apply();
        return { apply, restore };
    }

    function previewChatCss() {
        const selector = '.dynamic-chat-style-tag, style[id^="custom-bubble-style-for-"]';
        const saved = [...document.querySelectorAll(selector)].map(node => [node, node.parentNode, node.nextSibling]);
        updateCustomBubbleStyle(session.id, session.css.text, session.css.enabled);

        return (restore = true) => {
            document.querySelectorAll(selector).forEach(node => node.remove());
            if (!restore || document.querySelector(selector)) return;
            for (const [node, parent, next] of saved.reverse()) {
                parent.insertBefore(node, next?.parentNode === parent ? next : null);
            }
        };
    }

    function sampleAppearance(chat) {
        const defaults = style.defaults(chat)[session.mode];
        const css = selector => {
            const node = scene.querySelector(selector);
            return node ? getComputedStyle(node) : null;
        };
        const sent = css('.message-bubble.sent:not(.html-bubble)');
        const received = css('.message-bubble.received:not(.html-bubble)');
        const header = css('#chat-room-header-default');
        const composer = getComputedStyle(input);
        const background = [area, stage, scene].map(node => getComputedStyle(node).backgroundColor)
            .find(color => color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)');
        const colors = {
            background, sent: sent?.backgroundColor, received: received?.backgroundColor,
            sentText: css('.message-bubble.sent .bubble-content')?.color || sent?.color,
            receivedText: css('.message-bubble.received .bubble-content')?.color || received?.color,
            header: header?.backgroundColor, headerText: css('#chat-room-title')?.color,
            composer: composer.backgroundColor, composerText: composer.color, border: (sent || received)?.borderTopColor
        };
        for (const [key, value] of Object.entries(colors)) colors[key] = transparent(value) ? defaults[key] : style.toHex(value, defaults[key]);
        const avatar = css('.message-avatar');
        const radius = avatar?.borderTopLeftRadius || '';
        const avatarRadius = radius.endsWith('%') ? parseFloat(radius) : parseFloat(radius) / parseFloat(avatar?.width) * 100;
        const bubble = sent || received;
        return { ...colors, radius: bubble ? parseFloat(bubble.borderTopLeftRadius) || 0 : defaults.radius,
            stroke: bubble ? parseFloat(bubble.borderTopWidth) || 0 : defaults.stroke,
            opacity: bubble ? Math.round(Number(bubble.opacity) * 100) : defaults.opacity,
            avatar: Number.isFinite(avatarRadius) ? avatarRadius : defaults.avatar };
    }

    let sourceWallpaper = { url: '', settings: null };
    function refreshPreview() {
        preview.theme.apply();
        if (!baselines.has(session.mode)) {
            const chat = currentChat();
            const tuned = scene.getAttribute('data-obr-tuned');
            const wall = scene.hasAttribute('data-obr-wall');
            scene.removeAttribute('data-obr-tuned');
            scene.removeAttribute('data-obr-wall');
            try {
                baselines.set(session.mode, { appearance: sampleAppearance(chat), wallpaper: wallSource(scene, {}, chat) });
            } finally {
                if (tuned !== null) scene.setAttribute('data-obr-tuned', tuned);
                scene.toggleAttribute('data-obr-wall', wall);
            }
        }
        const baseline = baselines.get(session.mode);
        sampled = variant().clean && !session.css.enabled ? style.defaults(null)[session.mode] : baseline.appearance;
        sourceWallpaper = variant().wallpaper || variant().followWallpaper || variant().clean
            ? wallSource(scene, variant(), currentChat()) : baseline.wallpaper;
        renderStage();
        renderControls();
    }

    function displayedConfig() {
        const config = variant();
        if (!sampled) return config;
        return withPartColors({ ...config, ...Object.fromEntries(Object.entries(sampled).filter(([key]) =>
            !config.tuned.includes(key) && (config.filter.mode === 'none' || !style.filterColors.includes(key))
        )) });
    }

    const { targets } = style;
    const detail = by('[data-part-fields]');
    const ask = by('[data-obr-confirm]');
    const sheet = document.createElement('style');
    document.head.append(sheet);
    const noPosition = { x: 0, y: 0, angle: 0, size: 100 };
    let partId = 'sent', localMode = true, trial, sample, selectedNode, partGesture, typing;
    const partNode = id => scene.querySelector(targets[id][1].split('::')[0]);
    function computed(id, node = partNode(id)) {
        return node && getComputedStyle(node, targets[id][1].match(/::(?:before|after)$/)?.[0] || null);
    }
    const viewport = () => scene.clientWidth || window.innerWidth || 390;
    const deviceKey = key => 'ovo.beauty.layout.1.' + key;
    function readDevice(key) {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(deviceKey(key))); } catch {}
        return { light: style.cleanLayout(saved?.light), dark: style.cleanLayout(saved?.dark) };
    }
    function hasLayout(layout) {
        return modes.some(mode => Object.keys(layout[mode]).length);
    }
    function hasAdjustments(type, id) {
        const key = type + ':' + id;
        return !!currentChat()?.beautyRoomStyle || storedDrafts.has(key) || hasLayout(readDevice(key));
    }
    // 本机位置和聊天记录存在不同的地方。聊天保存失败时一起回退。
    async function withLayouts(updates, persist) {
        const previous = new Map();
        try {
            for (const [key, layout] of updates) {
                const name = deviceKey(key);
                const value = layout && hasLayout(layout) ? JSON.stringify(layout) : null;
                const old = localStorage.getItem(name);
                if (old === value) continue;
                if (value === null) localStorage.removeItem(name);
                else localStorage.setItem(name, value);
                previous.set(name, old);
            }
            await persist();
        } catch (error) {
            for (const [name, old] of previous) {
                if (old === null) localStorage.removeItem(name);
                else localStorage.setItem(name, old);
            }
            throw error;
        }
    }
    function wallpaperOverride(config, local) {
        return config.wallpaper || config.wallpaperFrame || config.clean && !config.followWallpaper ||
            [config.parts, config.layout, local].some(map => Object.keys(map).some(id => baseId(id) === 'wallpaper'));
    }
    function followChatWallpaper(config, local) {
        config.wallpaper = '';
        config.wallpaperFrame = null;
        config.followWallpaper = true;
        for (const map of [config.parts, config.layout, local]) {
            for (const id of Object.keys(map)) if (baseId(id) === 'wallpaper') delete map[id];
        }
    }
    async function saveWallpaper(chat, url) {
        const key = 'private:' + chat.id;
        const local = readDevice(key);
        const changes = { chatBg: url };
        if (chat.beautyRoomStyle || hasLayout(local)) {
            const theme = style.normalize(chat.beautyRoomStyle, chat);
            for (const mode of modes) {
                const config = theme[mode];
                if (wallpaperOverride(config, local[mode]) || config.tuned.includes('background') ||
                    config.parts.background || config.filter.mode !== 'none') followChatWallpaper(config, local[mode]);
            }
            if (chat.beautyRoomStyle) changes.beautyRoomStyle = theme;
        }
        await withLayouts([[key, local]], () => saveBeautyFields(chat, changes, () => saveCharacter(chat.id)));
        // 已退出但保留的草稿，也不能在下次编辑时悄悄把旧壁纸带回来。
        const pending = storedDrafts.get(key);
        if (pending) {
            for (const mode of modes) followChatWallpaper(pending.draft[mode], pending.local[mode]);
            pending.undo = [];
            pending.redo = [];
        }
    }
    async function applyCode(chat, type, changes, mode, save) {
        const key = type + ':' + chat.id;
        const replace = mode === 'replace';
        if (replace) changes.beautyRoomStyle = undefined;
        await withLayouts(replace ? [[key, null]] : [], () => saveBeautyFields(chat, changes, save));
        if (replace) {
            delete chat.beautyRoomStyle;
            storedDrafts.delete(key);
        } else {
            const pending = storedDrafts.get(key);
            if (pending) {
                pending.css = { text: changes.customBubbleCss, enabled: true };
                pending.undo = [];
                pending.redo = [];
            }
        }
    }
    function positionAt(entry, width = viewport()) {
        if (!entry) return { ...noPosition, width };
        const ratio = width / (entry.width || width);
        return { ...entry, width, x: Math.round(entry.x * ratio), y: Math.round(entry.y * ratio) };
    }
    function mergedLayout(author, device, width = viewport()) {
        const result = { ...author };
        for (const [id, entry] of Object.entries(device || {})) {
            const a = positionAt(author[id], width), b = positionAt(entry, width);
            result[id] = { width, x: a.x + b.x, y: a.y + b.y, angle: a.angle + b.angle, size: a.size * b.size / 100 };
        }
        return result;
    }
    function positionMap() { return localMode ? session.local[session.mode] : variant().layout; }
    function baseId(id) { return id.split('_')[0]; }
    function isPseudo(id) {
        const css = computed(id);
        return css && !['none', 'normal', ''].includes(css.content);
    }
    const edges = ['top', 'right', 'bottom', 'left'];
    function tailProperty(id) {
        const css = computed(id);
        if (!css || !isPseudo(id) || css.backgroundImage !== 'none') return '';
        const borders = edges.filter(edge => parseFloat(css.getPropertyValue('border-' + edge + '-width')) > 0
            && !transparent(css.getPropertyValue('border-' + edge + '-color')));
        if (borders.length === 1 && transparent(css.backgroundColor)) return 'border-' + borders[0] + '-color';
        if (!transparent(css.backgroundColor) && parseFloat(css.width) <= 36 && parseFloat(css.height) <= 36
            && ['""',"''"].includes(css.content)) return 'background-color';
        return '';
    }
    function colorAlpha(value) {
        if (transparent(value)) return 0;
        if (/^#[\da-f]{8}$/i.test(value)) return parseInt(value.slice(7),16)/255;
        if (!value.startsWith('rgba(') && !value.includes('/')) return 1;
        return Number(value.match(/(?:,|\/)\s*([\d.]+)\)$/)?.[1] ?? 1);
    }
    function alphaHex(value) { return Math.round(value * 255).toString(16).padStart(2,'0'); }
    function transparent(value) { return !value || value === 'transparent' || /^rgba\(.+,\s*0\)$/.test(value); }
    function commonRules(config,emit) {
        if (config.clean && !config.followWallpaper) {
            emit('main.content',{'background-image':'none'});
            emit('.message-area',{background:'transparent'});
        }
        const t=config.studio;
        if (!t) return;
        const shape = {'border-radius':t.radius+'px',border:t.stroke+'px solid '+t.accent,
            'box-shadow':t.shadow ? '0 3px '+t.shadow+'px '+t.ink+'24' : 'none'};
        const cardSelector = ':where(' + Object.values(cards).map(([,selector])=>selector).join(',') + ')';
        emit(cardSelector, {...shape,color:t.ink,'background-color': t.secondary+alphaHex(t.opacity/100)});
        emit(':where(.message-wrapper.sent) '+cardSelector,{'background-color':t.primary+alphaHex(t.opacity/100)});
        emit(':where(.message-bubble:not(.html-bubble),#message-input,.input-wrapper)',shape);
        emit(':where(.transfer-amount,.receipt-total-price,.location-place,.music-chat-card-title,.ovo-poll-kind)',{color:t.accent});
        emit(':where(.transfer-title,.transfer-status,.location-status,.receipt-footer,.ovo-poll-meta,.group-nickname,.message-time)',{color:t.muted});
        emit(':where(.transfer-card)::after',{'background-color':t.accent});
        emit(':where(.transfer-status)', {color:style.bestText(t.accent),'background-color':t.accent});
    }
    function baseRules(config,emit) {
        const colors = style.palette(config);
        const tuned = key => config.tuned.includes(key) || config.filter.mode !== 'none' && style.filterColors.includes(key);
        for (const id of ['sent','received']) {
            const box = targets[id][1];
            if (tuned(id) || tuned('opacity')) emit(box,{background:colors[id] + alphaHex(config.opacity/100)});
            if (tuned(id+'Text')) {
                emit(box,{color:colors[id+'Text']});
                emit(targets[id+'Text'][1],{color:colors[id+'Text']});
            }
            if (tuned('radius')) emit(box,{'border-radius':config.radius+'px',['border-bottom-'+(id==='sent'?'right':'left')+'-radius']:Math.min(5,config.radius)+'px'});
            if (tuned('border')) emit(box,{'border-color':colors.border});
            if (tuned('stroke')) emit(box,{'border-width':config.stroke+'px','border-style':'solid'});
        }
        if (tuned('background')) {
            emit('main.content',{'background-color':colors.background});
            emit('.message-area',{'background-color':'transparent'});
        }
        if (tuned('header')) emit('#chat-room-header-default',{background:colors.header});
        if (tuned('headerText')) emit('#chat-room-header-default :is(.title,#chat-room-status-text,.back-btn,.action-btn)',{color:colors.headerText});
        if (tuned('composer')) emit(':is(.chat-input-wrapper,#message-input)',{background:colors.composer});
        if (tuned('composerText')) emit(':is(.chat-input-wrapper,#message-input)',{color:colors.composerText});
        if (tuned('avatar')) emit('.message-avatar',{'border-radius':config.avatar+'%'});
    }
    function attachmentSelector(id) {
        if (id === 'composer') return '.input-wrapper';
        if (id === 'myAvatar' || id === 'avatar') return targets[id][1].replace('.message-avatar','.message-info');
        return targets[id][1];
    }
    function imageURL(image) { return 'url(' + JSON.stringify(style.url(image)) + ')'; }
    function imageRules(config,emit) {
        const groups = new Map();
        if (config.wallpaper) {
            const frame=config.wallpaperFrame || {x:50,y:50,scale:100};
            emit('main.content',{'background-image':imageURL(config.wallpaper),'background-size':frame.scale===100?'cover':frame.scale+'% auto',
                'background-position':frame.x+'% '+frame.y+'%','background-repeat':'no-repeat'});
        }
        for (const layer of config.layers) {
            const key = layer.anchor || '';
            if (!groups.has(key)) groups.set(key,[]);
            groups.get(key).push(layer);
        }
        for (const [id,layers] of groups) {
            const selector = id ? attachmentSelector(id) : 'main.content';
            if (id !== 'header') emit(selector,{position:'relative'});
            const ordered = [...layers].reverse();
            const first = ordered[0];
            emit(selector+'::before',{content:'""',position:'absolute',inset:'0','pointer-events':'none',
                'background-image':ordered.map(item=>imageURL(item.image)).join(','),
                'background-position':ordered.map(item=>item.x+'% '+item.y+'%').join(','),
                'background-size':ordered.map(item=>item.size+'% auto').join(','),
                'background-repeat':'no-repeat',opacity:first.opacity/100,rotate:first.angle+'deg','z-index':first.plane==='front'?3:0});
        }
    }
    function fullCode() {
        const result=['/* 美化室 · 聊天样式 */'];
        if (session.css.enabled && session.css.text.trim()) result.push('/* 原始样式 */',session.css.text);
        for (const mode of ['light','dark']) {
            const config=session.draft[mode];
            result.push('/* '+(mode==='dark'?'深色':'浅色')+' · 配色、卡片与布局 */');
            result.push(sheetRules(config,by('[data-export-local]').checked ? session.local[mode] : null,mode));
        }
        return result.join('\n\n');
    }

    // Follow actual element bounds without inserting decoration nodes into messages.
    let followFrame, followObserver;
    const followSize = new ResizeObserver(scheduleFollow);
    function scheduleFollow() {
        if (!followFrame && followObserver) followFrame = requestAnimationFrame(placeFollowers);
    }
    function stopFollowers() {
        cancelAnimationFrame(followFrame);
        followFrame = 0;
        followObserver?.disconnect();
        followObserver = null;
        followSize.disconnect();
        scene.querySelectorAll(':scope > .obr-follow').forEach(el=>el.remove());
    }
    function startFollowers(layers) {
        stopFollowers();
        if (!layers.some(layer=>layer.anchor)) return;
        followObserver = new MutationObserver(scheduleFollow);
        followObserver.observe(stage,{childList:true,subtree:true});
        followSize.observe(scene);
        followSize.observe(stage);
        for (const [i,layer] of layers.entries()) {
            if (!layer.anchor) continue;
            const plane=element('div','obr-follow');
            plane.dataset.follow = i;
            plane.dataset.plane = layer.plane;
            plane.setAttribute('aria-hidden','true');
            scene.append(plane);
            for (const target of scene.querySelectorAll(targets[layer.anchor][1])) followSize.observe(target);
        }
        scheduleFollow();
    }
    function placeFollowers() {
        followFrame=0;
        if (!painted || !followObserver) return;
        const outer = scene.getBoundingClientRect(), clip = stage.getBoundingClientRect();
        const scale = outer.width / scene.clientWidth || 1;
        for (const plane of scene.querySelectorAll(':scope > .obr-follow')) {
            const i = Number(plane.dataset.follow), layer = painted.config.layers[i];
            if (!layer?.anchor) continue;
            const pinned = ['header','composer'].includes(layer.anchor);
            plane.style.clipPath = pinned ? 'none' : 'inset('+(clip.top-outer.top)/scale+'px 0 '+(outer.bottom-clip.bottom)/scale+'px 0)';
            let count=0;
            for (const target of scene.querySelectorAll(targets[layer.anchor][1])) {
                const r = target.getBoundingClientRect();
                if (!r.width || !r.height || (!pinned && (r.bottom<clip.top || r.top>clip.bottom))) continue;
                let node = plane.children[count++];
                if (!node) {
                    node = element('div','obr-layer');
                    node.dataset.obrIndex=i;
                    const img=element('img');
                    img.src=style.url(layer.image);
                    img.alt='';
                    node.append(img,element('span','obr-shine'));
                    if (layer.effect!=='none') {
                        node.classList.add('obr-effect');
                        node.onclick=()=>playEffect(node,layer);
                    }
                    plane.append(node);
                }
                place(node,layer);
                node.style.left=(r.left-outer.left+r.width*layer.x/100)/scale+'px';
                node.style.top=(r.top-outer.top+r.height*layer.y/100)/scale+'px';
                node.style.width=Math.max(4,r.width*layer.size/100/scale)+'px';
            }
            while (plane.childElementCount>count) plane.lastElementChild.remove();
        }
    }
    scene.addEventListener('scroll',scheduleFollow,true);
    scene.addEventListener('load',scheduleFollow,true);

    function sheetRules(config, device, exportMode = '') {
        const rules = [];
        const scope = !exportMode ? '#chat-room-screen[data-obr-tuned]' :
            (exportMode === 'dark' ? 'html[data-ovo-theme="dark"]' : 'html:not([data-ovo-theme="dark"])') + ' #chat-room-screen';
        const emit = (selector, declarations) => {
            const body = Object.entries(declarations).map(([key, val]) => key + ':' + val + ' !important;').join('');
            if (body) rules.push(scope + ' ' + selector + ' {' + (exportMode ? '\n  '+body.replaceAll(' !important;',' !important;\n  ').trim()+'\n' : body) + '}');
        };
        if (exportMode) baseRules(config,emit);
        commonRules(config,emit);
        if (exportMode) imageRules(config,emit);
        const layout = mergedLayout(config.layout, device);
        const filtered = config.filter.mode !== 'none' ? style.palette(withPartColors(config)) : null;
        const fills = {};
        const unit = value => value + 'px';
        const specificity = id => {
            const info = cardInfo.get(id);
            return info ? Number(!!info.side) + Number(!!info.state)*2 + Number(!!info.field)*4 : 0;
        };
        const edits = new Set([...Object.keys(config.parts), ...Object.keys(layout)]);
        for (const id of [...edits].sort((a,b)=>specificity(a)-specificity(b))) {
            if (exportMode) rules.push('/* ' + targets[id][0] + ' */');
            const [, selector, kind] = targets[id];
            const p = { ...config.parts[id] };
            const field = targets[id][3];
            if (filtered && style.filterColors.includes(field) && p['background-color']) {
                const alpha = colorAlpha(p['background-color']);
                p['background-color'] = filtered[field] + (alpha < 1 ? alphaHex(alpha) : '');
            }
            if (p['background-color']) fills[id] = p['background-color'];
            if (layout[id]) {
                const { x, y, angle, size, width } = exportMode ? layout[id] : positionAt(layout[id]);
                const offset = n => exportMode ? Number((100*n/width).toFixed(5)) + 'vw' : unit(n);
                if (x || y) p.translate = offset(x) + ' ' + offset(y);
                if (angle) p.rotate = angle + 'deg';
                if (size !== 100) p.scale = size / 100;
                if (kind === 'text' && (x || y || angle || size !== 100)) p.display = 'inline-block';
            }
            if (p['backdrop-filter']) p['-webkit-backdrop-filter'] = p['backdrop-filter'];
            if (kind === 'icon' && p.color) {
                emit(selector + ' svg[stroke]:not([stroke="none"])', { stroke: p.color });
                emit(selector + ' :is(svg,[fill])[fill]:not([fill="none"])', { fill: p.color });
            }
            if (kind === 'icon' && p.width) emit(selector + ' :is(svg,img)', { width: p.width, height: p.height || p.width });
            if (id === 'background' && p['background-color']) emit('#message-area', { 'background-color': 'transparent' });
            emit(selector, p);
        }
        for (const id of ['sent', 'received']) {
            if (!config.tuned.includes(id) && !config.parts[id]?.['background-color'] && config.filter.mode === 'none') continue;
            for (const suffix of ['_after','_before']) {
                const key = id + suffix, prop = tailProperty(key);
                if (prop && !config.parts[key]?.[prop] && !config.parts[key]?.['border-color']) {
                    emit(targets[key][1], { [prop]: prop === 'background-color' ? 'inherit' :
                        fills[id] || (exportMode ? style.palette(config)[id] + alphaHex(config.opacity/100) : 'color-mix(in srgb,var(--obr-' + id + ') var(--obr-alpha),transparent)') });
                }
            }
        }
        return exportMode ? rules.join('\n') : '@layer ovo-beauty-adjustments {' + rules.join('\n') + '}';
    }
    let painted;
    function paintAdjustments(config, device) {
        painted = { config, device };
        const rules = sheetRules(config, device);
        if (sheet.textContent !== rules) sheet.textContent = rules;
        scheduleFollow();
    }
    const widthObserver = new ResizeObserver(() => {
        if (!painted || !scene.clientWidth) return;
        paintAdjustments(painted.config, painted.device);
        if (preview && activeTool === 'move' && !partGesture) renderPart();
    });
    widthObserver.observe(scene);
    // Mirror selector rules confined to the real message list onto the sample list.
    // Preserve the actual ID and event listeners on the live list.
    const exampleSheet = element('style');
    function syncExampleRules() {
        exampleSheet.remove();
        if (!examples.isConnected || !session.css.enabled) return;
        const source = document.querySelector('.dynamic-chat-style-tag')?.sheet;
        if (!source) return;
        function collect(rules) {
            const output = [];
            for (const rule of rules) {
                if (rule.selectorText?.includes('#message-area')) {
                    const selector = rule.selectorText.replace(/#message-area\b/g,':is(#message-area,.obr-examples)');
                    output.push(selector + '{' + rule.style.cssText + '}');
                } else if (rule.cssRules && (rule.type === CSSRule.MEDIA_RULE || rule.type === CSSRule.SUPPORTS_RULE)) {
                    const nested = collect(rule.cssRules);
                    if (nested) output.push(rule.cssText.split('{')[0]+'{'+nested+'}');
                }
            }
            return output.join('\n');
        }
        exampleSheet.textContent = collect(source.cssRules);
        if (exampleSheet.textContent) document.head.append(exampleSheet);
    }
    function updateCodePreview() {
        updateCustomBubbleStyle(session.id, session.css.text, session.css.enabled);
        syncExampleRules();
        baselines.clear();
        renderSource();
    }
    function confirmChange(title, message, proceed) {
        if (ask.open) return;
        const focus = document.activeElement;
        ask.querySelector('h3').textContent = title;
        ask.querySelector('p').textContent = message;
        ask.returnValue = 'cancel';
        const current = session;
        ask.addEventListener('close', () => {
            if (!session || current !== session || !dialog.open) return;
            focus?.focus({ preventScroll: true });
            if (ask.returnValue === 'ok') proceed();
        }, { once: true });
        ask.showModal();
    }
    ask.addEventListener('click', event => {
        if (event.target === ask) ask.close('cancel');
    });

    function historyStep(from, to) {
        if (!session[from].length || trial) return;
        typing = editingField = null;
        setDragMode('');
        session[to].push(snapshot());
        Object.assign(session, session[from].pop());
        updateCodePreview();
        refreshPreview();
    }
    function startTrial() {
        trial = snapshot();
        typing = editingField = null;
    }
    function finishTrial(commit, leave = true) {
        if (!trial) return;
        const saved = trial;
        trial = null;
        if (commit && !matchesSettings(session.draft, saved.draft)) {
            session.undo.push(saved);
            if (session.undo.length > 24) session.undo.shift();
            session.redo.length = 0;
            if (activeTool === 'sample') storeColor('recent', sample.hex);
        } else Object.assign(session, saved);
        if (activeTool === 'sample') {
            sample = null;
            by('[data-pixels]').width = 1;
        }
        if (leave) {
            selectTool('');
            announce(commit ? '已放进草稿，应用后保存。' : '已取消试用。');
        }
    }
    const compare = actionButton('compare');
    let comparing = false;
    function compareOriginal(on) {
        if (on === comparing || !preview) return;
        comparing = on;
        const css = on ? session.savedCss : session.css;
        updateCustomBubbleStyle(session.id, css.text, css.enabled);
        if (!on) { syncExampleRules(); renderStage(); return; }
        exampleSheet.remove();
        if (activeTool === 'filters' || activeTool === 'sample') {
            updateCustomBubbleStyle(session.id, session.css.text, session.css.enabled);
            syncExampleRules();
            paintChatStyle(trial.draft[session.mode], () => sourceWallpaper);
        } else if (session.baselineOriginal && !Object.keys(session.savedLocal[session.mode]).length) clearChatStyle();
        else paintChatStyle(session.baseline[session.mode], config => wallSource(scene, config, currentChat()), session.savedLocal[session.mode]);
    }
    compare.onpointerdown = e => { compare.setPointerCapture(e.pointerId); compareOriginal(true); };
    compare.onlostpointercapture = compare.onblur = compare.onkeyup = () => compareOriginal(false);
    compare.onkeydown = e => { if (['Enter',' '].includes(e.key)) compareOriginal(true); };

    function control(text, run, className = 'obr-text-button') {
        const b = element('button', className, text);
        b.type = 'button';
        b.onclick = run;
        return b;
    }
    function swatch(hex, run) {
        const b = control('', run, 'obr-dot');
        b.style.backgroundColor = hex;
        b.title = hex;
        b.setAttribute('aria-label', hex);
        return b;
    }
    const filters = { none: '原色', warm: '暖色', cool: '冷色', soft: '柔和', gray: '黑白', cream: '奶油', vintage: '复古', custom: '自定义' };
    function renderFilters() {
        if (activeTool !== 'filters') return;
        const config = displayedConfig();
        if (!strip.childElementCount) for (const [mode, name] of Object.entries(filters)) {
            const button = control(name, () => edit(() => {
                const shown = displayedConfig();
                for (const key of style.filterColors) variant()[key] = shown[key];
                variant().filter.mode = mode;
            }), 'obr-filter');
            const mini = element('span');
            mini.append(element('i', '', 'Aa'), element('i', '', 'Aa'));
            button.prepend(mini);
            button.dataset.filter = mode;
            strip.append(button);
        }
        for (const button of strip.children) {
            const mode = button.dataset.filter;
            const p = style.palette({ ...config, filter: { ...config.filter, mode } });
            button.setAttribute('aria-pressed', String(mode === config.filter.mode));
            const mini = button.firstElementChild;
            mini.style.backgroundColor = p.background;
            for (const [i, side] of ['received','sent'].entries()) {
                mini.children[i].style.backgroundColor = p[side];
                mini.children[i].style.color = p[side + 'Text'];
            }
        }
    }
    function colorList(key) {
        try {
            const items = JSON.parse(localStorage.getItem('ovo.beauty.' + key));
            if (Array.isArray(items)) return items.filter(item => /^#[a-f0-9]{6}$/i.test(item)).slice(0, 16);
        } catch {}
        return [];
    }
    function storeColor(key, hex) {
        if (!hex) return;
        const items = colorList(key).filter(item => item !== hex);
        if (key !== 'favorites' || !colorList(key).includes(hex)) items.unshift(hex);
        try { localStorage.setItem('ovo.beauty.' + key, JSON.stringify(items.slice(0,16))); }
        catch { announce('本机空间不足，未保存颜色。'); }
        if (colorEdit) renderChips();
        if (sample) actionButton('star').textContent = colorList('favorites').includes(sample.hex) ? '取消收藏' : '收藏';
    }
    function renderChips() {
        const chips = by('[data-chips]');
        chips.replaceChildren();
        for (const [key,name] of [['recent','最近'],['favorites','收藏']]) {
            const colors = colorList(key);
            if (!colors.length) continue;
            const row = element('div', 'obr-row', name);
            for (const hex of colors) row.append(swatch(hex, () => chooseHex(hex)));
            chips.append(row);
        }
        actionButton('favorite').textContent = colorList('favorites').includes(pickerHexInput()) ? '取消收藏' : '收藏颜色';
    }
    function chooseHex(hex) {
        colorEdit.changed = true;
        colorValue.value = hex;
        colorEdit.reset = false;
        setPickerHex(hex);
        renderChips();
    }
    actionButton('favorite').onclick = () => storeColor('favorites', pickerHexInput());
    let samplingScreen = false;
    function stopScreenPicker() {
        samplingScreen = false;
        delete scene.dataset.sampling;
        actionButton('eye').textContent = '聊天取色';
    }
    function pickChatColor(e) {
        const target = e.target;
        let value;
        if (target.tagName === 'IMG') {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const ctx = canvas.getContext('2d');
                const r = target.getBoundingClientRect();
                ctx.drawImage(target, (e.clientX-r.x)*target.naturalWidth/r.width, (e.clientY-r.y)*target.naturalHeight/r.height, 1,1,0,0,1,1);
                value = 'rgb(' + ctx.getImageData(0,0,1,1).data.slice(0,3).join(',') + ')';
            } catch {}
        } else if (target.closest('.bubble-content, .message-time, .group-nickname, #chat-room-title, button')) {
            value = getComputedStyle(target).color;
        }
        for (let el = target; transparent(value) && el && scene.contains(el); el = el.parentElement) value = getComputedStyle(el).backgroundColor;
        stopScreenPicker();
        chooseHex(style.toHex(value,displayedConfig().background));
    }
    actionButton('eye').textContent = '聊天取色';
    actionButton('eye').onclick = () => {
        if (samplingScreen) { stopScreenPicker(); return; }
        samplingScreen = true;
        scene.dataset.sampling = '';
        actionButton('eye').textContent = '点聊天部件取色 · 取消';
    };
    const screenPicker = control('屏幕取色',null);
    screenPicker.hidden = !window.EyeDropper;
    actionButton('eye').after(screenPicker);
    screenPicker.onclick = async () => {
        const active = colorEdit;
        try {
            const result = await new EyeDropper().open();
            if (active && active === colorEdit) chooseHex(result.sRGBHex);
        } catch {}
    };

    const pixels = by('[data-pixels]'), zoom = by('[data-zoom]');
    function selectSample(hex) {
        if (!sample) return;
        sample.hex = hex;
        by('[data-sample-value]').textContent = hex;
        by('[data-sample-value]').style.borderColor = hex;
        actionButton('star').textContent = colorList('favorites').includes(hex) ? '取消收藏' : '收藏';
        for (const dot of by('[data-samples]').children) dot.setAttribute('aria-pressed', String(dot.title === hex));
        resetSample();
    }
    function resetSample() {
        if (!trial || !sample) return;
        session.draft = structuredClone(trial.draft);
        session.useOriginal = trial.useOriginal;
        sample.ready = false;
        by('[data-obr-tool-panel="sample"] [data-obr-action="trial-ok"]').disabled = true;
        for (const el of by('[data-destinations]').children) el.style.removeProperty('--chip');
        renderStage();
    }
    function showPalette(auto) {
        resetSample();
        const changes = {};
        for (const label of by('[data-destinations]').children) {
            const item = label.firstChild;
            if (!auto && !item.checked) continue;
            changes[item.value] = auto ? sample.palette[item.value] : sample.hex;
            label.style.setProperty('--chip', changes[item.value]);
        }
        if (!Object.keys(changes).length) { announce('先勾选要试色的部位。'); return; }
        edit(() => {
            setTuned(variant(), Object.keys(changes), changes);
            for (const key in changes) removeColorOverride(variant(), key);
        });
        sample.ready = true;
        by('[data-obr-tool-panel="sample"] [data-obr-action="trial-ok"]').disabled = false;
        announce(auto ? '各部位旁的色块是整套配色。' : '已试色，确认后放进草稿。');
    }
    function samplePixel(e) {
        if (!sample || !pixels.hasPointerCapture(e.pointerId)) return;
        const r = pixels.getBoundingClientRect();
        const x = style.clamp(Math.floor((e.clientX - r.left) / r.width * pixels.width), 0, pixels.width - 1);
        const y = style.clamp(Math.floor((e.clientY - r.top) / r.height * pixels.height), 0, pixels.height - 1);
        const rgba = pixels.getContext('2d').getImageData(x, y, 1, 1).data;
        const ctx = zoom.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, 77, 77);
        ctx.drawImage(pixels, x-5, y-5, 11, 11, 0, 0, 77, 77);
        ctx.strokeStyle = '#fff';
        ctx.strokeRect(34,34,9,9);
        zoom.style.left = e.clientX > r.left + r.width / 2 ? '0' : 'auto';
        zoom.hidden = false;
        if (!rgba[3]) { announce('这里完全透明，请换个位置。'); return; }
        selectSample('#' + Array.from(rgba.slice(0,3), n => n.toString(16).padStart(2,'0')).join(''));
    }
    pixels.onpointerdown = e => { pixels.setPointerCapture(e.pointerId); samplePixel(e); };
    pixels.onpointermove = samplePixel;
    pixels.onlostpointercapture = () => { zoom.hidden = true; };
    by('[data-destinations]').onchange = resetSample;

    function removeColorOverride(config, key) {
        for (const [id, [, , kind, field]] of Object.entries(targets)) {
            const p = config.parts[id];
            if (!p) continue;
            if (key === field) {
                if (kind === 'text') delete p.color;
                else { delete p['background-color']; delete p['background-image']; }
            }
            if (key === 'composerText' && id === 'composer') delete p.color;
            if (key === 'border' && ['sent','received'].includes(id)) delete p['border-color'];
            if (!Object.keys(p).length) delete config.parts[id];
        }
    }
    function resetProperty(part, key) {
        const saved = session.baseline[session.mode].parts[partId]?.[key];
        if (saved == null) delete part[key];
        else part[key] = saved;
    }
    function resetPart() {
        edit(() => {
            const original = session.baseline[session.mode].parts[partId];
            if (original) variant().parts[partId] = { ...original };
            else delete variant().parts[partId];
        });
    }
    function changePart(values, continuous = false) {
        const apply = () => {
            const p = { ...variant().parts[partId] };
            for (const [key, value] of Object.entries(values)) {
                if (value === null) resetProperty(p, key);
                else if (value === '') delete p[key];
                else if (style.validProperty(key, value)) p[key] = value;
            }
            if (Object.keys(p).length) variant().parts[partId] = p;
            else delete variant().parts[partId];
        };
        if (continuous) { apply(); redraw(); } else edit(apply);
    }
    function redraw() {
        if (activeTool !== 'move' || !localMode) session.useOriginal = false;
        if (activeTool === 'move' && (partId === 'wallpaper' || !scene.dataset.ovoBeauty)) {
            paintChatStyle(variant(), () => sourceWallpaper);
        }
        style.apply(scene, variant());
        paintAdjustments(variant(), session.local[session.mode]);
        updateApplyButton();
        showBounds();
    }
    function continuousStart(node) {
        if (typing !== node) { remember(); typing = node; }
    }
    function numeric(label, value, limits, change, reset, locked = false, step = 1) {
        const row = element('div', 'obr-adjust');
        const range = element('input'), number = element('input','obr-number');
        const [min,max] = limits;
        for (const input of [range, number]) {
            input.type = input === range ? 'range' : 'number';
            Object.assign(input, { min, max, step, disabled: locked, value: Math.round(value / step) * step });
            input.setAttribute('aria-label', label + (input === number ? '数值' : ''));
            input.oninput = () => {
                if (!input.value || !input.validity.valid) return;
                continuousStart(input);
                (input === number ? range : number).value = input.value;
                change(Number(input.value));
            };
            input.onchange = () => { typing = null; number.value = range.value; };
        }
        const nudge = n => {
            typing = null;
            number.value = style.clamp(Number(range.value) + n * step, min, max);
            number.oninput();
            typing = null;
        };
        const buttons = [control('−', () => nudge(-1)), control('＋', () => nudge(1)), control('重置', reset)];
        for (const b of buttons) b.disabled = locked;
        row.append(element('span','',label),buttons[0],number,buttons[1],buttons[2],range);
        detail.append(row);
    }
    function sectionTitle(text) { detail.append(element('h4','',text)); }
    function partActions(pairs) {
        const row = element('div','obr-row');
        for (const [text, action] of pairs) row.append(control(text,action,'btn btn-neutral'));
        detail.append(row);
    }
    function setupOptions(select) {
        const options = [];
        for (const [id,[name,,kind]] of Object.entries(targets)) {
            if (cardInfo.has(id) && id !== partId && id !== cardKey(cardInfo.get(id).type)) continue;
            if (kind === 'pseudo' && !isPseudo(id) && !variant().parts[id] && !variant().layout[id] && id !== partId) continue;
            if (id.startsWith('layer') && !variant().layers[Number(id.slice(5))]) continue;
            if (id === 'wallpaper' && !sourceWallpaper.url) continue;
            const title = kind === 'pseudo' && tailProperty(id) ? targets[baseId(id)][0] + ' · 小尾巴' : name;
            options.push(new Option(title, id));
        }
        select.replaceChildren(...options);
        if (!options.some(option => option.value === partId)) partId = 'sent';
        select.value = partId;
    }
    function choosePart(id, node) {
        partId = id;
        selectedNode = node;
        typing = null;
        if (activeTool === 'code') renderCode();
        else renderPart();
        editing.scrollTop = 0;
    }
    for (const select of [by('[data-part]'), by('[data-code-part]')]) select.onchange = () => choosePart(select.value);
    function clearSelection() {
        scene.querySelectorAll('[data-obr-focus]').forEach(el => el.removeAttribute('data-obr-focus'));
        delete scene.dataset.choosing;
        delete scene.dataset.moving;
        dialog.removeAttribute('data-guides');
    }
    function renderPart() {
        clearSelection();
        if (activeTool === 'brush' && preview.brush) scene.dataset.choosing = '';
        if (!['inspect','text','move'].includes(activeTool)) return;
        const moving = activeTool === 'move';
        scene.dataset.choosing = '';
        scene.toggleAttribute('data-moving', moving);
        setupOptions(by('[data-part]'));
        renderScope();
        const [,selector, kind, field] = targets[partId];
        const main = selector.split('::')[0];
        if (!selectedNode?.isConnected || !selectedNode.matches(main)) {
            const bounds = scene.getBoundingClientRect();
            selectedNode = [...scene.querySelectorAll(main)].reverse().find(node => {
                const rect = node.getBoundingClientRect();
                return rect.height && rect.top < bounds.bottom && rect.bottom > bounds.top;
            }) || partNode(partId);
        }
        selectedNode?.setAttribute('data-obr-focus','');
        const css = computed(partId, selectedNode);
        const manual = variant().parts[partId] || {};
        const get = key => manual[key] ?? css?.getPropertyValue(key) ?? '';
        const num = (key, fallback = 0) => Number.isFinite(parseFloat(get(key))) ? parseFloat(get(key)) : fallback;
        const tip = by('[data-part-tip]');
        tip.textContent = selectedNode?.getClientRects().length ? moving ? '按住部件拖动，或用加减键微调。' : '轻点聊天画面切换部件。' : '当前画面没有这个部件，仍可预先设置。';
        detail.replaceChildren();
        if (moving) { renderPosition(); return; }
        const fieldColor = (key,label,fallback) => {
            const value = get(key);
            const hex = style.toHex(value, style.toHex(css?.getPropertyValue(key), fallback || '#888888'));
            const b = element('button','obr-color-field obr-field',label);
            b.type = 'button';
            b.setAttribute('aria-label',label);
            b.dataset.obrGroup = 'part';
            b.dataset.obrColor = key;
            b.dataset.hex = hex;
            b.style.setProperty('--obr-picked-color', transparent(value) ? 'transparent' : value || hex);
            b.append(element('small','',transparent(value) ? '透明' : hex),element('span','obr-color-swatch'));
            detail.append(b);
        };
        const slider = (key, label, limits, suffix = 'px', fallback = 0, step = 1) =>
            numeric(label, num(key,fallback), limits, n => changePart({ [key]: n + suffix }, true),
                () => changePart({ [key]: null }), false, step);
        const text = ['label','text','icon'].includes(kind);
        const box = ['box','label','avatar','pseudo'].includes(kind);
        const links = [['复制样式',brushSource],['调整位置', () => selectTool('move')],['编辑代码', () => selectTool('code')],['重置部件', resetPart]];
        if (['sent','received'].includes(partId)) {
            links.unshift(['气泡文字', () => choosePart(partId+'Text')]);
            for (const side of ['_after','_before']) if (isPseudo(partId + side)) {
                links.unshift([tailProperty(partId+side) ? '小尾巴' : side === '_after' ? '后装饰' : '前装饰', () => choosePart(partId+side)]);
            }
        } else if (['sentText','receivedText'].includes(partId)) links.unshift(['气泡底色', () => choosePart(partId.slice(0,-4))]);
        partActions(links);
        if (kind === 'pseudo') {
            partActions([[get('visibility') === 'hidden' ? '显示' : '隐藏', () => changePart({ visibility: get('visibility') === 'hidden' ? 'visible' : 'hidden' })],
                ['跟随气泡', () => changePart({ 'border-color':'', 'background-color':'', ...Object.fromEntries(edges.map(edge => ['border-'+edge+'-color',''])) })]]);
            fieldColor(tailProperty(partId) || 'background-color','装饰颜色');
        }
        if (text) fieldColor('color',kind === 'icon' ? '图标颜色' : '文字颜色');
        if (box && kind !== 'pseudo') {
            fieldColor('background-color','填充颜色',displayedConfig()[field]);
            const bg = css?.backgroundColor || '';
            const fill = style.toHex(bg,displayedConfig()[field] || '#ffffff');
            const alpha = colorAlpha(bg);
            numeric('填充不透明度 %', Math.min(1,alpha)*100, [0,100],
                n => {
                    const value = fill + alphaHex(n/100);
                    changePart({'background-color':value},true);
                    const button = detail.querySelector('[data-obr-color="background-color"]');
                    button.style.setProperty('--obr-picked-color',value);
                    button.querySelector('small').textContent = n ? fill : '透明';
                },
                () => changePart({'background-color':null}));
        }
        numeric('整体不透明度 %', num('opacity',1)*100,[0,100], n => changePart({ opacity: String(n/100) },true), () => changePart({ opacity:null }));
        const triangle = kind === 'pseudo' && tailProperty(partId).startsWith('border-');
        if (triangle) {
            slider('border-width','尾巴大小',[0,32],'px',num('border-left-width',8));
        } else if (kind === 'avatar' || kind === 'icon' || kind === 'pseudo') {
            numeric('大小',num('width',36),[0,150],n => changePart({width:n+'px',height:n+'px'},true),() => changePart({ width:null,height:null }));
        }
        if (text && kind !== 'icon') {
            sectionTitle('文字');
            slider('font-size','字号',[8,60],'px',15);
            slider('font-weight','粗细',[100,900],'',400,100);
            slider('letter-spacing','字间距',[-3,15],'px',0,.5);
            const font = element('select');
            font.setAttribute('aria-label','字体');
            for (const [name,value] of [['跟随原字体',''],['系统黑体','sans-serif'],['衬线体','serif'],['等宽体','monospace'],['圆体','ui-rounded, sans-serif']]) font.add(new Option(name,value));
            font.value = manual['font-family'] || '';
            font.onchange = () => changePart({ 'font-family': font.value });
            detail.append(font);
        }
        if (!box || triangle) return;
        if (kind !== 'pseudo' && kind !== 'avatar') {
            sectionTitle('填充与渐变');
            const bg = get('background-image');
            const gradient = /^linear-gradient/.test(bg);
            const stops = bg.match(/#[\da-f]{6}|rgba?\([^)]+\)/gi) || [];
            const start = style.toHex(stops[0] || get('background-color'),'#ffa7a8');
            const end = style.toHex(stops[1],'#ffe4ee');
            const angle = parseFloat(bg.match(/(-?[\d.]+)deg/)?.[1] ?? 135);
            const make = (a,b,d) => 'linear-gradient('+d+'deg, '+a+', '+b+')';
            partActions([['纯色', () => changePart({'background-image':'none'})],
                ['渐变', () => changePart({'background-image':make(start,end,angle)})]]);
            if (gradient) {
                const a = element('input'), b = element('input');
                for (const node of [a,b]) {
                    node.type = 'color';
                    node.value = node === a ? start : end;
                    node.setAttribute('aria-label',node === a ? '渐变起点' : '渐变终点');
                    node.oninput = () => { continuousStart(node); changePart({'background-image':make(a.value,b.value,degree)},true); };
                    node.onchange = () => { typing = null; };
                    detail.append(node);
                }
                let degree = angle;
                numeric('渐变方向',angle,[0,360], n => changePart({'background-image':make(a.value,b.value,degree=n)},true), () => changePart({'background-image':null}));
            }
            if (['header','composer','bar'].includes(partId)) {
                numeric('毛玻璃',parseFloat(get('backdrop-filter').match(/[\d.]+/)?.[0]) || 0,[0,40],
                    n => changePart({'backdrop-filter':'blur('+n+'px)'},true), () => changePart({'backdrop-filter':null}));
            }
        }
        sectionTitle('圆角与边框');
        const corners = ['top-left','top-right','bottom-left','bottom-right'].map(side => 'border-'+side+'-radius');
        const radius = value => Object.fromEntries(['border-radius',...corners].map(key => [key,value]));
        numeric('统一圆角',num(corners[0]),[0,100], n => changePart(radius(n+'px'),true), () => changePart(radius(null)));
        corners.forEach((key,i) => slider(key,['左上','右上','左下','右下'][i],[0,100]));
        fieldColor('border-color','边框颜色');
        numeric('边框宽度',num('border-top-width'),[0,20],n => changePart({'border-width':n+'px','border-style':'solid'},true), () => changePart({'border-width':null,'border-style':null}));
        sectionTitle('阴影');
        const shadow = get('box-shadow');
        const offsets = shadow.match(/-?[\d.]+px/g)?.map(parseFloat) || [0,3,0];
        const shade = element('input');
        shade.type = 'color';
        shade.setAttribute('aria-label','阴影颜色');
        shade.value = style.toHex(shadow.match(/rgba?\([^)]+\)|#[\da-f]{6}/i)?.[0], '#172738');
        const applyShadow = () => changePart({'box-shadow':offsets.slice(0,3).map(n => n+'px').join(' ')+' '+shade.value+'55'},true);
        shade.oninput = () => { continuousStart(shade); applyShadow(); };
        shade.onchange = () => { typing = null; };
        detail.append(shade);
        ['水平偏移','垂直偏移','模糊半径'].forEach((label,i) => numeric(label,offsets[i] || 0,[i===2 ? 0 : -36,48],n => {
            offsets[i] = n;
            applyShadow();
        }, () => changePart({'box-shadow':null})));
    }

    function showBounds() {
        if (activeTool !== 'move' || !selectedNode?.isConnected) return;
        const r = selectedNode.getBoundingClientRect(), s = scene.getBoundingClientRect();
        const outside = r.left < s.left - 1 || r.top < s.top - 1 || r.right > s.right + 1 || r.bottom > s.bottom + 1;
        by('[data-part-tip]').textContent = outside ? '部件超出屏幕，可微调或恢复原位。' :
            !r.height ? '当前画面没有这个部件。' : '按住部件拖动，或用加减键微调。';
    }
    function renderPosition() {
        const map = positionMap(), pos = positionAt(map[partId]);
        const cancel = () => {
            const saved = preview.beforeMove;
            if (saved) {
                remember();
                for (const mode of ['light','dark']) session.draft[mode].layout = structuredClone(saved.draft[mode].layout);
                session.local = structuredClone(saved.local);
            }
            selectTool('');
        };
        const toggle = element('label','obr-local');
        const check = element('input');
        check.type = 'checkbox';
        check.checked = localMode;
        check.onchange = () => { localMode = check.checked; renderPart(); };
        toggle.append(check,'仅修正本机位置');
        detail.append(toggle,element('p','obr-hint',localMode ? '应用后只存在这个浏览器里。' : '正在编辑方案布局，导出时会带上。'));
        const set = values => {
            if (pos.locked && values.locked !== false) return;
            Object.assign(pos, values);
            if (!pos.locked) delete pos.locked;
            if (!pos.locked && Object.entries(noPosition).every(([key, n]) => pos[key] === n)) delete map[partId];
            else map[partId] = { ...pos };
        };
        const center = axis => {
            if (!selectedNode || pos.locked) return;
            const s = scene.getBoundingClientRect(), r = selectedNode.getBoundingClientRect();
            const delta = axis === 'x' ? s.left + s.width/2 - r.left - r.width/2 : s.top + s.height/2 - r.top - r.height/2;
            edit(() => set({ [axis]: style.clamp(Math.round(pos[axis]+delta/(preview.zoom || 1)),-1600,1600) }));
        };
        partActions([[pos.locked ? '解除锁定' : '锁定位置', () => edit(() => set({locked:!pos.locked}))],
            ['位置归零', () => { if (!pos.locked) edit(() => { delete map[partId]; }); }],
            ['编辑外观', () => selectTool('inspect')]]);
        for (const [key,name] of Object.entries({ x:'左右位置', y:'上下位置', size:'大小 %', angle:'旋转角度' })) {
            numeric(name,pos[key],style.layoutLimits[key], n => { set({[key]:n}); redraw(); },
                () => edit(() => set({[key]:noPosition[key]})), pos.locked);
        }
        partActions([['水平居中', () => center('x')],['垂直居中', () => center('y')],
            ['恢复作者布局', () => confirmChange('清除本机位置修正？','恢复两个光线下的方案布局，保留配色和装饰。', () => edit(() => { session.local = { light:{},dark:{} }; }))]]);
        partActions([['取消位置调整',cancel],['确定',() => selectTool('')]]);
        showBounds();
    }
    function hitPart(event) {
        const target = event.target;
        const layer = target.closest('.obr-layer');
        if (layer) return ['layer' + layer.dataset.obrIndex, layer];
        const card = cardHit(target);
        if (card) return card;
        for (const [id,[,selector,kind]] of Object.entries(targets).sort(([,a],[,b]) => Number(a[2] === 'box') - Number(b[2] === 'box'))) {
            if (kind === 'pseudo' || kind === 'image' || id === 'background') continue;
            const node = target.closest(selector);
            if (!node) continue;
            if (id === 'bar' && target.closest('.input-wrapper')) return ['composer',input];
            if (activeTool === 'move' && id.endsWith('Text') && partId !== id) continue;
            if (['sent','received'].includes(id)) {
                const r = node.getBoundingClientRect();
                for (const suffix of ['_before','_after']) {
                    if ((event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) && isPseudo(id + suffix)) return [id+suffix,node];
                }
            }
            if (activeTool === 'move' && baseId(partId) === id) return [partId,node];
            return [id,node];
        }
        if (stage.contains(target)) {
            for (const node of [...scene.querySelectorAll('.obr-layer')].reverse()) {
                const r = node.getBoundingClientRect();
                if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return ['layer'+node.dataset.obrIndex,node];
            }
            if (sourceWallpaper.url && activeTool === 'move') return ['wallpaper', stage.querySelector('.obr-wallpaper') || stage];
            return ['background',stage];
        }
        return [];
    }
    function selectFromChat(event) {
        const [id,node] = hitPart(event);
        if (!id) return;
        if (activeTool === 'brush') {pasteStyle(id);return;}
        choosePart(id,node);
        if (floatingPanel.hidden && event.type === 'click') setPanelOpen(true);
        if (!floatingPanel.hidden && event.type === 'click') avoidPointer(event.clientY);
        if (activeTool !== 'move' || event.type !== 'pointerdown' || !event.isPrimary) return;
        const pos = positionAt(positionMap()[id]);
        if (pos.locked) { announce('位置已锁定。'); return; }
        const bounds = scene.getBoundingClientRect(), rect = node.getBoundingClientRect();
        partGesture = { id, pos, pointer:event.pointerId, x:event.clientX, y:event.clientY,
            midX: (bounds.left + bounds.width/2 - rect.left - rect.width/2) / (preview.zoom || 1),
            midY: (bounds.top + bounds.height/2 - rect.top - rect.height/2) / (preview.zoom || 1) };
        scene.setPointerCapture(event.pointerId);
    }
    function avoidPointer(y) {
        const space = floatingSpace.getBoundingClientRect(), panel = floatingPanel.getBoundingClientRect();
        const top = y > space.top + space.height / 2;
        const h = Math.max(245, Math.min(space.height * .6, (top ? y - space.top : space.bottom - y) - 32));
        if (!preview.autoPlaced) preview.userPlacement = preview.floating.panel;
        preview.autoPlaced = true;
        preview.floating.panel = { x: panel.left - space.left, y: top ? 0 : space.height-h, w: panel.width, h };
        placeFloating();
    }
    scene.addEventListener('pointermove', e => {
        const d = partGesture;
        if (!d || d.pointer !== e.pointerId) return;
        const zoom = preview.zoom || 1;
        const dx = (e.clientX - d.x) / zoom, dy = (e.clientY - d.y) / zoom;
        if (!d.moved && Math.hypot(dx,dy) < 4) return;
        if (!d.moved) { remember(); d.moved = true; }
        const x = Math.abs(dx-d.midX) < 4, y = Math.abs(dy-d.midY) < 4;
        dialog.dataset.guides = (x?'x':'')+(y?'y':'');
        positionMap()[d.id] = { ...d.pos,
            x: style.clamp(Math.round(d.pos.x + (x ? d.midX : dx)),-1600,1600),
            y: style.clamp(Math.round(d.pos.y + (y ? d.midY : dy)),-1600,1600) };
        redraw();
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) scene.addEventListener(type, e => {
        if (!partGesture || partGesture.pointer !== e.pointerId) return;
        partGesture = null;
        delete dialog.dataset.guides;
        renderPart();
        if (type === 'pointerup' && !floatingPanel.hidden && e.clientY > floatingPanel.getBoundingClientRect().top - 22) avoidPointer(e.clientY);
    });
    const baseCode = by('[data-css-base]'), partCode = by('[data-css-part]'), enableCode = by('[data-css-enabled]');
    function renderCode() {
        if (activeTool !== 'code') return;
        if (by('.obr-output').open) by('[data-all-css]').value = fullCode();
        if (typing !== partCode) partCode.removeAttribute('aria-invalid');
        setupOptions(by('[data-code-part]'));
        enableCode.checked = session.css.enabled;
        if (typing !== baseCode) baseCode.value = session.css.text;
        const css = computed(partId);
        const [, selector, kind, key] = targets[partId];
        const declarations = { ...variant().parts[partId] };
        const colorKey = kind === 'text' ? 'color' : 'background-color';
        if (key && variant().tuned.includes(key)) declarations[colorKey] ??= variant()[key];
        if (typing !== partCode) partCode.value = Object.entries(declarations).map(([k,v]) => k+': '+v+';').join('\n');
        partCode.placeholder = css ? colorKey + ': ' + css.getPropertyValue(colorKey) + ';\n' + '/* 输入微调属性 */' : '输入样式属性';
        by('[data-code-tip]').textContent = selector + ' · 微调优先。只填外观属性，完整规则请写在上框。';
    }
    function editBase() {
        continuousStart(baseCode);
        if (baseCode.value.trim()) enableCode.checked = true;
        session.css = { text:baseCode.value, enabled:enableCode.checked };
        updateCodePreview();
        refreshPreview();
    }
    baseCode.oninput = editBase;
    baseCode.onblur = () => { typing = null; };
    enableCode.onchange = () => edit(() => { session.css.enabled = enableCode.checked; updateCodePreview(); });
    partCode.oninput = () => {
        const tip = by('[data-code-tip]');
        const declarations = {};
        for (const line of partCode.value.split(';')) {
            if (!line.trim()) continue;
            const split = line.indexOf(':');
            let key = line.slice(0,split).trim().toLowerCase();
            const value = line.slice(split+1).trim().replace(/\s*!important\s*$/i,'');
            if (key === 'background') key = CSS.supports('color',value) ? 'background-color' : 'background-image';
            if (!style.validProperty(key,value)) {
                tip.textContent = '这条属性不完整或不支持，未更新。复杂规则请放上框。';
                partCode.setAttribute('aria-invalid','true');
                return;
            }
            declarations[key] = value;
        }
        partCode.removeAttribute('aria-invalid');
        continuousStart(partCode);
        if (Object.keys(declarations).length) variant().parts[partId] = declarations;
        else delete variant().parts[partId];
        tip.textContent = '已在聊天画面预览。';
        redraw();
        if (by('.obr-output').open) by('[data-all-css]').value = fullCode();
    };
    by('.obr-output').ontoggle = event => {
        if (event.target.open && session) by('[data-all-css]').value = fullCode();
    };
    partCode.onblur = () => { typing = null; };

    function withPartColors(config) {
        const result = { ...config };
        for (const [id, part] of Object.entries(config.parts)) {
            const [, , kind, field] = targets[id];
            if (field) result[field] = style.toHex(part[kind === 'text' ? 'color' : 'background-color'], result[field]);
            if (id === 'composer') result.composerText = style.toHex(part.color, result.composerText);
        }
        return result;
    }
    const isTextProperty = key => key.startsWith('font-') || key.startsWith('text-') || ['line-height','letter-spacing','color'].includes(key);
    function resetPartGroup(test, config = variant(), restore = true) {
        const base = restore ? session.baseline[session.mode].parts : {};
        for (const id of new Set([...Object.keys(config.parts),...Object.keys(base)])) {
            const p = { ...config.parts[id] };
            for (const key of new Set([...Object.keys(p), ...Object.keys(base[id] || {})])) {
                if (!test(id,key)) continue;
                if (base[id]?.[key] != null) p[key] = base[id][key];
                else delete p[key];
            }
            if (Object.keys(p).length) config.parts[id] = p;
            else delete config.parts[id];
        }
    }
    function resetShapeOverrides(config, keys, restore) {
        resetPartGroup((id,key) => {
            if (['myAvatar','avatar'].includes(id)) return keys.includes('avatar') && key.endsWith('radius');
            if (!['sent','received'].includes(id)) return false;
            return keys.includes('radius') && key.endsWith('radius') || keys.includes('stroke') && ['border-width','border-style'].includes(key)
                || keys.includes('opacity') && key === 'opacity';
        }, config, restore);
    }
    function restoreField(config,key) {
        const base = session.baseline[session.mode];
        config[key] = base[key];
        config.tuned = config.tuned.filter(name => name !== key);
        if (base.tuned.includes(key)) config.tuned.push(key);
        if (Object.hasOwn(shapeLabels,key)) resetShapeOverrides(config,[key],true);
        else resetPartGroup((id,prop) => {
            const [, ,kind,field] = targets[id];
            if (key === 'border') return ['sent','received'].includes(id) && prop === 'border-color';
            if (key === 'composerText') return id === 'composer' && prop === 'color';
            return key === field && (kind === 'text' ? prop === 'color' : ['background-color','background-image'].includes(prop));
        },config);
    }
    function resetField(group,key) {
        edit(() => {
            const base = session.baseline[session.mode];
            if (group === 'theme') restoreField(variant(),key);
            if (group === 'filter') variant().filter[key] = base.filter[key];
            if (group === 'wallpaper') {
                variant().wallpaperFrame ||= { ...wallFrame(variant(),sourceWallpaper) };
                variant().wallpaperFrame[key] = wallFrame(base,sourceWallpaper)[key];
            }
            if (group === 'layer' && selectedLayer()) {
                const item = selectedLayer();
                const old = base.layers.find(layer => layer.image === item.image) || style.layer({ image:item.image });
                item[key] = old[key];
            }
        });
    }

    const { cards, cardInfo, cardKey } = style;
    const studioPanel = name => by('[data-obr-tool-panel="' + name + '"]');
    const examples = element('div','message-area obr-examples');
    examples.setAttribute('aria-label','模拟消息，仅供预览');
    const sceneGroups = {
        basic:['基础消息','basic','quote'], photos:['图片与表情','photo','stickerCard','visual'],
        audio:['语音与通话','voice','call'], money:['转账与礼物','transfer','gift','packet'],
        shop:['订单与消费','receipt','pay','family'], shares:['分享与文件','music','location','file','forward','forum','link'],
        social:['投票与邀请','vote','invite'], system:['系统消息','system'], group:['群聊消息','group'],
        special:['特殊消息','translation','story','focus']
    };
    const mockTypes = [...new Set(Object.values(sceneGroups).flatMap(([, ...ids]) => ids))];
    const mockName = id => cards[id]?.[0] || ({basic:'普通文字',system:'系统消息',group:'群聊昵称'})[id];
    const mockPhoto = 'assets/moments-cover.jpg';
    const mockSticker = 'assets/beauty-room-cat.gif';
    // Templates below contain only bundled examples. Never pass message data to this helper.
    function exampleNode(markup) {
        const box = document.createElement('template');
        box.innerHTML = markup;
        return box.content.firstElementChild;
    }
    function mockRow(side, item, flags = '') {
        const wrapper = element('div','message-wrapper ' + side);
        const row = element('div','message-bubble-row');
        const body = typeof item === 'string' ? exampleNode(item) : item;
        if (!flags.includes('bare')) {
            const info = element('div','message-info');
            const avatar = element('img','message-avatar');
            avatar.src = side === 'sent' ? mockSticker : mockPhoto;
            avatar.alt = '';
            avatar.draggable = false;
            info.append(avatar);
            if (!flags.includes('hidden')) row.append(info);
            if (flags.includes('group')) {
                const group = element('div','group-msg-content');
                group.append(element('div','group-nickname','群昵称预览'),body);
                row.append(group);
            } else row.append(body);
            wrapper.append(row);
        } else wrapper.append(body);
        if (!session.css.enabled && typeof applyBuiltInBubbleColors === 'function' && body.matches('.message-bubble,.voice-bubble')) {
            applyBuiltInBubbleColors(body, variant().clean ? null : colorThemes[currentChat()?.theme], side);
        }
        examples.append(wrapper);
        return wrapper;
    }
    function mockBubble(side,text,flags) {
        const bubble = element('div','message-bubble ' + side);
        bubble.append(element('span','bubble-content',text));
        mockRow(side,bubble,flags);
        return bubble;
    }
    function mockNotice(text, type = '') {
        const row = element('div','message-wrapper system-notification ' + type);
        const note = element('div','system-notification-bubble',text);
        row.append(note);
        examples.append(row);
        return note;
    }
    function exampleCard(type,side) {
        const mine = side === 'sent';
        const add = (markup,flags) => mockRow(side,markup,flags);
        if (type === 'transfer') {
            for (const [state,title] of [['','待查收'],['received','已收款'],['returned','已退回']]) {
                add(createTransferCardElement(side + '-transfer ' + state, '转账','52.00','周末下午茶',title));
            }
        } else if (type === 'photo') {
            for (const [w,h] of [[160,92],[95,135],[110,110]]) {
                const card = element('div','image-bubble photo-bubble');
                const img = element('img');
                img.src = mockPhoto;
                img.width = w;
                img.height = h;
                img.style.objectFit = 'cover';
                card.append(img);
                add(card);
            }
        } else if (type === 'voice') {
            for (const state of ['','playing','paused']) {
                const card = exampleNode('<div class="voice-bubble"><span class="play-icon">▶</span><span class="pause-icon">Ⅱ</span><span class="duration"></span></div>');
                if (state) card.classList.add(state);
                card.lastElementChild.textContent = state === 'playing' ? '12″' : state ? '38″' : '3″';
                const row = add(card);
                if (state === 'paused') row.append(element('div','voice-transcript active','今天的风很舒服，去散步吧。'));
            }
        } else if (type === 'gift' || type === 'packet') {
            for (const opened of [false,true]) {
                const card = type === 'gift' ? exampleNode('<div class="gift-card"><img class="gift-card-icon" src="assets/beauty-room-cat.gif" alt=""><div class="gift-card-text">一束鲜花</div><div class="gift-card-received-stamp">已查收</div></div>') :
                    exampleNode('<div class="obr-example-packet"><b>福</b> 红包 · 仅示例<small></small></div>');
                if (opened) card.classList.add(type === 'gift' ? 'received' : 'opened');
                if (type === 'packet') card.lastElementChild.textContent = opened ? '已领取' : '未领取';
                add(card);
            }
        } else if (['receipt','pay','family'].includes(type)) {
            const card = exampleNode('<div class="receipt-bubble"><div class="receipt-header"><div class="receipt-brand"></div><div class="receipt-id">NO. 0128</div></div><div class="receipt-items"><div class="receipt-item-row"><span class="receipt-item-name"></span><span class="receipt-dots"></span><span class="receipt-item-qty">× 1</span></div></div><div class="receipt-total-section"><span class="receipt-total-price">¥ 32.00</span></div><div class="receipt-footer"><div class="receipt-delivery-info"><span></span><span>12:30</span></div></div></div>');
            if (type !== 'receipt') card.classList.add(type === 'family' ? 'family-card-receipt' : 'pay-request');
            card.querySelector('.receipt-brand').textContent = {receipt:'UwU MART',pay:'PAY FOR ME',family:'亲 属 卡'}[type];
            card.querySelector('.receipt-item-name').textContent = type === 'family' ? '每月额度' : '柚子芝士蛋糕';
            const status = card.querySelector('.receipt-delivery-info span');
            status.className = type === 'family' ? 'family-card-status-text' : 'pay-status-text';
            status.textContent = type === 'receipt' ? '已支付' : mine ? '待确认' : '已接受';
            add(card);
        } else if (type === 'quote') {
            const bubble = mockBubble(side,'周六下午三点吧。');
            bubble.prepend(element('div','quoted-message','周末几点出发？'));
        } else if (type === 'music') {
            const row = add('<div class="music-chat-main"><section class="music-chat-card"><h3 class="music-chat-card-title"><span class="music-chat-card-icon">♪</span>分享歌曲</h3><div class="music-chat-track"><span class="music-chat-cover">♫</span><div class="music-chat-track-labels"><strong>雨后的车站</strong><small>钢琴独奏</small></div></div><div class="music-chat-actions">一起听</div></section></div>','bare');
            row.classList.add('music-chat-message');
            if (!mine) row.querySelector('h3').lastChild.textContent = '一起听邀请';
        } else if (type === 'vote') {
            const row = add('<section class="ovo-poll-card"><div class="ovo-poll-card-top"><span class="ovo-poll-kind">投票</span><span class="ovo-poll-status">进行中</span></div><h3>周末去哪？</h3><p class="ovo-poll-meta">每人一票</p><div class="ovo-poll-choices"><button type="button" tabindex="-1" class="ovo-poll-choice">海边</button><button type="button" tabindex="-1" class="ovo-poll-choice">公园</button></div><div class="ovo-poll-card-bottom"><span class="ovo-poll-progress">2 票</span></div></section>','bare');
            row.classList.add('ovo-poll-message');
            if (mine) row.querySelector('.ovo-poll-status').textContent = '已结束';
        } else {
            const templates = {
                stickerCard:'<div class="image-bubble sticker-bubble"><img src="assets/beauty-room-cat.gif" alt="表情包"></div>',
                visual:'<div class="pv-card"><div class="pv-card-content">傍晚的橘色天空</div><div class="pv-card-footer">照片</div></div>',
                location:'<div class="location-card"><div class="overlay"></div><div class="location-content"><p class="location-title">位置</p><p class="location-place">湖畔公园</p><p class="location-distance">约 1.5 公里</p><p class="location-status">位置分享</p></div></div>',
                story:'<div class="theater-share-card-bubble"><div class="theater-share-card-header"><span class="theater-share-tag">小剧场</span></div><div class="theater-share-title">春日来信</div><div class="theater-share-preview">一封来自远方的明信片。</div><div class="theater-share-footer">12:30</div></div>',
                forum:'<div class="forum-share-card"><div class="forum-share-header">来自论坛的分享</div><div class="forum-share-content"><div class="forum-share-title">春日散步路线</div><div class="forum-share-summary">沿着河岸去看第一朵花。</div></div></div>',
                file:'<div class="ovo-file-batch"><article class="ovo-file-card"><div class="ovo-file-info"><span class="ovo-file-badge">▤</span><div class="ovo-file-labels"><strong>旅行手册.pdf</strong><p>PDF · 1.4 MB</p></div></div><div class="ovo-file-actions"><button type="button" tabindex="-1" class="ovo-file-action">预览</button><button type="button" tabindex="-1" class="ovo-file-action">下载</button></div></article></div>',
                forward:'<div class="ovo-forward-bubble"><div class="ovo-forward-card"><div class="ovo-forward-card-head"><b class="ovo-forward-title">聊天记录</b></div><div class="ovo-forward-preview">周末的行程安排</div><div class="ovo-forward-card-foot">共 3 条</div></div></div>',
                link:'<div class="obr-example-link"><strong>旅行日记 · 链接示例</strong><small>example.com</small></div>',
                invite:'<section class="role-group-invite"><header class="role-group-invite-header"><img class="role-group-invite-avatar" src="assets/moments-cover.jpg" alt=""><div class="role-group-invite-heading"><div class="role-group-invite-label">群聊邀请</div><h3 class="role-group-invite-title">周末读书会</h3></div></header><div class="role-group-invite-body"><p class="role-group-invite-summary">共 8 位成员</p></div><div class="role-group-invite-actions">加入群聊</div></section>',
                focus:'<div class="pomodoro-record-card"><img class="pomodoro-record-icon" alt="" src="assets/beauty-room-cat.gif"><div class="pomodoro-record-body"><p class="task-name">专注阅读 · 25 分钟</p></div></div>',
                translation:'<div class="message-bubble bilingual-bubble inner-style"><span>Good morning.</span><div class="bilingual-divider"></div><span class="translation-inner">早上好。</span></div>'
            };
            const card = exampleNode(templates[type]);
            if (type === 'translation') card.classList.add(side);
            const row = add(card,type === 'invite' ? 'bare' : '');
            if (type === 'invite') row.classList.add('role-group-invite-message');
        }
    }

    function renderExamples() {
        examples.replaceChildren();
        for (const type of preview.types) {
            examples.append(element('div','obr-example-heading',mockName(type)));
            if (type === 'basic') {
                mockBubble('received','周末好！');
                mockBubble('received','刚刚路过公园，玉兰花已经开了。','hidden');
                mockBubble('sent','好呀，等阳光暖一点就出门。\n顺路去买些面包和水果，傍晚沿着小河走回来。');
                mockBubble('sent','出发！','hidden');
            } else if (type === 'system') {
                mockNotice('12月8日 18:20','time-divider');
                mockNotice('一条消息已撤回');
                mockNotice('收到一次拍一拍');
                mockNotice('线下已开启');
            } else if (type === 'group') {
                mockBubble('received','周末一起去郊游吗？','group');
                mockBubble('received','好呀，记得带水。','group');
                examples.lastElementChild.querySelector('.group-nickname').textContent = '群昵称预览 2';
                mockBubble('sent','三点见。');
                mockNotice('群公告已更新');
            } else if (type === 'call') {
                for (const record of ['语音通话结束 05:18','视频通话结束 18:30','未接语音通话','视频通话已拒绝']) {
                    const note = mockNotice(record);
                    note.title = '点击查看详情';
                    note.append(element('span','',' ›'));
                }
            } else {
                exampleCard(type,'received');
                if (type !== 'invite') exampleCard(type,'sent');
            }
        }
        examples.scrollTop = 0;
    }
    function setExamples(ids) {
        preview.types = [...ids];
        if (ids.length) {
            if (!examples.isConnected) {
                preview.realScroll = area.scrollTop;
                area.before(examples);
                area.classList.add('obr-real-hidden');
            }
            renderExamples();
        } else {
            examples.remove();
            examples.replaceChildren();
            area.classList.remove('obr-real-hidden');
            area.scrollTop = preview.realScroll ?? area.scrollTop;
        }
        selectedNode = null;
        syncExampleRules();
        baselines.clear();
    }

    function actionGrid(host, items) {
        const grid = element('div','obr-choice-grid');
        for (const [text, fn, pressed] of items) {
            const button = control(text,fn,'btn btn-neutral');
            if (pressed != null) button.setAttribute('aria-pressed', String(pressed));
            grid.append(button);
        }
        host.append(grid);
    }
    function optionList(host, label, choices, value, change) {
        const row = element('label','obr-select-row',label);
        const select = element('select');
        select.setAttribute('aria-label',label);
        for (const [id,title] of choices) select.add(new Option(title,id));
        select.value = value;
        select.onchange = () => change(select.value);
        row.append(select);
        host.append(row);
        return select;
    }
    function tick(host, name, checked) {
        const label = element('label','obr-tick');
        const check = element('input');
        check.type = 'checkbox';
        check.checked = checked;
        label.append(check,name);
        host.append(label);
        return check;
    }
    function displayScenes(ids, inspect = true) {
        setExamples(ids);
        partId = ids.length && cards[ids[0]] ? cardKey(ids[0]) : 'sent';
        selectTool(inspect ? 'inspect' : '');
        if (inspect) {
            setPanelOpen(false);
            orb.title = '点选部件，或点这里展开编辑';
        }
    }
    function renderScenes(host) {
        const ids = preview.types || [];
        host.append(element('p','obr-hint',ids.length ? '模拟预览 · 点画面中的部件即可编辑' : '正在预览真实聊天，模拟消息不会保存或发送。'));
        actionGrid(host,[['真实聊天',()=>displayScenes([],false),!ids.length],['模拟聊天',()=>displayScenes(['basic','transfer','music']),ids.length>0],
            ['展示全部',()=>displayScenes(mockTypes)],['自定义组合',()=>{custom.open=true;custom.scrollIntoView({block:'nearest'});} ]]);
        actionGrid(host,Object.values(sceneGroups).map(([name,...types])=>[name,()=>displayScenes(types)]));
        const custom = element('details');
        custom.append(element('summary','','选择要展示的消息'));
        const list = element('div','obr-choice-grid');
        const boxes = mockTypes.map(type => [type,tick(list,mockName(type),ids.includes(type))]);
        custom.append(list,control('预览勾选的消息',() => {
            const selected = boxes.filter(([,box]) => box.checked).map(([key]) => key);
            if (selected.length) displayScenes(selected);
            else announce('至少选择一种消息。');
        }));
        host.append(custom);
    }
    function scalePreview(width) {
        const available = chatPane.clientWidth;
        preview.screenWidth = width;
        const ratio = width ? Math.min(1, available / width) : 1;
        preview.zoom = ratio;
        scene.style.setProperty('--obr-mock-width', (width || available) + 'px');
        scene.style.setProperty('--obr-mock-height', chatPane.clientHeight / ratio + 'px');
        scene.style.setProperty('--obr-mock-scale',ratio);
        scene.toggleAttribute('data-obr-sized',!!width);
        scheduleFollow();
    }
    function renderScreen(host) {
        const label = element('p','obr-hint');
        const change = width => {
            scalePreview(width);
            field.value = width || chatPane.clientWidth;
            label.textContent = '预览宽度 ' + (width || chatPane.clientWidth) + ' 像素' + (preview.zoom < 1 ? ' · 已缩小到屏幕内' : '');
            for (const [i, button] of [...host.querySelectorAll('button.btn')].entries()) button.setAttribute('aria-pressed', String(width === widths[i][1]));
        };
        const widths = [['小屏 · 320',320],['普通 · 390',390],['大屏 · 430',430],['当前设备',0]];
        actionGrid(host,widths.map(([name,w])=>[name,()=>change(w)]));
        const row = element('div','obr-select-row','自定义宽度');
        const field = element('input','obr-number');
        Object.assign(field,{type:'number',min:280,max:1024,value:preview.screenWidth || chatPane.clientWidth});
        field.setAttribute('aria-label','自定义宽度');
        row.append(field,control('预览',()=> {
            if (field.valueAsNumber >= 280 && field.validity.valid) change(Number(field.value));
            else announce('请输入 280 到 1024 的整数。');
        }));
        host.append(row,label,control('精调部件位置',()=>selectTool('move')));
        change(preview.screenWidth || 0);
    }
    function renderGlobal(host) {
        const current = displayedConfig(), cfg = variant();
        const values = cfg.studio || { ...style.studioDefaults, primary:current.sent,secondary:current.received,
            ink:current.receivedText, muted:current.headerText,accent:current.sentText,radius:current.radius,opacity:current.opacity };
        host.append(element('p','obr-hint','统一当前光线的气泡、输入栏和卡片。单独调整的部件优先。'));
        const names = {primary:'主题主色',secondary:'辅助颜色',accent:'强调颜色',ink:'主要文字',muted:'次要文字',radius:'统一圆角',stroke:'边框宽度',shadow:'阴影强度',opacity:'填充不透明度 %'};
        function update(key,val) {
            const token = cfg.studio ||= {...values};
            token[key] = val;
            session.useOriginal = false;
            const tune = {sent:token.primary,received:token.secondary,composer:token.secondary,header:token.secondary,
                receivedText:token.ink,sentText:token.ink,composerText:token.ink,headerText:token.muted,
                border:token.accent,radius:token.radius,opacity:token.opacity,stroke:token.stroke};
            setTuned(cfg,Object.keys(tune),tune);
            redraw();
        }
        for (const [key,name] of Object.entries(names)) {
            const row = element('div','obr-token');
            const field = element('input');
            const value = element('output','',String(values[key]));
            field.setAttribute('aria-label',name);
            const isColor = typeof values[key] === 'string';
            field.type = isColor ? 'color' : 'range';
            if (!isColor) [field.min,field.max] = style.shapes[key] || [0,32];
            field.value = values[key];
            field.oninput = () => {
                continuousStart(field);
                value.textContent = field.value;
                update(key,isColor ? field.value : Number(field.value));
            };
            field.onchange = () => {typing = null;};
            row.append(element('span','',name),field,value);
            host.append(row);
        }
        actionGrid(host,[['统一应用',()=>edit(()=>update('primary',cfg.studio?.primary || values.primary))],['重置全局样式',()=>edit(()=>{
            const saved = session.baseline[session.mode];
            if (saved.studio) cfg.studio = {...saved.studio};
            else delete cfg.studio;
            for (const key of [...Object.keys(colorLabels),'radius','opacity','stroke']) {
                if (key === 'background') continue;
                cfg[key]=saved[key];
                cfg.tuned=cfg.tuned.filter(k=>k!==key);
                if (saved.tuned.includes(key)) cfg.tuned.push(key);
            }
        })]]);
    }
    function cardHit(node) {
        for (const [type,[,root,fields,states={}]] of Object.entries(cards)) {
            const card = node.closest(root);
            if (!card) continue;
            const state = Object.keys(states).find(key=>card.matches(states[key])) || '';
            const wrapper = card.closest('.message-wrapper');
            const side = wrapper?.matches('.sent') ? 'sent' : wrapper?.matches('.received') ? 'received' : '';
            let field = '', hit = card;
            for (let el=node; el && el!==card; el=el.parentElement) {
                field = Object.keys(fields).find(key => !fields[key].includes('::') && el.matches(fields[key])) || '';
                if (field) {hit=el;break;}
            }
            if (activeTool === 'move' && !cardInfo.get(partId)?.field) {field='';hit=card;}
            return [cardKey(type,side,state,field),hit];
        }
    }
    function renderScope() {
        const host = by('[data-obr-scope]');
        host.replaceChildren();
        const info = cardInfo.get(partId);
        if (!info) return;
        const {type,side,state,field} = info;
        const [, ,fields,states={}] = cards[type];
        const go = (who,which,key) => choosePart(cardKey(type,who,which,key));
        if (!['call','invite'].includes(type)) optionList(host,'方向',[['','双方统一'],['sent','自己'],['received','对面']],side,v=>go(v,state,field));
        if (Object.keys(states).length) optionList(host,'状态',[['','全部状态'],...Object.keys(states).map(k=>[k,k])],state,v=>go(side,v,field));
        optionList(host,'卡片部件',[['','卡片整体'],...Object.keys(fields).map(k=>[k,k])],field,v=>go(side,state,v));
        actionGrid(host,[['同类统一',()=>go('','','')],['重置整张卡片',()=>edit(()=>{
            const saved = session.baseline[session.mode];
            resetPartGroup(id=>cardInfo.get(id)?.type===type);
            for (const [id,meta] of cardInfo) if (meta.type === type) {
                for(const [map,base] of [[variant().layout,saved.layout],[session.local[session.mode],session.savedLocal[session.mode]]]) {
                    if (base[id]) map[id] = {...base[id]}; else delete map[id];
                }
            }
        })]]);
    }
    const brushGroups = {填充:['background-color','background-image','opacity'],边框:['border-width','border-color','border-style'],
        圆角:['border-radius','border-top-left-radius','border-top-right-radius','border-bottom-left-radius','border-bottom-right-radius'],
        阴影:['box-shadow','text-shadow'],文字:['color','font-size','font-weight','letter-spacing','font-family']};
    function brushSource() {
        const css = computed(partId,selectedNode || partNode(partId));
        const props = {...variant().parts[partId]};
        if (css) for (const key of Object.values(brushGroups).flat()) {
            const value = css.getPropertyValue(key);
            if (style.validProperty(key,value)) props[key] ??= value;
        }
        preview.brush = { id:partId, props, groups:new Set(['边框','圆角','阴影']) };
        selectTool('brush');
    }
    function pasteStyle(id) {
        const brush = preview.brush;
        if (!brush) return;
        const info = cardInfo.get(id);
        if (info && !cardInfo.get(brush.id)?.field) id = cardKey(info.type);
        const selected = {};
        for (const name of brush.groups) for (const key of brushGroups[name]) {
            if (brush.props[key]) selected[key] = brush.props[key];
        }
        if (!Object.keys(selected).length) {announce('请选择可复制的属性。');return;}
        edit(()=>{variant().parts[id] = {...variant().parts[id],...selected};});
        announce('已复制到' + targets[id][0] + '，还可继续点选。');
    }
    function renderBrush(host) {
        if (!preview.brush) {
            host.append(element('p','obr-hint','先点选源部件，再点「复制样式」。'),control('点选源部件',()=>selectTool('inspect')));
            return;
        }
        const brush = preview.brush;
        host.append(element('p','obr-hint','来源 · ' + targets[brush.id][0] + '。勾选属性，再点聊天中的目标。'));
        const list = element('div','obr-choice-grid');
        for (const name of Object.keys(brushGroups)) {
            const box = tick(list,name,brush.groups.has(name));
            box.onchange = ()=>box.checked ? brush.groups.add(name) : brush.groups.delete(name);
        }
        host.append(list);
        const choices = Object.keys(targets).filter(id=>!id.includes('_') && (!cardInfo.has(id) || id===cardKey(cardInfo.get(id).type)));
        const dest = optionList(host,'目标部件',choices.map(id=>[id,targets[id][0]]),preview.destination || 'received',v=>{preview.destination=v;});
        actionGrid(host,[['粘贴样式',()=>pasteStyle(dest.value)],['更换来源',()=>selectTool('inspect')]]);
    }
    function renderStudio() {
        const host = studioPanel(activeTool);
        if (!host?.classList.contains('obr-studio')) return;
        host.replaceChildren();
        if (activeTool === 'scenes') renderScenes(host);
        if (activeTool === 'screen') renderScreen(host);
        if (activeTool === 'global') renderGlobal(host);
        if (activeTool === 'brush') renderBrush(host);
        if (activeTool === 'cards') {
            host.append(element('p','obr-hint','选择卡片查看模拟消息。点金额、状态或标题可单独调整。'));
            actionGrid(host,Object.entries(cards).map(([id,[name]])=>[name,()=> {
                setExamples([id]);
                partId=cardKey(id);
                selectTool('inspect');
                editing.scrollTop = 0;
            }]));
        }
    }
    function newWork() {
        edit(()=>{
            session.draft = style.defaults(null);
            session.local = {light:{},dark:{}};
            for (const config of Object.values(session.draft)) {
                config.clean = true;
                config.tuned = ['background','sent','received','sentText','receivedText','avatar','radius'];
            }
            session.css = {text:'',enabled:false};
            session.selected=-1;
            updateCodePreview();
            setExamples(['basic','transfer','music']);
        });
        localMode=false;
        partId='sent';
        selectTool('');
        announce('独立草稿 · 保存作品不会替换当前聊天。');
    }

    function startFromCode(trigger) {
        const current = session;
        const start = mode => {
            edit(() => {
                if (mode === 'replace') {
                    session.draft = style.defaults(currentChat());
                    session.local = { light: {}, dark: {} };
                    session.useOriginal = true;
                }
                session.selected = -1;
                session.css = { text: '', enabled: false };
                updateCodePreview();
                setExamples(['basic','transfer','music']);
            });
            localMode = false;
            partId = 'sent';
            selectTool('code');
            baseCode.focus();
            announce('请粘贴新代码，点「应用到当前聊天」后保存。');
        };
        if (session.useOriginal && !hasLayout(session.local)) return start('replace');
        openBeautyPresetDialog({
            trigger, preset: {}, chooseOnly: true, modeKind: 'paste',
            isCurrent: () => current === session && dialog.open && currentChat()?.id === current.id && currentChatType === current.type,
            apply(name, mode) {
                nameDialog.addEventListener('close', () => {
                    if (current === session && dialog.open) start(mode);
                }, { once: true });
            }
        });
    }

    function renderContrast() {
        const config = displayedConfig();
        const weak = style.lowContrast(config) || config.opacity < 80;
        by('[data-obr-contrast]').textContent = weak ? '部分文字可能不够清楚' : '文字对比度正常';
        actionButton('contrast').hidden = !weak;
    }

    function renderStage() {
        const config = variant();
        if (session.useOriginal && !Object.keys(session.local[session.mode]).length) {
            clearChatStyle();
            return;
        }
        paintChatStyle(config, () => sourceWallpaper);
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
        if (preview.position === 'wallpaper' && !sourceWallpaper.url || preview.position === 'layer' && !layer) setDragMode('');
        const filter = config.filter;
        const custom = filter.mode === 'custom';
        const displayed = displayedConfig();
        renderFilters();
        by('[data-obr-filter-controls]').hidden = filter.mode === 'none';
        by('[data-obr-filter-tint]').hidden = !custom;
        by('[data-obr-layer-editor]').hidden = !layer;
        const override = wallpaperOverride(config, session.local[session.mode]);
        by('[data-obr-wallpaper-editor]').hidden = !sourceWallpaper.url && !override && !session.baseline[session.mode].wallpaper;
        actionButton('remove-wallpaper').disabled = !override;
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
            if (button.dataset.obrGroup !== 'part') button.style.setProperty('--obr-picked-color', fields[button.dataset.obrColor]);
        });
        const anchorSelect = by('[data-obr-layer-field="anchor"]');
        if (!anchorSelect.options.length) {
            anchorSelect.add(new Option('固定在聊天背景',''));
            for (const id of style.anchors) anchorSelect.add(new Option(targets[id][0],id));
        }
        if (layer) {
            dialog.querySelectorAll('[data-obr-layer-field]').forEach(input => { input.value = layer[input.dataset.obrLayerField]; });
            actionButton('move-layer').disabled = !!layer.anchor && !partNode(layer.anchor)?.getClientRects().length;
        }
        const options = by('[data-obr-layers]');
        options.replaceChildren();
        config.layers.forEach((item, index) => {
            const button = element('button', 'btn btn-small btn-neutral', item.name);
            button.type = 'button';
            button.dataset.obrSelect = index;
            button.setAttribute('aria-pressed', String(index === session.selected));
            options.append(button);
        });
        renderContrast();
        renderPart();
        renderCode();
        renderStudio();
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
        if (hasCssChanges() || !matchesSettings(session.local, session.savedLocal)) return true;
        if (session.useOriginal) return !session.baselineOriginal;
        return !matchesSettings(session.draft, session.baseline);
    }

    function updateApplyButton() {
        const dirty = hasChanges();
        actionButton('apply').disabled = session.busy || !dirty || !!trial;
        actionButton('reset').disabled = !dirty;
        actionButton('redo').disabled = !session.redo.length;
        actionButton('undo').disabled = !session.undo.length;
        dialog.toggleAttribute('data-trial', !!trial);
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
        return { css: { ...session.css }, local: structuredClone(session.local), draft: structuredClone(session.draft), selected: session.selected, mode: session.mode, useOriginal: session.useOriginal };
    }

    function remember() {
        if (trial) return;
        session.redo.length = 0;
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
        actionButton('favorite').textContent = colorList('favorites').includes(hex) ? '取消收藏' : '收藏颜色';
        colorEditor.style.setProperty('--obr-picked-color', hex);
        colorBoard.style.setProperty('--obr-picker-hue', hue);
        colorBoard.style.setProperty('--obr-picker-x', `${saturation * 100}%`);
        colorBoard.style.setProperty('--obr-picker-y', `${(1 - brightness) * 100}%`);
        hueInput.value = Math.floor(hue);
        colorValue.removeAttribute('aria-invalid');
        colorError.hidden = true;
        const config = pickerConfig(hex);
        if (config !== variant() || !session.useOriginal || Object.keys(session.local[session.mode]).length) {
            style.apply(scene, config);
            paintAdjustments(config, session.local[session.mode]);
        }
        else clearChatStyle();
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
        colorEdit.changed = true;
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
        const original = obrGroup === 'part' ? trigger.dataset.hex : (isFilter ? variant().filter : displayedConfig())[key].toLowerCase();
        colorEdit = { trigger, key, isFilter, original, hue: 0, reset: false, scroll: editing.scrollTop };
        colorEdit.part = obrGroup === 'part';
        if (colorEdit.part) {
            const color = computed(partId,selectedNode)?.getPropertyValue(key);
            const alpha = colorAlpha(color);
            if (alpha > 0 && alpha < 1) colorEdit.alpha = alphaHex(alpha);
        }
        colorTitle.textContent = colorEdit.part ? trigger.getAttribute('aria-label') : isFilter ? '偏色' : colorLabels[key];
        colorValue.value = original;
        editing.hidden = true;
        colorEditor.hidden = false;
        dialog.setAttribute('data-obr-color-open', '');
        by('.obr-header-actions').inert = true;
        setPickerHex(original);
        renderChips();
        colorBoard.focus({ preventScroll: true });
    }

    function baselineColor() {
        const { key, isFilter } = colorEdit;
        const baseline = session.baseline[session.mode];
        if (colorEdit.part) return style.toHex(baseline.parts[partId]?.[key], colorEdit.original);
        if (isFilter) return baseline.filter[key];
        const filtered = baseline.filter.mode !== 'none' && style.filterColors.includes(key);
        return baseline.tuned.includes(key) || filtered ? baseline[key] : sampled?.[key] ?? baseline[key];
    }

    function pickerConfig(hex) {
        const { key, isFilter, reset, original } = colorEdit;
        const config = variant();
        if (colorEdit.part) {
            if (!reset && !colorEdit.changed && hex === original) return config;
            const next = { ...config, parts: { ...config.parts } };
            const part = { ...next.parts[partId] };
            if (reset) resetProperty(part, key);
            else part[key] = hex + (colorEdit.alpha || '');
            if (Object.keys(part).length) next.parts[partId] = part;
            else delete next.parts[partId];
            return next;
        }
        if (isFilter) return config.filter[key] === hex ? config : { ...config, filter: { ...config.filter, [key]: hex } };
        if (!reset) {
            if (hex === original) return config;
            const tuned = config.tuned.includes(key) ? config.tuned : [...config.tuned, key];
            const next = { ...config, [key]: hex, tuned, parts: structuredClone(config.parts) };
            removeColorOverride(next, key);
            if (['sent','received','background','header','composer'].includes(key)) {
                const prior = config.parts[key]?.['background-color'];
                const alpha = colorAlpha(prior);
                if (prior && alpha < 1) {
                    next.parts[key] ||= {};
                    next.parts[key]['background-color'] = hex + alphaHex(alpha);
                }
            }
            return next;
        }
        const next = { ...config, parts: structuredClone(config.parts) };
        restoreField(next, key);
        return next;
    }

    function closeColorPicker(commit = false, focus = true) {
        if (!colorEdit) return;
        const { trigger, scroll } = colorEdit;
        if (commit) storeColor('recent', pickerHexInput());
        const next = commit ? pickerConfig(pickerHexInput()) : variant();
        stopScreenPicker();
        colorEdit = null;
        colorEditor.hidden = true;
        dialog.removeAttribute('data-obr-color-open');
        by('.obr-header-actions').inert = false;
        editing.hidden = false;
        if (next !== variant()) edit(() => { session.draft[session.mode] = next; });
        else renderStage();
        editing.scrollTop = scroll;
        if (focus) (trigger.isConnected ? trigger : detail.querySelector('[data-obr-color="' + trigger.dataset.obrColor + '"]'))?.focus({ preventScroll: true });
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
        event.preventDefault();
        colorBoard.setPointerCapture(event.pointerId);
        pickBoardColor(event);
    });
    colorBoard.addEventListener('pointermove', event => {
        if (colorBoard.hasPointerCapture(event.pointerId)) pickBoardColor(event);
    });
    for (const type of ['pointerup', 'pointercancel']) {
        colorBoard.addEventListener(type, event => {
            if (colorBoard.hasPointerCapture(event.pointerId)) colorBoard.releasePointerCapture(event.pointerId);
        });
    }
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
        colorEdit.changed = true;
        colorEdit.reset = false;
        const hex = pickerHexInput();
        if (hex) setPickerHex(hex);
    });
    colorEditor.querySelector('[data-obr-color-reset]').addEventListener('click', () => {
        const hex = baselineColor().toLowerCase();
        colorValue.value = hex;
        colorEdit.reset = true;
        setPickerHex(hex);
    });
    colorEditor.querySelector('[data-obr-color-cancel]').addEventListener('click', () => closeColorPicker());
    colorEditor.addEventListener('submit', event => {
        event.preventDefault();
        if (!pickerHexInput()) {
            colorValue.setAttribute('aria-invalid', 'true');
            colorError.hidden = false;
            colorValue.focus();
            return;
        }
        closeColorPicker(true);
    });

    function open(trigger = document.activeElement) {
        const chat = currentChat();
        if (returningFromRoom || preview || !chat || dialog.open) return Boolean(chat && dialog.open);
        const type = currentChatType;
        const key = `${type}:${chat.id}`;
        const baseline = style.normalize(chat.beautyRoomStyle, chat);
        partId = 'sent';
        selectedNode = null;
        localMode = true;
        by('[data-export-local]').checked = true;
        by('[data-export-css]').checked = true;
        actionButton('original').textContent = type === 'group' ? '清除当前群聊美化' : '清除当前角色美化';
        actionButton('targets').hidden = type !== 'private';
        session = storedDrafts.get(key) || { key, type, id: chat.id, draft: structuredClone(baseline), selected: -1, mode: style.isNight() ? 'dark' : 'light', useOriginal: !chat.beautyRoomStyle, undo: [] };
        const retiredDecoration = removeBuiltInButterfly(session.draft);
        if (retiredDecoration) session.selected = -1;
        session.redo ||= [];
        session.savedLocal = readDevice(key);
        session.local ||= structuredClone(session.savedLocal);
        session.baseline = baseline;
        session.baselineOriginal = !chat.beautyRoomStyle;
        session.trigger = trigger;
        const css = cssSettings(chat, type);
        if (!session.css || !hasCssChanges()) session.css = { ...css.draft };
        session.savedCss = css.saved;
        baselines.clear();
        renderPresets();
        renderSource();
        announce(retiredDecoration ? '已从预览移除内置装饰，点「应用到当前聊天」后生效。' : '');
        mountPreview();
        activeTool = null;
        toolScroll.clear();
        selectTool('welcome');
        dialog.showModal();
        setPanelOpen(true);
        actionButton('continue-work').focus({preventScroll:true});
        placeFloating();
        refreshPreview();
        area.scrollTo({ top: preview.wasActive ? preview.chatScroll : area.scrollHeight, behavior: 'instant' });
        rememberBackEntry();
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
    }

    function layerMaps(mode) {
        const theme = session.draft[mode];
        return [theme.parts, theme.layout, session.local[mode]];
    }
    // Keep the indexed CSS rules and device adjustments attached to the same image.
    function reorderLayers(indices) {
        const old = variant().layers;
        variant().layers = indices.map(i => old[i]);
        for (const map of layerMaps(session.mode)) {
            const saved = old.map((_, i) => map['layer' + i]);
            for (let i = 0; i < old.length; i++) delete map['layer' + i];
            indices.forEach((from, i) => { if (saved[from]) map['layer' + i] = saved[from]; });
        }
    }
    function moveLayer(delta) {
        const index = session.selected;
        const next = index + delta;
        if (!selectedLayer() || !variant().layers[next]) return;
        edit(() => {
            const order = variant().layers.map((_, i) => i);
            [order[index], order[next]] = [next, index];
            reorderLayers(order);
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
        if (group === 'theme') {
            if (key === 'opacity') {
                const shown = displayedConfig();
                for (const id of ['sent','received']) {
                    if (config.parts[id]?.['background-color']) {
                        delete config.parts[id]['background-color'];
                        if (!Object.keys(config.parts[id]).length) delete config.parts[id];
                    }
                }
                setTuned(config, ['sent','received',key], shown);
            } else setTuned(config, [key]);
            resetShapeOverrides(config, [key], false);
        }
        const target = fieldTarget(input);
        target[key] = Number(input.value);
        if (group === 'layer') {
            const node = stage.querySelector(`.obr-layer[data-obr-index="${session.selected}"]`);
            if (target.anchor) scheduleFollow();
            else if (node) place(node, target);
        } else renderStage();
        renderContrast();
        renderFilters();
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
        if (input.dataset.obrLayerField && selectedLayer()) {
            const key = input.dataset.obrLayerField;
            edit(() => {
                const layer = selectedLayer();
                if (key === 'anchor' && !layer.anchor && input.value && layer.x === 50 && layer.y === 46) {
                    Object.assign(layer,{x:96, y:5, size:['avatar','myAvatar'].includes(input.value) ? 38 : 18,plane:'front'});
                }
                layer[key] = input.value;
            });
            if (key === 'anchor' && input.value) announce(actionButton('move-layer').disabled
                ? '画面中暂时没有该部件，可在场景预览中查看。' : '位置和大小按所选部件的百分比调整。');
        }
    });

    function selectTool(tool) {
        if (tool === 'start') tool = 'welcome';
        if (tool === 'welcome') actionButton('continue-work').textContent = hasChanges() ? '继续上次草稿' : '继续编辑当前美化';
        closeColorPicker(false, false);
        if (trial) finishTrial(false, false);
        setDragMode('');
        typing = editingField = null;
        if (activeTool) toolScroll.set(activeTool, editing.scrollTop);
        announce('');
        activeTool = tool;
        dialog.dataset.tool = tool;
        const detailMode = ['inspect','text','move'].includes(tool);
        if (tool === 'text' && !['label','text'].includes(targets[partId][2])) partId = 'sentText';
        for (const section of dialog.querySelectorAll('[data-obr-tool-panel]')) section.hidden = section.dataset.obrToolPanel !== tool && !(detailMode && section.dataset.obrToolPanel === 'detail');
        for (const button of toolTabs.children) button.setAttribute('aria-expanded', String(button.dataset.obrTool === tool));
        toolTabs.hidden = !!tool;
        by('.obr-current').hidden = !tool || tool === 'welcome';
        by('.obr-current strong').textContent = tool === 'sample' ? '图片取色' : by('[data-obr-tool="' + tool + '"]')?.textContent || '';
        if (tool === 'filters' || tool === 'sample') startTrial();
        if (tool === 'move') preview.beforeMove = snapshot();
        if (!tool && preview.autoPlaced) {
            preview.floating.panel = preview.userPlacement;
            preview.autoPlaced = false;
        }
        refreshPreview();
        editing.scrollTop = toolScroll.get(tool) || 0;
        placeFloating();
    }

    function floatingBounds(kind, requested) {
        const { clientWidth: width, clientHeight: height } = floatingSpace;
        const ball = kind === 'orb';
        const w = ball ? orb.offsetWidth : style.clamp(requested?.w ?? Math.min(424, Math.max(300, width - 44)), Math.min(280, width), width);
        const h = ball ? orb.offsetHeight : style.clamp(requested?.h ?? Math.min(525, height * .64), Math.min(250, height), height);
        const x = requested?.x ?? (ball ? width - w - 8 : (width - w) / 2);
        const y = requested?.y ?? (ball ? height - h - 65 : height - Math.min(h, floatingPanel.offsetHeight || h) - 12);
        return { x: style.clamp(x, 0, Math.max(0, width - w)), y: style.clamp(y, 0, Math.max(0, height - h)), w, h };
    }

    function placeFloating() {
        if (!preview || !dialog.open) return;
        const kind = floatingPanel.hidden ? 'orb' : 'panel';
        const target = kind === 'orb' ? orb : floatingPanel;
        const { x, y, w, h } = floatingBounds(kind, preview.floating[kind]);
        target.style.left = `${x}px`;
        target.style.top = `${y}px`;
        if (kind === 'panel') {
            target.style.width = `${w}px`;
            target.style.maxHeight = h + 'px';
            target.style.height = 'auto';
        }
    }

    function setPanelOpen(open) {
        if (!preview || open === !floatingPanel.hidden) return;
        stopFloatingGesture();
        const colorBody = colorEditor.querySelector('.obr-color-body');
        if (!open) {
            preview.toolPosition = { editing: editing.scrollTop, color: colorBody.scrollTop };
            setDragMode('');
        }
        floatingPanel.hidden = !open;
        orb.hidden = open;
        orb.setAttribute('aria-expanded', String(open));
        placeFloating();
        if (open) {
            editing.scrollTop = preview.toolPosition?.editing ?? 0;
            colorBody.scrollTop = preview.toolPosition?.color ?? 0;
            const focus = preview.panelFocus;
            (focus?.getClientRects().length && !focus.disabled ? focus : colorEdit ? colorBoard : moveTitle).focus({ preventScroll: true });
        } else orb.focus({ preventScroll: true });
    }

    let floatingGesture;

    function stopFloatingGesture() {
        if (!floatingGesture) return;
        const { handle, id, target } = floatingGesture;
        if (floatingGesture.moved && target === orb && preview) {
            const pos = preview.floating.orb;
            pos.x = pos.x < (floatingSpace.clientWidth - pos.w) / 2 ? 0 : floatingSpace.clientWidth - pos.w;
            placeFloating();
        }
        floatingGesture = null;
        target.removeAttribute('data-obr-manipulating');
        if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    }

    function updateFloating(kind, start, dx, dy) {
        const destination = kind === 'orb' ? 'orb' : 'panel';
        const requested = kind === 'resize'
            ? { ...start, w: start.w + dx, h: start.h + dy }
            : { ...start, x: start.x + dx, y: start.y + dy };
        if (destination === 'panel') preview.autoPlaced = false;
        preview.floating[destination] = floatingBounds(destination, requested);
        placeFloating();
    }

    function bindFloatingGesture(handle, keyboard, kind, target) {
        const bounds = () => ({
            x: target.offsetLeft, y: target.offsetTop,
            w: target.offsetWidth, h: target.offsetHeight
        });
        handle.addEventListener('pointerdown', event => {
            if (!preview || session.busy || floatingGesture || !event.isPrimary || event.button !== 0) return;
            if (kind === 'panel' && event.target.closest('button') && !moveTitle.contains(event.target)) return;
            if (kind === 'orb') preview.skipOrbClick = false;
            floatingGesture = { id: event.pointerId, handle, target, start: bounds(), x: event.clientX, y: event.clientY, moved: false };
            handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', event => {
            if (floatingGesture?.id !== event.pointerId || floatingGesture.handle !== handle) return;
            const drag = floatingGesture;
            const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) < 5) return;
            drag.moved = true;
            target.setAttribute('data-obr-manipulating', '');
            if (kind === 'orb') preview.skipOrbClick = true;
            updateFloating(kind, drag.start, dx, dy);
        });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            handle.addEventListener(type, event => {
                if (floatingGesture?.id === event.pointerId && floatingGesture.handle === handle) stopFloatingGesture();
            });
        }
        keyboard.addEventListener('keydown', event => {
            const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const step = steps[event.key];
            if (!preview || session.busy || !step) return;
            event.preventDefault();
            const distance = event.shiftKey ? 32 : 12;
            updateFloating(kind, bounds(), step[0] * distance, step[1] * distance);
        });
    }

    bindFloatingGesture(orb, orb, 'orb', orb);
    bindFloatingGesture(by('[data-obr-move-header]'), moveTitle, 'panel', floatingPanel);
    const resizeHandle = by('[data-obr-resize-panel]');
    bindFloatingGesture(resizeHandle, resizeHandle, 'resize', floatingPanel);
    orb.addEventListener('click', event => {
        if (!preview?.skipOrbClick || !event.detail) return;
        event.stopImmediatePropagation();
        event.preventDefault();
    });
    floatingPanel.addEventListener('focusin', event => {
        if (preview && !['toggle-tools', 'close'].includes(event.target.dataset.obrAction)) preview.panelFocus = event.target;
    });

    function setDragMode(position) {
        if (preview.position === position) return;
        if (gesture && stage.hasPointerCapture(gesture.id)) stage.releasePointerCapture(gesture.id);
        gesture = null;
        delete stage.dataset.dragging;
        preview.position = position;
        scene.dataset.obrPreviewing = position || 'chat';
        for (const [kind, label] of [['wallpaper', '拖动壁纸'], ['layer', '拖动装饰']]) {
            const button = actionButton('move-' + kind);
            button.setAttribute('aria-pressed', String(position === kind));
            button.textContent = position === kind ? '完成拖动' : label;
        }
    }

    function mountPreview() {
        const parent = scene.parentNode;
        const next = scene.nextSibling;
        const origin = document.querySelector('.screen.active');
        const wasActive = scene.classList.contains('active');
        const chatScroll = area.scrollTop;
        const { value, selectionStart, selectionEnd, selectionDirection } = input;
        const events = new AbortController();
        const theme = previewTheme();
        scene.dataset.obrPreviewing = 'chat';
        const restoreCss = previewChatCss();
        const back = scene.querySelector('#chat-room-header-default .back-btn');

        // Mount the real chat in the modal so both the chat and tools remain interactive.
        if (dialog.parentNode !== parent) parent.append(dialog);
        chatPane.append(scene);
        scene.dataset.obrPreviewing = 'chat';
        const controls = scene.querySelectorAll('iframe,video,audio');
        const tabs = new Map();
        for (const node of scene.querySelectorAll('a[href],button,input,textarea,select,[tabindex],[contenteditable]')) {
            if (node === input || node === area) continue;
            tabs.set(node,node.getAttribute('tabindex'));
            node.tabIndex = -1;
        }
        const inert = [...controls].filter(node => !node.inert && node !== input && node !== back
            && !node.classList.contains('obr-layer') && node !== area);
        for (const node of inert) node.inert = true;
        const screenObserver = new MutationObserver(() => {
            if (!origin.classList.contains('active')) closeRoom('navigation');
        });
        if (origin) screenObserver.observe(origin, { attributes: true, attributeFilter: ['class'] });
        floatingPanel.hidden = true;
        orb.hidden = false;
        orb.setAttribute('aria-expanded', 'false');
        const layoutObserver = new ResizeObserver(() => {
            if (preview?.screenWidth) scalePreview(preview.screenWidth);
            placeFloating();
        });
        layoutObserver.observe(floatingSpace);
        layoutObserver.observe(floatingPanel);
        preview = { parent, next, wasActive, chatScroll, theme, restoreCss, inert, tabs, events, screenObserver, layoutObserver,
            value, selectionStart, selectionEnd, selectionDirection, position: '', floating: {} };

        // Native scrolling and text entry still work, while the preview blocks chat actions.
        const capture = { capture: true, signal: events.signal };
        for (const type of ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'click', 'contextmenu', 'input', 'keypress']) {
            scene.addEventListener(type, event => {
                const target = event.target;
                if (samplingScreen && colorEdit && type === 'click') pickChatColor(event);
                if (scene.hasAttribute('data-choosing') && !colorEdit && !session.busy) {
                    if ((type === 'click' && activeTool !== 'move') || (type === 'pointerdown' && activeTool === 'move')) selectFromChat(event);
                    event.stopPropagation();
                    if (['mousedown','click','contextmenu','keypress'].includes(type)) event.preventDefault();
                    return;
                }
                if (colorEdit || trial || session.busy) {
                    if (['mousedown','click','contextmenu','keypress'].includes(type)) event.preventDefault();
                    event.stopPropagation();
                    return;
                }
                if (type === 'pointerdown' && preview.position && stage.contains(target)) startDrag(event);
                if (type === 'click' && back?.contains(target)) {
                    event.stopPropagation();
                    event.preventDefault();
                    closeTopLayer();
                    return;
                }
                if (!preview.position && (target.closest('.obr-layer') || type === 'click' && (target === area || target === stage))) return;
                if (target === input && type !== 'input' && type !== 'keypress') return;
                event.stopPropagation();
                if (type === 'click' || type === 'contextmenu' || type === 'keypress' && event.key === 'Enter') event.preventDefault();
            }, capture);
        }
        for (const [type, handle] of Object.entries({ pointermove: moveDrag,
            pointerup: finishDrag, pointercancel: finishDrag, lostpointercapture: finishDrag })) {
            stage.addEventListener(type, handle, { signal: events.signal });
        }
        const viewport = window.visualViewport;
        if (viewport) {
            const sync = () => {
                if (viewport.scale !== 1) return;
                dialog.style.setProperty('--obr-viewport-height', `${viewport.height}px`);
                dialog.style.setProperty('--obr-viewport-top', `${viewport.offsetTop}px`);
            };
            viewport.addEventListener('resize', sync, { signal: events.signal });
            viewport.addEventListener('scroll', sync, { signal: events.signal });
            sync();
        }
    }

    function unmountPreview(navigation) {
        if (!preview) return;
        const view = preview;
        if (examples.isConnected) setExamples([]);
        exampleSheet.remove();
        scene.removeAttribute('data-obr-sized');
        for (const k of ['width','height','scale']) scene.style.removeProperty('--obr-mock-' + k);
        clearSelection();
        partGesture = null;
        comparing = false;
        stopFloatingGesture();
        setDragMode('');
        preview = null;
        view.events.abort();
        view.screenObserver.disconnect();
        view.layoutObserver.disconnect();
        for (const node of view.inert) node.inert = false;
        for (const [node,value] of view.tabs) {
            if (value === null) node.removeAttribute('tabindex');
            else node.setAttribute('tabindex', value);
        }

        const chat = currentChat();
        const sameChat = currentChatType === session.type && chat?.id === session.id;
        if (sameChat) {
            input.blur();
            input.value = view.value;
            input.setSelectionRange(view.selectionStart, view.selectionEnd, view.selectionDirection);
        }
        view.parent.insertBefore(scene, view.next?.parentNode === view.parent ? view.next : null);
        if (sameChat && view.wasActive) area.scrollTo({ top: view.chatScroll, behavior: 'instant' });
        view.restoreCss(!navigation && sameChat);
        view.theme.restore();
        if (!navigation && sameChat) updateCustomBubbleStyle(chat.id, chat.customBubbleCss, chat.useCustomBubbleCss);
        delete scene.dataset.obrPreviewing;
        if (typeof applyNightMode === 'function') applyNightMode();
        renderChat(chat, currentChatType);
        dialog.style.removeProperty('--obr-viewport-height');
        dialog.style.removeProperty('--obr-viewport-top');
    }

    function closeRoom(reason = '') {
        if (!dialog.open) return;
        if (fileDialog.open) fileDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
        if (targetDialog.open) targetDialog.close();
        if (ask.open) ask.close('cancel');
        if (nameDialog.open) nameDialog.close();
        if (trial) finishTrial(false, false);
        clearSelection();
        closeColorPicker(false, false);
        unmountPreview(reason === 'navigation');
        dialog.close(reason);
    }

    function closeTopLayer(exit = false) {
        if (session?.busy) return;
        if (ask.open) { ask.close('cancel'); return; }
        if (samplingScreen) stopScreenPicker();
        else if (colorEdit) closeColorPicker();
        else if (trial) selectTool(activeTool === 'sample' ? 'filters' : '');
        else if (preview?.position) setDragMode('');
        else if (exit || floatingPanel.hidden || activeTool === 'welcome') {
            if (hasChanges()) confirmChange('退出美化室？', '更改尚未应用，草稿会保留到本次网页关闭。', () => closeRoom());
            else closeRoom();
        } else if (activeTool) selectTool('');
        else setPanelOpen(false);
    }

    function startDrag(event) {
        const positionMode = preview?.position;
        if (!positionMode || !event.isPrimary || event.button !== 0 || gesture) return;
        const wallpaper = positionMode === 'wallpaper';
        const position = wallpaper ? { ...wallFrame(variant(), sourceWallpaper) } : selectedLayer();
        if (!position) return;
        const node = position.anchor ? scene.querySelector('.obr-follow[data-follow="' + session.selected + '"] .obr-layer') : wallpaper ? stage : stage.querySelector(`.obr-layer[data-obr-index="${session.selected}"]`);
        if (!node) return;
        editingField = null;
        gesture = { node, id: event.pointerId, position, wallpaper, x: event.clientX, y: event.clientY,
            originalX: position.x, originalY: position.y, moved: false };
        stage.setPointerCapture(event.pointerId);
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
            stage.dataset.dragging = '';
            if (wallpaper) {
                variant().wallpaperFrame = position;
                if (!scene.dataset.ovoBeauty) renderStage();
            }
        }
        const bounds = (position.anchor && partNode(position.anchor) || stage).getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const rect = node.getBoundingClientRect();
        const marginX = wallpaper || position.anchor ? 0 : Math.min(50, 50 * rect.width / bounds.width);
        const marginY = wallpaper || position.anchor ? 0 : Math.min(50, 50 * rect.height / bounds.height);
        const direction = wallpaper ? -1 : 1;
        position.x = style.clamp(originalX + direction * 100 * dx / bounds.width, marginX, 100 - marginX);
        position.y = style.clamp(originalY + direction * 100 * dy / bounds.height, marginY, 100 - marginY);
        if (wallpaper) paintRoomWallpaper(scene, stage, variant(), sourceWallpaper);
        else if (position.anchor) scheduleFollow();
        else place(node, position);
    }

    function finishDrag(event) {
        if (gesture?.id !== event.pointerId) return;
        delete stage.dataset.dragging;
        gesture = null;
        renderControls();
    }

    function readImage(imageUrl, forColors = false) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            if (forColors && /^https?:/i.test(imageUrl)) image.crossOrigin = 'anonymous';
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
        const dark = session.mode === 'dark';
        const src = style.url(source) || style.wallpaper(source);
        if (!src) throw new Error('当前没有可取色的素材。');
        const image = await readImage(src, true);
        const board = document.createElement('canvas');
        board.width = 40;
        board.height = 40;
        const context = board.getContext('2d');
        context.drawImage(image, 0, 0, 40, 40);
        const samples = [];
        const palette = style.colorsFromPixels(context.getImageData(0, 0, 40, 40).data, dark, samples);
        return { image, samples, palette };
    }

    async function busy(operation) {
        if (!session || session.busy) return;
        const current = session;
        current.busy = true;
        updateApplyButton();
        dialog.setAttribute('aria-busy', 'true');
        try { await operation(current); }
        catch (error) { if (current === session) announce(error?.message || '美化室操作未完成。'); }
        finally {
            current.busy = false;
            if (session === current) {
                dialog.removeAttribute('aria-busy');
                updateApplyButton();
            }
        }
    }

    function useImage(purpose, image, name) {
        if (purpose === 'wallpaper') edit(() => {
            variant().wallpaper = image;
            variant().followWallpaper = false;
            variant().wallpaperFrame = null;
        });
        if (purpose === 'decoration') addLayer(image, name);
        if (purpose === 'palette') return usePalette(image);
    }

    async function usePalette(image) {
        const current = session;
        const result = await pickColors(image);
        if (session !== current) return;
        selectTool('sample');
        sample = result;
        const ratio = Math.min(1, 4096 / Math.max(result.image.naturalWidth, result.image.naturalHeight));
        pixels.width = Math.max(1, Math.round(result.image.naturalWidth * ratio));
        pixels.height = Math.max(1, Math.round(result.image.naturalHeight * ratio));
        pixels.getContext('2d', { willReadFrequently: true }).drawImage(result.image, 0, 0, pixels.width, pixels.height);
        const options = by('[data-destinations]');
        options.replaceChildren();
        for (const [key, name] of Object.entries(colorLabels)) {
            const label = element('label');
            const item = element('input');
            item.type = 'checkbox';
            item.value = key;
            label.append(item, name);
            options.append(label);
        }
        by('[data-samples]').replaceChildren(...result.samples.map(hex => swatch(hex, () => selectSample(hex))));
        selectSample(result.samples[0]);
        editing.scrollTop = 0;
        announce('点按图片或色块，勾选部位后预览。');
    }

    const imageFile = by('[data-obr-image-file]');
    imageFile.addEventListener('change', () => {
        const file = imageFile.files[0];
        imageFile.value = '';
        if (file) void busy(async current => {
            const image = filePurpose === 'palette' ? URL.createObjectURL(file) : await localImage(file);
            try {
                if (session === current) await useImage(filePurpose, image, file.name.replace(/\.[^.]+$/, ''));
            } finally { if (image.startsWith('blob:')) URL.revokeObjectURL(image); }
        });
    });

    const importFile = by('[data-obr-import-file]');
    importFile.addEventListener('change', () => {
        const file = importFile.files[0];
        importFile.value = '';
        if (!file) return;
        void busy(async current => {
            if (file.size > style.maxPackage) throw new Error('这份方案太大，无法读取。');
            let data;
            try { data = JSON.parse(await file.text()); }
            catch (_) { throw new Error('无法读出美化室方案。'); }
            if (data?.format !== 'ovo-beauty-room' || data.version !== 1 ||
                !['light', 'dark'].every(mode => data.theme?.[mode] && typeof data.theme[mode] === 'object' && !Array.isArray(data.theme[mode]))) {
                throw new Error('请选择从美化室导出的方案文件。');
            }
            if (session !== current) return;
            const hasCode = typeof data.css?.text === 'string' && data.css.text.trim();
            const offerImport = () => {
                // 文件不带样式代码时，不把当前聊天自己的代码夹带进作品。
                const preset = { theme: style.normalize(data.theme, currentChat()) };
                removeBuiltInButterfly(preset.theme);
                if (hasCode) preset.css = { text: data.css.text, enabled: !!data.css.enabled };
                openBeautyPresetDialog({
                    trigger: actionButton('import'), key: 'beautyRoomPresets', preset,
                    destination: '我的作品', refresh: renderPresets, notify: announce, modeKind: 'work',
                    isCurrent: () => session === current && dialog.open && currentChatType === current.type && currentChat()?.id === current.id,
                    preview(mode) {
                        loadWork(preset, mode);
                        announce('方案已放入预览，点「应用」后生效。');
                    },
                    async apply(name, mode) {
                        const before = snapshot();
                        const undo = session.undo.slice();
                        const redo = session.redo;
                        try {
                            loadWork(preset, mode);
                            await applyDraft();
                        } catch (error) {
                            if (session === current) {
                                Object.assign(session, before, { undo, redo });
                                updateCodePreview();
                                refreshPreview();
                            }
                            throw error;
                        }
                    }
                });
            };
            if (hasCode) {
                confirmChange('导入含样式代码的方案？', '原始代码可能加载外部图片或影响整个页面，请只导入信任的方案。取消会保留现有草稿。', offerImport);
            } else offerImport();
        });
    });

    function overlayMode(config, incoming, local) {
        // 默认值不代表做过调整，仅合并作品明确指定的项目。
        for (const key of incoming.tuned) {
            removeColorOverride(config, key);
            config[key] = incoming[key];
        }
        resetShapeOverrides(config, incoming.tuned, false);
        config.tuned = [...new Set([...config.tuned, ...incoming.tuned])];
        if (incoming.studio) config.studio = incoming.studio;
        if (incoming.filter.mode !== 'none') config.filter = incoming.filter;
        if (incoming.wallpaper || incoming.followWallpaper) {
            followChatWallpaper(config, local);
            config.wallpaper = incoming.wallpaper;
            config.followWallpaper = incoming.followWallpaper;
        }
        if (incoming.wallpaperFrame) config.wallpaperFrame = incoming.wallpaperFrame;
        if (incoming.layers.length) {
            config.layers = incoming.layers;
            for (const map of [config.parts, config.layout, local]) {
                for (const id of Object.keys(map)) if (id.startsWith('layer')) delete map[id];
            }
        }
        for (const [id, fields] of Object.entries(incoming.parts)) config.parts[id] = { ...config.parts[id], ...fields };
        for (const [id, entry] of Object.entries(incoming.layout)) {
            config.layout[id] = entry;
            delete local[id];
        }
    }
    function loadWork(preset, mode) {
        const theme = style.normalize(preset.theme, currentChat());
        removeBuiltInButterfly(theme);
        edit(() => {
            if (mode === 'overlay') {
                for (const key of modes) overlayMode(session.draft[key], theme[key], session.local[key]);
            } else {
                session.draft = theme;
                session.local = { light: {}, dark: {} };
            }
            if (preset.css?.text?.trim() && (preset.css.enabled || mode !== 'overlay')) session.css = { ...preset.css };
            else if (mode !== 'overlay') session.css = { text: session.savedCss.text, enabled: false };
            session.selected = -1;
            updateCodePreview();
        });
    }

    function mixPreset(index, trigger) {
        const preset = presets()[index];
        if (!preset) return;
        const part = by('[data-obr-mix-part]').value;
        if (part === 'all') {
            const current = session;
            return openBeautyPresetDialog({
                trigger, preset, chooseOnly: true, modeKind: 'work',
                isCurrent: () => session === current && dialog.open && currentChat()?.id === current.id && currentChatType === current.type,
                apply(name, mode) {
                    loadWork(preset, mode);
                    announce('正在预览「' + name + '」，应用后生效。');
                }
            });
        }
        const theme = style.normalize(preset.theme, currentChat());
        removeBuiltInButterfly(theme);
        const parts = {
            wallpaper: ['wallpaper', 'wallpaperFrame', 'followWallpaper', 'background'], bubbles: ['sent', 'received', 'sentText', 'receivedText', 'border', 'radius', 'stroke', 'opacity'],
            header: ['header', 'headerText'], composer: ['composer', 'composerText'], layers: ['layers']
        };
        edit(() => {
            const config = variant();
            const piece = theme[session.mode];
            for (const key of parts[part]) config[key] = piece[key];
            const ids = { wallpaper: ['wallpaper','background'], bubbles: ['sent','received','sentText','receivedText'],
                header: ['header','title','portrait','status','back','peek','settings'], composer: ['bar','composer','more','sticker','reply','send'] };
            for (const id of Object.keys(targets)) {
                if (!(part === 'layers' ? id.startsWith('layer') : ids[part].includes(baseId(id)))) continue;
                for (const prop of ['parts','layout']) {
                    if (piece[prop][id]) config[prop][id] = piece[prop][id];
                    else delete config[prop][id];
                }
                delete session.local[session.mode][id];
            }
            config.tuned = [...config.tuned.filter(key => !parts[part].includes(key)), ...piece.tuned.filter(key => parts[part].includes(key))];
            session.selected = -1;
        });
        announce(`已从「${preset.name}」取用所选部件。`);
    }

    function currentWork() {
        const theme = structuredClone(session.draft);
        if (by('[data-export-local]').checked) for (const mode of modes) {
            theme[mode].layout = mergedLayout(theme[mode].layout, session.local[mode]);
        }
        const css = by('[data-export-css]').checked && session.css.enabled && session.css.text.trim() ? { ...session.css } : undefined;
        return { theme, css };
    }

    // 主屏幕独立模式下，系统分享不可用时下载工具会把备用面板放在页面底层。
    // 只在本次导出期间接住这个面板，让浏览器暂停下层美化室的操作。
    async function saveRoomFile(file, filename) {
        const trigger = document.activeElement;
        const events = new AbortController();
        const options = { signal: events.signal };
        const mount = new MutationObserver(entries => {
            for (const entry of entries) for (const node of entry.addedNodes) {
                const panel = node.querySelector?.(':scope > [role="dialog"][aria-label="保存文件"]');
                if (!panel || panel.querySelector('p')?.textContent !== filename || !node.isConnected) continue;
                mount.disconnect();
                const finish = panel.querySelector('button:last-child');
                if (!finish || !dialog.open) return;
                fileDialog.append(node);
                fileDialog.addEventListener('cancel', event => {
                    event.preventDefault();
                    finish.click();
                }, options);
                node.addEventListener('click', event => { if (event.target === node) finish.click(); }, options);
                fileDialog.showModal();
                panel.querySelector('button')?.focus();
            }
        });
        mount.observe(document.body, { childList: true });
        try {
            const result = await window.OvoFileDownload.save(file, filename);
            if (result && dialog.open) announce('已发起保存，请在系统中确认文件。');
        } finally {
            mount.disconnect();
            events.abort();
            if (fileDialog.open) fileDialog.close();
            if (dialog.open) trigger?.focus({ preventScroll: true });
        }
    }

    function exportDraft() {
        const { theme, css } = currentWork();
        for (const variant of Object.values(theme)) {
            variant.wallpaper = style.url(variant.wallpaper);
            for (const layer of variant.layers) layer.image = style.url(layer.image);
        }
        const file = new Blob([JSON.stringify({ format: 'ovo-beauty-room', version: 1, theme, css })], { type: 'application/json' });
        if (file.size > style.maxPackage) throw new Error('这份方案超过导入大小上限，请减少图片或取消包含原始代码。');
        return saveRoomFile(file, '美化室方案.ovo-theme');
    }

    async function applyDraft() {
        if (!hasChanges()) return;
        const chat = currentChat();
        const editingSession = session;
        const { type, id } = editingSession;
        if (currentChatType !== type || chat?.id !== id) throw new Error('当前聊天已切换，请重新打开美化室。');
        const fields = ['beautyRoomStyle', 'customBubbleCss', 'useCustomBubbleCss'];
        const previous = new Map(fields.filter(key => Object.hasOwn(chat, key)).map(key => [key, chat[key]]));
        const updateCss = hasCssChanges();
        const keepOriginal = session.useOriginal || (session.baselineOriginal && matchesSettings(session.draft, session.baseline));
        const next = keepOriginal ? null : style.normalize(session.draft, chat);
        if (next) chat.beautyRoomStyle = next;
        else delete chat.beautyRoomStyle;
        if (updateCss) {
            chat.customBubbleCss = session.css.text;
            chat.useCustomBubbleCss = session.css.enabled;
        }
        const layoutChanged = !matchesSettings(session.local, session.savedLocal);
        try {
            await withLayouts(layoutChanged ? [[session.key, session.local]] : [], async () => {
                const saved = await (type === 'group' ? saveGroup(id) : saveCharacter(id));
                if (!saved) throw new Error('保存失败，当前聊天样式没有更新。');
            });
        } catch (error) {
            for (const key of fields) {
                if (previous.has(key)) chat[key] = previous.get(key);
                else delete chat[key];
            }
            throw error;
        }
        syncApplied(editingSession, chat, updateCss);
    }

    function syncApplied(editingSession, chat, updateCss) {
        const { type, id } = editingSession;
        const next = chat.beautyRoomStyle;
        editingSession.baseline = style.normalize(next, chat);
        editingSession.baselineOriginal = !next;
        if (session === editingSession && activeTool === 'move') preview.beforeMove = snapshot();
        editingSession.savedCss = { ...editingSession.css };
        editingSession.savedLocal = structuredClone(editingSession.local);
        if (session !== editingSession) return;
        session.draft = structuredClone(session.baseline);
        session.useOriginal = !next;
        renderSource();
        refreshPreview();
        if (currentChatType === type && currentChat()?.id === id) {
            if (updateCss) {
                const { textarea, toggle } = cssSettings(chat, type);
                if (toggle) toggle.checked = chat.useCustomBubbleCss;
                if (textarea) {
                    textarea.value = chat.customBubbleCss || '';
                    textarea.disabled = !chat.useCustomBubbleCss;
                    textarea.dispatchEvent(new Event('input'));
                }
            }
        }
        announce('已应用到当前聊天。');
    }

    async function applyToCharacters(current, ids, work) {
        const valid = () => session === current && dialog.open && currentChatType === 'private' && currentChat()?.id === current.id;
        if (typeof saveDataPromise !== 'undefined' && saveDataPromise) await saveDataPromise;
        if (!valid() || window.OvoRescue?.locked) throw new Error('当前无法保存，请重新打开美化室。');
        const selected = db.characters.filter(chat => ids.has(chat.id));
        if (!selected.length || selected.length !== ids.size) throw new Error('角色名单已变化，请重新选择。');
        const updates = selected.map(chat => {
            const fields = { beautyRoomStyle: style.normalize(work.theme, chat), useCustomBubbleCss: !!work.css };
            if (work.css) fields.customBubbleCss = work.css.text;
            return { chat, fields, key: 'private:' + chat.id };
        });
        // 只更新美化字段。整批写入成功后再同步内存，任一角色写入失败则整批回退。
        const table = dexieDB.characters;
        await withLayouts(updates.map(({ key }) => [key, null]), () =>
            dexieDB.transaction('rw', table, async () => {
                for (const { chat, fields } of updates) {
                    if (!valid() || !await table.update(chat.id, fields)) throw new Error('角色已变更，请重试。');
                }
            })
        );
        for (const { chat, fields, key } of updates) {
            Object.assign(chat, fields);
            storedDrafts.delete(key);
        }
        if (ids.has(current.id) && valid()) {
            const chat = currentChat();
            current.local = { light: {}, dark: {} };
            current.css = { text: chat.customBubbleCss || '', enabled: !!chat.useCustomBubbleCss };
            updateCodePreview();
            syncApplied(current, chat, true);
        }
    }

    function openTargets(trigger) {
        if (session.type !== 'private' || targetDialog.open) return;
        const current = session;
        const work = currentWork();
        const form = targetDialog.querySelector('form');
        const list = form.querySelector('[data-obr-list]');
        const search = form.querySelector('[type=search]');
        const all = form.querySelector('[data-obr-all]');
        const submit = form.querySelector('[type=submit]');
        const error = form.querySelector('.obr-target-error');
        const selected = new Set();
        const rows = [];
        const events = new AbortController();
        const options = { signal: events.signal };
        form.querySelector('.obr-target-hint').textContent = '将替换所选角色的美化室调整、草稿和位置。' +
            (work.css ? '同时替换并启用样式代码。' : '原有代码将停用，保留原文。') + '普通背景和已存作品不变。';
        search.value = error.textContent = '';
        list.replaceChildren();
        const update = () => {
            const count = selected.size;
            all.checked = count > 0 && count === rows.length;
            all.indeterminate = count > 0 && !all.checked;
            submit.disabled = !count;
            submit.textContent = count ? '应用到 ' + count + ' 个角色' : '应用到所选角色';
            form.querySelector('.obr-target-all span').textContent = count + ' / ' + rows.length;
        };
        for (const chat of db.characters) {
            const name = chat.remarkName || chat.realName || chat.name || '未命名角色';
            const label = element('label');
            const box = element('input');
            box.type = 'checkbox';
            label.append(box, element('span', '', name + (chat.id === current.id ? '（当前）' : '')));
            list.append(label);
            rows.push({ id: chat.id, label, box, text: [name, chat.realName, chat.name].join(' ').toLocaleLowerCase() });
            box.onchange = () => {
                if (box.checked) selected.add(chat.id);
                else selected.delete(chat.id);
                update();
            };
        }
        update();
        const empty = element('p', 'obr-hint', '没有找到匹配的角色');
        list.append(empty);
        empty.hidden = !!rows.length;
        search.oninput = () => {
            const query = search.value.trim().toLocaleLowerCase();
            for (const row of rows) row.label.hidden = !row.text.includes(query);
            empty.hidden = rows.some(row => !row.label.hidden);
        };
        search.onkeydown = event => { if (event.key === 'Enter') event.preventDefault(); };
        all.onchange = () => {
            selected.clear();
            for (const row of rows) {
                row.box.checked = all.checked;
                if (all.checked) selected.add(row.id);
            }
            update();
        };
        const cancel = () => { if (!current.busy) targetDialog.close(); };
        form.querySelector('[type=button]').onclick = cancel;
        targetDialog.addEventListener('cancel', event => { if (current.busy) event.preventDefault(); }, options);
        let outside = false;
        targetDialog.onpointerdown = event => { outside = event.target === targetDialog; };
        targetDialog.onclick = event => { if (outside && event.target === targetDialog) cancel(); };
        form.onsubmit = event => {
            event.preventDefault();
            if (!selected.size || current.busy) return;
            const ids = new Set(selected);
            error.textContent = '';
            form.inert = true;
            void busy(async () => {
                try {
                    await applyToCharacters(current, ids, work);
                    if (session === current) {
                        targetDialog.close();
                        announce('已应用到 ' + ids.size + ' 个角色。');
                    }
                } catch (e) {
                    console.error('应用美化作品失败', e);
                    error.textContent = '保存失败，请检查存储空间或重新选择角色后重试。';
                    error.scrollIntoView({ block: 'nearest' });
                } finally { form.inert = false; }
            });
        };
        targetDialog.addEventListener('close', () => {
            events.abort();
            list.replaceChildren();
            form.onsubmit = search.oninput = all.onchange = targetDialog.onclick = targetDialog.onpointerdown = null;
            form.querySelector('[type=button]').onclick = null;
            if (dialog.open && session === current) trigger.focus({ preventScroll: true });
        }, { once: true });
        targetDialog.showModal();
        form.querySelector('.settings-dialog-body').scrollTop = 0;
    }

    function showLegacy() {
        const isGroup = session.type === 'group';
        const chatSettings = document.getElementById(isGroup ? 'group-settings-screen' : 'chat-settings-screen');
        closeRoom('legacy');
        if (!chatSettings.classList.contains('active')) document.getElementById('chat-settings-btn')?.click();
        if (!isGroup) chatSettings.querySelector('[data-tab="setting-tab-style"]')?.click();
        const css = cssSettings(currentChat(), session.type);
        const target = css.draft.enabled ? css.textarea : document.getElementById(isGroup ? 'setting-group-use-custom-css' : 'setting-use-custom-css');
        target?.scrollIntoView({ block: 'center' });
        target?.focus({ preventScroll: true });
    }

    function restoreBaseline() {
        remember();
        session.css = { ...session.savedCss };
        session.local = structuredClone(session.savedLocal);
        updateCodePreview();
        session.draft = structuredClone(session.baseline);
        removeBuiltInButterfly(session.draft);
        session.useOriginal = session.baselineOriginal;
        session.selected = -1;
        refreshPreview();
        announce('已恢复到当前聊天保存的样式。');
    }

    const actions = {
        'close-welcome': () => closeTopLayer(true),
        'continue-work': () => selectTool(''),
        'new-work': () => newWork(),
        'from-code': startFromCode,
        'from-preset': () => { by('[data-obr-mix-part]').value='all'; selectTool('mix'); },
        works: () => selectTool('mix'),
        'save-work': () => actions.save(),
        'copy-css': async () => {
            const value = fullCode();
            try { await navigator.clipboard.writeText(value); announce('完整代码已复制。'); }
            catch { const field=by('[data-all-css]'); field.focus(); field.select(); announce('已选中代码，请长按复制。'); }
        },
        'export-css': () => busy(() => saveRoomFile(new Blob([fullCode()],{type:'text/css;charset=utf-8'}),'美化室样式.css')),
        close: () => closeTopLayer(true),
        'open-tools': () => setPanelOpen(true),
        'toggle-tools': () => setPanelOpen(false),
        undo: () => historyStep('undo','redo'),
        redo: () => historyStep('redo','undo'),
        home: () => selectTool(''),
        inspect: () => selectTool('inspect'),
        'reset-code': () => edit(() => { session.css = { ...session.savedCss }; updateCodePreview(); }),
        'reset-part': () => resetPart(),
        'filter-reset': () => edit(() => { variant().filter = style.defaults(currentChat())[session.mode].filter; }),
        'trial-ok': () => finishTrial(true),
        'trial-cancel': () => finishTrial(false),
        auto: () => showPalette(true),
        'sample-preview': () => showPalette(false),
        copy: () => navigator.clipboard.writeText(sample.hex).then(() => announce('颜色值已复制。'), () => announce('请长按颜色值复制。')),
        star: () => storeColor('favorites', sample.hex),
        wallpaper: () => { filePurpose = 'wallpaper'; imageFile.click(); },
        'move-wallpaper': () => setDragMode(preview.position === 'wallpaper' ? '' : 'wallpaper'),
        'move-layer': () => setDragMode(preview.position === 'layer' ? '' : 'layer'),
        decoration: () => { filePurpose = 'decoration'; imageFile.click(); },
        'palette-file': () => { filePurpose = 'palette'; imageFile.click(); },
        palette: () => {
            const image = selectedLayer()?.image || variant().wallpaper || sourceWallpaper.url;
            if (image) return busy(() => usePalette(image));
            announce('当前没有壁纸或装饰，请点「选图取色」。');
        },
        'use-picked-wallpaper': () => useImage('wallpaper', session.picked),
        'use-picked-layer': () => useImage('decoration', session.picked, '聊天图片'),
        'use-picked-palette': () => busy(() => usePalette(session.picked)),
        'reset-visual': () => edit(() => {
            const config = variant(), saved = session.baseline[session.mode];
            for (const key of [...Object.keys(colorLabels), ...Object.keys(shapeLabels)]) config[key] = saved[key];
            config.tuned = [...saved.tuned];
            config.filter = { ...saved.filter };
            resetPartGroup((id, key) => !id.startsWith('layer') && id !== 'wallpaper' && !isTextProperty(key));
        }),
        'reset-text': () => edit(() => {
            resetPartGroup((id, key) => isTextProperty(key));
            for (const key of ['headerText','composerText','sentText','receivedText']) restoreField(variant(),key);
        }),
        'reset-layers': () => edit(() => {
            const saved = session.baseline[session.mode];
            for (const key of ['wallpaper','wallpaperFrame','followWallpaper','layers']) variant()[key] = structuredClone(saved[key]);
            session.selected = -1;
            resetPartGroup(id => id.startsWith('layer') || id === 'wallpaper');
            for (const [dest, src] of [[variant().layout,saved.layout],[session.local[session.mode],session.savedLocal[session.mode]]]) {
                for (const id of Object.keys(targets)) if (id.startsWith('layer') || id === 'wallpaper') {
                    if (src[id]) dest[id] = { ...src[id] };
                    else delete dest[id];
                }
            }
        }),
        'reset-colors': () => edit(() => {
            resetPartGroup((id, key) => key.includes('color') || key === 'background-image');
            const keys = Object.keys(colorLabels);
            const baseline = session.baseline[session.mode];
            for (const key of keys) variant()[key] = baseline[key];
            variant().tuned = [...variant().tuned.filter(key => !keys.includes(key)), ...baseline.tuned.filter(key => keys.includes(key))];
            variant().filter = { ...baseline.filter };
        }),
        'reset-shape': () => edit(() => {
            resetShapeOverrides(variant(), Object.keys(shapeLabels), true);
            const keys = Object.keys(shapeLabels);
            const baseline = session.baseline[session.mode];
            for (const key of keys) variant()[key] = baseline[key];
            variant().tuned = [...variant().tuned.filter(key => !keys.includes(key)), ...baseline.tuned.filter(key => keys.includes(key))];
        }),
        'reset-wallpaper': () => edit(() => {
            const baseline = session.baseline[session.mode];
            const local = session.local[session.mode];
            followChatWallpaper(variant(), local);
            for (const key of ['wallpaper', 'wallpaperFrame', 'followWallpaper']) variant()[key] = structuredClone(baseline[key]);
            for (const [dest, src] of [[variant().parts, baseline.parts], [variant().layout, baseline.layout], [local, session.savedLocal[session.mode]]]) {
                for (const [id, value] of Object.entries(src)) if (baseId(id) === 'wallpaper') dest[id] = { ...value };
            }
        }),
        'remove-wallpaper': () => {
            edit(() => followChatWallpaper(variant(), session.local[session.mode]));
            announce('已跟随聊天背景，点「应用到当前聊天」后保存。');
        },
        contrast: () => edit(() => {
            const config = displayedConfig();
            style.improveContrast(config);
            for (const key of ['sentText','receivedText','headerText','composerText']) removeColorOverride(variant(),key);
            setTuned(variant(), ['sent', 'received', 'sentText', 'receivedText', 'headerText', 'composerText', 'opacity'], config);
        }),
        'layer-copy': () => {
            const destination = session.mode === 'dark' ? 'light' : 'dark';
            if (!selectedLayer()) return;
            const layers = session.draft[destination].layers;
            if (layers.length >= style.maxLayers) { announce('另一种光线的装饰已满。'); return; }
            edit(() => {
                const id = 'layer' + layers.length;
                const origin = layerMaps(session.mode);
                layerMaps(destination).forEach((map, i) => {
                    const entry = origin[i]['layer' + session.selected];
                    if (entry) map[id] = { ...entry };
                });
                layers.push({ ...selectedLayer() });
            });
            announce('已把装饰和位置复制到另一种光线。');
        },
        'layer-delete': () => edit(() => {
            reorderLayers(variant().layers.map((_, i) => i).filter(i => i !== session.selected));
            session.selected = -1;
        }),
        'layer-back': () => moveLayer(-1),
        'layer-front': () => moveLayer(1),
        reset: () => confirmChange('清空本次更改？', '恢复上次保存的浅色、深色、代码和本机位置。不会删除已存方案。', restoreBaseline),
        original: button => confirmChange(button.textContent + '？',
            '立即清除美化室的浅色、深色调整、本机位置和当前草稿。保留聊天原有代码、普通背景和已保存的作品。', () => busy(async current => {
                const before = snapshot();
                session.draft = style.defaults(currentChat());
                session.local = { light: {}, dark: {} };
                session.css = { ...session.savedCss };
                session.selected = -1;
                session.useOriginal = true;
                try {
                    await applyDraft();
                } catch (error) {
                    if (current === session) Object.assign(current, before);
                    throw error;
                }
                storedDrafts.delete(current.key);
                if (current !== session) return;
                current.undo = [];
                current.redo = [];
                updateCodePreview();
                refreshPreview();
                announce('已清除美化室调整，保留聊天原有代码和背景。');
            })),
        targets: openTargets,
        legacy: showLegacy,
        import: () => importFile.click(),
        save: () => openBeautyPresetDialog({
            trigger: document.activeElement, key: 'beautyRoomPresets',
            preset: currentWork(),
            isCurrent: () => dialog.open && !!session,
            refresh: renderPresets, notify: announce
        }),
        export: () => busy(exportDraft),
        apply: () => busy(applyDraft)
    };

    dialog.addEventListener('pointerdown', event => { backdropPressed = event.target === dialog; });
    dialog.addEventListener('click', event => {
        if (!session || session.busy || colorEditor.contains(event.target) || ask.contains(event.target) || targetDialog.contains(event.target)) return;
        const button = event.target.closest('button');
        if (button?.dataset.obrMode) {
            if (session.mode === button.dataset.obrMode || activeTool === 'sample' || colorEdit) return;
            closeColorPicker(false, false);
            setDragMode('');
            editingField = null;
            if (trial) finishTrial(false, false);
            session.mode = button.dataset.obrMode;
            if (activeTool === 'filters') startTrial();
            session.selected = -1;
            refreshPreview();
        } else if (button?.dataset.obrTool) selectTool(button.dataset.obrTool);
        else if (button?.dataset.obrColor !== undefined) openColorPicker(button);
        else if (button?.dataset.obrSelect !== undefined) selectLayer(Number(button.dataset.obrSelect));
        else if (button?.dataset.obrPreset !== undefined) mixPreset(Number(button.dataset.obrPreset), button);
        else if (button?.dataset.obrAction) actions[button.dataset.obrAction]?.(button);
        else if (backdropPressed && event.target === dialog) {
            const bounds = dialog.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeTopLayer();
        }
        backdropPressed = false;
    });

    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeTopLayer();
    });
    dialog.addEventListener('close', () => {
        if (!session) return;
        closeColorPicker(false, false);
        unmountPreview(dialog.returnValue === 'navigation');
        if (hasChanges()) storedDrafts.set(session.key, session);
        else storedDrafts.delete(session.key);
        const trigger = dialog.returnValue ? null : session.trigger;
        dialog.returnValue = '';
        session = null;
        dialog.removeAttribute('aria-busy');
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
        if (ask.open) { ask.close('cancel'); rememberBackEntry(); }
        else if (fileDialog.open) {
            fileDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
            rememberBackEntry();
        }
        else if (targetDialog.open) {
            if (!session?.busy) targetDialog.close();
            rememberBackEntry();
        }
        else if (picker) {
            picker.dispatchEvent(new Event('cancel', { cancelable: true }));
            rememberBackEntry();
        } else if (nameDialog.open || session?.busy) {
            if (!session?.busy && !nameDialog.hasAttribute('aria-busy')) nameDialog.close();
            rememberBackEntry();
        } else if (!floatingPanel.hidden) {
            closeTopLayer();
            rememberBackEntry();
        } else {
            closeTopLayer(true);
            if (dialog.open) rememberBackEntry();
        }
    });

    function messageImage(message, wrapper) {
        const image = wrapper.querySelector('.image-bubble img');
        const part = message.parts?.find(item => item.type === 'image');
        return style.wallpaper(image?.currentSrc || image?.src || part?.data);
    }

    function openWithImage(chatId, image) {
        if (currentChat()?.id !== chatId || !open()) return;
        void busy(async current => {
            const blob = await window.OvoFileDownload.readMedia(image, 'image');
            const picked = await localImage(blob);
            if (session !== current) return;
            session.picked = picked;
            renderControls();
            selectTool('layers');
            setPanelOpen(true);
            by('[data-obr-picked]').scrollIntoView({ block: 'nearest' });
            actionButton('use-picked-wallpaper').focus({ preventScroll: true });
            announce('已带入聊天图片。');
        });
    }

    for (const id of ['open-beauty-room', 'open-group-beauty-room']) {
        document.getElementById(id)?.addEventListener('click', event => open(event.currentTarget));
    }
    document.addEventListener('ovo:appearance-change', () => {
        if (preview) queueMicrotask(() => preview?.theme.apply());
        else renderChat(currentChat(), currentChatType);
    });
    window.OvoBeautyRoom = { renderChat, messageImage, openWithImage, saveWallpaper, hasAdjustments, applyCode };
})();
