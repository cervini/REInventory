import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { doc, updateDoc, writeBatch, setDoc, collection, addDoc } from 'firebase/firestore';
import InventoryGrid from '../components/inventory/InventoryGrid';
import { useCampaignStore } from '../stores/useCampaignStore';

let capturedDndHandlers = {};

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  collection: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  addDoc: jest.fn(),
  updateDoc: jest.fn(),
  writeBatch: jest.fn(),
  setDoc: jest.fn(),
  runTransaction: jest.fn(),
  arrayUnion: jest.fn(),
}));

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('../stores/useCampaignStore', () => ({ useCampaignStore: jest.fn() }));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

jest.mock('@dnd-kit/core', () => {
  const actual = jest.requireActual('@dnd-kit/core');
  return {
    ...actual,
    DndContext: ({ children, onDragStart, onDragEnd, onDragCancel }) => {
      capturedDndHandlers = { onDragStart, onDragEnd, onDragCancel };
      return <div>{children}</div>;
    },
    DragOverlay: () => null,
    useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: jest.fn(), transform: null, isDragging: false }),
    useDroppable: () => ({ setNodeRef: jest.fn(), isOver: false }),
  };
});

jest.mock('../components/icons/DynamicIcon', () => ({
  __esModule: true,
  default: () => <svg />,
}));

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = MockResizeObserver;
if (!global.crypto) {
  global.crypto = { randomUUID: () => 'split-uuid' };
} else if (!global.crypto.randomUUID) {
  global.crypto.randomUUID = () => 'split-uuid';
}

const makeBatch = () => {
  const batch = { update: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  return batch;
};

const setupGrid = ({ inventories, isDM = false, userUid = 'player-1' }) => {
  const setInventoriesOptimistic = jest.fn();
  useCampaignStore.mockReturnValue({
    inventories,
    campaignData: { id: 'camp-1', dmId: isDM ? userUid : 'dm-1', players: ['dm-1', 'player-1'], layout: { order: ['dm-1', 'player-1'], visible: { 'dm-1': true, 'player-1': true } } },
    isLoading: false,
    setInventoriesOptimistic,
    fetchCampaign: jest.fn(),
    clearCampaign: jest.fn(),
    createLootPile: jest.fn(),
    toggleLootPileVisibility: jest.fn(),
    createMerchant: jest.fn(),
    deleteMerchant: jest.fn(),
  });
  const utils = render(
    <InventoryGrid
      campaignId="camp-1"
      user={{ uid: userUid }}
      userProfile={{ displayName: 'Hero' }}
    />
  );
  return { ...utils, setInventoriesOptimistic };
};

beforeEach(() => {
  jest.clearAllMocks();
  capturedDndHandlers = {};
  doc.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  collection.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  addDoc.mockResolvedValue({ id: 'saved-compendium-doc' });
  setDoc.mockResolvedValue();
  updateDoc.mockResolvedValue();
});

test('buying a stackable item from a merchant onto an existing stack charges gold in the same batch and blocks when unaffordable', async () => {
  const batch = makeBatch();
  const merchantPotion = { id: 'm-pot', name: 'Healing Potion', type: 'Potion', cost: '50 gp', stackable: true, quantity: 1, maxStack: 5, w: 1, h: 1 };
  const playerPotion = { id: 'p-pot', name: 'Healing Potion', type: 'Potion', cost: '50 gp', stackable: true, quantity: 1, maxStack: 5, w: 1, h: 1 };

  // 1. Unaffordable: player has only 10 gp
  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Shop', isMerchant: true, trayItems: [merchantPotion] },
      'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 10, sp: 0, cp: 0 }, trayItems: [playerPotion], containers: {} },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: { data: { current: { item: merchantPotion, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
      over: { id: 'p-pot', data: { current: { item: playerPotion, ownerId: 'player-1', source: 'tray', containerId: 'tray' } } },
    });
  });

  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford'));
  expect(batch.commit).not.toHaveBeenCalled();

  // 2. Affordable: player has 60 gp, merchant has containers: undefined (must not crash!)
  jest.clearAllMocks();
  const batch2 = makeBatch();
  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Shop', isMerchant: true, trayItems: [merchantPotion] },
      'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 60, sp: 0, cp: 0 }, trayItems: [playerPotion], containers: {} },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: { data: { current: { item: merchantPotion, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
      over: { id: 'p-pot', data: { current: { item: playerPotion, ownerId: 'player-1', source: 'tray', containerId: 'tray' } } },
    });
  });

  expect(batch2.commit).toHaveBeenCalledTimes(1);
  expect(batch2.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    expect.objectContaining({
      currency: { gp: 10, sp: 0, cp: 0 },
      trayItems: [expect.objectContaining({ id: 'p-pot', quantity: 2 })],
    })
  );
  expect(batch2.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/merchant-1' },
    { trayItems: [] }
  );
});

