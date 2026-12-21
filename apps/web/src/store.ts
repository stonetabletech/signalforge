/**
 * The single source of truth in the browser: one Project object. Every view,
 * report and export is computed from it. All edits go through update() so
 * they are undoable and autosaved.
 */
import { create } from 'zustand';
import { produce, setAutoFreeze } from 'immer';
import {
  addDevice, connectPorts, createProject, duplicateCable, ensureModel, getCategory, mergeProjects, migrateProject, modelKey, newId, nextDeviceTag, removeCable, removeDevice,
  resolveCategoryId, validateCable, type AddDeviceOptions, type AiAnalysis, type DeviceModel, type EndRef, type Id, type Project, type SignalFamily,
} from '@signalforge/core';
import { setFamilyColorOverride } from './lib/colors';
import { schematicBridge } from './lib/schematicBridge';
import { api, ApiError, splitSerial, type Job, type ProjectSummary, type PublicSettings } from './api';
import { cloudState, startCloud, type CloudState } from './backend/sync';
import { syncDb } from './backend/storage';
import { PORT_FONT } from './lib/panel';

setAutoFreeze(false);

export type ViewId = 'schematic' | 'racks' | 'cables' | 'inventory' | 'power' | 'labels' | 'reports' | 'advisor';
export type ColorBy = 'signal' | 'jacket' | 'zone';
export interface Selection {
  devices: Id[];
  cables: Id[];
  /** Cable ends clicked on the schematic (a joint selects both of its ends). */
  ends?: EndRef[];
}
export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'error';
}

export interface AddRequest {
  query: string;
  quantity?: number;
  serials?: string[];
  zoneId?: Id;
  imageIds?: string[];
  custom?: boolean;
  notes?: string;
  category?: string;
  position?: { x: number; y: number };
  name?: string;
  /** Skip the library lookup and research online. */
  force?: boolean;
}

interface Dialogs {
  addDevice?: { query?: string; position?: { x: number; y: number } } | true;
  custom?: { model?: DeviceModel; projectModelId?: Id };
  settings?: boolean;
  importBom?: boolean;
  photoId?: { cableId?: Id };
  projects?: boolean;
  rack3d?: Id;
  /** Cloud sync: sign in / account. */
  account?: boolean;
  /** Sharing a project (its id). */
  share?: Id;
  /** Build a new cable or adapter. */
  cableBuilder?: { kind: 'cable' | 'adapter' };
}

interface State {
  project: Project | null;
  projectList: ProjectSummary[];
  library: { builtin: DeviceModel[]; user: DeviceModel[] };
  settings: PublicSettings | null;
  view: ViewId;
  selection: Selection;
  family: SignalFamily | 'all';
  colorBy: ColorBy;
  showZones: boolean;
  /** Port name size on panel drawings, px (kept per browser). */
  portLabelPx: number;
  /** Goes up whenever a signal colour is changed (redraws the schematic). */
  colorVersion: number;
  past: Project[];
  future: Project[];
  lastCoalesce?: { key: string; at: number };
  saveState: 'saved' | 'dirty' | 'saving' | 'error';
  /** Set when browser storage could not be opened. */
  initError?: string;
  saveError?: string;
  jobs: Record<string, Job>;
  analysis: AiAnalysis | null;
  analysisJobId?: string;
  toasts: Toast[];
  chatOpen: boolean;
  dialogs: Dialogs;
  focus: { deviceIds: Id[]; nonce: number } | null;
  cloud: CloudState;
  /** Goes up whenever cloud sync downloads photos. */
  uploadsVersion: number;

