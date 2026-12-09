import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBackupServer } from '../server/backup/server.mjs';

globalThis.window = {};
await import('../js/modules/tutorial/self-hosted-backup-format.js');
const format = window.OVOSelfBackupFormat;
const source = new Blob([randomBytes(format.PART_SIZE + 735)]);
const password = await format.importPassword('备份测试密码');
const generated = await format.generateKey();
const fileKey = await format.readKeyFile(generated.file);
const packages = {};

for (const [mode, secret, restoreSecret] of [
    ['plain', null, null], ['password', password, password], ['key', generated.secret, fileKey]
]) {
    const file = await format.wrap(source, { mode, secret });
    packages[mode] = file;
    const details = await format.readHeader(file);
    assert.equal(details.header.mode, mode);
    const restored = await format.unwrap(file, details, restoreSecret);
    assert.equal(await format.digestBlob(restored), await format.digestBlob(source));
    const corrupted = new Blob([file.slice(0, -1), new Uint8Array([new Uint8Array(await file.slice(-1).arrayBuffer())[0] ^ 1])]);
    await assert.rejects(format.unwrap(corrupted, await format.readHeader(corrupted), restoreSecret), /失败|无法解密/);
    await assert.rejects(format.readHeader(file.slice(0, -1)), /不完整/);
}
await assert.rejects(format.unwrap(packages.password, await format.readHeader(packages.password),
    await format.importPassword('错误密码')), /无法解密/);

const attachment = new File(['真实附件'], '样例.txt', { type: 'text/plain', lastModified: 1234 });
const original = { value: { nested: [attachment, new Uint8Array([7, 2, 9]).subarray(1), new Uint8Array([5, 1]).buffer] } };
const encoded = await format.encodeRecord(original);
const restored = format.decodeRecord(JSON.parse(JSON.stringify(encoded)));
assert.equal(await restored.value.nested[0].text(), '真实附件');
assert.equal(restored.value.nested[0].name, '样例.txt');
assert.equal(restored.value.nested[0].lastModified, 1234);
assert.deepEqual(restored.value.nested[1], new Uint8Array([2, 9]));
assert.deepEqual(new Uint8Array(restored.value.nested[2]), new Uint8Array([5, 1]));

const root = await fs.realpath(path.resolve(import.meta.dirname, '..'));
const directory = await fs.mkdtemp(path.join(root, '.ovo-backup-test-'));
const token = randomBytes(32).toString('base64url');
const origin = 'https://ovo.example.test';
let app;
let address;

async function stop() {
    if (app?.listening) await new Promise((resolve, reject) => app.close(error => error ? reject(error) : resolve()));
}

async function start() {
    await stop();
    app = await createBackupServer({ dataDir: directory, token, origins: origin, offlineAfterMs: 1_500, offlineCheckMs: 25 });
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    address = 'http://127.0.0.1:' + app.address().port + '/api/';
}

function call(endpoint, { method = 'GET', json, body, headers = {} } = {}) {
    if (json) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(json);
    }
    return fetch(address + endpoint, { method, body, headers: { Authorization: 'Bearer ' + token, Origin: origin, ...headers } });
}

async function result(endpoint, options) {
    const response = await call(endpoint, options);
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    return data;
}

const device = format.id();
async function create(file, mode, retention = { type: 'all' }) {
    const [details, digest] = await Promise.all([format.readHeader(file), format.digestBlob(file)]);
    return { device, mode, retention, size: file.size, digest, createdAt: details.header.createdAt };
}

async function send(route, file, offset) {
    const part = file.slice(offset, offset + format.PART_SIZE);
    return result(route, { method: 'PUT', body: part,
        headers: { 'X-OVO-Offset': String(offset), 'X-OVO-SHA256': format.hex(await format.sha256(await part.arrayBuffer())) } });
}

