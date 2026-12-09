
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../../../../../components/TranslatedText';
import StarRating from '../../../../../../components/StarRating';
import axiosInstance from '../../../../../../axiosConfig';
import toImageUri from '../../../../../../utils/imageUri';
import { isPsychiatristSpecialization } from '../../../../../../components/common/PsychiatristDirectory';
import PATIENT from '../../../../../../theme/palette';

const GREEN = PATIENT.primary;
const GREEN_SOFT = '#E6F6EC';

const list = (value) => {
  if (Array.isArray(value)) return value.map((item) => String(item?.name || item || '').trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((item) => item.trim()).filter(Boolean);
  return [];
};

const locationText = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value.trim() === 'Online' ? '' : value.trim();
  return [value.city, value.state, value.country].filter(Boolean).join(', ');
};

const initials = (name = '') =>
  name.replace(/^dr\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'C';

const profileId = (person) => String(person?._id || person?.id || person?.counselorId || '');

const formatLastSeen = (value) => {
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return 'Offline';
  const diffMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (diffMinutes < 1) return 'Last seen just now';
  if (diffMinutes < 60) return `Last seen ${diffMinutes} min ago`;
  if (diffMinutes < 1440) return `Last seen ${Math.floor(diffMinutes / 60)} hr ago`;
  return `Last seen ${Math.floor(diffMinutes / 1440)} day${Math.floor(diffMinutes / 1440) === 1 ? '' : 's'} ago`;
};

export default function ConsultantProfileSheet({
  visible,
  consultant,
  online,
  blocked,
  onClose,
  onViewPhoto,
  onReport,
  onToggleBlock,
  onChatNow,
  onSchedule,
  isDoctor = false,
  scheduleLabel = 'Schedule Appointment',
  canChat = true,
  canSchedule = true,
}) {
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(null);
  const [loading, setLoading] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const id = profileId(consultant);

  useEffect(() => {
    if (!visible || !id) return undefined;
    let active = true;
    setLoading(!full || profileId(full) !== id);
    axiosInstance
      .get(`/api/auth/counsellors/${encodeURIComponent(id)}`, { timeout: 15000 })
      .then((response) => {
        const data = response.data?.counsellor || response.data?.counselor || response.data?.user || response.data?.data || response.data;
        if (active && data && typeof data === 'object') setFull({ ...data, _id: data._id || id });
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, id]);

  const person = { ...(consultant || {}), ...(full && profileId(full) === id ? full : {}) };
  const name = person.fullName || person.displayName || person.name || 'Consultant';
  const photo = toImageUri(person.profilePhoto) || toImageUri(person.avatar) || toImageUri(person.profilePhotoUrl) || '';
  const specializations = list(person.specialization || person.specializations || person.expertise);
  const isPsychiatrist = isPsychiatristSpecialization(person.specialization || person.specializations);
  const qualifications = list(person.qualification || person.education);
  const languages = list(person.languages);
  const experience = Number(person.experience || person.yearsOfExperience || 0);
  const rating = Number(person.rating ?? person.averageRating ?? 0);
  const ratingCount = Number(person.ratingCount ?? person.totalRatings ?? person.reviewsCount ?? 0);
  const sessions = Number(person.totalSessions || 0);
  const location = locationText(person.location) || locationText(person.locationData?.address);
  const about = String(person.aboutMe || person.bio || person.about || '').trim();
  const lastSeen = person.lastSeen || person.last_seen || null;

  useEffect(() => { setPhotoFailed(false); }, [photo]);

  const stats = [
    experience > 0 && { icon: 'briefcase-outline', value: `${experience} ${experience === 1 ? 'year' : 'years'}`, label: 'Experience' },
    sessions > 0 && { icon: 'chatbubbles-outline', value: String(sessions), label: 'Sessions' },
  ].filter(Boolean);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} accessibilityLabel="Close profile" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.handle} />
          <View style={styles.topBar}>
            <Text style={styles.topTitle}>{isDoctor ? 'Doctor profile' : 'Consultant profile'}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Ionicons name="close" size={24} color="#475569" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* Photo (tap for full screen), name, role and rating. */}
            <View style={styles.hero}>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={!photo || photoFailed}
                onPress={() => onViewPhoto?.(photo)}
                accessibilityLabel="View profile photo"
              >
                {photo && !photoFailed ? (
                  <Image source={{ uri: photo }} style={styles.avatar} onError={() => setPhotoFailed(true)} />
                ) : (
                  <View style={[styles.avatar, styles.avatarInitials]}>
                    <Text translate={false} style={styles.initialsText}>{initials(name)}</Text>
                  </View>
                )}
                <View style={[styles.onlineDot, online ? styles.dotOnline : styles.dotOffline]} />
              </TouchableOpacity>
              <Text translate={false} style={styles.name}>{name}</Text>
              <View style={styles.roleRow}>
                <View style={styles.roleChip}>
                  <Ionicons name="shield-checkmark" size={12} color={GREEN} />
                  <Text style={styles.roleText}>{isDoctor ? 'Doctor' : (isPsychiatrist ? 'Psychiatrist' : 'Counsellor')}</Text>
                </View>
              </View>
              {ratingCount > 0 && (
                <StarRating rating={rating} size={15} showValue style={styles.rating} />
              )}
              <Text style={[styles.statusText, online && styles.statusOnline]}>
                {online ? 'Online now' : formatLastSeen(lastSeen)}
              </Text>
            </View>

            {stats.length > 0 && (
              <View style={[styles.stats, stats.length === 1 && styles.statsSingle]}>
                {stats.map((stat) => (
                  <View key={stat.label} style={[styles.stat, stats.length === 1 && styles.statSingle]}>
                    <Ionicons name={stat.icon} size={18} color={GREEN} />
                    <Text translate={false} style={styles.statValue}>{stat.value}</Text>
                    <Text style={styles.statLabel}>{stat.label}</Text>
                  </View>
                ))}
              </View>
            )}

            {specializations.length > 0 && (
              <Section icon="ribbon-outline" title="Specialization">
                <View style={styles.chips}>
                  {specializations.map((item) => (
                    <View key={item} style={styles.chip}><Text translate={false} style={styles.chipText}>{item}</Text></View>
                  ))}
                </View>
              </Section>
            )}

            {qualifications.length > 0 && (
              <Section icon="school-outline" title="Qualification">
                <Text translate={false} style={styles.value}>{qualifications.join(', ')}</Text>
              </Section>
            )}

            {languages.length > 0 && (
              <Section icon="globe-outline" title="Languages">
                <View style={styles.chips}>
                  {languages.map((item) => (
                    <View key={item} style={[styles.chip, styles.chipNeutral]}><Text translate={false} style={styles.chipNeutralText}>{item}</Text></View>
                  ))}
                </View>
              </Section>
            )}

            {!!location && (
              <Section icon="location-outline" title="Location">
                <Text translate={false} style={styles.value}>{location}</Text>
              </Section>
            )}

            {!!about && (
              <Section icon="person-outline" title="About">
                <Text translate={false} style={styles.value}>{about}</Text>
              </Section>
            )}

            {loading && <ActivityIndicator color={GREEN} style={styles.loader} />}

            {/* Conversation safety is shown by the chat profile flow only. */}
            {(onReport || onToggleBlock) && (
              <View style={styles.safety}>
                <TouchableOpacity style={styles.safetyBtn} onPress={onReport} activeOpacity={0.85}>
                  <Ionicons name="flag-outline" size={17} color="#B45309" />
                  <Text style={[styles.safetyText, styles.reportText]}>Report</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.safetyBtn} onPress={onToggleBlock} activeOpacity={0.85}>
                  <Ionicons name={blocked ? 'lock-open-outline' : 'ban-outline'} size={17} color={blocked ? GREEN : '#DC2626'} />
                  <Text style={[styles.safetyText, blocked ? styles.unblockText : styles.blockText]}>{blocked ? 'Unblock' : 'Block'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
          {(onChatNow || onSchedule) && (
            <View style={styles.actionBar}>
              {onChatNow && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.chatBtn, !canChat && styles.actionBtnDisabled]}
                  onPress={onChatNow}
                  disabled={!canChat}
                  activeOpacity={0.85}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.actionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{canChat ? 'Chat Now' : 'Offline'}</Text>
                </TouchableOpacity>
              )}
              {onSchedule && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.scheduleBtn, !canSchedule && styles.actionBtnDisabled]}
                  onPress={onSchedule}
                  disabled={!canSchedule}
                  activeOpacity={0.85}
                >
                  <Ionicons name="calendar-outline" size={18} color={GREEN} />
                  <Text style={styles.scheduleBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{scheduleLabel}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Section({ icon, title, children }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={16} color={GREEN} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { maxHeight: '88%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  handle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginTop: 8 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 8, paddingBottom: 4 },
  topTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  body: { paddingHorizontal: 18, paddingBottom: 8 },

  hero: { alignItems: 'center', paddingTop: 6, paddingBottom: 14 },
  avatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: GREEN_SOFT },
  avatarInitials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 30, fontWeight: '800', color: GREEN },
  onlineDot: { position: 'absolute', right: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: '#FFFFFF' },
  name: { marginTop: 10, fontSize: 20, fontWeight: '800', color: '#0F172A', textAlign: 'center' },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: GREEN_SOFT },
  roleText: { fontSize: 12, fontWeight: '800', color: GREEN },
  statusText: { fontSize: 12, fontWeight: '700', color: '#64748B' },
  statusOnline: { color: '#16A34A' },
  rating: { marginTop: 8 },

  stats: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 12 },
  statsSingle: { alignSelf: 'center', width: '52%' },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 14, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  statSingle: { flex: 0, width: '100%' },
  statValue: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  statLabel: { fontSize: 11, color: '#64748B', fontWeight: '600' },

  section: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: '#334155' },
  value: { fontSize: 14, lineHeight: 21, color: '#1E293B' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, backgroundColor: GREEN_SOFT },
  chipText: { fontSize: 12.5, fontWeight: '700', color: GREEN },
  chipNeutral: { backgroundColor: '#F1F5F9' },
  chipNeutralText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  loader: { marginVertical: 10 },

  safety: { flexDirection: 'row', gap: 10, marginTop: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  safetyBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 12, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  safetyText: { fontSize: 14, fontWeight: '800' },
  reportText: { color: '#B45309' },
  blockText: { color: '#DC2626' },
  unblockText: { color: GREEN },
  dotOnline: { backgroundColor: '#22C55E' },
  dotOffline: { backgroundColor: '#94A3B8' },
  actionBar: { flexDirection: 'row', gap: 12, paddingHorizontal: 22, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  actionBtn: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 14 },
  chatBtn: { backgroundColor: GREEN },
  scheduleBtn: { backgroundColor: GREEN_SOFT, borderWidth: 1, borderColor: '#B7E5C5' },
  actionBtnDisabled: { opacity: 0.55 },
  actionBtnText: { flexShrink: 1, color: '#FFFFFF', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  scheduleBtnText: { flexShrink: 1, color: GREEN, fontSize: 13, fontWeight: '800', textAlign: 'center' },
});
