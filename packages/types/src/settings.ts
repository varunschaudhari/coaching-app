import { z } from 'zod';
import { engagementSettingsSchema } from './engagement';
import { isValidGstin } from './gst';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #4f46e5');
const opt = (max: number) => z.string().trim().max(max).default('');

export const instituteSettingsSchema = z.object({
  name: z.string().trim().min(1).max(120).default('Your Coaching Institute'),
  legalName: opt(160),
  tagline: opt(160),
  address: opt(300),
  city: opt(80),
  state: z.string().trim().max(60).default('Maharashtra'),
  /** Two-digit GST state code; 27 is Maharashtra. */
  stateCode: z
    .string()
    .regex(/^\d{2}$/)
    .default('27'),
  pincode: opt(10),
  phone: opt(20),
  email: z.union([z.literal(''), z.email()]).default(''),
  website: opt(120),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || isValidGstin(v), 'Enter a valid 15-character GSTIN')
    .default(''),
  pan: opt(10),
});

export const brandingSettingsSchema = z.object({
  appName: z.string().trim().min(1).max(60).default('Coaching'),
  shortName: z.string().trim().min(1).max(4).default('C'),
  primaryColor: hex.default('#4f46e5'),
  accentColor: hex.default('#f59e0b'),
  /** Public https URL of the logo; empty shows the short name in a badge. */
  logoUrl: z.union([z.literal(''), z.url()]).default(''),
});

export const feeSettingsSchema = z.object({
  /** Fees are quoted excluding GST; this rate is added on top. */
  gstRatePercent: z.number().min(0).max(28).default(18),
  /** SAC for commercial training and coaching services. */
  sacCode: z.string().trim().max(8).default('999293'),
  receiptPrefix: z
    .string()
    .trim()
    .regex(/^[A-Z0-9/-]{1,12}$/, 'Capital letters, digits, / and - only')
    .default('RCPT'),
  /** Days before a due date when parents get a reminder; 0 means on the day. */
  reminderDaysBefore: z.array(z.number().int().min(0).max(60)).max(5).default([3, 0]),
  /** Days after the due date for the overdue reminder. */
  overdueReminderDays: z.array(z.number().int().min(1).max(90)).max(5).default([3, 10]),
  /** Front desk can give discounts up to this percent without the owner. */
  discountApprovalPercent: z.number().min(0).max(100).default(10),
  /** Front desk can request refunds; the owner approves all refunds. */
  upiEnabled: z.boolean().default(true),
  receiptFooter: opt(300).default('Fees once paid are refundable only as per the refund policy.'),
});

export const attendanceSettingsSchema = z.object({
  absentAlerts: z.boolean().default(true),
  /** Students under this percent in the last 30 days are flagged in reports. */
  lowAttendancePercent: z.number().min(0).max(100).default(75),
  /** Teachers can change attendance for this many days after the class; owners any time. */
  editWindowDays: z.number().int().min(0).max(60).default(3),
  /** Evening nudge to teachers who have not marked today's classes. */
  unmarkedReminder: z.boolean().default(true),
  /** Online classes: students can join this many minutes before the start. */
  liveJoinMinutesBefore: z.number().int().min(0).max(60).default(15),
  /** Online classes: joining more than this many minutes after the start counts as late. */
  liveLateAfterMinutes: z.number().int().min(0).max(120).default(10),
  /** Push a reminder to students this many minutes before an online class (0 to turn off). */
  liveReminderMinutes: z.number().int().min(0).max(120).default(10),
  /** QR attendance: scanning more than this many minutes after the start counts as late. */
  qrLateAfterMinutes: z.number().int().min(0).max(120).default(10),
  /** QR attendance: when scanning closes by itself, mark everyone who didn't scan absent. */
  qrMarkRestAbsent: z.boolean().default(true),
});

export const notificationSettingsSchema = z.object({
  whatsappEnabled: z.boolean().default(true),
  smsFallback: z.boolean().default(true),
  pushEnabled: z.boolean().default(true),
  /** No WhatsApp or SMS between these hours (IST); messages wait until the morning. */
  quietHoursStart: z.number().int().min(0).max(23).default(21),
  quietHoursEnd: z.number().int().min(0).max(23).default(8),
});

export const SETTINGS_SCHEMAS = {
  institute: instituteSettingsSchema,
  branding: brandingSettingsSchema,
  fees: feeSettingsSchema,
  attendance: attendanceSettingsSchema,
  notifications: notificationSettingsSchema,
  engagement: engagementSettingsSchema,
} as const;

export type SettingsKey = keyof typeof SETTINGS_SCHEMAS;
export const SETTINGS_KEYS = Object.keys(SETTINGS_SCHEMAS) as SettingsKey[];
export type Settings = { [K in SettingsKey]: z.infer<(typeof SETTINGS_SCHEMAS)[K]> };
export type InstituteSettings = Settings['institute'];
export type BrandingSettings = Settings['branding'];
export type FeeSettings = Settings['fees'];

export function defaultSettings(): Settings {
  return Object.fromEntries(
    SETTINGS_KEYS.map((k) => [k, SETTINGS_SCHEMAS[k].parse({})]),
  ) as Settings;
}

export const publicSettingsSchema = z.object({
  institute: z.object({ name: z.string(), tagline: z.string(), phone: z.string() }),
  branding: brandingSettingsSchema,
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;
