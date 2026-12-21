/**
 * Report generators. Every report is a ReportTable computed from the Project,
 * so any exporter (CSV, XLSX, DOCX, PDF, Google Sheets paste) can render any report.
 * Phase 2 "custom report templates" = user-defined column selections over these row sets.
 */
import type { Id, Project } from '../model/types';
import { connectorName } from '../catalog/connectors';
import { getCableType } from '../catalog/cableTypes';
import { getCategory } from '../catalog/categories';
import { FAMILY_INFO, getSignal } from '../catalog/signals';
import {
  buildConnectionIndex, cableSignal, endConnector, farEndOf, getDevicePorts, getPort, joinedEnd, portKey, sortedCables, sortedDevices, zoneName,
} from '../project/project';
import { powerReport } from './power';

export type Cell = string | number | null | undefined;
export interface ReportColumn {
  key: string;
  label: string;
  width?: number;
  align?: 'left' | 'right' | 'center';
}
export interface ReportTable {
  id: string;
  title: string;
  subtitle?: string;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  /** Optional grouping: rows with the same value form a section. */
  groupBy?: string;
  footer?: Record<string, Cell>;
}

const money = (n: number | undefined) => (n == null ? '' : Math.round(n * 100) / 100);

// ------------------------------------------------------------------ Equipment / BOM

export type BomGrouping = 'model' | 'zone' | 'rack' | 'category';

export function bomReport(project: Project, grouping: BomGrouping = 'model'): ReportTable {
  const cur = project.settings.currency;
  const devices = sortedDevices(project).filter((d) => d.status !== 'retired');
  type Row = { cable?: boolean; key: string; group: string; manufacturer: string; model: string; category: string; qty: number; tags: string[]; serials: string[]; unit?: number; currency?: string; zones: Set<string>; watts: number };
  const map = new Map<string, Row>();
  const add = (group: string, modelId: Id, tag: string, serial: string | undefined, zone: string, w: number) => {
    const m = project.models[modelId];
    const key = `${group}|${modelId}`;
    let r = map.get(key);
    if (!r) {
      r = { key, group, manufacturer: m?.manufacturer ?? '?', model: m?.model ?? '?', category: getCategory(m?.category).name, qty: 0, tags: [], serials: [], unit: m?.pricing?.amount, currency: m?.pricing?.currency, zones: new Set(), watts: m?.power?.typicalWatts ?? 0 };
      map.set(key, r);
    }
    r.qty++;
    r.tags.push(tag);
    if (serial) r.serials.push(serial);
    r.zones.add(zone);
  };
  for (const d of devices) {
    const zone = zoneName(project, d.zoneId);
    const group = grouping === 'zone' ? zone : grouping === 'rack' ? (d.rack ? project.racks[d.rack.rackId]?.name ?? 'Rack?' : 'Not racked') : grouping === 'category' ? getCategory(project.models[d.modelId]?.category).group : '';
    add(group, d.modelId, d.tag, d.serialNumber, zone, 0);
    for (const mod of d.modules ?? []) add(group, mod.modelId, `${d.tag}/${mod.slot ?? 'card'}`, mod.serialNumber, zone, 0);
  }
  // Physical cables and adapters are materials too (direct plug-ins and wireless links are not).
  const cables = Object.values(project.cables).filter((c) => c.kind === 'cable' || c.kind === 'adapter');
  for (const c of cables) {
    const ends = [endConnector(c, 'from'), endConnector(c, 'to')];
    const zone = c.from ? zoneName(project, project.devices[c.from.deviceId]?.zoneId) : '';
    const group = grouping === 'zone' ? zone : grouping === 'model' ? '' : 'Cables';
    const key = `${group}|cable|${c.cableTypeId ?? ''}|${ends.join('>')}|${c.lengthM ?? ''}`;
    let r = map.get(key);
    if (!r) {
      const type = getCableType(c.cableTypeId)?.name ?? 'Cable';
      const model = c.kind === 'adapter' ? `Adapter: ${ends.map((e) => connectorName(e)).join(' to ')}` : `${type}, ${c.lengthM ? c.lengthM + ' m' : 'length not set'} (${ends.map((e) => connectorName(e)).join(' to ')})`;
      r = { key, group, manufacturer: '', model, category: c.kind === 'adapter' ? 'Adapters' : 'Cables & leads', cable: true, qty: 0, tags: [], serials: [], zones: new Set(), watts: 0 };
      map.set(key, r);
    }
    r.qty++;
    r.tags.push(c.number);
    if (zone) r.zones.add(zone);
  }
  const rows = [...map.values()]
    .sort((a, b) => a.group.localeCompare(b.group) || Number(!!a.cable) - Number(!!b.cable) || a.category.localeCompare(b.category) || a.manufacturer.localeCompare(b.manufacturer) || a.model.localeCompare(b.model))
    .map((r) => ({
      group: r.group,
      qty: r.qty,
      manufacturer: r.manufacturer,
      model: r.model,
      category: r.category,
      tags: r.tags.join(', '),
      serials: r.serials.join(', '),
      zones: [...r.zones].join(', '),
      unit: money(r.unit),
      total: r.unit != null ? money(r.unit * r.qty) : '',
      currency: r.currency ?? (r.unit != null ? cur : ''),
    }));
  const total = rows.reduce((s, r) => s + (typeof r.total === 'number' ? r.total : 0), 0);
  return {
    id: 'bom',
    title: 'Bill of materials / equipment list',
    subtitle: `${devices.length} devices, ${cables.length} cables`,
    groupBy: grouping === 'model' ? undefined : 'group',
    columns: [
      ...(grouping === 'model' ? [] : [{ key: 'group', label: grouping === 'zone' ? 'Zone' : grouping === 'rack' ? 'Rack' : 'Group' }]),
      { key: 'qty', label: 'Qty', align: 'right' as const, width: 6 },
      { key: 'manufacturer', label: 'Manufacturer', width: 16 },
      { key: 'model', label: 'Model', width: 20 },
      { key: 'category', label: 'Category', width: 18 },
      { key: 'tags', label: 'Device IDs', width: 20 },
      { key: 'serials', label: 'Serial numbers', width: 24 },
      { key: 'zones', label: 'Location', width: 16 },
      { key: 'unit', label: 'Unit price', align: 'right' as const, width: 10 },
      { key: 'total', label: 'Total', align: 'right' as const, width: 10 },
      { key: 'currency', label: 'Cur', width: 5 },
    ],
    rows,
    footer: { manufacturer: 'TOTAL (priced items)', total: money(total), currency: cur },
  };
}

