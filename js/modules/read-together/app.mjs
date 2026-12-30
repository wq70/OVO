export { openPdf } from './formats.mjs';
export { convertOffice } from './office.mjs';
import { createCompanion } from './companion.mjs';
import * as library from './library.mjs';
import { acceptedFiles, ebookPage, extension, importChoices, openDjvu, openEbook, openPdf, prepare } from './formats.mjs';
import { getOnlineBook, getOnlineChapter, getWikiChapter, onlineBookId, searchBooks } from './sources.mjs';

const shelfId = 'read-together-app';
const readerId = 'reading-reader-screen';
const get = id => document.getElementById(id);
const shelf = get(shelfId);
const reader = get(readerId);
const shelfScroller = shelf.querySelector('.reading-scroll');
const grid = get('reading-grid');
const feature = get('reading-feature');
const shelfSearch = get('reading-filter');
const onlineButton = get('reading-online');
const importButton = get('reading-import');
const selectMode = get('reading-select-mode');
const selectionBar = get('reading-selection');
const selectAll = get('reading-select-all');
const deleteSelected = get('reading-delete-selected');
const selectionCount = get('reading-selected-count');
const filePicker = get('reading-file-picker');
const page = get('reading-page');
const scroller = get('reading-page-scroll');
const pageStatus = get('reading-page-status');
const dateCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const dialogs = [];
const coverUrls = [];
const selectedIds = new Set();
let pageUrl;
let records = [];
let bookTiles = [];
let addTile;
let filter = 'all';
let selecting = false;
let selectedBook = null;
let activeReader = null;
let activeScreen = null;
let lastBookButton = null;
let shelfOffset = 0;
let displayRevision = 0;
let libraryRevision = 0;
let openRevision = 0;
let readingStarted = 0;
let queuedSeconds = 0;
let scrollTimer;

const co = createCompanion({ get, el, button, choiceControl, choiceRow, showDialog, report, page, scroller, reader, dialogs,
    getSession: () => activeReader, savePosition, showPage, openBook });
export const { chooseBook, memories, decorateInvite, editPrompt } = co;
export async function fromChat(c, book) {
    const data = await library.content(book.id);
    if (!data) throw new Error('书架里已找不到这本书。');
    if (currentChatId !== c.id || currentChatType !== 'private' || !get('chat-room-screen').classList.contains('active')) return;
    selectedBook = { record: book, data, chatId: c.id };
    switchScreen(readerId);
}

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
}

