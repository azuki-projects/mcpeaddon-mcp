(function () {
  'use strict';

  const { el, clear, formatDate, toast, confirmAction } = window.BF.ui;
  const api = window.BF.api;

  async function renderSettings(root, app) {
    clear(root);
    const project = app.getActiveProject();
    const storage = app.state.storage || {};
    const meta = app.state.meta || {};

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Settings & Version History' }),
        el('p', { className: 'page-subtitle', text: 'Configure project metadata, edition targeting, storage status, and recoverable snapshots.' })
      ])
    ]));

    // Database status panel
    root.appendChild(el('div', { className: 'panel', style: 'margin-bottom:20px;' }, [
      el('h2', { className: 'section-title', text: 'Database Status' }),
      el('div', { className: 'meta-line', style: 'font-size:13px;color:var(--text-secondary);' }, [
        el('span', { className: storage.persistentMongo ? 'status-ok' : 'status-warn', text: storage.persistentMongo ? 'Connected to MongoDB' : 'Local Preview Store' }),
        el('span', { text: '·' }),
        el('span', { text: `Database: ${storage.database || '—'}` }),
        el('span', { text: '·' }),
        el('span', { text: 'Environment variable: DB' })
      ]),
      !storage.persistentMongo ? el('p', {
        style: 'margin:10px 0 0;font-size:13px;color:var(--text-muted);',
        text: 'Set DB in your host environment variables (e.g. Render dashboard or .env) to persist all projects, files, textures, models, and history to MongoDB. No other environment variable is required.'
      }) : null
    ]));

    if (project) {
      const nameInput = el('input', { type: 'text', className: 'text-input', value: project.name });
      const nsInput = el('input', { type: 'text', className: 'text-input mono', value: project.namespace });
      const descInput = el('textarea', { className: 'textarea-input', value: project.description || '' });
      descInput.value = project.description || '';
      const editionSelect = el('select', { className: 'select-input' }, [
        el('option', { value: 'bedrock', selected: project.edition === 'bedrock', text: 'Minecraft Bedrock Edition' }),
        el('option', { value: 'java', selected: project.edition === 'java', text: 'Minecraft Java Edition' })
      ]);
      const versionSelect = el('select', { className: 'select-input' });
      const syncVers = () => {
        clear(versionSelect);
        for (const v of (meta.editions?.[editionSelect.value]?.versions || [])) {
          versionSelect.appendChild(el('option', { value: v.id, selected: v.id === project.version, text: v.id }));
        }
      };
      editionSelect.addEventListener('change', syncVers);
      syncVers();

      root.appendChild(el('div', { className: 'panel', style: 'margin-bottom:20px;' }, [
        el('h2', { className: 'section-title', text: 'Project Configuration' }),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Project name' }), nameInput]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Namespace' }), nsInput]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Edition' }), editionSelect]),
          el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Version' }), versionSelect]),
          el('div', { className: 'form-field full' }, [el('label', { className: 'field-label', text: 'Description' }), descInput])
        ]),
        el('div', { style: 'margin-top:14px;' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Save Project Settings',
            onClick: async () => {
              try {
                await api.updateProject(project.id, {
                  name: nameInput.value.trim(),
                  namespace: nsInput.value.trim(),
                  edition: editionSelect.value,
                  version: versionSelect.value,
                  description: descInput.value.trim()
                });
                toast('Project settings saved.', 'success');
                await app.refreshProjects(project.id);
              } catch (err) { toast(err.message, 'error'); }
            }
          })
        ])
      ]));

      // Version history
      let versions = [];
      try {
        const vRes = await api.listVersions(project.id);
        versions = vRes.versions || [];
      } catch {}

      const snapInput = el('input', { type: 'text', className: 'text-input', placeholder: 'Snapshot note (e.g. Before ore rebalance)', style: 'max-width:340px;' });
      const verPanel = el('div', { className: 'panel panel-flush' }, [
        el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;' }, [
          el('h2', { className: 'section-title', style: 'margin:0;', text: `Version History (${versions.length})` }),
          el('div', { style: 'display:flex;gap:8px;align-items:center;' }, [
            snapInput,
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-primary',
              text: 'Create Snapshot',
              onClick: async () => {
                try {
                  await api.createVersion(project.id, snapInput.value.trim() || 'Manual snapshot');
                  toast('Snapshot saved.', 'success');
                  renderSettings(root, app);
                } catch (err) { toast(err.message, 'error'); }
              }
            })
          ])
        ]),
        versions.length === 0
          ? el('div', { style: 'padding:18px;color:var(--text-secondary);', text: 'No snapshots recorded yet.' })
          : el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
              el('thead', null, el('tr', null, [
                el('th', { text: 'Version' }),
                el('th', { text: 'Summary' }),
                el('th', { className: 'num', text: 'Files' }),
                el('th', { text: 'Created' }),
                el('th', { text: 'Action' })
              ])),
              el('tbody', null, versions.map((v) => el('tr', null, [
                el('td', { className: 'mono', text: `v${v.version}` }),
                el('td', { text: v.summary }),
                el('td', { className: 'num mono', text: v.fileCount }),
                el('td', { text: formatDate(v.createdAt) }),
                el('td', null, el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Restore',
                  onClick: async () => {
                    const ok = await confirmAction('Restore version?', `Restore "${project.name}" to v${v.version}? The current state will be backed up first.`, 'Restore');
                    if (!ok) return;
                    try {
                      await api.restoreVersion(project.id, v.version);
                      toast(`Restored to v${v.version}.`, 'success');
                      await app.refreshProjects(project.id);
                      renderSettings(root, app);
                    } catch (err) { toast(err.message, 'error'); }
                  }
                }))
              ])))
            ]))
      ]);
      root.appendChild(verPanel);
    }
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.settings = { render: renderSettings };
})();
