const LEGACY_WORLD_BOOK_ID = 'legacy';
const LEGACY_WORLD_BOOK_PREFIX = 'legacy:';
const LEGACY_AGGREGATE_NAME = '旧世界书';
const DEFAULT_WORLD_BOOK_WEIGHT = 100;
let currentWorldBookCollectionId = null;

function worldBookCategoryPath(value) {
    if (typeof value !== 'string') return '未分类';
    return value.split(/[\/\\]/).map(part => part.trim()).filter(Boolean).join('/') || '未分类';
}

function worldBookEscape(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function worldBookAuthor(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function worldBookCover(value) {
    return typeof value === 'string' && /^data:image\/(?:avif|bmp|gif|jpeg|png|webp|x-icon|x-ms-bmp);base64,[A-Za-z0-9+/]/i.test(value)
        ? value : '';
}

function worldBookPresentation(book) {
    const author = worldBookAuthor(book?.author);
    const cover = worldBookCover(book?.cover);
    return { ...(author ? { author } : {}), ...(cover ? { cover } : {}) };
}

async function decodeWorldBookCover(cover) {
    if (!worldBookCover(cover)) throw new Error('封面图片格式无效');
    const image = new Image();
    image.src = cover;
    await image.decode();
}

function worldBookMatchesSearch(entry, keyword) {
    return [entry.name, worldBookCategoryPath(entry.category), typeof entry.content === 'string' ? entry.content : '',
        ...(Array.isArray(entry.tags) ? entry.tags : []),
        ...(Array.isArray(entry.keywords) ? entry.keywords : [])]
        .some(value => String(value ?? '').toLowerCase().includes(keyword));
}

function worldBookCollectionId(book) {
    if (typeof book.collectionId === 'string' && book.collectionId) return book.collectionId;
    // The former shelf stored its book names as the first segment of each entry's category.
    const [name] = worldBookCategoryPath(book.category).split('/', 1);
    return name === '未分类' ? LEGACY_WORLD_BOOK_ID : LEGACY_WORLD_BOOK_PREFIX + name;
}

function worldBookGroups() {
    return Array.isArray(db.worldBookGroups) ? db.worldBookGroups.filter(group =>
        typeof group?.id === 'string' && group.id && typeof group.name === 'string') : [];
}

function worldBookGroupId(book) {
    return worldBookGroups().some(group => group.id === book?.groupId) ? book.groupId : '';
}

let indexedWorldBookCollections;
let worldBookCollectionDisabled = new Map();

function isWorldBookEntryEnabled(entry) {
    if (!entry || entry.disabled) return false;
    if (indexedWorldBookCollections !== db.worldBookCollections) {
        indexedWorldBookCollections = db.worldBookCollections;
        worldBookCollectionDisabled = new Map((Array.isArray(indexedWorldBookCollections) ? indexedWorldBookCollections : [])
            .filter(book => typeof book?.id === 'string' && typeof book.name === 'string')
            .map(book => [book.id, book.disabled === true]));
    }
    const id = worldBookCollectionId(entry);
    return !(worldBookCollectionDisabled.get(id) ??
        (id.startsWith(LEGACY_WORLD_BOOK_PREFIX) && worldBookCollectionDisabled.get(LEGACY_WORLD_BOOK_ID)));
}

function worldBookCollectionCatalog(entries, metadata, unnamedTitle) {
    const collections = new Map((Array.isArray(metadata) ? metadata : [])
        .filter(collection => typeof collection?.id === 'string' && typeof collection.name === 'string')
        .map(collection => [collection.id, collection]));
    const aggregate = collections.get(LEGACY_WORLD_BOOK_ID);
    if (aggregate?.name === LEGACY_AGGREGATE_NAME) collections.delete(LEGACY_WORLD_BOOK_ID);
    for (const entry of entries) {
        const id = worldBookCollectionId(entry);
        if (collections.has(id)) continue;
        const restoredName = id.startsWith(LEGACY_WORLD_BOOK_PREFIX) ? id.slice(LEGACY_WORLD_BOOK_PREFIX.length) : '';
        const inherited = restoredName || id === LEGACY_WORLD_BOOK_ID ? aggregate : undefined;
        collections.set(id, {
            id,
            name: restoredName || unnamedTitle,
            ...(inherited?.groupId ? { groupId: inherited.groupId } : {}),
            ...(inherited?.disabled === true ? { disabled: true } : {})
        });
    }
    return collections;
}

function worldBookCollections() {
    return [...worldBookCollectionCatalog(db.worldBooks, db.worldBookCollections, '未命名世界书').values()];
}

function worldBookEntries(collectionId = currentWorldBookCollectionId) {
    return db.worldBooks.filter(book => worldBookCollectionId(book) === collectionId);
}

function worldBookName(collectionId = currentWorldBookCollectionId) {
    return worldBookCollections().find(collection => collection.id === collectionId)?.name || '世界书';
}

function newWorldBookId() {
    return 'wb_' + (crypto.randomUUID?.() || (Date.now() + '_' + Math.random().toString(36).slice(2)));
}

function worldBookListValues(value) {
    const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，]/) : [];
    return list.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean);
}