// ------------------------------------------------------------------ Device inventory (one row per physical item)

export function inventoryReport(project: Project): ReportTable {
  const idx = buildConnectionIndex(project);
  const rows = sortedDevices(project).map((d) => {
    const m = project.models[d.modelId];
    const ports = getDevicePorts(project, d);
    const used = ports.filter((p) => (idx.get(portKey(d.id, p.id)) ?? []).length).length;
    return {
      tag: d.tag,
      name: d.name ?? '',
      manufacturer: m?.manufacturer ?? '',
      model: m?.model ?? '',
      category: getCategory(m?.category).name,
      serial: d.serialNumber ?? '',
      asset: d.assetTag ?? '',
      zone: zoneName(project, d.zoneId),
      rack: d.rack ? `${project.racks[d.rack.rackId]?.name ?? ''} U${d.rack.u}` : '',
      status: d.status,
      ports: `${used}/${ports.length}`,
      dims: m?.dimensions ? [m.dimensions.widthMm, m.dimensions.heightMm, m.dimensions.depthMm].map((x) => x ?? '?').join(' x ') : '',
      weight: m?.weightKg ?? '',
      source: m?.origin === 'ai' ? `AI (${m.confidence ?? '?'})` : m?.origin ?? '',
      notes: d.notes ?? '',
    };
  });
  return {
    id: 'inventory',
    title: 'Equipment inventory',
    columns: [
      { key: 'tag', label: 'ID', width: 9 }, { key: 'name', label: 'Name', width: 16 }, { key: 'manufacturer', label: 'Manufacturer', width: 14 },
      { key: 'model', label: 'Model', width: 16 }, { key: 'category', label: 'Category', width: 16 }, { key: 'serial', label: 'Serial no.', width: 18 },
      { key: 'asset', label: 'Asset tag', width: 10 }, { key: 'zone', label: 'Zone', width: 14 }, { key: 'rack', label: 'Rack', width: 10 },
      { key: 'status', label: 'Status', width: 8 }, { key: 'ports', label: 'Ports used', width: 8, align: 'right' },
      { key: 'dims', label: 'W x H x D (mm)', width: 14 }, { key: 'weight', label: 'kg', width: 6, align: 'right' },
      { key: 'source', label: 'Data source', width: 10 }, { key: 'notes', label: 'Notes', width: 20 },
    ],
    rows,
  };
}

