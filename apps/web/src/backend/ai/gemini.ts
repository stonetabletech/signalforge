/**
 * Google Gemini access shared by every AI feature (the Gemini Developer API,
 * generateContent; plain REST, like church-hub's Firebase AI Logic calls).
 *
 * Built for the free tier:
 * - a per-minute limit waits and retries; a used-up daily allowance (or a
 *   retired model) moves on to the next free model;
 * - an optional feature a model or plan refuses (Google Search, URL reading,
 *   the thinking setting) is dropped for that model and the call repeated, so
 *   the work still gets done;
 * - long catalogue enums go in the instructions rather than the schema.
 */
import { geminiKey, loadConfig } from '../config';

// Called straight from the browser with the user's own key. VITE_GEMINI_BASE (build time) points tests at a stand-in.
export const GEMINI_BASE = ((import.meta.env.VITE_GEMINI_BASE as string | undefined) || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

/** Free models to fall back to, best first. */
export const FREE_CHAIN = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];

export interface FunctionCall {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
}

export interface Part {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: FunctionCall;
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  [k: string]: unknown;
}

export interface Content {
  role: 'user' | 'model';
  parts: Part[];
}

export interface FunctionDecl {
  name: string;
  description: string;
  /** JSON Schema for the arguments; converted with toGeminiSchema. */
  schema?: Record<string, unknown>;
}

export interface Source {
  url: string;
  title?: string;
}

type Feature = 'search' | 'url' | 'thinking';

export interface GenerateOptions {
  /** Defaults to the model chosen in Settings. */
  model?: string;
  /** Move to the next free model when this one is missing or its daily allowance is used up (default true). */
  fallback?: boolean;
  system?: string;
  /** The conversation; a function gets the model actually used (to drop another model's reasoning signatures). */
  contents: Content[] | ((model: string) => Content[]);
  /** Google Search grounding. */
  search?: boolean;
  /** Let the model read the web pages whose URLs are in the prompt. */
  urlContext?: boolean;
  functions?: FunctionDecl[];
  /** Make the model call this function. Built-in tools are not sent with a forced call. */
  force?: string;
  /** JSON Schema for a JSON reply (structured output). */
  schema?: Record<string, unknown>;
  thinking?: 'low' | 'high';
  maxOutputTokens?: number;
  signal?: AbortSignal;
  onProgress?: (msg: string) => void;
  /** Stream the reply; called with each piece of text as it arrives. */
  onText?: (delta: string) => void;
}

export interface GenerateResult {
  /** The model's turn exactly as received; send it back unchanged in a conversation. */
  content: Content;
  text: string;
  calls: FunctionCall[];
  finish: string;
  sources: Source[];
  /** Google searches the model ran. */
  queries: string[];
  model: string;
}

export class GeminiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code = '',
    /** Seconds Google asks us to wait (rate limits). */
    public retryAfter?: number,
    /** The daily allowance is used up (as opposed to the per-minute limit). */
    public perDay = false,
    /** The whole error body, for working out what Google objected to. */
    public detail = '',
  ) {
    super(message);
    this.name = 'GeminiError';
  }
}

// What each model turned out not to accept, and models that are missing or used up for now.
const unsupported = new Map<string, Set<Feature>>();
const resting = new Map<string, number>();

const stripModel = (m: string) => m.replace(/^models\//, '').trim();

const FEATURE_NOTE: Record<Feature, string> = {
  search: 'Google Search is not available for this model or plan - carrying on without it',
  url: 'Reading web pages is not available for this model - carrying on without it',
  thinking: 'This model does not take the thinking setting - carrying on without it',
};

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(new DOMException('Cancelled', 'AbortError'))), { once: true });
  });
}

// ------------------------------------------------------------------ schema

/**
 * JSON Schema -> the OpenAPI-style schema Gemini takes for function parameters
 * and structured output. Unsupported keywords are dropped; enums longer than
 * maxEnum become a pointer to the id lists in the instructions.
 */