function button(label, action, primary = false) {
    const node = el('button', primary ? 'reading-pill reading-primary' : 'reading-pill', label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
}

function report(error, where = pageStatus) {
    where.textContent = error?.name === 'QuotaExceededError'
        ? '浏览器存储空间不足，腾出空间后再试。'
        : error?.message || '操作失败，请重试。';
}

function minutes() {
    library.readingMinutes().then(value => {
        get('reading-today').textContent = `今日阅读 ${value} 分钟`;
    }).catch(() => { get('reading-today').textContent = ''; });
}

function shelfMessage(title, message, ...actions) {
    get('reading-shelf-empty').hidden = !title;
    get('reading-empty-title').textContent = title;
    get('reading-shelf-status').textContent = message;
    get('reading-empty-actions').replaceChildren(...actions);
}

function cover(book, showProgress = true) {
    const node = el('span', 'reading-cover');
    node.dataset.color = [...book.title].reduce((code, char) => (code + char.codePointAt(0)) % 5, 0);
    if (book.cover instanceof Blob) {
        const src = URL.createObjectURL(book.cover);
        coverUrls.push(src);
        const img = el('img');
        img.alt = '';
        img.src = src;
        const name = el('strong', null, book.title);
        name.hidden = true;
        img.onerror = () => { img.remove(); name.hidden = false; };
        node.append(img, name);
    } else {
        node.append(el('strong', null, book.title));
    }
    if (showProgress && book.progress > 0) node.append(el('em', null, book.progress >= 100 ? '已读完' : `${book.progress}%`));
    return node;
}

function renderShelf() {
    for (const src of coverUrls.splice(0)) URL.revokeObjectURL(src);
    grid.replaceChildren();
    feature.replaceChildren();
    const current = records.filter(item => item.lastRead).toSorted((a, b) => b.lastRead - a.lastRead)[0];
    feature.hidden = !current;
    if (current) {
        const info = el('div', 'reading-feature-info');
        info.append(el('small', null, '最近在读'), el('h2', null, current.title));
        info.append(el('p', null, [current.author, current.format.toUpperCase()].filter(Boolean).join(' · ')));
        const actions = el('div', 'reading-feature-actions');
        const progress = el('progress');
        progress.max = 100;
        progress.value = current.progress;
        progress.setAttribute('aria-label', '阅读进度');
        actions.append(progress, el('span', null, `已读 ${current.progress}%`), button('继续阅读', () => openBook(current.id), true));
        info.append(actions);
        feature.append(cover(current, false), info);
    }
    bookTiles = records.map(item => {
        const tile = button('', () => {
            if (!selecting) {
                void openBook(item.id);
                return;
            }
            if (!selectedIds.delete(item.id)) selectedIds.add(item.id);
            updateSelection();
        });
        tile.className = 'reading-item';
        tile.dataset.bookId = item.id;
        tile.setAttribute('aria-label', [item.title, item.author || item.format.toUpperCase(),
            item.progress >= 100 ? '已读完' : item.progress > 0 ? `已读 ${item.progress}%` : ''].filter(Boolean).join('，'));
        const art = cover(item);
        const mark = el('span', 'reading-item-check');
        mark.setAttribute('aria-hidden', 'true');
        art.append(mark);
        tile.append(art, el('span', 'reading-plank'), el('span', 'reading-item-title', item.title),
            el('span', 'reading-item-author', item.author || item.format.toUpperCase()));
        return { item, tile, terms: `${item.title} ${item.author}`.toLocaleLowerCase() };
    });
    addTile = button('', openImportDialog);
    addTile.className = 'reading-item';
    addTile.setAttribute('aria-label', '导入到书架');
    const art = el('span', 'reading-cover reading-import-cover');
    art.append(el('strong', null, '＋'), el('small', null, '添加书籍或漫画'));
    addTile.append(art, el('span', 'reading-plank'), el('span', 'reading-item-title', '导入到书架'));
    sortShelf();
    filterShelf();
}

function sortShelf() {
    if (!addTile) return;
    const mode = get('reading-sort').value;
    bookTiles.sort(({ item: a }, { item: b }) => {
        if (mode === 'progress' && b.progress !== a.progress) return b.progress - a.progress;
        if (mode !== 'added' && b.lastRead !== a.lastRead) return b.lastRead - a.lastRead;
        return b.addedAt - a.addedAt || dateCollator.compare(a.title, b.title);
    });
    grid.append(...bookTiles.map(({ tile }) => tile), addTile);
}

function filterShelf() {
    if (!addTile) return;
    const query = shelfSearch.value.trim().toLocaleLowerCase();
    const isKind = (record, kind) => kind === 'all' || record.kind === kind || (kind === 'done' && record.progress >= 100);
    shelf.querySelectorAll('[data-reading-filter]').forEach(control => {
        const kind = control.dataset.readingFilter;
        const label = ({ all: '全部', book: '书籍', comic: '漫画', done: '已读完' })[kind];
        control.setAttribute('aria-pressed', String(kind === filter));
        const text = `${label} ${records.filter(record => isKind(record, kind)).length}`;
        if (control.textContent !== text) control.textContent = text;
    });
    const visibleIds = new Set();
    for (const { item, tile, terms } of bookTiles) {
        tile.hidden = !isKind(item, filter) || !terms.includes(query);
        if (!tile.hidden) visibleIds.add(item.id);
    }
    for (const id of selectedIds) {
        if (!visibleIds.has(id)) selectedIds.delete(id);
    }
    if (visibleIds.size) shelfMessage('', '');
    else if (query) shelfMessage('书架里没有匹配的作品', '可以继续在线搜索书名或作者。',
        button('在线搜这个书名', event => onlineDialog(shelfSearch.value.trim(), event.currentTarget), true));
    else shelfMessage(records.length ? '这栏还没有藏书' : '书架还空着',
        '搜一本想读的书，或把已有的书导进来。',
        button('搜书', event => onlineDialog('', event.currentTarget)),
        button('导入本地文件', openImportDialog));
    updateSelection();
}

function updateSelection() {
    let visibleCount = 0;
    for (const { item, tile } of bookTiles) {
        if (!tile.hidden) visibleCount++;
        if (selecting) tile.setAttribute('aria-pressed', String(selectedIds.has(item.id)));
        else tile.removeAttribute('aria-pressed');
    }
    const count = selectedIds.size;
    feature.hidden = selecting || !feature.childElementCount;
    if (addTile) addTile.hidden = selecting || !visibleCount || Boolean(shelfSearch.value.trim());
    selectMode.disabled = !selecting && !visibleCount;
    selectMode.textContent = selecting ? '取消多选' : '多选';
    selectMode.setAttribute('aria-expanded', String(selecting));
    selectionBar.hidden = !selecting;
    selectAll.disabled = !visibleCount;
    selectAll.textContent = count && count === visibleCount ? '取消全选' : '全选';
    deleteSelected.disabled = !count;
    selectionCount.textContent = `已选 ${count} 本`;
}

function setSelectionMode(next) {
    selecting = next;
    selectedIds.clear();
    openRevision++;
    updateSelection();
}

function confirmSelectedRemoval() {
    if (!selectedIds.size) return;
    const ids = [...selectedIds];
    const { root, contents, close } = showDialog('删除所选作品？', deleteSelected);
    const detail = el('p', 'reading-status', `将从书架移除选中的 ${ids.length} 本作品，同时删除它们的本地内容、阅读进度、书签、批注和共读记录。`);
    const status = el('p', 'reading-status');
    status.setAttribute('role', 'status');
    const actions = el('div', 'reading-dialog-delete-actions');
    const cancel = button('取消', () => root.close());
    let removed = false;
    const confirm = button('确认删除', async () => {
        root.setAttribute('aria-busy', 'true');
        confirm.disabled = cancel.disabled = close.disabled = true;
        try {
            await library.removeBooks(ids);
            removed = true;
            setSelectionMode(false);
            if (activeScreen === shelfId) await refreshShelf();
            if (root.open) root.close();
        } catch (error) {
            report(error, status);
        } finally {
            root.removeAttribute('aria-busy');
            confirm.disabled = cancel.disabled = close.disabled = false;
        }
    });
    confirm.classList.add('reading-danger');
    root.addEventListener('cancel', event => {
        if (confirm.disabled) event.preventDefault();
    });
    root.addEventListener('close', () => {
        if (removed && activeScreen === shelfId) (selectMode.disabled ? shelfSearch : selectMode).focus({ preventScroll: true });
    }, { once: true });
    actions.append(cancel, confirm);
    contents.append(detail, status, actions);
    cancel.focus();
}

async function refreshShelf() {
    const revision = ++libraryRevision;
    try {
        const loaded = await library.books();
        if (revision !== libraryRevision) return;
        records = loaded;
        renderShelf();
        void co.shelf(loaded);
        minutes();
        if (lastBookButton) {
            shelfScroller.scrollTop = shelfOffset;
            [...grid.querySelectorAll('[data-book-id]')].find(tile => tile.dataset.bookId === lastBookButton)?.focus({ preventScroll: true });
            lastBookButton = null;
        }
    } catch (error) {
        shelfMessage('暂时无法读取藏书', error.message || '请重新打开书架后重试。',
            button('重试', refreshShelf));
    }
}

// One history entry for the open reading stack. Returning dismisses only its top layer.
let backKey = '', returning = false;
function armBack() {
    try {
        backKey = 'reading-' + showDialog.serial;
        history.pushState({ ...history.state, readingDialog: backKey }, '');
    } catch { backKey = ''; }
}
window.addEventListener('popstate', event => {
    if (!backKey || event.state?.readingDialog === backKey) return;
    event.stopImmediatePropagation();
    backKey = '';
    if (returning) {
        returning = false;
        if (dialogs.some(d => d.open)) armBack();
        return;
    }
    const opened = dialogs.filter(d => d.open);
    const top = opened.at(-1);
    if (top && !top.hasAttribute('aria-busy')) top.close();
    if (opened.some(d => d.open)) armBack();
}, true);

function showDialog(title, trigger) {
    const root = el('dialog', 'reading-dialog');
    const header = el('header', 'reading-dialog-head');
    const id = `reading-dialog-title-${++showDialog.serial}`;
    const heading = el('h2', null, title);
    heading.id = id;
    root.setAttribute('aria-labelledby', id);
    const close = button('关闭', () => { if (!root.hasAttribute('aria-busy')) root.close(); });
    root.addEventListener('cancel', event => {
        if (root.hasAttribute('aria-busy')) event.preventDefault();
    });
    header.append(heading, close);
    const contents = el('div');
    root.append(header, contents);
    const owner = document.activeElement;
    root.addEventListener('close', () => {
        const i = dialogs.indexOf(root);
        if (i !== -1) dialogs.splice(i, 1);
        root.remove();
        const focus = trigger?.isConnected ? trigger : owner;
        const top = dialogs.findLast(d => d.open);
        if (focus?.isConnected && (!top || top.contains(focus))) focus.focus({ preventScroll: true });
        if (!top && backKey && history.state?.readingDialog === backKey) {
            const expected = backKey;
            setTimeout(() => {
                if (!returning && backKey === expected && !dialogs.some(d => d.open) && history.state?.readingDialog === expected) {
                    returning = true;
                    history.back();
                }
            }, 0);
        }
    }, { once: true });
    let outside = false;
    function onBackdrop(event) {
        const box = root.getBoundingClientRect();
        return event.target === root && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
    }
    root.addEventListener('pointerdown', event => { outside = onBackdrop(event); });
    root.addEventListener('click', event => {
        if (!root.hasAttribute('aria-busy') && outside && onBackdrop(event)) root.close();
    });
    document.body.append(root);
    dialogs.push(root);
    root.showModal();
    if (!backKey && (trigger?.id?.startsWith('co-') || trigger?.closest?.('.co-card,.co-row') ||
        trigger?.matches?.('.co-line,.co-row,.reading-choice'))) armBack();
    return { root, contents, close };
}
showDialog.serial = 0;

function choiceRow(label, hint, selected, action) {
    const option = button('', action);
    option.className = 'reading-option';
    option.setAttribute('aria-pressed', String(selected));
    const copy = el('span', '', label);
    if (hint) copy.append(el('small', '', hint));
    const tick = el('span', 'reading-tick');
    tick.setAttribute('aria-hidden', 'true');
    option.append(copy, tick);
    return option;
}

// All choice lists share the reader's modal stack, including lists inside the theme editor.
function choiceControl(title, options, initial, onChange, trigger = el('button')) {
    trigger.type = 'button';
    trigger.className = 'reading-choice';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-label', title);
    trigger.addEventListener('click', open);
    function set(value) {
        trigger.value = value;
        trigger.textContent = options.find(([key]) => key === value)?.[1] ?? value;
        trigger.setAttribute('aria-description', trigger.textContent);
    }
    function open() {
        const { root, contents } = showDialog(title, trigger);
        root.classList.add('reading-sheet');
        const parent = trigger.closest('.reading-shelf,.co-dialog,.co-studio');
        if (parent) {
            const source = parent.querySelector('.co-preview') || parent;
            for (const prop of ['--co-paper','--co-ink','--co-accent','--co-desk']) {
                root.style.setProperty(prop, source.style.getPropertyValue(prop));
            }
        }
        for (const [value, label] of options) {
            contents.append(choiceRow(label, '', trigger.value === value, () => {
                root.close();
                if (value === trigger.value) return;
                set(value);
                onChange(value);
            }));
        }
        contents.querySelector('[aria-pressed=true]')?.focus();
    }
    set(initial);
    return { trigger, set };
}

async function checkImportImages(pages, dialog) {
    for (const [index, page] of pages.entries()) {
        if (!dialog.open) return;
        const url = URL.createObjectURL(page);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
        } catch {
            throw new Error(`第 ${index + 1} 张图片打不开。`);
        } finally {
            URL.revokeObjectURL(url);
        }
    }
}

