import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserSummary } from '../../../shared/types';
import * as leaveApi from '../api/leaveApi';
import { EmployeeLeaveHistory } from '../components/EmployeeLeaveHistory';

vi.mock('../api/leaveApi', async (importOriginal) => {
  const actual = await importOriginal<typeof leaveApi>();
  return {
    ...actual,
    fetchEmployeeLeaveHistory: vi.fn(),
  };
});

const emp1: UserSummary = {
  id: 'emp-1',
  name: 'Carol Davis',
  role: 'employee',
  department: 'Engineering',
  managerId: 'mgr-1',
  managerName: 'Alice Chen',
};

describe('EmployeeLeaveHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays leave balances, Rejected status, audit details, null placeholder, and XSS-escaped comment (AC-5, AC-8, AC-12)', async () => {
    const xssPayload = '<script>alert("xss")</script>';

    vi.mocked(leaveApi.fetchEmployeeLeaveHistory).mockResolvedValue({
      employee: {
        id: 'emp-1',
        name: 'Carol Davis',
        department: 'Engineering',
        managerId: 'mgr-1',
        managerName: 'Alice Chen',
      },
      balances: [
        { leaveType: 'Annual', totalDays: 20, usedDays: 4, remainingDays: 16 },
        { leaveType: 'Sick', totalDays: 10, usedDays: 0, remainingDays: 10 },
      ],
      requests: [
        {
          id: 'lr-101',
          employeeId: 'emp-1',
          leaveType: 'Annual',
          startDate: '2026-12-22',
          endDate: '2026-12-24',
          days: 3,
          reason: 'Holiday',
          status: 'Rejected',
          managerComment: xssPayload,
          rejectedBy: 'mgr-1',
          rejectedByName: 'Alice Chen',
          rejectedAt: '2026-12-16T10:05:12.345Z',
          createdAt: '2026-12-10T09:15:00.000Z',
        },
        {
          id: 'lr-102',
          employeeId: 'emp-1',
          leaveType: 'Sick',
          startDate: '2026-10-15',
          endDate: '2026-10-15',
          days: 1,
          reason: 'Checkup',
          status: 'Rejected',
          managerComment: null,
          rejectedBy: 'mgr-1',
          rejectedByName: 'Alice Chen',
          rejectedAt: '2026-10-16T11:20:00.000Z',
          createdAt: '2026-10-15T08:00:00.000Z',
        },
      ],
    });

    const { container } = render(<EmployeeLeaveHistory activeUser={emp1} />);

    await screen.findByText('Used: 4 / Total: 20');
    expect(screen.getByText('Used: 0 / Total: 10')).toBeInTheDocument();
    expect(screen.getAllByText('Rejected')).toHaveLength(2);
    expect(screen.getByText(xssPayload)).toBeInTheDocument();
    expect(container.querySelectorAll('script')).toHaveLength(0);
    expect(screen.getByText('No comment provided')).toBeInTheDocument();
    expect(screen.getAllByText('By: Alice Chen')).toHaveLength(2);
  });
});
