// My Profile → Edit profile: the receptionist changes their own name and
// phone (the photo is changed by tapping the profile photo itself). Role,
// clinic, shift and staff ID stay with the doctor (Staff Management), so they
// are not editable here. Email is the sign-in id.
import React, { useEffect, useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import TextInput from '../../../components/TranslatedTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../components/TranslatedText';
import { AlertBox, REC, RecButton } from '../receptionistUi';
import { updateMyProfile } from '../receptionistApi';
import CountryPhoneInput from '../../../components/common/CountryPhoneInput';
import { ToastHost, useToast } from '../../../components/common/ToastProvider';
import {
  getPhoneLengthsForCountryCode,
  isValidMobileNumber,
  phoneNumberError,
  splitInternationalPhoneNumber,
} from '../../../utils/countryCodes';

const phoneOf = (profile = {}) => String(profile.phoneNumber || profile.phone || '');

export default function EditProfileSheet({ visible, profile, onClose, onSaved }) {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCountryCode, setPhoneCountryCode] = useState('+91');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [keyboard, setKeyboard] = useState(0);

  // Fill the form only when the sheet opens. The portal's 10s dashboard poll
  // hands down a new `profile` object each time; re-filling on that wiped any
  // typed name / phone back to the saved ones.
  useEffect(() => {
    if (!visible) return;
    setFullName(profile?.fullName || '');
    const savedPhone = splitInternationalPhoneNumber(phoneOf(profile), profile?.phoneCountryCode);
    setPhone(savedPhone.phoneNumber);
    setPhoneCountryCode(savedPhone.countryCode);
    setError('');
    setPhoneError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Edge-to-edge Android ignores adjustResize: lift the sheet by the keyboard.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboard(e.endCoordinates?.height || 0));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const digits = phone.replace(/\D/g, '');
  const originalPhone = splitInternationalPhoneNumber(phoneOf(profile), profile?.phoneCountryCode);
  const changed = fullName.trim() !== (profile?.fullName || '').trim() || digits !== originalPhone.phoneNumber || phoneCountryCode !== originalPhone.countryCode;

  const save = async () => {
    if (fullName.trim().length < 2) { setError('Please enter your full name.'); return; }
    if (!isValidMobileNumber(phone, phoneCountryCode)) {
      const allowedLengths = [...getPhoneLengthsForCountryCode(phoneCountryCode)].sort((a, b) => a - b);
      const digitLength = digits.length;
      const nextLength = allowedLengths.find((length) => length > digitLength);
      const incomplete = !allowedLengths.includes(digitLength) && Boolean(nextLength);
      const message = incomplete
        ? `Enter ${nextLength} digits for ${phoneCountryCode}.`
        : phoneNumberError(phone, phoneCountryCode) || `Enter a valid mobile number for ${phoneCountryCode}.`;

      setError('');
      setPhoneError(incomplete ? `Incomplete mobile number. ${message}` : message);
      showToast({
        title: incomplete ? 'Incomplete mobile number' : 'Invalid mobile number',
        message,
        type: 'error',
        role: 'receptionist',
        translate: false,
      });
      return;
    }
    setSaving(true);
    setError('');
    setPhoneError('');
    try {
      const user = await updateMyProfile(profile, { fullName: fullName.trim(), phoneNumber: digits, phoneCountryCode });
      onSaved({
        ...user,
        fullName: user.fullName || fullName.trim(),
        phoneNumber: user.phoneNumber || digits || profile?.phoneNumber,
        phoneCountryCode: user.phoneCountryCode || phoneCountryCode,
      });
    } catch (err) {
      setError(err?.message || 'Profile could not be updated. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const close = () => { if (!saving) onClose(); };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <Pressable style={s.overlay} onPress={close}>
        <Pressable
          style={[s.sheet, { paddingBottom: 18 + Math.max(insets.bottom, keyboard) }]}
          onPress={() => {}}
        >
          <View style={s.handle} />
          <View style={s.head}>
            <View style={s.flex}>
              <Text style={s.title}>Edit profile</Text>
              <Text style={s.sub}>Update your name and phone number.</Text>
            </View>
            <Pressable onPress={close} style={s.close} hitSlop={8} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={REC.ink} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={s.label}>Full name</Text>
            <View style={s.input}>
              <Ionicons name="person-outline" size={17} color={REC.muted} />
              <TextInput
                value={fullName}
                onChangeText={(value) => { setFullName(value); setError(''); }}
                style={s.inputText}
                placeholder="Your full name"
                placeholderTextColor="#94A3B8"
                autoCapitalize="words"
                maxLength={60}
                editable={!saving}
              />
            </View>

            <Text style={s.label}>Phone number</Text>
            <CountryPhoneInput
              value={phone}
              countryCode={phoneCountryCode}
              error={phoneError}
              onChangePhoneNumber={(value) => { setPhone(value); setError(''); setPhoneError(''); }}
              onChangeCountryCode={(value) => { setPhoneCountryCode(value); setError(''); setPhoneError(''); }}
              editable={!saving}
            />

            <Text style={s.label}>Email</Text>
            <View style={[s.input, s.inputLocked]}>
              <Ionicons name="mail-outline" size={17} color={REC.muted} />
              <Text translate={false} style={[s.inputText, s.lockedText]} numberOfLines={1}>{profile?.email || 'Not provided'}</Text>
              <Ionicons name="lock-closed" size={14} color="#98A2B3" />
            </View>
            <Text style={s.hint}>Your email is your sign-in ID. Role, clinic and shift are managed by your doctor.</Text>

            <AlertBox text={error} />
          </ScrollView>

          <View style={s.actions}>
            <RecButton label="Cancel" onPress={close} disabled={saving} style={s.flex} />
            <RecButton
              primary
              icon={saving ? undefined : 'checkmark'}
              label={saving ? 'Saving...' : 'Save changes'}
              onPress={save}
              disabled={saving || !changed}
              style={s.flex}
            />
          </View>
          {visible && <ToastHost />}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  overlay: { flex: 1, backgroundColor: 'rgba(32,50,72,0.5)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 600, alignSelf: 'center', backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10, maxHeight: '92%' },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D0D5DD', alignSelf: 'center', marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
  title: { fontSize: 19, fontWeight: '800', color: REC.ink },
  sub: { fontSize: 12.5, color: REC.muted, marginTop: 2 },
  close: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#F2F5F7', alignItems: 'center', justifyContent: 'center' },
  form: { paddingTop: 4 },
  label: { fontSize: 12, fontWeight: '700', color: REC.muted, marginBottom: 6, marginTop: 12 },
  input: { height: 48, borderWidth: 1, borderColor: '#D8E1E8', borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, backgroundColor: '#FFFFFF' },
  inputLocked: { backgroundColor: '#F6F8FB', borderColor: '#E5EBF0' },
  inputText: { flex: 1, fontSize: 14.5, color: REC.ink, paddingVertical: 0 },
  lockedText: { color: '#667085' },
  hint: { fontSize: 11.5, lineHeight: 16, color: REC.muted, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
