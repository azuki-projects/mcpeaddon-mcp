'use strict';

const { dbManager } = require('../db');
const { normalizeProjectPath, getFileMetaFromPath, detectMimeAndType } = require('../utils/paths');
const { uuid } = require('../utils/ids');
const { ValidationError, NotFoundError } = require('../utils/errors');
const { LIMITS } = require('../config/constants');

function computeByteSize(content, encoding = 'utf8') {
  if (content == null) return 0;
  if (encoding === 'base64') {
    return Buffer.from(content, 'base64').length;
  }
  return Buffer.byteLength(String(content), 'utf8');
}

function assertFileSizeLimit(sizeBytes) {
  if (sizeBytes > LIMITS.maxFileBytes) {
    throw new ValidationError(`File exceeds maximum allowed size (${Math.round(LIMITS.maxFileBytes / (1024 * 1024))} MB).`);
  }
}

async function backupFile(fileDoc, reason = 'update') {
  if (!fileDoc || fileDoc.isFolder) return null;
  const backups = dbManager.collection('file_backups');
  const backup = {
    id: uuid(),
    projectId: fileDoc.projectId,
    path: fileDoc.path,
    name: fileDoc.name,
    version: fileDoc.version || 1,
    content: fileDoc.content,
    encoding: fileDoc.encoding || 'utf8',
    size: fileDoc.size || 0,
    reason,
    createdAt: new Date().toISOString()
  };
  await backups.insertOne(backup);

  // Prune older backups beyond limit
  const existing = await backups
    .find({ projectId: fileDoc.projectId, path: fileDoc.path })
    .sort({ createdAt: -1 })
    .project({ id: 1 })
    .toArray();
  if (existing.length > LIMITS.maxBackupsPerFile) {
    const toRemove = existing.slice(LIMITS.maxBackupsPerFile).map((b) => b.id);
    await backups.deleteMany({ id: { $in: toRemove } });
  }
  return backup;
}

async function touchProject(projectId) {
  await dbManager.collection('projects').updateOne(
    { id: projectId },
    { $set: { updatedAt: new Date().toISOString() } }
  );
}

function formatFileMeta(doc) {
  if (!doc) return null;
  return {
    id: doc.id,
    project_id: doc.projectId,
    path: doc.path,
    name: doc.name,
    folder: doc.folder,
    extension: doc.ext || '',
    size: doc.size || 0,
    file_type: doc.fileType || 'text',
    mime_type: doc.mimeType || 'text/plain; charset=utf-8',
    encoding: doc.encoding || 'utf8',
    is_folder: Boolean(doc.isFolder),
    is_binary: Boolean(doc.isBinary),
    version: doc.version || 1,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt
  };
}

async function createFolder(projectId, folderPath) {
  const safePath = normalizeProjectPath(folderPath);
  const meta = getFileMetaFromPath(safePath);
  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: safePath });
  if (existing) {
    if (existing.isFolder) return formatFileMeta(existing);
    throw new ValidationError(`A file already exists at "${safePath}".`);
  }
  const now = new Date().toISOString();
  const doc = {
    id: uuid(),
    projectId,
    path: safePath,
    name: meta.name,
    folder: meta.folder,
    ext: '',
    content: '',
    encoding: 'utf8',
    size: 0,
    fileType: 'folder',
    mimeType: 'inode/directory',
    isFolder: true,
    isBinary: false,
    version: 1,
    createdAt: now,
    updatedAt: now
  };
  await files.insertOne(doc);
  await touchProject(projectId);
  return formatFileMeta(doc);
}

