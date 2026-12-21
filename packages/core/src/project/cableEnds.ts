/**
 * Cables with free ends: drawing a cable into empty space, plugging cables into
 * each other (4 x 10 m XLR to cross a 40 m room), adapters, unplugging and
 * moving ends. Like ops.ts these mutate the project passed in (plain object or
 * immer draft).
 */
import type { Cable, CableEndKey, CableStatus, Id, Project } from '../model/types';
import { defaultMate, getConnector } from '../catalog/connectors';
import { getCableType, suggestCableType } from '../catalog/cableTypes';
import { familyOfConnector } from '../catalog/connectorFamilies';
import { cableSignal, endConnector, getPort, newId, nowIso, otherEnd, setEndConnector } from './project';
import { nextCableNumber } from './numbering';

export type XY = { x: number; y: number };
export type PortRef = { deviceId: Id; portId: Id };
export type EndRef = { cableId: Id; end: CableEndKey };

const round = (p: XY): XY => ({ x: Math.round(p.x), y: Math.round(p.y) });

/**
 * The connector for the far end of a new cable, given the near one: the other
 * end of the usual cable of that type (XLR female -> XLR male, HDMI -> HDMI),
 * else the male of the same family for a female near end, else the same.
 */
export function farConnectorFor(near: string | undefined, signal?: string, cableTypeId?: string): string | undefined {
  if (!near) return undefined;
  const ct = getCableType(cableTypeId) ?? getCableType(suggestCableType(signal, near));
  if (ct?.ends) {
    if (ct.ends[0] === near) return ct.ends[1];
    if (ct.ends[1] === near) return ct.ends[0];
  }
  const fam = familyOfConnector(near);
  if (fam?.variant.gender === 'female') return fam.family.variants.find((v) => v.gender === 'male')?.connector ?? near;
  return near;
}

/** Remove the join on one end (both sides), leaving the end where it lies. */
export function separateEnd(p: Project, cableId: Id, end: CableEndKey) {
  const c = p.cables[cableId];
  const j = c?.loose?.[end]?.joined;
  if (!c || !j) return;
  delete c.loose![end]!.joined;
  const o = p.cables[j.cableId]?.loose?.[j.end];
  if (o?.joined?.cableId === cableId && o.joined.end === end) delete o.joined;
}

/** Pull two joined ends a little apart so both are visible. */
export function separateEnds(p: Project, cableId: Id, end: CableEndKey, gap = 26) {
  const c = p.cables[cableId];
  const j = c?.loose?.[end]?.joined;
  separateEnd(p, cableId, end);
  const mine = c?.loose?.[end];
  const theirs = j ? p.cables[j.cableId]?.loose?.[j.end] : undefined;
  if (mine && theirs) {
    mine.x -= gap / 2;
    theirs.x += gap / 2;
  }
}

/** Forget every join to or from a cable (before deleting it). */
export function clearJoins(p: Project, cableId: Id) {
  for (const e of ['from', 'to'] as const) separateEnd(p, cableId, e);
}

function tidyLoose(c: Cable) {
  if (c.loose && !c.loose.from && !c.loose.to) delete c.loose;
}

/** Plug one end of a cable into a device port. */
export function attachEnd(p: Project, cableId: Id, end: CableEndKey, port: PortRef) {
  const c = p.cables[cableId];
  if (!c) return;
  const conn = endConnector(c, end);
  separateEnd(p, cableId, end);
  if (c.loose) delete c.loose[end];
  tidyLoose(c);
  c[end] = { deviceId: port.deviceId, portId: port.portId };
  const pd = getPort(p, port.deviceId, port.portId);
  setEndConnector(c, end, conn ?? (c.kind === 'cable' || c.kind === 'adapter' ? defaultMate(pd?.connector, pd?.signal) : undefined));
  c.updatedAt = nowIso();
}

/** Unplug one end of a cable and leave it lying at `at` on the schematic. */
export function detachEnd(p: Project, cableId: Id, end: CableEndKey, at: XY) {
  const c = p.cables[cableId];
  if (!c) return;
  const conn = endConnector(c, end);
  separateEnd(p, cableId, end);
  delete c[end];
  c.loose = { ...(c.loose ?? {}), [end]: round(at) };
  setEndConnector(c, end, conn);
  if (c.kind === 'direct') c.kind = 'cable';
  c.updatedAt = nowIso();
}

/** Move a loose end (and the end it is plugged into, if any). */
export function moveLooseEnd(p: Project, cableId: Id, end: CableEndKey, at: XY) {
  const le = p.cables[cableId]?.loose?.[end];
  if (!le) return;
  const xy = round(at);
  Object.assign(le, xy);
  const j = le.joined;
  const o = j ? p.cables[j.cableId]?.loose?.[j.end] : undefined;
  if (o) Object.assign(o, xy);
}

