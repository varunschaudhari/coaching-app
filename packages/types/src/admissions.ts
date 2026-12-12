import { z } from 'zod';
import { phoneSchema } from './auth';
import { dateSchema, idSchema, optionalText, trimmed } from './common';

// ---------------- Enquiries ----------------

export const LEAD_SOURCES = [
  'walk_in',
  'phone',
  'website',
  'referral',
  'social',
  'school_seminar',
  'newspaper',
  'scholarship_test',
  'other',
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  walk_in: 'Walk-in',
  phone: 'Phone call',
  website: 'Website',
  referral: 'Referral',
  social: 'Social media',
  school_seminar: 'School seminar',
  newspaper: 'Newspaper / flyer',
  scholarship_test: 'Scholarship test',
  other: 'Other',
};

/** The pipeline, in order. `lost` sits outside it. */
export const ENQUIRY_STATUSES = [
  'new',
  'contacted',
  'demo_booked',
  'demo_done',
  'negotiating',
  'converted',
  'lost',
] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];
export const ENQUIRY_STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  demo_booked: 'Demo booked',
  demo_done: 'Demo done',
  negotiating: 'Deciding',
  converted: 'Admitted',
  lost: 'Lost',
};
/** Statuses staff move an enquiry to by hand; demo and admission steps set the others. */
export const OPEN_ENQUIRY_STATUSES = [
  'new',
  'contacted',
  'demo_booked',
  'demo_done',
  'negotiating',
] as const;

export const enquiryBodySchema = z.object({
  studentName: trimmed(120),
  parentName: optionalText(120),
  phone: phoneSchema,
  altPhone: z
    .union([phoneSchema, z.literal('')])
    .optional()
    .nullable()
    .transform((v) => v || null),
  email: z
    .union([z.string().trim().email('Enter a valid email'), z.literal('')])
    .optional()
    .nullable()
    .transform((v) => v || null),
  classLevel: optionalText(20),
  school: optionalText(120),
  courseId: idSchema.nullable().optional().default(null),
  centreId: idSchema.nullable().optional().default(null),
  source: z.enum(LEAD_SOURCES).default('walk_in'),
  referredBy: optionalText(120),
  assignedTo: idSchema.nullable().optional().default(null),
  nextFollowUpOn: dateSchema.nullable().optional().default(null),
  notes: optionalText(2000),
});
export type EnquiryBody = z.input<typeof enquiryBodySchema>;

/** The website's enquiry form; no sign-in. */
export const publicEnquiryBodySchema = z.object({
  studentName: trimmed(120),
  phone: phoneSchema,
  classLevel: optionalText(20),
  courseId: idSchema.nullable().optional().default(null),
  message: optionalText(1000),
  /** Hidden field; bots fill it in. */
  website: z.string().max(0).optional(),
});

export const enquiryQuerySchema = z.object({
  status: z.enum([...ENQUIRY_STATUSES, 'open']).optional(),
  assignedTo: z.union([idSchema, z.literal('me')]).optional(),
  due: z.enum(['today', 'overdue']).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  courseId: idSchema.optional(),
  centreId: idSchema.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export interface Enquiry {
  id: number;
  studentName: string;
  parentName: string | null;
  phone: string;
  altPhone: string | null;
  email: string | null;
  classLevel: string | null;
  school: string | null;
  courseId: number | null;
  courseName: string | null;
  centreId: number | null;
  source: LeadSource;
  referredBy: string | null;
  status: EnquiryStatus;
  lostReason: string | null;
  assignedTo: number | null;
  assignedName: string | null;
  nextFollowUpOn: string | null;
  lastContactAt: string | null;
  notes: string | null;
  studentId: number | null;
  createdAt: string;
}

export const FOLLOW_UP_CHANNELS = ['call', 'whatsapp', 'visit', 'sms', 'email'] as const;
export type FollowUpChannel = (typeof FOLLOW_UP_CHANNELS)[number];

export const followUpBodySchema = z.object({
  channel: z.enum(FOLLOW_UP_CHANNELS).default('call'),
  outcome: trimmed(1000),
  nextFollowUpOn: dateSchema.nullable().optional().default(null),
  status: z.enum(OPEN_ENQUIRY_STATUSES).optional(),
});
export interface FollowUp {
  id: number;
  channel: FollowUpChannel;
  outcome: string;
  byName: string | null;
  nextFollowUpOn: string | null;
  createdAt: string;
}

export const DEMO_STATUSES = ['booked', 'attended', 'no_show', 'cancelled'] as const;
export type DemoStatus = (typeof DEMO_STATUSES)[number];
export const demoBodySchema = z.object({
  /** An existing class the prospect sits in on. */
  sessionId: idSchema,
  notify: z.boolean().default(true),
});
export const demoUpdateBodySchema = z.object({
  status: z.enum(DEMO_STATUSES),
  feedback: optionalText(1000),
});
export interface Demo {
  id: number;
  enquiryId: number;
  sessionId: number;
  date: string;
  startTime: string;
  batchName: string;
  subjectName: string;
  status: DemoStatus;
  feedback: string | null;
}

export const lostBodySchema = z.object({ reason: trimmed(255) });

export interface EnquiryDetail extends Enquiry {
  followUps: FollowUp[];
  demos: Demo[];
  /** Other enquiries or students with the same number. */
  duplicates: Array<{ kind: 'enquiry' | 'student'; id: number; name: string; status: string }>;
}

export interface FunnelReport {
  from: string;
  to: string;
  total: number;
  byStatus: Record<EnquiryStatus, number>;
  bySource: Array<{ source: LeadSource; total: number; converted: number }>;
  byCourse: Array<{
    courseId: number | null;
    courseName: string | null;
    total: number;
    converted: number;
  }>;
  conversionRate: number;
  demoShowRate: number;
}

// ---------------- Students and guardians ----------------

export const GENDERS = ['male', 'female', 'other'] as const;
export type Gender = (typeof GENDERS)[number];
export const STUDENT_STATUSES = ['active', 'on_hold', 'left', 'alumni'] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];
export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  active: 'Active',
  on_hold: 'On hold',
  left: 'Left',
  alumni: 'Alumni',
};
export const GUARDIAN_RELATIONS = ['father', 'mother', 'guardian'] as const;
export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];

