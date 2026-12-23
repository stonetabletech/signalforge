import { useMemo, useState } from 'react';
import { ArrowLeftRight, Camera, CheckCircle2, Copy, ExternalLink, Loader2, Pencil, Plug, RefreshCw, Trash2, Unplug, Wand2 } from 'lucide-react';
import {
  addDevice, addPsuForDevice, applyCableRenumber, autoCableLabel, buildConnectionIndex, connectorName, ensureZone, getCableType, getCategory, getDevicePorts, getPort,
  getSignal, newId, nowIso, patchSheet, portKey, signalFamily, validateCable, validateProject, ZONE_COLORS,
  cableRun, cableSignal, connectorsMate, detachEnd, endConnector, endState, familyOfConnector, isCableOnSchematic, joinedEnd, otherEnd, placeCableOnSchematic, separateEnds, setEndConnector, swapCableEnds,
  type Cable, type CableEndKey, type EndRef, type DeviceInstance, type DeviceStatus, type Id, type Project,
} from '@signalforge/core';
import { useStore } from '../store';
import { api, uploadFiles } from '../api';
import { familyColor, jacketHex, SEVERITY_COLOR } from '../lib/colors';
import { ConnectorEndPicker } from './ConnectorPicker';
import { ColorCodePicker } from './CableBuilderDialog';
import { placementPoint, schematicBridge } from '../lib/schematicBridge';
import { CableTypeSelect, ConnectorSelect, ExportMenu, Field, num, TextInput } from './ui';
import { PhotoLink } from '../lib/uploads';
import { safeHref } from '../lib/download';
import { PANEL_MAX_W, PANEL_MIN_W, PANEL_W, fitDevicePanel, panelWidth } from '../lib/panel';

const STATUSES: DeviceStatus[] = ['active', 'spare', 'faulty', 'storage', 'planned', 'retired'];

export function Inspector() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  if (!project) return null;
  const devs = selection.devices.filter((id) => project.devices[id]);
  const cabs = selection.cables.filter((id) => project.cables[id]);
  if (devs.length === 1 && !cabs.length) return <DeviceInspector key={devs[0]} project={project} device={project.devices[devs[0]]} />;
  const ends = (selection.ends ?? []).filter((r) => project.cables[r.cableId]);
  if (ends.length > 1 && !devs.length) return <EndInspector project={project} ends={ends} />;
  if (ends.length === 1 && !devs.length && cabs.every((c) => c === ends[0].cableId)) return <CableInspector key={ends[0].cableId} project={project} cable={project.cables[ends[0].cableId]} focusEnd={ends[0].end} />;
  if (cabs.length === 1 && !devs.length) return <CableInspector key={cabs[0]} project={project} cable={project.cables[cabs[0]]} focusEnd={ends.length === 1 && ends[0].cableId === cabs[0] ? ends[0].end : undefined} />;
  if (devs.length + cabs.length > 1) return <MultiInspector project={project} devices={devs} cables={cabs} />;
  return <ProjectInspector project={project} />;
}

// ------------------------------------------------------------------ device

