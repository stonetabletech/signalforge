/**
 * SignalForge domain model.
 *
 * Design rule: ONE source of truth. A Project holds the device models it uses,
 * every device instance, every cable, zone and rack. Every drawing (schematic,
 * rack elevation, future floor plans) and every document (BOM, cable schedule,
 * patch sheets, power report, labels) is a *view* computed from this object.
 * Nothing is stored twice.
 *
 * Phase-2 modules (floor plans, proposals, procurement, service tickets...) are
 * expected to add new top-level collections to Project (see `extensions`) rather
 * than duplicating device/cable data.
 */

export type Id = string;
export type ISODate = string;

/** Broad signal families. Used for layer filtering, colour coding and numbering. */
export type SignalFamily = 'audio' | 'video' | 'network' | 'control' | 'data' | 'power' | 'rf';

export type PortDirection = 'in' | 'out' | 'io';
export type Gender = 'male' | 'female' | 'neutral';
export type PanelFace = 'front' | 'rear' | 'top' | 'bottom' | 'left' | 'right';

/** Ids into the catalogues in ../catalog. Kept as string for extensibility. */
export type SignalTypeId = string;
export type ConnectorId = string;
export type CableTypeId = string;
export type CategoryId = string;

/** Normalised (0..1) position of a port on a panel face, origin top-left as you face that panel. */
export interface PortLayout {
  face: PanelFace;
  x: number;
  y: number;
}

/** Electrical rating of a power-carrying port (inlet, outlet, DC jack, PoE port, USB charge port). */
export interface PortPower {
  kind: 'ac' | 'dc' | 'poe' | 'usb';
  /** Nominal volts (AC: 230 in South Africa). */
  voltage?: number;
  voltageMin?: number;
  voltageMax?: number;
  /** Amps: for an input, the max draw; for an output, the max it can supply. */
  current?: number;
  /** Watts: for an input, the max draw; for an output, the max it can supply. */
  watts?: number;
  /** DC barrel polarity. */
  polarity?: 'centre-positive' | 'centre-negative';
  /** PoE: 'af' (PoE), 'at' (PoE+), 'bt' (PoE++). */
  poeStandard?: 'af' | 'at' | 'bt' | 'passive';
  /** For PoE switch ports: true if the port SUPPLIES PoE (PSE), false if it consumes (PD). */
  poeSource?: boolean;
}

export interface PortDef {
  id: Id;
  name: string;
  /** Logical group, e.g. "Channel 1", "Main outputs", "Motherboard I/O". */
  group?: string;
  direction: PortDirection;
  /** Primary signal carried. */
  signal: SignalTypeId;
  /** Other signals the port also accepts/produces (e.g. combo jack mic+line, USB-C with DP alt-mode). */
  altSignals?: SignalTypeId[];
  /** Device-side connector (e.g. 'xlr3-f' for a mixer mic input socket). */
  connector: ConnectorId;
  channels?: number;
  layout?: PortLayout;
  power?: PortPower;
  /** The port is a fixed (captive) lead ending in `connector` - e.g. a mouse's USB lead, a wall-wart's DC lead. */
  captive?: boolean;
  captiveLengthM?: number;
  /** Allows more than one connection (e.g. wireless link, bus). */
  multi?: boolean;
  /** Supplies +48V phantom power. */
  phantom?: boolean;
  notes?: string;
}

export interface Dimensions {
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
}

export interface DevicePower {
  source: 'ac' | 'dc' | 'poe' | 'usb' | 'battery' | 'passive' | 'phantom' | 'mixed';
  /** Human readable input rating, e.g. "100-240V AC 50/60Hz, 1.2A". */
  rating?: string;
  typicalWatts?: number;
  maxWatts?: number;
  standbyWatts?: number;
  /** Override for heat; otherwise derived from typical watts. */
  btuPerHour?: number;
  batteryType?: string;
  /** Power sources (UPS / inverter / multiplug / PSU): what they can deliver. */
  outputCapacityW?: number;
  outputCapacityVA?: number;
  maxCurrentA?: number;
  batteryWh?: number;
}

