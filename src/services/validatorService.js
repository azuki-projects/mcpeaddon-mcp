'use strict';

const { EDITIONS, FEATURE_COMPATIBILITY } = require('../config/constants');
const { uuid } = require('../utils/ids');
const { ValidationError } = require('../utils/errors');
const fileService = require('./fileService');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateJsonString(content, filePath = 'inline.json') {
  const errors = [];
  const warnings = [];
  if (typeof content !== 'string') {
    return { valid: false, errors: [{ path: filePath, code: 'NOT_STRING', message: 'JSON content must be a string.' }], warnings };
  }
  try {
    const parsed = JSON.parse(content);
    return { valid: true, parsed, errors, warnings };
  } catch (err) {
    // Try to report helpful message and check for common issues
    const hasTrailingComma = /,\s*[}\]]/.test(content);
    const hasComments = /^\s*\/\//m.test(content);
    errors.push({
      path: filePath,
      code: 'INVALID_JSON',
      message: err.message,
      fixable: hasTrailingComma || hasComments
    });
    if (hasTrailingComma) warnings.push({ path: filePath, message: 'Trailing comma detected; auto-fix can remove it.' });
    if (hasComments) warnings.push({ path: filePath, message: 'Line comments detected; standard JSON forbids comments.' });
    return { valid: false, errors, warnings };
  }
}

