import { describe, expect, it } from 'vitest';
import { ptmEventBodySchema, ptmSlotTimes } from '../src';

describe('ptmSlotTimes', () => {
  it('splits the time into equal slots and drops a part slot at the end', () => {
    expect(ptmSlotTimes('16:00', '16:50', 15)).toEqual([
      { startTime: '16:00', endTime: '16:15' },
      { startTime: '16:15', endTime: '16:30' },
      { startTime: '16:30', endTime: '16:45' },
    ]);
  });

  it('leaves a gap after each slot', () => {
    expect(ptmSlotTimes('09:50', '11:00', 20, 5).map((s) => s.startTime)).toEqual([
      '09:50',
      '10:15',
      '10:40',
    ]);
  });
});

describe('ptmEventBodySchema', () => {
  const base = {
    title: 'Parent meeting',
    date: '2026-12-14',
    startTime: '16:00',
    endTime: '17:00',
    batchIds: [1],
    teacherIds: [2],
  };

  it('fills in a 10-minute slot at the centre', () => {
    expect(ptmEventBodySchema.parse(base)).toMatchObject({
      slotMinutes: 10,
      gapMinutes: 0,
      mode: 'in_person',
      location: null,
    });
  });

  it('needs the end after the start and room for one slot', () => {
    expect(ptmEventBodySchema.safeParse({ ...base, endTime: '16:00' }).success).toBe(false);
    expect(
      ptmEventBodySchema.safeParse({ ...base, endTime: '16:20', slotMinutes: 30 }).success,
    ).toBe(false);
    expect(ptmEventBodySchema.safeParse({ ...base, teacherIds: [] }).success).toBe(false);
  });
});