  init(): Promise<void>;
  loadProjectList(): Promise<void>;
  openProject(id: Id): Promise<void>;
  newProject(name: string, venue?: string): Promise<void>;
  importProject(raw: unknown): Promise<void>;
  update(recipe: (p: Project) => void, opts?: { coalesce?: string; noUndo?: boolean }): void;
  updateEverywhere(recipe: (p: Project) => void): void;
  /** The open project changed in the cloud: combine with the edits here (relative to `base`) and save. */
  applyRemote(next: Project, base: Project | undefined): void;
  undo(): void;
  redo(): void;
  setView(v: ViewId): void;
  select(sel: Partial<Selection>): void;
  focusDevices(ids: Id[]): void;
  setFamily(f: SignalFamily | 'all'): void;
  setColorBy(c: ColorBy): void;
  toggleZones(): void;
  setPortLabelPx(px: number): void;
  setFamilyColor(f: SignalFamily | undefined, color?: string): void;
  toast(text: string, kind?: Toast['kind']): void;
  dismissToast(id: number): void;
  openDialog<K extends keyof Dialogs>(k: K, v: Dialogs[K]): void;
  closeDialog(k: keyof Dialogs): void;
  setChatOpen(v: boolean): void;
  refreshLibrary(): Promise<void>;
  refreshSettings(): Promise<void>;
  findLibraryModel(query: string): DeviceModel | undefined;
  addModel(model: DeviceModel, req: Omit<AddRequest, 'query'>): Id[];
  addByQuery(req: AddRequest): Promise<Id[]>;
  research(req: AddRequest & { modelId?: Id }): Promise<Id>;
  trackJob(job: Job): void;
  connect(from: { deviceId: Id; portId: Id }, to: { deviceId: Id; portId: Id }): Id | undefined;
  deleteSelection(): void;
  /** Copy cables (new IDs, ends free, placed just below the originals). */
  duplicateCables(ids: Id[]): void;
  runAnalysis(focus?: string, budget?: number): Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let initOnce: Promise<void> | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let toastSeq = 1;

export const useStore = create<State>()((set, get) => ({
  project: null,
  projectList: [],
  library: { builtin: [], user: [] },
  settings: null,
  view: (() => {
    const v = localStorage.getItem('sf:view') as ViewId | null;
    return v && ['schematic', 'racks', 'cables', 'inventory', 'power', 'labels', 'reports', 'advisor'].includes(v) ? v : 'schematic';
  })(),
  selection: { devices: [], cables: [] },
  family: 'all',
  colorBy: 'signal',
  showZones: true,
  portLabelPx: (() => {
    const v = Number(localStorage.getItem('sf:portLabelPx'));
    return v >= PORT_FONT.min && v <= PORT_FONT.max ? v : PORT_FONT.def;
  })(),
  colorVersion: 0,
  past: [],
  future: [],
  saveState: 'saved',
  initError: undefined,
  jobs: {},
  analysis: null,
  toasts: [],
  chatOpen: false,
  dialogs: {},
  focus: null,
  cloud: cloudState(),
  uploadsVersion: 0,

  init() {
    // Runs once per page, even though React StrictMode calls effects twice in development
    // (two concurrent runs would each create a default project).
    initOnce ??= (async () => {
      try {
        await Promise.all([get().refreshLibrary(), get().refreshSettings(), get().loadProjectList()]);
        const last = localStorage.getItem('sf:lastProject');
        const list = get().projectList;
        if (last && list.some((p) => p.id === last)) await get().openProject(last);
        else if (list.length) await get().openProject(list[0].id);
        else await get().newProject('My church AV system', '');
      } catch (e) {
        set({ initError: (e as Error)?.message ?? String(e) });
        return;
      }
      if (!pollTimer) pollTimer = setInterval(() => void pollJobs(), 2000);
      startSync();
      window.addEventListener('beforeunload', (e) => {
        if (get().saveState === 'dirty' || get().saveState === 'saving') {
          void flushSave();
          e.preventDefault();
        }
      });
      // Save at once when the tab is hidden (switching tabs, closing it, or a phone locking).
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flushSave();
      });
    })();
    return initOnce;
  },

  async loadProjectList() {
    set({ projectList: await api.projects() });
  },

  async openProject(id) {
    await flushSave();
    const p = migrateProject(await api.project(id));
    localStorage.setItem('sf:lastProject', p.id);
    set({ project: p, past: [], future: [], selection: { devices: [], cables: [] }, saveState: 'saved', analysis: (p.extensions?.lastAnalysis as AiAnalysis) ?? null });
    // Resume polling research that was running when the page was closed.
    for (const m of Object.values(p.models)) if (m.research?.status === 'pending' && m.research.jobId && (!m.research.by || m.research.by === browserId())) get().trackJob({ id: m.research.jobId, kind: 'research', title: m.model, status: 'running', progress: [], createdAt: '', updatedAt: '', meta: { placeholder: m.id } });
  },

  async newProject(name, venue) {
    await flushSave();
    const p = createProject(name, { venue });
    await api.saveProject(p);
    localStorage.setItem('sf:lastProject', p.id);
    set({ project: p, past: [], future: [], selection: { devices: [], cables: [] }, saveState: 'saved', analysis: null });
    void get().loadProjectList();
  },

  async importProject(raw) {
    const p = migrateProject(await api.readProjectFile(raw));
    const exists = get().projectList.some((x) => x.id === p.id);
    if (exists) {
      p.id = newId('prj');
      if (get().projectList.some((x) => x.name === p.name)) p.name = `${p.name} (copy)`;
    }
    await api.saveProject(p);
    await get().loadProjectList();
    await get().openProject(p.id);
    get().toast(`Imported "${p.name}"`, 'ok');
  },

  update(recipe, opts = {}) {
    const cur = get().project;
    if (!cur) return;
    const next = produce(cur, (d) => {
      recipe(d as Project);
    });
    if (next === cur) return;
    const now = Date.now();
    const lc = get().lastCoalesce;
    const coalesce = !!opts.coalesce && lc?.key === opts.coalesce && now - lc.at < 1500;
    set({
      project: next,
      past: opts.noUndo || coalesce ? get().past : [...get().past.slice(-99), cur],
      future: opts.noUndo ? get().future : [],
      lastCoalesce: opts.coalesce ? { key: opts.coalesce, at: now } : undefined,
    });
    scheduleSave();
  },

  applyRemote(next, base) {
    const { project, past, future, selection } = get();
    if (!project || project.id !== next.id) return;
    const merge = (s: Project) => mergeProjects(base, s, next);
    const merged = merge(project);
    set({
      project: merged,
      past: past.map(merge),
      future: future.map(merge),
      selection: { devices: selection.devices.filter((id) => merged.devices[id]), cables: selection.cables.filter((id) => merged.cables[id]) },
      analysis: (merged.extensions?.lastAnalysis as AiAnalysis | undefined) ?? get().analysis,
    });
    // Always save, so browser storage has the combined copy (sync skips uploading it if it equals the cloud's).
    scheduleSave();
  },

  updateEverywhere(recipe) {
    const apply = (p: Project) => produce(p, (d) => void recipe(d as Project));
    const { project, past, future } = get();
    if (!project) return;
    set({ project: apply(project), past: past.map(apply), future: future.map(apply) });
    scheduleSave();
  },

  undo() {
    const { past, project, future } = get();
    if (!past.length || !project) return;
    set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], lastCoalesce: undefined });
    scheduleSave();
  },

  redo() {
    const { past, project, future } = get();
    if (!future.length || !project) return;
    set({ project: future[0], future: future.slice(1), past: [...past, project], lastCoalesce: undefined });
    scheduleSave();
  },

  setView: (view) => {
    localStorage.setItem('sf:view', view);
    set({ view });
  },
  select: (sel) => set({ selection: { devices: sel.devices ?? [], cables: sel.cables ?? [], ends: sel.ends?.length ? sel.ends : undefined } }),
  focusDevices: (ids) => set({ selection: { devices: ids, cables: [] }, focus: { deviceIds: ids, nonce: Date.now() }, view: 'schematic' }),
  setFamily: (family) => set({ family }),
  setColorBy: (colorBy) => set({ colorBy }),
  toggleZones: () => set({ showZones: !get().showZones }),
  setPortLabelPx: (px) => {
    const v = Math.min(PORT_FONT.max, Math.max(PORT_FONT.min, px));
    localStorage.setItem('sf:portLabelPx', String(v));
    set({ portLabelPx: v });
  },
  setFamilyColor: (f, color) => {
    setFamilyColorOverride(f, color);
    set({ colorVersion: get().colorVersion + 1 });
  },

  toast(text, kind = 'info') {
    const id = toastSeq++;
    set({ toasts: [...get().toasts.slice(-4), { id, text, kind }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 5000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  openDialog: (k, v) => set({ dialogs: { ...get().dialogs, [k]: v } }),
  closeDialog: (k) => {
    const d = { ...get().dialogs };
    delete d[k];
    set({ dialogs: d });
  },
  setChatOpen: (chatOpen) => set({ chatOpen }),

  async refreshLibrary() {
    set({ library: await api.library() });
  },
  async refreshSettings() {
    set({ settings: await api.settings() });
  },

  findLibraryModel(query) {
    const { query: q } = splitSerial(query);
    const key = modelKey('', q);
    const { builtin, user } = get().library;
    const projectModels = Object.values(get().project?.models ?? {}).filter((m) => m.research?.status !== 'pending');
    return [...projectModels, ...user, ...builtin].find((m) => modelKey(m.manufacturer, m.model) === key || modelKey('', m.model) === key || (m.sku && modelKey('', m.sku) === key));
  },

  addModel(model, req) {
    const ids: Id[] = [];
    const qty = Math.max(1, req.quantity ?? 1);
    get().update((p) => {
      ensureModel(p, model);
      for (let i = 0; i < qty; i++) {
        const opts: AddDeviceOptions = { zoneId: req.zoneId, serialNumber: req.serials?.[i], name: req.name, notes: req.notes };
        if (req.position) opts.position = { x: req.position.x + i * 40, y: req.position.y + i * 40 };
        ids.push(addDevice(p, model.id, opts).id);
      }
    });
    return ids;
  },

  async addByQuery(req) {
    const { query, serial } = splitSerial(req.query);
    const serials = req.serials?.length ? req.serials : serial ? [serial] : undefined;
    const found = !req.force && !req.custom && !req.imageIds?.length ? get().findLibraryModel(query) : undefined;
    if (found) return get().addModel(found, { ...req, serials });
    // Not known yet: add a placeholder now (so the user can keep working) and research in the background.
    const placeholderId = await get().research({ ...req, query, serials });
    const model = get().project!.models[placeholderId];
    return get().addModel(model, { ...req, serials });
  },

  async research(req) {
    const p = get().project!;
    // Re-use a placeholder already researching the same thing.
    const existing = Object.values(p.models).find((m) => m.research?.status === 'pending' && m.research.query?.toLowerCase() === req.query.toLowerCase());
    if (existing && !req.modelId) return existing.id;
    const job = await api.research({ query: req.query, notes: req.notes, imageIds: req.imageIds, custom: req.custom, category: req.category });
    const placeholder: DeviceModel = req.modelId && p.models[req.modelId]
      ? { ...p.models[req.modelId], research: { ...(p.models[req.modelId].research ?? {}), status: 'pending', jobId: job.id, query: req.query, by: browserId() } }
      : {
          id: `pending_${job.id}`,
          manufacturer: '', // filled in by research; meanwhile the typed text stands in as the model name
          model: req.query,
          category: req.category ?? resolveCategoryId(req.query),
          ports: [],
          origin: 'ai',
          research: { status: 'pending', jobId: job.id, query: req.query, by: browserId() },
        };
    get().updateEverywhere((d) => {
      d.models[placeholder.id] = placeholder;
    });
    get().trackJob({ ...job, meta: { ...(job.meta ?? {}), placeholder: placeholder.id } });
    get().toast(`Researching "${req.query}" in the background…`, 'info');
    return placeholder.id;
  },

  trackJob(job) {
    set({ jobs: { ...get().jobs, [job.id]: job } });
  },

  connect(from, to) {
    let id: Id | undefined;
    try {
      get().update((p) => {
        id = connectPorts(p, { from, to }).id;
      });
    } catch (e) {
      get().toast((e as Error).message, 'error');
      return undefined;
    }
    const p = get().project!;
    const c = id ? p.cables[id] : undefined;
    if (c) {
      const issues = validateCable(p, c).filter((i) => i.severity !== 'info');
      const worst = issues.find((i) => i.severity === 'error') ?? issues[0];
      if (worst) get().toast(`${c.number}: ${worst.message}${worst.fix ? ' - ' + worst.fix : ''}`, worst.severity === 'error' ? 'error' : 'warn');
    }
    return id;
  },

  duplicateCables(ids) {
    const made: Id[] = [];
    get().update((p) => {
      for (const id of ids) {
        const at = (e: 'from' | 'to') => {
          const xy = schematicBridge.endPosition?.(id, e);
          return xy ? { x: xy.x + 30, y: xy.y + 50 } : undefined;
        };
        const c = duplicateCable(p, id, { from: at('from'), to: at('to') });
        if (c) made.push(c.id);
      }
    });
    if (made.length) {
      set({ selection: { devices: [], cables: made } });
      const p = get().project!;
      get().toast(`Copied as ${made.map((id) => p.cables[id]?.number).join(', ')} - its ends are free, drag them onto ports.`, 'ok');
    }
  },

  deleteSelection() {
    const { selection } = get();
    if (!selection.devices.length && !selection.cables.length) return;
    get().update((p) => {
      for (const c of selection.cables) removeCable(p, c);
      for (const d of selection.devices) removeDevice(p, d);
    });
    set({ selection: { devices: [], cables: [] } });
  },

  async runAnalysis(focus, budget) {
    const p = get().project;
    if (!p) return;
    const job = await api.analyze(p, focus, budget);
    set({ analysisJobId: job.id });
    get().trackJob(job);
  },
}));

// ------------------------------------------------------------------ autosave

function scheduleSave() {
  useStore.setState({ saveState: 'dirty' });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), 1500);
}

