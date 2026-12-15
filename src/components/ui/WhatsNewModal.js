import React from 'react';
import './WhatsNewModal.css';

// --- CONFIGURATION ---
// To show a new "What's New" message:
// 1. Update the 'version' to a new unique value (e.g., the date).
// 2. Set the 'expiryDate' for when the message should stop appearing.
// 3. Update the 'title' and 'content'.
export const whatsNewConfig = {
  version: '2026-12-15-v3-7-2-canvas-and-backups',
  expiryDate: '2027-01-31',
  title: 'Version 3.7.2: Smoother Canvas, Zoom & Backups',
  content: (
    <div className="whats-new-modal__content">
      <p>This release focuses on making everyday inventory management smoother, safer, and ready for the long haul.</p>

      <h2 className="whats-new-modal__heading">Fluid Bag Canvas &amp; Zoom</h2>
      <p>The old Interact/Move mode switch is gone! Drag any empty space or empty bag cell to pan, or use <strong>Middle-Click / Space + drag</strong> from anywhere. You can now <strong>zoom in and out (50%–175%)</strong> using the toolbar buttons, <strong>Ctrl/Cmd + scroll</strong>, or <strong>two-finger pinch</strong> on touchscreens, and dragging items near the edge auto-pans the canvas.</p>

      <hr className="whats-new-modal__divider" />

      <h2 className="whats-new-modal__heading">Invite Links &amp; JSON Backups</h2>
      <p>DMs can now copy a <strong>clickable invite link</strong> from the Share menu, refreshing the page keeps you inside your active campaign, and anyone can download a <strong>JSON backup</strong> of their character (or full campaign for DMs) directly from the toolbar.</p>

      <hr className="whats-new-modal__divider" />

      <h2 className="whats-new-modal__heading">Reliability, Mobile &amp; Security Fixes</h2>
      <p>Fixed multi-player backpack drag alignment in DM view, equipped-item deletion &amp; magic reveal, Floor/Ground stack splitting, merchant purchase edge cases, mobile context submenus (<strong>Send to...</strong>), and tightened Firestore security rules.</p>

      <p><strong>Project Status:</strong> REInventory is now feature-complete and entering maintenance mode—the app will remain <strong>free and online</strong> for your campaigns!</p>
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
            Let's Play!
          </button>
        </div>
      </div>
    </div>
  );
}
