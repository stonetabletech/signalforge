/**
 * The cloud sync project (Supabase): Google sign-in and the calls sync.ts makes.
 * Only used when the site was built with VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY (apps/web/.env.production); the database side
 * is supabase/migrations/0001_signalforge_sync.sql.
 */
import type { RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import type { DeviceModel, Project } from '@signalforge/core';

const CLOUD_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
const CLOUD_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
export const cloudConfigured = !!(CLOUD_URL && CLOUD_KEY);

export interface CloudUser {
  id: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
}

export interface RemoteProject {
  id: string;
  name: string;
  version: number;
  deleted: boolean;
  ownerId: string;
  updatedAt: string;
}

export interface Member {
  projectId: string;
  userId: string;
  role: 'owner' | 'editor';
  email?: string;
  name?: string;
}

export type SaveResult =
  | { ok: true; version: number }
  | { ok: false; reason: 'conflict'; version: number; data: Project; deleted: boolean }
  | { ok: false; reason: 'forbidden' | 'deleted' };

export interface LibraryRow {
  id: string;
  data: DeviceModel | null;
  updatedAt: string;
  deleted: boolean;
  seq: number;
}

/** A problem talking to the cloud. `offline` = no connection (try again later). */
export class CloudError extends Error {
  constructor(message: string, readonly offline = false) {
    super(message);
  }
}

let clientP: Promise<SupabaseClient> | undefined;

export function client(): Promise<SupabaseClient> {
  if (!cloudConfigured) return Promise.reject(new CloudError('Cloud sync is not set up on this website.'));
  clientP ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(CLOUD_URL, CLOUD_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'sf:cloud-auth' },
    }),
  );
  return clientP;
}

function toUser(s: Session | null): CloudUser | null {
  const u = s?.user;
  if (!u) return null;
  const md = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return { id: u.id, email: u.email, name: md.full_name ?? md.name ?? u.email, avatarUrl: md.avatar_url ?? md.picture };
}

function isOffline(e: unknown): boolean {
  const m = String((e as Error)?.message ?? e);
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(m);
}

function fail(e: unknown, what: string): CloudError {
  if (e instanceof CloudError) return e;
  if (isOffline(e)) return new CloudError('No internet connection. Changes are kept on this computer and sync when you are back online.', true);
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/JWT expired|invalid JWT|not authenticated|Sign in first/i.test(msg)) return new CloudError('You were signed out. Sign in again to keep syncing.');
  return new CloudError(`${what}: ${msg}`);
}

// ------------------------------------------------------------------ signing in

/** Who is signed in on this browser (also completes a Google sign-in that just came back). */
export async function currentUser(): Promise<CloudUser | null> {
  const c = await client();
  const { data } = await c.auth.getSession();
  return toUser(data.session);
}

export async function onAuthChange(fn: (u: CloudUser | null) => void) {
  const c = await client();
  // Supabase asks that nothing else is awaited inside this callback.
  c.auth.onAuthStateChange((_event, s) => setTimeout(() => fn(toUser(s)), 0));
}

export async function signInWithGoogle() {
  const c = await client();
  const redirectTo = new URL(import.meta.env.BASE_URL, location.origin).toString();
  const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } });
  if (error) throw fail(error, 'Could not start Google sign-in');
}

export async function signOut() {
  const c = await client();
  await c.auth.signOut({ scope: 'local' });
}

// ------------------------------------------------------------------ data

async function rpc<T>(fn: string, args: Record<string, unknown>, what: string): Promise<T> {
  const c = await client();
  let res;
  try {
    res = await c.rpc(fn, args);
  } catch (e) {
    throw fail(e, what);
  }
  if (res.error) throw fail(res.error, what);
  return res.data as T;
}

async function select<T>(what: string, q: (c: SupabaseClient) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const c = await client();
  let res;
  try {
    res = await q(c);
  } catch (e) {
    throw fail(e, what);
  }
  if (res.error) throw fail(res.error, what);
  return res.data as T;
}

