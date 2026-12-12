import { z } from 'zod';
import { dateSchema, idSchema } from './common';

export const LIVE_PROVIDERS = ['zoom', 'meet', 'youtube', 'teams', 'other'] as const;
export type LiveProvider = (typeof LIVE_PROVIDERS)[number];

export const LIVE_PROVIDER_LABELS: Record<LiveProvider, string> = {
  zoom: 'Zoom',
  meet: 'Google Meet',
  youtube: 'YouTube Live',
  teams: 'Microsoft Teams',
  other: 'Online class',
};

/** Which service a meeting link belongs to, from its address. */
export function detectProvider(url: string): LiveProvider {
  const host = /^https:\/\/([^/?#:]+)/i.exec(url.trim())?.[1]?.toLowerCase() ?? '';
  const is = (d: string) => host === d || host.endsWith(`.${d}`);
  if (is('zoom.us') || is('zoom.com')) return 'zoom';
  if (is('meet.google.com')) return 'meet';
  if (is('youtube.com') || is('youtu.be')) return 'youtube';
  if (is('teams.microsoft.com') || is('teams.live.com')) return 'teams';
  return 'other';
}

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .regex(
    /^https:\/\/[^\s/?#]+\.[^\s/?#]+(\/\S*)?$/i,
    'Paste the full meeting link, starting https://',
  );

export const liveLinkBodySchema = z
  .object({
    url: httpsUrl,
    /** Zoom and Teams passcodes; shown to students beside the Join button. */
    passcode: z
      .string()
      .trim()
      .max(50)
      .nullable()
      .optional()
      .transform((v) => v || null),
    provider: z.enum(LIVE_PROVIDERS).optional(),
    /** Mark attendance from who tapped Join, once the class ends, unless the teacher marks it. */
    autoAttendance: z.boolean().default(true),
  })
  .transform((v) => ({ ...v, provider: v.provider ?? detectProvider(v.url) }));
export type LiveLinkBody = z.input<typeof liveLinkBodySchema>;
export type LiveLinkInput = z.output<typeof liveLinkBodySchema>;

/** On a class: whether it is online, without the link (that comes from Join). */
export interface LiveInfo {
  provider: LiveProvider;
  autoAttendance: boolean;
  /** weekly: set on the timetable slot, for every class of it; class: this class only. */
  scope: 'weekly' | 'class';
}

export interface LiveLink extends LiveInfo {
  url: string;
  passcode: string | null;
}

export const joinLiveBodySchema = z.object({ studentId: idSchema.optional() });

export interface LiveJoin {
  url: string;
  passcode: string | null;
  provider: LiveProvider;
}

export interface LiveAttendee {
  studentId: number;
  name: string;
  admissionNo: string;
  firstJoinAt: string | null;
  lastJoinAt: string | null;
  joins: number;
  /** Joined after the start plus the late margin. */
  late: boolean;
}

export interface LiveClassDetail {
  sessionId: number;
  link: LiveLink | null;
  /** Students on the batch roster that day, with when they joined (if they did). */
  attendees: LiveAttendee[];
  joined: number;
  roster: number;
  /** When the class's attendance was filled from joins (null if not, or the teacher marked it). */
  autoMarkedAt: string | null;
  recordingMaterialId: number | null;
}

export interface LiveClassRow {
  sessionId: number;
  slotId: number | null;
  date: string;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  batchId: number;
  batchName: string;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  teacherId: number;
  teacherName: string;
  live: LiveInfo;
  joined: number;
  roster: number;
  attendanceMarked: boolean;
  recordingMaterialId: number | null;
}

export const liveQuerySchema = z.object({
  from: dateSchema,
  to: dateSchema,
  batchId: idSchema.optional(),
});

export const liveRecordingBodySchema = z.object({
  url: httpsUrl,
  title: z.string().trim().min(2).max(200).optional(),
});

/** Students can join from this many minutes before the start until the class ends. */
export function liveWindow(
  start: Date,
  end: Date,
  minutesBefore: number,
): { opensAt: Date; closesAt: Date } {
  return { opensAt: new Date(start.getTime() - minutesBefore * 60_000), closesAt: end };
}