function DeviceInspector({ project, device }: { project: Project; device: DeviceInstance }) {
  const { update, select, openDialog, research, toast } = useStore.getState();
  const jobs = useStore((s) => s.jobs);
  const library = useStore((s) => s.library);
  const model = project.models[device.modelId];
  const [portFilter, setPortFilter] = useState('');
  const [moduleId, setModuleId] = useState('');
  const idx = useMemo(() => buildConnectionIndex(project), [project]);
  const ports = getDevicePorts(project, device);
  const cat = getCategory(model?.category);
  const job = model?.research?.jobId ? jobs[model.research.jobId] : undefined;

  const setDev = (patch: Partial<DeviceInstance>, key = Object.keys(patch).join()) =>
    update((p) => {
      Object.assign(p.devices[device.id], patch, { updatedAt: nowIso() });
    }, { coalesce: `dev:${device.id}:${key}` });

  const moduleModels = [...Object.values(project.models), ...library.user, ...library.builtin].filter((m, i, a) => m.isModule && a.findIndex((x) => x.id === m.id) === i);
  const filtered = ports.filter((p) => !portFilter || `${p.name} ${p.group ?? ''} ${device.portLabels?.[p.id] ?? ''} ${p.signal} ${p.connector}`.toLowerCase().includes(portFilter.toLowerCase()));
  const inLibrary = model && (library.user.some((m) => m.id === model.id) || library.builtin.some((m) => m.id === model.id));

  return (
    <div className="insp">
      <div className="insp-title">
        <span className="tag-big">{device.tag}</span>
        <div>
          <div className="strong">{model ? `${model.manufacturer} ${model.model}` : 'Unknown model'}</div>
          <div className="muted small">
            {cat.name}
            {model?.name && model.name !== model.model ? ` · ${model.name}` : ''}
          </div>
        </div>
      </div>

      {model?.research?.status === 'pending' && (
        <div className="callout info">
          <Loader2 size={14} className="spin" /> AI is researching this device…
          {job?.progress?.length ? <div className="progress-lines">{job.progress.slice(-4).map((l, i) => <div key={i}>{l}</div>)}</div> : null}
        </div>
      )}
      {model?.research?.status === 'failed' && (
        <div className="callout error">
          Research failed: {model.research.error}
          <div className="row">
            <button className="small" onClick={() => void research({ query: model.research?.query ?? `${model.manufacturer} ${model.model}`, modelId: model.id })}>
              <RefreshCw size={13} /> Retry
            </button>
            <button className="small" onClick={() => openDialog('custom', { model, projectModelId: model.id })}>
              <Pencil size={13} /> Enter ports manually
            </button>
          </div>
        </div>
      )}

      <section>
        <div className="form-grid">
          <Field label="Tag / ID">
            <TextInput value={device.tag} onCommit={(v) => v.trim() && setDev({ tag: v.trim() })} />
          </Field>
          <Field label="Name / use">
            <TextInput value={device.name} placeholder="e.g. Pastor's lapel" onCommit={(v) => setDev({ name: v || undefined })} />
          </Field>
          <Field label="Serial number">
            <TextInput value={device.serialNumber} onCommit={(v) => setDev({ serialNumber: v.trim() || undefined })} />
          </Field>
          <Field label="Asset tag">
            <TextInput value={device.assetTag} onCommit={(v) => setDev({ assetTag: v.trim() || undefined })} />
          </Field>
          <Field label="Zone">
            <select
              value={device.zoneId ?? ''}
              onChange={(e) => {
                if (e.target.value === '__new') {
                  const name = prompt('New zone / location name');
                  if (name) update((p) => (p.devices[device.id].zoneId = ensureZone(p, name)));
                } else setDev({ zoneId: e.target.value || undefined });
              }}
            >
              <option value="">(none)</option>
              {Object.values(project.zones).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
              <option value="__new">+ New zone…</option>
            </select>
          </Field>
          <Field label="Status">
            <select value={device.status} onChange={(e) => setDev({ status: e.target.value as DeviceStatus })}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Location detail" wide>
            <TextInput value={device.location} placeholder="e.g. under the stage, left side" onCommit={(v) => setDev({ location: v || undefined })} />
          </Field>
          <Field label="Drawing">
            <select
              value={device.display?.mode === 'panel' ? 'panel' : device.display?.flipped ? 'block-flipped' : 'block'}
              onChange={(e) => {
                const v = e.target.value;
                setDev({ display: { ...(device.display ?? {}), mode: v === 'panel' ? 'panel' : 'block', ...(v !== 'panel' ? { flipped: v === 'block-flipped' || undefined } : {}) } });
              }}
              title="Flipping swaps which side the ports are drawn on. Cables stay plugged into the same ports."
            >
              <option value="block">Block (inputs left, outputs right)</option>
              <option value="block-flipped">Block, flipped (outputs left, inputs right)</option>
              <option value="panel">Panel (real port layout)</option>
            </select>
          </Field>
          <Field label="Unused ports">
            <select value={device.display?.hideUnused ? 'hide' : 'show'} onChange={(e) => setDev({ display: { ...(device.display ?? {}), hideUnused: e.target.value === 'hide' } })}>
              <option value="show">Show all</option>
              <option value="hide">Hide unused</option>
            </select>
          </Field>
          {device.display?.mode === 'panel' && (
            <Field label="Panel size" wide hint="Bigger spreads crowded ports apart so their names fit. You can also drag the drawing's bottom-right corner.">
              <div className="row nowrap">
                <input
                  className="grow"
                  type="range"
                  min={PANEL_MIN_W}
                  max={PANEL_MAX_W}
                  step={10}
                  value={panelWidth(device.display)}
                  onChange={(e) => setDev({ display: { ...(device.display ?? {}), panelWidth: Number(e.target.value) } }, 'panelWidth')}
                  aria-label="Panel size"
                />
                <span className="small muted">{Math.round((panelWidth(device.display) / PANEL_W) * 100)}%</span>
                <button
                  type="button"
                  className="small"
                  title="Make the drawing just big enough for every port name"
                  onClick={() => setDev({ display: { ...(device.display ?? {}), panelWidth: fitDevicePanel(ports, device, model, device.display?.face ?? 'front', useStore.getState().portLabelPx) } }, 'panelWidth')}
                >
                  Fit ports
                </button>
                <button type="button" className="small" disabled={!device.display?.panelWidth} onClick={() => setDev({ display: { ...(device.display ?? {}), panelWidth: undefined } }, 'panelWidth')}>
                  Reset
                </button>
              </div>
            </Field>
          )}
          <Field label="Rack">
            <select
              value={device.rack?.rackId ?? ''}
              onChange={(e) => setDev({ rack: e.target.value ? { rackId: e.target.value, u: device.rack?.u ?? 1, face: device.rack?.face ?? 'front' } : undefined })}
            >
              <option value="">(not racked)</option>
              {Object.values(project.racks).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.units}U)
                </option>
              ))}
            </select>
          </Field>
          {device.rack && (
            <Field label="Rack U (bottom)">
              <TextInput type="number" value={device.rack.u} onCommit={(v) => setDev({ rack: { ...device.rack!, u: Math.max(1, Math.round(num(v) ?? 1)) } })} />
            </Field>
          )}
          <Field label="Notes" wide>
            <textarea defaultValue={device.notes ?? ''} rows={2} onBlur={(e) => e.target.value !== (device.notes ?? '') && setDev({ notes: e.target.value || undefined })} />
          </Field>
        </div>
      </section>

      {model && (
        <section>
          <h4>
            Model data{' '}
            {model.confidence && <span className={`pill conf-${model.confidence}`}>{model.confidence} confidence</span>}
            {model.research?.verifiedAt && (
              <span className="pill conf-high">
                <CheckCircle2 size={11} /> verified
              </span>
            )}
            <span className="pill">{model.origin}</span>
          </h4>
          <dl className="facts">
            {model.sku && (
              <>
                <dt>SKU</dt>
                <dd>{model.sku}</dd>
              </>
            )}
            {model.regionalVariants?.length ? (
              <>
                <dt>Regional</dt>
                <dd>{model.regionalVariants.map((v) => `${v.region}${v.sku ? ' ' + v.sku : ''}${v.notes ? ' (' + v.notes + ')' : ''}`).join('; ')}</dd>
              </>
            ) : null}
            <dt>Power</dt>
            <dd>
              {model.power?.source ?? '?'}
              {model.power?.rating ? ` · ${model.power.rating}` : ''}
              {model.power?.typicalWatts != null ? ` · typ ${model.power.typicalWatts} W` : ''}
              {model.power?.maxWatts != null ? ` · max ${model.power.maxWatts} W` : ''}
              {model.power?.outputCapacityW ? ` · output ${model.power.outputCapacityW} W` : ''}
              {model.power?.outputCapacityVA ? ` · ${model.power.outputCapacityVA} VA` : ''}
            </dd>
            {model.externalPsu && (
              <>
                <dt>PSU</dt>
                <dd>
                  {model.externalPsu.outputVoltage ?? '?'} V {model.externalPsu.outputCurrent ? `${model.externalPsu.outputCurrent} A` : ''} · {connectorName(model.externalPsu.outputConnector)}
                  {model.externalPsu.polarity ? ` · ${model.externalPsu.polarity}` : ''}
                  {!Object.values(project.devices).some((d) => d.accessoryOf === device.id) && (
                    <button className="small" onClick={() => update((p) => void addPsuForDevice(p, device.id))}>
                      <Plug size={12} /> Add PSU to drawing
                    </button>
                  )}
                </dd>
              </>
            )}
            {(model.dimensions?.widthMm || model.weightKg) && (
              <>
                <dt>Size</dt>
                <dd>
                  {model.dimensions?.widthMm ?? '?'} × {model.dimensions?.heightMm ?? '?'} × {model.dimensions?.depthMm ?? '?'} mm{model.weightKg ? ` · ${model.weightKg} kg` : ''}
                  {model.rack?.mountable ? ` · ${model.rack.units ?? '?'}U rack` : ''}
                </dd>
              </>
            )}
            {model.pricing?.amount && (
              <>
                <dt>Price</dt>
                <dd>
                  {model.pricing.currency} {model.pricing.amount} ({model.pricing.kind ?? 'est.'})
                </dd>
              </>
            )}
            {(model.manualUrl || model.productUrl) && (
              <>
                <dt>Links</dt>
                <dd>
                  {model.manualUrl && (
                    <a href={safeHref(model.manualUrl)} target="_blank" rel="noreferrer">
                      Manual <ExternalLink size={11} />
                    </a>
                  )}{' '}
                  {model.productUrl && (
                    <a href={safeHref(model.productUrl)} target="_blank" rel="noreferrer">
                      Product page <ExternalLink size={11} />
                    </a>
                  )}
                </dd>
              </>
            )}
          </dl>
          {model.research?.warnings?.length ? (
            <ul className="warnings">
              {model.research.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          ) : null}
          {model.sources?.length ? (
            <details>
              <summary className="muted small">{model.sources.length} sources</summary>
              <ul className="sources">
                {model.sources.map((s) => (
                  <li key={s.url}>
                    <a href={safeHref(s.url)} target="_blank" rel="noreferrer">
                      {s.title || s.url}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="row wrap">
            <button className="small" onClick={() => openDialog('custom', { model, projectModelId: model.id })}>
              <Pencil size={13} /> Edit ports / model
            </button>
            {model.origin === 'ai' && !model.research?.verifiedAt && model.research?.status === 'done' && (
              <button className="small" onClick={() => update((p) => void (p.models[model.id].research = { ...p.models[model.id].research!, verifiedAt: nowIso() }))}>
                <CheckCircle2 size={13} /> Mark verified
              </button>
            )}
            {model.research?.status !== 'pending' && model.origin !== 'builtin' && (
              <button className="small" onClick={() => void research({ query: model.research?.query ?? `${model.manufacturer} ${model.model}`, modelId: model.id })}>
                <RefreshCw size={13} /> Research again
              </button>
            )}
            {!inLibrary && model.research?.status !== 'pending' && (
              <button
                className="small"
                onClick={async () => {
                  await api.saveLibraryModel(model);
                  await useStore.getState().refreshLibrary();
                  toast('Saved to your device library', 'ok');
                }}
              >
                Save to library
              </button>
            )}
          </div>
        </section>
      )}

      {(moduleModels.length > 0 || device.modules?.length) && (
        <section>
          <h4>Modules / I/O cards</h4>
          {(device.modules ?? []).map((m) => (
            <div key={m.id} className="row">
              <span className="grow">
                {m.slot ? `[${m.slot}] ` : ''}
                {project.models[m.modelId]?.manufacturer} {project.models[m.modelId]?.model}
              </span>
              <TextInput className="w80" value={m.serialNumber} placeholder="S/N" onCommit={(v) => update((p) => void (p.devices[device.id].modules!.find((x) => x.id === m.id)!.serialNumber = v || undefined))} />
              <button
                className="icon"
                title="Remove module"
                onClick={() =>
                  update((p) => {
                    const d = p.devices[device.id];
                    for (const c of Object.values(p.cables)) if ((c.from?.deviceId === d.id && c.from.portId.startsWith(m.id + ':')) || (c.to?.deviceId === d.id && c.to.portId.startsWith(m.id + ':'))) delete p.cables[c.id];
                    d.modules = d.modules!.filter((x) => x.id !== m.id);
                  })
                }
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <div className="row">
            <select value={moduleId} onChange={(e) => setModuleId(e.target.value)} className="grow">
              <option value="">Add a card / module…</option>
              {moduleModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.manufacturer} {m.model}
                </option>
              ))}
            </select>
            <button
              className="small"
              disabled={!moduleId}
              onClick={() => {
                const mm = moduleModels.find((m) => m.id === moduleId)!;
                const slot = prompt('Slot name (optional)', `Slot ${(device.modules?.length ?? 0) + 1}`) ?? undefined;
                update((p) => {
                  if (!p.models[mm.id]) p.models[mm.id] = structuredClone(mm);
                  const d = p.devices[device.id];
                  d.modules = [...(d.modules ?? []), { id: newId('mod'), modelId: mm.id, slot: slot || undefined }];
                });
                setModuleId('');
              }}
            >
              Add
            </button>
          </div>
        </section>
      )}

      <section>
        <h4>
          Ports ({ports.length}){' '}
          <input className="mini-search" placeholder="filter" value={portFilter} onChange={(e) => setPortFilter(e.target.value)} />
        </h4>
        <div className="port-list">
          {filtered.map((p) => {
            const cs = idx.get(portKey(device.id, p.id)) ?? [];
            return (
              <div key={p.id} className="port-item">
                <span className="dot" style={{ background: familyColor(signalFamily(p.signal)) }} />
                <div className="grow">
                  <div>
                    <b>{p.name}</b> <span className="muted small">{p.direction.toUpperCase()} · {getSignal(p.signal).short} · {connectorName(p.connector)}</span>
                  </div>
                  <TextInput
                    className="port-label-input"
                    value={device.portLabels?.[p.id]}
                    placeholder="label / use (e.g. Worship leader vox)"
                    onCommit={(v) =>
                      update((x) => {
                        const d = x.devices[device.id];
                        d.portLabels = { ...(d.portLabels ?? {}) };
                        if (v.trim()) d.portLabels[p.id] = v.trim();
                        else delete d.portLabels[p.id];
                      })
                    }
                  />
                  {cs.map((c) => {
                    const o = c.from?.deviceId === device.id && c.from.portId === p.id ? c.to : c.from;
                    return (
                      <button key={c.id} className="link small" onClick={() => select({ cables: [c.id] })}>
                        {c.number} → {o ? `${project.devices[o.deviceId]?.tag} ${getPort(project, o.deviceId, o.portId)?.name ?? ''}` : '?'}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!ports.length && <p className="muted small">No ports yet{model?.research?.status === 'pending' ? ' - research is running.' : '. Use "Edit ports / model" to add them.'}</p>}
        </div>
      </section>

      <section>
        <h4>Photos of this unit</h4>
        <div className="thumbs">
          {(device.photos ?? []).map((ph) => (
            <PhotoLink key={ph.id} url={ph.url} caption={ph.caption} />
          ))}
          <label className="thumb-add" title="Add photos (labels, front, rear)">
            <Camera size={18} />
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (e) => {
                if (!e.target.files?.length) return;
                const ups = await uploadFiles(e.target.files);
                update((p) => {
                  const d = p.devices[device.id];
                  d.photos = [...(d.photos ?? []), ...ups.map((u) => ({ id: u.id, url: u.url }))];
                });
              }}
            />
          </label>
        </div>
      </section>

      <section className="row wrap">
        <ExportMenu tables={() => [patchSheet(useStore.getState().project!, device.id)]} formats={['pdf', 'xlsx', 'docx']} />
      </section>
      <section className="row wrap">
        <button
          onClick={() => {
            let id = '';
            update((p) => {
              const d = addDevice(p, device.modelId, { zoneId: device.zoneId, position: { x: device.position.x + 40, y: device.position.y + 40 }, name: device.name, status: device.status });
              p.devices[d.id].display = device.display;
              id = d.id;
            });
            select({ devices: [id] });
          }}
        >
          <Copy size={14} /> Duplicate
        </button>
        <button className="danger" onClick={() => useStore.getState().deleteSelection()}>
          <Trash2 size={14} /> Delete
        </button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ cable

const MATE_TEXT = { ok: 'fits', loose: 'fits (loosely / with care)', no: "doesn't fit", unknown: 'not checked' } as const;
const MATE_CLASS = { ok: 'ok', loose: 'warn', no: 'bad', unknown: 'muted' } as const;

/** One end of a cable: what it is plugged into, its connector, and unplug / separate. */
function EndPanel({ project, cable, end, highlight }: { project: Project; cable: Cable; end: CableEndKey; highlight?: boolean }) {
  const { update, select } = useStore.getState();
  const state = endState(project, cable, end);
  const conn = endConnector(cable, end);
  const e = cable[end];
  const d = e ? project.devices[e.deviceId] : undefined;
  const port = e ? getPort(project, e.deviceId, e.portId) : undefined;
  const joined = joinedEnd(project, cable, end);
  const otherConn = state === 'device' ? port?.connector : joined ? endConnector(joined.cable, joined.end) : undefined;
  const mate = state === 'device' || state === 'joined' ? connectorsMate(conn, otherConn) : undefined;
  const plugs = cable.kind === 'cable' || cable.kind === 'adapter';
  const otherFam = familyOfConnector(endConnector(cable, otherEnd(end)));
  const letter = end === 'from' ? 'A' : 'B';
  const unplug = () => {
    const xy = schematicBridge.endPosition?.(cable.id, end);
    const at = xy ? { x: xy.x + (end === 'from' ? 60 : -60), y: xy.y + 40 } : placementPoint(project);
    update((p) => detachEnd(p, cable.id, end, at));
  };
  return (
    <div className={`cable-end${highlight ? ' hl' : ''}`}>
      <div className="row between">
        <span className="strong small">
          End {letter} <span className="muted">({end === 'from' ? 'source side' : 'destination side'})</span>
        </span>
        {mate && plugs && (
          <span className={`mate ${MATE_CLASS[mate]}`} title={`${connectorName(conn)} into ${connectorName(otherConn)}`}>
            {MATE_TEXT[mate]}
          </span>
        )}
      </div>
      <div className="small">
        {state === 'device' && (
          <>
            Plugged into{' '}
            <button className="link" onClick={() => d && select({ devices: [d.id] })}>
              {d ? `${d.tag}${d.name ? ' ' + d.name : ''}` : '?'}
            </button>{' '}
            · {port?.name ?? e?.portId}
            {port && <span className="muted"> ({connectorName(port.connector)})</span>}
          </>
        )}
        {state === 'joined' && joined && (
          <>
            Plugged into{' '}
            <button className="link" onClick={() => select({ cables: [joined.cable.id], ends: [{ cableId: joined.cable.id, end: joined.end }] })}>
              {joined.cable.kind === 'adapter' ? 'adapter' : 'cable'} {joined.cable.number} end {joined.end === 'from' ? 'A' : 'B'}
            </button>
            <span className="muted"> ({connectorName(otherConn)})</span>
          </>
        )}
        {state === 'loose' && <span className="muted">Not plugged in - lying free on the schematic. Drag it onto a port or another free end.</span>}
        {state === 'none' && <span className="muted">Not drawn on the schematic (stock cable).</span>}
      </div>
      {plugs && (
        <ConnectorEndPicker
          value={conn}
          defaultCategory={otherFam?.family.category ?? (port ? familyOfConnector(port.connector)?.family.category : undefined) ?? 'audio'}
          onChange={(v) => update((p) => setEndConnector(p.cables[cable.id], end, v), { coalesce: `cab:${cable.id}:conn:${end}` })}
        />
      )}
      {(state === 'device' || state === 'joined') && (
        <div className="row">
          {state === 'device' && (
            <button className="small" onClick={unplug} title="Take this plug out of the port and leave it free on the schematic">
              <Unplug size={13} /> Unplug
            </button>
          )}
          {state === 'joined' && (
            <button className="small" onClick={() => update((p) => separateEnds(p, cable.id, end))} title="Pull the two plugs apart">
              <Unplug size={13} /> Separate
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Cable end(s) clicked on the schematic. */
function EndInspector({ project, ends }: { project: Project; ends: EndRef[] }) {
  const { select } = useStore.getState();
  return (
    <div className="insp">
      <div className="insp-title">
        <Plug size={22} />
        <div>
          <div className="strong">{ends.length > 1 ? 'Two plugs pushed together' : 'Cable end'}</div>
          <div className="muted small">Change a connector, or unplug / separate.</div>
        </div>
      </div>
      {ends.map((r) => {
        const c = project.cables[r.cableId];
        if (!c) return null;
        return (
          <section key={`${r.cableId}:${r.end}`}>
            <div className="row between">
              <span className="small">
                {c.kind === 'adapter' ? 'Adapter' : 'Cable'} <b>{c.number}</b>
                {c.label ? ` - ${c.label}` : ''}
                {c.lengthM ? ` · ${c.lengthM} m` : ''}
              </span>
              <button className="small link" onClick={() => select({ cables: [c.id] })}>
                Open {c.kind === 'adapter' ? 'adapter' : 'cable'} →
              </button>
            </div>
            <EndPanel project={project} cable={c} end={r.end} highlight />
          </section>
        );
      })}
      <EndIssues project={project} ends={ends} />
    </div>
  );
}

function EndIssues({ project, ends }: { project: Project; ends: EndRef[] }) {
  const issues = useMemo(() => {
    const seen = new Set<string>();
    const out = [];
    for (const r of ends) {
      const c = project.cables[r.cableId];
      if (!c) continue;
      for (const i of validateCable(project, c)) if (!seen.has(i.id) && (i.id.startsWith('join:') || i.rule === 'connector-mismatch')) (seen.add(i.id), out.push(i));
    }
    return out;
  }, [project, ends]);
  if (!issues.length) return null;
  return (
    <ul className="issue-list">
      {issues.map((i) => (
        <li key={i.id} style={{ borderLeftColor: SEVERITY_COLOR[i.severity] }}>
          {i.message}
          {i.fix && <div className="muted small">Fix: {i.fix}</div>}
        </li>
      ))}
    </ul>
  );
}

function CableInspector({ project, cable, focusEnd }: { project: Project; cable: Cable; focusEnd?: CableEndKey }) {
  const { update, openDialog, duplicateCables, setView, select } = useStore.getState();
  const issues = useMemo(() => validateCable(project, cable), [project, cable]);
  const run = useMemo(() => cableRun(project, cable), [project, cable]);
  const set = (patch: Partial<Cable>, key = Object.keys(patch).join()) =>
    update((p) => {
      Object.assign(p.cables[cable.id], patch, { updatedAt: nowIso() });
    }, { coalesce: `cab:${cable.id}:${key}` });
  const sig = getSignal(cableSignal(project, cable));
  const adapter = cable.kind === 'adapter';
  const kindName = adapter ? 'Adapter' : cable.kind === 'cable' ? getCableType(cable.cableTypeId)?.name ?? 'Cable' : cable.kind === 'direct' ? 'Plugged directly (no cable)' : 'Wireless link';
  const drawn = isCableOnSchematic(project, cable);
  return (
    <div className="insp">
      <div className="insp-title">
        <span className="tag-big" style={{ borderColor: familyColor(sig.family) }}>
          {cable.number || '?'}
        </span>
        <div className="grow">
          <div className="strong">{cable.label || sig.name}</div>
          <div className="muted small">
            {kindName}
            {cable.lengthM ? ` · ${cable.lengthM} m` : ''}
            {jacketHex(cable.color, cable.colorName) && (
              <>
                {' · '}
                <span className="cc-dot" style={{ background: jacketHex(cable.color, cable.colorName) }} /> {cable.colorName ?? 'colour code'}
              </>
            )}
          </div>
        </div>
      </div>
      {issues.length > 0 && (
        <ul className="issue-list">
          {issues.map((i) => (
            <li key={i.id} style={{ borderLeftColor: SEVERITY_COLOR[i.severity] }}>
              {i.message}
              {i.fix && <div className="muted small">Fix: {i.fix}</div>}
            </li>
          ))}
        </ul>
      )}
      {run.segments.length > 1 && (
        <div className="run-box small">
          Part of a run of {run.segments.length} plugged together{run.lengthM ? ` - ${Math.round(run.lengthM * 10) / 10} m in all` : ''}:{' '}
          {run.segments.map((s, i) => (
            <span key={s.cable.id}>
              {i > 0 && ' → '}
              {s.cable.id === cable.id ? (
                <b>{s.cable.number}</b>
              ) : (
                <button className="link" onClick={() => select({ cables: [s.cable.id] })}>
                  {s.cable.number}
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <EndPanel project={project} cable={cable} end="from" highlight={focusEnd === 'from'} />
      <div className="row center">
        <button className="small" onClick={() => update((p) => swapCableEnds(p, cable.id))} title="Swap ends A and B">
          <ArrowLeftRight size={13} /> Swap ends
        </button>
      </div>
      <EndPanel project={project} cable={cable} end="to" highlight={focusEnd === 'to'} />
      <section>
        <div className="form-grid">
          <Field label="Cable ID">
            <TextInput value={cable.number} onCommit={(v) => set({ number: v.trim() })} />
          </Field>
          <Field label="Kind">
            <select value={cable.kind} onChange={(e) => set({ kind: e.target.value as Cable['kind'] })}>
              <option value="cable">Cable</option>
              <option value="adapter">Adapter</option>
              <option value="direct">Plugged directly (no cable)</option>
              <option value="wireless">Wireless</option>
            </select>
          </Field>
          <Field label="Name / label" wide>
            <div className="row">
              <TextInput className="grow" value={cable.label} onCommit={(v) => set({ label: v || undefined })} />
              <button className="small" title="Generate label" onClick={() => set({ label: autoCableLabel(project, cable) })}>
                <Wand2 size={13} /> Auto
              </button>
            </div>
          </Field>
          {cable.kind === 'cable' && (
            <>
              <Field label="Cable type">
                <CableTypeSelect value={cable.cableTypeId} onChange={(v) => set({ cableTypeId: v || undefined })} />
              </Field>
              <Field label="Length (m)">
                <TextInput type="number" value={cable.lengthM} onCommit={(v) => set({ lengthM: num(v) })} />
              </Field>
            </>
          )}
          {(cable.kind === 'cable' || adapter) && (
            <>
              <Field label="Colour code" wide>
                <ColorCodePicker hex={cable.color} name={cable.colorName} onChange={(v) => set({ color: v.hex, colorName: v.name }, 'color')} />
                <div className="muted small">Your own marking (tape, boots, jacket). It is shown on the label and in lists; the line keeps its signal colour.</div>
              </Field>
              <Field label="Make">
                <TextInput value={cable.manufacturer} placeholder="e.g. Hybrid" onCommit={(v) => set({ manufacturer: v || undefined })} />
              </Field>
              <Field label="Model / part">
                <TextInput value={cable.model} onCommit={(v) => set({ model: v || undefined })} />
              </Field>
            </>
          )}
          <Field label="Status">
            <select value={cable.status} onChange={(e) => set({ status: e.target.value as Cable['status'] })}>
              {['active', 'spare', 'faulty', 'planned'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Bundle / loom">
            <select
              value={cable.bundleId ?? ''}
              onChange={(e) => {
                if (e.target.value === '__new') {
                  const name = prompt('Bundle name (e.g. Stage snake loom)');
                  if (!name) return;
                  update((p) => {
                    const id = newId('bdl');
                    p.bundles[id] = { id, name };
                    p.cables[cable.id].bundleId = id;
                  });
                } else set({ bundleId: e.target.value || undefined });
              }}
            >
              <option value="">(none)</option>
              {Object.values(project.bundles).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="__new">+ New bundle…</option>
            </select>
          </Field>
          <Field label="Route / location" wide>
            <TextInput value={cable.location} placeholder="e.g. under carpet, stage left to desk" onCommit={(v) => set({ location: v || undefined })} />
          </Field>
          <Field label="Notes" wide>
            <textarea defaultValue={cable.notes ?? ''} rows={2} onBlur={(e) => e.target.value !== (cable.notes ?? '') && set({ notes: e.target.value || undefined })} />
          </Field>
        </div>
      </section>
      <section className="row wrap">
        {!drawn && (
          <button
            onClick={() => {
              update((p) => placeCableOnSchematic(p, cable.id, placementPoint(project)));
              setView('schematic');
            }}
            title="Draw this cable on the schematic with free ends, ready to plug in"
          >
            <Plug size={14} /> Show on schematic
          </button>
        )}
        <button onClick={() => duplicateCables([cable.id])} title="Make a copy (new ID, ends free)">
          <Copy size={14} /> Duplicate
        </button>
        <button onClick={() => openDialog('photoId', { cableId: cable.id })}>
          <Camera size={14} /> Identify plugs from photo
        </button>
        <button className="danger" onClick={() => useStore.getState().deleteSelection()}>
          <Trash2 size={14} /> Delete {adapter ? 'adapter' : 'cable'}
        </button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ multi

function MultiInspector({ project, devices, cables }: { project: Project; devices: Id[]; cables: Id[] }) {
  const { update } = useStore.getState();
  return (
    <div className="insp">
      <h3>
        {devices.length} devices, {cables.length} cables selected
      </h3>
      {devices.length > 0 && (
        <div className="form-grid">
          <Field label="Move to zone">
            <select
              value=""
              onChange={(e) => {
                let z = e.target.value;
                if (z === '__new') {
                  const name = prompt('New zone name');
                  if (!name) return;
                  update((p) => {
                    z = ensureZone(p, name);
                    for (const id of devices) p.devices[id].zoneId = z;
                  });
                  return;
                }
                update((p) => {
                  for (const id of devices) p.devices[id].zoneId = z || undefined;
                });
              }}
            >
              <option value="">Choose…</option>
              {Object.values(project.zones).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
              <option value="__new">+ New zone…</option>
            </select>
          </Field>
          <Field label="Drawing">
            <select
              value=""
              onChange={(e) => {
                const v = e.target.value;
                update((p) =>
                  devices.forEach((id) => {
                    const d = p.devices[id];
                    const cur = d.display ?? {};
                    if (v === 'panel') d.display = { ...cur, mode: 'panel' };
                    else if (v === 'flip') d.display = { ...cur, flipped: !cur.flipped || undefined };
                    else d.display = { ...cur, mode: 'block', flipped: v === 'block-flipped' || undefined };
                  }),
                );
              }}
            >
              <option value="">Choose…</option>
              <option value="block">Block (inputs left)</option>
              <option value="block-flipped">Block, flipped (inputs right)</option>
              <option value="flip">Flip each one's ports</option>
              <option value="panel">Panel</option>
            </select>
          </Field>
          <Field label="Unused ports">
            <select value="" onChange={(e) => update((p) => devices.forEach((id) => (p.devices[id].display = { ...(p.devices[id].display ?? {}), hideUnused: e.target.value === 'hide' })))}>
              <option value="">Choose…</option>
              <option value="hide">Hide</option>
              <option value="show">Show</option>
            </select>
          </Field>
          <Field label="Panel size">
            <select
              value=""
              title="Size of the panel drawings (devices drawn as Block are left alone)"
              onChange={(e) => {
                const v = e.target.value;
                const fontPx = useStore.getState().portLabelPx;
                const sizes = new Map<Id, number | undefined>();
                for (const id of devices) {
                  const d = project.devices[id];
                  if (d.display?.mode !== 'panel') continue;
                  sizes.set(id, v === 'fit' ? fitDevicePanel(getDevicePorts(project, d), d, project.models[d.modelId], d.display?.face ?? 'front', fontPx) : v === 'reset' ? undefined : Number(v));
                }
                update((p) => sizes.forEach((w, id) => (p.devices[id].display = { ...(p.devices[id].display ?? {}), panelWidth: w })));
              }}
            >
              <option value="">Choose…</option>
              <option value="fit">Fit ports (each device)</option>
              <option value="reset">Normal (100%)</option>
              <option value={String(PANEL_W * 1.5)}>150%</option>
              <option value={String(PANEL_W * 2)}>200%</option>
              <option value={String(PANEL_W * 3)}>300%</option>
            </select>
          </Field>
          <Field label="Status">
            <select value="" onChange={(e) => update((p) => devices.forEach((id) => (p.devices[id].status = e.target.value as DeviceStatus)))}>
              <option value="">Choose…</option>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {cables.length > 0 && (
        <div className="form-grid">
          <Field label="Bundle cables">
            <select
              value=""
              onChange={(e) => {
                const v = e.target.value;
                update((p) => {
                  let id = v;
                  if (v === '__new') {
                    const name = prompt('Bundle name');
                    if (!name) return;
                    id = newId('bdl');
                    p.bundles[id] = { id, name };
                  }
                  for (const c of cables) p.cables[c].bundleId = id || undefined;
                });
              }}
            >
              <option value="">Choose…</option>
              {Object.values(project.bundles).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="__new">+ New bundle…</option>
            </select>
          </Field>
        </div>
      )}
      <p className="muted small">Tip: with several devices selected, Auto-layout arranges just those.</p>
      <button className="danger" onClick={() => useStore.getState().deleteSelection()}>
        <Trash2 size={14} /> Delete selected
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ project

function ProjectInspector({ project }: { project: Project }) {
  const { update, focusDevices, select } = useStore.getState();
  const issues = useMemo(() => validateProject(project), [project]);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  const setMeta = (k: keyof Project['meta'], v: string) => update((p) => void ((p.meta as Record<string, unknown>)[k] = v || undefined), { coalesce: `meta:${k}` });
  return (
    <div className="insp">
      <h3>Project</h3>
      <div className="form-grid">
        <Field label="Name" wide>
          <TextInput value={project.name} onCommit={(v) => v.trim() && update((p) => void (p.name = v.trim()))} />
        </Field>
        <Field label="Venue">
          <TextInput value={project.meta.venue} onCommit={(v) => setMeta('venue', v)} />
        </Field>
        <Field label="Revision">
          <TextInput value={project.meta.revision} onCommit={(v) => setMeta('revision', v)} />
        </Field>
        <Field label="Currency">
          <TextInput value={project.settings.currency} onCommit={(v) => update((p) => void (p.settings.currency = v.toUpperCase().slice(0, 3)))} />
        </Field>
        <Field label="Mains voltage">
          <TextInput type="number" value={project.settings.mainsVoltage} onCommit={(v) => update((p) => void (p.settings.mainsVoltage = num(v) ?? 230))} />
        </Field>
        <Field label="Cable numbering" hint="{FAM} signal letter, {SIG} signal, {ZONE} zone code, {###} counter" wide>
          <TextInput value={project.settings.numbering.cablePattern} onCommit={(v) => update((p) => void (p.settings.numbering.cablePattern = v || '{FAM}-{###}'))} />
        </Field>
        <Field label="Cut allowance %">
          <TextInput type="number" value={project.settings.cutAllowancePct} onCommit={(v) => update((p) => void (p.settings.cutAllowancePct = num(v) ?? 10))} />
        </Field>
      </div>
      <div className="row wrap">
        <button onClick={() => update((p) => applyCableRenumber(p))} title="Renumber every cable in a tidy order">
          Renumber all cables
        </button>
        <button onClick={() => update((p) => Object.values(p.cables).forEach((c) => (c.label = autoCableLabel(p, c))))}>Auto-label all cables</button>
      </div>

      <section>
        <h4>
          Checks:{' '}
          <span style={{ color: SEVERITY_COLOR.error }}>{counts.error} errors</span>, <span style={{ color: SEVERITY_COLOR.warning }}>{counts.warning} warnings</span>, <span className="muted">{counts.info} notes</span>
        </h4>
        <ul className="issue-list compact">
          {issues
            .filter((i) => i.severity !== 'info')
            .slice(0, 40)
            .map((i) => (
              <li
                key={i.id}
                style={{ borderLeftColor: SEVERITY_COLOR[i.severity] }}
                className="clickable"
                onClick={() => (i.cableIds?.length ? select({ cables: i.cableIds }) : i.deviceIds?.length ? focusDevices(i.deviceIds) : undefined)}
              >
                {i.message}
              </li>
            ))}
        </ul>
      </section>

      <section>
        <h4>Zones / locations</h4>
        {Object.values(project.zones).map((z) => (
          <div key={z.id} className="row">
            <input type="color" value={z.color} onChange={(e) => update((p) => void (p.zones[z.id].color = e.target.value), { coalesce: `zone-color:${z.id}` })} />
            <TextInput className="grow" value={z.name} onCommit={(v) => v.trim() && update((p) => void (p.zones[z.id].name = v.trim()))} />
            <TextInput className="w60" value={z.code} placeholder="code" onCommit={(v) => update((p) => void (p.zones[z.id].code = v.toUpperCase() || undefined))} />
            <button
              className="icon"
              title="Delete zone (devices stay)"
              onClick={() =>
                update((p) => {
                  for (const d of Object.values(p.devices)) if (d.zoneId === z.id) d.zoneId = undefined;
                  for (const r of Object.values(p.racks)) if (r.zoneId === z.id) r.zoneId = undefined;
                  delete p.zones[z.id];
                })
              }
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        <button
          className="small"
          onClick={() => {
            const name = prompt('Zone / location name (e.g. Kids church, Overflow hall)');
            if (name) update((p) => void ensureZone(p, name));
          }}
        >
          + Add zone
        </button>
        <p className="muted small">Default colours: {ZONE_COLORS.length} preset colours are used for new zones.</p>
      </section>
    </div>
  );
}