export function toGeminiSchema(s: unknown, maxEnum = 60): Record<string, unknown> {
  if (!s || typeof s !== 'object') return { type: 'string' };
  const src = s as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let type = src.type as string | string[] | undefined;
  if (Array.isArray(type)) {
    const t = type.filter((x) => x !== 'null');
    if (t.length < type.length) out.nullable = true;
    type = t[0] ?? 'string';
  }
  if (!type) type = src.properties ? 'object' : src.items ? 'array' : 'string';
  out.type = type;
  let description = typeof src.description === 'string' ? src.description : undefined;
  if (Array.isArray(src.enum)) {
    if (type === 'string' && src.enum.length <= maxEnum) out.enum = src.enum.map(String);
    else description = `${description ? `${description} ` : ''}Use an id from the matching list in the instructions.`;
  }
  if (type === 'object') {
    const props = (src.properties ?? {}) as Record<string, unknown>;
    const keys = Object.keys(props);
    if (keys.length) {
      out.properties = Object.fromEntries(keys.map((k) => [k, toGeminiSchema(props[k], maxEnum)]));
      const req = Array.isArray(src.required) ? (src.required as string[]).filter((k) => keys.includes(k)) : [];
      if (req.length) out.required = req;
    } else {
      // A free-form object can't be described: take it as JSON text instead.
      out.type = 'string';
      description = `${description ? `${description} ` : ''}(a JSON object, as text)`;
    }
  }
  if (type === 'array') out.items = toGeminiSchema(src.items ?? { type: 'string' }, maxEnum);
  for (const k of ['minimum', 'maximum', 'minItems', 'maxItems']) if (typeof src[k] === 'number') out[k] = src[k];
  if (description) out.description = description;
  return out;
}

const hasProperties = (s?: Record<string, unknown>) => !!s && !!s.properties && Object.keys(s.properties as object).length > 0;

// ------------------------------------------------------------------ requests

function supportsThinkingLevel(model: string) {
  return /^gemini-(3|4)/.test(model) || /^gemini-(flash|flash-lite|pro)-latest$/.test(model);
}

function buildBody(model: string, o: GenerateOptions, off: Set<Feature>): Record<string, unknown> {
  const tools: Record<string, unknown>[] = [];
  const builtIns = !o.force;
  if (o.search && builtIns && !off.has('search')) tools.push({ googleSearch: {} });
  if (o.urlContext && builtIns && !off.has('url')) tools.push({ urlContext: {} });
  if (o.functions?.length)
    tools.push({
      functionDeclarations: o.functions.map((f) => ({ name: f.name, description: f.description, ...(hasProperties(f.schema) ? { parameters: toGeminiSchema(f.schema) } : {}) })),
    });
  const generationConfig: Record<string, unknown> = { maxOutputTokens: o.maxOutputTokens ?? 16384 };
  if (o.schema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = toGeminiSchema(o.schema);
  }
  if (o.thinking && supportsThinkingLevel(model) && !off.has('thinking')) generationConfig.thinkingConfig = { thinkingLevel: o.thinking };
  return {
    ...(o.system ? { systemInstruction: { parts: [{ text: o.system }] } } : {}),
    contents: typeof o.contents === 'function' ? o.contents(model) : o.contents,
    ...(tools.length ? { tools } : {}),
    ...(o.force ? { toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [o.force] } } } : {}),
    generationConfig,
  };
}

/** Turn Google's error body into a GeminiError. */
export function toGeminiError(status: number, body: unknown): GeminiError {
  const err = ((body as { error?: unknown })?.error ?? body ?? {}) as { code?: unknown; message?: string; status?: string; details?: unknown[] };
  const message = err.message ?? `HTTP ${status}`;
  const all = JSON.stringify(err);
  let retryAfter: number | undefined;
  for (const d of err.details ?? []) {
    const delay = (d as { retryDelay?: string })?.retryDelay;
    if (typeof delay === 'string') retryAfter = parseFloat(delay);
  }
  const perDay = status === 429 && /PerDay|per day|daily|limit: 0\b/i.test(all);
  const code = String(err.status ?? (typeof err.code === 'string' ? err.code : '') ?? '');
  return new GeminiError(message, status, code, retryAfter, perDay, all);
}