function openImportDialog({ currentTarget: trigger }) {
    const fromCard = trigger === addTile;
    const { root, contents, close } = showDialog('导入到书架', trigger);
    root.classList.add('reading-import-dialog');
    contents.classList.add('reading-import-panel');
    const status = el('p', 'reading-status', '可以一次选择多份电子书、文档、图片、漫画或压缩包。');
    status.setAttribute('role', 'status');
    const toolbar = el('div', 'reading-import-toolbar');
    const choose = button('选择文件', () => filePicker.click());
    const list = el('div', 'reading-dialog-list reading-import-list');
    const footer = el('div', 'reading-import-footer');
    const selection = el('span', 'reading-status');
    selection.setAttribute('role', 'status');
    const entries = [];
    let checking = false;
    let saving = false;
    let hasCheckErrors = false;
    const events = new AbortController();

    const toggle = button('全选', () => {
        const select = entries.some(({ check, prepared }) => prepared && !check.checked);
        for (const { check, prepared } of entries) if (prepared) check.checked = select;
        updateControls();
    });
    const save = button('导入所选', saveSelection, true);
    list.addEventListener('change', updateControls);
    toolbar.append(choose, status);
    footer.append(toggle, selection, save);
    contents.append(toolbar, filePicker, list, footer);
    updateControls();
    choose.focus();

    filePicker.addEventListener('change', checkFiles, { signal: events.signal });
    filePicker.addEventListener('cancel', () => {
        if (root.open) choose.focus({ preventScroll: true });
    }, { signal: events.signal });
    root.addEventListener('cancel', event => {
        if (saving) event.preventDefault();
    });
    root.addEventListener('close', () => {
        events.abort();
        if (filePicker.parentElement === contents) shelf.append(filePicker);
        if (!trigger.isConnected && shelf.classList.contains('active')) {
            (fromCard && addTile && !addTile.hidden ? addTile : importButton).focus({ preventScroll: true });
        }
    }, { once: true });

    function updateControls() {
        const pending = entries.filter(({ prepared }) => prepared);
        const selected = pending.filter(({ check }) => check.checked).length;
        const busy = checking || saving;
        choose.disabled = busy;
        toggle.disabled = busy || !pending.length;
        save.disabled = busy || !selected;
        close.disabled = saving;
        toggle.textContent = pending.length && selected === pending.length ? '取消全选' : '全选';
        selection.textContent = `已选 ${selected} / ${pending.length} 项`;
        list.hidden = !list.childElementCount;
        for (const { check, prepared } of entries) check.disabled = busy || !prepared;
    }

    function showCheckError(message) {
        hasCheckErrors = true;
        list.append(el('p', 'reading-status reading-import-error', message));
    }

    async function checkFiles() {
        if (!root.open || checking || saving) return;
        const files = [...filePicker.files];
        filePicker.value = '';
        if (!files.length) return;
        checking = true;
        choose.textContent = '继续选择文件';
        status.textContent = '正在检查所选文件…';
        updateControls();
        try {
            const { candidates, failed } = await importChoices(files);
            if (!root.open) return;
            for (const message of failed) showCheckError(message);
            for (const [index, candidate] of candidates.entries()) {
                if (!root.open) return;
                const progress = `正在检查 ${index + 1} / ${candidates.length} · ${candidate.name}`;
                status.textContent = progress;
                try {
                    const prepared = await prepare(candidate, stage => { status.textContent = `${progress} · ${stage}`; });
                    if (prepared.body.type === 'images') await checkImportImages(prepared.body.pages, root);
                    if (!root.open) return;
                    const { data, body } = prepared;
                    const label = el('label');
                    const check = el('input');
                    check.type = 'checkbox';
                    check.checked = true;
                    check.disabled = true;
                    const name = el('span', 'reading-import-name');
                    const unit = body.chapters ? '节' : '页';
                    const format = body.type === 'images' && !extension(candidate.name) ? '图片' : data.format.toUpperCase();
                    const sourceTitle = candidate.name.replace(/\.[^./]+$/, '');
                    const meta = [format, data.title !== sourceTitle && data.title,
                        data.author, `${data.total} ${unit}`].filter(Boolean).join(' · ');
                    const detail = el('small', null, `${meta} · 检查通过`);
                    check.setAttribute('aria-label', candidate.name);
                    name.append(el('span', null, candidate.name), detail);
                    label.append(check, name);
                    list.append(label);
                    entries.push({ check, prepared, meta, detail, name: candidate.name });
                } catch (error) {
                    showCheckError(`${candidate.name}：${error.message || '文件检查失败。'}`);
                }
            }
            status.textContent = entries.some(({ prepared }) => prepared)
                ? '检查完成，勾选要加入书架的项目。' : '没有找到可导入的文件。';
        } catch (error) {
            report(error, status);
        } finally {
            checking = false;
            if (root.open) {
                updateControls();
                if (!root.contains(document.activeElement)) choose.focus({ preventScroll: true });
            }
        }
    }

    async function saveSelection() {
        const selected = entries.filter(({ check, prepared }) => prepared && check.checked);
        if (checking || saving || !selected.length) return;
        saving = true;
        root.setAttribute('aria-busy', 'true');
        updateControls();
        let count = 0;
        try {
            for (const [index, entry] of selected.entries()) {
                if (!root.open) break;
                status.textContent = `正在导入 ${index + 1} / ${selected.length} · ${entry.name}`;
                try {
                    await library.saveBook(entry.prepared.data, entry.prepared.body);
                    entry.prepared = null;
                    entry.check.checked = false;
                    entry.detail.textContent = `${entry.meta} · 已加入书架`;
                    count++;
                } catch (error) {
                    report(error, entry.detail);
                    entry.detail.prepend(`${entry.meta} · 导入失败。`);
                }
            }
            if (count && activeScreen === shelfId) await refreshShelf();
            if (root.open && count && !hasCheckErrors && entries.every(({ prepared }) => !prepared)) root.close();
            status.textContent = count === selected.length ? `已导入 ${count} 项。` : `已导入 ${count} 项，导入失败的项目可重试。`;
        } finally {
            saving = false;
            root.removeAttribute('aria-busy');
            if (root.open) {
                updateControls();
                (save.disabled ? close : save).focus({ preventScroll: true });
            }
        }
    }
}

