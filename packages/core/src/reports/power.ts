import type { DeviceInstance, Id, Project } from '../model/types';
import { getSignal } from '../catalog/signals';
import { getCategory } from '../catalog/categories';
import { buildConnectionIndex, getDevicePorts, getPort, portKey, zoneName } from '../project/project';

export const WATTS_TO_BTU = 3.412;

const PASSIVE_ROLES = new Set(['outlet', 'power-strip', 'adapter']);

/** Own consumption of a device in watts (typical, max). */
export function deviceWatts(project: Project, d: DeviceInstance): { typical: number; max: number; estimated: boolean } {
  const m = project.models[d.modelId];
  if (!m) return { typical: 0, max: 0, estimated: true };
  const role = getCategory(m.category).role;
  if (role && PASSIVE_ROLES.has(role)) return { typical: 0, max: 0, estimated: false };
  const p = m.power;
  let typical = p?.typicalWatts;
  let max = p?.maxWatts;
  let estimated = false;
  if (typical == null && max == null) {
    // Estimate from the inlet rating if that is all we have (rated current overstates real draw).
    const inlet = getDevicePorts(project, d).find((x) => x.direction === 'in' && getSignal(x.signal).family === 'power' && (x.power?.watts || x.power?.current));
    if (inlet?.power?.watts) max = inlet.power.watts;
    else if (inlet?.power?.current) max = inlet.power.current * (inlet.power.voltage ?? project.settings.mainsVoltage);
    if (max != null) { typical = Math.round(max * 0.5); estimated = true; }
  }
  for (const mod of d.modules ?? []) {
    const mm = project.models[mod.modelId];
    typical = (typical ?? 0) + (mm?.power?.typicalWatts ?? 0);
    max = (max ?? 0) + (mm?.power?.maxWatts ?? mm?.power?.typicalWatts ?? 0);
  }
  return { typical: typical ?? max ?? 0, max: max ?? typical ?? 0, estimated };
}

export interface PowerNode {
  deviceId: Id;
  parentId?: Id;
  viaCableId?: Id;
  ownW: number;
  /** Power drawn from the parent (own + downstream, incl. conversion losses). */
  loadW: number;
  /** Load delivered to children. */
  childrenLoadW: number;
  capacityW?: number;
  utilisation: number;
  children: PowerNode[];
}

export interface PowerTree {
  roots: PowerNode[];
  nodes: Map<Id, PowerNode>;
  overloaded: PowerNode[];
  daisyChains: Id[][];
}

/** Rated output capacity of a power source device (W). */
export function sourceCapacityW(project: Project, d: DeviceInstance): number | undefined {
  const m = project.models[d.modelId];
  if (!m) return undefined;
  const p = m.power;
  if (p?.outputCapacityW) return p.outputCapacityW;
  if (p?.outputCapacityVA) return p.outputCapacityVA * 0.6;
  if (p?.maxCurrentA) return p.maxCurrentA * project.settings.mainsVoltage;
  const role = getCategory(m.category).role;
  if (role === 'outlet') return 16 * project.settings.mainsVoltage;
  if (role === 'power-strip') return 10 * project.settings.mainsVoltage;
  // sum of rated power outputs
  const outs = m.ports.filter((x) => x.direction === 'out' && x.power && getSignal(x.signal).family === 'power');
  const w = outs.reduce((s, x) => s + (x.power?.watts ?? (x.power?.current && x.power.voltage ? x.power.current * x.power.voltage : 0)), 0);
  return w || undefined;
}

