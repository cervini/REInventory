import React from 'react';
import './WhatsNewModal.css';

// --- CONFIGURATION ---
// To show a new "What's New" message:
// 1. Update the 'version' to a new unique value (e.g., the date).
// 2. Set the 'expiryDate' for when the message should stop appearing.
// 3. Update the 'title' and 'content'.
export const whatsNewConfig = {
  version: '2026-12-22-v4-0-0-sunsetting-over-all-the-realms',
  expiryDate: '2027-03-31',
  title: 'Version 4.0.0: Sunsetting Over All the Realms',
  content: (
    <div className="whats-new-modal__content">
      <p>This release expands REInventory beyond classic fantasy so your table can run any setting cleanly.</p>

      <h2 className="whats-new-modal__heading">Campaign Themes &amp; Typography</h2>
      <p>DMs can now pick from six setting presets—<strong>Classic Fantasy</strong>, <strong>Cyberpunk / Neon</strong>, <strong>Gothic / Vampire</strong>, <strong>Eldritch / 1920s Noir</strong>, <strong>Wasteland</strong>, and <strong>Space Opera</strong>—changing colors, item tones, and fonts live for everyone connected.</p>

      <hr className="whats-new-modal__divider" />

      <h2 className="whats-new-modal__heading">Custom Item Icons</h2>
      <p>Upload up to <strong>25 custom icons</strong> (smoothly auto-compressed to 128×128 with optional white-background removal) or paste any <strong>HTTPS image URL</strong> with no slot limit, and choose between the classic monochrome <strong>Silhouette</strong> style or <strong>Original colors</strong>.</p>

      <hr className="whats-new-modal__divider" />

      <h2 className="whats-new-modal__heading">Unified Campaign Settings &amp; Custom Currencies</h2>
      <p>All campaign-wide DM controls now live in one <strong>Campaign Settings</strong> dialog—including customizable <strong>1–3 coin systems</strong>, <strong>decimal currencies</strong> (like Eurodollars or Dollars) with full merchant support, default weight units, backpack sizes, and party layout.</p>

      <hr className="whats-new-modal__divider" />

      <h2 className="whats-new-modal__heading">Item &amp; Character Notes</h2>
      <p>Right-click (or double-tap on mobile) any item to attach a <strong>Note</strong> visible in its tooltip, or use the collapsible <strong>Notes</strong> section on character sheets and the DM workspace—with support for secret <strong>DM-only</strong> notes.</p>

      <hr className="whats-new-modal__divider" />

      <p><strong>Project Status:</strong> Over the next few weeks, a few final polishing updates will roll out before active development on REInventory is sunsetted—the app will remain <strong>free and online</strong> for your campaigns!</p>
    </div>
  ),
};

/**
 * A modal component to display "What's New" information to the user.
 * It's designed to be shown only once per version until an expiry date.
 * @param {object} props - The component props.
 * @param {Function} props.onClose - Callback function to close the modal.
 */
export default function WhatsNewModal({ onClose }) {
  return (
    <div className="whats-new-modal" onClick={onClose}>
      <div
        className="whats-new-modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-label={whatsNewConfig.title}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="whats-new-modal__title">{whatsNewConfig.title}</h3>

        <div className="whats-new-modal__body">
          {whatsNewConfig.content}
        </div>

        <div className="whats-new-modal__footer">
          <button
            type="button"
            onClick={onClose}
            className="whats-new-modal__close"
          >
            Let&apos;s Play!
          </button>
        </div>
      </div>
    </div>
  );
}
