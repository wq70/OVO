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
    const trays = groups.map((group, index) => {
        const nameMatches = group.name.toLowerCase().includes(keyword);
        const cards = group.books.filter(book => nameMatches || book.name.toLowerCase().includes(keyword) ||
            (entriesByBook.get(book.id) || []).some(entry => worldBookMatchesSearch(entry, keyword)));
        if (group.id ? !nameMatches && !cards.length : !cards.length) return '';
        const open = Boolean(keyword) || !isWorldBookGroupCollapsed(group.id);
        const groupId = worldBookEscape(group.id);
        const name = worldBookEscape(group.name);
        return `
            <div class="tray-wrapper">
                <section class="card-tray${open ? '' : ' collapsed'}" aria-label="${name}">
                    ${worldBookCornerClasps()}
                    <div class="tray-head">
                        <button type="button" class="hex-plaque" data-toggle-wb-group="${groupId}"
                            aria-controls="wb-tray-${index}" aria-expanded="${open}">
                            <span class="hex-plaque-title">${name}</span>
                            <span class="hex-plaque-count">${cards.length} 本</span>
                        </button>
                        <div class="tray-head-right">
                            <button type="button" class="draw-btn" data-draw-wb-group ${cards.length ? '' : 'disabled'}>随机查看</button>
                            <button type="button" class="collapse-square wb-group-menu" data-manage-wb-group="${groupId}" aria-label="管理分组：${name}">⋯</button>
                            <button type="button" class="collapse-square" data-toggle-wb-group="${groupId}"
                                aria-controls="wb-tray-${index}" aria-expanded="${open}" aria-label="展开或收起${name}"><span aria-hidden="true">▾</span></button>
                        </div>
                    </div>
                    <div class="tray-surface-wrap" id="wb-tray-${index}" ${open ? '' : 'inert'}>
                        <div class="tray-surface-inner">
                            <div class="velvet-mat">
                                <div class="deck-cards-row">
                                    ${cards.map(book => renderWorldBookCard(book, entriesByBook.get(book.id) || [])).join('') ||
                                        '<p class="wb-tray-empty">分组内还没有世界书</p>'}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                <div class="tray-stand-feet" aria-hidden="true"><span class="stand-foot"></span><span class="stand-foot"></span></div>
            </div>`;
    }).join('');
    list.innerHTML = trays;
    const placeholder = document.getElementById('no-world-books-placeholder');
    placeholder.hidden = Boolean(trays);
    placeholder.textContent = keyword ? '没有匹配的世界书、分组、分类或条目' : '还没有世界书。可以新建分组、添加世界书，或从文件导入。';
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
            ${detail ? '' : `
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
    setWorldBookGroupCollapsed(group, !open);
    tray.classList.toggle('collapsed', !open);
    tray.querySelector('.tray-surface-wrap').inert = !open;
    toggles.forEach(toggle => toggle.setAttribute('aria-expanded', String(open)));
}

function revealWorldBook(button, delay = 0) {
    if (pendingWorldBookDraw) return;
    const tile = button.closest('.ccs-card');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    renderWorldBookList();
    switchScreen('world-book-screen');
    if (restoreScroll) {
        document.querySelector('#world-book-screen .content').scrollTop = worldBookShelfScroll;
        [...document.querySelectorAll('#world-book-list-container [data-open-book]')]
            .find(button => button.dataset.openBook === lastBook)?.focus({ preventScroll: true });
    }
}

function openWorldBookCollection(id, keyword = '') {
    const shelf = document.getElementById('world-book-screen');
    if (shelf.classList.contains('active')) worldBookShelfScroll = shelf.querySelector('.content').scrollTop;
    resetWorldBookSelection();
    expandedWorldBookEntries.clear();
    currentWorldBookCollectionId = id;
    worldBookDetailFilter = 'all';
    document.getElementById('world-book-detail-search-input').value = keyword;
    renderWorldBookDetailList();
    switchScreen('world-book-detail-screen');
    resetWorldBookDetailScroll();
    const flip = document.getElementById('wb-detail-flip');
    flip.classList.remove('flip-enter');
    void flip.offsetWidth;
    flip.classList.add('flip-enter');
    document.getElementById('wb-detail-back').focus({ preventScroll: true });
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
    list.innerHTML = matches.map(renderWorldBookEntry).join('');
    const placeholder = document.getElementById('no-world-books-detail-placeholder');
    placeholder.hidden = matches.length > 0;
    placeholder.textContent = isFiltered ? '没有匹配的条目' : '这里还没有条目。';
    document.getElementById('wb-detail-select-btn').disabled = matches.length === 0;
    document.getElementById('world-book-detail-select-all-btn').disabled = matches.length === 0;
    updateWorldBookSelectCount();
}

function worldBookEntryExcerpt(entry) {
    if (typeof entry.content !== 'string') return '<span role="status">正文格式异常，原始数据已保留。可导出后核对。</span>';
    const excerpt = entry.content.match(/^.{0,360}/su)[0];
    return worldBookEscape(excerpt) + (excerpt.length < entry.content.length ? '…' : '');
}

function toggleWorldBookEntryPreview(entry, button) {
    const row = button.closest('.spell-entry');
    const open = !expandedWorldBookEntries.has(entry.id);
    if (open) {
        expandedWorldBookEntries.add(entry.id);
        row.querySelector('.wb-entry-preview').innerHTML = worldBookEntryExcerpt(entry);
    } else expandedWorldBookEntries.delete(entry.id);
    row.classList.toggle('expanded', open);
    row.querySelector('.spell-body-wrap').inert = !open;
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('.wb-entry-disclosure').firstChild.textContent = open ? '收起正文' : '查看正文';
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



function renderCategorizedWorldBookList(container, books, selectedIds, idPrefix, byBook = false) {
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
        const category = byBook ? '' : worldBookCategoryPath(book.category);
        const key = JSON.stringify([collectionId, category]);
        const name = names.get(collectionId) || '未命名世界书';
        if (!groups.has(key)) groups.set(key, { label: category ? name + ' / ' + category : name, entries: [] });
        groups.get(key).entries.push(book);
    }

    groups.forEach(({ label: category, entries: categoryBooks }) => {
        const allInCategorySelected = categoryBooks.every(book => selectedIds.includes(book.id));

        const groupEl = document.createElement('div');
        groupEl.className = 'world-book-category-group';

        groupEl.innerHTML = `
            <div class="world-book-category-header">
                <input type="checkbox" class="category-checkbox" ${allInCategorySelected ? 'checked' : ''}>
                <span class="category-name">${worldBookEscape(category)}</span>
                <span class="category-arrow">▼</span>
            </div>
            <ul class="world-book-items-list">
                ${categoryBooks.map(book => {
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
