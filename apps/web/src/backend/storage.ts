/**
 * Storage in this browser (IndexedDB): projects, rolling backups, the user's
 * device library, photos/PDFs and recently deleted items. Nothing leaves the
 * computer except what is sent to Gemini for an AI feature, and the files the
 * user exports.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { migrateProject, type DeviceModel, type Project } from '@signalforge/core';

export interface ProjectSummary {
  id: string;
  name: string;
  venue?: string;
  updatedAt?: string;
  devices: number;
  cables: number;
}

export interface Upload {
  id: string;
  /** `upload:<id>` - shown with useUploadUrl(), which turns it into a browser object URL. */
  url: string;
  mime: string;
  bytes: number;
  name?: string;
}

interface UploadRow {
  id: string;
  mime: string;
  bytes: number;
  name?: string;
  blob: Blob;
  createdAt: string;
}

interface BackupRow {
  key: string; // `${projectId}/${name}`
  projectId: string;
  name: string;
  project: Project;
}

export interface TrashRow {
  key: string;
  kind: 'project' | 'model';
  name: string;
  deletedAt: string;
  data: Project | DeviceModel;
}

interface SfDB extends DBSchema {
  projects: { key: string; value: Project };
  backups: { key: string; value: BackupRow; indexes: { byProject: string } };
  library: { key: string; value: DeviceModel };
  uploads: { key: string; value: UploadRow };
  trash: { key: string; value: TrashRow };
}

let dbp: Promise<IDBPDatabase<SfDB>> | undefined;

function db(): Promise<IDBPDatabase<SfDB>> {
  dbp ??= openDB<SfDB>('signalforge', 1, {
    upgrade(d) {
      d.createObjectStore('projects', { keyPath: 'id' });
      d.createObjectStore('backups', { keyPath: 'key' }).createIndex('byProject', 'projectId');
      d.createObjectStore('library', { keyPath: 'id' });
      d.createObjectStore('uploads', { keyPath: 'id' });
      d.createObjectStore('trash', { keyPath: 'key' });
    },
    blocking() {
      // A newer SignalForge opened in another tab: let it upgrade, then reload here.
      void dbp?.then((d) => d.close());
      location.reload();
    },
  });
  return dbp;
}

/** Ask the browser not to clear SignalForge's storage when the disk gets full. */
let persistAsked = false;
function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  void navigator.storage?.persist?.().catch(() => undefined);
}

const nowIso = () => new Date().toISOString();
const randomHex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

// ------------------------------------------------------------------ projects

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await (await db()).getAll('projects');
  return all
    .map((p) => ({ id: p.id, name: p.name, venue: p.meta?.venue, updatedAt: p.meta?.updatedAt, devices: Object.keys(p.devices ?? {}).length, cables: Object.keys(p.cables ?? {}).length }))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export async function getProject(id: string): Promise<Project | undefined> {
  const p = await (await db()).get('projects', id);
  return p ? migrateProject(p) : undefined;
}

const BACKUP_EVERY_MS = 10 * 60 * 1000;
const KEEP_BACKUPS = 30;
const lastBackup = new Map<string, number>();

export async function saveProject(project: Project): Promise<Project> {
  askPersist();
  const d = await db();
  const id = project.id;
  const old = await d.get('projects', id);
  // Rolling backups of the previous version: at most one every 10 minutes per project, keep the last 30.
  if (old) {
    const names = (await d.getAllKeysFromIndex('backups', 'byProject', id)).map((k) => k.slice(id.length + 1)).sort();
    if (!lastBackup.has(id) && names.length) lastBackup.set(id, Date.parse(names[names.length - 1].replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z\.json$/, 'T$1:$2:$3.$4Z')) || 0);
    if (Date.now() - (lastBackup.get(id) ?? 0) > BACKUP_EVERY_MS) {
      const name = `${nowIso().replace(/[:.]/g, '-')}.json`;
      await d.put('backups', { key: `${id}/${name}`, projectId: id, name, project: old });
      lastBackup.set(id, Date.now());
      names.push(name);
      for (const n of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) await d.delete('backups', `${id}/${n}`);
    }
  }
  await d.put('projects', project);
  return project;
}

