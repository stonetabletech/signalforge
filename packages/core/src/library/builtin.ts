/**
 * Built-in starter library: GENERIC device templates whose ports are typical for the
 * product class (clearly labelled "Generic"). Exact makes/models are researched by
 * the AI engine and stored in the user library. Users can copy any of these into a
 * custom device and edit it.
 */
import type { DeviceModel } from '../model/types';
import { normalizeDeviceSpec } from '../ai/deviceSpec';

type RawPort = Record<string, unknown>;
const p = (name: string, direction: 'in' | 'out' | 'io', signal: string, connector: string, extra: RawPort = {}): RawPort => ({ name, direction, signal, connector, ...extra });
const ac = (connector = 'iec-c14', face = 'rear', extra: RawPort = {}) => p('Mains in', 'in', 'ac-mains', connector, { face, power: { kind: 'ac', voltage: 230 }, ...extra });
const dcIn = (v: number, a: number, connector = 'dc-5.5x2.1-jack', face = 'rear') => p(`DC in ${v}V`, 'in', 'dc-power', connector, { face, power: { kind: 'dc', voltage: v, current: a, polarity: 'centre-positive' } });

interface RawSpec {
  id: string;
  manufacturer?: string;
  model: string;
  category: string;
  description?: string;
  ports: RawPort[];
  [k: string]: unknown;
}

function snake(inputs: number, returns: number): RawSpec {
  const ports: RawPort[] = [];
  const pass: [string, string][] = [];
  for (let i = 1; i <= inputs; i++) {
    ports.push(p(`Stage In ${i}`, 'in', 'audio-mic', 'xlr3-f', { group: 'Stage box inputs', face: 'front', alt_signals: ['audio-line'] }));
    ports.push(p(`Tail ${i}`, 'out', 'audio-mic', 'xlr3-m', { group: 'FOH tails (to mixer)', face: 'rear', captive: true, alt_signals: ['audio-line'] }));
    pass.push([`Stage In ${i}`, `Tail ${i}`]);
  }
  for (let i = 1; i <= returns; i++) {
    ports.push(p(`Return Tail ${i}`, 'in', 'audio-line', 'xlr3-f', { group: 'FOH return tails (from mixer)', face: 'rear', captive: true }));
    ports.push(p(`Stage Return ${i}`, 'out', 'audio-line', 'xlr3-m', { group: 'Stage box returns', face: 'front' }));
    pass.push([`Return Tail ${i}`, `Stage Return ${i}`]);
  }
  return {
    id: `gen-snake-${inputs}-${returns}`,
    model: `${inputs}/${returns} analogue audio snake (stage box + tails)`,
    category: 'stagebox',
    description: `${inputs} XLR inputs and ${returns} XLR returns on a stage box with fan-out tails at the mixer end. Each channel is passed straight through (internal link).`,
    power: { source: 'passive' },
    ports,
    pass_through: pass,
  };
}

/** Generic mixers: exact models are researched, but these let a design start before that. */
function analogueMixer(): RawSpec {
  const ports: RawPort[] = [];
  for (let i = 1; i <= 6; i++) {
    ports.push(p(`Ch ${i} Mic in`, 'in', 'audio-mic', 'xlr3-f', { group: 'Channel inputs', face: 'top' }));
    ports.push(p(`Ch ${i} Line in`, 'in', 'audio-line', 'jack-6.35-f', { group: 'Channel inputs', face: 'top', alt_signals: ['audio-instrument'] }));
  }
  for (const n of ['7/8', '9/10']) for (const side of ['L', 'R']) ports.push(p(`Ch ${n} Stereo in ${side}`, 'in', 'audio-line', 'jack-6.35-f', { group: 'Stereo inputs', face: 'top' }));
  ports.push(
    p('Main out L', 'out', 'audio-line', 'xlr3-m', { group: 'Outputs', face: 'top' }),
    p('Main out R', 'out', 'audio-line', 'xlr3-m', { group: 'Outputs', face: 'top' }),
    p('Aux 1 / Monitor send', 'out', 'audio-line', 'jack-6.35-f', { group: 'Outputs', face: 'top' }),
    p('Aux 2 / FX send', 'out', 'audio-line', 'jack-6.35-f', { group: 'Outputs', face: 'top' }),
    p('Control room out L', 'out', 'audio-line', 'jack-6.35-f', { group: 'Outputs', face: 'top' }),
    p('Control room out R', 'out', 'audio-line', 'jack-6.35-f', { group: 'Outputs', face: 'top' }),
    p('Phones', 'out', 'audio-headphone', 'jack-6.35-f', { group: 'Outputs', face: 'top' }),
    p('USB audio', 'io', 'usb-audio', 'usb-b-f', { group: 'Computer', face: 'rear', alt_signals: ['usb'] }),
    ac(),
  );
  return {
    id: 'gen-mixer-analogue-10',
    model: 'Analogue mixer, 10-channel (6 mic + 2 stereo, USB)',
    category: 'mixer',
    description: 'Typical small analogue desk: 6 XLR mic / 1/4" line channels, 2 stereo line channels, XLR main outs, 2 aux sends, USB audio for livestream/recording. +48 V phantom on the mic inputs.',
    power: { source: 'ac', typical_watts: 25, max_watts: 40 },
    dimensions_mm: { width: 380, height: 100, depth: 360 },
    weight_kg: 3.5,
    ports,
  };
}

