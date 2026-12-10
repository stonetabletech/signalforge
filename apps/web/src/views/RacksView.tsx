import { useMemo, useState, type DragEvent } from 'react';
import { Box, Plus, Trash2 } from 'lucide-react';
import { getCategory, getDevicePorts, newId, signalFamily, type DeviceInstance, type Project, type Rack } from '@signalforge/core';
import { useStore } from '../store';
import { familyColor } from '../lib/colors';
import { Field, TextInput, num } from '../components/ui';

const U_PX = 22;

export function rackUnits(project: Project, d: DeviceInstance) {
  return Math.max(1, project.models[d.modelId]?.rack?.units ?? 1);
}

/** First free U (from the bottom) that fits `units`, or undefined. */
export function firstFreeU(project: Project, rack: Rack, units: number, face: 'front' | 'rear', ignore?: string): number | undefined {
  const used = new Set<number>();
  for (const d of Object.values(project.devices)) {
    if (d.id === ignore || d.rack?.rackId !== rack.id) continue;
    const full = !project.models[d.modelId]?.rack?.halfWidth;
    if (d.rack.face !== face && !full) continue;
    for (let u = d.rack.u; u < d.rack.u + rackUnits(project, d); u++) used.add(u);
  }
  for (let u = 1; u + units - 1 <= rack.units; u++) {
    let ok = true;
    for (let k = u; k < u + units; k++) if (used.has(k)) ok = false;
    if (ok) return u;
  }
  return undefined;
}

