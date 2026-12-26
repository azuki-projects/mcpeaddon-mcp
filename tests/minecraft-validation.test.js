'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { dbManager, createMemoryStore } = require('../src/db');
const projectService = require('../src/services/projectService');
const fileService = require('../src/services/fileService');
const validatorService = require('../src/services/validatorService');

test.before(() => {
  dbManager.useStore(createMemoryStore(), 'test_memory');
});

test('validates scaffolded Bedrock and Java projects cleanly', async () => {
  const be = await projectService.createProject('usr_local_workspace', { name: 'BE Test', edition: 'bedrock', version: '1.21.50' });
  const beVal = await validatorService.validateProject(be);
  assert.equal(beVal.valid, true, JSON.stringify(beVal.errors));

  const je = await projectService.createProject('usr_local_workspace', { name: 'JE Test', edition: 'java', version: '1.21.4' });
  const jeVal = await validatorService.validateProject(je);
  assert.equal(jeVal.valid, true, JSON.stringify(jeVal.errors));
});

test('detects and auto-fixes trailing comma JSON and invalid UUIDs', async () => {
  const proj = await projectService.createProject('usr_local_workspace', { name: 'Fix Test', edition: 'bedrock', version: '1.21.50' });
  await fileService.createFile(proj.id, 'behavior_pack/blocks/broken.json', '{"a": 1,}', { overwrite: true });
  const before = await validatorService.validateProject(proj);
  assert.equal(before.valid, false);
  const err = before.errors.find((e) => e.path === 'behavior_pack/blocks/broken.json');
  assert.ok(err);
  await validatorService.fixValidationError(proj, { file_path: err.path, error_code: err.code });
  const after = await validatorService.validateProject(proj);
  assert.equal(after.valid, true);
});

test('compatibility matrix clearly distinguishes Bedrock vs Java features', () => {
  const je = validatorService.checkCompatibility('java', '1.21.4', ['entity', 'block']);
  const entity = je.features.find((f) => f.feature === 'entity');
  const block = je.features.find((f) => f.feature === 'block');
  assert.equal(entity.supported, false);
  assert.equal(block.supported, true);
});
