import {
  ENQUIRY_STATUSES,
  formatIndianMobile,
  istDate,
  type ChildSummary,
  type Demo,
  type Enquiry,
  type EnquiryDetail,
  type EnquiryStatus,
  type FollowUp,
  type FunnelReport,
  type Guardian,
  type LeadSource,
  type NewLogin,
  type Page,
  type Student,
  type StudentListItem,
  type admissionBodySchema,
  type enquiryQuerySchema,
  type studentQuerySchema,
} from '@coaching/types';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  like,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Services } from '../../core/services';
import { nextSequence } from '../../core/sequence';
import { issueOneTimePassword } from '../../users/accounts';
import {
  batches,
  classSessions,
  courses,
  demoBookings,
  enquiries,
  enquiryFollowUps,
  enrollments,
  guardians,
  studentGuardians,
  students,
  subjects,
  users,
} from '../../db/schema';
import { badRequest, conflict, notFound } from '../../http';
import { enquiryInCentres, studentInCentres } from '../centres/service';

type AdmissionInput = z.infer<typeof admissionBodySchema>;
type EnquiryQuery = z.infer<typeof enquiryQuerySchema>;
type StudentQuery = z.infer<typeof studentQuerySchema>;

const OPEN = ['new', 'contacted', 'demo_booked', 'demo_done', 'negotiating'] as const;

export class AdmissionsService {
  constructor(private readonly s: Services) {}

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  // ---------------- Who belongs where ----------------

  /** Students with an active enrolment in the batch, plus their guardians. */
  async batchAudience(batchId: number): Promise<number[]> {
    return this.audienceFor(sql`${enrollments.batchId} = ${batchId}`);
  }

  async studentAudience(studentIds: number[]): Promise<number[]> {
    if (!studentIds.length) return [];
    return this.audienceFor(inArray(students.id, studentIds), false);
  }

  private async audienceFor(where: SQL, viaEnrollment = true): Promise<number[]> {
    const base = this.db
      .select({ studentUser: students.userId, guardianUser: guardians.userId })
      .from(students)
      .leftJoin(studentGuardians, eq(studentGuardians.studentId, students.id))
      .leftJoin(guardians, eq(guardians.id, studentGuardians.guardianId));
    const rows = viaEnrollment
      ? await base
          .innerJoin(enrollments, eq(enrollments.studentId, students.id))
          .where(and(where, eq(enrollments.status, 'active'), eq(students.status, 'active')))
      : await base.where(where);
    const ids = new Set<number>();
    for (const r of rows) {
      if (r.studentUser) ids.add(r.studentUser);
      if (r.guardianUser) ids.add(r.guardianUser);
    }
    return [...ids];
  }

  /** Student ids a signed-in student or parent may see. */
  async myStudentIds(userId: number, role: string): Promise<number[]> {
    if (role === 'student') {
      const rows = await this.db
        .select({ id: students.id })
        .from(students)
        .where(eq(students.userId, userId));
      return rows.map((r) => r.id);
    }
    if (role === 'parent') {
      const rows = await this.db
        .select({ id: studentGuardians.studentId })
        .from(studentGuardians)
        .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
        .where(eq(guardians.userId, userId));
      return rows.map((r) => r.id);
    }
    return [];
  }

  /** Students in a batch on a given date, including any who have since left it. */
  async rosterFor(batchId: number, date: string) {
    return this.db
      .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(
        and(
          eq(enrollments.batchId, batchId),
          eq(students.status, 'active'),
          sql`${enrollments.startsOn} <= ${date}`,
          sql`(${enrollments.endsOn} is null or ${enrollments.endsOn} >= ${date})`,
          inArray(enrollments.status, ['active', 'completed', 'dropped']),
        ),
      )
      .orderBy(students.name);
  }

  async myBatchIds(userId: number, role: string, onlyBatchId?: number): Promise<number[]> {
    const ids = await this.myStudentIds(userId, role);
    if (!ids.length) return [];
    const rows = await this.db
      .selectDistinct({ batchId: enrollments.batchId })
      .from(enrollments)
      .where(and(inArray(enrollments.studentId, ids), eq(enrollments.status, 'active')));
    const batchIds = rows.map((r) => r.batchId);
    return onlyBatchId ? batchIds.filter((b) => b === onlyBatchId) : batchIds;
  }

