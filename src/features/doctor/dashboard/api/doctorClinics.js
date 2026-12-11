// Port of the web clinic calls (Calendar.jsx, ClinicAllView/ClinicPage.jsx,
// Setting/ClinicSetting/ClinicUpload.jsx):
//   GET  /api/clinics?doctor_id=<id>&role=doctor
//   POST /api/clinics  multipart { doctor_id, clinic_name, phone_number, location, fee?, clinic_photo? }
//   PATCH  /api/clinics/:id  multipart { clinic_name?, phone_number?, location?, fee?, clinic_photo? }
//   DELETE /api/clinics/:id
import axiosInstance, { API_BASE_URL } from '../../../../axiosConfig';
import { pickFirst } from './doctorAppointments';
import { formatPhoneNumber } from '../../../../utils/countryCodes';

export const unwrapApiArray = (payload) => {
  const candidates = [
    payload, payload?.data, payload?.data?.data, payload?.clinics, payload?.ranges, payload?.existingRanges,
    payload?.availability, payload?.availabilities, payload?.availableDates, payload?.data?.clinics,
    payload?.data?.ranges, payload?.data?.existingRanges, payload?.users, payload?.appointments,
    payload?.departments, payload?.data?.users, payload?.data?.appointments, payload?.data?.departments, payload?.results,
  ];
  return candidates.find(Array.isArray) || [];
};

// The fee the doctor set for this one clinic (0 = free there), or null when
// the clinic uses the common fee from their profile.
export const clinicFeeOf = (clinic) => {
  const saved = pickFirst(clinic?.fee, clinic?.consultation_fee, clinic?.consultationFee);
  const fee = Number(saved);
  return saved !== undefined && Number.isFinite(fee) && fee >= 0 ? fee : null;
};

const timeValue = (value) => {
  const match = String(value ?? '').match(/(\d{1,2}):(\d{2})/);
  if (!match) return '';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
    ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    : '';
};

const clinicTimeOf = (clinic, kind) => {
  const timings = pickFirst(clinic?.opd_timings, clinic?.opdTimings, clinic?.opening_hours, clinic?.openingHours, clinic?.timings);
  const value = kind === 'opening'
    ? pickFirst(clinic?.opening_time, clinic?.openingTime, clinic?.opening, timings?.opening_time, timings?.openingTime, timings?.opening, timings?.from, timings?.start)
    : pickFirst(clinic?.closing_time, clinic?.closingTime, clinic?.closing, timings?.closing_time, timings?.closingTime, timings?.closing, timings?.to, timings?.end);
  return timeValue(value);
};

// The clinic's `fee` field, same as the web's Clinic Settings / Edit Clinic.
// '' clears it so the clinic charges the profile fee again.
export const appendClinicFee = (formData, fee) => {
  formData.append('fee', fee === '' ? '' : String(Number(fee)));
};

export const normalizeClinic = (clinic, index = 0) => ({
  id: String(pickFirst(clinic._id, clinic.clinic_id, clinic.clinicId, clinic.id, clinic.hospital_id, index)),
  deleteId: pickFirst(clinic._id, clinic.clinic_id, clinic.clinicId, clinic.id, clinic.hospital_id, clinic.hospitalId, ''),
  name: pickFirst(clinic.clinic_name, clinic.clinicName, clinic.hospital_name, clinic.hospitalName, clinic.name, 'Unnamed Clinic'),
  location: pickFirst(clinic.location, clinic.address, clinic.clinic_address, clinic.hospital_address, 'Address not available'),
  phone: formatPhoneNumber(pickFirst(clinic.phone_number, clinic.phone, clinic.contact_number, ''), clinic.phoneCountryCode),
  photo: pickFirst(clinic.clinic_photo?.url, clinic.clinic_photo, clinic.photo?.url, clinic.photo, clinic.image, ''),
  logo: pickFirst(
    clinic.clinic_logo?.url,
    clinic.clinic_logo?.path,
    clinic.clinic_logo,
    clinic.clinicLogo?.url,
    clinic.clinicLogo?.path,
    clinic.clinicLogo,
    clinic.clinic_logo_url,
    clinic.clinicLogoUrl,
    clinic.logo_url,
    clinic.logoUrl,
    clinic.logo?.url,
    clinic.logo?.path,
    clinic.logo,
    '',
  ),
  doctorId: pickFirst(clinic.doctor_id, clinic.doctorId, clinic.doctor?.id, clinic.doctor?._id, ''),
  fee: clinicFeeOf(clinic),
  openingTime: clinicTimeOf(clinic, 'opening'),
  closingTime: clinicTimeOf(clinic, 'closing'),
  raw: clinic,
});

export const loadDoctorClinics = async (doctorId, role = 'doctor') => {
  const response = await axiosInstance.get('/api/clinics', { params: { doctor_id: doctorId, role } });
  return unwrapApiArray(response.data)
    .map(normalizeClinic)
    .filter((clinic) => !clinic.doctorId || String(clinic.doctorId) === String(doctorId));
};