function normalizeWorldBookWeight(value) {
    const weight = typeof value === 'string' && value.trim() ? Number(value) : value;
    return Number.isFinite(weight) ? weight : DEFAULT_WORLD_BOOK_WEIGHT;
}

function isWorldBookWeightEnabled(entry) {
    if (typeof entry?.weightEnabled === 'boolean') return entry.weightEnabled;
    return normalizeWorldBookWeight(entry?.weight) !== DEFAULT_WORLD_BOOK_WEIGHT;
}

function worldBookInjectionWeight(entry) {
    return entry?.weightEnabled === false ? DEFAULT_WORLD_BOOK_WEIGHT : normalizeWorldBookWeight(entry?.weight);
}

async function saveWorldBookChanges({ puts = [], removes = [], collections, groups } = {}) {
    const removedIds = new Set(removes);
    try {
        await queueWorldBookStorage(async () => {
            await dexieDB.transaction('rw', dexieDB.worldBooks, dexieDB.globalSettings, async () => {
                if (puts.length) await dexieDB.worldBooks.bulkPut(puts);
                if (removes.length) await dexieDB.worldBooks.bulkDelete(removes);
                if (collections) await dexieDB.globalSettings.put({ key: 'worldBookCollections', value: collections });
                if (groups) await dexieDB.globalSettings.put({ key: 'worldBookGroups', value: groups });
            });
            const updates = new Map(puts.map(book => [book.id, book]));
            db.worldBooks = db.worldBooks.filter(book => !removedIds.has(book.id)).map(book => {
                const updated = updates.get(book.id);
                updates.delete(book.id);
                return updated || book;
            }).concat([...updates.values()]);
            if (collections) db.worldBookCollections = collections;
            if (groups) db.worldBookGroups = groups;
        });
    } catch (error) {
        console.error('世界书保存失败', error);
        showToast('世界书保存失败，可以重试');
        return false;
    }
    window.ChatTokenStats?.changed(null);
    if (removes.length) {
        // Bindings reference the entry ID. Moving or renaming an entry never changes that ID.
        for (const chat of [...db.characters, ...db.groups]) {
            if (Array.isArray(chat.worldBookIds)) chat.worldBookIds = chat.worldBookIds.filter(id => !removedIds.has(id));
        }
        await saveData();
    }
    return true;
}

function importWorldBookPosition(value) {
    if (value === 'middle') return value;
    if ([1, '1', 'after', 'after_char'].includes(value)) return 'after';
    return 'before';
}

