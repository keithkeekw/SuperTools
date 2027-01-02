# SuperTools

Local-first web application that hosts multiple small tools in one place. A
Fastify server runs on your machine, stores data in a local SQLite file, and
serves a React UI that you open in your browser. Single user, local-only, no
server-side auth, no cloud.

See [`docs/Milestone.md`](docs/Milestone.md) for the architecture and milestone
plan.

## Requirements

- **Node.js 24.16+** with npm (npm is bundled with Node; developed and tested
  on 24.16.0, compatible with Node 26 LTS)
- A modern browser (Chrome, Edge, Safari, or Firefox)
- ~500 MB free disk space for Node/npm and installed dependencies
- Internet access during `npm install` to download packages from the npm
  registry; the app itself runs locally afterward

No C++ compiler, Visual Studio Build Tools, Python, or native build toolchain is
required. SQLite is built into Node (`node:sqlite`), and all server/web
dependencies install as JavaScript/TypeScript packages.

Git is optional, but needed if you are cloning the repository rather than
downloading/extracting it.

### macOS setup

1. Install Node.js 24.16 or newer using one of these options:

   **Option A — Homebrew (recommended if Homebrew is installed):**

   ```bash
   # Install Homebrew first if needed:
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

   brew install node
   ```

   **Option B — official Node.js installer:** download the macOS installer for
   Node 24 LTS or newer from <https://nodejs.org/en/download>.

2. If Git is not installed and you need to clone the repo, install Apple's
   command-line tools (includes Git):

   ```bash
   xcode-select --install
   ```

3. Open a new Terminal window and verify the versions:

   ```bash
   node -v    # must be v24.16.0 or newer
   npm -v
   ```

   If `brew install node` installs a version older than 24.16, install the
   current Node 24+ package from nodejs.org or use `nvm`.

### Windows setup

