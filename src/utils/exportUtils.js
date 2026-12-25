function sanitizeItemForPlayer(item) {
  if (!item || typeof item !== 'object') return item;
  const { dmNote, ...rest } = item;
  if (rest.magicProperties && !rest.magicPropertiesVisible) {
    const { magicProperties, ...withoutHiddenMagic } = rest;
    return withoutHiddenMagic;
  }
  return rest;
}

function sanitizeInventoryForPlayer(inv) {
  if (!inv || typeof inv !== 'object') return inv;
  const sanitized = { ...inv };
  if (Array.isArray(sanitized.notes)) {
    sanitized.notes = sanitized.notes.filter((n) => n && !n.dmOnly);
  }
  if (Array.isArray(sanitized.trayItems)) {
    sanitized.trayItems = sanitized.trayItems.map(sanitizeItemForPlayer);
  }
  if (Array.isArray(sanitized.equippedItems)) {
    sanitized.equippedItems = sanitized.equippedItems.map(sanitizeItemForPlayer);
  }
  if (sanitized.containers && typeof sanitized.containers === 'object') {
    sanitized.containers = Object.fromEntries(
      Object.entries(sanitized.containers).map(([cid, container]) => [
        cid,
        {
          ...container,
          ...(Array.isArray(container.gridItems)
            ? { gridItems: container.gridItems.map(sanitizeItemForPlayer) }
            : {}),
          ...(Array.isArray(container.trayItems)
            ? { trayItems: container.trayItems.map(sanitizeItemForPlayer) }
            : {}),
        },
      ])
    );
  }
  return sanitized;
}

/**
 * Builds a clean JSON-serializable backup payload for a campaign (DM)
 * or a single character inventory (player).
 */
export function buildInventoryExport({ campaign, inventories = {}, isDM = false, userId }) {
  const exportedInventories = isDM
    ? inventories
    : (userId && inventories[userId] ? { [userId]: sanitizeInventoryForPlayer(inventories[userId]) } : {});

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: isDM ? 'campaign' : 'character',
    campaign: {
      id: campaign?.id || '',
      name: campaign?.name || 'Unnamed campaign',
      ...(campaign?.theme ? { theme: campaign.theme } : {}),
      ...(campaign?.defaultWeightUnit ? { defaultWeightUnit: campaign.defaultWeightUnit } : {}),
      ...(campaign?.currencyConfig ? { currencyConfig: campaign.currencyConfig } : {}),
      ...(typeof campaign?.allowDMEditCharacters === 'boolean'
        ? { allowDMEditCharacters: campaign.allowDMEditCharacters }
        : {}),
      ...(typeof campaign?.lockPlayerCharacterSettings === 'boolean'
        ? { lockPlayerCharacterSettings: campaign.lockPlayerCharacterSettings }
        : {}),
      ...(isDM && campaign?.defaultBackpackSize ? { defaultBackpackSize: campaign.defaultBackpackSize } : {}),
    },
    inventories: exportedInventories,
  };
}

export function buildExportFilename(campaignName, isDM) {
  const slug = String(campaignName || 'reinventory')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'reinventory';
  const date = new Date().toISOString().slice(0, 10);
  return `reinventory-${slug}-${isDM ? 'campaign' : 'character'}-${date}.json`;
}

export function downloadJsonFile(data, filename) {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
