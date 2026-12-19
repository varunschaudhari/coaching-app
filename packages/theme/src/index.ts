/**
 * Brand tokens shared by the web admin and the three mobile apps.
 * The client's name, logo and colours come from the branding settings at runtime;
 * these defaults give a clean, modern blue look until then.
 */
export interface Brand {
  appName: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string;
}

export const DEFAULT_BRAND: Brand = {
  appName: 'Coaching',
  shortName: 'C',
  primaryColor: '#2563eb',
  accentColor: '#f59e0b',
  logoUrl: '',
};

export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type Shade = (typeof SHADES)[number];
export type Palette = Record<Shade, string>;

/** Target lightness for each shade; 600 is close to a typical brand colour. */
const LIGHTNESS: Record<Shade, number> = {
  50: 97,
  100: 94,
  200: 88,
  300: 79,
  400: 67,
  500: 56,
  600: 47,
  700: 39,
  800: 32,
  900: 26,
  950: 17,
};

export function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Not a hex colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

export function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

/** Builds an 11-step palette around a brand colour, Tailwind style. */
export function buildPalette(hex: string): Palette {
  const [h, s] = hexToHsl(hex);
  const out = {} as Palette;
  for (const shade of SHADES) {
    // Very light and very dark ends look better slightly desaturated.
    const sat = shade <= 100 ? Math.min(s, 90) : shade >= 900 ? s * 0.85 : s;
    out[shade] = hslToHex(h, sat, LIGHTNESS[shade]);
  }
  return out;
}

/** Black or white, whichever reads better on the colour. */
export function readableOn(hex: string): '#ffffff' | '#0f172a' {
  const n = parseInt(hex.replace('#', ''), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#0f172a' : '#ffffff';
}

/** Neutral greys used by every surface, matching Tailwind's slate. */
export const NEUTRAL = {
  50: '#f8fafc',
  100: '#f1f5f9',
  200: '#e2e8f0',
  300: '#cbd5e1',
  400: '#94a3b8',
  500: '#64748b',
  600: '#475569',
  700: '#334155',
  800: '#1e293b',
  900: '#0f172a',
  950: '#020617',
} as const;

export const STATUS_COLORS = {
  success: '#059669',
  warning: '#d97706',
  danger: '#dc2626',
  info: '#2563eb',
} as const;

export const RADIUS = { sm: 8, md: 12, lg: 16, xl: 24, full: 999 } as const;
export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** The page background: a very light, slightly cool grey so white cards stand out. */
export const CANVAS = '#f5f7fb';

/**
 * Soft colour tiles behind icons, one hue per area of the app (fees, academics and so on),
 * so people find things by colour as well as by name. Each pairs a light background with a
 * strong foreground that passes WCAG AA contrast on it, and a solid colour for filled tiles.
 */
export const TILE_TONES = {
  blue: { bg: '#e8f0fe', fg: '#1d4ed8', solid: '#2563eb' },
  violet: { bg: '#f1ecfe', fg: '#6d28d9', solid: '#7c3aed' },
  green: { bg: '#e6f6ee', fg: '#047857', solid: '#10b981' },
  amber: { bg: '#fff4e0', fg: '#b45309', solid: '#f59e0b' },
  rose: { bg: '#ffe9ee', fg: '#be123c', solid: '#f43f5e' },
  sky: { bg: '#e3f5fd', fg: '#0369a1', solid: '#0ea5e9' },
  teal: { bg: '#e0f6f3', fg: '#0f766e', solid: '#14b8a6' },
  orange: { bg: '#ffeedf', fg: '#c2410c', solid: '#f97316' },
  slate: { bg: '#eef1f6', fg: '#334155', solid: '#64748b' },
} as const;
export type TileTone = keyof typeof TILE_TONES;

/** Typefaces. The web admin loads Plus Jakarta Sans; the apps use the phone's system font. */
export const FONT = {
  sans: "'Plus Jakarta Sans Variable', 'Inter Variable', ui-sans-serif, system-ui, sans-serif",
} as const;

/** Contrast ratio between two hex colours (1 to 21), as WCAG defines it. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
