import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, NativeModules, Platform, Pressable, ScrollView, Share, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import RNFS from 'react-native-fs';
import { saveQrCard } from '../../../../utils/saveQrImage';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import QrCardPreview from './QrCardPreview';
import ShareTargetSheet from './ShareTargetSheet';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import { CLINICIAN_GRADIENT } from '../../../../theme/palette';
import axiosInstance from '../../../../axiosConfig';
import { PUBLIC_WEB_APP_URL } from '../../../../config';
import { getDoctorInitials, getDoctorPhotoUrl, getStoredDoctorUser, pickFirst } from '../api/doctorAppointments';
import { formatPhoneNumber } from '../../../../utils/countryCodes';

const publicUrl = (url) => {
  const value = String(url || '');
  const match = /^https?:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2)(?::\d+)?(\/.*)?$/i.exec(value);
  return match ? `${PUBLIC_WEB_APP_URL.replace(/\/+$/, '')}${match[1] || ''}` : value;
};

const textOf = (value) => {
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string' || typeof v === 'number').join(', ');
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
};

// Same patient-facing fields as the web's publicDoctorProfile().
const toPublicProfile = (data = {}, fallback = {}) => {
  const src = data.user || data.profile || data.doctor || data;
  const read = (...keys) => keys.map((k) => textOf(src[k]) || textOf(fallback[k])).find(Boolean) || '';
  return {
    name: read('full_name', 'fullName', 'name'),
    speciality: read('speciality', 'specialization', 'primary_specialties'),
    email: read('email', 'email_address'),
    phone: formatPhoneNumber(read('contact_number', 'phoneNumber', 'phone_number', 'phone', 'mobile', 'contactNumber'), read('phoneCountryCode')),
    qualification: read('qualification', 'medical_degree'),
    clinic: read('clinic_name', 'primary_hospital', 'hospital_name'),
    photoUrl: getDoctorPhotoUrl(src) || getDoctorPhotoUrl(fallback),
  };
};

const PROFILE_QR_CARD_TEXT = {
  caption: 'Scan to view this doctor profile',
  hint: 'Open your phone camera or any QR scanner and point it at the code.',
  footer: 'Doctor profile · Powered by Humaeli',
};

