import {
  buildPalette,
  CANVAS,
  DEFAULT_BRAND,
  RADIUS,
  readableOn,
  TILE_TONES,
  type Palette,
} from '@coaching/theme';
import type { PublicSettings } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useApi } from './api';

export interface Theme {
  brand: Palette;
  onBrand: string;
  accent: string;
  appName: string;
  shortName: string;
  logoUrl: string;
  institute: { name: string; tagline: string; phone: string };
}

export const ink = {
  900: '#0f172a',
  800: '#1e293b',
  700: '#334155',
  600: '#475569',
  500: '#64748b',
  400: '#94a3b8',
  300: '#cbd5e1',
  200: '#e2e8f0',
  100: '#f1f5f9',
  50: '#f8fafc',
} as const;

export const tones = {
  good: { bg: '#ecfdf5', fg: '#047857', solid: '#10b981' },
  warn: { bg: '#fffbeb', fg: '#b45309', solid: '#f59e0b' },
  bad: { bg: '#fef2f2', fg: '#b91c1c', solid: '#ef4444' },
  info: { bg: '#eff6ff', fg: '#1d4ed8', solid: '#3b82f6' },
  none: { bg: ink[100], fg: ink[600], solid: ink[400] },
} as const;
export type Tone = keyof typeof tones;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;
export const radius = RADIUS;

/** Screen background and the colour tiles behind icons, shared with the web admin. */
export const canvas = CANVAS;
export const tile = TILE_TONES;
export type { TileTone } from '@coaching/theme';

export const shadow = {
  shadowColor: '#0f172a',
  shadowOpacity: 0.07,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
} as const;

function makeTheme(s?: PublicSettings): Theme {
  const b = s?.branding ?? DEFAULT_BRAND;
  return {
    brand: buildPalette(b.primaryColor),
    onBrand: readableOn(b.primaryColor),
    accent: b.accentColor,
    appName: b.appName,
    shortName: b.shortName,
    logoUrl: b.logoUrl,
    institute: {
      name: s?.institute.name ?? b.appName,
      tagline: s?.institute.tagline ?? '',
      phone: s?.institute.phone ?? '',
    },
  };
}

const ThemeContext = createContext<Theme>(makeTheme());

/** The institute's colours and name, from the public settings, so the apps match the brand. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const settings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get<PublicSettings>('/settings/public'),
    staleTime: 60 * 60_000,
  });
  const theme = useMemo(() => makeTheme(settings.data), [settings.data]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
