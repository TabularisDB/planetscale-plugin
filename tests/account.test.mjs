import {test} from 'node:test';
import assert from 'node:assert/strict';
import {account, passwordEndpoint, passwordName} from '../dist/account.js';
import {apiClient, authorization} from '../dist/api.js';

// Fake values in the real formats; none of them is a working credential.
const token = {PLANETSCALE_SERVICE_TOKEN: 'pscale_tkn_0123456789abcdefABCDEF_test'};
const base = '/v1/organizations/acme/databases/shop';
const shop = {
    name: 'shop',
    kind: 'mysql',
    state: 'ready',
    ready: true,
    plan: 'scaler_pro',
    region: {slug: 'aws-eu-west-1', display_name: 'AWS eu-west-1 (Dublin)'},
    default_branch: 'main',
    branches_count: 2,
    production_branches_count: 1,
    development_branches_count: 1,
    require_approval_for_deploy: true,
    html_url: 'https://app.planetscale.com/acme/shop',
};
const main = {name: 'main', production: true, ready: true, state: 'ready', safe_migrations: true};
const dev = {name: 'add-orders', production: false, ready: true, parent_branch: 'main'};
const password = {
    id: 'pw123',
    name: 'tabularis-20261212t101010z',
    role: 'reader',
    username: 'abcdefghij0123456789',
    plain_text: 'pscale_pw_FAKEfakeFAKEfake0123456789',
    access_host_url: 'aws.connect.psdb.cloud',
};
const list = (data, next_page = null) => ({type: 'list', current_page: 1, next_page, data});

function api(routes = {}) {
    const calls = [];
    const bodies = {
        'GET /v1/organizations': list([
            {name: 'zeta', plan: 'scaler'},
            {name: 'acme', billing_email: 'hidden@example.com'},
        ]),
        'GET /v1/organizations/acme/databases': list([
            {...shop, name: 'warehouse', kind: 'postgresql'},
            shop,
        ]),
        [`GET ${base}`]: shop,
        [`GET ${base}/branches`]: list([dev, main]),
        [`GET ${base}/branches/main`]: main,
        [`GET ${base}/branches/add-orders`]: dev,
        [`POST ${base}/branches/main/passwords`]: password,
        [`POST ${base}/branches/add-orders/passwords`]: {...password, role: 'readwriter'},
        ...routes,
    };
    const fetcher = async (url, init) => {
        const target = new URL(url);
        const key = `${init.method} ${target.pathname}`;
        calls.push({key, search: target.searchParams, body: init.body && JSON.parse(init.body)});
        assert.equal(target.origin, 'https://api.planetscale.com');
        assert.equal(init.headers.authorization, `Bearer ${token.PLANETSCALE_SERVICE_TOKEN}`);
        assert.equal(init.redirect, 'error');
        const body = typeof bodies[key] === 'function' ? bodies[key](target) : bodies[key];
        if (typeof body === 'number')
            return new Response(`{"message":"echo ${token.PLANETSCALE_SERVICE_TOKEN}"}`, {
                status: body,
            });
        if (body === undefined) return new Response('{"code":"not_found"}', {status: 404});
        return Response.json(body);
    };
    return {calls, fetcher};
}

test('service tokens are sent as Bearer tokens, older ones as id:token', () => {
    assert.equal(
        authorization(` ${token.PLANETSCALE_SERVICE_TOKEN} `),
        `Bearer ${token.PLANETSCALE_SERVICE_TOKEN}`,
    );
    assert.equal(
        authorization('abc123:pscale_tkn_0123456789abcdef'),
        'abc123:pscale_tkn_0123456789abcdef',
    );
    for (const value of ['', 'pscale_pw_0123456789abcdef', 'Bearer pscale_tkn_x', 'has spaces', 7])
        assert.throws(() => authorization(value), /service token is required/);
});

test('organizations and databases are listed without billing details, Vitess first', async () => {
    const {fetcher, calls} = api();
    const orgs = await account('account_organizations', {}, token, fetcher);
    assert.deepEqual(
        orgs.organizations.map((org) => org.name),
        ['acme', 'zeta'],
    );
    assert.equal(JSON.stringify(orgs).includes('hidden'), false);
    assert.equal(calls[0].search.get('per_page'), '100');
    const {databases} = await account('account_databases', {organization: 'acme'}, token, fetcher);
    assert.deepEqual(
        databases.map((item) => [item.name, item.supported]),
        [
            ['shop', true],
            ['warehouse', false],
        ],
    );
    assert.equal(databases[0].region, 'AWS eu-west-1 (Dublin)');
    await assert.rejects(
        account('account_databases', {organization: '../x'}, token, fetcher),
        /Invalid organization/,
    );
});