export function onlineDialog(initialQuery, trigger) {
    if (location.protocol === 'file:') {
        window.OVOReading.openOnlinePreview(initialQuery);
        return;
    }
    const { root, contents } = showDialog('在线搜书和漫画', trigger);
    const form = el('form');
    const kind = choiceControl('作品类型', [['all','全部'], ['book','小说'], ['comic','漫画']],
        filter === 'comic' || filter === 'book' ? filter : 'all', changeKind).trigger;
    const query = el('input');
    query.type = 'search';
    query.placeholder = '输入书名、作者或漫画名';
    query.setAttribute('aria-label', '作品名称');
    query.maxLength = 140;
    query.required = true;
    query.value = initialQuery.slice(0, query.maxLength);
    query.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        root.close();
    });
    const submit = el('button', 'reading-pill reading-primary', '搜索');
    submit.type = 'submit';
    const status = el('p', 'reading-status');
    status.setAttribute('role', 'status');
    const results = el('div', 'reading-dialog-list');
    form.append(kind, query, submit);
    contents.append(form, status, results);
    let search;
    let open;
    root.addEventListener('close', () => { search?.abort(); open?.abort(); }, { once: true });
    function changeKind() {
        if (query.value.trim()) {
            form.requestSubmit();
        } else {
            search?.abort();
            open?.abort();
            status.textContent = '';
            results.replaceChildren();
            results.inert = false;
            results.removeAttribute('aria-busy');
        }
    }
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const value = query.value.trim();
        if (!value) return;
        search?.abort();
        open?.abort();
        const controller = new AbortController();
        search = controller;
        status.textContent = '正在搜索…';
        results.inert = true;
        results.setAttribute('aria-busy', 'true');
        try {
            const { works, warnings } = await searchBooks(value, kind.value, controller.signal);
            if (controller.signal.aborted) return;
            const found = works.length ? `找到 ${works.length} 部可在线阅读的作品` : '当前来源没有搜到可读作品。试试完整书名、作者或原文名。';
            status.textContent = warnings.length ? `${found}（部分来源暂时连不上）` : found;
            const rows = document.createDocumentFragment();
            for (const item of works) {
                const row = el('div');
                const label = el('span');
                label.append(el('strong', null, item.title), el('small', null, [item.author, item.label].filter(Boolean).join(' · ')));
                row.append(label, button('打开读', async () => {
                    open?.abort();
                    const load = new AbortController();
                    open = load;
                    status.textContent = '正在打开章节…';
                    results.inert = true;
                    results.setAttribute('aria-busy', 'true');
                    try {
                        const id = onlineBookId(item);
                        let preview;
                        if (!(await library.book(id))) {
                            const { data, body, preview: firstChapter } = await getOnlineBook(item, load.signal);
                            if (load.signal.aborted) return;
                            await library.saveBook(data, body, id);
                            preview = firstChapter;
                        }
                        if (!load.signal.aborted && root.open) {
                            root.close();
                            await openBook(id, preview);
                        }
                    } catch (error) {
                        if (!load.signal.aborted) report(error, status);
                    } finally {
                        if (open === load && !load.signal.aborted && !search.signal.aborted) {
                            results.inert = false;
                            results.removeAttribute('aria-busy');
                        }
                    }
                }));
                rows.append(row);
            }
            results.replaceChildren(rows);
        } catch (error) {
            if (!controller.signal.aborted) {
                results.replaceChildren();
                report(error, status);
            }
        } finally {
            if (search === controller) {
                results.inert = false;
                results.removeAttribute('aria-busy');
            }
        }
    });
    query.focus({ preventScroll: true });
    if (query.value) form.requestSubmit();
}