/** An external power supply that ships with a device (wall-wart / brick). */
export interface ExternalPsu {
  outputVoltage?: number;
  outputCurrent?: number;
  outputConnector?: ConnectorId;
  polarity?: 'centre-positive' | 'centre-negative';
  inputConnector?: ConnectorId;
  /** true if the mains side is a detachable lead (e.g. C7/C5) rather than built-in plug pins. */
  detachableMainsLead?: boolean;
  notes?: string;
}

export interface SourceRef {
  url: string;
  title?: string;
}

export interface ImageRef {
  id: Id;
  url: string;
  face?: PanelFace | 'label' | 'other';
  caption?: string;
}

export type Confidence = 'high' | 'medium' | 'low';

export interface ResearchInfo {
  status: 'pending' | 'done' | 'failed';
  jobId?: Id;
  query?: string;
  /** The browser running a pending research (only that browser restarts it if the page was closed). */
  by?: string;
  researchedAt?: ISODate;
  aiModel?: string;
  warnings?: string[];
  notes?: string;
  error?: string;
  /** Set when a human has checked the AI result against the real device. */
  verifiedAt?: ISODate;
}

/** A library entry: everything known about a make/model. Shared by all instances of it. */
export interface DeviceModel {
  id: Id;
  manufacturer: string;
  model: string;
  /** Marketing / long name. */
  name?: string;
  sku?: string;
  regionalVariants?: { region: string; sku?: string; notes?: string }[];
  category: CategoryId;
  description?: string;
  ports: PortDef[];
  dimensions?: Dimensions;
  weightKg?: number;
  rack?: { mountable: boolean; units?: number; halfWidth?: boolean };
  power?: DevicePower;
  externalPsu?: ExternalPsu;
  pricing?: { amount?: number; currency?: string; kind?: 'msrp' | 'street' | 'paid'; asOf?: ISODate; source?: string };
  lifecycle?: { discontinued?: boolean; successor?: string; releaseYear?: number };
  /** Internal signal links between ports (snake channels, DI thru, passive splitters, adapters). */
  passThrough?: [Id, Id][];
  manualUrl?: string;
  productUrl?: string;
  images?: ImageRef[];
  sources?: SourceRef[];
  confidence?: Confidence;
  research?: ResearchInfo;
  origin: 'builtin' | 'ai' | 'custom' | 'import';
  tags?: string[];
  /** Is this an expansion card / module that installs into a host device? */
  isModule?: boolean;
  updatedAt?: ISODate;
}

export type DeviceStatus = 'active' | 'spare' | 'faulty' | 'storage' | 'planned' | 'retired';

/** A module/card installed in a host device (GPU, capture card, I/O card, SFP...). */
export interface InstalledModule {
  id: Id;
  modelId: Id;
  slot?: string;
  serialNumber?: string;
}