async function post(model: string, method: 'generateContent' | 'streamGenerateContent', body: unknown, signal?: AbortSignal): Promise<Response> {
  const { key } = geminiKey();
  if (!key) throw new GeminiError('No Gemini API key', 401, 'no_key');
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:${method}${method === 'streamGenerateContent' ? '?alt=sse' : ''}`;
  const timeout = AbortSignal.timeout(5 * 60_000);
  let r: Response;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new GeminiError(`Could not reach Google Gemini: ${(e as Error).message}`, 503, 'network');
  }
  if (!r.ok) {
    const text = await r.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    throw toGeminiError(r.status, parsed);
  }
  return r;
}

interface ResponseChunk {
  candidates?: {
    content?: { parts?: Part[] };
    finishReason?: string;
    groundingMetadata?: { webSearchQueries?: string[]; groundingChunks?: { web?: { uri?: string; title?: string } }[] };
    urlContextMetadata?: { urlMetadata?: { retrievedUrl?: string; urlRetrievalStatus?: string }[] };
  }[];
  promptFeedback?: { blockReason?: string };
  error?: unknown;
}

/** Combine a reply (one chunk, or every chunk of a stream) into one result. */
export function parseChunks(model: string, chunks: ResponseChunk[]): GenerateResult {
  const parts: Part[] = [];
  const sources = new Map<string, string | undefined>();
  const queries: string[] = [];
  let finish = '';
  let blocked = '';
  for (const c of chunks) {
    if (c.error) throw toGeminiError(500, c);
    if (c.promptFeedback?.blockReason) blocked = c.promptFeedback.blockReason;
    const cand = c.candidates?.[0];
    if (!cand) continue;
    for (const p of cand.content?.parts ?? []) parts.push(p);
    if (cand.finishReason) finish = cand.finishReason;
    for (const q of cand.groundingMetadata?.webSearchQueries ?? []) if (!queries.includes(q)) queries.push(q);
    for (const g of cand.groundingMetadata?.groundingChunks ?? []) if (g.web?.uri && sources.size < 40) sources.set(g.web.uri, g.web.title);
    for (const u of cand.urlContextMetadata?.urlMetadata ?? []) if (u.retrievedUrl && !/ERROR|UNSAFE|PAYWALL/i.test(u.urlRetrievalStatus ?? '')) sources.set(u.retrievedUrl, sources.get(u.retrievedUrl));
  }
  if (!parts.length && (blocked || /SAFETY|BLOCKLIST|PROHIBITED|SPII/.test(finish))) throw new GeminiError(`Gemini declined this request (${blocked || finish}).`, 400, 'blocked');
  return {
    content: { role: 'model', parts },
    text: parts
      .filter((p) => typeof p.text === 'string' && !p.thought)
      .map((p) => p.text)
      .join('')
      .trim(),
    calls: parts.filter((p) => p.functionCall).map((p) => p.functionCall!),
    finish,
    sources: [...sources].map(([url, title]) => ({ url, title })),
    queries,
    model,
  };
}

async function readStream(r: Response, onText: (d: string) => void): Promise<ResponseChunk[]> {
  const chunks: ResponseChunk[] = [];
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const take = (event: string) => {
    const data = event
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data || data === '[DONE]') return;
    const c = JSON.parse(data) as ResponseChunk;
    chunks.push(c);
    for (const p of c.candidates?.[0]?.content?.parts ?? []) if (typeof p.text === 'string' && p.text && !p.thought) onText(p.text);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let m: RegExpExecArray | null;
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      take(buf.slice(0, m.index));
      buf = buf.slice(m.index + m[0].length);
    }
  }
  if (buf.trim()) take(buf);
  return chunks;
}

/** Which optional feature to drop after an error, if that is what Google objected to. */
function featureToDrop(e: GeminiError, body: Record<string, unknown>, off: Set<Feature>): Feature | undefined {
  if (![400, 403, 429].includes(e.status)) return undefined;
  // A quota error names its quota (e.g. a search allowance) only in the details.
  const m = e.status === 429 ? `${e.message} ${e.detail}` : e.message;
  const tools = JSON.stringify(body.tools ?? []);
  const has = (f: Feature) => !off.has(f) && (f === 'search' ? tools.includes('googleSearch') : f === 'url' ? tools.includes('urlContext') : !!(body.generationConfig as Record<string, unknown>)?.thinkingConfig);
  if (has('thinking') && /thinking/i.test(m)) return 'thinking';
  if (has('url') && /url[_ ]?context|urlContext|url retrieval/i.test(m)) return 'url';
  if (has('search') && /google[_ ]?search|googleSearch|grounding|search/i.test(m)) return 'search';
  // A refusal to combine built-in tools with functions: drop the built-ins.
  if (e.status === 400 && /tool|function/i.test(m)) return has('url') ? 'url' : has('search') ? 'search' : undefined;
  return undefined;
}

async function generateWith(model: string, o: GenerateOptions): Promise<GenerateResult> {
  const off = new Set(unsupported.get(model) ?? []);
  let waits = 0;
  let busy = 0;
  for (let attempt = 0; attempt < 10; attempt++) {
    const body = buildBody(model, o, off);
    try {
      if (o.onText) {
        const r = await post(model, 'streamGenerateContent', body, o.signal);
        return parseChunks(model, await readStream(r, o.onText));
      }
      const r = await post(model, 'generateContent', body, o.signal);
      return parseChunks(model, [(await r.json()) as ResponseChunk]);
    } catch (e) {
      if (!(e instanceof GeminiError)) throw e;
      const f = featureToDrop(e, body, off);
      if (f) {
        off.add(f);
        unsupported.set(model, new Set([...(unsupported.get(model) ?? []), f]));
        o.onProgress?.(FEATURE_NOTE[f]);
        continue;
      }
      if (e.status === 429 && !e.perDay && waits < 3) {
        const s = Math.min(60, Math.max(5, Math.ceil(e.retryAfter ?? 15 * (waits + 1))));
        o.onProgress?.(`Gemini's free per-minute limit was reached - waiting ${s} s`);
        waits++;
        await sleep(s * 1000, o.signal);
        continue;
      }
      if ((e.status === 500 || e.status === 503 || e.status === 504) && e.code !== 'network' && busy < 2) {
        busy++;
        o.onProgress?.('Gemini is busy - trying again');
        await sleep(3000 * busy, o.signal);
        continue;
      }
      throw e;
    }
  }
  throw new GeminiError('Gemini kept refusing the request.', 400);
}