async function flushSave() {
  clearTimeout(saveTimer);
  const { project, saveState } = useStore.getState();
  if (!project || (saveState !== 'dirty' && saveState !== 'error')) return;
  useStore.setState({ saveState: 'saving' });
  try {
    await api.saveProject(project);
    // Only mark saved if nothing changed while saving.
    if (useStore.getState().project === project) useStore.setState({ saveState: 'saved', saveError: undefined });
    else scheduleSave();
  } catch (e) {
    useStore.setState({ saveState: 'error', saveError: (e as Error).message });
  }
}

// ------------------------------------------------------------------ background jobs

async function pollJobs() {
  const { jobs } = useStore.getState();
  const active = Object.values(jobs).filter((j) => j.status === 'queued' || j.status === 'running');
  for (const j of active) {
    let fresh: Job;
    try {
      fresh = await api.job(j.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) resumeJob(j);
      continue;
    }
    fresh.meta = { ...(j.meta ?? {}), ...(fresh.meta ?? {}) };
    useStore.setState({ jobs: { ...useStore.getState().jobs, [j.id]: fresh } });
    if (fresh.status === 'done' || fresh.status === 'failed' || fresh.status === 'cancelled') onJobFinished(fresh);
  }
}

/** A job this page no longer knows (SignalForge was closed or reloaded before it finished): start research again. */
function resumeJob(j: Job) {
  const s = useStore.getState();
  const jobs = { ...s.jobs };
  delete jobs[j.id];
  useStore.setState({ jobs });
  const placeholder = j.meta?.placeholder as string | undefined;
  const m = placeholder ? s.project?.models[placeholder] : undefined;
  if (j.kind === 'research' && m?.research?.status === 'pending' && m.research.query) void s.research({ query: m.research.query, modelId: m.id, category: m.category });
}