function parseWorldBookImport(data, fallbackName) {
    const characterBook = data?.character_book || data?.data?.character_book;
    const title = [characterBook?.name, data?.name, data?.title, data?.data?.name, data?.character_name]
        .find(value => typeof value === 'string' && value.trim())?.trim() || fallbackName;
    const author = [characterBook?.author, data?.author, data?.data?.author].map(worldBookAuthor).find(Boolean);
    const cover = [characterBook?.cover, data?.cover, data?.data?.cover].map(worldBookCover).find(Boolean);
    const presentation = worldBookPresentation({ author, cover });
    if (Array.isArray(data?.custom_entries)) {
        const entries = data.custom_entries.filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry));
        const catalog = worldBookCollectionCatalog(entries, data.world_book_collections, title);
        const books = new Map([...catalog].map(([id, book]) => [id, {
            name: book.name.trim() || title, groupId: book.groupId, disabled: book.disabled === true,
            ...(catalog.size === 1 ? presentation : {}), ...worldBookPresentation(book), entries: []
        }]));
        for (const entry of entries) books.get(worldBookCollectionId(entry)).entries.push(entry);
        return [...books.values()];
    }

    const entries = [];
    let needsReview = 0;
    const add = (entry, category = '') => {
        if (!entry || typeof entry !== 'object') return;
        const content = entry.content ?? entry.text;
        if (typeof content !== 'string' || !content.trim()) return;
        const name = entry.comment || entry.name || entry.title;
        const keywords = worldBookListValues(entry.keywords ?? entry.key ?? entry.keys);
        const alwaysOn = entry.alwaysOn ?? entry.constant ?? (keywords.length === 0);
        const position = entry.position ?? entry.extensions?.position;
        const order = entry.weight ?? entry.order ?? entry.insertion_order;
        const secondaryKeywords = worldBookListValues(entry.keysecondary ?? entry.secondary_keys);
        const probability = entry.probability ?? entry.extensions?.probability;
        const probabilistic = (entry.useProbability ?? entry.extensions?.useProbability) !== false &&
            probability != null && Number(probability) < 100;
        const unsupportedPosition = position != null &&
            ![0, '0', 1, '1', 'before', 'middle', 'after', 'before_char', 'after_char'].includes(position);
        const needsManualReview = unsupportedPosition ||
            ((entry.selective ?? true) && secondaryKeywords.length > 0) || probabilistic;
        if (needsManualReview) needsReview++;
        entries.push({
            name: typeof name === 'string' && name.trim() ? name.trim() : '未命名条目',
            content,
            category: typeof (entry.category ?? entry.categoryName) === 'string' ? entry.category ?? entry.categoryName : category,
            tags: worldBookListValues(entry.tags),
            keywords,
            alwaysOn: alwaysOn !== false,
            position: importWorldBookPosition(position),
            weight: normalizeWorldBookWeight(order),
            ...(typeof entry.weightEnabled === 'boolean' ? { weightEnabled: entry.weightEnabled } : {}),
            isGlobal: entry.isGlobal === true,
            disabled: needsManualReview || entry.disabled === true || entry.disable === true || entry.enabled === false,
            ...(needsManualReview ? { sourceRules: {
                position,
                depth: entry.depth ?? entry.extensions?.depth,
                secondaryKeywords,
                selectiveLogic: entry.selectiveLogic ?? entry.extensions?.selectiveLogic,
                probability
            } } : {})
        });
    };
    const addCategories = (categories, parent = '') => {
        categories.forEach(category => {
            if (!category || typeof category !== 'object') return;
            const path = [parent, category.name || category.title || '未分类'].filter(Boolean).join('/');
            const items = category.entries || category.items;
            if (Array.isArray(items)) items.forEach(item => add(item, path));
            const children = category.categories || category.children;
            if (Array.isArray(children)) addCategories(children, path);
        });
    };

    if (Array.isArray(data)) data.forEach(entry => add(entry));
    else if (Array.isArray(data?.categories) && data.categories.length) addCategories(data.categories);
    else {
        const source = characterBook?.entries ?? data?.entries;
        if (source && typeof source === 'object') Object.values(source).forEach(entry => add(entry));
    }
    return entries.length ? [{ name: title, ...presentation, entries, needsReview }] : [];
}

async function readWorldBookImport(file) {
    const dot = file.name.lastIndexOf('.');
    const extension = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : '';
    const name = (dot > 0 ? file.name.slice(0, dot) : file.name).trim() || '导入的世界书';
    if (extension === 'json') {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        let data;
        try { data = JSON.parse(text); } catch { throw new Error('JSON 格式无效'); }
        const groups = Array.isArray(data?.world_book_groups) ? data.world_book_groups.filter(group =>
            typeof group?.id === 'string' && group.id && typeof group.name === 'string' && group.name.trim()) : [];
        const books = parseWorldBookImport(data, name);
        for (const book of books) {
            if (!book.cover) continue;
            try { await decodeWorldBookCover(book.cover); } catch { delete book.cover; }
        }
        return { books, groups };
    }
    if (extension !== 'txt' && extension !== 'docx') throw new Error('仅支持 TXT、JSON、DOCX');
    const content = (extension === 'docx' ? await parseDocxFile(file) : await file.text()).trim();
    return { groups: [], books: content
        ? [{ name, entries: [{ name: content.split(/\r?\n/)[0].trim() || name, content, category: '', position: 'before' }] }] : [] };
}

