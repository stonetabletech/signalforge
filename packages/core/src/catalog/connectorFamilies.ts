/**
 * Connector families and the "what connector do you mean?" search used when
 * building cables and adapters.
 *
 * A family is what people call a connector ("XLR 3-pin", "1/4 inch TRS"); the
 * gender picks the exact catalogue connector (xlr3-m / xlr3-f).
 *
 * The search forgives the many ways people write sizes: quarter inch, 1/4",
 * 1/4-inch, 6.35mm, 6.3 mm and even 6.4mm / 6.5mm all mean the 6.35 mm jack;
 * 1/8" and "eighth inch" mean 3.5 mm. Small typos ("hdim", "xrl") still match.
 */
import type { ConnectorId, Gender } from '../model/types';
import { CONNECTOR_FAMILY_DATA } from './connectorFamilyData';
import { getConnector } from './connectors';

export type ConnectorCategoryId = 'audio' | 'data' | 'lighting-control' | 'network' | 'power' | 'rf' | 'video' | 'other';

export const CONNECTOR_CATEGORIES: { id: ConnectorCategoryId; name: string }[] = [
  { id: 'audio', name: 'Audio' },
  { id: 'data', name: 'Data Transfer & Storage' },
  { id: 'lighting-control', name: 'Lighting & Control' },
  { id: 'network', name: 'Network & Fibre' },
  { id: 'power', name: 'Power' },
  { id: 'rf', name: 'RF / Wireless & Coaxial' },
  { id: 'video', name: 'Video' },
  { id: 'other', name: 'Other' },
];

export interface ConnectorVariant {
  gender: Gender;
  connector: ConnectorId;
  /** Shown instead of plain "Male"/"Female" where the family needs explaining (e.g. "Female – C13 (cable end)"). */
  label?: string;
}

export interface ConnectorFamilyDef {
  id: string;
  name: string;
  /** Short name for cable labels, e.g. "XLR", '1/4" TRS'. */
  short: string;
  category: ConnectorCategoryId;
  /** 1 = everyday, 2 = common, 3 = specialised / legacy. */
  commonness: number;
  /** Can a Thunderbolt 5 / USB-C link replace it? */
  thunderbolt5: boolean;
  /** What it carries, in words. */
  signals: string;
  aliases: string[];
  variants: ConnectorVariant[];
  /** Not in the reference sheet; kept for connectors SignalForge already uses. */
  extra?: boolean;
}

export type ConnectorFamily = ConnectorFamilyDef;

export const CONNECTOR_FAMILIES: ConnectorFamily[] = CONNECTOR_FAMILY_DATA;
const FAMILY_MAP = new Map(CONNECTOR_FAMILIES.map((f) => [f.id, f]));

export const GENDER_NAMES: Record<Gender, string> = { male: 'Male', female: 'Female', neutral: 'Genderless' };

export function getConnectorFamily(id: string | undefined): ConnectorFamily | undefined {
  return id ? FAMILY_MAP.get(id) : undefined;
}

export function connectorCategoryName(id: string | undefined): string {
  return CONNECTOR_CATEGORIES.find((c) => c.id === id)?.name ?? 'Other';
}

/** The family (and gender) a catalogue connector belongs to. Families from the reference sheet win. */
export function familyOfConnector(connectorId: string | undefined): { family: ConnectorFamily; variant: ConnectorVariant } | undefined {
  if (!connectorId) return undefined;
  let fallback: { family: ConnectorFamily; variant: ConnectorVariant } | undefined;
  for (const f of CONNECTOR_FAMILIES) {
    const v = f.variants.find((x) => x.connector === connectorId);
    if (!v) continue;
    if (!f.extra) return { family: f, variant: v };
    fallback ??= { family: f, variant: v };
  }
  return fallback;
}

/** The catalogue connector for a family in a gender (falls back to the family's first variant). */
export function familyConnector(familyId: string | undefined, gender: Gender | undefined): ConnectorId | undefined {
  const f = getConnectorFamily(familyId);
  if (!f) return undefined;
  return (f.variants.find((v) => v.gender === gender) ?? f.variants[0])?.connector;
}

export function variantLabel(v: ConnectorVariant): string {
  return v.label ?? GENDER_NAMES[v.gender];
}

