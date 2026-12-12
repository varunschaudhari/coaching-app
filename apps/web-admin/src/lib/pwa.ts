import { useSyncExternalStore } from 'react';

/** Chrome's install event (not in the DOM types yet). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/** True when the app runs from the home screen or as an installed desktop app. */
export function isStandalone(
  matchMedia: (query: string) => { matches: boolean },
  navigatorStandalone?: boolean,
): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: window-controls-overlay)').matches ||
    // iOS Safari sets this instead of supporting display-mode.
    navigatorStandalone === true
  );
}

/**
 * iPhone and iPad have no install button: people add the site from Safari's Share menu.
 * iPadOS reports itself as a Mac, so a touch screen gives it away.
 */
export function isIos(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iphone|ipad|ipod/i.test(userAgent)) return true;
  return /macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** Only Safari can add to the home screen on older iOS; other iOS browsers say so in the UA. */
export function isIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  return isIos(userAgent, maxTouchPoints) && !/crios|fxios|edgios|opios/i.test(userAgent);
}

export type InstallMode = 'installed' | 'prompt' | 'ios' | 'none';

/** What the "Install app" button should do on this device, if anything. */
export function installMode(opts: {
  standalone: boolean;
  hasPrompt: boolean;
  userAgent: string;
  maxTouchPoints?: number;
}): InstallMode {
  if (opts.standalone) return 'installed';
  if (opts.hasPrompt) return 'prompt';
  if (isIosSafari(opts.userAgent, opts.maxTouchPoints)) return 'ios';
  return 'none';
}

// The browser fires beforeinstallprompt once, often before React mounts, so it is caught
// here at start-up (listenForInstallPrompt is called from main.tsx) and kept for the button.
let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function listenForInstallPrompt(target: Window = window) {
  target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the mini-infobar
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  target.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): InstallMode {
  return installMode({
    standalone: installed || isStandalone(window.matchMedia, readNavigatorStandalone()),
    hasPrompt: deferred !== null,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
  });
}

function readNavigatorStandalone(): boolean | undefined {
  return (navigator as Navigator & { standalone?: boolean }).standalone;
}

export function useInstallMode(): InstallMode {
  return useSyncExternalStore(subscribe, snapshot, () => 'none');
}

/** Shows the browser's own install dialog. Resolves true when the person installs. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  await event.prompt();
  const { outcome } = await event.userChoice;
  // The event can only be used once; Chrome fires a new one if the person can still install.
  deferred = null;
  emit();
  return outcome === 'accepted';
}

/** Online/offline, kept in step with the browser's events. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
