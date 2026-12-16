import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ManagerLeaveRequestDto,
  ManagerLeaveRequestsResponse,
  UserSummary,
} from '../../../shared/types';
import * as leaveApi from '../api/leaveApi';
import { ManagerDashboard } from '../components/ManagerDashboard';

vi.mock('../api/leaveApi', async (importOriginal) => {
  const actual = await importOriginal<typeof leaveApi>();
  return {
    ...actual,
    fetchManagerLeaveRequests: vi.fn(),
    rejectLeaveRequest: vi.fn(),
  };
});

const mgr1: UserSummary = {
  id: 'mgr-1',
  name: 'Alice Chen',
  role: 'manager',
  department: 'Engineering',
  managerId: null,
  managerName: null,
};

const mgr2: UserSummary = {
  id: 'mgr-2',
  name: 'Bob Patel',
  role: 'manager',
  department: 'Product',
  managerId: null,
  managerName: null,
};

const pendingReq: ManagerLeaveRequestDto = {
  id: 'lr-101',
  employeeId: 'emp-1',
  employeeName: 'Carol Davis',
  leaveType: 'Annual',
  startDate: '2026-12-22',
  endDate: '2026-12-24',
  days: 3,
  reason: 'Family holiday travel',
  status: 'Pending',
  managerComment: null,
  rejectedBy: null,
  rejectedByName: null,
  rejectedAt: null,
  createdAt: '2026-12-10T09:15:00.000Z',
};

const approvedReq: ManagerLeaveRequestDto = {
  ...pendingReq,
  id: 'lr-103',
  employeeName: 'David Kim',
  status: 'Approved',
};

