import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDoctorMedicines,
  getDoctorTests,
  splitTimings,
  unpackConsultationNotes,
} from '../../../../../../utils/consultationDetails';
import { appointmentToDocument } from '../../../../../../utils/consultationPrescriptionDocument';
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import Ionicons from 'react-native-vector-icons/Ionicons';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../../../../../../components/TranslatedText';
import DateOfBirthPicker from '../../../../../../components/common/DateOfBirthPicker';
import axiosInstance, {
  API_BASE_URL,
  TUNNEL_HEADERS,
} from '../../../../../../axiosConfig';
import { PATIENT_GRADIENT } from '../../../../../../theme/palette';
import { PrescriptionPreview } from '../../../counselor-dashboard/Tab/Prescriptions/PrescriptionReviews';
import DoctorPrescriptionView from './DoctorPrescriptionView';
import { stripEmergencyTag } from '../../../../../../utils/emergencyTag';
import { readScreenCache, writeScreenCache } from '../../../../../../utils/screenCache';

const normalizeList = payload => {
  const list =
    payload?.prescriptions ||
    payload?.data?.prescriptions ||
    payload?.data ||
    payload?.items ||
    [];
  return Array.isArray(list) ? list : [];
};

const getId = item => item?._id || item?.id || item?.prescriptionId;

// Doctors (role or accountType "doctor") issue prescriptions too, but neither a
// chat prescription nor an appointment's populated counselor carries the
// issuer's role, so it is looked up in the public consultant list by id.
const isDoctorAccount = person =>
  [person?.role, person?.accountType]
    .map(value => String(value || '').toLowerCase())
    .includes('doctor');

const toIssuerMap = payload => {
  // The list endpoint splits people across several arrays (counsellors,
  // professionals, doctors, …); merge them all.
  const list = [
    payload,
    payload?.counsellors,
    payload?.counselors,
    payload?.professionals,
    payload?.doctors,
    payload?.data,
    payload?.users,
  ]
    .filter(Array.isArray)
    .flat();
  return new Map(
    list
      .filter(person => person?._id || person?.id)
      .map(person => [String(person._id || person.id), person]),
  );
};

const chatPrescriptionKind = (item, issuers) => {
  const issuerId = String(
    item?.psychiatrist?.id || item?.psychiatrist?._id || item?.psychiatristId || '',
  );
  return isDoctorAccount(item?.psychiatrist) || isDoctorAccount(issuers?.get(issuerId))
    ? 'doctor'
    : 'psychiatrist';
};

// A chat prescription written by a doctor → the same compact doctor card and
// Rx-pad view as a doctor's appointment prescription (grouped with them).
const chatToDoctorPrescription = (item, issuerProfile = {}) => {
  const id = String(getId(item) || '');
  const issuer = { ...issuerProfile, ...(item?.psychiatrist || {}) };
  const rawName = issuer.fullName || issuer.name || item?.doctorName || 'Doctor';
  const doctorId = String(issuer.id || issuer._id || item?.psychiatristId || '');
  const specialization = Array.isArray(issuer.specialization)
    ? issuer.specialization.filter(Boolean).join(', ')
    : issuer.specialization;
  return {
    kind: 'doctor',
    document: appointmentToDocument(item, rawName),
    id: `chat-${id}`,
    doctorKey: doctorId || rawName,
    doctorId,
    clinicId: '',
    doctorProfile: issuer,
    profilePhoto: profilePhotoUri(issuer),
    rxNumber: id ? `RX-${id.slice(-6).toUpperCase()}` : '',
    doctorName: /^dr\.?\s/i.test(rawName) ? rawName : `Dr. ${rawName}`,
    specialization: specialization || 'Consulting Doctor',
    patientName: item?.patient?.name || item?.patient?.fullName || '',
    patientGender: item?.patient?.gender || '',
    consultationMode: 'chat',
    complaint: '',
    date: item?.issuedAt || item?.createdAt,
    diagnosis: item?.problem || item?.patientProblem || item?.diagnosis || '',
    medicines: getMedicines(item).map(m => ({
      name: m.name || m.medicineName || 'Medicine',
      dosage: m.dosage || '',
      timings: [...splitTimings(m.timeOfDay), ...splitTimings(m.timing || m.whenToTake)],
      duration: m.duration || '',
    })),
    advice: item?.instructions || '',
    tests: [],
    additionalNotes: '',
    followUpDate: '',
  };
};

// Keep psychiatrist chat prescriptions in the same visit-record shape as
// doctor prescriptions. The original item is retained for the psychiatrist
// preview because it also carries photo verification and signature metadata.
const chatToPsychiatristPrescription = item => {
  const id = String(getId(item) || '');
  const issuer = item?.psychiatrist || item?.consultant || item?.doctor || {};
  const rawName = issuer.fullName || issuer.name || item?.doctorName || 'Psychiatrist';
  const specialization = Array.isArray(issuer.specialization)
    ? issuer.specialization.filter(Boolean).join(', ')
    : issuer.specialization;
  return {
    kind: 'psychiatrist',
    sourceItem: item,
    id: `chat-${id}`,
    doctorKey: String(issuer.id || issuer._id || item?.psychiatristId || rawName),
    doctorId: String(issuer.id || issuer._id || item?.psychiatristId || ''),
    doctorProfile: issuer,
    profilePhoto: profilePhotoUri(issuer),
    doctorName: /^dr\.?\s/i.test(rawName) ? rawName : `Dr. ${rawName}`,
    specialization: specialization || 'Psychiatrist',
    date: item?.issuedAt || item?.createdAt,
    diagnosis: item?.problem || item?.patientProblem || item?.diagnosis || '',
    complaint: item?.problem || item?.patientProblem || '',
    medicines: getMedicines(item),
    advice: item?.instructions || '',
    tests: [],
    followUpDate: '',
    verificationStatus: item?.verificationStatus || (hasPrescriptionPatientPhoto(item) ? 'pending' : 'photo_required'),
    hasPatientPhoto: Boolean(item?.hasPatientPhoto),
  };
};

// /api/prescriptions/my also returns the doctor's completed-appointment
// records (source "appointment"); the web patient tab shows those with
// PrescriptionDocument, not as chat prescriptions.
const isAppointmentRecord = item =>
  item?.source === 'appointment' || String(getId(item) || '').startsWith('appointment:');
const appointmentRecordId = item =>
  String(item?.appointmentId || item?.appointment_id || getId(item) || '').replace(/^appointment:/, '');

