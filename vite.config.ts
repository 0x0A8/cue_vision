import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig, type PluginOption } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const plugins: PluginOption[] = [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'icon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Cue Vision',
        short_name: 'Cue Vision',
        description:
          'Pool table tracker: ball tracking, 8-ball scoring, shot recommendations and stats. All data stays on your device.',
        display: 'standalone',
        orientation: 'landscape',
        background_color: '#07090c',
        theme_color: '#07090c',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell, fonts and the 13 MB single-file OpenCV build all precached for offline play.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest,wasm}'],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/vendor\//, /\.[a-z0-9]+$/i],
        cleanupOutdatedCaches: true,
      },
    }),
  ];
  // Local HTTPS fallback for phone testing on the LAN: `npm run dev:https`.
  if (mode === 'https') plugins.push(basicSsl());

  return {
    plugins,
    worker: { format: 'iife' },
    build: { target: ['es2022', 'safari16'], sourcemap: true },
    server: { host: mode === 'https' },
  };
});
