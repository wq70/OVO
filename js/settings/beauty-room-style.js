window.OvoBeautyStyle = (() => {
    const colors = ['background', 'sent', 'received', 'sentText', 'receivedText', 'header', 'headerText', 'composer', 'composerText', 'border'];
    const filterColors = ['background', 'sent', 'received', 'header', 'composer', 'border'];
    const filterDefaults = { mode: 'none', tint: '#b9a4ed', strength: 55, brightness: 0, saturation: 100, contrast: 100 };
    const filterRanges = { strength: [0, 100], brightness: [-50, 50], saturation: [0, 200], contrast: [0, 200] };
    const filterPresets = {
        warm: { tint: '#ffac71' },
        cool: { tint: '#8cb6ff' },
        soft: { brightness: 12, saturation: 60 },
        gray: { saturation: 0 }, cream: { tint: '#ffe3ad', brightness: 18, saturation: 70 }, vintage: { tint: '#cb9055', brightness: -9, saturation: 55 }
    };
    const shapes = { radius: [0, 28], stroke: [0, 4], opacity: [20, 100], avatar: [0, 50] };
    const positions = { x: [0, 100], y: [0, 100], size: [12, 75], angle: [-180, 180], opacity: [15, 100] };
    const wallpaperRanges = { x: [0, 100], y: [0, 100], scale: [100, 170] };
    const visualFields = [...colors, ...Object.keys(shapes)];
    const assets = window.OvoBeautyArt;
    const maxLayers = 6;
    const maxImage = 1200000;
    const maxPackage = (maxLayers + 1) * maxImage * 2 + 4 * 1024 * 1024;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const number = (value, limits, fallback) => typeof value === 'number' && Number.isFinite(value) ? clamp(value, ...limits) : fallback;
    const isColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    const source = value => typeof value === 'string' && (Object.hasOwn(assets, value) || (
        value.length <= maxImage && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value)
    )) ? value : '';
    const url = value => assets[source(value)] || source(value);
    const wallpaper = value => typeof value === 'string' && /^(?:https?:|data:image\/|blob:|\.\.?\/|assets\/)/i.test(value) ? value : '';
    const isNight = () => document.documentElement.dataset.ovoTheme === 'dark';
    const rgb = value => value.match(/[\da-f]{2}/gi).map(pair => parseInt(pair, 16));
    const hex = channels => '#' + channels.map(value => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')).join('');
    const mixColor = (first, second, amount) => hex(rgb(first).map((value, index) => value * (1 - amount) + rgb(second)[index] * amount));
    const grayValue = ([red, green, blue]) => red * .2126 + green * .7152 + blue * .0722;

    function toHex(value, fallback) {
        if (isColor(value)) return value;
        if (typeof value === 'string' && /^#[a-f\d]{8}$/i.test(value)) return value.slice(0,7);
        if (typeof value === 'string' && /^#[0-9a-f]{3}$/i.test(value)) return '#' + [...value.slice(1)].map(char => char.repeat(2)).join('');
        const match = /^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i.exec(value || '');
        if (match) return hex(match.slice(1).map(Number));
        const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/i.exec(value || '');
        return srgb ? hex(srgb.slice(1).map(channel => Number(channel) * 255)) : fallback;
    }

    // Keep imported adjustments limited to known chat elements and visual properties.
    const targets = {
        sent: ['自己的气泡', '.message-bubble.sent:not(.html-bubble)', 'box', 'sent'],
        received: ['对面的气泡', '.message-bubble.received:not(.html-bubble)', 'box', 'received'],
        sentText: ['自己的文字', '.message-bubble.sent:not(.html-bubble) .bubble-content', 'text', 'sentText'],
        receivedText: ['对面的文字', '.message-bubble.received:not(.html-bubble) .bubble-content', 'text', 'receivedText'],
        myAvatar: ['自己的头像', '.message-wrapper.sent .message-avatar', 'avatar'],
        avatar: ['对面的头像', '.message-wrapper.received .message-avatar', 'avatar'],
        nickname: ['群昵称', '.group-nickname', 'label'],
        time: ['时间', ':is(.message-time,.time-divider .system-notification-bubble)', 'label'],
        notice: ['系统提示', '.system-notification:not(.time-divider) .system-notification-bubble', 'label'],
        header: ['标题栏', '#chat-room-header-default', 'box', 'header'],
        title: ['顶部标题', '#chat-room-title', 'text', 'headerText'],
        portrait: ['顶部头像', '#chat-room-header-default :is(img,.avatar)', 'avatar'],
        status: ['状态按钮', '#char-status-btn', 'icon'],
        back: ['返回按钮', '#chat-room-header-default .back-btn', 'icon'],
        peek: ['偷看按钮', '#peek-btn', 'icon'],
        settings: ['设置按钮', '#chat-settings-btn', 'icon'],
        composer: ['输入框', '#message-input', 'label', 'composer'],
        bar: ['底部工具栏', '.chat-input-wrapper', 'box'],
        more: ['展开按钮', '#toggle-expansion-btn', 'icon'],
        sticker: ['表情按钮', '#sticker-toggle-btn', 'icon'],
        reply: ['回复按钮', '#get-reply-btn', 'icon'],
        send: ['发送按钮', '#send-message-btn', 'icon'],
        background: ['聊天背景', 'main.content', 'box', 'background'],
        wallpaper: ['壁纸', '.obr-wallpaper', 'image']
    };
    for (const [id, [name, selector]] of Object.entries(targets)) {
        for (const side of ['before', 'after']) {
            targets[id + '_' + side] = [name + (side === 'before' ? ' · 前装饰' : ' · 后装饰'), selector + '::' + side, 'pseudo'];
        }
    }
    for (let i = 0; i < maxLayers; i++) targets['layer' + i] = ['装饰 ' + (i + 1), '.obr-layer[data-obr-index="' + i + '"]', 'image'];
    // The preview and live chat share this catalogue. Scope is encoded in the key,
    // never in a selector supplied by an imported file.
    const cards = {
        transfer: ['转账','.transfer-card', {
            标题:'.transfer-title', 图标:'.transfer-title::before', 金额:'.transfer-amount', 备注:'.transfer-remark', 状态:'.transfer-status', 内容:'.transfer-content', 顶部色条:'::after'
        }, {待查收:':not(.received,.returned)', 已收款:'.received', 已退回:'.returned'}],
        receipt: ['商品与订单','.receipt-bubble:not(.family-card-receipt,.pay-request)', {
            抬头:'.receipt-brand', 编号:'.receipt-id', 商品:'.receipt-items', 总价:'.receipt-total-price', 底栏:'.receipt-footer', 分隔线:'.receipt-total-section'
        }],
        pay: ['代付','.receipt-bubble.pay-request',{抬头:'.receipt-brand', 商品:'.receipt-items', 总价:'.receipt-total-price', 状态:'.pay-status-text', 底栏:'.receipt-footer'}],
        family: ['亲属卡','.family-card-receipt',{标题:'.receipt-brand', 详情:'.receipt-items', 额度:'.receipt-total-price', 状态:'.family-card-status-text'}],
        gift: ['礼物','.gift-card',{图标:'.gift-card-icon', 文字:'.gift-card-text', 印章:'.gift-card-received-stamp'}, {待查收:':not(.received)', 已查收:'.received'}],
        location: ['位置','.location-card',{标题:'.location-title', 地点:'.location-place', 距离:'.location-distance', 底栏:'.location-status'}],
        music: ['音乐','.music-chat-card',{图标:'.music-chat-card-icon', 标题:'.music-chat-card-title', 封面:'.music-chat-cover', 歌名:'.music-chat-track-labels strong', 歌手:'.music-chat-track-labels small', 底栏:'.music-chat-actions'}],
        forum: ['论坛分享','.forum-share-card',{抬头:'.forum-share-header',标题:'.forum-share-title',摘要:'.forum-share-summary'}],
        file: ['文件','.ovo-file-card',{图标:'.ovo-file-badge',文件名:'.ovo-file-labels strong',说明:'.ovo-file-labels p',按钮:'.ovo-file-action'}],
        forward: ['聊天记录','.ovo-forward-card',{标题:'.ovo-forward-title',摘要:'.ovo-forward-preview',底栏:'.ovo-forward-card-foot'}],
        vote: ['投票','.ovo-poll-card',{标题:'h3',类别:'.ovo-poll-kind',状态:'.ovo-poll-status',说明:'.ovo-poll-meta',选项:'.ovo-poll-choice',进度:'.ovo-poll-progress'}],
        invite: ['群聊邀请','.role-group-invite',{头像:'.role-group-invite-avatar',标题:'.role-group-invite-title',简介:'.role-group-invite-summary',底栏:'.role-group-invite-actions'}],
        voice: ['语音','.voice-bubble',{图标:':is(.play-icon,.pause-icon)',时长:'.duration'}, {播放中:'.playing',已暂停:'.paused',未播放:':not(.playing,.paused)'}],
        photo: ['图片','.image-bubble:not(.sticker-bubble)',{图片:'img'}],
        stickerCard: ['表情包','.sticker-bubble',{图片:'img'}],
        visual: ['照片描述','.pv-card',{内容:'.pv-card-content',底栏:'.pv-card-footer'}],
        story: ['小剧场','.theater-share-card-bubble',{标题:'.theater-share-title',摘要:'.theater-share-preview',底栏:'.theater-share-footer'}],
        focus: ['专注记录','.pomodoro-record-card',{任务:'.task-name',图标:'.pomodoro-record-icon'}],
        quote: ['引用','.quoted-message',{}],
        translation: ['双语消息','.bilingual-bubble',{译文:'.translation-inner',分隔线:'.bilingual-divider'}],
        call: ['通话记录','.system-notification-bubble[title="点击查看详情"]',{箭头:'span'}],
        packet: ['红包（仅示例）','.obr-example-packet',{图标:'b',状态:'small'}, {未领取:':not(.opened)',已领取:'.opened'}],
        link: ['链接（仅示例）','.obr-example-link',{标题:'strong',网址:'small'}]
    };
    const cardInfo = new Map();
    const cardKey = (type,side='',state='',field='') => ['card',type,side,state,field].join(':');
    for (const [type,[name,root,fields,states = {}]] of Object.entries(cards)) {
        for (const side of ['', 'sent', 'received']) for (const state of ['',...Object.keys(states)]) {
            for (const field of ['', ...Object.keys(fields)]) {
                const id = cardKey(type,side,state,field);
                const sub = fields[field] || '';
                const selector = (side ? '.message-wrapper.' + side + ' ' : '') + root + (states[state] || '')
                    + (!sub || sub.startsWith('::') ? '' : ' ') + sub;
                const kind = ['头像','封面','图片','图标'].includes(field) ? 'avatar' : field ? 'label' : 'box';
                targets[id] = [[name,side === 'sent' ? '自己' : side ? '对面' : '',state,field].filter(Boolean).join(' · '),selector,kind];
                cardInfo.set(id,{ type, side, state, field });
            }
        }
    }
    const anchors = ['sent','received','myAvatar','avatar','header','composer', ...Object.keys(cards).map(type => cardKey(type))];
    const studioDefaults = { primary:'#aacfe3', secondary:'#f8fafc', accent:'#39739d', ink:'#253542', muted:'#657786',
        radius:16, stroke:1, opacity:95, shadow:8 };

    const properties = new Set(('color background-color background-image background-size background-position opacity ' +
        'border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius ' +
        'border-width border-style border-color border-top-color border-bottom-color border-left-color border-right-color ' +
        'box-shadow text-shadow font-size font-weight font-family letter-spacing line-height text-align ' +
        'width height max-width max-height backdrop-filter -webkit-backdrop-filter visibility padding margin object-fit').split(' '));
    function validProperty(key, value) {
        return properties.has(key) && typeof value === 'string' && value.length <= 512 &&
            !/[{};@\\]|url\s*\(|var\s*\(|image-set|\/\*/i.test(value) &&
            (key !== 'background-image' || /^(none|(?:linear|radial|conic)-gradient\()/i.test(value)) &&
            CSS.supports(key, value);
    }
    function cleanParts(input) {
        const out = {};
        for (const id of Object.keys(targets)) {
            const part = input?.[id];
            if (!part || typeof part !== 'object') continue;
            const pairs = Object.entries(part).filter(([key, value]) => validProperty(key, value));
            if (pairs.length) out[id] = Object.fromEntries(pairs);
        }
        return out;
    }
    const layoutLimits = { x: [-1600,1600], y: [-1600,1600], size: [10,400], angle: [-360,360], width: [1,6000] };
    function cleanLayout(input) {
        const out = {};
        for (const id of Object.keys(targets)) {
            const entry = input?.[id];
            if (!entry || typeof entry !== 'object') continue;
            const item = { x: 0, y: 0, size: 100, angle: 0, width: 390 };
            for (const [key, limits] of Object.entries(layoutLimits)) item[key] = number(entry[key], limits, item[key]);
            if (entry.locked) item.locked = true;
            out[id] = item;
        }
        return out;
    }

    function defaults(chat) {
        const theme = typeof colorThemes === 'undefined' ? null : colorThemes[chat?.theme] || colorThemes.white_pink;
        const base = {
            background: '#f4f4f4', sent: toHex(theme?.sent?.bg, '#262626'), received: toHex(theme?.received?.bg, '#ffffff'),
            sentText: toHex(theme?.sent?.text, '#ffffff'), receivedText: toHex(theme?.received?.text, '#181818'),
            header: '#ffffff', headerText: '#161616', composer: '#ffffff', composerText: '#161616', border: '#808080',
            radius: 17, stroke: 0, opacity: 100, avatar: number(chat?.avatarRadius, shapes.avatar, 50), wallpaper: '',
            clean: false, followWallpaper: false, parts: {}, layout: {}, wallpaperFrame: null, tuned: [], layers: [], filter: { ...filterDefaults }
        };
        return { light: base, dark: {
            ...base, background: '#141414', sent: '#343434', received: '#252525', sentText: '#ffffff', receivedText: '#f5f5f5',
            header: '#181818', headerText: '#ffffff', composer: '#181818', composerText: '#ffffff', border: '#888888', parts: {}, layout: {}, layers: [],
            tuned: [], filter: { ...filterDefaults }
        } };
    }

    function layer(input) {
        const image = source(input?.image);
        if (!image) return null;
        return {
            image, name: typeof input.name === 'string' ? input.name.trim().slice(0, 40) || '装饰' : '装饰',
            x: number(input.x, positions.x, 50), y: number(input.y, positions.y, 46), size: number(input.size, positions.size, 46),
            angle: number(input.angle, positions.angle, 0), opacity: number(input.opacity, positions.opacity, 100),
            anchor: anchors.includes(input.anchor) ? input.anchor : '',
            plane: input.plane === 'front' ? 'front' : 'back', effect: ['glint', 'sweep'].includes(input.effect) ? input.effect : 'none'
        };
    }

    function normalizeFilter(input) {
        const mode = input?.mode;
        const filter = { ...filterDefaults };
        if (mode === 'custom' || (typeof mode === 'string' && Object.hasOwn(filterPresets, mode))) filter.mode = mode;
        if (isColor(input?.tint)) filter.tint = input.tint.toLowerCase();
        for (const [key, limits] of Object.entries(filterRanges)) {
            filter[key] = Math.round(number(input?.[key], limits, filter[key]));
        }
        return filter;
    }

    function normalize(input, chat) {
        const base = defaults(chat);
        for (const mode of ['light', 'dark']) {
            const value = input?.[mode];
            if (!value || typeof value !== 'object') continue;
            const next = base[mode];
            for (const key of colors) if (isColor(value[key])) next[key] = value[key];
            for (const [key, limits] of Object.entries(shapes)) next[key] = number(value[key], limits, next[key]);
            next.clean = value.clean === true;
            if (value.studio) {
                next.studio = { ...studioDefaults };
                for (const [key, val] of Object.entries(studioDefaults)) {
                    const raw = value.studio[key];
                    if (typeof val === 'string' && isColor(raw)) next.studio[key] = raw;
                    if (typeof val === 'number') next.studio[key] = number(raw,[0,key === 'stroke' ? 10 : 100],val);
                }
            }
            next.parts = cleanParts(value.parts);
            next.layout = cleanLayout(value.layout);
            next.tuned = Array.isArray(value.tuned) ? visualFields.filter(key => value.tuned.includes(key)) : [...visualFields];
            next.filter = normalizeFilter(value.filter);
            next.wallpaper = source(value.wallpaper);
            next.followWallpaper = !next.wallpaper && value.followWallpaper === true;
            if (value.wallpaperFrame) next.wallpaperFrame = {
                x: number(value.wallpaperFrame.x, wallpaperRanges.x, 50),
                y: number(value.wallpaperFrame.y, wallpaperRanges.y, 50),
                scale: number(value.wallpaperFrame.scale, wallpaperRanges.scale, 100)
            };
            if (Array.isArray(value.layers)) next.layers = value.layers.slice(0, maxLayers).map(layer).filter(Boolean);
        }
        return base;
    }

    function palette(config) {
        const { mode, strength } = config.filter || filterDefaults;
        if (mode === 'none') return config;
        const custom = mode === 'custom';
        const preset = custom ? config.filter : filterPresets[mode];
        const tint = preset.tint;
        const brightness = (custom ? 0 : preset.brightness || 0) + config.filter.brightness;
        const saturation = (custom ? 100 : preset.saturation ?? 100) * config.filter.saturation / 100;
        const tintChannels = tint ? rgb(tint) : null;
        const tintGray = tintChannels ? grayValue(tintChannels) : 0;
        const tintAmount = .55 * strength / 100;
        const adjustment = custom ? 1 : strength / 100;
        const saturationFactor = 1 + (saturation / 100 - 1) * adjustment;
        const lightness = brightness / 100 * adjustment;
        const result = { ...config };
        for (const key of filterColors) {
            const channels = rgb(config[key]);
            const gray = grayValue(channels);
            result[key] = hex(channels.map((channel, index) => {
                const saturated = gray + (channel - gray) * saturationFactor;
                const color = saturated + (tintChannels ? (tintChannels[index] - tintGray) * tintAmount : 0);
                return 128 + (color + (lightness >= 0 ? 255 - color : color) * lightness - 128) * (config.filter.contrast ?? 100) / 100;
            }));
        }
        return result;
    }

    function apply(root, config) {
        const display = palette(config);
        const tuned = new Set(config.tuned);
        if (config.filter.mode !== 'none') filterColors.forEach(key => tuned.add(key));
        root.dataset.obrTuned = [...tuned].join(' ');
        for (const key of colors) root.style.setProperty(`--obr-${key.toLowerCase()}`, display[key]);
        root.style.setProperty('--obr-radius', `${config.radius}px`);
        root.style.setProperty('--obr-stroke', `${config.stroke}px`);
        root.style.setProperty('--obr-alpha', `${config.opacity}%`);
        root.style.setProperty('--obr-avatar', `${config.avatar}%`);
    }

    function luminance(color) {
        const linear = rgb(color).map(value => {
            const channel = value / 255;
            return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
        });
        return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
    }

    function contrast(foreground, background) {
        const first = luminance(foreground);
        const second = luminance(background);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
    }

    const bestText = background => contrast('#000000', background) > contrast('#ffffff', background) ? '#000000' : '#ffffff';
    const pairs = { sent: 'sentText', received: 'receivedText', header: 'headerText', composer: 'composerText' };

    function lowContrast(config) {
        const display = palette(config);
        return Object.entries(pairs).some(([background, text]) => contrast(display[text], display[background]) < 4.5);
    }

    function improveContrast(config) {
        const display = palette(config);
        config.opacity = 100;
        for (const [background, text] of Object.entries(pairs)) config[text] = bestText(display[background]);
    }

    function colorsFromPixels(data, dark, samples) {
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 100) continue;
            const channels = [data[i], data[i + 1], data[i + 2]];
            const key = channels.map(value => value >> 5).join(',');
            const bucket = buckets.get(key) || [0, 0, 0, 0];
            bucket[0]++;
            channels.forEach((value, index) => { bucket[index + 1] += value; });
            buckets.set(key, bucket);
        }
        if (!buckets.size) throw new Error('找不到可以取色的区域');
        const ranked = [...buckets.values()].sort((first, second) => second[0] - first[0]);
        if (samples) for (const bucket of ranked) {
            const color = hex(bucket.slice(1).map(value => value / bucket[0]));
            if (samples.every(old => Math.hypot(...rgb(old).map((channel, i) => channel - rgb(color)[i])) > 35)) samples.push(color);
            if (samples.length === 8) break;
        }
        const main = hex(ranked[0].slice(1).map(value => value / ranked[0][0]));
        const accent = ranked.find(bucket => contrast(main, hex(bucket.slice(1).map(value => value / bucket[0]))) > 1.7);
        const second = accent ? hex(accent.slice(1).map(value => value / accent[0])) : main;
        const base = dark ? '#080808' : '#ffffff';
        const background = mixColor(main, base, .83);
        const sent = mixColor(second, dark ? '#202020' : '#fafafa', .22);
        const received = mixColor(main, base, .67);
        return {
            background, sent, received, sentText: bestText(sent), receivedText: bestText(received),
            header: background, composer: background, headerText: bestText(background), composerText: bestText(background), border: main
        };
    }

    return { cards, cardInfo, cardKey, anchors, studioDefaults, targets, validProperty, cleanLayout, layoutLimits, palette, assets, maxLayers, maxPackage, maxImage, positions, shapes, filterRanges, filterColors, wallpaperRanges,
        clamp, toHex, source, url, wallpaper, isNight, defaults, layer, normalize, apply, bestText, lowContrast, improveContrast, colorsFromPixels };
})();
