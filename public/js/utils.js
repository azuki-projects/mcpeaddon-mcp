(function () {
  'use strict';

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, val] of Object.entries(attrs)) {
        if (val === undefined || val === null || val === false) continue;
        if (key === 'className') node.className = val;
        else if (key === 'text') node.textContent = String(val);
        else if (key.startsWith('on') && typeof val === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'hidden') {
          node[key] = Boolean(val);
        } else if (key === 'value') {
          node.value = String(val);
        } else {
          node.setAttribute(key, String(val));
        }
      }
    }
    if (children !== undefined && children !== null) {
      const list = Array.isArray(children) ? children : [children];
      for (const child of list) {
        if (child === undefined || child === null || child === false) continue;
        if (child instanceof Node) node.appendChild(child);
        else node.appendChild(document.createTextNode(String(child)));
      }
    }
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function highlightCodeToNode(content, fileType) {
    const pre = document.createElement('pre');
    pre.className = 'code-preview';
    const safe = escapeHtml(content || '');
    if (fileType === 'json') {
      const html = safe.replace(
        /(&quot;(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\&])*?&quot;(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
        (match) => {
          let cls = 'tok-num';
          if (match.startsWith('&quot;')) {
            cls = match.endsWith(':') ? 'tok-key' : 'tok-str';
          } else if (match === 'true' || match === 'false' || match === 'null') {
            cls = 'tok-bool';
          }
          return `<span class="${cls}">${match}</span>`;
        }
      );
      pre.innerHTML = html;
      return pre;
    }
    if (fileType === 'mcfunction' || fileType === 'lang') {
      const lines = safe.split('\n').map((line) => {
        if (/^\s*#/.test(line)) return `<span class="tok-comment">${line}</span>`;
        return line;
      });
      pre.innerHTML = lines.join('\n');
      return pre;
    }
    pre.textContent = content || '';
    return pre;
  }

  function toast(message, type = 'info') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const node = el('div', { className: `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`, text: message });
    root.appendChild(node);
    setTimeout(() => node.remove(), 3600);
  }

  function openModal({ title, content, actions = [] }) {
    const root = document.getElementById('modal-root');
    clear(root);
    const close = () => {
      root.hidden = true;
      clear(root);
    };
    const card = el('div', { className: 'modal-card', role: 'dialog', 'aria-modal': 'true' }, [
      el('div', { className: 'modal-header' }, [
        el('h2', { className: 'modal-title', text: title }),
        el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Close modal', onClick: close, text: '×' })
      ]),
      el('div', { className: 'modal-body' }, content),
      actions.length > 0
        ? el('div', { className: 'modal-footer' }, actions.map((a) => el('button', {
            type: 'button',
            className: `btn ${a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : ''}`,
            text: a.label,
            onClick: async () => {
              const keepOpen = a.onClick ? await a.onClick(close) : false;
              if (!keepOpen && a.autoClose !== false) close();
            }
          })))
        : null
    ]);
    root.appendChild(card);
    root.hidden = false;
    root.onclick = (e) => {
      if (e.target === root) close();
    };
    return { close };
  }

  function confirmAction(title, message, confirmLabel = 'Confirm') {
    return new Promise((resolve) => {
      openModal({
        title,
        content: el('p', { style: 'margin:0;color:var(--text-secondary);', text: message }),
        actions: [
          { label: 'Cancel', onClick: () => { resolve(false); } },
          { label: confirmLabel, danger: true, onClick: () => { resolve(true); } }
        ]
      });
    });
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.BF = window.BF || {};
  window.BF.ui = { el, clear, escapeHtml, formatBytes, formatDate, highlightCodeToNode, toast, openModal, confirmAction, triggerBlobDownload };
})();
