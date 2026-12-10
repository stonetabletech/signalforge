/**
 * Background device research -> a complete DeviceModel with every port, power
 * data, dimensions and SKU.
 *
 * 1. Search: the search model (free Google Search on Gemini 2.5 Flash-Lite)
 *    finds and reads the product page, manual and local listings and writes notes.
 * 2. Document: the main model reads the best pages itself (URL context), looks
 *    at any photos, and submits the specification through submit_device_spec;
 *    the result is checked and sent back to it if incomplete.
 * Either step degrades gracefully: without search it works from the model's own
 * knowledge and says so in the warnings.
 */
import { catalogueIdsText, DEVICE_SPEC_SCHEMA, normalizeDeviceSpec, slugify, type DeviceModel, type ImageRef } from '@signalforge/core';
import { loadConfig } from '../config';
import type { JobContext } from '../jobs';
import { readUpload, saveLibraryModel } from '../storage';
import { aiErrorMessage, generate, submitLoop, type Part, type Source } from './gemini';

export interface ResearchInput {
  /** Free text exactly as the user typed it, e.g. "ALLEN & HEATH ZED2402 MIXER". Serial numbers are stripped by the caller. */
  query: string;
  manufacturer?: string;
  model?: string;
  category?: string;
  notes?: string;
  /** Upload ids of photos (front / rear / label) - used to identify no-name items and lay out ports. */
  imageIds?: string[];
  /** Build a custom device mainly from photos/description (no exact product expected online). */
  custom?: boolean;
  /** Keep this library id (re-research an existing model). */
  modelId?: string;
}

const SEARCH_SYSTEM = `You research AV, lighting, computer and electrical products for a church's equipment inventory in South Africa. Use Google Search, then read the most useful pages. Prefer the manufacturer's product page and the user manual or spec-sheet PDF; use South African retailers (e.g. Takealot, Makro, Incredible, Game, pro-audio shops) for local model variants, SKUs and Rand prices. Serial numbers are private: never search for them.`;

const SEARCH_TASK = `Write research notes for documenting this exact product:
- Exact identity: manufacturer, model, full name, regional variant sold in South Africa, SKU.
- EVERY physical connector, panel by panel (front, rear, top, sides), in order left to right, with its label, connector type (e.g. XLR female, 1/4" TRS jack, combo XLR/jack, IEC C14 inlet, 5.5x2.1 mm DC jack, USB-B), and what it carries (mic or line level, speaker, video, network, power). Count repeated inputs exactly.
- Power: mains rating printed on the unit, typical and maximum consumption in watts, standby watts; external power supply output (V, A, plug size, polarity) if it uses one.
- Dimensions (W x H x D mm), weight (kg), rack units if rack-mountable.
- South African price in ZAR with the retailer, or the list price with its currency.
Then list every page you used, one per line, as "URL: <address>". Put the manual or spec sheet first.`;

