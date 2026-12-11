// Port of the web Follow-Up/FollowUp.jsx data layer — same endpoints,
// params and payloads:
//   GET    /api/appointments?doctor_id=<id>   (patients to pick from)
//   GET    /api/followups?doctor_id=<id>
//   POST   /api/followups
//   PUT    /api/followups/:id
//   DELETE /api/followups/:id  { doctor_id }
import axiosInstance from '../../../../axiosConfig';
import { formatLocalDateKey, getAppointmentSource, getDoctorIdFromUser, getStoredDoctorUser, normalizeApiList, pickFirst } from './doctorAppointments';
import { stripEmergencyTag } from '../../../../utils/emergencyTag';
import { formatPhoneNumber } from '../../../../utils/countryCodes';
import { normalizeBackendFollowUpStatus } from '../../../../services/followUps';

const getPatient = (record) => record?.patient || record?.patient_details || {};
const getDoctor = (record) => record?.doctor || record?.doctor_details || {};
const getPatientId = (record) => {
  const patient = getPatient(record);
  return pickFirst(record?.patient_id, record?.patientId, patient.id, patient._id, '');
};
const getDoctorIdOf = (record) => {
  const doctor = getDoctor(record);
  return pickFirst(record?.doctor_id, record?.doctorId, doctor.id, doctor._id);
};

// Follow-ups can be linked to either an online appointment or a clinic/walk-in
// visit. Keep one display value for the card badge and filter, even though the
// backend has used several names for the source over time.
const normalizeVisitType = (value) => {
  const source = String(value || '').toLowerCase().replace(/[_\s]+/g, '-');
  if (source.includes('walk') || source.includes('clinic') || source === 'qr') return 'clinic';
  if (source.includes('online') || source.includes('video') || source.includes('tele')) return 'online';
  return '';
};

const getFollowUpVisitType = (followUp, matched) => {
  const appointment = followUp?.appointment || followUp?.appointment_details || followUp?.appointmentDetails || {};
  const explicit = [
    followUp?.appointmentSource,
    followUp?.appointment_source,
    followUp?.bookingSource,
    followUp?.booking_source,
    followUp?.source,
    followUp?.appointmentType,
    followUp?.appointment_type,
    appointment.appointmentSource,
    appointment.appointment_source,
    appointment.bookingSource,
    appointment.booking_source,
    appointment.source,
    appointment.appointmentType,
    appointment.appointment_type,
  ].map(normalizeVisitType).find(Boolean);
  if (explicit) return explicit;
  if (followUp?.walkinId || followUp?.walkin_id || followUp?.follow_up_walkin_id) return 'clinic';
  if (matched?.appointmentSource === 'walkin' || matched?.walkinId) return 'clinic';
  if (matched?.appointmentSource === 'online') return 'online';
  const modeType = normalizeVisitType(pickFirst(
    followUp?.consultationMode,
    followUp?.consultation_mode,
    appointment.consultationMode,
    appointment.consultation_mode,
  ));
  if (modeType) return modeType;
  return getAppointmentSource(followUp) === 'walkin' ? 'clinic' : 'online';
};

const clinicDetails = (record = {}, clinicDirectory = {}, fallback = {}) => {
  const clinicObject = [record.clinic, record.hospital, record.clinic_id, record.clinicId, record.hospital_id]
    .find((value) => value && typeof value === 'object') || {};
  const rawId = typeof record.clinic_id === 'object'
    ? pickFirst(record.clinic_id?._id, record.clinic_id?.id, record.clinic_id?.clinic_id)
    : pickFirst(record.clinic_id, record.clinicId, record.hospital_id, record.hospitalId, clinicObject._id, clinicObject.id, fallback.clinicId);
  const clinicId = rawId ? String(rawId) : '';
  const directoryClinic = clinicDirectory[clinicId] || {};
  return {
    clinicId,
    clinicName: String(pickFirst(
      record.clinic_name,
      record.clinicName,
      record.hospital_name,
      record.hospitalName,
      typeof record.clinic === 'string' ? record.clinic : undefined,
      typeof record.hospital === 'string' ? record.hospital : undefined,
      clinicObject.clinic_name,
      clinicObject.clinicName,
      clinicObject.name,
      fallback.clinicName,
      directoryClinic.name,
      '',
    ) || '').trim(),
  };
};

export const normalizeFollowUpStatus = (value) => {
  const v = normalizeBackendFollowUpStatus(value);
  if (v === 'complete') return 'completed';
  if (v === 'scheduled') return 'upcoming';
  if (['closed', 'close', 'done'].includes(v)) return 'completed';
  if (['overdue', 'past_due', 'expired'].includes(v)) return 'missed';
  return v;
};

export const normalizeFollowUpType = (value) => {
  const v = String(value || 'routine').toLowerCase();
  if (v === 'urgent') return 'urgent';
  if (v === 'consultation') return 'consultation';
  return 'routine';
};

