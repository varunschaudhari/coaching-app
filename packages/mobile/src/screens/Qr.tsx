import type { QrScanResult, QrWindowState } from '@coaching/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as SecureStore from 'expo-secure-store';
import QRCode from 'qrcode';
import { useMemo, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { errorMessage, useApi } from '../api';
import { useGet, useWrite } from '../hooks';
import { formatDate, formatTime } from '../logic';
import { useNav } from '../nav';
import { ink, space, useTheme } from '../theme';
import {
  Badge,
  Button,
  Card,
  Divider,
  ErrorNote,
  Field,
  IconTile,
  ListItem,
  Notice,
  Progress,
  Screen,
  Section,
  Skeleton,
  T,
} from '../ui';

const clock = (iso: string) =>
  new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(11, 16);

/** A QR code drawn with plain views, one run of dark squares at a time. */
export function QrMatrix({ text, size }: { text: string; size: number }) {
  const rows = useMemo(() => {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const out: Array<Array<{ dark: boolean; len: number }>> = [];
    for (let y = 0; y < n; y++) {
      const runs: Array<{ dark: boolean; len: number }> = [];
      for (let x = 0; x < n; x++) {
        const dark = !!qr.modules.get(y, x);
        const last = runs.at(-1);
        if (last && last.dark === dark) last.len++;
        else runs.push({ dark, len: 1 });
      }
      out.push(runs);
    }
    return { n, out };
  }, [text]);
  const quiet = 2;
  const cell = Math.floor(size / (rows.n + quiet * 2));
  return (
    <View
      accessibilityLabel="Attendance QR code"
      style={{ backgroundColor: '#fff', padding: cell * quiet, alignSelf: 'center' }}
    >
      {rows.out.map((runs, y) => (
        <View key={y} style={{ flexDirection: 'row', height: cell }}>
          {runs.map((r, i) => (
            <View
              key={i}
              style={{ width: cell * r.len, backgroundColor: r.dark ? '#000' : '#fff' }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The teacher holds this up in class; students scan it from the student app. */
export function TeacherQrScreen({ sessionId, title }: { sessionId: number; title: string }) {
  const api = useApi();
  const nav = useNav();
  const path = `/attendance/sessions/${sessionId}/qr`;
  const q = useGet<QrWindowState>(path, { refetchInterval: 3000 });
  const start = useWrite(() => api.post<QrWindowState>(path, {}), { invalidate: [[path]] });
  const stop = useWrite(
    (markAbsent: boolean) => api.post<{ markedAbsent: number }>(`${path}/close`, { markAbsent }),
    {
      invalidate: [[path], [`/attendance/sessions/${sessionId}`]],
      onDone: (r) => {
        Alert.alert(
          'Scanning closed',
          r.markedAbsent
            ? `${r.markedAbsent} marked absent. Their parents are told by SMS or WhatsApp.`
            : 'The attendance sheet keeps everyone who scanned.',
        );
        nav.pop();
      },
    },
  );
  const s = q.data;
  const scanned = s?.scans.length ?? 0;

  const confirmStop = () =>
    Alert.alert('Stop scanning?', 'Students who did not scan can be marked absent now.', [
      { text: 'Keep scanning', style: 'cancel' },
      { text: 'Stop only', onPress: () => stop.mutate(false) },
      { text: 'Stop and mark absent', style: 'destructive', onPress: () => stop.mutate(true) },
    ]);

  return (
    <Screen
      title="QR attendance"
      subtitle={title}
      footer={
        s?.open ? (
          <Button
            label="Stop scanning"
            icon="stop-circle-outline"
            variant="danger"
            loading={stop.isPending}
            onPress={confirmStop}
          />
        ) : undefined
      }
    >
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !s ? (
        <Skeleton height={320} />
      ) : !s.open ? (
        <Card>
          <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
            <IconTile name="qr-code-outline" tone="brand" size={56} />
            <T v="heading" style={{ textAlign: 'center' }}>
              {s.closedAt ? 'Scanning is closed' : 'Take attendance by QR code'}
            </T>
            <T v="small" color={ink[500]} style={{ textAlign: 'center' }}>
              {s.closedAt
                ? `${scanned} of ${s.rosterCount} students scanned. Open it again for latecomers.`
                : 'Hold up your phone and students scan the code from the student app. It changes every 20 seconds.'}
            </T>
            <Button
              label={s.closedAt ? 'Open again' : 'Start scanning'}
              icon="scan-outline"
              loading={start.isPending}
              onPress={() => start.mutate(undefined)}
            />
          </View>
        </Card>
      ) : (
        <>
          <Card>
            <QrMatrix text={s.payload!} size={280} />
            <T v="caption" color={ink[500]} style={{ textAlign: 'center', marginTop: space.md }}>
              Or type this code in the app
            </T>
            <T v="display" style={{ textAlign: 'center', letterSpacing: 6 }}>
              {`${s.code!.slice(0, 3)} ${s.code!.slice(3)}`}
            </T>
          </Card>
          <Section title={`Scanned ${scanned} of ${s.rosterCount}`}>
            <Progress value={s.rosterCount ? (scanned / s.rosterCount) * 100 : 0} />
            {s.scans.some((x) => x.sameDeviceAs) ? (
              <View style={{ marginTop: space.md }}>
                <Notice tone="warn" icon="phone-portrait-outline">
                  Some students scanned from the same phone. Check them in class.
                </Notice>
              </View>
            ) : null}
            {scanned ? (
              <Card padded={false} style={{ marginTop: space.md }}>
                {s.scans
                  .slice()
                  .reverse()
                  .map((x, i) => (
                    <View key={x.studentId}>
                      {i ? <Divider /> : null}
                      <ListItem
                        title={x.name}
                        subtitle={
                          x.sameDeviceAs
                            ? `${clock(x.scannedAt)} · same phone as ${x.sameDeviceAs}`
                            : clock(x.scannedAt)
                        }
                        right={
                          <Badge
                            label={x.status === 'late' ? 'Late' : 'Present'}
                            tone={x.status === 'late' ? 'warn' : 'good'}
                          />
                        }
                      />
                    </View>
                  ))}
              </Card>
            ) : (
              <T v="small" color={ink[500]} style={{ marginTop: space.md }}>
                Waiting for scans…
              </T>
            )}
          </Section>
        </>
      )}
    </Screen>
  );
}

const DEVICE_KEY = 'coaching.device-id';

async function deviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(DEVICE_KEY).catch(() => null);
  if (saved) return saved;
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  await SecureStore.setItemAsync(DEVICE_KEY, id).catch(() => undefined);
  return id;
}

/** A student scans the code the teacher shows, or types its six digits. */
export function ScanQrScreen() {
  const api = useApi();
  const theme = useTheme();
  const qc = useQueryClient();
  const [permission, requestPermission] = useCameraPermissions();
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<QrScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const send = useMutation({
    mutationFn: async (text: string) =>
      api.post<QrScanResult>('/me/qr-attendance', { text, deviceId: await deviceId() }),
    onSuccess: (r) => {
      setResult(r);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['/me/attendance'] });
    },
    onError: (e) => setError(errorMessage(e)),
    onSettled: () => {
      // Wait a moment before reading the next code, so one scan isn't sent five times.
      setTimeout(() => {
        busy.current = false;
      }, 1500);
    },
  });

  const submit = (text: string) => {
    if (busy.current || result) return;
    busy.current = true;
    send.mutate(text);
  };

  if (result)
    return (
      <Screen title="Attendance">
        <Card>
          <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
            <IconTile
              name={result.status === 'late' ? 'time-outline' : 'checkmark-circle'}
              tone={result.status === 'late' ? 'warn' : 'good'}
              size={64}
            />
            <T v="title" style={{ textAlign: 'center' }}>
              {result.already
                ? 'Already marked'
                : result.status === 'late'
                  ? 'Marked late'
                  : "You're marked present"}
            </T>
            <T v="body" color={ink[600]} style={{ textAlign: 'center' }}>
              {`${result.subjectName} · ${result.batchName}`}
            </T>
            <T v="small" color={ink[500]} style={{ textAlign: 'center' }}>
              {`${formatDate(result.date)}, class at ${formatTime(result.startTime)}. Scanned at ${clock(result.scannedAt)}.`}
            </T>
          </View>
        </Card>
      </Screen>
    );

  return (
    <Screen title="Scan class QR" subtitle="Point the camera at the code your teacher shows">
      {error ? (
        <View style={{ marginBottom: space.md }}>
          <Notice tone="bad" icon="alert-circle">
            {error}
          </Notice>
        </View>
      ) : null}
      {!permission ? (
        <Skeleton height={300} />
      ) : !permission.granted ? (
        <Card>
          <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
            <IconTile name="camera-outline" tone="brand" size={56} />
            <T v="heading" style={{ textAlign: 'center' }}>
              Allow the camera to scan
            </T>
            <T v="small" color={ink[500]} style={{ textAlign: 'center' }}>
              The camera is used only to read the code. You can also type the six digits below.
            </T>
            {permission.canAskAgain ? (
              <Button label="Allow camera" icon="camera" onPress={() => void requestPermission()} />
            ) : (
              <T v="small" color={ink[500]} style={{ textAlign: 'center' }}>
                Turn on the camera for this app in your phone's settings.
              </T>
            )}
          </View>
        </Card>
      ) : (
        <View
          style={{
            borderRadius: 20,
            overflow: 'hidden',
            aspectRatio: 1,
            backgroundColor: '#000',
          }}
        >
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={send.isPending ? undefined : (r) => submit(r.data)}
          />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: '18%',
              left: '18%',
              right: '18%',
              bottom: '18%',
              borderWidth: 3,
              borderRadius: 16,
              borderColor: theme.brand[400],
            }}
          />
        </View>
      )}

      <Section title="Or type the code">
        <Card>
          <Field
            placeholder="6-digit code"
            keyboardType="number-pad"
            maxLength={7}
            value={typed}
            onChangeText={setTyped}
          />
          <View style={{ marginTop: space.md }}>
            <Button
              label="Mark me present"
              icon="checkmark"
              loading={send.isPending}
              disabled={typed.replace(/\s/g, '').length !== 6}
              onPress={() => submit(typed)}
            />
          </View>
        </Card>
      </Section>
    </Screen>
  );
}
