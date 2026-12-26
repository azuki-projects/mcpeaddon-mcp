'use strict';

const fileService = require('../../services/fileService');
const { generateContent, generatePackScaffold } = require('../../services/minecraftTemplates');
const { assertProjectOwnership } = require('../../middleware/auth');
const { NotFoundError } = require('../../utils/errors');
const { toolSuccess, toolFailure } = require('../../utils/response');

async function getOwnedProject(args, ctx) {
  const project = await assertProjectOwnership(args.project_id, ctx.user);
  if (!project) throw new NotFoundError(`Project "${args.project_id}" not found.`);
  return project;
}

function deepMerge(target, patch) {
  const out = { ...(target || {}) };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function applyGeneratedFiles(project, contentType, args) {
  const gen = generateContent(project, contentType, args);
  if (!gen.supported) {
    return toolFailure(gen.warning || `${contentType} is not supported for ${project.edition} Edition.`, {
      project_id: project.id,
      code: 'UNSUPPORTED_EDITION_FEATURE',
      warnings: [gen.warning]
    });
  }
  const written = [];
  for (const entry of gen.files) {
    if (entry.mergeJson) {
      let existing = {};
      try {
        const cur = await fileService.readFile(project.id, entry.path);
        existing = JSON.parse(cur.content || '{}');
      } catch {}
      const merged = deepMerge(existing, entry.mergeJson);
      const file = await fileService.upsertFile(project.id, entry.path, JSON.stringify(merged, null, 2));
      written.push(file);
    } else {
      const file = args.overwrite === false
        ? await fileService.createFile(project.id, entry.path, entry.content, { overwrite: false })
        : await fileService.upsertFile(project.id, entry.path, entry.content);
      written.push(file);
    }
  }
  return toolSuccess(`Generated ${contentType} "${gen.identifier}" (${written.length} file(s)).`, {
    project_id: project.id,
    file_path: written[0]?.path,
    affected_files: written.map((f) => f.path),
    data: {
      identifier: gen.identifier,
      edition: project.edition,
      version: project.version,
      files: written.map((f) => ({ path: f.path, name: f.name, size: f.size, version: f.version }))
    },
    warnings: gen.warning ? [gen.warning] : undefined
  });
}

const contentTypes = [
  'block', 'item', 'entity', 'weapon', 'armor', 'recipe', 'loot_table',
  'function', 'particle', 'animation', 'sound_definition', 'structure', 'behavior'
];

const handlers = {};
for (const ct of contentTypes) {
  handlers[`create_${ct}`] = async (args, ctx) => {
    const project = await getOwnedProject(args, ctx);
    return applyGeneratedFiles(project, ct, args);
  };
}

handlers.create_resource_pack = async (args, ctx) => {
  const project = await getOwnedProject(args, ctx);
  const scaffold = generatePackScaffold(project, 'resource_pack');
  const written = [];
  for (const s of scaffold) {
    const f = await fileService.upsertFile(project.id, s.path, s.content);
    written.push(f);
  }
  return toolSuccess(`Scaffolded resource pack (${written.length} file(s)).`, {
    project_id: project.id,
    affected_files: written.map((f) => f.path),
    data: { files: written.map((f) => ({ path: f.path, size: f.size, version: f.version })) }
  });
};

handlers.create_behavior_pack = async (args, ctx) => {
  const project = await getOwnedProject(args, ctx);
  const scaffold = generatePackScaffold(project, 'behavior_pack');
  const written = [];
  for (const s of scaffold) {
    const f = await fileService.upsertFile(project.id, s.path, s.content);
    written.push(f);
  }
  return toolSuccess(`Scaffolded ${project.edition === 'java' ? 'data' : 'behavior'} pack (${written.length} file(s)).`, {
    project_id: project.id,
    affected_files: written.map((f) => f.path),
    data: { files: written.map((f) => ({ path: f.path, size: f.size, version: f.version })) }
  });
};

module.exports = handlers;