const recordToDoctorPrescription = item => {
  const document = appointmentToDocument(item);
  const issuer = item?.psychiatrist || item?.doctor || {};
  const doctorId = String(issuer.id || issuer._id || item?.doctorId || '');
  const rawName = document.doctor;
  const apiId = appointmentRecordId(item);
  const specialization = Array.isArray(issuer.specialization)
    ? issuer.specialization.filter(Boolean).join(', ')
    : issuer.specialization;
  const unpacked = unpackConsultationNotes(item);
  return {
    kind: 'doctor',
    id: `appointment-${apiId}`,
    doctorKey: doctorId || rawName,
    doctorId,
    clinicId: '',
    doctorProfile: issuer,
    profilePhoto: profilePhotoUri(issuer),
    rxNumber: apiId ? `RX-${apiId.slice(-6).toUpperCase()}` : '',
    doctorName: /^dr\.?\s/i.test(rawName) ? rawName : `Dr. ${rawName}`,
    specialization: specialization || 'Consulting Doctor',
    patientName: document.patient,
    complaint: '',
    date: item?.issuedAt || item?.appointmentDate || item?.date || item?.endTime,
    diagnosis: unpacked?.diagnosis || unpacked?.problem || '',
    medicines: getDoctorMedicines(unpacked),
    advice: document.advice,
    tests: getDoctorTests(unpacked),
    additionalNotes: document.notes,
    followUpDate: document.followUp || '',
    document,
  };
};

const toUrl = path => {
  if (!path) return '';
  if (/^(https?:|file:|content:|data:)/i.test(String(path)))
    return String(path);
  return `${API_BASE_URL}${String(path).startsWith('/') ? '' : '/'}${path}`;
};

