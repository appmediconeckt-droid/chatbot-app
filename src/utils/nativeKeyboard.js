// The keyboard's settled position, straight from Android (KeyboardInsetsModule).
//
// React Native's keyboardDidShow is sent once, when the keyboard becomes
// visible; on slow phones that is mid-slide, so its numbers are wrong and
// never corrected. The native module reports the window's real keyboard inset
// whenever it changes, ending on the settled value. Screens use it to correct
// themselves after keyboardDidShow.
//
// On an APK built before the module existed, NativeModules.KeyboardInsets is
// missing: everything here becomes a no-op and screens keep their old logic.
import { Dimensions, NativeEventEmitter, NativeModules, Platform } from 'react-native';

// Any real soft keyboard covers more than this (smaller = still sliding in).
const MIN_KEYBOARD_DP = 120;

const Native = Platform.OS === 'android' ? NativeModules.KeyboardInsets : null;
let latest = null;
const listeners = new Set();

if (Native) {
  try {
    new NativeEventEmitter(Native).addListener('keyboardInsets', (frame) => {
      latest = frame;
      listeners.forEach((listener) => {
        try { listener(frame); } catch (_e) { /* one screen's error must not stop the others */ }
      });
    });
    Native.start?.();
  } catch (_e) {
    // Leave `latest` null: screens fall back to React Native's events.
  }
}

/** True when the frame is an open, fully slid-in keyboard. */
export const isSettledKeyboard = (frame) =>
  Boolean(frame?.visible)
  && Number.isFinite(frame?.top)
  && Dimensions.get('screen').height - frame.top >= MIN_KEYBOARD_DP;

/** Keyboard top (screen dp) if the native module currently sees an open keyboard, else null. */
export const getNativeKeyboardTop = () => (isSettledKeyboard(latest) ? latest.top : null);

/** Calls `listener(frame)` on every native keyboard change; returns an unsubscribe function. */
export const addNativeKeyboardListener = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
