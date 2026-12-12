import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cell, encodeBlob, MAX_BLOB_PREVIEW_SIZE, writeValue} from '../dist/values.js';
import {buildMutation} from '../dist/mutations.js';
import {defaultSql, onUpdate, stringLiteral, tableColumn} from '../dist/columns.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('binary cells use the host wire format with a bounded preview', () => {
    assert.equal(encodeBlob(png), `BLOB:8:image/png:${png.toString('base64')}`);
    const large = Buffer.alloc(MAX_BLOB_PREVIEW_SIZE + 5, 1);
    const [, size, mime, data] = encodeBlob(large).split(':');
    assert.equal(Number(size), large.length);
    assert.equal(mime, 'application/octet-stream');
    assert.equal(Buffer.from(data, 'base64').length, MAX_BLOB_PREVIEW_SIZE);
    assert.equal(cell(Buffer.from([0x01, 0x02]), {columnType: 16}), 258);
    assert.equal(
        cell(Buffer.from([0xff, 0, 0, 0, 0, 0, 0, 1]), {columnType: 16}),
        '18374686479671623681',
    );
    assert.equal(cell('text'), 'text');
    assert.deepEqual(cell({a: 1}), {a: 1});
});

test('writes decode complete wire values, refuse previews and serialize JSON', async () => {
    assert.deepEqual(await writeValue(encodeBlob(png)), png);
    const large = Buffer.alloc(MAX_BLOB_PREVIEW_SIZE + 1, 2);
    await assert.rejects(writeValue(encodeBlob(large)), /truncated preview/);
    assert.equal(await writeValue({a: [1, 2]}), '{"a":[1,2]}');
    assert.equal(await writeValue([1, 2]), '[1,2]');
    assert.equal(await writeValue(null), null);
    assert.equal(await writeValue(undefined), null);
    assert.equal(await writeValue('BLOB is a word'), 'BLOB is a word');
    const folder = await mkdtemp(join(tmpdir(), 'planetscale-blob-'));
    try {
        const file = join(folder, 'image.png');
        await writeFile(file, png);
        assert.deepEqual(await writeValue(`BLOB_FILE_REF:8:image/png:${file}`), png);
        await assert.rejects(
            writeValue(`BLOB_FILE_REF:8:image/png:${file}`, 4),
            /maximum BLOB size/,
        );
        await assert.rejects(
            writeValue(`BLOB_FILE_REF:8:image/png:${folder}/missing`),
            /cannot be read/,
        );
    } finally {
        await rm(folder, {recursive: true, force: true});
    }
});

test('row edits are parameterized, quoted and NULL-safe', async () => {
    assert.deepEqual(
        await buildMutation(
            'insert_record',
            {table: 'or`ders', data: {id: 1, meta: {a: 1}}},
            'shop',
        ),
        {sql: 'INSERT INTO `shop`.`or``ders` (`id`, `meta`) VALUES (?, ?)', values: [1, '{"a":1}']},
    );
    assert.deepEqual(
        await buildMutation(
            'update_record',
            {table: 't', pk_map: {id: 1, tenant: null}, col_name: 'name', new_val: 'x'},
            'db',
        ),
        {
            sql: 'UPDATE `db`.`t` SET `name` = ? WHERE `id` <=> ? AND `tenant` <=> ?',
            values: ['x', 1, null],
        },
    );
    assert.deepEqual(await buildMutation('delete_record', {table: 't', pk_map: {id: 2}}, 'db'), {
        sql: 'DELETE FROM `db`.`t` WHERE `id` <=> ?',
        values: [2],
    });
    await assert.rejects(
        buildMutation('delete_record', {table: 't', pk_map: {}}, 'db'),
        /non-empty/,
    );
    await assert.rejects(
        buildMutation('drop_table', {table: 't', pk_map: {id: 1}}, 'db'),
        /Unsupported/,
    );
});

test('column metadata matches the built-in MySQL driver', () => {
    const flags = {noBackslashEscapes: false};
    assert.equal(defaultSql('new', '', 'varchar', flags), "'new'");
    assert.equal(defaultSql("it's", '', 'varchar', {noBackslashEscapes: true}), "'it''s'");
    assert.equal(
        defaultSql('CURRENT_TIMESTAMP', 'DEFAULT_GENERATED', 'timestamp', flags),
        'CURRENT_TIMESTAMP',
    );
    assert.equal(defaultSql('uuid()', 'DEFAULT_GENERATED', 'char', flags), '(uuid())');
    assert.equal(
        defaultSql("concat(_utf8mb4\\'a\\')", 'DEFAULT_GENERATED', 'varchar', flags),
        "(concat(_utf8mb4'a'))",
    );
    assert.equal(defaultSql("b'1'", '', 'bit', flags), "b'1'");
    assert.equal(defaultSql(null, '', 'int', flags), null);
    assert.equal(stringLiteral('a\nb', false), "'a\\nb'");
    assert.equal(onUpdate('DEFAULT_GENERATED on update CURRENT_TIMESTAMP'), 'CURRENT_TIMESTAMP');
    assert.deepEqual(
        tableColumn(
            {
                name: 'status',
                data_type: 'enum',
                column_type: "enum('a','b')",
                column_key: '',
                is_nullable: 'NO',
                extra: '',
                column_default: 'a',
                character_maximum_length: 1,
                numeric_precision: null,
                numeric_scale: null,
                comment: null,
            },
            flags,
        ),
        {
            name: 'status',
            data_type: "enum('a','b')",
            is_pk: false,
            is_nullable: false,
            is_auto_increment: false,
            is_generated: false,
            default_value: 'a',
            character_maximum_length: 1,
            default_sql: "'a'",
        },
    );
    const id = tableColumn(
        {
            name: 'id',
            data_type: 'bigint',
            column_type: 'bigint unsigned',
            column_key: 'PRI',
            is_nullable: 'NO',
            extra: 'auto_increment',
            column_default: null,
            character_maximum_length: null,
            numeric_precision: 20,
            numeric_scale: 0,
            comment: Buffer.from('Row id'),
        },
        flags,
    );
    assert.equal(id.full_type, 'bigint unsigned');
    assert.equal(id.is_pk, true);
    assert.equal(id.is_auto_increment, true);
    assert.equal(id.comment, 'Row id');
    assert.equal('default_sql' in id, false);
});
