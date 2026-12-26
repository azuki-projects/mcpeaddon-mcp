'use strict';

const crypto = require('crypto');

function uuid() {
  return crypto.randomUUID();
}

function shortId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeSlug(input, fallback = 'item') {
  if (typeof input !== 'string') return fallback;
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function sanitizeNamespace(input, fallback = 'custom') {
  if (typeof input !== 'string') return fallback;
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (!cleaned || cleaned === 'minecraft') {
    return fallback;
  }
  return cleaned;
}

function isValidIdentifier(id) {
  return typeof id === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id);
}

function sanitizeText(input, maxLen = 200) {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

module.exports = {
  uuid,
  shortId,
  sanitizeSlug,
  sanitizeNamespace,
  isValidIdentifier,
  sanitizeText
};
