// Patient visit history: the list of this patient's visits, with a From/To date
// filter and 10-per-page pagination. Opening a
// visit shows its details, where the recorded vitals can be viewed.
// The patient's profile (name, phone, blood group, age) is on the patient card
// already, so it is not repeated here.
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import { createDoctorStyles } from '../theme';
import DateCalendarModal from './DateCalendarModal';

const PAGE_SIZE = 10;
const IST_OFFSET_MS = 330 * 60 * 1000;
const VISIT_META = {
  online: { label: 'Online', icon: 'globe', color: '#0F766E', background: '#CCFBF1' },
  walkin: { label: 'Walk-in', icon: 'walk', color: '#C2410C', background: '#FFEDD5' },
};
const VISIT_FILTERS = [['all', 'All Visits'], ['online', 'Online'], ['walkin', 'Walk-in']];

// The visit's day as YYYY-MM-DD in India time (matches how visits are dated).
const recordDayKey = (record) => {
  const at = Number(record?.sortKey);
  return Number.isFinite(at) && at > 0 ? new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10) : '';
};
const dayKeyToDate = (key) => new Date(`${key}T12:00:00`);
const dayKeyLabel = (key) => dayKeyToDate(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const todayKey = () => new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
const dateFilterLabel = (filter) => {
  if (filter.mode === 'range' && filter.from && filter.to) return `${dayKeyLabel(filter.from)} - ${dayKeyLabel(filter.to)}`;
  return filter.from ? dayKeyLabel(filter.from) : 'All dates';
};
const visitMeta = (record) => VISIT_META[record?.visitType] || VISIT_META.online;

export default function PatientDetailScreen({ patient, clinicFilter = 'All', onBack, onVisitPress }) {
  const [page, setPage] = useState(1);
  const [dateFilter, setDateFilter] = useState({ mode: 'all', from: '', to: '' });
  const [visitFilter, setVisitFilter] = useState('all');
  const [pickerOpen, setPickerOpen] = useState(false);
  const allRecords = patient?.records;
  const records = useMemo(
    () => {
      const source = allRecords || [];
      return clinicFilter === 'All'
        ? source
        : source.filter((record) => String(record.clinicName || '').trim() === String(clinicFilter).trim());
    },
    [allRecords, clinicFilter],
  );

  const filtered = useMemo(
    () => records.filter((record) => {
      if (visitFilter !== 'all' && record.visitType !== visitFilter) return false;
      if (dateFilter.mode === 'all' || !dateFilter.from) return true;
      const key = recordDayKey(record);
      if (dateFilter.mode === 'range') return key >= dateFilter.from && key <= dateFilter.to;
      return key === dateFilter.from;
    }),
    [records, dateFilter, visitFilter],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const first = filtered.length ? (safePage - 1) * PAGE_SIZE : 0;
  const pageRows = filtered.slice(first, first + PAGE_SIZE);

  const changeDateFilter = (nextFilter) => {
    setDateFilter(nextFilter);
    setPage(1);
  };
  const changeVisitFilter = (nextFilter) => {
    setVisitFilter(nextFilter);
    setPage(1);
  };
  const clearFilters = () => {
    setDateFilter({ mode: 'all', from: '', to: '' });
    setVisitFilter('all');
    setPage(1);
  };
  const hasActiveFilter = dateFilter.mode !== 'all' || visitFilter !== 'all';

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

        {/* Date range filter */}
        <View style={s.filterRow}>
          <Pressable
            onPress={() => setPickerOpen(true)}
            style={[s.dateField, dateFilter.mode !== 'all' && s.dateFieldActive]}
            accessibilityRole="button"
            accessibilityLabel="Filter visits by date range"
          >
            <AppIcon name="calendar" size={15} color={dateFilter.mode !== 'all' ? '#0F766E' : '#667085'} />
            <View style={s.flex}>
              <Text style={s.dateFieldLabel}>Visit dates</Text>
              <Text translate={false} style={[s.dateFieldValue, dateFilter.mode === 'all' && s.dateFieldPlaceholder]} numberOfLines={1}>
                {dateFilterLabel(dateFilter)}
              </Text>
            </View>
            <AppIcon name="chevron-down" size={15} color="#0D9488" />
          </Pressable>
          {dateFilter.mode !== 'all' && (
            <Pressable onPress={() => changeDateFilter({ mode: 'all', from: '', to: '' })} hitSlop={8} style={s.clearBtn} accessibilityRole="button" accessibilityLabel="Show all dates">
              <AppIcon name="x" size={14} color="#0F766E" strokeWidth={2.4} />
              <Text style={s.clearText}>Clear</Text>
            </Pressable>
          )}
        </View>

        <View style={s.visitFilterSection}>
          <Text style={s.visitFilterLabel}>Visit type</Text>
          <View style={s.visitFilterRow}>
            {VISIT_FILTERS.map(([value, label]) => {
              const active = visitFilter === value;
              const meta = VISIT_META[value];
              return (
                <Pressable
                  key={value}
                  onPress={() => changeVisitFilter(value)}
                  style={[s.visitFilter, active && (meta ? { backgroundColor: meta.background, borderColor: meta.color } : s.visitFilterActive)]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Show ${label}`}
                >
                  {meta && <AppIcon name={meta.icon} size={13} color={active ? meta.color : '#667085'} strokeWidth={2.1} />}
                  <Text style={[s.visitFilterText, active && { color: meta?.color || '#0F766E' }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {hasActiveFilter && (
          <View style={s.resultRow}>
            <Text style={s.resultLine}>
            {filtered.length === 0
                ? 'No visits match these filters'
                : `${filtered.length} ${filtered.length === 1 ? 'visit' : 'visits'} shown`}
            </Text>
            <Pressable onPress={clearFilters} hitSlop={8} style={s.clearBtn} accessibilityRole="button" accessibilityLabel="Clear visit filters">
              <AppIcon name="x" size={14} color="#0F766E" strokeWidth={2.4} />
              <Text style={s.clearText}>Clear</Text>
            </Pressable>
          </View>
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
                  <View style={[s.visitTypeBadge, { backgroundColor: visitMeta(record).background }]} accessibilityLabel={`Visit type: ${visitMeta(record).label}`}>
                    <AppIcon name={visitMeta(record).icon} size={12} color={visitMeta(record).color} strokeWidth={2.1} />
                    <Text style={[s.visitTypeText, { color: visitMeta(record).color }]}>{visitMeta(record).label}</Text>
                  </View>
                </View>
                <View style={s.problemRow}>
                  <Text translate={false} style={s.problem} numberOfLines={2}>{record.problem}</Text>
                  {!!record.clinicName && (
                    <View style={s.clinicBadge} accessibilityLabel={`Clinic: ${record.clinicName}`}>
                      <AppIcon name="home" size={12} color="#0F766E" strokeWidth={2.1} />
                      <Text translate={false} style={s.clinicBadgeText} numberOfLines={1}>{record.clinicName}</Text>
                    </View>
                  )}
                </View>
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
        <DateCalendarModal
          visible={pickerOpen}
          value={dateFilter}
          todayKey={todayKey()}
          onSelect={changeDateFilter}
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
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  visitFilterSection: { marginBottom: 10 },
  visitFilterLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3, color: '#667085', textTransform: 'uppercase', marginBottom: 6 },
  visitFilterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  visitFilter: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#CDE7E3', borderRadius: 999, backgroundColor: '#F6FBFA', paddingHorizontal: 12 },
  visitFilterActive: { backgroundColor: '#E6FBF8', borderColor: '#0D9488' },
  visitFilterText: { fontSize: 12.5, fontWeight: '800', color: '#667085' },

  empty: { alignItems: 'center', gap: 8, paddingVertical: 36 },
  emptyText: { fontSize: 13, color: '#667085' },
  dateBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F0FDFA', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  dateText: { fontSize: 12.5, fontWeight: '800', color: '#0F766E' },
  timeBox: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeText: { fontSize: 12.5, color: '#667085' },
  visitTypeBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  visitTypeText: { fontSize: 11, fontWeight: '800' },
  visit: { backgroundColor: '#FFF', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8, borderWidth: 1, borderColor: '#E3EEEC' },
  visitTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  problemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  problem: { flex: 1, fontSize: 13.5, fontWeight: '700', color: '#17243A' },
  clinicBadge: { flexShrink: 1, maxWidth: '43%', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: '#E6FBF8' },
  clinicBadgeText: { fontSize: 11, fontWeight: '800', color: '#0F766E' },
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
