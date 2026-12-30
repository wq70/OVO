(() => {
    'use strict';

    const format = window.OVOSelfBackupFormat;
    const CONFIG_KEY = 'ovo_self_hosted_backup';
    const BLOCK_SIZE = format.PART_SIZE;
    const STATE_EVENT = 'ovo-self-backup-state';
    const OFFLINE_HEARTBEAT_MS = 20_000;
    const OFFLINE_SYNC_MS = 60_000;
    const offlineDelay = {
        defaultSeconds: 90,
        minSeconds: 10,
        maxSeconds: 86_400,
        isValid(seconds) {
            return Number.isInteger(seconds) && seconds >= this.minSeconds && seconds <= this.maxSeconds;
        },
        get inputHint() {
            return '请输入 ' + this.minSeconds + ' 到 ' + this.maxSeconds + ' 之间的整数秒数';
        }
    };
    const intervals = [6, 12, 24, 48, 72, 168];
    const state = { message: '', busy: false, cancellable: false, pausable: false, pending: false, latest: null };
    const memoryDrafts = new Map();
    const unlocked = new Map();
    let operation = null;
    let scheduled = false;
    let initialized = false;
    let starting = false;
    let offlineSync = null;
    let offlineHeartbeat;
    let nextOfflineSync = 0;

    function readConfig() {
        try {
            return JSON.parse(localStorage.getItem(CONFIG_KEY)) || {};
        } catch (_) {
            return {};
        }
    }

    function config() {
        const saved = readConfig();
        const auto = { enabled: false, hours: 24, mode: 'password', remember: false, offlineSession: null, ...saved.auto };
        if (!BACKUP_INTERVAL.isValid(auto.hours)) auto.hours = 24;
        if (!offlineDelay.isValid(auto.offlineSeconds)) auto.offlineSeconds = null;
        return {
            ...saved,
            retention: saved.retention || { type: 'all' },
            auto
        };
    }

    function storeConfig(settings) {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(settings));
        if (initialized) scheduleOfflineHeartbeat();
        announce();
    }

    function announce(fields = {}) {
        Object.assign(state, fields);
        window.dispatchEvent(new Event(STATE_EVENT));
    }

    function urlFor(value) {
        let url;
        try {
            url = new URL(value.trim());
        } catch (_) {
            throw new Error('请输入完整的服务地址');
        }
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
            url.username || url.password || url.search || url.hash) throw new Error('请输入有效的 HTTPS 服务地址');
        return url.origin + url.pathname.replace(/\/+$/, '');
    }

    async function request(settings, path, { method = 'GET', json, body, headers, signal, file = false, timeoutMs } = {}) {
        if (!settings.address || !settings.token) throw new Error('请先配置备份服务器');
        const authHeaders = { Authorization: 'Bearer ' + settings.token, ...headers };
        if (json !== undefined) {
            authHeaders['Content-Type'] = 'application/json';
            body = JSON.stringify(json);
        }
        const timeout = file ? null : AbortSignal.timeout(timeoutMs ??
            (path.endsWith('/complete') ? 180_000 : body instanceof Blob ? 90_000 : 25_000));
        const combined = timeout && signal ? AbortSignal.any([timeout, signal]) : signal || timeout || undefined;
        let response;
        try {
            response = await fetch(settings.address + '/api/' + path, {
                method, headers: authHeaders, body, signal: combined, credentials: 'omit',
                redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer'
            });
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (combined?.aborted) throw new Error('连接超时，请稍后重试');
            throw new Error('无法连接备份服务，请检查地址、HTTPS 和站点访问配置');
        }
        if (!response.ok) {
            if (response.status === 401) throw new Error('连接令牌无效');
            const result = await response.json().catch(() => ({}));
            const message = typeof result.error === 'string' && result.error.length < 180
                ? result.error.replaceAll(settings.token, '［已隐藏］').replaceAll(settings.address, '［已隐藏］')
                : '备份服务返回错误（' + response.status + '）';
            const error = new Error(message);
            error.status = response.status;
            throw error;
        }
        if (file) return response.blob();
        if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('此地址未返回 OVO 备份服务数据');
        return response.json();
    }

    function table() {
        return dexieDB.selfHostedBackupState;
    }

    function stateId(kind, settings) {
        return kind + ':' + settings.address;
    }

    function getDraft(settings) {
        const id = stateId('upload', settings);
        return memoryDrafts.get(id) || table().get(id);
    }

    async function saveDraft(settings, job) {
        const id = stateId('upload', settings);
        const row = { ...job, id };
        try {
            await table().put(row);
            memoryDrafts.delete(id);
            return true;
        } catch (error) {
            if (!['QuotaExceededError', 'DataCloneError'].includes(error.name) &&
                !['QuotaExceededError', 'DataCloneError'].includes(error.inner?.name)) throw error;
            memoryDrafts.set(id, row);
            return false;
        }
    }

    async function deleteDraft(settings) {
        const id = stateId('upload', settings);
        memoryDrafts.delete(id);
        await table().delete(id);
    }

    async function refreshState() {
        const settings = config();
        if (!settings.address) return announce({ pending: false, latest: null });
        const [draft, latest] = await Promise.all([getDraft(settings), table().get(stateId('latest', settings))]);
        if (settings.address !== config().address) return;
        announce({ pending: !!draft, latest: latest?.record || null });
    }

    async function ping(address, token) {
        const settings = { address: urlFor(address), token: token.trim() };
        if (!/^[A-Za-z0-9_-]{32,256}$/.test(settings.token)) throw new Error('请填写部署时生成的连接令牌');
        const result = await request(settings, 'status');
        if (result.service !== 'ovo-backup' || result.protocol !== 1 || result.partSize !== BLOCK_SIZE) {
            throw new Error('此地址的备份服务协议不兼容');
        }
        return { settings, result };
    }

    async function saveConnection(address, token) {
        const { settings, result } = await ping(address, token);
        if (!result.writable) throw new Error('服务器的备份目录无法写入');
        const old = config();
        const auto = old.address === settings.address ? old.auto :
            { ...old.auto, enabled: false, remember: false, offlineSession: null };
        let stopped = true;
        if (old.address && old.address !== settings.address) {
            stopped = await stopOffline(old).then(() => true, () => false);
            offlineSync?.abort();
            nextOfflineSync = 0;
            const key = stateId('secret', old);
            unlocked.delete(key);
            await table().delete(key);
        }
        storeConfig({ ...old, ...settings, auto, device: old.device || format.id() });
        announce({ message: stopped ? '已连接备份服务器' : '已连接新服务器 · 旧服务器未收到关闭离线备份的通知',
            ...(old.address !== settings.address ? { offlineStatus: '' } : {}) });
        await refreshState();
        void schedule();
        void refreshOffline({ force: true });
        return result;
    }

    async function disconnect() {
        const settings = config();
        let stopped = true;
        if (settings.address) {
            stopped = await stopOffline(settings).then(() => true, () => false);
            offlineSync?.abort();
            nextOfflineSync = 0;
            const key = stateId('secret', settings);
            unlocked.delete(key);
            await table().delete(key);
        }
        storeConfig({ device: settings.device, retention: settings.retention });
        announce({ message: stopped ? '连接已移除' : '连接已移除 · 服务器未收到关闭离线备份的通知',
            pending: false, latest: null, offlineStatus: '' });
    }

    async function check() {
        const { address, token } = config();
        if (!address) throw new Error('请先配置备份服务器');
        return (await ping(address, token)).result;
    }

    const list = () => request(config(), 'backups').then(result => result.backups);

    async function changeRecord(id, method, json) {
        const settings = config();
        const result = await request(settings, 'backups/' + id, { method, json });
        const latestId = stateId('latest', settings);
        if (method === 'DELETE') {
            const latest = await table().get(latestId);
            if (latest?.record?.id === id) {
                await table().put({ ...latest, record: null, fingerprint: null });
                await refreshState();
            }
        }
        return result;
    }

    async function getSecret(settings, mode) {
        const key = stateId('secret', settings);
        const memory = unlocked.get(key);
        if (memory?.mode === mode) return memory.secret;
        if (settings.auto.remember) {
            const saved = await table().get(key);
            if (saved?.mode === mode) return saved.secret;
        }
        return null;
    }

    async function savePolicy(policy, retention, secret) {
        if (!BACKUP_INTERVAL.isValid(policy.hours)) throw new Error(BACKUP_INTERVAL.inputHint);
        if (!Object.hasOwn(format.MODES, policy.mode)) throw new Error('请选择有效的自动备份设置');
        if (!['all', 'count', 'days'].includes(retention.type) || (retention.type !== 'all' &&
            (!Number.isInteger(retention.value) || retention.value < 1 || retention.value > 3650))) {
            throw new Error('请输入 1 到 3650 之间的保留数量或天数');
        }
        const settings = config();
        const { offline, ...automatic } = policy;
        const offlineSeconds = policy.offlineSeconds === undefined ? settings.auto.offlineSeconds : policy.offlineSeconds;
        if (offlineSeconds !== null && !offlineDelay.isValid(offlineSeconds)) throw new Error(offlineDelay.inputHint);
        const enabled = automatic.enabled || offline;
        if (enabled && !settings.address) throw new Error('请先配置备份服务器');
        const changed = policy.mode !== settings.auto.mode || !!secret;
        let offlineSession = null;
        if (offline) {
            offlineSession = (!changed && settings.auto.offlineSession) || format.id();
            const json = { session: offlineSession, retention };
            if (offlineSeconds !== null) {
                const status = await request(settings, 'status');
                if (status.customOfflineDelay !== true) throw new Error('请先升级自建备份服务器，再设置自定义秒数');
                json.offlineSeconds = offlineSeconds;
            }
            try {
                await request(settings, 'offline/' + settings.device, {
                    method: 'PUT', json
                });
            } catch (error) {
                if (error.status === 404) throw new Error('请先升级自建备份服务器，再开启离线备份');
                throw error;
            }
        } else {
            await stopOffline(settings);
        }
        if (settings.address) {
            const id = stateId('secret', settings);
            const available = secret || await getSecret(settings, policy.mode);
            if (enabled && policy.mode !== 'plain' && available) {
                if (policy.remember) await table().put({ id, mode: policy.mode, secret: available });
                else await table().delete(id);
                unlocked.set(id, { mode: policy.mode, secret: available });
            } else {
                await table().delete(id);
                unlocked.delete(id);
            }
        }
        storeConfig({ ...settings, auto: { ...automatic, offlineSession, offlineSeconds,
            changedAt: changed ? Date.now() : settings.auto.changedAt }, retention });
        if (offlineSession !== settings.auto.offlineSession) {
            offlineSync?.abort();
            nextOfflineSync = 0;
            announce({ offlineStatus: '' });
        }
        if (offlineSession) void refreshOffline({ force: true });
        if (policy.enabled) void schedule(!settings.auto.enabled || changed);
    }

    async function unlockAuto(secret) {
        const settings = config();
        if (!settings.address || (!settings.auto.enabled && !settings.auto.offlineSession) ||
            settings.auto.mode === 'plain') throw new Error('请先开启加密自动备份');
        const id = stateId('secret', settings);
        if (settings.auto.remember) await table().put({ id, mode: settings.auto.mode, secret });
        unlocked.set(id, { mode: settings.auto.mode, secret });
        void schedule();
        void refreshOffline({ force: true });
    }

    async function lease(task) {
        if (navigator.locks) {
            return navigator.locks.request('ovo-self-hosted-backup', { ifAvailable: true }, lock => lock ? task() : null);
        }
        const store = table();
        const id = 'working-lease';
        const owner = format.id();
        const expires = () => Date.now() + 300_000;
        const granted = await dexieDB.transaction('rw', store, async () => {
            if ((await store.get(id))?.expires > Date.now()) return false;
            await store.put({ id, owner, expires: expires() });
            return true;
        });
        if (!granted) return null;
        const extend = setInterval(() => {
            void dexieDB.transaction('rw', store, async () => {
                if ((await store.get(id))?.owner === owner) await store.put({ id, owner, expires: expires() });
            }).catch(() => {});
        }, 30_000);
        try {
            return await task();
        } finally {
            clearInterval(extend);
            await dexieDB.transaction('rw', store, async () => {
                if ((await store.get(id))?.owner === owner) await store.delete(id);
            });
        }
    }

    async function run(task, quiet = false) {
        if (operation || starting) {
            if (quiet) return;
            throw new Error('已有备份任务正在运行');
        }
        starting = true;
        try {
            const result = await lease(async () => {
                const active = { controller: new AbortController(), cancel: '', job: null };
                operation = active;
                announce({ busy: true });
                try {
                    await task(active);
                } catch (error) {
                    if (!active.cancel || !active.controller.signal.aborted) throw error;
                    announce({ message: '操作已取消' });
                } finally {
                    operation = null;
                    announce({ busy: false, cancellable: false, pausable: false });
                    await refreshState().catch(() => {});
                }
                return true;
            });
            if (!result && !quiet) throw new Error(offlineSync ? '正在同步离线备份，请稍后重试' : '另一个标签页正在处理备份，请稍后重试');
        } finally {
            starting = false;
        }
    }

    function abort(kind) {
        if (!operation || !state.cancellable) return;
        operation.cancel = kind;
        operation.controller.abort();
    }

    function percentage(done, total) {
        return Math.floor(100 * done / total) + '%';
    }

    async function snapshot(signal, quiet = false) {
        if (!quiet) announce({ message: '正在打包完整数据…', cancellable: true });
        if (await saveData() === false) throw new Error('当前数据保存失败，请重试');
        signal.throwIfAborted();
        return createCompressedBackupBlob({ selfHosted: true, signal, onProgress: quiet ? undefined : progress => {
            if (progress.processedMessages) announce({ message: '正在打包 · ' + progress.processedMessages + ' 条消息' });
        } });
    }

    async function uploadParts(settings, job, signal, onProgress) {
        const path = 'uploads/' + job.uploadId;
        const headers = { mode: job.mode, createdAt: job.createdAt, size: job.file.size,
            digest: job.digest, device: settings.device, retention: job.retention, offlineSession: job.offlineSession };
        const timeoutMs = job.offlineSession ? 180_000 : undefined;
        let { received, complete } = await request(settings, path, { method: 'POST', json: headers, signal, timeoutMs });
        if (!Number.isSafeInteger(received) || received < 0 || received > job.file.size ||
            (received !== job.file.size && received % BLOCK_SIZE !== 0)) throw new Error('服务器返回的上传位置无效');
        if (!complete) {
            while (received < job.file.size) {
                signal.throwIfAborted();
                onProgress?.(received, job.file.size);
                const part = job.file.slice(received, received + BLOCK_SIZE);
                const checksum = format.hex(await format.sha256(await part.arrayBuffer()));
                const finalTimeout = received + part.size === job.file.size ? timeoutMs : undefined;
                const next = await request(settings, path, { method: 'PUT', body: part, signal, timeoutMs: finalTimeout, headers: {
                    'Content-Type': 'application/octet-stream', 'X-OVO-Offset': String(received), 'X-OVO-SHA256': checksum
                } });
                if (next.received !== received + part.size) throw new Error('服务器返回的上传位置无效');
                received = next.received;
            }
        }
        signal.throwIfAborted();
    }

    async function upload(settings, job, active) {
        const signal = active.controller.signal;
        announce({ message: '正在连接备份服务…', cancellable: true, pausable: true });
        active.job = job;
        await uploadParts(settings, job, signal, (done, total) => {
            announce({ message: '正在上传 · ' + percentage(done, total), cancellable: true });
        });
        announce({ message: '正在校验并保存备份…', cancellable: false, pausable: false });
        const record = await request(settings, 'uploads/' + job.uploadId + '/complete', { method: 'POST', signal });
        const id = stateId('latest', settings);
        await table().put({ id, record, fingerprint: job.fingerprint, checkedAt: Date.now(), policyTime: job.policyTime });
        await deleteDraft(settings);
        announce({ message: '完整备份已保存', latest: record, pending: false });
    }

    async function processBackup(settings, action) {
        await run(async active => {
            const signal = active.controller.signal;
            try {
                let draft = await getDraft(settings);
                if (draft) {
                    if (!action.resume && (!action.auto || !draft.auto || draft.paused)) {
                        if (action.auto) return;
                        throw new Error('有一份待上传的备份，请先续传或取消');
                    }
                    await saveDraft(settings, { ...draft, paused: false });
                    await upload(settings, draft, active);
                    return;
                }
                if (action.resume) throw new Error('没有待续传的备份');
                const createdAt = Date.now();
                const data = await snapshot(signal);
                announce({ message: '正在检查备份数据…' });
                const fingerprint = await format.digestBlob(data, signal);
                const id = stateId('latest', settings);
                const latest = await table().get(id);
                if (action.auto && latest?.fingerprint === fingerprint && latest.record?.mode === action.mode &&
                    (latest.policyTime || 0) >= (settings.auto.changedAt || 0)) {
                    await table().put({ ...latest, checkedAt: Date.now() });
                    announce({ message: '数据没有变化，已跳过本次自动备份' });
                    return;
                }
                const file = await format.wrap(data, { mode: action.mode, secret: action.secret, createdAt, signal,
                    onProgress: (done, total) => announce({
                        message: (action.mode === 'plain' ? '正在封装 · ' : '正在加密 · ') + percentage(done, total)
                    })
                });
                signal.throwIfAborted();
                draft = { uploadId: format.id(), file, createdAt, fingerprint, mode: action.mode, auto: !!action.auto,
                    policyTime: settings.auto.changedAt, retention: settings.retention,
                    digest: await format.digestBlob(file, signal), paused: false };
                signal.throwIfAborted();
                active.job = draft;
                await saveDraft(settings, draft);
                announce({ pending: true });
                await upload(settings, draft, active);
            } catch (error) {
                if (active.cancel === 'discard') {
                    if (active.job) {
                        await deleteDraft(settings);
                        await request(settings, 'uploads/' + active.job.uploadId, { method: 'DELETE', signal: AbortSignal.timeout(5000) })
                            .catch(() => {});
                    }
                    announce({ message: '本次备份已取消' });
                } else if (active.cancel === 'pause' && active.job) {
                    const saved = await saveDraft(settings, { ...active.job, paused: true });
                    announce({ message: saved ? '已暂停，可以稍后续传' : '已暂停，请在此页面续传' });
                } else if (active.cancel) {
                    announce({ message: '本次备份已取消' });
                } else {
                    announce({ message: error.message + (active.job ? '。可从断点续传' : '') });
                    if (!action.auto) throw error;
                }
            }
        }, !!action.auto);
    }

    async function removeDraft() {
        const settings = config();
        await run(async () => {
            const job = await getDraft(settings);
            if (!job) return;
            await deleteDraft(settings);
            await request(settings, 'uploads/' + job.uploadId, { method: 'DELETE', signal: AbortSignal.timeout(5000) }).catch(() => {});
            announce({ message: '待上传的备份已取消' });
        });
    }

    async function schedule(force = false) {
        if (window.OvoRescue?.locked || window.OvoRescue?.isCopy || window.OvoRescue?.busy) return;
        if (scheduled || starting || document.visibilityState === 'hidden' || navigator.onLine === false) return;
        const settings = config();
        if (!settings.address || !settings.auto.enabled) return;
        scheduled = true;
        try {
            const draft = await getDraft(settings);
            if (draft && (!draft.auto || draft.paused)) return;
            const previous = await table().get(stateId('latest', settings));
            if (!force && !draft && Date.now() - (previous?.checkedAt || 0) < settings.auto.hours * 3600_000) return;
            const { mode } = settings.auto;
            const secret = draft || mode === 'plain' ? null : await getSecret(settings, mode);
            if (!draft && mode !== 'plain' && !secret) return announce({ message: '自动备份等待解锁' });
            await processBackup(settings, { auto: true, mode, secret });
        } catch (error) {
            announce({ message: error.message });
        } finally {
            scheduled = false;
        }
    }

    async function stopOffline(settings) {
        const session = settings.auto.offlineSession;
        if (session) await request(settings, 'offline/' + settings.device, { method: 'DELETE', json: { session } });
    }

    async function refreshOffline({ atExit = false, force = false } = {}) {
        if (window.OvoRescue?.locked || window.OvoRescue?.isCopy || window.OvoRescue?.busy) return;
        const settings = config();
        const session = settings.auto.offlineSession;
        if (!settings.address || !session || navigator.onLine === false ||
            (!atExit && document.visibilityState === 'hidden')) return;
        const isCurrent = () => {
            const latest = config();
            return !window.OvoRescue?.locked && !window.OvoRescue?.busy
                && latest.address === settings.address && latest.auto.offlineSession === session;
        };
        const report = offlineStatus => { if (isCurrent()) announce({ offlineStatus }); };
        try {
            const remote = atExit ? null : await request(settings, 'offline/' + settings.device, {
                method: 'POST', json: { session }
            });
            if (remote?.syncedAt && !state.offlineStatus) {
                report('最近同步 · ' + new Date(remote.syncedAt).toLocaleString());
            }
            if (offlineSync || !isCurrent() || (!force && Date.now() < nextOfflineSync)) return;
            const controller = new AbortController();
            offlineSync = controller;
            try {
                const { mode } = settings.auto;
                const secret = mode === 'plain' ? null : await getSecret(settings, mode);
                if (mode !== 'plain' && !secret) return report('解锁后继续同步离线备份');
                await lease(async () => {
                    const id = stateId('offline', settings);
                    const previous = await table().get(id);
                    if (!isCurrent()) return;
                    const { signal } = controller;
                    const createdAt = Date.now();
                    const data = await snapshot(signal, true);
                    const fingerprint = await format.digestBlob(data, signal);
                    if (previous?.session === session && previous.fingerprint === fingerprint &&
                        (atExit || previous.uploadId === remote?.snapshotId)) {
                        nextOfflineSync = Date.now() + OFFLINE_SYNC_MS;
                        return report('最近同步 · ' + new Date(previous.createdAt).toLocaleString());
                    }
                    if (!isCurrent()) return;
                    report('正在同步离线备份…');
                    const file = await format.wrap(data, { mode, secret, createdAt, signal });
                    const job = { uploadId: format.id(), file, createdAt, mode, retention: settings.retention,
                        offlineSession: session, digest: await format.digestBlob(file, signal) };
                    if (!isCurrent()) return;
                    await uploadParts(settings, job, signal);
                    await table().put({ id, session, fingerprint, uploadId: job.uploadId, createdAt });
                    nextOfflineSync = Date.now() + OFFLINE_SYNC_MS;
                    report('最近同步 · ' + new Date(createdAt).toLocaleString());
                });
            } finally {
                offlineSync = null;
            }
        } catch (error) {
            report('离线备份同步失败 · ' + error.message);
        }
    }

    async function download(record, signal) {
        announce({ message: '正在下载备份…' });
        const blob = await request(config(), 'backups/' + record.id + '/file', { signal, file: true });
        announce({ message: '正在校验下载内容…' });
        if (blob.size !== record.size || await format.digestBlob(blob, signal) !== record.digest) {
            throw new Error('下载的备份文件未通过完整性校验');
        }
        return blob;
    }

    function filename(createdAt) {
        return 'OVO-备份-' + new Date(createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.ovobak';
    }

    function saveLocal(blob, createdAt) {
        return OvoFileDownload.save(blob, filename(createdAt));
    }

    async function createLocalFile(signal) {
        const createdAt = Date.now();
        const data = await snapshot(signal);
        return saveLocal(await format.wrap(data, { mode: 'plain', createdAt, signal }), createdAt);
    }

    async function readRestore(blob, details, secret, signal) {
        announce({ message: '正在读取备份…' });
        const archive = details ? await format.unwrap(blob, details, secret, signal, (done, total) => {
            announce({ message: '正在校验备份 · ' + percentage(done, total) });
        }) : blob;
        signal.throwIfAborted();
        const info = await inspectBackupArchive(archive);
        if (info.stream) {
            const validation = await validateStreamBackup(archive, message => announce({ message }), signal);
            if (validation.header.partial) throw new Error('请选择完整备份文件');
            if (details && validation.header.selfHosted !== true) throw new Error('备份内容缺少完整数据标记');
            return { archive, validation, createdAt: details?.header.createdAt || validation.header.exportTimestamp };
        }
        if (details) throw new Error('备份数据格式无效');
        const old = await readLegacyBackup(archive);
        signal.throwIfAborted();
        if (!old || Array.isArray(old) || (!Array.isArray(old.characters) && !Array.isArray(old.groups)) || old._exportTables) {
            throw new Error('请选择完整备份文件');
        }
        return { old, createdAt: old._exportTimestamp };
    }

    async function finishRestore(data) {
        announce({ message: '正在恢复完整数据…', cancellable: false });
        if (await saveData() === false) throw new Error('当前数据保存失败，请重试');
        const result = data.old ? await importBackupData(data.old) : await importStreamBackupData(data.archive, {
            requireSelfHosted: !!data.validation.header.selfHosted,
            validated: data.validation,
            onProgress: message => announce({ message })
        });
        if (!result.success) throw new Error(result.error);
        announce({ message: '完整数据已恢复，正在重新加载…' });
        location.reload();
    }

    function scheduleOfflineHeartbeat() {
        clearTimeout(offlineHeartbeat);
        const { offlineSession, offlineSeconds } = config().auto;
        if (!offlineSession) return;
        const delay = Math.min(OFFLINE_HEARTBEAT_MS, (offlineSeconds ?? offlineDelay.defaultSeconds) * 1000 / 3);
        offlineHeartbeat = setTimeout(() => {
            scheduleOfflineHeartbeat();
            void refreshOffline();
        }, delay);
    }

    function init() {
        if (initialized) return;
        initialized = true;
        const refreshAndSchedule = () => {
            scheduleOfflineHeartbeat();
            void refreshState().catch(() => {});
            void schedule();
            void refreshOffline();
        };
        window.addEventListener('online', refreshAndSchedule);
        window.addEventListener('pageshow', refreshAndSchedule);
        window.addEventListener('storage', event => { if (event.key === CONFIG_KEY) refreshAndSchedule(); });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') refreshAndSchedule();
            else void refreshOffline({ atExit: true, force: true });
        });
        setInterval(() => { void schedule(); }, 300_000);
        refreshAndSchedule();
    }

    window.OVOSelfBackup = {
        CONFIG_KEY, STATE_EVENT, state, intervals, offlineDelay, config, init, ping, saveConnection, disconnect, check, list,
        changeRecord, getSecret, savePolicy, unlockAuto, abort, run, announce,
        backup: (mode, secret) => processBackup(config(), { mode, secret }),
        resume: () => processBackup(config(), { resume: true }),
        removeDraft, download, saveLocal, createLocalFile, readRestore, finishRestore
    };
})();
