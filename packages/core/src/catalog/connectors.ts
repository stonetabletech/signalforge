import type { ConnectorId, Gender, SignalTypeId } from '../model/types';

export type ConnectorGroup = 'audio' | 'video' | 'network' | 'data' | 'power-mains' | 'power-iec' | 'power-dc' | 'rf' | 'control' | 'generic';

/** Glyph used to draw the connector on panel diagrams. */
export type ConnectorShape =
  | 'xlr' | 'combo' | 'jack' | 'minijack' | 'rca' | 'speakon' | 'binding' | 'bnc' | 'hdmi' | 'dp' | 'dvi' | 'vga' | 'dsub'
  | 'rj45' | 'usb-a' | 'usb-b' | 'usb-c' | 'usb-micro' | 'iec' | 'sans-large' | 'sans-compact' | 'euro' | 'dc' | 'powercon'
  | 'fiber' | 'optical' | 'din' | 'euroblock' | 'terminal' | 'coax' | 'sfp' | 'wireless' | 'generic';

export interface ConnectorType {
  id: ConnectorId;
  name: string;
  aliases: string[];
  gender: Gender;
  group: ConnectorGroup;
  shape: ConnectorShape;
  standard?: string;
  rating?: string;
  description?: string;
  typicalSignals: SignalTypeId[];
  /** Filled in from MATING_PAIRS. */
  mates: ConnectorId[];
  looseMates: ConnectorId[];
}

type Def = Omit<ConnectorType, 'mates' | 'looseMates'>;

const c = (
  id: string,
  name: string,
  gender: Gender,
  group: ConnectorGroup,
  shape: ConnectorShape,
  typicalSignals: SignalTypeId[],
  extra: Partial<Def> = {},
): Def => ({ id, name, gender, group, shape, typicalSignals, aliases: [], ...extra });

const AUDIO_ANALOG = ['audio-mic', 'audio-line', 'audio-consumer', 'audio-instrument', 'audio-headphone'];

