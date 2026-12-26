'use strict';

const express = require('express');
const router = express.Router({ mergeParams: true });
const { requireAuth, assertProjectOwnership } = require('../middleware/auth');
const { NotFoundError } = require('../utils/errors');
const modelService = require('../services/modelService');

async function loadOwned(req) {
  const project = await assertProjectOwnership(req.params.projectId, req.user);
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const models = await modelService.listModels(project.id);
    res.json({ success: true, models });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const model = await modelService.createModel(project, req.body || {});
    res.status(201).json({ success: true, model });
  } catch (err) {
    next(err);
  }
});

router.post('/import', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const parsed = typeof req.body?.json === 'string' ? JSON.parse(req.body.json) : req.body?.json;
    const imported = modelService.fromMinecraftModelJson(parsed, project.edition);
    const model = await modelService.createModel(project, {
      name: req.body?.name || imported.identifier.split(/[:.]/).pop() || 'imported_model',
      ...imported
    });
    res.status(201).json({ success: true, model });
  } catch (err) {
    next(err);
  }
});

router.put('/:modelId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const model = await modelService.updateModel(project.id, req.params.modelId, req.body || {});
    res.json({ success: true, model });
  } catch (err) {
    next(err);
  }
});

router.delete('/:modelId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const out = await modelService.deleteModel(project.id, req.params.modelId);
    res.json({ success: true, ...out });
  } catch (err) {
    next(err);
  }
});

router.post('/:modelId/export', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const out = await modelService.exportModelToProject(project, req.params.modelId, req.body?.save_to_path || null);
    res.json({ success: true, ...out });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
