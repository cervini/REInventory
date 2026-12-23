const COIN_SLOTS = [
  { key: 'gp', defaultColor: 'gold' },
  { key: 'sp', defaultColor: 'silver' },
  { key: 'cp', defaultColor: 'copper' },
];

export const DEFAULT_CURRENCY_CONFIG = {
  enabled: true,
  decimals: false,
  denominations: [
    { key: 'gp', name: 'Gold', symbol: 'GP', rate: 100, color: 'gold' },
    { key: 'sp', name: 'Silver', symbol: 'SP', rate: 10, color: 'silver' },
    { key: 'cp', name: 'Copper', symbol: 'CP', rate: 1, color: 'copper' },
  ],
};

export const CURRENCY_PRESETS = [
  {
    id: 'classic',
    label: 'Classic (GP / SP / CP)',
    config: DEFAULT_CURRENCY_CONFIG,
  },
  {
    id: 'eurodollars',
    label: 'Eurodollars (eb)',
    config: {
      enabled: true,
      decimals: true,
      denominations: [
        { key: 'gp', name: 'Eurodollars', symbol: 'eb', rate: 1, color: 'gold' },
      ],
    },
  },
  {
    id: 'euros',
    label: 'Euros (€)',
    config: {
      enabled: true,
      decimals: true,
      denominations: [
        { key: 'gp', name: 'Euros', symbol: '€', rate: 1, color: 'gold' },
      ],
    },
  },
  {
    id: 'credits',
    label: 'Credits (cr)',
    config: {
      enabled: true,
      decimals: true,
      denominations: [
        { key: 'gp', name: 'Credits', symbol: 'cr', rate: 1, color: 'gold' },
      ],
    },
  },
  {
    id: 'caps',
    label: 'Bottle Caps',
    config: {
      enabled: true,
      decimals: false,
      denominations: [
        { key: 'gp', name: 'Bottle Caps', symbol: 'caps', rate: 1, color: 'gold' },
      ],
    },
  },
  {
    id: 'none',
    label: 'No Currency',
    config: {
      enabled: false,
      decimals: false,
      denominations: DEFAULT_CURRENCY_CONFIG.denominations,
    },
  },
];

/**
 * Normalizes a partial or undefined campaign currencyConfig into a safe, complete object.
 */
export function normalizeCurrencyConfig(rawConfig) {
  if (!rawConfig || typeof rawConfig !== 'object') {
    return {
      enabled: true,
      decimals: false,
      denominations: DEFAULT_CURRENCY_CONFIG.denominations.map((d) => ({ ...d })),
    };
  }

  const enabled = rawConfig.enabled !== false;
  const decimals = Boolean(rawConfig.decimals);
  const rawDenoms = Array.isArray(rawConfig.denominations) ? rawConfig.denominations : [];

  if (rawDenoms.length === 0) {
    return {
      enabled,
      decimals,
      denominations: DEFAULT_CURRENCY_CONFIG.denominations.map((d) => ({ ...d })),
    };
  }

  const denominations = rawDenoms.slice(0, 3).map((denom, index) => {
    const slot = COIN_SLOTS[index];
    const fallback = DEFAULT_CURRENCY_CONFIG.denominations[index];
    const name = String(denom?.name || '').trim().slice(0, 30) || fallback.name;
    const symbol = String(denom?.symbol || '').trim().slice(0, 10) || name.slice(0, 4);
    const parsedRate = Number(denom?.rate);
    const rate = Number.isFinite(parsedRate) && parsedRate >= 1
      ? Math.round(parsedRate)
      : 1;
    const color = ['gold', 'silver', 'copper'].includes(denom?.color)
      ? denom.color
      : slot.defaultColor;

    return {
      key: slot.key,
      name,
      symbol,
      rate: rawDenoms.length === 1 ? 1 : rate,
      color,
    };
  });

  return {
    enabled,
    decimals,
    denominations,
  };
}

export function roundCurrencyValue(value, decimals = false) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  if (!decimals) return Math.round(numeric);
  return Math.round(numeric * 100) / 100;
}

