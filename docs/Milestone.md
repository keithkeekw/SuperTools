# SuperTools — Milestone Plan

## 1. Context

SuperTools is a local-first web application that hosts multiple tools. It is
started as a local service on a single machine (macOS or Windows) and used
through a browser on the same machine.

Decisions confirmed with the user:

| Topic | Decision |
|---|---|
| Architecture | Local server + browser |
| Distribution | Start the service, open the browser (no installer, no Electron) |
| Users | Single user per machine |
| Auth | UI-only login gate at `/login` (default credentials `admin` / `supertools@2810`); password verified by the server against a salted hash, but there is no server-side session auth. See Milestones 2–3 and §4. |
| Language | TypeScript |
| Tools | To be built later; scaffold must make adding tools trivial |

## 2. Confirmed Stack

| Concern | Choice | Notes |
|---|---|---|
| Runtime | Node.js 24.16+ (developed/tested on 24.16.0; compatible with Node 26 LTS) | Runs erasable TypeScript natively (type stripping, no build step for the server). Ships `node:sqlite` (Stable in Node 26; 1.2 Release candidate in Node 24, but the API used here works on both). |
| Frontend | React + Vite + TypeScript | Current stable React; `@vitejs/plugin-react`. |
| Backend | Fastify + TypeScript | Plugin encapsulation maps cleanly onto "tools". |
| Database | SQLite via built-in `node:sqlite` | No native module → no Visual Studio Build Tools / prebuilt binary issues on Windows. Driver class is `DatabaseSync` (available on Node 24.16+; in Node 26 it is a deprecated alias of `Database`). `better-sqlite3` is unnecessary since we are not packaging inside Electron. |
| Packages | npm workspaces | Built into npm; identical on macOS and Windows. |
| Routing (web) | React Router | Lazy-loaded tool routes. |
| Tests | Vitest + `fastify.inject()` | Temp-dir SQLite file per test run. |
| Port | `127.0.0.1:4310` default | Overridable via `PORT` env var. |

## 3. Project Layout

```
SuperTools/
├─ package.json            # workspaces + root scripts (dev, build, start, typecheck, test)
├─ tsconfig.base.json
├─ .node-version           # 24.16.0  (+ "engines": ">=24.16" in package.json)
├─ .gitattributes          # * text=auto eol=lf
├─ .editorconfig
├─ .gitignore
├─ apps/
│  ├─ server/              # Fastify + node:sqlite
│  │  ├─ package.json
│  │  ├─ tsconfig.json
│  │  └─ src/
│  │     ├─ server.ts      # entry: loads app, listens on 127.0.0.1:4310
│  │     ├─ app.ts         # buildApp(): plugins + routes (testable via app.inject)
│  │     ├─ paths.ts       # per-OS data dir resolution (SUPERTOOLS_DATA_DIR override)
│  │     ├─ ai/            # AI settings, embedding provider, extraction, chunking, vectors, queue, semantic search
│  │     ├─ update/        # GitHub release check, archive verification/staging, detached restart helper
│  │     ├─ db/
│  │     │  ├─ open.ts     # openDatabase(): pragmas, migration run
│  │     │  ├─ migrate.ts  # numbered .sql runner, schema_migrations table
│  │     │  └─ migrations/ # 0001..0021 (init, auth/settings, todos, attachments, progress, notes, ems, probation, ems notes, ai settings, note status, todo note link, tool order, bookmarks, bookmark types, deepseek settings, ai chat settings, ems ask, shortcut settings, bookmark login type, ems PIP status)
│  │     └─ tools/         # each tool = folder exporting a Fastify plugin
│  │        ├─ todos/      # Tasks repository + API routes (id: todos)
│  │        ├─ notes/      # Notes repository + API routes (id: notes)
│  │        ├─ ems/        # EMS repository, CSV import, notes, semantic search + API routes (id: ems)
│  │        └─ bookmarks/  # Bookmarks repository + API routes (id: bookmarks)
│  └─ web/                 # React + Vite
│     ├─ package.json
│     ├─ tsconfig.json
│     ├─ vite.config.ts    # server.proxy: /api → http://127.0.0.1:4310
│     ├─ index.html
│     └─ src/
│        ├─ main.tsx
│        ├─ App.tsx        # /login route, RequireAuth guard, app layout
│        ├─ api.ts         # thin fetch wrapper around /api
│        ├─ auth/AuthContext.tsx  # UI-only sign-in, session flag, remembered username
│        ├─ assets/login-hero.webp
│        ├─ components/
│        │  ├─ app-sidebar.tsx   # sidebar header/groups/Apps/footer icons
│        │  ├─ page-skeleton.tsx # route + Dashboard loading skeletons
│        │  └─ ui/               # shadcn/ui components
│        ├─ hooks/use-mobile.ts
│        ├─ pages/
│        │  ├─ LoginPage.tsx     # split-screen login page
│        │  ├─ DashboardPage.tsx # real API/app-count overview
│        │  ├─ SettingsPage.tsx  # My Settings + Apps + AI + Shortcuts + Updates + Backup tabs
│        │  └─ NotFoundPage.tsx  # 404 for unknown/disabled apps
│        ├─ tools/registry.ts
│        └─ tools/         # each tool = lazy-loaded route/component
│           ├─ todos/      # Tasks table/board/logbook tool (label: Tasks)
│           ├─ notes/      # Notes split-pane Markdown tool (label: Notes)
│           ├─ ems/        # Employee Management System tool + employee detail/notes (label: EMS)
│           └─ bookmarks/  # Bookmarks link directory tool (label: Bookmarks)
└─ packages/
   └─ shared/              # shared TS types between server and web
      ├─ package.json
      ├─ tsconfig.json
      └─ src/index.ts
```

## 4. Architecture

### Runtime modes

- **Dev** (`npm run dev`): Fastify on `127.0.0.1:4310` + Vite on `5173`, run
  together with `concurrently`. Vite proxies `/api` → `http://127.0.0.1:4310`,
  so no CORS setup is needed.
- **Production** (`npm run build && npm start`): `vite build` outputs
  `apps/web/dist`; Fastify serves it with `@fastify/static` plus an SPA fallback
  (`setNotFoundHandler` → `index.html` for non-`/api` paths). One process, one
  URL: `http://127.0.0.1:4310`.

### Security posture (local-only; UI gate with server-verified password)

- Do **not** register `@fastify/cors`. Dev is same-origin through the Vite proxy;
  prod is same-origin through Fastify. Since `/api/*` is unauthenticated,
  cross-origin isolation is the main protection: cross-origin sites cannot read
  API responses or send JSON POSTs.
- Bind strictly to `127.0.0.1` (never `0.0.0.0`): keeps Windows Firewall quiet
  and nothing on the LAN can reach the app.
- The `/login` page remains a **UI gate**, not session authentication: the
  signed-in flag lives in `sessionStorage` and `/api/*` remains reachable
  without signing in. Remember Me stores only the username in `localStorage`.
  Password verification now happens on the server (`POST /api/auth/verify`)
  against a salted `scrypt` hash in SQLite; the default `admin` /
  `supertools@2810` password is used only until the admin changes it in
  Settings. The password is never bundled into the frontend JavaScript.
- Optional hardening (later): reject requests whose `Host` header is not
  `127.0.0.1` / `localhost` to prevent DNS rebinding.

### Server TypeScript execution

- Run `.ts` directly with Node type stripping (Node 24.16+ / 26): `node --watch src/server.ts`.
- Constraints: erasable syntax only (no `enum`, `namespace` with runtime code,
  parameter properties) and relative imports must include the `.ts` extension.
- Type checking is separate: `tsc --noEmit` (root `typecheck` script).
- If path aliases are ever wanted, swap `node` for `tsx` — small change.

### Data layer

- **Location**: `~/Library/Application Support/SuperTools/` on macOS,
  `%LOCALAPPDATA%\SuperTools\` on Windows, resolved in `paths.ts`.
  Overridable via `SUPERTOOLS_DATA_DIR` (tests use a temp dir). Never inside the
  repo, never in a cloud-synced Documents/Desktop folder.
- **Pragmas**: WAL mode, `foreign_keys = ON`, `busy_timeout`.
- **Migrations**: small runner that applies numbered `.sql` files in a
  transaction and records them in a `schema_migrations` table. Tools later add
  their own migration files.
- **Query layer**: plain SQL with prepared statements and typed row helpers in
  `packages/shared`. No ORM for now.
- **Lifecycle**: close the database on `SIGINT` / `SIGTERM`.

### Multi-tool extensibility

- **Backend**: each tool is a folder `apps/server/src/tools/<id>/` exporting a
  Fastify plugin registered under `/api/tools/<id>`. Encapsulation keeps each
  tool's hooks and validation isolated.
- **Frontend**: `apps/web/src/tools/registry.ts` lists tools (`id`, `name`,
  `description`, `path`, lazy component); the sidebar Apps group, Dashboard
  app count, and Settings **Apps** tab read the registry. Enable/disable state
  is persisted server-side (`tool_settings`) and shared via
  `AppSettingsContext`; disabled tools are hidden from the sidebar and their
  direct routes render Page Not Found. React Router lazy-loads each enabled
  tool at its path. Adding a tool = two folders + two registry entries, no
  wiring changes.

### Cross-platform rules

- No shell-specific syntax in npm scripts (no inline `ENV=x`, no `rm -rf`); use
  `concurrently`, `cross-env` if env vars are needed, or Node-based scripts.
- All paths via `node:path`; never hardcode separators.
- LF line endings enforced via `.gitattributes` (`* text=auto eol=lf`).
- The SQLite file is never committed.
- Node version pinned via `.node-version` and `engines`.

## 5. Milestone 1 — Skeleton that runs end to end

**Status:** implemented and verified on macOS (Node 24.16.0). Windows smoke
test still to be run on a Windows machine.

Goal: a working local app shell on both macOS and Windows with a health-checked
API, a migrated SQLite database, and a React shell that lists tools (empty).

### Tasks

1. **Workspace scaffold**
   - Root `package.json` with `workspaces: ["apps/*", "packages/*"]` and scripts:
     `dev`, `build`, `start`, `typecheck`, `test`.
   - `tsconfig.base.json`, `.gitignore`, `.gitattributes`, `.editorconfig`,
     `.node-version` (24.16.0), root `README.md` with run instructions.
   - Install `concurrently` at the root.

2. **Shared package**
   - `packages/shared` exporting API types (e.g. `HealthResponse`,
     `ToolSummary`).

3. **Server (`apps/server`)**
   - `paths.ts`: resolve data dir per OS + `SUPERTOOLS_DATA_DIR` override.
   - `db/open.ts` + `db/migrate.ts`: open DB, set pragmas, run `.sql` migrations
     in a transaction, track in `schema_migrations`.
   - `db/migrations/0001_init.sql`: minimal first migration (e.g. an `app_meta`
     table).
   - `app.ts`: `buildApp({ dbPath })` registering a DB decorator and
     `/api/health` returning `{ status: "ok", version }`; `tools/` registry
     with an empty list endpoint `GET /api/tools`.
   - `server.ts`: listen on `127.0.0.1` + `PORT` (default 4310), graceful
     shutdown, clear error if the port is in use.
   - Vitest test: `app.inject({ method: "GET", url: "/api/health" })` using a
     temp DB directory; migration idempotency test (run twice, no error).

4. **Web (`apps/web`)**
   - Vite React-TS app, `vite.config.ts` with proxy `/api` → `http://127.0.0.1:4310`.
   - React Router with a layout shell and a home page.
   - Tool registry (`tools/registry.ts`) + home page rendering tools from the
     registry (empty state message for now) and calling `/api/health` via
     `api.ts` to show connection status.
   - `.tsx`/strict TypeScript.

5. **Production serving**
   - `@fastify/static` serving `apps/web/dist`; SPA fallback in
     `setNotFoundHandler` for non-`/api` GET requests.
   - Root `build`: `vite build` for web + `tsc --noEmit` typecheck (server runs
     from TS source directly).
   - Root `start`: `node apps/server/src/server.ts` (NODE_ENV=production via
     `cross-env` or a Node launcher).

### Acceptance criteria

- [ ] `npm install` succeeds from a clean clone with Node 24.16+ on macOS and Windows.
- [ ] `npm run dev` starts both processes; `http://localhost:5173` shows the
      shell, lists no tools, and reports API health "ok".
- [ ] `GET http://127.0.0.1:4310/api/health` returns `{ status: "ok", ... }`.
- [ ] The SQLite file is created in the OS data dir (or `SUPERTOOLS_DATA_DIR`),
      with `schema_migrations` populated; restarting does not re-run migrations.
- [ ] `npm run typecheck` and `npm test` pass.
- [ ] `npm run build && npm start` serves the built app at
      `http://127.0.0.1:4310`, including deep links (SPA fallback) and `/api/*`.
- [ ] No CORS plugin is registered; server listens only on `127.0.0.1`.

### Verification steps (run on both macOS and Windows)

1. `npm install`
2. `npm run dev` → open `http://localhost:5173`, confirm health + empty tool list.
3. `npm run typecheck && npm test`
4. `npm run build && npm start` → open `http://127.0.0.1:4310`, reload a deep
   link, hit `/api/health`.
5. Confirm the DB file exists in the expected OS-specific location and is not
   inside the repository (`git status` clean of DB files).

### Out of scope for Milestone 1

