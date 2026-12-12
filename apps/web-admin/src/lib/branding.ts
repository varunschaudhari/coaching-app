import { buildPalette, DEFAULT_BRAND, SHADES } from '@coaching/theme';
import type { PublicSettings } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from './api';

export const publicSettingsKey = ['settings', 'public'] as const;

const FALLBACK: PublicSettings = {
  institute: { name: 'Coaching Institute', tagline: '', phone: '' },
  branding: DEFAULT_BRAND,
};

/** Institute name and brand colours, applied to the whole app as CSS variables. */
export function useBranding(): PublicSettings {
  const { data } = useQuery({
    queryKey: publicSettingsKey,
    queryFn: () => api.get<PublicSettings>('/settings/public'),
    staleTime: 5 * 60_000,
  });
  const value = data ?? FALLBACK;

  useEffect(() => {
    applyBrandColors(value.branding.primaryColor, value.branding.accentColor);
    document.title = `${value.branding.appName} Admin`;
  }, [value.branding.primaryColor, value.branding.accentColor, value.branding.appName]);

  return value;
}

export function applyBrandColors(primary: string, accent: string) {
  const root = document.documentElement;
  const palette = buildPalette(primary);
  for (const shade of SHADES) root.style.setProperty(`--brand-${shade}`, palette[shade]);
  const accentPalette = buildPalette(accent);
  root.style.setProperty('--accent-500', accentPalette[500]);
  root.style.setProperty('--accent-600', accentPalette[600]);
  // The installed app's title bar and Android's status bar follow the brand colour too.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', primary);
}
