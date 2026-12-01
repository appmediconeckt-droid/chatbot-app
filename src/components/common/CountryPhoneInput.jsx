import React, { useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import TextInput from '../TranslatedTextInput';
import Text from '../TranslatedText';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  COUNTRY_CODES,
  getPhoneMaxLengthForCountryCode,
  normalizeCountryCode,
  normalizeLocalPhoneNumber,
  phoneNumberError,
  splitInternationalPhoneNumber,
} from '../../utils/countryCodes';
import AnchoredDropdown from './AnchoredDropdown';

const digitCount = (value) => String(value || '').replace(/\D/g, '').length;

// Every phone field in the app. It enforces the selected country's length
// (India: 10 digits — more can't be typed or pasted) and shows a red message
// under the field once a number is invalid: `error` from the screen wins;
// otherwise its own check runs after the field is left (`showError={false}`
// turns that off). `mobile` (default) also requires an Indian number to start
// with 6–9; clinic phones pass mobile={false} so landlines are accepted.
const CountryPhoneInput = ({
  error,
  showError = true,
  mobile = true,
  value,
  countryCode,
  onChangePhoneNumber,
  onChangeCountryCode,
  placeholder = 'Phone Number',
  accentColor = '#00652C',
  focused = false,
  onFocus,
  onBlur,
  containerStyle,
  inputStyle,
  iconColor = '#64748b',
  placeholderTextColor = '#94a3b8',
  showIcon = false,
  compact = false,
  editable = true,
}) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [query, setQuery] = useState('');
  const phoneInputRef = useRef(null);
  const [touched, setTouched] = useState(false);
  const selectedCode = normalizeCountryCode(countryCode);
  const ownError = phoneNumberError(value, selectedCode, { mobile });
  const shownError = error || (showError && touched ? ownError : '');

  // Digits beyond the country's longest number are refused, not cut off, so a
  // pasted number is never saved as a different one.
  const accept = (code, phoneNumber, newCode) => {
    if (digitCount(phoneNumber) > getPhoneMaxLengthForCountryCode(code)) return;
    if (newCode) onChangeCountryCode?.(newCode);
    onChangePhoneNumber?.(phoneNumber);
  };

  const filteredCountries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return COUNTRY_CODES;
    const digitQuery = normalizedQuery.replace(/\D/g, '');

    return COUNTRY_CODES.filter((country) => {
      const name = country.name.toLowerCase();
      const iso = country.iso2.toLowerCase();
      const code = country.code.toLowerCase();
      const codeDigits = country.code.replace(/\D/g, '');
      return (
        name.includes(normalizedQuery) ||
        iso.includes(normalizedQuery) ||
        code.includes(normalizedQuery) ||
        (!!digitQuery && codeDigits.includes(digitQuery))
      );
    });
  }, [query]);

  const handleSelectCountry = (country) => {
    onChangeCountryCode?.(country.code);
    // Changing country must not delete digits from the existing local number.
    // Let the selection gesture finish before removing the Android modal so
    // it cannot activate the phone input underneath.
    setTimeout(() => {
      setModalVisible(false);
      setQuery('');
    }, 120);
  };

  return (
    <>
      <View
        ref={phoneInputRef}
        collapsable={false}
        style={[styles.inputWrapper, containerStyle, focused && { borderColor: accentColor, backgroundColor: compact ? '#F5F7F6' : '#ffffff' }, !!shownError && styles.inputWrapperError]}
      >
        {showIcon ? (
          <Icon
            name="phone-outline"
            size={20}
            color={compact ? iconColor : (focused ? accentColor : iconColor)}
            style={styles.inputIcon}
          />
        ) : null}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setModalVisible(true)}
          style={[styles.codeButton, compact && styles.compactCodeButton]}
          disabled={!editable}
          accessibilityRole="button"
          accessibilityLabel={`Country code ${selectedCode}`}
        >
          <Text translate={false} style={[styles.codeText, { color: compact ? iconColor : accentColor }]} numberOfLines={1}>
            {selectedCode}
          </Text>
          <Icon name="chevron-down" size={compact ? 16 : 18} color={compact ? iconColor : accentColor} />
        </TouchableOpacity>
        <View style={[styles.divider, compact && styles.compactDivider]} />
        <TextInput
          style={[styles.textInput, inputStyle]}
          value={value}
          onChangeText={(text) => {
            if (/^\s*(\+|00)/.test(text)) {
              const phone = splitInternationalPhoneNumber(text, selectedCode);
              accept(phone.countryCode, phone.phoneNumber, phone.countryCode);
            } else {
              accept(selectedCode, normalizeLocalPhoneNumber(text, selectedCode));
            }
          }}
          onFocus={onFocus}
          onBlur={(event) => {
            setTouched(true);
            onBlur?.(event);
          }}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor}
          keyboardType="phone-pad"
          editable={editable}
          accessibilityLabel={placeholder}
        />
      </View>
      {!!shownError && (
        <Text translate={false} style={styles.errorText} accessibilityLiveRegion="polite">{shownError}</Text>
      )}

      <AnchoredDropdown
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        anchorRef={phoneInputRef}
      >
          <View style={styles.dropdownContent}>
            <Text style={styles.dropdownTitle}>Select country code</Text>
            <View style={[styles.searchBox, { borderColor: accentColor }]}>
              <Icon name="magnify" size={20} color="#64748b" />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search country or code"
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <FlatList
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              bounces={false}
              showsVerticalScrollIndicator
              data={filteredCountries}
              keyExtractor={(item, index) => `${item.iso2}-${item.code}-${index}`}
              style={styles.countryList}
              initialNumToRender={24}
              renderItem={({ item }) => {
                const isSelected = item.code === selectedCode;
                return (
                  <TouchableOpacity
                    style={[styles.countryRow, isSelected && styles.countryRowSelected]}
                    onPress={() => handleSelectCountry(item)}
                  >
                    <View style={styles.countryNameWrap}>
                      <Text style={styles.countryName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.countryIso}>{item.iso2}</Text>
                    </View>
                    <Text style={[styles.countryCode, isSelected && { color: accentColor }]}>
                      {item.code}
                    </Text>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.emptyText}>No country code found</Text>
              }
            />
          </View>
      </AnchoredDropdown>
    </>
  );
};

