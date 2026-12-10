/**
 * Cloud sync engine. The browser copy (storage.ts) stays the working copy; this
 * keeps it in step with the cloud (cloud.ts) whenever the user is signed in.
 *
 * Bookkeeping in the `sync` store:
 *   p:<projectId>     { version, base, account } - the cloud version this browser last
 *                     had, and its content (the common starting point for merging)
 *   del:<projectId>   { account } - deleted here, still to be deleted / left in the cloud
 *   libdirty:<id>     the library model changed here, still to upload
 *   lib:<account>     { cursor, pushedAll } - how far the library download got
 *   up:<path>         this photo/PDF is in both places
 *
 * A sync round: send deletions, compare every project with the cloud list,
 * download what changed elsewhere (combining it with local changes, see
 * mergeProjects), upload what changed here, then the library and photos.
 * Rounds run when the page opens, after every local save, when another computer
 * changes something (live updates), when the connection comes back, and every
 * 30 seconds while the page is visible.
 */
import { deepEqual, mergeProjects, migrateProject, newId, type DeviceModel, type Project } from '@signalforge/core';
import { onLocalChange, syncDb, uploadIds, type LocalChange } from './storage';
import { cloudConfigured, CloudError, currentUser, onAuthChange, remote, signInWithGoogle, signOut, type CloudUser, type Member, type RemoteProject } from './cloud';

export type { CloudUser, Member } from './cloud';

export type CloudStatus = 'off' | 'signed-out' | 'syncing' | 'synced' | 'offline' | 'error';

export interface CloudState {
  configured: boolean;
  user: CloudUser | null;
  status: CloudStatus;
  error?: string;
  lastSync?: string;
  /** Projects that are in the cloud, with their members. */
  projects: Record<string, { members: Member[]; ownerId: string }>;
  /** A sign-in is needed to join a shared project (invite link opened while signed out). */
  joinPending?: boolean;
}

/** What the sync engine needs from the app (store.ts provides these). */
export interface SyncHooks {
  state(s: CloudState): void;
  openProjectId(): string | undefined;
  /** The open project has edits not yet written to browser storage. */
  isOpenUnsaved(): boolean;
  /** The open project changed in the cloud: combine with the edits on screen (relative to `base`) and save. */
  applyRemote(next: Project, base: Project | undefined): void;
  /** The open project was removed (owner deleted it, or this person was removed). */
  projectGone(id: string): void;
  projectRenamed(oldId: string, newId: string): void;
  openProject(id: string): void;
  listChanged(firstDownload: boolean): void;
  libraryChanged(): void;
  uploadsChanged(): void;
  toast(text: string, kind: 'info' | 'ok' | 'warn' | 'error'): void;
}

interface ProjectSync {
  version: number;
  base: Project;
  account: string;
  /** Who owns it in the cloud. */
  owner?: string;
}

let hooks: SyncHooks | undefined;
let user: CloudUser | null = null;
let state: CloudState = { configured: cloudConfigured, user: null, status: cloudConfigured ? 'signed-out' : 'off', projects: {} };
let unsubscribe: (() => void) | undefined;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let doneFiles = new Set<string>();
const failedFiles = new Set<string>();
let firstRound = true;
let userKnown = false;
let libraryChecked = false;

function setState(patch: Partial<CloudState>) {
  state = { ...state, ...patch };
  hooks?.state(state);
}

export function cloudState(): CloudState {
  return state;
}

const psKey = (id: string) => `p:${id}`;
const getPS = (id: string) => syncDb.get<ProjectSync>(psKey(id));
const setPS = (id: string, s: ProjectSync) => syncDb.put(psKey(id), s);
const delPS = (id: string) => syncDb.del(psKey(id));

/** Same content, ignoring the "last saved" time (which changes on every save). */
function sameContent(a: Project, b: Project | undefined): boolean {
  if (!b) return false;
  return deepEqual({ ...a, meta: { ...a.meta, updatedAt: '' } }, { ...b, meta: { ...b.meta, updatedAt: '' } });
}

/** The untouched starter project a new browser makes - not worth uploading. */
function isEmpty(p: Project): boolean {
  return !Object.keys(p.devices ?? {}).length && !Object.keys(p.cables ?? {}).length && !Object.keys(p.racks ?? {}).length && !Object.keys(p.models ?? {}).length;
}

