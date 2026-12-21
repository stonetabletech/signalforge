import type { SignalFamily, SignalTypeId } from '../model/types';

export interface SignalType {
  id: SignalTypeId;
  name: string;
  short: string;
  family: SignalFamily;
  digital: boolean;
  /** Analogue audio level class, used for level-mismatch checks. */
  level?: 'mic' | 'line' | 'consumer' | 'instrument' | 'headphone' | 'speaker';
  /** Runs over IP / Ethernet. */
  ip?: boolean;
  description: string;
}

export const FAMILY_INFO: Record<SignalFamily, { name: string; letter: string; color: string }> = {
  audio: { name: 'Audio', letter: 'A', color: '#3b82f6' },
  video: { name: 'Video', letter: 'V', color: '#ec4899' },
  network: { name: 'Network', letter: 'N', color: '#22c55e' },
  control: { name: 'Control', letter: 'C', color: '#f97316' },
  data: { name: 'Data / USB', letter: 'D', color: '#06b6d4' },
  power: { name: 'Power', letter: 'P', color: '#ef4444' },
  rf: { name: 'RF / Wireless', letter: 'R', color: '#a78bfa' },
};

export const SIGNAL_FAMILIES = Object.keys(FAMILY_INFO) as SignalFamily[];

const s = (
  id: string,
  name: string,
  short: string,
  family: SignalFamily,
  digital: boolean,
  description: string,
  extra: Partial<SignalType> = {},
): SignalType => ({ id, name, short, family, digital, description, ...extra });

