import {
  istDate,
  NOTICE_AUDIENCE_LABELS,
  type Notice,
  type NoticeForMe,
  type NoticeInput,
} from '@coaching/types';
import { and, desc, eq, inArray, isNull, or, gte, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batches,
  courses,
  guardians,
  notices,
  noticeRecipients,
  notificationLogs,
  studentGuardians,
  students,
  users,
} from '../../db/schema';
import { conflict, notFound } from '../../http';
import type { FileReader, FilesService } from '../files/service';

type Row = typeof notices.$inferSelect;

/** Notices to everyone, families, staff, batches or courses, sent by push, WhatsApp or SMS. */
export class NoticesService {
  constructor(
    private readonly s: Services,
    private readonly files: FilesService,
  ) {
    files.access.notice = (id, who) => this.canRead(id, who);
  }

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  private async canRead(id: number, who: FileReader) {
    if (who.isStaff) return true;
    const [r] = await this.db
      .select({ id: noticeRecipients.userId })
      .from(noticeRecipients)
      .where(and(eq(noticeRecipients.noticeId, id), eq(noticeRecipients.userId, who.userId)));
    return Boolean(r);
  }

  /** Users of active students (and their parents) matching a condition on students. */
  private async families(where: SQL | undefined, toStudents: boolean, toParents: boolean) {
    const rows = await this.db
      .select({ studentUser: students.userId, guardianUser: guardians.userId })
      .from(students)
      .leftJoin(studentGuardians, eq(studentGuardians.studentId, students.id))
      .leftJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(and(eq(students.status, 'active'), where));
    const ids = new Set<number>();
    for (const r of rows) {
      if (toStudents && r.studentUser) ids.add(r.studentUser);
      if (toParents && r.guardianUser) ids.add(r.guardianUser);
    }
    return ids;
  }