- Real tools, authentication, Electron packaging, ORM, CI pipelines, e2e tests.

## 6. Milestone 2 — Login page and application shell (UI-only gate)

**Status:** implemented and verified on macOS.

Goal: add a split-screen login page at `/login`, check the default credentials
in the browser, optionally remember the username, gate the app UI until
sign-in, and present the signed-in workspace in a collapsible sidebar shell
with Dashboard and Settings routes.

### Login requirements

- Built with shadcn/ui components (`Card`, `Field`, `Input`, `Checkbox`,
  `Alert`, `Button`) on the existing Tailwind CSS v4 theme and fonts.
- Split-screen desktop layout:
  - **Left:** the supplied Unsplash photo
    (`daniele-levis-pelusi-1UT5e8z0x-s-unsplash.jpg`, stored as an optimized
    `apps/web/src/assets/login-hero.webp`) inset in a rounded-corner frame, with
    a dark gradient scrim and overlay text: H1 **Welcome** and Lao Tzu's quote
    about anticipating difficult things while they are easy (attributed to Lao
    Tzu).
  - **Right:** a centered card with Username and Password fields, a
    **Remember Me** checkbox, and a **Sign In** button.
- Small screens stack the image hero above the form.
- Default credentials: username `admin`, password `supertools@2810` (username
  trimmed of surrounding whitespace; password compared exactly). Empty fields
  show inline errors; wrong credentials show "Invalid username or password."
- **Remember Me** stores only the username in `localStorage`
  (`supertools.login.rememberedUsername`); it never stores the password. A
  saved username pre-fills the form and checks the box on the next visit.
  Unchecking or signing in unchecked clears the saved username.
- Session state is kept in `sessionStorage` (`supertools.auth.signedIn`), so a
  reload stays signed in for that browser tab, while a new tab asks for
  sign-in again.
- `/login` lives outside the app `Layout`. Dashboard, Settings, tool routes, and
  the not-found route are wrapped in `RequireAuth`: signed-out visits redirect
  to `/login`. Sign-in always directs to the Dashboard (`/`), regardless of the
  originally requested route. Visiting `/login` while already signed in also
  redirects to `/`.
- The app shell includes a **Sign Out** action that clears the session flag and
  returns to `/login`.
- This is a client-side UI gate only and **not real authentication**; see §4.

### Application shell requirements

- Built with shadcn/ui `Sidebar` components using the floating variant with
  rounded corners and a palette-backed ring (mobile sheet included, no shadow).
  The light-mode page canvas stays pure white (`#FFFFFF`); cards,
  borders, and the sidebar use palette-backed semantic tokens in both themes.
  The visual language follows the supplied reference: a brand icon,
  bold brand title, muted icon-and-label nav rows with a highlighted active
  tile, and a section tree with a guide line and per-tool icons.
- The sidebar expands and collapses with the top-bar trigger button
  (`collapsible="icon"`). The collapsed/expanded choice persists across reloads
  via the `sidebar_state` cookie. When collapsed,
  the nav rail shows centered icons, an active icon tile with a top-right status
  dot, and tooltips; on small screens the sidebar opens as a sheet and closes
  after navigation.
- The sidebar header shows a brand icon, the application name
  **SuperTools**, and the slogan **Every Tool. One Workspace.** When collapsed,
  it shows the compact brand mark and the text is hidden.
- The first `SidebarGroup` contains **Dashboard** first and **Settings** second,
  with no group label. The next `SidebarGroup` has the collapsible group label
  **Apps** with a chevron.
- The Apps group lists frontend tools from `tools/registry.ts` automatically as
  tree items using each tool's registered icon (Tasks: checklist icon, Notes:
  notebook pen icon) in both expanded and collapsed sidebars. It shows the
  empty state **No Apps Yet** when no tools are registered.
- The `SidebarFooter` contains the dynamic version label (the GitHub release tag from the update check, falling back to `v<currentVersion>` from `/api/health`) on the left and
  two right-aligned icon buttons: the Light Mode / Dark Mode toggle and
  **Sign Out**. Both buttons keep tooltips and accessible labels; the version
  hides and the buttons stack vertically in the collapsed icon rail.
- `SidebarInset` contains a slim top bar with the sidebar trigger and the
  current page label.
- Every title, navigation label, button label, card title, and group label uses
  Title Case. Body copy, descriptions, validation messages, and the Lao Tzu
  quote remain in sentence case.

### Dashboard, Settings, and loading states

- `/` is the **Dashboard** route: a heading with a short workspace summary and
  cards showing only real data — API connection/version from `/api/health` and
  the number of installed apps from `tools/registry.ts`. No fake charts or
  placeholder metrics.
- `/settings` is a placeholder **Settings** route with a simple
  **No Settings Available Yet** card. Actual preference controls are out of
  scope.
- Dashboard and Settings are lazy-loaded alongside tool routes. The shell's
  `<Outlet />` is wrapped in `Suspense` with a content skeleton matching the
  heading-plus-cards layout.
- While the Dashboard health request is pending, a Dashboard skeleton replaces
  the data cards. Skeletons are rendered only for real loading work — no
  artificial delays — with `role="status"` and visually hidden loading text.
- The sidebar and top bar remain interactive during loading.

### Key files

- `apps/web/src/pages/LoginPage.tsx` — split-screen page, field validation,
  Remember Me handling.
- `apps/web/src/auth/AuthContext.tsx` — default-credential check, session flag,
  and remember-username storage helpers.
- `apps/web/src/assets/login-hero.webp` — optimized copy (2000×1334, WebP) of
  the supplied image.
- `apps/web/src/App.tsx` — `/login` route, `RequireAuth`, sidebar shell layout,
  lazy Dashboard/Settings/tool routes, top bar, not-found page.
- `apps/web/src/components/app-sidebar.tsx` — sidebar header, Dashboard and
  Settings group, Apps group, footer with theme and Sign Out icon buttons.
- `apps/web/src/components/page-skeleton.tsx` — reusable page and Dashboard
  loading skeletons.
- `apps/web/src/pages/DashboardPage.tsx` — real API connection and installed-app
  summary cards.
- `apps/web/src/pages/SettingsPage.tsx` — placeholder Settings page.
- `apps/web/src/components/ui/{field,checkbox,label,separator,alert}.tsx` —
  added with the shadcn CLI for the login page.
- `apps/web/src/components/ui/{sidebar,skeleton,tooltip,sheet}.tsx`,
  `apps/web/src/hooks/use-mobile.ts` — added with the shadcn CLI for the shell
  and loading states.

### Acceptance criteria

- [x] `/login` shows the split-screen layout on desktop and a stacked layout on
      mobile, with the hero image, H1 "Welcome", and the Lao Tzu quote visible.
- [x] Empty submit shows inline errors for both username and password.
- [x] `admin` / `supertools@2810` signs in and always lands on the Dashboard
      (`/`); any other credentials show an error.
- [x] Remember Me pre-fills only the username after sign-out/revisit; the
      password field stays empty and no password is written to storage.
- [x] Signed-out visits to app routes redirect to `/login`; signed-in visits to
      `/login` redirect to `/`.
- [x] Sign Out clears the session and returns to `/login` (with the remembered
      username prefilled when Remember Me was used).
- [x] The sidebar expands and collapses with the top-bar button, persists the
      choice after reload, and becomes a navigation-closing sheet on mobile.
- [x] The sidebar header shows the brand icon, SuperTools, and its
      slogan when expanded; the first group lists Dashboard then Settings; the
      collapsible Apps group shows No Apps Yet while the registry is empty.
      Collapsed icons are centered and the active item shows a status dot.
- [x] The sidebar footer contains right-aligned icon-only theme toggle and
      Sign Out buttons with tooltips and accessible labels.
- [x] Dashboard shows the live API version/connection status and installed-app
      count; Settings shows the placeholder card; both routes lazy-load.
- [x] Loading skeletons appear for delayed lazy routes and while `/api/health`
      is pending, then resolve without blocking the shell.
- [x] Navigation labels, page/card titles, and buttons use Title Case; the
      light-mode page background computes to `#FFFFFF`.
- [x] `npm run typecheck`, `npm run build`, and `npm test` pass, and browser
      checks show no new console errors.

### Verification steps

1. `npm run dev` → open `http://localhost:5173/login` (or `/`, which redirects
   there).
2. Submit empty, wrong, and valid credentials; confirm errors and redirect.
3. Sign in with Remember Me checked, sign out, and confirm the username is
   prefilled while the password is blank; repeat unchecked to confirm clearing.
4. Check desktop (≥1024px) and mobile widths for layout and image loading.
5. Confirm sidebar expand/collapse and reload persistence, the Dashboard →
   Settings group order, the Apps group label, and the right-aligned icon-only
   theme toggle and Sign Out footer buttons. On mobile, open the sidebar sheet
   and confirm it closes after navigation.
6. Navigate between Dashboard and Settings; confirm page-title labels and active
   states, check the Dashboard API/app-count cards, and verify skeletons while a
   lazy route or `/api/health` is delayed.
7. Toggle dark mode and back; confirm the light page background is `#FFFFFF`
   and palette tokens hold in both themes.
8. `npm run typecheck && npm test && npm run build`.

### Out of scope for Milestone 2

- Real authentication: server-side credential verification, password hashing,
  HTTP-only session cookies, protected `/api/*` endpoints, sign-up, password
  reset, user management, and multi-user accounts.
- Real Settings controls, dashboard charts or placeholder metrics, and tool
  pages beyond the empty Apps registry state.

## 7. Milestone 3 — Settings: password change and app visibility

**Status:** implemented and verified on macOS.

Goal: turn the Settings placeholder into two working tabs. **My Settings**
allows changing the admin password with server-side hashing and validation.
**Apps** lets the user enable or disable registered tools, controlling whether
they appear in the sidebar and are reachable by URL.

### Password requirements

- Store admin credentials in SQLite via `0002_auth_and_app_settings.sql`:

  - `admin_credentials`: single row with `password_hash`, `password_salt`, and
    `updated_at`; never stores plaintext.
  - Hash passwords with Node's built-in `crypto.scrypt`, a random salt, and
    `timingSafeEqual`.
  - Default `admin` / `supertools@2810` credentials remain valid until the
    password is changed; resetting the database restores the default.

- New API routes:

  - `POST /api/auth/verify` — verifies username and password against the stored
    hash (or the default when no password has been changed).
  - `POST /api/settings/password` — requires `currentPassword` and
    `newPassword`; verifies the current password, validates the new password
    on the server, and stores the new hash.
  - The web app no longer bundles the password in frontend JavaScript; the
    login page calls `/api/auth/verify` asynchronously.
  - These endpoints remain unauthenticated like the rest of `/api/*`; password
    changes are guarded by requiring the current password.

- Password validation (client and server):

  - Minimum 12 characters.
  - At least one letter.
  - At least one number.
  - At least one special (non-alphanumeric) character.
  - New password and confirmation must match.
  - Current password must be correct.
  - Inline validation messages use sentence case and appear when a rule is not
    met.

- Change Admin Password form fields: **Current Password**, **New Password**,
  **Confirm New Password**.

- On success: show a success message, clear the fields, and keep the user
  signed in. Future sign-ins use the new password; the old password is
  rejected.

### App visibility requirements

- Add a `tool_settings` table (`tool_id`, `enabled`, `updated_at`) where
  missing rows default to enabled.
- New API routes:

  - `GET /api/settings/apps` — returns registered apps with their enabled
    state.
  - `PUT /api/settings/apps/:toolId` — accepts `{ enabled: boolean }`,
    validates input, and persists the setting.

- Settings page uses shadcn `Tabs` with two tabs:

  - **My Settings** — the Change Admin Password card.
  - **Apps** — lists tools from `tools/registry.ts` with name, description,
    and a right-aligned `Switch` toggle. Includes loading skeletons, a
    retryable error state, and **No Apps Yet** when the registry is empty.

- Enabled apps appear in the sidebar Apps group; disabled apps are hidden.
- Changes update shared client state immediately so the sidebar reflects the
  new visibility without a reload.
- Disabled apps are blocked by direct URL: opening a disabled tool's route
  renders the designed 404 **Page Not Found** page with the app name, a
  message that it is disabled, and **Open Settings** / **Back to Dashboard**
  actions. Unknown routes use the same 404 design with the generic message.
- The Dashboard **Installed Apps** count reflects only enabled apps, matching
  the sidebar.
- All titles, tab labels, and buttons use Title Case; validation messages
  remain sentence case.
- Existing palette, floating sidebar, footer icon buttons, mobile sheet, dark
  mode, and light-mode `#FFFFFF` page background stay unchanged.

### Key files

- `apps/server/src/db/migrations/0002_auth_and_app_settings.sql` — credential
  and tool visibility tables.
- `apps/server/src/auth/password.ts` — password hashing, verification, and
  validation helpers.
- `apps/server/src/settings/app-settings.ts` — tool enabled-state read/write.
- `apps/server/src/app.ts` — auth verify, password change, and app settings
  routes.
- `packages/shared/src/index.ts` — request/response types for the new routes,
  including `ApiErrorResponse`.
- `apps/web/src/auth/AuthContext.tsx` — async server-verified sign-in.
- `apps/web/src/pages/LoginPage.tsx` — pending state and server error handling.
- `apps/web/src/pages/SettingsPage.tsx` — My Settings and Apps tabs.
- `apps/web/src/pages/NotFoundPage.tsx` — designed 404 page for unknown routes
  and directly-opened disabled apps, with a Magic UI `FlickeringGrid`
  background.