export default function DoctorProfileCardQrScreen({ onBack }) {
  const { showToast } = useToast();
  const [profile, setProfile] = useState(null);
  const [qrSrc, setQrSrc] = useState('');
  const [profileLink, setProfileLink] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [qrError, setQrError] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [shareSheet, setShareSheet] = useState({ visible: false, loading: false, targets: [] });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setQrError(false);
    setPhotoFailed(false);
    try {
      const stored = (await getStoredDoctorUser()) || {};
      const user = stored.user || stored.data?.user || stored;
      const doctorId = pickFirst(user.doctor_id, user.doctorId, user.id, user._id, user.user_id, user.userId);
      if (!doctorId) throw new Error('Doctor ID not found. Please sign in again.');
      const me = await axiosInstance.get('/api/auth/me');
      const details = toPublicProfile(me.data?.data || me.data || {}, user);
      if (!details.name) throw new Error('Please complete your doctor profile before generating a QR.');
      setProfile(details);
      const qr = await axiosInstance.get(`/api/qr/doctors/${encodeURIComponent(doctorId)}/codes`);
      const codes = qr.data?.data || qr.data || {};
      setProfileLink(publicUrl(codes.profileQrUrl));
      setQrSrc(codes.profileQrCode || '');
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Unable to load doctor profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openProfile = () => {
    if (!profileLink) return;
    Linking.openURL(profileLink).catch(() => showToast('Could not open the profile link'));
  };

  const profileShareMessage = () => `Scan or open this link to view ${profile?.name}'s profile.\n${profileLink}`;

  const shareProfileLink = () => {
    if (!profileLink) return;
    Share.share({ title: profile?.name, message: profileShareMessage() }).catch(() => {});
  };

  const shareProfileQrTo = async (target) => {
    if (!profileLink || !String(qrSrc || '').includes(',')) {
      shareProfileLink();
      return;
    }
    const native = NativeModules.PdfFileOpener;
    const base64 = String(qrSrc).split(',')[1];
    if (Platform.OS !== 'android' || !native?.shareQrCard) {
      shareProfileLink();
      return;
    }
    try {
      const safeName = String(profile?.name || 'doctor').replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'doctor';
      const qrPath = `${RNFS.CachesDirectoryPath}/${safeName}-profile-qr-raw.png`;
      await RNFS.writeFile(qrPath, base64, 'base64');
      await native.shareQrCard({
        qrPath,
        brand: 'Humaeli',
        clinicName: profile?.name || 'Doctor Profile',
        doctorName: profile?.speciality || '',
        caption: PROFILE_QR_CARD_TEXT.caption,
        hint: PROFILE_QR_CARD_TEXT.hint,
        footer: PROFILE_QR_CARD_TEXT.footer,
        gradientFrom: CLINICIAN_GRADIENT[0],
        gradientTo: CLINICIAN_GRADIENT[1],
        fileName: `${safeName}-profile-qr`,
        title: 'Share profile QR',
        message: profileShareMessage(),
        targetPackage: target?.packageName || '',
        targetClass: target?.className || '',
      });
    } catch (err) {
      console.warn('Profile QR share error:', err?.message);
      if (target) showToast('Could not open that app. Try another one.');
      else shareProfileLink();
    }
  };

  const shareProfile = async () => {
    if (!profileLink) return;
    const native = NativeModules.PdfFileOpener;
    if (Platform.OS !== 'android' || !native?.getShareTargets || !String(qrSrc || '').includes(',')) {
      shareProfileQrTo(null);
      return;
    }
    setShareSheet({ visible: true, loading: true, targets: [] });
    try {
      const targets = await native.getShareTargets('image/png');
      setShareSheet({ visible: true, loading: false, targets: Array.isArray(targets) ? targets : [] });
    } catch (err) {
      console.warn('Profile share targets error:', err?.message);
      setShareSheet({ visible: false, loading: false, targets: [] });
      shareProfileQrTo(null);
    }
  };

  const closeShareSheet = () => setShareSheet((value) => ({ ...value, visible: false }));
  const pickShareTarget = (target) => { closeShareSheet(); shareProfileQrTo(target); };
  const shareViaSystemSheet = () => { closeShareSheet(); shareProfileQrTo(null); };

  // profileQrCode is a PNG data URL generated by the backend. Saved to
  // Downloads with a "Download complete" notification that opens it.
  const downloadQr = async () => {
    if (!String(qrSrc || '').includes(',')) return;
    const safeName = String(profile?.name || 'doctor').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    try {
      await saveQrCard(qrSrc, `${safeName}-profile-qr`, {
        brand: 'Humaeli',
        clinicName: profile?.name || 'Doctor Profile',
        doctorName: profile?.speciality || '',
        caption: PROFILE_QR_CARD_TEXT.caption,
        hint: PROFILE_QR_CARD_TEXT.hint,
        footer: PROFILE_QR_CARD_TEXT.footer,
        gradientFrom: CLINICIAN_GRADIENT[0],
        gradientTo: CLINICIAN_GRADIENT[1],
        message: profileShareMessage(),
      });
      showToast(Platform.OS === 'android' ? 'QR saved to Downloads' : 'QR saved');
    } catch (err) {
      showToast('Could not save QR. Please share the link instead.');
    }
  };

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <View style={s.flex}>
          <Text style={s.title}>Profile QR</Text>
          <Text style={s.subtitle}>Your permanent doctor profile QR</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={s.stateBox}>
            <ActivityIndicator color="#0D9488" />
            <Text style={s.stateText}>Loading doctor profile QR...</Text>
          </View>
        ) : error ? (
          <View style={s.stateBox}>
            <AppIcon name="warning" size={26} color="#D92D20" />
            <Text style={s.errorText}>{error}</Text>
            <Pressable onPress={load} style={s.retry}><Text style={s.retryText}>Retry</Text></Pressable>
          </View>
        ) : (
          <>
            <View style={s.card}>
              <View style={s.info}>
                {profile.photoUrl && !photoFailed ? (
                  <Image source={{ uri: profile.photoUrl }} style={s.avatar} onError={() => setPhotoFailed(true)} />
                ) : (
                  <View style={[s.avatar, s.avatarInitials]}>
                    <Text translate={false} style={s.avatarInitialsText}>{getDoctorInitials(profile.name)}</Text>
                  </View>
                )}
                <View style={s.flex}>
                  <Text translate={false} style={s.name} numberOfLines={2}>{profile.name}</Text>
                  {!!profile.speciality && <Text style={s.speciality} numberOfLines={2}>{profile.speciality}</Text>}
                </View>
              </View>
              <View style={s.rows}>
                <InfoRow icon="mail" label="Email" value={profile.email || 'Not provided'} />
                <InfoRow icon="phone" label="Phone" value={profile.phone || 'Not provided'} />
                {!!profile.qualification && <InfoRow icon="briefcase" label="Qualification" value={profile.qualification} />}
                {!!profile.clinic && <InfoRow icon="home" label="Clinic" value={profile.clinic} />}
              </View>

              <View style={s.qrBlock}>
                <View style={s.qrFrame}>
                  {qrError || !qrSrc ? (
                    <View style={s.qrMissing}>
                      <Text style={s.qrMissingText}>QR image could not load.</Text>
                      <Pressable onPress={load} hitSlop={6}><Text style={s.link}>Retry</Text></Pressable>
                    </View>
                  ) : (
                    <Image source={{ uri: qrSrc }} style={s.qrImage} resizeMode="contain" onError={() => setQrError(true)} />
                  )}
                </View>
                <Text style={s.scanText}>Scan for Doctor Profile</Text>
                <Pressable onPress={openProfile} disabled={!profileLink} hitSlop={6} style={s.viewProfile}>
                  <AppIcon name="eye" size={15} color="#0D9488" strokeWidth={2.2} />
                  <Text style={s.link}>View profile</Text>
                </Pressable>
              </View>
            </View>

            <Pressable onPress={downloadQr} disabled={!qrSrc} style={s.primaryWrap}>
              <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.primary}>
                <AppIcon name="download" size={16} color="#FFF" strokeWidth={2.2} />
                <Text style={s.primaryText}>Download QR</Text>
              </LinearGradient>
            </Pressable>
            <Pressable onPress={shareProfile} disabled={!profileLink || !qrSrc} style={s.outline}>
              <AppIcon name="send" size={15} color="#0F766E" strokeWidth={2.2} />
              <Text style={s.outlineText}>Share Profile QR</Text>
            </Pressable>

            <View style={s.note}>
              <AppIcon name="info" size={15} color="#0F766E" strokeWidth={2.2} />
              <Text style={s.noteText}>
                Your permanent doctor profile QR shows your latest profile and available clinics. Clinic changes do not require a new profile QR.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
      <ShareTargetSheet
        visible={shareSheet.visible}
        title="Share profile QR"
        preview={profile ? (
          <QrCardPreview
            width={150}
            qrUri={qrSrc}
            clinicName={profile.name || 'Doctor Profile'}
            doctorName={profile.speciality || ''}
            caption={PROFILE_QR_CARD_TEXT.caption}
            hint={PROFILE_QR_CARD_TEXT.hint}
            footer={PROFILE_QR_CARD_TEXT.footer}
            gradient={CLINICIAN_GRADIENT}
          />
        ) : null}
        loading={shareSheet.loading}
        targets={shareSheet.targets}
        onPick={pickShareTarget}
        onMore={shareViaSystemSheet}
        onClose={closeShareSheet}
      />
    </View>
  );
}

