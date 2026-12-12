import { isPermission, type Permission, type Role } from '@coaching/types';
import type { PermissionRepository } from '../repositories/types';

/**
 * Reads the role_permissions table and caches it briefly, so a permission
 * change made in the database applies within a minute without a restart.
 */
export class PermissionService {
  private cache: Map<string, Permission[]> | null = null;
  private loadedAt = 0;

  constructor(
    private readonly repo: PermissionRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly ttlMs = 60_000,
  ) {}

  async forRole(role: Role): Promise<Permission[]> {
    const map = await this.load();
    return map.get(role) ?? [];
  }

  async roleHas(role: Role, permission: Permission): Promise<boolean> {
    return (await this.forRole(role)).includes(permission);
  }

  invalidate() {
    this.cache = null;
  }

  private async load(): Promise<Map<string, Permission[]>> {
    const now = this.now().getTime();
    if (this.cache && now - this.loadedAt < this.ttlMs) return this.cache;
    const rows = await this.repo.listAll();
    const map = new Map<string, Permission[]>();
    for (const { role, permission } of rows) {
      if (!isPermission(permission)) continue; // unknown keys in the table are ignored
      const list = map.get(role) ?? [];
      list.push(permission);
      map.set(role, list);
    }
    for (const list of map.values()) list.sort();
    this.cache = map;
    this.loadedAt = now;
    return map;
  }
}
