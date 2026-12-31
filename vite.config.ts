import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/audio\//, /^\/mandarin\//, /^\/hanzi-data\//, /^\/illustrations\//, /^\/covers\//, /^\/privacy(\/|$|\.html)/, /^\/terms(\/|$|\.html)/],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/mandarin\/\d+\.mp3$/,
            handler: 'CacheFirst',
            options: { cacheName: 'mandarin-v1', rangeRequests: true, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: /\/api\/tts\?/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tts-audio-cache-v3',
              rangeRequests: true,
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [200], headers: { 'x-tts-cacheable': '1' } },
            },
          },
          {
            urlPattern: /\/illustrations\/.*\.(?:webp|png|jpg|jpeg)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'illustrations-cache-v1',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/covers\/.*\.(?:webp|png|jpg|jpeg)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'covers-cache-v1',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/hanzi-data\/u[0-9a-f]+\.json$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hanzi-stroke-cache-v1',
              expiration: {
                maxEntries: 2500,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/audio\/.*\.(?:mp3|json)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'local-audio-cache-v1',
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/[^/]+\.public\.blob\.vercel-storage\.com\/.*\.(?:mp3|json)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cdn-audio-cache-v1',
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-hanzi', test: /hanzi-writer/ },
            { name: 'vendor-pinyin', test: /pinyin-pro/ },
            { name: 'vendor-supabase', test: /@supabase/ },
            { name: 'vendor-storage', test: /(dexie|ts-fsrs)/ },
            { name: 'data-quizbank', test: /src[\\/]data[\\/]quizBank\.ts/ },
            { name: 'data-reviews', test: /src[\\/]data[\\/]book5Reviews\.ts/ },
          ],
        },
      },
    },
  },
});
