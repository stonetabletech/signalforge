/**
 * The contract between the AI research engine and the domain model.
 * The JSON schema below is given to the AI model as the parameters of a
 * `submit_device_spec` function; `normalizeDeviceSpec` turns whatever comes back
 * into a valid DeviceModel (mapping loose connector names to catalogue ids,
 * generating port ids and filling in panel layout).
 */
import type { DeviceModel, PanelFace, PortDef, PortDirection, PortPower } from '../model/types';
import { CATEGORIES, hasCategory, resolveCategoryId } from '../catalog/categories';
import { CONNECTORS, getConnector, resolveConnectorId } from '../catalog/connectors';
import { SIGNAL_TYPES, hasSignal } from '../catalog/signals';
import { newId, nowIso } from '../project/project';

const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
const CONNECTOR_IDS = CONNECTORS.map((c) => c.id);
const SIGNAL_IDS = SIGNAL_TYPES.map((s) => s.id);
const FACES: PanelFace[] = ['front', 'rear', 'top', 'bottom', 'left', 'right'];

const num = { type: 'number' } as const;
const str = { type: 'string' } as const;

export const DEVICE_SPEC_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean', description: 'true if the exact product was positively identified from reliable sources (manual/spec sheet/manufacturer/retailer page).' },
    manufacturer: str,
    model: { type: 'string', description: 'Exact model designation as printed on the device.' },
    name: { type: 'string', description: 'Full marketing name.' },
    sku: { type: 'string', description: 'SKU / order code for the identified regional variant.' },
    regional_variants: { type: 'array', items: { type: 'object', properties: { region: str, sku: str, notes: str } } },
    category: { type: 'string', enum: CATEGORY_IDS },
    description: { type: 'string', description: 'One or two sentences.' },
    dimensions_mm: { type: 'object', properties: { width: num, height: num, depth: num }, description: 'Width x height x depth in millimetres as seen from the front.' },
    weight_kg: num,
    rack: { type: 'object', properties: { mountable: { type: 'boolean' }, units: { type: 'integer' }, half_width: { type: 'boolean' } } },
    power: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['ac', 'dc', 'poe', 'usb', 'battery', 'passive', 'phantom', 'mixed'] },
        rating: { type: 'string', description: 'Input rating as printed, e.g. "100-240V~ 50/60Hz 0.5A".' },
        typical_watts: num, max_watts: num, standby_watts: num,
        output_capacity_w: { type: 'number', description: 'For UPS/inverters/PSUs/PoE switches: what it can supply (PoE budget for switches).' },
        output_capacity_va: num,
        max_current_a: { type: 'number', description: 'For multiplugs/power strips: rated current.' },
        battery_wh: num,
      },
    },
    external_psu: {
      type: 'object',
      description: 'Only if the device uses an external power adapter/wall-wart/brick.',
      properties: {
        output_voltage: num, output_current: num,
        output_connector: { type: 'string', enum: CONNECTOR_IDS },
        polarity: { type: 'string', enum: ['centre-positive', 'centre-negative'] },
        input_connector: { type: 'string', enum: CONNECTOR_IDS, description: 'Mains side: built-in plug type or the inlet (e.g. iec-c8) if it uses a detachable lead.' },
        detachable_mains_lead: { type: 'boolean' },
        notes: str,
      },
    },
    ports: {
      type: 'array',
      description: 'EVERY physical connector on the device (one entry per physical socket/plug/captive lead), in panel order.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'As labelled on the panel, e.g. "Mic In 1", "Main Out L", "USB-C (PD)".' },
          group: { type: 'string', description: 'Logical group, e.g. "Channel 1", "Main outputs", "Motherboard I/O".' },
          direction: { type: 'string', enum: ['in', 'out', 'io'] },
          signal: { type: 'string', enum: SIGNAL_IDS },
          alt_signals: { type: 'array', items: { type: 'string', enum: SIGNAL_IDS } },
          connector: { type: 'string', enum: CONNECTOR_IDS, description: 'Device-side connector (a mixer mic input is xlr3-f; a mains inlet is iec-c14).' },
          channels: { type: 'integer' },
          face: { type: 'string', enum: FACES },
          x: { type: 'number', description: '0..1 horizontal position on that face, left to right as you look at that face.' },
          y: { type: 'number', description: '0..1 vertical position on that face, top to bottom.' },
          captive: { type: 'boolean', description: 'true for a fixed lead ending in a plug (e.g. mouse USB lead, wall-wart DC lead).' },
          phantom: { type: 'boolean' },
          power: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['ac', 'dc', 'poe', 'usb'] },
              voltage: num, current: num, watts: num,
              polarity: { type: 'string', enum: ['centre-positive', 'centre-negative'] },
              poe_standard: { type: 'string', enum: ['af', 'at', 'bt', 'passive'] },
              poe_source: { type: 'boolean', description: 'true if this port SUPPLIES PoE (switch port), false if the device is powered by it.' },
            },
          },
          notes: str,
        },
        required: ['name', 'direction', 'signal', 'connector'],
      },
    },
    pass_through: {
      type: 'array',
      description: 'Internal passive links between ports, given as pairs of port NAMES (e.g. snake channel input to its tail, DI input to its thru).',
      items: { type: 'array', items: str },
    },
    manual_url: str,
    product_url: str,
    price: { type: 'object', properties: { amount: num, currency: str, kind: { type: 'string', enum: ['msrp', 'street'] }, source: str } },
    discontinued: { type: 'boolean' },
    release_year: { type: 'integer' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    sources: { type: 'array', items: { type: 'object', properties: { url: str, title: str } } },
    warnings: { type: 'array', items: str, description: 'Anything uncertain, estimated or that the user should physically check.' },
    notes: str,
  },
  required: ['found', 'manufacturer', 'model', 'category', 'ports', 'confidence'],
} as const;

