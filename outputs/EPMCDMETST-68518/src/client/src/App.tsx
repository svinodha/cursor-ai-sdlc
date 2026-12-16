import { useCallback, useEffect, useRef, useState } from 'react';
import { UserSummary } from '../../shared/types';
import { ApiClientError, fetchUsers } from './api/leaveApi';
import { EmployeeLeaveHistory } from './components/EmployeeLeaveHistory';
import { ManagerDashboard } from './components/ManagerDashboard';
import { ToastBanner, ToastState } from './components/ToastBanner';
import { UserRoleSwitcher } from './components/UserRoleSwitcher';

export function App() {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastCounterRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadUsers() {
      setUsersLoading(true);
      setUsersError(null);
      try {
        const data = await fetchUsers(controller.signal);
        setUsers(data.users);
        const defaultUser = data.users.find((u) => u.role === 'manager') ?? data.users[0] ?? null;
        setActiveUserId(defaultUser?.id ?? null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setUsersError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load users. Ensure the backend server is running.',
        );
      } finally {
        setUsersLoading(false);
      }
    }

    void loadUsers();
    return () => controller.abort();
  }, []);

  const handleNotify = useCallback(
    (type: 'success' | 'warning' | 'error', message: string) => {
      toastCounterRef.current += 1;
      setToast({ id: toastCounterRef.current, type, message });
    },
    [],
  );

  const handleDismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const handleSelectUser = useCallback((userId: string) => {
    setActiveUserId(userId);
    setToast(null);
  }, []);

  const activeUser = users.find((u) => u.id === activeUserId) ?? null;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <span className="app-brand__title">Leave Management</span>
          <span className="app-brand__tag">Role Simulation</span>
        </div>
        {users.length > 0 && activeUserId && (
          <UserRoleSwitcher
            users={users}
            activeUserId={activeUserId}
            onSelectUser={handleSelectUser}
          />
        )}
      </header>

      <main className="app-main">
        <ToastBanner toast={toast} onDismiss={handleDismissToast} />

        {usersLoading ? (
          <p className="state-message">Loading workspace personas…</p>
        ) : usersError ? (
          <div role="alert" className="error-box">
            {usersError}
          </div>
        ) : !activeUser ? (
          <p className="state-message">No users available.</p>
        ) : activeUser.role === 'manager' ? (
          <ManagerDashboard activeUser={activeUser} onNotify={handleNotify} />
        ) : (
          <EmployeeLeaveHistory activeUser={activeUser} />
        )}
      </main>
    </div>
  );
}

export default App;
