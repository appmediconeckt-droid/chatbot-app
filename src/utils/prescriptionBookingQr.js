
import RNFS from 'react-native-fs';
import axiosInstance from '../axiosConfig';
import { prescriptionThemeDataUri, prescriptionThemeOpacity } from './prescriptionFestivalThemes';

const requests = new Map();

const loadBookingQr = (doctorId) => {
  if (!requests.has(doctorId)) {
    const pending = Promise.resolve()
      .then(() => axiosInstance.get(`/api/auth/doctor-qr/${encodeURIComponent(doctorId)}`, { timeout: 15000 }))
      .then((response) => {
        const data = response?.data?.data;
        const qr = data?.profileQrCode || data?.doctorQrCode;
        if (typeof qr !== 'string' || !/^data:image\/png;base64,/i.test(qr)) throw new Error('Booking QR unavailable');
        return qr;
      })
      .catch((error) => { requests.delete(doctorId); throw error; });
    requests.set(doctorId, pending);
  }
  return requests.get(doctorId);
};

// Document data (appointmentToDocument shape) with `bookingQr` filled in.
export const withBookingQr = async (data = {}) => {
  // Consultant / psychiatrist prescriptions never carry a booking QR.
  if (data.variant === 'consultant') return { ...data, bookingQr: '' };
  if (data.bookingQr || !data.doctorId) return data;
  try {
    return { ...data, bookingQr: await loadBookingQr(data.doctorId) };
  } catch {
    return data;
  }
};

// The patient's uploaded photo as a data URI for the PDF (the native printer
// renders offline): a downloaded copy (file://…) is read as it is, a web
// address is downloaded first. '' when there is none or it can't be read.
const photoDataUri = async (uri) => {
  try {
    const value = String(uri || '');
    let path = '';
    if (/^file:/i.test(value)) path = value.replace(/^file:\/\//i, '');
    else if (value.startsWith('/')) path = value;
    else if (/^https?:/i.test(value)) {
      path = `${RNFS.CachesDirectoryPath}/rx-pdf-patient-photo.jpg`;
      const result = await RNFS.downloadFile({ fromUrl: value, toFile: path }).promise;
      if (result.statusCode !== 200) return '';
    } else if (/^data:image\//i.test(value)) return value;
    if (!path) return '';
    const base64 = await RNFS.readFile(path, 'base64');
    if (!base64) return '';
    const mime = base64.startsWith('iVBOR') ? 'image/png' : base64.startsWith('UklGR') ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${base64}`;
  } catch {
    return '';
  }
};

// Everything the PDF page embeds: the doctor's booking QR, or for a
// consultant page its festival theme background (as a data URI) and — once
// the consultant has verified it — the patient's uploaded photo in the
// letterhead's right-hand slot.
export const withPrescriptionPdfAssets = async (data = {}) => {
  const loaded = await withBookingQr(data);
  if (loaded.variant !== 'consultant') return loaded;
  const [themeImage, patientPhoto] = await Promise.all([
    prescriptionThemeDataUri(loaded.themeId),
    loaded.identityVerified === true && loaded.photoUri ? photoDataUri(loaded.photoUri) : '',
  ]);
  return {
    ...loaded,
    themeImage,
    themeOpacity: prescriptionThemeOpacity(loaded.themeId),
    patientPhoto,
  };
};