// ------------------------------------------------------------------ Cable schedule / run sheet

export function cableSchedule(project: Project): ReportTable {
  const rows = sortedCables(project).map((c) => {
    const sig = getSignal(cableSignal(project, c));
    const fd = c.from ? project.devices[c.from.deviceId] : undefined;
    const td = c.to ? project.devices[c.to.deviceId] : undefined;
    const fp = c.from ? getPort(project, c.from.deviceId, c.from.portId) : undefined;
    const tp = c.to ? getPort(project, c.to.deviceId, c.to.portId) : undefined;
    const joinedTo = (e: 'from' | 'to') => {
      const j = joinedEnd(project, c, e);
      return j ? `plugged into ${j.cable.kind === 'adapter' ? 'adapter' : 'cable'} ${j.cable.number}` : c.loose?.[e] ? '(loose)' : '';
    };
    return {
      number: c.number,
      label: c.label ?? '',
      family: FAMILY_INFO[sig.family].name,
      signal: sig.name,
      type: c.kind === 'direct' ? 'Direct plug-in' : c.kind === 'adapter' ? 'Adapter' : c.kind === 'wireless' ? 'Wireless' : getCableType(c.cableTypeId)?.name ?? '',
      length: c.lengthM ?? '',
      color: c.colorName ?? c.color ?? '',
      fromDevice: fd ? `${fd.tag}${fd.name ? ' ' + fd.name : ''}` : joinedTo('from'),
      fromPort: fp ? (fd?.portLabels?.[fp.id] ? `${fp.name} (${fd.portLabels[fp.id]})` : fp.name) : '',
      fromConn: connectorName(endConnector(c, 'from')),
      fromZone: zoneName(project, fd?.zoneId),
      toDevice: td ? `${td.tag}${td.name ? ' ' + td.name : ''}` : joinedTo('to'),
      toPort: tp ? (td?.portLabels?.[tp.id] ? `${tp.name} (${td.portLabels[tp.id]})` : tp.name) : '',
      toConn: connectorName(endConnector(c, 'to')),
      toZone: zoneName(project, td?.zoneId),
      bundle: c.bundleId ? project.bundles[c.bundleId]?.name ?? '' : '',
      status: c.status,
      notes: c.notes ?? '',
    };
  });
  return {
    id: 'cables',
    title: 'Cable schedule',
    subtitle: `${rows.length} cables, ${rows.reduce((s, r) => s + (typeof r.length === 'number' ? r.length : 0), 0).toFixed(1)} m recorded`,
    columns: [
      { key: 'number', label: 'Cable ID', width: 8 }, { key: 'label', label: 'Label', width: 18 }, { key: 'signal', label: 'Signal', width: 14 },
      { key: 'type', label: 'Cable type', width: 18 }, { key: 'length', label: 'Len (m)', width: 7, align: 'right' }, { key: 'color', label: 'Colour', width: 8 },
      { key: 'fromDevice', label: 'From device', width: 16 }, { key: 'fromPort', label: 'From port', width: 14 }, { key: 'fromConn', label: 'From connector', width: 16 },
      { key: 'toDevice', label: 'To device', width: 16 }, { key: 'toPort', label: 'To port', width: 14 }, { key: 'toConn', label: 'To connector', width: 16 },
      { key: 'fromZone', label: 'From zone', width: 12 }, { key: 'toZone', label: 'To zone', width: 12 }, { key: 'status', label: 'Status', width: 8 }, { key: 'notes', label: 'Notes', width: 16 },
    ],
    rows,
  };
}

