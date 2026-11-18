// Notifications the app itself raises (e.g. "appointment booked"), kept on
// this device so they also appear in the Notifications tab. The server list
// (GET /api/notifications) does not include them. Stored per signed-in account
// in the same shape the server sends, so the existing screens can render them.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

export const LOCAL_NOTIFICATION_EVENT = 'localNotificationsChanged';
const KEY_PREFIX = 'localNotifications:';
const MAX_KEPT = 50;

export const isLocalNotificationId = (id) => String(id || '').startsWith('local-');

const storageKey = async () => {
  const userId = await AsyncStorage.getItem('userId');
  return userId ? `${KEY_PREFIX}${userId}` : null;
};

const readAll = async (key) => {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(key)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeAll = async (key, list) => {
  await AsyncStorage.setItem(key, JSON.stringify(list.slice(0, MAX_KEPT)));
  DeviceEventEmitter.emit(LOCAL_NOTIFICATION_EVENT);
};

export const getLocalNotifications = async () => {
  const key = await storageKey();
  return key ? readAll(key) : [];
};

export const addLocalNotification = async ({ title, message, type = 'appointment', appointmentId }) => {
  try {
    const key = await storageKey();
    if (!key) return;
    const list = await readAll(key);
    const id = appointmentId ? String(appointmentId) : '';
    // One entry per appointment, however many refreshes report it.
    if (id && list.some((item) => String(item?.data?.appointmentId || '') === id)) return;
    await writeAll(key, [{
      _id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: String(title),
      message: String(message),
      type,
      isRead: false,
      createdAt: new Date().toISOString(),
      data: id ? { appointmentId: id } : {},
    }, ...list]);
  } catch { /* the device alert was still shown */ }
};

const update = async (change) => {
  try {
    const key = await storageKey();
    if (!key) return;
    await writeAll(key, change(await readAll(key)));
  } catch { /* ignore */ }
};

export const markLocalNotificationRead = (id) =>
  update((list) => list.map((item) => (item._id === id ? { ...item, isRead: true } : item)));

export const markAllLocalNotificationsRead = () =>
  update((list) => list.map((item) => ({ ...item, isRead: true })));

export const removeLocalNotification = (id) =>
  update((list) => list.filter((item) => item._id !== id));

const appointmentIdOf = (n) => {
  const data = n?.data || n?.metadata || n?.meta || {};
  return String(data.appointmentId || data.appointment_id || data.appointment?._id || data.appointment?.id || n?.appointmentId || '');
};

// Server list + this device's own entries, newest first. A local entry is
// dropped once the server lists a notification for the same appointment.
export const mergeWithLocalNotifications = async (serverList) => {
  const server = Array.isArray(serverList) ? serverList : [];
  const local = await getLocalNotifications();
  if (!local.length) return server;
  const serverAppointments = new Set(server.map(appointmentIdOf).filter(Boolean));
  const kept = local.filter((item) => {
    const id = appointmentIdOf(item);
    return !id || !serverAppointments.has(id);
  });
  return [...kept, ...server].sort(
    (a, b) => new Date(b.createdAt || b.time || 0) - new Date(a.createdAt || a.time || 0),
  );
};
