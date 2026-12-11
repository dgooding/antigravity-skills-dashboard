#!/usr/bin/env node
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Antigravity Skills Control

Usage:
  node server.js [options]

Options:
  --port <number>   Port to bind on 127.0.0.1 (default: 4321 or $PORT)
  --open            Open the dashboard in your default browser on start
  -h, --help        Show this help message
`);
  process.exit(0);
}

const portFlagIdx = args.indexOf('--port');
const flagPort = portFlagIdx !== -1 ? Number(args[portFlagIdx + 1]) : NaN;
const PORT = Number.isFinite(flagPort) && flagPort > 0 ? flagPort : Number(process.env.PORT) || 4321;
const SHOULD_OPEN = args.includes('--open');
const HOST = '127.0.0.1';

function displayHomePath(fullPath) {
  return fullPath.startsWith(HOME) ? '~' + fullPath.slice(HOME.length) : fullPath;
}

function openBrowser(targetUrl) {
  if (process.platform === 'darwin') {
    execFile('open', [targetUrl], () => {});
  } else if (process.platform === 'win32') {
    execFile('cmd', ['/c', 'start', '', targetUrl], () => {});
  } else {
    execFile('xdg-open', [targetUrl], () => {});
  }
}

const HOME = os.homedir();
const GEMINI_DIR = path.join(HOME, '.gemini');
const CONFIG_DIR = path.join(GEMINI_DIR, 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const BACKUP_FILE = path.join(CONFIG_DIR, 'config.json.dashboard-backup');
const PLUGINS_DIR = path.join(CONFIG_DIR, 'plugins');
const STANDALONE_SKILLS_DIR = path.join(CONFIG_DIR, 'skills');
const RULES_DIR = path.join(CONFIG_DIR, 'rules');
const BUILTIN_DIR = path.join(GEMINI_DIR, 'antigravity', 'builtin');
const BUILTIN_SKILLS_DIR = path.join(BUILTIN_DIR, 'skills');
const BUILTIN_PLUGINS_DIR = path.join(BUILTIN_DIR, 'plugins');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function safeReadJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };
  const yamlBlock = match[1];
  const body = match[2];
  const meta = {};
  const lines = yamlBlock.split(/\r?\n/);

  let currentKey = null;
  let multilineMode = false;
  let multilineLines = [];

  const flushMultiline = () => {
    if (currentKey && multilineMode) {
      meta[currentKey] = multilineLines.join(' ').replace(/\s+/g, ' ').trim();
      multilineLines = [];
      multilineMode = false;
    }
  };

  for (const line of lines) {
    if (multilineMode) {
      if (/^\s+/.test(line) || line.trim() === '') {
        multilineLines.push(line.trim());
        continue;
      } else {
        flushMultiline();
      }
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      currentKey = kv[1];
      let val = kv[2].trim();
      if (val === '>' || val === '>-' || val === '|' || val === '|-') {
        multilineMode = true;
        multilineLines = [];
      } else {
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        meta[currentKey] = val;
      }
    }
  }
  flushMultiline();
  return { meta, body };
}

function readSkillsInDir(skillsRoot, parentInfo = null) {
  if (!fs.existsSync(skillsRoot)) return [];
  const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
  const skills = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillDir = path.join(skillsRoot, entry.name);
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) continue;

    try {
      const raw = fs.readFileSync(skillMdPath, 'utf8');
      const { meta } = parseFrontmatter(raw);
      skills.push({
        id: entry.name,
        name: meta.name || entry.name,
        description: meta.description || 'No description provided.',
        path: skillMdPath,
        parentPlugin: parentInfo ? parentInfo.dir : null,
        parentDisplayName: parentInfo ? parentInfo.displayName : null,
        enabled: parentInfo ? parentInfo.enabled : true,
        isBuiltin: parentInfo ? parentInfo.isBuiltin : false,
        category: parentInfo ? parentInfo.category : 'Standalone',
      });
    } catch {
      // Skip unreadable skill files
    }
  }

  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

function inferCategory(dir, manifest) {
  if (manifest.category) return manifest.category;
  const key = `${dir} ${(manifest.displayName || '')} ${(manifest.keywords || []).join(' ')}`.toLowerCase();
  if (['gcalendar', 'gdocs', 'gdrive', 'gmail', 'gsheets', 'gslides'].includes(dir)) {
    return 'Google Workspace';
  }
  if (/(chemistry|genomics|science|biology|literature|pubmed|alphafold|rdkit)/.test(key)) {
    return 'Science & Research';
  }
  if (/(notion|wispr|calendar|meeting|productivity)/.test(key)) {
    return 'Productivity';
  }
  if (/(devtools|chrome|context7|gemini|sdk|developer|code|mcp)/.test(key)) {
    return 'Developer Tools';
  }
  return 'Other';
}

function readMcpServers(pluginPath, manifest) {
  const candidates = [];
  if (typeof manifest.mcpServers === 'string') {
    candidates.push(path.join(pluginPath, manifest.mcpServers));
  }
  candidates.push(path.join(pluginPath, 'mcp_config.json'));

  for (const file of candidates) {
    const data = safeReadJson(file);
    if (data && data.mcpServers && typeof data.mcpServers === 'object') {
      return Object.keys(data.mcpServers);
    }
  }
  return [];
}

function readPluginDir(baseDir, configPlugins, isBuiltin) {
  if (!fs.existsSync(baseDir)) return [];
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  const plugins = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = entry.name;
    const pluginPath = path.join(baseDir, dir);
    const manifestPath = path.join(pluginPath, 'plugin.json');
    const manifest = safeReadJson(manifestPath, {});

    const cfg = (configPlugins && configPlugins[dir]) || {};
    const enabled = isBuiltin ? true : cfg.enabled !== false;
    const displayName = manifest.displayName || manifest.name || dir;
    const category = isBuiltin ? 'Built-in' : inferCategory(dir, manifest);

    let logoUrl = null;
    if (manifest.logo) {
      if (/^https?:\/\//i.test(manifest.logo)) {
        logoUrl = manifest.logo;
      } else {
        const localLogo = path.join(pluginPath, manifest.logo);
        if (fs.existsSync(localLogo)) {
          logoUrl = `/api/plugin-logo?dir=${encodeURIComponent(dir)}&builtin=${isBuiltin ? '1' : '0'}`;
        }
      }
    }

    const skills = readSkillsInDir(path.join(pluginPath, 'skills'), {
      dir,
      displayName,
      enabled,
      isBuiltin,
      category,
    });

    const mcpServers = readMcpServers(pluginPath, manifest);
    const hasHooks = fs.existsSync(path.join(pluginPath, 'hooks.json'));
    const rulesDir = path.join(pluginPath, 'rules');
    const rules = fs.existsSync(rulesDir)
      ? fs.readdirSync(rulesDir).filter((f) => f.endsWith('.md'))
      : [];

    plugins.push({
      dir,
      name: manifest.name || dir,
      displayName,
      description: manifest.description || 'No description provided.',
      version: manifest.version || (cfg.installedFrom && cfg.installedFrom.version) || '—',
      marketplace: (cfg.installedFrom && cfg.installedFrom.marketplace) || (isBuiltin ? 'builtin' : 'local'),
      marketplaceId: (cfg.installedFrom && cfg.installedFrom.id) || null,
      author: manifest.author ? (typeof manifest.author === 'string' ? manifest.author : manifest.author.name) : null,
      homepage: manifest.homepage || null,
      repository: manifest.repository || null,
      keywords: Array.isArray(manifest.keywords) ? manifest.keywords : [],
      suggestedPrompts: Array.isArray(manifest.suggestedPrompts) ? manifest.suggestedPrompts : [],
      category,
      logoUrl,
      enabled,
      isBuiltin,
      path: pluginPath,
      skills,
      mcpServers,
      rules,
      hasHooks,
    });
  }

  return plugins.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function getInventory() {
  const config = safeReadJson(CONFIG_FILE, { plugins: {} });
  const configPlugins = config.plugins || {};

  const userPlugins = readPluginDir(PLUGINS_DIR, configPlugins, false);
  const builtinPlugins = readPluginDir(BUILTIN_PLUGINS_DIR, configPlugins, true);
  const plugins = [...userPlugins, ...builtinPlugins];

  const standaloneSkills = readSkillsInDir(STANDALONE_SKILLS_DIR, null);
  const builtinSkills = readSkillsInDir(BUILTIN_SKILLS_DIR, {
    dir: 'builtin',
    displayName: 'Antigravity Built-in',
    enabled: true,
    isBuiltin: true,
    category: 'Built-in',
  });

  const rules = fs.existsSync(RULES_DIR)
    ? fs.readdirSync(RULES_DIR)
        .filter((f) => f.endsWith('.md'))
        .map((f) => ({ name: f, path: path.join(RULES_DIR, f) }))
    : [];

  const allPluginSkills = plugins.flatMap((p) => p.skills);
  const activePluginSkills = plugins.filter((p) => p.enabled).flatMap((p) => p.skills);
  const toggleablePlugins = plugins.filter((p) => !p.isBuiltin);
  const activeToggleablePlugins = toggleablePlugins.filter((p) => p.enabled);

  let backupTimestamp = null;
  if (fs.existsSync(BACKUP_FILE)) {
    try {
      backupTimestamp = fs.statSync(BACKUP_FILE).mtime.toISOString();
    } catch {
      backupTimestamp = null;
    }
  }

  return {
    plugins,
    standaloneSkills,
    builtinSkills,
    rules,
    configPath: displayHomePath(CONFIG_FILE),
    hasBackup: Boolean(backupTimestamp),
    backupTimestamp,
    stats: {
      totalPlugins: toggleablePlugins.length,
      enabledPlugins: activeToggleablePlugins.length,
      disabledPlugins: toggleablePlugins.length - activeToggleablePlugins.length,
      totalPluginSkills: allPluginSkills.length,
      enabledPluginSkills: activePluginSkills.length,
      builtinSkillsCount: builtinSkills.length,
      totalSkillsAll: allPluginSkills.length + builtinSkills.length + standaloneSkills.length,
      activeSkillsAll: activePluginSkills.length + builtinSkills.length + standaloneSkills.length,
      mcpCount: plugins.filter((p) => p.enabled).reduce((sum, p) => sum + p.mcpServers.length, 0),
    },
  };
}

function ensureBackup() {
  if (!fs.existsSync(BACKUP_FILE) && fs.existsSync(CONFIG_FILE)) {
    fs.copyFileSync(CONFIG_FILE, BACKUP_FILE);
  }
}

function writeConfigAtomic(configObj) {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
  ensureBackup();
  const tmpPath = `${CONFIG_FILE}.tmp.${process.pid}.${Date.now()}`;
  const content = JSON.stringify(configObj, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, { mode: 0o600 });
  fs.renameSync(tmpPath, CONFIG_FILE);
}

function applyPluginChanges(changes) {
  const config = safeReadJson(CONFIG_FILE, {});
  if (!config.plugins || typeof config.plugins !== 'object') {
    config.plugins = {};
  }

  for (const { dir, enabled } of changes) {
    if (!dir || typeof dir !== 'string' || dir.includes('..') || dir.includes('/')) {
      throw new Error(`Invalid plugin directory: ${dir}`);
    }
    const pluginPath = path.join(PLUGINS_DIR, dir);
    if (!fs.existsSync(pluginPath)) {
      throw new Error(`Plugin not found: ${dir}`);
    }
    if (!config.plugins[dir] || typeof config.plugins[dir] !== 'object') {
      config.plugins[dir] = {};
    }
    if (enabled) {
      delete config.plugins[dir].enabled;
    } else {
      config.plugins[dir].enabled = false;
    }
  }

  writeConfigAtomic(config);
  return getInventory();
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, pid: process.pid, port: PORT });
    }

    if (req.method === 'POST' && pathname === '/api/shutdown') {
      sendJson(res, 200, { ok: true, message: 'Server shutting down' });
      setTimeout(() => process.exit(0), 150);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/inventory') {
      return sendJson(res, 200, getInventory());
    }

    if (req.method === 'POST' && pathname === '/api/plugins/toggle') {
      const { dir, enabled } = await readBody(req);
      const inventory = applyPluginChanges([{ dir, enabled: Boolean(enabled) }]);
      return sendJson(res, 200, inventory);
    }

    if (req.method === 'POST' && pathname === '/api/plugins/batch') {
      const { changes } = await readBody(req);
      if (!Array.isArray(changes) || changes.length === 0) {
        return sendJson(res, 400, { error: 'changes array required' });
      }
      const inventory = applyPluginChanges(changes);
      return sendJson(res, 200, inventory);
    }

    if (req.method === 'POST' && pathname === '/api/backup/restore') {
      if (!fs.existsSync(BACKUP_FILE)) {
        return sendJson(res, 404, { error: 'No backup available to restore' });
      }
      const backupData = safeReadJson(BACKUP_FILE);
      if (!backupData) {
        return sendJson(res, 500, { error: 'Backup file is unreadable' });
      }
      const tmpPath = `${CONFIG_FILE}.restore.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(backupData, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(tmpPath, CONFIG_FILE);
      return sendJson(res, 200, getInventory());
    }

    if (req.method === 'GET' && pathname === '/api/plugin-logo') {
      const dir = url.searchParams.get('dir') || '';
      const isBuiltin = url.searchParams.get('builtin') === '1';
      if (!dir || dir.includes('..') || dir.includes('/')) {
        res.writeHead(400);
        return res.end('Invalid dir');
      }
      const base = isBuiltin ? BUILTIN_PLUGINS_DIR : PLUGINS_DIR;
      const pluginPath = path.join(base, dir);
      const manifest = safeReadJson(path.join(pluginPath, 'plugin.json'), {});
      if (!manifest.logo || /^https?:\/\//i.test(manifest.logo)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const resolved = path.resolve(pluginPath, manifest.logo);
      if (!resolved.startsWith(path.resolve(pluginPath) + path.sep) || !fs.existsSync(resolved)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
      });
      return fs.createReadStream(resolved).pipe(res);
    }

    if (req.method === 'GET' && pathname === '/api/skill-doc') {
      const targetPath = url.searchParams.get('path') || '';
      const resolved = path.resolve(targetPath);
      if (!resolved.startsWith(path.resolve(GEMINI_DIR) + path.sep) || !fs.existsSync(resolved)) {
        return sendJson(res, 403, { error: 'Path not allowed or not found' });
      }
      const raw = fs.readFileSync(resolved, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      return sendJson(res, 200, { path: resolved, meta, body, raw });
    }

    // Serve static frontend
    let filePath = pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : path.join(PUBLIC_DIR, pathname);
    filePath = path.resolve(filePath);
    if (!filePath.startsWith(path.resolve(PUBLIC_DIR)) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    return fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`Antigravity Skills Dashboard running at ${url}`);
  if (SHOULD_OPEN) {
    openBrowser(url);
  }
});
