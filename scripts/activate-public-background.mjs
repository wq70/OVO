import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export async function verifyPublicBackground({ service, origin, apiEndpoint, apiKey, password, transport = fetch, wait = delay }) {
    const endpoint = new URL(service);
    const site = new URL(origin);
    if ([endpoint, site].some(url => url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) || site.origin !== origin) {
        throw new Error('请填写公共服务的 HTTPS 根地址和 OVO 网站来源。网站来源只包含协议和主机。');
    }
    const base = endpoint.href.replace(/\/$/, '');

    async function request(route, method = 'GET', body, key) {
        const response = await transport(`${base}/public${route}`, {
            method, redirect: 'error', signal: AbortSignal.timeout(10_000),
            headers: { Origin: site.origin, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body && JSON.stringify(body)
        });
        if (response.headers.get('Access-Control-Allow-Origin') !== site.origin) throw new Error('服务没有允许已发布 OVO 的网站来源。');
        if (!response.ok) throw new Error(`${route} 返回 HTTP ${response.status}。`);
        return response.json();
    }

    const status = await request('/background/status');
    if (status.jobs !== true) throw new Error('公网地址未运行 OVO 原 API 请求接力。');
    if (!status.passwordProtected || !status.passwordConfigured || !status.passwordRequired) throw new Error('公网地址未开启公共后台密码验证。');
    if (!password) throw new Error('缺少本次测试用的公共后台访问密码。');
    const enrollment = await request('/background/register', 'POST', { password });
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(enrollment.profile || '') || !/^[\w-]{43}$/.test(enrollment.key || '')) {
        throw new Error('公共服务未建立有效的匿名连接。');
    }
    const { profile, key } = enrollment;
    const chat = 'deployment_smoke';
    const job = 'msg_smoke';
    const address = { profile, chat };
    try {
        const push = await request('/vapid-public-key', 'GET', null, key);
        if (push.protocol !== 'ovo-web-push-v1' || !/^[\w-]{87}$/.test(push.publicKey || '') || Buffer.from(push.publicKey, 'base64url')[0] !== 4) {
            throw new Error('公共推送密钥无效。');
        }
        const receipt = await request('/background/jobs', 'POST', {
            ...address, id: job, request: {
                endpoint: apiEndpoint, provider: 'openai', headers: apiKey ? { Authorization: 'Bearer ' + apiKey } : {},
                body: { model: process.env.OVO_SMOKE_MODEL || 'ovo-relay-verification', messages: [{ role: 'user', content: '用一句话打个招呼。' }], stream: false }
            }
        }, key);
        if (receipt.accepted !== job) throw new Error('服务器没有接收测试消息。');
        for (let attempt = 0; attempt < 80; attempt++) {
            const events = await request('/background/events', 'POST', { profile }, key);
            const item = events.events?.find(event => event.id === job);
            if (item?.content?.trim()) return base;
            if (item?.error) throw new Error(item.error);
            await wait(1500);
        }
        throw new Error('原 API 没有在测试时限内返回回复。');
    } finally {
        await request('/background/stop', 'POST', { profile }, key);
    }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const [service, origin, action] = process.argv.slice(2);
    if (!service || !origin || !process.env.OVO_SMOKE_API_URL || !process.env.OVO_PUBLIC_ACCESS_PASSWORD || (action && action !== '--configure')) {
        console.error('请设置 OVO_SMOKE_API_URL 和 OVO_PUBLIC_ACCESS_PASSWORD，再运行 node scripts/activate-public-background.mjs <服务网址> <OVO 来源> [--configure]');
        process.exitCode = 1;
    } else {
        try {
            const endpoint = await verifyPublicBackground({ service, origin, apiEndpoint: process.env.OVO_SMOKE_API_URL,
                apiKey: process.env.OVO_SMOKE_API_KEY, password: process.env.OVO_PUBLIC_ACCESS_PASSWORD });
            if (action === '--configure') {
                await writeFile(new URL('../js/core/background-service-config.js', import.meta.url),
                    `// Published OVO installs set this to the operator's public HTTPS service root.\nwindow.OVO_PUBLIC_BACKGROUND_URL ??= ${JSON.stringify(endpoint)};\n`);
            }
            console.log('公共入口通过 HTTPS、网站来源、访问密码、推送密钥和原 API 请求接力验证。');
        } catch (error) {
            console.error(error.message);
            process.exitCode = 1;
        }
    }
}