describe('ManagerDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays Pending requests with enabled Reject button and disables Reject on non-Pending rows (AC-1, AC-10)', async () => {
    vi.mocked(leaveApi.fetchManagerLeaveRequests).mockResolvedValue({
      requests: [pendingReq, approvedReq],
    });

    render(<ManagerDashboard activeUser={mgr1} onNotify={vi.fn()} />);

    await screen.findByText('Carol Davis');
    expect(
      screen.getByRole('button', { name: 'Reject leave request for Carol Davis' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Reject disabled — status is Approved' }),
    ).toBeDisabled();
  });

  it('removes rejected row and emits exact confirmed toast on 200 OK (AC-6, AC-7, F-7)', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();

    vi.mocked(leaveApi.fetchManagerLeaveRequests).mockResolvedValue({
      requests: [pendingReq],
    });
    vi.mocked(leaveApi.rejectLeaveRequest).mockResolvedValue({
      message: 'Leave request for Carol Davis has been rejected.',
      leaveRequest: {
        ...pendingReq,
        status: 'Rejected',
        managerComment: 'Coverage needed',
        rejectedBy: 'mgr-1',
        rejectedByName: 'Alice Chen',
        rejectedAt: '2026-12-16T10:00:00.000Z',
      },
    });

    render(<ManagerDashboard activeUser={mgr1} onNotify={onNotify} />);
    await screen.findByText('Carol Davis');

    await user.click(screen.getByRole('button', { name: 'Reject leave request for Carol Davis' }));
    await user.type(screen.getByLabelText(/Reason for rejection/i), 'Coverage needed');
    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));

    await waitFor(() => {
      expect(screen.queryByText('Carol Davis')).not.toBeInTheDocument();
    });
    expect(onNotify).toHaveBeenCalledWith(
      'success',
      'Leave request for Carol Davis has been rejected.',
    );
  });

  it('handles 409 Conflict by updating local status to disable Reject, closing dialog, notifying, and refetching (AC-13, F-4)', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();

    let resolveRefetch!: (value: ManagerLeaveRequestsResponse) => void;
    const refetchPromise = new Promise<ManagerLeaveRequestsResponse>((resolve) => {
      resolveRefetch = resolve;
    });

    vi.mocked(leaveApi.fetchManagerLeaveRequests)
      .mockResolvedValueOnce({ requests: [pendingReq] })
      .mockReturnValueOnce(refetchPromise);

    vi.mocked(leaveApi.rejectLeaveRequest).mockRejectedValue(
      new leaveApi.ApiClientError(
        409,
        'INVALID_STATE_TRANSITION',
        "Leave request cannot be rejected because its current status is 'Approved'.",
        { leaveRequestId: 'lr-101', currentStatus: 'Approved' },
      ),
    );

    render(<ManagerDashboard activeUser={mgr1} onNotify={onNotify} />);
    await screen.findByText('Carol Davis');

    await user.click(screen.getByRole('button', { name: 'Reject leave request for Carol Davis' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));

    // Before refetch finishes, dialog closes and row status locally switches to Approved (Reject disabled)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: 'Reject disabled — status is Approved' }),
    ).toBeDisabled();
    expect(onNotify).toHaveBeenCalledWith(
      'warning',
      expect.stringContaining('Approved'),
    );

    // Once refetch resolves, stale row disappears
    resolveRefetch({ requests: [] });
    await waitFor(() => {
      expect(screen.queryByText('Carol Davis')).not.toBeInTheDocument();
    });
  });

  it('handles 404 by closing dialog, notifying, and refetching (F-4)', async () => {
    const user = userEvent.setup();
    const onNotify = vi.fn();

    vi.mocked(leaveApi.fetchManagerLeaveRequests)
      .mockResolvedValueOnce({ requests: [pendingReq] })
      .mockResolvedValueOnce({ requests: [] });

    vi.mocked(leaveApi.rejectLeaveRequest).mockRejectedValue(
      new leaveApi.ApiClientError(404, 'LEAVE_REQUEST_NOT_FOUND', 'Not found'),
    );

    render(<ManagerDashboard activeUser={mgr1} onNotify={onNotify} />);
    await screen.findByText('Carol Davis');

    await user.click(screen.getByRole('button', { name: 'Reject leave request for Carol Davis' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('Carol Davis')).not.toBeInTheDocument();
    });
    expect(onNotify).toHaveBeenCalledWith('warning', expect.stringMatching(/not found/i));
  });

  it('resets open dialog and ignores stale in-flight fetch when switching manager personas (F-2)', async () => {
    const user = userEvent.setup();

    let resolveMgr1SlowFetch!: (value: ManagerLeaveRequestsResponse) => void;
    const mgr1SlowFetch = new Promise<ManagerLeaveRequestsResponse>((resolve) => {
      resolveMgr1SlowFetch = resolve;
    });

    const mgr2Req: ManagerLeaveRequestDto = {
      ...pendingReq,
      id: 'lr-201',
      employeeId: 'emp-3',
      employeeName: 'Eva Martinez',
    };

    vi.mocked(leaveApi.fetchManagerLeaveRequests)
      .mockResolvedValueOnce({ requests: [pendingReq] }) // initial mgr-1 load
      .mockReturnValueOnce(mgr1SlowFetch) // manual refresh on mgr-1 (slow)
      .mockResolvedValueOnce({ requests: [mgr2Req] }); // switch to mgr-2 (fast)

    const { rerender } = render(<ManagerDashboard activeUser={mgr1} onNotify={vi.fn()} />);
    await screen.findByText('Carol Davis');

    // Open dialog for mgr-1's direct report and trigger a slow refresh
    await user.click(screen.getByRole('button', { name: 'Reject leave request for Carol Davis' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    // Switch persona from mgr-1 to mgr-2
    rerender(<ManagerDashboard activeUser={mgr2} onNotify={vi.fn()} />);

    // Dialog closes immediately and mgr-2's list loads
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await screen.findByText('Eva Martinez');

    // Now the stale mgr-1 fetch resolves late — must NOT overwrite mgr-2's table
    resolveMgr1SlowFetch({ requests: [pendingReq] });
    await waitFor(() => {
      expect(screen.getByText('Eva Martinez')).toBeInTheDocument();
      expect(screen.queryByText('Carol Davis')).not.toBeInTheDocument();
    });
  });
});