async function createFile(projectId, filePath, content = '', options = {}) {
  const meta = getFileMetaFromPath(filePath);
  const typeInfo = detectMimeAndType(meta.ext);
  const encoding = options.encoding === 'base64' || typeInfo.isBinary ? 'base64' : 'utf8';
  const normalizedContent = content == null ? '' : String(content);
  const size = computeByteSize(normalizedContent, encoding);
  assertFileSizeLimit(size);

  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: meta.path });
  if (existing) {
    if (options.overwrite) {
      return updateFile(projectId, meta.path, normalizedContent, { encoding, reason: 'overwrite' });
    }
    throw new ValidationError(`File "${meta.path}" already exists. Use update_file or pass overwrite: true.`);
  }

  const now = new Date().toISOString();
  const doc = {
    id: uuid(),
    projectId,
    path: meta.path,
    name: meta.name,
    folder: meta.folder,
    ext: meta.ext,
    content: normalizedContent,
    encoding,
    size,
    fileType: typeInfo.fileType,
    mimeType: typeInfo.mimeType,
    isFolder: false,
    isBinary: encoding === 'base64',
    version: 1,
    createdAt: now,
    updatedAt: now
  };
  await files.insertOne(doc);
  await touchProject(projectId);
  return { ...formatFileMeta(doc), content: doc.content };
}

async function upsertFile(projectId, filePath, content = '', options = {}) {
  const meta = getFileMetaFromPath(filePath);
  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: meta.path });
  if (existing && !existing.isFolder) {
    return updateFile(projectId, meta.path, content, options);
  }
  return createFile(projectId, meta.path, content, options);
}

async function readFile(projectId, filePath) {
  const safePath = normalizeProjectPath(filePath);
  const doc = await dbManager.collection('project_files').findOne({ projectId, path: safePath });
  if (!doc) {
    throw new NotFoundError(`File "${safePath}" not found in project.`);
  }
  if (doc.isFolder) {
    throw new ValidationError(`"${safePath}" is a folder, not a file.`);
  }
  return { ...formatFileMeta(doc), content: doc.content };
}

async function updateFile(projectId, filePath, content, options = {}) {
  const safePath = normalizeProjectPath(filePath);
  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: safePath });
  if (!existing) {
    throw new NotFoundError(`File "${safePath}" not found in project.`);
  }
  if (existing.isFolder) {
    throw new ValidationError(`Cannot update folder "${safePath}".`);
  }
  const encoding = options.encoding || existing.encoding || 'utf8';
  const normalizedContent = content == null ? '' : String(content);
  const size = computeByteSize(normalizedContent, encoding);
  assertFileSizeLimit(size);

  if (options.backup !== false) {
    await backupFile(existing, options.reason || 'update');
  }

  const nextVersion = (existing.version || 1) + 1;
  const now = new Date().toISOString();
  await files.updateOne(
    { id: existing.id },
    {
      $set: {
        content: normalizedContent,
        encoding,
        size,
        isBinary: encoding === 'base64',
        version: nextVersion,
        updatedAt: now
      }
    }
  );
  await touchProject(projectId);
  const updated = { ...existing, content: normalizedContent, encoding, size, isBinary: encoding === 'base64', version: nextVersion, updatedAt: now };
  return { ...formatFileMeta(updated), content: normalizedContent };
}

async function deleteFile(projectId, filePath) {
  const safePath = normalizeProjectPath(filePath);
  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: safePath });
  if (!existing) {
    throw new NotFoundError(`File "${safePath}" not found.`);
  }
  if (existing.isFolder) {
    throw new ValidationError(`"${safePath}" is a folder. Use delete_folder instead.`);
  }
  await backupFile(existing, 'delete');
  await files.deleteOne({ id: existing.id });
  await touchProject(projectId);
  return formatFileMeta(existing);
}

async function renameOrMoveFile(projectId, sourcePath, destPath) {
  const src = normalizeProjectPath(sourcePath);
  const dst = normalizeProjectPath(destPath);
  if (src === dst) {
    const same = await readFile(projectId, src);
    return same;
  }
  const files = dbManager.collection('project_files');
  const existing = await files.findOne({ projectId, path: src });
  if (!existing) {
    throw new NotFoundError(`Source file "${src}" not found.`);
  }
  const conflict = await files.findOne({ projectId, path: dst });
  if (conflict) {
    throw new ValidationError(`Destination "${dst}" already exists.`);
  }
  const meta = getFileMetaFromPath(dst);
  const typeInfo = detectMimeAndType(meta.ext);
  await backupFile(existing, 'rename_move');
  const now = new Date().toISOString();
  await files.updateOne(
    { id: existing.id },
    {
      $set: {
        path: meta.path,
        name: meta.name,
        folder: meta.folder,
        ext: meta.ext,
        fileType: existing.isFolder ? 'folder' : typeInfo.fileType,
        mimeType: existing.isFolder ? 'inode/directory' : typeInfo.mimeType,
        version: (existing.version || 1) + 1,
        updatedAt: now
      }
    }
  );
  await touchProject(projectId);
  return formatFileMeta({ ...existing, ...meta, version: (existing.version || 1) + 1, updatedAt: now });
}

