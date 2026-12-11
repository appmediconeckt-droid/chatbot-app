// Edit a saved clinic: photo, name, phone, address and its own consultation
// fee (PATCH /api/clinics/:id). Opened from the edit button on Clinic Profile
// and on each clinic in Clinic Settings → Your Clinics. Same look and keyboard
// handling as the Add Clinic form.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import TextInput from '../../../../components/TranslatedTextInput';
import { launchImageLibrary } from 'react-native-image-picker';
import LinearGradient from 'react-native-linear-gradient';
import AppIcon from '../icons/AppIcon';
import LocationPicker from './LocationPicker';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import { CLINICIAN_GRADIENT } from '../../../../theme/palette';
import { deleteClinicLogo, updateClinic } from '../api/doctorClinics';
import { feeCurrencyNeedsSave, loadDoctorFeeCurrency, saveDoctorFeeCurrency } from '../api/doctorFeeCurrency';
import useKeyboardAwareScroll from '../../../../hooks/useKeyboardAwareScroll';
import useKeyboardLift from '../../../../hooks/useKeyboardLift';
import CountryPhoneInput from '../../../../components/common/CountryPhoneInput';
import { buildInternationalPhoneNumber, isValidLocalPhoneNumber, phoneNumberError, splitInternationalPhoneNumber } from '../../../../utils/countryCodes';
import ClinicFeeField, { cleanClinicFee, isValidClinicFee, profileFeeOf } from './ClinicFeeField';
import { DEFAULT_COUNTRY, findCountry } from '../../../../utils/consultationCurrency';
import TimePickerSheet from './TimePickerSheet';
import { TUNNEL_HEADERS } from '../../../../axiosConfig';

const errorText = (err, fallback) => {
  const data = err?.response?.data;
  if (typeof data === 'string') {
    const match = data.match(/Error:\s*([^<\n]+)/);
    return match ? match[1].trim() : fallback;
  }
  return data?.message || data?.error || err?.message || fallback;
};

const formatTime = (value) => {
  const [hour, minute] = String(value || '').split(':').map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return '';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
};

