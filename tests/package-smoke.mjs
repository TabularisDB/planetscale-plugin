import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {unzipSync} from 'fflate';

/** Extract the archive built for this platform and talk to it like the host would. */
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, '.tabularium'), 'utf8'));
const platform = process.platform === 'win32' ? 'win' : process.platform;
const name = `planetscale-${manifest.version}-${platform}-${process.arch}.zip`;
const files = unzipSync(await readFile(join(root, name)));
for (const required of [
    '.tabularium',
    'dist/driver.js',
    'ui/dist/index.js',
    'ui/dist/workspace.js',
    'locales/en.json',
    'locales/it.json',
    'node_modules/mysql2/package.json',
    'node_modules/@tabularis/explain/package.json',
])
    assert(files[required], `${required} is missing from ${name}`);
for (const path of Object.keys(files))
    assert(
        !/(^|\/)(\.env|ui\/src|ui\/node_modules|tests)(\/|$)/.test(path),
        `${path} must not ship`,
    );
for (const extension of JSON.parse(new TextDecoder().decode(files['.tabularium'])).ui_extensions)
    assert(files[extension.module], `${extension.module} is declared but not packaged`);

const target = await mkdtemp(join(tmpdir(), 'planetscale-package-smoke-'));
try {
    for (const [path, bytes] of Object.entries(files)) {
        await mkdir(dirname(join(target, path)), {recursive: true});
        await writeFile(join(target, path), bytes);
    }
    const child = spawn(process.execPath, [join(target, 'dist/driver.js')], {
        stdio: ['pipe', 'pipe', 'inherit'],
    });
    const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
    assert.deepEqual(JSON.parse((await lines.next()).value), {jsonrpc: '2.0', id: 1, result: null});
    child.stdin.end();
    child.kill();
    console.log(`Package smoke test passed: ${name} (${(await readdir(target)).length} entries)`);
} finally {
    await rm(target, {recursive: true, force: true});
}