async function copyFile(projectId, sourcePath, destPath) {
  const src = await readFile(projectId, sourcePath);
  const created = await createFile(projectId, destPath, src.content, { encoding: src.encoding });
  return created;
}

async function listFiles(projectId, folder = '', options = {}) {
  const safeFolder = folder ? normalizeProjectPath(folder, { allowEmpty: true }) : '';
  const query = { projectId };
  if (options.includeFolders === false) {
    query.isFolder = false;
  }
  const docs = await dbManager.collection('project_files')
    .find(query)
    .sort({ path: 1 })
    .toArray();
  const filtered = safeFolder
    ? docs.filter((d) => d.path === safeFolder || d.path.startsWith(`${safeFolder}/`))
    : docs;
  return filtered.map(formatFileMeta);
}

async function listFilesWithContent(projectId) {
  return dbManager.collection('project_files')
    .find({ projectId, isFolder: false })
    .sort({ path: 1 })
    .toArray();
}

async function deleteFolder(projectId, folderPath) {
  const safeFolder = normalizeProjectPath(folderPath);
  const files = dbManager.collection('project_files');
  const all = await files.find({ projectId }).toArray();
  const targets = all.filter((f) => f.path === safeFolder || f.path.startsWith(`${safeFolder}/`));
  if (targets.length === 0) {
    throw new NotFoundError(`Folder "${safeFolder}" not found or empty.`);
  }
  for (const t of targets) {
    if (!t.isFolder) await backupFile(t, 'delete_folder');
  }
  const ids = targets.map((t) => t.id);
  await files.deleteMany({ id: { $in: ids } });
  await touchProject(projectId);
  return { deletedCount: targets.length, deletedPaths: targets.map((t) => t.path) };
}

async function searchFiles(projectId, queryText, options = {}) {
  if (typeof queryText !== 'string' || !queryText.trim()) {
    throw new ValidationError('Search query cannot be empty.');
  }
  const needle = options.caseSensitive ? queryText : queryText.toLowerCase();
  const docs = await dbManager.collection('project_files')
    .find({ projectId, isFolder: false })
    .sort({ path: 1 })
    .toArray();

  const matches = [];
  for (const doc of docs) {
    const pathTarget = options.caseSensitive ? doc.path : doc.path.toLowerCase();
    const pathHit = pathTarget.includes(needle);
    let lineMatches = [];
    if (!doc.isBinary && typeof doc.content === 'string') {
      const lines = doc.content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const lineTarget = options.caseSensitive ? lines[i] : lines[i].toLowerCase();
        if (lineTarget.includes(needle)) {
          lineMatches.push({ line: i + 1, text: lines[i].slice(0, 180) });
          if (lineMatches.length >= 10) break;
        }
      }
    }
    if (pathHit || lineMatches.length > 0) {
      matches.push({
        ...formatFileMeta(doc),
        path_match: pathHit,
        content_matches: lineMatches
      });
    }
    if (matches.length >= LIMITS.maxSearchResults) break;
  }
  return matches;
}

