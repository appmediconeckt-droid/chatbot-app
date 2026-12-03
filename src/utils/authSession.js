import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { resetToLogin } from '../navigationRef';

// Everything written at login. `rememberedUserId` is deliberately NOT here — it
// is the remember-me convenience, not a credential, and clearing it would make
// the user retype their id after every sign-out.
const SESSION_KEYS = [
  'accessToken', 'token', 'refreshToken',
  'userData', 'userId', 'userRole', 'userType', 'userEmail',
  'counsellorId', 'counselorId',
  'isAuthenticated',
  'authSessionAccountId', 'authSessionStartedAt', 'authSessionSigningOut',
];

const ACCOUNT_CACHE_KEYS = [
  'activeChats',
  'userAnonymousName',
  'currentChat',
  'chatMessages',
  'deletedMessageIds',
];

export const clearStoredSession = async () => {
  await AsyncStorage.multiRemove(SESSION_KEYS);
};

export const clearAccountLocalData = async () => {
  const keys = await AsyncStorage.getAllKeys();
  const dynamicAccountKeys = keys.filter((key) => {
    const normalized = String(key || '').toLowerCase();
    return (
      normalized.startsWith('hidden_calls_') ||
      normalized.startsWith('deletedmessages_') ||
      normalized.startsWith('chat_messages_') ||
      normalized.startsWith('chatmessages_') ||
      normalized.startsWith('activechat_') ||
      // Saved screen lists (utils/screenCache.js).
      normalized.startsWith('screencache_') ||
      normalized.includes('callhistory')
    );
  });

  await AsyncStorage.multiRemove([
    ...SESSION_KEYS,
    ...ACCOUNT_CACHE_KEYS,
    ...dynamicAccountKeys,
  ]);
};

export const clearStoredSessionAndAccountCache = clearAccountLocalData;

// Device settings that outlive a sign-out: the app language, each account's
// own language (userLang_<role>_<id>) and the translation / country caches.
const isDevicePreferenceKey = (key) => {
  const value = String(key || '');
  return (
    value === 'appLanguage' ||
    value.startsWith('userLang_') ||
    value.startsWith('translation_cache_') ||
    value.startsWith('countryStates:') ||
    value.startsWith('countryCities:')
  );
};

// Full sign-out wipe (what AsyncStorage.clear() did) that keeps the device
// settings above, so the next sign-in still finds every account's language.
export const clearAllExceptDevicePreferences = async () => {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((key) => !isDevicePreferenceKey(key)));
};

export const resetToRoleSelector = (navigation) => {
  navigation?.replace?.('RoleSelector');
};

// Post-login routes. Entering one of these wipes the back stack, so Android
// back from the dashboard never returns to Login / RoleSelector / Signup.
// DoctorOnboarding runs right after signup with the session already saved,
// so it belongs here too — otherwise back from it lands on RoleSelector while
// still signed in.
const POST_AUTH_ROUTES = new Set([
  'UserDashboard',
  'CounselorDashboard',
  'DoctorDashboard',
  'StaffDashboard',
  'DoctorOnboarding',
  'LocationGate',
  'PinSetup',
]);

// The onboarding tour right after a signup that already saved a session (email
// signup with a session, or a new Google account). The stack is wiped like any
// post-login route, so back from the tour cannot land on Login / Signup /
// RoleSelector while signed in. Signups without a session (tour → Login) keep
// using navigation.replace.
export const enterSignedInOnboarding = (navigation, name, params) => {
  navigation.reset({ index: 0, routes: [{ name, params }] });
};

export const enterAuthenticatedRoute = (navigation, name, params) => {
  if (POST_AUTH_ROUTES.has(name)) {
    navigation.reset({ index: 0, routes: [{ name, params }] });
  } else {
    navigation.replace(name, params);
  }
};

// Guards against a burst of failing requests each firing their own sign-out.
let signingOut = false;

/**
 * The session is gone server-side — most often because the account was signed
 * in on another device, which invalidates this device's refresh token.
 *
 * The interceptor used to only clear the tokens and let the 401 propagate, so
 * the user sat on a dashboard that showed no data and threw "Request failed
 * with status code 401" on every screen. Now the app drops to the login screen
 * the way it would after a normal sign-out.
 */
export const forceSignOut = async ({ silent = false, reason = 'otherDevice' } = {}) => {
  if (signingOut) return;
  signingOut = true;
  try {
    // Read the role BEFORE clearing, so the login screen keeps the right theme
    // (green for a user, blue for a counselor).
    const role = await AsyncStorage.getItem('userRole');
    // Loaded lazily: notificationService → axiosConfig → this file would loop.
    try {
      await require('../services/notificationService').stopPushForSignedOutDevice();
    } catch (_) { /* ignore */ }
    try {
      require('../services/socketService').default.disconnect();
    } catch (_) { /* ignore */ }
    await clearStoredSessionAndAccountCache();

    const navigated = resetToLogin(role);
    if (!silent && navigated) {
      if (reason === 'expired') {
        Alert.alert('Session expired', 'Your session has expired. Please log in again.');
      } else {
        Alert.alert(
          'Signed out',
          'Your account was signed in on another device, so this device has been signed out. Please log in again.',
        );
      }
    }
  } finally {
    // Long enough for the reset to settle, short enough that a genuine second
    // expiry later in the session still bounces the user out.
    setTimeout(() => {
      signingOut = false;
    }, 2000);
  }
};
