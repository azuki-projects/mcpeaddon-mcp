'use strict';

const { PNG } = require('pngjs');
const { dbManager } = require('../db');
const { uuid, sanitizeText } = require('../utils/ids');
const { ValidationError, NotFoundError } = require('../utils/errors');
const {
  MAX_CANVAS_DIMENSION,
  MEMORY_WARN_PIXELS,
  MAX_LAYERS_PER_CANVAS,
  MAX_UNDO_STEPS,
  DEFAULT_PALETTE
} = require('../config/constants');
const fileService = require('./fileService');

function parseHexColor(color) {
  if (typeof color !== 'string') {
    throw new ValidationError('Color must be a hex string like "#4ade80" or "#4ade80ff".');
  }
  const c = color.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(c)) {
    return [
      parseInt(c[0] + c[0], 16),
      parseInt(c[1] + c[1], 16),
      parseInt(c[2] + c[2], 16),
      255
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(c)) {
    return [
      parseInt(c.slice(0, 2), 16),
      parseInt(c.slice(2, 4), 16),
      parseInt(c.slice(4, 6), 16),
      255
    ];
  }
  if (/^[0-9a-f]{8}$/i.test(c)) {
    return [
      parseInt(c.slice(0, 2), 16),
      parseInt(c.slice(2, 4), 16),
      parseInt(c.slice(4, 6), 16),
      parseInt(c.slice(6, 8), 16)
    ];
  }
  throw new ValidationError(`Invalid hex color "${color}".`);
}

function rgbaToHex(r, g, b, a = 255) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return a < 255 ? `#${h(r)}${h(g)}${h(b)}${h(a)}` : `#${h(r)}${h(g)}${h(b)}`;
}

function createEmptyPngBase64(width, height) {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return PNG.sync.write(png).toString('base64');
}

function decodeLayerPng(layer, width, height) {
  if (!layer.pngBase64) {
    const png = new PNG({ width, height });
    png.data.fill(0);
    return png;
  }
  const buf = Buffer.from(layer.pngBase64, 'base64');
  const png = PNG.sync.read(buf);
  if (png.width !== width || png.height !== height) {
    const resized = new PNG({ width, height });
    resized.data.fill(0);
    const cw = Math.min(width, png.width);
    const ch = Math.min(height, png.height);
    for (let y = 0; y < ch; y += 1) {
      const srcOff = y * png.width * 4;
      const dstOff = y * width * 4;
      png.data.copy(resized.data, dstOff, srcOff, srcOff + cw * 4);
    }
    return resized;
  }
  return png;
}

function encodePngBase64(png) {
  return PNG.sync.write(png).toString('base64');
}

function setPx(png, x, y, rgba) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= png.width || yi >= png.height) return false;
  const idx = (yi * png.width + xi) * 4;
  png.data[idx] = rgba[0];
  png.data[idx + 1] = rgba[1];
  png.data[idx + 2] = rgba[2];
  png.data[idx + 3] = rgba[3];
  return true;
}

function getPx(png, x, y) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= png.width || yi >= png.height) return [0, 0, 0, 0];
  const idx = (yi * png.width + xi) * 4;
  return [png.data[idx], png.data[idx + 1], png.data[idx + 2], png.data[idx + 3]];
}

