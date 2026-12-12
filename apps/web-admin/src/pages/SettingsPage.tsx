import { coverage, LOCALE_LABELS, LOCALES } from '@coaching/i18n';
import { buildPalette, SHADES } from '@coaching/theme';
import type { JobSummary, Settings, SettingsKey } from '@coaching/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Palette,
  Receipt,
  Bell,
  CalendarCheck,
  Server,
  Languages,
  Trophy,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Alert,
  Badge,
  Button,
  Card,
  FormGrid,
  Input,
  PageHeader,
  ProgressBar,
  Skeleton,
  Textarea,
  Toggle,
  cn,
} from '../components/ui';
import { api } from '../lib/api';
import { applyBrandColors, publicSettingsKey } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';

const TABS = [
  { key: 'institute', label: 'Institute', icon: Building2 },
  { key: 'branding', label: 'Branding', icon: Palette },
  { key: 'fees', label: 'Fees & GST', icon: Receipt },
  { key: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { key: 'engagement', label: 'Leaderboards', icon: Trophy },
  { key: 'notifications', label: 'Messages', icon: Bell },
  { key: 'languages', label: 'Languages', icon: Languages },
  { key: 'system', label: 'System', icon: Server },
] as const;
type Tab = (typeof TABS)[number]['key'];

function useSaveSettings<K extends SettingsKey>(key: K) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: Settings[K]) => api.put<Settings[K]>(`/settings/${key}`, value),
    onSuccess: (value) => {
      qc.setQueryData<Settings>(['settings'], (old) => (old ? { ...old, [key]: value } : old));
      void qc.invalidateQueries({ queryKey: publicSettingsKey });
      toast.success('Settings saved');
    },
  });
}

function SettingsForm<K extends SettingsKey>({
  settingsKey,
  initial,
  title,
  description,
  children,
}: {
  settingsKey: K;
  initial: Settings[K];
  title: string;
  description: string;
  children: (value: Settings[K], set: (patch: Partial<Settings[K]>) => void) => ReactNode;
}) {
  const [value, setValue] = useState(initial);
  const save = useSaveSettings(settingsKey);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(value);
  };
  return (
    <form onSubmit={onSubmit}>
      <Card
        title={title}
        description={description}
        actions={
          <Button type="submit" loading={save.isPending}>
            Save changes
          </Button>
        }
      >
        <div className="space-y-5">
          {children(value, (patch) => setValue((v) => ({ ...v, ...patch })))}
          <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
        </div>
      </Card>
    </form>
  );
}