/** Should the next free model be tried after this error? */
function switchModel(e: unknown): boolean {
  if (!(e instanceof GeminiError)) return false;
  return e.status === 404 || e.status === 429 || ((e.status === 500 || e.status === 503 || e.status === 504) && e.code !== 'network');
}

/** How long to leave a model alone after it failed this way. */
function restFor(e: GeminiError): number {
  if (e.status === 404) return 6 * 3600_000;
  if (e.status === 429 && e.perDay) return 3600_000;
  return 2 * 60_000;
}

/** One model call, moving down the free models when needed. */
export async function generate(o: GenerateOptions): Promise<GenerateResult> {
  const first = stripModel(o.model ?? loadConfig().model);
  const chain = o.fallback === false ? [first] : [...new Set([first, ...FREE_CHAIN])];
  const now = Date.now();
  const live = chain.filter((m) => (resting.get(m) ?? 0) <= now);
  const order = live.length ? live : [first];
  let last: unknown;
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    try {
      return await generateWith(model, o);
    } catch (e) {
      if (!switchModel(e) || i === order.length - 1) throw e;
      last = e;
      const ge = e as GeminiError;
      resting.set(model, Date.now() + restFor(ge));
      const why = ge.status === 404 ? 'is not available' : ge.perDay ? "has used today's free allowance" : ge.status === 429 ? 'is at its free per-minute limit' : 'is busy';
      o.onProgress?.(`${model} ${why} - switching to ${order[i + 1]}`);
    }
  }
  throw last;
}

// ------------------------------------------------------------------ structured results

/** Parse a JSON reply (tolerates code fences and prose around it). */
export function parseJson(text: string): Record<string, unknown> | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  for (const c of [text.trim(), fenced?.[1], text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)]) {
    if (!c) continue;
    try {
      const v = JSON.parse(c);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* try the next form */
    }
  }
  return undefined;
}

