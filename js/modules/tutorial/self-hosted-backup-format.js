(() => {
    'use strict';

    const PART_SIZE = 2 * 1024 * 1024;
    const ITERATIONS = 600_000;
    const MAGIC = new TextEncoder().encode('OVOBK01\n');
    const MODES = { plain: '直接上传', password: '密码加密', key: '密钥文件加密' };
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const random = length => crypto.getRandomValues(new Uint8Array(length));
    const id = () => hex(random(16));
    const base64 = bytes => {
        if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
        const pieces = [];
        for (let offset = 0; offset < bytes.length; offset += 8192) {
            pieces.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
        }
        return btoa(pieces.join(''));
    };
    const unbase64 = text => {
        if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(text);
        return Uint8Array.from(atob(text), character => character.charCodeAt(0));
    };

    function join(...pieces) {
        const result = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
        let offset = 0;
        for (const piece of pieces) {
            result.set(piece, offset);
            offset += piece.length;
        }
        return result;
    }

    function numberBytes(number, length = 4) {
        const bytes = new Uint8Array(length);
        new DataView(bytes.buffer).setUint32(length - 4, number);
        return bytes;
    }

    async function digestBlob(blob, signal) {
        const hashes = new Uint8Array(Math.ceil(blob.size / PART_SIZE) * 32);
        for (let offset = 0, index = 0; offset < blob.size; offset += PART_SIZE, index++) {
            signal?.throwIfAborted();
            hashes.set(await sha256(await blob.slice(offset, offset + PART_SIZE).arrayBuffer()), index * 32);
        }
        return hex(await sha256(hashes));
    }

    function importPassword(password) {
        if (typeof password !== 'string' || !password) throw new Error('请输入备份密码');
        return crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    }

    function importSecret(bytes) {
        if (bytes.length !== 32) throw new Error('密钥文件无效');
        return crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
    }

    async function readKeyFile(file) {
        try {
            if (!file || file.size > 512) throw new Error();
            const { format, key } = JSON.parse(await file.text());
            if (format !== 'ovo-backup-key' || typeof key !== 'string') throw new Error();
            return await importSecret(unbase64(key));
        } catch (_) {
            throw new Error('请选择有效的 OVO 备份密钥文件');
        }
    }

    async function generateKey() {
        const bytes = random(32);
        return {
            secret: await importSecret(bytes),
            file: new Blob([JSON.stringify({ format: 'ovo-backup-key', key: base64(bytes) })], { type: 'application/json' })
        };
    }

    function deriveKey(header, secret) {
        if (!secret) throw new Error('此备份需要解锁凭据');
        const salt = unbase64(header.salt);
        const algorithm = header.mode === 'password'
            ? { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }
            : { name: 'HKDF', salt, info: encoder.encode('OVO full backup'), hash: 'SHA-256' };
        return crypto.subtle.deriveKey(algorithm, secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }

    async function hasMagic(file) {
        const bytes = new Uint8Array(await file.slice(0, MAGIC.length).arrayBuffer());
        return bytes.length === MAGIC.length && MAGIC.every((value, index) => bytes[index] === value);
    }

    async function readHeader(file) {
        if (!await hasMagic(file)) throw new Error('请选择有效的 .ovobak 备份文件');
        const sizeBytes = await file.slice(MAGIC.length, MAGIC.length + 4).arrayBuffer();
        if (sizeBytes.byteLength !== 4) throw new Error('备份文件头不完整');
        const size = new DataView(sizeBytes).getUint32(0);
        const offset = MAGIC.length + 4 + size;
        if (size < 2 || size > 4096 || offset >= file.size) throw new Error('备份文件头长度无效');
        const bytes = new Uint8Array(await file.slice(MAGIC.length + 4, offset).arrayBuffer());
        let header;
        try {
            header = JSON.parse(decoder.decode(bytes));
            if (!Object.hasOwn(MODES, header?.mode) ||
                !Number.isSafeInteger(header.createdAt) || header.createdAt <= 0 ||
                header.createdAt > 8_640_000_000_000_000 ||
                !Number.isSafeInteger(header.size) || header.size <= 0 || header.size > 8 * 1024 ** 3 ||
                (header.mode !== 'plain' && (typeof header.salt !== 'string' || unbase64(header.salt).length !== 32))) {
                throw new Error();
            }
        } catch (_) {
            throw new Error('备份文件头无效');
        }
        const overhead = header.mode === 'plain' ? 32 : 16;
        if (file.size !== offset + header.size + Math.ceil(header.size / PART_SIZE) * overhead) {
            throw new Error('备份文件大小不匹配或文件不完整');
        }
        return { header, offset, overhead, headerHash: await sha256(bytes) };
    }

    async function wrap(blob, { mode, secret, createdAt = Date.now(), signal, onProgress }) {
        if (!Object.hasOwn(MODES, mode)) throw new Error('请选择备份方式');
        const header = { mode, createdAt, size: blob.size };
        if (mode !== 'plain') header.salt = base64(random(32));
        const bytes = encoder.encode(JSON.stringify(header));
        const headerHash = await sha256(bytes);
        const key = mode === 'plain' ? null : await deriveKey(header, secret);
        const parts = [MAGIC, numberBytes(bytes.length), bytes];
        for (let offset = 0, index = 0; offset < blob.size; offset += PART_SIZE, index++) {
            signal?.throwIfAborted();
            const part = blob.slice(offset, offset + PART_SIZE);
            const content = new Uint8Array(await part.arrayBuffer());
            const context = join(headerHash, numberBytes(index));
            if (key) {
                parts.push(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: numberBytes(index, 12), additionalData: context }, key, content));
            } else {
                parts.push(part, await sha256(join(context, content)));
            }
            onProgress?.(Math.min(offset + PART_SIZE, blob.size), blob.size);
        }
        return new Blob(parts, { type: 'application/octet-stream' });
    }

    async function unwrap(file, details, secret, signal, onProgress) {
        const { header, offset, headerHash, overhead } = details;
        const key = header.mode === 'plain' ? null : await deriveKey(header, secret);
        const parts = [];
        for (let index = 0, position = 0, filePosition = offset; position < header.size; index++) {
            signal?.throwIfAborted();
            const length = Math.min(PART_SIZE, header.size - position);
            const storedPart = file.slice(filePosition, filePosition + length + overhead);
            const stored = new Uint8Array(await storedPart.arrayBuffer());
            const context = join(headerHash, numberBytes(index));
            if (key) {
                try {
                    parts.push(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: numberBytes(index, 12), additionalData: context }, key, stored));
                } catch (_) {
                    throw new Error('无法解密。请检查密码或密钥文件，或重新下载备份');
                }
            } else {
                const expected = await sha256(join(context, stored.subarray(0, length)));
                if (expected.some((value, i) => value !== stored[length + i])) throw new Error('备份内容校验失败');
                parts.push(storedPart.slice(0, length));
            }
            position += length;
            filePosition += length + overhead;
            onProgress?.(position, header.size);
        }
        return new Blob(parts, { type: 'application/octet-stream' });
    }

    const views = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array,
        Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView };
    if (typeof Float16Array === 'function') views.Float16Array = Float16Array;

    async function encodeRecord(record) {
        if (!record.value || typeof record.value !== 'object') return record;
        const references = [];
        const paths = new WeakMap();
        const json = JSON.stringify(record.value, function (key, value) {
            const parent = paths.get(this);
            const location = parent ? [...parent, key] : [];
            if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
                references.push({ location, value });
                return null;
            }
            if (value && typeof value === 'object') paths.set(value, location);
            return value;
        });
        if (!references.length) return record;
        const binary = [];
        for (const { location, value } of references) {
            if (value instanceof Blob) {
                const file = typeof File === 'function' && value instanceof File;
                binary.push({ location, type: file ? 'File' : 'Blob', mime: value.type,
                    ...(file ? { name: value.name, lastModified: value.lastModified } : {}),
                    data: base64(new Uint8Array(await value.arrayBuffer())) });
            } else {
                const bytes = value instanceof ArrayBuffer ? new Uint8Array(value)
                    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
                binary.push({ location, type: value.constructor.name, data: base64(bytes) });
            }
        }
        return { ...record, value: JSON.parse(json), binary };
    }

    function decodeRecord(record) {
        if (!Object.hasOwn(record, 'binary')) return record;
        if (!Array.isArray(record.binary) || !record.binary.length) throw new Error('备份二进制索引无效');
        for (const item of record.binary) {
            if (!Array.isArray(item.location) || item.location.some(key => typeof key !== 'string') || typeof item.data !== 'string') {
                throw new Error('备份二进制记录无效');
            }
            const bytes = unbase64(item.data);
            let value;
            if (item.type === 'Blob') value = new Blob([bytes], { type: item.mime });
            else if (item.type === 'File') value = new File([bytes], item.name, { type: item.mime, lastModified: item.lastModified });
            else if (item.type === 'ArrayBuffer') value = bytes.buffer;
            else if (Object.hasOwn(views, item.type)) value = new views[item.type](bytes.buffer);
            else throw new Error('备份包含不支持的二进制数据');
            let target = record;
            const path = ['value', ...item.location];
            const key = path.pop();
            for (const piece of path) {
                if (!target || typeof target !== 'object' || !Object.hasOwn(target, piece)) throw new Error('备份二进制位置无效');
                target = target[piece];
            }
            if (!target || typeof target !== 'object' || !Object.hasOwn(target, key) || target[key] !== null) {
                throw new Error('备份二进制位置无效');
            }
            target[key] = value;
        }
        return record;
    }

    window.OVOSelfBackupFormat = { PART_SIZE, MODES, id, hex, sha256, digestBlob, importPassword, readKeyFile,
        generateKey, hasMagic, readHeader, wrap, unwrap, encodeRecord, decodeRecord };
})();
