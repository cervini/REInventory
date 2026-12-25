import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { arrayUnion, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import toast from 'react-hot-toast';
import CampaignSelector from '../components/campaign/CampaignSelector';
import { useStarterPacks } from '../hooks/useStarterPacks';

jest.mock('../firebase', () => ({ auth: { currentUser: { uid: 'player' } }, db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  setDoc: jest.fn(),
  getDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  getDocs: jest.fn(),
  deleteDoc: jest.fn(),
  writeBatch: jest.fn(),
  updateDoc: jest.fn(),
  arrayUnion: jest.fn(),
}));
jest.mock('../hooks/useStarterPacks', () => ({ useStarterPacks: jest.fn() }));
jest.mock('../components/campaign/JoinCampaign', () => ({ campaignId, isDMAddingCharacter, onClose }) => (
  <div role="dialog" aria-label={isDMAddingCharacter ? 'Add character' : 'Join character'}>
    <span>{campaignId}</span>
    <button onClick={onClose}>Close</button>
  </div>
));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('../utils/codeGenerator', () => ({ generateJoinCode: () => 'ancient-dragon-keeper' }));
jest.mock('../components/ui/WhatsNewModal', () => ({
  __esModule: true,
  default: () => null,
  whatsNewConfig: { version: 'test', expiryDate: '2000-01-01' },
}));

const snapshot = (campaigns = []) => ({
  forEach: (callback) => campaigns.forEach(campaign => callback({
    id: campaign.id,
    data: () => campaign,
  })),
});

beforeEach(() => {
  jest.resetAllMocks();
  doc.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  getDocs.mockResolvedValue(snapshot());
  getDoc.mockResolvedValue({ exists: () => false });
  setDoc.mockResolvedValue();
  deleteDoc.mockResolvedValue();
  updateDoc.mockResolvedValue();
  arrayUnion.mockImplementation(value => ({ union: value }));
  useStarterPacks.mockReturnValue({ packs: [], isLoading: false, error: '', retry: jest.fn() });
  writeBatch.mockReturnValue({ set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() });
});

const JoinCampaignDialog = jest.requireActual('../components/campaign/JoinCampaign').default;

test('character dialog validates names, previews pack quantities and handles pack fetch errors', () => {
  const retry = jest.fn();
  useStarterPacks.mockReturnValue({ packs: [{ id: 'explorer', name: 'Explorer pack', items: [{ name: 'Torch', quantity: 3 }] }], isLoading: false, error: 'Could not load starter packs.', retry });
  render(<JoinCampaignDialog campaignId="ancient-dragon-keeper" onClose={jest.fn()} onJoinSuccess={jest.fn()} />);
  expect(screen.getByRole('dialog', { name: 'Join campaign' })).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByLabelText('Character name')).toHaveFocus();
  userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledTimes(1);
  userEvent.click(screen.getByRole('button', { name: 'Join campaign' }));
  expect(screen.getByText('Enter a character name.')).toBeInTheDocument();
  expect(getDoc).not.toHaveBeenCalled();
  userEvent.type(screen.getByLabelText('Character name'), 'Aria');
  expect(screen.queryByText('Enter a character name.')).not.toBeInTheDocument();
  userEvent.selectOptions(screen.getByLabelText('Starter pack'), 'explorer');
  expect(screen.getByRole('list', { name: 'Starter pack contents' })).toHaveTextContent('Torch3');
});

