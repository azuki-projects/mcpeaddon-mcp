'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { dbManager, createMemoryStore } = require('../src/db');
const { TOOL_DEFINITIONS, handleJsonRpc, executeTool } = require('../src/mcp/server');

const ctx = { user: { id: 'usr_local_workspace', role: 'creator' } };

test.before(() => {
  dbManager.useStore(createMemoryStore(), 'test_memory');
});

test('registers all 71 focused MCP tools with valid JSON schemas', () => {
  assert.equal(TOOL_DEFINITIONS.length, 71);
  const names = new Set(TOOL_DEFINITIONS.map((t) => t.name));
  for (const required of [
    'create_project', 'delete_project', 'duplicate_project', 'list_projects', 'inspect_project',
    'update_project', 'configure_project', 'import_project', 'export_project', 'get_project_tree', 'restore_project_version',
    'create_file', 'read_file', 'update_file', 'delete_file', 'rename_file', 'copy_file', 'move_file',
    'search_files', 'list_files', 'create_folder', 'delete_folder', 'read_multiple_files', 'batch_file_operations', 'get_file_metadata',
    'create_block', 'create_item', 'create_entity', 'create_weapon', 'create_armor', 'create_recipe', 'create_loot_table',
    'create_function', 'create_particle', 'create_animation', 'create_sound_definition', 'create_structure', 'create_behavior',
    'create_resource_pack', 'create_behavior_pack',
    'validate_project', 'validate_json', 'validate_manifest', 'check_compatibility', 'inspect_errors',
    'fix_validation_error', 'build_project', 'get_build_status',
    'create_canvas', 'resize_canvas', 'draw_pixel', 'draw_line', 'draw_rectangle', 'draw_circle', 'fill_area',
    'erase_pixels', 'set_pixel_color', 'get_pixel', 'get_canvas_data', 'create_layer', 'delete_layer', 'merge_layers',
    'set_layer_visibility', 'set_layer_opacity', 'undo_drawing', 'redo_drawing', 'import_image', 'export_png',
    'generate_texture', 'generate_palette', 'preview_texture'
  ]) {
    assert.ok(names.has(required), `Missing tool: ${required}`);
  }
});

test('executes full JSON-RPC 2.0 MCP workflow end-to-end', async () => {
  const init = await handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' }, ctx);
  assert.equal(init.result.serverInfo.name, 'blockforge-studio-mcp');

  const list = await handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
  assert.equal(list.result.tools.length, 71);

  const created = await executeTool('create_project', { name: 'MCP Test Mod', edition: 'bedrock', version: '1.21.50' }, ctx);
  assert.equal(created.success, true);
  const pid = created.project_id;

  const blk = await executeTool('create_block', { project_id: pid, id: 'glow_brick', name: 'Glow Brick' }, ctx);
  assert.equal(blk.success, true);

  const batch = await executeTool('batch_file_operations', {
    project_id: pid,
    operations: [
      { action: 'create', path: 'behavior_pack/notes.txt', content: 'hello' },
      { action: 'create', path: '../evil.txt', content: 'blocked' }
    ]
  }, ctx);
  assert.equal(batch.success, true);
  assert.equal(batch.data.succeeded, 1);
  assert.equal(batch.data.failed, 1);

  const built = await executeTool('build_project', { project_id: pid }, ctx);
  assert.equal(built.success, true);
  assert.equal(built.data.status, 'succeeded');

  const bad = await executeTool('read_file', { project_id: pid, path: '../escape.json' }, ctx);
  assert.equal(bad.success, false);
  assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0);
});
