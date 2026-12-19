import { normalizeIndianMobile } from '@coaching/types';
import { useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LOCALE_LABELS, LOCALES } from '@coaching/i18n';
import { errorMessage, useApi } from '../api';
import { useI18n } from '../i18n';
import type { AppRole } from '../logic';
import { useSession, useUser } from '../session';
import { ink, radius, space, useTheme } from '../theme';
import { Button, Chip, Field, Notice, T } from '../ui';

/** The coloured top half shared by the sign-in and new-password screens. */
function Hero({ subtitle }: { subtitle: string }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.hero, { backgroundColor: theme.brand[600], paddingTop: insets.top + 40 }]}>
      <View style={[styles.blob, { backgroundColor: theme.brand[400], top: -70, right: -50 }]} />
      <View
        style={[
          styles.blob,
          { backgroundColor: theme.brand[800], width: 160, height: 160, top: 120, left: -60 },
        ]}
      />
      <View style={[styles.logo, { backgroundColor: theme.onBrand }]}>
        <T v="title" color={theme.brand[600]}>
          {theme.shortName}
        </T>
      </View>
      <T v="display" color={theme.onBrand} style={{ marginTop: space.lg }}>
        {theme.institute.name}
      </T>
      <T v="body" color={theme.onBrand} style={{ opacity: 0.85, marginTop: 4 }}>
        {subtitle}
      </T>
    </View>
  );
}

function Sheet({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#fff' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      <View style={{ height: insets.bottom }} />
    </KeyboardAvoidingView>
  );
}

/**
 * Mobile number and password. Accounts are made by the institute, so there is no sign-up and
 * no SMS code; a forgotten password is reset by the office.
 */
export function LoginScreen({ role }: { role: AppRole }) {
  const api = useApi();
  const { t, locale, setLocale } = useI18n();
  const { signIn, wrongApp } = useSession();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const submit = async () => {
    setError(null);
    setPhoneError(null);
    if (!normalizeIndianMobile(phone)) {
      setPhoneError(t('mobile.login.badPhone'));
      return;
    }
    if (!password) {
      setError(t('mobile.login.badPassword'));
      return;
    }
    setBusy(true);
    try {
      const res = await api.auth.login({ phone, password });
      await signIn(res.token);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet>
      <Hero subtitle={t(`mobile.login.hello.${role}`)} />
      <View style={styles.sheet}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <T v="label" style={{ flex: 1 }}>
            {t(`mobile.login.title.${role}`)}
          </T>
          {LOCALES.map((l) => (
            <Chip
              key={l}
              label={LOCALE_LABELS[l]}
              active={l === locale}
              onPress={() => setLocale(l)}
            />
          ))}
        </View>
        {wrongApp ? <Notice tone="warn">{wrongApp}</Notice> : null}
        <Field
          label={t('mobile.login.mobile')}
          placeholder="98765 43210"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="username"
          maxLength={14}
          value={phone}
          onChangeText={setPhone}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={phoneError}
          hint={t('mobile.login.phoneHint')}
        />
        <Field
          ref={passwordRef}
          label={t('mobile.login.password')}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          value={password}
          onChangeText={setPassword}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          error={error}
        />
        <Button label={t('mobile.login.signIn')} onPress={() => void submit()} loading={busy} />
        <T v="caption" style={{ textAlign: 'center' }}>
          {t('mobile.login.forgot')}
        </T>
      </View>
    </Sheet>
  );
}

/** Shown after signing in with a one-time password, until the person picks their own. */
export function ChangePasswordScreen() {
  const api = useApi();
  const { t } = useI18n();
  const user = useUser();
  const { passwordChanged, signOut } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nextRef = useRef<TextInputInstance>(null);
  const againRef = useRef<TextInputInstance>(null);

  const save = async () => {
    setError(null);
    if (next !== again) {
      setError(t('mobile.password.mismatch'));
      return;
    }
    setBusy(true);
    try {
      passwordChanged(
        await api.auth.changePassword({ currentPassword: current, newPassword: next }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet>
      <Hero subtitle={t('mobile.password.subtitle')} />
      <View style={styles.sheet}>
        <T v="label">{t('mobile.password.title')}</T>
        <T v="small">{user.name}</T>
        <Field
          label={t('mobile.login.password')}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          value={current}
          onChangeText={setCurrent}
          returnKeyType="next"
          onSubmitEditing={() => nextRef.current?.focus()}
        />
        <Field
          ref={nextRef}
          label={t('mobile.password.new')}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          value={next}
          onChangeText={setNext}
          returnKeyType="next"
          onSubmitEditing={() => againRef.current?.focus()}
          hint={t('mobile.password.hint')}
        />
        <Field
          ref={againRef}
          label={t('mobile.password.confirm')}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          value={again}
          onChangeText={setAgain}
          returnKeyType="go"
          onSubmitEditing={() => void save()}
          error={error}
        />
        <Button
          label={t('mobile.password.save')}
          onPress={() => void save()}
          loading={busy}
          disabled={!current || !next || !again}
        />
        <Button label={t('action.signOut')} variant="ghost" onPress={() => void signOut()} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: space.xxl, paddingBottom: 64, overflow: 'hidden' },
  blob: { position: 'absolute', width: 220, height: 220, borderRadius: 999, opacity: 0.45 },
  logo: {
    width: 60,
    height: 60,
    borderRadius: radius.lg + 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0f172a',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  sheet: {
    flex: 1,
    marginTop: -28,
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: space.xxl,
    paddingBottom: space.xl,
    gap: space.lg,
    borderColor: ink[100],
  },
});
