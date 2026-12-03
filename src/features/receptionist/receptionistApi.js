// Receptionist portal — same endpoints as the web portal
// (chatbot/src/Component/Receptionist + StaffDashboard):
//   GET   /api/auth/me                              the receptionist's account
//   GET   /api/staff/receptionist/dashboard         today's queue, summary, doctor, clinics
//   GET   /api/staff/appointments                   all appointments (filters + paging)
//   PATCH /api/appointments/:id/cancel              receptionist cancels a booking
//   GET   /api/staff/patient-history                completed visits + prescriptions
//   GET   /api/qr/doctors/:doctorId/clinics         the doctor's clinic LED displays
//   GET   /api/qr/walkin/:doctorClinicId/queue      what an LED display shows
//   POST  /api/auth/changePassword                  update the sign-in password
//   PATCH /api/auth/update/:id                      edit own name / phone / photo
import AsyncStorage from '@react-native-async-storage/async-storage';
import axiosInstance, { API_BASE_URL, TUNNEL_HEADERS } from '../../axiosConfig';
import { isPrepaidAppointmentVisible } from '../../utils/appointmentPaymentVisibility';
import {
  appointmentStatuses, dedupeRows, indiaToday, indiaYesterday, isOrphanedBooking, normalizeReceptionistAppointment, queueBucket,
} from './receptionistUtils';
import { normalizeFollowUp, unwrapFollowUps } from '../../services/followUps';

// Normalised rows minus bookings orphaned by a deleted patient account.
const liveRows = (rows) => (rows || [])
  .filter((row) => !isOrphanedBooking(row) && isPrepaidAppointmentVisible(row))
  .map(normalizeReceptionistAppointment);

export const fetchMe = async () => {
  const { data } = await axiosInstance.get('/api/auth/me');
  return data?.user || data?.data?.user || data;
};

