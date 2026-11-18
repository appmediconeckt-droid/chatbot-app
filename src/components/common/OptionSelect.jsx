// A searchable dropdown of fixed choices with an "Other" entry, used for
// Qualification and Specialization. Same sheet as the Country / State / City
// fields (CountryStateSelect).
//
//   single:   value = 'MBBS',            onChange('MD')
//   multiple: value = ['Cardiology', …], onChange([...])
//
// "Other" opens a text box for a value that isn't listed. Typing in the search
// box a name the list lacks also offers `Use "<typed>"`. A saved value that
// isn't one of the options is still shown and can be un-ticked.
//
// <OptionSelect …/> renders the field and its sheet. Forms with their own
// field styling render the field themselves and use <OptionSelectSheet
// visible onClose …/> for the list.
import React, { useMemo, useState } from 'react';
import { FlatList, Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import TextInput from '../TranslatedTextInput';
import Text from '../TranslatedText';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { KeyboardSheetOverlay } from './KeyboardSheet';

const clean = (text) => String(text ?? '').trim();
const sameText = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
const toList = (value) => (Array.isArray(value) ? value : clean(value) ? [value] : [])
  .map(clean)
  .filter(Boolean);

export const OptionSelectSheet = ({
  visible,
  onClose,
  title = 'Select',
  options = [],
  value,
  onChange,
  multiple = false,
  accentColor = '#0D9488',
  searchPlaceholder = 'Search',
  otherPlaceholder = 'Type here',
  // Short fixed lists (e.g. consultation mode) need neither.
  searchable = true,
  allowOther = true,
}) => {
  const [query, setQuery] = useState('');
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState('');

  const selected = useMemo(() => toList(value), [value]);
  const isSelected = (name) => selected.some((item) => sameText(item, name));

  // Saved values the list lacks come first, so they can be seen and un-ticked.
  const allRows = useMemo(() => {
    const custom = selected.filter((item) => !options.some((name) => sameText(name, item)));
    return [...custom, ...options];
  }, [selected, options]);

  const q = clean(query).toLowerCase();
  const rows = q ? allRows.filter((name) => name.toLowerCase().includes(q)) : allRows;
  const typed = q && !allRows.some((name) => sameText(name, query)) ? clean(query) : '';

  const close = () => {
    setQuery('');
    setOtherOpen(false);
    setOtherText('');
    onClose?.();
  };

  const pick = (name) => {
    const text = clean(name);
    if (!text) return;
    if (!multiple) {
      onChange?.(text);
      close();
      return;
    }
    onChange?.(isSelected(text) ? selected.filter((item) => !sameText(item, text)) : [...selected, text]);
    setQuery('');
  };

  const addOther = () => {
    const text = clean(otherText);
    if (!text) return;
    // Typing a listed name under "Other" selects that listed name.
    const listed = allRows.find((name) => sameText(name, text));
    if (multiple && isSelected(listed || text)) {
      setOtherText('');
      setOtherOpen(false);
      return;
    }
    pick(listed || text);
    setOtherText('');
    setOtherOpen(false);
  };

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <KeyboardSheetOverlay style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} numberOfLines={1}>{title}</Text>
            <TouchableOpacity onPress={close} style={styles.closeButton} accessibilityLabel="Close">
              <Icon name="close" size={22} color="#334155" />
            </TouchableOpacity>
          </View>

          {searchable && (
          <View style={[styles.searchBox, { borderColor: accentColor }]}>
            <Icon name="magnify" size={20} color="#64748b" />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              placeholderTextColor="#94a3b8"
              autoCorrect={false}
            />
          </View>
          )}

          <FlatList
            keyboardShouldPersistTaps="handled"
            data={rows}
            keyExtractor={(item) => item}
            style={styles.list}
            initialNumToRender={20}
            ListHeaderComponent={typed ? (
              <TouchableOpacity style={styles.row} onPress={() => pick(typed)}>
                <Icon name="plus-circle-outline" size={18} color={accentColor} />
                <Text translate={false} style={[styles.rowText, { color: accentColor }]} numberOfLines={1}>
                  {`Use "${typed}"`}
                </Text>
              </TouchableOpacity>
            ) : null}
            renderItem={({ item }) => {
              const active = isSelected(item);
              return (
                <TouchableOpacity style={[styles.row, active && styles.rowSelected]} onPress={() => pick(item)}>
                  {multiple && (
                    <Icon
                      name={active ? 'checkbox-marked' : 'checkbox-blank-outline'}
                      size={20}
                      color={active ? accentColor : '#94a3b8'}
                    />
                  )}
                  <Text translate={false} style={[styles.rowText, active && { color: accentColor }]} numberOfLines={2}>
                    {item}
                  </Text>
                  {!multiple && active && <Icon name="check" size={18} color={accentColor} />}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={typed ? null : <Text style={styles.emptyText}>No match found</Text>}
          />

          {/* "Other": anything that isn't in the list. */}
          {!allowOther ? null : otherOpen ? (
            <View style={styles.otherRow}>
              <TextInput
                style={[styles.otherInput, { borderColor: accentColor }]}
                value={otherText}
                onChangeText={setOtherText}
                placeholder={otherPlaceholder}
                placeholderTextColor="#94a3b8"
                autoFocus
                returnKeyType="done"
                onSubmitEditing={addOther}
              />
              <TouchableOpacity
                onPress={addOther}
                disabled={!clean(otherText)}
                style={[styles.otherAdd, { backgroundColor: accentColor }, !clean(otherText) && styles.otherAddDisabled]}
              >
                <Text style={styles.otherAddText}>Add</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.otherTrigger} onPress={() => setOtherOpen(true)}>
              <Icon name="pencil-plus-outline" size={18} color={accentColor} />
              <Text style={[styles.otherTriggerText, { color: accentColor }]}>Other (type your own)</Text>
            </TouchableOpacity>
          )}

          {multiple && (
            <TouchableOpacity style={[styles.doneButton, { backgroundColor: accentColor }]} onPress={close}>
              <Text style={styles.doneText}>Done</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardSheetOverlay>
    </Modal>
  );
};

const OptionSelect = ({
  title,
  options,
  value,
  onChange,
  multiple = false,
  placeholder = 'Select',
  style,
  textStyle,
  placeholderTextColor = '#94a3b8',
  accentColor = '#0D9488',
  editable = true,
  searchPlaceholder,
  otherPlaceholder,
}) => {
  const [open, setOpen] = useState(false);
  const shown = toList(value).join(', ');
  return (
    <>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setOpen(true)}
        disabled={!editable}
        style={[styles.trigger, style, styles.triggerRow, !editable && styles.triggerDisabled]}
        accessibilityRole="button"
        accessibilityLabel={shown || placeholder}
      >
        <Text
          translate={shown ? false : undefined}
          numberOfLines={1}
          style={[styles.triggerText, textStyle, !shown && { color: placeholderTextColor }]}
        >
          {shown || placeholder}
        </Text>
        <Icon name="chevron-down" size={20} color={editable ? accentColor : '#cbd5e1'} />
      </TouchableOpacity>
      <OptionSelectSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={title || placeholder}
        options={options}
        value={value}
        onChange={onChange}
        multiple={multiple}
        accentColor={accentColor}
        searchPlaceholder={searchPlaceholder}
        otherPlaceholder={otherPlaceholder}
      />
    </>
  );
};

const styles = StyleSheet.create({
  trigger: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#ffffff',
  },
  triggerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  triggerDisabled: { opacity: 0.6 },
  triggerText: { flex: 1, minWidth: 0, fontSize: 14, color: '#1e293b' },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    flexShrink: 1,
    width: '100%',
    maxWidth: 430,
    maxHeight: '82%',
    backgroundColor: '#ffffff',
    borderRadius: 22,
    padding: 16,
    shadowColor: '#0f172a',
    shadowOpacity: 0.2,
    shadowRadius: 22,
    elevation: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '900',
    color: '#0f172a',
    includeFontPadding: false,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  searchBox: {
    height: 46,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f8fafc',
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 18,
    color: '#0f172a',
    fontWeight: '600',
    includeFontPadding: false,
  },
  list: { marginHorizontal: -4, flexGrow: 0 },
  row: {
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowSelected: { backgroundColor: '#f1f5f9' },
  rowText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
    color: '#0f172a',
    fontWeight: '700',
    includeFontPadding: false,
  },
  emptyText: { paddingVertical: 24, textAlign: 'center', color: '#64748b', fontSize: 14, fontWeight: '700' },

  otherTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 6,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  otherTriggerText: { fontSize: 14, fontWeight: '800' },
  otherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  otherInput: {
    flex: 1,
    minWidth: 0,
    height: 44,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  otherAdd: { height: 44, paddingHorizontal: 18, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  otherAddDisabled: { opacity: 0.5 },
  otherAddText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },

  doneButton: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  doneText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
});

export default OptionSelect;
