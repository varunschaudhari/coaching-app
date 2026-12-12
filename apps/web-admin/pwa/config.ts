import type { ManifestOptions, VitePWAOptions } from 'vite-plugin-pwa';

/**
 * Neutral defaults, the same as DEFAULT_BRAND in @coaching/theme (a test keeps them in step).
 * Written out here because vite.config.ts loads this file before any TypeScript package.
 */
export const APP_NAME = 'Coaching';
export const THEME_COLOR = '#4f46e5';

/** Background behind the app while it starts (Tailwind slate-50, the page background). */
export const BACKGROUND_COLOR = '#f8fafc';

/** PNG icons in public/icons, rendered from pwa/icon.svg and pwa/icon-maskable.svg. */
export const ICONS: ManifestOptions['icons'] = [
  { src: '/icons/icon-64.png', sizes: '64x64', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

export const MANIFEST: Partial<ManifestOptions> = {
  id: '/',
  name: `${APP_NAME} Admin`,
  short_name: APP_NAME,
  description: 'Run the institute: admissions, students, fees, attendance, tests and more.',
  lang: 'en',
  dir: 'ltr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: BACKGROUND_COLOR,
  theme_color: THEME_COLOR,
  categories: ['education', 'productivity'],
  icons: ICONS,
  // Long-press the home screen icon to jump straight to these.
  shortcuts: [
    {
      name: 'Students',
      url: '/students',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
    },
    { name: 'Fees', url: '/fees', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    {
      name: 'Attendance',
      url: '/attendance',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
    },
  ],
};

/**
 * Service worker: precaches only the built app shell (HTML, JS, CSS, fonts, icons), so the
 * app opens fast and shows its own screens when the network is down.
 *
 * It caches nothing from the API. The API lives on another origin and its answers carry
 * students' and parents' personal data and the sign-in session, so they always go straight
 * to the network and never land in a cache on a shared front-desk computer.
 */
export const PWA_OPTIONS: Partial<VitePWAOptions> = {
  strategies: 'generateSW',
  // A new version waits until the person agrees to reload (see UpdatePrompt), so nobody
  // loses a half-filled form when we deploy.
  registerType: 'prompt',
  // The app registers the worker itself through virtual:pwa-register/react.
  injectRegister: false,
  manifest: MANIFEST,
  manifestFilename: 'manifest.webmanifest',
  includeAssets: ['favicon.svg', 'icons/apple-touch-icon-180.png', 'icons/favicon-32.png'],
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    // Inter's Cyrillic, Greek and Vietnamese letters are never used here; browsers only
    // fetch those files when a page needs them, so they need not be downloaded up front.
    globIgnores: ['**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*'],
    // Every in-app link opens the cached index.html; React Router takes it from there.
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/\.well-known\//, /\.[a-z0-9]+$/i],
    cleanupOutdatedCaches: true,
    // Keep the old version running in open tabs until the person chooses to update.
    clientsClaim: false,
    skipWaiting: false,
    // Nothing is cached at runtime: API calls, uploads and downloads always use the network.
    runtimeCaching: [],
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
  },
  devOptions: { enabled: false },
};
