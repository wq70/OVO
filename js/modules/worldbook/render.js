function worldBookCornerClasps() {
  const one = (cls) => `
    <svg aria-hidden="true" focusable="false" class="corner-clasp ${cls}" viewBox="0 0 28 28" fill="none">
      <path d="M2 26 L2 2 L26 2 M2 10 L10 2 M6 16 L6 6 L16 6" stroke="#b7c2d0" stroke-width="1.4"/>
      <circle cx="5" cy="5" r="2" fill="#c3dfee" stroke="#82b0cf" stroke-width="0.9"/>
    </svg>
  `;
  return one("clasp-tl") + one("clasp-tr") + one("clasp-bl") + one("clasp-br");
}

function worldBookCardFrame(accentColor = "#c3dfee") {
  return `
    <svg aria-hidden="true" focusable="false" class="card-svg-overlay" viewBox="0 0 176 282" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="6" y="6" width="164" height="270" rx="3" stroke="#c7d1de" stroke-width="1"/>
      <path d="M 24 13 L 152 13 A 11 11 0 0 0 163 24 L 163 258 A 11 11 0 0 0 152 269 L 24 269 A 11 11 0 0 0 13 258 L 13 24 A 11 11 0 0 0 24 13 Z"
            stroke="#b7c2d0" stroke-width="1.3"/>
      <path d="M 27 17 L 149 17 A 10 10 0 0 0 159 27 L 159 255 A 10 10 0 0 0 149 265 L 27 265 A 10 10 0 0 0 17 255 L 17 27 A 10 10 0 0 0 27 17 Z"
            stroke="#e2e7ef" stroke-width="0.8"/>

      <circle cx="15" cy="15" r="2.2" fill="#ffffff" stroke="#b7c2d0" stroke-width="1"/>
      <circle cx="161" cy="15" r="2.2" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
      <circle cx="15" cy="267" r="2.2" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
      <circle cx="161" cy="267" r="2.2" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>

      <line x1="17" y1="72" x2="17" y2="178" stroke="#c7d1de" stroke-width="1"/>
      <line x1="159" y1="72" x2="159" y2="178" stroke="#c7d1de" stroke-width="1"/>
      <polygon points="17,120 20.5,125 17,130 13.5,125" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
      <polygon points="159,120 162.5,125 159,130 155.5,125" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
      <circle cx="17" cy="96" r="1.5" fill="#b7c2d0"/>
      <circle cx="17" cy="154" r="1.5" fill="#b7c2d0"/>
      <circle cx="159" cy="96" r="1.5" fill="#b7c2d0"/>
      <circle cx="159" cy="154" r="1.5" fill="#b7c2d0"/>

      <g>
        <path d="M 88 22 C 77 13, 63 12, 52 18 C 58 21, 64 22, 70 22 C 62 24, 58 27, 55 30 C 64 30, 73 28, 81 24 Z"
              fill="#ffffff" stroke="#b7c2d0" stroke-width="1.1" stroke-linejoin="round"/>
        <path d="M 88 22 C 99 13, 113 12, 124 18 C 118 21, 112 22, 106 22 C 114 24, 118 27, 121 30 C 112 30, 103 28, 95 24 Z"
              fill="#ffffff" stroke="#b7c2d0" stroke-width="1.1" stroke-linejoin="round"/>
        <circle cx="88" cy="22" r="11" fill="#ffffff" stroke="#b7c2d0" stroke-width="1.2"/>
        <circle cx="88" cy="22" r="8.2" fill="#fafbfd" stroke="#e2e7ef" stroke-width="0.75"/>
        <path d="M 88 15 L 89.7 20.3 L 95 22 L 89.7 23.7 L 88 29 L 86.3 23.7 L 81 22 L 86.3 20.3 Z"
              fill="${accentColor}" stroke="#9fb0c4" stroke-width="0.75"/>
        <circle cx="88" cy="22" r="1.5" fill="#ffffff"/>
      </g>

      <g>
        <circle cx="20" cy="240" r="2.8" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
        <circle cx="156" cy="240" r="2.8" fill="#fff" stroke="#b7c2d0" stroke-width="1"/>
        <path d="M 28 217 Q 88 207 148 217 L 154 224 L 154 254 L 147 261 L 29 261 L 22 254 L 22 224 Z"
              fill="#ffffff" stroke="#b7c2d0" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M 31 220 Q 88 211 145 220 L 150 226 L 150 252 L 145 257 L 31 257 L 26 252 L 26 226 Z"
              fill="none" stroke="#e2e7ef" stroke-width="0.8"/>
        <polygon points="88,209 91,213 88,217 85,213" fill="${accentColor}" stroke="#9fb0c4" stroke-width="0.75"/>
      </g>
    </svg>
  `;
}

