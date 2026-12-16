export type UserRole = 'manager' | 'employee';

export type LeaveType = 'Annual' | 'Sick' | 'Personal';

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  managerId: string | null;
}

export interface UserSummary {
  id: string;
  name: string;
  role: UserRole;
  department: string;
  managerId: string | null;
  managerName: string | null;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  managerComment: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  createdAt: string;
}

export interface ManagerLeaveRequestDto {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  managerComment: string | null;
  rejectedBy: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  createdAt: string;
}

export interface EmployeeLeaveRequestDto {
  id: string;
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  managerComment: string | null;
  rejectedBy: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  createdAt: string;
}

export interface LeaveBalance {
  employeeId: string;
  leaveType: LeaveType;
  totalDays: number;
  usedDays: number;
  remainingDays: number;
}

export interface LeaveBalanceDto {
  leaveType: LeaveType;
  totalDays: number;
  usedDays: number;
  remainingDays: number;
}

export interface RejectLeaveRequestBody {
  comment?: string | null;
}

export interface RejectLeaveResponse {
  message: string;
  leaveRequest: ManagerLeaveRequestDto;
}

export interface ManagerLeaveRequestsResponse {
  requests: ManagerLeaveRequestDto[];
}

export interface EmployeeLeaveHistoryResponse {
  employee: {
    id: string;
    name: string;
    department: string;
    managerId: string | null;
    managerName: string | null;
  };
  balances: LeaveBalanceDto[];
  requests: EmployeeLeaveRequestDto[];
}

export interface UsersResponse {
  users: UserSummary[];
}

export type ApiErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_REQUEST_BODY'
  | 'INVALID_COMMENT_TYPE'
  | 'COMMENT_TOO_LONG'
  | 'INVALID_STATUS_FILTER'
  | 'ACTOR_REQUIRED'
  | 'ACTOR_NOT_FOUND'
  | 'FORBIDDEN_ROLE'
  | 'NOT_DIRECT_REPORT'
  | 'LEAVE_REQUEST_NOT_FOUND'
  | 'INVALID_STATE_TRANSITION'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export const MAX_REJECTION_COMMENT_LENGTH = 500;
