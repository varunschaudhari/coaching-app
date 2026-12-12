import { describe, expect, it } from 'vitest';
import {
  checkHomeworkBodySchema,
  formatBytes,
  homeworkBodySchema,
  noticeBodySchema,
  reportQuerySchema,
  submitHomeworkBodySchema,
} from '../src';

describe('homework', () => {
  it('defaults to a graded, notifying homework and drops repeated batches', () => {
    const h = homeworkBodySchema.parse({
      batchIds: [1, 1, 2],
      subjectId: 3,
      title: '  Chapter 2 exercises ',
      dueDate: '2026-12-20',
    });
    expect(h).toMatchObject({
      batchIds: [1, 2],
      title: 'Chapter 2 exercises',
      maxMarks: null,
      allowLate: true,
      notify: true,
      fileIds: [],
    });
  });

  it('needs an answer or a file to hand in', () => {
    expect(submitHomeworkBodySchema.safeParse({ fileIds: [] }).success).toBe(false);
    expect(submitHomeworkBodySchema.safeParse({ text: 'Done' }).success).toBe(true);
    expect(submitHomeworkBodySchema.safeParse({ fileIds: [4] }).success).toBe(true);
  });

  it('accepts only the listed grades', () => {
    expect(
      checkHomeworkBodySchema.safeParse({ entries: [{ studentId: 1, grade: 'A+' }] }).success,
    ).toBe(true);
    expect(
      checkHomeworkBodySchema.safeParse({ entries: [{ studentId: 1, grade: 'F' }] }).success,
    ).toBe(false);
  });
});

describe('notices', () => {
  it('needs batches for a batch notice and someone in the family', () => {
    const base = { title: 'Holiday', body: 'Closed on Monday' };
    expect(noticeBodySchema.safeParse({ ...base, audience: 'batches' }).success).toBe(false);
    expect(
      noticeBodySchema.safeParse({
        ...base,
        audience: 'families',
        toStudents: false,
        toParents: false,
      }).success,
    ).toBe(false);
    const staff = noticeBodySchema.parse({
      ...base,
      audience: 'staff',
      channels: ['push', 'push'],
    });
    expect(staff.channels).toEqual(['push']);
    expect(staff.expiresOn).toBeNull();
  });
});

describe('reports and files', () => {
  it('rejects a period that ends before it starts', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-01' }).success).toBe(
      false,
    );
  });

  it('formats file sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB');
  });
});
