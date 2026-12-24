// 只在临时浏览器上下文中使用虚构数据，页面、图片和模型响应都由本机提供。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = root;
const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'https://ovo.test';
const selected = 'post-114';
const other = 'post-115';
const wish = '想在第一场雪里看见一对红脚印。';
const eve = {
    mine: '想学会辨认冬夜的星座。', secret: '希望小雪的画册每天都有一页晚霞。',
    price: '我愿意交出自己收藏的七张日落底片。', why: '因为小雪总要在天黑以后才下班。',
    color: 0, motif: 1, thread: '阿舟', style: 3, posted: '林舟: 我盖好邮戳了。\n小雪：这句不该代写。',
    socks: '我挑了这只酒红色带驯鹿花纹的袜子挂起来啦！左边的位置给你留着呢。',
    night: '小雪，平安夜快乐！' + '等明早太阳升起来，再来看看壁炉旁边的袜子里装了什么吧。'.repeat(5) + '晚安，明天见！'
};
eve.letter = ['亲爱的圣诞老人：', eve.mine, eve.secret, eve.price, eve.why,
    '今天的晚霞一直铺到码头尽头，我想把那个瞬间留在画册里。\n'.repeat(18), '林舟'].join('\n');
const santa = {
    user: '小雪，雪里的脚印很美。有人在信里提起了“七张日落底片”，先看看那封信吧。\n圣诞老人',
    char: '林舟，冬夜的星座会为画册指路。信里那双红脚印，也许是新的线索。\n圣诞老人',
    giftUser: '一只装着黄昏的玻璃瓶。', giftChar: '一枚刻着星座的书签。'
};
const personal = { letter: '小雪，今天我也在等那场雪。下次落雪，咱们把各自窗外的脚印画下来吧。\n林舟' };
const requests = [];
const attempts = [];
const replies = [eve, santa, personal];
const testRetry = process.env.OVO_TEST_RETRY === '1';
if (testRetry) eve.socks = '我替小雪把袜子挂在左边了。';
const fileMode = process.env.OVO_TEST_FILE === '1';
const entry = fileMode ? pathToFileURL(path.join(root, 'index.html')).href : origin;
let failures = 0;
let hold;
let chatRequests;
const defaults = fs.readFileSync(path.join(root, 'js/data/defaults-and-state.js'), 'utf8');
const version = defaults.match(/const appVersion = "([^"]+)"/)[1];
const revision = defaults.match(/revision: "([^"]+)"/)[1];

async function serve(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (fileMode && url.protocol === 'file:' && url.href.startsWith(pathToFileURL(root + path.sep).href)) {
        return route.continue();
    }
    if (url.origin !== origin) return route.abort();
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (request.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: {
            ...headers, 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*'
        } });
    }
    if (url.pathname === '/fake-api/v1/models' && request.method() === 'GET') {
        return route.fulfill({ headers, json: { data: [{ id: 'fixture' }] } });
    }
    if (url.pathname === '/fake-api/v1/chat/completions' && request.method() === 'POST') {
        if (chatRequests) {
            chatRequests.push(request.postDataJSON());
            return route.fulfill({ headers, json: {
                id: 'fixture-chat', model: 'fixture', choices: [
                    { index: 0, message: { role: 'assistant', content: '[林舟：明天见]' }, finish_reason: 'stop' }
                ]
            } });
        }
        // 让测试决定回信何时抵达，真实地跨过切应用、取消和刷新这几个边界。
        const body = request.postDataJSON();
        attempts.push(body);
        if (hold) {
            const current = hold;
            hold = null;
            if (!await current.promise) return route.abort();
        }
        const answer = replies[requests.length];
        if (testRetry && requests.length === 2 && !failures) {
            failures++;
            return route.fulfill({ headers, status: 400, body: '模拟中断' });
        }
        requests.push(body);
        if (!answer) return route.fulfill({ status: 400, body: '重复的模型请求' });
        return route.fulfill({ headers, json: {
            id: 'fixture-' + requests.length, model: 'fixture', object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(answer) }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 40, completion_tokens: 30, total_tokens: 70 }
        } });
    }
    const relative = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    const file = path.resolve(root, relative);
    if (request.method() !== 'GET' || !file.startsWith(root + path.sep)
        || !/^(?:index\.html|manifest\.json|[\w-]+\.css|(?:assets|css|js|tavern-extension)\/)/.test(relative)
        || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return route.abort();
    return route.fulfill({ path: file });
}

