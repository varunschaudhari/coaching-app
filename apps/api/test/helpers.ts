import type { Role } from '@coaching/types';
import { buildApp } from '../src/app';
import { hashPassword } from '../src/auth/crypto';
import { DEFAULT_LOGIN_POLICY, type AppConfig } from '../src/config';
import { createMemoryRepositories } from '../src/repositories/memory';
import type { SmsProvider } from '../src/notify/providers';

export const STAFF_PASSWORD = 'correct horse battery';

export class FakeSms implements SmsProvider {
  readonly name = 'fake';
  texts: Array<{ phone: string; text: string }> = [];
  fail = false;
  async sendText(phone: string, text: string) {
    if (this.fail) throw new Error('provider down');
    this.texts.push({ phone, text });
    return {};
  }
}

export class TestClock {
  current = new Date('2026-12-12T10:00:00Z');
  now = () => new Date(this.current);
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export const testConfig: AppConfig = {
  env: 'test',
  isProduction: false,
  port: 0,
  host: '127.0.0.1',
  logLevel: 'silent',
  databaseUrl: 'mysql://unused',
  authSecret: 'test-secret-test-secret-test-secret-123',
  corsOrigins: ['http://localhost:5173'],
  sessionTtlMs: 30 * 24 * 60 * 60_000,
  smsProvider: 'console',
  whatsappProvider: 'console',
  pushProvider: 'console',
  msg91: {},
  uploadDir: '/tmp/coaching-test-uploads',
  publicApiUrl: 'http://api.test',
  // No keys: the payment gateway runs in its built-in test mode.
  razorpay: {},
  vdocipher: {},
  login: DEFAULT_LOGIN_POLICY,
};

export const PHONES = {
  superAdmin: '+919800000006',
  owner: '+919800000001',
  frontDesk: '+919800000002',
  teacher: '+919800000003',
  student: '+919800000004',
  parent: '+919800000005',
  unknown: '+919800000099',
} as const;

export async function createTestContext(overrides: Partial<AppConfig> = {}) {
  const { repos, tables } = createMemoryRepositories();
  const clock = new TestClock();
  const passwordHash = await hashPassword(STAFF_PASSWORD);

  const seed = async (name: string, phone: string, role: Role) =>
    repos.users.create({ name, phone, role, passwordHash, mustChangePassword: false });

  await seed('Super Admin Varsha', PHONES.superAdmin, 'super_admin');
  await seed('Owner Asha', PHONES.owner, 'owner');
  await seed('Desk Ravi', PHONES.frontDesk, 'front_desk');
  await seed('Teacher Meera', PHONES.teacher, 'teacher');
  await seed('Student Kabir', PHONES.student, 'student');
  await seed('Parent Sunita', PHONES.parent, 'parent');

  const app = await buildApp({
    config: { ...testConfig, ...overrides },
    repos,
    now: clock.now,
    logger: false,
  });
  return { app, repos, tables, clock };
}

export type TestContext = Awaited<ReturnType<typeof createTestContext>>;

/** Signs in through the HTTP API with mobile number and password; returns the session token. */
export async function login(ctx: TestContext, phone: string, password = STAFF_PASSWORD) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { phone, password },
  });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
  return res.json<{ token: string }>().token;
}