function onJobFinished(job: Job) {
  const s = useStore.getState();
  if (job.kind === 'research') {
    const placeholder = job.meta?.placeholder as string | undefined;
    if (!placeholder) return;
    if (job.status === 'done' && job.result) {
      const model = job.result as DeviceModel;
      s.updateEverywhere((p) => {
        const old = p.models[placeholder];
        if (!old) return;
        const oldCategory = old.category;
        p.models[model.id] = structuredClone(model);
        if (model.id !== placeholder) {
          for (const d of Object.values(p.devices)) {
            if (d.modelId !== placeholder) continue;
            d.modelId = model.id;
            if (getCategory(model.category).prefix !== getCategory(oldCategory).prefix) d.tag = nextDeviceTag(p, model.category, d.zoneId);
          }
          // Drop cables that pointed at ports the placeholder never had (should be none).
          delete p.models[placeholder];
        }
      });
      s.toast(`Research finished: ${model.manufacturer} ${model.model} - ${model.ports.length} ports (${model.confidence ?? 'low'} confidence)`, model.confidence === 'low' ? 'warn' : 'ok');
      void s.refreshLibrary();
    } else {
      s.updateEverywhere((p) => {
        const m = p.models[placeholder];
        if (m?.research) {
          m.research.status = 'failed';
          m.research.error = job.error ?? job.status;
        }
      });
      s.toast(`Research failed for "${job.title.replace(/^Research: /, '')}": ${job.error ?? job.status}`, 'error');
    }
  } else if (job.kind === 'analysis' && job.id === s.analysisJobId) {
    if (job.status === 'done' && job.result) {
      const a = job.result as AiAnalysis;
      useStore.setState({ analysis: a });
      s.update((p) => {
        p.extensions = { ...(p.extensions ?? {}), lastAnalysis: a };
      }, { noUndo: true });
      s.toast('AI system review is ready', 'ok');
    } else s.toast(`AI review failed: ${job.error ?? job.status}`, 'error');
  }
}

