import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/utils.js';

export function Modal({ open, onClose, children, className = '', labelledBy }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const handleCancel = (event) => {
      event.preventDefault();
      onClose?.();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      className={cx('modal', className)}
      aria-labelledby={labelledBy}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}
