import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { LeaveBalance, LeaveRequest, LeaveStatus, User } from '../../../shared/types';
import { ILeaveRepository, StoreData } from './leave.repository';
import { createSeedStoreData } from './seedData';

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateStoreData(parsed: unknown): StoreData {
  if (
    !isRecord(parsed) ||
    parsed.version !== 1 ||
    !Array.isArray(parsed.users) ||
    !Array.isArray(parsed.leaveBalances) ||
    !Array.isArray(parsed.leaveRequests)
  ) {
    throw new Error('Invalid store.json format: expected version 1 with users, leaveBalances, and leaveRequests arrays.');
  }
  return parsed as unknown as StoreData;
}

export interface JsonFileRepositoryOptions {
  renameFn?: (oldPath: string, newPath: string) => Promise<void>;
  maxRenameRetries?: number;
  retryDelayMs?: number;
}

const DEFAULT_MAX_RENAME_RETRIES = 5;
const DEFAULT_RETRY_DELAY_MS = 15;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isWindowsTransientRenameError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EPERM' || code === 'EBUSY';
}

/**
 * JSON-file-backed repository addressing design-review finding F-1:
 * - Locking is acquired strictly at the `runExclusive` boundary (never re-acquired
 *   inside `updateLeaveRequest`), preventing deadlocks when called inside `runExclusive`.
 * - Reads are served from cloned in-memory snapshot data.
 * - Writes use copy-on-write: serialize to a unique temp file and atomically rename
 *   (with bounded retry on Windows EPERM/EBUSY) BEFORE updating the in-memory snapshot.
 */
export class JsonFileLeaveRepository implements ILeaveRepository {
  private readonly filePath: string;
  private readonly renameFn: (oldPath: string, newPath: string) => Promise<void>;
  private readonly maxRenameRetries: number;
  private readonly retryDelayMs: number;
  private snapshot: StoreData;
  private mutexTail: Promise<void> = Promise.resolve();

  private constructor(
    filePath: string,
    initialSnapshot: StoreData,
    options?: JsonFileRepositoryOptions,
  ) {
    this.filePath = filePath;
    this.snapshot = initialSnapshot;
    this.renameFn = options?.renameFn ?? fs.rename;
    this.maxRenameRetries = options?.maxRenameRetries ?? DEFAULT_MAX_RENAME_RETRIES;
    this.retryDelayMs = options?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  }

  static async create(
    filePath: string,
    options?: JsonFileRepositoryOptions,
  ): Promise<JsonFileLeaveRepository> {
    const resolvedPath = path.resolve(filePath);
    let loaded: StoreData;

    try {
      const raw = await fs.readFile(resolvedPath, 'utf-8');
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (parseErr) {
        throw new Error(
          `Failed to parse JSON store at '${resolvedPath}': ${(parseErr as Error).message}`,
        );
      }
      loaded = validateStoreData(parsed);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        const seeded = createSeedStoreData();
        const repo = new JsonFileLeaveRepository(resolvedPath, seeded, options);
        await repo.persistAtomically(seeded);
        return repo;
      }
      throw err;
    }

    return new JsonFileLeaveRepository(resolvedPath, loaded, options);
  }

  async listUsers(): Promise<User[]> {
    return clone(this.snapshot.users);
  }

  async findUserById(userId: string): Promise<User | null> {
    const user = this.snapshot.users.find((u) => u.id === userId);
    return user ? clone(user) : null;
  }

  async findDirectReports(managerId: string): Promise<User[]> {
    return clone(this.snapshot.users.filter((u) => u.managerId === managerId));
  }

  async findLeaveRequestById(requestId: string): Promise<LeaveRequest | null> {
    const req = this.snapshot.leaveRequests.find((r) => r.id === requestId);
    return req ? clone(req) : null;
  }

  async listLeaveRequestsByEmployeeIds(
    employeeIds: string[],
    status?: LeaveStatus,
  ): Promise<LeaveRequest[]> {
    const idSet = new Set(employeeIds);
    const filtered = this.snapshot.leaveRequests.filter(
      (r) => idSet.has(r.employeeId) && (status === undefined || r.status === status),
    );
    return clone(filtered);
  }

  async updateLeaveRequest(updated: LeaveRequest): Promise<LeaveRequest> {
    const index = this.snapshot.leaveRequests.findIndex((r) => r.id === updated.id);
    if (index === -1) {
      throw new Error(`Leave request '${updated.id}' not found in repository.`);
    }

    const nextRequests = this.snapshot.leaveRequests.slice();
    nextRequests[index] = clone(updated);
    const nextSnapshot: StoreData = {
      ...this.snapshot,
      leaveRequests: nextRequests,
    };

    // Persist to disk BEFORE swapping in-memory snapshot (copy-on-write, F-1)
    await this.persistAtomically(nextSnapshot);
    this.snapshot = nextSnapshot;

    return clone(updated);
  }

  async listLeaveBalancesByEmployeeId(employeeId: string): Promise<LeaveBalance[]> {
    return clone(this.snapshot.leaveBalances.filter((b) => b.employeeId === employeeId));
  }

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.mutexTail;
    let release!: () => void;
    this.mutexTail = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async persistAtomically(data: StoreData): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });

    const tempPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    const serialized = `${JSON.stringify(data, null, 2)}\n`;

    try {
      await fs.writeFile(tempPath, serialized, 'utf-8');
      await this.renameWithRetry(tempPath, this.filePath);
    } catch (err) {
      await fs.unlink(tempPath).catch(() => undefined);
      throw err;
    }
  }

  private async renameWithRetry(src: string, dest: string): Promise<void> {
    let attempt = 0;
    while (true) {
      try {
        await this.renameFn(src, dest);
        return;
      } catch (err) {
        if (isWindowsTransientRenameError(err) && attempt < this.maxRenameRetries) {
          attempt += 1;
          await sleep(this.retryDelayMs * attempt);
          continue;
        }
        throw err;
      }
    }
  }
}
