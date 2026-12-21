/**
 * Project operations ("commands"). They mutate the project passed in, so they work
 * on plain objects and on immer drafts alike. The UI, the AI assistant and future
 * importers all go through these, which keeps numbering/validation consistent.
 */
import type { Cable, CableEnd, CableKind, DeviceInstance, DeviceModel, Id, Project } from '../model/types';
import { connectorsMate, defaultMate, getConnector } from '../catalog/connectors';
import { suggestCableType } from '../catalog/cableTypes';
import { getSignal } from '../catalog/signals';
import { getCategory } from '../catalog/categories';
import { ZONE_COLORS, getDevicePorts, getPort, newId, nowIso } from './project';
import { nextCableNumber, nextDeviceTag, planCableRenumber } from './numbering';
import { clearJoins } from './cableEnds';

export function ensureModel(p: Project, model: DeviceModel): DeviceModel {
  if (!p.models[model.id]) p.models[model.id] = structuredClone(model);
  return p.models[model.id];
}

export interface AddDeviceOptions {
  name?: string;
  serialNumber?: string;
  zoneId?: Id;
  position?: { x: number; y: number };
  status?: DeviceInstance['status'];
  notes?: string;
  accessoryOf?: Id;
}

export function addDevice(p: Project, modelId: Id, opts: AddDeviceOptions = {}): DeviceInstance {
  const m = p.models[modelId];
  if (!m) throw new Error(`Model ${modelId} is not in the project`);
  const t = nowIso();
  const d: DeviceInstance = {
    id: newId('dev'),
    modelId,
    tag: nextDeviceTag(p, m.category, opts.zoneId),
    name: opts.name || undefined,
    serialNumber: opts.serialNumber || undefined,
    zoneId: opts.zoneId,
    position: opts.position ?? freePosition(p),
    status: opts.status ?? 'active',
    notes: opts.notes || undefined,
    accessoryOf: opts.accessoryOf,
    createdAt: t,
    updatedAt: t,
  };
  p.devices[d.id] = d;
  return d;
}

/** A position to the right of / below existing devices so new devices don't stack. */
export function freePosition(p: Project): { x: number; y: number } {
  const ds = Object.values(p.devices);
  if (!ds.length) return { x: 80, y: 80 };
  const maxY = Math.max(...ds.map((d) => d.position.y));
  const rowItems = ds.filter((d) => d.position.y > maxY - 200);
  const maxX = Math.max(...rowItems.map((d) => d.position.x));
  if (maxX > 2400) return { x: 80, y: maxY + 420 };
  return { x: maxX + 340, y: rowItems.find((d) => d.position.x === maxX)?.position.y ?? maxY };
}

export interface ConnectOptions {
  from: { deviceId: Id; portId: Id };
  to: { deviceId: Id; portId: Id };
  kind?: CableKind;
  cableTypeId?: string;
  lengthM?: number;
  color?: string;
  colorName?: string;
  label?: string;
  fromConnector?: string;
  toConnector?: string;
  notes?: string;
  number?: string;
}

/** Create a cable between two ports. Orients output -> input and fills sensible defaults. */
/**
 * A combo (XLR + 1/4") socket takes whichever plug suits the other end, so an XLR
 * output into a combo input gets a plain XLR cable, and a jack output a jack cable.
 */
function comboMate(own: string | undefined, other: string | undefined, signal?: string): string | undefined {
  if (own !== 'combo-xlr-jack' || !other) return undefined;
  if (other.startsWith('xlr3')) return 'xlr3-m';
  if (other.startsWith('jack-6.35')) return signal === 'audio-instrument' ? 'jack-6.35-ts-m' : 'jack-6.35-trs-m';
  return undefined;
}

