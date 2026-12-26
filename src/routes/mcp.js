'use strict';

const express = require('express');
const router = express.Router();
const { dbManager } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { TOOL_DEFINITIONS, executeTool, handleJsonRpc } = require('../mcp/server');

// REST catalog of all MCP tools
router.get('/tools', (_req, res) => {
  res.json({
    success: true,
    count: TOOL_DEFINITIONS.length,
    tools: TOOL_DEFINITIONS
  });
});

// Direct REST invocation (authenticated)
router.post('/call', requireAuth, async (req, res, next) => {
  try {
    const { tool, arguments: toolArgs } = req.body || {};
    const result = await executeTool(tool, toolArgs || {}, { user: req.user, source: 'workspace_ui' });
    res.status(result.success ? 200 : 400).json(result);
  } catch (err) {
    next(err);
  }
});

// AI tool-call history
router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const query = { userId: req.user.id };
    if (req.query.project_id) query.projectId = String(req.query.project_id);
    const entries = await dbManager.collection('ai_history')
      .find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    res.json({ success: true, history: entries });
  } catch (err) {
    next(err);
  }
});

// JSON-RPC 2.0 handler exposed as helper for /mcp endpoint
async function mcpJsonRpcHandler(req, res, next) {
  try {
    const body = req.body;
    if (Array.isArray(body)) {
      const responses = await Promise.all(body.map((item) => handleJsonRpc(item, { user: req.user })));
      return res.json(responses);
    }
    const response = await handleJsonRpc(body, { user: req.user });
    res.json(response);
  } catch (err) {
    next(err);
  }
}

module.exports = { router, mcpJsonRpcHandler };