- `apps/web/src/components/ui/flickering-grid.tsx` — Magic UI flickering grid
  background component.
- `apps/web/src/settings/AppSettingsContext.tsx` — shared enabled-app state.
- `apps/web/src/api.ts` — API client helpers with server error messages.
- `apps/web/src/components/app-sidebar.tsx` — filter Apps by enabled state.
- `apps/web/src/pages/DashboardPage.tsx` — enabled app count.
- `apps/web/src/App.tsx` — app settings provider and disabled-tool route
  guard.
- `apps/web/src/components/ui/{tabs,switch}.tsx` — added with the shadcn CLI.

### Acceptance criteria

- [x] Settings shows **My Settings** and **Apps** tabs.
- [x] The password form enforces 12+ characters with a letter, number, and
      special character, and requires matching confirmation.
- [x] Incorrect current passwords and validation failures show clear inline
      messages; a valid change succeeds and keeps the user signed in.
- [x] After changing the password, signing out and back in works with the new
      password and fails with the old one.
- [x] Passwords are stored only as salted hashes in SQLite.
- [x] The Apps tab lists registered apps with working enable/disable toggles
      and shows **No Apps Yet** when the registry is empty.
- [x] Disabled apps disappear from the sidebar immediately and their direct
      routes render Page Not Found.
- [x] Dashboard Installed Apps shows only the enabled count.
- [x] `npm run typecheck`, `npm test`, and `npm run build` pass; browser checks
      show no new console errors.
- [x] `docs/TechStack.md` and `AGENTS.md` are updated for the new auth/settings
      architecture.

### Verification steps

1. `npm run dev` → sign in with the default credentials and open Settings.
2. On **My Settings**, submit the form with missing/short/invalid passwords and
   confirm the sentence-case validation messages appear; confirm a wrong current
   password shows an error; then change the password with a valid 12+ character
   password and confirm the success message appears without signing out.
3. Sign out and confirm the old password fails and the new password signs in.
4. On **Apps**, confirm **No Apps Yet** appears while the registry is empty;
   when a tool is registered, toggle it off and confirm it disappears from the
   sidebar, its direct URL renders Page Not Found, and the Dashboard count drops;
   re-enable it and confirm it returns.
5. Confirm sidebar expand/collapse, footer theme and Sign Out icon buttons,
   mobile sheet, dark mode, and light-mode `#FFFFFF` background still work.
6. `npm run typecheck && npm test && npm run build`.

### Out of scope for Milestone 3

- Additional admin usernames, sign-up, password reset/recovery, and multi-user
  accounts.
- Server-side sessions or protecting `/api/*` endpoints with authentication.
- Per-user app visibility or per-device settings.

## 8. Milestone 4 — Tasks tool (id: todos)

**Status:** implemented and verified on macOS.

Goal: add the first real tool, labeled **Tasks** (internal id `todos`), as a
vertical slice using the existing tool registry, Settings → Apps visibility
toggle, and SQLite migrations.

### Data & API

- Migration `0003_todos.sql` adds:
  - `todos` — id, title, notes, todo_date, due_date, priority (`high | medium |
    low`, default `medium`), status (`active | done`, default `active`),
    position, created_at, updated_at, completed_at.
  - `todo_tags` — normalized task tags with cascade delete.
- Migration `0004_todo_attachments.sql` adds `todo_attachments` (file name,
  MIME type, size, BLOB data) with cascade delete.
- Migration `0005_todo_progress.sql` adds `progress` (`open | in_progress |
  pending | on_hold`, default `open`).
- Server tool `apps/server/src/tools/todos/index.ts` mounted at
  `/api/tools/todos`:
  - `GET /` — list tasks ordered by manual position, including tags and
    attachment metadata.
  - `POST /` — create task; title required; validates lengths, dates, priority,
    tags, and attachments (up to 5 files, 5 MB each); assigns next position.
  - `PATCH /:id` — edit task fields, tags, status, add attachments, or remove
    attachment IDs.
  - `DELETE /:id` — delete task and cascade tags/attachments.
  - `GET /:todoId/attachments/:attachmentId` — download an attachment with its
    MIME type and filename.
  - `PUT /reorder` — persist full manual order in a transaction; rejects
    duplicate/stale IDs.
- Dates are date-only ISO values (`YYYY-MM-DD`) and display as **dd/mm/yyyy**.
- Server-side validation messages are sentence case; shared request/response
  types live in `packages/shared/src/index.ts`.

### Tasks UI

- Registered in both tool registries as `id: todos`, `name: Tasks`,
  description “Capture, organize, and track tasks.” at `/tools/todos`.
- **Top-level screens:** **Tasks** and **Logbook** tabs under the Tasks page.
  - **Tasks** lists active (not done) items only. Completing a task removes it
    from the Tasks list/board immediately and adds it to the Logbook.
  - **Logbook** shows all Done items only, with a **Completed Date** column
    (dd/mm/yyyy), search, priority filter, and sorting. Unchecking Done moves a
    task back to Tasks. Empty state is **No Completed Tasks Yet**.
- **Header & toolbar:** **New Task**, search by title, notes, or tags,
  **All Priorities / High / Medium / Low** filter, **Table / Board** view
  toggle, sort selector (**Manual**, Task Title, Todo Date, Due Date, Priority),
  direction toggle, and active task count.
- **Table view:**
  - Columns: drag handle, Done checkbox, Task Title, Todo Date, Due Date,
    Priority, Progress, Tags, Actions. Task Title takes a wide flexible column
    so titles fit, while Tags is a compact column with wrapping/truncated
    chips. Notes are not a table column (still
    editable and searchable). Attachments show as a paperclip icon beside the
    Task Title with a tooltip showing the attachment count (filenames remain in
    the edit dialog). Clicking Task Title opens the Edit Task dialog; the title
    never shows an underline.
  - Clicking sortable headers toggles ascending/descending; clicking a header
    switches away from Manual and disables drag.
  - Manual drag-and-drop row reordering with `@dnd-kit` keyboard, pointer, and
    touch sensors; order persists and merges correctly with active filters.
  - Done rows are muted/struck through; active overdue due dates show a
    destructive **Overdue** indicator.
  - Inline empty, no-results, loading skeleton, and retryable error states.
- **Board view:**
  - Built with `@dnd-kit` + shadcn primitives (no external Kanban library).
  - Columns are based on **Progress**: **Open**, **In Progress**, **Pending**,
    and **On-Hold**, using `useDroppable`, `SortableContext`, `useSortable`, and
    `DragOverlay`.
  - Manual dragging reorders within a column and moves cards between columns to
    update Progress; disabled while a column sort is active. A Done checkbox on
    each card completes the task and removes it from Tasks (it appears in
    Logbook).
  - Cards show title, notes preview, priority, due date with overdue state,
    attachment links, and tags with Edit/Delete actions.
- **Create/Edit dialog:**
  - shadcn `Dialog` with mandatory **Task Title** and **Priority** (marked with
    `*`; Priority defaults to Medium), Notes, Todo Date, Due Date, **Progress**
    select (Open, In Progress, Pending, On-Hold; defaults to **Open**),
    free-form tag chips, and an **Attachments** file input (up to 5 files, 5 MB
    each).
  - **Create Task / Save Changes** is disabled while a mandatory field is empty
    (Task Title blank/whitespace) or while **Todo Date** is later than **Due
    Date**; the Todo Date field shows an inline validation error (also enforced
    by the server).
  - URLs pasted into Notes are detected and rendered as clickable links that
    open in a new tab (`target="_blank"`, `rel="noopener noreferrer"`) below the
    textarea and in Board card notes previews.
  - Selected files show name/size and remove buttons; existing attachments show
    download links, can be marked for removal with Undo before saving.
  - Inline validation and server error display; pending save state.
- **Delete:** shadcn `AlertDialog` confirmation showing the task title.
- **Settings → Apps:** Tasks appears automatically with an enable/disable
  switch; disabling hides it from the sidebar, blocks `/tools/todos` with the
  disabled-app 404 page, and updates the Dashboard enabled-app count.

### Key files

- `apps/server/src/db/migrations/0003_todos.sql`
- `apps/server/src/db/migrations/0004_todo_attachments.sql`
- `apps/server/src/db/migrations/0005_todo_progress.sql`
- `apps/server/src/tools/todos/repository.ts`
- `apps/server/src/tools/todos/index.ts`
- `apps/web/src/tools/todos/TodosTool.tsx`
- `apps/web/src/tools/todos/TodoTable.tsx`
- `apps/web/src/tools/todos/TodoBoard.tsx`
- `apps/web/src/tools/todos/TodoDialog.tsx`
- `apps/web/src/tools/todos/TodoDeleteDialog.tsx`
- `apps/web/src/tools/todos/useTodos.ts`
- `apps/web/src/tools/todos/todo-utils.ts`
- `apps/web/src/components/ui/{dialog,alert-dialog,select,textarea,badge,dropdown-menu,table}.tsx`

### Acceptance criteria

- [x] Tasks is registered in the sidebar, Dashboard count, and Settings → Apps
      under the label **Tasks** (id `todos`).
- [x] Tasks can be created with required title and optional notes, dates,
      priority, progress, tags, and file attachments; defaults are
      Medium/Active/Open.
- [x] Progress drop-down offers Open, In Progress, Pending, On-Hold; new tasks
      default to Open.
- [x] Tasks can be edited and deleted with confirmation.
- [x] Attachments can be added, downloaded from the table/board/dialog, removed,
      and are cascade-deleted with the task.
- [x] Search matches task title, notes, or tags; Status and Priority filters
      combine with search and show a clearable no-results state.
- [x] Tasks screen lists active items only; completing a task removes it from
      Tasks immediately and adds it to Logbook.
- [x] **Logbook** screen shows only Done items with Completed Date (dd/mm/yyyy),
      search/filter/sort, and an empty state; unchecking Done reopens a task.
- [x] Table columns sort ascending/descending; Manual sort is the default.
- [x] Manual table drag reordering persists; drag is disabled during column
      sorting.
- [x] Board view uses `@dnd-kit` + shadcn primitives; columns are Open, In
      Progress, Pending, and On-Hold; dragging between columns updates Progress;
      Done checkbox completes the task.
- [x] Table omits the Notes column; attachment count appears as a paperclip
      icon beside Task Title with a count tooltip.
- [x] Clicking Task Title (no underline) opens the Edit Task dialog.
- [x] Task Title and Priority are marked mandatory; Create/Save is disabled
      until Task Title is filled.
- [x] URLs pasted into Notes render as clickable links that open in a new tab.
- [x] Dates display as dd/mm/yyyy; active overdue tasks are highlighted.
- [x] Disabling Tasks in Settings removes it from the sidebar, blocks direct
      URLs, and updates the Dashboard count.
- [x] `npm run typecheck`, `npm test` (13 server tests), and `npm run build`
      pass; browser checks show no page errors.

### Verification steps

1. `npm run dev` → sign in and open **Tasks** from the sidebar.
2. Create a task with title only, then one with notes, dates, priority, tags,
   and an attachment; confirm defaults and list rendering.
3. Edit a task, complete it via checkbox (confirm it leaves Tasks), and delete a
   task via confirmation.
4. Search title/notes/tags, combine Priority filters, clear filters, and test
   each sortable column plus Manual sort.
5. Drag a table row with the keyboard or pointer; reload and confirm order
   persists. Confirm drag handles disable under column sorting.
6. Switch to **Board**; confirm Open/In Progress/Pending/On-Hold columns, drag
   a card between columns to change Progress, drag within a column, and complete
   a card via checkbox; confirm it disappears from Tasks.
7. Open **Logbook**; confirm Done items, Completed Date format, search/filter,
   and reopening a task removes it from the Logbook and returns it to Tasks.
8. Toggle **Tasks** off in **Settings → Apps**; confirm sidebar hiding, blocked
   `/tools/todos`, and Dashboard count change; re-enable it.
9. Check light/dark themes, mobile layout, and run
   `npm run typecheck && npm test && npm run build`.

### Out of scope for Milestone 4

- Recurring tasks, reminders/notifications, attachments, subtasks
- Multiple lists/projects or multi-user collaboration
- Server-side pagination/filtering
- Tag management or tag-based filtering
- Undo-after-delete
- Persisting view/sort preferences across reloads

## 9. Milestone 5 — Notes tool (id: notes)

**Status:** implemented and verified on macOS.

Goal: add **Notes** as the second registered tool — a simple Markdown note
taking tool with a split master/detail layout, explicit autosave status,
tags, pinning, search, and delete confirmation.

### Data & API

- Migration `0006_notes.sql` adds:
  - `notes` — id, title (max 200 chars; blank shown as **Untitled Note**),
    content (Markdown, max 200,000 chars), pinned (`0 | 1`), created_at,
    updated_at.
  - `note_tags` — normalized tags with cascade delete and position ordering.
  - Indexes on pinned/updated ordering and tag lookup.
