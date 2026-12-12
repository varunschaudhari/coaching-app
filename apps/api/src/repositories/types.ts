import type { Role } from '@coaching/types';

export interface UserRecord {
  id: number;
  name: string;
  phone: string;
  role: Role;
  passwordHash: string | null;
  isActive: boolean;
}

export interface NewUser {
  name: string;
  phone: string;
  role: Role;
  passwordHash: string | null;
}

export interface OtpRecord {
  id: number;
  phone: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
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
}

export interface OtpRepository {
  create(input: {
    phone: string;
    codeHash: string;
    expiresAt: Date;
    requestIp: string | null;
    createdAt: Date;
  }): Promise<void>;
  /** Creation times of codes for this phone since the given time, oldest first. */
  listCreatedSince(phone: string, since: Date): Promise<Date[]>;
  /** Newest code for the phone that is neither consumed nor expired. */
  findLatestUsable(phone: string, now: Date): Promise<OtpRecord | null>;
  /** Atomically counts one try; false when the code already used all its tries. */
  tryUseAttempt(id: number, maxAttempts: number): Promise<boolean>;
  /** Atomically marks the code used; false when it was already used. */
  markConsumed(id: number, at: Date): Promise<boolean>;
  /** Marks every unused code for the phone as used (called before sending a new one). */
  consumeAllForPhone(phone: string, at: Date): Promise<void>;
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
}

export interface PermissionRepository {
  listAll(): Promise<Array<{ role: string; permission: string }>>;
}

export interface Repositories {
  users: UserRepository;
  otps: OtpRepository;
  sessions: SessionRepository;
  permissions: PermissionRepository;
}

export class PhoneTakenError extends Error {
  constructor() {
    super('Phone number is already registered');
    this.name = 'PhoneTakenError';
  }
}
