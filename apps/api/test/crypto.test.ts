import { describe, expect, it } from 'vitest';
import {
  generateOtp,
  generateSessionToken,
  hashOtp,
  hashPassword,
  hashSessionToken,
  verifyOtpHash,
  verifyPassword,
} from '../src/auth/crypto';

describe('auth crypto', () => {
  it('generates 6-digit codes', () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  it('binds an OTP hash to the phone and secret', () => {
    const hash = hashOtp('secret', '+919876543210', '123456');
    expect(verifyOtpHash('secret', '+919876543210', '123456', hash)).toBe(true);
    expect(verifyOtpHash('secret', '+919876543210', '123457', hash)).toBe(false);
    expect(verifyOtpHash('secret', '+919876543211', '123456', hash)).toBe(false);
    expect(verifyOtpHash('other', '+919876543210', '123456', hash)).toBe(false);
    expect(verifyOtpHash('secret', '+919876543210', '123456', 'not-hex')).toBe(false);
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