function worldBookCardWatermark() {
  return `
    <svg aria-hidden="true" focusable="false" class="card-compass-watermark" viewBox="0 0 100 100" fill="none">
      <circle cx="50" cy="50" r="44" stroke="#b7c2d0" stroke-width="0.9" stroke-dasharray="3 2"/>
      <circle cx="50" cy="50" r="36" stroke="#cbd5e1" stroke-width="0.7"/>
      <polygon points="50,10 84,70 16,70" stroke="#cbd5e1" stroke-width="0.7"/>
      <polygon points="50,90 84,30 16,30" stroke="#cbd5e1" stroke-width="0.7"/>
      <circle cx="50" cy="50" r="14" stroke="#cbd5e1" stroke-width="0.7"/>
    </svg>
  `;
}

const WORLD_BOOK_GROUP_COLLAPSE_KEY_PREFIX = 'ovo_worldbook_group_collapsed:';
const worldBookGroupCollapseFallback = new Map();
const expandedWorldBookEntries = new Set();
let worldBookDetailFilter = 'all';
let worldBookShelfScroll = 0;
let pendingWorldBookDraw = 0;
// A shelf selection holds collection IDs, independently of the entry picker inside a book.
let worldBookShelfSelection = null;
const WB_BOOK_BATCH = 20;
const WB_ENTRY_BATCH = 30;
let wbShelf = null;
let wbDetail = null;

function worldBookMotionOff() {
    return document.documentElement.hasAttribute('data-wb-still') ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// A button remains available when automatic loading is unavailable or a keyboard is in use.
const wbMoreObservers = new WeakMap();

function discardWorldBookMore(button) {
    wbMoreObservers.get(button)?.disconnect();
    wbMoreObservers.delete(button);
    button.remove();
}

function removeWorldBookMore(container) {
    for (const button of container.querySelectorAll('.wb-batch-more')) {
        discardWorldBookMore(button);
    }
}

function addWorldBookMore(container, label, next) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'draw-btn wb-batch-more';
    button.textContent = label;
    const load = () => {
        if (!button.isConnected) return;
        const focus = document.activeElement === button;
        discardWorldBookMore(button);
        const first = next();
        if (focus) first?.focus({ preventScroll: true });
    };
    button.addEventListener('click', load);
    container.append(button);
    if (typeof IntersectionObserver === 'function') {
        const shelf = container.closest('#world-book-screen');
        const observer = new IntersectionObserver(entries => {
            if (entries.some(e => e.isIntersecting) && button.closest('.screen.active')) load();
        }, { root: shelf ? shelf.querySelector('.content') : worldBookDetailScroll(), rootMargin: '0px 0px 250px' });
        wbMoreObservers.set(button, observer);
        observer.observe(button);
    }
}

function worldBookShelfMatches(tray) {
    return tray ? wbShelf.groups[Number(tray.dataset.wbIndex)].cards : wbShelf.groups.flatMap(group => group.cards);
}

function updateWorldBookShelfSelection() {
    const selected = worldBookShelfSelection;
    if (!selected) return;
    const shelf = document.getElementById('world-book-screen');
    let matches = 0;
    let checked = 0;
    for (const {tray, cards} of wbShelf.groups) {
        const count = cards.reduce((n, book) => n + Number(selected.has(book.id)), 0);
        matches += cards.length;
        checked += count;
        if (!tray) continue;
        for (const card of tray.querySelectorAll('[data-wb-pick]')) {
            const picked = selected.has(card.dataset.wbPick);
            if (card.getAttribute('aria-checked') !== String(picked)) card.setAttribute('aria-checked', String(picked));
        }
        const group = tray.querySelector('[data-wb-pick-group]');
        const full = count > 0 && count === cards.length;
        group.textContent = full ? '取消本组' : '全选本组';
        group.setAttribute('aria-pressed', full ? 'true' : count ? 'mixed' : 'false');
        tray.querySelector('.hex-plaque-count').textContent = count + '/' + cards.length + ' 本';
    }
    const hidden = selected.size - checked;
    document.getElementById('wb-batch-count').textContent = '已选 ' + selected.size + ' 本' +
        (hidden ? '（含其他结果 ' + hidden + ' 本）' : '');
    const all = document.getElementById('wb-batch-all');
    all.disabled = !matches;
    all.textContent = checked && checked === matches ? '取消选中当前结果' : '全选当前结果';
    for (const button of shelf.querySelectorAll('#wb-batch-bar button')) button.disabled = !selected.size;
}