/** A structured reply (JSON matching schema), no tools. */
export async function generateJson<T>(o: Omit<GenerateOptions, 'functions' | 'force' | 'search' | 'urlContext' | 'onText'> & { schema: Record<string, unknown> }): Promise<{ data: T; model: string }> {
  const r = await generate(o);
  const data = parseJson(r.text);
  if (!data) throw new GeminiError(`Gemini's reply was not in the expected format${r.finish && r.finish !== 'STOP' ? ` (${r.finish})` : ''}. Please try again.`, 502, 'format');
  return { data: data as T, model: r.model };
}

export interface SubmitOptions {
  model?: string;
  system: string;
  contents: Content[];
  /** The function the model calls with its final result. */
  submit: FunctionDecl & { schema: Record<string, unknown> };
  /** Let the model read the web pages listed in the prompt. */
  urlContext?: boolean;
  validate: (input: Record<string, unknown>) => string | null;
  thinking?: 'low' | 'high';
  maxOutputTokens?: number;
  signal?: AbortSignal;
  onProgress?: (msg: string) => void;
  /** Sent when the model answers without calling the submit function. */
  reprompt: string;
  maxAttempts?: number;
}

function pushUserText(contents: Content[], text: string) {
  const last = contents[contents.length - 1];
  if (last?.role === 'user' && last.parts.every((p) => typeof p.text === 'string')) last.parts.push({ text });
  else contents.push({ role: 'user', parts: [{ text }] });
}

/**
 * Let the model work (optionally reading web pages), then hand back its result
 * through a submit function; invalid results go back to it to fix. If it never
 * calls the function, ask once more for plain structured output.
 */
export async function submitLoop(o: SubmitOptions): Promise<{ input: Record<string, unknown>; sources: Source[]; model: string }> {
  const contents: Content[] = o.contents.map((c) => ({ ...c, parts: [...c.parts] }));
  const sources = new Map<string, string | undefined>();
  let model = o.model ?? loadConfig().model;
  let lastText = '';
  const done = (input: Record<string, unknown>) => ({ input, sources: [...sources].map(([url, title]) => ({ url, title })), model });
  for (let attempt = 0; attempt < (o.maxAttempts ?? 3); attempt++) {
    const r = await generate({
      model: o.model,
      system: o.system,
      contents,
      functions: [o.submit],
      urlContext: attempt === 0 && o.urlContext,
      force: attempt > 0 ? o.submit.name : undefined,
      thinking: o.thinking,
      maxOutputTokens: o.maxOutputTokens ?? 32768,
      signal: o.signal,
      onProgress: o.onProgress,
    });
    model = r.model;
    for (const s of r.sources) sources.set(s.url, s.title);
    if (r.content.parts.length) contents.push(r.content);
    const call = r.calls.find((c) => c.name === o.submit.name);
    if (call) {
      const args = call.args ?? {};
      const err = r.finish === 'MAX_TOKENS' ? 'Your reply was cut off before the call finished. Call it again, more concisely.' : o.validate(args);
      if (!err) return done(args);
      contents.push({ role: 'user', parts: [{ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { error: err } } }] });
      o.onProgress?.('The result was incomplete - asking Gemini to fix it');
      continue;
    }
    if (r.text) {
      lastText = r.text;
      const j = parseJson(r.text);
      if (j && !o.validate(j)) return done(j);
    }
    if (!r.content.parts.length) o.onProgress?.(`Gemini returned nothing${r.finish ? ` (${r.finish})` : ''} - asking again`);
    pushUserText(contents, o.reprompt);
  }
  // Last resort: the same request as plain structured output, without tools.
  o.onProgress?.('Asking for the result as structured data');
  const final: Content[] = o.contents.map((c) => ({ ...c, parts: [...c.parts] }));
  if (lastText) final.push({ role: 'model', parts: [{ text: lastText }] });
  pushUserText(final, `${o.reprompt} Reply with the JSON object only.`);
  const r = await generate({ model: o.model, system: o.system, contents: final, schema: o.submit.schema, thinking: o.thinking, maxOutputTokens: o.maxOutputTokens ?? 32768, signal: o.signal, onProgress: o.onProgress });
  model = r.model;
  const j = parseJson(r.text);
  const err = j ? o.validate(j) : 'no JSON in the reply';
  if (j && !err) return done(j);
  throw new GeminiError(`Gemini finished without a usable result (${err}). Please try again.`, 502, 'format');
}

