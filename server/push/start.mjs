import webpush from 'web-push';
import { createHash } from 'node:crypto';
import { createPushServer, JsonSubscriptionStore } from './server.mjs';
import { createBackgroundRuntime } from './background.mjs';
import { executeApiRequest } from './api-relay.mjs';
import { createPublicBackground, encryptedStoreCodec } from './public-background.mjs';
import { createLocationService } from './location.mjs';

const required = ['VAPID_SUBJECT', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'PUSH_CLIENT_TOKEN', 'PUSH_SEND_TOKEN', 'ALLOWED_ORIGINS'];
for (const key of required) if (!process.env[key]) throw new Error(`缺少 ${key}，请先运行 npm run setup`);
webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
const store = new JsonSubscriptionStore(process.env.PUSH_DATA_FILE || './data/subscriptions.json');
const sendNotification = (subscription, payload) => webpush.sendNotification(subscription, payload, { TTL: 3600, timeout: 10000 });
const allowLocal = process.env.OVO_BACKGROUND_TRUST_LOCAL === '1';
const privateKey = process.env.OVO_BACKGROUND_STORAGE_KEY || createHash('sha256').update('ovo-background:' + process.env.PUSH_CLIENT_TOKEN).digest('hex');
const locations = createLocationService({
    key: process.env.OVO_TENCENT_MAP_KEY,
    secret: process.env.OVO_TENCENT_MAP_SECRET,
    dailyLimit: Number(process.env.OVO_LOCATION_DAILY_LIMIT || 2000)
});
const findLocation = (query, signal) => locations('role-venue', query, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
const background = createBackgroundRuntime({
    store: new JsonSubscriptionStore(process.env.OVO_BACKGROUND_JOBS_FILE || './data/background-jobs.enc', encryptedStoreCodec(privateKey)),
    allowLocal,
    findLocation,
    execute: (request, signal, options) => executeApiRequest(request, signal, { ...options, allowLocal }),
    async notify(deviceId, payload) {
        const subscription = store.get(deviceId);
        if (!subscription) return 'missing';
        try {
            await sendNotification(subscription, JSON.stringify(payload));
            return 'accepted';
        } catch (error) {
            if ([404, 410].includes(error.statusCode)) { store.delete(deviceId); return 'expired'; }
            return 'failed';
        }
    }
});
let publicBackground;
if (process.env.OVO_PUBLIC_BACKGROUND === '1') {
    const codec = encryptedStoreCodec(process.env.OVO_PUBLIC_STORAGE_KEY);
    const dailyLimit = Number(process.env.OVO_PUBLIC_DAILY_MODEL_LIMIT || 240);
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) throw new Error('公共服务每日调用上限须为正整数');
    publicBackground = createPublicBackground({
        sessions: new JsonSubscriptionStore(process.env.OVO_PUBLIC_SESSIONS_FILE || './data/public-sessions.enc', codec),
        rooms: new JsonSubscriptionStore(process.env.OVO_PUBLIC_JOBS_FILE || './data/public-jobs.enc', codec),
        execute: executeApiRequest, findLocation, sendNotification, publicKey: process.env.VAPID_PUBLIC_KEY,
        password: process.env.OVO_PUBLIC_ACCESS_PASSWORD, dailyLimit
    });
}
const server = createPushServer({
    clientToken: process.env.PUSH_CLIENT_TOKEN,
    sendToken: process.env.PUSH_SEND_TOKEN,
    publicKey: process.env.VAPID_PUBLIC_KEY,
    allowedOrigins: process.env.ALLOWED_ORIGINS.split(',').map(v => v.trim()),
    store,
    sendNotification,
    background,
    publicBackground,
    locations
});
server.listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1', () => {
    console.log('OVO 推送服务已启动，请通过 HTTPS 反向代理访问。');
});
