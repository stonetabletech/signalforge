import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Zap } from 'lucide-react';
import { deviceWatts, powerReport, powerTable, type PowerNode, type Project } from '@signalforge/core';
import { useStore } from '../store';
import { ExportMenu, ReportGrid } from '../components/ui';
import { SEVERITY_COLOR } from '../lib/colors';

export function PowerView() {
  const project = useStore((s) => s.project)!;
  const r = useMemo(() => powerReport(project), [project]);
  const table = useMemo(() => powerTable(project), [project]);
  const unfed = r.tree.roots.filter((n) => !n.children.length && n.ownW > 0 && n.capacityW == null);
  const roots = r.tree.roots.filter((n) => n.children.length || n.capacityW != null);

  return (
    <div className="page">
      <div className="page-head">
        <h2>Power, heat & weight</h2>
        <span className="grow" />
        <ExportMenu tables={() => [powerTable(project)]} />
      </div>
      <div className="cards">
        <Card label="Typical draw" value={`${r.totals.typicalW} W`} sub={`${r.totals.amps} A @ ${project.settings.mainsVoltage} V`} />
        <Card label="Maximum draw" value={`${r.totals.maxW} W`} sub={`${r.totals.maxAmps} A`} />
        <Card label="Heat" value={`${r.totals.btu} BTU/hr`} sub={`${(r.totals.typicalW / 1000).toFixed(2)} kW`} />
        <Card label="Weight" value={`${r.totals.weightKg} kg`} sub={`${r.totals.count} active items`} />
        {r.ups.map((u) => (
          <Card key={u.deviceId} label={`UPS / inverter ${u.tag}`} value={u.runtimeMin ? `~${u.runtimeMin} min` : `${u.loadW} W`} sub={`${u.loadW} W of ${u.capacityW ?? '?'} W (${Math.round(u.utilisation * 100)}%)`} warn={u.utilisation > 0.8} />
        ))}
      </div>
      {r.tree.overloaded.length > 0 && (
        <div className="callout error">
          Overloaded: {r.tree.overloaded.map((n) => `${project.devices[n.deviceId]?.tag} (${Math.round(n.childrenLoadW)} W of ${Math.round(n.capacityW ?? 0)} W)`).join(', ')}
        </div>
      )}
      {r.tree.daisyChains.length > 0 && (
        <div className="callout warn">
          Multiplugs plugged into multiplugs: {r.tree.daisyChains.map((c) => c.map((id) => project.devices[id]?.tag).join(' → ')).join('; ')}. Daisy-chaining power strips is a fire risk - plug each into a wall socket.
        </div>
      )}
      <div className="two-col">
        <div>
          <h3>Power distribution tree</h3>
          <p className="muted small">Who is plugged into what. Bars show load against the source's rating (80% is the safe limit).</p>
          <div className="ptree">
            {roots.map((n) => (
              <TreeNode key={n.deviceId} project={project} node={n} depth={0} />
            ))}
            {!roots.length && <p className="muted small">Connect mains cables (e.g. device mains inlet to a multiplug socket) to build the tree.</p>}
          </div>
          {unfed.length > 0 && (
            <>
              <h4>Powered devices not connected to a source ({unfed.length})</h4>
              <div className="chips">
                {unfed.map((n) => (
                  <span key={n.deviceId} className="chip" onClick={() => useStore.getState().focusDevices([n.deviceId])}>
                    {project.devices[n.deviceId]?.tag} · {Math.round(n.ownW)} W
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
        <div>
          <h3>By zone</h3>
          <table className="grid">
            <thead>
              <tr>
                <th>Zone</th>
                <th className="r">W typ</th>
                <th className="r">A</th>
                <th className="r">BTU/hr</th>
                <th className="r">kg</th>
              </tr>
            </thead>
            <tbody>
              {r.byZone.map((z) => (
                <tr key={z.key}>
                  <td>{z.key}</td>
                  <td className="r">{z.typicalW}</td>
                  <td className="r">{z.amps}</td>
                  <td className="r">{z.btu}</td>
                  <td className="r">{z.weightKg}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.byRack.some((x) => x.key !== '(none)') && (
            <>
              <h3>By rack</h3>
              <table className="grid">
                <tbody>
                  {r.byRack.map((z) => (
                    <tr key={z.key}>
                      <td>{z.key}</td>
                      <td className="r">{z.typicalW} W</td>
                      <td className="r">{z.btu} BTU/hr</td>
                      <td className="r">{z.weightKg} kg</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
      <h3>Every device</h3>
      <ReportGrid table={table} />
      <p className="muted small">"Est." means no published figure was found, so the draw is estimated. Research the device or type the figure in its model data for a better total.</p>
    </div>
  );
}

function Card({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`card${warn ? ' warn' : ''}`}>
      <div className="muted small">{label}</div>
      <div className="card-value">{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

function TreeNode({ project, node, depth }: { project: Project; node: PowerNode; depth: number }) {
  const [open, setOpen] = useState(depth < 3);
  const d = project.devices[node.deviceId];
  const m = d ? project.models[d.modelId] : undefined;
  const util = node.capacityW ? node.childrenLoadW / node.capacityW : 0;
  const color = util > 1 ? SEVERITY_COLOR.error : util > 0.8 ? SEVERITY_COLOR.warning : '#22c55e';
  const est = d ? deviceWatts(project, d).estimated : false;
  return (
    <div className="pnode" style={{ marginLeft: depth ? 16 : 0 }}>
      <div className="pnode-row" onClick={() => useStore.getState().select({ devices: [node.deviceId] })}>
        {node.children.length ? (
          <button className="icon" onClick={(e) => (e.stopPropagation(), setOpen(!open))}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : (
          <Zap size={12} className="muted" />
        )}
        <b>{d?.tag}</b> <span className="muted small">{m?.model}</span>
        <span className="grow" />
        <span className="small">
          {Math.round(node.loadW)} W{est ? '*' : ''}
        </span>
        {node.capacityW ? (
          <span className="bar" title={`${Math.round(node.childrenLoadW)} W of ${Math.round(node.capacityW)} W`}>
            <i style={{ width: `${Math.min(100, util * 100)}%`, background: color }} />
          </span>
        ) : null}
      </div>
      {open && node.children.map((c) => <TreeNode key={c.deviceId} project={project} node={c} depth={depth + 1} />)}
    </div>
  );
}
