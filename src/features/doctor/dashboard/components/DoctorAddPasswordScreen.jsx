import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import TextInput from '../../../../components/TranslatedTextInput';
import AppIcon from '../icons/AppIcon';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import axiosInstance from '../../../../axiosConfig';
import { STRONG_PASSWORD_HINT, passwordRequirements } from '../../../../utils/passwordPolicy';
import useKeyboardAwareScroll from '../../../../hooks/useKeyboardAwareScroll';
import { getStoredDoctorUser } from '../api/doctorAppointments';

// "Add Password" for a doctor who signed up with Google and has no password
// yet — same OTP flow as the user / consultant settings:
//   POST /api/auth/generateOtp         { email }            → OTP to the email
//   POST /api/auth/verify-password-otp { email, otp }       (404 on older servers → continue)
//   POST /api/auth/set-password-by-otp { email, otp, password }
const REQUIREMENTS = passwordRequirements;

export default function DoctorAddPasswordScreen({ onBack, onPasswordAdded }) {
  const {
    scrollRef: kbScrollRef,
    frameInset: kbInset,
    scrollFocusedInputIntoView: kbFocus,
    handleKeyboardAwareScroll: kbOnScroll,
    handleKeyboardAwareScrollLayout: kbOnLayout,
  } = useKeyboardAwareScroll({ frameIsScroll: true });
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showNext, setShowNext] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getStoredDoctorUser().then((user) => {
      setEmail(String(user?.email || user?.user?.email || '').trim().toLowerCase());
    });
  }, []);

  const metRequirements = REQUIREMENTS.map((req) => ({ ...req, met: req.test(next) }));
  const allMet = metRequirements.every((req) => req.met);
  const canSave = otpVerified && allMet && confirm.length > 0 && confirm === next && !busy;

  const apiMessage = (error, fallback) => error?.response?.data?.message || error?.message || fallback;

  const sendOtp = async () => {
    if (!email) return showToast('Email not found. Please sign in again.');
    try {
      setBusy(true);
      const res = await axiosInstance.post('/api/auth/generateOtp', { email });
      if (res.data?.success === false) throw new Error(res.data?.message || 'Failed to send OTP');
      setOtpSent(true);
      setOtpVerified(false);
      setOtp('');
      showToast(res.data?.message || 'OTP sent to your email');
    } catch (error) {
      showToast(apiMessage(error, 'Failed to send OTP'));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (otp.length !== 6) return showToast('Enter the 6-digit OTP');
    try {
      setBusy(true);
      const res = await axiosInstance.post('/api/auth/verify-password-otp', { email, otp });
      if (res.data?.success === false) throw new Error(res.data?.message || 'That OTP is not correct');
      setOtpVerified(true);
    } catch (error) {
      // Older servers have no verify route — the final save still checks the OTP.
      if (error?.response?.status === 404) setOtpVerified(true);
      else showToast(apiMessage(error, 'That OTP is not correct'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!allMet) return showToast('Password does not meet all requirements');
    if (confirm !== next) return showToast('Passwords do not match');
    try {
      setBusy(true);
      const res = await axiosInstance.post('/api/auth/set-password-by-otp', { email, otp, password: next });
      if (res.data?.success === false) throw new Error(res.data?.message || 'Failed to add password');
      showToast('Password added');
      onPasswordAdded?.();
    } catch (error) {
      const message = apiMessage(error, 'Failed to add password');
      // Code expired between verify and save → back to the OTP step.
      if (/otp|code|expired|invalid/i.test(message)) {
        setOtpVerified(false);
        setOtp('');
      }
      showToast(message);
    } finally {
      setBusy(false);
    }
  };

  const eye = (shown, toggle) => (
    <Pressable onPress={toggle} hitSlop={8}>
      <AppIcon name={shown ? 'eye' : 'eye-off'} size={19} color="#7B8493" strokeWidth={1.8} />
    </Pressable>
  );

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={onBack} style={s.backButton} hitSlop={8}>
          <AppIcon name="chevron-left" size={22} color="#1F2937" strokeWidth={2.4} />
        </Pressable>
        <Text style={s.title}>Add Password</Text>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} ref={kbScrollRef} contentContainerStyle={[s.content, kbInset > 0 && { paddingBottom: kbInset + 24 }]} onScroll={kbOnScroll} onLayout={kbOnLayout} onFocusCapture={kbFocus} scrollEventThrottle={16} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <View style={s.infoBox}>
            <Text style={s.infoText}>
              You signed in with Google. Add a password to also sign in with your email. We will send a one-time code to verify it is you.
            </Text>
          </View>

          <Text style={s.label}>Email</Text>
          <View style={[s.inputWrap, s.inputReadOnly]}>
            <AppIcon name="mail" size={17} color="#7B8493" strokeWidth={1.8} />
            <Text translate={false} style={s.readOnlyText} numberOfLines={1}>{email || '—'}</Text>
          </View>

          {!otpVerified && (
            <>
              {otpSent && (
                <>
                  <Text style={[s.label, s.spaced]}>OTP</Text>
                  <View style={s.inputWrap}>
                    <TextInput
                      value={otp}
                      onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      placeholderTextColor="#94A3B8"
                      keyboardType="number-pad"
                      maxLength={6}
                      style={s.input}
                    />
                  </View>
                  <Pressable onPress={sendOtp} disabled={busy} style={s.linkWrap}>
                    <Text style={s.link}>Resend OTP</Text>
                  </Pressable>
                </>
              )}
              <Pressable
                onPress={otpSent ? verifyOtp : sendOtp}
                disabled={busy || (otpSent && otp.length !== 6)}
                style={[s.submit, s.spaced, (busy || (otpSent && otp.length !== 6)) && s.submitDisabled]}
              >
                {busy && <ActivityIndicator color="#FFF" size="small" />}
                <Text style={s.submitText}>{otpSent ? 'Verify OTP' : 'Send OTP'}</Text>
              </Pressable>
            </>
          )}

          {otpVerified && (
            <>
              <View style={s.divider} />
              <View style={s.infoBox}>
                <Text style={s.infoText}>{STRONG_PASSWORD_HINT}</Text>
              </View>

              <Text style={s.label}>New Password</Text>
              <View style={s.inputWrap}>
                <TextInput
                  value={next}
                  onChangeText={setNext}
                  placeholder="Create password"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showNext}
                  style={s.input}
                />
                {eye(showNext, () => setShowNext((v) => !v))}
              </View>

              <View style={s.requirements}>
                <Text style={s.requirementsTitle}>Password Requirements</Text>
                {metRequirements.map((req) => (
                  <View key={req.key} style={s.requirementRow}>
                    <AppIcon name="check" size={15} color={req.met ? '#0D9488' : '#B0B9C6'} strokeWidth={2} />
                    <Text style={[s.requirementText, req.met && s.requirementTextMet]}>{req.label}</Text>
                  </View>
                ))}
              </View>

              <Text style={s.label}>Confirm Password</Text>
              <View style={s.inputWrap}>
                <TextInput
                  value={confirm}
                  onChangeText={setConfirm}
                  placeholder="Re-enter password"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showConfirm}
                  style={s.input}
                />
                {eye(showConfirm, () => setShowConfirm((v) => !v))}
              </View>

              <Pressable onPress={save} disabled={!canSave} style={[s.submit, s.spaced, !canSave && s.submitDisabled]}>
                {busy && <ActivityIndicator color="#FFF" size="small" />}
                <Text style={s.submitText}>{busy ? 'Saving…' : 'Save Password'}</Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const s = createDoctorStyles({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  header: { height: 62, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#D8DFE9', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  title: { fontSize: 19, fontWeight: '800', color: '#0D9488' },
  content: { padding: 16, paddingBottom: 36 },
  card: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#C8D1DF',
    borderRadius: 14,
    padding: 16,
    shadowColor: '#17243A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  infoBox: { backgroundColor: '#F1F4F8', borderRadius: 10, padding: 12, marginBottom: 18 },
  infoText: { fontSize: 12.5, lineHeight: 18, color: '#526078' },
  label: { fontSize: 13, fontWeight: '700', color: '#344054', marginBottom: 7 },
  spaced: { marginTop: 16 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderWidth: 1,
    borderColor: '#D5DAE3',
    borderRadius: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  inputReadOnly: { backgroundColor: '#F8FAFC' },
  readOnlyText: { flex: 1, fontSize: 14, color: '#475569' },
  input: { flex: 1, fontSize: 14, color: '#17243A' },
  linkWrap: { alignSelf: 'flex-end', marginTop: 9 },
  link: { fontSize: 13, fontWeight: '700', color: '#0D9488' },
  divider: { height: 1, backgroundColor: '#EEF1F5', marginVertical: 18 },
  requirements: { backgroundColor: '#F0FDFA', borderRadius: 10, padding: 12, marginTop: 12, marginBottom: 18, gap: 8 },
  requirementsTitle: { fontSize: 13, fontWeight: '700', color: '#17243A', marginBottom: 2 },
  requirementRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  requirementText: { fontSize: 12.5, color: '#7B8493' },
  requirementTextMet: { color: '#0D9488', fontWeight: '600' },
  submit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 12,
    backgroundColor: '#0D9488',
  },
  submitDisabled: { opacity: 0.5 },
  submitText: { fontSize: 15, fontWeight: '700', color: '#FFF' },
});
