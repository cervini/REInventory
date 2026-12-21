import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  MAX_CUSTOM_ICONS,
  deleteUserCustomIcon,
  fetchUserIconPack,
  formatCustomIconValue,
  formatUrlIconValue,
  isColorIconValue,
  parseIconValue,
  resetCustomIconCache,
  resolveCustomIconEntry,
  saveUserCustomIcon,
} from '../utils/customIconUtils';
import { getCachedIcons, loadIcons } from '../components/icons/iconLoader';
import DynamicIcon from '../components/icons/DynamicIcon';
import IconPicker from '../components/icons/IconPicker';
import CompendiumBrowser from '../components/compendium/CompendiumBrowser';
import { InventoryItemVisual } from '../components/inventory/InventoryItem';

jest.mock('../firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'user-1' } },
}));

jest.mock('firebase/firestore', () => ({
  doc: jest.fn(),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
}));

jest.mock('../components/icons/iconLoader', () => ({
  getCachedIcons: jest.fn(),
  loadIcons: jest.fn(),
}));

const SAMPLE_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

beforeEach(() => {
  localStorage.clear();
  resetCustomIconCache();
  jest.clearAllMocks();
  const fakeIcons = {
    broadsword: (props) => <svg {...props} data-testid="svg-broadsword" />,
    book_black: (props) => <svg {...props} data-testid="svg-book-black" />,
  };
  getCachedIcons.mockReturnValue(fakeIcons);
  loadIcons.mockResolvedValue(fakeIcons);
  doc.mockImplementation((_db, ...segments) => segments.join('/'));
  setDoc.mockResolvedValue(undefined);
  getDoc.mockResolvedValue({ exists: () => false, data: () => null });
});

describe('customIconUtils parsing & quota rules', () => {
  test('parses built-in, uploaded custom, and https URL icon descriptors and rejects unsafe URLs', () => {
    expect(parseIconValue('broadsword')).toEqual({
      kind: 'builtin',
      iconName: 'broadsword',
      mode: 'silhouette',
    });

    const customVal = formatCustomIconValue('user-1', 'abc123', 'color');
    expect(customVal).toBe('custom:user-1:abc123:color');
    expect(parseIconValue(customVal)).toEqual({
      kind: 'custom',
      uid: 'user-1',
      iconId: 'abc123',
      mode: 'color',
    });
    expect(isColorIconValue(customVal)).toBe(true);

    const urlVal = formatUrlIconValue('https://cdn.example.com/icons/potion.png', 'silhouette');
    expect(urlVal).toBe('url:silhouette:https://cdn.example.com/icons/potion.png');
    expect(parseIconValue(urlVal)).toEqual({
      kind: 'url',
      mode: 'silhouette',
      src: 'https://cdn.example.com/icons/potion.png',
    });
    expect(isColorIconValue(urlVal)).toBe(false);

    expect(() => formatUrlIconValue('http://insecure.example.com/a.png')).toThrow();
    expect(() => formatUrlIconValue('javascript:alert(1)')).toThrow();
    expect(parseIconValue('url:color:http://insecure.example.com/a.png')).toBeNull();
  });

  test('caches user icon packs locally and refetches once when a newly shared icon ID is missing', async () => {
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ icons: [{ id: 'first', name: 'First', src: SAMPLE_WEBP, mode: 'silhouette' }] }),
    });

    const pack1 = await fetchUserIconPack('dm-uid');
    expect(pack1).toHaveLength(1);
    expect(getDoc).toHaveBeenCalledTimes(1);

    // Second read hits cache without touching Firestore
    const pack2 = await fetchUserIconPack('dm-uid');
    expect(pack2).toHaveLength(1);
    expect(getDoc).toHaveBeenCalledTimes(1);

    // DM uploads 'second'; resolving 'second' sees cache miss and performs one forced refresh
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        icons: [
          { id: 'second', name: 'Second', src: SAMPLE_WEBP, mode: 'color' },
          { id: 'first', name: 'First', src: SAMPLE_WEBP, mode: 'silhouette' },
        ],
      }),
    });

    const resolved = await resolveCustomIconEntry('dm-uid', 'second');
    expect(resolved).toMatchObject({ id: 'second', mode: 'color' });
    expect(getDoc).toHaveBeenCalledTimes(2);
  });

  test('enforces the 25 uploaded icons per user limit and supports deletion', async () => {
    const fullPack = Array.from({ length: MAX_CUSTOM_ICONS }, (_, idx) => ({
      id: `icon-${idx}`,
      name: `Icon ${idx}`,
      src: SAMPLE_WEBP,
      mode: 'silhouette',
    }));

    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ icons: fullPack }),
    });

    await expect(
      saveUserCustomIcon('user-1', { name: 'Overflow', src: SAMPLE_WEBP, mode: 'silhouette' })
    ).rejects.toThrow(/limit of 25/i);
    expect(setDoc).not.toHaveBeenCalled();

    // Deleting frees a slot
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ icons: fullPack }),
    });
    const remaining = await deleteUserCustomIcon('user-1', 'icon-0');
    expect(remaining).toHaveLength(MAX_CUSTOM_ICONS - 1);
    expect(setDoc).toHaveBeenCalledWith(
      'users/user-1/customIcons/pack',
      expect.objectContaining({ icons: expect.any(Array) })
    );
  });
});

