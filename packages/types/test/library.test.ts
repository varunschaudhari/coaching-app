import { describe, expect, it } from 'vitest';
import {
  doubtKeywords,
  doubtReplyBodySchema,
  doubtSimilarity,
  materialBodySchema,
  watchPercent,
  watermarkText,
  youtubeId,
} from '../src';

describe('youtubeId', () => {
  it.each([
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('reads %s', (input, id) => expect(youtubeId(input)).toBe(id));

  it.each(['https://vimeo.com/123', 'not a link', 'https://youtube.com/watch?v=short', ''])(
    'rejects %s',
    (input) => expect(youtubeId(input)).toBeNull(),
  );
});

describe('materialBodySchema', () => {
  const base = { subjectId: 1, title: 'Kinematics notes', batchIds: [2, 2, 3] };

  it('needs a file for notes and drops duplicate batches', () => {
    expect(materialBodySchema.safeParse({ ...base, kind: 'notes' }).success).toBe(false);
    const m = materialBodySchema.parse({ ...base, kind: 'notes', fileIds: [9] });
    expect(m.batchIds).toEqual([2, 3]);
    expect(m.video).toBeNull();
    expect(m.url).toBeNull();
  });

  it('normalises a YouTube link to its id', () => {
    const m = materialBodySchema.parse({
      ...base,
      kind: 'video',
      video: { provider: 'youtube', ref: 'https://youtu.be/dQw4w9WgXcQ', durationMinutes: 45 },
    });
    expect(m.video).toEqual({ provider: 'youtube', ref: 'dQw4w9WgXcQ', durationMinutes: 45 });
  });

  it('checks the video and link fields', () => {
    const bad = materialBodySchema.safeParse({
      ...base,
      kind: 'video',
      video: { provider: 'vdocipher', ref: 'nope' },
    });
    expect(bad.success).toBe(false);
    expect(
      materialBodySchema.safeParse({
        ...base,
        kind: 'video',
        video: { provider: 'vdocipher', ref: 'a'.repeat(32) },
      }).success,
    ).toBe(true);
    expect(
      materialBodySchema.safeParse({ ...base, kind: 'link', url: 'http://x.com' }).success,
    ).toBe(false);
    expect(
      materialBodySchema.safeParse({ ...base, kind: 'link', url: 'https://ncert.nic.in/x' })
        .success,
    ).toBe(true);
  });
});

describe('progress and watermark', () => {
  it('works out the percent watched', () => {
    expect(watchPercent(30, 120)).toBe(25);
    expect(watchPercent(500, 120)).toBe(100);
    expect(watchPercent(30, null)).toBe(0);
  });

  it('shows only the last four digits of the phone', () => {
    expect(watermarkText('Kabir', '+919876543210')).toBe('Kabir · ••••3210');
    expect(watermarkText('Kabir', null)).toBe('Kabir');
  });
});

describe('doubts', () => {
  it('keeps the words that matter', () => {
    expect(doubtKeywords('Sir please explain why the forces on a moving block are equal?')).toEqual(
      ['forc', 'mov', 'block', 'equal'],
    );
  });

  it('scores similar doubts higher, more so in the same chapter', () => {
    const a = { words: doubtKeywords('Friction force on block on incline'), chapterId: 4 };
    const b = {
      words: doubtKeywords('How to find friction on a block kept on an incline'),
      chapterId: 4,
    };
    const c = { words: doubtKeywords('Balancing redox equations in acid'), chapterId: 9 };
    const sim = doubtSimilarity(a, b);
    expect(sim).toBeGreaterThan(0.7);
    expect(doubtSimilarity(a, c)).toBe(0);
    expect(doubtSimilarity(a, { ...b, chapterId: 5 })).toBeLessThan(sim);
  });

  it('needs a reply or a file', () => {
    expect(doubtReplyBodySchema.safeParse({ body: '  ' }).success).toBe(false);
    expect(doubtReplyBodySchema.safeParse({ fileIds: [3] }).success).toBe(true);
  });
});
