import { z } from 'zod';
import { idSchema, optionalText, trimmed } from './common';
import { fileIdsSchema, type FileRef } from './homework';

// ---------------- Study material and recorded lectures ----------------

export const MATERIAL_KINDS = ['notes', 'dpp', 'pdf', 'video', 'link'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export const MATERIAL_KIND_LABELS: Record<MaterialKind, string> = {
  notes: 'Notes',
  dpp: 'Daily practice (DPP)',
  pdf: 'Reference PDF',
  video: 'Recorded lecture',
  link: 'Link',
};

/**
 * Where a recorded lecture is hosted. YouTube (unlisted) is free and needs no keys. VdoCipher
 * adds DRM and a watermark burned into the stream, and needs an account.
 */
export const VIDEO_PROVIDERS = ['youtube', 'vdocipher'] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];
export const VIDEO_PROVIDER_LABELS: Record<VideoProvider, string> = {
  youtube: 'YouTube (unlisted)',
  vdocipher: 'VdoCipher (DRM)',
};

/** The 11-character id of a YouTube video, from a link or the bare id; null if it isn't one. */
export function youtubeId(input: string): string | null {
  const v = input.trim();
  if (/^[\w-]{11}$/.test(v)) return v;
  const m = v.match(/^https?:\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?/i);
  if (!m) return null;
  const host = m[1]!.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = m[2] ?? '/';
  let id: string | null = null;
  if (host === 'youtu.be') id = path.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (path === '/watch') id = (m[3] ?? '').match(/[?&]v=([^&]+)/)?.[1] ?? null;
    else id = path.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/)?.[2] ?? null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => /^https:\/\/[^\s/?#]+\.[^\s/?#]+(\S*)$/i.test(v),
    'Enter a link that starts with https://',
  );

export const materialBodySchema = z
  .object({
    subjectId: idSchema,
    chapterId: idSchema.nullable().optional(),
    title: trimmed(160),
    description: optionalText(2000),
    kind: z.enum(MATERIAL_KINDS),
    batchIds: z.array(idSchema).min(1, 'Pick at least one batch').max(30),
    fileIds: fileIdsSchema,
    url: httpsUrl.nullable().optional(),
    video: z
      .object({
        provider: z.enum(VIDEO_PROVIDERS),
        /** A YouTube link or id, or the VdoCipher video id. */
        ref: z.string().trim().min(1, 'Enter the video').max(200),
        durationMinutes: z.coerce.number().int().min(1).max(600).nullable().optional(),
      })
      .nullable()
      .optional(),
    /** Hidden from students until published. */
    published: z.boolean().default(true),
    /** Tell students and parents now (only when published). */
    notify: z.boolean().default(true),
  })
  .superRefine((m, ctx) => {
    if (m.kind === 'video') {
      if (!m.video) ctx.addIssue({ code: 'custom', message: 'Add the video', path: ['video'] });
      else if (m.video.provider === 'youtube' && !youtubeId(m.video.ref))
        ctx.addIssue({
          code: 'custom',
          message: 'That is not a YouTube link',
          path: ['video', 'ref'],
        });
      else if (m.video.provider === 'vdocipher' && !/^[a-f0-9]{32}$/i.test(m.video.ref))
        ctx.addIssue({
          code: 'custom',
          message: 'Paste the 32-character video id from VdoCipher',
          path: ['video', 'ref'],
        });
    } else if (m.kind === 'link') {
      if (!m.url) ctx.addIssue({ code: 'custom', message: 'Enter the link', path: ['url'] });
    } else if (!m.fileIds.length) {
      ctx.addIssue({ code: 'custom', message: 'Attach the file', path: ['fileIds'] });
    }
  })
  .transform((m) => ({
    ...m,
    chapterId: m.chapterId ?? null,
    batchIds: [...new Set(m.batchIds)],
    url: m.kind === 'link' ? (m.url ?? null) : null,
    video:
      m.kind === 'video' && m.video
        ? {
            provider: m.video.provider,
            ref: m.video.provider === 'youtube' ? youtubeId(m.video.ref)! : m.video.ref,
            durationMinutes: m.video.durationMinutes ?? null,
          }
        : null,
    fileIds: m.kind === 'video' || m.kind === 'link' ? m.fileIds.slice(0, 3) : m.fileIds,
  }));
export type MaterialBody = z.input<typeof materialBodySchema>;
export type MaterialInput = z.output<typeof materialBodySchema>;

export const materialQuerySchema = z.object({
  batchId: idSchema.optional(),
  subjectId: idSchema.optional(),
  chapterId: idSchema.optional(),
  kind: z.enum(MATERIAL_KINDS).optional(),
  q: z.string().trim().max(100).optional(),
});

export interface MaterialVideo {
  provider: VideoProvider;
  /** The YouTube id, or the VdoCipher id (staff only; families get playback from /play). */
  ref: string | null;
  durationMinutes: number | null;
}

export interface Material {
  id: number;
  title: string;
  description: string | null;
  kind: MaterialKind;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  chapterId: number | null;
  chapterName: string | null;
  batches: Array<{ id: number; name: string }>;
  files: FileRef[];
  url: string | null;
  video: MaterialVideo | null;
  published: boolean;
  createdAt: string;
  createdById: number | null;
  createdByName: string | null;
  /** Staff only: how many students have opened a video. */
  viewers?: number;
}

export interface WatchProgress {
  positionSeconds: number;
  watchedSeconds: number;
  /** 0 to 100, from watched time against the length of the video. */
  percent: number;
  completed: boolean;
  lastWatchedAt: string;
}

export interface MyMaterial extends Material {
  progress: WatchProgress | null;
}

export interface MyLibrary {
  students: Array<{ id: number; name: string; items: MyMaterial[] }>;
}

/** Counts as watched once 90% of it has been seen. */
export const WATCHED_PERCENT = 90;

export function watchPercent(watchedSeconds: number, durationSeconds: number | null): number {
  if (!durationSeconds || durationSeconds <= 0) return 0;
  return Math.min(100, Math.round((watchedSeconds / durationSeconds) * 100));
}

export const videoProgressBodySchema = z.object({
  /** Where the player is now, so the next time starts from here. */
  positionSeconds: z.coerce.number().min(0).max(36_000),
  /** Seconds actually played since the last report (not skipped over). */
  watchedSeconds: z.coerce.number().min(0).max(600),
  durationSeconds: z.coerce.number().min(1).max(36_000).optional(),
});
export type VideoProgressBody = z.input<typeof videoProgressBodySchema>;
export type VideoProgressInput = z.output<typeof videoProgressBodySchema>;

export const playQuerySchema = z.object({ studentId: idSchema.optional() });

export interface VideoPlayback {
  /** A page served by the API that plays the video with the watermark and saves progress. */
  playerUrl: string;
  /** When the link stops working (ISO). */
  expiresAt: string;
  startAt: number;
}

export interface MaterialViewer {
  studentId: number;
  studentName: string;
  admissionNo: string;
  batchName: string;
  watchedSeconds: number;
  percent: number;
  lastWatchedAt: string | null;
}

export interface MaterialViews {
  durationSeconds: number | null;
  watched: number;
  started: number;
  students: MaterialViewer[];
}

/** Text drawn over the video, so a screen recording shows who shared it. */
export function watermarkText(name: string, phone: string | null): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? `${name} · ••••${digits.slice(-4)}` : name;
}
