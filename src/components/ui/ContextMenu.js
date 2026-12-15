import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import './ContextMenu.css';

const VIEWPORT_PADDING = 8;
const SUBMENU_MIN_WIDTH = 196;

export default function ContextMenu({ menuPosition, actions, onClose }) {
  const [activeSubmenu, setActiveSubmenu] = useState(null);
  const [coords, setCoords] = useState(menuPosition);
  const [flipSubmenuLeft, setFlipSubmenuLeft] = useState(false);
  const menuRef = useRef(null);
  const closeTimer = useRef(null);

  useEffect(() => {
    setCoords(menuPosition);
    setActiveSubmenu(null);
  }, [menuPosition]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('keydown', handleEscape);
      clearTimeout(closeTimer.current);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    if (!menuPosition || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - rect.width - VIEWPORT_PADDING);
    const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - rect.height - VIEWPORT_PADDING);
    const clampedX = Math.min(Math.max(VIEWPORT_PADDING, menuPosition.x), maxLeft);
    const clampedY = Math.min(Math.max(VIEWPORT_PADDING, menuPosition.y), maxTop);

    setCoords({ x: clampedX, y: clampedY });
    setFlipSubmenuLeft(clampedX + rect.width + SUBMENU_MIN_WIDTH > window.innerWidth - VIEWPORT_PADDING);
  }, [menuPosition, actions]);

  if (!menuPosition) return null;

  const menuStyle = {
    top: `${(coords || menuPosition).y}px`,
    left: `${(coords || menuPosition).x}px`,
  };

  const handleMouseEnter = (index) => {
    clearTimeout(closeTimer.current);
    if (actions[index].submenu) {
      setActiveSubmenu(index);
    } else {
      setActiveSubmenu(null);
    }
  };

  const handleMouseLeave = () => {
    closeTimer.current = setTimeout(() => {
      setActiveSubmenu(null);
    }, 200);
  };

  return (
    <>
      <div
        className="context-menu__backdrop"
        onClick={onClose}
        onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      />

      <div
        ref={menuRef}
        style={menuStyle}
        className="context-menu"
        role="menu"
        onMouseLeave={handleMouseLeave}
      >
        <ul>
          {actions.map((action, index) => (
            <li
              key={index}
              className="context-menu__item"
              onMouseEnter={() => handleMouseEnter(index)}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup={action.submenu ? 'menu' : undefined}
                aria-expanded={action.submenu ? activeSubmenu === index : undefined}
                onClick={() => {
                  if (action.submenu) {
                    clearTimeout(closeTimer.current);
                    setActiveSubmenu(index);
                  } else {
                    action.onClick();
                    onClose();
                  }
                }}
                className="context-menu__action"
              >
                <span>{action.label}</span>
                {action.submenu && <span>&raquo;</span>}
              </button>

              {action.submenu && activeSubmenu === index && (
                <div
                  className={`context-menu__submenu${flipSubmenuLeft ? ' context-menu__submenu--left' : ''}`}
                  role="menu"
                  onMouseEnter={() => clearTimeout(closeTimer.current)}
                >
                  <ul>
                    {action.submenu.map((subAction, subIndex) => (
                      <li key={subIndex}>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            subAction.onClick();
                            onClose();
                          }}
                          className="context-menu__subaction"
                        >
                          {subAction.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
