import type {
  Cable, CableEnd, CableEndKey, DeviceInstance, DeviceModel, Id, Project, ProjectSettings, ResolvedPort, SignalFamily, SignalTypeId, Zone,
} from '../model/types';
import { getSignal } from '../catalog/signals';
import { getCategory } from '../catalog/categories';
import { getCableType } from '../catalog/cableTypes';
import { getConnector } from '../catalog/connectors';

export const SCHEMA_VERSION = 1;

export function newId(prefix = 'id'): Id {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  const raw = g.crypto?.randomUUID ? g.crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${raw.slice(0, 12)}`;
}

export const nowIso = () => new Date().toISOString();

export const DEFAULT_SETTINGS: ProjectSettings = {
  region: 'ZA',
  currency: 'ZAR',
  units: 'metric',
  mainsVoltage: 230,
  mainsHz: 50,
  numbering: { cablePattern: '{FAM}-{###}', devicePattern: '{CAT}-{##}', startAt: 1 },
  cutAllowancePct: 10,
};

export const ZONE_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444', '#84cc16', '#06b6d4', '#f97316'];

export function createProject(name: string, opts: { venue?: string; author?: string; withDefaultZones?: boolean } = {}): Project {
  const t = nowIso();
  const p: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: newId('prj'),
    name,
    meta: { venue: opts.venue, author: opts.author, revision: 'A', createdAt: t, updatedAt: t },
    settings: structuredClone(DEFAULT_SETTINGS),
    models: {},
    devices: {},
    cables: {},
    zones: {},
    racks: {},
    bundles: {},
    revisions: [{ at: t, summary: 'Project created' }],
  };
  if (opts.withDefaultZones !== false) {
    const zones: Omit<Zone, 'id' | 'color'>[] = [
      { name: 'Stage / Platform', code: 'STG', kind: 'stage' },
      { name: 'Sound desk (FOH)', code: 'FOH', kind: 'booth' },
      { name: 'Auditorium', code: 'AUD', kind: 'room' },
    ];
    zones.forEach((z, i) => {
      const id = newId('zone');
      p.zones[id] = { ...z, id, color: ZONE_COLORS[i % ZONE_COLORS.length] };
    });
  }
  return p;
}

/** Bring older/partial project JSON up to the current schema. */
export function migrateProject(raw: unknown): Project {
  const p = raw as Partial<Project> & Record<string, unknown>;
  if (!p || typeof p !== 'object' || !p.id) throw new Error('Not a SignalForge project file');
  const t = nowIso();
  const out: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: p.id,
    name: p.name ?? 'Untitled project',
    meta: { createdAt: t, updatedAt: t, ...(p.meta ?? {}) },
    settings: { ...structuredClone(DEFAULT_SETTINGS), ...(p.settings ?? {}), numbering: { ...DEFAULT_SETTINGS.numbering, ...(p.settings?.numbering ?? {}) } },
    models: p.models ?? {},
    devices: p.devices ?? {},
    cables: p.cables ?? {},
    zones: p.zones ?? {},
    racks: p.racks ?? {},
    bundles: p.bundles ?? {},
    revisions: p.revisions ?? [],
    extensions: p.extensions,
  };
  for (const d of Object.values(out.devices)) {
    d.status ??= 'active';
    d.position ??= { x: 0, y: 0 };
  }
  for (const c of Object.values(out.cables)) {
    c.status ??= 'active';
    c.kind ??= 'cable';
  }
  return out;
}

// ------------------------------------------------------------------ lookups

export function getModel(project: Project, device: DeviceInstance | undefined): DeviceModel | undefined {
  return device ? project.models[device.modelId] : undefined;
}

/** All ports of a device instance, including ports contributed by installed modules/cards. */
export function getDevicePorts(project: Project, device: DeviceInstance): ResolvedPort[] {
  const model = project.models[device.modelId];
  const ports: ResolvedPort[] = model ? model.ports.map((p) => ({ ...p })) : [];
  for (const mod of device.modules ?? []) {
    const mm = project.models[mod.modelId];
    if (!mm) continue;
    const label = `${mod.slot ? mod.slot + ': ' : ''}${mm.manufacturer} ${mm.model}`.trim();
    for (const p of mm.ports) {
      if (p.signal === 'pcie') continue; // the card edge itself
      ports.push({ ...p, id: `${mod.id}:${p.id}`, group: p.group ? `${label} - ${p.group}` : label, moduleId: mod.id });
    }
  }
  return ports;
}

export function getPort(project: Project, deviceId: Id, portId: Id): ResolvedPort | undefined {
  const d = project.devices[deviceId];
  if (!d) return undefined;
  return getDevicePorts(project, d).find((p) => p.id === portId);
}

export const portKey = (deviceId: Id, portId: Id) => `${deviceId}|${portId}`;

/** Map "deviceId|portId" -> cables attached to that port. */
export function buildConnectionIndex(project: Project): Map<string, Cable[]> {
  const idx = new Map<string, Cable[]>();
  for (const c of Object.values(project.cables)) {
    for (const end of [c.from, c.to]) {
      if (!end) continue;
      const k = portKey(end.deviceId, end.portId);
      const arr = idx.get(k);
      if (arr) arr.push(c);
      else idx.set(k, [c]);
    }
  }
  return idx;
}

// ------------------------------------------------------------------ cable ends & runs

export const otherEnd = (e: CableEndKey): CableEndKey => (e === 'from' ? 'to' : 'from');

/** The connector on one end of a cable (whether or not that end is plugged in). */
export function endConnector(cable: Cable, end: CableEndKey): string | undefined {
  return cable[end]?.connector ?? (end === 'from' ? cable.stockEnds?.a : cable.stockEnds?.b);
}

/** Set the connector on one end of a cable. */
export function setEndConnector(cable: Cable, end: CableEndKey, connector: string | undefined) {
  const e = cable[end];
  if (e) e.connector = connector || undefined;
  const key = end === 'from' ? 'a' : 'b';
  if (e) {
    if (cable.stockEnds) delete cable.stockEnds[key];
  } else {
    cable.stockEnds = { ...(cable.stockEnds ?? {}), [key]: connector || undefined };
  }
  if (cable.stockEnds && !cable.stockEnds.a && !cable.stockEnds.b) delete cable.stockEnds;
}

/** The cable end that this end is plugged into (cable-to-cable / adapter joins), if both sides agree it still exists. */
export function joinedEnd(project: Project, cable: Cable, end: CableEndKey): { cable: Cable; end: CableEndKey } | undefined {
  const j = cable.loose?.[end]?.joined;
  const other = j ? project.cables[j.cableId] : undefined;
  if (!j || !other || other.id === cable.id && j.end === end) return undefined;
  return { cable: other, end: j.end };
}

/** What an end is doing: plugged into a device, plugged into another cable, lying loose on the schematic, or not drawn at all. */
export function endState(project: Project, cable: Cable, end: CableEndKey): 'device' | 'joined' | 'loose' | 'none' {
  if (cable[end]) return 'device';
  if (joinedEnd(project, cable, end)) return 'joined';
  return cable.loose?.[end] ? 'loose' : 'none';
}

/** Is the cable drawn on the schematic? Every end must be on a device port or placed on the canvas. */
export function isCableOnSchematic(project: Project, cable: Cable): boolean {
  return (['from', 'to'] as const).every((e) => (cable[e] ? !!project.devices[cable[e]!.deviceId] : !!cable.loose?.[e]));
}

export interface RunSegment {
  cable: Cable;
  /** The end of this cable nearer the start of the run. */
  enter: CableEndKey;
  exit: CableEndKey;
}

export interface CableRun {
  /** The cables and adapters joined end to end, in order. A lone cable is a run of one. */
  segments: RunSegment[];
  /** Device port at the start / end of the run (when plugged in). */
  start?: CableEnd;
  end?: CableEnd;
  /** Total length of the cables in the run (metres), when any are known. */
  lengthM?: number;
  /** The run loops back on itself. */
  closed: boolean;
}

/**
 * Follow joins from a cable in both directions: 4 x 10 m XLR cables plugged into
 * each other between two devices are one run from the first device to the second.
 */
export function cableRun(project: Project, cableOrId: Cable | string): CableRun {
  const first = typeof cableOrId === 'string' ? project.cables[cableOrId] : cableOrId;
  if (!first) return { segments: [], closed: false };
  const seen = new Set<string>([first.id]);
  let closed = false;
  // Walk backwards from the 'from' end.
  const before: RunSegment[] = [];
  let cur = joinedEnd(project, first, 'from');
  while (cur) {
    if (seen.has(cur.cable.id)) { closed = true; break; }
    seen.add(cur.cable.id);
    before.unshift({ cable: cur.cable, enter: otherEnd(cur.end), exit: cur.end });
    cur = joinedEnd(project, cur.cable, otherEnd(cur.end));
  }
  const after: RunSegment[] = [];
  cur = joinedEnd(project, first, 'to');
  while (cur) {
    if (seen.has(cur.cable.id)) { closed = true; break; }
    seen.add(cur.cable.id);
    after.push({ cable: cur.cable, enter: cur.end, exit: otherEnd(cur.end) });
    cur = joinedEnd(project, cur.cable, otherEnd(cur.end));
  }
  const segments = [...before, { cable: first, enter: 'from' as const, exit: 'to' as const }, ...after];
  const s0 = segments[0], sN = segments[segments.length - 1];
  const lengths = segments.map((x) => x.cable.lengthM).filter((x): x is number => typeof x === 'number');
  return {
    segments,
    start: closed ? undefined : s0.cable[s0.enter],
    end: closed ? undefined : sN.cable[sN.exit],
    lengthM: lengths.length ? +lengths.reduce((a, b) => a + b, 0).toFixed(2) : undefined,
    closed,
  };
}

/**
 * Where a cable plugged into this port leads: the device port at the far end of its run
 * (through any cables/adapters joined to it). Undefined when the far end is not plugged in.
 */
export function farEndOf(project: Project, cable: Cable, deviceId: Id, portId: Id): CableEnd | undefined {
  const run = cableRun(project, cable);
  if (run.start && run.start.deviceId === deviceId && run.start.portId === portId) return run.end;
  if (run.end && run.end.deviceId === deviceId && run.end.portId === portId) return run.start;
  return undefined;
}

/** The signal a cable carries: explicit override, else the driving (output) port's signal along its run. */
export function cableSignal(project: Project, cable: Cable): SignalTypeId {
  if (cable.signal) return cable.signal;
  let fromEnd = cable.from, toEnd = cable.to;
  if (cable.id && cable.loose && project.cables[cable.id] && (!fromEnd || !toEnd)) {
    const run = cableRun(project, cable.id);
    const runSignal = run.segments.find((s) => s.cable.signal)?.cable.signal;
    if (runSignal) return runSignal;
    fromEnd ??= run.start;
    toEnd ??= run.end;
  }
  const a = fromEnd ? getPort(project, fromEnd.deviceId, fromEnd.portId) : undefined;
  const b = toEnd ? getPort(project, toEnd.deviceId, toEnd.portId) : undefined;
  if (a && a.direction === 'out') return a.signal;
  if (b && b.direction === 'out') return b.signal;
  if (a || b) return a?.signal ?? b!.signal;
  // Nothing plugged in yet: go by the cable type, else by the connectors.
  const ct = getCableType(cable.cableTypeId);
  if (ct?.carries.length) return ct.carries[0];
  for (const e of ['from', 'to'] as const) {
    const sig = getConnector(endConnector(cable, e))?.typicalSignals[0];
    if (sig) return sig;
  }
  return 'other';
}

export function cableFamily(project: Project, cable: Cable): SignalFamily {
  return getSignal(cableSignal(project, cable)).family;
}

export function deviceLabel(project: Project, device: DeviceInstance | undefined): string {
  if (!device) return '?';
  const m = project.models[device.modelId];
  const what = device.name || (m ? `${m.manufacturer} ${m.model}`.trim() : 'Unknown device');
  return `${device.tag} ${what}`;
}

export function modelLabel(m: DeviceModel | undefined): string {
  if (!m) return 'Unknown model';
  return `${m.manufacturer} ${m.model}`.trim();
}

export function portLabel(project: Project, deviceId: Id, portId: Id): string {
  const d = project.devices[deviceId];
  const p = getPort(project, deviceId, portId);
  const user = d?.portLabels?.[portId];
  return p ? (user ? `${p.name} (${user})` : p.name) : portId;
}

/** Families present on a device (for layer filtering). */
export function deviceFamilies(project: Project, device: DeviceInstance): Set<SignalFamily> {
  const out = new Set<SignalFamily>();
  for (const p of getDevicePorts(project, device)) {
    out.add(getSignal(p.signal).family);
    for (const a of p.altSignals ?? []) out.add(getSignal(a).family);
  }
  const m = project.models[device.modelId];
  if (m) out.add(getCategory(m.category).family);
  return out;
}

/** Signals reachable from a port through internal pass-through links (snakes, DI thru...). */
export function passThroughPeers(project: Project, deviceId: Id, portId: Id): Id[] {
  const d = project.devices[deviceId];
  const m = d ? project.models[d.modelId] : undefined;
  if (!m?.passThrough) return [];
  return m.passThrough.flatMap(([a, b]) => (a === portId ? [b] : b === portId ? [a] : []));
}

/** Walk upstream from an input port, through cables and pass-through links, to the original source. */
export function traceSource(project: Project, deviceId: Id, portId: Id, maxHops = 12): { deviceId: Id; portId: Id; cableId?: Id }[] {
  const idx = buildConnectionIndex(project);
  const path: { deviceId: Id; portId: Id; cableId?: Id }[] = [{ deviceId, portId }];
  let cur = { deviceId, portId };
  const seen = new Set<string>();
  for (let i = 0; i < maxHops; i++) {
    const k = portKey(cur.deviceId, cur.portId);
    if (seen.has(k)) break;
    seen.add(k);
    const cables = idx.get(k) ?? [];
    const c = cables[0];
    const other = c ? farEndOf(project, c, cur.deviceId, cur.portId) : undefined;
    if (!c || !other) break;
    path.push({ deviceId: other.deviceId, portId: other.portId, cableId: c.id });
    const peers = passThroughPeers(project, other.deviceId, other.portId);
    if (!peers.length) break;
    cur = { deviceId: other.deviceId, portId: peers[0] };
    path.push(cur);
  }
  return path;
}

export function sortedDevices(project: Project): DeviceInstance[] {
  return Object.values(project.devices).sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
}

export function sortedCables(project: Project): Cable[] {
  return Object.values(project.cables).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
}

export function zoneName(project: Project, zoneId: Id | undefined): string {
  return (zoneId && project.zones[zoneId]?.name) || 'Unassigned';
}