function drawLineOnPng(png, x0, y0, x1, y1, rgba) {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;
  let count = 0;
  while (true) {
    if (setPx(png, cx, cy, rgba)) count += 1;
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
  return count;
}

function drawRectOnPng(png, x, y, width, height, rgba, filled = false) {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  let count = 0;
  for (let py = y0; py < y0 + h; py += 1) {
    for (let px = x0; px < x0 + w; px += 1) {
      if (filled || py === y0 || py === y0 + h - 1 || px === x0 || px === x0 + w - 1) {
        if (setPx(png, px, py, rgba)) count += 1;
      }
    }
  }
  return count;
}

function drawCircleOnPng(png, cx, cy, radius, rgba, filled = false) {
  const rx = Math.round(cx);
  const ry = Math.round(cy);
  const r = Math.max(0, Math.round(radius));
  let count = 0;
  if (filled) {
    for (let y = -r; y <= r; y += 1) {
      for (let x = -r; x <= r; x += 1) {
        if (x * x + y * y <= r * r + r * 0.25) {
          if (setPx(png, rx + x, ry + y, rgba)) count += 1;
        }
      }
    }
  } else {
    let x = r;
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      const pts = [
        [rx + x, ry + y], [rx + y, ry + x], [rx - y, ry + x], [rx - x, ry + y],
        [rx - x, ry - y], [rx - y, ry - x], [rx + y, ry - x], [rx + x, ry - y]
      ];
      for (const [px, py] of pts) {
        if (setPx(png, px, py, rgba)) count += 1;
      }
      y += 1;
      if (err < 0) err += 2 * y + 1;
      else { x -= 1; err += 2 * (y - x + 1); }
    }
  }
  return count;
}

function floodFillOnPng(png, startX, startY, fillRgba) {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sy < 0 || sx >= png.width || sy >= png.height) return 0;
  const target = getPx(png, sx, sy);
  if (target[0] === fillRgba[0] && target[1] === fillRgba[1] && target[2] === fillRgba[2] && target[3] === fillRgba[3]) {
    return 0;
  }
  const match = (x, y) => {
    const p = getPx(png, x, y);
    return p[0] === target[0] && p[1] === target[1] && p[2] === target[2] && p[3] === target[3];
  };
  const stack = [[sx, sy]];
  const visited = new Uint8Array(png.width * png.height);
  let count = 0;
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
    const vi = y * png.width + x;
    if (visited[vi] || !match(x, y)) continue;
    visited[vi] = 1;
    setPx(png, x, y, fillRgba);
    count += 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return count;
}

function compositeLayersToPng(canvasDoc) {
  const out = new PNG({ width: canvasDoc.width, height: canvasDoc.height });
  out.data.fill(0);
  for (const layer of canvasDoc.layers || []) {
    if (layer.visible === false || (layer.opacity ?? 1) <= 0) continue;
    const lPng = decodeLayerPng(layer, canvasDoc.width, canvasDoc.height);
    const layerOpacity = Math.max(0, Math.min(1, Number(layer.opacity ?? 1)));
    const len = out.data.length;
    for (let i = 0; i < len; i += 4) {
      const sa = (lPng.data[i + 3] / 255) * layerOpacity;
      if (sa <= 0) continue;
      const da = out.data[i + 3] / 255;
      const oa = sa + da * (1 - sa);
      if (oa <= 0) continue;
      out.data[i] = Math.round((lPng.data[i] * sa + out.data[i] * da * (1 - sa)) / oa);
      out.data[i + 1] = Math.round((lPng.data[i + 1] * sa + out.data[i + 1] * da * (1 - sa)) / oa);
      out.data[i + 2] = Math.round((lPng.data[i + 2] * sa + out.data[i + 2] * da * (1 - sa)) / oa);
      out.data[i + 3] = Math.round(oa * 255);
    }
  }
  return out;
}

function validateDimensions(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
    throw new ValidationError('Canvas width and height must be positive integers.');
  }
  if (w > MAX_CANVAS_DIMENSION || h > MAX_CANVAS_DIMENSION) {
    throw new ValidationError(`Canvas dimensions cannot exceed ${MAX_CANVAS_DIMENSION}x${MAX_CANVAS_DIMENSION}.`);
  }
  const warning = w * h >= MEMORY_WARN_PIXELS
    ? `Large canvas (${w}x${h}) may use substantial memory (~${Math.round((w * h * 4) / (1024 * 1024) * 10) / 10} MB uncompressed per layer).`
    : null;
  return { width: w, height: h, warning };
}

