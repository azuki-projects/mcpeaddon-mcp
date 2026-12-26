'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeProjectPath, resolveSafeDiskPath } = require('../src/utils/paths');

test('normalizes valid relative paths', () => {
  assert.equal(normalizeProjectPath('behavior_pack/blocks/ore.json'), 'behavior_pack/blocks/ore.json');
  assert.equal(normalizeProjectPath('./resource_pack\\textures\\a.png'), 'resource_pack/textures/a.png');
  assert.equal(normalizeProjectPath('behavior_pack/functions/'), 'behavior_pack/functions');
});

test('blocks path traversal and absolute paths', () => {
  assert.throws(() => normalizeProjectPath('../secret.txt'));
  assert.throws(() => normalizeProjectPath('behavior_pack/../../etc/passwd'));
  assert.throws(() => normalizeProjectPath('/etc/passwd'));
  assert.throws(() => normalizeProjectPath('C:\\Windows\\System32'));
  assert.throws(() => normalizeProjectPath('bad\0file.json'));
});

test('blocks reserved OS filenames', () => {
  assert.throws(() => normalizeProjectPath('behavior_pack/CON.json'));
  assert.throws(() => normalizeProjectPath('nul'));
});

test('resolveSafeDiskPath stays confined inside base directory', () => {
  const safe = resolveSafeDiskPath('/tmp/project_root', 'behavior_pack/manifest.json');
  assert.ok(safe.startsWith('/tmp/project_root/'));
  assert.throws(() => resolveSafeDiskPath('/tmp/project_root', '../escape.txt'));
});
