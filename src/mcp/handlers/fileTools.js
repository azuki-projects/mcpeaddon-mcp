'use strict';

const fileService = require('../../services/fileService');
const { assertProjectOwnership } = require('../../middleware/auth');
const { NotFoundError } = require('../../utils/errors');
const { toolSuccess } = require('../../utils/response');

async function getOwnedProject(args, ctx) {
  const project = await assertProjectOwnership(args.project_id, ctx.user);
  if (!project) throw new NotFoundError(`Project "${args.project_id}" not found.`);
  return project;
}

module.exports = {
  async create_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.createFile(project.id, args.path, args.content || '', {
      encoding: args.encoding,
      overwrite: Boolean(args.overwrite)
    });
    return toolSuccess(`Created file "${file.path}".`, { project_id: project.id, file_path: file.path, data: file });
  },

  async read_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.readFile(project.id, args.path);
    return toolSuccess(`Read file "${file.path}".`, { project_id: project.id, file_path: file.path, data: file });
  },

  async update_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.updateFile(project.id, args.path, args.content, { encoding: args.encoding });
    return toolSuccess(`Updated file "${file.path}" (v${file.version}).`, { project_id: project.id, file_path: file.path, data: file });
  },

  async delete_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const removed = await fileService.deleteFile(project.id, args.path);
    return toolSuccess(`Deleted file "${removed.path}" (backup saved).`, { project_id: project.id, file_path: removed.path, data: removed });
  },

  async rename_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.renameOrMoveFile(project.id, args.path, args.new_path);
    return toolSuccess(`Renamed "${args.path}" to "${file.path}".`, { project_id: project.id, file_path: file.path, affected_files: [args.path, file.path], data: file });
  },

  async copy_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.copyFile(project.id, args.path, args.destination);
    return toolSuccess(`Copied "${args.path}" to "${file.path}".`, { project_id: project.id, file_path: file.path, affected_files: [args.path, file.path], data: file });
  },

  async move_file(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const file = await fileService.renameOrMoveFile(project.id, args.path, args.destination);
    return toolSuccess(`Moved "${args.path}" to "${file.path}".`, { project_id: project.id, file_path: file.path, affected_files: [args.path, file.path], data: file });
  },

  async search_files(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const matches = await fileService.searchFiles(project.id, args.query, { caseSensitive: Boolean(args.case_sensitive) });
    return toolSuccess(`Found ${matches.length} matching file(s).`, { project_id: project.id, data: { matches, count: matches.length } });
  },

  async list_files(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const files = await fileService.listFiles(project.id, args.folder || '', { includeFolders: args.include_folders !== false });
    return toolSuccess(`Listed ${files.length} entry(s).`, { project_id: project.id, data: { files, count: files.length } });
  },

  async create_folder(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const folder = await fileService.createFolder(project.id, args.path);
    return toolSuccess(`Created folder "${folder.path}".`, { project_id: project.id, file_path: folder.path, data: folder });
  },

  async delete_folder(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const result = await fileService.deleteFolder(project.id, args.path);
    return toolSuccess(`Deleted folder "${args.path}" (${result.deletedCount} item(s)).`, {
      project_id: project.id,
      file_path: args.path,
      affected_files: result.deletedPaths,
      data: result
    });
  },

  async read_multiple_files(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const results = await fileService.readMultipleFiles(project.id, args.paths);
    return toolSuccess(`Processed ${results.length} file read(s).`, { project_id: project.id, data: { results } });
  },

  async batch_file_operations(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const results = await fileService.batchFileOperations(project.id, args.operations);
    const okCount = results.filter((r) => r.success).length;
    const failCount = results.length - okCount;
    return toolSuccess(`Batch complete: ${okCount} succeeded, ${failCount} failed.`, {
      project_id: project.id,
      affected_files: results.filter((r) => r.success && r.path).map((r) => r.path),
      data: { results, succeeded: okCount, failed: failCount },
      warnings: failCount > 0 ? [`${failCount} operation(s) failed.`] : undefined
    });
  },

  async get_file_metadata(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const meta = await fileService.getFileMetadata(project.id, args.path);
    return toolSuccess(`Fetched metadata for "${meta.path}".`, { project_id: project.id, file_path: meta.path, data: meta });
  }
};
