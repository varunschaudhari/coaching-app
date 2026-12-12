import { en, type Dictionary, type MessageKey } from './en';
import { hi } from './hi';
import { mr } from './mr';

export { en, type Dictionary, type MessageKey };

export const LOCALES = ['en', 'hi', 'mr'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
};

const DICTIONARIES: Record<Locale, Dictionary> = { en, hi, mr };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

/** Looks up a string in the chosen language, falling back to English, and fills {params}. */
export function translate(locale: Locale, key: MessageKey, params?: Params): string {
  const template = DICTIONARIES[locale][key] ?? en[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function createTranslator(locale: Locale): Translate {
  return (key, params) => translate(locale, key, params);
}

/** Share of English keys that a language has translated, for the settings screen. */
export function coverage(locale: Locale): number {
  const total = Object.keys(en).length;
  const done = Object.keys(DICTIONARIES[locale]).length;
  return Math.round((done / total) * 100);
}

/** Greeting that fits the time of day in India. */
export function greetingKey(now: Date): MessageKey {
  const hour = (now.getUTCHours() + 5 + Math.floor((now.getUTCMinutes() + 30) / 60)) % 24;
  if (hour < 12) return 'greeting.morning';
  if (hour < 17) return 'greeting.afternoon';
  return 'greeting.evening';
}
