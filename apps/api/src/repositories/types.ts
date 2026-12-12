import type { Role } from '@coaching/types';

export interface UserRecord {
  id: number;
  name: string;
  phone: string;
  role: Role;
  passwordHash: string | null;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  isActive: boolean;
}

export interface NewUser {
  name: string;
  phone: string;
  role: Role;
  passwordHash: string | null;
  mustChangePassword: boolean;
}

export interface UserPatch {
  name?: string;
  phone?: string;
  role?: Role;
  isActive?: boolean;
  passwordHash?: string | null;
  mustChangePassword?: boolean;
  passwordChangedAt?: Date | null;
  lastLoginAt?: Date | null;
}

export interface SessionRecord {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: Date;
}

export interface UserRepository {
  findByPhone(phone: string): Promise<UserRecord | null>;
  findById(id: number): Promise<UserRecord | null>;
  list(): Promise<UserRecord[]>;
  /** Throws PhoneTakenError when the phone is already registered. */
  create(input: NewUser): Promise<UserRecord>;
  /** Throws PhoneTakenError when the new phone is already registered. */
  update(id: number, patch: UserPatch): Promise<void>;
}

export type LoginScope = 'app' | 'scholarship';

export interface LoginAttemptRepository {
  record(input: {
    scope: LoginScope;
    phone: string;
    ip: string | null;
    success: boolean;
    createdAt: Date;
  }): Promise<void>;
  /** Failed tries since the given time, for one phone or one IP address. */
  countFailures(scope: LoginScope, by: 'phone' | 'ip', value: string, since: Date): Promise<number>;
  /** Forgets a phone's failed tries (after a good sign-in or an admin reset). */
  clearFailures(scope: LoginScope, phone: string): Promise<void>;
  /** Deletes rows older than the given time. */
  prune(before: Date): Promise<number>;
}

export interface SessionRepository {
  create(input: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
    userAgent: string | null;
  }): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  /** Signs a person out everywhere, optionally keeping one session. */
  deleteForUser(userId: number, keepTokenHash?: string): Promise<void>;
}

export interface PermissionRepository {
  listAll(): Promise<Array<{ role: string; permission: string }>>;
}

export interface Repositories {
  users: UserRepository;
  loginAttempts: LoginAttemptRepository;
  sessions: SessionRepository;
  permissions: PermissionRepository;
}

export class PhoneTakenError extends Error {
  constructor() {
    super('Phone number is already registered');
    this.name = 'PhoneTakenError';
  }
}
