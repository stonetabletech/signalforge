import type { CategoryId, SignalFamily } from '../model/types';

export interface DeviceCategory {
  id: CategoryId;
  name: string;
  /** Prefix used for auto-numbered device tags, e.g. MIX-01. */
  prefix: string;
  family: SignalFamily;
  group: string;
  /** Device is a source/sink that is usually performed into (for advisor rules). */
  role?: 'mic' | 'instrument' | 'di' | 'mixer' | 'speaker' | 'amp' | 'power-source' | 'power-strip' | 'adapter' | 'hub' | 'converter' | 'splitter' | 'outlet' | 'ups' | 'computer' | 'camera' | 'display';
}

const d = (id: string, name: string, prefix: string, family: SignalFamily, group: string, role?: DeviceCategory['role']): DeviceCategory => ({ id, name, prefix, family, group, role });

export const CATEGORIES: DeviceCategory[] = [
  // Audio
  d('mixer', 'Mixing console', 'MIX', 'audio', 'Audio', 'mixer'),
  d('stagebox', 'Stage box / audio snake', 'SNK', 'audio', 'Audio'),
  d('microphone', 'Microphone (wired)', 'MIC', 'audio', 'Audio', 'mic'),
  d('wireless-mic', 'Wireless mic system / receiver', 'WMIC', 'audio', 'Audio', 'mic'),
  d('wireless-tx', 'Wireless transmitter / bodypack', 'WTX', 'rf', 'Audio'),
  d('iem', 'In-ear monitor system', 'IEM', 'audio', 'Audio'),
  d('di-box', 'DI box', 'DI', 'audio', 'Audio', 'di'),
  d('amplifier', 'Power amplifier', 'AMP', 'audio', 'Audio', 'amp'),
  d('speaker-active', 'Powered (active) speaker', 'SPK', 'audio', 'Audio', 'speaker'),
  d('speaker-passive', 'Passive speaker', 'SPK', 'audio', 'Audio', 'speaker'),
  d('subwoofer', 'Subwoofer', 'SUB', 'audio', 'Audio', 'speaker'),
  d('monitor-wedge', 'Stage monitor / wedge', 'MON', 'audio', 'Audio', 'speaker'),
  d('headphones', 'Headphones', 'HP', 'audio', 'Audio'),
  d('headphone-amp', 'Headphone amplifier', 'HPA', 'audio', 'Audio'),
  d('audio-interface', 'USB / audio interface', 'AIF', 'audio', 'Audio', 'converter'),
  d('dsp', 'DSP / speaker processor', 'DSP', 'audio', 'Audio'),
  d('equalizer', 'Graphic equaliser', 'EQ', 'audio', 'Audio'),
  d('dynamics', 'Compressor / gate / dynamics', 'DYN', 'audio', 'Audio'),
  d('effects', 'Effects processor', 'FX', 'audio', 'Audio'),
  d('feedback-suppressor', 'Feedback suppressor', 'FBS', 'audio', 'Audio'),
  d('instrument', 'Instrument (guitar, bass, violin...)', 'INS', 'audio', 'Instruments', 'instrument'),
  d('keyboard-instrument', 'Keyboard / piano / synth', 'KEYS', 'audio', 'Instruments', 'instrument'),
  d('drum-kit', 'Electronic drum kit', 'DRM', 'audio', 'Instruments', 'instrument'),
  d('instrument-amp', 'Instrument amplifier', 'IAMP', 'audio', 'Instruments'),
  d('pedal', 'Effects pedal / pedalboard', 'PED', 'audio', 'Instruments'),
  d('media-player', 'Media / CD / Bluetooth player', 'PLY', 'audio', 'Audio'),
  d('recorder', 'Audio recorder', 'REC', 'audio', 'Audio'),
  d('audio-splitter', 'Audio splitter / isolator', 'ASP', 'audio', 'Audio', 'splitter'),
  // Video
  d('camera', 'Camera (camcorder / mirrorless)', 'CAM', 'video', 'Video', 'camera'),
  d('ptz-camera', 'PTZ camera', 'PTZ', 'video', 'Video', 'camera'),
  d('webcam', 'Webcam', 'WEB', 'video', 'Video', 'camera'),
  d('video-switcher', 'Video switcher / mixer', 'VSW', 'video', 'Video'),
  d('video-converter', 'Video converter', 'CNV', 'video', 'Video', 'converter'),
  d('video-splitter', 'Video splitter / distribution amp', 'VSP', 'video', 'Video', 'splitter'),
  d('video-extender', 'Video extender (HDBaseT etc.)', 'EXT', 'video', 'Video'),
  d('matrix', 'Matrix switcher', 'MTX', 'video', 'Video'),
  d('capture', 'Capture device / card', 'CAP', 'video', 'Video', 'converter'),
  d('encoder', 'Streaming encoder / recorder', 'ENC', 'video', 'Video'),
  d('projector', 'Projector', 'PRJ', 'video', 'Video', 'display'),
  d('screen', 'Projection screen', 'SCR', 'video', 'Video'),
  d('tv', 'TV / large display', 'TV', 'video', 'Video', 'display'),
  d('monitor', 'Computer monitor', 'DISP', 'video', 'Video', 'display'),
  d('portable-monitor', 'Portable / field monitor', 'PMON', 'video', 'Video', 'display'),
  d('led-wall', 'LED wall / processor', 'LED', 'video', 'Video', 'display'),
  d('teleprompter', 'Teleprompter / confidence monitor', 'TLP', 'video', 'Video', 'display'),
  // Computers & IT
  d('computer', 'Desktop PC', 'PC', 'data', 'Computers', 'computer'),
  d('laptop', 'Laptop', 'LAP', 'data', 'Computers', 'computer'),
  d('tablet', 'Tablet / iPad', 'TAB', 'data', 'Computers', 'computer'),
  d('phone', 'Cellphone', 'PHN', 'data', 'Computers', 'computer'),
  d('card', 'Expansion card / module', 'CRD', 'data', 'Computers'),
  d('usb-hub', 'USB hub / dock', 'HUB', 'data', 'Computers', 'hub'),
  d('kvm', 'KVM switch', 'KVM', 'data', 'Computers'),
  d('keyboard', 'Keyboard (computer)', 'KB', 'data', 'Computers'),
  d('mouse', 'Mouse', 'MSE', 'data', 'Computers'),
  d('storage', 'Storage / NAS / drive', 'STO', 'data', 'Computers'),
  d('control-surface', 'Control surface (Stream Deck, MIDI)', 'CTL', 'control', 'Computers'),
  d('network-switch', 'Network switch', 'NSW', 'network', 'Network'),
  d('router', 'Router / firewall', 'RTR', 'network', 'Network'),
  d('access-point', 'Wi-Fi access point', 'WAP', 'network', 'Network'),
  d('modem', 'Modem / ONT / fibre box', 'ONT', 'network', 'Network'),
  d('patch-panel', 'Patch panel', 'PP', 'network', 'Infrastructure'),
  d('wall-plate', 'Wall plate / floor box', 'WP', 'audio', 'Infrastructure'),
  // Lighting & control
  d('lighting-fixture', 'Lighting fixture', 'LX', 'control', 'Lighting'),
  d('lighting-console', 'Lighting console / DMX controller', 'LXC', 'control', 'Lighting'),
  d('dmx-node', 'DMX node / splitter', 'DMXN', 'control', 'Lighting'),
  d('control-processor', 'Control processor / remote', 'CP', 'control', 'Control'),
  // Power
  d('wall-outlet', 'Wall socket outlet', 'WO', 'power', 'Power', 'outlet'),
  d('power-strip', 'Multiplug / power strip', 'PS', 'power', 'Power', 'power-strip'),
  d('ups', 'UPS', 'UPS', 'power', 'Power', 'ups'),
  d('inverter', 'Inverter / backup power', 'INV', 'power', 'Power', 'ups'),
  d('battery', 'Battery / battery bank', 'BAT', 'power', 'Power', 'power-source'),
  d('power-supply', 'Power supply / adapter (wall-wart)', 'PSU', 'power', 'Power', 'power-source'),
  d('power-conditioner', 'Power conditioner / distro', 'PDU', 'power', 'Power', 'power-strip'),
  d('generator', 'Generator', 'GEN', 'power', 'Power', 'power-source'),
  // Accessories
  d('adapter', 'Adapter / dongle', 'ADP', 'data', 'Accessories', 'adapter'),
  d('stand', 'Stand / mount', 'STD', 'data', 'Accessories'),
  d('rack', 'Rack / case', 'RCK', 'data', 'Accessories'),
  d('other', 'Other device', 'DEV', 'data', 'Other'),
];

