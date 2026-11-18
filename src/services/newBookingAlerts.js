// Doctor / receptionist alert for a new booking. The server's push does not
// reach these phones in every case, so the app also compares each refreshed
// appointment list with the ids it has already seen and shows a local
// notification (heads-up, with sound) for anything new.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { displayLocalAlertNotification } from './notificationService';
import { shouldDeliverNotification } from './notificationPreferences';
import { addLocalNotification } from './localNotifications';

const KEY_PREFIX = 'seenBookingIds:';
const MAX_REMEMBERED = 400;
const DEFAULT_BODY = 'A patient has booked an appointment. Open the app to see it.';

const readSeenIds = async (key) => {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
};

/**
 * items: [{ id, body }] for the appointments currently on screen.
 * The first run for an account only records what is already there, so old
 * bookings never produce alerts. Later runs alert for ids not seen before.
 */
export const alertNewBookings = async ({ role, userId, items }) => {
  if (!userId) return;
  const current = (items || []).filter((item) => item?.id).map((item) => ({
    id: String(item.id),
    body: item.body,
  }));
  const key = `${KEY_PREFIX}${role}:${String(userId)}`;
  const seen = await readSeenIds(key);
  const seenSet = new Set(seen || []);
  const fresh = seen === null ? [] : current.filter((item) => !seenSet.has(item.id));

  const remembered = [...new Set([...(seen || []), ...current.map((item) => item.id)])];
  try {
    await AsyncStorage.setItem(key, JSON.stringify(remembered.slice(-MAX_REMEMBERED)));
  } catch { /* alerts still work for this session */ }

  if (!fresh.length) return;
  // Listed in the Notifications tab even when the doctor has alerts muted.
  for (const item of fresh) {
    await addLocalNotification({
      title: 'New appointment booked',
      message: item.body || DEFAULT_BODY,
      appointmentId: item.id,
    });
  }
  if (role === 'doctor' && !(await shouldDeliverNotification({ type: 'APPOINTMENT' }))) return;

  if (fresh.length === 1) {
    await displayLocalAlertNotification({
      title: 'New appointment booked',
      body: fresh[0].body || DEFAULT_BODY,
      type: 'APPOINTMENT',
      saveInApp: false,
    });
    return;
  }
  await displayLocalAlertNotification({
    title: `${fresh.length} new appointments booked`,
    body: 'Open the app to see them.',
    type: 'APPOINTMENT',
    saveInApp: false,
  });
};
