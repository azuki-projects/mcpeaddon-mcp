'use strict';

const { dbManager } = require('../db');
const { uuid, sanitizeNamespace, sanitizeText } = require('../utils/ids');
const { ValidationError, NotFoundError } = require('../utils/errors');
const { LIMITS, EDITIONS } = require('../config/constants');
const { getEditionConfig, generatePackScaffold } = require('./minecraftTemplates');
const fileService = require('./fileService');

async function createSnapshot(project, summary = 'Manual snapshot') {
  const versions = dbManager.collection('project_versions');
  const latest = await versions
    .find({ projectId: project.id })
    .sort({ version: -1 })
    .limit(1)
    .toArray();
  const nextVersion = latest.length > 0 ? (latest[0].version || 0) + 1 : 1;
  const files = await fileService.listFilesWithContent(project.id);
  const doc = {
    id: uuid(),
    projectId: project.id,
    version: nextVersion,
    summary: sanitizeText(summary, 180) || `Snapshot v${nextVersion}`,
    projectMeta: {
      name: project.name,
      description: project.description,
      edition: project.edition,
      version: project.version,
      packType: project.packType,
      namespace: project.namespace,
      config: project.config || {}
    },
    fileCount: files.length,
    files: files.map((f) => ({
      path: f.path,
      content: f.content,
      encoding: f.encoding || 'utf8',
      version: f.version || 1
    })),
    createdAt: new Date().toISOString()
  };
  await versions.insertOne(doc);

  // Prune old snapshots
  const allVersions = await versions
    .find({ projectId: project.id })
    .sort({ version: -1 })
    .project({ id: 1 })
    .toArray();
  if (allVersions.length > LIMITS.maxVersionsPerProject) {
    const removeIds = allVersions.slice(LIMITS.maxVersionsPerProject).map((v) => v.id);
    await versions.deleteMany({ id: { $in: removeIds } });
  }

  await dbManager.collection('projects').updateOne(
    { id: project.id },
    { $set: { currentVersion: nextVersion, updatedAt: new Date().toISOString() } }
  );
  return {
    id: doc.id,
    version: doc.version,
    summary: doc.summary,
    fileCount: doc.fileCount,
    createdAt: doc.createdAt
  };
}

function formatProject(doc, fileCount) {
  if (!doc) return null;
  const out = {
    id: doc.id,
    owner_id: doc.ownerId,
    name: doc.name,
    description: doc.description || '',
    edition: doc.edition,
    version: doc.version,
    pack_type: doc.packType || 'addon',
    namespace: doc.namespace,
    config: doc.config || {},
    current_version: doc.currentVersion || 1,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt
  };
  if (typeof fileCount === 'number') out.file_count = fileCount;
  return out;
}

async function createProject(ownerId, input = {}) {
  const name = sanitizeText(input.name, 80);
  if (!name) {
    throw new ValidationError('Project name is required.');
  }
  const edition = input.edition || 'bedrock';
  const { editionConfig, versionConfig } = getEditionConfig(edition, input.version);
  const packType = editionConfig.packTypes.includes(input.pack_type || input.packType)
    ? (input.pack_type || input.packType)
    : 'addon';
  const namespace = sanitizeNamespace(input.namespace || name, 'custom');
  const description = sanitizeText(input.description || `${name} Minecraft ${editionConfig.shortLabel} project`, 300);

  const count = await dbManager.collection('projects').countDocuments({ ownerId });
  if (count >= LIMITS.maxProjectsPerUser) {
    throw new ValidationError(`Maximum project limit (${LIMITS.maxProjectsPerUser}) reached.`);
  }

  const now = new Date().toISOString();
  const project = {
    id: uuid(),
    ownerId,
    collaborators: [],
    name,
    description,
    edition: editionConfig.id,
    version: versionConfig.id,
    packType,
    namespace,
    config: {
      bpHeaderUuid: editionConfig.id === 'bedrock' ? uuid() : null,
      rpHeaderUuid: editionConfig.id === 'bedrock' ? uuid() : null,
      autoBackup: true,
      experimental: false,
      ...(input.config && typeof input.config === 'object' ? input.config : {})
    },
    currentVersion: 1,
    createdAt: now,
    updatedAt: now
  };
  await dbManager.collection('projects').insertOne(project);

  // Scaffold base pack structure unless explicitly disabled
  if (input.scaffold !== false) {
    const scaffoldFiles = generatePackScaffold(project, packType);
    for (const sf of scaffoldFiles) {
      await fileService.createFile(project.id, sf.path, sf.content, { overwrite: true });
    }
  }

  await createSnapshot(project, 'Initial project scaffold');
  const fileCount = await dbManager.collection('project_files').countDocuments({ projectId: project.id, isFolder: false });
  return formatProject(project, fileCount);
}

