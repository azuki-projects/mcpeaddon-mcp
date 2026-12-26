'use strict';

const validatorService = require('../../services/validatorService');
const buildService = require('../../services/buildService');
const fileService = require('../../services/fileService');
const { assertProjectOwnership } = require('../../middleware/auth');
const { NotFoundError, ValidationError } = require('../../utils/errors');
const { toolSuccess, toolFailure } = require('../../utils/response');

async function getOwnedProject(args, ctx) {
  const project = await assertProjectOwnership(args.project_id, ctx.user);
  if (!project) throw new NotFoundError(`Project "${args.project_id}" not found.`);
  return project;
}

module.exports = {
  async validate_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const result = await validatorService.validateProject(project);
    return toolSuccess(
      result.valid
        ? `Validation passed (${result.summary.json_checked} JSON file(s) checked).`
        : `Validation found ${result.summary.error_count} error(s) and ${result.summary.warning_count} warning(s).`,
      {
        project_id: project.id,
        data: result,
        errors: result.errors,
        warnings: result.warnings
      }
    );
  },

  async validate_json(args, ctx) {
    let content = args.content;
    let filePath = args.path || 'inline.json';
    if (content === undefined) {
      if (!args.project_id || !args.path) throw new ValidationError('Provide either content or both project_id and path.');
      const project = await getOwnedProject(args, ctx);
      const file = await fileService.readFile(project.id, args.path);
      content = file.content;
      filePath = file.path;
    }
    const res = validatorService.validateJsonString(content, filePath);
    if (!res.valid) {
      return toolFailure(`Invalid JSON in "${filePath}".`, {
        project_id: args.project_id,
        file_path: filePath,
        data: res,
        errors: res.errors,
        warnings: res.warnings
      });
    }
    return toolSuccess(`Valid JSON in "${filePath}".`, { project_id: args.project_id, file_path: filePath, data: { valid: true } });
  },

  async validate_manifest(args, ctx) {
    let content = args.content;
    let edition = args.edition || 'bedrock';
    let filePath = args.path || (edition === 'java' ? 'pack.mcmeta' : 'manifest.json');
    if (args.project_id) {
      const project = await getOwnedProject(args, ctx);
      edition = args.edition || project.edition;
      if (content === undefined) {
        const target = args.path || (edition === 'java' ? 'data_pack/pack.mcmeta' : 'behavior_pack/manifest.json');
        const file = await fileService.readFile(project.id, target);
        content = file.content;
        filePath = file.path;
      }
    }
    if (content === undefined) throw new ValidationError('Provide manifest content or project_id + path.');
    const res = validatorService.validateManifestContent(content, edition, filePath);
    return toolSuccess(
      res.valid ? `Manifest "${filePath}" is valid.` : `Manifest "${filePath}" has ${res.errors.length} error(s).`,
      { project_id: args.project_id, file_path: filePath, data: { valid: res.valid }, errors: res.errors, warnings: res.warnings }
    );
  },

  async check_compatibility(args) {
    const res = validatorService.checkCompatibility(args.edition, args.version, args.features);
    return toolSuccess(`Checked compatibility for ${args.edition} ${args.version}.`, { data: res });
  },

  async inspect_errors(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await validatorService.validateProject(project);
    return toolSuccess(`Found ${res.errors.length} error(s) and ${res.warnings.length} warning(s).`, {
      project_id: project.id,
      data: { valid: res.valid, errors: res.errors, warnings: res.warnings },
      errors: res.errors,
      warnings: res.warnings
    });
  },

  async fix_validation_error(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await validatorService.fixValidationError(project, args);
    return toolSuccess(res.action, { project_id: project.id, file_path: args.file_path, data: res });
  },

  async build_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const job = await buildService.buildProject(project, ctx.user.id);
    return toolSuccess(
      job.valid ? `Build succeeded (${job.file_count} files verified).` : `Build failed with ${job.errors.length} validation error(s).`,
      { project_id: project.id, data: job, errors: job.errors, warnings: job.warnings }
    );
  },

  async get_build_status(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const status = await buildService.getBuildStatus(project.id, args.build_id || null);
    if (!status) {
      return toolSuccess('No builds have been run for this project yet.', { project_id: project.id, data: null });
    }
    return toolSuccess(`Latest build status: ${status.status}.`, { project_id: project.id, data: status });
  }
};
