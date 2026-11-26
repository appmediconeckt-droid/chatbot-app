// Display helpers, ported from the web portal (receptionistView.js,
// receptionistDisplay.js, staffProfileDetails.js, appointmentCancellation.js).
import { parseEmergencySymptoms } from '../../utils/emergencyTag';
import { isPatientAccountDeleted } from '../../utils/deletedAccount';
import displayLocale from '../../utils/displayLocale';

// The clinic runs on India time, whatever the phone's own zone is.
const indiaNow = () => new Date(Date.now() + 330 * 60000);

export const indiaToday = () => indiaNow().toISOString().slice(0, 10);
export const indiaYesterday = () => new Date(indiaNow().getTime() - 24 * 60 * 60000).toISOString().slice(0, 10);

// The queue covers today and yesterday, like the doctor's: the backend cancels
// an unfinished booking 24 hours after it, so yesterday's open rows stay in the
// queue until then instead of vanishing at midnight.
export const isQueueDay = (value) => {
  const day = String(value || '').slice(0, 10);
  return day === indiaToday() || day === indiaYesterday();
};

export const displayTime = (value) => {
  if (!value) return '--';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '--';
  const ist = new Date(d.getTime() + 330 * 60000);
  const h = ist.getUTCHours();
  const m = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m} ${h >= 12 ? 'PM' : 'AM'}`;
};

// "2026-10-14" → "14 Oct 2026"
// Date filter fields: "20-11-26" (dd-mm-yy). Empty fields show 'dd-mm-yy'.
export const DATE_FIELD_PLACEHOLDER = 'dd-mm-yy';
export const ddmmyy = (value) => {
  const date = value instanceof Date ? value : new Date(`${String(value || '').slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${String(date.getFullYear()).slice(-2)}`;
};

export const dateLabel = (value) => {
  const key = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return 'Not recorded';
  const [y, mo, d] = key.split('-').map(Number);
  // Other languages: the month in that language ("14 अक्टू॰ 2026").
  const locale = displayLocale(null);
  if (locale) {
    try {
      return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    } catch { /* unsupported locale: English below */ }
  }
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1];
  return `${String(d).padStart(2, '0')} ${month} ${y}`;
};


export const statusLabel = (value) =>
  String(value || 'Not recorded').replace(/[_-]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export const clinicName = (clinics, id) =>
  (clinics || []).find((row) => String(row._id || row.id) === String(id))?.clinic_name || 'Unassigned';

export const patientKey = (row) => `${row.source}:${row.id}`;

export const emergencyReasonOf = (row = {}) =>
  [row.emergencyReason, row.emergency_reason, row.emergency?.reason, parseEmergencySymptoms(row.symptoms).reason]
    .find((value) => typeof value === 'string' && value.trim())?.trim() || '';

// A booking left behind by a deleted patient account: the server keeps the
// row but no longer populates the patient, so it arrives as a nameless
// "Patient" with no phone or account id and still reads "Pending / Booked".
// Walk-ins always carry the typed-in name, so they are never treated as orphans.
const PLACEHOLDER_NAMES = new Set(['', 'patient', 'unknown', 'unknown patient', 'deleted user', 'user']);
export const isOrphanedBooking = (row = {}) => {
  const patient = row.patient && typeof row.patient === 'object' ? row.patient : {};
  if (isPatientAccountDeleted(row)) return true;
  if (String(row.source || '').toLowerCase() === 'walkin') return false;
  const name = String(row.patientName || patient.fullName || patient.name || row.patient_name || '').trim().toLowerCase();
  const phone = String(row.phoneNumber || patient.phoneNumber || patient.phone || row.phone_number || row.contact_number || '').replace(/\D/g, '');
  const accountId = patient._id || patient.id || patient.user_id || patient.userId || row.patient_id || row.patientId || row.user_id || row.userId;
  return PLACEHOLDER_NAMES.has(name) && !phone && !accountId;
};

// Staff feeds have used both snake_case and camelCase fields. Preserve the
// original record and expose the same fields to every receptionist screen.
export const normalizeReceptionistAppointment = (row = {}) => {
  const patient = row.patient && typeof row.patient === 'object' ? row.patient : {};
  const symptoms = parseEmergencySymptoms(row.symptoms);
  const consultationTiming = timingOf(row.consultation_timing || row.consultationTiming);
  const timing = { ...consultationTiming, ...timingOf(row.timing) };
  return {
    ...row,
    id: row.id ?? row._id,
    patientName: row.patientName || patient.fullName || patient.name || row.patient_name || 'Patient',
    phoneNumber: row.phoneNumber || patient.phoneNumber || row.phone_number || row.contact_number || '',
    age: row.age ?? patient.age,
    gender: row.gender || patient.gender,
    date: row.date || row.appointment_date,
    time: row.time || row.appointment_time,
    clinicId: row.clinicId ?? row.clinic_id,
    token: row.token ?? row.token_number ?? row.tokenNumber,
    status: row.status || row.appointment_status,
    queueStatus: row.queueStatus || row.queue_status,
    availability: row.availability || timing.availability || {},
    emergency: [true, 1, '1', 'true'].includes(row.emergency)
      || Boolean(row.emergency && typeof row.emergency === 'object')
      || row.priority === 'emergency' || symptoms.isEmergency,
    emergencyReason: emergencyReasonOf(row),
    symptoms: typeof row.symptoms === 'string' ? symptoms.problem : row.symptoms,
    timing: {
      ...timing,
      startedAt: timing.startedAt || timing.started_at || row.consultation_started_at,
      endedAt: timing.endedAt || timing.ended_at || row.consultation_ended_at,
    },
  };
};

// Booking and queue state often contain the same status. Keep distinct states
// while treating the API's alternate spellings as one label.
export const appointmentStatuses = (row = {}) => {
  const canonical = (value) => {
    const status = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    return ({ complete: 'completed', canceled: 'cancelled' })[status] || status;
  };
  return [...new Set([row.status, row.queueStatus].map(canonical).filter(Boolean))];
};

// Vitals are taken before the doctor sees the patient: editable for today's
// waiting and Next (skipped) appointments, read-only once the visit is in
// progress (consultation started, or in the In Progress queue tab) or finished.
const activeVitalsStatuses = new Set(['pending', 'confirmed', 'booked', 'accepted', 'scheduled', 'waiting', 'checked_in', 'skipped']);
const vitalsStatus = (value) => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const timingOf = (value) => {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; } catch { return {}; }
};

export const canRecordVitals = (patient) => {
  if (!patient) return false;
  const appointmentStatus = vitalsStatus(patient.appointment_status || patient.status);
  const queueStatus = vitalsStatus(patient.queueStatus || patient.queue_status);
  const timings = [patient.timing, patient.consultation_timing, patient.consultationTiming].map(timingOf);
  return isQueueDay(patient.date || patient.appointment_date)
    && Boolean(appointmentStatus || queueStatus)
    && (!appointmentStatus || activeVitalsStatuses.has(appointmentStatus))
    && (!queueStatus || activeVitalsStatuses.has(queueStatus))
    && queueBucket(patient) !== 'in-progress'
    && !patient.consultation_started_at && !patient.consultation_ended_at
    && timings.every((t) => !t.startedAt && !t.started_at && !t.endedAt && !t.ended_at);
};

const closedAvailabilityStatuses = new Set(['completed', 'complete', 'done', 'cancelled', 'canceled', 'rejected', 'no_show']);
const startedAvailabilityStatuses = new Set(['in_progress', 'in_consultation', 'consulting', 'serving']);

export const canUpdatePatientAvailability = (patient) => {
  if (!patient?.id || !['online', 'walkin'].includes(patient.source)) return false;
  const status = vitalsStatus(patient.status || patient.appointment_status);
  const queueStatus = vitalsStatus(patient.queueStatus || patient.queue_status);
  const timing = {
    ...timingOf(patient.consultation_timing || patient.consultationTiming),
    ...timingOf(patient.timing),
  };
  return isQueueDay(patient.date || patient.appointment_date)
    && Boolean(status || queueStatus)
    && ![status, queueStatus].some((value) => closedAvailabilityStatuses.has(value) || startedAvailabilityStatuses.has(value))
    && !timing.startedAt && !timing.started_at && !timing.endedAt && !timing.ended_at
    && !patient.consultation_started_at && !patient.consultation_ended_at;
};

export const staffShiftTiming = (profile = {}) => {
  const start = profile.shiftStartTime || profile.shift_start_time;
  const end = profile.shiftEndTime || profile.shift_end_time;
  if (start && end) return `${start} - ${end}`;
  return profile.shiftTime || profile.shift_time || 'Not assigned';
};

export const assignedClinicId = (profile) =>
  String(profile?.clinic_id?._id || profile?.clinic_id?.id || profile?.clinic_id || '');

export const assignedDoctorId = (profile) =>
  String(profile?.assignedDoctor?._id || profile?.assignedDoctor?.id || profile?.assignedDoctor || '');

// The doctor whose availability the queue's slot timing reads. The dashboard's
// doctor often carries only a name, so fall back to the staff profile's
// assigned doctor, then to the doctor on the bookings themselves.
export const queueDoctorId = (data, profile) => {
  const doctor = data?.doctor || {};
  const own = doctor._id || doctor.id || doctor.user_id || doctor.userId || assignedDoctorId(profile);
  if (own) return String(own);
  const rows = [...(data?.currentPatients || []), ...(data?.waiting || []), ...(data?.appointments || [])];
  const idOf = (row) => {
    const value = row?.doctor_id ?? row?.doctorId ?? row?.doctor;
    return value && typeof value === 'object' ? value._id || value.id : value;
  };
  const found = rows.map(idOf).find(Boolean);
  return found ? String(found) : '';
};

// Same rule as the web: only a booking nobody has started can be cancelled.
// A patient the doctor moved to Next (skipped) hasn't been seen either — e.g.
// they never came — so the desk can cancel them too.
export const canCancelAppointment = (appointment) => {
  if (!appointment) return false;
  const status = String(appointment.appointment_status || appointment.status || '').toLowerCase();
  const queue = String(appointment.queue_status || appointment.queueStatus || '').toLowerCase();
  let timing = appointment.consultation_timing || appointment.consultationTiming || appointment.timing || {};
  if (typeof timing === 'string') {
    try { timing = JSON.parse(timing); } catch { return false; }
  }
  return ['pending', 'confirmed', 'booked', 'accepted', 'skipped'].includes(status)
    && !['in_progress', 'in-progress', 'completed', 'canceled', 'cancelled'].includes(queue)
    && !appointment.consultation_started_at && !appointment.consultation_ended_at
    && !timing?.startedAt && !timing?.started_at && !timing?.endedAt && !timing?.ended_at;
};

// The LED page lives on the backend root: <server>/display/clinic/:doctorClinicId
export const clinicDisplayUrl = (baseUrl, doctorClinicId) => {
  const id = String(doctorClinicId || '');
  if (!/^[a-zA-Z0-9_-]{1,191}$/.test(id)) return '';
  const base = String(baseUrl || '').replace(/\/+$/, '').replace(/\/api$/, '');
  return base ? `${base}/display/clinic/${encodeURIComponent(id)}` : '';
};

export const selectDisplayClinic = (clinics, currentId, preferredClinicId) =>
  clinics.find((row) => row.doctorClinicId === currentId)?.doctorClinicId
  || clinics.find((row) => String(row.clinicId || row.clinic?.id) === String(preferredClinicId || ''))?.doctorClinicId
  || clinics[0]?.doctorClinicId || '';

export const APPOINTMENT_STATUSES = ['all', 'completed', 'pending', 'confirmed', 'booked', 'waiting', 'called', 'in_progress', 'canceled', 'rejected', 'skipped', 'no_show'];

export const PASSWORD_RULES = [
  ['At least 8 characters', (value) => value.length >= 8],
  ['Uppercase letter', (value) => /[A-Z]/.test(value)],
  ['Lowercase letter', (value) => /[a-z]/.test(value)],
  ['A number', (value) => /\d/.test(value)],
  ['A special character', (value) => /[^A-Za-z0-9]/.test(value)],
];

// ---- Today's queue (same buckets and order as the doctor's queue) ----------

const key = (value) => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

// One booking can come back twice (e.g. in more than one list, or as the same
// visit from two sources): keep the first of each booking / token+name+time.
export const dedupeRows = (rows = []) => {
  const seen = new Set();
  return rows.filter((row) => {
    const ids = [patientKey(row)];
    if (row.token != null && row.token !== '') {
      ids.push(`t:${row.date || ''}|${row.token}|${key(row.patientName)}|${row.time || ''}`);
    }
    if (ids.some((id) => seen.has(id))) return false;
    ids.forEach((id) => seen.add(id));
    return true;
  });
};

// pending | in-progress | next | completed | cancelled — the doctor's queue tabs.
export const queueBucket = (row = {}) => {
  const status = key(row.status);
  const queue = key(row.queueStatus);
  if (['cancelled', 'canceled', 'rejected', 'no_show'].includes(status) || ['cancelled', 'canceled', 'no_show'].includes(queue)) return 'cancelled';
  if (status === 'completed' || status === 'complete' || queue === 'completed') return 'completed';
  if (['in_progress', 'in_consultation', 'called', 'serving'].includes(queue) || ['in_progress', 'in_consultation'].includes(status)
    || (row.timing?.startedAt && !row.timing?.endedAt)) return 'in-progress';
  if (queue === 'skipped' || status === 'skipped') return 'next';
  return 'pending';
};

const tokenNumber = (row) => {
  const n = Number(row.token);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};

// "11:00:00" / "14:30" / "2:30 PM" → minutes from midnight; null when the
// row has no clock time.
export const rowSlotMinutes = (row = {}) => {
  const m = String(row.time || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const meridiem = (m[3] || '').toUpperCase();
  if (meridiem === 'PM' && h !== 12) h += 12;
  if (meridiem === 'AM' && h === 12) h = 0;
  return h * 60 + Number(m[2]);
};

const slotSortValue = (row) => rowSlotMinutes(row) ?? Number.MAX_SAFE_INTEGER;
// Emergency first, then token number ascending, then slot time. The queue
// then runs session by session (utils/queueSlots), so inside each slot range
// it reads by token.
export const sortQueue = (rows = []) => [...rows].sort((a, b) =>
  (b.emergency ? 1 : 0) - (a.emergency ? 1 : 0)
  || String(a.date || '').slice(0, 10).localeCompare(String(b.date || '').slice(0, 10))
  || tokenNumber(a) - tokenNumber(b)
  || slotSortValue(a) - slotSortValue(b));

// What the queue's slot heading reads (utils/queueSlots).
export const rowSlotInfo = (row = {}) => ({
  emergency: Boolean(row.emergency),
  minutes: rowSlotMinutes(row),
  iso: String(row.date || '').slice(0, 10),
  clinicId: row.clinicId,
});

export const QUEUE_TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'unavailable', label: 'Unavailable' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

// A waiting patient the desk marked Unavailable leaves Pending for the
// Unavailable tab until marked Available again.
export const isMarkedUnavailable = (row = {}) => String(row.availability?.status || '').toLowerCase() === 'unavailable';

export const groupQueue = (rows = []) => {
  const groups = { pending: [], unavailable: [], 'in-progress': [], completed: [], cancelled: [] };
  dedupeRows(rows).forEach((row) => {
    let bucket = queueBucket(row);
    if (bucket === 'next') bucket = 'pending';
    if (bucket === 'pending' && isMarkedUnavailable(row)) bucket = 'unavailable';
    groups[bucket].push(row);
  });
  Object.keys(groups).forEach((name) => { groups[name] = sortQueue(groups[name]); });
  return groups;
};

// The account photo — the server may name the field differently per record.
export const profilePhotoOf = (profile = {}) =>
  profile.profilePhoto || profile.profile_photo || profile.photo || profile.image || profile.avatar || profile.profileImage || null;

// "11:00:00" / "14:30" → "11:00 AM" / "2:30 PM" (other text passes through).
export const clockLabel = (value) => {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return value || '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};
