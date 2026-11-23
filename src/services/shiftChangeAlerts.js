// Receptionist / staff alert when the doctor changes anything on their staff
// profile (shift and timings, role, department, clinic, employment status,
// name, email, phone). The server has no push for this, so the app compares
// each fresh read of the account (GET /api/auth/me) with the last copy it saw
// for this account and shows a phone notification (heads-up, with sound)
// naming what changed. The receptionist's own edits are recorded first
// (rememberStaffProfile), so they never alert.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { displayLocalAlertNotification } from './notificationService';
import { addLocalNotification } from './localNotifications';
import { staffShiftTiming } from '../features/receptionist/receptionistUtils';

const KEY_PREFIX = 'staffProfileSeen:';

const SHIFT_LABELS = {
  morning: 'Morning shift', afternoon: 'Afternoon shift', evening: 'Evening shift',
  night: 'Night shift', day: 'Day shift', general: 'General shift',
};
const shiftName = (shift) => {
  const value = String(shift || '').trim();
  if (!value) return '';
  return SHIFT_LABELS[value.toLowerCase()] || `${value} shift`;
};

const pick = (profile, ...keys) => {
  for (const key of keys) {
    const value = key.split('.').reduce((obj, part) => (obj == null ? obj : obj[part]), profile);
    if (value !== undefined && value !== null && value !== '') {
      return typeof value === 'object' ? String(value._id || value.id || value.name || '') : String(value).trim();
    }
  }
  return '';
};

// The fields the doctor manages, in the order they are named in the alert.
const FIELDS = [
  { label: 'Shift', read: (p) => pick(p, 'shift').toLowerCase() },
  {
    label: 'Shift timings',
    read: (p) => [pick(p, 'shiftStartTime', 'shift_start_time'), pick(p, 'shiftEndTime', 'shift_end_time'), pick(p, 'shiftTime', 'shift_time')].join('|'),
  },
  { label: 'Role', read: (p) => pick(p, 'staffRole', 'staff_role', 'role').toLowerCase() },
  { label: 'Department', read: (p) => pick(p, 'department') },
  { label: 'Clinic', read: (p) => pick(p, 'clinicId', 'clinic_id', 'clinic', 'assignedClinicId', 'clinic_name') },
  { label: 'Employment status', read: (p) => pick(p, 'employmentStatus', 'employment_status', 'staffStatus', 'staff_status').toLowerCase() },
  { label: 'Name', read: (p) => pick(p, 'fullName', 'full_name', 'name') },
  { label: 'Email', read: (p) => pick(p, 'email').toLowerCase() },
  { label: 'Phone', read: (p) => pick(p, 'phone', 'contact_number', 'contactNumber', 'mobile') },
];

const snapshotOf = (profile = {}) => Object.fromEntries(FIELDS.map((f) => [f.label, f.read(profile)]));

const storageKey = (userId) => `${KEY_PREFIX}${String(userId)}`;

/** Records the profile as seen (no alert) — call after the receptionist's own edit. */
export const rememberStaffProfile = async ({ userId, profile }) => {
  if (!userId || !profile) return;
  try { await AsyncStorage.setItem(storageKey(userId), JSON.stringify(snapshotOf(profile))); } catch { /* ignore */ }
};

/**
 * Call with the freshly loaded account. The first read for an account only
 * records it; later reads alert for whatever the doctor changed. Resolves
 * true when something changed.
 */
export const alertStaffProfileChange = async ({ userId, profile }) => {
  if (!userId || !profile) return false;
  const key = storageKey(userId);
  const current = snapshotOf(profile);
  let previous = null;
  try { previous = JSON.parse((await AsyncStorage.getItem(key)) || 'null'); } catch { /* treat as first read */ }
  try { await AsyncStorage.setItem(key, JSON.stringify(current)); } catch { /* alert still works this time */ }
  if (!previous || typeof previous !== 'object') return false;

  // A field the server didn't send this time isn't a change.
  const changed = FIELDS
    .filter((f) => current[f.label] && previous[f.label] !== undefined && previous[f.label] !== current[f.label])
    .map((f) => f.label);
  if (!changed.length) return false;

  const shiftOnly = changed.every((label) => label === 'Shift' || label === 'Shift timings');
  let title;
  let body;
  if (shiftOnly) {
    const timing = staffShiftTiming(profile);
    const detail = [shiftName(profile.shift), timing && timing !== 'Not assigned' ? timing : ''].filter(Boolean).join(' · ');
    title = 'Shift updated';
    body = detail ? `Your doctor updated your shift: ${detail}.` : 'Your doctor updated your shift. Open the app to see it.';
  } else {
    title = 'Profile updated';
    body = `Your doctor updated your profile: ${changed.join(', ')}. Open My Profile to see the changes.`;
  }

  await addLocalNotification({ title, message: body, type: 'profile' }).catch(() => {});
  await displayLocalAlertNotification({ title, body, type: 'PROFILE', saveInApp: false }).catch(() => {});
  return true;
};

// Earlier name, kept for callers.
export const alertShiftChange = alertStaffProfileChange;
export default alertStaffProfileChange;
