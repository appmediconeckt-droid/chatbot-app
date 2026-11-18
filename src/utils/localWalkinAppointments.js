// Walk-in visits the patient booked by scanning a clinic QR.
//
// POST /api/walkin-appointments stores a walk-in in its own table. The
// patient's GET /api/appointments does not include that table, and a patient
// account is refused (403) on GET /api/walkin-appointments, so the server
// gives the patient no way to read back a walk-in they just booked. The app
// therefore keeps each walk-in it books on the device and shows it in the
// Appointments tab alongside the server's list.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

export const WALKIN_BOOKED_EVENT = 'patient-walkin-booked';

const MAX_SAVED = 50;
const storageKey = (userId) => `patientWalkins:${userId || 'guest'}`;

const currentUserId = async () => {
  try {
    const direct = await AsyncStorage.getItem('userId');
    if (direct) return String(direct);
    const stored = JSON.parse((await AsyncStorage.getItem('userData')) || '{}') || {};
    return String(stored._id || stored.id || '');
  } catch (_error) {
    return '';
  }
};

export const loadLocalWalkins = async () => {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(storageKey(await currentUserId()))) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (_error) {
    return [];
  }
};

// Shapes a booked walk-in like a GET /api/appointments row so the Appointments
// tab renders it with its normal card. `date`/`time` are India local
// (YYYY-MM-DD, HH:mm), as sent to the walk-in API.
export const buildWalkinAppointment = ({
  created = {}, doctorId, doctor, clinicId, clinicName, date, time, token, patientName, symptoms, source,
}) => {
  const serverId = created.id || created._id || created.appointment_id || '';
  const hhmm = String(time || '').slice(0, 5);
  const when = date && hhmm ? new Date(`${date}T${hhmm}:00+05:30`) : null;
  const numericToken = /^\d+$/.test(String(token ?? '')) ? Number(token) : undefined;
  return {
    _id: `walkin:${serverId || `${doctorId}:${date}:${hhmm}`}`,
    walkin_appointment_id: serverId ? String(serverId) : undefined,
    isLocalWalkin: true,
    counselor: {
      _id: doctorId ? String(doctorId) : undefined,
      role: 'doctor',
      fullName: doctor?.full_name || doctor?.fullName || doctor?.name || 'Doctor',
      profilePhoto: doctor?.profilePhoto || doctor?.profile_photo || doctor?.profileImage || doctor?.photo || undefined,
      specialization: doctor?.specialization,
      experience: doctor?.experience,
      qualification: doctor?.qualification,
    },
    date: when && !Number.isNaN(when.getTime()) ? when.toISOString() : undefined,
    appointment_date: date,
    appointment_time: hhmm,
    token_number: numericToken,
    clinic_id: clinicId ? String(clinicId) : undefined,
    clinic_name: clinicName || undefined,
    consultation_mode: 'walk-in',
    appointment_type: 'walk-in',
    booking_source: source || 'qr',
    patient_name: patientName,
    notes: symptoms,
    status: 'booked',
    createdAt: new Date().toISOString(),
  };
};

// Saves the walk-in and tells an open Appointments tab to reload.
export const saveLocalWalkin = async (appointment) => {
  if (!appointment?._id) return;
  const key = storageKey(await currentUserId());
  const list = await loadLocalWalkins();
  const next = [appointment, ...list.filter((item) => item?._id !== appointment._id)].slice(0, MAX_SAVED);
  try {
    await AsyncStorage.setItem(key, JSON.stringify(next));
  } catch (_error) {
    // Nothing else to do: the booking itself succeeded on the server.
  }
  DeviceEventEmitter.emit(WALKIN_BOOKED_EVENT, appointment);
};

const PLACEHOLDER_NAMES = new Set(['', 'doctor', 'counselor', 'provider']);
const hasRealName = (name) => !PLACEHOLDER_NAMES.has(String(name || '').trim().toLowerCase());
const hasValue = (value) => (Array.isArray(value) ? value.length > 0 : value != null && value !== '');

