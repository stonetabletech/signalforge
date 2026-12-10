# SignalForge architecture

## Layout

```
packages/core     Pure TypeScript domain model - no UI, no network. Runs in the browser and in tests.
  model/          Types: DeviceModel (a product), DeviceInstance (a unit you own), Cable, Zone, Rack, Bundle, Project
  catalog/        Signals, connectors (+ mating rules), cable types, device categories
  project/        Create/migrate projects, edit operations (addDevice, connectPorts...), numbering
  validation/     validateProject -> Issue[] (live design checks)
  analysis/       adviseDesign -> Suggestion[] (rule-based advice)
  reports/        Every document as a ReportTable; power/heat/weight tree
  ai/             Device-spec schema + normaliser, assistant tool definitions and system prompt
  library/        Generic built-in templates
apps/web          React + Vite static website. Zustand store with undo, React Flow schematic, views, exporters
  src/api.ts      The one interface the screens use for storage, jobs and AI
  src/backend/    What a server would do, running in the page:
    storage.ts    IndexedDB: projects, rolling backups, device library, photos/PDFs, recently deleted; project and backup files
    config.ts     AI settings and the Gemini key (localStorage, this browser only)
    jobs.ts       In-page background queue for research and the system review (2 at a time)
    ai/           Gemini client and the AI features (research, vision, list parsing, review, assistant)
```

There is no server. SignalForge is a static site (GitHub Pages): every user's projects live in their own browser, and the AI calls go from the page straight to Google Gemini with the user's own free key.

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
| Cloud sync / multi-user | `api.ts` is the seam: point its project and library calls at a hosted database (e.g. Supabase, Firebase, or the user's own Google Drive) as well as IndexedDB, and add sign-in. Projects already carry ids and `updatedAt` timestamps for merging, and backup files already merge by newest copy. |