const SYSTEM = `You are the equipment researcher inside SignalForge, an AV / lighting / IT documentation tool used by a church in South Africa. Your job: document one physical product precisely, so a technician can wire it from the diagram alone, then call submit_device_spec once with the complete specification.

Sources: you get research notes from a web search (when available) and may read the listed pages yourself. Prefer the user manual / spec sheet and the manufacturer over retailers. For South African and no-name products (e.g. Hybrid speakers/cables, Takealot house brands, unbranded dongles) use the listings and photos; if you cannot confirm the exact item, describe the most likely design, set found=false and confidence=low, and say what to check in warnings. Never invent a serial number.

What to document (be exhaustive - this is the whole point)
- Every physical connector, one port entry per connector, in panel order (left to right, top to bottom) for each face. Do not merge "Inputs 1-16" into one port: list Input 1 ... Input 16 separately. A multi-pin connector carrying many channels (DB25, multipin snake connector) is one port with channels set.
- Include power inlets/outlets, DC jacks, USB (including USB used only for power or firmware), network, footswitch, headphone, insert, direct out, ALT/group outs, phantom-capable inputs (phantom=true), MIDI, wordclock, expansion/card slots, captive cables (captive=true with captiveLengthM if known - e.g. a multiplug lead or a wall-wart lead).
- direction is from the device's point of view: in, out, or io (bidirectional e.g. Ethernet, USB device ports carrying audio both ways, insert TRS send/return).
- connector must be the most specific id from the connector id list below (e.g. xlr3-f for a female XLR socket, combo-xlr-jack for a Neutrik XLR/jack combo socket, jack-6.35-f for a 1/4" jack socket (TS or TRS), iec-c14 for a computer-style inlet, iec-c8 for a figure-8 inlet, sans164-1-socket, dc-5.5x2.1-jack, eiaj-01-jack to eiaj-05-jack, usb-b-f, usb-c-f, rj45-f). Use socket/jack ids for panel connectors and plug ids for captive leads.
- signal: the primary signal (mic-level vs line-level matters: mixer channel XLR = audio-mic, alt_signals [audio-line] if it also takes line; main outs = audio-line; speaker outputs = audio-speaker). Power ports: ac-mains, dc-power, usb-power, poe.
- face and x/y: face = front, rear, top, bottom, left or right. x and y are 0..1 positions on that face as seen when looking straight at it (x left->right, y top->bottom). Estimate from manual drawings or photos; keep ports in the right order.
- power: source, the rating printed near the inlet, typical and maximum watts (consumption, not amplifier output), standby watts if known. For amplifiers/powered speakers, typical consumption at 1/8 power. For power strips, UPSs, inverters and PSUs: output capacity (W/VA, max current).
- external_psu for wall-wart / brick devices: output V and A, connector size, polarity, input plug type for the South African variant.
- dimensions_mm (W x H x D from the front), weight_kg, rack units if rack-mountable.
- sku and regional_variants (the South African unit usually ships with a UK, EU or SA plug - note which).
- price: a South African street price in ZAR if known, otherwise MSRP with its currency.
- sources: the URLs you actually used. warnings: anything uncertain or worth checking on the real unit.

${catalogueIdsText()}`;

/** Photos and PDFs of the actual unit, as Gemini inline parts. */
async function mediaParts(ids: string[] = [], max = 8): Promise<Part[]> {
  const out: Part[] = [];
  for (const id of ids.slice(0, max)) {
    const u = await readUpload(id);
    if (u && (u.mime.startsWith('image/') || u.mime === 'application/pdf')) out.push({ inlineData: { mimeType: u.mime, data: u.base64 } });
  }
  return out;
}

/** Real page addresses from the notes (not Google's search redirect links). */
function readableUrls(text: string, sources: Source[]): string[] {
  const found = [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ''));
  const all = [...found, ...sources.map((s) => s.url)];
  return [...new Set(all)].filter((u) => !/vertexaisearch\.cloud\.google\.com|google\.com\/search|googleusercontent/.test(u)).slice(0, 8);
}

function validSpec(s: Record<string, unknown>): string | null {
  if (typeof s.manufacturer !== 'string' || !s.manufacturer.trim()) return 'manufacturer is required.';
  if (typeof s.model !== 'string' || !s.model.trim()) return 'model is required.';
  if (!Array.isArray(s.ports) || s.ports.length === 0) return 'ports must list every physical connector on the device (at least one).';
  const bad = (s.ports as Record<string, unknown>[]).findIndex((p) => !p || typeof p.name !== 'string' || typeof p.connector !== 'string' || typeof p.signal !== 'string' || typeof p.direction !== 'string');
  if (bad >= 0) return `ports[${bad}] needs name, direction, signal and connector.`;
  return null;
}

