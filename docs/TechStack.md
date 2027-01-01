# SuperTools — Technology Stack

Reference for what the project is built with and why. Versions are the ones
installed and verified in `package-lock.json` at the time of writing (Milestone 1,
Node 24.16.0, npm 11.13.0). Milestone plan and architecture: [`Milestone.md`](Milestone.md).
Agent-facing conventions: [`../AGENTS.md`](../AGENTS.md).

## Summary

| Layer | Technology | Version | Role |
|---|---|---|---|
| Runtime | Node.js | 24.16+ (`engines: ">=24.16"`, `.node-version` = `24.16.0`) | Runs the server TypeScript directly via type stripping; also compatible with Node 26 LTS |
| Language | TypeScript | 7.1.2 | Everywhere — server, web, shared types; strict mode |
| Package manager | npm workspaces | 11.13.0 | Monorepo layout (`apps/*`, `packages/*`) |
| Backend framework | Fastify | 5.12.10 | HTTP API + plugin encapsulation (one plugin per tool) |
| Static serving | `@fastify/static` | 11.0.0 | Serves the built web app (`apps/web/dist`) in production mode |
| Database | SQLite via built-in `node:sqlite` | Node built-in | Local single-file DB; driver class `DatabaseSync`; no native module |
| Frontend | React | 19.3.1 | UI components |
| Routing (web) | React Router (`react-router-dom`) | 7.18.8 | Layout shell + lazy-loaded tool routes |
| Build tool (web) | Vite | 8.4.6 | Dev server with HMR and `/api` proxy; production bundle |
| React plugin | `@vitejs/plugin-react` | 6.4.0 | React JSX transform / Fast Refresh |
| Styling | Tailwind CSS + shadcn/ui (`base-nova`, Base UI) | 4.3.5 / 4.24.1 | Tailwind v4 via `@tailwindcss/vite`; shadcn components styled by CSS-variable theme tokens |
| Drag and drop | `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` | 6.3.1 / 10.0.0 / 3.2.2 | Accessible pointer, touch, and keyboard sorting for the Tasks table and Board view |
| Markdown | `react-markdown`, `remark-gfm`, `@tailwindcss/typography` | 10.1.0 / 4.0.1 / 0.5.20 | Renders Notes preview with GitHub Flavored Markdown; Tailwind Typography prose styles map to semantic color tokens |
| AI chat elements | `@shadcn/react`, `shiki` | 0.3.1 / 4.8.3 | shadcn AI Elements primitives: Message Scroller for Ask threads, plus code-block highlighting utilities |
| Command menu | `cmdk` | 1.1.1 | Accessible command palette powering the shadcn `Command` menu and keyboard filtering |
| CSV parsing | `csv-parse` | 7.0.3 | Server-side robust CSV parsing for EMS bulk employee import (quoted fields, BOM, blank lines) |
| Attachment text extraction | `pdf-parse`, `mammoth` | 2.4.5 / 1.13.1 | Server-side PDF and DOCX text extraction for EMS note attachments (no OCR) |
| AI embeddings | OpenAI-compatible HTTP API via built-in `fetch` | — | Server-side embeddings for employee notes and semantic search; Float32 BLOB vectors with JS cosine similarity (no vector extension) |
| Spreadsheet export | `fflate` | 0.8.4 | Client-side ZIP creation for the EMS XLSX (Office Open XML) export; CSV export needs no dependency |
| Fonts | `@fontsource-variable/archivo-narrow` (headings), `@fontsource-variable/inter` (UI), `@fontsource/chakra-petch` (app title), `@fontsource-variable/jetbrains-mono` (code) | 6.0.1 | Self-hosted fonts bundled by Vite; no Google Fonts request |
| Tests | Vitest | 5.1.2 | Server tests only; drives Fastify via `app.inject()` |
| Dev orchestration | `concurrently` | 10.1.0 | Runs server + web dev processes together from the root `dev` script |
| Type check | `tsc --noEmit` (TypeScript 7.1.2) | — | `typecheck` script in each workspace; no emit anywhere |

## Workspaces

npm workspaces, declared in the root `package.json` as `apps/*` and `packages/*`.

