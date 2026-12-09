import {
  Linking,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axiosInstance from '../axiosConfig';
import {
  clearPendingIncomingCallStorage,
  isCallNotificationData,
  normalizeCallType,
  notifyIncomingCallIntent,
} from './callNotificationBridge';
import { forceStopRingtone, startIncomingRingtone } from '../hooks/useRingtone';
import { shouldDeliverNotification } from './notificationPreferences';
import { addLocalNotification } from './localNotifications';
import { blockNoticeKind, findBlockEntry, getBlockMap, isHiddenByBlock } from '../utils/chatSafety';

// Notification icon: only the small icon (res/drawable-*/ic_notification.png,
// a white silhouette) is used. With no large icon, Android 12+ draws it inside a
// circle filled with `color` (Humaeli teal) at the start of the notification —
// the logo with its background. A large icon would move to the right side and
// the small icon would lose that circle.

// v2: Android keeps a channel's sound/importance from its first creation, so a
// new id makes sure installs that had an older silent channel get sound again.
const NOTIFICATION_CHANNEL_ID = 'humaeli-default-v2';
const INCOMING_CALL_CHANNEL_ID = 'humaeli-incoming-calls-v3';
// High importance so "Download complete" drops down at the top of the screen
// (heads-up). The old 'humaeli-downloads' channel was DEFAULT — posted only
// into the shade — and Android never raises an existing channel's importance,
// hence the new id (the old channel is deleted on first use).
const DOWNLOADS_CHANNEL_ID = 'humaeli-downloads-v2';
const OLD_DOWNLOADS_CHANNEL_ID = 'humaeli-downloads';
export const FILE_DOWNLOAD_NOTIFICATION_TYPE = 'FILE_DOWNLOAD';
const MISSED_CALL_NOTIFIED_KEY_PREFIX = 'missedCallNotification:';
export const PENDING_INCOMING_CALL_PUSH_KEY = 'pendingIncomingCallPush';
export const PENDING_NOTIFICATION_OPEN_KEY = 'pendingNotificationOpen';
export const NOTIFICATION_REPLY_ACTION_ID = 'reply-to-chat';
// Local "Update available" notification posted by UpdateReminderModal.
export const APP_UPDATE_NOTIFICATION_TYPE = 'APP_UPDATE';
let firebaseMessagingApi;
let notifeeApi;
let backgroundHandlersRegistered = false;
let foregroundPressNavigation;

const getNotificationChatId = data =>
  data?.publicChatId || data?.public_chat_id || data?.chatId || data?.chatID ||
  data?.chat_id || data?.conversationId || data?.conversation_id ||
  data?.roomId || data?.room_id || '';

const firstString = (...values) => {
  for (const value of values) {
    const normalized = String(value ?? '').trim();
    if (normalized && normalized !== 'undefined' && normalized !== 'null') {
      return normalized;
    }
  }
  return '';
};

const getNotificationDbChatId = data =>
  firstString(data?.mongoChatId, data?.chatMongoId, data?.chatDbId, data?.chatId);

const getAnonymousUserNotificationName = data => firstString(
  data?.anonymous,
  data?.anonName,
  data?.anonymousName,
  data?.senderAnonymousName,
  data?.senderDisplayName,
  data?.userName,
  data?.from?.anonymous,
  data?.from?.anonName,
  data?.from?.anonymousName,
  data?.from?.displayName,
  data?.initiator?.anonymous,
  data?.initiator?.anonName,
  data?.initiator?.anonymousName,
  data?.initiator?.displayName,
  data?.callerAnonymousName,
  data?.callerName,
);

const getNotificationPerson = (data, role) => {
  const isCounselor = /counsell?or/i.test(role);
  const senderIsRole = isCounselor
    ? /counsell?or/i.test(String(data?.senderRole || ''))
    : String(data?.senderRole || '').toLowerCase() === 'user';
  const id = firstString(
    isCounselor ? data?.counselorId : data?.userId,
    senderIsRole ? data?.senderId : null,
    data?.senderId,
  );
  const name = firstString(
    !isCounselor ? getAnonymousUserNotificationName(data) : null,
    isCounselor ? data?.counselorName : data?.userName,
    senderIsRole ? data?.senderName : null,
    data?.senderName,
  );
  const avatar = firstString(
    isCounselor ? data?.counselorPhoto : data?.userPhoto,
    isCounselor ? data?.counselorAvatar : data?.userAvatar,
    data?.senderPhoto,
    data?.senderAvatar,
  );

  return {
    id: id || null,
    _id: id || null,
    name: name || (isCounselor ? 'Consultant' : 'User'),
    fullName: name || undefined,
    anonymous: !isCounselor ? name || undefined : undefined,
    avatar: avatar || null,
    avatarUrl: avatar || null,
    profilePhoto: avatar || null,
  };
};

const isChatNotification = data => {
  const type = String(
    data?.type || data?.notificationType || data?.event || '',
  ).toUpperCase();
  if (!getNotificationChatId(data) || isIncomingCallNotification(data)) {
    return false;
  }
  return [
    'CHAT_MESSAGE',
    'CHAT',
    'MESSAGE',
    'NEW_MESSAGE',
  ].includes(type) || Boolean(
    data?.message || data?.content || data?.senderId || data?.sender_id,
  );
};

const isIncomingCallNotification = data => {
  return isCallNotificationData(data);
};

const isNotificationOnlyCallRequest = data => {
  const type = String(data?.type || data?.notificationType || data?.event || '')
    .trim()
    .toUpperCase();
  const presentation = String(data?.presentation || data?.presentAs || '')
    .trim()
    .toLowerCase();
  return (
    type.includes('CALL') &&
    (
      presentation === 'notification_only' ||
      String(data?.notificationOnly || '').toLowerCase() === 'true'
    )
  );
};

const shouldDisplayForegroundNotification = data => {
  const type = String(data?.type || data?.notificationType || data?.event || '')
    .trim()
    .toUpperCase();

  if (isChatNotification(data) || isNotificationOnlyCallRequest(data)) {
    return true;
  }

  return [
    'SYSTEM',
    'AVAILABLE',
    'CONSULTANT_AVAILABLE',
    'APPOINTMENT',
    'PAYMENT',
    'WALLET',
  ].includes(type);
};

// The server's daily "Good morning / afternoon / evening" pushes are turned
// off in the app. Matched by type, or by title when the push carries no type.
const isGreetingNotification = remoteMessage => {
  const data = remoteMessage?.data || {};
  const type = String(data?.type || data?.notificationType || data?.event || '')
    .trim()
    .toUpperCase();
  if (type.includes('GREETING')) return true;
  const title = String(remoteMessage?.notification?.title || data?.title || '').trim();
  return /^good\s+(morning|afternoon|evening)\b/i.test(title);
};

const getCallNotificationId = data => (
  data?.callId ||
  data?.call_id ||
  data?.id ||
  data?._id ||
  data?.call?.callId ||
  data?.call?.id ||
  data?.call?._id ||
  data?.callData?.callId ||
  data?.callData?.id ||
  data?.callData?._id ||
  null
);

const getCallNotificationName = data => (
  getAnonymousUserNotificationName(data) ||
  firstString(
    data?.name,
    data?.senderName,
    data?.title,
    data?.from?.fullName,
    data?.initiator?.fullName,
  ) ||
  'Caller'
);

const persistIncomingCallPush = async (remoteMessage, source) => {
  const data = remoteMessage?.data || remoteMessage || {};
  if (!(await isNotificationForCurrentSession(data))) return;
  await AsyncStorage.setItem(
    PENDING_INCOMING_CALL_PUSH_KEY,
    JSON.stringify({ ...data, receivedAt: Date.now() }),
  );
  await notifyIncomingCallIntent(remoteMessage, source);
};

const warnNativeNotificationsUnavailable = (error) => {
  console.log('[Push] Native notification module unavailable:', error?.message || error);
};

const getFirebaseMessagingApi = () => {
  if (firebaseMessagingApi !== undefined) return firebaseMessagingApi;
  try {
    firebaseMessagingApi = require('@react-native-firebase/messaging');
  } catch (error) {
    firebaseMessagingApi = null;
    warnNativeNotificationsUnavailable(error);
  }
  return firebaseMessagingApi;
};

const getMessagingInstance = () => {
  const api = getFirebaseMessagingApi();
  if (!api?.getMessaging) return null;
  try {
    return api.getMessaging();
  } catch (error) {
    warnNativeNotificationsUnavailable(error);
    return null;
  }
};

const getNotifeeApi = () => {
  if (notifeeApi !== undefined) return notifeeApi;
  try {
    notifeeApi = require('@notifee/react-native');
  } catch (error) {
    notifeeApi = null;
    warnNativeNotificationsUnavailable(error);
  }
  return notifeeApi;
};

/** Send Android notification inline-reply text without opening the app UI. */
export const handleNotificationReplyEvent = async ({ type, detail }) => {
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  if (
    type !== notificationApi?.EventType?.ACTION_PRESS ||
    detail?.pressAction?.id !== NOTIFICATION_REPLY_ACTION_ID
  ) {
    return;
  }

  const reply = String(detail?.input || '').trim();
  const chatId = getNotificationChatId(detail?.notification?.data);
  if (!reply || !chatId) {
    console.warn('[Push] Notification reply ignored: missing text or chatId');
    return;
  }

  try {
    await axiosInstance.post(
      `/api/chat/chat/${encodeURIComponent(chatId)}/message`,
      { content: reply },
    );
    if (detail?.notification?.id) {
      await notifee?.cancelNotification?.(detail.notification.id);
    }
  } catch (error) {
    console.error(
      '[Push] Notification reply failed:',
      error?.response?.data || error?.message || error,
    );
  }
};

/** Persist a normal notification press so a cold-started app can navigate once
 * the NavigationContainer is ready. */
const handleNotificationPressEvent = async ({ type, detail }) => {
  const notificationApi = getNotifeeApi();
  if (
    type !== notificationApi?.EventType?.PRESS ||
    detail?.pressAction?.id !== 'default'
  ) {
    return;
  }

  const data = detail?.notification?.data || {};
  if (Object.keys(data).length) {
    if (!(await isNotificationForCurrentSession(data))) return;
    // "Update available" reminder (UpdateReminderModal): straight to the store.
    if (data.type === APP_UPDATE_NOTIFICATION_TYPE && data.url) {
      Linking.openURL(data.url).catch(() => {});
      return;
    }
    // "Download complete" (displayDownloadNotification): open the file.
    if (data.type === FILE_DOWNLOAD_NOTIFICATION_TYPE) {
      if (data.openPath) {
        NativeModules.PdfFileOpener?.openFile?.(data.openPath, data.mimeType || 'application/pdf')
          ?.catch?.(() => {});
      }
      return;
    }
    if (isIncomingCallNotification(data)) {
      await notifyIncomingCallIntent(data, 'notification-press');
      return;
    }
    if (foregroundPressNavigation) {
      await handleNotificationNavigation(foregroundPressNavigation, { data });
      return;
    }
    await AsyncStorage.setItem(
      PENDING_NOTIFICATION_OPEN_KEY,
      JSON.stringify(data),
    );
  }
};

const handleNotifeeEvent = async event => {
  await handleNotificationReplyEvent(event);
  await handleNotificationPressEvent(event);
};

export const registerBackgroundNotificationHandler = () => {
  if (backgroundHandlersRegistered) return;

  const api = getFirebaseMessagingApi();
  const messaging = getMessagingInstance();
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;

  try {
    if (notifee?.onBackgroundEvent) {
      notifee.onBackgroundEvent(handleNotifeeEvent);
    }
    if (notifee?.onForegroundEvent) {
      notifee.onForegroundEvent(handleNotifeeEvent);
    }

    if (api?.setBackgroundMessageHandler && messaging) {
      api.setBackgroundMessageHandler(
        messaging,
        async remoteMessage => {
          const data = remoteMessage?.data || {};
          // Logged out: no ringing, no notification for the old account.
          if (!(await isNotificationForCurrentSession(data))) {
            console.log('[Push] Ignored — notification is not for the active account');
            return;
          }
          if (isIncomingCallNotification(data)) {
            await persistIncomingCallPush(remoteMessage, 'background-push');
            startIncomingRingtone(true);
            await displaySystemNotification(remoteMessage);
            console.log('Background incoming call notification:', remoteMessage);
            return;
          }

          console.log('Background Notification:', remoteMessage);
          // On Android, HumaeliMessagingService stops Firebase from drawing
          // notification payloads itself, so every push is shown here through
          // Notifee (with the Humaeli logo). iOS still displays notification
          // payloads natively — showing them here too would duplicate them.
          const displayPromise =
            remoteMessage?.notification && Platform.OS !== 'android'
              ? null
              : displaySystemNotification(remoteMessage);
          if (displayPromise) {
            await displayPromise;
          }
        },
      );
    }
    backgroundHandlersRegistered = true;
  } catch (error) {
    warnNativeNotificationsUnavailable(error);
  }
};

// Doctors: the server names the patient by their anonymous name ("hjsk
// requested an appointment…"); show the real name the receptionist and the
// queue show. Gives up after a few seconds so the push is never held back.
const withDoctorRealPatientName = async (data, title, body) => {
  const appointmentId = data?.appointmentId || data?.appointment_id;
  if (!appointmentId) return { title, body };
  try {
    const role = String((await AsyncStorage.getItem('userRole')) || '').toLowerCase();
    if (role !== 'doctor') return { title, body };
    // Required here, not at the top: this file loads before the app does.
    const { realNameNotificationText } = require('../features/doctor/dashboard/api/doctorAppointments');
    return await Promise.race([
      realNameNotificationText(appointmentId, { title, body }),
      new Promise(resolve => setTimeout(() => resolve({ title, body }), 4000)),
    ]);
  } catch {
    return { title, body };
  }
};

/** Show an FCM message as a real device notification. */
export const displaySystemNotification = async remoteMessage => {
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  const AndroidImportance = notificationApi?.AndroidImportance || {};
  const AndroidCategory = notificationApi?.AndroidCategory || {};
  const AndroidDefaults = notificationApi?.AndroidDefaults || {};
  const AndroidVisibility = notificationApi?.AndroidVisibility || {};
  const AndroidLaunchActivityFlag = notificationApi?.AndroidLaunchActivityFlag || {};
  if (!notifee?.displayNotification) return;
  if (isGreetingNotification(remoteMessage)) return;
  if (!(await isNotificationForCurrentSession(remoteMessage?.data || remoteMessage || {}))) return;
  // A chat message from a consultant the patient blocked (Chat → ⋮ → Block)
  // isn't shown. The block lives on this phone; see utils/chatSafety.
  // Matched by the consultant's id or the chat's id (pushes carry either).
  const rawData = remoteMessage?.data || {};
  if (isChatNotification(rawData) && String(rawData.senderRole || '').toLowerCase() !== 'user') {
    const blockMap = await getBlockMap().catch(() => ({}));
    const entry = findBlockEntry(blockMap, {
      consultantIds: [rawData.senderId, rawData.sender_id, rawData.counselorId, rawData.counsellorId],
      chatIds: [getNotificationChatId(rawData), rawData.chatId, rawData.publicChatId, rawData.chat_id],
    });
    if (entry && isHiddenByBlock(entry, rawData.createdAt || rawData.sentAt)) return;
  }

  let title =
    remoteMessage?.notification?.title ||
    remoteMessage?.data?.title ||
    'Humaeli';
  let body =
    remoteMessage?.notification?.body ||
    remoteMessage?.data?.body ||
    remoteMessage?.data?.message ||
    remoteMessage?.data?.content ||
    'You have a new notification';
  ({ title, body } = await withDoctorRealPatientName(remoteMessage?.data, title, body));
  // The patient's block / unblock notice travels as a chat message only so the
  // consultant's app can read it — it is never shown as a notification.
  if (
    blockNoticeKind(title) ||
    blockNoticeKind(body) ||
    blockNoticeKind(rawData.heading) ||
    blockNoticeKind(rawData.message) ||
    blockNoticeKind(rawData.content) ||
    blockNoticeKind(rawData.text)
  ) return;

  const data = Object.fromEntries(
    Object.entries(remoteMessage?.data || {}).map(([key, value]) => [
      key,
      String(value),
    ]),
  );
  const canReply = Platform.OS === 'android' && isChatNotification(data);
  const isIncomingCall =
    Platform.OS === 'android' && isIncomingCallNotification(data);
  if (
    canReply &&
    String(data.senderRole || '').toLowerCase() === 'user' &&
    /counsell?or/i.test(String(data.recipientRole || ''))
  ) {
    title = firstString(getAnonymousUserNotificationName(data), title);
  }
  if (isIncomingCall && !data.receivedAt) {
    data.receivedAt = String(Date.now());
  }
  // Doctor notification preferences (mute, categories, quiet hours). Calls
  // always go through.
  if (
    !isIncomingCallNotification(data) &&
    !(await shouldDeliverNotification(data, { isChat: isChatNotification(data) }))
  ) {
    return;
  }

  if (Platform.OS === 'android') {
    await notifee.createChannel({
      id: NOTIFICATION_CHANNEL_ID,
      name: 'Humaeli notifications',
      description: 'Messages, appointments and account notifications',
      importance: AndroidImportance.HIGH,
      sound: 'default',
      vibration: true,
    });

    if (isIncomingCall) {
      await notifee.createChannel({
        id: INCOMING_CALL_CHANNEL_ID,
        name: 'Incoming calls',
        description: 'Incoming call alerts; ringtone is played by the app',
        importance: AndroidImportance.HIGH,
        vibration: false,
        lights: true,
        lightColor: '#22c55e',
        visibility: AndroidVisibility.PUBLIC,
      });
    }
  }

  const callLaunchFlags = [
    AndroidLaunchActivityFlag.NEW_TASK,
    AndroidLaunchActivityFlag.CLEAR_TOP,
    AndroidLaunchActivityFlag.SINGLE_TOP,
  ].filter(Boolean);
  const incomingCallPressAction = {
    id: 'default',
    mainComponent: 'HumaeliIncomingCall',
    ...(callLaunchFlags.length ? { launchActivityFlags: callLaunchFlags } : {}),
  };

  await notifee.displayNotification({
    title: String(title),
    body: String(body),
    data,
    android: {
      smallIcon: 'ic_notification',
      color: '#309B92', // Humaeli logo bubble colour
      channelId: isIncomingCall
        ? INCOMING_CALL_CHANNEL_ID
        : NOTIFICATION_CHANNEL_ID,
      importance: AndroidImportance.HIGH,
      sound: isIncomingCall ? undefined : 'default',
      defaults: isIncomingCall && AndroidDefaults.LIGHTS
        ? [AndroidDefaults.LIGHTS]
        : undefined,
      visibility: isIncomingCall ? AndroidVisibility.PUBLIC : undefined,
      pressAction: isIncomingCall
        ? incomingCallPressAction
        : { id: 'default' },
      category: isIncomingCall ? AndroidCategory.CALL : undefined,
      // Must be a real boolean: notifee rejects `ongoing: undefined` and then
      // shows nothing ("'notification.android.ongoing' expected a boolean").
      // Since HumaeliMessagingService routes every background push through
      // here, that error silently dropped all of them.
      ongoing: Boolean(isIncomingCall),
      autoCancel: !isIncomingCall,
      loopSound: false,
      timeoutAfter: isIncomingCall ? 60000 : undefined,
      actions: canReply
        ? [{
            title: 'Reply',
            pressAction: { id: NOTIFICATION_REPLY_ACTION_ID },
            input: { placeholder: 'Type your reply…' },
          }]
        : undefined,
    },
    ios: {
      sound: 'default',
      foregroundPresentationOptions: {
        alert: true,
        badge: true,
        sound: true,
        banner: true,
        list: true,
      },
    },
  });
};

/**
 * Notification permission
 */
export const requestNotificationPermission = async () => {
  try {
    const api = getFirebaseMessagingApi();
    const messaging = getMessagingInstance();
    const notificationApi = getNotifeeApi();
    const notifee = notificationApi?.default || notificationApi;
    const AndroidImportance = notificationApi?.AndroidImportance || {};
    const AndroidVisibility = notificationApi?.AndroidVisibility || {};

    if (Platform.OS === 'android') {
      if (!notifee?.createChannel) return false;
      await notifee.createChannel({
        id: NOTIFICATION_CHANNEL_ID,
        name: 'Humaeli notifications',
        description: 'Messages, appointments and account notifications',
        importance: AndroidImportance.HIGH,
        sound: 'default',
        vibration: true,
      });
      await notifee.createChannel({
        id: INCOMING_CALL_CHANNEL_ID,
        name: 'Incoming calls',
        description: 'Incoming call alerts; ringtone is played by the app',
        importance: AndroidImportance.HIGH,
        vibration: false,
        lights: true,
        lightColor: '#22c55e',
        visibility: AndroidVisibility.PUBLIC,
      });
    }

    if (Platform.OS === 'android' && Platform.Version >= 33) {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );

      if (result !== PermissionsAndroid.RESULTS.GRANTED) {
        console.log('❌ Notification permission denied');
        return false;
      }
    }

    console.log('✅ Notification permission granted');
    if (Platform.OS === 'ios' && api?.requestPermission && messaging) {
      const status = await api.requestPermission(messaging);
      const enabled =
        status === api.AuthorizationStatus.AUTHORIZED ||
        status === api.AuthorizationStatus.PROVISIONAL;

      if (!enabled) {
        console.log('[Push] Notification permission denied on iOS');
        return false;
      }
    }

    return true;
  } catch (error) {
    console.log('❌ Permission Error:', error);
    return false;
  }
};