// A clinic photo as an image URL: the server stores "/uploads/<file>".
const apiOrigin = API_BASE_URL.replace(/\/api\/?$/, '');
export const clinicPhotoUrl = (value) => {
  const source = value && typeof value === 'object'
    ? pickFirst(value.url, value.path, value.secure_url, value.location, '')
    : value;
  const path = String(source || '').trim().replace(/\\/g, '/');
  if (!path) return '';
  if (/^(https?:|data:|file:|content:)/.test(path)) return path;
  return `${apiOrigin}/${path.replace(/^\/+/, '')}`;
};

const photoPart = (photo) => {
  const type = photo.type || 'image/jpeg';
  return {
    uri: photo.uri,
    type,
    name: photo.fileName || `clinic-${Date.now()}.${(type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`,
  };
};

// Saves the edited name / phone / address / fee and, when one was picked, the
// new photo (the server keeps one clinic photo). `fee` '' clears the clinic's
// own fee so it charges the profile fee again. Resolves to the updated clinic.
export const updateClinic = async (clinicId, { name, phone, location, openingTime, closingTime, fee, photo, logo, removeLogo }) => {
  if (!clinicId) throw new Error('Clinic ID is required');
  const formData = new FormData();
  formData.append('clinic_name', name);
  formData.append('phone_number', phone || '');
  formData.append('location', location);
  formData.append('opening_time', openingTime || '');
  formData.append('closing_time', closingTime || '');
  if (fee !== undefined) appendClinicFee(formData, fee);
  if (photo?.uri) formData.append('clinic_photo', photoPart(photo));
  if (logo?.uri) formData.append('clinic_logo', photoPart(logo));
  if (removeLogo) formData.append('remove_logo', 'true');
  const response = await axiosInstance.patch(`/api/clinics/${encodeURIComponent(String(clinicId))}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    transformRequest: (data) => data,
    timeout: 60000,
  });
  const updated = response.data?.clinic || response.data?.data?.clinic || response.data?.data;
  return updated && typeof updated === 'object' ? normalizeClinic(updated) : null;
};

export const deleteClinicLogo = async (clinicId) => {
  if (!clinicId) throw new Error('Clinic ID is required');
  const id = encodeURIComponent(String(clinicId));
  let response;
  try {
    // The clinic API exposes a dedicated logo route. This also prevents a
    // logo delete from ever being interpreted as a full clinic delete.
    response = await axiosInstance.delete(`/api/clinics/${id}/logo`);
  } catch (err) {
    // Keep compatibility with the older Railway deployment, which accepted
    // the same operation through DELETE /api/clinics/:id?asset=logo.
    const status = err?.response?.status;
    if (status !== 404 && status !== 405) throw err;
    response = await axiosInstance.delete(`/api/clinics/${id}`, { params: { asset: 'logo' } });
  }
  const deleted = response.data?.clinic || response.data?.data?.clinic || response.data?.data;
  return deleted && typeof deleted === 'object' ? normalizeClinic(deleted) : null;
};

export const deleteDoctorClinic = async (clinicId) => {
  if (!clinicId) throw new Error('Clinic ID is required');
  return axiosInstance.delete(`/api/clinics/${clinicId}`);
};

const errorText = (err) => {
  const data = err?.response?.data;
  if (typeof data === 'string') return data;
  return data?.message || data?.error || err?.message || '';
};

// photo: { uri, type, fileName } from an image picker (optional).
// Resolves to the new clinic (or null) with `photoSkipped: true` when the
// server refused the photo and the clinic was saved without it.
export const createClinic = async (doctorId, { name, phone, location, openingTime, closingTime, fee, photo, logo }) => {
  const buildFormData = (withPhoto) => {
    const formData = new FormData();
    formData.append('doctor_id', String(doctorId));
    formData.append('clinic_name', name);
    formData.append('phone_number', phone || '');
    formData.append('location', location);
    formData.append('opening_time', openingTime || '');
    formData.append('closing_time', closingTime || '');
    if (fee !== undefined && fee !== '') appendClinicFee(formData, fee);
    if (withPhoto && photo?.uri) formData.append('clinic_photo', photoPart(photo));
    if (logo?.uri) formData.append('clinic_logo', photoPart(logo));
    return formData;
  };
  const post = (formData) => axiosInstance.post('/api/clinics', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    // Send the FormData as-is and allow time for the image upload.
    transformRequest: (data) => data,
    timeout: 60000,
  });

  let response;
  let photoSkipped = false;
  try {
    response = await post(buildFormData(true));
  } catch (err) {
    // A server that doesn't take the `clinic_photo` field answers multer's
    // "Unexpected field": still save the clinic, just without the photo.
    if (!photo?.uri || !/Unexpected (file )?field|LIMIT_UNEXPECTED_FILE/i.test(errorText(err))) throw err;
    console.warn('[clinic-upload] photo refused by server:', err?.response?.status, errorText(err).slice(0, 200));
    response = await post(buildFormData(false));
    photoSkipped = true;
  }
  const created = response.data?.clinic || response.data?.data?.clinic || response.data?.data || response.data;
  if (!created || typeof created !== 'object') return null;
  return { ...normalizeClinic(created), photoSkipped };
};
