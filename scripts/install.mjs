import {cp, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const source = fileURLToPath(new URL('../', import.meta.url));
const data =
    process.platform === 'win32'
        ? (process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'))
        : process.platform === 'darwin'
          ? join(homedir(), 'Library', 'Application Support')
          : (process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'));
const parent = join(data, 'tabularis', 'plugins', 'drivers');
const target = join(parent, 'planetscale');
const marker = '.development-source';
await mkdir(parent, {recursive: true});
try {
    if ((await readFile(join(target, marker), 'utf8')).trim() !== source)
        throw new Error(`Refusing to overwrite another installation: ${target}`);
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // A directory without our marker belongs to a registry installation.
    try {
        await lstat(target);
        throw new Error(`Refusing to overwrite an unmarked plugin: ${target}`);
    } catch (probe) {
        if (probe.code !== 'ENOENT') throw probe;
    }
}
const stage = await mkdtemp(join(parent, '.tmp-planetscale-'));
try {
    for (const file of ['dist', 'locales', '.tabularium', 'node_modules'])
        await cp(join(source, file), join(stage, file), {recursive: true, verbatimSymlinks: true});
    await cp(join(source, 'ui', 'dist'), join(stage, 'ui', 'dist'), {recursive: true});
    await writeFile(join(stage, 'package.json'), `${JSON.stringify({type: 'module'})}\n`);
    await writeFile(join(stage, marker), `${source}\n`);
    await rm(target, {recursive: true, force: true});
    await rename(stage, target);
    console.log(`Installed the PlanetScale development plugin in ${target}. Restart Tabularis.`);
} finally {
    await rm(stage, {recursive: true, force: true});
}
