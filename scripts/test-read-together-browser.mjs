import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';
import { createReadingServer } from '../server/reading/start.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
const server = createReadingServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, executablePath: process.env.OVO_TEST_CHROMIUM });
const page = await browser.newPage({ viewport: { width: 375, height: 810 }, hasTouch: true });
const revision = readFileSync(path.join(root, 'js/data/defaults-and-state.js'), 'utf8').match(/revision:\s*['"]([^'"]+)['"]/)?.[1] || '';
await page.addInitScript(value => {
    localStorage.setItem('storage_persist_prompted', 'true');
    localStorage.setItem('lastSeenVersion', '6.9.6');
    localStorage.setItem('lastSeenUpdateLogRevision', value);
}, revision);
page.on('pageerror', error => console.error(error));
page.on('console', message => { if (message.type() === 'error' && !message.text().includes('Failed to load resource')) console.error(message.text()); });
async function zip(entries) {
    const files = [];
    const directory = [];
    let offset = 0;
    for (const [filename, body] of entries) {
        const name = Buffer.from(filename);
        const content = Buffer.from(body);
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt16LE(0x800, 6);
        header.writeUInt32LE(crc32(content), 14);
        header.writeUInt32LE(content.length, 18);
        header.writeUInt32LE(content.length, 22);
        header.writeUInt16LE(name.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        header.copy(entry, 6, 4, 30);
        entry.writeUInt32LE(offset, 42);
        files.push(header, name, content);
        directory.push(entry, name);
        offset += header.length + name.length + content.length;
    }
    const index = Buffer.concat(directory);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(index.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...files, index, end]);
}

