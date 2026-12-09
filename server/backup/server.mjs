import http from 'node:http';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const PART_SIZE = 2 * 1024 * 1024;
const JOB_LIFETIME = 7 * 86400_000;
const MAX_SIZE = 8 * 1024 ** 3;
const MIN_OFFLINE_SECONDS = 10;
const MAX_OFFLINE_SECONDS = 86_400;
const ID = /^[a-f0-9]{32}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const MODES = new Set(['plain', 'password', 'key']);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function jsonFile(directory, value) {
    const temporary = path.join(directory, 'meta.tmp');
    await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await fs.rename(temporary, path.join(directory, 'meta.json'));
}

async function readMeta(directory) {
    try {
        return JSON.parse(await fs.readFile(path.join(directory, 'meta.json'), 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

async function body(request, limit, expectedLength) {
    if (Number(request.headers['content-length']) > limit) throw fail(413, '请求数据过大');
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > limit) throw fail(413, '请求数据过大');
        chunks.push(chunk);
    }
    if (expectedLength !== undefined && size !== expectedLength) throw fail(400, '分片长度不匹配');
    return Buffer.concat(chunks, size);
}

async function readJson(request) {
    try {
        return JSON.parse(await body(request, 8192));
    } catch (error) {
        if (error.status) throw error;
        throw fail(400, '请求格式不正确');
    }
}

function reply(response, status, data) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(data));
}

function describe(meta) {
    const { id, device, size, mode, createdAt, savedAt, pinned, digest } = meta;
    return { id, device, size, mode, createdAt, savedAt, pinned, digest, trigger: meta.trigger };
}

function checkRetention(rule) {
    if (rule?.type === 'all') return { type: 'all' };
    if (['count', 'days'].includes(rule?.type) && Number.isInteger(rule.value) && rule.value >= 1 && rule.value <= 3650) {
        return { type: rule.type, value: rule.value };
    }
    throw fail(400, '保留规则无效');
}

async function digestFile(filename, size) {
    const file = await fs.open(filename, 'r');
    const root = createHash('sha256');
    const buffer = Buffer.alloc(PART_SIZE);
    try {
        if ((await file.stat()).size < size) throw fail(422, '备份大小校验失败');
        for (let offset = 0; offset < size; offset += PART_SIZE) {
            const length = Math.min(PART_SIZE, size - offset);
            for (let cursor = 0; cursor < length;) {
                const { bytesRead } = await file.read(buffer, cursor, length - cursor, offset + cursor);
                if (!bytesRead) throw fail(422, '备份内容不完整');
                cursor += bytesRead;
            }
            root.update(createHash('sha256').update(buffer.subarray(0, length)).digest());
        }
        return root.digest('hex');
    } finally {
        await file.close();
    }
}