export async function researchDevice(input: ResearchInput, ctx: JobContext): Promise<DeviceModel> {
  const cfg = loadConfig();
  const media = await mediaParts(input.imageIds);
  const request = [
    input.custom ? `Document this device (it may be unbranded or home-made; build the spec mainly from the photos and description, using the web only to confirm the parts you can identify):` : `Research this device:`,
    `"${input.query.trim()}"`,
    input.manufacturer ? `Manufacturer hint: ${input.manufacturer}` : '',
    input.model ? `Model hint: ${input.model}` : '',
    input.category ? `Category hint: ${input.category}` : '',
    input.notes ? `Notes from the user: ${input.notes}` : '',
    media.length ? `${media.length} photo(s)/document(s) of the actual unit are attached - read every label and count every connector you can see.` : '',
    `Location: ${cfg.city ? `${cfg.city}, ` : ''}${cfg.country === 'ZA' ? 'South Africa' : cfg.country} (230 V 50 Hz, SANS 164 plugs).`,
  ]
    .filter(Boolean)
    .join('\n');

  // 1. Search (optional; failures only lower confidence)
  let notes = '';
  let searchSources: Source[] = [];
  let searched = false;
  if (cfg.webSearch) {
    ctx.progress(`Searching the web (${cfg.searchModel})`);
    try {
      const r = await generate({
        model: cfg.searchModel,
        fallback: false,
        system: SEARCH_SYSTEM,
        contents: [{ role: 'user', parts: [...media.slice(0, 4), { text: `${request}\n\n${SEARCH_TASK}` }] }],
        search: true,
        urlContext: true,
        maxOutputTokens: 8192,
        signal: ctx.signal,
        onProgress: ctx.progress,
      });
      notes = r.text;
      searchSources = r.sources;
      searched = r.queries.length > 0 || r.sources.length > 0;
      if (r.queries.length) ctx.progress(`Searched: ${r.queries.slice(0, 4).join('; ')}`);
      if (!searched) ctx.progress('Google Search was not used - the notes come from the model itself');
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      ctx.progress(`Web search failed (${aiErrorMessage(e).message}) - carrying on without it`);
    }
  }

  // 2. Document
  const urls = cfg.webSearch ? readableUrls(notes, searchSources) : [];
  const brief = [
    request,
    notes
      ? `Research notes from ${searched ? 'a web search' : 'a first pass without web access'}${searched ? ' (check them against the pages)' : ' - treat as unconfirmed'}:\n${notes}`
      : 'No web research is available: use what you know, mark anything unconfirmed in warnings and lower the confidence.',
    urls.length ? `Pages to read for the exact connector list (manual / spec sheet first):\n${urls.join('\n')}` : '',
    'When done, call submit_device_spec with the complete specification.',
  ]
    .filter(Boolean)
    .join('\n\n');
  ctx.progress(`Documenting every port (${cfg.model})`);
  const { input: spec, sources, model: aiModel } = await submitLoop({
    system: SYSTEM,
    contents: [{ role: 'user', parts: [...media, { text: brief }] }],
    submit: {
      name: 'submit_device_spec',
      description: 'Submit the final, complete specification of the researched device. Call this exactly once, at the end.',
      schema: DEVICE_SPEC_SCHEMA as unknown as Record<string, unknown>,
    },
    urlContext: urls.length > 0,
    validate: validSpec,
    thinking: 'high',
    signal: ctx.signal,
    onProgress: ctx.progress,
    reprompt: 'Now call submit_device_spec with the complete specification (use found=false and confidence=low if you could not confirm the exact product).',
  });

  const id = input.modelId ?? `ai_${slugify(`${spec.manufacturer}-${spec.model}`)}`.slice(0, 100);
  const model = normalizeDeviceSpec(spec, { origin: input.custom ? 'custom' : 'ai', id, query: input.query, aiModel });
  if (input.custom) model.research = { status: 'done', query: input.query, researchedAt: new Date().toISOString(), aiModel, warnings: Array.isArray(spec.warnings) ? (spec.warnings as string[]).map(String) : undefined };
  if (cfg.webSearch && !searched) {
    model.research = { ...(model.research ?? { status: 'done', query: input.query }), warnings: [...(model.research?.warnings ?? []), 'Not checked online (Google Search was unavailable) - confirm the ports against the real unit.'] };
  }
  if (!model.sources?.length) {
    const s = [...sources, ...searchSources].filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i).slice(0, 12);
    if (s.length) model.sources = s;
  }
  if (input.imageIds?.length) {
    model.images = input.imageIds.map((iid, i) => ({ id: iid, url: `/uploads/${iid}`, face: i === 0 ? 'front' : 'other' }) as ImageRef);
  }
  model.tags = [...new Set([...(model.tags ?? []), input.custom ? 'custom' : 'researched'])];
  await saveLibraryModel(model);
  ctx.progress(`Found ${model.ports.length} ports (${model.confidence} confidence)`);
  return model;
}
