# SignalForge architecture

## Layout

```
packages/core     Pure TypeScript domain model - no UI, no network. Runs in the browser and in tests.
  model/          Types: DeviceModel (a product), DeviceInstance (a unit you own), Cable, Zone, Rack, Bundle, Project
  catalog/        Signals, connectors (+ mating rules), cable types, device categories
  project/        Create/migrate projects, edit operations (addDevice, connectPorts...), numbering,
                  three-way merge + repair for cloud sync (merge.ts)
  validation/     validateProject -> Issue[] (live design checks)
  analysis/       adviseDesign -> Suggestion[] (rule-based advice)
  reports/        Every document as a ReportTable; power/heat/weight tree
  ai/             Device-spec schema + normaliser, assistant tool definitions and system prompt
  library/        Generic built-in templates
apps/web          React + Vite static website. Zustand store with undo, React Flow schematic, views, exporters
  src/api.ts      The one interface the screens use for storage, jobs and AI
  src/backend/    What a server would do, running in the page:
    storage.ts    IndexedDB: projects, rolling backups, device library, photos/PDFs, recently deleted, sync bookkeeping;
                  project and backup files; onLocalChange events for sync
    cloud.ts      Supabase client (loaded only when cloud sync is configured): Google sign-in, database calls, files
    sync.ts       The sync engine: projects, library and photos between IndexedDB and Supabase; sharing
    config.ts     AI settings and the Gemini key (localStorage, this browser only)
    jobs.ts       In-page background queue for research and the system review (2 at a time)
    ai/           Gemini client and the AI features (research, vision, list parsing, review, assistant)
supabase
  migrations/     The cloud database: tables, row-level security, the functions the app calls, the photo bucket
  tests/          Tests of those rules in PGlite (Postgres in WebAssembly), run by npm test
  dev/            stand-in.mjs: a local stand-in for Supabase, for testing sync without an account
```

