import React, { useEffect, useId, useState } from 'react';
import { CheckIcon, SwatchIcon, XMarkIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import useDialog from '../../hooks/useDialog';
import {
  CAMPAIGN_THEMES,
  applyCampaignThemeToDocument,
  resolveCampaignThemeId,
} from '../../utils/themeUtils';
import './ThemePresetPicker.css';

export default function ThemePresetPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  labelId,
}) {
  const resolvedValue = resolveCampaignThemeId(value);

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className={`theme-picker${compact ? ' theme-picker--compact' : ''}`}
    >
      {CAMPAIGN_THEMES.map((theme) => {
        const selected = resolvedValue === theme.id;
        return (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(theme.id)}
            className={`theme-picker__card${selected ? ' theme-picker__card--selected' : ''}`}
          >
            <span className="theme-picker__top">
              <span className="theme-picker__swatches" aria-hidden="true">
                {theme.swatches.map((hex) => (
                  <span
                    key={hex}
                    className="theme-picker__dot"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
              <CheckIcon
                className={`theme-picker__check${selected ? ' theme-picker__check--visible' : ''}`}
                aria-hidden="true"
              />
            </span>
            <span
              className="theme-picker__name"
              style={{ fontFamily: theme.headingFont }}
            >
              {compact ? theme.shortName : theme.name}
            </span>
            {!compact && (
              <span className="theme-picker__subtitle">{theme.subtitle}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Standalone quick modal opened directly from the Campaign Toolbar so the DM
 * can live-preview and apply a campaign theme for all connected players.
 */
export function CampaignThemeModal({ campaignId, currentTheme, onClose }) {
  const savedTheme = resolveCampaignThemeId(currentTheme);
  const [selectedTheme, setSelectedTheme] = useState(savedTheme);
  const [saving, setSaving] = useState(false);
  const titleId = useId();

  // Live-preview the selected theme locally; revert on unmount if cancelled
  useEffect(() => {
    applyCampaignThemeToDocument(selectedTheme);
  }, [selectedTheme]);

  const handleCancel = () => {
    if (saving) return;
    applyCampaignThemeToDocument(savedTheme);
    onClose();
  };

  const dialogRef = useDialog({ onClose: handleCancel, busy: saving });

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving || !campaignId) return;
    if (selectedTheme === savedTheme) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'campaigns', campaignId), { theme: selectedTheme });
      toast.success('Campaign theme updated for everyone.');
      onClose();
    } catch (error) {
      console.error(error);
      toast.error('Failed to update campaign theme.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="theme-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="theme-modal__dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="theme-modal__header">
          <div className="theme-modal__heading">
            <SwatchIcon className="theme-modal__icon" aria-hidden="true" />
            <h3 id={titleId} className="theme-modal__title">Campaign Theme</h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleCancel}
            className="theme-modal__close"
            aria-label="Close campaign theme"
            title="Close"
          >
            <XMarkIcon aria-hidden="true" />
          </button>
        </div>
        <p className="theme-modal__description">
          Applies colors and fonts across the campaign in real time for every connected player.
        </p>
        <form onSubmit={handleSave} className="theme-modal__form">
          <ThemePresetPicker
            value={selectedTheme}
            onChange={setSelectedTheme}
            disabled={saving}
            labelId={titleId}
          />
          <div className="theme-modal__actions">
            <button
              type="button"
              disabled={saving}
              onClick={handleCancel}
              className="theme-modal__button theme-modal__button--cancel"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="theme-modal__button theme-modal__button--save"
            >
              {saving ? 'Applying...' : 'Apply Theme'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
