import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AdjustmentsHorizontalIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { doc, updateDoc, writeBatch, setDoc, runTransaction, arrayUnion, collection, addDoc } from "firebase/firestore";
import { db } from '../../firebase';
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, pointerWithin } from '@dnd-kit/core';
import PlayerInventory from './PlayerInventory';
import LootPileSection from './LootPileSection';
import MerchantSection from './MerchantSection';
import InventoryActions from './InventoryActions';
import { InventoryItemVisual } from './InventoryItem';
import { arrangeContainerPositions, findFirstAvailableSlot, getContainerDropPosition, getGridKey, onOtherItem, outOfBounds } from '../../utils/gridUtils';
import AddItem from '../items/AddItem';
import ContextMenu from '../ui/ContextMenu';
import ActionModal from '../ui/ActionModal';
import SplitStack from './SplitStack';
import ItemNoteModal from '../notes/ItemNoteModal';
import Spinner from '../ui/Spinner';
import InventorySettings from './InventorySettings';
import AddFromCompendium from '../compendium/AddFromCompendium';
import { useCampaignStore } from '../../stores/useCampaignStore';
import CampaignSettings from '../campaign/CampaignSettings';
import { deductCurrency, normalizeCurrencyConfig, formatCpToCost, resolveItemUnitCost } from '../../utils/currencyUtils';
import { buildExportFilename, buildInventoryExport, downloadJsonFile } from '../../utils/exportUtils';
import { buildCompendiumItem } from '../../utils/itemUtils';
import { canOpenCharacterSettings, clonePlayerInventories, createCampaignBatchUpdater, getTrayHolder, placeItemsIntoInventory } from '../../utils/inventoryActions';
import { resolveViewerWeightUnit } from '../../utils/weightUtils';
import { useMerchantQuickBuy } from '../../hooks/useMerchantQuickBuy';
import './InventoryGrid.css';

