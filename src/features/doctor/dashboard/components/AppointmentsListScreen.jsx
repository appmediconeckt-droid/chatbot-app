
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../../../../components/TranslatedText';
import TextInput from '../../../../components/TranslatedTextInput';
import AppIcon from '../icons/AppIcon';
import DateCalendarModal from './DateCalendarModal';
import { useToast } from '../../../../components/common/ToastProvider';
import { colors, createDoctorStyles, doctorGradient, gradientDirection, shadow } from '../theme';
import axiosInstance from '../../../../axiosConfig';
import {
  formatAppointment,
  formatLocalDateKey,
  getAppointmentApiPath,
  getDoctorIdFromUser,
  getStoredDoctorUser,
  loadDoctorAppointmentFeed,
  pickFirst,
} from '../api/doctorAppointments';
import { loadDoctorClinics } from '../api/doctorClinics';
import displayLocale from '../../../../utils/displayLocale';

const STATUS_META = {
  Pending: { color: '#64748B', bg: '#F1F5F9' },
  'In Consultation': { color: '#15803D', bg: '#DCFCE7' },
  Completed: { color: '#0F766E', bg: '#CCFBF1' },
  Cancelled: { color: '#DC2626', bg: '#FEF2F2' },
};

// normalizeAppointmentStatus values → labels shown here.
const STATUS_LABEL = {
  pending: 'Pending',
  confirmed: 'Pending',
  'in-progress': 'In Consultation',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const TYPE_META = {
  online: { label: 'Online', icon: 'globe', color: '#0F766E', bg: '#CCFBF1' },
  walkin: { label: 'Walk-in', icon: 'walk', color: '#EA580C', bg: '#FFEDD5' },
};

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'online', label: 'Online' },
  { key: 'walkin', label: 'Walk-in' },
];

// In visit order: not seen yet → being seen → done (or cancelled).
const STATUS_FILTERS = ['All', 'Pending', 'In Consultation', 'Completed', 'Cancelled'];
const PAGE_SIZE = 10;

// Patient-booked QR walk-ins are stored as appointments (booking_source 'qr'),
// so they count as walk-ins too.
const getVisitType = (appt, raw) => {
  const bookingSource = String(pickFirst(raw?.booking_source, raw?.bookingSource, '')).toLowerCase();
  return appt.appointmentSource === 'walkin' || ['qr', 'walkin', 'walk-in'].includes(bookingSource)
    ? 'walkin'
    : 'online';
};

const mapAppointment = (raw, clinics = []) => {
  const appt = formatAppointment(raw);
  const patient = raw?.patient && typeof raw.patient === 'object' ? raw.patient : {};
  const clinic = [raw?.clinic, raw?.clinic_id, raw?.clinicId, raw?.hospital, raw?.hospital_id, raw?.hospitalId]
    .find((value) => value && typeof value === 'object') || {};
  const clinicValue = pickFirst(raw?.clinic_id, raw?.clinicId, raw?.clinic, raw?.hospital_id, raw?.hospitalId, raw?.hospital);
  const clinicId = pickFirst(
    clinic._id,
    clinic.id,
    clinic.clinic_id,
    clinic.clinicId,
    typeof clinicValue === 'object' ? '' : clinicValue,
  );
  const clinicName = pickFirst(
    raw?.clinic_name,
    raw?.clinicName,
    raw?.hospital_name,
    raw?.hospitalName,
    clinic.clinic_name,
    clinic.clinicName,
    clinic.name,
    clinics.find((entry) => clinicId && String(entry.id) === String(clinicId))?.name,
    '',
  );
  const mode = appt.consultationMode;
  // QR / walk-in bookings put the real patient in the notes
  // ("Patient: Name | Phone: … | Gender: male") — the account that booked can
  // be someone else's, so prefer those details.
  const notes = String(raw?.notes || '');
  const notesName = (/Patient:\s*([^|.\r\n]+)/i.exec(notes)?.[1] || '').trim();
  const notesGender = (/Gender:\s*([A-Za-z]+)/i.exec(notes)?.[1] || '').trim();
  const gender = String(notesGender || appt.gender || '');
  const name = notesName || appt.name;
  return {
    key: appt.id,
    id: appt.apiId,
    rawId: String(pickFirst(raw?._id, raw?.id, '') || ''),
    apiPath: getAppointmentApiPath(appt),
    doctorId: pickFirst(raw?.doctor_id, raw?.doctorId, raw?.doctor?.id, raw?.doctor?._id),
    clinicId: clinicId ? String(clinicId) : '',
    clinicName: String(clinicName || 'Not assigned').trim(),
    name,
    age: pickFirst(raw?.age, raw?.patient_age, raw?.patientAge, patient?.age),
    gender: /not specified/i.test(gender) ? '' : gender,
    token: appt.tokenNumber != null ? String(appt.tokenNumber) : '',
    time: appt.scheduledTime,
    isEmergency: appt.isEmergency,
    createdMs: Date.parse(pickFirst(raw?.created_at, raw?.createdAt)) || 0,
    // Filter and label by the booked day: a pending booking from yesterday
    // must not show up under today's date.
    rawDate: formatLocalDateKey(appt.bookedDate || appt.appointmentDate),
    status: STATUS_LABEL[appt.status] || 'Pending',
    reason: appt.issue,
    type: getVisitType(appt, raw),
    // Voice / phone bookings are video consultations now (getRemoteConsultationMode).
    mode: mode.includes('video') || mode.includes('voice') || mode.includes('phone') ? 'Video' : 'In-clinic',
  };
};

