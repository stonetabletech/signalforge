/**
 * Photo understanding: identify a device (make/model/serial from labels) or
 * identify plugs/connectors/cables (incl. SANS 164, IEC, DC barrel, EIAJ).
 * Uses structured output (a JSON schema), so results always parse.
 */
import { CABLE_TYPES, CATEGORIES, catalogueIdsText, CONNECTORS, resolveCategoryId, resolveConnectorId } from '@signalforge/core';
import { readUpload } from '../storage';
import { generateJson, type Part } from './gemini';

async function images(ids: string[]): Promise<Part[]> {
  const out: Part[] = [];
  for (const id of ids.slice(0, 6)) {
    const u = await readUpload(id);
    if (u && u.mime.startsWith('image/')) out.push({ inlineData: { mimeType: u.mime, data: u.base64 } });
  }
  if (!out.length) throw Object.assign(new Error('No readable photos were supplied.'), { status: 400 });
  return out;
}

const s = { type: 'string' } as const;

// ------------------------------------------------------------------ device from photo

const DEVICE_ID_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['manufacturer', 'model', 'category', 'serial_number', 'search_query', 'confidence', 'labels_read', 'visible_ports', 'notes'],
  properties: {
    manufacturer: { type: 'string', description: 'Brand as printed, or "Unbranded".' },
    model: { type: 'string', description: 'Model as printed, or a short descriptive name if none.' },
    category: { type: 'string', enum: CATEGORIES.map((c) => c.id) },
    serial_number: { type: 'string', description: 'Serial number exactly as printed on a label, or empty string.' },
    search_query: { type: 'string', description: 'Best web-search query to find the spec sheet (brand + model, no serial).' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    labels_read: { type: 'array', items: s, description: 'Text read from labels/rating plates (voltage, watts, model, region).' },
    visible_ports: { type: 'array', items: s, description: 'Connectors visible in the photo, in order.' },
    notes: s,
  },
};

export interface DeviceIdentification {
  manufacturer: string;
  model: string;
  category: string;
  serial_number: string;
  search_query: string;
  confidence: 'high' | 'medium' | 'low';
  labels_read: string[];
  visible_ports: string[];
  notes: string;
}

export async function identifyDevice(imageIds: string[], hint?: string): Promise<DeviceIdentification> {
  const { data } = await generateJson<DeviceIdentification>({
    system: `You identify AV, lighting, computer and electrical equipment from photos for an equipment inventory in South Africa. Read every label and rating plate carefully. Never guess a serial number: copy it exactly or leave it empty.\n\n${catalogueIdsText()}`,
    contents: [{ role: 'user', parts: [...(await images(imageIds)), { text: `Identify this equipment.${hint ? ` User note: ${hint}` : ''}` }] }],
    schema: DEVICE_ID_SCHEMA,
    maxOutputTokens: 4096,
  });
  data.category = resolveCategoryId(data.category) ?? 'other';
  data.labels_read ??= [];
  data.visible_ports ??= [];
  return data;
}

// ------------------------------------------------------------------ connectors / plugs / cables from photo

const CONNECTOR_ID_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'is_cable', 'cable', 'notes'],
  properties: {
    items: {
      type: 'array',
      description: 'Each distinct plug/socket/connector visible, most prominent first.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['connector', 'confidence', 'what_i_see', 'alternatives', 'safety_note'],
        properties: {
          connector: { type: 'string', enum: CONNECTORS.map((c) => c.id) },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          what_i_see: { type: 'string', description: 'Pins, shape, size, markings that identify it.' },
          alternatives: { type: 'array', items: { type: 'string', enum: CONNECTORS.map((c) => c.id) } },
          safety_note: { type: 'string', description: 'Any safety concern (damaged plug, wrong fuse, unearthed adaptor, overloaded cube adaptor) or empty string.' },
        },
      },
    },
    is_cable: { type: 'boolean', description: 'True if the photo shows a cable/lead (with one or two ends).' },
    cable: {
      type: 'object',
      additionalProperties: false,
      required: ['end_a', 'end_b', 'cable_type', 'color', 'estimated_length_m'],
      properties: {
        end_a: { type: 'string', description: 'Connector id of one end, or empty.' },
        end_b: { type: 'string', description: 'Connector id of the other end, or empty if not visible.' },
        cable_type: { type: 'string', enum: [...CABLE_TYPES.map((c) => c.id), 'unknown'] },
        color: { type: 'string', description: 'Jacket colour, e.g. "black", "red".' },
        estimated_length_m: { type: 'number', description: '0 if unknown.' },
      },
    },
    notes: s,
  },
};

export interface ConnectorIdentification {
  items: { connector: string; confidence: string; what_i_see: string; alternatives: string[]; safety_note: string }[];
  is_cable: boolean;
  cable: { end_a: string; end_b: string; cable_type: string; color: string; estimated_length_m: number };
  notes: string;
}

export async function identifyConnectors(imageIds: string[], hint?: string): Promise<ConnectorIdentification> {
  const { data } = await generateJson<ConnectorIdentification>({
    system: `You identify connectors, plugs and sockets from photos for a South African AV inventory. Be precise about:
- SANS 164 mains plugs: 164-1 (large 3 round pins, "Type M"), 164-2 (new 3 small round pins, "Type N"), 164-2 dedicated, 164-3, 164-4, 164-5, 164-6; Europlug (2 thin pins, "Type C"); BS 1363 (UK, 3 rectangular pins); Schuko.
- IEC 60320: C1/C2, C5/C6 ("Mickey Mouse"/cloverleaf), C7/C8 (figure-8, polarised or not), C13/C14 (kettle-style computer lead), C15/C16 (notched, hot), C19/C20 (16 A).
- DC barrels: estimate outer/inner diameter from proportions (5.5x2.1, 5.5x2.5, 4.0x1.7, 3.5x1.35) and EIAJ-01..05; say if centre-positive/negative markings are visible.
- Audio/video/data connectors (XLR male/female and pin count, TRS vs TS by rings, combo, speakON, RCA, BNC, HDMI sizes, DisplayPort, USB variants, RJ45/etherCON, TOSLINK, DIN).
Choose connector ids from the list below. For a plug use the plug/male id; for a socket the socket/female id.

${catalogueIdsText()}`,
    contents: [{ role: 'user', parts: [...(await images(imageIds)), { text: `Identify the connectors in this photo.${hint ? ` User note: ${hint}` : ''}` }] }],
    schema: CONNECTOR_ID_SCHEMA,
    maxOutputTokens: 4096,
  });
  const out = data;
  out.items = (out.items ?? [])
    .map((it) => ({ ...it, connector: resolveConnectorId(it.connector) ?? it.connector, alternatives: (it.alternatives ?? []).map((a) => resolveConnectorId(a) ?? a) }))
    .filter((it) => CONNECTORS.some((c) => c.id === it.connector));
  out.cable ??= { end_a: '', end_b: '', cable_type: 'unknown', color: '', estimated_length_m: 0 };
  out.cable.end_a = out.cable.end_a ? resolveConnectorId(out.cable.end_a) ?? out.cable.end_a : '';
  out.cable.end_b = out.cable.end_b ? resolveConnectorId(out.cable.end_b) ?? out.cable.end_b : '';
  return out;
}
