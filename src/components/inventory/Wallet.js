import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { useCampaignStore } from '../../stores/useCampaignStore';
import {
  formatCurrencyAmount,
  normalizeCurrencyConfig,
  roundCurrencyValue,
} from '../../utils/currencyUtils';
import './Wallet.css';

const COLOR_CLASS_MAP = {
  gold: 'wallet__coin--gold',
  silver: 'wallet__coin--silver',
  copper: 'wallet__coin--copper',
};

const StyledNumberInput = ({ id, value, onChange, label, allowDecimals }) => {
  const handleIncrement = () => {
    const next = roundCurrencyValue((Number(value) || 0) + 1, allowDecimals);
    onChange(next);
  };
  const handleDecrement = () => {
    const next = Math.max(0, roundCurrencyValue((Number(value) || 0) - 1, allowDecimals));
    onChange(next);
  };

  return (
    <div className="wallet__row">
      <label htmlFor={id} className={`wallet__label ${label.color}`}>{label.text}</label>
      <div className="wallet__number">
        <input
          id={id}
          type="number"
          min="0"
          step={allowDecimals ? '0.01' : '1'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="wallet__input"
        />
        <div className="wallet__steppers">
          <button
            type="button"
            onClick={handleIncrement}
            aria-label={`Increase ${label.text}`}
            className="wallet__step"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="wallet__step-icon">
              <path fillRule="evenodd" d="M14.77 12.79a.75.75 0 01-1.06-.02L10 8.832 6.29 12.77a.75.75 0 11-1.08-1.04l4.25-4.5a.75.75 0 011.08 0l4.25 4.5a.75.75 0 01-.02 1.06z" clipRule="evenodd" />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleDecrement}
            aria-label={`Decrease ${label.text}`}
            className="wallet__step"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="wallet__step-icon">
              <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01-.02-1.06z" clipRule="evenodd" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

export default function Wallet({ campaignId, inventoryId, currency, currencyConfig, canEdit }) {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const fieldId = useId();

  const { updateCurrency } = useCampaignStore();
  const config = normalizeCurrencyConfig(currencyConfig);

  const safeCurrency = currency || { gp: 0, sp: 0, cp: 0 };
  const [values, setValues] = useState(safeCurrency);

  if (!config.enabled) {
    return null;
  }

  const handleSave = async (e) => {
    e.preventDefault();

    const nextCurrency = {
      gp: Number(safeCurrency.gp) || 0,
      sp: Number(safeCurrency.sp) || 0,
      cp: Number(safeCurrency.cp) || 0,
    };

    for (const denom of config.denominations) {
      const raw = String(values[denom.key] ?? 0).replace(',', '.');
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        toast.error('Currency cannot be negative');
        return;
      }
      if (!config.decimals && !Number.isInteger(parsed)) {
        toast.error('Decimal amounts are disabled for this campaign');
        return;
      }
      nextCurrency[denom.key] = roundCurrencyValue(parsed, config.decimals);
    }

    setLoading(true);
    try {
      await updateCurrency(campaignId, inventoryId, nextCurrency);
      setIsOpen(false);
      toast.success('Wallet updated');
    } catch (error) {
      console.error(error);
      toast.error('Failed to update wallet');
    } finally {
      setLoading(false);
    }
  };

  const openModal = () => {
    setValues({
      gp: roundCurrencyValue(safeCurrency.gp || 0, config.decimals),
      sp: roundCurrencyValue(safeCurrency.sp || 0, config.decimals),
      cp: roundCurrencyValue(safeCurrency.cp || 0, config.decimals),
    });
    setIsOpen(true);
  };

  const renderCoins = () =>
    config.denominations.map((denom) => {
      const colorClass = COLOR_CLASS_MAP[denom.color] || 'wallet__coin--gold';
      const formatted = formatCurrencyAmount(safeCurrency[denom.key] || 0, config.decimals);
      return (
        <span key={denom.key} className={colorClass}>
          {formatted} {denom.symbol}
        </span>
      );
    });

  if (!canEdit) {
    return (
      <div className="wallet__summary wallet__summary--readonly">
        {renderCoins()}
      </div>
    );
  }

  const dialogTitle = config.denominations.length === 1
    ? config.denominations[0].name
    : 'Coin Pouch';

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="wallet__summary wallet__summary--editable"
        title="Edit Wallet"
      >
        {renderCoins()}
      </button>

      {isOpen && (
        <div className="wallet__overlay" onClick={() => !loading && setIsOpen(false)}>
          <div
            className="wallet__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${fieldId}-title`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={`${fieldId}-title`} className="wallet__title">{dialogTitle}</h3>
            <form onSubmit={handleSave} className="wallet__form" noValidate>
              {config.denominations.map((denom) => (
                <StyledNumberInput
                  key={denom.key}
                  id={`${fieldId}-${denom.key}`}
                  allowDecimals={config.decimals}
                  label={{
                    text: denom.name.toLowerCase() === denom.symbol.toLowerCase()
                      ? denom.name
                      : `${denom.name} (${denom.symbol})`,
                    color: COLOR_CLASS_MAP[denom.color] || 'wallet__coin--gold',
                  }}
                  value={values[denom.key] ?? 0}
                  onChange={(val) => setValues((prev) => ({ ...prev, [denom.key]: val }))}
                />
              ))}

              <div className="wallet__actions">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setIsOpen(false)}
                  className="wallet__action wallet__action--cancel"
                >
                  Cancel
                </button>
                <button type="submit" disabled={loading} className="wallet__action wallet__action--save">
                  {loading ? '...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
