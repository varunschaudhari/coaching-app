import type { Answer, FeeInstalment, PaperQuestion } from '@coaching/types';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  attendanceHeadroom,
  attendanceTone,
  canSubmit,
  canUseApp,
  doubtsInboxPath,
  isAdminInTeacherApp,
  countdown,
  dueLabel,
  formatDate,
  formatTime,
  greeting,
  groupByDay,
  homeworkState,
  initials,
  isAnswered,
  liveJoinState,
  nextClass,
  openInstalments,
  paperSummary,
  parseNumeric,
  paymentOutcome,
  plainMaths,
  questionState,
  relativeDay,
  rupees,
  todayIst,
  toggleOption,
  weekStart,
} from '../src/logic';

describe('dates and times', () => {
  it('works out today in India, not in UTC', () => {
    // 20:00 UTC on 11 Dec is 01:30 on 12 Dec in India.
    expect(todayIst(new Date('2026-12-11T20:00:00Z'))).toBe('2026-12-12');
    expect(todayIst(new Date('2026-12-11T10:00:00Z'))).toBe('2026-12-11');
  });

  it('greets by the hour in India', () => {
    expect(greeting(new Date('2026-12-12T03:00:00Z'))).toBe('Good morning'); // 08:30
    expect(greeting(new Date('2026-12-12T08:00:00Z'))).toBe('Good afternoon'); // 13:30
    expect(greeting(new Date('2026-12-12T14:00:00Z'))).toBe('Good evening'); // 19:30
    expect(greeting(new Date('2026-12-11T21:00:00Z'))).toBe('Hello'); // 02:30
  });

  it('moves across months and finds the Monday', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekStart('2026-12-12')).toBe('2026-12-07'); // a Saturday
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday belongs to the week before
  });

  it('says today, tomorrow and yesterday in words', () => {
    expect(relativeDay('2026-12-12', '2026-12-12')).toBe('Today');
    expect(relativeDay('2026-12-13', '2026-12-12')).toBe('Tomorrow');
    expect(relativeDay('2026-12-11', '2026-12-12')).toBe('Yesterday');
    expect(relativeDay('2026-12-20', '2026-12-12')).toMatch(/20 Dec/);
  });

  it('formats dates and 12-hour times', () => {
    expect(formatDate('2026-12-05')).toMatch(/5 Dec 2026/);
    expect(formatDate('2026-12-05T10:00:00Z')).toMatch(/5 Dec 2026/);
    expect(formatTime('14:30')).toBe('2:30 PM');
    expect(formatTime('00:05')).toBe('12:05 AM');
    expect(formatTime('12:00')).toBe('12:00 PM');
    expect(formatTime(null)).toBe('');
  });

  it('counts down without going negative', () => {
    expect(countdown(65_000)).toBe('01:05');
    expect(countdown(3_725_000)).toBe('1:02:05');
    expect(countdown(-5)).toBe('00:00');
  });
});

describe('money', () => {
  it('shows rupees from paise in the Indian style', () => {
    expect(rupees(12_500_000)).toBe('₹1,25,000');
    expect(rupees(50_050)).toBe('₹500.50');
    expect(rupees(0)).toBe('₹0');
  });

  it('lists unpaid instalments, overdue ones first', () => {
    const inst = (
      id: number,
      dueOn: string,
      balance: number,
      overdue: boolean,
      status = 'due',
    ): FeeInstalment =>
      ({
        id,
        seq: id,
        label: `#${id}`,
        dueOn,
        taxable: 0,
        gst: 0,
        total: balance,
        paid: 0,
        balance,
        status,
        overdue,
      }) as FeeInstalment;
    const out = openInstalments([
      inst(1, '2027-01-10', 100, false),
      inst(2, '2026-11-10', 0, false, 'paid'),
      inst(3, '2026-12-01', 100, true),
      inst(4, '2026-12-20', 100, false),
      inst(5, '2026-12-25', 100, false, 'waived'),
    ]);
    expect(out.map((i) => i.id)).toEqual([3, 4, 1]);
  });

  it('reads where the payment page sent the app back to', () => {
    expect(paymentOutcome('coaching-parent://payment?status=paid&receiptId=42')).toEqual({
      status: 'paid',
      receiptId: 42,
    });
    expect(paymentOutcome('coaching-parent://payment?status=failed')).toEqual({
      status: 'failed',
      receiptId: null,
    });
    expect(paymentOutcome('coaching-parent://payment?status=weird&receiptId=-1')).toEqual({
      status: 'unknown',
      receiptId: null,
    });
    expect(paymentOutcome('coaching-parent://payment')).toEqual({
      status: 'unknown',
      receiptId: null,
    });
  });
});