function formatCanvasSummary(doc) {
  return {
    id: doc.id,
    project_id: doc.projectId,
    name: doc.name,
    path: doc.path || null,
    width: doc.width,
    height: doc.height,
    active_layer_id: doc.activeLayerId,
    layer_count: (doc.layers || []).length,
    layers: (doc.layers || []).map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible !== false,
      opacity: l.opacity ?? 1,
      png_base64: l.pngBase64
    })),
    palette: doc.palette || DEFAULT_PALETTE,
    undo_depth: (doc.undoStack || []).length,
    redo_depth: (doc.redoStack || []).length,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt
  };
}

function pushUndo(doc) {
  const snapshot = {
    width: doc.width,
    height: doc.height,
    layers: (doc.layers || []).map((l) => ({ ...l })),
    activeLayerId: doc.activeLayerId
  };
  const stack = Array.isArray(doc.undoStack) ? doc.undoStack.slice() : [];
  // Fewer undo snapshots for huge canvases
  const cap = doc.width * doc.height >= MEMORY_WARN_PIXELS ? 6 : MAX_UNDO_STEPS;
  stack.push(snapshot);
  while (stack.length > cap) stack.shift();
  doc.undoStack = stack;
  doc.redoStack = [];
}

async function getCanvasDoc(projectId, canvasId) {
  const doc = await dbManager.collection('textures').findOne({ projectId, id: canvasId });
  if (!doc) throw new NotFoundError(`Texture canvas "${canvasId}" not found.`);
  return doc;
}

async function saveCanvasDoc(doc) {
  doc.updatedAt = new Date().toISOString();
  await dbManager.collection('textures').updateOne(
    { id: doc.id },
    {
      $set: {
        name: doc.name,
        path: doc.path,
        width: doc.width,
        height: doc.height,
        layers: doc.layers,
        activeLayerId: doc.activeLayerId,
        palette: doc.palette,
        undoStack: doc.undoStack,
        redoStack: doc.redoStack,
        updatedAt: doc.updatedAt
      }
    }
  );
  return doc;
}

async function createCanvas(projectId, input = {}) {
  const { width, height, warning } = validateDimensions(input.width || 16, input.height || 16);
  const name = sanitizeText(input.name || `texture_${width}x${height}`, 80) || 'texture';
  const layerId = uuid();
  const basePng = input.png_base64 || createEmptyPngBase64(width, height);
  const now = new Date().toISOString();
  const doc = {
    id: uuid(),
    projectId,
    name,
    path: input.path || null,
    width,
    height,
    activeLayerId: layerId,
    layers: [{ id: layerId, name: 'Layer 1', visible: true, opacity: 1, pngBase64: basePng }],
    palette: Array.isArray(input.palette) && input.palette.length > 0 ? input.palette : DEFAULT_PALETTE.slice(),
    undoStack: [],
    redoStack: [],
    createdAt: now,
    updatedAt: now
  };
  await dbManager.collection('textures').insertOne(doc);
  return { canvas: formatCanvasSummary(doc), warning };
}

async function listCanvases(projectId) {
  const docs = await dbManager.collection('textures').find({ projectId }).sort({ updatedAt: -1 }).toArray();
  return docs.map((d) => ({
    id: d.id,
    name: d.name,
    path: d.path,
    width: d.width,
    height: d.height,
    layer_count: (d.layers || []).length,
    preview_png_base64: encodePngBase64(compositeLayersToPng(d)),
    updated_at: d.updatedAt
  }));
}