// ------------------------------------------------------------------ Cut list

export function cutList(project: Project): ReportTable {
  const allowance = 1 + project.settings.cutAllowancePct / 100;
  const groups = new Map<string, { type: string; endA: string; endB: string; lengths: number[]; ids: string[]; unknown: number }>();
  for (const c of sortedCables(project)) {
    if (c.kind !== 'cable') continue;
    const type = getCableType(c.cableTypeId)?.name ?? 'Unspecified cable';
    const ends = [connectorName(c.from?.connector ?? c.stockEnds?.a), connectorName(c.to?.connector ?? c.stockEnds?.b)].sort();
    const key = `${type}|${ends.join('|')}`;
    const g = groups.get(key) ?? { type, endA: ends[0], endB: ends[1], lengths: [], ids: [], unknown: 0 };
    if (c.lengthM) g.lengths.push(c.lengthM); else g.unknown++;
    g.ids.push(c.number);
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.type.localeCompare(b.type)).map((g) => {
    const total = g.lengths.reduce((s, x) => s + x, 0);
    return {
      type: g.type,
      endA: g.endA,
      endB: g.endB,
      qty: g.ids.length,
      lengths: g.lengths.sort((a, b) => b - a).map((l) => `${l}`).join(', ') + (g.unknown ? `${g.lengths.length ? ', ' : ''}${g.unknown} x ?` : ''),
      total: +total.toFixed(1),
      withAllowance: +(total * allowance).toFixed(1),
      ids: g.ids.join(', '),
    };
  });
  return {
    id: 'cutlist',
    title: 'Cable cut list',
    subtitle: `Includes ${project.settings.cutAllowancePct}% allowance for dressing/termination`,
    columns: [
      { key: 'type', label: 'Cable type', width: 22 }, { key: 'endA', label: 'End A', width: 18 }, { key: 'endB', label: 'End B', width: 18 },
      { key: 'qty', label: 'Qty', align: 'right', width: 5 }, { key: 'lengths', label: 'Lengths (m)', width: 22 },
      { key: 'total', label: 'Total m', align: 'right', width: 8 }, { key: 'withAllowance', label: 'Order m', align: 'right', width: 8 }, { key: 'ids', label: 'Cable IDs', width: 24 },
    ],
    rows,
    footer: { type: 'TOTAL', total: +rows.reduce((s, r) => s + r.total, 0).toFixed(1), withAllowance: +rows.reduce((s, r) => s + r.withAllowance, 0).toFixed(1), qty: rows.reduce((s, r) => s + r.qty, 0) },
  };
}

// ------------------------------------------------------------------ Patch sheets

export function patchSheet(project: Project, deviceId: Id): ReportTable {
  const d = project.devices[deviceId];
  const m = project.models[d.modelId];
  const idx = buildConnectionIndex(project);
  const rows = getDevicePorts(project, d).map((p) => {
    const cs = idx.get(portKey(d.id, p.id)) ?? [];
    const c = cs[0];
    const other = c ? farEndOf(project, c, d.id, p.id) : undefined;
    const od = other ? project.devices[other.deviceId] : undefined;
    const op = other ? getPort(project, other.deviceId, other.portId) : undefined;
    return {
      group: p.group ?? '',
      port: p.name,
      label: d.portLabels?.[p.id] ?? '',
      dir: p.direction === 'in' ? 'IN' : p.direction === 'out' ? 'OUT' : 'I/O',
      signal: getSignal(p.signal).short,
      connector: connectorName(p.connector),
      cable: cs.map((x) => x.number).join(', '),
      to: od ? `${od.tag}${od.name ? ' ' + od.name : ''}` : '',
      toPort: op ? (od?.portLabels?.[op.id] ? `${op.name} (${od.portLabels[op.id]})` : op.name) : '',
    };
  });
  return {
    id: `patch-${d.tag}`,
    title: `Patch sheet - ${d.tag} ${d.name ?? ''}`.trim(),
    subtitle: `${m?.manufacturer ?? ''} ${m?.model ?? ''}${d.serialNumber ? ' - S/N ' + d.serialNumber : ''} - ${zoneName(project, d.zoneId)}`,
    columns: [
      { key: 'group', label: 'Group', width: 12 }, { key: 'port', label: 'Port', width: 16 }, { key: 'label', label: 'Use / label', width: 16 },
      { key: 'dir', label: 'Dir', width: 5 }, { key: 'signal', label: 'Signal', width: 8 }, { key: 'connector', label: 'Connector', width: 18 },
      { key: 'cable', label: 'Cable', width: 8 }, { key: 'to', label: 'Connected to', width: 18 }, { key: 'toPort', label: 'Port', width: 16 },
    ],
    rows,
  };
}

