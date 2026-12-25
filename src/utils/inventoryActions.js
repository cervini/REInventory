import { doc, writeBatch } from 'firebase/firestore';
import { findFirstAvailableSlot } from './gridUtils';

const cloneValue = (value) => {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
};

/**
 * Shallow-copies the top-level inventories map and deep-clones ONLY the specified
 * player/merchant inventory entries, avoiding full-campaign deep clones on every drag.
 */
export function clonePlayerInventories(inventories, ...playerIds) {
  const next = { ...inventories };
  const uniqueIds = new Set(playerIds.filter(Boolean));
  uniqueIds.forEach((id) => {
    if (inventories[id]) {
      next[id] = cloneValue(inventories[id]);
    }
  });
  return next;
}

/**
 * Finds the object that holds the tray array for an inventory. Uses a legacy
 * per-container tray if one exists, otherwise the inventory's main tray.
 */
export function getTrayHolder(inv, containerId, itemId) {
  const container = containerId && containerId !== 'tray' ? inv?.containers?.[containerId] : null;
  if (
    container &&
    Array.isArray(container.trayItems) &&
    (itemId === undefined || container.trayItems.some((item) => item.id === itemId))
  ) {
    return container;
  }
  return inv;
}

/**
 * Collects minimal, merged Firestore document updates for a campaign and commits
 * them atomically in a single writeBatch.
 */
export function createCampaignBatchUpdater(db, campaignId) {
  const updates = new Map();
  return {
    addInventoryUpdate(playerId, fields) {
      const key = `inv:${playerId}`;
      const existing = updates.get(key) || {
        ref: doc(db, 'campaigns', campaignId, 'inventories', playerId),
        data: {},
      };
      Object.assign(existing.data, fields);
      updates.set(key, existing);
    },
    addContainerUpdate(playerId, containerId, fields) {
      const key = `cont:${playerId}:${containerId}`;
      const existing = updates.get(key) || {
        ref: doc(db, 'campaigns', campaignId, 'inventories', playerId, 'containers', containerId),
        data: {},
      };
      Object.assign(existing.data, fields);
      updates.set(key, existing);
    },
    commit() {
      const batch = writeBatch(db);
      updates.forEach(({ ref, data }) => batch.update(ref, data));
      return batch.commit();
    },
  };
}

/**
 * Whether the DM has locked character settings so players cannot modify their
 * own character name, carrying capacity, or bags.
 */
export function isPlayerCharacterSettingsLocked(campaign) {
  return Boolean(campaign?.lockPlayerCharacterSettings);
}

/**
 * Resolves whether the campaign's DM is permitted to edit a player's character
 * settings, bags, and coin pouch. When player character settings are locked to
 * the DM, DM editing is always enabled; otherwise per-character `allowDMEdit`
 * (true/false) overrides the campaign-level `allowDMEditCharacters` default.
 */
export function isDMEditAllowedForInventory(inventoryData, campaign) {
  if (!inventoryData) return false;
  if (isPlayerCharacterSettingsLocked(campaign)) {
    return true;
  }
  if (typeof inventoryData.allowDMEdit === 'boolean') {
    return inventoryData.allowDMEdit;
  }
  return Boolean(campaign?.allowDMEditCharacters);
}

/**
 * Determines whether `user` can edit character settings (name, capacity, bags) for `playerId`.
 * - The DM workspace itself never exposes character settings.
 * - The DM can edit DM-owned NPC characters and any joined player's character when
 *   `isDMEditAllowedForInventory` is true.
 * - A non-DM owner can edit their own character unless `lockPlayerCharacterSettings` is enabled.
 */
export function canEditCharacterSettings({ user, playerId, inventoryData, campaign }) {
  if (!user?.uid || !inventoryData) return false;
  if (campaign?.dmId && campaign.dmId === playerId) return false;
  if (campaign?.dmId && campaign.dmId === user.uid) {
    return user.uid === inventoryData.ownerId || isDMEditAllowedForInventory(inventoryData, campaign);
  }
  if (user.uid === inventoryData.ownerId) {
    return !isPlayerCharacterSettingsLocked(campaign);
  }
  return false;
}

/**
 * Determines whether `user` can open the Character Settings dialog for `playerId`.
 * Owners can always open their own Character Settings (in read-only mode when locked by the DM,
 * so they can see why editing is disabled and still access "Leave campaign").
 */
export function canOpenCharacterSettings({ user, playerId, inventoryData, campaign }) {
  if (!user?.uid || !inventoryData) return false;
  if (campaign?.dmId && campaign.dmId === playerId) return false;
  if (user.uid === inventoryData.ownerId) return true;
  return canEditCharacterSettings({ user, playerId, inventoryData, campaign });
}

/**
 * Determines whether `user` can edit the coin pouch (Wallet) for `playerId`.
 * Owners can always manage their own coin pouch even when character settings are locked by the DM.
 */
export function canEditCharacterWallet({ user, playerId, inventoryData, campaign }) {
  if (!user?.uid || !inventoryData) return false;
  if (campaign?.dmId && campaign.dmId === playerId) return false;
  if (user.uid === inventoryData.ownerId) return true;
  if (campaign?.dmId && campaign.dmId === user.uid) {
    return isDMEditAllowedForInventory(inventoryData, campaign);
  }
  return false;
}

