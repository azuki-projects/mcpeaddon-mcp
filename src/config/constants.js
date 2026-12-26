'use strict';

const EDITIONS = {
  bedrock: {
    id: 'bedrock',
    label: 'Minecraft Bedrock Edition',
    shortLabel: 'Bedrock',
    description: 'Behavior packs, resource packs, and add-ons (.mcpack / .mcaddon)',
    packTypes: ['addon', 'resource_pack', 'behavior_pack'],
    versions: [
      { id: '1.21.50', formatVersion: '1.21.50', minEngine: [1, 21, 50], manifestFormat: 2, blockFormat: '1.21.50', itemFormat: '1.21.50', entityFormat: '1.21.0' },
      { id: '1.21.0', formatVersion: '1.21.0', minEngine: [1, 21, 0], manifestFormat: 2, blockFormat: '1.21.0', itemFormat: '1.21.0', entityFormat: '1.21.0' },
      { id: '1.20.80', formatVersion: '1.20.80', minEngine: [1, 20, 80], manifestFormat: 2, blockFormat: '1.20.80', itemFormat: '1.20.80', entityFormat: '1.20.80' },
      { id: '1.20.50', formatVersion: '1.20.50', minEngine: [1, 20, 50], manifestFormat: 2, blockFormat: '1.20.50', itemFormat: '1.20.50', entityFormat: '1.20.50' },
      { id: '1.19.80', formatVersion: '1.19.80', minEngine: [1, 19, 80], manifestFormat: 2, blockFormat: '1.19.80', itemFormat: '1.19.80', entityFormat: '1.19.80' }
    ],
    modelFormat: 'bedrock_geometry',
    exportExtensions: ['.zip', '.mcaddon', '.mcpack']
  },
  java: {
    id: 'java',
    label: 'Minecraft Java Edition',
    shortLabel: 'Java',
    description: 'Data packs and resource packs (pack.mcmeta)',
    packTypes: ['addon', 'resource_pack', 'behavior_pack'],
    versions: [
      { id: '1.21.4', packFormatData: 61, packFormatResource: 46, dataDirPrefix: '' },
      { id: '1.21.1', packFormatData: 48, packFormatResource: 34, dataDirPrefix: '' },
      { id: '1.20.6', packFormatData: 41, packFormatResource: 32, dataDirPrefix: 's' },
      { id: '1.20.4', packFormatData: 26, packFormatResource: 22, dataDirPrefix: 's' },
      { id: '1.19.4', packFormatData: 12, packFormatResource: 13, dataDirPrefix: 's' }
    ],
    modelFormat: 'java_model',
    exportExtensions: ['.zip']
  }
};

const FEATURE_COMPATIBILITY = {
  block: { bedrock: true, java: true, note: 'Bedrock uses behavior/blocks JSON; Java uses blockstates + block model + loot table.' },
  item: { bedrock: true, java: true, note: 'Bedrock uses behavior/items JSON; Java uses item model + optional custom_model_data.' },
  entity: { bedrock: true, java: false, note: 'Custom entity AI and spawn definitions are native to Bedrock Edition. Java requires a mod loader (Fabric/Forge/NeoForge).' },
  weapon: { bedrock: true, java: true, note: 'Bedrock defines melee components; Java generates data pack function/item definition templates.' },
  armor: { bedrock: true, java: true, note: 'Bedrock uses wearables/armor components; Java generates equipment asset templates (1.21.2+).' },
  recipe: { bedrock: true, java: true, note: 'Both editions support shaped/shapeless/smelting JSON recipes with distinct schemas.' },
  loot_table: { bedrock: true, java: true, note: 'Both editions support JSON loot tables with edition-specific folder layouts.' },
  function: { bedrock: true, java: true, note: 'Both editions support .mcfunction command scripts.' },
  particle: { bedrock: true, java: false, note: 'Custom JSON particle emitters are native to Bedrock Edition. Java Edition has limited resource-pack particle overrides.' },
  animation: { bedrock: true, java: false, note: 'Bedrock entity animations and animation controllers are native to Bedrock Edition.' },
  sound_definition: { bedrock: true, java: true, note: 'Bedrock uses sounds/sound_definitions.json; Java uses assets/<ns>/sounds.json.' },
  structure: { bedrock: true, java: true, note: 'Generates metadata descriptor templates; binary .mcstructure / .nbt blocks require in-game export.' },
  behavior: { bedrock: true, java: false, note: 'Component/event behavior overrides are Bedrock-specific.' },
  resource_pack: { bedrock: true, java: true, note: 'Creates manifest.json (Bedrock) or pack.mcmeta (Java) with textures and models.' },
  behavior_pack: { bedrock: true, java: true, note: 'Creates Bedrock behavior pack or Java data pack structure.' }
};

const CANVAS_PRESETS = [16, 32, 64, 128, 256, 512, 1024, 2048];
const MAX_CANVAS_DIMENSION = 2048;
const MEMORY_WARN_PIXELS = 512 * 512; // 262,144 pixels (~1 MB RGBA per layer)
const MAX_LAYERS_PER_CANVAS = 24;
const MAX_UNDO_STEPS = 25;

const LIMITS = {
  maxJsonBody: '12mb',
  maxUploadBytes: 8 * 1024 * 1024,
  maxFileBytes: 4 * 1024 * 1024,
  maxFilesPerBatch: 50,
  maxSearchResults: 100,
  requestTimeoutMs: 30000,
  maxProjectsPerUser: 100,
  maxVersionsPerProject: 40,
  maxBackupsPerFile: 10,
  maxPasswordLength: 128,
  minPasswordLength: 8
};

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.json', '.mcfunction', '.txt', '.md', '.png', '.jpg', '.jpeg', '.ogg', '.wav',
  '.geo', '.lang', '.material', '.mcmeta', '.mcstructure', '.nbt', '.molang', '.js'
]);

const DEFAULT_PALETTE = [
  '#111827', '#374151', '#6b7280', '#9ca3af', '#e5e7eb', '#ffffff',
  '#4ade80', '#22c55e', '#15803d', '#166534', '#facc15', '#d97706',
  '#b45309', '#78350f', '#ef4444', '#b91c1c', '#38bdf8', '#0284c7',
  '#1d4ed8', '#a855f7', '#6d28d9', '#f472b6', '#7c2d12', '#d6d3d1'
];

module.exports = {
  EDITIONS,
  FEATURE_COMPATIBILITY,
  CANVAS_PRESETS,
  MAX_CANVAS_DIMENSION,
  MEMORY_WARN_PIXELS,
  MAX_LAYERS_PER_CANVAS,
  MAX_UNDO_STEPS,
  LIMITS,
  ALLOWED_UPLOAD_EXTENSIONS,
  DEFAULT_PALETTE
};
