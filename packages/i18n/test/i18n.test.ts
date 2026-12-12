import { describe, expect, it } from 'vitest';
import { coverage, en, greetingKey, translate } from '../src';
import { hi } from '../src/hi';
import { mr } from '../src/mr';

describe('i18n', () => {
  it('fills parameters', () => {
    expect(translate('en', 'greeting.evening', { name: 'Asha' })).toBe('Good evening, Asha');
    expect(translate('mr', 'greeting.morning', { name: 'Riya' })).toBe('सुप्रभात, Riya');
  });

  it('falls back to English for missing keys', () => {
    expect(translate('hi', 'nav.audit')).toBe(en['nav.audit']);
  });

  it('only uses keys that exist in English', () => {
    for (const dict of [hi, mr]) {
      for (const key of Object.keys(dict)) expect(en).toHaveProperty(key);
    }
  });

  it('keeps the same placeholders as English', () => {
    for (const dict of [hi, mr]) {
      for (const [key, value] of Object.entries(dict)) {
        const want = (en[key as keyof typeof en].match(/\{\w+\}/g) ?? []).sort();
        expect((value!.match(/\{\w+\}/g) ?? []).sort(), key).toEqual(want);
      }
    }
  });

  it('reports coverage and picks greetings by IST hour', () => {
    expect(coverage('en')).toBe(100);
    expect(coverage('hi')).toBeGreaterThan(50);
    expect(greetingKey(new Date('2026-12-12T03:00:00Z'))).toBe('greeting.morning');
    expect(greetingKey(new Date('2026-12-12T14:00:00Z'))).toBe('greeting.evening');
  });

  it('translates every phone app string into Hindi and Marathi', () => {
    const mobile = Object.keys(en).filter((k) => k.startsWith('mobile.'));
    for (const dict of [hi, mr]) {
      expect(mobile.filter((k) => !(k in dict))).toEqual([]);
    }
  });
});
