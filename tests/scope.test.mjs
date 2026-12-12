import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extension} from '../dist/scope.js';
import {start} from './rpc.mjs';

const connection = {plugin_id: 'planetscale', connection_id: 'conn-1'};
const metadata = {
    PLANETSCALE_ORGANIZATION: 'acme',
    PLANETSCALE_DATABASE: 'shop',
    PLANETSCALE_BRANCH: 'main',
    PLANETSCALE_PRODUCTION: 'true',
    PLANETSCALE_ROLE: 'reader',
    PLANETSCALE_PASSWORD_NAME: 'tabularis-20261212t101112z',
};

test('extension requests need the trusted PlanetScale context', async () => {
    await assert.rejects(extension({method: 'planetscale_context', args: {}}), /extension context/);
    await assert.rejects(
        extension({
            method: 'planetscale_context',
            args: {},
            context: {plugin_id: 'supabase', connection_id: 'conn-1'},
            params: {driver: 'planetscale'},
        }),
        /trusted PlanetScale extension context/,
    );
    await assert.rejects(
        extension({method: 'planetscale_context', args: {}, context: {plugin_id: 'planetscale'}}),
        /connection context/,
    );
    await assert.rejects(
        extension({
            method: 'account_organizations',
            args: {},
            context: {plugin_id: 'planetscale', scope: 'account-setup'},
        }),
        /no pre-connection methods/,
    );
});

test('account scope needs the stored token and cannot carry a connection', async () => {
    await assert.rejects(
        extension({
            method: 'account_organizations',
            args: {},
            context: {plugin_id: 'planetscale', scope: 'account'},
            secrets: {},
        }),
        /service token first/,
    );
    await assert.rejects(
        extension({
            method: 'account_organizations',
            args: {},
            context: {plugin_id: 'planetscale', scope: 'account', connection_id: 'conn-1'},
            secrets: {PLANETSCALE_SERVICE_TOKEN: 'pscale_tkn_0123456789abcdef'},
        }),
        /cannot include a connection/,
    );
    await assert.rejects(
        extension({
            method: 'execute_query',
            args: {},
            context: {plugin_id: 'planetscale', scope: 'account'},
            secrets: {PLANETSCALE_SERVICE_TOKEN: 'pscale_tkn_0123456789abcdef'},
        }),
        /Unsupported PlanetScale account method/,
    );
});

test('connection scope exposes only PlanetScale methods on PlanetScale connections', async () => {
    for (const method of ['execute_query', 'account_organizations'])
        await assert.rejects(
            extension({method, args: {}, context: connection, params: {driver: 'planetscale'}}),
            /Unsupported/,
        );
    await assert.rejects(
        extension({
            method: 'planetscale_context',
            args: {},
            context: connection,
            params: {driver: 'mysql'},
        }),
        /PlanetScale connection is required/,
    );
});

test('the connection binding comes from the saved provider metadata', async () => {
    assert.deepEqual(
        await extension({
            method: 'planetscale_context',
            args: {},
            context: connection,
            params: {driver: 'planetscale'},
            secrets: metadata,
        }),
        {
            organization: 'acme',
            database: 'shop',
            branch: 'main',
            production: true,
            role: 'reader',
            passwordName: 'tabularis-20261212t101112z',
        },
    );
    const tampered = await extension({
        method: 'planetscale_context',
        args: {},
        context: connection,
        params: {driver: 'planetscale'},
        secrets: {...metadata, PLANETSCALE_DATABASE: '../../x', PLANETSCALE_ROLE: 'owner'},
    });
    assert.equal(tampered.database, null);
    assert.equal(tampered.role, null);
});

test('the stdio driver routes extension requests through the same checks', async () => {
    const plugin = start();
    try {
        await assert.rejects(
            plugin.call('extension', {method: 'planetscale_context', args: {}}),
            /extension context/,
        );
        assert.equal(
            (
                await plugin.call('extension', {
                    method: 'planetscale_context',
                    args: {},
                    context: connection,
                    params: {driver: 'planetscale'},
                    secrets: metadata,
                })
            ).branch,
            'main',
        );
    } finally {
        plugin.close();
    }
});
