const fs = require('fs');
const path = require('path');

const patchFile = ({ target, label, original, patched, warnOnMissingOriginal = true }) => {
  if (!fs.existsSync(target)) {
    console.log(`apply-patches: ${label} not found, skipping.`);
    return;
  }

  const src = fs.readFileSync(target, 'utf8');

  if (src.includes(patched)) {
    console.log(`apply-patches: ${label} patch already applied.`);
  } else if (src.includes(original)) {
    fs.writeFileSync(target, src.replace(original, patched), 'utf8');
    console.log(`apply-patches: ${label} patch applied successfully.`);
  } else if (warnOnMissingOriginal) {
    console.warn(`apply-patches: ${label} patch target not found - may have changed in a new version.`);
  } else {
    console.log(`apply-patches: ${label} patch target not found, skipping.`);
  }
};

patchFile({
  target: path.join(__dirname, '..', 'node_modules', 'react-native-incall-manager', 'android', 'src', 'main', 'java', 'com', 'zxcpoiu', 'incallmanager', 'InCallManagerModule.java'),
  label: 'incall-manager volume',
  original: `                    // --- Force ring volume up so ringtone plays even in silent/vibrate mode (WhatsApp-like)
                    int maxRingVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_RING);
                    if (audioManager.getStreamVolume(AudioManager.STREAM_RING) == 0) {
                        audioManager.setStreamVolume(AudioManager.STREAM_RING, (int)(maxRingVolume * 0.7), 0);
                    }`,
  patched: `                    // --- Force ring volume to max so ringtone plays at full volume (WhatsApp-like)
                    int maxRingVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_RING);
                    audioManager.setStreamVolume(AudioManager.STREAM_RING, maxRingVolume, 0);`,
  warnOnMissingOriginal: false,
});

patchFile({
  target: path.join(__dirname, '..', 'node_modules', 'react-native', 'ReactAndroid', 'src', 'main', 'java', 'com', 'facebook', 'react', 'views', 'view', 'WindowUtil.kt'),
  label: 'react-native Android 15 edge-to-edge bars',
  original: `  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
    isStatusBarContrastEnforced = false
    isNavigationBarContrastEnforced = true
  }

  statusBarColor = Color.TRANSPARENT
  navigationBarColor =
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> Color.TRANSPARENT
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isDarkMode -> LightNavigationBarColor
        else -> DarkNavigationBarColor
      }`,
  patched: `  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && Build.VERSION.SDK_INT < 35) {
    isStatusBarContrastEnforced = false
    isNavigationBarContrastEnforced = true
  }

  if (Build.VERSION.SDK_INT < 35) {
    statusBarColor = Color.TRANSPARENT
    navigationBarColor =
        when {
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> Color.TRANSPARENT
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isDarkMode -> LightNavigationBarColor
          else -> DarkNavigationBarColor
        }
  }`,
});

