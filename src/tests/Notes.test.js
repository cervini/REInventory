import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ItemNoteModal from '../components/notes/ItemNoteModal';
import InventoryNotes from '../components/notes/InventoryNotes';
import { InventoryItemVisual } from '../components/inventory/InventoryItem';
import { generateItemTooltip } from '../utils/itemUtils';
import { buildInventoryExport } from '../utils/exportUtils';

jest.mock('../components/icons/DynamicIcon', () => ({
  __esModule: true,
  default: ({ className }) => <svg className={className} />,
}));

describe('Item-attached notes', () => {
  test('renders tile note badge for shared notes to all, and for secret dmNote only to the DM', () => {
    const secretOnlyItem = { name: 'Amulet', type: 'Magic', dmNote: 'Cursed scrying focus' };

    const { container, rerender } = render(
      <InventoryItemVisual item={secretOnlyItem} isTextVisible={true} isViewerDM={false} />
    );
    expect(container.querySelector('.inventory-item__note-badge')).not.toBeInTheDocument();

    rerender(<InventoryItemVisual item={secretOnlyItem} isTextVisible={true} isViewerDM={true} />);
    expect(container.querySelector('.inventory-item__note-badge')).toHaveClass(
      'inventory-item__note-badge--dm'
    );

    const sharedNoteItem = { ...secretOnlyItem, note: 'Found in the crypt' };
    rerender(<InventoryItemVisual item={sharedNoteItem} isTextVisible={true} isViewerDM={false} />);
    expect(container.querySelector('.inventory-item__note-badge')).toBeInTheDocument();
    expect(container.querySelector('.inventory-item__note-badge')).not.toHaveClass(
      'inventory-item__note-badge--dm'
    );
  });

  test('includes escaped shared Note in tooltip and hides DM Note from non-DM players', () => {
    const item = {
      name: 'Brass Key',
      type: 'Gear',
      note: 'Opens Cell <3>',
      dmNote: 'Triggers poison needle DC 15',
    };

    const playerTooltip = generateItemTooltip(item, false);
    expect(playerTooltip).toContain('Opens Cell &lt;3&gt;');
    expect(playerTooltip).not.toContain('Triggers poison needle');

    const dmTooltip = generateItemTooltip(item, true);
    expect(dmTooltip).toContain('Opens Cell &lt;3&gt;');
    expect(dmTooltip).toContain('Triggers poison needle DC 15');
    expect(dmTooltip).toContain('(Hidden from player)');
  });

  test('ItemNoteModal hides DM field from players and saves trimmed notes for DMs', async () => {
    const onSavePlayer = jest.fn().mockResolvedValue(true);
    const { unmount } = render(
      <ItemNoteModal
        item={{ name: 'Dagger', note: 'Silvered' }}
        isDM={false}
        onSave={onSavePlayer}
        onClose={jest.fn()}
      />
    );
    expect(screen.queryByLabelText(/DM-only note/i)).not.toBeInTheDocument();
    unmount();

    const onSaveDM = jest.fn().mockResolvedValue(true);
    const onCloseDM = jest.fn();
    render(
      <ItemNoteModal
        item={{ name: 'Dagger', note: 'Silvered', dmNote: '' }}
        isDM={true}
        onSave={onSaveDM}
        onClose={onCloseDM}
      />
    );

    userEvent.type(screen.getByLabelText(/DM-only note/i), '  Werewolf bane  ');
    userEvent.click(screen.getByRole('button', { name: 'Save Note' }));

    await waitFor(() =>
      expect(onSaveDM).toHaveBeenCalledWith({
        note: 'Silvered',
        dmNote: 'Werewolf bane',
      })
    );
    expect(onCloseDM).toHaveBeenCalledTimes(1);
  });
});

describe('Standalone InventoryNotes & export sanitization', () => {
  test('hides DM-only standalone notes from players and preserves them untouched when player edits notes', async () => {
    const existingNotes = [
      { id: 'n-public', title: 'Quest', text: 'Meet Barthen at dawn', dmOnly: false },
      { id: 'n-secret', title: 'Plot', text: 'Doppelganger watching party', dmOnly: true },
    ];
    const onUpdateNotes = jest.fn().mockResolvedValue(undefined);

    render(
      <InventoryNotes
        notes={existingNotes}
        canEdit={true}
        isViewerDM={false}
        onUpdateNotes={onUpdateNotes}
      />
    );

    // Count badge only counts visible notes (1, not 2)
    const toggle = screen.getByRole('button', { name: 'Show notes' });
    expect(toggle).toHaveTextContent('1');
    userEvent.click(toggle);

    expect(screen.getByText('Meet Barthen at dawn')).toBeInTheDocument();
    expect(screen.queryByText(/Doppelganger/)).not.toBeInTheDocument();

    // Player adds a new note; secret DM note must remain intact in saved array
    userEvent.click(screen.getByRole('button', { name: /Add note/i }));
    userEvent.type(screen.getByLabelText('Note title'), 'Supplies');
    userEvent.type(screen.getByLabelText('Note text'), 'Buy 2 healing potions');
    userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onUpdateNotes).toHaveBeenCalledTimes(1));
    const savedArray = onUpdateNotes.mock.calls[0][0];
    expect(savedArray).toHaveLength(3);
    expect(savedArray[0]).toMatchObject({ title: 'Supplies', text: 'Buy 2 healing potions', dmOnly: false });
    expect(savedArray.find((n) => n.id === 'n-secret')).toMatchObject({
      text: 'Doppelganger watching party',
      dmOnly: true,
    });
  });

  test('buildInventoryExport strips DM-only notes and dmNote for player exports while keeping them for DM', () => {
    const campaign = { id: 'c1', name: 'Chronicle' };
    const inventories = {
      p1: {
        characterName: 'Aria',
        notes: [
          { id: '1', title: 'Clue', text: 'Red warehouse', dmOnly: false },
          { id: '2', title: 'Ambush', text: 'Assassins waiting', dmOnly: true },
        ],
        trayItems: [{ id: 'i1', name: 'Ring', note: 'Engraved', dmNote: 'Mimic ring' }],
      },
    };

    const playerBackup = buildInventoryExport({ campaign, inventories, isDM: false, userId: 'p1' });
    expect(playerBackup.inventories.p1.notes).toHaveLength(1);
    expect(playerBackup.inventories.p1.notes[0].title).toBe('Clue');
    expect(playerBackup.inventories.p1.trayItems[0].note).toBe('Engraved');
    expect(playerBackup.inventories.p1.trayItems[0].dmNote).toBeUndefined();

    const dmBackup = buildInventoryExport({ campaign, inventories, isDM: true, userId: 'dm' });
    expect(dmBackup.inventories.p1.notes).toHaveLength(2);
    expect(dmBackup.inventories.p1.trayItems[0].dmNote).toBe('Mimic ring');
  });
});
