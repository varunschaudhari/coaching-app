import { randomBytes } from 'node:crypto';
import type { JobSummary } from '@coaching/types';
import { and, desc, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { jobs } from '../db/schema';

export type JobHandler = (payload: unknown) => Promise<void>;

/** A task that runs on every cron tick and usually queues jobs (for example daily reminders). */
export type Schedule = (now: Date) => Promise<void>;

export interface EnqueueOptions {
  runAt?: Date;
  /** A second enqueue with the same key is ignored. */
  uniqueKey?: string;
  maxAttempts?: number;
}

const STUCK_AFTER_MS = 15 * 60_000;

/**
 * A MySQL-backed job queue for shared hosting: no Redis, no worker process.
 * The cPanel cron runs `node dist/cron.cjs` every few minutes, which runs schedules
 * and then works through due jobs in small batches.
 */
export class JobQueue {
  private readonly handlers = new Map<
    string,
    { run: JobHandler; onGiveUp?: (payload: unknown) => Promise<void> }
  >();
  private readonly schedules = new Map<string, Schedule>();

  constructor(
    private readonly db: Database,
    private readonly now: () => Date,
    private readonly log: { error: (obj: unknown, msg: string) => void },
  ) {}

  /** `onGiveUp` runs once after the last failed attempt (for example to fall back to SMS). */
  register(type: string, run: JobHandler, onGiveUp?: (payload: unknown) => Promise<void>) {
    if (this.handlers.has(type)) throw new Error(`Job type ${type} registered twice`);
    this.handlers.set(type, { run, onGiveUp });
  }

  /**
   * Runs once a day, on the first cron tick at or after `hourIst` (India time). The run is a
   * normal job keyed by the date, so it retries on failure and never runs twice for one day.
   */
  daily(type: string, hourIst: number, run: (istDate: string) => Promise<void>) {
    this.register(type, async (payload) => run((payload as { date: string }).date));
    this.schedule(type, async (now) => {
      const ist = new Date(now.getTime() + 330 * 60_000);
      if (ist.getUTCHours() < hourIst) return;
      const date = ist.toISOString().slice(0, 10);
      await this.enqueue(type, { date }, { uniqueKey: `${type}:${date}` });
    });
  }

  schedule(name: string, fn: Schedule) {
    this.schedules.set(name, fn);
  }

  async enqueue(type: string, payload: unknown, opts: EnqueueOptions = {}): Promise<void> {
    await this.db
      .insert(jobs)
      .ignore()
      .values({
        type,
        payload,
        runAt: opts.runAt ?? this.now(),
        maxAttempts: opts.maxAttempts ?? 5,
        uniqueKey: opts.uniqueKey ?? null,
      });
  }

  async runSchedules(): Promise<{ ran: number; failed: string[] }> {
    const failed: string[] = [];
    for (const [name, fn] of this.schedules) {
      try {
        await fn(this.now());
      } catch (error) {
        failed.push(name);
        this.log.error({ err: error, schedule: name }, 'Schedule failed');
      }
    }
    return { ran: this.schedules.size, failed };
  }

  /** Claims up to `limit` due jobs and runs them one by one. */
  async runDue(limit = 200): Promise<{ done: number; retried: number; failed: number }> {
    const now = this.now();
    // Jobs left 'running' by a crashed run go back to the queue.
    await this.db
      .update(jobs)
      .set({ status: 'pending', lockedBy: null, lockedAt: null })
      .where(
        and(
          eq(jobs.status, 'running'),
          lt(jobs.lockedAt, new Date(now.getTime() - STUCK_AFTER_MS)),
        ),
      );

    const worker = randomBytes(8).toString('hex');
    await this.db.execute(sql`
      UPDATE jobs SET status = 'running', locked_by = ${worker}, locked_at = ${now},
        attempts = attempts + 1
      WHERE status = 'pending' AND run_at <= ${now}
      ORDER BY run_at, id
      LIMIT ${limit}`);
    const claimed = await this.db
      .select()
      .from(jobs)
      .where(and(eq(jobs.lockedBy, worker), eq(jobs.status, 'running')))
      .orderBy(jobs.runAt, jobs.id);

    const result = { done: 0, retried: 0, failed: 0 };
    for (const job of claimed) {
      const handler = this.handlers.get(job.type);
      try {
        if (!handler) throw new Error(`No handler for job type ${job.type}`);
        await handler.run(job.payload);
        await this.db
          .update(jobs)
          .set({ status: 'done', lockedBy: null, lastError: null })
          .where(eq(jobs.id, job.id));
        result.done++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const giveUp = job.attempts >= job.maxAttempts;
        // 1, 2, 4, 8 … minutes, at most an hour.
        const delay = Math.min(60, 2 ** (job.attempts - 1)) * 60_000;
        await this.db
          .update(jobs)
          .set({
            status: giveUp ? 'failed' : 'pending',
            lockedBy: null,
            lastError: message.slice(0, 2000),
            runAt: giveUp ? job.runAt : new Date(this.now().getTime() + delay),
          })
          .where(eq(jobs.id, job.id));
        if (giveUp) {
          result.failed++;
          await handler?.onGiveUp?.(job.payload).catch((err: unknown) => {
            this.log.error({ err, jobId: job.id }, 'onGiveUp failed');
          });
          this.log.error({ err: error, jobId: job.id, type: job.type }, 'Job failed for good');
        } else {
          result.retried++;
        }
      }
    }
    return result;
  }

  async summary(): Promise<JobSummary> {
    const counts = await this.db
      .select({ status: jobs.status, n: sql<number>`count(*)` })
      .from(jobs)
      .groupBy(jobs.status);
    const by = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
    const [last] = await this.db
      .select({ at: jobs.updatedAt })
      .from(jobs)
      .where(inArray(jobs.status, ['done', 'failed']))
      .orderBy(desc(jobs.updatedAt))
      .limit(1);
    const failures = await this.db
      .select({
        id: jobs.id,
        type: jobs.type,
        lastError: jobs.lastError,
        updatedAt: jobs.updatedAt,
      })
      .from(jobs)
      .where(eq(jobs.status, 'failed'))
      .orderBy(desc(jobs.updatedAt))
      .limit(10);
    return {
      pending: by.pending ?? 0,
      running: by.running ?? 0,
      done: by.done ?? 0,
      failed: by.failed ?? 0,
      lastRunAt: last?.at.toISOString() ?? null,
      recentFailures: failures.map((f) => ({ ...f, updatedAt: f.updatedAt.toISOString() })),
    };
  }

  /** Deletes finished jobs older than the given age to keep the table small. */
  async prune(olderThanMs = 30 * 24 * 60 * 60_000) {
    await this.db
      .delete(jobs)
      .where(
        and(
          eq(jobs.status, 'done'),
          lte(jobs.updatedAt, new Date(this.now().getTime() - olderThanMs)),
        ),
      );
  }
}
