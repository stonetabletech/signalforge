import type { Cable, CableEnd, Id, Project, ResolvedPort } from '../model/types';
import { getSignal, signalCompatibility, type Compatibility } from '../catalog/signals';
import { connectorName, connectorsMate, getConnector } from '../catalog/connectors';
import { getCableType } from '../catalog/cableTypes';
import { getCategory } from '../catalog/categories';
import { buildConnectionIndex, cableRun, cableSignal, deviceLabel, endConnector, endState, getDevicePorts, getPort, joinedEnd, portKey } from '../project/project';
import { computePowerTree } from '../reports/power';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  /** Stable id: rule + targets (lets the UI remember dismissals). */
  id: string;
  severity: Severity;
  rule: string;
  message: string;
  fix?: string;
  deviceIds?: Id[];
  cableIds?: Id[];
  ports?: { deviceId: Id; portId: Id }[];
}

export const RULE_NAMES: Record<string, string> = {
  'signal-mismatch': 'Incompatible signal',
  'direction': 'Direction conflict',
  'connector-mismatch': 'Connector does not fit',
  'cable-carries': 'Cable cannot carry signal',
  'cable-length': 'Cable too long',
  'port-overuse': 'Port used twice',
  'duplicate-id': 'Duplicate cable ID',
  'unnumbered': 'Unnumbered cable',
  'dangling': 'Cable missing an end',
  'missing-length': 'No cable length',
  'no-power': 'Power not connected',
  'isolated': 'Device not connected',
  'power-overload': 'Power overload',
  'power-voltage': 'Voltage mismatch',
  'poe': 'PoE problem',
  'rack-collision': 'Rack position conflict',
  'rack-bounds': 'Outside rack',
  'missing-port': 'Port no longer exists',
  'research': 'Device data not verified',
  'no-zone': 'No zone',
};

function compatBetween(srcPort: ResolvedPort, dstPort: ResolvedPort): Compatibility {
  const srcSigs = [srcPort.signal, ...(srcPort.altSignals ?? [])];
  const dstSigs = [dstPort.signal, ...(dstPort.altSignals ?? [])];
  const rank = { ok: 0, info: 1, warning: 2, error: 3 } as const;
  let best: Compatibility | undefined;
  for (const a of srcSigs) for (const b of dstSigs) {
    const c = signalCompatibility(a, b);
    if (!best || rank[c.level] < rank[best.level]) best = c;
    if (best.level === 'ok') return best;
  }
  return best ?? { level: 'ok' };
}

