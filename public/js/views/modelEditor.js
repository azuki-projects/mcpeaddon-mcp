import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const { el, clear, toast, openModal, triggerBlobDownload } = window.BF.ui;
const api = window.BF.api;

let activeModel = null;
let modelsList = [];
let texturesList = [];
let selectedBoneIdx = 0;
let selectedCubeIdx = 0;
let wireframe = false;
let animPlaying = false;
let animTime = 0;
let animFrameId = null;
let rendererRef = null;
let boneGroups = new Map();

function disposeScene() {
  if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }
  animPlaying = false;
  if (rendererRef) {
    rendererRef.dispose();
    rendererRef = null;
  }
}

function makeVec3Editor(label, vec, onChange) {
  const inputs = ['X', 'Y', 'Z'].map((axis, i) => {
    const inp = el('input', {
      type: 'number',
      className: 'text-input mono',
      step: '0.5',
      value: String(vec[i] ?? 0),
      title: `${label} ${axis}`
    });
    inp.addEventListener('change', () => {
      vec[i] = Number(inp.value) || 0;
      onChange(vec);
    });
    return inp;
  });
  return el('div', { className: 'form-field', style: 'margin-bottom:10px;' }, [
    el('label', { className: 'field-label', text: label }),
    el('div', { className: 'vec3-grid' }, inputs)
  ]);
}

