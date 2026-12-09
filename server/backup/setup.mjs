import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const template = await readFile(new URL('./.env.example', import.meta.url), 'utf8');
const token = randomBytes(32).toString('base64url');
try {
    await writeFile(new URL('./.env', import.meta.url), template.replace('GENERATED_AT_SETUP', token),
        { flag: 'wx', mode: 0o600 });
    console.log('已生成 .env。部署后将 BACKUP_TOKEN 填到 OVO 的「配置服务器」。');
} catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('已有 .env，请使用其中的 BACKUP_TOKEN。');
}