- Server tool `apps/server/src/tools/notes/index.ts` mounted at
  `/api/tools/notes`:
  - `GET /` — list notes including tags, pinned first then most recently
    updated.
  - `POST /` — create note (blank title/content, unpinned, no tags).
  - `PATCH /:id` — partial update of `title`, `content`, `tags`, `pinned`.
    Pin-only updates keep `updated_at` unchanged; title/content/tag changes
    refresh it.
  - `DELETE /:id` — permanently delete and cascade tags.
- Tags are normalized like Tasks (trimmed, case-insensitive dedupe, max 20
  tags, max 32 characters each).
- Shared types live in `packages/shared/src/index.ts`; server messages are
  sentence case.

### Notes UI

- Registered in both tool registries as `id: notes`, `name: Notes`,
  description “Write and organize Markdown notes.” at `/tools/notes`, placed
  after Tasks so the sidebar Apps order is Tasks → Notes.
- **Layout:** two-pane workspace — left pane lists saved notes, right pane is
  the editor with a white background and border in light mode (palette-backed
  in dark mode). On mobile, the list is shown first; tapping a note opens a
  full-width editor with a **Back** button.
- **Left list:**
  - Search matches title, content, and tags (client-side). Tag prefix tokens
    (`#work`, `tag:work`, `tags:work`) match tags starting with the given
    prefix; multiple tag tokens combine with AND and with free-text search.
  - Tag chips on each row filter the list to one active tag; tag filter and
    search combine, with **Clear Filters** in the no-results state.
  - Notes are grouped into **Pinned** (first) and **Notes**, each ordered by
    most recently updated.
  - Compact rows show pin indicator, title, dd/mm/yyyy updated date, tags,
    and inline pin/unpin and delete actions. Note content is not previewed in
    the list.
  - Empty states: **No Notes Yet** and **No Notes Found**.
- **Editor pane:**
  - Title input, **Tags** chip editor (Enter/comma adds, Backspace removes),
    and **Edit / Preview** `ToggleGroup`.
  - Autosave status: **Saving…**, **Saved HH:MM**, or **Unable to save** with
    **Retry**.
  - **New Note** creates an **Untitled Note** immediately and focuses the
    title.
  - **Delete Note** / row delete open an `AlertDialog` confirmation showing
    the note title; deletion is permanent.
  - **Preview** rendered with `react-markdown` + `remark-gfm` and Tailwind
    Typography (headings, lists, tables, task lists, strikethrough, code
    blocks, autolinks). Links open in a new tab
    (`target="_blank"`, `rel="noopener noreferrer"`).
- **Autosave:** 700ms debounce after edits; flushed on blur, note switch,
  Edit/Preview switch, New Note, mobile Back, unmount/navigation, and
  window blur/visibility changes. Saves are serialized per note; switching
  or creating waits for pending saves and stays on the note with an error
  if saving fails so drafts are not lost.
- **Pinning:** pin/unpin from list rows and editor toolbar; optimistic update
  with rollback and error alert; saved immediately without changing
  `updated_at`.
- **Settings → Apps:** Notes appears automatically with an enable/disable
  switch; disabling hides it from the sidebar, blocks `/tools/notes` with the
  disabled-app 404 page, and updates the Dashboard enabled-app count.

### Export Notes

- Header **Export** button exports the selected note only; disabled when no
  note is selected. It flushes autosave first and opens a dialog with **MD**,
  **DOCX**, and **PDF** format choices.
- `POST /api/tools/notes/:id/export` (`{ format }`, server module
  `apps/server/src/tools/notes/export.ts`) renders the title, tags, and body
  without EMS Employee Details/Todos sections, reusing the EMS
  Markdown/DOCX/PDF renderers.
- Downloaded filename uses `notes-<Note Title>.<ext>`; reserved filename
  characters are replaced and blank titles fall back to
  `notes-Untitled Note.<ext>`.

### Key files

- `apps/server/src/db/migrations/0006_notes.sql`
- `apps/server/src/tools/notes/repository.ts`
- `apps/server/src/tools/notes/index.ts`
- `apps/web/src/tools/notes/NotesTool.tsx`
- `apps/web/src/tools/notes/NoteList.tsx`
- `apps/web/src/tools/notes/NoteEditor.tsx`
- `apps/web/src/tools/notes/NotePreview.tsx`
- `apps/web/src/tools/notes/NoteDeleteDialog.tsx`
- `apps/web/src/tools/notes/useNotes.ts`
- `apps/web/src/tools/notes/note-utils.ts`
- `apps/web/src/components/ui/{toggle,toggle-group,empty}.tsx`
- `apps/web/src/index.css` — Tailwind Typography plugin and prose token mapping

### Acceptance criteria

- [x] Notes is registered as the second tool, appearing after Tasks in the
      sidebar and automatically in Settings → Apps and the Dashboard count.
- [x] Left pane lists saved notes; right pane contains the title input,
      Markdown textarea, Edit/Preview toggle, tags, and autosave status.
- [x] Notes autosave after a 700ms debounce and flush on blur, note switch,
      and navigation; status shows **Saving…**, **Saved HH:MM**, or an error
      with **Retry**.
- [x] Markdown preview renders GFM (tables, task lists, code blocks, links)
      with Typography styles mapped to light and dark semantic tokens; links
      open in a new tab.
- [x] New Note creates an **Untitled Note** immediately; blank titles display
      as **Untitled Note**.
- [x] Search matches title, content, and tags; tag prefix search (`#tag`,
      `tag:tag`, `tags:tag`) matches tag prefixes; clicking a tag filters the
      list and combines with search; clear filters restores all notes.
- [x] Notes can be pinned/unpinned; pinned notes appear in a **Pinned** group
      first, persist across reloads, and unpin back to updated order.
- [x] Deleting always requires confirmation in an AlertDialog and cancels
      pending autosave for the deleted note; selection moves to the next
      visible note or an empty state.
- [x] Mobile shows list → editor navigation with Back; verified in light and
      dark themes with no horizontal overflow.
- [x] Disabling Notes in Settings removes it from the sidebar, blocks
      `/tools/notes`, and updates the Dashboard count.
- [x] `npm run typecheck`, `npm test` (16 server tests), and `npm run build`
      pass; browser checks show no page errors.

### Verification steps

1. `npm run dev` → sign in and open **Notes** from the sidebar (below Tasks).
2. Click **New Note**; confirm **Untitled Note** is created, selected, and
   focused. Edit title/content and confirm **Saving…** → **Saved HH:MM**.
3. Switch to **Preview** and confirm headings, lists, tables, task lists, code
   blocks, and a link that opens in a new tab; check light and dark themes.
4. Add tags with Enter/comma; search by title, content, and tag; click a tag
   chip to filter and combine with search; clear filters.
5. Pin a note and confirm it moves under **Pinned**; reload to confirm
   persistence; unpin and confirm it returns to updated order.
6. Edit a note and immediately switch notes / click Back (mobile) / navigate
   away; confirm changes flush and persist after reload.
7. Delete a note: cancel keeps it; confirm removes it and selects the next
   visible note or empty state.
8. Toggle **Notes** off in **Settings → Apps**; confirm sidebar hiding, blocked
   `/tools/notes`, and Dashboard count change; re-enable it.
9. Check mobile list → editor → Back, no horizontal overflow, and run
   `npm run typecheck && npm test && npm run build`.

### Out of scope for Milestone 5

- Folders/notebooks, manual drag ordering, multi-tag filter selection, tag
  management/suggestions
- Trash/undo, version history, conflict resolution beyond single-user autosave
- Syntax highlighting in code blocks
- Markdown toolbar/shortcuts, image uploads, attachments, sharing/export
- Server-side search/pagination or server-side draft autosave

## 10. Milestone 6 — EMS (Employee Management System) tool

**Status:** implemented and verified on macOS.

Goal: add **EMS** as the third registered tool — an employee records tool with
managed departments/teams, add/edit/archive/restore/remove, status-driven
auto-archiving, and all-or-nothing bulk CSV add.

### Decisions & behavior

- Archive hides an employee from **Active**; the **Archived** tab shows archived
  records with Edit, Restore, and Remove actions.
- Remove permanently deletes an employee only after an `AlertDialog`
  confirmation showing the employee name and Employee ID.
- **Status** is Hired (default), Probation, or Terminated. Setting Status to
  Terminated auto-archives the employee; editing a Terminated employee back to
  Hired or Probation auto-restores it. Restoring a Terminated archived employee
  via Restore also sets Status to Hired. Probation employees appear in the
  Active list with an amber badge. Manually archived non-terminated employees
  stay archived while edited and are restored by Restore.
- Required fields: Full Legal Name, Employee ID, Email Address, Department,
  Date Joined, Status. Optional: Also Known As, Team, Birth Date.
- **Employee ID** is unique case-insensitively across all records including
  archived; **Email Address** is format-validated but may repeat.
- Departments and Teams are managed fixed lists; each Team belongs to one
  Department, and employee Team is optional and must belong to the selected
  Department. Deleting an in-use department/team is blocked.
- **Dates:** Birth Date typed/validated as `DD/MM` (no year; `29/02` allowed);
  Date Joined typed/validated as `DD/MM/YYYY`, stored as ISO and displayed as
  `dd/mm/yyyy`.
- Sidebar label **EMS**, description “Employee Management System.”, Lucide icon
  `IdCardIcon`, placed after Notes.

### Data model (`0007_ems.sql`)

- `departments`: id, name (unique case-insensitive), created_at, updated_at.
- `teams`: id, department_id (FK, restrict), name (unique per department
  case-insensitive), created_at, updated_at.
- `employees`: id, full_legal_name, also_known_as, employee_id (unique
  case-insensitive), email, department_id (FK, restrict), team_id (nullable FK,
  restrict), birth_date (`DD/MM`), date_joined (ISO), status
  (`hired | probation | terminated`), archived (`0 | 1`), archived_at,
  created_at, updated_at. Migration `0008_ems_probation_status.sql` rebuilds
  the `employees` table to add `probation` to the status CHECK constraint while
  preserving existing rows and indexes.
- No default departments or teams are seeded.

### API (`/api/tools/ems`)

- Employees:
  - `GET /employees` — all employees with department and team names.
  - `POST /employees` — create; Terminated rows start archived.
  - `PATCH /employees/:id` — edit all fields with auto-archive/restore rules.
  - `POST /employees/:id/archive` — manual archive.
  - `POST /employees/:id/restore` — restore active (rehires Terminated).
  - `DELETE /employees/:id` — permanent delete.
  - `POST /employees/bulk` — CSV text import, all-or-nothing.
  - `GET /employees/template` — headers-only CSV template download.
- Departments & Teams:
  - `GET /departments` (with nested teams), `POST /departments`,
    `PATCH /departments/:id`, `DELETE /departments/:id`.
  - `POST /departments/:id/teams`, `PATCH /teams/:id`, `DELETE /teams/:id`.
- Validation messages are sentence case; duplicate/conflict and in-use delete
  failures return clear errors (409 where appropriate).

### Bulk CSV add

- Headers-only template:
  `Full Legal Name,Also Known As,Employee ID,Email Address,Department,Team,Birth Date,Date Joined,Status`.
- Header matching ignores case, spaces, and underscores; core columns required:
  Full Legal Name, Employee ID, Email Address, Department, Date Joined; optional
  columns may be omitted (blank).
- Formats: `DD/MM` Birth Date, `DD/MM/YYYY` Date Joined,
  `Hired`/`Probation`/`Terminated` status (blank defaults Hired); Team must
  exist in the Department; Departments
  and Teams are never auto-created. Terminated rows import as archived.
- All-or-nothing validation: any invalid row (required fields, dates, status,
  unknown department/team, duplicate Employee ID against DB or within file,
  column-count mismatch) blocks the entire import and reports row numbers with
  messages. Valid rows insert in one transaction.
- Uses `csv-parse` server-side for robust parsing (quoted fields, BOM, blank
  lines). The dialog shows format guidance plus a sample row that is not in the
  downloaded template.

### EMS UI

- Header **EMS** with description and actions **Manage Lists**, **Bulk Add**,
  **Export**, **Add Employee**.
- **Active / Archived** tabs with counts.
- Toolbar: search (Full Legal Name, Also Known As, Employee ID, Email),
  **Status** filter, **Department** filter, **Team** filter (narrowed to the
  selected department), and employee count (`N of M employees` when filtered).
- Table: Name (Full Legal Name + AKA secondary line), Employee ID, Email,
  Department, Team, Birth Date, Date Joined, Status badge, Actions. Sortable
  columns with asc/desc toggle; default Full Legal Name A→Z. Active rows have
  Edit and Archive; Archived rows have Edit, Restore, Remove.
- Loading skeleton, retryable load error, dismissible action error and bulk
  import success alerts, empty states (**No Employees Yet**, **No Archived
  Employees**, **No Employees Found** with **Clear Filters**).
- **Add/Edit Employee dialog:** shadcn `Dialog` + `FieldGroup`/`Field` with
  Full Legal Name, Also Known As, Employee ID, Email Address, Department,
  Team, Birth Date, Date Joined, Status. Department/Team `Select`s; changing
  Department clears Team; Team disabled with helpful description when no
  teams exist; inline validation and server errors; submit disabled while
  required fields are blank; Terminated/Hired/Probation helper text explains
  archiving and restoring. When no departments exist, an inline alert offers **Manage
  Lists**.
- **Manage Lists dialog (`Departments & Teams`):** add/rename/delete
  departments and teams; inline delete errors when still referenced. Uses
  shadcn `Dialog`, `Input`, `Button`, `Empty`.
