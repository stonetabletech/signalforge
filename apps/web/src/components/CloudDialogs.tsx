/** Cloud sync screens: the account button, sign-in / account, and sharing a project with a team. */
import { useEffect, useState } from 'react';
import { Cloud, CloudAlert, CloudOff, Copy, Loader2, LogIn, LogOut, MessageCircle, RefreshCw, UserMinus, Users } from 'lucide-react';
import { cloudSignIn, cloudSignOut, createInvite, ensureUploaded, removeMember, revokeInvites, syncNow, type Member } from '../backend/sync';
import { api } from '../api';
import { useStore } from '../store';
import { Modal } from './ui';

const timeOf = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

function statusText(status: string, error?: string, lastSync?: string): string {
  switch (status) {
    case 'syncing':
      return 'Syncing…';
    case 'synced':
      return `Synced${lastSync ? ` at ${timeOf(lastSync)}` : ''}`;
    case 'offline':
      return 'Offline - changes are kept here and sync when you are back online';
    case 'error':
      return error ?? 'Sync problem';
    default:
      return 'Not signed in';
  }
}

/** Top-bar button: sign in, or who is signed in and whether everything is synced. */
export function CloudButton() {
  const cloud = useStore((s) => s.cloud);
  const openDialog = useStore((s) => s.openDialog);
  if (!cloud.configured) return null;
  if (!cloud.user)
    return (
      <button onClick={() => openDialog('account', true)} title="Sign in to sync your projects between computers and share them with your team">
        <LogIn size={14} /> Sign in
      </button>
    );
  const Icon = cloud.status === 'syncing' ? Loader2 : cloud.status === 'error' ? CloudAlert : cloud.status === 'offline' ? CloudOff : Cloud;
  return (
    <button className={`icon cloud-btn ${cloud.status}`} onClick={() => openDialog('account', true)} title={`${cloud.user.name ?? cloud.user.email} - ${statusText(cloud.status, cloud.error, cloud.lastSync)}`}>
      <Icon size={16} className={cloud.status === 'syncing' ? 'spin' : ''} />
    </button>
  );
}

/** Top-bar button to share the open project. */
export function ShareButton() {
  const cloud = useStore((s) => s.cloud);
  const project = useStore((s) => s.project);
  const openDialog = useStore((s) => s.openDialog);
  if (!cloud.configured || !project) return null;
  const others = (cloud.projects[project.id]?.members.length ?? 1) - 1;
  return (
    <button
      onClick={() => (cloud.user ? openDialog('share', project.id) : openDialog('account', true))}
      title={others > 0 ? `Shared with ${others} other ${others === 1 ? 'person' : 'people'}` : 'Share this project with your team'}
    >
      <Users size={14} /> {others > 0 ? `Shared · ${others + 1}` : 'Share'}
    </button>
  );
}

export function AccountDialog() {
  const cloud = useStore((s) => s.cloud);
  const { closeDialog, toast } = useStore.getState();
  const [busy, setBusy] = useState('');
  const close = () => closeDialog('account');
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };
  const u = cloud.user;
  const count = Object.keys(cloud.projects).length;
  return (
    <Modal title="Cloud sync" onClose={close}>
      {!u ? (
        <>
          {cloud.joinPending && <p className="callout ok">You opened an invite to a shared project. Sign in to join it.</p>}
          <p>
            Sign in with your Google account to keep your projects in step on <b>every computer you use</b>, and to <b>share a project with your team</b> so everyone works on the same drawing. Your projects also stay in this browser, so SignalForge keeps working offline.
          </p>
          <div className="row">
            <button className="primary" disabled={!!busy} onClick={() => void run('signin', cloudSignIn)}>
              {busy ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />} Sign in with Google
            </button>
          </div>
          <p className="small muted">
            Synced projects, your device library and photos are stored in this website's cloud database (Supabase). Only you, and the people you share a project with, can open them. Your Gemini key is never uploaded. Use the same Google account on each computer.
          </p>
        </>
      ) : (
        <>
          <div className="row account-row">
            {u.avatarUrl ? <img className="avatar" src={u.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="avatar">{(u.name ?? u.email ?? '?').slice(0, 1).toUpperCase()}</span>}
            <div className="grow">
              <b>{u.name}</b>
              <div className="small muted">{u.email}</div>
            </div>
          </div>
          <p className={`callout ${cloud.status === 'error' ? 'error' : cloud.status === 'synced' ? 'ok' : 'info'}`}>
            {statusText(cloud.status, cloud.error, cloud.lastSync)}
            {cloud.status !== 'syncing' && (
              <>
                {' '}
                <button className="link" disabled={!!busy} onClick={() => void run('sync', syncNow)}>
                  <RefreshCw size={12} /> Sync now
                </button>
              </>
            )}
          </p>
          <p className="small">
            {count} project{count === 1 ? '' : 's'} in the cloud. Projects you open or make in this browser are synced automatically; to work on one with others, open it and click <b>Share</b>.
          </p>
          <h4>Signing out</h4>
          <div className="row wrap">
            <button disabled={!!busy} onClick={() => void run('signout', () => cloudSignOut(false)).then(close)} title="Your projects stay in this browser">
              <LogOut size={14} /> Sign out
            </button>
            <button
              className="danger"
              disabled={!!busy}
              onClick={() => {
                if (!confirm('Sign out and remove your projects, device library, photos and Gemini key from THIS browser? They stay in the cloud, so you get them back by signing in again.')) return;
                void run('remove', () => cloudSignOut(true));
              }}
            >
              {busy === 'remove' ? <Loader2 size={14} className="spin" /> : <LogOut size={14} />} Sign out and remove from this browser
            </button>
          </div>
          <p className="small muted">On a shared or public computer, use the second button when you finish.</p>
        </>
      )}
    </Modal>
  );
}

