'use strict';

const { EDITIONS, FEATURE_COMPATIBILITY } = require('../config/constants');
const { uuid, sanitizeSlug, sanitizeNamespace } = require('../utils/ids');
const { ValidationError } = require('../utils/errors');

function getEditionConfig(edition, version) {
  const ed = EDITIONS[edition];
  if (!ed) {
    throw new ValidationError(`Unsupported edition "${edition}". Use "bedrock" or "java".`);
  }
  const verObj = ed.versions.find((v) => v.id === version) || ed.versions[0];
  return { editionConfig: ed, versionConfig: verObj };
}

function checkFeatureCompatibility(edition, feature) {
  const info = FEATURE_COMPATIBILITY[feature];
  if (!info) {
    return { supported: true, note: 'Standard project asset.' };
  }
  return {
    supported: Boolean(info[edition]),
    note: info.note
  };
}

function buildBedrockManifest({ name, description, namespace, type, versionConfig, headerUuid, moduleUuid, dependencyUuid }) {
  const isBehavior = type === 'data' || type === 'behavior_pack';
  const manifest = {
    format_version: 2,
    header: {
      name: `${name} (${isBehavior ? 'BP' : 'RP'})`,
      description: description || `${name} ${isBehavior ? 'behavior' : 'resource'} pack`,
      uuid: headerUuid || uuid(),
      version: [1, 0, 0],
      min_engine_version: versionConfig.minEngine
    },
    modules: [
      {
        type: isBehavior ? 'data' : 'resources',
        uuid: moduleUuid || uuid(),
        version: [1, 0, 0]
      }
    ],
    metadata: {
      authors: [namespace || 'blockforge'],
      generated_with: { blockforge_studio: ['1.0.0'] }
    }
  };
  if (dependencyUuid) {
    manifest.dependencies = [
      { uuid: dependencyUuid, version: [1, 0, 0] }
    ];
  }
  return manifest;
}

function buildJavaPackMcmeta({ name, description, type, versionConfig }) {
  const isData = type === 'data' || type === 'behavior_pack';
  return {
    pack: {
      pack_format: isData ? versionConfig.packFormatData : versionConfig.packFormatResource,
      description: description || `${name} (${isData ? 'Data Pack' : 'Resource Pack'})`
    }
  };
}

function generatePackScaffold(project, packType) {
  const { editionConfig, versionConfig } = getEditionConfig(project.edition, project.version);
  const ns = sanitizeNamespace(project.namespace, 'custom');
  const files = [];

  if (editionConfig.id === 'bedrock') {
    const bpHeaderUuid = project.config?.bpHeaderUuid || uuid();
    const rpHeaderUuid = project.config?.rpHeaderUuid || uuid();
    if (packType === 'addon' || packType === 'behavior_pack') {
      files.push({
        path: 'behavior_pack/manifest.json',
        content: JSON.stringify(buildBedrockManifest({
          name: project.name,
          description: project.description,
          namespace: ns,
          type: 'data',
          versionConfig,
          headerUuid: bpHeaderUuid,
          moduleUuid: uuid(),
          dependencyUuid: packType === 'addon' ? rpHeaderUuid : null
        }), null, 2)
      });
      files.push({
        path: 'behavior_pack/texts/en_US.lang',
        content: `pack.name=${project.name} BP\npack.description=${project.description || 'Behavior Pack'}\n`
      });
      files.push({
        path: 'behavior_pack/functions/tick.json',
        content: JSON.stringify({ values: [] }, null, 2)
      });
    }
    if (packType === 'addon' || packType === 'resource_pack') {
      files.push({
        path: 'resource_pack/manifest.json',
        content: JSON.stringify(buildBedrockManifest({
          name: project.name,
          description: project.description,
          namespace: ns,
          type: 'resources',
          versionConfig,
          headerUuid: rpHeaderUuid,
          moduleUuid: uuid(),
          dependencyUuid: null
        }), null, 2)
      });
      files.push({
        path: 'resource_pack/texts/en_US.lang',
        content: `pack.name=${project.name} RP\npack.description=${project.description || 'Resource Pack'}\n`
      });
      files.push({
        path: 'resource_pack/textures/terrain_texture.json',
        content: JSON.stringify({
          resource_pack_name: ns,
          texture_name: 'atlas.terrain',
          padding: 8,
          num_mip_levels: 4,
          texture_data: {}
        }, null, 2)
      });
      files.push({
        path: 'resource_pack/textures/item_texture.json',
        content: JSON.stringify({
          resource_pack_name: ns,
          texture_name: 'atlas.items',
          texture_data: {}
        }, null, 2)
      });
      files.push({
        path: 'resource_pack/sounds/sound_definitions.json',
        content: JSON.stringify({
          format_version: '1.14.0',
          sound_definitions: {}
        }, null, 2)
      });
    }
  } else {
    if (packType === 'addon' || packType === 'behavior_pack') {
      files.push({
        path: 'data_pack/pack.mcmeta',
        content: JSON.stringify(buildJavaPackMcmeta({
          name: project.name,
          description: project.description,
          type: 'data',
          versionConfig
        }), null, 2)
      });
      files.push({
        path: `data_pack/data/minecraft/tags/function${versionConfig.dataDirPrefix}/load.json`,
        content: JSON.stringify({ values: [`${ns}:init`] }, null, 2)
      });
      files.push({
        path: `data_pack/data/${ns}/function${versionConfig.dataDirPrefix}/init.mcfunction`,
        content: `# ${project.name} initialization\nsay ${project.name} loaded!\n`
      });
    }
    if (packType === 'addon' || packType === 'resource_pack') {
      files.push({
        path: 'resource_pack/pack.mcmeta',
        content: JSON.stringify(buildJavaPackMcmeta({
          name: project.name,
          description: project.description,
          type: 'resources',
          versionConfig
        }), null, 2)
      });
      files.push({
        path: `resource_pack/assets/${ns}/lang/en_us.json`,
        content: JSON.stringify({}, null, 2)
      });
      files.push({
        path: `resource_pack/assets/${ns}/sounds.json`,
        content: JSON.stringify({}, null, 2)
      });
    }
  }
  return files;
}

