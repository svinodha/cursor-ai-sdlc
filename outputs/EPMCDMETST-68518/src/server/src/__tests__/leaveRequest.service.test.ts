import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors';
import { InMemoryLeaveRepository } from '../repositories/inMemoryLeave.repository';
import { IClock } from '../repositories/leave.repository';
import { LeaveRequestService } from '../services/leaveRequest.service';

const FIXED_ISO = '2026-12-16T10:05:12.345Z';
const fixedClock: IClock = {
  now: () => new Date(FIXED_ISO),
};

describe('LeaveRequestService', () => {
  it('lists only Pending direct-report leave requests sorted deterministically (F-8)', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    const requests = await service.listPendingForManager(mgr1, 'Pending');
    // lr-102 (2026-12-11) comes before lr-101 (2026-12-10); lr-201 belongs to mgr-2
    expect(requests.map((r) => r.id)).toEqual(['lr-102', 'lr-101']);
    expect(requests.every((r) => r.status === 'Pending')).toBe(true);
  });

  it('rejects a Pending direct-report request with trimmed comment, audit fields, exact message, and untouched balance', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    const balancesBefore = await repo.listLeaveBalancesByEmployeeId('emp-1');
    const result = await service.rejectLeaveRequest(
      mgr1,
      'lr-101',
      '  Release freeze coverage needed.  ',
    );
    const balancesAfter = await repo.listLeaveBalancesByEmployeeId('emp-1');

    expect(result.message).toBe('Leave request for Carol Davis has been rejected.');
    expect(result.leaveRequest.status).toBe('Rejected');
    expect(result.leaveRequest.managerComment).toBe('Release freeze coverage needed.');
    expect(result.leaveRequest.rejectedBy).toBe('mgr-1');
    expect(result.leaveRequest.rejectedByName).toBe('Alice Chen');
    expect(result.leaveRequest.rejectedAt).toBe(FIXED_ISO);
    expect(balancesAfter).toEqual(balancesBefore);

    // Removed from manager pending queue
    const pendingAfter = await service.listPendingForManager(mgr1, 'Pending');
    expect(pendingAfter.map((r) => r.id)).toEqual(['lr-102']);
  });

  it('stores null managerComment when comment is omitted or whitespace-only', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    const r1 = await service.rejectLeaveRequest(mgr1, 'lr-101', '   \n\t  ');
    expect(r1.leaveRequest.managerComment).toBeNull();

    const r2 = await service.rejectLeaveRequest(mgr1, 'lr-102', undefined);
    expect(r2.leaveRequest.managerComment).toBeNull();
  });

  it('rejects non-manager actor with 403 FORBIDDEN_ROLE', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const emp1 = (await repo.findUserById('emp-1'))!;

    await expect(service.rejectLeaveRequest(emp1, 'lr-101', 'No')).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
    });
  });

  it('rejects manager attempting to reject non-direct-report request with 403 NOT_DIRECT_REPORT', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    await expect(service.rejectLeaveRequest(mgr1, 'lr-201', 'Not my report')).rejects.toThrow(
      ForbiddenError,
    );
    await expect(service.rejectLeaveRequest(mgr1, 'lr-201', 'Not my report')).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_DIRECT_REPORT',
    });
  });

  it('returns 404 LEAVE_REQUEST_NOT_FOUND for unknown request ID', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    await expect(service.rejectLeaveRequest(mgr1, 'lr-999', null)).rejects.toThrow(NotFoundError);
  });

  it('returns 409 INVALID_STATE_TRANSITION for Approved, Rejected, and Cancelled requests', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    for (const [id, expectedStatus] of [
      ['lr-103', 'Approved'],
      ['lr-104', 'Rejected'],
      ['lr-105', 'Cancelled'],
    ] as const) {
      await expect(service.rejectLeaveRequest(mgr1, id, 'Too late')).rejects.toThrow(ConflictError);
      await expect(service.rejectLeaveRequest(mgr1, id, 'Too late')).rejects.toMatchObject({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        details: { leaveRequestId: id, currentStatus: expectedStatus },
      });
    }
  });

  it('rejects comment exceeding 500 chars after trim with 400 COMMENT_TOO_LONG', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    await expect(
      service.rejectLeaveRequest(mgr1, 'lr-101', 'x'.repeat(501)),
    ).rejects.toThrow(ValidationError);
  });

  it('returns employee leave history with corrected emp-1 Sick balance (F-6) and forbids managers (F-3)', async () => {
    const repo = new InMemoryLeaveRepository();
    const service = new LeaveRequestService(repo, fixedClock);
    const emp1 = (await repo.findUserById('emp-1'))!;
    const mgr1 = (await repo.findUserById('mgr-1'))!;

    const history = await service.getEmployeeLeaveHistory(emp1);
    expect(history.employee.id).toBe('emp-1');
    expect(history.balances.find((b) => b.leaveType === 'Sick')).toEqual({
      leaveType: 'Sick',
      totalDays: 10,
      usedDays: 0,
      remainingDays: 10,
    });
    // Sorted by createdAt descending: lr-101 (Dec), lr-103 (Nov), lr-104 (Oct)
    expect(history.requests.map((r) => r.id)).toEqual(['lr-101', 'lr-103', 'lr-104']);

    await expect(service.getEmployeeLeaveHistory(mgr1)).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
    });
  });
});
