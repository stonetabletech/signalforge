/**
 * Everything the screens need from "the backend". SignalForge runs entirely in
 * the browser: storage is IndexedDB (backend/storage), AI calls go straight
 * from this page to Google Gemini with the user's own key (backend/ai), and
 * research runs in an in-page queue (backend/jobs).
 */
import { builtinLibrary, migrateProject, type AiAnalysis, type ChatMessage, type ChatTurnResult, type DeviceModel, type Project } from '@signalforge/core';
import * as storage from './backend/storage';
import type { Upload } from './backend/storage';
import { publicConfig, saveConfig, type AppConfig } from './backend/config';
import { cancelJob, enqueue, getJob, listJobs, type Job } from './backend/jobs';
import { aiErrorMessage, listModels, testConnection } from './backend/ai/gemini';
import { researchDevice, type ResearchInput } from './backend/ai/research';
import { identifyConnectors, identifyDevice, type ConnectorIdentification, type DeviceIdentification } from './backend/ai/vision';
import { parseBom, type BomItem } from './backend/ai/parse';
import { analyzeSystem } from './backend/ai/analyze';
import { chatTurn, type ChatHandlers } from './backend/ai/chat';

export type { ProjectSummary, TrashRow, Upload } from './backend/storage';
export type { Job } from './backend/jobs';
export type { BomItem, ConnectorIdentification, DeviceIdentification };

export interface PublicSettings {
  model: string;
  searchModel: string;
  webSearch: boolean;
  country: string;
  city?: string;
  timezone: string;
  keySource: 'settings' | 'none';
  keyHint?: string;
  models: { id: string; name: string }[];
  searchModels: { id: string; name: string }[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const bad = (message: string) => new ApiError(400, message);

/** Run an AI call, turning failures into plain-language ApiErrors. */
async function ai<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const m = aiErrorMessage(e);
    throw new ApiError(m.status, m.message);
  }
}

