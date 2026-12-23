import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  formatCpToCost,
  normalizeCurrencyConfig,
  resolveItemUnitCost,
  walletToCp,
} from '../utils/currencyUtils';

export const MERCHANT_HOLD_INITIAL_DELAY_MS = 280;
export const MERCHANT_HOLD_BASE_INTERVAL_MS = 220;
export const MERCHANT_HOLD_MIN_INTERVAL_MS = 40;
export const MERCHANT_HOLD_ACCELERATION = 0.82;
export const MERCHANT_BUY_COMMIT_DELAY_MS = 600;
export const MERCHANT_DRAG_CANCEL_DISTANCE_PX = 8;

/**
 * Orchestrates click, multi-click, and press-and-hold (with acceleration) quick-buying
 * on Merchant items, batching rapid increments into a single purchase after a brief pause.
 */
export function useMerchantQuickBuy({
  getLiveInventories,
  campaign,
  user,
  isDM,
  onCommitPurchase,
}) {
  const [pendingBuy, setPendingBuy] = useState(null);
  const pendingBuyRef = useRef(null);
  const commitTimerRef = useRef(null);
  const holdTimerRef = useRef(null);
  const activePressRef = useRef(null);
  const windowCleanupRef = useRef(null);
  const suppressNextClickRef = useRef(false);
  const isHoldBuyingRef = useRef(false);
  const capToastKeyRef = useRef(null);

  const latestRef = useRef({ getLiveInventories, campaign, user, isDM, onCommitPurchase });
  latestRef.current = { getLiveInventories, campaign, user, isDM, onCommitPurchase };

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const detachWindowListeners = useCallback(() => {
    if (windowCleanupRef.current) {
      windowCleanupRef.current();
      windowCleanupRef.current = null;
    }
  }, []);

  const updatePendingState = useCallback((nextValue) => {
    pendingBuyRef.current = nextValue;
    setPendingBuy(nextValue);
  }, []);

  const cancelPendingBuy = useCallback(() => {
    clearCommitTimer();
    clearHoldTimer();
    detachWindowListeners();
    activePressRef.current = null;
    isHoldBuyingRef.current = false;
    capToastKeyRef.current = null;
    if (pendingBuyRef.current !== null) {
      updatePendingState(null);
    }
  }, [clearCommitTimer, clearHoldTimer, detachWindowListeners, updatePendingState]);

  const flushPendingBuy = useCallback(() => {
    clearCommitTimer();
    const current = pendingBuyRef.current;
    if (!current || current.quantity <= 0) {
      if (current) updatePendingState(null);
      return;
    }
    capToastKeyRef.current = null;
    updatePendingState(null);
    latestRef.current.onCommitPurchase?.(current.merchantId, current.itemId, current.quantity);
  }, [clearCommitTimer, updatePendingState]);

  const scheduleCommit = useCallback(() => {
    clearCommitTimer();
    if (!pendingBuyRef.current || pendingBuyRef.current.quantity <= 0) return;
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      flushPendingBuy();
    }, MERCHANT_BUY_COMMIT_DELAY_MS);
  }, [clearCommitTimer, flushPendingBuy]);

  const incrementPending = useCallback((merchantId, itemId) => {
    const { getLiveInventories: getInvs, campaign: liveCampaign, user: liveUser, isDM: viewerIsDM } = latestRef.current;
    if (viewerIsDM || !liveUser?.uid) return false;

    // If switching to a different item while another item is pending, commit the previous item immediately
    if (
      pendingBuyRef.current &&
      (pendingBuyRef.current.merchantId !== merchantId || pendingBuyRef.current.itemId !== itemId)
    ) {
      flushPendingBuy();
    }

    const inventories = getInvs?.() || {};
    const merchantInv = inventories[merchantId];
    const playerInv = inventories[liveUser.uid];
    if (!merchantInv?.isMerchant || !playerInv) return false;

    const liveItem = (merchantInv.trayItems || []).find((entry) => entry.id === itemId);
    if (!liveItem) return false;

    const availableStock = Math.max(1, Number(liveItem.quantity) || 1);
    const currentPending =
      pendingBuyRef.current?.merchantId === merchantId && pendingBuyRef.current?.itemId === itemId
        ? pendingBuyRef.current.quantity
        : 0;

    if (currentPending >= availableStock) {
      return false;
    }

    const currencyConfig = normalizeCurrencyConfig(liveCampaign?.currencyConfig);
    const costResolution = resolveItemUnitCost(liveItem.cost, currencyConfig);

    if (costResolution.status === 'unrecognized') {
      const toastKey = `${merchantId}:${itemId}:unrecognized`;
      if (capToastKeyRef.current !== toastKey) {
        capToastKeyRef.current = toastKey;
        toast.error(`Cannot buy ${liveItem.name}: unrecognized price "${liveItem.cost}".`);
      }
      return false;
    }

    const unitCostCp = costResolution.unitCostCp;

    if (unitCostCp > 0) {
      const availableCp = walletToCp(playerInv.currency, currencyConfig);
      const maxAffordable = Math.floor(availableCp / unitCostCp);
      const toastKey = `${merchantId}:${itemId}:${maxAffordable}`;

      if (maxAffordable <= 0) {
        if (capToastKeyRef.current !== toastKey) {
          capToastKeyRef.current = toastKey;
          toast.error(`You cannot afford this item! Cost: ${formatCpToCost(unitCostCp, currencyConfig)}`);
        }
        return false;
      }

      if (currentPending >= maxAffordable) {
        if (capToastKeyRef.current !== toastKey) {
          capToastKeyRef.current = toastKey;
          toast.error(
            `You cannot afford more than ${maxAffordable} (${formatCpToCost(maxAffordable * unitCostCp, currencyConfig)}).`
          );
        }
        return false;
      }
    }

    const nextQuantity = currentPending + 1;
    capToastKeyRef.current = null;
    window.dispatchEvent(new CustomEvent('reinventory:close-tooltip'));
    updatePendingState({ merchantId, itemId, quantity: nextQuantity });
    return true;
  }, [flushPendingBuy, updatePendingState]);

  const notifyDragStarted = useCallback(() => {
    if (isHoldBuyingRef.current) {
      return;
    }
    clearHoldTimer();
    detachWindowListeners();
    if (activePressRef.current) {
      activePressRef.current.cancelledByDrag = true;
      activePressRef.current = null;
    }
    if (pendingBuyRef.current) {
      clearCommitTimer();
      capToastKeyRef.current = null;
      updatePendingState(null);
    }
  }, [clearCommitTimer, clearHoldTimer, detachWindowListeners, updatePendingState]);

  useEffect(() => {
    if (!pendingBuy) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        cancelPendingBuy();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingBuy, cancelPendingBuy]);

  useEffect(() => {
    return () => {
      clearCommitTimer();
      clearHoldTimer();
      detachWindowListeners();
    };
  }, [clearCommitTimer, clearHoldTimer, detachWindowListeners]);

  const canPlayerQuickBuy = !isDM && Boolean(user?.uid && (getLiveInventories?.() || {})[user.uid]);

  const getMerchantItemBuyProps = useCallback((merchantId, item) => {
    if (!canPlayerQuickBuy || !merchantId || !item?.id) return null;

    const itemId = item.id;
    const isPendingForThisItem =
      pendingBuy?.merchantId === merchantId && pendingBuy?.itemId === itemId;
    const pendingQuantity = isPendingForThisItem ? pendingBuy.quantity : 0;

    let formattedPendingCost = '';
    if (pendingQuantity > 0) {
      const currencyConfig = normalizeCurrencyConfig(latestRef.current.campaign?.currencyConfig);
      const { unitCostCp } = resolveItemUnitCost(item.cost, currencyConfig);
      if (unitCostCp > 0) {
        formattedPendingCost = formatCpToCost(unitCostCp * pendingQuantity, currencyConfig);
      }
    }

    const handlePointerDown = (event) => {
      if ((event.button !== undefined && event.button !== 0) || event.isPrimary === false) return;

      suppressNextClickRef.current = false;
      capToastKeyRef.current = null;
      clearHoldTimer();
      detachWindowListeners();

      // If another merchant item has a pending purchase, commit it right away before starting this press
      if (
        pendingBuyRef.current &&
        (pendingBuyRef.current.merchantId !== merchantId || pendingBuyRef.current.itemId !== itemId)
      ) {
        flushPendingBuy();
      } else {
        // Pause commit countdown while the button is actively pressed on the same item
        clearCommitTimer();
      }

      const session = {
        pointerId: event.pointerId,
        merchantId,
        itemId,
        startX: event.clientX ?? 0,
        startY: event.clientY ?? 0,
        didHoldTick: false,
        cancelledByDrag: false,
      };
      activePressRef.current = session;

      const finishPress = (shouldCountClick) => {
        if (activePressRef.current !== session) return;
        activePressRef.current = null;
        clearHoldTimer();
        detachWindowListeners();

        isHoldBuyingRef.current = false;

        if (shouldCountClick && !session.cancelledByDrag) {
          suppressNextClickRef.current = true;
          if (!session.didHoldTick) {
            incrementPending(merchantId, itemId);
          }
        }

        if (!session.cancelledByDrag && pendingBuyRef.current?.quantity > 0) {
          scheduleCommit();
        }
      };

      const handleWindowPointerMove = (moveEvent) => {
        if (activePressRef.current !== session) return;
        if (
          moveEvent.pointerId !== undefined &&
          session.pointerId !== undefined &&
          moveEvent.pointerId !== session.pointerId
        ) {
          return;
        }
        if (!session.didHoldTick) {
          const dist = Math.hypot(
            (moveEvent.clientX ?? 0) - session.startX,
            (moveEvent.clientY ?? 0) - session.startY
          );
          if (dist >= MERCHANT_DRAG_CANCEL_DISTANCE_PX) {
            session.cancelledByDrag = true;
            clearHoldTimer();
            detachWindowListeners();
            activePressRef.current = null;
            if (
              pendingBuyRef.current?.merchantId === merchantId &&
              pendingBuyRef.current?.itemId === itemId
            ) {
              clearCommitTimer();
              updatePendingState(null);
            }
          }
        }
      };

      const handleWindowPointerUp = (upEvent) => {
        if (
          upEvent.pointerId !== undefined &&
          session.pointerId !== undefined &&
          upEvent.pointerId !== session.pointerId
        ) {
          return;
        }
        finishPress(true);
      };

      const handleWindowCancel = () => {
        finishPress(false);
      };

      window.addEventListener('pointermove', handleWindowPointerMove);
      window.addEventListener('pointerup', handleWindowPointerUp);
      window.addEventListener('pointercancel', handleWindowCancel);
      window.addEventListener('blur', handleWindowCancel);

      windowCleanupRef.current = () => {
        window.removeEventListener('pointermove', handleWindowPointerMove);
        window.removeEventListener('pointerup', handleWindowPointerUp);
        window.removeEventListener('pointercancel', handleWindowCancel);
        window.removeEventListener('blur', handleWindowCancel);
      };

      // Touch holds (>=250ms) are reserved for mobile drag-and-drop; mouse/pen holds ramp up purchase count
      if (event.pointerType !== 'touch') {
        const stepHold = (step) => {
          if (activePressRef.current !== session || session.cancelledByDrag) return;
          session.didHoldTick = true;
          isHoldBuyingRef.current = true;

          const incremented = incrementPending(merchantId, itemId);
          if (!incremented || activePressRef.current !== session) {
            return;
          }

          const nextDelay = Math.max(
            MERCHANT_HOLD_MIN_INTERVAL_MS,
            Math.round(MERCHANT_HOLD_BASE_INTERVAL_MS * Math.pow(MERCHANT_HOLD_ACCELERATION, step))
          );
          holdTimerRef.current = setTimeout(() => stepHold(step + 1), nextDelay);
        };

        holdTimerRef.current = setTimeout(() => stepHold(0), MERCHANT_HOLD_INITIAL_DELAY_MS);
      }
    };

    const handleClick = (event) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      if (event.detail === 0 || !activePressRef.current) {
        capToastKeyRef.current = null;
        const incremented = incrementPending(merchantId, itemId);
        if (incremented || pendingBuyRef.current?.quantity > 0) {
          scheduleCommit();
        }
      }
    };

    return {
      pendingQuantity,
      formattedPendingCost,
      isBuying: pendingQuantity > 0,
      onPointerDown: handlePointerDown,
      onClick: handleClick,
      onCancelPending: isPendingForThisItem ? cancelPendingBuy : null,
    };
  }, [
    canPlayerQuickBuy,
    pendingBuy,
    clearCommitTimer,
    clearHoldTimer,
    detachWindowListeners,
    flushPendingBuy,
    incrementPending,
    scheduleCommit,
    updatePendingState,
    cancelPendingBuy,
  ]);

  return {
    pendingBuy,
    isHoldBuyingRef,
    notifyDragStarted,
    cancelPendingBuy,
    getMerchantItemBuyProps,
  };
}
