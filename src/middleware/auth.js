'use strict';

const { dbManager } = require('../db');
const { ValidationError } = require('../utils/errors');

const WORKSPACE_USER_ID = 'usr_local_workspace';

async function ensureDefaultWorkspaceUser() {
  const users = dbManager.collection('users');
  const existing = await users.findOne({ id: WORKSPACE_USER_ID });
  if (existing) return existing;
  const now = new Date().toISOString();
  const doc = {
    id: WORKSPACE_USER_ID,
    displayName: 'Workspace Creator',
    role: 'creator',
    settings: {
      defaultEdition: 'bedrock',
      defaultVersion: '1.21.50',
      showGrid: true,
      autoValidate: true
    },
    createdAt: now,
    updatedAt: now
  };
  await users.insertOne(doc);
  return doc;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.displayName || 'Workspace Creator',
    role: user.role || 'creator',
    settings: user.settings || { defaultEdition: 'bedrock', defaultVersion: '1.21.50', showGrid: true, autoValidate: true },
    createdAt: user.createdAt
  };
}

async function attachUser(req, _res, next) {
  try {
    req.user = await ensureDefaultWorkspaceUser();
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(_req, _res, next) {
  next();
}

async function assertProjectOwnership(projectId) {
  if (typeof projectId !== 'string' || !projectId.trim()) {
    throw new ValidationError('project_id is required.');
  }
  const project = await dbManager.collection('projects').findOne({ id: projectId });
  return project || null;
}

// Lightweight in-memory sliding-window rate limiter per IP
function createRateLimiter(options = {}) {
  const windowMs = options.windowMs || 60 * 1000;
  const max = options.max || 360;
  const buckets = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now > entry.resetAt) buckets.delete(key);
    }
  }, windowMs).unref();

  return function rateLimiter(req, res, next) {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please slow down and try again shortly.'
      });
    }
    next();
  };
}

module.exports = {
  WORKSPACE_USER_ID,
  GUEST_USER_ID: WORKSPACE_USER_ID,
  publicUser,
  ensureDefaultWorkspaceUser,
  attachUser,
  requireAuth,
  assertProjectOwnership,
  createRateLimiter
};
