import { beforeEach, describe, expect, it } from 'vitest';
import { hashSessionToken } from '../src/auth/crypto';
import { loadConfig } from '../src/config';
import { createTestContext, login, PHONES, STAFF_PASSWORD, type TestContext } from './helpers';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

const requestOtp = (phone: string) =>
  ctx.app.inject({ method: 'POST', url: '/auth/otp/request', payload: { phone } });

const verify = (phone: string, code: string, password?: string) =>
  ctx.app.inject({ method: 'POST', url: '/auth/otp/verify', payload: { phone, code, password } });

describe('OTP request', () => {
  it('sends a code to a registered number and accepts local formats', async () => {
    const res = await requestOtp('98000 00005');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ retryAfterSeconds: 30 });
    expect(ctx.sms.sent).toHaveLength(1);
    expect(ctx.sms.sent[0]).toMatchObject({ phone: PHONES.parent });
    expect(ctx.sms.sent[0]!.code).toMatch(/^\d{6}$/);
  });

  it('answers the same way for an unknown number but sends nothing', async () => {
    const known = await requestOtp(PHONES.parent);
    const unknown = await requestOtp(PHONES.unknown);
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual(known.json());
    expect(ctx.sms.sent.map((s) => s.phone)).toEqual([PHONES.parent]);
  });

  it('never stores the code itself', async () => {
    await requestOtp(PHONES.parent);
    const code = ctx.sms.lastCode(PHONES.parent);
    expect(JSON.stringify(ctx.tables.otps)).not.toContain(`"${code}"`);
  });

  it('rejects an invalid phone number', async () => {
    const res = await requestOtp('12345');
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('enforces the resend cooldown', async () => {
    await requestOtp(PHONES.parent);
    ctx.clock.advance(10_000);
    const res = await requestOtp(PHONES.parent);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('rate_limited');
    expect(res.headers['retry-after']).toBe('20');
  });

  it('limits codes per hour, for unknown numbers too', async () => {
    for (const phone of [PHONES.parent, PHONES.unknown]) {
      for (let i = 0; i < 5; i++) {
        expect((await requestOtp(phone)).statusCode).toBe(200);
        ctx.clock.advance(31_000);
      }
      expect((await requestOtp(phone)).statusCode).toBe(429);
    }
    ctx.clock.advance(60 * 60_000);
    expect((await requestOtp(PHONES.parent)).statusCode).toBe(200);
  });

  it('returns 503 when the SMS provider fails', async () => {
    ctx.sms.fail = true;
    const res = await requestOtp(PHONES.parent);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('sms_unavailable');
  });
});

describe('OTP verify', () => {
  it('signs in a parent with the code alone', async () => {
    await requestOtp(PHONES.parent);
    const res = await verify(PHONES.parent, ctx.sms.lastCode(PHONES.parent));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user).toMatchObject({
      phone: PHONES.parent,
      role: 'parent',
      name: 'Parent Sunita',
    });
    expect(body.permissions).toEqual(['timetable.read']);
    expect(body.token).toBeTypeOf('string');
    expect(ctx.tables.sessions[0]!.tokenHash).toBe(hashSessionToken(body.token));
  });

  it('rejects a wrong code', async () => {
    await requestOtp(PHONES.parent);
    const code = ctx.sms.lastCode(PHONES.parent);
    const wrong = code === '000000' ? '111111' : '000000';
    const res = await verify(PHONES.parent, wrong);
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('invalid_credentials');
  });

  it('locks the code after 5 wrong tries, even if the right code comes next', async () => {
    await requestOtp(PHONES.parent);
    const code = ctx.sms.lastCode(PHONES.parent);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(PHONES.parent, wrong)).statusCode).toBe(401);
    const res = await verify(PHONES.parent, code);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('too_many_attempts');
  });

  it('rejects an expired code', async () => {
    await requestOtp(PHONES.parent);
    ctx.clock.advance(5 * 60_000 + 1);
    expect((await verify(PHONES.parent, ctx.sms.lastCode(PHONES.parent))).statusCode).toBe(401);
  });

  it('accepts a code only once', async () => {
    await requestOtp(PHONES.parent);
    const code = ctx.sms.lastCode(PHONES.parent);
    expect((await verify(PHONES.parent, code)).statusCode).toBe(200);
    expect((await verify(PHONES.parent, code)).statusCode).toBe(401);
  });

  it('cancels the old code when a new one is sent', async () => {
    await requestOtp(PHONES.parent);
    const first = ctx.sms.lastCode(PHONES.parent);
    ctx.clock.advance(31_000);
    await requestOtp(PHONES.parent);
    const second = ctx.sms.lastCode(PHONES.parent);
    if (first !== second) expect((await verify(PHONES.parent, first)).statusCode).toBe(401);
    expect((await verify(PHONES.parent, second)).statusCode).toBe(200);
  });

  it('cannot sign in an unknown number', async () => {
    await requestOtp(PHONES.unknown);
    for (const code of ['000000', '123456']) {
      expect((await verify(PHONES.unknown, code)).statusCode).toBe(401);
    }
  });

  it('refuses a deactivated account', async () => {
    const user = await ctx.repos.users.findByPhone(PHONES.student);
    user!.isActive = false;
    await requestOtp(PHONES.student);
    expect(ctx.sms.sent).toHaveLength(0);
  });

  it.each([
    ['owner', PHONES.owner],
    ['front_desk', PHONES.frontDesk],
    ['teacher', PHONES.teacher],
  ])('requires the password as well for staff (%s)', async (role, phone) => {
    await requestOtp(phone);
    const code = ctx.sms.lastCode(phone);
    expect((await verify(phone, code)).statusCode).toBe(401);
    expect((await verify(phone, code, 'wrong password!')).statusCode).toBe(401);
    const res = await verify(phone, code, STAFF_PASSWORD);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.role).toBe(role);
  });

  it('gives the owner every permission', async () => {
    const token = await login(ctx, PHONES.owner, STAFF_PASSWORD);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.json().permissions).toContain('staff.manage');
    expect(me.json().permissions).toContain('refunds.approve');
  });
});