// ── Signed-out device ─────────────────────────────────────────────────────
// After a logout this phone must not ring or show notifications for the old
// account. Two layers: the push token is deleted (the server's copy stops
// working), and every push is ignored while nobody is signed in — covering a
// push already in flight or a server that still holds the old token.
export const isDeviceSignedIn = async () => {
  try {
    const [accessToken, legacyToken] = await Promise.all([
      AsyncStorage.getItem('accessToken'),
      AsyncStorage.getItem('token'),
    ]);
    return Boolean(accessToken || legacyToken);
  } catch (_) {
    return true; // storage unreadable: don't drop a real call
  }
};

const getNotificationRecipientId = (data = {}) => firstString(
  data.recipientId,
  data.recipient_id,
  data.receiverId,
  data.receiver_id,
  data.toUserId,
  data.to_user_id,
  data.receiver?._id,
  data.receiver?.id,
  data.data?.recipientId,
  data.data?.recipient_id,
  data.data?.receiverId,
  data.data?.receiver_id,
);

// A push can already be in FCM's queue when the user logs out. Do not let that
// old-account payload appear after another account signs in on this device.
export const isNotificationForCurrentSession = async (data = {}) => {
  if (!(await isDeviceSignedIn())) return false;
  if (await AsyncStorage.getItem('authSessionSigningOut')) return false;

  const [storedUserId, userDataRaw] = await Promise.all([
    AsyncStorage.getItem('userId'),
    AsyncStorage.getItem('userData'),
  ]);
  const sessionStartedAt = Number(await AsyncStorage.getItem('authSessionStartedAt')) || 0;
  let userData = null;
  try {
    userData = userDataRaw ? JSON.parse(userDataRaw) : null;
  } catch (_) {}

  const currentUserId = firstString(
    storedUserId,
    userData?._id,
    userData?.id,
    userData?.user?._id,
    userData?.user?.id,
  );
  const recipientId = getNotificationRecipientId(data);

  const callTimestamp = firstString(
    data.timestamp,
    data.requestedAt,
    data.requested_at,
    data.createdAt,
    data.created_at,
  );
  const callTime = callTimestamp ? Date.parse(callTimestamp) : NaN;
  const callExpiry = firstString(data.expiresAt, data.expires_at);
  const expiryTime = callExpiry ? Date.parse(callExpiry) : NaN;
  if (
    isCallNotificationData(data) &&
    sessionStartedAt &&
    ((Number.isFinite(callTime) && callTime < sessionStartedAt - 1000) ||
      (Number.isFinite(expiryTime) && expiryTime <= sessionStartedAt))
  ) return false;

  // Older server notifications did not carry a recipient id. Keep accepting
  // those while enforcing an exact match whenever the server provides one.
  return !recipientId || Boolean(currentUserId && recipientId === currentUserId);
};