/**
 * Places `quantity` units of `sourceItem` into `targetInv`:
 * 1. When stackable, merges into existing matching stacks in bags first, then Floor / Ground.
 * 2. Places remaining stacks (or individual non-stackable items) into the first available bag grid slots.
 * 3. Falls back to `targetInv.trayItems` (Floor / Ground) when bags have no space.
 *
 * Mutates `targetInv` in place (caller should pass a cloned inventory) and reports which documents changed.
 */
export function placeItemsIntoInventory(targetInv, sourceItem, quantity, createId = () => crypto.randomUUID()) {
  const mutatedContainerIds = new Set();
  let trayMutated = false;
  let placedInTrayFallback = false;

  const totalToPlace = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!targetInv || !sourceItem || totalToPlace <= 0) {
    return { mutatedContainerIds: [], trayMutated: false, placedInTrayFallback: false };
  }

  const { x, y, ...cleanBaseItem } = sourceItem;
  const orderedContainers = Object.values(targetInv.containers || {}).sort((a, b) => {
    const orderA = a.order !== undefined ? a.order : 0;
    const orderB = b.order !== undefined ? b.order : 0;
    if (orderA !== orderB) return orderA - orderB;
    return String(a.name || '').localeCompare(String(b.name || '')) || String(a.id || '').localeCompare(String(b.id || ''));
  });

  const isMatchingStack = (existing) =>
    Boolean(
      existing &&
      existing.stackable &&
      existing.name === cleanBaseItem.name &&
      existing.type === cleanBaseItem.type
    );

  let remaining = totalToPlace;

  if (cleanBaseItem.stackable) {
    const defaultMaxStack = Math.max(1, Number(cleanBaseItem.maxStack) || 20);

    // 1a. Merge into existing stacks in bags
    for (const container of orderedContainers) {
      if (remaining <= 0) break;
      for (const existing of container.gridItems || []) {
        if (remaining <= 0) break;
        if (!isMatchingStack(existing)) continue;
        const maxStack = Math.max(1, Number(existing.maxStack) || defaultMaxStack);
        const currentQty = Math.max(1, Number(existing.quantity) || 1);
        const room = maxStack - currentQty;
        if (room > 0) {
          const add = Math.min(remaining, room);
          existing.quantity = currentQty + add;
          remaining -= add;
          mutatedContainerIds.add(container.id);
        }
      }
    }

    // 1b. Merge into existing stacks in Floor / Ground tray
    if (remaining > 0 && Array.isArray(targetInv.trayItems)) {
      for (const existing of targetInv.trayItems) {
        if (remaining <= 0) break;
        if (!isMatchingStack(existing)) continue;
        const maxStack = Math.max(1, Number(existing.maxStack) || defaultMaxStack);
        const currentQty = Math.max(1, Number(existing.quantity) || 1);
        const room = maxStack - currentQty;
        if (room > 0) {
          const add = Math.min(remaining, room);
          existing.quantity = currentQty + add;
          remaining -= add;
          trayMutated = true;
        }
      }
    }

    // 2. Place remaining into free bag slots in chunks up to maxStack
    while (remaining > 0) {
      const chunkQty = Math.min(remaining, defaultMaxStack);
      const newStack = { ...cleanBaseItem, id: createId(), quantity: chunkQty };
      let placedInBag = false;

      for (const container of orderedContainers) {
        if (!container.gridItems) container.gridItems = [];
        const slot = findFirstAvailableSlot(container.gridItems, newStack, container.gridWidth, container.gridHeight);
        if (slot) {
          container.gridItems.push({ ...newStack, ...slot });
          mutatedContainerIds.add(container.id);
          remaining -= chunkQty;
          placedInBag = true;
          break;
        }
      }

      if (!placedInBag) {
        break;
      }
    }

    // 3. Fallback to Floor / Ground tray
    while (remaining > 0) {
      const chunkQty = Math.min(remaining, defaultMaxStack);
      if (!targetInv.trayItems) targetInv.trayItems = [];
      targetInv.trayItems.push({ ...cleanBaseItem, id: createId(), quantity: chunkQty });
      trayMutated = true;
      placedInTrayFallback = true;
      remaining -= chunkQty;
    }
  } else {
    // Non-stackable items: place each unit individually
    while (remaining > 0) {
      const singleItem = { ...cleanBaseItem, id: createId(), quantity: 1 };
      let placedInBag = false;

      for (const container of orderedContainers) {
        if (!container.gridItems) container.gridItems = [];
        const slot = findFirstAvailableSlot(container.gridItems, singleItem, container.gridWidth, container.gridHeight);
        if (slot) {
          container.gridItems.push({ ...singleItem, ...slot });
          mutatedContainerIds.add(container.id);
          placedInBag = true;
          break;
        }
      }

      if (!placedInBag) {
        if (!targetInv.trayItems) targetInv.trayItems = [];
        targetInv.trayItems.push(singleItem);
        trayMutated = true;
        placedInTrayFallback = true;
      }

      remaining -= 1;
    }
  }

  return {
    mutatedContainerIds: [...mutatedContainerIds],
    trayMutated,
    placedInTrayFallback,
  };
}
