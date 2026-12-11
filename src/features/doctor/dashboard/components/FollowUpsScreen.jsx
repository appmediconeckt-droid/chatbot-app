
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../../../components/TranslatedText';
import TextInput from '../../../../components/TranslatedTextInput';
import LinearGradient from 'react-native-linear-gradient';
import AppIcon from '../icons/AppIcon';
import NewFollowUpScreen from './NewFollowUpScreen';
import FollowUpDetailsScreen from './FollowUpDetailsScreen';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import { useDoctorBack } from '../useDoctorBack';
import { CLINICIAN_GRADIENT } from '../../../../theme/palette';
import { formatLocalDateKey } from '../api/doctorAppointments';
import { loadDoctorClinics } from '../api/doctorClinics';
import useLiveRefresh from '../../../../hooks/useLiveRefresh';
import {
  apiErrorMessage,
  cancelFollowUp,
  getCurrentDoctor,
  loadAppointmentPatients,
  loadFollowUpsForDoctor,
  normalizeDateInput,
} from '../api/doctorFollowUps';
import displayLocale from '../../../../utils/displayLocale';

// One palette for the whole screen: teal brand + semantic status colors.
const STATUS_META = {
  pending: { label: 'Pending', fg: '#B45309', bg: '#FEF3C7', strip: '#F59E0B', icon: 'clock' },
  upcoming: { label: 'Upcoming', fg: '#1D4ED8', bg: '#DBEAFE', strip: '#3B82F6', icon: 'calendar' },
  due_today: { label: 'Due Today', fg: '#047857', bg: '#D1FAE5', strip: '#10B981', icon: 'calendar' },
  booked: { label: 'Booked', fg: '#4338CA', bg: '#E0E7FF', strip: '#6366F1', icon: 'calendar' },
  arrived: { label: 'Arrived', fg: '#0E7490', bg: '#CFFAFE', strip: '#06B6D4', icon: 'user' },
  in_progress: { label: 'In Progress', fg: '#0F766E', bg: '#CCFBF1', strip: '#14B8A6', icon: 'pulse' },
  completed: { label: 'Completed', fg: '#15803D', bg: '#DCFCE7', strip: '#22C55E', icon: 'check-mark' },
  missed: { label: 'Missed', fg: '#B91C1C', bg: '#FEE2E2', strip: '#EF4444', icon: 'warning' },
  cancelled: { label: 'Cancelled', fg: '#475569', bg: '#F1F5F9', strip: '#94A3B8', icon: 'x' },
};
const TYPE_META = {
  routine: { label: 'Routine', fg: '#0369A1', bg: '#E0F2FE' },
  urgent: { label: 'Urgent', fg: '#BE123C', bg: '#FFE4E6' },
  consultation: { label: 'Consultation', fg: '#6D28D9', bg: '#EDE9FE' },
};
const VISIT_META = {
  online: { label: 'Online', fg: '#0F766E', bg: '#CCFBF1', icon: 'globe' },
  clinic: { label: 'Clinic', fg: '#C2410C', bg: '#FFEDD5', icon: 'home' },
};
const STATUS_LABEL = Object.fromEntries(Object.entries(STATUS_META).map(([key, meta]) => [key, meta.label]));
const STATUS_FILTERS = [['all', 'All'], ...Object.entries(STATUS_META).map(([key, meta]) => [key, meta.label])];
const TYPE_FILTERS = [['all', 'All Types'], ['routine', 'Routine'], ['urgent', 'Urgent'], ['consultation', 'Consultation']];
const VISIT_FILTERS = [['all', 'All Visits'], ['online', 'Online'], ['clinic', 'Clinic']];

const getInitials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '??';

const formatTime = (hhmm) => {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};