  async recipients(n: NoticeInput): Promise<number[]> {
    const ids = new Set<number>();
    const add = (set: Iterable<number>) => {
      for (const id of set) ids.add(id);
    };
    if (n.audience === 'staff' || n.audience === 'everyone') {
      const staff = await this.db
        .select({ id: users.id })
        .from(users)
        .where(
          and(eq(users.isActive, true), inArray(users.role, ['owner', 'front_desk', 'teacher'])),
        );
      add(staff.map((u) => u.id));
    }
    if (n.audience === 'everyone') add(await this.families(undefined, true, true));
    if (n.audience === 'families') add(await this.families(undefined, n.toStudents, n.toParents));
    let batchIds: number[] = [];
    if (n.audience === 'batches') batchIds = n.batchIds;
    if (n.audience === 'courses') {
      const rows = await this.db
        .select({ id: batches.id })
        .from(batches)
        .where(and(inArray(batches.courseId, n.courseIds), eq(batches.isActive, true)));
      batchIds = rows.map((r) => r.id);
    }
    if (batchIds.length) {
      add(
        await this.families(
          sql`${students.id} in (select student_id from enrollments where status = 'active' and batch_id in (${sql.join(batchIds, sql`, `)}))`,
          n.toStudents,
          n.toParents,
        ),
      );
    }
    // Only accounts that can sign in hear about it.
    if (!ids.size) return [];
    const active = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, [...ids]), eq(users.isActive, true)));
    return active.map((u) => u.id);
  }

  async send(n: NoticeInput, by: number): Promise<Notice> {
    const userIds = await this.recipients(n);
    if (!userIds.length) conflict('No one with an account matches this audience yet.');
    const [row] = await this.db
      .insert(notices)
      .values({
        title: n.title,
        body: n.body,
        audience: n.audience,
        batchIds: n.audience === 'batches' ? n.batchIds : [],
        courseIds: n.audience === 'courses' ? n.courseIds : [],
        toStudents: n.toStudents,
        toParents: n.toParents,
        channels: n.channels,
        pinned: n.pinned,
        expiresOn: n.expiresOn,
        createdBy: by,
        createdAt: this.s.now(),
      })
      .$returningId();
    const id = row!.id;
    for (let i = 0; i < userIds.length; i += 500) {
      await this.db
        .insert(noticeRecipients)
        .values(userIds.slice(i, i + 500).map((userId) => ({ noticeId: id, userId })));
    }
    await this.files.attach('notice', id, n.fileIds, by);
    const institute = await this.s.settings.get('institute');
    await this.s.notifier.notify({
      template: 'notice.general',
      params: { title: n.title, body: n.body, institute: institute.name },
      userIds,
      channels: n.channels,
      source: `notice:${id}`,
    });
    return this.get(id);
  }

  private async labelFor(r: Row): Promise<string> {
    let who: string = NOTICE_AUDIENCE_LABELS[r.audience];
    if (r.audience === 'batches' && r.batchIds.length) {
      const rows = await this.db
        .select({ name: batches.name })
        .from(batches)
        .where(inArray(batches.id, r.batchIds));
      who = rows.map((x) => x.name).join(', ');
    }
    if (r.audience === 'courses' && r.courseIds.length) {
      const rows = await this.db
        .select({ name: courses.name })
        .from(courses)
        .where(inArray(courses.id, r.courseIds));
      who = rows.map((x) => x.name).join(', ');
    }
    if (r.audience === 'staff' || r.audience === 'everyone') return who;
    const fam =
      r.toStudents && r.toParents ? 'students and parents' : r.toStudents ? 'students' : 'parents';
    return r.audience === 'families' ? `All ${fam}` : `${who} · ${fam}`;
  }

  private async hydrate(rows: Row[]): Promise<Notice[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [counts, delivery, creators, fileMap] = await Promise.all([
      this.db
        .select({
          id: noticeRecipients.noticeId,
          n: sql<number>`count(*)`,
          reads: sql<number>`sum(${noticeRecipients.readAt} is not null)`,
        })
        .from(noticeRecipients)
        .where(inArray(noticeRecipients.noticeId, ids))
        .groupBy(noticeRecipients.noticeId),
      this.db
        .select({
          source: notificationLogs.source,
          status: notificationLogs.status,
          n: sql<number>`count(*)`,
        })
        .from(notificationLogs)
        .where(
          inArray(
            notificationLogs.source,
            ids.map((i) => `notice:${i}`),
          ),
        )
        .groupBy(notificationLogs.source, notificationLogs.status),
      this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, [...new Set(rows.map((r) => r.createdBy ?? 0))])),
      this.files.refsFor('notice', ids),
    ]);
    const out: Notice[] = [];
    for (const r of rows) {
      const c = counts.find((x) => x.id === r.id);
      const d = { queued: 0, sent: 0, failed: 0, skipped: 0 };
      for (const x of delivery.filter((x) => x.source === `notice:${r.id}`)) {
        if (x.status in d) d[x.status as keyof typeof d] += Number(x.n);
      }
      out.push({
        id: r.id,
        title: r.title,
        body: r.body,
        audience: r.audience,
        audienceLabel: await this.labelFor(r),
        batchIds: r.batchIds,
        courseIds: r.courseIds,
        toStudents: r.toStudents,
        toParents: r.toParents,
        channels: r.channels as Notice['channels'],
        pinned: r.pinned,
        expiresOn: r.expiresOn,
        files: fileMap.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
        createdByName: creators.find((u) => u.id === r.createdBy)?.name ?? null,
        recipients: Number(c?.n ?? 0),
        reads: Number(c?.reads ?? 0),
        delivery: d,
      });
    }
    return out;
  }

  async list(): Promise<Notice[]> {
    const rows = await this.db.select().from(notices).orderBy(desc(notices.createdAt)).limit(200);
    return this.hydrate(rows);
  }

  async get(id: number): Promise<Notice> {
    const [r] = await this.db.select().from(notices).where(eq(notices.id, id));
    if (!r) notFound('Notice');
    const [n] = await this.hydrate([r]);
    return n!;
  }

  async setPinned(id: number, pinned: boolean) {
    await this.get(id);
    await this.db.update(notices).set({ pinned }).where(eq(notices.id, id));
    return this.get(id);
  }

  /** Takes a notice off the apps. Messages already sent can't be recalled. */
  async remove(id: number, by: number) {
    const n = await this.get(id);
    await this.files.attach('notice', id, [], by);
    await this.db.delete(notices).where(eq(notices.id, id));
    return n;
  }

  async mine(userId: number): Promise<{ items: NoticeForMe[]; unread: number }> {
    const rows = await this.db
      .select({ n: notices, readAt: noticeRecipients.readAt, by: users.name })
      .from(noticeRecipients)
      .innerJoin(notices, eq(notices.id, noticeRecipients.noticeId))
      .leftJoin(users, eq(users.id, notices.createdBy))
      .where(
        and(
          eq(noticeRecipients.userId, userId),
          or(isNull(notices.expiresOn), gte(notices.expiresOn, this.today())),
        ),
      )
      .orderBy(desc(notices.pinned), desc(notices.createdAt))
      .limit(100);
    const fileMap = await this.files.refsFor(
      'notice',
      rows.map((r) => r.n.id),
    );
    const items = rows.map((r) => ({
      id: r.n.id,
      title: r.n.title,
      body: r.n.body,
      pinned: r.n.pinned,
      files: fileMap.get(r.n.id) ?? [],
      createdAt: r.n.createdAt.toISOString(),
      createdByName: r.by,
      read: r.readAt !== null,
    }));
    return { items, unread: items.filter((i) => !i.read).length };
  }

  async markRead(id: number, userId: number) {
    await this.db
      .update(noticeRecipients)
      .set({ readAt: this.s.now() })
      .where(
        and(
          eq(noticeRecipients.noticeId, id),
          eq(noticeRecipients.userId, userId),
          isNull(noticeRecipients.readAt),
        ),
      );
  }
}
