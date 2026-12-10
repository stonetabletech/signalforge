/**
 * Custom device / symbol builder: define ports (with physical panel layout),
 * power, dimensions and rack size for anything that can't be found online -
 * or let AI build it from photos. Also used to correct AI-researched models.
 */
import { useEffect, useRef, useState } from 'react';
import { Camera, Copy, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  autoLayoutPorts, connectorName, getConnector, nowIso, signalFamily, slugify, type DeviceModel, type PanelFace, type PortDef, type PortDirection,
} from '@signalforge/core';
import { useStore } from '../store';
import { api, uploadFiles, type Job } from '../api';
import { familyColor } from '../lib/colors';
import { useUploadUrl } from '../lib/uploads';
import { CategorySelect, ConnectorSelect, Field, Modal, num, SignalSelect } from './ui';

const FACES: PanelFace[] = ['front', 'rear', 'top', 'bottom', 'left', 'right'];

function blank(): DeviceModel {
  return {
    id: `custom_${Date.now().toString(36)}`,
    manufacturer: '',
    model: '',
    category: 'other',
    ports: [],
    origin: 'custom',
    power: { source: 'ac' },
    dimensions: {},
  };
}

function uniqueId(name: string, taken: Set<string>) {
  const base = slugify(name) || 'port';
  let id = base;
  let i = 2;
  while (taken.has(id)) id = `${base}-${i++}`;
  taken.add(id);
  return id;
}