const formatDate = value => {
  if (!value) return 'Today';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const getMedicines = item => {
  const medicines = item?.medicines || item?.medicine || item?.drugs || [];
  return Array.isArray(medicines) ? medicines : [];
};

const hasPrescriptionPatientPhoto = item => Boolean(
  item?.hasPatientPhoto || item?.patientPhotoUrl || item?.photoUrl || item?.patientPhoto,
);

// Who wrote the prescription — shown as a badge so the patient can tell a
// psychiatrist's prescription from a doctor's consultation prescription.
// Both use the patient green; the label and icon tell them apart. The
// psychiatrist mark is Material's "psychology" (a head with a mind inside —
// the standard mental-health icon, chosen by the user), not a chat bubble:
// the prescription is a medical record, whatever channel the consultation used.
const SOURCE_BADGES = {
  doctor: {
    label: 'Doctor',
    icon: 'medkit-outline',
    bg: '#E6F6EC',
    text: '#006B2C',
  },
  psychiatrist: {
    label: 'Psychiatrist',
    icon: 'psychology',
    iconSet: 'material',
    bg: '#E6F6EC',
    text: '#006B2C',
  },
};

// A badge's icon from its own set (Ionicons unless `iconSet: 'material'`).
// The "psychology" head is narrow with padding round it, so it is drawn a
// quarter larger (tab 16 → 20, badge 11 → 14) to stand as tall as the
// doctor's medkit beside it.
const BadgeIcon = ({ badge, size, color }) =>
  badge.iconSet === 'material' ? (
    <MaterialIcons name={badge.icon} size={Math.round(size * 1.25)} color={color} />
  ) : (
    <Ionicons name={badge.icon} size={size} color={color} />
  );


// Where the patient-photo check of a psychiatrist prescription stands.
const PHOTO_STATUS = {
  verified: { label: 'Verified', icon: 'shield-checkmark', bg: '#DCFCE7', text: '#166534' },
  pending: { label: 'Under review', icon: 'time-outline', bg: '#FEF3C7', text: '#92400E' },
  rejected: { label: 'Photo rejected', icon: 'close-circle-outline', bg: '#FEE2E2', text: '#B91C1C' },
  photo_required: { label: 'Photo needed', icon: 'camera-outline', bg: '#F1F5F9', text: '#475569' },
};

const isCompletedAppointment = appt =>
  [appt?.status, appt?.appointment_status, appt?.queue_status]
    .map(s => String(s || '').toLowerCase())
    .includes('completed');

// A completed doctor appointment → prescription card data. Null when the
// doctor completed without writing anything (the "Complete" skip).
const toDoctorPrescription = (rawAppt, issuers) => {
  if (!isCompletedAppointment(rawAppt)) return null;
  const appt = unpackConsultationNotes(rawAppt);
  const medicines = getDoctorMedicines(appt);
  const tests = getDoctorTests(appt);
  const followUpRequired =
    appt?.follow_up_required === true ||
    String(appt?.follow_up_required).toLowerCase() === 'true' ||
    Boolean(appt?.follow_up_date);
  const hasContent =
    medicines.length ||
    tests.length ||
    appt?.diagnosis ||
    appt?.advice ||
    (followUpRequired && appt?.follow_up_date);
  if (!hasContent) return null;
  const doctor = appt?.counselor || {};
  const patient = appt?.patient || {};
  const rawName = doctor.fullName || doctor.name || 'Doctor';
  const issuer = {
    ...issuers?.get(String(doctor._id || doctor.id || appt.counselor || '')),
    ...doctor,
  };
  const isPsychiatrist =
    !isDoctorAccount(issuer) &&
    ['counsellor', 'counselor'].includes(String(issuer.role || '').toLowerCase());
  const apiId = String(appt._id || appt.id || '');
  const specialization = Array.isArray(doctor.specialization)
    ? doctor.specialization.filter(Boolean).join(', ')
    : doctor.specialization;
  const doctorId =
    doctor._id || doctor.id || (typeof appt.counselor === 'string' ? appt.counselor : '');
  return {
    kind: isPsychiatrist ? 'psychiatrist' : 'doctor',
    id: `appointment-${apiId}`,
    doctorKey: String(doctorId || rawName),
    doctorId: doctorId ? String(doctorId) : '',
    doctorProfile: doctor,
    profilePhoto: profilePhotoUri(doctor) || profilePhotoUri(issuer),
    clinicId: String(appt.clinic_id?._id || appt.clinic_id || ''),
    rxNumber: apiId ? `RX-${apiId.slice(-6).toUpperCase()}` : '',
    doctorName:
      isPsychiatrist || /^dr\.?\s/i.test(rawName) ? rawName : `Dr. ${rawName}`,
    specialization:
      specialization || (isPsychiatrist ? 'Psychiatrist' : 'Consulting Doctor'),
    patientName: patient.fullName || patient.name || '',
    // The web's prescriptionDetails(record) for this appointment — what the
    // prescription document shows.
    document: appointmentToDocument(rawAppt, rawName),
    tokenNumber: appt.token_number,
    consultationMode: appt.consultation_mode,
    complaint: stripEmergencyTag(appt.symptoms) || appt.notes || '',
    date:
      appt.consultation_ended_at || appt.updatedAt || appt.date || appt.createdAt,
    diagnosis: appt.diagnosis,
    medicines,
    advice: appt.advice,
    tests,
    additionalNotes: appt.additional_notes,
    followUpDate: followUpRequired ? appt.follow_up_date : '',
  };
};

// The clinic / hospital each prescription was written at, for the letterhead.
// Appointments only carry clinic_id, so each doctor's clinics are looked up
// once (the same public list the booking screen uses).
const attachClinics = async list => {
  const doctorIds = [
    ...new Set(list.filter(rx => rx.clinicId && rx.doctorId).map(rx => rx.doctorId)),
  ];
  if (!doctorIds.length) return list;
  const results = await Promise.allSettled(
    doctorIds.map(id =>
      axiosInstance.get('/api/clinics', { params: { doctor_id: id }, timeout: 15000 }),
    ),
  );
  const clinicsById = {};
  results.forEach(result => {
    if (result.status !== 'fulfilled') return;
    const data = result.value.data;
    const clinics = Array.isArray(data) ? data : data?.data || data?.clinics || [];
    (Array.isArray(clinics) ? clinics : []).forEach(clinic => {
      const id = String(clinic?._id || clinic?.id || '');
      if (id) {
        clinicsById[id] = {
          name: clinic.clinic_name || clinic.name || '',
          location: clinic.location || clinic.address || '',
          phone: clinic.phone_number || clinic.phone || '',
        };
      }
    });
  });
  return list.map(rx => (clinicsById[rx.clinicId] ? { ...rx, clinic: clinicsById[rx.clinicId] } : rx));
};

const visitTime = rx => {
  const time = new Date(rx.date).getTime();
  return Number.isNaN(time) ? 0 : time;
};

// A doctor's chat prescription has no queue token of its own; take the
// token, clinic and mode from the patient's appointment with that doctor on
// the same day (closest in time).
const linkChatToAppointment = (rx, appointments) => {
  const day = new Date(rx.date).toDateString();
  const rxTime = visitTime(rx);
  const apptTime = appt => new Date(appt?.date || appt?.appointment_date).getTime();
  const match = appointments
    .filter(appt => {
      const doctorId = String(
        appt?.counselor?._id || appt?.counselor?.id || appt?.counselor || '',
      );
      return (
        doctorId === rx.doctorId &&
        new Date(appt?.date || appt?.appointment_date).toDateString() === day
      );
    })
    .sort((a, b) => Math.abs(apptTime(a) - rxTime) - Math.abs(apptTime(b) - rxTime))[0];
  if (!match) return rx;
  return {
    ...rx,
    tokenNumber: match.token_number ?? match.tokenNumber ?? rx.tokenNumber,
    clinicId: String(match.clinic_id?._id || match.clinic_id || rx.clinicId || ''),
    consultationMode: match.consultation_mode || rx.consultationMode,
    complaint: rx.complaint || stripEmergencyTag(match.symptoms) || '',
  };
};

// One card per doctor: every prescription the same doctor wrote (first visit,
// follow-ups…) is kept together, newest visit first. The group carries the
// latest visit's fields so the card can show it, plus all `visits`.
const groupByDoctor = list => {
  const groups = new Map();
  list.forEach(rx => {
    const key = `${rx.kind}:${rx.doctorKey}`;
    groups.set(key, [...(groups.get(key) || []), rx]);
  });
  return [...groups.entries()].map(([key, visits]) => {
    const sorted = [...visits].sort((a, b) => visitTime(b) - visitTime(a));
    return { ...sorted[0], id: `doctor-${key}`, visits: sorted };
  });
};

const getSortTime = entry => {
  const value =
    entry.kind === 'psychiatrist' && entry.item
      ? entry.item.createdAt || entry.item.issuedAt
      : entry.date;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
};

const getDoctorInitials = (name = '') =>
  name
    .replace(/^dr\.?\s*/i, '')
    .split(' ')
    .filter(Boolean)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'DR';

const profilePhotoUri = person => {
  const photo = person?.profilePhoto || person?.profile_photo || person?.photo || person?.avatar || person?.image;
  const value = typeof photo === 'object' ? photo?.url || photo?.uri : photo;
  if (!value) return '';
  if (/^(https?:|file:|content:|data:)/i.test(String(value))) return String(value);
  return `${API_BASE_URL}${String(value).startsWith('/') ? '' : '/'}${value}`;
};

const dateKey = value => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return String(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};

const dateFromKey = key => {
  const [year, month, day] = String(key || '').split('-').map(Number);
  return year && month && day ? new Date(year, month - 1, day) : new Date();
};

const formatRangeDateKey = key => {
  const [year, month, day] = String(key || '').split('-');
  return year && month && day ? `${day}-${month}-${year}` : '';
};

const getDiagnosisReason = record => {
  const sourceItem = record?.sourceItem;
  const value = [
    record?.diagnosis,
    record?.reason,
    record?.visitReason,
    record?.complaint,
    record?.issue,
    record?.document?.diagnosis,
    sourceItem?.reason,
    sourceItem?.visitReason,
    sourceItem?.diagnosis,
    sourceItem?.complaint,
    sourceItem?.issue,
    sourceItem?.problem,
    sourceItem?.patientProblem,
  ].find(item => String(item || '').trim());
  return value || 'Consultation';
};

const SourceBadge = ({ kind }) => {
  const badge = SOURCE_BADGES[kind] || SOURCE_BADGES.doctor;
  return (
    <View style={[styles.sourceBadge, { backgroundColor: badge.bg }]}>
      <BadgeIcon badge={badge} size={11} color={badge.text} />
      <Text style={[styles.sourceBadgeText, { color: badge.text }]}>
        {badge.label}
      </Text>
    </View>
  );
};

const ProviderAvatar = ({ group, badge }) => {
  const [failed, setFailed] = useState(false);
  const photo = group.profilePhoto || profilePhotoUri(group.doctorProfile);
  return (
    <View style={[styles.doctorAvatar, { backgroundColor: badge.bg }]}>
      {!!photo && !failed ? (
        <Image
          source={{ uri: photo }}
          style={styles.doctorAvatarImage}
          onError={() => setFailed(true)}
          accessibilityLabel={`${group.doctorName} profile photo`}
        />
      ) : (
        <Text translate={false} style={[styles.doctorAvatarText, { color: badge.text }]}>
          {getDoctorInitials(group.doctorName)}
        </Text>
      )}
    </View>
  );
};

const getAuthHeaders = async () => {
  const token =
    (await AsyncStorage.getItem('accessToken')) ||
    (await AsyncStorage.getItem('token'));
  return {
    ...TUNNEL_HEADERS,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const PrescriptionScreen = () => {
  const [prescriptions, setPrescriptions] = useState([]);
  const [doctorPrescriptions, setDoctorPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingId, setUploadingId] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [viewingId, setViewingId] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  // Doctor / Psychiatrist switch (null = pick the side that has prescriptions).
  const [sourceTab, setSourceTab] = useState(null);
  const [openProviderRx, setOpenProviderRx] = useState(null);
  const [visitDateFilter, setVisitDateFilter] = useState('all');
  const [visitDateFrom, setVisitDateFrom] = useState('');
  const [visitDateTo, setVisitDateTo] = useState('');
  const [dateFilterMenuOpen, setDateFilterMenuOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState('single');
  const datePickerChainRef = useRef(false);
  const [openDoctorRx, setOpenDoctorRx] = useState(null);

  // The full-screen prescriptions have a green header under the status bar.
  // An Android Modal copies the status-bar icon colour from the screen at
  // the moment it opens, so switch to white icons first, open a frame later,
  // and restore the previous style when it closes.
  const statusBarEntryRef = useRef(null);
  const lightStatusBar = () => {
    if (!statusBarEntryRef.current) {
      statusBarEntryRef.current = StatusBar.pushStackEntry({
        barStyle: 'dark-content', // white status-bar strip above the green header
        animated: true,
      });
    }
  };
  const restoreStatusBar = useCallback(() => {
    if (statusBarEntryRef.current) {
      StatusBar.popStackEntry(statusBarEntryRef.current);
      statusBarEntryRef.current = null;
    }
  }, []);
  useEffect(() => restoreStatusBar, [restoreStatusBar]);
  const STATUS_BAR_SETTLE_MS = 80;
  const openDoctorPrescription = rx => {
    lightStatusBar();
    setTimeout(() => setOpenDoctorRx(rx), STATUS_BAR_SETTLE_MS);
  };
  const closeDoctorPrescription = () => {
    setOpenDoctorRx(null);
    restoreStatusBar();
  };
  const [previewPhotoUri, setPreviewPhotoUri] = useState('');

  const fetchPrescriptions = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    // Psychiatrist prescriptions (chat) and doctor prescriptions (written when
    // a consultation is completed) come from different APIs; one failing
    // must not hide the other.
    const [psychiatristResult, appointmentResult, issuersResult] = await Promise.allSettled([
      axiosInstance.get('/api/prescriptions/my'),
      axiosInstance.get('/api/appointments'),
      axiosInstance.get('/api/auth/counsellors'),
    ]);
    const issuerMap =
      issuersResult.status === 'fulfilled'
        ? toIssuerMap(issuersResult.value.data)
        : new Map();
    const myList =
      psychiatristResult.status === 'fulfilled'
        ? normalizeList(psychiatristResult.value.data)
        : [];
    const appointmentRecords = myList.filter(isAppointmentRecord);
    const chatList = myList.filter(item => !isAppointmentRecord(item));
    const isDoctorChat = item => chatPrescriptionKind(item, issuerMap) === 'doctor';
    const doctorChatList = chatList.filter(isDoctorChat).map(item => {
      const issuerId = String(item?.psychiatrist?.id || item?.psychiatrist?._id || item?.psychiatristId || '');
      return chatToDoctorPrescription(item, issuerMap.get(issuerId));
    });

    // What this load produced, saved for the next open (WhatsApp-style).
    const saved = { chat: null, doctor: null };
    const saveCopy = () => {
      if (saved.chat || saved.doctor) writeScreenCache('patient-prescriptions', saved);
    };

    if (psychiatristResult.status === 'fulfilled') {
      setLoadError('');
      saved.chat = chatList.filter(item => !isDoctorChat(item)).map(item => {
        const issuerId = String(item?.psychiatrist?.id || item?.psychiatrist?._id || item?.psychiatristId || '');
        const issuer = issuerMap.get(issuerId);
        return issuer ? { ...item, psychiatrist: { ...issuer, ...(item?.psychiatrist || {}) } } : item;
      });
      setPrescriptions(saved.chat);
    } else {
      const error = psychiatristResult.reason;
      setPrescriptions([]);
      setLoadError(
        error?.response?.status === 404
          ? ''
          : error?.response?.data?.message || 'Unable to load prescriptions.',
      );
    }

    if (appointmentResult.status === 'fulfilled') {
      const data = appointmentResult.value.data;
      const appointments = Array.isArray(data)
        ? data
        : data?.appointments || data?.data || [];
      // The same visit can come from both APIs: keep one card, filled from
      // the record the web shows.
      const webRecords = new Map(
        appointmentRecords.map(record => [appointmentRecordId(record), record]),
      );
      const doctorList = (Array.isArray(appointments) ? appointments : [])
        .map(appt => toDoctorPrescription(appt, issuerMap))
        .filter(Boolean)
        .map(rx => {
          const apiId = rx.id.replace(/^appointment-/, '');
          const record = webRecords.get(apiId);
          if (!record) return rx;
          webRecords.delete(apiId);
          return { ...rx, document: appointmentToDocument(record) };
        })
        .concat([...webRecords.values()].map(recordToDoctorPrescription))
        .concat(
          doctorChatList.map(rx =>
            linkChatToAppointment(rx, Array.isArray(appointments) ? appointments : []),
          ),
        );
      saved.doctor = groupByDoctor(doctorList);
      setDoctorPrescriptions(saved.doctor);
      saveCopy();
      // Fill in the clinic letterhead without holding up the list.
      attachClinics(doctorList)
        .then(withClinics => {
          saved.doctor = groupByDoctor(withClinics);
          setDoctorPrescriptions(saved.doctor);
          saveCopy();
        })
        .catch(() => {});
    } else {
      console.warn(
        'Doctor prescriptions could not be loaded:',
        appointmentResult.reason?.message,
      );
      setDoctorPrescriptions(
        groupByDoctor(appointmentRecords.map(recordToDoctorPrescription).concat(doctorChatList)),
      );
    }

    setLoading(false);
    setRefreshing(false);
  }, []);

  // The last saved lists show at once; the fetch then refreshes them quietly.
  useEffect(() => {
    let cancelled = false;
    readScreenCache('patient-prescriptions').then(cached => {
      if (cancelled) return;
      const hasCopy = Array.isArray(cached?.chat) || Array.isArray(cached?.doctor);
      if (hasCopy) {
        if (Array.isArray(cached.chat)) setPrescriptions(cached.chat);
        if (Array.isArray(cached.doctor)) setDoctorPrescriptions(cached.doctor);
        setLoading(false);
      }
      fetchPrescriptions(!hasCopy);
    });
    return () => { cancelled = true; };
  }, [fetchPrescriptions]);

  const viewPrescription = async item => {
    const id = getId(item);
    if (!hasPrescriptionPatientPhoto(item)) {
      setActionError(
        'Please upload your photo first to view this prescription.',
      );
      return;
    }
    setActionError('');
    setViewingId(id);
    try {
      let photoUri = toUrl(item?.patient?.photo);
      if (item?.hasPatientPhoto) {
        const headers = await getAuthHeaders();
        const destination = `${RNFS.CachesDirectoryPath}/prescription-patient-${id}.jpg`;
        const result = await RNFS.downloadFile({
          fromUrl: `${API_BASE_URL}/api/prescriptions/${id}/photo?t=${Date.now()}`,
          toFile: destination,
          headers,
        }).promise;
        if (result.statusCode === 200) photoUri = `file://${destination}`;
      }
      setPreviewPhotoUri(photoUri);
      // Green header → white status-bar icons (see lightStatusBar).
      lightStatusBar();
      await new Promise(resolve => setTimeout(resolve, STATUS_BAR_SETTLE_MS));
      setPreviewItem(item);
    } catch (error) {
      setActionError(error?.message || 'Unable to open prescription.');
    } finally {
      setViewingId(null);
    }
  };

  const uploadPhoto = async item => {
    const id = getId(item);
    if (!id) return;
    launchImageLibrary(
      {
        mediaType: 'photo',
        includeBase64: false,
        // The backend rejects photos over 3 MB; full-size camera photos are
        // usually bigger, so downscale before upload.
        maxWidth: 1280,
        maxHeight: 1280,
        quality: 0.7,
        selectionLimit: 1,
      },
      async response => {
        if (response.didCancel) return;
        const asset = response.assets?.[0];
        if (!asset?.uri) {
          Alert.alert('Photo', 'Unable to read selected photo.');
          return;
        }
        try {
          setUploadingId(id);
          const formData = new FormData();
          // Backend accepts only JPG/PNG/WebP; anything else is re-labelled as
          // JPEG (the picker re-encodes resized photos).
          const type = ['image/jpeg', 'image/png', 'image/webp'].includes(
            String(asset.type).toLowerCase(),
          )
            ? asset.type
            : 'image/jpeg';
          formData.append('photo', {
            uri: asset.uri,
            type,
            name: asset.fileName || `prescription-photo-${Date.now()}.jpg`,
          });
          await axiosInstance.post(`/api/prescriptions/${id}/photo`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            // Send the FormData as-is and allow time for the upload.
            transformRequest: data => data,
            timeout: 60000,
          });
          await fetchPrescriptions(false);
          setActionError('');
          Alert.alert(
            'Photo uploaded',
            'Your prescription photo was uploaded.',
          );
        } catch (error) {
          const message =
            error?.response?.data?.error ||
            error?.response?.data?.message ||
            (error?.response ? 'Please try again.' : error?.message) ||
            'Please try again.';
          setActionError(message);
          Alert.alert('Photo upload failed', message);
        } finally {
          setUploadingId(null);
        }
      },
    );
  };

  // Provider cards are intentionally summary-only. A card opens the complete
  // visit table; it never opens a prescription or exposes medicine details.
  const renderProviderCard = group => {
    const badge = SOURCE_BADGES[group.kind] || SOURCE_BADGES.doctor;
    const visits = group.visits?.length ? group.visits : [group];
    return (
      <TouchableOpacity
        key={group.id}
        activeOpacity={0.86}
        onPress={() => { setOpenProviderRx(group); setVisitDateFilter('all'); setVisitDateFrom(''); setVisitDateTo(''); setDateFilterMenuOpen(false); setDatePickerOpen(false); }}
        style={[styles.card, styles.cardCompact, styles.providerCard]}
        accessibilityRole="button"
        accessibilityLabel={`View ${group.doctorName} visit records`}
      >
        <View style={styles.cardHeader}>
          <ProviderAvatar group={group} badge={badge} />
          <View style={styles.cardTitleWrap}>
            <Text translate={false} style={[styles.cardTitle, styles.doctorNameText]} numberOfLines={1}>
              {group.doctorName}
            </Text>
            <Text translate={false} style={styles.cardMeta} numberOfLines={1}>
              {group.specialization || badge.label}
            </Text>
          </View>
          <SourceBadge kind={group.kind} />
        </View>
        <View style={styles.providerCardFooter}>
          <View style={styles.providerCardMeta}>
            <View style={styles.providerMetaItem}>
              <View style={styles.providerMetaText}>
                <Text style={styles.providerCardLabel}>Latest visit</Text>
                <Text style={styles.providerCardValue} numberOfLines={1}>{formatDate(group.date)}</Text>
              </View>
            </View>
            <View style={styles.providerMetaDivider} />
            <View style={styles.providerMetaItem}>
              <View style={styles.providerMetaText}>
                <Text style={styles.providerCardLabel}>Records</Text>
                <Text style={styles.providerCardValue}>{visits.length} {visits.length === 1 ? 'record' : 'records'}</Text>
              </View>
            </View>
          </View>
          <View style={styles.viewLink}>
            <Text style={styles.viewLinkText}>View Records</Text>
            <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // The table is the only place where a specific visit can be opened. This
  // removes the old Visit 1 / Visit 2 switcher from the prescription page.
  const renderProviderRecords = group => {
    const visits = group.visits?.length ? group.visits : [group];
    const visitDateOptions = [...new Set(visits.map(record => dateKey(record.date)).filter(Boolean))].sort();
    const pickerToday = new Date();
    const pickerFirstVisit = visitDateOptions.length
      ? dateFromKey(visitDateOptions[0])
      : pickerToday;
    const pickerLastVisit = visitDateOptions.length
      ? dateFromKey(visitDateOptions[visitDateOptions.length - 1])
      : pickerToday;
    // Keep the same comfortable browsing window as Appointments: five years
    // before the first record through the end of the year after the latest.
    const pickerMinDate = new Date(
      Math.min(pickerFirstVisit.getFullYear(), pickerToday.getFullYear()) - 5,
      0,
      1,
    );
    const pickerMaxDate = new Date(
      Math.max(pickerLastVisit.getFullYear(), pickerToday.getFullYear()) + 1,
      11,
      31,
    );
    const hasDateRange = Boolean(visitDateFrom || visitDateTo);
    const hasSingleDate = visitDateFilter !== 'all';
    const filteredVisits = !hasSingleDate && !hasDateRange
      ? visits
      : visits.filter(record => {
        const recordDate = dateKey(record.date);
        if (hasSingleDate && recordDate !== visitDateFilter) return false;
        if (visitDateFrom && recordDate < visitDateFrom) return false;
        if (visitDateTo && recordDate > visitDateTo) return false;
        return true;
      });
    const badge = SOURCE_BADGES[group.kind] || SOURCE_BADGES.doctor;
    const openVisitDatePicker = target => {
      datePickerChainRef.current = target === 'from';
      setDatePickerTarget(target);
      setDateFilterMenuOpen(false);
      setDatePickerOpen(true);
    };
    const handleVisitDatePicked = (event, selectedDate) => {
      if (event?.type !== 'set' || !selectedDate) {
        datePickerChainRef.current = false;
        return;
      }
      const selectedKey = dateKey(selectedDate);
      if (datePickerTarget === 'from') {
        setVisitDateFilter('all');
        setVisitDateFrom(selectedKey);
        if (visitDateTo && selectedKey > visitDateTo) setVisitDateTo('');
      } else if (datePickerTarget === 'to') {
        setVisitDateFilter('all');
        setVisitDateTo(selectedKey);
      } else {
        setVisitDateFrom('');
        setVisitDateTo('');
        setVisitDateFilter(selectedKey);
      }
    };
    const closeVisitDatePicker = () => {
      if (datePickerTarget === 'from' && datePickerChainRef.current) {
        datePickerChainRef.current = false;
        setDatePickerTarget('to');
        setDatePickerOpen(true);
        return;
      }
      datePickerChainRef.current = false;
      setDatePickerOpen(false);
    };
    const pickerValue = datePickerTarget === 'from'
      ? (visitDateFrom ? dateFromKey(visitDateFrom) : pickerFirstVisit)
      : datePickerTarget === 'to'
        ? (visitDateTo ? dateFromKey(visitDateTo) : pickerLastVisit)
        : (hasSingleDate ? dateFromKey(visitDateFilter) : pickerLastVisit);
    const pickerMinimumDate = datePickerTarget === 'to' && visitDateFrom
      ? dateFromKey(visitDateFrom)
      : pickerMinDate;
    return (
      <View style={styles.recordsPanel}>
        <View style={styles.recordsHeader}>
          <TouchableOpacity onPress={() => { setOpenProviderRx(null); setDateFilterMenuOpen(false); setDatePickerOpen(false); }} style={styles.recordsBack} hitSlop={8}>
            <Ionicons name="arrow-back" size={18} color="#006B2C" />
            <Text style={styles.recordsBackText}>All providers</Text>
          </TouchableOpacity>
          <View style={styles.recordsIdentity}>
            <ProviderAvatar group={group} badge={badge} />
            <View style={styles.cardTitleWrap}>
              <Text translate={false} style={styles.recordsTitle}>{group.doctorName}</Text>
              <Text translate={false} style={styles.cardMeta}>{visits.length} visit record{visits.length === 1 ? '' : 's'}</Text>
            </View>
            <SourceBadge kind={group.kind} />
          </View>
        </View>

        <View style={styles.recordsToolbar}>
          <View style={styles.recordsSectionCopy}>
            <Text style={styles.recordsSectionTitle}>Visit history</Text>
            <Text style={styles.recordsSectionSub}>
              {filteredVisits.length} of {visits.length} record{visits.length === 1 ? '' : 's'}
            </Text>
          </View>
          <View style={styles.dateFilterActions}>
            {(hasSingleDate || hasDateRange) && (
              <TouchableOpacity
                onPress={() => { setVisitDateFilter('all'); setVisitDateFrom(''); setVisitDateTo(''); setDateFilterMenuOpen(false); setDatePickerOpen(false); }}
                style={styles.dateFilterClearButton}
                accessibilityRole="button"
                accessibilityLabel="Clear date filters"
                hitSlop={5}
              >
                <Ionicons name="close-circle-outline" size={15} color="#B42318" />
                <Text style={styles.dateFilterClearButtonText}>Clear</Text>
              </TouchableOpacity>
            )}
            <View style={styles.dateFilterWrap}>
              <TouchableOpacity
                onPress={() => setDateFilterMenuOpen(open => !open)}
                style={[styles.dateFilterIconButton, (hasSingleDate || hasDateRange) && styles.dateFilterButtonActive]}
                accessibilityRole="button"
                accessibilityLabel="Filter visit dates"
                hitSlop={6}
              >
                <Ionicons name="filter-outline" size={17} color={(hasSingleDate || hasDateRange) ? '#006B2C' : '#475569'} />
                {(hasSingleDate || hasDateRange) && <View style={styles.dateFilterActiveDot} />}
              </TouchableOpacity>
              {dateFilterMenuOpen && (
                <View style={styles.dateFilterMenu}>
                <Text style={styles.dateFilterMenuTitle}>Filter visits</Text>
                <TouchableOpacity
                  onPress={() => openVisitDatePicker('single')}
                  style={styles.dateFilterMenuItem}
                >
                  <Ionicons name="calendar-number-outline" size={16} color="#006B2C" />
                  <View style={styles.dateFilterMenuDateCopy}>
                    <Text style={styles.dateFilterMenuText}>Select date</Text>
                    <Text translate={false} style={styles.dateFilterMenuValue} numberOfLines={1}>
                      {hasSingleDate ? formatRangeDateKey(visitDateFilter) : 'dd-mm-yyyy'}
                    </Text>
                  </View>
                  {hasSingleDate && <Ionicons name="checkmark" size={17} color="#006B2C" />}
                </TouchableOpacity>
                <View style={styles.dateFilterDivider} />
                <Text style={styles.dateFilterSectionLabel}>Date range</Text>
                <View style={styles.dateRangeRow}>
                  <TouchableOpacity
                    style={[styles.dateRangeField, !!visitDateFrom && styles.dateRangeFieldActive]}
                    onPress={() => { setVisitDateFilter('all'); openVisitDatePicker('from'); }}
                    accessibilityRole="button"
                    accessibilityLabel="From date"
                  >
                    <Text style={styles.dateRangeFieldLabel}>From</Text>
                    <Text translate={false} style={[styles.dateRangeFieldValue, !visitDateFrom && styles.dateRangeFieldPlaceholder]} numberOfLines={1}>
                      {visitDateFrom ? formatRangeDateKey(visitDateFrom) : 'dd-mm-yyyy'}
                    </Text>
                  </TouchableOpacity>
                  <Ionicons name="arrow-forward" size={14} color="#64748B" />
                  <TouchableOpacity
                    style={[styles.dateRangeField, !!visitDateTo && styles.dateRangeFieldActive]}
                    onPress={() => { setVisitDateFilter('all'); openVisitDatePicker('to'); }}
                    accessibilityRole="button"
                    accessibilityLabel="To date"
                  >
                    <Text style={styles.dateRangeFieldLabel}>To</Text>
                    <Text translate={false} style={[styles.dateRangeFieldValue, !visitDateTo && styles.dateRangeFieldPlaceholder]} numberOfLines={1}>
                      {visitDateTo ? formatRangeDateKey(visitDateTo) : 'dd-mm-yyyy'}
                    </Text>
                  </TouchableOpacity>
                </View>
                </View>
              )}
            </View>
          </View>
        </View>
        {datePickerOpen && (
          <DateOfBirthPicker
            key={datePickerTarget}
            title={datePickerTarget === 'from' ? 'From date' : datePickerTarget === 'to' ? 'To date' : 'Select date'}
            value={pickerValue}
            minimumDate={pickerMinimumDate}
            maximumDate={pickerMaxDate}
            accentColor="#006B2C"
            onChange={handleVisitDatePicked}
            onClose={closeVisitDatePicker}
          />
        )}
        <View style={styles.visitTable}>
            {filteredVisits.map((record, index) => {
              const sourceItem = record.sourceItem;
              const diagnosisText = getDiagnosisReason(record);
              const hasPhoto = sourceItem ? hasPrescriptionPatientPhoto(sourceItem) : true;
              const verificationStatus = record.verificationStatus || (hasPhoto ? 'pending' : 'photo_required');
              const needsPhoto = record.kind === 'psychiatrist' && sourceItem && !hasPhoto;
                const status = record.kind === 'psychiatrist'
                  ? (PHOTO_STATUS[verificationStatus] || PHOTO_STATUS.photo_required)
                  : { label: 'Completed', text: '#166534', bg: '#DCFCE7' };
              return (
                <View key={record.id} style={[styles.visitRecord, index > 0 && styles.visitRecordDivider]}>
                  <View style={styles.visitRecordTop}>
                    <View>
                      <Text style={styles.visitRecordLabel}>Visit date</Text>
                      <Text style={styles.visitDateText}>{formatDate(record.date)}</Text>
                    </View>
                    <View style={styles.visitStatusInline}>
                      <View style={[styles.visitStatusDot, { backgroundColor: status.text }]} />
                      <Text style={[styles.visitStatusText, { color: status.text }]}>{status.label}</Text>
                    </View>
                  </View>
                  <View style={styles.visitRecordBottom}>
                    <View style={styles.visitRecordReason}>
                      <Text style={styles.visitRecordLabel}>Diagnosis / reason</Text>
                      <Text translate={false} style={styles.visitRecordReasonText} numberOfLines={2} ellipsizeMode="tail">
                        {diagnosisText}
                      </Text>
                    </View>
                    {needsPhoto ? (
                      <TouchableOpacity
                        onPress={() => uploadPhoto(sourceItem)}
                        disabled={uploadingId === getId(sourceItem)}
                        style={styles.tableActionSecondary}
                      >
                        {uploadingId === getId(sourceItem) ? <ActivityIndicator size="small" color="#006B2C" /> : <Ionicons name="camera-outline" size={15} color="#006B2C" />}
                        <Text style={styles.tableActionSecondaryText}>Upload photo</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        onPress={() => sourceItem ? viewPrescription(sourceItem) : openDoctorPrescription(record)}
                        disabled={viewingId === getId(sourceItem)}
                        style={styles.tableActionTouch}
                      >
                        <View style={styles.tableAction}>
                          {viewingId === getId(sourceItem) ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.tableActionText}>View</Text>}
                          <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                        </View>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
            {!filteredVisits.length && (
              <View style={styles.noDateRow}>
                <Ionicons name="calendar-clear-outline" size={17} color="#94A3B8" />
                <Text style={styles.noDateText}>No visit found for this date.</Text>
              </View>
            )}
        </View>
      </View>
    );
  };

  const psychiatristRecords = prescriptions.map(chatToPsychiatristPrescription);
  const doctorRecords = doctorPrescriptions.flatMap(group => group.visits?.length ? group.visits : [group]);
  const allPrescriptions = groupByDoctor([...doctorRecords, ...psychiatristRecords])
    .sort((a, b) => getSortTime(b) - getSortTime(a));
  const visitCount = kind => allPrescriptions
    .filter(entry => entry.kind === kind)
    .reduce((total, entry) => total + (entry.visits?.length || 1), 0);
  const tabCounts = {
    doctor: visitCount('doctor'),
    psychiatrist: visitCount('psychiatrist'),
  };
  const totalVisitCount = tabCounts.doctor + tabCounts.psychiatrist;
  const activeSource =
    sourceTab || (tabCounts.doctor || !tabCounts.psychiatrist ? 'doctor' : 'psychiatrist');
  const visiblePrescriptions = allPrescriptions.filter(entry => entry.kind === activeSource);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#006B2C" />
        <Text style={styles.centerText}>Loading prescriptions...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Compact header card: icon, title + one-line subtitle, total count. */}
      <LinearGradient
        colors={PATIENT_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerDecoLg} />
        <View style={styles.headerDecoSm} />
        <View style={styles.headerIcon}>
          <Ionicons name="document-text" size={18} color="#FFFFFF" />
        </View>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>My Prescriptions</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Doctor & psychiatrist records
          </Text>
        </View>
        <View style={styles.headerCount}>
          <Text style={styles.headerCountValue}>{totalVisitCount}</Text>
          <Text style={styles.headerCountLabel}>
            {totalVisitCount === 1 ? 'record' : 'records'}
          </Text>
        </View>
      </LinearGradient>

      {/* Doctor | Psychiatrist source filter. It only changes the provider list. */}
      <View style={styles.switchWrap}>
        <View style={styles.switchTrack}>
          {['doctor', 'psychiatrist'].map(key => {
            const badge = SOURCE_BADGES[key];
            const active = activeSource === key;
            return (
              <TouchableOpacity
                key={key}
                activeOpacity={0.85}
                onPress={() => { setSourceTab(key); setOpenProviderRx(null); setVisitDateFilter('all'); setVisitDateFrom(''); setVisitDateTo(''); setDateFilterMenuOpen(false); setDatePickerOpen(false); }}
                style={[styles.switchItem, active && styles.switchItemActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <BadgeIcon badge={badge} size={16} color={active ? badge.text : '#64748B'} />
                <Text style={[styles.switchText, active && { color: badge.text }]} numberOfLines={1}>
                  {badge.label}
                </Text>
                <View style={[styles.switchCount, { backgroundColor: active ? badge.bg : '#E2E8F0' }]}>
                  <Text style={[styles.switchCountText, active && { color: badge.text }]}>
                    {tabCounts[key]}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchPrescriptions(false);
            }}
          />
        }
      >
        {!!actionError && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={20} color="#B91C1C" />
            <Text style={styles.errorText}>{actionError}</Text>
            <TouchableOpacity onPress={() => setActionError('')}>
              <Ionicons name="close" size={19} color="#B91C1C" />
            </TouchableOpacity>
          </View>
        )}
        {!!loadError && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={20} color="#B91C1C" />
            <Text style={styles.errorText}>{loadError}</Text>
            <TouchableOpacity onPress={() => fetchPrescriptions(true)}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}
        {visiblePrescriptions.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="document-text-outline" size={44} color="#94A3B8" />
            <Text style={styles.emptyTitle}>
              {activeSource === 'doctor'
                ? 'No doctor prescriptions yet'
                : 'No psychiatrist prescriptions yet'}
            </Text>
            <Text style={styles.emptyText}>
              {activeSource === 'doctor'
                ? 'Prescriptions from your doctor visits will appear here.'
                : 'Prescriptions from your psychiatrist will appear here.'}
            </Text>
          </View>
        ) : openProviderRx ? (
          renderProviderRecords(openProviderRx)
        ) : (
          visiblePrescriptions.map(renderProviderCard)
        )}
      </ScrollView>
      {!!previewItem && (
        <PrescriptionPreview
          item={previewItem}
          photoUri={previewPhotoUri}
          onClose={() => {
            setPreviewItem(null);
            setPreviewPhotoUri('');
            restoreStatusBar();
          }}
          showThemePicker={false}
          headerGradient={PATIENT_GRADIENT}
          profileSource="self"
        />
      )}
      {!!openDoctorRx && (
        <DoctorPrescriptionView
          rx={openDoctorRx}
          onClose={closeDoctorPrescription}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  switchWrap: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2 },
  switchTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    backgroundColor: '#EEF2F6',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  switchItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 11,
    paddingHorizontal: 8,
  },
  switchItemActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  switchText: { flexShrink: 1, fontSize: 13.5, fontWeight: '800', color: '#64748B' },
  switchCount: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  switchCountText: { fontSize: 11, fontWeight: '800', color: '#64748B' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
  },
  centerText: {
    marginTop: 10,
    fontSize: 14,
    color: '#64748B',
    fontWeight: '600',
  },
  header: {
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    overflow: 'hidden',
    shadowColor: '#006B2C',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  headerDecoLg: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    right: -30,
    top: -60,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  headerDecoSm: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
    left: -18,
    bottom: -30,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { color: '#FFFFFF', fontSize: 16.5, fontWeight: '800', letterSpacing: 0.2 },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  headerCount: {
    alignItems: 'center',
    minWidth: 52,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
  headerCountValue: { color: '#006B2C', fontSize: 16, fontWeight: '900', lineHeight: 19 },
  headerCountLabel: { color: '#4B7A5C', fontSize: 10, fontWeight: '700' },
  // A little room between the Doctor / Psychiatrist switch and the first card.
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 120 },
  listMetaTable: {
    flexDirection: 'row',
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F8FAFC',
  },
  listMetaCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
  },
  listMetaCellLast: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  listMetaLabel: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.35,
  },
  listMetaValue: {
    color: '#0F172A',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusChipText: { fontSize: 11.5, fontWeight: '800' },
  photoBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#B7E4C7',
    backgroundColor: '#FFFFFF',
  },
  photoBtnText: { color: '#006B2C', fontSize: 12, fontWeight: '800' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardDoctor: { borderLeftWidth: 4, borderLeftColor: '#01CE54' },
  cardPsychiatrist: { borderLeftWidth: 4, borderLeftColor: '#01CE54' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  cardCompact: { paddingVertical: 11, paddingHorizontal: 12, marginBottom: 10 },
  providerCard: {
    paddingBottom: 13,
    borderRadius: 16,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  doctorAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doctorAvatarImage: { width: '100%', height: '100%', borderRadius: 18 },
  doctorAvatarText: { fontSize: 13, fontWeight: '900' },
  doctorNameText: { fontSize: 15 },
  providerCardFooter: {
    gap: 12,
    marginTop: 16,
    paddingTop: 13,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  providerCardMeta: { flexDirection: 'row', alignItems: 'stretch', minWidth: 0 },
  providerMetaItem: { flex: 1, minWidth: 0, justifyContent: 'center' },
  providerMetaDivider: { width: 1, marginHorizontal: 14, backgroundColor: '#E2E8F0' },
  providerMetaText: { flex: 1, minWidth: 0 },
  providerCardLabel: {
    color: '#94A3B8',
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.35,
  },
  providerCardValue: { color: '#0F172A', fontSize: 13, fontWeight: '800', marginTop: 3 },
  recordsPanel: {
    marginBottom: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCEFE3',
  },
  recordsHeader: { gap: 12 },
  recordsBack: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  recordsBackText: { color: '#006B2C', fontSize: 12.5, fontWeight: '900' },
  recordsIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recordsTitle: { color: '#0F172A', fontSize: 16, fontWeight: '900' },
  recordsToolbar: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, marginTop: 18, marginBottom: 10, zIndex: 10 },
  recordsSectionCopy: { flex: 1 },
  recordsSectionTitle: { color: '#0F172A', fontSize: 15, fontWeight: '900' },
  recordsSectionSub: { color: '#94A3B8', fontSize: 11.5, fontWeight: '600', marginTop: 3 },
  dateFilters: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateFilterActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dateFilterClearButton: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1, borderColor: '#F2C5C2', backgroundColor: '#FFF8F7' },
  dateFilterClearButtonText: { color: '#B42318', fontSize: 11.5, fontWeight: '900' },
  dateFilterButton: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  dateFilterButtonActive: { borderColor: '#B7E4C7', backgroundColor: '#F0FDF4' },
  dateFilterText: { color: '#64748B', fontSize: 11.5, fontWeight: '800' },
  dateFilterTextActive: { color: '#006B2C' },
  dateFilterWrap: { position: 'relative', zIndex: 30 },
  dateFilterIconButton: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE5E0',
    backgroundColor: '#FFFFFF',
    shadowColor: '#14532D',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  dateFilterActiveDot: { position: 'absolute', top: 7, right: 7, width: 6, height: 6, borderRadius: 3, backgroundColor: '#01CE54' },
  dateFilterMenu: {
    position: 'absolute',
    top: 42,
    right: 0,
    width: 270,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCEFE3',
    backgroundColor: '#FFFFFF',
    shadowColor: '#14532D',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  dateFilterMenuTitle: { paddingHorizontal: 12, paddingVertical: 7, color: '#94A3B8', fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  dateFilterMenuItem: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 5 },
  dateFilterMenuText: { color: '#334155', fontSize: 12, lineHeight: 15, fontWeight: '800' },
  dateFilterMenuDateCopy: { flex: 1, minWidth: 0, justifyContent: 'center' },
  dateFilterMenuValue: { marginTop: 1, color: '#006B2C', fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  dateFilterDivider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 6 },
  dateFilterSectionLabel: { paddingHorizontal: 12, paddingVertical: 4, color: '#64748B', fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.35 },
  dateRangeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingTop: 4, paddingBottom: 6 },
  dateRangeField: { flex: 1, minHeight: 46, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
  dateRangeFieldActive: { borderColor: '#006B2C', backgroundColor: '#F0FDF4' },
  dateRangeFieldLabel: { color: '#64748B', fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  dateRangeFieldValue: { marginTop: 2, color: '#006B2C', fontSize: 12.5, fontWeight: '700' },
  dateRangeFieldPlaceholder: { color: '#94A3B8' },
  visitTable: { width: '100%', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, overflow: 'hidden' },
  visitRecord: { padding: 12, backgroundColor: '#FFFFFF' },
  visitRecordDivider: { borderTopWidth: 1, borderTopColor: '#EEF2F6' },
  visitRecordTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  visitRecordLabel: { color: '#94A3B8', fontSize: 9.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.35 },
  visitDateText: { color: '#0F172A', fontWeight: '800', lineHeight: 16 },
  visitStatusInline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  visitStatusDot: { width: 7, height: 7, borderRadius: 4 },
  visitStatusText: { fontSize: 10.5, fontWeight: '800', textAlign: 'center' },
  visitRecordBottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 13 },
  visitRecordReason: { flex: 1, minWidth: 0 },
  visitRecordReasonText: { color: '#334155', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 3 },
  noDateRow: { minHeight: 92, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#FFFFFF' },
  noDateText: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  tableActionTouch: { flexShrink: 0, borderRadius: 9, overflow: 'hidden' },
  tableAction: { minHeight: 34, minWidth: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#006B2C', borderWidth: 1, borderColor: '#005A25' },
  tableActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  tableActionSecondary: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1, borderColor: '#B7E4C7', backgroundColor: '#F0FDF4' },
  tableActionSecondaryText: { color: '#006B2C', fontSize: 11.5, fontWeight: '900' },
  doctorFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 9,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  footerInfo: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 },
  medCountWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  followUpChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  followUpChipText: { color: '#166534', fontSize: 11.5, fontWeight: '800' },
  medCount: { color: '#64748B', fontSize: 12, fontWeight: '700' },
  visitsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    backgroundColor: '#006B2C',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  visitsChipText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  viewLink: { width: '100%', minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#006B2C' },
  viewLinkText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900', letterSpacing: 0.15 },
  cardTitleWrap: { flex: 1 },
  cardTitle: { color: '#0F172A', fontSize: 16, fontWeight: '900' },
  cardMeta: { color: '#64748B', fontSize: 12, fontWeight: '600', marginTop: 2 },
  rejectionText: {
    color: '#B91C1C',
    backgroundColor: '#FEF2F2',
    padding: 9,
    borderRadius: 8,
    marginTop: 9,
    fontSize: 12,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  errorText: { flex: 1, color: '#991B1B', fontSize: 13, fontWeight: '700' },
  retryText: { color: '#006B2C', fontSize: 13, fontWeight: '900' },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    paddingHorizontal: 28,
  },
  emptyTitle: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '900',
    marginTop: 12,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 6,
  },
});

export default PrescriptionScreen;
