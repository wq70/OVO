let worldBookActionPending = false;

async function runWorldBookAction(action) {
    if (worldBookActionPending) return;
    worldBookActionPending = true;
    try {
        return await action();
    } catch (error) {
        console.error('世界书操作失败', error);
        showToast('世界书操作失败，可以重试');
    } finally {
        worldBookActionPending = false;
    }
}

function resetWorldBookSelection() {
    isWorldBookMultiSelectMode = false;
    selectedWorldBookIds.clear();
}

function updateWorldBookSelectCount() {
    const count = selectedWorldBookIds.size;
    document.getElementById('world-book-detail-select-count').textContent = '已选择 ' + count + ' 项';
    document.getElementById('world-book-detail-multi-select-bar').hidden = !isWorldBookMultiSelectMode;
    document.getElementById('detail-cancel-wb-multi-select-btn').hidden = !isWorldBookMultiSelectMode;
    document.getElementById('wb-manage-book-btn').hidden = isWorldBookMultiSelectMode;
    document.getElementById('wb-detail-select-btn').hidden = isWorldBookMultiSelectMode;
    document.getElementById('detail-add-world-book-btn').hidden = isWorldBookMultiSelectMode;
    ['detail-export-selected-world-books-btn',
        'detail-toggle-selected-world-books-btn', 'detail-delete-selected-world-books-btn'].forEach(id => {
        document.getElementById(id).disabled = count === 0;
    });
    document.getElementById('detail-move-selected-world-books-btn').disabled = count === 0 ||
        !worldBookCollections().some(book => book.id !== currentWorldBookCollectionId);
    document.getElementById('detail-toggle-selected-world-books-btn').textContent =
        count && selectedWorldBookEntries().every(entry => entry.disabled) ? '启用' : '停用';
}

function selectedWorldBookEntries() {
    return worldBookEntries().filter(entry => selectedWorldBookIds.has(entry.id));
}