function readingTime(start) {
    if (readingStarted) {
        queuedSeconds += Math.max(0, Math.min(75, (Date.now() - readingStarted) / 1000));
        readingStarted = 0;
    }
    if (start && !document.hidden) readingStarted = Date.now();
    if (queuedSeconds >= 1) {
        const seconds = Math.floor(queuedSeconds);
        queuedSeconds -= seconds;
        library.addReadingTime(seconds).catch(() => { queuedSeconds += seconds; });
    }
}

function stopReader() {
    readingTime(false);
    savePosition();
    co.stop();
    const previous = activeReader;
    displayRevision++;
    activeReader = null;
    clearTimeout(scrollTimer);
    if (!previous) return;
    previous.remote?.abort();
    previous.render?.cancel();
    previous.pdf?.destroy().catch(() => {});
    previous.djvu?.terminate();
    if (previous.ebook) Promise.resolve(previous.ebook.close()).catch(() => {});
    if (pageUrl) URL.revokeObjectURL(pageUrl);
    pageUrl = null;
    page.replaceChildren();
    selectedBook = null;
}

async function openBook(id, preview, chatId) {
    const revision = ++openRevision;
    const [record, data] = await Promise.all([library.book(id), library.content(id)]).catch(error => {
        report(error, get('reading-shelf-status'));
        return [];
    });
    if (!record || !data || activeScreen !== shelfId || revision !== openRevision) return;
    shelfOffset = shelfScroller.scrollTop;
    lastBookButton = id;
    selectedBook = { record, data, preview, chatId };
    switchScreen(readerId);
}