test('buying from a merchant onto a full grid aborts without deducting gold or committing writes', async () => {
  const batch = makeBatch();
  const sword = { id: 'm-sword', name: 'Sword', type: 'Weapon', cost: '15 gp', w: 2, h: 2 };
  const blocker = { id: 'b-1', name: 'Rock', type: 'Other', x: 0, y: 0, w: 1, h: 1 };

  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Smith', isMerchant: true, trayItems: [sword] },
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        currency: { gp: 50, sp: 0, cp: 0 },
        trayItems: [],
        containers: {
          backpack: { id: 'backpack', name: 'Backpack', gridWidth: 1, gridHeight: 1, gridItems: [blocker] },
        },
      },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: {
        data: { current: { item: sword, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } },
        rect: { current: { translated: { left: 0, top: 0 } } },
      },
      over: { id: 'player-1|backpack|grid', data: { current: {} } },
    });
  });

  expect(toast.error).toHaveBeenCalledWith('No space in destination!');
  expect(batch.commit).not.toHaveBeenCalled();
});

test('equipped items can be deleted and have hidden magic properties revealed by the DM', async () => {
  const magicRing = { id: 'ring-1', name: 'Ring of Protection', type: 'Magic', magicProperties: '+1 AC', magicPropertiesVisible: false, w: 1, h: 1 };

  setupGrid({
    isDM: true,
    userUid: 'dm-1',
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        equippedItems: [magicRing],
        trayItems: [],
        containers: {},
      },
    },
  });

  userEvent.click(screen.getByRole('button', { name: 'Show equipped items' }));
  const ringLabel = screen.getByText('Ring of Protection');

  // Reveal magic properties on equipped item
  fireEvent.contextMenu(ringLabel);
  userEvent.click(screen.getByRole('menuitem', { name: 'Reveal Magic Properties' }));
  await waitFor(() => expect(updateDoc).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    { equippedItems: [expect.objectContaining({ id: 'ring-1', magicPropertiesVisible: true })] }
  ));

  // Delete equipped item
  updateDoc.mockClear();
  fireEvent.contextMenu(ringLabel);
  userEvent.click(screen.getByRole('menuitem', { name: 'Delete Item' }));
  await waitFor(() => expect(updateDoc).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    { equippedItems: [] }
  ));
});

test('splitting a stack in the Floor / Ground tray succeeds without crashing', async () => {
  const batch = makeBatch();
  const arrows = { id: 'arrows-1', name: 'Arrows', type: 'Ammunition', stackable: true, quantity: 10, maxStack: 20, w: 1, h: 1 };

  setupGrid({
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [arrows],
        containers: {},
      },
    },
  });

  fireEvent.contextMenu(screen.getByText('Arrows'));
  userEvent.click(screen.getByRole('menuitem', { name: 'Split Stack' }));
  userEvent.click(screen.getByRole('button', { name: 'Split' }));

  await waitFor(() => expect(batch.commit).toHaveBeenCalledTimes(1));
  expect(batch.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    {
      trayItems: [
        expect.objectContaining({ id: 'arrows-1', quantity: 5 }),
        expect.objectContaining({ name: 'Arrows', quantity: 5 }),
      ],
    }
  );
});

