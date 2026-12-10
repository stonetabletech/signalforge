/**
 * Deterministic design advisor: fast, offline, explainable rules that look at the
 * whole system (not just one cable) and suggest improvements. The AI advisor
 * (server) builds on top of these with holistic reasoning and pricing.
 */
import type { Cable, DeviceInstance, Id, Project } from '../model/types';
import { getCategory } from '../catalog/categories';
import { getSignal } from '../catalog/signals';
import { getConnector } from '../catalog/connectors';
import { buildConnectionIndex, cableSignal, deviceLabel, getDevicePorts, getPort, portKey } from '../project/project';
import { computePowerTree } from '../reports/power';

export interface Suggestion {
  id: string;
  kind: 'improve' | 'redundancy' | 'missing' | 'safety' | 'upgrade' | 'simplify';
  impact: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  deviceIds?: Id[];
  cableIds?: Id[];
}

const role = (p: Project, d: DeviceInstance | undefined) => (d ? getCategory(p.models[d.modelId]?.category).role : undefined);

function otherEnd(c: Cable, deviceId: Id, portId: Id) {
  if (!c.from || !c.to) return undefined;
  return c.from.deviceId === deviceId && c.from.portId === portId ? c.to : c.from;
}

export function adviseDesign(project: Project): Suggestion[] {
  const out: Suggestion[] = [];
  const idx = buildConnectionIndex(project);
  const devices = Object.values(project.devices).filter((d) => d.status === 'active');
  const L = (d: DeviceInstance | undefined) => deviceLabel(project, d);

  // ---------------------------------------------------------------- DI box placement
  const diOnMic: { di: DeviceInstance; mic: DeviceInstance }[] = [];
  const instrumentsWithoutDi: { inst: DeviceInstance; dest: DeviceInstance; cable: Cable }[] = [];
  for (const d of devices) {
    const r = role(project, d);
    if (r === 'di') {
      for (const p of getDevicePorts(project, d).filter((x) => x.direction === 'in' && getSignal(x.signal).family === 'audio')) {
        for (const c of idx.get(portKey(d.id, p.id)) ?? []) {
          const o = otherEnd(c, d.id, p.id);
          const od = o ? project.devices[o.deviceId] : undefined;
          if (od && role(project, od) === 'mic') diOnMic.push({ di: d, mic: od });
        }
      }
    }
    if (r === 'instrument') {
      for (const p of getDevicePorts(project, d).filter((x) => x.direction !== 'in' && getSignal(x.signal).family === 'audio')) {
        for (const c of idx.get(portKey(d.id, p.id)) ?? []) {
          const o = otherEnd(c, d.id, p.id);
          const od = o ? project.devices[o.deviceId] : undefined;
          const op = o ? getPort(project, o.deviceId, o.portId) : undefined;
          const oroleCat = od ? project.models[od.modelId]?.category : undefined;
          const unbalanced = ['jack-6.35-ts-m', 'jack-6.35-f'].includes(p.connector) || p.signal === 'audio-instrument' || p.signal === 'audio-consumer';
          const destIsDiLike = role(project, od) === 'di' || oroleCat === 'instrument-amp' || oroleCat === 'pedal' || op?.signal === 'audio-instrument';
          if (od && unbalanced && !destIsDiLike) instrumentsWithoutDi.push({ inst: d, dest: od, cable: c });
        }
      }
    }
  }
  const pairs = Math.min(diOnMic.length, instrumentsWithoutDi.length);
  for (let i = 0; i < pairs; i++) {
    const { di, mic } = diOnMic[i];
    const { inst, dest, cable } = instrumentsWithoutDi[i];
    out.push({
      id: `move-di:${di.id}:${inst.id}`,
      kind: 'improve', impact: 'high',
      title: `Move DI box ${di.tag} from ${mic.tag} to ${inst.tag}`,
      detail:
        `${L(mic)} is a microphone - it already produces a low-impedance, balanced signal on an XLR, which is exactly what the mixer's mic input wants, so a DI box adds nothing (and a passive DI in that path can even lose level). ` +
        `${L(inst)} on the other hand is plugged straight into ${L(dest)} with an unbalanced cable (${cable.number}). Instrument pickups are high-impedance and unbalanced: over a long run they lose top-end, pick up hum and buzz, and load the pickups. ` +
        `Putting ${di.tag} on ${inst.tag} converts it to a balanced mic-level signal (with a ground-lift to kill hum), so it can travel down the snake cleanly. Plug the mic straight into its mixer/stage-box channel.`,
      deviceIds: [di.id, mic.id, inst.id], cableIds: [cable.id],
    });
  }
  for (const { di, mic } of diOnMic.slice(pairs))
    out.push({
      id: `di-on-mic:${di.id}`, kind: 'redundancy', impact: 'medium',
      title: `DI box ${di.tag} is not needed on microphone ${mic.tag}`,
      detail: `Microphones already output a balanced, low-impedance signal on XLR. A DI box is for instruments, keyboards, laptops/phones and other unbalanced line or Hi-Z sources. Free ${di.tag} up for an instrument or playback device and plug ${mic.tag} straight into a mic input.`,
      deviceIds: [di.id, mic.id],
    });
  for (const { inst, dest, cable } of instrumentsWithoutDi.slice(pairs))
    out.push({
      id: `need-di:${inst.id}`, kind: 'improve', impact: cable.lengthM && cable.lengthM > 5 ? 'high' : 'medium',
      title: `Add a DI box for ${inst.tag}`,
      detail: `${L(inst)} feeds ${L(dest)} over an unbalanced cable${cable.lengthM ? ` (${cable.lengthM} m)` : ''}. A DI box (an inexpensive passive DI is fine for keyboards and active pickups; use an active DI for passive guitar/bass pickups) gives a balanced, hum-free signal at the right level for a mic input and lets you run it through the stage snake.`,
      deviceIds: [inst.id, dest.id], cableIds: [cable.id],
    });

  // ---------------------------------------------------------------- Cable-level improvements
  const powerTree = computePowerTree(project);
  const rootOf = (id: Id) => {
    let cur = powerTree.nodes.get(id);
    for (let i = 0; i < 30 && cur?.parentId; i++) cur = powerTree.nodes.get(cur.parentId);
    return cur?.deviceId;
  };
  for (const c of Object.values(project.cables)) {
    if (!c.from || !c.to || c.status !== 'active') continue;
    const sig = getSignal(cableSignal(project, c));
    const len = c.lengthM ?? 0;
    const fd = project.devices[c.from.deviceId];
    const td = project.devices[c.to.deviceId];
    if ((sig.id === 'audio-consumer' || sig.id === 'audio-instrument') && len > 6)
      out.push({ id: `unbal-long:${c.id}`, kind: 'improve', impact: 'medium', title: `Long unbalanced audio run ${c.number} (${len} m)`, detail: `${sig.name} over ${len} m of unbalanced cable will pick up hum and RF and lose high frequencies. Convert it to balanced at the source with a DI box (stereo DI for a laptop/phone) and run it as mic/line on XLR.`, cableIds: [c.id], deviceIds: [fd.id, td.id] });
    if (sig.id === 'hdmi' && len > 15)
      out.push({ id: `hdmi-long:${c.id}`, kind: 'upgrade', impact: 'high', title: `HDMI run ${c.number} is ${len} m - unreliable`, detail: 'Passive HDMI is unreliable beyond ~10-15 m (sparkles, drop-outs, no picture at 4K). Use an active optical (fibre) HDMI cable, an HDBaseT extender over Cat6, or convert to SDI.', cableIds: [c.id] });
    if (sig.id === 'vga')
      out.push({ id: `vga:${c.id}`, kind: 'upgrade', impact: 'medium', title: `VGA link ${c.number} limits picture quality`, detail: `VGA is analogue: it softens text, can show ghosting/shimmer on long runs, and carries no audio. If both ends support it, an HDMI (or HDMI-over-Cat6) link will give a noticeably sharper projected image for little money.`, cableIds: [c.id], deviceIds: [fd.id, td.id] });
    if ((sig.family === 'data' && (sig.id === 'usb' || sig.id === 'usb-audio' || sig.id === 'usb-video')) && len > 5 && c.cableTypeId !== 'usb-active')
      out.push({ id: `usb-long:${c.id}`, kind: 'improve', impact: 'medium', title: `USB run ${c.number} exceeds 5 m`, detail: 'Passive USB 2.0 is limited to 5 m (USB 3 to ~3 m). Expect drop-outs; use an active USB extension or a USB-over-Cat6 extender.', cableIds: [c.id] });
    // Ground-loop risk: unbalanced audio between devices on different power roots
    if (sig.family === 'audio' && !sig.digital && (sig.id === 'audio-consumer' || sig.id === 'audio-instrument' || getConnector(c.from.connector)?.id === 'jack-6.35-ts-m' || getConnector(c.from.connector)?.id === 'rca-m')) {
      const ra = rootOf(fd.id), rb = rootOf(td.id);
      const fdP = powerTree.nodes.get(fd.id), tdP = powerTree.nodes.get(td.id);
      if (ra && rb && ra !== rb && fdP?.parentId && tdP?.parentId)
        out.push({ id: `gnd-loop:${c.id}`, kind: 'improve', impact: 'medium', title: `Hum risk on ${c.number}`, detail: `${L(fd)} and ${L(td)} are powered from different outlets but linked with an unbalanced audio cable - a classic ground loop (hum/buzz). Use a DI box with ground-lift or an audio isolator, or power both from the same outlet/strip.`, cableIds: [c.id], deviceIds: [fd.id, td.id] });
    }
  }

  // ---------------------------------------------------------------- Adapter chains & cascaded splitters
  for (const c of Object.values(project.cables)) {
    if (!c.from || !c.to) continue;
    const ra = role(project, project.devices[c.from.deviceId]);
    const rb = role(project, project.devices[c.to.deviceId]);
    if (ra === 'adapter' && rb === 'adapter')
      out.push({ id: `adapter-chain:${c.id}`, kind: 'simplify', impact: 'low', title: `Adapter chain: ${project.devices[c.from.deviceId].tag} -> ${project.devices[c.to.deviceId].tag}`, detail: 'Two adapters are stacked. Every extra joint is a failure point (and loose dongles get knocked). Replace the pair with a single cable that has the right connector on each end.', deviceIds: [c.from.deviceId, c.to.deviceId], cableIds: [c.id] });
    if (ra === 'splitter' && rb === 'splitter')
      out.push({ id: `split-chain:${c.id}`, kind: 'simplify', impact: 'medium', title: `Cascaded splitters ${project.devices[c.from.deviceId].tag} -> ${project.devices[c.to.deviceId].tag}`, detail: 'Splitters are cascaded. Each stage can renegotiate HDCP/EDID and add failure points; a single splitter with enough outputs (or a small matrix) is simpler and more reliable.', deviceIds: [c.from.deviceId, c.to.deviceId] });
  }

  // ---------------------------------------------------------------- Load-shedding resilience
  const critical = new Set(['mixer', 'computer', 'laptop', 'network-switch', 'router', 'video-switcher', 'encoder', 'wireless-mic', 'ptz-camera', 'stagebox', 'dsp', 'modem', 'capture']);
  const unprotected: DeviceInstance[] = [];
  for (const d of devices) {
    const cat = project.models[d.modelId]?.category;
    if (!cat || !critical.has(cat)) continue;
    if (cat === 'laptop') continue; // has its own battery
    let cur = powerTree.nodes.get(d.id);
    let protectedByUps = false;
    for (let i = 0; i < 30 && cur?.parentId; i++) {
      const pd = project.devices[cur.parentId];
      if (role(project, pd) === 'ups') { protectedByUps = true; break; }
      cur = powerTree.nodes.get(cur.parentId);
    }
    if (!protectedByUps && powerTree.nodes.get(d.id)?.parentId) unprotected.push(d);
  }
  if (unprotected.length)
    out.push({
      id: 'ups-coverage', kind: 'safety', impact: 'high',
      title: `${unprotected.length} critical device(s) are not on a UPS/inverter`,
      detail: `During load-shedding or a dip, these will reboot mid-service: ${unprotected.map((d) => d.tag).join(', ')}. A line-interactive UPS on the sound desk / streaming PC / network gear (sized from the Power report) keeps the service running and protects against surges when power returns.`,
      deviceIds: unprotected.map((d) => d.id),
    });

  // ---------------------------------------------------------------- Unused gear
  for (const d of devices) {
    const ports = getDevicePorts(project, d);
    if (!ports.length) continue;
    const used = ports.some((p) => (idx.get(portKey(d.id, p.id)) ?? []).length);
    if (!used)
      out.push({ id: `unused:${d.id}`, kind: 'redundancy', impact: 'low', title: `${d.tag} is not connected to anything`, detail: `${L(d)} is listed as active but has no connections. If it is genuinely unused, mark it as spare/storage so the inventory stays accurate - or repurpose it.`, deviceIds: [d.id] });
  }

  // ---------------------------------------------------------------- Devices with no power path but an external PSU defined
  for (const d of devices) {
    const m = project.models[d.modelId];
    if (!m?.externalPsu) continue;
    const hasPsu = Object.values(project.devices).some((x) => x.accessoryOf === d.id);
    if (!hasPsu)
      out.push({ id: `psu:${d.id}`, kind: 'missing', impact: 'low', title: `Record the power supply for ${d.tag}`, detail: `${L(d)} uses an external ${m.externalPsu.outputVoltage ?? '?'} V ${m.externalPsu.outputCurrent ?? '?'} A supply. Add it as its own item (Inspector -> "Add its power supply") so it is tracked in inventory and the power layer.`, deviceIds: [d.id] });
  }

  const rank = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => rank[a.impact] - rank[b.impact]);
}