// clinic: { id, name, phone, location, photoUrl, fee } — fee is the clinic's
// own fee, or null when none was saved yet.
export default function EditClinicScreen({ clinic, onBack, onSaved }) {
  // The window does not resize for the keyboard (edge-to-edge), so while it is
  // open the screen is shortened to end at its top edge: the Save Changes
  // footer stays visible above the keyboard and the form scrolls in the space
  // left, with the focused field scrolled into view.
  const {
    scrollRef: kbScrollRef,
    keyboardOpen,
    keyboardTop,
    scrollFocusedInputIntoView: kbFocus,
    handleKeyboardAwareScroll: kbOnScroll,
    handleKeyboardAwareScrollLayout: kbOnLayout,
  } = useKeyboardAwareScroll({ layoutAvoidsKeyboard: true });
  const [screenRef, keyboardLift] = useKeyboardLift(keyboardOpen, keyboardTop);
  const { showToast } = useToast();
  const initialLocation = clinic?.location && clinic.location !== 'Address not available' ? clinic.location : '';
  const [name, setName] = useState(clinic?.name && clinic.name !== 'Unnamed Clinic' ? clinic.name : '');
  const [initialPhone] = useState(() => splitInternationalPhoneNumber(clinic?.phone, clinic?.phoneCountryCode));
  const [phone, setPhone] = useState(initialPhone.phoneNumber);
  const [phoneCountryCode, setPhoneCountryCode] = useState(initialPhone.countryCode);
  const [location, setLocation] = useState(initialLocation);
  const [openingTime, setOpeningTime] = useState(clinic?.openingTime || '');
  const [closingTime, setClosingTime] = useState(clinic?.closingTime || '');
  const [timePickerField, setTimePickerField] = useState(null);
  const [fee, setFee] = useState(clinic?.fee != null ? String(clinic.fee) : '');
  // The doctor's fee currency as loaded, and the country picked here.
  const [feeState, setFeeState] = useState(null);
  const [feeCountry, setFeeCountry] = useState(DEFAULT_COUNTRY);
  const [photo, setPhoto] = useState(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [logo, setLogo] = useState(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Fees are in the doctor's currency. A clinic without its own fee still
  // charges the old profile fee, so the form starts from that amount.
  useEffect(() => {
    loadDoctorFeeCurrency().then((loaded) => {
      setFeeState(loaded);
      setFeeCountry(loaded.country);
      const oldProfileFee = profileFeeOf(loaded.user);
      if (clinic?.fee == null && oldProfileFee != null) setFee((prev) => prev || String(oldProfileFee));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const currency = findCountry(feeCountry)?.currency || 'INR';

  const previewUri = photo?.uri || (!photoFailed && clinic?.photoUrl) || '';
  const logoUri = logo?.uri || (!logoRemoved && !logoFailed && clinic?.logoUrl) || '';

  const pickPhoto = async () => {
    const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, quality: 0.8, maxWidth: 1600, maxHeight: 1600 });
    if (result.didCancel || !result.assets?.length) return;
    const asset = result.assets[0];
    // The server takes JPEG, PNG or WebP up to 5 MB.
    if (asset.type && !/image\/(jpe?g|png|webp)/i.test(asset.type)) {
      setError('Please choose a JPG, PNG or WebP photo.');
      return;
    }
    if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
      setError('Photo is too large. Please choose one under 5 MB.');
      return;
    }
    setError('');
    setPhoto(asset);
  };

  const pickLogo = async () => {
    const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, quality: 0.9, maxWidth: 1200, maxHeight: 1200 });
    if (result.didCancel || !result.assets?.length) return;
    const asset = result.assets[0];
    if (asset.type && !/image\/(jpe?g|png|webp)/i.test(asset.type)) {
      setError('Please choose a JPG, PNG or WebP logo.');
      return;
    }
    if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
      setError('Logo is too large. Please choose one under 5 MB.');
      return;
    }
    setError('');
    setLogo(asset);
    setLogoRemoved(false);
  };

  const handleRemoveLogo = async () => {
    if (removingLogo || !logoUri) return;

    // A newly picked logo has not reached the server yet. Clear only the local
    // selection instead of sending a delete request for the saved logo.
    if (logo?.uri) {
      setLogo(null);
      setLogoFailed(false);
      setLogoRemoved(false);
      showToast('Selected clinic logo removed');
      return;
    }
    if (!clinic?.id) return;

    try {
      setRemovingLogo(true);
      await deleteClinicLogo(clinic.id);
      setLogo(null);
      setLogoRemoved(true);
      setLogoFailed(false);
      showToast('Clinic logo removed');
    } catch (err) {
      setError(errorText(err, 'Clinic logo could not be removed. Please try again.'));
    } finally {
      setRemovingLogo(false);
    }
  };

  const handleSave = async () => {
    const missing = [];
    if (!name.trim()) missing.push('Clinic Name');
    if (!phone.trim()) missing.push('Phone');
    if (!location.trim()) missing.push('Address');
    if (!openingTime) missing.push('Opening Time');
    if (!closingTime) missing.push('Closing Time');
    if (fee === '') missing.push('Consultation Fee');
    if (missing.length) {
      setError(`Missing: ${missing.join(', ')}`);
      return;
    }
    if (!isValidLocalPhoneNumber(phone, phoneCountryCode)) {
      setError(phoneNumberError(phone, phoneCountryCode, { mobile: false }));
      return;
    }
    if (!isValidClinicFee(fee, currency)) {
      setError(`Enter a valid consultation fee in ${currency}`);
      return;
    }
    if (openingTime >= closingTime) {
      setError('Closing time must be later than opening time.');
      return;
    }
    try {
      setSaving(true);
      setError('');
      // A new (or mismatched) currency is saved on the doctor first.
      if (feeCurrencyNeedsSave(feeState, feeCountry)) {
        const savedCurrency = await saveDoctorFeeCurrency(feeState.user, feeCountry);
        setFeeState((prev) => ({ ...prev, country: feeCountry, currency, savedCurrency }));
      }
      const updated = await updateClinic(clinic.id, {
        name: name.trim(),
        phone: buildInternationalPhoneNumber(phoneCountryCode, phone),
        location: location.trim(),
        openingTime,
        closingTime,
        fee,
        photo,
        logo,
      });
      // The server drops fields it doesn't store and still answers 200, so
      // check the saved clinic really carries the fee that was sent.
      const feeDropped = !!updated && updated.fee !== Number(fee);
      if (feeDropped) console.warn('[clinic-fee] fee not in saved clinic:', Object.keys(updated.raw || {}).join(','));
      showToast(feeDropped
        ? 'Clinic updated, but the server did not save the clinic fee. Fee support is needed on the backend.'
        : 'Clinic updated');
      onSaved?.(updated);
    } catch (err) {
      setError(errorText(err, 'Clinic could not be updated. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View ref={screenRef} collapsable={false} style={[s.screen, keyboardLift > 0 && { paddingBottom: keyboardLift }]}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8} disabled={saving}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <View style={s.flex}>
          <Text style={s.title}>Edit Clinic</Text>
          <Text style={s.subtitle}>Update clinic photo, contact and location</Text>
        </View>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        ref={kbScrollRef}
        contentContainerStyle={s.content}
        onScroll={kbOnScroll}
        onLayout={kbOnLayout}
        onFocusCapture={kbFocus}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
      >
        <Section icon="upload" label="Clinic Photo">
          <Pressable onPress={pickPhoto} disabled={saving} style={({ pressed }) => [s.photoBox, pressed && s.pressed]}>
            {previewUri ? (
              <Image source={{ uri: previewUri }} style={s.photo} onError={() => setPhotoFailed(true)} />
            ) : (
              <View style={s.photoEmpty}>
                <AppIcon name="upload" size={24} color="#0D9488" strokeWidth={1.8} />
                <Text style={s.photoEmptyText}>Tap to add a clinic photo</Text>
              </View>
            )}
            {!!previewUri && (
              <View style={s.photoBadge}>
                <AppIcon name="pencil" size={13} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={s.photoBadgeText}>Change Photo</Text>
              </View>
            )}
          </Pressable>
          <Text style={s.hint}>{photo ? 'New photo selected — it will replace the current one.' : 'JPG, PNG or WebP, up to 5 MB.'}</Text>
        </Section>

        <Section icon="briefcase" label="Clinic Logo" cardStyle={s.logoSectionCard}>
          <Pressable onPress={pickLogo} disabled={saving || removingLogo} style={({ pressed }) => [s.photoBox, s.logoBox, pressed && s.pressed]}>
            {logoUri ? (
              <Image source={{ uri: logoUri, headers: TUNNEL_HEADERS }} style={s.logoImage} resizeMode="contain" onError={() => setLogoFailed(true)} />
            ) : (
              <View style={s.photoEmpty}>
                <AppIcon name="briefcase" size={24} color="#0D9488" strokeWidth={1.8} />
                <Text style={s.photoEmptyText}>Tap to add a clinic logo</Text>
              </View>
            )}
            {!!logoUri && (
              <View style={s.photoBadge}>
                <AppIcon name="pencil" size={13} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={s.photoBadgeText}>Change Logo</Text>
              </View>
            )}
          </Pressable>
          <View style={s.logoMeta}>
            {!!logoUri && (
              <Pressable onPress={handleRemoveLogo} disabled={removingLogo || saving} style={s.removeLogoBtn} accessibilityRole="button">
                {removingLogo ? <ActivityIndicator size="small" color="#B42318" /> : <AppIcon name="trash" size={14} color="#B42318" strokeWidth={2} />}
                <Text style={s.removeLogoText}>Delete clinic logo</Text>
              </Pressable>
            )}
            <Text style={s.hint}>This logo is shown on the clinic QR card. JPG, PNG or WebP, up to 5 MB.</Text>
          </View>
        </Section>

        <Section icon="briefcase" label="Clinic Details">
          <Field label="Clinic Name" value={name} onChangeText={setName} placeholder="Enter clinic name" />
          <View style={s.field}>
            <Text style={s.fieldLabel}>Phone Number</Text>
            <CountryPhoneInput mobile={false} value={phone} countryCode={phoneCountryCode} onChangePhoneNumber={setPhone} onChangeCountryCode={setPhoneCountryCode} onFocus={kbFocus} accentColor="#0D9488" />
          </View>
          <LocationPicker value={location} onChange={setLocation} label="Clinic Address" />
          <View style={s.timeRow}>
            <TimeField label="Opening Time" value={openingTime} onPress={() => setTimePickerField('opening')} />
            <TimeField label="Closing Time" value={closingTime} onPress={() => setTimePickerField('closing')} />
          </View>
        </Section>

        <Section icon="briefcase" label="Consultation Fee">
          <ClinicFeeField
            value={fee}
            onChangeText={(value) => setFee(cleanClinicFee(value, currency))}
            currency={currency}
            onFocus={kbFocus}
            country={feeCountry}
            onCountryChange={setFeeCountry}
            savedCurrency={feeState?.savedCurrency}
          />
          {!!error && <Text translate={false} style={s.error}>{error}</Text>}
        </Section>
      </ScrollView>

      <TimePickerSheet
        visible={Boolean(timePickerField)}
        title={timePickerField === 'opening' ? 'Select opening time' : 'Select closing time'}
        value={timePickerField === 'opening' ? openingTime : closingTime}
        fallback={timePickerField === 'opening' ? '09:00' : '17:00'}
        onCancel={() => setTimePickerField(null)}
        onConfirm={(value) => {
          if (timePickerField === 'opening') setOpeningTime(value);
          if (timePickerField === 'closing') setClosingTime(value);
          setTimePickerField(null);
        }}
      />

      <View style={s.footer}>
        <Pressable onPress={onBack} style={s.cancelBtn} disabled={saving}>
          <Text style={s.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable onPress={handleSave} style={s.saveBtnWrap} disabled={saving}>
          <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.saveBtn}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.saveText}>Save Changes</Text>}
          </LinearGradient>
        </Pressable>
      </View>
    </View>
  );
}

function Section({ icon, label, children, cardStyle }) {
  return (
    <View style={s.section}>
      <View style={s.sectionHeaderRow}>
        <AppIcon name={icon} size={15} color="#0D9488" strokeWidth={1.9} />
        <Text style={s.sectionLabel}>{label}</Text>
      </View>
      <View style={[s.card, cardStyle]}>{children}</View>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType, icon }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.fieldInputWrap}>
        {icon && <AppIcon name={icon} size={16} color="#7B8493" strokeWidth={1.8} />}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          keyboardType={keyboardType}
          style={s.fieldInput}
          placeholderTextColor="#94A3B8"
        />
      </View>
    </View>
  );
}

