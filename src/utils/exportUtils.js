/**
 * Builds a clean JSON-serializable backup payload for a campaign (DM)
 * or a single character inventory (player).
 */
export function buildInventoryExport({ campaign, inventories = {}, isDM = false, userId }) {
  const exportedInventories = isDM
    ? inventories
    : (userId && inventories[userId] ? { [userId]: inventories[userId] } : {});

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: isDM ? 'campaign' : 'character',
    campaign: {
      id: campaign?.id || '',
      name: campaign?.name || 'Unnamed campaign',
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
