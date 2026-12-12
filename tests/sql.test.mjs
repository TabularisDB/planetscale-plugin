import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageableSelect, singleStatement, splitStatements} from '../dist/sql.js';

test('a lone SELECT is pageable without its terminator and trailing comments', () => {
    assert.equal(pageableSelect('SELECT * FROM users'), 'SELECT * FROM users');
    assert.equal(pageableSelect('  select id from t;  -- done\n'), 'select id from t');
    assert.equal(pageableSelect('SELECT 1 # note'), 'SELECT 1');
    assert.equal(pageableSelect('SELECT 1 /* trailing */ ;'), 'SELECT 1');
    assert.equal(
        pageableSelect('WITH x AS (SELECT 1 AS a LIMIT 5) SELECT * FROM x ORDER BY a'),
        'WITH x AS (SELECT 1 AS a LIMIT 5) SELECT * FROM x ORDER BY a',
    );
    assert.equal(
        pageableSelect('SELECT a FROM t UNION ALL SELECT b FROM u'),
        'SELECT a FROM t UNION ALL SELECT b FROM u',
    );
});

test('statements that a LIMIT would change or break are streamed instead', () => {
    for (const sql of [
        'SELECT * FROM t LIMIT 10',
        'SELECT * FROM t LIMIT 10, 5',
        'SELECT * FROM t FOR UPDATE',
        'SELECT * FROM t LOCK IN SHARE MODE',
        'SELECT 1 INTO @x',
        'SELECT 1; SELECT 2',
        '(SELECT 1) UNION (SELECT 2)',
        'WITH x AS (SELECT 1) UPDATE t JOIN x SET t.a = 1',
        'UPDATE t SET a = 1',
        'SHOW TABLES',
        'EXPLAIN SELECT 1',
        'SELECT /*! STRAIGHT_JOIN */ * FROM a, b',
        "SELECT 'unterminated",
        'SELECT 1 /* unterminated',
        '',
    ])
        assert.equal(pageableSelect(sql), null, sql);
});

test('strings, identifiers and comments hide keywords and semicolons', () => {
    assert.equal(
        pageableSelect('SELECT \'a; LIMIT 1\', "b\\"; FOR", `c``; INTO` FROM t -- LIMIT 1'),
        'SELECT \'a; LIMIT 1\', "b\\"; FOR", `c``; INTO` FROM t',
    );
    assert.equal(pageableSelect("SELECT 'it''s' AS x"), "SELECT 'it''s' AS x");
    assert.equal(pageableSelect('SELECT 1 --not-a-comment'), 'SELECT 1 --not-a-comment');
    assert.equal(splitStatements('SELECT 1;;SELECT 2;').length, 2);
    assert.equal(splitStatements('SELECT (1; 2)').length, 1);
});

test('singleStatement returns the statement text only for one statement', () => {
    assert.equal(singleStatement('SELECT 1;  '), 'SELECT 1');
    assert.equal(singleStatement('SELECT 1; SELECT 2'), null);
});
