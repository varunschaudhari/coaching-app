import { bigint, customType, datetime, date } from 'drizzle-orm/mysql-core';

// All timestamps are stored in UTC (the pool sets timezone: 'Z').
export const createdAt = () =>
  datetime('created_at', { mode: 'date', fsp: 3 })
    .notNull()
    .$defaultFn(() => new Date());

export const updatedAt = () =>
  datetime('updated_at', { mode: 'date', fsp: 3 })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

export const ts = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

/** A calendar date (YYYY-MM-DD) with no time zone; used for due dates, class dates and so on. */
export const day = (name: string) => date(name, { mode: 'string' });

// Plain BIGINT UNSIGNED AUTO_INCREMENT; drizzle's serial() emits SQL that MariaDB rejects.
export const id = () =>
  bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey();

/** A BIGINT UNSIGNED reference column. */
export const ref = (name: string) => bigint(name, { mode: 'number', unsigned: true });

/** Money in paise. BIGINT so large totals never overflow. */
export const paise = (name: string) => bigint(name, { mode: 'number' });

/**
 * JSON stored as LONGTEXT. MariaDB's JSON type is LONGTEXT underneath and mysql2 returns it
 * as a string there, so we parse and stringify ourselves for the same behaviour on MySQL 8.
 */
export const jsonText = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => 'longtext',
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => (typeof value === 'string' ? (JSON.parse(value) as T) : (value as T)),
  })(name);
