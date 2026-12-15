import { render } from '@testing-library/react';
import DraggableContainerCard from '../components/inventory/DraggableContainerCard';
import { getGridKey } from '../utils/gridUtils';

jest.mock('@dnd-kit/core', () => ({
  useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: jest.fn(), transform: null, isDragging: false }),
  useDroppable: () => ({ setNodeRef: jest.fn(), isOver: false }),
}));

jest.mock('../components/inventory/InventoryItem', () => ({ item, cellSize }) => (
  <div
    data-testid={`item-${item.id}`}
    data-cell-width={cellSize?.width ?? ''}
    data-cell-height={cellSize?.height ?? ''}
  />
));

test('keeps gridRefs and cellSizes separate when multiple players share the same container id', () => {
  const gridRefs = { current: {} };
  const cellSizes = {
    [getGridKey('player-a', 'backpack')]: { width: 40, height: 40 },
    [getGridKey('player-b', 'backpack')]: { width: 64, height: 64 },
  };

  const { getByTestId, unmount } = render(
    <>
      <DraggableContainerCard
        container={{ id: 'backpack', name: 'Backpack A', gridWidth: 10, gridHeight: 5, gridItems: [{ id: 'item-a', x: 0, y: 0, w: 1, h: 1 }] }}
        playerId="player-a"
        isViewerDM={true}
        onContextMenu={() => {}}
        cellSizes={cellSizes}
        gridRefs={gridRefs}
        isDraggable={true}
      />
      <DraggableContainerCard
        container={{ id: 'backpack', name: 'Backpack B', gridWidth: 6, gridHeight: 4, gridItems: [{ id: 'item-b', x: 0, y: 0, w: 1, h: 1 }] }}
        playerId="player-b"
        isViewerDM={true}
        onContextMenu={() => {}}
        cellSizes={cellSizes}
        gridRefs={gridRefs}
        isDraggable={true}
      />
    </>
  );

  expect(gridRefs.current[getGridKey('player-a', 'backpack')]).toBeInstanceOf(HTMLElement);
  expect(gridRefs.current[getGridKey('player-b', 'backpack')]).toBeInstanceOf(HTMLElement);
  expect(gridRefs.current[getGridKey('player-a', 'backpack')]).not.toBe(
    gridRefs.current[getGridKey('player-b', 'backpack')]
  );
  expect(getByTestId('item-item-a')).toHaveAttribute('data-cell-width', '40');
  expect(getByTestId('item-item-b')).toHaveAttribute('data-cell-width', '64');

  unmount();
  expect(gridRefs.current[getGridKey('player-a', 'backpack')]).toBeUndefined();
  expect(gridRefs.current[getGridKey('player-b', 'backpack')]).toBeUndefined();
});
