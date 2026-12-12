import { z } from 'zod';
import { dateSchema, idSchema, optionalText, timeSchema, trimmed } from './common';

/**
 * Parent-teacher meetings. The office sets up a meeting day for some batches with the teachers
 * who take part; the app splits each teacher's time into short slots. Once published, parents
 * of students in those batches book one slot per teacher, and each teacher sees their
 * schedule and notes how each meeting went.
 */

export const PTM_MODES = ['in_person', 'video'] as const;
export type PtmMode = (typeof PTM_MODES)[number];
export const PTM_MODE_LABELS: Record<PtmMode, string> = {
  in_person: 'At the centre',
  video: 'Video call',
};

export const PTM_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type PtmStatus = (typeof PTM_STATUSES)[number];

export const PTM_SLOT_STATUSES = ['open', 'booked', 'blocked'] as const;
export type PtmSlotStatus = (typeof PTM_SLOT_STATUSES)[number];

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** The start and end of each slot between two times, with an optional gap after each one. */
export function ptmSlotTimes(
  startTime: string,
  endTime: string,
  slotMinutes: number,
  gapMinutes = 0,
): Array<{ startTime: string; endTime: string }> {
  const out: Array<{ startTime: string; endTime: string }> = [];
  const end = toMinutes(endTime);
  for (let t = toMinutes(startTime); t + slotMinutes <= end; t += slotMinutes + gapMinutes)
    out.push({ startTime: toHhmm(t), endTime: toHhmm(t + slotMinutes) });
  return out;
}

export const ptmEventBodySchema = z
  .object({
    title: trimmed(120),
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    slotMinutes: z.coerce.number().int().min(5).max(60).default(10),
    gapMinutes: z.coerce.number().int().min(0).max(30).default(0),
    mode: z.enum(PTM_MODES).default('in_person'),
    /** A room at the centre, or the video link the teachers will use. */
    location: optionalText(300),
    notes: optionalText(1000),
    batchIds: z.array(idSchema).min(1, 'Pick at least one batch').max(50),
    teacherIds: z.array(idSchema).min(1, 'Pick at least one teacher').max(50),
  })
  .superRefine((v, ctx) => {
    if (v.endTime <= v.startTime)
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End after the start time' });
    else if (!ptmSlotTimes(v.startTime, v.endTime, v.slotMinutes, v.gapMinutes).length)
      ctx.addIssue({
        code: 'custom',
        path: ['slotMinutes'],
        message: 'No slot of this length fits between the start and end',
      });
  });
export type PtmEventBody = z.input<typeof ptmEventBodySchema>;
export type PtmEventInput = z.output<typeof ptmEventBodySchema>;

export const ptmListQuerySchema = z.object({
  scope: z.enum(['upcoming', 'past', 'all']).default('upcoming'),
});

export const ptmCancelBodySchema = z
  .object({ reason: optionalText(300) })
  .default({ reason: null });

export const ptmBlockBodySchema = z.object({ blocked: z.boolean() });

export const ptmBookBodySchema = z.object({
  slotId: idSchema,
  studentId: idSchema,
  /** What the parent would like to talk about. */
  note: optionalText(300),
});

export const ptmOutcomeBodySchema = z.object({
  attended: z.boolean(),
  outcome: optionalText(2000),
});

export interface PtmEvent {
  id: number;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  gapMinutes: number;
  mode: PtmMode;
  location: string | null;
  notes: string | null;
  status: PtmStatus;
  cancelReason: string | null;
  publishedAt: string | null;
  batches: Array<{ id: number; name: string }>;
  teachers: Array<{ id: number; name: string }>;
  slotCount: number;
  bookedCount: number;
}

export interface PtmSlot {
  id: number;
  eventId: number;
  teacherId: number;
  teacherName: string;
  startTime: string;
  endTime: string;
  status: PtmSlotStatus;
  studentId: number | null;
  studentName: string | null;
  batchName: string | null;
  bookedByName: string | null;
  note: string | null;
  attended: boolean | null;
  outcome: string | null;
}

export interface PtmEventDetail extends PtmEvent {
  slots: PtmSlot[];
}

/** What a parent sees: each teacher's free times and the family's own bookings. */
export interface PtmFamilyEvent extends PtmEvent {
  teachers: Array<{
    id: number;
    name: string;
    /** The subjects this teacher takes for the family's children. */
    subjects: string[];
    slots: Array<{ id: number; startTime: string; endTime: string; free: boolean }>;
  }>;
  /** The family's children who can book at this meeting. */
  students: Array<{ id: number; name: string }>;
  bookings: PtmSlot[];
}

/** A teacher's meetings, newest first. */
export interface PtmTeacherDay extends PtmEvent {
  slots: PtmSlot[];
}
