import React, { useId, useState } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import useDialog from '../../hooks/useDialog';
import './ActionModal.css';

export default function ActionModal({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  inputLabel = null,
  inputPlaceholder = '',
  defaultValue = '',
  busy = false,
  onConfirm,
  onClose,
}) {
  const [value, setValue] = useState(defaultValue);
  const [validationError, setValidationError] = useState('');
  const dialogId = useId();
  const isPrompt = Boolean(inputLabel);
  const handleClose = () => {
    if (!busy) onClose();
  };
  const dialogRef = useDialog({ onClose: handleClose, busy });

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy) return;
    if (isPrompt) {
      const trimmed = value.trim();
      if (!trimmed) {
        setValidationError(`Enter a ${inputLabel.toLowerCase()}.`);
        return;
      }
      onConfirm(trimmed);
    } else {
      onConfirm();
    }
  };

  return (
    <div className="action-modal" onClick={(event) => { if (event.target === event.currentTarget) handleClose(); }}>
      <div
        ref={dialogRef}
        className="action-modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${dialogId}-title`}
        aria-describedby={message ? `${dialogId}-message` : undefined}
        aria-busy={busy}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="action-modal__header">
          <h3 id={`${dialogId}-title`} className="action-modal__title">{title}</h3>
          <button
            type="button"
            onClick={handleClose}
            disabled={busy}
            className="action-modal__close"
            aria-label="Close dialog"
            title="Close"
          >
            <XMarkIcon className="action-modal__icon" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="action-modal__form" noValidate>
          {message && (
            <p id={`${dialogId}-message`} className="action-modal__message">
              {message}
            </p>
          )}

          {isPrompt && (
            <div className="action-modal__field">
              <label htmlFor={`${dialogId}-input`} className="action-modal__label">{inputLabel}</label>
              <input
                id={`${dialogId}-input`}
                data-dialog-autofocus
                type="text"
                required
                autoComplete="off"
                placeholder={inputPlaceholder}
                value={value}
                readOnly={busy}
                onChange={(event) => {
                  setValue(event.target.value);
                  setValidationError('');
                }}
                className="action-modal__input"
              />
              {validationError && <p role="alert" className="action-modal__error">{validationError}</p>}
            </div>
          )}

          <div className="action-modal__actions">
            <button
              type="button"
              onClick={handleClose}
              disabled={busy}
              className="action-modal__button action-modal__button--cancel"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              data-dialog-autofocus={!isPrompt ? '' : undefined}
              disabled={busy}
              className={`action-modal__button action-modal__button--${variant}`}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