export async function createBackupServer({ dataDir, token, origins = '*', maxSize = MAX_SIZE,
    offlineAfterMs = 90_000, offlineCheckMs = 5_000 }) {
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(token || '')) throw new Error('请先设置有效的 BACKUP_TOKEN');
    if (!Number.isSafeInteger(maxSize) || maxSize < PART_SIZE || maxSize > MAX_SIZE) throw new Error('BACKUP_MAX_BYTES 无效');
    const trustedOrigins = origins.split(',').map(origin => origin.trim()).filter(Boolean);
    const authDigest = Buffer.from(hash('Bearer ' + token), 'hex');
    const uploads = path.resolve(dataDir, 'uploads');
    const backups = path.resolve(dataDir, 'backups');
    const offline = path.resolve(dataDir, 'offline');
    await Promise.all([uploads, backups, offline].map(directory => fs.mkdir(directory, { recursive: true, mode: 0o700 })));
    let mutations = Promise.resolve();

    function mutate(action) {
        const next = mutations.then(action);
        mutations = next.catch(() => {});
        return next;
    }

    async function list(directory) {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        const records = await Promise.all(entries.filter(entry => entry.isDirectory() && ID.test(entry.name))
            .map(entry => readMeta(path.join(directory, entry.name))));
        return records.filter(Boolean);
    }

    async function cleanupPending() {
        const active = new Set((await list(offline)).flatMap(connection => [connection.pendingId, connection.readyId]));
        for (const entry of await fs.readdir(uploads, { withFileTypes: true })) {
            if (!entry.isDirectory() || !ID.test(entry.name) || active.has(entry.name)) continue;
            const directory = path.join(uploads, entry.name);
            const record = await readMeta(directory);
            const modified = record?.updatedAt ?? (await fs.stat(directory)).mtimeMs;
            if (modified < Date.now() - JOB_LIFETIME) await fs.rm(directory, { recursive: true, force: true });
        }
    }

    async function retain(meta) {
        const { retention } = meta;
        if (retention.type === 'all') return;
        const records = (await list(backups)).filter(record => record.device === meta.device);
        records.sort((a, b) => b.savedAt - a.savedAt || a.id.localeCompare(b.id));
        const kept = retention.type === 'count' ? new Set(records.slice(0, retention.value).map(record => record.id)) : null;
        const cutoff = Date.now() - retention.value * 86400_000;
        for (const record of records) {
            if (record.pinned || record.id === meta.id || (kept ? kept.has(record.id) : record.savedAt >= cutoff)) continue;
            await fs.rm(path.join(backups, record.id), { recursive: true, force: true });
        }
    }

    async function available() {
        const stats = await fs.statfs(backups);
        return stats.bavail * stats.bsize;
    }

    async function verifyDraft(record) {
        const file = path.join(uploads, record.id, 'archive');
        if (await digestFile(file, record.size) !== record.digest) throw fail(422, '备份整体校验失败');
        await fs.truncate(file, record.size);
    }

    async function commitDraft(record) {
        const draft = path.join(uploads, record.id);
        record.savedAt = Date.now();
        record.pinned = false;
        await jsonFile(draft, record);
        await fs.rename(draft, path.join(backups, record.id));
        try { await retain(record); } catch (error) { console.error('清理历史备份失败', error.code || error.name); }
        return record;
    }

    function offlineInfo(connection) {
        return { snapshotId: connection.readyId || connection.lastId, syncedAt: connection.syncedAt };
    }

    function discardUpload(id) {
        if (id) return fs.rm(path.join(uploads, id), { recursive: true, force: true });
    }

    async function stageOffline(connection, record) {
        await verifyDraft(record);
        const previous = connection.readyId;
        connection.readyId = record.id;
        connection.pendingId = null;
        connection.syncedAt = record.createdAt;
        await jsonFile(path.join(offline, connection.device), connection);
        if (previous !== record.id) await discardUpload(previous);
    }

    async function finishOffline(connection) {
        const timeout = connection.offlineSeconds === undefined ? offlineAfterMs : connection.offlineSeconds * 1000;
        if (Date.now() - connection.seenAt < timeout || (!connection.readyId && !connection.pendingId)) return;
        const folder = path.join(offline, connection.device);
        if (connection.pendingId) {
            const record = await readMeta(path.join(uploads, connection.pendingId));
            if (record && record.received === record.size) {
                try { await stageOffline(connection, record); } catch (error) {
                    if (error.status !== 422) throw error;
                }
            }
            if (connection.pendingId) {
                await discardUpload(connection.pendingId);
                connection.pendingId = null;
                await jsonFile(folder, connection);
            }
        }
        if (connection.readyId) {
            const id = connection.readyId;
            const committed = await readMeta(path.join(backups, id));
            const staged = committed ? null : await readMeta(path.join(uploads, id));
            if (staged) await commitDraft({ ...staged, retention: connection.retention, trigger: 'offline' });
            connection.lastId = committed || staged ? id : null;
            if (!connection.lastId) connection.syncedAt = null;
            connection.readyId = null;
            await jsonFile(folder, connection);
        }
    }

    async function offlineRequest(device, method, input) {
        if (typeof input?.session !== 'string' || !ID.test(input.session)) throw fail(400, '离线备份会话无效');
        const directory = path.join(offline, device);
        let connection = await readMeta(directory);
        if (method === 'PUT') {
            const retention = checkRetention(input.retention);
            const { offlineSeconds } = input;
            if (offlineSeconds !== undefined && (!Number.isInteger(offlineSeconds) ||
                offlineSeconds < MIN_OFFLINE_SECONDS || offlineSeconds > MAX_OFFLINE_SECONDS)) {
                throw fail(400, '请输入 ' + MIN_OFFLINE_SECONDS + ' 到 ' + MAX_OFFLINE_SECONDS + ' 之间的整数秒数');
            }
            const old = connection;
            if (old?.session !== input.session) {
                connection = { device, session: input.session };
                await fs.mkdir(directory, { recursive: true, mode: 0o700 });
            }
            Object.assign(connection, { retention, offlineSeconds, seenAt: Date.now() });
            await jsonFile(directory, connection);
            if (old && old !== connection) await Promise.all([discardUpload(old.pendingId), discardUpload(old.readyId)]);
            return offlineInfo(connection);
        }
        if (connection?.session !== input.session) {
            if (method === 'DELETE') return { deleted: true };
            throw fail(409, '离线备份设置已失效，请重新保存设置');
        }
        if (method === 'DELETE') {
            await fs.rm(directory, { recursive: true, force: true });
            await Promise.all([discardUpload(connection.pendingId), discardUpload(connection.readyId)]);
            return { deleted: true };
        }
        await finishOffline(connection);
        connection.seenAt = Date.now();
        await jsonFile(directory, connection);
        return offlineInfo(connection);
    }

    const server = http.createServer(async (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Vary', 'Origin');
        const origin = request.headers.origin;

        try {
            if (origin && !trustedOrigins.includes('*') && !trustedOrigins.includes(origin)) throw fail(403, '浏览器站点未获允许');
            if (origin) response.setHeader('Access-Control-Allow-Origin', trustedOrigins.includes('*') ? '*' : origin);
            if (request.method === 'OPTIONS') {
                response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
                response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-OVO-Offset, X-OVO-SHA256');
                response.setHeader('Access-Control-Max-Age', '600');
                return response.writeHead(204).end();
            }
            if (!timingSafeEqual(authDigest, Buffer.from(hash(request.headers.authorization || ''), 'hex'))) {
                throw fail(401, '连接令牌无效');
            }

            const pathname = new URL(request.url, 'http://localhost').pathname;
            const method = request.method;
            if (pathname === '/api/status' && method === 'GET') {
                return reply(response, 200, await mutate(async () => {
                    await cleanupPending();
                    const records = await list(backups);
                    let writable = true;
                    try {
                        const probe = path.join(uploads, '.write-test');
                        await fs.writeFile(probe, '', { mode: 0o600 });
                        await fs.unlink(probe);
                    } catch {
                        writable = false;
                    }
                    return {
                        service: 'ovo-backup', protocol: 1, writable, maxSize, partSize: PART_SIZE,
                        offlineBackup: true, customOfflineDelay: true,
                        availableBytes: await available(),
                        count: records.length,
                        usedBytes: records.reduce((total, record) => total + record.size, 0),
                        lastSavedAt: records.reduce((latest, record) => Math.max(latest, record.savedAt), 0)
                    };
                }));
            }

            if (pathname === '/api/backups' && method === 'GET') {
                const records = await list(backups);
                records.sort((a, b) => b.savedAt - a.savedAt || a.id.localeCompare(b.id));
                return reply(response, 200, { backups: records.map(describe) });
            }

            const deviceRoute = /^\/api\/offline\/([a-f0-9]{32})$/.exec(pathname);
            if (deviceRoute && ['POST', 'PUT', 'DELETE'].includes(method)) {
                const input = await readJson(request);
                return reply(response, 200, await mutate(() => offlineRequest(deviceRoute[1], method, input)));
            }

            const route = /^\/api\/(uploads|backups)\/([a-f0-9]{32})(?:\/(complete|file))?$/.exec(pathname);
            if (!route) throw fail(404, '找不到服务接口');
            const [, section, id, action] = route;
            const destination = path.join(backups, id);
            const draft = path.join(uploads, id);
            const file = path.join(draft, 'archive');
            if (section === 'backups') {
                const record = await readMeta(destination);
                if (!record) throw fail(404, '找不到该备份');
                if (action === 'file' && method === 'GET') {
                    const archive = await fs.open(path.join(destination, 'archive'), 'r');
                    response.writeHead(200, {
                        'Content-Type': 'application/octet-stream',
                        'Content-Length': record.size,
                        'Content-Disposition': 'attachment; filename="OVO-backup.ovobak"'
                    });
                    await pipeline(archive.createReadStream(), response);
                    return;
                }
                if (!action && method === 'PATCH') {
                    const input = await readJson(request);
                    if (typeof input?.pinned !== 'boolean') throw fail(400, '标记无效');
                    return reply(response, 200, await mutate(async () => {
                        const latest = await readMeta(destination);
                        if (!latest) throw fail(404, '找不到该备份');
                        latest.pinned = input.pinned;
                        await jsonFile(destination, latest);
                        return describe(latest);
                    }));
                }
                if (!action && method === 'DELETE') {
                    await mutate(() => fs.rm(destination, { recursive: true, force: true }));
                    return reply(response, 200, { deleted: true });
                }
                throw fail(404, '找不到服务接口');
            }

            if (!action && method === 'POST') {
                const input = await readJson(request);
                if (!ID.test(input?.device || '') || !DIGEST.test(input?.digest || '') || !MODES.has(input?.mode) ||
                    !Number.isSafeInteger(input?.createdAt) || input.createdAt <= 0 || input.createdAt > 8_640_000_000_000_000 ||
                    !Number.isSafeInteger(input?.size) || input.size <= 0) throw fail(400, '备份参数无效');
                if (input.offlineSession !== undefined && (typeof input.offlineSession !== 'string' || !ID.test(input.offlineSession))) {
                    throw fail(400, '离线备份会话无效');
                }
                if (input.size > maxSize) throw fail(413, '备份超出服务允许的大小');
                const retention = checkRetention(input.retention);
                return reply(response, 200, await mutate(async () => {
                    await cleanupPending();
                    const connection = input.offlineSession ? await readMeta(path.join(offline, input.device)) : null;
                    if (input.offlineSession && connection?.session !== input.offlineSession) throw fail(409, '离线备份设置已失效');
                    const existing = await readMeta(destination) || await readMeta(draft);
                    if (existing) {
                        if (existing.digest !== input.digest || existing.device !== input.device || existing.offlineSession !== input.offlineSession) {
                            throw fail(409, '上传编号与备份摘要不匹配');
                        }
                        const committed = existing.savedAt && await readMeta(destination);
                        if (committed || !connection || connection.readyId === id) {
                            return { received: existing.received, complete: Boolean(committed || connection?.readyId === id) };
                        }
                        if (connection.pendingId === id && existing.received === existing.size) {
                            await stageOffline(connection, existing);
                            return { received: existing.received, complete: true };
                        }
                        if (connection.pendingId === id) return { received: existing.received, complete: false };
                    }
                    if (input.size > await available()) throw fail(507, '服务器空间不足');
                    await fs.mkdir(draft, { recursive: true, mode: 0o700 });
                    await fs.writeFile(file, '', { mode: 0o600 });
                    const { device, size, mode, digest, createdAt, offlineSession } = input;
                    await jsonFile(draft, { id, device, size, mode, digest, createdAt, retention, offlineSession, received: 0, updatedAt: Date.now() });
                    if (connection) {
                        const previous = connection.pendingId;
                        connection.pendingId = id;
                        await jsonFile(path.join(offline, device), connection);
                        if (previous !== id) await discardUpload(previous);
                    }
                    return { received: 0, complete: false };
                }));
            }

            if (!action && method === 'PUT') {
                const offset = Number(request.headers['x-ovo-offset']);
                const checksum = request.headers['x-ovo-sha256'];
                if (!Number.isSafeInteger(offset) || offset < 0 || !DIGEST.test(checksum || '')) throw fail(400, '分片参数无效');
                const chunk = await body(request, PART_SIZE);
                if (hash(chunk) !== checksum) throw fail(422, '分片校验失败');
                return reply(response, 200, await mutate(async () => {
                    const record = await readMeta(draft);
                    if (!record) throw fail(404, '找不到上传任务');
                    const connection = record.offlineSession ? await readMeta(path.join(offline, record.device)) : null;
                    if (record.offlineSession && (connection?.session !== record.offlineSession || connection.pendingId !== id)) {
                        throw fail(409, '离线备份上传任务已更新');
                    }
                    if (offset !== record.received || offset >= record.size) throw fail(409, '上传位置已变化，请续传');
                    if (chunk.length !== Math.min(PART_SIZE, record.size - offset)) throw fail(400, '分片长度不匹配');
                    const handle = await fs.open(file, 'r+');
                    try {
                        await handle.truncate(offset);
                        for (let cursor = 0; cursor < chunk.length;) {
                            const { bytesWritten } = await handle.write(chunk, cursor, chunk.length - cursor, offset + cursor);
                            if (!bytesWritten) throw new Error('写入未取得进展');
                            cursor += bytesWritten;
                        }
                        await handle.sync();
                    } finally {
                        await handle.close();
                    }
                    record.received += chunk.length;
                    record.updatedAt = Date.now();
                    await jsonFile(draft, record);
                    if (connection && record.received === record.size) await stageOffline(connection, record);
                    return { received: record.received };
                }));
            }

            if (action === 'complete' && method === 'POST') {
                return reply(response, 200, await mutate(async () => {
                    const existing = await readMeta(destination);
                    if (existing) return describe(existing);
                    const record = await readMeta(draft);
                    if (!record || record.received !== record.size) throw fail(409, '备份尚未上传完整');
                    if (record.offlineSession) throw fail(409, '此备份将在网页离线后自动保存');
                    await verifyDraft(record);
                    return describe(await commitDraft(record));
                }));
            }

            if (!action && method === 'DELETE') {
                await mutate(() => fs.rm(draft, { recursive: true, force: true }));
                return reply(response, 200, { deleted: true });
            }
            throw fail(404, '找不到服务接口');
        } catch (error) {
            request.resume();
            if (response.headersSent) return response.destroy();
            if (error.status) return reply(response, error.status, { error: error.message });
            if (error.code === 'ENOSPC') return reply(response, 507, { error: '服务器空间不足' });
            if (error.code === 'ENOENT') return reply(response, 404, { error: '找不到该备份或上传任务' });
            console.error('备份服务请求失败', error.code || error.name);
            return reply(response, 500, { error: '备份服务处理失败，请检查服务与存储目录' });
        }
    });
    let timer;
    let checkingOffline = false;
    function checkOffline() {
        if (checkingOffline) return;
        checkingOffline = true;
        void mutate(async () => {
            for (const connection of await list(offline)) {
                try { await finishOffline(connection); }
                catch (error) { console.error('离线备份保存失败', error.code || error.name); }
            }
        }).catch(error => console.error('离线备份检查失败', error.code || error.name))
            .finally(() => { checkingOffline = false; });
    }
    server.on('listening', () => {
        timer = setInterval(checkOffline, offlineCheckMs);
        timer.unref();
        checkOffline();
    });
    server.on('close', () => clearInterval(timer));
    server.requestTimeout = 180_000;
    return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const server = await createBackupServer({
        dataDir: process.env.BACKUP_DATA_DIR || './data',
        token: process.env.BACKUP_TOKEN,
        origins: process.env.BACKUP_ORIGINS || '*',
        maxSize: process.env.BACKUP_MAX_BYTES ? Number(process.env.BACKUP_MAX_BYTES) : MAX_SIZE
    });
    server.listen(Number(process.env.PORT || 8788), process.env.HOST || '127.0.0.1', () => {
        console.log('OVO 备份服务已启动');
    });
}
