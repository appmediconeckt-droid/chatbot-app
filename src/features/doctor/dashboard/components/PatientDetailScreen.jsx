// Patient visit history: the list of this patient's visits, with a date filter
// (pick one day to see that day's visits) and 10-per-page pagination. Opening a
// visit shows its details, where the recorded vitals can be viewed.
// The patient's profile (name, phone, blood group, age) is on the patient card
// already, so it is not repeated here.
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import { createDoctorStyles } from '../theme';
import DateOfBirthPicker from '../../../../components/common/DateOfBirthPicker';

const PAGE_SIZE = 10;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// The visit's day as YYYY-MM-DD in India time (matches how visits are dated).
const recordDayKey = (record) => {
  const at = Number(record?.sortKey);
  return Number.isFinite(at) && at > 0 ? new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10) : '';
};
const dayKeyToDate = (key) => new Date(`${key}T12:00:00`);
const dayKeyLabel = (key) => dayKeyToDate(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const todayKey = () => new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

export default function PatientDetailScreen({ patient, onBack, onVisitPress }) {
  const [page, setPage] = useState(1);
  const [dayKey, setDayKey] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const records = patient?.records || [];

  const filtered = useMemo(
    () => (dayKey ? records.filter((record) => recordDayKey(record) === dayKey) : records),
    [records, dayKey],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const first = filtered.length ? (safePage - 1) * PAGE_SIZE : 0;
  const pageRows = filtered.slice(first, first + PAGE_SIZE);

  // The calendar opens on the visit days only: from the earliest visit to
  // today (or the latest visit, if one is booked ahead).
  const dayKeys = records.map(recordDayKey).filter(Boolean).sort();
  const earliestKey = dayKeys[0] || todayKey();
  const latestKey = [todayKey(), dayKeys[dayKeys.length - 1] || todayKey()].sort().pop();
  const minimumDate = new Date(`${earliestKey}T00:00:00`);
  const maximumDate = new Date(`${latestKey}T23:59:59`);

  const changeDay = (key) => {
    setDayKey(key);
    setPage(1);
  };

  const onPickDay = (event, date) => {
    setPickerOpen(false);
    if (event?.type !== 'set' || !date) return;
    const d = new Date(date);
    changeDay(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  };

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8} accessibilityLabel="Back to Patients">
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <Text style={s.title}>Back to Patients</Text>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.sectionRow}>
          <AppIcon name="calendar" size={16} color="#0D9488" />
          <Text style={s.section}>Visit History</Text>
          <Text translate={false} style={s.sectionCount}>{records.length}</Text>
        </View>

        {/* Date filter: one calendar day at a time. */}
        <View style={s.filterRow}>
          <Pressable
            onPress={() => setPickerOpen(true)}
            style={[s.dateField, !!dayKey && s.dateFieldActive]}
            accessibilityRole="button"
            accessibilityLabel="Filter visits by date"
          >
            <AppIcon name="calendar" size={15} color={dayKey ? '#0F766E' : '#667085'} />
            <View style={s.flex}>
              <Text style={s.dateFieldLabel}>Visit date</Text>
              <Text translate={false} style={[s.dateFieldValue, !dayKey && s.dateFieldPlaceholder]} numberOfLines={1}>
                {dayKey ? dayKeyLabel(dayKey) : 'All dates'}
              </Text>
            </View>
            <AppIcon name="chevron-down" size={15} color="#0D9488" />
          </Pressable>
          {!!dayKey && (
            <Pressable onPress={() => changeDay('')} hitSlop={8} style={s.clearBtn} accessibilityRole="button" accessibilityLabel="Show all dates">
              <AppIcon name="x" size={14} color="#0F766E" strokeWidth={2.4} />
              <Text style={s.clearText}>Clear</Text>
            </Pressable>
          )}
        </View>

        {!!dayKey && (
          <Text style={s.resultLine}>
            {filtered.length === 0
              ? 'No visits on this date'
              : `${filtered.length} ${filtered.length === 1 ? 'visit' : 'visits'} on ${dayKeyLabel(dayKey)}`}
          </Text>
        )}

        {records.length === 0 ? (
          <View style={s.empty}>
            <AppIcon name="file" size={28} color="#98A2B3" />
            <Text style={s.emptyText}>No visit records found for this patient</Text>
          </View>
        ) : filtered.length === 0 ? null : (
          <>
            {pageRows.map((record) => (
              <Pressable key={String(record.id)} onPress={() => onVisitPress?.(record)} style={({ pressed }) => [s.visit, pressed && s.pressed]}>
                <View style={s.visitTop}>
                  <View style={s.dateBox}>
                    <AppIcon name="calendar" size={13} color="#0F766E" />
                    <Text style={s.dateText}>{record.date}</Text>
                  </View>
                  <View style={s.timeBox}>
                    <AppIcon name="clock" size={12} color="#667085" />
                    <Text style={s.timeText}>{record.time}</Text>
                  </View>
                </View>
                <Text translate={false} style={s.problem} numberOfLines={2}>{record.problem}</Text>
                {/* One compact footer row: token on the left; on the right the
                    follow-up (only when one is booked) and a short Details link. */}
                <View style={s.footer}>
                  <View style={s.footerLeft}>
                    {record.isEmergency && <Text style={[s.chip, s.chipDanger]}>Emergency</Text>}
                    {!!record.tokenNumber && <Text translate={false} style={s.chip}>Token #{record.tokenNumber}</Text>}
                  </View>
                  <View style={s.footerRight}>
                    {record.followUp !== 'Not required' && (
                      <Text translate={false} style={s.followUp} numberOfLines={1}>Follow-up {record.followUp}</Text>
                    )}
                    <View style={s.detailsLink}>
                      <Text style={s.detailsText}>Details</Text>
                      <AppIcon name="chevron-right" size={12} color="#0D9488" />
                    </View>
                  </View>
                </View>
              </Pressable>
            ))}
            {totalPages > 1 && (
              <View style={s.pagination}>
                <Text style={s.pageInfo}>Showing {first + 1} to {Math.min(first + PAGE_SIZE, filtered.length)} of {filtered.length} visits</Text>
                <View style={s.pageBtns}>
                  <Pressable disabled={safePage === 1} onPress={() => setPage(safePage - 1)} style={[s.pageBtn, safePage === 1 && s.disabled]}><Text style={s.pageBtnText}>‹</Text></Pressable>
                  <Text style={s.pageNow}>{safePage} / {totalPages}</Text>
                  <Pressable disabled={safePage === totalPages} onPress={() => setPage(safePage + 1)} style={[s.pageBtn, safePage === totalPages && s.disabled]}><Text style={s.pageBtnText}>›</Text></Pressable>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {pickerOpen && (
        <DateOfBirthPicker
          title="Filter visits by date"
          value={dayKey ? dayKeyToDate(dayKey) : dayKeyToDate(latestKey)}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          accentColor="#0D9488"
          onChange={onPickDay}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.4 },
  header: { height: 60, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D7E7E4', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F0FDFA', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontSize: 17, fontWeight: '800', color: '#0D9488' },
  content: { padding: 14, paddingBottom: 28 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },
  section: { flex: 1, fontSize: 16, fontWeight: '800', color: '#17243A' },
  sectionCount: { fontSize: 12, fontWeight: '800', color: '#FFF', backgroundColor: '#0D9488', minWidth: 22, textAlign: 'center', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },

  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  dateField: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 13, paddingVertical: 8,
    borderRadius: 14, borderWidth: 1, borderColor: '#CDE7E3', backgroundColor: '#F6FBFA',
  },
  dateFieldActive: { borderColor: '#0D9488', backgroundColor: '#E6FBF8' },
  dateFieldLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3, color: '#667085', textTransform: 'uppercase' },
  dateFieldValue: { fontSize: 14, fontWeight: '800', color: '#17243A', marginTop: 1 },
  dateFieldPlaceholder: { color: '#667085' },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 40, borderRadius: 999, backgroundColor: '#E6FBF8' },
  clearText: { fontSize: 13, fontWeight: '800', color: '#0F766E' },
  resultLine: { fontSize: 12.5, fontWeight: '700', color: '#0F766E', marginBottom: 10 },

  empty: { alignItems: 'center', gap: 8, paddingVertical: 36 },
  emptyText: { fontSize: 13, color: '#667085' },
  dateBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F0FDFA', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  dateText: { fontSize: 12.5, fontWeight: '800', color: '#0F766E' },
  timeBox: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeText: { fontSize: 12.5, color: '#667085' },
  visit: { backgroundColor: '#FFF', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8, borderWidth: 1, borderColor: '#E3EEEC' },
  visitTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  problem: { fontSize: 13.5, fontWeight: '700', color: '#17243A', marginTop: 6 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  footerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  chip: { fontSize: 11, fontWeight: '800', color: '#0F766E', backgroundColor: '#E6FBF8', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  chipDanger: { color: '#DC2626', backgroundColor: '#FEE2E2' },
  followUp: { fontSize: 11, fontWeight: '800', color: '#B45309', backgroundColor: '#FEF3C7', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', flexShrink: 1 },
  detailsLink: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  detailsText: { fontSize: 12, fontWeight: '800', color: '#0D9488' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  pageInfo: { flex: 1, fontSize: 12, color: '#667085' },
  pageBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#CDE7E3', alignItems: 'center', justifyContent: 'center' },
  pageBtnText: { fontSize: 18, fontWeight: '800', color: '#0D9488', marginTop: -2 },
  pageNow: { fontSize: 12.5, fontWeight: '700', color: '#344054' },
});