function digitalMixer(): RawSpec {
  const ports: RawPort[] = [];
  for (let i = 1; i <= 16; i++) ports.push(p(`Input ${i}`, 'in', 'audio-mic', 'combo-xlr-jack', { group: 'Mic/line inputs', face: 'rear', alt_signals: ['audio-line'] }));
  for (const side of ['L', 'R']) ports.push(p(`Aux in ${side}`, 'in', 'audio-line', 'jack-6.35-f', { group: 'Line inputs', face: 'rear' }));
  ports.push(p('Main out L', 'out', 'audio-line', 'xlr3-m', { group: 'Outputs', face: 'rear' }), p('Main out R', 'out', 'audio-line', 'xlr3-m', { group: 'Outputs', face: 'rear' }));
  for (let i = 1; i <= 6; i++) ports.push(p(`Aux/Monitor out ${i}`, 'out', 'audio-line', 'xlr3-m', { group: 'Outputs', face: 'rear' }));
  ports.push(
    p('Phones', 'out', 'audio-headphone', 'jack-6.35-f', { group: 'Outputs', face: 'front' }),
    p('USB audio (multitrack)', 'io', 'usb-audio', 'usb-b-f', { group: 'Computer & network', face: 'rear', alt_signals: ['usb'] }),
    p('Network (remote control)', 'io', 'ethernet', 'rj45-f', { group: 'Computer & network', face: 'rear' }),
    ac(),
  );
  return {
    id: 'gen-mixer-digital-16',
    model: 'Digital mixer, 16-input (rack or compact)',
    category: 'mixer',
    description: 'Typical 16-input digital mixer: 16 combo inputs with recallable preamps and +48 V, XLR main outs, 6 aux/monitor outs, USB multitrack audio and a network port for tablet/phone control.',
    power: { source: 'ac', typical_watts: 45, max_watts: 70 },
    rack: { mountable: true, units: 3 },
    dimensions_mm: { width: 483, height: 133, depth: 250 },
    weight_kg: 5,
    ports,
  };
}