const DEFS: Def[] = [
  // ---------------- Audio
  c('xlr3-m', 'XLR 3-pin male', 'male', 'audio', 'xlr', ['audio-mic', 'audio-line', 'aes3', 'dmx'], { aliases: ['xlr male', 'xlrm', 'xlr3m', 'xlr-m', 'cannon male', 'male xlr'] }),
  c('xlr3-f', 'XLR 3-pin female', 'female', 'audio', 'xlr', ['audio-mic', 'audio-line', 'aes3', 'dmx'], { aliases: ['xlr female', 'xlrf', 'xlr3f', 'xlr-f', 'female xlr', 'xlr input'] }),
  c('combo-xlr-jack', 'XLR / 1/4" combo socket', 'female', 'audio', 'combo', ['audio-mic', 'audio-line', 'audio-instrument'], { aliases: ['combo', 'combo jack', 'neutrik combo', 'xlr/trs combo', 'xlr-1/4 combo'] }),
  c('xlr4-m', 'XLR 4-pin male', 'male', 'power-dc', 'xlr', ['dc-power', 'audio-line'], { aliases: ['4-pin xlr male'], description: 'Common 12 V DC power connector on cameras/monitors; also intercom.' }),
  c('xlr4-f', 'XLR 4-pin female', 'female', 'power-dc', 'xlr', ['dc-power', 'audio-line'], { aliases: ['4-pin xlr female'] }),
  c('xlr5-m', 'XLR 5-pin male', 'male', 'control', 'xlr', ['dmx'], { aliases: ['5-pin xlr male', 'dmx male'] }),
  c('xlr5-f', 'XLR 5-pin female', 'female', 'control', 'xlr', ['dmx'], { aliases: ['5-pin xlr female', 'dmx female'] }),
  c('ta3-m', 'Mini-XLR TA3 male', 'male', 'audio', 'xlr', AUDIO_ANALOG, { aliases: ['ta3m', 'mini xlr 3'] }),
  c('ta3-f', 'Mini-XLR TA3 female', 'female', 'audio', 'xlr', AUDIO_ANALOG, { aliases: ['ta3f'] }),
  c('ta4-m', 'Mini-XLR TA4 male (bodypack socket)', 'male', 'audio', 'xlr', ['audio-mic', 'audio-instrument'], { aliases: ['ta4m', 'mini xlr 4 male'] }),
  c('ta4-f', 'Mini-XLR TA4F (lav/headset plug)', 'female', 'audio', 'xlr', ['audio-mic', 'audio-instrument'], { aliases: ['ta4f', 'mini xlr 4 female', 'tqg'] }),
  c('ta5-m', 'Mini-XLR TA5 male', 'male', 'audio', 'xlr', ['audio-mic', 'audio-line', 'timecode'], { aliases: ['ta5m', 'mini xlr 5'] }),
  c('ta5-f', 'Mini-XLR TA5 female', 'female', 'audio', 'xlr', ['audio-mic', 'audio-line', 'timecode'], { aliases: ['ta5f'] }),
  c('jack-6.35-ts-m', '1/4" (6.35 mm) TS jack plug - mono', 'male', 'audio', 'jack', ['audio-instrument', 'audio-line', 'audio-consumer'], { aliases: ['ts', 'ts plug', 'guitar jack', 'mono jack', '6.3mm mono', '1/4 mono', 'quarter inch mono', 'instrument jack'] }),
  c('jack-6.35-trs-m', '1/4" (6.35 mm) TRS jack plug - stereo/balanced', 'male', 'audio', 'jack', ['audio-line', 'audio-headphone'], { aliases: ['trs', 'trs plug', 'stereo jack', '6.3mm stereo', '1/4 trs', 'balanced jack', 'quarter inch stereo'] }),
  c('jack-6.35-f', '1/4" (6.35 mm) jack socket', 'female', 'audio', 'jack', ['audio-line', 'audio-instrument', 'audio-headphone'], { aliases: ['1/4 socket', '6.3mm socket', 'jack socket', 'trs socket', 'ts socket', '1/4" input', 'quarter inch socket'] }),
  c('jack-3.5-ts-m', '3.5 mm TS mini-jack plug - mono', 'male', 'audio', 'minijack', ['audio-consumer', 'ir'], { aliases: ['3.5mm mono'] }),
  c('jack-3.5-trs-m', '3.5 mm TRS mini-jack plug - stereo (aux)', 'male', 'audio', 'minijack', ['audio-consumer', 'audio-headphone'], { aliases: ['aux', 'aux cable', '3.5mm', '3.5 mm', '1/8"', 'mini jack', 'minijack', 'headphone plug', '3.5mm stereo'] }),
  c('jack-3.5-trrs-m', '3.5 mm TRRS plug - headset', 'male', 'audio', 'minijack', ['audio-consumer', 'audio-headphone', 'audio-mic'], { aliases: ['trrs', 'headset jack', 'phone headset'] }),
  c('jack-3.5-f', '3.5 mm mini-jack socket', 'female', 'audio', 'minijack', ['audio-consumer', 'audio-headphone', 'audio-mic'], { aliases: ['3.5mm socket', 'aux in', 'headphone socket', 'line in 3.5', 'mic in 3.5'] }),
  c('jack-3.5-lock-m', 'Locking 3.5 mm TRS plug (screw-lock, Sennheiser-style)', 'male', 'audio', 'minijack', ['audio-mic', 'audio-line', 'audio-consumer'], { aliases: ['locking 3.5', 'screw lock 3.5', 'screw-lock mini jack', 'sennheiser bodypack jack'] }),
  c('jack-3.5-lock-f', 'Locking 3.5 mm TRS socket (screw-lock, Sennheiser-style)', 'female', 'audio', 'minijack', ['audio-mic', 'audio-line', 'audio-consumer'], { aliases: ['locking 3.5 socket', 'bodypack input'] }),
  c('jack-2.5-m', '2.5 mm sub-mini jack plug', 'male', 'audio', 'minijack', ['audio-consumer', 'gpio'], { aliases: ['2.5mm'] }),
  c('jack-2.5-f', '2.5 mm sub-mini jack socket', 'female', 'audio', 'minijack', ['audio-consumer', 'gpio'], { aliases: ['2.5mm socket'] }),
  c('rca-m', 'RCA (phono) plug', 'male', 'audio', 'rca', ['audio-consumer', 'composite', 'spdif', 'component'], { aliases: ['rca', 'phono', 'cinch', 'rca male', 'phono plug'] }),
  c('rca-f', 'RCA (phono) socket', 'female', 'audio', 'rca', ['audio-consumer', 'composite', 'spdif', 'component'], { aliases: ['rca socket', 'rca female', 'phono socket', 'rca input'] }),
  c('speakon-cable', 'speakON NL4FC/NL2FC cable connector', 'female', 'audio', 'speakon', ['audio-speaker'], { aliases: ['speakon', 'speakon plug', 'nl4fc', 'nl2fc', 'nl4fx'] }),
  c('speakon-chassis', 'speakON NL4/NL2 chassis socket', 'male', 'audio', 'speakon', ['audio-speaker'], { aliases: ['speakon socket', 'nl4mp', 'nl2mp', 'speakon input'] }),
  c('speakon8-cable', 'speakON NL8 cable connector', 'female', 'audio', 'speakon', ['audio-speaker'], { aliases: ['nl8fc'] }),
  c('speakon8-chassis', 'speakON NL8 chassis socket', 'male', 'audio', 'speakon', ['audio-speaker'], { aliases: ['nl8mpr'] }),
  c('binding-post', 'Binding post / 4 mm banana socket', 'female', 'audio', 'binding', ['audio-speaker', 'dc-power'], { aliases: ['banana socket', 'binding posts', 'speaker terminals'] }),
  c('banana-m', '4 mm banana plug', 'male', 'audio', 'binding', ['audio-speaker'], { aliases: ['banana', 'banana plug'] }),
  c('spring-terminal', 'Spring-clip speaker terminal', 'female', 'audio', 'terminal', ['audio-speaker'], { aliases: ['spring clip', 'push terminal'] }),
  c('euroblock-header', 'Euroblock / Phoenix header (device side)', 'male', 'audio', 'euroblock', ['audio-line', 'audio-mic', 'rs232', 'rs485', 'gpio', 'audio-speaker', 'dc-power'], { aliases: ['phoenix', 'euroblock', 'terminal block', 'captive screw'] }),
  c('euroblock-plug', 'Euroblock / Phoenix pluggable plug', 'female', 'audio', 'euroblock', ['audio-line', 'audio-mic', 'rs232', 'rs485', 'gpio', 'audio-speaker', 'dc-power'], { aliases: ['phoenix plug', 'euroblock plug'] }),
  c('db25-m', 'DB25 male (Tascam/AES59 multichannel)', 'male', 'audio', 'dsub', ['audio-line', 'aes3'], { aliases: ['db25', 'd-sub 25', 'tascam db25'] }),
  c('db25-f', 'DB25 female (Tascam/AES59 multichannel)', 'female', 'audio', 'dsub', ['audio-line', 'aes3'], { aliases: ['db25 socket'] }),
  c('toslink-m', 'TOSLINK optical plug', 'male', 'audio', 'optical', ['spdif', 'adat'], { aliases: ['toslink', 'optical', 'optical audio', 'spdif optical'] }),
  c('toslink-f', 'TOSLINK optical socket', 'female', 'audio', 'optical', ['spdif', 'adat'], { aliases: ['optical out', 'optical in', 'toslink socket'] }),
  c('toslink-mini-m', 'Mini-TOSLINK (3.5 mm optical) plug', 'male', 'audio', 'optical', ['spdif'], { aliases: ['mini toslink'] }),
  c('toslink-mini-f', 'Mini-TOSLINK / combo optical socket', 'female', 'audio', 'optical', ['spdif'], {}),
  c('tt-bantam-m', 'TT / Bantam patch plug', 'male', 'audio', 'jack', ['audio-line'], { aliases: ['bantam', 'tt'] }),
  c('tt-bantam-f', 'TT / Bantam patch socket', 'female', 'audio', 'jack', ['audio-line'], {}),
  c('multipin-m', 'Multipin snake connector (male)', 'male', 'audio', 'generic', ['audio-mic', 'audio-line'], { aliases: ['multipin', 'snake connector', 'harting'] }),
  c('multipin-f', 'Multipin snake connector (female)', 'female', 'audio', 'generic', ['audio-mic', 'audio-line'], {}),
  c('din5-m', '5-pin DIN plug (MIDI)', 'male', 'control', 'din', ['midi'], { aliases: ['midi', 'midi plug', 'din5'] }),
  c('din5-f', '5-pin DIN socket (MIDI)', 'female', 'control', 'din', ['midi'], { aliases: ['midi in', 'midi out', 'midi socket'] }),

  // ---------------- Video
  c('hdmi-a-m', 'HDMI Type A plug', 'male', 'video', 'hdmi', ['hdmi', 'dvi'], { aliases: ['hdmi', 'hdmi plug', 'hdmi male'] }),
  c('hdmi-a-f', 'HDMI Type A socket', 'female', 'video', 'hdmi', ['hdmi', 'dvi'], { aliases: ['hdmi socket', 'hdmi port', 'hdmi in', 'hdmi out', 'hdmi female'] }),
  c('hdmi-c-m', 'Mini HDMI (Type C) plug', 'male', 'video', 'hdmi', ['hdmi'], { aliases: ['mini hdmi'] }),
  c('hdmi-c-f', 'Mini HDMI (Type C) socket', 'female', 'video', 'hdmi', ['hdmi'], { aliases: ['mini hdmi socket'] }),
  c('hdmi-d-m', 'Micro HDMI (Type D) plug', 'male', 'video', 'hdmi', ['hdmi'], { aliases: ['micro hdmi'] }),
  c('hdmi-d-f', 'Micro HDMI (Type D) socket', 'female', 'video', 'hdmi', ['hdmi'], { aliases: ['micro hdmi socket'] }),
  c('dp-m', 'DisplayPort plug', 'male', 'video', 'dp', ['displayport'], { aliases: ['displayport', 'dp'] }),
  c('dp-f', 'DisplayPort socket', 'female', 'video', 'dp', ['displayport'], { aliases: ['displayport socket', 'dp port'] }),
  c('mdp-m', 'Mini DisplayPort plug', 'male', 'video', 'dp', ['displayport', 'thunderbolt'], { aliases: ['mini displayport', 'mini dp', 'thunderbolt 2'] }),
  c('mdp-f', 'Mini DisplayPort socket', 'female', 'video', 'dp', ['displayport', 'thunderbolt'], { aliases: ['mini dp socket'] }),
  c('dvi-m', 'DVI plug (DVI-D/DVI-I)', 'male', 'video', 'dvi', ['dvi', 'vga'], { aliases: ['dvi', 'dvi-d', 'dvi-i'] }),
  c('dvi-f', 'DVI socket (DVI-D/DVI-I)', 'female', 'video', 'dvi', ['dvi', 'vga'], { aliases: ['dvi socket', 'dvi port'] }),
  c('dvi-d-m', 'DVI-D plug (digital only)', 'male', 'video', 'dvi', ['dvi'], { aliases: ['dvi-d plug', 'dvi-d dual link', 'dvi-d single link'] }),
  c('dvi-d-f', 'DVI-D socket (digital only)', 'female', 'video', 'dvi', ['dvi'], { aliases: ['dvi-d socket', 'dvi-d port'] }),
  c('dvi-i-m', 'DVI-I plug (digital + analogue)', 'male', 'video', 'dvi', ['dvi', 'vga'], { aliases: ['dvi-i plug'] }),
  c('dvi-i-f', 'DVI-I socket (digital + analogue)', 'female', 'video', 'dvi', ['dvi', 'vga'], { aliases: ['dvi-i socket', 'dvi-i port'] }),
  c('dvi-a-m', 'DVI-A plug (analogue only)', 'male', 'video', 'dvi', ['vga'], { aliases: ['dvi-a plug'] }),
  c('dvi-a-f', 'DVI-A socket (analogue only)', 'female', 'video', 'dvi', ['vga'], { aliases: ['dvi-a socket'] }),
  c('scart-m', 'SCART (21-pin) plug', 'male', 'video', 'generic', ['composite', 's-video', 'audio-consumer'], { aliases: ['scart', 'peritel', 'euro av'] }),
  c('scart-f', 'SCART (21-pin) socket', 'female', 'video', 'generic', ['composite', 's-video', 'audio-consumer'], { aliases: ['scart socket'] }),
  c('vga-m', 'VGA (HD15 / DE-15) plug', 'male', 'video', 'vga', ['vga'], { aliases: ['vga', 'd-sub 15', 'hd15', 'de-15', 'rgb'] }),
  c('vga-f', 'VGA (HD15 / DE-15) socket', 'female', 'video', 'vga', ['vga'], { aliases: ['vga socket', 'vga port', 'vga in'] }),
  c('bnc-m', 'BNC plug', 'male', 'video', 'bnc', ['sdi', 'composite', 'wordclock', 'genlock', 'madi', 'rf-wireless-mic'], { aliases: ['bnc', 'bnc plug', 'sdi cable end'] }),
  c('bnc-f', 'BNC socket', 'female', 'video', 'bnc', ['sdi', 'composite', 'wordclock', 'genlock', 'madi', 'rf-wireless-mic'], { aliases: ['bnc socket', 'sdi port', 'sdi in', 'sdi out', 'antenna bnc'] }),
  c('hdbnc-m', 'HD-BNC plug', 'male', 'video', 'bnc', ['sdi'], { aliases: ['hd-bnc'] }),
  c('hdbnc-f', 'HD-BNC socket', 'female', 'video', 'bnc', ['sdi'], {}),
  c('din-1.0-2.3-m', 'DIN 1.0/2.3 plug', 'male', 'video', 'bnc', ['sdi'], { aliases: ['din 1.0/2.3', 'micro bnc'] }),
  c('din-1.0-2.3-f', 'DIN 1.0/2.3 socket', 'female', 'video', 'bnc', ['sdi'], {}),
  c('mini-din4-m', 'S-Video (4-pin mini-DIN) plug', 'male', 'video', 'din', ['s-video'], { aliases: ['s-video'] }),
  c('mini-din4-f', 'S-Video (4-pin mini-DIN) socket', 'female', 'video', 'din', ['s-video'], {}),
  c('f-type-m', 'F-type coax plug', 'male', 'rf', 'coax', ['rf-tv'], { aliases: ['f connector', 'satellite coax', 'dstv cable'] }),
  c('f-type-f', 'F-type coax socket', 'female', 'rf', 'coax', ['rf-tv'], { aliases: ['lnb in', 'f socket'] }),
  c('iec-coax-m', 'TV aerial plug (Belling-Lee / IEC 61169-2)', 'male', 'rf', 'coax', ['rf-tv'], { aliases: ['tv aerial plug', 'pal plug', 'belling-lee', 'aerial plug', 'antenna plug'] }),
  c('iec-coax-f', 'TV aerial socket (Belling-Lee / IEC 61169-2)', 'female', 'rf', 'coax', ['rf-tv'], { aliases: ['tv aerial socket', 'ant in', 'rf in'] }),
  c('sma-m', 'SMA plug (antenna)', 'male', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], { aliases: ['sma'] }),
  c('sma-f', 'SMA socket (antenna)', 'female', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], {}),
  c('rp-sma-m', 'RP-SMA plug (reverse polarity)', 'male', 'rf', 'coax', ['wifi', 'rf-wireless-mic'], { aliases: ['rp-sma', 'rpsma', 'reverse polarity sma', 'wifi antenna'] }),
  c('rp-sma-f', 'RP-SMA socket (reverse polarity)', 'female', 'rf', 'coax', ['wifi', 'rf-wireless-mic'], { aliases: ['rp-sma socket', 'router antenna socket'] }),
  c('n-type-m', 'N-type plug', 'male', 'rf', 'coax', ['rf-wireless-mic', 'wifi', 'rf-tv'], { aliases: ['n type', 'n-type', 'n connector'] }),
  c('n-type-f', 'N-type socket', 'female', 'rf', 'coax', ['rf-wireless-mic', 'wifi', 'rf-tv'], { aliases: ['n-type socket'] }),
  c('tnc-m', 'TNC plug', 'male', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], { aliases: ['tnc'] }),
  c('tnc-f', 'TNC socket', 'female', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], { aliases: ['tnc socket'] }),
  c('rp-tnc-m', 'RP-TNC plug (reverse polarity)', 'male', 'rf', 'coax', ['wifi'], { aliases: ['rp-tnc', 'reverse polarity tnc'] }),
  c('rp-tnc-f', 'RP-TNC socket (reverse polarity)', 'female', 'rf', 'coax', ['wifi'], { aliases: ['rp-tnc socket'] }),
  c('mcx-m', 'MCX plug', 'male', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], { aliases: ['mcx'] }),
  c('mcx-f', 'MCX socket', 'female', 'rf', 'coax', ['rf-wireless-mic', 'wifi'], { aliases: ['mcx socket'] }),
  c('mmcx-m', 'MMCX plug', 'male', 'rf', 'coax', ['rf-wireless-mic', 'audio-headphone'], { aliases: ['mmcx', 'iem cable connector'] }),
  c('mmcx-f', 'MMCX socket', 'female', 'rf', 'coax', ['rf-wireless-mic', 'audio-headphone'], { aliases: ['mmcx socket'] }),

  // ---------------- Network
  c('rj45-m', 'RJ45 (8P8C) plug', 'male', 'network', 'rj45', ['ethernet', 'dante', 'ndi', 'poe', 'hdbaset', 'aes50', 'ultranet', 'artnet', 'rs232', 'rs485'], { aliases: ['rj45', 'ethernet plug', 'network cable end', 'lan plug', '8p8c'] }),
  c('rj45-f', 'RJ45 (8P8C) socket', 'female', 'network', 'rj45', ['ethernet', 'dante', 'ndi', 'poe', 'hdbaset', 'aes50', 'ultranet', 'artnet', 'rs232', 'rs485'], { aliases: ['rj45 port', 'ethernet port', 'lan port', 'network port', 'rj45 socket'] }),
  c('ethercon-cable', 'etherCON cable connector', 'male', 'network', 'rj45', ['ethernet', 'dante', 'aes50'], { aliases: ['ethercon'] }),
  c('ethercon-chassis', 'etherCON chassis (accepts RJ45)', 'female', 'network', 'rj45', ['ethernet', 'dante', 'aes50'], { aliases: ['ethercon socket'] }),
  c('rj11-m', 'RJ11 / RJ12 (6P2C / 6P4C / 6P6C) plug', 'male', 'network', 'rj45', ['other'], { aliases: ['rj11', 'rj12', 'telephone plug', '6p4c', '6p6c', '6p2c'] }),
  c('rj11-f', 'RJ11 / RJ12 (6P2C / 6P4C / 6P6C) socket', 'female', 'network', 'rj45', ['other'], { aliases: ['phone socket', 'rj12 socket'] }),
  c('sfp-cage', 'SFP/SFP+ cage (empty slot)', 'female', 'network', 'sfp', ['fiber', 'ethernet'], { aliases: ['sfp', 'sfp+', 'sfp port'] }),
  c('sfp-module', 'SFP/SFP+ transceiver module', 'male', 'network', 'sfp', ['fiber', 'ethernet'], { aliases: ['sfp module', 'transceiver'] }),
  c('lc-plug', 'Fibre LC plug (duplex)', 'male', 'network', 'fiber', ['fiber'], { aliases: ['lc', 'lc duplex'] }),
  c('lc-port', 'Fibre LC port', 'female', 'network', 'fiber', ['fiber'], { aliases: ['lc port'] }),
  c('sc-plug', 'Fibre SC plug', 'male', 'network', 'fiber', ['fiber'], { aliases: ['sc'] }),
  c('sc-port', 'Fibre SC port', 'female', 'network', 'fiber', ['fiber'], {}),
  c('st-plug', 'Fibre ST plug', 'male', 'network', 'fiber', ['fiber'], { aliases: ['st'] }),
  c('st-port', 'Fibre ST port', 'female', 'network', 'fiber', ['fiber'], {}),
  c('opticalcon-cable', 'opticalCON DUO cable connector', 'male', 'network', 'fiber', ['fiber'], { aliases: ['opticalcon'] }),
  c('opticalcon-chassis', 'opticalCON DUO chassis', 'female', 'network', 'fiber', ['fiber'], {}),

  // ---------------- Data
  c('usb-a-m', 'USB-A plug', 'male', 'data', 'usb-a', ['usb', 'usb-audio', 'usb-video', 'usb-power'], { aliases: ['usb-a', 'usb a', 'usb', 'usb plug', 'usb 2.0', 'usb 3.0'] }),
  c('usb-a-f', 'USB-A socket', 'female', 'data', 'usb-a', ['usb', 'usb-audio', 'usb-video', 'usb-power'], { aliases: ['usb port', 'usb-a port', 'usb socket'] }),
  c('usb-b-m', 'USB-B plug (square "printer")', 'male', 'data', 'usb-b', ['usb', 'usb-audio'], { aliases: ['usb-b', 'usb b', 'printer usb'] }),
  c('usb-b-f', 'USB-B socket', 'female', 'data', 'usb-b', ['usb', 'usb-audio'], { aliases: ['usb-b port', 'usb b socket'] }),
  c('usb-b3-m', 'USB 3.0 Type-B plug', 'male', 'data', 'usb-b', ['usb'], { aliases: ['usb 3 b'] }),
  c('usb-b3-f', 'USB 3.0 Type-B socket', 'female', 'data', 'usb-b', ['usb'], {}),
  c('usb-c-m', 'USB-C plug', 'male', 'data', 'usb-c', ['usb', 'usb-audio', 'usb-video', 'usb-power', 'thunderbolt', 'displayport'], { aliases: ['usb-c', 'usb c', 'type-c', 'type c', 'thunderbolt 3', 'thunderbolt 4'] }),
  c('usb-c-f', 'USB-C socket', 'female', 'data', 'usb-c', ['usb', 'usb-audio', 'usb-video', 'usb-power', 'thunderbolt', 'displayport'], { aliases: ['usb-c port', 'type-c port', 'thunderbolt port'] }),
  c('usb-micro-m', 'Micro-USB (Micro-B) plug', 'male', 'data', 'usb-micro', ['usb', 'usb-power'], { aliases: ['micro usb', 'micro-usb', 'micro b'] }),
  c('usb-micro-f', 'Micro-USB (Micro-B) socket', 'female', 'data', 'usb-micro', ['usb', 'usb-power'], { aliases: ['micro usb port'] }),
  c('usb-micro3-m', 'USB 3.0 Micro-B plug', 'male', 'data', 'usb-micro', ['usb'], { aliases: ['usb 3 micro b', 'external hdd cable'] }),
  c('usb-micro3-f', 'USB 3.0 Micro-B socket', 'female', 'data', 'usb-micro', ['usb'], {}),
  c('usb-mini-m', 'Mini-USB (Mini-B) plug', 'male', 'data', 'usb-micro', ['usb', 'usb-power'], { aliases: ['mini usb', 'mini-usb'] }),
  c('usb-mini-f', 'Mini-USB (Mini-B) socket', 'female', 'data', 'usb-micro', ['usb', 'usb-power'], {}),
  c('esata-m', 'eSATA / eSATAp plug', 'male', 'data', 'generic', ['usb'], { aliases: ['esata', 'esatap', 'external sata'] }),
  c('esata-f', 'eSATA / eSATAp socket', 'female', 'data', 'generic', ['usb'], { aliases: ['esata port'] }),
  c('fw400-6-m', 'FireWire 400 6-pin plug (IEEE 1394a)', 'male', 'data', 'generic', ['firewire'], { aliases: ['firewire 400', 'firewire', 'ieee 1394', 'ieee1394', 'i.link', '1394a 6-pin'] }),
  c('fw400-6-f', 'FireWire 400 6-pin socket (IEEE 1394a)', 'female', 'data', 'generic', ['firewire'], { aliases: ['firewire port'] }),
  c('fw400-4-m', 'FireWire 400 4-pin plug (IEEE 1394a, no power)', 'male', 'data', 'generic', ['firewire'], { aliases: ['firewire 4 pin', 'i.link', 'dv port plug'] }),
  c('fw400-4-f', 'FireWire 400 4-pin socket (IEEE 1394a)', 'female', 'data', 'generic', ['firewire'], { aliases: ['dv port', 'i.link port'] }),
  c('fw800-m', 'FireWire 800 9-pin plug (IEEE 1394b)', 'male', 'data', 'generic', ['firewire'], { aliases: ['firewire 800', '1394b'] }),
  c('fw800-f', 'FireWire 800 9-pin socket (IEEE 1394b)', 'female', 'data', 'generic', ['firewire'], { aliases: ['firewire 800 port'] }),
  c('lightning-m', 'Apple Lightning plug', 'male', 'data', 'usb-micro', ['lightning', 'usb-power'], { aliases: ['lightning'] }),
  c('lightning-f', 'Apple Lightning socket', 'female', 'data', 'usb-micro', ['lightning', 'usb-power'], {}),
  c('db9-m', 'DB9 / DE-9 male (RS-232)', 'male', 'control', 'dsub', ['rs232', 'rs485'], { aliases: ['db9', 'de-9', 'serial', 'rs232 port', 'com port'] }),
  c('db9-f', 'DB9 / DE-9 female (RS-232)', 'female', 'control', 'dsub', ['rs232', 'rs485'], { aliases: ['db9 socket'] }),
  c('mini-din6-m', 'PS/2 (6-pin mini-DIN) plug', 'male', 'data', 'din', ['ps2'], { aliases: ['ps/2', 'ps2'] }),
  c('mini-din6-f', 'PS/2 (6-pin mini-DIN) socket', 'female', 'data', 'din', ['ps2'], { aliases: ['ps/2 port'] }),
  c('pcie-slot', 'PCIe expansion slot', 'female', 'data', 'generic', ['pcie'], { aliases: ['pcie', 'pci-e', 'pci express'] }),
  c('pcie-edge', 'PCIe card edge', 'male', 'data', 'generic', ['pcie'], {}),

  // ---------------- South African mains (SANS 164)
  c('sans164-1-plug', 'SANS 164-1 large 3-pin plug (old/large round pin, 16 A)', 'male', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-1', rating: '16 A 250 V', aliases: ['type m', 'large 3 pin', 'large 3-prong', 'old 3 pin', 'round pin plug', '15a plug', 'sans 164-1', 'big plug'] }),
  c('sans164-1-socket', 'SANS 164-1 large 3-pin socket', 'female', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-1', rating: '16 A 250 V', aliases: ['large 3 pin socket', 'type m socket', 'wall socket large'] }),
  c('sans164-2-plug', 'SANS 164-2 compact 3-pin plug (new, Type N)', 'male', 'power-mains', 'sans-compact', ['ac-mains'], { standard: 'SANS 164-2', rating: '16 A 250 V', aliases: ['type n', 'new 3 pin', 'compact 3 pin', 'compact 3-prong', 'small 3 pin', 'sans 164-2', 'new plug'] }),
  c('sans164-2-socket', 'SANS 164-2 compact socket (also takes Europlug & 164-6)', 'female', 'power-mains', 'sans-compact', ['ac-mains'], { standard: 'SANS 164-2', rating: '16 A 250 V', aliases: ['type n socket', 'new socket', 'compact socket'] }),
  c('sans164-2-dedicated-plug', 'SANS 164-2-1/-2-2 dedicated compact plug (clean power)', 'male', 'power-mains', 'sans-compact', ['ac-mains'], { standard: 'SANS 164-2-1 / 164-2-2', aliases: ['dedicated compact plug', 'clean power plug'] , description: 'Keyed plug for dedicated (clean/UPS) circuits; fits only dedicated sockets.' }),
  c('sans164-2-dedicated-socket', 'SANS 164-2-1/-2-2 dedicated compact socket (clean power)', 'female', 'power-mains', 'sans-compact', ['ac-mains'], { standard: 'SANS 164-2-1 / 164-2-2', aliases: ['dedicated compact socket', 'red socket'] }),
  c('sans164-4-plug', 'SANS 164-4 dedicated large 3-pin plug (clean power)', 'male', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-4', aliases: ['dedicated plug', 'dedicated large plug', 'clean power large'] , description: 'Keyed large plug for dedicated circuits; fits only SANS 164-4 sockets.' }),
  c('sans164-4-socket', 'SANS 164-4 dedicated large 3-pin socket (clean power)', 'female', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-4', aliases: ['dedicated socket', 'dedicated outlet'] }),
  c('sans164-3-plug', 'SANS 164-3 small 3-pin plug (5 A, lamps)', 'male', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-3', rating: '5 A 250 V', aliases: ['5a plug', 'lamp plug', 'small round pin'] }),
  c('sans164-3-socket', 'SANS 164-3 small 3-pin socket (5 A)', 'female', 'power-mains', 'sans-large', ['ac-mains'], { standard: 'SANS 164-3', rating: '5 A 250 V', aliases: ['5a socket'] }),
  c('sans164-5-plug', 'SANS 164-5 Europlug (thin 2-pin, 2.5 A)', 'male', 'power-mains', 'euro', ['ac-mains'], { standard: 'SANS 164-5 / CEE 7/16', rating: '2.5 A 250 V', aliases: ['europlug', 'euro plug', 'type c', '2 pin', '2-pin', 'thin 2 prong', 'two pin plug'] }),
  c('sans164-5-socket', 'Europlug (2-pin) socket', 'female', 'power-mains', 'euro', ['ac-mains'], { aliases: ['2 pin socket', 'europlug socket'] }),
  c('sans164-6-plug', 'SANS 164-6 thick 2-pin plug (Class II, 16 A)', 'male', 'power-mains', 'euro', ['ac-mains'], { standard: 'SANS 164-6', rating: '16 A 250 V', aliases: ['thick 2 pin', 'class ii plug', '164-6'] }),
  c('bs1363-plug', 'UK 3-pin plug (BS 1363, Type G)', 'male', 'power-mains', 'sans-compact', ['ac-mains'], { aliases: ['uk plug', 'type g', 'bs1363'] }),
  c('bs1363-socket', 'UK 3-pin socket (BS 1363)', 'female', 'power-mains', 'sans-compact', ['ac-mains'], { aliases: ['uk socket'] }),
  c('schuko-plug', 'Schuko plug (CEE 7/4, Type F)', 'male', 'power-mains', 'euro', ['ac-mains'], { aliases: ['schuko', 'type f', 'german plug'] }),
  c('schuko-socket', 'Schuko socket (Type F)', 'female', 'power-mains', 'euro', ['ac-mains'], { aliases: ['schuko socket'] }),
  c('nema-5-15-plug', 'US 3-pin plug (NEMA 5-15, Type B)', 'male', 'power-mains', 'sans-compact', ['ac-mains'], { aliases: ['us plug', 'type b', 'nema 5-15'] }),
  c('nema-5-15-socket', 'US 3-pin socket (NEMA 5-15)', 'female', 'power-mains', 'sans-compact', ['ac-mains'], {}),
  c('nema-1-15-plug', 'US 2-pin plug (NEMA 1-15, Type A)', 'male', 'power-mains', 'euro', ['ac-mains'], { aliases: ['us 2 pin', 'type a'] }),
  c('nema-1-15-socket', 'US 2-pin socket (NEMA 1-15)', 'female', 'power-mains', 'euro', ['ac-mains'], {}),
  c('iec60309-16-plug', 'IEC 60309 / CEEform 16 A plug ("Commando", blue)', 'male', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '16 A', aliases: ['commando', 'ceeform', 'cee form', 'iec 60309', 'blue commando', 'caravan plug', 'industrial plug'] }),
  c('iec60309-16-socket', 'IEC 60309 / CEEform 16 A socket / connector', 'female', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '16 A', aliases: ['commando socket'] }),
  c('iec60309-32-plug', 'IEC 60309 / CEEform 32 A plug ("Commando")', 'male', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '32 A', aliases: ['32a commando'] }),
  c('iec60309-32-socket', 'IEC 60309 / CEEform 32 A socket / connector', 'female', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '32 A' }),
  c('iec60309-63-plug', 'IEC 60309 / CEEform 63 A plug ("Commando")', 'male', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '63 A', aliases: ['63a commando'] }),
  c('iec60309-63-socket', 'IEC 60309 / CEEform 63 A socket / connector', 'female', 'power-mains', 'generic', ['ac-mains'], { standard: 'IEC 60309', rating: '63 A' }),

  // ---------------- IEC 60320 appliance couplers
  c('iec-c1', 'IEC C1 shaver lead (cable end, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C1', rating: '0.2 A', aliases: ['c1', 'shaver lead'] }),
  c('iec-c2', 'IEC C2 inlet (device, male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C2', aliases: ['c2'] }),
  c('iec-c3', 'IEC C3 lead (cable end, female) - withdrawn type', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C3', rating: '2.5 A, no earth', aliases: ['c3'], description: 'Withdrawn from the standard; only on old equipment.' }),
  c('iec-c4', 'IEC C4 inlet (device, male) - withdrawn type', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C4', rating: '2.5 A, no earth', aliases: ['c4'], description: 'Withdrawn from the standard; only on old equipment.' }),
  c('iec-c5', 'IEC C5 "Mickey Mouse"/cloverleaf (cable end, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C5', rating: '2.5 A', aliases: ['c5', 'mickey mouse', 'cloverleaf', 'clover leaf', 'laptop lead'] }),
  c('iec-c6', 'IEC C6 cloverleaf inlet (device, male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C6', aliases: ['c6', 'mickey mouse inlet'] }),
  c('iec-c7', 'IEC C7 figure-8 (cable end, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C7', rating: '2.5 A', aliases: ['c7', 'figure 8', 'figure-8', 'infinity lead', 'figure eight'] }),
  c('iec-c8', 'IEC C8 figure-8 inlet (device, male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C8', aliases: ['c8', 'figure 8 inlet'] }),
  c('iec-c9', 'IEC C9 lead (cable end, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C9', rating: '6 A, no earth', aliases: ['c9'] }),
  c('iec-c10', 'IEC C10 inlet (device, male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C10', rating: '6 A, no earth', aliases: ['c10'] }),
  c('iec-c11', 'IEC C11 lead (cable end, female) - withdrawn type', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C11', rating: '10 A, no earth', aliases: ['c11'], description: 'Withdrawn from the standard; only on old equipment.' }),
  c('iec-c12', 'IEC C12 inlet (device, male) - withdrawn type', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C12', rating: '10 A, no earth', aliases: ['c12'], description: 'Withdrawn from the standard; only on old equipment.' }),
  c('iec-c13', 'IEC C13 kettle/PC lead (cable end or outlet, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C13', rating: '10 A', aliases: ['c13', 'kettle plug', 'kettle lead', 'pc power lead', 'iec lead', 'iec cable'] }),
  c('iec-c14', 'IEC C14 inlet / plug (male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C14', rating: '10 A', aliases: ['c14', 'iec inlet', 'kettle inlet', 'iec socket', 'pc power inlet'] }),
  c('iec-c15', 'IEC C15 "hot" kettle lead (cable end, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C15', rating: '10 A, 120 C', aliases: ['c15', 'hot kettle'] }),
  c('iec-c16', 'IEC C16 "hot" inlet (male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C16', aliases: ['c16'] }),
  c('iec-c17', 'IEC C17 lead (cable end, female, no earth)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C17', rating: '10 A, no earth', aliases: ['c17'], description: 'Like a kettle lead (C13) without the earth hole - common on game consoles, TVs and some powered speakers.' }),
  c('iec-c18', 'IEC C18 inlet (device, male, no earth pin)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C18', rating: '10 A, no earth', aliases: ['c18'], description: 'Accepts a C17 lead, or a normal C13 kettle lead (the earth is simply not used).' }),
  c('iec-c19', 'IEC C19 high-current lead (cable end or outlet, female)', 'female', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C19', rating: '16 A', aliases: ['c19', 'ups lead', 'server lead'] }),
  c('iec-c20', 'IEC C20 high-current inlet / plug (male)', 'male', 'power-iec', 'iec', ['ac-mains'], { standard: 'IEC 60320 C20', rating: '16 A', aliases: ['c20'] }),
  c('powercon-blue-cable', 'powerCON A (blue) power-in cable connector', 'female', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['powercon', 'powercon blue', 'nac3fca'] }),
  c('powercon-blue-chassis', 'powerCON A (blue) inlet', 'male', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['powercon in', 'nac3mpa'] }),
  c('powercon-grey-cable', 'powerCON B (grey) power-out cable connector', 'female', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['powercon grey', 'nac3fcb'] }),
  c('powercon-grey-chassis', 'powerCON B (grey) outlet', 'male', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['powercon out', 'nac3mpb'] }),
  c('powercon-true1-f', 'powerCON TRUE1 cable connector (power in, NAC3FX-W)', 'female', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['true1', 'powercon true1'] }),
  c('powercon-true1-m', 'powerCON TRUE1 cable connector (link out, NAC3MX-W)', 'male', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['true1 out'] }),
  c('powercon-true1-inlet', 'powerCON TRUE1 inlet (NAC3MPX)', 'male', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['true1 inlet'] }),
  c('powercon-true1-outlet', 'powerCON TRUE1 outlet (NAC3FPX)', 'female', 'power-iec', 'powercon', ['ac-mains'], { aliases: ['true1 outlet', 'true1 link'] }),

  // ---------------- Low-voltage DC (IEC 60130-10 / EIAJ)
  c('dc-5.5x2.1-plug', 'DC barrel plug 5.5 x 2.1 mm (IEC 60130-10 Type A)', 'male', 'power-dc', 'dc', ['dc-power'], { standard: 'IEC 60130-10 Type A', aliases: ['5.5x2.1', '5.5 x 2.1', '5.5mm x 2.1mm', 'barrel plug', 'dc plug', '2.1mm'] }),
  c('dc-5.5x2.1-jack', 'DC barrel jack 5.5 x 2.1 mm', 'female', 'power-dc', 'dc', ['dc-power'], { standard: 'IEC 60130-10 Type A', aliases: ['5.5x2.1 jack', 'dc in', 'dc jack', 'barrel jack'] }),
  c('dc-5.5x2.5-plug', 'DC barrel plug 5.5 x 2.5 mm (IEC 60130-10 Type A)', 'male', 'power-dc', 'dc', ['dc-power'], { standard: 'IEC 60130-10 Type A', aliases: ['5.5x2.5', '5.5 x 2.5', '2.5mm barrel'] }),
  c('dc-5.5x2.5-jack', 'DC barrel jack 5.5 x 2.5 mm', 'female', 'power-dc', 'dc', ['dc-power'], { aliases: ['5.5x2.5 jack'] }),
  c('dc-4.0x1.7-plug', 'DC barrel plug 4.0 x 1.7 mm', 'male', 'power-dc', 'dc', ['dc-power'], { aliases: ['4.0x1.7', '4.0 x 1.7'] }),
  c('dc-4.0x1.7-jack', 'DC barrel jack 4.0 x 1.7 mm', 'female', 'power-dc', 'dc', ['dc-power'], {}),
  c('dc-3.5x1.35-plug', 'DC barrel plug 3.5 x 1.35 mm', 'male', 'power-dc', 'dc', ['dc-power'], { aliases: ['3.5x1.35', '3.5 x 1.35'] }),
  c('dc-3.5x1.35-jack', 'DC barrel jack 3.5 x 1.35 mm', 'female', 'power-dc', 'dc', ['dc-power'], {}),
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    c(`eiaj-0${n}-plug`, `EIAJ-0${n} DC plug (RC-5320A)`, 'male', 'power-dc', 'dc', ['dc-power'], { standard: 'EIAJ RC-5320A', aliases: [`eiaj-0${n}`, `eiaj 0${n}`, `eiaj${n}`] }),
    c(`eiaj-0${n}-jack`, `EIAJ-0${n} DC jack (RC-5320A)`, 'female', 'power-dc', 'dc', ['dc-power'], { standard: 'EIAJ RC-5320A', aliases: [`eiaj-0${n} jack`] }),
  ]),
  c('dc-proprietary', 'Proprietary DC connector', 'neutral', 'power-dc', 'dc', ['dc-power'], { aliases: ['proprietary', 'magsafe', 'laptop charger tip'] }),
  c('anderson-pp', 'Anderson Powerpole', 'neutral', 'power-dc', 'terminal', ['dc-power', 'battery'], { aliases: ['anderson', 'powerpole'] }),
  c('xt60-m', 'XT60 male', 'male', 'power-dc', 'terminal', ['dc-power', 'battery'], { aliases: ['xt60'] }),
  c('xt60-f', 'XT60 female', 'female', 'power-dc', 'terminal', ['dc-power', 'battery'], {}),
  c('xt90-m', 'XT90 male', 'male', 'power-dc', 'terminal', ['dc-power', 'battery'], { aliases: ['xt90'] }),
  c('xt90-f', 'XT90 female', 'female', 'power-dc', 'terminal', ['dc-power', 'battery'], {}),
  c('cig-12v-plug', '12 V cigarette-lighter plug', 'male', 'power-dc', 'dc', ['dc-power'], { aliases: ['car plug', 'cigarette plug'] }),
  c('cig-12v-socket', '12 V cigarette-lighter socket', 'female', 'power-dc', 'dc', ['dc-power'], {}),
  c('battery-post', 'Battery terminal post', 'male', 'power-dc', 'terminal', ['battery', 'dc-power'], { aliases: ['battery terminal'] }),
  c('battery-ring', 'Ring / lug terminal', 'female', 'power-dc', 'terminal', ['battery', 'dc-power'], { aliases: ['ring terminal', 'lug', 'battery clamp'] }),
  c('screw-terminal', 'Screw terminal', 'neutral', 'generic', 'terminal', ['dc-power', 'ac-mains', 'audio-speaker', 'gpio'], { aliases: ['terminal', 'screw terminals'] }),
  c('bare-wire', 'Bare / tinned wire end', 'neutral', 'generic', 'terminal', ['audio-speaker', 'dc-power', 'ac-mains', 'gpio'], { aliases: ['bare wire', 'stripped wire', 'flying leads'] }),

  // ---------------- Pseudo connectors
  c('wireless', 'Wireless (no physical connector)', 'neutral', 'rf', 'wireless', ['bluetooth-audio', 'wifi', 'rf-wireless-mic'], { aliases: ['bluetooth', 'wifi', 'wi-fi', 'wireless', 'rf'] }),
  c('internal', 'Internal / hard-wired', 'neutral', 'generic', 'generic', ['other'], { aliases: ['internal', 'hardwired', 'hard wired'] }),
  c('unknown', 'Unknown / other connector', 'neutral', 'generic', 'generic', ['other'], { aliases: ['other', 'unknown', 'proprietary connector'] }),
];

