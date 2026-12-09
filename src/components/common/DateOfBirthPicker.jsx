// Date-of-birth calendar, laid out like the stock Android date dialog: a
// coloured header with the selected date, the month's day grid, CANCEL / OK.
// What the stock dialog lacks is a month selector - after choosing a year the
// month could only be changed one arrow-tap at a time. Here the month and the
// year are both dropdowns above the grid, and choosing a year opens the month
// list automatically before returning to the days.
//
// Same contract as @react-native-community/datetimepicker so call sites keep
// their handlers: onChange({ type: 'set' | 'dismissed' }, date). `onClose` is
// additionally called on both outcomes so the parent can unmount the picker
// on every platform.
import React, { useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import Text from '../TranslatedText';
import { MIN_DATE_OF_BIRTH } from '../../utils/dateOfBirth';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const YEAR_COLUMNS = 4;
const YEAR_ROW_HEIGHT = 46;
// How far ahead a future-date picker (one given a minimumDate) goes.
const FUTURE_YEARS = 2;
const DAY_ROW_HEIGHT = 40;
const WEEKDAY_ROW_HEIGHT = 30;
// Six week rows + the weekday row: every view uses this height, so the dialog
// does not jump when switching between days, months and years.
const BODY_HEIGHT = WEEKDAY_ROW_HEIGHT + DAY_ROW_HEIGHT * 6;

const isValidDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const daysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
const chunk = (items, size) => {
  const rows = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
};

const DateOfBirthPicker = ({
  value,
  maximumDate,
  minimumDate,
  onChange,
  onClose,
  accentColor = '#0D9488',
  // Header label. The same calendar picks appointment dates (pass a
  // minimumDate and a title such as "Select date").
  title = 'Date of birth',
  showMonthYearDropdowns = true,
  showYearScrollIndicator = false,
}) => {
  // Past dates by default (up to today). With a minimumDate and no maximumDate
  // it is a future-date picker running FUTURE_YEARS ahead.
  const futureOnly = isValidDate(minimumDate) && !isValidDate(maximumDate);
  const max = startOfDay(
    isValidDate(maximumDate)
      ? maximumDate
      : futureOnly
        ? new Date(minimumDate.getFullYear() + FUTURE_YEARS, 11, 31)
        : new Date(),
  );
  const min = isValidDate(minimumDate)
    ? startOfDay(minimumDate)
    : startOfDay(MIN_DATE_OF_BIRTH);
  const maxYear = max.getFullYear();
  const minYear = Math.min(min.getFullYear(), maxYear);
  const clamp = (date) => (date > max ? max : date < min ? min : date);

  // `selected` is the date OK will return; `year` / `month` are the page shown.
  const [selected, setSelected] = useState(() => clamp(startOfDay(isValidDate(value) ? value : futureOnly ? minimumDate : new Date(2000, 0, 1))));
  const [year, setYear] = useState(selected.getFullYear());
  const [month, setMonth] = useState(selected.getMonth());
  const [view, setView] = useState('day'); // 'day' | 'month' | 'year'
  const finished = useRef(false);

  // Moving to another year / month carries the selected day along (as the
  // stock dialog does), shortened for shorter months and kept inside the range.
  const moveTo = (nextYear, nextMonth) => {
    const day = Math.min(selected.getDate(), daysInMonth(nextYear, nextMonth));
    const next = clamp(new Date(nextYear, nextMonth, day));
    setSelected(next);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  // Newest year first for birth dates, soonest first for future dates; the
  // list opens scrolled to the shown year.
  const yearRows = useMemo(() => {
    const years = [];
    for (let y = maxYear; y >= minYear; y -= 1) years.push(y);
    if (futureOnly) years.reverse();
    return chunk(years, YEAR_COLUMNS);
  }, [maxYear, minYear, futureOnly]);
  const shownYearIndex = futureOnly ? year - minYear : maxYear - year;
  const shownYearRow = Math.max(0, Math.floor(shownYearIndex / YEAR_COLUMNS) - 2);

  const isMonthDisabled = (m) => new Date(year, m, 1) > max || new Date(year, m + 1, 0) < min;
  const isDayDisabled = (d) => {
    const date = new Date(year, month, d);
    return date > max || date < min;
  };
  const canGoPrev = new Date(year, month, 0) >= min;
  const canGoNext = new Date(year, month + 1, 1) <= max;

  const dayRows = useMemo(() => {
    const leadingBlanks = new Date(year, month, 1).getDay();
    const cells = [];
    for (let i = 0; i < leadingBlanks; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth(year, month); d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return chunk(cells, 7);
  }, [year, month]);

  const finish = (type, date) => {
    if (finished.current) return;
    finished.current = true;
    onChange?.({ type, nativeEvent: { timestamp: date ? date.getTime() : undefined } }, date);
    onClose?.();
  };
  const dismiss = () => finish('dismissed', undefined);
  const confirm = () => finish('set', selected);

  // Choosing a year opens the month list straight away; choosing a month
  // returns to the days.
  const pickYear = (y) => {
    moveTo(y, month);
    setView('month');
  };
  const pickMonth = (m) => {
    moveTo(year, m);
    setView('day');
  };
  const pickDay = (d) => setSelected(new Date(year, month, d));
  const stepMonth = (delta) => {
    const target = new Date(year, month + delta, 1);
    moveTo(target.getFullYear(), target.getMonth());
  };

  // Android back closes an open dropdown before closing the dialog.
  const handleRequestClose = () => {
    if (view !== 'day') setView('day');
    else dismiss();
  };

  const selectedDay =
    selected.getFullYear() === year && selected.getMonth() === month ? selected.getDate() : null;
  const today = startOfDay(new Date());
  const todayDay = today.getFullYear() === year && today.getMonth() === month ? today.getDate() : null;

  const accentText = { color: accentColor };
  const accentFill = { backgroundColor: accentColor };
  const accentBorder = { borderColor: accentColor };

  const renderDropdown = (label, target, translateLabel) => {
    const open = view === target;
    return (
      <Pressable
        onPress={() => setView(open ? 'day' : target)}
        style={[styles.dropdown, open && styles.dropdownOpen, open && accentBorder]}
        accessibilityRole="button"
      >
        <Text translate={translateLabel ? undefined : false} style={[styles.dropdownText, open && accentText]} numberOfLines={1}>
          {label}
        </Text>
        <Text translate={false} style={[styles.dropdownCaret, open && accentText]}>{open ? '▴' : '▾'}</Text>
      </Pressable>
    );
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={handleRequestClose}>
      <Pressable style={styles.overlay} onPress={dismiss}>
        {/* Swallow taps so pressing inside the card never dismisses it. */}
        <Pressable style={styles.card} onPress={() => {}}>
          <View style={[styles.header, accentFill]}>
            <Text style={styles.headerLabel}>{title}</Text>
            <Text translate={false} style={styles.headerValue} numberOfLines={1} adjustsFontSizeToFit>
              {`${WEEKDAYS_SHORT[selected.getDay()]}, ${selected.getDate()} ${MONTHS_SHORT[selected.getMonth()]} ${selected.getFullYear()}`}
            </Text>
          </View>

          {/* Month navigation. Appointment flows can hide the DOB-oriented
              dropdowns and keep only the label plus previous/next arrows. */}
          <View style={styles.navRow}>
            {showMonthYearDropdowns ? (
              <View style={styles.dropdowns}>
                {renderDropdown(MONTHS[month], 'month', true)}
                {renderDropdown(String(year), 'year', false)}
              </View>
            ) : (
              <Text style={styles.monthYearLabel}>{`${MONTHS[month]} ${year}`}</Text>
            )}
            {view === 'day' && (
              <View style={styles.arrows}>
                <Pressable
                  disabled={!canGoPrev}
                  onPress={() => stepMonth(-1)}
                  hitSlop={6}
                  style={styles.arrowBtn}
                  accessibilityLabel="Previous month"
                >
                  <Text translate={false} style={[styles.arrowText, !canGoPrev && styles.arrowDisabled]}>‹</Text>
                </Pressable>
                <Pressable
                  disabled={!canGoNext}
                  onPress={() => stepMonth(1)}
                  hitSlop={6}
                  style={styles.arrowBtn}
                  accessibilityLabel="Next month"
                >
                  <Text translate={false} style={[styles.arrowText, !canGoNext && styles.arrowDisabled]}>›</Text>
                </Pressable>
              </View>
            )}
          </View>

          <View style={styles.body}>
            {view === 'year' && (
              <FlatList
                data={yearRows}
                keyExtractor={(row) => String(row[0])}
                initialScrollIndex={shownYearRow}
                getItemLayout={(_data, index) => ({
                  length: YEAR_ROW_HEIGHT,
                  offset: YEAR_ROW_HEIGHT * index,
                  index,
                })}
                showsVerticalScrollIndicator={showYearScrollIndicator}
                persistentScrollbar={showYearScrollIndicator}
                renderItem={({ item: row }) => (
                  <View style={styles.yearRow}>
                    {row.map((y) => {
                      const isShown = y === year;
                      return (
                        <View key={y} style={styles.yearSlot}>
                          <Pressable onPress={() => pickYear(y)} style={[styles.yearCell, isShown && accentFill]}>
                            <Text translate={false} style={[styles.cellText, isShown && styles.cellTextSelected]}>
                              {y}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                    {/* Pad a short last row so cells keep their width. */}
                    {Array.from({ length: YEAR_COLUMNS - row.length }).map((_, i) => (
                      <View key={`pad-${i}`} style={styles.yearSlot} />
                    ))}
                  </View>
                )}
              />
            )}

            {view === 'month' && (
              <View style={styles.monthGrid}>
                {chunk(MONTHS, 3).map((row, rowIndex) => (
                  <View key={row[0]} style={styles.monthRow}>
                    {row.map((name, colIndex) => {
                      const m = rowIndex * 3 + colIndex;
                      const disabled = isMonthDisabled(m);
                      const isShown = m === month && !disabled;
                      return (
                        <View key={name} style={styles.monthSlot}>
                          <Pressable
                            disabled={disabled}
                            onPress={() => pickMonth(m)}
                            style={[styles.monthCell, isShown && accentFill]}
                          >
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                              style={[styles.cellText, isShown && styles.cellTextSelected, disabled && styles.cellTextDisabled]}
                            >
                              {name}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}

            {view === 'day' && (
              <View>
                <View style={styles.weekdayRow}>
                  {WEEKDAYS.map((name, index) => (
                    <View key={`${name}-${index}`} style={styles.daySlot}>
                      <Text translate={false} style={styles.weekday}>{name}</Text>
                    </View>
                  ))}
                </View>
                {dayRows.map((row, rowIndex) => (
                  <View key={rowIndex} style={styles.dayRow}>
                    {row.map((d, colIndex) => {
                      if (d === null) return <View key={`blank-${colIndex}`} style={styles.daySlot} />;
                      const disabled = isDayDisabled(d);
                      const isSelected = d === selectedDay && !disabled;
                      const isToday = d === todayDay && !isSelected;
                      return (
                        <View key={d} style={styles.daySlot}>
                          <Pressable
                            disabled={disabled}
                            onPress={() => pickDay(d)}
                            style={[styles.dayCell, isSelected && accentFill, isToday && styles.dayToday, isToday && accentBorder]}
                          >
                            <Text
                              translate={false}
                              style={[
                                styles.cellText,
                                isToday && accentText,
                                isSelected && styles.cellTextSelected,
                                disabled && styles.cellTextDisabled,
                              ]}
                            >
                              {d}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.footer}>
            <Pressable onPress={dismiss} hitSlop={8} style={styles.footerBtn}>
              <Text style={[styles.footerText, accentText]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={confirm} hitSlop={8} style={styles.footerBtn}>
              <Text style={[styles.footerText, accentText]}>OK</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#0F172A',
    shadowOpacity: 0.22,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 12 },
  },

  header: { paddingHorizontal: 22, paddingTop: 16, paddingBottom: 16 },
  headerLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  headerValue: { fontSize: 26, lineHeight: 32, fontWeight: '700', color: '#FFFFFF', marginTop: 6 },

  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 14,
    paddingRight: 8,
    paddingTop: 12,
    minHeight: 52,
  },
  dropdowns: { flexDirection: 'row', alignItems: 'center', columnGap: 8, flexShrink: 1 },
  monthYearLabel: { flex: 1, fontSize: 16, fontWeight: '800', color: '#0F172A' },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    flexShrink: 1,
  },
  dropdownOpen: { backgroundColor: '#FFFFFF' },
  dropdownText: { fontSize: 14, fontWeight: '700', color: '#1E293B', flexShrink: 1 },
  dropdownCaret: { fontSize: 12, color: '#64748B' },
  arrows: { flexDirection: 'row', alignItems: 'center' },
  arrowBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 26, lineHeight: 30, color: '#334155' },
  arrowDisabled: { color: '#CBD5E1' },

  body: { height: BODY_HEIGHT, paddingHorizontal: 10, marginTop: 6 },

  cellText: { fontSize: 14.5, fontWeight: '500', color: '#1E293B' },
  cellTextSelected: { color: '#FFFFFF', fontWeight: '700' },
  cellTextDisabled: { color: '#CBD5E1' },

  yearRow: { flexDirection: 'row', height: YEAR_ROW_HEIGHT },
  yearSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  yearCell: {
    minWidth: 62,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },

  monthGrid: { flex: 1, justifyContent: 'center' },
  monthRow: { flexDirection: 'row' },
  monthSlot: { flex: 1, paddingHorizontal: 4, paddingVertical: 8 },
  monthCell: {
    height: 42,
    paddingHorizontal: 6,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },

  weekdayRow: { flexDirection: 'row', height: WEEKDAY_ROW_HEIGHT },
  dayRow: { flexDirection: 'row', height: DAY_ROW_HEIGHT },
  daySlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dayCell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayToday: { borderWidth: 1 },
  weekday: { fontSize: 12, fontWeight: '600', color: '#94A3B8' },

  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    columnGap: 4,
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 8,
  },
  footerBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  footerText: { fontSize: 14, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
});

export default DateOfBirthPicker;
