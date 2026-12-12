import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleLine, redact} from '../dist/rpc.js';
import {start} from './rpc.mjs';

test('the stdio driver answers lifecycle requests and rejects unknown methods', async () => {
    const plugin = start();
    try {
        assert.equal(await plugin.call('initialize'), null);
        assert.equal(await plugin.call('ping'), null);
        await assert.rejects(plugin.call('unknown_method'), {
            code: -32601,
            message: /Method not found/,
        });
    } finally {
        plugin.close();
    }
});

test('malformed envelopes return parse and invalid-request errors', async () => {
    const handlers = new Map([['ping', async () => null]]);
    const parse = JSON.parse(await handleLine('{not json', handlers));
    assert.equal(parse.error.code, -32700);
    const invalid = JSON.parse(
        await handleLine('{"jsonrpc":"1.0","id":4,"method":"ping"}', handlers),
    );
    assert.equal(invalid.error.code, -32600);
    assert.equal(await handleLine('   ', handlers), null);
});

test('notifications get no reply, and cancel aborts the request it names', async () => {
    const inflight = new Map();
    let release;
    const handlers = new Map([
        [
            'slow',
            (_params, signal) =>
                new Promise((resolve, reject) => {
                    release = resolve;
                    signal.addEventListener('abort', () => reject(new Error('Query cancelled')));
                }),
        ],
    ]);
    const running = handleLine('{"jsonrpc":"2.0","id":7,"method":"slow"}', handlers, inflight);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(inflight.size, 1);
    assert.equal(
        await handleLine(
            '{"jsonrpc":"2.0","method":"cancel","params":{"id":8}}',
            handlers,
            inflight,
        ),
        null,
    );
    assert.equal(
        await handleLine(
            '{"jsonrpc":"2.0","method":"cancel","params":{"id":7}}',
            handlers,
            inflight,
        ),
        null,
    );
    const response = JSON.parse(await running);
    assert.equal(response.id, 7);
    assert.match(response.error.message, /cancelled/);
    assert.equal(inflight.size, 0);
    assert.equal(
        await handleLine('{"jsonrpc":"2.0","method":"unknown"}', handlers, inflight),
        null,
    );
    release?.();
});

test('error messages never carry connection URIs, service tokens or passwords', () => {
    const message = redact(
        'failed mysql://user:pscale_pw_secret@aws.connect.psdb.cloud/db with pscale_tkn_0123456789abcdef and abc123def456:pscale_tkn_abcdefghijklmnop and pscale_pw_ABCdef_123 and pscale_oauth_xyz0123456789',
    );
    assert.doesNotMatch(message, /pscale_pw_|pscale_tkn_|pscale_oauth_|abc123def456|psdb\.cloud/);
});