function worldBookImportKey(entry) {
    return JSON.stringify([entry.name, entry.content, worldBookCategoryPath(entry.category),
        entry.position || 'before', !!entry.isGlobal, !!entry.disabled, entry.alwaysOn !== false,
        normalizeWorldBookWeight(entry.weight), isWorldBookWeightEnabled(entry),
        worldBookListValues(entry.keywords), worldBookListValues(entry.tags), entry.sourceRules]);
}

async function applyWorldBookImport({ books, groups: sourceGroups }, targetId, newName, targetGroupId = null) {
    const collections = worldBookCollections();
    const groupIds = new Map();
    const groups = worldBookGroups();
    if (!targetId && targetGroupId === null) {
        for (const group of sourceGroups) {
            if (groupIds.has(group.id)) continue;
            const id = newWorldBookId();
            groupIds.set(group.id, id);
            groups.push({ id, name: group.name });
        }
    }
    const updates = [];
    let duplicates = 0;
    let firstId = targetId;
    let collectionsChanged = !targetId;
    if (targetId && books.length === 1) {
        const index = collections.findIndex(book => book.id === targetId);
        if (index !== -1) {
            const target = collections[index];
            const incoming = worldBookPresentation(books[0]);
            if (worldBookAuthor(target.author)) delete incoming.author;
            if (worldBookCover(target.cover)) delete incoming.cover;
            if (Object.keys(incoming).length) {
                collections[index] = { ...target, ...incoming };
                collectionsChanged = true;
            }
        }
    }
    const existing = new Set(targetId ? worldBookEntries(targetId).map(worldBookImportKey) : []);
    for (const book of books) {
        const id = targetId || newWorldBookId();
        if (!targetId) {
            const groupId = targetGroupId ?? groupIds.get(book.groupId);
            collections.push({ id, name: books.length === 1 ? newName : book.name,
                ...(groupId ? { groupId } : {}), ...(book.disabled ? { disabled: true } : {}),
                ...worldBookPresentation(book) });
            firstId ||= id;
        }
        for (const entry of book.entries) {
            const key = worldBookImportKey(entry);
            if (targetId && existing.has(key)) {
                duplicates++;
                continue;
            }
            if (targetId) existing.add(key);
            updates.push({ ...entry, id: newWorldBookId(), collectionId: id });
        }
    }
    if (!await saveWorldBookChanges({ puts: updates, collections: collectionsChanged ? collections : undefined,
        groups: groupIds.size ? groups : undefined })) return false;
    if (targetGroupId !== null) setWorldBookGroupCollapsed(targetGroupId, false);
    if (!targetId) document.getElementById('world-book-search-input').value = '';
    showToast((books.length ? '已导入 ' + updates.length + ' 条' : '已导入 ' + groupIds.size + ' 个分组') +
        (duplicates ? '，跳过 ' + duplicates + ' 条重复内容' : ''));
    if (!targetId && (books.length !== 1 || groupIds.size > 1)) openWorldBookShelf();
    else openWorldBookCollection(firstId);
    return true;
}

async function exportWorldBooks(entries, filename, collections, groups) {
    if (!entries.length && !collections?.length && !groups?.length) {
        showToast('没有可导出的世界书');
        return false;
    }
    const ids = new Set(entries.map(worldBookCollectionId));
    const metadata = collections || worldBookCollections().filter(collection => ids.has(collection.id));
    const groupIds = new Set(metadata.map(book => book.groupId));
    const groupMetadata = groups || worldBookGroups().filter(group => groupIds.has(group.id));
    const disabledIds = new Set(metadata.filter(book => book.disabled === true).map(book => book.id));
    const author = metadata.length === 1 ? worldBookAuthor(metadata[0].author) : '';
    const exportData = {
        world_book_collections: metadata,
        ...(groupMetadata.length ? { world_book_groups: groupMetadata } : {}),
        custom_entries: entries,
        character_book: {
            ...(author ? { author } : {}),
            entries: entries.map(entry => ({
                comment: entry.name,
                content: entry.content,
                keys: worldBookListValues(entry.keywords),
                constant: entry.alwaysOn !== false,
                enabled: !entry.disabled && !disabledIds.has(worldBookCollectionId(entry)),
                position: entry.position === 'after' ? 'after_char' : 'before_char',
                insertion_order: worldBookInjectionWeight(entry)
            }))
        }
    };
    const safeName = filename.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_');
    return OvoFileDownload.save(new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }), safeName + '.json');
}
