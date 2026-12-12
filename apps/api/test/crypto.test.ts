import { describe, expect, it } from 'vitest';
import {
  burnPasswordCheck,
  generateOneTimePassword,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../src/auth/crypto';

describe('auth crypto', () => {
  it('makes readable one-time passwords with no look-alike characters', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const pw = generateOneTimePassword();
      expect(pw).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
      expect(pw).not.toMatch(/[01ilo]/);
      seen.add(pw);
    }
    expect(seen.size).toBe(300);
  });

  it('runs a throwaway password check without failing', async () => {
    await expect(burnPasswordCheck('anything')).resolves.toBeUndefined();
  });

  it('hashes and verifies passwords with a random salt', async () => {
    const a = await hashPassword('s3cret-password');
    const b = await hashPassword('s3cret-password');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('s3cret-password', a)).toBe(true);
    expect(await verifyPassword('wrong-password', a)).toBe(false);
    expect(await verifyPassword('s3cret-password', 'garbage')).toBe(false);
  });

  it('creates unguessable session tokens and stores only their hash', () => {
    const token = generateSessionToken();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(hashSessionToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(token)).not.toContain(token);
  });
});
