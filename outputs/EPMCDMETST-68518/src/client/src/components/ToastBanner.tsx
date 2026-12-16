import { useEffect } from 'react';

export interface ToastState {
  id: number;
  type: 'success' | 'warning' | 'error';
  message: string;
}

interface ToastBannerProps {
  toast: ToastState | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  useEffect(() => {
    if (!toast || toast.type !== 'success') {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`toast-banner toast-banner--${toast.type}`}
    >
      <span className="toast-banner__message">{toast.message}</span>
      <button
        type="button"
        className="toast-banner__dismiss"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