const styles = StyleSheet.create({
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 18,
    paddingHorizontal: 12,
    height: 54,
    borderWidth: 1.5,
    borderColor: '#f1f5f9',
  },
  inputWrapperError: { borderColor: '#EF4444' },
  errorText: { marginTop: 6, fontSize: 12, lineHeight: 16, fontWeight: '600', color: '#DC2626' },
  inputIcon: { marginRight: 8 },
  codeButton: {
    minWidth: 72,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  compactCodeButton: {
    minWidth: 48,
    height: '100%',
    paddingHorizontal: 2,
    borderRadius: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  codeText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
    includeFontPadding: false,
  },
  divider: {
    width: 1,
    height: 28,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 10,
  },
  compactDivider: {
    height: 24,
    backgroundColor: '#D9DEDB',
    marginHorizontal: 8,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    color: '#1e293b',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
    paddingVertical: Platform.OS === 'ios' ? 0 : 6,
    includeFontPadding: false,
  },
  dropdownContent: { flexShrink: 1, minHeight: 0 },
  dropdownTitle: {
    marginHorizontal: 4,
    marginBottom: 8,
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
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
  countryList: { marginHorizontal: -4, flexGrow: 0, flexShrink: 1 },
  countryRow: {
    minHeight: 50,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  countryRowSelected: { backgroundColor: '#eef6ff' },
  countryNameWrap: { flex: 1, minWidth: 0 },
  countryName: {
    fontSize: 14,
    lineHeight: 18,
    color: '#0f172a',
    fontWeight: '700',
    includeFontPadding: false,
  },
  countryIso: {
    fontSize: 11,
    lineHeight: 14,
    color: '#94a3b8',
    fontWeight: '800',
    marginTop: 2,
    includeFontPadding: false,
  },
  countryCode: {
    fontSize: 14,
    lineHeight: 18,
    color: '#334155',
    fontWeight: '900',
    includeFontPadding: false,
  },
  emptyText: {
    paddingVertical: 28,
    textAlign: 'center',
    color: '#64748b',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default CountryPhoneInput;
