import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { hashPassword } from '../src/auth/crypto';
import { createMemoryRepositories } from '../src/repositories/memory';
import {
  createTestContext,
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
const OTP_FORMAT = /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/;

describe('sessions', () => {
  it('works with the bearer token (mobile) and the cookie (web), and ends on logout', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: PHONES.student, password: STAFF_PASSWORD },
    });
    const { token } = res.json<{ token: string }>();
    const cookie = res.cookies.find((c) => c.name === 'sid');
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

describe('accounts are added by the super admin', () => {
  const as = async (phone: string) => bearer(await login(ctx, phone));
  const addStaff = async (headers: Record<string, string>, payload: object) =>
    ctx.app.inject({ method: 'POST', url: '/users', headers, payload });

  it('lets office staff read the account list, and no one else', async () => {
    const cases = [
      [PHONES.superAdmin, 200],
      [PHONES.owner, 200],
      [PHONES.frontDesk, 200],
      [PHONES.teacher, 403],
      [PHONES.student, 403],
      [PHONES.parent, 403],
    ] as const;
    for (const [phone, status] of cases) {
      const res = await ctx.app.inject({ method: 'GET', url: '/users', headers: await as(phone) });
      expect(res.statusCode, phone).toBe(status);
    }
  });

  it('lets only the super admin add staff', async () => {
    const payload = { name: 'New Teacher', phone: '9822222222', role: 'teacher' };
    for (const phone of [PHONES.owner, PHONES.frontDesk, PHONES.teacher]) {
      const res = await addStaff(await as(phone), payload);
      expect(res.statusCode, phone).toBe(403);
    }
    const created = await addStaff(await as(PHONES.superAdmin), payload);
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.user).toMatchObject({
      phone: '+919822222222',
      role: 'teacher',
      mustChangePassword: true,
      isActive: true,
    });
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(body.oneTimePassword).toMatch(OTP_FORMAT);

    // The one-time password works once, and then the person must pick their own.
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: '9822222222', password: body.oneTimePassword },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.mustChangePassword).toBe(true);
    const users = await ctx.app.inject({
      method: 'GET',
      url: '/users',
      headers: bearer(res.json().token),
    });
    expect(users.json().error.code).toBe('password_change_required');
  });

  it('sends students and parents to the admission form', async () => {
    const res = await addStaff(await as(PHONES.superAdmin), {
      name: 'S',
      phone: '9833333333',
      role: 'student',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/admission form/);
  });

  it('refuses a password in the request and duplicate mobile numbers', async () => {
    const headers = await as(PHONES.superAdmin);
    const withPassword = await addStaff(headers, {
      name: 'T',
      phone: '9833333333',
      role: 'teacher',
      password: 'long-enough-pw',
    });
    expect(withPassword.statusCode).toBe(400);

    const duplicate = await addStaff(headers, {
      name: 'Dup',
      phone: PHONES.parent,
      role: 'front_desk',
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('conflict');
  });

  it('lets the super admin add another super admin', async () => {
    const res = await addStaff(await as(PHONES.superAdmin), {
      name: 'Second Admin',
      phone: '9844444444',
      role: 'super_admin',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.role).toBe('super_admin');
  });

  it('edits and deactivates accounts, and signs a deactivated person out', async () => {
    const admin = await as(PHONES.superAdmin);
    const teacher = await ctx.repos.users.findByPhone(PHONES.teacher);
    const teacherToken = await login(ctx, PHONES.teacher);

    const renamed = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${teacher!.id}`,
      headers: admin,
      payload: { name: 'Meera Joshi', role: 'front_desk' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: 'Meera Joshi', role: 'front_desk' });

    const off = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${teacher!.id}`,
      headers: admin,
      payload: { isActive: false },
    });
    expect(off.json().isActive).toBe(false);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: bearer(teacherToken),
    });
    expect(me.statusCode).toBe(401);
    const signIn = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: PHONES.teacher, password: STAFF_PASSWORD },
    });
    expect(signIn.statusCode).toBe(401);

    const back = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${teacher!.id}`,
      headers: admin,
      payload: { isActive: true },
    });
    expect(back.json().isActive).toBe(true);
  });

  it('keeps students and parents in their role and a super admin in charge', async () => {
    const admin = await as(PHONES.superAdmin);
    const student = await ctx.repos.users.findByPhone(PHONES.student);
    const promote = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${student!.id}`,
      headers: admin,
      payload: { role: 'teacher' },
    });
    expect(promote.statusCode).toBe(400);

    const self = await ctx.repos.users.findByPhone(PHONES.superAdmin);
    const ownRole = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${self!.id}`,
      headers: admin,
      payload: { role: 'owner' },
    });
    expect(ownRole.statusCode).toBe(403);
    const ownOff = await ctx.app.inject({
      method: 'PATCH',
      url: `/users/${self!.id}`,
      headers: admin,
      payload: { isActive: false },
    });
    expect(ownOff.statusCode).toBe(403);
  });

  it('does not let the owner touch a super admin or staff', async () => {
    const owner = await as(PHONES.owner);
    const admin = await ctx.repos.users.findByPhone(PHONES.superAdmin);
    for (const [method, url, payload] of [
      ['PATCH', `/users/${admin!.id}`, { isActive: false }],
      ['POST', `/users/${admin!.id}/reset-password`, undefined],
    ] as const) {
      const res = await ctx.app.inject({ method, url, headers: owner, payload });
      expect(res.statusCode, url).toBe(403);
    }
  });

  it('resets a forgotten password to a new one-time password', async () => {
    const admin = await as(PHONES.superAdmin);
    const parent = await ctx.repos.users.findByPhone(PHONES.parent);
    const oldToken = await login(ctx, PHONES.parent);
    for (let i = 0; i < 5; i++) {
      await ctx.app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { phone: PHONES.parent, password: 'forgot it' },
      });
    }

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/users/${parent!.id}/reset-password`,
      headers: admin,
    });
    expect(res.statusCode).toBe(200);
    const { user, oneTimePassword } = res.json();
    expect(user.mustChangePassword).toBe(true);
    expect(oneTimePassword).toMatch(OTP_FORMAT);

    // Old sessions end, the old password stops working, and the lock from wrong tries is lifted.
    const me = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(oldToken) });
    expect(me.statusCode).toBe(401);
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/auth/login',
          payload: { phone: PHONES.parent, password: oneTimePassword },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('refuses a reset of your own password or of a deactivated account', async () => {
    const admin = await as(PHONES.superAdmin);
    const self = await ctx.repos.users.findByPhone(PHONES.superAdmin);
    const own = await ctx.app.inject({
      method: 'POST',
      url: `/users/${self!.id}/reset-password`,
      headers: admin,
    });
    expect(own.statusCode).toBe(400);

    const teacher = await ctx.repos.users.findByPhone(PHONES.teacher);
    await ctx.repos.users.update(teacher!.id, { isActive: false });
    const inactive = await ctx.app.inject({
      method: 'POST',
      url: `/users/${teacher!.id}/reset-password`,
      headers: admin,
    });
    expect(inactive.statusCode).toBe(400);
  });

  it('signs an account out everywhere without changing its password', async () => {
    const admin = await as(PHONES.superAdmin);
    const student = await ctx.repos.users.findByPhone(PHONES.student);
    const token = await login(ctx, PHONES.student);
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/users/${student!.id}/sign-out`,
      headers: admin,
    });
    expect(res.statusCode).toBe(204);
    const me = await ctx.app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(me.statusCode).toBe(401);
    expect(await login(ctx, PHONES.student)).toBeTypeOf('string');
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
      mustChangePassword: false,
    });
    const app = await buildApp({ config: testConfig, repos, logger: false });
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: PHONES.teacher, password: STAFF_PASSWORD },
    });
    expect(res.json().permissions).toEqual(['users.read']);
    const list = await app.inject({
      method: 'GET',
      url: '/users',
      headers: bearer(res.json().token),
    });
    expect(list.statusCode).toBe(200);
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