async function seed(page) {
    await page.evaluate(({ origin, selected, other }) => {
        const now = Date.now();
        db.myPersonaPresets = [
            { id: 'snow', name: '小霜', persona: '小霜有一支红铅笔。', bindings: {} },
            { id: 'unused', name: '小雨', persona: '小雨的绿铅笔。', bindings: {} }
        ];
        db.worldBookCollections = [{ id: 'coast', name: '海岸' }, { id: 'harbour', name: '海港' }];
        db.worldBooks = [
            { id: 'bound', collectionId: 'coast', position: 'before', name: '灯塔', content: '灯塔原始标记' },
            { id: 'global', collectionId: 'coast', position: 'before', name: '海鸥', content: '全局海鸥标记', isGlobal: true },
            { id: 'port', collectionId: 'harbour', position: 'before', name: '码头', content: '码头选中标记' },
            { id: 'sunset', collectionId: 'harbour', position: 'after', name: '日落', content: '关键词晚霞标记', alwaysOn: false, keywords: ['黄昏'] },
            { id: 'off', collectionId: 'harbour', position: 'before', name: '帆船', content: '停用的帆船', disabled: true }
        ];
        db.characters = Array.from({ length: 126 }, (_, i) => {
            const id = 'post-' + i;
            const realName = [selected, other].includes(id) ? '林舟' : '同行人' + i;
            const message = (content, n, extra = {}) => ({
                id: id + '-' + n, timestamp: now - (200 - i) * 10000 + n, role: 'user', content, ...extra
            });
            return {
                id, realName, remarkName: realName, myName: '小雪', avatar: '', myAvatar: '',
                persona: id === selected ? '林舟是胶片摄影师。' : '其他角色专用标记',
                worldBookIds: id === selected ? ['bound'] : [],
                myPersona: '小雪有一支蓝铅笔。', maxMemory: 20, memoryMode: 'journal',
                memoryJournals: [
                    { id: id + '-pin', title: '秋天', content: '两个人都在收集树叶。', isFavorited: true },
                    { id: id + '-off', title: '未收藏', content: '未收藏日记标记', isFavorited: false }
                ],
                history: id === selected ? [
                    message('超出条数标记', 1), message('我买了新画册。', 2),
                    message('今晚想画黄昏。', 3), message('禁止上下文标记', 4, { isContextDisabled: true }),
                    message('隐藏对话标记', 5, { isHidden: true }),
                    message('隐藏对话标记', 6, { hiddenFromDisplay: true })
                ] : [message('不属于本次会话', 1)]
            };
        });
        Object.assign(db.apiSettings, {
            url: origin + '/fake-api', model: 'fixture', key: 'fixture-only', provider: 'openai', streamEnabled: false,
            capabilities: ['vision']
        });
    }, { origin, selected, other });
}

