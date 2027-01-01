import legacy from '@vitejs/plugin-legacy';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import * as esbuild from 'esbuild';
import * as lightningcss from 'lightningcss';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { flattenCssLayers, transformPackagedIndexHtml } from './scripts/tvCompat.mjs';

export default defineConfig(() => {
  const buildTarget = process.env.BUILD_TARGET || 'web';
  const isPackagedTarget = buildTarget === 'android' || buildTarget === 'webos';

  return {
    base: isPackagedTarget ? './' : '/',
    define: {
      'import.meta.env.VITE_BUILD_TARGET': JSON.stringify(buildTarget),
    },
    ...(isPackagedTarget
      ? {
          build: {
            target: 'es2015',
            cssTarget: 'chrome64',
            rolldownOptions: {
              output: {
                inlineDynamicImports: true,
              },
            },
          },
        }
      : {}),
    plugins: [
      legacy({ targets: ['chrome >= 64', 'android >= 7'], renderLegacyChunks: true, modernPolyfills: true }),
      react(),
      tailwindcss(),
      ...(isPackagedTarget
        ? [
            {
              name: 'packaged-pwa-register-stub',
              resolveId(id: string) {
                if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
                return null;
              },
              load(id: string) {
                if (id === '\0virtual:pwa-register') {
                  return 'export function registerSW() { return async () => {}; }';
                }
                return null;
              },
            },
          ]
        : [
            VitePWA({
              registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'android-tv-banner.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'webos/appinfo.json',
          'webos/icon.png',
          'webos/largeIcon.png',
        ],
        manifest: {
          id: '/',
          name: 'شاشتي — تلفزيون وبث عربي',
          short_name: 'شاشتي',
          description:
            'تطبيق تلفزيون وبث عربي يعمل على شاشات Android TV و LG webOS والأجهزة الذكية بواجهة عربية كاملة.',
          lang: 'ar',
          dir: 'rtl',
          theme_color: '#090d11',
          background_color: '#090d11',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['entertainment', 'video'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
              devOptions: {
                enabled: false,
                type: 'module',
              },
            }),
          ]),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }

          if (isPackagedTarget && fs.existsSync(distDir)) {
            const assetsDir = path.join(distDir, 'assets');
            if (fs.existsSync(assetsDir)) {
              for (const entry of fs.readdirSync(assetsDir)) {
                const fullPath = path.join(assetsDir, entry);
                if (entry.endsWith('.js')) {
                  const rawJs = fs.readFileSync(fullPath, 'utf8');
                  const transformed = esbuild.transformSync(rawJs, {
                    target: 'chrome64',
                    format: 'iife',
                    minify: true,
                  });
                  fs.writeFileSync(fullPath, transformed.code, 'utf8');
                } else if (entry.endsWith('.css')) {
                  const rawCss = fs.readFileSync(fullPath);
                  const lowered = lightningcss.transform({
                    filename: entry,
                    code: rawCss,
                    minify: true,
                    targets: { chrome: 64 << 16 },
                  });
                  const flattened = flattenCssLayers(lowered.code.toString());
                  fs.writeFileSync(fullPath, flattened, 'utf8');
                }
              }
            }

            const distHtmlPath = path.join(distDir, 'index.html');
            if (fs.existsSync(distHtmlPath)) {
              const rawHtml = fs.readFileSync(distHtmlPath, 'utf8');
              fs.writeFileSync(distHtmlPath, transformPackagedIndexHtml(rawHtml), 'utf8');
            }
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    build: { target: 'es2015', cssTarget: 'chrome64' },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
