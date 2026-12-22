import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import InventoryGrid from '../components/inventory/InventoryGrid';
import { useCampaignStore } from '../stores/useCampaignStore';

let capturedDndHandlers = {};

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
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
