import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { doc, updateDoc } from 'firebase/firestore';
import CampaignSettings from '../components/campaign/CampaignSettings';

jest.mock('../firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  updateDoc: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  doc.mockImplementation((...parts) => ({ path: parts.slice(1).join('/') }));
  updateDoc.mockResolvedValue();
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

  await waitFor(() => expect(updateDoc).toHaveBeenCalledWith(
    { path: 'campaigns/camp-1' },
    { name: 'Barovia', defaultBackpackSize: { width: 12, height: 8 } }
  ));
  expect(onClose).toHaveBeenCalledTimes(1);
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