async function getProjectTree(projectId) {
  const docs = await dbManager.collection('project_files')
    .find({ projectId })
    .sort({ path: 1 })
    .toArray();

  const root = { name: '', path: '', type: 'folder', children: [] };
  const nodeMap = new Map([['', root]]);

  function ensureFolderNode(folderPath) {
    if (!folderPath) return root;
    if (nodeMap.has(folderPath)) return nodeMap.get(folderPath);
    const parts = folderPath.split('/');
    let curPath = '';
    let parent = root;
    for (const part of parts) {
      curPath = curPath ? `${curPath}/${part}` : part;
      if (!nodeMap.has(curPath)) {
        const node = { name: part, path: curPath, type: 'folder', children: [] };
        nodeMap.set(curPath, node);
        parent.children.push(node);
      }
      parent = nodeMap.get(curPath);
    }
    return parent;
  }

  for (const doc of docs) {
    if (doc.isFolder) {
      ensureFolderNode(doc.path);
    } else {
      const parent = ensureFolderNode(doc.folder);
      parent.children.push({
        id: doc.id,
        name: doc.name,
        path: doc.path,
        type: 'file',
        extension: doc.ext || '',
        file_type: doc.fileType,
        size: doc.size || 0,
        version: doc.version || 1,
        updated_at: doc.updatedAt
      });
    }
  }

  function sortChildren(node) {
    if (!node.children) return;
    node.children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const c of node.children) sortChildren(c);
  }
  sortChildren(root);
  return root;
}

async function readMultipleFiles(projectId, paths) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new ValidationError('paths must be a non-empty array.');
  }
  if (paths.length > LIMITS.maxFilesPerBatch) {
    throw new ValidationError(`Cannot read more than ${LIMITS.maxFilesPerBatch} files at once.`);
  }
  const results = [];
  for (const p of paths) {
    try {
      const file = await readFile(projectId, p);
      results.push({ path: file.path, success: true, file });
    } catch (err) {
      results.push({ path: p, success: false, error: err.message });
    }
  }
  return results;
}

async function batchFileOperations(projectId, operations) {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new ValidationError('operations must be a non-empty array.');
  }
  if (operations.length > LIMITS.maxFilesPerBatch) {
    throw new ValidationError(`Maximum ${LIMITS.maxFilesPerBatch} operations per batch.`);
  }
  const results = [];
  for (const op of operations) {
    try {
      if (!op || typeof op.action !== 'string') {
        throw new ValidationError('Each operation requires an action string.');
      }
      let data = null;
      switch (op.action) {
        case 'create':
          data = await createFile(projectId, op.path, op.content || '', { overwrite: Boolean(op.overwrite), encoding: op.encoding });
          break;
        case 'update':
          data = await updateFile(projectId, op.path, op.content || '', { encoding: op.encoding });
          break;
        case 'upsert':
          data = await upsertFile(projectId, op.path, op.content || '', { encoding: op.encoding });
          break;
        case 'delete':
          data = await deleteFile(projectId, op.path);
          break;
        case 'rename':
        case 'move':
          data = await renameOrMoveFile(projectId, op.path, op.destination);
          break;
        case 'copy':
          data = await copyFile(projectId, op.path, op.destination);
          break;
        case 'create_folder':
          data = await createFolder(projectId, op.path);
          break;
        default:
          throw new ValidationError(`Unsupported batch action "${op.action}".`);
      }
      results.push({ action: op.action, path: op.path, destination: op.destination, success: true, data });
    } catch (err) {
      results.push({ action: op && op.action, path: op && op.path, success: false, error: err.message });
    }
  }
  return results;
}

async function getFileMetadata(projectId, filePath) {
  const safePath = normalizeProjectPath(filePath);
  const doc = await dbManager.collection('project_files').findOne({ projectId, path: safePath });
  if (!doc) {
    throw new NotFoundError(`File "${safePath}" not found.`);
  }
  const backups = await dbManager.collection('file_backups')
    .find({ projectId, path: safePath })
    .sort({ createdAt: -1 })
    .project({ id: 1, version: 1, size: 1, reason: 1, createdAt: 1 })
    .toArray();
  return { ...formatFileMeta(doc), backups };
}

module.exports = {
  formatFileMeta,
  backupFile,
  createFolder,
  createFile,
  upsertFile,
  readFile,
  updateFile,
  deleteFile,
  renameOrMoveFile,
  copyFile,
  listFiles,
  listFilesWithContent,
  deleteFolder,
  searchFiles,
  getProjectTree,
  readMultipleFiles,
  batchFileOperations,
  getFileMetadata
};
