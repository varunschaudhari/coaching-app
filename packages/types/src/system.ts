import { z } from 'zod';

export const NOTIFICATION_CHANNELS = ['push', 'whatsapp', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export interface AuditLogEntry {
  id: number;
  actorId: number | null;
  actorName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  data: unknown;
  ip: string | null;
  createdAt: string;
}

export interface NotificationLogEntry {
  id: number;
  channel: NotificationChannel;
  recipientUserId: number | null;
  recipientName: string | null;
  to: string;
  template: string;
  body: string;
  status: NotificationStatus;
  provider: string;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface JobSummary {
  pending: number;
  running: number;
  done: number;
  failed: number;
  lastRunAt: string | null;
  recentFailures: Array<{ id: number; type: string; lastError: string | null; updatedAt: string }>;
}

/** Languages the apps and push messages come in. */
export const APP_LOCALES = ['en', 'hi', 'mr'] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

export const preferencesBodySchema = z.object({ locale: z.enum(APP_LOCALES) });
export interface UserPreferences {
  locale: AppLocale;
}

export const pushTokenBodySchema = z.object({
  token: z.string().trim().min(10).max(255),
  platform: z.enum(['android', 'ios', 'web']),
});
export type PushTokenBody = z.infer<typeof pushTokenBodySchema>;