async function startReader(selected) {
    const { record, data, preview } = selected;
    const session = { book: record, data, preview, index: Math.max(0, Math.min(record.position || 0, record.total - 1)), status: 'loading' };
    activeReader = session;
    get('reading-title').textContent = record.title;
    pageStatus.textContent = '正在打开…';
    setReaderControls(session);
    try {
        if (data.type === 'pdf') session.pdf = await openPdf(data.blob);
        if (data.type === 'djvu') session.djvu = await openDjvu(data.blob);
        if (data.type === 'ebook') session.ebook = await openEbook(data.blob, record.format);
        if (activeReader !== session) {
            await session.pdf?.destroy();
            session.djvu?.terminate();
            await session.ebook?.close();
            return;
        }
        const start = await co.mount(session, selected.chatId);
        if (activeReader === session) await showPage(start.position, start.offset);
    } catch (error) {
        if (activeReader === session) report(error);
    }
}

function setReaderControls(session) {
    const { book, index, data } = session;
    get('reading-chapter').textContent = data.chapters?.[index]?.title || `第 ${index + 1} 页`;
    get('reading-page-count').textContent = `${index + 1} / ${book.total}`;
    const previous = get('reading-prev');
    const next = get('reading-next');
    const unit = data.type === 'online' ? book.kind === 'comic' ? '话' : '章' : '页';
    previous.textContent = '上一' + unit;
    next.textContent = '下一' + unit;
    previous.disabled = index === 0 || session.status === 'loading';
    next.disabled = index >= book.total - 1 || session.status === 'loading';
    const marked = book.bookmarks.some(mark => mark.index === index);
    const bookmark = get('reading-bookmark');
    bookmark.disabled = session.status !== 'ready';
    bookmark.setAttribute('aria-pressed', String(marked));
    bookmark.textContent = marked ? '已加书签' : '书签';
}

function savePosition() {
    const session = activeReader;
    if (!session || session.status !== 'ready') return;
    const { book, index, data } = session;
    const scrollRange = scroller.scrollHeight - scroller.clientHeight;
    const offset = Math.max(0, scrollRange > 0 ? Math.min(1, scroller.scrollTop / scrollRange) : 0);
    const fraction = data.chapters ? (scrollRange > 4 ? offset : 1) : 1;
    const change = { position: index, offset, lastRead: Date.now(), progress: Math.min(100, Math.round((index + fraction) / book.total * 100)) };
    get('co-progress').value = change.progress;
    session.offset = offset;
    if (co.position(change)) return;
    Object.assign(book, change);
    library.changeBook(book.id, change).catch(error => report(error));
}

