'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { dbManager, createMemoryStore } = require('../src/db');
const pixelService = require('../src/services/pixelService');

test.before(() => {
  dbManager.useStore(createMemoryStore(), 'test_memory');
});

test('pixel engine draws shapes, flood-fills, layers, undo/redo, and exports PNG', async () => {
  const { canvas } = await pixelService.createCanvas('proj_px', { name: 'ruby', width: 16, height: 16 });
  assert.equal(canvas.width, 16);
  assert.equal(canvas.height, 16);

  // Batch pixels
  await pixelService.applyDrawOperation('proj_px', canvas.id, 'pixel', {
    pixels: [{ x: 0, y: 0, color: '#ff0000' }, { x: 1, y: 0, color: '#00ff00' }]
  });
  const px0 = await pixelService.getPixel('proj_px', canvas.id, 0, 0);
  assert.equal(px0.hex, '#ff0000');

  // Rectangle + flood fill
  await pixelService.applyDrawOperation('proj_px', canvas.id, 'rectangle', { x: 4, y: 4, width: 6, height: 6, color: '#ffffff', filled: false });
  await pixelService.applyDrawOperation('proj_px', canvas.id, 'fill', { x: 6, y: 6, color: '#38bdf8' });
  const centerPx = await pixelService.getPixel('proj_px', canvas.id, 6, 6);
  assert.equal(centerPx.hex, '#38bdf8');

  // Undo & redo
  const undone = await pixelService.undoDrawing('proj_px', canvas.id);
  assert.equal(undone.changed, true);
  const redone = await pixelService.redoDrawing('proj_px', canvas.id);
  assert.equal(redone.changed, true);

  // Layers
  const added = await pixelService.createLayer('proj_px', canvas.id, 'Highlight');
  assert.equal(added.canvas.layer_count, 2);
  await pixelService.setLayerOpacity('proj_px', canvas.id, added.layer.id, 0.5);
  await pixelService.setLayerVisibility('proj_px', canvas.id, added.layer.id, false);
  const merged = await pixelService.mergeLayers('proj_px', canvas.id);
  assert.equal(merged.layer_count, 1);

  // Export PNG and re-import
  const exported = await pixelService.exportCanvasPng('proj_px', canvas.id, null);
  assert.ok(exported.png_base64.length > 20);
  const reimported = await pixelService.importImageToCanvas('proj_px', { name: 'reimported', png_base64: exported.png_base64 });
  assert.equal(reimported.canvas.width, 16);
});

test('large canvas emits memory warning and respects max dimensions', async () => {
  const { warning } = await pixelService.createCanvas('proj_px', { name: 'big_tex', width: 512, height: 512 });
  assert.ok(warning && warning.includes('memory'));
  await assert.rejects(() => pixelService.createCanvas('proj_px', { name: 'too_big', width: 4096, height: 4096 }));
});

test('procedural palette and texture generator create valid assets', async () => {
  const pal = pixelService.generatePalette('#22c55e', 8, 'material');
  assert.equal(pal.length, 8);
  const gen = await pixelService.generateTexture('proj_px', { pattern: 'ore', width: 32, height: 32 });
  assert.equal(gen.canvas.width, 32);
});
