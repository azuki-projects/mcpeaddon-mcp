'use strict';

const express = require('express');
const router = express.Router({ mergeParams: true });
const { requireAuth, assertProjectOwnership } = require('../middleware/auth');
const { NotFoundError } = require('../utils/errors');
const pixelService = require('../services/pixelService');

async function loadOwned(req) {
  const project = await assertProjectOwnership(req.params.projectId, req.user);
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const canvases = await pixelService.listCanvases(project.id);
    res.json({ success: true, canvases });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.createCanvas(project.id, req.body || {});
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/generate', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.generateTexture(project.id, req.body || {});
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/palette', async (req, res) => {
  const { base_color, count, style } = req.body || {};
  const colors = pixelService.generatePalette(base_color, count, style);
  res.json({ success: true, colors });
});

router.post('/import', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.importImageToCanvas(project.id, req.body || {});
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.get('/:canvasId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const data = await pixelService.getCanvasData(project.id, req.params.canvasId, null);
    res.json({ success: true, canvas: data });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/draw', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const { operation, ...params } = req.body || {};
    const result = await pixelService.applyDrawOperation(project.id, req.params.canvasId, operation, params);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/resize', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const { width, height, crop } = req.body || {};
    const result = await pixelService.resizeCanvas(project.id, req.params.canvasId, width, height, Boolean(crop));
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/layers', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.createLayer(project.id, req.params.canvasId, req.body?.name);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/layers/merge', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const canvas = await pixelService.mergeLayers(project.id, req.params.canvasId, req.body?.layer_ids);
    res.json({ success: true, canvas });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/layers/reorder', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const canvas = await pixelService.reorderLayers(project.id, req.params.canvasId, req.body?.ordered_ids);
    res.json({ success: true, canvas });
  } catch (err) {
    next(err);
  }
});

router.patch('/:canvasId/layers/:layerId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    let canvas;
    if (req.body?.visible !== undefined) {
      canvas = await pixelService.setLayerVisibility(project.id, req.params.canvasId, req.params.layerId, req.body.visible);
    }
    if (req.body?.opacity !== undefined) {
      canvas = await pixelService.setLayerOpacity(project.id, req.params.canvasId, req.params.layerId, req.body.opacity);
    }
    if (!canvas) {
      canvas = await pixelService.getCanvasData(project.id, req.params.canvasId, null);
    }
    res.json({ success: true, canvas });
  } catch (err) {
    next(err);
  }
});

router.delete('/:canvasId/layers/:layerId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const canvas = await pixelService.deleteLayer(project.id, req.params.canvasId, req.params.layerId);
    res.json({ success: true, canvas });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/undo', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.undoDrawing(project.id, req.params.canvasId);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/redo', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.redoDrawing(project.id, req.params.canvasId);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:canvasId/export', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await pixelService.exportCanvasPng(project.id, req.params.canvasId, req.body?.save_to_path || null);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
