import { describe, expect, it } from 'vitest';
import {
  addDevice, adviseDesign, builtinLibrary, cableSchedule, connectPorts, connectorsMate, createProject, cutList, ensureModel,
  normalizeDeviceSpec, powerReport, resolveConnectorId, signalCompatibility, validateProject, bomReport, planCableRenumber,
  mergeProjects, removeDevice,
} from './index';

const lib = () => Object.fromEntries(builtinLibrary().map((m) => [m.id, m]));

function setup() {
  const p = createProject('Test church');
  const L = lib();
  const add = (id: string, name?: string) => {
    ensureModel(p, L[id]);
    return addDevice(p, id, { name });
  };
  return { p, add };
}

describe('catalogues', () => {
  it('mates IEC couplers correctly', () => {
    expect(connectorsMate('iec-c13', 'iec-c14')).toBe('ok');
    expect(connectorsMate('iec-c15', 'iec-c14')).toBe('ok');
    expect(connectorsMate('iec-c13', 'iec-c16')).toBe('no');
    expect(connectorsMate('sans164-5-plug', 'sans164-2-socket')).toBe('ok');
    expect(connectorsMate('sans164-5-plug', 'sans164-1-socket')).toBe('no');
    expect(connectorsMate('dc-5.5x2.5-plug', 'dc-5.5x2.1-jack')).toBe('loose');
  });
  it('resolves loose connector names', () => {
    expect(resolveConnectorId('Kettle plug')).toBe('iec-c13');
    expect(resolveConnectorId('XLR female')).toBe('xlr3-f');
    expect(resolveConnectorId('Europlug')).toBe('sans164-5-plug');
    expect(resolveConnectorId('figure 8')).toBe('iec-c7');
  });
  it('flags signal mismatches', () => {
    expect(signalCompatibility('dante', 'audio-line').level).toBe('error');
    expect(signalCompatibility('audio-mic', 'audio-line').level).toBe('warning');
    expect(signalCompatibility('displayport', 'hdmi').level).toBe('info');
    expect(signalCompatibility('hdmi', 'displayport').level).toBe('error');
    expect(signalCompatibility('vga', 'audio-line').level).toBe('error');
  });
});

describe('builtin library', () => {
  it('normalises every template with unique port ids and layouts', () => {
    for (const m of builtinLibrary()) {
      const ids = new Set(m.ports.map((x) => x.id));
      expect(ids.size, m.id).toBe(m.ports.length);
      for (const port of m.ports) expect(port.layout, `${m.id}/${port.id}`).toBeTruthy();
    }
  });
});