const forceUpload = new Set<string>();

// ------------------------------------------------------------------ start / sign in / sign out

export async function startCloud(h: SyncHooks) {
  hooks = h;
  if (!cloudConfigured) return setState({ configured: false, status: 'off' });
  const params = new URLSearchParams(location.search);
  const join = params.get('join');
  const oauthError = params.get('error_description') ?? params.get('error');
  if (join || oauthError) {
    if (join && /^[0-9a-f]{64}$/.test(join)) sessionStorage.setItem('sf:join', join);
    for (const k of ['join', 'error', 'error_code', 'error_description']) params.delete(k);
    history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  }
  if (oauthError) hooks.toast(`Google sign-in did not finish: ${oauthError}`, 'error');

  onLocalChange((c) => void onLocal(c));
  let u: CloudUser | null = null;
  try {
    u = await currentUser();
  } catch (e) {
    setState({ status: 'error', error: (e as Error).message });
  }
  await onAuthChange((nu) => void setUser(nu)).catch(() => undefined);
  await setUser(u);
  window.addEventListener('online', () => requestSync(0));
  window.addEventListener('focus', () => requestSync(500));
  setInterval(() => {
    if (document.visibilityState === 'visible') requestSync(0);
  }, 30_000);
}

async function setUser(u: CloudUser | null) {
  if (userKnown && u?.id === user?.id) {
    if (u) setState({ user: u });
    return;
  }
  userKnown = true;
  user = u;
  unsubscribe?.();
  unsubscribe = undefined;
  if (!u) {
    setState({ user: null, status: 'signed-out', error: undefined, projects: {}, joinPending: !!sessionStorage.getItem('sf:join') });
    return;
  }
  setState({ user: u, status: 'syncing', error: undefined, joinPending: false });
  firstRound = true;
  libraryChecked = false;
  doneFiles = new Set((await syncDb.keys('up:')).map((k) => k.slice(3)));
  await syncDb.put('account', u.id);
  remote
    .subscribe(() => requestSync(400))
    .then((stop) => {
      if (user?.id === u.id) unsubscribe = stop;
      else stop();
    })
    .catch(() => undefined);
  await joinIfInvited();
  requestSync(0);
}

export async function cloudSignIn() {
  await signInWithGoogle(); // the page goes to Google and comes back signed in
}

/** Changes made here that have not reached the cloud yet. */
async function unsyncedCount(): Promise<number> {
  let n = (await syncDb.keys('del:')).length + (await syncDb.keys('libdirty:')).length;
  for (const p of await syncDb.allProjects()) {
    const s = await getPS(p.id);
    if (s ? !sameContent(p, s.base) : !isEmpty(p)) n++;
  }
  return n;
}

/**
 * Sign out of this browser. With `removeLocal`, everything SignalForge keeps in
 * this browser is erased too (for a shared computer) - refused while there are
 * changes the cloud does not have yet.
 */
export async function cloudSignOut(removeLocal: boolean) {
  if (removeLocal) {
    await syncNow();
    const n = await unsyncedCount();
    if (n) throw new CloudError(`${n} change${n === 1 ? ' has' : 's have'} not reached the cloud yet, so nothing was removed. Connect to the internet, wait for "Synced", then try again (or use "Back up everything" first).`);
  }
  await signOut();
  await setUser(null);
  if (removeLocal) {
    await syncDb.clearAll();
    localStorage.removeItem('sf:lastProject');
    localStorage.removeItem('sf:geminiKey');
    location.reload();
  }
}

// ------------------------------------------------------------------ local changes

async function onLocal(c: LocalChange) {
  if (c.kind === 'project-deleted') {
    const s = await getPS(c.id);
    if (s) await syncDb.put(`del:${c.id}`, { account: s.account });
  } else if (c.kind === 'project-restored') {
    if (await syncDb.get(`del:${c.id}`)) await syncDb.del(`del:${c.id}`);
    else await delPS(c.id); // left or deleted in the cloud: upload it again as it is now
  } else if (c.kind === 'model' || c.kind === 'model-deleted') {
    await syncDb.put(`libdirty:${c.id}`, 1);
  }
  requestSync(c.kind === 'project' ? 1500 : 300);
}