- **Bulk Add dialog:** CSV format card, **Download Template**, file picker,
  **Import Employees**, row-level error list inside a destructive `Alert`;
  closes and refreshes with an imported-count success alert on success.
- **Export dialog:** header **Export** button (disabled when the filtered
  result is empty) opens **Export Employees** asking the user to choose
  **CSV** or **XLSX** format. Exports the current filtered result — active tab,
  search, status/department/team filters, and current sort order — with all
  employee details: Full Legal Name, Also Known As, Employee ID, Email Address,
  Department, Team, Birth Date, Date Joined, Status, Archived (Yes/No), and
  Archived At (dd/mm/yyyy). Generation is client-side (CSV escaped with UTF-8
  BOM; XLSX is a minimal Office Open XML workbook zipped with `fflate`, with a
  styled header, frozen header row, auto-filter, and column widths); downloads
  are named `ems-employees-YYYY-MM-DD.csv` / `.xlsx`.
- **Remove Employee dialog:** destructive `AlertDialog` with name/ID and
  pending state.
- Reuses existing shadcn primitives (`Dialog`, `AlertDialog`, `Select`,
  `Input`, `Field`, `Table`, `Tabs`, `Badge`, `Button`, `Alert`, `Empty`,
  `Skeleton`); no new UI library or styles outside Cobalt & Slate / Midnight
  Cobalt tokens.

### Key files

- `apps/server/src/db/migrations/0007_ems.sql`
- `apps/server/src/db/migrations/0008_ems_probation_status.sql`
- `apps/server/src/tools/ems/repository.ts`
- `apps/server/src/tools/ems/csv.ts`
- `apps/server/src/tools/ems/index.ts`
- `apps/web/src/tools/ems/EmsTool.tsx`
- `apps/web/src/tools/ems/EmployeeTable.tsx`
- `apps/web/src/tools/ems/EmployeeDialog.tsx`
- `apps/web/src/tools/ems/EmployeeDeleteDialog.tsx`
- `apps/web/src/tools/ems/ManageListsDialog.tsx`
- `apps/web/src/tools/ems/BulkAddDialog.tsx`
- `apps/web/src/tools/ems/ExportDialog.tsx`
- `apps/web/src/tools/ems/ems-export.ts`
- `apps/web/src/tools/ems/useEms.ts`
- `apps/web/src/tools/ems/ems-utils.ts`
- `packages/shared/src/index.ts` — EMS types and bulk error shape
- `apps/web/src/api.ts` — EMS API helpers and `ApiError.errors`

### Acceptance criteria

- [x] EMS is registered third (Tasks → Notes → EMS) with `IdCardIcon`,
      appears in Settings → Apps, Dashboard enabled-app count, and disabled-app
      404 guard.
- [x] Add, edit, archive, restore, and permanently remove employee records.
- [x] Departments and teams are managed fixed lists; team must belong to the
      selected department; deletion is blocked while referenced.
- [x] Required/optional fields, Email format, duplicate Employee ID
      (case-insensitive, including archived), Birth Date `DD/MM`, and Date
      Joined `DD/MM/YYYY` validated on client and server.
- [x] Status Hired, Probation, or Terminated; Terminated auto-archives, Hired
      and Probation are active, and Hired/Probation edit or Restore returns a
      terminated employee to Active while preserving explicit manual archive
      state for non-terminated employees.
- [x] Active/Archived tabs with counts, combined search/filters, sortable
      columns, loading/error/empty states.
- [x] Bulk Add downloads headers-only CSV template, imports valid CSV in one
      transaction, auto-archives Terminated rows, and rejects the whole file
      with row-level errors on any invalid row/duplicate/unknown list entry.
- [x] Remove requires AlertDialog confirmation.
- [x] Export button asks for CSV or XLSX and downloads the current filtered
      result (tab, search, filters, sort) with all employee details and archive
      info; disabled when the filtered result is empty.
- [x] `npm run typecheck`, `npm test` (19 server tests), and `npm run build`
      pass; browser checks cover light/dark, mobile, and no page errors.

### Verification steps

1. `npm run dev` → sign in and open **EMS** (below Notes).
2. Open **Manage Lists**; add departments and teams; try duplicate names
   (inline errors), rename, delete unused, and confirm deletion is blocked for
   in-use lists/teams.
3. Add an employee with minimum fields and another with all fields; verify
   validation for email, birth date, date joined, duplicate Employee ID, and
   department/team dependency.
4. Edit an employee; set Status Terminated and confirm it moves to Archived;
   Edit → Hired or Restore returns it to Active. Manual Archive/Restore a Hired
   employee.
5. Search, filter by Status/Department/Team, sort columns, and use Active /
   Archived tabs and empty states.
6. **Bulk Add**: download template, import a valid CSV (including quoted names
   and a Terminated row), then import an invalid CSV and confirm row errors and
   that no rows were imported.
7. Use **Export** in Active and Archived tabs and with search/filters applied;
   choose CSV and XLSX, confirm the dialog count matches the filtered result,
   downloaded files contain all columns/rows, CSV opens correctly with quoted
   names, and XLSX opens as a valid workbook. Confirm Export is disabled when
   no employees match filters.
8. In Archived, Remove an employee via confirmation; cancel once and confirm
   the record stays.
9. Toggle **EMS** off in **Settings → Apps**; confirm sidebar hiding, blocked
   `/tools/ems`, and Dashboard count change; re-enable it.
10. Check light/dark themes, mobile table scroll and dialog fit, and run
    `npm run typecheck && npm test && npm run build`.

### Out of scope for Milestone 6

- Payroll, attendance, leave, documents, photos, org chart, or self-service
- Roles/permissions, multiple admin users, audit/history logs
- Bulk update/upsert, scheduled/recurring exports, or server-side export
  history
- Auto-creating departments/teams during bulk import
- Undo/trash beyond Archive/Restore

## 11. Milestone 7 — EMS employee detail, notes, AI embeddings, and semantic search

**Status:** implemented and verified on macOS.

Goal: give every EMS employee a dedicated detail page with dated, categorized,
Markdown notes, file attachments, background AI embeddings, per-employee
semantic search, managed note types, and note-aware exports.

### Employee detail page

- Clicking an employee name in the EMS table opens
  `/tools/ems/employees/:employeeId`; the pencil icon still opens the existing
  Edit Employee dialog. Archived employees also open the detail page and support
  notes.
- The detail page shows the employee's details at the top with actions
  **Edit**, **Archive** / **Restore**, and **Remove** (confirmation via
  `AlertDialog`). Removing navigates back to the EMS list.
- **Back** returns to the EMS list preserving the tab, search, status,
  department, and team filters, and sort order. EMS list state now lives in URL
  query parameters (`tab`, `q`, `status`, `dept`, `team`, `sort`, `dir`), with
  the last list search also cached in `sessionStorage` so a detail-page reload
  still returns to the same list view.
- The EMS disabled-app guard also blocks detail routes when EMS is disabled.

### Note types and notes

- Note types are a managed fixed list seeded by migration with **Milestone**,
  **Ticket Review**, **Feedback**, and **Performance**. They are managed in the
  existing EMS **Manage Lists** dialog (accessible only from the EMS list page,
  now titled **Manage Lists** and covering departments, teams, and note types).
  Renaming checks case-insensitive uniqueness; deleting a note type is blocked
  (409) while any note references it.
- Notes API under `/api/tools/ems`:
  - `GET /employees/:id` — single employee (404 if missing).
  - `GET /note-types`, `POST /note-types`, `PATCH /note-types/:id`,
    `DELETE /note-types/:id`.
  - `GET /employees/:id/notes` — timeline newest-first
    (`note_date DESC`, then `created_at DESC`).
  - `POST /employees/:id/notes` — create; returns immediately.
  - `PATCH /notes/:noteId` — edit metadata/body and add/remove attachments.
  - `DELETE /notes/:noteId` — permanent delete with attachments and chunks
    (cascade).
  - `POST /notes/:noteId/retry` — requeue embedding for a failed or stale note.
  - `GET /notes/:noteId/attachments/:attachmentId` — download attachment bytes.
  - `POST /employees/:id/notes/search` — semantic search with filters.
  - `GET /notes?employeeIds=...` — bulk notes fetch used by export.
- Note fields: required user-entered **Date** (`DD/MM/YYYY` input, stored as
  ISO, displayed `dd/mm/yyyy`, defaults to today), required managed **Note
  Type**, required **Sentiment** (Positive, Neutral, Negative), optional
  **Title** (≤200 chars), required Markdown **Body** (≤100,000 chars) with
  **Edit / Preview** using `react-markdown` + `remark-gfm`, and optional
  attachments (up to 5 files, 5 MB each, stored as SQLite BLOBs in
  `note_attachments` via base64 JSON upload).
- Notes are created/edited through an explicit **Save Note** dialog (no
  autosave), and delete always requires an `AlertDialog` confirmation.
- Timeline cards show date, note type badge, sentiment badge, embedding status
  badge, title (when present), rendered Markdown, and attachment chips with
  size and download. Type, sentiment, and attachment filters apply to both
  Keyword and Semantic search. Failed embeddings show the error with **Retry**;
  embedded notes from an older model show **Needs re-embed** with a re-embed
  action.
- Archiving an employee keeps all notes. Permanently removing an employee
  cascades notes, attachments, extracted text, chunks, and embeddings.

### Attachment text extraction

- Background extraction uses file extension:
  - UTF-8 text: `txt`, `md`, `markdown`, `csv`, `json`, `log`.
  - PDF via `pdf-parse` (`PDFParse`).
  - DOCX via `mammoth.extractRawText`.
- No OCR. Unsupported types remain attachable and downloadable without
  extracted text (status `unsupported`); extraction status values are
  `pending`, `extracted`, `empty`, `unsupported`, `failed`.
- Extracted text is capped at 500,000 characters and chunked for embedding
  (~1,000 characters with 150-character overlap, max 200 chunks per source).

### AI settings and embedding queue

- New migration `0010_ai_settings.sql` adds a singleton `ai_settings` row
  (Base URL, API key, embedding model). Settings gains an **AI** tab with
  **Base URL**, **API Key**, **Embedding Model**, **Save**, **Test Connection**,
  and **Re-embed All Notes**.
- Defaults shown before saving: `https://api.openai.com/v1` and
  `text-embedding-3-small`. API key is stored locally in SQLite, never logged,
  masked as `••••1234` in API responses, and never returned raw. Saving with a
  blank API key keeps the existing key; **Clear saved API key** clears it.
- `GET /api/ai/settings`, `PUT /api/ai/settings`, `POST /api/ai/test`,
  `POST /api/ai/reembed`. Test Connection can test the unsaved form values and
  returns embedding dimensions; provider errors redact the API key.
- Embeddings call `POST <Base URL>/embeddings` with
  `{ model, input }` (OpenAI-compatible), optional `Bearer` API key, batches of
  64, 30-second timeout, and response validation. Error states surface clear
  messages without leaking the key.
- Saving a note returns immediately; embedding runs in a background queue
  (concurrency 1, resumes pending/failed notes on startup). Missing or failing
  provider never blocks note saves: the note is still saved with status
  **Failed** and an error plus **Retry**. Without saved AI settings the queue
  marks notes failed with “AI provider is not configured.” and does not make
  network requests.
- Embeddings are stored as Float32 BLOB vectors in `note_chunks` with
  `model` and `dimensions`. Chunks cover the note text (title + body) and
  extracted attachment text.
- Settings → AI also has a separate **DeepSeek** card backed by migration
  `0016_deepseek_settings.sql` and `GET/PUT /api/ai/deepseek/settings`,
  `POST /api/ai/deepseek/test`: Base URL (`https://api.deepseek.com` default),
  masked API key, Chat Model (`deepseek-chat` default), Save, Test Connection via
  `POST <Base URL>/chat/completions` with key redaction, and Clear saved API
  key. DeepSeek settings are stored separately from embeddings settings and do
  not affect note indexing.

### Semantic search

- Per-employee **Keyword / Semantic** search toggle. Keyword search is
  client-side across title/body/type/sentiment/date/attachment names; Semantic
  search posts the query to the server.
- The server embeds the query with the currently saved AI settings and computes
  cosine similarity in JavaScript over Float32 BLOB chunks, returning ranked
  `{ noteId, score }` results. Only chunks from the currently configured
  embedding model are considered; notes embedded with a different model are
  marked **Needs re-embed** and excluded until re-embedded.
- Type, sentiment, and attachment filters apply to semantic search as well.
- Changing the embedding model makes existing embeddings incompatible; the note
  timeline flags them and **Settings → AI → Re-embed All Notes** requeues all
  notes and clears old chunks.

### Note-aware export

- The EMS export fetch includes notes for the visible/filtered employees.
- **XLSX** gains a second sheet named **Notes** with columns Employee Name,
  Employee ID, Note Date, Note Type, Sentiment, Title, Body, Attachments.
- **CSV** stays one row per employee and appends a formatted **Notes** column
  (date, type, sentiment, title, body, and attachment filenames).
- Attachments export as filenames only; file bytes are not included.

### Data model

- `0009_ems_notes.sql`: `note_types` (seeded), `employee_notes` (FK to
  `employees` cascade and `note_types` restrict), `note_attachments` (FK to
  notes cascade), and `note_chunks` (FKs to notes/attachments cascade).
