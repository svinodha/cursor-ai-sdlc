import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as leaveApi from '../api/leaveApi';
import { App } from '../App';

vi.mock('../api/leaveApi', async (importOriginal) => {
  const actual = await importOriginal<typeof leaveApi>();
  return {
    ...actual,
    fetchUsers: vi.fn(),
    fetchManagerLeaveRequests: vi.fn(),
    fetchEmployeeLeaveHistory: vi.fn(),
  };
});

describe('App role switching (AC-11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults to Manager Dashboard and switches to Employee Leave History via UserRoleSwitcher', async () => {
    const user = userEvent.setup();

    vi.mocked(leaveApi.fetchUsers).mockResolvedValue({
      users: [
        {
          id: 'mgr-1',
          name: 'Alice Chen',
          role: 'manager',
          department: 'Engineering',
          managerId: null,
          managerName: null,
        },
        {
          id: 'emp-1',
          name: 'Carol Davis',
          role: 'employee',
          department: 'Engineering',
          managerId: 'mgr-1',
          managerName: 'Alice Chen',
        },
      ],
    });

    vi.mocked(leaveApi.fetchManagerLeaveRequests).mockResolvedValue({ requests: [] });
    vi.mocked(leaveApi.fetchEmployeeLeaveHistory).mockResolvedValue({
      employee: {
        id: 'emp-1',
        name: 'Carol Davis',
        department: 'Engineering',
        managerId: 'mgr-1',
        managerName: 'Alice Chen',
      },
      balances: [],
      requests: [],
    });

    render(<App />);

    await screen.findByRole('heading', { name: 'Manager Dashboard' });
    const select = screen.getByLabelText('Select active user');
    await user.selectOptions(select, 'emp-1');

    await screen.findByRole('heading', { name: 'Employee Leave History' });
  });
});
