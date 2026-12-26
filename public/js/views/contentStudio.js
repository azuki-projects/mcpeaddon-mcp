(function () {
  'use strict';

  const { el, clear, toast } = window.BF.ui;
  const api = window.BF.api;

  const CONTENT_TOOLS = [
    { key: 'block', tool: 'create_block', label: 'Block', fields: [['hardness', 'Hardness', 'number', '2.0'], ['light_emission', 'Light (0–15)', 'number', '0']] },
    { key: 'item', tool: 'create_item', label: 'Item', fields: [['max_stack_size', 'Max stack size', 'number', '64']] },
    { key: 'entity', tool: 'create_entity', label: 'Entity / Mob', fields: [['health', 'Health', 'number', '20'], ['speed', 'Movement speed', 'number', '0.25']] },
    { key: 'weapon', tool: 'create_weapon', label: 'Weapon', fields: [['damage', 'Attack damage', 'number', '8'], ['durability', 'Durability', 'number', '1200']] },
    { key: 'armor', tool: 'create_armor', label: 'Armor', fields: [['protection', 'Protection', 'number', '6'], ['slot', 'Slot', 'text', 'slot.armor.chest']] },
    { key: 'recipe', tool: 'create_recipe', label: 'Recipe', fields: [['recipe_type', 'Type (shaped/shapeless/smelting)', 'text', 'shaped'], ['output', 'Output item ID', 'text', '']] },
    { key: 'loot_table', tool: 'create_loot_table', label: 'Loot Table', fields: [['rolls', 'Rolls', 'number', '1'], ['drop_item', 'Drop item ID', 'text', '']] },
    { key: 'function', tool: 'create_function', label: 'Function', fields: [['commands', 'Commands', 'textarea', 'say Hello from Blockforge!\n']] },
    { key: 'particle', tool: 'create_particle', label: 'Particle', fields: [['count', 'Particle count', 'number', '12'], ['lifetime', 'Lifetime (s)', 'number', '1.2']] },
    { key: 'animation', tool: 'create_animation', label: 'Animation', fields: [['clip_name', 'Clip name', 'text', 'idle'], ['duration', 'Duration (s)', 'number', '1.0']] },
    { key: 'sound_definition', tool: 'create_sound_definition', label: 'Sound Definition', fields: [['category', 'Category', 'text', 'neutral']] },
    { key: 'structure', tool: 'create_structure', label: 'Structure', fields: [] },
    { key: 'behavior', tool: 'create_behavior', label: 'Behavior Override', fields: [] },
    { key: 'resource_pack', tool: 'create_resource_pack', label: 'Resource Pack Scaffold', fields: [] },
    { key: 'behavior_pack', tool: 'create_behavior_pack', label: 'Behavior / Data Pack', fields: [] }
  ];

  let selectedKey = 'block';

  async function renderContentStudio(root, app) {
    clear(root);
    const project = app.getActiveProject();
    if (!project) {
      root.appendChild(el('div', { className: 'empty-state', text: 'Select or create a project first.' }));
      return;
    }
    const compat = app.state.meta?.compatibility || {};

    root.appendChild(el('div', { className: 'page-header' }, [
      el('div', null, [
        el('h1', { className: 'page-title', text: 'Content Studio' }),
        el('p', { className: 'page-subtitle', text: `Generate version-aware ${project.edition === 'bedrock' ? 'Bedrock' : 'Java'} (${project.version}) assets through MCP tools.` })
      ])
    ]));

    const grid = el('div', { className: 'studio-grid' });
    for (const item of CONTENT_TOOLS) {
      const info = compat[item.key] || {};
      const supported = info[project.edition] !== false;
      grid.appendChild(el('button', {
        type: 'button',
        className: `content-type-card ${selectedKey === item.key ? 'is-active' : ''}`,
        disabled: !supported,
        onClick: () => { selectedKey = item.key; renderContentStudio(root, app); }
      }, [
        el('div', { style: 'font-weight:600;color:var(--text-primary);', text: item.label }),
        el('div', { className: 'meta-line' }, [
          el('span', { className: 'mono', text: item.tool }),
          !supported ? el('span', { className: 'status-warn', text: `· Unsupported on ${project.edition}` }) : null
        ])
      ]));
    }
    root.appendChild(grid);

    const active = CONTENT_TOOLS.find((t) => t.key === selectedKey) || CONTENT_TOOLS[0];
    const info = compat[active.key] || {};
    const panel = el('div', { className: 'panel' });
    panel.appendChild(el('h2', { className: 'section-title', text: `Create ${active.label}` }));
    if (info.note) {
      panel.appendChild(el('p', { style: 'margin:0 0 14px;color:var(--text-secondary);font-size:13px;', text: info.note }));
    }

    const idInput = el('input', { type: 'text', className: 'text-input mono', placeholder: `custom_${active.key}` });
    const nameInput = el('input', { type: 'text', className: 'text-input', placeholder: `My ${active.label}` });
    const extraInputs = {};

    const formGrid = el('div', { className: 'form-grid' }, [
      !active.key.endsWith('_pack') ? el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Identifier slug' }), idInput]) : null,
      !active.key.endsWith('_pack') ? el('div', { className: 'form-field' }, [el('label', { className: 'field-label', text: 'Display name' }), nameInput]) : null
    ]);

    for (const [fieldKey, label, type, defVal] of active.fields) {
      const inp = type === 'textarea'
        ? el('textarea', { className: 'textarea-input mono', value: defVal })
        : el('input', { type, className: 'text-input', value: defVal });
      if (type === 'textarea') inp.value = defVal;
      extraInputs[fieldKey] = { inp, type };
      formGrid.appendChild(el('div', { className: `form-field ${type === 'textarea' ? 'full' : ''}` }, [
        el('label', { className: 'field-label', text: label }),
        inp
      ]));
    }
    panel.appendChild(formGrid);

    const outputBox = el('div', { style: 'margin-top:16px;' });
    const generateBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      style: 'margin-top:16px;',
      text: `Generate ${active.label}`,
      onClick: async () => {
        const args = { project_id: project.id };
        if (!active.key.endsWith('_pack')) {
          if (idInput.value.trim()) args.id = idInput.value.trim();
          if (nameInput.value.trim()) args.name = nameInput.value.trim();
        }
        for (const [k, meta] of Object.entries(extraInputs)) {
          const val = meta.inp.value;
          if (val !== '') args[k] = meta.type === 'number' ? Number(val) : val;
        }
        try {
          const res = await api.callMcpTool(active.tool, args);
          toast(res.message, 'success');
          await app.refreshProjects(project.id);
          clear(outputBox);
          outputBox.appendChild(el('div', { className: 'notice-bar notice-ok' }, [
            el('div', { text: res.message }),
            res.affected_files ? el('div', { className: 'mono', style: 'margin-top:6px;font-size:12px;', text: res.affected_files.join('\n') }) : null,
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              style: 'margin-top:8px;',
              text: 'Open in Files & Code',
              onClick: () => app.navigate('files')
            })
          ]));
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });

    panel.appendChild(generateBtn);
    panel.appendChild(outputBox);
    root.appendChild(panel);
  }

  window.BF = window.BF || {};
  window.BF.views = window.BF.views || {};
  window.BF.views.content = { render: renderContentStudio };
})();
