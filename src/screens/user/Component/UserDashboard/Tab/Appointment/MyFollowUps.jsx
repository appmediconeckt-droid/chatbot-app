import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../../../../components/TranslatedText';
import useLiveRefresh from '../../../../../../hooks/useLiveRefresh';
import { PATIENT } from '../../../../../../theme/palette';
import {
  fetchMyFollowUps,
  followUpApiError,
  followUpStatusLabel,
  formatFollowUpDate,
  isBookableFollowUp,
} from '../../../../../../services/followUps';
import DoctorBookingModal from './DoctorBookingModal';

const STATUS_COLORS = {
  pending: ['#FFF7ED', '#C2410C'],
  upcoming: ['#EFF6FF', '#1D4ED8'],
  due_today: ['#ECFDF5', '#047857'],
  booked: ['#EEF2FF', '#4338CA'],
  arrived: ['#F0FDFA', '#0F766E'],
  in_progress: ['#ECFEFF', '#0E7490'],
  completed: ['#F0FDF4', '#15803D'],
  missed: ['#FEF2F2', '#B91C1C'],
  cancelled: ['#F8FAFC', '#64748B'],
};

// Compact provider-scoped panel used inside the existing doctor appointment
// card. It deliberately has no doctor header of its own: the parent card is
// already the source of truth for that doctor.
export function ProviderFollowUpsCard({
  doctor,
  items = [],
  loading = false,
  error = '',
  period = 'All',
  onRetry,
  onAppointmentBooked,
}) {
  const [bookingFollowUp, setBookingFollowUp] = useState(null);
  const selectedDoctor = bookingFollowUp ? {
    ...(doctor || bookingFollowUp.doctor || {}),
    id: bookingFollowUp.doctorId,
    _id: bookingFollowUp.doctorId,
    name: bookingFollowUp.doctorName,
    fullName: bookingFollowUp.doctorName,
  } : null;

  return (
    <View style={s.embeddedSection}>
      <View style={s.embeddedHeader}>
        <View style={s.embeddedTitleIcon}>
          <Ionicons name="calendar-outline" size={15} color={PATIENT.primary} />
        </View>
        <View style={s.embeddedHeaderCopy}>
          <Text style={s.embeddedTitle}>My Follow-ups</Text>
          <Text style={s.embeddedSubtitle}>Care schedule from your doctor</Text>
        </View>
      </View>

      {loading ? (
        <View style={s.embeddedState}>
          <ActivityIndicator size="small" color={PATIENT.primary} />
          <Text style={s.embeddedStateText}>Loading follow-ups...</Text>
        </View>
      ) : error ? (
        <Pressable style={s.embeddedState} onPress={onRetry} accessibilityRole="button">
          <Ionicons name="alert-circle-outline" size={16} color="#B91C1C" />
          <Text style={s.embeddedErrorText} numberOfLines={2}>{error}</Text>
          <Text style={s.embeddedRetry}>Retry</Text>
        </Pressable>
      ) : items.length === 0 ? (
        <View style={s.embeddedState}>
          <Ionicons name="calendar-outline" size={16} color="#94A3B8" />
          <Text style={s.embeddedStateText}>
            {period === 'Upcoming'
              ? 'No upcoming follow-up from this doctor.'
              : period === 'Past'
                ? 'No past follow-up from this doctor.'
                : 'No follow-up plan from this doctor yet.'}
          </Text>
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.embeddedPlans}
          snapToInterval={268}
          decelerationRate="fast"
        >
          {items.map((item) => {
            const colors = STATUS_COLORS[item.status] || STATUS_COLORS.pending;
            const canBook = isBookableFollowUp(item) && !!item.clinicId;
            const isMissed = item.status === 'missed';
            return (
              <View key={String(item.id)} style={[s.embeddedPlan, isMissed && s.embeddedPlanMissed]}>
                <View style={s.embeddedPlanTop}>
                  <View style={s.embeddedDateRow}>
                    <Ionicons name={isMissed ? 'alert-circle-outline' : 'calendar-clear-outline'} size={14} color={isMissed ? colors[1] : PATIENT.primary} />
                    <Text style={s.embeddedDate} numberOfLines={1}>
                      {formatFollowUpDate(item.followUpDate)}
                      {item.followUpTime ? ` • ${item.followUpTime}` : ''}
                    </Text>
                  </View>
                  <View style={[s.embeddedStatus, { backgroundColor: colors[0] }]}>
                    <View style={[s.statusDot, { backgroundColor: colors[1] }]} />
                    <Text style={[s.embeddedStatusText, { color: colors[1] }]}>
                      {followUpStatusLabel(item.status)}
                    </Text>
                  </View>
                </View>
                <View style={s.embeddedReasonBlock}>
                  <View style={s.embeddedReasonLabelRow}>
                    <Ionicons name="document-text-outline" size={12} color="#64748B" />
                    <Text style={s.embeddedReasonLabel}>Doctor's instructions</Text>
                  </View>
                  <Text style={s.embeddedReason} numberOfLines={2}>{item.reason}</Text>
                </View>
                {isMissed && (
                  <View style={s.embeddedMissedNotice}>
                    <Ionicons name="information-circle-outline" size={14} color="#B91C1C" />
                    <View style={s.flex}>
                      <Text style={s.embeddedMissedTitle}>Follow-up missed</Text>
                      <Text style={s.embeddedMissedText}>Scheduled date passed. Contact your doctor for a new plan.</Text>
                    </View>
                  </View>
                )}
                {canBook && (
                  <Pressable
                    style={({ pressed }) => [s.embeddedBook, pressed && s.bookButtonPressed]}
                    onPress={() => setBookingFollowUp(item)}
                    accessibilityRole="button"
                  >
                    <Ionicons name="calendar-outline" size={14} color="#FFFFFF" />
                    <Text style={s.embeddedBookText}>Book follow-up</Text>
                    <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                  </Pressable>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      <DoctorBookingModal
        visible={!!bookingFollowUp}
        doctorData={selectedDoctor}
        initialClinicId={bookingFollowUp?.clinicId}
        initialFollowUp={bookingFollowUp}
        onClose={() => setBookingFollowUp(null)}
        onBooked={() => {
          setBookingFollowUp(null);
          onAppointmentBooked?.();
        }}
      />
    </View>
  );
}

export default function MyFollowUps({ onAppointmentBooked }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bookingFollowUp, setBookingFollowUp] = useState(null);

  const load = useCallback(async () => {
    try {
      const rows = await fetchMyFollowUps();
      setItems(rows);
      setError('');
    } catch (err) {
      setError(followUpApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Socket payloads are only invalidation signals. Always fetch fresh API data.
  // When socket is unavailable this hook falls back to a 30-second refresh.
  useLiveRefresh(load, ['followups:updated'], 30000, 60000);

  const selectedDoctor = bookingFollowUp ? {
    ...(bookingFollowUp.doctor || {}),
    id: bookingFollowUp.doctorId,
    _id: bookingFollowUp.doctorId,
    name: bookingFollowUp.doctorName,
    fullName: bookingFollowUp.doctorName,
  } : null;

  const doctorGroups = useMemo(() => {
    const groups = new Map();
    items.forEach((item) => {
      const key = String(item.doctorId || item.doctorName || 'doctor');
      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          doctorName: item.doctorName,
          specialization: item.doctor?.specialization || '',
          clinicName: item.clinicName || '',
          followUps: [],
        });
      }
      const group = groups.get(key);
      if (!group.clinicName && item.clinicName) group.clinicName = item.clinicName;
      group.followUps.push(item);
    });
    return Array.from(groups.values());
  }, [items]);

  if (loading) {
    return (
      <View style={s.section}>
        <View style={s.titleRow}><Text style={s.title}>My Follow-ups</Text></View>
        <View style={s.loading}><ActivityIndicator color={PATIENT.primary} /><Text style={s.muted}>Loading follow-ups...</Text></View>
      </View>
    );
  }

  return (
    <View style={s.section}>
      <View style={s.titleRow}>
        <View>
          <Text style={s.title}>My Follow-ups</Text>
          <Text style={s.subtitle}>Your care plans and appointment dates</Text>
        </View>
      </View>

      {!!error && (
        <View style={s.errorBox}>
          <Text style={s.errorText}>{error}</Text>
          <Pressable onPress={() => { setLoading(true); load(); }}><Text style={s.retry}>Retry</Text></Pressable>
        </View>
      )}

      {!error && !items.length ? (
        <View style={s.empty}>
          <View style={s.emptyIcon}>
            <Ionicons name="calendar-outline" size={23} color={PATIENT.primary} />
          </View>
          <View style={s.emptyCopy}>
            <Text style={s.emptyTitle}>No follow-ups yet</Text>
            <Text style={s.emptyText}>Your doctor’s follow-up plans will appear here.</Text>
          </View>
        </View>
      ) : (
        <View style={s.groups}>
          {doctorGroups.map((group) => (
            <View key={group.id} style={s.doctorCard}>
              <View style={s.doctorHeader}>
                <View style={s.doctorIcon}>
                  <Ionicons name="medkit-outline" size={20} color={PATIENT.primary} />
                </View>
                <View style={s.flex}>
                  <Text style={s.doctorName} numberOfLines={1}>{group.doctorName}</Text>
                  <Text style={s.doctorMeta} numberOfLines={1}>
                    {[group.specialization, group.clinicName].filter(Boolean).join(' • ') || 'Your assigned doctor'}
                  </Text>
                </View>
                <View style={s.planCount}>
                  <Text style={s.planCountText}>{group.followUps.length}</Text>
                  <Text style={s.planCountLabel}>{group.followUps.length === 1 ? 'PLAN' : 'PLANS'}</Text>
                </View>
              </View>

              <View style={s.followUpList}>
                {group.followUps.map((item) => {
                  const colors = STATUS_COLORS[item.status] || STATUS_COLORS.pending;
                  const canBook = isBookableFollowUp(item) && !!item.clinicId;
                  const isMissed = item.status === 'missed';
                  return (
                    <View
                      key={String(item.id)}
                      style={[s.followUpItem, isMissed && s.followUpItemMissed]}
                    >
                      <View style={s.followUpTop}>
                        <View style={s.dateBlock}>
                          <View style={[s.dateIcon, isMissed && s.dateIconMissed]}>
                            <Ionicons name={isMissed ? 'alert-circle-outline' : 'calendar-clear-outline'} size={16} color={isMissed ? colors[1] : PATIENT.primary} />
                          </View>
                          <View style={s.flex}>
                            <Text style={s.dateLabel}>SCHEDULED FOR</Text>
                            <Text style={s.infoText}>
                              {formatFollowUpDate(item.followUpDate)}
                              {item.followUpTime ? ` • ${item.followUpTime}` : ''}
                            </Text>
                          </View>
                        </View>
                        <View style={[s.status, { backgroundColor: colors[0] }]}>
                          <View style={[s.statusDot, { backgroundColor: colors[1] }]} />
                          <Text style={[s.statusText, { color: colors[1] }]}>{followUpStatusLabel(item.status)}</Text>
                        </View>
                      </View>

                      <View style={[s.planBox, isMissed && s.planBoxMissed]}>
                        <View style={s.planLabelRow}>
                          <Ionicons name="document-text-outline" size={13} color="#64748B" />
                          <Text style={s.planLabel}>Doctor’s instructions</Text>
                        </View>
                        <Text style={s.reason}>{item.reason}</Text>
                      </View>

                      {isMissed && (
                        <View style={s.missedNotice}>
                          <View style={s.missedNoticeIcon}>
                            <Ionicons name="information-circle-outline" size={16} color="#B91C1C" />
                          </View>
                          <View style={s.flex}>
                            <Text style={s.missedNoticeTitle}>Follow-up missed</Text>
                            <Text style={s.missedNoticeText}>This scheduled date has passed. Contact your doctor if you need a new follow-up plan.</Text>
                          </View>
                        </View>
                      )}

                      {!!item.clinicName && item.clinicName !== group.clinicName && (
                        <View style={s.clinicRow}>
                          <Ionicons name="business-outline" size={13} color="#64748B" />
                          <Text style={s.clinic} numberOfLines={1}>{item.clinicName}</Text>
                        </View>
                      )}

                      {canBook && (
                        <Pressable
                          style={({ pressed }) => [s.bookButton, pressed && s.bookButtonPressed]}
                          onPress={() => setBookingFollowUp(item)}
                          accessibilityRole="button"
                        >
                          <Ionicons name="calendar-outline" size={16} color="#FFFFFF" />
                          <Text style={s.bookText}>Book appointment</Text>
                          <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      )}

      <DoctorBookingModal
        visible={!!bookingFollowUp}
        doctorData={selectedDoctor}
        initialClinicId={bookingFollowUp?.clinicId}
        initialFollowUp={bookingFollowUp}
        onClose={() => setBookingFollowUp(null)}
        onBooked={() => {
          load();
          onAppointmentBooked?.();
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  embeddedSection: { width: '100%', marginTop: 15 },
  embeddedHeader: { minHeight: 36, flexDirection: 'row', alignItems: 'center', marginBottom: 9 },
  embeddedTitleIcon: { width: 29, height: 29, borderRadius: 10, backgroundColor: '#EAF6EE', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  embeddedHeaderCopy: { flex: 1 },
  embeddedTitle: { fontSize: 13.5, fontWeight: '800', color: '#1E293B' },
  embeddedSubtitle: { marginTop: 2, fontSize: 9.5, color: '#789087' },
  embeddedState: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  embeddedStateText: { flex: 1, fontSize: 10.5, lineHeight: 15, color: '#64748B' },
  embeddedErrorText: { flex: 1, fontSize: 10.5, lineHeight: 15, color: '#991B1B' },
  embeddedRetry: { fontSize: 10.5, fontWeight: '800', color: PATIENT.primary },
  embeddedPlans: { gap: 10, paddingRight: 4, paddingBottom: 3 },
  embeddedPlan: { width: 280, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: '#DCE6E0', backgroundColor: '#FFFFFF', shadowColor: '#0F2D20', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 5, elevation: 1 },
  embeddedPlanMissed: { borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', shadowColor: '#0F172A', shadowOpacity: 0.03, elevation: 1 },
  embeddedPlanTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  embeddedDateRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  embeddedDate: { flex: 1, fontSize: 11, fontWeight: '700', color: '#334155' },
  embeddedStatus: { maxWidth: 96, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 999 },
  embeddedStatusText: { fontSize: 8.5, fontWeight: '800' },
  embeddedReasonBlock: { marginTop: 7, padding: 8, borderRadius: 10, backgroundColor: '#F8FAF9' },
  embeddedReasonLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  embeddedReasonLabel: { fontSize: 9, fontWeight: '800', color: '#64748B' },
  embeddedReason: { marginTop: 4, fontSize: 11, lineHeight: 16, color: '#334155' },
  embeddedMissedNotice: { marginTop: 7, flexDirection: 'row', alignItems: 'flex-start', gap: 6, padding: 7, borderRadius: 9, backgroundColor: '#F8FAFC' },
  embeddedMissedTitle: { fontSize: 9.5, fontWeight: '800', color: '#475569' },
  embeddedMissedText: { flex: 1, fontSize: 9.5, lineHeight: 14, color: '#64748B' },
  embeddedBook: { minHeight: 34, marginTop: 9, paddingHorizontal: 10, borderRadius: 9, backgroundColor: PATIENT.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  embeddedBookText: { flex: 1, textAlign: 'center', fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' },
  section: { marginBottom: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11 },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  subtitle: { marginTop: 3, fontSize: 12, color: '#64748B' },
  loading: { minHeight: 78, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DDE7E2', borderRadius: 16, backgroundColor: '#FFFFFF' },
  muted: { fontSize: 12, color: '#64748B' },
  errorBox: { padding: 12, gap: 7, borderRadius: 13, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2' },
  errorText: { fontSize: 12, color: '#991B1B' },
  retry: { fontSize: 12, fontWeight: '800', color: PATIENT.primary },
  empty: { minHeight: 82, flexDirection: 'row', gap: 11, alignItems: 'center', borderRadius: 16, borderWidth: 1, borderColor: '#DDE7E2', backgroundColor: '#FFFFFF', paddingHorizontal: 14 },
  emptyIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: PATIENT.backgroundTint },
  emptyCopy: { flex: 1 },
  emptyTitle: { fontSize: 13.5, fontWeight: '700', color: '#1E293B' },
  emptyText: { marginTop: 2, fontSize: 11.5, lineHeight: 16, color: '#64748B' },
  groups: { gap: 12 },
  doctorCard: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: '#D8E7DF', backgroundColor: '#FFFFFF', shadowColor: '#0F2D20', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
  doctorHeader: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#F5FBF7', borderBottomWidth: 1, borderBottomColor: '#E2EEE7' },
  doctorIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: '#E4F5EA', borderWidth: 1, borderColor: '#D1EADC', alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0 },
  doctorName: { fontSize: 14.5, fontWeight: '800', color: '#172033' },
  doctorMeta: { marginTop: 2, fontSize: 11, color: '#64748B' },
  planCount: { minWidth: 43, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7, paddingVertical: 5, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D6E8DD' },
  planCountText: { fontSize: 14, lineHeight: 16, fontWeight: '800', color: PATIENT.primary },
  planCountLabel: { marginTop: 1, fontSize: 7.5, fontWeight: '800', letterSpacing: 0.5, color: '#789087' },
  followUpList: { paddingHorizontal: 13, paddingVertical: 9, gap: 10 },
  followUpItem: { padding: 12, borderWidth: 1, borderColor: '#E8EEEB', borderRadius: 14, backgroundColor: '#FFFFFF', shadowColor: '#0F172A', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.03, shadowRadius: 5, elevation: 1 },
  followUpItemMissed: { backgroundColor: '#FCFDFC', borderColor: '#E2E8F0' },
  followUpTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dateBlock: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: PATIENT.backgroundTint, alignItems: 'center', justifyContent: 'center' },
  dateIconMissed: { backgroundColor: '#F8FAFC' },
  dateLabel: { fontSize: 8.5, lineHeight: 11, fontWeight: '800', letterSpacing: 0.6, color: '#94A3B8' },
  infoText: { marginTop: 2, fontSize: 12.5, fontWeight: '700', color: '#334155' },
  status: { maxWidth: 104, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999 },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusText: { fontSize: 9.5, fontWeight: '800' },
  planBox: { marginTop: 11, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 11, backgroundColor: '#F8FAF9', borderLeftWidth: 3, borderLeftColor: '#9FD5B4' },
  planBoxMissed: { backgroundColor: '#F8FAF9', borderLeftWidth: 0 },
  planLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  planLabel: { fontSize: 9.5, fontWeight: '700', color: '#64748B' },
  reason: { marginTop: 3, fontSize: 12, lineHeight: 17, color: '#334155' },
  missedNotice: { marginTop: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 11, backgroundColor: '#F8FAFC' },
  missedNoticeIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F6' },
  missedNoticeTitle: { fontSize: 11.5, fontWeight: '800', color: '#475569' },
  missedNoticeText: { marginTop: 2, fontSize: 10.5, lineHeight: 15, color: '#64748B' },
  clinicRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  clinic: { flex: 1, fontSize: 10.5, color: '#64748B' },
  bookButton: { marginTop: 11, minHeight: 40, borderRadius: 11, backgroundColor: PATIENT.primary, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  bookButtonPressed: { opacity: 0.86 },
  bookText: { flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
});
