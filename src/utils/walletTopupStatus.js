// Hides abandoned wallet top-ups from the transaction lists.
//
// The backend records a top-up as "pending" as soon as the Razorpay order is
// created, before checkout opens. If the user backs out of checkout nothing
// tells the backend, so the record stays "pending" forever and clutters the
// history with payments that never happened. A pending top-up with no payment
// id is therefore hidden.
//
// One exception is kept visible: Razorpay reported the payment as successful
// but our verify call failed. Money may have left the user's account, so that
// order is remembered here and its pending record stays on screen.
import AsyncStorage from '@react-native-async-storage/async-storage';
import axiosInstance from '../axiosConfig';

const STORAGE_KEY = 'wallet:unverifiedTopups';
const MAX_REMEMBERED = 50;
const MATCH_WINDOW_MS = 5 * 60 * 1000;
let reconcileInFlight = null;

const saveUnverifiedTopups = async (list) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_REMEMBERED)));
  } catch (_error) {
    // The transaction list can still be fetched even if local storage fails.
  }
};

export const loadUnverifiedTopups = async () => {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (_error) {
    return [];
  }
};

// Returns the updated list so the caller can put it straight into state.
export const rememberUnverifiedTopup = async ({ orderId, paymentId, amount, startedAt }) => {
  const list = await loadUnverifiedTopups();
  const next = [
    ...list,
    {
      orderId: orderId ? String(orderId) : '',
      paymentId: paymentId ? String(paymentId) : '',
      amount: Number(amount) || 0,
      startedAt: Number(startedAt) || Date.now(),
      paidAt: Date.now(),
    },
  ].slice(-MAX_REMEMBERED);
  await saveUnverifiedTopups(next);
  return next;
};

// A successful Razorpay callback can reach the phone while the verification
// request loses network. Retry those known-paid orders whenever wallet data is
// opened/refreshed, then remove them from the local pending allow-list after
// the backend confirms the credit. Cancelled/backed-out orders are never added
// to this list, so they cannot become visible Pending transactions.
export const reconcileUnverifiedTopups = async () => {
  if (reconcileInFlight) return reconcileInFlight;
  reconcileInFlight = (async () => {
    const list = await loadUnverifiedTopups();
    if (!list.length) return list;

    const remaining = [];
    for (const entry of list) {
      if (!entry?.orderId) continue;
      try {
        const response = await axiosInstance.post('/api/wallet/reconcile-payment', {
          razorpay_order_id: entry.orderId,
          ...(entry.paymentId ? { razorpay_payment_id: entry.paymentId } : {}),
        });
        if (response?.data?.success !== true) remaining.push(entry);
      } catch (error) {
        // A deleted/unknown order cannot be recovered and should not keep a
        // ghost Pending row alive. Network errors and not-yet-captured (409)
        // responses remain retryable on the next refresh.
        if (Number(error?.response?.status) !== 404) remaining.push(entry);
      }
    }
    await saveUnverifiedTopups(remaining);
    return remaining;
  })().finally(() => {
    reconcileInFlight = null;
  });
  return reconcileInFlight;
};

const orderIdOf = (tx) =>
  tx?.razorpayOrderId ||
  tx?.razorpay_order_id ||
  tx?.orderId ||
  tx?.order_id ||
  tx?.metadata?.razorpayOrderId ||
  tx?.metadata?.orderId ||
  '';

const isAppointmentTx = (tx) =>
  Boolean(tx?.appointmentId || tx?.metadata?.appointmentId || tx?.category === 'appointment');

// True for a wallet top-up that was started but never paid.
export const isAbandonedTopup = (tx, unverifiedTopups = []) => {
  const status = String(tx?.status || 'pending').toLowerCase();
  if (status !== 'pending' || tx?.type !== 'credit' || tx?.razorpayPaymentId || isAppointmentTx(tx)) {
    return false;
  }

  const orderId = String(orderIdOf(tx));
  const createdAt = new Date(tx?.createdAt).getTime();
  const amount = Number(tx?.amount);

  const paidButUnverified = unverifiedTopups.some((entry) => {
    if (orderId && entry?.orderId) return orderId === String(entry.orderId);
    // No order id on the record: fall back to same amount, created while that
    // checkout was open.
    return (
      Number(entry?.amount) === amount &&
      Number.isFinite(createdAt) &&
      createdAt >= Number(entry?.startedAt) - MATCH_WINDOW_MS &&
      createdAt <= Number(entry?.paidAt) + MATCH_WINDOW_MS
    );
  });
  return !paidButUnverified;
};

export const withoutAbandonedTopups = (transactions, unverifiedTopups = []) =>
  (Array.isArray(transactions) ? transactions : []).filter(
    (tx) => !isAbandonedTopup(tx, unverifiedTopups),
  );
