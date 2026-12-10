import type { CableTypeId, SignalFamily, SignalTypeId } from '../model/types';

export interface CableType {
  id: CableTypeId;
  name: string;
  family: SignalFamily;
  /** Signals this cable can physically/electrically carry properly. Empty = anything. */
  carries: SignalTypeId[];
  /** Carries it, but with a caveat. */
  caveats?: Partial<Record<SignalTypeId, string>>;
  /** Typical end connectors [A, B]. */
  ends?: [string, string];
  /** Recommended max passive length in metres. */
  maxLengthM?: number;
  notes?: string;
}

const AN = ['audio-mic', 'audio-line', 'audio-consumer', 'audio-instrument', 'audio-headphone'];
const IP = ['ethernet', 'dante', 'aes67', 'avb', 'ndi', 'artnet', 'poe'];

export const CABLE_TYPES: CableType[] = [
  { id: 'xlr-mic', name: 'Balanced mic/line cable (XLR-XLR)', family: 'audio', carries: ['audio-mic', 'audio-line', 'aes3', 'dmx'], caveats: { aes3: 'Works for short runs; use 110 ohm AES cable for long runs.', dmx: 'Mic cable is not 110 ohm - DMX may glitch on long runs. Use proper DMX cable.' }, ends: ['xlr3-f', 'xlr3-m'], maxLengthM: 100 },
  { id: 'trs-balanced', name: 'Balanced TRS cable (1/4" TRS)', family: 'audio', carries: ['audio-line', 'audio-headphone', 'audio-instrument', 'audio-consumer'], ends: ['jack-6.35-trs-m', 'jack-6.35-trs-m'], maxLengthM: 50 },
  { id: 'trs-xlr', name: 'TRS to XLR cable', family: 'audio', carries: ['audio-line', 'audio-mic', 'audio-consumer'], ends: ['jack-6.35-trs-m', 'xlr3-m'], maxLengthM: 50 },
  { id: 'ts-instrument', name: 'Instrument cable (1/4" TS, unbalanced)', family: 'audio', carries: ['audio-instrument', 'audio-line', 'audio-consumer'], caveats: { 'audio-line': 'Unbalanced - keep runs short (< 6 m) to avoid hum.' }, ends: ['jack-6.35-ts-m', 'jack-6.35-ts-m'], maxLengthM: 6, notes: 'Never use for speakers - too thin.' },
  { id: 'ts-xlr', name: 'TS to XLR (unbalanced) cable', family: 'audio', carries: ['audio-line', 'audio-consumer', 'audio-instrument'], ends: ['jack-6.35-ts-m', 'xlr3-m'], maxLengthM: 10 },
  { id: 'insert-y', name: 'Insert Y-cable (TRS to 2x TS)', family: 'audio', carries: ['audio-line'], ends: ['jack-6.35-trs-m', 'jack-6.35-ts-m'], maxLengthM: 5 },
  { id: 'aux-3.5', name: '3.5 mm stereo aux cable', family: 'audio', carries: ['audio-consumer', 'audio-headphone', 'audio-line'], ends: ['jack-3.5-trs-m', 'jack-3.5-trs-m'], maxLengthM: 5 },
  { id: 'aux-3.5-rca', name: '3.5 mm to 2x RCA cable', family: 'audio', carries: ['audio-consumer', 'audio-headphone', 'audio-line'], ends: ['jack-3.5-trs-m', 'rca-m'], maxLengthM: 5 },
  { id: 'aux-3.5-ts', name: '3.5 mm to 2x 1/4" TS cable', family: 'audio', carries: ['audio-consumer', 'audio-headphone', 'audio-line'], ends: ['jack-3.5-trs-m', 'jack-6.35-ts-m'], maxLengthM: 5 },
  { id: 'aux-3.5-xlr', name: '3.5 mm to 2x XLR cable', family: 'audio', carries: ['audio-consumer', 'audio-headphone', 'audio-line'], ends: ['jack-3.5-trs-m', 'xlr3-m'], maxLengthM: 5 },
  { id: 'rca-audio', name: 'RCA audio cable', family: 'audio', carries: ['audio-consumer', 'audio-line', 'spdif', 'composite'], caveats: { spdif: 'Use 75 ohm coax for S/PDIF.' }, ends: ['rca-m', 'rca-m'], maxLengthM: 5 },
  { id: 'rca-ts', name: 'RCA to 1/4" TS cable', family: 'audio', carries: ['audio-consumer', 'audio-line'], ends: ['rca-m', 'jack-6.35-ts-m'], maxLengthM: 5 },
  { id: 'speaker', name: 'Speaker cable', family: 'audio', carries: ['audio-speaker'], ends: ['speakon-cable', 'speakon-cable'], maxLengthM: 50, notes: 'Use 2.5 mm2 or heavier for long runs / low impedance.' },
  { id: 'multicore', name: 'Multicore / audio snake', family: 'audio', carries: [...AN, 'aes3'], maxLengthM: 100 },
  { id: 'aes-110', name: 'AES/EBU 110 ohm digital audio cable', family: 'audio', carries: ['aes3', 'dmx', 'audio-mic', 'audio-line'], ends: ['xlr3-f', 'xlr3-m'], maxLengthM: 100 },
  { id: 'toslink', name: 'TOSLINK optical cable', family: 'audio', carries: ['spdif', 'adat'], ends: ['toslink-m', 'toslink-m'], maxLengthM: 10 },
  { id: 'dmx', name: 'DMX cable (110 ohm)', family: 'control', carries: ['dmx', 'aes3', 'audio-mic', 'audio-line'], ends: ['xlr3-f', 'xlr3-m'], maxLengthM: 300 },
  { id: 'midi', name: 'MIDI cable (5-pin DIN)', family: 'control', carries: ['midi'], ends: ['din5-m', 'din5-m'], maxLengthM: 15 },
  { id: 'serial', name: 'Serial RS-232 cable', family: 'control', carries: ['rs232', 'rs485'], ends: ['db9-f', 'db9-m'], maxLengthM: 15 },
  { id: 'hdmi', name: 'HDMI cable', family: 'video', carries: ['hdmi', 'dvi'], ends: ['hdmi-a-m', 'hdmi-a-m'], maxLengthM: 15, notes: 'Over ~10-15 m use an active/fibre HDMI cable or HDBaseT.' },
  { id: 'hdmi-fibre', name: 'Active optical HDMI (fibre) cable', family: 'video', carries: ['hdmi'], ends: ['hdmi-a-m', 'hdmi-a-m'], maxLengthM: 100, notes: 'Directional - check the "source" end.' },
  { id: 'hdmi-mini', name: 'Mini/Micro HDMI to HDMI cable', family: 'video', carries: ['hdmi'], ends: ['hdmi-c-m', 'hdmi-a-m'], maxLengthM: 5 },
  { id: 'displayport', name: 'DisplayPort cable', family: 'video', carries: ['displayport'], ends: ['dp-m', 'dp-m'], maxLengthM: 3 },
  { id: 'dp-hdmi', name: 'DisplayPort to HDMI cable', family: 'video', carries: ['displayport', 'hdmi'], ends: ['dp-m', 'hdmi-a-m'], maxLengthM: 5 },
  { id: 'usbc-hdmi', name: 'USB-C to HDMI cable', family: 'video', carries: ['displayport', 'hdmi', 'usb'], ends: ['usb-c-m', 'hdmi-a-m'], maxLengthM: 3 },
  { id: 'dvi', name: 'DVI cable', family: 'video', carries: ['dvi', 'hdmi'], ends: ['dvi-m', 'dvi-m'], maxLengthM: 10 },
  { id: 'hdmi-dvi', name: 'HDMI to DVI cable', family: 'video', carries: ['hdmi', 'dvi'], ends: ['hdmi-a-m', 'dvi-m'], maxLengthM: 10 },
  { id: 'vga', name: 'VGA cable', family: 'video', carries: ['vga'], ends: ['vga-m', 'vga-m'], maxLengthM: 30, notes: 'Analogue video only - carries no audio.' },
  { id: 'sdi', name: 'SDI coax cable (75 ohm BNC)', family: 'video', carries: ['sdi', 'composite', 'wordclock', 'genlock', 'madi'], ends: ['bnc-m', 'bnc-m'], maxLengthM: 100, notes: '12G-SDI: ~50-70 m, 3G-SDI: ~100 m on good cable.' },
  { id: 'composite', name: 'Composite video cable (yellow RCA)', family: 'video', carries: ['composite', 'audio-consumer'], ends: ['rca-m', 'rca-m'], maxLengthM: 15 },
  { id: 'coax-tv', name: 'TV aerial coax', family: 'rf', carries: ['rf-tv'], ends: ['iec-coax-m', 'iec-coax-m'], maxLengthM: 50 },
  { id: 'antenna-coax', name: 'Antenna coax (50 ohm)', family: 'rf', carries: ['rf-wireless-mic', 'wifi'], ends: ['bnc-m', 'bnc-m'], maxLengthM: 30 },
  { id: 'cat5e', name: 'Cat5e network cable', family: 'network', carries: [...IP, 'aes50', 'ultranet', 'rs232', 'rs485', 'hdbaset'], caveats: { hdbaset: 'HDBaseT really wants solid-core Cat6/6A.' }, ends: ['rj45-m', 'rj45-m'], maxLengthM: 100 },
  { id: 'cat6', name: 'Cat6 network cable', family: 'network', carries: [...IP, 'aes50', 'ultranet', 'hdbaset', 'rs232', 'rs485'], ends: ['rj45-m', 'rj45-m'], maxLengthM: 100 },
  { id: 'cat6a', name: 'Cat6A network cable', family: 'network', carries: [...IP, 'aes50', 'ultranet', 'hdbaset'], ends: ['rj45-m', 'rj45-m'], maxLengthM: 100 },
  { id: 'fibre-om3', name: 'Fibre multimode OM3/OM4', family: 'network', carries: ['fiber', 'ethernet', 'dante', 'ndi', 'sdi', 'madi', 'hdmi'], ends: ['lc-plug', 'lc-plug'], maxLengthM: 300 },
  { id: 'fibre-os2', name: 'Fibre single-mode OS2', family: 'network', carries: ['fiber', 'ethernet', 'dante', 'ndi', 'sdi', 'madi', 'hdmi'], ends: ['lc-plug', 'lc-plug'], maxLengthM: 10000 },
  { id: 'usb2', name: 'USB 2.0 cable', family: 'data', carries: ['usb', 'usb-audio', 'usb-video', 'usb-power'], ends: ['usb-a-m', 'usb-b-m'], maxLengthM: 5, notes: 'Max 5 m passive; use an active extension or hub beyond that.' },
  { id: 'usb3', name: 'USB 3.x cable', family: 'data', carries: ['usb', 'usb-audio', 'usb-video', 'usb-power'], ends: ['usb-a-m', 'usb-c-m'], maxLengthM: 3 },
  { id: 'usbc', name: 'USB-C to USB-C cable', family: 'data', carries: ['usb', 'usb-audio', 'usb-video', 'usb-power', 'thunderbolt', 'displayport'], ends: ['usb-c-m', 'usb-c-m'], maxLengthM: 2, notes: 'Video/DP-alt-mode needs a full-featured cable.' },
  { id: 'usb-active', name: 'Active USB extension', family: 'data', carries: ['usb', 'usb-audio', 'usb-video', 'usb-power'], ends: ['usb-a-m', 'usb-a-f'], maxLengthM: 30 },
  { id: 'thunderbolt', name: 'Thunderbolt cable', family: 'data', carries: ['thunderbolt', 'usb', 'displayport', 'usb-power'], ends: ['usb-c-m', 'usb-c-m'], maxLengthM: 2 },
  { id: 'lightning-usb', name: 'Lightning to USB cable', family: 'data', carries: ['lightning', 'usb', 'usb-power', 'usb-audio'], ends: ['lightning-m', 'usb-a-m'], maxLengthM: 2 },
  { id: 'iec-lead', name: 'Mains power lead (IEC)', family: 'power', carries: ['ac-mains'], ends: ['sans164-1-plug', 'iec-c13'], maxLengthM: 5 },
  { id: 'extension', name: 'Mains extension lead / multiplug lead', family: 'power', carries: ['ac-mains'], ends: ['sans164-1-plug', 'sans164-2-socket'], maxLengthM: 30 },
  { id: 'powercon-lead', name: 'powerCON lead', family: 'power', carries: ['ac-mains'], ends: ['sans164-1-plug', 'powercon-blue-cable'], maxLengthM: 20 },
  { id: 'dc-lead', name: 'DC power lead', family: 'power', carries: ['dc-power', 'usb-power'], ends: ['dc-5.5x2.1-plug', 'dc-5.5x2.1-plug'], maxLengthM: 5 },
  { id: 'battery-cable', name: 'Battery / inverter cable', family: 'power', carries: ['battery', 'dc-power'], ends: ['battery-ring', 'battery-ring'], maxLengthM: 3 },
  { id: 'adapter', name: 'Adapter / dongle (direct mate)', family: 'data', carries: [], maxLengthM: 0.3 },
  { id: 'generic', name: 'Generic / other cable', family: 'data', carries: [] },
];

