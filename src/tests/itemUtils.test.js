import { buildCompendiumItem, generateItemTooltip, getColorForItemType, itemTypeOptions } from '../utils/itemUtils';
import { formatCpToCost, formatItemStackCost, parseCostToCp, resolveItemUnitCost } from '../utils/currencyUtils';
import {
  formatItemWeight,
  KG_TO_LBS,
  normalizeEnteredItemWeight,
  parseItemWeightToLbs,
  resolveCharacterWeightUnit,
  resolveViewerWeightUnit,
} from '../utils/weightUtils';

test('maps every item type and falls back for unknown types', () => {
  itemTypeOptions.forEach(({ type, color }) => {
    expect(getColorForItemType(type)).toBe(color);
  });
  expect(getColorForItemType('Unknown')).toBe('item-type--other');
});

test('escapes user-controlled tooltip text while preserving trusted markup', () => {
  const payload = `<img src=x onerror=alert('unsafe')>&"`;
  const item = {
    name: payload,
    rarity: payload,
    type: 'Weapon',
    weight: payload,
    cost: payload,
    description: payload,
    weaponStats: { damage: payload, damageType: payload, properties: payload },
    magicProperties: payload,
    magicPropertiesVisible: true,
  };

  const html = generateItemTooltip(item);
  expect(html).toContain('class="item-tooltip"');
  expect(html).toContain('&lt;img src=x onerror=alert(&#39;unsafe&#39;)&gt;&amp;&quot;');
  expect(html).not.toContain(payload);
  expect(html).not.toContain('<img');
});

test('only reveals hidden magic properties to the DM', () => {
  const item = { name: 'Amulet', magicProperties: 'Secret', magicPropertiesVisible: false };

  expect(generateItemTooltip(item)).not.toContain('Secret');
  expect(generateItemTooltip(item, true)).toContain('Secret');
});

test('converts item weights between lbs and kg for tooltips and encumbrance while preserving custom text', () => {
  expect(formatItemWeight('3 lbs', 'kg')).toBe('1.36 kg');
  expect(formatItemWeight('3', 'kg')).toBe('1.36 kg');
  expect(formatItemWeight('3 lbs', 'lbs')).toBe('3 lbs');
  expect(formatItemWeight('1/4 lb', 'lbs')).toBe('0.25 lbs');
  expect(formatItemWeight('1/4 lb', 'kg')).toBe('0.11 kg');
  expect(formatItemWeight('2 kg', 'kg')).toBe('2 kg');
  expect(formatItemWeight('2 kg', 'lbs')).toBe('4.41 lbs');
  expect(formatItemWeight('500 g', 'kg')).toBe('0.5 kg');
  expect(formatItemWeight('Negligible', 'kg')).toBe('Negligible');

  expect(parseItemWeightToLbs('3 lbs')).toBe(3);
  expect(parseItemWeightToLbs('1/4 lb')).toBe(0.25);
  expect(parseItemWeightToLbs('2 kg')).toBeCloseTo(2 * KG_TO_LBS, 6);

  expect(normalizeEnteredItemWeight('2', 'kg')).toBe('2 kg');
  expect(normalizeEnteredItemWeight('2', 'lbs')).toBe('2 lbs');
  expect(normalizeEnteredItemWeight('3 lbs', 'kg')).toBe('3 lbs');

  const sword = { name: 'Longsword', type: 'Weapon', weight: '3 lbs' };
  expect(generateItemTooltip(sword, false, 'kg')).toContain('1.36 kg');
  expect(generateItemTooltip(sword, false, 'lbs')).toContain('3 lbs');

  const arrows = { name: 'Arrows', type: 'Ammunition', weight: '1 kg', stackable: true, quantity: 10 };
  expect(generateItemTooltip(arrows, false, 'kg')).toContain('10 kg (1 kg each)');
  expect(generateItemTooltip(arrows, false, 'lbs')).toContain('22.05 lbs (2.2 lbs each)');
});

test('resolves campaign default weight unit for DM and uncustomized characters, and honors per-character overrides', () => {
  const kgCampaign = { id: 'c1', dmId: 'dm', defaultWeightUnit: 'kg' };
  const inventories = {
    dm: { ownerId: 'dm', characterName: 'DM' },
    pDefault: { ownerId: 'pDefault', characterName: 'Aria', weightUnit: 'lbs' },
    pLbsOverride: { ownerId: 'pLbsOverride', characterName: 'Bram', weightUnit: 'lbs', weightUnitCustomized: true },
  };

  expect(resolveCharacterWeightUnit(inventories.pDefault, kgCampaign)).toBe('kg');
  expect(resolveCharacterWeightUnit(inventories.pLbsOverride, kgCampaign)).toBe('lbs');

  expect(resolveViewerWeightUnit({ user: { uid: 'dm' }, inventories, campaign: kgCampaign })).toBe('kg');
  expect(resolveViewerWeightUnit({ user: { uid: 'pDefault' }, inventories, campaign: kgCampaign })).toBe('kg');
  expect(resolveViewerWeightUnit({ user: { uid: 'pLbsOverride' }, inventories, campaign: kgCampaign })).toBe('lbs');
});