  async studentCounts(batchIds: number[]): Promise<Map<number, number>> {
    if (!batchIds.length) return new Map();
    const rows = await this.db
      .select({ batchId: enrollments.batchId, n: sql<number>`count(*)` })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(
        and(
          inArray(enrollments.batchId, batchIds),
          eq(enrollments.status, 'active'),
          eq(students.status, 'active'),
        ),
      )
      .groupBy(enrollments.batchId);
    return new Map(rows.map((r) => [r.batchId, Number(r.n)]));
  }

  async children(userId: number, role: string): Promise<ChildSummary[]> {
    const ids = await this.myStudentIds(userId, role);
    if (!ids.length) return [];
    const rows = await this.db
      .select({
        id: students.id,
        name: students.name,
        admissionNo: students.admissionNo,
        classLevel: students.classLevel,
      })
      .from(students)
      .where(inArray(students.id, ids))
      .orderBy(asc(students.name));
    const batchRows = await this.batchesFor(ids);
    return rows.map((r) => ({ ...r, batches: batchRows.get(r.id) ?? [] }));
  }

  private async batchesFor(studentIds: number[]) {
    const map = new Map<number, Array<{ id: number; name: string }>>();
    if (!studentIds.length) return map;
    const rows = await this.db
      .select({ studentId: enrollments.studentId, id: batches.id, name: batches.name })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(and(inArray(enrollments.studentId, studentIds), eq(enrollments.status, 'active')))
      .orderBy(asc(batches.name));
    for (const r of rows) {
      const list = map.get(r.studentId) ?? [];
      list.push({ id: r.id, name: r.name });
      map.set(r.studentId, list);
    }
    return map;
  }

  // ---------------- Admission ----------------

  async checkCapacity(batchIds: number[], allowOver: boolean) {
    if (!batchIds.length) return;
    const rows = await this.db.select().from(batches).where(inArray(batches.id, batchIds));
    if (rows.length !== new Set(batchIds).size) badRequest('Batch not found.');
    const counts = await this.studentCounts(batchIds);
    for (const b of rows) {
      if (!b.isActive) badRequest(`${b.name} is closed.`);
      if (allowOver) continue;
      if ((counts.get(b.id) ?? 0) + 1 > b.capacity) {
        conflict(`${b.name} is full (${b.capacity} seats). Admit anyway to go over.`);
      }
    }
  }

  /**
   * Admits a student: creates the logins (or reuses a parent's for siblings), the profile,
   * the guardian links and enrolments, and closes the enquiry. One transaction.
   */
  async admit(input: AdmissionInput): Promise<{ studentId: number; logins: NewLogin[] }> {
    await this.checkCapacity(input.batchIds, input.allowOverCapacity);
    const guardianPhones = input.guardians.map((g) => g.phone);
    if (input.student.phone && guardianPhones.includes(input.student.phone)) {
      badRequest(
        "The student's own number must differ from the parents'. Leave it empty if they share a phone.",
      );
    }
    if (input.enquiryId) {
      const [enq] = await this.db.select().from(enquiries).where(eq(enquiries.id, input.enquiryId));
      if (!enq) badRequest('Enquiry not found.');
      if (enq.status === 'converted') conflict('This enquiry has already been admitted.');
    }
    const year = this.today().slice(0, 4);
    const now = this.s.now();

    const logins: NewLogin[] = [];
    const studentId = await this.db.transaction(async (tx) => {
      let studentUserId: number | null = null;
      if (input.student.phone) {
        const [existing] = await tx
          .select()
          .from(users)
          .where(eq(users.phone, input.student.phone));
        if (existing) {
          const [linked] = await tx
            .select({ id: students.id })
            .from(students)
            .where(eq(students.userId, existing.id));
          if (existing.role !== 'student' || linked) {
            conflict(
              `${formatIndianMobile(input.student.phone)} is already used by ${existing.name}. Use another number or leave it empty.`,
            );
          }
          studentUserId = existing.id;
        } else {
          const { oneTimePassword, passwordHash } = await issueOneTimePassword();
          const [u] = await tx
            .insert(users)
            .values({
              name: input.student.name,
              phone: input.student.phone,
              role: 'student',
              passwordHash,
              mustChangePassword: true,
            })
            .$returningId();
          studentUserId = u!.id;
          logins.push({
            userId: u!.id,
            name: input.student.name,
            role: 'student',
            phone: input.student.phone,
            oneTimePassword,
          });
        }
      }

      const seq = await nextSequence(tx as never, `admission:${year}`);
      const admissionNo = `ADM-${year}-${String(seq).padStart(4, '0')}`;
      const { phone: _phone, ...profile } = input.student;
      const [st] = await tx
        .insert(students)
        .values({
          ...profile,
          userId: studentUserId,
          admissionNo,
          joinedOn: input.joinedOn,
          enquiryId: input.enquiryId,
          consentWhatsapp: input.consents.whatsapp,
          consentPhoto: input.consents.photo,
          consentData: true,
          consentRecordedAt: now,
        })
        .$returningId();
      const studentId = st!.id;

      const anyPrimary = input.guardians.some((g) => g.isPrimary);
      for (const [i, g] of input.guardians.entries()) {
        const { guardianId, login } = await this.findOrCreateGuardian(tx as never, g);
        if (login) logins.push(login);
        await tx.insert(studentGuardians).values({
          studentId,
          guardianId,
          relation: g.relation,
          isPrimary: anyPrimary ? g.isPrimary : i === 0,
        });
      }

      if (input.batchIds.length) {
        await tx.insert(enrollments).values(
          [...new Set(input.batchIds)].map((batchId) => ({
            studentId,
            batchId,
            startsOn: input.joinedOn,
          })),
        );
      }

      if (input.enquiryId) {
        await tx
          .update(enquiries)
          .set({ status: 'converted', studentId, nextFollowUpOn: null })
          .where(eq(enquiries.id, input.enquiryId));
      }
      return studentId;
    });
    return { studentId, logins };
  }