export const studentProfileSchema = z.object({
  name: trimmed(120),
  /** The student's own mobile, if they have one; without it they use the parent's app. */
  phone: z
    .union([phoneSchema, z.literal('')])
    .optional()
    .nullable()
    .transform((v) => v || null),
  dob: dateSchema.nullable().optional().default(null),
  gender: z.enum(GENDERS).nullable().optional().default(null),
  classLevel: optionalText(20),
  school: optionalText(120),
  board: optionalText(40),
  address: optionalText(255),
  city: optionalText(60),
  pincode: z
    .union([z.string().regex(/^\d{6}$/, 'Use a 6-digit PIN code'), z.literal('')])
    .optional()
    .nullable()
    .transform((v) => v || null),
  bloodGroup: optionalText(5),
  medicalNotes: optionalText(500),
  centreId: idSchema.nullable().optional().default(null),
});
export type StudentProfileBody = z.input<typeof studentProfileSchema>;

export const guardianInputSchema = z.object({
  name: trimmed(120),
  phone: phoneSchema,
  relation: z.enum(GUARDIAN_RELATIONS).default('guardian'),
  email: z
    .union([z.string().trim().email('Enter a valid email'), z.literal('')])
    .optional()
    .nullable()
    .transform((v) => v || null),
  occupation: optionalText(80),
  isPrimary: z.boolean().default(false),
});
export type GuardianInput = z.input<typeof guardianInputSchema>;

export const consentsSchema = z.object({
  /** Messages on WhatsApp (required for WhatsApp alerts). */
  whatsapp: z.boolean().default(true),
  /** Photos in brochures and social media. */
  photo: z.boolean().default(false),
  /** Storing the student's data to run classes (DPDP Act 2023). */
  dataProcessing: z.literal(true, { error: 'Data consent is needed to admit a student' }),
});

export const admissionBodySchema = z.object({
  student: studentProfileSchema,
  guardians: z
    .array(guardianInputSchema)
    .min(1, 'Add at least one parent or guardian')
    .max(3)
    .refine(
      (g) => new Set(g.map((x) => x.phone)).size === g.length,
      'Each guardian needs a different number',
    ),
  batchIds: z.array(idSchema).max(5).default([]),
  joinedOn: dateSchema,
  enquiryId: idSchema.nullable().optional().default(null),
  consents: consentsSchema,
  /** Admit even if a batch is full. */
  allowOverCapacity: z.boolean().default(false),
  sendWelcome: z.boolean().default(true),
});
export type AdmissionBody = z.input<typeof admissionBodySchema>;

/**
 * A login made while admitting a student or linking a parent. The one-time password is in this
 * response only: staff hand it over, and the person picks their own at first sign-in.
 */
export interface NewLogin {
  userId: number;
  name: string;
  role: 'student' | 'parent';
  phone: string;
  oneTimePassword: string;
}

export const studentQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  batchId: idSchema.optional(),
  courseId: idSchema.optional(),
  centreId: idSchema.optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export interface StudentListItem {
  id: number;
  admissionNo: string;
  name: string;
  phone: string | null;
  classLevel: string | null;
  status: StudentStatus;
  joinedOn: string;
  batches: Array<{ id: number; name: string }>;
  primaryGuardian: { name: string; phone: string } | null;
}

export interface Guardian {
  id: number;
  userId: number;
  name: string;
  phone: string;
  relation: GuardianRelation;
  email: string | null;
  occupation: string | null;
  isPrimary: boolean;
}

export const ENROLLMENT_STATUSES = ['active', 'completed', 'dropped'] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];
export interface Enrollment {
  id: number;
  batchId: number;
  batchName: string;
  courseName: string;
  startsOn: string;
  endsOn: string | null;
  status: EnrollmentStatus;
}

export interface Student {
  id: number;
  userId: number | null;
  admissionNo: string;
  name: string;
  phone: string | null;
  dob: string | null;
  gender: Gender | null;
  classLevel: string | null;
  school: string | null;
  board: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  bloodGroup: string | null;
  medicalNotes: string | null;
  centreId: number | null;
  status: StudentStatus;
  joinedOn: string;
  leftOn: string | null;
  enquiryId: number | null;
  consents: {
    whatsapp: boolean;
    photo: boolean;
    dataProcessing: boolean;
    recordedAt: string | null;
  };
  guardians: Guardian[];
  enrollments: Enrollment[];
}

export const studentUpdateBodySchema = studentProfileSchema.extend({
  status: z.enum(STUDENT_STATUSES),
  leftOn: dateSchema.nullable().optional().default(null),
  consents: consentsSchema.partial({ dataProcessing: true }).optional(),
});

export const enrollBodySchema = z.object({
  batchId: idSchema,
  startsOn: dateSchema,
  allowOverCapacity: z.boolean().default(false),
});
export const enrollmentUpdateBodySchema = z.object({
  status: z.enum(ENROLLMENT_STATUSES),
  endsOn: dateSchema.nullable().optional().default(null),
});

/** For a parent's app: the children they can see. */
export interface ChildSummary {
  id: number;
  name: string;
  admissionNo: string;
  classLevel: string | null;
  batches: Array<{ id: number; name: string }>;
}
