/**
 * Executes the design assistant's tool calls against the live project store,
 * so every AI edit is immediate, visible and undoable (Ctrl+Z).
 */
import {
  ASSISTANT_TOOLS, adviseDesign, applyCableRenumber, bomReport, cableSchedule, connectPorts, cutList, deviceDetail, ensureZone, getDevicePorts, getSignal,
  inventoryReport, newId, normalizeDeviceSpec, powerTable, resolveDevice, resolvePort, searchModels, slugify, tableToTsv, validateCable, validateProject,
  type CableKind, type DeviceModel, type DeviceStatus, type Project,
} from '@signalforge/core';
import { useStore } from '../store';
import { jacketHex } from './colors';
import { autoLayout } from './layout';

type Input = Record<string, unknown>;
export interface ToolOutcome {
  content: string;
  isError?: boolean;
}

const S = (v: unknown) => (typeof v === 'string' ? v : v == null ? undefined : String(v));
const N = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(+v) ? +v : undefined);

/** Inputs stream eagerly, so check them against the declared schema before acting. */
function validate(name: string, input: unknown): string | null {
  const def = ASSISTANT_TOOLS.find((t) => t.name === name);
  if (!def) return `Unknown tool "${name}".`;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Tool input must be a JSON object.';
  const schema = def.input_schema as { required?: string[]; properties?: Record<string, { type?: string }> };
  for (const r of schema.required ?? []) if ((input as Input)[r] == null || (input as Input)[r] === '') return `Missing required field "${r}".`;
  for (const [k, v] of Object.entries(input as Input)) {
    const t = schema.properties?.[k]?.type;
    if (v == null || !t) continue;
    if (t === 'string' && typeof v !== 'string') return `Field "${k}" must be a string.`;
    if ((t === 'integer' || t === 'number') && N(v) == null) return `Field "${k}" must be a number.`;
    if (t === 'object' && (typeof v !== 'object' || Array.isArray(v))) return `Field "${k}" must be an object.`;
  }
  return null;
}

const st = () => useStore.getState();
const proj = () => st().project as Project;

function needDevice(ref: unknown) {
  const d = resolveDevice(proj(), String(ref ?? ''));
  if (!d) throw new Error(`No device matches "${ref}". Devices: ${Object.values(proj().devices).map((x) => x.tag).join(', ') || '(none)'}`);
  return d;
}

function needPort(deviceId: string, ref: unknown) {
  const p = resolvePort(proj(), deviceId, String(ref ?? ''));
  if (!p) {
    const d = proj().devices[deviceId];
    const ports = getDevicePorts(proj(), d);
    const pending = proj().models[d.modelId]?.research?.status === 'pending';
    throw new Error(pending ? `${d.tag} is still being researched; its ports are not known yet. Try again later or ask the user.` : `${d.tag} has no port "${ref}". Ports: ${ports.map((x) => `${x.id} (${x.name}, ${x.direction}, ${getSignal(x.signal).short})`).join('; ')}`);
  }
  return p;
}

function zoneId(name: unknown): string | undefined {
  const n = S(name)?.trim();
  if (!n) return undefined;
  let id: string | undefined;
  st().update((p) => void (id = ensureZone(p, n)));
  return id;
}

function findCable(ref: unknown) {
  const r = String(ref ?? '').trim().toLowerCase();
  const c = Object.values(proj().cables).find((x) => x.id === ref || x.number.toLowerCase() === r);
  if (!c) throw new Error(`No cable "${ref}".`);
  return c;
}

function estimateSizes(p: Project) {
  const sizes: Record<string, { w: number; h: number }> = {};
  for (const d of Object.values(p.devices)) {
    const ports = getDevicePorts(p, d);
    const rows = Math.max(ports.filter((x) => x.direction === 'in').length, ports.filter((x) => x.direction !== 'in').length);
    sizes[d.id] = { w: 250, h: 70 + rows * 19 };
  }
  return sizes;
}

