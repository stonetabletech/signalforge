/**
 * AI settings, kept in this browser's localStorage.
 * The Gemini API key (pasted in Settings) stays in this browser on this computer
 * and is only ever sent to Google's Gemini API.
 */

export interface AppConfig {
  /** Google Gemini API key from https://aistudio.google.com/apikey (free tier needs no billing). */
  geminiKey?: string;
  /** Model for research, photos, list import, the review and the assistant. */
  model: string;
  /** Model used for Google Search (free search is only offered on some models). */
  searchModel: string;
  /** Use Google Search and read web pages during research and the review. */
  webSearch: boolean;
  /** Where the user is (local brands, prices and plugs). */
  country: string;
  city?: string;
  timezone: string;
}

/** Shown in Settings when Google's model list can't be loaded. All are on Gemini's free tier. */
export const MODEL_CHOICES = [
  { id: 'gemini-flash-latest', name: 'Gemini Flash, latest (recommended, free)' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen (free, lower daily limits)' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash (free)' },
  { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash (free)' },
  { id: 'gemini-flash-lite-latest', name: 'Gemini Flash-Lite, latest (free, fastest, highest limits)' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite (free)' },
];

export const SEARCH_MODEL_CHOICES = [
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite (free Google Search, about 500 a day)' },
  { id: 'gemini-flash-latest', name: 'Gemini Flash, latest (Google Search on newer models needs billing switched on)' },
];

/** Guess the country from the browser's time zone, so a first visit from anywhere starts sensibly. */
function localDefaults(): Pick<AppConfig, 'country' | 'timezone'> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Johannesburg';
  const region = (navigator.language.split('-')[1] ?? '').toUpperCase();
  const country = timezone === 'Africa/Johannesburg' ? 'ZA' : /^[A-Z]{2}$/.test(region) ? region : 'ZA';
  return { country, timezone };
}

const SETTINGS = 'sf:settings';
const KEY = 'sf:geminiKey';
let cache: AppConfig | null = null;

export function loadConfig(): AppConfig {
  if (cache) return cache;
  let saved: Partial<AppConfig> = {};
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS) ?? '{}');
  } catch {
    /* first visit */
  }
  delete saved.geminiKey;
  cache = { model: 'gemini-flash-latest', searchModel: 'gemini-2.5-flash-lite', webSearch: true, ...localDefaults(), ...saved };
  const key = localStorage.getItem(KEY);
  if (key) cache.geminiKey = key;
  return cache;
}

export function saveConfig(patch: Omit<Partial<AppConfig>, 'geminiKey'> & { geminiKey?: string | null }): AppConfig {
  const next: AppConfig = { ...loadConfig(), ...patch } as AppConfig;
  if (patch.geminiKey === null || patch.geminiKey === '') {
    delete next.geminiKey;
    localStorage.removeItem(KEY);
  } else if (typeof patch.geminiKey === 'string') {
    next.geminiKey = patch.geminiKey.trim();
    localStorage.setItem(KEY, next.geminiKey);
  }
  const { geminiKey: _key, ...rest } = next;
  localStorage.setItem(SETTINGS, JSON.stringify(rest));
  cache = next;
  return next;
}

/** The key in use (pasted in Settings in this browser). */
export function geminiKey(): { key?: string; source: 'settings' | 'none' } {
  const c = loadConfig();
  return c.geminiKey ? { key: c.geminiKey, source: 'settings' } : { source: 'none' };
}

/** Settings for the screens (the key itself only as its last four characters). */
export function publicConfig() {
  const c = loadConfig();
  const k = geminiKey();
  return {
    model: c.model,
    searchModel: c.searchModel,
    webSearch: c.webSearch,
    country: c.country,
    city: c.city,
    timezone: c.timezone,
    keySource: k.source,
    keyHint: c.geminiKey ? `…${c.geminiKey.slice(-4)}` : undefined,
    models: MODEL_CHOICES,
    searchModels: SEARCH_MODEL_CHOICES,
  };
}

// Another tab changed the settings: read them again.
window.addEventListener('storage', (e) => {
  if (e.key === SETTINGS || e.key === KEY) cache = null;
});
