// Only include characters whose rendered lines have actually entered the viewport.
export function excerpt(page, viewport) {
    const bounds = viewport.getBoundingClientRect();
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let start = 0, slice = '', found = false, cursor = 0;
    for (let node; (node = walker.nextNode());) {
        const len = node.length;
        if (!len) continue;
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.height && box.top >= bounds.bottom) break;
        if (box.height && box.bottom > bounds.top) {
            const limit = (y, edge) => {
                let left = 0, right = len;
                while (left < right) {
                    const mid = (left + right) >> 1;
                    range.setStart(node, mid);
                    range.setEnd(node, mid + 1);
                    if (range.getBoundingClientRect()[edge] <= y) left = mid + 1;
                    else right = mid;
                }
                return left;
            };
            const a = box.top < bounds.top ? limit(bounds.top, 'bottom') : 0;
            const b = box.bottom > bounds.bottom ? limit(bounds.bottom, 'bottom') : len;
            if (b > a) {
                if (!found) start = cursor + a;
                found = true;
                slice += node.data.slice(a, b);
            }
        }
        cursor += len;
    }
    return { start: start + Math.max(0, slice.length - 1600), text: slice.slice(-1600) };
}

export function markPage(page, notes, index, open, avatar) {
    page.querySelectorAll('mark.co-line').forEach(mark => mark.replaceWith(...mark.childNodes));
    page.normalize();
    const text = page.textContent;
    const entries = notes.filter(n => n.index === index && n.quote && text.startsWith(n.quote, n.start));
    if (!entries.length) return;
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    const slices = [];
    let offset = 0;
    for (let node; (node = walker.nextNode());) {
        const end = offset + node.length;
        const hits = entries.filter(n => n.start < end && n.start + n.quote.length > offset);
        if (hits.length) slices.push({ node, offset, end, hits });
        offset = end;
    }
    for (const { node, offset, end, hits } of slices) {
        const points = new Set([offset, end]);
        for (const n of hits) {
            points.add(Math.max(offset, n.start));
            points.add(Math.min(end, n.start + n.quote.length));
        }
        const fragment = document.createDocumentFragment();
        let at = offset;
        for (const to of [...points].sort((a,b) => a - b)) {
            if (to === at) continue;
            const value = node.data.slice(at - offset, to - offset);
            const note = hits.findLast(n => n.start <= at && n.start + n.quote.length >= to);
            if (!note) fragment.append(value);
            else {
                const mark = document.createElement('mark');
                mark.className = 'co-line';
                mark.tabIndex = 0;
                mark.setAttribute('role', 'button');
                mark.textContent = value;
                if (note.author === 'assistant' && to === note.start + note.quote.length) {
                    mark.classList.add('co-annotated');
                    if (avatar) mark.style.setProperty('--co-note-avatar', 'url(' + JSON.stringify(avatar) + ')');
                }
                mark.onclick = event => { event.stopPropagation(); if (getSelection().isCollapsed) open(note, mark); };
                mark.onkeydown = e => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); open(note, mark); } };
                fragment.append(mark);
            }
            at = to;
        }
        node.replaceWith(fragment);
    }
}

const trimmed = (s, n) => String(s || '').trim().slice(0, n);
function sharedContext(c) {
    if (c.memoryMode === 'table' && typeof getMemoryTableContextBlock === 'function') return getMemoryTableContextBlock(c);
    if (c.memoryMode === 'vector' && typeof getVectorMemoryContextBlock === 'function') return getVectorMemoryContextBlock(c);
    return (c.memoryJournals || []).filter(m => m.isFavorited).map(m => m.title + '\n' + m.content).join('\n');
}
export async function interact(c, pair, kind, current, signal, focus) {
    const config = getApiConfigForFeature('chat', db.apiSettings, { character: c });
    if (!isApiConfigReady(config)) throw new Error('请先配置这个角色的聊天服务。');
    const prompts = window.OvoReadingPrompts;
    const prefs = c.coReading || {};
    const auto = kind === 'auto';
    const talk = !auto || prefs.talk;
    const notes = auto && prefs.note;
    const format = [
        '【本次输出格式】只返回一个 JSON 对象。',
        talk ? '用 message 字段写' + (kind === 'end' ? '这次共读的简短读后感。' : '聊天回复。') : '',
        notes ? '批注放在 note 字段，格式为 {"quote":"当前片段中连续的原文","text":"批注"}。' : '',
        auto ? '没有想说或想批注的内容就返回 {}。' : '',
        c.bilingualModeEnabled ? '保留双语聊天习惯，使用' + (c.bilingualLanguage || '人设中的语言') + '并附上中文翻译。' : ''
    ].filter(Boolean).join('\n');
    const system = [
        '姓名：' + (c.realName || c.name || '') + '\n人物设定：' + trimmed(c.persona, 12000),
        'user 对应的身份姓名：' + (c.myName || '') + '\n身份设定：' + trimmed(c.myPersona, 4000),
        trimmed(sharedContext(c), 2400),
        prompts.text(c, 'read'), auto && talk && prompts.text(c, 'talk'),
        notes && prompts.text(c, 'note'), prefs.extra, format
    ].filter(Boolean).join('\n\n');
    const context = {
        书名: pair.title, 章节: pair.chapter, 当前片段: current.text,
        共同读过的片段: (pair.snippets || []).filter(s => s.text !== current.text).slice(-3).map(s => [s.chapter, s.text.slice(-420)]),
        近期批注: pair.notes.filter(n => n.text).slice(-4).map(n => [n.quote.slice(0, 150), n.text.slice(0, 200)]),
        当前讨论的批注: focus ? { 原文: focus.quote.slice(0,1600), 批注: focus.text, 回复: focus.replies.slice(-5) } : undefined,
        近期讨论: pair.messages.slice(-12).map(m => m === pair.messages.at(-1)
            ? [m.role, m.quote?.slice(0, 1600), m.text] : [m.role, m.quote?.slice(0, 500), m.text.slice(0, 600)])
    };
    const task = { auto: '阅读中的主动互动', chat: '回复最新消息', note: '回复当前批注', end: '写一条读后感' }[kind];
    const body = { model: config.model, temperature: 0.7, messages: [
        { role: 'system', content: system }, { role: 'user', content: JSON.stringify(context) + '\n' + task }
    ] };
    const raw = await fetchAiResponse(config, body, getApiConfigHeaders(config), getApiConfigEndpoint(config), false,
        { signal }, { path: '一起读 › ' + task, chat: c });
    const value = String(raw ?? '').replace(/<think(?:ing)?>[\s\S]*?(?:<\/think(?:ing)?>|$)/gi, '')
        .trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '');
    let data;
    try { data = JSON.parse(value); }
    catch { data = auto || /^[{[]/.test(value) ? {} : { message: value }; }
    const message = talk && typeof data?.message === 'string' ? trimmed(data.message, 4000) : '';
    if (!auto && !message) throw new Error('没有收到回复，可以重试。');
    const quote = data?.note?.quote;
    const at = notes && typeof quote === 'string' && quote.trim() && quote.length <= 800 ? current.text.indexOf(quote) : -1;
    const note = at >= 0 && typeof data.note.text === 'string' && data.note.text.trim()
        ? { start: current.start + at, quote, text: trimmed(data.note.text, 1000), author: 'assistant', replies: [] } : null;
    return { message, note };
}
