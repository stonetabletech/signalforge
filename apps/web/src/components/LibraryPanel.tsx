import { useMemo, useState } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
import { getCategory, searchModels, type DeviceModel } from '@signalforge/core';
import { useStore } from '../store';
import { api } from '../api';

export function LibraryPanel() {
  const project = useStore((s) => s.project);
  const library = useStore((s) => s.library);
  const jobs = useStore((s) => s.jobs);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'project' | 'mine' | 'generic'>('all');
  const { addModel, select, openDialog } = useStore.getState();

  const lists = useMemo(() => {
    const projectModels = Object.values(project?.models ?? {}).filter((m) => !m.id.startsWith('psu_'));
    const seen = new Set<string>();
    const dedupe = (ms: DeviceModel[]) => ms.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    const p = dedupe(projectModels);
    const u = dedupe(library.user);
    const b = dedupe(library.builtin);
    const f = (ms: DeviceModel[]) => (q.trim() ? searchModels(ms, q, 60) : ms);
    return { project: f(p), mine: f(u), generic: f(b) };
  }, [project?.models, library, q]);

  const active = Object.values(jobs).filter((j) => j.status === 'queued' || j.status === 'running');

  const item = (m: DeviceModel) => (
    <div
      key={m.id}
      className="lib-item"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-signalforge-model', m.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title={`${m.description ?? ''}\nDrag onto the drawing, or click + to add`}
    >
      <div className="grow">
        <div className="lib-name">
          {m.manufacturer} {m.model}
        </div>
        <div className="muted small">
          {getCategory(m.category).name} · {m.ports.length} ports{m.research?.status === 'pending' ? ' · researching…' : ''}
          {m.confidence && m.origin === 'ai' ? ` · ${m.confidence}` : ''}
        </div>
      </div>
      <button
        className="icon"
        aria-label="Add to drawing"
        onClick={() => {
          const ids = addModel(m, {});
          select({ devices: ids });
        }}
      >
        <Plus size={15} />
      </button>
    </div>
  );

  return (
    <div className="library">
      <div className="lib-search">
        <Search size={14} />
        <input placeholder="Search devices, e.g. SM58, DI, HDMI splitter" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="icon" onClick={() => setQ('')} aria-label="Clear">
            <X size={13} />
          </button>
        )}
      </div>
      <div className="seg small">
        {(['all', 'project', 'mine', 'generic'] as const).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'all' ? 'All' : t === 'project' ? 'In project' : t === 'mine' ? 'My library' : 'Generic'}
          </button>
        ))}
      </div>
      <div className="lib-list">
        {(tab === 'all' || tab === 'project') && lists.project.length > 0 && (
          <>
            <div className="lib-head">In this project</div>
            {lists.project.map(item)}
          </>
        )}
        {(tab === 'all' || tab === 'mine') && (
          <>
            <div className="lib-head">My library (researched & custom)</div>
            {lists.mine.length ? lists.mine.map(item) : <p className="muted small pad">Devices you research or build appear here and can be reused in any project.</p>}
          </>
        )}
        {(tab === 'all' || tab === 'generic') && (
          <>
            <div className="lib-head">Generic templates</div>
            {lists.generic.map(item)}
          </>
        )}
        {q.trim() && (
          <button className="wide-btn" onClick={() => openDialog('addDevice', { query: q })}>
            Research "{q}" with AI…
          </button>
        )}
      </div>
      {active.length > 0 && (
        <div className="jobs">
          <div className="lib-head">Background research ({active.length})</div>
          {active.map((j) => (
            <div key={j.id} className="job">
              <Loader2 size={13} className="spin" />
              <div className="grow">
                <div className="small strong">{j.title.replace(/^Research: /, '')}</div>
                <div className="muted tiny">{j.progress[j.progress.length - 1] ?? j.status}</div>
              </div>
              <button className="icon" title="Cancel" onClick={() => void api.cancelJob(j.id)}>
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
