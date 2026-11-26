import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import { colors, createDoctorStyles } from '../theme';
import displayLocale from '../../../../utils/displayLocale';

// Date picker for the Appointments list. Tap the month or year in the header to
// jump straight to a month / year instead of paging one month at a time.
// value is { mode: 'all' | 'single' | 'range', from, to }. Single mode uses
// `from`; range mode includes both endpoints.

const TEAL = '#0D9488';
const YEARS_PER_PAGE = 12;

const pad = (n) => String(n).padStart(2, '0');
const toKey = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parseKey = (key) => {
  const [y, m, d] = String(key || '').split('-').map(Number);
  return y && m && d ? { y, m: m - 1, d } : null;
};
const formatSelectedDate = (key) => {
  const [year, month, day] = String(key || '').split('-');
  if (!year || !month || !day) return 'DD-MM-YY';
  return `${day}-${month}-${year.slice(-2)}`;
};

const monthLabel = (m, style) =>
  new Date(2000, m, 1).toLocaleDateString(displayLocale('en-US'), { month: style });
// 2024-01-07 was a Sunday → weekday initials in the display language.
const weekdayLabel = (i) =>
  new Date(2024, 0, 7 + i).toLocaleDateString(displayLocale('en-US'), { weekday: 'narrow' });

export default function DateCalendarModal({ visible, value, todayKey, onSelect, onClose }) {
  const today = parseKey(todayKey) || (() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth(), d: n.getDate() };
  })();
  const [viewYear, setViewYear] = useState(today.y);
  const [viewMonth, setViewMonth] = useState(today.m);
  const [mode, setMode] = useState('days'); // 'days' | 'months' | 'years'
  const [yearPageStart, setYearPageStart] = useState(today.y - 5);
  const [selectionKind, setSelectionKind] = useState('single');
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [activeRangeField, setActiveRangeField] = useState('from');

  // Every open restores the applied filter and starts on its first date.
  useEffect(() => {
    if (!visible) return;
    const start = parseKey(value?.from) || today;
    setViewYear(start.y);
    setViewMonth(start.m);
    setYearPageStart(start.y - 5);
    setMode('days');
    setSelectionKind(value?.mode === 'range' ? 'range' : 'single');
    setDraftFrom(value?.mode === 'all' ? '' : value?.from || '');
    setDraftTo(value?.mode === 'range' ? value?.to || '' : '');
    setActiveRangeField('from');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => weekdayLabel(i)), []);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => monthLabel(i, 'short')), []);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1).getDay();
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list = Array.from({ length: first }, () => null);
    for (let d = 1; d <= days; d += 1) list.push(d);
    while (list.length % 7) list.push(null);
    return list;
  }, [viewYear, viewMonth]);

  const shift = (dir) => {
    if (mode === 'days') {
      const d = new Date(viewYear, viewMonth + dir, 1);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    } else if (mode === 'months') {
      setViewYear((y) => y + dir);
    } else {
      setYearPageStart((y) => y + dir * YEARS_PER_PAGE);
    }
  };

  const pick = (key) => {
    if (selectionKind === 'single') {
      setDraftFrom(key);
      setDraftTo('');
      return;
    }
    if (activeRangeField === 'from') {
      setDraftFrom(key);
      if (draftTo && key > draftTo) setDraftTo('');
      setActiveRangeField('to');
      return;
    }
    if (draftFrom && key < draftFrom) {
      // Keep the range chronological when an earlier To date is chosen.
      setDraftTo(draftFrom);
      setDraftFrom(key);
    } else {
      setDraftTo(key);
    }
  };

  const focusRangeField = (field) => {
    setActiveRangeField(field);
    const key = field === 'from' ? draftFrom : draftTo || draftFrom;
    const date = parseKey(key);
    if (!date) return;
    setViewYear(date.y);
    setViewMonth(date.m);
    setYearPageStart(date.y - 5);
    setMode('days');
  };

  const applyDisabled = !draftFrom || (selectionKind === 'range' && !draftTo);
  const apply = () => {
    if (applyDisabled) return;
    onSelect({ mode: selectionKind, from: draftFrom, to: selectionKind === 'range' ? draftTo : '' });
    onClose();
  };
  const clear = () => {
    onSelect({ mode: 'all', from: '', to: '' });
    onClose();
  };

  const openYears = () => {
    setYearPageStart(viewYear - 5);
    setMode(mode === 'years' ? 'days' : 'years');
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        {/* Inner Pressable swallows taps so only the backdrop closes the sheet. */}
        <Pressable style={s.card} onPress={() => {}}>
          <View style={s.titleRow}>
            <View>
              <Text style={s.title}>Filter by date</Text>
              <Text style={s.subtitle}>Choose one date or a date range</Text>
            </View>
            <Pressable hitSlop={10} style={s.closeBtn} onPress={onClose}>
              <AppIcon name="x" size={18} color="#64748B" strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={s.filterModes}>
            {[
              ['single', 'Particular date'],
              ['range', 'Date range'],
            ].map(([key, label]) => {
              const active = selectionKind === key;
              return (
                <Pressable
                  key={key}
                  style={[s.filterMode, active && s.filterModeActive]}
                  onPress={() => {
                    setSelectionKind(key);
                    if (key === 'range') setActiveRangeField(draftFrom ? 'to' : 'from');
                  }}
                >
                  <Text style={[s.filterModeText, active && s.filterModeTextActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          {selectionKind === 'range' && (
            <View style={s.rangeBlock}>
              <View style={s.rangeRow}>
                <Pressable
                  style={[s.rangeField, !!draftFrom && s.rangeFieldFilled, activeRangeField === 'from' && s.rangeFieldActive]}
                  onPress={() => focusRangeField('from')}
                  accessibilityRole="button"
                  accessibilityLabel="Select From date"
                >
                  <Text style={[s.rangeLabel, activeRangeField === 'from' && s.rangeLabelActive]}>From</Text>
                  <Text translate={false} style={s.rangeValue} numberOfLines={1}>
                    {formatSelectedDate(draftFrom)}
                  </Text>
                </Pressable>
                <AppIcon name="chevron-right" size={16} color="#94A3B8" strokeWidth={2.1} />
                <Pressable
                  style={[s.rangeField, !!draftTo && s.rangeFieldFilled, activeRangeField === 'to' && s.rangeFieldActive]}
                  onPress={() => focusRangeField('to')}
                  accessibilityRole="button"
                  accessibilityLabel="Select To date"
                >
                  <Text style={[s.rangeLabel, activeRangeField === 'to' && s.rangeLabelActive]}>To</Text>
                  <Text translate={false} style={s.rangeValue} numberOfLines={1}>
                    {formatSelectedDate(draftTo)}
                  </Text>
                </Pressable>
              </View>
              <Text style={s.rangeHint}>
                {activeRangeField === 'from' ? 'Choose the starting date from the calendar.' : 'Choose the ending date from the calendar.'}
              </Text>
            </View>
          )}

          <View style={s.header}>
            <Pressable hitSlop={8} style={s.navBtn} onPress={() => shift(-1)}>
              <AppIcon name="chevron-left" size={18} color="#334155" strokeWidth={2.3} />
            </Pressable>
            <View style={s.headerCenter}>
              {mode !== 'years' && (
                <Pressable
                  style={[s.headerPill, mode === 'months' && s.headerPillActive]}
                  onPress={() => setMode(mode === 'months' ? 'days' : 'months')}
                >
                  <Text translate={false} style={[s.headerPillText, mode === 'months' && s.headerPillTextActive]}>
                    {monthLabel(viewMonth, 'long')}
                  </Text>
                  <AppIcon name="chevron-down" size={13} color={mode === 'months' ? TEAL : '#64748B'} strokeWidth={2.3} />
                </Pressable>
              )}
              <Pressable style={[s.headerPill, mode === 'years' && s.headerPillActive]} onPress={openYears}>
                <Text translate={false} style={[s.headerPillText, mode === 'years' && s.headerPillTextActive]}>
                  {mode === 'years' ? `${yearPageStart} – ${yearPageStart + YEARS_PER_PAGE - 1}` : viewYear}
                </Text>
                <AppIcon name="chevron-down" size={13} color={mode === 'years' ? TEAL : '#64748B'} strokeWidth={2.3} />
              </Pressable>
            </View>
            <Pressable hitSlop={8} style={s.navBtn} onPress={() => shift(1)}>
              <AppIcon name="chevron-right" size={18} color="#334155" strokeWidth={2.3} />
            </Pressable>
          </View>

          {mode === 'days' && (
            <View>
              <View style={s.row}>
                {weekdays.map((w, i) => (
                  <View key={`w${i}`} style={s.cell}>
                    <Text translate={false} style={s.weekday}>{w}</Text>
                  </View>
                ))}
              </View>
              <View style={s.grid}>
                {cells.map((day, i) => {
                  if (!day) return <View key={`e${i}`} style={s.cell} />;
                  const key = toKey(viewYear, viewMonth, day);
                  const isRange = selectionKind === 'range';
                  const isStart = isRange && key === draftFrom;
                  const isEnd = isRange && key === draftTo;
                  const isBetween = isRange && draftFrom && draftTo && key > draftFrom && key < draftTo;
                  const isSel = selectionKind === 'single' ? key === draftFrom : isStart || isEnd;
                  const isToday = today.y === viewYear && today.m === viewMonth && today.d === day;
                  return (
                    <View key={`d${day}`} style={s.cell}>
                      <Pressable
                        style={[s.day, isBetween && s.dayInRange, isToday && s.dayToday, isSel && s.daySelected]}
                        onPress={() => pick(key)}
                      >
                        <Text translate={false} style={[s.dayText, isToday && s.dayTextToday, isSel && s.dayTextSelected]}>
                          {day}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {mode === 'months' && (
            <View style={s.bigGrid}>
              {months.map((label, m) => {
                const isCurrent = m === viewMonth;
                return (
                  <Pressable
                    key={`m${m}`}
                    style={[s.bigCell, isCurrent && s.bigCellActive]}
                    onPress={() => { setViewMonth(m); setMode('days'); }}
                  >
                    <Text translate={false} style={[s.bigCellText, isCurrent && s.bigCellTextActive]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {mode === 'years' && (
            <View style={s.bigGrid}>
              {Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPageStart + i).map((y) => {
                const isCurrent = y === viewYear;
                return (
                  <Pressable
                    key={`y${y}`}
                    style={[s.bigCell, isCurrent && s.bigCellActive, y === today.y && !isCurrent && s.bigCellToday]}
                    onPress={() => { setViewYear(y); setMode('months'); }}
                  >
                    <Text translate={false} style={[s.bigCellText, isCurrent && s.bigCellTextActive]}>{y}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={s.footer}>
            <Pressable style={[s.footerBtn, value?.mode === 'all' && s.footerBtnActive]} onPress={clear}>
              <Text style={[s.footerBtnText, value?.mode === 'all' && s.footerBtnTextActive]}>All dates</Text>
            </Pressable>
            <Pressable disabled={applyDisabled} style={[s.footerBtn, s.footerBtnPrimary, applyDisabled && s.footerBtnDisabled]} onPress={apply}>
              <Text style={[s.footerBtnText, s.footerBtnTextPrimary]}>Apply filter</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = createDoctorStyles({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 380, backgroundColor: '#FFF', borderRadius: 20, padding: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9' },

  filterModes: { flexDirection: 'row', padding: 4, borderRadius: 12, backgroundColor: '#F1F5F9', marginBottom: 12 },
  filterMode: { flex: 1, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  filterModeActive: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CCFBF1' },
  filterModeText: { fontSize: 12.5, fontWeight: '700', color: '#64748B' },
  filterModeTextActive: { color: TEAL },
  rangeBlock: { marginBottom: 12 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rangeField: { flex: 1, minWidth: 0, minHeight: 48, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#F8FAFC' },
  rangeFieldFilled: { borderColor: '#99F6E4', backgroundColor: '#F0FDFA' },
  rangeFieldActive: { borderWidth: 2, borderColor: TEAL, backgroundColor: '#FFFFFF' },
  rangeLabel: { fontSize: 10, lineHeight: 13, fontWeight: '800', color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.4 },
  rangeLabelActive: { color: TEAL },
  rangeValue: { fontSize: 11.5, lineHeight: 16, fontWeight: '700', color: '#0F172A', marginTop: 2 },
  rangeHint: { fontSize: 11, lineHeight: 15, color: '#64748B', marginTop: 6, paddingHorizontal: 2 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  navBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0' },
  headerCenter: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  headerPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  headerPillActive: { backgroundColor: '#F0FDFA', borderColor: '#99F6E4' },
  headerPillText: { fontSize: 14.5, fontWeight: '700', color: '#0F172A' },
  headerPillTextActive: { color: TEAL },

  row: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 42, alignItems: 'center', justifyContent: 'center' },
  weekday: { fontSize: 12, fontWeight: '700', color: '#94A3B8' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayInRange: { width: 40, borderRadius: 10, backgroundColor: '#CCFBF1' },
  dayToday: { borderWidth: 1.5, borderColor: TEAL },
  daySelected: { backgroundColor: TEAL, borderColor: TEAL },
  dayText: { fontSize: 14, fontWeight: '600', color: '#1E293B' },
  dayTextToday: { color: TEAL, fontWeight: '800' },
  dayTextSelected: { color: '#FFF', fontWeight: '800' },

  bigGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, paddingVertical: 6 },
  bigCell: { width: '31%', height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  bigCellActive: { backgroundColor: TEAL, borderColor: TEAL },
  bigCellToday: { borderColor: TEAL },
  bigCellText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  bigCellTextActive: { color: '#FFF' },

  footer: { flexDirection: 'row', gap: 10, marginTop: 14 },
  footerBtn: { flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFF' },
  footerBtnActive: { borderColor: '#99F6E4', backgroundColor: '#F0FDFA' },
  footerBtnPrimary: { backgroundColor: TEAL, borderColor: TEAL },
  footerBtnDisabled: { opacity: 0.4 },
  footerBtnText: { fontSize: 14, fontWeight: '700', color: colors.ink || '#0F172A' },
  footerBtnTextActive: { color: TEAL },
  footerBtnTextPrimary: { color: '#FFF' },
});
