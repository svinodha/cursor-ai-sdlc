import { useEffect, useState } from 'react';
import {
  MAX_REJECTION_COMMENT_LENGTH,
  ManagerLeaveRequestDto,
} from '../../../shared/types';

interface RejectLeaveDialogProps {
  request: ManagerLeaveRequestDto;
  isSubmitting: boolean;
  submitError: string | null;
  onConfirm: (comment: string) => void;
  onCancel: () => void;
}

export function RejectLeaveDialog({
  request,
  isSubmitting,
  submitError,
  onConfirm,
  onCancel,
}: RejectLeaveDialogProps) {
  const [comment, setComment] = useState('');

  useEffect(() => {
    setComment('');
  }, [request.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onCancel]);

  const trimmedLength = comment.trim().length;
  const isOverLimit = trimmedLength > MAX_REJECTION_COMMENT_LENGTH;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || isOverLimit) {
      return;
    }
    onConfirm(comment);
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="reject-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-dialog-title"
        className="modal-card"
      >
        <div className="modal-header">
          <h2 id="reject-dialog-title" className="modal-title">
            Reject Leave Request
          </h2>
          <button
            type="button"
            className="modal-close-btn"
            aria-label="Close dialog"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            ×
          </button>
        </div>

        <div className="modal-context">
          <p>
            <strong>Employee:</strong> {request.employeeName}
          </p>
          <p>
            <strong>Leave:</strong> {request.leaveType} ({request.days}{' '}
            {request.days === 1 ? 'day' : 'days'}) — {request.startDate} to {request.endDate}
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="rejection-comment" className="form-label">
              Reason for rejection <span className="muted">(optional)</span>
            </label>
            <textarea
              id="rejection-comment"
              className={`form-textarea ${isOverLimit ? 'form-textarea--invalid' : ''}`}
              rows={4}
              placeholder="Provide an optional explanation for the employee..."
              value={comment}
              disabled={isSubmitting}
              onChange={(e) => setComment(e.target.value)}
              aria-describedby="comment-counter comment-validation-error"
              aria-invalid={isOverLimit}
            />
            <div className="form-meta-row">
              <span
                id="comment-counter"
                className={`char-counter ${isOverLimit ? 'char-counter--invalid' : ''}`}
              >
                {trimmedLength} / {MAX_REJECTION_COMMENT_LENGTH}
              </span>
            </div>
            {isOverLimit && (
              <p id="comment-validation-error" role="alert" className="inline-error">
                Comment cannot exceed {MAX_REJECTION_COMMENT_LENGTH} characters (after trimming
                leading/trailing spaces).
              </p>
            )}
          </div>

          {submitError && (
            <div role="alert" className="dialog-error-banner">
              {submitError}
            </div>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn--secondary"
              disabled={isSubmitting}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--danger"
              disabled={isSubmitting || isOverLimit}
            >
              {isSubmitting ? 'Rejecting…' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
