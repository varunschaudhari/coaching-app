import {
  BADGE_DEFS,
  POINTS,
  addDays,
  istDate,
  istDateTime,
  rankByPoints,
  shortName,
  streakBonusDays,
  streaks,
  testPoints,
  weekOf,
  type BadgeKey,
  type EarnedBadge,
  type Leaderboard,
  type LeaderboardRow,
  type LeaderboardScope,
  type PointReason,
  type StudentEngagement,
} from '@coaching/types';
import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  attendance,
  batches,
  classSessions,
  courses,
  enrollments,
  homework,
  homeworkSubmissions,
  leaderboardSettings,
  pointsLedger,
  practiceAnswers,
  practiceSets,
  studentBadges,
  students,
  subjects,
  testResults,
  tests,
} from '../../db/schema';
import { forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';

interface LedgerRow {
  studentId: number;
  reason: PointReason;
  points: number;
  day: string;
  source: string;
  detail: string | null;
}

/** Who is looking: staff see everyone by name; a family sees the top 10 and its own rows. */
export type Viewer = { staff: true } | { staff: false; studentIds: number[] };

const TOP = 10;

export class EngagementService {
  private lastQuickSync = 0;

  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
  ) {}

  private get db() {
    return this.s.db;
  }

  private today() {
    return istDate(this.s.now());
  }

  // ---------------- Points ----------------

  /** Practice days per student, in India time, from `from` on. */
  private async practiceDays(from: string | null, studentIds?: number[]) {
    const rows = await this.db
      .select({ studentId: practiceSets.studentId, at: practiceAnswers.answeredAt })
      .from(practiceAnswers)
      .innerJoin(practiceSets, eq(practiceSets.id, practiceAnswers.setId))
      .where(
        and(
          from ? gte(practiceAnswers.answeredAt, istDateTime(from, '00:00')) : undefined,
          studentIds ? inArray(practiceSets.studentId, studentIds) : undefined,
        ),
      );
    const days = new Map<number, Set<string>>();
    for (const r of rows) {
      const set = days.get(r.studentId) ?? new Set<string>();
      set.add(istDate(r.at));
      days.set(r.studentId, set);
    }
    return days;
  }

  /**
   * Rebuilds points from `since` on from attendance, homework, practice and published test
   * results. Safe to run any number of times: the window is cleared and filled again, so a
   * corrected attendance or test mark is reflected.
   */
  async sync(since: string): Promise<{ since: string; rows: number }> {
    const rows: LedgerRow[] = [];

    const att = await this.db
      .select({
        id: attendance.id,
        studentId: attendance.studentId,
        status: attendance.status,
        date: classSessions.date,
        subject: subjects.name,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .where(and(gte(classSessions.date, since), inArray(attendance.status, ['present', 'late'])));
    for (const a of att)
      rows.push({
        studentId: a.studentId,
        reason: a.status === 'late' ? 'late' : 'attendance',
        points: a.status === 'late' ? POINTS.late : POINTS.attendance,
        day: a.date,
        source: `att:${a.id}`,
        detail: a.subject,
      });

    const hw = await this.db
      .select({
        id: homeworkSubmissions.id,
        studentId: homeworkSubmissions.studentId,
        at: homeworkSubmissions.submittedAt,
        due: homework.dueDate,
        title: homework.title,
      })
      .from(homeworkSubmissions)
      .innerJoin(homework, eq(homework.id, homeworkSubmissions.homeworkId))
      .where(
        and(
          isNotNull(homeworkSubmissions.submittedAt),
          gte(homeworkSubmissions.submittedAt, istDateTime(since, '00:00')),
        ),
      );
    for (const h of hw) {
      const day = istDate(h.at!);
      const onTime = day <= h.due;
      rows.push({
        studentId: h.studentId,
        reason: onTime ? 'homework_on_time' : 'homework_late',
        points: onTime ? POINTS.homework_on_time : POINTS.homework_late,
        day,
        source: `hw:${h.id}`,
        detail: h.title.slice(0, 160),
      });
    }

    // Look further back so a streak that started before the window still earns its bonus.
    const practice = await this.practiceDays(addDays(since, -60));
    for (const [studentId, set] of practice) {
      const days = [...set];
      for (const d of days)
        if (d >= since)
          rows.push({
            studentId,
            reason: 'practice_day',
            points: POINTS.practice_day,
            day: d,
            source: `prac:${d}`,
            detail: null,
          });
      for (const d of streakBonusDays(days))
        if (d >= since)
          rows.push({
            studentId,
            reason: 'streak_bonus',
            points: POINTS.streak_bonus,
            day: d,
            source: `streak:${d}`,
            detail: null,
          });
    }

    const results = await this.db
      .select({
        id: testResults.id,
        studentId: testResults.studentId,
        percent: testResults.percent,
        date: tests.date,
        name: tests.name,
      })
      .from(testResults)
      .innerJoin(tests, eq(tests.id, testResults.testId))
      .where(
        and(
          gte(tests.date, since),
          isNotNull(tests.publishedAt),
          eq(testResults.absent, false),
          isNotNull(testResults.percent),
        ),
      );
    for (const r of results) {
      const points = testPoints(r.percent!);
      if (points)
        rows.push({
          studentId: r.studentId,
          reason: 'test_score',
          points,
          day: r.date,
          source: `test:${r.id}`,
          detail: `${r.name.slice(0, 120)} · ${r.percent}%`,
        });
    }

    await this.db.transaction(async (tx) => {
      await tx.delete(pointsLedger).where(gte(pointsLedger.day, since));
      for (let i = 0; i < rows.length; i += 500)
        await tx
          .insert(pointsLedger)
          .ignore()
          .values(rows.slice(i, i + 500).map((r) => ({ ...r, createdAt: this.s.now() })));
    });
    return { since, rows: rows.length };
  }

  /**
   * The last two weeks, at most once a minute of real time: keeps screens current without
   * waiting for the nightly job.
   */
  async quickSync() {
    const now = Date.now();
    if (now - this.lastQuickSync < 60_000) return;
    this.lastQuickSync = now;
    await this.sync(addDays(this.today(), -14));
    await this.awardBadges();
  }

  /** The daily job: a month back, or everything the first time. */
  async dailySync() {
    const [any] = await this.db.select({ id: pointsLedger.id }).from(pointsLedger).limit(1);
    const res = await this.sync(any ? addDays(this.today(), -30) : '2000-01-01');
    const badges = await this.awardBadges();
    return { ...res, badges };
  }

  // ---------------- Badges ----------------

  /** Gives any badges now earned (badges are never taken away) and tells the family. */
  async awardBadges(studentIds?: number[]): Promise<number> {
    const earned = new Map<number, Map<BadgeKey, string | null>>();
    const give = (id: number, badge: BadgeKey, detail: string | null = null) => {
      const m = earned.get(id) ?? new Map<BadgeKey, string | null>();
      if (!m.has(badge)) m.set(badge, detail);
      earned.set(id, m);
    };
    const only = <T>(col: T) => (studentIds ? inArray(col as never, studentIds) : undefined);

    for (const [id, days] of await this.practiceDays(null, studentIds)) {
      const { best } = streaks([...days], this.today());
      if (best >= 7) give(id, 'practice_streak_7', `${best} days`);
      if (best >= 30) give(id, 'practice_streak_30', `${best} days`);
    }

    const full = await this.db
      .select({ studentId: testResults.studentId, name: tests.name })
      .from(testResults)
      .innerJoin(tests, eq(tests.id, testResults.testId))
      .where(
        and(
          isNotNull(tests.publishedAt),
          gte(testResults.percent, 100),
          only(testResults.studentId),
        ),
      );
    for (const f of full) give(f.studentId, 'full_marks', f.name.slice(0, 160));

    const month = sql<string>`substr(${classSessions.date}, 1, 7)`;
    const months = await this.db
      .select({
        studentId: attendance.studentId,
        month,
        came: sql<string>`sum(${attendance.status} in ('present', 'late'))`,
        missed: sql<string>`sum(${attendance.status} = 'absent')`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .where(
        and(lt(classSessions.date, `${this.today().slice(0, 7)}-01`), only(attendance.studentId)),
      )
      .groupBy(attendance.studentId, month);
    for (const m of months)
      if (Number(m.came) >= 8 && !Number(m.missed))
        give(m.studentId, 'perfect_attendance', m.month);

    const totals = await this.db
      .select({
        studentId: pointsLedger.studentId,
        points: sql<string>`sum(${pointsLedger.points})`,
        onTime: sql<string>`sum(${pointsLedger.reason} = 'homework_on_time')`,
      })
      .from(pointsLedger)
      .where(only(pointsLedger.studentId))
      .groupBy(pointsLedger.studentId);
    for (const t of totals) {
      if (Number(t.onTime) >= 10) give(t.studentId, 'homework_hero');
      if (Number(t.points) >= 500) give(t.studentId, 'points_500');
      if (Number(t.points) >= 1000) give(t.studentId, 'points_1000');
    }

    if (!earned.size) return 0;
    const have = await this.db
      .select({ studentId: studentBadges.studentId, badge: studentBadges.badge })
      .from(studentBadges)
      .where(inArray(studentBadges.studentId, [...earned.keys()]));
    const had = new Set(have.map((h) => `${h.studentId}:${h.badge}`));
    const fresh: Array<{ studentId: number; badge: BadgeKey; detail: string | null }> = [];
    for (const [studentId, m] of earned)
      for (const [badge, detail] of m)
        if (!had.has(`${studentId}:${badge}`)) fresh.push({ studentId, badge, detail });
    if (!fresh.length) return 0;
    const today = this.today();
    await this.db
      .insert(studentBadges)
      .ignore()
      .values(fresh.map((f) => ({ ...f, earnedOn: today, createdAt: this.s.now() })));

    if ((await this.s.settings.get('engagement')).badgeAlerts) {
      const names = await this.db
        .select({ id: students.id, name: students.name })
        .from(students)
        .where(inArray(students.id, [...new Set(fresh.map((f) => f.studentId))]));
      const nameOf = new Map(names.map((n) => [n.id, n.name]));
      for (const f of fresh) {
        const def = BADGE_DEFS[f.badge];
        await this.s.notifier.notify({
          template: 'badge.earned',
          params: {
            student: nameOf.get(f.studentId) ?? 'Your child',
            badge: `${def.emoji} ${def.label}`,
            reason: def.description,
          },
          userIds: await this.admissions.studentAudience([f.studentId]),
          channels: ['push'],
          source: `badge:${f.studentId}:${f.badge}`,
        });
      }
    }
    return fresh.length;
  }

  // ---------------- Leaderboards ----------------

  private async batchRow(batchId: number) {
    const [b] = await this.db
      .select({
        id: batches.id,
        name: batches.name,
        courseId: batches.courseId,
        course: courses.name,
      })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(eq(batches.id, batchId));
    if (!b) notFound('Batch');
    return b;
  }

  async board(
    batchId: number,
    scope: LeaderboardScope,
    date: string | undefined,
    viewer: Viewer,
    /** Staff looking at one student's boards see them even when families can't. */
    staffAsking = false,
  ): Promise<Leaderboard> {
    const b = await this.batchRow(batchId);
    const settings = await this.s.settings.get('engagement');
    const open = viewer.staff || staffAsking;
    if (!open && !settings.leaderboards) forbidden('Leaderboards are switched off.');
    if (!open && scope === 'course' && !settings.crossBatch)
      forbidden('Leaderboards across batches are switched off.');
    const week = weekOf(date ?? this.today());

    const roster = await this.db
      .selectDistinct({ id: students.id, name: students.name, hide: leaderboardSettings.hideName })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .leftJoin(leaderboardSettings, eq(leaderboardSettings.studentId, students.id))
      .where(
        and(
          eq(enrollments.status, 'active'),
          eq(students.status, 'active'),
          scope === 'batch' ? eq(enrollments.batchId, batchId) : eq(batches.courseId, b.courseId),
        ),
      );
    const ids = roster.map((r) => r.id);
    const [points, badgeCounts] = ids.length
      ? await Promise.all([
          this.db
            .select({ id: pointsLedger.studentId, n: sql<string>`sum(${pointsLedger.points})` })
            .from(pointsLedger)
            .where(
              and(
                inArray(pointsLedger.studentId, ids),
                gte(pointsLedger.day, week.from),
                sql`${pointsLedger.day} <= ${week.to}`,
              ),
            )
            .groupBy(pointsLedger.studentId),
          this.db
            .select({ id: studentBadges.studentId, n: sql<string>`count(*)` })
            .from(studentBadges)
            .where(inArray(studentBadges.studentId, ids))
            .groupBy(studentBadges.studentId),
        ])
      : [[], []];
    const pts = new Map(points.map((p) => [p.id, Number(p.n)]));
    const bdg = new Map(badgeCounts.map((p) => [p.id, Number(p.n)]));
    const mine = new Set(viewer.staff ? [] : viewer.studentIds);
    const ranked = rankByPoints(
      roster
        .map((r) => ({ ...r, points: pts.get(r.id) ?? 0 }))
        .sort((x, y) => x.name.localeCompare(y.name)),
    );
    const rowOf = (r: (typeof ranked)[number]): LeaderboardRow => {
      const isMe = mine.has(r.id);
      if (viewer.staff)
        return {
          rank: r.rank,
          studentId: r.id,
          name: r.name,
          points: r.points,
          isMe: false,
          hidden: !!r.hide,
          badges: bdg.get(r.id) ?? 0,
        };
      const hidden = !isMe && !!r.hide;
      return {
        rank: r.rank,
        studentId: hidden ? null : r.id,
        name: isMe ? r.name : hidden ? 'A student' : shortName(r.name),
        points: r.points,
        isMe,
        badges: bdg.get(r.id) ?? 0,
      };
    };
    const rows = viewer.staff ? ranked.map(rowOf) : ranked.slice(0, TOP).map(rowOf);
    const meRanked = viewer.staff ? undefined : ranked.find((r) => mine.has(r.id));
    const me = meRanked && !rows.some((r) => r.isMe) ? rowOf(meRanked) : null;
    return {
      scope,
      title: scope === 'batch' ? b.name : `${b.course}, all batches`,
      batchId,
      courseId: b.courseId,
      week,
      rows,
      me,
      total: ranked.length,
    };
  }

  // ---------------- One student ----------------

  async student(studentId: number, viewer: Viewer): Promise<StudentEngagement> {
    const [st] = await this.db
      .select({ id: students.id, name: students.name, hide: leaderboardSettings.hideName })
      .from(students)
      .leftJoin(leaderboardSettings, eq(leaderboardSettings.studentId, students.id))
      .where(eq(students.id, studentId));
    if (!st) notFound('Student');
    const today = this.today();
    const week = weekOf(today);
    const [[sums], badges, recent, practice, batchRows, settings] = await Promise.all([
      this.db
        .select({
          total: sql<string>`coalesce(sum(${pointsLedger.points}), 0)`,
          week: sql<string>`coalesce(sum(case when ${pointsLedger.day} between ${week.from} and ${week.to} then ${pointsLedger.points} end), 0)`,
        })
        .from(pointsLedger)
        .where(eq(pointsLedger.studentId, studentId)),
      this.db
        .select()
        .from(studentBadges)
        .where(eq(studentBadges.studentId, studentId))
        .orderBy(desc(studentBadges.earnedOn)),
      this.db
        .select()
        .from(pointsLedger)
        .where(eq(pointsLedger.studentId, studentId))
        .orderBy(desc(pointsLedger.day), desc(pointsLedger.id))
        .limit(20),
      this.practiceDays(null, [studentId]),
      this.db
        .select({ batchId: enrollments.batchId, courseId: batches.courseId })
        .from(enrollments)
        .innerJoin(batches, eq(batches.id, enrollments.batchId))
        .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active'))),
      this.s.settings.get('engagement'),
    ]);
    const { current, best } = streaks([...(practice.get(studentId) ?? [])], today);
    const boards: Leaderboard[] = [];
    if (settings.leaderboards || viewer.staff) {
      const as: Viewer = { staff: false, studentIds: [studentId] };
      const courses = new Set<number>();
      for (const b of batchRows) {
        boards.push(await this.board(b.batchId, 'batch', today, as, viewer.staff));
        if ((settings.crossBatch || viewer.staff) && !courses.has(b.courseId)) {
          courses.add(b.courseId);
          boards.push(await this.board(b.batchId, 'course', today, as, viewer.staff));
        }
      }
    }
    return {
      studentId,
      name: st.name,
      hideName: !!st.hide,
      totalPoints: Number(sums?.total ?? 0),
      weekPoints: Number(sums?.week ?? 0),
      streak: current,
      bestStreak: best,
      badges: badges.map((b): EarnedBadge => ({
        badge: b.badge,
        earnedOn: b.earnedOn,
        detail: b.detail,
      })),
      recent: recent.map((r) => ({
        id: r.id,
        reason: r.reason,
        points: r.points,
        day: r.day,
        detail: r.detail,
      })),
      boards,
    };
  }

  async setHideName(studentId: number, hideName: boolean, by: number) {
    await this.db
      .insert(leaderboardSettings)
      .values({ studentId, hideName, updatedBy: by })
      .onDuplicateKeyUpdate({ set: { hideName, updatedBy: by } });
  }

  /** Badges earned across the institute lately, for the staff page. */
  async recentBadges(limit = 12) {
    const rows = await this.db
      .select({
        studentId: studentBadges.studentId,
        name: students.name,
        badge: studentBadges.badge,
        earnedOn: studentBadges.earnedOn,
        detail: studentBadges.detail,
      })
      .from(studentBadges)
      .innerJoin(students, eq(students.id, studentBadges.studentId))
      .orderBy(desc(studentBadges.earnedOn), desc(studentBadges.createdAt))
      .limit(limit);
    return rows;
  }
}
