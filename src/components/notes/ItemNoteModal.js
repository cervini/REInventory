import React, { useId, useState } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import useDialog from '../../hooks/useDialog';
import './Notes.css';

export const MAX_ITEM_NOTE_LENGTH = 300;

export default function ItemNoteModal({ item, isDM = false, onSave, onClose }) {
  const formId = useId();
  const [note, setNote] = useState(() => String(item?.note || ''));
  const [dmNote, setDmNote] = useState(() => String(item?.dmNote || ''));
  const [saving, setSaving] = useState(false);

  const handleClose = () => {
    if (!saving) onClose();
  };

  const dialogRef = useDialog({ onClose: handleClose, busy: saving });

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        note: note.trim().slice(0, MAX_ITEM_NOTE_LENGTH),
        ...(isDM ? { dmNote: dmNote.trim().slice(0, MAX_ITEM_NOTE_LENGTH) } : {}),
      };
      const ok = await onSave(payload);
      if (ok !== false) onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        note: '',
        ...(isDM ? { dmNote: '' } : {}),
      };
      const ok = await onSave(payload);
      if (ok !== false) onClose();
    } finally {
      setSaving(false);
    }
  };

  const hasAnyContent = Boolean(note.trim() || (isDM && dmNote.trim()) || item?.note || (isDM && item?.dmNote));

  return (
    <div
      className="item-note-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${formId}-title`}
        tabIndex={-1}
        className="item-note-modal__dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="item-note-modal__header">
          <h3 id={`${formId}-title`} className="item-note-modal__title">
            Note: {item?.name || 'Item'}
          </h3>
          <button
            type="button"
            disabled={saving}
            onClick={handleClose}
            className="item-note-modal__close"
            aria-label="Close item note"
            title="Close"
          >
            <XMarkIcon aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="item-note-modal__form">
          <div className="item-note-modal__field">
            <div className="item-note-modal__label-row">
              <label htmlFor={`${formId}-note`} className="item-note-modal__label">
                {isDM ? 'Shared note (visible to players)' : 'Item note'}
              </label>
              <span className="item-note-modal__counter">{note.length}/{MAX_ITEM_NOTE_LENGTH}</span>
            </div>
            <textarea
              id={`${formId}-note`}
              data-dialog-autofocus
              rows="3"
              maxLength={MAX_ITEM_NOTE_LENGTH}
              placeholder="Inscriptions, clues, who gave you this item..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={saving}
              className="item-note-modal__textarea"
            />
          </div>

          {isDM && (
            <div className="item-note-modal__field">
              <div className="item-note-modal__label-row">
                <label htmlFor={`${formId}-dm-note`} className="item-note-modal__label">
                  DM-only note (hidden from players)
                </label>
                <span className="item-note-modal__counter">{dmNote.length}/{MAX_ITEM_NOTE_LENGTH}</span>
              </div>
              <textarea
                id={`${formId}-dm-note`}
                rows="2"
                maxLength={MAX_ITEM_NOTE_LENGTH}
                placeholder="Secret plot hook, curse trigger, true value..."
                value={dmNote}
                onChange={(e) => setDmNote(e.target.value)}
                disabled={saving}
                className="item-note-modal__textarea"
              />
            </div>
          )}

          <div className="item-note-modal__actions">
            {hasAnyContent && (
              <button
                type="button"
                disabled={saving}
                onClick={handleClear}
                className="item-note-modal__clear"
              >
                Clear note
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={handleClose}
              className="item-note-modal__btn item-note-modal__btn--cancel"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="item-note-modal__btn item-note-modal__btn--save"
            >
              {saving ? 'Saving...' : 'Save Note'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
