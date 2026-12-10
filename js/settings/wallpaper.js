// Keep the existing wallpaper URLs as the source of truth for backups and presets.
function wallpaperSourceId(url) {
    let hash = 2166136261;
    for (let index = 0; index < url.length; index++) {
        hash = Math.imul(hash ^ url.charCodeAt(index), 16777619);
    }
    return `${url.length}:${hash >>> 0}`;
}

const clampWallpaperValue = (value, min, max) => Math.min(max, Math.max(min, value));

function getWallpaperAppearance(key, url) {
    const settings = db.wallpaperAppearance?.[key];
    if (!url || !settings || settings.source !== wallpaperSourceId(url)) return null;
    return {
        ratio: Number.isFinite(settings.ratio) && settings.ratio > 0 ? settings.ratio : 0,
        scale: clampWallpaperValue(Number(settings.scale) || 100, 100, 170),
        x: clampWallpaperValue(Number(settings.x) || 0, -1, 1),
        y: clampWallpaperValue(Number(settings.y) || 0, -1, 1),
        dim: key === 'globalChatWallpaper' ? clampWallpaperValue(Number(settings.dim) || 0, 0, 65) : 0,
    };
}

const paintWallpaperBackground = (() => {
    const resized = new WeakMap();
    const updateSize = (element, options) => {
        const width = Math.max(element.clientWidth, element.clientHeight * options.ratio);
        const size = width && options.scale > 100 && options.ratio ? `${width * options.scale / 100}px auto` : 'cover';
        element.style.setProperty('--ovo-wallpaper-size', options.dim ? `100% 100%, ${size}` : size);
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
        for (const { target } of entries) {
            const options = resized.get(target);
            if (options) updateSize(target, options);
        }
    }) : null;

    return (element, url, options) => {
        if (!element) return;
        observer?.unobserve(element);
        resized.delete(element);
        const image = url ? `url(${JSON.stringify(url)})` : 'none';
        element.style.backgroundImage = options?.dim
            ? `linear-gradient(rgba(20, 36, 45, ${options.dim / 100}), rgba(20, 36, 45, ${options.dim / 100})), ${image}`
            : image;
        element.classList.toggle('ovo-wallpaper-composed', Boolean(options));
        if (!options) {
            element.style.removeProperty('--ovo-wallpaper-size');
            element.style.removeProperty('--ovo-wallpaper-position');
            return;
        }
        const position = `${50 - options.x * 50}% ${50 - options.y * 50}%`;
        element.style.setProperty('--ovo-wallpaper-position', options.dim ? `center, ${position}` : position);
        updateSize(element, options);
        if (options.scale > 100 && options.ratio) {
            resized.set(element, options);
            observer?.observe(element);
        }
    };
})();

function setWallpaperBackground(element, url, key) {
    const imageUrl = key === 'wallpaper' ? resolveHomeImage(url) : url;
    paintWallpaperBackground(element, imageUrl, key ? getWallpaperAppearance(key, url) : null);
}

async function saveWallpaperSelection(key, draft) {
    if (typeof saveDataPromise !== 'undefined' && saveDataPromise) await saveDataPromise;
    const previousUrl = db[key];
    const previousAppearance = db.wallpaperAppearance;
    const appearance = { ...previousAppearance };
    if (draft.src) {
        const { ratio, scale, x, y, dim } = draft;
        appearance[key] = { source: wallpaperSourceId(draft.src), ratio, scale, x, y, dim };
    } else {
        delete appearance[key];
    }

    db[key] = draft.src;
    db.wallpaperAppearance = appearance;
    try {
        await dexieDB.transaction('rw', dexieDB.globalSettings, () => dexieDB.globalSettings.bulkPut([
            { key, value: draft.src },
            { key: 'wallpaperAppearance', value: appearance },
        ]));
        window.StorageSaveHealth?.success('wallpaper');
        return true;
    } catch (error) {
        if (db[key] === draft.src) db[key] = previousUrl;
        if (db.wallpaperAppearance === appearance) db.wallpaperAppearance = previousAppearance;
        window.StorageSaveHealth?.report(error, 'wallpaper');
        return false;
    }
}

