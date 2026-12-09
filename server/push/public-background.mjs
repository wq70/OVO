import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createBackgroundRuntime } from './background.mjs';
import { validSubscription } from './server.mjs';

const notificationPolicy = globalThis.OvoNotificationPolicy;

const minute = 60_000;
const lease = 72 * 60 * minute;
const hash = value => createHash('sha256').update(value).digest('hex');

export function encryptedStoreCodec(keyText) {
    if (!/^[a-f0-9]{64}$/i.test(keyText || '')) throw new Error('公共后台需要独立的 32 字节存储密钥');
    const key = Buffer.from(keyText, 'hex');
    return {
        encode(value) {
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', key, iv);
            const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
            return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
        },
        decode(value) {
            const data = Buffer.from(value, 'base64url');
            if (data.length < 29) throw new Error('公共后台数据格式无效');
            const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
            decipher.setAuthTag(data.subarray(12, 28));
            return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
        }
    };
}

export function createPublicBackground({ sessions, rooms, execute, sendNotification, findLocation, publicKey, password, dailyLimit = 240, now = Date.now }) {
    const byProfile = new Map(sessions.entries().filter(([key]) => key.startsWith('device:')).map(([key, session]) => [session.profile, key]));
    let enrollment = { until: 0, count: 0 };
    let failedPasswords = { until: 0, count: 0 };
    const passwordDigest = typeof password === 'string' && password.trim() ? Buffer.from(hash(password), 'hex') : null;
    const accessProof = profile => createHmac('sha256', passwordDigest).update('ovo-public-access:' + profile).digest('hex');
    const hasAccess = session => Boolean(passwordDigest && session && session.accessProof === accessProof(session.profile));
    const accessRequired = [403, { code: 'public_password_required', error: '此设备需要验证公共后台访问密码。' }];
    function checkPassword(value) {
        if (!passwordDigest) return [503, { error: '公共后台暂未开放。' }];
        if (failedPasswords.until <= now()) failedPasswords = { until: now() + minute, count: 0 };
        if (failedPasswords.count >= 30) return [429, { error: '尝试次数过多，请稍后再试。' }];
        if (typeof value === 'string' && value.length <= 256 && timingSafeEqual(passwordDigest, Buffer.from(hash(value), 'hex'))) return null;
        failedPasswords.count++;
        return [403, { code: 'public_password_incorrect', error: '密码不正确，请检查后重试。' }];
    }
    const utcDate = time => new Date(time).toISOString().slice(0, 10);
    const usedToday = (value, date) => value?.date === date ? value.count : 0;
    const canGenerate = session => {
        const date = utcDate(now());
        return usedToday(session?.usage, date) < 30 && usedToday(sessions.get('budget'), date) < dailyLimit;
    };

    const runtime = createBackgroundRuntime({
        store: rooms, now, execute, findLocation,
        canProcessProfile: profile => hasAccess(sessions.get(byProfile.get(profile))),
        claimAutomatic(profile) {
            const key = byProfile.get(profile);
            const session = key && sessions.get(key);
            if (!hasAccess(session) || !canGenerate(session)) return false;
            charge(key, session);
            return true;
        },
        async notify(deviceId, payload, profile) {
            if (deviceId !== hash(profile)) return 'missing';
            const key = byProfile.get(profile);
            const session = key && sessions.get(key);
            if (!hasAccess(session) || !session.subscription || session.until <= now() && !runtime.hasAutomation(profile)) return 'missing';
            try { await sendNotification(session.subscription, JSON.stringify(payload)); return 'accepted'; }
            catch (error) {
                if (![404, 410].includes(error.statusCode)) return 'failed';
                const current = sessions.get(key);
                if (current && current.subscription?.endpoint === session.subscription.endpoint) sessions.set(key, { ...current, subscription: null });
                return 'expired';
            }
        }
    });

    function charge(key, session) {
        const date = utcDate(now());
        sessions.set('budget', { date, count: usedToday(sessions.get('budget'), date) + 1 });
        sessions.set(key, { ...session, usage: { date, count: usedToday(session.usage, date) + 1 } });
    }

    function revoke(key, session) {
        runtime.request('/background/stop', 'POST', { profile: session.profile });
        sessions.delete(key);
        byProfile.delete(session.profile);
    }

    async function request(route, method, authorization, body) {
        const match = typeof authorization === 'string' && /^Bearer ([\w-]{43})$/.exec(authorization);
        const index = match && 'device:' + hash(match[1]);
        let session = index && sessions.get(index);
        if (route === '/background/status' && method === 'GET') {
            const [status, info] = runtime.request(route, method, body);
            return [status, { ...info, passwordProtected: true, passwordConfigured: Boolean(passwordDigest), passwordRequired: !hasAccess(session) }];
        }
        if (route === '/background/register' && method === 'POST' && !authorization) {
            const rejected = checkPassword(body?.password);
            if (rejected) return rejected;
            if (enrollment.until <= now()) enrollment = { until: now() + 10 * minute, count: 0 };
            if (enrollment.count >= 20 || byProfile.size >= 80) return [429, { error: '公共服务接入人数较多，请稍后重试' }];
            const [status, result] = runtime.request(route, method);
            if (status !== 201) return [status, result];
            const key = randomBytes(32).toString('base64url');
            const deviceIndex = 'device:' + hash(key);
            try { sessions.set(deviceIndex, { profile: result.profile, until: now() + lease, accessProof: accessProof(result.profile) }); }
            catch (error) { runtime.request('/background/stop', 'POST', result); throw error; }
            byProfile.set(result.profile, deviceIndex);
            enrollment.count++;
            return [201, { ...result, key }];
        }

        const stopping = route === '/background/stop' && method === 'POST';
        if (!session && match && stopping) return [200, { stopped: true }];
        if (!session) return [401, { error: '公共服务连接已失效，请重新连接' }];
        if (session.until <= now() && !runtime.hasAutomation(session.profile)) {
            revoke(index, session);
            return stopping ? [200, { stopped: true }] : [401, { error: '公共服务连接已过期，请重新连接' }];
        }
        if (stopping) {
            if (body?.profile !== session.profile) return [403, { error: '后台连接与设备不匹配' }];
            revoke(index, session);
            return [200, { stopped: true }];
        }
        if (route === '/background/unlock' && method === 'POST') {
            if (body?.profile !== session.profile) return [403, { error: '后台连接与设备不匹配' }];
            const rejected = checkPassword(body.password);
            if (rejected) return rejected;
            sessions.set(index, { ...session, until: now() + lease, accessProof: accessProof(session.profile) });
            return [200, { verified: true }];
        }
        if (!hasAccess(session)) return accessRequired;
        if (session.until < now() + lease - 15 * minute) {
            session = { ...session, until: now() + lease };
            sessions.set(index, session);
        }
        const deviceId = hash(session.profile);
        if (route === '/vapid-public-key' && method === 'GET') return [200, { protocol: 'ovo-web-push-v1', publicKey }];
        if (route === '/subscriptions' && method === 'POST') {
            const subscription = validSubscription(body?.subscription);
            sessions.set(index, { ...session, subscription });
            return [200, { deviceId }];
        }
        if (route === '/subscriptions' && method === 'DELETE') {
            if (body?.deviceId !== deviceId) return [403, { error: '设备不属于此连接' }];
            sessions.set(index, { ...session, subscription: null });
            return [200, { removed: true }];
        }
        if (route === '/test' && method === 'POST') {
            if (body?.deviceId !== deviceId || !session.subscription) return [404, { error: '此连接没有可用的通知订阅' }];
            if (session.testedAt && now() - session.testedAt < minute) return [429, { error: '请间隔一分钟后再测试通知' }];
            sessions.set(index, { ...session, testedAt: now() });
            const styled = !!body.appearance && typeof body.appearance === 'object';
            const payload = styled ? notificationPolicy.testPayload(body.appearance) : { title: 'OVO', body: '公共服务通知测试' };
            try { await sendNotification(session.subscription, JSON.stringify(payload)); }
            catch { return [502, { error: '推送网关未受理，请稍后重试' }]; }
            return [200, { accepted: true, ...(styled ? { styled: true } : {}) }];
        }
        if (!route.startsWith('/background/') || route === '/background/register') return [404, { error: '接口不存在' }];
        if (body?.profile !== session.profile) return [403, { error: '后台连接与设备不匹配' }];
        if (route === '/background/jobs' && !canGenerate(session)) return [429, { error: '公共服务今日任务额度已用完' }];
        if (['/background/jobs', '/background/automatic-replies', '/background/follow-up', '/background/reminder-schedules'].includes(route)) {
            body = { ...body, deviceId: session.subscription && body.deviceId === deviceId ? deviceId : '' };
        }
        const result = runtime.request(route, method, body);
        if (route === '/background/jobs' && result[0] === 201) charge(index, session);
        return result;
    }

    async function tick() {
        for (const [profile, key] of byProfile) {
            const session = sessions.get(key);
            if (session && session.until <= now() && !runtime.hasAutomation(profile)) revoke(key, session);
            if (!session) byProfile.delete(profile);
        }
        await runtime.tick();
    }

    return { request, tick };
}
