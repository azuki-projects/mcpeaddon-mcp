'use strict';

const pixelService = require('../../services/pixelService');
const { assertProjectOwnership } = require('../../middleware/auth');
const { NotFoundError } = require('../../utils/errors');
const { toolSuccess } = require('../../utils/response');

async function getOwnedProject(args, ctx) {
  const project = await assertProjectOwnership(args.project_id, ctx.user);
  if (!project) throw new NotFoundError(`Project "${args.project_id}" not found.`);
  return project;
}

module.exports = {
  async create_canvas(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.createCanvas(project.id, args);
    return toolSuccess(`Created ${res.canvas.width}x${res.canvas.height} canvas "${res.canvas.name}".`, {
      project_id: project.id,
      data: res.canvas,
      warnings: res.warning ? [res.warning] : undefined
    });
  },

  async resize_canvas(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.resizeCanvas(project.id, args.canvas_id, args.width, args.height, Boolean(args.crop));
    return toolSuccess(`Resized canvas to ${res.canvas.width}x${res.canvas.height}.`, {
      project_id: project.id,
      data: res.canvas,
      warnings: res.warning ? [res.warning] : undefined
    });
  },

  async draw_pixel(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'pixel', args);
    return toolSuccess(`Drew ${res.affected_pixels} pixel(s).`, { project_id: project.id, data: res });
  },

  async draw_line(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'line', args);
    return toolSuccess(`Drew line (${res.affected_pixels} pixel(s)).`, { project_id: project.id, data: res });
  },

  async draw_rectangle(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'rectangle', args);
    return toolSuccess(`Drew rectangle (${res.affected_pixels} pixel(s)).`, { project_id: project.id, data: res });
  },

  async draw_circle(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'circle', args);
    return toolSuccess(`Drew circle (${res.affected_pixels} pixel(s)).`, { project_id: project.id, data: res });
  },

  async fill_area(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'fill', args);
    return toolSuccess(`Flood filled ${res.affected_pixels} pixel(s).`, { project_id: project.id, data: res });
  },

  async erase_pixels(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'erase', args);
    return toolSuccess(`Erased ${res.affected_pixels} pixel(s).`, { project_id: project.id, data: res });
  },

  async set_pixel_color(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.applyDrawOperation(project.id, args.canvas_id, 'pixel', args);
    return toolSuccess(`Set pixel (${args.x}, ${args.y}) to ${args.color}.`, { project_id: project.id, data: res });
  },

  async get_pixel(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const px = await pixelService.getPixel(project.id, args.canvas_id, args.x, args.y, args.layer_id);
    return toolSuccess(`Pixel (${px.x}, ${px.y}) is ${px.hex}.`, { project_id: project.id, data: px });
  },

  async get_canvas_data(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const data = await pixelService.getCanvasData(project.id, args.canvas_id, args.region);
    return toolSuccess(`Loaded ${data.width}x${data.height} canvas data.`, { project_id: project.id, data });
  },

  async create_layer(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.createLayer(project.id, args.canvas_id, args.name);
    return toolSuccess(`Created layer "${res.layer.name}".`, { project_id: project.id, data: res });
  },

  async delete_layer(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const canvas = await pixelService.deleteLayer(project.id, args.canvas_id, args.layer_id);
    return toolSuccess(`Deleted layer.`, { project_id: project.id, data: canvas });
  },

  async merge_layers(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const canvas = await pixelService.mergeLayers(project.id, args.canvas_id, args.layer_ids);
    return toolSuccess(`Merged layers.`, { project_id: project.id, data: canvas });
  },

  async set_layer_visibility(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const canvas = await pixelService.setLayerVisibility(project.id, args.canvas_id, args.layer_id, args.visible);
    return toolSuccess(`Updated layer visibility to ${Boolean(args.visible)}.`, { project_id: project.id, data: canvas });
  },

  async set_layer_opacity(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const canvas = await pixelService.setLayerOpacity(project.id, args.canvas_id, args.layer_id, args.opacity);
    return toolSuccess(`Updated layer opacity to ${args.opacity}.`, { project_id: project.id, data: canvas });
  },

  async undo_drawing(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.undoDrawing(project.id, args.canvas_id);
    return toolSuccess(res.changed ? 'Undid last drawing action.' : 'Nothing to undo.', { project_id: project.id, data: res });
  },

  async redo_drawing(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.redoDrawing(project.id, args.canvas_id);
    return toolSuccess(res.changed ? 'Redid drawing action.' : 'Nothing to redo.', { project_id: project.id, data: res });
  },

  async import_image(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.importImageToCanvas(project.id, args);
    return toolSuccess(`Imported PNG image (${res.canvas.width}x${res.canvas.height}).`, {
      project_id: project.id,
      data: res.canvas,
      warnings: res.warning ? [res.warning] : undefined
    });
  },

  async export_png(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.exportCanvasPng(project.id, args.canvas_id, args.save_to_path || null);
    return toolSuccess(res.saved_file ? `Exported PNG to "${res.saved_file.path}".` : `Exported ${res.width}x${res.height} PNG.`, {
      project_id: project.id,
      file_path: res.saved_file?.path,
      data: res
    });
  },

  async generate_texture(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.generateTexture(project.id, args);
    return toolSuccess(`Generated ${args.pattern || 'ore'} texture (${res.canvas.width}x${res.canvas.height}).`, {
      project_id: project.id,
      file_path: res.saved_file?.path,
      data: { canvas: res.canvas, saved_file: res.saved_file || null },
      warnings: res.warning ? [res.warning] : undefined
    });
  },

  async generate_palette(args) {
    const colors = pixelService.generatePalette(args.base_color, args.count, args.style);
    return toolSuccess(`Generated ${colors.length}-color palette.`, { data: { colors } });
  },

  async preview_texture(args, ctx) {
    const project = await getOwnedProject(args, ctx);
    const res = await pixelService.exportCanvasPng(project.id, args.canvas_id, null);
    return toolSuccess(`Generated texture preview (${res.width}x${res.height}).`, { project_id: project.id, data: res });
  }
};
