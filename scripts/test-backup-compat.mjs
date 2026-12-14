import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const sandbox = vm.createContext({
    Blob, URL, ReadableStream, Response, TextEncoder, TextDecoder, Uint8Array, DOMException,
    console, setTimeout, clearTimeout, db: { characters: [], groups: [], worldBooks: [] }, dexieDB: {},
});
sandbox.window = sandbox;
let loads = 0;
sandbox.document = {
    currentScript: { src: 'https://example.test/TUT/js/modules/tutorial/backup-and-restore.js' },
    createElement() { return { remove() {} }; },
    head: { append(script) {
        assert.equal(script.src, 'https://example.test/TUT/js/vendor/pako.min.js');
        loads++;
        vm.runInContext(read('js/vendor/pako.min.js'), sandbox);
        script.onload();
    } }
};
vm.runInContext(read('js/modules/tutorial/backup-and-restore.js'), sandbox);
const { createCompressedBackupBlob, inspectBackupArchive, validateStreamBackup, readLegacyBackup } = sandbox;
const content = '中文🌊'.repeat(100000) + randomBytes(110000).toString('base64');
sandbox.db.characters.push({ id: 'chat', history: [{ content }] });
sandbox.db.worldBooks.push({ id: 'book', content: '示例' });
const full = await createCompressedBackupBlob();
const partial = await createCompressedBackupBlob({ selectedKeys: ['worldBooks'] });
assert.ok(full.size > 65536);
const plain = gunzipSync(Buffer.from(await full.arrayBuffer()));
const messages = plain.toString().trim().split('\n').map(line => JSON.parse(line));
assert.equal(messages.find(m => m.type === 'chat-history').value[0].content, content);
assert.ok((await inspectBackupArchive(partial)).header.partial);
assert.equal((await validateStreamBackup(full)).footer.processedMessages, 1);
assert.equal((await validateStreamBackup(partial)).footer.processedMessages, 0);
assert.equal((await validateStreamBackup(new Blob([gzipSync(plain)]))).header.partial, false);
const legacy = new Blob([gzipSync(JSON.stringify({ content }))]);
assert.equal((await inspectBackupArchive(legacy)).stream, false);
assert.equal((await readLegacyBackup(legacy)).content, content);
for (const damaged of [full.slice(0, -1), new Blob([full, 'x']), new Blob([full.slice(0, -8), new Uint8Array(8)])]) {
    await assert.rejects(validateStreamBackup(damaged));
}
const cancel = new AbortController();
cancel.abort();
await assert.rejects(createCompressedBackupBlob({ signal: cancel.signal }), { name: 'AbortError' });
assert.equal(loads, 1);
console.log('Backup compatibility passed: full, partial, legacy gzip, multi-block input, corruption and cancellation.');
