import { useCallback, useEffect, useState } from "react";
import { Vibration } from "react-native";
import InCallManager from "react-native-incall-manager";

const VIBRATION_PATTERN = [0, 400, 200, 400, 1000];
const MAX_RING_DURATION_MS = 60000;
export const INCOMING_RING_TIMEOUT_MS = MAX_RING_DURATION_MS;

// Singleton — one shared state across all hook instances so any component
// can stop the ringtone and it stops everywhere immediately.
let globalIsRinging = false;
let globalMode = null;
let globalSession = 0;
let ringFailsafeTimer = null;
// Some Android builds silently drop Vibration's repeat flag, so we also re-arm
// the vibration on an interval while an incoming call is ringing.
let vibrationInterval = null;
const listeners = new Set();

const STOP_RETRY_DELAYS_MS = [400, 1500];
let stopRetryTimers = [];
const clearStopRetries = () => {
  stopRetryTimers.forEach(clearTimeout);
  stopRetryTimers = [];
};
// Time the native start/stop threads need to finish before another start.
const NATIVE_SETTLE_MS = 800;
let lastNativeRingAt = 0;
const stopNativeRingtone = () => {
  lastNativeRingAt = Date.now();
  try { InCallManager.stopRingtone(); } catch (_) {}
  try { InCallManager.stopRingback(); } catch (_) {}
};

// A JS reload or crash while ringing leaves the native player looping with no
// JS state that knows about it — clear it whenever this module (re)loads.
if (InCallManager) stopNativeRingtone();

const notify = () => {
  const snapshot = { isRinging: globalIsRinging, mode: globalMode };
  listeners.forEach((fn) => { try { fn(snapshot); } catch (_) {} });
};
const forceStopAudio = () => {
  if (vibrationInterval) { clearInterval(vibrationInterval); vibrationInterval = null; }
  Vibration.cancel();
  if (InCallManager) {
    stopNativeRingtone();
    try { InCallManager.setForceSpeakerphoneOn(false); } catch (_) {}
    try { InCallManager.setKeepScreenOn(false); } catch (_) {}
  }
};

const stopRingingGlobal = () => {
  globalSession += 1;
  globalIsRinging = false;
  globalMode = null;

  if (ringFailsafeTimer) { clearTimeout(ringFailsafeTimer); ringFailsafeTimer = null; }

  // Cut audio before notifying React — prevents a render where state says
  // "stopped" but audio is still playing.
  forceStopAudio();
  scheduleStopRetries();
  notify();
};

// Repeats the native stop (see STOP_RETRY_DELAYS_MS) unless ringing restarted.
function scheduleStopRetries() {
  clearStopRetries();
  if (!InCallManager) return;
  const session = globalSession;
  stopRetryTimers = STOP_RETRY_DELAYS_MS.map((delay) => setTimeout(() => {
    if (!globalIsRinging && globalSession === session) stopNativeRingtone();
  }, delay));
}

const startRingingGlobal = (incoming = true) => {
  const requestedMode = incoming ? "incoming" : "outgoing";

  if (globalIsRinging) {
    if (globalMode !== requestedMode) {
      stopRingingGlobal();
    } else {
      return;
    }
  }

  // Compute mySession AFTER the conditional stop so the new session ID is
  // always strictly greater than whatever stopRingingGlobal left behind.
  const mySession = globalSession + 1;
  globalSession = mySession;
  clearStopRetries();
  globalIsRinging = true;
  globalMode = requestedMode;

  if (ringFailsafeTimer) clearTimeout(ringFailsafeTimer);
  ringFailsafeTimer = setTimeout(() => {
    if (globalIsRinging && globalSession === mySession) stopRingingGlobal();
  }, MAX_RING_DURATION_MS);

  if (incoming) {
    if (InCallManager) {
      try { InCallManager.setForceSpeakerphoneOn(true); } catch (_) {}
      try { InCallManager.setKeepScreenOn(true); } catch (_) {}
      // Use the user's selected phone ringtone. "_BUNDLE_" plays the app asset;
      // "_DEFAULT_" maps to Android/iOS default ringtone through InCallManager.
      // A native start that overlaps a previous start/stop can leave a second,
      // unreachable player looping, so wait until the last native call has
      // settled, and skip it if the call ended meanwhile. The last argument
      // makes Android stop this player by itself after the ring window.
      const wait = Math.max(0, lastNativeRingAt + NATIVE_SETTLE_MS - Date.now());
      const startNative = () => {
        if (!globalIsRinging || globalSession !== mySession || globalMode !== "incoming") return;
        lastNativeRingAt = Date.now();
        try { InCallManager.startRingtone("_DEFAULT_", undefined, undefined, Math.round(MAX_RING_DURATION_MS / 1000)); } catch (_) {}
      };
      if (wait > 0) setTimeout(startNative, wait); else startNative();
    }
    // Repeat vibration + interval fallback (some Android builds ignore repeat).
    try { Vibration.vibrate(VIBRATION_PATTERN, true); } catch (_) {}
    if (vibrationInterval) clearInterval(vibrationInterval);
    vibrationInterval = setInterval(() => {
      if (globalIsRinging && globalMode === "incoming") {
        try { Vibration.vibrate(VIBRATION_PATTERN, false); } catch (_) {}
      }
    }, 2400);
  } else {
    if (InCallManager) {
      try { InCallManager.stopRingback(); } catch (_) {}
      try { InCallManager.setKeepScreenOn(true); } catch (_) {}
      // Ringback needs an active audio session, otherwise it stays silent on
      // many Android builds. start({ ringback }) opens the session AND plays the
      // ringback in one call — reliable, unlike a bare startRingback().
      // "_DTMF_" is the standard phone ringback tone (tuu… tuu…). The bundled
      // file ("_BUNDLE_", res/raw/incallmanager_ringback.mp3) is the same music
      // as the ringtone, so the caller heard a ringtone while calling.
      try { InCallManager.start({ media: "audio", ringback: "_DTMF_" }); } catch (_) {}
    }
  }

  notify();
};

// Resets all module-level state — call on logout to prevent stale globals
// from poisoning the next call session in the same app lifetime.
const resetRingtoneState = () => {
  globalSession += 1;
  globalIsRinging = false;
  globalMode = null;
  if (ringFailsafeTimer) { clearTimeout(ringFailsafeTimer); ringFailsafeTimer = null; }
  forceStopAudio();
  scheduleStopRetries();
  notify();
};

const useRingtone = () => {
  const [state, setState] = useState(() => ({ isRinging: globalIsRinging, mode: globalMode }));

  useEffect(() => {
    const listener = (snapshot) => setState(snapshot);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  const startRinging = useCallback((incoming = true) => {
    startRingingGlobal(incoming);
  }, []);

  const stopRinging = useCallback(() => {
    stopRingingGlobal();
  }, []);

  return { startRinging, stopRinging, isRinging: state.isRinging, mode: state.mode };
};

// Exported so handlers can control audio synchronously without a hook instance.
export {
  stopRingingGlobal as forceStopRingtone,
  startRingingGlobal as startIncomingRingtone,
  resetRingtoneState,
};
export default useRingtone;
