(function () {
    const dialog = document.getElementById('expanded-text-editor');
    const title = document.getElementById('expanded-text-editor-title');
    const draft = document.getElementById('expanded-text-editor-draft');
    const viewport = window.visualViewport;
    let trigger;
    let source;
    let returningThroughHistory = false;
    let pressedBackdrop = false;

    function fitToViewport() {
        dialog.style.setProperty('--expanded-editor-top', `${viewport.offsetTop}px`);
        dialog.style.setProperty('--expanded-editor-left', `${viewport.offsetLeft}px`);
        dialog.style.setProperty('--expanded-editor-height', `${viewport.height}px`);
        dialog.style.setProperty('--expanded-editor-width', `${viewport.width}px`);
    }

    function closeEditor() {
        dialog.close();
        viewport?.removeEventListener('resize', fitToViewport);
        viewport?.removeEventListener('scroll', fitToViewport);
        trigger.focus({ preventScroll: true });
        draft.value = '';
        source = trigger = null;

        if (history.state?.ovoExpandedTextEditor) {
            returningThroughHistory = true;
            history.back();
        }
    }

    document.querySelectorAll('[data-expand-textarea]').forEach(button => {
        button.addEventListener('click', () => {
            if (dialog.open || returningThroughHistory) return;
            trigger = button;
            source = document.getElementById(button.dataset.expandTextarea);
            title.textContent = source.labels[0].textContent.trim();
            draft.value = source.value;
            draft.placeholder = source.placeholder;
            pressedBackdrop = false;

            if (viewport) {
                fitToViewport();
                viewport.addEventListener('resize', fitToViewport);
                viewport.addEventListener('scroll', fitToViewport);
            }
            dialog.showModal();
            draft.setSelectionRange(source.selectionStart, source.selectionEnd, source.selectionDirection);
            draft.scrollTop = source.scrollTop;

            // Give browser Back a same-page entry in addition to the native dialog's close handling.
            if (!history.state?.ovoExpandedTextEditor) {
                try {
                    history.pushState({ ...history.state, ovoExpandedTextEditor: true }, '');
                } catch (error) {
                    if (error.name !== 'SecurityError') throw error;
                }
            }
        });
    });

    document.getElementById('expanded-text-editor-apply').addEventListener('click', () => {
        const field = source;
        const changed = field.value !== draft.value;
        field.value = draft.value;
        field.setSelectionRange(draft.selectionStart, draft.selectionEnd, draft.selectionDirection);
        closeEditor();
        if (changed) field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    document.getElementById('expanded-text-editor-cancel').addEventListener('click', closeEditor);
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeEditor();
    });
    dialog.addEventListener('pointerdown', event => {
        pressedBackdrop = event.target === dialog;
    });
    dialog.addEventListener('click', event => {
        if (pressedBackdrop && event.target === dialog) closeEditor();
        pressedBackdrop = false;
    });
    window.addEventListener('popstate', event => {
        returningThroughHistory = false;
        if (dialog.open && !event.state?.ovoExpandedTextEditor) closeEditor();
    });
})();