function isWorldBookGroupCollapsed(groupId) {
    if (worldBookGroupCollapseFallback.has(groupId)) return worldBookGroupCollapseFallback.get(groupId);
    try {
        return localStorage.getItem(WORLD_BOOK_GROUP_COLLAPSE_KEY_PREFIX + groupId) === '1';
    } catch {
        return false;
    }
}

function setWorldBookGroupCollapsed(groupId, collapsed) {
    const key = WORLD_BOOK_GROUP_COLLAPSE_KEY_PREFIX + groupId;
    try {
        if (collapsed) localStorage.setItem(key, '1');
        else localStorage.removeItem(key);
        worldBookGroupCollapseFallback.delete(groupId);
    } catch {
        worldBookGroupCollapseFallback.set(groupId, collapsed);
    }
}

function renderWorldBookList() {
    const finish = window.OvoCrashWatch?.begin('书架', { entries: db.worldBooks.length });
    const list = document.getElementById('world-book-list-container');
    const keyword = document.getElementById('world-book-search-input').value.trim().toLowerCase();
    const entriesByBook = new Map();
    for (const entry of db.worldBooks) {
        const id = worldBookCollectionId(entry);
        if (!entriesByBook.has(id)) entriesByBook.set(id, []);
        entriesByBook.get(id).push(entry);
    }
    const groups = worldBookGroups().map(group => ({ ...group, books: [] })).concat({ id: '', name: '未分组', books: [] });
    const groupsById = new Map(groups.map(group => [group.id, group]));
    for (const book of worldBookCollections()) {
        (groupsById.get(book.groupId) || groupsById.get('')).books.push(book);
    }
    const previous = wbShelf?.keyword === keyword ? wbShelf : null;
    const results = [];
    for (const group of groups) {
        const nameMatches = group.name.toLowerCase().includes(keyword);
        const cards = group.books.filter(book => nameMatches || book.name.toLowerCase().includes(keyword) ||
            (entriesByBook.get(book.id) || []).some(entry => worldBookMatchesSearch(entry, keyword)));
        if (group.id ? !nameMatches && !cards.length : !cards.length) continue;
        const open = Boolean(keyword) || !isWorldBookGroupCollapsed(group.id);
        results.push({ id: group.id, name: group.name, cards, open, shown: 0 });
    }
    const prior = new Map(previous?.groups.filter(g => g.tray).map(g => [g.id, g.shown]));
    wbShelf = { list, groups: results, keyword, entriesByBook, cursor: 0, source: db.worldBooks,
        books: db.worldBookCollections, sections: db.worldBookGroups, selecting: !!worldBookShelfSelection };
    removeWorldBookMore(list);
    list.replaceChildren();
    appendWorldBookGroups(prior);
    const placeholder = document.getElementById('no-world-books-placeholder');
    placeholder.hidden = results.length > 0;
    placeholder.textContent = keyword ? '没有匹配的世界书、分组、分类或条目' : '还没有世界书。可以新建分组、添加世界书，或从文件导入。';
    finish?.({ groups: results.length, books: results.reduce((n, g) => n + g.cards.length, 0),
        shown: results.reduce((n, g) => n + g.shown, 0) });
}

function worldBookTrayMarkup({id, name: title, cards, open}, index) {
    const groupId = worldBookEscape(id);
    const name = worldBookEscape(title);
    const selecting = !!worldBookShelfSelection;
    return `
            <div class="tray-wrapper">
                <section class="card-tray${open ? '' : ' collapsed'}" data-wb-index="${index}" aria-label="${name}">
                    ${worldBookCornerClasps()}
                    <div class="tray-head">
                        <button type="button" class="hex-plaque" data-toggle-wb-group="${groupId}"
                            aria-controls="wb-tray-${index}" aria-expanded="${open}">
                            <span class="hex-plaque-title">${name}</span>
                            <span class="hex-plaque-count">${cards.length} 本</span>
                        </button>
                        <div class="tray-head-right">
                            ${selecting ? `<button type="button" class="draw-btn" data-wb-pick-group ${cards.length ? '' : 'disabled'}>全选本组</button>` : `
                            <button type="button" class="draw-btn" data-draw-wb-group ${cards.length ? '' : 'disabled'}>随机查看</button>
                            <button type="button" class="collapse-square wb-group-menu" data-manage-wb-group="${groupId}" aria-label="管理分组：${name}">⋯</button>`}
                            <button type="button" class="collapse-square" data-toggle-wb-group="${groupId}"
                                aria-controls="wb-tray-${index}" aria-expanded="${open}" aria-label="展开或收起${name}"><span aria-hidden="true">▾</span></button>
                        </div>
                    </div>
                    <div class="tray-surface-wrap" id="wb-tray-${index}" ${open ? '' : 'inert'}>
                        <div class="tray-surface-inner">
                            <div class="velvet-mat">
                                <div class="deck-cards-row">
                                    ${cards.length ? '' : '<p class="wb-tray-empty">分组内还没有世界书</p>'}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                <div class="tray-stand-feet" aria-hidden="true"><span class="stand-foot"></span><span class="stand-foot"></span></div>
            </div>`;
}