- `0010_ai_settings.sql`: singleton `ai_settings` with `base_url`, `api_key`,
  `embedding_model`, `updated_at`.
- New server dependencies: `pdf-parse` and `mammoth`.

### Key files

- `apps/server/src/db/migrations/0009_ems_notes.sql`
- `apps/server/src/db/migrations/0010_ai_settings.sql`
- `apps/server/src/ai/{settings,provider,extract,chunk,vectors,service,search}.ts`
- `apps/server/src/tools/ems/notes.ts`
- `apps/server/src/tools/ems/index.ts` — notes, note types, semantic search,
  bulk notes, and single-employee routes
- `apps/server/src/app.ts` — AI settings routes and embedding queue lifecycle
- `apps/web/src/tools/ems/EmployeeDetailPage.tsx`
- `apps/web/src/tools/ems/NoteFormDialog.tsx`, `NoteCard.tsx`,
  `NoteDeleteDialog.tsx`, `NoteMarkdown.tsx`, `useEmployeeNotes.ts`,
  `ems-note-utils.ts`
- `apps/web/src/tools/ems/EmsTool.tsx` — URL query list state and export notes
- `apps/web/src/tools/ems/ManageListsDialog.tsx` — note types
- `apps/web/src/tools/ems/ems-export.ts` — employee-details-only CSV/XLSX export
- `apps/web/src/pages/SettingsPage.tsx` — AI tab
- `packages/shared/src/index.ts` — note, attachment, semantic search, and AI
  settings types

### Acceptance criteria

- [x] Clicking an employee name opens the detail page; the pencil icon still
      opens Edit Employee. Archived employees open the detail page and support
      notes.
- [x] Detail page shows employee details and Edit, Archive/Restore, and Remove
      actions; Back preserves EMS list tab, search, filters, and sort via URL
      query parameters.
- [x] Note types are seeded and managed in Manage Lists; delete is blocked
      while referenced.
- [x] Notes support explicit Save, date (`dd/mm/yyyy`, defaults today),
      managed type, required sentiment, optional title, required Markdown body
      with Edit/Preview, and up to 5 attachments × 5 MB.
- [x] Notes can be edited and deleted with confirmation; timeline is
      newest-first with type/sentiment/embedding badges, Markdown, attachments,
      filters, and Keyword/Semantic search.
- [x] TXT/MD/CSV/JSON/LOG, PDF, and DOCX attachments have text extracted
      server-side; unsupported files remain attachable/downloadable.
- [x] Settings → AI stores Base URL, API key (masked in responses, never
      logged), and Embedding Model; Save, Test Connection, and Re-embed All
      Notes work.
- [x] Note saves return immediately and embedding runs in the background with
      Pending/Embedded/Failed status and Retry; missing/failed provider never
      blocks saving.
- [x] Semantic search embeds the query server-side, ranks by cosine similarity
      over Float32 BLOB chunks, applies filters, and only uses chunks from the
      current model. Changing models flags notes as needing re-embed.
- [x] Archiving keeps notes; removing an employee cascades notes, attachments,
      and chunks.
- [x] Employee Export includes only employee details (no notes) for both CSV
      and XLSX; a single Employees sheet is used for XLSX.
- [x] `npm run typecheck`, `npm test` (22 server tests), and `npm run build`
      pass; browser checks cover the detail page, notes, AI settings, and
      export with no page errors.

### Verification steps

1. `npm run dev` → sign in → **EMS**. Apply a tab/search/filter/sort, click an
   employee name, then **Back**; confirm the list state is preserved. Confirm
   the pencil icon still opens Edit Employee.
2. On the detail page, verify Edit, Archive/Restore, and Remove confirmation;
   confirm an archived employee still opens and keeps notes after archiving.
3. Open **Manage Lists** on the EMS list page; add, rename, and delete an
   unused note type; confirm deleting an in-use type is blocked.
4. Add notes with required fields, date defaulting to today, Markdown
   Edit/Preview, and attachments; verify unsupported attachments still
   download. Edit and delete notes (with confirmation).
5. Test Keyword and Semantic search, type/sentiment/attachment filters, and
   failed embedding Retry behavior without an AI provider configured.
6. In **Settings → AI**, save a provider, run **Test Connection**, and verify
   the API key is masked/not exposed. Change the model and confirm notes show
   **Needs re-embed**; run **Re-embed All Notes** and confirm search works
   again.
7. Export CSV and XLSX for a filtered list; confirm employee details are
   included and notes are not.
8. Remove an employee with notes/attachments and confirm related rows are
   removed; check light/dark, mobile, and `npm run typecheck && npm test &&
   npm run build`.

### Out of scope for Milestone 7

- OCR for scanned PDFs/images; other office formats or audio/video extraction
- Cross-employee/global semantic search, manual chunk editing, or vector
  database extensions
- Provider management beyond a single OpenAI-compatible embeddings endpoint
- User-defined note workflows/templates, reminders, or notification features

## 12. Milestone 8 — Bookmarks tool

Goal: add **Bookmarks** as the fourth registered tool (`id: bookmarks`,
`/tools/bookmarks`, API `/api/tools/bookmarks`) to consolidate links to tools,
Confluence articles, and external websites.

### Fields and behavior

- Required: **Title**, **URL**, **Type**, **Category**; optional: **Tags** (up
  to 20, each 32 characters or fewer), **Favorite** (default off). Types and
  Categories are managed lists: types are seeded with `Internal Tool`,
  `Confluence`, and `Website`; categories are seeded with `General`.
- Both lists are managed in the **Manage Lists** dialog. Items can be added;
  deleting an item is blocked (409) while any bookmark uses it, and duplicate
  names are blocked case-insensitively.
- All bookmark URLs (including **Internal Tool** web-app links) must be valid
  `http://` or `https://` addresses; relative/SuperTools paths are not
  supported. Duplicate URLs are rejected (409) using a normalized comparison
  (URL canonicalization).
- Clicking a bookmark title or its row opens the URL in a **new tab**; Edit and
  Delete remain separate row actions and Delete requires an `AlertDialog`. The
  Dashboard's **Favorite Bookmarks** card lists all favorite bookmarks with
  new-tab links, loading/empty/error states, Retry, and **Open Bookmarks**.
- Search is client-side over title, URL, category, and tags. Filters: Type,
  Category, Tag, and Favorites. Favorites sort first, then title.
- Favicons: links request `<origin>/favicon.ico` directly; if missing/non-image,
  the origin page HTML is parsed for `<link rel="icon">`/`shortcut icon` (and
  `apple-touch-icon` as a secondary fallback) before using type-based fallback
  icons (`WrenchIcon` for Internal Tool, `FileTextIcon` for Confluence,
  `GlobeIcon` for Website). Valid icons are cached per origin permanently;
  failures use a 24-hour negative cache. No third-party favicon service is used.

### Data model

- `0014_bookmarks.sql`: `bookmark_categories` (unique lower-case name),
  `bookmarks` (`url_key` unique, category FK restrict, favorite CHECK), and
  `bookmark_tags` (cascade delete); seeds `General`.
- `0015_bookmark_types.sql`: adds `bookmark_types` (unique lower-case name)
  seeded with Internal Tool/Confluence/Website, migrates existing bookmarks to
  `type_id` FK restrict, and preserves bookmark tags.

### Key files

- `apps/server/src/db/migrations/0014_bookmarks.sql`
- `apps/server/src/db/migrations/0015_bookmark_types.sql`
- `apps/server/src/tools/bookmarks/{index,repository}.ts`
- `apps/web/src/tools/bookmarks/{BookmarksTool,BookmarkTable,BookmarkDialog,BookmarkDeleteDialog,ManageListsDialog,BookmarkFavicon}.tsx`
- `apps/web/src/tools/bookmarks/{bookmark-utils,useBookmarks}.ts`
- `packages/shared/src/index.ts` — bookmark, type, and category types
- `apps/server/test/app.test.ts` — bookmark tests

### Acceptance criteria

- [x] Bookmarks supports create, edit, favorite toggle, delete confirmation,
      search, Type/Category/Tag/Favorite filters, and Manage Lists for Types
      and Categories with add and delete protection.
- [x] Required fields, URL validation, tag limits, and normalized duplicate URL
      rejection are enforced server-side and surfaced in the UI.
- [x] Bookmark links open in a new tab and use direct `/favicon.ico` favicons
      with HTML icon discovery and type-based fallback icons; relative `/tools/`
      paths are rejected.
- [x] Sidebar, Dashboard app count, Settings → Apps, and route guard include
      Bookmarks; changes remain uncommitted.
- [x] `npm run typecheck`, `npm test` (31 server tests), and `npm run build`
      pass.

### Out of scope for Milestone 8

- Notes/description field, bulk import/export, semantic search, browser sync,
  external favicon services

## 13. Milestone 9 — EMS Ask (employee notes RAG chat)

Goal: let users ask AI questions about one employee's notes from the employee
detail page, grounded strictly in that employee's embedded notes.

### Chat provider settings

- `0017_ai_chat_settings.sql` adds singleton `ai_chat_settings` with provider
  selection (`deepseek` or `openai_compatible`) and separate OpenAI-compatible
  Base URL, API key, and chat model.
- Settings → AI gains a **Chat Provider** card at the top of the tab:
  - DeepSeek uses the existing DeepSeek card below.
  - OpenAI-compatible shows its own Base URL, API key (masked/clearable), Chat
    Model, Save, and Test Connection.
- Routes: `GET/PUT /api/ai/chat/settings`, `POST /api/ai/chat/test`. Keys are
  stored locally, masked in responses, and redacted from provider errors.
- Embedding/DeepSeek/OpenAI-compatible chat model fields support **Retrieve
  Models** after an API key is entered (auto on API key blur plus manual
  button): `POST /api/ai/models` calls `GET <Base URL>/models` with the inline
  or scoped saved key, sorts/deduplicates model IDs, and populates a selectable
  model list while keeping manual model entry. Errors redact API keys.

### Ask UI and threads

- **Ask** button beside **Add Note** in the Notes header and empty-notes state.
- Right-side `Sheet` drawer using shadcn AI Elements: `message-scroller`,
  `message`, `bubble`, `input-group`, `trace` (Chain of Thought), suggestion
  buttons, Markdown rendering, streaming answer text with Stop, starter prompts
  before chatting, and model-generated follow-up suggestions after answers.
- Multiple persisted conversations per employee (`0018_ems_ask.sql`:
  `ems_ask_threads`, `ems_ask_messages` with steps/sources/suggestions JSON),
  thread picker, New Chat, delete confirmation, auto-title from first question,
  and cascade delete with the employee.
- Chain of Thought displays retrieval steps only (reviewing employee details,
  searching employee notes, reviewing cited notes, drafting response), not
  hidden model reasoning.
- Answers display cited note cards (title, `dd/mm/yyyy` date, note type).
- Setup states require both a configured chat provider and embeddings; missing
  configuration/notes/embeddings show clear guidance with a Settings → AI link.

### RAG and streaming backend

- Routes under `/api/tools/ems/employees/:id/ask/threads` (list/create/get/
  delete) and `POST .../:threadId/messages` returning SSE events:
  `steps`, `sources`, `delta`, `suggestions`, `done`, `error`.
- Ask retrieves top relevant chunks from `note_chunks` strictly filtered by
  `employee_id` and current embedding model (including attachment-extracted
  text), capped at 2 chunks per note and a context character budget.
- Strict system prompt includes both the route employee’s profile details
  (full legal name, AKA, employee ID, email, department, team, birth date,
  date joined, status, archived state/date when archived) and retrieved notes.
  Rules allow only supplied employee details and notes, no outside
  knowledge/assumptions/other employees, exact uncertainty response “I'm not
  sure based on this employee's details and notes.”, professional/neutral/
  non-judgmental tone, and note citations when useful.
- OpenAI-compatible chat completions and SSE streaming shared by DeepSeek and
  custom chat providers; follow-up suggestions use a second non-streaming
  completion with JSON parsing and safe fallback suggestions.

### Key files

- `apps/server/src/db/migrations/0017_ai_chat_settings.sql`
- `apps/server/src/db/migrations/0018_ems_ask.sql`
- `apps/server/src/ai/{chat-settings,chat-provider,deepseek,deepseek-provider}.ts`
- `apps/server/src/tools/ems/ask.ts`
- `apps/server/src/tools/ems/index.ts` — Ask thread/message routes
- `apps/server/src/app.ts` — chat provider settings/test routes
- `apps/web/src/tools/ems/{EmployeeAskDrawer.tsx,useAskChat.ts}`
- `apps/web/src/tools/ems/EmployeeDetailPage.tsx` — Ask buttons/drawer
- `apps/web/src/pages/SettingsPage.tsx` — Chat Provider card
- `apps/web/src/components/ui/{message-scroller,message,bubble,input-group,trace,code-block}.tsx`
- `packages/shared/src/index.ts` — chat settings, Ask types, stream events

### Acceptance criteria

- [x] Chat Provider selector under Settings → AI supports DeepSeek and separate
      OpenAI-compatible chat settings with masked key and Test Connection.
- [x] Ask button appears beside Add Note and opens a shadcn AI Elements drawer
      with streaming answers, Chain of Thought retrieval steps, cited note
      cards, starter/model-generated suggestions, and stop support.
- [x] Multiple Ask threads persist per employee with New Chat, switching,
      delete confirmation, and cascade delete with the employee.
