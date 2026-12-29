import { AlertTriangle, Info, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { cx } from '../lib/utils.js';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const Icon = tone === 'danger' ? AlertTriangle : Info;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onCancel?.();
      }}
      className="modal--confirm"
      labelledBy="confirm-dialog-title"
    >
      <div className="modal-card confirm-card">
        <div className="confirm-body">
          <span className={cx('confirm-icon', `confirm-icon--${tone}`)} aria-hidden="true">
            <Icon size={22} />
          </span>
          <div>
            <h2 id="confirm-dialog-title">{title}</h2>
            <p>{description}</p>
          </div>
        </div>
        <div className="form-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={onCancel}
            disabled={busy}
            autoFocus
          >
            {cancelLabel}
          </button>
          <button
            className={cx('button', 'button--small', tone === 'danger' ? 'button--danger' : 'button--primary')}
            type="button"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? <LoaderCircle className="icon-spin" size={15} aria-hidden="true" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