export function allPatchSheets(project: Project, onlyConnected = true): ReportTable[] {
  const idx = buildConnectionIndex(project);
  return sortedDevices(project)
    .filter((d) => !onlyConnected || getDevicePorts(project, d).some((p) => idx.get(portKey(d.id, p.id))?.length))
    .map((d) => patchSheet(project, d.id));
}

// ------------------------------------------------------------------ Power

export function powerTable(project: Project): ReportTable {
  const r = powerReport(project);
  return {
    id: 'power',
    title: 'Power, heat & weight report',
    subtitle: `Total ${r.totals.typicalW} W typical (${r.totals.amps} A @ ${project.settings.mainsVoltage} V), ${r.totals.maxW} W max, ${r.totals.btu} BTU/hr, ${r.totals.weightKg} kg`,
    columns: [
      { key: 'tag', label: 'ID', width: 8 }, { key: 'name', label: 'Name', width: 14 }, { key: 'model', label: 'Model', width: 22 },
      { key: 'zone', label: 'Zone', width: 14 }, { key: 'rack', label: 'Rack', width: 10 }, { key: 'fedFrom', label: 'Fed from', width: 8 },
      { key: 'typicalW', label: 'Typ W', align: 'right', width: 7 }, { key: 'maxW', label: 'Max W', align: 'right', width: 7 },
      { key: 'amps', label: 'A', align: 'right', width: 6 }, { key: 'btu', label: 'BTU/hr', align: 'right', width: 7 },
      { key: 'weightKg', label: 'kg', align: 'right', width: 6 }, { key: 'est', label: 'Est.', width: 5 },
    ],
    rows: r.rows.map(({ estimated, ...x }) => ({ ...x, est: estimated ? 'yes' : '' })),
    footer: { tag: 'TOTAL', typicalW: r.totals.typicalW, maxW: r.totals.maxW, amps: r.totals.amps, btu: r.totals.btu, weightKg: r.totals.weightKg },
  };
}

// ------------------------------------------------------------------ Helpers

export function tableToCsv(t: ReportTable): string {
  const esc = (v: Cell) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [t.columns.map((c) => esc(c.label)).join(',')];
  for (const r of t.rows) lines.push(t.columns.map((c) => esc(r[c.key])).join(','));
  if (t.footer) lines.push(t.columns.map((c) => esc(t.footer![c.key])).join(','));
  return lines.join('\r\n');
}

/** Tab-separated text: pastes straight into Google Sheets / Excel. */
export function tableToTsv(t: ReportTable): string {
  const clean = (v: Cell) => (v == null ? '' : String(v).replace(/[\t\r\n]+/g, ' '));
  return [t.columns.map((c) => c.label).join('\t'), ...t.rows.map((r) => t.columns.map((c) => clean(r[c.key])).join('\t'))].join('\n');
}

// ------------------------------------------------------------------ Run sheet (installer view: cables grouped by route)

