import { describe, expect, it } from 'vitest';
import { attendanceCounts, attendanceReportQuerySchema, markAttendanceBodySchema } from '../src';

describe('attendanceCounts', () => {
  it('counts late as attended and leaves leave out', () => {
    expect(attendanceCounts({ present: 6, late: 1, absent: 2, excused: 3 })).toMatchObject({
      total: 9,
      percent: 77.8,
    });
  });

  it('has no percentage with no classes', () => {
    expect(attendanceCounts({ present: 0, late: 0, absent: 0, excused: 2 }).percent).toBeNull();
  });
});

describe('attendance schemas', () => {
  it('needs at least one student and a known status', () => {
    expect(markAttendanceBodySchema.safeParse({ entries: [] }).success).toBe(false);
    expect(
      markAttendanceBodySchema.safeParse({ entries: [{ studentId: '4', status: 'sick' }] }).success,
    ).toBe(false);
    expect(
      markAttendanceBodySchema.parse({ entries: [{ studentId: '4', status: 'late', note: ' ' }] }),
    ).toEqual({ entries: [{ studentId: 4, status: 'late', note: null }] });
  });

  it('wants the report range in order', () => {
    expect(
      attendanceReportQuerySchema.safeParse({ batchId: 1, from: '2026-12-10', to: '2026-12-01' })
        .success,
    ).toBe(false);
  });
});