test('lists follow next_page and stop after ten pages', async () => {
    let pages = 0;
    const {fetcher} = api({
        'GET /v1/organizations': (url) => {
            pages++;
            const page = Number(url.searchParams.get('page'));
            return list([{name: `org-${page}`}], page + 1);
        },
    });
    const {organizations} = await account('account_organizations', {}, token, fetcher);
    assert.equal(pages, 10);
    assert.equal(organizations.length, 10);
});

test('branches put production first', async () => {
    const {fetcher} = api();
    const {branches} = await account(
        'account_branches',
        {organization: 'acme', database: 'shop'},
        token,
        fetcher,
    );
    assert.deepEqual(
        branches.map((branch) => [branch.name, branch.production]),
        [
            ['main', true],
            ['add-orders', false],
        ],
    );
});

test('import creates a branch password, verifies it and saves only metadata as secrets', async () => {
    const {fetcher, calls} = api();
    let verified;
    const imported = await account(
        'account_import',
        {organization: 'acme', database: 'shop', branch: 'main', role: 'reader'},
        token,
        fetcher,
        async (target) => {
            verified = target;
        },
    );
    const post = calls.find((call) => call.key.startsWith('POST'));
    assert.equal(post.body.role, 'reader');
    assert.match(post.body.name, /^tabularis-\d{8}t\d{6}z$/);
    assert.deepEqual(verified, {
        host: 'aws.connect.psdb.cloud',
        port: 3306,
        user: password.username,
        password: password.plain_text,
        database: 'shop',
        passwordId: 'pw123',
        passwordName: password.name,
        tls: true,
    });
    assert.equal(imported.name, 'shop · main');
    assert.deepEqual(imported.params, {
        driver: 'planetscale',
        host: 'aws.connect.psdb.cloud',
        port: 3306,
        username: password.username,
        password: password.plain_text,
        database: 'shop',
        ssl_mode: 'verify-full',
        save_in_keychain: true,
    });
    assert.deepEqual(imported.secrets, {
        PLANETSCALE_ORGANIZATION: 'acme',
        PLANETSCALE_DATABASE: 'shop',
        PLANETSCALE_BRANCH: 'main',
        PLANETSCALE_PRODUCTION: 'true',
        PLANETSCALE_ROLE: 'reader',
        PLANETSCALE_PASSWORD_NAME: password.name,
    });
    assert.equal(JSON.stringify(imported.secrets).includes('pscale_'), false);
    assert.deepEqual(imported.warnings, [
        'Safe migrations are on for this branch: schema changes must go through a deploy request.',
    ]);
});

test('writable production imports warn, and import refuses unsupported targets', async () => {
    const {fetcher} = api({[`POST ${base}/branches/main/passwords`]: {...password, role: 'admin'}});
    const imported = await account(
        'account_import',
        {organization: 'acme', database: 'shop', branch: 'main', role: 'admin'},
        token,
        fetcher,
        async () => undefined,
    );
    assert.match(imported.warnings[0], /production branch/);
    await assert.rejects(
        account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'main', role: 'owner'},
            token,
            fetcher,
        ),
        /reader, read\/write or admin/,
    );
    const postgres = api({[`GET ${base}`]: {...shop, kind: 'postgresql'}});
    await assert.rejects(
        account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'main', role: 'reader'},
            token,
            postgres.fetcher,
        ),
        /Postgres database/,
    );
    const asleep = api({[`GET ${base}`]: {...shop, state: 'sleeping'}});
    await assert.rejects(
        account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'main', role: 'reader'},
            token,
            asleep.fetcher,
        ),
        /asleep/,
    );
    const pending = api({[`GET ${base}/branches/main`]: {...main, ready: false}});
    await assert.rejects(
        account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'main', role: 'reader'},
            token,
            pending.fetcher,
        ),
        /not ready/,
    );
});