function appendWorldBookCards(group, limit) {
    const row = group.tray.querySelector('.deck-cards-row');
    const start = group.shown;
    const items = group.cards.slice(start, start + limit);
    row.insertAdjacentHTML('beforeend', items.map(book =>
        renderWorldBookCard(book, wbShelf.entriesByBook.get(book.id) || [])).join(''));
    group.shown += items.length;
    if (group.shown < group.cards.length) {
        addWorldBookMore(row.parentElement, '继续显示本组 · ' + group.shown + ' / ' + group.cards.length, () => {
            const finish = window.OvoCrashWatch?.begin('书籍分批', { shown: group.shown, total: group.cards.length });
            const first = appendWorldBookCards(group, WB_BOOK_BATCH);
            syncWorldBookGroupLoader();
            finish?.({ shown: group.shown });
            return first;
        });
    }
    return row.children[start]?.querySelector('[data-open-book],[data-wb-pick]');
}

function appendWorldBookGroups(prior = new Map()) {
    const { list, groups } = wbShelf;
    const from = wbShelf.cursor;
    let left = WB_BOOK_BATCH;
    // Preserve the materialized portion when a toggle or a batch operation redraws the shelf.
    while (wbShelf.cursor < groups.length) {
        const index = wbShelf.cursor;
        const group = groups[index];
        if ((left <= 0 || index - from >= WB_BOOK_BATCH) && !prior.has(group.id)) break;
        list.insertAdjacentHTML('beforeend', worldBookTrayMarkup(group, index));
        group.tray = list.lastElementChild.querySelector('.card-tray');
        wbShelf.cursor++;
        if (group.open && group.cards.length) {
            appendWorldBookCards(group, Math.max(left, prior.get(group.id) || 1));
            left -= group.shown;
        }
    }
    syncWorldBookGroupLoader();
    if (worldBookShelfSelection) updateWorldBookShelfSelection();
    return groups[from]?.tray.querySelector('.hex-plaque');
}

// Never load two batches at once when a large group is followed by another group.
function syncWorldBookGroupLoader() {
    const { list, groups, cursor } = wbShelf;
    const last = groups[cursor - 1];
    const more = list.querySelector(':scope > .wb-batch-more');
    if (cursor === groups.length || (last?.open && last.shown < last.cards.length)) {
        if (more) discardWorldBookMore(more);
    } else if (!more) {
        addWorldBookMore(list, '继续显示分组', () => {
            const finish = window.OvoCrashWatch?.begin('分组分批', { shown: wbShelf.cursor, total: groups.length });
            const first = appendWorldBookGroups();
            finish?.({ shown: wbShelf.cursor });
            return first;
        });
    }
}

function renderWorldBookCard(book, entries, detail = false) {
    const accents = ['#c3dfee', '#f2d7e0', '#e4e1f5', '#c3dfee'];
    const patterns = ['bg-pat-white-ice', 'bg-pat-white-sakura', 'bg-pat-white-lavender', 'bg-pure-white'];
    const colorIndex = Array.from(book.id).reduce((sum, char) => (sum + char.codePointAt(0)) % accents.length, 0);
    const enabled = book.disabled !== true;
    const name = worldBookEscape(book.name);
    const id = worldBookEscape(book.id);
    const cover = worldBookCover(book.cover);
    const activeCount = enabled ? entries.filter(entry => !entry.disabled).length : 0;
    const artwork = cover
        ? `<img class="card-cover-image" src="${worldBookEscape(cover)}" alt="" decoding="async">`
        : `<div class="card-holo-sheen"></div>
           <div class="card-surface ${patterns[colorIndex]}">${worldBookCardWatermark()}</div>
           ${worldBookCardFrame(accents[colorIndex])}`;
    const caption = cover && detail ? '' : `
        <div class="card-bottom-title">
            <span class="title-cn" title="${name}">${name}</span>
            <span class="title-count">${enabled ? activeCount + '/' + entries.length + ' 条启用' : '整本已停用'}</span>
        </div>`;
    const card = `
        <div class="ccs-card${enabled ? '' : ' is-off'}${cover ? ' has-cover' : ''}">
            ${artwork}
            ${caption}
            ${detail ? '' : worldBookShelfSelection ? `
                <button type="button" class="wb-open-book" role="checkbox" data-wb-pick="${id}"
                    aria-label="${name}" aria-checked="${worldBookShelfSelection.has(book.id)}"></button>` : `
                <button type="button" class="wb-open-book" data-open-book="${id}" aria-label="打开${name}"></button>
                <button type="button" class="card-gem-switch${enabled ? ' active' : ''}" data-toggle-wb-book="${id}"
                    aria-pressed="${enabled}" aria-label="${name}整本启用" title="${enabled ? '停用整本' : '启用整本'}"></button>`}
        </div>`;
    if (detail) return card;
    return `<div class="card-slot">
        <div class="slot-mat-outline" aria-hidden="true"></div>
        ${cover ? '' : `<span class="card-sparkle sp-1" aria-hidden="true">✦</span><span class="card-sparkle sp-2" aria-hidden="true">✧</span>
        <span class="card-sparkle sp-3" aria-hidden="true">✦</span>`}${card}
    </div>`;
}