/** Pairs that physically mate. [a, b, quality]. */
const MATING_PAIRS: [string, string, ('ok' | 'loose')?][] = [
  ['xlr3-m', 'xlr3-f'], ['xlr3-m', 'combo-xlr-jack'], ['xlr4-m', 'xlr4-f'], ['xlr5-m', 'xlr5-f'],
  ['ta3-m', 'ta3-f'], ['ta4-m', 'ta4-f'], ['ta5-m', 'ta5-f'],
  ['jack-3.5-lock-m', 'jack-3.5-lock-f'], ['jack-3.5-lock-m', 'jack-3.5-f'], ['jack-3.5-trs-m', 'jack-3.5-lock-f'], ['jack-3.5-ts-m', 'jack-3.5-lock-f'],
  ['jack-6.35-trs-m', 'jack-6.35-f'], ['jack-6.35-ts-m', 'jack-6.35-f'],
  ['jack-6.35-trs-m', 'combo-xlr-jack'], ['jack-6.35-ts-m', 'combo-xlr-jack'],
  ['jack-3.5-trs-m', 'jack-3.5-f'], ['jack-3.5-ts-m', 'jack-3.5-f'], ['jack-3.5-trrs-m', 'jack-3.5-f'],
  ['jack-2.5-m', 'jack-2.5-f'], ['rca-m', 'rca-f'],
  ['speakon-cable', 'speakon-chassis'], ['speakon8-cable', 'speakon8-chassis'],
  ['banana-m', 'binding-post'], ['bare-wire', 'binding-post'], ['bare-wire', 'spring-terminal'], ['bare-wire', 'screw-terminal'],
  ['euroblock-plug', 'euroblock-header'], ['bare-wire', 'euroblock-plug'],
  ['db25-m', 'db25-f'], ['toslink-m', 'toslink-f'], ['toslink-mini-m', 'toslink-mini-f'], ['tt-bantam-m', 'tt-bantam-f'],
  ['multipin-m', 'multipin-f'], ['din5-m', 'din5-f'],
  ['hdmi-a-m', 'hdmi-a-f'], ['hdmi-c-m', 'hdmi-c-f'], ['hdmi-d-m', 'hdmi-d-f'],
  ['dp-m', 'dp-f'], ['mdp-m', 'mdp-f'], ['dvi-m', 'dvi-f'], ['vga-m', 'vga-f'],
  ['dvi-m', 'dvi-d-f'], ['dvi-m', 'dvi-i-f'], ['dvi-d-m', 'dvi-f'], ['dvi-i-m', 'dvi-f'], ['dvi-a-m', 'dvi-f'],
  ['dvi-d-m', 'dvi-d-f'], ['dvi-d-m', 'dvi-i-f'], ['dvi-i-m', 'dvi-i-f'], ['dvi-a-m', 'dvi-a-f'], ['dvi-a-m', 'dvi-i-f'], ['scart-m', 'scart-f'],
  ['bnc-m', 'bnc-f'], ['hdbnc-m', 'hdbnc-f'], ['din-1.0-2.3-m', 'din-1.0-2.3-f'], ['mini-din4-m', 'mini-din4-f'],
  ['f-type-m', 'f-type-f'], ['iec-coax-m', 'iec-coax-f'], ['sma-m', 'sma-f'],
  ['rp-sma-m', 'rp-sma-f'], ['n-type-m', 'n-type-f'], ['tnc-m', 'tnc-f'], ['rp-tnc-m', 'rp-tnc-f'], ['mcx-m', 'mcx-f'], ['mmcx-m', 'mmcx-f'],
  ['rj45-m', 'rj45-f'], ['rj45-m', 'ethercon-chassis'], ['ethercon-cable', 'ethercon-chassis'], ['rj11-m', 'rj11-f'], ['rj11-m', 'rj45-f', 'loose'],
  ['sfp-module', 'sfp-cage'], ['lc-plug', 'lc-port'], ['sc-plug', 'sc-port'], ['st-plug', 'st-port'], ['opticalcon-cable', 'opticalcon-chassis'],
  ['usb-a-m', 'usb-a-f'], ['usb-b-m', 'usb-b-f'], ['usb-b3-m', 'usb-b3-f'], ['usb-b-m', 'usb-b3-f'],
  ['usb-c-m', 'usb-c-f'], ['usb-micro-m', 'usb-micro-f'], ['usb-micro-m', 'usb-micro3-f'], ['usb-micro3-m', 'usb-micro3-f'],
  ['usb-mini-m', 'usb-mini-f'], ['esata-m', 'esata-f'], ['fw400-6-m', 'fw400-6-f'], ['fw400-4-m', 'fw400-4-f'], ['fw800-m', 'fw800-f'], ['lightning-m', 'lightning-f'], ['db9-m', 'db9-f'], ['mini-din6-m', 'mini-din6-f'], ['pcie-edge', 'pcie-slot'],
  ['sans164-1-plug', 'sans164-1-socket'], ['sans164-2-plug', 'sans164-2-socket'], ['sans164-5-plug', 'sans164-2-socket'],
  ['sans164-6-plug', 'sans164-2-socket'], ['sans164-5-plug', 'sans164-5-socket'], ['sans164-3-plug', 'sans164-3-socket'],
  ['sans164-4-plug', 'sans164-4-socket'], ['sans164-2-dedicated-plug', 'sans164-2-dedicated-socket'],
  ['sans164-5-plug', 'schuko-socket'], ['bs1363-plug', 'bs1363-socket'], ['schuko-plug', 'schuko-socket'],
  ['nema-5-15-plug', 'nema-5-15-socket'], ['nema-1-15-plug', 'nema-5-15-socket'], ['nema-1-15-plug', 'nema-1-15-socket'],
  ['iec60309-16-plug', 'iec60309-16-socket'], ['iec60309-32-plug', 'iec60309-32-socket'], ['iec60309-63-plug', 'iec60309-63-socket'],
  ['iec-c1', 'iec-c2'], ['iec-c5', 'iec-c6'], ['iec-c7', 'iec-c8'], ['iec-c13', 'iec-c14'], ['iec-c15', 'iec-c14'],
  ['iec-c15', 'iec-c16'], ['iec-c19', 'iec-c20'],
  ['iec-c3', 'iec-c4'], ['iec-c9', 'iec-c10'], ['iec-c11', 'iec-c12'], ['iec-c17', 'iec-c18'], ['iec-c13', 'iec-c18', 'loose'],
  ['powercon-blue-cable', 'powercon-blue-chassis'], ['powercon-grey-cable', 'powercon-grey-chassis'],
  ['powercon-true1-f', 'powercon-true1-inlet'], ['powercon-true1-m', 'powercon-true1-outlet'], ['powercon-true1-f', 'powercon-true1-m'],
  ['dc-5.5x2.1-plug', 'dc-5.5x2.1-jack'], ['dc-5.5x2.5-plug', 'dc-5.5x2.5-jack'], ['dc-5.5x2.5-plug', 'dc-5.5x2.1-jack', 'loose'],
  ['dc-4.0x1.7-plug', 'dc-4.0x1.7-jack'], ['dc-3.5x1.35-plug', 'dc-3.5x1.35-jack'],
  ['eiaj-01-plug', 'eiaj-01-jack'], ['eiaj-02-plug', 'eiaj-02-jack'], ['eiaj-03-plug', 'eiaj-03-jack'], ['eiaj-04-plug', 'eiaj-04-jack'], ['eiaj-05-plug', 'eiaj-05-jack'],
  ['dc-proprietary', 'dc-proprietary'], ['anderson-pp', 'anderson-pp'], ['xt60-m', 'xt60-f'], ['xt90-m', 'xt90-f'], ['cig-12v-plug', 'cig-12v-socket'],
  ['battery-ring', 'battery-post'], ['battery-ring', 'screw-terminal'],
  ['wireless', 'wireless'], ['internal', 'internal'],
];