export function ShareDialog({ projectId }: { projectId: string }) {
  const cloud = useStore((s) => s.cloud);
  const list = useStore((s) => s.projectList);
  const current = useStore((s) => s.project);
  const { closeDialog, toast } = useStore.getState();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState('');
  const close = () => closeDialog('share');
  const info = cloud.projects[projectId];
  const name = list.find((p) => p.id === projectId)?.name ?? (current?.id === projectId ? current.name : 'this project');
  const me = cloud.user?.id;
  const owner = info?.members.find((m) => m.role === 'owner');
  const iOwn = !info || owner?.userId === me;
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };
  // A project must be in the cloud before it can be shared.
  useEffect(() => {
    if (cloud.user && !info) void run('upload', () => ensureUploaded(projectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, !!cloud.user]);

  const members: Member[] = [...(info?.members ?? [])].sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : (a.name ?? '').localeCompare(b.name ?? '')));
  const message = `Join "${name}" in SignalForge: ${link}`;
  return (
    <Modal title={`Share "${name}"`} onClose={close}>
      {!cloud.user ? (
        <p>Sign in first (top right).</p>
      ) : !info ? (
        <p>{busy ? <><Loader2 size={14} className="spin" /> Putting the project in the cloud…</> : 'This project is not in the cloud yet. Check the internet connection and try again.'}</p>
      ) : (
        <>
          <h4>People on this project</h4>
          <div className="member-list">
            {members.map((m) => (
              <div key={m.userId} className="row">
                <span className="grow">
                  <b>{m.name ?? m.email}</b> {m.userId === me && <span className="muted small">(you)</span>}
                  <div className="small muted">{m.email}</div>
                </span>
                <span className="pill">{m.role === 'owner' ? 'Owner' : 'Can edit'}</span>
                {iOwn && m.role !== 'owner' && (
                  <button
                    className="icon"
                    title="Remove from this project"
                    disabled={!!busy}
                    onClick={() => {
                      if (!confirm(`Remove ${m.name ?? m.email} from "${name}"? They keep a copy in their Recently deleted, but no longer see your changes.`)) return;
                      void run('remove', () => removeMember(projectId, m.userId));
                    }}
                  >
                    <UserMinus size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {iOwn ? (
            <>
              <h4>Invite your team</h4>
              <p className="small">
                Make a link and send it to the people who should work on this project. When they open it and sign in with Google, they can see and edit it, and everyone's changes appear on everyone's computers. A link works for 14 days.
              </p>
              {link ? (
                <>
                  <div className="row">
                    <input className="grow" readOnly value={link} onFocus={(e) => e.target.select()} />
                    <button
                      onClick={() =>
                        void navigator.clipboard.writeText(link).then(
                          () => toast('Invite link copied', 'ok'),
                          () => toast('Could not copy - select the link and copy it yourself', 'warn'),
                        )
                      }
                    >
                      <Copy size={14} /> Copy
                    </button>
                    <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                      <MessageCircle size={14} /> WhatsApp
                    </a>
                  </div>
                  <p className="small muted">Anyone with this link can join, so only send it to your team.</p>
                </>
              ) : (
                <div className="row">
                  <button className="primary" disabled={!!busy} onClick={() => void run('invite', async () => setLink(await createInvite(projectId)))}>
                    {busy === 'invite' ? <Loader2 size={14} className="spin" /> : <Users size={14} />} Make an invite link
                  </button>
                </div>
              )}
              <div className="row">
                <button
                  className="link small"
                  disabled={!!busy}
                  onClick={() =>
                    void run('revoke', async () => {
                      await revokeInvites(projectId);
                      setLink('');
                      toast('All invite links for this project were cancelled. People already on it stay on it.', 'ok');
                    })
                  }
                >
                  Cancel all invite links
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="small">{owner ? `${owner.name ?? owner.email} owns this project and can invite more people.` : ''}</p>
              <button
                className="danger"
                disabled={!!busy}
                onClick={() => {
                  if (!confirm(`Leave "${name}"? It is removed from your computers (a copy stays in Recently deleted for 30 days). You can rejoin with a new invite link.`)) return;
                  void run('leave', async () => {
                    await leaveOrDelete(projectId);
                    close();
                  });
                }}
              >
                <LogOut size={14} /> Leave this project
              </button>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

/** Delete a project here (and, when synced, delete it for everyone if you own it, or leave it if not). */
export async function leaveOrDelete(projectId: string) {
  const s = useStore.getState();
  if (s.project?.id === projectId) {
    const other = s.projectList.find((p) => p.id !== projectId);
    if (other) await s.openProject(other.id);
    else await s.newProject('My church AV system', '');
  }
  await api.deleteProject(projectId);
  await s.loadProjectList();
}