  /**
   * Reuses a parent's login when they already have a child here (siblings); otherwise makes one,
   * with a one-time password returned as `login`.
   */
  async findOrCreateGuardian(
    tx: typeof this.s.db,
    g: { name: string; phone: string; email: string | null; occupation: string | null },
  ): Promise<{ guardianId: number; login: NewLogin | null }> {
    const [existing] = await tx.select().from(users).where(eq(users.phone, g.phone));
    let userId: number;
    let login: NewLogin | null = null;
    if (existing) {
      if (existing.role !== 'parent') {
        conflict(
          `${formatIndianMobile(g.phone)} belongs to ${existing.name}, who is not a parent account. Use another number.`,
        );
      }
      userId = existing.id;
    } else {
      const { oneTimePassword, passwordHash } = await issueOneTimePassword();
      const [u] = await tx
        .insert(users)
        .values({
          name: g.name,
          phone: g.phone,
          role: 'parent',
          passwordHash,
          mustChangePassword: true,
        })
        .$returningId();
      userId = u!.id;
      login = { userId, name: g.name, role: 'parent', phone: g.phone, oneTimePassword };
    }
    const [guardian] = await tx.select().from(guardians).where(eq(guardians.userId, userId));
    if (guardian) {
      if (g.email || g.occupation) {
        await tx
          .update(guardians)
          .set({
            email: g.email ?? guardian.email,
            occupation: g.occupation ?? guardian.occupation,
          })
          .where(eq(guardians.id, guardian.id));
      }
      return { guardianId: guardian.id, login };
    }
    const [row] = await tx
      .insert(guardians)
      .values({ userId, email: g.email, occupation: g.occupation })
      .$returningId();
    return { guardianId: row!.id, login };
  }

  // ---------------- Students ----------------

