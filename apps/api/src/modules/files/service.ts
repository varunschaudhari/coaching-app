import { createHash, randomBytes } from 'node:crypto';
import {
  istDate,
  MAX_UPLOAD_BYTES,
  UPLOAD_MIME_TYPES,
  type FilePurpose,
  type FileRef,
} from '@coaching/types';
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Services } from '../../core/services';
import { files } from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';

export interface FileReader {
  userId: number;
  role: string;
  isStaff: boolean;
}

/** Answers whether a user may see the homework, submission or notice a file belongs to. */
export type FileAccessCheck = (refId: number, who: FileReader) => Promise<boolean>;

const MAGIC: Array<{ mime: string; test: (b: Buffer) => boolean }> = [
  { mime: 'application/pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  {
    mime: 'image/png',
    test: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/webp',
    test: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export class FilesService {
  /** Set by the modules that attach files. */
  readonly access: Partial<Record<FilePurpose, FileAccessCheck>> = {};

  constructor(private readonly s: Services) {}

  private get db() {
    return this.s.db;
  }

  async upload(
    userId: number,
    file: { name: string; mime: string; data: Buffer },
  ): Promise<FileRef> {
    if (!file.data.length) badRequest('The file is empty.');
    if (file.data.length > MAX_UPLOAD_BYTES) badRequest('Files can be up to 10 MB.');
    const mime = file.mime.toLowerCase();
    if (!(UPLOAD_MIME_TYPES as readonly string[]).includes(mime))
      badRequest('Upload a PDF, a picture, an Office document or a voice note.');
    const magic = MAGIC.find((m) => m.mime === mime);
    if (magic && !magic.test(file.data)) badRequest("The file's contents don't match its type.");
    const name =
      file.name
        .replace(/[\\/]/g, '_')
        .replace(/[^\p{L}\p{N} ._()-]/gu, '')
        .trim()
        .slice(0, 200) || 'file';
    const now = this.s.now();
    const key = `${istDate(now).slice(0, 7)}/${randomBytes(16).toString('hex')}`;
    await this.s.storage.put(key, file.data);
    const [row] = await this.db
      .insert(files)
      .values({
        storageKey: key,
        name,
        mime,
        size: file.data.length,
        sha256: createHash('sha256').update(file.data).digest('hex'),
        uploadedBy: userId,
        createdAt: now,
      })
      .$returningId();
    return { id: row!.id, name, mime, size: file.data.length };
  }

  /**
   * Attaches the given files to a homework, submission or notice, and lets go of any it held
   * before. Each file must be one the user uploaded and not attached elsewhere.
   */
  async attach(purpose: FilePurpose, refId: number, fileIds: number[], userId: number) {
    const ids = [...new Set(fileIds)];
    if (ids.length) {
      const rows = await this.db.select().from(files).where(inArray(files.id, ids));
      for (const id of ids) {
        const f = rows.find((r) => r.id === id);
        if (!f) badRequest('One of the files was not found. Upload it again.');
        const mineAndFree = f.uploadedBy === userId && f.refId === null;
        const alreadyHere = f.purpose === purpose && f.refId === refId;
        if (!mineAndFree && !alreadyHere) badRequest('One of the files belongs to something else.');
      }
      await this.db.update(files).set({ purpose, refId }).where(inArray(files.id, ids));
    }
    // Files dropped from the list become orphans and are cleaned up later.
    await this.db
      .update(files)
      .set({ purpose: null, refId: null })
      .where(
        and(
          eq(files.purpose, purpose),
          eq(files.refId, refId),
          ids.length ? sql`${files.id} not in (${sql.join(ids, sql`, `)})` : undefined,
        ),
      );
  }

  async refsFor(purpose: FilePurpose, refIds: number[]): Promise<Map<number, FileRef[]>> {
    const out = new Map<number, FileRef[]>();
    if (!refIds.length) return out;
    const rows = await this.db
      .select({
        id: files.id,
        name: files.name,
        mime: files.mime,
        size: files.size,
        refId: files.refId,
      })
      .from(files)
      .where(and(eq(files.purpose, purpose), inArray(files.refId, refIds)))
      .orderBy(files.id);
    for (const { refId, ...f } of rows) {
      const list = out.get(refId!) ?? [];
      list.push(f);
      out.set(refId!, list);
    }
    return out;
  }

  async open(id: number, who: FileReader) {
    const [f] = await this.db.select().from(files).where(eq(files.id, id));
    if (!f) notFound('File');
    let ok = f.uploadedBy === who.userId;
    if (!ok && f.purpose && f.refId !== null) {
      const check = this.access[f.purpose];
      ok = check ? await check(f.refId, who) : who.isStaff;
    }
    if (!ok) forbidden();
    return { file: f, stream: this.s.storage.read(f.storageKey) };
  }

  async remove(id: number, userId: number) {
    const [f] = await this.db.select().from(files).where(eq(files.id, id));
    if (!f) notFound('File');
    if (f.uploadedBy !== userId) forbidden();
    if (f.refId !== null) conflict('Remove the file from what it is attached to instead.');
    await this.db.delete(files).where(eq(files.id, id));
    await this.s.storage.remove(f.storageKey);
  }

  /** Deletes uploads that were never attached, or were let go of, a day ago or more. */
  async cleanOrphans() {
    const cutoff = new Date(this.s.now().getTime() - 24 * 60 * 60_000);
    const rows = await this.db
      .select({ id: files.id, key: files.storageKey })
      .from(files)
      .where(and(or(isNull(files.refId), isNull(files.purpose)), lt(files.createdAt, cutoff)))
      .limit(500);
    for (const r of rows) {
      await this.s.storage.remove(r.key);
      await this.db.delete(files).where(eq(files.id, r.id));
    }
    return rows.length;
  }
}
