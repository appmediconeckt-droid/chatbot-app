// How this session signed in — 'google' or 'password' — saved at login so
// Settings can show "Login via" truthfully (it always said Email & Password,
// even after a Google sign-in).
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'loginMethod';

export const saveLoginMethod = (method) => AsyncStorage.setItem(KEY, method).catch(() => {});

export const readLoginMethod = () => AsyncStorage.getItem(KEY).catch(() => null);

// Label for Settings. Sessions from before this was saved: an account with
// no password can only have come in through Google.
export const GOOGLE_LOGIN_LABEL = 'Google OAuth';

export const loginMethodLabel = (method, hasPassword) => {
  if (method === 'google') return GOOGLE_LOGIN_LABEL;
  if (method === 'password') return 'Email & Password';
  if (hasPassword === false) return GOOGLE_LOGIN_LABEL;
  return 'Email & Password';
};