// YYYY-MM-DD from any date string (web normalizeDateInput).
export const normalizeDateInput = (value) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  return formatLocalDateKey(value);
};

export const getCurrentDoctor = async () => {
  const user = await getStoredDoctorUser();
  return {
    id: pickFirst(user?.doctor_id, user?.doctorId, getDoctorIdFromUser(user)),
    name: pickFirst(user?.name, user?.full_name, user?.fullName, 'Doctor'),
  };
};

const buildAppointmentPatients = (appointments) => {
  const map = new Map();
  appointments.forEach((appointment) => {
    const patient = getPatient(appointment);
    const patientId = getPatientId(appointment);
    if (!patientId) return;
    const appointmentDate = pickFirst(appointment.appointment_date, appointment.date, appointment.created_at, '');
    const record = {
      id: patientId,
      appointmentId: pickFirst(appointment.id, appointment.appointment_id, appointment._id, ''),
      walkinId: pickFirst(appointment.walkin_id, appointment.walkinId, appointment.walkin_appointment_id,
        appointment.appointmentSource === 'walkin' || appointment.source === 'walkin' ? appointment.id || appointment._id : ''),
      name: pickFirst(appointment.patient_name, patient.name, patient.full_name, patient.fullName, patient.patient_name, 'Unnamed Patient'),
      age: pickFirst(appointment.age, patient.age, 'N/A'),
      gender: pickFirst(appointment.gender, patient.gender),
      phone: formatPhoneNumber(pickFirst(appointment.phone_number, appointment.phoneNumber, appointment.phone, appointment.patient_phone, patient.phoneNumber, patient.phone_number, patient.phone, patient.mobile, patient.patient_phone, 'N/A'), appointment.phoneCountryCode || patient.phoneCountryCode),
      lastVisit: appointmentDate,
      issue: pickFirst(stripEmergencyTag(appointment.symptoms), appointment.health_issue, appointment.problem, appointment.reason, appointment.notes, 'N/A'),
      appointmentSource: getAppointmentSource(appointment),
      ...clinicDetails(appointment),
    };
    const existing = map.get(String(patientId));
    if (!existing || new Date(appointmentDate) > new Date(existing.lastVisit || 0)) map.set(String(patientId), record);
  });
  return Array.from(map.values());
};

export const loadAppointmentPatients = async (doctorId) => {
  const results = await Promise.allSettled([
    axiosInstance.get('/api/appointments', { params: { doctor_id: doctorId } }),
    axiosInstance.get('/api/walkin-appointments', { params: { doctor_id: doctorId } }),
  ]);
  const appointments = results.flatMap((result, index) => result.status === 'fulfilled'
    ? normalizeApiList(result.value.data).map((row) => index === 1 ? { ...row, appointmentSource: 'walkin' } : row)
    : []).filter((apt) => {
    const aptDoctorId = getDoctorIdOf(apt);
    return !aptDoctorId || String(aptDoctorId) === String(doctorId);
  });
  return buildAppointmentPatients(appointments);
};

export const normalizeFollowUp = (followUp, index, appointmentPatients = [], doctorName = 'Doctor', clinicDirectory = {}) => {
  const patient = getPatient(followUp);
  const doctor = getDoctor(followUp);
  const patientId = getPatientId(followUp);
  const matched = appointmentPatients.find((item) => String(item.id) === String(patientId));
  const clinic = clinicDetails(followUp, clinicDirectory, matched);
  const followUpDate = pickFirst(followUp.follow_up_date, followUp.followUpDate, followUp.date);
  const normalizedStatus = normalizeFollowUpStatus(pickFirst(followUp.status, followUp.followup_status, followUp.followUpStatus));
  const isPastOpenFollowUp = ['pending', 'upcoming', 'due_today'].includes(normalizedStatus)
    && followUpDate
    && normalizeDateInput(followUpDate) < formatLocalDateKey();
  return {
    id: pickFirst(followUp.id, followUp.followup_id, followUp.follow_up_id, followUp._id, index),
    doctorId: getDoctorIdOf(followUp),
    patientId,
    appointmentId: pickFirst(followUp.appointment_id, followUp.appointmentId, ''),
    walkinId: pickFirst(followUp.walkin_id, followUp.walkinId, followUp.follow_up_walkin_id, ''),
    name: pickFirst(followUp.patient_name, patient.name, patient.full_name, patient.fullName, matched?.name, 'N/A'),
    age: pickFirst(followUp.age, patient.age, matched?.age, 'N/A'),
    gender: pickFirst(followUp.gender, patient.gender, matched?.gender),
    phone: formatPhoneNumber(pickFirst(followUp.phone_number, followUp.phone, patient.phoneNumber, patient.phone_number, patient.phone, matched?.phone, 'N/A'), followUp.phoneCountryCode || patient.phoneCountryCode),
    lastVisit: pickFirst(followUp.last_visit, followUp.lastVisit, matched?.lastVisit, followUp.created_at),
    followUpDate,
    followUpTime: pickFirst(followUp.followup_time, followUp.follow_up_time, followUp.followUpTime, followUp.time, ''),
    followUpStatus: isPastOpenFollowUp ? 'missed' : normalizedStatus,
    followUpType: normalizeFollowUpType(pickFirst(followUp.follow_up_type, followUp.type, followUp.followup_type, followUp.followUpType)),
    visitType: getFollowUpVisitType(followUp, matched),
    notes: pickFirst(followUp.notes, followUp.reason, followUp.description, matched?.issue, 'N/A'),
    doctor: pickFirst(followUp.doctor_name, doctor.name, doctor.full_name, doctorName),
    ...clinic,
  };
};

