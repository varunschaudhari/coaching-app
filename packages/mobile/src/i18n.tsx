import {
  createTranslator,
  greetingKey,
  isLocale,
  type Locale,
  type MessageKey,
  type Translate,
} from '@coaching/i18n';
import type { UserPreferences } from '@coaching/types';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { MobileApi } from './api';

const KEY = 'coaching.locale';

interface I18nValue {
  locale: Locale;
  /** False until the saved choice has been read, and while nobody has picked one. */
  chosen: boolean;
  setLocale: (locale: Locale) => void;
  t: Translate;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ locale: Locale; chosen: boolean }>({
    locale: 'en',
    chosen: false,
  });
  useEffect(() => {
    void SecureStore.getItemAsync(KEY)
      .then((saved) => {
        if (isLocale(saved)) setState({ locale: saved, chosen: true });
      })
      .catch(() => undefined);
  }, []);
  const value = useMemo<I18nValue>(
    () => ({
      ...state,
      setLocale: (locale) => {
        setState({ locale, chosen: true });
        void SecureStore.setItemAsync(KEY, locale).catch(() => undefined);
      },
      t: createTranslator(state.locale),
    }),
    [state],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n needs the I18nProvider');
  return ctx;
}

export function useT(): Translate {
  return useI18n().t;
}

/**
 * Keeps the server in step with the app's language, so push messages come in it too. A
 * language picked on this phone wins; with none picked, the one saved on the account is used.
 */
export function useSyncLocale(api: MobileApi) {
  const { locale, chosen, setLocale } = useI18n();
  const pulled = useRef(false);
  useEffect(() => {
    if (chosen) {
      void api.put('/me/preferences', { locale }).catch(() => undefined);
      return;
    }
    if (pulled.current) return;
    pulled.current = true;
    void api
      .get<UserPreferences>('/me/preferences')
      .then((p) => {
        if (p.locale !== 'en' && isLocale(p.locale)) setLocale(p.locale);
      })
      .catch(() => undefined);
  }, [api, locale, chosen, setLocale]);
}

/** "1 lecture" or "3 lectures", from a pair of keys. */
export function plural(t: Translate, count: number, one: MessageKey, many: MessageKey): string {
  return t(count === 1 ? one : many, { count });
}

const HELLO: Record<string, MessageKey> = {
  'greeting.morning': 'mobile.hello.morning',
  'greeting.afternoon': 'mobile.hello.afternoon',
  'greeting.evening': 'mobile.hello.evening',
};

/** "Good morning" without a name, for headers that put the name on its own line. */
export function helloKey(now: Date): MessageKey {
  return HELLO[greetingKey(now)] ?? 'mobile.hello.morning';
}