/** Plug two cable ends into each other. Both must be free (not on a device). */
export function joinEnds(p: Project, a: EndRef, b: EndRef, at?: XY): boolean {
  const ca = p.cables[a.cableId], cb = p.cables[b.cableId];
  if (!ca || !cb || (a.cableId === b.cableId && a.end === b.end)) return false;
  for (const [c, r] of [[ca, a], [cb, b]] as const) {
    if (c[r.end]) detachEnd(p, c.id, r.end, at ?? { x: 0, y: 0 });
    separateEnd(p, c.id, r.end);
  }
  const la = ca.loose?.[a.end], lb = cb.loose?.[b.end];
  const xy = round(at ?? la ?? lb ?? { x: 0, y: 0 });
  ca.loose = { ...(ca.loose ?? {}), [a.end]: { ...xy, joined: { cableId: b.cableId, end: b.end } } };
  cb.loose = { ...(cb.loose ?? {}), [b.end]: { ...xy, joined: { cableId: a.cableId, end: a.end } } };
  ca.updatedAt = cb.updatedAt = nowIso();
  return true;
}

export interface NewCableOptions {
  kind?: 'cable' | 'adapter';
  fromConnector?: string;
  toConnector?: string;
  cableTypeId?: string;
  lengthM?: number;
  label?: string;
  color?: string;
  colorName?: string;
  status?: CableStatus;
  notes?: string;
  signal?: string;
  number?: string;
  manufacturer?: string;
  model?: string;
}

function baseCable(p: Project, o: NewCableOptions): Cable {
  const t = nowIso();
  const kind = o.kind ?? 'cable';
  const c: Cable = {
    id: newId('cbl'),
    number: '',
    label: o.label || undefined,
    kind,
    signal: o.signal || undefined,
    cableTypeId: kind === 'adapter' ? 'adapter' : o.cableTypeId || suggestCableType(o.signal, o.fromConnector, o.toConnector),
    lengthM: kind === 'adapter' ? undefined : o.lengthM,
    color: o.color || undefined,
    colorName: o.colorName || undefined,
    manufacturer: o.manufacturer || undefined,
    model: o.model || undefined,
    status: o.status ?? 'active',
    notes: o.notes || undefined,
    createdAt: t,
    updatedAt: t,
  };
  if (o.fromConnector || o.toConnector) c.stockEnds = { a: o.fromConnector || undefined, b: o.toConnector || undefined };
  return c;
}

function finish(p: Project, c: Cable, number?: string): Cable {
  if (c.stockEnds && !c.stockEnds.a && !c.stockEnds.b) delete c.stockEnds;
  c.number = number || nextCableNumber(p, c);
  p.cables[c.id] = c;
  return c;
}

/** A new cable or adapter lying on the schematic with both ends free. */
export function createLooseCable(p: Project, o: NewCableOptions & { at: XY; span?: number }): Cable {
  const c = baseCable(p, o);
  const span = o.span ?? (c.kind === 'adapter' ? 90 : 220);
  c.loose = { from: round(o.at), to: round({ x: o.at.x + span, y: o.at.y }) };
  return finish(p, c, o.number);
}

/**
 * Several cables plugged into each other in a row (e.g. 4 x 10 m XLR), laid out left to right.
 * Returns them in order.
 */
export function createCableChain(p: Project, o: NewCableOptions & { at: XY; count: number; span?: number }): Cable[] {
  const span = o.span ?? 200;
  const out: Cable[] = [];
  for (let i = 0; i < Math.max(1, o.count); i++) {
    const c = createLooseCable(p, { ...o, at: { x: o.at.x + i * span, y: o.at.y }, span, number: undefined });
    const prev = out[out.length - 1];
    if (prev) joinEnds(p, { cableId: prev.id, end: 'to' }, { cableId: c.id, end: 'from' }, prev.loose!.to);
    out.push(c);
  }
  return out;
}

/** Drag from a device port and let go in empty space: a cable from that port whose other end lies loose at `at`. */
export function startCableFromPort(p: Project, port: PortRef, at: XY, o: NewCableOptions = {}): Cable {
  const pd = getPort(p, port.deviceId, port.portId);
  if (!pd) throw new Error(`Port "${port.portId}" not found`);
  const near = defaultMate(pd.connector, pd.signal);
  const signal = pd.signal;
  const ctId = o.cableTypeId ?? suggestCableType(signal, near);
  const far = farConnectorFor(near, signal, ctId);
  // A cable drawn out of an input arrives there: keep 'from' as the source side.
  const intoInput = pd.direction === 'in';
  const c = baseCable(p, { ...o, cableTypeId: ctId, fromConnector: intoInput ? far : near, toConnector: intoInput ? near : far });
  const portEnd: CableEndKey = intoInput ? 'to' : 'from';
  c[portEnd] = { deviceId: port.deviceId, portId: port.portId, connector: near };
  c.loose = { [otherEnd(portEnd)]: round(at) };
  c.stockEnds = portEnd === 'from' ? { b: far } : { a: far };
  return finish(p, c, o.number);
}

/**
 * Drag from a cable's free end: a new cable plugged into that end, going to a device port or
 * lying loose at a point. It copies the type and length of the cable it extends.
 */