// normalizeApiList gathers rows from every collection key in the payload
// (data / followups / results ...). When the backend returns the same list
// under several keys, each follow-up came back once per key — one saved
// follow-up showed up 3 times. Keep one row per server id (or, for rows with
// no id, per patient + appointment + date + time).
const dedupeFollowUps = (rows) => {
  const seen = new Set();
  return rows.filter((row) => {
    const serverId = pickFirst(row.id, row.followup_id, row.follow_up_id, row._id);
    const key = serverId !== undefined
      ? `id:${serverId}`
      : ['row', getPatientId(row), pickFirst(row.appointment_id, row.appointmentId, ''),
        pickFirst(row.follow_up_date, row.followUpDate, row.date, ''),
        pickFirst(row.followup_time, row.follow_up_time, row.followUpTime, row.time, '')].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const loadFollowUpsForDoctor = async (doctorId, appointmentPatients, doctorName, clinics = []) => {
  const response = await axiosInstance.get('/api/followups', { params: { doctor_id: doctorId } });
  const clinicDirectory = Object.fromEntries(clinics.map((clinic) => [String(clinic.id), clinic]));
  return dedupeFollowUps(normalizeApiList(response.data))
    .map((row, index) => normalizeFollowUp(row, index, appointmentPatients, doctorName, clinicDirectory))
    .filter((fu) => String(fu.doctorId || '') === String(doctorId || ''));
};

export const loadTodayFollowUps = async (doctorId, appointmentPatients = [], doctorName = 'Doctor') => {
  const response = await axiosInstance.get('/api/followups/today', { params: { doctor_id: doctorId } });
  return dedupeFollowUps(normalizeApiList(response.data))
    .map((row, index) => normalizeFollowUp(row, index, appointmentPatients, doctorName))
    .filter((fu) => String(fu.doctorId || '') === String(doctorId || ''));
};

export const loadFollowUpById = async (id, appointmentPatients = [], doctorName = 'Doctor') => {
  const response = await axiosInstance.get(`/api/followups/${encodeURIComponent(id)}`);
  const record = response.data?.followup || response.data?.followUp || response.data?.data || response.data;
  return normalizeFollowUp(record, 0, appointmentPatients, doctorName);
};

export const createFollowUp = (doctorId, form, selectedPatient) => axiosInstance.post('/api/followups', {
  doctor_id: doctorId,
  patient_id: form.patientId,
  appointment_id: form.walkinId || selectedPatient?.walkinId ? undefined : (form.appointmentId || selectedPatient?.appointmentId || undefined),
  walkin_id: form.walkinId || selectedPatient?.walkinId || undefined,
  follow_up_date: form.followUpDate,
  follow_up_time: form.followUpTime || undefined,
  follow_up_type: form.followUpType,
  type: form.followUpType,
  status: 'pending',
  reason: form.notes || selectedPatient?.issue || '',
  notes: form.notes || selectedPatient?.issue || '',
});

export const rescheduleFollowUp = (id, followUpDate, followUpTime) => axiosInstance.put(
  `/api/followups/${encodeURIComponent(id)}`,
  {
    follow_up_date: normalizeDateInput(followUpDate),
    follow_up_time: followUpTime || undefined,
  },
);

export const cancelFollowUp = (id) =>
  axiosInstance.patch(`/api/followups/${encodeURIComponent(id)}/cancel`);

// Full-record PUT, as the web sends for both status changes and edits.
export const updateFollowUp = (doctorId, followUp, changes = {}) => {
  const next = { ...followUp, ...changes };
  return axiosInstance.put(`/api/followups/${followUp.id}`, {
    doctor_id: doctorId,
    patient_id: next.patientId,
    appointment_id: next.appointmentId || undefined,
    follow_up_date: normalizeDateInput(next.followUpDate),
    follow_up_time: next.followUpTime || undefined,
    follow_up_type: next.followUpType,
    type: next.followUpType,
    status: next.followUpStatus,
    notes: next.notes,
  });
};

export const deleteFollowUp = (doctorId, id) =>
  axiosInstance.delete(`/api/followups/${id}`, { data: { doctor_id: doctorId } });

export const apiErrorMessage = (err, fallback) =>
  err?.response?.data?.message || err?.response?.data?.error || err?.message || fallback;
