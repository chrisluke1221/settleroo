import React, { useLayoutEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export const Action = ({ variant = 'secondary', icon: Icon, children, ...props }) => (
  <button type="button" className={`ui-action btn-${variant}`} {...props}>
    {Icon && <Icon aria-hidden="true" size={16} />}{children}
  </button>
);

export const Field = ({ label, icon: Icon, children }) => (
  <label className="ui-field">
    <span className="sr-only">{label}</span>
    {Icon && <Icon aria-hidden="true" size={17} />}
    {children}
  </label>
);

// The browser handles keyboard containment, inert background and focus return.
export const Dialog = ({ title, onClose, children, busy = false }) => {
  const ref = useRef(null);
  const id = useId();
  useLayoutEffect(() => {
    const node = ref.current;
    const opener = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      // React may remove the focused child in the same commit.
      queueMicrotask(() => {
        if (opener?.isConnected && document.activeElement === document.body) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  return (
    <dialog ref={ref} className="ui-dialog" aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === ref.current && !busy) onClose(); }}>
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="text-lg font-semibold" id={id}>{title}</h2>
          <button type="button" disabled={busy} aria-label="Close dialog" className="ui-icon" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
};

export const SwitchRow = ({ name, help, checked, disabled, onChange }) => {
  const description = useId();
  return (
    <div className="ui-switch-row">
      <div><strong>{name}</strong><p id={description}>{help}</p></div>
      <button type="button" role="switch" aria-label={name} aria-describedby={description}
        aria-checked={!!checked} disabled={disabled} onClick={() => onChange(!checked)}>
        {checked ? 'On' : 'Off'}<span aria-hidden="true" />
      </button>
    </div>
  );
};