type Raw = Record<string, any>;

export function slugify(s: string): string {
  return s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'port';
}

const clamp01 = (n: unknown) => (typeof n === 'number' && isFinite(n) ? Math.min(1, Math.max(0, n)) : undefined);
const posNum = (n: unknown) => (typeof n === 'number' && isFinite(n) && n > 0 ? n : undefined);

/** Lay out ports that have no position: rows by face, columns in order. */
export function autoLayoutPorts(ports: PortDef[]): PortDef[] {
  const byFace = new Map<PanelFace, PortDef[]>();
  for (const p of ports) {
    if (p.layout) continue;
    const f: PanelFace = p.direction === 'in' && /power|ac|dc/.test(p.signal) ? 'rear' : 'rear';
    byFace.set(f, [...(byFace.get(f) ?? []), p]);
  }
  for (const [face, list] of byFace) {
    const cols = Math.max(4, Math.ceil(Math.sqrt(list.length * 4)));
    const rows = Math.ceil(list.length / cols);
    list.forEach((p, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      p.layout = { face, x: +((c + 0.5) / cols).toFixed(3), y: +((r + 0.5) / rows).toFixed(3) };
    });
  }
  return ports;
}

export function uniquePortIds(ports: PortDef[]): PortDef[] {
  const seen = new Set<string>();
  for (const p of ports) {
    let base = p.id && !seen.has(p.id) ? p.id : slugify(p.name);
    let id = base, k = 2;
    while (seen.has(id)) id = `${base}-${k++}`;
    seen.add(id);
    p.id = id;
  }
  return ports;
}

function normPower(raw: Raw | undefined): PortPower | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const kind = ['ac', 'dc', 'poe', 'usb'].includes(raw.kind) ? raw.kind : undefined;
  if (!kind) return undefined;
  return {
    kind,
    voltage: posNum(raw.voltage),
    current: posNum(raw.current),
    watts: posNum(raw.watts),
    polarity: raw.polarity === 'centre-positive' || raw.polarity === 'centre-negative' ? raw.polarity : undefined,
    poeStandard: ['af', 'at', 'bt', 'passive'].includes(raw.poe_standard) ? raw.poe_standard : undefined,
    poeSource: typeof raw.poe_source === 'boolean' ? raw.poe_source : undefined,
  };
}

