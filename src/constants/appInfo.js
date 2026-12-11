import packageJson from '../../package.json';

export const APP_DISPLAY_NAME = 'Humaeli';
// Android and every role read release metadata from package.json.
export const APP_VERSION = packageJson.version;
export const APP_VERSION_CODE = packageJson.versionCode;
export const LAST_UPDATED = 'October 2026';
// One label for every role's Help / Settings / Privacy footer.
export const APP_VERSION_LABEL = `${APP_DISPLAY_NAME} · Version ${APP_VERSION}`;
export const ANDROID_APPLICATION_ID = 'com.mindcrawller.humaeli';
export const PLAY_STORE_ID = ANDROID_APPLICATION_ID;
export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${PLAY_STORE_ID}`;

// The real Play Store "is there an update" check (Play Core) can only ever
// succeed on a signed release build installed from the Store — it always
// fails on a debug/Metro build, which is expected, not a bug. Flip this to
// true locally to preview UpdateReminderModal in dev without a full release
// cycle; leave it false (the default, and always false in any real build)
// so the reminder never shows in dev unless you deliberately turn it on.
export const DEV_SIMULATE_UPDATE_AVAILABLE = false;
