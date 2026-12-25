import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  BanknotesIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  UserGroupIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { db } from '../../firebase';
import { collection, doc, getDocs, updateDoc, writeBatch } from 'firebase/firestore';
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import useDialog from '../../hooks/useDialog';
import ActionModal from '../ui/ActionModal';
import ThemePresetPicker from './ThemePresetPicker';
import {
  applyCampaignThemeToDocument,
  resolveCampaignThemeId,
} from '../../utils/themeUtils';
import {
  CURRENCY_PRESETS,
  formatCurrencyAmount,
  normalizeCurrencyConfig,
} from '../../utils/currencyUtils';
import './CampaignSettings.css';

const MIN_GRID_DIMENSION = 1;
const MAX_GRID_DIMENSION = 50;
const COIN_SLOTS = [
  { key: 'gp', color: 'gold', placeholderName: 'Gold', placeholderSymbol: 'GP', defaultRate: 10 },
  { key: 'sp', color: 'silver', placeholderName: 'Silver', placeholderSymbol: 'SP', defaultRate: 10 },
  { key: 'cp', color: 'copper', placeholderName: 'Copper', placeholderSymbol: 'CP', defaultRate: 1 },
];

function SortablePlayerRow({ id, name, isDM, isVisible, onVisibilityChange, onRemovePlayer }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li ref={setNodeRef} style={style} {...attributes} className="campaign-settings__player">
      <div className="campaign-settings__player-identity">
        <button
          type="button"
          {...listeners}
          className="campaign-settings__drag-handle"
          aria-label={`Reorder ${name || 'player'}`}
          title="Drag to reorder"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
            <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
          </svg>
        </button>
        <span className="campaign-settings__player-name">{name || 'Unknown Player'}</span>
        {isDM && <span className="campaign-settings__player-badge">DM</span>}
      </div>
      <div className="campaign-settings__player-controls">
        <label className="campaign-settings__visibility-label" title="Toggle inventory visibility">
          <input
            type="checkbox"
            checked={isVisible}
            onChange={() => onVisibilityChange(id)}
            aria-label={`Show ${name || 'player'}`}
            className="campaign-settings__checkbox"
          />
          <span>Visible</span>
        </label>
        {!isDM && (
          <button
            type="button"
            onClick={() => onRemovePlayer(id, name)}
            className="campaign-settings__player-remove"
            aria-label={`Remove ${name || 'player'} from campaign`}
            title="Remove player"
          >
            <TrashIcon aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}

export default function CampaignSettings({
  campaign,
  inventories = {},
  playerProfiles = {},
  onClose,
}) {
  const formId = useId();
  const savedTheme = resolveCampaignThemeId(campaign.theme);
  const initialCurrency = useMemo(
    () => normalizeCurrencyConfig(campaign.currencyConfig),
    [campaign.currencyConfig]
  );

  const [activeTab, setActiveTab] = useState('general');

  // General & Theme state
  const [campaignName, setCampaignName] = useState(campaign.name || '');
  const [campaignTheme, setCampaignTheme] = useState(savedTheme);
  const [defaultBackpackSize, setDefaultBackpackSize] = useState({
    width: campaign.defaultBackpackSize?.width ?? 10,
    height: campaign.defaultBackpackSize?.height ?? 5,
  });
  const [defaultWeightUnit, setDefaultWeightUnit] = useState(
    campaign.defaultWeightUnit === 'kg' ? 'kg' : 'lbs'
  );

  // Currency state
  const [currencyEnabled, setCurrencyEnabled] = useState(initialCurrency.enabled);
  const [allowDecimals, setAllowDecimals] = useState(initialCurrency.decimals);
  const [denominations, setDenominations] = useState(() =>
    initialCurrency.denominations.map((d) => ({ ...d }))
  );

  // Party & Layout state
  const hasPartyData = Array.isArray(campaign.players) || Boolean(campaign.layout);
  const initialOrder = useMemo(() => {
    const baseOrder = campaign.layout?.order || campaign.players || [];
    const allMembers = campaign.players || [];
    const missing = allMembers.filter((id) => !baseOrder.includes(id));
    return [...baseOrder.filter((id) => !allMembers.length || allMembers.includes(id)), ...missing];
  }, [campaign]);
  const [playerOrder, setPlayerOrder] = useState(initialOrder);
  const [visiblePlayers, setVisiblePlayers] = useState(campaign.layout?.visible || {});
  const [lootEnabled, setLootEnabled] = useState(campaign.layout?.lootEnabled !== false);
  const [lockPlayerCharacterSettings, setLockPlayerCharacterSettings] = useState(
    Boolean(campaign.lockPlayerCharacterSettings)
  );
  const [allowDMEditCharacters, setAllowDMEditCharacters] = useState(
    Boolean(campaign.allowDMEditCharacters || campaign.lockPlayerCharacterSettings)
  );
  const [playerToRemove, setPlayerToRemove] = useState(null);

  const [loading, setLoading] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    })
  );

  // Live-preview the selected theme locally while editing
  useEffect(() => {
    applyCampaignThemeToDocument(campaignTheme);
  }, [campaignTheme]);

  const handleCancel = () => {
    if (loading) return;
    applyCampaignThemeToDocument(savedTheme);
    onClose();
  };

  const dialogRef = useDialog({
    onClose: handleCancel,
    busy: loading,
    suspended: Boolean(playerToRemove),
  });

  const applyCurrencyPreset = (presetConfig) => {
    setCurrencyEnabled(presetConfig.enabled);
    setAllowDecimals(presetConfig.decimals);
    if (presetConfig.enabled) {
      setDenominations(presetConfig.denominations.map((d) => ({ ...d })));
    }
  };

  const handleUpdateDenom = (index, field, val) => {
    setDenominations((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: val } : item))
    );
  };

  const handleAddDenomination = () => {
    if (denominations.length >= 3) return;
    const nextIdx = denominations.length;
    const slot = COIN_SLOTS[nextIdx];
    setDenominations((prev) => {
      // Scale up existing coins if adding a smaller coin when rates are currently 1
      const adjusted = prev.map((d, i) => ({
        ...d,
        rate: prev.length === 1 && Number(d.rate) === 1 ? 10 : d.rate,
        key: COIN_SLOTS[i].key,
        color: COIN_SLOTS[i].color,
      }));
      return [
        ...adjusted,
        {
          key: slot.key,
          name: slot.placeholderName,
          symbol: slot.placeholderSymbol,
          rate: 1,
          color: slot.color,
        },
      ];
    });
  };

  const handleRemoveDenomination = (index) => {
    if (denominations.length <= 1) return;
    setDenominations((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((d, i, arr) => ({
          ...d,
          key: COIN_SLOTS[i].key,
          color: COIN_SLOTS[i].color,
          rate: arr.length === 1 ? 1 : d.rate,
        }))
    );
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setPlayerOrder((items) => {
        const oldIndex = items.indexOf(active.id);
        const newIndex = items.indexOf(over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const handleVisibilityChange = (playerId) => {
    setVisiblePlayers((prev) => ({
      ...prev,
      [playerId]: !(prev[playerId] ?? true),
    }));
  };

  const requestRemovePlayer = (playerId, playerName) => {
    if (playerId === campaign.dmId) {
      toast.error('The DM inventory cannot be removed from the campaign.');
      return;
    }
    setPlayerToRemove({ id: playerId, name: playerName || 'Unknown Player' });
  };

  const handleRemovePlayer = async (playerId, playerName) => {
    if (playerId === campaign.dmId) return;
    setLoading(true);
    try {
      const batch = writeBatch(db);
      const inventoryRef = doc(db, 'campaigns', campaign.id, 'inventories', playerId);
      const containersSnap = await getDocs(collection(inventoryRef, 'containers'));
      containersSnap.forEach((cDoc) => batch.delete(cDoc.ref));
      batch.delete(inventoryRef);

      const campaignDocRef = doc(db, 'campaigns', campaign.id);
      const currentPlayers = campaign.players || [];
      const newPlayers = currentPlayers.filter((p) => p !== playerId);
      const newOrder = playerOrder.filter((p) => p !== playerId);
      const newVisible = Object.fromEntries(
        Object.entries(visiblePlayers).filter(([id]) => newPlayers.includes(id))
      );

      batch.update(campaignDocRef, {
        players: newPlayers,
        'layout.order': newOrder,
        'layout.visible': newVisible,
      });

      await batch.commit();
      toast.success(`${playerName} has been removed from the campaign.`);
      setPlayerOrder(newOrder);
      setPlayerToRemove(null);
    } catch (error) {
      console.error(error);
      toast.error('Failed to remove player.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const trimmedName = campaignName.trim();
    if (!trimmedName) {
      setActiveTab('general');
      toast.error('Enter a campaign name.');
      return;
    }

    const width = Number(defaultBackpackSize.width);
    const height = Number(defaultBackpackSize.height);
    const validDimension = (value) =>
      Number.isInteger(value) && value >= MIN_GRID_DIMENSION && value <= MAX_GRID_DIMENSION;

    if (!validDimension(width) || !validDimension(height)) {
      setActiveTab('general');
      toast.error(
        `Backpack dimensions must be whole numbers between ${MIN_GRID_DIMENSION} and ${MAX_GRID_DIMENSION}.`
      );
      return;
    }

    if (currencyEnabled) {
      for (const denom of denominations) {
        if (!String(denom.name || '').trim() || !String(denom.symbol || '').trim()) {
          setActiveTab('currency');
          toast.error('Each currency denomination needs a name and short symbol.');
          return;
        }
        if (denominations.length > 1) {
          const rateNum = Number(denom.rate);
          if (!Number.isInteger(rateNum) || rateNum < 1) {
            setActiveTab('currency');
            toast.error('Currency conversion values must be positive whole numbers (1 or greater).');
            return;
          }
        }
      }
    }

    const normalizedCurrency = normalizeCurrencyConfig({
      enabled: currencyEnabled,
      decimals: allowDecimals,
      denominations,
    });

    setLoading(true);
    try {
      const campaignDocRef = doc(db, 'campaigns', campaign.id);
      const updatePayload = {
        name: trimmedName,
        theme: resolveCampaignThemeId(campaignTheme),
        defaultBackpackSize: { width, height },
        defaultWeightUnit,
        currencyConfig: normalizedCurrency,
      };

      if (hasPartyData) {
        const activePlayers = campaign.players || playerOrder;
        updatePayload['layout.order'] = playerOrder;
        updatePayload['layout.lootEnabled'] = lootEnabled;
        updatePayload['layout.visible'] = Object.fromEntries(
          Object.entries(visiblePlayers).filter(([id]) => activePlayers.includes(id))
        );
      }

      const effectiveAllowDMEdit = lockPlayerCharacterSettings || allowDMEditCharacters;
      if (
        hasPartyData ||
        effectiveAllowDMEdit !== Boolean(campaign.allowDMEditCharacters) ||
        lockPlayerCharacterSettings
      ) {
        updatePayload.allowDMEditCharacters = effectiveAllowDMEdit;
      }

      if (lockPlayerCharacterSettings !== Boolean(campaign.lockPlayerCharacterSettings)) {
        updatePayload.lockPlayerCharacterSettings = lockPlayerCharacterSettings;
      }

      await updateDoc(campaignDocRef, updatePayload);
      toast.success('Campaign settings updated!');
      onClose();
    } catch (error) {
      toast.error('Failed to update campaign settings.');
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="campaign-settings"
      onClick={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      {playerToRemove && (
        <ActionModal
          title="Remove Player"
          message={`Are you sure you want to remove ${playerToRemove.name} from the campaign? This will permanently delete their inventory and bags.`}
          confirmLabel={loading ? 'Removing...' : 'Remove player'}
          variant="danger"
          busy={loading}
          onClose={() => setPlayerToRemove(null)}
          onConfirm={() => handleRemovePlayer(playerToRemove.id, playerToRemove.name)}
        />
      )}

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${formId}-title`}
        tabIndex={-1}
        className="campaign-settings__dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="campaign-settings__header">
          <h3 id={`${formId}-title`} className="campaign-settings__title">Campaign Settings</h3>
          <button
            type="button"
            disabled={loading}
            onClick={handleCancel}
            className="campaign-settings__close"
            aria-label="Close campaign settings"
            title="Close"
          >
            <XMarkIcon aria-hidden="true" />
          </button>
        </div>

        <div className="campaign-settings__tabs" role="tablist" aria-label="Campaign setting categories">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            onClick={() => setActiveTab('general')}
            className={`campaign-settings__tab${activeTab === 'general' ? ' campaign-settings__tab--active' : ''}`}
          >
            <SparklesIcon aria-hidden="true" />
            <span>General &amp; Theme</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'currency'}
            onClick={() => setActiveTab('currency')}
            className={`campaign-settings__tab${activeTab === 'currency' ? ' campaign-settings__tab--active' : ''}`}
          >
            <BanknotesIcon aria-hidden="true" />
            <span>Currency</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'party'}
            onClick={() => setActiveTab('party')}
            className={`campaign-settings__tab${activeTab === 'party' ? ' campaign-settings__tab--active' : ''}`}
          >
            <UserGroupIcon aria-hidden="true" />
            <span>Party &amp; Layout</span>
          </button>
        </div>

        <form onSubmit={handleSave} className="campaign-settings__form" noValidate>
          <div className="campaign-settings__body">
            {activeTab === 'general' && (
              <div className="campaign-settings__panel">
                <div>
                  <label htmlFor={`${formId}-name`} className="campaign-settings__label">Campaign Name</label>
                  <input
                    id={`${formId}-name`}
                    type="text"
                    required
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    className="campaign-settings__input campaign-settings__input--name"
                  />
                </div>

                <div className="campaign-settings__defaults-grid">
                  <div>
                    <span className="campaign-settings__label">Default Backpack Size</span>
                    <div className="campaign-settings__dimensions">
                      <div>
                        <label htmlFor={`${formId}-width`} className="campaign-settings__label campaign-settings__label--small">Width</label>
                        <input
                          id={`${formId}-width`}
                          type="number"
                          min={MIN_GRID_DIMENSION}
                          max={MAX_GRID_DIMENSION}
                          step="1"
                          required
                          value={defaultBackpackSize.width}
                          onChange={(e) => setDefaultBackpackSize({ ...defaultBackpackSize, width: e.target.value })}
                          className="campaign-settings__input campaign-settings__input--dimension"
                        />
                      </div>
                      <div>
                        <label htmlFor={`${formId}-height`} className="campaign-settings__label campaign-settings__label--small">Height</label>
                        <input
                          id={`${formId}-height`}
                          type="number"
                          min={MIN_GRID_DIMENSION}
                          max={MAX_GRID_DIMENSION}
                          step="1"
                          required
                          value={defaultBackpackSize.height}
                          onChange={(e) => setDefaultBackpackSize({ ...defaultBackpackSize, height: e.target.value })}
                          className="campaign-settings__input campaign-settings__input--dimension"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="campaign-settings__label">Default Weight Unit</span>
                    <label htmlFor={`${formId}-weight-unit`} className="campaign-settings__label campaign-settings__label--small">Unit</label>
                    <select
                      id={`${formId}-weight-unit`}
                      value={defaultWeightUnit}
                      onChange={(e) => setDefaultWeightUnit(e.target.value)}
                      className="campaign-settings__input campaign-settings__select"
                    >
                      <option value="lbs">Pounds (lbs)</option>
                      <option value="kg">Kilograms (kg)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <span id={`${formId}-theme`} className="campaign-settings__label">Campaign Theme</span>
                  <ThemePresetPicker
                    value={campaignTheme}
                    onChange={setCampaignTheme}
                    disabled={loading}
                    labelId={`${formId}-theme`}
                  />
                </div>
              </div>
            )}

            {activeTab === 'currency' && (
              <div className="campaign-settings__panel">
                <div>
                  <span className="campaign-settings__label">Quick Presets</span>
                  <div className="campaign-settings__presets">
                    {CURRENCY_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyCurrencyPreset(preset.config)}
                        className="campaign-settings__preset-pill"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="campaign-settings__toggles">
                  <label className="campaign-settings__toggle-row">
                    <input
                      type="checkbox"
                      checked={currencyEnabled}
                      onChange={(e) => setCurrencyEnabled(e.target.checked)}
                      className="campaign-settings__checkbox"
                    />
                    <span>Enable currency &amp; player wallets</span>
                  </label>

                  {currencyEnabled && (
                    <label className="campaign-settings__toggle-row">
                      <input
                        type="checkbox"
                        checked={allowDecimals}
                        onChange={(e) => setAllowDecimals(e.target.checked)}
                        className="campaign-settings__checkbox"
                      />
                      <span>Allow decimal amounts (e.g. 12.50)</span>
                    </label>
                  )}
                </div>

                {currencyEnabled && (
                  <>
                    <div className="campaign-settings__denoms">
                      <div className="campaign-settings__denoms-header">
                        <span className="campaign-settings__label" style={{ marginBottom: 0 }}>
                          Denominations ({denominations.length}/3)
                        </span>
                        {denominations.length < 3 && (
                          <button
                            type="button"
                            onClick={handleAddDenomination}
                            className="campaign-settings__add-coin"
                          >
                            <PlusIcon aria-hidden="true" />
                            <span>Add coin</span>
                          </button>
                        )}
                      </div>

                      {denominations.length > 1 && (
                        <p className="campaign-settings__hint">
                          Set each coin&apos;s relative value in base units (for example: Gold = 100, Silver = 10, Copper = 1) so merchant purchases can make change automatically.
                        </p>
                      )}

                      <div className="campaign-settings__denom-list">
                        {denominations.map((denom, idx) => (
                          <div
                            key={denom.key}
                            className={`campaign-settings__denom-row${denominations.length > 1 ? ' campaign-settings__denom-row--multi' : ''}`}
                          >
                            <span
                              className={`campaign-settings__coin-dot wallet__coin--${denom.color || COIN_SLOTS[idx].color}`}
                              aria-hidden="true"
                            >
                              ●
                            </span>
                            <div className="campaign-settings__denom-field">
                              <label
                                htmlFor={`${formId}-coin-name-${idx}`}
                                className="campaign-settings__label campaign-settings__label--small"
                              >
                                Name
                              </label>
                              <input
                                id={`${formId}-coin-name-${idx}`}
                                aria-label={`Coin ${idx + 1} name`}
                                type="text"
                                maxLength={30}
                                placeholder={idx === 0 ? 'Eurodollars' : COIN_SLOTS[idx].placeholderName}
                                value={denom.name}
                                onChange={(e) => handleUpdateDenom(idx, 'name', e.target.value)}
                                className="campaign-settings__input"
                              />
                            </div>
                            <div className="campaign-settings__denom-field campaign-settings__denom-field--short">
                              <label
                                htmlFor={`${formId}-coin-sym-${idx}`}
                                className="campaign-settings__label campaign-settings__label--small"
                              >
                                Symbol
                              </label>
                              <input
                                id={`${formId}-coin-sym-${idx}`}
                                aria-label={`Coin ${idx + 1} symbol`}
                                type="text"
                                maxLength={10}
                                placeholder={idx === 0 ? 'eb' : COIN_SLOTS[idx].placeholderSymbol}
                                value={denom.symbol}
                                onChange={(e) => handleUpdateDenom(idx, 'symbol', e.target.value)}
                                className="campaign-settings__input"
                              />
                            </div>
                            {denominations.length > 1 && (
                              <div className="campaign-settings__denom-field campaign-settings__denom-field--rate">
                                <label
                                  htmlFor={`${formId}-coin-rate-${idx}`}
                                  className="campaign-settings__label campaign-settings__label--small"
                                >
                                  Value
                                </label>
                                <input
                                  id={`${formId}-coin-rate-${idx}`}
                                  aria-label={`Coin ${idx + 1} value`}
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={denom.rate}
                                  onChange={(e) => handleUpdateDenom(idx, 'rate', e.target.value)}
                                  className="campaign-settings__input"
                                />
                              </div>
                            )}
                            {denominations.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveDenomination(idx)}
                                className="campaign-settings__remove-coin"
                                aria-label={`Remove ${denom.name || `coin ${idx + 1}`}`}
                                title="Remove denomination"
                              >
                                <TrashIcon aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="campaign-settings__wallet-preview">
                      <span className="campaign-settings__preview-label">Wallet preview:</span>
                      <div className="wallet__summary wallet__summary--readonly">
                        {denominations.map((denom, idx) => {
                          const sampleVal = idx === 0 ? (allowDecimals ? 125.5 : 120) : idx === 1 ? 5 : 0;
                          return (
                            <span
                              key={denom.key}
                              className={`wallet__coin--${denom.color || COIN_SLOTS[idx].color}`}
                            >
                              {formatCurrencyAmount(sampleVal, allowDecimals)} {denom.symbol || '?'}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'party' && (
              <div className="campaign-settings__panel">
                <label className="campaign-settings__loot-toggle">
                  <input
                    type="checkbox"
                    checked={lootEnabled}
                    onChange={(e) => setLootEnabled(e.target.checked)}
                    disabled={loading}
                    className="campaign-settings__checkbox"
                  />
                  <div className="campaign-settings__loot-text">
                    <span className="campaign-settings__loot-title">Shared loot pile</span>
                    <span className="campaign-settings__hint" style={{ margin: 0 }}>
                      Allows players to pick up and drop items in a shared party loot area.
                    </span>
                  </div>
                  <span className="campaign-settings__loot-badge" aria-hidden="true">
                    {lootEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </label>

                <label className="campaign-settings__loot-toggle">
                  <input
                    type="checkbox"
                    checked={allowDMEditCharacters}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAllowDMEditCharacters(checked);
                      if (!checked) {
                        setLockPlayerCharacterSettings(false);
                      }
                    }}
                    disabled={loading}
                    className="campaign-settings__checkbox"
                  />
                  <div className="campaign-settings__loot-text">
                    <span className="campaign-settings__loot-title">Allow DM to edit player characters</span>
                    <span className="campaign-settings__hint" style={{ margin: 0 }}>
                      {lockPlayerCharacterSettings
                        ? 'Enabled while player character settings are locked to the DM.'
                        : 'Lets the DM edit character settings, bags, and coin pouches by default. Players can override this in their character settings.'}
                    </span>
                  </div>
                  <span className="campaign-settings__loot-badge" aria-hidden="true">
                    {allowDMEditCharacters ? 'Enabled' : 'Disabled'}
                  </span>
                </label>

                <label className="campaign-settings__loot-toggle campaign-settings__loot-toggle--sub">
                  <input
                    type="checkbox"
                    checked={lockPlayerCharacterSettings}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setLockPlayerCharacterSettings(checked);
                      if (checked) {
                        setAllowDMEditCharacters(true);
                      }
                    }}
                    disabled={loading}
                    className="campaign-settings__checkbox"
                  />
                  <div className="campaign-settings__loot-text">
                    <span className="campaign-settings__loot-title">Prevent players from changing character settings</span>
                    <span className="campaign-settings__hint" style={{ margin: 0 }}>
                      Only the DM can change character names, carrying capacity, and bags. Players can still view settings and leave the campaign, and are told the DM enabled this setting.
                    </span>
                  </div>
                  <span className="campaign-settings__loot-badge" aria-hidden="true">
                    {lockPlayerCharacterSettings ? 'Locked' : 'Unlocked'}
                  </span>
                </label>

                <div>
                  <span className="campaign-settings__label">Party Order &amp; Visibility</span>
                  <p className="campaign-settings__hint">
                    Drag members to change the display order of inventories for everyone in the campaign.
                  </p>
                  {playerOrder.length === 0 ? (
                    <p className="campaign-settings__empty">No characters in this campaign yet.</p>
                  ) : (
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                      <SortableContext items={playerOrder} strategy={verticalListSortingStrategy}>
                        <ul className="campaign-settings__player-list">
                          {playerOrder.map((playerId) => {
                            const isMemberDM = playerId === campaign.dmId;
                            const memberName = isMemberDM
                              ? 'DM workspace'
                              : inventories[playerId]?.characterName ||
                                playerProfiles[playerId]?.displayName ||
                                'Character';
                            return (
                              <SortablePlayerRow
                                key={playerId}
                                id={playerId}
                                name={memberName}
                                isDM={isMemberDM}
                                isVisible={visiblePlayers[playerId] ?? true}
                                onVisibilityChange={handleVisibilityChange}
                                onRemovePlayer={requestRemovePlayer}
                              />
                            );
                          })}
                        </ul>
                      </SortableContext>
                    </DndContext>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="campaign-settings__actions">
            <button
              type="button"
              onClick={handleCancel}
              disabled={loading}
              className="campaign-settings__button campaign-settings__button--cancel"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="campaign-settings__button campaign-settings__button--save"
            >
              {loading ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
