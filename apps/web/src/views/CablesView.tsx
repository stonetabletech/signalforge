import { useMemo, useState } from 'react';
import { Camera, Wand2 } from 'lucide-react';
import {
  FAMILY_INFO, SIGNAL_FAMILIES, applyCableRenumber, autoCableLabel, cableFamily, cableInventory, cableSchedule, connectorName, cutList, getCableType, getPort, getSignal,
  issuesByCable, nowIso, runSheet, sortedCables, validateProject, cableSignal, endConnector, joinedEnd, type Cable, type CableEndKey, type SignalFamily,
} from '@signalforge/core';
import { useStore } from '../store';
import { familyColor, JACKET_COLORS, jacketHex, SEVERITY_COLOR } from '../lib/colors';
import { CableTypeSelect, ExportMenu, ReportGrid, TextInput, num } from '../components/ui';

type Tab = 'schedule' | 'cutlist' | 'runsheet' | 'stock';

export function CablesView() {
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  const { update, select, openDialog } = useStore.getState();
  const [tab, setTab] = useState<Tab>('schedule');
  const [fam, setFam] = useState<SignalFamily | 'all'>('all');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const issues = useMemo(() => issuesByCable(validateProject(project)), [project]);

  const rows = useMemo(
    () =>
      sortedCables(project).filter((c) => {
        if (fam !== 'all' && cableFamily(project, c) !== fam) return false;
        if (status !== 'all' && c.status !== status) return false;
        if (!q) return true;
        const fd = c.from ? project.devices[c.from.deviceId] : undefined;
        const td = c.to ? project.devices[c.to.deviceId] : undefined;
        return `${c.number} ${c.label ?? ''} ${fd?.tag ?? ''} ${fd?.name ?? ''} ${td?.tag ?? ''} ${td?.name ?? ''} ${c.colorName ?? ''} ${c.notes ?? ''}`.toLowerCase().includes(q.toLowerCase());
      }),
    [project, fam, status, q],
  );

  const set = (c: Cable, patch: Partial<Cable>) => update((p) => void Object.assign(p.cables[c.id], patch, { updatedAt: nowIso() }));
  const endText = (c: Cable, end: CableEndKey) => {
    const e = c[end];
    if (e) {
      const d = project.devices[e.deviceId];
      return `${d?.tag ?? '?'} · ${getPort(project, e.deviceId, e.portId)?.name ?? e.portId}`;
    }
    const j = joinedEnd(project, c, end);
    if (j) return `→ ${j.cable.kind === 'adapter' ? 'adapter' : 'cable'} ${j.cable.number}`;
    return c.loose?.[end] ? '(free end)' : '-';
  };
  const totalM = rows.reduce((s, c) => s + (c.lengthM ?? 0), 0);

  return (
    <div className="page">
      <div className="page-head">
        <h2>Cables</h2>
        <div className="seg small">
          {(
            [
              ['schedule', 'Schedule (editable)'],
              ['runsheet', 'Run sheet'],
              ['cutlist', 'Cut list'],
              ['stock', 'Cable inventory'],
            ] as [Tab, string][]
          ).map(([t, l]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {l}
            </button>
          ))}
        </div>
        <span className="grow" />
        <ExportMenu tables={() => [tab === 'schedule' ? cableSchedule(project) : tab === 'cutlist' ? cutList(project) : tab === 'runsheet' ? runSheet(project) : cableInventory(project)]} />
      </div>

      {tab === 'schedule' ? (
        <>
          <div className="filters">
            <input placeholder="Search cables, devices, colours…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={fam} onChange={(e) => setFam(e.target.value as SignalFamily | 'all')}>
              <option value="all">All signals</option>
              {SIGNAL_FAMILIES.map((f) => (
                <option key={f} value={f}>
                  {FAMILY_INFO[f as SignalFamily].name}
                </option>
              ))}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {['all', 'active', 'spare', 'faulty', 'planned'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <span className="muted small">
              {rows.length} cables · {totalM.toFixed(1)} m
            </span>
            <span className="grow" />
            <button onClick={() => update((p) => applyCableRenumber(p))}>Renumber all</button>
            <button onClick={() => update((p) => rows.forEach((c) => (p.cables[c.id].label = autoCableLabel(p, p.cables[c.id]))))}>
              <Wand2 size={13} /> Auto-label shown
            </button>
          </div>
          <datalist id="jacket-colors">
            {JACKET_COLORS.map((c) => (
              <option key={c.name} value={c.name} />
            ))}
          </datalist>
          <div className="grid-wrap">
            <table className="grid edit">
              <thead>
                <tr>
                  <th />
                  <th>ID</th>
                  <th>Label</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Signal</th>
                  <th>Kind / type</th>
                  <th>Ends</th>
                  <th>Len m</th>
                  <th>Colour code</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const sig = getSignal(cableSignal(project, c));
                  const sev = issues.get(c.id);
                  return (
                    <tr key={c.id} className={selection.cables.includes(c.id) ? 'active' : ''} onClick={() => select({ cables: [c.id] })}>
                      <td>
                        <span className="dot" style={{ background: familyColor(sig.family) }} />
                      </td>
                      <td>
                        <TextInput className="w60" value={c.number} onCommit={(v) => set(c, { number: v.trim() })} />
                      </td>
                      <td>
                        <TextInput value={c.label} onCommit={(v) => set(c, { label: v || undefined })} />
                      </td>
                      <td className="small nowrap">{endText(c, 'from')}</td>
                      <td className="small nowrap">{endText(c, 'to')}</td>
                      <td className="small">{sig.short}</td>
                      <td>
                        {c.kind === 'cable' ? (
                          <CableTypeSelect value={c.cableTypeId} onChange={(v) => set(c, { cableTypeId: v || undefined })} />
                        ) : (
                          <span className="muted small">{c.kind === 'adapter' ? 'adapter' : c.kind === 'direct' ? 'plugged direct' : 'wireless'}</span>
                        )}
                      </td>
                      <td className="small" title={`${connectorName(endConnector(c, 'from'))} → ${connectorName(endConnector(c, 'to'))}`}>
                        {c.kind === 'cable' || c.kind === 'adapter' ? `${connectorName(endConnector(c, 'from'))} → ${connectorName(endConnector(c, 'to'))}` : ''}
                      </td>
                      <td>{c.kind === 'cable' && <TextInput className="w50" type="number" value={c.lengthM} onCommit={(v) => set(c, { lengthM: num(v) })} />}</td>
                      <td>
                        {(c.kind === 'cable' || c.kind === 'adapter') && (
                          <span className="row nowrap">
                            <span className="swatch sm" style={{ background: jacketHex(c.color, c.colorName) ?? 'transparent' }} />
                            <TextInput className="w70" list="jacket-colors" value={c.colorName} onCommit={(v) => set(c, { colorName: v || undefined, color: jacketHex(undefined, v) })} />
                          </span>
                        )}
                      </td>
                      <td>
                        <select value={c.status} onChange={(e) => set(c, { status: e.target.value as Cable['status'] })}>
                          {['active', 'spare', 'faulty', 'planned'].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                      <td className="nowrap">
                        {sev && sev !== 'info' && <span className="sev-dot" style={{ background: SEVERITY_COLOR[sev] }} title="Has problems - select to see" />}
                        <button className="icon" title="Identify plugs from a photo" onClick={(e) => (e.stopPropagation(), openDialog('photoId', { cableId: c.id }))}>
                          <Camera size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan={12} className="muted center">
                      No cables yet - draw them on the schematic by dragging from a port, or use Add item → Add cable.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small">Cable types: {Object.keys(project.cables).length ? [...new Set(Object.values(project.cables).map((c) => getCableType(c.cableTypeId)?.name).filter(Boolean))].join(', ') : '-'}</p>
        </>
      ) : (
        <ReportGrid table={tab === 'cutlist' ? cutList(project) : tab === 'runsheet' ? runSheet(project) : cableInventory(project)} />
      )}
    </div>
  );
}