async function listProjects(ownerId, filters = {}) {
  const query = { ownerId };
  if (filters.edition && EDITIONS[filters.edition]) {
    query.edition = filters.edition;
  }
  const docs = await dbManager.collection('projects')
    .find(query)
    .sort({ updatedAt: -1 })
    .toArray();
  const search = typeof filters.search === 'string' ? filters.search.trim().toLowerCase() : '';
  const filtered = search
    ? docs.filter((p) => p.name.toLowerCase().includes(search) || (p.description || '').toLowerCase().includes(search) || p.namespace.toLowerCase().includes(search))
    : docs;

  const results = [];
  for (const doc of filtered) {
    const fileCount = await dbManager.collection('project_files').countDocuments({ projectId: doc.id, isFolder: false });
    results.push(formatProject(doc, fileCount));
  }
  return results;
}

async function inspectProject(project) {
  const files = await fileService.listFiles(project.id);
  const fileOnly = files.filter((f) => !f.is_folder);
  const totalBytes = fileOnly.reduce((sum, f) => sum + (f.size || 0), 0);
  const textureCount = await dbManager.collection('textures').countDocuments({ projectId: project.id });
  const modelCount = await dbManager.collection('models').countDocuments({ projectId: project.id });
  const versionList = await dbManager.collection('project_versions')
    .find({ projectId: project.id })
    .sort({ version: -1 })
    .limit(10)
    .project({ id: 1, version: 1, summary: 1, fileCount: 1, createdAt: 1 })
    .toArray();
  const exportsList = await dbManager.collection('export_history')
    .find({ projectId: project.id })
    .sort({ createdAt: -1 })
    .limit(5)
    .toArray();

  return {
    ...formatProject(project, fileOnly.length),
    stats: {
      files: fileOnly.length,
      folders: files.length - fileOnly.length,
      total_bytes: totalBytes,
      textures: textureCount,
      models: modelCount,
      versions: versionList.length
    },
    recent_versions: versionList,
    recent_exports: exportsList
  };
}

async function updateProject(project, updates = {}) {
  const set = { updatedAt: new Date().toISOString() };
  if (updates.name !== undefined) {
    const name = sanitizeText(updates.name, 80);
    if (!name) throw new ValidationError('Project name cannot be empty.');
    set.name = name;
  }
  if (updates.description !== undefined) {
    set.description = sanitizeText(updates.description, 300);
  }
  if (updates.namespace !== undefined) {
    set.namespace = sanitizeNamespace(updates.namespace, project.namespace);
  }
  if (updates.edition !== undefined || updates.version !== undefined) {
    const targetEd = updates.edition || project.edition;
    const { editionConfig, versionConfig } = getEditionConfig(targetEd, updates.version || project.version);
    set.edition = editionConfig.id;
    set.version = versionConfig.id;
  }
  if (updates.pack_type !== undefined || updates.packType !== undefined) {
    const pt = updates.pack_type || updates.packType;
    if (!['addon', 'resource_pack', 'behavior_pack'].includes(pt)) {
      throw new ValidationError('pack_type must be addon, resource_pack, or behavior_pack.');
    }
    set.packType = pt;
  }
  await dbManager.collection('projects').updateOne({ id: project.id }, { $set: set });
  const updated = await dbManager.collection('projects').findOne({ id: project.id });
  return formatProject(updated);
}

async function configureProject(project, configPatch = {}) {
  if (!configPatch || typeof configPatch !== 'object' || Array.isArray(configPatch)) {
    throw new ValidationError('config must be an object.');
  }
  const merged = { ...(project.config || {}) };
  const allowedKeys = ['autoBackup', 'experimental', 'author', 'website', 'license', 'minEngineOverride', 'packIconPath'];
  for (const k of allowedKeys) {
    if (k in configPatch) {
      merged[k] = typeof configPatch[k] === 'string' ? sanitizeText(configPatch[k], 160) : configPatch[k];
    }
  }
  await dbManager.collection('projects').updateOne(
    { id: project.id },
    { $set: { config: merged, updatedAt: new Date().toISOString() } }
  );
  const updated = await dbManager.collection('projects').findOne({ id: project.id });
  return formatProject(updated);
}

