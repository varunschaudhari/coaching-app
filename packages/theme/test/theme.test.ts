import { describe, expect, it } from 'vitest';
import { buildPalette, hexToHsl, hslToHex, readableOn } from '../src';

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
});