export async function listBackups(id: string): Promise<string[]> {
  const keys = await (await db()).getAllKeysFromIndex('backups', 'byProject', id);
  return keys.map((k) => k.slice(id.length + 1)).sort().reverse();
}

export async function getBackup(id: string, name: string): Promise<Project | undefined> {
  return (await (await db()).get('backups', `${id}/${name}`))?.project;
}

/** Deleting moves a project to "Recently deleted" (kept 30 days), so nothing is lost by accident. */
export async function deleteProject(id: string) {
  const d = await db();
  const p = await d.get('projects', id);
  if (!p) return;
  await d.put('trash', { key: `project/${id}/${Date.now()}`, kind: 'project', name: p.name, deletedAt: nowIso(), data: p });
  await d.delete('projects', id);
}

// ------------------------------------------------------------------ device library (AI-researched + custom models)

export async function listLibrary(): Promise<DeviceModel[]> {
  const all = await (await db()).getAll('library');
  return all.sort((a, b) => `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`));
}

export async function getLibraryModel(id: string): Promise<DeviceModel | undefined> {
  return (await db()).get('library', id);
}

export async function saveLibraryModel(m: DeviceModel): Promise<DeviceModel> {
  askPersist();
  const copy = structuredClone({ ...m, updatedAt: nowIso() });
  await (await db()).put('library', copy);
  return copy;
}

export async function deleteLibraryModel(id: string) {
  const d = await db();
  const m = await d.get('library', id);
  if (!m) return;
  await d.put('trash', { key: `model/${id}/${Date.now()}`, kind: 'model', name: `${m.manufacturer} ${m.model}`.trim(), deletedAt: nowIso(), data: m });
  await d.delete('library', id);
}

// ------------------------------------------------------------------ recently deleted

export async function listTrash(): Promise<Omit<TrashRow, 'data'>[]> {
  const d = await db();
  const all = await d.getAll('trash');
  // Empty anything deleted more than 30 days ago.
  const cutoff = Date.now() - 30 * 86400_000;
  for (const t of all) if (Date.parse(t.deletedAt) < cutoff) await d.delete('trash', t.key);
  return all
    .filter((t) => Date.parse(t.deletedAt) >= cutoff)
    .map(({ data: _data, ...t }) => t)
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export async function restoreTrash(key: string): Promise<TrashRow | undefined> {
  const d = await db();
  const t = await d.get('trash', key);
  if (!t) return undefined;
  if (t.kind === 'project') await d.put('projects', t.data as Project);
  else await d.put('library', t.data as DeviceModel);
  await d.delete('trash', key);
  return t;
}

// ------------------------------------------------------------------ uploads (photos, manuals)

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(dataUrl);
  if (!m) throw Object.assign(new Error('Expected a base64 data URL'), { status: 400 });
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}

const objectUrls = new Map<string, string>();

export async function saveUpload(dataUrl: string, name?: string, id?: string): Promise<Upload> {
  askPersist();
  const blob = dataUrlToBlob(dataUrl);
  const ext = MIME_EXT[blob.type];
  if (!ext) throw Object.assign(new Error(`Unsupported file type ${blob.type}. Use JPEG, PNG, WebP, GIF or PDF.`), { status: 400 });
  const uid = id && /^[\w.-]{1,120}$/.test(id) ? id : `${randomHex(8)}.${ext}`;
  await (await db()).put('uploads', { id: uid, mime: blob.type, bytes: blob.size, name, blob, createdAt: nowIso() });
  if (!objectUrls.has(uid)) objectUrls.set(uid, URL.createObjectURL(blob));
  return { id: uid, url: `upload:${uid}`, mime: blob.type, bytes: blob.size, name };
}