function setupWorldBookApp() {
    const get = id => document.getElementById(id);
    const on = (id, event, callback) => get(id).addEventListener(event, callback);
    const click = (id, callback) => on(id, 'click', callback);
    const show = id => get(id).classList.add('visible');
    const hide = id => get(id).classList.remove('visible');
    const html = worldBookEscape;
    const input = (id, label, value, extra = '') =>
        `<label>${html(label)}<input type="text" id="${id}" value="${html(value)}" ${extra}></label>`;
    const option = (value, label) => `<option value="${html(value)}">${html(label)}</option>`;
    const selectedFile = get('import-world-book-file-input');
    const editor = get('edit-world-book-form');
    const detail = get('world-book-detail-screen');
    const dialogFields = get('wb-dialog-fields');
    let submitDialog;
    let editScroll = 0;
    let importDestination = {};

    function dialog(title, description, fields, confirmLabel, submit) {
        get('wb-dialog-title').textContent = title;
        get('wb-dialog-description').textContent = description;
        dialogFields.innerHTML = fields;
        get('wb-dialog-confirm').textContent = confirmLabel || '确认';
        get('wb-dialog-confirm').hidden = !submit;
        get('wb-dialog-cancel').textContent = submit ? '取消' : '关闭';
        submitDialog = submit;
        show('wb-dialog');
    }

    on('wb-dialog-form', 'submit', event => {
        event.preventDefault();
        if (!submitDialog) return;
        const submit = submitDialog;
        runWorldBookAction(async () => {
            if (await submit() !== false && submitDialog === submit) hide('wb-dialog');
        });
    });
    click('wb-dialog-cancel', () => {
        if (!worldBookActionPending) hide('wb-dialog');
    });

    function refreshWorldBook() {
        renderWorldBookDetailList();
        renderWorldBookList();
    }

    function editBookPresentation(id) {
        const book = worldBookCollections().find(item => item.id === id);
        if (!book) return;
        let cover = worldBookCover(book.cover);
        dialog('编辑作者和封面', '',
            input('wb-dialog-author', '作者', worldBookAuthor(book.author)) + `
            <div class="wb-cover-field">
                <span>封面</span>
                <img id="wb-dialog-cover-preview" alt="封面预览" hidden>
                <input type="file" id="wb-dialog-cover-file" accept="image/*" hidden>
                <div class="wb-toolbar-row">
                    <button type="button" class="btn btn-secondary" id="wb-dialog-cover-upload"></button>
                    <button type="button" class="btn btn-neutral" id="wb-dialog-cover-reset" disabled>重置封面</button>
                </div>
            </div>`, '保存', async () => {
                const presentation = worldBookPresentation({ author: get('wb-dialog-author').value, cover });
                const collections = worldBookCollections().map(item => {
                    if (item.id !== id) return item;
                    const { author: previousAuthor, cover: previousCover, ...rest } = item;
                    return { ...rest, ...presentation };
                });
                if (!await saveWorldBookChanges({ collections })) return false;
                refreshWorldBook();
                return true;
            });
        const fileInput = get('wb-dialog-cover-file');
        const preview = get('wb-dialog-cover-preview');
        const upload = get('wb-dialog-cover-upload');
        const reset = get('wb-dialog-cover-reset');
        const confirm = get('wb-dialog-confirm');
        function renderPreview() {
            preview.hidden = !cover;
            if (cover) preview.src = cover;
            else preview.removeAttribute('src');
            upload.textContent = cover ? '更换封面' : '上传封面';
            reset.disabled = !cover;
        }
        upload.addEventListener('click', () => fileInput.click());
        reset.addEventListener('click', () => {
            cover = '';
            renderPreview();
        });
        fileInput.addEventListener('change', () => {
            const file = fileInput.files[0];
            fileInput.value = '';
            if (!file) return;
            runWorldBookAction(async () => {
                upload.disabled = reset.disabled = confirm.disabled = true;
                try {
                    const source = await compressImage(file, { quality: 0.85, maxWidth: 1080, maxHeight: 1080 });
                    await decodeWorldBookCover(source);
                    cover = source;
                } catch {
                    showToast('无法读取封面图片，请重新选择');
                } finally {
                    renderPreview();
                    upload.disabled = confirm.disabled = false;
                }
            });
        });
        renderPreview();
    }

    function groupField(canRestore = false) {
        return '<label>分组<select id="wb-dialog-group">' + option('', '未分组') +
            worldBookGroups().map(group => option(group.id, group.name)).join('') +
            (canRestore ? '<option value="" data-restore>保留文件分组</option>' : '') + '</select></label>';
    }

    function addBook(groupId = '') {
        dialog('新建一本世界书', '创建后可以添加条目，或把文件导入这本书。',
            input('wb-dialog-name', '书名', '', 'required maxlength="100"') + groupField(), '创建', async () => {
                const name = get('wb-dialog-name').value.trim();
                if (!name) { showToast('请填写书名'); return false; }
                const target = get('wb-dialog-group').value;
                const book = { id: newWorldBookId(), name, ...(target ? { groupId: target } : {}) };
                if (!await saveWorldBookChanges({ collections: [...worldBookCollections(), book] })) return false;
                setWorldBookGroupCollapsed(target, false);
                get('world-book-search-input').value = '';
                openWorldBookCollection(book.id);
                return true;
            });
        get('wb-dialog-group').value = groupId;
    }

    function editGroup(group) {
        dialog(group ? '重命名分组' : '新建分组', '',
            input('wb-dialog-name', '分组名称', group?.name || '', 'required maxlength="100"'), group ? '保存' : '创建', async () => {
                const name = get('wb-dialog-name').value.trim();
                const groups = worldBookGroups();
                if (!name || name === '未分组' || groups.some(item => item.id !== group?.id && item.name === name)) {
                    showToast('请填写未被使用的分组名称');
                    return false;
                }
                const next = group ? groups.map(item => item.id === group.id ? { ...item, name } : item)
                    : [...groups, { id: newWorldBookId(), name }];
                if (!await saveWorldBookChanges({ groups: next })) return false;
                if (!group) get('world-book-search-input').value = '';
                renderWorldBookList();
                return true;
            });
    }

    function showGroupActions(id) {
        const groups = worldBookGroups();
        const index = groups.findIndex(group => group.id === id);
        const group = groups[index];
        const books = worldBookCollections().filter(book => worldBookGroupId(book) === id);
        const bookIds = new Set(books.map(book => book.id));
        dialog('管理「' + (group?.name || '未分组') + '」', books.length + ' 本世界书', `
            <div class="wb-dialog-actions">
                <button type="button" class="btn btn-secondary" id="wb-group-add">新建世界书</button>
                <button type="button" class="btn btn-secondary" id="wb-group-import">导入到分组</button>
                <button type="button" class="btn btn-secondary" id="wb-group-export">导出分组</button>
                ${group ? `<button type="button" class="btn btn-secondary" id="wb-group-rename">重命名</button>
                    <div class="wb-toolbar-row">
                        <button type="button" class="btn btn-secondary" id="wb-group-up" ${index === 0 ? 'disabled' : ''}>分组上移</button>
                        <button type="button" class="btn btn-secondary" id="wb-group-down" ${index === groups.length - 1 ? 'disabled' : ''}>分组下移</button>
                    </div>
                    <button type="button" class="btn btn-danger" id="wb-group-remove">移除分组</button>` : ''}
            </div>`);
        click('wb-group-add', () => addBook(id));
        click('wb-group-import', () => { hide('wb-dialog'); chooseFile({ groupId: id }); });
        click('wb-group-export', () => runWorldBookAction(() => exportWorldBooks(
            db.worldBooks.filter(entry => bookIds.has(worldBookCollectionId(entry))), group?.name || '未分组', books, group ? [group] : [])));
        if (!group) return;
        click('wb-group-rename', () => editGroup(group));
        function reorder(offset) {
            return runWorldBookAction(async () => {
                const target = index + offset;
                if (target < 0 || target >= groups.length) return;
                const ordered = [...groups];
                [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
                if (!await saveWorldBookChanges({ groups: ordered })) return;
                renderWorldBookList();
                showGroupActions(id);
            });
        }
        click('wb-group-up', () => reorder(-1));
        click('wb-group-down', () => reorder(1));
        click('wb-group-remove', () => dialog('移除分组', '组内世界书将移到「未分组」。', '', '移除分组', async () => {
            const collections = worldBookCollections().map(book => {
                if (book.groupId !== id) return book;
                const { groupId, ...ungrouped } = book;
                return ungrouped;
            });
            if (!await saveWorldBookChanges({ collections, groups: worldBookGroups().filter(item => item.id !== id) })) return false;
            setWorldBookGroupCollapsed(id, false);
            setWorldBookGroupCollapsed('', false);
            renderWorldBookList();
            return true;
        }));
    }

    function chooseFile(destination = {}) {
        importDestination = destination;
        selectedFile.click();
    }

    on('import-world-book-file-input', 'change', async () => {
        const file = selectedFile.files[0];
        selectedFile.value = '';
        if (!file) return;
        const destination = importDestination;
        await runWorldBookAction(async () => {
            let imported;
            try {
                imported = await readWorldBookImport(file);
            } catch (error) {
                showToast('无法读取文件。' + (error.message || '请检查文件格式'));
                return;
            }
            const { books, groups } = imported;
            if (!books.length) {
                if (!groups.length || destination.bookId) return showToast('文件中没有可导入的条目');
                return dialog('导入分组', '将导入 ' + groups.length + ' 个空分组。', '', '确认导入',
                    () => applyWorldBookImport(imported, '', ''));
            }
            const count = books.reduce((total, book) => total + book.entries.length, 0);
            const review = books.reduce((total, book) => total + (book.needsReview || 0), 0);
            const global = books.reduce((total, book) => total + book.entries.filter(entry => entry.isGlobal && !entry.disabled).length, 0);
            const collections = worldBookCollections();
            const sameName = collections.filter(book => books.length === 1 && book.name === books[0].name &&
                (destination.groupId === undefined || worldBookGroupId(book) === destination.groupId));
            const nameFields = books.length === 1
                ? input('wb-dialog-name', '新书名称', books[0].name, 'maxlength="100"')
                : '<p class="wb-import-names">' + books.map(book => html(book.name)).join('、') + '</p>';
            dialog('导入世界书', file.name + ' · ' + books.length + ' 本 · ' + count + ' 条' +
                (review ? '。' + review + ' 条含不兼容的触发或位置设置，导入后会先停用。' : '') +
                (global ? '。' + global + ' 条标记为全局。' : ''),
                '<label>导入到<select id="wb-import-destination">' +
                    option('', books.length === 1 ? '新建一本书' : '按原书分别新建') +
                    collections.map(book => option(book.id, '加入「' + book.name + '」')).join('') +
                '</select></label><div id="wb-import-name-fields">' + nameFields + groupField(Boolean(groups.length)) + '</div>' +
                '<p id="wb-import-dedupe" hidden>加入已有书时，完全相同的条目会跳过。' +
                (books.length === 1 && (books[0].author || books[0].cover) ? '作者和封面仅补充空白字段。' : '') +
                '</p>', '确认导入', async () => {
                    const targetId = get('wb-import-destination').value;
                    const name = get('wb-dialog-name')?.value.trim() || books[0].name;
                    const group = get('wb-dialog-group').selectedOptions[0];
                    const groupId = group?.hasAttribute('data-restore') ? null : group?.value || '';
                    return applyWorldBookImport(imported, targetId, name, groupId);
                });
            const target = get('wb-import-destination');
            target.value = destination.bookId || (destination.groupId === undefined && !groups.length && sameName.length === 1 ? sameName[0].id : '');
            const group = get('wb-dialog-group');
            if (destination.groupId !== undefined) group.value = destination.groupId;
            else if (groups.length) group.selectedIndex = group.options.length - 1;
            const updateTarget = () => {
                get('wb-import-name-fields').hidden = Boolean(target.value);
                get('wb-import-dedupe').hidden = !target.value;
            };
            target.addEventListener('change', updateTarget);
            updateTarget();
        });
    });

    click('add-world-book-btn', () => show('add-world-book-actionsheet'));
    click('wb-method-cancel-btn', () => hide('add-world-book-actionsheet'));
    click('wb-method-group-btn', () => { hide('add-world-book-actionsheet'); editGroup(); });
    click('wb-method-manual-btn', () => { hide('add-world-book-actionsheet'); addBook(); });
    click('wb-method-import-btn', () => { hide('add-world-book-actionsheet'); chooseFile(); });
    on('world-book-search-input', 'input', renderWorldBookList);
    click('world-book-list-container', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if ('toggleWbGroup' in button.dataset) return toggleWorldBookGroup(button);
        if ('manageWbGroup' in button.dataset) return showGroupActions(button.dataset.manageWbGroup);
        if ('openBook' in button.dataset) return revealWorldBook(button);
        if ('toggleWbBook' in button.dataset) return changeBookState(button.dataset.toggleWbBook);
        if ('drawWbGroup' in button.dataset) {
            const tray = button.closest('.card-tray');
            const books = [...tray.querySelectorAll('[data-open-book]')];
            const enabled = books.filter(card => !card.closest('.ccs-card').classList.contains('is-off'));
            const pool = enabled.length ? enabled : books;
            if (!pool.length) return;
            const closed = tray.classList.contains('collapsed');
            if (closed) toggleWorldBookGroup(button, true);
            revealWorldBook(pool[Math.floor(Math.random() * pool.length)], closed ? 210 : 0);
        }
    });

    const canTilt = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    on('world-book-list-container', 'pointermove', event => {
        const card = event.target.closest('.ccs-card');
        if (!card || !canTilt.matches || pendingWorldBookDraw) return;
        const rect = card.parentElement.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = 0.5 - (event.clientY - rect.top) / rect.height;
        card.style.transform = `translateY(-12px) scale(1.02) rotateX(${y * 12}deg) rotateY(${x * 14}deg)`;
    });
    on('world-book-list-container', 'pointerout', event => {
        const slot = event.target.closest('.card-slot');
        if (slot && !(event.relatedTarget instanceof Node && slot.contains(event.relatedTarget))) {
            slot.querySelector('.ccs-card').style.transform = '';
        }
    });

    function changeBookState(id) {
        return runWorldBookAction(async () => {
            const collections = worldBookCollections();
            const book = collections.find(item => item.id === id);
            if (!book) return;
            const disabled = book.disabled !== true;
            const updated = collections.map(item => item === book ? { ...item, disabled } : item);
            if (!await saveWorldBookChanges({ collections: updated })) return;
            renderWorldBookList();
            if (currentWorldBookCollectionId === id) renderWorldBookDetailList();
            if (get('world-book-screen').classList.contains('active')) {
                [...get('world-book-list-container').querySelectorAll('[data-toggle-wb-book]')]
                    .find(button => button.dataset.toggleWbBook === id)?.focus({ preventScroll: true });
            }
            showToast(disabled ? '整本已停用' : '整本已启用');
            return true;
        });
    }

    function showBookActions() {
        const id = currentWorldBookCollectionId;
        const name = worldBookName();
        const collections = worldBookCollections();
        const groupId = worldBookGroupId(collections.find(book => book.id === id));
        const siblings = collections.filter(book => worldBookGroupId(book) === groupId);
        const index = siblings.findIndex(book => book.id === id);
        dialog('管理「' + name + '」', worldBookEntries().length + ' 个条目',
            `<div class="wb-dialog-actions">
                <button type="button" class="btn btn-secondary" id="wb-book-rename">重命名</button>
                <button type="button" class="btn btn-secondary" id="wb-book-presentation">编辑作者和封面</button>
                <button type="button" class="btn btn-secondary" id="wb-book-move">移动到分组</button>
                <button type="button" class="btn btn-secondary" id="wb-book-power">${siblings[index]?.disabled ? '启用整本' : '停用整本'}</button>
                <button type="button" class="btn btn-secondary" id="wb-book-import">导入到本书</button>
                <button type="button" class="btn btn-secondary" id="wb-book-export">导出整本</button>
                <div class="wb-toolbar-row">
                    <button type="button" class="btn btn-secondary" id="wb-book-up" ${index <= 0 ? 'disabled' : ''}>组内前移</button>
                    <button type="button" class="btn btn-secondary" id="wb-book-down" ${index === siblings.length - 1 ? 'disabled' : ''}>组内后移</button>
                </div>
                <button type="button" class="btn btn-danger" id="wb-book-delete">删除整本</button>
            </div>`);
        click('wb-book-rename', () => dialog('重命名世界书', '', input('wb-dialog-name', '书名', name, 'required maxlength="100"'), '保存', async () => {
            const newName = get('wb-dialog-name').value.trim();
            if (!newName) { showToast('请填写书名'); return false; }
            const updated = worldBookCollections().map(book => book.id === id ? { ...book, name: newName } : book);
            if (!await saveWorldBookChanges({ collections: updated })) return false;
            refreshWorldBook();
            return true;
        }));
        click('wb-book-presentation', () => editBookPresentation(id));
        click('wb-book-move', () => {
            dialog('移动世界书', '书内条目的聊天绑定会保留。', groupField(), '确认移动', async () => {
                const target = get('wb-dialog-group').value;
                if (target === groupId) return true;
                const books = worldBookCollections();
                const { groupId: previousGroup, ...book } = books.find(item => item.id === id);
                const updated = [...books.filter(item => item.id !== id), target ? { ...book, groupId: target } : book];
                if (!await saveWorldBookChanges({ collections: updated })) return false;
                setWorldBookGroupCollapsed(target, false);
                refreshWorldBook();
                return true;
            });
            get('wb-dialog-group').value = groupId;
        });
        click('wb-book-power', async () => {
            if (await changeBookState(id) && currentWorldBookCollectionId === id && get('wb-dialog').classList.contains('visible')) {
                showBookActions();
            }
        });
        click('wb-book-import', () => { hide('wb-dialog'); chooseFile({ bookId: id }); });
        click('wb-book-export', () => runWorldBookAction(() => exportWorldBooks(worldBookEntries(id), name,
            worldBookCollections().filter(book => book.id === id))));
        function reorder(offset) {
            return runWorldBookAction(async () => {
                const updated = worldBookCollections();
                const current = updated.findIndex(book => book.id === id);
                const neighbor = siblings[index + offset];
                if (!neighbor || current < 0) return;
                const target = updated.findIndex(book => book.id === neighbor.id);
                if (target < 0) return;
                [updated[current], updated[target]] = [updated[target], updated[current]];
                if (await saveWorldBookChanges({ collections: updated })) {
                    renderWorldBookList();
                    showBookActions();
                }
            });
        }
        click('wb-book-up', () => reorder(-1));
        click('wb-book-down', () => reorder(1));
        click('wb-book-delete', () => dialog('删除整本世界书', '将删除「' + name + '」及其中的全部条目。', '', '确认删除', async () => {
            const removes = worldBookEntries(id).map(entry => entry.id);
            if (!await saveWorldBookChanges({ removes, collections: worldBookCollections().filter(book => book.id !== id) })) return false;
            openWorldBookShelf();
            return true;
        }));
    }

    click('wb-manage-book-btn', showBookActions);
    click('export-world-book-btn', () => show('export-world-book-actionsheet'));
    click('wb-export-cancel-btn', () => hide('export-world-book-actionsheet'));
    click('wb-export-all-btn', () => {
        hide('export-world-book-actionsheet');
        runWorldBookAction(() => exportWorldBooks(db.worldBooks, '全部世界书', worldBookCollections(), worldBookGroups()));
    });
    click('wb-export-custom-btn', () => {
        hide('export-world-book-actionsheet');
        get('wb-custom-export-select-all').checked = false;
        renderCategorizedWorldBookList(get('wb-custom-export-list'), db.worldBooks, [], 'wb-custom-export');
        get('wb-custom-export-count').textContent = '已选 0 项';
        show('world-book-custom-export-modal');
    });
    click('wb-custom-export-close-btn', () => hide('world-book-custom-export-modal'));
    on('wb-custom-export-list', 'change', () => {
        const boxes = [...get('wb-custom-export-list').querySelectorAll('.item-checkbox')];
        const count = boxes.filter(box => box.checked).length;
        get('wb-custom-export-count').textContent = '已选 ' + count + ' 项';
        get('wb-custom-export-select-all').checked = count > 0 && count === boxes.length;
    });
    on('wb-custom-export-select-all', 'change', event => {
        get('wb-custom-export-list').querySelectorAll('input[type=checkbox]').forEach(box => { box.checked = event.target.checked; });
        get('wb-custom-export-list').dispatchEvent(new Event('change'));
    });
    click('wb-custom-export-confirm-btn', () => runWorldBookAction(async () => {
        const ids = new Set([...get('wb-custom-export-list').querySelectorAll('.item-checkbox:checked')].map(box => box.value));
        if (await exportWorldBooks(db.worldBooks.filter(entry => ids.has(entry.id)), '选中的世界书条目')) {
            hide('world-book-custom-export-modal');
        }
    }));

    function returnToBook() {
        renderWorldBookDetailList();
        switchScreen('world-book-detail-screen');
        worldBookDetailScroll().scrollTop = editScroll;
    }

    const reader = get('world-book-reader-screen');
    const readerContent = get('wb-reader-content');
    let readerTrigger;
    let readerReturnOffset;

    function openEntryReader(entry, button) {
        readerTrigger = button;
        readerReturnOffset = worldBookDetailScroll().scrollTop;
        get('wb-reader-title').textContent = entry.name || '未命名条目';
        get('wb-reader-book').textContent = worldBookName();
        readerContent.textContent = entry.content;
        switchScreen(reader.id);
        reader.querySelector('.wb-reader-scroll').scrollTop = 0;
        get('wb-reader-title').focus({ preventScroll: true });
    }

    click('wb-reader-back', event => {
        event.stopPropagation();
        switchScreen(detail.id);
        worldBookDetailScroll().scrollTop = readerReturnOffset;
        readerTrigger.focus({ preventScroll: true });
        readerContent.textContent = '';
    });

    const entryContent = get('world-book-content');
    const expandedEditor = get('wb-expanded-editor');
    const expandedDraft = get('wb-expanded-draft');
    const expandedViewport = window.visualViewport;

    function fitExpandedEditor() {
        if (!expandedViewport) return;
        expandedEditor.style.setProperty('--wb-editor-viewport-top', `${expandedViewport.offsetTop}px`);
        expandedEditor.style.setProperty('--wb-editor-viewport-height', `${expandedViewport.height}px`);
    }

    click('wb-editor-expand', () => {
        expandedDraft.value = entryContent.value;
        fitExpandedEditor();
        expandedViewport?.addEventListener('resize', fitExpandedEditor);
        expandedViewport?.addEventListener('scroll', fitExpandedEditor);
        expandedEditor.showModal();
        expandedDraft.setSelectionRange(entryContent.selectionStart, entryContent.selectionEnd, entryContent.selectionDirection);
        expandedDraft.scrollTop = entryContent.scrollTop;
    });
    click('wb-expanded-cancel', () => expandedEditor.close());
    click('wb-expanded-apply', () => {
        entryContent.value = expandedDraft.value;
        entryContent.setSelectionRange(expandedDraft.selectionStart, expandedDraft.selectionEnd, expandedDraft.selectionDirection);
        entryContent.scrollTop = expandedDraft.scrollTop;
        expandedEditor.close();
    });
    on('wb-expanded-editor', 'close', () => {
        if (expandedEditor.open) return;
        expandedViewport?.removeEventListener('resize', fitExpandedEditor);
        expandedViewport?.removeEventListener('scroll', fitExpandedEditor);
        expandedDraft.value = '';
    });

    const editorHelp = get('wb-editor-help');
    for (const button of editor.querySelectorAll('[data-wb-help-topic]')) {
        button.addEventListener('click', () => {
            const topic = button.dataset.wbHelpTopic;
            get('wb-editor-help-title').textContent = topic === 'weight' ? '权重说明' : '注入位置说明';
            for (const section of editorHelp.querySelectorAll('[data-wb-help-content]')) {
                section.hidden = section.dataset.wbHelpContent !== topic;
            }
            editorHelp.showModal();
        });
    }
    click('wb-editor-help-close', () => editorHelp.close());

    const weightEnabled = get('world-book-weight-enabled');
    const weightInput = get('world-book-weight');
    function updateWeightField() {
        get('wb-editor-weight-field').hidden = !weightEnabled.checked;
        weightInput.disabled = !weightEnabled.checked;
    }
    on('world-book-weight-enabled', 'change', updateWeightField);

    function openEditor(entry) {
        if (entry && typeof entry.content !== 'string') {
            showToast('正文格式异常，原始数据已保留。可导出后核对。');
            return;
        }
        editScroll = worldBookDetailScroll().scrollTop;
        currentEditingWorldBookId = entry?.id || null;
        editor.reset();
        get('edit-world-book-title').textContent = entry ? '编辑条目' : '新建条目';
        get('wb-editor-book').textContent = worldBookName();
        get('world-book-id').value = entry?.id || '';
        get('world-book-name').value = entry?.name || '';
        entryContent.value = entry?.content || '';
        get('world-book-tags').value = worldBookListValues(entry?.tags).join(', ');
        get('world-book-keywords').value = worldBookListValues(entry?.keywords).join(', ');
        weightInput.value = normalizeWorldBookWeight(entry?.weight);
        weightEnabled.checked = isWorldBookWeightEnabled(entry);
        updateWeightField();
        get('world-book-global').checked = !!entry?.isGlobal;
        get('world-book-always-on').checked = entry?.alwaysOn !== false;
        get('world-book-always-on').dispatchEvent(new Event('change'));
        editor.querySelector('input[name="world-book-position"][value="' + importWorldBookPosition(entry?.position) + '"]').checked = true;
        get('wb-detail-flip').classList.remove('flip-enter');
        switchScreen('edit-world-book-screen');
        editor.querySelector('.content').scrollTop = 0;
        entryContent.scrollTop = 0;
    }

    click('detail-add-world-book-btn', () => openEditor());
    document.querySelector('#edit-world-book-screen .back-btn').addEventListener('click', event => {
        event.stopPropagation();
        returnToBook();
    });
    on('world-book-always-on', 'change', event => {
        get('world-book-keywords-group').style.display = event.target.checked ? 'none' : 'block';
    });
    on('edit-world-book-form', 'submit', event => {
        event.preventDefault();
        runWorldBookAction(async () => {
            const name = get('world-book-name').value.trim();
            const content = entryContent.value.trim();
            if (!name || !content) return showToast('名称和正文不能为空');
            const previous = worldBookEntries().find(entry => entry.id === currentEditingWorldBookId);
            const entry = {
                ...previous,
                id: previous?.id || newWorldBookId(),
                name, content,
                position: editor.querySelector('input[name="world-book-position"]:checked').value,
                isGlobal: get('world-book-global').checked,
                alwaysOn: get('world-book-always-on').checked,
                tags: worldBookListValues(get('world-book-tags').value),
                keywords: worldBookListValues(get('world-book-keywords').value),
                weight: normalizeWorldBookWeight(weightInput.valueAsNumber),
                weightEnabled: weightEnabled.checked,
                disabled: !!previous?.disabled
            };
            if (!previous || previous.collectionId) entry.collectionId = currentWorldBookCollectionId;
            if (!await saveWorldBookChanges({ puts: [entry] })) return;
            showToast('条目已保存');
            renderWorldBookList();
            returnToBook();
        });
    });

    click('wb-detail-back', event => {
        event.stopPropagation();
        if (isWorldBookMultiSelectMode) {
            resetWorldBookSelection();
            renderWorldBookDetailList();
        } else {
            openWorldBookShelf({ restoreScroll: true });
        }
    });
    function updateFilters() {
        selectedWorldBookIds.clear();
        renderWorldBookDetailList();
    }
    on('world-book-detail-search-input', 'input', updateFilters);
    click('wb-detail-filters', event => {
        const filter = event.target.closest('[data-wb-filter]');
        if (!filter) return;
        worldBookDetailFilter = filter.dataset.wbFilter;
        updateFilters();
    });
    click('wb-detail-select-btn', () => {
        isWorldBookMultiSelectMode = true;
        renderWorldBookDetailList();
    });
    click('detail-cancel-wb-multi-select-btn', () => {
        resetWorldBookSelection();
        renderWorldBookDetailList();
    });
    click('world-book-detail-select-all-btn', () => {
        const ids = [...get('world-book-detail-list-container').querySelectorAll('[data-open-entry]')].map(button => button.dataset.openEntry);
        if (ids.every(id => selectedWorldBookIds.has(id))) selectedWorldBookIds.clear();
        else ids.forEach(id => selectedWorldBookIds.add(id));
        renderWorldBookDetailList();
    });

    function changeEntryState(entries) {
        return runWorldBookAction(async () => {
            if (!entries.length) return;
            const disabled = entries.some(entry => !entry.disabled);
            if (await saveWorldBookChanges({ puts: entries.map(entry => ({ ...entry, disabled })) })) {
                resetWorldBookSelection();
                refreshWorldBook();
            }
        });
    }

    function keepBookAfterRemovingEntries(entries) {
        if (entries.length !== worldBookEntries().length) return;
        // An older book can be inferred from its entries until its first saved book-level change.
        const collections = worldBookCollections();
        const book = collections.find(item => item.id === currentWorldBookCollectionId);
        if (book && !(Array.isArray(db.worldBookCollections) && db.worldBookCollections.includes(book))) return collections;
    }

    function confirmDeleteEntries(entries) {
        if (!entries.length) return;
        dialog('删除条目', '将从「' + worldBookName() + '」删除 ' + entries.length + ' 条，并解除相关聊天绑定。', '', '确认删除', async () => {
            const collections = keepBookAfterRemovingEntries(entries);
            if (!await saveWorldBookChanges({ removes: entries.map(entry => entry.id), collections })) return false;
            resetWorldBookSelection();
            refreshWorldBook();
            return true;
        });
    }

    click('world-book-detail-list-container', async event => {
        const button = event.target.closest('button');
        if (!button) return;
        const { openEntry, toggleEntry, deleteEntry, editEntry, readEntry } = button.dataset;
        const entry = worldBookEntries().find(item => item.id === (openEntry || toggleEntry || deleteEntry || editEntry || readEntry));
        if (!entry) return;
        if (toggleEntry) {
            const restoreFocus = document.activeElement === button;
            await changeEntryState([entry]);
            if (restoreFocus && !button.isConnected && document.activeElement === document.body) {
                const next = [...get('world-book-detail-list-container').querySelectorAll('[data-toggle-entry]')]
                    .find(item => item.dataset.toggleEntry === toggleEntry);
                (next || get('world-book-detail-search-input')).focus({ preventScroll: true });
            }
            return;
        }
        if (deleteEntry) return confirmDeleteEntries([entry]);
        if (editEntry) return openEditor(entry);
        if (readEntry) return openEntryReader(entry, button);
        if (!isWorldBookMultiSelectMode) return toggleWorldBookEntryPreview(entry, button);
        if (selectedWorldBookIds.has(entry.id)) selectedWorldBookIds.delete(entry.id);
        else selectedWorldBookIds.add(entry.id);
        renderWorldBookDetailList();
    });
    get('world-book-detail-list-container').addEventListener('contextmenu', event => {
        const entry = event.target.closest('[data-open-entry]');
        if (!entry) return;
        event.preventDefault();
        isWorldBookMultiSelectMode = true;
        selectedWorldBookIds.add(entry.dataset.openEntry);
        renderWorldBookDetailList();
    });
    click('detail-export-selected-world-books-btn', () => runWorldBookAction(() =>
        exportWorldBooks(selectedWorldBookEntries(), worldBookName() + ' - 选中条目')));
    click('detail-toggle-selected-world-books-btn', () => changeEntryState(selectedWorldBookEntries()));
    click('detail-delete-selected-world-books-btn', () => confirmDeleteEntries(selectedWorldBookEntries()));

    click('detail-move-selected-world-books-btn', () => {
        const entries = selectedWorldBookEntries();
        if (!entries.length) return;
        dialog('移动条目', '已选 ' + entries.length + ' 条。条目的聊天绑定会跟着保留。',
            '<label>目标世界书<select id="wb-move-book">' +
                worldBookCollections().filter(book => book.id !== currentWorldBookCollectionId)
                    .map(book => option(book.id, book.name)).join('') +
                '</select></label>',
            '确认移动', async () => {
                const collectionId = get('wb-move-book').value;
                const puts = entries.map(entry => ({ ...entry, collectionId }));
                const collections = keepBookAfterRemovingEntries(entries);
                if (!await saveWorldBookChanges({ puts, collections })) return false;
                resetWorldBookSelection();
                refreshWorldBook();
                return true;
            });
    });

    // Give back the book view after other screens return through a global navigation action.
    if (detail.classList.contains('active') && currentWorldBookCollectionId) renderWorldBookDetailList();
}