function InfoRow({ icon, label, value }) {
  return (
    <View style={s.row}>
      <AppIcon name={icon} size={15} color="#0D9488" strokeWidth={2} />
      <Text style={s.rowLabel}>{label}</Text>
      <Text translate={false} style={s.rowValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1, minWidth: 0 },
  header: { minHeight: 62, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D8DFE9', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, paddingVertical: 8 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontSize: 20, fontWeight: '800', color: '#0D9488' },
  subtitle: { fontSize: 12.5, color: '#667085', marginTop: 1 },
  content: { padding: 14, paddingBottom: 36 },
  stateBox: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  stateText: { fontSize: 14, color: '#526078' },
  errorText: { fontSize: 14, color: '#B42318', textAlign: 'center', paddingHorizontal: 20 },
  retry: { marginTop: 4, paddingHorizontal: 22, height: 40, borderRadius: 20, backgroundColor: '#0D9488', alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  card: { backgroundColor: '#FFF', borderRadius: 18, borderWidth: 1, borderColor: '#CCEDE8', padding: 16, shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#E6FBF8' },
  avatarInitials: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0D9488' },
  avatarInitialsText: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
  name: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  speciality: { fontSize: 13, fontWeight: '600', color: '#0F766E', marginTop: 2 },
  rows: { marginTop: 14, borderTopWidth: 1, borderTopColor: '#EEF3F2', paddingTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  rowLabel: { width: 92, fontSize: 13, color: '#667085' },
  rowValue: { flex: 1, fontSize: 13.5, fontWeight: '600', color: '#1F2937' },
  qrBlock: { alignItems: 'center', marginTop: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#EEF3F2' },
  qrFrame: { width: 214, height: 214, borderRadius: 16, borderWidth: 2, borderColor: '#99E4D8', backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  qrImage: { width: 194, height: 194 },
  qrMissing: { alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  qrMissingText: { fontSize: 13, color: '#B42318', textAlign: 'center' },
  scanText: { fontSize: 14, fontWeight: '700', color: '#17243A', marginTop: 12 },
  viewProfile: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingVertical: 4 },
  link: { fontSize: 14, fontWeight: '700', color: '#0D9488' },
  primaryWrap: { marginTop: 16, borderRadius: 12 },
  primary: { height: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryText: { fontSize: 15, fontWeight: '800', color: '#FFF' },
  outline: { marginTop: 10, height: 46, borderRadius: 12, borderWidth: 1, borderColor: '#99E4D8', backgroundColor: '#F0FDFA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  outlineText: { fontSize: 14.5, fontWeight: '700', color: '#0F766E' },
  note: { flexDirection: 'row', gap: 8, marginTop: 16, padding: 12, borderRadius: 12, backgroundColor: '#E6F7F5' },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: '#134E4A' },
});
