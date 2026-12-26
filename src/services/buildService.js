'use strict';

const JSZip = require('jszip');
const { dbManager } = require('../db');
const { uuid, sanitizeSlug } = require('../utils/ids');
const { NotFoundError, ValidationError } = require('../utils/errors');
const fileService = require('./fileService');
const validatorService = require('./validatorService');

async function buildProject(project, userId) {
  const startedAt = new Date().toISOString();
  const buildId = uuid();
  const validation = await validatorService.validateProject(project);
  const files = await fileService.listFilesWithContent(project.id);
  const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);

  const status = validation.valid ? 'succeeded' : 'failed';
  const job = {
    id: buildId,
    projectId: project.id,
    userId,
    status,
    edition: project.edition,
    version: project.version,
    fileCount: files.length,
    totalBytes,
    validation: validation.summary,
    errors: validation.errors,
    warnings: validation.warnings,
    startedAt,
    completedAt: new Date().toISOString()
  };

  await dbManager.collection('build_jobs').insertOne(job);
  return {
    build_id: job.id,
    status: job.status,
    valid: validation.valid,
    file_count: job.fileCount,
    total_bytes: job.totalBytes,
    summary: job.validation,
    errors: job.errors,
    warnings: job.warnings,
    started_at: job.startedAt,
    completed_at: job.completedAt
  };
}

async function getBuildStatus(projectId, buildId = null) {
  const builds = dbManager.collection('build_jobs');
  const job = buildId
    ? await builds.findOne({ projectId, id: buildId })
    : (await builds.find({ projectId }).sort({ completedAt: -1 }).limit(1).toArray())[0];
  if (!job) {
    return null;
  }
  return {
    build_id: job.id,
    status: job.status,
    edition: job.edition,
    version: job.version,
    file_count: job.fileCount,
    total_bytes: job.totalBytes,
    summary: job.validation,
    errors: job.errors || [],
    warnings: job.warnings || [],
    started_at: job.startedAt,
    completed_at: job.completedAt
  };
}

async function exportProjectArchive(project, userId, format = 'zip') {
  const allowed = project.edition === 'bedrock' ? ['zip', 'mcaddon', 'mcpack'] : ['zip'];
  if (!allowed.includes(format)) {
    throw new ValidationError(`Format ".${format}" is not supported for ${project.edition} Edition. Allowed: ${allowed.join(', ')}`);
  }

  const files = await fileService.listFilesWithContent(project.id);
  const zip = new JSZip();
  for (const f of files) {
    if (f.encoding === 'base64') {
      zip.file(f.path, Buffer.from(f.content, 'base64'));
    } else {
      zip.file(f.path, f.content || '');
    }
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const slug = sanitizeSlug(project.name, 'minecraft_project');
  const filename = `${slug}_${project.edition}_${project.version}.${format}`;

  const exportRecord = {
    id: uuid(),
    projectId: project.id,
    userId,
    format,
    filename,
    fileCount: files.length,
    sizeBytes: buffer.length,
    createdAt: new Date().toISOString()
  };
  await dbManager.collection('export_history').insertOne(exportRecord);

  return { buffer, filename, exportRecord };
}

async function listExportHistory(projectId) {
  return dbManager.collection('export_history')
    .find({ projectId })
    .sort({ createdAt: -1 })
    .limit(25)
    .toArray();
}

module.exports = {
  buildProject,
  getBuildStatus,
  exportProjectArchive,
  listExportHistory
};