export const CONNECTORS: ConnectorType[] = DEFS.map((d) => ({ ...d, mates: [], looseMates: [] }));
const CONNECTOR_MAP = new Map(CONNECTORS.map((x) => [x.id, x]));

for (const [a, b, q] of MATING_PAIRS) {
  const ca = CONNECTOR_MAP.get(a);
  const cb = CONNECTOR_MAP.get(b);
  if (!ca || !cb) throw new Error(`Bad mating pair ${a} / ${b}`);
  const key = q === 'loose' ? 'looseMates' : 'mates';
  if (!ca[key].includes(b)) ca[key].push(b);
  if (!cb[key].includes(a)) cb[key].push(a);
}

export const CONNECTOR_GROUP_NAMES: Record<ConnectorGroup, string> = {
  audio: 'Audio',
  video: 'Video',
  network: 'Network / fibre',
  data: 'Data / USB / PC',
  'power-mains': 'Mains plugs & sockets (SANS 164 etc.)',
  'power-iec': 'Appliance couplers (IEC 60320, powerCON)',
  'power-dc': 'Low-voltage DC',
  rf: 'RF / coax',
  control: 'Control',
  generic: 'Generic',
};

export function getConnector(id: string | undefined): ConnectorType | undefined {
  return id ? CONNECTOR_MAP.get(id) : undefined;
}

