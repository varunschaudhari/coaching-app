import type { FastifyInstance } from 'fastify';
import { addDays } from '@coaching/types';
import type { Services } from '../core/services';
import { createDrizzleRepositories } from '../repositories/drizzle';
import { registerAcademicsRoutes } from './academics/routes';
import { AcademicsService, SESSION_HORIZON_DAYS } from './academics/service';
import { registerAdmissionsRoutes } from './admissions/routes';
import { AdmissionsService } from './admissions/service';
import { registerAttendanceRoutes } from './attendance/routes';
import { registerCentresRoutes } from './centres/routes';
import { CentresService } from './centres/service';
import { AttendanceService } from './attendance/service';
import { registerDashboardRoutes } from './dashboard/routes';
import { ReportsService } from './dashboard/reports';
import { DashboardService } from './dashboard/service';
import { registerExamsRoutes } from './exams/routes';
import { ExamsService } from './exams/service';
import { registerFeesRoutes } from './fees/routes';
import { FeesService } from './fees/service';
import { registerFilesRoutes } from './files/routes';
import { FilesService } from './files/service';
import { NoticesService } from './homework/notices';
import { registerHomeworkRoutes } from './homework/routes';
import { HomeworkService } from './homework/service';
import { SyllabusService } from './homework/syllabus';
import { DoubtsService } from './library/doubts';
import { registerLibraryRoutes } from './library/routes';
import { LibraryService } from './library/service';
import { registerLiveRoutes } from './live/routes';
import { LiveService } from './live/service';
import { registerEngagementRoutes } from './engagement/routes';
import { EngagementService } from './engagement/service';
import { registerPayrollRoutes } from './payroll/routes';
import { registerQrRoutes } from './qr/routes';
import { QrAttendanceService } from './qr/service';
import { registerPtmRoutes } from './ptm/routes';
import { PtmService } from './ptm/service';
import { PayrollService } from './payroll/service';
import { registerPracticeRoutes } from './practice/routes';
import { PracticeService } from './practice/service';
import { registerScholarshipRoutes } from './scholarship/routes';
import { ScholarshipService } from './scholarship/service';
import { registerSystemRoutes } from './system/routes';

/** The feature modules' services, shared by routes and jobs and wired to each other here. */
export interface Modules {
  academics: AcademicsService;
  admissions: AdmissionsService;
  fees: FeesService;
  attendance: AttendanceService;
  exams: ExamsService;
  files: FilesService;
  homework: HomeworkService;
  syllabus: SyllabusService;
  notices: NoticesService;
  library: LibraryService;
  doubts: DoubtsService;
  live: LiveService;
  practice: PracticeService;
  scholarship: ScholarshipService;
  payroll: PayrollService;
  engagement: EngagementService;
  qr: QrAttendanceService;
  ptm: PtmService;
  centres: CentresService;
  dashboard: DashboardService;
  reports: ReportsService;
}

const cache = new WeakMap<Services, Modules>();

export function modulesFor(s: Services): Modules {
  let m = cache.get(s);
  if (!m) {
    const academics = new AcademicsService(s);
    const admissions = new AdmissionsService(s);
    // Academics knows nothing about students; admissions tells it who is in each batch.
    academics.audience = (batchId) => admissions.batchAudience(batchId);
    academics.myBatchIds = (userId, role, only) => admissions.myBatchIds(userId, role, only);
    academics.studentCounts = (ids) => admissions.studentCounts(ids);
    const fees = new FeesService(s, admissions);
    const attendance = new AttendanceService(s, academics, admissions);
    const exams = new ExamsService(s, admissions, attendance);
    const files = new FilesService(s);
    const homework = new HomeworkService(s, admissions, attendance, files);
    const syllabus = new SyllabusService(s, attendance);
    const notices = new NoticesService(s, files);
    const library = new LibraryService(s, admissions, attendance, files);
    const doubts = new DoubtsService(s, admissions, attendance, files);
    const live = new LiveService(s, academics, admissions, attendance, library);
    const practice = new PracticeService(s, exams, admissions, attendance);
    const scholarship = new ScholarshipService(s, exams, fees);
    // Fees know nothing about the scholarship test; it tells them about awards and orders.
    fees.scholarshipAward = (studentId, candidateId) =>
      scholarship.awardFor(studentId, candidateId);
    fees.otherOrders.push({ complete: (o, p) => scholarship.completeOnline(o, p) });
    const payroll = new PayrollService(s);
    const engagement = new EngagementService(s, admissions);
    const qr = new QrAttendanceService(s, academics, admissions, attendance);
    const ptm = new PtmService(s, admissions);
    const centres = new CentresService(s);
    const dashboard = new DashboardService(s, fees, attendance, homework, doubts, centres);
    const reports = new ReportsService(s, admissions, fees, attendance, exams, homework);
    m = {
      academics,
      admissions,
      fees,
      attendance,
      exams,
      files,
      homework,
      syllabus,
      notices,
      library,
      doubts,
      live,
      practice,
      scholarship,
      payroll,
      engagement,
      qr,
      ptm,
      centres,
      dashboard,
      reports,
    };
    cache.set(s, m);
  }
  return m;
}

