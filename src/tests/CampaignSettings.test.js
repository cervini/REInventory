import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { doc, updateDoc } from 'firebase/firestore';
import CampaignSettings from '../components/campaign/CampaignSettings';
import Wallet from '../components/inventory/Wallet';
import {
  DEFAULT_CURRENCY_CONFIG,
  deductCurrency,
  parseCostToCp,
  walletToCp,
} from '../utils/currencyUtils';

const mockUpdateCurrency = jest.fn();

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts) => ({ path: parts.map((p) => p?.path || p).join('/') })),
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  getDocs: jest.fn(),
  updateDoc: jest.fn(),
  writeBatch: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('../stores/useCampaignStore', () => ({
  useCampaignStore: () => ({ updateCurrency: mockUpdateCurrency }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  delete document.documentElement.dataset.campaignTheme;
  doc.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  updateDoc.mockResolvedValue();
  mockUpdateCurrency.mockResolvedValue();
});

afterEach(() => {
  delete document.documentElement.dataset.campaignTheme;
});

test('preserves saved defaultBackpackSize instead of resetting to 10x5', async () => {
  const onClose = jest.fn();
  render(
    <CampaignSettings
      campaign={{ id: 'camp-1', name: 'Curse of Strahd', defaultBackpackSize: { width: 12, height: 8 } }}
      onClose={onClose}
    />
  );

  expect(screen.getByLabelText('Width')).toHaveValue(12);
  expect(screen.getByLabelText('Height')).toHaveValue(8);

  userEvent.clear(screen.getByLabelText('Campaign Name'));
  userEvent.type(screen.getByLabelText('Campaign Name'), '  Barovia  ');
  userEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1' },
      {
        name: 'Barovia',
        theme: 'fantasy',
        defaultBackpackSize: { width: 12, height: 8 },
        defaultWeightUnit: 'lbs',
        currencyConfig: DEFAULT_CURRENCY_CONFIG,
      }
    )
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('selects, live-previews, reverts on cancel, and saves a campaign theme', async () => {
  const onClose = jest.fn();
  const { unmount } = render(
    <CampaignSettings
      campaign={{ id: 'camp-vtm', name: 'Chicago by Night', theme: 'vampire', defaultBackpackSize: { width: 10, height: 5 } }}
      onClose={onClose}
    />
  );

  expect(document.documentElement.dataset.campaignTheme).toBe('vampire');

  userEvent.click(screen.getByRole('radio', { name: /Cyberpunk \/ Neon/i }));
  expect(document.documentElement.dataset.campaignTheme).toBe('cyberpunk');

  userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.documentElement.dataset.campaignTheme).toBe('vampire');
  expect(updateDoc).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
  unmount();

  const onSaveClose = jest.fn();
  render(
    <CampaignSettings
      campaign={{ id: 'camp-vtm', name: 'Chicago by Night', theme: 'vampire' }}
      onClose={onSaveClose}
    />
  );
  userEvent.click(screen.getByRole('radio', { name: /Space Opera/i }));
  userEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'campaigns/camp-vtm' },
      expect.objectContaining({
        name: 'Chicago by Night',
        theme: 'space',
        defaultBackpackSize: { width: 10, height: 5 },
      })
    )
  );
  expect(document.documentElement.dataset.campaignTheme).toBe('space');
});