test('a refused login names the created password, and API errors never echo the token', async () => {
    const {fetcher} = api();
    await assert.rejects(
        account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'add-orders', role: 'readwriter'},
            token,
            fetcher,
            async () => {
                throw new Error('PlanetScale rejected the user name or password');
            },
        ),
        new RegExp(`rejected the user name.*${password.name} was created`),
    );
    for (const [status, pattern] of [
        [401, /invalid, expired or was deleted/],
        [403, /not allowed.*connect_production_read_only_branch/],
        [404, /did not find.*connect_production_read_only_branch/],
        [429, /rate limit/],
        [503, /unavailable \(HTTP 503\)/],
    ]) {
        const failing = api({[`POST ${base}/branches/main/passwords`]: status});
        const error = await account(
            'account_import',
            {organization: 'acme', database: 'shop', branch: 'main', role: 'reader'},
            token,
            failing.fetcher,
        ).catch((cause) => cause);
        assert.match(error.message, pattern);
        assert.equal(error.message.includes('pscale_tkn_'), false);
    }
});

test('password endpoints accept only PlanetScale hosts and well-formed users', () => {
    assert.equal(passwordEndpoint(password, 'shop').host, 'aws.connect.psdb.cloud');
    assert.equal(
        passwordEndpoint(
            {...password, access_host_url: 'mysql://us-east.connect.psdb.cloud'},
            'shop',
        ).host,
        'us-east.connect.psdb.cloud',
    );
    for (const host of [
        'evil.example',
        'psdb.cloud.evil.example',
        'aws.connect.psdb.cloud:3306',
        '',
    ])
        assert.throws(
            () => passwordEndpoint({...password, access_host_url: host}, 'shop'),
            /unexpected database host/,
        );
    assert.throws(() => passwordEndpoint({...password, username: 'a b'}, 'shop'), /user name/);
    assert.throws(
        () => passwordEndpoint({...password, plain_text: undefined}, 'shop'),
        /did not return/,
    );
    assert.equal(passwordName(new Date('2026-12-12T10:11:12.345Z')), 'tabularis-20261212t101112z');
});

test('overview combines the database, the bound branch and its keyspaces', async () => {
    const {fetcher} = api({
        [`GET ${base}/branches/main/keyspaces`]: list([
            {name: 'shop', sharded: false, shards: 1, replicas: 2, cluster_name: 'PS_10'},
        ]),
    });
    const overview = await account(
        'account_overview',
        {organization: 'acme', database: 'shop', branch: 'main'},
        token,
        fetcher,
    );
    assert.equal(overview.database.name, 'shop');
    assert.equal(overview.database.requireApproval, true);
    assert.equal(overview.branch.available, true);
    assert.equal(overview.branch.production, true);
    assert.deepEqual(overview.keyspaces.keyspaces, [
        {name: 'shop', sharded: false, shards: 1, replicas: 2, clusterSize: 'PS_10', ready: null},
    ]);
    const missing = api({[`GET ${base}/branches/main/keyspaces`]: 403});
    const partial = await account(
        'account_overview',
        {organization: 'acme', database: 'shop', branch: 'main'},
        token,
        missing.fetcher,
    );
    assert.equal(partial.keyspaces.available, false);
    assert.match(partial.keyspaces.reason, /read_branch/);
});

test('deploy requests list open requests and show their DDL operations', async () => {
    const request = {
        number: 4,
        branch: 'add-orders',
        into_branch: 'main',
        state: 'open',
        deployment_state: 'ready',
        approved: false,
        actor: {display_name: 'Ada'},
        notes: 'Adds orders',
        deployment: {deploy_check_errors: null},
    };
    const {fetcher, calls} = api({
        [`GET ${base}/deploy-requests`]: list([{...request, number: 2}, request]),
        [`GET ${base}/deploy-requests/4`]: request,
        [`GET ${base}/deploy-requests/4/operations`]: list([
            {
                keyspace_name: 'shop',
                table_name: 'orders',
                operation_name: 'create',
                ddl_statement: 'CREATE TABLE `orders` (`id` bigint)',
                state: 'pending',
                can_drop_data: false,
            },
        ]),
    });
    const listed = await account(
        'account_deploy_requests',
        {organization: 'acme', database: 'shop'},
        token,
        fetcher,
    );
    assert.deepEqual(
        listed.deployRequests.map((item) => item.number),
        [4, 2],
    );
    assert.equal(calls.at(-1).search.get('state'), 'open');
    const detail = await account(
        'account_deploy_request',
        {organization: 'acme', database: 'shop', number: 4},
        token,
        fetcher,
    );
    assert.equal(detail.deployRequest.notes, 'Adds orders');
    assert.equal(detail.operations.operations[0].ddl, 'CREATE TABLE `orders` (`id` bigint)');
    await assert.rejects(
        account(
            'account_deploy_request',
            {organization: 'acme', database: 'shop', number: '4'},
            token,
            fetcher,
        ),
        /deploy request number/,
    );
    const denied = api({[`GET ${base}/deploy-requests`]: 403});
    const unavailable = await account(
        'account_deploy_requests',
        {organization: 'acme', database: 'shop'},
        token,
        denied.fetcher,
    );
    assert.equal(unavailable.available, false);
    assert.match(unavailable.reason, /read_deploy_request/);
});