function buildModelMesh(model, scene, textureObj) {
  const existing = scene.getObjectByName('mc_model_root');
  if (existing) scene.remove(existing);
  boneGroups.clear();

  const root = new THREE.Group();
  root.name = 'mc_model_root';

  const mat = textureObj
    ? new THREE.MeshStandardMaterial({ map: textureObj, wireframe, roughness: 0.78, metalness: 0.05 })
    : new THREE.MeshStandardMaterial({ color: 0x3b82f6, wireframe, roughness: 0.65, metalness: 0.1 });

  const bones = model.bones || [];
  const created = new Map();
  for (const b of bones) {
    const g = new THREE.Group();
    g.name = b.name;
    const pivot = b.pivot || [0, 0, 0];
    g.position.set(pivot[0] / 16, pivot[1] / 16, pivot[2] / 16);
    const rot = b.rotation || [0, 0, 0];
    g.rotation.set(THREE.MathUtils.degToRad(rot[0]), THREE.MathUtils.degToRad(rot[1]), THREE.MathUtils.degToRad(rot[2]));
    g.userData.basePos = g.position.clone();
    g.userData.baseRot = g.rotation.clone();
    created.set(b.name, { group: g, bone: b });
    boneGroups.set(b.name, g);

    for (let ci = 0; ci < (b.cubes || []).length; ci += 1) {
      const c = b.cubes[ci];
      const sx = Math.max(0.1, (c.size[0] || 1) * (c.scale?.[0] || 1)) / 16;
      const sy = Math.max(0.1, (c.size[1] || 1) * (c.scale?.[1] || 1)) / 16;
      const sz = Math.max(0.1, (c.size[2] || 1) * (c.scale?.[2] || 1)) / 16;
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      const isSelected = bones[selectedBoneIdx]?.name === b.name && selectedCubeIdx === ci;
      const meshMat = isSelected && !textureObj
        ? new THREE.MeshStandardMaterial({ color: 0x22c55e, wireframe, roughness: 0.6 })
        : mat;
      const mesh = new THREE.Mesh(geo, meshMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const cx = (c.origin[0] + c.size[0] / 2 - pivot[0]) / 16;
      const cy = (c.origin[1] + c.size[1] / 2 - pivot[1]) / 16;
      const cz = (c.origin[2] + c.size[2] / 2 - pivot[2]) / 16;
      mesh.position.set(cx, cy, cz);
      if (Array.isArray(c.rotation)) {
        mesh.rotation.set(
          THREE.MathUtils.degToRad(c.rotation[0] || 0),
          THREE.MathUtils.degToRad(c.rotation[1] || 0),
          THREE.MathUtils.degToRad(c.rotation[2] || 0)
        );
      }
      g.add(mesh);
    }
  }

  for (const { group, bone } of created.values()) {
    if (bone.parent && created.has(bone.parent)) {
      const parentEntry = created.get(bone.parent);
      const pp = parentEntry.bone.pivot || [0, 0, 0];
      group.position.sub(new THREE.Vector3(pp[0] / 16, pp[1] / 16, pp[2] / 16));
      group.userData.basePos = group.position.clone();
      parentEntry.group.add(group);
    } else {
      root.add(group);
    }
  }

  scene.add(root);
}

function applyAnimationAt(model, t) {
  const anim = model?.animations?.[0];
  if (!anim || !Array.isArray(anim.keyframes) || anim.keyframes.length === 0) return;
  const duration = Number(anim.duration) || 2.0;
  const time = anim.loop !== false ? t % duration : Math.min(t, duration);
  const byBone = new Map();
  for (const kf of anim.keyframes) {
    if (!byBone.has(kf.bone)) byBone.set(kf.bone, []);
    byBone.get(kf.bone).push(kf);
  }
  for (const [boneName, frames] of byBone.entries()) {
    const group = boneGroups.get(boneName);
    if (!group) continue;
    frames.sort((a, b) => a.time - b.time);
    let prev = frames[0], next = frames[frames.length - 1];
    for (let i = 0; i < frames.length - 1; i += 1) {
      if (time >= frames[i].time && time <= frames[i + 1].time) {
        prev = frames[i]; next = frames[i + 1]; break;
      }
    }
    const span = next.time - prev.time || 1;
    const f = Math.max(0, Math.min(1, (time - prev.time) / span));
    const lerp = (a, b) => (a || 0) + ((b || 0) - (a || 0)) * f;
    group.rotation.set(
      group.userData.baseRot.x + THREE.MathUtils.degToRad(lerp(prev.rotation?.[0], next.rotation?.[0])),
      group.userData.baseRot.y + THREE.MathUtils.degToRad(lerp(prev.rotation?.[1], next.rotation?.[1])),
      group.userData.baseRot.z + THREE.MathUtils.degToRad(lerp(prev.rotation?.[2], next.rotation?.[2]))
    );
    group.position.set(
      group.userData.basePos.x + lerp(prev.position?.[0], next.position?.[0]) / 16,
      group.userData.basePos.y + lerp(prev.position?.[1], next.position?.[1]) / 16,
      group.userData.basePos.z + lerp(prev.position?.[2], next.position?.[2]) / 16
    );
  }
}

async function renderModelEditor(root, app) {
  disposeScene();
  clear(root);
  const project = app.getActiveProject();
  if (!project) {
    root.appendChild(el('div', { className: 'empty-state', text: 'Select or create a project first.' }));
    return;
  }

  try {
    const [mRes, tRes] = await Promise.all([api.listModels(project.id), api.listCanvases(project.id)]);
    modelsList = mRes.models || [];
    texturesList = tRes.canvases || [];
    if (modelsList.length > 0 && (!activeModel || !modelsList.some((m) => m.id === activeModel.id))) {
      activeModel = modelsList[0];
      selectedBoneIdx = 0;
      selectedCubeIdx = 0;
    } else if (modelsList.length === 0) {
      activeModel = null;
    }
  } catch (err) {
    root.appendChild(el('div', { className: 'notice-bar notice-err', text: err.message }));
    return;
  }

  const openNewModelModal = () => {
    const nameInp = el('input', { type: 'text', className: 'text-input', placeholder: project.edition === 'bedrock' ? 'e.g. obsidian_golem' : 'e.g. crystal_lantern' });
    openModal({
      title: `Create ${project.edition === 'bedrock' ? 'Bedrock Entity Geometry' : 'Java Block Model'}`,
      content: el('div', { className: 'form-field' }, [
        el('label', { className: 'field-label', text: 'Model name' }),
        nameInp
      ]),
      actions: [
        { label: 'Cancel' },
        {
          label: 'Create Model',
          primary: true,
          autoClose: false,
          onClick: async (close) => {
            try {
              const res = await api.createModel(project.id, { name: nameInp.value.trim() || undefined });
              activeModel = res.model;
              selectedBoneIdx = 0;
              selectedCubeIdx = 0;
              toast(`Created model "${res.model.name}".`, 'success');
              close();
              renderModelEditor(root, app);
            } catch (err) { toast(err.message, 'error'); return true; }
          }
        }
      ]
    });
  };

  const openImportModal = () => {
    const jsonInp = el('textarea', { className: 'textarea-input mono', style: 'min-height:200px;', placeholder: 'Paste Bedrock minecraft:geometry or Java model JSON...' });
    openModal({
      title: 'Import Minecraft model JSON',
      content: el('div', { className: 'form-field' }, [
        el('label', { className: 'field-label', text: `Expected format: ${project.edition === 'bedrock' ? 'Bedrock entity geometry (minecraft:geometry)' : 'Java model (elements)'}` }),
        jsonInp
      ]),
      actions: [
        { label: 'Cancel' },
        {
          label: 'Import',
          primary: true,
          autoClose: false,
          onClick: async (close) => {
            try {
              const res = await api.importModel(project.id, { json: jsonInp.value });
              activeModel = res.model;
              toast('Model imported.', 'success');
              close();
              renderModelEditor(root, app);
            } catch (err) { toast(err.message, 'error'); return true; }
          }
        }
      ]
    });
  };

  root.appendChild(el('div', { className: 'page-header' }, [
    el('div', null, [
      el('h1', { className: 'page-title', text: '3D Model Studio' }),
      el('p', { className: 'page-subtitle', text: project.edition === 'bedrock'
        ? 'Bedrock entity geometry (.geo.json) with bone hierarchy, pivots, UVs, and animation timeline.'
        : 'Java block/item models (elements JSON) with texture assignment and live Three.js preview.' })
    ]),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;' }, [
      el('button', { type: 'button', className: 'btn', text: 'Import JSON', onClick: openImportModal }),
      el('button', { type: 'button', className: 'btn btn-primary', text: 'New Model', onClick: openNewModelModal })
    ])
  ]));

  if (!activeModel) {
    root.appendChild(el('div', { className: 'empty-state' }, [
      el('h2', { className: 'section-title', text: 'No 3D models yet' }),
      el('p', { text: 'Create a model or import compatible Minecraft model JSON for this edition.' }),
      el('button', { type: 'button', className: 'btn btn-primary', text: 'Create Model', onClick: openNewModelModal })
    ]));
    return;
  }

  const modelSel = el('select', { className: 'select-input', style: 'max-width:240px;' }, modelsList.map((m) => el('option', {
    value: m.id,
    selected: m.id === activeModel.id,
    text: `${m.name} (${m.format === 'bedrock_geometry' ? 'Bedrock' : 'Java'})`
  })));
  modelSel.addEventListener('change', () => {
    activeModel = modelsList.find((m) => m.id === modelSel.value) || activeModel;
    selectedBoneIdx = 0;
    selectedCubeIdx = 0;
    renderModelEditor(root, app);
  });

  const texSel = el('select', { className: 'select-input', style: 'max-width:200px;' }, [
    el('option', { value: '', text: 'Default shaded material' }),
    ...texturesList.map((t) => el('option', { value: t.id, selected: activeModel.textureId === t.id, text: `Texture: ${t.name}` }))
  ]);

  root.appendChild(el('div', { className: 'toolbar' }, [
    modelSel,
    texSel,
    el('button', { type: 'button', className: 'btn btn-sm', text: wireframe ? 'Solid' : 'Wireframe', onClick: () => { wireframe = !wireframe; rebuild(); } }),
    el('button', { type: 'button', className: 'btn btn-sm', text: 'Save Model', onClick: async () => {
      try {
        await api.updateModel(project.id, activeModel.id, activeModel);
        toast('Model saved.', 'success');
      } catch (err) { toast(err.message, 'error'); }
    } }),
    el('button', { type: 'button', className: 'btn btn-sm btn-primary', text: 'Export to Project', onClick: async () => {
      try {
        await api.updateModel(project.id, activeModel.id, activeModel);
        const res = await api.exportModel(project.id, activeModel.id, null);
        toast(`Exported "${res.file.path}".`, 'success');
        await app.refreshProjects(project.id);
      } catch (err) { toast(err.message, 'error'); }
    } }),
    el('button', { type: 'button', className: 'btn btn-sm', text: 'Download JSON', onClick: async () => {
      const res = await api.exportModel(project.id, activeModel.id, null);
      triggerBlobDownload(new Blob([JSON.stringify(res.json, null, 2)], { type: 'application/json' }), `${activeModel.name}.json`);
    } })
  ]));

  const layout = el('div', { className: 'model-workspace' });
  const outliner = el('div', { className: 'panel' });
  const centerCol = el('div', { style: 'min-width:0;' });
  const viewport = el('div', { className: 'model-viewport' });
  const inspector = el('div', { className: 'panel' });
  centerCol.appendChild(viewport);
  layout.appendChild(outliner);
  layout.appendChild(centerCol);
  layout.appendChild(inspector);
  root.appendChild(layout);

  // Initialize Three.js WebGL scene
  const width = viewport.clientWidth || 640;
  const height = viewport.clientHeight || 480;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d121a);
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
  camera.position.set(2.8, 2.2, 3.2);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  viewport.appendChild(renderer.domElement);
  rendererRef = renderer;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.85, 0);
  controls.enableDamping = true;
  controls.update();

  scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
  dirLight.position.set(4, 6, 4);
  scene.add(dirLight);
  scene.add(new THREE.GridHelper(6, 12, 0x334155, 0x1e293b));

  let loadedTexture = null;
  function loadAssignedTexture() {
    if (!activeModel.textureId) { loadedTexture = null; rebuild(); return; }
    const texDoc = texturesList.find((t) => t.id === activeModel.textureId);
    if (!texDoc?.preview_png_base64) { loadedTexture = null; rebuild(); return; }
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      loadedTexture = tex;
      rebuild();
    };
    img.src = `data:image/png;base64,${texDoc.preview_png_base64}`;
  }

  texSel.addEventListener('change', () => {
    activeModel.textureId = texSel.value || null;
    loadAssignedTexture();
  });

  function rebuild() {
    buildModelMesh(activeModel, scene, loadedTexture);
  }

  // Animation loop
  let lastTs = performance.now();
  function animate(now) {
    animFrameId = requestAnimationFrame(animate);
    const dt = (now - lastTs) / 1000;
    lastTs = now;
    if (animPlaying) {
      animTime += dt;
      applyAnimationAt(activeModel, animTime);
      const slider = document.getElementById('model-anim-slider');
      if (slider) slider.value = String((animTime % (activeModel.animations?.[0]?.duration || 2)).toFixed(2));
    }
    controls.update();
    renderer.render(scene, camera);
  }
  animate(performance.now());
  loadAssignedTexture();

  // Timeline bar (Bedrock supports animation keyframes)
  if (activeModel.format === 'bedrock_geometry') {
    const anim = activeModel.animations?.[0] || { name: 'idle', duration: 2.0, loop: true, keyframes: [] };
    if (!activeModel.animations?.length) activeModel.animations = [anim];
    const slider = el('input', { id: 'model-anim-slider', type: 'range', min: '0', max: String(anim.duration || 2), step: '0.05', value: '0', style: 'flex:1;' });
    slider.addEventListener('input', () => {
      animTime = Number(slider.value) || 0;
      applyAnimationAt(activeModel, animTime);
    });
    const playBtn = el('button', { type: 'button', className: 'btn btn-sm btn-primary', text: 'Play' });
    playBtn.addEventListener('click', () => {
      animPlaying = !animPlaying;
      playBtn.textContent = animPlaying ? 'Pause' : 'Play';
    });
    centerCol.appendChild(el('div', { className: 'timeline-bar' }, [
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;' }, [
        el('span', { className: 'field-label', style: 'margin:0;', text: `Animation: ${anim.name} (${anim.keyframes.length} keyframes)` }),
        el('div', { style: 'display:flex;gap:8px;' }, [
          playBtn,
          el('button', { type: 'button', className: 'btn btn-sm', text: '+ Keyframe', onClick: () => {
            const bone = activeModel.bones?.[selectedBoneIdx];
            if (!bone) return;
            anim.keyframes.push({ time: Number(slider.value) || 0, bone: bone.name, rotation: [0, 15, 0], position: [0, 0, 0] });
            toast(`Added keyframe at ${slider.value}s for bone "${bone.name}".`, 'success');
            renderModelEditor(root, app);
          } })
        ])
      ]),
      el('div', { style: 'display:flex;align-items:center;gap:10px;' }, [slider])
    ]));
  } else {
    centerCol.appendChild(el('div', { className: 'notice-bar notice-warn', style: 'margin-top:12px;', text: 'Keyframed entity animations are Bedrock-only. Java block/item models do not support animation bones.' }));
  }

  // Outliner panel
  outliner.appendChild(el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;' }, [
    el('span', { className: 'field-label', style: 'margin:0;', text: 'Hierarchy / Outliner' }),
    el('button', { type: 'button', className: 'btn btn-sm', text: '+ Bone', onClick: () => {
      activeModel.bones.push({ name: `bone_${activeModel.bones.length + 1}`, parent: activeModel.bones[0]?.name || null, pivot: [0, 8, 0], rotation: [0, 0, 0], cubes: [] });
      selectedBoneIdx = activeModel.bones.length - 1;
      selectedCubeIdx = 0;
      renderModelEditor(root, app);
    } })
  ]));
  for (let bi = 0; bi < (activeModel.bones || []).length; bi += 1) {
    const b = activeModel.bones[bi];
    outliner.appendChild(el('button', {
      type: 'button',
      className: `tree-row ${bi === selectedBoneIdx ? 'is-active' : ''}`,
      onClick: () => { selectedBoneIdx = bi; selectedCubeIdx = 0; renderModelEditor(root, app); }
    }, [el('span', { className: 'mono', text: `${b.parent ? '└ ' : ''}${b.name}` })]));
    for (let ci = 0; ci < (b.cubes || []).length; ci += 1) {
      const c = b.cubes[ci];
      outliner.appendChild(el('button', {
        type: 'button',
        className: `tree-row ${bi === selectedBoneIdx && ci === selectedCubeIdx ? 'is-active' : ''}`,
        style: 'padding-left:22px;font-size:12px;',
        onClick: () => { selectedBoneIdx = bi; selectedCubeIdx = ci; renderModelEditor(root, app); }
      }, [el('span', { text: c.name || `Cube ${ci + 1}` })]));
    }
  }
  outliner.appendChild(el('div', { style: 'display:flex;gap:6px;margin-top:12px;' }, [
    el('button', { type: 'button', className: 'btn btn-sm btn-primary', text: '+ Add Cube', onClick: () => {
      const b = activeModel.bones[selectedBoneIdx];
      if (!b) return;
      b.cubes = b.cubes || [];
      b.cubes.push({ name: `cube_${b.cubes.length + 1}`, origin: [-3, 6, -3], size: [6, 6, 6], uv: [0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
      selectedCubeIdx = b.cubes.length - 1;
      rebuild();
      renderModelEditor(root, app);
    } }),
    el('button', { type: 'button', className: 'btn btn-sm btn-danger', text: 'Delete Cube', onClick: () => {
      const b = activeModel.bones[selectedBoneIdx];
      if (!b || !b.cubes?.length) return;
      b.cubes.splice(selectedCubeIdx, 1);
      selectedCubeIdx = Math.max(0, selectedCubeIdx - 1);
      rebuild();
      renderModelEditor(root, app);
    } })
  ]));

  // Inspector panel
  const bone = activeModel.bones?.[selectedBoneIdx];
  const cube = bone?.cubes?.[selectedCubeIdx];
  inspector.appendChild(el('h3', { className: 'section-title', text: 'Inspector' }));
  if (bone) {
    inspector.appendChild(el('div', { className: 'meta-line', style: 'margin-bottom:8px;', text: `Bone: ${bone.name}` }));
    inspector.appendChild(makeVec3Editor('Bone Pivot', bone.pivot, () => rebuild()));
    inspector.appendChild(makeVec3Editor('Bone Rotation (°)', bone.rotation || (bone.rotation = [0, 0, 0]), () => rebuild()));
  }
  if (cube) {
    inspector.appendChild(el('div', { style: 'border-top:1px solid var(--border-subtle);margin:12px 0;' }));
    inspector.appendChild(el('div', { className: 'meta-line', style: 'margin-bottom:8px;', text: `Cube: ${cube.name || 'cube'}` }));
    inspector.appendChild(makeVec3Editor('Origin / Position', cube.origin, () => rebuild()));
    inspector.appendChild(makeVec3Editor('Size', cube.size, () => rebuild()));
    inspector.appendChild(makeVec3Editor('Rotation (°)', cube.rotation || (cube.rotation = [0, 0, 0]), () => rebuild()));
    inspector.appendChild(makeVec3Editor('Scale', cube.scale || (cube.scale = [1, 1, 1]), () => rebuild()));
    const uvX = el('input', { type: 'number', className: 'text-input mono', value: String(cube.uv?.[0] ?? 0) });
    const uvY = el('input', { type: 'number', className: 'text-input mono', value: String(cube.uv?.[1] ?? 0) });
    uvX.addEventListener('change', () => { cube.uv = [Number(uvX.value) || 0, Number(uvY.value) || 0]; rebuild(); });
    uvY.addEventListener('change', () => { cube.uv = [Number(uvX.value) || 0, Number(uvY.value) || 0]; rebuild(); });
    inspector.appendChild(el('div', { className: 'form-field' }, [
      el('label', { className: 'field-label', text: 'UV Offset (U, V)' }),
      el('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px;' }, [uvX, uvY])
    ]));
  }
}

window.BF = window.BF || {};
window.BF.views = window.BF.views || {};
window.BF.views.models = { render: renderModelEditor };