async function resizeCanvas(projectId, canvasId, width, height, crop = false) {
  const dim = validateDimensions(width, height);
  const doc = await getCanvasDoc(projectId, canvasId);
  pushUndo(doc);

  const nextLayers = (doc.layers || []).map((layer) => {
    const src = decodeLayerPng(layer, doc.width, doc.height);
    const dst = new PNG({ width: dim.width, height: dim.height });
    dst.data.fill(0);
    if (crop) {
      const cw = Math.min(doc.width, dim.width);
      const ch = Math.min(doc.height, dim.height);
      for (let y = 0; y < ch; y += 1) {
        src.data.copy(dst.data, y * dim.width * 4, y * doc.width * 4, y * doc.width * 4 + cw * 4);
      }
    } else {
      // Nearest-neighbor scaling to keep crisp pixel art edges
      for (let y = 0; y < dim.height; y += 1) {
        const sy = Math.min(doc.height - 1, Math.floor((y * doc.height) / dim.height));
        for (let x = 0; x < dim.width; x += 1) {
          const sx = Math.min(doc.width - 1, Math.floor((x * doc.width) / dim.width));
          const si = (sy * doc.width + sx) * 4;
          const di = (y * dim.width + x) * 4;
          dst.data[di] = src.data[si];
          dst.data[di + 1] = src.data[si + 1];
          dst.data[di + 2] = src.data[si + 2];
          dst.data[di + 3] = src.data[si + 3];
        }
      }
    }
    return { ...layer, pngBase64: encodePngBase64(dst) };
  });

  doc.width = dim.width;
  doc.height = dim.height;
  doc.layers = nextLayers;
  await saveCanvasDoc(doc);
  return { canvas: formatCanvasSummary(doc), warning: dim.warning };
}

function getTargetLayer(doc, layerId) {
  const id = layerId || doc.activeLayerId;
  const idx = (doc.layers || []).findIndex((l) => l.id === id);
  if (idx === -1) return { idx: 0, layer: doc.layers[0] };
  return { idx, layer: doc.layers[idx] };
}

async function applyDrawOperation(projectId, canvasId, op, params = {}) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const { idx, layer } = getTargetLayer(doc, params.layer_id);
  if (!layer) throw new ValidationError('Canvas has no layers.');
  const png = decodeLayerPng(layer, doc.width, doc.height);
  pushUndo(doc);

  let affected = 0;
  switch (op) {
    case 'pixel': {
      const rgba = parseHexColor(params.color || '#ffffff');
      if (Array.isArray(params.pixels)) {
        for (const pt of params.pixels) {
          const c = pt.color ? parseHexColor(pt.color) : rgba;
          if (setPx(png, pt.x, pt.y, c)) affected += 1;
        }
      } else {
        if (setPx(png, params.x, params.y, rgba)) affected += 1;
      }
      break;
    }
    case 'erase': {
      if (Array.isArray(params.pixels)) {
        for (const pt of params.pixels) {
          if (setPx(png, pt.x, pt.y, [0, 0, 0, 0])) affected += 1;
        }
      } else if (params.width && params.height) {
        affected = drawRectOnPng(png, params.x, params.y, params.width, params.height, [0, 0, 0, 0], true);
      } else {
        if (setPx(png, params.x, params.y, [0, 0, 0, 0])) affected += 1;
      }
      break;
    }
    case 'line':
      affected = drawLineOnPng(png, params.x0, params.y0, params.x1, params.y1, parseHexColor(params.color || '#ffffff'));
      break;
    case 'rectangle':
      affected = drawRectOnPng(png, params.x, params.y, params.width, params.height, parseHexColor(params.color || '#ffffff'), Boolean(params.filled));
      break;
    case 'circle':
      affected = drawCircleOnPng(png, params.cx, params.cy, params.radius, parseHexColor(params.color || '#ffffff'), Boolean(params.filled));
      break;
    case 'fill':
      affected = floodFillOnPng(png, params.x, params.y, parseHexColor(params.color || '#ffffff'));
      break;
    case 'replace_layer': {
      if (!params.png_base64) throw new ValidationError('png_base64 is required.');
      const incoming = PNG.sync.read(Buffer.from(params.png_base64, 'base64'));
      doc.layers[idx] = { ...layer, pngBase64: encodePngBase64(incoming) };
      await saveCanvasDoc(doc);
      return { affected_pixels: incoming.width * incoming.height, canvas: formatCanvasSummary(doc) };
    }
    default:
      throw new ValidationError(`Unsupported draw operation "${op}".`);
  }

  doc.layers[idx] = { ...layer, pngBase64: encodePngBase64(png) };
  await saveCanvasDoc(doc);
  return { affected_pixels: affected, canvas: formatCanvasSummary(doc) };
}