function setupWallpaperApp() {
    const root = document.getElementById('wallpaper-screen');
    if (!root) return;
    const photo = root.querySelector('.wp-photo');
    const thumb = root.querySelector('.wp-thumb');
    const panel = root.querySelector('.wp-panel');
    const view = root.querySelector('.wp-view');
    const cropButton = root.querySelector('.wp-crop-open');
    const cropEditor = root.querySelector('.wp-crop-editor');
    const cropCanvas = root.querySelector('.wp-crop-canvas');
    const cropFrame = root.querySelector('.wp-crop-frame');
    const cropPhoto = root.querySelector('.wp-crop-photo');
    const cropPan = root.querySelector('.wp-crop-pan');
    const cropLevel = root.querySelector('.wp-crop-level');
    const cropZoom = Array.from(root.querySelectorAll('[data-zoom]'));
    const upload = root.querySelector('.wp-upload');
    const file = root.querySelector('.wp-file');
    const link = root.querySelector('.wp-link');
    const linkForm = root.querySelector('.wp-link-form');
    const urlInput = root.querySelector('#wp-url');
    const feedback = root.querySelector('.wp-feedback');
    const apply = root.querySelector('.wp-apply');
    const reset = root.querySelector('.wp-reset');
    const tabs = Array.from(root.querySelectorAll('[role="tab"]'));
    const ranges = Array.from(root.querySelectorAll('input[type="range"]'));

    const scenes = {
        home: { key: 'wallpaper', label: '主屏幕', scope: '主屏幕', fallback: DEFAULT_WALLPAPER_URL },
        chat: { key: 'globalChatWallpaper', label: '聊天', scope: '全局聊天', fallback: '' },
        call: { key: 'globalCallWallpaper', label: '通话', scope: '全局通话', fallback: '' },
    };
    const drafts = {};
    const frameRatio = 120 / 259;
    const initialAppearance = { ratio: 0, scale: 100, x: 0, y: 0, dim: 0 };
    let active = 'home';
    let original = false;
    let saving = false;
    let cropDraft;
    let gesture;
    const previewScene = setupWallpaperScenePreview(root);

    function label(name, value) {
        root.querySelector(`[data-label="${name}"]`).textContent = value;
    }

    function imageGeometry(draft) {
        const scale = draft.scale / 100;
        const width = scale * Math.max(1, draft.ratio / frameRatio);
        const height = scale * Math.max(1, frameRatio / draft.ratio);
        return { width, height, travelX: (width - 1) / 2, travelY: (height - 1) / 2 };
    }

    function renderImage(image, draft) {
        const { width, height, travelX, travelY } = imageGeometry(draft);
        if (image.getAttribute('src') !== draft.src) image.src = draft.src;
        image.style.setProperty('--wp-image-width', `${width * 100}%`);
        image.style.setProperty('--wp-image-height', `${height * 100}%`);
        image.style.setProperty('--wp-image-x', `${(0.5 + draft.x * travelX) * 100}%`);
        image.style.setProperty('--wp-image-y', `${(0.5 + draft.y * travelY) * 100}%`);
    }

    function loadImageInfo(src) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                const width = image.naturalWidth;
                const height = image.naturalHeight;
                if (!width || !height) {
                    reject(new Error('Image dimensions are unavailable'));
                    return;
                }
                resolve({ ratio: width / height, size: `${width} × ${height}` });
            };
            image.onerror = reject;
            image.src = src;
        });
    }

    function readDraft(scene) {
        const { key, fallback } = scenes[scene];
        const savedSrc = db[key] || fallback;
        const src = key === 'wallpaper' ? resolveHomeImage(savedSrc) : savedSrc;
        const savedAppearance = db.wallpaperAppearance?.[key];
        const previous = drafts[scene];
        if (previous?.savedUrl === src && previous.savedAppearance === savedAppearance) return;
        const draft = {
            ...initialAppearance, ...getWallpaperAppearance(key, savedSrc),
            src, savedUrl: src, savedAppearance, ready: false, busy: Boolean(src), dirty: false,
        };
        drafts[scene] = draft;
        if (!src) return;
        loadImageInfo(src).then(info => {
            if (draft.src === src && !draft.ready) Object.assign(draft, info, { ready: true });
        }).catch(() => {
            if (draft.src === src && !draft.ready) draft.error = true;
        }).finally(() => {
            if (draft.load) return;
            draft.busy = false;
            if (active === scene && drafts[scene] === draft) render();
        });
    }

    function render(refresh = false) {
        const scene = scenes[active];
        const draft = drafts[active];
        const previewLabel = original ? '原图预览' : `${scene.label}预览`;
        for (const tab of tabs) {
            const selected = tab.dataset.scene === active;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
        }
        panel.setAttribute('aria-labelledby', `wp-${active}-tab`);
        previewScene(active, scene.label, draft, { original, refresh });
        view.setAttribute('aria-pressed', String(original));
        view.setAttribute('aria-label', original ? '返回场景预览' : '查看原图');
        view.textContent = original ? '场景' : '原图';
        view.disabled = !draft.ready;
        cropButton.disabled = saving || !draft.ready || draft.busy;
        photo.hidden = !original || !draft.ready;
        thumb.hidden = !draft.ready;
        if (draft.ready) {
            if (original && photo.getAttribute('src') !== draft.src) photo.src = draft.src;
            if (thumb.getAttribute('src') !== draft.src) thumb.src = draft.src;
        }

        apply.querySelector('span').textContent = `应用到${scene.scope}`;
        apply.disabled = saving || draft.busy || !draft.dirty;
        reset.disabled = saving;
        upload.disabled = link.disabled = saving;
        label('stage', previewLabel);
        label('source', draft.name || (draft.src === scene.fallback ? '默认壁纸' : '自定义壁纸'));
        label('meta', draft.busy ? '正在读取图片…' : draft.error ? '图片暂时无法显示' : draft.size || '未设置自定义图片');
        root.querySelector('.wp-dim').hidden = active !== 'chat';

        ranges.forEach(range => {
            range.disabled = saving || !draft.ready || draft.busy;
            range.value = draft[range.dataset.setting];
            root.querySelector(`output[for="${range.id}"]`).value = `${range.value}%`;
        });
    }

    function setLinkOpen(open) {
        linkForm.hidden = !open;
        link.setAttribute('aria-expanded', String(open));
        if (open) urlInput.focus();
    }

    function selectScene(key) {
        if (cropDraft) closeCrop();
        active = key;
        original = false;
        setLinkOpen(false);
        readDraft(key);
        feedback.textContent = '';
        render(true);
    }

    function renderCrop() {
        renderImage(cropPhoto, cropDraft);
        cropLevel.value = `${cropDraft.scale}%`;
        cropZoom[0].disabled = cropDraft.scale === 100;
        cropZoom[1].disabled = cropDraft.scale === 170;
    }

    function openCrop() {
        if (cropButton.disabled) return;
        cropDraft = { ...drafts[active] };
        label('crop-scene', scenes[active].scope);
        panel.hidden = true;
        cropEditor.hidden = false;
        cropButton.setAttribute('aria-expanded', 'true');
        renderCrop();
        root.querySelector('.wallpaper-content').scrollTop = 0;
        cropPan.focus({ preventScroll: true });
    }

    function closeCrop() {
        gesture = undefined;
        cropDraft = undefined;
        cropEditor.hidden = true;
        panel.hidden = false;
        cropButton.setAttribute('aria-expanded', 'false');
    }

    function finishCrop(save) {
        const draft = drafts[active];
        if (save && (draft.scale !== cropDraft.scale || draft.x !== cropDraft.x || draft.y !== cropDraft.y)) {
            const { scale, x, y } = cropDraft;
            Object.assign(draft, { scale, x, y, dirty: true });
            original = false;
            feedback.textContent = '已更新裁剪预览';
        }
        closeCrop();
        render();
        cropButton.focus({ preventScroll: true });
    }

    function zoomCrop(value) {
        cropDraft.scale = clampWallpaperValue(Math.round(value), 100, 170);
        renderCrop();
    }

    function shiftCrop(from, deltaX, deltaY, frame) {
        let { travelX, travelY } = imageGeometry(cropDraft);
        // A full-frame portrait has almost no room to move until it is enlarged.
        if (Math.hypot(deltaX, deltaY) >= 3 && Math.max(travelX * frame.width, travelY * frame.height) < 4) {
            cropDraft.scale = 115;
            ({ travelX, travelY } = imageGeometry(cropDraft));
        }
        cropDraft.x = travelX > 0 ? clampWallpaperValue(from.x + deltaX / (frame.width * travelX), -1, 1) : 0;
        cropDraft.y = travelY > 0 ? clampWallpaperValue(from.y + deltaY / (frame.height * travelY), -1, 1) : 0;
        renderCrop();
    }

    cropButton.addEventListener('click', openCrop);
    root.querySelector('.back-btn').addEventListener('click', event => {
        if (!cropDraft) return;
        event.stopPropagation();
        finishCrop(false);
    });
    root.querySelector('.wp-crop-cancel').addEventListener('click', () => finishCrop(false));
    root.querySelector('.wp-crop-confirm').addEventListener('click', () => finishCrop(true));
    cropZoom.forEach(button => button.addEventListener('click', () => zoomCrop(cropDraft.scale + Number(button.dataset.zoom))));

    cropCanvas.addEventListener('pointerdown', event => {
        if (gesture || !event.isPrimary || event.button !== 0) return;
        const frame = cropFrame.getBoundingClientRect();
        const centerX = frame.left + frame.width / 2;
        const centerY = frame.top + frame.height / 2;
        gesture = {
            pointer: event.pointerId,
            zoom: Boolean(event.target.closest('[data-corner]')),
            x: event.clientX, y: event.clientY,
            frame, centerX, centerY,
            distance: Math.hypot(event.clientX - centerX, event.clientY - centerY),
            start: { ...cropDraft },
        };
        cropCanvas.setPointerCapture(event.pointerId);
    });

    cropCanvas.addEventListener('pointermove', event => {
        if (!gesture || gesture.pointer !== event.pointerId) return;
        if (gesture.zoom) {
            const distance = Math.hypot(event.clientX - gesture.centerX, event.clientY - gesture.centerY);
            zoomCrop(gesture.start.scale * distance / gesture.distance);
        } else {
            shiftCrop(gesture.start, event.clientX - gesture.x, event.clientY - gesture.y, gesture.frame);
        }
    });
    cropCanvas.addEventListener('lostpointercapture', event => {
        if (gesture?.pointer === event.pointerId) gesture = undefined;
    });

    cropEditor.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            finishCrop(false);
            return;
        }
        if (event.key === '+' || event.key === '-') {
            event.preventDefault();
            zoomCrop(cropDraft.scale + (event.key === '+' ? 5 : -5));
            return;
        }
        const directions = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };
        const direction = directions[event.key];
        if (event.target === cropPan && direction) {
            event.preventDefault();
            shiftCrop(cropDraft, ...direction, cropFrame.getBoundingClientRect());
        }
    });

    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => selectScene(tab.dataset.scene));
        tab.addEventListener('keydown', event => {
            const movement = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (movement === undefined) return;
            event.preventDefault();
            const next = tabs[(index + movement + tabs.length) % tabs.length];
            next.focus();
            selectScene(next.dataset.scene);
        });
    });

    for (const range of ranges) {
        range.addEventListener('input', () => {
            const draft = drafts[active];
            draft[range.dataset.setting] = Number(range.value);
            draft.dirty = true;
            original = false;
            feedback.textContent = '';
            render();
        });
    }
    view.addEventListener('click', () => {
        original = !original;
        render();
    });

    async function replaceImage(scene, name, getSource, dim, failureMessage) {
        const draft = drafts[scene];
        const load = Symbol();
        draft.load = load;
        draft.busy = true;
        render();
        try {
            const src = await getSource();
            const info = src ? await loadImageInfo(src) : null;
            if (draft.load !== load) return;
            Object.assign(draft, initialAppearance, info, {
                src, name, dim, size: info?.size || '', ready: Boolean(src), dirty: true, error: false,
            });
            if (active === scene && drafts[scene] === draft) {
                original = false;
                feedback.textContent = '';
                setLinkOpen(false);
            }
        } catch (error) {
            if (active === scene && drafts[scene] === draft && draft.load === load) {
                feedback.textContent = failureMessage;
            }
        } finally {
            if (draft.load === load) {
                draft.load = null;
                draft.busy = false;
                if (active === scene && drafts[scene] === draft) render();
            }
        }
    }

    upload.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
        const selected = file.files[0];
        file.value = '';
        if (!selected || saving) return;
        replaceImage(active, selected.name, () => compressImage(selected, {
            quality: 0.85, maxWidth: 1080, maxHeight: 1920,
        }), active === 'chat' ? 18 : 0, '无法读取图片，请重新选择。');
    });

    link.addEventListener('click', () => setLinkOpen(linkForm.hidden));
    linkForm.addEventListener('submit', event => {
        event.preventDefault();
        if (saving) return;
        let url;
        try {
            url = new URL(urlInput.value.trim());
            if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported image protocol');
        } catch {
            feedback.textContent = '请输入 HTTP 或 HTTPS 图片链接。';
            return;
        }
        replaceImage(active, '链接图片', () => url.href, active === 'chat' ? 18 : 0, '无法加载图片，请检查链接。');
    });

    reset.addEventListener('click', () => {
        const scene = active;
        const draft = drafts[scene];
        const src = scenes[scene].fallback;
        const sameSource = draft.src === src;
        Object.assign(draft, initialAppearance, {
            src, name: '默认壁纸', dirty: true, load: null,
            ready: sameSource && draft.ready, size: sameSource ? draft.size : '', error: false, busy: false,
            ratio: sameSource ? draft.ratio : 0,
        });
        original = false;
        feedback.textContent = '已恢复默认预览，应用后生效。';
        setLinkOpen(false);
        render();
        if (src && !draft.ready) {
            loadImageInfo(src).then(info => {
                if (draft.src === src && !draft.load) Object.assign(draft, info, { ready: true });
            }).catch(() => {
                if (draft.src === src && !draft.load) draft.error = true;
            }).finally(() => {
                if (active === scene && drafts[scene] === draft) render();
            });
        }
    });

    apply.addEventListener('click', async () => {
        if (apply.disabled) return;
        const selected = active;
        const scene = scenes[selected];
        const draft = drafts[selected];
        const selection = { ...draft };
        saving = true;
        render();
        const saved = await saveWallpaperSelection(scene.key, selection);
        saving = false;
        if (saved) {
            draft.savedUrl = selection.src;
            draft.savedAppearance = db.wallpaperAppearance?.[scene.key];
            draft.dirty = false;
            if (selected === 'home') applyWallpaper(selection.src);
            showToast(`已应用到${scene.scope}`);
        }
        if (active === selected) feedback.textContent = saved ? '' : '壁纸保存失败，修改仍可重试。';
        render();
    });

    window.WallpaperApp = { refresh: () => selectScene(active) };
}
