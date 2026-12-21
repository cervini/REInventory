import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { doc, updateDoc } from 'firebase/firestore';
import {
  CAMPAIGN_THEMES,
  DEFAULT_CAMPAIGN_THEME,
  applyCampaignThemeToDocument,
  getCampaignTheme,
  resolveCampaignThemeId,
} from '../utils/themeUtils';
import { CampaignThemeModal } from '../components/campaign/ThemePresetPicker';

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  updateDoc: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  delete document.documentElement.dataset.campaignTheme;
  doc.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  updateDoc.mockResolvedValue(undefined);
});

afterEach(() => {
  delete document.documentElement.dataset.campaignTheme;
});

test('defines all 6 TTRPG presets and cleanly applies or clears the root theme attribute', () => {
  expect(CAMPAIGN_THEMES.map((t) => t.id)).toEqual([
    'fantasy',
    'cyberpunk',
    'vampire',
    'eldritch',
    'wasteland',
    'space',
  ]);
  expect(resolveCampaignThemeId('unknown-theme')).toBe(DEFAULT_CAMPAIGN_THEME);
  expect(getCampaignTheme('eldritch').name).toContain('Eldritch');

  applyCampaignThemeToDocument('wasteland');
  expect(document.documentElement.dataset.campaignTheme).toBe('wasteland');

  applyCampaignThemeToDocument('fantasy');
  expect(document.documentElement.dataset.campaignTheme).toBeUndefined();
});

test('CampaignThemeModal live-previews, reverts on Cancel, and persists on Apply Theme', async () => {
  const onClose = jest.fn();
  const { unmount } = render(
    <CampaignThemeModal campaignId="camp-77" currentTheme="fantasy" onClose={onClose} />
  );

  userEvent.click(screen.getByRole('radio', { name: /Eldritch/i }));
  expect(document.documentElement.dataset.campaignTheme).toBe('eldritch');

  userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.documentElement.dataset.campaignTheme).toBeUndefined();
  expect(updateDoc).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
  unmount();

  const onApplyClose = jest.fn();
  render(<CampaignThemeModal campaignId="camp-77" currentTheme="fantasy" onClose={onApplyClose} />);
  userEvent.click(screen.getByRole('radio', { name: /Cyberpunk \/ Neon/i }));
  userEvent.click(screen.getByRole('button', { name: 'Apply Theme' }));

  await waitFor(() =>
    expect(updateDoc).toHaveBeenCalledWith({ path: 'campaigns/camp-77' }, { theme: 'cyberpunk' })
  );
  expect(onApplyClose).toHaveBeenCalledTimes(1);
});
