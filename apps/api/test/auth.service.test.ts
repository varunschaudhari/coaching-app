import { describe, expect, it, beforeEach } from 'vitest';
import { loadConfig } from '../src/config';
import { containsPhone } from '../src/auth/service';
import { createTestContext, login, PHONES, STAFF_PASSWORD, type TestContext } from './helpers';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

const signIn = (phone: string, password: string, ip = '10.0.0.1') =>
  ctx.app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { phone, password },
    remoteAddress: ip,
  });

describe('sign-in with mobile number and password', () => {
  it('signs in every role with mobile number and password, no code', async () => {
    for (const phone of [
      PHONES.superAdmin,
      PHONES.owner,
      PHONES.teacher,
      PHONES.student,
      PHONES.parent,
    ]) {
      const res = await signIn(phone, STAFF_PASSWORD);
      expect(res.statusCode, phone).toBe(200);
      const body = res.json();
      expect(body.token).toBeTypeOf('string');
      expect(body.user).toMatchObject({ phone, mustChangePassword: false });
      expect(body.user).not.toHaveProperty('passwordHash');
    }
  });

  it('accepts the number in any common format', async () => {
    expect((await signIn('98000 00004', STAFF_PASSWORD)).statusCode).toBe(200);
    expect((await signIn('+91 98000-00004', STAFF_PASSWORD)).statusCode).toBe(200);
  });

  it('gives the same answer for a wrong password, an unknown number and no password yet', async () => {
    await ctx.repos.users.create({
      name: 'No Password',
      phone: '+919811111111',
      role: 'parent',
      passwordHash: null,
      mustChangePassword: false,
    });
    const wrong = await signIn(PHONES.parent, 'not the password');
    const unknown = await signIn(PHONES.unknown, 'whatever-123');
    const noPassword = await signIn('+919811111111', 'whatever-123');
    for (const res of [wrong, unknown, noPassword]) {
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toEqual({
        code: 'invalid_credentials',
        message: 'The mobile number or password is wrong.',
      });
    }
  });

  it('refuses a deactivated account with the same message', async () => {
    const user = await ctx.repos.users.findByPhone(PHONES.parent);
    await ctx.repos.users.update(user!.id, { isActive: false });
    const res = await signIn(PHONES.parent, STAFF_PASSWORD);
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('invalid_credentials');
  });

  it('rejects a malformed number before checking anything', async () => {
    const res = await signIn('12345', STAFF_PASSWORD);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('locks a number for 15 minutes after 5 wrong tries, then lets it in again', async () => {
    for (let i = 0; i < 5; i++) expect((await signIn(PHONES.parent, 'wrong')).statusCode).toBe(401);
    const locked = await signIn(PHONES.parent, STAFF_PASSWORD);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('too_many_attempts');
    expect(locked.headers['retry-after']).toBe('900');
    // Another number from another network is not affected.
    expect((await signIn(PHONES.student, STAFF_PASSWORD, '10.0.0.2')).statusCode).toBe(200);

    ctx.clock.advance(15 * 60_000 + 1000);
    expect((await signIn(PHONES.parent, STAFF_PASSWORD)).statusCode).toBe(200);
  });

  it('forgets earlier wrong tries after a good sign-in', async () => {
    for (let i = 0; i < 4; i++) await signIn(PHONES.parent, 'wrong');
    expect((await signIn(PHONES.parent, STAFF_PASSWORD)).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) await signIn(PHONES.parent, 'wrong');
    expect((await signIn(PHONES.parent, STAFF_PASSWORD)).statusCode).toBe(200);
  });

  it('limits wrong tries from one network across many numbers', async () => {
    for (let i = 0; i < 50; i++) {
      const phone = `+9198100${String(i).padStart(5, '0')}`;
      await signIn(phone, 'wrong', '10.9.9.9');
    }
    const res = await signIn(PHONES.parent, STAFF_PASSWORD, '10.9.9.9');
    expect(res.statusCode).toBe(429);
    expect((await signIn(PHONES.parent, STAFF_PASSWORD, '10.0.0.3')).statusCode).toBe(200);
  });

  it('records the time of the last sign-in', async () => {
    const res = await signIn(PHONES.teacher, STAFF_PASSWORD);
    expect(res.json().user.lastLoginAt).toBe(ctx.clock.now().toISOString());
  });

  it('has no code sign-in any more', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/otp/request',
      payload: { phone: PHONES.parent },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('first sign-in with a one-time password', () => {
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  async function withOneTimePassword() {
    const user = await ctx.repos.users.findByPhone(PHONES.teacher);
    await ctx.repos.users.update(user!.id, { mustChangePassword: true });
    return login(ctx, PHONES.teacher);
  }

  it('blocks everything but changing the password until the person picks their own', async () => {
    const token = await withOneTimePassword();
    const me = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.mustChangePassword).toBe(true);

    const blocked = await ctx.app.inject({ method: 'GET', url: '/users', headers: bearer(token) });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('password_change_required');

    const changed = await ctx.app.inject({
      method: 'POST',
      url: '/auth/password',
      headers: bearer(token),
      payload: { currentPassword: STAFF_PASSWORD, newPassword: 'my-own-pass-42' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().user.mustChangePassword).toBe(false);

    // The same session carries on, and the new password works next time.
    const after = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(after.json().user.mustChangePassword).toBe(false);
    expect(await login(ctx, PHONES.teacher, 'my-own-pass-42')).toBeTypeOf('string');
    const old = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: PHONES.teacher, password: STAFF_PASSWORD },
    });
    expect(old.statusCode).toBe(401);
  });

  it('signs out other sessions when the password changes', async () => {
    const other = await login(ctx, PHONES.parent);
    const token = await login(ctx, PHONES.parent);
    await ctx.app.inject({
      method: 'POST',
      url: '/auth/password',
      headers: bearer(token),
      payload: { currentPassword: STAFF_PASSWORD, newPassword: 'fresh-pass-77' },
    });
    const res = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(other) });
    expect(res.statusCode).toBe(401);
    const mine = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(mine.statusCode).toBe(200);
  });

  it('checks the current password and the new one', async () => {
    const token = await login(ctx, PHONES.parent);
    const change = (currentPassword: string, newPassword: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/auth/password',
        headers: bearer(token),
        payload: { currentPassword, newPassword },
      });
    expect((await change('wrong', 'good-pass-12')).json().error.details[0].path).toBe(
      'currentPassword',
    );
    expect((await change(STAFF_PASSWORD, 'short1')).statusCode).toBe(400);
    expect((await change(STAFF_PASSWORD, '12345678901')).statusCode).toBe(400);
    expect((await change(STAFF_PASSWORD, STAFF_PASSWORD)).statusCode).toBe(400);
    const phone = await change(STAFF_PASSWORD, 'me9800000005');
    expect(phone.statusCode).toBe(400);
    expect(phone.json().error.message).toMatch(/mobile number/);
  });

  it('spots a mobile number inside a password', () => {
    expect(containsPhone('ab-98000-00005!', '+919800000005')).toBe(true);
    expect(containsPhone('ab-98000-0000!', '+919800000005')).toBe(false);
  });
});

describe('configuration', () => {
  const base = {
    DATABASE_URL: 'mysql://x',
    AUTH_SECRET: 'a'.repeat(32),
  };

  it('no longer needs an SMS provider for sign-in', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).not.toThrow();
    expect(loadConfig(base).login).toEqual({
      maxFailuresPerPhone: 5,
      maxFailuresPerIp: 50,
      windowMs: 15 * 60_000,
    });
  });

  it('still needs the MSG91 settings when MSG91 sends messages', () => {
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'msg91' })).toThrow(/MSG91_AUTH_KEY/);
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'k' })).toThrow(
      /MSG91_SMS_TEMPLATE_ID/,
    );
  });
});
