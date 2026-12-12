# Web admin as an installable app (PWA)

The web admin (`apps/web-admin`) is a Progressive Web App. Staff can install it from the browser and
it then opens in its own window with its own icon, like a phone or desktop app.

## What it does

- **Install:** Chrome, Edge and Android show an **Install app** button in the top bar and on the
  sign-in page. On iPhone and iPad the same button explains Safari's Share → Add to Home Screen.
  The button hides once the app is installed.
- **Fast, offline-friendly start:** a service worker (Workbox, through `vite-plugin-pwa`) keeps
  the built app shell: `index.html`, scripts, styles, fonts and icons. The app opens without the
  network and shows a yellow "You are offline" bar. Lists and saving still need the internet.
- **No personal data in caches:** the service worker caches nothing from the API. API answers
  (students, fees, the session) always come from the network, so nothing private is left behind on
  a shared front-desk computer. A test (`apps/web-admin/test/pwa.test.ts`) fails if anyone adds
  runtime caching.
- **Updates:** after a deploy, open tabs check for the new version (on load and every hour) and
  show "A new version is ready" with a **Reload** button. Nothing switches until the person
  presses it, so a half-filled form is never lost.

## Files

| File                                    | What it is                                                     |
| --------------------------------------- | -------------------------------------------------------------- |
| `apps/web-admin/pwa/config.ts`          | Manifest (name, colours, icons, shortcuts) and Workbox options |
| `apps/web-admin/pwa/icon*.svg`          | Icon sources (normal and maskable)                             |
| `apps/web-admin/public/icons/*.png`     | Icons in every size the manifest and iOS use                   |
| `apps/web-admin/public/.htaccess`       | SPA routing and cache headers for cPanel                       |
| `apps/web-admin/src/lib/pwa.ts`         | Install and online/offline helpers                             |
| `apps/web-admin/src/components/Pwa.tsx` | Install button, update prompt, offline bar                     |

The colours are the neutral defaults (`DEFAULT_BRAND` in `@coaching/theme`). The browser bar follows
the brand colour from Settings at runtime; the home screen icon and splash colour stay neutral
until the icons are replaced with the client's logo.

To redraw the icons, change the SVGs and render the PNGs at the sizes listed in
`pwa/config.ts` (plus `apple-touch-icon-180.png` and `favicon-32.png`), for example with `sharp`
or Inkscape. The maskable icon keeps its artwork inside the middle 80% of the square.

## Deploying on cPanel

Upload all of `deploy/public_html/`, including the hidden `.htaccess`. The `.htaccess` matters:

- `sw.js`, `workbox-*.js`, `manifest.webmanifest` and `index.html` get `Cache-Control: no-cache`, so
  browsers always see a new release. Without it the server's year-long cache rule for `.js` files
  would freeze people on the old version.
- `.webmanifest` is served as `application/manifest+json`.
- Every unknown path still goes to `index.html` for React Router.

The site must be on HTTPS (AutoSSL already covers `coaching.foreverstory.in`); browsers only run
service workers over HTTPS. Turning on **Force HTTPS Redirect** for the domain in cPanel → Domains
sends `http://` visitors there too.

## Checking it

`pnpm --filter @coaching/web-admin build && pnpm --filter @coaching/web-admin preview`, then in
Chrome DevTools → Application: the manifest shows no errors, the service worker is activated, and
with Network set to Offline the app still opens. Lighthouse 12 and later no longer have a PWA
category; Chrome's own installability check (DevTools → Application → Manifest) is the one to use.

## Students and parents

Students and parents use the Expo apps; the web admin turns them away at sign-in (teachers and the
office staff can use it). An Expo web export of the student and parent apps could be published as a
second PWA if they need a browser version.