async function duplicateProject(project, ownerId, newName) {
  const copyName = sanitizeText(newName || `${project.name} Copy`, 80);
  const created = await createProject(ownerId, {
    name: copyName,
    description: project.description,
    edition: project.edition,
    version: project.version,
    pack_type: project.packType,
    namespace: project.namespace,
    scaffold: false
  });
  const srcFiles = await fileService.listFilesWithContent(project.id);
  for (const f of srcFiles) {
    await fileService.createFile(created.id, f.path, f.content, { encoding: f.encoding || 'utf8', overwrite: true });
  }
  const srcTextures = await dbManager.collection('textures').find({ projectId: project.id }).toArray();
  for (const t of srcTextures) {
    await dbManager.collection('textures').insertOne({ ...t, _id: undefined, id: uuid(), projectId: created.id, createdAt: new Date().toISOString() });
  }
  const srcModels = await dbManager.collection('models').find({ projectId: project.id }).toArray();
  for (const m of srcModels) {
    await dbManager.collection('models').insertOne({ ...m, _id: undefined, id: uuid(), projectId: created.id, createdAt: new Date().toISOString() });
  }
  const newProjDoc = await dbManager.collection('projects').findOne({ id: created.id });
  await createSnapshot(newProjDoc, `Duplicated from ${project.name}`);
  return formatProject(newProjDoc, srcFiles.length);
}

async function deleteProject(projectId) {
  await Promise.all([
    dbManager.collection('projects').deleteOne({ id: projectId }),
    dbManager.collection('project_files').deleteMany({ projectId }),
    dbManager.collection('file_backups').deleteMany({ projectId }),
    dbManager.collection('project_versions').deleteMany({ projectId }),
    dbManager.collection('textures').deleteMany({ projectId }),
    dbManager.collection('models').deleteMany({ projectId }),
    dbManager.collection('export_history').deleteMany({ projectId }),
    dbManager.collection('build_jobs').deleteMany({ projectId })
  ]);
  return { deleted_project_id: projectId };
}

async function importProject(ownerId, payload = {}) {
  const proj = await createProject(ownerId, {
    name: payload.name || 'Imported Mod Project',
    description: payload.description || 'Imported project',
    edition: payload.edition || 'bedrock',
    version: payload.version,
    pack_type: payload.pack_type || 'addon',
    namespace: payload.namespace || 'imported',
    scaffold: false
  });
  const files = Array.isArray(payload.files) ? payload.files : [];
  const results = [];
  for (const item of files.slice(0, 200)) {
    try {
      const f = await fileService.createFile(proj.id, item.path, item.content || '', {
        encoding: item.encoding || 'utf8',
        overwrite: true
      });
      results.push({ path: f.path, success: true });
    } catch (err) {
      results.push({ path: item && item.path, success: false, error: err.message });
    }
  }
  const doc = await dbManager.collection('projects').findOne({ id: proj.id });
  await createSnapshot(doc, `Imported ${results.filter((r) => r.success).length} files`);
  return { project: formatProject(doc, results.filter((r) => r.success).length), import_results: results };
}

async function listVersions(projectId) {
  return dbManager.collection('project_versions')
    .find({ projectId })
    .sort({ version: -1 })
    .project({ id: 1, version: 1, summary: 1, fileCount: 1, createdAt: 1, projectMeta: 1 })
    .toArray();
}

async function restoreProjectVersion(project, versionNumber) {
  const num = Number(versionNumber);
  if (!Number.isInteger(num) || num < 1) {
    throw new ValidationError('version must be a positive integer.');
  }
  const snapshot = await dbManager.collection('project_versions').findOne({ projectId: project.id, version: num });
  if (!snapshot) {
    throw new NotFoundError(`Project version ${num} not found.`);
  }
  // Create safety backup snapshot before restoring
  await createSnapshot(project, `Auto-backup before restoring v${num}`);
  await dbManager.collection('project_files').deleteMany({ projectId: project.id });
  for (const f of snapshot.files || []) {
    await fileService.createFile(project.id, f.path, f.content || '', { encoding: f.encoding || 'utf8', overwrite: true });
  }
  if (snapshot.projectMeta) {
    await dbManager.collection('projects').updateOne(
      { id: project.id },
      {
        $set: {
          name: snapshot.projectMeta.name || project.name,
          description: snapshot.projectMeta.description || project.description,
          edition: snapshot.projectMeta.edition || project.edition,
          version: snapshot.projectMeta.version || project.version,
          packType: snapshot.projectMeta.packType || project.packType,
          namespace: snapshot.projectMeta.namespace || project.namespace,
          updatedAt: new Date().toISOString()
        }
      }
    );
  }
  return {
    restored_version: num,
    restored_files: (snapshot.files || []).length
  };
}

module.exports = {
  formatProject,
  createSnapshot,
  createProject,
  listProjects,
  inspectProject,
  updateProject,
  configureProject,
  duplicateProject,
  deleteProject,
  importProject,
  listVersions,
  restoreProjectVersion
};
