'use strict';

const projectService = require('../../services/projectService');
const fileService = require('../../services/fileService');
const buildService = require('../../services/buildService');
const { assertProjectOwnership } = require('../../middleware/auth');
const { NotFoundError } = require('../../utils/errors');
const { toolSuccess } = require('../../utils/response');

async function getOwnedProject(args, ctx) {
  const project = await assertProjectOwnership(args.project_id, ctx.user);
  if (!project) throw new NotFoundError(`Project "${args.project_id}" not found.`);
  return project;
}

module.exports = {
  async create_project(args, ctx) {
    const project = await projectService.createProject(ctx.user.id, args);
    return toolSuccess(`Created project "${project.name}".`, { project_id: project.id, data: project });
  },

  async delete_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const result = await projectService.deleteProject(project.id);
    return toolSuccess(`Deleted project "${project.name}".`, { project_id: project.id, data: result });
  },

  async duplicate_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const copy = await projectService.duplicateProject(project, ctx.user.id, args.name);
    return toolSuccess(`Duplicated "${project.name}" to "${copy.name}".`, { project_id: copy.id, data: copy });
  },

  async list_projects(args, ctx) {
    const projects = await projectService.listProjects(ctx.user.id, args);
    return toolSuccess(`Found ${projects.length} project(s).`, { data: { projects, count: projects.length } });
  },

  async inspect_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const info = await projectService.inspectProject(project);
    return toolSuccess(`Inspected project "${project.name}".`, { project_id: project.id, data: info });
  },

  async update_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const updated = await projectService.updateProject(project, args);
    return toolSuccess(`Updated project "${updated.name}".`, { project_id: updated.id, data: updated });
  },

  async configure_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const updated = await projectService.configureProject(project, args.config);
    return toolSuccess(`Updated configuration for "${updated.name}".`, { project_id: updated.id, data: updated });
  },

  async import_project(args, ctx) {
    const res = await projectService.importProject(ctx.user.id, args);
    return toolSuccess(`Imported project "${res.project.name}".`, { project_id: res.project.id, data: res });
  },

  async export_project(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const format = args.format || 'zip';
    const { filename, exportRecord } = await buildService.exportProjectArchive(project, ctx.user.id, format);
    return toolSuccess(`Exported "${filename}" (${exportRecord.fileCount} files).`, {
      project_id: project.id,
      data: {
        ...exportRecord,
        download_url: `/api/projects/${project.id}/export?format=${format}`
      }
    });
  },

  async get_project_tree(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const tree = await fileService.getProjectTree(project.id);
    return toolSuccess(`Retrieved file tree for "${project.name}".`, { project_id: project.id, data: tree });
  },

  async restore_project_version(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await projectService.restoreProjectVersion(project, args.version);
    return toolSuccess(`Restored "${project.name}" to version ${args.version}.`, { project_id: project.id, data: res });
  }
};
