'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateMongoUri, extractDbNameFromUri, dbManager } = require('../src/db');
const { redactSecrets } = require('../src/utils/logger');

test('validates MongoDB URI format and extracts database name', () => {
  assert.throws(() => validateMongoUri(''));
  assert.throws(() => validateMongoUri('postgres://localhost/db'));
  const uri = 'mongodb+srv://user:secret@cluster0.example.net/my_mod_db?retryWrites=true';
  assert.equal(validateMongoUri(uri), uri);
  assert.equal(extractDbNameFromUri(uri), 'my_mod_db');
  assert.equal(extractDbNameFromUri('mongodb://127.0.0.1:27017'), 'blockforge_studio');
});

test('redacts MongoDB credentials from logs', () => {
  const raw = 'Failed connecting to mongodb+srv://admin:topsecret@host.net/db';
  const safe = redactSecrets(raw);
  assert.ok(!safe.includes('topsecret'));
  assert.ok(safe.includes('mongodb://[REDACTED]'));
});

test('connect rejects cleanly when allowLocalFallback is false and DB missing', async () => {
  await assert.rejects(() => dbManager.connect({ uri: '', allowLocalFallback: false }));
});