| Package | Path | Depends on | Notes |
|---|---|---|---|
| `@supertools/server` | `apps/server` | `fastify`, `@fastify/static`, `csv-parse`, `pdf-parse`, `mammoth`, `@supertools/shared`; dev: `@types/node`, `vitest` | Fastify 5, ESM (`"type": "module"`) |
| `@supertools/web` | `apps/web` | `react`, `react-dom`, `react-router-dom`, `@base-ui/react`, `@shadcn/react`, `shiki`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `react-markdown`, `remark-gfm`, `fflate`, `shadcn`, `lucide-react`, `class-variance-authority`, `cn`, the Fontsource packages, `@supertools/shared`; dev: `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `@tailwindcss/typography`, `tw-animate-css`, `@types/react`, `@types/react-dom` | React 19 + Vite + Tailwind v4 + shadcn/ui + AI Elements + dnd-kit + Markdown |
| `@supertools/shared` | `packages/shared` | none | **Types only** — `exports` points straight at `src/index.ts`; import with `import type` only |

Dev tooling at the root: `typescript`, `concurrently`.

## Runtime and architecture

- **Local-first, single user, UI-only login gate (server-verified password, no
  server-side session auth).** One Fastify process bound to `127.0.0.1:4310`
  (`PORT` / `HOST` env vars override). No CORS plugin — dev and production are
  both same-origin. Passwords are verified by `POST /api/auth/verify` against a
  salted `scrypt` hash in SQLite (`admin_credentials`); the default
  `admin` / `supertools@2810` works until changed in Settings. `/api/*` remains
  unauthenticated and the signed-in flag stays in `sessionStorage`.
- **Dev mode** (`npm run dev`): Fastify (`node --watch src/server.ts`, no build
  step) + Vite dev server on `5173` (`strictPort`), with Vite proxying `/api` to
  `http://127.0.0.1:4310`.
- **Production-style mode** (`npm run build && npm start`): `vite build` emits
  `apps/web/dist`; Fastify serves it with `@fastify/static` and an SPA fallback
  (`index.html` for non-`/api` GET/HEAD routes; `/api/*` stays JSON 404). Single
  process at `http://127.0.0.1:4310`.
- **Server TypeScript execution:** Node's native type stripping runs `.ts`
  directly — no `tsx`, `ts-node`, or server build output. Consequences:
  erasable syntax only (no `enum`, `namespace` with runtime code, parameter
  properties); relative imports must include the `.ts` extension;
  `verbatimModuleSyntax` requires `import type`. `npm run build` only
  typechecks and builds the web app.
- **Web imports** use Vite/bundler resolution (extensionless, `moduleResolution:
  "bundler"`). Don't copy the server's `.ts`-extension style into `apps/web`.
- **Web app shell:** shadcn `SidebarProvider` / `Sidebar` (`variant="floating"`,
  `collapsible="icon"`) with rounded floating corners, no shadow, a subtle
  ring, and a matching mobile sheet; brand icon, collapsible Apps
  tree group, centered icon rail with active-dot indicator, footer version
  label (the GitHub release tag from `/api/updates/check`, falling back to
`v<currentVersion>` from `/api/health`) plus icon-only theme/sign-out buttons;
lazy
  Dashboard/Settings/tool routes; and a `Suspense` skeleton
  fallback. The shell uses semantic `sidebar` and `background` tokens;
  light-mode page canvas stays `#FFFFFF`. Sidebar collapsed state is written to
  the `sidebar_state` cookie and read on initial layout mount.
- **Settings:** shadcn `Tabs` with **My Settings** (admin password change:
  current/new/confirm, 12+ chars with letter, number, and special character),
  **Apps** (per-tool `Switch` toggles backed by `/api/settings/apps`), and
  **AI** (the app's two AI providers: an **OpenRouter** card with shared
  OpenAI-compatible Base URL (default `https://openrouter.ai/api/v1`), API
  key, **Embedding Model** for semantic search and note indexing, and **AI
  Model** used by the Chat tool and EMS Ask when Chat Provider is OpenRouter,
  Save, Test Connection, Clear saved API key, and Re-embed All Notes backed
  by `/api/ai/*`; a **DeepSeek** card with Base URL, masked API key, **Chat
  Model**, Save, Test Connection, and Clear saved API key backed by
  `/api/ai/deepseek/*`; and a **Chat Provider** card with a DeepSeek or
  OpenRouter dropdown (stored internally as `openai_compatible`) with Save and
  Test Connection backed by `/api/ai/chat/*`, where OpenRouter resolves the
  OpenRouter card's Base URL/API key/`ai_model` and falls back to legacy
  `ai_chat_settings` OpenAI fields only when the OpenRouter card has none),
  a **Web Search** card (Tavily/Firecrawl for OpenRouter Chat web tools;
  DeepSeek Chat uses its built-in `deepseek_web_search`/`deepseek_read_url`
  server tools with `deepseek-flash` instead), and a **Backup** tab for full
  SQLite download/restore
  backed by `/api/settings/backup` and `/api/settings/restore`, and a
  **Shortcuts** tab for customizing shell keybindings backed by
  `/api/settings/shortcuts` (see below). All
  model fields offer **Retrieve Models** via `POST /api/ai/models`
  (`GET <Base URL>/models` with inline or scoped saved key, sorted/deduplicated
  model IDs, key redaction; auto-triggers when an API key input blurs and can
  be clicked manually) to populate a selectable model list.
  `AppSettingsContext` shares enabled state with the sidebar,
  Dashboard count, and tool route guard; disabled tools render the designed
  404 page (with **Open Settings** and **Back to Dashboard** actions) on direct
  URLs.
- **Tasks tool (id `todos`):** first registered tool (`/tools/todos`, API
  `/api/tools/todos`, label **Tasks**). Uses shadcn `Table`, `Dialog`,
  `AlertDialog`, `Select`, `Textarea`, `Badge`, `Checkbox`, `Card`, and `Button`
  primitives. The **Tasks** screen lists active items only; completing a task
  removes it from Tasks and adds it to the **Logbook** (Done-only screen with
  Completed Date in `dd/mm/yyyy`). Table rows and the Board view use `@dnd-kit`
  (`DndContext`, `SortableContext`, `useSortable`, `useDroppable`,
  `DragOverlay`) — no external Kanban library. Board columns are based on
  **Progress** (Open, In Progress, Pending, On-Hold); dragging between columns
  updates progress, and cards have a Done checkbox to complete tasks. The table
  omits the Notes column and shows Progress; attachments are represented by a
  paperclip icon beside Task Title with a tooltip for the attachment count
  (`TodoAttachmentCount`). Clicking Task Title opens Edit Task without an
  underline. Task Title and Priority are marked mandatory; submit is disabled
  while Task Title is blank, and while Todo Date is later than Due Date (inline
  FieldError on Todo Date plus server validation). Notes URLs are auto-linked (`TodoNotes.tsx`) with
  `target="_blank"` and `rel="noopener noreferrer"` in the dialog link preview
  and Board cards. Table and board dragging is enabled only in **Manual** sort
  mode.
  Search matches title, notes, or tags; filters/sorts are client-side;
  create/edit/delete/reorder persist via the server API. Task
  attachments (up to 5 files, 5 MB each) are stored as SQLite BLOBs in
  `todo_attachments` via base64 JSON upload and served by a download route.
- **Notes tool (id `notes`):** second registered tool (`/tools/notes`, API
  `/api/tools/notes`, label **Notes**, placed after Tasks). Split two-pane
  layout: left list of saved notes (compact rows with title, date, tags and
  inline pin/delete actions, no content preview), right editor. Uses shadcn `Textarea`,
  `Input`, `Field`, `Badge`, `Button`, `AlertDialog`, `ToggleGroup`,
  `Empty`, `Skeleton`, and `Alert` primitives. Notes autosave via a 700ms
  debounce with serialized PATCH requests and flushes on blur, note switch,
  Edit/Preview switch, New Note, mobile Back, unmount/navigation, and window
  blur/visibility changes; status shows **Saving…**, **Saved HH:MM**, or
  **Unable to save** with **Retry**. The right editor pane uses a white
  background and border in light mode (`bg-white border-white`) for a clean
  writing surface and `dark:bg-card dark:border-border` in dark mode. Search
  (title/content/tags, plus tag
  prefix tokens `#tag`, `tag:tag`, `tags:tag`; multiple tag filters combine
  with AND), single active tag filter, and Pinned/Notes grouping are
  client-side; pin toggles
  save immediately without changing `updated_at`. Notes are stored in
  `notes` + `note_tags` (migration `0006_notes.sql`) with cascade delete;
  delete always requires an `AlertDialog` confirmation. Markdown preview uses
  `react-markdown` + `remark-gfm` inside Tailwind Typography prose; the
  `@tailwindcss/typography` plugin is loaded in `apps/web/src/index.css` and
  its `--tw-prose-*` variables plus pre/code/table styles are mapped to
  semantic tokens so light/dark themes work automatically. Mobile uses
  list → editor navigation with Back.
  The header **Export** button exports the selected note only: it flushes
  autosave first, then opens a dialog with **MD**, **DOCX**, and **PDF**
  choices. `POST /api/tools/notes/:id/export` (`{ format }`, server module
  `apps/server/src/tools/notes/export.ts`) returns a single file named
  `notes-<sanitized title>.<ext>` (reserved filename characters replaced,
  blank titles fall back to `Untitled Note`). Exports include the note title,
  tags, and rendered Markdown body without EMS-only Employee Details or Todos
  sections, reusing the EMS Markdown/DOCX/PDF renderers.
- **EMS tool (id `ems`):** third registered tool (`/tools/ems`, API
  `/api/tools/ems`, label **EMS**, description “Employee Management System.”,
  `IdCardIcon`, placed after Notes). Uses existing shadcn `Dialog`,
  `AlertDialog`, `Select`, `Input`, `Field`, `Table`, `Tabs`, `Badge`,
  `Button`, `Alert`, `Empty`, and `Skeleton` primitives. Active/Archived tabs
  with counts, client-side search (full legal name, AKA, Employee ID, email),
  Status/Department/Team filters (Team narrows to the selected department),
  and sortable columns. Add/Edit/Manage Lists/Bulk Add/Export/Remove dialogs.
  **Export** opens a `ToggleGroup` format chooser (CSV / XLSX) and exports the
  current filtered/sorted result client-side with employee details only,
  including Archived and Archived At (`Archived At` as `dd/mm/yyyy`); notes are
  not included. CSV escaping handles commas/quotes/newlines and adds a UTF-8
  BOM with one row per employee. XLSX is generated as Office Open XML parts
  (workbook, styles, and one `Employees` worksheet with styled frozen header
  rows, auto-filter and column widths) zipped with `fflate`, producing
  `ems-employees-YYYY-MM-DD.csv` / `.xlsx`; the button is disabled when no
  employees match. Clicking an employee name opens the detail route
  `/tools/ems/employees/:employeeId` (pencil still edits); EMS list state lives
  in URL query params so Back preserves tab, search, filters, and sort.
  Employee notes (dated `DD/MM/YYYY` input stored ISO, managed note type,
  required Positive/Neutral/Negative sentiment, optional title, required
  Markdown body with Edit/Preview, up to 5 attachments × 5 MB) are created via
  an explicit Save dialog, edited/deleted with confirmation, filtered, and
  searched by Keyword or Semantic search. Note types are managed in Manage
  Lists and deletion is blocked while referenced. The detail page shows
  employee details with Edit, Archive/Restore, and Remove actions; archiving
  keeps notes and removing cascades notes/attachments/chunks.
  Employees are stored in `employees` referencing `departments` and `teams`
  (migration `0007_ems.sql`); Department/Team names are unique
  case-insensitively and deletes are blocked while referenced. Employee ID is
  unique case-insensitively across active and archived records; Email is
  format-validated only. Birth Date is validated `DD/MM` (stored `DD/MM`);
  Date Joined is validated `DD/MM/YYYY`, stored as ISO, displayed
  `dd/mm/yyyy`. Status is Hired, Probation (active, amber badge), PIP
  (active, cobalt badge), or Terminated; Terminated auto-archives, editing back
  to Hired, Probation, or PIP restores, and Restore on a Terminated employee
  sets Hired. Bulk Add posts CSV
  text parsed server-side with `csv-parse`; validation is all-or-nothing with
  row-level errors returned in `ApiError.errors` (the template endpoint serves
  headers-only CSV; departments/teams are never auto-created); valid rows
  insert in one transaction and Terminated rows import archived.
- **EMS notes and AI:** migrations `0009_ems_notes.sql` adds seeded
  `note_types` (Milestone, Ticket Review, Feedback, Performance),
  `employee_notes`, `note_attachments` (BLOB data + extraction metadata), and
  `note_chunks` (Float32 BLOB embeddings with model/dimensions); cascade delete
  flows from employees → notes → attachments/chunks, while note-type delete is
  restricted. `0010_ai_settings.sql` stores a singleton AI configuration row
  (`base_url`, `api_key`, `embedding_model`, `updated_at`). Server modules under
  `apps/server/src/ai/`: settings masking/validation, OpenAI-compatible
  embeddings provider (batches of 64, 30s timeout, key redaction), attachment
  extraction (`txt`/`md`/`markdown`/`csv`/`json`/`log` UTF-8, PDF via
  `pdf-parse`, DOCX via `mammoth.extractRawText`; no OCR), chunking (~1000
  chars, 150 overlap, max 200 chunks), Float32 vector encoding/cosine
  similarity, a concurrency-1 background `EmbeddingService` queue (resumes
  pending/failed notes on startup, drains on `preClose`, marks failures without
  blocking saves), and semantic search (query embedding + JS cosine similarity
  restricted to the current model). `GET/PUT /api/ai/settings`,
  `POST /api/ai/test`, and `POST /api/ai/reembed` live in `app.ts`; the API key
  is stored locally, never logged, and only returned masked. Without saved AI
  settings notes fail with “AI provider is not configured.” and no network
  request is made.
- **Bookmarks tool (id `bookmarks`):** fourth registered tool
  (`/tools/bookmarks`, API `/api/tools/bookmarks`, label **Bookmarks**,
  `BookmarkIcon`). Table/list view with row actions, favorites (sort first,
  then title), client-side search over title/URL/category/tags, and
  Type/Category/Tag/Favorite filters. Fields: required Title, URL, Type,
  Category; Login Type dropdown (`MS SSO`, `FreeIPA`, `Normal Login`; stored
  as `loginType` `ms_sso`/`freeipa`/`normal_login`, default `normal_login`);
  optional Tags (max 20 × 32 chars) and Favorite. Types and
  Categories are managed lists in the **Manage Lists** dialog: types are seeded
  with Internal Tool, Confluence, and Website; categories are seeded with
  General. Both can be added, duplicate names are rejected case-insensitively,
  and deleting a referenced item is blocked (409). Bookmark URLs (including
  Internal Tool web-app links) must be valid `http://` or `https://` addresses;
  relative paths are not supported. Duplicate URLs are rejected (409) using
  normalized comparison. Clicking a title or row opens a new tab; Edit/Delete
  are separate and Delete requires confirmation. Bookmark favicons are fetched
  server-side per origin: direct `<origin>/favicon.ico` first, then the origin
  page's `<link rel="icon">`/`shortcut icon` (with `apple-touch-icon` as a
  secondary candidate), validated as image bytes with 1 MB image / 256 KB HTML
  limits and 6s timeouts. Valid icons are cached in SQLite permanently (never
  auto-expire); failures use a 24-hour negative cache. Fallback icons
  (`WrenchIcon`/`FileTextIcon`/`GlobeIcon`) remain, with no third-party
  favicon service. The Dashboard
  has a **Favorite Bookmarks** card listing all star-marked bookmarks with
  new-tab links, loading/empty/error states, and an **Open Bookmarks** link.
  Data lives in `bookmark_types`, `bookmark_categories`, `bookmarks`, and
  `bookmark_tags` (migrations `0014_bookmarks.sql`, `0015_bookmark_types.sql`,
  and `0020_bookmark_login_type.sql`).
- **Projects tool (id `projects`):** seventh registered tool (`/tools/projects`,
  `/api/tools/projects`, label **Projects**, `FolderKanbanIcon`). Migration
  `0035_projects.sql` stores projects, tasks, separate project milestones,
  task dependencies, and project/task attachments (BLOB, max 5 × 5 MB, cascade
  delete). Project progress is the rounded average of task percentages; status
  auto-maps 0% → Initiate, 1–99% → In-Progress, 100% → Completed, with manual
  On-Hold recalculated on task progress/add/delete changes. Project list
  supports URL-backed search, status/due-date filters, sorting, CRUD dialogs,
  and CSV/XLSX export; detail pages have Tasks (grouped by optional category; cards show status),
  Gantt, and Kanban tabs; Kanban columns follow task status (Open, On-Going, On-Hold, Pending, Completed). Tasks have start/due dates (Start ≤ Due), 0–100% progress,
  notes, attachments, milestone flag, and same-project dependencies with
  server-side cycle rejection. Separate milestones render as diamonds. Gantt
  uses copied ReUI Base UI Gantt components (`src/components/reui/gantt/`,
  `date-fns`, `@date-fns/tz`, `react-day-picker`) with Cobalt & Slate styling,
  drag/resize scheduling via `onEventUpdate`, progress fills, dependency
  arrows, and copied-source extensions for bar `data-event-id`, connector drag
  handles, clickable dependency hit paths, and selected connector deletion.
  Detail export writes CSV or XLSX with Project and Tasks sheets plus
  attachment filenames.
- **Backup and restore:** Settings → **Backup** (manual only) downloads a
  consistent SQLite snapshot via `node:sqlite` `backup()` as
  `supertools-backup-<timestamp>.db`. Restore uploads a raw
  `application/octet-stream` file (200 MB limit), validates SQLite header,
  `PRAGMA integrity_check`, required SuperTools tables, and
  `schema_migrations`, then saves the current database to
  `<dataDir>/backups/pre-restore-<timestamp>.db`, stops embeddings, swaps and
  reopens the database, reapplies pragmas and pending migrations, and starts a
  fresh `EmbeddingService` (rollback from safety backup on failure;
  in-memory DBs reject restore). UI includes confirmation `AlertDialog`,
  inline errors, and reloads after restore.
- **EMS Ask chat:** employee detail has an **Ask** button beside **Add Note**
  opening a right-side `Sheet` with shadcn AI Elements (`message-scroller`,
  `message`, `bubble`, `input-group`, `trace`): persisted multiple threads per
  employee, New Chat, thread picker, delete confirmation, streaming answers,
  retrieval-only Chain of Thought steps, cited note cards, starter prompts, and
  model-generated follow-up suggestions. Server routes under
  `/api/tools/ems/employees/:id/ask/threads` use SSE (`steps`, `sources`,
  `delta`, `suggestions`, `done`, `error`); `ask.ts` requires both the selected
  chat provider and embeddings, retrieves top relevant chunks strictly filtered
  by route employee (including attachment extract chunks, capped per note and
  by context budget), and uses a strict grounded prompt that also includes the
  route employee’s profile details (name, AKA, ID, email, department, team,
  birth date, joined date, status, archived state/date), with only supplied
  details and notes, professional/neutral tone, and “I'm not sure based on this
  employee's details and notes.” when uncertain. Chat streaming/connection uses `apps/server/src/ai/chat-provider.ts`
  for OpenAI-compatible chat completions and streaming SSE parsing. Data lives
  in `ai_chat_settings`, `ems_ask_threads`, and `ems_ask_messages`
  (migrations `0017_ai_chat_settings.sql`, `0018_ems_ask.sql`, and
  `0033_ai_model.sql`); OpenRouter chat (stored as `openai_compatible`)
  resolves the OpenRouter card's Base URL/API key/`ai_model`, with legacy
  `ai_chat_settings` OpenAI fields kept only as fallback when the OpenRouter
  card has no settings or no saved model.
- **Chat web tools:** OpenRouter threads with Web enabled use local
  `web_search`/`web_fetch` function tools through Tavily or Firecrawl
  (Settings → AI → Web Search, SSRF-hardened fetch with size/timeout caps).
  DeepSeek threads with Web enabled follow DeepSeek's Web Tools guide:
  requests use model `deepseek-flash` with server tools
  `{type:'deepseek_web_search'}` and `{type:'deepseek_read_url'}`, require no
  external Web Search key, map `server_tool_event` progress and final
  `server_tool_calls`/`annotations` into Tools/Sources/trace, and persist raw
  `server_tool_calls`/`annotations` on assistant messages (migration
  `0034_chat_deepseek_web.sql`) so multi-turn requests pass prior
  `server_tool_calls` back unchanged.
- **Shortcuts and Command Menu:** global `ShortcutHandler` inside the
  authenticated layout binds customizable platform-aware **primary** (Cmd on
  macOS, Ctrl elsewhere) shortcuts from `ShortcutSettingsContext`: defaults
  **Cmd/Ctrl+B** (Sidebar), **Cmd/Ctrl+Shift+L** (Light/Dark), and
  **Cmd/Ctrl+K** (Command Menu). Bindings persist in SQLite
  `shortcut_settings` via `GET/PUT /api/settings/shortcuts`
  (`apps/server/src/settings/shortcuts.ts`) with validation (primary or Alt
  required, unique combinations, single-character/F1–F12 key). Settings →
  **Shortcuts** captures the next key combination in capture phase (Esc
  cancels), updates live, shows inline errors, and resets to defaults.
  Header/sidebar tooltips and the header **Search** trigger show current
  bindings via `<Kbd>`. The menu uses shadcn `Command` inside `Dialog` (`cmdk`)
  with common **Navigate** entries (Dashboard, Settings, enabled Apps),
  screen-registered commands via a stable `CommandRegistryContext`
  (`useRegisterScreenCommands`) for Dashboard (Open Tasks/Open Bookmarks/favorite
  bookmarks), Settings tabs (URL-controlled `?tab=` sync), EMS list actions,
  and employee-detail actions. On EMS routes it fetches employees and searches
  name/AKA/ID/email/department/team, opening detail with preserved `fromSearch`
  state. Disabled apps are excluded and shortcuts do not run on `/login`.
- **App Update:** Settings → **Updates** (tab before Backup; URL `?tab=updates`)
  checks GitHub Releases for public repo `keithkeekw/SuperTools` via
  `GET /api/updates/check` (in-memory 10-minute cache; `?force=1` bypasses)
  using `apps/server/src/update/github.ts` and semantic version comparison
  against `APP_VERSION` from `apps/server/package.json`. Manual confirmation
  starts `POST /api/updates/install` `{ version }`; the background install is
  observed through `GET /api/updates/status`
  (`downloading` → `verifying` → `extracting` →
  `installing_dependencies` → `backing_up` → `activating` → `restarting`, or
  `error`). The updater downloads `supertools-<version>.zip` over HTTPS
  (HTTP allowed only for localhost tests), verifies SHA-256 from the release
  `.sha256` asset or GitHub asset digest, safely extracts with `fflate`
  (path traversal/size/file-count checks, required files, package version
  match), runs `npm ci --omit=dev --ignore-scripts --no-audit --no-fund` in
  the staged version folder, backs up SQLite to
  `backups/pre-update-<version>-<timestamp>.db`, atomically moves the version
  to `<dataDir>/updates/versions/<version>`, and spawns the detached
  `restart-helper.mjs` with `updates/pending.json`. The helper waits for the
  old PID to exit, writes `updates/current.json` pointing at the active
  `activeDir`, starts the new server detached (logs in
  `updates/logs/server-<version>.log`), and polls `/api/health` for the
  expected version. If the new server fails or exits, it kills it, restores
  the previous `current.json` and pre-update DB backup, restarts the previous
  server, and logs to `updates/logs/restart-<version>.log`. Root `npm start`
  uses `scripts/launch.mjs`, which starts `updates/current.json`'s installed
  version when present and falls back to the local checkout. `server.ts`
  passes `dataDir/host/port/onRestart` and closes after a short delay so the
  helper can take over. The UI card polls status, switches to `/api/health`
  polling during restart, reloads automatically when the new version answers,
  and displays rollback/error states. `UpdateCheckProvider` /
  `useUpdateCheck` (`apps/web/src/settings/UpdateCheckContext.tsx`) centralizes
  the authenticated-shell update check (on mount, hourly background refresh,
  and manual refresh from the Updates tab); the sidebar footer next to
  GitHub release tag label (from the update check, falling back to
  `v<currentVersion>` from `/api/health`) renders a cobalt `Update` pill link to
  `/settings?tab=updates` whenever `updateAvailable` is true.
  `.github/workflows/release.yml`
  publishes tag-driven releases (checks all workspace versions match the tag,
  runs typecheck/tests/build, zips source + built web UI without
  `node_modules`, writes SHA-256, and creates the GitHub Release). Source zip
  plus `npm ci --omit=dev` on the target is preferred over per-OS bundled
  `node_modules`: one artifact works for macOS/Windows, platform-specific
  optional native packages resolve correctly, and Node/npm are already
  required. `SUPERTOOLS_UPDATE_API_BASE_URL` overrides the GitHub API base URL
  for local tests.
- **Main content width:** the authenticated content column uses
  `max-w-screen-2xl` (1536px) with responsive padding so wide tables (such as
  Tasks and EMS), the Dashboard cards, and the Notes split view have room to
  breathe on large screens.

## Typography

All fonts are **self-hosted** via Fontsource packages in `@supertools/web` and
imported in `apps/web/src/main.tsx`; Vite bundles the `.woff2` files into
`apps/web/dist`, so the app needs no network access to Google Fonts (fits the
local-first model). Tailwind v4 theme variables in `apps/web/src/index.css`
expose them as utilities:

| Utility | Font | Used for |
|---|---|---|
| `font-sans` | **Inter** (`@fontsource-variable/inter`, 100–900) | UI and body text; default on `html` |
| `font-heading` | **Archivo Narrow** (`@fontsource-variable/archivo-narrow`, 400–700) | `h1`, `h2`, `h3` |
| `font-title` | **Chakra Petch** (`@fontsource/chakra-petch`) | App title / brand marks (login, sidebar header, top-bar page label) |
| `font-mono` | **JetBrains Mono** (`@fontsource-variable/jetbrains-mono`) | `code`, `pre` |

Each stack falls back to Inter and then the system sans-serif stack; `font-mono`
falls back to the system monospace stack.

## Color palette

The UI uses the **Cobalt & Slate** palette: neutral slate ink and surfaces for
readability, with a crisp cobalt accent reserved for primary actions, active
navigation, focus rings, and highlights. Two ramps are defined as Tailwind v4
theme colors in `apps/web/src/index.css` (`@theme`); the semantic tokens in
`:root` and `.dark` use the palette's exact light/dark values.

| Step | `cobalt-*` | `slate-*` |
|---|---|---|
| `50` | `#eff6ff` | `#f8fafc` |
| `100` | `#dbeafe` | `#f1f5f9` |
| `200` | `#bfdbfe` | `#e2e8f0` |
| `300` | `#93c5fd` | `#cbd5e1` |
| `400` | `#60a5fa` | `#94a3b8` |
| `500` | `#3b82f6` | `#64748b` |
| `600` | `#2563eb` | `#475569` |
| `700` | `#1d4ed8` | `#334155` |
| `800` | `#1e40af` | `#1e293b` |
| `900` | `#1e3a8a` | `#0f172a` |
| `950` | `#172554` | `#020617` |

Semantic tokens:

| Semantic token | Light | Dark |
|---|---|---|
| `background` | `#FFFFFF` | `#080e1a` |
| `card`, `sidebar` | `#f5f7fb` | `#101a2c` |
| `popover` (elevated surface) | `#f5f7fb` | `#152238` |
| `foreground` (and card/popover/sidebar text) | `#0f172a` | `#f4f7fb` |
| `primary` / `primary-foreground` | `#2563eb` / `#ffffff` | `#6ea8fe` / `#081120` |
| `secondary` / `secondary-foreground` | `#e8eef7` / `#0f172a` | `#152238` / `#f4f7fb` |
| `muted` / `muted-foreground` | `#eef2f8` / `#475569` | `#152238` / `#9aabc2` |
| `accent` / `accent-foreground` | `#dbeafe` / `#1e3a8a` | `#17335f` / `#dbeafe` |
| `destructive` | `#b91c1c` | `#f87171` |
| `success` / `warning` | `#15803d` / `#b45309` | `#4ade80` / `#fbbf24` |
| `border` / `input` / `ring` | `#dde3ec` / `#dde3ec` / `#2563eb` | `#263750` / `#263750` / `#6ea8fe` |
| `chart-1` … `chart-5` | `#93c5fd`, `#60a5fa`, `#3b82f6`, `#2563eb`, `#1d4ed8` | `#93c5fd`, `#6ea8fe`, `#60a5fa`, `#3b82f6`, `#2563eb` |
| `sidebar-primary` / `sidebar-primary-foreground` | `#2563eb` / `#ffffff` | `#6ea8fe` / `#081120` |
| `sidebar-accent` / `sidebar-accent-foreground` | `#dbeafe` / `#1e3a8a` | `#17335f` / `#dbeafe` |
| `sidebar-border` / `sidebar-ring` | `#dde3ec` / `#3b82f6` | `#263750` / `#6ea8fe` |

Readability: light-mode primary text is about **17.85:1** on white, secondary
text about **7.58:1**, and primary cobalt buttons/links about **5.17:1** (WCAG
AA for normal text, near AAA for body copy). Dark mode ("Midnight Cobalt") uses
a deeper canvas with lifted surfaces and luminous accent: primary text is about
**17.96:1**, secondary text about **8.25:1**, and primary accent about
**7.99:1** on the background; muted text on cards is about **7.44:1**.

Usage rules:

- Build components with **semantic utilities** (`bg-background`, `bg-card`,
  `text-foreground`, `text-muted-foreground`, `bg-primary`, `border-border`,
  `ring-ring`, etc.) so light/dark mode and future palette changes stay
  automatic. Generated shadcn components already follow this rule.
- Use direct `cobalt-*` / `slate-*` utilities only for local effects that need a
  specific shade outside the semantic roles, such as the login hero gradient
  scrim and the `FlickeringGrid` canvas color.
- **Intentional patterns:** (1) the light-mode `background` stays pure white
  (`#FFFFFF`); (2) the login card overrides `bg-card` with
  `bg-white dark:bg-card`, keeping it white in light mode and palette-backed in
  dark mode; (3) the Notes editor pane similarly uses white background and
  border in light mode (`bg-white border-white`) and `dark:bg-card
  dark:border-border` in dark mode; (4) destructive red, success green, and
  warning amber are reserved for status/validation and remain visually distinct
  from the cobalt accent.

## Data layer

- **Engine:** SQLite through Node's built-in `node:sqlite` (`DatabaseSync`).
  Chosen over `better-sqlite3` because there is no native module to compile —
  no Visual Studio Build Tools issues on Windows. (In Node 26, `DatabaseSync`
  is a deprecated alias of `Database`.)
- **Pragmas:** WAL mode, `foreign_keys = ON`, `busy_timeout`.
- **Location:** OS user-data dir resolved in `apps/server/src/paths.ts` —
  macOS `~/Library/Application Support/SuperTools/`, Windows
  `%LOCALAPPDATA%\SuperTools\`, Linux `$XDG_DATA_HOME/SuperTools` or
  `~/.local/share/SuperTools`. `SUPERTOOLS_DATA_DIR` overrides it (tests use a
  temp dir). The DB file is never stored in the repo.
- **Migrations:** numbered `.sql` files in `apps/server/src/db/migrations/`
  (`0001_init.sql` for `app_meta`; `0002_auth_and_app_settings.sql` for
  `admin_credentials` and `tool_settings`; `0003_todos.sql` for `todos` and
  `todo_tags`; `0004_todo_attachments.sql` for `todo_attachments`;
  `0005_todo_progress.sql` for the task `progress` column;
  `0006_notes.sql` for `notes` and `note_tags`;
  `0007_ems.sql` for `departments`, `teams`, and `employees`;
  `0008_ems_probation_status.sql` rebuilds `employees` to add `probation` to
  the status CHECK constraint; `0009_ems_notes.sql` for `note_types`,
  `employee_notes`, `note_attachments`, and `note_chunks`;
  `0010_ai_settings.sql` for `ai_settings`; `0011_ems_note_status.sql` adds
  `employee_notes.status` with Backlog/Ongoing/Pending/Completed;
  `0012_todo_ems_note.sql` adds `todos.ems_note_id`;
  `0013_tool_settings_position.sql` adds `tool_settings.position` for sidebar app
  order; `0014_bookmarks.sql` for `bookmark_categories`, `bookmarks`, and
  `bookmark_tags`; `0015_bookmark_types.sql` for `bookmark_types` and the
  `bookmarks.type_id` FK; `0016_deepseek_settings.sql` for the singleton
  `deepseek_settings` row; `0017_ai_chat_settings.sql` for chat provider
  selection and OpenAI-compatible chat config; `0018_ems_ask.sql` for
  `ems_ask_threads` and `ems_ask_messages`; `0019_shortcut_settings.sql` for
  customizable shortcut bindings; `0020_bookmark_login_type.sql` adds
  `bookmarks.login_type` with MS SSO/FreeIPA/Normal Login validation and
  `normal_login` default; `0021_ems_pip_status.sql` rebuilds `employees` to add
  `pip` to the status CHECK constraint; later migrations add Vault, Chat, web
  search, backup/update, login background, favicon cache, and
  `0033_ai_model.sql` adds `ai_settings.ai_model`), applied in filename order one
  transaction per file and tracked in `schema_migrations`. The migration runner
  disables foreign-key enforcement during each migration (so parent-table
  rebuilds do not cascade-delete child rows), runs `PRAGMA foreign_key_check`
  before commit, and re-enables foreign keys afterward. Never edit an applied
  migration.
- **Query style:** plain SQL with prepared statements; no ORM.

## Tooling and scripts

Root scripts (from `package.json`):

| Script | What runs |
|---|---|
| `npm run dev` | `concurrently` → `node --watch src/server.ts` and `vite` |
| `npm run build` | `npm run typecheck` then `vite build` (web only) |
| `npm start` | `node scripts/launch.mjs` (starts installed updated version from `current.json` when present, else local `apps/server/src/server.ts`) |
| `npm run typecheck` | `tsc --noEmit` in every workspace that defines it |
| `npm test` | `vitest run` in workspaces with a test script (server only) |

- **No linter or formatter** is configured (no ESLint, Prettier, Biome, or
  EditorConfig-driven tooling beyond the editor settings file).
- **Release CI only:** `.github/workflows/release.yml` runs on `v*` tags to
  typecheck/test/build, package `supertools-<version>.zip` +
  `.sha256`, and publish a GitHub Release. Local Playwright smoke tests exist
  (`npm run test:e2e`) but are not wired into GitHub Actions; no general
  PR/test CI, Docker, or server bundler.
- **TypeScript config** (`tsconfig.base.json`): `target`/`lib` ES2024,
  `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
  `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`,
  `verbatimModuleSyntax`, `isolatedModules`, `erasableSyntaxOnly`, `noEmit`.
  Web adds `DOM` libs, `jsx: react-jsx`, `moduleResolution: bundler`, and
  `allowImportingTsExtensions`.

## Testing

- **Vitest 5** (`apps/server/test/`). Tests drive the app through
  `buildApp({ logger: false })` and `app.inject()` — no port is opened.
- Each test file creates a temp DB directory (`mkdtempSync`) and removes it in
  `afterEach`.
- Current coverage: `/api/health`, `/api/tools`, unknown API 404, SPA fallback
  and static asset serving, migration idempotency, default/new password
  verification and change validation/persistence, app visibility toggles and
  persistence, Tasks create/validation/edit/delete/tag cascade, attachment
  upload/download/removal/validation/cascade, manual reorder persistence, and
  Notes create/validation/update/tag replacement/pin ordering/updated_at
  behavior/cascade delete/persistence, and EMS department/team CRUD and delete
  constraints, employee create/edit/archive/restore/delete/validation,
  Probation and PIP status, Terminated auto-archive and rehire/probation/PIP restore,
  Employee ID uniqueness including
  archived, duplicate email allowance, CSV template, all-or-nothing bulk
  import with row errors, flexible headers, and persistence across reopen;
  AI settings defaults/masking/key retention/clear, Test Connection and key
  redaction, note-type CRUD and delete guards, employee note validation/CRUD,
  attachment extraction statuses/download/limits, bulk notes, cascade delete,
  background embedding status, mocked-provider embeddings, semantic search
  ranking/filters, model-change needs-re-embed, re-embed-all, and retry; and
  Bookmarks type/category seeding, CRUD and delete guards, bookmark
  CRUD/tags/favorites, login type (MS SSO/FreeIPA/Normal Login) default,
  update, and validation, URL validation, normalized duplicate rejection, and
  delete behavior; shortcut settings defaults/validation/conflict rejection and
  persistence across restart; app update version parsing/comparison, GitHub
  release metadata + caching/force refresh/no-release handling, safe zip
  extraction (directory entries, traversal, version mismatch), checksum
  verification, staged dependency install/backup/pending restart payload,
  install concurrency rejection, and bad-checksum failure without scheduling
  restart; full SQLite backup download snapshot validation, restore
  with safety backup/rollback, server usability after restore, and invalid
  file rejection; DeepSeek settings defaults/masking/key retention/clear and
  chat-completion connection tests with key redaction; provider model list
  retrieval with inline/saved key fallbacks, deduplication, and redaction; chat
  provider selection and OpenAI-compatible chat settings; Ask thread
  CRUD/scoping/cascade;
  required chat+embeddings setup errors; and mocked streaming RAG tests
  verifying employee-only context, grounded system prompt, provider switching,
  sources, retrieval steps, suggestions, and persisted history.
- **Playwright** (`e2e/`, `playwright.config.ts`): `npm run test:e2e` builds
  the web app, starts the app on `127.0.0.1:4399` with a temporary data folder
  (`scripts/start-e2e-server.mjs`), and runs smoke tests for sign-in/redirect,
  Notes autosave/preview, Tasks, Bookmarks (using the app's own origin to avoid
  external requests), Settings tabs, Command Menu, theme toggle, and mobile
  overflow. It uses installed Chrome by default (`PLAYWRIGHT_CHANNEL` overrides)
  and never touches the real data folder.
- Outbound HTTP reads use `apps/server/src/http.ts` bounded body readers
  (`readResponseBytesLimited` / `readResponseTextLimited`) with size limits for
  provider JSON/errors, chat JSON, GitHub update metadata, checksums, and update
  archives; bookmark favicon HTML/image fetches have separate strict limits.
- No component/unit tests for web code yet.

## Platform support

- Target: **macOS and Windows** on the same Node version (24.16+).
- Server code uses `node:path` and OS-aware data dirs; no hardcoded path
  separators.
- npm scripts avoid POSIX-only syntax (no `FOO=bar cmd`, `rm`, `cp`); use
  `concurrently` / `cross-env` (not yet installed) / Node scripts if env vars
  are needed.
- Line endings normalized to LF via `.gitattributes` (`* text=auto eol=lf`).
- Verified on macOS only; Windows smoke testing is still pending (including the
  update restart helper/launcher and `npm ci --omit=dev` path). Scripts/spawns
  use Node APIs, `npm.cmd` with `shell` on Windows where needed, `windowsHide`,
  and no POSIX-only npm scripts; the Playwright launcher is cross-platform Node.

## Deliberately not used

| Not used | Reason |
|---|---|
| Electron / installer | App is opened in the browser against a local server |
| `better-sqlite3` | Native module; built-in `node:sqlite` avoids build-tool issues on Windows |
| ORM (Prisma, Drizzle, etc.) | Plain SQL + prepared statements is enough for now |
| `@fastify/cors` | No cross-origin access; same-origin only, no auth surface |
| `tsx` / `ts-node` / server bundler | Node 24.16+ type stripping runs server `.ts` directly |
| ESLint / Prettier | None configured in this repo |
| Jest | Vitest chosen for ESM/TypeScript fit with Vite |
| Real auth sessions / accounts / cloud sync | Single user per machine; `/login` is a UI gate with server-verified password, while sessions stay browser-side and `/api/*` is unauthenticated |
