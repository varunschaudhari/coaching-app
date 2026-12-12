import { z } from 'zod';
import { addDays, weekdayOf } from './common';

/**
 * Points, badges and weekly leaderboards. Points are earned for showing up, handing in
 * homework on time, practising every day and doing well in tests. Students and parents see
 * the top 10 and their own rank only, so nobody sees themselves at the bottom of a list.
 */

export const POINT_REASONS = [
  'attendance',
  'late',
  'homework_on_time',
  'homework_late',
  'practice_day',
  'streak_bonus',
  'test_score',
] as const;
export type PointReason = (typeof POINT_REASONS)[number];

export const POINT_REASON_LABELS: Record<PointReason, string> = {
  attendance: 'Attended class',
  late: 'Came late to class',
  homework_on_time: 'Homework on time',
  homework_late: 'Homework handed in late',
  practice_day: 'Practised today',
  streak_bonus: 'Seven days of practice in a row',
  test_score: 'Test score',
};

/** Fixed points per reason; a test score earns one point for every 5% (at most 20). */
export const POINTS = {
  attendance: 10,
  late: 5,
  homework_on_time: 15,
  homework_late: 5,
  practice_day: 5,
  streak_bonus: 20,
} as const satisfies Partial<Record<PointReason, number>>;

export const testPoints = (percent: number) => Math.max(0, Math.min(20, Math.round(percent / 5)));

export const BADGES = [
  'practice_streak_7',
  'practice_streak_30',
  'full_marks',
  'perfect_attendance',
  'homework_hero',
  'points_500',
  'points_1000',
] as const;
export type BadgeKey = (typeof BADGES)[number];

export interface BadgeDef {
  label: string;
  description: string;
  /** An emoji, so the same badge shows on the web and in the apps. */
  emoji: string;
}

export const BADGE_DEFS: Record<BadgeKey, BadgeDef> = {
  practice_streak_7: { label: 'On a roll', description: 'Practised 7 days in a row', emoji: '🔥' },
  practice_streak_30: {
    label: 'Unstoppable',
    description: 'Practised 30 days in a row',
    emoji: '🚀',
  },
  full_marks: { label: 'Full marks', description: 'Scored 100% in a test', emoji: '💯' },
  perfect_attendance: {
    label: 'Never missed',
    description: 'Came to every class in a month (at least 8 classes)',
    emoji: '🎯',
  },
  homework_hero: {
    label: 'Homework hero',
    description: 'Handed in 10 homeworks on time',
    emoji: '📚',
  },
  points_500: { label: 'Rising star', description: 'Earned 500 points', emoji: '⭐' },
  points_1000: { label: 'Top achiever', description: 'Earned 1,000 points', emoji: '🏆' },
};

export const engagementSettingsSchema = z.object({
  /** Show leaderboards to students and parents. Points and badges keep counting either way. */
  leaderboards: z.boolean().default(true),
  /** Also rank students against other batches of the same course. */
  crossBatch: z.boolean().default(true),
  /** A push to the student and parents when a badge is earned. */
  badgeAlerts: z.boolean().default(true),
});

export const LEADERBOARD_SCOPES = ['batch', 'course'] as const;
export type LeaderboardScope = (typeof LEADERBOARD_SCOPES)[number];

export const leaderboardQuerySchema = z.object({
  batchId: z.coerce.number().int().positive(),
  scope: z.enum(LEADERBOARD_SCOPES).default('batch'),
  /** Any day in the week; today when empty. */
  week: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const hideNameBodySchema = z.object({ hideName: z.boolean() });

export interface PointsEntry {
  id: number;
  reason: PointReason;
  points: number;
  day: string;
  detail: string | null;
}

export interface EarnedBadge {
  badge: BadgeKey;
  earnedOn: string;
  detail: string | null;
}

export interface LeaderboardRow {
  rank: number;
  /** Null when the row is someone else's and their parents hid the name. */
  studentId: number | null;
  name: string;
  points: number;
  isMe: boolean;
  /** Staff only: the family asked to hide the name from other students. */
  hidden?: boolean;
  badges: number;
}

export interface Leaderboard {
  scope: LeaderboardScope;
  title: string;
  batchId: number;
  courseId: number;
  week: { from: string; to: string };
  /** Everyone ranked, for staff; the top 10 for students and parents. */
  rows: LeaderboardRow[];
  /** The viewer's own row when it is not already in rows. */
  me: LeaderboardRow | null;
  total: number;
}

export interface StudentEngagement {
  studentId: number;
  name: string;
  hideName: boolean;
  totalPoints: number;
  weekPoints: number;
  streak: number;
  bestStreak: number;
  badges: EarnedBadge[];
  recent: PointsEntry[];
  /** Leaderboards this student is on this week (empty when they are switched off). */
  boards: Leaderboard[];
}

// ---------------- The sums ----------------

/** Monday to Sunday of the week holding a date. */
export function weekOf(date: string): { from: string; to: string } {
  const from = addDays(date, 1 - weekdayOf(date));
  return { from, to: addDays(from, 6) };
}

/** Days in a row, from a sorted or unsorted list of YYYY-MM-DD days. */
export function streaks(days: string[], today: string): { current: number; best: number } {
  const set = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of set) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  // A streak is still alive today if the last practice was today or yesterday.
  const alive = prev === today || (prev !== null && addDays(prev, 1) === today);
  return { current: alive ? run : 0, best };
}

/** Days on which a run of practice reached a multiple of 7, for the streak bonus. */
export function streakBonusDays(days: string[]): string[] {
  const set = [...new Set(days)].sort();
  const out: string[] = [];
  let run = 0;
  let prev: string | null = null;
  for (const d of set) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run % 7 === 0) out.push(d);
    prev = d;
  }
  return out;
}

/** Competition ranking (1, 1, 3) by points, highest first; ties keep the given order. */
export function rankByPoints<T extends { points: number }>(rows: T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort((a, b) => b.points - a.points);
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.points !== sorted[i - 1]!.points) rank = i + 1;
    return { ...r, rank };
  });
}

/** "Aarav S." from "Aarav Sharma": enough for classmates to know who it is. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.`;
}