// ------------------------------------------------------------------ selectors

export const useProject = () => useStore((s) => s.project);

// ------------------------------------------------------------------ cloud sync

/** A random id for this browser (research placeholders record which browser is running them). */
function browserId(): string {
  let id = localStorage.getItem('sf:browserId');
  if (!id) {
    id = newId('br');
    localStorage.setItem('sf:browserId', id);
  }
  return id;
}

const isEmptyProject = (p: Project) => !Object.keys(p.devices).length && !Object.keys(p.cables).length && !Object.keys(p.racks).length && !Object.keys(p.models).length;

function startSync() {
  void startCloud({
    state: (cloud) => {
      const before = useStore.getState().cloud;
      useStore.setState({ cloud });
      // Opened an invite link while signed out: show the sign-in box straight away.
      if (cloud.joinPending && !before.joinPending && !cloud.user) useStore.getState().openDialog('account', true);
    },
    openProjectId: () => useStore.getState().project?.id,
    isOpenUnsaved: () => ['dirty', 'saving'].includes(useStore.getState().saveState),
    applyRemote: (next, base) => useStore.getState().applyRemote(next, base),
    projectGone: (id) => void projectGone(id),
    projectRenamed: (oldId, nextId) => {
      const s = useStore.getState();
      if (s.project?.id !== oldId) return;
      const fix = (p: Project) => ({ ...p, id: nextId });
      useStore.setState({ project: fix(s.project), past: s.past.map(fix), future: s.future.map(fix) });
      localStorage.setItem('sf:lastProject', nextId);
      scheduleSave();
      void s.loadProjectList();
    },
    openProject: (id) => {
      const s = useStore.getState();
      void s.loadProjectList().then(() => s.openProject(id));
    },
    listChanged: (firstDownload) => void listChanged(firstDownload),
    libraryChanged: () => void useStore.getState().refreshLibrary(),
    uploadsChanged: () => useStore.setState({ uploadsVersion: useStore.getState().uploadsVersion + 1 }),
    toast: (text, kind) => useStore.getState().toast(text, kind),
  });
}

