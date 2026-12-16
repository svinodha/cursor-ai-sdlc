import { UserSummary } from '../../../shared/types';

interface UserRoleSwitcherProps {
  users: UserSummary[];
  activeUserId: string;
  onSelectUser: (userId: string) => void;
}

function formatUserLabel(user: UserSummary): string {
  if (user.role === 'manager') {
    return `${user.name} (Manager — ${user.department})`;
  }
  const managerInfo = user.managerName ? `, reports to ${user.managerName}` : '';
  return `${user.name} (Employee — ${user.department}${managerInfo})`;
}

export function UserRoleSwitcher({
  users,
  activeUserId,
  onSelectUser,
}: UserRoleSwitcherProps) {
  const managers = users.filter((u) => u.role === 'manager');
  const employees = users.filter((u) => u.role === 'employee');

  return (
    <div className="role-switcher">
      <label htmlFor="active-user-select" className="role-switcher-label">
        Acting as:
      </label>
      <select
        id="active-user-select"
        aria-label="Select active user"
        className="role-switcher-select"
        value={activeUserId}
        onChange={(e) => onSelectUser(e.target.value)}
      >
        <optgroup label="Managers">
          {managers.map((u) => (
            <option key={u.id} value={u.id}>
              {formatUserLabel(u)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Employees">
          {employees.map((u) => (
            <option key={u.id} value={u.id}>
              {formatUserLabel(u)}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}