describe('timetable', () => {
  const s = (
    date: string,
    startTime: string,
    endTime: string,
    status: 'scheduled' | 'cancelled' = 'scheduled',
  ) => ({
    date,
    startTime,
    endTime,
    status,
  });

  it('groups classes by day in time order', () => {
    const out = groupByDay([
      s('2026-12-13', '10:00', '11:00'),
      s('2026-12-12', '16:00', '17:00'),
      s('2026-12-12', '09:00', '10:00'),
    ]);
    expect(out.map((g) => [g.date, g.items.map((i) => i.startTime)])).toEqual([
      ['2026-12-12', ['09:00', '16:00']],
      ['2026-12-13', ['10:00']],
    ]);
  });

  it('finds the class on now, or the next one, skipping cancelled ones', () => {
    const day = [
      s('2026-12-12', '09:00', '10:00'),
      s('2026-12-12', '11:00', '12:00', 'cancelled'),
      s('2026-12-12', '14:00', '15:00'),
    ];
    expect(nextClass(day, '2026-12-12', '09:30')).toMatchObject({
      live: true,
      session: { startTime: '09:00' },
    });
    expect(nextClass(day, '2026-12-12', '10:30')).toMatchObject({
      live: false,
      session: { startTime: '14:00' },
    });
    expect(nextClass(day, '2026-12-12', '15:00')).toBeNull();
    expect(nextClass(day, '2026-12-13', '08:00')).toBeNull();
  });
});

describe('attendance', () => {
  it('colours the percentage against the limit', () => {
    expect(attendanceTone({ percent: 80 })).toBe('good');
    expect(attendanceTone({ percent: 70 })).toBe('warn');
    expect(attendanceTone({ percent: 50 })).toBe('bad');
    expect(attendanceTone({ percent: null })).toBe('none');
  });

  it('says how many classes can be missed or must be attended', () => {
    // 18 of 20 is 90%; missing 4 more gives 18/24 = 75%.
    expect(attendanceHeadroom({ present: 17, late: 1, total: 20 })).toEqual({ canMiss: 4 });
    // 12 of 20 is 60%; attending 12 more gives 24/32 = 75%.
    expect(attendanceHeadroom({ present: 12, late: 0, total: 20 })).toEqual({ mustAttend: 12 });
    expect(attendanceHeadroom({ present: 0, late: 0, total: 0 })).toEqual({ canMiss: 0 });
    expect(attendanceHeadroom({ present: 3, late: 0, total: 4 })).toEqual({ canMiss: 0 });
  });
});

describe('homework', () => {
  const today = '2026-12-12';

  it('works out where each piece of homework stands', () => {
    expect(homeworkState({ dueDate: '2026-12-14' }, { status: 'pending' }, today)).toBe('todo');
    expect(homeworkState({ dueDate: '2026-12-10' }, { status: 'pending' }, today)).toBe('overdue');
    expect(homeworkState({ dueDate: '2026-12-10' }, { status: 'late' }, today)).toBe('submitted');
    expect(homeworkState({ dueDate: '2026-12-10' }, { status: 'checked' }, today)).toBe('checked');
    expect(homeworkState({ dueDate: '2026-12-10' }, { status: 'returned' }, today)).toBe('redo');
  });

  it('allows handing in only while the server would accept it', () => {
    expect(
      canSubmit({ dueDate: '2026-12-12', allowLate: false }, { status: 'pending' }, today),
    ).toBe(true);
    expect(
      canSubmit({ dueDate: '2026-12-11', allowLate: false }, { status: 'pending' }, today),
    ).toBe(false);
    expect(
      canSubmit({ dueDate: '2026-12-11', allowLate: true }, { status: 'pending' }, today),
    ).toBe(true);
    expect(
      canSubmit({ dueDate: '2026-12-11', allowLate: false }, { status: 'returned' }, today),
    ).toBe(false);
    expect(
      canSubmit({ dueDate: '2026-12-20', allowLate: true }, { status: 'checked' }, today),
    ).toBe(false);
  });

  it('labels the due date', () => {
    expect(dueLabel('2026-12-12', today)).toBe('Due today');
    expect(dueLabel('2026-12-13', today)).toBe('Due tomorrow');
    expect(dueLabel('2026-12-15', today)).toBe('Due in 3 days');
    expect(dueLabel('2026-12-11', today)).toBe('1 day late');
    expect(dueLabel('2026-12-09', today)).toBe('3 days late');
  });
});