/** Validate one cable (and, for the first cable of a run of joined cables, the run as a whole). */
export function validateCable(project: Project, cable: Cable): Issue[] {
  const out: Issue[] = [];
  const id = (rule: string, extra = '') => `${rule}:${cable.id}${extra}`;
  const inProject = !!project.cables[cable.id];
  const run = inProject ? cableRun(project, cable.id) : { segments: [{ cable, enter: 'from' as const, exit: 'to' as const }], start: cable.from, end: cable.to, closed: false, lengthM: cable.lengthM };
  const runIds = run.segments.map((x) => x.cable.id);
  const isRun = runIds.length > 1;
  // Run-wide checks are reported once, by the run's first cable in ID order.
  const lead = [...runIds].sort()[0] === cable.id;
  const hasConnectors = cable.kind === 'cable' || cable.kind === 'adapter';
  const what = cable.kind === 'adapter' ? 'Adapter' : 'Cable';

  // ---- Ends not plugged into anything
  const free = (['from', 'to'] as const).filter((e) => endState(project, cable, e) === 'loose' || endState(project, cable, e) === 'none');
  if (free.length && cable.status === 'active') {
    const placed = free.every((e) => cable.loose?.[e]);
    const which = free.length === 2 ? 'neither end is' : `end ${free[0] === 'from' ? 'A' : 'B'} is not`;
    out.push({
      id: id('dangling'), severity: placed ? 'info' : 'warning', rule: 'dangling',
      message: `${what} ${cable.number}: ${which} plugged into anything yet.`,
      fix: placed ? 'Drag the loose end onto a port or onto another cable end, or set the cable to spare.' : undefined,
      cableIds: [cable.id],
    });
  }

  // ---- Each end plugged into a device: the port must exist and the connector must fit it
  const ports: Partial<Record<'from' | 'to', ResolvedPort>> = {};
  for (const e of ['from', 'to'] as const) {
    const end = cable[e];
    if (!end) continue;
    const port = getPort(project, end.deviceId, end.portId);
    if (!port) {
      out.push({ id: id('missing-port', e === 'from' ? '' : ':to'), severity: 'error', rule: 'missing-port', message: `${what} ${cable.number} is attached to a port that no longer exists on the device (device data was edited or re-researched).`, fix: 'Reconnect the cable to the correct port.', cableIds: [cable.id] });
      continue;
    }
    ports[e] = port;
    const dev = project.devices[end.deviceId];
    const conn = endConnector(cable, e);
    if (hasConnectors && conn) {
      const m = connectorsMate(conn, port.connector);
      const label = e === 'from' ? 'source' : 'destination';
      const at = `${cable.number}: end ${e === 'from' ? 'A' : 'B'} at ${deviceLabel(project, dev)} [${port.name}]`;
      if (m === 'no')
        out.push({
          id: id('conn', label), severity: 'error', rule: 'connector-mismatch',
          message: `${at} is ${connectorName(conn)} but the port is ${connectorName(port.connector)} - it will not fit.`,
          fix: `Use a ${connectorName(getConnector(port.connector)?.mates[0])} on that end, or add an adapter.`,
          cableIds: [cable.id], ports: [{ deviceId: end.deviceId, portId: end.portId }],
        });
      else if (m === 'loose')
        out.push({ id: id('conn', label), severity: 'warning', rule: 'connector-mismatch', message: `${at}: ${connectorName(conn)} is a loose fit in ${connectorName(port.connector)}.`, fix: 'Use the exact matching plug size.', cableIds: [cable.id] });
    }
  }

  // ---- Ends plugged into another cable / adapter: the two connectors must mate (checked once per joint)
  for (const e of ['from', 'to'] as const) {
    const j = joinedEnd(project, cable, e);
    if (!j || `${j.cable.id}:${j.end}` < `${cable.id}:${e}`) continue;
    const a = endConnector(cable, e), b = endConnector(j.cable, j.end);
    const m = connectorsMate(a, b);
    const where = `${cable.number} end ${e === 'from' ? 'A' : 'B'} -> ${j.cable.number} end ${j.end === 'from' ? 'A' : 'B'}`;
    if (m === 'no') {
      const ga = getConnector(a)?.gender, gb = getConnector(b)?.gender;
      const sameGender = ga && ga === gb && ga !== 'neutral';
      out.push({
        id: `join:${cable.id}:${e}`, severity: 'error', rule: 'connector-mismatch',
        message: `${where}: ${connectorName(a)} cannot plug into ${connectorName(b)}${sameGender ? ` (both are ${ga})` : ''}.`,
        fix: sameGender ? `Use a gender changer / coupler, or a cable with a ${ga === 'male' ? 'female' : 'male'} end here.` : 'Add an adapter between them, or change one of the connectors.',
        cableIds: [cable.id, j.cable.id],
      });
    } else if (m === 'loose') {
      out.push({ id: `join:${cable.id}:${e}`, severity: 'warning', rule: 'connector-mismatch', message: `${where}: ${connectorName(a)} is a loose fit in ${connectorName(b)}.`, cableIds: [cable.id, j.cable.id] });
    }
  }

  const sig = cableSignal(project, cable);

  // ---- Direct plug-ins (a device's own plug into a port)
  if (cable.kind === 'direct' && ports.from && ports.to) {
    const where = `${cable.number}: ${deviceLabel(project, project.devices[cable.from!.deviceId])} [${ports.from.name}] -> ${deviceLabel(project, project.devices[cable.to!.deviceId])} [${ports.to.name}]`;
    const m = connectorsMate(ports.from.connector, ports.to.connector);
    const ps = [cable.from!, cable.to!].map((x) => ({ deviceId: x.deviceId, portId: x.portId }));
    if (m === 'no')
      out.push({ id: id('conn', 'direct'), severity: 'error', rule: 'connector-mismatch', message: `${where}: ${connectorName(ports.from.connector)} cannot plug directly into ${connectorName(ports.to.connector)}.`, fix: 'Use a cable or an adapter between them.', cableIds: [cable.id], ports: ps });
    else if (m === 'loose')
      out.push({ id: id('conn', 'direct'), severity: 'warning', rule: 'connector-mismatch', message: `${where}: ${connectorName(ports.from.connector)} only fits ${connectorName(ports.to.connector)} loosely - intermittent connection likely.`, cableIds: [cable.id], ports: ps });
  }

  // ---- What links the devices at the two ends of the run: direction, signal, power
  if (lead && run.start && run.end) {
    const fromPort = getPort(project, run.start.deviceId, run.start.portId);
    const toPort = getPort(project, run.end.deviceId, run.end.portId);
    if (fromPort && toPort) out.push(...checkLink(project, cable, run.start, run.end, fromPort, toPort, runIds, sig));
  }

  // ---- Cable type can carry the signal; length
  const ct = getCableType(cable.cableTypeId);
  const named = `${what} ${cable.number}`;
  if (ct && ct.carries.length && cable.kind === 'cable' && sig !== 'other') {
    if (!ct.carries.includes(sig)) {
      const st = getSignal(sig);
      out.push({
        id: id('carries'), severity: 'error', rule: 'cable-carries',
        message: `${named}: a ${ct.name} cannot carry ${st.name}.${ct.notes ? ' ' + ct.notes : ''}`,
        fix: 'Change the cable type, or check which ports this cable really connects.',
        cableIds: [cable.id],
      });
    } else if (ct.caveats?.[sig]) {
      out.push({ id: id('carries'), severity: 'warning', rule: 'cable-carries', message: `${named}: ${ct.caveats[sig]}`, cableIds: [cable.id] });
    }
    if (ct.maxLengthM && cable.lengthM && cable.lengthM > ct.maxLengthM)
      out.push({ id: id('len'), severity: 'warning', rule: 'cable-length', message: `${named}: ${cable.lengthM} m exceeds the recommended ${ct.maxLengthM} m for ${ct.name}.`, fix: ct.notes ?? 'Use an active cable, extender or balanced/digital transport.', cableIds: [cable.id] });
  }
  if (lead && isRun && run.lengthM) {
    const limits = run.segments.map((seg) => getCableType(seg.cable.cableTypeId)).filter((t): t is NonNullable<typeof t> => !!t?.maxLengthM);
    const tightest = limits.sort((p, q) => (p.maxLengthM ?? 0) - (q.maxLengthM ?? 0))[0];
    if (tightest?.maxLengthM && run.lengthM > tightest.maxLengthM)
      out.push({ id: `runlen:${cable.id}`, severity: 'warning', rule: 'cable-length', message: `Cables ${run.segments.map((x) => x.cable.number).join(' + ')} are joined into a ${run.lengthM} m run - longer than the recommended ${tightest.maxLengthM} m for ${tightest.name}.`, fix: tightest.notes ?? 'Use an active extender or a balanced/digital transport for long runs.', cableIds: runIds });
  }
  if (cable.kind === 'cable' && cable.status === 'active' && !cable.lengthM)
    out.push({ id: id('nolen'), severity: 'info', rule: 'missing-length', message: `Cable ${cable.number} has no length recorded (needed for cut lists).`, cableIds: [cable.id] });
  return out;
}