/** Call on logout / account delete: stops calls & notifications reaching this phone. */
export const stopPushForSignedOutDevice = async () => {
  try { await AsyncStorage.setItem('authSessionSigningOut', 'true'); } catch (_) {}
  const storedToken = await AsyncStorage.getItem('fcmToken');
  const authToken =
    (await AsyncStorage.getItem('accessToken')) ||
    (await AsyncStorage.getItem('token'));

  if (storedToken && authToken) {
    try {
      await Promise.race([
        axiosInstance.delete('/api/notifications/token', {
          data: { token: storedToken, fcmToken: storedToken },
          timeout: 4000,
        }),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch (error) {
      console.warn('[Push] unregister token failed:', error?.message);
    }
  }

  try { forceStopRingtone(); } catch (_) {}
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  try { await notifee?.cancelAllNotifications?.(); } catch (_) {}
  try { await clearPendingIncomingCallStorage(); } catch (_) {}
  try { await AsyncStorage.removeItem(PENDING_NOTIFICATION_OPEN_KEY); } catch (_) {}
  const api = getFirebaseMessagingApi();
  const messaging = getMessagingInstance();
  if (api?.deleteToken && messaging) {
    // Needs the network; never let it hold up the logout.
    await Promise.race([
      api.deleteToken(messaging).catch((error) => console.warn('[Push] deleteToken failed:', error?.message)),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  }
  try { await AsyncStorage.removeItem('fcmToken'); } catch (_) {}
};

/**
 * Firebase FCM Token
 */
export const getFCMToken = async () => {
  try {
    const api = getFirebaseMessagingApi();
    const messaging = getMessagingInstance();
    if (!api || !messaging) return null;

    if (!api.isDeviceRegisteredForRemoteMessages(messaging)) {
      await api.registerDeviceForRemoteMessages(messaging);
    }

    const token = await api.getToken(messaging);

    if (!token) {
      throw new Error('Firebase returned an empty FCM token');
    }
    await AsyncStorage.setItem('fcmToken', token);

    console.log('==========================');
    console.log('🔥 FCM TOKEN');
    console.log(token);
    console.log('==========================');

    return token;
  } catch (error) {
    console.log('❌ FCM token error:', error);
    return null;
  }
};

/**
 * FCM token backend ko save karega
 */
export const saveFCMTokenToBackend = async (
  userId,
  token,
  authToken,
) => {
  try {
    if (!userId || !token) {
      return;
    }

    const response = await axiosInstance.post(
      '/api/notifications/token',
      { userId, token, fcmToken: token, platform: Platform.OS },
    );

    const data = response.data;

    console.log('✅ FCM Token save response:', data);

    return data;
  } catch (error) {
    console.log('❌ FCM token backend save error:', error);
  }
};

/** Generate the token and register it once an authenticated user exists. */
export const syncPushNotificationToken = async () => {
  const [storedUserId, userDataRaw, accessToken, legacyToken] = await Promise.all([
    AsyncStorage.getItem('userId'),
    AsyncStorage.getItem('userData'),
    AsyncStorage.getItem('accessToken'),
    AsyncStorage.getItem('token'),
  ]);

  let userId = storedUserId;
  if (!userId && userDataRaw) {
    try {
      const userData = JSON.parse(userDataRaw);
      userId = userData?._id || userData?.id || null;
      if (userId) {
        await AsyncStorage.setItem('userId', String(userId));
      }
    } catch (error) {
      console.warn('[Push] Could not read user id from stored user data');
    }
  }

  const token = await getFCMToken();
  const authToken = accessToken || legacyToken;
  if (!token || !userId || !authToken) {
    if (token && (!userId || !authToken)) {
      console.log('FCM token generated; backend registration waits for login');
    }
    return token;
  }

  await saveFCMTokenToBackend(String(userId), token, authToken);
  return token;
};

/**
 * Firebase token change hone par
 */
export const listenForTokenRefresh = (
  userId,
  authToken,
) => {
  const api = getFirebaseMessagingApi();
  const messaging = getMessagingInstance();
  if (!api?.onTokenRefresh || !messaging) return () => {};

  return api.onTokenRefresh(messaging, async newToken => {
    await AsyncStorage.setItem('fcmToken', newToken);
    const currentUserId = userId || await AsyncStorage.getItem('userId');
    const currentAuthToken = authToken ||
      await AsyncStorage.getItem('accessToken') ||
      await AsyncStorage.getItem('token');
    console.log('🔥 New FCM Token:', newToken);

    await saveFCMTokenToBackend(
      currentUserId,
      newToken,
      currentAuthToken,
    );
  });
};

/**
 * App open hai aur notification aayi
 */
export const listenForForegroundNotifications = () => {
  const api = getFirebaseMessagingApi();
  const messaging = getMessagingInstance();
  if (!api?.onMessage || !messaging) return () => {};

  return api.onMessage(messaging, async remoteMessage => {
    console.log(
      '🔥 Foreground Notification:',
      remoteMessage,
    );

    const data = remoteMessage?.data || {};
    if (!(await isNotificationForCurrentSession(data))) {
      console.log('[Push] Ignored — notification is not for the active account');
      return;
    }
    if (isIncomingCallNotification(data)) {
      await notifyIncomingCallIntent(remoteMessage, 'foreground-push');
      return;
    }

    // Android/iOS do not automatically show FCM notification payloads while
    // the app is foregrounded, so display user-facing pushes ourselves. Any
    // push with visible text is shown for every role (users, doctors,
    // receptionists): the type list alone missed booking and appointment
    // pushes. Greetings and doctor notification preferences still apply
    // inside displaySystemNotification.
    const hasVisibleText = Boolean(
      remoteMessage?.notification?.title || remoteMessage?.notification?.body ||
      data?.title || data?.body || data?.message,
    );
    if (shouldDisplayForegroundNotification(data) || hasVisibleText) {
      await displaySystemNotification(remoteMessage);
      return;
    }

    console.log('[Push] Foreground notification suppressed:', data?.type);
  });
};

// Browser-style "Download complete" notification for a file the app saved to
// Downloads. `openPath` must be an app-storage copy (FileProvider only covers
// app storage); tapping the notification opens it.
export const displayDownloadNotification = async ({ fileName, openPath, mimeType = 'application/pdf' }) => {
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  const AndroidImportance = notificationApi?.AndroidImportance || {};
  if (!notifee?.displayNotification) return;

  if (Platform.OS === 'android') {
    notifee.deleteChannel?.(OLD_DOWNLOADS_CHANNEL_ID)?.catch?.(() => {});
    await notifee.createChannel({
      id: DOWNLOADS_CHANNEL_ID,
      name: 'Downloads',
      description: 'Files downloaded in the app, like prescription PDFs and QR codes',
      importance: AndroidImportance.HIGH,
    });
  }

  await notifee.displayNotification({
    title: 'Download complete',
    body: String(fileName || 'File downloaded'),
    data: {
      type: FILE_DOWNLOAD_NOTIFICATION_TYPE,
      openPath: String(openPath || ''),
      mimeType: String(mimeType),
    },
    android: Platform.OS === 'android'
      ? {
          smallIcon: 'ic_notification',
          color: '#0F8A9D',
          channelId: DOWNLOADS_CHANNEL_ID,
          importance: AndroidImportance.HIGH,
          pressAction: { id: 'default' },
          autoCancel: true,
        }
      : undefined,
  });
};

export const displayMissedCallNotification = async (callData = {}, reason = 'missed') => {
  if (!(await isNotificationForCurrentSession(callData?.data || callData))) return;
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  const AndroidImportance = notificationApi?.AndroidImportance || {};
  if (!notifee?.displayNotification) return;

  const rawData = callData?.data && typeof callData.data === 'object'
    ? { ...callData.data, ...callData }
    : callData;
  const callId = getCallNotificationId(rawData);
  const callType = normalizeCallType(rawData?.callType || rawData?.call_type || rawData?.type);
  const callerName = getCallNotificationName(rawData);

  if (callId) {
    const storageKey = `${MISSED_CALL_NOTIFIED_KEY_PREFIX}${callId}`;
    try {
      const alreadyShown = await AsyncStorage.getItem(storageKey);
      if (alreadyShown) return;
      await AsyncStorage.setItem(storageKey, String(Date.now()));
    } catch (_) {}
  }

  if (Platform.OS === 'android') {
    await notifee.createChannel({
      id: NOTIFICATION_CHANNEL_ID,
      name: 'Humaeli notifications',
      description: 'Messages, appointments and account notifications',
      importance: AndroidImportance.HIGH,
      sound: 'default',
      vibration: true,
    });
  }

  const title = callType === 'voice' ? 'Missed voice call' : 'Missed video call';
  const body = reason === 'ended'
    ? `${callerName} ended the call`
    : `${callerName} tried to call you`;

  await notifee.displayNotification({
    title,
    body,
    data: Object.fromEntries(
      Object.entries({
        ...rawData,
        type: 'MISSED_CALL',
        callType,
        callId: callId || '',
      }).map(([key, value]) => [key, String(value ?? '')]),
    ),
    android: Platform.OS === 'android'
      ? {
          smallIcon: 'ic_notification',
          color: '#309B92', // Humaeli logo bubble colour
          channelId: NOTIFICATION_CHANNEL_ID,
          importance: AndroidImportance.HIGH,
          sound: 'default',
          pressAction: { id: 'default' },
          autoCancel: true,
        }
      : undefined,
    ios: {
      sound: 'default',
      foregroundPresentationOptions: {
        alert: true,
        badge: true,
        sound: true,
        banner: true,
        list: true,
      },
    },
  });
};

/**
 * Local alert with sound on this device, e.g. right after an appointment is
 * booked. The doctor's side needs a server push; this covers the booking
 * user's own phone.
 */
export const displayLocalAlertNotification = async ({
  title, body, type = 'APPOINTMENT', appointmentId, saveInApp = true,
}) => {
  // Also list it in the in-app Notifications tab.
  if (saveInApp) {
    await addLocalNotification({ title, message: body, type: String(type).toLowerCase(), appointmentId });
  }
  const notificationApi = getNotifeeApi();
  const notifee = notificationApi?.default || notificationApi;
  const AndroidImportance = notificationApi?.AndroidImportance || {};
  if (!notifee?.displayNotification) return;

  try {
    if (Platform.OS === 'android') {
      await notifee.createChannel({
        id: NOTIFICATION_CHANNEL_ID,
        name: 'Humaeli notifications',
        description: 'Messages, appointments and account notifications',
        importance: AndroidImportance.HIGH,
        sound: 'default',
        vibration: true,
      });
    }

    await notifee.displayNotification({
      title: String(title),
      body: String(body),
      data: { type: String(type) },
      android: {
        smallIcon: 'ic_notification',
        color: '#309B92', // Humaeli logo bubble colour
        channelId: NOTIFICATION_CHANNEL_ID,
        importance: AndroidImportance.HIGH,
        sound: 'default',
        vibration: true,
        pressAction: { id: 'default' },
        autoCancel: true,
      },
      ios: {
        sound: 'default',
        foregroundPresentationOptions: {
          alert: true,
          badge: true,
          sound: true,
          banner: true,
          list: true,
        },
      },
    });
  } catch (error) {
    console.log('[Push] Local alert failed:', error?.message || error);
  }
};

/**
 * Background notification click
 */
export const listenForNotificationOpen = navigation => {
  const api = getFirebaseMessagingApi();
  const messaging = getMessagingInstance();
  foregroundPressNavigation = navigation;
  if (!api?.onNotificationOpenedApp || !messaging) {
    return () => {
      foregroundPressNavigation = undefined;
    };
  }

  const unsubscribe = api.onNotificationOpenedApp(
    messaging,
    remoteMessage => {
      console.log(
        'Notification opened:',
        remoteMessage,
      );

      if (isIncomingCallNotification(remoteMessage?.data || {})) {
        void notifyIncomingCallIntent(remoteMessage, 'notification-open');
      } else {
        void handleNotificationNavigation(navigation, remoteMessage);
      }
    },
  );
  return () => {
    foregroundPressNavigation = undefined;
    unsubscribe();
  };
};

/**
 * App completely closed tha
 */
export const checkInitialNotification = async navigation => {
  try {
    const api = getFirebaseMessagingApi();
    const messaging = getMessagingInstance();
    if (!api?.getInitialNotification || !messaging) return;

    const [remoteMessage, pendingDataRaw] = await Promise.all([
      api.getInitialNotification(messaging),
      AsyncStorage.getItem(PENDING_NOTIFICATION_OPEN_KEY),
    ]);

    if (remoteMessage) {
      console.log(
        'App opened from killed state:',
        remoteMessage,
      );

      if (isIncomingCallNotification(remoteMessage?.data || {})) {
        await notifyIncomingCallIntent(remoteMessage, 'cold-start');
      } else {
        await handleNotificationNavigation(navigation, remoteMessage);
      }
      await AsyncStorage.removeItem(PENDING_NOTIFICATION_OPEN_KEY);
    } else if (pendingDataRaw) {
      await AsyncStorage.removeItem(PENDING_NOTIFICATION_OPEN_KEY);
      await handleNotificationNavigation(navigation, {
        data: JSON.parse(pendingDataRaw),
      });
    }
  } catch (error) {
    console.log(
      'Initial notification error:',
      error,
    );
  }
};

/**
 * Notification click ke according screen open
 */
export const handleNotificationNavigation = async (
  navigation,
  remoteMessage,
) => {
  const data = remoteMessage?.data;

  if (!data) {
    return;
  }
  if (!(await isNotificationForCurrentSession(data))) return;

  // Tapped while the app was closed (opened via the pending/initial path).
  if (data.type === APP_UPDATE_NOTIFICATION_TYPE && data.url) {
    Linking.openURL(data.url).catch(() => {});
    return;
  }

  if (isChatNotification(data)) {
    const role = String(
      data?.recipientRole ||
      data?.role ||
      (await AsyncStorage.getItem('userRole')) ||
      '',
    ).toLowerCase();
    const chatId = getNotificationChatId(data);
    const chatMongoId = getNotificationDbChatId(data);
    if (/counsell?or/.test(role)) {
      const selectedUser = getNotificationPerson(data, 'user');
      navigation?.navigate('SMSInput', {
        chatId,
        chatMongoId,
        selectedUser: {
          ...selectedUser,
          userId: selectedUser.id,
          receiverId: selectedUser.id,
          chatId,
        },
      });
    } else {
      navigation?.navigate('ChatBox', {
        chatId,
        chatMongoId,
        counselor: getNotificationPerson(data, 'counsellor'),
      });
    }
    return;
  }

  // Doctors: the dashboard opens the screen the push is about (an appointment
  // request opens that appointment). 'MyAppointments' is the patient's screen.
  const role = String((await AsyncStorage.getItem('userRole')) || '').toLowerCase();
  if (role === 'doctor') {
    const { doctorNotificationTarget } = require('../features/doctor/dashboard/api/doctorNotifications');
    const appointmentId = data.appointmentId || data.appointment_id || null;
    navigation?.navigate('DoctorDashboard', {
      notificationOpen: {
        target: doctorNotificationTarget({ type: data.type, actionUrl: data.actionUrl, title: data.title, appointmentId }),
        appointmentId,
        at: Date.now(),
      },
    });
    return;
  }

  if (data.type === 'APPOINTMENT') {
    navigation?.navigate('MyAppointments');
  }

  if (data.type === 'PRESCRIPTION') {
    navigation?.navigate('Prescription');
  }

  if (data.type === 'VIDEO_CALL') {
    navigation?.navigate('CallScreen', {
      callId: data.callId,
    });
  }
};
