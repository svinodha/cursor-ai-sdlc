import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LeaveStatus,
  ManagerLeaveRequestDto,
  UserSummary,
} from '../../../shared/types';
import {
  ApiClientError,
  fetchManagerLeaveRequests,
  rejectLeaveRequest,
} from '../api/leaveApi';
import { RejectLeaveDialog } from './RejectLeaveDialog';
import { StatusBadge } from './StatusBadge';

interface ManagerDashboardProps {
  activeUser: UserSummary;
  onNotify: (type: 'success' | 'warning' | 'error', message: string) => void;
}

const VALID_STATUSES: ReadonlySet<string> = new Set([
  'Pending',
  'Approved',
  'Rejected',
  'Cancelled',
]);

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export function ManagerDashboard({ activeUser, onNotify }: ManagerDashboardProps) {
  const [requests, setRequests] = useState<ManagerLeaveRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<ManagerLeaveRequestDto | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadPendingRequests = useCallback(async (managerId: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setLoadError(null);

    try {
      const data = await fetchManagerLeaveRequests(managerId, 'Pending', controller.signal);
      if (seq !== requestSeqRef.current || controller.signal.aborted) {
        return;
      }
      setRequests(data.requests);
    } catch (err) {
      if (isAbortError(err) || seq !== requestSeqRef.current) {
        return;
      }
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load pending leave requests. Please try again.';
      setLoadError(message);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // F-2: On manager persona switch, immediately reset dialog & submitError and abort stale fetches
  useEffect(() => {
    setSelectedRequest(null);
    setSubmitError(null);
    setIsSubmitting(false);
    void loadPendingRequests(activeUser.id);

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [activeUser.id, loadPendingRequests]);

  const handleOpenReject = (req: ManagerLeaveRequestDto) => {
    if (req.status !== 'Pending') {
      return;
    }
    setSubmitError(null);
    setSelectedRequest(req);
  };

  const handleCancelDialog = () => {
    if (isSubmitting) {
      return;
    }
    setSelectedRequest(null);
    setSubmitError(null);
  };

  const handleConfirmReject = async (comment: string) => {
    if (!selectedRequest || isSubmitting) {
      return;
    }

    const target = selectedRequest;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const response = await rejectLeaveRequest(activeUser.id, target.id, comment);
      setRequests((prev) => prev.filter((r) => r.id !== target.id));
      setSelectedRequest(null);
      onNotify('success', response.message);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          // F-4: Immediately reflect stale status locally (disabling Reject per AC-10) before/while refetching
          const currentStatus = err.details?.currentStatus;
          if (typeof currentStatus === 'string' && VALID_STATUSES.has(currentStatus)) {
            setRequests((prev) =>
              prev.map((r) =>
                r.id === target.id ? { ...r, status: currentStatus as LeaveStatus } : r,
              ),
            );
          }
          setSelectedRequest(null);
          onNotify(
            'warning',
            typeof currentStatus === 'string'
              ? `This leave request is no longer pending (status: ${currentStatus}). Pending list refreshed.`
              : 'This leave request is no longer pending. Pending list refreshed.',
          );
          void loadPendingRequests(activeUser.id);
          return;
        }

        if (err.status === 404) {
          // F-4: Close dialog, notify, and refresh pending list
          setSelectedRequest(null);
          onNotify('warning', 'Leave request not found. Pending list refreshed.');
          void loadPendingRequests(activeUser.id);
          return;
        }

        setSubmitError(err.message);
        return;
      }

      setSubmitError('Network error while rejecting leave request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="manager-dashboard-heading">
      <div className="panel-header">
        <div>
          <h1 id="manager-dashboard-heading" className="panel-title">
            Manager Dashboard
          </h1>
          <p className="panel-subtitle">
            Pending leave requests from your direct reports ({activeUser.department})
          </p>
        </div>
        <button
          type="button"
          className="btn btn--secondary"
          disabled={loading}
          onClick={() => void loadPendingRequests(activeUser.id)}
        >
          Refresh
        </button>
      </div>

      {loading && requests.length === 0 ? (
        <p className="state-message">Loading pending leave requests…</p>
      ) : loadError ? (
        <div role="alert" className="error-box">
          <p>{loadError}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => void loadPendingRequests(activeUser.id)}
          >
            Retry
          </button>
        </div>
      ) : requests.length === 0 ? (
        <p className="state-message">No pending leave requests from your direct reports.</p>
      ) : (
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Leave Type</th>
                <th>Dates</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((req) => {
                const isPending = req.status === 'Pending';
                return (
                  <tr key={req.id}>
                    <td>{req.employeeName}</td>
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
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        disabled={!isPending}
                        title={
                          isPending
                            ? `Reject leave request for ${req.employeeName}`
                            : `Cannot reject request with status ${req.status}`
                        }
                        aria-label={
                          isPending
                            ? `Reject leave request for ${req.employeeName}`
                            : `Reject disabled — status is ${req.status}`
                        }
                        onClick={() => handleOpenReject(req)}
                      >
                        Reject
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedRequest && (
        <RejectLeaveDialog
          request={selectedRequest}
          isSubmitting={isSubmitting}
          submitError={submitError}
          onConfirm={handleConfirmReject}
          onCancel={handleCancelDialog}
        />
      )}
    </section>
  );
}
