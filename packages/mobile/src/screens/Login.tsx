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
import { errorMessage, useApi } from '../api';
import type { AppRole } from '../logic';
import { useSession } from '../session';
import { ink, radius, space, useTheme } from '../theme';
import { Button, Field, Notice, T } from '../ui';

const COPY: Record<AppRole, { who: string; hello: string }> = {
  student: { who: 'Student', hello: 'Classes, tests, homework and results in one place.' },
  parent: { who: 'Parent', hello: "Your child's attendance, results and fees, as they happen." },
  teacher: { who: 'Teacher', hello: 'Your classes, attendance and homework checking on the go.' },
};

export function LoginScreen({ role }: { role: AppRole }) {
  const api = useApi();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const sendCode = async () => {
    setError(null);
    if (!normalizeIndianMobile(phone)) {
      setError('Enter the 10-digit mobile number the institute has for you.');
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
      setError(`Enter the ${OTP_LENGTH}-digit code from the SMS.`);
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
          {COPY[role].hello}
        </T>
      </View>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.xl }]}>
        <T v="label">{COPY[role].who} sign in</T>
        {wrongApp ? <Notice tone="warn">{wrongApp}</Notice> : null}
        {step === 'phone' ? (
          <>
            <Field
              label="Mobile number"
              placeholder="98765 43210"
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              maxLength={14}
              value={phone}
              onChangeText={setPhone}
              onSubmitEditing={() => void sendCode()}
              error={error}
              hint="We'll send a code by SMS. Use the number you gave at admission."
            />
            <Button label="Send code" onPress={() => void sendCode()} loading={busy} />
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T v="small" style={{ flex: 1 }}>
                Enter the code sent to {phone}.
              </T>
              <Pressable onPress={() => setStep('phone')} hitSlop={8} accessibilityRole="button">
                <T v="small" color={theme.brand[700]} style={{ fontWeight: '600' }}>
                  Change number
                </T>
              </Pressable>
            </View>
            <Field
              ref={codeRef}
              label="Code"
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
                label="Password"
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={() => void verify()}
                error={error}
              />
            ) : null}
            <Button label="Sign in" onPress={() => void verify()} loading={busy} />
            <Button
              label={wait > 0 ? `Send again in ${wait}s` : 'Send the code again'}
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