function validateManifestContent(content, edition, filePath = 'manifest.json') {
  const jsonRes = validateJsonString(content, filePath);
  if (!jsonRes.valid) return jsonRes;
  const data = jsonRes.parsed;
  const errors = [];
  const warnings = [];

  if (edition === 'bedrock') {
    if (data.format_version !== 2 && data.format_version !== 1) {
      errors.push({ path: filePath, code: 'MANIFEST_FORMAT_VERSION', message: 'Bedrock manifest.json must specify format_version 2.', fixable: true });
    }
    if (!data.header || typeof data.header !== 'object') {
      errors.push({ path: filePath, code: 'MANIFEST_HEADER_MISSING', message: 'Missing required "header" object.', fixable: true });
    } else {
      if (!data.header.name) errors.push({ path: filePath, code: 'MANIFEST_HEADER_NAME', message: 'header.name is required.' });
      if (!UUID_REGEX.test(String(data.header.uuid || ''))) {
        errors.push({ path: filePath, code: 'MANIFEST_HEADER_UUID', message: 'header.uuid must be a valid UUIDv4.', fixable: true });
      }
      if (!Array.isArray(data.header.version) || data.header.version.length !== 3) {
        errors.push({ path: filePath, code: 'MANIFEST_HEADER_VERSION', message: 'header.version must be a 3-number array like [1, 0, 0].', fixable: true });
      }
      if (!Array.isArray(data.header.min_engine_version) || data.header.min_engine_version.length !== 3) {
        warnings.push({ path: filePath, code: 'MANIFEST_MIN_ENGINE', message: 'header.min_engine_version should be a 3-number array.' });
      }
    }
    if (!Array.isArray(data.modules) || data.modules.length === 0) {
      errors.push({ path: filePath, code: 'MANIFEST_MODULES_MISSING', message: 'At least one entry in "modules" is required.' });
    } else {
      for (let i = 0; i < data.modules.length; i += 1) {
        const mod = data.modules[i];
        if (!UUID_REGEX.test(String(mod.uuid || ''))) {
          errors.push({ path: filePath, code: 'MANIFEST_MODULE_UUID', message: `modules[${i}].uuid must be a valid UUID.`, fixable: true });
        }
        if (!Array.isArray(mod.version) || mod.version.length !== 3) {
          errors.push({ path: filePath, code: 'MANIFEST_MODULE_VERSION', message: `modules[${i}].version must be a 3-number array.`, fixable: true });
        }
        if (!['data', 'resources', 'script', 'skin_pack', 'world_template'].includes(mod.type)) {
          errors.push({ path: filePath, code: 'MANIFEST_MODULE_TYPE', message: `modules[${i}].type "${mod.type}" is not a recognized Bedrock module type.` });
        }
      }
    }
  } else {
    // Java pack.mcmeta
    if (!data.pack || typeof data.pack !== 'object') {
      errors.push({ path: filePath, code: 'MCMETA_PACK_MISSING', message: 'Java pack.mcmeta must contain a "pack" object.', fixable: true });
    } else {
      if (!Number.isInteger(data.pack.pack_format) || data.pack.pack_format < 1) {
        errors.push({ path: filePath, code: 'MCMETA_PACK_FORMAT', message: 'pack.pack_format must be a positive integer.', fixable: true });
      }
      if (typeof data.pack.description !== 'string' && typeof data.pack.description !== 'object') {
        errors.push({ path: filePath, code: 'MCMETA_DESCRIPTION', message: 'pack.description is required.', fixable: true });
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings, parsed: data };
}

async function validateProject(project) {
  const files = await fileService.listFilesWithContent(project.id);
  const errors = [];
  const warnings = [];
  const seenUuids = new Map();
  let jsonFilesChecked = 0;
  let manifestsChecked = 0;

  if (files.length === 0) {
    warnings.push({ path: '', code: 'EMPTY_PROJECT', message: 'Project has no files yet.' });
  }

  for (const file of files) {
    if (file.ext === '.json' || file.ext === '.mcmeta' || file.ext === '.geo') {
      jsonFilesChecked += 1;
      const res = validateJsonString(file.content, file.path);
      if (!res.valid) {
        errors.push(...res.errors);
        warnings.push(...res.warnings);
        continue;
      }

      if (file.name === 'manifest.json' || file.name === 'pack.mcmeta') {
        manifestsChecked += 1;
        const mRes = validateManifestContent(file.content, project.edition, file.path);
        errors.push(...mRes.errors);
        warnings.push(...mRes.warnings);

        if (project.edition === 'bedrock' && mRes.parsed) {
          const checkUuid = (val, label) => {
            if (!val) return;
            if (seenUuids.has(val)) {
              errors.push({
                path: file.path,
                code: 'DUPLICATE_UUID',
                message: `Duplicate UUID "${val}" (${label}) also used in ${seenUuids.get(val)}.`,
                fixable: true
              });
            } else {
              seenUuids.set(val, `${file.path} (${label})`);
            }
          };
          checkUuid(mRes.parsed.header?.uuid, 'header');
          for (const [idx, m] of (mRes.parsed.modules || []).entries()) {
            checkUuid(m?.uuid, `modules[${idx}]`);
          }
        }
      }

      // Check edition mismatch signals
      if (project.edition === 'bedrock' && file.name === 'pack.mcmeta') {
        warnings.push({ path: file.path, code: 'EDITION_MISMATCH', message: 'Java pack.mcmeta found inside a Bedrock Edition project.' });
      }
      if (project.edition === 'java' && file.name === 'manifest.json' && res.parsed?.format_version === 2) {
        warnings.push({ path: file.path, code: 'EDITION_MISMATCH', message: 'Bedrock manifest.json found inside a Java Edition project.' });
      }
    }
  }

  if (project.edition === 'bedrock' && manifestsChecked === 0 && (project.packType === 'addon' || project.packType === 'behavior_pack' || project.packType === 'resource_pack')) {
    errors.push({ path: 'manifest.json', code: 'MISSING_MANIFEST', message: 'No manifest.json found in Bedrock project.' });
  }
  if (project.edition === 'java' && manifestsChecked === 0) {
    errors.push({ path: 'pack.mcmeta', code: 'MISSING_MCMETA', message: 'No pack.mcmeta found in Java project.' });
  }

  return {
    valid: errors.length === 0,
    edition: project.edition,
    version: project.version,
    checked_at: new Date().toISOString(),
    summary: {
      total_files: files.length,
      json_checked: jsonFilesChecked,
      manifests_checked: manifestsChecked,
      error_count: errors.length,
      warning_count: warnings.length
    },
    errors,
    warnings
  };
}

function checkCompatibility(edition, version, features = []) {
  const ed = EDITIONS[edition];
  if (!ed) throw new ValidationError(`Unknown edition "${edition}".`);
  const verObj = ed.versions.find((v) => v.id === version);
  const featureList = Array.isArray(features) && features.length > 0
    ? features
    : Object.keys(FEATURE_COMPATIBILITY);
  const matrix = featureList.map((f) => {
    const info = FEATURE_COMPATIBILITY[f];
    if (!info) return { feature: f, supported: false, note: 'Unknown feature identifier.' };
    return { feature: f, supported: Boolean(info[edition]), note: info.note };
  });
  return {
    edition,
    version,
    version_recognized: Boolean(verObj),
    supported_versions: ed.versions.map((v) => v.id),
    model_format: ed.modelFormat,
    features: matrix
  };
}

async function fixValidationError(project, { file_path, error_code }) {
  if (!file_path) throw new ValidationError('file_path is required to fix an error.');
  const file = await fileService.readFile(project.id, file_path);

  if (error_code === 'INVALID_JSON') {
    const cleaned = file.content
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,\s*([}\]])/g, '$1');
    const test = validateJsonString(cleaned, file_path);
    if (!test.valid) {
      throw new ValidationError(`Could not automatically repair malformed JSON in "${file_path}": ${test.errors[0]?.message}`);
    }
    const formatted = JSON.stringify(test.parsed, null, 2);
    await fileService.updateFile(project.id, file_path, formatted, { reason: 'auto_fix_json' });
    return { fixed: true, file_path, action: 'Removed comments/trailing commas and reformatted JSON.' };
  }

  if (['MANIFEST_FORMAT_VERSION', 'MANIFEST_HEADER_UUID', 'MANIFEST_HEADER_VERSION', 'MANIFEST_MODULE_UUID', 'MANIFEST_MODULE_VERSION', 'DUPLICATE_UUID', 'MANIFEST_HEADER_MISSING'].includes(error_code)) {
    const parsed = JSON.parse(file.content);
    parsed.format_version = 2;
    parsed.header = parsed.header || { name: project.name, description: project.description, min_engine_version: [1, 21, 0] };
    if (!UUID_REGEX.test(String(parsed.header.uuid || '')) || error_code === 'DUPLICATE_UUID') {
      parsed.header.uuid = uuid();
    }
    if (!Array.isArray(parsed.header.version) || parsed.header.version.length !== 3) {
      parsed.header.version = [1, 0, 0];
    }
    if (Array.isArray(parsed.modules)) {
      for (const m of parsed.modules) {
        if (!UUID_REGEX.test(String(m.uuid || '')) || error_code === 'DUPLICATE_UUID') m.uuid = uuid();
        if (!Array.isArray(m.version) || m.version.length !== 3) m.version = [1, 0, 0];
      }
    }
    await fileService.updateFile(project.id, file_path, JSON.stringify(parsed, null, 2), { reason: 'auto_fix_manifest' });
    return { fixed: true, file_path, action: `Repaired manifest (${error_code}).` };
  }

  if (['MCMETA_PACK_MISSING', 'MCMETA_PACK_FORMAT', 'MCMETA_DESCRIPTION'].includes(error_code)) {
    const parsed = JSON.parse(file.content);
    const ed = EDITIONS.java;
    const verObj = ed.versions.find((v) => v.id === project.version) || ed.versions[0];
    parsed.pack = parsed.pack || {};
    if (!Number.isInteger(parsed.pack.pack_format) || parsed.pack.pack_format < 1) {
      parsed.pack.pack_format = file_path.includes('resource_pack') ? verObj.packFormatResource : verObj.packFormatData;
    }
    if (!parsed.pack.description) {
      parsed.pack.description = project.description || project.name;
    }
    await fileService.updateFile(project.id, file_path, JSON.stringify(parsed, null, 2), { reason: 'auto_fix_mcmeta' });
    return { fixed: true, file_path, action: `Repaired pack.mcmeta (${error_code}).` };
  }

  return { fixed: false, file_path, action: `Error code "${error_code}" requires manual review.` };
}

module.exports = {
  validateJsonString,
  validateManifestContent,
  validateProject,
  checkCompatibility,
  fixValidationError
};
