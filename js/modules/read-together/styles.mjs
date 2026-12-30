import { readStyles, saveStyles } from './library.mjs';

const palettes = {
    奶油白: ['#fffaf0', '#403731', '#efe8dc', '#946642'],
    羊皮纸: ['#f2dfb7', '#4a3422', '#d7bf94', '#7a4928'],
    浅粉: ['#fff1f4', '#532e41', '#f4dce6', '#ae4a76'],
    护眼绿: ['#e5f0dc', '#344338', '#cbdcc7', '#436a56'],
    深夜黑: ['#201f24', '#dedce2', '#151418', '#d3b497']
};
const fonts = { 宋体: '"Songti SC",SimSun,serif', 黑体: '"Microsoft YaHei",sans-serif', 楷体: 'KaiTi,STKaiti,serif', 系统字体: 'system-ui,sans-serif' };
const fields = [
    ['阅读纸张'],
    ['paper','纸张颜色','#fffaf0'], ['ink','文字','#403731'], ['desk','背景','#efe8dc'],
    ['opacity','纸张不透明度',100,20,100,1,'%'], ['radius','圆角',8,0,36,1,'px'], ['shadow','阴影',12,0,45,1,'%'],
    ['font','字体',Object.keys(fonts)], ['size','字号',17,12,36,1,'px'],
    ['height','行距',1.9,1.1,3,.1,''], ['gap','段距',.9,0,3,.1,'em'], ['indent','首行缩进',0,0,4,1,'em'],
    ['margin','左右边距',20,6,64,1,'px'],
    ['书架与工具栏'],
    ['layout','排列',['自动','两列','三列','列表']], ['cover','封面大小',158,64,210,2,'px'],
    ['plank','书架样式',['木架','简洁']], ['bar','工具栏','#fffaf0'], ['accent','按钮和图标','#946642'],
    ['progress','阅读进度','#bc8651'], ['button','按钮圆角',18,0,30,1,'px'],
    ['陪读与批注'],
    ['face','悬浮头像',50,32,74,2,'px'], ['frame','头像框','#ffffff'], ['side','默认位置',['右侧','左侧']],
    ['bubble','聊天气泡','#fff7e8'], ['text','气泡文字','#403731'], ['alpha','气泡不透明度',100,40,100,1,'%'],
    ['round','气泡圆角',16,0,30,1,'px'], ['chat','聊天背景','#f5efe4'],
    ['line','划线','#cd9160'], ['sticky','便利贴','#f6e8bb'], ['noteSize','批注字号',16,12,28,1,'px'],
    ['noteFont','批注字体',Object.keys(fonts)], ['invite','邀请卡','#eee1cd'], ['end','纪念卡','#f3e7d5']
];
function clean(source) {
    const result = {};
    for (const [key, , initial, min, max] of fields) {
        const value = source?.[key];
        if (value == null || initial == null) continue;
        if (Array.isArray(initial) ? initial.includes(value) : min == null ? typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
            : Number.isFinite(value) && value >= min && value <= max) result[key] = value;
    }
    for (const key of ['wall', 'shelf']) {
        const value = source?.[key];
        if (typeof value === 'string' && value.length < 6e6 && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)) result[key] = value;
    }
    if (typeof source?.css === 'string') result.css = source.css.slice(0, 24000);
    return result;
}
// Parse before scoping every selector, including comma lists. No imports, remote assets or nested rules.
function cssFor(text, scope) {
    if (!text?.trim()) return '';
    if (/@|\\|(?:url|image|image-set|src|attr|var|element|paint)\s*\(/i.test(text.replace(/\/\*[\s\S]*?\*\//g, '')))
        throw new Error('只支持本地外观样式。背景图请用图片按钮添加。');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    const out = [];
    for (const rule of sheet.cssRules) {
        if (rule.type !== CSSRule.STYLE_RULE || rule.cssRules?.length) throw new Error('请使用普通样式，例如 .reading-paper { color: #644; }');
        const declarations = [];
        for (const key of rule.style) {
            if (!/^(?:color|background(?:-[a-z-]+)?|box-shadow|text-shadow|font(?:-[a-z-]+)?|line-height|letter-spacing|word-spacing|text-(?:align|indent|decoration(?:-[a-z-]+)?)|border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|opacity|gap|filter|accent-color)$/.test(key))
                throw new Error('不支持 ' + key + '，请使用文字、颜色、间距、边框等外观属性。');
            declarations.push(key + ':' + rule.style.getPropertyValue(key) + ' !important');
        }
        if (!declarations.length) throw new Error('请检查样式属性和值。');
        const selector = ':is(' + rule.selectorText + ')';
        out.push(scope + selector + ',' + scope + ' ' + selector + '{' + declarations.join(';') + '}');
    }
    if (!out.length) throw new Error('没有读到有效的样式。');
    return out.join('\n');
}
export function setupStyles(api, character) {
    const { get, el, button, choiceControl, reader, showDialog, report } = api;
    const sheet = el('style');
    sheet.id = 'reading-custom-css';
    document.head.append(sheet);
    const shelf = get('read-together-app');
    const state = { all: {}, byId: {}, presets: [] };
    const lookup = id => id && Object.hasOwn(state.byId, id) ? state.byId[id] : state.all;
    function paint(root, values) {
        for (const [key, , initial, , , , unit] of fields) {
            if (initial == null) continue;
            let value = values[key];
            if (key === 'font' || key === 'noteFont') value = fonts[value];
            if (value != null) root.style.setProperty('--co-' + key, value + (unit || ''));
            else root.style.removeProperty('--co-' + key);
        }
        if (root === reader || root === shelf || root.classList.contains('co-preview')) {
            const key = root === shelf ? 'shelf' : 'wall';
            root.style.setProperty('--co-' + key, values[key] ? 'url("' + values[key] + '")' : 'none');
        }
        for (const key of ['layout','plank','side']) root.dataset[key] = values[key] || '';
    }
    const decorate = (root, id = character()?.id) => paint(root, lookup(id));
    window.OvoCoRead.styleCard = (id, root) => {
        root.dataset.readingOwner = id;
        paint(root, lookup(id));
    };
    function apply(preview) {
        const common = preview || state.all, personal = preview || lookup(character()?.id);
        paint(shelf, common);
        paint(reader, personal);
        const rules = [cssFor(common.css, '#read-together-app'), cssFor(personal.css, ':is(#reading-reader-screen, .co-dialog)')];
        document.querySelectorAll('.co-card[data-reading-owner]').forEach(card => paint(card, lookup(card.dataset.readingOwner)));
        const personalIds = Object.keys(state.byId);
        const card = id => '.co-card[data-reading-owner="' + CSS.escape(id) + '"]';
        const exceptions = personalIds.length ? ':not(' + personalIds.map(card).join(',') + ')' : '';
        rules.push(cssFor(state.all.css, '.co-card' + exceptions));
        for (const id of personalIds) rules.push(cssFor(lookup(id).css, card(id)));
        sheet.textContent = rules.join('\n');
    }
    const ready = readStyles().then(data => {
        if (data) Object.assign(state, data);
        apply();
    }).catch(() => {});
    async function open(event) {
        const trigger = event.currentTarget;
        await ready;
        const { root, contents } = showDialog('一起读 · 美化室', trigger);
        root.classList.add('co-studio');
        const id = character()?.id;
        const scopes = [['all', '所有角色共用']];
        if (id) scopes.push(['personal', '只用于当前角色']);
        const scope = choiceControl('主题生效范围', scopes, id && state.byId[id] ? 'personal' : 'all', value => {
            if (value === 'all' && state.byId[id]) { draft = clean(state.all); sync(); }
        }).trigger;
        scope.disabled = !id;
        const preview = el('section', 'co-preview');
        const sample = el('div','reading-paper');
        sample.append(el('p', '', '晚风翻动书页，窗边的灯还亮着。'));
        preview.append(sample, el('div','co-message','这段我想再看一遍。'));
        const status = el('div', 'co-error');
        status.setAttribute('role','status');
        const editor = el('div', 'co-editor');
        const actions = el('div','co-actions');
        contents.append(scope, preview, editor, status, actions);
        let draft = structuredClone(lookup(id));
        const controls = [];
        function update() {
            try {
                const css = cssFor(draft.css, '.co-preview');
                apply(draft);
                sheet.textContent += '\n' + css;
                paint(preview, draft);
                status.textContent = '';
                return true;
            } catch (err) { report(err, status); return false; }
        }
        const group = title => {
            const block = el('details');
            block.append(el('summary', '', title));
            editor.append(block);
            return block;
        };
        const swatches = el('div', 'co-swatches');
        editor.append(swatches);
        for (const [label, [paper, ink, desk, accent]] of Object.entries(palettes)) {
            const swatch = button(label, () => {
                Object.assign(draft, { paper, ink, desk, accent, bar: paper, bubble: paper, text: ink, chat: desk,
                    sticky: paper, line: accent, frame: paper, invite: paper, end: paper, progress: accent });
                sync();
            });
            swatch.style.backgroundColor = paper;
            swatch.style.color = ink;
            swatches.append(swatch);
        }
        let block;
        for (const [key, label, initial, min, max, step, unit] of fields) {
            if (!label) { block = group(key); continue; }
            const row = el('label');
            row.append(el('span', '', label));
            if (Array.isArray(initial)) {
                const choice = choiceControl(label, initial.map(v => [v, v]), initial[0], value => {
                    draft[key] = value;
                    update();
                });
                controls.push(() => choice.set(draft[key] ?? initial[0]));
                row.append(choice.trigger);
                block.append(row);
                continue;
            }
            const control = el('input');
            const output = el('output');
            control.setAttribute('aria-label', label);
            if (min == null) control.type = 'color';
            else Object.assign(control, { type: 'range', min, max, step });
            const display = () => { if (min != null) output.value = control.value + unit; };
            controls.push(() => { control.value = draft[key] ?? initial; display(); });
            control.oninput = () => { draft[key] = min != null ? Number(control.value) : control.value; display(); update(); };
            row.append(control, output);
            block.append(row);
        }
        const media = group('自定义背景图');
        for (const [key, label] of [['shelf','书架背景'], ['wall','阅读壁纸']]) {
            const picker = el('input');
            picker.type = 'file';
            picker.accept = 'image/png,image/webp,image/jpeg';
            picker.hidden = true;
            picker.onchange = () => {
                const file = picker.files[0];
                if (!file) return;
                picker.value = '';
                if (file.size > 4 * 1024 * 1024 || !/^image\/(png|webp|jpeg)$/.test(file.type)) {
                    status.textContent = '请选择不超过 4 MB 的图片。'; return;
                }
                const fileReader = new FileReader();
                fileReader.onload = () => { if (root.open) { draft[key] = fileReader.result; update(); } };
                fileReader.readAsDataURL(file);
            };
            media.append(picker, button(label, () => picker.click()), button('移除' + label, () => { delete draft[key]; update(); }));
        }
        const advanced = group('自定义 CSS 样式');
        const code = el('textarea');
        code.rows = 6;
        code.maxLength = 24000;
        code.placeholder = '.reading-paper { color: #634427; }';
        code.setAttribute('aria-label', '自定义 CSS');
        code.oninput = () => { draft.css = code.value; update(); };
        advanced.append(code, el('p','reading-status',
            '仅限一起读。可改文字、颜色、间距、边框和阴影。书架 .reading-grid，封面 .reading-cover，正文 .reading-paper，工具栏 #co-bar，头像 .co-face，聊天 .co-message，划线 .co-line，批注 .co-note-text，邀请卡 .co-card，纪念卡 .co-keepsake。'));
        const manage = group('我的预设与分享');
        const presets = [];
        const presetChoice = choiceControl('已保存的预设', presets, '', value => {
            const preset = state.presets.find(p => p.name === value);
            if (preset) { draft = clean(preset.style); sync(); }
        });
        const list = presetChoice.trigger;
        const name = el('input');
        name.placeholder = '新预设名称';
        name.maxLength = 40;
        const populate = () => {
            presets.length = 0;
            presets.push(['', '选择预设'], ...state.presets.map(p => [p.name, p.name]));
            presetChoice.set('');
            list.disabled = !state.presets.length;
        };
        populate();
        const file = el('input');
        file.type = 'file';
        file.accept = '.ovo-read,.json,.css,.txt';
        file.hidden = true;
        file.onchange = async () => {
            try {
                const f = file.files[0];
                if (!f) return;
                file.value = '';
                if (f.size > 13e6) throw new Error('主题文件过大。');
                const text = await f.text();
                if (!root.open) return;
                if (/\.(css|txt)$/i.test(f.name)) draft.css = text.slice(0, 24000);
                else {
                    const data = JSON.parse(text);
                    if (data.kind !== 'ovo-reading-style' || !data.style) throw new Error('请选择一起读导出的主题。');
                    draft = clean(data.style);
                }
                sync();
            } catch (e) { report(e, status); }
        };
        async function persist(next) {
            try {
                await saveStyles(next);
                Object.assign(state, next);
                return true;
            } catch (error) { report(error, status); return false; }
        }
        manage.append(list, name, button('保存预设', async () => {
            if (!update()) return;
            const key = name.value.trim();
            if (!key || state.presets.some(p => p.name === key)) { status.textContent = '请输入未使用的预设名称。'; return; }
            if (await persist({ ...state, presets: [...state.presets, { name: key, style: clean(draft) }] })) {
                populate();
                presetChoice.set(key);
                name.value = '';
                status.textContent = '已保存预设。';
            }
        }), button('删除预设', event => {
            if (!list.value) return;
            const d = showDialog('删除预设「' + list.value + '」？', event.currentTarget);
            d.contents.append(button('取消', () => d.root.close()), button('删除', async () => {
                const ok = await persist({ ...state, presets: state.presets.filter(p => p.name !== list.value) });
                d.root.close();
                if (ok) populate();
            }));
        }), file, button('导入主题或样式', () => file.click()), button('导出主题', async () => {
            if (!update()) return;
            const data = { kind: 'ovo-reading-style', style: clean(draft) };
            const theme = new File([JSON.stringify(data)], '一起读.ovo-read', { type: 'application/json' });
            const standalone = navigator.standalone || (navigator.maxTouchPoints && matchMedia('(display-mode: standalone)').matches);
            if (!standalone) {
                if (await window.OvoFileDownload.save(theme, theme.name)) status.textContent = '已发起主题下载。';
                return;
            }
            // Use a second native dialog so the fallback stays above the editor on mobile.
            const d = showDialog('导出主题', document.activeElement);
            const url = URL.createObjectURL(theme);
            const text = el('p', 'reading-status', '选择保存方式。');
            const link = el('a','reading-pill','直接下载');
            link.download = theme.name;
            link.href = url;
            d.contents.append(text, link);
            if (navigator.canShare?.({ files:[theme] })) d.contents.append(button('系统分享', async () => {
                try { await navigator.share({ files:[theme] }); d.root.close(); }
                catch (e) { if (e.name !== 'AbortError') report(e, text); }
            }));
            d.root.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url),60000),{once:true});
        }), el('p','reading-status','主题只包含外观、样式代码和背景图。分享前请检查图片与代码中的个人信息。'));
        function sync() {
            code.value = draft.css || '';
            controls.forEach(fn => fn());
            update();
        }
        actions.append(button('恢复默认', () => { draft = {}; sync(); }), button('保存并应用', async () => {
            if (!update()) return;
            const next = { ...state, byId: { ...state.byId } };
            if (scope.value === 'personal') next.byId[id] = clean(draft);
            else { next.all = clean(draft); if (id) delete next.byId[id]; }
            if (await persist(next)) root.close();
        }, true));
        root.addEventListener('close', () => apply(), { once: true });
        sync();
    }
    get('co-style').onclick = get('co-reader-style').onclick = open;
    return { apply, decorate };
}