test('insights, schema health and backups degrade independently', async () => {
    const {fetcher, calls} = api({
        [`GET ${base}/branches/main/insights`]: list([
            {
                fingerprint: 'f1',
                statement_type: 'SELECT',
                normalized_sql: 'select * from orders where id = ?',
                query_count: 9,
                sum_total_duration_millis: 12.5,
                p99_latency: 3,
            },
        ]),
        [`GET ${base}/schema-recommendations`]: list([
            {
                number: 1,
                title: 'Drop unused index',
                recommendation_type: 'unused_index',
                table_name: 'orders',
                ddl_statement: 'ALTER TABLE orders DROP INDEX idx',
            },
        ]),
        [`GET ${base}/branches/main/schema/lint`]: 403,
        [`GET ${base}/branches/main/backups`]: list([
            {
                id: 'b1',
                name: 'older',
                state: 'success',
                size: 10,
                created_at: '2026-01-01T00:00:00Z',
            },
            {
                id: 'b2',
                name: 'newer',
                state: 'success',
                size: 20,
                created_at: '2026-02-01T00:00:00Z',
                backup_policy: {display_name: 'Daily'},
            },
        ]),
    });
    const scope = {organization: 'acme', database: 'shop', branch: 'main'};
    const insights = await account('account_insights', {...scope, period: '7d'}, token, fetcher);
    assert.equal(insights.period, '7d');
    assert.equal(insights.queries[0].sql, 'select * from orders where id = ?');
    const insightCall = calls.find((call) => call.key.endsWith('/insights'));
    assert.equal(insightCall.search.get('sort'), 'totalTime');
    assert.equal(
        (await account('account_insights', {...scope, period: '1y'}, token, fetcher)).period,
        '1d',
    );
    const health = await account('account_schema_health', scope, token, fetcher);
    assert.equal(health.recommendations.items[0].type, 'unused_index');
    assert.equal(health.lint.available, false);
    const backups = await account('account_backups', scope, token, fetcher);
    assert.deepEqual(
        backups.backups.map((item) => [item.name, item.policy]),
        [
            ['newer', 'Daily'],
            ['older', null],
        ],
    );
});

test('a revoked token fails the whole request instead of looking unavailable', async () => {
    const {fetcher} = api({[`GET ${base}/branches/main/backups`]: 401});
    await assert.rejects(
        account(
            'account_backups',
            {organization: 'acme', database: 'shop', branch: 'main'},
            token,
            fetcher,
        ),
        /invalid, expired/,
    );
});

test('the API client refuses paths outside /v1 and oversized responses', async () => {
    const client = apiClient(
        token.PLANETSCALE_SERVICE_TOKEN,
        async () =>
            new Response('x'.repeat(10), {headers: {'content-length': String(9 * 1024 * 1024)}}),
    );
    await assert.rejects(client.get('/v2/anything'), /Invalid PlanetScale API path/);
    await assert.rejects(client.get('/v1/organizations'), /too large/);
    const broken = apiClient(token.PLANETSCALE_SERVICE_TOKEN, async () => new Response('<html>'));
    await assert.rejects(broken.get('/v1/organizations'), /invalid JSON/);
    const offline = apiClient(token.PLANETSCALE_SERVICE_TOKEN, async () => {
        throw new TypeError('fetch failed');
    });
    await assert.rejects(offline.get('/v1/organizations'), /could not be reached/);
});
