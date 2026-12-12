import type { QrWindowState } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { Maximize2, QrCode, ScanLine, Smartphone, StopCircle, TriangleAlert } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useSave } from '../lib/hooks';
import { Alert, Badge, Button, Checkbox, Modal, ProgressBar } from './ui';

const clock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
});
const time = (iso: string) => clock.format(new Date(iso));

function QrImage({ text }: { text: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(text, { margin: 1, width: 640, errorCorrectionLevel: 'M' }).then(
      (url) => live && setSrc(url),
    );
    return () => {
      live = false;
    };
  }, [text]);
  return src ? (
    <img src={src} alt="Attendance QR code" className="aspect-square w-full" />
  ) : (
    <div className="aspect-square w-full animate-pulse rounded-xl bg-slate-100" />
  );
}

/**
 * The QR code a teacher shows in class (on a projector or a laptop). It changes every 20
 * seconds, so a photo sent to a friend at home stops working.
 */
export function QrAttendanceModal({
  sessionId,
  title,
  open,
  onClose,
}: {
  sessionId: number;
  title: string;
  open: boolean;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [markAbsent, setMarkAbsent] = useState(true);
  const key = ['attendance', 'qr', sessionId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<QrWindowState>(`/attendance/sessions/${sessionId}/qr`),
    enabled: open,
    refetchInterval: (query) => (query.state.data?.open ? 3000 : false),
  });
  const start = useSave({
    fn: () => api.post<QrWindowState>(`/attendance/sessions/${sessionId}/qr`, {}),
    invalidate: [key],
  });
  const stop = useSave({
    fn: () =>
      api.post<{ markedAbsent: number }>(`/attendance/sessions/${sessionId}/qr/close`, {
        markAbsent,
      }),
    success: (r) =>
      markAbsent
        ? `Scanning closed. ${r.markedAbsent} marked absent and the sheet is saved.`
        : 'Scanning closed.',
    invalidate: [['attendance']],
    onDone: onClose,
  });

  const s = q.data;
  const scanned = s?.scans.length ?? 0;
  const shared = s?.scans.filter((x) => x.sameDeviceAs) ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={title}
      description="Students open the student app, tap Scan class QR and point the camera here. The code changes every 20 seconds."
      footer={
        s?.open ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <Checkbox
              checked={markAbsent}
              onChange={(e) => setMarkAbsent(e.target.checked)}
              label="Mark everyone who didn't scan absent"
            />
            <Button
              variant="danger"
              icon={StopCircle}
              loading={stop.isPending}
              onClick={() => stop.mutate(undefined)}
            >
              Stop scanning
            </Button>
          </div>
        ) : null
      }
    >
      <Alert>
        {q.error ? errorMessage(q.error) : start.error ? errorMessage(start.error) : null}
      </Alert>
      {!s ? (
        <div className="h-80 animate-pulse rounded-xl bg-slate-100" />
      ) : !s.open ? (
        <div className="flex flex-col items-center gap-4 py-10 text-center">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <QrCode className="size-8" />
          </span>
          <div>
            <p className="text-lg font-semibold text-slate-900">
              {s.closedAt ? 'Scanning is closed' : 'Take attendance by QR code'}
            </p>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {s.closedAt
                ? `${scanned} of ${s.rosterCount} students scanned. You can open it again for latecomers.`
                : 'Show a code that students scan with their phones. Anyone who scans after the first 10 minutes is marked late.'}
            </p>
          </div>
          <Button icon={ScanLine} loading={start.isPending} onClick={() => start.mutate(undefined)}>
            {s.closedAt ? 'Open scanning again' : 'Start scanning'}
          </Button>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_280px]">
          <div
            ref={box}
            className="flex flex-col items-center justify-center rounded-2xl bg-white p-4 ring-1 ring-slate-200"
          >
            <div className="w-full max-w-md">
              <QrImage text={s.payload!} />
            </div>
            <p className="mt-3 text-sm text-slate-500">Or type this code in the app</p>
            <p className="font-mono text-4xl font-bold tracking-[0.3em] text-slate-900">
              {s.code!.slice(0, 3)} {s.code!.slice(3)}
            </p>
            <Button
              variant="ghost"
              size="sm"
              icon={Maximize2}
              className="mt-3"
              onClick={() => void box.current?.requestFullscreen?.()}
            >
              Full screen
            </Button>
          </div>
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-sm font-medium text-slate-700">Scanned</span>
                <span className="text-sm tabular-nums text-slate-500">
                  {scanned} of {s.rosterCount}
                </span>
              </div>
              <ProgressBar
                value={s.rosterCount ? (scanned / s.rosterCount) * 100 : 0}
                tone="success"
              />
              {s.closesAt ? (
                <p className="mt-1.5 text-xs text-slate-500">
                  Closes by itself at {time(s.closesAt)}
                </p>
              ) : null}
            </div>
            {shared.length ? (
              <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                <TriangleAlert className="size-4 shrink-0" />
                <span>
                  {shared.length} scans came from a phone another student also used. Check them in
                  class.
                </span>
              </div>
            ) : null}
            <ul className="max-h-80 space-y-1 overflow-y-auto">
              {s.scans
                .slice()
                .reverse()
                .map((x) => (
                  <li
                    key={x.studentId}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">
                        {x.name}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-slate-500">
                        {time(x.scannedAt)}
                        {x.sameDeviceAs ? (
                          <>
                            <Smartphone className="size-3 text-amber-600" /> same phone as{' '}
                            {x.sameDeviceAs}
                          </>
                        ) : null}
                      </span>
                    </span>
                    <Badge tone={x.status === 'late' ? 'warning' : 'success'} dot>
                      {x.status === 'late' ? 'Late' : 'Present'}
                    </Badge>
                  </li>
                ))}
              {!scanned ? (
                <li className="py-6 text-center text-sm text-slate-500">Waiting for scans…</li>
              ) : null}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}
