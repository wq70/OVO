window.OvoAvatarFrames = (() => {
    // SHA-256 prefixes of the original WebPs identify built-ins even in renamed, unlabelled packs.
    const builtins = new Map([
        ['5d55233218e381e925ac', 100192], ['9b55de93235ee0bb3bd5', 101547], ['ca66a753f1141bbe7a99', 101576],
        ['7be7ad739f7fa8c83247', 102539], ['a33fc515490f46c61f2c', 102954], ['7a216e28a2611b6beb7b', 103908],
        ['c3938b6d2c3d882fd0e0', 103918], ['04af76a401bfd84fde40', 104263], ['7d87a98cf23ef7a7bafc', 104491],
        ['caba6576d9683e37b5dc', 104904], ['c9d72c7249fefe3877f5', 105376], ['53da2b81c38dc36e7c93', 105643],
        ['ce1e5a4ba6a33db4ecf3', 107198], ['12531777af5829d39176', 107694], ['0cefc8e9fe365364010a', 109901],
        ['60cbda583e8b223c695b', 110322], ['cac6bff7c76150e72d93', 110326], ['eb1268c8ec640cabc038', 114365],
        ['9acfe4d678b32dd8b524', 122593], ['157fcb291faa86e3f29e', 126278], ['6d71d3b1118863bf9df8', 126447],
        ['e97ba040e837f5c1ec73', 128245], ['5ad392573a89a520ff54', 129082], ['ec2f41664f13a7c0a1f9', 129663],
        ['76ff5a61d7dea4ac030d', 129799], ['27a09e6c36c18ade53c3', 132837], ['aef68c1b0a972008e3b7', 139939],
        ['8544bce536737c952fe5', 141354], ['1af576dc3fe6c9e4f468', 141438], ['62ddb17c4f4c1fade1de', 141992],
        ['6e79ea7b440667ac04e8', 142116], ['610577292ad36287c351', 142510], ['2c555b34f56fbd377fcf', 143325],
        ['3102a3271a580f6b7288', 143386], ['9e5c12d68227d3cac3cd', 144072], ['18d61425a033e5f1237c', 145163],
        ['70cdc848ab9db7217d17', 145891], ['351f8ec8657174e5f96d', 147819], ['ecf1892cc713f60faf83', 147846],
        ['495bfe3cf4d8e552dddc', 150664], ['44dd37ee07587844d803', 151358], ['0a3637b9b50c0fb7353b', 151669],
        ['61d43ca43429576b1ac6', 152199], ['aa68715f7fe352e01110', 152344], ['34856fd6851e07a912b4', 152544],
        ['31f4b5df14c60869fcb1', 152758], ['2bb4d5c97e6c7955bf65', 153357], ['d1e7b3da3b396d3cd0ca', 154851],
        ['e3997bd1c8e166ad0f9c', 155704], ['99493517bef0716b15e4', 156281], ['e002f6c02a34a88e894a', 156358],
        ['ccad6e1f6e315c44d793', 158302], ['918acca5f794ca76e2a1', 158462], ['b1a8dafe62becaca1430', 159699],
        ['d3190f242b93b8481f48', 160032], ['ebb7c5fd4d9c894912a1', 160608], ['e2db340ff63de046f2b1', 161103],
        ['53ca31f9c986f07d3a3a', 162641], ['a20ff7f96aa9956aa6c6', 164309], ['475432d99976bf7ce8a3', 164571],
        ['e98d2592c27a1522cc88', 164996], ['f7eecf1f1f369eb69be8', 166778], ['4339b4f254a619ec2c31', 167517],
        ['5c14828d57b1964cbe32', 167637], ['04e1a2f997329d117186', 167669], ['4db4c75834f5b4087548', 168516],
        ['03a8e3cf0721ec697f73', 168733], ['4b33bd81026b22c146ab', 169836], ['95a1d899601dff731eaa', 170414],
        ['734b44e6488221e3e4b1', 172262], ['31324755a5b1b77c7a87', 180478], ['851a29c6a6dfe810645e', 181289],
        ['d956e1abe7ca818f67fc', 181405], ['963b3619225e6529d71c', 181650], ['d4eed4005572ab00004c', 181856],
        ['a7821754f790251fe8c1', 182017], ['0e0b2785bf16d5124c6f', 182189], ['76fe2dd09775a3ca6bd7', 182658],
        ['650dbbd6e53454ac7847', 183402], ['58090862a7a5a5a7c551', 184859], ['169e022dfbf6c35e0b88', 186578],
        ['e666a785e9763f076011', 186602], ['121e81b0ccef71f933b1', 188294], ['71b97686432670d7fb6c', 190943],
        ['8346f4b792c996974436', 193721], ['c48a964fdec03a10d465', 193850], ['cc52364805cd5623ef03', 194481],
        ['cc184ec7d5744a474e47', 194833], ['f161b9eec30dc733fe48', 195220], ['a6d366975ddb2f555e3e', 195745],
        ['5b47296da92aab6cc28c', 197603], ['d299e7a9be7ff7e11c02', 198636], ['36dd2f22b1fcc41a382c', 198777],
        ['32790dac915d950ca4e2', 198844], ['49d84559b59906369251', 199016], ['515d06659d2526b6851d', 199172],
        ['2cb38941b1c1ecd9fe8d', 199384], ['c8014e43f1d782ce7c2c', 199409], ['606cbe1c210b6801e0df', 199619],
        ['c60b962d6db86d354b2e', 199833], ['79135f006e4fba42c61c', 200013], ['a3b55abac9318c7fcd31', 200242],
        ['ae85b5b0763e0eb61c32', 201209], ['d846b0d2c26f2fd96c43', 202046], ['c94476e830ce4fddce3f', 203070],
        ['0fa6264dd647c06f8067', 203359], ['fa6a93bfcc631f66ae19', 203654], ['e5f17b878f0f928c99e6', 204150],
        ['062a557badbe3d9d1ac6', 204487], ['9aa8d4d91c1568f6b5e3', 204594], ['465a4d6039fd28268a35', 204628],
        ['1554e23897cc0407aff5', 204733],
        ['a3566c272f686fee7c71', 114038], ['ad0b70885ecc0198470d', 116319], ['90ebebf2959f3f3d68c3', 117792],
        ['6170b8fb2b9c43a3b4af', 120743], ['153a604de04bde84c303', 122140], ['041c5c4e290d17388ef1', 122173],
        ['bdfff6aef5b84771ce30', 128030], ['a88d61c7d3b4522d8642', 130211], ['c3f658f607db9765f26f', 136379],
        ['aa8aeb2fff3ca615cd2a', 138662], ['edf989acb447e498b64e', 141160], ['b8b68cc708942b312607', 144644],
        ['e8ed2f93ec62e409756f', 144808], ['da6aced58a834eb98dfd', 144937], ['e3cc34c97a256e3ccf7f', 145934],
        ['1cc2da583b0a586b6f1d', 146814], ['1dc41e96ce74e79724d4', 147018], ['1d4c73868aa2b715a521', 147780],
        ['7b71ff68fc184ddb4f16', 147876], ['ca8eb7ac2ef3856d673c', 156859], ['bebe51609572b9f53587', 157196],
        ['79a9cc2078ad664217a7', 157375], ['429ee9f67419f0feb454', 160826], ['ffcea39e4020823f2543', 161952],
        ['14761bd190f0e3ebf602', 162105], ['691543d27f37d8f3a9e1', 162430], ['d9cb27cfe52680c9edca', 163595],
        ['c14038c6b5debedc1833', 164725], ['b074e5d337b0013231c2', 164950], ['a9eb6af9c6b68b077520', 167819],
        ['b353478b5fd015d303f1', 168238], ['be0623f548ab08076578', 168691], ['0f152421d82d37c7b7b9', 169847],
        ['daec022e6250a93f213f', 169915], ['6744f0bf2c7a47976ff7', 170013], ['ac9655fc59c5eb57614b', 173260],
        ['a1f3e54bc64d1a591a9a', 175384], ['39f9780a8e0fa3dce666', 175670], ['256b39d10d3f4fc1a751', 175892],
        ['ca97dd894d6ca36002f3', 176569], ['ffad5a7ee7c7adabfe20', 178692], ['6050259d509b44bf9afe', 179031],
        ['3104b46b6a4a3410f559', 179350], ['a2d5b7bdd8f5726f27ec', 180562], ['eb90a08f389ded4f65f3', 180813],
        ['c72a0fe5065d72629ef5', 182380], ['5fad7cef30f45cd83c5a', 184786], ['5679f7995e2a5448eaae', 185514],
        ['0fb63b905ef7f4c14de2', 185707], ['c235ec35ce654c5c526e', 187295], ['e3059fe8a19648ae78f1', 187324],
        ['330ec575577e3b2ad31f', 191895], ['7cc8ac532c71ac3b8e64', 194773], ['74277e765c76fb56de3f', 195721],
        ['c91dd4dee89bca3c4d15', 198011], ['fc7c0865bf1f5e11f6c7', 199250], ['60b14d72dbda2f712cd0', 199449],
        ['303d6e89cf7f5a006b20', 200138], ['cc2686194bfba3739956', 202260], ['6ab3bbc08b38a97953ad', 203745],
        ['a313c935b6f5d931c236', 204279], ['5e3ed215128b62f1c8e6', 204649], ['8c6fd22b431d1f215b12', 204653],
        ['0478aa8f686b9e3f9f41', 204707], ['ba6f8da3cf96e9592866', 205235], ['5289699da57f943f2676', 206318],
    ]);
    const ids = new Set(builtins.values());
    const sides = {
        char: { field: 'characterAvatarFrame', title: '角色头像框' },
        my: { field: 'myAvatarFrame', title: '我的头像框' },
    };
    const artClass = 'ovo-avatar-frame-art';
    const slotClass = 'ovo-avatar-frame';
    const historyKey = 'ovoAvatarFramePicker';
    const assetRoot = 'assets/avatar-frames/';
    const staticFrameId = 101576;
    const defaultSize = 100;
    const minSize = 60;
    const maxSize = 150;
    const maxOffset = 30;
    const defaultFit = { size: defaultSize, x: 0, y: 0 };
    let showPicker;

    // Chats and personas keep only frame IDs and adjustments, never image files.
    let library = { groups: [], frames: new Map(), revision: 0 };
    const urls = new Map();
    let store, loaded = false, storageError = false;
    const ready = (async () => {
        try {
            store = new Dexie('OvoAvatarFrames');
            store.version(1).stores({ catalog: '', images: '' });
            library = await store.catalog.get('main') || library;
            await store.images.each((blob, cursor) => urls.set(cursor.primaryKey, URL.createObjectURL(blob)));
        } catch (error) {
            storageError = true;
            console.warn('头像框本地存储读取失败', error);
        } finally { loaded = true; }
    })();

    async function persist(next, added = new Map(), removed = []) {
        if (storageError) throw new Error('无法访问本地存储，请检查浏览器设置');
        await store.transaction('rw', store.catalog, store.images, async () => {
            const current = await store.catalog.get('main');
            if ((current?.revision || 0) !== next.revision) throw new Error('其他页面已修改头像框，请刷新后重试');
            next.revision++;
            if (added.size) await store.images.bulkPut([...added.values()], [...added.keys()]);
            if (removed.length) await store.images.bulkDelete(removed);
            await store.catalog.put(next, 'main');
        });
        library = next;
        for (const [id, blob] of added) urls.set(id, URL.createObjectURL(blob));
        for (const id of removed) {
            URL.revokeObjectURL(urls.get(id));
            urls.delete(id);
        }
    }

    const custom = id => typeof id === 'string' && /^u[a-f0-9]{64}$/.test(id);
    const nameOf = id => library.frames.get(id)?.name || '内置 ' + id;
    // Older groups and imports may have saved the built-in fallback as a name.
    const displayNameOf = id => {
        const name = library.frames.get(id)?.name || '';
        return !custom(id) && name === '内置 ' + id ? '' : name;
    };
    const groupsOf = id => library.frames.get(id)?.groups || [];
    const clean = value => typeof value === 'string' ? value.trim().slice(0, 50) : '';
    const sources = ['全部', '内置', '自定义'];
    const maxImage = 16 * 1024 * 1024;
    const maxPack = 256 * 1024 * 1024;
    const manifest = 'ovo-frames.json';

    async function inspect(blob) {
        if (!blob.size || blob.size > maxImage) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const header = String.fromCharCode(...bytes.subarray(0, 32));
        let ext;
        if (header.startsWith('\x89PNG\r\n\x1a\n')) ext = 'png';
        else if (/^GIF8[79]a/.test(header)) ext = 'gif';
        else if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') ext = 'webp';
        else if (header.startsWith('\xff\xd8\xff')) ext = 'jpg';
        else if (/^ftypavi[fs]/.test(header.slice(4))) ext = 'avif';
        else return;
        if (!crypto.subtle) throw new Error('请在安全连接或本机网页中导入图片');
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
        const id = builtins.get(hash.slice(0, 20)) || 'u' + hash;
        if (ids.has(id) || urls.has(id)) return { id };
        const file = blob.slice(0, blob.size, 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
        const image = new Image();
        image.src = URL.createObjectURL(file);
        try {
            await image.decode();
            if (image.naturalWidth * image.naturalHeight > 16777216) return;
            return { id, file, ext };
        } catch { return; }
        finally { URL.revokeObjectURL(image.src); }
    }

    async function importFiles(entries, metadata = []) {
        const info = new Map(metadata.map(row => [row?.file, row]));
        const next = structuredClone(library);
        const added = new Map();
        let skipped = 0, invalid = 0, restored = 0, first;
        for (const entry of entries) {
            const item = await inspect(await entry.read());
            if (!item) { invalid++; continue; }
            const { id, file, ext } = item;
            first ??= id;
            const row = info.get(entry.name);
            // Never overwrite local edits on reimport, even if the local group list is empty.
            if (next.frames.has(id) || (!file && !row)) { skipped++; continue; }
            const name = clean(row?.name) || (file ? clean(entry.name.split('/').pop().replace(/\.[^.]+$/, '')) || '未命名' : nameOf(id));
            const groups = Array.isArray(row?.groups) ? [...new Set(row.groups.map(clean).filter(g => g && !sources.includes(g)))] : [];
            for (const group of groups) if (!next.groups.includes(group)) next.groups.push(group);
            next.frames.set(id, { name, groups, ext: ext || 'webp' });
            if (file) added.set(id, file);
            else restored++;
        }
        if (!first) throw new Error('没有可用图片，请检查格式和大小（单张最多 16 MB）');
        if (added.size || restored) await persist(next, added);
        const message = ['新增 ' + added.size + ' 款', restored && '恢复内置设置 ' + restored + ' 款',
            skipped && '跳过重复 ' + skipped + ' 款', invalid && '无效图片 ' + invalid + ' 张'].filter(Boolean).join('，');
        return { first: added.keys().next().value || first, message };
    }

    async function importPack(file) {
        if (file.size > maxPack) throw new Error('压缩包不能超过 256 MB');
        const { BlobReader, BlobWriter, ZipReader, TextWriter } = await import('../vendor/reading/ebooks/zip.js');
        const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false, checkSignature: true });
        try {
            const entries = (await reader.getEntries()).filter(e => !e.directory && !e.filename.startsWith('__MACOSX/'));
            if (entries.length > 1001 || entries.reduce((sum, e) => sum + e.uncompressedSize, 0) > maxPack) {
                throw new Error('每包最多 1000 张，解压后不能超过 256 MB');
            }
            const index = entries.find(e => e.filename === manifest);
            if (index?.uncompressedSize > 4 * 1024 * 1024) throw new Error('头像框清单过大');
            const metadata = index ? JSON.parse(await index.getData(new TextWriter())).frames : [];
            const images = entries.filter(e => /\.(png|apng|webp|gif|jpe?g|avif)$/i.test(e.filename));
            return await importFiles(images.map(e => ({
                name: e.filename, read: () => e.uncompressedSize > maxImage ? new Blob() : e.getData(new BlobWriter()),
            })), metadata);
        } finally { await reader.close(); }
    }

    async function exportFiles(selected, pack) {
        if (pack && !window.JSZip) throw new Error('打包工具未加载，请联网刷新后重试');
        const zip = pack && new JSZip();
        const frames = [];
        let total = 0;
        for (const id of selected) {
            const blob = custom(id) ? await store.images.get(id) : await OvoFileDownload.readMedia(frameSrc(id), 'image');
            const name = nameOf(id);
            const filename = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.' + (library.frames.get(id)?.ext || 'webp');
            if (!pack) return { blob, filename };
            total += blob.size;
            if (total > maxPack || frames.length >= 1000) throw new Error('选中内容过多，请分开导出');
            const file = (frames.length + 1) + '-' + filename;
            zip.file(file, blob);
            frames.push({ file, name, groups: groupsOf(id) });
        }
        const index = JSON.stringify({ frames });
        const size = new Blob([index]).size;
        if (size > 4 * 1024 * 1024 || total + size > maxPack) throw new Error('选中内容过多，请分开导出');
        zip.file(manifest, index);
        const blob = await zip.generateAsync({ type: 'blob' });
        if (blob.size > maxPack) throw new Error('压缩包超过 256 MB，请分开导出');
        return { blob, filename: '头像框-' + frames.length + '款.zip' };
    }

    function frameId(value) {
        const key = value?.id ?? value;
        if (custom(key)) return !loaded || urls.has(key) ? key : 0;
        const id = Number(key);
        return ids.has(id) ? id : 0;
    }

    function clamp(value, min, max, fallback) {
        const number = Number(value ?? fallback);
        return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
    }

    function frameFit(value) {
        return {
            size: clamp(value?.size, minSize, maxSize, defaultSize),
            x: clamp(value?.x, -maxOffset, maxOffset, 0),
            y: clamp(value?.y, -maxOffset, maxOffset, 0),
        };
    }

    const sameFit = (a, b) => a.size === b.size && a.x === b.x && a.y === b.y;

    // Offsets are percentages of the avatar, independent of the artwork's canvas and scale.
    function applyFit(slot, { size, x, y }) {
        if (size === defaultSize) slot.style.removeProperty('--ovo-avatar-frame-scale');
        else slot.style.setProperty('--ovo-avatar-frame-scale', size / defaultSize);
        slot.style.setProperty('--ovo-avatar-frame-x', x ? x / 100 : '');
        slot.style.setProperty('--ovo-avatar-frame-y', y ? y / 100 : '');
        slot.toggleAttribute('data-frame-enlarged', size > defaultSize);
        slot.toggleAttribute('data-frame-adjusted', !!(x || y || size > defaultSize));
    }

    const optionType = id => custom(id) ? '自定义' : id === staticFrameId ? '静态' : '动态';
    const thumbnailSrc = id => `${assetRoot}${id}-thumb.webp`;
    const frameSrc = id => `${assetRoot}${id}.webp`;

    function setFrame(slot, value, lazy = false) {
        if (!slot) return null;
        const id = frameId(value);
        applyFit(slot, id ? frameFit(value) : defaultFit);
        const previous = slot.querySelector(`:scope > .${artClass}`);
        if (previous?.dataset.frameId === String(id) && (!previous.complete || previous.naturalWidth)) return previous;
        previous?.remove();
        if (!id) return null;
        const art = document.createElement('img');
        art.className = artClass;
        art.alt = '';
        art.draggable = false;
        art.dataset.frameId = id;
        art.decoding = 'async';
        if (lazy) art.loading = 'lazy';
        if (custom(id)) {
            art.classList.add('frame-custom');
            if (loaded) art.src = urls.get(id);
            else ready.then(() => {
                if (urls.has(id)) art.src = urls.get(id);
                else art.remove();
            });
        } else art.src = frameSrc(id);
        slot.append(art);
        return art;
    }

    function decorate(avatar, value, lazy = avatar.classList.contains('message-avatar')) {
        const existing = avatar.parentElement;
        const wrapped = existing?.classList.contains(slotClass);
        const visible = !avatar.matches('.avatar-hidden, .avatar-invisible');
        if (!frameId(value) || !visible) {
            if (wrapped) existing.replaceWith(avatar);
            return avatar;
        }
        const slot = wrapped ? existing : document.createElement('span');
        if (!wrapped) {
            slot.className = slotClass;
            avatar.replaceWith(slot);
            slot.append(avatar);
        }
        setFrame(slot, value, lazy);
        return slot;
    }

    function updateMessages(root, chat) {
        if (!root) return;
        for (const avatar of root.querySelectorAll('.message-info .message-avatar')) {
            const sent = avatar.closest('.message-wrapper')?.classList.contains('sent');
            decorate(avatar, sent ? chat.myAvatarFrame : chat.characterAvatarFrame);
        }
    }

    function updateSettings(chat) {
        for (const [side, { field }] of Object.entries(sides)) {
            const avatar = document.getElementById(`setting-${side}-avatar-preview`);
            const button = document.getElementById(`setting-${side}-avatar-frame`);
            const id = frameId(chat[field]);
            setFrame(avatar?.parentElement?.closest(`.${slotClass}`), chat[field]);
            if (!button) continue;
            if (id) button.setAttribute('aria-description', '已戴上');
            else button.removeAttribute('aria-description');
            if (side === 'char') button.textContent = id ? '更换头像框' : '头像框';
            else button.querySelector('[data-frame-state]').textContent = id ? '已戴上' : '选择';
        }
    }

    function bindFrameGestures(stage, slot, readFit, changeFit) {
        const points = new Map();
        let start;
        function measure() {
            const [a, b = a] = points.values();
            return {
                x: (a.clientX + b.clientX) / 2,
                y: (a.clientY + b.clientY) / 2,
                distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
            };
        }
        // Restart from the visible position whenever a finger joins or leaves.
        function restart() {
            start = points.size ? { ...measure(), fit: readFit(), width: slot.getBoundingClientRect().width } : null;
        }
        stage.addEventListener('pointerdown', event => {
            if (event.button !== 0 || points.size >= 2) return;
            stage.setPointerCapture(event.pointerId);
            points.set(event.pointerId, event);
            restart();
        });
        stage.addEventListener('pointermove', event => {
            if (!points.has(event.pointerId) || !start?.width) return;
            points.set(event.pointerId, event);
            const now = measure();
            changeFit({
                size: start.distance ? start.fit.size * now.distance / start.distance : start.fit.size,
                x: start.fit.x + (now.x - start.x) * 100 / start.width,
                y: start.fit.y + (now.y - start.y) * 100 / start.width,
            });
        });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            stage.addEventListener(type, event => {
                if (points.delete(event.pointerId)) restart();
            });
        }
    }

    function setupPicker() {
        if (showPicker) return showPicker;
        const dialog = document.getElementById('ovo-avatar-frame-picker');
        if (!dialog) return;
        const title = dialog.querySelector('h2');
        const preview = dialog.querySelector('.ovo-avatar-frame-demo .ovo-avatar-frame');
        const photo = preview.querySelector('.ovo-avatar-frame-demo-photo');
        const fallback = preview.querySelector('.ovo-avatar-frame-demo-fallback');
        const status = dialog.querySelector('.ovo-avatar-frame-status');
        const sizeControls = dialog.querySelector('.ovo-avatar-frame-size');
        const sizeInput = sizeControls.querySelector('input');
        const sizeOutput = sizeControls.querySelector('output');
        const sizeReset = sizeControls.querySelector('button');
        sizeInput.min = minSize;
        sizeInput.max = maxSize;
        const grid = dialog.querySelector('.ovo-avatar-frame-grid');
        const wear = dialog.querySelector('[data-frame-action="wear"]');
        const adjust = dialog.querySelector('[data-frame-action="adjust"]');
        const remove = dialog.querySelector('[data-frame-action="remove"]');
        const options = new Map();
        const playing = new Set();
        let session;
        let saving = false;
        let returning = false;
        let pressedBackdrop = false;
        let historyMarker = 0;

        // Use the scrolling grid as the viewport so off-screen cards do not keep decoding animations.
        const visibleRatio = 0.01;
        const visiblePreviews = new IntersectionObserver(entries => {
            if (!dialog.open) return;
            for (const { target, intersectionRatio } of entries) {
                setPlaying(target, intersectionRatio >= visibleRatio);
            }
        }, { root: grid, threshold: visibleRatio });

        function setPlaying(option, active) {
            if (playing.has(option) === active) return;
            const id = option.dataset.choice;
            if (active) playing.add(option);
            else playing.delete(option);
            if (custom(id)) {
                if (active) option.firstElementChild.src = urls.get(id);
                else option.firstElementChild.removeAttribute('src');
            } else option.firstElementChild.src = active ? frameSrc(id) : thumbnailSrc(id);
        }

        const tool = name => dialog.querySelector('[data-tool="' + name + '"]');
        const tools = dialog.querySelector('.frame-tools');
        const batch = dialog.querySelector('.frame-batch');
        const batchActions = dialog.querySelector('.frame-batch-actions');
        const search = dialog.querySelector('input[type=search]');
        const filter = dialog.querySelector('select');
        const note = dialog.querySelector('.frame-note');
        const editor = dialog.querySelector('.frame-editor');
        const body = editor.querySelector('.settings-dialog-body');
        const warning = editor.querySelector('.frame-note');
        const submit = editor.querySelector('[type=submit]');
        const checked = new Set();
        let mode = '', busy = false, applyEdit, origin;

        function notice(text = '', target = note) {
            target.textContent = text;
            target.hidden = !text;
        }

        async function run(action, fallback) {
            if (busy || saving) return;
            busy = true;
            const target = editor.open ? warning : note;
            notice('处理中…', target);
            const owner = session;
            try {
                const message = await action();
                if (session === owner) notice(message);
            } catch (error) {
                console.warn(fallback, error);
                if (session === owner) notice(error?.name === 'QuotaExceededError' ? '本机存储空间不足'
                    : /[\u4e00-\u9fff]/.test(error?.message) ? error.message : fallback, editor.open ? warning : note);
            } finally { busy = false; }
        }

        function updateFilters() {
            const previous = filter.value;
            filter.replaceChildren(...[...sources, ...library.groups].map(group => new Option(group, group)));
            if ([...filter.options].some(option => option.value === previous)) filter.value = previous;
        }

        function updateBatch() {
            const count = checked.size;
            batch.querySelector('strong').textContent = (mode === 'manage' ? '管理' : '导出') + ' · 已选 ' + count;
            const all = options.size && [...options.keys()].every(id => checked.has(id));
            tool('all').textContent = all ? '取消当前' : '全选当前';
            tool('all').disabled = !options.size;
            tool('rename').disabled = tool('image').disabled = count !== 1;
            tool('delete').disabled = !count || ![...checked].every(custom);
            tool('assign').disabled = tool('pack').disabled = !count;
            for (const [id, button] of options) {
                button.setAttribute('aria-pressed', String(mode ? checked.has(id) : id === session.selected));
            }
        }

        function renderGrid(keepScroll = false) {
            const scroll = grid.scrollTop;
            visiblePreviews.disconnect();
            visiblePreviews.takeRecords();
            playing.clear();
            options.clear();
            grid.replaceChildren();
            const query = search.value.trim().toLowerCase();
            const group = filter.value;
            const uploads = [...library.frames.keys()].filter(id => urls.has(id)).reverse();
            for (const id of [...uploads, ...ids]) {
                if (group !== '全部' && group !== (custom(id) ? '自定义' : '内置') && !groupsOf(id).includes(group)) continue;
                if (query && !nameOf(id).toLowerCase().includes(query)) continue;
                const name = displayNameOf(id);
                const button = document.createElement('button');
                button.type = 'button';
                button.tabIndex = -1;
                button.dataset.choice = id;
                if (name) button.title = name;
                button.toggleAttribute('data-equipped', session.equipped === id);
                button.setAttribute('aria-label', [name, optionType(id) + '头像框'].filter(Boolean).join('，'));
                const image = document.createElement('img');
                image.alt = '';
                image.loading = 'lazy';
                image.decoding = 'async';
                if (!custom(id)) {
                    image.src = thumbnailSrc(id);
                    image.addEventListener('error', () => setPlaying(button, false));
                }
                button.append(image);
                if (name) {
                    const label = document.createElement('span');
                    label.textContent = name;
                    button.append(label);
                } else {
                    image.style.marginBlock = 'auto';
                }
                options.set(id, button);
                grid.append(button);
                if (id !== staticFrameId) visiblePreviews.observe(button);
            }
            if (!options.size) {
                const empty = document.createElement('p');
                empty.textContent = query ? '没有找到同名头像框' : '这里还没有头像框';
                grid.append(empty);
            } else moveFocus(options.get(session.selected) || options.values().next().value);
            updateBatch();
            grid.scrollTop = keepScroll ? scroll : 0;
        }

        function toggleBatch(next) {
            const previous = mode;
            mode = next;
            checked.clear();
            if (mode && options.has(session.selected)) checked.add(session.selected);
            dialog.toggleAttribute('data-frame-batch', !!mode);
            tools.hidden = wear.parentElement.hidden = !!mode;
            batch.hidden = batchActions.hidden = !mode;
            for (const button of batchActions.children) {
                button.hidden = ['image', 'pack'].includes(button.dataset.tool) !== (mode === 'export');
            }
            updateBatch();
            notice(mode === 'export' ? '单选可导出原图，压缩包会保留名字和分组' : mode ? '点选一款改名，可多选分组或删除自定义款' : '');
            if (mode) {
                history.pushState({ ...history.state, frameBatch: mode }, '');
                tool('done').focus({ preventScroll: true });
            } else {
                if (history.state?.frameBatch) history.back();
                tool(previous).focus({ preventScroll: true });
            }
        }

        function edit(trigger, titleText, build, save, action = '保存') {
            if (busy || saving || editor.open) return;
            origin = trigger;
            editor.setAttribute('aria-label', titleText);
            editor.querySelector('h2').textContent = titleText;
            submit.textContent = action;
            body.replaceChildren();
            notice('', warning);
            build();
            applyEdit = save;
            editor.showModal();
            history.pushState({ ...history.state, frameEditor: true }, '');
            body.scrollTop = 0;
        }

        function field(value, label) {
            const input = document.createElement('input');
            input.type = 'text';
            input.maxLength = 50;
            input.value = value;
            input.placeholder = label;
            input.setAttribute('aria-label', label);
            return input;
        }

        function editGroups(assign) {
            const rows = [];
            let fresh;
            function addRow(group = '', value = group) {
                const row = document.createElement('div');
                row.className = 'frame-group-row';
                const input = field(value, '分组名称');
                input.readOnly = assign && !!group;
                const check = document.createElement('input');
                if (assign) {
                    check.type = 'checkbox';
                    const hits = [...checked].filter(id => groupsOf(id).includes(group)).length;
                    check.checked = !group || hits === checked.size;
                    check.indeterminate = hits > 0 && !check.checked;
                    check.setAttribute('aria-label', '加入' + value);
                    row.append(check);
                }
                row.append(input);
                if (!assign) {
                    const removeGroup = document.createElement('button');
                    removeGroup.type = 'button';
                    removeGroup.textContent = '删组';
                    removeGroup.addEventListener('click', () => {
                        row.remove();
                        fresh.focus();
                    });
                    row.append(removeGroup);
                }
                rows.push({ group, check, input, row });
                body.insertBefore(row, fresh?.parentElement || null);
            }
            edit(tool(assign ? 'assign' : 'groups'), assign ? '设置分组 · 已选 ' + checked.size : '管理分组', () => {
                const help = document.createElement('p');
                help.textContent = assign ? '可同时勾选多个分组。横线表示部分已加入，保持原样即可。'
                    : '直接修改组名，保存后生效。删组会保留头像框和其他分组。';
                body.append(help);
                for (const group of library.groups) addRow(group);
                const create = document.createElement('div');
                create.className = 'frame-group-row';
                fresh = field('', '新分组名称');
                const add = document.createElement('button');
                add.type = 'button';
                add.textContent = '新建';
                add.addEventListener('click', () => {
                    if (!fresh.value.trim()) { fresh.focus(); return; }
                    addRow('', fresh.value);
                    fresh.value = '';
                    fresh.focus();
                    fresh.scrollIntoView({ block: 'nearest' });
                });
                create.append(fresh, add);
                body.append(create);
            }, async () => {
                if (fresh.value.trim()) {
                    addRow('', fresh.value);
                    fresh.value = '';
                }
                const active = rows.filter(item => item.row.isConnected);
                const groups = active.map(item => clean(item.input.value));
                if (groups.some(group => !group || sources.includes(group)) || new Set(groups).size !== groups.length) {
                    throw new Error('组名不能为空、重复或使用默认分类名');
                }
                const next = structuredClone(library);
                next.groups = groups;
                for (const id of new Set([...library.frames.keys(), ...(assign ? checked : [])])) {
                    const memberships = groups.filter((_, index) => {
                        const { group, check } = active[index];
                        if (assign && checked.has(id) && !check.indeterminate) return check.checked;
                        return groupsOf(id).includes(group);
                    });
                    next.frames.set(id, { ...next.frames.get(id), name: nameOf(id), groups: memberships });
                }
                const current = active.findIndex(item => item.group === filter.value);
                await persist(next);
                updateFilters();
                if (current >= 0) filter.value = groups[current];
                return '已保存分组';
            });
        }

        tool('rename').onclick = () => {
            const [id] = checked;
            const input = field(displayNameOf(id), '头像框名字');
            edit(tool('rename'), '修改头像框名字', () => body.append(input), async () => {
                const name = clean(input.value);
                if (!name) throw new Error('请填写名字');
                const next = structuredClone(library);
                next.frames.set(id, { ...next.frames.get(id), name, groups: groupsOf(id) });
                await persist(next);
                if (search.value && !name.toLowerCase().includes(search.value.trim().toLowerCase())) search.value = '';
                return '已改名为「' + name + '」';
            });
            input.select();
        };
        tool('delete').onclick = () => {
            const selected = [...checked];
            if (selected.some(id => !custom(id))) return;
            const inUse = [session.equipped, ...db.characters.flatMap(chat => [chat.myAvatarFrame, chat.characterAvatarFrame]),
                ...Object.values(db.moments?.avatarFrames || {})].some(value => checked.has(frameId(value)));
            if (inUse) { notice('选中的头像框还在佩戴，请先在对应私聊或动态里卸下'); return; }
            edit(tool('delete'), '删除自定义头像框', () => {
                body.textContent = '确定从本机删除选中的 ' + selected.length + ' 款头像框？所有分组都会移除这些图片，删除后无法恢复。';
            }, async () => {
                const next = structuredClone(library);
                for (const id of selected) next.frames.delete(id);
                await persist(next, new Map(), selected);
                if (checked.has(session.selected)) choose(session.equipped);
                checked.clear();
                return '已删除 ' + selected.length + ' 款头像框';
            }, '确认删除');
        };

        editor.querySelector('form').onsubmit = event => {
            event.preventDefault();
            run(async () => {
                const message = await applyEdit();
                editor.close();
                if (origin === adjust) {
                    dialog.close();
                    return;
                }
                renderGrid(true);
                if (session.ready) describePreview();
                return message;
            }, '保存失败，请重试');
        };
        tool('cancel').onclick = () => { if (!busy) editor.close(); };
        editor.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
        editor.addEventListener('close', () => {
            if (origin === adjust) {
                editor.classList.remove('frame-adjuster');
                body.replaceChildren();
                applyEdit = null;
            }
            if (!dialog.open) return;
            if (history.state?.frameEditor) history.back();
            (origin.disabled ? tool('done') : origin).focus({ preventScroll: true });
        });
        let editorBackdrop = false;
        editor.onpointerdown = event => { editorBackdrop = event.target === editor; };
        editor.onclick = event => {
            if (!busy && editorBackdrop && event.target === editor) editor.close();
            editorBackdrop = false;
        };
        tool('groups').onclick = () => editGroups(false);
        tool('assign').onclick = () => editGroups(true);
        tool('manage').onclick = () => toggleBatch('manage');
        tool('export').onclick = () => toggleBatch('export');
        tool('done').onclick = () => toggleBatch('');
        tool('all').onclick = () => {
            const all = [...options.keys()].every(id => checked.has(id));
            for (const id of options.keys()) all ? checked.delete(id) : checked.add(id);
            updateBatch();
        };
        filter.onchange = search.oninput = () => {
            if (!busy) notice();
            renderGrid();
        };
        for (const pack of [false, true]) {
            const input = tools.querySelector(pack ? 'input:not([multiple])' : 'input[multiple]');
            tool(pack ? 'import' : 'upload').onclick = () => input.click();
            input.onchange = () => {
                const files = Array.from(input.files);
                input.value = '';
                if (!files.length) return;
                run(async () => {
                    const result = pack ? await importPack(files[0])
                        : await importFiles(files.map(file => ({ name: file.name, read: () => file })));
                    if (!dialog.open) return;
                    updateFilters();
                    search.value = '';
                    filter.value = '全部';
                    choose(result.first);
                    renderGrid();
                    reveal(result.first);
                    return result.message;
                }, pack ? '导入失败，请选择有效的头像框 ZIP 压缩包' : '上传失败，请检查图片或本机剩余空间');
            };
            tool(pack ? 'pack' : 'image').onclick = () => run(async () => {
                const { blob, filename } = await exportFiles([...checked], pack);
                if (!dialog.open) return;
                // The shared standalone iOS save panel mounts under body, below this modal.
                // Keep its download/share choices inside the current dialog instead.
                if (navigator.standalone || (matchMedia('(display-mode: standalone)').matches &&
                    (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)))) {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = filename;
                    link.textContent = '保存 ' + filename;
                    link.target = '_blank';
                    editDownload(link, blob, filename);
                    editor.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000), { once: true });
                    return;
                }
                const sent = await OvoFileDownload.save(blob, filename);
                return sent ? '已发起下载，请查看下载列表' : '未完成下载';
            }, '导出失败，请检查图片是否可用');
        }

        function editDownload(link, blob, filename) {
            body.replaceChildren(link);
            editor.setAttribute('aria-label', '保存头像框');
            editor.querySelector('h2').textContent = '保存头像框';
            notice('', warning);
            origin = tool(filename.endsWith('.zip') ? 'pack' : 'image');
            submit.hidden = true;
            tool('cancel').textContent = '完成';
            const files = [new File([blob], filename, { type: blob.type })];
            if (navigator.share && navigator.canShare?.({ files })) {
                const share = document.createElement('button');
                share.type = 'button';
                share.textContent = '系统分享';
                share.onclick = () => navigator.share({ files }).catch(() => notice('未完成分享', warning));
                body.append(share);
            }
            editor.addEventListener('close', () => {
                submit.hidden = false;
                tool('cancel').textContent = '取消';
            }, { once: true });
            editor.showModal();
            history.pushState({ ...history.state, frameEditor: true }, '');
        }

        function reveal(id) {
            const option = options.get(id);
            if (option) grid.scrollTop = Math.max(0, option.offsetTop - grid.clientHeight / 2 + option.offsetHeight / 2);
        }

        function openAdjustment() {
            if (!session.ready || mode) return;
            let draft = session.fit;
            const id = session.selected;
            edit(adjust, '调整头像框', () => {
                editor.classList.add('frame-adjuster');
                body.append(dialog.querySelector('.frame-adjust-template').content.cloneNode(true));
                const stage = body.querySelector('.frame-adjust-stage');
                const slot = preview.cloneNode(true);
                stage.append(slot);
                const reset = body.querySelector('.ovo-avatar-frame-reset');
                const sliders = body.querySelectorAll('input[type=range]');
                function change(value) {
                    if (busy) return;
                    draft = frameFit(value);
                    applyFit(slot, draft);
                    reset.disabled = sameFit(draft, defaultFit);
                    for (const slider of sliders) {
                        const n = draft[slider.name];
                        const text = (slider.name !== 'size' && n > 0 ? '+' : '') + n + '%';
                        slider.value = n;
                        slider.setAttribute('aria-valuetext', text);
                        slider.nextElementSibling.textContent = text;
                    }
                }
                for (const slider of sliders) {
                    slider.min = slider.name === 'size' ? minSize : -maxOffset;
                    slider.max = slider.name === 'size' ? maxSize : maxOffset;
                    slider.addEventListener('input', () => change({ ...draft, [slider.name]: slider.valueAsNumber }));
                }
                reset.onclick = () => {
                    change(defaultFit);
                    sliders[0].focus({ preventScroll: true });
                };
                bindFrameGestures(stage, slot, () => draft, change);
                change(draft);
            }, () => saveSelection(id, draft), id === session.equipped ? '保存' : '保存并戴上');
        }

        function wearingSelection() {
            return session.selected === session.equipped && sameFit(session.fit, session.equippedFit);
        }

        function refreshActions() {
            const { equipped, selected, ready, fit } = session;
            const worn = wearingSelection();
            wear.textContent = selected && worn ? '已戴上' : selected && selected === equipped ? '保存' : '戴上';
            wear.disabled = saving || !ready || worn;
            adjust.disabled = saving || !ready;
            remove.disabled = saving || !equipped;
            sizeInput.disabled = saving || !selected;
            sizeReset.disabled = sizeInput.disabled || sameFit(fit, defaultFit);
        }

        function updatePreviewFit(fit) {
            session.fit = fit;
            applyFit(preview, fit);
            const { size } = fit;
            sizeInput.value = size;
            sizeInput.setAttribute('aria-valuetext', `${size}%`);
            sizeOutput.textContent = `${size}%`;
        }

        function describePreview() {
            const { selected } = session;
            const worn = wearingSelection();
            const type = custom(selected) ? '' : optionType(selected) + '头像框';
            status.textContent = [worn ? '已戴上' : '试戴中', type, displayNameOf(selected)].filter(Boolean).join(' · ');
        }

        function choose(id) {
            const { equipped, equippedFit } = session;
            const fit = id === session.selected ? session.fit : id === equipped ? equippedFit : frameFit(session.memory?.[id]);
            session.selected = id;
            session.ready = false;
            for (const [item, button] of options) button.setAttribute('aria-pressed', String(item === id));
            const art = setFrame(preview, { id, ...fit });
            updatePreviewFit(fit);
            refreshActions();
            status.textContent = id ? '加载中…' : '点一个头像框试戴';
            if (!art) return;
            art.decode().then(() => {
                if (!dialog.open || !preview.contains(art)) return;
                session.ready = true;
                describePreview();
                refreshActions();
            }).catch(() => {
                if (dialog.open && preview.contains(art)) status.textContent = '头像框加载失败，点选后重试';
            });
        }

        function moveFocus(option, focus = false) {
            grid.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
            option.tabIndex = 0;
            if (focus) option.focus();
        }

        async function open({ trigger, heading, avatar, initials = '', radius = '', adjustable = false, equipped: frame, memory = {}, save }) {
            await ready;
            if (session || saving || returning || busy) return;
            const equipped = frameId(frame);
            const equippedFit = equipped ? frameFit(frame) : defaultFit;
            session = { equipped, equippedFit, memory, save, trigger, marker: ++historyMarker };
            title.textContent = heading;
            sizeControls.hidden = !adjustable;
            // Keep the grid still when switching between fitted and untouched choices.
            dialog.toggleAttribute('data-adjust-frame-size', adjustable || !sameFit(equippedFit, defaultFit)
                || Object.keys(memory || {}).length > 0);
            fallback.textContent = initials;
            photo.hidden = !avatar;
            fallback.hidden = Boolean(avatar);
            if (avatar) photo.src = avatar;
            else photo.removeAttribute('src');
            preview.style.borderRadius = radius;
            search.value = '';
            updateFilters();
            filter.value = '全部';
            notice(storageError ? '无法访问本地头像框，仍可试戴内置款' : '');
            renderGrid();
            choose(equipped);
            pressedBackdrop = false;
            dialog.showModal();
            reveal(equipped);
            history.pushState({ ...history.state, [historyKey]: session.marker }, '');
        }

        async function saveSelection(id, fit) {
            // The active frame carries its own fit. Remember only adjusted, inactive frames.
            const { equipped, equippedFit, save } = session;
            const memory = { ...session.memory };
            if (equipped && !sameFit(equippedFit, defaultFit)) memory[equipped] = equippedFit;
            delete memory[id];
            if (!await save(id ? { id, ...fit } : null, memory)) throw new Error('保存失败，请重试');
        }

        async function commit(id) {
            if (saving || busy) return;
            saving = true;
            refreshActions();
            status.textContent = '正在保存…';
            try {
                await saveSelection(id, session.fit);
            } catch (error) {
                console.error('Avatar frame save failed:', error);
                saving = false;
                if (dialog.open) {
                    status.textContent = '保存失败，请重试';
                    refreshActions();
                } else showToast('头像框保存失败，请重试');
                return;
            }
            saving = false;
            if (dialog.open) dialog.close();
        }

        for (const [side, { field, title: heading }] of Object.entries(sides)) {
            const trigger = document.getElementById(`setting-${side}-avatar-frame`);
            trigger?.addEventListener('click', () => {
                if (currentChatType !== 'private') return;
                const chat = db.characters.find(character => character.id === currentChatId);
                if (!chat) return;
                const avatar = document.getElementById(`setting-${side}-avatar-preview`);
                const room = document.getElementById('chat-room-screen');
                const radius = room.dataset.ovoBeauty === 'live' ? '--obr-avatar' : '--chat-avatar-radius';
                open({
                    trigger, heading, equipped: chat[field], avatar: avatar.getAttribute('src'),
                    memory: chat[field + 'Adjustments'],
                    radius: getComputedStyle(room).getPropertyValue(radius).trim(),
                    save: (frame, memory) => saveChatFrame(chat, field, frame, memory),
                });
            });
        }
        photo.addEventListener('error', () => {
            photo.hidden = true;
            fallback.hidden = false;
        });
        function changeFit(fit) {
            updatePreviewFit(fit);
            if (session.ready) describePreview();
            refreshActions();
        }
        sizeInput.addEventListener('input', () => changeFit({ ...session.fit, size: sizeInput.valueAsNumber }));
        sizeReset.addEventListener('click', () => {
            changeFit(defaultFit);
            sizeInput.focus({ preventScroll: true });
        });
        function dismiss() {
            if (busy || saving || editor.open) return;
            if (mode) toggleBatch('');
            else dialog.close();
        }
        dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
        dialog.addEventListener('click', event => {
            if (busy || saving) { event.preventDefault(); event.stopImmediatePropagation(); }
        }, true);
        dialog.querySelector('.ovo-avatar-frame-close').addEventListener('click', dismiss);
        adjust.addEventListener('click', openAdjustment);
        wear.addEventListener('click', () => commit(session.selected));
        remove.addEventListener('click', () => commit(0));
        grid.addEventListener('click', event => {
            const option = event.target.closest('[data-choice]');
            if (!option || saving) return;
            moveFocus(option);
            const id = frameId(option.dataset.choice);
            if (mode) {
                if (checked.has(id)) checked.delete(id);
                else checked.add(id);
                updateBatch();
            } else {
                notice();
                choose(id);
            }
        });
        grid.addEventListener('keydown', event => {
            const option = event.target.closest('[data-choice]');
            if (!option) return;
            const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
            const items = Array.from(options.values());
            const index = items.indexOf(option);
            const nextIndex = {
                ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - columns, ArrowDown: index + columns,
                Home: 0, End: items.length - 1,
            }[event.key];
            if (nextIndex === undefined) return;
            event.preventDefault();
            moveFocus(items[Math.max(0, Math.min(items.length - 1, nextIndex))], true);
        });
        dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
        dialog.addEventListener('click', event => {
            if (pressedBackdrop && event.target === dialog) dismiss();
            pressedBackdrop = false;
        });
        dialog.addEventListener('close', () => {
            const { trigger, marker } = session;
            if (editor.open) editor.close();
            if (mode) toggleBatch('');
            session = null;
            visiblePreviews.disconnect();
            visiblePreviews.takeRecords();
            for (const option of playing) setPlaying(option, false);
            setFrame(preview, 0);
            if (history.state?.[historyKey] === marker) {
                returning = true;
                // Saving from the adjustment dialog closes both layers in one action.
                history.go(history.state.frameEditor ? -2 : -1);
            }
            trigger.focus({ preventScroll: true });
        });
        window.addEventListener('popstate', event => {
            returning = false;
            if (!dialog.open) return;
            if (busy || saving) {
                history.pushState({ ...history.state, [historyKey]: session.marker,
                    frameBatch: mode || undefined, frameEditor: editor.open || undefined }, '');
                return;
            }
            if (event.state?.[historyKey] !== session.marker) dialog.close();
            else if (editor.open && !event.state.frameEditor) editor.close();
            else if (mode && !event.state.frameBatch) toggleBatch('');
        });
        showPicker = open;
        return showPicker;
    }

    async function saveChatFrame(chat, field, frame, memory) {
        const memoryField = field + 'Adjustments';
        const before = chat[field];
        const oldMemory = chat[memoryField];
        if (frame) chat[field] = sameFit(frame, defaultFit) ? frame.id : frame;
        else delete chat[field];
        if (Object.keys(memory).length) chat[memoryField] = memory;
        else delete chat[memoryField];
        let saved;
        try { saved = await saveCharacter(chat.id); }
        finally {
            if (!saved) {
                if (before === undefined) delete chat[field];
                else chat[field] = before;
                if (oldMemory === undefined) delete chat[memoryField];
                else chat[memoryField] = oldMemory;
            }
        }
        if (saved && currentChatType === 'private' && currentChatId === chat.id) {
            updateSettings(chat);
            updateMessages(document.getElementById('message-area'), chat);
        }
        return saved;
    }

    return { decorate, openPicker: config => setupPicker()?.(config), setupPicker, updateMessages, updateSettings };
})();
