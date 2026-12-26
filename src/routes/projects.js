'use strict';

const express = require('express');
const router = express.Router();
const { requireAuth, assertProjectOwnership } = require('../middleware/auth');
const { NotFoundError } = require('../utils/errors');
const projectService = require('../services/projectService');
const fileService = require('../services/fileService');
const validatorService = require('../services/validatorService');
const buildService = require('../services/buildService');

async function loadOwned(req) {
  const project = await assertProjectOwnership(req.params.projectId, req.user);
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const projects = await projectService.listProjects(req.user.id, {
      edition: req.query.edition,
      search: req.query.search
    });
    res.json({ success: true, projects });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const project = await projectService.createProject(req.user.id, req.body || {});
    res.status(201).json({ success: true, project });
  } catch (err) {
    next(err);
  }
});

router.post('/import', async (req, res, next) => {
  try {
    const result = await projectService.importProject(req.user.id, req.body || {});
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const info = await projectService.inspectProject(project);
    res.json({ success: true, project: info });
  } catch (err) {
    next(err);
  }
});

router.put('/:projectId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const updated = await projectService.updateProject(project, req.body || {});
    res.json({ success: true, project: updated });
  } catch (err) {
    next(err);
  }
});

router.put('/:projectId/config', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const updated = await projectService.configureProject(project, req.body || {});
    res.json({ success: true, project: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/duplicate', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const copy = await projectService.duplicateProject(project, req.user.id, req.body?.name);
    res.status(201).json({ success: true, project: copy });
  } catch (err) {
    next(err);
  }
});

router.delete('/:projectId', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const out = await projectService.deleteProject(project.id);
    res.json({ success: true, ...out });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/tree', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const tree = await fileService.getProjectTree(project.id);
    res.json({ success: true, tree });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/versions', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const versions = await projectService.listVersions(project.id);
    res.json({ success: true, versions });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/versions', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const snapshot = await projectService.createSnapshot(project, req.body?.summary || 'Manual snapshot');
    res.status(201).json({ success: true, snapshot });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/versions/:version/restore', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const out = await projectService.restoreProjectVersion(project, Number(req.params.version));
    res.json({ success: true, ...out });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/validate', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await validatorService.validateProject(project);
    res.json({ success: true, validation: result });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/fix', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const result = await validatorService.fixValidationError(project, req.body || {});
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/:projectId/build', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const job = await buildService.buildProject(project, req.user.id);
    res.json({ success: true, build: job });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/build/status', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const status = await buildService.getBuildStatus(project.id, req.query.build_id || null);
    res.json({ success: true, build: status });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/exports', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const exportsList = await buildService.listExportHistory(project.id);
    res.json({ success: true, exports: exportsList });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/export', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const format = String(req.query.format || 'zip').toLowerCase();
    const { buffer, filename } = await buildService.exportProjectArchive(project, req.user.id, format);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