test('scales item stack costs in currency helpers and tooltips across currency configs', () => {
  expect(parseCostToCp('2')).toBe(200);
  expect(formatCpToCost(250)).toBe('2 GP 5 SP');
  expect(formatItemStackCost('2 gp', 1)).toBe('2 gp');
  expect(formatItemStackCost('2 gp', 2)).toBe('4 GP (2 GP each)');
  expect(formatItemStackCost('2', 2)).toBe('4 GP (2 GP each)');
  expect(formatItemStackCost('5 sp', 3)).toBe('1 GP 5 SP (5 SP each)');

  const euroConfig = {
    enabled: true,
    decimals: true,
    denominations: [{ key: 'gp', name: 'Eurodollars', symbol: 'eb', rate: 1, color: 'gold' }],
  };
  expect(formatItemStackCost('12.50 eb', 3, euroConfig)).toBe('37.50 eb (12.50 eb each)');

  const disabledConfig = { enabled: false, decimals: false, denominations: [] };
  expect(formatItemStackCost('2 gems', 3, disabledConfig)).toBe('6 gems (2 gems each)');
  expect(formatItemStackCost('Priceless', 4)).toBe('Priceless');

  const stackedPotions = { name: 'Potion', type: 'Potion', cost: '2 gp', stackable: true, quantity: 2 };
  expect(generateItemTooltip(stackedPotions, false, 'lbs')).toContain('4 GP (2 GP each)');
});

test('parses thousands-separated and platinum/electrum costs and distinguishes free vs unrecognized prices', () => {
  expect(parseCostToCp('1,500 gp')).toBe(150000);
  expect(parseCostToCp('10,000 gp')).toBe(1000000);
  expect(parseCostToCp('1,500')).toBe(150000);
  expect(parseCostToCp('10 pp')).toBe(10000);
  expect(parseCostToCp('5 ep')).toBe(250);

  expect(resolveItemUnitCost('')).toEqual({ status: 'free', unitCostCp: 0 });
  expect(resolveItemUnitCost('0 gp')).toEqual({ status: 'free', unitCostCp: 0 });
  expect(resolveItemUnitCost('Free')).toEqual({ status: 'free', unitCostCp: 0 });
  expect(resolveItemUnitCost('10,000 gp')).toEqual({ status: 'priced', unitCostCp: 1000000 });
  expect(resolveItemUnitCost('Priceless')).toEqual({ status: 'unrecognized', unitCostCp: 0 });

  const capsConfig = {
    enabled: true,
    decimals: false,
    denominations: [{ key: 'gp', name: 'Bottle Caps', symbol: 'caps', rate: 1, color: 'gold' }],
  };
  expect(resolveItemUnitCost('50 gp', capsConfig)).toEqual({ status: 'unrecognized', unitCostCp: 0 });
});

test('buildCompendiumItem strips grid positions, instance notes, and unrevealed DM secrets for players', () => {
  const cursedBlade = {
    id: 'inv-1',
    name: '  Whispering Blade  ',
    type: 'Weapon',
    w: 1,
    h: 3,
    x: 4,
    y: 2,
    stackable: false,
    quantity: 3,
    cost: '250 gp',
    weight: '3 lbs',
    rarity: 'Rare',
    attunement: 'Yes',
    description: 'An obsidian short sword.',
    weaponStats: { damage: '1d6 + 1', damageType: 'Piercing', properties: 'Finesse' },
    magicProperties: 'Cursed: whispers to nearby fiends.',
    magicPropertiesVisible: false,
    note: 'Found in crypt',
    dmNote: 'Belongs to Lord Vane',
    icon: 'broadsword',
  };

  const playerSaved = buildCompendiumItem(cursedBlade, { isDM: false, createId: () => 'comp-player' });
  expect(playerSaved).toEqual({
    id: 'comp-player',
    name: 'Whispering Blade',
    type: 'Weapon',
    w: 1,
    h: 3,
    stackable: false,
    maxStack: null,
    quantity: 1,
    cost: '250 gp',
    weight: '3 lbs',
    rarity: 'Rare',
    attunement: 'Yes',
    description: 'An obsidian short sword.',
    weaponStats: { damage: '1d6 + 1', damageType: 'Piercing', properties: 'Finesse' },
    magicProperties: '',
    magicPropertiesVisible: false,
    icon: 'broadsword',
  });
  expect(playerSaved).not.toHaveProperty('x');
  expect(playerSaved).not.toHaveProperty('y');
  expect(playerSaved).not.toHaveProperty('note');
  expect(playerSaved).not.toHaveProperty('dmNote');

  const dmSaved = buildCompendiumItem(cursedBlade, { isDM: true, createId: () => 'comp-dm' });
  expect(dmSaved.magicProperties).toBe('Cursed: whispers to nearby fiends.');
  expect(dmSaved.magicPropertiesVisible).toBe(false);

  const revealedPlayerSaved = buildCompendiumItem(
    { ...cursedBlade, magicPropertiesVisible: true },
    { isDM: false, createId: () => 'comp-revealed' }
  );
  expect(revealedPlayerSaved.magicProperties).toBe('Cursed: whispers to nearby fiends.');
  expect(revealedPlayerSaved.magicPropertiesVisible).toBe(true);
});