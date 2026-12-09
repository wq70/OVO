const openDatabase = new Promise((resolve, reject) => {
    const request = indexedDB.open('ovo-reading', 1);
    request.onupgradeneeded = () => {
        request.result.createObjectStore('books', { keyPath: 'id' });
        request.result.createObjectStore('contents', { keyPath: 'id' });
        request.result.createObjectStore('days', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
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
    return commit(['books', 'contents'], transaction => {
        const books = transaction.objectStore('books');
        const contents = transaction.objectStore('contents');
        for (const id of ids) {
            books.delete(id);
            contents.delete(id);
        }
    });
}