async function showPage(index, offset = 0) {
    const session = activeReader;
    if (!session || index < 0 || index >= session.book.total) return;
    const revision = ++displayRevision;
    clearTimeout(scrollTimer);
    session.remote?.abort();
    session.render?.cancel();
    if (session.index !== index) savePosition();
    co.pageLeaving();
    session.index = index;
    session.status = 'loading';
    setReaderControls(session);
    if (pageUrl) URL.revokeObjectURL(pageUrl);
    pageUrl = null;
    page.replaceChildren();
    pageStatus.textContent = '正在打开…';
    const { data } = session;
    let comicImages;
    try {
        let contents;
        let pendingUrl;
        if (data.chapters) {
            const current = data.chapters[index];
            if (data.type === 'ebook') {
                const chapter = await ebookPage(session.ebook.book, index);
                if (/^第 \d+ 节$/.test(current.title)) current.title = chapter.title;
                const template = el('template');
                template.innerHTML = chapter.html;
                contents = template.content;
            } else if (current.html == null && data.type === 'online') {
                const remote = new AbortController();
                session.remote = remote;
                const reading = session.preview?.index === index
                    ? session.preview : await getOnlineChapter(data.remote, current.id, remote.signal);
                session.preview = null;
                if (revision !== displayRevision) return;
                if (reading.pages) {
                    const comic = comicChapter(reading, offset);
                    contents = comic.contents;
                    comicImages = comic.images;
                } else {
                    current.html = reading.html;
                    await library.cacheChapter(session.book.id, index, current.html);
                }
            } else if (current.html == null && data.type === 'wiki') {
                session.remote = new AbortController();
                current.html = await getWikiChapter(current.page, session.remote.signal);
                await library.cacheChapter(session.book.id, index, current.html);
            }
            if (!contents) {
                const template = el('template');
                template.innerHTML = current.html;
                contents = template.content;
            }
        } else if (data.type === 'images') {
            contents = el('img');
            contents.alt = `第 ${index + 1} 页`;
            pendingUrl = URL.createObjectURL(data.pages[index]);
            contents.src = pendingUrl;
        } else if (data.type === 'pdf') {
            const pdfPage = await session.pdf.getPage(index + 1);
            if (revision !== displayRevision) return;
            const original = pdfPage.getViewport({ scale: 1 });
            const width = Math.min(1400, Math.max(360, scroller.clientWidth - 28) * Math.min(2, devicePixelRatio));
            const viewport = pdfPage.getViewport({ scale: width / original.width });
            contents = el('canvas');
            contents.width = Math.round(viewport.width);
            contents.height = Math.round(viewport.height);
            contents.style.width = `${Math.round(viewport.width / Math.min(2, devicePixelRatio))}px`;
            contents.setAttribute('aria-label', `第 ${index + 1} 页`);
            session.render = pdfPage.render({ canvas: contents, viewport });
            await session.render.promise;
        } else if (data.type === 'djvu') {
            const raster = await session.djvu.doc.getPage(index + 1).getImageData().run();
            if (revision !== displayRevision) return;
            contents = el('canvas');
            contents.width = raster.width;
            contents.height = raster.height;
            contents.setAttribute('aria-label', `第 ${index + 1} 页`);
            contents.getContext('2d').putImageData(raster, 0, 0);
        }
        if (revision !== displayRevision) {
            if (pendingUrl) URL.revokeObjectURL(pendingUrl);
            return;
        }
        pageUrl = pendingUrl;
        page.dataset.mode = comicImages ? 'comic' : data.chapters ? 'text' : 'image';
        page.replaceChildren(contents);
        if (contents instanceof HTMLImageElement) {
            await contents.decode();
            if (revision !== displayRevision) return;
        }
        if (comicImages) {
            await comicImages[0].decode();
            if (offset) await Promise.allSettled(comicImages.map(image => image.decode()));
            if (revision !== displayRevision) return;
        }
        pageStatus.textContent = '';
        session.status = 'ready';
        scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight) * offset;
        setReaderControls(session);
        co.ready();
        if (!readingStarted) readingTime(true);
        savePosition();
    } catch (error) {
        if (revision !== displayRevision) return;
        session.status = 'error';
        page.replaceChildren();
        const remote = data.type === 'wiki' || data.type === 'online';
        pageStatus.textContent = remote && !navigator.onLine ? '请联网打开这个章节。'
            : comicImages ? '这一话的图片暂时打不开。' : error.message || '这一页打开失败。';
        if (remote) pageStatus.append(' ', button('重试', () => void showPage(index, offset)));
        setReaderControls(session);
    }
}

function comicChapter({ pages, credit }, offset) {
    const contents = document.createDocumentFragment();
    const images = [];
    for (const value of pages) {
        let url;
        try { url = new URL(value); } catch { continue; }
        if (url.protocol !== 'https:' || url.username || url.password) continue;
        const image = el('img');
        image.alt = `第 ${images.length + 1} 页`;
        image.referrerPolicy = 'no-referrer';
        image.loading = !images.length || offset ? 'eager' : 'lazy';
        image.decoding = 'async';
        image.src = url.href;
        image.addEventListener('error', () => {
            const retry = button(`${image.alt}加载失败，重试`, () => {
                retry.replaceWith(image);
                image.src = url.href;
            });
            image.replaceWith(retry);
        });
        images.push(image);
        contents.append(image);
    }
    if (!images.length) throw new Error('这个来源没有返回可显示的漫画图片。');
    if (credit) contents.append(el('p', 'reading-comic-credit', credit));
    return { contents, images };
}