- [x] Ask requires both chat provider and embeddings configuration and returns
      clear setup/indexing errors.
- [x] Retrieval is strictly employee-scoped; other employees' notes never enter
      the prompt. Grounding/tone/uncertainty instructions are enforced.
- [x] `npm run typecheck`, `npm test` (35 server tests), and `npm run build`
      pass; browser smoke test covered Ask drawer streaming, sources,
      suggestions, Chain of Thought, and Settings → AI Chat Provider card.

### Out of scope for Milestone 9

- Cross-employee/global Ask, note editing from Ask, file/attachment uploads in
  chat, voice input, shared/public threads, or exposing model hidden reasoning

## 14. Milestone 10 — Settings Backup and Restore

Goal: add a manual Backup option under Settings for full local SQLite
download and restore.

### Features

- New **Backup** tab in Settings alongside My Settings, Apps, and AI.
- **Download Backup** (`GET /api/settings/backup`) produces a consistent full
  SQLite snapshot using `node:sqlite` `backup()` and downloads it as
  `supertools-backup-<timestamp>.db`; includes all tools, settings, accounts,
  API keys, notes, attachments, bookmarks, and Ask conversations.
- **Restore Backup** (`POST /api/settings/restore`, raw
  `application/octet-stream`, 200 MB limit) validates SQLite header,
  `PRAGMA integrity_check`, required SuperTools tables (`schema_migrations`,
  `app_meta`, `admin_credentials`, `tool_settings`), and `0001_init.sql`
  migration before doing anything.
- Before replacing, writes a safety snapshot of the current database to
  `<dataDir>/backups/pre-restore-<timestamp>.db`.
- Stops embeddings, swaps/reopens the SQLite file, reapplies pragmas
  (`WAL`, foreign keys, busy timeout), runs pending migrations, starts a fresh
  `EmbeddingService`, and rolls back from the safety snapshot if restoration
  fails. In-memory databases reject restore.
- UI file picker, destructive confirmation `AlertDialog`, inline errors,
  selected-file size display, success message with safety-backup path, and
  automatic reload after successful restore.
- Manual only; no scheduled backups.

### Key files

- `apps/server/src/backup.ts`
- `apps/server/src/app.ts` — backup/restore routes, binary parser, dynamic
  close hooks
- `apps/web/src/pages/SettingsPage.tsx` — Backup tab and card
- `apps/web/src/api.ts` — download/restore helpers
- `packages/shared/src/index.ts` — restore response type
- `apps/server/test/app.test.ts` — backup/restore tests

### Acceptance criteria

- [x] Settings → Backup downloads a valid consistent SQLite backup containing
      current data and all migrations.
- [x] Restore validates the uploaded file, rejects invalid files without
      changing data, creates a safety backup, replaces data, reapplies
      migrations, restores the embedding service, and leaves the server usable.
- [x] Backup tab UI includes download, file selection, confirmation dialog,
      errors, success feedback, and reload after restore.
- [x] `npm run typecheck`, `npm test` (35 server tests), and `npm run build`
      pass; browser smoke test downloaded and restored a backup through the UI.

### Out of scope for Milestone 10

- Scheduled/automatic backups, cloud sync, encryption/password-protected
  backups, retention management UI, or partial per-tool restore

## 15. Milestone 11 — Shortcut Keys and Command Menu

Goal: add keyboard shortcuts for shell controls and a context-aware Command
Menu for navigation, screen actions, and EMS employee search.

### Shortcuts

- Browser-safe keys (because browsers reserve Cmd/Ctrl+Q/T/P):
  - **Cmd/Ctrl+B** — toggle Sidebar expand/collapse
  - **Cmd/Ctrl+Shift+L** — toggle Light/Dark mode
  - **Cmd/Ctrl+K** — open/close Command Menu
- macOS uses Cmd; Windows/Linux use Ctrl. Shortcuts only run in the
  authenticated layout, ignore repeat/alt events, and preserve mobile sidebar
  behavior through `useSidebar().toggleSidebar()`.
- Header **Search** button with `⌘K` / `Ctrl K` Kbd hint also opens the menu;
  sidebar/theme controls show shortcut hints in tooltips.

### Customizable shortcuts

- Migration `0019_shortcut_settings.sql` adds singleton `shortcut_settings`;
  `GET/PUT /api/settings/shortcuts` (`apps/server/src/settings/shortcuts.ts`)
  stores `{ primary, shift, alt, key }` bindings for Sidebar, Theme, and
  Command Menu with server validation: at least Ctrl/Cmd or Alt required,
  unique combinations across actions, and single-character or F1–F12 keys.
  Defaults apply when no row exists.
- Settings → **Shortcuts** tab (`ShortcutsCard`) lists each action with current
  `<Kbd>` hint and Change button; recording captures the next keydown in capture
  phase (Esc cancels), shows inline validation errors/duplicates, saves
  immediately, updates live across tooltips/header/ShortcutHandler, and offers
  **Reset to Defaults**. Sidebar tooltips, header title, and Search trigger
  display current bindings.

### Command Menu

- Shadcn `Command` inside `Dialog`, with keyboard navigation, Enter selection,
  Esc close, empty state, and grouped results.
- Common **Navigate** group: Dashboard, Settings, and enabled Apps in configured
  order; disabled apps excluded.
- Screen-specific commands:
  - Dashboard: Open Tasks, Open Bookmarks, Favorite Bookmarks (opens new tab).
  - Settings: My Settings, Apps, AI, Shortcuts, Updates, Backup tabs; Settings
    Tabs are URL-controlled and reflect `?tab=`.
  - EMS list: employee search (name/AKA/ID/email/department/team) and open
    detail preserving list state; Add Employee, Bulk Add, Manage Lists, Export
    CSV, Export XLSX, Active/Archived tabs, Clear Filters.
  - Employee detail: Edit Employee, Archive/Restore, Add Note, Ask, Back to EMS.
- Commands execute from their current screen state; menu closes on selection.

### Key files

- `apps/server/src/db/migrations/0019_shortcut_settings.sql`
- `apps/server/src/settings/shortcuts.ts`
- `apps/web/src/settings/ShortcutSettingsContext.tsx`
- `apps/web/src/commands/{platform.ts,command-context.tsx}`
- `apps/web/src/components/command-menu.tsx`
- `apps/web/src/App.tsx` — shortcut handler, header trigger, provider
- `apps/web/src/components/app-sidebar.tsx` — shortcut hints
- `apps/web/src/components/ui/{command,kbd}.tsx`
- `apps/web/src/pages/{DashboardPage,SettingsPage}.tsx` — Shortcuts tab/capture UI
- `apps/web/src/tools/ems/{EmsTool,EmployeeDetailPage}.tsx`
- `README.md` — shortcut table and Command Menu overview

### Acceptance criteria

- [x] Cmd/Ctrl+B toggles Sidebar, Cmd/Ctrl+Shift+L toggles theme, and
      Cmd/Ctrl+K opens Command Menu; header Search button opens it too.
- [x] Settings → Shortcuts captures new key combinations, validates modifiers
      and duplicates, applies changes live, persists in SQLite, and resets to
      defaults.
- [x] Command Menu includes common Dashboard/Settings/enabled Apps entries and
      excludes disabled apps.
- [x] Dashboard options and favorite bookmarks are listed and actionable.
- [x] Settings tabs can be switched from the Command Menu and stay URL-synced.
- [x] EMS employee search and list/detail actions work from the Command Menu.
- [x] Browser smoke tests covered shortcuts, changing a shortcut and verifying
      old/new behavior, reset to defaults, common navigation, Dashboard
      entries/favorites, Settings tab switching, EMS employee search, and EMS
      detail commands with no console errors; `npm run typecheck`,
      `npm test` (36 server tests), and `npm run build` pass.

### Out of scope for Milestone 11

- Visible command-menu buttons on non-header screens, or contextual commands
  for Tasks/Notes/Bookmarks beyond common navigation

## 16. Milestone 12 — App Update

Goal: let SuperTools check the public GitHub repository
(`https://github.com/keithkeekw/SuperTools`) Releases for newer versions and
install a release only after manual confirmation, on both macOS and Windows,
without touching user data.

### Decisions

- Update source: GitHub Releases/tags on the public repository (read-only
  GitHub API without a token; latest non-prerelease release only).
- Manual confirmation: Settings → **Updates** shows availability and release
  notes; **Update Now** opens a confirmation `AlertDialog`; nothing installs
  automatically.
- Packaging recommendation: publish one source/UI zip per release
  (`supertools-<version>.zip` + `.sha256`) and run
  `npm ci --omit=dev --ignore-scripts --no-audit --no-fund` in the staged
  version folder on the target machine. Node/npm are already required, native
  optional dependencies resolve per OS, and no per-platform `node_modules`
  bundle (which would include wrong-OS binaries and hit Windows file locks)
  is shipped.
- Safe swapping: never overwrite the running app in place. Versions install
  under `<dataDir>/updates/versions/<version>`, a `current.json` pointer is
  switched after the old process exits, and the detached `restart-helper.mjs`
  launches the new server and health-checks it. Failed starts roll back to
  the previous pointer, pre-update DB backup, and previous server.
- No new database migration; update state is filesystem-based in the user
  data folder.

### Server and API

- `GET /api/updates/check` (`?force=1` bypasses cache): returns current
  version from `apps/server/package.json`, latest version, updateAvailable,
  release metadata/notes, `checkedAt`, `cached`. GitHub 404 = no releases
  published; errors return friendly 502 messages; in-memory cache is 10 min.
- `POST /api/updates/install` `{ version }` (202): re-checks latest release,
  rejects concurrent installs (409), mismatched versions (409), no update
  (400), and missing assets/checksum; starts a background install.
- `GET /api/updates/status`: returns `phase`, `version`, `message`, `error`,
  `backupFile`, `updatedAt` for phases `idle`, `downloading`, `verifying`,
  `extracting`, `installing_dependencies`, `backing_up`, `activating`,
  `restarting`, `error`.
- `apps/server/src/update/github.ts`: GitHub `/releases/latest` client,
  semver comparison/tag parsing, asset selection
  (`supertools-<version>.zip`, `.sha256` asset, or GitHub asset digest).
  Asset/checksum URLs require HTTPS (HTTP only for localhost tests).
- `apps/server/src/update/archive.ts`: `fflate` zip extraction with
  path-traversal/empty-segment/absolute-path rejection, file-count (10k) and
  uncompressed-size (400 MB) limits, required-file checks, and package
  version validation for root and `apps/server/package.json`.
- `apps/server/src/update/service.ts`: download (200 MB cap), SHA-256 verify,
  staged `npm ci --omit=dev`, pre-update SQLite backup
  (`backups/pre-update-<version>-<timestamp>.db`), atomic move to
  `updates/versions/<version>`, pending payload with previous pointer/entry/
  cwd backup, detached helper spawn, then `onRestart` shutdown hook.
- `apps/server/src/update/restart-helper.mjs`: waits up to 45s for old PID,
  writes `updates/current.json`, starts new server detached (logs in
  `updates/logs/server-<version>.log`), polls `/api/health` for expected
  version up to 45s. On failure kills new server, restores previous
  `current.json` and DB backup (removing WAL/SHM sidecars), restarts previous
  server, and logs rollback in `updates/logs/restart-<version>.log`.
- `scripts/launch.mjs`: root `npm start` launcher; starts installed version
  from `current.json` when present and path-safe, else the local checkout;
  forwards SIGINT/SIGTERM and mirrors exit code.
- `server.ts` passes `dataDir`, `host`, `port`, and delayed `onRestart` close;
  `buildApp` accepts test/advanced `update` overrides and
  `SUPERTOOLS_UPDATE_API_BASE_URL` overrides the GitHub API base URL.

### Settings UI

- New **Settings → Updates** tab (URL `?tab=updates`) before **Backup** so
  Backup stays last; also added to the Command Menu Settings group in matching
  order (My Settings, Apps, AI, Shortcuts, Updates, Backup).
- `UpdatesCard` in `SettingsPage.tsx` shows installed version, last
  checked/cache status, **Check for Updates**, error/retry states, no
  releases/up to date states, release notes and GitHub link, and Update Now.
- Shared `UpdateCheckProvider` (`apps/web/src/settings/UpdateCheckContext.tsx`)
  checks on authenticated shell mount and hourly, exposes refresh to the
  Updates tab, and drives a sidebar footer **Update** indicator next to the
  GitHub release tag label (falling back to `v<currentVersion>` from
  `/api/health`) that links to `/settings?tab=updates` when a newer release is
  available.
- Confirmation dialog explains download/checksum/dependency install/DB
  backup/restart; progress UI shows phases/progress/message/pre-update
  backup; installation disable states prevent concurrent starts.
- During `restarting` (or status fetch disconnect), UI polls `/api/health`
  with `cache: no-store`, reloads automatically when the new version answers,
  shows an **App Updated** notice via sessionStorage, and reports rollback or
  timeout errors if the previous version returns instead.

### Release automation

- `.github/workflows/release.yml` triggers on `v*` tags, sends
  `contents: write`, verifies root/server/web/shared `package.json` versions
  match the tag, runs typecheck/tests/build, stages source + `apps/web/dist`
  (no `node_modules`), creates `supertools-<version>.zip` and `.sha256`, and
  publishes a GitHub Release with generated notes.