/** "XLR male", "1/4" TRS female": short wording for labels and lists. */
export function shortConnectorName(connectorId: string | undefined): string {
  const fv = familyOfConnector(connectorId);
  if (!fv) return getConnector(connectorId)?.name ?? connectorId ?? '?';
  if (fv.family.variants.length === 1 && fv.variant.gender === 'neutral') return fv.family.short;
  if (fv.variant.label && !/^(Male|Female)$/.test(fv.variant.label)) {
    // "Female – C13 (cable end)" -> "C13 female"
    const detail = fv.variant.label.replace(/^(Male|Female|Genderless)\s*[–-]\s*/, '').replace(/\s*\(.*\)$/, '');
    if (/^C\d+$/.test(detail)) return `IEC ${detail}`;
  }
  return `${fv.family.short} ${fv.variant.gender === 'neutral' ? '' : GENDER_NAMES[fv.variant.gender].toLowerCase()}`.trim();
}

// ------------------------------------------------------------------ search

/** Pull typed sizes towards the standard jack sizes so near misses still match. */
function jackSize(n: string): string {
  const v = parseFloat(n.replace(',', '.'));
  if (!Number.isFinite(v)) return n;
  if (v >= 6 && v <= 6.7) return '6.35';
  if (v >= 3.3 && v <= 3.7) return '3.5';
  if (v >= 2.3 && v <= 2.7) return '2.5';
  return String(v);
}

const INCH = String.raw`(?:\s*-?\s*(?:inch(?:es)?\b|in\b|"|''|'))?`;