/** Checks between the two device ports a cable (or run of joined cables) links. */
function checkLink(project: Project, cable: Cable, fromEnd: CableEnd, toEnd: CableEnd, fromPort: ResolvedPort, toPort: ResolvedPort, cableIds: Id[], sig: string): Issue[] {
  const out: Issue[] = [];
  const id = (rule: string, extra = '') => `${rule}:${cable.id}${extra}`;
  const fromDev = project.devices[fromEnd.deviceId];
  const toDev = project.devices[toEnd.deviceId];
  const numbers = cableIds.map((c) => project.cables[c]?.number ?? cable.number).join(' + ');
  const where = `${numbers}: ${deviceLabel(project, fromDev)} [${fromPort.name}] -> ${deviceLabel(project, toDev)} [${toPort.name}]`;
  const ports = [fromEnd, toEnd].map((e) => ({ deviceId: e.deviceId, portId: e.portId }));
  const wireless = cable.kind === 'wireless';

  // ---- Direction
  let src = fromPort, dst = toPort;
  if (fromPort.direction === 'in' && toPort.direction === 'out') { src = toPort; dst = fromPort; }
  if (fromPort.direction === 'out' && toPort.direction === 'out' && !wireless)
    out.push({ id: id('direction', 'oo'), severity: 'error', rule: 'direction', message: `${where} connects an OUTPUT to an OUTPUT.`, fix: 'One end must be an input. Outputs driving outputs can damage equipment (and nothing will be heard).', cableIds, ports });
  if (fromPort.direction === 'in' && toPort.direction === 'in')
    out.push({ id: id('direction', 'ii'), severity: 'error', rule: 'direction', message: `${where} connects an INPUT to an INPUT - no signal source.`, fix: 'Connect an output to an input.', cableIds, ports });

  // ---- Signal compatibility
  const comp = compatBetween(src, dst);
  if (comp.level === 'error' || comp.level === 'warning')
    out.push({ id: id('signal'), severity: comp.level, rule: 'signal-mismatch', message: `${where}: ${comp.message}`, fix: comp.fix, cableIds, ports });
  else if (comp.level === 'info' && comp.message)
    out.push({ id: id('signal'), severity: 'info', rule: 'signal-mismatch', message: `${where}: ${comp.message}`, fix: comp.fix, cableIds, ports });

  // ---- DC voltage sanity (DC jack fed by DC output)
  if (src.power?.voltage && dst.power?.voltage && getSignal(sig).family === 'power') {
    const sv = src.power.voltage, dv = dst.power.voltage;
    const tolerance = Math.max(0.5, dv * 0.1);
    if (Math.abs(sv - dv) > tolerance && !(dst.power.voltageMin && dst.power.voltageMax && sv >= dst.power.voltageMin && sv <= dst.power.voltageMax))
      out.push({ id: id('volt'), severity: 'error', rule: 'power-voltage', message: `${where}: supply is ${sv} V but the device expects ${dv} V.`, fix: 'Use the correct power supply - wrong voltage can destroy the device.', cableIds, ports });
    if (src.power.polarity && dst.power.polarity && src.power.polarity !== dst.power.polarity)
      out.push({ id: id('pol'), severity: 'error', rule: 'power-voltage', message: `${where}: DC polarity mismatch (${src.power.polarity} vs ${dst.power.polarity}).`, fix: 'Use a supply with matching polarity or a polarity-reversing lead.', cableIds, ports });
    if (src.power.current && dst.power.current && src.power.current < dst.power.current * 0.95)
      out.push({ id: id('amps'), severity: 'warning', rule: 'power-overload', message: `${where}: supply provides ${src.power.current} A but the device can draw ${dst.power.current} A.`, fix: 'Use a supply rated for at least the device current.', cableIds });
  }

  // ---- PoE
  const isPdNeeding = (p: ResolvedPort) => p.power?.kind === 'poe' && p.power.poeSource === false;
  const isPse = (p: ResolvedPort) => p.power?.kind === 'poe' && p.power.poeSource === true;
  for (const [a, b] of [[fromPort, toPort], [toPort, fromPort]] as const) {
    if (isPdNeeding(a) && !isPse(b) && getSignal(b.signal).family === 'network') {
      const dev = a === fromPort ? fromDev : toDev;
      const m = project.models[dev.modelId];
      if (m?.power?.source === 'poe')
        out.push({ id: id('poe'), severity: 'error', rule: 'poe', message: `${where}: ${deviceLabel(project, dev)} is powered by PoE but the other end does not supply PoE.`, fix: 'Use a PoE/PoE+ switch port or a PoE injector.', cableIds });
    }
  }
  return out;
}

