import { istDate, type NotificationChannel } from '@coaching/types';
import { and, eq, inArray } from 'drizzle-orm';
import type { JobQueue } from '../core/jobs';
import type { SettingsService } from '../core/settings';
import type { Database } from '../db/client';
import { notificationLogs, pushTokens, userPreferences, users } from '../db/schema';
import type { NotificationProviders } from './providers';
import { renderTemplate, type TemplateKey } from './templates';

export interface NotifyInput {
  template: TemplateKey;
  params: Record<string, string>;
  userIds: number[];
  /** Defaults to push and WhatsApp; SMS is used as a fallback when WhatsApp fails. */
  channels?: NotificationChannel[];
  /** For example notice:12; used to show delivery status per notice. */
  source?: string;
  /** People without an account yet (enquiries): WhatsApp and SMS only. */
  phones?: string[];
}

const IST_OFFSET_MIN = 330;

/**
 * Queues messages. Each message becomes a notification_logs row and a job, so the cron
 * sends them in small batches and retries failures, and staff can see what went out.
 */
export class Notifier {
  constructor(
    private readonly db: Database,
    private readonly jobs: JobQueue,
    private readonly settings: SettingsService,
    private readonly providers: NotificationProviders,
    private readonly now: () => Date,
  ) {
    jobs.register(
      'notify.send',
      (payload) => this.deliver((payload as { logId: number }).logId),
      (payload) => this.markFailed((payload as { logId: number }).logId),
    );
  }

  async notify(input: NotifyInput): Promise<{ queued: number; skipped: number }> {
    const ids = [...new Set(input.userIds)];
    const phones = [...new Set(input.phones ?? [])];
    if (ids.length === 0 && phones.length === 0) return { queued: 0, skipped: 0 };
    const cfg = await this.settings.get('notifications');
    const channels = input.channels ?? ['push', 'whatsapp'];
    const recipients: Array<{ id: number | null; phone: string; isActive: boolean }> = ids.length
      ? await this.db
          .select({ id: users.id, phone: users.phone, isActive: users.isActive })
          .from(users)
          .where(inArray(users.id, ids))
      : [];
    for (const phone of phones) {
      if (!recipients.some((r) => r.phone === phone))
        recipients.push({ id: null, phone, isActive: true });
    }
    const tokens =
      channels.includes('push') && ids.length
        ? await this.db
            .select({ userId: pushTokens.userId, token: pushTokens.token })
            .from(pushTokens)
            .where(inArray(pushTokens.userId, ids))
        : [];

    const msg = renderTemplate(input.template, input.params);
    // Push messages go in each person's own language; WhatsApp and SMS use the approved English.
    const locales = new Map<number, string>();
    if (channels.includes('push') && ids.length)
      for (const p of await this.db
        .select({ userId: userPreferences.userId, locale: userPreferences.locale })
        .from(userPreferences)
        .where(inArray(userPreferences.userId, ids)))
        locales.set(p.userId, p.locale);
    let queued = 0;
    let skipped = 0;
    for (const user of recipients) {
      for (const channel of channels) {
        let to: string;
        let enabled: boolean;
        if (channel === 'push') {
          if (user.id === null) continue;
          const userTokens = tokens.filter((t) => t.userId === user.id).map((t) => t.token);
          // No app installed yet: WhatsApp or SMS carries the message instead.
          if (userTokens.length === 0) continue;
          to = userTokens.join(',');
          enabled = cfg.pushEnabled;
        } else {
          to = user.phone;
          enabled = channel === 'whatsapp' ? cfg.whatsappEnabled : true;
        }
        const pushLocale = (user.id !== null && locales.get(user.id)) || null;
        const pushMsg =
          channel === 'push' && pushLocale && pushLocale !== 'en'
            ? renderTemplate(input.template, input.params, pushLocale)
            : msg;
        const ok = enabled && user.isActive;
        const [row] = await this.db
          .insert(notificationLogs)
          .values({
            channel,
            recipientUserId: user.id,
            to,
            template: input.template,
            params: input.params,
            body: channel === 'push' ? `${pushMsg.title}: ${pushMsg.text}` : msg.text,
            locale: channel === 'push' ? pushLocale : null,
            status: ok ? 'queued' : 'skipped',
            provider: this.providers[channel].name,
            source: input.source ?? null,
            error: ok ? null : user.isActive ? 'Channel turned off in settings' : 'Inactive user',
          })
          .$returningId();
        if (!ok) {
          skipped++;
          continue;
        }
        const runAt = channel === 'push' ? this.now() : this.afterQuietHours(cfg);
        await this.jobs.enqueue('notify.send', { logId: row!.id }, { runAt, maxAttempts: 4 });
        queued++;
      }
    }
    return { queued, skipped };
  }

