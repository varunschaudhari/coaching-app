import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { Notifier } from '../notify/notifier';
import type { NotificationProviders } from '../notify/providers';
import { AuditService } from './audit';
import { JobQueue } from './jobs';
import { SettingsService } from './settings';
import { LocalFileStore, type FileStore } from './storage';

export interface Log {
  info: (...args: never[]) => void;
  warn: (...args: never[]) => void;
  error: (obj: unknown, msg: string) => void;
}

/** Everything a module needs; built once per process (API server or cron run). */
export interface Services {
  db: Database;
  config: AppConfig;
  now: () => Date;
  log: Log;
  providers: NotificationProviders;
  settings: SettingsService;
  audit: AuditService;
  jobs: JobQueue;
  notifier: Notifier;
  storage: FileStore;
}

export function createServices(deps: {
  db: Database;
  config: AppConfig;
  providers: NotificationProviders;
  now?: () => Date;
  log: Log;
  storage?: FileStore;
}): Services {
  const now = deps.now ?? (() => new Date());
  const settings = new SettingsService(deps.db, now);
  const jobs = new JobQueue(deps.db, now, deps.log);
  return {
    db: deps.db,
    config: deps.config,
    now,
    log: deps.log,
    providers: deps.providers,
    settings,
    audit: new AuditService(deps.db),
    jobs,
    notifier: new Notifier(deps.db, jobs, settings, deps.providers, now),
    storage: deps.storage ?? new LocalFileStore(deps.config.uploadDir),
  };
}