export function requestSync(delay = 0) {
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export async function syncNow(): Promise<void> {
  if (!user) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncRound();
    } while (again && user);
  })().finally(() => {
    running = null;
  });
  return running;
}

// ------------------------------------------------------------------ one round

async function syncRound() {
  const me = user?.id;
  if (!me || !hooks) return;
  setState({ status: 'syncing' });
  try {
    await sendDeletions(me);
    const [list, members] = await Promise.all([remote.listProjects(), remote.listMembers()]);
    const byProject: CloudState['projects'] = {};
    for (const r of list) if (!r.deleted) byProject[r.id] = { members: [], ownerId: r.ownerId };
    for (const m of members) byProject[m.projectId]?.members.push(m);
    const downloaded = await pullProjects(me, list);
    const firstUploads = await pushProjects(me, new Set(list.map((r) => r.id)));
    await syncLibrary(me);
    await syncFiles(me);
    if (firstUploads) {
      // Projects uploaded for the first time in this round are in the cloud now.
      for (const m of await remote.listMembers()) {
        if (byProject[m.projectId]?.members.some((x) => x.userId === m.userId)) continue;
        (byProject[m.projectId] ??= { members: [], ownerId: m.userId }).members.push(m);
      }
    }
    setState({ status: 'synced', error: undefined, lastSync: new Date().toISOString(), projects: byProject });
    if (downloaded || firstRound) hooks.listChanged(firstRound && downloaded);
    firstRound = false;
  } catch (e) {
    const err = e instanceof CloudError ? e : new CloudError((e as Error)?.message ?? String(e));
    setState({ status: err.offline ? 'offline' : 'error', error: err.message });
    if (/signed out/i.test(err.message)) await setUser(null);
  }
}

async function sendDeletions(me: string) {
  for (const key of await syncDb.keys('del:')) {
    const d = await syncDb.get<{ account: string }>(key);
    if (d?.account !== me) continue;
    const id = key.slice(4);
    await remote.deleteProject(id);
    await syncDb.del(key);
    await delPS(id);
  }
}

/** Bring in what changed elsewhere. Returns true if the project list changed. */
async function pullProjects(me: string, list: RemoteProject[]): Promise<boolean> {
  const h = hooks!;
  const locals = new Map((await syncDb.allProjects()).map((p) => [p.id, p]));
  let changed = false;
  for (const r of list) {
    if (await syncDb.get(`del:${r.id}`)) continue;
    const s = await getPS(r.id);
    const local = locals.get(r.id);
    if (r.deleted) {
      if (local && s) {
        await syncDb.trashProject(r.id, r.ownerId === me ? 'deleted on another computer' : 'deleted by its owner');
        await delPS(r.id);
        if (h.openProjectId() === r.id) h.projectGone(r.id);
        changed = true;
      }
      continue;
    }
    if (local && s && s.version >= r.version) {
      if (s.account !== me || s.owner !== r.ownerId) await setPS(r.id, { ...s, account: me, owner: r.ownerId });
      continue;
    }
    const got = await remote.getProject(r.id);
    if (!got || got.deleted) continue;
    const cloud = migrateProject(got.data);
    if (!local) {
      await syncDb.putProject(cloud);
      await setPS(r.id, { version: got.version, base: cloud, account: me, owner: r.ownerId });
      changed = true;
      continue;
    }
    if (h.openProjectId() === r.id) {
      // The page combines it with any edits on screen, then saves (and that save is uploaded).
      await setPS(r.id, { version: got.version, base: cloud, account: me, owner: r.ownerId });
      h.applyRemote(cloud, s?.base);
    } else {
      await syncDb.putProject(mergeProjects(s?.base, local, cloud));
      await setPS(r.id, { version: got.version, base: cloud, account: me, owner: r.ownerId });
    }
    changed = true;
  }
  // Projects this browser had from the cloud that are no longer there for this person.
  const inCloud = new Set(list.map((r) => r.id));
  for (const id of locals.keys()) {
    if (inCloud.has(id)) continue;
    const s = await getPS(id);
    if (!s || s.account !== me) continue;
    if (s.owner === me) {
      // Your own project is missing from the cloud (e.g. the cloud database was replaced): upload it again, photos too.
      await delPS(id);
      await forgetFiles(`p/${id}/`);
      libraryChecked = false;
      continue;
    }
    await syncDb.trashProject(id, 'no longer shared with you');
    await delPS(id);
    if (h.openProjectId() === id) h.projectGone(id);
    changed = true;
  }
  return changed;
}