patchFile({
  target: path.join(__dirname, '..', 'node_modules', 'react-native-incall-manager', 'android', 'src', 'main', 'java', 'com', 'zxcpoiu', 'incallmanager', 'InCallManagerModule.java'),
  label: 'incall-manager ringtone race',
  original: `    @ReactMethod
    public void startRingtone(final String ringtoneUriType, final int seconds) {
        Thread thread = new Thread() {
            @Override
            public void run() {
                try {
                    Looper.prepare();

                    Log.d(TAG, "startRingtone(): UriType=" + ringtoneUriType);
                    if (mRingtone != null) {
                        if (mRingtone.isPlaying()) {
                            Log.d(TAG, "startRingtone(): is already playing");
                            return;
                        } else {
                            stopRingtone(); // --- use brandnew instance
                        }
                    }

                    //if (!audioManager.isStreamMute(AudioManager.STREAM_RING)) {
                    //if (origRingerMode == AudioManager.RINGER_MODE_NORMAL) {
                    if (audioManager.getStreamVolume(AudioManager.STREAM_RING) == 0) {
                        Log.d(TAG, "startRingtone(): ringer is silent. leave without play.");
                        return;
                    }

                    // --- there is no _DTMF_ option in startRingtone()
                    Uri ringtoneUri = getRingtoneUri(ringtoneUriType);
                    if (ringtoneUri == null) {
                        Log.d(TAG, "startRingtone(): no available media");
                        return;
                    }

                    if (audioManagerActivated) {
                        InCallManagerModule.this.stop();
                    }

                    wakeLockUtils.acquirePartialWakeLock();

                    storeOriginalAudioSetup();
                    Map data = new HashMap<String, Object>();
                    mRingtone = new myMediaPlayer();

                    data.put("name", "mRingtone");
                    data.put("sourceUri", ringtoneUri);
                    data.put("setLooping", true);

                    //data.put("audioStream", AudioManager.STREAM_RING); // --- lagacy
                    data.put("audioUsage", AudioAttributes.USAGE_NOTIFICATION_RINGTONE); // --- USAGE_NOTIFICATION_COMMUNICATION_REQUEST?
                    data.put("audioContentType", AudioAttributes.CONTENT_TYPE_MUSIC);

                    setMediaPlayerEvents((MediaPlayer) mRingtone, "mRingtone");

                    mRingtone.startPlay(data);

                    if (seconds > 0) {
                        mRingtoneCountDownHandler = new Handler();
                        mRingtoneCountDownHandler.postDelayed(new Runnable() {
                            public void run() {
                                try {
                                    Log.d(TAG, String.format("mRingtoneCountDownHandler.stopRingtone() timeout after %d seconds", seconds));
                                    stopRingtone();
                                } catch(Exception e) {
                                    Log.d(TAG, "mRingtoneCountDownHandler.stopRingtone() failed.");
                                }
                            }
                        }, seconds * 1000);
                    }

                    Looper.loop();
                } catch(Exception e) {
                    wakeLockUtils.releasePartialWakeLock();
                    Log.e(TAG, "startRingtone() failed", e);
                }
            }
        };

        thread.start();
    }

    @ReactMethod
    public void stopRingtone() {
        Thread thread = new Thread() {
            @Override
            public void run() {
                try {
                    if (mRingtone != null) {
                        mRingtone.stopPlay();
                        mRingtone = null;
                        restoreOriginalAudioSetup();
                    }
                    if (mRingtoneCountDownHandler != null) {
                        mRingtoneCountDownHandler.removeCallbacksAndMessages(null);
                        mRingtoneCountDownHandler = null;
                    }
                } catch (Exception e) {
                    Log.d(TAG, "stopRingtone() failed");
                }
                wakeLockUtils.releasePartialWakeLock();
            }
        };

        thread.start();
    }`,
  patched: `    // --- Humaeli patch: startRingtone/stopRingtone each run on their own thread,
    // so a stop could land before its start had created the player and the
    // start then left a looping, unreachable player ("ringtone keeps ringing
    // after the call ended"). Both now take one lock, and every call bumps a
    // generation number on the calling thread: a start that a later stop/start
    // has superseded never plays, and a new player always replaces the old one.
    private final Object ringtoneLock = new Object();
    private int ringtoneGeneration = 0;

    private void stopRingtoneLocked() {
        if (mRingtone != null) {
            try {
                mRingtone.stopPlay();
            } catch (Exception e) {
                Log.d(TAG, "stopRingtoneLocked(): stopPlay failed");
            }
            mRingtone = null;
            restoreOriginalAudioSetup();
        }
        if (mRingtoneCountDownHandler != null) {
            mRingtoneCountDownHandler.removeCallbacksAndMessages(null);
            mRingtoneCountDownHandler = null;
        }
    }

    @ReactMethod
    public void startRingtone(final String ringtoneUriType, final int seconds) {
        final int generation;
        synchronized (ringtoneLock) {
            generation = ++ringtoneGeneration;
        }
        Thread thread = new Thread() {
            @Override
            public void run() {
                try {
                    Looper.prepare();

                    synchronized (ringtoneLock) {
                        Log.d(TAG, "startRingtone(): UriType=" + ringtoneUriType);
                        if (generation != ringtoneGeneration) {
                            Log.d(TAG, "startRingtone(): superseded by a later stop/start, skip");
                            return;
                        }
                        if (mRingtone != null && mRingtone.isPlaying()) {
                            Log.d(TAG, "startRingtone(): is already playing");
                            return;
                        }
                        stopRingtoneLocked(); // --- use brandnew instance

                        if (audioManager.getStreamVolume(AudioManager.STREAM_RING) == 0) {
                            Log.d(TAG, "startRingtone(): ringer is silent. leave without play.");
                            return;
                        }

                        // --- there is no _DTMF_ option in startRingtone()
                        Uri ringtoneUri = getRingtoneUri(ringtoneUriType);
                        if (ringtoneUri == null) {
                            Log.d(TAG, "startRingtone(): no available media");
                            return;
                        }

                        if (audioManagerActivated) {
                            InCallManagerModule.this.stop();
                        }

                        wakeLockUtils.acquirePartialWakeLock();

                        storeOriginalAudioSetup();
                        Map data = new HashMap<String, Object>();
                        mRingtone = new myMediaPlayer();

                        data.put("name", "mRingtone");
                        data.put("sourceUri", ringtoneUri);
                        data.put("setLooping", true);
                        data.put("audioUsage", AudioAttributes.USAGE_NOTIFICATION_RINGTONE);
                        data.put("audioContentType", AudioAttributes.CONTENT_TYPE_MUSIC);

                        setMediaPlayerEvents((MediaPlayer) mRingtone, "mRingtone");

                        mRingtone.startPlay(data);

                        if (seconds > 0) {
                            mRingtoneCountDownHandler = new Handler();
                            mRingtoneCountDownHandler.postDelayed(new Runnable() {
                                public void run() {
                                    try {
                                        Log.d(TAG, String.format("mRingtoneCountDownHandler.stopRingtone() timeout after %d seconds", seconds));
                                        synchronized (ringtoneLock) {
                                            if (generation == ringtoneGeneration) {
                                                ringtoneGeneration++;
                                                stopRingtoneLocked();
                                            }
                                        }
                                        wakeLockUtils.releasePartialWakeLock();
                                    } catch(Exception e) {
                                        Log.d(TAG, "mRingtoneCountDownHandler.stopRingtone() failed.");
                                    }
                                }
                            }, seconds * 1000);
                        }
                    }

                    Looper.loop();
                } catch(Exception e) {
                    wakeLockUtils.releasePartialWakeLock();
                    Log.e(TAG, "startRingtone() failed", e);
                }
            }
        };

        thread.start();
    }

    @ReactMethod
    public void stopRingtone() {
        synchronized (ringtoneLock) {
            ringtoneGeneration++;
        }
        Thread thread = new Thread() {
            @Override
            public void run() {
                try {
                    synchronized (ringtoneLock) {
                        stopRingtoneLocked();
                    }
                } catch (Exception e) {
                    Log.d(TAG, "stopRingtone() failed");
                }
                wakeLockUtils.releasePartialWakeLock();
            }
        };

        thread.start();
    }`,
});