async function getPixel(projectId, canvasId, x, y, layerId = null) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const png = layerId
    ? decodeLayerPng(getTargetLayer(doc, layerId).layer, doc.width, doc.height)
    : compositeLayersToPng(doc);
  const rgba = getPx(png, x, y);
  return { x: Number(x), y: Number(y), rgba, hex: rgbaToHex(rgba[0], rgba[1], rgba[2], rgba[3]) };
}

async function getCanvasData(projectId, canvasId, region = null) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const composited = compositeLayersToPng(doc);
  const summary = formatCanvasSummary(doc);
  summary.composited_png_base64 = encodePngBase64(composited);
  if (region && typeof region === 'object') {
    const x0 = Math.max(0, Math.floor(Number(region.x) || 0));
    const y0 = Math.max(0, Math.floor(Number(region.y) || 0));
    const rw = Math.min(64, Math.min(doc.width - x0, Math.floor(Number(region.width) || 16)));
    const rh = Math.min(64, Math.min(doc.height - y0, Math.floor(Number(region.height) || 16)));
    const pixels = [];
    for (let y = y0; y < y0 + rh; y += 1) {
      const row = [];
      for (let x = x0; x < x0 + rw; x += 1) {
        const [r, g, b, a] = getPx(composited, x, y);
        row.push(a === 0 ? null : rgbaToHex(r, g, b, a));
      }
      pixels.push(row);
    }
    summary.region = { x: x0, y: y0, width: rw, height: rh, pixels };
  }
  return summary;
}

async function createLayer(projectId, canvasId, name) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if ((doc.layers || []).length >= MAX_LAYERS_PER_CANVAS) {
    throw new ValidationError(`Maximum ${MAX_LAYERS_PER_CANVAS} layers per canvas.`);
  }
  pushUndo(doc);
  const layer = {
    id: uuid(),
    name: sanitizeText(name || `Layer ${doc.layers.length + 1}`, 40) || `Layer ${doc.layers.length + 1}`,
    visible: true,
    opacity: 1,
    pngBase64: createEmptyPngBase64(doc.width, doc.height)
  };
  doc.layers.push(layer);
  doc.activeLayerId = layer.id;
  await saveCanvasDoc(doc);
  return { layer: { id: layer.id, name: layer.name, visible: true, opacity: 1 }, canvas: formatCanvasSummary(doc) };
}

async function deleteLayer(projectId, canvasId, layerId) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if (doc.layers.length <= 1) {
    throw new ValidationError('Cannot delete the last remaining layer.');
  }
  const idx = doc.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) throw new NotFoundError(`Layer "${layerId}" not found.`);
  pushUndo(doc);
  doc.layers.splice(idx, 1);
  if (doc.activeLayerId === layerId) {
    doc.activeLayerId = doc.layers[Math.max(0, idx - 1)].id;
  }
  await saveCanvasDoc(doc);
  return formatCanvasSummary(doc);
}

async function mergeLayers(projectId, canvasId, layerIds = null) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if (doc.layers.length <= 1) return formatCanvasSummary(doc);
  pushUndo(doc);
  const targetDocs = Array.isArray(layerIds) && layerIds.length >= 2
    ? doc.layers.filter((l) => layerIds.includes(l.id))
    : doc.layers;
  const mergedPng = compositeLayersToPng({ width: doc.width, height: doc.height, layers: targetDocs });
  const mergedLayer = {
    id: uuid(),
    name: 'Merged Layer',
    visible: true,
    opacity: 1,
    pngBase64: encodePngBase64(mergedPng)
  };
  if (Array.isArray(layerIds) && layerIds.length >= 2) {
    const remaining = doc.layers.filter((l) => !layerIds.includes(l.id));
    doc.layers = [...remaining, mergedLayer];
  } else {
    doc.layers = [mergedLayer];
  }
  doc.activeLayerId = mergedLayer.id;
  await saveCanvasDoc(doc);
  return formatCanvasSummary(doc);
}

