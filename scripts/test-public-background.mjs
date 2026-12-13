import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createPublicBackground, encryptedStoreCodec } from '../server/push/public-background.mjs';
import { createPushServer, JsonSubscriptionStore } from '../server/push/server.mjs';

const scratch = await mkdtemp(path.join(import.meta.dirname, '..', '.ovo-public-unit-'));
const deviceFile = path.join(scratch, 'devices.enc');
const jobFile = path.join(scratch, 'jobs.enc');
const codec = encryptedStoreCodec('c'.repeat(64));
const sessions = new JsonSubscriptionStore(deviceFile, codec);
const rooms = new JsonSubscriptionStore(jobFile, codec);
const safeOrigin = 'https://ovo.example.com';
const password = process.env.OVO_VALIDATION_PUBLIC_PASSWORD || 'fixture-password';
const received = [];
const pushes = [];
let now = Date.now();
const options = { sessions, rooms, now: () => now, publicKey: 'public',
    execute: async request => { received.push(request); return { content: '回复生成完成' }; },
    sendNotification: async (_subscription, payload) => pushes.push(JSON.parse(payload))
};
const workflow = createPublicBackground({ ...options, password });
const server = createPushServer({ clientToken: 'a'.repeat(64), sendToken: 'b'.repeat(64), publicKey: '',
    allowedOrigins: [safeOrigin], store: new Map(), sendNotification: () => {}, publicBackground: { request: workflow.request, tick: async () => {} } });