// Fills in whatever the saved doctor is missing (name, photo, specialization…)
// from a fuller record of the same doctor. Returns the same object when
// nothing changed.
const enrichCounselor = (counselor = {}, provider) => {
  if (!provider) return counselor;
  const next = { ...counselor };
  let changed = false;
  const providerName = provider.fullName || provider.full_name || provider.name;
  if (!hasRealName(next.fullName) && hasRealName(providerName)) {
    next.fullName = providerName;
    changed = true;
  }
  const fill = (key, value) => {
    if (!hasValue(next[key]) && hasValue(value)) {
      next[key] = value;
      changed = true;
    }
  };
  fill('profilePhoto', provider.profilePhoto || provider.profile_photo || provider.profileImage || provider.photo);
  fill('specialization', provider.specialization);
  fill('experience', provider.experience);
  fill('qualification', provider.qualification);
  return changed ? next : counselor;
};

const providerIdOf = (provider) => String(provider?._id || provider?.id || provider?.doctorId || '');

// Completes saved walk-ins from the doctor directory (GET /api/auth/counsellors)
// and stores the result. Resolves true when something was updated, so the
// caller can reload its list.
export const repairLocalWalkins = async (providers) => {
  const directory = Array.isArray(providers) ? providers : [];
  if (!directory.length) return false;
  const list = await loadLocalWalkins();
  let changed = false;
  const next = list.map((item) => {
    const doctorId = String(item?.counselor?._id || '');
    const provider = doctorId ? directory.find((entry) => providerIdOf(entry) === doctorId) : null;
    const counselor = enrichCounselor(item?.counselor, provider);
    if (counselor === item?.counselor) return item;
    changed = true;
    return { ...item, counselor };
  });
  if (!changed) return false;
  try {
    await AsyncStorage.setItem(storageKey(await currentUserId()), JSON.stringify(next));
  } catch (_error) {
    return false;
  }
  return true;
};

// Returns an unsubscribe function.
export const onWalkinBooked = (handler) => {
  const subscription = DeviceEventEmitter.addListener(WALKIN_BOOKED_EVENT, handler);
  return () => subscription.remove();
};

const idOf = (apt) => String(apt?._id || apt?.id || '');
const doctorOf = (apt) => String(apt?.counselor?._id || apt?.counselor?.id || apt?.counselorId || '');
const dayOf = (apt) => String(apt?.appointment_date || '').slice(0, 10) || (apt?.date ? String(apt.date).slice(0, 10) : '');

// Server rows first, then any saved walk-in the server list does not already
// contain. If the server ever starts returning walk-ins, the saved copy drops
// out instead of showing twice.
export const mergeLocalWalkins = (serverAppointments, localWalkins) => {
  const server = Array.isArray(serverAppointments) ? serverAppointments : [];
  const extra = (Array.isArray(localWalkins) ? localWalkins : []).filter((local) => {
    const walkinId = String(local?.walkin_appointment_id || '');
    return !server.some((row) => {
      if (idOf(row) === idOf(local) || (walkinId && (idOf(row) === walkinId
        || String(row?.walkin_appointment_id || row?.walkinAppointmentId || row?.walkin_id || '') === walkinId))) {
        return true;
      }
      return doctorOf(row) && doctorOf(row) === doctorOf(local)
        && dayOf(row) === dayOf(local)
        && row?.token_number != null && local?.token_number != null
        && String(row.token_number) === String(local.token_number);
    });
  });
  // A direct booking with the same doctor carries their full profile.
  const completed = extra.map((local) => {
    const sameDoctor = server.find((row) => doctorOf(row) && doctorOf(row) === doctorOf(local) && row?.counselor);
    const counselor = enrichCounselor(local.counselor, sameDoctor?.counselor);
    return counselor === local.counselor ? local : { ...local, counselor };
  });
  return [...server, ...completed];
};
