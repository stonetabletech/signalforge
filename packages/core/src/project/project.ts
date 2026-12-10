import type {
  Cable, DeviceInstance, DeviceModel, Id, Project, ProjectSettings, ResolvedPort, SignalFamily, SignalTypeId, Zone,
} from '../model/types';
import { getSignal } from '../catalog/signals';
import { getCategory } from '../catalog/categories';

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

/** The signal a cable carries: explicit override, else the driving (output) port's signal. */
export function cableSignal(project: Project, cable: Cable): SignalTypeId {
  if (cable.signal) return cable.signal;
  const a = cable.from ? getPort(project, cable.from.deviceId, cable.from.portId) : undefined;
  const b = cable.to ? getPort(project, cable.to.deviceId, cable.to.portId) : undefined;
  if (a && a.direction === 'out') return a.signal;
  if (b && b.direction === 'out') return b.signal;
  return a?.signal ?? b?.signal ?? 'other';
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
    if (!c || !c.from || !c.to) break;
    const other = c.from.deviceId === cur.deviceId && c.from.portId === cur.portId ? c.to : c.from;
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