function toggleWorldBookGroup(button, forceOpen) {
    const tray = button.closest('.card-tray');
    const toggles = tray.querySelectorAll('[data-toggle-wb-group]');
    const group = toggles[0].dataset.toggleWbGroup;
    const open = forceOpen ?? tray.classList.contains('collapsed');
    const model = wbShelf.groups[Number(tray.dataset.wbIndex)];
    if (model.open === open) return;
    const finish = window.OvoCrashWatch?.begin(open ? '展开分组' : '收起分组', { total: model.cards.length });
    model.open = open;
    if (model.cards.length) {
        if (open) appendWorldBookCards(model, WB_BOOK_BATCH);
        else {
            removeWorldBookMore(tray);
            tray.querySelector('.deck-cards-row').replaceChildren();
            model.shown = 0;
        }
    }
    setWorldBookGroupCollapsed(group, !open);
    tray.classList.toggle('collapsed', !open);
    tray.querySelector('.tray-surface-wrap').inert = !open;
    toggles.forEach(toggle => toggle.setAttribute('aria-expanded', String(open)));
    syncWorldBookGroupLoader();
    finish?.({ shown: model.shown });
}

function revealWorldBook(button, delay = 0) {
    if (pendingWorldBookDraw) return;
    const tile = button.closest('.ccs-card');
    const reduce = worldBookMotionOff();
    const open = () => {
        pendingWorldBookDraw = 0;
        tile.classList.remove('is-drawing');
        if (!button.isConnected || !document.getElementById('world-book-screen').classList.contains('active')) return;
        const id = button.dataset.openBook;
        const keyword = document.getElementById('world-book-search-input').value.trim();
        const matchingEntries = keyword && worldBookEntries(id).some(entry => worldBookMatchesSearch(entry, keyword.toLowerCase()));
        openWorldBookCollection(id, matchingEntries ? keyword : '');
    };
    if (reduce) return open();
    if (!delay) tile.classList.add('is-drawing');
    else {
        pendingWorldBookDraw = window.setTimeout(() => {
            tile.classList.add('is-drawing');
            pendingWorldBookDraw = window.setTimeout(open, 280);
        }, delay);
        return;
    }
    pendingWorldBookDraw = window.setTimeout(open, 280);
}

function openWorldBookShelf({ restoreScroll = false } = {}) {
    const lastBook = currentWorldBookCollectionId;
    resetWorldBookSelection();
    currentWorldBookCollectionId = null;
    if (!restoreScroll || !wbShelf || wbShelf.source !== db.worldBooks || wbShelf.books !== db.worldBookCollections ||
        wbShelf.sections !== db.worldBookGroups || wbShelf.selecting !== !!worldBookShelfSelection ||
        wbShelf.keyword !== document.getElementById('world-book-search-input').value.trim().toLowerCase()) renderWorldBookList();
    wbDetail = null;
    const oldList = document.getElementById('world-book-detail-list-container');
    removeWorldBookMore(oldList.parentElement);
    oldList.replaceChildren();
    switchScreen('world-book-screen');
    if (restoreScroll) {
        document.querySelector('#world-book-screen .content').scrollTop = worldBookShelfScroll;
        [...document.querySelectorAll('#world-book-list-container [data-open-book]')]
            .find(button => button.dataset.openBook === lastBook)?.focus({ preventScroll: true });
    }
}