/** Upload what changed here. Returns true if a project went to the cloud for the first time. */
async function pushProjects(me: string, inCloud: Set<string>): Promise<boolean> {
  const h = hooks!;
  let first = false;
  for (const local of await syncDb.allProjects()) {
    // Edits still on screen: the page saves them shortly, and that save starts another round.
    if (h.openProjectId() === local.id && h.isOpenUnsaved()) continue;
    if (await syncDb.get(`del:${local.id}`)) continue;
    const s = await getPS(local.id);
    if (s && s.account !== me) continue; // synced by someone else who used this browser
    if (!s && isEmpty(local) && !forceUpload.has(local.id)) continue;
    if (s && sameContent(local, s.base)) continue;
    if (!s && !inCloud.has(local.id)) first = true;
    await pushProject(me, local, s);
  }
  return first;
}

async function pushProject(me: string, local: Project, s: ProjectSync | undefined) {
  const h = hooks!;
  let data = local;
  let base = s?.base;
  let version = s?.version ?? 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await remote.saveProject(data.id, data, version);
    if (res.ok) {
      await setPS(data.id, { version: res.version, base: data, account: me, owner: s?.owner ?? (version === 0 ? me : undefined) });
      forceUpload.delete(data.id);
      return;
    }
    if (res.reason === 'conflict') {
      // Someone else saved first: combine both sets of changes and try again.
      const cloud = migrateProject(res.data);
      const oldBase = base;
      base = cloud;
      version = res.version;
      if (h.openProjectId() === data.id) {
        await setPS(data.id, { version, base: cloud, account: me, owner: s?.owner });
        h.applyRemote(cloud, oldBase); // the page merges, saves, and that save is uploaded next round
        return;
      }
      data = mergeProjects(oldBase, data, cloud);
      await syncDb.putProject(data);
      continue;
    }
    if (res.reason === 'forbidden') {
      // The id belongs to a project this person cannot change (e.g. a copy of someone else's
      // project file, or one they were removed from): keep it as their own copy.
      const copy: Project = { ...structuredClone(data), id: newId('prj') };
      await syncDb.putProject(copy);
      await syncDb.removeProject(data.id);
      await delPS(data.id);
      if (h.openProjectId() === data.id) h.projectRenamed(data.id, copy.id);
      h.toast(`"${data.name}" belongs to someone else's account, so it was saved to your account as your own copy.`, 'info');
      await pushProject(me, copy, undefined);
      return;
    }
    // reason 'deleted': its owner deleted it.
    await syncDb.trashProject(data.id, 'deleted by its owner');
    await delPS(data.id);
    if (h.openProjectId() === data.id) h.projectGone(data.id);
    return;
  }
}

// ------------------------------------------------------------------ device library

async function syncLibrary(me: string) {
  const st = (await syncDb.get<{ cursor: number; pushedAll: boolean }>(`lib:${me}`)) ?? { cursor: 0, pushedAll: false };
  const locals = new Map((await syncDb.allLibrary()).map((m) => [m.id, m]));
  if (st.pushedAll && !libraryChecked) {
    // Once per visit: if the cloud has fewer models than this browser (e.g. its database was replaced), send them all again.
    if ((await remote.countLibrary()) < locals.size) {
      st.pushedAll = false;
      st.cursor = 0;
      await forgetFiles(`u/${me}/`);
    }
  }
  libraryChecked = true;
  const dirtyKeys = await syncDb.keys('libdirty:');
  const ids = new Set(dirtyKeys.map((k) => k.slice(9)));
  if (!st.pushedAll) for (const id of locals.keys()) ids.add(id);
  const now = new Date().toISOString();
  const rows = [...ids].map((id) => {
    const m = locals.get(id);
    return m ? { id, data: m, updated_at: m.updatedAt ?? now, deleted: false } : { id, data: null, updated_at: now, deleted: true };
  });
  for (let i = 0; i < rows.length; i += 100) await remote.pushLibrary(rows.slice(i, i + 100));
  for (const k of dirtyKeys) await syncDb.del(k);
  st.pushedAll = true;

  let changed = false;
  for (;;) {
    const got = await remote.pullLibrary(st.cursor);
    for (const r of got) {
      st.cursor = Math.max(st.cursor, r.seq);
      const local = locals.get(r.id);
      const localAt = Date.parse(local?.updatedAt ?? '') || 0;
      const cloudAt = Date.parse(r.updatedAt) || 0;
      if (r.deleted) {
        if (local && localAt <= cloudAt) {
          await syncDb.trashModel(r.id);
          locals.delete(r.id);
          changed = true;
        }
      } else if (r.data && (!local || localAt < cloudAt)) {
        const m: DeviceModel = { ...r.data, updatedAt: r.data.updatedAt ?? r.updatedAt };
        await syncDb.putModel(m);
        locals.set(r.id, m);
        changed = true;
      }
    }
    if (got.length < 500) break;
  }
  await syncDb.put(`lib:${me}`, st);
  if (changed) hooks?.libraryChanged();
}

