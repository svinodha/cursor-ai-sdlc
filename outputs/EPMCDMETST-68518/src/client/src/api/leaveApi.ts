import {
  ApiErrorCode,
  ApiErrorResponse,
  EmployeeLeaveHistoryResponse,
  LeaveStatus,
  ManagerLeaveRequestsResponse,
  RejectLeaveResponse,
  UsersResponse,
} from '../../../shared/types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ApiErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR',
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const body = (await response.json()) as Partial<ApiErrorResponse>;
        if (body.error && typeof body.error.message === 'string') {
          throw new ApiClientError(
            response.status,
            body.error.code ?? 'UNKNOWN_ERROR',
            body.error.message,
            body.error.details,
          );
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          throw err;
        }
      }
    }
    throw new ApiClientError(
      response.status,
      'UNKNOWN_ERROR',
      `Request failed with status ${response.status}.`,
    );
  }

  return (await response.json()) as T;
}

export async function fetchUsers(signal?: AbortSignal): Promise<UsersResponse> {
  const response = await fetch('/api/users', { signal });
  return parseJsonResponse<UsersResponse>(response);
}

export async function fetchManagerLeaveRequests(
  userId: string,
  status: LeaveStatus | 'all' = 'Pending',
  signal?: AbortSignal,
): Promise<ManagerLeaveRequestsResponse> {
  const params = new URLSearchParams({ status });
  const response = await fetch(`/api/manager/leave-requests?${params.toString()}`, {
    headers: {
      'X-User-Id': userId,
    },
    signal,
  });
  return parseJsonResponse<ManagerLeaveRequestsResponse>(response);
}

export async function rejectLeaveRequest(
  userId: string,
  requestId: string,
  comment: string,
): Promise<RejectLeaveResponse> {
  const response = await fetch(`/api/leave-requests/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-Id': userId,
    },
    body: JSON.stringify({ comment }),
  });
  return parseJsonResponse<RejectLeaveResponse>(response);
}

export async function fetchEmployeeLeaveHistory(
  userId: string,
  signal?: AbortSignal,
): Promise<EmployeeLeaveHistoryResponse> {
  const response = await fetch('/api/employee/leave-history', {
    headers: {
      'X-User-Id': userId,
    },
    signal,
  });
  return parseJsonResponse<EmployeeLeaveHistoryResponse>(response);
}