describe('store review sign-in', () => {
  const review = { phones: [PHONES.parent], code: '246810' };

  it('signs the review number in with the fixed code and sends no SMS', async () => {
    ctx = await createTestContext({ reviewLogin: review });
    expect((await requestOtp(PHONES.parent)).statusCode).toBe(200);
    expect(ctx.sms.sent).toHaveLength(0);
    expect((await verify(PHONES.parent, '135790')).statusCode).toBe(401);
    expect((await verify(PHONES.parent, '246810')).statusCode).toBe(200);
  });

  it('still asks for a code first and leaves other numbers alone', async () => {
    ctx = await createTestContext({ reviewLogin: review });
    expect((await verify(PHONES.parent, '246810')).statusCode).toBe(401);
    await requestOtp(PHONES.student);
    expect(ctx.sms.sent.map((s) => s.phone)).toEqual([PHONES.student]);
    expect(ctx.sms.lastCode(PHONES.student)).not.toBe('246810');
  });

  it('keeps the staff password for staff review numbers', async () => {
    ctx = await createTestContext({ reviewLogin: { phones: [PHONES.owner], code: '246810' } });
    await requestOtp(PHONES.owner);
    expect((await verify(PHONES.owner, '246810')).statusCode).not.toBe(200);
    expect((await verify(PHONES.owner, '246810', STAFF_PASSWORD)).statusCode).toBe(200);
  });
});

describe('review sign-in settings', () => {
  const base = {
    DATABASE_URL: 'mysql://u:p@localhost:3306/db',
    AUTH_SECRET: 'x'.repeat(40),
  };

  it('is off unless both values are set', () => {
    expect(loadConfig(base).reviewLogin).toBeUndefined();
    expect(() => loadConfig({ ...base, REVIEW_LOGIN_CODE: '246810' })).toThrow(/both/);
    expect(() => loadConfig({ ...base, REVIEW_LOGIN_PHONES: '9800000005' })).toThrow(/both/);
  });

  it('normalises the numbers and checks the code', () => {
    const config = loadConfig({
      ...base,
      REVIEW_LOGIN_PHONES: '98000 00005, +919800000004',
      REVIEW_LOGIN_CODE: '246810',
    });
    expect(config.reviewLogin).toEqual({
      phones: ['+919800000005', '+919800000004'],
      code: '246810',
    });
    expect(() =>
      loadConfig({ ...base, REVIEW_LOGIN_PHONES: '9800000005', REVIEW_LOGIN_CODE: '111111' }),
    ).toThrow(/digits/);
    expect(() =>
      loadConfig({ ...base, REVIEW_LOGIN_PHONES: '12345', REVIEW_LOGIN_CODE: '246810' }),
    ).toThrow(/mobile/);
  });
});