export const remote = {
  async listProjects(): Promise<RemoteProject[]> {
    const rows = await select<{ id: string; name: string; version: number; deleted_at: string | null; owner_id: string; updated_at: string }[]>(
      'Could not list cloud projects',
      (c) => c.from('projects').select('id,name,version,deleted_at,owner_id,updated_at'),
    );
    return rows.map((r) => ({ id: r.id, name: r.name, version: Number(r.version), deleted: !!r.deleted_at, ownerId: r.owner_id, updatedAt: r.updated_at }));
  },

  async listMembers(): Promise<Member[]> {
    const rows = await select<{ project_id: string; user_id: string; role: 'owner' | 'editor'; email: string | null; display_name: string | null }[]>(
      'Could not list project members',
      (c) => c.from('project_members').select('project_id,user_id,role,email,display_name'),
    );
    return rows.map((r) => ({ projectId: r.project_id, userId: r.user_id, role: r.role, email: r.email ?? undefined, name: r.display_name ?? undefined }));
  },

  async getProject(id: string): Promise<{ data: Project; version: number; deleted: boolean } | undefined> {
    const rows = await select<{ data: Project; version: number; deleted_at: string | null }[]>('Could not download a project', (c) =>
      c.from('projects').select('data,version,deleted_at').eq('id', id),
    );
    const r = rows[0];
    return r ? { data: r.data, version: Number(r.version), deleted: !!r.deleted_at } : undefined;
  },

  async saveProject(id: string, data: Project, base: number): Promise<SaveResult> {
    const r = await rpc<SaveResult>('save_project', { p_id: id, p_data: data, p_base: base }, 'Could not upload a project');
    if ('version' in r) (r as { version: number }).version = Number(r.version);
    return r;
  },

  deleteProject: (id: string) => rpc<'deleted' | 'left'>('delete_project', { p_id: id }, 'Could not remove the project from the cloud'),
  createInvite: (id: string) => rpc<string>('create_invite', { p_id: id }, 'Could not make an invite link'),
  acceptInvite: (token: string) => rpc<{ project_id: string; name: string }>('accept_invite', { p_token: token }, 'Could not join the project'),
  revokeInvites: (id: string) => rpc<void>('revoke_invites', { p_id: id }, 'Could not cancel the invite links'),
  removeMember: (projectId: string, userId: string) => rpc<void>('remove_member', { p_id: projectId, p_user: userId }, 'Could not remove that person'),

  pushLibrary: (rows: { id: string; data: DeviceModel | null; updated_at: string; deleted: boolean }[]) =>
    rpc<number>('push_library', { p_rows: rows }, 'Could not upload your device library'),

  async countLibrary(): Promise<number> {
    const c = await client();
    let res;
    try {
      res = await c.from('library').select('id', { count: 'exact', head: true });
    } catch (e) {
      throw fail(e, 'Could not check your device library');
    }
    if (res.error) throw fail(res.error, 'Could not check your device library');
    return res.count ?? 0;
  },

  async pullLibrary(after: number): Promise<LibraryRow[]> {
    const rows = await select<{ id: string; data: DeviceModel | null; client_updated_at: string; deleted: boolean; server_seq: number }[]>(
      'Could not download your device library',
      (c) => c.from('library').select('id,data,client_updated_at,deleted,server_seq').gt('server_seq', after).order('server_seq', { ascending: true }).limit(500),
    );
    return rows.map((r) => ({ id: r.id, data: r.data, updatedAt: r.client_updated_at, deleted: r.deleted, seq: Number(r.server_seq) }));
  },

  /** Upload a photo/PDF. 'exists' if it is already there (files never change once made). */
  async uploadFile(path: string, blob: Blob, mime: string): Promise<'ok' | 'exists'> {
    const c = await client();
    let res;
    try {
      res = await c.storage.from('uploads').upload(path, await blob.arrayBuffer(), { contentType: mime, upsert: false });
    } catch (e) {
      throw fail(e, 'Could not upload a photo');
    }
    if (!res.error) return 'ok';
    const err = res.error as { message?: string; statusCode?: string | number; status?: number };
    if (String(err.statusCode ?? err.status) === '409' || /already exists|duplicate/i.test(err.message ?? '')) return 'exists';
    throw fail(res.error, 'Could not upload a photo');
  },

  /** Download a photo/PDF (undefined if it is not in the cloud). */
  async downloadFile(path: string): Promise<Blob | undefined> {
    const c = await client();
    let res;
    try {
      res = await c.storage.from('uploads').download(path);
    } catch (e) {
      throw fail(e, 'Could not download a photo');
    }
    if (res.error) {
      const err = res.error as { message?: string; statusCode?: string | number; status?: number };
      if (/not.?found|404|400/i.test(`${err.message} ${err.statusCode ?? err.status}`)) return undefined;
      throw fail(res.error, 'Could not download a photo');
    }
    return res.data ?? undefined;
  },

  /** Hear about changes made on other computers as they happen. Returns a function that stops listening. */
  async subscribe(onChange: () => void): Promise<() => void> {
    const c = await client();
    let ch: RealtimeChannel | undefined;
    try {
      ch = c
        .channel('signalforge-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, () => onChange())
        .subscribe();
    } catch {
      /* live updates are a bonus; regular checks still run */
    }
    return () => {
      if (ch) void c.removeChannel(ch);
    };
  },
};
