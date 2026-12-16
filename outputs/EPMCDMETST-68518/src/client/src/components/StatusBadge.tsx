import { LeaveStatus } from '../../../shared/types';

interface StatusBadgeProps {
  status: LeaveStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const modifier = status.toLowerCase();
  return <span className={`status-badge status-badge--${modifier}`}>{status}</span>;
}