test('configures single decimal currency (Eurodollars) and party layout in unified CampaignSettings', async () => {
  const onClose = jest.fn();
  render(
    <CampaignSettings
      campaign={{
        id: 'camp-cyber',
        name: 'Night City',
        dmId: 'dm-1',
        players: ['dm-1', 'p-1'],
        layout: { order: ['dm-1', 'p-1'], visible: { 'dm-1': true, 'p-1': true }, lootEnabled: true },
      }}
      inventories={{ 'p-1': { characterName: 'V' } }}
      onClose={onClose}
    />
  );

  // Switch to Currency tab and apply Eurodollars preset, then customize symbol to €$
  userEvent.click(screen.getByRole('tab', { name: /Currency/i }));
  userEvent.click(screen.getByRole('button', { name: 'Eurodollars (eb)' }));
  expect(screen.getByLabelText('Coin 1 name')).toHaveValue('Eurodollars');
  expect(screen.getByLabelText(/Allow decimal amounts/i)).toBeChecked();

  userEvent.clear(screen.getByLabelText('Coin 1 symbol'));
  userEvent.type(screen.getByLabelText('Coin 1 symbol'), '€$');

  // Switch to Party & Layout tab and toggle shared loot pile off and DM character editing on
  userEvent.click(screen.getByRole('tab', { name: /Party & Layout/i }));
  expect(screen.getByRole('checkbox', { name: /Allow DM to edit player characters/i })).not.toBeChecked();
  userEvent.click(screen.getByRole('checkbox', { name: /Shared loot pile/i }));
  userEvent.click(screen.getByRole('checkbox', { name: /Allow DM to edit player characters/i }));

  userEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'campaigns/camp-cyber' },
      expect.objectContaining({
        name: 'Night City',
        'layout.lootEnabled': false,
        allowDMEditCharacters: true,
        currencyConfig: {
          enabled: true,
          decimals: true,
          denominations: [
            { key: 'gp', name: 'Eurodollars', symbol: '€$', rate: 1, color: 'gold' },
          ],
        },
      })
    )
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('toggling player character settings lock automatically enables DM editing and clears cleanly when DM editing is turned off', async () => {
  const onClose = jest.fn();
  const { unmount } = render(
    <CampaignSettings
      campaign={{
        id: 'camp-lock',
        name: 'Iron Rules',
        dmId: 'dm-1',
        players: ['dm-1', 'p-1'],
        layout: { order: ['dm-1', 'p-1'], visible: { 'dm-1': true, 'p-1': true }, lootEnabled: true },
      }}
      onClose={onClose}
    />
  );

  userEvent.click(screen.getByRole('tab', { name: /Party & Layout/i }));
  const dmEditCheckbox = screen.getByRole('checkbox', { name: /Allow DM to edit player characters/i });
  const lockPlayersCheckbox = screen.getByRole('checkbox', { name: /Prevent players from changing character settings/i });

  expect(dmEditCheckbox).not.toBeChecked();
  expect(lockPlayersCheckbox).not.toBeChecked();

  // Checking "Prevent players from changing character settings" auto-enables DM editing
  userEvent.click(lockPlayersCheckbox);
  expect(lockPlayersCheckbox).toBeChecked();
  expect(dmEditCheckbox).toBeChecked();

  userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'campaigns/camp-lock' },
      expect.objectContaining({
        allowDMEditCharacters: true,
        lockPlayerCharacterSettings: true,
      })
    )
  );
  unmount();

  // Unchecking DM editing on an already-locked campaign also unlocks player character settings
  updateDoc.mockClear();
  render(
    <CampaignSettings
      campaign={{
        id: 'camp-lock',
        name: 'Iron Rules',
        dmId: 'dm-1',
        allowDMEditCharacters: true,
        lockPlayerCharacterSettings: true,
        players: ['dm-1', 'p-1'],
        layout: { order: ['dm-1', 'p-1'], visible: { 'dm-1': true, 'p-1': true }, lootEnabled: true },
      }}
      onClose={jest.fn()}
    />
  );

  userEvent.click(screen.getByRole('tab', { name: /Party & Layout/i }));
  const dmEditLocked = screen.getByRole('checkbox', { name: /Allow DM to edit player characters/i });
  const lockPlayersLocked = screen.getByRole('checkbox', { name: /Prevent players from changing character settings/i });
  expect(dmEditLocked).toBeChecked();
  expect(lockPlayersLocked).toBeChecked();

  userEvent.click(dmEditLocked);
  expect(dmEditLocked).not.toBeChecked();
  expect(lockPlayersLocked).not.toBeChecked();

  userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'campaigns/camp-lock' },
      expect.objectContaining({
        allowDMEditCharacters: false,
        lockPlayerCharacterSettings: false,
      })
    )
  );
});

test('falls back to 10x5 when defaultBackpackSize is missing and rejects out-of-bounds dimensions', () => {
  render(<CampaignSettings campaign={{ id: 'camp-1', name: 'Lost Mines' }} onClose={jest.fn()} />);

  expect(screen.getByLabelText('Width')).toHaveValue(10);
  expect(screen.getByLabelText('Height')).toHaveValue(5);

  userEvent.clear(screen.getByLabelText('Width'));
  userEvent.type(screen.getByLabelText('Width'), '500');
  userEvent.click(screen.getByRole('button', { name: 'Save' }));

  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('between 1 and 50'));
  expect(updateDoc).not.toHaveBeenCalled();

  jest.clearAllMocks();
  userEvent.clear(screen.getByLabelText('Width'));
  userEvent.type(screen.getByLabelText('Width'), '0');
  userEvent.click(screen.getByRole('button', { name: 'Save' }));

  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('between 1 and 50'));
  expect(updateDoc).not.toHaveBeenCalled();
});

describe('custom currency math & Wallet component', () => {
  const eurodollarConfig = {
    enabled: true,
    decimals: true,
    denominations: [{ key: 'gp', name: 'Eurodollars', symbol: 'eb', rate: 1, color: 'gold' }],
  };

  test('parses and deducts single decimal currency without floating-point drift', () => {
    expect(parseCostToCp('19.99 eb', eurodollarConfig)).toBe(1999);
    expect(parseCostToCp('19,99 Eurodollars', eurodollarConfig)).toBe(1999);
    expect(parseCostToCp('25.5', eurodollarConfig)).toBe(2550);

    const wallet = { gp: 50, sp: 0, cp: 0 };
    expect(walletToCp(wallet, eurodollarConfig)).toBe(5000);

    const afterPurchase = deductCurrency(wallet, 1999, eurodollarConfig);
    expect(afterPurchase).toEqual({ gp: 30.01, sp: 0, cp: 0 });
  });

  test('Wallet renders single decimal currency, edits decimals, and hides when disabled', async () => {
    const { rerender } = render(
      <Wallet
        campaignId="camp-cyber"
        inventoryId="p-1"
        currency={{ gp: 125.5, sp: 0, cp: 0 }}
        currencyConfig={eurodollarConfig}
        canEdit={true}
      />
    );

    expect(screen.getByRole('button', { name: '125.50 eb' })).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: '125.50 eb' }));

    expect(screen.getByRole('heading', { name: 'Eurodollars' })).toBeInTheDocument();
    const input = screen.getByLabelText('Eurodollars (eb)');
    userEvent.clear(input);
    userEvent.type(input, '240.75');
    userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockUpdateCurrency).toHaveBeenCalledWith('camp-cyber', 'p-1', {
        gp: 240.75,
        sp: 0,
        cp: 0,
      })
    );

    rerender(
      <Wallet
        campaignId="camp-cyber"
        inventoryId="p-1"
        currency={{ gp: 125.5, sp: 0, cp: 0 }}
        currencyConfig={{ ...eurodollarConfig, enabled: false }}
        canEdit={true}
      />
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