export function normalizePort(raw: Raw): PortDef {
  const connector = resolveConnectorId(raw.connector) ?? 'unknown';
  let signal: string = typeof raw.signal === 'string' && hasSignal(raw.signal) ? raw.signal : getConnector(connector)?.typicalSignals[0] ?? 'other';
  const direction: PortDirection = raw.direction === 'in' || raw.direction === 'out' ? raw.direction : 'io';
  const face = FACES.includes(raw.face) ? (raw.face as PanelFace) : undefined;
  const x = clamp01(raw.x), y = clamp01(raw.y);
  const p: PortDef = {
    id: typeof raw.id === 'string' ? raw.id : '',
    name: String(raw.name ?? 'Port').slice(0, 60),
    group: raw.group ? String(raw.group).slice(0, 60) : undefined,
    direction,
    signal,
    altSignals: Array.isArray(raw.alt_signals ?? raw.altSignals) ? (raw.alt_signals ?? raw.altSignals).filter((x: string) => hasSignal(x) && x !== signal) : undefined,
    connector,
    channels: Number.isInteger(raw.channels) && raw.channels > 1 ? raw.channels : undefined,
    layout: face && x != null && y != null ? { face, x, y } : undefined,
    power: normPower(raw.power),
    captive: raw.captive === true || undefined,
    phantom: raw.phantom === true || undefined,
    notes: raw.notes ? String(raw.notes).slice(0, 300) : undefined,
  };
  // Remember the face so normalizeDeviceSpec can lay out face-only ports on the right panel.
  (p as PortDef & { _face?: PanelFace })._face = face;
  if (!p.altSignals?.length) delete p.altSignals;
  return p;
}

export interface NormalizeOptions {
  origin?: DeviceModel['origin'];
  id?: string;
  query?: string;
  aiModel?: string;
}

