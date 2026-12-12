import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from './rpc.mjs';

/**
 * End-to-end checks against a real server, through the stdio driver like the host uses it.
 * Opt in with MYSQL_TEST_URL=mysql://user:password@127.0.0.1:port/database. The server must
 * be on a loopback address: TLS is skipped only there, with ssl_mode "disable".
 * Set MYSQL_TEST_FLAVOR=vitess for a Vitess test server, which has no triggers or routines.
 */
const url = process.env.MYSQL_TEST_URL ? new URL(process.env.MYSQL_TEST_URL) : null;
const vitess = process.env.MYSQL_TEST_FLAVOR === 'vitess';
const skip = url ? false : 'set MYSQL_TEST_URL to run the MySQL integration tests';
const params = url && {
    driver: 'planetscale',
    host: url.hostname,
    port: Number(url.port || 3306),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    ssl_mode: 'disable',
};
const database = params?.database;

const setup = `
DROP VIEW IF EXISTS customer_orders;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS customers;
CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL DEFAULT 'new' COMMENT 'Display name',
  email VARCHAR(255) UNIQUE,
  avatar BLOB,
  flags BIT(8),
  meta JSON,
  balance DECIMAL(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) COMMENT='People who order';
CREATE TABLE orders (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NOT NULL,
  status ENUM('new','paid') NOT NULL DEFAULT 'new',
  total DECIMAL(10,2),
  INDEX idx_status_total (status, total)${vitess ? '' : ',\n  CONSTRAINT fk_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE'}
);
INSERT INTO customers (name, email, flags, meta, balance) VALUES
${Array.from({length: 25}, (_, index) => `('Customer ${index + 1}', 'c${index + 1}@example.com', b'101', '{"tier": ${index % 3}}', ${index}.50)`).join(',\n')};
INSERT INTO orders (customer_id, status, total) VALUES (1, 'paid', 10.00), (1, 'new', 5.50), (2, 'paid', 7.25);
CREATE VIEW customer_orders AS SELECT c.name, COUNT(o.id) AS orders FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.name;
`;

