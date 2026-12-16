import {
  EmployeeLeaveHistoryResponse,
  EmployeeLeaveRequestDto,
  LeaveRequest,
  LeaveStatus,
  ManagerLeaveRequestDto,
  RejectLeaveResponse,
  User,
  UserSummary,
} from '../../../shared/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors';
import { IClock, ILeaveRepository, systemClock } from '../repositories/leave.repository';
import { validateAndNormalizeComment } from './comment.validation';

const VALID_STATUS_FILTERS = new Set<string>([
  'Pending',
  'Approved',
  'Rejected',
  'Cancelled',
  'all',
]);

/**
 * Deterministic ordering (F-8): createdAt descending, id ascending tie-breaker.
 */
function sortLeaveRequests(requests: LeaveRequest[]): LeaveRequest[] {
  return requests.slice().sort((a, b) => {
    if (a.createdAt !== b.createdAt) {
      return a.createdAt > b.createdAt ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

export class LeaveRequestService {
  private readonly repository: ILeaveRepository;
  private readonly clock: IClock;

  constructor(repository: ILeaveRepository, clock: IClock = systemClock) {
    this.repository = repository;
    this.clock = clock;
  }

  async listUsers(): Promise<UserSummary[]> {
    const users = await this.repository.listUsers();
    const userById = new Map(users.map((u) => [u.id, u]));

    return users.map((user) => ({
      id: user.id,
      name: user.name,
      role: user.role,
      department: user.department,
      managerId: user.managerId,
      managerName: user.managerId ? (userById.get(user.managerId)?.name ?? null) : null,
    }));
  }

  async listPendingForManager(
    actor: User,
    statusFilter: string = 'Pending',
  ): Promise<ManagerLeaveRequestDto[]> {
    if (actor.role !== 'manager') {
      throw new ForbiddenError(
        'FORBIDDEN_ROLE',
        'Only managers can access manager leave requests.',
      );
    }

    if (!VALID_STATUS_FILTERS.has(statusFilter)) {
      throw new ValidationError(
        'INVALID_STATUS_FILTER',
        `Invalid status filter '${statusFilter}'. Allowed values: Pending, Approved, Rejected, Cancelled, all.`,
      );
    }

    const directReports = await this.repository.findDirectReports(actor.id);
    if (directReports.length === 0) {
      return [];
    }

    const users = await this.repository.listUsers();
    const userById = new Map(users.map((u) => [u.id, u]));
    const statusParam = statusFilter === 'all' ? undefined : (statusFilter as LeaveStatus);

    const requests = await this.repository.listLeaveRequestsByEmployeeIds(
      directReports.map((u) => u.id),
      statusParam,
    );

    return sortLeaveRequests(requests).map((req) => ({
      id: req.id,
      employeeId: req.employeeId,
      employeeName: userById.get(req.employeeId)?.name ?? req.employeeId,
      leaveType: req.leaveType,
      startDate: req.startDate,
      endDate: req.endDate,
      days: req.days,
      reason: req.reason,
      status: req.status,
      managerComment: req.managerComment,
      rejectedBy: req.rejectedBy,
      rejectedByName: req.rejectedBy ? (userById.get(req.rejectedBy)?.name ?? null) : null,
      rejectedAt: req.rejectedAt,
      createdAt: req.createdAt,
    }));
  }

  async rejectLeaveRequest(
    actor: User,
    requestId: string,
    rawComment: unknown,
  ): Promise<RejectLeaveResponse> {
    // 1. Role check
    if (actor.role !== 'manager') {
      throw new ForbiddenError(
        'FORBIDDEN_ROLE',
        'Only managers can reject leave requests.',
      );
    }

    // 2. Type check on comment before acquiring lock (fast-fail on invalid type)
    if (rawComment !== undefined && rawComment !== null && typeof rawComment !== 'string') {
      throw new ValidationError(
        'INVALID_COMMENT_TYPE',
        'Rejection comment must be a string or null.',
      );
    }

    return this.repository.runExclusive(async () => {
      // 3. Existence check
      const existing = await this.repository.findLeaveRequestById(requestId);
      if (!existing) {
        throw new NotFoundError(
          'LEAVE_REQUEST_NOT_FOUND',
          `Leave request '${requestId}' was not found.`,
        );
      }

      // 4. Direct-report authorization check (before state/comment checks to prevent leaking status)
      const employee = await this.repository.findUserById(existing.employeeId);
      if (!employee || employee.managerId !== actor.id) {
        throw new ForbiddenError(
          'NOT_DIRECT_REPORT',
          'You can only reject leave requests from your direct reports.',
        );
      }

      // 5. Comment trimming & length check (F-7: trim first, <= 500 chars, whitespace-only -> null)
      const normalizedComment = validateAndNormalizeComment(rawComment);

      // 6. State transition guard (409 Conflict for non-Pending)
      if (existing.status !== 'Pending') {
        throw new ConflictError(
          'INVALID_STATE_TRANSITION',
          `Leave request cannot be rejected because its current status is '${existing.status}'.`,
          {
            leaveRequestId: existing.id,
            currentStatus: existing.status,
          },
        );
      }

      // 7. Mutation & persistence (leaveBalances are untouched per AC-5)
      const updated: LeaveRequest = {
        ...existing,
        status: 'Rejected',
        managerComment: normalizedComment,
        rejectedBy: actor.id,
        rejectedAt: this.clock.now().toISOString(),
      };

      const persisted = await this.repository.updateLeaveRequest(updated);

      return {
        message: `Leave request for ${employee.name} has been rejected.`,
        leaveRequest: {
          id: persisted.id,
          employeeId: persisted.employeeId,
          employeeName: employee.name,
          leaveType: persisted.leaveType,
          startDate: persisted.startDate,
          endDate: persisted.endDate,
          days: persisted.days,
          reason: persisted.reason,
          status: persisted.status,
          managerComment: persisted.managerComment,
          rejectedBy: persisted.rejectedBy,
          rejectedByName: actor.name,
          rejectedAt: persisted.rejectedAt,
          createdAt: persisted.createdAt,
        },
      };
    });
  }

  async getEmployeeLeaveHistory(actor: User): Promise<EmployeeLeaveHistoryResponse> {
    // Strictly enforce employee role (F-3)
    if (actor.role !== 'employee') {
      throw new ForbiddenError(
        'FORBIDDEN_ROLE',
        'Only employees can access employee leave history.',
      );
    }

    const [users, balances, requests] = await Promise.all([
      this.repository.listUsers(),
      this.repository.listLeaveBalancesByEmployeeId(actor.id),
      this.repository.listLeaveRequestsByEmployeeIds([actor.id]),
    ]);

    const userById = new Map(users.map((u) => [u.id, u]));
    const managerName = actor.managerId ? (userById.get(actor.managerId)?.name ?? null) : null;

    const requestDtos: EmployeeLeaveRequestDto[] = sortLeaveRequests(requests).map((req) => ({
      id: req.id,
      employeeId: req.employeeId,
      leaveType: req.leaveType,
      startDate: req.startDate,
      endDate: req.endDate,
      days: req.days,
      reason: req.reason,
      status: req.status,
      managerComment: req.managerComment,
      rejectedBy: req.rejectedBy,
      rejectedByName: req.rejectedBy ? (userById.get(req.rejectedBy)?.name ?? null) : null,
      rejectedAt: req.rejectedAt,
      createdAt: req.createdAt,
    }));

    return {
      employee: {
        id: actor.id,
        name: actor.name,
        department: actor.department,
        managerId: actor.managerId,
        managerName,
      },
      balances: balances.map((b) => ({
        leaveType: b.leaveType,
        totalDays: b.totalDays,
        usedDays: b.usedDays,
        remainingDays: b.remainingDays,
      })),
      requests: requestDtos,
    };
  }
}
