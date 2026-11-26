import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import LinearGradient from 'react-native-linear-gradient';
import AppIcon from '../icons/AppIcon';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import { useDoctorBack } from '../useDoctorBack';
import { CLINICIAN_GRADIENT } from '../../../../theme/palette';
import axiosInstance from '../../../../axiosConfig';
import usePullToRefresh from '../../../../hooks/usePullToRefresh';
import DoctorEditProfileScreen from './DoctorEditProfileScreen';
import { formatPhoneNumber } from '../../../../utils/countryCodes';
import DoctorPrescriptionSignature from './DoctorPrescriptionSignature';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {
  getDoctorInitials,
  getDoctorPhotoUrl,
  getStoredDoctorUser,
  loadDoctorRatingSummary,
  saveDoctorUser,
} from '../api/doctorAppointments';

// Consultation mode may come back as a list, or as the JSON / comma text a
// multipart profile update saved it as.
const readModeList = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  const text = String(value || '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // plain text
  }
  return text.split(',').map((m) => m.trim()).filter(Boolean);
};

// The QR card opens from Settings → Profile QR (no button on this page).
export default function DoctorProfileScreen({ onBack }) {
  const { showToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => setPhotoFailed(false), [profile]);
  // Patients' average rating of this doctor (from completed appointments).
  const [rating, setRating] = useState({ average: 0, count: 0 });
  const ratingDoctorId = profile?._id || profile?.id;
  useEffect(() => {
    if (!ratingDoctorId) return undefined;
    let active = true;
    loadDoctorRatingSummary(ratingDoctorId)
      .then((summary) => { if (active) setRating(summary); })
      .catch(() => {});
    return () => { active = false; };
  }, [ratingDoctorId]);

  useDoctorBack(() => {
    if (!editing) return false;
    setEditing(false);
    return true;
  });

  const fetchProfile = useCallback(async () => {
    let storedProfile = null;
    try {
      setLoading(true);
      // Render the signed-in doctor's saved profile immediately, then replace
      // it with the latest server copy. The profile view therefore still opens
      // when the connection is slow or temporarily unavailable.
      const stored = await getStoredDoctorUser();
      storedProfile = stored?.user || stored?.data?.user || stored;
      if (storedProfile) setProfile(storedProfile);
      const { data } = await axiosInstance.get('/api/auth/me');
      const directProfile = data && (data._id || data.id) ? data : null;
      const liveProfile = data?.user || data?.data?.user || data?.doctor || data?.data?.doctor || directProfile;
      const nextProfile = liveProfile ? { ...(storedProfile || {}), ...liveProfile } : storedProfile;
      setProfile(nextProfile);
      // Keep the header / sidebar avatar in step with a photo changed here.
      saveDoctorUser(nextProfile).catch(() => {});
    } catch (error) {
      if (!storedProfile) showToast(error?.response?.data?.message || 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  // Pull down on the profile to reload it.
  const { refreshControl } = usePullToRefresh(fetchProfile);

  if (editing) {
    return (
      <DoctorEditProfileScreen
        profile={profile}
        onBack={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          fetchProfile();
        }}
      />
    );
  }

  if (loading && !profile) {
    return (
      <View style={s.screen}>
        <View style={s.header}>
          <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
            <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
          </Pressable>
          <Text style={s.title}>Doctor Profile</Text>
        </View>
        <View style={s.loadingWrap}>
          <ActivityIndicator color="#0D9488" />
        </View>
      </View>
    );
  }

  const specialization = Array.isArray(profile?.specialization) ? profile.specialization : [];
  const languages = Array.isArray(profile?.languages) ? profile.languages : [];
  const consultationMode = readModeList(profile?.consultationMode ?? profile?.consultation_mode);
  const displayName = profile?.fullName ? `Dr. ${profile.fullName}` : 'Doctor';
  const photoUrl = getDoctorPhotoUrl(profile);
  const phoneNumber = formatPhoneNumber(profile?.phoneNumber || profile?.phoneNum || profile?.phone, profile?.phoneCountryCode);
  const gender = profile?.gender ? String(profile.gender).charAt(0).toUpperCase() + String(profile.gender).slice(1) : '';

  // Same Google Maps search link as LocationPicker's "View on map": opens the
  // Maps app when installed, otherwise the browser. Uses coordinates when the
  // profile has them, else the saved address text.
  const openInMaps = () => {
    const lat = Number(profile?.latitude ?? profile?.location?.latitude ?? profile?.coordinates?.lat);
    const lng = Number(profile?.longitude ?? profile?.location?.longitude ?? profile?.coordinates?.lng);
    const address = typeof profile?.location === 'string' ? profile.location.trim() : '';
    const query = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? `${lat},${lng}` : address;
    if (!query) {
      showToast('Add your location in Edit Profile first');
      return;
    }
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`)
      .catch(() => showToast('Could not open Google Maps'));
  };
  const subtitle = specialization.length ? specialization.join(' · ') : (profile?.qualification || '');

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <Text style={s.title}>Doctor Profile</Text>
        <Pressable
          onPress={() => setEditing(true)}
          hitSlop={8}
          style={({ pressed }) => [s.editButton, pressed && s.editButtonPressed]}
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
        >
          <AppIcon name="pencil" size={14} color="#0D9488" strokeWidth={2.2} />
          <Text style={s.editLink}>Edit</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} refreshControl={refreshControl}>

        <View style={s.profileCard}>
          <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.banner} />
          <View style={s.profileBody}>
            {photoUrl && !photoFailed ? (
              <Image source={{ uri: photoUrl }} style={s.avatar} onError={() => setPhotoFailed(true)} />
            ) : (
              <View style={[s.avatar, s.avatarInitials]}>
                <Text translate={false} style={s.avatarInitialsText}>{getDoctorInitials(profile?.fullName)}</Text>
              </View>
            )}
            <Text translate={false} style={s.name}>{displayName}</Text>
            {/* One centred chip per specialization: joined into a single line
                they wrapped left-aligned with a stray "·" at the line end. */}
            {specialization.length ? (
              <View style={s.roleChips}>
                {specialization.map((tag) => (
                  <View key={tag} style={s.roleChip}>
                    <Text style={s.roleChipText} numberOfLines={1}>{tag}</Text>
                  </View>
                ))}
              </View>
            ) : (
              !!subtitle && <Text style={s.role}>{subtitle}</Text>
            )}
            {/* Shown once a patient has rated a completed appointment. */}
            {rating.count > 0 && (
              <View style={s.ratingRow}>
                <Ionicons name="star" size={15} color="#F59E0B" />
                <Text translate={false} style={s.ratingValue}>{rating.average.toFixed(1)}</Text>
              </View>
            )}
          </View>
        </View>

        <Section icon="user" label="Overview">
          <InfoRow label="Email" value={profile?.email || '—'} />
          <InfoRow label="Phone" value={phoneNumber || '—'} />
          <InfoRow label="Age" value={profile?.age != null ? `${profile.age} Years` : '—'} />
          <InfoRow label="Gender" value={gender || '—'} />
          <InfoRow label="Qualification" value={profile?.qualification || '—'} />
          <InfoRow label="Experience" value={profile?.experience != null ? `${profile.experience}+ Years` : '—'} />
          <InfoRow label="Language" value={languages.length ? languages.join(', ') : '—'} last />
        </Section>

        <DoctorPrescriptionSignature profile={profile} loading={loading} onSaved={setProfile} />

        <Section icon="pulse" label="Specialization">
          <View style={s.chipsRow}>
            {specialization.length ? (
              specialization.map((tag) => (
                <View key={tag} style={s.chip}><Text style={s.chipText}>{tag}</Text></View>
              ))
            ) : (
              <Text style={s.subLabel}>No specialization added yet</Text>
            )}
          </View>
        </Section>


        {consultationMode.length > 0 && (
          <Section icon="clock" label="Availability">
            <InfoRow label="Consultation Mode" value={consultationMode.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(', ')} last />
          </Section>
        )}

        <Section icon="pin" label="Location">
          <Text translate={false} style={s.subLabel}>{profile?.location || 'Not set'}</Text>
          {!!(profile?.address?.city || profile?.address?.state || profile?.address?.country) && (
            <Text translate={false} style={s.subLabel}>
              {[profile.address.city, profile.address.state, profile.address.country].filter(Boolean).join(', ')}
            </Text>
          )}
          <View style={s.mapPreview}>
            <AppIcon name="pin" size={22} color="#0D9488" strokeWidth={2} />
          </View>
          <Pressable onPress={openInMaps}>
            <Text style={s.mapLink}>View on Google Maps</Text>
          </Pressable>
        </Section>

        {!!profile?.aboutMe && (
          <Section icon="file" label="About">
            <Text translate="live" style={s.subLabel}>{profile.aboutMe}</Text>
          </Section>
        )}
      </ScrollView>
    </View>
  );
}

function Section({ icon, label, children }) {
  return (
    <View style={s.section}>
      <View style={s.sectionHeaderRow}>
        <AppIcon name={icon} size={15} color="#0D9488" strokeWidth={1.9} />
        <Text style={s.sectionLabel}>{label}</Text>
      </View>
      <View style={s.card}>{children}</View>
    </View>
  );
}

function InfoRow({ label, value, last }) {
  return (
    <View style={[s.infoRow, last && s.infoRowLast]}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text translate={false} style={s.infoValue}>{value}</Text>
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  header: { height: 62, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D8DFE9', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: '#0D9488' },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: '#B7ECE7', backgroundColor: '#F0FDFA' },
  editButtonPressed: { backgroundColor: '#CCFBF1' },
  editLink: { fontSize: 13, fontWeight: '800', color: '#0D9488' },
  content: { padding: 16, paddingBottom: 30 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  profileCard: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#C8D1DF', borderRadius: 14, overflow: 'hidden', marginBottom: 18, shadowColor: '#17243A', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  banner: { height: 64 },
  profileBody: { alignItems: 'center', paddingHorizontal: 16, paddingBottom: 18, marginTop: -34 },
  avatar: { width: 74, height: 74, borderRadius: 37, borderWidth: 3, borderColor: '#FFF', backgroundColor: '#DCFCFF' },
  avatarInitials: { backgroundColor: '#0D9488', alignItems: 'center', justifyContent: 'center' },
  avatarInitialsText: { fontSize: 26, fontWeight: '800', color: '#FFF' },
  name: { fontSize: 17, fontWeight: '800', color: '#17243A', marginTop: 10 },
  role: { fontSize: 12.5, color: '#667085', marginTop: 2, textAlign: 'center' },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 14, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' },
  ratingValue: { fontSize: 13.5, fontWeight: '800', color: '#92400E' },
  roleChips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 8 },
  roleChip: {
    backgroundColor: '#F0FDFA', borderColor: '#CCEFEA', borderRadius: 12, borderWidth: 1,
    maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 4,
  },
  roleChipText: { fontSize: 12, fontWeight: '600', color: '#0F766E' },

  section: { marginBottom: 18 },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 10, marginLeft: 2 },
  sectionLabel: { fontSize: 14, fontWeight: '700', color: '#17243A' },
  card: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#C8D1DF', borderRadius: 14, padding: 14, shadowColor: '#17243A', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EEF1F5' },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontSize: 13, color: '#667085', flexShrink: 0 },
  // Long values (qualification…) wrap inside the card, right-aligned.
  infoValue: { flex: 1, marginLeft: 16, textAlign: 'right', fontSize: 13, fontWeight: '700', color: '#17243A' },

  subLabel: { fontSize: 12.5, fontWeight: '700', color: '#344054', marginBottom: 8 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: '#B7ECE7', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#F0FDFA' },
  chipText: { fontSize: 11.5, fontWeight: '700', color: '#0D9488' },
  chipMuted: { borderWidth: 1, borderColor: '#E3E7EE', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#F8FAFD' },
  chipMutedText: { fontSize: 11.5, fontWeight: '700', color: '#526078' },

  availableBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#D9FAE8', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, marginTop: 12 },
  availableDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#16A36A' },
  availableText: { fontSize: 11.5, fontWeight: '700', color: '#139A5B' },

  mapPreview: { height: 110, borderRadius: 10, backgroundColor: '#E7EEF5', alignItems: 'center', justifyContent: 'center', marginTop: 4, marginBottom: 10 },
  mapLink: { fontSize: 13, fontWeight: '700', color: '#0D9488' },
});
