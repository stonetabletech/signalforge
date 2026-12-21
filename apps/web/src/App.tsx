import { useEffect, useMemo } from 'react';
import {
  Bot, Boxes, Cable, Camera, CheckCircle2, CircleAlert, FileText, FolderOpen, Lightbulb, ListChecks, Loader2, Network, Plus, Redo2, Server, Settings, Tag, Undo2, Upload, Zap,
} from 'lucide-react';
import { issueCounts, validateProject } from '@signalforge/core';
import { useStore, type ViewId } from './store';
import { SchematicView } from './views/SchematicView';
import { RacksView } from './views/RacksView';
import { CablesView } from './views/CablesView';
import { InventoryView } from './views/InventoryView';
import { PowerView } from './views/PowerView';
import { LabelsView } from './views/LabelsView';
import { ReportsView } from './views/ReportsView';
import { AdvisorView } from './views/AdvisorView';
import { LibraryPanel } from './components/LibraryPanel';
import { Inspector } from './components/Inspector';
import { ChatPanel } from './components/ChatPanel';
import { AddDeviceDialog } from './components/AddDeviceDialog';
import { AddItemMenu } from './components/AddItemMenu';
import { CableBuilderDialog } from './components/CableBuilderDialog';
import { CustomDeviceBuilder } from './components/CustomDeviceBuilder';
import { ImportBomDialog, PhotoIdentifyDialog, ProjectsDialog, SettingsDialog } from './components/Dialogs';
import { Rack3D } from './components/Rack3D';
import { AccountDialog, CloudButton, ShareButton, ShareDialog } from './components/CloudDialogs';

const VIEWS: { id: ViewId; name: string; icon: typeof Network }[] = [
  { id: 'schematic', name: 'Schematic', icon: Network },
  { id: 'racks', name: 'Racks', icon: Server },
  { id: 'cables', name: 'Cables', icon: Cable },
  { id: 'inventory', name: 'Inventory', icon: Boxes },
  { id: 'power', name: 'Power', icon: Zap },
  { id: 'labels', name: 'Labels', icon: Tag },
  { id: 'reports', name: 'Reports', icon: FileText },
  { id: 'advisor', name: 'Advisor', icon: Lightbulb },
];

export function App() {
  const initError = useStore((s) => s.initError);
  const project = useStore((s) => s.project);
  const view = useStore((s) => s.view);
  const chatOpen = useStore((s) => s.chatOpen);
  const dialogs = useStore((s) => s.dialogs);
  const saveState = useStore((s) => s.saveState);
  const saveError = useStore((s) => s.saveError);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const jobs = useStore((s) => s.jobs);
  const { init, setView, undo, redo, openDialog, setChatOpen } = useStore.getState();

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) (e.preventDefault(), undo());
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) (e.preventDefault(), redo());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const counts = useMemo(() => (project ? issueCounts(validateProject(project)) : undefined), [project]);
  const running = Object.values(jobs).filter((j) => j.status === 'queued' || j.status === 'running').length;

  if (initError)
    return (
      <div className="fatal">
        <h1>SignalForge could not open its storage</h1>
        <p>SignalForge keeps your projects in this browser, and the browser refused: {initError}</p>
        <p>Private / incognito windows, or settings that block site data, can cause this. Open SignalForge in a normal Chrome, Edge, Firefox or Safari window and reload.</p>
      </div>
    );
  if (!project)
    return (
      <div className="fatal">
        <Loader2 className="spin" /> Loading…
      </div>
    );

  const showInspector = ['schematic', 'racks', 'cables', 'power', 'inventory'].includes(view);

  return (
    <div className="app">
      <header className="topbar no-print">
        <div className="brand" title="SignalForge - free, open-source AV design & documentation">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
            <rect width="32" height="32" rx="7" fill="#0f172a" />
            <path d="M5 22h6l3-12 4 16 3-10h6" fill="none" stroke="#38bdf8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          SignalForge
        </div>
        <button className="proj-btn" onClick={() => openDialog('projects', true)} title="Projects">
          <FolderOpen size={14} /> {project.name}
        </button>
        <span className={`save ${saveState}`} title={saveError ?? 'Saved automatically'}>
          {saveState === 'saved' ? <CheckCircle2 size={13} /> : saveState === 'error' ? <CircleAlert size={13} /> : <Loader2 size={13} className="spin" />}
          {saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Save failed' : 'Saving…'}
        </span>
        <ShareButton />
        <button className="icon" disabled={!past} onClick={undo} title="Undo (Ctrl+Z)">
          <Undo2 size={16} />
        </button>
        <button className="icon" disabled={!future} onClick={redo} title="Redo (Ctrl+Y)">
          <Redo2 size={16} />
        </button>
        <nav className="tabs">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
              <v.icon size={14} /> {v.name}
              {v.id === 'advisor' && counts && counts.error + counts.warning > 0 && <span className={`badge ${counts.error ? 'err' : 'warn'}`}>{counts.error + counts.warning}</span>}
            </button>
          ))}
        </nav>
        <span className="grow" />
        {running > 0 && (
          <span className="small muted" title="AI research running in the background">
            <Loader2 size={13} className="spin" /> {running} researching
          </span>
        )}
        <AddItemMenu />
        <button onClick={() => openDialog('importBom', true)} title="Paste or upload an equipment list / BOM / invoice">
          <Upload size={14} /> Import list
        </button>
        <button onClick={() => openDialog('photoId', {})} title="Identify a plug, connector or cable from a photo">
          <Camera size={14} />
        </button>
        <button className={chatOpen ? 'on' : ''} onClick={() => setChatOpen(!chatOpen)} title="AI design assistant (chat & voice)">
          <Bot size={15} /> Assistant
        </button>
        <button className="icon" onClick={() => openDialog('settings', true)} title="Settings">
          <Settings size={16} />
        </button>
        <CloudButton />
      </header>

      <div className="main">
        {view === 'schematic' && (
          <aside className="left no-print">
            <LibraryPanel />
          </aside>
        )}
        <main className="workspace">
          {view === 'schematic' && <SchematicView />}
          {view === 'racks' && <RacksView />}
          {view === 'cables' && <CablesView />}
          {view === 'inventory' && <InventoryView />}
          {view === 'power' && <PowerView />}
          {view === 'labels' && <LabelsView />}
          {view === 'reports' && <ReportsView />}
          {view === 'advisor' && <AdvisorView />}
        </main>
        {showInspector && (
          <aside className="right no-print">
            <Inspector />
          </aside>
        )}
        {chatOpen && <ChatPanel />}
      </div>

      <Toasts />
      {dialogs.addDevice && <AddDeviceDialog />}
      {dialogs.custom && <CustomDeviceBuilder />}
      {dialogs.settings && <SettingsDialog />}
      {dialogs.importBom && <ImportBomDialog />}
      {dialogs.photoId && <PhotoIdentifyDialog />}
      {dialogs.projects && <ProjectsDialog />}
      {dialogs.account && <AccountDialog />}
      {dialogs.share && <ShareDialog projectId={dialogs.share} />}
      {dialogs.rack3d && <Rack3D />}
      {dialogs.cableBuilder && <CableBuilderDialog kind={dialogs.cableBuilder.kind} />}
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts no-print">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          {t.kind === 'ok' ? <CheckCircle2 size={14} /> : t.kind === 'info' ? <ListChecks size={14} /> : <CircleAlert size={14} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