/** A physical, individual piece of equipment in the building. */
export interface DeviceInstance {
  id: Id;
  modelId: Id;
  /** Auto-numbered identifier, e.g. MIX-01. */
  tag: string;
  /** Friendly name, e.g. "FOH mixer". */
  name?: string;
  serialNumber?: string;
  assetTag?: string;
  zoneId?: Id;
  rack?: { rackId: Id; u: number; face: 'front' | 'rear'; side?: 'left' | 'right' };
  /** Schematic position. */
  position: { x: number; y: number };
  /**
   * How the device is drawn on the schematic. panelWidth: panel drawing width in px (default 380), bigger spreads crowded ports apart.
   * flipped: block drawing with outputs on the left and inputs on the right (cables stay on the same ports).
   */
  display?: { mode?: 'block' | 'panel'; face?: PanelFace; hideUnused?: boolean; collapsed?: boolean; panelWidth?: number; flipped?: boolean };
  modules?: InstalledModule[];
  status: DeviceStatus;
  location?: string;
  purchase?: { date?: ISODate; price?: number; currency?: string; supplier?: string; warrantyUntil?: ISODate };
  notes?: string;
  photos?: ImageRef[];
  /** Per-port user labels, e.g. { "ch1-mic": "Pastor lapel" }. */
  portLabels?: Record<Id, string>;
  /** Accessory relationship, e.g. a PSU that belongs to this device. */
  accessoryOf?: Id;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface CableEnd {
  deviceId: Id;
  portId: Id;
  /** Connector on this end of the cable (cable-side gender). */
  connector?: ConnectorId;
}

/**
 * 'cable'   - a cable with a connector on each end.
 * 'adapter' - a passive adapter / gender changer (e.g. XLR female to 1/4" male): drawn like a very short cable.
 * 'direct'  - a device's own plug / captive lead mating straight into another port, no separate item.
 * 'wireless' - a radio link.
 */
export type CableKind = 'cable' | 'adapter' | 'direct' | 'wireless';
/** The two ends of a cable: 'from' is end A, 'to' is end B. */
export type CableEndKey = 'from' | 'to';

/** An end of a cable that is not plugged into a device: where it lies on the schematic, and what it is plugged into, if anything. */
export interface LooseEnd {
  x: number;
  y: number;
  /** Plugged into another cable's (or adapter's) end - both ends record the join. */
  joined?: { cableId: Id; end: CableEndKey };
}
export type CableStatus = 'active' | 'spare' | 'faulty' | 'planned';

export interface Cable {
  id: Id;
  /** Unique cable ID, e.g. A-001. */
  number: string;
  label?: string;
  /** 'direct' = plug-in adapter/dongle or captive lead mating directly, no separate cable. */
  kind: CableKind;
  from?: CableEnd;
  to?: CableEnd;
  /** Signal override - normally derived from the source port. */
  signal?: SignalTypeId;
  /** Connector at an end that is not plugged into a device (a = from end, b = to end). */
  stockEnds?: { a?: ConnectorId; b?: ConnectorId };
  /**
   * Ends that are not plugged into a device but are drawn on the schematic (floating, or plugged
   * into another cable/adapter). A cable with no device ends and no loose ends is stock, not drawn.
   */
  loose?: { from?: LooseEnd; to?: LooseEnd };
  cableTypeId?: CableTypeId;
  lengthM?: number;
  /** The cable's colour code (jacket / tape colour) - shown in its properties; does not change how the line is drawn. */
  color?: string;
  colorName?: string;
  manufacturer?: string;
  model?: string;
  bundleId?: Id;
  status: CableStatus;
  /** For spare/stock cables. */
  location?: string;
  notes?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface Zone {
  id: Id;
  name: string;
  code?: string;
  color: string;
  kind?: 'room' | 'stage' | 'booth' | 'rack-room' | 'storage' | 'outdoor' | 'other';
  description?: string;
}

export interface Rack {
  id: Id;
  name: string;
  zoneId?: Id;
  units: number;
  depthMm?: number;
  kind?: 'floor' | 'wall' | 'desk' | 'flight-case' | 'open-frame';
  notes?: string;
}

export interface Bundle {
  id: Id;
  name: string;
  color?: string;
  notes?: string;
}

export interface NumberingSettings {
  /** Tokens: {FAM} family letter, {SIG} signal code, {ZONE} zone code, {CAT} category prefix, {#..#} sequence. */
  cablePattern: string;
  devicePattern: string;
  startAt: number;
}

export interface ProjectSettings {
  region: string;
  currency: string;
  units: 'metric' | 'imperial';
  mainsVoltage: number;
  mainsHz: number;
  numbering: NumberingSettings;
  /** Extra allowance added to cut lists (percent). */
  cutAllowancePct: number;
}

export interface RevisionEntry {
  at: ISODate;
  summary: string;
  by?: string;
}

export interface Project {
  schemaVersion: number;
  id: Id;
  name: string;
  meta: {
    venue?: string;
    client?: string;
    author?: string;
    revision?: string;
    description?: string;
    createdAt: ISODate;
    updatedAt: ISODate;
  };
  settings: ProjectSettings;
  /** Device models used by this project (self-contained snapshot of library entries). */
  models: Record<Id, DeviceModel>;
  devices: Record<Id, DeviceInstance>;
  cables: Record<Id, Cable>;
  zones: Record<Id, Zone>;
  racks: Record<Id, Rack>;
  bundles: Record<Id, Bundle>;
  revisions: RevisionEntry[];
  /** Reserved for phase-2 modules (floorplans, proposals, tickets...). Keyed by module name. */
  extensions?: Record<string, unknown>;
}

/** A resolved port on a specific device (includes ports contributed by installed modules). */
export interface ResolvedPort extends PortDef {
  /** Id unique within the device instance (module ports are prefixed "<moduleId>:"). */
  id: Id;
  moduleId?: Id;
}