function openWorldBookCollection(id, keyword = '') {
    const finish = window.OvoCrashWatch?.begin('打开世界书', { motion: !worldBookMotionOff() });
    const shelf = document.getElementById('world-book-screen');
    if (shelf.classList.contains('active')) worldBookShelfScroll = shelf.querySelector('.content').scrollTop;
    resetWorldBookSelection();
    expandedWorldBookEntries.clear();
    wbDetail = null;
    currentWorldBookCollectionId = id;
    worldBookDetailFilter = 'all';
    document.getElementById('world-book-detail-search-input').value = keyword;
    renderWorldBookDetailList();
    switchScreen('world-book-detail-screen');
    resetWorldBookDetailScroll();
    const flip = document.getElementById('wb-detail-flip');
    flip.classList.remove('flip-enter');
    if (!worldBookMotionOff()) {
        void flip.offsetWidth;
        flip.classList.add('flip-enter');
    }
    document.getElementById('wb-detail-back').focus({ preventScroll: true });
    finish?.({ total: wbDetail?.matches.length || 0 });
}

function worldBookDetailScroll() {
    return document.querySelector(window.matchMedia('(max-width: 780px)').matches
        ? '#world-book-detail-screen .codex-body' : '#world-book-detail-screen .content');
}

function resetWorldBookDetailScroll() {
    const detail = document.getElementById('world-book-detail-screen');
    detail.querySelector('.codex-body').scrollTop = 0;
    detail.querySelector('.content').scrollTop = 0;
}

function worldBookDetailMatches() {
    const keyword = document.getElementById('world-book-detail-search-input').value.trim().toLowerCase();
    return worldBookEntries().filter(entry => (worldBookDetailFilter !== 'global' || entry.isGlobal)
        && (worldBookDetailFilter !== 'disabled' || !isWorldBookEntryEnabled(entry))
        && (worldBookDetailFilter !== 'constant' || entry.alwaysOn !== false)
        && (worldBookDetailFilter !== 'keyword' || entry.alwaysOn === false)
        && (!keyword || worldBookMatchesSearch(entry, keyword)));
}

