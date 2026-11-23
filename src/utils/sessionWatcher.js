import { AppState } from 'react-native';
import axiosInstance from '../axiosConfig';
import socketService from '../services/socketService';
import { getStoredAccessToken } from './tokenExpiry';

// Signing in on another device ends this device's session on the server, but
// the phone only found out on its next API call — so it stayed on the
// dashboard until the user tapped something. This asks the server every few
// seconds while the app is open (and the moment it comes back to the
// foreground); a 401 goes through the axios interceptor's forceSignOut, which
// drops to the login screen with the "signed in on another device" message.
const CHECK_INTERVAL_MS = 10 * 1000;

let watcherStarted = false;
let checking = false;

const checkSession = async () => {
  if (checking || AppState.currentState !== 'active') return;
  if (!(await getStoredAccessToken())) return; // nobody signed in
  checking = true;
  try {
    await axiosInstance.get('/api/auth/me', { timeout: 8000 });
  } catch (_) {
    // 401 → the interceptor already signed out. Offline / timeouts: try later.
  } finally {
    checking = false;
  }
};

/** Call once the NavigationContainer is ready (forceSignOut navigates). */
export const startSessionWatcher = () => {
  if (watcherStarted) return;
  watcherStarted = true;

  setInterval(checkSession, CHECK_INTERVAL_MS);
  AppState.addEventListener('change', (state) => {
    if (state === 'active') checkSession();
  });

  // The server closing this device's socket (e.g. after a login elsewhere)
  // is checked straight away instead of waiting for the next tick.
  socketService.onServerDisconnect(() => checkSession());
};

export default startSessionWatcher;