  /** Sends one queued message. Throws so the job is retried. */
  async deliver(logId: number): Promise<void> {
    const [log] = await this.db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.id, logId));
    if (!log || log.status !== 'queued') return;
    const params = log.params;
    const msg = renderTemplate(
      log.template as TemplateKey,
      params,
      log.channel === 'push' ? log.locale : 'en',
    );
    try {
      let providerMessageId: string | undefined;
      if (log.channel === 'push') {
        const res = await this.providers.push.send(log.to.split(','), {
          title: msg.title,
          body: msg.text,
          data: { template: log.template, ...(log.source ? { source: log.source } : {}) },
        });
        providerMessageId = res.providerMessageId;
        if (res.invalidTokens.length) {
          await this.db.delete(pushTokens).where(inArray(pushTokens.token, res.invalidTokens));
        }
      } else if (log.channel === 'whatsapp') {
        const res = await this.providers.whatsapp.sendTemplate(
          log.to,
          msg.whatsapp,
          msg.whatsappParams,
          msg.text,
        );
        providerMessageId = res.providerMessageId;
      } else {
        const res = await this.providers.sms.sendText(log.to, msg.text, params);
        providerMessageId = res.providerMessageId;
      }
      await this.db
        .update(notificationLogs)
        .set({
          status: 'sent',
          sentAt: this.now(),
          providerMessageId: providerMessageId ?? null,
          error: null,
        })
        .where(eq(notificationLogs.id, log.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.db
        .update(notificationLogs)
        .set({ error: message.slice(0, 500) })
        .where(eq(notificationLogs.id, log.id));
      throw error;
    }
  }

  /** Called by the job queue after the last retry; marks the row failed and falls back to SMS. */
  async markFailed(logId: number) {
    const [log] = await this.db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.id, logId));
    if (!log || log.status !== 'queued') return;
    await this.db
      .update(notificationLogs)
      .set({ status: 'failed' })
      .where(and(eq(notificationLogs.id, logId), eq(notificationLogs.status, 'queued')));
    const cfg = await this.settings.get('notifications');
    if (log.channel === 'whatsapp' && cfg.smsFallback) {
      const [row] = await this.db
        .insert(notificationLogs)
        .values({
          channel: 'sms',
          recipientUserId: log.recipientUserId,
          to: log.to,
          template: log.template,
          params: log.params,
          body: log.body,
          provider: this.providers.sms.name,
          source: log.source,
        })
        .$returningId();
      await this.jobs.enqueue('notify.send', { logId: row!.id }, { maxAttempts: 3 });
    }
  }

  /** WhatsApp and SMS wait until the end of quiet hours (IST). */
  private afterQuietHours(cfg: { quietHoursStart: number; quietHoursEnd: number }): Date {
    const now = this.now();
    const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
    const hour = Math.floor(istMinutes / 60);
    const { quietHoursStart: start, quietHoursEnd: end } = cfg;
    if (start === end) return now;
    const quiet = start < end ? hour >= start && hour < end : hour >= start || hour < end;
    if (!quiet) return now;
    // Next IST occurrence of `end`:00.
    const today = istDate(now);
    const endToday = new Date(`${today}T${String(end).padStart(2, '0')}:00:00+05:30`);
    return endToday > now ? endToday : new Date(endToday.getTime() + 24 * 60 * 60_000);
  }
}