export function formatCurrencyAmount(value, decimals = false) {
  const rounded = roundCurrencyValue(value, decimals);
  if (!decimals) return String(rounded);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function getCostPlaceholder(rawConfig) {
  const config = normalizeCurrencyConfig(rawConfig);
  const primary = config.denominations[0] || DEFAULT_CURRENCY_CONFIG.denominations[0];
  return config.decimals ? `15.50 ${primary.symbol}` : `15 ${primary.symbol}`;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseNumericToken(token, allowDecimals) {
  let clean = String(token || '').trim();
  if (!clean) return NaN;
  if (allowDecimals && /^\d+,\d{1,2}$/.test(clean)) {
    clean = clean.replace(',', '.');
  } else {
    clean = clean.replace(/,/g, '');
  }
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

/**
 * Parses an item cost string into integer base sub-units.
 * - For default D&D config (GP=100, SP=10, CP=1, decimals=false), returns value in CP.
 * - For decimal configs (e.g. Eurodollars, rate=1, decimals=true), returns value in cents (1 eb = 100).
 * Supports suffix ("15 gp", "12.50 eb", "25 Eurodollars"), prefix ("$12.50", "€$ 25"),
 * compound costs ("2 gp 5 sp"), and bare numbers ("25.50" -> primary denomination).
 */
export const parseCostToCp = (costStr, rawConfig) => {
  if (!costStr || typeof costStr !== 'string') return 0;
  const config = normalizeCurrencyConfig(rawConfig);
  if (!config.enabled) return 0;

  const trimmed = costStr.trim();
  if (!trimmed) return 0;

  const subScale = config.decimals ? 100 : 1;

  // Build lookup of unit aliases -> denomination (longest alias first)
  const unitEntries = [];
  const existingAliases = new Set();
  config.denominations.forEach((denom) => {
    const sym = denom.symbol.trim().toLowerCase();
    const name = denom.name.trim().toLowerCase();
    if (sym) {
      unitEntries.push({ alias: sym, rate: denom.rate });
      existingAliases.add(sym);
    }
    if (name && name !== sym) {
      unitEntries.push({ alias: name, rate: denom.rate });
      existingAliases.add(name);
    }
  });

  // Support standard D&D Platinum (pp = 10 gp) and Electrum (ep = 0.5 gp) when GP denomination is present
  const gpDenom = config.denominations.find(
    (d) => d.symbol.trim().toLowerCase() === 'gp' || d.name.trim().toLowerCase() === 'gold'
  );
  if (gpDenom) {
    if (!existingAliases.has('pp')) unitEntries.push({ alias: 'pp', rate: gpDenom.rate * 10 });
    if (!existingAliases.has('platinum')) unitEntries.push({ alias: 'platinum', rate: gpDenom.rate * 10 });
    if (gpDenom.rate >= 2) {
      if (!existingAliases.has('ep')) unitEntries.push({ alias: 'ep', rate: gpDenom.rate / 2 });
      if (!existingAliases.has('electrum')) unitEntries.push({ alias: 'electrum', rate: gpDenom.rate / 2 });
    }
  }

  unitEntries.sort((a, b) => b.alias.length - a.alias.length);

  const numberPattern = '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';

  if (unitEntries.length > 0) {
    const aliasPattern = unitEntries.map((u) => escapeRegExp(u.alias)).join('|');
    // Match either "<number> <unit>" or "<unit> <number>", ensuring we never match mid-number (e.g. after "10,")
    const combinedRegex = new RegExp(
      `(?<![\\d.,])(${numberPattern})\\s*(${aliasPattern})(?![a-z])|(${aliasPattern})\\s*(${numberPattern})(?![\\d.,])`,
      'gi'
    );

    let totalBase = 0;
    let matchedAny = false;
    let match;
    while ((match = combinedRegex.exec(trimmed)) !== null) {
      const rawNum = match[1] ?? match[4];
      const rawUnit = (match[2] ?? match[3] ?? '').toLowerCase();
      const entry = unitEntries.find((u) => u.alias === rawUnit);
      const numeric = parseNumericToken(rawNum, config.decimals);
      if (entry && !Number.isNaN(numeric)) {
        matchedAny = true;
        totalBase += Math.round(numeric * entry.rate * subScale);
      }
    }

    if (matchedAny) {
      return totalBase;
    }
  }

  // Fallback: bare number ("25", "1,500", or "25.50") uses the primary denomination
  const bareNumberRegex = new RegExp(`^${numberPattern}$`);
  if (bareNumberRegex.test(trimmed)) {
    const numeric = parseNumericToken(trimmed, config.decimals);
    if (!Number.isNaN(numeric) && config.denominations.length >= 1) {
      return Math.round(numeric * config.denominations[0].rate * subScale);
    }
  }

  return 0;
};

/**
 * Evaluates an item's unit cost against the campaign's currency configuration.
 * Distinguishes genuinely free items (empty, "0", "0 gp", "Free", or currency disabled)
 * from priced items (`unitCostCp > 0`) and unrecognized non-zero price strings (e.g. "Priceless"
 * or a mismatched currency unit) so priced items can never be bought for 0 gold.
 *
 * @returns {{ status: 'free' | 'priced' | 'unrecognized', unitCostCp: number }}
 */
export function resolveItemUnitCost(costStr, rawConfig) {
  const config = normalizeCurrencyConfig(rawConfig);
  if (!config.enabled) {
    return { status: 'free', unitCostCp: 0 };
  }
  if (costStr === null || costStr === undefined) {
    return { status: 'free', unitCostCp: 0 };
  }
  const trimmed = String(costStr).trim();
  if (!trimmed || /^(?:free|none|n\/a|-|—)$/i.test(trimmed)) {
    return { status: 'free', unitCostCp: 0 };
  }

  const unitCostCp = parseCostToCp(trimmed, config);
  if (unitCostCp > 0) {
    return { status: 'priced', unitCostCp };
  }

  // Only treat 0 as free when the string explicitly represents zero (contains digit 0 and no non-zero digits 1-9)
  if (/\d/.test(trimmed) && !/[1-9]/.test(trimmed)) {
    return { status: 'free', unitCostCp: 0 };
  }

  return { status: 'unrecognized', unitCostCp: 0 };
}

/**
 * Formats an integer base-unit cost back into a human-readable currency string
 * using the campaign's active currency denominations (e.g. 250 -> "2 GP 5 SP", 1250 -> "12.50 eb").
 */
export const formatCpToCost = (costInBaseUnits, rawConfig) => {
  const config = normalizeCurrencyConfig(rawConfig);
  const sortedDenoms = [...config.denominations].sort((a, b) => b.rate - a.rate);
  const smallestDenom = sortedDenoms[sortedDenoms.length - 1] || DEFAULT_CURRENCY_CONFIG.denominations[0];

  if (!Number.isFinite(costInBaseUnits) || costInBaseUnits <= 0) {
    return `0 ${smallestDenom.symbol}`;
  }

  const subScale = config.decimals ? 100 : 1;
  let remaining = Math.round(costInBaseUnits);
  const parts = [];

  sortedDenoms.forEach((denom, idx) => {
    const unitBase = denom.rate * subScale;
    const isSmallest = idx === sortedDenoms.length - 1;

    if (!isSmallest) {
      const wholeCount = Math.floor(remaining / unitBase);
      if (wholeCount > 0) {
        parts.push(`${wholeCount} ${denom.symbol}`);
        remaining -= wholeCount * unitBase;
      }
    } else if (config.decimals) {
      const val = roundCurrencyValue(remaining / unitBase, true);
      if (val > 0 || parts.length === 0) {
        parts.push(`${formatCurrencyAmount(val, true)} ${denom.symbol}`);
      }
      remaining = 0;
    } else {
      const count = Math.floor(remaining / unitBase);
      if (count > 0 || parts.length === 0) {
        parts.push(`${count} ${denom.symbol}`);
      }
      remaining -= count * unitBase;
    }
  });

  return parts.join(' ');
};

/**
 * Formats an item's cost string, scaling total cost by `quantity` when `quantity > 1`
 * (e.g. 2 potions at "50 gp" -> "100 GP (50 GP each)").
 * Preserves freeform non-numeric cost strings (e.g. "Priceless") unchanged.
 */
export function formatItemStackCost(rawCost, quantity = 1, rawConfig = null) {
  if (rawCost === null || rawCost === undefined || rawCost === '') return '';
  const trimmed = String(rawCost).trim();
  if (!trimmed) return '';

  const qty = Number(quantity) || 1;
  if (qty <= 1) {
    return String(rawCost);
  }

  const config = normalizeCurrencyConfig(rawConfig);
  if (config.enabled) {
    const unitCp = parseCostToCp(trimmed, config);
    if (unitCp > 0) {
      const totalCp = unitCp * qty;
      return `${formatCpToCost(totalCp, config)} (${formatCpToCost(unitCp, config)} each)`;
    }
  }

  // Fallback for custom units or when campaign currency is disabled (e.g. "2 gems" -> "6 gems (2 gems each)")
  const simpleMatch = trimmed.match(/^([^\d+-<>]*?)(\d+(?:[.,]\d{1,2})?)([^\d<>]*)$/);
  if (simpleMatch) {
    const [, prefix, numToken, suffix] = simpleMatch;
    const hasDecimals = /[.,]\d/.test(numToken);
    const unitNumeric = Number(numToken.replace(',', '.'));
    if (Number.isFinite(unitNumeric) && unitNumeric > 0) {
      const totalNumeric = Math.round(unitNumeric * qty * 100) / 100;
      const formattedTotal =
        hasDecimals && !Number.isInteger(totalNumeric)
          ? totalNumeric.toFixed(2)
          : String(totalNumeric);
      return `${prefix}${formattedTotal}${suffix} (${trimmed} each)`;
    }
  }

  return String(rawCost);
}

/**
 * Converts a wallet object ({ gp, sp, cp }) to integer base sub-units.
 */
export const walletToCp = (wallet, rawConfig) => {
  if (!wallet) return 0;
  const config = normalizeCurrencyConfig(rawConfig);
  const subScale = config.decimals ? 100 : 1;

  return config.denominations.reduce((sum, denom) => {
    const amount = Math.max(0, Number(wallet[denom.key]) || 0);
    return sum + Math.round(amount * denom.rate * subScale);
  }, 0);
};

/**
 * Deducts a base-unit cost from a wallet, making change across active denominations.
 * Returns a new wallet object ({ gp, sp, cp }) or null if insufficient funds.
 */
export const deductCurrency = (wallet, costInBaseUnits, rawConfig) => {
  const config = normalizeCurrencyConfig(rawConfig);
  const currentTotal = walletToCp(wallet, config);

  if (currentTotal < costInBaseUnits) return null;

  let remaining = currentTotal - costInBaseUnits;
  const subScale = config.decimals ? 100 : 1;

  // Sort active denominations from highest rate to lowest rate
  const sortedDenoms = [...config.denominations].sort((a, b) => b.rate - a.rate);
  const nextWallet = {
    gp: Number(wallet?.gp) || 0,
    sp: Number(wallet?.sp) || 0,
    cp: Number(wallet?.cp) || 0,
  };

  sortedDenoms.forEach((denom, idx) => {
    const unitBase = denom.rate * subScale;
    const isSmallest = idx === sortedDenoms.length - 1;

    if (!isSmallest) {
      const wholeCount = Math.floor(remaining / unitBase);
      nextWallet[denom.key] = wholeCount;
      remaining -= wholeCount * unitBase;
    } else if (config.decimals) {
      nextWallet[denom.key] = roundCurrencyValue(remaining / unitBase, true);
      remaining = 0;
    } else {
      const count = Math.floor(remaining / unitBase);
      nextWallet[denom.key] = count;
      remaining -= count * unitBase;
    }
  });

  // Zero out unused slots when campaign has fewer than 3 denominations
  const activeKeys = new Set(config.denominations.map((d) => d.key));
  ['gp', 'sp', 'cp'].forEach((key) => {
    if (!activeKeys.has(key)) {
      nextWallet[key] = 0;
    }
  });

  return nextWallet;
};
