(function () {
  'use strict';

  const { el, clear, formatBytes, formatDate, highlightCodeToNode, toast, openModal, confirmAction } = window.BF.ui;
  const api = window.BF.api;

  let selectedPath = null;
  let editMode = false;
  let fileFilter = '';

  function openNewFileModal(projectId, isFolder, onDone) {
    const pathInput = el('input', {
      type: 'text',
      className: 'text-input mono',
      placeholder: isFolder ? 'behavior_pack/scripts' : 'behavior_pack/functions/hello.mcfunction'
    });
    const contentInput = isFolder ? null : el('textarea', {
      className: 'textarea-input mono',
      style: 'min-height:180px;',
      placeholder: 'File contents...'
    });
    openModal({
      title: isFolder ? 'New folder' : 'New file',
      content: el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field full' }, [
          el('label', { className: 'field-label', text: 'Relative path inside project' }),
          pathInput
        ]),
        contentInput ? el('div', { className: 'form-field full' }, [
          el('label', { className: 'field-label', text: 'Initial content' }),
          contentInput
        ]) : null
      ]),
      actions: [
        { label: 'Cancel' },
        {
          label: isFolder ? 'Create folder' : 'Create file',
          primary: true,
          autoClose: false,
          onClick: async (close) => {
            const p = pathInput.value.trim();
            if (!p) { toast('Enter a relative path.', 'error'); return true; }
            try {
              await api.createFile(projectId, {
                path: p,
                is_folder: isFolder,
                content: contentInput ? contentInput.value : ''
              });
              toast(`Created "${p}".`, 'success');
              if (!isFolder) selectedPath = p;
              close();
              onDone();
            } catch (err) { toast(err.message, 'error'); return true; }
          }
        }
      ]
    });
  }

  async function renderFiles(root, app) {
    clear(root);
    const project = app.getActiveProject();
    if (!project) {
      root.appendChild(el('div', { className: 'empty-state' }, [
        el('h2', { className: 'section-title', text: 'No project selected' }),
        el('p', { text: 'Create or select a project to browse and edit files.' })
      ]));
      return;
    }

    const searchInput = el('input', {
      type: 'search',
      className: 'text-input search-input',
      placeholder: 'Filter files by path...',
      value: fileFilter
    });

    const uploadInput = el('input', { type: 'file', style: 'display:none;' });
    uploadInput.addEventListener('change', async () => {
      const f = uploadInput.files?.[0];
      if (!f) return;
      const isBinary = /\.(png|jpg|jpeg|ogg|wav|mcstructure|nbt)$/i.test(f.name);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const content = isBinary
            ? String(reader.result).split(',')[1] || ''
            : String(reader.result);
          const targetPath = `uploads/${f.name}`;
          await api.createFile(project.id, {
            path: targetPath,
            content,
            encoding: isBinary ? 'base64' : 'utf8',
            overwrite: true,
            upload: true
          });
          selectedPath = targetPath;
          toast(`Uploaded "${targetPath}".`, 'success');
          renderFiles(root, app);
        } catch (err) { toast(err.message, 'error'); }
      };
      if (isBinary) reader.readAsDataURL(f);
      else reader.readAsText(f);
    });

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Files & Code' }),
        el('p', { className: 'page-subtitle', text: 'Inspect, edit, download, and manage every project file individually.' })
      ]),
      el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;' }, [
        el('button', { type: 'button', className: 'btn', text: 'New Folder', onClick: () => openNewFileModal(project.id, true, () => renderFiles(root, app)) }),
        el('button', { type: 'button', className: 'btn', text: 'Upload File', onClick: () => uploadInput.click() }),
        el('button', { type: 'button', className: 'btn btn-primary', text: 'New File', onClick: () => openNewFileModal(project.id, false, () => renderFiles(root, app)) }),
        uploadInput
      ])
    ]));

    let files = [];
    try {
      const res = await api.listFiles(project.id);
      files = res.files || [];
    } catch (err) {
      root.appendChild(el('div', { className: 'notice-bar notice-err', text: err.message }));
      return;
    }

    const fileEntries = files.filter((f) => !f.is_folder);
    if (!selectedPath || !fileEntries.find((f) => f.path === selectedPath)) {
      selectedPath = fileEntries[0]?.path || null;
    }

    const layout = el('div', { className: 'files-layout' });
    const treePanel = el('div', { className: 'panel tree-panel' });
    const viewerCol = el('div', { style: 'display:flex;flex-direction:column;gap:16px;min-width:0;' });
    layout.appendChild(treePanel);
    layout.appendChild(viewerCol);
    root.appendChild(layout);

    // Individual File-by-File Delivery Table
    const deliveryPanel = el('div', { className: 'panel panel-flush', style: 'margin-top:20px;' });
    root.appendChild(deliveryPanel);

    async function renderSelectedFile() {
      clear(viewerCol);
      if (!selectedPath) {
        viewerCol.appendChild(el('div', { className: 'empty-state', text: 'Select a file from the explorer to inspect or edit it.' }));
        return;
      }
      try {
        const res = await api.readFile(project.id, selectedPath);
        const f = res.file;
        const headerCard = el('div', { className: 'panel' });
        headerCard.appendChild(el('div', { style: 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;' }, [
          el('div', { style: 'min-width:0;' }, [
            el('div', { className: 'mono', style: 'font-size:14px;font-weight:600;word-break:break-all;', text: f.path }),
            el('div', { className: 'meta-line', style: 'margin-top:4px;' }, [
              el('span', { text: f.file_type }),
              el('span', { text: '·' }),
              el('span', { className: 'tabular-nums', text: formatBytes(f.size) }),
              el('span', { text: '·' }),
              el('span', { className: 'tabular-nums', text: `v${f.version}` }),
              el('span', { text: '·' }),
              el('span', { text: formatDate(f.updated_at) })
            ])
          ]),
          el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;' }, [
            !f.is_binary ? el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: editMode ? 'Preview' : 'Edit',
              onClick: () => { editMode = !editMode; renderSelectedFile(); }
            }) : null,
            el('a', {
              className: 'btn btn-sm',
              href: api.downloadFileUrl(project.id, f.path),
              download: f.name,
              style: 'text-decoration:none;',
              text: 'Download'
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'Rename',
              onClick: () => {
                const inp = el('input', { type: 'text', className: 'text-input mono', value: f.path });
                openModal({
                  title: 'Rename or move file',
                  content: el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'New relative path' }), inp]),
                  actions: [
                    { label: 'Cancel' },
                    {
                      label: 'Move / Rename',
                      primary: true,
                      autoClose: false,
                      onClick: async (close) => {
                        try {
                          const r = await api.renameFile(project.id, f.path, inp.value.trim());
                          selectedPath = r.file.path;
                          toast('File renamed.', 'success');
                          close();
                          renderFiles(root, app);
                        } catch (err) { toast(err.message, 'error'); return true; }
                      }
                    }
                  ]
                });
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-danger',
              text: 'Delete',
              onClick: async () => {
                const ok = await confirmAction('Delete file?', `Delete "${f.path}"? A backup copy is kept in history.`, 'Delete');
                if (!ok) return;
                try {
                  await api.deleteFile(project.id, f.path);
                  toast(`Deleted "${f.path}".`, 'success');
                  selectedPath = null;
                  renderFiles(root, app);
                } catch (err) { toast(err.message, 'error'); }
              }
            })
          ])
        ]));

        if (f.file_type === 'image' && f.encoding === 'base64') {
          headerCard.appendChild(el('div', {
            style: 'display:flex;align-items:center;justify-content:center;padding:24px;background:#080b10;border:1px solid var(--border-subtle);border-radius:var(--radius-sm);'
          }, [
            el('img', {
              src: `data:${f.mime_type};base64,${f.content}`,
              alt: f.path,
              style: 'max-width:100%;max-height:360px;min-width:128px;image-rendering:pixelated;'
            })
          ]));
        } else if (f.is_binary) {
          headerCard.appendChild(el('div', { className: 'empty-state', text: `Binary asset (${formatBytes(f.size)}). Use Download to inspect locally.` }));
        } else if (editMode) {
          const textarea = el('textarea', { className: 'code-editor-textarea', spellcheck: 'false' });
          textarea.value = f.content || '';
          const statusLine = el('div', { className: 'meta-line', style: 'margin-top:10px;', text: 'Changes automatically back up the previous version.' });
          const saveBtn = el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: 'Save Changes',
            onClick: async () => {
              if (f.file_type === 'json') {
                try { JSON.parse(textarea.value); } catch (e) {
                  statusLine.textContent = `JSON warning: ${e.message}`;
                  statusLine.className = 'status-warn';
                }
              }
              try {
                await api.updateFile(project.id, { path: f.path, content: textarea.value });
                toast(`Saved "${f.path}".`, 'success');
                editMode = false;
                renderFiles(root, app);
              } catch (err) { toast(err.message, 'error'); }
            }
          });
          headerCard.appendChild(el('div', { className: 'code-editor-shell' }, textarea));
          headerCard.appendChild(el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;' }, [
            statusLine,
            el('div', { style: 'display:flex;gap:8px;' }, [
              el('button', { type: 'button', className: 'btn btn-sm', text: 'Cancel', onClick: () => { editMode = false; renderSelectedFile(); } }),
              saveBtn
            ])
          ]));
        } else {
          headerCard.appendChild(highlightCodeToNode(f.content || '', f.file_type));
        }

        viewerCol.appendChild(headerCard);
      } catch (err) {
        viewerCol.appendChild(el('div', { className: 'notice-bar notice-err', text: err.message }));
      }
    }

    function drawTreeAndTable() {
      clear(treePanel);
      clear(deliveryPanel);
      treePanel.appendChild(el('div', { style: 'margin-bottom:10px;' }, searchInput));

      const q = fileFilter.trim().toLowerCase();
      const visible = files.filter((f) => !q || f.path.toLowerCase().includes(q));
      if (visible.length === 0) {
        treePanel.appendChild(el('div', { style: 'color:var(--text-muted);font-size:13px;padding:10px 0;', text: 'No files match this filter.' }));
      } else {
        for (const f of visible) {
          treePanel.appendChild(el('button', {
            type: 'button',
            className: `tree-row ${!f.is_folder && f.path === selectedPath ? 'is-active' : ''}`,
            onClick: () => {
              if (f.is_folder) return;
              selectedPath = f.path;
              editMode = false;
              drawTreeAndTable();
              renderSelectedFile();
            }
          }, [
            el('span', { className: 'tree-row-label mono', text: f.is_folder ? `${f.path}/` : f.path }),
            !f.is_folder ? el('span', { style: 'font-size:11px;color:var(--text-muted);flex-shrink:0;', text: formatBytes(f.size) }) : null
          ]));
        }
      }

      const tableFiles = visible.filter((f) => !f.is_folder);
      deliveryPanel.appendChild(el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;justify-content:space-between;gap:12px;' }, [
        el('h2', { className: 'section-title', style: 'margin:0;', text: `File-by-File Delivery (${tableFiles.length})` }),
        el('a', {
          className: 'btn btn-sm',
          href: api.exportProjectUrl(project.id, 'zip'),
          style: 'text-decoration:none;',
          text: 'Download All (ZIP)'
        })
      ]));
      const wrap = el('div', { className: 'data-table-wrap' });
      const table = el('table', { className: 'data-table' }, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Relative Path' }),
          el('th', { text: 'Name' }),
          el('th', { text: 'Ext' }),
          el('th', { text: 'Type' }),
          el('th', { className: 'num', text: 'Size' }),
          el('th', { className: 'num', text: 'Version' }),
          el('th', { text: 'Actions' })
        ])),
        el('tbody', null, tableFiles.map((f) => el('tr', null, [
          el('td', { className: 'mono', text: f.path }),
          el('td', { text: f.name }),
          el('td', { className: 'mono', text: f.extension || '—' }),
          el('td', { text: f.file_type }),
          el('td', { className: 'num mono', text: formatBytes(f.size) }),
          el('td', { className: 'num mono', text: `v${f.version}` }),
          el('td', null, el('div', { style: 'display:flex;gap:6px;' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              text: 'View',
              onClick: () => {
                selectedPath = f.path;
                editMode = false;
                drawTreeAndTable();
                renderSelectedFile();
              }
            }),
            el('a', {
              className: 'btn btn-sm',
              href: api.downloadFileUrl(project.id, f.path),
              download: f.name,
              style: 'text-decoration:none;',
              text: 'Download'
            })
          ]))
        ])))
      ]);
      wrap.appendChild(table);
      deliveryPanel.appendChild(wrap);
    }

    searchInput.addEventListener('input', () => {
      fileFilter = searchInput.value;
      drawTreeAndTable();
    });

    drawTreeAndTable();
    await renderSelectedFile();
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.files = { render: renderFiles };
})();