export function CustomDeviceBuilder() {
  const dlg = useStore((s) => s.dialogs.custom)!;
  const { closeDialog, update, addModel, select, toast, refreshLibrary } = useStore.getState();
  const [m, setM] = useState<DeviceModel>(() => (dlg.model ? structuredClone(dlg.model) : blank()));
  const [face, setFace] = useState<PanelFace>('front');
  const [active, setActive] = useState<number>(-1);
  const [aiJob, setAiJob] = useState<Job<DeviceModel>>();
  const [busy, setBusy] = useState(false);
  const originalPorts = useRef(new Set((dlg.model?.ports ?? []).map((p) => p.id)));
  const close = () => closeDialog('custom');

  useEffect(() => {
    if (!aiJob || aiJob.status === 'done' || aiJob.status === 'failed' || aiJob.status === 'cancelled') return;
    const t = setInterval(async () => {
      const j = await api.job<DeviceModel>(aiJob.id).catch(() => undefined);
      if (!j) return;
      setAiJob(j);
      if (j.status === 'done' && j.result) {
        const r = j.result;
        setM((cur) => ({ ...r, id: cur.id, origin: cur.origin === 'ai' ? 'ai' : 'custom', images: [...(cur.images ?? []), ...(r.images ?? [])].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i) }));
        toast(`AI found ${r.ports.length} ports - check them against the photos`, 'ok');
      } else if (j.status === 'failed') toast(`AI build failed: ${j.error}`, 'error');
    }, 2000);
    return () => clearInterval(t);
  }, [aiJob, toast]);

  const set = (patch: Partial<DeviceModel>) => setM((x) => ({ ...x, ...patch }));
  const setPort = (i: number, patch: Partial<PortDef>) => setM((x) => ({ ...x, ports: x.ports.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const taken = () => new Set(m.ports.map((p) => p.id));

  function addPorts() {
    const pattern = prompt('Port name. Use {n} for numbering, e.g. "Input {n}"', 'Input {n}');
    if (!pattern) return;
    const count = pattern.includes('{n}') ? Math.max(1, Math.min(128, parseInt(prompt('How many?', '8') ?? '1') || 1)) : 1;
    const dir = (prompt('Direction: in, out or io', 'in') ?? 'in').trim() as PortDirection;
    const t = taken();
    const last = m.ports[m.ports.length - 1];
    const ports: PortDef[] = Array.from({ length: count }, (_, i) => {
      const name = pattern.replace('{n}', String(i + 1));
      return { id: uniqueId(name, t), name, direction: ['in', 'out', 'io'].includes(dir) ? dir : 'in', signal: last?.signal ?? 'audio-line', connector: last?.connector ?? 'xlr3-f', group: pattern.includes('{n}') ? pattern.replace('{n}', '').trim() : undefined, layout: { face, x: (i + 0.5) / count, y: 0.5 } };
    });
    setM((x) => ({ ...x, ports: [...x.ports, ...ports] }));
  }

  async function aiFromPhotos(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const ups = await uploadFiles(files);
      set({ images: [...(m.images ?? []), ...ups.map((u, i) => ({ id: u.id, url: u.url, face: (i === 0 ? face : 'other') as PanelFace | 'other' }))] });
      const job = await api.research({ query: `${m.manufacturer} ${m.model}`.trim() || 'Unbranded device from photos', imageIds: [...(m.images ?? []).map((x) => x.id), ...ups.map((u) => u.id)], custom: true, notes: m.description, modelId: m.id });
      setAiJob(job as Job<DeviceModel>);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function save(addToDrawing: boolean) {
    if (!m.manufacturer.trim() || !m.model.trim()) return toast('Enter at least a manufacturer (or "Unbranded") and a model/name.', 'warn');
    if (!m.ports.length && !confirm('This device has no ports. Save anyway?')) return;
    const model: DeviceModel = { ...m, manufacturer: m.manufacturer.trim(), model: m.model.trim(), updatedAt: nowIso(), research: m.research ? { ...m.research, status: m.research.status === 'pending' ? 'done' : m.research.status } : undefined };
    try {
      await api.saveLibraryModel(model);
      void refreshLibrary();
    } catch (e) {
      toast(`Could not save to library: ${(e as Error).message}`, 'warn');
    }
    if (dlg.projectModelId) {
      const removed = [...originalPorts.current].filter((id) => !model.ports.some((p) => p.id === id));
      update((p) => {
        if (dlg.projectModelId !== model.id) {
          for (const d of Object.values(p.devices)) if (d.modelId === dlg.projectModelId) d.modelId = model.id;
          delete p.models[dlg.projectModelId!];
        }
        p.models[model.id] = model;
      });
      if (removed.length) toast(`${removed.length} port(s) removed - any cables on them are flagged in the checks.`, 'warn');
    } else if (addToDrawing) {
      select({ devices: addModel(model, {}) });
    } else toast('Saved to your device library', 'ok');
    close();
  }

  const dims = m.dimensions ?? {};
  const W = 520;
  const ratio = face === 'top' || face === 'bottom' ? (dims.depthMm && dims.widthMm ? dims.depthMm / dims.widthMm : 0.6) : dims.heightMm && dims.widthMm ? dims.heightMm / dims.widthMm : 0.25;
  const H = Math.max(80, Math.min(320, W * ratio));
  const photo = m.images?.find((i) => i.face === face);
  const photoSrc = useUploadUrl(photo?.url);

  return (
    <Modal
      title={dlg.projectModelId ? `Edit ${m.manufacturer} ${m.model}` : 'Custom device builder'}
      onClose={close}
      wide="xl"
      footer={
        <>
          <label className="btn" title="Upload photos; AI reads the labels and builds the port list and layout">
            {busy || (aiJob && aiJob.status !== 'done' && aiJob.status !== 'failed') ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} Build from photos with AI
            <input type="file" accept="image/*" multiple hidden onChange={(e) => void aiFromPhotos(e.target.files)} />
          </label>
          {aiJob && aiJob.status !== 'done' && <span className="muted small">{aiJob.progress[aiJob.progress.length - 1]}</span>}
          <span className="grow" />
          {!dlg.projectModelId && <button onClick={() => void save(false)}>Save to library</button>}
          <button className="primary" onClick={() => void save(!dlg.projectModelId)}>
            {dlg.projectModelId ? 'Save changes' : 'Save & add to drawing'}
          </button>
        </>
      }
    >
      <div className="builder">
        <div className="builder-left">
          <div className="form-grid">
            <Field label="Manufacturer">
              <input value={m.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} placeholder='e.g. Hybrid, or "Unbranded"' />
            </Field>
            <Field label="Model / name">
              <input value={m.model} onChange={(e) => set({ model: e.target.value })} placeholder="e.g. 4-way XLR splitter" />
            </Field>
            <Field label="Category">
              <CategorySelect value={m.category} onChange={(v) => set({ category: v })} />
            </Field>
            <Field label="SKU">
              <input value={m.sku ?? ''} onChange={(e) => set({ sku: e.target.value || undefined })} />
            </Field>
            <Field label="Description" wide>
              <input value={m.description ?? ''} onChange={(e) => set({ description: e.target.value || undefined })} />
            </Field>
            <Field label="Power source">
              <select value={m.power?.source ?? 'ac'} onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), source: e.target.value as NonNullable<DeviceModel['power']>['source'] } })}>
                {['ac', 'dc', 'poe', 'usb', 'battery', 'passive', 'phantom', 'mixed'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Rating (as printed)">
              <input value={m.power?.rating ?? ''} placeholder="230V~ 50Hz 0.5A" onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), rating: e.target.value || undefined } })} />
            </Field>
            <Field label="Typical W">
              <input type="number" value={m.power?.typicalWatts ?? ''} onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), typicalWatts: num(e.target.value) } })} />
            </Field>
            <Field label="Max W">
              <input type="number" value={m.power?.maxWatts ?? ''} onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), maxWatts: num(e.target.value) } })} />
            </Field>
            <Field label="Output capacity W (strips, UPS, PSU)">
              <input type="number" value={m.power?.outputCapacityW ?? ''} onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), outputCapacityW: num(e.target.value) } })} />
            </Field>
            <Field label="Battery Wh (UPS/inverter)">
              <input type="number" value={m.power?.batteryWh ?? ''} onChange={(e) => set({ power: { ...(m.power ?? { source: 'ac' }), batteryWh: num(e.target.value) } })} />
            </Field>
            <Field label="W × H × D (mm)" wide>
              <div className="row">
                {(['widthMm', 'heightMm', 'depthMm'] as const).map((k) => (
                  <input key={k} type="number" className="w80" value={dims[k] ?? ''} onChange={(e) => set({ dimensions: { ...dims, [k]: num(e.target.value) } })} />
                ))}
                <span className="muted small">kg</span>
                <input type="number" className="w60" value={m.weightKg ?? ''} onChange={(e) => set({ weightKg: num(e.target.value) })} />
              </div>
            </Field>
            <Field label="Rack units">
              <input type="number" value={m.rack?.units ?? ''} placeholder="not rackable" onChange={(e) => set({ rack: num(e.target.value) ? { mountable: true, units: Math.round(num(e.target.value)!) } : undefined })} />
            </Field>
            <Field label="Is a card / module">
              <select value={m.isModule ? 'y' : 'n'} onChange={(e) => set({ isModule: e.target.value === 'y' || undefined })}>
                <option value="n">No - a standalone device</option>
                <option value="y">Yes - fits in another device's slot</option>
              </select>
            </Field>
            <Field label="External PSU (V / A / plug)" wide>
              <div className="row">
                <input type="number" className="w60" placeholder="V" value={m.externalPsu?.outputVoltage ?? ''} onChange={(e) => set({ externalPsu: { ...(m.externalPsu ?? {}), outputVoltage: num(e.target.value) } })} />
                <input type="number" className="w60" placeholder="A" value={m.externalPsu?.outputCurrent ?? ''} onChange={(e) => set({ externalPsu: { ...(m.externalPsu ?? {}), outputCurrent: num(e.target.value) } })} />
                <ConnectorSelect allowEmpty value={m.externalPsu?.outputConnector} onChange={(v) => set({ externalPsu: { ...(m.externalPsu ?? {}), outputConnector: v || undefined } })} />
              </div>
            </Field>
            <Field label="Price">
              <div className="row">
                <input className="w60" value={m.pricing?.currency ?? 'ZAR'} onChange={(e) => set({ pricing: { ...(m.pricing ?? {}), currency: e.target.value.toUpperCase() } })} />
                <input type="number" className="w80" value={m.pricing?.amount ?? ''} onChange={(e) => set({ pricing: { ...(m.pricing ?? {}), amount: num(e.target.value), kind: 'street' } })} />
              </div>
            </Field>
          </div>
        </div>

        <div className="builder-right">
          <div className="row">
            <div className="seg small">
              {FACES.map((f) => (
                <button key={f} className={face === f ? 'on' : ''} onClick={() => setFace(f)}>
                  {f} ({m.ports.filter((p) => p.layout?.face === f).length})
                </button>
              ))}
            </div>
            <label className="btn small" title="Photo of this face as a tracing background">
              <Camera size={13} /> Photo
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  if (!e.target.files?.length) return;
                  const [u] = await uploadFiles(e.target.files);
                  set({ images: [...(m.images ?? []).filter((i) => i.face !== face), { id: u.id, url: u.url, face }] });
                }}
              />
            </label>
          </div>
          <div
            className="panel-face editor"
            style={{ width: W, height: H, backgroundImage: photoSrc ? `url(${photoSrc})` : undefined }}
            onClick={(e) => {
              if (active < 0) return;
              const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              setPort(active, { layout: { face, x: +((e.clientX - r.left) / r.width).toFixed(3), y: +((e.clientY - r.top) / r.height).toFixed(3) } });
            }}
          >
            {m.ports.map((p, i) =>
              p.layout?.face === face ? (
                <div key={p.id} className={`pp pp-${getConnector(p.connector)?.shape ?? 'round'}${i === active ? ' active' : ''}`} style={{ left: p.layout.x * W, top: p.layout.y * H, borderColor: familyColor(signalFamily(p.signal)) }} title={`${p.name} - ${connectorName(p.connector)}`} onClick={(e) => (e.stopPropagation(), setActive(i))}>
                  <span className="pp-label">{p.name}</span>
                </div>
              ) : null,
            )}
          </div>
          <p className="muted small">Select a port in the list, then click on the panel to place it. {active >= 0 ? `Placing: ${m.ports[active]?.name}` : ''}</p>
        </div>
      </div>

      <div className="row">
        <h4 className="grow">Ports ({m.ports.length})</h4>
        <button className="small" onClick={addPorts}>
          <Plus size={13} /> Add ports…
        </button>
        <button className="small" onClick={() => setM((x) => ({ ...x, ports: autoLayoutPorts(x.ports.map((p) => ({ ...p, layout: undefined }))) }))}>
          Auto-arrange layout
        </button>
      </div>
      <div className="grid-wrap ports-table">
        <table className="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Group</th>
              <th>Dir</th>
              <th>Signal</th>
              <th>Connector</th>
              <th>Face</th>
              <th>Ch</th>
              <th title="Captive (fixed) lead">Lead</th>
              <th title="Phantom power capable">+48V</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {m.ports.map((p, i) => (
              <tr key={i} className={i === active ? 'active' : ''} onClick={() => setActive(i)}>
                <td>
                  <input value={p.name} onChange={(e) => setPort(i, { name: e.target.value, ...(originalPorts.current.has(p.id) ? {} : { id: uniqueId(e.target.value, new Set(m.ports.filter((_, j) => j !== i).map((x) => x.id))) }) })} />
                </td>
                <td>
                  <input className="w80" value={p.group ?? ''} onChange={(e) => setPort(i, { group: e.target.value || undefined })} />
                </td>
                <td>
                  <select value={p.direction} onChange={(e) => setPort(i, { direction: e.target.value as PortDirection })}>
                    <option value="in">in</option>
                    <option value="out">out</option>
                    <option value="io">io</option>
                  </select>
                </td>
                <td>
                  <SignalSelect value={p.signal} onChange={(v) => setPort(i, { signal: v })} />
                </td>
                <td>
                  <ConnectorSelect value={p.connector} onChange={(v) => setPort(i, { connector: v })} />
                </td>
                <td>
                  <select value={p.layout?.face ?? ''} onChange={(e) => setPort(i, { layout: e.target.value ? { face: e.target.value as PanelFace, x: p.layout?.x ?? 0.5, y: p.layout?.y ?? 0.5 } : undefined })}>
                    <option value="">-</option>
                    {FACES.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input className="w40" type="number" value={p.channels ?? ''} onChange={(e) => setPort(i, { channels: num(e.target.value) })} />
                </td>
                <td>
                  <input type="checkbox" checked={!!p.captive} onChange={(e) => setPort(i, { captive: e.target.checked || undefined })} />
                </td>
                <td>
                  <input type="checkbox" checked={!!p.phantom} onChange={(e) => setPort(i, { phantom: e.target.checked || undefined })} />
                </td>
                <td className="nowrap">
                  <button
                    className="icon"
                    title="Duplicate"
                    onClick={(e) => {
                      e.stopPropagation();
                      setM((x) => {
                        const ps = [...x.ports];
                        ps.splice(i + 1, 0, { ...p, id: uniqueId(p.name, new Set(ps.map((q) => q.id))), layout: p.layout ? { ...p.layout, x: Math.min(0.98, p.layout.x + 0.05) } : undefined });
                        return { ...x, ports: ps };
                      });
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    className="icon"
                    title="Delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      setM((x) => ({ ...x, ports: x.ports.filter((_, j) => j !== i) }));
                      setActive(-1);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!m.ports.length && <p className="muted small pad">No ports yet. Use "Add ports…" (e.g. "Input {'{n}'}" × 8), or build from photos with AI.</p>}
      </div>
    </Modal>
  );
}
