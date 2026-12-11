# Antigravity Skills Control

A clean, zero-dependency local web dashboard for inspecting, sorting, and toggling your **Google Antigravity** plugins, skills, MCP servers, and global rules.

![Antigravity Skills Control Dashboard](docs/screenshot.png)

## Features

- **One-Click Plugin Toggles** — Turn individual Antigravity plugins on or off with live visual stats (`Enabled Plugins`, `Active Plugin Skills`, `Built-in Core Skills`, `Active MCP & Rules`).
- **Quick Profiles & Batch Actions** — Switch between curated workspaces (`Dev & Productivity`, `Google Workspace`, `Science Suite`, `Minimal Core`) or hit **Enable All** / **Disable All** with instant toast **Undo**.
- **4 Organized Views**:
  - **Plugins** — Card grid with plugin logos, version badges, categories, skill chips, and toggle switches.
  - **All Skills** — Searchable catalog of every skill across all installed plugins, standalone skills, and built-ins.
  - **Built-in** — Browse Antigravity's core built-in skills and plugins.
  - **Rules** — Inspect your global rules in `~/.gemini/config/rules/`.
- **Slide-Over Inspector** — Click any plugin or skill to read its full `SKILL.md`, metadata, MCP servers, file path, and copyable suggested prompts.
- **Search, Filter & Sort** — Instant search (`/` shortcut), status/category filters, sort (`Name A–Z`, `Enabled First`, `Disabled First`, `Most Skills`), and Dark/Light theme toggle.
- **Safe by Default** — Binds strictly to `127.0.0.1`, writes `~/.gemini/config/config.json` atomically while preserving `userSettings` and `sidecars`, and automatically creates a pre-session backup with one-click **Restore Backup**.
- **Zero Dependencies** — Pure Node.js standard library (`http`, `fs`, `path`, `os`). No `npm install` needed.

## Quick Start

Requires **Node.js 18+**.

```bash
git clone https://github.com/dgooding/antigravity-skills-dashboard.git
cd antigravity-skills-dashboard
npm run open
```

Or run directly with custom options:

```bash
node server.js --open              # Starts on http://127.0.0.1:4321 and opens your browser
node server.js --port 8080 --open  # Custom port
PORT=8080 npm start                # Custom port via environment variable
```

## macOS Desktop All-in-One Launcher

You can run **Antigravity Skills Control** as a standalone macOS `.app` from Spotlight, Dock, or `~/Applications`:

- **Option 1 — Download prebuilt `.app`**: Grab `Antigravity-Skills-Control-macOS.zip` from [GitHub Releases](https://github.com/dgooding/antigravity-skills-dashboard/releases), unzip, and drag **Antigravity Skills Control.app** into Applications.
- **Option 2 — Build & install locally**:
  ```bash
  npm run install:mac
  ```
  This generates a custom macOS `.icns` app icon, bundles the server & UI inside `Antigravity Skills Control.app`, and installs it to `~/Applications/`.

When launched, the `.app` automatically locates Node.js, starts the local server in the background (reusing it if already running), and opens the dashboard in a clean standalone desktop window.

## How It Works

- Reads installed plugins from `~/.gemini/config/plugins/`, standalone skills from `~/.gemini/config/skills/`, global rules from `~/.gemini/config/rules/`, and built-in customizations from `~/.gemini/antigravity/builtin/`.
- Reads and updates plugin `enabled` flags in `~/.gemini/config/config.json` using an atomic temp-file + rename write (`0600` permissions).
- Before the first write in a session, saves a backup to `~/.gemini/config/config.json.dashboard-backup` which you can restore anytime from the top bar.

> **Note:** Because Antigravity's language server caches plugin state in memory, **reload or restart Antigravity** after toggling plugins so the updated `config.json` takes effect.

## Project Structure

```text
antigravity-skills-dashboard/
├── server.js                  # Zero-dependency Node.js HTTP server & atomic config manager
├── package.json               # Scripts & CLI bin entry
├── scripts/
│   └── build-mac-app.sh       # Builds standalone macOS .app bundle + custom .icns icon
├── public/
│   ├── index.html             # Dashboard layout & inspector drawer
│   ├── styles.css             # Dark/Light theme styling
│   └── app.js                 # Client state, presets, sorting, search & inspector
└── docs/
    └── screenshot.png         # Dashboard preview
```

## License

[MIT](LICENSE) © 2026 dgooding
