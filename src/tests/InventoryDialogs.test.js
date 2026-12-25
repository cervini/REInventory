import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddItem from '../components/items/AddItem';
import InventorySettings from '../components/inventory/InventorySettings';
import { doc, getDoc, getDocs, writeBatch } from 'firebase/firestore';

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({ doc: jest.fn(), writeBatch: jest.fn(), getDoc: jest.fn(), getDocs: jest.fn(), collection: jest.fn() }));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('../components/icons/DynamicIcon', () => ({
  __esModule: true,
  default: ({ className }) => require('react').createElement('svg', { className }),
}));

const originalCrypto = Object.getOwnPropertyDescriptor(global, 'crypto');
let batch;

beforeEach(() => {
  Object.defineProperty(global, 'crypto', { configurable: true, value: { randomUUID: jest.fn(() => 'new-item') } });
  batch = { update: jest.fn(), set: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue(undefined) };
  writeBatch.mockReturnValue(batch);
  doc.mockImplementation((root, ...segments) => [typeof root === 'string' ? root : '', ...segments].filter(Boolean).join('/'));
});

afterAll(() => {
  if (originalCrypto) Object.defineProperty(global, 'crypto', originalCrypto);
  else delete global.crypto;
});

test('waits for item saving and blocks duplicate submission and dismissal', async () => {
  let finish;
  const onAddItem = jest.fn(() => new Promise(resolve => { finish = resolve; }));
  const onClose = jest.fn();
  const { container } = render(<AddItem onAddItem={onAddItem} onClose={onClose} />);
  userEvent.type(screen.getByLabelText('Item name'), 'Torch');
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  expect(onAddItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'new-item', name: 'Torch', w: 1, h: 1 }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(container.querySelector('.add-item__content').tagName).toBe('DIV');
  expect(container.querySelector('.add-item__fields')).toBeDisabled();
  fireEvent.submit(container.querySelector('form'));
  fireEvent.click(container.querySelector('.add-item'));
  expect(onAddItem).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('retains item input and allows retry after a failed save', async () => {
  const onAddItem = jest.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(true);
  const onClose = jest.fn();
  render(<AddItem onAddItem={onAddItem} onClose={onClose} />);
  userEvent.type(screen.getByLabelText('Item name'), 'Healing potion');
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(screen.getByLabelText('Item name')).toHaveValue('Healing potion');
  expect(onClose).not.toHaveBeenCalled();
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

const settings = {
  characterName: 'Lyra', totalMaxWeight: 80, weightUnit: 'lbs',
  containers: { pack: { id: 'pack', name: 'Backpack', gridWidth: 8, gridHeight: 5, x: -12, y: 32, gridItems: [{ id: 'torch', x: 0, y: 0, w: 1, h: 1 }], trayItems: [] } },
};

test('keeps saved capacity when switching units and updates only bag metadata', async () => {
  const onClose = jest.fn();
  render(<InventorySettings campaignId="preview" userId="player" currentSettings={settings} onClose={onClose} />);
  expect(screen.getByLabelText('Maximum weight')).toHaveValue(80);
  userEvent.selectOptions(screen.getByLabelText('Weight unit'), 'kg');
  expect(screen.getByLabelText('Maximum weight').valueAsNumber).toBeCloseTo(36.28736, 4);
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  const inventoryWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/player'))[1];
  expect(inventoryWrite.totalMaxWeight).toBeCloseTo(80, 6);
  const bagWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/pack'))[1];
  expect(bagWrite).toEqual({ name: 'Backpack', gridWidth: 8, gridHeight: 5, trackWeight: true, order: 0 });
});

test('character saving prevents dismissal and retains a failed draft', async () => {
  let rejectSave;
  batch.commit.mockImplementation(() => new Promise((resolve, reject) => { rejectSave = reject; }));
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const onClose = jest.fn();
  const { container } = render(<InventorySettings campaignId="preview" userId="player" currentSettings={settings} onClose={onClose} />);
  userEvent.clear(screen.getByLabelText('Character name'));
  userEvent.type(screen.getByLabelText('Character name'), 'Lyra Stormwarden');
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  fireEvent.submit(container.querySelector('form'));
  fireEvent.click(container.querySelector('.inventory-settings'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(batch.commit).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  expect(container.querySelector('.inventory-settings__content').tagName).toBe('DIV');
  expect(container.querySelector('.inventory-settings__fields')).toBeDisabled();
  await act(async () => rejectSave(new Error('Offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings');
  expect(screen.getByLabelText('Character name')).toHaveValue('Lyra Stormwarden');
  batch.commit.mockResolvedValueOnce(undefined);
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  consoleError.mockRestore();
});

test('bag deletion requires confirmation and remains a draft until saving', async () => {
  render(<InventorySettings campaignId="preview" userId="player" currentSettings={settings} onClose={jest.fn()} />);
  userEvent.click(screen.getByRole('button', { name: 'Delete Backpack' }));
  expect(screen.getByRole('alert')).toHaveTextContent('permanently deleted when you save');
  expect(batch.delete).not.toHaveBeenCalled();
  userEvent.click(screen.getByRole('button', { name: 'Delete bag' }));
  expect(screen.queryByRole('textbox', { name: 'Bag name: Backpack' })).not.toBeInTheDocument();
  expect(batch.delete).not.toHaveBeenCalled();
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(batch.commit).toHaveBeenCalledTimes(1));
  expect(batch.delete).toHaveBeenCalledWith('campaigns/preview/inventories/player/containers/pack');
});

test('DM settings omit irrelevant capacity, bag, and leave controls', () => {
  render(<InventorySettings campaignId="preview" userId="dm" currentSettings={settings} onClose={jest.fn()} isDMInventory />);
  expect(screen.getByRole('dialog', { name: 'DM Workspace Settings' })).toBeInTheDocument();
  expect(screen.getByLabelText('Workspace name')).toHaveValue('Lyra');
  expect(screen.queryByLabelText('Maximum weight')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add bag' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Allow DM to edit character')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Campaign membership' })).not.toBeInTheDocument();
});

test('players can opt in or out of DM character editing, while the DM cannot see or alter that option or leave on their behalf', async () => {
  const onClose = jest.fn();
  const { unmount } = render(
    <InventorySettings
      campaignId="preview"
      campaign={{ id: 'preview', dmId: 'dm', allowDMEditCharacters: true }}
      viewerId="player"
      userId="player"
      currentSettings={{ ...settings, ownerId: 'player' }}
      onClose={onClose}
    />
  );

  // Player sees effective campaign default (checked) and can opt out
  const dmToggle = screen.getByLabelText('Allow DM to edit character');
  expect(dmToggle).toBeChecked();
  expect(screen.getByRole('button', { name: 'Campaign membership' })).toBeInTheDocument();

  userEvent.click(dmToggle);
  expect(dmToggle).not.toBeChecked();
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  const playerWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/player'))[1];
  expect(playerWrite.allowDMEdit).toBe(false);
  unmount();

  // Now render as DM editing a player who opted in: DM can edit name/bags/capacity,
  // but cannot see/change "Allow DM to edit character" or "Campaign membership"
  batch.update.mockClear();
  const onDMClose = jest.fn();
  render(
    <InventorySettings
      campaignId="preview"
      campaign={{ id: 'preview', dmId: 'dm', allowDMEditCharacters: false }}
      viewerId="dm"
      userId="player"
      currentSettings={{ ...settings, ownerId: 'player', allowDMEdit: true }}
      onClose={onDMClose}
    />
  );

  expect(screen.queryByLabelText('Allow DM to edit character')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Campaign membership' })).not.toBeInTheDocument();

  userEvent.clear(screen.getByLabelText('Character name'));
  userEvent.type(screen.getByLabelText('Character name'), 'Lyra the Brave');
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(onDMClose).toHaveBeenCalledTimes(1));
  const dmWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/player'))[1];
  expect(dmWrite.characterName).toBe('Lyra the Brave');
  expect(dmWrite).not.toHaveProperty('allowDMEdit');
});

test('shows DM-locked notice and disables character settings for players while allowing Leave Campaign and full DM editing', async () => {
  const lockedCampaign = {
    id: 'preview',
    dmId: 'dm',
    allowDMEditCharacters: true,
    lockPlayerCharacterSettings: true,
  };
  const onLeaveCampaign = jest.fn();
  const onPlayerClose = jest.fn();
  getDoc.mockResolvedValue({
    data: () => ({
      players: ['dm', 'player'],
      layout: { order: ['dm', 'player'], visible: { dm: true, player: true } },
    }),
  });
  getDocs.mockResolvedValue({
    forEach: (cb) => cb({ ref: 'campaigns/preview/inventories/player/containers/pack' }),
  });

  const { container, unmount } = render(
    <InventorySettings
      campaignId="preview"
      campaign={lockedCampaign}
      viewerId="player"
      userId="player"
      currentSettings={{ ...settings, ownerId: 'player' }}
      onClose={onPlayerClose}
      onLeaveCampaign={onLeaveCampaign}
    />
  );

  // Player is explicitly told why they cannot change settings (because of a setting the DM set)
  const lockNotice = screen.getByRole('status', { name: 'Character settings are locked by the DM' });
  expect(lockNotice).toHaveTextContent(/locked by the DM/i);
  expect(lockNotice).toHaveTextContent(/setting set by your DM/i);

  // Editable fields and bag actions are locked/hidden
  expect(container.querySelector('.inventory-settings__fields')).toBeDisabled();
  expect(screen.getByLabelText('Character name')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Add bag' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete Backpack' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Allow DM to edit character')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();

  // Submitting the form directly is blocked and makes no Firestore writes
  fireEvent.submit(container.querySelector('form'));
  expect(batch.commit).not.toHaveBeenCalled();

  // Player can still open Campaign membership and leave the campaign
  userEvent.click(screen.getByRole('button', { name: 'Campaign membership' }));
  userEvent.click(screen.getByRole('button', { name: 'Leave campaign' }));
  userEvent.click(screen.getByRole('button', { name: 'Leave campaign' }));

  await waitFor(() => expect(onLeaveCampaign).toHaveBeenCalledTimes(1));
  expect(batch.delete).toHaveBeenCalledWith('campaigns/preview/inventories/player/containers/pack');
  expect(batch.delete).toHaveBeenCalledWith('campaigns/preview/inventories/player');
  unmount();

  // DM opening the same character can still edit and save everything
  batch.commit.mockClear();
  batch.update.mockClear();
  const onDMClose = jest.fn();
  render(
    <InventorySettings
      campaignId="preview"
      campaign={lockedCampaign}
      viewerId="dm"
      userId="player"
      currentSettings={{ ...settings, ownerId: 'player', allowDMEdit: false }}
      onClose={onDMClose}
    />
  );

  expect(screen.queryByText(/locked by the DM/i)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Character name')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Add bag' })).toBeEnabled();
  userEvent.clear(screen.getByLabelText('Character name'));
  userEvent.type(screen.getByLabelText('Character name'), 'DM Assigned Hero');
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(onDMClose).toHaveBeenCalledTimes(1));
  const dmWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/player'))[1];
  expect(dmWrite.characterName).toBe('DM Assigned Hero');
});

test('closing the icon picker with Escape keeps the item draft open', () => {
  const onClose = jest.fn();
  render(<AddItem onAddItem={jest.fn()} onClose={onClose} />);
  userEvent.type(screen.getByLabelText('Item name'), 'Torch');
  userEvent.click(screen.getByRole('button', { name: 'Choose item icon' }));
  expect(screen.getByRole('dialog', { name: 'Choose an Icon' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Choose an Icon' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Item name')).toHaveValue('Torch');
  expect(onClose).not.toHaveBeenCalled();
});

test('editing an enchanted item does not apply its bonus a second time', async () => {
  const onAddItem = jest.fn().mockResolvedValue(true);
  render(<AddItem onAddItem={onAddItem} onClose={jest.fn()} itemToEdit={{ item: { id: 'armor', name: 'Chain mail +1', type: 'Armor', w: 2, h: 3, rarity: 'Rare', armorStats: { armorClass: '17', armorType: 'Heavy' } } }} />);
  expect(screen.getByLabelText('Armor class (AC)')).toHaveValue('17');
  userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(onAddItem).toHaveBeenCalled());
  expect(onAddItem).toHaveBeenCalledWith(expect.objectContaining({ rarity: 'Rare', armorStats: expect.objectContaining({ armorClass: '17' }) }));
});

test('creating new enchanted armor applies the +N AC bonus once and adjusts cleanly when renamed', () => {
  render(<AddItem onAddItem={jest.fn()} onClose={jest.fn()} />);
  userEvent.selectOptions(screen.getByLabelText('Type'), 'Armor');
  const acInput = screen.getByLabelText('Armor class (AC)');
  const nameInput = screen.getByLabelText('Item name');

  userEvent.type(acInput, '14');
  userEvent.type(nameInput, 'Chain +1');
  expect(acInput).toHaveValue('15');

  // Editing the name while keeping +1 must not add +1 again
  fireEvent.change(nameInput, { target: { value: 'Chainmail +1' } });
  expect(acInput).toHaveValue('15');

  // Upgrading +1 -> +2 adds only the +1 delta (14 + 2 = 16)
  fireEvent.change(nameInput, { target: { value: 'Chainmail +2' } });
  expect(acInput).toHaveValue('16');

  // Removing the +2 suffix reverts AC back to base 14
  fireEvent.change(nameInput, { target: { value: 'Chainmail' } });
  expect(acInput).toHaveValue('14');
});

test('traps keyboard focus and restores the trigger after closing', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const { unmount } = render(<AddItem onAddItem={jest.fn()} onClose={jest.fn()} />);
  expect(screen.getByLabelText('Item name')).toHaveFocus();
  userEvent.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Close item editor' })).toHaveFocus();
  userEvent.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Create Item' })).toHaveFocus();
  userEvent.tab();
  expect(screen.getByRole('button', { name: 'Close item editor' })).toHaveFocus();
  unmount();
  expect(trigger).toHaveFocus();
  trigger.remove();
});

test('a handled save failure also keeps the item draft open', async () => {
  const onClose = jest.fn();
  render(<AddItem onAddItem={jest.fn().mockResolvedValue(false)} onClose={onClose} />);
  userEvent.type(screen.getByLabelText('Item name'), 'Torch');
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(onClose).not.toHaveBeenCalled();
});

test('AddItem displays and normalizes item weights in the viewer weight unit without rounding untouched edits', async () => {
  const onAddNew = jest.fn().mockResolvedValue(true);
  const { unmount } = render(<AddItem onAddItem={onAddNew} onClose={jest.fn()} weightUnit="kg" />);

  userEvent.type(screen.getByLabelText('Item name'), 'Iron Ingot');
  userEvent.type(screen.getByLabelText('Weight (kg)'), '2');
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));

  await waitFor(() => expect(onAddNew).toHaveBeenCalledTimes(1));
  expect(onAddNew).toHaveBeenCalledWith(expect.objectContaining({ name: 'Iron Ingot', weight: '2 kg' }));
  unmount();

  const onSaveEdit = jest.fn().mockResolvedValue(true);
  render(
    <AddItem
      onAddItem={onSaveEdit}
      onClose={jest.fn()}
      weightUnit="kg"
      itemToEdit={{ item: { id: 'sword-1', name: 'Longsword', type: 'Weapon', w: 1, h: 3, weight: '3 lbs' } }}
    />
  );

  // Shows converted weight in kg, and preserves exact original "3 lbs" if untouched
  expect(screen.getByLabelText('Weight (kg)')).toHaveValue('1.36 kg');
  userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(onSaveEdit).toHaveBeenCalledTimes(1));
  expect(onSaveEdit).toHaveBeenCalledWith(expect.objectContaining({ weight: '3 lbs' }));
});

test('InventorySettings inherits campaign default weight unit until customized by the character', async () => {
  const onClose = jest.fn();
  render(
    <InventorySettings
      campaignId="preview"
      campaign={{ id: 'preview', dmId: 'dm', defaultWeightUnit: 'kg' }}
      viewerId="player"
      userId="player"
      currentSettings={{ ...settings, ownerId: 'player', weightUnit: 'lbs' }}
      onClose={onClose}
    />
  );

  // Uncustomized character inherits campaign default 'kg'
  expect(screen.getByLabelText('Weight unit')).toHaveValue('kg');
  expect(screen.getByLabelText('Maximum weight').valueAsNumber).toBeCloseTo(36.28736, 4);

  // Switching explicitly to lbs marks weightUnitCustomized: true
  userEvent.selectOptions(screen.getByLabelText('Weight unit'), 'lbs');
  expect(screen.getByLabelText('Maximum weight').valueAsNumber).toBeCloseTo(80, 4);
  userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  const inventoryWrite = batch.update.mock.calls.find(([reference]) => reference.endsWith('/player'))[1];
  expect(inventoryWrite).toEqual(expect.objectContaining({ weightUnit: 'lbs', weightUnitCustomized: true }));
});

test('AddItem shows "Save to my custom items" only when onSaveToCompendium is provided and saves only after inventory success', async () => {
  const { unmount } = render(<AddItem onAddItem={jest.fn()} onClose={jest.fn()} />);
  expect(screen.queryByLabelText('Save to my custom items')).not.toBeInTheDocument();
  unmount();

  const onAddItem = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const onSaveToCompendium = jest.fn().mockResolvedValue(true);
  const onClose = jest.fn();

  render(<AddItem onAddItem={onAddItem} onSaveToCompendium={onSaveToCompendium} onClose={onClose} />);

  userEvent.type(screen.getByLabelText('Item name'), 'Sunblade');
  const compendiumToggle = screen.getByLabelText('Save to my custom items');
  expect(compendiumToggle).not.toBeChecked();
  userEvent.click(compendiumToggle);
  expect(compendiumToggle).toBeChecked();

  // First attempt fails inventory save -> must not write duplicate to compendium yet
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(onSaveToCompendium).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();

  // Retry succeeds -> saves to inventory AND custom compendium, then closes
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(onSaveToCompendium).toHaveBeenCalledTimes(1);
  expect(onSaveToCompendium).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sunblade' }));
});