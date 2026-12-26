(function () {
  'use strict';

  const { clear, toast } = window.BF.ui;
  const api = window.BF.api;

  const state = {
    meta: null,
    storage: null,
    projects: [],
    activeProjectId: null,
    route: 'dashboard',
    mcpToolCount: 71
  };

  function getActiveProject() {
    return state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0] || null;
  }

  function setActiveProject(projectId) {
    state.activeProjectId = projectId;
    try { localStorage.setItem('bf_active_project', projectId || ''); } catch {}
    syncProjectSelect();
    syncHeader();
  }

  function syncProjectSelect() {
    const sel = document.getElementById('active-project-select');
    if (!sel) return;
    clear(sel);
    if (state.projects.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No projects yet';
      sel.appendChild(opt);
      return;
    }
    for (const p of state.projects) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.edition === 'bedrock' ? 'BE' : 'JE'} ${p.version})`;
      if (p.id === state.activeProjectId) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function syncHeader() {
    const labels = {
      dashboard: 'Dashboard',
      files: 'Files & Code',
      content: 'Content Studio',
      pixels: 'Pixel Editor',
      models: '3D Model Studio',
      build: 'Validate & Build',
      mcp: 'MCP Console',
      settings: 'Settings & History'
    };
    const bc = document.getElementById('topbar-breadcrumb');
    const proj = getActiveProject();
    if (bc) {
      bc.textContent = proj && state.route !== 'dashboard'
        ? `${proj.name} / ${labels[state.route] || state.route}`
        : `Projects / ${labels[state.route] || state.route}`;
    }
    const primaryBtn = document.getElementById('topbar-primary-btn');
    if (primaryBtn) {
      if (proj && state.route !== 'dashboard') {
        primaryBtn.textContent = 'Export ZIP';
        primaryBtn.onclick = () => { window.location.href = api.exportProjectUrl(proj.id, 'zip'); };
      } else {
        primaryBtn.textContent = 'New Project';
        primaryBtn.onclick = () => window.BF.views.dashboard.openCreateProjectWizard(app);
      }
    }
    document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.nav === state.route);
    });
  }

  async function refreshProjects(preferId) {
    try {
      const res = await api.listProjects();
      state.projects = res.projects || [];
      if (preferId && state.projects.some((p) => p.id === preferId)) {
        state.activeProjectId = preferId;
      } else if (!state.projects.some((p) => p.id === state.activeProjectId)) {
        state.activeProjectId = state.projects[0]?.id || null;
      }
      syncProjectSelect();
      syncHeader();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar')?.classList.remove('is-open');
    document.getElementById('sidebar-backdrop')?.classList.remove('is-open');
  }

  async function navigate(route) {
    if (!window.BF.views[route]) route = 'dashboard';
    state.route = route;
    window.location.hash = route;
    closeMobileSidebar();
    syncHeader();
    const root = document.getElementById('workspace-root');
    if (!root) return;
    try {
      await window.BF.views[route].render(root, app);
    } catch (err) {
      clear(root);
      const box = document.createElement('div');
      box.className = 'notice-bar notice-err';
      box.textContent = err.message || 'Failed to render view.';
      root.appendChild(box);
    }
  }

  const app = { state, getActiveProject, setActiveProject, refreshProjects, navigate };

  async function boot() {
    // Wire sidebar nav
    document.querySelectorAll('[data-nav]').forEach((node) => {
      node.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(node.dataset.nav);
      });
    });

    document.getElementById('active-project-select')?.addEventListener('change', (e) => {
      setActiveProject(e.target.value);
      navigate(state.route);
    });

    document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
      document.getElementById('sidebar')?.classList.add('is-open');
      document.getElementById('sidebar-backdrop')?.classList.add('is-open');
    });
    document.getElementById('sidebar-close-btn')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

    try {
      const [metaRes, healthRes, toolsRes] = await Promise.all([
        api.getMeta(),
        api.getHealth(),
        api.getMcpTools()
      ]);
      state.meta = metaRes;
      state.storage = healthRes.storage;
      state.mcpToolCount = toolsRes.count || 71;

      const storageText = document.getElementById('storage-mode-text');
      if (storageText) {
        storageText.textContent = state.storage?.persistentMongo ? 'MongoDB connected' : 'Local store (no URI)';
      }
    } catch (err) {
      toast(`Startup error: ${err.message}`, 'error');
    }

    let savedId = null;
    try { savedId = localStorage.getItem('bf_active_project'); } catch {}
    await refreshProjects(savedId);

    const initialHash = window.location.hash.replace(/^#/, '');
    const startRoute = window.BF.views[initialHash] ? initialHash : 'dashboard';
    await navigate(startRoute);
  }

  window.addEventListener('hashchange', () => {
    const h = window.location.hash.replace(/^#/, '');
    if (h && h !== state.route && window.BF.views[h]) {
      navigate(h);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
