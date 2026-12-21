import { describe, expect, it } from 'vitest';
import {
  addDevice, attachEnd, builtinLibrary, cableRun, cableSchedule, connectPorts, createCableChain, createLooseCable, createProject, detachEnd, duplicateCable,
  endConnector, ensureModel, extendCable, getDevicePorts, isCableOnSchematic, joinEnds, mergeProjects, patchSheet, removeCable, repairProject,
  setEndConnector, startCableFromPort, traceSource, validateCable, validateProject, type Project,
} from './index';

function setup() {
  const p = createProject('Cable ends');
  const L = Object.fromEntries(builtinLibrary().map((m) => [m.id, m]));
  const add = (id: string) => {
    ensureModel(p, L[id]);
    return addDevice(p, id);
  };
  const mic = add('gen-mic-dynamic');
  const mixer = add('gen-mixer-analogue-10');
  const micOut = getDevicePorts(p, mic)[0].id;
  const mixIn = getDevicePorts(p, mixer).find((x) => x.direction === 'in' && x.connector === 'combo-xlr-jack' || x.connector === 'xlr3-f')!.id;
  return { p, mic, mixer, micOut, mixIn, add };
}

const errors = (p: Project) => validateProject(p).filter((i) => i.severity === 'error');

describe('cables with free ends', () => {
  it('starts a cable from a port and leaves the far end loose', () => {
    const { p, mic, micOut } = setup();
    const c = startCableFromPort(p, { deviceId: mic.id, portId: micOut }, { x: 500, y: 100 });
    expect(c.from?.deviceId).toBe(mic.id);
    expect(c.from?.connector).toBe('xlr3-f');
    expect(endConnector(c, 'to')).toBe('xlr3-m');
    expect(c.loose?.to).toEqual({ x: 500, y: 100 });
    expect(isCableOnSchematic(p, c)).toBe(true);
    const dangling = validateCable(p, c).find((i) => i.rule === 'dangling');
    expect(dangling?.severity).toBe('info');
  });

  it('bridges a long gap with 4 x 10 m XLR cables joined end to end', () => {
    const { p, mic, mixer, micOut, mixIn } = setup();
    const c1 = startCableFromPort(p, { deviceId: mic.id, portId: micOut }, { x: 300, y: 0 }, { lengthM: 10 });
    const c2 = extendCable(p, { cableId: c1.id, end: 'to' }, { x: 500, y: 0 });
    const c3 = extendCable(p, { cableId: c2.id, end: 'to' }, { x: 700, y: 0 });
    const c4 = extendCable(p, { cableId: c3.id, end: 'to' }, { deviceId: mixer.id, portId: mixIn });
    expect(c2.lengthM).toBe(10);
    expect(endConnector(c2, 'from')).toBe('xlr3-f');
    const run = cableRun(p, c3.id);
    expect(run.segments.map((s) => s.cable.id)).toEqual([c1.id, c2.id, c3.id, c4.id]);
    expect(run.start?.deviceId).toBe(mic.id);
    expect(run.end?.deviceId).toBe(mixer.id);
    expect(run.lengthM).toBe(40);
    expect(errors(p)).toEqual([]);
    // No "missing end" complaints: every end is plugged into something.
    expect(validateProject(p).filter((i) => i.rule === 'dangling')).toEqual([]);
    // The mixer input traces back to the mic through all four cables.
    const trace = traceSource(p, mixer.id, mixIn);
    expect(trace[1]?.deviceId).toBe(mic.id);
    // The patch sheet shows the mic at the far end, and the schedule shows the joins.
    expect(patchSheet(p, mixer.id).rows.some((r) => String(r.to).startsWith(mic.tag))).toBe(true);
    expect(cableSchedule(p).rows.find((r) => r.number === c2.number)?.fromDevice).toBe(`plugged into cable ${c1.number}`);
  });

  it('flags connectors that cannot mate at a join or at a port', () => {
    const { p, mic, micOut } = setup();
    const c1 = startCableFromPort(p, { deviceId: mic.id, portId: micOut }, { x: 300, y: 0 });
    const c2 = extendCable(p, { cableId: c1.id, end: 'to' }, { x: 500, y: 0 });
    expect(errors(p)).toEqual([]);
    // A female 3.5 mm jack on the end that is plugged into a female XLR...
    setEndConnector(p.cables[c1.id], 'to', 'jack-3.5-f');
    const e = errors(p).find((i) => i.rule === 'connector-mismatch');
    expect(e?.message).toMatch(/cannot plug into/);
    // ...and a male XLR end on the mic's male XLR socket.
    setEndConnector(p.cables[c1.id], 'to', 'xlr3-m');
    setEndConnector(p.cables[c1.id], 'from', 'xlr3-m');
    expect(errors(p).some((i) => i.message.includes('will not fit'))).toBe(true);
    expect(c2).toBeTruthy();
  });

  it('builds floating cables, chains and adapters, and plugs them in later', () => {
    const { p, mic, mixer, micOut, mixIn } = setup();
    const chain = createCableChain(p, { count: 3, at: { x: 0, y: 0 }, fromConnector: 'xlr3-f', toConnector: 'xlr3-m', lengthM: 10 });
    expect(chain).toHaveLength(3);
    expect(cableRun(p, chain[0].id).segments).toHaveLength(3);
    const adapter = createLooseCable(p, { kind: 'adapter', at: { x: 0, y: 200 }, fromConnector: 'xlr3-f', toConnector: 'jack-6.35-trs-m' });
    expect(adapter.kind).toBe('adapter');
    expect(adapter.lengthM).toBeUndefined();
    attachEnd(p, chain[0].id, 'from', { deviceId: mic.id, portId: micOut });
    attachEnd(p, chain[2].id, 'to', { deviceId: mixer.id, portId: mixIn });
    expect(p.cables[chain[0].id].from?.connector).toBe('xlr3-f');
    expect(p.cables[chain[0].id].stockEnds?.a).toBeUndefined();
    expect(cableRun(p, chain[1].id).lengthM).toBe(30);
    expect(errors(p)).toEqual([]);
    // Unplug the far end: it keeps its connector and lies where it was dropped.
    detachEnd(p, chain[2].id, 'to', { x: 900, y: 40 });
    expect(endConnector(p.cables[chain[2].id], 'to')).toBe('xlr3-m');
    expect(p.cables[chain[2].id].loose?.to).toEqual({ x: 900, y: 40 });
    // Join the adapter onto the free end.
    joinEnds(p, { cableId: chain[2].id, end: 'to' }, { cableId: adapter.id, end: 'from' });
    expect(cableRun(p, adapter.id).segments).toHaveLength(4);
    expect(errors(p)).toEqual([]);
  });

  it('duplicates a cable with free ends and a new ID; deleting clears joins', () => {
    const { p, mic, micOut } = setup();
    const c1 = startCableFromPort(p, { deviceId: mic.id, portId: micOut }, { x: 300, y: 0 });
    const c2 = extendCable(p, { cableId: c1.id, end: 'to' }, { x: 500, y: 0 });
    const d = duplicateCable(p, c1.id)!;
    expect(d.id).not.toBe(c1.id);
    expect(d.number).not.toBe(c1.number);
    expect(d.from).toBeUndefined();
    expect(endConnector(d, 'from')).toBe('xlr3-f');
    expect(d.loose?.to?.joined).toBeUndefined();
    removeCable(p, c1.id);
    expect(p.cables[c2.id].loose?.from?.joined).toBeUndefined();
  });

  it('repairs joins left dangling by a merge', () => {
    const { p } = setup();
    const [a, b] = createCableChain(p, { count: 2, at: { x: 0, y: 0 }, fromConnector: 'xlr3-f', toConnector: 'xlr3-m' });
    const remote = structuredClone(p);
    delete remote.cables[b.id];
    const merged = mergeProjects(p, p, remote);
    expect(merged.cables[a.id].loose?.to?.joined).toBeUndefined();
    expect(repairProject(structuredClone(p)).cables[a.id].loose?.to?.joined?.cableId).toBe(b.id);
  });

  it('leaves existing port-to-port cables alone', () => {
    const { p, mic, mixer, micOut, mixIn } = setup();
    const c = connectPorts(p, { from: { deviceId: mic.id, portId: micOut }, to: { deviceId: mixer.id, portId: mixIn } });
    expect(c.loose).toBeUndefined();
    expect(cableRun(p, c.id).segments).toHaveLength(1);
    expect(validateCable(p, c).filter((i) => i.rule === 'dangling')).toEqual([]);
  });
});

describe('swapping ends', () => {
  it('keeps joins pointing at the right plug', async () => {
    const { swapCableEnds } = await import('./index');
    const { p } = setup();
    const [a, b] = createCableChain(p, { at: { x: 0, y: 0 }, count: 2, fromConnector: 'xlr3-f', toConnector: 'xlr3-m', lengthM: 10 });
    swapCableEnds(p, b.id);
    expect(p.cables[b.id].loose?.to?.joined).toEqual({ cableId: a.id, end: 'to' });
    expect(p.cables[a.id].loose?.to?.joined).toEqual({ cableId: b.id, end: 'to' });
    expect(endConnector(p.cables[b.id], 'from')).toBe('xlr3-m');
    expect(cableRun(p, a.id).segments.length).toBe(2);
  });
});