const modelId = (v: unknown) => (typeof v === 'string' && /^[\w.\-/]{3,80}$/.test(v.trim()) ? v.trim().replace(/^models\//, '') : undefined);

export const api = {
  settings: async (): Promise<PublicSettings> => publicConfig(),
  saveSettings: async (b: Partial<PublicSettings> & { apiKey?: string | null }): Promise<PublicSettings> => {
    const patch: Omit<Partial<AppConfig>, 'geminiKey'> & { geminiKey?: string | null } = {};
    if (b.apiKey === null || typeof b.apiKey === 'string') patch.geminiKey = b.apiKey;
    if (modelId(b.model)) patch.model = modelId(b.model);
    if (modelId(b.searchModel)) patch.searchModel = modelId(b.searchModel);
    if (typeof b.webSearch === 'boolean') patch.webSearch = b.webSearch;
    if (typeof b.country === 'string') patch.country = b.country.slice(0, 2).toUpperCase();
    if (typeof b.city === 'string') patch.city = b.city.slice(0, 80) || undefined;
    if (typeof b.timezone === 'string') patch.timezone = b.timezone;
    saveConfig(patch);
    return publicConfig();
  },
  testConnection: () => testConnection(),
  /** Gemini models the saved key can use (empty, with error, when not connected). */
  models: async (): Promise<{ models: { id: string; name: string; description?: string }[]; error?: string }> => {
    try {
      return { models: await listModels() };
    } catch (e) {
      return { models: [], error: aiErrorMessage(e).message };
    }
  },

  projects: () => storage.listProjects(),
  project: async (id: string): Promise<Project> => {
    const p = await storage.getProject(id);
    if (!p) throw new ApiError(404, 'Project not found');
    return p;
  },
  saveProject: async (p: Project) => {
    const updatedAt = new Date().toISOString();
    await storage.saveProject({ ...p, meta: { ...p.meta, updatedAt } });
    return { ok: true, updatedAt };
  },
  deleteProject: (id: string) => storage.deleteProject(id),
  backups: (id: string) => storage.listBackups(id),
  backup: async (id: string, name: string): Promise<Project> => {
    const p = await storage.getBackup(id, name);
    if (!p) throw new ApiError(404, 'Backup not found');
    return migrateProject(structuredClone(p));
  },
  trash: () => storage.listTrash(),
  restoreTrash: (key: string) => storage.restoreTrash(key),
  /** One project as a file, photos included. */
  projectFile: (p: Project) => storage.projectFile(p),
  /** Unwrap a project file (storing its photos); older bare-project files pass through. */
  readProjectFile: (raw: unknown) => storage.readProjectFile(raw),
  /** Every project, the device library and all photos in one file. */
  backupFile: () => storage.backupFile(),
  restoreBackupFile: (raw: unknown) => storage.restoreBackupFile(raw),

  library: async (): Promise<{ builtin: DeviceModel[]; user: DeviceModel[] }> => ({ builtin: builtinLibrary(), user: await storage.listLibrary() }),
  saveLibraryModel: async (m: DeviceModel): Promise<DeviceModel> => {
    if (!m?.id || !Array.isArray(m.ports)) throw bad('Invalid model');
    return storage.saveLibraryModel(m);
  },
  deleteLibraryModel: (id: string) => storage.deleteLibraryModel(id),

  upload: async (dataUrl: string, name?: string) => {
    try {
      return await storage.saveUpload(dataUrl, name);
    } catch (e) {
      throw new ApiError((e as { status?: number }).status ?? 500, (e as Error).message);
    }
  },

  job: async <R = unknown>(id: string): Promise<Job<R>> => {
    const j = getJob(id);
    if (!j) throw new ApiError(404, 'Job not found');
    return j as Job<R>;
  },
  jobs: async () => listJobs(),
  cancelJob: async (id: string) => cancelJob(id),

  research: async (input: ResearchInput): Promise<Job<DeviceModel>> => {
    if (!input?.query?.trim()) throw bad('query required');
    return enqueue('research', `Research: ${input.query}`, (ctx) => researchDevice(input, ctx), { query: input.query, modelId: input.modelId });
  },
  analyze: async (project: Project, focus?: string, budget?: number): Promise<Job<AiAnalysis>> =>
    enqueue('analysis', `System review: ${project.name}`, (ctx) => analyzeSystem({ project: migrateProject(structuredClone(project)), focus, budget }, ctx)),
  identifyDevice: (imageIds: string[], hint?: string) => ai(async () => {
    if (!imageIds?.length) throw bad('Add a photo first.');
    return identifyDevice(imageIds, hint);
  }),
  identifyConnector: (imageIds: string[], hint?: string) => ai(async () => {
    if (!imageIds?.length) throw bad('Add a photo first.');
    return identifyConnectors(imageIds, hint);
  }),
  parseBom: (text: string, imageIds?: string[]) => ai(async () => {
    if (!text?.trim() && !imageIds?.length) throw bad('Paste a list or attach a photo first.');
    return parseBom(text ?? '', imageIds);
  }),
  /** One assistant turn, streamed through the handlers. */
  chat: (messages: ChatMessage[], on: ChatHandlers, signal: AbortSignal): Promise<ChatTurnResult> => chatTurn(messages, on, signal),
};

/** Read a File as a data URL, shrinking large photos so uploads stay quick. */
export async function fileToDataUrl(file: File, maxDim = 2000): Promise<string> {
  const raw = await new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(file);
  });
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return raw;
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = raw;
  });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  if (scale === 1 && file.size < 3_000_000) return raw;
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

export async function uploadFiles(files: FileList | File[]): Promise<Upload[]> {
  const out: Upload[] = [];
  for (const f of Array.from(files)) out.push(await api.upload(await fileToDataUrl(f), f.name));
  return out;
}

/** Pull serial numbers out of free text like "ALLEN & HEATH ZED2402 MIXER S/NO. Z242X-01001330". */
export function splitSerial(text: string): { query: string; serial?: string } {
  const re = /\b(?:s\s*\/\s*no\.?|s\s*\/\s*n\.?|serial(?:\s*(?:no\.?|number|#))?|sn)\s*[:#.]?\s*([A-Z0-9][A-Z0-9\-/.]{3,})/i;
  const m = re.exec(text);
  if (!m) return { query: text.trim() };
  return { query: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').replace(/[,;]\s*$/, '').trim(), serial: m[1].replace(/[.,;]$/, '') };
}