async function setLayerVisibility(projectId, canvasId, layerId, visible) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer) throw new NotFoundError(`Layer "${layerId}" not found.`);
  layer.visible = Boolean(visible);
  await saveCanvasDoc(doc);
  return formatCanvasSummary(doc);
}

async function setLayerOpacity(projectId, canvasId, layerId, opacity) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer) throw new NotFoundError(`Layer "${layerId}" not found.`);
  const num = Number(opacity);
  if (!Number.isFinite(num) || num < 0 || num > 1) {
    throw new ValidationError('opacity must be a number between 0 and 1.');
  }
  layer.opacity = num;
  await saveCanvasDoc(doc);
  return formatCanvasSummary(doc);
}

async function reorderLayers(projectId, canvasId, orderedIds) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if (!Array.isArray(orderedIds)) throw new ValidationError('ordered_ids must be an array.');
  pushUndo(doc);
  const map = new Map(doc.layers.map((l) => [l.id, l]));
  const next = orderedIds.map((id) => map.get(id)).filter(Boolean);
  for (const l of doc.layers) {
    if (!next.find((n) => n.id === l.id)) next.push(l);
  }
  doc.layers = next;
  await saveCanvasDoc(doc);
  return formatCanvasSummary(doc);
}

async function undoDrawing(projectId, canvasId) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if (!Array.isArray(doc.undoStack) || doc.undoStack.length === 0) {
    return { changed: false, canvas: formatCanvasSummary(doc) };
  }
  const current = {
    width: doc.width,
    height: doc.height,
    layers: (doc.layers || []).map((l) => ({ ...l })),
    activeLayerId: doc.activeLayerId
  };
  const prev = doc.undoStack.pop();
  doc.redoStack = [...(doc.redoStack || []), current];
  doc.width = prev.width;
  doc.height = prev.height;
  doc.layers = prev.layers;
  doc.activeLayerId = prev.activeLayerId;
  await saveCanvasDoc(doc);
  return { changed: true, canvas: formatCanvasSummary(doc) };
}

async function redoDrawing(projectId, canvasId) {
  const doc = await getCanvasDoc(projectId, canvasId);
  if (!Array.isArray(doc.redoStack) || doc.redoStack.length === 0) {
    return { changed: false, canvas: formatCanvasSummary(doc) };
  }
  const current = {
    width: doc.width,
    height: doc.height,
    layers: (doc.layers || []).map((l) => ({ ...l })),
    activeLayerId: doc.activeLayerId
  };
  const next = doc.redoStack.pop();
  doc.undoStack = [...(doc.undoStack || []), current];
  doc.width = next.width;
  doc.height = next.height;
  doc.layers = next.layers;
  doc.activeLayerId = next.activeLayerId;
  await saveCanvasDoc(doc);
  return { changed: true, canvas: formatCanvasSummary(doc) };
}

async function importImageToCanvas(projectId, input = {}) {
  if (!input.png_base64 || typeof input.png_base64 !== 'string') {
    throw new ValidationError('png_base64 is required.');
  }
  const raw = input.png_base64.replace(/^data:image\/png;base64,/, '');
  const png = PNG.sync.read(Buffer.from(raw, 'base64'));
  const dim = validateDimensions(png.width, png.height);
  if (input.canvas_id) {
    const doc = await getCanvasDoc(projectId, input.canvas_id);
    pushUndo(doc);
    const layer = {
      id: uuid(),
      name: sanitizeText(input.layer_name || 'Imported PNG', 40),
      visible: true,
      opacity: 1,
      pngBase64: encodePngBase64(png)
    };
    doc.width = dim.width;
    doc.height = dim.height;
    doc.layers.push(layer);
    doc.activeLayerId = layer.id;
    await saveCanvasDoc(doc);
    return { canvas: formatCanvasSummary(doc), warning: dim.warning };
  }
  return createCanvas(projectId, {
    name: input.name || 'imported_texture',
    path: input.path || null,
    width: dim.width,
    height: dim.height,
    png_base64: encodePngBase64(png)
  });
}

