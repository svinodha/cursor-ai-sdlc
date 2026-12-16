import { LeaveBalance, LeaveRequest, LeaveStatus, User } from '../../../shared/types';
import { ILeaveRepository, StoreData } from './leave.repository';
import { createSeedStoreData } from './seedData';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class InMemoryLeaveRepository implements ILeaveRepository {
  private data: StoreData;
  private mutexTail: Promise<void> = Promise.resolve();

  constructor(initialData?: StoreData) {
    this.data = clone(initialData ?? createSeedStoreData());
  }

  async listUsers(): Promise<User[]> {
    return clone(this.data.users);
  }

  async findUserById(userId: string): Promise<User | null> {
    const user = this.data.users.find((u) => u.id === userId);
    return user ? clone(user) : null;
  }

  async findDirectReports(managerId: string): Promise<User[]> {
    return clone(this.data.users.filter((u) => u.managerId === managerId));
  }

  async findLeaveRequestById(requestId: string): Promise<LeaveRequest | null> {
    const req = this.data.leaveRequests.find((r) => r.id === requestId);
    return req ? clone(req) : null;
  }

  async listLeaveRequestsByEmployeeIds(
    employeeIds: string[],
    status?: LeaveStatus,
  ): Promise<LeaveRequest[]> {
    const idSet = new Set(employeeIds);
    const filtered = this.data.leaveRequests.filter(
      (r) => idSet.has(r.employeeId) && (status === undefined || r.status === status),
    );
    return clone(filtered);
  }

  async updateLeaveRequest(updated: LeaveRequest): Promise<LeaveRequest> {
    const index = this.data.leaveRequests.findIndex((r) => r.id === updated.id);
    if (index === -1) {
      throw new Error(`Leave request '${updated.id}' not found in repository.`);
    }
    const nextRequests = this.data.leaveRequests.slice();
    nextRequests[index] = clone(updated);
    this.data = {
      ...this.data,
      leaveRequests: nextRequests,
    };
    return clone(updated);
  }

  async listLeaveBalancesByEmployeeId(employeeId: string): Promise<LeaveBalance[]> {
    return clone(this.data.leaveBalances.filter((b) => b.employeeId === employeeId));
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
}