/** Lower-case text with every way of writing a jack size turned into one token (6.35mm, 3.5mm, 2.5mm). */
export function canonicalConnectorText(text: string): string {
  let t = ` ${text.toLowerCase()} `
    .replace(/[“”„″‟〃]/g, '"')
    .replace(/[‘’′`´]/g, "'")
    .replace(/×/g, ' x ')
    .replace(/[–—]/g, '-');
  t = t.replace(new RegExp(String.raw`\b(?:a\s+)?quarter${INCH}`, 'g'), ' 6.35mm ');
  t = t.replace(new RegExp(String.raw`\b(?:an?\s+)?eighth${INCH}`, 'g'), ' 3.5mm ');
  t = t.replace(new RegExp(String.raw`(?<![\d.])1\s*/\s*4${INCH}`, 'g'), ' 6.35mm ');
  t = t.replace(new RegExp(String.raw`(?<![\d.])1\s*/\s*8${INCH}`, 'g'), ' 3.5mm ');
  t = t.replace(new RegExp(String.raw`(?<![\d.])3\s*/\s*32${INCH}`, 'g'), ' 2.5mm ');
  // Sizes with a unit: "6.35-mm", "6,3 mm", "6.5mm", "3.5 millimetre".
  t = t.replace(/(?<![\d.])(\d+(?:[.,]\d+)?)\s*-?\s*(?:mm|millimet(?:er|re)s?)\b/g, (_m, n: string) => ` ${jackSize(n)}mm `);
  // Bare jack-like sizes: "6.35", "6.3", "6.5" (never part of "5.5 x 2.1" style DC sizes).
  t = t.replace(/(?<![\d.x])\s(6[.,]\d{1,2})(?![\d.]|\s*x)/g, (_m, n: string) => ` ${jackSize(n)}mm`);
  t = t.replace(/(?<![\d.x])\s(3[.,]5|2[.,]5)(?![\d.]|\s*x|mm)/g, (_m, n: string) => ` ${jackSize(n)}mm`);
  return t.replace(/\s+/g, ' ').trim();
}

const tokenize = (t: string) => t.split(/[^a-z0-9./+]+/).map((x) => x.replace(/^[./]+|[./]+$/g, '')).filter(Boolean);
const compact = (t: string) => t.replace(/[^a-z0-9.]/g, '');

/** Words that say which gender or that it's a cable, not what connector. */
const GENDER_WORDS: Record<string, Gender> = { male: 'male', plug: 'male', female: 'female', socket: 'female', receptacle: 'female', neutral: 'neutral', genderless: 'neutral' };
const NOISE_WORDS = new Set(['cable', 'cables', 'lead', 'leads', 'connector', 'connectors', 'adapter', 'adaptor', 'to', 'end', 'type', 'the', 'a', 'an', 'of', 'port', 'and']);

/** Damerau-Levenshtein distance (with a cap for speed). */
function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}

interface Indexed {
  family: ConnectorFamily;
  tokens: string[];
  primary: Set<string>;
  text: string;
  compact: string;
  signals: string;
}

let INDEX: Indexed[] | undefined;
function index(): Indexed[] {
  if (INDEX) return INDEX;
  INDEX = CONNECTOR_FAMILIES.map((f) => {
    const connectorWords = f.variants.flatMap((v) => {
      const cn = getConnector(v.connector);
      return cn ? [cn.name, ...cn.aliases] : [];
    });
    const raw = [f.name, f.short, ...f.aliases, ...connectorWords].join(' | ').toLowerCase();
    const canon = canonicalConnectorText(raw);
    const text = `${raw} | ${canon}`;
    const own = [f.name, f.short, ...f.aliases].join(' | ').toLowerCase();
    const primary = new Set(tokenize(`${own} | ${canonicalConnectorText(own)}`));
    return { family: f, tokens: [...new Set(tokenize(text))], primary, text, compact: compact(text), signals: f.signals.toLowerCase() };
  });
  return INDEX;
}

export interface ConnectorSearchResult {
  family: ConnectorFamily;
  score: number;
}

export interface ConnectorSearchOptions {
  category?: ConnectorCategoryId | 'all';
  limit?: number;
}

/** Gender words in the query ("female XLR"), so the picker can pre-select it. */
export function genderInQuery(query: string): Gender | undefined {
  for (const w of query.toLowerCase().split(/[^a-z]+/)) if (GENDER_WORDS[w]) return GENDER_WORDS[w];
  return undefined;
}

function tokenScore(q: string, e: Indexed): number {
  let best = 0;
  // A word from the family's own name beats one borrowed from a catalogue alias ("TS" for the TRS socket that also takes TS plugs).
  if (e.primary.has(q)) return 10;
  for (const t of e.tokens) {
    if (t === q) return 8.5;
    if (t.startsWith(q)) best = Math.max(best, 7 + (2 * q.length) / t.length);
  }
  if (best) return best;
  if (q.length >= 2 && e.compact.includes(compact(q))) return 5;
  // Typos: one slip for short words, two for long ones; also against the start of a longer word (still typing).
  if (q.length >= 3) {
    const cap = q.length >= 7 ? 2 : 1;
    for (const t of e.tokens) {
      if (t.length < 3) continue;
      const whole = editDistance(q, t, cap);
      const start = t.length > q.length ? editDistance(q, t.slice(0, q.length), cap) : cap + 1;
      const dist = Math.min(whole, start);
      if (dist <= cap && (q.length >= 4 || dist === 1)) best = Math.max(best, 3 - dist * 0.5);
    }
  }
  if (best) return best;
  if (q.length >= 3 && e.signals.includes(q)) return 1.5;
  return 0;
}

/** Families matching what someone typed, best first. An empty query lists every family (most common first). */
export function searchConnectorFamilies(query: string, opts: ConnectorSearchOptions = {}): ConnectorSearchResult[] {
  const cat = opts.category && opts.category !== 'all' ? opts.category : undefined;
  const pool = index().filter((e) => !cat || e.family.category === cat);
  const words = tokenize(canonicalConnectorText(query)).filter((w) => !GENDER_WORDS[w] && !NOISE_WORDS.has(w));
  const common = (f: ConnectorFamily) => (4 - f.commonness) * 0.6 - (f.extra ? 0.3 : 0);
  let results: ConnectorSearchResult[];
  if (!words.length) {
    results = pool.map((e) => ({ family: e.family, score: common(e.family) }));
    results.sort((a, b) => b.score - a.score || a.family.name.localeCompare(b.family.name));
  } else {
    const whole = compact(canonicalConnectorText(query));
    results = [];
    for (const e of pool) {
      let score = 0;
      let ok = true;
      for (const w of words) {
        const s = tokenScore(w, e);
        if (!s) { ok = false; break; }
        score += s;
      }
      if (!ok) continue;
      const name = compact(canonicalConnectorText(e.family.name));
      if (whole && name.startsWith(whole)) score += 5;
      else if (whole.length >= 2 && compact(e.family.short.toLowerCase()).startsWith(whole)) score += 4;
      results.push({ family: e.family, score: score + common(e.family) });
    }
    results.sort((a, b) => b.score - a.score || a.family.commonness - b.family.commonness || a.family.name.localeCompare(b.family.name));
  }
  return opts.limit ? results.slice(0, opts.limit) : results;
}