test('moving an item between two bags writes only the two mutated containers, not untouched bags or the inventory doc', async () => {
  const batch = makeBatch();
  const dagger = { id: 'dagger-1', name: 'Dagger', type: 'Weapon', x: 0, y: 0, w: 1, h: 1 };

  setupGrid({
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [],
        containers: {
          bagA: { id: 'bagA', name: 'Bag A', gridWidth: 4, gridHeight: 4, gridItems: [dagger] },
          bagB: { id: 'bagB', name: 'Bag B', gridWidth: 4, gridHeight: 4, gridItems: [] },
          bagC: { id: 'bagC', name: 'Untouched Bag', gridWidth: 4, gridHeight: 4, gridItems: [] },
        },
      },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: {
        data: { current: { item: dagger, ownerId: 'player-1', source: 'grid', containerId: 'bagA' } },
        rect: { current: { translated: { left: 0, top: 0 } } },
      },
      over: { id: 'player-1|bagB|grid', data: { current: {} } },
    });
  });

  expect(batch.commit).toHaveBeenCalledTimes(1);
  expect(batch.update).toHaveBeenCalledTimes(2);
  expect(batch.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1/containers/bagA' },
    { gridItems: [] }
  );
  expect(batch.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1/containers/bagB' },
    { gridItems: [expect.objectContaining({ id: 'dagger-1' })] }
  );
});

test('closes open character settings dialog immediately if player revokes DM edit permission in real time', () => {
  const baseStore = {
    campaignData: {
      id: 'camp-1',
      dmId: 'dm-1',
      allowDMEditCharacters: true,
      players: ['dm-1', 'player-1'],
      layout: { order: ['dm-1', 'player-1'], visible: { 'dm-1': true, 'player-1': true } },
    },
    isLoading: false,
    setInventoriesOptimistic: jest.fn(),
    fetchCampaign: jest.fn(),
    clearCampaign: jest.fn(),
    createLootPile: jest.fn(),
    toggleLootPileVisibility: jest.fn(),
    createMerchant: jest.fn(),
    deleteMerchant: jest.fn(),
  };

  useCampaignStore.mockReturnValue({
    ...baseStore,
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [],
        containers: {},
      },
    },
  });

  const { rerender } = render(
    <InventoryGrid campaignId="camp-1" user={{ uid: 'dm-1' }} userProfile={{ displayName: 'DM' }} />
  );

  userEvent.click(screen.getByRole('button', { name: 'Inventory settings for Hero' }));
  expect(screen.getByRole('dialog', { name: 'Character Settings' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Allow DM to edit character')).not.toBeInTheDocument();

  // Simulate live Firestore snapshot where player-1 sets allowDMEdit: false
  useCampaignStore.mockReturnValue({
    ...baseStore,
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        allowDMEdit: false,
        trayItems: [],
        containers: {},
      },
    },
  });

  rerender(
    <InventoryGrid campaignId="camp-1" user={{ uid: 'dm-1' }} userProfile={{ displayName: 'DM' }} />
  );

  expect(screen.queryByRole('dialog', { name: 'Character Settings' })).not.toBeInTheDocument();
  expect(toast.error).toHaveBeenCalledWith('You no longer have permission to edit this character.');
});

