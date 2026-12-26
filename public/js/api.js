(function () {
  'use strict';

  async function request(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        ...(options.body && typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) {
        const err = new Error(data.message || `Request failed (${res.status})`);
        err.status = res.status;
        err.payload = data;
        throw err;
      }
      return data;
    }
    if (!res.ok) {
      throw new Error(`Request failed (${res.status})`);
    }
    return res;
  }

  const api = {
    getHealth: () => request('/api/health'),
    getMeta: () => request('/api/meta'),
    getMe: () => request('/api/auth/me'),
    saveSettings: (body) => request('/api/auth/settings', { method: 'PUT', body: JSON.stringify(body) }),

    // Projects
    listProjects: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.edition) qs.set('edition', params.edition);
      if (params.search) qs.set('search', params.search);
      const q = qs.toString();
      return request(`/api/projects${q ? `?${q}` : ''}`);
    },
    createProject: (body) => request('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
    getProject: (id) => request(`/api/projects/${encodeURIComponent(id)}`),
    updateProject: (id, body) => request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
    configureProject: (id, config) => request(`/api/projects/${encodeURIComponent(id)}/config`, { method: 'PUT', body: JSON.stringify(config) }),
    duplicateProject: (id, name) => request(`/api/projects/${encodeURIComponent(id)}/duplicate`, { method: 'POST', body: JSON.stringify({ name }) }),
    deleteProject: (id) => request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getTree: (id) => request(`/api/projects/${encodeURIComponent(id)}/tree`),
    listVersions: (id) => request(`/api/projects/${encodeURIComponent(id)}/versions`),
    createVersion: (id, summary) => request(`/api/projects/${encodeURIComponent(id)}/versions`, { method: 'POST', body: JSON.stringify({ summary }) }),
    restoreVersion: (id, version) => request(`/api/projects/${encodeURIComponent(id)}/versions/${version}/restore`, { method: 'POST' }),
    validateProject: (id) => request(`/api/projects/${encodeURIComponent(id)}/validate`, { method: 'POST' }),
    fixError: (id, file_path, error_code) => request(`/api/projects/${encodeURIComponent(id)}/fix`, { method: 'POST', body: JSON.stringify({ file_path, error_code }) }),
    buildProject: (id) => request(`/api/projects/${encodeURIComponent(id)}/build`, { method: 'POST' }),
    getBuildStatus: (id) => request(`/api/projects/${encodeURIComponent(id)}/build/status`),
    listExports: (id) => request(`/api/projects/${encodeURIComponent(id)}/exports`),
    exportProjectUrl: (id, format = 'zip') => `/api/projects/${encodeURIComponent(id)}/export?format=${encodeURIComponent(format)}`,

    // Files
    listFiles: (projectId, folder = '') => request(`/api/projects/${encodeURIComponent(projectId)}/files?folder=${encodeURIComponent(folder)}`),
    searchFiles: (projectId, q) => request(`/api/projects/${encodeURIComponent(projectId)}/files/search?q=${encodeURIComponent(q)}`),
    readFile: (projectId, path) => request(`/api/projects/${encodeURIComponent(projectId)}/files/read?path=${encodeURIComponent(path)}`),
    getFileMeta: (projectId, path) => request(`/api/projects/${encodeURIComponent(projectId)}/files/metadata?path=${encodeURIComponent(path)}`),
    downloadFileUrl: (projectId, path) => `/api/projects/${encodeURIComponent(projectId)}/files/download?path=${encodeURIComponent(path)}`,
    createFile: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/files`, { method: 'POST', body: JSON.stringify(body) }),
    updateFile: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/files`, { method: 'PUT', body: JSON.stringify(body) }),
    renameFile: (projectId, path, destination) => request(`/api/projects/${encodeURIComponent(projectId)}/files/rename`, { method: 'POST', body: JSON.stringify({ path, destination }) }),
    copyFile: (projectId, path, destination) => request(`/api/projects/${encodeURIComponent(projectId)}/files/copy`, { method: 'POST', body: JSON.stringify({ path, destination }) }),
    deleteFile: (projectId, path, folder = false) => request(`/api/projects/${encodeURIComponent(projectId)}/files?path=${encodeURIComponent(path)}&folder=${folder}`, { method: 'DELETE' }),

    // Textures / Pixel Editor
    listCanvases: (projectId) => request(`/api/projects/${encodeURIComponent(projectId)}/textures`),
    createCanvas: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures`, { method: 'POST', body: JSON.stringify(body) }),
    getCanvas: (projectId, canvasId) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}`),
    drawCanvas: (projectId, canvasId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/draw`, { method: 'POST', body: JSON.stringify(body) }),
    resizeCanvas: (projectId, canvasId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/resize`, { method: 'POST', body: JSON.stringify(body) }),
    addLayer: (projectId, canvasId, name) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/layers`, { method: 'POST', body: JSON.stringify({ name }) }),
    mergeLayers: (projectId, canvasId, layer_ids) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/layers/merge`, { method: 'POST', body: JSON.stringify({ layer_ids }) }),
    reorderLayers: (projectId, canvasId, ordered_ids) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/layers/reorder`, { method: 'POST', body: JSON.stringify({ ordered_ids }) }),
    updateLayer: (projectId, canvasId, layerId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/layers/${encodeURIComponent(layerId)}`, { method: 'PATCH', body: JSON.stringify(body) }),
    deleteLayer: (projectId, canvasId, layerId) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/layers/${encodeURIComponent(layerId)}`, { method: 'DELETE' }),
    undoCanvas: (projectId, canvasId) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/undo`, { method: 'POST' }),
    redoCanvas: (projectId, canvasId) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/redo`, { method: 'POST' }),
    importPng: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/import`, { method: 'POST', body: JSON.stringify(body) }),
    exportPng: (projectId, canvasId, save_to_path) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/${encodeURIComponent(canvasId)}/export`, { method: 'POST', body: JSON.stringify({ save_to_path }) }),
    generateTexture: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/generate`, { method: 'POST', body: JSON.stringify(body) }),
    generatePalette: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/textures/palette`, { method: 'POST', body: JSON.stringify(body) }),

    // Models
    listModels: (projectId) => request(`/api/projects/${encodeURIComponent(projectId)}/models`),
    createModel: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/models`, { method: 'POST', body: JSON.stringify(body) }),
    updateModel: (projectId, modelId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/models/${encodeURIComponent(modelId)}`, { method: 'PUT', body: JSON.stringify(body) }),
    deleteModel: (projectId, modelId) => request(`/api/projects/${encodeURIComponent(projectId)}/models/${encodeURIComponent(modelId)}`, { method: 'DELETE' }),
    importModel: (projectId, body) => request(`/api/projects/${encodeURIComponent(projectId)}/models/import`, { method: 'POST', body: JSON.stringify(body) }),
    exportModel: (projectId, modelId, save_to_path) => request(`/api/projects/${encodeURIComponent(projectId)}/models/${encodeURIComponent(modelId)}/export`, { method: 'POST', body: JSON.stringify({ save_to_path }) }),

    // MCP
    getMcpTools: () => request('/api/mcp/tools'),
    callMcpTool: (tool, args) => request('/api/mcp/call', { method: 'POST', body: JSON.stringify({ tool, arguments: args }) }),
    getMcpHistory: (projectId) => request(`/api/mcp/history${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''}`)
  };

  window.BF = window.BF || {};
  window.BF.api = api;
})();
