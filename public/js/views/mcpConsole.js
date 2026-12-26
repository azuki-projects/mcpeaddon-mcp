(function () {
  'use strict';

  const { el, clear, formatDate, highlightCodeToNode, toast } = window.BF.ui;
  const api = window.BF.api;

  let toolsCache = [];
  let categoryFilter = 'all';
  let searchFilter = '';
  let selectedToolName = 'list_projects';
  let lastResponse = null;

  function buildDefaultArgs(tool, projectId) {
    const out = {};
    const props = tool.inputSchema?.properties || {};
    const req = tool.inputSchema?.required || [];
    for (const k of req) {
      if (k === 'project_id' && projectId) out[k] = projectId;
      else if (props[k]?.type === 'integer') out[k] = props[k].default ?? 16;
      else if (props[k]?.type === 'boolean') out[k] = props[k].default ?? false;
      else if (props[k]?.type === 'array') out[k] = [];
      else if (props[k]?.type === 'object') out[k] = {};
      else out[k] = props[k]?.default ?? '';
    }
    if (!('project_id' in out) && props.project_id && projectId) {
      out.project_id = projectId;
    }
    return out;
  }

  async function renderMcpConsole(root, app) {
    clear(root);
    const project = app.getActiveProject();
    if (toolsCache.length === 0) {
      try {
        const res = await api.getMcpTools();
        toolsCache = res.tools || [];
      } catch (err) {
        root.appendChild(el('div', { className: 'notice-bar notice-err', text: err.message }));
        return;
      }
    }

    const endpointUrl = `${window.location.origin}/mcp`;
    const mcpSnippet = JSON.stringify({
      mcpServers: {
        'blockforge-studio': {
          url: endpointUrl,
          transport: 'http'
        }
      }
    }, null, 2);

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'MCP Console' }),
        el('p', { className: 'page-subtitle', text: `${toolsCache.length} focused Web MCP tools over JSON-RPC 2.0 (/mcp and /mcp/sse).` })
      ]),
      el('button', {
        type: 'button',
        className: 'btn',
        text: 'Copy MCP Config',
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(mcpSnippet);
            toast('Copied MCP client configuration.', 'success');
          } catch {
            toast('Copy failed — select from the snippet below.', 'error');
          }
        }
      })
    ]));

    const toolbar = el('div', { className: 'toolbar' }, [
      el('div', { className: 'segmented' }, ['all', 'project', 'file', 'minecraft', 'validation', 'drawing'].map((cat) => el('button', {
        type: 'button',
        className: `seg-btn ${categoryFilter === cat ? 'is-active' : ''}`,
        text: cat.charAt(0).toUpperCase() + cat.slice(1),
        onClick: () => { categoryFilter = cat; renderMcpConsole(root, app); }
      }))),
      el('input', {
        type: 'search',
        className: 'text-input search-input',
        placeholder: 'Search MCP tools...',
        value: searchFilter,
        onInput: (e) => { searchFilter = e.target.value; drawList(); }
      })
    ]);
    root.appendChild(toolbar);

    const layout = el('div', { className: 'mcp-layout' });
    const listPanel = el('div', { className: 'panel mcp-tool-list' });
    const runnerCol = el('div', { style: 'display:flex;flex-direction:column;gap:16px;min-width:0;' });
    layout.appendChild(listPanel);
    layout.appendChild(runnerCol);
    root.appendChild(layout);

    function drawList() {
      clear(listPanel);
      const q = searchFilter.trim().toLowerCase();
      const filtered = toolsCache.filter((t) => {
        if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
        if (q && !t.name.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
        return true;
      });
      for (const t of filtered) {
        listPanel.appendChild(el('button', {
          type: 'button',
          className: `mcp-tool-item ${t.name === selectedToolName ? 'is-active' : ''}`,
          onClick: () => { selectedToolName = t.name; lastResponse = null; drawList(); drawRunner(); }
        }, [
          el('div', { className: 'mcp-tool-name', text: t.name }),
          el('div', { className: 'mcp-tool-meta', text: `${t.category} · ${t.description}` })
        ]));
      }
      if (filtered.length === 0) {
        listPanel.appendChild(el('div', { style: 'color:var(--text-muted);padding:12px;', text: 'No matching tools.' }));
      }
    }

    function drawRunner() {
      clear(runnerCol);
      const tool = toolsCache.find((t) => t.name === selectedToolName) || toolsCache[0];
      if (!tool) return;
      const argsTextarea = el('textarea', { className: 'code-editor-textarea', style: 'min-height:170px;', spellcheck: 'false' });
      argsTextarea.value = JSON.stringify(buildDefaultArgs(tool, project?.id), null, 2);

      const runnerCard = el('div', { className: 'panel' }, [
        el('div', { className: 'meta-line', style: 'margin-bottom:4px;' }, [
          el('span', { text: tool.category }),
          el('span', { text: '·' }),
          el('span', { className: 'mono', text: `POST /mcp` })
        ]),
        el('h2', { className: 'section-title mono', text: tool.name }),
        el('p', { style: 'margin:0 0 12px;color:var(--text-secondary);font-size:13px;', text: tool.description }),
        el('label', { className: 'field-label', text: 'Arguments (JSON)' }),
        el('div', { className: 'code-editor-shell' }, argsTextarea),
        el('div', { style: 'display:flex;gap:10px;margin-top:12px;' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Run Tool',
            onClick: async () => {
              let parsedArgs;
              try { parsedArgs = JSON.parse(argsTextarea.value || '{}'); } catch (e) {
                toast(`Invalid JSON arguments: ${e.message}`, 'error');
                return;
              }
              try {
                const res = await api.callMcpTool(tool.name, parsedArgs);
                lastResponse = res;
                toast(res.message || 'Tool executed.', 'success');
                await app.refreshProjects(app.state.activeProjectId);
              } catch (err) {
                lastResponse = err.payload || { success: false, message: err.message };
                toast(err.message, 'error');
              }
              drawRunner();
              drawHistory();
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn',
            text: 'View Schema',
            onClick: () => {
              lastResponse = tool.inputSchema;
              drawRunner();
            }
          })
        ])
      ]);
      runnerCol.appendChild(runnerCard);

      if (lastResponse) {
        runnerCol.appendChild(el('div', { className: 'panel' }, [
          el('h3', { className: 'section-title', text: 'Structured Result' }),
          highlightCodeToNode(JSON.stringify(lastResponse, null, 2), 'json')
        ]));
      }

      runnerCol.appendChild(el('div', { className: 'panel' }, [
        el('h3', { className: 'section-title', text: 'External MCP Client Configuration' }),
        highlightCodeToNode(mcpSnippet, 'json')
      ]));
    }

    const historyPanel = el('div', { className: 'panel panel-flush', style: 'margin-top:20px;' });
    root.appendChild(historyPanel);

    async function drawHistory() {
      clear(historyPanel);
      let entries = [];
      try {
        const res = await api.getMcpHistory(project?.id);
        entries = res.history || [];
      } catch {}
      historyPanel.appendChild(el('div', { style: 'padding:14px 16px;border-bottom:1px solid var(--border-subtle);' }, [
        el('h2', { className: 'section-title', style: 'margin:0;', text: `Recent Tool-Call History (${entries.length})` })
      ]));
      if (entries.length === 0) {
        historyPanel.appendChild(el('div', { style: 'padding:18px;color:var(--text-secondary);', text: 'No MCP tool invocations logged yet.' }));
        return;
      }
      historyPanel.appendChild(el('div', { className: 'data-table-wrap' }, el('table', { className: 'data-table' }, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Tool' }),
          el('th', { text: 'Source' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Message' }),
          el('th', { className: 'num', text: 'Duration' }),
          el('th', { text: 'Time' })
        ])),
        el('tbody', null, entries.slice(0, 25).map((e) => el('tr', null, [
          el('td', { className: 'mono', text: e.toolName }),
          el('td', { text: e.source || 'mcp' }),
          el('td', { className: e.success ? 'status-ok' : 'status-err', text: e.success ? 'OK' : 'Error' }),
          el('td', { text: e.message }),
          el('td', { className: 'num mono', text: `${e.durationMs || 0} ms` }),
          el('td', { text: formatDate(e.createdAt) })
        ])))
      ])));
    }

    drawList();
    drawRunner();
    drawHistory();
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.mcp = { render: renderMcpConsole };
})();