const formatDateLabel = (key) =>
  new Date(`${key}T00:00:00`).toLocaleDateString(displayLocale('en-US'), { month: 'short', day: '2-digit', year: 'numeric' });

// Keep the stored date as YYYY-MM-DD for reliable filtering, but show the
// selected filter in the compact day-first format requested by the UI.
const formatFilterDateLabel = (key) => {
  const [year, month, day] = String(key || '').split('-');
  if (!year || !month || !day) return '';
  return `${day}-${month}-${year}`;
};

const timeToMinutes = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (!match) return -1;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

// Newest appointment date/time first in the doctor's Appointments tab.
const byNewestAppointment = (x, y) => {
  const dateDifference = String(y.apt.rawDate || '').localeCompare(String(x.apt.rawDate || ''));
  if (dateDifference !== 0) return dateDifference;

  const timeDifference = timeToMinutes(y.apt.time) - timeToMinutes(x.apt.time);
  if (timeDifference !== 0) return timeDifference;

  const creationDifference = (Number(y.apt.createdMs) || 0) - (Number(x.apt.createdMs) || 0);
  if (creationDifference !== 0) return creationDifference;

  return x.index - y.index;
};

// focusAppointmentId: opened from a notification — scroll to that appointment
// and highlight it (filters start cleared, so it is always in the list).
export default function AppointmentsListScreen({ onBack, focusAppointmentId = null }) {
  const { showToast } = useToast();
  const scrollRef = useRef(null);
  const focusScrolledRef = useRef(false);
  const focusId = focusAppointmentId ? String(focusAppointmentId) : '';
  const isFocused = (item) => !!focusId && (String(item.id) === focusId || item.rawId === focusId);
  const today = formatLocalDateKey();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [statusFilter, setStatusFilter] = useState('All');
  const [clinicFilter, setClinicFilter] = useState('All');
  const [clinicPickerOpen, setClinicPickerOpen] = useState(false);
  // Show the complete history by default; the calendar can narrow it to one
  // date or to an inclusive From-To range.
  const [dateFilter, setDateFilter] = useState({ mode: 'all', from: '', to: '' });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [clinics, setClinics] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const fetchAppointments = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setLoadError('');
      const doctorId = getDoctorIdFromUser(await getStoredDoctorUser());
      if (!doctorId) {
        setLoadError('Doctor id not found. Please login again.');
        return;
      }
      const [rows, clinicList] = await Promise.all([
        loadDoctorAppointmentFeed(doctorId),
        loadDoctorClinics(doctorId).catch(() => []),
      ]);
      setClinics(clinicList);
      setAppointments(
        rows
          .map((row) => mapAppointment(row, clinicList))
          .filter((apt) => !apt.doctorId || String(apt.doctorId) === String(doctorId))
          .map((apt, index) => ({ apt, index }))
          .sort(byNewestAppointment)
          .map(({ apt }) => apt),
      );
    } catch (err) {
      console.error('Error fetching doctor appointments:', err?.message);
      setLoadError(err?.response?.data?.message || err?.response?.data?.error || 'Failed to load appointments');
      if (!silent) setAppointments([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchAppointments(); }, [fetchAppointments]);
  useEffect(() => {
    setPage(1);
  }, [query, tab, statusFilter, clinicFilter, dateFilter.mode, dateFilter.from, dateFilter.to]);

  // Opened from a notification whose appointment is gone (deleted/cancelled
  // and removed): say so once instead of silently showing the full list.
  const focusCheckedRef = useRef(false);
  useEffect(() => {
    if (!focusId || loading || focusCheckedRef.current) return;
    focusCheckedRef.current = true;
    if (!appointments.some(isFocused)) showToast('This appointment is no longer available');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, loading, appointments]);

  // Scroll the focused card into view once it has been laid out.
  const onCardLayout = (item, y) => {
    if (!isFocused(item) || focusScrolledRef.current) return;
    focusScrolledRef.current = true;
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }));
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchAppointments(true);
  };

  const deleteAppointment = useCallback((item) => {
    Alert.alert('Delete Appointment', `Delete appointment for ${item.name}?`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setAppointments((prev) => prev.filter((a) => a.key !== item.key));
          try {
            await axiosInstance.delete(item.apiPath);
            showToast('Appointment deleted');
          } catch (err) {
            console.error('Error deleting appointment:', err?.message);
            showToast('Delete failed');
            fetchAppointments(true);
          }
        },
      },
    ]);
  }, [fetchAppointments, showToast]);

  // Tabs, cards and the list all follow the same date filter.
  const forDate = appointments.filter((item) => {
    if (dateFilter.mode === 'all') return true;
    if (!item.rawDate) return false;
    if (dateFilter.mode === 'single') return item.rawDate === dateFilter.from;
    return item.rawDate >= dateFilter.from && item.rawDate <= dateFilter.to;
  });
  const counts = {
    all: forDate.length,
    online: forDate.filter((a) => a.type === 'online').length,
    walkin: forDate.filter((a) => a.type === 'walkin').length,
    completed: forDate.filter((a) => a.status === 'Completed').length,
  };

  const visible = forDate.filter((item) => {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    if (tab !== 'all' && item.type !== tab) return false;
    if (q && !item.name.toLowerCase().includes(q) && item.token.toLowerCase() !== q) return false;
    if (statusFilter !== 'All' && item.status !== statusFilter) return false;
    if (clinicFilter !== 'All' && item.clinicName !== clinicFilter) return false;
    return true;
  });
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const first = visible.length ? (safePage - 1) * PAGE_SIZE : 0;
  const pageRows = visible.slice(first, first + PAGE_SIZE);
  const hasActiveFilters = dateFilter.mode !== 'all' || tab !== 'all' || statusFilter !== 'All' || clinicFilter !== 'All' || Boolean(query.trim());
  const clearFilters = () => {
    setDateFilter({ mode: 'all', from: '', to: '' });
    setTab('all');
    setStatusFilter('All');
    setClinicFilter('All');
    setQuery('');
  };

  const clinicOptions = ['All', ...new Set([
    ...clinics.map((clinic) => clinic.name),
    ...appointments.map((appointment) => appointment.clinicName || 'Not assigned'),
  ].map((name) => String(name || '').trim()).filter(Boolean))];
  const datePillLabel = dateFilter.mode === 'all'
    ? 'All dates'
    : dateFilter.mode === 'single'
      ? formatFilterDateLabel(dateFilter.from)
      : `${formatFilterDateLabel(dateFilter.from)} - ${formatFilterDateLabel(dateFilter.to)}`;
  const dateFilterTitle = dateFilter.mode === 'single' ? 'Particular date' : 'Date range';

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <Text style={s.title}>Appointments</Text>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#0D9488']} tintColor="#0D9488" />}
      >
        {/* Date calendar (opened from the date pill beside the list heading). */}
        <DateCalendarModal
          visible={calendarOpen}
          value={dateFilter}
          todayKey={today}
          onSelect={setDateFilter}
          onClose={() => setCalendarOpen(false)}
        />

        {/* All / Online / Walk-in tabs with counts. */}
        <View style={s.tabs}>
          {TABS.map((t) => {
            const active = tab === t.key;
            const content = (
              <>
                <Text style={[s.tabLabel, active && s.tabLabelActive]} numberOfLines={1}>{t.label}</Text>
                <View style={[s.tabCount, active && s.tabCountActive]}>
                  <Text translate={false} style={[s.tabCountText, active && s.tabCountTextActive]}>{counts[t.key]}</Text>
                </View>
              </>
            );
            // Active tab: the dashboard's teal gradient.
            return (
              <Pressable key={t.key} style={s.tabSlot} onPress={() => setTab(t.key)}>
                {active ? (
                  <LinearGradient colors={doctorGradient} {...gradientDirection} style={s.tab}>{content}</LinearGradient>
                ) : (
                  <View style={s.tab}>{content}</View>
                )}
              </Pressable>
            );
          })}
        </View>

        {/* Summary cards. */}
        <View style={s.cards}>
          <SummaryCard hero icon="users" value={counts.all} label="Total Appointments" />
          <SummaryCard icon="globe" value={counts.online} label="Online Appointments" />
          <SummaryCard icon="walk" value={counts.walkin} label="Walk-in Appointments" />
          <SummaryCard icon="check" value={counts.completed} label="Completed Appointments" />
        </View>

        {/* List heading with the date filter beside it — tap the date for the calendar. */}
        <View style={s.listHeader}>
          <View style={s.listHeadingRow}>
            <Text style={s.listTitle}>Appointments</Text>
            <View style={s.resultCount}>
              <Text translate={false} style={s.resultCountText}>{visible.length}</Text>
            </View>
          </View>
          <View style={s.toolbar}>
            <View style={s.search}>
              <AppIcon name="search" size={14} color="#94A3B8" />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search name or token" placeholderTextColor="#94A3B8" style={s.searchInput} />
            </View>
            <Pressable
              style={[s.filterButton, dateFilter.mode !== 'all' && s.filterButtonActive]}
              onPress={() => setCalendarOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Open date filters"
            >
              <AppIcon name="filter" size={18} color={dateFilter.mode !== 'all' ? '#FFFFFF' : '#0F766E'} strokeWidth={2} />
              {dateFilter.mode !== 'all' && <View style={s.filterActiveDot} />}
            </Pressable>
            <Pressable
              style={[s.clinicFilterButton, clinicFilter !== 'All' && s.clinicFilterButtonActive]}
              onPress={() => setClinicPickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Open clinic filter"
            >
              <AppIcon name="home" size={17} color="#0F766E" strokeWidth={2.1} />
              {clinicFilter !== 'All' && <View style={s.filterActiveDot} />}
            </Pressable>
            {hasActiveFilters && (
              <Pressable
                style={s.toolbarClearButton}
                onPress={clearFilters}
                accessibilityRole="button"
                accessibilityLabel="Clear appointment filters"
              >
                <AppIcon name="x" size={13} color="#0F766E" strokeWidth={2.2} />
                <Text style={s.clearFilterText}>Clear</Text>
              </Pressable>
            )}
          </View>

          {dateFilter.mode !== 'all' && (
            <Pressable style={s.dateIndicator} onPress={() => setCalendarOpen(true)}>
              <View style={s.dateIndicatorIcon}>
                <AppIcon name="calendar" size={16} color="#0D9488" strokeWidth={2.1} />
              </View>
              <View style={s.dateIndicatorCopy}>
                <Text style={s.dateIndicatorTitle}>{dateFilterTitle}</Text>
                <Text translate={false} style={s.dateIndicatorValue} numberOfLines={1}>{datePillLabel}</Text>
              </View>
              <AppIcon name="chevron-right" size={15} color="#64748B" strokeWidth={2.1} />
            </Pressable>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.segmentScroll} contentContainerStyle={s.segment}>
          {STATUS_FILTERS.map((label) => {
            const active = statusFilter === label;
            return (
              <Pressable key={label} style={[s.segmentItem, active && s.segmentItemActive]} onPress={() => setStatusFilter(label)}>
                <Text style={[s.segmentLabel, active && s.segmentLabelActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!!loadError && !loading && (
          <View style={s.empty}>
            <Text style={s.emptyText}>{loadError}</Text>
          </View>
        )}
        {loading ? (
          <View style={s.empty}>
            <AppIcon name="clock" size={26} color="#B7C0CE" strokeWidth={1.6} />
            <Text style={s.emptyText}>Loading appointments...</Text>
          </View>
        ) : visible.length === 0 ? (
          <View style={s.empty}>
            <AppIcon name="calendar" size={26} color="#B7C0CE" strokeWidth={1.6} />
            <Text style={s.emptyText}>
              {forDate.length === 0 ? 'No appointments for the selected date filter.' : 'No appointments match your filters.'}
            </Text>
          </View>
        ) : (
          <>
            {pageRows.map((item) => (
              <AppointmentListCard
                key={item.key}
                item={item}
                highlighted={isFocused(item)}
                onLayout={(e) => onCardLayout(item, e.nativeEvent.layout.y)}
                onDelete={deleteAppointment}
              />
            ))}
            <View style={s.pagination}>
              <Text style={s.pageInfo}>Showing {first + 1} to {Math.min(first + PAGE_SIZE, visible.length)} of {visible.length} appointments</Text>
              <View style={s.pageBtns}>
                <Pressable disabled={safePage === 1} onPress={() => setPage(safePage - 1)} style={[s.pageBtn, safePage === 1 && s.pageBtnDisabled]}>
                  <AppIcon name="chevron-left" size={15} color="#0D9488" strokeWidth={2.6} />
                </Pressable>
                <Text translate={false} style={s.pageNow}>{safePage} / {totalPages}</Text>
                <Pressable disabled={safePage === totalPages} onPress={() => setPage(safePage + 1)} style={[s.pageBtn, safePage === totalPages && s.pageBtnDisabled]}>
                  <AppIcon name="chevron-right" size={15} color="#0D9488" strokeWidth={2.6} />
                </Pressable>
              </View>
            </View>
          </>
        )}
      </ScrollView>
      <Modal visible={clinicPickerOpen} transparent animationType="fade" onRequestClose={() => setClinicPickerOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setClinicPickerOpen(false)}>
          <View style={s.sheet}>
            <View style={s.handle} />
            <Text style={s.sheetTitle}>Clinic</Text>
            {clinicOptions.map((option) => {
              const active = clinicFilter === option;
              return (
                <Pressable
                  key={option}
                  style={s.sheetOption}
                  onPress={() => {
                    setClinicFilter(option);
                    setClinicPickerOpen(false);
                  }}
                >
                  <Text translate={false} style={[s.sheetOptionText, active && s.sheetOptionTextActive]}>{option}</Text>
                  {active && <AppIcon name="check-mark" size={16} color="#0F766E" strokeWidth={2.6} />}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

// Dashboard overview look: white cards with a teal icon; the total is the
// gradient hero card.
function SummaryCard({ hero, icon, value, label }) {
  const body = (
    <>
      <View style={s.summaryMain}>
        <View style={[s.summaryIcon, hero && s.summaryIconHero]}>
          <AppIcon name={icon} size={16} color={hero ? '#FFFFFF' : colors.blue} strokeWidth={2.1} />
        </View>
        <View style={s.summaryCopy}>
          <Text style={[s.summaryLabel, hero && s.textOnGradient]} numberOfLines={2}>{label}</Text>
          <Text translate={false} style={[s.summaryValue, hero && s.textOnGradient]}>{value}</Text>
        </View>
      </View>
    </>
  );
  return hero ? (
    <LinearGradient colors={doctorGradient} {...gradientDirection} style={[s.summaryCard, s.summaryHero]}>{body}</LinearGradient>
  ) : (
    <View style={s.summaryCard}>{body}</View>
  );
}

const getInitials = (name) => name.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

function AppointmentListCard({ item, highlighted, onLayout, onDelete }) {
  const status = STATUS_META[item.status] || STATUS_META.Pending;
  const type = TYPE_META[item.type];
  const muted = item.status === 'Completed' || item.status === 'Cancelled';
  const info = [item.age ? `${item.age} yrs` : '', item.gender].filter(Boolean).join(' | ');

  return (
    <View onLayout={onLayout} style={[s.card, item.isEmergency && s.cardEmergency, highlighted && s.cardHighlighted]}>
      {highlighted && (
        <View style={s.fromNotification}>
          <AppIcon name="bell" size={11} color="#0D9488" strokeWidth={2.2} />
          <Text style={s.fromNotificationText}>From notification</Text>
        </View>
      )}
      <View style={s.cardTop}>
        <View style={s.tokenCol}>
          <Text translate={false} style={[s.tokenText, item.isEmergency && s.tokenEmergency]}>
            {item.isEmergency ? 'SOS' : item.token ? `#${item.token}` : '—'}
          </Text>
        </View>
        {/* Patients only have cartoon avatars (never a real photo), which often
            don't match their gender — show initials in a gender colour instead. */}
        <View style={[s.avatar, /^f/i.test(item.gender) ? s.avatarFemale : /^m/i.test(item.gender) ? s.avatarMale : null]}>
          <Text translate={false} style={s.avatarText}>{getInitials(item.name)}</Text>
        </View>
        <View style={s.grow}>
          <Text translate={false} style={[s.name, muted && s.nameMuted]} numberOfLines={1}>{item.name}</Text>
          {!!info && <Text translate={false} style={s.metaLine} numberOfLines={1}>{info}</Text>}
        </View>
        <View style={[s.typeBadge, { backgroundColor: type.bg }]}>
          <AppIcon name={type.icon} size={12} color={type.color} strokeWidth={2.2} />
          <Text style={[s.typeText, { color: type.color }]}>{type.label}</Text>
        </View>
      </View>

      {(item.reason || (item.clinicName && item.clinicName !== 'Not assigned')) && (
        <View style={s.reasonRow}>
          {!!item.reason && <Text translate={false} style={s.reasonText} numberOfLines={1}>{item.reason}</Text>}
          {!!item.clinicName && item.clinicName !== 'Not assigned' && (
            <View style={s.clinicBadge} accessibilityLabel={`Clinic: ${item.clinicName}`}>
              <AppIcon name="home" size={11} color="#0F766E" strokeWidth={2.2} />
              <Text translate={false} style={s.clinicBadgeText} numberOfLines={1}>{item.clinicName}</Text>
            </View>
          )}
        </View>
      )}

      <View style={s.cardBottom}>
        <AppIcon name="clock" size={13} color="#64748B" strokeWidth={2} />
        <Text translate={false} style={s.timeText} numberOfLines={1}>
          {item.rawDate ? formatDateLabel(item.rawDate) : 'Date N/A'}
          {!item.isEmergency && item.time ? `  ·  ${item.time}` : ''}
          {item.mode !== 'In-clinic' ? `  ·  ${item.mode}` : ''}
        </Text>
        <View style={[s.statusPill, { backgroundColor: status.bg }]}>
          <Text style={[s.statusText, { color: status.color }]}>{item.status}</Text>
        </View>
        <Pressable style={s.iconButton} onPress={() => onDelete(item)} hitSlop={6}>
          <AppIcon name="trash" size={14} color="#94A3B8" strokeWidth={1.9} />
        </Pressable>
      </View>
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { height: 60, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  backButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  content: { padding: 14, paddingBottom: 28 },

  tabs: { flexDirection: 'row', backgroundColor: '#FFF', borderRadius: 14, borderWidth: 1, borderColor: '#CCFBF1', padding: 4, ...shadow },
  tabSlot: { flex: 1 },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10 },
  tabLabel: { fontSize: 13.5, fontWeight: '700', color: '#475569', flexShrink: 1 },
  tabLabelActive: { color: '#FFFFFF' },
  tabCount: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#CCFBF1' },
  tabCountActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  tabCountText: { fontSize: 11.5, fontWeight: '800', color: colors.navy },
  tabCountTextActive: { color: '#FFFFFF' },

  cards: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 10 },
  summaryCard: { width: '48.5%', height: 78, borderRadius: 13, padding: 11, marginBottom: 8, justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.line, ...shadow },
  summaryHero: { borderWidth: 0 },
  summaryMain: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E6F7F5' },
  summaryIconHero: { backgroundColor: 'rgba(255,255,255,0.22)' },
  textOnGradient: { color: '#FFFFFF' },
  summaryValue: { fontSize: 20, lineHeight: 22, fontWeight: '800', color: '#0F172A', marginTop: 3 },
  summaryLabel: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: '#475569' },

  listHeader: { gap: 9, marginTop: 8, marginBottom: 10 },
  listHeadingRow: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 7 },
  listTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  resultCount: { minWidth: 25, height: 25, borderRadius: 13, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E6F7F5' },
  resultCountText: { fontSize: 11.5, fontWeight: '800', color: '#0F766E' },
  clearFilterText: { fontSize: 11.5, fontWeight: '700', color: '#0F766E' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, height: 40, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 11, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11 },
  searchInput: { flex: 1, fontSize: 13, color: '#0F172A', paddingVertical: 0, marginLeft: 7 },
  filterButton: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4' },
  filterButtonActive: { backgroundColor: '#E6F6F3', borderColor: '#0D9488' },
  clinicFilterButton: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4' },
  clinicFilterButtonActive: { backgroundColor: '#E6F6F3', borderColor: '#0D9488' },
  toolbarClearButton: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, borderRadius: 11, backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4' },
  filterActiveDot: { position: 'absolute', top: 7, right: 7, width: 6, height: 6, borderRadius: 3, backgroundColor: '#FDE68A', borderWidth: 1, borderColor: '#FFFFFF' },
  dateIndicator: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 12, backgroundColor: '#F8FFFD', borderWidth: 1, borderColor: '#BFE8E1' },
  dateIndicatorIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E6F7F5' },
  dateIndicatorCopy: { flex: 1, minWidth: 0 },
  dateIndicatorTitle: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: '#0F766E', textTransform: 'uppercase', letterSpacing: 0.4 },
  dateIndicatorValue: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: '#0F172A', marginTop: 1 },

  segmentScroll: { marginTop: 10, marginBottom: 12, marginHorizontal: -14, flexGrow: 0 },
  segment: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  segmentItem: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0' },
  segmentItemActive: { backgroundColor: '#F0FDFA', borderColor: '#5EEAD4' },
  segmentLabel: { fontSize: 12.5, fontWeight: '600', color: '#475569' },
  segmentLabelActive: { color: '#0F766E', fontWeight: '700' },

  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.28)' },
  sheet: { maxHeight: '78%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28 },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 14 },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A', marginBottom: 8 },
  sheetOption: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  sheetOptionText: { fontSize: 14, color: '#334155' },
  sheetOptionTextActive: { color: '#0F766E', fontWeight: '800' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 8 },
  pageInfo: { flex: 1, fontSize: 12, color: '#667085' },
  pageBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CDE7E3', alignItems: 'center', justifyContent: 'center' },
  pageBtnDisabled: { opacity: 0.4 },
  pageNow: { fontSize: 12.5, fontWeight: '700', color: '#344054' },

  card: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#CCFBF1', borderRadius: 14, padding: 12, marginBottom: 10, ...shadow },
  cardEmergency: { borderColor: '#FECACA' },
  cardHighlighted: { borderColor: '#0D9488', borderWidth: 2, backgroundColor: '#F0FDFA' },
  fromNotification: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#E6F7F5', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, marginBottom: 9 },
  fromNotificationText: { fontSize: 11, fontWeight: '700', color: '#0D9488' },
  grow: { flex: 1 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tokenCol: { width: 34, alignItems: 'center' },
  tokenText: { fontSize: 14, fontWeight: '800', color: colors.navy },
  tokenEmergency: { color: '#DC2626' },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  avatarMale: { backgroundColor: '#3B82F6' },
  avatarFemale: { backgroundColor: '#EC4899' },
  name: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  nameMuted: { color: '#475569' },
  metaLine: { fontSize: 12, color: '#64748B', marginTop: 2 },
  typeBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  typeText: { fontSize: 12, fontWeight: '700' },
  reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9, marginLeft: 44, minWidth: 0 },
  reasonText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, color: '#334155' },
  clinicBadge: { maxWidth: '46%', minHeight: 27, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 14, backgroundColor: '#E6F7F5', borderWidth: 1, borderColor: '#B7EDE5' },
  clinicBadgeText: { flexShrink: 1, fontSize: 11, lineHeight: 14, fontWeight: '800', color: '#0F766E' },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingTop: 9, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  timeText: { flex: 1, fontSize: 12, color: '#64748B' },
  statusPill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 11.5, fontWeight: '700' },
  iconButton: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyText: { fontSize: 13, color: '#94A3B8' },
});