async function exportCanvasPng(projectId, canvasId, saveToPath = null) {
  const doc = await getCanvasDoc(projectId, canvasId);
  const png = compositeLayersToPng(doc);
  const base64 = encodePngBase64(png);
  let savedFile = null;
  if (saveToPath) {
    savedFile = await fileService.upsertFile(projectId, saveToPath, base64, { encoding: 'base64' });
    doc.path = savedFile.path;
    await saveCanvasDoc(doc);
  }
  return {
    canvas_id: doc.id,
    width: doc.width,
    height: doc.height,
    png_base64: base64,
    data_url: `data:image/png;base64,${base64}`,
    saved_file: savedFile
  };
}

function generatePalette(baseColor = '#4ade80', count = 8, style = 'material') {
  const [r, g, b] = parseHexColor(baseColor);
  const n = Math.max(3, Math.min(24, Number(count) || 8));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    let factor;
    if (style === 'shading') factor = 0.35 + t * 0.95;
    else if (style === 'warm') factor = 0.5 + t * 0.8;
    else factor = 0.4 + t * 0.85;
    const nr = Math.min(255, Math.max(0, Math.round(r * factor + (style === 'warm' ? t * 28 : t * 14))));
    const ng = Math.min(255, Math.max(0, Math.round(g * factor + t * 10)));
    const nb = Math.min(255, Math.max(0, Math.round(b * factor + (style === 'cool' ? t * 32 : t * 8))));
    out.push(rgbaToHex(nr, ng, nb, 255));
  }
  return out;
}