try {
    await start();
    assert.equal((await call('status', { headers: { Authorization: 'Bearer invalid' } })).status, 401);
    assert.equal((await call('status', { headers: { Origin: 'https://elsewhere.example.test' } })).status, 403);
    assert.equal((await call('status', { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), origin);
    assert.equal((await result('status')).writable, true);

    const first = format.id();
    const route = 'uploads/' + first;
    const file = packages.password;
    const metadata = await create(file, 'password');
    assert.equal((await result(route, { method: 'POST', json: metadata })).received, 0);
    assert.equal((await call(route + '/complete', { method: 'POST' })).status, 409);
    assert.equal((await call(route, { method: 'PUT', body: file.slice(0, format.PART_SIZE),
        headers: { 'X-OVO-Offset': '0', 'X-OVO-SHA256': '1'.repeat(64) } })).status, 422);
    await send(route, file, 0);
    assert.equal((await result('backups')).backups.length, 0);

    await start();
    const pending = await result(route, { method: 'POST', json: metadata });
    assert.equal(pending.received, format.PART_SIZE);
    await send(route, file, pending.received);
    const completed = await result(route + '/complete', { method: 'POST' });
    assert.equal(completed.id, first);
    assert.equal((await result(route, { method: 'POST', json: metadata })).complete, true);
    assert.equal((await result(route + '/complete', { method: 'POST' })).savedAt, completed.savedAt);
    const downloaded = await (await call('backups/' + first + '/file')).blob();
    assert.equal(await format.digestBlob(downloaded), metadata.digest);
    await result('backups/' + first, { method: 'PATCH', json: { pinned: true } });

    const saveNext = async ({ mode, retention }) => {
        const file = packages[mode];
        const id = format.id();
        const nextRoute = 'uploads/' + id;
        await result(nextRoute, { method: 'POST', json: await create(file, mode, retention) });
        for (let offset = 0; offset < file.size; offset += format.PART_SIZE) await send(nextRoute, file, offset);
        await result(nextRoute + '/complete', { method: 'POST' });
        return id;
    };
    const previous = await saveNext({ mode: 'plain' });
    const latest = await saveNext({ mode: 'key', retention: { type: 'count', value: 1 } });
    assert.deepEqual((await result('backups')).backups.map(record => record.id), [latest, first]);
    assert.equal((await call('backups/' + previous + '/file')).status, 404);
    await result('backups/' + first, { method: 'DELETE' });
    assert.equal((await result('status')).count, 1);

    const session = format.id();
    const offlineRoute = 'offline/' + device;
    assert.equal((await result('status')).customOfflineDelay, true);
    for (const offlineSeconds of [9, 10.5, 86_401, '90', null]) {
        const response = await call(offlineRoute, { method: 'PUT', json: { session, retention: { type: 'all' }, offlineSeconds } });
        assert.equal(response.status, 400);
    }
    await result(offlineRoute, { method: 'PUT', json: { session, retention: { type: 'count', value: 1 } } });
    const offlineId = format.id();
    const offlineUpload = 'uploads/' + offlineId;
    await result(offlineUpload, { method: 'POST', json: { ...metadata, offlineSession: session } });
    await send(offlineUpload, file, 0);
    await send(offlineUpload, file, format.PART_SIZE);
    assert.equal((await result(offlineUpload, { method: 'POST', json: { ...metadata, offlineSession: session } })).complete, true);
    assert.equal((await call(offlineUpload + '/complete', { method: 'POST' })).status, 409);
    assert.equal((await result(offlineRoute, { method: 'POST', json: { session } })).snapshotId, offlineId);
    assert.deepEqual((await result('backups')).backups.map(record => record.id), [latest]);

    const incomplete = 'uploads/' + format.id();
    await result(incomplete, { method: 'POST', json: { ...metadata, offlineSession: session } });
    await send(incomplete, file, 0);
    await start();
    const deadline = Date.now() + 6_000;
    let history;
    do {
        history = (await result('backups')).backups;
        if (history.some(record => record.id === offlineId)) break;
        await delay(50);
    } while (Date.now() < deadline);
    assert.deepEqual(history.map(record => record.id), [offlineId]);
    assert.equal(history[0].trigger, 'offline');
    assert.equal(await format.digestBlob(await (await call('backups/' + offlineId + '/file')).blob()), metadata.digest);
    assert.equal(await fs.stat(path.join(directory, 'uploads', incomplete.split('/')[1])).then(() => true, () => false), false);

    await result(offlineRoute, { method: 'DELETE', json: { session } });
    assert.equal((await call(offlineRoute, { method: 'POST', json: { session } })).status, 409);
    assert.equal((await call('uploads/' + format.id(), { method: 'POST', json: { ...metadata, offlineSession: session } })).status, 409);
    const secondSession = format.id();
    const cancelledId = format.id();
    const cancelledUpload = 'uploads/' + cancelledId;
    await result(offlineRoute, { method: 'PUT', json: { session: secondSession, retention: { type: 'all' } } });
    await result(cancelledUpload, { method: 'POST', json: { ...metadata, offlineSession: secondSession } });
    await send(cancelledUpload, file, 0);
    await send(cancelledUpload, file, format.PART_SIZE);
    await result(offlineRoute, { method: 'DELETE', json: { session: secondSession } });
    await assert.rejects(fs.stat(path.join(directory, 'uploads', cancelledId)), { code: 'ENOENT' });
    assert.deepEqual((await result('backups')).backups.map(record => record.id), [offlineId]);
    console.log('Self-hosted backup tests passed: encryption, integrity, resume, retention and server-side offline backup after restart.');
} finally {
    await stop();
    const target = await fs.realpath(directory);
    assert.equal(path.dirname(target), root);
    assert.ok(path.basename(target).startsWith('.ovo-backup-test-'));
    await fs.rm(target, { recursive: true, force: true });
}