export function connectPorts(p: Project, o: ConnectOptions): Cable {
  let { from, to } = o;
  let fromConn = o.fromConnector, toConn = o.toConnector;
  const fp = getPort(p, from.deviceId, from.portId);
  const tp = getPort(p, to.deviceId, to.portId);
  if (!fp) throw new Error(`Port "${from.portId}" not found on ${p.devices[from.deviceId]?.tag ?? from.deviceId}`);
  if (!tp) throw new Error(`Port "${to.portId}" not found on ${p.devices[to.deviceId]?.tag ?? to.deviceId}`);
  if ((fp.direction === 'in' && tp.direction !== 'in') || (fp.direction === 'io' && tp.direction === 'out')) {
    [from, to] = [to, from];
    [fromConn, toConn] = [toConn, fromConn];
  }
  const a = getPort(p, from.deviceId, from.portId)!;
  const b = getPort(p, to.deviceId, to.portId)!;
  const signal = a.direction === 'out' ? a.signal : b.direction === 'out' ? b.signal : a.signal;
  const wireless = a.connector === 'wireless' || b.connector === 'wireless';
  const mates = connectorsMate(a.connector, b.connector);
  // A port "is a plug body" when it is a captive lead, mains plug pins, or sits on an adapter/dongle:
  // then it plugs straight into the other port and no separate cable exists.
  const isAdapter = (devId: Id) => getCategory(p.models[p.devices[devId]?.modelId]?.category).role === 'adapter';
  const plugBody = (port: typeof a) => !!port.captive || (getConnector(port.connector)?.group === 'power-mains' && getConnector(port.connector)?.gender === 'male');
  const direct = mates === 'ok' && (plugBody(a) || plugBody(b) || isAdapter(from.deviceId) || isAdapter(to.deviceId));
  const kind: CableKind = o.kind ?? (wireless ? 'wireless' : direct ? 'direct' : 'cable');
  const t = nowIso();
  const fromEnd: CableEnd = { ...from };
  const toEnd: CableEnd = { ...to };
  if (kind === 'cable') {
    fromEnd.connector = fromConn || comboMate(a.connector, b.connector, signal) || defaultMate(a.connector, signal);
    toEnd.connector = toConn || comboMate(b.connector, a.connector, signal) || defaultMate(b.connector, signal);
  }
  const cable: Cable = {
    id: newId('cbl'),
    number: '',
    label: o.label || undefined,
    kind,
    from: fromEnd,
    to: toEnd,
    cableTypeId: kind === 'cable' ? o.cableTypeId ?? suggestCableType(signal, fromEnd.connector, toEnd.connector) : kind === 'direct' ? 'adapter' : undefined,
    lengthM: o.lengthM,
    color: o.color,
    colorName: o.colorName,
    notes: o.notes,
    status: 'active',
    createdAt: t,
    updatedAt: t,
  };
  cable.number = o.number || nextCableNumber(p, cable);
  p.cables[cable.id] = cable;
  return cable;
}

export function removeCable(p: Project, cableId: Id) {
  clearJoins(p, cableId);
  delete p.cables[cableId];
}

export function removeDevice(p: Project, deviceId: Id) {
  for (const c of Object.values(p.cables)) {
    if (c.from?.deviceId === deviceId || c.to?.deviceId === deviceId) removeCable(p, c.id);
  }
  for (const d of Object.values(p.devices)) if (d.accessoryOf === deviceId) d.accessoryOf = undefined;
  const modelId = p.devices[deviceId]?.modelId;
  delete p.devices[deviceId];
  // Garbage-collect models no longer referenced (keep the project file small)
  if (modelId && !Object.values(p.devices).some((d) => d.modelId === modelId || d.modules?.some((m) => m.modelId === modelId))) delete p.models[modelId];
}

export function applyCableRenumber(p: Project) {
  const plan = planCableRenumber(p);
  for (const [id, num] of Object.entries(plan)) if (p.cables[id]) p.cables[id].number = num;
}

export function ensureZone(p: Project, name: string): Id {
  const existing = Object.values(p.zones).find((z) => z.name.toLowerCase() === name.trim().toLowerCase() || z.code?.toLowerCase() === name.trim().toLowerCase());
  if (existing) return existing.id;
  const id = newId('zone');
  p.zones[id] = { id, name: name.trim(), color: ZONE_COLORS[Object.keys(p.zones).length % ZONE_COLORS.length], code: name.trim().replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() };
  return id;
}

