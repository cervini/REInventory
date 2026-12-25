import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUturnLeftIcon, ChevronDownIcon, Cog6ToothIcon, DocumentTextIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, ScaleIcon, ShieldCheckIcon, Squares2X2Icon } from '@heroicons/react/24/outline';
import DraggableContainerCard from './DraggableContainerCard';
import ItemTray from './ItemTray';
import Wallet from './Wallet';
import WeightCounter from './WeightCounter';
import InventoryNotes from '../notes/InventoryNotes';
import { normalizeCurrencyConfig } from '../../utils/currencyUtils';
import {
  canEditCharacterSettings,
  canEditCharacterWallet,
  canOpenCharacterSettings,
} from '../../utils/inventoryActions';
import { parseItemWeightToLbs, resolveCharacterWeightUnit } from '../../utils/weightUtils';
import './InventoryGrid.css';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.75;
const ZOOM_STEP = 0.15;
const clampZoom = (value) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));

export default function PlayerInventory({
  playerId, inventoryData, campaign, playerProfiles = {}, user,
  setEditingSettings, cellSizes, gridRefs, onContextMenu, onToggleEquipped, isEquippedVisible,
  isLootPile = false, onArrangeContainers, isArrangingContainers = false, isDragging = false,
  onUpdateNotes, viewerWeightUnit = null, getItemQuickBuyProps = null,
}) {
  const viewportRef = useRef(null);
  const panRef = useRef(null);
  const activePointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const spacePressedRef = useRef(false);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [isDMNotesExpanded, setIsDMNotesExpanded] = useState(false);
  const dmNotesPanelId = useId();

  const zoomByStep = useCallback((delta) => {
    const viewport = viewportRef.current;
    const focalX = viewport ? viewport.clientWidth / 2 : 0;
    const focalY = viewport ? viewport.clientHeight / 2 : 0;
    setCamera(previous => {
      const nextZoom = clampZoom(previous.zoom + delta);
      if (nextZoom === previous.zoom) return previous;
      const ratio = nextZoom / previous.zoom;
      return {
        x: focalX - (focalX - previous.x) * ratio,
        y: focalY - (focalY - previous.y) * ratio,
        zoom: nextZoom,
      };
    });
  }, []);

  const resetCamera = useCallback(() => {
    setCamera({ x: 0, y: 0, zoom: 1 });
  }, []);
  // We use optional chaining (?.) to prevent errors if inventoryData is not ready.
  const containers = useMemo(() => {
    const list = Object.values(inventoryData?.containers || {});
    return list.sort((a, b) => {
      const orderA = a.order !== undefined ? a.order : 0;
      const orderB = b.order !== undefined ? b.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
  }, [inventoryData]);
  const isViewerDM = campaign?.dmId === user.uid;
  const isPlayerDM = campaign?.dmId === playerId;

  const totalWeightLbs = useMemo(() => {
    if (!inventoryData) return 0;
    const containerGridItems = containers
      .filter(c => c.trackWeight ?? true)
      .flatMap(c => c.gridItems || []);
    const equippedItems = inventoryData.equippedItems || [];

    // Items on the floor/ground (playerTrayItems) should not count towards encumbrance.
    // Only items in containers and equipped items affect the character's weight.
    const allItems = [...containerGridItems, ...equippedItems];
    return allItems.reduce((total, item) => {
      const weightValue = parseItemWeightToLbs(item.weight);
      if (weightValue > 0) {
        return total + (weightValue * (item.quantity || 1));
      }
      return total;
    }, 0);
  }, [inventoryData, containers]);

  useEffect(() => {
    const isTypingTarget = (target) =>
      target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

    const handleKeyDown = (event) => {
      if (event.code === 'Space' && !event.repeat && !isTypingTarget(event.target)) {
        spacePressedRef.current = true;
        setIsSpacePanning(true);
      }
    };
    const resetSpace = () => {
      if (spacePressedRef.current) {
        spacePressedRef.current = false;
        setIsSpacePanning(false);
      }
    };
    const handleKeyUp = (event) => {
      if (event.code === 'Space') resetSpace();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', resetSpace);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', resetSpace);
    };
  }, []);

  // Ctrl/Cmd + mouse wheel & trackpad pinch-to-zoom on desktop
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || isLootPile) return;

    const handleWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const focalX = event.clientX - rect.left;
      const focalY = event.clientY - rect.top;
      const zoomFactor = Math.exp(-event.deltaY * 0.0025);
      setCamera(previous => {
        const nextZoom = clampZoom(previous.zoom * zoomFactor);
        if (nextZoom === previous.zoom) return previous;
        const ratio = nextZoom / previous.zoom;
        return {
          x: focalX - (focalX - previous.x) * ratio,
          y: focalY - (focalY - previous.y) * ratio,
          zoom: nextZoom,
        };
      });
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [isLootPile]);

  // Auto-pan the bag canvas smoothly when dragging an item or bag near its edges
  useEffect(() => {
    if (!isDragging || isLootPile) return;
    let rafId = null;
    const pointer = { x: 0, y: 0, active: false };
    const EDGE_THRESHOLD = 48;
    const MAX_SPEED = 10;

    const handlePointerMove = (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;
    };

    const tick = () => {
      const viewport = viewportRef.current;
      if (pointer.active && viewport) {
        const rect = viewport.getBoundingClientRect();
        const inside =
          pointer.x >= rect.left &&
          pointer.x <= rect.right &&
          pointer.y >= rect.top &&
          pointer.y <= rect.bottom;

        if (inside) {
          let dx = 0;
          let dy = 0;
          if (pointer.x - rect.left < EDGE_THRESHOLD) {
            dx = ((EDGE_THRESHOLD - (pointer.x - rect.left)) / EDGE_THRESHOLD) * MAX_SPEED;
          } else if (rect.right - pointer.x < EDGE_THRESHOLD) {
            dx = -((EDGE_THRESHOLD - (rect.right - pointer.x)) / EDGE_THRESHOLD) * MAX_SPEED;
          }
          if (pointer.y - rect.top < EDGE_THRESHOLD) {
            dy = ((EDGE_THRESHOLD - (pointer.y - rect.top)) / EDGE_THRESHOLD) * MAX_SPEED;
          } else if (rect.bottom - pointer.y < EDGE_THRESHOLD) {
            dy = -((EDGE_THRESHOLD - (rect.bottom - pointer.y)) / EDGE_THRESHOLD) * MAX_SPEED;
          }
          if (dx !== 0 || dy !== 0) {
            setCamera(previous => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', handlePointerMove);
    rafId = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isDragging, isLootPile]);

  const startPan = event => {
    if (event.pointerType === 'touch') {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activePointersRef.current.size === 2) {
        // Two-finger pinch-to-zoom takes over cleanly from any 1-finger pan
        panRef.current = null;
        setIsPanning(false);
        const [p1, p2] = [...activePointersRef.current.values()];
        const rect = event.currentTarget.getBoundingClientRect();
        pinchRef.current = {
          distance: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
          midX: (p1.x + p2.x) / 2 - rect.left,
          midY: (p1.y + p2.y) / 2 - rect.top,
        };
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (panRef.current || pinchRef.current || event.isPrimary === false) return;
    const isMiddleClick = event.button === 1;
    const isSpaceDrag = event.button === 0 && spacePressedRef.current;
    const isInteractiveTarget = Boolean(
      event.target.closest('.inventory-item, .inventory-grid__container-card-handle, button, input, select, textarea, a')
    );

    if (!isMiddleClick && !isSpaceDrag && (event.button !== 0 || isInteractiveTarget)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panRef.current = { pointerId: event.pointerId, pointerX: event.clientX, pointerY: event.clientY, camera };
    setIsPanning(true);
  };

  const movePan = event => {
    if (event.pointerType === 'touch' && activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activePointersRef.current.size === 2 && pinchRef.current) {
        const [p1, p2] = [...activePointersRef.current.values()];
        const rect = event.currentTarget.getBoundingClientRect();
        const nextDistance = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        const nextMidX = (p1.x + p2.x) / 2 - rect.left;
        const nextMidY = (p1.y + p2.y) / 2 - rect.top;
        const scaleChange = nextDistance / pinchRef.current.distance;
        const panDx = nextMidX - pinchRef.current.midX;
        const panDy = nextMidY - pinchRef.current.midY;
        pinchRef.current = { distance: nextDistance, midX: nextMidX, midY: nextMidY };

        setCamera(previous => {
          const nextZoom = clampZoom(previous.zoom * scaleChange);
          const ratio = nextZoom / previous.zoom;
          return {
            x: nextMidX - (nextMidX - (previous.x + panDx)) * ratio,
            y: nextMidY - (nextMidY - (previous.y + panDy)) * ratio,
            zoom: nextZoom,
          };
        });
        return;
      }
    }

    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    setCamera(previous => ({
      ...previous,
      x: pan.camera.x + event.clientX - pan.pointerX,
      y: pan.camera.y + event.clientY - pan.pointerY,
    }));
  };

  const endPan = event => {
    if (event.pointerType === 'touch') {
      activePointersRef.current.delete(event.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
    }
    if (panRef.current?.pointerId !== event.pointerId) return;
    panRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleCanvasScroll = event => {
    const viewport = event.currentTarget;
    const { scrollLeft, scrollTop } = viewport;
    if (!scrollLeft && !scrollTop) return;
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
    setCamera(previous => ({ ...previous, x: previous.x - scrollLeft, y: previous.y - scrollTop }));
  };

  const handleCanvasKey = event => {
    if (event.target !== event.currentTarget) return;
    const offsets = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] };
    if (event.key === 'Home' || event.key === '0') {
      event.preventDefault();
      resetCamera();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomByStep(ZOOM_STEP);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomByStep(-ZOOM_STEP);
    } else if (offsets[event.key]) {
      event.preventDefault();
      const [x, y] = offsets[event.key];
      setCamera(previous => ({ ...previous, x: previous.x + x, y: previous.y + y }));
    }
  };

  // The conditional return now correctly happens AFTER all hooks are called.
  if (!inventoryData) return null;

  const isMyInventory = user.uid === inventoryData.ownerId;
  const canEditCharacter = canEditCharacterSettings({ user, playerId, inventoryData, campaign });
  const canOpenSettings = canOpenCharacterSettings({ user, playerId, inventoryData, campaign });
  const canEditWallet = canEditCharacterWallet({ user, playerId, inventoryData, campaign });
  const isSettingsLockedByDM = canOpenSettings && !canEditCharacter;
  const characterName = inventoryData.characterName || playerProfiles[playerId]?.displayName || 'Unnamed character';
  const currencyConfig = normalizeCurrencyConfig(campaign?.currencyConfig);
  const characterWeightUnit = resolveCharacterWeightUnit(inventoryData, campaign);
  const itemWeightUnit = viewerWeightUnit || characterWeightUnit;
  const dmVisibleNoteCount = isPlayerDM && Array.isArray(inventoryData.notes)
    ? inventoryData.notes.filter((n) => n && (!n.dmOnly || isViewerDM)).length
    : 0;

  return (
    <section className={`inventory-grid__player-inventory${isLootPile ? '' : ' inventory-grid__player-inventory--regular'}${!isLootPile && !isPlayerDM ? ' inventory-grid__player-inventory--character' : ''}`} aria-label={isLootPile ? undefined : isPlayerDM ? 'DM workspace' : `${characterName} inventory`}>

      {/* 1. HIDE HEADER FOR LOOT PILE (No Name, Wallet, or Weight) */}
      {!isLootPile && (
        <div className="inventory-grid__sidebar">
          <div className="inventory-grid__player-header">
            <h3 className="inventory-grid__player-name">{isPlayerDM ? 'DM workspace' : characterName}</h3>
            {isPlayerDM && (
              <button
                type="button"
                onClick={() => setIsDMNotesExpanded((prev) => !prev)}
                className="inventory-notes__toggle inventory-notes__toggle--header"
                aria-expanded={isDMNotesExpanded}
                aria-controls={dmNotesPanelId}
                aria-label={isDMNotesExpanded ? 'Hide notes' : 'Show notes'}
                title={isDMNotesExpanded ? 'Hide notes' : 'Show notes'}
              >
                <DocumentTextIcon className="inventory-notes__toggle-icon" aria-hidden="true" />
                <span>Notes</span>
                {dmVisibleNoteCount > 0 && (
                  <span className="inventory-notes__count">{dmVisibleNoteCount}</span>
                )}
                <ChevronDownIcon className="inventory-notes__chevron" aria-hidden="true" />
              </button>
            )}
            {canOpenSettings && (
              <button
                type="button"
                onClick={() => setEditingSettings({
                  playerId: playerId,
                  currentSettings: inventoryData,
                  isDMInventory: isPlayerDM
                })}
                className="inventory-grid__player-action"
                aria-label={`Inventory settings for ${characterName}`}
                title={isSettingsLockedByDM ? 'Character settings (locked by DM)' : 'Inventory settings'}
              >
                <Cog6ToothIcon className="inventory-grid__player-action-icon" aria-hidden="true" />
              </button>
            )}
          </div>
          {!isPlayerDM && (
            <>
              <div className={`inventory-grid__player-details${!currencyConfig.enabled ? ' inventory-grid__player-details--single' : ''}`}>
                {currencyConfig.enabled && (
                  <div className="inventory-grid__player-stat" role="group" aria-label="Coin pouch" title="Coin pouch">
                    <Wallet
                      campaignId={campaign.id}
                      inventoryId={playerId}
                      currency={inventoryData.currency}
                      currencyConfig={campaign?.currencyConfig}
                      canEdit={canEditWallet}
                    />
                  </div>
                )}
                <div className="inventory-grid__player-stat inventory-grid__player-stat--weight" role="group" aria-label="Carried weight" title="Carried weight">
                  <ScaleIcon className="inventory-grid__player-action-icon" aria-hidden="true" />
                  <WeightCounter currentWeight={totalWeightLbs} maxWeight={inventoryData.totalMaxWeight || 0} unit={characterWeightUnit} />
                </div>
              </div>
              <div className="inventory-grid__player-equipment">
                <button
                  type="button"
                  onClick={onToggleEquipped}
                  className="inventory-grid__player-action inventory-grid__equipment-toggle"
                  aria-label={isEquippedVisible ? 'Hide equipped items' : 'Show equipped items'}
                  aria-expanded={isEquippedVisible}
                  aria-controls={`equipped-${playerId}`}
                  title={isEquippedVisible ? 'Hide equipped items' : 'Show equipped items'}
                >
                  <ShieldCheckIcon className="inventory-grid__player-action-icon" aria-hidden="true" />
                  <span>Equipped</span>
                  <ChevronDownIcon className="inventory-grid__equipment-chevron" aria-hidden="true" />
                </button>
                <div id={`equipped-${playerId}`} className={`inventory-grid__equipped${isEquippedVisible ? ' inventory-grid__equipped--visible' : ''}`}>
                  <div className="inventory-grid__equipped-content">
                    <ItemTray
                      items={inventoryData.equippedItems || []}
                      containerId="equipped"
                      onContextMenu={onContextMenu}
                      playerId={playerId}
                      isViewerDM={isViewerDM}
                      weightUnit={itemWeightUnit}
                      currencyConfig={campaign?.currencyConfig}
                      emptyMessage="No items equipped."
                      source="equipped"
                      layout="horizontal"
                      disabled={!isEquippedVisible}
                    />
                  </div>
                </div>
              </div>
              <InventoryNotes
                notes={inventoryData.notes}
                canEdit={Boolean(onUpdateNotes) && (isMyInventory || isViewerDM)}
                isViewerDM={isViewerDM}
                isDMWorkspace={false}
                onUpdateNotes={onUpdateNotes}
              />
            </>
          )}
        </div>
      )}

      {/* Main Content (Containers + Tray) */}
      <div className={isLootPile ? '' : 'inventory-grid__player-content'}>
        {!isLootPile && isPlayerDM && (
          <InventoryNotes
            notes={inventoryData.notes}
            canEdit={Boolean(onUpdateNotes) && isViewerDM}
            isViewerDM={isViewerDM}
            isDMWorkspace={true}
            onUpdateNotes={onUpdateNotes}
            isExpanded={isDMNotesExpanded}
            onToggleExpanded={() => setIsDMNotesExpanded((prev) => !prev)}
            hideToggle={true}
            panelId={dmNotesPanelId}
          />
        )}
        <div className="inventory-grid__player-sections">

          {/* Grids (Used by players) */}
          {!isPlayerDM && !isLootPile && (
            <div className="inventory-grid__bag-workspace">
              <div className="inventory-grid__bag-toolbar">
                <h4 className="inventory-grid__floor-title">Bags</h4>
                <div className="inventory-grid__bag-actions">
                  <div className="inventory-grid__zoom-controls" role="group" aria-label={`Zoom controls for ${characterName}`}>
                    <button
                      type="button"
                      className="inventory-grid__tool"
                      onClick={() => zoomByStep(-ZOOM_STEP)}
                      disabled={camera.zoom <= MIN_ZOOM}
                      aria-label={`Zoom out canvas for ${characterName}`}
                      title="Zoom out"
                    >
                      <MagnifyingGlassMinusIcon className="inventory-grid__tool-icon" aria-hidden="true" />
                    </button>
                    <span className="inventory-grid__zoom-level" aria-live="polite">{Math.round(camera.zoom * 100)}%</span>
                    <button
                      type="button"
                      className="inventory-grid__tool"
                      onClick={() => zoomByStep(ZOOM_STEP)}
                      disabled={camera.zoom >= MAX_ZOOM}
                      aria-label={`Zoom in canvas for ${characterName}`}
                      title="Zoom in"
                    >
                      <MagnifyingGlassPlusIcon className="inventory-grid__tool-icon" aria-hidden="true" />
                    </button>
                  </div>
                  <button type="button" className="inventory-grid__tool" onClick={resetCamera} aria-label={`Reset canvas view for ${characterName}`} title="Reset canvas view">
                    <ArrowUturnLeftIcon className="inventory-grid__tool-icon" aria-hidden="true" />
                  </button>
                {(isMyInventory || isViewerDM) && onArrangeContainers && (
                  <button type="button" className="inventory-grid__arrange" onClick={async () => {
                    if (await onArrangeContainers(containers)) resetCamera();
                  }} disabled={isArrangingContainers || containers.length === 0} aria-label={`Arrange bags for ${characterName}`} title="Arrange bags">
                    <Squares2X2Icon className="inventory-grid__player-action-icon" aria-hidden="true" />
                    <span>{isArrangingContainers ? 'Arranging...' : 'Arrange bags'}</span>
                  </button>
                )}
                </div>
              </div>
              <div
                ref={viewportRef}
                className={`inventory-grid__canvas-viewport${isPanning ? ' inventory-grid__canvas-viewport--panning' : ''}${isSpacePanning ? ' inventory-grid__canvas-viewport--space-pan' : ''}`}
                role="region"
                aria-label={`${characterName} bag canvas`}
                tabIndex={0}
                onPointerDownCapture={startPan}
                onTouchStartCapture={event => { if (panRef.current || pinchRef.current) event.stopPropagation(); }}
                onPointerMove={movePan}
                onPointerUp={endPan}
                onPointerCancel={endPan}
                onLostPointerCapture={endPan}
                onScroll={handleCanvasScroll}
                onKeyDown={handleCanvasKey}
                style={{
                  backgroundPosition: `${camera.x}px ${camera.y}px`,
                  backgroundSize: `${40 * camera.zoom}px ${40 * camera.zoom}px`,
                }}
              >
                <div
                  id={`canvas-${playerId}`}
                  data-zoom={camera.zoom}
                  className="inventory-grid__canvas"
                  style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
                >
                  {containers.map(container => (
                    <DraggableContainerCard
                      key={container.id}
                      container={container}
                      playerId={playerId}
                      isViewerDM={isViewerDM}
                      weightUnit={itemWeightUnit}
                      currencyConfig={campaign?.currencyConfig}
                      onContextMenu={onContextMenu}
                      cellSizes={cellSizes}
                      gridRefs={gridRefs}
                      isDraggable={isMyInventory || isViewerDM}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Tray (Used by everyone) */}
          <div className="inventory-grid__floor">
            {/* 2. CHANGE TRAY LABEL: Hide 'Floor/Ground' for loot pile */}
            {!isLootPile && !isPlayerDM && (
              <h4 className="inventory-grid__floor-title">Floor / Ground</h4>
            )}

            <div className={`inventory-grid__tray${isLootPile ? ' inventory-grid__tray--loot' : ''}`}>
              <ItemTray
                items={inventoryData.trayItems || []}
                containerId="tray"
                onContextMenu={onContextMenu}
                playerId={playerId}
                isViewerDM={isViewerDM}
                weightUnit={itemWeightUnit}
                currencyConfig={campaign?.currencyConfig}
                getItemQuickBuyProps={getItemQuickBuyProps}
                emptyMessage={isLootPile ? "Empty" : isPlayerDM ? "No managed items." : "There is nothing on the ground."}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}