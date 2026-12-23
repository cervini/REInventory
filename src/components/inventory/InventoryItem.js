import React from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { getColorForItemType } from '../../utils/itemUtils';
import { generateItemTooltip } from '../../utils/itemUtils';
import { useLongPress } from '../../hooks/useLongPress';
import DynamicIcon from '../icons/DynamicIcon';
import { isColorIconValue } from '../../utils/customIconUtils';
import './InventoryItem.css';

export function InventoryItemVisual({ item, isTextVisible, isViewerDM = false, pendingBuyInfo = null, surfaceProps }) {
  const isColorIcon = isColorIconValue(item.icon);
  const hasPublicNote = Boolean(item.note && String(item.note).trim());
  const hasDmNote = Boolean(isViewerDM && item.dmNote && String(item.dmNote).trim());
  const showNoteBadge = hasPublicNote || hasDmNote;
  const pendingQty = pendingBuyInfo?.pendingQuantity || 0;
  return (
    <div
      {...surfaceProps}
      className={`${getColorForItemType(item.type)} inventory-item__surface${pendingQty > 0 ? ' inventory-item__surface--buying' : ''}`}
    >
      <div className="inventory-item__content">
        {item.icon && (
          <div className={`inventory-item__icon${isColorIcon ? ' inventory-item__icon--color' : ''}`}>
            <DynamicIcon iconName={item.icon} className="inventory-item__icon-image" />
          </div>
        )}
        {isTextVisible && <span className={`inventory-item__name${isColorIcon ? ' inventory-item__name--over-color' : ''}`}>{item.name}</span>}
      </div>
      {pendingQty > 0 && (
        <span className="inventory-item__buy-badge" role="status" aria-live="polite" data-testid={`pending-buy-${item.id}`}>
          <span className="inventory-item__buy-qty">+{pendingQty}</span>
          {pendingBuyInfo.formattedPendingCost && (
            <>
              {' '}
              <span className="inventory-item__buy-cost">{pendingBuyInfo.formattedPendingCost}</span>
            </>
          )}
        </span>
      )}
      {showNoteBadge && (
        <span
          className={`inventory-item__note-badge${!hasPublicNote && hasDmNote ? ' inventory-item__note-badge--dm' : ''}`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 16 16" fill="currentColor">
            <path d="M3.5 2A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14h6.379a1.5 1.5 0 0 0 1.06-.44l2.622-2.62A1.5 1.5 0 0 0 14 9.878V3.5A1.5 1.5 0 0 0 12.5 2h-9ZM4.75 5.25a.75.75 0 0 1 .75-.75h5a.75.75 0 0 1 0 1.5h-5a.75.75 0 0 1-.75-.75Zm0 3a.75.75 0 0 1 .75-.75h3.5a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1-.75-.75Z" />
          </svg>
        </span>
      )}
      {item.stackable && item.quantity > 1 && isTextVisible && (
        <span className="inventory-item__quantity" style={{ WebkitTextStroke: '1px hsl(var(--color-background))' }}>
          {item.quantity}
        </span>
      )}
    </div>
  );
}

/**
 * Renders a single draggable and droppable inventory item.
 * Now supports a 'disabled' prop to prevent interaction when hidden.
 */
export default function InventoryItem({
  item,
  onContextMenu,
  playerId,
  source,
  cellSize,
  containerId,
  isViewerDM,
  weightUnit = null,
  currencyConfig = null,
  quickBuy = null,
  disabled = false,
}) {
  
  const { attributes, listeners, setNodeRef: setDraggableNodeRef, transform, isDragging } = useDraggable({
    id: item.id,
    data: { ownerId: playerId, item, source, containerId },
    disabled: disabled, // <--- Disable dragging
  });

  const { setNodeRef: setDroppableNodeRef } = useDroppable({
    id: item.id,
    data: { ownerId: playerId, item, source, containerId },
    disabled: disabled, // <--- Disable dropping onto this item
  });

  const longPressProps = useLongPress(
    (e) => {
      if (!disabled) onContextMenu(e, item, source);
    },
    500
  );

  // When merchant quick-buy is active for a player, avoid hijacking rapid double-taps on touch
  // while still supporting right-click (to cancel a pending buy or run context menu handler).
  const itemInteractionProps = quickBuy
    ? {
        onContextMenu: (e) => {
          e.preventDefault();
          if (quickBuy.onCancelPending) {
            quickBuy.onCancelPending();
            return;
          }
          if (!disabled) onContextMenu(e, item, source);
        },
      }
    : longPressProps;

  const surfaceProps = {
    ...listeners,
    ...attributes,
    ...(quickBuy
      ? {
          onPointerDown: (e) => {
            listeners?.onPointerDown?.(e);
            if (!disabled) quickBuy.onPointerDown?.(e);
          },
          onClick: (e) => {
            listeners?.onClick?.(e);
            if (!disabled) quickBuy.onClick?.(e);
          },
        }
      : {}),
  };

  const style = {
    gridColumn: source === 'grid' ? `${item.x + 1} / span ${item.w}` : undefined,
    gridRow: source === 'grid' ? `${item.y + 1} / span ${item.h}` : undefined,
    
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,

    visibility: isDragging ? 'hidden' : 'visible',
    
    zIndex: isDragging ? 20 : 10,
    width: (source === 'tray' || source === 'equipped') ? '100%' : undefined,
    height: (source === 'tray' || source === 'equipped') ? '100%' : undefined,
    
    // Optional: visual cue that it's disabled (though usually it's hidden anyway)
    opacity: disabled ? 0.5 : 1,
    pointerEvents: disabled ? 'none' : 'auto', 
  };

  const effectiveCellWidth = cellSize?.width > 0 ? cellSize.width : 80;
  const effectiveCellHeight = cellSize?.height > 0 ? cellSize.height : 80;
  const isTextVisible = effectiveCellWidth * item.w > 20 && effectiveCellHeight * item.h > 20;

  return (
    <div
      ref={(node) => {
        setDraggableNodeRef(node);
        setDroppableNodeRef(node);
      }}
      style={style}
      className="inventory-item"
      // Only show tooltip if not disabled
      data-tooltip-id={disabled ? undefined : "item-tooltip"}
      data-tooltip-html={disabled ? undefined : generateItemTooltip(item, isViewerDM, weightUnit, currencyConfig)}
      {...itemInteractionProps}
    >
      <InventoryItemVisual
        item={item}
        isTextVisible={isTextVisible}
        isViewerDM={isViewerDM}
        pendingBuyInfo={quickBuy}
        surfaceProps={surfaceProps}
      />
    </div>
  );
}