const csvNumbers = (s: string) =>
  s
    .split(',')
    .filter((part) => part.trim() !== '')
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0);

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('institute');
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<Settings>('/settings'),
  });
  const s = settings.data;

  return (
    <div>
      <PageHeader title="Settings" description="Institute details, branding, fees and messages." />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition',
                tab === t.key
                  ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900',
              )}
            >
              <t.icon className="size-4" /> {t.label}
            </button>
          ))}
        </nav>
        <div>
          <Alert>{settings.error ? errorMessage(settings.error) : null}</Alert>
          {!s ? (
            <Card>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="mt-6 h-40" />
            </Card>
          ) : tab === 'institute' ? (
            <SettingsForm
              key="institute"
              settingsKey="institute"
              initial={s.institute}
              title="Institute details"
              description="Shown on receipts, report cards and the apps."
            >
              {(v, set) => (
                <FormGrid>
                  <Input
                    label="Institute name"
                    value={v.name}
                    onChange={(e) => set({ name: e.target.value })}
                    required
                  />
                  <Input
                    label="Legal name (for receipts)"
                    value={v.legalName}
                    onChange={(e) => set({ legalName: e.target.value })}
                  />
                  <Input
                    label="Tagline"
                    value={v.tagline}
                    onChange={(e) => set({ tagline: e.target.value })}
                    className="sm:col-span-2"
                  />
                  <Textarea
                    label="Address"
                    value={v.address}
                    onChange={(e) => set({ address: e.target.value })}
                    className="sm:col-span-2"
                  />
                  <Input
                    label="City"
                    value={v.city}
                    onChange={(e) => set({ city: e.target.value })}
                  />
                  <Input
                    label="Pincode"
                    value={v.pincode}
                    onChange={(e) => set({ pincode: e.target.value })}
                  />
                  <Input
                    label="State"
                    value={v.state}
                    onChange={(e) => set({ state: e.target.value })}
                  />
                  <Input
                    label="GST state code"
                    value={v.stateCode}
                    maxLength={2}
                    hint="27 is Maharashtra"
                    onChange={(e) => set({ stateCode: e.target.value })}
                  />
                  <Input
                    label="Phone"
                    value={v.phone}
                    onChange={(e) => set({ phone: e.target.value })}
                  />
                  <Input
                    label="Email"
                    type="email"
                    value={v.email}
                    onChange={(e) => set({ email: e.target.value })}
                  />
                  <Input
                    label="Website"
                    value={v.website}
                    onChange={(e) => set({ website: e.target.value })}
                  />
                  <Input
                    label="GSTIN"
                    value={v.gstin}
                    maxLength={15}
                    hint="Leave empty if the institute is not registered for GST."
                    onChange={(e) => set({ gstin: e.target.value.toUpperCase() })}
                  />
                  <Input
                    label="PAN"
                    value={v.pan}
                    maxLength={10}
                    onChange={(e) => set({ pan: e.target.value.toUpperCase() })}
                  />
                </FormGrid>
              )}
            </SettingsForm>
          ) : tab === 'branding' ? (
            <SettingsForm
              key="branding"
              settingsKey="branding"
              initial={s.branding}
              title="Branding"
              description="Name, logo and colours for the admin site and the three apps."
            >
              {(v, set) => (
                <div className="space-y-6">
                  <FormGrid>
                    <Input
                      label="App name"
                      value={v.appName}
                      onChange={(e) => set({ appName: e.target.value })}
                      required
                    />
                    <Input
                      label="Short name"
                      hint="1 to 4 letters, shown when there is no logo"
                      maxLength={4}
                      value={v.shortName}
                      onChange={(e) => set({ shortName: e.target.value })}
                      required
                    />
                    <Input
                      label="Logo URL"
                      hint="A square PNG or SVG on https"
                      value={v.logoUrl}
                      onChange={(e) => set({ logoUrl: e.target.value })}
                      className="sm:col-span-2"
                    />
                    <ColorField
                      label="Main colour"
                      value={v.primaryColor}
                      onChange={(c) => set({ primaryColor: c })}
                    />
                    <ColorField
                      label="Accent colour"
                      value={v.accentColor}
                      onChange={(c) => set({ accentColor: c })}
                    />
                  </FormGrid>
                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">Preview</p>
                    <div className="flex overflow-hidden rounded-xl ring-1 ring-slate-200">
                      {SHADES.map((shade) => (
                        <div
                          key={shade}
                          className="h-10 flex-1"
                          style={{ background: buildPalette(v.primaryColor)[shade] }}
                          title={String(shade)}
                        />
                      ))}
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={() => applyBrandColors(v.primaryColor, v.accentColor)}
                    >
                      Try it on this page
                    </Button>
                  </div>
                </div>
              )}
            </SettingsForm>
          ) : tab === 'fees' ? (
            <SettingsForm
              key="fees"
              settingsKey="fees"
              initial={s.fees}
              title="Fees & GST"
              description="Fees are quoted excluding GST; GST is added on top on every receipt."
            >
              {(v, set) => (
                <FormGrid>
                  <Input
                    label="GST rate (%)"
                    type="number"
                    step="0.01"
                    min={0}
                    max={28}
                    value={v.gstRatePercent}
                    onChange={(e) => set({ gstRatePercent: Number(e.target.value) })}
                  />
                  <Input
                    label="SAC code"
                    value={v.sacCode}
                    onChange={(e) => set({ sacCode: e.target.value })}
                    hint="999293 is commercial coaching"
                  />
                  <Input
                    label="Receipt number prefix"
                    value={v.receiptPrefix}
                    onChange={(e) => set({ receiptPrefix: e.target.value.toUpperCase() })}
                    hint="Receipts look like RCPT/2026-27/0001"
                  />
                  <Input
                    label="Front desk discount limit (%)"
                    type="number"
                    min={0}
                    max={100}
                    value={v.discountApprovalPercent}
                    onChange={(e) => set({ discountApprovalPercent: Number(e.target.value) })}
                    hint="Bigger discounts need the owner"
                  />
                  <Input
                    label="Remind days before due"
                    value={v.reminderDaysBefore.join(', ')}
                    onChange={(e) => set({ reminderDaysBefore: csvNumbers(e.target.value) })}
                    hint="Comma separated, 0 is the due date"
                  />
                  <Input
                    label="Overdue reminders (days after)"
                    value={v.overdueReminderDays.join(', ')}
                    onChange={(e) =>
                      set({ overdueReminderDays: csvNumbers(e.target.value).filter((n) => n > 0) })
                    }
                  />
                  <Textarea
                    label="Receipt footer"
                    value={v.receiptFooter}
                    onChange={(e) => set({ receiptFooter: e.target.value })}
                    className="sm:col-span-2"
                  />
                  <div className="sm:col-span-2">
                    <Toggle
                      checked={v.upiEnabled}
                      onChange={(upiEnabled) => set({ upiEnabled })}
                      label="Online payment in the parent app"
                      description="UPI, cards and net banking through Razorpay."
                    />
                  </div>
                </FormGrid>
              )}
            </SettingsForm>
          ) : tab === 'attendance' ? (
            <SettingsForm
              key="attendance"
              settingsKey="attendance"
              initial={s.attendance}
              title="Attendance"
              description="Absent alerts, corrections and the low-attendance warning."
            >
              {(v, set) => (
                <div className="space-y-5">
                  <Toggle
                    checked={v.absentAlerts}
                    onChange={(absentAlerts) => set({ absentAlerts })}
                    label="Tell parents when a student is absent"
                    description="Sent once per class by push and WhatsApp."
                  />
                  <Input
                    label="Low attendance warning below (%)"
                    type="number"
                    min={0}
                    max={100}
                    value={v.lowAttendancePercent}
                    onChange={(e) => set({ lowAttendancePercent: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <Input
                    label="Teachers can correct attendance for (days)"
                    hint="After this, only the owner can change it."
                    type="number"
                    min={0}
                    max={30}
                    value={v.editWindowDays}
                    onChange={(e) => set({ editWindowDays: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <Toggle
                    checked={v.unmarkedReminder}
                    onChange={(unmarkedReminder) => set({ unmarkedReminder })}
                    label="Remind teachers at 7 pm about unmarked classes"
                    description="A push to teachers whose classes today have no attendance yet."
                  />
                  <div className="border-t border-slate-100 pt-5">
                    <p className="text-sm font-semibold text-slate-900">Live classes</p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      For classes held on Zoom, Google Meet or YouTube Live.
                    </p>
                  </div>
                  <Input
                    label="Students can join (minutes before the start)"
                    type="number"
                    min={0}
                    max={60}
                    value={v.liveJoinMinutesBefore}
                    onChange={(e) => set({ liveJoinMinutesBefore: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <Input
                    label="Joining counts as late after (minutes)"
                    hint="Used when attendance is filled from who joined."
                    type="number"
                    min={0}
                    max={120}
                    value={v.liveLateAfterMinutes}
                    onChange={(e) => set({ liveLateAfterMinutes: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <Input
                    label="Remind students (minutes before the start)"
                    hint="A push to the batch with a Join button. 0 turns it off."
                    type="number"
                    min={0}
                    max={120}
                    value={v.liveReminderMinutes}
                    onChange={(e) => set({ liveReminderMinutes: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <div className="border-t border-slate-100 pt-5">
                    <p className="text-sm font-semibold text-slate-900">QR attendance</p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      Teachers show a code that changes every 20 seconds, and students scan it in
                      the student app.
                    </p>
                  </div>
                  <Input
                    label="Scanning counts as late after (minutes)"
                    type="number"
                    min={0}
                    max={120}
                    value={v.qrLateAfterMinutes}
                    onChange={(e) => set({ qrLateAfterMinutes: Number(e.target.value) })}
                    className="max-w-xs"
                  />
                  <Toggle
                    checked={v.qrMarkRestAbsent}
                    onChange={(qrMarkRestAbsent) => set({ qrMarkRestAbsent })}
                    label="When scanning closes by itself, mark the rest absent"
                    description="Their parents get the usual absence message."
                  />
                </div>
              )}
            </SettingsForm>
          ) : tab === 'engagement' ? (
            <SettingsForm
              key="engagement"
              settingsKey="engagement"
              initial={s.engagement}
              title="Leaderboards and badges"
              description="Weekly points for classes, homework, practice and tests."
            >
              {(v, set) => (
                <div className="space-y-5">
                  <Toggle
                    checked={v.leaderboards}
                    onChange={(leaderboards) => set({ leaderboards })}
                    label="Show leaderboards to students and parents"
                    description="They see the top 10 of the batch and their own place. Staff always see the full board."
                  />
                  <Toggle
                    checked={v.crossBatch}
                    onChange={(crossBatch) => set({ crossBatch })}
                    label="Also rank across all batches of a course"
                    description="Useful when one course runs in several batches."
                  />
                  <Toggle
                    checked={v.badgeAlerts}
                    onChange={(badgeAlerts) => set({ badgeAlerts })}
                    label="Tell the family when a badge is earned"
                    description="A push to the student and their parents."
                  />
                  <p className="text-xs text-slate-500">
                    Parents can hide their child's name from classmates in the parent app.
                  </p>
                </div>
              )}
            </SettingsForm>
          ) : tab === 'notifications' ? (
            <SettingsForm
              key="notifications"
              settingsKey="notifications"
              initial={s.notifications}
              title="Messages"
              description="How notices, reminders and alerts reach students and parents."
            >
              {(v, set) => (
                <div className="space-y-5">
                  <Toggle
                    checked={v.pushEnabled}
                    onChange={(pushEnabled) => set({ pushEnabled })}
                    label="App notifications"
                    description="Free; reaches people who installed the app."
                  />
                  <Toggle
                    checked={v.whatsappEnabled}
                    onChange={(whatsappEnabled) => set({ whatsappEnabled })}
                    label="WhatsApp"
                    description="About ₹0.12 per message through the WhatsApp provider."
                  />
                  <Toggle
                    checked={v.smsFallback}
                    onChange={(smsFallback) => set({ smsFallback })}
                    label="SMS when WhatsApp fails"
                    description="Uses DLT-registered SMS templates."
                  />
                  <FormGrid>
                    <Input
                      label="Quiet hours start (IST, 24h)"
                      type="number"
                      min={0}
                      max={23}
                      value={v.quietHoursStart}
                      onChange={(e) => set({ quietHoursStart: Number(e.target.value) })}
                    />
                    <Input
                      label="Quiet hours end"
                      type="number"
                      min={0}
                      max={23}
                      value={v.quietHoursEnd}
                      onChange={(e) => set({ quietHoursEnd: Number(e.target.value) })}
                      hint="WhatsApp and SMS wait until this hour"
                    />
                  </FormGrid>
                </div>
              )}
            </SettingsForm>
          ) : tab === 'languages' ? (
            <Card
              title="Languages"
              description="Staff and families can pick a language in the apps."
            >
              <ul className="space-y-4">
                {LOCALES.map((l) => (
                  <li key={l} className="flex items-center gap-4">
                    <span className="w-24 text-sm font-medium">{LOCALE_LABELS[l]}</span>
                    <ProgressBar value={coverage(l)} className="flex-1" />
                    <span className="tabular w-12 text-right text-sm text-slate-500">
                      {coverage(l)}%
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-slate-500">
                Screens without a translation fall back to English.
              </p>
            </Card>
          ) : (
            <SystemTab />
          )}
        </div>
      </div>
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}</p>
      <div className="flex items-center gap-3">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="size-10 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
          aria-label={label}
        />
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1"
          aria-label={`${label} hex`}
        />
      </div>
    </div>
  );
}

function SystemTab() {
  const jobs = useQuery({
    queryKey: ['system', 'jobs'],
    queryFn: () => api.get<JobSummary>('/system/jobs'),
  });
  const d = jobs.data;
  return (
    <Card
      title="Background jobs"
      description="Reminders, alerts and messages are sent by the cron job."
    >
      {!d ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['Waiting', d.pending, 'info'],
                ['Running', d.running, 'brand'],
                ['Done', d.done, 'success'],
                ['Failed', d.failed, d.failed ? 'danger' : 'neutral'],
              ] as const
            ).map(([label, n, tone]) => (
              <div key={label} className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="tabular mt-1 text-xl font-semibold">
                  {n}{' '}
                  <Badge tone={tone} className="ml-1 align-middle" dot>
                    {' '}
                  </Badge>
                </p>
              </div>
            ))}
          </div>
          <p className="text-sm text-slate-600">
            Last job finished:{' '}
            {d.lastRunAt ? formatDateTime(d.lastRunAt) : 'never (is the cron set up?)'}
          </p>
          {d.recentFailures.length ? (
            <div>
              <p className="mb-2 text-sm font-medium">Recent failures</p>
              <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                {d.recentFailures.map((f) => (
                  <li key={f.id} className="px-4 py-3 text-sm">
                    <span className="font-medium">{f.type}</span>
                    <span className="ml-2 text-slate-500">{formatDateTime(f.updatedAt)}</span>
                    <p className="mt-1 truncate font-mono text-xs text-red-600">{f.lastError}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
