window.OvoBeautyStyle = (() => {
    const colors = ['background', 'sent', 'received', 'sentText', 'receivedText', 'header', 'headerText', 'composer', 'composerText', 'border'];
    const filterColors = ['background', 'sent', 'received', 'header', 'composer', 'border'];
    const filterDefaults = { mode: 'none', tint: '#b9a4ed', strength: 55, brightness: 0, saturation: 100 };
    const filterRanges = { strength: [0, 100], brightness: [-50, 50], saturation: [0, 200] };
    const filterPresets = {
        warm: { tint: '#ffac71' },
        cool: { tint: '#8cb6ff' },
        soft: { brightness: 12, saturation: 60 },
        gray: { saturation: 0 }
    };
    const shapes = { radius: [0, 28], stroke: [0, 4], opacity: [20, 100], avatar: [0, 50] };
    const positions = { x: [0, 100], y: [0, 100], size: [12, 75], angle: [-180, 180], opacity: [15, 100] };
    const wallpaperRanges = { x: [0, 100], y: [0, 100], scale: [100, 170] };
    const visualFields = [...colors, ...Object.keys(shapes)];
    const assets = window.OvoBeautyArt;
    const maxLayers = 6;
    const maxImage = 1200000;
    const maxPackage = (maxLayers + 1) * maxImage * 2 + 32768;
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
        if (typeof value === 'string' && /^#[0-9a-f]{3}$/i.test(value)) return '#' + [...value.slice(1)].map(char => char.repeat(2)).join('');
        const match = /^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i.exec(value || '');
        if (match) return hex(match.slice(1).map(Number));
        const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/i.exec(value || '');
        return srgb ? hex(srgb.slice(1).map(channel => Number(channel) * 255)) : fallback;
    }

    function defaults(chat) {
        const theme = typeof colorThemes === 'undefined' ? null : colorThemes[chat?.theme] || colorThemes.white_pink;
        const base = {
            background: '#f4f4f4', sent: toHex(theme?.sent?.bg, '#262626'), received: toHex(theme?.received?.bg, '#ffffff'),
            sentText: toHex(theme?.sent?.text, '#ffffff'), receivedText: toHex(theme?.received?.text, '#181818'),
            header: '#ffffff', headerText: '#161616', composer: '#ffffff', composerText: '#161616', border: '#808080',
            radius: 17, stroke: 0, opacity: 100, avatar: number(chat?.avatarRadius, shapes.avatar, 50), wallpaper: '',
            wallpaperFrame: null, tuned: [], layers: [], filter: { ...filterDefaults }
        };
        return { light: base, dark: {
            ...base, background: '#141414', sent: '#343434', received: '#252525', sentText: '#ffffff', receivedText: '#f5f5f5',
            header: '#181818', headerText: '#ffffff', composer: '#181818', composerText: '#ffffff', border: '#888888', layers: [],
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
            next.tuned = Array.isArray(value.tuned) ? visualFields.filter(key => value.tuned.includes(key)) : [...visualFields];
            next.filter = normalizeFilter(value.filter);
            next.wallpaper = source(value.wallpaper);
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
        const { tint, brightness = 0, saturation = 100 } = custom ? config.filter : filterPresets[mode];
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
                return color + (lightness >= 0 ? 255 - color : color) * lightness;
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

    function colorsFromPixels(data, dark) {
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

    return { assets, maxLayers, maxPackage, maxImage, positions, shapes, filterRanges, filterColors, wallpaperRanges,
        clamp, toHex, source, url, wallpaper, isNight, defaults, layer, normalize, apply, lowContrast, improveContrast, colorsFromPixels };
})();