export function validateProject(project: Project): Issue[] {
  const issues: Issue[] = [];
  const idx = buildConnectionIndex(project);

  // ---- cables
  const numbers = new Map<string, Id[]>();
  for (const c of Object.values(project.cables)) {
    issues.push(...validateCable(project, c));
    if (!c.number?.trim())
      issues.push({ id: `unnumbered:${c.id}`, severity: 'error', rule: 'unnumbered', message: 'A cable has no ID number.', fix: 'Use "Renumber cables" or type an ID.', cableIds: [c.id] });
    else {
      const arr = numbers.get(c.number) ?? [];
      arr.push(c.id);
      numbers.set(c.number, arr);
    }
  }
  for (const [num, ids] of numbers) if (ids.length > 1)
    issues.push({ id: `dup:${num}`, severity: 'error', rule: 'duplicate-id', message: `Cable ID ${num} is used ${ids.length} times.`, fix: 'Cable IDs must be unique - renumber one of them.', cableIds: ids });

  // ---- ports & devices
  for (const d of Object.values(project.devices)) {
    const m = project.models[d.modelId];
    const ports = getDevicePorts(project, d);
    let connected = 0;
    for (const p of ports) {
      const cs = (idx.get(portKey(d.id, p.id)) ?? []).filter((c) => c.status !== 'spare');
      if (cs.length) connected++;
      if (cs.length > 1 && !p.multi)
        issues.push({ id: `overuse:${d.id}:${p.id}`, severity: 'error', rule: 'port-overuse', message: `${deviceLabel(project, d)} port "${p.name}" has ${cs.length} cables plugged into it.`, fix: 'A physical socket takes one plug - use a splitter/Y-cable device if intended.', deviceIds: [d.id], cableIds: cs.map((c) => c.id), ports: [{ deviceId: d.id, portId: p.id }] });
    }
    if (d.status === 'active' && ports.length && connected === 0)
      issues.push({ id: `isolated:${d.id}`, severity: 'warning', rule: 'isolated', message: `${deviceLabel(project, d)} has no connections.`, fix: 'Connect it, or mark it as spare/storage.', deviceIds: [d.id] });
    // power input not connected
    if (d.status === 'active' && m && m.power?.source !== 'passive' && m.power?.source !== 'battery' && m.power?.source !== 'phantom') {
      const powerIns = ports.filter((p) => p.direction === 'in' && getSignal(p.signal).family === 'power');
      const anyPowered = powerIns.some((p) => (idx.get(portKey(d.id, p.id)) ?? []).length > 0);
      const poePowered = m.power?.source === 'poe' && ports.some((p) => p.power?.kind === 'poe' && (idx.get(portKey(d.id, p.id)) ?? []).length > 0);
      const usbPowered = m.power?.source === 'usb' && ports.some((p) => (p.signal === 'usb' || p.signal === 'usb-power') && (idx.get(portKey(d.id, p.id)) ?? []).length > 0);
      if (powerIns.length && !anyPowered && !poePowered && !usbPowered)
        issues.push({ id: `nopower:${d.id}`, severity: 'warning', rule: 'no-power', message: `${deviceLabel(project, d)}: power input "${powerIns[0].name}" is not connected.`, fix: 'Draw its power lead to a wall socket, multiplug or UPS (Power layer).', deviceIds: [d.id], ports: [{ deviceId: d.id, portId: powerIns[0].id }] });
    }
    if (m?.origin === 'ai' && m.research?.status === 'done' && !m.research.verifiedAt && m.confidence === 'low')
      issues.push({ id: `research:${m.id}`, severity: 'info', rule: 'research', message: `${deviceLabel(project, d)}: AI found only low-confidence data for ${m.manufacturer} ${m.model}. Check the ports against the real device.`, deviceIds: [d.id] });
    if (m?.research?.status === 'failed')
      issues.push({ id: `researchfail:${d.id}`, severity: 'warning', rule: 'research', message: `${deviceLabel(project, d)}: AI research failed (${m.research.error ?? 'unknown error'}).`, fix: 'Retry research, or define the ports yourself in the device editor.', deviceIds: [d.id] });
  }

  // ---- racks
  for (const r of Object.values(project.racks)) {
    const occupants = Object.values(project.devices).filter((d) => d.rack?.rackId === r.id);
    const occ = new Map<string, Id>();
    for (const d of occupants) {
      const m = project.models[d.modelId];
      const h = Math.max(1, m?.rack?.units ?? 1);
      const u = d.rack!.u;
      if (u < 1 || u + h - 1 > r.units)
        issues.push({ id: `rackbounds:${d.id}`, severity: 'error', rule: 'rack-bounds', message: `${deviceLabel(project, d)} (${h}U at U${u}) does not fit inside ${r.name} (${r.units}U).`, deviceIds: [d.id] });
      const sides = d.rack!.side ? [d.rack!.side] : ['left', 'right'];
      for (let k = u; k < u + h; k++) for (const s of sides) {
        const key = `${d.rack!.face}:${k}:${s}`;
        const other = occ.get(key);
        if (other && other !== d.id) {
          issues.push({ id: `rackcol:${[other, d.id].sort().join(':')}`, severity: 'error', rule: 'rack-collision', message: `${deviceLabel(project, d)} overlaps ${deviceLabel(project, project.devices[other])} in ${r.name} at U${k}.`, deviceIds: [d.id, other] });
          k = u + h; break;
        }
        occ.set(key, d.id);
      }
    }
  }

  // ---- power tree (overloads)
  const tree = computePowerTree(project);
  for (const n of tree.overloaded)
    issues.push({ id: `overload:${n.deviceId}`, severity: n.utilisation > 1 ? 'error' : 'warning', rule: 'power-overload', message: `${deviceLabel(project, project.devices[n.deviceId])} is loaded to ${Math.round(n.utilisation * 100)}% of its rating (${Math.round(n.childrenLoadW)} W of ${Math.round(n.capacityW ?? 0)} W).`, fix: n.utilisation > 1 ? 'Move some loads to another circuit/UPS.' : 'Keep at least 20% headroom.', deviceIds: [n.deviceId] });
  for (const chain of tree.daisyChains)
    issues.push({ id: `daisy:${chain.join(':')}`, severity: 'warning', rule: 'power-overload', message: `Multiplugs are daisy-chained: ${chain.map((id) => project.devices[id]?.tag).join(' -> ')}. This is a fire risk and overloads the first strip.`, fix: 'Feed each multiplug from its own wall socket, or use one longer strip.', deviceIds: chain });

  return issues;
}

export function issueCounts(issues: Issue[]) {
  return {
    error: issues.filter((i) => i.severity === 'error').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
  };
}

export function issuesByCable(issues: Issue[]): Map<Id, Severity> {
  const rank = { error: 3, warning: 2, info: 1 } as const;
  const m = new Map<Id, Severity>();
  for (const i of issues) for (const c of i.cableIds ?? []) {
    const cur = m.get(c);
    if (!cur || rank[i.severity] > rank[cur]) m.set(c, i.severity);
  }
  return m;
}

export function issuesByDevice(issues: Issue[]): Map<Id, Severity> {
  const rank = { error: 3, warning: 2, info: 1 } as const;
  const m = new Map<Id, Severity>();
  for (const i of issues) for (const d of i.deviceIds ?? []) {
    const cur = m.get(d);
    if (!cur || rank[i.severity] > rank[cur]) m.set(d, i.severity);
  }
  return m;
}

export const categoryOf = (project: Project, deviceId: Id) => getCategory(project.models[project.devices[deviceId]?.modelId]?.category);