  async listStudents(
    q: StudentQuery,
    scope: number[] | null = null,
  ): Promise<Page<StudentListItem>> {
    const where: SQL[] = [];
    if (scope) where.push(studentInCentres(students.id, scope));
    if (q.status) where.push(eq(students.status, q.status));
    if (q.q) {
      const needle = `%${q.q.replace(/[%_]/g, '')}%`;
      const digits = q.q.replace(/\D/g, '');
      const conds: SQL[] = [like(students.name, needle), like(students.admissionNo, needle)];
      if (digits.length >= 4) {
        conds.push(
          sql`${students.id} in (select sg.student_id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone like ${`%${digits}%`})`,
        );
        conds.push(
          sql`${students.userId} in (select id from users where phone like ${`%${digits}%`})`,
        );
      }
      where.push(or(...conds)!);
    }
    if (q.batchId || q.courseId) {
      const sub = this.db
        .select({ id: enrollments.studentId })
        .from(enrollments)
        .innerJoin(batches, eq(batches.id, enrollments.batchId))
        .where(
          and(
            eq(enrollments.status, 'active'),
            q.batchId ? eq(enrollments.batchId, q.batchId) : undefined,
            q.courseId ? eq(batches.courseId, q.courseId) : undefined,
          ),
        );
      where.push(inArray(students.id, sub));
    }
    const filter = where.length ? and(...where) : undefined;
    const [{ total }] = (await this.db
      .select({ total: sql<number>`count(*)` })
      .from(students)
      .where(filter)) as [{ total: number }];
    const rows = await this.db
      .select({
        id: students.id,
        admissionNo: students.admissionNo,
        name: students.name,
        phone: users.phone,
        classLevel: students.classLevel,
        status: students.status,
        joinedOn: students.joinedOn,
      })
      .from(students)
      .leftJoin(users, eq(users.id, students.userId))
      .where(filter)
      .orderBy(asc(students.name))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const ids = rows.map((r) => r.id);
    const batchMap = await this.batchesFor(ids);
    const primary = ids.length
      ? await this.db
          .select({ studentId: studentGuardians.studentId, name: users.name, phone: users.phone })
          .from(studentGuardians)
          .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
          .innerJoin(users, eq(users.id, guardians.userId))
          .where(
            and(inArray(studentGuardians.studentId, ids), eq(studentGuardians.isPrimary, true)),
          )
      : [];
    return {
      items: rows.map((r) => {
        const p = primary.find((x) => x.studentId === r.id);
        return {
          ...r,
          batches: batchMap.get(r.id) ?? [],
          primaryGuardian: p ? { name: p.name, phone: p.phone } : null,
        };
      }),
      total: Number(total),
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async getStudent(id: number): Promise<Student> {
    const [row] = await this.db
      .select({ s: students, phone: users.phone })
      .from(students)
      .leftJoin(users, eq(users.id, students.userId))
      .where(eq(students.id, id));
    if (!row) notFound('Student');
    const s = row.s;
    const guardianRows = await this.db
      .select({
        id: guardians.id,
        userId: guardians.userId,
        name: users.name,
        phone: users.phone,
        relation: studentGuardians.relation,
        email: guardians.email,
        occupation: guardians.occupation,
        isPrimary: studentGuardians.isPrimary,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(users, eq(users.id, guardians.userId))
      .where(eq(studentGuardians.studentId, id))
      .orderBy(desc(studentGuardians.isPrimary), asc(users.name));
    const enrollmentRows = await this.db
      .select({
        id: enrollments.id,
        batchId: enrollments.batchId,
        batchName: batches.name,
        courseName: courses.name,
        startsOn: enrollments.startsOn,
        endsOn: enrollments.endsOn,
        status: enrollments.status,
      })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(eq(enrollments.studentId, id))
      .orderBy(desc(enrollments.startsOn));
    return {
      id: s.id,
      userId: s.userId,
      admissionNo: s.admissionNo,
      name: s.name,
      phone: row.phone,
      dob: s.dob,
      gender: s.gender,
      classLevel: s.classLevel,
      school: s.school,
      board: s.board,
      address: s.address,
      city: s.city,
      pincode: s.pincode,
      bloodGroup: s.bloodGroup,
      medicalNotes: s.medicalNotes,
      centreId: s.centreId,
      status: s.status,
      joinedOn: s.joinedOn,
      leftOn: s.leftOn,
      enquiryId: s.enquiryId,
      consents: {
        whatsapp: s.consentWhatsapp,
        photo: s.consentPhoto,
        dataProcessing: s.consentData,
        recordedAt: s.consentRecordedAt?.toISOString() ?? null,
      },
      guardians: guardianRows as Guardian[],
      enrollments: enrollmentRows,
    };
  }

  // ---------------- Enquiries ----------------

  private enquirySelect() {
    return this.db
      .select({
        e: enquiries,
        courseName: courses.name,
        assignedName: users.name,
      })
      .from(enquiries)
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .leftJoin(users, eq(users.id, enquiries.assignedTo));
  }

  private toEnquiry(r: {
    e: typeof enquiries.$inferSelect;
    courseName: string | null;
    assignedName: string | null;
  }): Enquiry {
    const e = r.e;
    return {
      id: e.id,
      studentName: e.studentName,
      parentName: e.parentName,
      phone: e.phone,
      altPhone: e.altPhone,
      email: e.email,
      classLevel: e.classLevel,
      school: e.school,
      courseId: e.courseId,
      courseName: r.courseName,
      centreId: e.centreId,
      source: e.source as LeadSource,
      referredBy: e.referredBy,
      status: e.status,
      lostReason: e.lostReason,
      assignedTo: e.assignedTo,
      assignedName: r.assignedName,
      nextFollowUpOn: e.nextFollowUpOn,
      lastContactAt: e.lastContactAt?.toISOString() ?? null,
      notes: e.notes,
      studentId: e.studentId,
      createdAt: e.createdAt.toISOString(),
    };
  }

  async listEnquiries(
    q: EnquiryQuery,
    meId: number,
    scope: number[] | null = null,
  ): Promise<Page<Enquiry> & { counts: Record<string, number> }> {
    const where: SQL[] = [];
    if (scope) where.push(enquiryInCentres(scope));
    if (q.status === 'open') where.push(inArray(enquiries.status, [...OPEN]));
    else if (q.status) where.push(eq(enquiries.status, q.status));
    if (q.assignedTo)
      where.push(eq(enquiries.assignedTo, q.assignedTo === 'me' ? meId : q.assignedTo));
    if (q.source) where.push(eq(enquiries.source, q.source));
    if (q.courseId) where.push(eq(enquiries.courseId, q.courseId));
    const today = this.today();
    if (q.due === 'today') {
      where.push(lte(enquiries.nextFollowUpOn, today), inArray(enquiries.status, [...OPEN]));
    } else if (q.due === 'overdue') {
      where.push(lt(enquiries.nextFollowUpOn, today), inArray(enquiries.status, [...OPEN]));
    }
    if (q.q) {
      const needle = `%${q.q.replace(/[%_]/g, '')}%`;
      const digits = q.q.replace(/\D/g, '');
      const conds: SQL[] = [
        like(enquiries.studentName, needle),
        like(enquiries.parentName, needle),
      ];
      if (digits.length >= 4) conds.push(like(enquiries.phone, `%${digits}%`));
      where.push(or(...conds)!);
    }
    const filter = where.length ? and(...where) : undefined;
    const [{ total }] = (await this.db
      .select({ total: sql<number>`count(*)` })
      .from(enquiries)
      .where(filter)) as [{ total: number }];
    const rows = await this.enquirySelect()
      .where(filter)
      .orderBy(
        sql`${enquiries.nextFollowUpOn} is null`,
        asc(enquiries.nextFollowUpOn),
        desc(enquiries.createdAt),
      )
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const countRows = await this.db
      .select({ status: enquiries.status, n: sql<number>`count(*)` })
      .from(enquiries)
      .groupBy(enquiries.status);
    const [{ due }] = (await this.db
      .select({ due: sql<number>`count(*)` })
      .from(enquiries)
      .where(and(lte(enquiries.nextFollowUpOn, today), inArray(enquiries.status, [...OPEN])))) as [
      { due: number },
    ];
    const counts: Record<string, number> = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, 0]));
    for (const c of countRows) counts[c.status] = Number(c.n);
    counts.open = OPEN.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
    counts.due = Number(due);
    return {
      items: rows.map((r) => this.toEnquiry(r)),
      total: Number(total),
      page: q.page,
      pageSize: q.pageSize,
      counts,
    };
  }

  async getEnquiry(id: number): Promise<EnquiryDetail> {
    const [row] = await this.enquirySelect().where(eq(enquiries.id, id));
    if (!row) notFound('Enquiry');
    const e = this.toEnquiry(row);
    const followUps: FollowUp[] = (
      await this.db
        .select({
          id: enquiryFollowUps.id,
          channel: enquiryFollowUps.channel,
          outcome: enquiryFollowUps.outcome,
          byName: users.name,
          nextFollowUpOn: enquiryFollowUps.nextFollowUpOn,
          createdAt: enquiryFollowUps.createdAt,
        })
        .from(enquiryFollowUps)
        .leftJoin(users, eq(users.id, enquiryFollowUps.byUserId))
        .where(eq(enquiryFollowUps.enquiryId, id))
        .orderBy(desc(enquiryFollowUps.createdAt), desc(enquiryFollowUps.id))
    ).map((f) => ({
      ...f,
      channel: f.channel as FollowUp['channel'],
      createdAt: f.createdAt.toISOString(),
    }));
    const demos = await this.demosFor(eq(demoBookings.enquiryId, id));
    return { ...e, followUps, demos, duplicates: await this.duplicates(e.phone, id) };
  }

  async demosFor(where: SQL): Promise<Demo[]> {
    return this.db
      .select({
        id: demoBookings.id,
        enquiryId: demoBookings.enquiryId,
        sessionId: demoBookings.sessionId,
        date: classSessions.date,
        startTime: classSessions.startTime,
        batchName: batches.name,
        subjectName: subjects.name,
        status: demoBookings.status,
        feedback: demoBookings.feedback,
      })
      .from(demoBookings)
      .innerJoin(classSessions, eq(classSessions.id, demoBookings.sessionId))
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .where(where)
      .orderBy(desc(classSessions.date));
  }

  /** Same number seen before: other enquiries, or a student or parent already here. */
  async duplicates(phone: string, exceptEnquiryId?: number) {
    const out: EnquiryDetail['duplicates'] = [];
    const enq = await this.db
      .select({ id: enquiries.id, name: enquiries.studentName, status: enquiries.status })
      .from(enquiries)
      .where(
        and(
          or(eq(enquiries.phone, phone), eq(enquiries.altPhone, phone)),
          exceptEnquiryId ? ne(enquiries.id, exceptEnquiryId) : undefined,
        ),
      )
      .limit(10);
    for (const e of enq) out.push({ kind: 'enquiry', ...e });
    const st = await this.db
      .selectDistinct({ id: students.id, name: students.name, status: students.status })
      .from(students)
      .leftJoin(studentGuardians, eq(studentGuardians.studentId, students.id))
      .leftJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(users, or(eq(users.id, students.userId), eq(users.id, guardians.userId)))
      .where(eq(users.phone, phone))
      .limit(10);
    for (const s of st) out.push({ kind: 'student', ...s });
    return out;
  }

  async funnel(from: string, to: string): Promise<FunnelReport> {
    const range = and(
      gte(enquiries.createdAt, new Date(`${from}T00:00:00+05:30`)),
      lt(enquiries.createdAt, new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000)),
    );
    const rows = await this.db
      .select({
        status: enquiries.status,
        source: enquiries.source,
        courseId: enquiries.courseId,
        courseName: courses.name,
        n: sql<number>`count(*)`,
      })
      .from(enquiries)
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .where(range)
      .groupBy(enquiries.status, enquiries.source, enquiries.courseId, courses.name);
    const byStatus = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, 0])) as Record<
      EnquiryStatus,
      number
    >;
    const bySource = new Map<string, { total: number; converted: number }>();
    const byCourse = new Map<
      string,
      { courseId: number | null; courseName: string | null; total: number; converted: number }
    >();
    let total = 0;
    for (const r of rows) {
      const n = Number(r.n);
      total += n;
      byStatus[r.status] += n;
      const src = bySource.get(r.source) ?? { total: 0, converted: 0 };
      src.total += n;
      if (r.status === 'converted') src.converted += n;
      bySource.set(r.source, src);
      const key = String(r.courseId);
      const c = byCourse.get(key) ?? {
        courseId: r.courseId,
        courseName: r.courseName,
        total: 0,
        converted: 0,
      };
      c.total += n;
      if (r.status === 'converted') c.converted += n;
      byCourse.set(key, c);
    }
    const demoRows = await this.db
      .select({ status: demoBookings.status, n: sql<number>`count(*)` })
      .from(demoBookings)
      .innerJoin(enquiries, eq(enquiries.id, demoBookings.enquiryId))
      .where(range)
      .groupBy(demoBookings.status);
    const attended = Number(demoRows.find((d) => d.status === 'attended')?.n ?? 0);
    const noShow = Number(demoRows.find((d) => d.status === 'no_show')?.n ?? 0);
    return {
      from,
      to,
      total,
      byStatus,
      bySource: [...bySource.entries()]
        .map(([source, v]) => ({ source: source as LeadSource, ...v }))
        .sort((a, b) => b.total - a.total),
      byCourse: [...byCourse.values()].sort((a, b) => b.total - a.total),
      conversionRate: total ? Math.round((byStatus.converted / total) * 1000) / 10 : 0,
      demoShowRate:
        attended + noShow ? Math.round((attended / (attended + noShow)) * 1000) / 10 : 0,
    };
  }

  /** Staff with follow-ups due today or earlier, for the morning reminder. */
  async dueFollowUpsByStaff(today: string) {
    const rows = await this.db
      .select({ userId: enquiries.assignedTo, n: sql<number>`count(*)` })
      .from(enquiries)
      .where(
        and(
          isNotNull(enquiries.assignedTo),
          lte(enquiries.nextFollowUpOn, today),
          inArray(enquiries.status, [...OPEN]),
        ),
      )
      .groupBy(enquiries.assignedTo);
    return rows.map((r) => ({ userId: r.userId!, count: Number(r.n) }));
  }
}
