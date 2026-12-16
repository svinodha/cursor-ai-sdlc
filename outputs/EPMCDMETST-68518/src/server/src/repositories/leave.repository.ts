import { LeaveBalance, LeaveRequest, LeaveStatus, User } from '../../../shared/types';

export interface IClock {
  now(): Date;
}

export const systemClock: IClock = {
  now: () => new Date(),
};

export interface StoreData {
  version: 1;
  users: User[];
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
}

/**
 * Repository contract for users, leave requests, and leave balances.
 * Intentionally omits any mutation method for LeaveBalance to structurally
 * guarantee that rejecting a leave request cannot deduct employee balances (AC-5).
 */
export interface ILeaveRepository {
  listUsers(): Promise<User[]>;
  findUserById(userId: string): Promise<User | null>;
  findDirectReports(managerId: string): Promise<User[]>;

  findLeaveRequestById(requestId: string): Promise<LeaveRequest | null>;
  listLeaveRequestsByEmployeeIds(
    employeeIds: string[],
    status?: LeaveStatus,
  ): Promise<LeaveRequest[]>;
  updateLeaveRequest(updated: LeaveRequest): Promise<LeaveRequest>;

  listLeaveBalancesByEmployeeId(employeeId: string): Promise<LeaveBalance[]>;

  /**
   * Serializes read-modify-write operations in-process to prevent race conditions.
   */
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
}