export default function InventoryGrid({ campaignId, user, userProfile, onLeaveCampaign }) {

  const {
    inventories,
    campaignData: campaign,
    isLoading: inventoriesLoading,
    setInventoriesOptimistic,
    fetchCampaign,
    clearCampaign,
    createLootPile,
    toggleLootPileVisibility,
    createMerchant,
    deleteMerchant,
  } = useCampaignStore();

  const isLoading = inventoriesLoading;

  const isDM = campaign?.dmId === user?.uid;
  const lootEnabled = campaign?.layout?.lootEnabled !== false;
  const viewerWeightUnit = useMemo(
    () => resolveViewerWeightUnit({ user, inventories, campaign }),
    [user, inventories, campaign]
  );

  const [showAddItem, setShowAddItem] = useState(false);
  const [contextMenu, setContextMenu] = useState({ visible: false, position: null, item: null, playerId: null, actions: [] });
  const [itemToEdit, setItemToEdit] = useState(null);
  const [notingItem, setNotingItem] = useState(null);
  const [splittingItem, setSplittingItem] = useState(null);
  const [activeItem, setActiveItem] = useState(null);
  const [activeContainer, setActiveContainer] = useState(null);
  const [editingSettings, setEditingSettings] = useState(null);
  const [cellSizes, setCellSizes] = useState({});
  const [showCompendium, setShowCompendium] = useState(false);
  const [showEquipped, setShowEquipped] = useState({});
  const [showCampaignSettings, setShowCampaignSettings] = useState(false);
  const [isLootExpanded, setIsLootExpanded] = useState(true);
  const [restoringDMInventory, setRestoringDMInventory] = useState(false);
  const [arrangingInventory, setArrangingInventory] = useState(null);
  const [showCreateMerchantModal, setShowCreateMerchantModal] = useState(false);
  const [merchantToDelete, setMerchantToDelete] = useState(null);

  const gridRefs = useRef({});
  const containerOverlayRef = useRef(null);
  const arrangingRef = useRef(false);
  const containerDimensionsRef = useRef({});
  const lastStoreInventoriesRef = useRef(inventories);
  const liveInventoriesRef = useRef(inventories);
  const ignoredHoldDragIdRef = useRef(null);
  if (inventories !== lastStoreInventoriesRef.current) {
    lastStoreInventoriesRef.current = inventories;
    liveInventoriesRef.current = inventories;
  }

  const applyOptimisticInventories = (nextInventories) => {
    liveInventoriesRef.current = nextInventories;
    setInventoriesOptimistic(nextInventories);
  };

  useEffect(() => {
    fetchCampaign(campaignId);
    return () => {
      clearCampaign();
    };
  }, [campaignId, fetchCampaign, clearCampaign]);

  // Group inventories by type
  const { lootPileData, merchantData, playerInventories } = useMemo(() => {
    const all = inventories || {};
    const loot = all['public-loot'];

    const merchants = Object.values(all)
      .filter(inv => inv.isMerchant)
      .sort((a, b) => a.characterName.localeCompare(b.characterName));

    const players = Object.fromEntries(
      Object.entries(all).filter(([id, inv]) => id !== 'public-loot' && !inv.isMerchant)
    );

    return { lootPileData: loot, merchantData: merchants, playerInventories: players };
  }, [inventories]);

  const orderedAndVisibleInventories = useMemo(() => {
    if (!user || Object.keys(playerInventories).length === 0) return [];

    // If I'm a player, only show ME
    if (!isDM) {
      const myInventory = playerInventories[user.uid];
      return myInventory ? [[user.uid, myInventory]] : [];
    }

    // If no custom layout exists, show all players unsorted
    if (!campaign?.layout) {
      return Object.entries(playerInventories);
    }

    const { order = [], visible = {} } = campaign.layout;

    // Map the saved order to the actual player data
    const ordered = order
      .map(playerId => ([playerId, playerInventories[playerId]]))
      .filter(entry => entry[1]); // Remove empty entries (e.g. if a player left or if it was the loot pile ID)

    const unlisted = Object.entries(playerInventories)
      .filter(([playerId]) => !order.includes(playerId));

    return [...ordered, ...unlisted].filter(([playerId]) => visible[playerId] ?? true);

  }, [campaign, playerInventories, user, isDM]);

  const containerDimensions = useMemo(() => {
    const dims = {};
    orderedAndVisibleInventories.forEach(([playerId, inv]) => {
      Object.values(inv.containers || {}).forEach((container) => {
        dims[getGridKey(playerId, container.id)] = {
          gridWidth: container.gridWidth,
          gridHeight: container.gridHeight,
        };
      });
    });
    return dims;
  }, [orderedAndVisibleInventories]);

  containerDimensionsRef.current = containerDimensions;

  const containerStructureSignature = useMemo(() => {
    return Object.entries(containerDimensions)
      .map(([key, { gridWidth, gridHeight }]) => `${key}:${gridWidth}x${gridHeight}`)
      .sort()
      .join(',');
  }, [containerDimensions]);

  const toggleEquipped = (playerId) => {
    setShowEquipped(prev => ({ ...prev, [playerId]: !(prev[playerId] ?? false) }));
  };

  const handleArrangeContainers = async (playerId, containers) => {
    if (arrangingRef.current || (!isDM && user.uid !== playerId) || containers.length === 0) return;
    const canvas = document.getElementById(`canvas-${playerId}`);
    if (!canvas) return;
    const dimensions = containers.map(container => {
      const card = document.getElementById(`container-card-${playerId}-${container.id}`);
      return { id: container.id, width: card?.offsetWidth, height: card?.offsetHeight };
    });
    if (dimensions.some(container => !container.width || !container.height)) {
      toast.error('Bags are not ready to arrange.');
      return;
    }
    const positions = arrangeContainerPositions(dimensions, canvas.parentElement.clientWidth);
    const batch = writeBatch(db);
    positions.forEach(({ id, x, y }) => {
      batch.update(doc(db, 'campaigns', campaignId, 'inventories', playerId, 'containers', id), { x, y });
    });
    arrangingRef.current = true;
    setArrangingInventory(playerId);
    try {
      await batch.commit();
      const current = useCampaignStore.getState();
      const inventory = current.inventories[playerId];
      if (current.campaignData?.id !== campaignId || !inventory) return;
      const nextContainers = { ...inventory.containers };
      positions.forEach(({ id, x, y }) => {
        if (nextContainers[id]) nextContainers[id] = { ...nextContainers[id], x, y };
      });
      setInventoriesOptimistic({ ...current.inventories, [playerId]: { ...inventory, containers: nextContainers } });
      return true;
    } catch (error) {
      toast.error('Failed to arrange bags. Please try again.');
    } finally {
      arrangingRef.current = false;
      setArrangingInventory(null);
    }
  };

  const handleUpdateLootName = async (newName) => {
    if (!campaignId || !newName.trim()) return;
    try {
      const lootRef = doc(db, 'campaigns', campaignId, 'inventories', 'public-loot');
      await updateDoc(lootRef, { characterName: newName });
    } catch (error) {
      toast.error("Failed to rename loot pile");
    }
  };

  useEffect(() => {
    const observers = [];

    /**
     * Measures the dimensions of each inventory grid element whenever the visible
     * container structure changes. The calculated cell size is used to render
     * the drag overlay for items at the correct dimensions.
     */
    Object.entries(gridRefs.current).forEach(([gridKey, gridElement]) => {
      if (gridElement) {
        const measure = () => {
          const dims = containerDimensionsRef.current[gridKey];
          if (dims && dims.gridWidth > 0 && dims.gridHeight > 0) {
            const width = gridElement.offsetWidth / dims.gridWidth;
            const height = gridElement.offsetHeight / dims.gridHeight;
            setCellSizes(prev => {
              if (prev[gridKey]?.width === width && prev[gridKey]?.height === height) {
                return prev;
              }
              return {
                ...prev,
                [gridKey]: { width, height },
              };
            });
          }
        };

        const resizeObserver = new ResizeObserver(measure);
        resizeObserver.observe(gridElement);
        measure();
        observers.push(resizeObserver);
      }
    });

    return () => {
      observers.forEach((observer) => observer.disconnect());
    };
  }, [containerStructureSignature]);

  useEffect(() => {
    if (!isLoading && lootEnabled && inventories && !inventories['public-loot'] && isDM) {
      createLootPile(campaignId);
    }
  }, [inventories, isLoading, lootEnabled, isDM, campaignId, createLootPile]);

  useEffect(() => {
    if (!editingSettings || editingSettings.isDMInventory) return;
    const liveInventory = inventories?.[editingSettings.playerId];
    if (
      liveInventory &&
      !canOpenCharacterSettings({
        user,
        playerId: editingSettings.playerId,
        inventoryData: liveInventory,
        campaign,
      })
    ) {
      setEditingSettings(null);
      toast.error('You no longer have permission to edit this character.');
    }
  }, [editingSettings, inventories, user, campaign]);

  const handleContextMenu = (event, item, playerId, source, containerId) => {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('reinventory:close-tooltip'));

    // Prevent the "ghost click" on mobile touch long-presses without leaking desktop listeners
    if (event.touches && event.currentTarget) {
      const target = event.currentTarget;
      const preventGhostClick = (e) => {
        e.preventDefault();
      };
      target.addEventListener('touchend', preventGhostClick, { once: true });
    }

    // --- CONTEXT CHECKS ---
    const targetInventory = inventories[playerId];
    const isDM = campaign?.dmId === user?.uid;
    const isPlayerDM = campaign?.dmId === playerId;
    const isLootPile = playerId === 'public-loot';
    const isMerchant = targetInventory?.isMerchant || false; // <--- Check for Merchant

    // Permission Logic: 
    // You can edit if: (It's your own inventory AND not restricted) OR (You are the DM)
    // Note: Players are never the owner of a merchant or loot pile, so this naturally blocks them.
    const canEdit = (user.uid === playerId && !isLootPile && !isMerchant) || isDM;

    const availableActions = [];

    // --- ACTIONS ---

    // 1. Equip / Unequip
    // Block this for DM's inventory, Loot Piles, AND Merchants
    if (!isPlayerDM && !isLootPile && !isMerchant) {
      if (source === 'equipped') {
        availableActions.push({
          label: 'Unequip',
          onClick: () => handleUnequipItem(item, playerId),
        });
      } else {
        availableActions.push({
          label: 'Equip',
          onClick: () => handleEquipItem(item, playerId, source, containerId)
        });
      }
    }

    // 2. Reveal Magic (DM Only)
    if (isDM && item.magicProperties && !item.magicPropertiesVisible) {
      availableActions.push({
        label: 'Reveal Magic Properties',
        onClick: () => handleRevealMagicProperties(item, playerId, source, containerId),
      });
    }

    // 3. Rotate (Grid Items Only)
    if (source === 'grid') {
      availableActions.push({
        label: 'Rotate',
        onClick: () => handleRotateItem(item, playerId, containerId)
      });
    }

    // 4. Send To... (DM Only)
    if (isDM) {
      const allPlayerIds = campaign?.players || [];
      const otherPlayers = allPlayerIds.filter(id => id !== playerId);

      if (otherPlayers.length > 0) {
        availableActions.push({
          label: 'Send to...',
          submenu: otherPlayers.map(targetId => ({
            // Show Character Name -> Profile Name -> ID
            label: inventories[targetId]?.characterName || targetId,
            onClick: () => handleSendItem(item, source, playerId, targetId, containerId, isPlayerDM),
          })),
        });
      }
    }

    // 5. Split Stack (Requires Edit Permission)
    if (canEdit && item.stackable && item.quantity > 1) {
      availableActions.push({
        label: 'Split Stack',
        onClick: () => handleStartSplit(item, playerId, containerId, source)
      });
    }

    // 6. Administrative Actions (Requires Edit Permission)
    if (canEdit) {
      // DM gets full access. Players get access only to their own stuff.
      // We added a redundant check here just to be safe with the layout.
      if (isDM || user.uid === playerId) {
        const hasVisibleNote = Boolean(
          (item.note && String(item.note).trim()) ||
          (isDM && item.dmNote && String(item.dmNote).trim())
        );
        availableActions.push({
          label: hasVisibleNote ? 'Edit Note' : 'Add Note',
          onClick: () => setNotingItem({ item, playerId, source, containerId }),
        });
        availableActions.push({
          label: 'Edit Item',
          onClick: () => handleStartEdit(item, playerId, containerId),
        });
        availableActions.push({
          label: 'Save to Compendium',
          onClick: () => handleSaveItemToCompendium(item),
        });
        availableActions.push({
          label: 'Duplicate Item',
          onClick: () => handleDuplicateItem(item, playerId),
        });
        availableActions.push({
          label: 'Delete Item',
          onClick: () => handleDeleteItem(item, playerId, source, containerId),
        });
      }
    }

    // --- RENDER ---
    if (availableActions.length === 0) {
      setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const position = {
      x: event.touches ? event.touches[0].clientX : event.clientX,
      y: event.touches ? event.touches[0].clientY : event.clientY,
    };

    setContextMenu({
      visible: true,
      position: position,
      actions: availableActions,
    });
  };

  const handleEquipItem = async (item, playerId, source, containerId) => {
    if (!item || !playerId || !source) return;

    const originalInventories = inventories;
    const newInventories = clonePlayerInventories(originalInventories, playerId);
    const playerInv = newInventories[playerId];
    if (!playerInv) return;

    let itemRemoved = false;
    if (source === 'grid') {
      const container = playerInv.containers?.[containerId];
      if (container?.gridItems) {
        const itemIndex = container.gridItems.findIndex(i => i.id === item.id);
        if (itemIndex > -1) {
          container.gridItems.splice(itemIndex, 1);
          itemRemoved = true;
        }
      }
    } else {
      if (playerInv.trayItems) {
        const itemIndex = playerInv.trayItems.findIndex(i => i.id === item.id);
        if (itemIndex > -1) {
          playerInv.trayItems.splice(itemIndex, 1);
          itemRemoved = true;
        }
      }
    }

    if (!itemRemoved) {
      toast.error("Item to equip not found.");
      return;
    }

    const { x, y, ...equippedItem } = item;
    if (!playerInv.equippedItems) playerInv.equippedItems = [];
    playerInv.equippedItems.push(equippedItem);

    setInventoriesOptimistic(newInventories);

    const batch = writeBatch(db);
    const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
    if (source === 'grid') {
      const containerRef = doc(playerInvRef, "containers", containerId);
      batch.update(containerRef, { gridItems: playerInv.containers[containerId].gridItems });
    } else {
      batch.update(playerInvRef, { trayItems: playerInv.trayItems });
    }
    batch.update(playerInvRef, { equippedItems: playerInv.equippedItems });

    try {
      await batch.commit();
      toast.success(`${item.name} equipped.`);
    } catch (error) {
      toast.error("Failed to equip item. Reverting changes.");
      console.error("Firestore batch write failed:", error);
      setInventoriesOptimistic(originalInventories);
    }
  };

  const createBatchUpdater = () => createCampaignBatchUpdater(db, campaignId);

  const handleMerchantQuickBuyCommit = async (merchantId, itemId, requestedQty) => {
    if (!user?.uid || isDM || !merchantId || !itemId || requestedQty <= 0) return;

    const currentInventories = liveInventoriesRef.current || {};
    const sourceMerchant = currentInventories[merchantId];
    const buyerInventory = currentInventories[user.uid];
    if (!sourceMerchant?.isMerchant || !buyerInventory) return;

    const sourceItem = (sourceMerchant.trayItems || []).find((entry) => entry.id === itemId);
    if (!sourceItem) return;

    const availableStock = Math.max(1, Number(sourceItem.quantity) || 1);
    const buyQty = Math.min(requestedQty, availableStock);
    if (buyQty <= 0) return;

    const currencyConfig = normalizeCurrencyConfig(campaign?.currencyConfig);
    const costResolution = resolveItemUnitCost(sourceItem.cost, currencyConfig);
    if (costResolution.status === 'unrecognized') {
      toast.error(`Cannot buy ${sourceItem.name}: unrecognized price "${sourceItem.cost}".`);
      return;
    }

    const chargedCp = costResolution.unitCostCp * buyQty;
    const formattedCost = chargedCp > 0 ? formatCpToCost(chargedCp, currencyConfig) : '';

    let newWallet = null;
    if (chargedCp > 0) {
      const playerWallet = buyerInventory.currency || { gp: 0, sp: 0, cp: 0 };
      newWallet = deductCurrency(playerWallet, chargedCp, currencyConfig);
      if (!newWallet) {
        toast.error(`You cannot afford this item! Cost: ${formattedCost}`);
        return;
      }
    }

    const newInventories = clonePlayerInventories(currentInventories, merchantId, user.uid);
    const merchantInv = newInventories[merchantId];
    const playerInv = newInventories[user.uid];

    const remainingStock = availableStock - buyQty;
    if (remainingStock <= 0) {
      merchantInv.trayItems = (merchantInv.trayItems || []).filter((entry) => entry.id !== itemId);
    } else {
      merchantInv.trayItems = (merchantInv.trayItems || []).map((entry) =>
        entry.id === itemId ? { ...entry, quantity: remainingStock } : entry
      );
    }

    const { mutatedContainerIds, trayMutated } = placeItemsIntoInventory(playerInv, sourceItem, buyQty);

    const updater = createBatchUpdater();
    updater.addInventoryUpdate(merchantId, { trayItems: merchantInv.trayItems });

    const playerTopLevelFields = {};
    if (newWallet) {
      playerInv.currency = newWallet;
      playerTopLevelFields.currency = newWallet;
    }
    if (trayMutated) {
      playerTopLevelFields.trayItems = playerInv.trayItems;
    }
    if (Object.keys(playerTopLevelFields).length > 0) {
      updater.addInventoryUpdate(user.uid, playerTopLevelFields);
    }
    mutatedContainerIds.forEach((containerId) => {
      updater.addContainerUpdate(user.uid, containerId, {
        gridItems: playerInv.containers[containerId].gridItems,
      });
    });

    applyOptimisticInventories(newInventories);

    try {
      await updater.commit();
      const qtyLabel = buyQty > 1 ? `${buyQty} ${sourceItem.name}` : sourceItem.name;
      toast.success(formattedCost ? `Bought ${qtyLabel} for ${formattedCost}.` : `Took ${qtyLabel}.`);
    } catch (error) {
      toast.error('Failed to purchase item. Reverting changes.');
      console.error('Firestore batch write failed:', error);
      applyOptimisticInventories(currentInventories);
    }
  };

  const {
    isHoldBuyingRef,
    notifyDragStarted,
    getMerchantItemBuyProps,
  } = useMerchantQuickBuy({
    getLiveInventories: () => liveInventoriesRef.current,
    campaign,
    user,
    isDM,
    onCommitPurchase: handleMerchantQuickBuyCommit,
  });

  const handleUnequipItem = async (item, playerId) => {
    if (!item || !playerId) return;

    const originalInventories = inventories;
    const newInventories = clonePlayerInventories(originalInventories, playerId);
    const playerInv = newInventories[playerId];
    if (!playerInv) return;

    const itemIndex = playerInv.equippedItems?.findIndex(i => i.id === item.id);
    if (itemIndex === -1 || !playerInv.equippedItems) {
      toast.error("Item to unequip not found.");
      return;
    }
    playerInv.equippedItems.splice(itemIndex, 1);

    let placedContainerId = null;
    const { x, y, ...itemToPlace } = item;
    if (playerInv.containers) {
      for (const container of Object.values(playerInv.containers)) {
        if (!container.gridItems) container.gridItems = [];
        const availableSlot = findFirstAvailableSlot(container.gridItems, itemToPlace, container.gridWidth, container.gridHeight);
        if (availableSlot) {
          container.gridItems.push({ ...itemToPlace, ...availableSlot });
          placedContainerId = container.id;
          break;
        }
      }
    }

    if (!placedContainerId) {
      if (!playerInv.trayItems) playerInv.trayItems = [];
      playerInv.trayItems.push(itemToPlace);
    }

    setInventoriesOptimistic(newInventories);

    const updater = createBatchUpdater();
    if (placedContainerId) {
      updater.addInventoryUpdate(playerId, { equippedItems: playerInv.equippedItems });
      updater.addContainerUpdate(playerId, placedContainerId, {
        gridItems: playerInv.containers[placedContainerId].gridItems,
      });
    } else {
      updater.addInventoryUpdate(playerId, {
        equippedItems: playerInv.equippedItems,
        trayItems: playerInv.trayItems,
      });
    }

    try {
      await updater.commit();
      toast.success(`${item.name} unequipped.`);
    } catch (error) {
      toast.error("Failed to unequip item. Reverting changes.");
      console.error("Firestore batch write failed:", error);
      setInventoriesOptimistic(originalInventories);
    }
  };

  /**
   * Sets the state to show the 'Split Stack' modal for a given item.
   * @param {object} item - The stackable item to be split.
   * @param {string} playerId - The ID of the item's owner.
   * @param {string} containerId - The ID of the container holding the item.
   * @param {('grid'|'tray'|'equipped')} [source] - The location of the item.
   */
  const handleStartSplit = (item, playerId, containerId, source) => {
    setSplittingItem({ item, playerId, containerId, source });
  };

  /**
   * Reveals the hidden magic properties of an item to the player by setting
   * its `magicPropertiesVisible` flag to true in Firestore.
   * @param {object} item - The item to update.
   * @param {string} playerId - The ID of the item's owner.
   * @param {('grid'|'tray'|'equipped')} source - The location of the item.
   * @param {string} containerId - The ID of the container holding the item.
   */
  const handleRevealMagicProperties = async (item, playerId, source, containerId) => {
    if (!item || !playerId || !source) return;

    const updatedItem = { ...item, magicPropertiesVisible: true };

    try {
      if (source === 'equipped') {
        const playerInv = inventories[playerId];
        if (!playerInv?.equippedItems) return;
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        const updatedEquippedItems = playerInv.equippedItems.map(i => i.id === item.id ? updatedItem : i);
        await updateDoc(playerInvRef, { equippedItems: updatedEquippedItems });
      } else if (containerId && containerId !== 'tray' && containerId !== 'equipped') {
        const containerDocRef = doc(db, "campaigns", campaignId, "inventories", playerId, "containers", containerId);
        const currentContainer = inventories[playerId]?.containers?.[containerId];
        if (!currentContainer) return;

        const updatePayload = source === 'grid'
          ? { gridItems: (currentContainer.gridItems || []).map(i => i.id === item.id ? updatedItem : i) }
          : { trayItems: (currentContainer.trayItems || []).map(i => i.id === item.id ? updatedItem : i) };
        await updateDoc(containerDocRef, updatePayload);
      } else if (source === 'tray') {
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        const playerInv = inventories[playerId];
        if (!playerInv?.trayItems) return;

        const updatedTrayItems = playerInv.trayItems.map(i => i.id === item.id ? updatedItem : i);
        await updateDoc(playerInvRef, { trayItems: updatedTrayItems });
      } else {
        return;
      }
      toast.success(`Revealed properties for ${item.name}.`);
    } catch (error) {
      console.error("Failed to reveal magic properties:", error);
      toast.error("Failed to reveal magic properties.");
    }
  };

  const handleSaveItemNote = async ({ note, dmNote }) => {
    if (!notingItem || !campaignId) return false;
    const { item, playerId, source, containerId } = notingItem;
    const applyPatch = (target) => ({
      ...target,
      note,
      ...(isDM && dmNote !== undefined ? { dmNote } : {}),
    });

    try {
      if (source === 'equipped') {
        const playerInv = inventories[playerId];
        if (!playerInv?.equippedItems) return false;
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        await updateDoc(playerInvRef, {
          equippedItems: playerInv.equippedItems.map((i) => (i.id === item.id ? applyPatch(i) : i)),
        });
      } else if (containerId && containerId !== 'tray' && containerId !== 'equipped') {
        const containerDocRef = doc(db, "campaigns", campaignId, "inventories", playerId, "containers", containerId);
        const currentContainer = inventories[playerId]?.containers?.[containerId];
        if (!currentContainer) return false;
        const updatePayload = source === 'grid'
          ? { gridItems: (currentContainer.gridItems || []).map((i) => (i.id === item.id ? applyPatch(i) : i)) }
          : { trayItems: (currentContainer.trayItems || []).map((i) => (i.id === item.id ? applyPatch(i) : i)) };
        await updateDoc(containerDocRef, updatePayload);
      } else if (source === 'tray') {
        const playerInv = inventories[playerId];
        if (!playerInv?.trayItems) return false;
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        await updateDoc(playerInvRef, {
          trayItems: playerInv.trayItems.map((i) => (i.id === item.id ? applyPatch(i) : i)),
        });
      } else {
        return false;
      }
      toast.success(note || (isDM && dmNote) ? `Note saved on ${item.name}.` : `Note cleared from ${item.name}.`);
      return true;
    } catch (error) {
      console.error("Failed to save item note:", error);
      toast.error("Could not save note.");
      return false;
    }
  };

  const handleUpdateInventoryNotes = async (playerId, nextNotes) => {
    if (!campaignId || !playerId) return;
    try {
      const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
      await updateDoc(playerInvRef, { notes: nextNotes });
    } catch (error) {
      console.error("Failed to update notes:", error);
      toast.error("Could not save note.");
      throw error;
    }
  };

  /**
   * Deletes an item from an inventory.
   * @param {object} item - The item to delete.
   * @param {string} playerId - The ID of the item's owner.
   * @param {('grid'|'tray'|'equipped')} source - The location of the item.
   * @param {string} containerId - The ID of the container holding the item.
   */
  const handleDeleteItem = async (item, playerId, source, containerId) => {
    if (!item || !playerId || !source) return;

    try {
      if (source === 'equipped') {
        const playerInv = inventories[playerId];
        if (!playerInv?.equippedItems) return;
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        const updatedEquippedItems = playerInv.equippedItems.filter(i => i.id !== item.id);
        await updateDoc(playerInvRef, { equippedItems: updatedEquippedItems });
      } else if (containerId && containerId !== 'tray' && containerId !== 'equipped') {
        const containerDocRef = doc(db, "campaigns", campaignId, "inventories", playerId, "containers", containerId);
        const currentContainer = inventories[playerId]?.containers?.[containerId];
        if (!currentContainer) return;

        const updatePayload = source === 'grid'
          ? { gridItems: (currentContainer.gridItems || []).filter(i => i.id !== item.id) }
          : { trayItems: (currentContainer.trayItems || []).filter(i => i.id !== item.id) };
        await updateDoc(containerDocRef, updatePayload);
      } else if (source === 'tray') {
        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", playerId);
        const playerInv = inventories[playerId];
        if (!playerInv?.trayItems) return;

        const updatedTrayItems = playerInv.trayItems.filter(i => i.id !== item.id);
        await updateDoc(playerInvRef, { trayItems: updatedTrayItems });
      } else {
        return;
      }
      toast.success(`Deleted ${item.name}.`);
    } catch (error) {
      console.error("Failed to delete item:", error);
      toast.error("Failed to delete item.");
    }
  };

  /**
   * Sets the state to show the 'Add Item' modal in edit mode for a specific item.
   * @param {object} item - The item to be edited.
   * @param {string} playerId - The ID of the item's owner.
   * @param {string} containerId - The ID of the container holding the item.
   */
  const handleStartEdit = (item, playerId, containerId) => {
    if (!item) return;
    setItemToEdit({ item, playerId, containerId });
    setShowAddItem(true);
  };

  /**
   * Saves a sanitized template copy of an item into the signed-in user's Custom Compendium.
   * @param {object} itemToSave - The item object to save as a custom compendium entry.
   * @returns {Promise<boolean>} True if saved successfully, false otherwise.
   */
  const handleSaveItemToCompendium = async (itemToSave) => {
    if (!user?.uid || !itemToSave) {
      toast.error("Sign in to save custom items.");
      return false;
    }
    const payload = buildCompendiumItem(itemToSave, { isDM });
    if (!payload?.name) {
      toast.error("Cannot save an unnamed item to your compendium.");
      return false;
    }
    try {
      await addDoc(collection(db, "compendiums", user.uid, "masterItems"), payload);
      toast.success(`Saved ${payload.name} to your custom items.`);
      return true;
    } catch (error) {
      console.error("Failed to save item to custom compendium:", error);
      toast.error(`Could not save ${payload.name} to your custom items.`);
      return false;
    }
  };

  /**
   * Handles both creating a new item and updating an existing one.
   * It determines the target player and location (grid or tray) and performs
   * the necessary Firestore operations, including collision detection for edits.
   * @param {object} itemData - The data for the new or updated item.
   * @param {string} [targetPlayerId] - The ID of the player to receive the item (used when adding from compendium).
   */
  const handleAddItem = async (itemData, targetPlayerId) => {
    let finalPlayerId;

    if (itemToEdit) {
      finalPlayerId = itemToEdit.playerId;
    } else if (targetPlayerId && isDM) {
      finalPlayerId = targetPlayerId;
    } else {
      finalPlayerId = user.uid;
    }

    if (!campaignId || !finalPlayerId) {
      toast.error("Could not determine the target player.");
      return false;
    }

    const playerInventory = inventories[finalPlayerId];
    if (!playerInventory) {
      toast.error("Target inventory not found.");
      return false;
    }

    const isTargetDM = campaign?.dmId === finalPlayerId;

    // --- 1. EDIT EXISTING ITEM ---
    if (itemToEdit) {
      const { item: originalItem, containerId } = itemToEdit;

      // CASE A: Item is EQUIPPED
      if (containerId === 'equipped') {
        const { x, y, ...itemForEquip } = { ...originalItem, ...itemData };
        const updatedEquippedItems = (playerInventory.equippedItems || []).map(i => i.id === originalItem.id ? itemForEquip : i);

        const playerInvRef = doc(db, "campaigns", campaignId, "inventories", finalPlayerId);
        await updateDoc(playerInvRef, { equippedItems: updatedEquippedItems });
        toast.success(`Updated ${itemData.name}.`);
      }

      // CASE B: Item is in a GRID (Standard Player Container)
      else if (containerId && containerId !== 'tray' && !isTargetDM) {

        // SAFEGUARD: Check if container exists
        const container = playerInventory.containers?.[containerId];
        if (!container) {
          console.error("Critical Error: Container not found during edit.", { containerId, finalPlayerId });
          toast.error("Error: Container not found. Try refreshing.");
          return false;
        }

        const otherItems = (container.gridItems || []).filter(i => i.id !== originalItem.id);
        const updatedItem = { ...originalItem, ...itemData };

        const canStayInPlace = !outOfBounds(updatedItem.x, updatedItem.y, updatedItem, container.gridWidth, container.gridHeight) &&
          !otherItems.some(other => onOtherItem(updatedItem.x, updatedItem.y, updatedItem, other));

        let finalGridItems;
        let finalTrayItems = [...(playerInventory.trayItems || [])];

        if (canStayInPlace) {
          finalGridItems = (container.gridItems || []).map(i => i.id === originalItem.id ? updatedItem : i);
          toast.success(`Updated ${itemData.name}.`);
        } else {
          const newSlot = findFirstAvailableSlot(otherItems, updatedItem, container.gridWidth, container.gridHeight);
          if (newSlot) {
            finalGridItems = [...otherItems, { ...updatedItem, ...newSlot }];
            toast.success(`Updated ${itemData.name} and moved.`);
          } else {
            const { x, y, ...trayItem } = updatedItem;
            finalGridItems = otherItems;
            finalTrayItems.push(trayItem);
            toast.error(`Moved ${itemData.name} to tray.`);
          }
        }

        const batch = writeBatch(db);
        const playerInvRef = doc(db, 'campaigns', campaignId, 'inventories', finalPlayerId);
        const containerRef = doc(playerInvRef, 'containers', containerId);
        batch.update(containerRef, { gridItems: finalGridItems });
        batch.update(playerInvRef, { trayItems: finalTrayItems });
        await batch.commit();

      }

      // CASE C: Item is in a TRAY (Main tray or DM Container)
      else {
        const isSpecificContainer = containerId && containerId !== 'tray';

        if (isTargetDM && isSpecificContainer) {
          // Update item inside a specific DM container
          const container = playerInventory.containers?.[containerId];
          if (!container) {
            toast.error("DM Container not found.");
            return false;
          }
          const updatedTrayItems = (container.trayItems || []).map(i => i.id === originalItem.id ? { ...i, ...itemData } : i);
          const containerDocRef = doc(db, "campaigns", campaignId, "inventories", finalPlayerId, "containers", containerId);
          await updateDoc(containerDocRef, { trayItems: updatedTrayItems });
        } else {
          // Update item in the Main Tray
          const updatedTrayItems = (playerInventory.trayItems || []).map(i => i.id === originalItem.id ? { ...i, ...itemData } : i);
          const playerInvRef = doc(db, "campaigns", campaignId, "inventories", finalPlayerId);
          await updateDoc(playerInvRef, { trayItems: updatedTrayItems });
        }
        toast.success(`Updated ${itemData.name}.`);
      }
    }
    // --- 2. CREATE NEW ITEM ---
    else {
      const originalInventories = inventories;
      const newInventories = clonePlayerInventories(inventories, finalPlayerId);
      const targetInv = newInventories[finalPlayerId];

      // Unified Logic: Always add to the main 'trayItems'
      if (!targetInv.trayItems) targetInv.trayItems = [];
      targetInv.trayItems.push(itemData);

      const inventoryDocRef = doc(db, "campaigns", campaignId, "inventories", finalPlayerId);
      const firestorePromise = setDoc(inventoryDocRef, { trayItems: targetInv.trayItems }, { merge: true });

      setInventoriesOptimistic(newInventories);

      try {
        await firestorePromise;
        const targetName = playerInventory?.characterName || finalPlayerId;
        toast.success(`Added ${itemData.name} to ${targetName}.`);
      } catch (error) {
        toast.error("Failed to add item. Reverting changes.");
        console.error("Firestore write failed:", error);
        setInventoriesOptimistic(originalInventories);
        return false;
      }
    }

    setItemToEdit(null);
    return true;
  };

  /**
   * Splits a stack of items into two. The new stack is placed in the first available
   * grid slot or, if none is available (or when splitting from tray/equipped), in the
   * inventory's visible Floor/Ground tray.
   * @param {number} splitAmount - The quantity for the new stack.
   */
  const handleSplitStack = async (splitAmount) => {
    if (!splittingItem) return;

    const { item: originalItem, playerId, containerId, source } = splittingItem;
    const amount = parseInt(splitAmount, 10);

    if (isNaN(amount) || amount <= 0 || amount >= originalItem.quantity) return;

    const playerInv = inventories[playerId];
    if (!playerInv) return;

    const updatedOriginalItem = { ...originalItem, quantity: originalItem.quantity - amount };
    const { x, y, ...baseNewItem } = originalItem;
    const newItem = { ...baseNewItem, id: crypto.randomUUID(), quantity: amount };

    try {
      const updater = createBatchUpdater();
      const isEquipped = source === 'equipped' || containerId === 'equipped';
      const isContainerSplit = !isEquipped && containerId && containerId !== 'tray' && playerInv.containers?.[containerId];

      if (isEquipped) {
        const updatedEquippedItems = (playerInv.equippedItems || []).map(i =>
          i.id === originalItem.id ? updatedOriginalItem : i
        );
        const updatedTrayItems = [...(playerInv.trayItems || []), newItem];
        updater.addInventoryUpdate(playerId, {
          equippedItems: updatedEquippedItems,
          trayItems: updatedTrayItems,
        });
        await updater.commit();
      } else if (isContainerSplit) {
        const container = playerInv.containers[containerId];
        const containerGridItems = container.gridItems || [];
        const originalItemInGrid = containerGridItems.some(i => i.id === originalItem.id);
        const itemsForCollisionCheck = originalItemInGrid
          ? containerGridItems.map(i => i.id === originalItem.id ? updatedOriginalItem : i)
          : [...containerGridItems];

        const availableSlot = findFirstAvailableSlot(itemsForCollisionCheck, newItem, container.gridWidth, container.gridHeight);

        if (availableSlot) {
          const finalGridItems = [...itemsForCollisionCheck, { ...newItem, ...availableSlot }];
          const containerUpdate = { gridItems: finalGridItems };
          if (!originalItemInGrid && Array.isArray(container.trayItems)) {
            containerUpdate.trayItems = container.trayItems.map(i =>
              i.id === originalItem.id ? updatedOriginalItem : i
            );
          }
          updater.addContainerUpdate(playerId, containerId, containerUpdate);
          await updater.commit();
        } else {
          // Grid is full — place split stack into the player's visible Floor / Ground tray
          const containerUpdate = originalItemInGrid
            ? { gridItems: itemsForCollisionCheck }
            : { trayItems: (container.trayItems || []).map(i => i.id === originalItem.id ? updatedOriginalItem : i) };
          updater.addContainerUpdate(playerId, containerId, containerUpdate);
          updater.addInventoryUpdate(playerId, {
            trayItems: [...(playerInv.trayItems || []), newItem],
          });
          await updater.commit();
          toast.success(`No space in bag — moved split ${originalItem.name} to Floor / Ground.`);
        }
      } else {
        // Splitting an item in the main Floor / Ground tray (or loot/merchant tray)
        const updatedTrayItems = (playerInv.trayItems || []).map(i =>
          i.id === originalItem.id ? updatedOriginalItem : i
        );
        updatedTrayItems.push(newItem);
        updater.addInventoryUpdate(playerId, { trayItems: updatedTrayItems });
        await updater.commit();
      }

      setSplittingItem(null);
    } catch (error) {
      console.error("Failed to split stack:", error);
      toast.error("Failed to split stack.");
    }
  };

  /**
   * Handles the start of a drag-and-drop operation.
   * It captures the item being dragged and calculates its dimensions for the drag overlay.
   * @param {object} event - The drag start event from dnd-kit.
   */
  const handleDragStart = (event) => {
    window.dispatchEvent(new CustomEvent('reinventory:close-tooltip'));
    setContextMenu(prev => (prev.visible ? { ...prev, visible: false } : prev));
    const { active } = event;
    if (isHoldBuyingRef.current) {
      ignoredHoldDragIdRef.current = active.id;
      return;
    }
    ignoredHoldDragIdRef.current = null;
    notifyDragStarted(active.data.current?.item?.id);
    if (active.data.current?.type === 'container') {
      const container = active.data.current.container;
      const card = document.getElementById(`container-card-${active.data.current.playerId}-${container.id}`);
      if (card) {
        const { width, height } = card.getBoundingClientRect();
        setActiveContainer({ container, width, height });
      }
      return;
    }
    const item = active.data.current?.item;
    const source = active.data.current?.source;
    const containerId = active.data.current?.containerId;

    if (!item) return;

    let dimensions = { width: 80, height: 80 };

    const ownerId = active.data.current?.ownerId;
    const gridKey = getGridKey(ownerId, containerId);

    if (source === 'grid' && ownerId && containerId && gridRefs.current[gridKey]) {
      const gridElement = gridRefs.current[gridKey];
      const container = inventories[ownerId]?.containers?.[containerId];

      if (container) {
        const rect = gridElement.getBoundingClientRect();
        const renderedWidth = rect.width || gridElement.offsetWidth;
        const renderedHeight = rect.height || gridElement.offsetHeight;
        const cellSize = {
          width: renderedWidth / container.gridWidth,
          height: renderedHeight / container.gridHeight,
        };
        dimensions = {
          width: item.w * cellSize.width,
          height: item.h * cellSize.height,
        };
      }
    }

    setActiveItem({ item, dimensions });
  };

  /**
   * Resets the active item state when a drag operation is cancelled.
   */
  const handleDragCancel = () => {
    ignoredHoldDragIdRef.current = null;
    setActiveItem(null);
    setActiveContainer(null);
  };

  /**
   * Handles the end of a drag-and-drop operation. This is the core logic for
   * moving items, stacking items, and transferring items between players. It updates
   * the local state optimistically and then commits the changes to Firestore in a batch.
   * @param {object} event - The drag end event from dnd-kit.
   */
  const handleDragEnd = async (event) => {
    setActiveItem(null);
    const { active, over } = event;

    if (isHoldBuyingRef.current || (ignoredHoldDragIdRef.current && ignoredHoldDragIdRef.current === active?.id)) {
      ignoredHoldDragIdRef.current = null;
      return;
    }
    ignoredHoldDragIdRef.current = null;

    if (active.data.current?.type === 'container') {
      const overlayRect = containerOverlayRef.current?.getBoundingClientRect();
      setActiveContainer(null);
      const activePlayerId = active.data.current.playerId;
      const containerData = active.data.current.container;
      const playerInventory = inventories[activePlayerId];

      if (playerInventory && playerInventory.containers[containerData.id]) {
        const canvasElement = document.getElementById(`canvas-${activePlayerId}`);
        if (!canvasElement || !overlayRect) return;

        const { x: newX, y: newY } = getContainerDropPosition(canvasElement, overlayRect, { unbounded: true });

        const containerRef = doc(db, 'campaigns', campaignId, 'inventories', activePlayerId, 'containers', containerData.id);

        try {
          const newInventories = clonePlayerInventories(inventories, activePlayerId);
          newInventories[activePlayerId].containers[containerData.id].x = newX;
          newInventories[activePlayerId].containers[containerData.id].y = newY;
          setInventoriesOptimistic(newInventories);

          await updateDoc(containerRef, { x: newX, y: newY });
        } catch (err) {
          toast.error("Failed to save container position.");
          setInventoriesOptimistic(inventories);
        }
      }
      return;
    }

    if (!over) return;

    const currentInventories = liveInventoriesRef.current || inventories || {};
    const draggedItemSnapshot = active.data.current?.item;
    const startPlayerId = active.data.current?.ownerId;
    const startContainerId = active.data.current?.containerId;
    const startSource = active.data.current?.source;

    let endPlayerId, endContainerId, endDestination;
    if (over.data.current?.item) {
      endPlayerId = over.data.current.ownerId;
      endContainerId = over.data.current.containerId;
      endDestination = over.data.current.source;
    } else {
      const endIdParts = over.id.toString().split('|');
      endPlayerId = endIdParts[0];
      endContainerId = endIdParts[1];
      endDestination = endIdParts[2];
    }
    if (!draggedItemSnapshot || !startPlayerId || !endPlayerId) return;

    if (endPlayerId === 'public-loot' && !isDM) {
      toast.error("Only the DM can add items to the Loot Pile.");
      return;
    }

    if (currentInventories[endPlayerId]?.isMerchant && !isDM) {
      if (startPlayerId !== endPlayerId) {
        toast.error("Only the DM can add items to a Merchant.");
      }
      return;
    }

    const sourceInv = currentInventories[startPlayerId];
    const targetInv = currentInventories[endPlayerId];
    if (!sourceInv || !targetInv) return;

    // Resolve the live source item so stale drag-start snapshots cannot undercharge or duplicate sold stock
    let liveSourceItem = null;
    if (startSource === 'grid') {
      liveSourceItem = sourceInv.containers?.[startContainerId]?.gridItems?.find((i) => i.id === draggedItemSnapshot.id);
    } else if (startSource === 'equipped') {
      liveSourceItem = sourceInv.equippedItems?.find((i) => i.id === draggedItemSnapshot.id);
    } else {
      const holder = getTrayHolder(sourceInv, startContainerId, draggedItemSnapshot.id);
      liveSourceItem = holder?.trayItems?.find((i) => i.id === draggedItemSnapshot.id);
    }
    if (!liveSourceItem) return;
    const item = liveSourceItem;

    // Helper: validates affordability for Merchant purchases without mutating Firestore yet
    const resolveMerchantPurchase = (transferredQty) => {
      const isBuyingFromMerchant =
        sourceInv.isMerchant &&
        startPlayerId !== endPlayerId &&
        endPlayerId !== campaign?.dmId &&
        endPlayerId !== 'public-loot';
      if (!isBuyingFromMerchant) {
        return { allowed: true, newWallet: null };
      }

      const currencyConfig = normalizeCurrencyConfig(campaign?.currencyConfig);
      if (!currencyConfig.enabled) {
        return { allowed: true, newWallet: null };
      }

      const costResolution = resolveItemUnitCost(item.cost, currencyConfig);
      if (costResolution.status === 'unrecognized') {
        toast.error(`Cannot buy ${item.name}: unrecognized price "${item.cost}".`);
        return { allowed: false, newWallet: null, formattedCost: '' };
      }
      if (costResolution.unitCostCp <= 0) {
        return { allowed: true, newWallet: null, formattedCost: '' };
      }

      const purchaseQty = transferredQty !== undefined
        ? Math.max(1, Number(transferredQty) || 1)
        : Math.max(1, Number(item.quantity) || 1);
      const chargedCp = costResolution.unitCostCp * purchaseQty;
      const formattedCost = formatCpToCost(chargedCp, currencyConfig);

      const playerWallet = targetInv.currency || { gp: 0, sp: 0, cp: 0 };
      const newWallet = deductCurrency(playerWallet, chargedCp, currencyConfig);
      if (!newWallet) {
        toast.error(`You cannot afford this item! Cost: ${formattedCost}`);
        return { allowed: false, newWallet: null, formattedCost };
      }
      return { allowed: true, newWallet, formattedCost, purchaseQty };
    };

    const newInventories = clonePlayerInventories(currentInventories, startPlayerId, endPlayerId);
    const startPlayerInv = newInventories[startPlayerId];
    const endPlayerInv = newInventories[endPlayerId];

    const passiveItem = over.data.current?.item;
    if (item && passiveItem && item.id !== passiveItem.id && passiveItem.stackable && item.name === passiveItem.name && item.type === passiveItem.type) {

      const maxStack = passiveItem.maxStack || 20;
      const roomInStack = maxStack - passiveItem.quantity;
      const amountToTransfer = Math.min(item.quantity, roomInStack);

      if (amountToTransfer <= 0) {
        toast.error("Stack is already full.");
        return;
      }

      // Check merchant payment BEFORE mutating or committing so stackable items cannot be stolen
      const purchase = resolveMerchantPurchase(amountToTransfer);
      if (!purchase.allowed) return;

      const remainingQuantity = item.quantity - amountToTransfer;
      const updater = createBatchUpdater();

      if (endDestination === 'grid') {
        const destContainer = endPlayerInv.containers?.[endContainerId];
        const targetEntry = destContainer?.gridItems?.find(i => i.id === passiveItem.id);
        if (!targetEntry) return;
        targetEntry.quantity += amountToTransfer;
        updater.addContainerUpdate(endPlayerId, endContainerId, { gridItems: destContainer.gridItems });
      } else if (endDestination === 'equipped') {
        const targetEntry = endPlayerInv.equippedItems?.find(i => i.id === passiveItem.id);
        if (!targetEntry) return;
        targetEntry.quantity += amountToTransfer;
        updater.addInventoryUpdate(endPlayerId, { equippedItems: endPlayerInv.equippedItems });
      } else {
        const destHolder = getTrayHolder(endPlayerInv, endContainerId, passiveItem.id);
        const targetEntry = destHolder.trayItems?.find(i => i.id === passiveItem.id);
        if (!targetEntry) return;
        targetEntry.quantity += amountToTransfer;
        if (destHolder === endPlayerInv) {
          updater.addInventoryUpdate(endPlayerId, { trayItems: endPlayerInv.trayItems });
        } else {
          updater.addContainerUpdate(endPlayerId, destHolder.id, { trayItems: destHolder.trayItems });
        }
      }

      if (startSource === 'grid') {
        const srcContainer = startPlayerInv.containers?.[startContainerId];
        if (!srcContainer?.gridItems) return;
        if (remainingQuantity <= 0) {
          srcContainer.gridItems = srcContainer.gridItems.filter(i => i.id !== item.id);
        } else {
          const sourceEntry = srcContainer.gridItems.find(i => i.id === item.id);
          if (!sourceEntry) return;
          sourceEntry.quantity = remainingQuantity;
        }
        updater.addContainerUpdate(startPlayerId, startContainerId, { gridItems: srcContainer.gridItems });
      } else if (startSource === 'equipped') {
        if (!startPlayerInv.equippedItems) return;
        if (remainingQuantity <= 0) {
          startPlayerInv.equippedItems = startPlayerInv.equippedItems.filter(i => i.id !== item.id);
        } else {
          const sourceEntry = startPlayerInv.equippedItems.find(i => i.id === item.id);
          if (!sourceEntry) return;
          sourceEntry.quantity = remainingQuantity;
        }
        updater.addInventoryUpdate(startPlayerId, { equippedItems: startPlayerInv.equippedItems });
      } else {
        const srcHolder = getTrayHolder(startPlayerInv, startContainerId, item.id);
        if (!srcHolder.trayItems) return;
        if (remainingQuantity <= 0) {
          srcHolder.trayItems = srcHolder.trayItems.filter(i => i.id !== item.id);
        } else {
          const sourceEntry = srcHolder.trayItems.find(i => i.id === item.id);
          if (!sourceEntry) return;
          sourceEntry.quantity = remainingQuantity;
        }
        if (srcHolder === startPlayerInv) {
          updater.addInventoryUpdate(startPlayerId, { trayItems: startPlayerInv.trayItems });
        } else {
          updater.addContainerUpdate(startPlayerId, srcHolder.id, { trayItems: srcHolder.trayItems });
        }
      }

      if (purchase.newWallet) {
        endPlayerInv.currency = purchase.newWallet;
        updater.addInventoryUpdate(endPlayerId, { currency: purchase.newWallet });
      }

      applyOptimisticInventories(newInventories);

      try {
        await updater.commit();
        toast.success(purchase.newWallet
          ? `Bought & stacked ${amountToTransfer} ${item.name} for ${purchase.formattedCost}.`
          : `Stacked ${amountToTransfer} ${item.name}.`);
      } catch (error) {
        toast.error("Failed to stack items. Reverting.");
        console.error("Firestore batch write failed:", error);
        applyOptimisticInventories(currentInventories);
      }
      return;
    }

    // Validate merchant affordability before moving anything
    const purchase = resolveMerchantPurchase();
    if (!purchase.allowed) return;

    let movedItem = null;
    const updater = createBatchUpdater();

    if (startSource === 'grid') {
      const sourceContainer = startPlayerInv.containers?.[startContainerId];
      if (!sourceContainer?.gridItems) return;
      const itemIndex = sourceContainer.gridItems.findIndex(i => i.id === item.id);
      if (itemIndex > -1) [movedItem] = sourceContainer.gridItems.splice(itemIndex, 1);
      if (movedItem) {
        updater.addContainerUpdate(startPlayerId, startContainerId, { gridItems: sourceContainer.gridItems });
      }
    } else if (startSource === 'equipped') {
      if (!startPlayerInv.equippedItems) return;
      const itemIndex = startPlayerInv.equippedItems.findIndex(i => i.id === item.id);
      if (itemIndex > -1) [movedItem] = startPlayerInv.equippedItems.splice(itemIndex, 1);
      if (movedItem) {
        updater.addInventoryUpdate(startPlayerId, { equippedItems: startPlayerInv.equippedItems });
      }
    } else {
      const srcHolder = getTrayHolder(startPlayerInv, startContainerId, item.id);
      if (!srcHolder.trayItems) return;
      const itemIndex = srcHolder.trayItems.findIndex(i => i.id === item.id);
      if (itemIndex > -1) [movedItem] = srcHolder.trayItems.splice(itemIndex, 1);
      if (movedItem) {
        if (srcHolder === startPlayerInv) {
          updater.addInventoryUpdate(startPlayerId, { trayItems: startPlayerInv.trayItems });
        } else {
          updater.addContainerUpdate(startPlayerId, srcHolder.id, { trayItems: srcHolder.trayItems });
        }
      }
    }
    if (!movedItem) return;

    if (endDestination === 'grid') {
      const endContainer = endPlayerInv.containers?.[endContainerId];
      if (!endContainer) return;
      if (!endContainer.gridItems) endContainer.gridItems = [];
      const gridElement = gridRefs.current[getGridKey(endPlayerId, endContainerId)];
      if (!gridElement) return;
      const { gridWidth, gridHeight } = endContainer;
      const rect = gridElement.getBoundingClientRect();
      const renderedWidth = rect.width || gridElement.offsetWidth;
      const renderedHeight = rect.height || gridElement.offsetHeight;
      const cellSize = { width: renderedWidth / gridWidth, height: renderedHeight / gridHeight };
      const dropX = active.rect.current.translated.left - rect.left;
      const dropY = active.rect.current.translated.top - rect.top;
      let finalPos = { x: Math.round(dropX / cellSize.width), y: Math.round(dropY / cellSize.height) };
      if (outOfBounds(finalPos.x, finalPos.y, movedItem, gridWidth, gridHeight) || endContainer.gridItems.some(other => onOtherItem(finalPos.x, finalPos.y, movedItem, other))) {
        finalPos = findFirstAvailableSlot(endContainer.gridItems, movedItem, gridWidth, gridHeight);
      }
      if (!finalPos) {
        toast.error("No space in destination!");
        return;
      }
      endContainer.gridItems.push({ ...movedItem, ...finalPos });
      updater.addContainerUpdate(endPlayerId, endContainerId, { gridItems: endContainer.gridItems });
    } else {
      const { x, y, ...trayItem } = movedItem;
      if (endDestination === 'equipped') {
        if (!endPlayerInv.equippedItems) endPlayerInv.equippedItems = [];
        endPlayerInv.equippedItems.push(trayItem);
        updater.addInventoryUpdate(endPlayerId, { equippedItems: endPlayerInv.equippedItems });
      } else {
        const destHolder = getTrayHolder(endPlayerInv, endContainerId);
        if (!destHolder.trayItems) destHolder.trayItems = [];
        destHolder.trayItems.push(trayItem);
        if (destHolder === endPlayerInv) {
          updater.addInventoryUpdate(endPlayerId, { trayItems: endPlayerInv.trayItems });
        } else {
          updater.addContainerUpdate(endPlayerId, destHolder.id, { trayItems: destHolder.trayItems });
        }
      }
    }

    if (purchase.newWallet) {
      endPlayerInv.currency = purchase.newWallet;
      updater.addInventoryUpdate(endPlayerId, { currency: purchase.newWallet });
    }

    applyOptimisticInventories(newInventories);

    try {
      await updater.commit();
      if (purchase.newWallet) {
        const boughtQty = purchase.purchaseQty || Number(item.quantity) || 1;
        const label = boughtQty > 1 ? `${boughtQty} ${item.name}` : item.name;
        toast.success(`Bought ${label} for ${purchase.formattedCost}.`);
      }
    } catch (error) {
      toast.error("Failed to move item. Reverting changes.");
      console.error("Firestore batch write failed:", error);
      applyOptimisticInventories(currentInventories);
    }
  };

  /**
   * (DM-only) Sends an item from a source player's inventory to a target player's tray.
   * @param {object} item - The item to send.
   * @param {('grid'|'tray')} source - The original location of the item.
   * @param {string} sourcePlayerId - The ID of the player sending the item.
   * @param {string} targetPlayerId - The ID of the player receiving the item.
   * @param {string} sourceContainerId - The ID of the container the item is coming from.
   */
  const handleSendItem = async (item, source, sourcePlayerId, targetPlayerId, sourceContainerId, isSourcePlayerDM) => {
    if (!item || !source || !sourcePlayerId || !targetPlayerId) return;

    const originalInventories = inventories;
    const newInventories = clonePlayerInventories(inventories, sourcePlayerId, targetPlayerId);

    const sourceInventory = newInventories[sourcePlayerId];
    const targetInventory = newInventories[targetPlayerId];

    if (!sourceInventory || !targetInventory) {
      toast.error("Source or target inventory not found.");
      return;
    }

    const updater = createBatchUpdater();

    // --- 1. Remove from Source (only queue writes for mutated docs) ---
    if (sourceInventory.equippedItems?.some(i => i.id === item.id)) {
      sourceInventory.equippedItems = sourceInventory.equippedItems.filter(i => i.id !== item.id);
      updater.addInventoryUpdate(sourcePlayerId, { equippedItems: sourceInventory.equippedItems });
    }
    if (sourceInventory.trayItems?.some(i => i.id === item.id)) {
      sourceInventory.trayItems = sourceInventory.trayItems.filter(i => i.id !== item.id);
      updater.addInventoryUpdate(sourcePlayerId, { trayItems: sourceInventory.trayItems });
    }
    Object.values(sourceInventory.containers || {}).forEach(container => {
      const updateFields = {};
      if (container.gridItems?.some(i => i.id === item.id)) {
        container.gridItems = container.gridItems.filter(i => i.id !== item.id);
        updateFields.gridItems = container.gridItems;
      }
      if (container.trayItems?.some(i => i.id === item.id)) {
        container.trayItems = container.trayItems.filter(i => i.id !== item.id);
        updateFields.trayItems = container.trayItems;
      }
      if (Object.keys(updateFields).length > 0) {
        updater.addContainerUpdate(sourcePlayerId, container.id, updateFields);
      }
    });

    // --- 2. Add to Target ---
    const { x, y, ...itemForTray } = item;

    // SIMPLIFIED: Always send to the main tray (Floor/Ground), whether it's a Player or DM.
    if (!targetInventory.trayItems) targetInventory.trayItems = [];
    targetInventory.trayItems.push(itemForTray);
    updater.addInventoryUpdate(targetPlayerId, { trayItems: targetInventory.trayItems });

    // Optimistic Update
    setInventoriesOptimistic(newInventories);

    // --- 3. Save to Firestore ---
    try {
      await updater.commit();
      const targetName = targetInventory.characterName || targetPlayerId;
      toast.success(`Sent ${item.name} to ${targetName}.`);
    } catch (error) {
      console.error("Failed to send item:", error);
      toast.error("Failed to send item.");
      setInventoriesOptimistic(originalInventories);
    }
  };

  /**
   * Creates a duplicate of an item and places it in the owner's main tray.
   * @param {object} item - The item to duplicate.
   * @param {string} playerId - The ID of the item's owner.
   */
  const handleDuplicateItem = async (item, playerId) => {
    if (!item || !playerId) return;

    const originalInventories = inventories;
    const newInventories = clonePlayerInventories(inventories, playerId);
    const playerInv = newInventories[playerId];
    if (!playerInv) return;

    const { x, y, ...itemForTray } = item;
    const newItem = {
      ...itemForTray,
      id: crypto.randomUUID(),
    };

    if (!playerInv.trayItems) playerInv.trayItems = [];
    playerInv.trayItems.push(newItem);
    const playerInvRef = doc(db, 'campaigns', campaignId, 'inventories', playerId);

    setInventoriesOptimistic(newInventories);

    try {
      await updateDoc(playerInvRef, { trayItems: playerInv.trayItems });
      toast.success(`Duplicated ${item.name}.`);
    } catch (error) {
      toast.error("Failed to duplicate item. Reverting.");
      console.error("Firestore write failed:", error);
      setInventoriesOptimistic(originalInventories);
    }
  };

  /**
   * Rotates an item in a grid by swapping its width and height.
   * It performs collision checks to see if the item can stay in place. If not, it
   * attempts to find a new available slot or moves the item to the tray if no space is found.
   * @param {object} item - The grid item to rotate.
   * @param {string} playerId - The ID of the item's owner.
   * @param {string} containerId - The ID of the container holding the item.
   */
  const handleRotateItem = async (item, playerId, containerId) => {
    if (!item || !playerId || !containerId) return;

    const originalInventories = inventories;
    const newInventories = clonePlayerInventories(inventories, playerId);
    const inventory = newInventories[playerId];
    const container = inventory?.containers?.[containerId];
    if (!container) return;

    const rotatedItem = { ...item, w: item.h, h: item.w };
    const otherItems = (container.gridItems || []).filter(i => i.id !== item.id);

    const canStayInPlace = !outOfBounds(rotatedItem.x, rotatedItem.y, rotatedItem, container.gridWidth, container.gridHeight) &&
      !otherItems.some(other => onOtherItem(rotatedItem.x, rotatedItem.y, rotatedItem, other));

    let movedToTray = false;
    let feedback = { type: 'success', message: `Rotated ${item.name}.` };

    if (canStayInPlace) {
      container.gridItems = container.gridItems.map(i => i.id === item.id ? rotatedItem : i);
    } else {
      const availableSlot = findFirstAvailableSlot(otherItems, rotatedItem, container.gridWidth, container.gridHeight);
      if (availableSlot) {
        container.gridItems = [...otherItems, { ...rotatedItem, ...availableSlot }];
        feedback = { type: 'success', message: `Rotated ${item.name} and moved it to a new slot.` };
      } else {
        const { x, y, ...trayItem } = rotatedItem;
        container.gridItems = otherItems;
        if (!inventory.trayItems) inventory.trayItems = [];
        inventory.trayItems.push(trayItem);
        movedToTray = true;
        feedback = { type: 'error', message: `No space to rotate ${item.name}. Moved it to the tray.` };
      }
    }

    setInventoriesOptimistic(newInventories);

    const updater = createBatchUpdater();
    updater.addContainerUpdate(playerId, containerId, { gridItems: container.gridItems });
    if (movedToTray) {
      updater.addInventoryUpdate(playerId, { trayItems: inventory.trayItems });
    }

    try {
      await updater.commit();
      toast[feedback.type](feedback.message);
    } catch (error) {
      console.error("Failed to rotate item:", error);
      toast.error("Failed to rotate item. Reverting changes.");
      setInventoriesOptimistic(originalInventories);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // A drag will only start after the pointer has moved by 8 pixels.
      // This allows for a long press to occur without triggering a drag.
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(TouchSensor, {
      // This allows mobile users to swipe to scroll.
      // A drag will only start if they press and hold for 250ms.
      activationConstraint: {
        delay: 250,
        tolerance: 5,
      },
    })
  );

  const handleRestoreDMInventory = async () => {
    setRestoringDMInventory(true);
    try {
      const inventoryRef = doc(db, 'campaigns', campaignId, 'inventories', user.uid);
      const backpackRef = doc(inventoryRef, 'containers', 'backpack');
      const campaignRef = doc(db, 'campaigns', campaignId);
      const created = await runTransaction(db, async (transaction) => {
        if ((await transaction.get(inventoryRef)).exists()) return false;

        transaction.set(inventoryRef, {
          characterName: 'DM',
          ownerId: user.uid,
          trayItems: [],
          currency: { gp: 0, sp: 0, cp: 0 },
        });
        transaction.set(backpackRef, {
          name: 'Backpack',
          gridItems: [],
          gridWidth: 10,
          gridHeight: 5,
          trackWeight: true,
        });
        transaction.update(campaignRef, {
          players: arrayUnion(user.uid),
          'layout.order': arrayUnion(user.uid),
          [`layout.visible.${user.uid}`]: true,
        });
        return true;
      });
      if (!created) {
        toast.error('DM inventory already exists. Refresh to load it.');
      } else {
        toast.success('DM inventory created.');
      }
    } catch (error) {
      console.error('Failed to create DM inventory:', error);
      toast.error(error.code === 'permission-denied'
        ? 'Permission denied. Restore DM membership in Firestore before retrying.'
        : 'Unable to create DM inventory.');
    } finally {
      setRestoringDMInventory(false);
    }
  };

  if (isLoading) {
    return <div className="inventory-grid__loading" role="status"><div aria-hidden="true"><Spinner /></div><p>Loading inventories...</p></div>;
  }

  if (!isLoading && Object.keys(inventories).length === 0) {
    return (
      <div className="inventory-grid__empty">
        <h2 className="inventory-grid__empty-title">
          This Campaign Is Empty
        </h2>
        <p className="inventory-grid__empty-description">
          No player inventories have been created here yet.
        </p>
        {isDM && (
          <button
            type="button"
            onClick={handleRestoreDMInventory}
            disabled={restoringDMInventory}
            className="inventory-grid__restore-button"
          >
            {restoringDMInventory ? 'Creating...' : 'Restore DM Inventory'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="inventory-grid">
      {showCompendium && (
        <AddFromCompendium
          onClose={() => setShowCompendium(false)}
          players={Object.keys(inventories)}
          dmId={campaign?.dmId}
          inventories={inventories}
          onAddItem={handleAddItem}
          user={user}
          currencyConfig={campaign?.currencyConfig}
          weightUnit={viewerWeightUnit}
        />
      )}

      {editingSettings && (
        <InventorySettings
          onClose={() => setEditingSettings(null)}
          campaignId={campaignId}
          campaign={campaign}
          viewerId={user?.uid}
          userId={editingSettings.playerId}
          currentSettings={inventories?.[editingSettings.playerId] || editingSettings.currentSettings}
          isDMInventory={editingSettings.isDMInventory}
          onLeaveCampaign={onLeaveCampaign}
        />
      )}

      {showCampaignSettings && (
        <CampaignSettings
          campaign={{ id: campaignId, ...campaign }}
          inventories={inventories}
          onClose={() => setShowCampaignSettings(false)}
        />
      )}

      {splittingItem && (
        <SplitStack
          item={splittingItem.item}
          onClose={() => setSplittingItem(null)}
          onSplit={(splitAmount) => {
            handleSplitStack(splitAmount);
          }}
        />
      )}

      {notingItem && (
        <ItemNoteModal
          item={notingItem.item}
          isDM={isDM}
          onSave={handleSaveItemNote}
          onClose={() => setNotingItem(null)}
        />
      )}

      {showAddItem && (
        <AddItem
          onAddItem={handleAddItem}
          onSaveToCompendium={handleSaveItemToCompendium}
          onClose={() => {
            setShowAddItem(false);
            setItemToEdit(null);
          }}
          isDM={campaign?.dmId === user?.uid}
          itemToEdit={itemToEdit}
          currencyConfig={campaign?.currencyConfig}
          weightUnit={viewerWeightUnit}
        />
      )}

      {contextMenu.visible && (
        <ContextMenu
          menuPosition={contextMenu.position}
          actions={contextMenu.actions}
          onClose={() => setContextMenu({ ...contextMenu, visible: false })}
        />
      )}

      {showCreateMerchantModal && (
        <ActionModal
          title="Create Merchant"
          inputLabel="Shop name"
          inputPlaceholder="Village Smithy"
          confirmLabel="Create shop"
          onClose={() => setShowCreateMerchantModal(false)}
          onConfirm={(shopName) => {
            createMerchant(campaignId, shopName);
            setShowCreateMerchantModal(false);
          }}
        />
      )}

      {merchantToDelete && (
        <ActionModal
          title="Delete Merchant"
          message={`Delete shop "${merchantToDelete.characterName || 'Unnamed merchant'}"? All items inside will be permanently lost.`}
          confirmLabel="Delete shop"
          variant="danger"
          onClose={() => setMerchantToDelete(null)}
          onConfirm={() => {
            deleteMerchant(campaignId, merchantToDelete.ownerId);
            setMerchantToDelete(null);
          }}
        />
      )}

      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
        collisionDetection={pointerWithin}
        dropAnimation={{
          duration: 150,
          easing: 'cubic-bezier(0.18, 1, 0.4, 1)',
        }}
      >
        {/* Main Content Area */}
        <div className="inventory-grid__main">
          <header className="inventory-grid__toolbar" aria-label="Inventory workspace">
            <div className="inventory-grid__toolbar-heading">
              <h2 className="inventory-grid__title">Inventory</h2>
              <p className="inventory-grid__toolbar-context">
                <span>{isDM ? 'DM view' : 'Your character'}</span>
                {isDM && <span>{orderedAndVisibleInventories.length} of {Object.keys(playerInventories).length} inventories visible</span>}
              </p>
            </div>
            <div className="inventory-grid__toolbar-actions">
              <InventoryActions
                isDM={isDM}
                onOpenCompendium={() => setShowCompendium(true)}
                onAddItem={() => setShowAddItem(true)}
                onCreateMerchant={() => setShowCreateMerchantModal(true)}
                onExport={() => {
                  const payload = buildInventoryExport({
                    campaign: { id: campaignId, ...campaign },
                    inventories,
                    isDM,
                    userId: user?.uid,
                  });
                  downloadJsonFile(payload, buildExportFilename(campaign?.name, isDM));
                  toast.success(isDM ? 'Campaign backup exported.' : 'Character backup exported.');
                }}
              />
              {isDM && (
                <button
                  type="button"
                  onClick={() => setShowCampaignSettings(true)}
                  className="inventory-grid__tool inventory-grid__tool--campaign"
                  aria-label="Campaign settings"
                  title="Campaign settings"
                >
                  <AdjustmentsHorizontalIcon className="inventory-grid__tool-icon" aria-hidden="true" />
                </button>
              )}
            </div>
          </header>
          <div className="inventory-grid__sections">

            {/* --- LOOT PILE SECTION --- */}
            {lootEnabled && lootPileData && (isDM || lootPileData.isVisibleToPlayers) && (
              <LootPileSection
                lootPileData={lootPileData}
                isDM={isDM}
                isExpanded={isLootExpanded}
                onUpdateName={handleUpdateLootName}
                onToggleVisibility={() => toggleLootPileVisibility(campaignId, lootPileData.isVisibleToPlayers)}
                onToggleExpanded={() => setIsLootExpanded(!isLootExpanded)}
                campaign={campaign}
                user={user}
                cellSizes={cellSizes}
                gridRefs={gridRefs}
                onContextMenu={handleContextMenu}
                viewerWeightUnit={viewerWeightUnit}
              />
            )}

            {/* --- MERCHANT SECTION --- */}
            {merchantData.length > 0 && (
              <MerchantSection
                merchants={merchantData}
                isDM={isDM}
                onDeleteMerchant={(merchant) => setMerchantToDelete(merchant)}
                campaign={campaign}
                user={user}
                cellSizes={cellSizes}
                gridRefs={gridRefs}
                onContextMenu={handleContextMenu}
                viewerWeightUnit={viewerWeightUnit}
                getMerchantItemBuyProps={getMerchantItemBuyProps}
              />
            )}

            {orderedAndVisibleInventories.map(([playerId, inventoryData]) => (
              <PlayerInventory
                key={playerId}
                playerId={playerId}
                inventoryData={inventoryData}
                campaign={campaign}
                user={user}
                setEditingSettings={setEditingSettings}
                cellSizes={cellSizes}
                gridRefs={gridRefs}
                onContextMenu={handleContextMenu}
                onToggleEquipped={() => toggleEquipped(playerId)}
                isEquippedVisible={showEquipped[playerId] ?? false}
                onArrangeContainers={containers => handleArrangeContainers(playerId, containers)}
                isArrangingContainers={arrangingInventory !== null}
                isDragging={Boolean(activeItem || activeContainer)}
                onUpdateNotes={(nextNotes) => handleUpdateInventoryNotes(playerId, nextNotes)}
                viewerWeightUnit={viewerWeightUnit}
              />
            ))}
          </div>
        </div>
        <DragOverlay>
          {activeContainer ? (
            <div
              ref={containerOverlayRef}
              className="inventory-grid__container-card inventory-grid__container-card--drag-preview"
              style={{ width: activeContainer.width, height: activeContainer.height }}
            >
              <div className="inventory-grid__container-card-header">
                <div className="inventory-grid__container-card-handle">
                  <div className="inventory-grid__container-card-grip">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="inventory-grid__container-card-grip-icon">
                      <path fillRule="evenodd" d="M9 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm0 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm7.5-7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm0 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-7.5 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm7.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <span className="inventory-grid__container-card-name">{activeContainer.container.name}</span>
                </div>
              </div>
              <div
                className="inventory-grid__container-card-preview-grid"
                style={{
                  gridTemplateColumns: `repeat(${activeContainer.container.gridWidth}, 1fr)`,
                  gridTemplateRows: `repeat(${activeContainer.container.gridHeight}, 1fr)`,
                }}
              >
                {(activeContainer.container.gridItems || []).map(item => (
                  <div
                    key={item.id}
                    className="inventory-item inventory-grid__container-card-preview-item"
                    style={{
                      gridColumn: `${item.x + 1} / span ${item.w}`,
                      gridRow: `${item.y + 1} / span ${item.h}`,
                    }}
                  >
                    <InventoryItemVisual item={item} isTextVisible />
                  </div>
                ))}
              </div>
            </div>
          ) : activeItem ? (
            <div
              style={{
                width: activeItem.dimensions.width,
                height: activeItem.dimensions.height,
              }}
              className="inventory-item inventory-grid__drag-preview"
            >
              <InventoryItemVisual
                item={activeItem.item}
                isTextVisible={activeItem.dimensions.width > 20 && activeItem.dimensions.height > 20}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}