import { useRef, useCallback } from 'react';

const DOUBLE_TAP_DELAY_MS = 300;
const MOVE_TOLERANCE_PX = 8;
const TOUCH_CONTEXTMENU_GUARD_MS = 800;

/**
 * Handles context-menu triggers cleanly across desktop and touch devices:
 * - Desktop: right-click (`contextmenu`) opens the menu immediately.
 * - Touch: double-tap opens the menu, while long-press is reserved for dragging
 *   (browser-synthesized touch `contextmenu` events are suppressed).
 *
 * @param {function} callback - Invoked when the context menu should open.
 * @returns {object} Event handlers to spread onto the target component.
 */
export function useLongPress(callback) {
  const startPosRef = useRef(null);
  const lastTapRef = useRef(null);
  const touchActiveRef = useRef(false);
  const lastTouchTimeRef = useRef(0);

  const handleContextMenu = useCallback((event) => {
    event.preventDefault();
    const isTouchSynthesized =
      touchActiveRef.current ||
      event.nativeEvent?.pointerType === 'touch' ||
      (lastTouchTimeRef.current > 0 && Date.now() - lastTouchTimeRef.current < TOUCH_CONTEXTMENU_GUARD_MS);

    if (isTouchSynthesized) {
      return;
    }
    callback(event);
  }, [callback]);

  const handleTouchStart = useCallback((event) => {
    const now = Date.now();
    touchActiveRef.current = true;
    lastTouchTimeRef.current = now;

    if (event.touches && event.touches.length > 1) {
      lastTapRef.current = null;
      startPosRef.current = null;
      return;
    }

    if (lastTapRef.current && (now - lastTapRef.current) < DOUBLE_TAP_DELAY_MS) {
      lastTapRef.current = null;
      startPosRef.current = null;
      event.preventDefault();
      callback(event);
      return;
    }

    lastTapRef.current = now;
    if (event.touches && event.touches.length > 0) {
      startPosRef.current = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY,
      };
    }
  }, [callback]);

  const handleTouchMove = useCallback((event) => {
    if (!startPosRef.current || !event.touches || event.touches.length === 0) return;
    const dx = event.touches[0].clientX - startPosRef.current.x;
    const dy = event.touches[0].clientY - startPosRef.current.y;
    if (Math.hypot(dx, dy) >= MOVE_TOLERANCE_PX) {
      // Finger moved enough to be a drag — do not treat as a tap
      lastTapRef.current = null;
      startPosRef.current = null;
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    touchActiveRef.current = false;
    lastTouchTimeRef.current = Date.now();
    startPosRef.current = null;
  }, []);

  return {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: handleTouchEnd,
    onContextMenu: handleContextMenu,
  };
}
