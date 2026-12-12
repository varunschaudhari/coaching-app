import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';

describeDb('settings, audit, notifications and jobs', () => {
  let t: ApiTestContext;
  beforeAll(async () => {
    t = await createApiTestContext();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('serves public branding without sign-in, with defaults', async () => {
    const res = await t.ok<{ branding: { primaryColor: string }; institute: { name: string } }>(
      null,
      'GET',
      '/settings/public',
    );
    expect(res.branding.primaryColor).toBe('#4f46e5');
    expect(res.institute.name).toBe('Your Coaching Institute');
  });

  it('lets the owner change settings and records it in the audit log', async () => {
    const saved = await t.ok<{ name: string; gstin: string }>(
      'owner',
      'PUT',
      '/settings/institute',
      { name: 'Prerna Academy', gstin: '27aapfu0939f1zv', city: 'Pune' },
    );
    expect(saved).toMatchObject({ name: 'Prerna Academy', gstin: '27AAPFU0939F1ZV' });

    const pub = await t.ok<{ institute: { name: string } }>(null, 'GET', '/settings/public');
    expect(pub.institute.name).toBe('Prerna Academy');

    const audit = await t.ok<{ items: Array<{ action: string; actorName: string }> }>(
      'owner',
      'GET',
      '/audit-logs?entity=settings',
    );
    expect(audit.items[0]).toMatchObject({ action: 'settings.update', actorName: 'Owner Asha' });
  });

  it('rejects bad settings and non-owners', async () => {
    const bad = await t.call('owner', 'PUT', '/settings/institute', { gstin: 'NOT-A-GSTIN' });
    expect(bad.status).toBe(400);
    const desk = await t.call('frontDesk', 'PUT', '/settings/fees', { gstRatePercent: 5 });
    expect(desk.status).toBe(403);
    const unknown = await t.call('owner', 'PUT', '/settings/nope', {});
    expect(unknown.status).toBe(400);
  });

  it('queues messages, sends them from the cron, and falls back to SMS', async () => {
    await t.ok(
      'parent',
      'POST',
      '/me/push-tokens',
      { token: 'ExponentPushToken[abc123xyz]', platform: 'android' },
      204,
    );
    // Daytime in India so WhatsApp is not held for quiet hours.
    t.clock.current = new Date('2026-12-12T06:00:00Z');
    const result = await t.services.notifier.notify({
      template: 'fee.reminder',
      params: { student: 'Kabir', amount: '₹5,000', dueDate: '15 Dec', institute: 'Prerna' },
      userIds: [t.users.parent.id],
      source: 'test:1',
    });
    expect(result).toEqual({ queued: 2, skipped: 0 });

    await t.runJobs();
    expect(t.providers.push.sent).toHaveLength(1);
    expect(t.providers.whatsapp.sent[0]).toMatchObject({
      phone: t.users.parent.phone,
      template: 'fee_reminder',
      params: ['Kabir', '₹5,000', '15 Dec', 'Prerna'],
    });

    // WhatsApp keeps failing: after the last retry the message goes out by SMS.
    t.providers.whatsapp.fail = true;
    await t.services.notifier.notify({
      template: 'attendance.absent',
      params: { student: 'Kabir', subject: 'Physics', date: '12 Dec', institute: 'Prerna' },
      userIds: [t.users.parent.id],
      channels: ['whatsapp'],
    });
    for (let i = 0; i < 6; i++) {
      await t.runJobs();
      t.clock.advance(61 * 60_000);
    }
    expect(t.sms.texts.at(-1)?.text).toContain('Kabir was absent for Physics');
    t.providers.whatsapp.fail = false;

    const log = await t.ok<{ items: Array<{ channel: string; status: string; to: string }> }>(
      'frontDesk',
      'GET',
      '/notifications/log?limit=10',
    );
    expect(log.items.map((i) => `${i.channel}:${i.status}`)).toEqual([
      'sms:sent',
      'whatsapp:failed',
      'whatsapp:sent',
      'push:sent',
    ]);
    expect(log.items.find((i) => i.channel === 'push')?.to).toBe('App');
  });

  it('holds WhatsApp until quiet hours end', async () => {
    t.clock.current = new Date('2026-12-12T17:00:00Z'); // 22:30 IST
    await t.services.notifier.notify({
      template: 'notice.general',
      params: { title: 'Holiday', body: 'Closed tomorrow', institute: 'Prerna' },
      userIds: [t.users.student.id],
      channels: ['whatsapp'],
    });
    const before = t.providers.whatsapp.sent.length;
    await t.runJobs();
    expect(t.providers.whatsapp.sent.length).toBe(before);
    t.clock.current = new Date('2026-12-13T02:31:00Z'); // 08:01 IST
    await t.runJobs();
    expect(t.providers.whatsapp.sent.length).toBe(before + 1);
  });

  it('drops push tokens the push service says are gone', async () => {
    t.providers.push.invalid.add('ExponentPushToken[abc123xyz]');
    await t.services.notifier.notify({
      template: 'homework.assigned',
      params: { subject: 'Maths', title: 'Ex 4.1', dueDate: '14 Dec' },
      userIds: [t.users.parent.id],
      channels: ['push'],
    });
    await t.runJobs();
    expect(await t.count('push_tokens')).toBe(0);
  });

  it('runs jobs once, retries failures, and ignores duplicate unique keys', async () => {
    let calls = 0;
    t.services.jobs.register('test.flaky', async () => {
      calls++;
      if (calls < 2) throw new Error('first try fails');
    });
    await t.services.jobs.enqueue('test.flaky', {}, { uniqueKey: 'flaky-1' });
    await t.services.jobs.enqueue('test.flaky', {}, { uniqueKey: 'flaky-1' });
    await t.runJobs();
    expect(calls).toBe(1);
    t.clock.advance(2 * 60_000);
    await t.runJobs();
    expect(calls).toBe(2);
    const summary = await t.ok<{ failed: number; pending: number }>('owner', 'GET', '/system/jobs');
    expect(summary.pending).toBe(0);
  });

  it('audits staff creation', async () => {
    await t.ok('owner', 'POST', '/users', {
      name: 'Teacher Anil',
      phone: '9800000077',
      role: 'teacher',
      password: 'a-long-password-123',
    });
    const audit = await t.ok<{ items: Array<{ action: string; summary: string }> }>(
      'owner',
      'GET',
      '/audit-logs?entity=user',
    );
    expect(audit.items[0]).toMatchObject({ action: 'staff.create' });
  });
});