1. Install Node.js 24.16 or newer using one of these options:

   **Option A — winget (recommended on Windows 10/11):**

   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```

   **Option B — official Node.js installer:** download the Windows `.msi`
   installer for Node 24 LTS or newer from <https://nodejs.org/en/download>.

   **Option C — Chocolatey (if installed):**

   ```powershell
   choco install nodejs-lts -y
   ```

2. If Git is not installed and you need to clone the repo:

   ```powershell
   winget install Git.Git
   ```

   Or download it from <https://git-scm.com/download/win>.

3. Close and reopen PowerShell or Command Prompt so the updated `PATH` is
   loaded, then verify the versions:

   ```powershell
   node -v    # must be v24.16.0 or newer
   npm -v
   ```

   If the installed LTS version is older than 24.16, install Node 24.16+ from
   nodejs.org instead.

### Install all project dependencies

Run these commands from the repository root — the folder containing
`package.json` and `package-lock.json`. You do **not** need to run `npm install`
inside `apps/server`, `apps/web`, or `packages/shared`; npm workspaces installs
everything from the root.

```bash
# Install all root, server, web, and shared dependencies from package-lock.json
npm install
```

For a clean, reproducible install (for example after pulling changes), use:

```bash
npm ci
```

Optionally verify the installation before starting:

```bash
npm run typecheck
npm test
```

## Quick start

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. Vite serves the UI with hot reload and proxies
`/api` to the Fastify server at <http://127.0.0.1:4310>.

Sign in with the default credentials:

- **Username:** `admin`
- **Password:** `supertools@2810`

Change the password under **Settings → My Settings**. Passwords are verified by
the server and stored as a salted hash in SQLite. The login remains a UI gate
only and does not protect `/api/*`. See [`docs/Milestone.md`](docs/Milestone.md)
for details.

### Production-style run

```bash
npm run build
npm start
```

Open <http://127.0.0.1:4310>. Fastify serves both the API and the built UI from
a single process.

`npm start` runs the launcher in `scripts/launch.mjs`. If you installed an
in-app update, the launcher reads `<data-folder>/updates/current.json` and
starts that installed version; otherwise it starts the local checkout. This
also works on Windows.

## Keyboard shortcuts and Command Menu

Shortcuts work inside the app after sign-in. macOS uses **Cmd**; Windows and
Linux use **Ctrl**.

| Action | macOS default | Windows / Linux default |
| --- | --- | --- |
| Toggle Sidebar | `Cmd+B` | `Ctrl+B` |
| Toggle Light/Dark mode | `Cmd+Shift+L` | `Ctrl+Shift+L` |
| Open Command Menu | `Cmd+K` | `Ctrl+K` |

Defaults can be changed under **Settings → Shortcuts**: click **Change** next
to an action, press the new key combination (include Cmd/Ctrl or Alt; Esc
cancels), and the new binding applies immediately and is saved in SQLite.
Duplicate shortcuts are rejected, and **Reset to Defaults** restores the
bindings above.

Browser-safe defaults are used because browsers reserve `Cmd/Ctrl+Q` (quit),
`Cmd/Ctrl+T` (new tab), and `Cmd/Ctrl+P` (print); browser-reserved custom
shortcuts may still be claimed by the browser. The Command Menu can also be
opened from the **Search** button in the top bar.

The Command Menu provides:

- **Navigate** — Dashboard, Settings, and all enabled Apps.
- **Dashboard** — Open Tasks, Open Bookmarks, and Favorite Bookmarks.
- **Settings** — My Settings, Apps, AI, Shortcuts, Updates, and Backup tabs.
- **EMS** — search employees by name, AKA, Employee ID, email, department, or
  team; Add Employee, Bulk Add, Manage Lists, Export CSV/XLSX, Active/Archived
  tabs, Clear Filters; and employee-detail actions (Edit, Archive/Restore, Add
  Note, Ask, Back to EMS).

## App updates (macOS and Windows)

SuperTools checks the public GitHub Releases page for
[`keithkeekw/SuperTools`](https://github.com/keithkeekw/SuperTools) when you
open **Settings → Updates** or click **Check for Updates** (results are cached
for 10 minutes). The sidebar footer shows the GitHub Release tag (falling back to the installed
version `vX.Y.Z`). When a newer release is available, a cobalt **Update**
indicator appears next to it and links directly to **Settings → Updates**.
Updates always require manual confirmation:

1. Review the release notes and click **Update Now**, then **Update and
   Restart**.
2. SuperTools downloads `supertools-<version>.zip` over HTTPS and verifies its
   SHA-256 checksum (from the `.sha256` release asset or GitHub asset digest).
3. Extracts it into `<data-folder>/updates/versions/<version>/` and runs
   `npm ci --omit=dev --ignore-scripts --no-audit --no-fund` there. One source
   release zip works on both macOS and Windows; Node/npm are already required
   to run SuperTools, and platform-specific optional native dependencies are
   resolved for the current OS during that install.
4. Saves a pre-update database backup to
   `<data-folder>/backups/pre-update-<version>-<timestamp>.db`.
5. Starts a detached restart helper that waits for the old process to exit,
   updates `<data-folder>/updates/current.json`, and launches the new server.
   The page polls `/api/health` and reloads when the new version responds.
6. If the new version does not become healthy, the helper stops it, restores
   the previous `current.json` and database backup, and restarts the previous
   version. Rollback logs are in `<data-folder>/updates/logs/`.

`npm start` (via `scripts/launch.mjs`) starts the installed version recorded in
`current.json` when present, or the local checkout otherwise. Data stays in the
same OS user-data folder on both platforms, and the updater needs no admin
prompt (macOS `~/Library/Application Support/SuperTools`; Windows
`%LOCALAPPDATA%\SuperTools`). Windows smoke testing of the updater has not been
performed yet.

### Publishing a release

1. Bump `version` in the root, `apps/server`, `apps/web`, and
   `packages/shared` `package.json` files to the same version (for example
   `0.2.0`) and refresh `package-lock.json` with
   `npm install --package-lock-only --ignore-scripts`.
2. Commit, then push a matching tag such as `v0.2.0`.
3. The GitHub Actions workflow in `.github/workflows/release.yml` verifies the
   versions match the tag, runs `npm run typecheck`, `npm test`, and
   `npm run build`, packages `supertools-<version>.zip` plus
   `supertools-<version>.zip.sha256` (source, server, built web UI, and shared
   package; no `node_modules`), and publishes the GitHub Release.

Only non-prerelease GitHub Releases are offered by the app.

## Scripts (run from the repo root)

| Script | What it does |
| --- | --- |
| `npm run dev` | Fastify (watch mode) + Vite dev server together |
| `npm run build` | Typechecks everything, then builds the web app into `apps/web/dist` |
| `npm start` | Runs the launcher (installed updated version if present, else the local checkout), serving the built web app |
| `npm run typecheck` | `tsc --noEmit` across all workspaces |
| `npm test` | Server tests (Vitest) |
| `npm run test:e2e` | Builds the web app, then runs Playwright smoke tests against a temporary server/data directory using installed Chrome (`PLAYWRIGHT_CHANNEL` overrides) |

### Smoke tests

`npm run test:e2e` starts the built app on `http://127.0.0.1:4399` with a
throwaway data folder and exercises sign-in, Notes autosave/preview, Tasks,
Bookmarks (using the app's own origin so no external network is needed),
Settings tabs, Command Menu, theme switching, and mobile overflow. It never
touches your real SuperTools database or calls live AI/search services.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4310` | Fastify port |
| `HOST` | `127.0.0.1` | Bind address — keep on loopback; the API has no auth |
| `SUPERTOOLS_DATA_DIR` | OS user-data dir | Where `supertools.db` lives |
| `SUPERTOOLS_UPDATE_API_BASE_URL` | `https://api.github.com` | Override the GitHub API base URL for update checks (mainly for local testing) |

Database location by OS:

- **macOS:** `~/Library/Application Support/SuperTools/supertools.db`
- **Windows:** `%LOCALAPPDATA%\SuperTools\supertools.db`
- **Linux/other:** `$XDG_DATA_HOME/SuperTools/supertools.db` or
  `~/.local/share/SuperTools/supertools.db`

## Project layout

```
apps/
  server/   Fastify API + node:sqlite, migrations in src/db/migrations/
            (updater + restart helper in src/update/)
  web/      React + Vite UI
packages/
  shared/   TypeScript types shared by server and web
scripts/
  launch.mjs  Root npm start launcher (installed update or local checkout)
.github/
  workflows/release.yml  Tagged GitHub Release packaging/publishing
docs/
  Milestone.md
```

## Included tools

- **Tasks** (`/tools/todos`) — capture, organize, and track tasks. Supports
  notes, todo/due dates, priority, progress (Open, In Progress, Pending,
  On-Hold), tags, file attachments, search, sorting, manual table drag
  reordering, a Progress-based Board view, and a **Logbook** for completed
  tasks. Completing a task removes it from Tasks and sends it to Logbook.
- **Notes** (`/tools/notes`) — Markdown note taking with a split saved-notes
  list and editor. Features autosave with visible status, Edit/Preview with
  GitHub Flavored Markdown rendered through Tailwind Typography, tags,
  pinning, search by title/content/tags, tag filtering, delete confirmation,
  and **Export** of the selected note as MD, DOCX, or PDF named
  `notes-<note title>` (title, tags, and body included).
- **EMS** (`/tools/ems`) — Employee Management System. Manage employee records
  for the organisation with Full Legal Name, AKA, Employee ID, Email, managed
  Departments and Teams, Birth Date (`DD/MM`), Date Joined (`DD/MM/YYYY`), and
  Status (Hired/Probation/PIP/Terminated; Terminated auto-archives). Supports add/edit,
  manual Archive/Restore, permanent Remove with confirmation, search, filters,
  sorting, Active/Archived tabs, all-or-nothing bulk add from a
  downloadable CSV template with row-level error reporting, and **Export** of
  the current filtered result as CSV or XLSX. Clicking an employee name opens
  the employee detail page with dated, categorized Markdown notes, sentiment,
  attachments, managed note types, and Keyword or Semantic search. Attachments
  up to 5 files × 5 MB are stored locally; text is extracted from TXT/MD/CSV/
  JSON/LOG, PDF, and DOCX files (no OCR) for background embedding. Configure
  OpenRouter under **Settings → AI** (API key stored locally and masked in
  responses) to enable semantic search and automatic note embedding. **Ask**
  (beside **Add Note**) opens an AI chat drawer grounded only in that
  employee’s profile details and embedded notes with streaming answers,
  retrieval steps,
  cited note sources, starter/model-generated follow-up suggestions, and
  persisted multiple conversations per employee; chat uses the provider
  selected in **Settings → AI → Chat Provider** (DeepSeek **Chat Model**, or
  OpenRouter with the OpenRouter card's Base URL, API Key, and **AI Model**).
  The EMS **Export** dialog exports only employee details (no notes);
  **Export Notes** in the notes filter bar downloads the currently filtered
  notes as a ZIP containing one MD, DOCX, or PDF document (employee details
  followed by notes oldest first with Date, Note Type, Title, Sentiment,
  Status, rendered Markdown body, and linked todos) plus an `attachments/`
  folder with the exported notes' attachments.

- **Bookmarks** (`/tools/bookmarks`) — consolidate links to tools, Confluence
  articles, and external websites. Supports Title, URL, Type, and Category
  from managed lists (Types seeded with Internal Tool/Confluence/Website;
  Categories seeded with General; items can be added in **Manage Lists** and
  cannot be deleted while in use), Login Type (MS SSO, FreeIPA, or Normal
  Login; default Normal Login), plus Tags and Favorite. All URLs must be
  valid `http://` or `https://` addresses. Duplicate URLs and invalid URLs are
  rejected; clicking a bookmark or its title opens it in a new tab, and each
  row has a **Copy URL** action that copies the URL to the clipboard. Includes
  client-side search, Type/Category/Tag/Favorite filters, and favicons fetched
  server-side once per origin (direct `/favicon.ico` first, then the page's
  `<link rel="icon">`/`apple-touch-icon`), cached locally permanently on
  success with a 24-hour retry window for failures, and type-based fallback
  icons. Favorite bookmarks are also
  listed in a **Favorite Bookmarks** card on the Dashboard.

- **Vault** (`/tools/vault`) — store files locally with automatic metadata
  extraction (File Name, Type, Size, Created Date as upload timestamp, and Last
  Modified Date from the original file). Files are stored in `<dataDir>/vault/`
  with metadata in SQLite. Supports drag-and-drop or file-picker uploads (up to
  50 MB per file), nested folders with rename/move/delete (files without a
  folder stay under All Files, including after a folder is deleted), free-form
  tags with rename/delete management and
  multi-tag filtering, file notes, favorites/pinning (favorites sort first and
  can be filtered, and are listed in a **Favorite Vault Files** Dashboard card),
  search, type filters, sorting, preview/details, download,
  delete confirmation, and bulk move/tag/delete. Manual backup/restore includes
  Vault file binaries. The Dashboard includes an **Open Projects** card listing active, non-completed projects.

- **Chat** (`/tools/chat`) — chat with the AI provider selected in **Settings → AI → Chat Provider** and the configured **AI Model** in the **OpenRouter** card (or DeepSeek **Chat Model**). Supports multiple persisted threads (new chat, rename, pin, delete), streaming responses with stop generation, edit & resend (auto-checkpoint before truncating), editable AI plans with approval, conversation checkpoints (restore in place with safety checkpoint, or branch to a new thread), context usage panel, queued follow-up messages while a response is streaming, and a collapsible Chain of Thought trace (provider `reasoning_content` plus plan/tool/source steps). Attach existing **Vault** files, include notes from the **Notes** tool, or upload local documents as context (txt/md/csv/json/log/pdf/docx text extraction, no OCR) with Source cards. Toggle **Web** per thread to enable web tools: when Chat Provider is **DeepSeek**, Chat follows DeepSeek's Web Tools API using model `deepseek-flash` with server tools `deepseek_web_search` and `deepseek_read_url` (no separate web search key needed; server tool progress, citations, and multi-turn `server_tool_calls` are preserved). When Chat Provider is **OpenRouter**, Web uses real `web_search` and `web_fetch` function tools via Tavily or Firecrawl (selected in **Settings → AI → Web Search** with a locally stored masked API key); other tool cards are UI-only scaffolding. Chat threads/messages/checkpoints/attachments live in SQLite and are included in backups.

- **Projects** (`/tools/projects`) — manage multiple projects with title, optional description, project objectives, stakeholders, start date, due date, status (Initiate, In-Progress, On-Hold, Completed), auto-calculated progress average, archive/unarchive, search/filter/sort, and CSV/XLSX export. Each project has its own page with a collapsible **Project Details** card, **Tasks** (categorized tasks with start/due dates, 0–100% progress, notes, attachments, dependencies, and milestones), **Gantt chart** (ReUI Gantt with day-to-year scales, zoom, drag/resize bars, dependency arrows, milestone diamonds, and connector dragging/click-to-delete), **Kanban board**, and **Notes** (dated plain-text notes with clickable links, newest first; archived projects are read-only). Project and task attachments support 5 files × 5 MB; detail exports include Project details, Tasks, and Notes. Project **Ask** opens a right-side AI chat grounded only in that project’s details, objectives, tasks, milestones, notes, and extracted attachment text, with persisted per-project threads, streaming answers, Chain of Thought, typed source cards, and follow-up suggestions; project data is indexed automatically with the configured embeddings provider and included in **Re-embed All** under **Settings → AI**.

All tools appear in the sidebar Apps group and in **Settings → Apps**, where
each can be enabled or disabled (disabling hides it and blocks its direct URL).
**Settings → Backup** downloads a complete consistent SQLite backup
(`supertools-backup-<timestamp>.db`) and can restore a validated backup with
confirmation; the current database is saved automatically to
`backups/pre-restore-<timestamp>.db` before replacement, and the app reloads
after a successful restore.

**Settings → AI** configures the app's two AI providers: **OpenRouter** and
**DeepSeek**. The **OpenRouter** card holds the shared OpenAI-compatible Base
URL (default `https://openrouter.ai/api/v1`), API key, **Embedding Model**
(used for EMS note search and indexing), and **AI Model** (used by the Chat
tool and EMS Ask when Chat Provider is OpenRouter, instead of the Embedding
Model). The **DeepSeek** card configures the DeepSeek Base URL, masked API
key, **Chat Model**, Save, and Test Connection. A **Chat Provider** selector
chooses which provider the Chat tool and EMS Ask use (DeepSeek or OpenRouter),
and a **Web Search** card supports **Tavily** or **Firecrawl** for OpenRouter
Chat web tools (provider, provider-specific Base URL, masked API key, Save,
Test Connection, Clear saved key); DeepSeek Chat uses DeepSeek's built-in web
tools with `deepseek-flash` when Web is enabled. Each model field can retrieve
available models from the provider after an API key is entered.

## Adding a tool

1. **Server:** create `apps/server/src/tools/<id>/index.ts` exporting a
   `ToolModule` (add a `register(app)` Fastify plugin for its `/api` routes) and
   add it to `apps/server/src/tools/registry.ts`. Routes are mounted under
   `/api/tools/<id>`. Add any schema changes as a new numbered `.sql` file in
   `apps/server/src/db/migrations/`.
2. **Web:** create `apps/web/src/tools/<id>/` with a default-exported component
   and add a lazy entry (including its Lucide `icon`) to
   `apps/web/src/tools/registry.ts`. The sidebar Apps group, Dashboard app
   count, Settings Apps toggles, and router pick it up automatically.