describe('DynamicIcon, IconPicker, InventoryItemVisual, and CompendiumBrowser fallback', () => {
  test('renders built-in SVGs, URL icons in silhouette or color mode, and fallback on broken URL', async () => {
    const { rerender, container } = render(<DynamicIcon iconName="broadsword" className="slot-icon" />);
    expect(screen.getByTestId('svg-broadsword')).toBeInTheDocument();

    rerender(<DynamicIcon iconName="url:silhouette:https://example.com/sword.webp" className="slot-icon" />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://example.com/sword.webp');
    expect(img).toHaveClass('dynamic-icon__img--silhouette');

    rerender(<DynamicIcon iconName="url:color:https://example.com/sword.webp" className="slot-icon" />);
    expect(container.querySelector('img')).toHaveClass('dynamic-icon__img--color');

    // Simulate broken remote image URL -> falls back to SVG QuestionMarkCircleIcon
    act(() => {
      fireEvent.error(container.querySelector('img'));
    });
    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  test('CompendiumBrowser uses black book_black fallback when an item has no icon', () => {
    const entries = [
      { key: 'custom:1', item: { id: '1', name: 'Mystery Scroll', type: 'Magic', w: 1, h: 1 }, source: 'Custom' },
    ];
    render(
      <CompendiumBrowser
        entries={entries}
        selectedKey="custom:1"
        onSelect={jest.fn()}
        isLoading={false}
      />
    );
    // Both list badge and detail heading badge render book_black instead of white BookOpenIcon
    expect(screen.getAllByTestId('svg-book-black')).toHaveLength(2);
  });

  test('InventoryItemVisual applies color watermark modifier only for color-mode custom icons', () => {
    const { container, rerender } = render(
      <InventoryItemVisual
        item={{ name: 'Ruby', type: 'Treasure', icon: 'url:silhouette:https://example.com/ruby.png' }}
        isTextVisible={true}
      />
    );
    expect(container.querySelector('.inventory-item__icon')).not.toHaveClass('inventory-item__icon--color');

    rerender(
      <InventoryItemVisual
        item={{ name: 'Ruby', type: 'Treasure', icon: 'url:color:https://example.com/ruby.png' }}
        isTextVisible={true}
      />
    );
    expect(container.querySelector('.inventory-item__icon')).toHaveClass('inventory-item__icon--color');
  });

  test('IconPicker lets user link an external HTTPS image URL and toggle Original colors style', async () => {
    const onSelectIcon = jest.fn();
    const onClose = jest.fn();
    render(<IconPicker onSelectIcon={onSelectIcon} onClose={onClose} />);

    userEvent.click(screen.getByRole('tab', { name: /Image URL/i }));
    userEvent.type(screen.getByLabelText('Image URL'), 'https://example.com/relic.png');
    userEvent.click(screen.getByRole('button', { name: 'Original colors' }));
    userEvent.click(screen.getByRole('button', { name: 'Use Image URL' }));

    await waitFor(() => {
      expect(onSelectIcon).toHaveBeenCalledWith('url:color:https://example.com/relic.png');
    });
  });

  test('DynamicIcon resolves uploaded custom icons and IconPicker supports selecting and deleting them', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        icons: [{ id: 'helm99', name: 'Dragon Helm', src: SAMPLE_WEBP, mode: 'silhouette' }],
      }),
    });

    const { container } = render(
      <DynamicIcon iconName="custom:user-1:helm99:silhouette" className="slot-icon" />
    );

    await waitFor(() => {
      expect(container.querySelector('img')).toHaveAttribute('src', SAMPLE_WEBP);
    });
    expect(container.querySelector('img')).toHaveClass('dynamic-icon__img--silhouette');

    const onSelectIcon = jest.fn();
    render(<IconPicker onSelectIcon={onSelectIcon} onClose={jest.fn()} />);

    const selectBtn = await screen.findByRole('button', { name: 'Select Dragon Helm' });
    userEvent.click(selectBtn);
    expect(onSelectIcon).toHaveBeenCalledWith('custom:user-1:helm99:silhouette');

    userEvent.click(screen.getByRole('button', { name: 'Delete Dragon Helm' }));
    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        'users/user-1/customIcons/pack',
        expect.objectContaining({ icons: [] })
      );
    });
  });
});
