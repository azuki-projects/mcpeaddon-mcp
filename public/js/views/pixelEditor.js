(function () {
  'use strict';

  const { el, clear, toast, openModal, triggerBlobDownload } = window.BF.ui;
  const api = window.BF.api;

  const PRESETS = [16, 32, 64, 128, 256, 512, 1024, 2048];
  let state = {
    canvasList: [],
    activeCanvas: null,
    activeLayerId: null,
    tool: 'brush',
    color: '#22c55e',
    filled: false,
    showGrid: true,
    zoom: 16,
    layerCanvases: new Map(),
    selection: null,
    clipboard: null,
    busy: false
  };

  function loadImageData(base64) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = `data:image/png;base64,${base64}`;
    });
  }

  async function hydrateLayerCanvases(doc) {
    state.layerCanvases.clear();
    if (!doc) return;
    for (const l of doc.layers || []) {
      const c = document.createElement('canvas');
      c.width = doc.width;
      c.height = doc.height;
      if (l.png_base64) {
        const img = await loadImageData(l.png_base64);
        c.getContext('2d').drawImage(img, 0, 0, doc.width, doc.height);
      }
      state.layerCanvases.set(l.id, c);
    }
  }

  function hexToRgba(hex) {
    const clean = hex.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
      255
    ];
  }

  function rgbaToHex(r, g, b) {
    const h = (n) => n.toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function clientFloodFill(ctx, width, height, sx, sy, hex) {
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    const idx = (sy * width + sx) * 4;
    const target = [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    const fill = hexToRgba(hex);
    if (target[0] === fill[0] && target[1] === fill[1] && target[2] === fill[2] && target[3] === fill[3]) return;
    const stack = [[sx, sy]];
    const visited = new Uint8Array(width * height);
    while (stack.length > 0) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const vi = y * width + x;
      if (visited[vi]) continue;
      const i = vi * 4;
      if (data[i] !== target[0] || data[i + 1] !== target[1] || data[i + 2] !== target[2] || data[i + 3] !== target[3]) continue;
      visited[vi] = 1;
      data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3];
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    ctx.putImageData(img, 0, 0);
  }

  function clientLine(ctx, x0, y0, x1, y1, color) {
    ctx.fillStyle = color;
    let cx = x0, cy = y0;
    const dx = Math.abs(x1 - cx), dy = Math.abs(y1 - cy);
    const sx = cx < x1 ? 1 : -1, sy = cy < y1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      ctx.fillRect(cx, cy, 1, 1);
      if (cx === x1 && cy === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
    }
  }

  function clientRect(ctx, x0, y0, x1, y1, color, filled) {
    const x = Math.min(x0, x1), y = Math.min(y0, y1);
    const w = Math.abs(x1 - x0) + 1, h = Math.abs(y1 - y0) + 1;
    ctx.fillStyle = color;
    if (filled) { ctx.fillRect(x, y, w, h); return; }
    ctx.fillRect(x, y, w, 1);
    ctx.fillRect(x, y + h - 1, w, 1);
    ctx.fillRect(x, y, 1, h);
    ctx.fillRect(x + w - 1, y, 1, h);
  }

  function clientCircle(ctx, cx, cy, x1, y1, color, filled) {
    const r = Math.round(Math.hypot(x1 - cx, y1 - cy));
    ctx.fillStyle = color;
    if (filled) {
      for (let y = -r; y <= r; y += 1) {
        for (let x = -r; x <= r; x += 1) {
          if (x * x + y * y <= r * r + r * 0.25) ctx.fillRect(cx + x, cy + y, 1, 1);
        }
      }
    } else {
      let x = r, y = 0, err = 1 - x;
      while (x >= y) {
        [[cx + x, cy + y], [cx + y, cy + x], [cx - y, cy + x], [cx - x, cy + y],
         [cx - x, cy - y], [cx - y, cy - x], [cx + y, cy - x], [cx + x, cy - y]].forEach(([px, py]) => ctx.fillRect(px, py, 1, 1));
        y += 1;
        if (err < 0) err += 2 * y + 1;
        else { x -= 1; err += 2 * (y - x + 1); }
      }
    }
  }

  function autoZoomFor(w, h) {
    const maxDim = Math.max(w, h);
    if (maxDim <= 16) return 22;
    if (maxDim <= 32) return 12;
    if (maxDim <= 64) return 7;
    if (maxDim <= 128) return 4;
    if (maxDim <= 256) return 2;
    if (maxDim <= 512) return 1;
    return 0.5;
  }

  async function renderPixelEditor(root, app) {
    clear(root);
    const project = app.getActiveProject();
    if (!project) {
      root.appendChild(el('div', { className: 'empty-state', text: 'Select or create a project first.' }));
      return;
    }

    try {
      const listRes = await api.listCanvases(project.id);
      state.canvasList = listRes.canvases || [];
      if (state.canvasList.length > 0 && (!state.activeCanvas || !state.canvasList.some((c) => c.id === state.activeCanvas.id))) {
        const docRes = await api.getCanvas(project.id, state.canvasList[0].id);
        state.activeCanvas = docRes.canvas;
        state.activeLayerId = docRes.canvas.active_layer_id || docRes.canvas.layers[0]?.id;
        state.zoom = autoZoomFor(docRes.canvas.width, docRes.canvas.height);
        await hydrateLayerCanvases(state.activeCanvas);
      } else if (state.canvasList.length === 0) {
        state.activeCanvas = null;
      }
    } catch (err) {
      root.appendChild(el('div', { className: 'notice-bar notice-err', text: err.message }));
      return;
    }

    const openNewCanvasModal = () => {
      const nameInp = el('input', { type: 'text', className: 'text-input', placeholder: 'e.g. ruby_block' });
      const sizeSel = el('select', { className: 'select-input' }, [
        ...PRESETS.map((s) => el('option', { value: String(s), text: `${s} × ${s}` })),
        el('option', { value: 'custom', text: 'Custom size' })
      ]);
      const wInp = el('input', { type: 'number', className: 'text-input', value: '16', min: '1', max: '2048' });
      const hInp = el('input', { type: 'number', className: 'text-input', value: '16', min: '1', max: '2048' });
      const warnBox = el('div', { className: 'notice-bar notice-warn', style: 'display:none;margin-top:10px;', text: 'Large canvases (512×512+) use substantial memory per layer.' });
      const updateWarn = () => {
        const w = Number(wInp.value) || 0, h = Number(hInp.value) || 0;
        warnBox.style.display = w * h >= 512 * 512 ? 'block' : 'none';
      };
      sizeSel.addEventListener('change', () => {
        if (sizeSel.value !== 'custom') { wInp.value = sizeSel.value; hInp.value = sizeSel.value; }
        updateWarn();
      });
      wInp.addEventListener('input', updateWarn);
      hInp.addEventListener('input', updateWarn);
      openModal({
        title: 'Create pixel canvas',
        content: el('div', null, [
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Texture name' }), nameInp]),
            el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Preset' }), sizeSel]),
            el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Width (px)' }), wInp]),
            el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Height (px)' }), hInp])
          ]),
          warnBox
        ]),
        actions: [
          { label: 'Cancel' },
          {
            label: 'Create Canvas',
            primary: true,
            autoClose: false,
            onClick: async (close) => {
              try {
                const res = await api.createCanvas(project.id, {
                  name: nameInp.value.trim() || undefined,
                  width: Number(wInp.value),
                  height: Number(hInp.value)
                });
                state.activeCanvas = res.canvas;
                state.activeLayerId = res.canvas.active_layer_id;
                state.zoom = autoZoomFor(res.canvas.width, res.canvas.height);
                await hydrateLayerCanvases(res.canvas);
                if (res.warning) toast(res.warning, 'info');
                else toast(`Created ${res.canvas.width}x${res.canvas.height} canvas.`, 'success');
                close();
                renderPixelEditor(root, app);
              } catch (err) { toast(err.message, 'error'); return true; }
            }
          }
        ]
      });
    };

    const openGenerateModal = () => {
      const patternSel = el('select', { className: 'select-input' }, ['ore', 'stone', 'bricks', 'wood', 'grass', 'sword'].map((p) => el('option', { value: p, text: p.charAt(0).toUpperCase() + p.slice(1) })));
      const sizeSel = el('select', { className: 'select-input' }, [16, 32, 64, 128, 256, 512].map((s) => el('option', { value: String(s), text: `${s} × ${s}` })));
      const baseInp = el('input', { type: 'color', value: '#52525b', style: 'height:38px;width:100%;border:1px solid var(--border-subtle);background:var(--bg-canvas);border-radius:6px;' });
      const accInp = el('input', { type: 'color', value: '#22c55e', style: 'height:38px;width:100%;border:1px solid var(--border-subtle);background:var(--bg-canvas);border-radius:6px;' });
      const nameInp = el('input', { type: 'text', className: 'text-input', placeholder: 'e.g. cyber_emerald_ore' });
      openModal({
        title: 'Generate Minecraft texture',
        content: el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Name' }), nameInp]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Pattern' }), patternSel]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Size' }), sizeSel]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Base color' }), baseInp]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Accent color' }), accInp])
        ]),
        actions: [
          { label: 'Cancel' },
          {
            label: 'Generate',
            primary: true,
            autoClose: false,
            onClick: async (close) => {
              try {
                const res = await api.generateTexture(project.id, {
                  name: nameInp.value.trim() || undefined,
                  pattern: patternSel.value,
                  width: Number(sizeSel.value),
                  height: Number(sizeSel.value),
                  base_color: baseInp.value,
                  accent_color: accInp.value
                });
                state.activeCanvas = res.canvas;
                state.activeLayerId = res.canvas.active_layer_id;
                state.zoom = autoZoomFor(res.canvas.width, res.canvas.height);
                await hydrateLayerCanvases(res.canvas);
                toast('Generated texture.', 'success');
                close();
                renderPixelEditor(root, app);
              } catch (err) { toast(err.message, 'error'); return true; }
            }
          }
        ]
      });
    };

    const importInput = el('input', { type: 'file', accept: 'image/png', style: 'display:none;' });
    importInput.addEventListener('change', () => {
      const f = importInput.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = async () => {
        try {
          const base64 = String(r.result).split(',')[1];
          const res = await api.importPng(project.id, { name: f.name.replace(/\.png$/i, ''), png_base64: base64 });
          state.activeCanvas = res.canvas;
          state.activeLayerId = res.canvas.active_layer_id;
          state.zoom = autoZoomFor(res.canvas.width, res.canvas.height);
          await hydrateLayerCanvases(res.canvas);
          toast('PNG imported.', 'success');
          renderPixelEditor(root, app);
        } catch (err) { toast(err.message, 'error'); }
      };
      r.readAsDataURL(f);
    });

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Pixel & Texture Editor' }),
        el('p', { className: 'page-subtitle', text: 'Layered editor supporting 16×16 to 2048×2048+ textures with PNG import/export and MCP sync.' })
      ]),
      el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;' }, [
        el('button', { type: 'button', className: 'btn', text: 'Import PNG', onClick: () => importInput.click() }),
        el('button', { type: 'button', className: 'btn', text: 'Generate Texture', onClick: openGenerateModal }),
        el('button', { type: 'button', className: 'btn btn-primary', text: 'New Canvas', onClick: openNewCanvasModal }),
        importInput
      ])
    ]));

    if (!state.activeCanvas) {
      root.appendChild(el('div', { className: 'empty-state' }, [
        el('h2', { className: 'section-title', text: 'No textures yet' }),
        el('p', { text: 'Create a blank canvas (16×16 up to 2048×2048) or generate a Minecraft texture.' }),
        el('button', { type: 'button', className: 'btn btn-primary', text: 'Generate Texture', onClick: openGenerateModal })
      ]));
      return;
    }

    const doc = state.activeCanvas;
    if (doc.width * doc.height >= 512 * 512) {
      root.appendChild(el('div', {
        className: 'notice-bar notice-warn',
        text: `Large canvas (${doc.width}×${doc.height}): undo history is capped to conserve memory.`
      }));
    }

    // Canvas selector + actions toolbar
    const canvasSel = el('select', { className: 'select-input', style: 'max-width:240px;' }, state.canvasList.map((c) => el('option', {
      value: c.id,
      selected: c.id === doc.id,
      text: `${c.name} (${c.width}×${c.height})`
    })));
    canvasSel.addEventListener('change', async () => {
      try {
        const res = await api.getCanvas(project.id, canvasSel.value);
        state.activeCanvas = res.canvas;
        state.activeLayerId = res.canvas.active_layer_id || res.canvas.layers[0]?.id;
        state.zoom = autoZoomFor(res.canvas.width, res.canvas.height);
        await hydrateLayerCanvases(res.canvas);
        renderPixelEditor(root, app);
      } catch (err) { toast(err.message, 'error'); }
    });

    root.appendChild(el('div', { className: 'toolbar' }, [
      canvasSel,
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Undo', disabled: doc.undo_depth <= 0, onClick: async () => {
        const res = await api.undoCanvas(project.id, doc.id);
        state.activeCanvas = res.canvas;
        state.activeLayerId = res.canvas.active_layer_id;
        await hydrateLayerCanvases(res.canvas);
        renderPixelEditor(root, app);
      } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Redo', disabled: doc.redo_depth <= 0, onClick: async () => {
        const res = await api.redoCanvas(project.id, doc.id);
        state.activeCanvas = res.canvas;
        state.activeLayerId = res.canvas.active_layer_id;
        await hydrateLayerCanvases(res.canvas);
        renderPixelEditor(root, app);
      } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Resize / Crop', onClick: () => {
        const wI = el('input', { type: 'number', className: 'text-input', value: String(doc.width), min: '1', max: '2048' });
        const hI = el('input', { type: 'number', className: 'text-input', value: String(doc.height), min: '1', max: '2048' });
        const cropChk = el('input', { type: 'checkbox' });
        openModal({
          title: 'Resize or crop canvas',
          content: el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Width' }), wI]),
            el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Height' }), hI]),
            el('div', { className: 'form-field full' }, [el('label', { style: 'display:flex;align-items:center;gap:8px;' }, [cropChk, el('span', { text: 'Crop instead of scaling pixels' })])])
          ]),
          actions: [
            { label: 'Cancel' },
            {
              label: 'Apply',
              primary: true,
              autoClose: false,
              onClick: async (close) => {
                try {
                  const res = await api.resizeCanvas(project.id, doc.id, { width: Number(wI.value), height: Number(hI.value), crop: cropChk.checked });
                  state.activeCanvas = res.canvas;
                  state.zoom = autoZoomFor(res.canvas.width, res.canvas.height);
                  await hydrateLayerCanvases(res.canvas);
                  toast(`Resized to ${res.canvas.width}×${res.canvas.height}.`, 'success');
                  close();
                  renderPixelEditor(root, app);
                } catch (err) { toast(err.message, 'error'); return true; }
              }
            }
          ]
        });
      } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: state.showGrid ? 'Hide Grid' : 'Show Grid', onClick: () => { state.showGrid = !state.showGrid; drawComposite(); renderGridLabel(); } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Zoom -', onClick: () => { state.zoom = Math.max(0.25, state.zoom / 1.5); applyZoom(); } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Zoom +', onClick: () => { state.zoom = Math.min(40, state.zoom * 1.5); applyZoom(); } }),
      el('button', { type: 'button', className: 'btn btn-sm', text: 'Download PNG', onClick: async () => {
        const res = await api.exportPng(project.id, doc.id, null);
        const bin = atob(res.png_base64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
        triggerBlobDownload(new Blob([arr], { type: 'image/png' }), `${doc.name}.png`);
      } }),
      el('button', { type: 'button', className: 'btn btn-sm btn-primary', text: 'Save to Project', onClick: async () => {
        const defaultPath = doc.path || `resource_pack/textures/${doc.name}.png`;
        const inp = el('input', { type: 'text', className: 'text-input mono', value: defaultPath });
        openModal({
          title: 'Save texture PNG to project',
          content: el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Relative path' }), inp]),
          actions: [
            { label: 'Cancel' },
            {
              label: 'Save PNG',
              primary: true,
              autoClose: false,
              onClick: async (close) => {
                try {
                  const res = await api.exportPng(project.id, doc.id, inp.value.trim());
                  toast(`Saved to "${res.saved_file.path}".`, 'success');
                  await app.refreshProjects(project.id);
                  close();
                } catch (err) { toast(err.message, 'error'); return true; }
              }
            }
          ]
        });
      } })
    ]));

    function renderGridLabel() { renderPixelEditor(root, app); }

    const workspace = el('div', { className: 'pixel-workspace' });
    const leftPanel = el('div', { className: 'panel' });
    const stageWrap = el('div', { className: 'pixel-stage-wrap' });
    const rightPanel = el('div', { className: 'panel' });
    workspace.appendChild(leftPanel);
    workspace.appendChild(stageWrap);
    workspace.appendChild(rightPanel);
    root.appendChild(workspace);

    // Drawing canvas
    const displayCanvas = document.createElement('canvas');
    displayCanvas.className = 'pixel-canvas';
    displayCanvas.width = doc.width;
    displayCanvas.height = doc.height;
    const dCtx = displayCanvas.getContext('2d');
    dCtx.imageSmoothingEnabled = false;
    stageWrap.appendChild(displayCanvas);

    const coordsLine = el('div', { className: 'meta-line mono', style: 'margin-top:10px;', text: `${doc.width}×${doc.height} px · zoom ${Math.round(state.zoom * 100) / 100}×` });
    root.appendChild(coordsLine);

    function applyZoom() {
      displayCanvas.style.width = `${Math.max(16, Math.round(doc.width * state.zoom))}px`;
      displayCanvas.style.height = `${Math.max(16, Math.round(doc.height * state.zoom))}px`;
      coordsLine.textContent = `${doc.width}×${doc.height} px · zoom ${Math.round(state.zoom * 100) / 100}×`;
    }

    let previewOverlay = null;
    function drawComposite() {
      dCtx.clearRect(0, 0, doc.width, doc.height);
      for (const l of doc.layers || []) {
        if (!l.visible) continue;
        const lc = state.layerCanvases.get(l.id);
        if (!lc) continue;
        dCtx.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1));
        dCtx.drawImage(lc, 0, 0);
      }
      dCtx.globalAlpha = 1;
      if (previewOverlay) previewOverlay(dCtx);
      if (state.showGrid && state.zoom >= 4 && doc.width <= 128 && doc.height <= 128) {
        dCtx.strokeStyle = 'rgba(255,255,255,0.12)';
        dCtx.lineWidth = 1 / Math.max(1, state.zoom);
        dCtx.beginPath();
        for (let x = 0; x <= doc.width; x += 1) { dCtx.moveTo(x, 0); dCtx.lineTo(x, doc.height); }
        for (let y = 0; y <= doc.height; y += 1) { dCtx.moveTo(0, y); dCtx.lineTo(doc.width, y); }
        dCtx.stroke();
      }
      if (state.selection) {
        const s = state.selection;
        dCtx.strokeStyle = '#38bdf8';
        dCtx.lineWidth = 1 / Math.max(1, state.zoom);
        dCtx.strokeRect(s.x, s.y, s.w, s.h);
      }
    }

    applyZoom();
    drawComposite();

    // Pointer interaction
    let isDrawing = false;
    let startPt = null;
    function eventToPixel(e) {
      const rect = displayCanvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - rect.left) / rect.width) * doc.width);
      const y = Math.floor(((e.clientY - rect.top) / rect.height) * doc.height);
      return [Math.max(0, Math.min(doc.width - 1, x)), Math.max(0, Math.min(doc.height - 1, y))];
    }

    async function commitActiveLayer() {
      const lc = state.layerCanvases.get(state.activeLayerId);
      if (!lc) return;
      const base64 = lc.toDataURL('image/png').split(',')[1];
      try {
        const res = await api.drawCanvas(project.id, doc.id, {
          operation: 'replace_layer',
          layer_id: state.activeLayerId,
          png_base64: base64
        });
        state.activeCanvas = res.canvas;
      } catch (err) { toast(err.message, 'error'); }
    }

    displayCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const [x, y] = eventToPixel(e);
      const lc = state.layerCanvases.get(state.activeLayerId);
      if (!lc) return;
      const lCtx = lc.getContext('2d');
      isDrawing = true;
      startPt = [x, y];
      displayCanvas.setPointerCapture(e.pointerId);

      if (state.tool === 'brush') {
        lCtx.fillStyle = state.color;
        lCtx.fillRect(x, y, 1, 1);
        drawComposite();
      } else if (state.tool === 'eraser') {
        lCtx.clearRect(x, y, 1, 1);
        drawComposite();
      } else if (state.tool === 'eyedropper') {
        const px = dCtx.getImageData(x, y, 1, 1).data;
        if (px[3] > 0) {
          state.color = rgbaToHex(px[0], px[1], px[2]);
          toast(`Picked ${state.color}`);
          renderPixelEditor(root, app);
        }
        isDrawing = false;
      } else if (state.tool === 'fill') {
        clientFloodFill(lCtx, doc.width, doc.height, x, y, state.color);
        drawComposite();
        isDrawing = false;
        commitActiveLayer();
      }
    });

    displayCanvas.addEventListener('pointermove', (e) => {
      const [x, y] = eventToPixel(e);
      coordsLine.textContent = `${doc.width}×${doc.height} px · (${x}, ${y}) · zoom ${Math.round(state.zoom * 100) / 100}×`;
      if (!isDrawing || !startPt) return;
      const lc = state.layerCanvases.get(state.activeLayerId);
      if (!lc) return;
      const lCtx = lc.getContext('2d');
      if (state.tool === 'brush') {
        clientLine(lCtx, startPt[0], startPt[1], x, y, state.color);
        startPt = [x, y];
        drawComposite();
      } else if (state.tool === 'eraser') {
        lCtx.clearRect(x, y, 1, 1);
        startPt = [x, y];
        drawComposite();
      } else if (state.tool === 'line') {
        previewOverlay = (ctx) => clientLine(ctx, startPt[0], startPt[1], x, y, state.color);
        drawComposite();
      } else if (state.tool === 'rect') {
        previewOverlay = (ctx) => clientRect(ctx, startPt[0], startPt[1], x, y, state.color, state.filled);
        drawComposite();
      } else if (state.tool === 'circle') {
        previewOverlay = (ctx) => clientCircle(ctx, startPt[0], startPt[1], x, y, state.color, state.filled);
        drawComposite();
      } else if (state.tool === 'select') {
        state.selection = {
          x: Math.min(startPt[0], x),
          y: Math.min(startPt[1], y),
          w: Math.abs(x - startPt[0]) + 1,
          h: Math.abs(y - startPt[1]) + 1
        };
        drawComposite();
      }
    });

    displayCanvas.addEventListener('pointerup', async (e) => {
      if (!isDrawing || !startPt) return;
      const [x, y] = eventToPixel(e);
      const lc = state.layerCanvases.get(state.activeLayerId);
      previewOverlay = null;
      isDrawing = false;
      if (!lc) return;
      const lCtx = lc.getContext('2d');
      if (state.tool === 'line') clientLine(lCtx, startPt[0], startPt[1], x, y, state.color);
      else if (state.tool === 'rect') clientRect(lCtx, startPt[0], startPt[1], x, y, state.color, state.filled);
      else if (state.tool === 'circle') clientCircle(lCtx, startPt[0], startPt[1], x, y, state.color, state.filled);
      else if (state.tool === 'select') { drawComposite(); return; }
      drawComposite();
      await commitActiveLayer();
    });

    // Left panel: tools & palette
    const tools = [
      ['brush', 'Brush'], ['eraser', 'Eraser'], ['line', 'Line'], ['rect', 'Rectangle'],
      ['circle', 'Circle'], ['fill', 'Fill'], ['eyedropper', 'Eyedropper'], ['select', 'Select']
    ];
    leftPanel.appendChild(el('div', { className: 'field-label', text: 'Tools' }));
    leftPanel.appendChild(el('div', { className: 'tool-grid' }, tools.map(([id, label]) => el('button', {
      type: 'button',
      className: `tool-btn ${state.tool === id ? 'is-active' : ''}`,
      text: label,
      onClick: () => { state.tool = id; renderPixelEditor(root, app); }
    }))));

    const filledChk = el('input', { type: 'checkbox', checked: state.filled });
    filledChk.addEventListener('change', () => { state.filled = filledChk.checked; });
    leftPanel.appendChild(el('label', { style: 'display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--text-secondary);' }, [filledChk, el('span', { text: 'Fill shapes' })]));

    if (state.selection) {
      leftPanel.appendChild(el('div', { style: 'display:flex;gap:6px;margin-top:10px;' }, [
        el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => {
          const lc = state.layerCanvases.get(state.activeLayerId);
          if (!lc) return;
          const s = state.selection;
          state.clipboard = lc.getContext('2d').getImageData(s.x, s.y, s.w, s.h);
          toast('Copied selection.');
        } }),
        el('button', { type: 'button', className: 'btn btn-sm', text: 'Paste', onClick: async () => {
          const lc = state.layerCanvases.get(state.activeLayerId);
          if (!lc || !state.clipboard) return;
          lc.getContext('2d').putImageData(state.clipboard, state.selection.x, state.selection.y);
          state.selection = null;
          drawComposite();
          await commitActiveLayer();
        } })
      ]));
    }

    const colorPicker = el('input', { type: 'color', value: state.color, style: 'width:100%;height:34px;border:1px solid var(--border-subtle);border-radius:6px;background:var(--bg-canvas);margin-top:4px;' });
    colorPicker.addEventListener('input', () => { state.color = colorPicker.value; });
    leftPanel.appendChild(el('div', { style: 'margin-top:16px;' }, [
      el('div', { className: 'field-label', text: 'Active color' }),
      colorPicker
    ]));

    const paletteGrid = el('div', { className: 'palette-grid' }, (doc.palette || []).map((c) => el('button', {
      type: 'button',
      className: `swatch-btn ${c.toLowerCase() === state.color.toLowerCase() ? 'is-active' : ''}`,
      style: `background:${c};`,
      title: c,
      onClick: () => { state.color = c; colorPicker.value = c; }
    })));
    leftPanel.appendChild(el('div', { style: 'margin-top:14px;' }, [
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;' }, [
        el('span', { className: 'field-label', style: 'margin:0;', text: 'Palette' }),
        el('button', { type: 'button', className: 'btn btn-sm', text: 'Generate', onClick: async () => {
          try {
            const res = await api.generatePalette(project.id, { base_color: state.color, count: 12, style: 'material' });
            doc.palette = res.colors;
            renderPixelEditor(root, app);
          } catch (err) { toast(err.message, 'error'); }
        } })
      ]),
      paletteGrid
    ]));

    // Right panel: Layers
    rightPanel.appendChild(el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;' }, [
      el('span', { className: 'field-label', style: 'margin:0;', text: `Layers (${doc.layers.length})` }),
      el('div', { style: 'display:flex;gap:6px;' }, [
        el('button', { type: 'button', className: 'btn btn-sm', text: 'Merge', onClick: async () => {
          try {
            const res = await api.mergeLayers(project.id, doc.id);
            state.activeCanvas = res.canvas;
            state.activeLayerId = res.canvas.active_layer_id;
            await hydrateLayerCanvases(res.canvas);
            renderPixelEditor(root, app);
          } catch (err) { toast(err.message, 'error'); }
        } }),
        el('button', { type: 'button', className: 'btn btn-sm btn-primary', text: '+ Layer', onClick: async () => {
          try {
            const res = await api.addLayer(project.id, doc.id, `Layer ${doc.layers.length + 1}`);
            state.activeCanvas = res.canvas;
            state.activeLayerId = res.layer.id;
            await hydrateLayerCanvases(res.canvas);
            renderPixelEditor(root, app);
          } catch (err) { toast(err.message, 'error'); }
        } })
      ])
    ]));

    const layersReversed = doc.layers.slice().reverse();
    for (const l of layersReversed) {
      const opacityInp = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(l.opacity ?? 1), style: 'width:100%;' });
      opacityInp.addEventListener('change', async () => {
        try {
          const res = await api.updateLayer(project.id, doc.id, l.id, { opacity: Number(opacityInp.value) });
          state.activeCanvas = res.canvas;
          drawComposite();
        } catch (err) { toast(err.message, 'error'); }
      });
      rightPanel.appendChild(el('div', { className: `layer-row ${l.id === state.activeLayerId ? 'is-active' : ''}` }, [
        el('div', { className: 'layer-row-top' }, [
          el('button', {
            type: 'button',
            style: 'background:none;border:none;color:var(--text-primary);font-weight:600;font-size:12.5px;cursor:pointer;padding:0;text-align:left;flex:1;',
            text: l.name,
            onClick: () => { state.activeLayerId = l.id; renderPixelEditor(root, app); }
          }),
          el('button', { type: 'button', className: 'btn btn-sm', text: l.visible ? 'Hide' : 'Show', onClick: async () => {
            const res = await api.updateLayer(project.id, doc.id, l.id, { visible: !l.visible });
            state.activeCanvas = res.canvas;
            drawComposite();
            renderPixelEditor(root, app);
          } }),
          doc.layers.length > 1 ? el('button', { type: 'button', className: 'btn btn-sm btn-danger', text: '×', onClick: async () => {
            try {
              const res = await api.deleteLayer(project.id, doc.id, l.id);
              state.activeCanvas = res.canvas;
              state.activeLayerId = res.canvas.active_layer_id;
              await hydrateLayerCanvases(res.canvas);
              renderPixelEditor(root, app);
            } catch (err) { toast(err.message, 'error'); }
          } }) : null
        ]),
        el('div', { style: 'display:flex;align-items:center;gap:8px;font-size:11px;color:var(--text-muted);' }, [
          el('span', { text: 'Opacity' }),
          opacityInp
        ])
      ]));
    }
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.pixels = { render: renderPixelEditor };
})();