async function listChanged(firstDownload: boolean) {
  const s = useStore.getState();
  await s.loadProjectList();
  // A new computer starts with an empty project; once the cloud's projects arrive, open the latest of those instead.
  const cur = useStore.getState().project;
  if (!firstDownload || !cur || !isEmptyProject(cur) || useStore.getState().cloud.projects[cur.id]) return;
  const other = useStore.getState().projectList.find((p) => p.id !== cur.id);
  if (!other) return;
  clearTimeout(saveTimer);
  useStore.setState({ saveState: 'saved' });
  await s.openProject(other.id);
  await syncDb.removeProject(cur.id);
  await s.loadProjectList();
}

async function projectGone(id: Id) {
  const s = useStore.getState();
  const name = s.projectList.find((p) => p.id === id)?.name ?? s.project?.name ?? 'The project';
  await s.loadProjectList();
  if (useStore.getState().project?.id !== id) return;
  // Don't save it back: it was deleted for everyone, or this person was removed from it.
  clearTimeout(saveTimer);
  useStore.setState({ saveState: 'saved' });
  const next = useStore.getState().projectList.find((p) => p.id !== id);
  if (next) await s.openProject(next.id);
  else await s.newProject('My church AV system', '');
  s.toast(`"${name}" was deleted by its owner, or you were removed from it. A copy is in Projects → Recently deleted.`, 'warn');
}
