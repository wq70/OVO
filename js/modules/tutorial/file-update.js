// Download a release through the browser update lifecycle, then switch on request.
(() => {
    const baseUrl = new URL('../../../', document.currentScript.src).href;
    let operation = null;
    let readyUpdate = null;
    let lastStatus = '更新前建议先备份重要数据。';

    function renderState() {
        const button = document.getElementById('ovo-file-update-btn');
        const status = document.getElementById('ovo-file-update-status');
        if (button) {
            const label = button.querySelector('span') || button;
            label.textContent = '拉取最新文件';
            if (readyUpdate) label.textContent = '刷新页面';
            if (operation) label.textContent = operation.switching ? '正在更新…' : '取消等待';
            button.disabled = !!operation && (operation.confirming || operation.switching);
            button.setAttribute('aria-busy', String(!!operation));
        }
        if (status) status.textContent = lastStatus;
    }

    function report(message) {
        lastStatus = message;
        renderState();
    }

    function busy() {
        if ((typeof isGenerating !== 'undefined' && isGenerating)
            || (typeof loadingBtn !== 'undefined' && loadingBtn)) return true;
        if (document.getElementById('gh-backup-btn')?.style.pointerEvents === 'none') return true;
        if (window.ReplyResilience && typeof db !== 'undefined') {
            return (db.characters || []).some(chat => window.ReplyResilience.hasActive(chat.id, 'private'))
                || (db.groups || []).some(chat => window.ReplyResilience.hasActive(chat.id, 'group'));
        }
        return false;
    }

    function withTimeout(start, timeout, message, signal) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) { reject(signal.reason); return; }
            let cleanup;
            const finish = (error, value) => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', cancel);
                cleanup?.();
                error ? reject(error) : resolve(value);
            };
            const cancel = () => finish(signal.reason);
            const timer = setTimeout(() => finish(new Error(message)), timeout);
            signal?.addEventListener('abort', cancel, { once: true });
            try { cleanup = start(finish); }
            catch (error) { finish(error); }
        });
    }

    function waitForWorker(worker, states, timeout, message, signal) {
        return withTimeout(finish => {
            const changed = () => {
                if (states.includes(worker.state)) finish();
                else if (worker.state === 'redundant') finish(new Error(message));
            };
            worker.addEventListener('statechange', changed);
            queueMicrotask(changed);
            return () => worker.removeEventListener('statechange', changed);
        }, timeout, message, signal);
    }

    async function downloadUpdate(signal) {
        const serviceWorker = navigator.serviceWorker;
        const registration = await withTimeout(finish => {
            (async () => {
                const existing = await serviceWorker.getRegistration(baseUrl);
                if (existing?.scope === baseUrl) return existing;
                return serviceWorker.register(new URL('sw.js', baseUrl).href, { scope: baseUrl, updateViaCache: 'none' });
            })().then(value => finish(null, value), finish);
        }, 30000, '连接网站超时，请稍后重试。', signal);

        let candidate = registration.installing || registration.waiting;
        let installFailure;
        const found = () => { candidate = registration.installing || candidate; };
        const failed = ({ data, source }) => {
            if (data?.type === 'OVO_UPDATE_INSTALL_FAILED' && source?.scriptURL === new URL('sw.js', baseUrl).href) {
                installFailure = data.message;
            }
        };
        registration.addEventListener('updatefound', found);
        serviceWorker.addEventListener('message', failed);
        try {
            await withTimeout(finish => {
                registration.update().then(() => finish(), finish);
            }, 30000, '检查新版本超时，请稍后重试。', signal);
            candidate = registration.installing || registration.waiting || candidate;
            if (candidate) {
                report('正在下载并校验新版文件，当前页面可以继续使用。');
                await waitForWorker(candidate, ['installed', 'activated'], 180000,
                    '新版文件下载或校验未完成，请稍后重试。', signal);
            }
            const worker = candidate || registration.active;
            if (!worker) throw new Error('新版文件下载或校验未完成，请稍后重试。');
            return { registration, worker };
        } catch (error) {
            if (installFailure && !signal.aborted) throw new Error(`新版文件下载或校验未完成。${installFailure}`);
            throw error;
        } finally {
            registration.removeEventListener('updatefound', found);
            serviceWorker.removeEventListener('message', failed);
        }
    }

    async function activateUpdate(worker) {
        await withTimeout(finish => {
            const channel = new MessageChannel();
            channel.port1.onmessage = ({ data }) => {
                finish(data.type === 'done' ? null : new Error(data.message || '新版暂时无法切换，请重试。'));
            };
            try { worker.postMessage({ type: 'OVO_UPDATE_ACTIVATE' }, [channel.port2]); }
            catch (error) { channel.port1.close(); throw error; }
            return () => channel.port1.close();
        }, 10000, '切换新版超时，请重试。');
        await waitForWorker(worker, ['activated'], 10000, '新版暂时无法切换，请重试。');
    }

    async function confirmDownload() {
        const confirmation = customConfirm('更新前建议先使用「备份数据」或上方的仓库备份保存重要数据。\n\n新版下载完成后，点击「刷新页面」会先保存聊天、角色和设置，再打开新版。', '拉取最新文件');
        const modal = document.getElementById('custom-confirm-modal');
        const confirm = document.getElementById('custom-confirm-ok-btn');
        const cancel = document.getElementById('custom-confirm-cancel-btn');
        const originalLabel = confirm.textContent;
        confirm.textContent = '检查并下载';
        const outside = event => { if (event.target === modal) cancel.click(); };
        const keyboard = event => {
            if (event.key === 'Escape') cancel.click();
            else if (event.key === 'Tab') (document.activeElement === cancel ? confirm : cancel).focus();
            else return;
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        modal?.addEventListener('click', outside);
        if (modal) document.addEventListener('keydown', keyboard, true);
        cancel?.focus();
        try { return await confirmation; }
        finally {
            confirm.textContent = originalLabel;
            modal?.removeEventListener('click', outside);
            if (modal) document.removeEventListener('keydown', keyboard, true);
        }
    }

    async function run() {
        if (operation) {
            if (!operation.switching && !operation.confirming) operation.controller.abort();
            return;
        }
        if (!/^https?:$/.test(location.protocol) || !navigator.serviceWorker || !window.isSecureContext) {
            report('请通过 HTTPS 网站链接打开后再更新。');
            return;
        }
        if (busy()) { report('请先等待回复生成或备份完成，再拉取更新。'); return; }
        const current = { controller: new AbortController(), confirming: !readyUpdate, switching: !!readyUpdate };
        const button = document.getElementById('ovo-file-update-btn');
        operation = current;
        renderState();
        let reloading = false;
        try {
            if (!readyUpdate) {
                if (!await confirmDownload()) return;
                current.confirming = false;
                report('正在检查网站有没有新版…');
                button?.focus({ preventScroll: true });
                readyUpdate = await downloadUpdate(current.controller.signal);
                report(readyUpdate.registration.waiting || !navigator.serviceWorker.controller
                    ? '新版文件已准备好，点击「刷新页面」切换。'
                    : '版本检查完成，点击「刷新页面」重新打开。');
                return;
            }

            const { worker, registration } = readyUpdate;
            if (worker?.state === 'redundant' && !registration.waiting) {
                readyUpdate = null;
                throw new Error('可用版本已变化，请重新拉取。');
            }
            report('正在保存当前数据…');
            if (typeof characterSaveQueues !== 'undefined' && typeof groupSaveQueues !== 'undefined') {
                const results = await Promise.all([...characterSaveQueues.values(), ...groupSaveQueues.values()].map(task => task.promise));
                if (results.some(value => value === false)) throw new Error('当前数据保存失败，请先备份再刷新。');
            }
            if (typeof saveData !== 'function' || await saveData() === false) {
                throw new Error('当前数据保存失败，请先备份再刷新。');
            }
            if (busy()) throw new Error('请先等回复或备份完成，再刷新页面。');
            // Only switch the release that finished downloading for this page.
            if (registration.waiting === worker) await activateUpdate(worker);
            else if (registration.waiting || registration.active !== worker) {
                readyUpdate = null;
                throw new Error('可用版本已变化，请重新拉取。');
            } else if (worker.state !== 'activated') {
                await waitForWorker(worker, ['activated'], 10000, '新版暂时无法切换，请重试。');
            }
            if (busy()) throw new Error('请先等回复或备份完成，再刷新页面。');
            report('数据已保存，正在刷新页面…');
            location.reload();
            reloading = true;
        } catch (error) {
            report(current.controller.signal.aborted ? '已取消等待，可以继续使用当前页面。'
                : error.message || '更新未完成，请稍后重试。');
        } finally {
            if (!reloading) operation = null;
            renderState();
            if (current.confirming || current.switching && !reloading) button?.focus({ preventScroll: true });
        }
    }

    window.OVOFileUpdate = { baseUrl, run, renderState };
})();
