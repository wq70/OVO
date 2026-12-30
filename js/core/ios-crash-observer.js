// 本机故障记录。只有用户明确开启后才注册观察器，原始报错、请求、正文和系统原件不落盘。
(() => {
    'use strict';
    const prefix = 'ovo:watch:v1:' + location.pathname.replace(/index\.html$/, '') + ':';
    const flag = prefix + 'enabled';
    const historyKey = prefix + 'run:';
    const motionKey = 'ovo_worldbook_motion_disabled';
    const MAX_RUNS = 8;
    const MAX_EVENTS = 72;
    let storage, run, timer, screens, tasks, lastBeat, failed = false;
    const unbind = [];
    try { storage = window.localStorage; } catch {}
    const optedIn = () => {
        try { return storage?.getItem(flag) === 'yes'; } catch { return false; }
    };
    function applyMotion() {
        try { document.documentElement.toggleAttribute('data-wb-still', storage?.getItem(motionKey) === '1'); } catch {}
    }
    function setMotion(on) {
        try {
            if (on) storage.removeItem(motionKey);
            else storage.setItem(motionKey, '1');
            applyMotion();
            return true;
        } catch { return false; }
    }

    const pages = {
        'home-screen': '主屏幕', 'world-book-screen': '世界书书架', 'world-book-detail-screen': '世界书详情',
        'world-book-reader-screen': '阅读全文', 'edit-world-book-screen': '编辑条目',
        'appearance-settings-screen': '外观设置', 'chat-room-screen': '聊天室', 'chat-list-screen': '聊天列表',
        'chat-settings-screen': '聊天设置', 'group-settings-screen': '群聊设置', 'moments-screen': '动态',
        'customize-screen': '主屏幕自定义', 'forum-screen': '论坛', 'storage-analysis-screen': '存储分析',
        'magic-room-screen': '魔法屋', 'api-settings-screen': '接口设置', 'tutorial-screen': '教程',
        'contacts-screen': '联系人', 'music-screen': '音乐', 'more-screen': '更多', 'read-together-app': '一起读',
        'wallpaper-screen': '壁纸', 'theater-screen': '小剧场', 'diary-screen': '日记本'
    };
    const actions = {
        'load-more-btn': '加载更早的消息', 'load-newer-btn': '加载更新的消息', 'get-reply-btn': '请求回复',
        'send-message-btn': '发送消息', 'regenerate-btn': '重新生成回复', 'chat-settings-btn': '打开聊天设置',
        'wb-detail-back': '返回书架或退出多选', 'wb-reader-back': '返回条目列表', 'wb-batch-mode': '切换批量管理',
        'wb-batch-all': '全选当前结果', 'wb-batch-export': '批量导出', 'wb-batch-confirm': '确认批量操作',
        'wb-detail-select-btn': '多选条目', 'world-book-detail-select-all-btn': '全选条目',
        'wb-method-import-btn': '选择导入文件', 'wb-dialog-confirm': '确认世界书操作',
        'wb-manage-book-btn': '管理整本', 'export-world-book-btn': '导出世界书', 'add-world-book-btn': '新建或导入'
    };
    const bookControls = {
        openBook: '点击书籍', toggleWbGroup: '展开或折叠分组', drawWbGroup: '随机查看',
        toggleWbBook: '切换整本启用', toggleEntry: '切换条目启用', editEntry: '编辑条目',
        wbFilter: '筛选条目', wbPickGroup: '选择分组', wbPick: '选择书籍', readEntry: '打开全文'
    };
    function pageName() {
        const id = document.querySelector('.screen.active')?.id;
        return !id ? '页面启动或切换中' : Object.hasOwn(pages, id) ? pages[id] :
            (/^[a-z-]{1,44}-(screen|app)$/.test(id) ? id : '其他页面');
    }
    function snapshot() {
        const byId = id => document.getElementById(id);
        const shelf = byId('world-book-screen');
        const detail = byId('world-book-detail-screen');
        const area = byId('message-area');
        const active = document.querySelector('.screen.active');
        const scroll = active === detail && matchMedia('(max-width: 780px)').matches
            ? detail?.querySelector('.codex-body') : active?.id === 'chat-room-screen' ? area : active?.querySelector('.content');
        return {
            page: pageName(), background: document.hidden, online: navigator.onLine,
            images: document.images.length, cards: shelf?.querySelectorAll('.card-slot').length || 0,
            windows: document.querySelectorAll('dialog[open], .modal-overlay.visible').length,
            entries: byId('world-book-detail-list-container')?.childElementCount || 0,
            messages: area?.childElementCount || 0, scroll: Math.round(scroll?.scrollTop || 0),
            motion: !document.documentElement.hasAttribute('data-wb-still') && !matchMedia('(prefers-reduced-motion: reduce)').matches
        };
    }
    function runs() {
        if (!storage) return [];
        try {
            const records = [];
            for (let i = 0; i < storage.length; i++) {
                const key = storage.key(i);
                if (!key?.startsWith(historyKey)) continue;
                try {
                    const value = JSON.parse(storage.getItem(key));
                    if (value && key === historyKey + value.id && Number.isFinite(value.start) && Number.isFinite(value.last) &&
                        value.state && Array.isArray(value.events) && Array.isArray(value.errors) &&
                        (!value.pending || Array.isArray(value.pending))) records.push(value);
                } catch {}
            }
            return records.sort((a, b) => b.last - a.last);
        } catch { return []; }
    }
    function cleanUp() {
        clearInterval(timer);
        screens?.disconnect();
        tasks?.disconnect();
        for (const off of unbind.splice(0)) off();
        run = null;
    }
    function statusChanged() { window.dispatchEvent(new Event('ovo-crash-watch-change')); }
    function persist() {
        if (!run) return;
        if (!optedIn()) { cleanUp(); return; }
        try {
            storage.setItem(historyKey + run.id, JSON.stringify(run));
        } catch {
            // Stop even if the storage quota is exhausted. Never evict application data.
            failed = true;
            cleanUp();
            try { storage.removeItem(flag); } catch {}
            statusChanged();
        }
    }
    function note(action, detail = '', error = false) {
        if (!run) return;
        const time = Date.now();
        // A failing animation can emit the same error every frame. Keep the first and a count.
        const previous = run.events[run.events.length - 1];
        if (error && previous && previous === run.errors[run.errors.length - 1] &&
            previous.action === action && previous.detail.startsWith(detail + ' · 报错时') &&
            previous.page === pageName() && time - previous.time < 1000) {
            run.failures++;
            previous.repeat = (previous.repeat || 1) + 1;
            run.last = time;
            if (previous.repeat === 2 || previous.repeat % 20 === 0) persist();
            return;
        }
        const state = snapshot();
        const item = { time, page: state.page, action, detail };
        if (error) {
            item.detail += ' · 报错时有 ' + state.cards + ' 张书卡、' + state.entries + ' 条条目、' +
                state.images + ' 张图片、' + state.messages + ' 个聊天区元素、' + state.windows + ' 个弹窗';
            run.failures++;
            run.errors.push(item);
            if (run.errors.length > 8) run.errors.shift();
        }
        run.events.push(item);
        if (run.events.length > MAX_EVENTS) run.events.shift();
        run.last = time;
        run.state = state;
        persist();
    }

    // Extract only code coordinates in this web app. Stack strings may include tokens, prompts and URLs.
    function sourceLocation(url, line, col) {
        if (!url) return '';
        try {
            const href = new URL(url, document.baseURI);
            const root = new URL('.', location.href);
            const path = href.pathname.slice(root.pathname.length);
            if (href.origin !== root.origin || !href.pathname.startsWith(root.pathname) ||
                !/^(?:js\/[a-zA-Z0-9_./-]+\.m?js|index\.html|)$/.test(path)) return '';
            return (path || 'index.html') + (Number(line) > 0 ? ':' + Number(line) + ':' + (Number(col) || 0) : '');
        } catch { return ''; }
    }
    const diagnoses = [
        [/quotaexceeded|quota has been exceeded/i, '本地存储空间或配额不足'],
        [/out of memory|allocation failed|array buffer allocation/i, '网页申请内存失败'],
        [/maximum call stack|too much recursion/i, '程序调用超过允许层数'],
        [/invalid string length/i, '字符串长度超限'],
        [/invalid array length/i, '数组长度无效'],
        [/cannot (?:read|set).*?(?:undefined|null)|(?:undefined|null) is not an object/i, '访问了不存在的对象'],
        [/is not a function/i, '调用的对象不是函数'],
        [/is not defined|can't find variable/i, '程序使用了未定义的变量'],
        [/unexpected token|json parse|unexpected end of json/i, '数据或代码解析失败'],
        [/failed to fetch|load failed|networkerror/i, '请求加载失败'],
        [/transactioninactive|transaction is inactive/i, '本地数据库操作已失效'],
        [/aborterror/i, '操作中止'],
        [/datacloneerror/i, '数据不能复制到存储或其他线程'],
        [/notallowederror/i, '操作未获授权'],
        [/securityerror/i, '浏览器安全限制阻止了操作'],
        [/invalidstateerror/i, '当前状态下无法执行操作'],
        [/timeoutError/i, '操作超时'],
        [/script error\.?$/i, '浏览器隐藏了外部脚本的错误细节']
    ];
    function fault(error, source = '网页程序', event) {
        if (!run) return;
        try {
            const name = String(error?.name || '').slice(0, 50);
            const type = /^(?:(?:Type|Range|Syntax|Reference|Eval|URI|QuotaExceeded|Security|InvalidState|NotAllowed|DataClone|NotFound|Abort|Network|TransactionInactive|Constraint|Data|Unknown|Version|Timeout)?Error|DOMException)$/.test(name) ? name : '异常';
            const text = type + ' ' + String(event?.message || error?.message || (typeof error === 'string' ? error : '')).slice(0, 600);
            const desc = diagnoses.find(([pattern]) => pattern.test(text))?.[1] || '原始错误文字已隐藏';
            const lines = new Set();
            const first = sourceLocation(event?.filename, event?.lineno, event?.colno);
            if (first) lines.add(first);
            for (const match of String(error?.stack || '').slice(0, 5000).matchAll(/((?:https?|file):\/\/[^\s()@]+?):(\d+):(\d+)/g)) {
                const frame = sourceLocation(match[1], match[2], match[3]);
                if (frame) lines.add(frame);
                if (lines.size >= 5) break;
            }
            if (!lines.size && error?.sourceURL) {
                const frame = sourceLocation(error.sourceURL, error.line, error.column);
                if (frame) lines.add(frame);
            }
            note(source + '报错', [type, desc, ...lines].join(' · '), true);
        } catch { note('捕获异常', '浏览器未提供可读取的位置', true); }
    }

    const metricNames = {
        total: '总数', shown: '已显示', motion: '动效', groups: '分组', entries: '条目',
        matches: '符合条件', books: '书籍', chars: '正文字数', expanded: '已展开', count: '数量'
    };
    function metrics(values) {
        return Object.entries(values || {}).filter(([k,v]) => Object.hasOwn(metricNames, k) &&
            (typeof v === 'boolean' || Number.isFinite(v))).map(([k,v]) =>
            metricNames[k] + ' ' + (typeof v === 'boolean' ? v ? '开' : '关' : v)).join(' · ');
    }
    function begin(action, values) {
        if (!run) return;
        const current = run;
        const start = performance.now();
        const step = { action, time: Date.now(), detail: metrics(values) };
        current.pending.push(step);
        if (current.pending.length > 6) current.pending.shift();
        note('开始' + action, step.detail);
        return result => {
            if (run !== current) return;
            current.pending = current.pending.filter(item => item !== step);
            note('完成' + action, [metrics(result), Math.round(performance.now() - start) + ' 毫秒'].filter(Boolean).join(' · '));
        };
    }
    function listen(target, type, callback, capture = false) {
        target.addEventListener(type, callback, capture);
        unbind.push(() => target.removeEventListener(type, callback, capture));
    }
    function environment() {
        const ua = navigator.userAgent;
        const ios = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/)?.[1]?.replaceAll('_', '.');
        const engine = ua.match(/AppleWebKit\/([\d.]+)/)?.[1];
        const browser = ua.match(/(CriOS|EdgiOS|FxiOS|Version|Chrome)\/([\d.]+)/);
        return [
            ios ? '苹果系统 ' + ios : /Android/.test(ua) ? '安卓' : '其他或未提供系统版本',
            engine && '网页引擎 ' + engine, browser && (browser[1] === 'Version' ? '浏览器' : browser[1]) + ' ' + browser[2],
            (navigator.standalone || matchMedia('(display-mode: standalone)').matches) ? '桌面入口' : '浏览器入口',
            innerWidth + ' × ' + innerHeight, '像素比 ' + devicePixelRatio
        ].filter(Boolean).join(' · ');
    }
    function start(manual = false) {
        if (run || !optedIn()) return;
        failed = false;
        const now = Date.now();
        const nav = performance.getEntriesByType?.('navigation')?.[0]?.type;
        const source = manual ? '手动开始观察' : nav === 'reload' ? '重新加载网页' : nav === 'back_forward' ? '通过前进或返回打开' : '打开网页';
        const id = now + '-' + Math.random().toString(36).slice(2, 10);
        run = { id, start: now, last: now, source, env: environment(), events: [], errors: [], pending: [], failures: 0, end: '', state: {} };
        try {
            for (const old of runs().slice(MAX_RUNS - 1)) storage.removeItem(historyKey + old.id);
        } catch {}
        note(source);
        if (!run) return;
        const current = run;
        listen(window, 'error', event => {
            if (event.target === window) return fault(event.error, '网页程序', event);
            const tag = event.target?.tagName;
            if (tag === 'SCRIPT' || tag === 'LINK') {
                const file = sourceLocation(event.target.src || event.target.href);
                note('资源加载失败', file || (tag === 'SCRIPT' ? '外部脚本' : '页面资源'), true);
            } else if (tag === 'IMG' && event.target.closest('.screen.active') && run.imageErrors !== 10) {
                run.imageErrors = (run.imageErrors || 0) + 1;
                note('图片加载失败', '第 ' + run.imageErrors + ' 次，仅保留前 10 次');
            }
        }, true);
        listen(window, 'unhandledrejection', e => fault(e.reason, '异步操作'));
        listen(window, 'ovo-storage-save-health', e => {
            if (e.detail?.failed) note('本地数据保存失败', '网页报告存在未保存的数据', true);
        });
        listen(window, 'offline', () => note('浏览器报告离线'));
        listen(window, 'online', () => note('浏览器报告联网'));
        listen(document, 'visibilitychange', () => {
            lastBeat = performance.now();
            note(document.hidden ? '转入后台' : '回到前台');
        });
        listen(window, 'pagehide', event => {
            run.end = event.persisted ? '浏览器暂存了页面' : '收到页面离开信号';
            note(run.end);
        });
        listen(window, 'pageshow', event => {
            run.end = '';
            lastBeat = performance.now();
            note(event.persisted ? '从暂存页面恢复' : '页面已显示');
        });
        listen(document, 'click', event => {
            const control = event.target?.closest?.('button,a,[role="button"],.app-icon');
            if (!control || control.closest('[data-crash-panel]')) return;
            if (Object.hasOwn(actions, control.id)) return note(actions[control.id]);
            for (const key of Object.keys(bookControls)) if (Object.hasOwn(control.dataset, key)) return note(bookControls[key]);
            if (Object.hasOwn(pages, control.dataset.target)) return note('前往' + pages[control.dataset.target]);
            if (control.classList.contains('back-btn')) note('点击返回');
        }, true);
        const watchScreens = () => {
            if (run !== current) return;
            let last = pageName();
            if (typeof appVersion === 'string' && /^[0-9.]{1,18}$/.test(appVersion)) {
                const revision = typeof updateLog === 'undefined' ? '' : updateLog[0]?.revision;
                current.env += ' · 小手机版本 ' + appVersion + (/^[0-9.-]{1,24}$/.test(revision) ? '（' + revision + '）' : '');
            }
            note(manual ? '开始记录页面状态' : '网页结构已加载', manual ? '' : '打开后 ' + Math.round(performance.now()) + ' 毫秒');
            screens = new MutationObserver(() => {
                if (run !== current) return;
                const next = pageName();
                if (last !== next) { last = next; note('切换页面'); }
            });
            for (const el of document.querySelectorAll('.screen')) screens.observe(el, { attributes: true, attributeFilter: ['class'] });
        };
        if (document.readyState === 'loading') listen(document, 'DOMContentLoaded', watchScreens);
        else watchScreens();
        if (window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
            try {
                tasks = new PerformanceObserver(list => {
                    if (run !== current || document.hidden) return;
                    const longest = Math.max(...list.getEntries().map(item => item.duration));
                    if (longest >= 500) note('检测到主线程长任务', Math.round(longest) + ' 毫秒');
                });
                tasks.observe({ entryTypes: ['longtask'] });
            } catch {}
        }
        lastBeat = performance.now();
        timer = setInterval(() => {
            if (!run || document.hidden || run.end) return;
            const elapsed = performance.now() - lastBeat;
            lastBeat = performance.now();
            if (elapsed > 12000) note('前台计时出现间隔', Math.round(elapsed / 1000) + ' 秒，无法据此判定卡死');
            else {
                run.last = Date.now();
                run.state = snapshot();
                persist();
            }
        }, 10000);
    }

    function setEnabled(enabled) {
        if (!enabled) {
            if (run) { run.end = '手动停止观察'; note(run.end); }
            cleanUp();
        }
        try {
            if (enabled) storage.setItem(flag, 'yes');
            else storage.removeItem(flag);
            if (enabled) start(true);
            else failed = false;
            return !!run === enabled;
        } catch { failed = true; cleanUp(); return false; }
    }
    applyMotion();
    window.addEventListener('storage', event => {
        if (event.key === motionKey || event.key == null) { applyMotion(); statusChanged(); }
        if (event.key !== flag && event.key != null) return;
        if (optedIn()) start(true);
        else cleanUp();
        statusChanged();
    });

    // An Apple report may start with one metadata line followed by the payload.
    // A WebContent process can belong to a different tab. Never infer a site from the timestamp.
    const reasons = {
        'per-process-limit': '单个进程超过系统给它的内存限额',
        'vm-pageshortage': '系统可用内存页不足',
        'vm-thrashing': '系统频繁调换内存页',
        'highwater': '超过系统设定的内存高水位',
        'vnode-limit': '系统用于管理打开文件的资源达到上限',
        'fc-thrashing': '系统文件缓存频繁换入换出',
        'jettisoned': '系统回收了该进程，具体条件未列出'
    };
    const exceptions = {
        EXC_BAD_ACCESS: '程序访问了无效或无权访问的内存地址',
        EXC_CRASH: '进程收到终止信号',
        EXC_BREAKPOINT: '程序触发断点或陷阱',
        EXC_BAD_INSTRUCTION: '执行了无效指令',
        EXC_ARITHMETIC: '执行算术运算时发生异常',
        EXC_RESOURCE: '触发了系统的资源限制'
    };
    const processName = value => {
        const name = typeof value === 'string' ? value : '';
        if (/^(?:com\.apple\.)?WebKit\.(WebContent|GPU|Networking)(?:\.(?:CaptivePortal|Extension|Development|EnhancedSecurity))?$/.test(name)) return name;
        if (/^(?:com\.apple\.)?(?:MobileSafari|Safari|SafariViewService|WebApp|WebContent)$/.test(name)) return name;
        return '';
    };
    function reportTime(raw) {
        if (typeof raw !== 'string' || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?\s*(?:Z|[+-]\d\d:?\d\d)$/.test(raw)) return null;
        const ms = Date.parse(raw.replace(/^(\d{4}-\d\d-\d\d) /, '$1T').replace(/\s+([+-]|Z)/, '$1')
            .replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
        return Number.isFinite(ms) ? ms : null;
    }
    function parseReport(input) {
        let header = {}, data;
        const text = input.trim();
        try { data = JSON.parse(text); }
        catch {
            const split = text.indexOf('\n');
            if (split <= 0) throw Error();
            header = JSON.parse(text.slice(0, split));
            data = JSON.parse(text.slice(split + 1));
        }
        if (!data || typeof data !== 'object') throw Error();
        const time = reportTime(data.captureTime) ?? reportTime(data.date) ?? reportTime(header?.timestamp) ?? reportTime(data.timestamp);
        const findings = [];
        if (Array.isArray(data.processes)) {
            for (const p of data.processes) {
                const name = processName(p?.name);
                if (!name || typeof p.reason !== 'string' || !p.reason) continue;
                const reason = Object.hasOwn(reasons, p.reason) ? reasons[p.reason] + '（' + p.reason + '）' :
                    '报告中的终止原因暂不能解释' + (/^[a-z]+(?:-[a-z]+){1,5}$/.test(p.reason) && p.reason.length < 48 ? '（' + p.reason + '）' : '');
                const page = data.memoryStatus?.pageSize;
                const size = Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(p.rpages) && p.rpages > 0
                    ? '，当时占用约 ' + (page * p.rpages / 1048576).toFixed(1) + ' 兆字节' : '';
                findings.push(name + ' 被系统终止。' + reason + size);
                if (findings.length >= 6) break;
            }
            if (!findings.length) findings.push('报告未列出被系统终止的苹果网页相关进程，无法确认这次白屏原因。');
        } else if (data.procName && (data.exception || data.termination)) {
            const name = processName(data.procName);
            if (!name) findings.push('报告属于其他程序，无法用它判断本次网页中断。');
            else {
                const { type, signal } = data.exception || {};
                const { namespace, code } = data.termination || {};
                const facts = [];
                if (typeof type === 'string' && Object.hasOwn(exceptions, type)) facts.push(exceptions[type] + '（' + type + '）');
                if (typeof signal === 'string' && /^SIG(?:ABRT|KILL|SEGV|BUS|ILL|TRAP|TERM|FPE|STOP|XCPU|PIPE)$/.test(signal)) facts.push('信号 ' + signal);
                if (typeof namespace === 'string' && /^(?:SIGNAL|FRONTBOARD|RUNNINGBOARD|WATCHDOG|SPRINGBOARD|CODESIGNING|DYLD|JETSAM|WEBKIT)$/.test(namespace)) {
                    const n = Number.isSafeInteger(code) ? code : typeof code === 'string' && /^(0x[a-f\d]{1,10}|\d{1,12})$/i.test(code) ? Number(code) : null;
                    facts.push('系统终止类别 ' + namespace + (n == null ? '' : '，代码 0x' + n.toString(16)));
                    if (n === 0x8badf00d) facts.push('程序未在系统要求的时限内响应');
                }
                findings.push(name + ' 的系统报告记录了' + (facts.join(' · ') || '异常，具体原因未能识别'));
            }
        } else throw Error();
        return { time, findings };
    }

    function stamp(time) {
        const d = new Date(time);
        const pad = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
            pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }
    function reportSummary(report, record) {
        if (!report) return '';
        const { time, findings } = report;
        const lines = ['苹果系统报告 · ' + (time ? stamp(time) : '未读到带时区的时间'), ...findings];
        if (time && record) {
            const delta = Math.round((time - record.last) / 1000);
            lines.push('报告时间与所选记录最后一次保存相差 ' + Math.abs(delta) + ' 秒' +
                (delta < 0 ? '（报告较早）' : delta > 0 ? '（报告较晚）' : '') + '。');
            if (time < record.start) lines.push('报告早于这次观察，请核对日期或选择另一条记录。');
        }
        lines.push('系统报告只能说明相关进程的情况。时间接近也无法证明属于这个网页或某个操作。');
        return lines.join('\n');
    }
    const eventLine = e => stamp(e.time).slice(11) + '.' + String(e.time % 1000).padStart(3, '0') + ' · ' + e.page + ' · ' +
        e.action + (e.repeat ? '（1 秒内共 ' + e.repeat + ' 次）' : '') + (e.detail ? '  ' + e.detail : '');
    function describe(record) {
        if (!record) return { title: '尚无观察记录', detail: '打开开关后再操作，重新进入这里可查看保存在这台设备上的记录。', events: '' };
        const { start, last, state, failures, errors, events, end, env, source } = record;
        const active = record.id === run?.id;
        const title = active ? '正在观察' : end || (state.background ? '最后记录在后台' : '未收到离开信号');
        const lines = [
            source + ' · ' + stamp(start) + ' 至 ' + stamp(last) + '（共 ' + Math.max(0, Math.round((last - start) / 1000)) + ' 秒）',
            env,
            '最后位置 · ' + state.page + ' · ' + (state.background ? '后台' : '前台') + ' · ' + (state.online ? '设备联网' : '设备离线') + ' · 滚动 ' + state.scroll + ' 像素',
            '页面中有书卡 ' + state.cards + ' 张，条目 ' + state.entries + ' 条，聊天区元素 ' + state.messages + ' 个，全页图片 ' + state.images + ' 张，弹窗 ' + (state.windows || 0) + ' 个。世界书动效' + (state.motion ? '开' : '关') + '。'
        ];
        const recent = [...events].reverse().find(e => !['转入后台','回到前台','收到页面离开信号','浏览器暂存了页面','切换页面'].includes(e.action));
        if (recent) lines.push('最近一项记录 · ' + eventLine(recent));
        if (record.pending?.length) {
            lines.push('下列操作只记录到开始，未记录到完成。单凭这一点无法判定原因。');
            for (const step of record.pending) lines.push(stamp(step.time) + ' · ' + step.action + ' ' + step.detail);
        }
        if (!active && !end) lines.push('中断原因未知。页面可能仍在其他标签中，关闭、切换后台或系统终止也可能没有离开信号。');
        if (failures) lines.push('已确认网页出现 ' + failures + ' 次异常。报错与白屏的因果关系尚未确认。', ...errors.map(eventLine));
        else lines.push('未捕获网页报错。网页被系统直接关闭时可能来不及记录。');
        return { title, detail: lines.join('\n'), events: events.map(eventLine).join('\n') };
    }
    window.OvoCrashWatch = {
        begin, fault, setEnabled, runs, describe, stamp, parseReport, reportSummary, setMotion,
        get enabled() { return !!run; },
        get failed() { return failed; },
        get activeId() { return run?.id; }
    };
    if (optedIn()) start();
})();
