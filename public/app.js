const state = {
  inventory: null,
  tab: 'plugins',
  search: '',
  statusFilter: 'all',
  categoryFilter: 'all',
  sortBy: 'name',
  busy: false,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, undoAction = null) {
  const container = $('#toast-container');
  while (container.children.length >= 2) {
    container.firstElementChild.remove();
  }
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${escapeHtml(message)}</span>`;

  if (undoAction) {
    const undoBtn = document.createElement('button');
    undoBtn.className = 'link-btn';
    undoBtn.textContent = 'Undo';
    undoBtn.addEventListener('click', () => {
      toast.remove();
      undoAction();
    });
    toast.appendChild(undoBtn);
  }

  container.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
}

async function fetchInventory() {
  const res = await fetch('/api/inventory');
  if (!res.ok) throw new Error('Failed to load inventory');
  state.inventory = await res.json();
  renderAll();
}

async function togglePlugin(dir, enabled, silent = false) {
  if (state.busy) return;
  const plugin = state.inventory.plugins.find((p) => p.dir === dir);
  if (!plugin || plugin.isBuiltin) return;

  const previous = plugin.enabled;
  state.busy = true;
  try {
    const res = await fetch('/api/plugins/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir, enabled }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Toggle failed');
    }
    state.inventory = await res.json();
    renderAll();
    if (!silent) {
      showToast(
        `${plugin.displayName} ${enabled ? 'enabled' : 'disabled'}`,
        () => togglePlugin(dir, previous, true)
      );
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
    renderAll();
  } finally {
    state.busy = false;
  }
}

async function applyBatch(changes, label) {
  if (state.busy || !changes.length) return;
  const prevMap = new Map(state.inventory.plugins.map((p) => [p.dir, p.enabled]));
  const undoChanges = changes.map((c) => ({ dir: c.dir, enabled: prevMap.get(c.dir) }));

  state.busy = true;
  try {
    const res = await fetch('/api/plugins/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes }),
    });
    if (!res.ok) throw new Error('Batch update failed');
    state.inventory = await res.json();
    renderAll();
    showToast(`Applied "${label}" (${changes.length} plugins updated)`, () => {
      applyBatch(undoChanges, 'Undo ' + label);
    });
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.busy = false;
  }
}

function applyPreset(presetKey) {
  if (!state.inventory) return;
  const toggleable = state.inventory.plugins.filter((p) => !p.isBuiltin);

  const presets = {
    'all-on': {
      label: 'Enable All',
      match: () => true,
    },
    'all-off': {
      label: 'Disable All',
      match: () => false,
    },
    dev: {
      label: 'Dev & Productivity',
      match: (p) => ['Developer Tools', 'Productivity', 'Google Workspace'].includes(p.category),
    },
    workspace: {
      label: 'Google Workspace',
      match: (p) => p.category === 'Google Workspace',
    },
    science: {
      label: 'Science Suite',
      match: (p) => p.category === 'Science & Research',
    },
    minimal: {
      label: 'Minimal Core',
      match: (p) => ['context7', 'gemini-api', 'google-developer-knowledge'].includes(p.dir),
    },
  };

  const preset = presets[presetKey];
  if (!preset) return;

  const changes = toggleable
    .map((p) => ({ dir: p.dir, enabled: preset.match(p) }))
    .filter((c) => {
      const curr = toggleable.find((p) => p.dir === c.dir);
      return curr && curr.enabled !== c.enabled;
    });

  if (!changes.length) {
    showToast(`Already matches "${preset.label}"`);
    return;
  }
  applyBatch(changes, preset.label);
}

function renderStats() {
  const { stats, configPath, hasBackup, rules } = state.inventory;
  $('#config-path-label').textContent = configPath;

  const pluginPct = stats.totalPlugins ? Math.round((stats.enabledPlugins / stats.totalPlugins) * 100) : 0;
  const skillPct = stats.totalPluginSkills ? Math.round((stats.enabledPluginSkills / stats.totalPluginSkills) * 100) : 0;

  $('#stat-enabled-plugins').textContent = stats.enabledPlugins;
  $('#stat-total-plugins').textContent = `/ ${stats.totalPlugins}`;
  $('#stat-plugins-pct').textContent = `${pluginPct}%`;
  $('#stat-plugins-bar').style.width = `${pluginPct}%`;

  $('#stat-enabled-skills').textContent = stats.enabledPluginSkills;
  $('#stat-total-skills').textContent = `/ ${stats.totalPluginSkills}`;
  $('#stat-skills-pct').textContent = `${skillPct}%`;
  $('#stat-skills-bar').style.width = `${skillPct}%`;

  $('#stat-builtin-skills').textContent = stats.builtinSkillsCount;
  $('#stat-all-active-total').textContent = `${stats.activeSkillsAll} total active skills`;

  $('#stat-mcp-count').textContent = stats.mcpCount;
  $('#stat-rules-count').textContent = `${rules.length} global rule${rules.length === 1 ? '' : 's'}`;

  const toggleablePlugins = state.inventory.plugins.filter((p) => !p.isBuiltin);
  const builtinPlugins = state.inventory.plugins.filter((p) => p.isBuiltin);

  $('#tab-count-plugins').textContent = toggleablePlugins.length;
  $('#tab-count-skills').textContent = stats.totalSkillsAll;
  $('#tab-count-builtin').textContent = stats.builtinSkillsCount + builtinPlugins.length;
  $('#tab-count-rules').textContent = rules.length;

  $('#preset-all-on').classList.toggle('is-active', stats.totalPlugins > 0 && stats.enabledPlugins === stats.totalPlugins);
  $('#preset-all-off').classList.toggle('is-active', stats.totalPlugins > 0 && stats.enabledPlugins === 0);

  const restoreBtn = $('#restore-backup-btn');
  if (hasBackup) {
    restoreBtn.classList.remove('hidden');
  } else {
    restoreBtn.classList.add('hidden');
  }
}

function renderCategoryFilters() {
  const container = $('#category-filters');
  if (state.tab === 'builtin' || state.tab === 'rules') {
    $('#filters-row').classList.add('hidden');
    return;
  }
  $('#filters-row').classList.remove('hidden');

  const categories = ['all', ...new Set(state.inventory.plugins.filter((p) => !p.isBuiltin).map((p) => p.category))];
  container.innerHTML = categories
    .map(
      (cat) => `
      <button class="pill ${state.categoryFilter === cat ? 'active' : ''}" data-category="${escapeHtml(cat)}">
        ${cat === 'all' ? 'All Categories' : escapeHtml(cat)}
      </button>`
    )
    .join('');

  container.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.categoryFilter = btn.dataset.category;
      renderCategoryFilters();
      renderContent();
    });
  });
}

function matchesSearch(haystack) {
  if (!state.search) return true;
  return haystack.toLowerCase().includes(state.search.toLowerCase());
}

function sortItems(items) {
  const arr = [...items];
  if (state.sortBy === 'enabled-first') {
    arr.sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.displayName || a.name).localeCompare(b.displayName || b.name));
  } else if (state.sortBy === 'disabled-first') {
    arr.sort((a, b) => Number(a.enabled) - Number(b.enabled) || (a.displayName || a.name).localeCompare(b.displayName || b.name));
  } else if (state.sortBy === 'skills-desc') {
    arr.sort((a, b) => ((b.skills ? b.skills.length : 0) - (a.skills ? a.skills.length : 0)) || (a.displayName || a.name).localeCompare(b.displayName || b.name));
  } else {
    arr.sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name));
  }
  return arr;
}

function renderPluginsView() {
  const plugins = sortItems(
    state.inventory.plugins.filter((p) => {
      if (p.isBuiltin) return false;
      if (state.statusFilter === 'enabled' && !p.enabled) return false;
      if (state.statusFilter === 'disabled' && p.enabled) return false;
      if (state.categoryFilter !== 'all' && p.category !== state.categoryFilter) return false;
      const text = [
        p.displayName,
        p.name,
        p.dir,
        p.description,
        p.category,
        ...p.keywords,
        ...p.skills.map((s) => `${s.name} ${s.description}`),
      ].join(' ');
      return matchesSearch(text);
    })
  );

  if (!plugins.length) {
    return `<div class="empty-state">No plugins match your current search and filters.</div>`;
  }

  return `
    <div class="plugins-grid">
      ${plugins
        .map((p) => {
          const initial = escapeHtml((p.displayName || p.dir).charAt(0).toUpperCase());
          const logoHtml = p.logoUrl
            ? `<img src="${escapeHtml(p.logoUrl)}" alt="" onerror="this.replaceWith(document.createTextNode('${initial}'))" />`
            : initial;
          const previewSkills = p.skills.slice(0, 5);
          const extraCount = p.skills.length - previewSkills.length;

          return `
            <article class="plugin-card ${p.enabled ? '' : 'is-disabled'}" data-plugin-dir="${escapeHtml(p.dir)}">
              <div class="plugin-top">
                <div class="plugin-identity">
                  <div class="plugin-logo">${logoHtml}</div>
                  <div class="plugin-name-wrap">
                    <h3 class="plugin-name">${escapeHtml(p.displayName)}</h3>
                    <div class="plugin-meta-line">
                      <span class="version-tag">v${escapeHtml(p.version)}</span>
                      <span class="category-tag">${escapeHtml(p.category)}</span>
                    </div>
                  </div>
                </div>
                <label class="switch" title="${p.isBuiltin ? 'Built-in plugin (always active)' : p.enabled ? 'Disable plugin' : 'Enable plugin'}">
                  <input type="checkbox" class="plugin-toggle-input" data-dir="${escapeHtml(p.dir)}" ${p.enabled ? 'checked' : ''} ${p.isBuiltin ? 'disabled' : ''} />
                  <span class="slider"></span>
                </label>
              </div>

              <p class="plugin-desc">${escapeHtml(p.description)}</p>

              <div class="plugin-chips">
                <span class="chip chip-skills">${p.skills.length} skill${p.skills.length === 1 ? '' : 's'}</span>
                ${p.mcpServers.length ? `<span class="chip chip-mcp">MCP (${p.mcpServers.length})</span>` : ''}
                ${p.hasHooks ? `<span class="chip">Hooks</span>` : ''}
                ${p.rules.length ? `<span class="chip">${p.rules.length} Rule${p.rules.length === 1 ? '' : 's'}</span>` : ''}
                ${p.isBuiltin ? `<span class="chip chip-builtin">Built-in</span>` : ''}
              </div>

              ${
                previewSkills.length
                  ? `<div class="skill-preview-list">
                      ${previewSkills
                        .map(
                          (s) =>
                            `<button class="skill-pill" data-skill-path="${escapeHtml(s.path)}" data-skill-parent="${escapeHtml(p.dir)}">${escapeHtml(s.name)}</button>`
                        )
                        .join('')}
                      ${
                        extraCount > 0
                          ? `<button class="skill-pill" data-open-plugin="${escapeHtml(p.dir)}">+${extraCount} more</button>`
                          : ''
                      }
                    </div>`
                  : ''
              }

              <div class="plugin-footer">
                <span class="status-indicator">
                  <span class="status-dot ${p.enabled ? 'on' : 'off'}"></span>
                  ${p.isBuiltin ? 'Built-in' : p.enabled ? 'Enabled' : 'Disabled'}
                </span>
                <button class="link-btn" data-open-plugin="${escapeHtml(p.dir)}">Inspect Details →</button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderSkillsView(onlyBuiltin = false) {
  const builtinPluginEntries = onlyBuiltin
    ? state.inventory.plugins
        .filter((p) => p.isBuiltin)
        .map((p) => ({
          id: p.dir,
          name: `${p.displayName} (Built-in Plugin)`,
          description: p.description,
          path: p.path,
          parentPlugin: null,
          parentDisplayName: 'Built-in Plugin',
          enabled: true,
          isBuiltin: true,
          category: 'Built-in',
          isPluginRef: p.dir,
        }))
    : [];

  const allSkills = onlyBuiltin
    ? [...builtinPluginEntries, ...state.inventory.builtinSkills]
    : [
        ...state.inventory.plugins.filter((p) => !p.isBuiltin).flatMap((p) => p.skills),
        ...state.inventory.standaloneSkills,
        ...state.inventory.builtinSkills,
      ];

  const filtered = sortItems(
    allSkills.filter((s) => {
      if (!onlyBuiltin) {
        if (state.statusFilter === 'enabled' && !s.enabled) return false;
        if (state.statusFilter === 'disabled' && s.enabled) return false;
        if (state.categoryFilter !== 'all' && s.category !== state.categoryFilter) return false;
      }
      return matchesSearch(`${s.name} ${s.description} ${s.parentDisplayName || ''} ${s.category}`);
    })
  );

  if (!filtered.length) {
    return `<div class="empty-state">No skills match your search and filters.</div>`;
  }

  return `
    <div class="skills-list">
      ${filtered
        .map(
          (s) => `
          <div class="skill-row ${s.enabled ? '' : 'is-disabled'}">
            <div class="skill-row-main" ${s.isPluginRef ? `data-open-plugin="${escapeHtml(s.isPluginRef)}"` : `data-skill-path="${escapeHtml(s.path)}" data-skill-parent="${escapeHtml(s.parentPlugin || '')}"`}>
              <div class="skill-row-top">
                <span class="skill-row-name">${escapeHtml(s.name)}</span>
                <span class="skill-row-parent ${s.isBuiltin ? 'builtin' : ''}">${escapeHtml(s.parentDisplayName || 'Standalone')}</span>
                <span class="category-tag">${escapeHtml(s.category)}</span>
              </div>
              <p class="skill-row-desc">${escapeHtml(s.description)}</p>
            </div>
            <div class="skill-row-actions">
              ${
                s.isPluginRef
                  ? `<button class="btn btn-sm" data-open-plugin="${escapeHtml(s.isPluginRef)}">Inspect</button>`
                  : `<button class="btn btn-sm" data-skill-path="${escapeHtml(s.path)}" data-skill-parent="${escapeHtml(s.parentPlugin || '')}">Read SKILL.md</button>`
              }
              ${
                s.isBuiltin || !s.parentPlugin
                  ? `<span class="stat-badge neutral">Always On</span>`
                  : `<span class="bundle-hint" title="Toggles all skills in ${escapeHtml(s.parentDisplayName)}">Bundle</span>
                    <label class="switch" title="Toggles parent plugin: ${escapeHtml(s.parentDisplayName)}">
                      <input type="checkbox" class="plugin-toggle-input" data-dir="${escapeHtml(s.parentPlugin)}" ${s.enabled ? 'checked' : ''} />
                      <span class="slider"></span>
                    </label>`
              }
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

function renderRulesView() {
  const rules = state.inventory.rules.filter((r) => matchesSearch(r.name));
  if (!rules.length) {
    return `<div class="empty-state">No global rules found in <code>~/.gemini/config/rules</code>.</div>`;
  }
  return `
    <div class="skills-list">
      ${rules
        .map(
          (r) => `
          <div class="skill-row">
            <div class="skill-row-main" data-skill-path="${escapeHtml(r.path)}">
              <div class="skill-row-top">
                <span class="skill-row-name">${escapeHtml(r.name)}</span>
                <span class="skill-row-parent builtin">Global Rule</span>
              </div>
              <p class="skill-row-desc">${escapeHtml(r.path)}</p>
            </div>
            <div class="skill-row-actions">
              <button class="btn btn-sm" data-skill-path="${escapeHtml(r.path)}">View Rule</button>
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

function renderContent() {
  const area = $('#content-area');
  if (!state.inventory) return;

  if (state.tab === 'plugins') {
    area.innerHTML = renderPluginsView();
  } else if (state.tab === 'skills') {
    area.innerHTML = renderSkillsView(false);
  } else if (state.tab === 'builtin') {
    area.innerHTML = renderSkillsView(true);
  } else if (state.tab === 'rules') {
    area.innerHTML = renderRulesView();
  }

  // Bind toggle switches
  area.querySelectorAll('.plugin-toggle-input').forEach((input) => {
    input.addEventListener('change', (e) => {
      togglePlugin(e.target.dataset.dir, e.target.checked);
    });
  });

  // Bind plugin detail openers
  area.querySelectorAll('[data-open-plugin]').forEach((el) => {
    el.addEventListener('click', () => openPluginDrawer(el.dataset.openPlugin));
  });

  // Bind skill doc openers
  area.querySelectorAll('[data-skill-path]').forEach((el) => {
    el.addEventListener('click', () => openSkillDrawer(el.dataset.skillPath, el.dataset.skillParent));
  });
}

function openDrawer(eyebrow, title, html) {
  $('#drawer-eyebrow').textContent = eyebrow;
  $('#drawer-title').textContent = title;
  $('#drawer-body').innerHTML = html;
  $('#drawer-backdrop').classList.remove('hidden');
  $('#inspector-drawer').classList.remove('hidden');
}

function closeDrawer() {
  $('#drawer-backdrop').classList.add('hidden');
  $('#inspector-drawer').classList.add('hidden');
}

function openPluginDrawer(dir) {
  const p = state.inventory.plugins.find((x) => x.dir === dir);
  if (!p) return;

  const html = `
    <div class="drawer-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
      <div>
        <div style="font-weight:600;margin-bottom:2px;">Status: ${p.isBuiltin ? 'Built-in (Always Active)' : p.enabled ? 'Enabled' : 'Disabled'}</div>
        <div style="font-size:12px;color:var(--text-muted);font-family:var(--mono);">${escapeHtml(p.path)}</div>
      </div>
      <label class="switch">
        <input type="checkbox" id="drawer-plugin-toggle" ${p.enabled ? 'checked' : ''} ${p.isBuiltin ? 'disabled' : ''} />
        <span class="slider"></span>
      </label>
    </div>

    <div>
      <h4 class="drawer-section-title">Description</h4>
      <div class="drawer-card">${escapeHtml(p.description)}</div>
    </div>

    <div>
      <h4 class="drawer-section-title">Metadata</h4>
      <div class="drawer-card" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12.5px;">
        <div><span style="color:var(--text-dim);">Version:</span> <code>${escapeHtml(p.version)}</code></div>
        <div><span style="color:var(--text-dim);">Category:</span> ${escapeHtml(p.category)}</div>
        <div><span style="color:var(--text-dim);">Source:</span> ${escapeHtml(p.marketplace)}</div>
        <div><span style="color:var(--text-dim);">MCP Servers:</span> ${p.mcpServers.length ? escapeHtml(p.mcpServers.join(', ')) : 'None'}</div>
      </div>
    </div>

    ${
      p.skills.length
        ? `<div>
            <h4 class="drawer-section-title">Bundled Skills (${p.skills.length})</h4>
            <div class="skills-list">
              ${p.skills
                .map(
                  (s) => `
                  <div class="drawer-card" style="cursor:pointer;" data-drawer-skill="${escapeHtml(s.path)}">
                    <div style="font-family:var(--mono);font-weight:600;font-size:13px;margin-bottom:4px;">${escapeHtml(s.name)}</div>
                    <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(s.description)}</div>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
        : ''
    }

    ${
      p.suggestedPrompts.length
        ? `<div>
            <h4 class="drawer-section-title">Suggested Prompts</h4>
            ${p.suggestedPrompts
              .map(
                (prompt) => `
                <div class="prompt-item">
                  <span>${escapeHtml(prompt)}</span>
                  <button class="btn btn-sm copy-prompt-btn" data-prompt="${escapeHtml(prompt)}">Copy</button>
                </div>`
              )
              .join('')}
          </div>`
        : ''
    }
  `;

  openDrawer('PLUGIN DETAILS', p.displayName, html);

  const toggle = $('#drawer-plugin-toggle');
  if (toggle && !p.isBuiltin) {
    toggle.addEventListener('change', async (e) => {
      await togglePlugin(p.dir, e.target.checked);
      openPluginDrawer(p.dir);
    });
  }

  $('#drawer-body')
    .querySelectorAll('[data-drawer-skill]')
    .forEach((el) => {
      el.addEventListener('click', () => openSkillDrawer(el.dataset.drawerSkill, p.dir));
    });

  $('#drawer-body')
    .querySelectorAll('.copy-prompt-btn')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(btn.dataset.prompt);
        showToast('Prompt copied to clipboard');
      });
    });
}

async function openSkillDrawer(skillPath, parentDir) {
  openDrawer('SKILL INSPECTOR', 'Loading…', '<div class="drawer-card">Reading SKILL.md…</div>');
  try {
    const res = await fetch(`/api/skill-doc?path=${encodeURIComponent(skillPath)}`);
    if (!res.ok) throw new Error('Could not read skill document');
    const doc = await res.json();
    const parent = parentDir ? state.inventory.plugins.find((p) => p.dir === parentDir) : null;

    const html = `
      ${
        parent
          ? `<div class="drawer-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <div>
                <div style="font-weight:600;">Parent Plugin: ${escapeHtml(parent.displayName)}</div>
                <div style="font-size:12px;color:var(--text-muted);">Toggling enables or disables all ${parent.skills.length} skills in this bundle.</div>
              </div>
              <label class="switch">
                <input type="checkbox" id="drawer-parent-toggle" ${parent.enabled ? 'checked' : ''} ${parent.isBuiltin ? 'disabled' : ''} />
                <span class="slider"></span>
              </label>
            </div>`
          : ''
      }
      <div>
        <h4 class="drawer-section-title">File Path</h4>
        <div class="drawer-card" style="font-family:var(--mono);font-size:12px;word-break:break-all;">${escapeHtml(doc.path)}</div>
      </div>
      ${
        doc.meta && doc.meta.description
          ? `<div>
              <h4 class="drawer-section-title">Summary</h4>
              <div class="drawer-card">${escapeHtml(doc.meta.description)}</div>
            </div>`
          : ''
      }
      <div>
        <h4 class="drawer-section-title">Instructions (SKILL.md)</h4>
        <pre class="skill-doc-pre">${escapeHtml(doc.body || doc.raw)}</pre>
      </div>
    `;

    openDrawer(
      parent ? `SKILL • ${parent.displayName.toUpperCase()}` : 'SKILL / RULE',
      (doc.meta && doc.meta.name) || skillPath.split('/').slice(-2, -1)[0],
      html
    );

    const toggle = $('#drawer-parent-toggle');
    if (toggle && parent && !parent.isBuiltin) {
      toggle.addEventListener('change', async (e) => {
        await togglePlugin(parent.dir, e.target.checked);
      });
    }
  } catch (err) {
    openDrawer('SKILL INSPECTOR', 'Error', `<div class="drawer-card">${escapeHtml(err.message)}</div>`);
  }
}

function renderAll() {
  renderStats();
  renderCategoryFilters();
  renderContent();
}

function initEvents() {
  // Tabs
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      state.tab = tab.dataset.tab;
      renderCategoryFilters();
      renderContent();
    });
  });

  // Status filter
  $$('#status-filters .pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      $$('#status-filters .pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.statusFilter = pill.dataset.status;
      renderContent();
    });
  });

  // Sort dropdown
  $('#sort-select').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderContent();
  });

  // Search
  const searchInput = $('#search-input');
  const clearBtn = $('#search-clear');
  searchInput.addEventListener('input', () => {
    state.search = searchInput.value.trim();
    clearBtn.classList.toggle('hidden', !state.search);
    renderContent();
  });
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    state.search = '';
    clearBtn.classList.add('hidden');
    renderContent();
    searchInput.focus();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== searchInput) {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === 'Escape') {
      closeDrawer();
    }
  });

  // Presets
  $$('.preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => applyPreset(chip.dataset.preset));
  });

  // Refresh & Restore
  $('#refresh-btn').addEventListener('click', async () => {
    await fetchInventory();
    showToast('Reloaded from disk');
  });

  $('#restore-backup-btn').addEventListener('click', async () => {
    const res = await fetch('/api/backup/restore', { method: 'POST' });
    if (res.ok) {
      state.inventory = await res.json();
      renderAll();
      showToast('Restored config.json from backup');
    } else {
      showToast('Could not restore backup');
    }
  });

  // Notice dismiss
  $('#dismiss-notice').addEventListener('click', () => {
    $('#reload-notice').classList.add('hidden');
  });

  // Drawer close
  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer-backdrop').addEventListener('click', closeDrawer);

  // Theme toggle
  const savedTheme = localStorage.getItem('agy-dashboard-theme') || 'dark';
  applyTheme(savedTheme);
  $('#theme-toggle-btn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    localStorage.setItem('agy-dashboard-theme', next);
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-icon-sun').classList.toggle('hidden', theme !== 'dark');
  $('#theme-icon-moon').classList.toggle('hidden', theme === 'dark');
}

initEvents();
fetchInventory().catch((err) => {
  $('#content-area').innerHTML = `<div class="empty-state">Failed to load dashboard: ${escapeHtml(err.message)}</div>`;
});