try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const call = async (route, body, key, origin = safeOrigin) => {
        const response = await fetch(base + '/public' + route, {
            method: body ? 'POST' : 'GET', headers: { Origin: origin, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body && JSON.stringify(body)
        });
        return { status: response.status, ...(await response.json()) };
    };
    assert.equal((await call('/background/register', {}, '', 'https://other.example.com')).status, 403);
    const status = await call('/background/status');
    assert.equal(status.passwordProtected, true);
    assert.equal(status.passwordRequired, true);
    assert.equal((await call('/background/register', {})).code, 'public_password_incorrect');
    assert.equal((await call('/background/register', { password: 'wrong' })).code, 'public_password_incorrect');
    assert.equal(rooms.entries().length, 0);
    const closed = createPublicBackground(options);
    assert.equal((await closed.request('/background/register', 'POST', null, { password }))[0], 503);
    const first = await call('/background/register', { password });
    const other = await call('/background/register', { password });
    assert.notEqual(first.key, other.key);
    const { profile, key } = first;
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-fake', keys: {
        p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)], 65).toString('base64url'), auth: Buffer.alloc(16).toString('base64url')
    } };
    const { deviceId } = await call('/subscriptions', { subscription }, key);
    assert.match(deviceId, /^[a-f0-9]{64}$/);
    const input = { profile, id: 'reply_once', chat: 'char_one', deviceId, request: { endpoint: 'https://model.example.com/chat/role',
        provider: 'anthropic', headers: { 'x-api-key': 'test-api-secret' }, body: { model: 'original-model', messages: [{ role: 'user', content: '测试聊天' }] } } };
    assert.equal((await call('/background/jobs', input, other.key)).status, 403);
    assert.equal((await call('/background/jobs', { ...input, request: { ...input.request, endpoint: 'https://169.254.169.254/api' } }, key)).status, 400);
    assert.equal((await call('/background/jobs', input, key)).status, 201);
    assert.doesNotMatch((await readFile(jobFile, 'utf8')) + (await readFile(deviceFile, 'utf8')), /test-api-secret|测试聊天|e2e-fake/);
    const [deviceIndex, device] = sessions.entries().find(([, entry]) => entry.profile === profile);
    const { accessProof, ...legacyDevice } = device;
    sessions.set(deviceIndex, legacyDevice);
    assert.equal((await call('/background/status', null, key)).passwordRequired, true);
    assert.equal((await call('/background/jobs', input, key)).code, 'public_password_required');
    assert.equal((await call('/background/events', { profile }, key)).code, 'public_password_required');
    assert.equal((await call('/test', { deviceId }, key)).code, 'public_password_required');
    await workflow.tick();
    assert.equal(received.length, 0, 'Queued jobs from legacy sessions must stay paused');
    assert.deepEqual(pushes, []);
    assert.equal((await call('/background/unlock', { profile: other.profile, password }, key)).status, 403);
    assert.equal((await call('/background/unlock', { profile, password: 'wrong' }, key)).code, 'public_password_incorrect');
    assert.equal((await call('/background/unlock', { profile, password }, key)).verified, true);
    assert.equal((await call('/background/status', null, key)).passwordRequired, false);
    const rotated = createPublicBackground({ ...options, password: 'rotated-fixture-password' });
    assert.equal((await rotated.request('/background/status', 'GET', 'Bearer ' + key))[1].passwordRequired, true);
    await rotated.tick();
    assert.equal(received.length, 0, 'Password rotation pauses prior sessions');
    await closed.tick();
    assert.equal(received.length, 0, 'Missing password pauses prior sessions');
    await workflow.tick();
    await workflow.tick();
    assert.equal(received.length, 1);
    assert.equal(received[0].headers['x-api-key'], 'test-api-secret');
    assert.equal(received[0].body.model, 'original-model');
    assert.deepEqual(pushes.map(({ title, body }) => [title, body]), [['OVO', '有新消息']]);
    assert.doesNotMatch(JSON.stringify(codec.decode(await readFile(jobFile, 'utf8'))), /test-api-secret|测试聊天/);
    assert.equal((await call('/background/events', { profile }, other.key)).status, 403);
    await call('/background/ack', { profile, ids: [input.id] }, key);
    // Cross both former daily limits on one device, syncing each reply as the client does.
    for (let number = 2; number <= 241; number++) {
        const id = 'reply_' + number;
        assert.equal((await call('/background/jobs', { ...input, deviceId: '', id }, key)).status, 201);
        await workflow.tick();
        assert.equal((await call('/background/ack', { profile, ids: [id] }, key)).acknowledged, true);
    }
    assert.equal(received.length, 241);
    assert.equal(sessions.get(deviceIndex).usage, undefined);
    assert.equal(sessions.get('budget'), undefined);

    // Existing installations can retain exhausted counters when upgraded.
    const date = new Date(now).toISOString().slice(0, 10);
    const usage = { date, count: 30 };
    const budget = { date, count: 240 };
    sessions.set(deviceIndex, { ...sessions.get(deviceIndex), usage });
    sessions.set('budget', budget);
    assert.equal((await call('/background/jobs', { ...input, id: 'after_upgrade' }, key)).status, 201);
    await workflow.tick();
    assert.equal(received.length, 242);
    const rule = { profile, chat: input.chat, minimum: 1, maximum: 1, anchor: now - 60_000,
        revision: 'scheduled', request: input.request };
    assert.equal((await call('/background/automatic-replies', rule, key)).enabled, true);
    await workflow.tick();
    const events = (await call('/background/events', { profile }, key)).events;
    assert.ok(events.some(event => event.automatic && event.content === '回复生成完成'));
    assert.equal(received.length, 243);
    assert.deepEqual(sessions.get(deviceIndex).usage, usage);
    assert.deepEqual(sessions.get('budget'), budget);
    assert.equal((await call('/background/stop', { profile }, key)).stopped, true);
    assert.equal((await call('/test', { deviceId }, key)).status, 401);
    for (let attempt = 0; attempt < 27; attempt++) {
        assert.equal((await call('/background/register', { password: 'wrong' })).code, 'public_password_incorrect');
    }
    assert.equal((await call('/background/register', { password })).status, 429);
    now += 73 * 60 * 60_000;
    await workflow.tick();
    assert.equal(rooms.entries().length, 0);
    assert.deepEqual(sessions.entries().map(([index]) => index), ['budget']);
    console.log('Public background: 241 same-day jobs, exhausted legacy counters, automatic replies, password checks, isolation, encryption and expiry passed.');
} finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(scratch, { recursive: true, force: true });
}
