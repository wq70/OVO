import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const entries = ['README.md', '.dockerignore', '.env.example', '.gitignore', 'Dockerfile', 'compose.yaml',
    'package.json', 'server.mjs', 'setup.mjs'];

function tarEntry(name, data) {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'ascii');
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
    header.write('00000000000\0', 136, 'ascii');
    header.fill(32, 148, 156);
    header.write('0', 156, 'ascii');
    header.write('ustar\0' + '00', 257, 'ascii');
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
    return [header, data, Buffer.alloc((512 - data.length % 512) % 512)];
}

export function writeDeploymentArchive(target, archiveDirectory, sources) {
    const content = sources.flatMap(([name, source]) => tarEntry(archiveDirectory + '/' + name, readFileSync(source)));
    const archive = gzipSync(Buffer.concat([...content, Buffer.alloc(1024)]));
    if (!existsSync(target) || !readFileSync(target).equals(archive)) {
        writeFileSync(target, archive);
    }
}

export function buildBackupPackage(root) {
    const directory = path.join(root, 'server', 'backup');
    writeDeploymentArchive(path.join(root, 'ovo-backup-deployment.tar.gz'), 'ovo-backup', entries.map(name => [name, path.join(directory, name)]));
}
