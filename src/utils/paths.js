'use strict';

const path = require('path');
const { ValidationError } = require('./errors');

const MAX_PATH_LENGTH = 260;
const MAX_SEGMENT_LENGTH = 100;
const RESERVED_NAMES = new Set(['con', 'prn', 'aux', 'nul', 'com1', 'lpt1']);

/**
 * Normalizes and validates a relative project path.
 * Blocks absolute paths, traversal (".."), null bytes, backslashes, and control characters.
 */
function normalizeProjectPath(input, options = {}) {
  const { allowEmpty = false } = options;
  if (typeof input !== 'string') {
    throw new ValidationError('File path must be a string.');
  }
  if (input.includes('\0')) {
    throw new ValidationError('File path contains invalid null byte.');
  }

  let cleaned = input.replace(/\\/g, '/').trim();
  if (!cleaned) {
    if (allowEmpty) return '';
    throw new ValidationError('File path cannot be empty.');
  }
  if (cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) {
    throw new ValidationError('Absolute paths are not allowed inside a project.');
  }

  // Strip trailing slashes for folders
  cleaned = cleaned.replace(/\/+/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!cleaned) {
    if (allowEmpty) return '';
    throw new ValidationError('File path cannot be empty.');
  }

  if (cleaned.length > MAX_PATH_LENGTH) {
    throw new ValidationError(`File path exceeds maximum length of ${MAX_PATH_LENGTH} characters.`);
  }

  const segments = cleaned.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new ValidationError(`Invalid path segment "${seg}" in path "${input}".`);
    }
    if (seg.length > MAX_SEGMENT_LENGTH) {
      throw new ValidationError(`Path segment "${seg.slice(0, 20)}..." exceeds ${MAX_SEGMENT_LENGTH} characters.`);
    }
    if (/[\u0000-\u001F\u007F<>:"|?*]/.test(seg)) {
      throw new ValidationError(`Path segment "${seg}" contains disallowed characters.`);
    }
    const baseName = seg.split('.')[0].toLowerCase();
    if (RESERVED_NAMES.has(baseName)) {
      throw new ValidationError(`Path segment "${seg}" uses a reserved name.`);
    }
  }

  // Double-check normalized POSIX result cannot escape root
  const resolved = path.posix.normalize(cleaned);
  if (resolved.startsWith('..') || resolved.startsWith('/')) {
    throw new ValidationError('Path traversal detected.');
  }

  return resolved;
}

function getFileMetaFromPath(relPath) {
  const normalized = normalizeProjectPath(relPath);
  const name = path.posix.basename(normalized);
  const dir = path.posix.dirname(normalized);
  const folder = dir === '.' ? '' : dir;
  const ext = path.posix.extname(name).toLowerCase();
  return { path: normalized, name, folder, ext };
}

function detectMimeAndType(ext) {
  switch (ext) {
    case '.json':
    case '.mcmeta':
    case '.geo':
      return { fileType: 'json', mimeType: 'application/json; charset=utf-8', isBinary: false };
    case '.mcfunction':
    case '.molang':
      return { fileType: 'mcfunction', mimeType: 'text/plain; charset=utf-8', isBinary: false };
    case '.js':
      return { fileType: 'javascript', mimeType: 'text/javascript; charset=utf-8', isBinary: false };
    case '.lang':
      return { fileType: 'lang', mimeType: 'text/plain; charset=utf-8', isBinary: false };
    case '.md':
      return { fileType: 'markdown', mimeType: 'text/markdown; charset=utf-8', isBinary: false };
    case '.txt':
    case '.material':
      return { fileType: 'text', mimeType: 'text/plain; charset=utf-8', isBinary: false };
    case '.png':
      return { fileType: 'image', mimeType: 'image/png', isBinary: true };
    case '.jpg':
    case '.jpeg':
      return { fileType: 'image', mimeType: 'image/jpeg', isBinary: true };
    case '.ogg':
      return { fileType: 'audio', mimeType: 'audio/ogg', isBinary: true };
    case '.wav':
      return { fileType: 'audio', mimeType: 'audio/wav', isBinary: true };
    case '.mcstructure':
    case '.nbt':
      return { fileType: 'binary', mimeType: 'application/octet-stream', isBinary: true };
    default:
      return { fileType: 'text', mimeType: 'text/plain; charset=utf-8', isBinary: false };
  }
}

function resolveSafeDiskPath(baseDir, relPath) {
  const safeBase = path.resolve(baseDir);
  const safeRel = normalizeProjectPath(relPath);
  const resolved = path.resolve(safeBase, safeRel);
  if (!resolved.startsWith(safeBase + path.sep)) {
    throw new ValidationError('Resolved path escapes project directory.');
  }
  return resolved;
}

module.exports = {
  normalizeProjectPath,
  getFileMetaFromPath,
  detectMimeAndType,
  resolveSafeDiskPath
};