/** A photo or PDF as base64, for sending to Gemini. */
export async function readUpload(id: string): Promise<{ mime: string; base64: string } | undefined> {
  const row = await (await db()).get('uploads', id);
  if (!row) return undefined;
  const dataUrl = await blobToDataUrl(row.blob);
  return { mime: row.mime, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

/** A browser URL that shows a stored photo (undefined if it is not in this browser). */
export async function uploadObjectUrl(id: string): Promise<string | undefined> {
  const hit = objectUrls.get(id);
  if (hit) return hit;
  const row = await (await db()).get('uploads', id);
  if (!row) return undefined;
  const url = URL.createObjectURL(row.blob);
  objectUrls.set(id, url);
  return url;
}

export function cachedUploadUrl(id: string): string | undefined {
  return objectUrls.get(id);
}

// ------------------------------------------------------------------ files: one project, or everything

interface UploadFile {
  id: string;
  name?: string;
  dataUrl: string;
}

/** Ids of the photos/PDFs a project or model refers to. */
function uploadIds(x: unknown): string[] {
  return [...new Set([...JSON.stringify(x).matchAll(/"upload:([\w.-]+)"/g)].map((m) => m[1]))];
}

async function uploadFiles(ids: string[]): Promise<UploadFile[]> {
  const d = await db();
  const out: UploadFile[] = [];
  for (const id of ids) {
    const row = await d.get('uploads', id);
    if (row) out.push({ id, name: row.name, dataUrl: await blobToDataUrl(row.blob) });
  }
  return out;
}

async function restoreUploads(files: unknown) {
  if (!Array.isArray(files)) return;
  const d = await db();
  for (const f of files as UploadFile[]) {
    if (typeof f?.id !== 'string' || typeof f.dataUrl !== 'string') continue;
    if (!(await d.get('uploads', f.id))) await saveUpload(f.dataUrl, f.name, f.id).catch(() => undefined);
  }
}

/** One project as a file, with its photos, so it opens on any computer. */
export async function projectFile(p: Project) {
  return { format: 'signalforge-project', version: 1, exportedAt: nowIso(), project: p, uploads: await uploadFiles(uploadIds(p)) };
}

/** Read a project file (or a bare project, as older versions exported it) and store its photos. */
export async function readProjectFile(raw: unknown): Promise<unknown> {
  const f = raw as { format?: string; project?: unknown; uploads?: unknown };
  if (f?.format === 'signalforge-project') {
    await restoreUploads(f.uploads);
    return f.project;
  }
  return raw;
}

/** Everything in this browser, as one file. */
export async function backupFile() {
  const d = await db();
  const projects = await d.getAll('projects');
  const library = await d.getAll('library');
  return { format: 'signalforge-backup', version: 1, exportedAt: nowIso(), projects, library, uploads: await uploadFiles(uploadIds([projects, library])) };
}

/** Restore a backup file. Newer copies already in this browser are kept. */
export async function restoreBackupFile(raw: unknown): Promise<{ projects: number; models: number }> {
  const f = raw as { format?: string; projects?: Project[]; library?: DeviceModel[]; uploads?: unknown };
  if (f?.format !== 'signalforge-backup') throw new Error('This is not a SignalForge backup file.');
  const d = await db();
  await restoreUploads(f.uploads);
  let projects = 0;
  let models = 0;
  for (const raw of f.projects ?? []) {
    if (!raw?.id) continue;
    const p = migrateProject(raw);
    const cur = await d.get('projects', p.id);
    if (cur && (cur.meta?.updatedAt ?? '') >= (p.meta?.updatedAt ?? '')) continue;
    await d.put('projects', p);
    projects++;
  }
  for (const m of f.library ?? []) {
    if (!m?.id || !Array.isArray(m.ports)) continue;
    const cur = await d.get('library', m.id);
    if (cur && (cur.updatedAt ?? '') >= (m.updatedAt ?? '')) continue;
    await d.put('library', m);
    models++;
  }
  return { projects, models };
}
