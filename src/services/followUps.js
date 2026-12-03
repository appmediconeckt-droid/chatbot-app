import api from '../axiosConfig';

export const FOLLOW_UP_STATUSES = [
  'pending',
  'upcoming',
  'due_today',
  'booked',
  'arrived',
  'in_progress',
  'completed',
  'missed',
  'cancelled',
];

export const BOOKABLE_FOLLOW_UP_STATUSES = new Set(['pending', 'upcoming', 'due_today']);

export const entityId = (value) => {
  if (value && typeof value === 'object') return value._id || value.id || value.doctor_id || value.clinic_id || '';
  return value || '';
};

export const unwrapFollowUps = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.followups)) return payload.followups;
  if (Array.isArray(payload?.followUps)) return payload.followUps;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.followups)) return payload.data.followups;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
};

export const normalizeBackendFollowUpStatus = (value) => {
  const status = String(value || 'pending').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (status === 'canceled') return 'cancelled';
  if (['closed', 'close', 'done'].includes(status)) return 'completed';
  if (['overdue', 'past_due', 'expired'].includes(status)) return 'missed';
  return status || 'pending';
};

export const followUpStatusLabel = (value) => normalizeBackendFollowUpStatus(value)
  .split('_')
  .map((part) => part ? `${part[0].toUpperCase()}${part.slice(1)}` : '')
  .join(' ');

export const normalizeFollowUp = (record = {}) => {
  const doctorValue = record.doctor_id ?? record.doctorId ?? record.doctor ?? record.doctor_details;
  const clinicValue = record.clinic_id ?? record.clinicId ?? record.clinic ?? record.clinic_details;
  const doctor = doctorValue && typeof doctorValue === 'object' ? doctorValue : (record.doctor || record.doctor_details || {});
  const clinic = clinicValue && typeof clinicValue === 'object' ? clinicValue : (record.clinic || record.clinic_details || {});
  return {
    id: entityId(record.id ?? record._id ?? record.follow_up_id ?? record.followUpId),
    doctorId: entityId(doctorValue),
    doctor,
    doctorName: doctor?.fullName || doctor?.full_name || doctor?.name || record.doctor_name || 'Doctor',
    clinicId: entityId(clinicValue),
    clinic,
    clinicName: clinic?.clinic_name || clinic?.name || record.clinic_name || '',
    followUpDate: record.follow_up_date || record.followUpDate || record.date || '',
    followUpTime: record.follow_up_time || record.followUpTime || record.time || '',
    reason: record.reason || record.follow_up_reason || 'Follow-up consultation',
    notes: record.notes || '',
    status: normalizeBackendFollowUpStatus(record.status || record.follow_up_status),
    appointmentId: entityId(record.booked_appointment_id ?? record.follow_up_appointment_id ?? record.appointment_id ?? record.appointmentId),
    walkinId: entityId(record.follow_up_walkin_id ?? record.walkin_id ?? record.walkinId),
    raw: record,
  };
};

export const formatFollowUpDate = (value, options = {}) => {
  if (!value) return 'Date not available';
  const raw = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+05:30`)
    : new Date(raw);
  if (!Number.isFinite(date.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...options,
  }).format(date);
};

export const isBookableFollowUp = (followUp) =>
  BOOKABLE_FOLLOW_UP_STATUSES.has(normalizeBackendFollowUpStatus(followUp?.status));

const followUpDateKey = (value) => {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) return '';
  return new Date(timestamp + 330 * 60 * 1000).toISOString().slice(0, 10);
};

// Keeps patient follow-ups in the same All / Upcoming / Past model as their
// appointments. A plan whose date has passed is Past even if an older server
// record still says "pending"; explicit missed/final statuses are always Past.
export const followUpTab = (followUp, now = Date.now()) => {
  const status = normalizeBackendFollowUpStatus(followUp?.status);
  if (['missed', 'completed', 'cancelled'].includes(status)) return 'Past';
  const today = new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
  const date = followUpDateKey(followUp?.followUpDate);
  return date && date < today ? 'Past' : 'Upcoming';
};

export const effectiveFollowUpStatus = (followUp, now = Date.now()) => {
  const status = normalizeBackendFollowUpStatus(followUp?.status);
  const today = new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
  const date = followUpDateKey(followUp?.followUpDate);
  if (['pending', 'upcoming', 'due_today'].includes(status) && date && date < today) {
    return 'missed';
  }
  if (['pending', 'upcoming'].includes(status) && date === today) return 'due_today';
  return status;
};

export const isFollowUpFor = (followUp, doctorId, clinicId) => {
  if (!followUp || String(followUp.doctorId || '') !== String(doctorId || '')) return false;
  return !clinicId || String(followUp.clinicId || '') === String(clinicId);
};

export const fetchMyFollowUps = async () => {
  const { data } = await api.get('/api/followups/mine', { headers: { 'Cache-Control': 'no-cache' } });
  return unwrapFollowUps(data)
    .map(normalizeFollowUp)
    .map((followUp) => ({ ...followUp, status: effectiveFollowUpStatus(followUp) }));
};

export const followUpApiError = (error, fallback = 'Follow-ups could not be loaded. Please try again.') =>
  error?.response?.data?.message || error?.response?.data?.error || error?.message || fallback;
