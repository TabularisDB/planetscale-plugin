import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {backupColumns} from '../src/panels/Backups';
import {branchColumns} from '../src/panels/Branches';
import {insightColumns, periods} from '../src/panels/Insights';
import {serviceIds} from '../src/services';
import {roles} from '../src/utils/accountState';

const root = fileURLToPath(new URL('../', import.meta.url));
const locales = Object.fromEntries(
    ['en', 'it'].map((name) => [
        name,
        JSON.parse(readFileSync(join(root, `../locales/${name}.json`), 'utf8')) as Record<
            string,
            unknown
        >,
    ]),
);

function flatten(value: unknown, prefix = ''): string[] {
    if (!value || typeof value !== 'object') return [prefix.slice(0, -1)];
    return Object.entries(value).flatMap(([key, entry]) => flatten(entry, `${prefix}${key}.`));
}

function sources(directory: string): string[] {
    return readdirSync(directory, {withFileTypes: true}).flatMap((entry) =>
        entry.isDirectory()
            ? sources(join(directory, entry.name))
            : /\.tsx?$/.test(entry.name)
              ? [readFileSync(join(directory, entry.name), 'utf8')]
              : [],
    );
}

describe('locales', () => {
    const english = new Set(flatten(locales.en));

    it('translate the same keys in every language', () => {
        expect(flatten(locales.it).sort()).toEqual([...english].sort());
    });

    it('define every literal and generated key used by the UI', () => {
        const literal = sources(join(root, 'src')).flatMap((code) =>
            [...code.matchAll(/\bt\(\s*'([^']+)'/g)].map((match) => match[1]),
        );
        const generated = [
            ...serviceIds.map((id) => `services.${id}`),
            ...roles.flatMap((role) => [`account.role.${role}`, `account.role.${role}Hint`]),
            ...['empty', 'password', 'format'].map((issue) => `account.token.${issue}`),
            ...['open', 'closed'].map((state) => `deployRequests.${state}`),
            ...periods.map((period) => `insights.periods.${period}`),
            ...insightColumns.map((column) => `insights.columns.${column}`),
            ...branchColumns.map((column) => `branches.columns.${column}`),
            ...backupColumns.map((column) => `backups.columns.${column}`),
        ];
        const missing = [...literal, ...generated].filter((key) => !english.has(key));
        expect(missing).toEqual([]);
    });
});