- README documents bumping versions, tagging, and publishing; notes the
  recommended source-zip + target `npm ci` approach and that Windows smoke
  testing is pending.

### Key files

- `apps/server/src/update/{github.ts,archive.ts,service.ts,restart-helper.mjs}`
- `apps/server/src/app.ts`, `apps/server/src/server.ts` — routes/options/restart hook
- `apps/server/src/paths.ts` — shared data dir path
- `apps/server/package.json` — `fflate` dependency
- `scripts/launch.mjs`, root `package.json` — launcher entry
- `apps/web/src/pages/SettingsPage.tsx` — Updates tab/`UpdatesCard`
- `apps/web/src/api.ts`, `packages/shared/src/index.ts` — update API/types
- `.github/workflows/release.yml` — release packaging/publishing
- `apps/server/test/app.test.ts` — update tests (6)
- `README.md`, `AGENTS.md`, `docs/TechStack.md` — update docs

### Acceptance criteria

- [x] Settings → Updates checks public GitHub Releases, shows current/latest
      versions, release notes, manual confirmation, and error/up-to-date
      states.
- [x] Install verifies SHA-256, rejects unsafe/incomplete/mismatched zips,
      installs production dependencies, backs up SQLite, stages the version,
      and persists the chosen active version after restart.
- [x] Detached restart helper switches `current.json`, waits for health,
      relaunches via `npm start` launcher, and rolls back pointer + database
      + previous server when the new server is unhealthy.
- [x] Works with cross-platform Node path/spawn handling (verified on macOS;
      Windows smoke test still pending).
- [x] `npm run typecheck`, `npm test` (42 server tests), and `npm run build`
      pass; browser smoke test installed a mock v0.2.0 release, verified
      automatic reload to v0.2.0 with notice, launcher startup from installed
      version, and rollback from a broken v0.2.1 release back to v0.2.0 with
      restored DB backup.

### Out of scope for Milestone 12

- Automatic/silent installs or scheduled background update checks, prerelease
  channels, private repository tokens, delta updates, signed installers/`.app`/
  `.exe` packaging, and Windows runtime smoke testing (still pending).

## 17. Milestone 13 — Vault tool (id: vault)

Fifth registered tool: a local file vault with automatic metadata extraction,
nested folders, and free-form tags.

### Goals

- Upload files by drag-and-drop or file picker, one or multiple at a time.
- Store file binaries in `<dataDir>/vault/` and metadata, folders, and tags in
  SQLite (`0024_vault.sql`).
- Extract metadata automatically without AI: File Name, Type (MIME + extension),
  Size, Created Date (upload timestamp), and Last Modified Date
  (`File.lastModified`).
- Organize files with nested folders: create, rename, move, delete. Files not
  assigned to a folder (and files left after a folder is deleted) simply stay
  under **All Files**. Deleting a folder removes the folder subtree and leaves
  its files under All Files.
- Free-form tags: assign multiple tags per file, create tags by typing them,
  filter by one or more tags, rename/delete tags without deleting files, and
  view tags with file counts.
- File Details includes optional Notes (up to 10,000 characters) stored in
  `vault_files.notes` (`0025_vault_file_notes.sql`) and included in Vault search.
- Files can be favorited/pinned (`vault_files.favorite`,
  `0026_vault_file_favorite.sql`); favorites sort first and can be filtered.
- Vault UI: folder tree/sidebar with All Files count and root folders nested
  under All Files, tag filter
  checklist, search, type/folder/tag filters, sorting by name/type/size/
  created/last modified, preview/details, download, delete confirmation, and
  bulk move/tag/delete.
- Register Vault in the registry/sidebar/Settings → Apps/Command Menu.
- Include Vault file binaries in manual backup/restore via `backup_vault_files`
  inside the SQLite backup snapshot; restore extracts/cleans `<dataDir>/vault/`.

### API

- Files: `GET/POST /api/tools/vault/files`,
  `PATCH/DELETE /api/tools/vault/files/:id`,
  `GET /api/tools/vault/files/:id/content`,
  `GET /api/tools/vault/files/:id/preview`
- Folders: `GET/POST /api/tools/vault/folders`,
  `PATCH/DELETE /api/tools/vault/folders/:id`
- Tags: `GET /api/tools/vault/tags`,
  `PATCH/DELETE /api/tools/vault/tags/:id`

### Out of scope for Milestone 13

- AI tagging, summaries, OCR/content extraction, semantic search, and file
  versioning.
- Very large files above 50 MB and cloud/sync storage.

## 18. Milestone 14 — Chat tool (id: chat)

Sixth registered tool: a general-purpose AI chat interface using the provider
configured in Settings → AI → Chat Provider (DeepSeek or OpenAI-compatible).

### Goals

- Multiple persisted SQLite threads with New Chat, rename, delete, pin, and
  automatic titles from the first user message.
- Streaming SSE responses with Stop generation and Edit & resend (auto-saves a
  `Before edit` checkpoint, truncates later messages, then resends).
- Built-in default system prompt; provider/model shown read-only; setup links
  when unconfigured.
- **Plan mode** composer toggle: model returns a structured plan; user can edit
  and approve; approval streams the final answer with the plan saved in the
  thread.
- **Checkpoints**: snapshot any message; Restore in place (with `Before restore`
  safety checkpoint; messages rebuilt and attachments relinked) or Branch to a
  new thread including attachment copies.
- **Context** usage panel (approx tokens, message/attachment counts, provider
  and model, Web state).
- **Queue**: follow-up messages typed during streaming are queued and sent in
  order after completion.
- **Chain of Thought** trace with provider `reasoning_content` when present,
  plus plan/tool/source steps; never fabricates hidden reasoning.
- **Attachments & Sources**: attach existing Vault files, include a Notes tool
  note, or upload local docs (10 MB max; txt/md/csv/json/log/pdf/docx extraction, no OCR); file/note text is
  included in the prompt within budget and cited as Source cards; uploads
  downloadable from chat.
- **Tools** UI cards for tool calls/results. For OpenRouter, actual execution
  is limited to `web_search` and `web_fetch` when the per-thread **Web** toggle
  is enabled; other tools are UI scaffolding. For DeepSeek, enabling **Web**
  follows DeepSeek's Web Tools guide: requests use model `deepseek-flash` with
  `deepseek_web_search` and `deepseek_read_url` server tools, streaming
  `server_tool_event` progress and final `server_tool_calls`/`annotations` are
  mapped into Tools/Sources/trace, and raw `server_tool_calls`/`annotations` are
  persisted for multi-turn pass-back. No OpenRouter Web Search key is required.
- **Web Search settings** in Settings → AI: Tavily or Firecrawl provider for
  OpenRouter Chat web tools, Base URL, masked API key, Save, Test Connection,
  Clear key; `web_fetch` has SSRF protections, redirect validation, timeouts,
  size/text caps, and treats fetched content as untrusted evidence.

### Data / API

- Migrations `0027_chat.sql`, `0028_web_search_settings.sql`,
  `0029_web_search_firecrawl_provider.sql`,
  `0030_chat_checkpoint_snapshots.sql`, `0031_chat_attachment_notes.sql`,
  and `0034_chat_deepseek_web.sql`.
- Chat routes under `/api/tools/chat` (threads, messages SSE, edit, approve,
  attachments, checkpoints restore/branch) and
  `GET/PUT /api/ai/web-search/settings`, `POST /api/ai/web-search/test`.

### Out of scope for Milestone 14

- Local SuperTools tool execution (Vault/Notes/Tasks/Bookmarks/EMS as callable
  tools), external MCP tools, regenerate/retry buttons, and prompt editors.

## 19. Milestone 15 — Reliability, hardening, and smoke tests

Follow-up work after Export Notes and cached bookmark favicons:

- Favicon cache follow-ups: successful icons never auto-expire; keep the
  24-hour negative cache for failures. After a failed direct `/favicon.ico`,
  fetch `${origin}/` HTML with strict timeout/size limits, parse
  `link rel="icon"`/`shortcut icon` (and `apple-touch-icon`), resolve relative
  URLs, validate image bytes, and cache the first valid candidate.
- Outbound HTTP hardening: shared bounded response readers
  (`apps/server/src/http.ts`) cap provider JSON/error bodies, chat responses,
  GitHub release metadata, checksum files, and update archive downloads; AI
  providers and web search keep API-key redaction; `web_fetch` keeps SSRF
  protections, redirect validation, and size/text caps.
- Backup/restore, update archive/path, Vault binary embedding, and Windows
  spawn/script audits: confirm Node APIs (`node:path`, `npm.cmd`, `windowsHide`)
  and existing cross-platform npm scripts; Windows runtime smoke testing remains
  deferred.
- Export Notes: unlimited local exports with server-side employee/note
  ownership validation and MD/DOCX/PDF + attachment ZIP output.
- Test automation: Playwright smoke suite (`npm run test:e2e`) runs against a
  temporary server/data folder using installed Chrome by default, covering
  sign-in, Notes, Tasks, Bookmarks (without external network), Settings tabs,
  Command Menu, theme toggle, and mobile overflow. Server tests add bounded
  response reader and favicon HTML discovery/fallback coverage.
- UI/UX polish: per-route document titles (`<Page> · SuperTools`), a skip-to-
  content link, existing Cobalt & Slate light/dark themes and responsive layout
  preserved. Settings → AI labels clarified: **Embedding Model** indicates the
  semantic search/note indexing model, **AI Model** in the shared OpenRouter
  card indicates the OpenRouter Chat tool and EMS Ask model, and **Chat
  Model** indicates the DeepSeek model.
- Shared **AI Model** in the Settings → AI → **OpenRouter** card: migration
  `0033_ai_model.sql` adds `ai_settings.ai_model`; the OpenRouter card holds
  the shared OpenAI-compatible Base URL, API Key, **Embedding Model**, and
  **AI Model**. The **Chat Provider** card now only selects DeepSeek or
  OpenRouter (stored as `openai_compatible`); OpenRouter Chat/Ask use the
  OpenRouter card's Base URL, API Key, and **AI Model** (never the Embedding
  Model), while existing `ai_chat_settings` OpenAI fields remain fallback only
  when the OpenRouter card has no settings or no saved `ai_model`. Chat
  Provider card refreshes its status after OpenRouter card saves; model
  retrieval `chat` scope uses the OpenRouter card key with legacy fallback.
  Server tests cover AI model validation, OpenRouter-card precedence, legacy
  fallback, and Ask/Chat model resolution; E2E asserts the new labels and
  removed duplicate Chat Provider fields.
- OpenRouter card naming: the Settings → AI shared OpenAI-compatible card is
  titled **OpenRouter** (instead of **AI**) and its default Base URL is
  `https://openrouter.ai/api/v1`. Its description, Base URL text,
  loading/error/save alerts, Chat Provider references, server configuration
  messages, and docs now refer to the OpenRouter card.
- Chat Provider dropdown: the provider option is labeled **OpenRouter**
  instead of **OpenAI-compatible**; the stored value remains
  `openai_compatible` for settings/API compatibility. Chat provider labels,
  setup messages, and related settings text now use OpenRouter terminology.
- Two AI providers: Settings → AI presents **OpenRouter** and **DeepSeek** as
  the app's two AI providers; Chat Provider selects between them. UI
  descriptions, settings navigation text, Chat/Ask setup messages, and docs
  now use OpenRouter and DeepSeek provider terminology.
- Docs/release hygiene: setup, scripts, testing, favicon behavior, and
  cross-platform notes updated; no push/tag/release without explicit request.

## 21. Milestone 16 — Projects tool (id: projects)

**Status:** implemented and verified on macOS.

- Registered as the seventh tool (`projects`, `/tools/projects`) with detail
  route `/tools/projects/:projectId` under the disabled-app guard.
- Migration `0035_projects.sql`: projects, tasks, project milestones, task
  dependencies, project attachments, task attachments.
- Project fields: title, description/notes, stakeholders, start date, due date, auto status, progress
  average, task count, 5 × 5 MB attachments.
- Auto status: 0% Initiate, 1–99% In-Progress, 100% Completed; manual On-Hold
  persists until task progress/add/delete changes recalculate.
- Projects list: Active/Archived tabs, Archive/Unarchive actions, search title/description, status + due date range filters,
  sortable columns, Add/Edit/Delete dialogs, CSV/XLSX export.
- Project detail: Project Details card, Tasks tab grouped by optional category
  with 0–100% progress, start/due dates, notes, attachments, milestone tasks,
  dependencies, and separate milestones; Kanban board columns map task status. Gantt tab built on copied ReUI Base UI
  Gantt with day–year scales, zoom, drag/resize, dependency arrows, milestone
  diamonds, and connector drag/click-delete extensions.
- Export: project list CSV/XLSX; detail CSV/XLSX with Project and Tasks sheets
  and attachment filenames.
- Tests: server CRUD/progress/status/dependency cycle/attachment/cascade tests,
  Playwright project/task/milestone/Gantt/export smoke flow.
- Out of scope: multi-user collaboration, sharing, permissions, cloud sync.

## 20. Later milestones (placeholder)

- **Project** tool (see [`RoadMap.md`](RoadMap.md)).
- **Future:** error handling polish, logging, and incremental shell/settings
  improvements.
- **Optional future:** real authentication (sessions, protected API) if the app
  ever moves beyond a trusted local machine.