// ------------------------------------------------------------------ settings helpers

async function getJson(pathAndQuery: string): Promise<unknown> {
  const { key } = geminiKey();
  if (!key) throw new GeminiError('No Gemini API key', 401, 'no_key');
  let r: Response;
  try {
    r = await fetch(`${GEMINI_BASE}/${pathAndQuery}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new GeminiError(`Could not reach Google Gemini: ${(e as Error).message}`, 503, 'network');
  }
  const text = await r.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!r.ok) throw toGeminiError(r.status, body);
  return body;
}

/** Check the key and the chosen model without using any of the allowance. */
export async function testConnection(): Promise<{ ok: boolean; model?: string; message: string }> {
  const cfg = loadConfig();
  const model = stripModel(cfg.model);
  try {
    const info = (await getJson(`models/${encodeURIComponent(model)}`)) as { name?: string; displayName?: string };
    return { ok: true, model, message: `Connected - ${info.displayName ?? info.name ?? model} is available.` };
  } catch (e) {
    return { ok: false, message: aiErrorMessage(e).message };
  }
}

/** Gemini text models this key can use, for the Settings lists. */
export async function listModels(): Promise<{ id: string; name: string; description?: string }[]> {
  const out: { id: string; name: string; description?: string }[] = [];
  let token = '';
  for (let page = 0; page < 5; page++) {
    const body = (await getJson(`models?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`)) as {
      models?: { name: string; displayName?: string; description?: string; supportedGenerationMethods?: string[] }[];
      nextPageToken?: string;
    };
    for (const m of body.models ?? []) {
      const id = stripModel(m.name);
      if (!id.startsWith('gemini')) continue;
      if (m.supportedGenerationMethods && !m.supportedGenerationMethods.includes('generateContent')) continue;
      if (/embed|tts|image|live|audio|transcribe|translate|robotics|computer-use|native/i.test(id)) continue;
      out.push({ id, name: m.displayName ?? id, description: m.description });
    }
    if (!body.nextPageToken) break;
    token = body.nextPageToken;
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// ------------------------------------------------------------------ errors

export const KEY_HELP = 'Get a free key at https://aistudio.google.com/apikey and paste it in Settings.';

/** Plain-language error text for the UI. */
export function aiErrorMessage(e: unknown): { status: number; message: string } {
  if ((e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError') return { status: 499, message: 'Cancelled.' };
  if (!(e instanceof GeminiError)) return { status: 500, message: e instanceof Error ? e.message : String(e) };
  const m = e.message;
  if (e.code === 'no_key') return { status: 401, message: `Gemini is not connected. ${KEY_HELP}` };
  if (/API[_ ]?key/i.test(m) && [400, 401, 403].includes(e.status)) return { status: 401, message: `Google did not accept the Gemini API key (${m}). Check it in Settings, or create a new one at https://aistudio.google.com/apikey.` };
  if (e.status === 401) return { status: 401, message: `Google did not accept the Gemini API key. ${KEY_HELP}` };
  if (e.status === 403) return { status: 403, message: `Google refused the request: ${m}` };
  if (e.status === 404) return { status: 404, message: `That Gemini model is not available (${m}). Choose another model in Settings.` };
  if (e.status === 429)
    return e.perDay
      ? { status: 429, message: "The free Gemini allowance for today is used up on every free model. It resets daily - or switch on billing for your Google AI Studio project for higher limits." }
      : { status: 429, message: 'Gemini free-tier limit reached - wait a minute and try again.' };
  if (e.code === 'network') return { status: 503, message: 'Could not reach Google Gemini - check the internet connection.' };
  if (e.status >= 500 && e.status !== 502) return { status: 503, message: 'Gemini is busy or unavailable right now - try again shortly.' };
  return { status: e.status || 500, message: m };
}