export function computePowerTree(project: Project): PowerTree {
  const idx = buildConnectionIndex(project);
  const nodes = new Map<Id, PowerNode>();
  const parent = new Map<Id, { parentId: Id; cableId: Id }>();

  for (const d of Object.values(project.devices)) {
    const own = deviceWatts(project, d);
    nodes.set(d.id, { deviceId: d.id, ownW: own.typical, loadW: 0, childrenLoadW: 0, utilisation: 0, children: [], capacityW: sourceCapacityW(project, d) });
  }
  // Find each device's feeder: a cable from one of its power-input ports (or PoE PD port) to another device.
  for (const d of Object.values(project.devices)) {
    const m = project.models[d.modelId];
    for (const p of getDevicePorts(project, d)) {
      const isPowerIn = p.direction === 'in' && getSignal(p.signal).family === 'power';
      const isPoePd = p.power?.kind === 'poe' && p.power.poeSource === false && m?.power?.source === 'poe';
      const isUsbPowered = m?.power?.source === 'usb' && (p.signal === 'usb' || p.signal === 'usb-power') && p.direction !== 'out';
      if (!isPowerIn && !isPoePd && !isUsbPowered) continue;
      for (const c of idx.get(portKey(d.id, p.id)) ?? []) {
        if (!c.from || !c.to) continue;
        const other = c.from.deviceId === d.id && c.from.portId === p.id ? c.to : c.from;
        if (other.deviceId === d.id) continue;
        const op = getPort(project, other.deviceId, other.portId);
        if (!op) continue;
        if (isPowerIn && op.direction === 'in') continue;
        if (!parent.has(d.id)) parent.set(d.id, { parentId: other.deviceId, cableId: c.id });
      }
      if (parent.has(d.id)) break;
    }
  }
  // Link & guard cycles
  for (const [child, { parentId, cableId }] of parent) {
    let cur: Id | undefined = parentId;
    let cyclic = false;
    for (let i = 0; i < 50 && cur; i++) {
      if (cur === child) { cyclic = true; break; }
      cur = parent.get(cur)?.parentId;
    }
    if (cyclic) continue;
    const n = nodes.get(child)!;
    n.parentId = parentId;
    n.viaCableId = cableId;
    nodes.get(parentId)?.children.push(n);
  }
  const roots = [...nodes.values()].filter((n) => !n.parentId);
  const compute = (n: NodeLike): number => {
    const childSum = n.children.reduce((s, c) => s + compute(c), 0);
    n.childrenLoadW = childSum;
    const d = project.devices[n.deviceId];
    const m = d ? project.models[d.modelId] : undefined;
    const role = m ? getCategory(m.category).role : undefined;
    // Conversion losses for PSUs / UPS / inverters
    const eff = role === 'power-source' && m?.category === 'power-supply' ? 0.85 : role === 'ups' ? 0.9 : 1;
    n.loadW = n.ownW + childSum / eff;
    n.utilisation = n.capacityW ? childSum / n.capacityW : 0;
    return n.loadW;
  };
  type NodeLike = PowerNode;
  roots.forEach(compute);

  const overloaded = [...nodes.values()].filter((n) => n.capacityW && n.utilisation > 0.8);
  // Daisy-chained strips
  const daisyChains: Id[][] = [];
  for (const n of nodes.values()) {
    const d = project.devices[n.deviceId];
    const role = getCategory(project.models[d.modelId]?.category).role;
    if (role !== 'power-strip' || !n.parentId) continue;
    const pd = project.devices[n.parentId];
    const prole = getCategory(project.models[pd.modelId]?.category).role;
    if (prole === 'power-strip') daisyChains.push([n.parentId, n.deviceId]);
  }
  return { roots, nodes, overloaded, daisyChains };
}

export interface PowerRow {
  deviceId: Id;
  tag: string;
  name: string;
  model: string;
  zone: string;
  rack: string;
  typicalW: number;
  maxW: number;
  amps: number;
  btu: number;
  weightKg: number;
  estimated: boolean;
  fedFrom: string;
}

export function powerReport(project: Project) {
  const tree = computePowerTree(project);
  const rows: PowerRow[] = Object.values(project.devices)
    .filter((d) => d.status === 'active')
    .map((d) => {
      const m = project.models[d.modelId];
      const w = deviceWatts(project, d);
      const node = tree.nodes.get(d.id);
      const fed = node?.parentId ? project.devices[node.parentId]?.tag ?? '' : '';
      const weight = (m?.weightKg ?? 0) + (d.modules ?? []).reduce((s, x) => s + (project.models[x.modelId]?.weightKg ?? 0), 0);
      return {
        deviceId: d.id,
        tag: d.tag,
        name: d.name ?? '',
        model: m ? `${m.manufacturer} ${m.model}` : '?',
        zone: zoneName(project, d.zoneId),
        rack: d.rack ? project.racks[d.rack.rackId]?.name ?? '' : '',
        typicalW: w.typical,
        maxW: w.max,
        amps: +(w.typical / project.settings.mainsVoltage).toFixed(2),
        btu: Math.round((m?.power?.btuPerHour ?? w.typical * WATTS_TO_BTU)),
        weightKg: +weight.toFixed(2),
        estimated: w.estimated,
        fedFrom: fed,
      };
    })
    .sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  const sum = (rs: PowerRow[]) => ({
    typicalW: Math.round(rs.reduce((s, r) => s + r.typicalW, 0)),
    maxW: Math.round(rs.reduce((s, r) => s + r.maxW, 0)),
    amps: +(rs.reduce((s, r) => s + r.typicalW, 0) / project.settings.mainsVoltage).toFixed(2),
    maxAmps: +(rs.reduce((s, r) => s + r.maxW, 0) / project.settings.mainsVoltage).toFixed(2),
    btu: Math.round(rs.reduce((s, r) => s + r.btu, 0)),
    weightKg: +rs.reduce((s, r) => s + r.weightKg, 0).toFixed(1),
    count: rs.length,
  });
  const group = (key: (r: PowerRow) => string) => {
    const m = new Map<string, PowerRow[]>();
    for (const r of rows) { const k = key(r) || '(none)'; m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()].map(([k, rs]) => ({ key: k, ...sum(rs) })).sort((a, b) => b.typicalW - a.typicalW);
  };
  const upsNodes = [...tree.nodes.values()].filter((n) => {
    const role = getCategory(project.models[project.devices[n.deviceId]?.modelId]?.category).role;
    return role === 'ups';
  });
  const ups = upsNodes.map((n) => {
    const d = project.devices[n.deviceId];
    const m = project.models[d.modelId];
    const wh = m?.power?.batteryWh;
    const runtimeMin = wh && n.childrenLoadW > 0 ? Math.round((wh * 0.8 * 0.9 / n.childrenLoadW) * 60) : undefined;
    return { deviceId: d.id, tag: d.tag, loadW: Math.round(n.childrenLoadW), capacityW: n.capacityW, utilisation: n.utilisation, runtimeMin };
  });
  return { rows, totals: sum(rows), byZone: group((r) => r.zone), byRack: group((r) => r.rack), tree, ups };
}
