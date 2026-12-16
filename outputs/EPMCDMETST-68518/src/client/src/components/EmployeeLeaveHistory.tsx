import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EmployeeLeaveHistoryResponse,
  UserSummary,
} from '../../../shared/types';
import { ApiClientError, fetchEmployeeLeaveHistory } from '../api/leaveApi';
import { StatusBadge } from './StatusBadge';

interface EmployeeLeaveHistoryProps {
  activeUser: UserSummary;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

export function EmployeeLeaveHistory({ activeUser }: EmployeeLeaveHistoryProps) {
  const [history, setHistory] = useState<EmployeeLeaveHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadHistory = useCallback(async (employeeId: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++seqRef.current;

    setLoading(true);
    setError(null);

    try {
      const data = await fetchEmployeeLeaveHistory(employeeId, controller.signal);
      if (seq !== seqRef.current || controller.signal.aborted) {
        return;
      }
      setHistory(data);
    } catch (err) {
      if (isAbortError(err) || seq !== seqRef.current) {
        return;
      }
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load leave history. Please try again.';
      setError(message);
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadHistory(activeUser.id);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [activeUser.id, loadHistory]);

  return (
    <section className="panel" aria-labelledby="employee-history-heading">
      <div className="panel-header">
        <div>
          <h1 id="employee-history-heading" className="panel-title">
            Employee Leave History
          </h1>
          <p className="panel-subtitle">
            {activeUser.name} — {activeUser.department}
            {activeUser.managerName ? ` · Manager: ${activeUser.managerName}` : ''}
          </p>
        </div>
        <button
          type="button"
          className="btn btn--secondary"
          disabled={loading}
          onClick={() => void loadHistory(activeUser.id)}
        >
          Refresh
        </button>
      </div>

      {loading && !history ? (
        <p className="state-message">Loading leave history…</p>
      ) : error ? (
        <div role="alert" className="error-box">
          <p>{error}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => void loadHistory(activeUser.id)}
          >
            Retry
          </button>
        </div>
      ) : history ? (
        <>
          <div className="balances-section" aria-label="Leave balances">
            <h2 className="section-heading">Leave Balances</h2>
            <div className="balance-grid">
              {history.balances.map((balance) => (
                <div key={balance.leaveType} className="balance-card">
                  <div className="balance-card__type">{balance.leaveType}</div>
                  <div className="balance-card__remaining">
                    {balance.remainingDays} <span className="muted">days remaining</span>
                  </div>
                  <div className="balance-card__details">
                    Used: {balance.usedDays} / Total: {balance.totalDays}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <h2 className="section-heading">Leave Requests</h2>
          {history.requests.length === 0 ? (
            <p className="state-message">No leave requests found.</p>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Leave Type</th>
                    <th>Dates</th>
                    <th>Days</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Manager Comment</th>
                    <th>Decision Details</th>
                  </tr>
                </thead>
                <tbody>
                  {history.requests.map((req) => (
                    <tr key={req.id}>
                      <td>{req.leaveType}</td>
                      <td>
                        {req.startDate} to {req.endDate}
                      </td>
                      <td>{req.days}</td>
                      <td>{req.reason}</td>
                      <td>
                        <StatusBadge status={req.status} />
                      </td>
                      <td>
                        {req.managerComment !== null ? (
                          <span className="manager-comment">{req.managerComment}</span>
                        ) : (
                          <span className="muted">No comment provided</span>
                        )}
                      </td>
                      <td>
                        {req.status === 'Rejected' ? (
                          <div className="audit-meta">
                            <div>By: {req.rejectedByName ?? req.rejectedBy ?? '—'}</div>
                            <div className="muted">{formatTimestamp(req.rejectedAt)}</div>
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