function contentsDialog() {
    const session = activeReader;
    if (!session) return;
    const { root, contents } = showDialog('目录和书签', get('reading-contents'));
    const choices = el('div', 'reading-dialog-list');
    const tools = el('form');
    const status = el('p', 'reading-status');
    status.setAttribute('role', 'status');
    const jump = el('input');
    jump.type = 'number';
    jump.min = '1';
    jump.max = String(session.book.total);
    jump.value = String(session.index + 1);
    jump.setAttribute('aria-label', '跳到第几页');
    const jumpButton = el('button', 'reading-pill', '跳转');
    jumpButton.type = 'submit';
    tools.append(jump, jumpButton);
    tools.addEventListener('submit', event => {
        event.preventDefault();
        const index = Number(jump.value) - 1;
        if (!Number.isInteger(index) || index < 0 || index >= session.book.total) {
            status.textContent = `请输入 1 到 ${session.book.total} 之间的页码。`;
            return;
        }
        root.close();
        void showPage(index);
    });
    contents.append(tools, status, choices);
    let offline;
    root.addEventListener('close', () => offline?.abort(), { once: true });
    if (session.data.type === 'online' && /^https:\/\//i.test(session.book.source || '')) {
        const source = el('a', 'reading-pill', '作品来源');
        source.href = session.book.source;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        tools.append(source);
    }
    if (session.data.type === 'wiki') {
        const source = el('a', 'reading-pill', '查看原文与使用许可');
        source.href = session.book.source;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        const save = button('保存全书供离线阅读', async () => {
            offline = new AbortController();
            save.disabled = true;
            try {
                for (const [index, chapter] of session.data.chapters.entries()) {
                    if (offline.signal.aborted) return;
                    status.textContent = `正在保存第 ${index + 1} / ${session.book.total} 章…`;
                    if (chapter.html == null) {
                        chapter.html = await getWikiChapter(chapter.page, offline.signal);
                        await library.cacheChapter(session.book.id, index, chapter.html);
                    }
                }
                status.textContent = '全书已保存，可以离线阅读。';
            } catch (error) { if (!offline.signal.aborted) report(error, status); }
            finally { save.disabled = false; }
        });
        tools.append(save, source);
    }
    for (const mark of session.book.bookmarks) {
        choices.append(button(`书签 · 第 ${mark.index + 1} 页`, () => {
            root.close();
            void showPage(mark.index, mark.offset);
        }));
    }
    session.data.chapters?.forEach((chapter, index) => {
        choices.append(button(chapter.title, () => { root.close(); void showPage(index); }));
    });
    const remove = button('从书架移除', () => {
        const confirmation = showDialog('移除这本书？', remove);
        const detail = el('p', 'reading-status', `《${session.book.title}》的本地内容、进度、书签、批注和共读记录会被移除。`);
        const confirm = button('移除', async () => {
            confirm.disabled = true;
            try {
                await library.removeBook(session.book.id);
                confirmation.root.close();
                root.close();
                switchScreen(shelfId);
            } catch (error) { report(error, detail); confirm.disabled = false; }
        }, true);
        confirmation.contents.append(detail, confirm);
    });
    choices.append(remove);
}

shelfSearch.addEventListener('input', filterShelf);
choiceControl('书架排序', [['recent','最近阅读'], ['added','添加时间'], ['progress','阅读进度']],
    'recent', sortShelf, get('reading-sort'));
selectMode.addEventListener('click', () => setSelectionMode(!selecting));
selectAll.addEventListener('click', () => {
    const visible = bookTiles.filter(({ tile }) => !tile.hidden);
    if (selectedIds.size === visible.length) selectedIds.clear();
    else visible.forEach(({ item }) => selectedIds.add(item.id));
    updateSelection();
});
deleteSelected.addEventListener('click', confirmSelectedRemoval);
shelf.addEventListener('click', event => {
    const control = event.target.closest('[data-reading-filter]');
    if (control) { filter = control.dataset.readingFilter; filterShelf(); }
});
importButton.addEventListener('click', openImportDialog);
onlineButton.disabled = importButton.disabled = false;
filePicker.accept = acceptedFiles;
get('reading-prev').addEventListener('click', () => void showPage(activeReader.index - 1));
get('reading-next').addEventListener('click', () => void showPage(activeReader.index + 1));
get('reading-contents').addEventListener('click', contentsDialog);
get('reading-bookmark').addEventListener('click', async () => {
    const session = activeReader;
    if (!session || session.status !== 'ready') return;
    const bookmarks = session.book.bookmarks;
    const existing = bookmarks.find(mark => mark.index === session.index);
    const next = existing ? bookmarks.filter(mark => mark !== existing)
        : [...bookmarks, { index: session.index, offset: session.offset || 0 }];
    const control = get('reading-bookmark');
    control.disabled = true;
    try {
        await library.changeBook(session.book.id, { bookmarks: next });
        session.book.bookmarks = next;
    } catch (error) { report(error); }
    finally { if (activeReader === session) setReaderControls(session); }
});
scroller.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { savePosition(); co.capture(); }, 180);
}, { passive: true });
document.addEventListener('visibilitychange', () => {
    if (activeReader) { readingTime(!document.hidden && activeReader.status === 'ready'); if (document.hidden) savePosition(); }
});
window.addEventListener('pagehide', () => {
    if (activeReader) { readingTime(false); savePosition(); }
});
setInterval(() => { if (activeReader?.status === 'ready' && !document.hidden) readingTime(true); }, 30_000);

export function onScreen(screen) {
    if (!get(screen)?.classList.contains('active')) return;
    if (activeScreen === readerId && screen !== readerId) stopReader();
    if (screen !== activeScreen) {
        openRevision++;
        if (selecting && activeScreen === shelfId) setSelectionMode(false);
        for (const root of dialogs.slice().reverse()) if (root.open) root.close();
    }
    activeScreen = screen;
    if (screen === shelfId) void refreshShelf();
    if (screen === readerId && selectedBook && !activeReader) void startReader(selectedBook);
}
