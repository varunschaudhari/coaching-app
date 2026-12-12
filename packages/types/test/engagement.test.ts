import { describe, expect, it } from 'vitest';
import {
  engagementSettingsSchema,
  leaderboardQuerySchema,
  rankByPoints,
  shortName,
  streakBonusDays,
  streaks,
  testPoints,
  weekOf,
} from '../src';

describe('engagement sums', () => {
  it('finds the Monday to Sunday week of any day', () => {
    expect(weekOf('2026-12-12')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekOf('2026-12-07')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekOf('2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekOf('2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('counts streaks, keeping one alive until a day is missed', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-08', '2026-12-09'];
    expect(streaks(days, '2026-12-09')).toEqual({ current: 2, best: 3 });
    expect(streaks(days, '2026-12-10')).toEqual({ current: 2, best: 3 });
    expect(streaks(days, '2026-12-11')).toEqual({ current: 0, best: 3 });
    expect(streaks([], '2026-12-11')).toEqual({ current: 0, best: 0 });
    // Duplicates and order don't matter.
    expect(streaks(['2026-12-02', '2026-12-01', '2026-12-02'], '2026-12-02').current).toBe(2);
  });

  it('gives the streak bonus on every seventh day in a row', () => {
    const run = Array.from({ length: 15 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    expect(streakBonusDays(run)).toEqual(['2026-12-07', '2026-12-14']);
    // Missing the 5th restarts the count, so the next bonus is on the 12th.
    expect(streakBonusDays(run.filter((d) => d !== '2026-12-05'))).toEqual(['2026-12-12']);
  });

  it('ranks ties together and skips the next places', () => {
    const ranked = rankByPoints([
      { n: 'a', points: 10 },
      { n: 'b', points: 30 },
      { n: 'c', points: 30 },
      { n: 'd', points: 0 },
    ]);
    expect(ranked.map((r) => [r.n, r.rank])).toEqual([
      ['b', 1],
      ['c', 1],
      ['a', 3],
      ['d', 4],
    ]);
  });

  it('shortens names for classmates', () => {
    expect(shortName('Aarav Sharma')).toBe('Aarav S.');
    expect(shortName('  Diya  Anil kulkarni ')).toBe('Diya K.');
    expect(shortName('Kabir')).toBe('Kabir');
  });

  it('turns a test percentage into up to 20 points', () => {
    expect(testPoints(100)).toBe(20);
    expect(testPoints(60)).toBe(12);
    expect(testPoints(-5)).toBe(0);
    expect(testPoints(120)).toBe(20);
  });

  it('defaults the settings and the board query', () => {
    expect(engagementSettingsSchema.parse({})).toEqual({
      leaderboards: true,
      crossBatch: true,
      badgeAlerts: true,
    });
    expect(leaderboardQuerySchema.parse({ batchId: '3' })).toEqual({ batchId: 3, scope: 'batch' });
    expect(() => leaderboardQuerySchema.parse({ batchId: '3', week: '12/12/2026' })).toThrow();
  });
});
