import {
  defaultSettings,
  SETTINGS_KEYS,
  SETTINGS_SCHEMAS,
  type Settings,
  type SettingsKey,
} from '@coaching/types';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { settings } from '../db/schema';

/**
 * Institute settings, stored one JSON row per group and validated on the way in and out.
 * Missing or older rows are filled with defaults, so adding a field needs no migration.
 */
export class SettingsService {
  private cache: { value: Settings; at: number } | null = null;

  constructor(
    private readonly db: Database,
    private readonly now: () => Date,
    private readonly ttlMs = 30_000,
  ) {}

  async all(): Promise<Settings> {
    const t = this.now().getTime();
    if (this.cache && t - this.cache.at < this.ttlMs) return this.cache.value;
    const rows = await this.db.select().from(settings);
    const value = defaultSettings();
    for (const row of rows) {
      if (!(SETTINGS_KEYS as string[]).includes(row.key)) continue;
      const key = row.key as SettingsKey;
      const parsed = SETTINGS_SCHEMAS[key].safeParse(row.value);
      if (parsed.success) (value as Record<SettingsKey, unknown>)[key] = parsed.data;
    }
    this.cache = { value, at: t };
    return value;
  }

  async get<K extends SettingsKey>(key: K): Promise<Settings[K]> {
    return (await this.all())[key];
  }

  /** Validates and saves one group; returns the stored value with defaults filled in. */
  async set<K extends SettingsKey>(key: K, input: unknown, userId: number | null) {
    const value = SETTINGS_SCHEMAS[key].parse(input) as Settings[K];
    const existing = await this.db.select().from(settings).where(eq(settings.key, key));
    if (existing.length) {
      await this.db.update(settings).set({ value, updatedBy: userId }).where(eq(settings.key, key));
    } else {
      await this.db.insert(settings).values({ key, value, updatedBy: userId });
    }
    this.cache = null;
    return value;
  }
}