/**
 * Each feature module adds its routes here and its background jobs in registerModuleJobs,
 * which both the API server and the cron script call.
 */
export function registerModuleRoutes(app: FastifyInstance, s: Services) {
  const m = modulesFor(s);
  registerSystemRoutes(app, s);
  registerAcademicsRoutes(app, s, m.academics, m.centres);
  registerAdmissionsRoutes(app, s, m.admissions, m.academics, m.centres);
  registerFeesRoutes(app, s, m.fees, m.centres);
  registerAttendanceRoutes(app, s, m.attendance, m.admissions);
  registerExamsRoutes(app, s, m.exams, m.attendance, m.admissions);
  registerFilesRoutes(app, m.files);
  registerHomeworkRoutes(app, s, m.homework, m.syllabus, m.notices, m.admissions);
  registerLibraryRoutes(app, s, m.library, m.doubts);
  registerLiveRoutes(app, s, m.live);
  registerPracticeRoutes(app, s, m.practice, m.attendance, m.admissions);
  registerScholarshipRoutes(app, s, m.scholarship);
  registerPayrollRoutes(app, s, m.payroll);
  registerEngagementRoutes(app, s, m.engagement, m.admissions, m.attendance);
  registerQrRoutes(app, s, m.qr);
  registerPtmRoutes(app, s, m.ptm);
  registerCentresRoutes(app, s, m.centres);
  registerDashboardRoutes(app, s, m.dashboard, m.reports, m.centres);
}

export function registerModuleJobs(s: Services) {
  const m = modulesFor(s);
  // Housekeeping: keep the jobs table small.
  s.jobs.schedule('jobs.prune', () => s.jobs.prune());
  // Wrong sign-in tries only matter for the 15-minute lock; keep a day of them for support.
  s.jobs.schedule('auth.prune-login-attempts', async (now) => {
    await createDrizzleRepositories(s.db).loginAttempts.prune(
      new Date(now.getTime() - 24 * 60 * 60_000),
    );
  });
  // Keep the next four weeks of classes in the table, for apps and attendance.
  s.jobs.daily('academics.sessions', 0, async (today) => {
    await m.academics.ensureSessions(today, addDays(today, SESSION_HORIZON_DAYS));
  });
  // Morning digest of enquiry follow-ups for each staff member.
  s.jobs.daily('enquiries.followups', 9, async (today) => {
    for (const { userId, count } of await m.admissions.dueFollowUpsByStaff(today)) {
      await s.notifier.notify({
        template: 'followup.due',
        params: { count: String(count) },
        userIds: [userId],
        channels: ['push'],
        source: `followups:${today}`,
      });
    }
  });
  // Fee reminders before and after due dates, on the days set in fee settings.
  s.jobs.daily('fees.reminders', 10, async (today) => {
    await m.fees.dailyReminders(today);
  });
  // Close online orders that were never paid.
  s.jobs.daily('fees.expire-orders', 2, () => m.fees.expireStaleOrders());
  // Online classes: a push before each starts, and attendance from joins once it ends.
  s.jobs.schedule('live.reminders', async () => {
    await m.live.sendReminders();
  });
  // QR attendance: close scanning whose time is up and save the sheet.
  s.jobs.schedule('attendance.qr-close', async () => {
    await m.qr.closeExpired();
  });
  // Parent-teacher meetings: a reminder the evening before to each family with a time.
  s.jobs.daily('ptm.reminders', 18, async (today) => {
    await m.ptm.remindTomorrow(today);
  });
  s.jobs.schedule('live.attendance', async () => {
    await m.live.autoMark();
  });
  // Online tests: submit attempts whose time ran out, on every run.
  s.jobs.schedule('tests.close-attempts', async () => {
    await m.exams.closeExpiredAttempts();
  });
  // Scholarship tests taken online: submit attempts whose time ran out.
  s.jobs.schedule('scholarship.close-attempts', async () => {
    await m.scholarship.closeExpired();
  });
  // Uploads that were never attached to homework, a submission or a notice.
  s.jobs.daily('files.clean-orphans', 3, async () => {
    await m.files.cleanOrphans();
  });
  // Points and badges: rebuild the last month (corrections included) and give new badges.
  s.jobs.daily('engagement.sync', 1, async () => {
    await m.engagement.dailySync();
  });
  // Evening nudge to teachers who have not marked today's classes.
  s.jobs.daily('attendance.unmarked', 19, async (today) => {
    if (!(await s.settings.get('attendance')).unmarkedReminder) return;
    for (const { teacherId, count } of await m.attendance.unmarkedByTeacher(today)) {
      await s.notifier.notify({
        template: 'attendance.unmarked',
        params: { count: String(count) },
        userIds: [teacherId],
        channels: ['push'],
        source: `unmarked:${today}`,
      });
    }
  });
}
