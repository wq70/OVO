// 真正的启动页和邮局入口。浏览器只读取项目文件，每个日期使用独立的临时数据。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = root;
const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'https://ovo.test';
const revision = '2026-12-24.1';
const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.OVO_TEST_CHROMIUM || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined),
    args: ['--disable-background-networking', '--disable-sync', '--disable-breakpad']
});

async function serve(route) {
    const request = route.request();
    const url = new URL(request.url());
    const relative = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    const file = path.resolve(root, relative);
    if (url.origin !== origin || request.method() !== 'GET' || !file.startsWith(root + path.sep)
        || !/^(?:index\.html|manifest\.json|[\w-]+\.css|(?:assets|css|js|tavern-extension)\/)/.test(relative)
        || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return route.abort();
    return route.fulfill({ path: file });
}

const atNoon = date => new Date(date + 'T12:00:00+08:00');
async function startup(date, action) {
    const desktop = action === 'escape';
    const context = await browser.newContext({
        serviceWorkers: 'block', timezoneId: 'Asia/Shanghai', isMobile: !desktop, hasTouch: !desktop,
        viewport: desktop ? { width: 1180, height: 820 } : { width: 320, height: action === 'later' ? 420 : 710 },
        reducedMotion: desktop ? 'no-preference' : 'reduce'
    });
    await context.route('**/*', serve);
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.addInitScript(() => {
        for (const key of ['storage_persist_prompted', 'guide_char_gallery', 'guide_search_entry']) localStorage.setItem(key, 'true');
        if (!localStorage.getItem('lastSeenVersion')) {
            localStorage.setItem('lastSeenVersion', '6.9.6');
            localStorage.setItem('lastSeenUpdateLogRevision', '2026-12-14.1');
        }
        document.addEventListener('DOMContentLoaded', () => {
            const home = document.getElementById('home-screen');
            home.tabIndex = -1;
            home.focus();
        });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const modal = page.locator('dialog#christmas-update-modal[open]');
    const button = name => modal.locator('[data-xmas="' + name + '"]');
    const waitForInit = () => page.waitForFunction(() => window.saveData?.toString().includes('_origSaveData'), null, { timeout: 20000 });
    const lastRead = () => page.evaluate(() => localStorage.getItem('lastSeenUpdateLogRevision'));
    try {
        await page.clock.setFixedTime(atNoon(date));
        await page.goto(origin, { waitUntil: 'domcontentloaded' });
        await waitForInit();
        if (action === 'before') {
            await page.waitForTimeout(800); // 启动时会延迟 500 毫秒检查更新。
            assert.equal(await modal.count(), 0);
            assert.notEqual(await lastRead(), revision);
            // 手机上保留旧页面，再次打开时按新的本地日期显示。
            for (const [d, title] of [['24', '平安夜，邮局开门了'], ['25', '圣诞快乐，来赴约吧'], ['28', '雪停了，邮局还亮着灯']]) {
                await page.clock.setFixedTime(atNoon('2026-12-' + d));
                await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
                assert.equal(await modal.locator('#christmas-update-title').innerText(), title);
            }
            await button('close').tap();
            assert.equal(await lastRead(), revision);
            return;
        }
        await modal.waitFor();
        const title = date === '2026-12-24' ? '平安夜，邮局开门了' : date === '2026-12-25' ? '圣诞快乐，来赴约吧' : '雪停了，邮局还亮着灯';
        assert.equal(await modal.locator('#christmas-update-title').innerText(), title);
        assert.match(await modal.innerText(), date === '2026-12-24' ? /25\s*日零点/ : /今天就能收信/);
        assert.equal(await page.locator('#update-log-modal.visible').count(), 0);
        assert.ok(await modal.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)));
        assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1), '不能横向溢出');
        assert.ok(await button('visit').isEnabled(), '圣诞邀请无需倒计时');
        await button('globe').locator('img').evaluate(img => img.decode());
        if (action === 'later') {
            await button('globe').tap();
            assert.ok(await button('globe').evaluate(el => el.classList.contains('lit')));
            await button('globe').evaluate(el => { for (let i = 0; i < 5; i++) el.click(); });
            assert.equal(await page.locator('#global-rescue-panel').count(), 0);
            // 模拟手指向上滑动，保证小屏上能触及下方按钮。
            const session = await context.newCDPSession(page);
            for (let i = 0; i <= 8; i++) {
                await session.send('Input.dispatchTouchEvent', {
                    type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: 160, y: 355 - i * 35 }]
                });
            }
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await session.detach();
            await page.waitForFunction(() => {
                const rect = document.querySelector('[data-xmas="later"]').getBoundingClientRect();
                return rect.top >= 0 && rect.bottom <= innerHeight + 1;
            });
            await button('later').tap();
        } else if (action === 'back') await page.goBack();
        else if (action === 'mask') {
            // 新设备上可能同时到达的存储提醒，位于本次更新的下层。
            await page.evaluate(() => showPersistencePrompt());
            await button('globe').tap();
            assert.ok(await button('globe').evaluate(el => el.classList.contains('lit')));
            await page.touchscreen.tap(4, 355);
            await page.locator('#persist-later-btn').tap();
            assert.equal(await page.locator('#persistence-modal').count(), 0);
        }
        else if (action === 'escape') await page.keyboard.press('Escape');
        else await button(action).tap();

        await modal.waitFor({ state: 'hidden' });
        assert.equal(await lastRead(), revision, date + ' 关闭后应记住这次公告');
        if (action === 'visit') {
            await page.locator('#north-pole-post-app.active #np-main [data-step="invite"] .inviteLabel').tap();
            await page.locator('#np-main [data-step="pick"] #np-search').waitFor();
        } else {
            await page.locator('#home-screen.active').waitFor();
        }
        if (action === 'escape') assert.equal(await page.evaluate(() => document.activeElement.id), 'home-screen');
        if (action === 'later') {
            await page.clock.setFixedTime(atNoon('2026-12-25'));
            await page.reload({ waitUntil: 'domcontentloaded' });
            await waitForInit();
            await page.waitForTimeout(800);
            assert.equal(await modal.count(), 0, '第二天打开不重复弹出');
            // 仅在隔离页面内模拟下一条普通公告，验证圣诞特例不会被沿用。
            await page.evaluate(() => {
                updateLog.unshift({ version: appVersion, revision: 'ordinary', date: '2026-12-25', notes: ['普通更新'] });
                checkForUpdates();
            });
            const close = page.locator('#update-log-modal.visible #close-update-log-modal');
            await close.waitFor();
            assert.equal(await modal.count(), 0);
            assert.ok(await close.isDisabled());
            assert.match(await close.innerText(), /10s/);
        }
    } finally {
        await context.close();
        assert.deepEqual(errors, [], date + ' 页面异常');
    }
}

try {
    await startup('2026-12-23', 'before');
    await startup('2026-12-24', 'later');
    await startup('2026-12-25', 'visit');
    await startup('2026-12-26', 'mask');
    await startup('2026-12-27', 'close');
    await startup('2026-12-29', 'escape');
    await startup('2027-01-01', 'back');
    console.log('圣诞更新弹窗通过日期、已读、窄屏触控、桌面键盘、返回、原邮局入口及普通公告检查。');
} finally {
    await browser.close();
}