test('a real MySQL server works through the stdio driver', {skip}, async (t) => {
    const plugin = start();
    const call = (method, args = {}) => plugin.call(method, {params, ...args});
    t.after(() => plugin.close());

    await t.test('connects and sets up fixtures in one multi-statement script', async () => {
        assert.deepEqual(await call('test_connection'), {success: true});
        const result = await call('execute_query', {query: setup});
        assert.ok(result.additional_results.length > 5);
        assert.ok((await call('get_databases')).includes(database));
        assert.equal((await call('get_databases')).includes('mysql'), false);
    });

    await t.test('reads tables, columns, indexes and foreign keys', async () => {
        const tables = await call('get_tables', {schema: database});
        assert.deepEqual(
            tables.filter((table) => ['customers', 'orders'].includes(table.name)),
            [
                {name: 'customers', comment: 'People who order'},
                {name: 'orders', comment: null},
            ],
        );
        const columns = Object.fromEntries(
            (await call('get_columns', {schema: database, table: 'customers'})).map((column) => [
                column.name,
                column,
            ]),
        );
        assert.equal(columns.id.is_pk, true);
        assert.equal(columns.id.is_auto_increment, true);
        assert.equal(columns.id.full_type, 'bigint unsigned');
        assert.equal(columns.name.default_sql, "'new'");
        assert.equal(columns.name.comment, 'Display name');
        assert.equal(columns.name.character_maximum_length, 100);
        assert.equal(columns.balance.numeric_precision, 10);
        assert.equal(columns.balance.numeric_scale, 2);
        assert.equal(columns.created_at.default_sql, 'CURRENT_TIMESTAMP');
        assert.equal(columns.created_at.on_update, 'CURRENT_TIMESTAMP');
        const status = (await call('get_columns', {schema: database, table: 'orders'})).find(
            (column) => column.name === 'status',
        );
        assert.equal(status.data_type, "enum('new','paid')");
        const indexes = await call('get_indexes', {schema: database, table: 'orders'});
        assert.deepEqual(
            indexes
                .filter((index) => index.name === 'idx_status_total')
                .map((index) => [index.column_name, index.seq_in_index]),
            [
                ['status', 1],
                ['total', 2],
            ],
        );
        assert.ok(indexes.some((index) => index.is_primary));
        if (!vitess) {
            assert.deepEqual(await call('get_foreign_keys', {schema: database, table: 'orders'}), [
                {
                    name: 'fk_customer',
                    column_name: 'customer_id',
                    ref_table: 'customers',
                    ref_column: 'id',
                    on_update: 'NO ACTION',
                    on_delete: 'CASCADE',
                    seq_in_fk: 1,
                },
            ]);
        }
        const snapshot = await call('get_schema_snapshot', {schema: database});
        const orders = snapshot.find((table) => table.name === 'orders');
        assert.equal(orders.columns.length, 4);
        assert.equal(orders.foreign_keys.length, vitess ? 0 : 1);
        const batch = await call('get_all_columns_batch', {schema: database});
        assert.equal(batch.customers.length, 8);
    });

    await t.test('pages a SELECT on the server and windows everything else', async () => {
        const query = 'SELECT id, name FROM customers ORDER BY id';
        const first = await call('execute_query', {query, limit: 10, page: 1});
        assert.equal(first.rows.length, 10);
        assert.deepEqual(first.pagination, {
            page: 1,
            page_size: 10,
            total_rows: null,
            has_more: true,
        });
        const last = await call('execute_query', {query: `${query};`, limit: 10, page: 3});
        assert.deepEqual(
            last.rows.map((row) => Number(row[0])),
            [21, 22, 23, 24, 25],
        );
        assert.equal(last.pagination.has_more, false);
        const limited = await call('execute_query', {
            query: 'SELECT id FROM customers ORDER BY id LIMIT 12',
            limit: 10,
            page: 2,
        });
        assert.deepEqual(limited.pagination, {
            page: 2,
            page_size: 10,
            total_rows: 12,
            has_more: false,
        });
        assert.equal(limited.rows.length, 2);
        const unpaged = await call('execute_query', {query});
        assert.equal(unpaged.rows.length, 25);
        assert.equal(unpaged.pagination, null);
    });

    await t.test('returns every result set of a script, with affected rows', async () => {
        const result = await call('execute_query', {
            query: "SELECT 1 AS a; UPDATE customers SET name = name WHERE id <= 3; UPDATE customers SET balance = balance + 1 WHERE id = 1; SELECT 'b' AS b",
        });
        assert.deepEqual(result.columns, ['a']);
        assert.deepEqual(
            result.additional_results.map((item) => [item.columns, item.affected_rows]),
            [
                // Matched rows, like the MySQL client's CLIENT_FOUND_ROWS: a grid edit that
                // stores the same value still reports the row it found.
                [[], 3],
                [[], 1],
                [['b'], 0],
            ],
        );
    });

    await t.test('converts binary, bit, JSON, decimal and date values', async () => {
        const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
        await call('update_record', {
            schema: database,
            table: 'customers',
            pk_map: {id: 2},
            col_name: 'avatar',
            new_val: `BLOB:${png.length}:image/png:${png.toString('base64')}`,
        });
        const {columns, rows} = await call('execute_query', {
            query: 'SELECT avatar, flags, meta, balance, created_at, id FROM customers WHERE id = 2',
        });
        const row = Object.fromEntries(columns.map((column, index) => [column, rows[0][index]]));
        assert.equal(row.avatar, `BLOB:7:image/png:${png.toString('base64')}`);
        assert.equal(row.flags, 5);
        assert.deepEqual(row.meta, {tier: 1});
        assert.equal(row.balance, '1.50');
        assert.match(row.created_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
        assert.equal(row.id, 2);
    });

    await t.test('inserts, updates and deletes rows by key', async () => {
        assert.equal(
            await call('insert_record', {
                schema: database,
                table: 'customers',
                data: {name: 'Inserted', email: 'new@example.com', meta: {tier: 9}},
            }),
            1,
        );
        const [[id]] = (
            await call('execute_query', {
                query: "SELECT id FROM customers WHERE email = 'new@example.com'",
            })
        ).rows;
        assert.equal(
            await call('update_record', {
                schema: database,
                table: 'customers',
                pk_map: {id},
                col_name: 'name',
                new_val: "O'Brien",
            }),
            1,
        );
        const [[meta, name]] = (
            await call('execute_query', {
                query: `SELECT meta, name FROM customers WHERE id = ${id}`,
            })
        ).rows;
        assert.deepEqual(meta, {tier: 9});
        assert.equal(name, "O'Brien");
        assert.equal(
            await call('delete_record', {schema: database, table: 'customers', pk_map: {id}}),
            1,
        );
    });

    await t.test('reads views, and routines and triggers where the server has them', async () => {
        assert.deepEqual(
            (await call('get_views', {schema: database})).map((view) => view.name),
            ['customer_orders'],
        );
        assert.match(
            await call('get_view_definition', {schema: database, view_name: 'customer_orders'}),
            /select/i,
        );
        assert.deepEqual(
            (await call('get_view_columns', {schema: database, view_name: 'customer_orders'})).map(
                (column) => column.name,
            ),
            ['name', 'orders'],
        );
        if (vitess) return;
        await call('execute_query', {
            query: 'DROP PROCEDURE IF EXISTS add_bonus; DROP FUNCTION IF EXISTS twice; DROP TRIGGER IF EXISTS orders_total',
        });
        await call('execute_query', {
            query: 'CREATE PROCEDURE add_bonus(IN amount DECIMAL(10,2), OUT updated INT) BEGIN UPDATE customers SET balance = balance + amount; SET updated = ROW_COUNT(); END',
        });
        await call('execute_query', {
            query: 'CREATE FUNCTION twice(x INT) RETURNS INT DETERMINISTIC RETURN x * 2',
        });
        await call('execute_query', {
            query: 'CREATE TRIGGER orders_total BEFORE INSERT ON orders FOR EACH ROW SET NEW.total = COALESCE(NEW.total, 0)',
        });
        const routines = await call('get_routines', {schema: database});
        assert.deepEqual(
            routines.map((routine) => [routine.name, routine.routine_type]),
            [
                ['add_bonus', 'PROCEDURE'],
                ['twice', 'FUNCTION'],
            ],
        );
        assert.deepEqual(
            (await call('get_routine_parameters', {schema: database, routine_name: 'twice'})).map(
                (parameter) => [parameter.name, parameter.mode],
            ),
            [
                ['', 'OUT'],
                ['x', 'IN'],
            ],
        );
        assert.match(
            await call('get_routine_definition', {
                schema: database,
                routine_name: 'add_bonus',
                routine_type: 'PROCEDURE',
            }),
            /CREATE .*PROCEDURE `add_bonus`/,
        );
        assert.deepEqual(await call('get_triggers', {schema: database}), [
            {
                name: 'orders_total',
                table_name: 'orders',
                event: 'INSERT',
                timing: 'BEFORE',
                definition: null,
            },
        ]);
        assert.match(
            await call('get_trigger_definition', {schema: database, trigger_name: 'orders_total'}),
            /CREATE .*TRIGGER `orders_total`/,
        );
    });

    await t.test('explains queries with and without ANALYZE', async () => {
        const query = "SELECT * FROM orders WHERE status = 'paid';";
        const estimated = await call('explain_query', {schema: database, query, analyze: false});
        assert.equal(estimated.original_query, "SELECT * FROM orders WHERE status = 'paid'");
        assert.ok(estimated.root);
        const analyzed = await call('explain_query', {schema: database, query, analyze: true});
        assert.ok(analyzed.root);
    });

    await t.test('a cancel notification stops a running statement', async () => {
        const id = plugin.nextId();
        const started = Date.now();
        const running = call('execute_query', {query: 'SELECT SLEEP(20)'});
        await new Promise((resolve) => setTimeout(resolve, 500));
        plugin.notify('cancel', {id});
        await assert.rejects(running, /cancelled/);
        assert.ok(Date.now() - started < 5000);
        if (!vitess) {
            // KILL QUERY stopped it on the server too, not just in the plugin.
            const {rows} = await call('execute_query', {
                query: "SELECT COUNT(*) FROM information_schema.processlist WHERE info = 'SELECT SLEEP(20)'",
            });
            assert.equal(Number(rows[0][0]), 0);
        }
        assert.deepEqual(await call('test_connection'), {success: true});
    });

    await t.test('connection failures use fixed messages', async () => {
        // vttestserver accepts any credentials, so only MySQL can refuse a password.
        if (!vitess)
            await assert.rejects(
                plugin.call('test_connection', {params: {...params, password: 'pscale_pw_wrong'}}),
                (error) =>
                    /rejected the user name or password/.test(error.message) &&
                    !error.message.includes('pscale_pw_'),
            );
        await assert.rejects(
            plugin.call('test_connection', {
                params: {...params, ssl_mode: 'require', host: 'localhost'},
            }),
            /TLS|certificate|Could not connect/,
        );
    });
});
