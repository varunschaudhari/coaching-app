import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { Role } from '@coaching/types';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import { describe } from 'vitest';
import { buildApp } from '../src/app';
import { hashPassword } from '../src/auth/crypto';
import { createDb } from '../src/db/client';
import { seedRolePermissions } from '../src/db/seed-permissions';
import type {
  NotificationProviders,
  PushMessage,
  PushProvider,
  WhatsAppProvider,
} from '../src/notify/providers';
import { createDrizzleRepositories } from '../src/repositories/drizzle';
import { FakeSms, PHONES, STAFF_PASSWORD, TestClock, testConfig } from './helpers';

/**
 * Tests that need MySQL/MariaDB run when TEST_DATABASE_URL is set, for example
 *   TEST_DATABASE_URL=mysql://coaching:devpass@127.0.0.1:3306/coaching_test pnpm test
 * The user needs CREATE/DROP rights on databases named coaching_test*. Each test file gets its
 * own fresh database. CI always sets it, and fails if it is missing.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL && process.env.CI) {
  throw new Error('TEST_DATABASE_URL must be set in CI so the database tests run');
}
export const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

export async function createTestDatabase() {
  const base = new URL(TEST_DATABASE_URL!);
  const name = `coaching_test_${process.pid}_${randomBytes(3).toString('hex')}`;
  const admin = await mysql.createConnection({
    host: base.hostname,
    port: Number(base.port || 3306),
    user: decodeURIComponent(base.username),
    password: decodeURIComponent(base.password),
  });
  await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  const { db, pool } = createDb(url.toString());
  await migrate(db, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
  await seedRolePermissions(db);
  return {
    db,
    pool,
    async drop() {
      await pool.end();
      await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
      await admin.end();
    },
  };
}

export class FakeWhatsApp implements WhatsAppProvider {
  readonly name = 'fake';
  sent: Array<{ phone: string; template: string; params: string[]; text: string }> = [];
  fail = false;
  async sendTemplate(phone: string, template: string, params: string[], text: string) {
    if (this.fail) throw new Error('whatsapp down');
    this.sent.push({ phone, template, params, text });
    return { providerMessageId: `wa-${this.sent.length}` };
  }
}

export class FakePush implements PushProvider {
  readonly name = 'fake';
  sent: Array<{ tokens: string[]; message: PushMessage }> = [];
  invalid = new Set<string>();
  async send(tokens: string[], message: PushMessage) {
    this.sent.push({ tokens, message });
    return { invalidTokens: tokens.filter((t) => this.invalid.has(t)) };
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function createApiTestContext() {
  const database = await createTestDatabase();
  const { db } = database;
  const repos = createDrizzleRepositories(db);
  const sms = new FakeSms();
  const providers: NotificationProviders & { whatsapp: FakeWhatsApp; push: FakePush } = {
    sms,
    whatsapp: new FakeWhatsApp(),
    push: new FakePush(),
  };
  const clock = new TestClock();
  // Everyone signs in with mobile number and password; tests give every account the same one.
  const passwordHash = await hashPassword(STAFF_PASSWORD);

  const createUser = (name: string, phone: string, role: Role) =>
    repos.users.create({ name, phone, role, passwordHash, mustChangePassword: false });

  const users = {
    superAdmin: await createUser('Super Admin Varsha', PHONES.superAdmin, 'super_admin'),
    owner: await createUser('Owner Asha', PHONES.owner, 'owner'),
    frontDesk: await createUser('Desk Ravi', PHONES.frontDesk, 'front_desk'),
    teacher: await createUser('Teacher Meera', PHONES.teacher, 'teacher'),
    student: await createUser('Student Kabir', PHONES.student, 'student'),
    parent: await createUser('Parent Sunita', PHONES.parent, 'parent'),
  };

  const app = await buildApp({
    config: testConfig,
    db,
    repos,
    providers,
    now: clock.now,
    logger: false,
  });
  const services = app.services!;

  async function login(phone: string, password = STAFF_PASSWORD) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone, password },
    });
    if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
    return res.json<{ token: string }>().token;
  }

  const tokens = {
    superAdmin: await login(PHONES.superAdmin),
    owner: await login(PHONES.owner),
    frontDesk: await login(PHONES.frontDesk),
    teacher: await login(PHONES.teacher),
    student: await login(PHONES.student),
    parent: await login(PHONES.parent),
  };

  /** Calls the API as a signed-in user and returns status plus parsed JSON. */
  async function call<T = unknown>(
    as: keyof typeof tokens | string | null,
    method: Method,
    url: string,
    payload?: unknown,
  ): Promise<{ status: number; body: T; headers: Record<string, unknown>; raw: string }> {
    const token = as == null ? null : as in tokens ? tokens[as as keyof typeof tokens] : as;
    const res = await app.inject({
      method,
      url,
      payload: payload as never,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    let body: unknown;
    try {
      body = res.body ? JSON.parse(res.body) : undefined;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body: body as T, headers: res.headers, raw: res.body };
  }

  /** Calls and fails the test unless the status matches. */
  async function ok<T = unknown>(
    as: keyof typeof tokens | string | null,
    method: Method,
    url: string,
    payload?: unknown,
    status = method === 'POST' ? 201 : 200,
  ): Promise<T> {
    const res = await call<T>(as, method, url, payload);
    if (res.status !== status) {
      throw new Error(`${method} ${url} → ${res.status} (wanted ${status}): ${res.raw}`);
    }
    return res.body;
  }

  /** Creates a student or parent account and returns its id and a session token. */
  async function newUser(name: string, phone: string, role: Role) {
    const user = await createUser(name, phone, role);
    const token = await login(phone);
    return { user, token };
  }

  /**
   * Signs in an account the admission form made, as if the person had already swapped their
   * one-time password for their own.
   */
  async function loginAs(phone: string) {
    const user = await repos.users.findByPhone(phone);
    if (!user) throw new Error(`no account for ${phone}`);
    await repos.users.update(user.id, { passwordHash, mustChangePassword: false });
    return login(phone);
  }

  async function runJobs() {
    await services.jobs.runSchedules();
    return services.jobs.runDue(500);
  }

  async function count(table: string): Promise<number> {
    const [rows] = (await db.execute(
      sql.raw(`SELECT COUNT(*) AS n FROM \`${table}\``),
    )) as unknown as [Array<{ n: number }>];
    return Number(rows[0]?.n);
  }

  return {
    app,
    db,
    services,
    repos,
    sms,
    providers,
    clock,
    users,
    tokens,
    call,
    ok,
    newUser,
    loginAs,
    runJobs,
    count,
    async close() {
      await app.close();
      await database.drop();
    },
  };
}

export type ApiTestContext = Awaited<ReturnType<typeof createApiTestContext>>;