function generateContent(project, contentType, params = {}) {
  const { editionConfig, versionConfig } = getEditionConfig(project.edition, project.version);
  const compat = checkFeatureCompatibility(editionConfig.id, contentType);
  if (!compat.supported) {
    return { supported: false, warning: compat.note, files: [] };
  }

  const ns = sanitizeNamespace(params.namespace || project.namespace, 'custom');
  const slug = sanitizeSlug(params.id || params.name, contentType);
  const displayName = params.name || slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const fullId = `${ns}:${slug}`;
  const files = [];
  const p = versionConfig.dataDirPrefix || '';

  if (editionConfig.id === 'bedrock') {
    switch (contentType) {
      case 'block':
        files.push({
          path: `behavior_pack/blocks/${slug}.json`,
          content: JSON.stringify({
            format_version: versionConfig.blockFormat,
            'minecraft:block': {
              description: {
                identifier: fullId,
                menu_category: { category: params.category || 'construction' }
              },
              components: {
                'minecraft:destructible_by_mining': { seconds_to_destroy: Number(params.hardness) || 2.0 },
                'minecraft:destructible_by_explosion': { explosion_resistance: Number(params.resistance) || 6.0 },
                'minecraft:light_emission': Math.min(15, Math.max(0, Number(params.light_emission) || 0)),
                'minecraft:friction': Number(params.friction) || 0.4,
                'minecraft:map_color': params.map_color || '#4a7c59',
                'minecraft:material_instances': {
                  '*': { texture: `${ns}_${slug}`, render_method: 'opaque' }
                }
              }
            }
          }, null, 2)
        });
        files.push({
          path: `resource_pack/blocks.json`,
          mergeJson: { [fullId]: { textures: `${ns}_${slug}`, sound: params.sound || 'stone' } }
        });
        break;

      case 'item':
        files.push({
          path: `behavior_pack/items/${slug}.json`,
          content: JSON.stringify({
            format_version: versionConfig.itemFormat,
            'minecraft:item': {
              description: {
                identifier: fullId,
                menu_category: { category: params.category || 'items' }
              },
              components: {
                'minecraft:max_stack_size': Math.min(64, Math.max(1, Number(params.max_stack_size) || 64)),
                'minecraft:icon': `${ns}_${slug}`,
                'minecraft:display_name': { value: displayName },
                'minecraft:hand_equipped': Boolean(params.hand_equipped)
              }
            }
          }, null, 2)
        });
        break;

      case 'weapon':
        files.push({
          path: `behavior_pack/items/${slug}.json`,
          content: JSON.stringify({
            format_version: versionConfig.itemFormat,
            'minecraft:item': {
              description: {
                identifier: fullId,
                menu_category: { category: 'equipment', group: 'itemGroup.name.sword' }
              },
              components: {
                'minecraft:max_stack_size': 1,
                'minecraft:hand_equipped': true,
                'minecraft:damage': Number(params.damage) || 8,
                'minecraft:durability': { max_durability: Number(params.durability) || 1200 },
                'minecraft:icon': `${ns}_${slug}`,
                'minecraft:display_name': { value: displayName },
                'minecraft:enchantable': { value: 14, slot: 'sword' }
              }
            }
          }, null, 2)
        });
        break;

      case 'armor':
        files.push({
          path: `behavior_pack/items/${slug}.json`,
          content: JSON.stringify({
            format_version: versionConfig.itemFormat,
            'minecraft:item': {
              description: {
                identifier: fullId,
                menu_category: { category: 'equipment' }
              },
              components: {
                'minecraft:max_stack_size': 1,
                'minecraft:icon': `${ns}_${slug}`,
                'minecraft:display_name': { value: displayName },
                'minecraft:durability': { max_durability: Number(params.durability) || 450 },
                'minecraft:wearable': {
                  slot: params.slot || 'slot.armor.chest',
                  protection: Number(params.protection) || 6
                }
              }
            }
          }, null, 2)
        });
        break;

      case 'entity':
        files.push({
          path: `behavior_pack/entities/${slug}.json`,
          content: JSON.stringify({
            format_version: versionConfig.entityFormat,
            'minecraft:entity': {
              description: {
                identifier: fullId,
                is_spawnable: true,
                is_summonable: true,
                is_experimental: false
              },
              components: {
                'minecraft:type_family': { family: [params.family || 'mob', slug] },
                'minecraft:health': { value: Number(params.health) || 20, max: Number(params.health) || 20 },
                'minecraft:movement': { value: Number(params.speed) || 0.25 },
                'minecraft:collision_box': { width: Number(params.width) || 0.6, height: Number(params.height) || 1.8 },
                'minecraft:physics': {},
                'minecraft:navigation.walk': { can_path_over_water: true, avoid_water: true },
                'minecraft:movement.basic': {},
                'minecraft:behavior.float': { priority: 0 },
                'minecraft:behavior.random_stroll': { priority: 6, speed_multiplier: 1.0 },
                'minecraft:behavior.look_at_player': { priority: 7, look_distance: 8 }
              }
            }
          }, null, 2)
        });
        files.push({
          path: `resource_pack/entity/${slug}.entity.json`,
          content: JSON.stringify({
            format_version: '1.10.0',
            'minecraft:client_entity': {
              description: {
                identifier: fullId,
                materials: { default: 'entity_alphatest' },
                textures: { default: `textures/entity/${slug}` },
                geometry: { default: `geometry.${ns}.${slug}` },
                render_controllers: ['controller.render.default'],
                spawn_egg: {
                  base_color: params.egg_base_color || '#2c5e3b',
                  overlay_color: params.egg_overlay_color || '#7ae582'
                }
              }
            }
          }, null, 2)
        });
        break;

      case 'recipe': {
        const recipeType = params.recipe_type || 'shaped';
        const outputItem = params.output || `${ns}:${slug}`;
        const outputCount = Number(params.count) || 1;
        const body = recipeType === 'shapeless'
          ? {
              format_version: '1.20.10',
              'minecraft:recipe_shapeless': {
                description: { identifier: fullId },
                tags: ['crafting_table'],
                ingredients: params.ingredients || [{ item: 'minecraft:iron_ingot' }, { item: 'minecraft:stick' }],
                result: { item: outputItem, count: outputCount }
              }
            }
          : recipeType === 'smelting'
            ? {
                format_version: '1.20.10',
                'minecraft:recipe_furnace': {
                  description: { identifier: fullId },
                  tags: ['furnace'],
                  input: params.input || 'minecraft:iron_ore',
                  output: outputItem
                }
              }
            : {
                format_version: '1.20.10',
                'minecraft:recipe_shaped': {
                  description: { identifier: fullId },
                  tags: ['crafting_table'],
                  pattern: params.pattern || ['###', ' | ', ' | '],
                  key: params.key || { '#': { item: 'minecraft:diamond' }, '|': { item: 'minecraft:stick' } },
                  result: { item: outputItem, count: outputCount }
                }
              };
        files.push({
          path: `behavior_pack/recipes/${slug}.json`,
          content: JSON.stringify(body, null, 2)
        });
        break;
      }

      case 'loot_table':
        files.push({
          path: `behavior_pack/loot_tables/${params.category || 'blocks'}/${slug}.json`,
          content: JSON.stringify({
            pools: [
              {
                rolls: Number(params.rolls) || 1,
                entries: params.entries || [
                  {
                    type: 'item',
                    name: params.drop_item || fullId,
                    weight: 1,
                    functions: [{ function: 'set_count', count: { min: 1, max: Number(params.max_count) || 1 } }]
                  }
                ]
              }
            ]
          }, null, 2)
        });
        break;

      case 'function':
        files.push({
          path: `behavior_pack/functions/${slug}.mcfunction`,
          content: params.commands || `# ${displayName}\nsay Running ${fullId}\n`
        });
        break;

      case 'particle':
        files.push({
          path: `resource_pack/particles/${slug}.particle.json`,
          content: JSON.stringify({
            format_version: '1.10.0',
            particle_effect: {
              description: {
                identifier: fullId,
                basic_render_parameters: {
                  material: 'particles_alpha',
                  texture: 'textures/particle/particles'
                }
              },
              components: {
                'minecraft:emitter_rate_instant': { num_particles: Number(params.count) || 12 },
                'minecraft:emitter_lifetime_once': { active_time: 1 },
                'minecraft:emitter_shape_point': {},
                'minecraft:particle_lifetime_expression': { max_lifetime: Number(params.lifetime) || 1.2 },
                'minecraft:particle_initial_speed': Number(params.speed) || 2.5,
                'minecraft:particle_appearance_billboard': {
                  size: [0.15, 0.15],
                  facing_camera_mode: 'rotate_xyz'
                }
              }
            }
          }, null, 2)
        });
        break;

      case 'animation':
        files.push({
          path: `resource_pack/animations/${slug}.animation.json`,
          content: JSON.stringify({
            format_version: '1.8.0',
            animations: {
              [`animation.${slug}.${params.clip_name || 'idle'}`]: {
                loop: params.loop !== false,
                animation_length: Number(params.duration) || 1.0,
                bones: {
                  root: {
                    position: {
                      '0.0': [0, 0, 0],
                      '0.5': [0, 2, 0],
                      '1.0': [0, 0, 0]
                    }
                  }
                }
              }
            }
          }, null, 2)
        });
        break;

      case 'sound_definition':
        files.push({
          path: 'resource_pack/sounds/sound_definitions.json',
          mergeJson: {
            sound_definitions: {
              [`${ns}.${slug}`]: {
                category: params.category || 'neutral',
                sounds: [
                  { name: `sounds/${ns}/${slug}`, volume: Number(params.volume) || 1.0, pitch: Number(params.pitch) || 1.0 }
                ]
              }
            }
          }
        });
        break;

      case 'structure':
        files.push({
          path: `behavior_pack/structures/${slug}.meta.json`,
          content: JSON.stringify({
            identifier: fullId,
            display_name: displayName,
            dimensions: params.dimensions || [8, 8, 8],
            edition: 'bedrock',
            note: 'Place binary .mcstructure file alongside this descriptor after exporting from a Structure Block in Minecraft.'
          }, null, 2)
        });
        break;

      case 'behavior':
        files.push({
          path: `behavior_pack/entities/${slug}.behavior.json`,
          content: JSON.stringify({
            format_version: versionConfig.entityFormat,
            identifier: fullId,
            component_groups: params.component_groups || {
              [`${ns}:default_mode`]: {
                'minecraft:movement': { value: 0.25 }
              }
            },
            events: params.events || {
              'minecraft:entity_spawned': {
                add: { component_groups: [`${ns}:default_mode`] }
              }
            }
          }, null, 2)
        });
        break;

      default:
        throw new ValidationError(`Unknown content type "${contentType}".`);
    }
  } else {
    // Java Edition layouts
    switch (contentType) {
      case 'block':
        files.push({
          path: `resource_pack/assets/${ns}/blockstates/${slug}.json`,
          content: JSON.stringify({ variants: { '': { model: `${ns}:block/${slug}` } } }, null, 2)
        });
        files.push({
          path: `resource_pack/assets/${ns}/models/block/${slug}.json`,
          content: JSON.stringify({
            parent: 'minecraft:block/cube_all',
            textures: { all: `${ns}:block/${slug}` }
          }, null, 2)
        });
        files.push({
          path: `data_pack/data/${ns}/loot_table${p}/blocks/${slug}.json`,
          content: JSON.stringify({
            type: 'minecraft:block',
            pools: [{ rolls: 1, entries: [{ type: 'minecraft:item', name: fullId }] }]
          }, null, 2)
        });
        break;

      case 'item':
      case 'weapon':
      case 'armor':
        files.push({
          path: `resource_pack/assets/${ns}/models/item/${slug}.json`,
          content: JSON.stringify({
            parent: contentType === 'weapon' ? 'minecraft:item/handheld' : 'minecraft:item/generated',
            textures: { layer0: `${ns}:item/${slug}` }
          }, null, 2)
        });
        break;

      case 'recipe':
        files.push({
          path: `data_pack/data/${ns}/recipe${p}/${slug}.json`,
          content: JSON.stringify(
            params.recipe_type === 'shapeless'
              ? {
                  type: 'minecraft:crafting_shapeless',
                  ingredients: params.ingredients || [{ item: 'minecraft:iron_ingot' }],
                  result: { id: params.output || 'minecraft:diamond', count: Number(params.count) || 1 }
                }
              : params.recipe_type === 'smelting'
                ? {
                    type: 'minecraft:smelting',
                    ingredient: { item: params.input || 'minecraft:iron_ore' },
                    result: { id: params.output || 'minecraft:iron_ingot' },
                    experience: 0.7,
                    cookingtime: 200
                  }
                : {
                    type: 'minecraft:crafting_shaped',
                    pattern: params.pattern || ['###', ' | ', ' | '],
                    key: params.key || { '#': { item: 'minecraft:diamond' }, '|': { item: 'minecraft:stick' } },
                    result: { id: params.output || 'minecraft:diamond_sword', count: Number(params.count) || 1 }
                  },
            null,
            2
          )
        });
        break;

      case 'loot_table':
        files.push({
          path: `data_pack/data/${ns}/loot_table${p}/${params.category || 'blocks'}/${slug}.json`,
          content: JSON.stringify({
            type: 'minecraft:block',
            pools: [{
              rolls: Number(params.rolls) || 1,
              entries: [{ type: 'minecraft:item', name: params.drop_item || 'minecraft:diamond' }]
            }]
          }, null, 2)
        });
        break;

      case 'function':
        files.push({
          path: `data_pack/data/${ns}/function${p}/${slug}.mcfunction`,
          content: params.commands || `# ${displayName}\nsay Running ${fullId}\n`
        });
        break;

      case 'sound_definition':
        files.push({
          path: `resource_pack/assets/${ns}/sounds.json`,
          mergeJson: {
            [slug]: {
              subtitle: `subtitles.${ns}.${slug}`,
              sounds: [`${ns}:${slug}`]
            }
          }
        });
        break;

      case 'structure':
        files.push({
          path: `data_pack/data/${ns}/structure${p}/${slug}.meta.json`,
          content: JSON.stringify({
            identifier: fullId,
            display_name: displayName,
            dimensions: params.dimensions || [8, 8, 8],
            edition: 'java',
            note: 'Place binary .nbt structure file in this folder after saving from a Structure Block.'
          }, null, 2)
        });
        break;

      default:
        throw new ValidationError(`Content type "${contentType}" is not supported for Java Edition.`);
    }
  }

  return { supported: true, identifier: fullId, warning: compat.note, files };
}

module.exports = {
  getEditionConfig,
  checkFeatureCompatibility,
  buildBedrockManifest,
  buildJavaPackMcmeta,
  generatePackScaffold,
  generateContent
};