export function normalizeDeviceSpec(raw: Raw, opts: NormalizeOptions = {}): DeviceModel {
  const ports = uniquePortIds((Array.isArray(raw.ports) ? raw.ports : []).map(normalizePort));
  // Ports with a face but no coordinates: lay out on that face.
  const faceGroups = new Map<PanelFace, PortDef[]>();
  for (const p of ports) {
    const f = (p as PortDef & { _face?: PanelFace })._face;
    delete (p as PortDef & { _face?: PanelFace })._face;
    if (!p.layout && f) faceGroups.set(f, [...(faceGroups.get(f) ?? []), p]);
  }
  for (const [face, list] of faceGroups) {
    const cols = Math.max(4, Math.ceil(Math.sqrt(list.length * 4)));
    const rows = Math.ceil(list.length / cols);
    list.forEach((p, i) => (p.layout = { face, x: +(((i % cols) + 0.5) / cols).toFixed(3), y: +((Math.floor(i / cols) + 0.5) / rows).toFixed(3) }));
  }
  autoLayoutPorts(ports);

  const nameToId = new Map(ports.map((p) => [p.name.toLowerCase(), p.id]));
  const passThrough: [string, string][] = [];
  for (const pair of Array.isArray(raw.pass_through) ? raw.pass_through : []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const a = nameToId.get(String(pair[0]).toLowerCase()) ?? (ports.find((p) => p.id === pair[0])?.id);
    const b = nameToId.get(String(pair[1]).toLowerCase()) ?? (ports.find((p) => p.id === pair[1])?.id);
    if (a && b && a !== b) passThrough.push([a, b]);
  }

  const dims = raw.dimensions_mm ?? raw.dimensions ?? {};
  const pw = raw.power ?? {};
  const psu = raw.external_psu;
  const cat = typeof raw.category === 'string' && hasCategory(raw.category) ? raw.category : resolveCategoryId(`${raw.category ?? ''} ${raw.name ?? ''} ${raw.model ?? ''}`);
  const units = Number.isInteger(raw.rack?.units) ? raw.rack.units : undefined;

  const m: DeviceModel = {
    id: opts.id ?? newId('mdl'),
    manufacturer: String(raw.manufacturer ?? 'Unknown').trim(),
    model: String(raw.model ?? 'Unknown').trim(),
    name: raw.name ? String(raw.name) : undefined,
    sku: raw.sku ? String(raw.sku) : undefined,
    regionalVariants: Array.isArray(raw.regional_variants) ? raw.regional_variants.filter((v: Raw) => v?.region).map((v: Raw) => ({ region: String(v.region), sku: v.sku ? String(v.sku) : undefined, notes: v.notes ? String(v.notes) : undefined })) : undefined,
    category: cat,
    description: raw.description ? String(raw.description) : undefined,
    ports,
    dimensions: { widthMm: posNum(dims.width ?? dims.widthMm), heightMm: posNum(dims.height ?? dims.heightMm), depthMm: posNum(dims.depth ?? dims.depthMm) },
    weightKg: posNum(raw.weight_kg ?? raw.weightKg),
    rack: raw.rack ? { mountable: !!raw.rack.mountable, units, halfWidth: !!raw.rack.half_width || undefined } : undefined,
    power: {
      source: ['ac', 'dc', 'poe', 'usb', 'battery', 'passive', 'phantom', 'mixed'].includes(pw.source) ? pw.source : ports.some((p) => p.signal === 'ac-mains' && p.direction === 'in') ? 'ac' : 'passive',
      rating: pw.rating ? String(pw.rating) : undefined,
      typicalWatts: posNum(pw.typical_watts ?? pw.typicalWatts),
      maxWatts: posNum(pw.max_watts ?? pw.maxWatts),
      standbyWatts: posNum(pw.standby_watts),
      outputCapacityW: posNum(pw.output_capacity_w),
      outputCapacityVA: posNum(pw.output_capacity_va),
      maxCurrentA: posNum(pw.max_current_a),
      batteryWh: posNum(pw.battery_wh),
    },
    externalPsu: psu && typeof psu === 'object' && (psu.output_voltage || psu.output_connector)
      ? {
          outputVoltage: posNum(psu.output_voltage),
          outputCurrent: posNum(psu.output_current),
          outputConnector: resolveConnectorId(psu.output_connector),
          polarity: psu.polarity === 'centre-negative' ? 'centre-negative' : psu.polarity === 'centre-positive' ? 'centre-positive' : undefined,
          inputConnector: resolveConnectorId(psu.input_connector),
          detachableMainsLead: psu.detachable_mains_lead === true || undefined,
          notes: psu.notes ? String(psu.notes) : undefined,
        }
      : undefined,
    pricing: raw.price && posNum(raw.price.amount) ? { amount: raw.price.amount, currency: String(raw.price.currency ?? 'USD').toUpperCase(), kind: raw.price.kind === 'street' ? 'street' : 'msrp', source: raw.price.source, asOf: nowIso() } : undefined,
    lifecycle: raw.discontinued != null || raw.release_year ? { discontinued: raw.discontinued === true || undefined, releaseYear: Number.isInteger(raw.release_year) ? raw.release_year : undefined } : undefined,
    passThrough: passThrough.length ? passThrough : undefined,
    manualUrl: typeof raw.manual_url === 'string' && /^https?:/.test(raw.manual_url) ? raw.manual_url : undefined,
    productUrl: typeof raw.product_url === 'string' && /^https?:/.test(raw.product_url) ? raw.product_url : undefined,
    sources: Array.isArray(raw.sources) ? raw.sources.filter((s: Raw) => typeof s?.url === 'string' && /^https?:/.test(s.url)).slice(0, 20).map((s: Raw) => ({ url: s.url, title: s.title ? String(s.title) : undefined })) : undefined,
    confidence: ['high', 'medium', 'low'].includes(raw.confidence) ? raw.confidence : 'low',
    origin: opts.origin ?? 'ai',
    research: opts.origin === 'ai' || !opts.origin
      ? {
          status: 'done',
          query: opts.query,
          researchedAt: nowIso(),
          aiModel: opts.aiModel,
          warnings: Array.isArray(raw.warnings) ? raw.warnings.map(String).slice(0, 30) : undefined,
          notes: raw.notes ? String(raw.notes) : undefined,
        }
      : undefined,
    updatedAt: nowIso(),
  };
  if (m.research && raw.found === false) m.research.warnings = ['Exact product not positively identified - this is a best-effort spec. Verify the ports against the real device.', ...(m.research.warnings ?? [])];
  return m;
}

/** Normalised key for matching library entries ("Allen & Heath ZED-24" == "allen heath zed24"). */
export function modelKey(manufacturer: string, model: string): string {
  return `${manufacturer} ${model}`.toLowerCase().replace(/&|and/g, '').replace(/[^a-z0-9]/g, '');
}