// ------------------------------------------------------------------ photos and PDFs

async function syncFiles(me: string) {
  let gotNew = false;
  for (const p of await syncDb.allProjects()) {
    const s = await getPS(p.id);
    if (!s || s.account !== me) continue;
    for (const id of uploadIds(p)) gotNew = (await syncFile(`p/${p.id}/${id}`, id)) || gotNew;
  }
  for (const m of await syncDb.allLibrary()) for (const id of uploadIds(m)) gotNew = (await syncFile(`u/${me}/${id}`, id)) || gotNew;
  if (gotNew) hooks?.uploadsChanged();
}

/** Make sure a photo is both here and in the cloud. Returns true if it was downloaded. */
async function syncFile(path: string, id: string): Promise<boolean> {
  if (doneFiles.has(path) || failedFiles.has(path)) return false;
  let downloaded = false;
  try {
    const here = await syncDb.getUpload(id);
    if (here) await remote.uploadFile(path, here.blob, here.mime);
    else {
      const blob = await remote.downloadFile(path);
      if (!blob) return false; // not uploaded yet by whoever added it; try again next round
      await syncDb.putUpload(id, blob, blob.type || mimeOf(id));
      downloaded = true;
    }
  } catch (e) {
    if (e instanceof CloudError && e.offline) throw e;
    failedFiles.add(path); // e.g. too big for the cloud; don't retry until the page is reopened
    return false;
  }
  doneFiles.add(path);
  await syncDb.put(`up:${path}`, 1);
  return downloaded;
}

async function forgetFiles(prefix: string) {
  for (const k of await syncDb.keys(`up:${prefix}`)) {
    await syncDb.del(k);
    doneFiles.delete(k.slice(3));
  }
}

function mimeOf(id: string): string {
  const ext = id.split('.').pop()?.toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' } as Record<string, string>)[ext ?? ''] ?? 'application/octet-stream';
}

// ------------------------------------------------------------------ sharing

/** Make sure a project is in the cloud (even if it is still empty), e.g. before sharing it. */
export async function ensureUploaded(projectId: string) {
  forceUpload.add(projectId);
  await syncNow();
  if (!state.projects[projectId]) throw new CloudError(state.error ?? 'The project could not be uploaded yet. Check the internet connection and try again.');
}

export function inviteLink(token: string): string {
  return new URL(`${import.meta.env.BASE_URL}?join=${token}`, location.origin).toString();
}

export async function createInvite(projectId: string): Promise<string> {
  await ensureUploaded(projectId);
  return inviteLink(await remote.createInvite(projectId));
}

export async function revokeInvites(projectId: string) {
  await remote.revokeInvites(projectId);
}

export async function removeMember(projectId: string, userId: string) {
  await remote.removeMember(projectId, userId);
  await syncNow();
}

/** Join the project of an invite link this browser opened (once signed in). */
async function joinIfInvited() {
  const token = sessionStorage.getItem('sf:join');
  if (!token || !user || !hooks) return;
  sessionStorage.removeItem('sf:join');
  try {
    const r = await remote.acceptInvite(token);
    await syncNow();
    hooks.openProject(r.project_id);
    hooks.toast(`You joined "${r.name}". Changes you and the rest of the team make now appear on everyone's computers.`, 'ok');
  } catch (e) {
    hooks.toast((e as Error).message, 'error');
  }
}