export function connectorName(id: string | undefined): string {
  if (!id) return '-';
  return CONNECTOR_MAP.get(id)?.name ?? id;
}

export function hasConnector(id: string): boolean {
  return CONNECTOR_MAP.has(id);
}

/** Does connector a physically plug into connector b? */
export function connectorsMate(a: string | undefined, b: string | undefined): 'ok' | 'loose' | 'no' | 'unknown' {
  if (!a || !b) return 'unknown';
  if (a === 'unknown' || b === 'unknown') return 'unknown';
  const ca = CONNECTOR_MAP.get(a);
  if (!ca || !CONNECTOR_MAP.has(b)) return 'unknown';
  if (ca.mates.includes(b)) return 'ok';
  if (ca.looseMates.includes(b)) return 'loose';
  return 'no';
}

/** The most common mating connector - used to pre-fill cable ends. */
export function defaultMate(id: string | undefined, signal?: string): string | undefined {
  const cn = getConnector(id);
  if (!cn) return undefined;
  if (cn.id === 'jack-6.35-f' || cn.id === 'combo-xlr-jack') {
    if (signal === 'audio-instrument') return 'jack-6.35-ts-m';
    if (cn.id === 'combo-xlr-jack' && (signal === 'audio-mic' || !signal)) return 'xlr3-m';
    return 'jack-6.35-trs-m';
  }
  return cn.mates[0] ?? cn.looseMates[0];
}

