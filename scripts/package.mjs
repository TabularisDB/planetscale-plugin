import {cp, lstat, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {zipSync} from 'fflate';

// Explicit allowlist: never package .env files, test fixtures or the development checkout.
export const packagedFiles = [
    'dist',
    'locales',
    'assets',
    '.tabularium',
    'README.md',
    'CHANGELOG.md',
    'NOTICE',
    'LICENSE',
    'package.json',
    'pnpm-lock.yaml',
];

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, '.tabularium'), 'utf8'));
const platform = process.platform === 'win32' ? 'win' : process.platform;
const archive = join(root, `planetscale-${manifest.version}-${platform}-${process.arch}.zip`);
const temp = await mkdtemp(join(tmpdir(), 'tabularis-planetscale-package-'));
// Stage the archive on the destination filesystem so the final rename works across mounts.
const stage = await mkdtemp(join(root, '.package-'));
try {
    for (const file of packagedFiles)
        await cp(join(root, file), join(temp, file), {recursive: true});
    // Only the built UI bundles ship; the UI sources and their dependencies stay behind.
    await cp(join(root, 'ui', 'dist'), join(temp, 'ui', 'dist'), {recursive: true});
    const pnpm = process.env.npm_execpath;
    if (!pnpm) throw new Error('Run packaging through `pnpm package`');
    const script = /\.[cm]?js$/i.test(pnpm);
    // A hoisted production tree keeps module resolution working after ZIP extraction.
    const installed = spawnSync(
        script ? process.execPath : pnpm,
        [
            ...(script ? [pnpm] : []),
            'install',
            '--ignore-workspace',
            '--prod',
            '--prefer-offline',
            '--frozen-lockfile',
            '--ignore-scripts',
            '--node-linker=hoisted',
        ],
        {cwd: temp, encoding: 'utf8', env: {...process.env, CI: 'true'}},
    );
    if (installed.status !== 0)
        throw new Error(
            `Production dependency staging failed: ${installed.stderr || installed.stdout}`,
        );
    await writeFile(join(temp, 'package.json'), `${JSON.stringify({type: 'module'})}\n`);
    await rm(join(temp, 'pnpm-lock.yaml'), {force: true});
    await rm(join(temp, 'node_modules', '.bin'), {recursive: true, force: true});
    const files = {};
    for (const name of await readdir(temp, {recursive: true})) {
        const path = join(temp, name);
        const info = await lstat(path);
        if (info.isDirectory()) continue;
        if (!info.isFile()) throw new Error(`Package contains a non-regular file: ${name}`);
        files[name.replaceAll('\\', '/')] = [
            await readFile(path),
            {os: 3, attrs: ((info.mode & 0xffff) << 16) >>> 0},
        ];
    }
    const pending = join(stage, 'bundle.zip');
    await writeFile(pending, zipSync(files, {level: 6}));
    await rename(pending, archive);
    console.log(`Plugin archive created: ${archive} (Node.js 22+ required on the destination)`);
} finally {
    await rm(temp, {recursive: true, force: true});
    await rm(stage, {recursive: true, force: true});
}
