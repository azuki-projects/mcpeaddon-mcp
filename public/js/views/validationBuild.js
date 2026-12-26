(function () {
  'use strict';

  const { el, clear, formatBytes, formatDate, toast } = window.BF.ui;
  const api = window.BF.api;

  let lastValidation = null;
  let lastBuild = null;

  async function renderValidationBuild(root, app) {
    clear(root);
    const project = app.getActiveProject();
    if (!project) {
      root.appendChild(el('div', { className: 'empty-state', text: 'Select or create a project first.' }));
      return;
    }

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Validate & Build' }),
        el('p', { className: 'page-subtitle', text: `Verify JSON, manifests, UUID uniqueness, and package ${project.name}.` })
      ]),
      el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;' }, [
        el('button', {
          type: 'button',
          className: 'btn',
          text: 'Run Validation',
          onClick: async () => {
            try {
              const res = await api.validateProject(project.id);
              lastValidation = res.validation;
              toast(res.validation.valid ? 'Project validation passed.' : `Found ${res.validation.summary.error_count} error(s).`, res.validation.valid ? 'success' : 'error');
              renderValidationBuild(root, app);
            } catch (err) { toast(err.message, 'error'); }
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Build Project',
          onClick: async () => {
            try {
              const res = await api.buildProject(project.id);
              lastBuild = res.build;
              lastValidation = {
                valid: res.build.valid,
                summary: res.build.summary,
                errors: res.build.errors,
                warnings: res.build.warnings
              };
              toast(res.build.valid ? 'Build succeeded.' : 'Build failed validation checks.', res.build.valid ? 'success' : 'error');
              renderValidationBuild(root, app);
            } catch (err) { toast(err.message, 'error'); }
          }
        })
      ])
    ]));

    // Fetch latest build & export history
    let exportsList = [];
    try {
      const [bRes, eRes] = await Promise.all([api.getBuildStatus(project.id), api.listExports(project.id)]);
      if (!lastBuild && bRes.build) lastBuild = bRes.build;
      exportsList = eRes.exports || [];
    } catch {}

    // Summary strip
    const sum = lastValidation?.summary || lastBuild?.summary;
    root.appendChild(el('div', { className: 'stat-strip' }, [
      el('div', { className: 'stat-cell' }, [
        el('div', { className: 'stat-label', text: 'Latest Build' }),
        el('div', {
          className: `stat-value ${lastBuild?.status === 'succeeded' ? 'status-ok' : lastBuild?.status === 'failed' ? 'status-err' : ''}`,
          text: lastBuild ? lastBuild.status : 'Not run'
        })
      ]),
      el('div', { className: 'stat-cell' }, [
        el('div', { className: 'stat-label', text: 'JSON Checked' }),
        el('div', { className: 'stat-value', text: sum ? sum.json_checked : '—' })
      ]),
      el('div', { className: 'stat-cell' }, [
        el('div', { className: 'stat-label', text: 'Errors' }),
        el('div', { className: `stat-value ${sum && sum.error_count > 0 ? 'status-err' : ''}`, text: sum ? sum.error_count : '—' })
      ]),
      el('div', { className: 'stat-cell' }, [
        el('div', { className: 'stat-label', text: 'Warnings' }),
        el('div', { className: `stat-value ${sum && sum.warning_count > 0 ? 'status-warn' : ''}`, text: sum ? sum.warning_count : '—' })
      ])
    ]));

    // Export options panel
    const exportPanel = el('div', { className: 'panel', style: 'margin-bottom:20px;' }, [
      el('h2', { className: 'section-title', text: 'Export Package' }),
      el('p', { style: 'margin:0 0 14px;color:var(--text-secondary);font-size:13px;', text: 'Download the full project archive. Individual files remain available anytime in Files & Code.' }),
      el('div', { style: 'display:flex;flex-wrap:wrap;gap:10px;' }, [
        el('a', { className: 'btn btn-primary', href: api.exportProjectUrl(project.id, 'zip'), style: 'text-decoration:none;', text: 'Export ZIP Archive' }),
        project.edition === 'bedrock'
          ? el('a', { className: 'btn', href: api.exportProjectUrl(project.id, 'mcaddon'), style: 'text-decoration:none;', text: 'Export .mcaddon' })
          : null,
        project.edition === 'bedrock'
          ? el('a', { className: 'btn', href: api.exportProjectUrl(project.id, 'mcpack'), style: 'text-decoration:none;', text: 'Export .mcpack' })
          : null
      ])
    ]);
    root.appendChild(exportPanel);

    // Errors & Warnings panel
    const issuesPanel = el('div', { className: 'panel panel-flush', style: 'margin-bottom:20px;' });
    issuesPanel.appendChild(el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);' }, [
      el('h2', { className: 'section-title', style: 'margin:0;', text: 'Validation Errors & Warnings' })
    ]));
    const errs = lastValidation?.errors || [];
    const warns = lastValidation?.warnings || [];
    if (!lastValidation) {
      issuesPanel.appendChild(el('div', { style: 'padding:20px;color:var(--text-secondary);', text: 'Run Validation or Build Project to inspect JSON schemas, manifests, and UUID uniqueness.' }));
    } else if (errs.length === 0 && warns.length === 0) {
      issuesPanel.appendChild(el('div', { style: 'padding:20px;', className: 'status-ok', text: 'No validation errors or warnings found.' }));
    } else {
      const wrap = el('div', { className: 'data-table-wrap' });
      wrap.appendChild(el('table', { className: 'data-table' }, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Severity' }),
          el('th', { text: 'File' }),
          el('th', { text: 'Code' }),
          el('th', { text: 'Message' }),
          el('th', { text: 'Action' })
        ])),
        el('tbody', null, [
          ...errs.map((e) => el('tr', null, [
            el('td', { className: 'status-err', text: 'Error' }),
            el('td', { className: 'mono', text: e.path || '—' }),
            el('td', { className: 'mono', text: e.code || '—' }),
            el('td', { text: e.message }),
            el('td', null, e.fixable ? el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'Auto-fix',
              onClick: async () => {
                try {
                  const res = await api.fixError(project.id, e.path, e.code);
                  toast(res.action, 'success');
                  const val = await api.validateProject(project.id);
                  lastValidation = val.validation;
                  renderValidationBuild(root, app);
                } catch (err) { toast(err.message, 'error'); }
              }
            }) : el('span', { style: 'color:var(--text-muted);font-size:12px;', text: 'Manual' }))
          ])),
          ...warns.map((w) => el('tr', null, [
            el('td', { className: 'status-warn', text: 'Warning' }),
            el('td', { className: 'mono', text: w.path || '—' }),
            el('td', { className: 'mono', text: w.code || '—' }),
            el('td', { text: w.message }),
            el('td', { style: 'color:var(--text-muted);font-size:12px;', text: 'Review' })
          ]))
        ])
      ]));
      issuesPanel.appendChild(wrap);
    }
    root.appendChild(issuesPanel);

    // Compatibility matrix
    const compat = app.state.meta?.compatibility || {};
    const compatPanel = el('div', { className: 'panel panel-flush', style: 'margin-bottom:20px;' });
    compatPanel.appendChild(el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);' }, [
      el('h2', { className: 'section-title', style: 'margin:0;', text: 'Edition Compatibility Matrix' })
    ]));
    compatPanel.appendChild(el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
      el('thead', null, el('tr', null, [
        el('th', { text: 'Feature' }),
        el('th', { text: 'Bedrock' }),
        el('th', { text: 'Java' }),
        el('th', { text: 'Notes' })
      ])),
      el('tbody', null, Object.entries(compat).map(([feature, info]) => el('tr', null, [
        el('td', { className: 'mono', text: feature }),
        el('td', { className: info.bedrock ? 'status-ok' : 'status-warn', text: info.bedrock ? 'Supported' : 'Unsupported' }),
        el('td', { className: info.java ? 'status-ok' : 'status-warn', text: info.java ? 'Supported' : 'Unsupported' }),
        el('td', { style: 'color:var(--text-secondary);', text: info.note })
      ])))
    ])));
    root.appendChild(compatPanel);

    // Export history
    const histPanel = el('div', { className: 'panel panel-flush' });
    histPanel.appendChild(el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);' }, [
      el('h2', { className: 'section-title', style: 'margin:0;', text: `Export History (${exportsList.length})` })
    ]));
    if (exportsList.length === 0) {
      histPanel.appendChild(el('div', { style: 'padding:18px;color:var(--text-secondary);', text: 'No archives exported yet.' }));
    } else {
      histPanel.appendChild(el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Filename' }),
          el('th', { text: 'Format' }),
          el('th', { className: 'num', text: 'Files' }),
          el('th', { className: 'num', text: 'Size' }),
          el('th', { text: 'Exported At' })
        ])),
        el('tbody', null, exportsList.map((ex) => el('tr', null, [
          el('td', { className: 'mono', text: ex.filename }),
          el('td', { className: 'mono', text: `.${ex.format}` }),
          el('td', { className: 'num mono', text: ex.fileCount }),
          el('td', { className: 'num mono', text: formatBytes(ex.sizeBytes) }),
          el('td', { text: formatDate(ex.createdAt) })
        ])))
      ])));
    }
    root.appendChild(histPanel);
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.build = { render: renderValidationBuild };
})();
