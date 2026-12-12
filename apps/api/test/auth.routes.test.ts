import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { hashPassword } from '../src/auth/crypto';
import { createMemoryRepositories } from '../src/repositories/memory';
import {
  createTestContext,
  FakeSms,
  login,
  PHONES,
  STAFF_PASSWORD,
  testConfig,
  type TestContext,
} from './helpers';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('sessions', () => {
  it('works with the bearer token (mobile) and the cookie (web), and ends on logout', async () => {
    await ctx.app.inject({
      method: 'POST',
      url: '/auth/otp/request',
      payload: { phone: PHONES.student },
    });
    const verify = await ctx.app.inject({
      method: 'POST',
      url: '/auth/otp/verify',
      payload: { phone: PHONES.student, code: ctx.sms.lastCode(PHONES.student) },
    });
    const { token } = verify.json<{ token: string }>();
    const cookie = verify.cookies.find((c) => c.name === 'sid');
    expect(cookie).toMatchObject({ value: token, httpOnly: true, sameSite: 'Lax', path: '/' });

    const viaBearer = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: bearer(token),
    });
    expect(viaBearer.statusCode).toBe(200);
    expect(viaBearer.json().user.role).toBe('student');

    const viaCookie = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      cookies: { sid: token },
    });
    expect(viaCookie.statusCode).toBe(200);

    const out = await ctx.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: bearer(token),
    });
    expect(out.statusCode).toBe(204);
    const after = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(after.statusCode).toBe(401);
  });

  it('returns 401 without a session or with a made-up token', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/auth/me' })).statusCode).toBe(401);
    const res = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer('nope') });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('unauthorized');
  });

  it('expires sessions after the configured lifetime', async () => {
    const token = await login(ctx, PHONES.parent);
    ctx.clock.advance(30 * 24 * 60 * 60_000);
    const res = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(res.statusCode).toBe(401);
    expect(ctx.tables.sessions).toHaveLength(0);
  });

  it('signs out a user whose account is deactivated', async () => {
    const token = await login(ctx, PHONES.parent);
    (await ctx.repos.users.findByPhone(PHONES.parent))!.isActive = false;
    const res = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(res.statusCode).toBe(401);
  });
});

describe('role-based access to /users', () => {
  it('lets the owner and front desk list users, and no one else', async () => {
    const cases = [
      [PHONES.owner, STAFF_PASSWORD, 200],
      [PHONES.frontDesk, STAFF_PASSWORD, 200],
      [PHONES.teacher, STAFF_PASSWORD, 403],
      [PHONES.student, undefined, 403],
      [PHONES.parent, undefined, 403],
    ] as const;
    for (const [phone, password, status] of cases) {
      const token = await login(ctx, phone, password);
      const res = await ctx.app.inject({ method: 'GET', url: '/users', headers: bearer(token) });
      expect(res.statusCode, phone).toBe(status);
    }
  });

  it('lets the front desk add students and parents but not staff', async () => {
    const token = await login(ctx, PHONES.frontDesk, STAFF_PASSWORD);
    const student = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: { name: 'New Student', phone: '9811111111', role: 'student' },
    });
    expect(student.statusCode).toBe(201);
    expect(student.json()).toMatchObject({ phone: '+919811111111', role: 'student' });

    const teacher = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: {
        name: 'New Teacher',
        phone: '9822222222',
        role: 'teacher',
        password: 'long-enough-pw',
      },
    });
    expect(teacher.statusCode).toBe(403);
  });

  it('lets the owner add staff, with a password', async () => {
    const token = await login(ctx, PHONES.owner, STAFF_PASSWORD);
    const noPassword = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: { name: 'New Teacher', phone: '9822222222', role: 'teacher' },
    });
    expect(noPassword.statusCode).toBe(400);

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: {
        name: 'New Teacher',
        phone: '9822222222',
        role: 'teacher',
        password: 'long-enough-pw',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).not.toHaveProperty('passwordHash');

    // The new teacher can sign in with OTP + that password.
    const teacherToken = await login(ctx, '+919822222222', 'long-enough-pw');
    expect(teacherToken).toBeTypeOf('string');
  });

  it('refuses a password for student accounts and duplicate phone numbers', async () => {
    const token = await login(ctx, PHONES.owner, STAFF_PASSWORD);
    const withPassword = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: { name: 'S', phone: '9833333333', role: 'student', password: 'long-enough-pw' },
    });
    expect(withPassword.statusCode).toBe(400);

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/users',
      headers: bearer(token),
      payload: { name: 'Dup', phone: PHONES.parent, role: 'parent' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('conflict');
  });

  it('reads permissions from the role_permissions table', async () => {
    // A table where the teacher role may also read users.
    const { repos } = createMemoryRepositories([
      { role: 'teacher', permission: 'users.read' },
      { role: 'teacher', permission: 'not.a.real.permission' },
    ]);
    await repos.users.create({
      name: 'T',
      phone: PHONES.teacher,
      role: 'teacher',
      passwordHash: await hashPassword(STAFF_PASSWORD),
    });
    const sms = new FakeSms();
    const app = await buildApp({ config: testConfig, repos, sms, logger: false });
    await app.inject({
      method: 'POST',
      url: '/auth/otp/request',
      payload: { phone: PHONES.teacher },
    });
    const verify = await app.inject({
      method: 'POST',
      url: '/auth/otp/verify',
      payload: {
        phone: PHONES.teacher,
        code: sms.lastCode(PHONES.teacher),
        password: STAFF_PASSWORD,
      },
    });
    expect(verify.json().permissions).toEqual(['users.read']);
    const res = await app.inject({
      method: 'GET',
      url: '/users',
      headers: bearer(verify.json().token),
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('basics', () => {
  it('serves /health and a JSON 404', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/health' })).json()).toEqual({
      status: 'ok',
    });
    const res = await ctx.app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });

  it('allows the configured web origin with credentials', async () => {
    const res = await ctx.app.inject({
      method: 'OPTIONS',
      url: '/auth/me',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' },
    });
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});