export const SIGNAL_TYPES: SignalType[] = [
  // ---- Analogue audio
  s('audio-mic', 'Mic-level audio', 'MIC', 'audio', false, 'Balanced microphone level (approx -60 to -20 dBu).', { level: 'mic' }),
  s('audio-line', 'Line-level audio (+4 dBu)', 'LINE', 'audio', false, 'Professional line level, usually balanced.', { level: 'line' }),
  s('audio-consumer', 'Consumer line audio (-10 dBV)', 'AUX', 'audio', false, 'Unbalanced consumer level (RCA, 3.5 mm aux, phone/PC headphone out).', { level: 'consumer' }),
  s('audio-instrument', 'Instrument (Hi-Z)', 'INST', 'audio', false, 'High-impedance unbalanced instrument signal (guitar, bass pickups).', { level: 'instrument' }),
  s('audio-headphone', 'Headphone output', 'HP', 'audio', false, 'Amplified headphone level.', { level: 'headphone' }),
  s('audio-speaker', 'Speaker-level (amplified)', 'SPK', 'audio', false, 'High-power amplifier output to passive loudspeakers. Never connect to inputs.', { level: 'speaker' }),
  // ---- Digital audio
  s('aes3', 'AES3 digital audio', 'AES', 'audio', true, 'AES/EBU 2-channel digital audio (110 ohm, XLR).'),
  s('spdif', 'S/PDIF digital audio', 'SPDIF', 'audio', true, 'Consumer digital audio (coax RCA or TOSLINK optical).'),
  s('adat', 'ADAT Lightpipe', 'ADAT', 'audio', true, '8-channel optical digital audio.'),
  s('madi', 'MADI', 'MADI', 'audio', true, '64-channel digital audio over coax or fibre.'),
  s('dante', 'Dante audio-over-IP', 'DANTE', 'audio', true, 'Audinate Dante audio over Ethernet.', { ip: true }),
  s('aes67', 'AES67 audio-over-IP', 'AES67', 'audio', true, 'Interoperable audio over IP.', { ip: true }),
  s('avb', 'AVB / Milan', 'AVB', 'audio', true, 'IEEE AVB audio networking (needs AVB-capable switches).', { ip: true }),
  s('aes50', 'AES50 / SuperMAC', 'AES50', 'audio', true, 'Point-to-point digital audio over Cat5e (Behringer/Midas/Klark).'),
  s('ultranet', 'Ultranet', 'ULTRANET', 'audio', true, 'Behringer 16-ch personal-monitor protocol over Cat5 (not Ethernet).'),
  s('bluetooth-audio', 'Bluetooth audio', 'BT', 'rf', true, 'Wireless Bluetooth audio link.'),
  s('rf-wireless-mic', 'Wireless mic RF', 'UHF', 'rf', false, 'UHF/VHF wireless microphone / IEM link.'),
  // ---- Video
  s('hdmi', 'HDMI video+audio', 'HDMI', 'video', true, 'HDMI digital video with embedded audio.'),
  s('sdi', 'SDI video', 'SDI', 'video', true, 'Serial digital interface (HD/3G/6G/12G-SDI) with embedded audio, 75 ohm BNC.'),
  s('displayport', 'DisplayPort', 'DP', 'video', true, 'DisplayPort video (+audio).'),
  s('dvi', 'DVI video', 'DVI', 'video', true, 'DVI digital video (no audio).'),
  s('vga', 'VGA analogue video', 'VGA', 'video', false, 'Analogue RGBHV video. Carries NO audio.'),
  s('composite', 'Composite video', 'CVBS', 'video', false, 'Standard-definition analogue video (yellow RCA / BNC).'),
  s('component', 'Component video (YPbPr)', 'YPbPr', 'video', false, 'Analogue component video.'),
  s('s-video', 'S-Video', 'S-VID', 'video', false, 'Analogue Y/C video.'),
  s('hdbaset', 'HDBaseT', 'HDBT', 'video', true, 'HDMI/control/power extension over Cat6 (not Ethernet).'),
  s('ndi', 'NDI video-over-IP', 'NDI', 'video', true, 'NewTek/Vizrt NDI video over Ethernet.', { ip: true }),
  s('usb-video', 'USB video (UVC)', 'UVC', 'video', true, 'Webcam / capture device video over USB.'),
  s('rf-tv', 'RF TV / antenna', 'RF', 'rf', false, 'TV aerial / satellite coax signal.'),
  s('genlock', 'Genlock / reference', 'REF', 'video', false, 'Video sync reference (black burst / tri-level).'),
  // ---- Network
  s('ethernet', 'Ethernet (IP)', 'ETH', 'network', true, 'Ethernet data network (carries Dante, NDI, control, internet...).', { ip: true }),
  s('fiber', 'Fibre optic link', 'FIBRE', 'network', true, 'Optical fibre link (Ethernet, SDI, MADI, HDMI-over-fibre).'),
  s('wifi', 'Wi-Fi', 'WIFI', 'rf', true, 'Wireless LAN.', { ip: true }),
  // ---- Control
  s('dmx', 'DMX512', 'DMX', 'control', true, 'Lighting control (needs 110 ohm DMX cable + termination).'),
  s('artnet', 'Art-Net / sACN', 'ARTNET', 'control', true, 'Lighting control over Ethernet.', { ip: true }),
  s('rs232', 'RS-232 serial', 'RS232', 'control', true, 'Serial control (projectors, switchers, PTZ VISCA).'),
  s('rs485', 'RS-422/485 serial', 'RS485', 'control', true, 'Differential serial control (PTZ Pelco/VISCA 422).'),
  s('midi', 'MIDI', 'MIDI', 'control', true, 'MIDI control/note data (5-pin DIN).'),
  s('gpio', 'GPIO / contact closure', 'GPIO', 'control', false, 'General-purpose I/O, tally, footswitch.'),
  s('ir', 'Infrared control', 'IR', 'control', false, 'IR remote / emitter.'),
  s('timecode', 'Timecode (LTC)', 'LTC', 'control', false, 'Linear timecode.'),
  s('wordclock', 'Word clock', 'WCLK', 'control', false, 'Digital audio sync clock (75 ohm BNC).'),
  s('tally', 'Tally', 'TALLY', 'control', false, 'Camera tally signalling.'),
  // ---- Data
  s('usb', 'USB data', 'USB', 'data', true, 'USB data (keyboards, mice, audio interfaces, drives, cameras).'),
  s('usb-audio', 'USB audio', 'USB-A', 'data', true, 'USB class-compliant audio stream.'),
  s('thunderbolt', 'Thunderbolt', 'TB', 'data', true, 'Thunderbolt 3/4/5 (USB-C connector).'),
  s('lightning', 'Apple Lightning', 'LTNG', 'data', true, 'Apple Lightning data/charge.'),
  s('firewire', 'FireWire (IEEE 1394)', 'FW', 'data', true, 'FireWire 400/800 data (older audio interfaces, DV cameras, drives).'),
  s('pcie', 'PCIe slot', 'PCIe', 'data', true, 'Internal expansion slot.'),
  s('ps2', 'PS/2', 'PS2', 'data', false, 'Legacy keyboard / mouse.'),
  s('storage', 'Storage (SATA/SD)', 'STOR', 'data', true, 'Storage media / interface.'),
  // ---- Power
  s('ac-mains', 'AC mains power', 'AC', 'power', false, 'Mains power (230 V 50 Hz in South Africa).'),
  s('dc-power', 'DC power', 'DC', 'power', false, 'Low-voltage DC power.'),
  s('usb-power', 'USB charging power', 'USB-PWR', 'power', false, 'USB power only (5 V / USB-PD).'),
  s('poe', 'PoE (power over Ethernet)', 'PoE', 'power', false, 'Power delivered over Ethernet cable (used alongside the ethernet signal).'),
  s('battery', 'Battery', 'BATT', 'power', false, 'Battery terminals (inverter / UPS battery banks).'),
  // ---- Generic
  s('other', 'Other / unknown', 'OTHER', 'data', false, 'Unclassified signal - validation is relaxed.'),
];

