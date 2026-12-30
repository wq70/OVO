const openDatabase = new Promise((resolve, reject) => {
    const request = indexedDB.open('ovo-reading', 2);
    request.onupgradeneeded = event => {
        const pairs = request.result.createObjectStore('pairs', { keyPath: ['bookId', 'chatId'] });
        pairs.createIndex('book', 'bookId');
        pairs.createIndex('chat', 'chatId');
        request.result.createObjectStore('styles');
        if (event.oldVersion >= 1) return;
        request.result.createObjectStore('books', { keyPath: 'id' });
        request.result.createObjectStore('contents', { keyPath: 'id' });
        request.result.createObjectStore('days', { keyPath: 'id' });
    };
    request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
    };
    request.onblocked = () => reject(new Error('请先关闭其他打开旧书架的页面，再刷新这里。'));
    request.onerror = () => reject(request.error);
});

function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function commit(names, write) {
    const db = await openDatabase;
    const transaction = db.transaction(names, 'readwrite');
    return new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error || new Error('保存失败'));
        write(transaction);
    });
}

async function read(name, key) {
    const db = await openDatabase;
    const store = db.transaction(name).objectStore(name);
    return result(key === undefined ? store.getAll() : store.get(key));
}

export const books = () => read('books');
export const book = id => read('books', id);
export const content = id => read('contents', id);
export const localDay = () => new Date().toLocaleDateString('sv-SE');
export const readingMinutes = async () => Math.floor(((await read('days', localDay()))?.seconds || 0) / 60);

export async function saveBook(data, body, id = crypto.randomUUID?.() || `book-${Date.now()}-${Math.random().toString(36).slice(2)}`) {
    const record = { position: 0, offset: 0, progress: 0, bookmarks: [], addedAt: Date.now(), lastRead: 0, ...data, id };
    await commit(['books', 'contents'], transaction => {
        transaction.objectStore('books').put(record);
        transaction.objectStore('contents').put({ ...body, id });
    });
    return record;
}

export function changeBook(id, changes) {
    return commit(['books'], transaction => {
        const store = transaction.objectStore('books');
        const request = store.get(id);
        request.onsuccess = () => {
            if (request.result) store.put({ ...request.result, ...changes });
        };
    });
}

export function cacheChapter(id, index, html) {
    return commit(['contents'], transaction => {
        const store = transaction.objectStore('contents');
        const request = store.get(id);
        request.onsuccess = () => {
            const record = request.result;
            if (record?.chapters?.[index]) {
                record.chapters[index].html = html;
                store.put(record);
            }
        };
    });
}

export function addReadingTime(seconds) {
    if (seconds < 1) return Promise.resolve();
    return commit(['days'], transaction => {
        const store = transaction.objectStore('days');
        const id = localDay();
        const request = store.get(id);
        request.onsuccess = () => store.put({ id, seconds: (request.result?.seconds || 0) + seconds });
    });
}

export function removeBook(id) {
    return removeBooks([id]);
}

export function removeBooks(ids) {
    return commit(['books', 'contents', 'pairs'], transaction => {
        const pairs = transaction.objectStore('pairs');
        for (const id of ids) {
            const keys = pairs.index('book').getAllKeys(id);
            keys.onsuccess = () => keys.result.forEach(key => pairs.delete(key));
        }
        const books = transaction.objectStore('books');
        const contents = transaction.objectStore('contents');
        for (const id of ids) {
            books.delete(id);
            contents.delete(id);
        }
    });
}

export const pair = (bookId, chatId) => read('pairs', [bookId, chatId]);
export async function pairsFor(chatId) {
    const db = await openDatabase;
    const store = db.transaction('pairs').objectStore('pairs');
    const rows = await result(chatId == null ? store.getAll() : store.index('chat').getAll(chatId));
    return rows.sort((a, b) => b.updated - a.updated);
}
export function savePair(pair) {
    pair.updated = Date.now();
    const snapshot = structuredClone(pair);
    return commit(['books', 'pairs'], transaction => {
        const key = transaction.objectStore('books').getKey(snapshot.bookId);
        key.onsuccess = () => {
            if (key.result != null) transaction.objectStore('pairs').put(snapshot);
        };
    });
}
export const readStyles = () => read('styles', 'preferences');
export const saveStyles = value => commit(['styles'], tx => tx.objectStore('styles').put(value, 'preferences'));