test('switches an open player Character Settings dialog into read-only DM-locked mode in real time when the DM locks settings', () => {
  const baseInventories = {
    'player-1': {
      ownerId: 'player-1',
      characterName: 'Hero',
      totalMaxWeight: 100,
      trayItems: [],
      containers: {},
    },
  };
  const baseStore = {
    inventories: baseInventories,
    isLoading: false,
    setInventoriesOptimistic: jest.fn(),
    fetchCampaign: jest.fn(),
    clearCampaign: jest.fn(),
    createLootPile: jest.fn(),
    toggleLootPileVisibility: jest.fn(),
    createMerchant: jest.fn(),
    deleteMerchant: jest.fn(),
  };

  useCampaignStore.mockReturnValue({
    ...baseStore,
    campaignData: {
      id: 'camp-1',
      dmId: 'dm-1',
      players: ['dm-1', 'player-1'],
      layout: { order: ['dm-1', 'player-1'], visible: { 'dm-1': true, 'player-1': true } },
    },
  });

  const { rerender } = render(
    <InventoryGrid campaignId="camp-1" user={{ uid: 'player-1' }} userProfile={{ displayName: 'Hero' }} />
  );

  userEvent.click(screen.getByRole('button', { name: 'Inventory settings for Hero' }));
  expect(screen.getByRole('dialog', { name: 'Character Settings' })).toBeInTheDocument();
  expect(screen.getByLabelText('Character name')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();

  // DM locks player character settings while player has the dialog open
  useCampaignStore.mockReturnValue({
    ...baseStore,
    campaignData: {
      id: 'camp-1',
      dmId: 'dm-1',
      allowDMEditCharacters: true,
      lockPlayerCharacterSettings: true,
      players: ['dm-1', 'player-1'],
      layout: { order: ['dm-1', 'player-1'], visible: { 'dm-1': true, 'player-1': true } },
    },
  });

  rerender(
    <InventoryGrid campaignId="camp-1" user={{ uid: 'player-1' }} userProfile={{ displayName: 'Hero' }} />
  );

  expect(screen.getByRole('dialog', { name: 'Character Settings' })).toBeInTheDocument();
  expect(
    screen.getByRole('status', { name: 'Character settings are locked by the DM' })
  ).toHaveTextContent(/setting set by your DM/i);
  expect(screen.getByLabelText('Character name')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
});

test('reflects campaign default kg unit on every item for DM and default players, and lbs only for a player who switched to lbs', () => {
  const sword = { id: 'sword-1', name: 'Longsword', type: 'Weapon', weight: '3 lbs', w: 1, h: 3 };
  const kgCampaign = {
    id: 'camp-kg',
    dmId: 'dm-1',
    defaultWeightUnit: 'kg',
    players: ['dm-1', 'player-kg', 'player-lbs'],
    layout: {
      order: ['dm-1', 'player-kg', 'player-lbs'],
      visible: { 'dm-1': true, 'player-kg': true, 'player-lbs': true },
    },
  };
  const inventories = {
    'dm-1': { ownerId: 'dm-1', characterName: 'DM', trayItems: [] },
    'player-kg': {
      ownerId: 'player-kg',
      characterName: 'Aria',
      totalMaxWeight: 100,
      weightUnit: 'kg',
      trayItems: [sword],
      containers: {},
    },
    'player-lbs': {
      ownerId: 'player-lbs',
      characterName: 'Bram',
      totalMaxWeight: 100,
      weightUnit: 'lbs',
      weightUnitCustomized: true,
      trayItems: [{ ...sword, id: 'sword-2' }],
      containers: {},
    },
  };

  useCampaignStore.mockReturnValue({
    campaignData: kgCampaign,
    inventories,
    isLoading: false,
    setInventoriesOptimistic: jest.fn(),
    fetchCampaign: jest.fn(),
    clearCampaign: jest.fn(),
    createLootPile: jest.fn(),
    toggleLootPileVisibility: jest.fn(),
    createMerchant: jest.fn(),
    deleteMerchant: jest.fn(),
  });

  // 1. DM views campaign: every item tooltip (even inside Bram's lbs inventory!) is shown in kg
  const { container, rerender } = render(
    <InventoryGrid campaignId="camp-kg" user={{ uid: 'dm-1' }} userProfile={{ displayName: 'DM' }} />
  );
  const dmItemEls = [...container.querySelectorAll('.inventory-item')];
  expect(dmItemEls).toHaveLength(2);
  dmItemEls.forEach((el) => {
    expect(el.getAttribute('data-tooltip-html')).toContain('1.36 kg');
  });

  // 2. Default player (Aria) views campaign: sees items in kg
  rerender(
    <InventoryGrid campaignId="camp-kg" user={{ uid: 'player-kg' }} userProfile={{ displayName: 'Aria' }} />
  );
  expect(container.querySelector('.inventory-item').getAttribute('data-tooltip-html')).toContain('1.36 kg');

  // 3. Overridden player (Bram) views campaign: for them only, items are shown in lbs
  rerender(
    <InventoryGrid campaignId="camp-kg" user={{ uid: 'player-lbs' }} userProfile={{ displayName: 'Bram' }} />
  );
  expect(container.querySelector('.inventory-item').getAttribute('data-tooltip-html')).toContain('3 lbs');
});

test('dragging a merchant stack charges full unit * quantity cost and partial stack merge charges exact transferred units', async () => {
  const merchantPotions = {
    id: 'm-pot-stack',
    name: 'Healing Potion',
    type: 'Potion',
    cost: '50 gp',
    stackable: true,
    quantity: 3,
    maxStack: 5,
    w: 1,
    h: 1,
  };

  // 1. Player has 100 gp (enough for 2, not all 3 = 150 gp): taking the full stack is blocked
  const batch1 = makeBatch();
  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Shop', isMerchant: true, trayItems: [merchantPotions] },
      'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 100, sp: 0, cp: 0 }, trayItems: [], containers: {} },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: { data: { current: { item: merchantPotions, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
      over: { id: 'player-1|tray|tray', data: { current: {} } },
    });
  });

  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('150 GP'));
  expect(batch1.commit).not.toHaveBeenCalled();

  // 2. Player has 200 gp: taking the full stack of 3 charges 150 gp (leaving 50 gp)
  jest.clearAllMocks();
  const batch2 = makeBatch();
  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Shop', isMerchant: true, trayItems: [merchantPotions] },
      'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 200, sp: 0, cp: 0 }, trayItems: [], containers: {} },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: { data: { current: { item: merchantPotions, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
      over: { id: 'player-1|tray|tray', data: { current: {} } },
    });
  });

  expect(batch2.commit).toHaveBeenCalledTimes(1);
  expect(batch2.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    expect.objectContaining({
      currency: { gp: 50, sp: 0, cp: 0 },
      trayItems: [expect.objectContaining({ id: 'm-pot-stack', quantity: 3 })],
    })
  );

  // 3. Partial stack merge: merchant has 5 at 50 gp each, player has 4/5 -> transfers 1 and charges 50 gp (not 10 gp!)
  jest.clearAllMocks();
  const batch3 = makeBatch();
  const merchantFive = { ...merchantPotions, quantity: 5 };
  const playerFour = { ...merchantPotions, id: 'p-pot-4', quantity: 4 };
  setupGrid({
    inventories: {
      'merchant-1': { ownerId: 'merchant-1', characterName: 'Shop', isMerchant: true, trayItems: [merchantFive] },
      'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 80, sp: 0, cp: 0 }, trayItems: [playerFour], containers: {} },
    },
  });

  await act(async () => {
    await capturedDndHandlers.onDragEnd({
      active: { data: { current: { item: merchantFive, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
      over: { id: 'p-pot-4', data: { current: { item: playerFour, ownerId: 'player-1', source: 'tray', containerId: 'tray' } } },
    });
  });

  expect(batch3.commit).toHaveBeenCalledTimes(1);
  expect(batch3.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    expect.objectContaining({
      currency: { gp: 30, sp: 0, cp: 0 },
      trayItems: [expect.objectContaining({ id: 'p-pot-4', quantity: 5 })],
    })
  );
  expect(batch3.update).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/merchant-1' },
    { trayItems: [expect.objectContaining({ id: 'm-pot-stack', quantity: 4 })] }
  );
});