export function extendCable(p: Project, from: EndRef, to: PortRef | XY, o: NewCableOptions = {}): Cable {
  const src = p.cables[from.cableId];
  if (!src) throw new Error('Cable not found');
  const srcConn = endConnector(src, from.end);
  const signal = cableSignal(p, src);
  const near = srcConn ? defaultMate(srcConn, signal) ?? srcConn : undefined;
  const ctId = o.cableTypeId ?? (src.kind === 'cable' ? src.cableTypeId : undefined) ?? suggestCableType(signal, near);
  const toPort = 'deviceId' in to ? getPort(p, to.deviceId, to.portId) : undefined;
  if ('deviceId' in to && !toPort) throw new Error(`Port "${to.portId}" not found`);
  const far = toPort ? defaultMate(toPort.connector, toPort.signal) : farConnectorFor(near, signal, ctId);
  // Continue in the same direction: extending the 'to' end goes downstream.
  const joinEnd: CableEndKey = from.end === 'to' ? 'from' : 'to';
  const farEnd = otherEnd(joinEnd);
  const c = baseCable(p, {
    ...o,
    cableTypeId: ctId,
    lengthM: o.lengthM ?? (src.kind === 'cable' ? src.lengthM : undefined),
    signal: o.signal ?? src.signal,
    fromConnector: joinEnd === 'from' ? near : far,
    toConnector: joinEnd === 'to' ? near : far,
  });
  const srcAt = src.loose?.[from.end] ?? { x: 0, y: 0 };
  if (toPort && 'deviceId' in to) {
    c[farEnd] = { deviceId: to.deviceId, portId: to.portId, connector: far };
    c.stockEnds = joinEnd === 'from' ? { a: near } : { b: near };
    c.loose = {};
  } else {
    c.loose = { [farEnd]: round(to as XY) };
  }
  finish(p, c, o.number);
  // Detached from a device? (dragging from an end on a port is not offered, but be safe)
  if (src[from.end]) detachEnd(p, src.id, from.end, srcAt);
  joinEnds(p, from, { cableId: c.id, end: joinEnd }, src.loose?.[from.end] ?? srcAt);
  return c;
}

/**
 * A copy of a cable (new ID). Its ends are loose (a port takes one plug), placed at `at`
 * when given, else next to the original.
 */
export function duplicateCable(p: Project, cableId: Id, at?: { from?: XY; to?: XY }, offset: XY = { x: 30, y: 40 }): Cable | undefined {
  const src = p.cables[cableId];
  if (!src) return undefined;
  const t = nowIso();
  const c: Cable = JSON.parse(JSON.stringify(src));
  c.id = newId('cbl');
  c.createdAt = c.updatedAt = t;
  const guess = (e: CableEndKey): XY => {
    const le = src.loose?.[e];
    if (le) return { x: le.x + offset.x, y: le.y + offset.y };
    const d = src[e] ? p.devices[src[e]!.deviceId] : undefined;
    return d ? { x: d.position.x + (e === 'from' ? 260 : -60) + offset.x, y: d.position.y + offset.y } : { x: offset.x, y: offset.y };
  };
  const stock = { a: endConnector(src, 'from'), b: endConnector(src, 'to') };
  delete c.from;
  delete c.to;
  c.stockEnds = stock;
  c.loose = { from: round(at?.from ?? guess('from')), to: round(at?.to ?? guess('to')) };
  if (c.kind === 'direct') c.kind = 'adapter';
  c.number = '';
  return finish(p, c);
}

/** Put a stock cable (no ends drawn) on the schematic so it can be plugged in. */
export function placeCableOnSchematic(p: Project, cableId: Id, at: XY) {
  const c = p.cables[cableId];
  if (!c) return;
  const span = c.kind === 'adapter' ? 90 : 220;
  c.loose ??= {};
  if (!c.from && !c.loose.from) c.loose.from = round(at);
  if (!c.to && !c.loose.to) c.loose.to = round({ x: at.x + span, y: at.y });
  c.updatedAt = nowIso();
}

/** Short description of an end's connector for labels: "XLR 3-pin female". */
export function endConnectorName(c: Cable, end: CableEndKey): string {
  return getConnector(endConnector(c, end))?.name ?? 'connector not set';
}

/** Swap a cable's ends (A becomes B), keeping what each plug is plugged into. */
export function swapCableEnds(p: Project, cableId: Id) {
  const c = p.cables[cableId];
  if (!c) return;
  [c.from, c.to] = [c.to, c.from];
  if (!c.from) delete c.from;
  if (!c.to) delete c.to;
  if (c.stockEnds) c.stockEnds = { a: c.stockEnds.b, b: c.stockEnds.a };
  if (c.loose) {
    const remap = (e: CableEndKey) => {
      const le = c.loose![e];
      if (!le) return undefined;
      const j = le.joined;
      if (j && j.cableId === cableId) return { ...le, joined: { cableId, end: otherEnd(j.end) } };
      // The plug it is pushed into now meets the other end name.
      const o = j ? p.cables[j.cableId]?.loose?.[j.end] : undefined;
      if (o?.joined?.cableId === cableId) o.joined.end = otherEnd(e);
      return { ...le };
    };
    const from = remap('to'), to = remap('from');
    c.loose = {};
    if (from) c.loose.from = from;
    if (to) c.loose.to = to;
  }
  c.updatedAt = nowIso();
}
