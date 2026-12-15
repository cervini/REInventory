import { doc, writeBatch } from 'firebase/firestore';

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