test('character dialog traps focus and dismisses with Escape when idle', () => {
  const onClose = jest.fn();
  render(<JoinCampaignDialog campaignId="code" onClose={onClose} onJoinSuccess={jest.fn()} />);
  const submit = screen.getByRole('button', { name: 'Join campaign' });
  submit.focus();
  fireEvent.keyDown(submit, { key: 'Tab' });
  expect(screen.getByRole('button', { name: 'Close character dialog' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true });
  expect(submit).toHaveFocus();
  fireEvent.keyDown(submit, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('joining locks duplicate requests and prevents dismissal while preserving player defaults', async () => {
  let finishLookup;
  getDoc.mockImplementation(() => new Promise(resolve => { finishLookup = resolve; }));
  const onClose = jest.fn();
  const onJoinSuccess = jest.fn();
  render(<JoinCampaignDialog campaignId="code" onClose={onClose} onJoinSuccess={onJoinSuccess} />);
  userEvent.type(screen.getByLabelText('Character name'), '  Aria  ');
  const form = screen.getByRole('form', { name: 'Join campaign' });
  act(() => { fireEvent.submit(form); fireEvent.submit(form); });
  expect(getDoc).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  fireEvent.click(document.querySelector('.join-campaign'));
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  await act(async () => finishLookup({ exists: () => true, data: () => ({ dmId: 'other', players: [], defaultBackpackSize: { width: 12, height: 6 } }) }));
  expect(batch.set).toHaveBeenNthCalledWith(1, { path: 'campaigns/code/inventories/player' }, { characterName: 'Aria', ownerId: 'player', trayItems: [], totalMaxWeight: 100, weightUnit: 'lbs', currency: { gp: 0, sp: 0, cp: 0 } });
  expect(batch.set).toHaveBeenNthCalledWith(2, { path: 'containers/backpack' }, { name: 'Backpack', gridItems: [], gridWidth: 12, gridHeight: 6, trackWeight: true });
  expect(batch.commit).toHaveBeenCalledTimes(1);
  expect(onJoinSuccess).toHaveBeenCalledWith('code');
});

test('DM retry reuses the same generated character id when an atomic batch fails', async () => {
  const originalCrypto = Object.getOwnPropertyDescriptor(global, 'crypto');
  const randomUUID = jest.fn(() => 'character-id');
  Object.defineProperty(global, 'crypto', { configurable: true, value: { randomUUID } });
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ dmId: 'player', players: [] }) });
    const batch = {
      set: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(),
    };
    writeBatch.mockReturnValue(batch);
    const onJoinSuccess = jest.fn();
    render(<JoinCampaignDialog campaignId="code" isDMAddingCharacter onClose={jest.fn()} onJoinSuccess={onJoinSuccess} />);
    userEvent.type(screen.getByLabelText('Character name'), 'Aria{enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not create your character');
    userEvent.click(screen.getByRole('button', { name: 'Add character' }));
    await waitFor(() => expect(onJoinSuccess).toHaveBeenCalledWith('code'));
    expect(randomUUID).toHaveBeenCalledTimes(1);
    expect(batch.commit).toHaveBeenCalledTimes(2);
    expect(batch.set).toHaveBeenCalledWith(
      { path: 'campaigns/code/inventories/character-id' },
      expect.objectContaining({ totalMaxWeight: 150, strength: 10, size: 'Medium', useCalculatedWeight: true })
    );
  } finally {
    if (originalCrypto) Object.defineProperty(global, 'crypto', originalCrypto);
    else delete global.crypto;
    errorLog.mockRestore();
  }
});

