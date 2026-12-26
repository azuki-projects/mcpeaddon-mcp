'use strict';

const { TOOL_DEFINITIONS, TOOL_MAP } = require('./toolDefinitions');
const projectTools = require('./handlers/projectTools');
const fileTools = require('./handlers/fileTools');
const minecraftTools = require('./handlers/minecraftTools');
const validationTools = require('./handlers/validationTools');
const drawingTools = require('./handlers/drawingTools');
const { dbManager } = require('../db');
const { uuid } = require('../utils/ids');
const { ValidationError } = require('../utils/errors');
const { toolFailure } = require('../utils/response');
const logger = require('../utils/logger');

const HANDLERS = {
  ...projectTools,
  ...fileTools,
  ...minecraftTools,
  ...validationTools,
  ...drawingTools
};

function validateArgsAgainstSchema(args, schema) {
  if (!schema) return;
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (Array.isArray(schema.required)) {
    for (const key of schema.required) {
      if (input[key] === undefined || input[key] === null || input[key] === '') {
        throw new ValidationError(`Missing required argument "${key}".`);
      }
    }
  }
  const props = schema.properties || {};
  for (const [k, rule] of Object.entries(props)) {
    if (input[k] === undefined) continue;
    const val = input[k];
    if (rule.type === 'string' && typeof val !== 'string') {
      throw new ValidationError(`Argument "${k}" must be a string.`);
    }
    if (rule.type === 'integer' && (!Number.isInteger(Number(val)) || typeof val === 'boolean')) {
      throw new ValidationError(`Argument "${k}" must be an integer.`);
    }
    if (rule.type === 'number' && !Number.isFinite(Number(val))) {
      throw new ValidationError(`Argument "${k}" must be a number.`);
    }
    if (rule.type === 'boolean' && typeof val !== 'boolean') {
      throw new ValidationError(`Argument "${k}" must be a boolean.`);
    }
    if (rule.type === 'array' && !Array.isArray(val)) {
      throw new ValidationError(`Argument "${k}" must be an array.`);
    }
    if (rule.type === 'object' && (typeof val !== 'object' || val === null || Array.isArray(val))) {
      throw new ValidationError(`Argument "${k}" must be an object.`);
    }
    if (Array.isArray(rule.enum) && !rule.enum.includes(val)) {
      throw new ValidationError(`Argument "${k}" must be one of: ${rule.enum.join(', ')}.`);
    }
    if (rule.minimum !== undefined && Number(val) < rule.minimum) {
      throw new ValidationError(`Argument "${k}" must be >= ${rule.minimum}.`);
    }
    if (rule.maximum !== undefined && Number(val) > rule.maximum) {
      throw new ValidationError(`Argument "${k}" must be <= ${rule.maximum}.`);
    }
  }
}

async function logToolCall({ user, toolName, args, result, durationMs, source = 'mcp' }) {
  try {
    // Redact large base64 payloads so AI history stays compact
    const safeArgs = {};
    for (const [k, v] of Object.entries(args || {})) {
      if (k === 'png_base64' && typeof v === 'string' && v.length > 120) {
        safeArgs[k] = `[base64 PNG, ${v.length} chars]`;
      } else if (k === 'content' && typeof v === 'string' && v.length > 240) {
        safeArgs[k] = `${v.slice(0, 240)}... (${v.length} chars)`;
      } else {
        safeArgs[k] = v;
      }
    }
    await dbManager.collection('ai_history').insertOne({
      id: uuid(),
      userId: user ? user.id : 'anonymous',
      projectId: args?.project_id || result?.project_id || null,
      source,
      toolName,
      arguments: safeArgs,
      success: Boolean(result?.success),
      message: result?.message || '',
      errorCount: Array.isArray(result?.errors) ? result.errors.length : 0,
      durationMs,
      createdAt: new Date().toISOString()
    });
  } catch (err) {
    logger.warn('Failed to log MCP history entry.', { error: err.message });
  }
}

async function executeTool(toolName, rawArgs, ctx = {}) {
  const start = Date.now();
  const def = TOOL_MAP.get(toolName);
  const handler = HANDLERS[toolName];
  if (!def || !handler) {
    return toolFailure(`Unknown MCP tool "${toolName}".`, { code: 'UNKNOWN_TOOL' });
  }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  let result;
  try {
    validateArgsAgainstSchema(args, def.inputSchema);
    result = await handler(args, ctx);
  } catch (err) {
    result = toolFailure(err.message || 'Tool execution failed.', {
      project_id: args.project_id,
      file_path: args.path || args.file_path,
      code: err.code || 'TOOL_ERROR',
      errors: [{ code: err.code || 'TOOL_ERROR', message: err.message }]
    });
  }
  const durationMs = Date.now() - start;
  if (ctx.recordHistory !== false && dbManager.getStatus().connected) {
    await logToolCall({ user: ctx.user, toolName, args, result, durationMs, source: ctx.source || 'mcp' });
  }
  return result;
}

async function handleJsonRpc(payload, ctx = {}) {
  if (!payload || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: payload?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' }
    };
  }
  const { id, method, params } = payload;

  try {
    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
            serverInfo: { name: 'blockforge-studio-mcp', version: '1.0.0' }
          }
        };

      case 'notifications/initialized':
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOL_DEFINITIONS.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema
            }))
          }
        };

      case 'tools/call': {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        const toolResult = await executeTool(toolName, toolArgs, { ...ctx, source: 'mcp_jsonrpc' });
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }],
            structuredContent: toolResult,
            isError: !toolResult.success
          }
        };
      }

      case 'resources/list': {
        const projects = ctx.user
          ? await dbManager.collection('projects').find({ ownerId: ctx.user.id }).toArray()
          : [];
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: projects.map((p) => ({
              uri: `blockforge://projects/${p.id}`,
              name: p.name,
              description: `${p.edition} ${p.version} project`,
              mimeType: 'application/json'
            }))
          }
        };
      }

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method "${method}" not found.` }
        };
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err.message || 'Internal MCP server error.' }
    };
  }
}

module.exports = {
  TOOL_DEFINITIONS,
  HANDLERS,
  executeTool,
  handleJsonRpc,
  validateArgsAgainstSchema
};