function renderWorldBookDetailList() {
    const book = worldBookCollections().find(item => item.id === currentWorldBookCollectionId);
    if (!book) return;
    const finish = window.OvoCrashWatch?.begin('条目列表');
    const allEntries = worldBookEntries();
    const constant = allEntries.filter(entry => entry.alwaysOn !== false).length;
    const groups = worldBookGroups();
    document.getElementById('wb-detail-group').textContent = groups.find(group => group.id === book.groupId)?.name || '未分组';
    document.getElementById('world-book-detail-title').textContent = book.name;
    const author = document.getElementById('wb-detail-author');
    author.textContent = worldBookAuthor(book.author);
    author.parentElement.hidden = !author.textContent;
    document.getElementById('wb-detail-status').textContent = book.disabled ? '已停用' : '已启用';
    document.getElementById('wb-detail-total').textContent = allEntries.length + ' 条';
    document.getElementById('wb-detail-types').textContent = constant + ' / ' + (allEntries.length - constant);
    const cover = document.getElementById('wb-detail-cover');
    cover.innerHTML = renderWorldBookCard(book, allEntries, true);
    cover.closest('.stage-card-halo').classList.toggle('has-cover', Boolean(worldBookCover(book.cover)));
    for (const button of document.querySelectorAll('#wb-detail-filters [data-wb-filter]')) {
        const active = button.dataset.wbFilter === worldBookDetailFilter;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    const isFiltered = document.getElementById('world-book-detail-search-input').value.trim() || worldBookDetailFilter !== 'all';
    const matches = worldBookDetailMatches();
    document.getElementById('wb-entry-list-heading').textContent = isFiltered ? '筛选结果' : '全部条目';
    document.getElementById('wb-entry-list-count').textContent = matches.length + ' 条';
    const back = document.getElementById('wb-detail-back');
    back.textContent = isWorldBookMultiSelectMode ? '‹' : '×';
    back.setAttribute('aria-label', isWorldBookMultiSelectMode ? '退出多选' : '返回书架');
    const list = document.getElementById('world-book-detail-list-container');
    const keyword = document.getElementById('world-book-detail-search-input').value.trim();
    const same = wbDetail?.book === book.id && wbDetail.filter === worldBookDetailFilter && wbDetail.keyword === keyword;
    const limit = same ? Math.max(WB_ENTRY_BATCH, wbDetail.shown) : WB_ENTRY_BATCH;
    wbDetail = { book: book.id, keyword, filter: worldBookDetailFilter, matches, shown: 0, list };
    removeWorldBookMore(list.parentElement);
    list.replaceChildren();
    appendWorldBookEntries(limit);
    if (!same) resetWorldBookDetailScroll();
    const placeholder = document.getElementById('no-world-books-detail-placeholder');
    placeholder.hidden = matches.length > 0;
    placeholder.textContent = isFiltered ? '没有匹配的条目' : '这里还没有条目。';
    document.getElementById('wb-detail-select-btn').disabled = matches.length === 0;
    document.getElementById('world-book-detail-select-all-btn').disabled = matches.length === 0;
    updateWorldBookSelectCount();
    finish?.({ total: allEntries.length, matches: matches.length, shown: wbDetail.shown });
}

function appendWorldBookEntries(limit = WB_ENTRY_BATCH) {
    const { matches, list, shown } = wbDetail;
    const rows = matches.slice(shown, shown + limit);
    list.insertAdjacentHTML('beforeend', rows.map((entry, i) => renderWorldBookEntry(entry, shown + i)).join(''));
    wbDetail.shown += rows.length;
    if (wbDetail.shown < matches.length) {
        addWorldBookMore(list.parentElement, '继续显示条目 · ' + wbDetail.shown + ' / ' + matches.length, () => {
            const finish = window.OvoCrashWatch?.begin('条目分批', { shown: wbDetail.shown, total: matches.length });
            const first = appendWorldBookEntries();
            finish?.({ shown: wbDetail.shown });
            return first;
        });
    }
    return list.children[shown]?.querySelector('[data-open-entry]');
}

function worldBookEntryExcerpt(entry) {
    if (typeof entry.content !== 'string') return '<span role="status">正文格式异常，原始数据已保留。可导出后核对。</span>';
    const excerpt = entry.content.match(/^.{0,360}/su)[0];
    return worldBookEscape(excerpt) + (excerpt.length < entry.content.length ? '…' : '');
}

function toggleWorldBookEntryPreview(entry, button) {
    const row = button.closest('.spell-entry');
    const open = !expandedWorldBookEntries.has(entry.id);
    const finish = window.OvoCrashWatch?.begin(open ? '展开条目' : '收起条目', { chars: entry.content?.length || 0 });
    if (open) {
        expandedWorldBookEntries.add(entry.id);
        row.querySelector('.wb-entry-preview').innerHTML = worldBookEntryExcerpt(entry);
    } else expandedWorldBookEntries.delete(entry.id);
    row.classList.toggle('expanded', open);
    row.querySelector('.spell-body-wrap').inert = !open;
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('.wb-entry-disclosure').firstChild.textContent = open ? '收起正文' : '查看正文';
    finish?.({ expanded: expandedWorldBookEntries.size });
}

function renderWorldBookEntry(entry, index) {
    const escape = worldBookEscape;
    const id = escape(entry.id);
    const selected = selectedWorldBookIds.has(entry.id);
    const open = !isWorldBookMultiSelectMode && expandedWorldBookEntries.has(entry.id);
    const enabled = isWorldBookEntryEnabled(entry);
    const constant = entry.alwaysOn !== false;
    const badge = text => `<span class="wb-badge">${escape(text)}</span>`;
    const badges = [
        !entry.disabled && !enabled ? badge('整本已停用') : '',
        `<span class="lamp-badge ${constant ? 'lamp-const' : 'lamp-kw'}">${constant ? '常驻' : '关键词触发'}</span>`,
        entry.isGlobal ? badge('全局') : '',
        entry.sourceRules ? badge('含原始导入规则') : ''
    ].join('');
    const keywords = constant ? [] : worldBookListValues(entry.keywords);
    const tags = worldBookListValues(entry.tags).map(tag => '#' + tag).join(' ');
    const position = { before: '前', middle: '中', after: '后' }[importWorldBookPosition(entry.position)];
    const articleId = 'wb-entry-body-' + index;
    const name = escape(entry.name || '未命名条目');
    return `
        <li class="spell-entry${constant ? ' is-const' : ''}${enabled ? '' : ' is-disabled'}${open ? ' expanded' : ''}" data-id="${id}">
            <div class="spell-head">
                <button type="button" class="spell-info wb-entry-link" data-open-entry="${id}"
                    ${isWorldBookMultiSelectMode ? 'aria-pressed="' + selected + '"' : 'aria-expanded="' + open + '" aria-controls="' + articleId + '"'}>
                    <span class="spell-title-line"><strong class="spell-name wb-entry-name">${selected ? '✓ ' : ''}${name}</strong></span>
                    <span class="wb-badges">${badges}</span>
                    ${keywords.length ? '<span class="kw-row"><span class="kw-prefix">关键词</span>' +
                        keywords.map(keyword => '<span class="kw-chip">' + escape(keyword) + '</span>').join('') + '</span>' : ''}
                    ${isWorldBookMultiSelectMode ? '' : `<span class="wb-entry-disclosure">${open ? '收起正文' : '查看正文'}<span class="spell-arrow" aria-hidden="true"></span></span>`}
                </button>
                ${isWorldBookMultiSelectMode ? '' : `<div class="spell-actions">
                    <button type="button" class="wb-entry-switch" role="switch" data-toggle-entry="${id}"
                        aria-checked="${!entry.disabled}" aria-label="启用条目 ${name}">
                        <span class="wb-switch-track" aria-hidden="true"></span><span aria-hidden="true">${entry.disabled ? '已停用' : '已启用'}</span>
                    </button>
                </div>`}
            </div>
            ${isWorldBookMultiSelectMode ? '' : `<div class="spell-body-wrap" id="${articleId}" ${open ? '' : 'inert'}>
                <div class="spell-body-inner"><div class="spell-body-content">
                    <div class="spell-text wb-entry-preview">${open ? worldBookEntryExcerpt(entry) : ''}</div>
                    ${typeof entry.content === 'string' ? `<button type="button" class="tab-item wb-read-entry" data-read-entry="${id}">阅读全文</button>` : ''}
                    <div class="spell-foot">
                        <span>注入位置 ${position}</span><span>权重 ${escape(worldBookInjectionWeight(entry))}</span>
                        ${tags ? '<span>' + escape(tags) + '</span>' : ''}
                        <div class="wb-entry-actions">
                            <button type="button" class="tab-item" data-edit-entry="${id}">编辑</button>
                            <button type="button" class="tab-item" data-delete-entry="${id}">删除</button>
                        </div>
                    </div>
                </div></div>
            </div>`}
        </li>`;
}



function renderCategorizedWorldBookList(container, books, selectedIds, idPrefix) {
    container.innerHTML = '';
    if (!books || books.length === 0) {
        container.innerHTML = '<li style="color: var(--ovo-night-muted, #888); text-align: center; padding: 15px;">暂无世界书条目</li>';
        return;
    }

    const groupNames = new Map(worldBookGroups().map(group => [group.id, group.name]));
    const names = new Map(worldBookCollections().map(book => [book.id, (groupNames.get(book.groupId) || '未分组') + ' / ' + book.name]));
    const groups = new Map();
    for (const book of books) {
        const collectionId = worldBookCollectionId(book);
        if (!groups.has(collectionId)) groups.set(collectionId, []);
        groups.get(collectionId).push(book);
    }

    groups.forEach((entries, collectionId) => {
        const label = names.get(collectionId) || '未命名世界书';
        const allSelected = entries.every(entry => selectedIds.includes(entry.id));

        const groupEl = document.createElement('div');
        groupEl.className = 'world-book-category-group';

        groupEl.innerHTML = `
            <div class="world-book-category-header">
                <input type="checkbox" class="category-checkbox" ${allSelected ? 'checked' : ''}>
                <span class="category-name">${worldBookEscape(label)}</span>
                <span class="category-arrow">▼</span>
            </div>
            <ul class="world-book-items-list">
                ${entries.map(book => {
                    const isChecked = selectedIds.includes(book.id);
                    return `
                        <li class="world-book-select-item">
                            <input type="checkbox" class="item-checkbox" id="${idPrefix}-${worldBookEscape(book.id)}" value="${worldBookEscape(book.id)}" ${isChecked ? 'checked' : ''}>
                            <label for="${idPrefix}-${worldBookEscape(book.id)}">${worldBookEscape(book.name)}</label>
                        </li>
                    `;
                }).join('')}
            </ul>
        `;
        container.appendChild(groupEl);
    });

    container.querySelectorAll('.world-book-category-header').forEach(header => {
        header.addEventListener('click', (e) => {
            if (e.target.type === 'checkbox') return; 
            const group = header.closest('.world-book-category-group');
            group.classList.toggle('open');
        });
    });

    container.querySelectorAll('.category-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', (e) => {
            const group = e.target.closest('.world-book-category-group');
            const itemCheckboxes = group.querySelectorAll('.item-checkbox');
            itemCheckboxes.forEach(itemCb => {
                itemCb.checked = e.target.checked;
            });
        });
    });

    container.querySelectorAll('.item-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', (e) => {
            const group = e.target.closest('.world-book-category-group');
            const categoryCheckbox = group.querySelector('.category-checkbox');
            const allItems = group.querySelectorAll('.item-checkbox');
            const allChecked = Array.from(allItems).every(item => item.checked);
            categoryCheckbox.checked = allChecked;
        });
    });
}