test('loading the list does not pretend a campaign is being created or joined', async () => {
  let finishLoading;
  const request = new Promise(resolve => { finishLoading = resolve; });
  getDocs.mockReturnValue(request);
  render(<CampaignSelector onCampaignSelected={jest.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading your campaigns');
  expect(screen.queryByText('You have no campaigns yet.')).not.toBeInTheDocument();
  expect(screen.queryByText('Creating...')).not.toBeInTheDocument();
  expect(screen.queryByText('Checking code...')).not.toBeInTheDocument();
  await act(async () => finishLoading(snapshot()));
  expect(screen.getByText('You have no campaigns yet.')).toBeInTheDocument();
});

test('queries both memberships and ownership and deduplicates their results', async () => {
  const campaign = { id: 'owned-code', name: 'Owned campaign', dmId: 'player', players: [] };
  getDocs.mockResolvedValueOnce(snapshot([campaign])).mockResolvedValueOnce(snapshot([campaign]));
  const onCampaignSelected = jest.fn();
  render(<CampaignSelector onCampaignSelected={onCampaignSelected} />);
  expect(await screen.findByRole('button', { name: 'Open Owned campaign' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Open Owned campaign' })).toHaveLength(1);
  expect(where).toHaveBeenCalledWith('players', 'array-contains', 'player');
  expect(where).toHaveBeenCalledWith('dmId', '==', 'player');
  expect(query).toHaveBeenCalledTimes(2);
  userEvent.click(screen.getByRole('button', { name: 'Open Owned campaign' }));
  expect(onCampaignSelected).toHaveBeenCalledWith('owned-code');
});

test('a failed fetch is distinct from an empty list and can be retried', async () => {
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    getDocs.mockRejectedValueOnce(new Error('network')).mockResolvedValue(snapshot());
    render(<CampaignSelector onCampaignSelected={jest.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your campaigns');
    expect(screen.queryByText('You have no campaigns yet.')).not.toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByText('You have no campaigns yet.')).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(4);
  } finally {
    errorLog.mockRestore();
  }
});

const ownedCampaign = { id: 'ancient-dragon-keeper', name: 'Dragon Keep', dmId: 'player', players: ['player'] };
const joinedCampaign = { id: 'silent-tower-walker', name: 'Amber Tower', dmId: 'other-dm', players: ['player'] };

const renderCampaigns = async (campaigns = [ownedCampaign, joinedCampaign], onCampaignSelected = jest.fn()) => {
  getDocs.mockResolvedValue(snapshot(campaigns));
  render(<CampaignSelector onCampaignSelected={onCampaignSelected} />);
  await waitFor(() => expect(screen.queryByText('Loading your campaigns...')).not.toBeInTheDocument());
  return onCampaignSelected;
};

test('uses the shared support link on the campaigns page', async () => {
  await renderCampaigns();
  const supportLink = screen.getByRole('link', { name: 'Support the project' });
  expect(supportLink).toHaveClass('buy-me-a-coffee-button');
  expect(supportLink).toHaveAttribute('href', 'https://ko-fi.com/cervini');
  expect(supportLink).toHaveAttribute('target', '_blank');
  expect(supportLink).toHaveAttribute('rel', 'noopener noreferrer');
  expect(supportLink.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

test('shows sorted campaigns with roles, codes and owner-only actions', async () => {
  await renderCampaigns();
  const rows = within(screen.getByRole('list', { name: 'Campaigns' })).getAllByRole('listitem');
  expect(within(rows[0]).getByRole('button', { name: 'Open Amber Tower' })).toBeInTheDocument();
  expect(within(rows[0]).getByText('Player')).toBeInTheDocument();
  expect(within(rows[0]).queryByRole('button', { name: /Delete campaign/ })).not.toBeInTheDocument();
  expect(within(rows[1]).getByText('DM')).toBeInTheDocument();
  expect(within(rows[1]).getByText('ancient-dragon-keeper')).toBeInTheDocument();
  expect(within(rows[1]).getByRole('button', { name: 'Add a character to Dragon Keep' })).toBeInTheDocument();
  expect(screen.getByText('2 campaigns')).toBeInTheDocument();
});

test('searches campaign names and codes without changing the total campaign count', async () => {
  await renderCampaigns();
  const search = screen.getByRole('searchbox', { name: 'Search campaigns' });
  userEvent.type(search, 'DRAGON');
  expect(screen.getByRole('button', { name: 'Open Dragon Keep' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Open Amber Tower' })).not.toBeInTheDocument();
  expect(screen.getByText('2 campaigns')).toBeInTheDocument();
  userEvent.clear(search);
  userEvent.type(search, 'silent-tower');
  expect(screen.getByRole('button', { name: 'Open Amber Tower' })).toBeInTheDocument();
  userEvent.clear(search);
  userEvent.type(search, 'not-found');
  expect(screen.getByRole('status')).toHaveTextContent('No matching campaigns.');
  expect(screen.getByRole('form', { name: 'Create campaign' })).toBeInTheDocument();
});

test('copies a campaign code and reports clipboard failures', async () => {
  const originalClipboard = navigator.clipboard;
  const writeText = jest.fn().mockResolvedValueOnce().mockRejectedValueOnce(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    await renderCampaigns();
    userEvent.click(screen.getByRole('button', { name: 'Copy code for Dragon Keep' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Campaign code copied.'));
    expect(writeText).toHaveBeenCalledWith('ancient-dragon-keeper');
    userEvent.click(screen.getByRole('button', { name: 'Copy code for Dragon Keep' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy the code.');
  } finally {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard });
  }
});

test('validates empty and whitespace campaign names without writes', async () => {
  await renderCampaigns([]);
  userEvent.click(screen.getByRole('button', { name: 'Create campaign', exact: true }));
  expect(getDoc).not.toHaveBeenCalled();
  userEvent.type(screen.getByLabelText('Campaign name'), '   ');
  userEvent.click(screen.getByRole('button', { name: 'Create campaign', exact: true }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a campaign name.');
  expect(setDoc).not.toHaveBeenCalled();
});

test('creates a campaign with Enter and preserves the DM inventory and backpack defaults', async () => {
  const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  const onCampaignSelected = await renderCampaigns([]);
  userEvent.type(screen.getByLabelText('Campaign name'), '  New adventure  {enter}');
  await waitFor(() => expect(onCampaignSelected).toHaveBeenCalledWith('ancient-dragon-keeper'));
  expect(batch.set).toHaveBeenNthCalledWith(1, { path: 'campaigns/ancient-dragon-keeper' }, {
    dmId: 'player', name: 'New adventure', theme: 'fantasy', players: ['player'],
    layout: { order: ['player'], visible: { player: true } },
  });
  expect(batch.set).toHaveBeenNthCalledWith(2, { path: 'campaigns/ancient-dragon-keeper/inventories/player' }, {
    characterName: 'DM', ownerId: 'player', trayItems: [],
  });
  expect(batch.set).toHaveBeenNthCalledWith(3, { path: 'containers/backpack' }, {
    name: 'Backpack', gridItems: [], gridWidth: 10, gridHeight: 5,
  });
  expect(batch.commit).toHaveBeenCalledTimes(1);
});

test('creates a campaign with a chosen theme preset and shows theme badges on themed campaigns', async () => {
  const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  const onCampaignSelected = await renderCampaigns([
    { id: 'night-city-run', name: 'Night City Run', theme: 'cyberpunk', dmId: 'player', players: ['player'] },
  ]);

  expect(within(screen.getByRole('list', { name: 'Campaigns' })).getByText('Cyberpunk')).toBeInTheDocument();

  userEvent.type(screen.getByLabelText('Campaign name'), 'Masquerade Chronicle');
  userEvent.click(screen.getByRole('radio', { name: /Gothic/i }));
  userEvent.click(screen.getByRole('button', { name: 'Create campaign', exact: true }));

  await waitFor(() => expect(onCampaignSelected).toHaveBeenCalledWith('ancient-dragon-keeper'));
  expect(batch.set).toHaveBeenNthCalledWith(1, { path: 'campaigns/ancient-dragon-keeper' }, {
    dmId: 'player',
    name: 'Masquerade Chronicle',
    theme: 'vampire',
    players: ['player'],
    layout: { order: ['player'], visible: { player: true } },
  });
});

test('creates a campaign with Kilograms selected as the default weight unit', async () => {
  const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  const onCampaignSelected = await renderCampaigns([]);

  userEvent.type(screen.getByLabelText('Campaign name'), 'Metric Quest');
  userEvent.selectOptions(screen.getByLabelText('Default weight unit'), 'kg');
  userEvent.click(screen.getByRole('button', { name: 'Create campaign', exact: true }));

  await waitFor(() => expect(onCampaignSelected).toHaveBeenCalledWith('ancient-dragon-keeper'));
  expect(batch.set).toHaveBeenNthCalledWith(1, { path: 'campaigns/ancient-dragon-keeper' }, {
    dmId: 'player',
    name: 'Metric Quest',
    theme: 'fantasy',
    defaultWeightUnit: 'kg',
    players: ['player'],
    layout: { order: ['player'], visible: { player: true } },
  });
});

test('creates a campaign with DM-only character settings enabled on creation', async () => {
  const batch = { set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn().mockResolvedValue() };
  writeBatch.mockReturnValue(batch);
  const onCampaignSelected = await renderCampaigns([]);

  userEvent.type(screen.getByLabelText('Campaign name'), 'Strict Campaign');
  userEvent.selectOptions(screen.getByLabelText('Character settings'), 'dm_only');
  userEvent.click(screen.getByRole('button', { name: 'Create campaign', exact: true }));

  await waitFor(() => expect(onCampaignSelected).toHaveBeenCalledWith('ancient-dragon-keeper'));
  expect(batch.set).toHaveBeenNthCalledWith(1, { path: 'campaigns/ancient-dragon-keeper' }, {
    dmId: 'player',
    name: 'Strict Campaign',
    theme: 'fantasy',
    allowDMEditCharacters: true,
    lockPlayerCharacterSettings: true,
    players: ['player'],
    layout: { order: ['player'], visible: { player: true } },
  });
});

test('creation locks duplicate requests and does not show a join progress label', async () => {
  let finishLookup;
  getDoc.mockImplementation(() => new Promise(resolve => { finishLookup = resolve; }));
  await renderCampaigns([]);
  userEvent.type(screen.getByLabelText('Campaign name'), 'New adventure');
  const form = screen.getByRole('form', { name: 'Create campaign' });
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(getDoc).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Creating...' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Join campaign', exact: true })).toBeDisabled();
  expect(screen.queryByText('Checking code...')).not.toBeInTheDocument();
  await act(async () => finishLookup({ exists: () => false }));
  expect(screen.getByRole('button', { name: 'Create campaign', exact: true })).toBeEnabled();
});

test('a code collision does not overwrite an existing campaign', async () => {
  getDoc.mockResolvedValue({ exists: () => true });
  await renderCampaigns([]);
  userEvent.type(screen.getByLabelText('Campaign name'), 'New adventure{enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not generate a unique code.');
  expect(getDoc).toHaveBeenCalledTimes(5);
  expect(setDoc).not.toHaveBeenCalled();
});

test('joining validates a code and opens the character modal for a new member', async () => {
  getDoc.mockResolvedValue({ exists: () => true, data: () => ({ dmId: 'other-dm', players: [] }) });
  await renderCampaigns([]);
  userEvent.click(screen.getByRole('button', { name: 'Join campaign', exact: true }));
  expect(getDoc).not.toHaveBeenCalled();
  userEvent.type(screen.getByLabelText('Campaign code'), '  silent-tower-walker  {enter}');
  expect(await screen.findByRole('dialog', { name: 'Join character' })).toHaveTextContent('silent-tower-walker');
  expect(doc).toHaveBeenCalledWith({}, 'campaigns', 'silent-tower-walker');
  expect(setDoc).not.toHaveBeenCalled();
  userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each([
  [{ dmId: 'other-dm', players: ['player'] }, 'member'],
  [{ dmId: 'player', players: [] }, 'owner missing from players'],
])('joining as an existing account opens the campaign without recreating inventory (%s)', async (campaign) => {
  getDoc.mockResolvedValue({ exists: () => true, data: () => campaign });
  const onCampaignSelected = await renderCampaigns([]);
  userEvent.type(screen.getByLabelText('Campaign code'), 'ancient-dragon-keeper{enter}');
  await waitFor(() => expect(onCampaignSelected).toHaveBeenCalledWith('ancient-dragon-keeper'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(setDoc).not.toHaveBeenCalled();
});

test('invalid or unknown codes give inline errors and allow correction', async () => {
  await renderCampaigns([]);
  userEvent.type(screen.getByLabelText('Campaign code'), 'bad/code{enter}');
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid campaign code.');
  expect(getDoc).not.toHaveBeenCalled();
  userEvent.clear(screen.getByLabelText('Campaign code'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  userEvent.type(screen.getByLabelText('Campaign code'), 'missing-code{enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Campaign not found.');
});

test('the owner add-character action opens the DM variant of the modal', async () => {
  await renderCampaigns();
  userEvent.click(screen.getByRole('button', { name: 'Add a character to Dragon Keep' }));
  expect(screen.getByRole('dialog', { name: 'Add character' })).toHaveTextContent('ancient-dragon-keeper');
  userEvent.click(screen.getByRole('button', { name: 'Close' }));
});

test('cancelling deletion makes no writes and confirming deletion removes only the selected row', async () => {
  await renderCampaigns();
  const deleteButton = screen.getByRole('button', { name: 'Delete campaign Dragon Keep' });
  userEvent.click(deleteButton);
  const dialog = screen.getByRole('dialog', { name: 'Delete Campaign' });
  userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(deleteDoc).not.toHaveBeenCalled();

  userEvent.click(deleteButton);
  const confirmDialog = screen.getByRole('dialog', { name: 'Delete Campaign' });
  userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete campaign' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Dragon Keep' })).not.toBeInTheDocument());
  expect(deleteDoc).toHaveBeenCalledWith({ path: 'campaigns/ancient-dragon-keeper' });
  expect(screen.getByRole('button', { name: 'Open Amber Tower' })).toBeInTheDocument();
});

test('deleting a campaign removes nested container documents before deleting inventories and campaign', async () => {
  const batchDelete = jest.fn();
  const batchCommit = jest.fn().mockResolvedValue();
  writeBatch.mockReturnValue({ delete: batchDelete, commit: batchCommit });
  const invRef = { path: 'campaigns/ancient-dragon-keeper/inventories/player' };
  const bagRef = { path: 'campaigns/ancient-dragon-keeper/inventories/player/containers/backpack' };
  await renderCampaigns();
  getDocs
    .mockResolvedValueOnce({ forEach: (cb) => cb({ id: 'player', ref: invRef }) })
    .mockResolvedValueOnce({ forEach: (cb) => cb({ id: 'backpack', ref: bagRef }) });

  userEvent.click(screen.getByRole('button', { name: 'Delete campaign Dragon Keep' }));
  const confirmDialog = screen.getByRole('dialog', { name: 'Delete Campaign' });
  userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete campaign' }));
  await waitFor(() => expect(deleteDoc).toHaveBeenCalledWith({ path: 'campaigns/ancient-dragon-keeper' }));

  expect(batchDelete).toHaveBeenNthCalledWith(1, bagRef);
  expect(batchDelete).toHaveBeenNthCalledWith(2, invRef);
  expect(batchCommit).toHaveBeenCalledTimes(1);
});