describe('connections & validation', () => {
  it('auto-numbers cables and detects a VGA cable carrying audio', () => {
    const { p, add } = setup();
    const pc = add('gen-desktop-pc');
    const spk = add('gen-speaker-active');
    const c = connectPorts(p, { from: { deviceId: pc.id, portId: 'line-out-green' }, to: { deviceId: spk.id, portId: 'input-2-rca-l-r' }, cableTypeId: 'vga' });
    expect(c.number).toBe('A-001');
    const issues = validateProject(p);
    expect(issues.some((i) => i.rule === 'cable-carries' && i.cableIds?.includes(c.id))).toBe(true);
  });

  it('uses a plain XLR cable from an XLR output into a combo input', () => {
    const { p, add } = setup();
    const mix = add('gen-mixer-digital-16');
    const spk = add('gen-speaker-active');
    const c = connectPorts(p, { from: { deviceId: mix.id, portId: 'main-out-l' }, to: { deviceId: spk.id, portId: 'input-1-combo' } });
    expect([c.from?.connector, c.to?.connector]).toEqual(['xlr3-f', 'xlr3-m']);
    expect(c.cableTypeId).toBe('xlr-mic');
    expect(validateProject(p).filter((i) => i.cableIds?.includes(c.id) && i.severity !== 'info')).toEqual([]);
  });

  it('detects output-to-output and duplicate IDs', () => {
    const { p, add } = setup();
    const a = add('gen-mic-dynamic');
    const b = add('gen-mic-dynamic');
    const c1 = connectPorts(p, { from: { deviceId: a.id, portId: 'output' }, to: { deviceId: b.id, portId: 'output' } });
    const c2 = connectPorts(p, { from: { deviceId: a.id, portId: 'output' }, to: { deviceId: b.id, portId: 'output' }, number: c1.number });
    const rules = validateProject(p).map((i) => i.rule);
    expect(rules).toContain('direction');
    expect(rules).toContain('duplicate-id');
    expect(rules).toContain('port-overuse');
    expect(c2.number).toBe(c1.number);
  });

  it('uses direct connections for plug-in adapters and captive leads', () => {
    const { p, add } = setup();
    const strip = add('gen-multiplug-4');
    const wall = add('gen-wall-double-combo');
    const c = connectPorts(p, { from: { deviceId: strip.id, portId: 'plug-lead' }, to: { deviceId: wall.id, portId: 'socket-1-large' } });
    expect(c.kind).toBe('direct');
    expect(c.from?.deviceId).toBe(wall.id); // oriented output -> input
  });

  it('advises moving a DI box from a mic to an instrument', () => {
    const { p, add } = setup();
    const mic = add('gen-mic-dynamic', 'Vocal 1');
    const di = add('gen-di-passive');
    const gtr = add('gen-guitar-acoustic', 'Guitar');
    const snake = add('gen-snake-16-4');
    // Wrong: mic into DI via adapter cable, guitar straight into the snake
    connectPorts(p, { from: { deviceId: mic.id, portId: 'output' }, to: { deviceId: di.id, portId: 'input' }, fromConnector: 'xlr3-f', toConnector: 'jack-6.35-ts-m' });
    connectPorts(p, { from: { deviceId: gtr.id, portId: 'output-jack' }, to: { deviceId: snake.id, portId: 'stage-in-1' }, lengthM: 8 });
    const s = adviseDesign(p);
    expect(s[0].id.startsWith('move-di')).toBe(true);
  });

  it('computes power tree loads and catches daisy-chained strips', () => {
    const { p, add } = setup();
    const wall = add('gen-wall-double-combo');
    const s1 = add('gen-multiplug-4');
    const s2 = add('gen-multiplug-4');
    const proj = add('gen-projector');
    connectPorts(p, { from: { deviceId: wall.id, portId: 'socket-1-large' }, to: { deviceId: s1.id, portId: 'plug-lead' } });
    connectPorts(p, { from: { deviceId: s1.id, portId: 'socket-1-large' }, to: { deviceId: s2.id, portId: 'plug-lead' } });
    connectPorts(p, { from: { deviceId: s2.id, portId: 'socket-1-large' }, to: { deviceId: proj.id, portId: 'mains-in' }, fromConnector: 'sans164-1-plug', toConnector: 'iec-c13', lengthM: 2 });
    const r = powerReport(p);
    expect(r.tree.nodes.get(wall.id)!.childrenLoadW).toBe(250);
    expect(validateProject(p).some((i) => i.message.includes('daisy-chained'))).toBe(true);
  });

  it('produces reports', () => {
    const { p, add } = setup();
    const mic = add('gen-mic-dynamic');
    const snake = add('gen-snake-16-4');
    connectPorts(p, { from: { deviceId: mic.id, portId: 'output' }, to: { deviceId: snake.id, portId: 'stage-in-1' }, lengthM: 10 });
    expect(cableSchedule(p).rows).toHaveLength(1);
    expect(cutList(p).rows[0].total).toBe(10);
    const bom = bomReport(p).rows;
    expect(bom).toHaveLength(3); // mic, snake, and the 10 m XLR cable
    expect(bom.find((r) => String(r.model).startsWith('Balanced mic/line cable (XLR-XLR), 10 m'))?.tags).toBe('A-001');
    expect(Object.values(planCableRenumber(p))).toEqual(['A-001']);
  });
});