function pdf() {
    const commands = 'BT /F1 16 Tf 24 100 Td (Local PDF sample) Tj ET';
    const contents = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 180 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`
    ];
    let file = '%PDF-1.4\n';
    const offsets = [0];
    for (const [index, value] of contents.entries()) {
        offsets.push(file.length);
        file += `${index + 1} 0 obj\n${value}\nendobj\n`;
    }
    return Buffer.from(file + `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`);
}

const shortText = '第一章 开始\n示例第一页\n第二章 续读\n示例第二页';
const colorPage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2EAAAAASUVORK5CYII=', 'base64');
const packed = await zip([['书库/批量一.txt', '压缩包内的正文'], ['批量二.md', '## 示例标题\n压缩包内的格式二']]);
const compressedTar = Buffer.from('H4sIAAAAAAAA/+3RPQqDQBDF8TnKnkCeRuw9yqIrEfxCNyHHD4mNpLDTWPx/zRteMwPj5+rePkMSX9GOIklFnn9T0m9Kt8386VOlmczJTvBYop9Np+y6oHL9f+3GpunaIbjF91MXkn/fBQAAAAAAAAAAAAAAAACwXW/b1BtvACgAAA==', 'base64');
const epub = await zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['book.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:sample</dc:identifier><dc:language>zh</dc:language><dc:title>电子书样本</dc:title><dc:creator>测试作者</dc:creator></metadata><manifest><item id="page" href="page.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="page"/></spine></package>'],
    ['page.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>章节一</title></head><body><h1>章节一</h1><p>电子书正文</p></body></html>']
]);

async function openDesktop(mode) {
    await page.evaluate(layout => {
        db.homeLayoutMode = layout;
        setupHomeScreen();
        switchScreen('home-screen');
    }, mode);
    if (mode === 'free') {
        const tile = page.locator('.free-home-page .free-home-app').filter({ hasText: /^一起读$/ });
        const pageIndex = await tile.evaluate(node => node.closest('.free-home-page').dataset.pageIndex);
        await page.locator(`.free-home-dot[data-home-page="${pageIndex}"]`).click();
        await tile.click();
    } else {
        await page.locator('#home-screen [data-target="read-together-app"]').click();
    }
    await page.getByRole('heading', { name: '一起读 · 书架' }).waitFor();
    await page.getByRole('button', { name: /^全部/ }).waitFor();
}

async function importFiles(files) {
    await page.getByRole('button', { name: '导入', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '导入到书架' });
    try {
        await dialog.locator('#reading-file-picker').setInputFiles(files);
        await dialog.getByRole('button', { name: '导入所选' }).click({ timeout: 175_000 });
        await dialog.waitFor({ state: 'hidden', timeout: 35_000 });
    }
    catch (error) { throw new Error('Import did not complete: ' + await dialog.innerText(), { cause: error }); }
}

async function checkServedReading() {
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof db === 'object' && document.querySelector('.app-icon'), undefined, { timeout: 30_000 });
    await page.setViewportSize({ width: 1180, height: 860 });
    await openDesktop('classic');
    if (process.env.OVO_READING_FIXTURES) {
        for (const filename of JSON.parse(readFileSync(process.env.OVO_READING_FIXTURES, 'utf8'))) {
            try {
                const old = await page.evaluate(async () => {
                    const library = await import('/js/modules/read-together/library.mjs');
                    return (await library.books()).map(book => book.id);
                });
                await importFiles([filename]);
                const record = await page.evaluate(async ids => {
                    const library = await import('/js/modules/read-together/library.mjs');
                    return (await library.books()).find(book => !ids.includes(book.id));
                }, old);
                assert.ok(record, 'the format produced a readable shelf item');
                await page.locator(`[data-book-id="${record.id}"]`).click();
                await page.locator('#reading-reader-screen.active').waitFor();
                await page.waitForFunction(() => !!document.getElementById('reading-page').firstElementChild
                    && !document.getElementById('reading-bookmark').disabled, undefined, { timeout: 60_000 });
                console.log('Imported and opened ' + path.basename(filename));
                await page.getByRole('button', { name: '返回书架' }).click();
            } catch (error) {
                console.error(error.message);
                process.exitCode = 1;
                const dialog = page.getByRole('dialog', { name: '导入到书架' });
                if (await dialog.isVisible()) await dialog.getByRole('button', { name: '关闭' }).click();
                const back = page.getByRole('button', { name: '返回书架' });
                if (await back.isVisible()) {
                    console.error(await page.locator('#reading-page-status').textContent());
                    await back.click();
                }
            }
        }
    }
    await importFiles([
        { name: '测试小说.txt', mimeType: 'text/plain', buffer: Buffer.from(shortText) },
        { name: '批量.zip', mimeType: 'application/zip', buffer: packed },
        { name: '样本.epub', mimeType: 'application/epub+zip', buffer: epub },
        { name: '文档.pdf', mimeType: 'application/pdf', buffer: pdf() },
        { name: '图册.cbz', mimeType: 'application/zip', buffer: await zip([['10.png', colorPage], ['2.png', colorPage]]) }
    ]);
    const card = page.locator('#reading-grid').getByRole('button', { name: '导入到书架' });
    await card.click();
    const importPanel = page.getByRole('dialog', { name: '导入到书架' });
    await assertCenteredImport(importPanel);
    await importPanel.getByRole('button', { name: '关闭' }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '导入到书架');
    await page.setViewportSize({ width: 375, height: 810 });
    await page.getByRole('button', { name: /^测试小说/ }).click();
    await page.getByText('示例第一页').waitFor();
    await page.getByRole('button', { name: '下一页' }).click();
    await page.getByText('示例第二页').waitFor();
    await page.getByRole('button', { name: '书签', exact: true }).click();
    await page.getByRole('button', { name: '目录' }).click();
    await page.getByRole('button', { name: '从书架移除' }).click();
    await page.getByRole('dialog', { name: '移除这本书？' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: '目录和书签' }).getByRole('button', { name: /^书签/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === '从书架移除');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.id === 'reading-contents');
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: '继续阅读' }).click();
    await page.getByText('示例第二页').waitFor();
    await page.getByRole('button', { name: '已加书签' }).waitFor();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: /^电子书样本/ }).click();
    await page.getByText('电子书正文').waitFor();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: /^文档/ }).click();
    await page.locator('#reading-page canvas').waitFor();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: /^漫画/ }).click();
    await page.getByRole('button', { name: /^图册/ }).click();
    await page.locator('#reading-page img').waitFor();
    await page.getByRole('button', { name: '下一页' }).click();
    await page.getByText('2 / 2', { exact: true }).waitFor();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: /^全部/ }).click();
    const keptTile = await page.getByRole('button', { name: /^批量一/ }).elementHandle();
    await page.getByRole('searchbox', { name: '书名或作者' }).fill('批量二');
    await page.getByRole('button', { name: /^批量二/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: /^批量一/ }).count(), 0);
    assert.equal(await keptTile.evaluate(tile => tile.isConnected && tile.hidden), true, 'typing must keep existing cards mounted');
    await page.getByRole('searchbox', { name: '书名或作者' }).fill('');
    assert.equal(await page.locator('#read-together-app .reading-scroll').evaluate(node => node.scrollWidth <= node.clientWidth), true);
    await page.setViewportSize({ width: 320, height: 700 });
    const narrow = page.locator('#read-together-app .reading-scroll');
    assert.equal(await narrow.evaluate(node => node.scrollWidth <= node.clientWidth), true);
    assert.equal(await page.locator('#reading-filter').evaluate(input => {
        const icon = input.previousElementSibling.getBoundingClientRect();
        const left = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingInlineStart);
        return left >= icon.right + 7;
    }), true, 'the search icon and its handle must fit before the input text');
    await page.getByRole('button', { name: /^漫画/ }).tap();
    await page.getByRole('button', { name: /^图册/ }).waitFor();
    await page.setViewportSize({ width: 375, height: 810 });

    await page.getByRole('button', { name: '返回桌面' }).click();
    await openDesktop('free');
    await page.getByRole('button', { name: /^全部/ }).click();

    const online = page.getByRole('button', { name: '在线搜书' });
    const search = page.getByRole('searchbox', { name: '书名或作者' });

    const live = process.env.OVO_READING_TEST_LIVE === '1';
    const novel = live ? '剑来' : '在线小说样本';
    const comic = live ? '四叶妹妹' : '在线漫画样本';
    let unavailable = false;
    if (!live) {
        await page.route('**/reading-api/search?*', route => {
            if (unavailable) return route.fulfill({ status: 502, json: { error: '暂时连不上阅读来源，请检查网络后重试。' } });
            const { searchParams } = new URL(route.request().url());
            const q = searchParams.get('q');
            const works = [];
            if (q === novel) works.push({ id: 'novel', title: novel, source: 'example', label: '示例来源', kind: 'book' });
            if (q === comic) works.push({ id: 'comic', title: comic, source: 'example', label: '示例来源', kind: 'comic' });
            return route.fulfill({ json: { works, warnings: [] } });
        });
        await page.route('**/reading-api/book?*', route => {
            const kind = new URL(route.request().url()).searchParams.get('id') === 'comic' ? 'comic' : 'book';
            const title = kind === 'comic' ? comic : novel;
            return route.fulfill({ json: { title, label: '示例来源', kind, chapters: [{ id: '1', title: '第一章' }, { id: '2', title: '第二章' }] } });
        });
        await page.route('**/reading-api/chapter?*', route => {
            const { searchParams } = new URL(route.request().url());
            const part = searchParams.get('chapter');
            const json = searchParams.get('id') === 'comic'
                ? { pages: ['https://example.test/' + part + '/page.png'] }
                : { paragraphs: ['小说第 ' + part + ' 章线上正文'] };
            return route.fulfill({ json });
        });
        await page.route('https://example.test/**', route => route.fulfill({ body: colorPage, contentType: 'image/png' }));
    }
    await search.fill(novel);
    const originalNavigation = await page.evaluate(() => ({ url: location.href, time: performance.timeOrigin }));
    await search.press('Enter');
    const onlineDialog = page.getByRole('dialog', { name: '在线搜书和漫画' });
    assert.equal(await onlineDialog.getByRole('searchbox', { name: '作品名称' }).inputValue(), novel);
    const novelRow = onlineDialog.locator('.reading-dialog-list > div').filter({ has: page.getByText(novel, { exact: true }) }).first();
    await novelRow.getByRole('button', { name: '打开读' }).waitFor({ timeout: 24_000 });
    assert.equal(await onlineDialog.getByRole('link', { name: /查看书目|查看来源/ }).count(), 0);
    assert.deepEqual(await page.evaluate(() => ({ url: location.href, time: performance.timeOrigin })), originalNavigation);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.id === 'reading-filter');
    await online.click();
    try { await novelRow.getByRole('button', { name: '打开读' }).click({ timeout: 24_000 }); }
    catch (error) { throw new Error('Novel search failed: ' + await onlineDialog.innerText(), { cause: error }); }
    await page.locator('#reading-page p').first().waitFor({ timeout: 24_000 });
    const firstNovelPage = await page.locator('#reading-page').textContent();
    await page.getByRole('button', { name: '下一章' }).click();
    await page.waitForFunction(first => {
        const body = document.getElementById('reading-page');
        return body.textContent.trim() && body.textContent !== first && !document.getElementById('reading-bookmark').disabled;
    }, firstNovelPage, { timeout: 25_000 });
    const secondNovelPage = await page.locator('#reading-page').textContent();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: '继续阅读' }).click();
    await page.locator('#reading-page p').first().waitFor();
    assert.equal(await page.locator('#reading-page').textContent(), secondNovelPage);
    await page.getByRole('button', { name: '返回书架' }).click();

    if (!live) {
        await search.fill('活着');
        await online.click();
        await onlineDialog.getByRole('status').filter({ hasText: /没有搜到可读作品/ }).waitFor();
        await page.keyboard.press('Escape');
        unavailable = true;
        await online.click();
        await onlineDialog.getByRole('status').filter({ hasText: /暂时连不上阅读来源/ }).waitFor();
        await page.keyboard.press('Escape');
        unavailable = false;
    }

    await page.setViewportSize({ width: 320, height: 710 });
    await search.fill('');
    await online.tap();
    await onlineDialog.getByRole('combobox', { name: '作品类型' }).selectOption('comic');
    await onlineDialog.getByRole('searchbox', { name: '作品名称' }).fill(comic);
    await onlineDialog.getByRole('button', { name: '搜索', exact: true }).tap();
    const comicRow = onlineDialog.locator('.reading-dialog-list > div').filter({ hasText: comic }).first();
    await comicRow.getByRole('button', { name: '打开读' }).tap({ timeout: 24_000 });
    const image = page.locator('#reading-page img').first();
    await image.waitFor({ timeout: 25_000 });
    await page.getByRole('button', { name: '书签', exact: true }).waitFor();
    await page.waitForFunction(() => !document.getElementById('reading-bookmark').disabled, undefined, { timeout: 25_000 });
    const firstImage = await image.getAttribute('src');
    assert.equal(await image.evaluate(node => node.naturalWidth > 0 && node.getBoundingClientRect().right <= innerWidth), true);
    await page.getByRole('button', { name: '目录' }).tap();
    await page.getByRole('dialog', { name: '目录和书签' }).getByRole('button', { name: live ? /^第 2 话/ : '第二章' }).tap();
    await page.waitForFunction(first => {
        const img = document.querySelector('#reading-page img');
        return img?.src !== first && img?.naturalWidth > 0 && !document.getElementById('reading-bookmark').disabled;
    }, firstImage, { timeout: 25_000 });
    const secondComicChapter = await page.locator('#reading-chapter').textContent();
    await page.getByRole('button', { name: '返回书架' }).tap();
    await search.fill('');
    await page.getByRole('button', { name: '继续阅读' }).tap();
    await page.waitForFunction(chapter => document.getElementById('reading-chapter').textContent === chapter
        && document.querySelector('#reading-page img')?.naturalWidth > 0, secondComicChapter, { timeout: 25_000 });
    await page.getByRole('button', { name: '返回书架' }).tap();
    await page.setViewportSize({ width: 375, height: 810 });
    await page.waitForFunction(() => navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
    await page.context().setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof db === 'object' && document.querySelector('.app-icon'), undefined, { timeout: 12_000 });
    await openDesktop('classic');
    await page.getByRole('button', { name: /^测试小说/ }).click();
    await page.getByText('示例第二页').waitFor();
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.getByRole('button', { name: new RegExp('^' + novel) }).click();
    await page.locator('#reading-page p').first().waitFor();
    assert.equal(await page.locator('#reading-page').textContent(), secondNovelPage);
    await page.context().setOffline(false);
    await page.getByRole('button', { name: '返回书架' }).click();
    await page.setViewportSize({ width: 320, height: 710 });
    const deleteIds = await page.evaluate(async () => {
        const library = await import('/js/modules/read-together/library.mjs');
        return (await library.books()).filter(book => /^批量[一二]$/.test(book.title)).map(book => book.id);
    });
    assert.equal(deleteIds.length, 2);
    const shelf = page.locator('#read-together-app');
    const count = shelf.locator('#reading-selected-count');
    const bulk = shelf.getByRole('group', { name: '书架批量操作' });
    await shelf.getByRole('button', { name: '多选', exact: true }).tap();
    await shelf.getByRole('button', { name: /^批量一/ }).tap();
    await shelf.getByRole('button', { name: /^批量二/ }).tap();
    assert.equal(await count.textContent(), '已选 2 本');
    assert.equal(await shelf.getByRole('button', { name: /^批量一/ }).getAttribute('aria-pressed'), 'true');
    await shelf.getByRole('button', { name: /^漫画/ }).tap();
    assert.equal(await count.textContent(), '已选 0 本');
    await bulk.getByRole('button', { name: '全选', exact: true }).tap();
    assert.equal(await shelf.locator('.reading-item[aria-pressed="true"]').count(), await shelf.locator('.reading-item:visible').count());
    await bulk.getByRole('button', { name: '取消全选' }).tap();
    assert.equal(await count.textContent(), '已选 0 本');
    await shelf.getByRole('button', { name: /^全部/ }).tap();
    await search.fill('批量');
    await bulk.getByRole('button', { name: '全选', exact: true }).tap();
    assert.equal(await count.textContent(), '已选 2 本');
    await search.fill('批量一');
    assert.equal(await count.textContent(), '已选 1 本');
    await bulk.getByRole('button', { name: '删除', exact: true }).tap();
    const confirmation = page.getByRole('dialog', { name: '删除所选作品？' });
    assert.match(await confirmation.innerText(), /选中的 1 本作品/);
    await page.keyboard.press('Escape');
    await confirmation.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'reading-delete-selected');
    assert.equal(await count.textContent(), '已选 1 本');
    await bulk.getByRole('button', { name: '删除', exact: true }).tap();
    await confirmation.getByRole('button', { name: '取消', exact: true }).tap();
    assert.equal(await count.textContent(), '已选 1 本');
    await search.fill('批量');
    await bulk.getByRole('button', { name: '全选', exact: true }).tap();
    await bulk.getByRole('button', { name: '删除', exact: true }).tap();
    assert.match(await confirmation.innerText(), /选中的 2 本作品/);
    await confirmation.getByRole('button', { name: '确认删除' }).tap();
    await confirmation.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'reading-filter');
    assert.deepEqual(await page.evaluate(async ids => {
        const library = await import('/js/modules/read-together/library.mjs');
        return Promise.all(ids.map(async id => [await library.book(id), await library.content(id)]));
    }, deleteIds), [[undefined, undefined], [undefined, undefined]]);
    await search.fill('');
    await shelf.getByRole('button', { name: /^测试小说/ }).waitFor();
    await shelf.getByRole('button', { name: '多选', exact: true }).tap();
    await bulk.getByRole('button', { name: '全选', exact: true }).tap();
    await shelf.getByRole('button', { name: '取消多选' }).tap();
    assert.equal(await shelf.locator('.reading-item[aria-pressed]').count(), 0);
    assert.equal(await shelf.locator('.reading-scroll').evaluate(node => node.scrollWidth <= node.clientWidth), true);
    console.log('Reading shelf, bulk removal, search controls, imports, bookmarks, offline resume and both home layouts passed.');
}

async function assertCenteredImport(dialog) {
    assert.ok(await dialog.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        return node.matches(':modal') && Math.abs(bounds.left - (innerWidth - bounds.right)) < 2
            && Math.abs(bounds.top - (innerHeight - bounds.bottom)) < 2;
    }), 'the import dialog should be centered above the shelf');
}

async function checkLocalReading() {
    const homepage = pathToFileURL(path.join(root, 'index.html')).href;
    await page.setViewportSize({ width: 360, height: 740 });
    await page.context().setOffline(true);
    const networkRequests = [];
    const recordRequest = request => {
        if (/^https?:/.test(request.url())) networkRequests.push(request.url());
    };
    await page.goto(homepage, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof db === 'object' && document.querySelector('.app-icon'), undefined, { timeout: 30_000 });
    await openDesktop('classic');
    const importButton = page.getByRole('button', { name: '导入', exact: true });
    const dialog = page.getByRole('dialog', { name: '导入到书架' });
    const openPicker = async (control = importButton) => {
        if (!await dialog.isVisible()) await control.tap();
        const choose = dialog.getByRole('button', { name: /选择文件$/ });
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose.tap()]);
        assert.equal(page.url(), homepage);
        assert.equal(chooser.isMultiple(), true);
        return chooser;
    };
    const save = dialog.getByRole('button', { name: '导入所选' });
    const saveImport = async () => {
        try {
            await save.tap({ timeout: 175_000 });
            await dialog.waitFor({ state: 'hidden', timeout: 35_000 });
        } catch (error) { throw new Error(await dialog.innerText(), { cause: error }); }
    };
    const text = { name: '本机小说.txt', mimeType: 'text/plain', buffer: Buffer.from(shortText) };
    const picture = { name: '本机插图.png', mimeType: 'image/png', buffer: colorPage };
    const office = { name: '本机文档.rtf', mimeType: 'application/rtf', buffer: Buffer.from('{\\rtf1\\ansi Offline Office sample.}') };
    const emptyImport = page.getByRole('button', { name: '导入本地文件' });
    await emptyImport.tap();
    await assertCenteredImport(dialog);
    assert.equal(await save.isEnabled(), false);
    assert.ok(await page.locator('#read-together-app .back-btn').evaluate(control => {
        const bounds = control.getBoundingClientRect();
        const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
        return !control.contains(hit);
    }), 'the shelf should be inert behind the import dialog');
    await (await openPicker()).setFiles(text);
    await dialog.getByText('检查完成，勾选要加入书架的项目。').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.textContent === '导入本地文件');
    assert.equal(await page.getByRole('button', { name: /^本机小说/ }).count(), 0);
    await (await openPicker()).setFiles(text);
    await dialog.getByRole('button', { name: '关闭', exact: true }).tap();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'reading-import');
    const longList = Array.from({ length: 30 }, (_, i) => ({ ...text, name: `书单-${i + 1}.txt` }));
    await (await openPicker()).setFiles(longList);
    await dialog.getByText('检查完成，勾选要加入书架的项目。').waitFor();
    const lastItem = dialog.getByText(longList.at(-1).name, { exact: true });
    await lastItem.scrollIntoViewIfNeeded();
    assert.ok(await dialog.locator('.reading-import-list').evaluate(node => node.scrollTop > 0));
    assert.ok(await save.evaluate(node => node.getBoundingClientRect().bottom < innerHeight));
    await page.touchscreen.tap(4, 4);
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'reading-import');

    page.on('request', recordRequest);
    const kept = { ...text, name: '保留小说.txt' };
    const ignored = { ...text, name: '追加后略过.md' };
    const broken = { ...picture, name: '坏图片.png', buffer: Buffer.from('not an image') };
    const archive = { name: '勾选测试.zip', mimeType: 'application/zip',
        buffer: await zip([['包内保留.txt', '要保留的内容'], ['包内略过.txt', '要略过的内容']]) };
    await (await openPicker()).setFiles([kept, archive, broken]);
    await dialog.getByText('坏图片.png：第 1 张图片打不开。').waitFor();
    await dialog.getByText('已选 3 / 3 项').waitFor();
    const check = name => dialog.getByRole('checkbox', { name, exact: true });
    await dialog.getByRole('button', { name: '取消全选' }).tap();
    assert.equal(await save.isEnabled(), false);
    await dialog.getByText('已选 0 / 3 项').waitFor();
    await dialog.getByRole('button', { name: '全选', exact: true }).tap();
    await check('包内略过.txt').uncheck();
    await (await openPicker()).setFiles(ignored);
    await dialog.getByText('已选 3 / 4 项').waitFor();
    assert.equal(await check('包内略过.txt').isChecked(), false);
    assert.equal(await check(kept.name).isChecked(), true);
    await check(ignored.name).uncheck();
    assert.equal(await page.locator('#reading-grid [data-book-id]').count(), 0, 'checking never writes books to the shelf');
    await save.tap();
    await dialog.getByText('已导入 2 项。').waitFor();
    await dialog.getByRole('button', { name: '关闭' }).tap();
    await page.getByRole('button', { name: /^保留小说/ }).waitFor();
    await page.getByRole('button', { name: /^包内保留/ }).waitFor();
    assert.equal(await page.locator('#reading-grid [data-book-id]').count(), 2, 'only the two checked items should be saved');

    const bookFixtures = [
        [text, /^本机小说/, 'text=示例第一页'],
        [{ name: '本机排版.md', mimeType: 'text/markdown', buffer: Buffer.from('# 本机排版正文') }, /^本机排版/, 'text=本机排版正文'],
        [{ name: '本机网页.html', mimeType: 'text/html', buffer: Buffer.from('<h1>本机网页正文</h1>') }, /^本机网页/, 'text=本机网页正文'],
        [picture, /^本机插图/, 'img'],
        [{ name: '本机电子书.epub', mimeType: 'application/epub+zip', buffer: epub }, /^电子书样本/, 'text=电子书正文'],
        [{ name: '本机打包.zip', mimeType: 'application/zip', buffer: packed }, /^批量一/, 'text=压缩包内的正文'],
        [{ name: '本机归档.tar.gz', mimeType: 'application/gzip', buffer: compressedTar }, /^archive/, 'text=Archived offline sample.'],
        [{ name: '本机扫描.pdf', mimeType: 'application/pdf', buffer: pdf() }, /^本机扫描/, 'canvas'],
        [{ name: '本机漫画.cbz', mimeType: 'application/zip', buffer: await zip([['1.png', colorPage], ['2.png', colorPage]]) }, /^本机漫画/, 'img'],
        [office, /^本机文档/, 'canvas']
    ];
    await (await openPicker()).setFiles(bookFixtures.map(([file]) => file));
    await saveImport();
    const reader = page.locator('#reading-page');
    for (const [file, title, content] of bookFixtures) {
        await page.getByRole('button', { name: title }).tap();
        await reader.locator(content).first().waitFor();
        assert.equal(page.url(), homepage);
        await page.getByRole('button', { name: '返回书架' }).tap();
        console.log('Imported and opened the file offline: ' + file.name);
    }
    if (process.env.OVO_READING_FIXTURES) {
        const tiles = page.locator('#reading-grid [data-book-id]');
        const shelfIds = () => tiles.evaluateAll(nodes => nodes.map(node => node.dataset.bookId));
        const files = JSON.parse(readFileSync(process.env.OVO_READING_FIXTURES, 'utf8'));
        const failures = [];
        const back = page.getByRole('button', { name: '返回书架' });
        for (const filename of files) {
            try {
                const before = new Set(await shelfIds());
                await (await openPicker()).setFiles(filename);
                await saveImport();
                const added = (await shelfIds()).filter(id => !before.has(id));
                assert.ok(added.length, 'expected a shelf item');
                for (const id of added) {
                    await page.locator(`#reading-grid [data-book-id="${id}"]`).tap();
                    await page.waitForFunction(() => document.querySelector('#reading-page').firstElementChild
                        && !document.querySelector('#reading-bookmark').disabled, undefined, { timeout: 60_000 });
                    await back.tap();
                }
                console.log('Imported and opened the file offline: ' + path.basename(filename));
            } catch (error) {
                const message = path.basename(filename) + ': ' + error.message;
                console.error(message);
                failures.push(message);
                if (await dialog.isVisible()) await dialog.getByRole('button', { name: '关闭' }).tap();
                if (await back.isVisible()) await back.tap();
            }
        }
        assert.deepEqual(failures, []);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof db === 'object' && db.homeWidgetSettings && document.querySelector('.app-icon'), undefined, { timeout: 30_000 });
    await openDesktop('classic');
    await page.getByRole('button', { name: /^本机小说/ }).tap();
    await reader.getByText('示例第一页').waitFor();
    assert.equal(page.url(), homepage);
    page.off('request', recordRequest);
    assert.equal(networkRequests.filter(url => url.includes('ovo-reading.invalid') || url.includes('reading-api')).length, 0,
        'local readers must not request online resources');
    console.log('Local file picker, narrow-screen dialog, focus restoration, reopening the shelf and unchanged address passed.');
}

try {
    if (!process.argv.includes('--local-only')) await checkServedReading();
    if (!process.argv.includes('--served-only')) await checkLocalReading();
} finally {
    await browser.close();
    server.close();
}
