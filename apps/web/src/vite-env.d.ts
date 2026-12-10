/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Stand-in Gemini server for testing (see README). */
  readonly VITE_GEMINI_BASE?: string;
  /** Cloud sync: the Supabase project's URL and publishable key (public by design; see docs/CLOUD-SYNC.md). */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