const tools: Record<string, (i: Input) => Promise<string> | string> = {
  search_library(i) {
    const s = st();
    const all = [...Object.values(proj().models), ...s.library.user, ...s.library.builtin].filter((m, k, a) => a.findIndex((x) => x.id === m.id) === k && m.research?.status !== 'pending');
    const hits = searchModels(all, S(i.query) ?? '', 15);
    return hits.length ? hits.map((m) => `${m.id} | ${m.manufacturer} ${m.model} | ${m.category} | ${m.ports.length} ports | ${m.origin}`).join('\n') : 'No matches. add_device will research it online.';
  },

  async add_device(i) {
    const s = st();
    const zone = zoneId(i.zone);
    const quantity = Math.max(1, Math.min(50, Math.round(N(i.quantity) ?? 1)));
    const serials = S(i.serial_number) ? [S(i.serial_number)!] : undefined;
    let ids: string[];
    const libId = S(i.library_model_id);
    const libModel = libId ? [...Object.values(proj().models), ...s.library.user, ...s.library.builtin].find((m) => m.id === libId) : undefined;
    if (libModel) ids = s.addModel(libModel, { quantity, zoneId: zone, serials, name: S(i.name), notes: S(i.notes) });
    else ids = await s.addByQuery({ query: `${S(i.manufacturer) ?? ''} ${S(i.model) ?? ''}`.trim(), quantity, zoneId: zone, serials, name: S(i.name), notes: S(i.notes), category: S(i.category) });
    const p = proj();
    return ids
      .map((id) => {
        const d = p.devices[id];
        const m = p.models[d.modelId];
        return m.research?.status === 'pending' ? `${d.tag}: added; researching ${m.model} in the background (ports not known yet).` : `${d.tag}: ${m.manufacturer} ${m.model} added with ${getDevicePorts(p, d).length} ports.`;
      })
      .join('\n');
  },

  add_custom_device(i) {
    const spec = i.spec as Input;
    if (!spec || typeof spec !== 'object' || !Array.isArray(spec.ports)) throw new Error('spec with a ports array is required.');
    const model: DeviceModel = normalizeDeviceSpec(spec, { origin: 'custom', id: `custom_${slugify(`${spec.manufacturer ?? 'generic'}-${spec.model ?? 'device'}`)}` });
    const ids = st().addModel(model, { quantity: Math.max(1, Math.round(N(i.quantity) ?? 1)), zoneId: zoneId(i.zone), serials: S(i.serial_number) ? [S(i.serial_number)!] : undefined, name: S(i.name) });
    const p = proj();
    return ids.map((id) => `${p.devices[id].tag}: ${model.manufacturer} ${model.model} with ports ${model.ports.map((x) => `${x.id} (${x.direction})`).join(', ')}`).join('\n');
  },

  get_device(i) {
    return deviceDetail(proj(), needDevice(i.device).id);
  },

  update_device(i) {
    const d = needDevice(i.device);
    const labels: Record<string, string> = {};
    if (i.port_labels && typeof i.port_labels === 'object') for (const [k, v] of Object.entries(i.port_labels as Input)) labels[needPort(d.id, k).id] = String(v);
    const zone = i.zone != null ? zoneId(i.zone) : undefined;
    st().update((p) => {
      const x = p.devices[d.id];
      if (i.name != null) x.name = S(i.name) || undefined;
      if (i.serial_number != null) x.serialNumber = S(i.serial_number) || undefined;
      if (i.asset_tag != null) x.assetTag = S(i.asset_tag) || undefined;
      if (i.notes != null) x.notes = S(i.notes) || undefined;
      if (i.status != null) x.status = S(i.status) as DeviceStatus;
      if (zone) x.zoneId = zone;
      if (Object.keys(labels).length) x.portLabels = { ...(x.portLabels ?? {}), ...labels };
    });
    return `Updated ${d.tag}.`;
  },

  remove_device(i) {
    const d = needDevice(i.device);
    st().select({ devices: [d.id] });
    st().deleteSelection();
    return `Removed ${d.tag} and its cables.`;
  },

  connect(i) {
    const a = needDevice(i.from_device);
    const b = needDevice(i.to_device);
    const pa = needPort(a.id, i.from_port);
    const pb = needPort(b.id, i.to_port);
    let cableId = '';
    const color = S(i.color);
    st().update((p) => {
      const c = connectPorts(p, {
        from: { deviceId: a.id, portId: pa.id },
        to: { deviceId: b.id, portId: pb.id },
        kind: S(i.kind) as CableKind | undefined,
        cableTypeId: S(i.cable_type),
        lengthM: N(i.length_m),
        color: color ? jacketHex(color, color) : undefined,
        colorName: color && !color.startsWith('#') ? color : undefined,
        label: S(i.label),
        fromConnector: S(i.from_connector),
        toConnector: S(i.to_connector),
        notes: S(i.notes),
      });
      cableId = c.id;
    });
    const p = proj();
    const c = p.cables[cableId];
    const problems = validateCable(p, c).filter((x) => x.severity !== 'info');
    return `Cable ${c.number}: ${p.devices[c.from!.deviceId].tag} ${pa.name} -> ${p.devices[c.to!.deviceId].tag} ${pb.name} (${c.kind}${c.cableTypeId ? ', ' + c.cableTypeId : ''}).${problems.length ? ' Problems: ' + problems.map((x) => `[${x.severity}] ${x.message}${x.fix ? ' Fix: ' + x.fix : ''}`).join(' ') : ' No problems.'}`;
  },

  update_cable(i) {
    const c = findCable(i.cable);
    st().update((p) => {
      const x = p.cables[c.id];
      if (i.label != null) x.label = S(i.label) || undefined;
      if (i.length_m != null) x.lengthM = N(i.length_m);
      if (i.color != null) {
        const col = S(i.color)!;
        x.color = jacketHex(col, col);
        x.colorName = col.startsWith('#') ? undefined : col;
      }
      if (i.notes != null) x.notes = S(i.notes) || undefined;
      if (i.cable_type != null) x.cableTypeId = S(i.cable_type);
      if (i.status != null) x.status = S(i.status) as typeof x.status;
      if (i.from_connector != null && x.from) x.from = { ...x.from, connector: S(i.from_connector) };
      if (i.to_connector != null && x.to) x.to = { ...x.to, connector: S(i.to_connector) };
    });
    const p = proj();
    const problems = validateCable(p, p.cables[c.id]).filter((x) => x.severity !== 'info');
    return `Updated ${c.number}.${problems.length ? ' Problems: ' + problems.map((x) => x.message).join(' ') : ''}`;
  },

  disconnect(i) {
    const c = findCable(i.cable);
    st().update((p) => void delete p.cables[c.id]);
    return `Removed cable ${c.number}.`;
  },

  create_zone(i) {
    const id = zoneId(i.name)!;
    st().update((p) => {
      if (S(i.code)) p.zones[id].code = S(i.code)!.toUpperCase();
      if (S(i.color)) p.zones[id].color = S(i.color)!;
    });
    return `Zone "${proj().zones[id].name}" ready.`;
  },

  create_rack(i) {
    const zone = zoneId(i.zone);
    const id = newId('rack');
    st().update((p) => void (p.racks[id] = { id, name: S(i.name)!, units: Math.max(1, Math.round(N(i.units) ?? 12)), zoneId: zone, depthMm: 600, kind: 'floor' }));
    return `Rack "${S(i.name)}" created (${proj().racks[id].units}U).`;
  },

  place_in_rack(i) {
    const d = needDevice(i.device);
    const r = String(i.rack ?? '').toLowerCase();
    const rack = Object.values(proj().racks).find((x) => x.id === i.rack || x.name.toLowerCase() === r) ?? Object.values(proj().racks).find((x) => x.name.toLowerCase().includes(r));
    if (!rack) throw new Error(`No rack "${i.rack}". Racks: ${Object.values(proj().racks).map((x) => x.name).join(', ') || '(none - create_rack first)'}`);
    const u = Math.max(1, Math.round(N(i.u) ?? 1));
    st().update((p) => void (p.devices[d.id].rack = { rackId: rack.id, u, face: S(i.face) === 'rear' ? 'rear' : 'front' }));
    const clash = validateProject(proj()).filter((x) => x.rule.startsWith('rack') && x.deviceIds?.includes(d.id));
    return `${d.tag} placed in ${rack.name} at U${u}.${clash.length ? ' Problems: ' + clash.map((x) => x.message).join(' ') : ''}`;
  },

  get_issues(i) {
    const sev = S(i.severity) ?? 'all';
    const issues = validateProject(proj()).filter((x) => sev === 'all' || x.severity === sev);
    return issues.length ? issues.slice(0, 80).map((x) => `[${x.severity}] ${x.message}${x.fix ? ' Fix: ' + x.fix : ''}`).join('\n') + (issues.length > 80 ? `\n…${issues.length - 80} more` : '') : 'No problems found.';
  },

  get_suggestions() {
    const s = adviseDesign(proj());
    return s.length ? s.map((x) => `[${x.impact}] ${x.title}: ${x.detail}`).join('\n') : 'No suggestions.';
  },

  get_reports(i) {
    const p = proj();
    const r = S(i.report);
    const t = r === 'bom' ? bomReport(p) : r === 'cables' ? cableSchedule(p) : r === 'cutlist' ? cutList(p) : r === 'power' ? powerTable(p) : inventoryReport(p);
    const text = `${t.title}${t.subtitle ? ' - ' + t.subtitle : ''}\n${tableToTsv(t)}`;
    return text.length > 20000 ? text.slice(0, 20000) + '\n…(truncated)' : text;
  },

  async auto_layout() {
    const p = proj();
    const pos = await autoLayout(p, estimateSizes(p), { byZone: true, includePower: false });
    st().update((x) => {
      for (const [id, xy] of Object.entries(pos)) if (x.devices[id]) x.devices[id].position = xy;
    });
    return 'Schematic re-arranged.';
  },

  renumber_cables() {
    st().update((p) => applyCableRenumber(p));
    return 'All cables renumbered.';
  },
};

export async function runTool(name: string, input: unknown): Promise<ToolOutcome> {
  const err = validate(name, input);
  if (err) return { content: err, isError: true };
  try {
    return { content: await tools[name](input as Input) };
  } catch (e) {
    return { content: (e as Error).message, isError: true };
  }
}

export function describeTool(name: string, input: Input): string {
  switch (name) {
    case 'add_device':
      return `Adding ${input.quantity && Number(input.quantity) > 1 ? input.quantity + ' × ' : ''}${input.manufacturer ?? ''} ${input.model ?? ''}`;
    case 'add_custom_device':
      return `Adding custom ${(input.spec as Input)?.model ?? 'device'}`;
    case 'connect':
      return `Connecting ${input.from_device}:${input.from_port} → ${input.to_device}:${input.to_port}`;
    case 'get_device':
      return `Reading ${input.device}`;
    case 'update_device':
      return `Updating ${input.device}`;
    case 'update_cable':
      return `Updating cable ${input.cable}`;
    case 'disconnect':
      return `Removing cable ${input.cable}`;
    case 'remove_device':
      return `Removing ${input.device}`;
    case 'search_library':
      return `Searching library: ${input.query}`;
    default:
      return name.replace(/_/g, ' ');
  }
}