const toCard = (fu) => {
  const key = normalizeDateInput(fu.followUpDate);
  const d = key ? new Date(`${key}T00:00:00`) : null;
  const todayKey = formatLocalDateKey();
  return {
    key: String(fu.id),
    initial: getInitials(fu.name),
    name: fu.name,
    subline: [fu.age !== 'N/A' ? `${fu.age} yrs` : null, fu.gender, fu.phone !== 'N/A' ? fu.phone : null].filter(Boolean).join(' • ') || 'No contact details',
    date: d ? d.toLocaleDateString(displayLocale('en-US'), { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date not set',
    isToday: key === todayKey,
    time: formatTime(fu.followUpTime),
    notes: fu.notes && fu.notes !== 'N/A' ? fu.notes : '',
    typeMeta: TYPE_META[fu.followUpType] || TYPE_META.routine,
    visitMeta: VISIT_META[fu.visitType] || VISIT_META.online,
    statusMeta: STATUS_META[fu.followUpStatus] || { ...STATUS_META.pending, label: fu.followUpStatus || 'Pending' },
    clinicName: fu.clinicName || '',
    completed: fu.followUpStatus === 'completed',
    canEdit: fu.followUpStatus === 'missed',
  };
};

export default function FollowUpsScreen({ onBack }) {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [doctor, setDoctor] = useState(null);
  const [patients, setPatients] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [clinics, setClinics] = useState([]);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [filterVisit, setFilterVisit] = useState('all');
  const [filterClinic, setFilterClinic] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Which filter dropdown sheet is open: 'status' | 'type' | 'visit' | 'clinic' | null.
  const [openFilter, setOpenFilter] = useState(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [buttonRefreshing, setButtonRefreshing] = useState(false);
  const [apiError, setApiError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState(false);
  // The follow-up whose ⋮ actions sheet is open. 
  const [actionFor, setActionFor] = useState(null);

  useEffect(() => { getCurrentDoctor().then(setDoctor); }, []);

  const loadData = useCallback(async () => {
    if (!doctor) return;
    if (!doctor.id) {
      setApiError('Doctor id not found. Please login again.');
      setLoading(false);
      return;
    }
    try {
      setApiError('');
      const [appointmentPatients, clinicList] = await Promise.all([
        loadAppointmentPatients(doctor.id),
        loadDoctorClinics(String(doctor.id)).catch(() => []),
      ]);
      setPatients(appointmentPatients);
      setClinics(clinicList);
      setFollowUps(await loadFollowUpsForDoctor(doctor.id, appointmentPatients, doctor.name, clinicList));
    } catch (err) {
      setApiError(apiErrorMessage(err, 'Failed to load follow-ups'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [doctor]);

  useEffect(() => { loadData(); }, [loadData]);
  useLiveRefresh(loadData, ['followups:updated'], 30000, 60000);

  useDoctorBack(() => {
    if (editing) setEditing(null);
    else if (creating) setCreating(false);
    else if (viewing) setViewing(null);
    else return false;
    return true;
  });

  const handleCancel = (followUp) => {
    Alert.alert('Cancel Follow-up', 'Are you sure you want to cancel this follow-up?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel follow-up',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await cancelFollowUp(followUp.id);
            setViewing(null);
            await loadData();
            showToast('Follow-up cancelled');
          } catch (err) {
            Alert.alert('Could not cancel', apiErrorMessage(err, 'Failed to cancel follow-up'));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const openMore = (followUp) => setActionFor(followUp);
  // Runs a sheet action after the sheet has closed.
  const fromSheet = (action) => () => {
    const followUp = actionFor;
    setActionFor(null);
    if (followUp) action(followUp);
  };

  if (creating || editing) {
    return (
      <NewFollowUpScreen
        doctor={doctor}
        patients={patients}
        followUp={editing}
        onBack={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { setViewing(null); loadData(); }}
      />
    );
  }

  if (viewing) {
    return (
      <FollowUpDetailsScreen
        followUp={viewing}
        busy={busy}
        onBack={() => setViewing(null)}
        onEdit={() => setEditing(viewing)}
        onCancel={() => handleCancel(viewing)}
      />
    );
  }

  const term = query.trim().toLowerCase();
  const clinicNames = [...new Set([
    ...clinics.map((clinic) => clinic.name),
    ...followUps.map((followUp) => followUp.clinicName),
  ].filter(Boolean))];
  const clinicFilters = [['all', 'All Clinics'], ...clinicNames.map((name) => [name, name])];
  const visible = followUps.filter((x) => {
    if (filterStatus !== 'all' && x.followUpStatus !== filterStatus) return false;
    if (filterType !== 'all' && x.followUpType !== filterType) return false;
    if (filterVisit !== 'all' && x.visitType !== filterVisit) return false;
    if (filterClinic !== 'all' && x.clinicName !== filterClinic) return false;
    if (term && !(x.name.toLowerCase().includes(term) || String(x.phone).includes(term) || String(x.doctor).toLowerCase().includes(term))) return false;
    return true;
  });

  const todayKey = formatLocalDateKey();
  const dueToday = followUps.filter((x) => x.followUpStatus !== 'completed' && normalizeDateInput(x.followUpDate) === todayKey).length;
  const pendingCount = followUps.filter((x) => x.followUpStatus === 'pending').length;
  const completedCount = followUps.filter((x) => x.followUpStatus === 'completed').length;

  const statusCount = (value) => (value === 'all' ? followUps.length : followUps.filter((x) => x.followUpStatus === value).length);
  const missedCount = followUps.filter((x) => x.followUpStatus === 'missed').length;
  const hasActiveFilters = Boolean(query.trim()) || filterStatus !== 'all' || filterType !== 'all' || filterVisit !== 'all' || filterClinic !== 'all';
  const activeFilterCount = [filterStatus !== 'all', filterType !== 'all', filterVisit !== 'all', filterClinic !== 'all'].filter(Boolean).length;
  const clearFilters = () => {
    setQuery('');
    setFilterStatus('all');
    setFilterType('all');
    setFilterVisit('all');
    setFilterClinic('all');
    setOpenFilter(null);
  };

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <View style={s.flex}>
          <Text style={s.title}>Follow-ups</Text>
          <Text style={s.headerSub}>Track and manage patient follow-up visits</Text>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} colors={['#0D9488']} />}
      >
        {!!apiError && (
          <View style={s.errorBox}>
            <AppIcon name="warning" size={14} color="#B91C1C" />
            <Text style={s.errorText}>{apiError}</Text>
          </View>
        )}

        {/* Summary */}
        <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
          <View style={s.heroTop}>
            <View>
              <Text style={s.heroLabel}>Total follow-ups</Text>
              <Text style={s.heroValue}>{followUps.length}</Text>
            </View>
            {/* Refresh: re-reads the follow-ups (it used to be only an icon). */}
            <Pressable
              onPress={() => {
                if (buttonRefreshing) return;
                // Own spinner on the button only — not the pull-down spinner.
                setButtonRefreshing(true);
                loadData().finally(() => setButtonRefreshing(false));
              }}
              disabled={buttonRefreshing}
              style={({ pressed }) => [s.heroIcon, pressed && s.pressed]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Refresh follow-ups"
            >
              {buttonRefreshing
                ? <ActivityIndicator size="small" color="#FFFFFF" />
                : <AppIcon name="refresh" size={22} color="#FFF" strokeWidth={2} />}
            </Pressable>
          </View>
          <View style={s.heroStats}>
            <HeroStat label="Due today" value={dueToday} />
            <HeroStat label="Pending" value={pendingCount} />
            <HeroStat label="Missed" value={missedCount} />
            <HeroStat label="Completed" value={completedCount} />
          </View>
        </LinearGradient>

        {/* Search */}
        <View style={s.searchRow}>
          <View style={s.search}>
            <AppIcon name="search" size={16} color="#0D9488" />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search by patient, phone or doctor" placeholderTextColor="#94A3B8" style={s.input} />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={8}><AppIcon name="x" size={14} color="#98A2B3" /></Pressable>
            )}
          </View>
          <Pressable
            onPress={() => setFiltersOpen((open) => !open)}
            style={[s.filterButton, filtersOpen && s.filterButtonActive]}
            accessibilityRole="button"
            accessibilityLabel="Show follow-up filters"
          >
            <AppIcon name="filter" size={17} color="#0D9488" strokeWidth={2.2} />
            {activeFilterCount > 0 && <View style={s.filterBadge}><Text translate={false} style={s.filterBadgeText}>{activeFilterCount}</Text></View>}
          </Pressable>
        </View>

        {/* Status, type and clinic filters open from the icon beside search. */}
        {filtersOpen && <View style={s.filterRow}>
          <FilterDropdown
            label="Status"
            value={`${STATUS_FILTERS.find(([v]) => v === filterStatus)?.[1]} (${statusCount(filterStatus)})`}
            active={filterStatus !== 'all'}
            onPress={() => setOpenFilter('status')}
          />
          <FilterDropdown
            label="Type"
            value={TYPE_FILTERS.find(([v]) => v === filterType)?.[1]}
            dotColor={TYPE_META[filterType]?.fg}
            active={filterType !== 'all'}
            onPress={() => setOpenFilter('type')}
          />
          <FilterDropdown
            label="Visit"
            value={VISIT_FILTERS.find(([value]) => value === filterVisit)?.[1] || 'All Visits'}
            dotColor={VISIT_META[filterVisit]?.fg}
            active={filterVisit !== 'all'}
            onPress={() => setOpenFilter('visit')}
          />
          <FilterDropdown
            label="Clinic"
            value={clinicFilters.find(([value]) => value === filterClinic)?.[1] || filterClinic}
            active={filterClinic !== 'all'}
            onPress={() => setOpenFilter('clinic')}
          />
        </View>}
        {hasActiveFilters && (
          <View style={s.resultRow}>
            <Text style={s.resultText}>{visible.length} {visible.length === 1 ? 'follow-up' : 'follow-ups'} found</Text>
            <Pressable onPress={clearFilters} hitSlop={8}><Text style={s.clearText}>Clear filters</Text></Pressable>
          </View>
        )}

        <View style={s.listHeader}>
          <Text style={s.section}>{filterStatus === 'all' ? 'All follow-ups' : `${STATUS_LABEL[filterStatus]} follow-ups`}</Text>
          <Text style={s.listCount}>{visible.length} shown</Text>
        </View>

        {loading ? (
          <View style={s.empty}>
            <ActivityIndicator color="#0D9488" />
            <Text style={s.emptyText}>Loading follow-ups...</Text>
          </View>
        ) : visible.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><AppIcon name="calendar" size={26} color="#0D9488" /></View>
            <Text style={s.emptyTitle}>{followUps.length === 0 ? 'No follow-ups yet' : 'No follow-ups match'}</Text>
            <Text style={s.emptyText}>
              {followUps.length === 0 ? 'Create a follow-up to remind a patient to come back.' : 'Try another filter or search term.'}
            </Text>
            {hasActiveFilters && <Pressable onPress={clearFilters} hitSlop={8}><Text style={s.clearText}>Clear filters</Text></Pressable>}
            {followUps.length === 0 && !!doctor?.id && (
              <Pressable style={s.emptyBtn} onPress={() => setCreating(true)}><Text style={s.emptyBtnText}>＋ New Follow-up</Text></Pressable>
            )}
          </View>
        ) : (
          visible.map((fu) => {
            const card = toCard(fu);
            return (
              <PatientCard
                key={card.key}
                card={card}
                busy={busy}
                onPress={() => setViewing(fu)}
                onMore={() => openMore(fu)}
                onEdit={() => setEditing(fu)}
              />
            );
          })
        )}
      </ScrollView>
      <Pressable onPress={() => setCreating(true)} style={s.fabWrap} disabled={!doctor?.id}>
        <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.fab}>
          <AppIcon name="plus" size={18} color="#FFF" strokeWidth={2.6} />
          <Text style={s.fabText}>New</Text>
        </LinearGradient>
      </Pressable>

      {/* ⋮ actions: change status, edit, delete */}
      <Modal visible={Boolean(actionFor)} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setActionFor(null)}>
        <Pressable style={s.sheetOverlay} onPress={() => setActionFor(null)}>
          {!!actionFor && (() => {
            const card = toCard(actionFor);
            return (
              <Pressable style={[s.sheet, { paddingBottom: 18 + insets.bottom }]} onPress={() => {}}>
                <View style={s.sheetHandle} />
                <View style={s.actionHead}>
                  <View style={[s.avatar, { backgroundColor: card.statusMeta.bg }]}>
                    <Text translate={false} style={[s.avatarText, { color: card.statusMeta.fg }]}>{card.initial}</Text>
                  </View>
                  <View style={s.flex}>
                    <Text translate={false} style={s.name} numberOfLines={1}>{card.name}</Text>
                    <View style={s.actionChips}>
                      <View style={[s.actionChip, { backgroundColor: card.statusMeta.bg }]}>
                        <Text style={[s.actionChipText, { color: card.statusMeta.fg }]}>{card.statusMeta.label}</Text>
                      </View>
                      {!!card.typeMeta && (
                        <View style={[s.actionChip, { backgroundColor: card.typeMeta.bg }]}>
                          <Text style={[s.actionChipText, { color: card.typeMeta.fg }]}>{card.typeMeta.label}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>

                {actionFor.followUpStatus === 'missed' && (
                  <>
                    <Pressable style={({ pressed }) => [s.actionRow, pressed && s.actionRowPressed]} onPress={fromSheet((fu) => setEditing(fu))}>
                      <View style={[s.actionIcon, s.actionIconEdit]}>
                        <AppIcon name="edit" size={17} color="#0D9488" strokeWidth={2.2} />
                      </View>
                      <Text style={s.actionText}>Update follow-up</Text>
                      <AppIcon name="chevron-right" size={16} color="#98A2B3" />
                    </Pressable>
                    <Pressable style={({ pressed }) => [s.actionRow, pressed && s.actionRowPressed]} onPress={fromSheet(handleCancel)}>
                      <View style={[s.actionIcon, s.actionIconDanger]}>
                        <AppIcon name="x" size={17} color="#DC2626" strokeWidth={2.2} />
                      </View>
                      <Text style={[s.actionText, s.actionTextDanger]}>Cancel follow-up</Text>
                    </Pressable>
                  </>
                )}

                <Pressable style={({ pressed }) => [s.actionClose, pressed && s.pressed]} onPress={() => setActionFor(null)}>
                  <Text style={s.actionCloseText}>Close</Text>
                </Pressable>
              </Pressable>
            );
          })()}
        </Pressable>
      </Modal>

      {/* Options sheet for the Status / Type dropdowns */}
      <Modal visible={openFilter !== null} transparent animationType="fade" onRequestClose={() => setOpenFilter(null)}>
        <Pressable style={s.sheetOverlay} onPress={() => setOpenFilter(null)}>
          <View style={[s.sheet, { paddingBottom: 28 + insets.bottom }]}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>{openFilter === 'type' ? 'Follow-up type' : openFilter === 'visit' ? 'Visit type' : openFilter === 'clinic' ? 'Clinic' : 'Follow-up status'}</Text>
            {(openFilter === 'type' ? TYPE_FILTERS : openFilter === 'visit' ? VISIT_FILTERS : openFilter === 'clinic' ? clinicFilters : STATUS_FILTERS).map(([value, label]) => {
              const selected = openFilter === 'type'
                ? filterType === value
                : openFilter === 'visit'
                  ? filterVisit === value
                  : openFilter === 'clinic' ? filterClinic === value : filterStatus === value;
              const dot = openFilter === 'type'
                ? TYPE_META[value]?.fg
                : openFilter === 'visit'
                  ? VISIT_META[value]?.fg
                  : openFilter === 'clinic' ? '#0D9488' : STATUS_META[value]?.strip;
              return (
                <Pressable
                  key={value}
                  style={({ pressed }) => [s.sheetOption, pressed && s.pressed]}
                  onPress={() => {
                    if (openFilter === 'type') setFilterType(value);
                    else if (openFilter === 'visit') setFilterVisit(value);
                    else if (openFilter === 'clinic') setFilterClinic(value);
                    else setFilterStatus(value);
                    setOpenFilter(null);
                  }}
                >
                  <View style={[s.sheetDot, { backgroundColor: dot || '#CBD5E1' }]} />
                  <Text style={[s.sheetOptionText, selected && s.sheetOptionTextActive]}>{label}</Text>
                  {openFilter === 'status' && (
                    <Text translate={false} style={s.sheetCount}>{statusCount(value)}</Text>
                  )}
                  {selected && <AppIcon name="check-mark" size={16} color="#0D9488" strokeWidth={2.6} />}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function FilterDropdown({ label, value, dotColor, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.dropdown, active && s.dropdownActive, pressed && s.pressed]}>
      <View style={s.dropdownTextWrap}>
        <Text style={s.dropdownLabel}>{label}</Text>
        <View style={s.dropdownValueRow}>
          {!!dotColor && <View style={[s.typeDot, { backgroundColor: dotColor }]} />}
          <Text style={[s.dropdownValue, active && s.dropdownValueActive]} numberOfLines={1}>{value}</Text>
        </View>
      </View>
      <AppIcon name="chevron-down" size={15} color={active ? '#0D9488' : '#667085'} strokeWidth={2.2} />
    </Pressable>
  );
}

// Count only — not tappable (the Status filter below does the filtering).
function HeroStat({ label, value }) {
  return (
    <View style={s.heroStat}>
      <Text translate={false} style={s.heroStatValue}>{value}</Text>
      <Text style={s.heroStatLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function PatientCard({ card, onPress, onMore, onEdit }) {
  const { statusMeta, typeMeta, visitMeta } = card;
  const interactive = card.canEdit;
  return (
    <Pressable disabled={!interactive} onPress={interactive ? onPress : undefined} style={({ pressed }) => [s.card, pressed && s.pressed]}>
      <View style={[s.strip, { backgroundColor: statusMeta.strip }]} />
      <View style={s.cardBody}>
        <View style={s.cardTop}>
          <View style={[s.avatar, { backgroundColor: statusMeta.bg }]}>
            <Text translate={false} style={[s.avatarText, { color: statusMeta.fg }]}>{card.initial}</Text>
          </View>
          <View style={s.flex}>
            <Text translate={false} style={s.name} numberOfLines={1}>{card.name}</Text>
            <Text translate={false} style={s.subline} numberOfLines={1}>{card.subline}</Text>
          </View>
          {interactive && (
            <Pressable onPress={onMore} hitSlop={10} style={s.moreBtn}>
              <AppIcon name="more" size={18} color="#667085" />
            </Pressable>
          )}
        </View>

        <View style={s.chips}>
          <View style={[s.chip, card.isToday && s.chipToday]}>
            <AppIcon name="calendar" size={12} color={card.isToday ? '#FFF' : '#0F766E'} />
            <Text style={[s.chipText, card.isToday && s.chipTextToday]}>{card.isToday ? 'Today' : card.date}</Text>
          </View>
          {!!card.time && (
            <View style={s.chip}>
              <AppIcon name="clock" size={12} color="#0F766E" />
              <Text style={s.chipText}>{card.time}</Text>
            </View>
          )}
          <View style={[s.chip, { backgroundColor: typeMeta.bg }]}>
            <Text style={[s.chipText, { color: typeMeta.fg }]}>{typeMeta.label}</Text>
          </View>
          <View style={[s.visitBadge, { backgroundColor: visitMeta.bg }]} accessibilityLabel={`Visit type: ${visitMeta.label}`}>
            <AppIcon name={visitMeta.icon} size={12} color={visitMeta.fg} strokeWidth={2.1} />
            <Text style={[s.visitBadgeText, { color: visitMeta.fg }]}>{visitMeta.label}</Text>
          </View>
          {!!card.clinicName && (
            <View style={s.clinicBadge} accessibilityLabel={`Clinic: ${card.clinicName}`}>
              <AppIcon name="home" size={12} color="#0F766E" strokeWidth={2.1} />
              <Text translate={false} style={s.clinicBadgeText} numberOfLines={1}>{card.clinicName}</Text>
            </View>
          )}
        </View>

        {!!card.notes && <Text translate={false} style={s.notes} numberOfLines={2}>{card.notes}</Text>}

        <View style={s.cardFooter}>
          <View style={[s.statusPill, { backgroundColor: statusMeta.bg }]}>
            <AppIcon name={statusMeta.icon} size={11} color={statusMeta.fg} strokeWidth={2.6} />
            <Text style={[s.statusText, { color: statusMeta.fg }]}>{statusMeta.label}</Text>
          </View>
          <View style={s.footerActions}>
            {card.canEdit && (
              <Pressable onPress={onEdit} style={({ pressed }) => [s.updateBtn, pressed && s.pressed]} hitSlop={6}>
                <AppIcon name="edit" size={12} color="#0D9488" strokeWidth={2.4} />
                <Text style={s.updateText}>Update</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  header: { minHeight: 64, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D7E7E4', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, paddingVertical: 8 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F0FDFA', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontSize: 21, fontWeight: '800', color: '#0D9488' },
  headerSub: { fontSize: 12, color: '#667085', marginTop: 1 },
  content: { padding: 14, paddingBottom: 96 },

  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', borderRadius: 12, padding: 10, marginBottom: 12 },
  errorText: { flex: 1, fontSize: 12.5, color: '#B91C1C' },

  hero: { borderRadius: 20, padding: 16, shadowColor: '#0F766E', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 5 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
  heroValue: { fontSize: 34, fontWeight: '800', color: '#FFF', marginTop: 2 },
  heroIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  heroStats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  heroStat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 14, paddingVertical: 10, alignItems: 'center' },
  heroStatValue: { fontSize: 19, fontWeight: '800', color: '#FFF' },
  heroStatLabel: { fontSize: 10.5, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 2 },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 12 },
  search: { flex: 1, height: 48, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#CDE7E3', borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  filterButton: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4', position: 'relative' },
  filterButtonActive: { backgroundColor: '#CCFBF1', borderColor: '#0D9488' },
  filterBadge: { position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DC2626', borderWidth: 2, borderColor: '#FFF' },
  filterBadgeText: { color: '#FFF', fontSize: 9, lineHeight: 11, fontWeight: '800' },
  input: { flex: 1, fontSize: 14, color: '#17243A', paddingVertical: 0 },

  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12, marginBottom: 14 },
  dropdown: { flexBasis: '48%', flexGrow: 1, minWidth: 0, height: 52, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#CDE7E3', borderRadius: 14, paddingHorizontal: 12 },
  dropdownActive: { borderColor: '#0D9488', backgroundColor: '#F0FDFA' },
  dropdownTextWrap: { flex: 1, minWidth: 0 },
  dropdownLabel: { fontSize: 10.5, fontWeight: '700', color: '#667085', letterSpacing: 0.3 },
  dropdownValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dropdownValue: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: '#17243A' },
  dropdownValueActive: { color: '#0F766E' },
  typeDot: { width: 8, height: 8, borderRadius: 4 },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  resultText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#0F766E' },
  clearText: { fontSize: 13, fontWeight: '800', color: '#0F766E' },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(18,28,45,.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: 28 },
  sheetHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: '#D0D5DD', alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: '#17243A', marginBottom: 6 },
  sheetOption: { height: 50, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: '#EEF3F2' },
  sheetDot: { width: 10, height: 10, borderRadius: 5 },
  sheetOptionText: { flex: 1, fontSize: 15, fontWeight: '600', color: '#26364D' },
  sheetOptionTextActive: { fontWeight: '800', color: '#0D9488' },
  actionHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 14, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: '#EEF3F2' },
  actionChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  actionChip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  actionChipText: { fontSize: 11.5, fontWeight: '800' },
  actionSection: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: '#98A2B3', textTransform: 'uppercase', marginTop: 10, marginBottom: 4 },
  actionRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 6, borderRadius: 12 },
  actionRowPressed: { backgroundColor: '#F4F7F9' },
  actionIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  actionIconEdit: { backgroundColor: '#F0FDFA' },
  actionIconDanger: { backgroundColor: '#FEF2F2' },
  actionText: { flex: 1, fontSize: 15, fontWeight: '700', color: '#26364D' },
  actionTextDanger: { color: '#DC2626' },
  actionDivider: { height: 1, backgroundColor: '#EEF3F2', marginVertical: 8 },
  actionClose: { height: 48, borderRadius: 14, backgroundColor: '#F2F4F7', alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  actionCloseText: { fontSize: 15, fontWeight: '800', color: '#344054' },
  sheetCount: { fontSize: 13, fontWeight: '800', color: '#0F766E', backgroundColor: '#F0FDFA', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },

  listHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 16 },
  section: { fontSize: 17, fontWeight: '800', color: '#17243A' },
  listCount: { fontSize: 12, fontWeight: '600', color: '#667085' },

  empty: { alignItems: 'center', paddingVertical: 36, gap: 8 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#CCFBF1', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#17243A' },
  emptyText: { fontSize: 13, color: '#667085', textAlign: 'center', paddingHorizontal: 20 },
  emptyBtn: { marginTop: 6, backgroundColor: '#0D9488', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  emptyBtnText: { fontSize: 14, fontWeight: '800', color: '#FFF' },

  card: { flexDirection: 'row', backgroundColor: '#FFF', borderRadius: 16, marginBottom: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#E3EEEC', shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  strip: { width: 5 },
  cardBody: { flex: 1, padding: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '800' },
  name: { fontSize: 16.5, fontWeight: '800', color: '#17243A' },
  subline: { fontSize: 12.5, color: '#667085', marginTop: 2 },
  moreBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#F4F7F9', alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F0FDFA', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  chipToday: { backgroundColor: '#0D9488' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#0F766E' },
  chipTextToday: { color: '#FFF' },
  clinicBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%', backgroundColor: '#E6FBF8', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  clinicBadgeText: { flexShrink: 1, fontSize: 12, fontWeight: '700', color: '#0F766E' },
  visitBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  visitBadgeText: { fontSize: 12, fontWeight: '800' },
  notes: { fontSize: 12.5, lineHeight: 18, color: '#475467', marginTop: 10 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EEF3F2' },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  statusText: { fontSize: 12, fontWeight: '800' },
  footerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  updateBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: '#99F6E4', backgroundColor: '#F0FDFA', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  updateText: { fontSize: 12, fontWeight: '800', color: '#0D9488' },
  doneBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: '#86EFAC', backgroundColor: '#F0FDF4', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  doneText: { fontSize: 12, fontWeight: '800', color: '#15803D' },
  details: { fontSize: 13, fontWeight: '800', color: '#0D9488' },

  fabWrap: { position: 'absolute', right: 16, bottom: 20, borderRadius: 28, shadowColor: '#0F766E', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 7 },
  fab: { height: 52, paddingHorizontal: 20, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  fabText: { fontSize: 15, fontWeight: '800', color: '#FFF' },
});
