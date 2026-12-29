import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { cx } from '../lib/utils.js';

export function ActionMenu({ label, icon: TriggerIcon, items, disabled = false, title, ariaLabel, className = '' }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState({ top: -9999, left: -9999, visibility: 'hidden' });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      if (triggerRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => setOpen(false);

    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return undefined;

    const place = () => {
      const triggerRect = trigger.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const gap = 8;
      let top = triggerRect.bottom + gap;
      if (top + menuRect.height > window.innerHeight - gap) {
        top = Math.max(gap, triggerRect.top - menuRect.height - gap);
      }
      const left = Math.min(
        Math.max(gap, triggerRect.left),
        window.innerWidth - menuRect.width - gap,
      );
      setStyle({ top, left, visibility: 'visible' });
      menu.querySelector('button')?.focus({ preventScroll: true });
    };

    place();
    return undefined;
  }, [open]);

  if (disabled) {
    return (
      <button
        className={cx('block-menu-button', className)}
        type="button"
        disabled
        title={title}
        aria-label={ariaLabel || label}
      >
        {TriggerIcon ? <TriggerIcon size={15} aria-hidden="true" /> : null}
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        className={cx('block-menu-button', className)}
        type="button"
        title={title}
        aria-label={ariaLabel || label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {TriggerIcon ? <TriggerIcon size={15} aria-hidden="true" /> : null}
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="card-menu"
              role="menu"
              style={style}
              onContextMenu={(event) => event.preventDefault()}
            >
              {items.map((item, index) => {
                if (item.type === 'separator') {
                  return <div key={`separator-${index}`} className="menu-sep" role="separator" />;
                }
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    className={cx('menu-item', item.tone === 'danger' && 'menu-item--danger')}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(false);
                      item.onClick?.();
                    }}
                  >
                    {Icon ? (
                      <span className="menu-item-icon">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                    ) : null}
                    <span className="menu-item-copy">
                      <span className="menu-item-label">{item.label}</span>
                      {item.description ? (
                        <span className="menu-item-description">{item.description}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
