import { describe, expect, it } from 'vitest';
import {
  buildPalette,
  contrastRatio,
  DEFAULT_BRAND,
  hexToHsl,
  hslToHex,
  readableOn,
  TILE_TONES,
} from '../src';

describe('theme', () => {
  it('round-trips colours through HSL', () => {
    const [h, s, l] = hexToHsl('#4f46e5');
    expect(hslToHex(h, s, l)).toBe('#4f46e5');
  });

  it('builds a palette from light to dark', () => {
    const p = buildPalette('#0d9488');
    const lightness = Object.values(p).map((c) => hexToHsl(c)[2]);
    expect(lightness).toEqual([...lightness].sort((a, b) => b - a));
    expect(Object.keys(p)).toHaveLength(11);
  });

  it('picks readable text colours', () => {
    expect(readableOn('#ffffff')).toBe('#0f172a');
    expect(readableOn('#4f46e5')).toBe('#ffffff');
  });

  it('keeps icon tile colours readable', () => {
    for (const [name, tone] of Object.entries(TILE_TONES)) {
      expect(contrastRatio(tone.fg, tone.bg), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('puts white text on the default brand colour with enough contrast', () => {
    const p = buildPalette(DEFAULT_BRAND.primaryColor);
    expect(readableOn(DEFAULT_BRAND.primaryColor)).toBe('#ffffff');
    expect(contrastRatio('#ffffff', p[600])).toBeGreaterThanOrEqual(4.5);
  });
});
