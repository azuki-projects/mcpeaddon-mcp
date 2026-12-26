'use strict';

const express = require('express');
const router = express.Router({ mergeParams: true });
const path = require('path');
const { requireAuth, assertProjectOwnership } = require('../middleware/auth');
const { NotFoundError, ValidationError } = require('../utils/errors');
const { ALLOWED_UPLOAD_EXTENSIONS } = require('../config/constants');
const fileService = require('../services/fileService');

async function loadOwned(req) {
  const project = await assertProjectOwnership(req.params.projectId, req.user);
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const files = await fileService.listFiles(project.id, req.query.folder || '', {
      includeFolders: req.query.includeFolders !== 'false'
    });
    res.json({ success: true, files });
  } catch (err) {
    next(err);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const matches = await fileService.searchFiles(project.id, String(req.query.q || ''));
    res.json({ success: true, matches });
  } catch (err) {
    next(err);
  }
});

router.get('/read', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const file = await fileService.readFile(project.id, String(req.query.path || ''));
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

router.get('/metadata', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const meta = await fileService.getFileMetadata(project.id, String(req.query.path || ''));
    res.json({ success: true, metadata: meta });
  } catch (err) {
    next(err);
  }
});

router.get('/download', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const file = await fileService.readFile(project.id, String(req.query.path || ''));
    const safeName = path.posix.basename(file.path).replace(/"/g, '');
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    if (file.encoding === 'base64') {
      const buf = Buffer.from(file.content || '', 'base64');
      res.setHeader('Content-Length', String(buf.length));
      return res.send(buf);
    }
    const buf = Buffer.from(file.content || '', 'utf8');
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const body = req.body || {};
    if (body.is_folder) {
      const folder = await fileService.createFolder(project.id, body.path);
      return res.status(201).json({ success: true, file: folder });
    }
    const ext = path.posix.extname(String(body.path || '')).toLowerCase();
    if (body.upload && ext && !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      throw new ValidationError(`File type "${ext}" is not allowed for upload.`);
    }
    const file = await fileService.createFile(project.id, body.path, body.content || '', {
      encoding: body.encoding,
      overwrite: Boolean(body.overwrite)
    });
    res.status(201).json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

router.put('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const body = req.body || {};
    const file = await fileService.updateFile(project.id, body.path, body.content, { encoding: body.encoding });
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

router.post('/rename', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const file = await fileService.renameOrMoveFile(project.id, req.body?.path, req.body?.destination);
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

router.post('/copy', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const file = await fileService.copyFile(project.id, req.body?.path, req.body?.destination);
    res.status(201).json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

router.post('/batch', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const results = await fileService.batchFileOperations(project.id, req.body?.operations || []);
    res.json({ success: true, results });
  } catch (err) {
    next(err);
  }
});

router.delete('/', async (req, res, next) => {
  try {
    const project = await loadOwned(req);
    const targetPath = String(req.query.path || req.body?.path || '');
    if (req.query.folder === 'true') {
      const result = await fileService.deleteFolder(project.id, targetPath);
      return res.json({ success: true, ...result });
    }
    const removed = await fileService.deleteFile(project.id, targetPath);
    res.json({ success: true, file: removed });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
