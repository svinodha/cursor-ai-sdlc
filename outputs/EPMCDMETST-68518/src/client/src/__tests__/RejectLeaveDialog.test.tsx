import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ManagerLeaveRequestDto } from '../../../shared/types';
import { RejectLeaveDialog } from '../components/RejectLeaveDialog';

const sampleRequest: ManagerLeaveRequestDto = {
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

describe('RejectLeaveDialog', () => {
  it('allows confirming with an optional empty comment (AC-2, AC-4)', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <RejectLeaveDialog
        request={sampleRequest}
        isSubmitting={false}
        submitError={null}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('0 / 500')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm Reject' }));
    expect(onConfirm).toHaveBeenCalledWith('');
  });

  it('validates 500-char cap after trimming without silent truncation (AC-4, F-7)', async () => {
    const onConfirm = vi.fn();
    render(
      <RejectLeaveDialog
        request={sampleRequest}
        isSubmitting={false}
        submitError={null}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    const textarea = screen.getByLabelText(/Reason for rejection/i);

    // 500 chars plus surrounding spaces is valid (trimmed length = 500)
    fireEvent.change(textarea, { target: { value: `  ${'a'.repeat(500)}  ` } });
    expect(screen.getByText('500 / 500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Reject' })).toBeEnabled();

    // 501 chars after trim triggers inline error and disables submit
    fireEvent.change(textarea, { target: { value: 'a'.repeat(501) } });
    expect(screen.getByText('501 / 500')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot exceed 500 characters/i);
    expect(screen.getByRole('button', { name: 'Confirm Reject' })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes on Cancel, Escape, and backdrop click without calling onConfirm (AC-9)', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <RejectLeaveDialog
        request={sampleRequest}
        isSubmitting={false}
        submitError={null}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByTestId('reject-dialog-backdrop'));

    expect(onCancel).toHaveBeenCalledTimes(3);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('disables submit and cancel buttons while submitting (double-submit guard)', () => {
    render(
      <RejectLeaveDialog
        request={sampleRequest}
        isSubmitting={true}
        submitError={null}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Rejecting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