export function RacksView() {
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  const { update, select, openDialog, toast } = useStore.getState();
  const racks = Object.values(project.racks);
  const [showRear, setShowRear] = useState(true);

  const unracked = useMemo(
    () => Object.values(project.devices).filter((d) => !d.rack && (project.models[d.modelId]?.rack?.mountable || ['patch-panel', 'power-conditioner', 'rack'].includes(project.models[d.modelId]?.category ?? ''))),
    [project],
  );

  /** Adds a 12U rack straight away; name, height, depth and kind are edited on its card. */
  function addRack() {
    update((p) => {
      const id = newId('rack');
      p.racks[id] = { id, name: `Rack ${Object.keys(p.racks).length + 1}`, units: 12, kind: 'floor', depthMm: 600 };
    });
  }

  function place(d: DeviceInstance, rack: Rack, u?: number, face: 'front' | 'rear' = 'front') {
    const units = rackUnits(project, d);
    const at = u ?? firstFreeU(project, rack, units, face, d.id);
    if (at == null || at + units - 1 > rack.units || at < 1) return toast(`No room for ${units}U in ${rack.name}`, 'warn');
    update((p) => void (p.devices[d.id].rack = { rackId: rack.id, u: at, face }));
  }

  return (
    <div className="page racks-page">
      <div className="page-head">
        <h2>Racks & elevations</h2>
        <span className="grow" />
        <label className="small">
          <input type="checkbox" checked={showRear} onChange={(e) => setShowRear(e.target.checked)} /> show rear
        </label>
        <button onClick={addRack}>
          <Plus size={14} /> Add rack
        </button>
      </div>
      {!racks.length && <p className="muted">No racks yet. Add a rack (desk rack, flight case, wall-mount or floor-standing), then place rack-mountable gear in it.</p>}
      <div className="racks">
        {racks.map((r) => (
          <div key={r.id} className="rack-card">
            <div className="rack-head">
              <TextInput className="strong" value={r.name} onCommit={(v) => v && update((p) => void (p.racks[r.id].name = v))} />
              <button className="icon" title="3D view" onClick={() => openDialog('rack3d', r.id)}>
                <Box size={15} />
              </button>
              <button
                className="icon"
                title="Delete rack"
                onClick={() =>
                  confirm(`Delete rack ${r.name}? Devices stay in the project.`) &&
                  update((p) => {
                    for (const d of Object.values(p.devices)) if (d.rack?.rackId === r.id) d.rack = undefined;
                    delete p.racks[r.id];
                  })
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="form-grid tight">
              <Field label="U">
                <TextInput type="number" value={r.units} onCommit={(v) => update((p) => void (p.racks[r.id].units = Math.max(1, Math.round(num(v) ?? r.units))))} />
              </Field>
              <Field label="Depth mm">
                <TextInput type="number" value={r.depthMm} onCommit={(v) => update((p) => void (p.racks[r.id].depthMm = num(v)))} />
              </Field>
              <Field label="Zone">
                <select value={r.zoneId ?? ''} onChange={(e) => update((p) => void (p.racks[r.id].zoneId = e.target.value || undefined))}>
                  <option value="">(none)</option>
                  {Object.values(project.zones).map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kind">
                <select value={r.kind ?? 'floor'} onChange={(e) => update((p) => void (p.racks[r.id].kind = e.target.value as Rack['kind']))}>
                  {['floor', 'wall', 'desk', 'flight-case', 'open-frame'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="rack-faces">
              <Elevation project={project} rack={r} face="front" selected={selection.devices} onSelect={(id) => select({ devices: [id] })} onDropDevice={(id, u) => place(project.devices[id], r, u, 'front')} />
              {showRear && <Elevation project={project} rack={r} face="rear" selected={selection.devices} onSelect={(id) => select({ devices: [id] })} onDropDevice={(id, u) => place(project.devices[id], r, u, 'rear')} />}
            </div>
            <RackTotals project={project} rack={r} />
          </div>
        ))}
      </div>
      {unracked.length > 0 && (
        <div className="unracked">
          <h4>Rack-mountable gear not in a rack (drag onto a rack slot)</h4>
          <div className="chips">
            {unracked.map((d) => (
              <span key={d.id} className="chip big" draggable onDragStart={(e) => e.dataTransfer.setData('text/x-sf-device', d.id)} onClick={() => select({ devices: [d.id] })}>
                <b>{d.tag}</b> {project.models[d.modelId]?.model} · {rackUnits(project, d)}U
                {racks.length > 0 && (
                  <button className="small" onClick={(e) => (e.stopPropagation(), place(d, racks[0]))}>
                    → {racks[0].name}
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RackTotals({ project, rack }: { project: Project; rack: Rack }) {
  const ds = Object.values(project.devices).filter((d) => d.rack?.rackId === rack.id);
  const w = ds.reduce((s, d) => s + (project.models[d.modelId]?.power?.typicalWatts ?? 0), 0);
  const kg = ds.reduce((s, d) => s + (project.models[d.modelId]?.weightKg ?? 0), 0);
  const used = ds.filter((d) => d.rack!.face === 'front').reduce((s, d) => s + rackUnits(project, d), 0);
  return (
    <div className="muted small rack-totals">
      {ds.length} items · {used}/{rack.units}U front used · {Math.round(w)} W · {Math.round(w * 3.412)} BTU/hr · {kg.toFixed(1)} kg
    </div>
  );
}

function Elevation({ project, rack, face, selected, onSelect, onDropDevice }: { project: Project; rack: Rack; face: 'front' | 'rear'; selected: string[]; onSelect: (id: string) => void; onDropDevice: (id: string, u: number) => void }) {
  const [hoverU, setHoverU] = useState<number>();
  const H = rack.units * U_PX;
  const items = Object.values(project.devices).filter((d) => d.rack?.rackId === rack.id && (d.rack.face === face || !project.models[d.modelId]?.rack?.halfWidth));
  const uAt = (e: DragEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(1, Math.min(rack.units, rack.units - Math.floor((e.clientY - r.top) / U_PX)));
  };
  return (
    <div className="elevation">
      <div className="elev-title">{face}</div>
      <div className="elev-body">
        <div className="u-numbers" style={{ height: H }}>
          {Array.from({ length: rack.units }, (_, i) => (
            <div key={i} style={{ height: U_PX }}>
              {rack.units - i}
            </div>
          ))}
        </div>
        <div
          className="rack-slots"
          style={{ height: H }}
          onDragOver={(e) => {
            e.preventDefault();
            setHoverU(uAt(e));
          }}
          onDragLeave={() => setHoverU(undefined)}
          onDrop={(e) => {
            e.preventDefault();
            setHoverU(undefined);
            const id = e.dataTransfer.getData('text/x-sf-device');
            if (id) onDropDevice(id, uAt(e));
          }}
        >
          {hoverU && <div className="slot-hover" style={{ bottom: (hoverU - 1) * U_PX, height: U_PX }} />}
          {items.map((d) => {
            const m = project.models[d.modelId];
            const units = rackUnits(project, d);
            const other = d.rack!.face !== face;
            const half = m?.rack?.halfWidth;
            const ports = getDevicePorts(project, d).filter((p) => (p.layout?.face ?? 'rear') === face);
            return (
              <div
                key={d.id}
                className={`rack-item${selected.includes(d.id) ? ' sel' : ''}${other ? ' other-face' : ''}${half ? ' half' : ''}${half && d.rack!.side === 'right' ? ' right' : ''}`}
                style={{ bottom: (d.rack!.u - 1) * U_PX, height: units * U_PX - 2, borderLeftColor: project.zones[d.zoneId ?? '']?.color ?? getCategoryColor(project, d) }}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/x-sf-device', d.id)}
                onClick={() => onSelect(d.id)}
                title={`${d.tag} ${m?.manufacturer} ${m?.model} - U${d.rack!.u}${units > 1 ? '-' + (d.rack!.u + units - 1) : ''}${other ? ' (mounted from the other side)' : ''}`}
              >
                <span className="ri-tag">{d.tag}</span>
                <span className="ri-model">
                  {m?.manufacturer} {m?.model}
                </span>
                {!other && units * U_PX >= 22 && (
                  <span className="ri-ports">
                    {ports.slice(0, 48).map((p) => (
                      <i key={p.id} style={{ left: `${(p.layout?.x ?? 0.5) * 100}%`, top: `${(p.layout?.y ?? 0.5) * 100}%`, background: familyColor(signalFamily(p.signal)) }} />
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function getCategoryColor(project: Project, d: DeviceInstance) {
  return familyColor(getCategory(project.models[d.modelId]?.category).family ?? 'audio');
}