// The receptionist edits their own name / phone / photo with the same request
// every other role uses: PATCH /api/auth/update/:id as multipart (fetch, like
// DoctorEditProfileScreen — the photo goes up as a file part).
export const updateMyProfile = async (profile, { fullName, phoneNumber, phoneCountryCode, photo }) => {
  const userId = profile?._id || profile?.id || (await AsyncStorage.getItem('userId'));
  const accessToken = (await AsyncStorage.getItem('accessToken')) || (await AsyncStorage.getItem('token'));
  if (!userId || !accessToken) throw new Error('Your session is incomplete. Please sign in again.');
  const form = new FormData();
  form.append('fullName', fullName);
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  if (digits) {
    form.append('phoneNumber', digits);
    form.append('phoneNum', digits);
    form.append('phoneCountryCode', phoneCountryCode || profile?.phoneCountryCode || '+91');
  }
  if (photo?.uri) {
    form.append('profilePhoto', { uri: photo.uri, type: photo.type || 'image/jpeg', name: photo.fileName || `profile-${Date.now()}.jpg` });
  }
  const response = await fetch(`${API_BASE_URL}/api/auth/update/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { ...TUNNEL_HEADERS, Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) throw new Error(data?.message || data?.error || 'Profile could not be updated. Please try again.');
  return data?.user || data?.data?.user || data?.data || {};
};

const getDashboard = async (date, clinicId) => {
  const { data } = await axiosInstance.get('/api/staff/receptionist/dashboard', {
    params: { date, clinic_id: clinicId || '' },
    timeout: 15000,
  });
  return data || {};
};

// Today's dashboard plus yesterday's unfinished and cancelled bookings, the
// same two days the doctor's queue covers. Yesterday's open rows stay until
// the backend's 24-hour auto-cancel closes them, and then show as Cancelled;
// yesterday's completed visits stay out. The summary counts remain today's.
export const fetchReceptionistDashboard = async ({ date, clinicId }) => {
  const yesterday = indiaYesterday();
  const [data, before] = await Promise.all([
    getDashboard(date, clinicId),
    // Yesterday is extra: if it fails, today's queue still loads.
    date === indiaToday() ? getDashboard(yesterday, clinicId).catch(() => null) : null,
  ]);
  const leftovers = before
    ? dedupeRows([...liveRows(before.currentPatients), ...liveRows(before.waiting), ...liveRows(before.appointments)])
      .filter((row) => String(row.date || '').slice(0, 10) === yesterday && queueBucket(row) !== 'completed')
    : [];
  return {
    ...data,
    appointments: [...liveRows(data.appointments), ...leftovers],
    currentPatients: liveRows(data.currentPatients),
    waiting: liveRows(data.waiting),
  };
};

// Collect the complete matching result before removing deleted accounts or
// duplicates. Subtracting only the current page's removed rows from the server
// total makes the number of pages change as the user navigates.
// Every date — past, today and upcoming — unless the From / To filter limits it
// (it used to start at today, so the tab read "No appointments yet" once the
// day's bookings were over). Newest date first.
export const fetchStaffAppointments = async (params = {}) => {
  const from = params.from || '';
  if (from && params.to && params.to < from) {
    return { appointments: [], total: 0, completed: 0, clinics: [] };
  }
  const limit = 50;
  const query = { ...params, page: 1, limit };
  if (!from) delete query.from;
  if (!params.to) delete query.to;
  const { data } = await axiosInstance.get('/api/staff/appointments', { params: query, timeout: 15000 });
  const rows = [...(data.appointments || [])];
  const total = Math.max(rows.length, Number(data.total) || 0);
  // The server may send fewer than asked per page; step by what it sent.
  const perPage = Math.max(1, rows.length);
  for (let page = 2; page <= Math.ceil(total / perPage); page += 1) {
    const response = await axiosInstance.get('/api/staff/appointments', {
      params: { ...query, page, limit: perPage }, timeout: 15000,
    });
    const more = response.data.appointments || [];
    if (!more.length) break;
    rows.push(...more);
  }
  // Apply the date range locally too, in case the API ignores from / to.
  const appointments = dedupeRows(liveRows(rows)).filter((row) => {
    const date = String(row.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && (!from || date >= from)
      && (!params.to || date <= params.to);
  }).sort((a, b) => String(b.date || '').slice(0, 10).localeCompare(String(a.date || '').slice(0, 10))
    || String(b.time || '').localeCompare(String(a.time || '')));
  return {
    ...data,
    appointments,
    total: appointments.length,
    completed: appointments.filter((row) => appointmentStatuses(row).includes('completed')).length,
  };
};

export const cancelStaffAppointment = (row) =>
  axiosInstance.patch(`/api/appointments/${encodeURIComponent(row.id)}/cancel`, { source: row.source || 'online' });

export const matchStaffFollowUps = async (name, phone) => {
  const { data } = await axiosInstance.get('/api/staff/followups/match', {
    params: { name: String(name || '').trim(), phone: String(phone || '').replace(/\D/g, '') },
    timeout: 15000,
  });
  return unwrapFollowUps(data).map(normalizeFollowUp);
};

export const fetchStaffWalkinSlots = async (date) => {
  const { data } = await axiosInstance.get('/api/staff/walkin-slots', { params: { date }, timeout: 15000 });
  const rows = Array.isArray(data) ? data
    : data?.slots || data?.availableSlots || data?.data?.slots || data?.data || [];
  return (Array.isArray(rows) ? rows : []).map((slot) => typeof slot === 'string'
    ? slot
    : slot.time || slot.start_time || slot.appointment_time).filter(Boolean);
};

export const bookStaffWalkinAppointment = async (payload) => {
  const { data } = await axiosInstance.post('/api/staff/walkin-appointments', payload, { timeout: 15000 });
  return data?.appointment || data?.data || data;
};

export const fetchFollowUpCandidatesForAppointment = async (appointmentId, source = 'walkin') => {
  const { data } = await axiosInstance.get(`/api/followups/appointment/${encodeURIComponent(appointmentId)}/candidates`, {
    params: { source }, timeout: 15000,
  });
  return unwrapFollowUps(data).map(normalizeFollowUp);
};

export const linkFollowUpAppointment = (followUpId, appointmentId, source = 'walkin') =>
  axiosInstance.post(`/api/followups/${encodeURIComponent(followUpId)}/link-appointment`, {
    source,
    appointment_id: appointmentId,
  });

export const saveStaffAppointmentVitals = async (row, vitals) => {
  const response = await axiosInstance.patch(`/api/staff/appointments/${encodeURIComponent(row.id)}/vitals`, {
    source: row.source || 'online',
    vitals,
  });
  const saved = response.data?.vitals;
  if (response.data?.success === false || !saved || typeof saved !== 'object'
      || Array.isArray(saved) || !Object.keys(saved).length) {
    throw new Error('The server did not confirm saved vitals. Please try again.');
  }
  return response;
};

export const saveStaffAppointmentAvailability = async (row, availability) => {
  const response = await axiosInstance.patch(`/api/staff/appointments/${encodeURIComponent(row.id)}/availability`, {
    source: row.source || 'online',
    availability,
  });
  const saved = response.data?.availability;
  if (response.data?.success === false || !saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('The server did not confirm patient availability. Please try again.');
  }
  return { availability: saved, message: response.data?.message || '' };
};

export const fetchPatientHistory = async (params) => {
  const { data } = await axiosInstance.get('/api/staff/patient-history', { params, timeout: 15000 });
  return data;
};

export const fetchDoctorDisplays = async (doctorId) => {
  const { data } = await axiosInstance.get(`/api/qr/doctors/${encodeURIComponent(doctorId)}/clinics`);
  return data?.data?.clinics || [];
};

export const fetchDisplayQueue = async (doctorClinicId) => {
  const { data } = await axiosInstance.get(`/api/qr/walkin/${encodeURIComponent(doctorClinicId)}/queue`);
  return data;
};

export const changePassword = (oldPassword, newPassword) =>
  axiosInstance.post('/api/auth/changePassword', { oldPassword, newPassword }, { timeout: 15000 });

export const apiError = (err, fallback) =>
  err?.response?.data?.message || err?.response?.data?.error || fallback;
