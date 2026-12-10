import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * SignalForge is a static website: everything runs in the browser.
 * - BASE_PATH: the sub-path it is served from (GitHub Pages: /<repository>/).
 * - VITE_GEMINI_BASE: point the AI at a stand-in Gemini server for testing.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = process.env.BASE_PATH || '/';
  const geminiOrigin = env.VITE_GEMINI_BASE ? new URL(env.VITE_GEMINI_BASE).origin : '';

  // The page may only talk to itself and Google Gemini, so a stray script could never send the key elsewhere.
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' data: blob: https://generativelanguage.googleapis.com${geminiOrigin ? ` ${geminiOrigin}` : ''}`,
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  const cspPlugin: Plugin = {
    name: 'signalforge-csp',
    apply: 'build', // the dev server injects inline scripts for live reload
    transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
  };

  return {
    base,
    plugins: [
      react(),
      cspPlugin,
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'SignalForge - AV design & documentation',
          short_name: 'SignalForge',
          description: 'Free, open-source, AI-assisted design and documentation for AV, lighting and IT systems, built first for church tech teams.',
          theme_color: '#0f172a',
          background_color: '#0b1220',
          display: 'standalone',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Cache the whole app so it opens without internet (the AI features still need a connection).
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          navigateFallback: 'index.html',
        },
      }),
    ],
    server: { port: 5178, strictPort: true },
    preview: { port: 5178, strictPort: true },
    build: { chunkSizeWarningLimit: 5000, sourcemap: false },
  };
});
