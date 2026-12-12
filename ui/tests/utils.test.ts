import {describe, expect, it} from 'vitest';
import {
    defaultRole,
    initialAccountState,
    selectionReducer,
    type BranchSummary,
} from '../src/utils/accountState';
import {dashboardUrl, deployRequestUrl} from '../src/utils/dashboard';
import {objectRows} from '../src/utils/data';
import {formatBytes, formatMs} from '../src/utils/format';
import {docsUrl} from '../src/utils/links';
import {deploymentTone, stateLabel} from '../src/utils/status';
import {tokenProblem} from '../src/utils/token';

const branch = (name: string, production: boolean): BranchSummary => ({
    name,
    production,
    ready: true,
    safeMigrations: production,
    parent: production ? null : 'main',
    region: 'eu-west',
});

describe('dashboard links', () => {
    it('builds links only from valid names', () => {
        expect(dashboardUrl('acme', 'shop')).toBe('https://app.planetscale.com/acme/shop');
        expect(dashboardUrl('acme', 'shop', 'dev', 'branch')).toBe(
            'https://app.planetscale.com/acme/shop/dev',
        );
        expect(dashboardUrl('acme', 'shop', 'dev', 'insights')).toBe(
            'https://app.planetscale.com/acme/shop/insights',
        );
        expect(dashboardUrl('acme', undefined, undefined, 'service-tokens')).toBe(
            'https://app.planetscale.com/acme/settings/service-tokens',
        );
        for (const value of ['..', '../x', 'a/b', '', null, 7, '-lead'])
            expect(dashboardUrl(value, 'shop')).toBeUndefined();
        expect(dashboardUrl('acme', 'a/b')).toBeUndefined();
    });

    it('links a deploy request only by a positive number', () => {
        expect(deployRequestUrl('acme', 'shop', 12)).toBe(
            'https://app.planetscale.com/acme/shop/deploy-requests/12',
        );
        for (const value of [0, -1, 1.5, '12', null])
            expect(deployRequestUrl('acme', 'shop', value)).toBeUndefined();
    });

    it('opens lint documentation only on the PlanetScale website', () => {
        expect(docsUrl('https://planetscale.com/docs/learn/linting')).toBe(
            'https://planetscale.com/docs/learn/linting',
        );
        for (const value of [
            'http://planetscale.com/docs',
            'https://planetscale.com.evil.example/docs',
            'javascript:alert(1)',
            'not a url',
            null,
        ])
            expect(docsUrl(value)).toBeUndefined();
    });
});

describe('service tokens', () => {
    it('accepts service tokens with or without their ID and explains passwords', () => {
        expect(tokenProblem('  pscale_tkn_0123456789abcdefABCDEF ')).toBeNull();
        expect(tokenProblem('abc123def:pscale_tkn_0123456789abcdefABCDEF')).toBeNull();
        expect(tokenProblem('')).toBe('empty');
        expect(tokenProblem('pscale_pw_0123456789abcdef')).toBe('password');
        expect(tokenProblem('has spaces in the middle of it')).toBe('format');
        expect(tokenProblem('pscale_tkn_short')).toBe('format');
    });
});

describe('account selection', () => {
    const selected = {
        ...initialAccountState,
        organization: 'acme',
        databases: [],
        database: 'shop',
        branches: [branch('main', true), branch('dev', false)],
        branch: 'dev',
        role: 'admin' as const,
    };

    it('clears dependent choices when the organization or database changes', () => {
        const organization = selectionReducer(selected, {organization: 'zeta'});
        expect(organization).toMatchObject({
            database: '',
            branch: '',
            branches: [],
            role: 'reader',
        });
        const database = selectionReducer(selected, {database: 'blog'});
        expect(database).toMatchObject({branch: '', branches: [], role: 'reader'});
        expect(selectionReducer(selected, {pending: true})).toMatchObject({
            branch: 'dev',
            role: 'admin',
        });
    });

    it('defaults to read-only access on production branches', () => {
        expect(selectionReducer(selected, {branch: 'main'}).role).toBe('reader');
        expect(selectionReducer({...selected, branch: 'main'}, {branch: 'dev'}).role).toBe(
            'readwriter',
        );
        expect(defaultRole(undefined)).toBe('reader');
    });
});

describe('formatting', () => {
    it('keeps the requested column order and joins arrays', () => {
        expect(objectRows([{b: 2, a: ['x', 'y']}, {a: null}], ['a', 'b'])).toEqual({
            columns: ['a', 'b'],
            rows: [
                ['x, y', 2],
                [null, null],
            ],
        });
    });

    it('formats sizes, durations and states', () => {
        expect(formatBytes(512)).toBe('512 B');
        expect(formatBytes(1536)).toBe('1.5 KB');
        expect(formatBytes(-1)).toBe('—');
        expect(formatMs(4.25)).toBe('4.3 ms');
        expect(formatMs(2500)).toBe('2.5 s');
        expect(formatMs(null)).toBe('—');
        expect(stateLabel('complete_revert')).toBe('complete revert');
        expect(deploymentTone('complete')).toBe('ok');
        expect(deploymentTone('complete_error')).toBe('error');
        expect(deploymentTone('in_progress')).toBe('warning');
        expect(deploymentTone(null)).toBe('neutral');
    });
});