const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.OVO_TEST_CHROMIUM || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined),
    args: ['--disable-background-networking', '--disable-sync', '--disable-breakpad']
});
try {
    const context = await browser.newContext({
        serviceWorkers: 'block', isMobile: true, hasTouch: true, timezoneId: 'Asia/Shanghai',
        viewport: { width: Number(process.env.OVO_TEST_WIDTH) || 360, height: Number(process.env.OVO_TEST_HEIGHT) || 760 }, reducedMotion: 'reduce'
    });
    await context.route('**/*', serve);
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.addInitScript(({ version, revision }) => {
        localStorage.setItem('lastSeenVersion', version);
        localStorage.setItem('lastSeenUpdateLogRevision', revision);
        for (const key of ['storage_persist_prompted', 'guide_char_gallery', 'guide_search_entry']) localStorage.setItem(key, 'true');
    }, { version, revision });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const setDay = day => page.clock.setFixedTime(new Date('2026-12-' + day + 'T12:00:00+08:00'));
    const waitForInit = () => page.waitForFunction(() => window.saveData?.toString().includes('_origSaveData'), null, { timeout: 20000 });
    const post = page.locator('#np-post');
    const dialog = post.locator('#np-modal');
    const action = name => page.locator(':is(#np-modal[open], #np-post:not(:has(#np-modal[open])) #np-main) [data-do="' + name + '"]:visible').first();
    const tap = name => action(name).tap();
    const option = name => post.locator('[data-option="' + name + '"]');
    const badge = page.locator('#np-post-badge');
    const canvas = post.locator('#np-canvas');
    const step = name => post.locator('#np-main [data-step="' + name + '"]').waitFor();
    const startHeldRequest = async () => {
        hold = Promise.withResolvers();
        const release = hold.resolve;
        await Promise.all([
            page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/fake-api/v1/chat/completions')),
            tap('confirm')
        ]);
        await post.locator('#np-progress').waitFor();
        return release;
    };
    const retryStage = async count => {
        await post.getByText('寄送未完成', { exact: true }).waitFor();
        await tap('confirm');
        assert.equal(attempts.length, count, '重新确认前不能再次请求');
    };
    const confirmReply = async (pause = false) => {
        // 普通路径带文字版。异常路径仅手写，需要每次重新同意附图，包括重试。
        if (testRetry) {
            assert.ok(await action('confirm').isDisabled(), '只有笔迹时不可默认上传');
            await tap('sendInk');
        }
        if (pause) return startHeldRequest();
        await tap('confirm');
    };
    const checkOriginal = body => {
        const raw = JSON.stringify(body);
        assert.equal(raw.includes(wish), !testRetry, '应只发送确认过的原信版本');
        assert.equal(raw.includes('data:image/'), testRetry, '只有主动同意才可上传笔迹图');
        if (testRetry) {
            const images = body.messages.flatMap(m => m.content).filter(part => part.type === 'image_url');
            assert.ok(images.length > 0 && images.every(part => /^data:image\/[\w+-]+;base64,/.test(part.image_url.url)));
        }
    };
    const reloadPost = async mode => {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForInit();
        await seed(page);
        await enterPostOffice(mode);
    };
    // 发送真触摸事件，在窄屏上验证落笔和橡皮。画布内容只在本机内存中比较。
    const stroke = async () => {
        await canvas.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const { x, y, width, height } = await canvas.boundingBox();
        const session = await context.newCDPSession(page);
        try {
            for (let i = 0; i <= 10; i++) {
                await session.send('Input.dispatchTouchEvent', {
                    type: i === 0 ? 'touchStart' : 'touchMove',
                    touchPoints: [{ x: x + width * (0.3 + i * 0.04), y: y + height / 2 + Math.sin(i) * 8 }]
                });
            }
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } finally { await session.detach(); }
    };
    const sheet = () => canvas.evaluate(async el => {
        await new Promise(requestAnimationFrame);
        return el.toDataURL();
    });
    const memory = id => page.evaluate(id => window.NorthPolePost.memory(db.characters.find(c => c.id === id)), id);
    const chatIncludesLetter = async id => {
        chatRequests = [];
        try {
            await page.evaluate(id => requestAiReply(id, 'private', false, false, false, false,
                { manual: true, suppressAutoTasks: true }), id);
            assert.equal(chatRequests.length, 1);
            const payload = JSON.stringify(chatRequests[0]);
            assert.doesNotMatch(payload, /红铅笔|码头选中标记|data:image\/png;base64,/, '邮局自选资料和手写原图不能进入日常聊天');
            return payload.includes('各自窗外的脚印');
        } finally { chatRequests = undefined; }
    };
    const rollClock = async day => {
        await setDay(day);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    const enterPostOffice = async mode => {
        await page.evaluate(mode => {
            currentPageIndex = 1;
            db.homeLayoutMode = mode;
            setupHomeScreen();
            switchScreen('home-screen');
        }, mode);
        if (mode === 'free') {
            await page.locator('.free-home-dot[data-home-page="1"]').tap();
            await page.locator('.free-home-app').filter({ hasText: /^邮局$/ }).tap();
        } else {
            const tile = page.locator('#home-screen [data-target="observatory-app"] + [data-target="north-pole-post-app"]');
            await tile.locator('img').evaluate(img => img.decode());
            assert.match(await tile.locator('img').getAttribute('src'), /chan-70\.png$/);
            await tile.tap();
        }
        await page.locator('#north-pole-post-app.active').waitFor();
    };

    await setDay(23);
    await page.goto(entry, { waitUntil: 'domcontentloaded' });
    await waitForInit();
    await seed(page);
    await enterPostOffice('classic');
    await step('closed');
    await rollClock(24);
    await step('invite');
    await tap('unseal');
    await post.locator('#np-search').fill('林舟');
    const names = post.locator('[data-do^="person:"]');
    await page.waitForFunction(() => document.querySelectorAll('#np-post [data-do^="person:"]').length === 2);
    assert.equal(await names.count(), 2);
    // 选中姓名相同但标识不同的其中一位，实际请求也必须只包含该会话的资料。
    await tap('person:' + selected);
    await post.locator('#np-name').fill('小雪');
    assert.equal(await post.locator('input[type="checkbox"]').count(), 0);
    for (const key of ['chat', 'memory', 'remember']) {
        assert.equal(await option(key).getAttribute('role'), 'switch');
        assert.equal(await option(key).getAttribute('aria-checked'), key === 'remember' ? 'false' : 'true');
    }
    await option('remember').tap();
    await option('chat').tap();
    assert.ok(await option('chatCount').isDisabled());
    await option('chat').tap();
    await tap('more:chatCount');
    assert.equal(await option('chatCount').inputValue(), '21');
    await tap('less:chatCount');
    assert.equal(await option('chatCount').inputValue(), '20');
    await option('chatCount').fill('2');
    await option('memoryCount').fill('1');
    await tap('context');
    assert.match(await post.locator('dialog').innerText(), /蓝铅笔/);
    assert.match(await post.locator('dialog').innerText(), /全局海鸥标记/);
    await page.keyboard.press('Escape');
    await tap('persona');
    await tap('personaPick:snow');
    await tap('world');
    assert.equal(await action('book:bound').getAttribute('aria-pressed'), 'true');
    assert.equal(await action('book:global').getAttribute('aria-pressed'), 'true');
    const category = post.locator('#np-category');
    const menu = page.locator('.centered-select-top-layer[open]');
    await category.tap();
    await menu.getByText(/海港/).first().tap();
    await page.waitForFunction(() => document.activeElement.id === 'np-category');
    assert.equal(await action('book:bound').count(), 0, '只展示选中分类的条目');
    await category.tap();
    await menu.getByText('全部分类', { exact: true }).tap();
    await tap('worldNone');
    assert.equal(await action('book:global').getAttribute('aria-pressed'), 'false');
    await tap('worldChat');
    assert.equal(await action('book:bound').getAttribute('aria-pressed'), 'true');
    assert.equal(await action('book:port').getAttribute('aria-pressed'), 'false');
    await tap('book:port');
    await page.keyboard.press('Escape');
    await tap('world');
    assert.equal(await action('book:port').getAttribute('aria-pressed'), 'false', '取消选择不改变世界书');
    await tap('book:bound');
    await tap('book:global');
    await post.locator('#np-book-search').fill('海港');
    assert.equal(await action('book:bound').count(), 0);
    await tap('bookGroup:0');
    assert.equal(await action('book:port').getAttribute('aria-pressed'), 'true');
    assert.equal(await action('book:sunset').getAttribute('aria-pressed'), 'true');
    await tap('worldDone');
    assert.deepEqual(await page.evaluate(id => {
        const c = db.characters.find(c => c.id === id);
        return [c.myName, c.myPersona, c.worldBookIds, db.myPersonaPresets[0].bindings];
    }, selected), ['小雪', '小雪有一支蓝铅笔。', ['bound'], {}], '邮局不能改动聊天绑定');
    await tap('fonts');
    const fonts = await page.evaluate(() => Promise.all(
        ['NP Long Cang', 'NP Ma Shan Zheng', 'NP Zhi Mang Xing', 'NP ZCOOL KuaiLe'].map(async family =>
            (await document.fonts.load('22px "' + family + '"'))[0]?.status)
    ));
    assert.deepEqual(fonts, Array(4).fill('loaded'));
    const penUser = option('penUser');
    const penChar = option('penChar');
    const chooser = page.locator('.centered-select-top-layer[open]');
    assert.ok(!await penUser.isVisible());
    await tap('typeMode');
    await penUser.tap();
    await chooser.getByText('童趣', { exact: true }).tap();
    assert.equal(await penUser.inputValue(), '5');
    await penChar.tap();
    await chooser.waitFor();
    await page.goBack();
    await chooser.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement.id === 'np-person-pen');
    assert.equal(await penUser.inputValue(), '5');
    await penChar.tap();
    await chooser.getByText('潦草', { exact: true }).tap();
    assert.equal(await penChar.inputValue(), '2');
    await tap('inkMode');
    await page.keyboard.press('Escape');
    await tap('context');
    const preview = await post.locator('dialog').innerText();
    assert.match(preview, /红铅笔/);
    assert.match(preview, /码头|海港/);
    assert.match(preview, /关键词晚霞标记/);
    assert.doesNotMatch(preview, /蓝铅笔|绿铅笔|灯塔|全局海鸥标记/);
    await page.touchscreen.tap(5, 20);
    assert.ok(!await post.locator('dialog').isVisible());
    assert.equal(await post.locator('#np-name').inputValue(), '小雪');
    await tap('choose');
    await tap('enter');
    await tap('write');
    await canvas.waitFor();
    await tap('typeMode');
    await post.locator('#np-draft').fill('测试键盘输入');
    await post.locator('#np-draft').fill('');
    await tap('inkMode');
    const blank = await sheet();
    await stroke();
    const ink = await sheet();
    assert.ok(ink !== blank, '手指划过信纸应留下笔迹');
    await tap('inkUndo');
    assert.ok(await sheet() === blank, '撤销最后一笔');
    await tap('inkRedo');
    assert.ok(await sheet() === ink, '恢复笔迹');
    await tap('inkEraser');
    await stroke();
    assert.ok(await sheet() !== ink, '橡皮应能擦掉笔迹');
    await tap('inkUndo');
    await tap('inkPen');
    await tap('inkNext');
    assert.ok(await sheet() === blank, '翻到新的一页');
    await tap('inkPrev');
    assert.ok(await sheet() === ink, '返回首页时保留笔迹');
    if (!testRetry) {
        await tap('transcript');
        await post.locator('#np-draft').fill(wish);
    }
    await tap('fold');
    await step('seal');
    await reloadPost('classic');
    await step('seal');
    await tap('edit');
    assert.ok(await sheet() === ink, '刷新后从信封取出的草稿应保留原笔迹');
    if (!testRetry) {
        if (!await post.locator('#np-draft').isVisible()) await tap('transcript');
        assert.equal(await post.locator('#np-draft').inputValue(), wish);
    }
    await tap('fold');
    await tap('post');
    assert.equal(attempts.length, 0, '寄信确认前不能发送请求');
    if (testRetry) {
        const cancelled = await startHeldRequest();
        await tap('cancelJob');
        await retryStage(1);
        cancelled(false);
        const interrupted = await startHeldRequest();
        await reloadPost('classic');
        interrupted(false);
        await retryStage(2);
    }
    const deliver = await startHeldRequest();
    await tap('mailbox');
    assert.equal(await dialog.locator('[data-do^="read:"], [data-do="write"]').count(), 0);
    await page.keyboard.press('Escape');
    await post.locator('#np-progress').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'mailbox');
    await tap('minimize');
    await badge.tap();
    await post.locator('#np-progress').waitFor();
    await page.keyboard.press('Escape');
    await badge.waitFor();
    await page.locator('#home-screen.active .app-icon[data-target="piggy-bank-screen"]').tap();
    await page.locator('#piggy-bank-screen.active').waitFor();
    await badge.waitFor();
    assert.equal(requests.length, 0);
    deliver(true);
    await page.locator('#np-post-badge[data-state="done"]').waitFor();
    assert.ok(await page.locator('#piggy-bank-screen.active').isVisible(), '完成提醒不应强制切走');
    assert.doesNotMatch(await badge.innerText(), /底片|脚印|画册/);
    await badge.tap();
    await action('goSock').waitFor();
    assert.equal(requests.length, 1);
    assert.equal(attempts.length, testRetry ? 3 : 1);
    for (const request of attempts) {
        const first = JSON.stringify(request);
        for (const keyword of ['【平安夜互动规则】', '【圣诞袜的独立选择】', '禁止代替 USER 说话',
            '【三段公开互动】', '【台词输出要求】', '【圣诞袜装饰选项】', '【亲笔字迹选择】',
            '【最终返回格式】', '【格式与内容检查】', '0 = 酒红', '3 = 素色', '5 = 童趣']) {
            assert.ok(first.includes(keyword), keyword);
        }
        for (const marker of ['胶片摄影师', '红铅笔', '码头选中标记', '关键词晚霞标记', '收集树叶', '新画册', '想画黄昏']) {
            assert.ok(first.includes(marker), marker);
        }
        assert.ok(!first.includes(wish) && !first.includes('data:image/'), '角色平安夜不能偷看文字或手迹');
    }
    const speech = post.locator('.np-speech');
    assert.equal(await speech.textContent(), '林舟：我盖好邮戳了。');
    const conflict = await page.evaluate(data => {
        const check = socks => window.NorthPoleEngine.publicLine({
            eve: { ...data, socks }, name: '小雪', charName: '林舟'
        }, 'socks');
        return ['我选了松绿色的袜子。', '我挑了雪花织纹。', '我替小雪把袜子挂好了。',
            '你的袜子选了奶白色。', '我挂的袜子绣着红色驯鹿。', '我的袜口绣着“雪团”。',
            '我选了酒红色的袜子。', '你想选什么颜色？', '我的酒红色袜子绣着白色的驯鹿。'].map(check);
    }, eve);
    assert.deepEqual(conflict.slice(0, 6), Array(6).fill('我的袜子挂在右边了。'));
    assert.deepEqual(conflict.slice(6), ['我选了酒红色的袜子。', '你想选什么颜色？', '我的酒红色袜子绣着白色的驯鹿。']);
    assert.equal(await page.evaluate(() => window.NorthPoleEngine.actorThread({
        charName: '林舟', name: '小雪', eve: { thread: '小雪' }
    })), '林舟');
    assert.ok(!(await post.innerText()).includes(eve.secret));
    await tap('mailbox');
    assert.equal(await action('read:eve').count(), 0);
    await tap('read:mine');
    await post.locator('.np-original-ink canvas').first().waitFor();
    assert.ok(!(await memory(selected)).includes(wish));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'read:mine');
    await page.keyboard.press('Escape');
    await tap('goSock');
    const mine = post.locator('canvas[data-sock="mine"]');
    const theirs = post.locator('canvas[data-sock="other"]');
    const sample = (canvas, y) => canvas.evaluate((el, y) => Array.from(el.getContext('2d').getImageData(140,y,1,1).data), y);
    await page.waitForFunction(() => document.querySelector('canvas[data-sock="mine"]')?.width === 380);
    if (!fileMode) {
        const cuff = await sample(mine, 95);
        const colors = [];
        for (const index of [0,1,2,3,4]) {
            await tap('color' + index);
            colors.push(await sample(mine,365));
            assert.deepEqual(await sample(mine,95), cuff, '袜口应当保留米白色');
        }
        assert.equal(new Set(colors.map(String)).size, 5, '五种袜身底色必须实际显示');
        assert.ok(colors[0][0] > colors[0][1] + 50 && colors[1][1] > colors[1][0] + 25);
    }
    await tap('color2');
    await tap('motif1');
    await post.locator('#np-thread').fill('雪团');
    assert.equal(await mine.getAttribute('aria-label'), '雪团的奶白驯鹿圣诞袜');
    await tap('tuck');
    assert.ok((await post.innerText()).includes('愿望信已经放进袜子里了。'));
    assert.equal(await speech.count(), 0, '制袜页不应提前显示角色的挂袜台词');
    await tap('untuck');
    await tap('tuck');
    await tap('hook');
    assert.equal(await theirs.getAttribute('aria-label'), '林舟的酒红驯鹿圣诞袜');
    const said = testRetry ? '我的袜子挂在右边了。' : eve.socks;
    assert.equal(await speech.textContent(), '林舟：' + said);
    assert.equal(await speech.evaluate(el => getComputedStyle(el).textAlign), 'left');
    if (fileMode) {
        const item = await post.locator('.movable').boundingBox();
        const hook = await post.locator('.target').boundingBox();
        const session = await context.newCDPSession(page);
        const drag = (type, fraction) => session.send('Input.dispatchTouchEvent', {
            type, touchPoints: fraction == null ? [] : [{
                x: (item.x + item.width / 2) * (1 - fraction) + (hook.x + hook.width / 2) * fraction,
                y: (item.y + item.height / 2) * (1 - fraction) + (hook.y + hook.height / 2) * fraction
            }]
        });
        await drag('touchStart', 0);
        for (let i = 1; i <= 9; i++) {
            await page.waitForTimeout(37);
            await drag('touchMove', i / 9);
        }
        await page.waitForTimeout(145);
        await drag('touchEnd');
        await step('food');
        await session.detach();
    } else await post.locator('.target').tap();
    await tap('milk');
    await tap('sleep');
    await step('night');
    assert.equal(await speech.textContent(), '林舟：' + eve.night);
    await post.locator('.np-talk.np-more-lines').waitFor();
    async function swipeUp(selector) {
        const area = await page.locator(selector).boundingBox();
        const finger = await context.newCDPSession(page);
        try {
            for (let i = 0; i <= 8; i++) {
                await finger.send('Input.dispatchTouchEvent', {
                    type: i ? 'touchMove' : 'touchStart',
                    touchPoints: [{ x: area.x + area.width / 2, y: area.y + area.height * (.9 - .1 * i) }]
                });
                await page.waitForTimeout(20);
            }
            await page.waitForTimeout(120);
            await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await page.waitForFunction(sel => document.querySelector(sel).scrollTop > 0, selector);
        } finally { await finger.detach(); }
    }
    await swipeUp('#np-main .np-speech');
    const reading = await speech.evaluate(el => {
        const box = el.parentElement.getBoundingClientRect();
        const hook = document.querySelector('#np-main .hang').getBoundingClientRect();
        const style = getComputedStyle(el);
        el.scrollTop = el.scrollHeight;
        return [style.textAlign, el.clientHeight % parseFloat(style.lineHeight), box.bottom <= hook.top, el.scrollTop > 0];
    });
    assert.deepEqual(reading, ['left', 0, true, true], '台词需整行显示，可滚动到底且不挡挂钩');
    await post.locator('.np-talk.np-more-lines').waitFor({ state: 'detached' });
    assert.ok((await mine.boundingBox()).x < (await theirs.boundingBox()).x);
    if (!fileMode) {
        const white = await sample(mine,365), red = await sample(theirs,365);
        assert.ok(white[1] > red[1] + 90, '左边奶白袜，右边酒红袜');
    }
    assert.equal(await action('reveal').count(), 0);
    const night = await memory(selected);
    assert.match(night, /小雪与林舟/);
    assert.match(night, /牛奶/);
    for (const text of [wish, eve.secret, eve.price, '饼干']) assert.ok(!night.includes(text), text);
    assert.equal(await memory(other), '');
    assert.equal(requests.length, 1, '24 日不能收信');

    await rollClock(25);
    await step('morning');
    assert.equal(await post.locator('.milk.gone').count(), 1);
    assert.equal(await post.locator('.cookie').count(), 0);
    await tap('reveal');
    assert.equal(requests.length, 1, '收信确认前不能发送请求');
    if (testRetry) {
        // 只让本次模拟回信的首次保存失败。重存时不应再次调用生成服务。
        await page.evaluate(() => {
            const put = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (record, ...args) {
                if (this.name === 'letters' && record?.santa) {
                    IDBObjectStore.prototype.put = put;
                    throw new DOMException('模拟本机存储已满', 'QuotaExceededError');
                }
                return put.call(this, record, ...args);
            };
        });
    }
    const santaReady = await confirmReply(true);
    await tap('mailbox');
    assert.equal(await action('read:giftUser').count(), 0);
    assert.equal(await action('read:eve').count(), 0);
    await tap('read:mine');
    await dialog.locator('.np-original-ink canvas').first().waitFor();
    await page.touchscreen.tap(4, 20);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'read:mine');
    await tap('close');
    await post.locator('#np-progress').waitFor();
    santaReady(true);
    if (testRetry) {
        await post.getByText('重新保存', { exact: true }).waitFor();
        await tap('confirm');
        assert.equal(attempts.length, 4, '只重存，不能重复请求回信');
    }
    await action('openNote').waitFor();
    assert.equal(requests.length, 2);
    checkOriginal(requests[1]);
    const second = JSON.stringify(requests[1]);
    assert.ok(second.includes('我盖好邮戳了。') && !second.includes('这句不该代写'));
    assert.ok(second.includes(said) && (!testRetry || !second.includes(eve.socks)), '信件生成使用实际显示的台词');
    for (const detail of ['奶白', '酒红', '雪团', '阿舟']) assert.ok(second.includes(detail));
    for (const marker of [eve.secret, eve.price]) assert.ok(second.includes(marker), marker);
    assert.doesNotMatch(second, /想画黄昏|收集树叶/);
    await tap('openNote');
    await action('nextLetter').waitFor();
    assert.ok((await post.innerText()).includes('雪里的脚印很美'));
    assert.ok(!(await memory(selected)).includes(santa.giftUser));
    await tap('mailbox');
    assert.match(await action('read:giftUser').innerText(), /待领取/);
    assert.equal(await action('read:giftChar').count(), 0, '第二封回信未拆，不能提前看第二份礼物');
    assert.equal(await action('read:char').count(), 0);
    assert.ok(!(await memory(selected)).includes(santa.giftUser), '打开信箱不能自动领取');
    await tap('close');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'mailbox');
    await tap('read:eve');
    await tap('turn');
    assert.ok((await post.locator('dialog').innerText()).includes(eve.price));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'turn');
    await tap('close');
    await tap('nextLetter');
    await tap('openNote');
    await action('nextLetter').waitFor();
    assert.ok((await post.innerText()).includes('冬夜的星座会为画册指路'));
    await tap('read:giftChar');
    assert.ok((await post.innerText()).includes(santa.giftChar));
    await tap('close');
    await tap('nextLetter');
    assert.equal(requests.length, 2);
    // 故意错过第一份礼物，等亲笔信正在生成时再打开信箱领取。
    const personalReady = await confirmReply(true);
    await tap('mailbox');
    assert.equal(await action('reveal').count(), 0, '不能重复触发生成');
    assert.equal(await action('read:personal').count(), 0);
    assert.match(await action('read:giftUser').innerText(), /待领取/);
    assert.doesNotMatch(await action('read:giftChar').innerText(), /待领取/);
    await tap('read:eve');
    await swipeUp('#np-modal .readPiece');
    const readingPosition = await dialog.locator('.readPiece').evaluate(el => el.scrollTop);
    await tap('turn');
    assert.match(await dialog.innerText(), /日落底片/);
    await page.goBack();
    await page.waitForFunction(() => document.activeElement.dataset.do === 'turn');
    assert.equal(await dialog.locator('.readPiece').evaluate(el => el.scrollTop), readingPosition, '翻回原信应保留阅读位置');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'read:eve');
    await tap('read:user');
    assert.ok((await dialog.innerText()).includes('雪里的脚印很美'));
    await tap('close');
    await tap('read:giftUser');
    assert.ok((await dialog.innerText()).includes(santa.giftUser));
    assert.ok((await memory(selected)).includes(santa.giftUser));
    assert.equal(requests.length, 2, '亲笔信尚未生成时必须能领取礼物');
    personalReady(true);
    await dialog.getByText(testRetry ? '寄送未完成' : '信已送达', { exact: true }).waitFor();
    assert.ok((await dialog.innerText()).includes(santa.giftUser), '生成完成或失败时不能打断阅读');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'close');
    await tap('close');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.do), 'read:giftUser');
    assert.doesNotMatch(await action('read:giftUser').innerText(), /待领取/);
    await tap('close');
    if (testRetry) {
        await retryStage(5);
        assert.equal(failures, 1);
        assert.equal(requests.length, 2);
        checkOriginal(attempts[4]);
        await confirmReply();
    }
    await action('openNote').waitFor();
    assert.equal(requests.length, 3);
    checkOriginal(requests[2]);
    const third = JSON.stringify(requests[2]);
    for (const marker of [eve.secret, '星座会为画册指路', '想画黄昏', '收集树叶']) assert.ok(third.includes(marker), marker);
    assert.doesNotMatch(JSON.stringify(attempts), /其他角色专用标记|不属于本次会话|未收藏日记标记|禁止上下文标记|隐藏对话标记|超出条数标记|蓝铅笔|绿铅笔|灯塔原始标记|停用的帆船|全局海鸥标记/);
    await tap('openNote');
    await action('nextLetter').waitFor();
    assert.ok((await post.innerText()).includes('各自窗外的脚印'));
    await tap('nextLetter');
    await step('archive');
    assert.match(await memory(selected), /各自窗外的脚印/);
    assert.equal(await memory(other), '');
    assert.deepEqual(await page.evaluate(async id => {
        const c = db.characters.find(c => c.id === id);
        return [
            await window.NorthPolePost.memory({ ...c, myName: '另一身份' }),
            await window.NorthPolePost.memory(c, { view: 'offline', nodeId: 'other-node' })
        ];
    }, selected), ['', '']);
    const logged = await page.evaluate(async () => (await window.ApiCallInspector.list()).filter(r => r.feature.includes('北极邮局')));
    assert.equal(attempts.length, testRetry ? 6 : 3);
    assert.equal(logged.length, attempts.length);
    assert.equal(logged.filter(r => r.input.includes('已隐藏') && r.output.includes('已隐藏') && r.usage?.total === 70).length, 3);
    assert.doesNotMatch(JSON.stringify(logged), /底片|脚印|模拟中断|data:image/);
    await rollClock(24);
    await step('archive');
    await reloadPost('free');
    await step('archive');
    assert.ok((await memory(selected)).includes(santa.giftUser), '生成中补领的礼物在刷新后应保留');
    assert.equal(await post.locator('.np-gift-pending').count(), 0);
    await tap('read:wishes');
    await post.locator('.np-original-ink canvas').first().waitFor();
    await tap('close');
    await tap('read:personal');
    await post.getByText(/各自窗外的脚印/).first().waitFor();
    assert.equal(attempts.length, testRetry ? 6 : 3, '回拨日期、重开或回看不得重新生成');
    await tap('close');
    assert.ok(await chatIncludesLetter(selected));
    assert.ok(!await chatIncludesLetter(other));
    await option('remember').tap();
    assert.equal(await memory(selected), '');
    assert.ok(!await chatIncludesLetter(selected));
    assert.deepEqual(errors, []);
    console.log('北极邮局通过提示词、台词排版、独立装饰、生成中读信和补领礼物、手写恢复、跨应用提醒、跨日收信、请求隔离和回看检查。' +
        (testRetry ? '已模拟取消、中断重开、逐次同意附图、失败重试及回信重存。' : '已验证文字版不附图。'));
} finally {
    await browser.close();
}