describe('merchant click and hold-to-accelerate quick-buy', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  test('subsequent clicks batch multiple items into one purchase, merging into existing bag stacks first then free bag slots', async () => {
    const batch = makeBatch();
    const merchantPotions = {
      id: 'm-pot',
      name: 'Healing Potion',
      type: 'Potion',
      cost: '10 gp',
      stackable: true,
      quantity: 10,
      maxStack: 5,
      w: 1,
      h: 1,
    };
    const existingBagPotions = {
      id: 'bag-pot',
      name: 'Healing Potion',
      type: 'Potion',
      cost: '10 gp',
      stackable: true,
      quantity: 4,
      maxStack: 5,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    };

    setupGrid({
      inventories: {
        'merchant-1': { ownerId: 'merchant-1', characterName: 'Alchemist', isMerchant: true, trayItems: [merchantPotions] },
        'player-1': {
          ownerId: 'player-1',
          characterName: 'Hero',
          currency: { gp: 100, sp: 0, cp: 0 },
          trayItems: [],
          containers: {
            backpack: { id: 'backpack', name: 'Backpack', gridWidth: 4, gridHeight: 4, gridItems: [existingBagPotions] },
          },
        },
      },
    });

    const shopSection = screen.getByRole('region', { name: 'Merchants' });
    const merchantSurface = within(shopSection).getByText('Healing Potion');

    // Click 3 times within the auto-buy window
    fireEvent.pointerDown(merchantSurface, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('+1');
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('10 GP');

    act(() => {
      jest.advanceTimersByTime(250);
    });
    fireEvent.pointerDown(merchantSurface, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('+2');
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('20 GP');

    act(() => {
      jest.advanceTimersByTime(250);
    });
    fireEvent.pointerDown(merchantSurface, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('+3');
    expect(screen.getByTestId('pending-buy-m-pot')).toHaveTextContent('30 GP');

    // Not committed yet before the 600ms pause completes
    expect(batch.commit).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    expect(batch.commit).toHaveBeenCalledTimes(1);
    expect(batch.update).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1/inventories/merchant-1' },
      { trayItems: [expect.objectContaining({ id: 'm-pot', quantity: 7 })] }
    );
    expect(batch.update).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1/inventories/player-1' },
      { currency: { gp: 70, sp: 0, cp: 0 } }
    );
    // 1 merged into existing stack (4 -> 5), remaining 2 placed into a new slot in the backpack
    expect(batch.update).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1/inventories/player-1/containers/backpack' },
      {
        gridItems: [
          expect.objectContaining({ id: 'bag-pot', quantity: 5 }),
          expect.objectContaining({ name: 'Healing Potion', quantity: 2 }),
        ],
      }
    );
  });

  test('holding mouse button accelerates item count and caps at player wallet affordability', async () => {
    const batch = makeBatch();
    const merchantArrows = {
      id: 'm-arrows',
      name: 'Arrows',
      type: 'Ammunition',
      cost: '5 gp',
      stackable: true,
      quantity: 50,
      maxStack: 20,
      w: 1,
      h: 1,
    };

    setupGrid({
      inventories: {
        'merchant-1': { ownerId: 'merchant-1', characterName: 'Fletcher', isMerchant: true, trayItems: [merchantArrows] },
        'player-1': {
          ownerId: 'player-1',
          characterName: 'Hero',
          currency: { gp: 60, sp: 0, cp: 0 }, // Can afford at most 12 arrows (60 gp)
          trayItems: [],
          containers: {}, // No bags -> falls back to Floor / Ground tray
        },
      },
    });

    const shopSection = screen.getByRole('region', { name: 'Merchants' });
    const merchantSurface = within(shopSection).getByText('Arrows');

    fireEvent.pointerDown(merchantSurface, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20 });

    // First 600ms of holding: initial delay (280ms) + 1st interval (220ms) -> 2 items
    act(() => {
      jest.advanceTimersByTime(600);
    });
    const badgeAfter600ms = screen.getByTestId('pending-buy-m-arrows').textContent;
    const countAt600ms = parseInt(badgeAfter600ms.match(/\+(\d+)/)[1], 10);
    expect(countAt600ms).toBe(2);

    // Next 600ms of holding (600ms -> 1200ms): intervals accelerate, adding 6+ more items!
    act(() => {
      jest.advanceTimersByTime(600);
    });
    const countAt1200ms = parseInt(screen.getByTestId('pending-buy-m-arrows').textContent.match(/\+(\d+)/)[1], 10);
    expect(countAt1200ms - countAt600ms).toBeGreaterThan(countAt600ms);

    // Hold longer: must cap cleanly at 12 (60 GP max affordable) instead of taking all 50
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('pending-buy-m-arrows')).toHaveTextContent('+12');
    expect(screen.getByTestId('pending-buy-m-arrows')).toHaveTextContent('60 GP');
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford more than 12'));

    // Release mouse button, then wait 600ms to auto-commit
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20 });
    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    expect(batch.commit).toHaveBeenCalledTimes(1);
    expect(batch.update).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1/inventories/merchant-1' },
      { trayItems: [expect.objectContaining({ id: 'm-arrows', quantity: 38 })] }
    );
    expect(batch.update).toHaveBeenCalledWith(
      { path: 'campaigns/camp-1/inventories/player-1' },
      {
        currency: { gp: 0, sp: 0, cp: 0 },
        trayItems: [expect.objectContaining({ name: 'Arrows', quantity: 12 })],
      }
    );
  });

  test('blocks buying via click, hold, or drag when player lacks money, including thousands-comma and unrecognized prices and back-to-back spends', async () => {
    const batch = makeBatch();
    const plateArmor = { id: 'm-plate', name: 'Plate Armor', type: 'Armor', cost: '1,500 gp', w: 2, h: 3 };
    const artifact = { id: 'm-legend', name: 'Crown', type: 'Treasure', cost: '10,000 gp', w: 1, h: 1 };
    const priceless = { id: 'm-relic', name: 'Quest Relic', type: 'Magic', cost: 'Priceless', w: 1, h: 1 };
    const daggerA = { id: 'm-dag-a', name: 'Dagger A', type: 'Weapon', cost: '1 gp', w: 1, h: 1 };
    const daggerB = { id: 'm-dag-b', name: 'Dagger B', type: 'Weapon', cost: '1 gp', w: 1, h: 1 };

    // 1. Player has 9 SP 9 CP (99 CP, 1 CP short of 1 GP) — cannot buy a 1 GP dagger, 1,500 GP armor, 10,000 GP crown, or Priceless relic
    setupGrid({
      inventories: {
        'merchant-1': {
          ownerId: 'merchant-1',
          characterName: 'Armory',
          isMerchant: true,
          trayItems: [plateArmor, artifact, priceless, daggerA],
        },
        'player-1': {
          ownerId: 'player-1',
          characterName: 'Hero',
          currency: { gp: 0, sp: 9, cp: 9 },
          trayItems: [],
          containers: {},
        },
      },
    });

    const shopSection = screen.getByRole('region', { name: 'Merchants' });

    // Click 1 GP dagger when 1 CP short -> blocked, no pending badge, repeated click still warns
    const daggerEl = within(shopSection).getByText('Dagger A');
    fireEvent.pointerDown(daggerEl, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
    expect(screen.queryByTestId('pending-buy-m-dag-a')).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford'));

    toast.error.mockClear();
    fireEvent.pointerDown(daggerEl, { button: 0, pointerId: 2 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 2 });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford'));

    // Hold on 10,000 GP item -> must NOT parse ",000 gp" as 0/free!
    toast.error.mockClear();
    const crownEl = within(shopSection).getByText('Crown');
    fireEvent.pointerDown(crownEl, { button: 0, pointerId: 3, pointerType: 'mouse' });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    fireEvent.pointerUp(window, { button: 0, pointerId: 3, pointerType: 'mouse' });
    expect(screen.queryByTestId('pending-buy-m-legend')).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('10000 GP'));

    // Dragging Priceless item -> blocked as unrecognized price, never free!
    toast.error.mockClear();
    await act(async () => {
      await capturedDndHandlers.onDragEnd({
        active: { data: { current: { item: priceless, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
        over: { id: 'player-1|tray|tray', data: { current: {} } },
      });
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('unrecognized price'));

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(batch.commit).not.toHaveBeenCalled();

    // 2. Player has 600 GP: dragging 1,500 GP Plate Armor must still be blocked (must not parse "1,500 gp" as "500 gp"!)
    jest.clearAllMocks();
    const batchPlate = makeBatch();
    setupGrid({
      inventories: {
        'merchant-1': { ownerId: 'merchant-1', characterName: 'Armory', isMerchant: true, trayItems: [plateArmor] },
        'player-1': { ownerId: 'player-1', characterName: 'Hero', currency: { gp: 600, sp: 0, cp: 0 }, trayItems: [], containers: {} },
      },
    });
    await act(async () => {
      await capturedDndHandlers.onDragEnd({
        active: { data: { current: { item: plateArmor, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
        over: { id: 'player-1|tray|tray', data: { current: {} } },
      });
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('1500 GP'));
    expect(batchPlate.commit).not.toHaveBeenCalled();

    // 3. Back-to-back double-spend check: player has exactly 1 GP, buys Dagger A (1 GP), then immediately tries to buy Dagger B (1 GP)
    jest.clearAllMocks();
    const batch2 = makeBatch();
    setupGrid({
      inventories: {
        'merchant-1': {
          ownerId: 'merchant-1',
          characterName: 'Armory',
          isMerchant: true,
          trayItems: [daggerA, daggerB, plateArmor],
        },
        'player-1': {
          ownerId: 'player-1',
          characterName: 'Hero',
          currency: { gp: 1, sp: 0, cp: 0 },
          trayItems: [],
          containers: {},
        },
      },
    });

    const shopSection2 = screen.getAllByRole('region', { name: 'Merchants' })[2];
    const daggerA2 = within(shopSection2).getByText('Dagger A');
    const daggerB2 = within(shopSection2).getByText('Dagger B');

    // Buy Dagger A via click -> commits 1 GP, leaving 0 GP in optimistic live state
    fireEvent.pointerDown(daggerA2, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(batch2.commit).toHaveBeenCalledTimes(1);

    // Immediately try to click-buy AND drag-buy Dagger B with 0 GP remaining -> both strictly blocked!
    toast.error.mockClear();
    fireEvent.pointerDown(daggerB2, { button: 0, pointerId: 2 });
    fireEvent.pointerUp(window, { button: 0, pointerId: 2 });
    expect(screen.queryByTestId('pending-buy-m-dag-b')).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford'));

    toast.error.mockClear();
    await act(async () => {
      await capturedDndHandlers.onDragEnd({
        active: { data: { current: { item: daggerB, ownerId: 'merchant-1', source: 'tray', containerId: 'tray' } } },
        over: { id: 'player-1|tray|tray', data: { current: {} } },
      });
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('cannot afford'));
    expect(batch2.commit).toHaveBeenCalledTimes(1);
  });
});

test('saves existing inventory items to custom compendium via context menu without leaking hidden DM properties to players', async () => {
  const mysteryBlade = {
    id: 'blade-1',
    name: 'Runed Longsword',
    type: 'Weapon',
    x: 1,
    y: 2,
    w: 1,
    h: 3,
    magicProperties: 'Secret curse of frailty',
    magicPropertiesVisible: false,
    note: 'Player note',
    dmNote: 'DM secret note',
  };

  // 1. Player saves item from their own bag -> strips coordinates, notes, and hidden DM magicProperties
  const { unmount } = setupGrid({
    isDM: false,
    userUid: 'player-1',
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [],
        containers: {
          backpack: { id: 'backpack', name: 'Backpack', gridWidth: 4, gridHeight: 4, gridItems: [mysteryBlade] },
        },
      },
    },
  });

  fireEvent.contextMenu(screen.getByText('Runed Longsword'));
  userEvent.click(screen.getByRole('menuitem', { name: 'Save to Compendium' }));

  await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
  expect(addDoc).toHaveBeenCalledWith(
    { path: 'compendiums/player-1/masterItems' },
    expect.objectContaining({
      name: 'Runed Longsword',
      type: 'Weapon',
      magicProperties: '',
      magicPropertiesVisible: false,
    })
  );
  expect(addDoc.mock.calls[0][1]).not.toHaveProperty('x');
  expect(addDoc.mock.calls[0][1]).not.toHaveProperty('note');
  expect(addDoc.mock.calls[0][1]).not.toHaveProperty('dmNote');
  expect(toast.success).toHaveBeenCalledWith('Saved Runed Longsword to your custom items.');
  unmount();

  // 2. DM saves the same item -> preserves hidden magicProperties in DM's compendium
  jest.clearAllMocks();
  collection.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  addDoc.mockResolvedValue({ id: 'dm-compendium-doc' });

  setupGrid({
    isDM: true,
    userUid: 'dm-1',
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [mysteryBlade],
        containers: {},
      },
    },
  });

  fireEvent.contextMenu(screen.getByText('Runed Longsword'));
  userEvent.click(screen.getByRole('menuitem', { name: 'Save to Compendium' }));

  await waitFor(() => expect(addDoc).toHaveBeenCalledWith(
    { path: 'compendiums/dm-1/masterItems' },
    expect.objectContaining({
      name: 'Runed Longsword',
      magicProperties: 'Secret curse of frailty',
    })
  ));
});

test('creating a new item with "Save to my custom items" checked adds it to both inventory and custom compendium', async () => {
  setupGrid({
    isDM: false,
    userUid: 'player-1',
    inventories: {
      'player-1': {
        ownerId: 'player-1',
        characterName: 'Hero',
        trayItems: [],
        containers: {},
      },
    },
  });

  userEvent.click(screen.getByRole('button', { name: 'Create New Item' }));
  userEvent.type(screen.getByLabelText('Item name'), 'Grappling Hook');
  userEvent.click(screen.getByLabelText('Save to my custom items'));
  userEvent.click(screen.getByRole('button', { name: 'Create Item' }));

  await waitFor(() => expect(setDoc).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1/inventories/player-1' },
    { trayItems: [expect.objectContaining({ name: 'Grappling Hook' })] },
    { merge: true }
  ));
  await waitFor(() => expect(addDoc).toHaveBeenCalledWith(
    { path: 'compendiums/player-1/masterItems' },
    expect.objectContaining({ name: 'Grappling Hook' })
  ));
});
