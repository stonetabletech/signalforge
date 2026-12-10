/**
 * Turn a pasted equipment list / BOM / description (or a photo of one) into
 * structured items the web app can add to the project and research.
 */
import { CATEGORIES, catalogueIdsText, resolveCategoryId, resolveConnectorId } from '@signalforge/core';
import { readUpload } from '../storage';
import { generateJson, type Part } from './gemini';

const s = { type: 'string' } as const;

const BOM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'questions'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'quantity', 'query', 'manufacturer', 'model', 'category', 'serial_numbers', 'zone', 'notes', 'from_connector', 'to_connector', 'length_m', 'color'],
        properties: {
          kind: { type: 'string', enum: ['device', 'cable'], description: 'cable = a loose cable/lead/extension to stock; devices include adapters, dongles, DI boxes, hubs, multiplugs and PSUs.' },
          quantity: { type: 'integer' },
          query: { type: 'string', description: 'Search text for the product (brand + model + type), without serial numbers.' },
          manufacturer: { type: 'string', description: 'Brand, or empty if unknown/generic.' },
          model: { type: 'string', description: 'Model, or a short generic description.' },
          category: { type: 'string', enum: CATEGORIES.map((c) => c.id) },
          serial_numbers: { type: 'array', items: s, description: 'Serial numbers exactly as given (one per unit), else empty.' },
          zone: { type: 'string', description: 'Location/zone if stated (e.g. "Stage", "Sound desk"), else empty.' },
          notes: s,
          from_connector: { type: 'string', description: 'For cables/adapters: connector at end A, e.g. "XLR male", "3.5mm TRS", "IEC C13". Else empty.' },
          to_connector: { type: 'string', description: 'For cables/adapters: connector at end B. Else empty.' },
          length_m: { type: 'number', description: 'Cable length in metres, 0 if unknown.' },
          color: { type: 'string', description: 'Cable colour if stated, else empty.' },
        },
      },
    },
    questions: { type: 'array', items: s, description: 'Short clarifying questions about ambiguous items (max 5).' },
  },
};

export interface BomItem {
  kind: 'device' | 'cable';
  quantity: number;
  query: string;
  manufacturer: string;
  model: string;
  category: string;
  serial_numbers: string[];
  zone: string;
  notes: string;
  from_connector: string;
  to_connector: string;
  length_m: number;
  color: string;
}

export async function parseBom(text: string, imageIds: string[] = []): Promise<{ items: BomItem[]; questions: string[] }> {
  const imgs: Part[] = [];
  for (const id of imageIds.slice(0, 6)) {
    const u = await readUpload(id);
    if (u && (u.mime.startsWith('image/') || u.mime === 'application/pdf')) imgs.push({ inlineData: { mimeType: u.mime, data: u.base64 } });
  }
  const { data: out } = await generateJson<{ items: BomItem[]; questions: string[] }>({
    system:
      'You convert equipment lists, BOMs, quotes, invoices, inventory notes and free descriptions into structured items for an AV inventory in South Africa. One item per distinct product; use quantity for identical units (but keep one serial per unit in serial_numbers). Include every cable, adapter, dongle, DI box, hub, multiplug, extension and power supply mentioned. Do not invent products that are not mentioned.\n\n' + catalogueIdsText(),
    contents: [{ role: 'user', parts: [...imgs, { text: `Extract the equipment:\n\n${text.slice(0, 60000)}` }] }],
    schema: BOM_SCHEMA,
    maxOutputTokens: 32768,
  });
  out.items ??= [];
  out.questions ??= [];
  for (const it of out.items) {
    it.category = resolveCategoryId(it.category) ?? 'other';
    it.serial_numbers ??= [];
    it.from_connector = resolveConnectorId(it.from_connector) ?? '';
    it.to_connector = resolveConnectorId(it.to_connector) ?? '';
    it.quantity = Math.max(1, Math.min(500, Math.round(it.quantity || 1)));
  }
  return out;
}
