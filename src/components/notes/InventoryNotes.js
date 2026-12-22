import React, { useId, useState } from 'react';
import {
  ChevronDownIcon,
  DocumentTextIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import './Notes.css';

export const MAX_INVENTORY_NOTES = 25;
export const MAX_NOTE_TITLE_LENGTH = 60;
export const MAX_NOTE_BODY_LENGTH = 500;

function createNoteId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function InventoryNotes({
  notes = [],
  canEdit = false,
  isViewerDM = false,
  isDMWorkspace = false,
  onUpdateNotes,
  isExpanded: controlledExpanded,
  onToggleExpanded,
  hideToggle = false,
  panelId: externalPanelId,
}) {
  const sectionId = useId();
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isControlled = typeof controlledExpanded === 'boolean';
  const isExpanded = isControlled ? controlledExpanded : internalExpanded;
  const panelId = externalPanelId || `${sectionId}-panel`;
  const [editingId, setEditingId] = useState(null); // null | 'new' | note.id
  const [draftTitle, setDraftTitle] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftDmOnly, setDraftDmOnly] = useState(isDMWorkspace);
  const [saving, setSaving] = useState(false);

  const safeNotes = Array.isArray(notes) ? notes : [];
  const visibleNotes = safeNotes.filter((n) => n && (!n.dmOnly || isViewerDM));

  const startNewNote = () => {
    setEditingId('new');
    setDraftTitle('');
    setDraftText('');
    setDraftDmOnly(Boolean(isDMWorkspace && isViewerDM));
  };

  const startEditNote = (note) => {
    setEditingId(note.id);
    setDraftTitle(note.title || '');
    setDraftText(note.text || '');
    setDraftDmOnly(Boolean(note.dmOnly));
  };

  const cancelEdit = () => {
    if (saving) return;
    setEditingId(null);
    setDraftTitle('');
    setDraftText('');
  };

  const persistVisibleChanges = async (nextVisibleNotes) => {
    if (!onUpdateNotes) return;
    // Preserve hidden DM-only notes untouched if a non-DM player edits their own notes
    const hiddenDmNotes = isViewerDM ? [] : safeNotes.filter((n) => n && n.dmOnly);
    const merged = [...nextVisibleNotes, ...hiddenDmNotes].slice(0, MAX_INVENTORY_NOTES);
    setSaving(true);
    try {
      await onUpdateNotes(merged);
      setEditingId(null);
      setDraftTitle('');
      setDraftText('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNote = async (event) => {
    event.preventDefault();
    const trimmedText = draftText.trim().slice(0, MAX_NOTE_BODY_LENGTH);
    const trimmedTitle = draftTitle.trim().slice(0, MAX_NOTE_TITLE_LENGTH);
    if (!trimmedText || saving) return;

    if (editingId === 'new') {
      if (safeNotes.length >= MAX_INVENTORY_NOTES) return;
      const created = {
        id: createNoteId(),
        title: trimmedTitle,
        text: trimmedText,
        dmOnly: isViewerDM ? Boolean(draftDmOnly) : false,
        updatedAt: Date.now(),
      };
      await persistVisibleChanges([created, ...visibleNotes]);
    } else {
      const updated = visibleNotes.map((n) =>
        n.id === editingId
          ? {
              ...n,
              title: trimmedTitle,
              text: trimmedText,
              dmOnly: isViewerDM ? Boolean(draftDmOnly) : Boolean(n.dmOnly),
              updatedAt: Date.now(),
            }
          : n
      );
      await persistVisibleChanges(updated);
    }
  };

  const handleDeleteNote = async (noteId) => {
    if (saving) return;
    const remaining = visibleNotes.filter((n) => n.id !== noteId);
    await persistVisibleChanges(remaining);
  };

  const handleToggle = () => {
    if (onToggleExpanded) onToggleExpanded();
    if (!isControlled) setInternalExpanded((prev) => !prev);
  };

  if (hideToggle && !isExpanded) {
    return null;
  }

  return (
    <div className={`inventory-notes${isDMWorkspace ? ' inventory-notes--dm' : ''}`}>
      {!hideToggle && (
        <button
          type="button"
          onClick={handleToggle}
          className="inventory-notes__toggle"
          aria-expanded={isExpanded}
          aria-controls={panelId}
          aria-label={isExpanded ? 'Hide notes' : 'Show notes'}
          title={isExpanded ? 'Hide notes' : 'Show notes'}
        >
          <DocumentTextIcon className="inventory-notes__toggle-icon" aria-hidden="true" />
          <span>Notes</span>
          {visibleNotes.length > 0 && (
            <span className="inventory-notes__count">{visibleNotes.length}</span>
          )}
          <ChevronDownIcon className="inventory-notes__chevron" aria-hidden="true" />
        </button>
      )}

      {isExpanded && (
        <div id={panelId} className="inventory-notes__panel">
          {canEdit && editingId === 'new' && (
            <form onSubmit={handleSaveNote} className="inventory-notes__editor">
              <input
                type="text"
                maxLength={MAX_NOTE_TITLE_LENGTH}
                placeholder="Title (optional)"
                aria-label="Note title"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                disabled={saving}
                className="inventory-notes__input"
              />
              <textarea
                rows="3"
                required
                maxLength={MAX_NOTE_BODY_LENGTH}
                placeholder="Write a quick note..."
                aria-label="Note text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                disabled={saving}
                className="inventory-notes__textarea"
              />
              {isViewerDM && (
                <label className="inventory-notes__dm-check">
                  <input
                    type="checkbox"
                    checked={draftDmOnly}
                    onChange={(e) => setDraftDmOnly(e.target.checked)}
                    disabled={saving}
                  />
                  <span>DM-only (hidden from players)</span>
                </label>
              )}
              <div className="inventory-notes__editor-actions">
                <button
                  type="button"
                  disabled={saving}
                  onClick={cancelEdit}
                  className="inventory-notes__editor-btn inventory-notes__editor-btn--cancel"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !draftText.trim()}
                  className="inventory-notes__editor-btn inventory-notes__editor-btn--save"
                >
                  {saving ? '...' : 'Save'}
                </button>
              </div>
            </form>
          )}

          {visibleNotes.length === 0 && editingId !== 'new' && (
            <p className="inventory-notes__empty">No notes yet.</p>
          )}

          {visibleNotes.length > 0 && (
            <ul className="inventory-notes__list" aria-label="Notes list">
              {visibleNotes.map((note) => {
                const canModifyThisNote = canEdit && (isViewerDM || !note.dmOnly);
                if (editingId === note.id) {
                  return (
                    <li key={note.id}>
                      <form onSubmit={handleSaveNote} className="inventory-notes__editor">
                        <input
                          type="text"
                          maxLength={MAX_NOTE_TITLE_LENGTH}
                          placeholder="Title (optional)"
                          aria-label="Note title"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          disabled={saving}
                          className="inventory-notes__input"
                        />
                        <textarea
                          rows="3"
                          required
                          maxLength={MAX_NOTE_BODY_LENGTH}
                          placeholder="Write a quick note..."
                          aria-label="Note text"
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          disabled={saving}
                          className="inventory-notes__textarea"
                        />
                        {isViewerDM && (
                          <label className="inventory-notes__dm-check">
                            <input
                              type="checkbox"
                              checked={draftDmOnly}
                              onChange={(e) => setDraftDmOnly(e.target.checked)}
                              disabled={saving}
                            />
                            <span>DM-only (hidden from players)</span>
                          </label>
                        )}
                        <div className="inventory-notes__editor-actions">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={cancelEdit}
                            className="inventory-notes__editor-btn inventory-notes__editor-btn--cancel"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={saving || !draftText.trim()}
                            className="inventory-notes__editor-btn inventory-notes__editor-btn--save"
                          >
                            {saving ? '...' : 'Save'}
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                }

                return (
                  <li
                    key={note.id}
                    className={`inventory-notes__card${note.dmOnly ? ' inventory-notes__card--dm-only' : ''}`}
                  >
                    {(note.title || note.dmOnly || canModifyThisNote) && (
                      <div className="inventory-notes__card-top">
                        <div className="inventory-notes__card-heading">
                          {note.title && (
                            <strong className="inventory-notes__card-title">{note.title}</strong>
                          )}
                          {note.dmOnly && <span className="inventory-notes__dm-pill">DM only</span>}
                        </div>
                        {canModifyThisNote && (
                          <div className="inventory-notes__card-actions">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => startEditNote(note)}
                              className="inventory-notes__icon-btn"
                              aria-label={`Edit note ${note.title || ''}`.trim()}
                              title="Edit note"
                            >
                              <PencilSquareIcon aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleDeleteNote(note.id)}
                              className="inventory-notes__icon-btn inventory-notes__icon-btn--danger"
                              aria-label={`Delete note ${note.title || ''}`.trim()}
                              title="Delete note"
                            >
                              <TrashIcon aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <p className="inventory-notes__card-text">{note.text}</p>
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit && editingId === null && safeNotes.length < MAX_INVENTORY_NOTES && (
            <button
              type="button"
              disabled={saving}
              onClick={startNewNote}
              className="inventory-notes__add-btn"
            >
              <PlusIcon aria-hidden="true" />
              <span>Add note</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