SignalForge is a static site (GitHub Pages) with no server of its own. Every user's projects live in their own browser, and the AI calls go from the page straight to Google Gemini with the user's own free key. Optional cloud sync adds a Supabase project (see [Cloud sync](#cloud-sync)), which the page also talks to directly.

### The project file is the single source of truth

- A `Project` holds everything: a snapshot of every model it uses, devices, cables, zones, racks, bundles and revisions. A project file therefore opens anywhere, even without the library that created it.
- Every report (BOM, schedules, patch sheets, power, checks, AI review) is a pure function `Project -> ReportTable`. The exporters (PDF, Word, Excel, CSV, Google Sheets paste) render any `ReportTable`, so a new report needs no new export code.
- `schemaVersion` plus `migrateProject()` upgrade old files when they are loaded.
- `project.extensions` is a keyed bag for modules that are not core yet (Phase 1 stores the latest AI review there).

### Editing, undo and saving

- All edits go through `store.update(recipe)`, which uses immer drafts with snapshot undo/redo (100 steps; rapid edits coalesce into one step).
- The AI assistant's tool calls run in the browser against the same store, so AI changes are visible immediately and undoable.
- Background research results land via `updateEverywhere()`, which patches current, past and future snapshots so undo never brings back a "researching..." placeholder.
- Saving is debounced (and immediate when the tab is hidden) and goes to IndexedDB through `api.saveProject`, which keeps rolling backups of the previous version (at most one every 10 minutes, the last 30).
- Photos are stored as blobs and referenced in projects as `upload:<id>`; `useUploadUrl` turns that into an object URL. A project file (`signalforge-project`) carries its photos, so it opens on another computer; a backup file (`signalforge-backup`) carries every project, the library and all photos.
- Research jobs live in the page. If it is closed mid-research, the placeholder model is still marked pending in the saved project, and research starts again when the project next opens (`resumeJob`).

### Gemini integration (apps/web/src/backend/ai)

All AI goes through `gemini.ts`, a small client for the Gemini Developer API's REST `generateContent` / `streamGenerateContent` endpoints (no SDK), called straight from the browser (Google allows cross-origin calls). It authenticates with the user's own free Google AI Studio key in the `x-goog-api-key` header.

| Function | How it calls Gemini |
|---|---|
| Device research (`research.ts`) | Two steps. (1) The search model (`gemini-2.5-flash-lite`, the only free-tier model with Google Search) runs `googleSearch` + `urlContext` and returns notes and manual/product URLs. (2) The main model reads those pages with `urlContext`, gets any photos/PDFs as `inlineData`, and must call the `submit_device_spec` function. Invalid arguments go back as a `functionResponse` error and the call is forced on the retry (`submitLoop`). Structured output is the last fallback. Runs as a background job; results are saved to the user library. |
| Photo identification (`vision.ts`), list parsing (`parse.ts`) | Structured output (`responseSchema`). Short enums stay in the schema. The long connector/category lists are given as text (`catalogueIdsText()`), and answers are mapped back with `resolveConnectorId` / `resolveCategoryId`. |
| System review (`analyze.ts`) | Project snapshot + validation + rule advice + power summary, with output via `submit_analysis`. A second, cheap step (`checkPrices`) uses the search model with Google Search to update ZA prices and shops for the suggested upgrades. |
| Assistant (`chat.ts`) | Streams one turn (Gemini SSE) and hands text to the chat panel through callbacks. The panel keeps a provider-neutral transcript (`ChatMessage` in `packages/core/src/ai/chat.ts`). `toContents` turns it into Gemini `contents`, replaying the model's raw content (with its thought signatures) when the same model wrote it. The project state travels in each user turn. The browser validates each tool call before running it against the undoable store. |

Common details:

- **Models:** the main model defaults to `gemini-flash-latest`; Settings lists every model the key can use (`api.models()`). On a 404 or a used-up daily allowance, `generate()` moves along `FREE_CHAIN` and rests the failed model for a while. On a per-minute 429 it waits for Google's `retryDelay` and retries. Features a model refuses (Google Search, URL context, `thinkingConfig`) are dropped and remembered for that model.
- **Schemas:** `toGeminiSchema()` converts the JSON Schemas in `packages/core` to Gemini's OpenAPI subset. Nullable types become `nullable`, free-form objects become JSON text, and enums longer than 60 values are moved into the instructions.
- **Credentials:** the key pasted in Settings, kept in this browser's localStorage only. The page's Content-Security-Policy only allows connections to itself and `generativelanguage.googleapis.com`, so nothing in the page can send the key elsewhere, and links from AI results only open if they are http(s) (`safeHref`). **Test connection** reads the model's metadata, which uses none of the allowance.
- **Privacy:** serial numbers are stripped from research queries and project snapshots. On the free tier Google may use prompts to improve its products; Settings and the README say so.
- **Errors:** mapped to plain-language messages (`aiErrorMessage`).
- **Testing:** building with `VITE_GEMINI_BASE` points the client (and the CSP) at another address, e.g. a local stand-in server that checks request shapes.
- **Other providers:** the rest of the app only sees `generate` / `generateJson` / `submitLoop` and the neutral `ChatMessage` transcript. Another provider (Claude, a local Ollama model) means writing an equivalent of `gemini.ts` and the `toContents` conversion in `chat.ts`.

## Cloud sync

Optional, and only built in when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set; otherwise `@supabase/supabase-js` is never even loaded. Setup for whoever hosts the site: [docs/CLOUD-SYNC.md](docs/CLOUD-SYNC.md).

**Local first.** IndexedDB stays the working copy, and every screen keeps reading and writing it as before. `storage.ts` emits a `LocalChange` for each save or delete, and `sync.ts` sends it to the cloud a moment later. A sync round also runs on sign-in, when the page regains focus or comes back online, every 30 seconds while the page is visible, and straight away when Supabase Realtime reports that a project or its member list changed. Each round sends deletions, lists the projects in the cloud, downloads what changed, uploads what changed here, then syncs the device library and the photos. Rounds never overlap. A network failure only sets the status to Offline, and everything is retried on the next round.

**Projects** are rows of `projects` (`data` is the whole `Project` JSON) with a `version` number. The app never writes tables directly: it calls `save_project(id, data, base_version)`, which saves only if the version still matches and otherwise answers `conflict` with the current copy. For each project the browser keeps the last version and copy it synced (`p:<id>` in the `sync` store), which is the common base for a three-way merge:

- `mergeProjects(base, local, remote)` in `packages/core/src/project/merge.ts` merges objects key by key. Arrays and plain values are taken whole from whichever side changed them, and if both did, this browser's side wins. Devices, cables, zones and racks are maps keyed by id, so two people editing different devices, or different fields of one device, never clash.
- `repairProject` then fixes what a merge can break, such as a cable added to a device someone else deleted, or a model snapshot that is still in use.
- For the open project, `store.applyRemote` merges the current state and also rebases the undo and redo history, so Ctrl+Z still works on your own changes. The project being edited is not uploaded until its pending save has been written.

Other answers from `save_project`: `forbidden` (the id belongs to a project this person is not on, e.g. an imported file: it is saved as a new project with a fresh id) and `deleted` (the owner deleted it: the local copy goes to Recently deleted).

**Sharing.** `project_members` lists who is on each project (owner or editor). `create_invite` (owner only) makes a random 64-hex token that is valid for 14 days and can be used several times; `accept_invite` adds the caller as an editor. Invite links are `<site>/?join=<token>`: the token is moved to sessionStorage straight away, and the page asks the person to sign in first if needed. Removing a member, or the owner deleting the project, makes the project disappear from that person's list, so their next round moves the local copy to Recently deleted with a note. A project you own that has disappeared from the cloud (e.g. the database was replaced) is uploaded again instead, along with its photos and your library.

**Device library.** It is synced per person in `library` rows, where the newest `client_updated_at` wins (`push_library`). The browser pulls rows changed since a `server_seq` cursor and marks local edits as dirty (`libdirty:<id>`) until they are sent.

**Photos and PDFs** go to the private Storage bucket `uploads`, at `p/<projectId>/<uploadId>` for the people on that project, or `u/<userId>/<uploadId>` for the library. Each file gets a random id when it is added and is never changed afterwards, so files are only ever added, never overwritten. The sync engine uploads the files a project uses that this browser has, and downloads the ones it is missing (`up:<path>` remembers what is done).

**Security.** The publishable key is public, so all protection is in the database: every table has row-level security, `anon` has no access at all, and signed-in users can only `select` their own rows; every change goes through the `security definer` functions above, which check membership and enforce limits (10 MB per project, 500 projects per owner, 5000 library models, 20 open invites per project). Storage policies use the same membership check. The build refuses a secret or `service_role` key. The CSP's `connect-src` adds only the Supabase origin (https and wss), and sign-in uses Google OAuth with PKCE through Supabase Auth.

**Shared computers.** The bookkeeping records which account synced each project, so a second person signing in on the same browser does not upload the first person's projects. **Sign out and remove from this browser** clears IndexedDB, the Gemini key and the session, but only once everything has synced. AI research placeholders record the browser that started them (`research.by`), and only that browser resumes them.

**Testing.**

- `npm run test:db` runs `supabase/tests/rules.test.mjs` against the migrations in PGlite, with the Supabase parts they use stubbed. It checks access rules, invites, conflicts, deletion, limits, and that the migration can be run again.
- `npm run cloud:stand-in` serves a stand-in Supabase on http://127.0.0.1:5198, with sign-in as one of two made-up users, the REST/RPC and Storage calls SignalForge uses, and the real migrations in memory. Build with `VITE_SUPABASE_URL=http://127.0.0.1:5198 VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test` and open the preview in two browsers, or on two origins such as localhost:5178 and localhost:5179, to act as two computers.
- The stand-in has no Realtime, so the app falls back to checking every 30 seconds; focusing the window triggers a round straight away.

## Publishing

- `.github/workflows/deploy.yml` runs on every push to `main`: `npm ci`, typecheck, tests, then `npm run build` with `BASE_PATH=/<repository>/`, and deploys `apps/web/dist` to GitHub Pages.
- `vite-plugin-pwa` makes it installable (manifest + icons) and caches the app for offline use; new versions take over on the next load. The AI features need a connection.
- The CSP is added as a `<meta>` tag at build time (GitHub Pages cannot set headers); the dev server runs without it.

## Extension points for Phase 2

| Phase 2 item | Where it plugs in |
|---|---|
| Live production, touring, stage plots | `Zone` and `Rack` already model locations and flight cases. Stage plots are a new view over `DeviceInstance` with a stage-position field (`project.extensions.stagePlot`). |
| IT networking, IP/VLAN/MAC tables, PoE budgets | Network signals and RJ45/SFP/fibre connectors exist. Add `ip`, `vlan` and `mac` to `DeviceInstance` (or per port in `portLabels`-style maps) plus a `networkTable` report. PoE load reuses `computePowerTree`. |
| Electrical / control schematics, terminal strips, multi-folio | `ConnectorShape` already has `terminal` and `euroblock`, and conductors can be `Cable`s with `bundleId`. Folios become `project.extensions.sheets`, with each device carrying a sheet id. Off-page references can be computed from cables whose ends sit on different sheets. |
| Single-line / pictorial / multi-discipline views | Add more React Flow node renderers over the same data: `DeviceNode` already switches between block and panel modes via `device.display`. |
| Faceplate & panel designer, CNC output | `PortDef.layout` (face, x, y) and `DeviceModel.dimensions` already exist. A plate editor is the Custom Device Builder with a cut-out exporter (SVG/DXF). |
| Floor plans, 3D venue, coverage (SPL, sightlines) | A `floorplan` extension holding background images/DWG and device x/y/z. Rack 3D (three.js) is the starting point for venue 3D. |
| Pathways, risers, conduit/tray fill | `Bundle` (cables + route) becomes a pathway with geometry. Cut lengths already flow through `cutList`. |
| Lighting: DMX universes, rigging loads, GDTF/MVR | DMX/Art-Net/sACN signals and categories exist. Add DMX address/universe fields to devices and a patch report. |
| Massive product database, pricing/discontinuation | The user library (IndexedDB) uses the same `DeviceModel` format. A shared or remote catalogue can be another library source in `api.library()`. `pricing` and `research.sources` already exist on models. |
| BOM-first sync | Import list already turns a BOM into devices. Two-way sync means diffing a spreadsheet against `bomReport` rows by model id. |
| Title blocks, as-built binders, revision history | `project.meta` and `revisions` exist. The PDF exporter takes a title-block template. |
| Proposals, SOW, pricing/margin/labour, e-signatures | New `extensions.commercial` (price lists, labour rates, tiers) feeding new `ReportTable`s. Client portals need a hosted backend (below). |
| Procurement, POs, warehouse, reorder alerts | `DeviceInstance.status` + `assetTag` + serials. POs are reports over the BOM, and stock moves become an event log extension. |
| Scheduling, time tracking, service tickets, QR asset ticketing | Labels already print QR codes. Point them at a hosted ticket URL with the device tag. |
| Mobile field apps, offline viewer | The site is already an installable PWA. The core package is UI-free and the project is one JSON file, so a React Native viewer can reuse `core` unchanged. |
| Device control / GUI builder | Control signals (RS-232, IP control, GPIO) exist. Browsers cannot open TCP/serial sockets freely, so a runner needs a small local helper (or Web Serial for RS-232), with panels as another extension. |
| DWG/DXF, Visio, Revit/IFC, GDTF/MVR import/export | Exporters sit beside `lib/export.ts`; importers produce `normalizeDeviceSpec` inputs and `connectPorts` calls. |
| Finer sharing (view-only, comments, presence) | Add a `viewer` role to `project_members` and the `save_project` check, and Realtime presence on the channel in `cloud.ts`. |