const MAP = new Map(CATEGORIES.map((c) => [c.id, c]));
export function getCategory(id: string | undefined): DeviceCategory {
  return (id && MAP.get(id)) || MAP.get('other')!;
}
export function hasCategory(id: string): boolean {
  return MAP.has(id);
}

/** Map free text to a category id. */
export function resolveCategoryId(text: string | undefined): CategoryId {
  if (!text) return 'other';
  const t = text.toLowerCase().trim();
  if (MAP.has(t)) return t;
  const rules: [RegExp, string][] = [
    [/stage ?box|snake|multicore/, 'stagebox'],
    [/wireless.*(mic|receiver)|uhf/, 'wireless-mic'],
    [/bodypack|transmitter/, 'wireless-tx'],
    [/in-?ear|iem/, 'iem'],
    [/\bdi\b|direct box|di box|di-box/, 'di-box'],
    [/mixer|console|mixing desk/, 'mixer'],
    [/mic/, 'microphone'],
    [/sub ?woofer/, 'subwoofer'],
    [/wedge|stage monitor|foldback/, 'monitor-wedge'],
    [/passive speaker|passive loudspeaker/, 'speaker-passive'],
    [/speaker|loudspeaker|pa /, 'speaker-active'],
    [/power amp|amplifier/, 'amplifier'],
    [/audio interface|sound card|usb audio/, 'audio-interface'],
    [/equali[sz]er|graphic eq|\beq\b/, 'equalizer'],
    [/compressor|limiter|gate/, 'dynamics'],
    [/ptz/, 'ptz-camera'],
    [/webcam/, 'webcam'],
    [/camera|camcorder/, 'camera'],
    [/switcher|atem|vision mixer/, 'video-switcher'],
    [/converter/, 'video-converter'],
    [/splitter/, 'video-splitter'],
    [/extender|hdbaset/, 'video-extender'],
    [/capture/, 'capture'],
    [/encoder|streaming/, 'encoder'],
    [/projector/, 'projector'],
    [/portable monitor|field monitor/, 'portable-monitor'],
    [/\btv\b|television|display/, 'tv'],
    [/monitor/, 'monitor'],
    [/laptop|notebook|macbook/, 'laptop'],
    [/ipad|tablet/, 'tablet'],
    [/phone|iphone|cellphone|galaxy/, 'phone'],
    [/graphics card|gpu|capture card|network card|card/, 'card'],
    [/hub|dock/, 'usb-hub'],
    [/keyboard \(computer\)|computer keyboard/, 'keyboard'],
    [/piano|synth|keyboard/, 'keyboard-instrument'],
    [/guitar|bass|violin|instrument/, 'instrument'],
    [/mouse/, 'mouse'],
    [/switch/, 'network-switch'],
    [/router|firewall/, 'router'],
    [/access point|wifi|wi-fi/, 'access-point'],
    [/\bups\b|uninterruptible/, 'ups'],
    [/inverter/, 'inverter'],
    [/battery/, 'battery'],
    [/multiplug|power strip|extension|surge/, 'power-strip'],
    [/wall socket|outlet/, 'wall-outlet'],
    [/power supply|psu|adapter.*power|charger/, 'power-supply'],
    [/adapter|dongle/, 'adapter'],
    [/pc|computer|desktop/, 'computer'],
    [/light|fixture|par|moving head/, 'lighting-fixture'],
  ];
  for (const [re, id] of rules) if (re.test(t)) return id;
  return 'other';
}
