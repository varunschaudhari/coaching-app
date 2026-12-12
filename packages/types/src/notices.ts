import { z } from 'zod';
import { dateSchema, idSchema, trimmed } from './common';
import { fileIdsSchema, type FileRef } from './homework';
import type { NotificationChannel } from './system';

export const NOTICE_AUDIENCES = ['everyone', 'families', 'staff', 'batches', 'courses'] as const;
export type NoticeAudience = (typeof NOTICE_AUDIENCES)[number];
export const NOTICE_AUDIENCE_LABELS: Record<NoticeAudience, string> = {
  everyone: 'Everyone',
  families: 'All students and parents',
  staff: 'All staff',
  batches: 'Chosen batches',
  courses: 'Chosen courses',
};

export const noticeBodySchema = z
  .object({
    title: trimmed(120),
    body: trimmed(2000),
    audience: z.enum(NOTICE_AUDIENCES),
    batchIds: z.array(idSchema).max(50).default([]),
    courseIds: z.array(idSchema).max(50).default([]),
    /** For families, batches and courses: who in each family hears about it. */
    toStudents: z.boolean().default(true),
    toParents: z.boolean().default(true),
    channels: z
      .array(z.enum(['push', 'whatsapp', 'sms']))
      .min(1, 'Pick at least one way to send it')
      .default(['push', 'whatsapp']),
    pinned: z.boolean().default(false),
    /** The notice drops off the apps after this day. */
    expiresOn: dateSchema.nullable().optional(),
    fileIds: fileIdsSchema,
  })
  .superRefine((n, ctx) => {
    if (n.audience === 'batches' && !n.batchIds.length)
      ctx.addIssue({ code: 'custom', path: ['batchIds'], message: 'Pick at least one batch' });
    if (n.audience === 'courses' && !n.courseIds.length)
      ctx.addIssue({ code: 'custom', path: ['courseIds'], message: 'Pick at least one course' });
    if (n.audience !== 'staff' && n.audience !== 'everyone' && !n.toStudents && !n.toParents)
      ctx.addIssue({
        code: 'custom',
        path: ['toParents'],
        message: 'Send it to students, parents or both',
      });
  })
  .transform((n) => ({
    ...n,
    expiresOn: n.expiresOn ?? null,
    channels: [...new Set(n.channels)] as NotificationChannel[],
  }));
export type NoticeBody = z.input<typeof noticeBodySchema>;
export type NoticeInput = z.output<typeof noticeBodySchema>;

export interface Notice {
  id: number;
  title: string;
  body: string;
  audience: NoticeAudience;
  /** For example "JEE 2027 A, NEET 2027 B · students and parents". */
  audienceLabel: string;
  batchIds: number[];
  courseIds: number[];
  toStudents: boolean;
  toParents: boolean;
  channels: NotificationChannel[];
  pinned: boolean;
  expiresOn: string | null;
  files: FileRef[];
  createdAt: string;
  createdByName: string | null;
  recipients: number;
  reads: number;
  delivery: { queued: number; sent: number; failed: number; skipped: number };
}

/** A notice as the apps show it. */
export interface NoticeForMe {
  id: number;
  title: string;
  body: string;
  pinned: boolean;
  files: FileRef[];
  createdAt: string;
  createdByName: string | null;
  read: boolean;
}