/** Map arbitrary text (from AI or users) to a catalogue connector id. */
export function resolveConnectorId(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const t = text.trim().toLowerCase();
  if (CONNECTOR_MAP.has(t)) return t;
  for (const cn of CONNECTORS) if (cn.name.toLowerCase() === t) return cn.id;
  for (const cn of CONNECTORS) if (cn.aliases.includes(t)) return cn.id;
  // Loose contains match on aliases (longest alias first), never swapping a socket for a plug.
  const want = textGender(t);
  const fits = (id: string) => !want || !idGender(id) || idGender(id) === want;
  let best: { id: string; len: number } | undefined;
  for (const cn of CONNECTORS) {
    if (!fits(cn.id)) continue;
    for (const al of [cn.id, ...cn.aliases]) {
      if (al.length >= 3 && t.includes(al) && (!best || al.length > best.len)) best = { id: cn.id, len: al.length };
    }
  }
  if (best) return best.id;
  // An id-like guess (e.g. "jack-6.35-trs-f"): the catalogue id of the same gender sharing the most parts.
  const parts = t.split(/[-\s_/]+/).filter(Boolean);
  let near: { id: string; score: number } | undefined;
  for (const cn of CONNECTORS) {
    if (!fits(cn.id) || !cn.id.startsWith(parts[0] ?? '')) continue;
    const score = cn.id.split('-').filter((p) => parts.includes(p)).length;
    if (score >= 2 && (!near || score > near.score)) near = { id: cn.id, score };
  }
  return near?.id;
}

/** Socket (f) or plug (m) from a catalogue id, when the id says. */
function idGender(id: string): 'f' | 'm' | undefined {
  if (/-(f|socket|jack|chassis|inlet)$/.test(id)) return 'f';
  if (/-(m|plug|cable)$/.test(id)) return 'm';
  return undefined;
}

/** Socket (f) or plug (m) from free text, when it says. */
function textGender(t: string): 'f' | 'm' | undefined {
  if (/-f$|\bfemale\b|\bsocket\b|\breceptacle\b|-jack$/.test(t)) return 'f';
  if (/-m$|\bmale\b|\bplug\b/.test(t)) return 'm';
  return undefined;
}

/** Mating connector with opposite gender for cable ends (used when a user picks "same as port" by mistake). */
export function isPowerConnector(id: string | undefined): boolean {
  const g = getConnector(id)?.group;
  return g === 'power-mains' || g === 'power-iec' || g === 'power-dc';
}
