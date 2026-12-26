'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const { dbManager } = require('./src/db');
const { attachUser, createRateLimiter, ensureDefaultWorkspaceUser } = require('./src/middleware/auth');
const { EDITIONS, FEATURE_COMPATIBILITY, CANVAS_PRESETS, MAX_CANVAS_DIMENSION } = require('./src/config/constants');
const { LIMITS } = require('./src/config/constants');
const logger = require('./src/utils/logger');
const { AppError } = require('./src/utils/errors');

const authRoutes = require('./src/routes/auth');
const projectRoutes = require('./src/routes/projects');
const fileRoutes = require('./src/routes/files');
const textureRoutes = require('./src/routes/textures');
const modelRoutes = require('./src/routes/models');
const { router: mcpRouter, mcpJsonRpcHandler } = require('./src/routes/mcp');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (iframe-friendly for AI Studio preview, strict MIME/referrer)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Request timeout protection
  app.use((req, res, next) => {
    res.setTimeout(LIMITS.requestTimeoutMs, () => {
      if (!res.headersSent) {
        res.status(408).json({ success: false, message: 'Request timed out.' });
      }
    });
    next();
  });

  app.use(express.json({ limit: LIMITS.maxJsonBody }));
  app.use(createRateLimiter({ windowMs: 60 * 1000, max: 360 }));

  // Malformed JSON error guard
  app.use((err, _req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, message: 'Malformed JSON request body.' });
    }
    next(err);
  });

  // Serve Three.js locally with zero CDN or bundler
  app.use('/vendor/three/build', express.static(path.join(__dirname, 'node_modules/three/build')));
  app.use('/vendor/three/jsm', express.static(path.join(__dirname, 'node_modules/three/examples/jsm')));

  // Attach authenticated user (or seamless first-run local workspace user when no accounts exist)
  app.use(attachUser);

  // Health and configuration metadata (never exposes secrets or MongoDB URI)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Blockforge Studio',
      storage: dbManager.getStatus(),
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      success: true,
      editions: EDITIONS,
      compatibility: FEATURE_COMPATIBILITY,
      canvas_presets: CANVAS_PRESETS,
      max_canvas_dimension: MAX_CANVAS_DIMENSION,
      limits: {
        max_upload_bytes: LIMITS.maxUploadBytes,
        max_file_bytes: LIMITS.maxFileBytes
      }
    });
  });

  // REST API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/projects/:projectId/files', fileRoutes);
  app.use('/api/projects/:projectId/textures', textureRoutes);
  app.use('/api/projects/:projectId/models', modelRoutes);
  app.use('/api/mcp', mcpRouter);

  // Web MCP Server endpoints (JSON-RPC 2.0 + SSE info endpoint)
  app.post('/mcp', mcpJsonRpcHandler);
  app.get('/mcp', (_req, res) => {
    res.json({
      name: 'blockforge-studio-mcp',
      protocol: 'Model Context Protocol (JSON-RPC 2.0)',
      endpoint: '/mcp',
      sse_endpoint: '/mcp/sse',
      tools_catalog: '/api/mcp/tools'
    });
  });
  app.get('/mcp/sse', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const endpointEvent = `event: endpoint\ndata: /mcp\n\n`;
    res.write(endpointEvent);
    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20000);
    req.on('close', () => clearInterval(keepAlive));
  });

  // Serve vanilla HTML/CSS/JS frontend directly from public/
  app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

  // SPA fallback for non-API routes
  app.get(/^\/(?!api\/|mcp|vendor\/).*/, (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  // Central error handler (redacts secrets)
  app.use((err, _req, res, _next) => {
    const status = err instanceof AppError ? err.statusCode : (err.status || 500);
    const message = logger.redactSecrets(err.message || 'Internal server error');
    if (status >= 500) {
      logger.error('Server error', { status, error: message });
    }
    res.status(status).json({
      success: false,
      code: err.code || 'SERVER_ERROR',
      message
    });
  });

  return app;
}

async function seedSampleProjectIfEmpty() {
  try {
    const user = await ensureDefaultWorkspaceUser();
    const count = await dbManager.collection('projects').countDocuments({});
    if (count > 0) return;
    const projectService = require('./src/services/projectService');
    const { generateContent } = require('./src/services/minecraftTemplates');
    const fileService = require('./src/services/fileService');
    const pixelService = require('./src/services/pixelService');
    const modelService = require('./src/services/modelService');

    const proj = await projectService.createProject(user.id, {
      name: 'Emerald Citadel',
      description: 'Sample Bedrock add-on with custom emerald ore, blade, guardian mob, and recipe.',
      edition: 'bedrock',
      version: '1.21.50',
      pack_type: 'addon',
      namespace: 'citadel'
    });

    const ore = generateContent(proj, 'block', { id: 'emerald_shard_ore', name: 'Emerald Shard Ore', hardness: 3.5, light_emission: 4 });
    const blade = generateContent(proj, 'weapon', { id: 'citadel_blade', name: 'Citadel Blade', damage: 9, durability: 1450 });
    const mob = generateContent(proj, 'entity', { id: 'moss_sentinel', name: 'Moss Sentinel', health: 32, speed: 0.28 });
    const recipe = generateContent(proj, 'recipe', { id: 'citadel_blade_recipe', recipe_type: 'shaped', output: 'citadel:citadel_blade' });
    const fn = generateContent(proj, 'function', { id: 'grant_kit', name: 'Grant Starter Kit', commands: 'give @s citadel:citadel_blade 1\nsay Citadel kit granted!\n' });

    for (const gen of [ore, blade, mob, recipe, fn]) {
      for (const f of gen.files) {
        if (!f.mergeJson) {
          await fileService.upsertFile(proj.id, f.path, f.content);
        }
      }
    }

    await pixelService.generateTexture(proj.id, {
      name: 'emerald_shard_ore',
      pattern: 'ore',
      width: 16,
      height: 16,
      base_color: '#52525b',
      accent_color: '#22c55e',
      save_to_path: 'resource_pack/textures/blocks/emerald_shard_ore.png'
    });

    await pixelService.generateTexture(proj.id, {
      name: 'citadel_blade',
      pattern: 'sword',
      width: 16,
      height: 16,
      base_color: '#22c55e',
      accent_color: '#bbf7d0',
      save_to_path: 'resource_pack/textures/items/citadel_blade.png'
    });

    await modelService.createModel(proj, { name: 'moss_sentinel', format: 'bedrock_geometry' });
    await projectService.createSnapshot(proj, 'Seeded sample assets and 3D model');
    logger.info('Seeded sample project "Emerald Citadel".');
  } catch (err) {
    logger.warn('Could not seed sample project.', { error: err.message });
  }
}

async function start() {
  await dbManager.connect();
  await seedSampleProjectIfEmpty();

  const port = Number(process.env.PORT) || 3000;
  const host = '0.0.0.0';
  const app = createApp();
  const server = app.listen(port, host, () => {
    logger.info(`Blockforge Studio listening on http://${host}:${port}`);
  });

  const shutdown = async () => {
    logger.info('Shutting down gracefully...');
    server.close(async () => {
      await dbManager.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    logger.error('Fatal startup error.', { error: err.message });
    process.exit(1);
  });
}

module.exports = { createApp, start };
