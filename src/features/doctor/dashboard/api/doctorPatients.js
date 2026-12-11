
import axiosInstance from '../../../../axiosConfig';
import { getStoredDoctorUser, pickFirst } from './doctorAppointments';
import {
  getDoctorMedicines,
  getDoctorTests,
  unpackConsultationNotes,
} from '../../../../utils/consultationDetails';
import { loadDoctorClinics } from './doctorClinics';
import { isPatientAccountDeleted } from '../../../../utils/deletedAccount';
import { parseEmergencySymptoms, stripEmergencyTag } from '../../../../utils/emergencyTag';
import { getAppointmentVitals } from '../../../../utils/appointmentVitals';
import { formatPhoneNumber } from '../../../../utils/countryCodes';

import displayLocale from '../../../../utils/displayLocale';

const unwrapApiArray = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.appointments)) return payload.appointments;
  return [];
};

const formatDate = (value) => {
  if (!value) return 'N/A';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString(displayLocale('en-US'), { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatTime = (value) => {
  if (!value) return 'N/A';
  if (/^\d{1,2}:\d{2}/.test(String(value))) {
    const [h, m] = String(value).split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const asObject = (value) => (value && typeof value === 'object' ? value : {});

// Same as web patientCardDetails: patient info can sit in any of these, and
// `patient_id` is sometimes the populated patient object, not an id.
const getPatient = (a) => ({
  ...asObject(a.user), ...asObject(a.patient_data), ...asObject(a.patient_details),
  ...asObject(a.patient_id), ...asObject(a.patient),
});
// The patient's account id — never the appointment's own id. Walk-ins have
// no account, and falling back to the booking id made every walk-in visit a
// separate "patient".
const getPatientAccountId = (a) => {
  const p = getPatient(a);
  // Never fall back to an object: String({}) is "[object Object]", which used
  // to merge every patient with a populated patient_id into one.
  return pickFirst(
    p.id, p._id, p.user_id,
    typeof a.patient_id === 'string' || typeof a.patient_id === 'number' ? a.patient_id : undefined,
    a.patientId, typeof a.patient === 'string' ? a.patient : undefined,
  );
};

// Same person without an account id: the normalized last ten phone digits.
const getPhoneIdentity = (details) => {
  const digits = String(details.phone || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? digits : null;
};

const ageFromBirthDate = (value, today = new Date()) => {
  if (!value) return undefined;
  const birth = new Date(value);
  if (!Number.isFinite(birth.getTime()) || birth > today) return undefined;
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  if (today.getUTCMonth() < birth.getUTCMonth()
    || (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age;
};

const patientDetails = (a) => {
  const p = getPatient(a);
  return {
    name: pickFirst(p.fullName, p.full_name, p.fullname, p.name, a.patient_name, 'Unknown Patient'),
    age: pickFirst(
      ageFromBirthDate(p.dateOfBirth || p.date_of_birth || p.dob || a.date_of_birth || a.dob),
      p.age, a.patient_age, a.age, 'N/A',
    ),
    gender: pickFirst(p.gender, p.patient_gender, a.patient_gender, a.gender, 'N/A'),
    phone: formatPhoneNumber(pickFirst(p.phoneNumber, p.phone, p.phone_number, p.mobile, p.patient_phone, a.patient_phone, a.phone_number, a.phoneNumber, a.phone, 'N/A'), p.phoneCountryCode || a.phoneCountryCode),
    bloodGroup: pickFirst(p.bloodGroup, p.blood_group, p.patient_blood_group, a.patient_blood_group, a.bloodGroup, a.blood_group, 'N/A'),
  };
};

// Same as web appointmentVitals: vitals may also come as a JSON object/string.
const appointmentVitals = (a) => {
  const vitals = getAppointmentVitals(a);
  return {
    vitals,
    vitalsBloodGroup: pickFirst(vitals.blood_group, 'N/A'),
    bp: pickFirst(vitals.blood_pressure, 'N/A'),
    pulse: pickFirst(vitals.pulse, 'N/A'),
    temperature: pickFirst(vitals.temperature, 'N/A'),
    temperatureUnit: vitals.temperature_unit,
    spo2: pickFirst(vitals.spo2, 'N/A'),
    respiratoryRate: pickFirst(vitals.respiratory_rate, 'N/A'),
    weight: pickFirst(vitals.weight, 'N/A'),
    height: pickFirst(vitals.height, 'N/A'),
    painScore: pickFirst(vitals.pain_score, 'N/A'),
    notes: pickFirst(vitals.notes, ''),
    recordedAt: pickFirst(vitals.recorded_at, ''),
    recordedRole: pickFirst(vitals.recorded_role, ''),
  };
};

const appointmentDoctorName = (a, doctorName) => {
  const doctor = asObject(a.counselor || a.doctor);
  return pickFirst(doctor.fullName, doctor.full_name, doctor.name, a.doctor_name, doctorName, 'Doctor');
};
const appointmentClinic = (a) => {
  const clinic = [a.clinic, a.hospital, a.clinic_id, a.clinicId, a.hospital_id]
    .find((value) => value && typeof value === 'object') || {};
  const rawId = typeof a.clinic_id === 'object'
    ? pickFirst(a.clinic_id?._id, a.clinic_id?.id, a.clinic_id?.clinic_id)
    : pickFirst(a.clinic_id, a.clinicId, a.hospital_id, a.hospitalId, clinic._id, clinic.id);
  return {
    id: rawId ? String(rawId) : '',
    name: pickFirst(
      a.clinic_name,
      a.clinicName,
      a.hospital_name,
      a.hospitalName,
      typeof a.clinic === 'string' ? a.clinic : undefined,
      typeof a.hospital === 'string' ? a.hospital : undefined,
      clinic.clinic_name,
      clinic.clinicName,
      clinic.name,
      '',
    ),
  };
};
const getProblem = (a) => pickFirst(
  a.problem, stripEmergencyTag(a.symptoms), a.reason, a.issue, a.health_issue, a.healthIssue, a.description, a.consultation_reason,
  'General consultation',
);

// One line per medicine, for the PDF fallback and anything that wants text.
const formatMedicines = (a, medicines) => {
  if (!medicines.length) return pickFirst(a.tablets, a.medication, 'N/A');
  return medicines.map((m) => {
    const timing = m.timings.length ? ` (${m.timings.join(', ')})` : '';
    const duration = m.duration ? ` - ${m.duration}` : '';
    return `${m.name}${m.dosage ? ` - ${m.dosage}` : ''}${timing}${duration}`;
  }).join('\n');
};

const getMedicineDuration = (a, medicines) => {
  const durations = [...new Set(medicines.map((m) => m.duration).filter(Boolean))];
  return durations.length ? durations.join(', ') : pickFirst(a.days, a.duration, 'N/A');
};

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());

const visitTypeOf = (raw, appointment) => {
  const source = String(pickFirst(
    raw?.__appointmentSource,
    raw?.appointmentSource,
    raw?.appointment_source,
    appointment?.__appointmentSource,
    appointment?.appointmentSource,
    appointment?.appointment_source,
    appointment?.booking_source,
    appointment?.bookingSource,
    appointment?.source,
    '',
  )).toLowerCase();
  const hasWalkInId = Boolean(
    raw?.walkin_appointment_id || raw?.walkinAppointmentId || raw?.walkin_id || raw?.walkinId
    || appointment?.walkin_appointment_id || appointment?.walkinAppointmentId || appointment?.walkin_id || appointment?.walkinId,
  );
  return source.includes('walk') || source === 'qr' || hasWalkInId ? 'walkin' : 'online';
};

const hasFollowUp = (a) => {
  const v = pickFirst(a.follow_up_required, a.followUpRequired);
  return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true' || Boolean(a.follow_up_date || a.followUpDate);
};

const normalizeRecord = (raw, doctorName, clinicDirectory = {}) => {
  // The doctor's consultation (medicines, tests, advice, follow-up…) is packed
  // as JSON in `notes` — the patient's Prescriptions screen unpacks it the
  // same way, so both sides show the same visit.
  const a = unpackConsultationNotes(raw);
  const createdAt = pickFirst(a.appointment_date, a.date, a.created_at, a.createdAt);
  const medicines = getDoctorMedicines(a);
  const advice = text(pickFirst(a.advice, a.instructions, a.prescription));
  const priority = text(pickFirst(a.priority, '')).toLowerCase();
  const clinic = appointmentClinic(a);
  const directoryClinic = clinicDirectory[clinic.id] || {};
  return {
    __raw: raw,
    __appointmentSource: raw.__appointmentSource,
    id: pickFirst(a.id, a._id),
    sortKey: visitTimestamp(a),
    updatedKey: updatedTimestamp(a),
    date: formatDate(createdAt),
    time: formatTime(pickFirst(a.appointment_time, a.time, createdAt)),
    ...appointmentVitals(a),
    problem: getProblem(a),
    diagnosis: pickFirst(text(a.diagnosis), 'N/A'),
    medicines,
    tablets: formatMedicines(a, medicines),
    days: getMedicineDuration(a, medicines),
    tests: getDoctorTests(a),
    advice,
    additionalNotes: text(pickFirst(a.additional_notes, a.additionalNotes)),
    // What the patient wrote when booking (never the packed consultation).
    patientNotes: text(a.notes),
    doctor: appointmentDoctorName(a, doctorName),
    prescription: advice || 'N/A',
    followUp: hasFollowUp(a) ? formatDate(pickFirst(a.follow_up_date, a.followUpDate, a.follow_up, a.followUp)) : 'Not required',
    consultationMode: text(pickFirst(a.consultation_mode, a.consultationMode, a.mode)),
    visitType: visitTypeOf(raw, a),
    tokenNumber: text(pickFirst(a.token_number, a.tokenNumber, a.token_no, a.token)),
    isEmergency: priority === 'emergency' || a.is_emergency === true || String(a.is_emergency) === 'true'
      || parseEmergencySymptoms(a.symptoms).isEmergency,
    emergencyReason: text(pickFirst(a.emergency_reason, a.emergencyReason, parseEmergencySymptoms(a.symptoms).reason)),
    status: String(pickFirst(a.appointment_status, a.status, '')).toLowerCase(),
    bookingSource: String(pickFirst(a.booking_source, a.bookingSource, '')).toLowerCase(),
    clinicId: clinic.id,
    clinicName: String(clinic.name || directoryClinic.name || ''),
  };
};

const MISSING = ['N/A', 'Unknown Patient', '', undefined, null];

// When a visit happened, for newest-first order. The appointment date often
// has no time (midnight), so two visits on one day tied and either could be
// taken as the latest: the booked time is added, and the record's own
// timestamps break what is still tied.
const visitTimestamp = (a) => {
  const day = pickFirst(a.appointment_date, a.date, a.created_at, a.createdAt);
  let ms = new Date(day || 0).getTime() || 0;
  const time = /(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?/i.exec(String(pickFirst(a.appointment_time, a.time, a.start_time, a.slot_time, '') || ''));
  if (ms && time && /^\d{4}-\d{2}-\d{2}(T00:00(:00(\.0+)?)?Z?)?$/.test(String(day))) {
    let hours = Number(time[1]);
    if (time[3]) hours = (hours % 12) + (/^p/i.test(time[3]) ? 12 : 0);
    ms += (hours * 60 + Number(time[2])) * 60000;
  }
  return ms;
};
const updatedTimestamp = (a) => Date.parse(pickFirst(a.updated_at, a.updatedAt, a.created_at, a.createdAt) || '') || 0;

const buildPatients = (appointments, doctorName, clinicDirectory = {}) => {
  const byPatient = new Map();
  // Account id / phone → the patient key they belong to, so a patient's
  // walk-ins and app bookings all land on one card.
  const keyByAccount = new Map();
  const keyByPhone = new Map();
  appointments.forEach((a) => {
    const details = patientDetails(a);
    const accountId = getPatientAccountId(a);
    const accountKey = accountId !== undefined ? String(accountId) : null;
    const phoneKey = getPhoneIdentity(details);
    const patientId = (accountKey && keyByAccount.get(accountKey))
      || (phoneKey && keyByPhone.get(phoneKey))
      || accountKey
      || (phoneKey ? `phone:${phoneKey}` : `visit:${pickFirst(a.id, a._id)}`);
    if (accountKey && !keyByAccount.has(accountKey)) keyByAccount.set(accountKey, patientId);
    if (phoneKey && !keyByPhone.has(phoneKey)) keyByPhone.set(phoneKey, patientId);
    const record = normalizeRecord(a, doctorName, clinicDirectory);
    record.patientName = details.name;
    const existing = byPatient.get(patientId) || { id: patientId, ...details, records: [], clinicIds: [], clinicNames: [] };
    if (accountKey && !existing.accountId) existing.accountId = accountKey;
    // A later visit may carry details an earlier one lacked (web does the same).
    ['name', 'age', 'gender', 'phone', 'bloodGroup'].forEach((field) => {
      if (MISSING.includes(existing[field]) && !MISSING.includes(details[field])) existing[field] = details[field];
    });
    existing.records.push(record);
    existing.records.sort((x, y) => (y.sortKey - x.sortKey) || (y.updatedKey - x.updatedKey));
    const latestNamedRecord = existing.records.find((item) => !MISSING.includes(item.patientName));
    if (latestNamedRecord) existing.name = latestNamedRecord.patientName;
    existing.clinicIds = [...new Set(existing.records.map((item) => item.clinicId).filter(Boolean))];
    existing.clinicNames = [...new Set(existing.records.map((item) => item.clinicName).filter(Boolean))];
    const latestClinic = existing.records.find((item) => item.clinicId || item.clinicName) || {};
    existing.clinicId = latestClinic.clinicId || '';
    existing.clinicName = latestClinic.clinicName || '';
    existing.lastVisit = existing.records[0]?.date || record.date;
    existing.lastVisitKey = existing.records[0]?.sortKey || 0;
    // The blood group the clinic last recorded in vitals wins over the one on
    // the patient's profile.
    const recordedBloodGroup = existing.records.find((r) => !MISSING.includes(r.vitalsBloodGroup))?.vitalsBloodGroup;
    if (recordedBloodGroup) existing.bloodGroup = recordedBloodGroup;
    byPatient.set(patientId, existing);
  });
  return Array.from(byPatient.values());
};

// ---- Patients' current account names --------------------------------------
// Online appointments only carry the patient's alias, so a patient who renames
// themselves in their profile would keep showing the old name. Their live
// account is the source of truth:
//   GET /api/auth/users?role=patient → this doctor's patients (id + fullName)
// QR walk-in bookings are left alone: they keep the name entered at booking.

const loadPatientAccounts = async () => {
  const res = await axiosInstance.get('/api/auth/users', { params: { role: 'patient' } });
  const list = res.data?.users || res.data?.data || [];
  return (Array.isArray(list) ? list : [])
    .map((u) => ({ id: String(u?._id || u?.id || ''), fullName: String(u?.fullName || '').trim() }))
    .filter((u) => u.id && u.fullName);
};

// Vitals of completed visits, by appointment id. Walk-in records
// (/api/walkin-appointments) never carry vitals: the ones recorded for a
// walk-in — by the receptionist or by the doctor during the consultation —
// are kept with the visit history, the same list the receptionist reads.
// Ids arrive as "walkin:<id>" / "walkin:walkin:<id>"; the last part is the id.
const HISTORY_PAGE_SIZE = 50;
const HISTORY_MAX_PAGES = 10;
const loadHistoryVitals = async () => {
  const byId = new Map();
  const add = (row) => {
    const vitals = row?.vitals || row?.prescription?.vitals;
    if (!vitals || typeof vitals !== 'object' || Array.isArray(vitals) || !Object.keys(vitals).length) return;
    const id = String(pickFirst(row?.prescription?.appointmentId, row?.appointmentId, row?.id) || '').split(':').pop();
    if (id) byId.set(id, vitals);
  };
  for (let page = 1; page <= HISTORY_MAX_PAGES; page += 1) {
    const { data } = await axiosInstance.get('/api/staff/patient-history', { params: { page, limit: HISTORY_PAGE_SIZE }, timeout: 15000 });
    const rows = Array.isArray(data?.records) ? data.records : [];
    rows.forEach(add);
    if (rows.length < HISTORY_PAGE_SIZE || page * HISTORY_PAGE_SIZE >= (Number(data?.total) || 0)) break;
  }
  return byId;
};

export async function loadDoctorPatients() {
  const user = await getStoredDoctorUser();
  const doctorId = pickFirst(user?.doctor_id, user?.doctorId, user?.id, user?._id, user?.user_id, user?.userId);
  if (!doctorId) throw new Error('Doctor ID not found. Please login again.');
  const doctorName = pickFirst(user?.full_name, user?.fullName, user?.name);
  // Online and walk-in visits, like the web. One failing is not fatal.
  const [responses, accountsResult, historyVitals, clinicsResult] = await Promise.all([
    Promise.allSettled(['/api/appointments', '/api/walkin-appointments']
      .map((path) => axiosInstance.get(path, { params: { doctor_id: doctorId } }))),
    loadPatientAccounts().catch(() => []),
    loadHistoryVitals().catch(() => new Map()),
    loadDoctorClinics(String(doctorId)).catch(() => []),
  ]);
  const withHistoryVitals = (a) => {
    const vitals = historyVitals.get(String(pickFirst(a._id, a.id) || ''));
    return vitals ? { ...a, vitals } : a;
  };
  if (responses.every((r) => r.status === 'rejected')) throw responses[0].reason;
  const belongsToDoctor = (a) => {
    const raw = pickFirst(a.doctor_id, a.doctorId, a.doctor?.id, a.doctor?._id, a.counselor?._id, a.counselor?.id);
    const aDoctorId = raw && typeof raw === 'object' ? pickFirst(raw._id, raw.id) : raw;
    return !aDoctorId || String(aDoctorId) === String(doctorId);
  };
  const online = responses[0].status === 'fulfilled'
    ? unwrapApiArray(responses[0].value.data).filter(belongsToDoctor) : [];
  const walkins = responses[1].status === 'fulfilled'
    ? unwrapApiArray(responses[1].value.data).filter(belongsToDoctor) : [];
  const clinicDirectory = Object.fromEntries(clinicsResult.map((clinic) => [String(clinic.id), clinic]));

  // Visits of deleted patient accounts are not shown (same as the queue).
  const patients = buildPatients([...online.map(a => ({ ...a, __appointmentSource: 'online' })), ...walkins.map(a => ({ ...a, __appointmentSource: 'walkin' }))]
    .filter((a) => !isPatientAccountDeleted(a))
    .map(withHistoryVitals), doctorName, clinicDirectory);
  // Patients booked through the app show their current account name. QR
  // bookings keep the name given at booking: walk-ins have no account at all,
  // and a patient whose visits are all QR bookings is left as booked.
  const namesById = new Map(accountsResult.map((acc) => [acc.id, acc.fullName]));
  return {
    patients: patients.map((p) => {
    const allQr = p.records.length > 0 && p.records.every((r) => r.bookingSource === 'qr');
    const accountId = p.accountId || p.id;
    return namesById.has(accountId) && !allQr ? { ...p, name: namesById.get(accountId) } : p;
  // A patient with no name left anywhere is a deleted account: don't list it.
    }).filter((p) => p.name && p.name !== 'Unknown Patient'),
    clinics: clinicsResult,
  };
}
