'use strict';

const { dbManager } = require('../db');
const { uuid, sanitizeText, sanitizeSlug } = require('../utils/ids');
const { ValidationError, NotFoundError } = require('../utils/errors');
const fileService = require('./fileService');

function defaultBedrockModel(name = 'custom_entity', namespace = 'custom') {
  const slug = sanitizeSlug(name, 'entity');
  return {
    name: sanitizeText(name, 80) || 'Custom Entity',
    format: 'bedrock_geometry',
    identifier: `geometry.${namespace}.${slug}`,
    textureWidth: 64,
    textureHeight: 64,
    textureId: null,
    bones: [
      {
        name: 'root',
        parent: null,
        pivot: [0, 0, 0],
        rotation: [0, 0, 0],
        cubes: [
          { id: uuid(), name: 'body', origin: [-4, 8, -2], size: [8, 10, 4], uv: [16, 16], rotation: [0, 0, 0], scale: [1, 1, 1] }
        ]
      },
      {
        name: 'head',
        parent: 'root',
        pivot: [0, 18, 0],
        rotation: [0, 0, 0],
        cubes: [
          { id: uuid(), name: 'head_cube', origin: [-4, 18, -4], size: [8, 8, 8], uv: [0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }
        ]
      },
      {
        name: 'left_leg',
        parent: 'root',
        pivot: [-2, 8, 0],
        rotation: [0, 0, 0],
        cubes: [
          { id: uuid(), name: 'left_leg_cube', origin: [-3.5, 0, -1.5], size: [3, 8, 3], uv: [0, 16], rotation: [0, 0, 0], scale: [1, 1, 1] }
        ]
      },
      {
        name: 'right_leg',
        parent: 'root',
        pivot: [2, 8, 0],
        rotation: [0, 0, 0],
        cubes: [
          { id: uuid(), name: 'right_leg_cube', origin: [0.5, 0, -1.5], size: [3, 8, 3], uv: [0, 16], rotation: [0, 0, 0], scale: [1, 1, 1] }
        ]
      }
    ],
    animations: [
      {
        id: uuid(),
        name: 'idle',
        duration: 2.0,
        loop: true,
        keyframes: [
          { time: 0.0, bone: 'head', rotation: [0, 0, 0], position: [0, 0, 0] },
          { time: 1.0, bone: 'head', rotation: [6, 8, 0], position: [0, 0.4, 0] },
          { time: 2.0, bone: 'head', rotation: [0, 0, 0], position: [0, 0, 0] }
        ]
      }
    ]
  };
}

function defaultJavaModel(name = 'custom_block', namespace = 'custom') {
  const slug = sanitizeSlug(name, 'block');
  return {
    name: sanitizeText(name, 80) || 'Custom Block',
    format: 'java_model',
    identifier: `${namespace}:block/${slug}`,
    textureWidth: 16,
    textureHeight: 16,
    textureId: null,
    bones: [
      {
        name: 'elements',
        parent: null,
        pivot: [0, 0, 0],
        rotation: [0, 0, 0],
        cubes: [
          { id: uuid(), name: 'base_block', origin: [-8, 0, -8], size: [16, 16, 16], uv: [0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }
        ]
      }
    ],
    animations: []
  };
}

function toBedrockGeoJson(model) {
  return {
    format_version: '1.12.0',
    'minecraft:geometry': [
      {
        description: {
          identifier: model.identifier,
          texture_width: model.textureWidth || 64,
          texture_height: model.textureHeight || 64,
          visible_bounds_width: 3,
          visible_bounds_height: 3,
          visible_bounds_offset: [0, 1.5, 0]
        },
        bones: (model.bones || []).map((b) => ({
          name: b.name,
          ...(b.parent ? { parent: b.parent } : {}),
          pivot: b.pivot || [0, 0, 0],
          ...(b.rotation && b.rotation.some((v) => v !== 0) ? { rotation: b.rotation } : {}),
          cubes: (b.cubes || []).map((c) => ({
            origin: c.origin,
            size: c.size,
            uv: c.uv || [0, 0],
            ...(c.rotation && c.rotation.some((v) => v !== 0) ? { rotation: c.rotation } : {})
          }))
        }))
      }
    ]
  };
}

function toJavaModelJson(model) {
  const elements = [];
  for (const b of model.bones || []) {
    for (const c of b.cubes || []) {
      const from = [c.origin[0] + 8, c.origin[1], c.origin[2] + 8];
      const to = [from[0] + c.size[0], from[1] + c.size[1], from[2] + c.size[2]];
      elements.push({
        name: c.name || 'cube',
        from,
        to,
        faces: {
          north: { uv: [0, 0, 16, 16], texture: '#all' },
          east: { uv: [0, 0, 16, 16], texture: '#all' },
          south: { uv: [0, 0, 16, 16], texture: '#all' },
          west: { uv: [0, 0, 16, 16], texture: '#all' },
          up: { uv: [0, 0, 16, 16], texture: '#all' },
          down: { uv: [0, 0, 16, 16], texture: '#all' }
        }
      });
    }
  }
  return {
    parent: 'block/block',
    textures: { all: model.identifier },
    elements
  };
}

function fromMinecraftModelJson(json, projectEdition) {
  if (json && json['minecraft:geometry'] && Array.isArray(json['minecraft:geometry'])) {
    if (projectEdition === 'java') {
      throw new ValidationError('This is a Bedrock geometry file. Java Edition projects cannot silently convert Bedrock entity geometry.');
    }
    const geo = json['minecraft:geometry'][0];
    return {
      format: 'bedrock_geometry',
      identifier: geo.description?.identifier || 'geometry.custom.imported',
      textureWidth: geo.description?.texture_width || 64,
      textureHeight: geo.description?.texture_height || 64,
      bones: (geo.bones || []).map((b) => ({
        name: b.name || 'bone',
        parent: b.parent || null,
        pivot: Array.isArray(b.pivot) ? b.pivot : [0, 0, 0],
        rotation: Array.isArray(b.rotation) ? b.rotation : [0, 0, 0],
        cubes: (b.cubes || []).map((c, idx) => ({
          id: uuid(),
          name: `${b.name || 'cube'}_${idx + 1}`,
          origin: Array.isArray(c.origin) ? c.origin : [-4, 0, -4],
          size: Array.isArray(c.size) ? c.size : [8, 8, 8],
          uv: Array.isArray(c.uv) ? c.uv : [0, 0],
          rotation: Array.isArray(c.rotation) ? c.rotation : [0, 0, 0],
          scale: [1, 1, 1]
        }))
      })),
      animations: []
    };
  }
  if (json && Array.isArray(json.elements)) {
    if (projectEdition === 'bedrock') {
      throw new ValidationError('This is a Java block/item model file. Bedrock Edition projects cannot silently convert Java model JSON.');
    }
    return {
      format: 'java_model',
      identifier: json.textures?.all || 'custom:block/imported',
      textureWidth: 16,
      textureHeight: 16,
      bones: [
        {
          name: 'elements',
          parent: null,
          pivot: [0, 0, 0],
          rotation: [0, 0, 0],
          cubes: json.elements.map((el, idx) => {
            const from = el.from || [0, 0, 0];
            const to = el.to || [16, 16, 16];
            return {
              id: uuid(),
              name: el.name || `element_${idx + 1}`,
              origin: [from[0] - 8, from[1], from[2] - 8],
              size: [to[0] - from[0], to[1] - from[1], to[2] - from[2]],
              uv: [0, 0],
              rotation: [0, 0, 0],
              scale: [1, 1, 1]
            };
          })
        }
      ],
      animations: []
    };
  }
  throw new ValidationError('Unrecognized Minecraft model format. Expected Bedrock "minecraft:geometry" or Java "elements" JSON.');
}

async function listModels(projectId) {
  return dbManager.collection('models').find({ projectId }).sort({ updatedAt: -1 }).toArray();
}

async function createModel(project, input = {}) {
  const format = input.format || (project.edition === 'bedrock' ? 'bedrock_geometry' : 'java_model');
  if (project.edition === 'bedrock' && format === 'java_model') {
    throw new ValidationError('Java models are not supported inside a Bedrock Edition project.');
  }
  if (project.edition === 'java' && format === 'bedrock_geometry') {
    throw new ValidationError('Bedrock entity geometry is not supported inside a Java Edition project.');
  }
  const base = format === 'bedrock_geometry'
    ? defaultBedrockModel(input.name || 'custom_entity', project.namespace)
    : defaultJavaModel(input.name || 'custom_block', project.namespace);

  const now = new Date().toISOString();
  const doc = {
    id: uuid(),
    projectId: project.id,
    path: input.path || null,
    ...base,
    ...(Array.isArray(input.bones) ? { bones: input.bones } : {}),
    ...(Array.isArray(input.animations) ? { animations: input.animations } : {}),
    ...(input.textureId ? { textureId: input.textureId } : {}),
    createdAt: now,
    updatedAt: now
  };
  await dbManager.collection('models').insertOne(doc);
  return doc;
}

async function updateModel(projectId, modelId, patch = {}) {
  const existing = await dbManager.collection('models').findOne({ projectId, id: modelId });
  if (!existing) throw new NotFoundError(`Model "${modelId}" not found.`);
  const set = { updatedAt: new Date().toISOString() };
  if (patch.name !== undefined) set.name = sanitizeText(patch.name, 80);
  if (patch.identifier !== undefined) set.identifier = sanitizeText(patch.identifier, 120);
  if (patch.textureWidth !== undefined) set.textureWidth = Math.max(8, Math.min(2048, Number(patch.textureWidth) || 64));
  if (patch.textureHeight !== undefined) set.textureHeight = Math.max(8, Math.min(2048, Number(patch.textureHeight) || 64));
  if (patch.textureId !== undefined) set.textureId = patch.textureId || null;
  if (Array.isArray(patch.bones)) set.bones = patch.bones;
  if (Array.isArray(patch.animations)) set.animations = patch.animations;
  await dbManager.collection('models').updateOne({ id: modelId }, { $set: set });
  return dbManager.collection('models').findOne({ id: modelId });
}

async function deleteModel(projectId, modelId) {
  const res = await dbManager.collection('models').deleteOne({ projectId, id: modelId });
  if (res.deletedCount === 0) throw new NotFoundError(`Model "${modelId}" not found.`);
  return { deleted: true, id: modelId };
}

async function exportModelToProject(project, modelId, savePath = null) {
  const model = await dbManager.collection('models').findOne({ projectId: project.id, id: modelId });
  if (!model) throw new NotFoundError(`Model "${modelId}" not found.`);
  const slug = sanitizeSlug(model.name, 'model');
  const json = model.format === 'bedrock_geometry' ? toBedrockGeoJson(model) : toJavaModelJson(model);
  const content = JSON.stringify(json, null, 2);
  const targetPath = savePath || (
    model.format === 'bedrock_geometry'
      ? `resource_pack/models/entity/${slug}.geo.json`
      : `resource_pack/assets/${project.namespace}/models/block/${slug}.json`
  );
  const file = await fileService.upsertFile(project.id, targetPath, content);
  await dbManager.collection('models').updateOne({ id: modelId }, { $set: { path: file.path, updatedAt: new Date().toISOString() } });
  return { file, json };
}

module.exports = {
  toBedrockGeoJson,
  toJavaModelJson,
  fromMinecraftModelJson,
  listModels,
  createModel,
  updateModel,
  deleteModel,
  exportModelToProject
};