const MAP = new Map(CABLE_TYPES.map((c) => [c.id, c]));
export function getCableType(id: string | undefined): CableType | undefined {
  return id ? MAP.get(id) : undefined;
}

/** Pick the most suitable cable type for a signal and pair of end connectors. */
export function suggestCableType(signal: SignalTypeId | undefined, endA?: string, endB?: string): CableTypeId {
  const ends = [endA, endB].filter(Boolean) as string[];
  let best: { id: string; score: number } | undefined;
  for (const ct of CABLE_TYPES) {
    if (ct.id === 'generic' || ct.id === 'adapter' || ct.id === 'multicore' || ct.id === 'hdmi-fibre' || ct.id === 'usb-active') continue;
    let score = 0;
    if (signal && ct.carries.includes(signal)) score += 10;
    if (signal && ct.carries[0] === signal) score += 3;
    if (ct.ends) {
      for (const e of ends) if (ct.ends.includes(e)) score += 4;
      if (ends.length === 2 && ((ct.ends[0] === ends[0] && ct.ends[1] === ends[1]) || (ct.ends[0] === ends[1] && ct.ends[1] === ends[0]))) score += 4;
    }
    if (!best || score > best.score) best = { id: ct.id, score };
  }
  return best && best.score >= 10 ? best.id : 'generic';
}
