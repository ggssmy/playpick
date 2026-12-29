import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
};

export function ToastStack({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.type] || Info;
        return (
          <div
            key={toast.id}
            className={`toast toast--${toast.type || 'info'}`}
            role={toast.type === 'error' ? 'alert' : 'status'}
          >
            <span className="toast-icon">
              <Icon size={18} aria-hidden="true" />
            </span>
            <div className="toast-body">
              {toast.title ? <div className="toast-title">{toast.title}</div> : null}
              {toast.message ? <div className="toast-message">{toast.message}</div> : null}
              {toast.action ? (
                <button
                  className="toast-action"
                  type="button"
                  onClick={() => {
                    toast.action.onClick?.();
                    onDismiss(toast.id);
                  }}
                >
                  {toast.action.label}
                </button>
              ) : null}
            </div>
            <button
              className="toast-close"
              type="button"
              aria-label="关闭提示"
              onClick={() => onDismiss(toast.id)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