/** Create (and wire) the external power supply that belongs to a device. */
export function addPsuForDevice(p: Project, deviceId: Id): DeviceInstance | undefined {
  const d = p.devices[deviceId];
  const m = d ? p.models[d.modelId] : undefined;
  const psu = m?.externalPsu;
  if (!d || !m || !psu) return undefined;
  const modelId = `psu_${m.id}`;
  if (!p.models[modelId]) {
    const v = psu.outputVoltage, a = psu.outputCurrent;
    const outConn = psu.outputConnector ?? 'dc-5.5x2.1-plug';
    const isUsb = outConn.startsWith('usb');
    p.models[modelId] = {
      id: modelId,
      manufacturer: m.manufacturer,
      model: `Power supply for ${m.model}${v ? ` (${v} V${a ? ' ' + a + ' A' : ''})` : ''}`,
      category: 'power-supply',
      origin: 'custom',
      description: psu.notes,
      power: { source: 'ac', typicalWatts: 1, outputCapacityW: v && a ? +(v * a).toFixed(1) : undefined },
      ports: [
        { id: 'mains', name: psu.detachableMainsLead ? 'Mains inlet' : 'Mains plug', direction: 'in', signal: 'ac-mains', connector: psu.inputConnector ?? 'sans164-5-plug', layout: { face: 'rear', x: 0.5, y: 0.5 }, power: { kind: 'ac', voltage: p.settings.mainsVoltage } },
        { id: 'dc-out', name: isUsb ? 'USB out' : 'DC lead', direction: 'out', signal: isUsb ? 'usb-power' : 'dc-power', connector: outConn, captive: !isUsb && getConnector(outConn)?.gender === 'male', layout: { face: 'front', x: 0.5, y: 0.5 }, power: { kind: isUsb ? 'usb' : 'dc', voltage: v, current: a, polarity: psu.polarity } },
      ],
      updatedAt: nowIso(),
    };
  }
  const inst = addDevice(p, modelId, { zoneId: d.zoneId, accessoryOf: d.id, position: { x: d.position.x - 260, y: d.position.y + 40 }, name: `PSU for ${d.tag}` });
  // Wire DC lead to the device's DC input if there is one
  const dcIn = getDevicePorts(p, d).find((x) => x.direction === 'in' && (x.signal === 'dc-power' || x.signal === 'usb-power'));
  if (dcIn) {
    try { connectPorts(p, { from: { deviceId: inst.id, portId: 'dc-out' }, to: { deviceId: d.id, portId: dcIn.id } }); } catch { /* ignore */ }
  }
  return inst;
}

/** Library search across any list of models. */
export function searchModels(models: DeviceModel[], query: string, limit = 30): DeviceModel[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return models.slice(0, limit);
  const scored = models.map((m) => {
    const hay = `${m.manufacturer} ${m.model} ${m.name ?? ''} ${m.sku ?? ''} ${m.category} ${(m.tags ?? []).join(' ')} ${m.description ?? ''}`.toLowerCase();
    const compact = hay.replace(/[^a-z0-9]/g, '');
    let score = 0;
    for (const t of terms) {
      if (hay.includes(t)) score += 2;
      else if (compact.includes(t.replace(/[^a-z0-9]/g, ''))) score += 1;
      else return { m, score: -1 };
    }
    if (m.origin !== 'builtin') score += 1;
    return { m, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.m);
}

/** Port resolution by id / exact name / fuzzy name - used by the AI tools and importers. */
export function resolvePort(p: Project, deviceId: Id, ref: string) {
  const d = p.devices[deviceId];
  if (!d) return undefined;
  const ports = getDevicePorts(p, d);
  const r = ref.trim().toLowerCase();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    ports.find((x) => x.id.toLowerCase() === r) ??
    ports.find((x) => x.name.toLowerCase() === r) ??
    ports.find((x) => (d.portLabels?.[x.id] ?? '').toLowerCase() === r) ??
    ports.find((x) => norm(x.name) === norm(ref)) ??
    ports.find((x) => norm(x.name).includes(norm(ref)) || norm(ref).includes(norm(x.name)))
  );
}

export function resolveDevice(p: Project, ref: string): DeviceInstance | undefined {
  const r = ref.trim().toLowerCase();
  const ds = Object.values(p.devices);
  return (
    ds.find((d) => d.id === ref) ??
    ds.find((d) => d.tag.toLowerCase() === r) ??
    ds.find((d) => (d.name ?? '').toLowerCase() === r) ??
    ds.find((d) => (d.name ?? '').toLowerCase().includes(r) || `${p.models[d.modelId]?.manufacturer} ${p.models[d.modelId]?.model}`.toLowerCase().includes(r))
  );
}

export function isPowerPort(signal: string) {
  return getSignal(signal).family === 'power';
}
