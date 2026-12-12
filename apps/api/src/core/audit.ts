import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { AuditLogEntry } from '@coaching/types';
import type { Database } from '../db/client';
import { auditLogs, users } from '../db/schema';

export interface AuditInput {
  actorId: number | null;
  action: string;
  entity: string;
  entityId?: string | number | null;
  summary: string;
  data?: unknown;
  ip?: string | null;
}

export class AuditService {
  constructor(private readonly db: Database) {}

  async log(input: AuditInput): Promise<void> {
    await this.db.insert(auditLogs).values({
      actorId: input.actorId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId == null ? null : String(input.entityId),
      summary: input.summary.slice(0, 255),
      data: input.data ?? null,
      ip: input.ip ?? null,
    });
  }

  async list(filter: {
    entity?: string;
    entityId?: string;
    actorId?: number;
    beforeId?: number;
    limit: number;
  }): Promise<AuditLogEntry[]> {
    const where: SQL[] = [];
    if (filter.entity) where.push(eq(auditLogs.entity, filter.entity));
    if (filter.entityId) where.push(eq(auditLogs.entityId, filter.entityId));
    if (filter.actorId) where.push(eq(auditLogs.actorId, filter.actorId));
    if (filter.beforeId) where.push(lt(auditLogs.id, filter.beforeId));
    const rows = await this.db
      .select({ log: auditLogs, actorName: users.name })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(auditLogs.id))
      .limit(filter.limit);
    return rows.map(({ log, actorName }) => ({
      id: log.id,
      actorId: log.actorId,
      actorName,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId,
      summary: log.summary,
      data: log.data,
      ip: log.ip,
      createdAt: log.createdAt.toISOString(),
    }));
  }
}
