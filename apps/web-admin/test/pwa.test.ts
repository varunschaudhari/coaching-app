import { DEFAULT_BRAND } from '@coaching/theme';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_NAME, ICONS, MANIFEST, PWA_OPTIONS, THEME_COLOR } from '../pwa/config';
import { installMode, isIos, isIosSafari, isStandalone } from '../src/lib/pwa';

const root = join(import.meta.dirname, '..');
const publicDir = join(root, 'public');

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string): [number, number] {
  const buf = readFileSync(path);
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36',
};

describe('install helpers', () => {
  it('recognises iPhone and iPad, including iPads that report a Mac', () => {
    expect(isIos(UA.iphoneSafari)).toBe(true);
    expect(isIos(UA.ipad, 5)).toBe(true);
    expect(isIos(UA.ipad, 0)).toBe(false); // a real Mac
    expect(isIos(UA.android)).toBe(false);
  });

  it('only offers the Share-menu help in Safari on iOS', () => {
    expect(isIosSafari(UA.iphoneSafari)).toBe(true);
    expect(isIosSafari(UA.iphoneChrome)).toBe(false);
  });

  it('knows when it already runs as an installed app', () => {
    const media = (standalone: boolean) => (q: string) => ({
      matches: standalone && q === '(display-mode: standalone)',
    });
    expect(isStandalone(media(true))).toBe(true);
    expect(isStandalone(media(false))).toBe(false);
    expect(isStandalone(media(false), true)).toBe(true); // iOS home screen
  });

  it('picks what the install button does', () => {
    const base = { standalone: false, hasPrompt: false, userAgent: UA.android };
    expect(installMode({ ...base, standalone: true, hasPrompt: true })).toBe('installed');
    expect(installMode({ ...base, hasPrompt: true })).toBe('prompt');
    expect(installMode({ ...base, userAgent: UA.iphoneSafari })).toBe('ios');
    expect(installMode(base)).toBe('none');
  });
});

describe('web app manifest', () => {
  it('uses the neutral brand defaults', () => {
    expect(APP_NAME).toBe(DEFAULT_BRAND.appName);
    expect(THEME_COLOR).toBe(DEFAULT_BRAND.primaryColor);
    expect(MANIFEST.theme_color).toBe(DEFAULT_BRAND.primaryColor);
    expect(MANIFEST.short_name!.length).toBeLessThanOrEqual(12); // fits under a home screen icon
  });

  it('is installable: standalone, start URL inside scope, 192 and 512 icons', () => {
    expect(MANIFEST.display).toBe('standalone');
    expect(MANIFEST.start_url!.startsWith(MANIFEST.scope!)).toBe(true);
    const sizes = (purpose: string) =>
      ICONS!.filter((i) => i.purpose === purpose).map((i) => i.sizes);
    expect(sizes('any')).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(sizes('maskable')).toEqual(expect.arrayContaining(['192x192', '512x512']));
  });

  it('points at icon files that exist with the stated size', () => {
    const icons = [
      ...ICONS!,
      { src: '/icons/apple-touch-icon-180.png', sizes: '180x180' },
      { src: '/icons/favicon-32.png', sizes: '32x32' },
    ];
    for (const icon of icons) {
      const file = join(publicDir, icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      const [w, h] = icon.sizes!.split('x').map(Number);
      expect(pngSize(file), icon.src).toEqual([w, h]);
    }
    expect(existsSync(join(publicDir, 'favicon.svg'))).toBe(true);
  });

  it('only offers shortcuts to pages the app has', () => {
    const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
    for (const s of MANIFEST.shortcuts!) {
      expect(app, s.url).toContain(`path: '${s.url.slice(1)}'`);
    }
  });
});

describe('service worker', () => {
  it('waits for the person to reload before switching versions', () => {
    expect(PWA_OPTIONS.registerType).toBe('prompt');
    expect(PWA_OPTIONS.workbox?.skipWaiting).toBe(false);
    expect(PWA_OPTIONS.workbox?.clientsClaim).toBe(false);
  });

  it('caches no API answers or anything else at runtime', () => {
    expect(PWA_OPTIONS.workbox?.runtimeCaching ?? []).toEqual([]);
  });

  it('opens every in-app page from the cached shell', () => {
    expect(PWA_OPTIONS.workbox?.navigateFallback).toBe('/index.html');
    const deny = PWA_OPTIONS.workbox?.navigateFallbackDenylist ?? [];
    const denied = (path: string) => deny.some((re) => re.test(path));
    expect(denied('/students/12')).toBe(false);
    expect(denied('/scholarship/neet-2027')).toBe(false);
    expect(denied('/sw.js')).toBe(true);
    expect(denied('/.well-known/assetlinks.json')).toBe(true);
  });
});

describe('cPanel and iOS set-up', () => {
  const htaccess = readFileSync(join(publicDir, '.htaccess'), 'utf8');

  it('never lets browsers keep an old service worker or manifest', () => {
    const immutable = htaccess.indexOf('immutable');
    const noCache = htaccess.search(/FilesMatch "\^\(index\\\.html\|sw\\\.js\|/);
    expect(noCache).toBeGreaterThan(immutable); // the later rule wins in Apache
    expect(htaccess).toContain('manifest\\.webmanifest');
    expect(htaccess).toContain('AddType application/manifest+json .webmanifest');
  });

  it('keeps single-page routing', () => {
    expect(htaccess).toContain('RewriteRule . /index.html [L]');
  });

  it('has the tags iPhone and iPad need for the home screen', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    for (const tag of [
      'name="theme-color"',
      'rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png"',
      'name="apple-mobile-web-app-capable" content="yes"',
      'name="apple-mobile-web-app-title"',
      'name="apple-mobile-web-app-status-bar-style"',
    ]) {
      expect(html).toContain(tag);
    }
  });
});
