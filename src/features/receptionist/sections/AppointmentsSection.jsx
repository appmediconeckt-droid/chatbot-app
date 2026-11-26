// All appointments — the web StaffAppointments (receptionist view):
// GET /api/staff/appointments with search / date / status filters; paginate
// the complete cleaned result locally, 10 a page,
// re-read every 15s (and on the portal's pull-to-refresh); a receptionist may
// cancel a booking nobody has started.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import TextInput from '../../../components/TranslatedTextInput';
import DateOfBirthPicker from '../../../components/common/DateOfBirthPicker';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../components/TranslatedText';
import { ResponsiveGrid, useResponsiveLayout } from '../../../components/common/ResponsiveLayout';
import {
  AlertBox, AppointmentRow, Card, CardHeading, Empty, PatientDetailsSheet, REC, RecButton, SelectField,
} from '../receptionistUi';
import { cancelStaffAppointment, apiError, fetchStaffAppointments } from '../receptionistApi';
import { APPOINTMENT_STATUSES, DATE_FIELD_PLACEHOLDER, appointmentStatuses, dateLabel, ddmmyy, indiaToday, patientKey, statusLabel } from '../receptionistUtils';
import ListPagination, { LIST_PAGE_SIZE } from '../components/ListPagination';
import { translatePhrase } from '../../../hooks/useSmartT';

const EMPTY_FILTERS = { from: '', to: '', status: 'all', search: '' };
const toKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Quick choices in the Status list: today's date with any / completed status.
const TODAY_OPTIONS = { today: 'Today', today_completed: "Today's completed" };
// No "All statuses" row: that is the default (nothing picked); the field's ✕
// or the sheet's Clear goes back to it. Only the statuses the desk works with.
const STATUS_ONLY = ['pending', 'in_progress', 'completed', 'canceled']
  .filter((value) => APPOINTMENT_STATUSES.includes(value));
const optionLabel = (value) => (value === 'all' ? 'Select Status' : TODAY_OPTIONS[value] || statusLabel(value));
// Colour + icon per status for the status sheet.
const STATUS_META = {
  today: { icon: 'today-outline', color: '#2563EB' },
  today_completed: { icon: 'checkmark-done-outline', color: '#15803D' },
  completed: { icon: 'checkmark-circle-outline', color: '#15803D' },
  pending: { icon: 'time-outline', color: '#B45309' },
  confirmed: { icon: 'checkmark-outline', color: '#2563EB' },
  booked: { icon: 'bookmark-outline', color: '#4F46E5' },
  waiting: { icon: 'hourglass-outline', color: '#D97706' },
  called: { icon: 'megaphone-outline', color: '#0284C7' },
  in_progress: { icon: 'medkit-outline', color: '#0F766E' },
  canceled: { icon: 'close-circle-outline', color: '#DC2626' },
  rejected: { icon: 'ban-outline', color: '#B91C1C' },
  skipped: { icon: 'play-skip-forward-outline', color: '#64748B' },
  no_show: { icon: 'person-remove-outline', color: '#9333EA' },
};

