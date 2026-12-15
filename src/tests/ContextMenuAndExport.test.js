import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ContextMenu from '../components/ui/ContextMenu';
import { useLongPress } from '../hooks/useLongPress';
import { buildExportFilename, buildInventoryExport } from '../utils/exportUtils';

test('ContextMenu toggles submenus on click/tap and closes on Escape', () => {
  const onSend = jest.fn();
  const onClose = jest.fn();
  render(
    <ContextMenu
      menuPosition={{ x: 100, y: 100 }}
      onClose={onClose}
      actions={[
        {
          label: 'Send to...',
          submenu: [{ label: 'Aria', onClick: onSend }],
        },
      ]}
    />
  );

  // Tap/click toggles submenu open (essential for mobile/touch)
  userEvent.click(screen.getByRole('menuitem', { name: /Send to/ }));
  expect(screen.getByRole('menuitem', { name: 'Aria' })).toBeInTheDocument();

  // Clicking a submenu item invokes it and closes menu
  userEvent.click(screen.getByRole('menuitem', { name: 'Aria' }));
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);

  // Escape dismisses menu
  onClose.mockClear();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('buildInventoryExport exports full campaign for DM and only own character for players', () => {
  const campaign = { id: 'camp-1', name: 'Curse of Strahd', defaultBackpackSize: { width: 10, height: 5 } };
  const inventories = {
    'dm-1': { characterName: 'DM', trayItems: [] },
    'player-1': { characterName: 'Aria', trayItems: [{ name: 'Torch' }] },
    'player-2': { characterName: 'Bram', trayItems: [{ name: 'Rope' }] },
  };

  const dmExport = buildInventoryExport({ campaign, inventories, isDM: true, userId: 'dm-1' });
  expect(dmExport.scope).toBe('campaign');
  expect(Object.keys(dmExport.inventories)).toEqual(['dm-1', 'player-1', 'player-2']);
  expect(dmExport.campaign.defaultBackpackSize).toEqual({ width: 10, height: 5 });

  const playerExport = buildInventoryExport({ campaign, inventories, isDM: false, userId: 'player-1' });
  expect(playerExport.scope).toBe('character');
  expect(Object.keys(playerExport.inventories)).toEqual(['player-1']);
  expect(playerExport.campaign.defaultBackpackSize).toBeUndefined();

  expect(buildExportFilename('Curse of Strahd!', true)).toMatch(/^reinventory-curse-of-strahd-campaign-\d{4}-\d{2}-\d{2}\.json$/);
  expect(buildExportFilename('Curse of Strahd!', false)).toMatch(/^reinventory-curse-of-strahd-character-\d{4}-\d{2}-\d{2}\.json$/);
});

test('useLongPress opens context menu on desktop right-click and mobile double-tap, but ignores touch long-press', () => {
  const onOpen = jest.fn();
  function TouchTarget() {
    const handlers = useLongPress(onOpen);
    return <div data-testid="target" {...handlers}>Item</div>;
  }

  render(<TouchTarget />);
  const target = screen.getByTestId('target');

  // Desktop right-click opens context menu
  fireEvent.contextMenu(target);
  expect(onOpen).toHaveBeenCalledTimes(1);

  // Touch long-press (touchstart + browser-synthesized contextmenu while touch is active) must NOT open context menu
  onOpen.mockClear();
  fireEvent.touchStart(target, { touches: [{ clientX: 50, clientY: 50 }] });
  fireEvent.contextMenu(target);
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.touchEnd(target);

  // Double-tap within 300ms opens context menu
  fireEvent.touchStart(target, { touches: [{ clientX: 50, clientY: 50 }] });
  expect(onOpen).toHaveBeenCalledTimes(1);
});