describe('AI spec normalisation', () => {
  it('maps loose AI output onto the catalogue', () => {
    const m = normalizeDeviceSpec({
      found: true, manufacturer: 'Allen & Heath', model: 'ZED-24', category: 'mixer', confidence: 'high',
      ports: [
        { name: 'Mic 1', direction: 'in', signal: 'audio-mic', connector: 'XLR female', face: 'top', x: 0.05, y: 0.1 },
        { name: 'Mic 1', direction: 'in', signal: 'audio-line', connector: 'jack-6.35-f', face: 'top' },
        { name: 'Mains', direction: 'in', signal: 'ac-mains', connector: 'kettle inlet' },
      ],
    });
    expect(m.ports.map((x) => x.id)).toEqual(['mic-1', 'mic-1-2', 'mains']);
    expect(m.ports[0].connector).toBe('xlr3-f');
    expect(m.ports[2].connector).toBe('iec-c14');
    expect(m.ports.every((x) => x.layout)).toBe(true);
  });
});

describe('connector names from AI answers', () => {
  it('keeps sockets as sockets and plugs as plugs', () => {
    expect(resolveConnectorId('jack-6.35-trs-f')).toBe('jack-6.35-f');
    expect(resolveConnectorId('jack-6.35-trs-m')).toBe('jack-6.35-trs-m');
    expect(resolveConnectorId('XLR female')).toBe('xlr3-f');
    expect(resolveConnectorId('dc barrel 5.5x2.1 plug')).toBe('dc-5.5x2.1-plug');
    expect(resolveConnectorId('IEC C14 inlet')).toBe('iec-c14');
    expect(resolveConnectorId('xlr-combo-f')).toBe('combo-xlr-jack');
  });
});

describe('combining two computers\' edits (cloud sync)', () => {
  const copy = <T>(x: T): T => structuredClone(x);

  it('keeps changes made to different things on each side', () => {
    const { p, add } = setup();
    const mix = add('gen-mixer-digital-16');
    const spk = add('gen-speaker-active');
    const base = copy(p);
    const here = copy(base);
    const there = copy(base);
    here.devices[mix.id].name = 'FOH desk';
    here.name = 'Main sanctuary';
    there.devices[spk.id].notes = 'Left of stage';
    connectPorts(there, { from: { deviceId: mix.id, portId: 'main-out-l' }, to: { deviceId: spk.id, portId: 'input-1-combo' } });
    const m = mergeProjects(base, here, there);
    expect(m.devices[mix.id].name).toBe('FOH desk');
    expect(m.name).toBe('Main sanctuary');
    expect(m.devices[spk.id].notes).toBe('Left of stage');
    expect(Object.keys(m.cables)).toHaveLength(1);
  });

  it('lets this computer win when both changed the same value', () => {
    const { p, add } = setup();
    const mix = add('gen-mixer-digital-16');
    const base = copy(p);
    const here = copy(base);
    const there = copy(base);
    here.devices[mix.id].name = 'Mine';
    there.devices[mix.id].name = 'Theirs';
    there.devices[mix.id].serialNumber = 'S123';
    const m = mergeProjects(base, here, there);
    expect(m.devices[mix.id].name).toBe('Mine');
    expect(m.devices[mix.id].serialNumber).toBe('S123');
  });

  it('drops a cable someone added to a device deleted elsewhere, and keeps models still in use', () => {
    const { p, add } = setup();
    const mic = add('gen-mic-dynamic');
    const mix = add('gen-mixer-digital-16');
    const base = copy(p);
    const here = copy(base);
    const there = copy(base);
    removeDevice(here, mic.id); // also removes the mic model from this copy
    connectPorts(there, { from: { deviceId: mic.id, portId: 'output' }, to: { deviceId: mix.id, portId: Object.values(there.models).find((x) => x.id === 'gen-mixer-digital-16')!.ports[0].id } });
    const mic2 = addDevice(there, 'gen-mic-dynamic');
    const m = mergeProjects(base, here, there);
    expect(m.devices[mic.id]).toBeUndefined();
    expect(Object.keys(m.cables)).toHaveLength(0);
    expect(m.devices[mic2.id]).toBeDefined();
    expect(m.models['gen-mic-dynamic']).toBeDefined();
  });

  it('returns this computer\'s copy unchanged when nothing differs', () => {
    const { p } = setup();
    const base = copy(p);
    const here = copy(base);
    expect(mergeProjects(base, here, copy(base))).toBe(here);
  });
});
