import {
  preferencesBodySchema,
  pushTokenBodySchema,
  SETTINGS_KEYS,
  SETTINGS_SCHEMAS,
  type NotificationLogEntry,
  type PublicSettings,
  type SettingsKey,
  type UserPreferences,
} from '@coaching/types';
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { notificationLogs, pushTokens, userPreferences, users } from '../../db/schema';
import { parseOrThrow } from '../../errors';
import { actor, badRequest, who } from '../../http';

const keyParam = z.object({ key: z.enum(SETTINGS_KEYS as [SettingsKey, ...SettingsKey[]]) });

export function registerSystemRoutes(app: FastifyInstance, s: Services) {
  /** Branding and the institute's name, for the login screens; no sign-in needed. */
  app.get('/settings/public', async (): Promise<PublicSettings> => {
    const all = await s.settings.all();
    return {
      institute: {
        name: all.institute.name,
        tagline: all.institute.tagline,
        phone: all.institute.phone,
      },
      branding: all.branding,
    };
  });

  app.get('/settings', { preHandler: requirePermission('settings.manage') }, async () =>
    s.settings.all(),
  );

  app.put(
    '/settings/:key',
    { preHandler: requirePermission('settings.manage') },
    async (request) => {
      const { key } = parseOrThrow(keyParam, request.params);
      const parsed = SETTINGS_SCHEMAS[key].safeParse(request.body ?? {});
      if (!parsed.success) {
        badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid settings',
          parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        );
      }
      const value = await s.settings.set(key, parsed.data, actor(request).id);
      await s.audit.log({
        ...who(request),
        action: 'settings.update',
        entity: 'settings',
        entityId: key,
        summary: `Updated ${key} settings`,
        data: value,
      });
      return value;
    },
  );

  const auditQuery = z.object({
    entity: z.string().max(40).optional(),
    entityId: z.string().max(40).optional(),
    actorId: z.coerce.number().int().positive().optional(),
    beforeId: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });
  app.get('/audit-logs', { preHandler: requirePermission('audit.read') }, async (request) => {
    const q = parseOrThrow(auditQuery, request.query);
    return { items: await s.audit.list(q) };
  });

  app.post('/me/push-tokens', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseOrThrow(pushTokenBodySchema, request.body);
    const userId = actor(request).id;
    const now = s.now();
    // A device that changes hands moves its token to the new user.
    await s.db
      .insert(pushTokens)
      .values({ userId, token: body.token, platform: body.platform, lastSeenAt: now })
      .onDuplicateKeyUpdate({ set: { userId, platform: body.platform, lastSeenAt: now } });
    return reply.status(204).send();
  });

  app.get('/me/preferences', { preHandler: requireAuth }, async (request) => {
    const [row] = await s.db
      .select({ locale: userPreferences.locale })
      .from(userPreferences)
      .where(eq(userPreferences.userId, actor(request).id));
    return { locale: (row?.locale ?? 'en') as UserPreferences['locale'] } satisfies UserPreferences;
  });

  /** The language of the app; push messages to this person follow it. */
  app.put('/me/preferences', { preHandler: requireAuth }, async (request) => {
    const body = parseOrThrow(preferencesBodySchema, request.body);
    await s.db
      .insert(userPreferences)
      .values({ userId: actor(request).id, locale: body.locale })
      .onDuplicateKeyUpdate({ set: { locale: body.locale } });
    return body satisfies UserPreferences;
  });

  app.delete('/me/push-tokens', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseOrThrow(z.object({ token: z.string().min(1).max(255) }), request.body);
    await s.db
      .delete(pushTokens)
      .where(and(eq(pushTokens.token, body.token), eq(pushTokens.userId, actor(request).id)));
    return reply.status(204).send();
  });

  const notifQuery = z.object({
    source: z.string().max(64).optional(),
    status: z.enum(['queued', 'sent', 'failed', 'skipped']).optional(),
    beforeId: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });
  app.get(
    '/notifications/log',
    { preHandler: requirePermission('notices.send') },
    async (request): Promise<{ items: NotificationLogEntry[] }> => {
      const q = parseOrThrow(notifQuery, request.query);
      const where: SQL[] = [];
      if (q.source) where.push(eq(notificationLogs.source, q.source));
      if (q.status) where.push(eq(notificationLogs.status, q.status));
      if (q.beforeId) where.push(lt(notificationLogs.id, q.beforeId));
      const rows = await s.db
        .select({ log: notificationLogs, name: users.name })
        .from(notificationLogs)
        .leftJoin(users, eq(users.id, notificationLogs.recipientUserId))
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(notificationLogs.id))
        .limit(q.limit);
      return {
        items: rows.map(({ log, name }) => ({
          id: log.id,
          channel: log.channel as NotificationLogEntry['channel'],
          recipientUserId: log.recipientUserId,
          recipientName: name,
          // Push tokens are device ids; don't send them to the browser.
          to: log.channel === 'push' ? 'App' : log.to,
          template: log.template,
          body: log.body,
          status: log.status as NotificationLogEntry['status'],
          provider: log.provider,
          error: log.error,
          createdAt: log.createdAt.toISOString(),
          sentAt: log.sentAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.get('/system/jobs', { preHandler: requirePermission('settings.manage') }, async () =>
    s.jobs.summary(),
  );
}