function TimeField({ label, value, onPress }) {
  return (
    <View style={s.timeField}>
      <Text style={[s.fieldLabel, s.timeLabel]}>{label} *</Text>
      <Pressable style={s.timeInput} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
        <AppIcon name="clock" size={16} color="#0D9488" strokeWidth={1.9} />
        <Text translate={false} style={[s.timeText, !value && s.timePlaceholder]}>{value ? formatTime(value) : 'Select time'}</Text>
      </Pressable>
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  header: { minHeight: 62, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D8DFE9', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, paddingVertical: 10 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  flex: { flex: 1 },
  title: { fontSize: 18, fontWeight: '800', color: '#0D9488' },
  subtitle: { fontSize: 12, color: '#667085', marginTop: 2 },
  content: { padding: 16, paddingBottom: 24 },
  section: { marginBottom: 18 },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 10, marginLeft: 2 },
  sectionLabel: { fontSize: 14, fontWeight: '700', color: '#17243A' },
  card: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#C8D1DF', borderRadius: 14, padding: 14, shadowColor: '#17243A', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  logoSectionCard: { padding: 0, overflow: 'hidden' },
  photoBox: { height: 170, borderRadius: 12, overflow: 'hidden', backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#CCEFEA' },
  logoBox: { height: 190, borderWidth: 0, borderRadius: 0, backgroundColor: '#FFFFFF' },
  pressed: { opacity: 0.85 },
  photo: { width: '100%', height: '100%' },
  logoImage: { width: '100%', height: '100%' },
  logoMeta: { padding: 14, paddingTop: 10 },
  photoEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  photoEmptyText: { fontSize: 13.5, fontWeight: '700', color: '#0F766E' },
  photoBadge: { position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(15, 23, 42, 0.78)', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 6 },
  photoBadgeText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  hint: { fontSize: 12, color: '#667085', marginTop: 8 },
  removeLogoBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, paddingVertical: 3 },
  removeLogoText: { fontSize: 12, fontWeight: '700', color: '#B42318' },
  field: { marginBottom: 14 },
  timeRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  timeField: { flex: 1, marginBottom: 14 },
  timeLabel: { marginLeft: 6 },
  timeInput: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#D5DAE3', borderRadius: 10, paddingHorizontal: 12 },
  timeText: { fontSize: 13.5, color: '#17243A', fontWeight: '600' },
  timePlaceholder: { color: '#94A3B8', fontWeight: '400' },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: '#344054', marginBottom: 6 },
  fieldInputWrap: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderWidth: 1, borderColor: '#D5DAE3', borderRadius: 10, paddingHorizontal: 12, gap: 8 },
  fieldInput: { flex: 1, fontSize: 13.5, color: '#17243A', paddingVertical: 0 },
  error: { fontSize: 13, color: '#DC2626', marginTop: 10 },
  footer: { flexDirection: 'row', gap: 10, padding: 16, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#D8DFE9' },
  cancelBtn: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#D5DAE3', alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 14.5, fontWeight: '700', color: '#344054' },
  saveBtnWrap: { flex: 1.4 },
  saveBtn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontSize: 14.5, fontWeight: '700', color: '#FFF' },
});