const RAW: RawSpec[] = [
  // ------------------------------------------------------------ Mixers
  analogueMixer(),
  digitalMixer(),
  // ------------------------------------------------------------ Microphones & DI
  { id: 'gen-mic-dynamic', model: 'Dynamic vocal microphone', category: 'microphone', description: 'Handheld dynamic vocal mic (SM58-type). Balanced XLR output, no phantom power needed.', power: { source: 'passive' }, ports: [p('Output', 'out', 'audio-mic', 'xlr3-m', { face: 'bottom', x: 0.5, y: 0.5 })] },
  { id: 'gen-mic-condenser', model: 'Condenser microphone', category: 'microphone', description: 'Condenser mic - needs +48 V phantom power from the mixer.', power: { source: 'phantom' }, ports: [p('Output', 'out', 'audio-mic', 'xlr3-m', { face: 'bottom', x: 0.5, y: 0.5 })] },
  { id: 'gen-mic-lapel-wired', model: 'Lapel / headset mic for bodypack (TA4F)', category: 'microphone', power: { source: 'phantom' }, ports: [p('Mic lead', 'out', 'audio-mic', 'ta4-f', { captive: true, face: 'bottom', x: 0.5, y: 0.5 })] },
  {
    id: 'gen-di-passive', model: 'Passive DI box', category: 'di-box', description: 'Transformer DI: 1/4" instrument/line input with parallel thru, balanced XLR mic-level output, ground lift and pad.',
    power: { source: 'passive' },
    ports: [p('Input', 'in', 'audio-instrument', 'jack-6.35-f', { face: 'front', x: 0.3, y: 0.5, alt_signals: ['audio-line', 'audio-consumer'] }), p('Thru / Link', 'out', 'audio-instrument', 'jack-6.35-f', { face: 'front', x: 0.7, y: 0.5 }), p('Output (balanced)', 'out', 'audio-mic', 'xlr3-m', { face: 'rear', x: 0.5, y: 0.5 })],
    pass_through: [['Input', 'Thru / Link']],
  },
  {
    id: 'gen-di-active', model: 'Active DI box', category: 'di-box', description: 'Active DI for passive guitar/bass pickups. Powered by +48 V phantom or 9 V battery.',
    power: { source: 'phantom' },
    ports: [p('Input', 'in', 'audio-instrument', 'jack-6.35-f', { face: 'front', x: 0.3, y: 0.5, alt_signals: ['audio-line', 'audio-consumer'] }), p('Thru / Link', 'out', 'audio-instrument', 'jack-6.35-f', { face: 'front', x: 0.7, y: 0.5 }), p('Output (balanced)', 'out', 'audio-mic', 'xlr3-m', { face: 'rear', x: 0.5, y: 0.5 })],
    pass_through: [['Input', 'Thru / Link']],
  },
  {
    id: 'gen-di-stereo', model: 'Stereo DI box (laptop / media)', category: 'di-box', description: 'Stereo DI for laptops, phones and keyboards: L/R 1/4" + 3.5 mm inputs, 2 balanced XLR outputs.',
    power: { source: 'passive' },
    ports: [p('Input L', 'in', 'audio-line', 'jack-6.35-f', { face: 'front', alt_signals: ['audio-consumer', 'audio-instrument'] }), p('Input R', 'in', 'audio-line', 'jack-6.35-f', { face: 'front', alt_signals: ['audio-consumer', 'audio-instrument'] }), p('Input 3.5 mm', 'in', 'audio-consumer', 'jack-3.5-f', { face: 'front' }), p('Output L', 'out', 'audio-mic', 'xlr3-m', { face: 'rear' }), p('Output R', 'out', 'audio-mic', 'xlr3-m', { face: 'rear' })],
  },
  {
    id: 'gen-wireless-dual', model: 'Dual-channel UHF wireless mic receiver', category: 'wireless-mic',
    power: { source: 'dc', typical_watts: 6 }, dimensions_mm: { width: 420, height: 44, depth: 200 }, rack: { mountable: true, units: 1 },
    ports: [p('Antenna A', 'in', 'rf-wireless-mic', 'bnc-f', { face: 'rear' }), p('Antenna B', 'in', 'rf-wireless-mic', 'bnc-f', { face: 'rear' }), p('Ch A out (XLR)', 'out', 'audio-mic', 'xlr3-f', { face: 'rear', alt_signals: ['audio-line'] }), p('Ch B out (XLR)', 'out', 'audio-mic', 'xlr3-f', { face: 'rear', alt_signals: ['audio-line'] }), p('Mix out (1/4")', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), dcIn(12, 1), p('Wireless link', 'in', 'rf-wireless-mic', 'wireless', { face: 'front', multi: true })],
    external_psu: { output_voltage: 12, output_current: 1, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  { id: 'gen-wireless-handheld', model: 'UHF wireless handheld mic (transmitter)', category: 'wireless-tx', power: { source: 'battery', battery_type: '2x AA' }, ports: [p('RF link', 'out', 'rf-wireless-mic', 'wireless', { face: 'bottom' })] },
  { id: 'gen-wireless-bodypack', model: 'UHF wireless bodypack transmitter', category: 'wireless-tx', power: { source: 'battery' }, ports: [p('Mic in (TA4)', 'in', 'audio-mic', 'ta4-m', { face: 'top', alt_signals: ['audio-instrument'] }), p('RF link', 'out', 'rf-wireless-mic', 'wireless', { face: 'top' })] },
  snake(12, 4), snake(16, 4), snake(24, 8),

  // ------------------------------------------------------------ Speakers / amps / instruments
  {
    id: 'gen-speaker-active', model: 'Powered (active) PA speaker', category: 'speaker-active', power: { source: 'ac', typical_watts: 60, max_watts: 300 },
    ports: [p('Input 1 (combo)', 'in', 'audio-line', 'combo-xlr-jack', { face: 'rear', alt_signals: ['audio-mic', 'audio-instrument'] }), p('Input 2 (RCA L/R)', 'in', 'audio-consumer', 'rca-f', { face: 'rear' }), p('Thru out (XLR)', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), ac()],
    pass_through: [['Input 1 (combo)', 'Thru out (XLR)']],
  },
  { id: 'gen-speaker-passive', model: 'Passive PA speaker', category: 'speaker-passive', power: { source: 'passive' }, ports: [p('speakON in', 'in', 'audio-speaker', 'speakon-chassis', { face: 'rear' }), p('speakON link', 'out', 'audio-speaker', 'speakon-chassis', { face: 'rear' })], pass_through: [['speakON in', 'speakON link']] },
  {
    id: 'gen-sub-active', model: 'Powered subwoofer', category: 'subwoofer', power: { source: 'ac', typical_watts: 100, max_watts: 500 },
    ports: [p('Input L', 'in', 'audio-line', 'combo-xlr-jack', { face: 'rear' }), p('Input R', 'in', 'audio-line', 'combo-xlr-jack', { face: 'rear' }), p('Thru/HPF out L', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), p('Thru/HPF out R', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), ac()],
  },
  {
    id: 'gen-amp-2ch', model: '2-channel power amplifier', category: 'amplifier', power: { source: 'ac', typical_watts: 150, max_watts: 900 }, rack: { mountable: true, units: 2 },
    ports: [p('Input A', 'in', 'audio-line', 'combo-xlr-jack', { face: 'rear' }), p('Input B', 'in', 'audio-line', 'combo-xlr-jack', { face: 'rear' }), p('Link A', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), p('Link B', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), p('Speaker out A', 'out', 'audio-speaker', 'speakon-chassis', { face: 'rear' }), p('Speaker out B', 'out', 'audio-speaker', 'speakon-chassis', { face: 'rear' }), ac()],
  },
  { id: 'gen-guitar-electric', model: 'Electric guitar / bass', category: 'instrument', power: { source: 'passive' }, ports: [p('Output jack', 'out', 'audio-instrument', 'jack-6.35-f', { face: 'bottom' })] },
  { id: 'gen-guitar-acoustic', model: 'Electro-acoustic guitar (with pickup)', category: 'instrument', power: { source: 'battery', battery_type: '9V' }, ports: [p('Output jack', 'out', 'audio-instrument', 'jack-6.35-f', { face: 'bottom' })] },
  {
    id: 'gen-stage-piano', model: 'Stage piano / keyboard', category: 'keyboard-instrument', power: { source: 'dc', typical_watts: 15 },
    ports: [p('Output L/Mono', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Output R', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Headphones', 'out', 'audio-headphone', 'jack-6.35-f', { face: 'front' }), p('Sustain pedal', 'in', 'gpio', 'jack-6.35-f', { face: 'rear' }), p('USB to host', 'io', 'usb', 'usb-b-f', { face: 'rear', alt_signals: ['usb-audio'] }), dcIn(12, 2)],
    external_psu: { output_voltage: 12, output_current: 2, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  {
    id: 'gen-geq-31', model: 'Stereo 31-band graphic equaliser', category: 'equalizer', power: { source: 'ac', typical_watts: 15 }, rack: { mountable: true, units: 2 }, dimensions_mm: { width: 483, height: 88, depth: 200 },
    ports: [p('Input L', 'in', 'audio-line', 'xlr3-f', { face: 'rear' }), p('Input R', 'in', 'audio-line', 'xlr3-f', { face: 'rear' }), p('Input L (TRS)', 'in', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Input R (TRS)', 'in', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Output L', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), p('Output R', 'out', 'audio-line', 'xlr3-m', { face: 'rear' }), p('Output L (TRS)', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Output R (TRS)', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), ac()],
  },
  {
    id: 'gen-usb-interface-2x2', model: '2-in/2-out USB audio interface', category: 'audio-interface', power: { source: 'usb', typical_watts: 2.5 },
    ports: [p('Input 1 (combo)', 'in', 'audio-mic', 'combo-xlr-jack', { face: 'front', alt_signals: ['audio-line', 'audio-instrument'] }), p('Input 2 (combo)', 'in', 'audio-mic', 'combo-xlr-jack', { face: 'front', alt_signals: ['audio-line', 'audio-instrument'] }), p('Headphones', 'out', 'audio-headphone', 'jack-6.35-f', { face: 'front' }), p('Line out L', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('Line out R', 'out', 'audio-line', 'jack-6.35-f', { face: 'rear' }), p('USB', 'io', 'usb-audio', 'usb-c-f', { face: 'rear', alt_signals: ['usb', 'usb-power'] })],
  },
  { id: 'gen-headphones', model: 'Headphones', category: 'headphones', power: { source: 'passive' }, ports: [p('Lead (3.5 mm + 1/4" adapter)', 'in', 'audio-headphone', 'jack-3.5-trs-m', { captive: true, face: 'bottom', alt_signals: ['audio-consumer'] })] },

  // ------------------------------------------------------------ Video
  {
    id: 'gen-ptz-camera', model: 'PTZ camera (HDMI/SDI/IP)', category: 'ptz-camera', power: { source: 'dc', typical_watts: 15, max_watts: 18 },
    ports: [p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('3G-SDI out', 'out', 'sdi', 'bnc-f', { face: 'rear' }), p('LAN (NDI/IP, PoE)', 'io', 'ethernet', 'rj45-f', { face: 'rear', alt_signals: ['ndi', 'poe'], power: { kind: 'poe', poe_standard: 'at', poe_source: false } }), p('USB (UVC)', 'out', 'usb-video', 'usb-a-f', { face: 'rear' }), p('RS-232 / VISCA', 'io', 'rs232', 'mini-din6-f', { face: 'rear' }), p('Audio in', 'in', 'audio-consumer', 'jack-3.5-f', { face: 'rear' }), dcIn(12, 2, 'dc-5.5x2.1-jack')],
    external_psu: { output_voltage: 12, output_current: 2, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'iec-c8', detachable_mains_lead: true },
  },
  {
    id: 'gen-camcorder', model: 'Camcorder / mirrorless camera', category: 'camera', power: { source: 'dc', typical_watts: 8 },
    ports: [p('HDMI out (micro/mini)', 'out', 'hdmi', 'hdmi-d-f', { face: 'left' }), p('Mic in', 'in', 'audio-consumer', 'jack-3.5-f', { face: 'left', alt_signals: ['audio-mic'] }), p('Headphones', 'out', 'audio-headphone', 'jack-3.5-f', { face: 'left' }), p('USB-C', 'io', 'usb', 'usb-c-f', { face: 'left', alt_signals: ['usb-power', 'usb-video'] })],
  },
  {
    id: 'gen-hdmi-splitter-2', model: 'HDMI splitter 1x2', category: 'video-splitter', power: { source: 'dc', typical_watts: 3 },
    ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('HDMI out 1', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('HDMI out 2', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), dcIn(5, 1, 'dc-3.5x1.35-jack')],
    external_psu: { output_voltage: 5, output_current: 1, output_connector: 'dc-3.5x1.35-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  {
    id: 'gen-hdmi-splitter-4', model: 'HDMI splitter 1x4', category: 'video-splitter', power: { source: 'dc', typical_watts: 5 },
    ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), ...[1, 2, 3, 4].map((n) => p(`HDMI out ${n}`, 'out', 'hdmi', 'hdmi-a-f', { face: 'front' })), dcIn(5, 2)],
    external_psu: { output_voltage: 5, output_current: 2, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  {
    id: 'gen-hdmi-switch-3', model: 'HDMI switch 3x1', category: 'video-splitter', power: { source: 'usb', typical_watts: 2 },
    ports: [...[1, 2, 3].map((n) => p(`HDMI in ${n}`, 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' })), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('USB power', 'in', 'usb-power', 'usb-micro-f', { face: 'rear', power: { kind: 'usb', voltage: 5 } })],
  },
  {
    id: 'gen-hdmi-extender-tx', model: 'HDMI over Cat6 extender - transmitter', category: 'video-extender', power: { source: 'dc', typical_watts: 3 },
    ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('HDMI loop out', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('Cat6 out', 'out', 'hdbaset', 'rj45-f', { face: 'rear' }), dcIn(5, 1, 'dc-3.5x1.35-jack')],
  },
  {
    id: 'gen-hdmi-extender-rx', model: 'HDMI over Cat6 extender - receiver', category: 'video-extender', power: { source: 'dc', typical_watts: 3 },
    ports: [p('Cat6 in', 'in', 'hdbaset', 'rj45-f', { face: 'rear' }), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), dcIn(5, 1, 'dc-3.5x1.35-jack')],
  },
  { id: 'gen-usb-capture', model: 'USB HDMI capture dongle', category: 'capture', power: { source: 'usb', typical_watts: 2 }, ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('USB plug (to PC)', 'out', 'usb-video', 'usb-a-m', { face: 'rear', alt_signals: ['usb'] })] },
  {
    id: 'gen-projector', model: 'Projector', category: 'projector', power: { source: 'ac', typical_watts: 250, max_watts: 330, standby_watts: 0.5 },
    ports: [p('HDMI 1', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('HDMI 2', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('VGA in', 'in', 'vga', 'vga-f', { face: 'rear' }), p('Audio in', 'in', 'audio-consumer', 'jack-3.5-f', { face: 'rear' }), p('Audio out', 'out', 'audio-consumer', 'jack-3.5-f', { face: 'rear' }), p('RS-232', 'io', 'rs232', 'db9-m', { face: 'rear' }), p('LAN', 'io', 'ethernet', 'rj45-f', { face: 'rear' }), p('USB (service/power)', 'out', 'usb-power', 'usb-a-f', { face: 'rear' }), ac()],
  },
  {
    id: 'gen-tv', model: 'TV / large display', category: 'tv', power: { source: 'ac', typical_watts: 120, standby_watts: 0.5 },
    ports: [p('HDMI 1', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('HDMI 2 (ARC)', 'io', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('HDMI 3', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('USB', 'io', 'usb', 'usb-a-f', { face: 'rear' }), p('LAN', 'io', 'ethernet', 'rj45-f', { face: 'rear' }), p('Optical audio out', 'out', 'spdif', 'toslink-f', { face: 'rear' }), p('Headphone out', 'out', 'audio-headphone', 'jack-3.5-f', { face: 'rear' }), p('Aerial in', 'in', 'rf-tv', 'iec-coax-f', { face: 'rear' }), p('Wi-Fi / Bluetooth', 'io', 'wifi', 'wireless', { face: 'rear', multi: true }), ac('iec-c8')],
  },
  {
    id: 'gen-monitor', model: 'Computer monitor', category: 'monitor', power: { source: 'ac', typical_watts: 25 },
    ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('DisplayPort in', 'in', 'displayport', 'dp-f', { face: 'rear' }), p('VGA in', 'in', 'vga', 'vga-f', { face: 'rear' }), p('Audio out', 'out', 'audio-headphone', 'jack-3.5-f', { face: 'rear' }), ac()],
  },
  {
    id: 'gen-portable-monitor', model: 'Portable USB-C monitor', category: 'portable-monitor', power: { source: 'usb', typical_watts: 8 },
    ports: [p('USB-C (video+power)', 'in', 'displayport', 'usb-c-f', { face: 'left', alt_signals: ['usb-power', 'usb'] }), p('USB-C (power)', 'in', 'usb-power', 'usb-c-f', { face: 'left' }), p('Mini HDMI in', 'in', 'hdmi', 'hdmi-c-f', { face: 'left' }), p('Headphone', 'out', 'audio-headphone', 'jack-3.5-f', { face: 'left' })],
  },

  // ------------------------------------------------------------ Computers & accessories
  {
    id: 'gen-desktop-pc', model: 'Desktop PC (motherboard I/O)', category: 'computer', power: { source: 'ac', typical_watts: 120, max_watts: 450 },
    ports: [
      ...[1, 2].map((n) => p(`USB 2.0 ${n}`, 'io', 'usb', 'usb-a-f', { group: 'Motherboard I/O', face: 'rear' })),
      ...[1, 2, 3, 4].map((n) => p(`USB 3.0 ${n}`, 'io', 'usb', 'usb-a-f', { group: 'Motherboard I/O', face: 'rear' })),
      p('USB-C', 'io', 'usb', 'usb-c-f', { group: 'Motherboard I/O', face: 'rear' }),
      p('LAN', 'io', 'ethernet', 'rj45-f', { group: 'Motherboard I/O', face: 'rear' }),
      p('HDMI (onboard)', 'out', 'hdmi', 'hdmi-a-f', { group: 'Motherboard I/O', face: 'rear' }),
      p('DisplayPort (onboard)', 'out', 'displayport', 'dp-f', { group: 'Motherboard I/O', face: 'rear' }),
      p('Line in (blue)', 'in', 'audio-consumer', 'jack-3.5-f', { group: 'Motherboard I/O', face: 'rear' }),
      p('Line out (green)', 'out', 'audio-consumer', 'jack-3.5-f', { group: 'Motherboard I/O', face: 'rear', alt_signals: ['audio-headphone'] }),
      p('Mic in (pink)', 'in', 'audio-mic', 'jack-3.5-f', { group: 'Motherboard I/O', face: 'rear', alt_signals: ['audio-consumer'] }),
      p('Front USB 1', 'io', 'usb', 'usb-a-f', { group: 'Front panel', face: 'front' }),
      p('Front USB 2', 'io', 'usb', 'usb-a-f', { group: 'Front panel', face: 'front' }),
      p('Front headset', 'io', 'audio-headphone', 'jack-3.5-f', { group: 'Front panel', face: 'front' }),
      p('PCIe x16 slot', 'io', 'pcie', 'pcie-slot', { group: 'Expansion', face: 'rear' }),
      p('PCIe x1 slot', 'io', 'pcie', 'pcie-slot', { group: 'Expansion', face: 'rear' }),
      p('Wi-Fi / Bluetooth', 'io', 'wifi', 'wireless', { face: 'rear', multi: true }),
      ac('iec-c14', 'rear', { group: 'PSU' }),
    ],
  },
  {
    id: 'gen-gpu', model: 'Graphics card (GPU)', category: 'card', is_module: true, power: { source: 'mixed', typical_watts: 120, max_watts: 170 },
    ports: [p('HDMI', 'out', 'hdmi', 'hdmi-a-f', { face: 'rear' }), ...[1, 2, 3].map((n) => p(`DisplayPort ${n}`, 'out', 'displayport', 'dp-f', { face: 'rear' })), p('PCIe edge', 'io', 'pcie', 'pcie-edge', { face: 'bottom' })],
  },
  {
    id: 'gen-capture-card-hdmi', model: 'HDMI capture card (PCIe)', category: 'card', is_module: true, power: { source: 'mixed', typical_watts: 8 },
    ports: [p('HDMI in', 'in', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('HDMI loop out', 'out', 'hdmi', 'hdmi-a-f', { face: 'rear' }), p('PCIe edge', 'io', 'pcie', 'pcie-edge', { face: 'bottom' })],
  },
  {
    id: 'gen-laptop', model: 'Laptop', category: 'laptop', power: { source: 'dc', typical_watts: 45, max_watts: 90 },
    ports: [p('USB-C 1 (PD/DP)', 'io', 'usb', 'usb-c-f', { face: 'left', alt_signals: ['displayport', 'usb-power'] }), p('USB-C 2', 'io', 'usb', 'usb-c-f', { face: 'left', alt_signals: ['usb-power'] }), p('USB-A 1', 'io', 'usb', 'usb-a-f', { face: 'right' }), p('USB-A 2', 'io', 'usb', 'usb-a-f', { face: 'right' }), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'left' }), p('Headset (3.5 mm)', 'io', 'audio-headphone', 'jack-3.5-f', { face: 'right', alt_signals: ['audio-consumer', 'audio-mic'] }), p('DC in', 'in', 'dc-power', 'dc-proprietary', { face: 'left', power: { kind: 'dc', voltage: 19.5 } }), p('Wi-Fi / Bluetooth', 'io', 'wifi', 'wireless', { face: 'rear', multi: true })],
  },
  { id: 'gen-laptop-psu', model: 'Laptop power brick', category: 'power-supply', power: { source: 'ac', typical_watts: 5, output_capacity_w: 90 }, ports: [p('Mains in', 'in', 'ac-mains', 'iec-c6', { face: 'front', power: { kind: 'ac', voltage: 230 } }), p('DC lead', 'out', 'dc-power', 'dc-proprietary', { captive: true, face: 'front', power: { kind: 'dc', voltage: 19.5, watts: 90 } })] },
  { id: 'gen-usb-keyboard', model: 'USB keyboard', category: 'keyboard', power: { source: 'usb', typical_watts: 0.5 }, ports: [p('USB lead', 'out', 'usb', 'usb-a-m', { captive: true, face: 'rear' })] },
  { id: 'gen-usb-mouse', model: 'USB mouse', category: 'mouse', power: { source: 'usb', typical_watts: 0.3 }, ports: [p('USB lead', 'out', 'usb', 'usb-a-m', { captive: true, face: 'front' })] },
  { id: 'gen-wireless-kbm-dongle', model: 'Wireless keyboard/mouse USB receiver', category: 'adapter', power: { source: 'usb' }, ports: [p('USB plug', 'out', 'usb', 'usb-a-m', { face: 'rear' }), p('2.4 GHz link', 'in', 'other', 'wireless', { face: 'front', multi: true })] },
  {
    id: 'gen-usb-hub-4', model: '4-port USB hub (bus powered)', category: 'usb-hub', power: { source: 'usb', typical_watts: 0.5 },
    ports: [p('Upstream lead', 'io', 'usb', 'usb-a-m', { captive: true, face: 'left' }), ...[1, 2, 3, 4].map((n) => p(`Port ${n}`, 'io', 'usb', 'usb-a-f', { face: 'top' }))],
  },
  {
    id: 'gen-usb-hub-7-powered', model: '7-port powered USB 3.0 hub', category: 'usb-hub', power: { source: 'dc', typical_watts: 2 },
    ports: [p('Upstream (USB 3 Micro-B / B)', 'io', 'usb', 'usb-b3-f', { face: 'left' }), ...[1, 2, 3, 4, 5, 6, 7].map((n) => p(`Port ${n}`, 'io', 'usb', 'usb-a-f', { face: 'top' })), dcIn(12, 2, 'dc-5.5x2.1-jack', 'left')],
    external_psu: { output_voltage: 12, output_current: 2, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  {
    id: 'gen-usbc-dock', model: 'USB-C multiport adapter / dock', category: 'usb-hub', power: { source: 'usb' },
    ports: [p('USB-C lead (to laptop)', 'io', 'usb', 'usb-c-m', { captive: true, face: 'left', alt_signals: ['displayport', 'usb-power'] }), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'front' }), p('USB-A 1', 'io', 'usb', 'usb-a-f', { face: 'front' }), p('USB-A 2', 'io', 'usb', 'usb-a-f', { face: 'front' }), p('USB-C PD in', 'in', 'usb-power', 'usb-c-f', { face: 'front' }), p('Ethernet', 'io', 'ethernet', 'rj45-f', { face: 'front' })],
  },
  { id: 'gen-usbc-hdmi-adapter', model: 'USB-C to HDMI adapter', category: 'adapter', power: { source: 'usb' }, ports: [p('USB-C plug', 'in', 'displayport', 'usb-c-m', { face: 'left', alt_signals: ['usb'] }), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'right' })] },
  { id: 'gen-hdmi-vga-adapter', model: 'HDMI to VGA adapter (active, with audio)', category: 'adapter', power: { source: 'usb' }, ports: [p('HDMI plug', 'in', 'hdmi', 'hdmi-a-m', { face: 'left' }), p('VGA out', 'out', 'vga', 'vga-f', { face: 'right' }), p('Audio out', 'out', 'audio-consumer', 'jack-3.5-f', { face: 'right' }), p('Micro-USB power (optional)', 'in', 'usb-power', 'usb-micro-f', { face: 'right' })] },
  { id: 'gen-dp-hdmi-adapter', model: 'DisplayPort to HDMI adapter', category: 'adapter', power: { source: 'passive' }, ports: [p('DP plug', 'in', 'displayport', 'dp-m', { face: 'left' }), p('HDMI out', 'out', 'hdmi', 'hdmi-a-f', { face: 'right' })] },
  { id: 'gen-xlrf-trs-adapter', model: 'XLR female to 1/4" TRS male adapter', category: 'adapter', power: { source: 'passive' }, ports: [p('XLR female in', 'in', 'audio-line', 'xlr3-f', { face: 'left', alt_signals: ['audio-mic'] }), p('TRS plug', 'out', 'audio-line', 'jack-6.35-trs-m', { face: 'right', alt_signals: ['audio-mic'] })], pass_through: [['XLR female in', 'TRS plug']] },
  { id: 'gen-35-635-adapter', model: '3.5 mm to 1/4" (6.35 mm) adapter', category: 'adapter', power: { source: 'passive' }, ports: [p('3.5 mm socket', 'in', 'audio-headphone', 'jack-3.5-f', { face: 'left' }), p('1/4" plug', 'out', 'audio-headphone', 'jack-6.35-trs-m', { face: 'right' })], pass_through: [['3.5 mm socket', '1/4" plug']] },
  {
    id: 'gen-phone', model: 'Smartphone', category: 'phone', power: { source: 'battery' },
    ports: [p('USB-C', 'io', 'usb', 'usb-c-f', { face: 'bottom', alt_signals: ['usb-power', 'usb-audio', 'displayport'] }), p('Bluetooth / Wi-Fi', 'io', 'bluetooth-audio', 'wireless', { face: 'rear', multi: true, alt_signals: ['wifi'] })],
  },
  {
    id: 'gen-ipad-lightning', model: 'iPad (Lightning)', category: 'tablet', power: { source: 'battery' },
    ports: [p('Lightning', 'io', 'lightning', 'lightning-f', { face: 'bottom', alt_signals: ['usb-power', 'usb-audio'] }), p('Headphone (3.5 mm)', 'out', 'audio-headphone', 'jack-3.5-f', { face: 'top', alt_signals: ['audio-consumer'] }), p('Wi-Fi / Bluetooth', 'io', 'wifi', 'wireless', { face: 'rear', multi: true })],
  },
  {
    id: 'gen-ipad-usbc', model: 'iPad (USB-C)', category: 'tablet', power: { source: 'battery' },
    ports: [p('USB-C', 'io', 'usb', 'usb-c-f', { face: 'bottom', alt_signals: ['usb-power', 'usb-audio', 'displayport'] }), p('Wi-Fi / Bluetooth', 'io', 'wifi', 'wireless', { face: 'rear', multi: true })],
  },

  // ------------------------------------------------------------ Network
  {
    id: 'gen-switch-8', model: '8-port gigabit switch (unmanaged)', category: 'network-switch', power: { source: 'dc', typical_watts: 4 },
    ports: [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => p(`Port ${n}`, 'io', 'ethernet', 'rj45-f', { face: 'front' })), dcIn(12, 0.5)],
    external_psu: { output_voltage: 12, output_current: 0.5, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  {
    id: 'gen-poe-switch-8', model: '8-port PoE+ switch (+2 uplinks)', category: 'network-switch', power: { source: 'ac', typical_watts: 15, max_watts: 140, output_capacity_w: 120 }, rack: { mountable: true, units: 1 },
    ports: [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => p(`PoE+ port ${n}`, 'io', 'ethernet', 'rj45-f', { face: 'front', alt_signals: ['poe'], power: { kind: 'poe', poe_standard: 'at', poe_source: true, watts: 30 } })), p('Uplink 1', 'io', 'ethernet', 'rj45-f', { face: 'front' }), p('Uplink 2 (SFP)', 'io', 'fiber', 'sfp-cage', { face: 'front' }), ac()],
  },
  {
    id: 'gen-router', model: 'Wi-Fi router', category: 'router', power: { source: 'dc', typical_watts: 8 },
    ports: [p('WAN', 'io', 'ethernet', 'rj45-f', { face: 'rear' }), ...[1, 2, 3, 4].map((n) => p(`LAN ${n}`, 'io', 'ethernet', 'rj45-f', { face: 'rear' })), p('USB', 'io', 'usb', 'usb-a-f', { face: 'rear' }), p('Wi-Fi', 'io', 'wifi', 'wireless', { face: 'top', multi: true }), dcIn(12, 1.5)],
    external_psu: { output_voltage: 12, output_current: 1.5, output_connector: 'dc-5.5x2.1-plug', polarity: 'centre-positive', input_connector: 'sans164-5-plug' },
  },
  { id: 'gen-fibre-ont', model: 'Fibre ONT / modem', category: 'modem', power: { source: 'dc', typical_watts: 6 }, ports: [p('Fibre in (SC/APC)', 'in', 'fiber', 'sc-port', { face: 'bottom' }), p('LAN 1', 'io', 'ethernet', 'rj45-f', { face: 'bottom' }), p('LAN 2', 'io', 'ethernet', 'rj45-f', { face: 'bottom' }), dcIn(12, 1)] },

  // ------------------------------------------------------------ Power
  { id: 'gen-wall-double-combo', model: 'Wall socket outlet - double (SANS 164-1 + 164-2)', category: 'wall-outlet', power: { source: 'passive', max_current_a: 16 }, ports: [p('Socket 1 (large)', 'out', 'ac-mains', 'sans164-1-socket', { face: 'front', power: { kind: 'ac', voltage: 230, current: 16 } }), p('Socket 2 (compact)', 'out', 'ac-mains', 'sans164-2-socket', { face: 'front', power: { kind: 'ac', voltage: 230, current: 16 } })] },
  { id: 'gen-wall-double-large', model: 'Wall socket outlet - double (2x SANS 164-1)', category: 'wall-outlet', power: { source: 'passive', max_current_a: 16 }, ports: [p('Socket 1', 'out', 'ac-mains', 'sans164-1-socket', { face: 'front', power: { kind: 'ac', voltage: 230, current: 16 } }), p('Socket 2', 'out', 'ac-mains', 'sans164-1-socket', { face: 'front', power: { kind: 'ac', voltage: 230, current: 16 } })] },
  { id: 'gen-wall-dedicated', model: 'Dedicated (clean power) socket - SANS 164-2 dedicated', category: 'wall-outlet', power: { source: 'passive', max_current_a: 16 }, ports: [p('Dedicated socket 1', 'out', 'ac-mains', 'sans164-2-dedicated-socket', { face: 'front' }), p('Dedicated socket 2', 'out', 'ac-mains', 'sans164-2-dedicated-socket', { face: 'front' })] },
  {
    id: 'gen-multiplug-4', model: '4-way multiplug (2 large + 2 compact sockets)', category: 'power-strip', power: { source: 'passive', max_current_a: 10 },
    ports: [p('Plug lead', 'in', 'ac-mains', 'sans164-1-plug', { captive: true, face: 'left', power: { kind: 'ac', voltage: 230, current: 10 } }), p('Socket 1 (large)', 'out', 'ac-mains', 'sans164-1-socket', { face: 'top' }), p('Socket 2 (large)', 'out', 'ac-mains', 'sans164-1-socket', { face: 'top' }), p('Socket 3 (compact)', 'out', 'ac-mains', 'sans164-2-socket', { face: 'top' }), p('Socket 4 (compact)', 'out', 'ac-mains', 'sans164-2-socket', { face: 'top' })],
  },
  {
    id: 'gen-multiplug-6-surge', model: '6-way surge-protected multiplug', category: 'power-strip', power: { source: 'passive', max_current_a: 10 },
    ports: [p('Plug lead', 'in', 'ac-mains', 'sans164-1-plug', { captive: true, face: 'left', power: { kind: 'ac', voltage: 230, current: 10 } }), ...[1, 2, 3, 4, 5, 6].map((n) => p(`Socket ${n}`, 'out', 'ac-mains', 'sans164-2-socket', { face: 'top' })), p('USB charge 1', 'out', 'usb-power', 'usb-a-f', { face: 'top', power: { kind: 'usb', voltage: 5, current: 2.1 } })],
  },
  { id: 'gen-cube-adapter', model: 'Cube adaptor (2x compact + Europlug)', category: 'power-strip', power: { source: 'passive', max_current_a: 16 }, ports: [p('Plug pins (SANS 164-1)', 'in', 'ac-mains', 'sans164-1-plug', { face: 'rear' }), p('Compact socket 1', 'out', 'ac-mains', 'sans164-2-socket', { face: 'front' }), p('Compact socket 2', 'out', 'ac-mains', 'sans164-2-socket', { face: 'left' }), p('Europlug socket', 'out', 'ac-mains', 'sans164-5-socket', { face: 'right' })] },
  {
    id: 'gen-ups-1k', model: 'Line-interactive UPS 1000 VA / 600 W', category: 'ups', power: { source: 'ac', typical_watts: 15, output_capacity_w: 600, output_capacity_va: 1000, battery_wh: 108 },
    ports: [p('Mains in', 'in', 'ac-mains', 'iec-c14', { face: 'rear', power: { kind: 'ac', voltage: 230, current: 10 } }), ...[1, 2, 3, 4].map((n) => p(`Outlet ${n} (C13)`, 'out', 'ac-mains', 'iec-c13', { face: 'rear' })), p('Outlet 5 (SA large)', 'out', 'ac-mains', 'sans164-1-socket', { face: 'rear' }), p('USB (monitoring)', 'io', 'usb', 'usb-b-f', { face: 'rear' })],
  },
  {
    id: 'gen-inverter-3k', model: 'Inverter 3 kVA (with battery)', category: 'inverter', power: { source: 'ac', typical_watts: 40, output_capacity_w: 2400, output_capacity_va: 3000, battery_wh: 2400 },
    ports: [p('AC in', 'in', 'ac-mains', 'sans164-1-plug', { captive: true, face: 'bottom' }), p('AC out 1', 'out', 'ac-mains', 'sans164-1-socket', { face: 'front' }), p('AC out 2', 'out', 'ac-mains', 'sans164-1-socket', { face: 'front' }), p('Battery', 'io', 'battery', 'battery-post', { face: 'bottom' })],
  },
  { id: 'gen-psu-12v', model: '12 V DC wall-wart power supply (5.5 x 2.1)', category: 'power-supply', power: { source: 'ac', typical_watts: 1, output_capacity_w: 24 }, ports: [p('Mains plug (Europlug)', 'in', 'ac-mains', 'sans164-5-plug', { face: 'rear', power: { kind: 'ac', voltage: 230 } }), p('DC lead', 'out', 'dc-power', 'dc-5.5x2.1-plug', { captive: true, face: 'front', power: { kind: 'dc', voltage: 12, current: 2, polarity: 'centre-positive' } })] },
  { id: 'gen-psu-5v', model: '5 V DC wall-wart power supply (5.5 x 2.1)', category: 'power-supply', power: { source: 'ac', typical_watts: 1, output_capacity_w: 10 }, ports: [p('Mains plug (Europlug)', 'in', 'ac-mains', 'sans164-5-plug', { face: 'rear', power: { kind: 'ac', voltage: 230 } }), p('DC lead', 'out', 'dc-power', 'dc-5.5x2.1-plug', { captive: true, face: 'front', power: { kind: 'dc', voltage: 5, current: 2, polarity: 'centre-positive' } })] },
  { id: 'gen-usb-charger', model: 'USB charger (2-port)', category: 'power-supply', power: { source: 'ac', typical_watts: 1, output_capacity_w: 20 }, ports: [p('Mains plug (Europlug)', 'in', 'ac-mains', 'sans164-5-plug', { face: 'rear', power: { kind: 'ac', voltage: 230 } }), p('USB-A', 'out', 'usb-power', 'usb-a-f', { face: 'front', power: { kind: 'usb', voltage: 5, current: 2.4 } }), p('USB-C PD', 'out', 'usb-power', 'usb-c-f', { face: 'front', power: { kind: 'usb', voltage: 5, watts: 20 } })] },
  { id: 'gen-poe-injector', model: 'PoE+ injector', category: 'power-supply', power: { source: 'ac', typical_watts: 2, output_capacity_w: 30 }, ports: [p('Data in', 'in', 'ethernet', 'rj45-f', { face: 'front' }), p('PoE out', 'out', 'ethernet', 'rj45-f', { face: 'front', alt_signals: ['poe'], power: { kind: 'poe', poe_standard: 'at', poe_source: true, watts: 30 } }), ac('iec-c8', 'rear')], pass_through: [['Data in', 'PoE out']] },

  // ------------------------------------------------------------ Lighting / infrastructure
  { id: 'gen-led-par', model: 'LED PAR (DMX)', category: 'lighting-fixture', power: { source: 'ac', typical_watts: 60 }, ports: [p('DMX in', 'in', 'dmx', 'xlr3-m', { face: 'rear' }), p('DMX thru', 'out', 'dmx', 'xlr3-f', { face: 'rear' }), p('Power in', 'in', 'ac-mains', 'powercon-blue-chassis', { face: 'rear', power: { kind: 'ac', voltage: 230 } }), p('Power link', 'out', 'ac-mains', 'powercon-grey-chassis', { face: 'rear' })], pass_through: [['DMX in', 'DMX thru']] },
  { id: 'gen-wallplate-xlr4', model: 'Stage wall plate - 4x XLR (tie lines)', category: 'wall-plate', power: { source: 'passive' }, ports: [...[1, 2, 3, 4].map((n) => p(`XLR ${n} (front)`, 'in', 'audio-mic', 'xlr3-f', { face: 'front', alt_signals: ['audio-line'] })), ...[1, 2, 3, 4].map((n) => p(`Line ${n} (rear)`, 'out', 'audio-mic', 'bare-wire', { face: 'rear', alt_signals: ['audio-line'] }))], pass_through: [1, 2, 3, 4].map((n) => [`XLR ${n} (front)`, `Line ${n} (rear)`]) },
  { id: 'gen-patch-panel-24', model: '24-port Cat6 patch panel', category: 'patch-panel', power: { source: 'passive' }, rack: { mountable: true, units: 1 }, dimensions_mm: { width: 483, height: 44, depth: 100 }, ports: Array.from({ length: 24 }, (_, i) => p(`Port ${i + 1}`, 'io', 'ethernet', 'rj45-f', { face: 'front' })) },
];

let cache: DeviceModel[] | undefined;

/** The built-in library (normalised once, cached). */
export function builtinLibrary(): DeviceModel[] {
  if (cache) return cache;
  cache = RAW.map(({ id, ...raw }) => {
    const m = normalizeDeviceSpec({ manufacturer: 'Generic', confidence: 'medium', found: true, ...raw }, { origin: 'builtin', id });
    m.research = undefined;
    m.isModule = (raw as { is_module?: boolean }).is_module || undefined;
    m.tags = ['generic'];
    return m;
  });
  return cache;
}
