export const LBS_TO_KG = 0.453592;
export const KG_TO_LBS = 1 / LBS_TO_KG;

const WEIGHT_PATTERN = /^\s*(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s*(lbs?\.?|pounds?|kgs?\.?|kilograms?|g|gr|grams?)?\s*$/i;

export function normalizeWeightUnit(unit, fallback = 'lbs') {
  if (unit === 'kg' || unit === 'lbs') return unit;
  return fallback;
}

export function resolveCampaignWeightUnit(campaign) {
  return campaign?.defaultWeightUnit === 'kg' ? 'kg' : 'lbs';
}

/**
 * Resolves the effective weight unit for a character inventory.
 * Uses the campaign's default weight unit unless the character has explicitly
 * customized their unit in Character Settings (or legacy characters already set to kg).
 */
export function resolveCharacterWeightUnit(inventoryData, campaign) {
  const campaignUnit = resolveCampaignWeightUnit(campaign);
  if (!inventoryData) return campaignUnit;
  if (
    inventoryData.weightUnitCustomized &&
    (inventoryData.weightUnit === 'kg' || inventoryData.weightUnit === 'lbs')
  ) {
    return inventoryData.weightUnit;
  }
  if (!campaign && (inventoryData.weightUnit === 'kg' || inventoryData.weightUnit === 'lbs')) {
    return inventoryData.weightUnit;
  }
  if (
    inventoryData.weightUnitCustomized === undefined &&
    campaign?.defaultWeightUnit === undefined &&
    inventoryData.weightUnit === 'kg'
  ) {
    return 'kg';
  }
  return campaignUnit;
}

/**
 * Resolves the weight unit that the signed-in viewer sees across all items.
 * - For the DM: the campaign's default weight unit.
 * - For a player: their own character's resolved weight unit.
 */
export function resolveViewerWeightUnit({ user, inventories, campaign }) {
  const campaignUnit = resolveCampaignWeightUnit(campaign);
  if (!user?.uid) return campaignUnit;
  if (campaign?.dmId && user.uid === campaign.dmId) {
    return campaignUnit;
  }
  return resolveCharacterWeightUnit(inventories?.[user.uid], campaign);
}

function parseNumericToken(token) {
  if (!token) return NaN;
  if (token.includes('/')) {
    const [num, den] = token.split('/').map((part) => Number(part.trim()));
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return NaN;
    return num / den;
  }
  return Number(token.replace(',', '.'));
}

/**
 * Parses a weight value (number or string such as "3", "3 lbs", "1/4 lb", "2 kg", "500 g")
 * into `{ value, unit: 'lbs' | 'kg', hasExplicitUnit }`, or returns null for non-numeric text.
 */
export function parseItemWeight(rawWeight) {
  if (typeof rawWeight === 'number') {
    if (!Number.isFinite(rawWeight) || rawWeight < 0) return null;
    return { value: rawWeight, unit: 'lbs', hasExplicitUnit: false };
  }
  if (typeof rawWeight !== 'string') return null;
  const trimmed = rawWeight.trim();
  if (!trimmed) return null;

  const match = trimmed.match(WEIGHT_PATTERN);
  if (!match) return null;

  const value = parseNumericToken(match[1]);
  if (!Number.isFinite(value) || value < 0) return null;

  const rawUnit = (match[2] || '').toLowerCase();
  if (!rawUnit) {
    return { value, unit: 'lbs', hasExplicitUnit: false };
  }
  if (rawUnit === 'g' || rawUnit === 'gr' || rawUnit.startsWith('gram')) {
    return { value: value / 1000, unit: 'kg', hasExplicitUnit: true };
  }
  if (rawUnit.startsWith('k')) {
    return { value, unit: 'kg', hasExplicitUnit: true };
  }
  return { value, unit: 'lbs', hasExplicitUnit: true };
}

/**
 * Converts an item's weight to canonical pounds (lbs) for encumbrance summing.
 */
export function parseItemWeightToLbs(rawWeight) {
  const parsed = parseItemWeight(rawWeight);
  if (parsed) {
    return parsed.unit === 'kg' ? parsed.value * KG_TO_LBS : parsed.value;
  }
  const fallback = parseFloat(String(rawWeight ?? '').replace(',', '.'));
  return Number.isNaN(fallback) ? 0 : fallback;
}

export function formatWeightNumber(value) {
  if (!Number.isFinite(value)) return '0';
  const rounded2 = Math.round((value + Number.EPSILON) * 100) / 100;
  if (value > 0 && rounded2 === 0) {
    const rounded3 = Math.round((value + Number.EPSILON) * 1000) / 1000;
    return Number(rounded3.toFixed(3)).toString();
  }
  return Number(rounded2.toFixed(2)).toString();
}

/**
 * Formats an item's weight in `targetUnit` ('lbs' or 'kg').
 * If `targetUnit` is omitted or the weight is custom free text (e.g. "Negligible"),
 * returns the original weight string unchanged.
 */
export function formatItemWeight(rawWeight, targetUnit) {
  if (rawWeight === null || rawWeight === undefined || rawWeight === '') return '';
  if (targetUnit !== 'kg' && targetUnit !== 'lbs') {
    return String(rawWeight);
  }
  const parsed = parseItemWeight(rawWeight);
  if (!parsed) {
    return String(rawWeight);
  }
  const converted =
    parsed.unit === targetUnit
      ? parsed.value
      : targetUnit === 'kg'
        ? parsed.value * LBS_TO_KG
        : parsed.value * KG_TO_LBS;
  return `${formatWeightNumber(converted)} ${targetUnit}`;
}

/**
 * Formats an item's weight in `targetUnit` ('lbs' or 'kg'), including total stack weight
 * when `quantity > 1` (e.g. 10 arrows at "1 kg" -> "10 kg (1 kg each)").
 */
export function formatItemStackWeight(rawWeight, quantity = 1, targetUnit = null) {
  if (rawWeight === null || rawWeight === undefined || rawWeight === '') return '';
  const qty = Number(quantity) || 1;
  const parsed = parseItemWeight(rawWeight);
  if (!parsed || qty <= 1 || parsed.value === 0) {
    return formatItemWeight(rawWeight, targetUnit);
  }
  const effectiveUnit = targetUnit === 'kg' || targetUnit === 'lbs' ? targetUnit : parsed.unit;
  const unitValue =
    parsed.unit === effectiveUnit
      ? parsed.value
      : effectiveUnit === 'kg'
        ? parsed.value * LBS_TO_KG
        : parsed.value * KG_TO_LBS;
  const totalValue = unitValue * qty;
  return `${formatWeightNumber(totalValue)} ${effectiveUnit} (${formatWeightNumber(unitValue)} ${effectiveUnit} each)`;
}

/**
 * Normalizes a weight entered in the Add/Edit Item dialog using the user's active unit
 * when the user enters a bare number (e.g. "2" while in kg -> "2 kg").
 */
export function normalizeEnteredItemWeight(rawInput, activeUnit = 'lbs') {
  if (rawInput === null || rawInput === undefined) return '';
  const trimmed = String(rawInput).trim();
  if (!trimmed) return '';
  const parsed = parseItemWeight(trimmed);
  if (!parsed) return trimmed;
  const unit = parsed.hasExplicitUnit ? parsed.unit : normalizeWeightUnit(activeUnit, 'lbs');
  return `${formatWeightNumber(parsed.value)} ${unit}`;
}