async function generateTexture(projectId, input = {}) {
  const pattern = input.pattern || 'stone';
  const dim = validateDimensions(input.width || 16, input.height || 16);
  const baseColor = input.base_color || (pattern === 'ore' ? '#6b7280' : pattern === 'wood' ? '#78350f' : pattern === 'sword' ? '#38bdf8' : pattern === 'grass' ? '#22c55e' : '#737373');
  const accentColor = input.accent_color || (pattern === 'ore' ? '#38bdf8' : pattern === 'grass' ? '#78350f' : '#e2e8f0');
  const base = parseHexColor(baseColor);
  const accent = parseHexColor(accentColor);
  const png = new PNG({ width: dim.width, height: dim.height });
  png.data.fill(0);

  // Deterministic pseudo-random generator for reproducible pixel textures
  let seed = (Number(input.seed) || 1337) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const shade = (rgba, f) => [
    Math.min(255, Math.max(0, Math.round(rgba[0] * f))),
    Math.min(255, Math.max(0, Math.round(rgba[1] * f))),
    Math.min(255, Math.max(0, Math.round(rgba[2] * f))),
    rgba[3]
  ];

  if (pattern === 'sword' || pattern === 'item') {
    const s = Math.min(dim.width, dim.height);
    const scale = s / 16;
    const put = (x, y, c) => drawRectOnPng(png, Math.floor(x * scale), Math.floor(y * scale), Math.max(1, Math.ceil(scale)), Math.max(1, Math.ceil(scale)), c, true);
    // Blade diagonal
    for (let i = 3; i <= 13; i += 1) {
      put(i, 15 - i, shade(base, 0.9 + (i / 13) * 0.25));
      if (i < 13) put(i + 1, 15 - i, shade(accent, 0.95));
      if (i > 4) put(i, 14 - i, shade(base, 0.65));
    }
    // Crossguard
    const guard = parseHexColor('#92400e');
    for (let i = 0; i < 5; i += 1) put(2 + i, 9 + i, shade(guard, 0.8 + i * 0.08));
    // Hilt
    const hilt = parseHexColor('#78350f');
    put(2, 13, hilt); put(3, 12, hilt); put(1, 14, shade(accent, 0.85));
  } else if (pattern === 'bricks') {
    const bh = Math.max(4, Math.floor(dim.height / 4));
    const bw = Math.max(6, Math.floor(dim.width / 2));
    for (let y = 0; y < dim.height; y += 1) {
      const row = Math.floor(y / bh);
      const offset = (row % 2) * Math.floor(bw / 2);
      for (let x = 0; x < dim.width; x += 1) {
        const mortar = (y % bh === 0) || ((x + offset) % bw === 0);
        if (mortar) setPx(png, x, y, shade(accent, 0.6 + rand() * 0.1));
        else setPx(png, x, y, shade(base, 0.8 + rand() * 0.35));
      }
    }
  } else if (pattern === 'wood') {
    for (let y = 0; y < dim.height; y += 1) {
      const band = 0.85 + Math.sin(y * 0.7) * 0.1;
      for (let x = 0; x < dim.width; x += 1) {
        const streak = (rand() - 0.5) * 0.12;
        const seam = x === 0 || y % Math.max(4, Math.floor(dim.height / 4)) === 0;
        setPx(png, x, y, shade(base, seam ? 0.6 : band + streak));
      }
    }
  } else if (pattern === 'grass') {
    const dirt = accent;
    const split = Math.floor(dim.height * 0.28);
    for (let y = 0; y < dim.height; y += 1) {
      for (let x = 0; x < dim.width; x += 1) {
        const drip = Math.floor((Math.sin(x * 1.4) + 1) * (dim.height * 0.08));
        if (y < split + drip) setPx(png, x, y, shade(base, 0.82 + rand() * 0.32));
        else setPx(png, x, y, shade(dirt, 0.78 + rand() * 0.35));
      }
    }
  } else {
    // stone / ore / noise block texture
    for (let y = 0; y < dim.height; y += 1) {
      for (let x = 0; x < dim.width; x += 1) {
        const n = 0.8 + rand() * 0.36;
        setPx(png, x, y, shade(base, n));
      }
    }
    if (pattern === 'ore') {
      const clusters = Math.max(4, Math.floor((dim.width * dim.height) / 56));
      for (let i = 0; i < clusters; i += 1) {
        const ox = Math.floor(rand() * (dim.width - 2));
        const oy = Math.floor(rand() * (dim.height - 2));
        drawRectOnPng(png, ox, oy, 2, 2, shade(accent, 0.85 + rand() * 0.3), true);
        setPx(png, ox, oy, shade(accent, 1.25));
      }
    }
  }

  const base64 = encodePngBase64(png);
  const res = await createCanvas(projectId, {
    name: input.name || `${pattern}_${dim.width}x${dim.height}`,
    path: input.path || null,
    width: dim.width,
    height: dim.height,
    png_base64: base64,
    palette: generatePalette(baseColor, 8, 'material')
  });

  if (input.save_to_path) {
    const saved = await fileService.upsertFile(projectId, input.save_to_path, base64, { encoding: 'base64' });
    res.saved_file = saved;
  }
  return res;
}

module.exports = {
  parseHexColor,
  rgbaToHex,
  decodeLayerPng,
  encodePngBase64,
  drawLineOnPng,
  drawRectOnPng,
  drawCircleOnPng,
  floodFillOnPng,
  compositeLayersToPng,
  createCanvas,
  listCanvases,
  getCanvasDoc,
  getCanvasData,
  resizeCanvas,
  applyDrawOperation,
  getPixel,
  createLayer,
  deleteLayer,
  mergeLayers,
  setLayerVisibility,
  setLayerOpacity,
  reorderLayers,
  undoDrawing,
  redoDrawing,
  importImageToCanvas,
  exportCanvasPng,
  generatePalette,
  generateTexture,
  formatCanvasSummary
};
