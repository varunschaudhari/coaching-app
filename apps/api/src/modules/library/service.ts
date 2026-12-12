import {
  istDate,
  watchPercent,
  watermarkText,
  WATCHED_PERCENT,
  type Material,
  type MaterialInput,
  type MaterialViews,
  type MyLibrary,
  type MyMaterial,
  type VideoProgressInput,
} from '@coaching/types';
import { and, desc, eq, inArray, like, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batches,
  chapters,
  enrollments,
  materialBatches,
  materials,
  students,
  subjects,
  users,
  videoProgress,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { FileReader, FilesService } from '../files/service';
import type { Assigner } from '../homework/service';
import { VdoCipher } from './vdocipher';

type Row = typeof materials.$inferSelect;

/** What a player link may do: who watches, and for which student progress is saved. */
export interface PlayGrant {
  materialId: number;
  userId: number;
  /** Null for staff previews, which save no progress. */
  studentId: number | null;
}

export class LibraryService {
  readonly vdo: VdoCipher;

  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
    private readonly files: FilesService,
    vdo?: VdoCipher,
  ) {
    this.vdo = vdo ?? new VdoCipher(s.config);
    files.access.material = (id, who) => this.canRead(id, who);
  }

  private get db() {
    return this.s.db;
  }

  // ---------------- Access ----------------

  async row(id: number): Promise<Row> {
    const [m] = await this.db.select().from(materials).where(eq(materials.id, id));
    if (!m) notFound('Material');
    return m;
  }

  private async batchIdsOf(id: number) {
    const rows = await this.db
      .select({ id: materialBatches.batchId })
      .from(materialBatches)
      .where(eq(materialBatches.materialId, id));
    return rows.map((r) => r.id);
  }

  /** Teachers manage material for the batches they teach, and material they shared. */
  async checkAccess(m: { id: number; createdBy: number | null }, who: Assigner) {
    if (who.canManage || m.createdBy === who.id) return;
    if (who.role !== 'teacher') forbidden();
    const mine = await this.attendance.teacherBatchIds(who.id);
    const ids = await this.batchIdsOf(m.id);
    if (!ids.some((b) => mine.includes(b)))
      forbidden('This material is for batches you do not teach.');
  }

  /** Students and parents see published material shared with the student's batches. */
  private async canRead(id: number, who: FileReader) {
    if (who.isStaff) return true;
    const m = await this.row(id).catch(() => null);
    if (!m?.published) return false;
    const mine = await this.admissions.myBatchIds(who.userId, who.role);
    const ids = await this.batchIdsOf(id);
    return ids.some((b) => mine.includes(b));
  }

  /** Active batches of one student. */
  private async studentBatchIds(studentId: number) {
    const rows = await this.db
      .selectDistinct({ id: enrollments.batchId })
      .from(enrollments)
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));
    return rows.map((r) => r.id);
  }

  /** Which of the caller's children may watch this; throws if none. */
  async familyStudentFor(id: number, me: { id: number; role: string }, studentId?: number) {
    const m = await this.row(id);
    if (!m.published) notFound('Material');
    const mine = await this.admissions.myStudentIds(me.id, me.role);
    if (!mine.length) forbidden();
    const shared = await this.batchIdsOf(id);
    const candidates = studentId ? mine.filter((s) => s === studentId) : mine;
    for (const sid of candidates) {
      const b = await this.studentBatchIds(sid);
      if (b.some((x) => shared.includes(x))) return { material: m, studentId: sid };
    }
    forbidden('This material is not shared with your batch.');
  }

  // ---------------- Reading ----------------

  private async hydrate(rows: Row[], staff: boolean): Promise<Material[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const chapterIds = [...new Set(rows.map((r) => r.chapterId).filter((x): x is number => !!x))];
    const [links, subs, chaps, creators, fileMap, viewers] = await Promise.all([
      this.db
        .select({ m: materialBatches.materialId, id: batches.id, name: batches.name })
        .from(materialBatches)
        .innerJoin(batches, eq(batches.id, materialBatches.batchId))
        .where(inArray(materialBatches.materialId, ids)),
      this.db
        .select({ id: subjects.id, name: subjects.name, color: subjects.color })
        .from(subjects)
        .where(inArray(subjects.id, [...new Set(rows.map((r) => r.subjectId))])),
      chapterIds.length
        ? this.db
            .select({ id: chapters.id, name: chapters.name })
            .from(chapters)
            .where(inArray(chapters.id, chapterIds))
        : Promise.resolve([]),
      this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, [...new Set(rows.map((r) => r.createdBy ?? 0))])),
      this.files.refsFor('material', ids),
      staff
        ? this.db
            .select({ m: videoProgress.materialId, n: sql<number>`count(*)` })
            .from(videoProgress)
            .where(inArray(videoProgress.materialId, ids))
            .groupBy(videoProgress.materialId)
        : Promise.resolve([] as Array<{ m: number; n: number }>),
    ]);
    return rows.map((r) => {
      const sub = subs.find((x) => x.id === r.subjectId);
      const out: Material = {
        id: r.id,
        title: r.title,
        description: r.description,
        kind: r.kind,
        subjectId: r.subjectId,
        subjectName: sub?.name ?? '',
        subjectColor: sub?.color ?? null,
        chapterId: r.chapterId,
        chapterName: chaps.find((c) => c.id === r.chapterId)?.name ?? null,
        batches: links.filter((l) => l.m === r.id).map((l) => ({ id: l.id, name: l.name })),
        files: fileMap.get(r.id) ?? [],
        url: r.url,
        video: r.videoProvider
          ? {
              provider: r.videoProvider,
              // Families play through the player page; the raw id stays with staff.
              ref: staff ? r.videoRef : null,
              durationMinutes: r.durationSeconds ? Math.round(r.durationSeconds / 60) : null,
            }
          : null,
        published: r.published,
        createdAt: r.createdAt.toISOString(),
        createdById: r.createdBy,
        createdByName: creators.find((u) => u.id === r.createdBy)?.name ?? null,
      };
      if (staff && r.kind === 'video')
        out.viewers = Number(viewers.find((v) => v.m === r.id)?.n ?? 0);
      return out;
    });
  }

  async list(
    f: { batchId?: number; subjectId?: number; chapterId?: number; kind?: Row['kind']; q?: string },
    who: Assigner,
  ): Promise<Material[]> {
    const where: SQL[] = [];
    if (f.subjectId) where.push(eq(materials.subjectId, f.subjectId));
    if (f.chapterId) where.push(eq(materials.chapterId, f.chapterId));
    if (f.kind) where.push(eq(materials.kind, f.kind));
    if (f.q) where.push(like(materials.title, `%${f.q.replace(/[%_\\]/g, '\\$&')}%`));
    if (f.batchId)
      where.push(
        sql`${materials.id} in (select material_id from material_batches where batch_id = ${f.batchId})`,
      );
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      where.push(
        mine.length
          ? sql`(${materials.createdBy} = ${who.id} or ${materials.id} in (select material_id from material_batches where batch_id in (${sql.join(mine, sql`, `)})))`
          : eq(materials.createdBy, who.id),
      );
    }
    const rows = await this.db
      .select()
      .from(materials)
      .where(and(...where))
      .orderBy(desc(materials.createdAt), desc(materials.id))
      .limit(500);
    return this.hydrate(rows, true);
  }

  async get(id: number): Promise<Material> {
    const [m] = await this.hydrate([await this.row(id)], true);
    return m!;
  }

  /** Everything shared with each of the caller's children, with how much of each video they watched. */
  async mine(userId: number, role: string): Promise<MyLibrary> {
    const ids = await this.admissions.myStudentIds(userId, role);
    if (!ids.length) return { students: [] };
    const kids = await this.db
      .select({ id: students.id, name: students.name })
      .from(students)
      .where(inArray(students.id, ids));
    const out: MyLibrary['students'] = [];
    for (const kid of kids) {
      const bIds = await this.studentBatchIds(kid.id);
      if (!bIds.length) {
        out.push({ id: kid.id, name: kid.name, items: [] });
        continue;
      }
      const rows = await this.db
        .select()
        .from(materials)
        .where(
          and(
            eq(materials.published, true),
            sql`${materials.id} in (select material_id from material_batches where batch_id in (${sql.join(bIds, sql`, `)}))`,
          ),
        )
        .orderBy(desc(materials.createdAt), desc(materials.id))
        .limit(500);
      const hydrated = await this.hydrate(rows, false);
      const progress = rows.length
        ? await this.db
            .select()
            .from(videoProgress)
            .where(
              and(
                eq(videoProgress.studentId, kid.id),
                inArray(
                  videoProgress.materialId,
                  rows.map((r) => r.id),
                ),
              ),
            )
        : [];
      const items: MyMaterial[] = hydrated.map((m) => {
        const p = progress.find((x) => x.materialId === m.id);
        const row = rows.find((r) => r.id === m.id)!;
        return {
          ...m,
          // Only the student's own batches, not every batch it went to.
          batches: m.batches.filter((b) => bIds.includes(b.id)),
          progress: p
            ? {
                positionSeconds: p.positionSeconds,
                watchedSeconds: p.watchedSeconds,
                percent: watchPercent(p.watchedSeconds, row.durationSeconds),
                completed: !!p.completedAt,
                lastWatchedAt: p.lastWatchedAt.toISOString(),
              }
            : null,
        };
      });
      out.push({ id: kid.id, name: kid.name, items });
    }
    return { students: out };
  }

  /** Who in the batches has watched a video, and how much. */
  async views(id: number): Promise<MaterialViews> {
    const m = await this.row(id);
    if (m.kind !== 'video') badRequest('Only recorded lectures have views.');
    const links = await this.db
      .select({ batchId: materialBatches.batchId, name: batches.name })
      .from(materialBatches)
      .innerJoin(batches, eq(batches.id, materialBatches.batchId))
      .where(eq(materialBatches.materialId, id));
    const today = istDate(this.s.now());
    const seen = new Map<number, { name: string; admissionNo: string; batchName: string }>();
    for (const b of links)
      for (const st of await this.admissions.rosterFor(b.batchId, today))
        if (!seen.has(st.id)) seen.set(st.id, { ...st, batchName: b.name });
    const progress = await this.db
      .select()
      .from(videoProgress)
      .where(eq(videoProgress.materialId, id));
    const list = [...seen.entries()].map(([studentId, st]) => {
      const p = progress.find((x) => x.studentId === studentId);
      return {
        studentId,
        studentName: st.name,
        admissionNo: st.admissionNo,
        batchName: st.batchName,
        watchedSeconds: p?.watchedSeconds ?? 0,
        percent: p ? watchPercent(p.watchedSeconds, m.durationSeconds) : 0,
        lastWatchedAt: p?.lastWatchedAt.toISOString() ?? null,
      };
    });
    list.sort((a, b) => a.percent - b.percent || a.studentName.localeCompare(b.studentName));
    return {
      durationSeconds: m.durationSeconds,
      watched: list.filter((v) => v.percent >= WATCHED_PERCENT).length,
      started: list.filter((v) => v.watchedSeconds > 0).length,
      students: list,
    };
  }

  // ---------------- Writing ----------------

  async save(input: MaterialInput, who: Assigner, id?: number): Promise<Material> {
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      if (input.batchIds.some((b) => !mine.includes(b)))
        forbidden('You can share material only with batches you teach.');
    }
    const found = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(inArray(batches.id, input.batchIds));
    if (found.length !== input.batchIds.length) badRequest('One of the batches was not found.');
    const [subject] = await this.db.select().from(subjects).where(eq(subjects.id, input.subjectId));
    if (!subject) badRequest('Pick a subject.');
    if (input.chapterId) {
      const [ch] = await this.db.select().from(chapters).where(eq(chapters.id, input.chapterId));
      if (!ch || ch.subjectId !== input.subjectId)
        badRequest('That chapter is not in the subject.');
    }
    if (input.video?.provider === 'vdocipher' && !this.vdo.enabled)
      conflict('VdoCipher is not set up yet. Use an unlisted YouTube video for now.');

    const values = {
      subjectId: input.subjectId,
      chapterId: input.chapterId,
      title: input.title,
      description: input.description,
      kind: input.kind,
      url: input.url,
      videoProvider: input.video?.provider ?? null,
      videoRef: input.video?.ref ?? null,
      published: input.published,
    };
    let materialId = id;
    let wasPublished = false;
    if (id) {
      const m = await this.row(id);
      await this.checkAccess(m, who);
      wasPublished = m.published;
      const sameVideo = m.videoProvider === values.videoProvider && m.videoRef === values.videoRef;
      const durationSeconds = input.video?.durationMinutes
        ? input.video.durationMinutes * 60
        : sameVideo
          ? m.durationSeconds
          : null;
      await this.db
        .update(materials)
        .set({ ...values, durationSeconds })
        .where(eq(materials.id, id));
      await this.db.delete(materialBatches).where(eq(materialBatches.materialId, id));
      // A different video starts everyone's progress again.
      if (!sameVideo) await this.db.delete(videoProgress).where(eq(videoProgress.materialId, id));
    } else {
      const [row] = await this.db
        .insert(materials)
        .values({
          ...values,
          durationSeconds: input.video?.durationMinutes ? input.video.durationMinutes * 60 : null,
          createdBy: who.id,
          createdAt: this.s.now(),
        })
        .$returningId();
      materialId = row!.id;
    }
    await this.db
      .insert(materialBatches)
      .values(input.batchIds.map((batchId) => ({ materialId: materialId!, batchId })));
    await this.files.attach('material', materialId!, input.fileIds, who.id);

    if (input.published && !wasPublished && input.notify) {
      const audience = new Set<number>();
      for (const b of input.batchIds)
        for (const u of await this.admissions.batchAudience(b)) audience.add(u);
      await this.s.notifier.notify({
        template: 'material.added',
        params: { subject: subject.name, title: input.title },
        userIds: [...audience],
        channels: ['push'],
        source: `material:${materialId}`,
      });
    }
    return this.get(materialId!);
  }

  async remove(id: number, who: Assigner) {
    const m = await this.row(id);
    await this.checkAccess(m, who);
    await this.files.attach('material', id, [], who.id);
    await this.db.delete(materials).where(eq(materials.id, id));
    return m;
  }

  // ---------------- Playback ----------------

  /** Name and phone of whoever is watching, for the watermark. */
  async watermarkFor(userId: number, studentId: number | null) {
    if (studentId) {
      const [st] = await this.db
        .select({ name: students.name, phone: users.phone })
        .from(students)
        .leftJoin(users, eq(users.id, students.userId))
        .where(eq(students.id, studentId));
      const [me] = await this.db
        .select({ phone: users.phone })
        .from(users)
        .where(eq(users.id, userId));
      return watermarkText(st?.name ?? 'Student', st?.phone ?? me?.phone ?? null);
    }
    const [u] = await this.db
      .select({ name: users.name, phone: users.phone })
      .from(users)
      .where(eq(users.id, userId));
    return watermarkText(u?.name ?? 'Staff', u?.phone ?? null);
  }

  async progressFor(materialId: number, studentId: number | null) {
    if (!studentId) return null;
    const [p] = await this.db
      .select()
      .from(videoProgress)
      .where(and(eq(videoProgress.materialId, materialId), eq(videoProgress.studentId, studentId)));
    return p ?? null;
  }

  /** Saves where a student got to; watched time only ever grows. */
  async saveProgress(grant: PlayGrant, body: VideoProgressInput) {
    if (!grant.studentId) return null;
    const m = await this.row(grant.materialId);
    if (m.kind !== 'video') badRequest('This is not a recorded lecture.');
    let duration = m.durationSeconds;
    if (body.durationSeconds && Math.abs((duration ?? 0) - body.durationSeconds) > 5) {
      duration = Math.round(body.durationSeconds);
      await this.db
        .update(materials)
        .set({ durationSeconds: duration })
        .where(eq(materials.id, m.id));
    }
    const now = this.s.now();
    const prev = await this.progressFor(m.id, grant.studentId);
    const cap = duration ? Math.round(duration * 1.5) : Number.MAX_SAFE_INTEGER;
    const watched = Math.min(
      cap,
      (prev?.watchedSeconds ?? 0) + Math.round(Number(body.watchedSeconds)),
    );
    const position = Math.round(
      Math.min(Number(body.positionSeconds), duration ?? Number(body.positionSeconds)),
    );
    const done = watchPercent(watched, duration) >= WATCHED_PERCENT;
    const completedAt = prev?.completedAt ?? (done ? now : null);
    if (prev) {
      await this.db
        .update(videoProgress)
        .set({
          positionSeconds: position,
          watchedSeconds: watched,
          completedAt,
          lastWatchedAt: now,
        })
        .where(
          and(eq(videoProgress.materialId, m.id), eq(videoProgress.studentId, grant.studentId)),
        );
    } else {
      await this.db.insert(videoProgress).values({
        materialId: m.id,
        studentId: grant.studentId,
        positionSeconds: position,
        watchedSeconds: watched,
        completedAt,
        lastWatchedAt: now,
      });
    }
    return {
      positionSeconds: position,
      watchedSeconds: watched,
      percent: watchPercent(watched, duration),
      completed: !!completedAt,
      lastWatchedAt: now.toISOString(),
    };
  }
}
