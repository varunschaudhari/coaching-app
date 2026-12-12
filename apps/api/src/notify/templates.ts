import { isMessageLocale, TEMPLATE_TRANSLATIONS } from './translations';

/**
 * Message templates. Each one has a push title, a plain-text body (used for SMS and as the
 * WhatsApp fallback) and the name of the WhatsApp template that has to be approved in the
 * provider's panel with the same parameters in the same order.
 */
export interface TemplateDef {
  title: string;
  /** Parameter names, in the order the WhatsApp template expects them. */
  params: readonly string[];
  text: string;
  whatsapp: string;
}

export const TEMPLATES = {
  'fee.reminder': {
    title: 'Fee reminder',
    params: ['student', 'amount', 'dueDate', 'institute'],
    text: 'Dear parent, the fee of {amount} for {student} is due on {dueDate}. You can pay in the app or at the front desk. - {institute}',
    whatsapp: 'fee_reminder',
  },
  'fee.overdue': {
    title: 'Fee overdue',
    params: ['student', 'amount', 'dueDate', 'institute'],
    text: 'Dear parent, the fee of {amount} for {student} was due on {dueDate} and is still pending. Please pay in the app or at the front desk. - {institute}',
    whatsapp: 'fee_overdue',
  },
  'fee.paid': {
    title: 'Payment received',
    params: ['student', 'amount', 'receiptNo', 'institute'],
    text: 'Thank you. We received {amount} for {student}. Receipt {receiptNo} is in the app. - {institute}',
    whatsapp: 'fee_paid',
  },
  'attendance.absent': {
    title: 'Absent today',
    params: ['student', 'subject', 'date', 'institute'],
    text: '{student} was absent for {subject} on {date}. Please contact the institute if this is unexpected. - {institute}',
    whatsapp: 'attendance_absent',
  },
  'attendance.unmarked': {
    title: 'Attendance not marked',
    params: ['count'],
    text: '{count} of your classes today have no attendance yet. Please mark it in the app.',
    whatsapp: 'attendance_unmarked',
  },
  'class.cancelled': {
    title: 'Class cancelled',
    params: ['batch', 'subject', 'date', 'time'],
    text: 'The {subject} class for {batch} on {date} at {time} is cancelled.',
    whatsapp: 'class_cancelled',
  },
  'notice.general': {
    title: '{title}',
    params: ['title', 'body', 'institute'],
    text: '{title}: {body} - {institute}',
    whatsapp: 'general_notice',
  },
  'test.published': {
    title: 'Result published',
    params: ['student', 'test', 'score', 'rank'],
    text: 'Result for {test}: {student} scored {score} (rank {rank}). See the full report in the app.',
    whatsapp: 'test_result',
  },
  'test.scheduled': {
    title: 'Upcoming test',
    params: ['test', 'date', 'time'],
    text: '{test} is on {date} at {time}. All the best!',
    whatsapp: 'test_scheduled',
  },
  'homework.assigned': {
    title: 'New homework',
    params: ['subject', 'title', 'dueDate'],
    text: 'New {subject} homework: {title}. Submit by {dueDate}.',
    whatsapp: 'homework_assigned',
  },
  'homework.checked': {
    title: 'Homework checked',
    params: ['title', 'grade'],
    text: 'Your homework "{title}" has been checked: {grade}.',
    whatsapp: 'homework_checked',
  },
  'admission.welcome': {
    title: 'Welcome!',
    params: ['student', 'batch', 'institute'],
    text: 'Welcome to {institute}! {student} is enrolled in {batch}. Download the app and sign in with this mobile number and the password we give you at the office.',
    whatsapp: 'admission_welcome',
  },
  'demo.booked': {
    title: 'Demo lecture booked',
    params: ['name', 'date', 'time', 'institute'],
    text: 'Hi {name}, your demo lecture is booked for {date} at {time}. See you there! - {institute}',
    whatsapp: 'demo_booked',
  },
  'followup.due': {
    title: 'Follow-ups due',
    params: ['count'],
    text: 'You have {count} enquiry follow-ups due today.',
    whatsapp: 'staff_followups',
  },
  'live.starting': {
    title: 'Live class starting',
    params: ['subject', 'time'],
    text: 'Your {subject} live class starts at {time}. Join from the app.',
    whatsapp: 'live_starting',
  },
  'material.added': {
    title: 'New study material',
    params: ['subject', 'title'],
    text: 'New {subject} material in the library: {title}.',
    whatsapp: 'material_added',
  },
  'doubt.asked': {
    title: 'New doubt',
    params: ['student', 'subject'],
    text: '{student} asked a {subject} doubt. Open the app to answer it.',
    whatsapp: 'staff_doubt_asked',
  },
  'doubt.answered': {
    title: 'Doubt answered',
    params: ['chapter'],
    text: 'A teacher answered your doubt in {chapter}. Open the app to see it.',
    whatsapp: 'doubt_answered',
  },
  'scholarship.registered': {
    title: 'Scholarship test registration',
    params: ['student', 'test', 'rollNo', 'when', 'institute'],
    text: '{student} is registered for {test} on {when}. Roll number {rollNo}. Keep this message. - {institute}',
    whatsapp: 'scholarship_registered',
  },
  'scholarship.result': {
    title: 'Scholarship test result',
    params: ['student', 'test', 'score', 'rank', 'award', 'institute'],
    text: '{test} result: {student} scored {score}, rank {rank}, and earned {award}. Call us to book admission. - {institute}',
    whatsapp: 'scholarship_result',
  },
  'ptm.booked': {
    title: 'Meeting booked',
    params: ['teacher', 'date', 'time'],
    text: 'Your meeting with {teacher} is booked for {date} at {time}.',
    whatsapp: 'ptm_booked',
  },
  'ptm.published': {
    title: 'Parent-teacher meeting',
    params: ['title', 'date', 'institute'],
    text: '{title} is on {date}. Book a time with each teacher in the app. - {institute}',
    whatsapp: 'ptm_published',
  },
  'ptm.reminder': {
    title: 'Meeting tomorrow',
    params: ['teacher', 'student', 'date', 'time', 'place'],
    text: 'Reminder: your meeting with {teacher} about {student} is on {date} at {time}, {place}.',
    whatsapp: 'ptm_reminder',
  },
  'ptm.cancelled': {
    title: 'Meeting cancelled',
    params: ['title', 'date', 'reason', 'institute'],
    text: '{title} on {date} is cancelled. {reason} - {institute}',
    whatsapp: 'ptm_cancelled',
  },
  'ptm.teacher_booked': {
    title: 'Meeting booked',
    params: ['student', 'date', 'time'],
    text: "{student}'s parent booked a meeting with you on {date} at {time}.",
    whatsapp: 'ptm_teacher_booked',
  },
  'payslip.ready': {
    title: 'Payslip ready',
    params: ['month', 'amount'],
    text: 'Your payslip for {month} is ready. Net pay {amount}.',
    whatsapp: 'payslip_ready',
  },
  'badge.earned': {
    title: 'New badge',
    params: ['student', 'badge', 'reason'],
    text: '{student} earned the {badge} badge: {reason}.',
    whatsapp: 'badge_earned',
  },
} as const satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATES;

export function render(text: string, params: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => params[k] ?? m);
}

/**
 * The message for a template. `locale` changes the push title and text where a translation
 * exists; the WhatsApp template and its parameters are always the approved English ones.
 */
export function renderTemplate(
  key: TemplateKey,
  params: Record<string, string>,
  locale: string | null = 'en',
) {
  const t: TemplateDef = TEMPLATES[key];
  const tr =
    isMessageLocale(locale) && locale !== 'en' ? TEMPLATE_TRANSLATIONS[locale][key] : undefined;
  return {
    title: render(tr?.title ?? t.title, params),
    text: render(tr?.text ?? t.text, params),
    whatsapp: t.whatsapp,
    whatsappParams: t.params.map((p) => params[p] ?? ''),
  };
}