// Status picker: quick filters, then every appointment status, each with its
// colour and icon; Clear returns to "any status".
function StatusSheet({ visible, value, onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const renderOption = (key) => {
    const meta = STATUS_META[key] || { icon: 'ellipse-outline', color: REC.muted };
    const active = value === key;
    return (
      <Pressable
        key={key}
        style={[s.statusOption, active && s.statusOptionActive]}
        onPress={() => { onSelect(key); onClose(); }}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        <View style={[s.statusIcon, { backgroundColor: `${meta.color}14` }]}>
          <Ionicons name={meta.icon} size={16} color={meta.color} />
        </View>
        <Text translate={false} style={[s.statusOptionText, active && s.statusOptionTextActive]} numberOfLines={1}>
          {optionLabel(key)}
        </Text>
        <Ionicons
          name={active ? 'checkmark-circle' : 'ellipse-outline'}
          size={20}
          color={active ? REC.primary : '#CBD5E1'}
        />
      </Pressable>
    );
  };
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.statusOverlay} onPress={onClose}>
        <Pressable style={[s.statusSheet, { paddingBottom: 18 + insets.bottom }]} onPress={() => {}}>
          <View style={s.statusHandle} />
          <View style={s.statusHead}>
            <Text style={s.statusTitle}>Filter by status</Text>
            {value !== 'all' && (
              <Pressable onPress={() => { onSelect('all'); onClose(); }} hitSlop={8} accessibilityRole="button">
                <Text style={s.statusClear}>Clear</Text>
              </Pressable>
            )}
          </View>
          <ScrollView style={s.statusList} showsVerticalScrollIndicator={false}>
            <View style={s.statusGrid}>{STATUS_ONLY.map(renderOption)}</View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
// The filters as the API takes them ("Today" → today's from / to dates).
const toQuery = (filters) => {
  if (!TODAY_OPTIONS[filters.status]) return filters;
  const today = indiaToday();
  return { ...filters, from: today, to: today, status: filters.status === 'today_completed' ? 'completed' : 'all' };
};

export default function AppointmentsSection({ clinicId, canCancel, refreshKey }) {
  // gutter: same side margin as Home (24 on tablets, 14 on phones).
  const { isWide, gutter } = useResponsiveLayout();
  // Height of the free area under the search bar (screen minus top bar, page
  // title + search, and bottom tabs), so the empty message sits in its middle.
  const { height: windowHeight } = useWindowDimensions();
  const emptyHeight = Math.max(260, windowHeight - 360);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [today, setToday] = useState(indiaToday);
  // Reload at India midnight so "Today" moves to the new day, including while
  // offline. On resume, sync again because mobile operating systems can
  // suspend JS timers.
  useEffect(() => {
    const midnight = new Date(`${today}T00:00:00+05:30`).getTime() + 86400000;
    const timer = setTimeout(() => setToday(indiaToday()), Math.max(1, midnight - Date.now()));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setToday(indiaToday());
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [today]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(null);
  const [editingVitals, setEditingVitals] = useState(false);
  const [cancelBusy, setCancelBusy] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [picker, setPicker] = useState(null); // 'from' | 'to' | 'status'
  // Status and date filters sit in a dropdown under the filter icon next to
  // search (same as the Patients tab), closed until the icon is tapped.
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Search is applied after a short pause in typing.
  const searchTimer = useRef(null);
  useEffect(() => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setFilters((current) => (current.search === search ? current : { ...current, search }));
      setPage(1);
    }, 400);
    return () => clearTimeout(searchTimer.current);
  }, [search]);

  useEffect(() => { setPage(1); setSelected(null); }, [clinicId]);

  useEffect(() => { setData(null); }, [filters, clinicId]);

  useEffect(() => {
    let cancelled = false;
    let timer;
    setLoading(true);
    setError('');
    if (filters.from && filters.to && filters.from > filters.to) {
      setError('Start date must be before end date.');
      setLoading(false);
      return () => { cancelled = true; };
    }
    const load = async () => {
      // No API call while the app is in the background; check again later.
      if (AppState?.currentState && AppState.currentState !== 'active') {
        timer = setTimeout(load, 15000);
        return;
      }
      try {
        const result = await fetchStaffAppointments({ ...toQuery(filters), clinic_id: clinicId || '' });
        if (cancelled) return;
        setData(result);
        setError('');
      } catch (err) {
        if (cancelled) return;
        setError(apiError(err, 'Appointments could not be loaded. Please refresh.'));
        if ([401, 403, 404].includes(err?.response?.status)) setData(null);
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = setTimeout(load, 15000);
        }
      }
    };
    load();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRefresh((value) => value + 1);
    });
    return () => { cancelled = true; clearTimeout(timer); subscription.remove(); };
  }, [filters, clinicId, refresh, refreshKey, today]);

  const filtersActive = Boolean(filters.from || filters.to || filters.status !== 'all' || search.trim());
  const activeFilterCount = [filters.from, filters.to, filters.status !== 'all'].filter(Boolean).length;
  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setSearch('');
    setPage(1);
    setSelected(null);
  };

  const update = (key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      // "Today" sets its own dates: picking it clears the date fields, and
      // picking a date leaves "Today".
      if (key === 'status' && TODAY_OPTIONS[value]) return { ...next, from: '', to: '' };
      if ((key === 'from' || key === 'to') && TODAY_OPTIONS[current.status]) {
        next.status = current.status === 'today_completed' ? 'completed' : 'all';
      }
      return next;
    });
    setPage(1);
    setSelected(null);
  };

  const cancelAppointment = (row) => {
    if (cancelBusy || !canCancel) return;
    // The patient's name stays as written; the question comes from the dictionary.
    Alert.alert('Cancel appointment', `${translatePhrase('Cancel this appointment?')}
${row.patientName}`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel appointment',
        style: 'destructive',
        onPress: async () => {
          setCancelBusy(patientKey(row));
          setCancelError('');
          try {
            await cancelStaffAppointment(row);
            setSelected(null);
            setRefresh((value) => value + 1);
          } catch (err) {
            setCancelError(apiError(err, 'Appointment could not be cancelled. Please try again.'));
            if (err?.response?.status === 409) setRefresh((value) => value + 1);
          } finally {
            setCancelBusy('');
          }
        },
      },
    ]);
  };

  const onPickDate = (event, date) => {
    const which = picker;
    if (Platform.OS === 'android') setPicker(null);
    if (event?.type === 'dismissed' || !date || !which) return;
    update(which, toKey(date));
  };

  // Past, today's and upcoming appointments (the From / To filter narrows it).
  const allRows = data?.appointments || [];
  const completed = allRows.filter((row) => appointmentStatuses(row).includes('completed')).length;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(allRows.length / LIST_PAGE_SIZE)));
  const appointmentRows = allRows.slice((currentPage - 1) * LIST_PAGE_SIZE, currentPage * LIST_PAGE_SIZE);
  // Clamp state after cancellations, refreshes, or the next day's cutoff.
  useEffect(() => {
    if (data) setPage(currentPage);
  }, [data, currentPage]);
  const changePage = (next) => {
    setSelected(null);
    setPage(next);
  };
  const viewPatient = (row, options = {}) => {
    setEditingVitals(options.editVitals === true);
    setSelected(row);
  };

  return (
    // A plain page, not a bordered box: the empty state used to sit inside a
    // card that ended right under it.
    <Card style={[s.page, { paddingHorizontal: gutter }]}>
      <CardHeading
        title="All appointments"
        right={filtersActive ? (
          <Pressable onPress={clearAll} hitSlop={8} style={s.clear} accessibilityLabel="Clear filters">
            <Ionicons name="close-circle-outline" size={15} color="#B42318" />
            <Text style={s.clearText}>Clear filters</Text>
          </Pressable>
        ) : null}
      />

      <View style={s.searchRow}>
        <View style={[s.search, s.searchInRow]}>
          <Ionicons name="search" size={18} color={REC.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            style={s.searchInput}
            placeholder="Search patient name or phone"
            placeholderTextColor="#94A3B8"
          />
          {!!search && (
            <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={REC.muted} />
            </Pressable>
          )}
        </View>
        <Pressable
          style={[s.filterBtn, (filtersOpen || activeFilterCount > 0) && s.filterBtnActive]}
          onPress={() => setFiltersOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityLabel="Filters"
          accessibilityState={{ expanded: filtersOpen }}
          hitSlop={4}
        >
          <Ionicons name="options-outline" size={20} color={(filtersOpen || activeFilterCount > 0) ? '#FFFFFF' : REC.primary} />
          {activeFilterCount > 0 && (
            <View style={s.filterBadge}>
              <Text translate={false} style={s.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {!filtersOpen && activeFilterCount > 0 && (
        <View style={s.filterSummary}>
          <Text style={s.filterSummaryText}>
            {activeFilterCount === 1 ? '1 filter applied' : `${activeFilterCount} filters applied`}
          </Text>
          <Pressable
            onPress={() => { setFilters((current) => ({ ...EMPTY_FILTERS, search: current.search })); setPage(1); }}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={s.filterSummaryClear}>Clear all</Text>
          </Pressable>
        </View>
      )}

      {filtersOpen && (
      <View style={s.filterPanel}>
      <View style={s.filterPanelHead}>
        <Text style={s.filterPanelTitle}>Filters</Text>
        <Pressable onPress={() => setFiltersOpen(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close filters">
          <Ionicons name="close" size={20} color={REC.muted} />
        </Pressable>
      </View>
      {/* Status (with Today / Today's completed) first, then the date range. */}
      <View style={[s.filters, isWide && s.filterRow]}>
        <View style={isWide && s.flex}>
          <SelectField
            label="Status"
            icon="funnel-outline"
            valueLabel={optionLabel(filters.status)}
            active={filters.status !== 'all'}
            onPress={() => setPicker('status')}
            onClear={() => update('status', 'all')}
          />
        </View>
        <View style={[s.twoCol, isWide && s.datesWide]}>
          <View style={s.flex}>
            <SelectField
              label="Start date"
              icon="calendar-outline"
              valueLabel={filters.from ? ddmmyy(filters.from) : DATE_FIELD_PLACEHOLDER}
              active={Boolean(filters.from)}
              onPress={() => setPicker('from')}
              onClear={() => update('from', '')}
            />
          </View>
          <View style={s.flex}>
            <SelectField
              label="End date"
              icon="calendar-outline"
              valueLabel={filters.to ? ddmmyy(filters.to) : DATE_FIELD_PLACEHOLDER}
              active={Boolean(filters.to)}
              onPress={() => setPicker('to')}
              onClear={() => update('to', '')}
            />
          </View>
        </View>
      </View>
      <View style={s.panelActions}>
        <RecButton
          danger
          icon="close-circle-outline"
          label="Clear"
          onPress={() => { setFilters((current) => ({ ...EMPTY_FILTERS, search: current.search })); setPage(1); setFiltersOpen(false); }}
        />
        <RecButton primary label="Done" onPress={() => setFiltersOpen(false)} style={s.flex} />
      </View>
      </View>
      )}

      <AlertBox text={error} />
      <AlertBox text={cancelError} />

      {loading && !data ? (
        <View style={s.loading}><ActivityIndicator color={REC.primary} /><Text style={s.muted}>Loading appointments...</Text></View>
      ) : data && (
        <>
          {/* Counts only when there is something to count (the empty state says it). */}
          {allRows.length > 0 && (
            <View style={s.summary}>
              <Text translate={false} style={s.count}>{allRows.length} appointments</Text>
              <Text translate={false} style={s.count}>{completed} completed</Text>
            </View>
          )}
          {appointmentRows.length ? <ResponsiveGrid minItemWidth={350} maxColumns={2}>{appointmentRows.map((row) => (
            <AppointmentRow
              key={patientKey(row)}
              row={row}
              clinics={data.clinics}
              onView={viewPatient}
              onCancel={canCancel ? cancelAppointment : undefined}
              cancelBusy={cancelBusy}
            />
          ))}</ResponsiveGrid> : (filtersActive
            ? <Empty style={[s.emptyLow, { minHeight: emptyHeight }]} icon="search-outline" title="No appointments match your filters" description="Try another status, date or search, or clear the filters to see all appointments." />
            : <Empty style={[s.emptyLow, { minHeight: emptyHeight }]} icon="calendar-outline" title="No appointments yet" description="Today's and upcoming appointments will appear here as soon as they are booked." />)}
          <ListPagination page={currentPage} total={allRows.length} onPageChange={changePage} disabled={loading} />
        </>
      )}

      {/* App calendar with Month / Year dropdowns (the stock dialog has none). */}
      {(picker === 'from' || picker === 'to') && (
        <DateOfBirthPicker
          value={filters[picker] ? new Date(`${filters[picker]}T00:00:00`) : new Date()}
          title={picker === 'from' ? 'From date' : 'To date'}
          accentColor="#12756D"
          minimumDate={new Date(new Date().getFullYear() - 5, 0, 1)}
          maximumDate={new Date(new Date().getFullYear() + 2, 11, 31)}
          onChange={onPickDate}
          onClose={() => setPicker(null)}
        />
      )}
      <StatusSheet
        visible={picker === 'status'}
        value={filters.status}
        onSelect={(value) => update('status', value)}
        onClose={() => setPicker(null)}
      />

      <PatientDetailsSheet
        patient={selected ? appointmentRows.find((row) => patientKey(row) === patientKey(selected)) || selected : null}
        editVitals={editingVitals}
        clinics={data?.clinics || []}
        doctorName={data?.doctor?.fullName}
        onClose={() => setSelected(null)}
        onCancel={canCancel ? cancelAppointment : undefined}
        cancelBusy={cancelBusy}
      />
    </Card>
  );
}

const s = StyleSheet.create({
  filterRow: { flexDirection: 'row', gap: 12 },
  datesWide: { flex: 2 },
  flex: { flex: 1, minWidth: 0 },
  muted: { fontSize: 12.5, color: REC.muted },
  search: { height: 44, borderWidth: 1, borderColor: '#D8E1E8', borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, marginBottom: 12, backgroundColor: '#FAFBFD' },
  searchInput: { flex: 1, fontSize: 14, color: REC.ink, paddingVertical: 0 },
  twoCol: { flexDirection: 'row', gap: 10 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  searchInRow: { flex: 1, marginBottom: 0 },
  filterBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#CFE5E0', backgroundColor: '#F2FAF8', alignItems: 'center', justifyContent: 'center' },
  filterBtnActive: { backgroundColor: REC.primary, borderColor: REC.primary },
  filterBadge: { position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: '#D9534F', borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  filterBadgeText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  filterSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: '#F2FAF8' },
  filterSummaryText: { fontSize: 12.5, fontWeight: '600', color: REC.ink },
  filterSummaryClear: { fontSize: 12.5, fontWeight: '700', color: '#C2410C' },
  filterPanel: { marginBottom: 14, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 12, borderRadius: 12, borderWidth: 1, borderColor: REC.line, backgroundColor: '#FBFDFC', shadowColor: '#0F172A', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.08, shadowRadius: 14, elevation: 3 },
  filterPanelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterPanelTitle: { fontSize: 14, fontWeight: '800', color: REC.ink },
  panelActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  page: { borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', paddingTop: 4, marginBottom: 0 },
  // The empty state sits lower, near the middle of the free space.
  // Centred in the free space between the search bar and the bottom tabs.
  emptyLow: { paddingTop: 0, paddingBottom: 0, justifyContent: 'center' },
  statusOverlay: { flex: 1, backgroundColor: 'rgba(32,50,72,0.5)', justifyContent: 'flex-end' },
  statusSheet: { width: '100%', maxWidth: 720, alignSelf: 'center', backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10, maxHeight: '82%' },
  statusHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D0D5DD', alignSelf: 'center', marginBottom: 12 },
  statusHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  statusTitle: { fontSize: 17, fontWeight: '800', color: REC.ink },
  statusClear: { fontSize: 14, fontWeight: '700', color: REC.primary },
  statusList: { flexGrow: 0 },
  statusGroup: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: REC.muted, marginTop: 14, marginBottom: 8 },
  statusGrid: { gap: 8, marginTop: 12 },
  statusOption: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: '#EDF0F4', backgroundColor: '#FFFFFF' },
  statusOptionActive: { borderColor: REC.primary, backgroundColor: '#ECF7F5' },
  statusIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  statusOptionText: { flex: 1, fontSize: 14.5, fontWeight: '600', color: REC.ink },
  statusOptionTextActive: { color: REC.primary, fontWeight: '800' },
  filters: { marginBottom: 2 },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  clearText: { fontSize: 12.5, fontWeight: '700', color: '#B42318' },
  loading: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  summary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  doctor: { fontSize: 14, fontWeight: '700', color: REC.ink, marginRight: 4 },
  count: { fontSize: 11, fontWeight: '600', color: '#728798', backgroundColor: '#F1F5F8', borderRadius: 7, paddingHorizontal: 9, paddingVertical: 4, overflow: 'hidden' },
});
