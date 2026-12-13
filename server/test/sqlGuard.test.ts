import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareReadOnly, SqlRejected } from '../src/sqlGuard.js';

test('allows a single select, including replace() and the word drop inside a string', () => {
  const word = prepareReadOnly("SELECT COUNT(*) AS n FROM entries WHERE message LIKE '%drop table%'");
  assert.match(word.sql, /drop table/);
  assert.equal(word.usesSession, false);

  const fn = prepareReadOnly('SELECT replace(message, \'a\', \'b\') AS message FROM entries LIMIT 5');
  assert.match(fn.sql, /replace\(/);
  assert.match(fn.sql, /LIMIT 5/);
  assert.doesNotMatch(fn.sql, /LIMIT 201/);
});

test('binds $session only when it is a real parameter', () => {
  const query = prepareReadOnly('SELECT * FROM entries WHERE session_id = $session');
  assert.equal(query.usesSession, true);
  assert.match(query.sql, /LIMIT 201/);

  const literal = prepareReadOnly("SELECT '$session' AS label");
  assert.equal(literal.usesSession, false);
});

test('strips comments and rejects writes', () => {
  const commented = prepareReadOnly('/* delete */\nSELECT 1 -- drop table entries');
  assert.match(commented.sql, /^SELECT 1/);
  assert.doesNotMatch(commented.sql, /drop/i);

  const rejected = [
    'DROP TABLE entries',
    'INSERT INTO sessions (id, name, created_at) VALUES (\'a\', \'b\', \'c\')',
    'SELECT 1; DELETE FROM entries',
    "WITH x AS (SELECT 1) INSERT INTO sessions (id) VALUES ('a')",
    'PRAGMA journal_mode',
  ];
  for (const sql of rejected) {
    assert.throws(() => prepareReadOnly(sql), SqlRejected);
  }
});
