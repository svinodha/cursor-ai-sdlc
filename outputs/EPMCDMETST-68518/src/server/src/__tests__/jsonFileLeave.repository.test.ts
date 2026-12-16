import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JsonFileLeaveRepository } from '../repositories/jsonFileLeave.repository';

describe('JsonFileLeaveRepository (F-1 & F-6)', () => {
  let tmpDir: string;
  let storePath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'leave-repo-test-'));
    storePath = path.join(tmpDir, 'store.json');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('auto-seeds store.json on ENOENT with corrected emp-1 Sick balance (F-6)', async () => {
    const repo = await JsonFileLeaveRepository.create(storePath);
    const balances = await repo.listLeaveBalancesByEmployeeId('emp-1');
    expect(balances.find((b) => b.leaveType === 'Sick')).toEqual({
      employeeId: 'emp-1',
      leaveType: 'Sick',
      totalDays: 10,
      usedDays: 0,
      remainingDays: 10,
    });

    const raw = await fs.readFile(storePath, 'utf-8');
    expect(JSON.parse(raw).version).toBe(1);
  });

  it('persists updates across reloads without deadlocking inside runExclusive (F-1)', async () => {
    const repo = await JsonFileLeaveRepository.create(storePath);

    await repo.runExclusive(async () => {
      const req = (await repo.findLeaveRequestById('lr-101'))!;
      await repo.updateLeaveRequest({
        ...req,
        status: 'Rejected',
        managerComment: 'Persisted comment',
        rejectedBy: 'mgr-1',
        rejectedAt: '2026-12-16T10:00:00.000Z',
      });
    });

    const reloaded = await JsonFileLeaveRepository.create(storePath);
    const persisted = await reloaded.findLeaveRequestById('lr-101');
    expect(persisted?.status).toBe('Rejected');
    expect(persisted?.managerComment).toBe('Persisted comment');
    expect(persisted?.rejectedBy).toBe('mgr-1');

    // No stray .tmp files left behind
    const files = await fs.readdir(tmpDir);
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('retries transient Windows EPERM/EBUSY rename errors and succeeds (F-1)', async () => {
    let attempts = 0;
    const repo = await JsonFileLeaveRepository.create(storePath, {
      retryDelayMs: 1,
      maxRenameRetries: 3,
      renameFn: async (src, dest) => {
        attempts += 1;
        if (attempts <= 2) {
          const err = new Error('transient lock') as NodeJS.ErrnoException;
          err.code = attempts === 1 ? 'EPERM' : 'EBUSY';
          throw err;
        }
        await fs.rename(src, dest);
      },
    });

    // create() seeded once (3 attempts with 2 transient failures); reset counter for update
    attempts = 0;
    const req = (await repo.findLeaveRequestById('lr-101'))!;
    await repo.updateLeaveRequest({ ...req, status: 'Rejected' });

    expect(attempts).toBe(3);
    expect((await repo.findLeaveRequestById('lr-101'))?.status).toBe('Rejected');
  });

  it('does not mutate in-memory snapshot when disk rename fails (copy-on-write, F-1)', async () => {
    // First create valid file with default rename
    await JsonFileLeaveRepository.create(storePath);

    // Reopen with a failing renameFn
    const repo = await JsonFileLeaveRepository.create(storePath, {
      retryDelayMs: 1,
      maxRenameRetries: 1,
      renameFn: async () => {
        const err = new Error('disk full') as NodeJS.ErrnoException;
        err.code = 'ENOSPC';
        throw err;
      },
    });

    const req = (await repo.findLeaveRequestById('lr-101'))!;
    await expect(
      repo.updateLeaveRequest({ ...req, status: 'Rejected' }),
    ).rejects.toThrow('disk full');

    // In-memory snapshot remains Pending (no memory/disk divergence)
    expect((await repo.findLeaveRequestById('lr-101'))?.status).toBe('Pending');
    // Temp file cleaned up
    const files = await fs.readdir(tmpDir);
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('fails fast on corrupted JSON store', async () => {
    await fs.writeFile(storePath, '{ not valid json', 'utf-8');
    await expect(JsonFileLeaveRepository.create(storePath)).rejects.toThrow(
      /Failed to parse JSON store/,
    );
  });
});