describe('online tests', () => {
  const q = (questionId: number): Pick<PaperQuestion, 'questionId'> => ({ questionId });

  it('knows what counts as answered', () => {
    expect(isAnswered(undefined)).toBe(false);
    expect(isAnswered(null)).toBe(false);
    expect(isAnswered([])).toBe(false);
    expect(isAnswered(['A'])).toBe(true);
    expect(isAnswered(0)).toBe(true);
  });

  it('colours the question palette and sums it up before submitting', () => {
    const answers: Record<number, Answer> = { 1: ['A'], 2: 3.5, 3: [] };
    const review = [2, 4];
    expect(questionState(q(1), answers, review)).toBe('answered');
    expect(questionState(q(2), answers, review)).toBe('answeredReview');
    expect(questionState(q(3), answers, review)).toBe('skipped');
    expect(questionState(q(4), answers, review)).toBe('review');
    expect(paperSummary([q(1), q(2), q(3), q(4)], answers, review)).toEqual({
      answered: 2,
      review: 2,
      skipped: 2,
    });
  });

  it('picks one option for single and toggles for multiple', () => {
    expect(toggleOption('single', ['A'], 'B')).toEqual(['B']);
    expect(toggleOption('single', ['A'], 'A')).toEqual([]);
    expect(toggleOption('multiple', ['C'], 'A')).toEqual(['A', 'C']);
    expect(toggleOption('multiple', ['A', 'C'], 'A')).toEqual(['C']);
    expect(toggleOption('multiple', null, 'B')).toEqual(['B']);
  });

  it('reads typed numbers and clears on nonsense', () => {
    expect(parseNumeric(' 12.5 ')).toBe(12.5);
    expect(parseNumeric('-3')).toBe(-3);
    expect(parseNumeric('1,000')).toBe(1000);
    expect(parseNumeric('')).toBeNull();
    expect(parseNumeric('-')).toBeNull();
    expect(parseNumeric('abc')).toBeNull();
  });

  it('shows maths plainly on a phone', () => {
    expect(plainMaths('Find $x^{2}$ if $\\frac{a}{b} = \\pi$')).toBe('Find x^(2) if (a)/(b) = π');
    expect(plainMaths('$$\\sqrt{2} \\times 3 \\leq 5$$')).toBe('√(2) × 3 ≤ 5');
  });
});

describe('initials', () => {
  it('takes the first and last names', () => {
    expect(initials('Aarav Kumar Sharma')).toBe('AS');
    expect(initials('  priya ')).toBe('P');
    expect(initials('')).toBe('');
  });
});

describe('liveJoinState', () => {
  const s = {
    date: '2026-12-12',
    startTime: '16:00',
    endTime: '17:00',
    status: 'scheduled' as const,
  };
  it('opens a few minutes before the start and closes at the end', () => {
    expect(liveJoinState(s, '2026-12-12', '15:30')).toEqual({ state: 'soon', opensAt: '15:45' });
    expect(liveJoinState(s, '2026-12-12', '15:45').state).toBe('open');
    expect(liveJoinState(s, '2026-12-12', '16:40').state).toBe('open');
    expect(liveJoinState(s, '2026-12-12', '17:00').state).toBe('over');
  });
  it('handles other days, cancelled classes and an early start', () => {
    expect(liveJoinState(s, '2026-12-11', '20:00').state).toBe('later');
    expect(liveJoinState(s, '2026-12-13', '09:00').state).toBe('over');
    expect(liveJoinState({ ...s, status: 'cancelled' }, '2026-12-12', '16:10').state).toBe('over');
    expect(liveJoinState({ ...s, startTime: '00:05' }, '2026-12-12', '00:00', 15).opensAt).toBe(
      '00:00',
    );
  });
});

describe('who may use each app', () => {
  it('lets the super admin and owner into the teacher app', () => {
    expect(canUseApp('teacher', 'teacher')).toBe(true);
    expect(canUseApp('teacher', 'super_admin')).toBe(true);
    expect(canUseApp('teacher', 'owner')).toBe(true);
    expect(canUseApp('teacher', 'front_desk')).toBe(false);
    expect(canUseApp('teacher', 'student')).toBe(false);
    expect(canUseApp('teacher', 'parent')).toBe(false);
  });

  it('keeps the student and parent apps to their own role', () => {
    expect(canUseApp('student', 'student')).toBe(true);
    expect(canUseApp('parent', 'parent')).toBe(true);
    for (const role of ['super_admin', 'owner', 'front_desk', 'teacher'] as const) {
      expect(canUseApp('student', role)).toBe(false);
      expect(canUseApp('parent', role)).toBe(false);
    }
    expect(canUseApp('student', 'parent')).toBe(false);
    expect(canUseApp('parent', 'student')).toBe(false);
  });

  it('marks an admin in the teacher app', () => {
    expect(isAdminInTeacherApp('teacher', 'super_admin')).toBe(true);
    expect(isAdminInTeacherApp('teacher', 'owner')).toBe(true);
    expect(isAdminInTeacherApp('teacher', 'teacher')).toBe(false);
    expect(isAdminInTeacherApp('student', 'student')).toBe(false);
  });

  it('gives an admin every doubt and a teacher their own inbox', () => {
    expect(doubtsInboxPath('teacher')).toBe('/doubts');
    expect(doubtsInboxPath('super_admin')).toBe('/doubts?scope=all');
    expect(doubtsInboxPath('owner')).toBe('/doubts?scope=all');
  });
});
