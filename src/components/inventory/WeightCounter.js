import React from 'react';
import { LBS_TO_KG } from '../../utils/weightUtils';
import './WeightCounter.css';

export default function WeightCounter({ currentWeight, maxWeight, unit }) {
  // 1. Determine which values to display based on the selected unit.
  const displayWeight = unit === 'kg' ? (currentWeight * LBS_TO_KG) : currentWeight;
  const displayMaxWeight = unit === 'kg' ? (maxWeight * LBS_TO_KG) : maxWeight;
  
  // 2. Check if the character is over-encumbered (with tiny epsilon for kg<->lbs float round-trips).
  const isOverEncumbered = displayWeight - displayMaxWeight > 1e-6;

  return (
    <div className="weight-counter">
      <span className={`weight-counter__current${isOverEncumbered ? ' weight-counter__current--over' : ''}`}>
        {/* Format numbers to one decimal place */}
        {displayWeight.toFixed(1)}
      </span>
      <span className="weight-counter__limit"> / {displayMaxWeight.toFixed(1)} {unit}</span>
    </div>
  );
}