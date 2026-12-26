(function () {
  'use strict';

  const { el, clear, formatDate, toast, openModal, confirmAction } = window.BF.ui;
  const api = window.BF.api;

  let filterEdition = 'all';
  let searchQuery = '';

  function openCreateProjectWizard(app) {
    const meta = app.state.meta;
    const editions = meta?.editions || {};
    const nameInput = el('input', { type: 'text', className: 'text-input', placeholder: 'e.g. Obsidian Frontier' });
    const nsInput = el('input', { type: 'text', className: 'text-input', placeholder: 'e.g. obsidian_frontier' });
    const descInput = el('textarea', { className: 'textarea-input', placeholder: 'Describe your Minecraft add-on or pack' });
    const editionSelect = el('select', { className: 'select-input' }, [
      el('option', { value: 'bedrock', text: 'Minecraft Bedrock Edition' }),
      el('option', { value: 'java', text: 'Minecraft Java Edition' })
    ]);
    const versionSelect = el('select', { className: 'select-input' });
    const packSelect = el('select', { className: 'select-input' }, [
      el('option', { value: 'addon', text: 'Complete Add-on (BP + RP)' }),
      el('option', { value: 'behavior_pack', text: 'Behavior / Data Pack Only' }),
      el('option', { value: 'resource_pack', text: 'Resource Pack Only' })
    ]);

    function syncVersions() {
      clear(versionSelect);
      const list = editions[editionSelect.value]?.versions || [];
      for (const v of list) {
        versionSelect.appendChild(el('option', { value: v.id, text: v.id }));
      }
    }
    editionSelect.addEventListener('change', syncVersions);
    syncVersions();

    nameInput.addEventListener('input', () => {
      if (!nsInput.dataset.touched) {
        nsInput.value = nameInput.value.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
      }
    });
    nsInput.addEventListener('input', () => { nsInput.dataset.touched = '1'; });

    const form = el('div', { className: 'form-grid' }, [
      el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Project name' }), nameInput]),
      el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Edition' }), editionSelect]),
      el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Minecraft version' }), versionSelect]),
      el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Pack type' }), packSelect]),
      el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Namespace' }), nsInput]),
      el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Description' }), descInput])
    ]);

    openModal({
      title: 'Create new project',
      content: form,
      actions: [
        { label: 'Cancel' },
        {
          label: 'Create project',
          primary: true,
          autoClose: false,
          onClick: async (close) => {
            if (!nameInput.value.trim()) {
              toast('Enter a project name.', 'error');
              return true;
            }
            try {
              const res = await api.createProject({
                name: nameInput.value.trim(),
                description: descInput.value.trim(),
                edition: editionSelect.value,
                version: versionSelect.value,
                pack_type: packSelect.value,
                namespace: nsInput.value.trim() || undefined
              });
              toast(`Created "${res.project.name}".`, 'success');
              close();
              await app.refreshProjects(res.project.id);
              app.navigate('files');
            } catch (err) {
              toast(err.message, 'error');
              return true;
            }
          }
        }
      ]
    });
  }

  async function renderDashboard(root, app) {
    clear(root);
    const projects = app.state.projects || [];
    const activeId = app.state.activeProjectId;

    const header = el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Projects Dashboard' }),
        el('p', { className: 'page-subtitle', text: 'Manage Bedrock and Java mod projects with live MCP tool access.' })
      ]),
      el('button', { type: 'button', className: 'btn btn-primary', text: 'New Project', onClick: () => openCreateProjectWizard(app) })
    ]);
    root.appendChild(header);

    const bedrockCount = projects.filter((p) => p.edition === 'bedrock').length;
    const javaCount = projects.filter((p) => p.edition === 'java').length;
    const totalFiles = projects.reduce((s, p) => s + (p.file_count || 0), 0);
    const toolCount = app.state.mcpToolCount || 71;

    root.appendChild(el('div', { className: 'stat-strip' }, [
      el('div', { className: 'stat-cell' }, [el('div', { className: 'stat-label', text: 'Total Projects' }), el('div', { className: 'stat-value', text: projects.length })]),
      el('div', { className: 'stat-cell' }, [el('div', { className: 'stat-label', text: 'Bedrock / Java' }), el('div', { className: 'stat-value', text: `${bedrockCount} / ${javaCount}` })]),
      el('div', { className: 'stat-cell' }, [el('div', { className: 'stat-label', text: 'Project Files' }), el('div', { className: 'stat-value', text: totalFiles })]),
      el('div', { className: 'stat-cell' }, [el('div', { className: 'stat-label', text: 'MCP Tools' }), el('div', { className: 'stat-value', text: toolCount })])
    ]));

    if (app.state.storage && !app.state.storage.persistentMongo) {
      root.appendChild(el('div', {
        className: 'notice-bar notice-warn',
        text: 'Running on local preview storage (./data/local-store.json). Set DB in your environment to persist to MongoDB.'
      }));
    }

    const searchInput = el('input', {
      type: 'search',
      className: 'text-input search-input',
      placeholder: 'Search projects or namespaces...',
      value: searchQuery
    });

    const toolbar = el('div', { className: 'toolbar' }, [
      el('div', { className: 'segmented' }, ['all', 'bedrock', 'java'].map((ed) => el('button', {
        type: 'button',
        className: `seg-btn ${filterEdition === ed ? 'is-active' : ''}`,
        text: ed === 'all' ? 'All Editions' : ed === 'bedrock' ? 'Bedrock' : 'Java',
        onClick: () => {
          filterEdition = ed;
          renderDashboard(root, app);
        }
      }))),
      searchInput
    ]);
    root.appendChild(toolbar);

    const grid = el('div', { className: 'grid-cards' });
    root.appendChild(grid);

    function drawCards() {
      clear(grid);
      const q = searchQuery.trim().toLowerCase();
      const filtered = projects.filter((p) => {
        if (filterEdition !== 'all' && p.edition !== filterEdition) return false;
        if (q && !p.name.toLowerCase().includes(q) && !p.namespace.toLowerCase().includes(q) && !(p.description || '').toLowerCase().includes(q)) return false;
        return true;
      });
      if (filtered.length === 0) {
        grid.replaceWith(el('div', { className: 'empty-state' }, [
          el('h3', { className: 'section-title', text: 'No matching projects' }),
          el('p', { text: 'Create a new Bedrock or Java Minecraft project to start building.' }),
          el('button', { type: 'button', className: 'btn btn-primary', text: 'Create Project', onClick: () => openCreateProjectWizard(app) })
        ]));
        return;
      }
      for (const proj of filtered) {
        const card = el('div', { className: `project-card ${proj.id === activeId ? 'is-active' : ''}` }, [
          el('div', { className: 'meta-line' }, [
            el('span', { text: proj.edition === 'bedrock' ? 'Bedrock' : 'Java' }),
            el('span', { 'aria-hidden': 'true', text: '·' }),
            el('span', { className: 'mono', text: proj.version }),
            el('span', { 'aria-hidden': 'true', text: '·' }),
            el('span', { className: 'tabular-nums', text: `${proj.file_count || 0} files` })
          ]),
          el('h3', { className: 'project-card-title', text: proj.name }),
          el('p', { className: 'project-card-desc', text: proj.description || `Namespace: ${proj.namespace}` }),
          el('div', { className: 'meta-line' }, [
            el('span', { className: 'mono', text: proj.namespace }),
            el('span', { 'aria-hidden': 'true', text: '·' }),
            el('span', { text: `Updated ${formatDate(proj.updated_at)}` })
          ]),
          el('div', { className: 'card-actions' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-primary',
              text: 'Open Workspace',
              onClick: () => {
                app.setActiveProject(proj.id);
                app.navigate('files');
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'Duplicate',
              onClick: async () => {
                try {
                  const res = await api.duplicateProject(proj.id);
                  toast(`Duplicated to "${res.project.name}".`, 'success');
                  await app.refreshProjects(res.project.id);
                } catch (err) { toast(err.message, 'error'); }
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-danger',
              text: 'Delete',
              onClick: async () => {
                const ok = await confirmAction('Delete project?', `Permanently delete "${proj.name}" and all its files, textures, and models?`, 'Delete');
                if (!ok) return;
                try {
                  await api.deleteProject(proj.id);
                  toast(`Deleted "${proj.name}".`, 'success');
                  await app.refreshProjects();
                } catch (err) { toast(err.message, 'error'); }
              }
            })
          ])
        ]);
        grid.appendChild(card);
      }
    }

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      drawCards();
    });
    drawCards();
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.dashboard = { render: renderDashboard, openCreateProjectWizard };
})();
