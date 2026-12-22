import { generateItemTooltip, getColorForItemType, itemTypeOptions } from '../utils/itemUtils';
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