export function runSheet(project: Project): ReportTable {
  const rows = sortedCables(project)
    .filter((c) => c.kind === 'cable')
    .map((c) => {
      const fd = c.from ? project.devices[c.from.deviceId] : undefined;
      const td = c.to ? project.devices[c.to.deviceId] : undefined;
      const fz = zoneName(project, fd?.zoneId);
      const tz = zoneName(project, td?.zoneId);
      return {
        route: fz === tz ? `Within ${fz}` : `${fz} -> ${tz}`,
        number: c.number,
        type: getCableType(c.cableTypeId)?.name ?? '',
        length: c.lengthM ?? '',
        color: c.colorName ?? c.color ?? '',
        from: fd ? `${fd.tag} ${getPort(project, fd.id, c.from!.portId)?.name ?? ''}` : '',
        to: td ? `${td.tag} ${getPort(project, td.id, c.to!.portId)?.name ?? ''}` : '',
        bundle: c.bundleId ? project.bundles[c.bundleId]?.name ?? '' : '',
        done: '',
      };
    })
    .sort((a, b) => a.route.localeCompare(b.route) || a.number.localeCompare(b.number, undefined, { numeric: true }));
  return {
    id: 'runsheet',
    title: 'Cable run sheet',
    subtitle: 'Cables grouped by route - tick each one off as it is pulled, terminated and tested',
    columns: [
      { key: 'route', label: 'Route', width: 20 }, { key: 'number', label: 'Cable ID', width: 8 }, { key: 'type', label: 'Type', width: 18 },
      { key: 'length', label: 'Len (m)', width: 7, align: 'right' }, { key: 'color', label: 'Colour', width: 8 },
      { key: 'from', label: 'From', width: 20 }, { key: 'to', label: 'To', width: 20 }, { key: 'bundle', label: 'Bundle', width: 10 }, { key: 'done', label: 'Done', width: 6 },
    ],
    rows,
    groupBy: 'route',
  };
}

// ------------------------------------------------------------------ Cable & adapter stock (what physically exists)

export function cableInventory(project: Project): ReportTable {
  const groups = new Map<string, { item: string; ends: string; color: string; length: string; qty: number; inUse: number; spare: number; faulty: number; ids: string[] }>();
  for (const c of sortedCables(project)) {
    if (c.kind === 'wireless') continue;
    const isDirect = c.kind === 'direct';
    const item = isDirect ? 'Direct plug-in (adapter/dongle/captive lead)' : c.kind === 'adapter' ? 'Adapter' : getCableType(c.cableTypeId)?.name ?? 'Unspecified cable';
    const ends = [connectorName(c.from?.connector ?? c.stockEnds?.a), connectorName(c.to?.connector ?? c.stockEnds?.b)].sort().join(' <> ');
    const color = c.colorName ?? c.color ?? '';
    const length = c.kind === 'adapter' ? '-' : c.lengthM != null ? `${c.lengthM}` : '?';
    if (isDirect) continue; // adapters are devices; they appear in the equipment inventory
    const key = `${item}|${ends}|${color}|${length}`;
    const g = groups.get(key) ?? { item, ends, color, length, qty: 0, inUse: 0, spare: 0, faulty: 0, ids: [] };
    g.qty++;
    if (c.status === 'active' || c.status === 'planned') g.inUse++;
    else if (c.status === 'spare') g.spare++;
    else if (c.status === 'faulty') g.faulty++;
    g.ids.push(c.number);
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.item.localeCompare(b.item) || a.ends.localeCompare(b.ends)).map((g) => ({ ...g, ids: g.ids.join(', ') }));
  return {
    id: 'cable-inventory',
    title: 'Cable inventory',
    subtitle: 'Every cable and adapter by type, ends, colour and length (powered converters, dongles and DI boxes are listed with the equipment)',
    columns: [
      { key: 'item', label: 'Cable', width: 22 }, { key: 'ends', label: 'Ends', width: 30 }, { key: 'color', label: 'Colour', width: 8 }, { key: 'length', label: 'Len (m)', width: 7, align: 'right' },
      { key: 'qty', label: 'Qty', width: 5, align: 'right' }, { key: 'inUse', label: 'In use', width: 6, align: 'right' }, { key: 'spare', label: 'Spare', width: 6, align: 'right' },
      { key: 'faulty', label: 'Faulty', width: 6, align: 'right' }, { key: 'ids', label: 'Cable IDs', width: 24 },
    ],
    rows,
    footer: { item: 'TOTAL', qty: rows.reduce((s, r) => s + r.qty, 0), inUse: rows.reduce((s, r) => s + r.inUse, 0), spare: rows.reduce((s, r) => s + r.spare, 0), faulty: rows.reduce((s, r) => s + r.faulty, 0) },
  };
}