const SIGNAL_MAP = new Map(SIGNAL_TYPES.map((x) => [x.id, x]));

export function getSignal(id: SignalTypeId | undefined): SignalType {
  return (id && SIGNAL_MAP.get(id)) || SIGNAL_MAP.get('other')!;
}

export function hasSignal(id: string): boolean {
  return SIGNAL_MAP.has(id);
}

export function signalFamily(id: SignalTypeId | undefined): SignalFamily {
  return getSignal(id).family;
}

/** Signals that ride over Ethernet/IP networks. */
export const IP_SIGNALS = SIGNAL_TYPES.filter((x) => x.ip).map((x) => x.id);

export interface Compatibility {
  level: 'ok' | 'info' | 'warning' | 'error';
  message?: string;
  fix?: string;
}

const ANALOG_AUDIO = new Set(['audio-mic', 'audio-line', 'audio-consumer', 'audio-instrument', 'audio-headphone']);

/**
 * Can a signal produced by an output (src) be fed into an input that expects dst?
 * Directional: e.g. DisplayPort -> HDMI via passive adapter is fine, HDMI -> DisplayPort is not.
 */
export function signalCompatibility(src: SignalTypeId, dst: SignalTypeId): Compatibility {
  if (src === dst) return { level: 'ok' };
  if (src === 'other' || dst === 'other') return { level: 'ok' };
  const a = getSignal(src);
  const b = getSignal(dst);

  // IP family: any IP protocol rides on an Ethernet port.
  const ipLike = (x: SignalType) => x.ip || x.id === 'ethernet' || x.id === 'fiber';
  if (ipLike(a) && ipLike(b)) {
    if ((a.id === 'avb' || b.id === 'avb') && a.id !== b.id)
      return { level: 'warning', message: 'AVB needs AVB/Milan-certified switches end-to-end.', fix: 'Confirm the switch supports AVB.' };
    if ((a.id === 'fiber') !== (b.id === 'fiber'))
      return { level: 'info', message: 'Fibre <-> copper needs a media converter or SFP module.' };
    return { level: 'ok' };
  }
  // PoE rides on ethernet ports
  if ((a.id === 'poe' && b.id === 'ethernet') || (a.id === 'ethernet' && b.id === 'poe')) return { level: 'ok' };

  // Speaker level is dangerous anywhere except a passive speaker input.
  if (a.level === 'speaker' && b.level !== 'speaker')
    return {
      level: 'error',
      message: 'Amplified speaker-level output into a non-speaker input - this can destroy the input.',
      fix: 'Connect amplifier outputs only to passive loudspeakers.',
    };
  if (b.level === 'speaker' && a.level !== 'speaker') {
    if (ANALOG_AUDIO.has(a.id))
      return {
        level: 'error',
        message: `${a.name} cannot drive a passive speaker directly.`,
        fix: 'Insert a power amplifier between the source and the passive speaker (or use an active speaker).',
      };
  }

  if (ANALOG_AUDIO.has(a.id) && ANALOG_AUDIO.has(b.id)) {
    const pair = `${a.level}>${b.level}`;
    switch (pair) {
      case 'mic>line':
      case 'mic>consumer':
        return { level: 'warning', message: 'Mic-level signal into a line input - it will be far too quiet and noisy.', fix: 'Use a mic preamp input (XLR mic input) instead.' };
      case 'line>mic':
      case 'consumer>mic':
      case 'headphone>mic':
        return { level: 'warning', message: `${a.name} into a mic input - risk of overload/distortion.`, fix: 'Use a line input, or engage the pad and turn the gain right down. A DI box with a pad also works.' };
      case 'instrument>mic':
        return { level: 'warning', message: 'Hi-Z instrument straight into a mic input - impedance mismatch (thin tone, hum on long runs).', fix: 'Insert a DI box: instrument -> DI (1/4") -> XLR -> mic input.' };
      case 'instrument>line':
      case 'instrument>consumer':
        return { level: 'warning', message: 'Hi-Z instrument into a line input - loads the pickups and loses tone; unbalanced run picks up hum.', fix: 'Use a DI box or an input marked Hi-Z/Instrument.' };
      case 'consumer>line':
      case 'line>consumer':
        return { level: 'info', message: 'Consumer (-10 dBV) and pro (+4 dBu) levels differ by ~12 dB; adjust gain.' };
      case 'headphone>line':
      case 'headphone>consumer':
        return { level: 'info', message: 'Headphone output used as a line source - works, but keep the volume moderate and expect it to be unbalanced.' };
      case 'line>instrument':
      case 'consumer>instrument':
      case 'mic>instrument':
        return { level: 'info', message: 'Feeding a Hi-Z instrument input - works but check levels.' };
      default:
        return { level: 'info', message: `${a.name} -> ${b.name}: check levels.` };
    }
  }

  // Digital audio <-> analogue
  if (a.family === 'audio' && b.family === 'audio' && a.digital !== b.digital)
    return {
      level: 'error',
      message: `${a.name} is ${a.digital ? 'digital' : 'analogue'} but the input expects ${b.name} (${b.digital ? 'digital' : 'analogue'}).`,
      fix: a.digital ? 'Add a digital-to-analogue converter (e.g. Dante AVIO / DAC).' : 'Add an analogue-to-digital converter / interface.',
    };
  if (a.family === 'audio' && b.family === 'audio')
    return { level: 'error', message: `${a.name} and ${b.name} are different digital audio formats.`, fix: 'Add a format converter.' };

  // USB family
  if ((a.id === 'usb' || a.id === 'usb-audio' || a.id === 'usb-video' || a.id === 'thunderbolt') &&
      (b.id === 'usb' || b.id === 'usb-audio' || b.id === 'usb-video' || b.id === 'thunderbolt'))
    return { level: 'ok' };
  if ((a.id === 'usb' && b.id === 'usb-power') || (a.id === 'usb-power' && b.id === 'usb'))
    return { level: 'info', message: 'USB port used for power/charging only.' };

  // Video conversions
  const v = `${a.id}>${b.id}`;
  const videoRules: Record<string, Compatibility> = {
    'hdmi>dvi': { level: 'info', message: 'HDMI -> DVI works with a passive adapter, but audio is lost.' },
    'dvi>hdmi': { level: 'info', message: 'DVI -> HDMI works with a passive adapter (no audio).' },
    'displayport>hdmi': { level: 'info', message: 'DisplayPort -> HDMI works with a passive DP++ adapter (active adapter for 4K60/multi-stream).' },
    'displayport>dvi': { level: 'info', message: 'DisplayPort -> DVI works with a DP++ adapter.' },
    'hdmi>displayport': { level: 'error', message: 'HDMI cannot feed a DisplayPort input passively.', fix: 'Use an ACTIVE HDMI-to-DisplayPort converter (USB-powered).' },
    'hdmi>sdi': { level: 'error', message: 'HDMI and SDI are different signals.', fix: 'Add an HDMI-to-SDI converter (e.g. Blackmagic Micro Converter HDMI to SDI).' },
    'sdi>hdmi': { level: 'error', message: 'SDI and HDMI are different signals.', fix: 'Add an SDI-to-HDMI converter (e.g. Blackmagic Micro Converter SDI to HDMI).' },
    'hdmi>vga': { level: 'error', message: 'HDMI is digital; VGA is analogue.', fix: 'Use an active HDMI-to-VGA converter (most include a 3.5 mm audio out).' },
    'vga>hdmi': { level: 'error', message: 'VGA is analogue; HDMI is digital.', fix: 'Use an active VGA-to-HDMI converter/scaler.' },
    'hdmi>hdbaset': { level: 'error', message: 'HDBaseT needs an extender transmitter.', fix: 'Add an HDBaseT transmitter/receiver pair.' },
    'hdbaset>hdmi': { level: 'error', message: 'HDBaseT needs an extender receiver.', fix: 'Add an HDBaseT receiver.' },
    'hdmi>usb-video': { level: 'error', message: 'A PC cannot take HDMI directly over USB.', fix: 'Use a USB HDMI capture device (UVC).' },
    'sdi>usb-video': { level: 'error', message: 'SDI into a PC needs a capture device.', fix: 'Use an SDI capture card / USB capture device.' },
  };
  if (videoRules[v]) return videoRules[v];

  // Embedded audio sources into audio inputs
  if ((a.id === 'hdmi' || a.id === 'sdi') && b.family === 'audio')
    return { level: 'error', message: `${a.name} carries embedded audio but cannot plug into an audio input.`, fix: 'Use an audio de-embedder / extractor.' };

  if (a.family === 'video' && b.family === 'video')
    return { level: 'error', message: `${a.name} and ${b.name} are incompatible video formats.`, fix: 'Add a suitable video converter / scaler.' };

  // Power
  if (a.family === 'power' && b.family === 'power') {
    if (a.id === 'ac-mains' || b.id === 'ac-mains')
      return { level: 'error', message: 'AC mains and low-voltage DC are not interchangeable.', fix: 'Use the correct power supply / adapter.' };
    if ((a.id === 'usb-power' && b.id === 'dc-power') || (a.id === 'dc-power' && b.id === 'usb-power'))
      return { level: 'warning', message: 'USB power (5 V) into a DC input - only safe if the device expects 5 V.', fix: 'Check the device rating plate.' };
    return { level: 'warning', message: `${a.name} -> ${b.name}: check voltage and polarity.` };
  }

  // Control
  if (a.family === 'control' && b.family === 'control')
    return { level: 'error', message: `${a.name} and ${b.name} are different control protocols.`, fix: 'Use a protocol converter / interface.' };

  return {
    level: 'error',
    message: `${a.name} (${FAMILY_INFO[a.family].name}) cannot connect to ${b.name} (${FAMILY_INFO[b.family].name}).`,
    fix: 'Check the ports - these carry different kinds of signal.',
  };
}
