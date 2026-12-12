import { normalizeIndianMobile, OTP_LENGTH } from '@coaching/types';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LOCALE_LABELS, LOCALES } from '@coaching/i18n';
import { errorMessage, useApi } from '../api';
import { useI18n } from '../i18n';
import type { AppRole } from '../logic';
import { useSession } from '../session';
import { ink, radius, space, useTheme } from '../theme';
import { Button, Chip, Field, Notice, T } from '../ui';

export function LoginScreen({ role }: { role: AppRole }) {
  const api = useApi();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { t, locale, setLocale } = useI18n();
  const { signIn, wrongApp } = useSession();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const sendCode = async () => {
    setError(null);
    if (!normalizeIndianMobile(phone)) {
      setError(t('mobile.login.badPhone'));
      return;
    }
    setBusy(true);
    try {
      const res = await api.auth.requestOtp({ phone });
      setWait(res.retryAfterSeconds);
      setStep('code');
      setCode('');
      setTimeout(() => codeRef.current?.focus(), 200);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(null);
    if (code.length !== OTP_LENGTH) {
      setError(t('mobile.login.badCode', { count: OTP_LENGTH }));
      return;
    }
    setBusy(true);
    try {
      const res = await api.auth.verifyOtp({
        phone,
        code,
        password: role === 'teacher' ? password : undefined,
      });
      await signIn(res.token);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#fff' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        style={[styles.hero, { backgroundColor: theme.brand[600], paddingTop: insets.top + 40 }]}
      >
        <View style={[styles.logo, { backgroundColor: theme.onBrand }]}>
          <T v="title" color={theme.brand[600]}>
            {theme.shortName}
          </T>
        </View>
        <T v="display" color={theme.onBrand} style={{ marginTop: space.lg }}>
          {theme.institute.name}
        </T>
        <T v="body" color={theme.onBrand} style={{ opacity: 0.85, marginTop: 4 }}>
          {t(`mobile.login.hello.${role}`)}
        </T>
      </View>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.xl }]}>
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
        {step === 'phone' ? (
          <>
            <Field
              label={t('mobile.login.mobile')}
              placeholder="98765 43210"
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              maxLength={14}
              value={phone}
              onChangeText={setPhone}
              onSubmitEditing={() => void sendCode()}
              error={error}
              hint={t('mobile.login.phoneHint')}
            />
            <Button
              label={t('mobile.login.sendCode')}
              onPress={() => void sendCode()}
              loading={busy}
            />
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T v="small" style={{ flex: 1 }}>
                {t('mobile.login.codeSent', { phone })}
              </T>
              <Pressable onPress={() => setStep('phone')} hitSlop={8} accessibilityRole="button">
                <T v="small" color={theme.brand[700]} style={{ fontWeight: '600' }}>
                  {t('mobile.login.changeNumber')}
                </T>
              </Pressable>
            </View>
            <Field
              ref={codeRef}
              label={t('mobile.login.code')}
              placeholder="••••••"
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              maxLength={OTP_LENGTH}
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, ''))}
              style={{ letterSpacing: 8, fontSize: 22, textAlign: 'center' }}
              error={role === 'teacher' ? null : error}
            />
            {role === 'teacher' ? (
              <Field
                label={t('mobile.login.password')}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={() => void verify()}
                error={error}
              />
            ) : null}
            <Button label={t('mobile.login.signIn')} onPress={() => void verify()} loading={busy} />
            <Button
              label={
                wait > 0 ? t('mobile.login.resendIn', { seconds: wait }) : t('mobile.login.resend')
              }
              variant="ghost"
              disabled={wait > 0 || busy}
              onPress={() => void sendCode()}
            />
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: space.xxl, paddingBottom: 56 },
  logo: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    flex: 1,
    marginTop: -28,
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: space.xxl,
    gap: space.lg,
    borderColor: ink[100],
  },
});
