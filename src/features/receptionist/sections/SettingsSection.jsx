import AppVersionFooter from '../../../components/common/AppVersionFooter';
import { formatPhoneNumber } from '../../../utils/countryCodes';
// Settings — the web ReceptionistSettings: account information and password &
// security (POST /api/auth/changePassword, then sign in again). Logout is in
// the side menu.
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import TextInput from '../../../components/TranslatedTextInput';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../components/TranslatedText';
import { AlertBox, Card, REC, RecButton } from '../receptionistUi';
import { useResponsiveLayout } from '../../../components/common/ResponsiveLayout';
import { apiError, changePassword } from '../receptionistApi';
import { PASSWORD_RULES } from '../receptionistUtils';

const FIELDS = [
  ['oldPassword', 'Current password'],
  ['newPassword', 'New password'],
  ['confirmation', 'Confirm new password'],
];

const shown = (value) => {
  const text = String(value ?? '').trim();
  return text && text !== 'undefined' && text !== 'null' ? text : '';
};

const initialsOf = (name) => shown(name)
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0].toUpperCase())
  .join('') || 'R';

// One account detail: icon tile, label, and the value (wraps, never cut).
function InfoRow({ icon, label, value, last, onPress }) {
  const text = shown(value);
  // With onPress (Assigned doctor) the row opens that page.
  const tappable = Boolean(onPress && text);
  const Row = tappable ? Pressable : View;
  return (
    <Row
      {...(tappable ? { onPress, accessibilityRole: 'button' } : {})}
      style={[s.infoRow, !last && s.infoRowDivider]}
    >
      <View style={s.infoIcon}><Ionicons name={icon} size={17} color={REC.primary} /></View>
      <View style={s.flex}>
        <Text style={s.infoLabel}>{label}</Text>
        <Text translate={false} style={[s.infoValue, !text && s.infoEmpty, tappable && s.infoLink]} selectable={!tappable}>
          {text || 'Not provided'}
        </Text>
      </View>
      {tappable && <Ionicons name="chevron-forward" size={17} color={REC.primary} />}
    </Row>
  );
}

function SectionTitle({ icon, tone, title, subtitle, right }) {
  return (
    <View style={s.titleRow}>
      <View style={[s.titleIcon, { backgroundColor: tone.bg }]}><Ionicons name={icon} size={20} color={tone.fg} /></View>
      <View style={s.flex}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.subtitle}>{subtitle}</Text>
      </View>
      {right}
    </View>
  );
}

export default function SettingsSection({ profile, onPasswordChanged, onNavigate }) {
  const [passwords, setPasswords] = useState({ oldPassword: '', newPassword: '', confirmation: '' });
  const [visible, setVisible] = useState({});
  const [busy, setBusy] = useState(false);
  // Same side margin as Home: without it the bordered cards touched the
  // screen edges (corners cut off) on every size.
  const { gutter } = useResponsiveLayout();
  const inset = { marginHorizontal: gutter };
  const [passwordError, setPasswordError] = useState('');

  const updatePassword = (key, value) => {
    setPasswords((current) => ({ ...current, [key]: value }));
    setPasswordError('');
  };

  const submitPassword = async () => {
    if (busy) return;
    setPasswordError('');
    if (!PASSWORD_RULES.every(([, valid]) => valid(passwords.newPassword))) {
      setPasswordError('Your new password must meet all five requirements below.');
      return;
    }
    if (passwords.newPassword !== passwords.confirmation) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (passwords.oldPassword === passwords.newPassword) {
      setPasswordError('Choose a new password different from your current password.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(passwords.oldPassword, passwords.newPassword);
      onPasswordChanged?.();
    } catch (err) {
      setPasswordError(apiError(err, 'Password could not be changed. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card style={inset}>
        <SectionTitle
          icon="person-outline"
          tone={{ bg: '#E3F6F2', fg: '#1C9686' }}
          title="Account information"
          subtitle="Your receptionist account and clinic assignment."
        />
        <View style={s.profileHeader}>
          <View style={s.avatar}>
            <Text translate={false} style={s.avatarText}>{initialsOf(profile.fullName)}</Text>
          </View>
          <View style={s.flex}>
            <Text translate={false} style={s.profileName} numberOfLines={2}>
              {shown(profile.fullName) || 'Receptionist'}
            </Text>
            <View style={s.badgeRow}>
              <View style={s.roleBadge}>
                <Ionicons name="id-card-outline" size={12} color={REC.primary} />
                <Text style={s.roleBadgeText}>Receptionist</Text>
              </View>
              {!!shown(profile.clinic_name) && (
                <Text translate={false} style={s.profileClinic} numberOfLines={1}>{shown(profile.clinic_name)}</Text>
              )}
            </View>
          </View>
        </View>

        <Text style={s.groupLabel}>Contact</Text>
        <View style={s.infoGroup}>
          <InfoRow icon="mail-outline" label="Email address" value={profile.email} />
          <InfoRow
            icon="call-outline"
            label="Phone number"
            value={formatPhoneNumber(profile.phoneNumber || profile.phone, profile.phoneCountryCode)}
            last
          />
        </View>

        <Text style={s.groupLabel}>Assignment</Text>
        <View style={s.infoGroup}>
          <InfoRow icon="medkit-outline" label="Assigned doctor" value={profile.assignedDoctorName} onPress={onNavigate ? () => onNavigate('doctor') : undefined} />
          <InfoRow icon="business-outline" label="Assigned clinic" value={profile.clinic_name} last />
        </View>
      </Card>

      <Card style={inset}>
        <SectionTitle icon="lock-closed-outline" tone={{ bg: '#E8F1FF', fg: '#3975C7' }} title="Password & security" subtitle="Update the password you use to sign in." />
        {FIELDS.map(([key, label]) => (
          <View key={key} style={s.field}>
            <Text style={s.fieldLabel}>{label}</Text>
            <View style={s.passwordInput}>
              <TextInput
                value={passwords[key]}
                onChangeText={(value) => updatePassword(key, value)}
                secureTextEntry={!visible[key]}
                editable={!busy}
                autoCapitalize="none"
                placeholder={label}
                placeholderTextColor="#94A3B8"
                style={s.input}
              />
              <Pressable onPress={() => setVisible((current) => ({ ...current, [key]: !current[key] }))} hitSlop={8}>
                <Ionicons name={visible[key] ? 'eye-off-outline' : 'eye-outline'} size={19} color={REC.muted} />
              </Pressable>
            </View>
          </View>
        ))}
        <View style={s.rules}>
          {PASSWORD_RULES.map(([label, valid]) => {
            const met = Boolean(passwords.newPassword) && valid(passwords.newPassword);
            return (
              <View key={label} style={s.rule}>
                <Ionicons name="checkmark" size={13} color={met ? '#298D69' : '#98A7B2'} />
                <Text style={[s.ruleText, met && s.ruleMet]}>{label}</Text>
              </View>
            );
          })}
        </View>
        <View style={s.gap}><AlertBox text={passwordError} /></View>
        <View style={s.inline}>
          <Ionicons name="shield-checkmark-outline" size={15} color={REC.muted} />
          {/* flex: wrap inside the card instead of running past its right padding on narrow screens. */}
          <Text style={[s.hint, s.flex]}>After saving, sign in again with your new password.</Text>
        </View>
        <View style={s.actions}>
          <RecButton
            label="Clear"
            disabled={busy}
            onPress={() => { setPasswords({ oldPassword: '', newPassword: '', confirmation: '' }); setVisible({}); setPasswordError(''); }}
            style={s.flex}
          />
          <RecButton primary label={busy ? 'Updating...' : 'Update password'} disabled={busy} onPress={submitPassword} style={s.flex} />
        </View>
      </Card>

      {/* Logout is in the side menu. */}
      <AppVersionFooter />
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, backgroundColor: '#F2FAF8', borderWidth: 1, borderColor: '#DDF0EB' },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: REC.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 20, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.5 },
  profileName: { fontSize: 17, fontWeight: '800', color: REC.ink },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  roleBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#BFE4DC' },
  roleBadgeText: { fontSize: 11.5, fontWeight: '700', color: REC.primary },
  profileClinic: { flexShrink: 1, fontSize: 12, color: REC.muted },
  groupLabel: { fontSize: 11, fontWeight: '800', color: REC.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 18, marginBottom: 8 },
  infoGroup: { borderRadius: 12, borderWidth: 1, borderColor: REC.line, backgroundColor: '#FFFFFF', paddingHorizontal: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  infoRowDivider: { borderBottomWidth: 1, borderBottomColor: '#EEF2F5' },
  infoIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#E3F6F2', alignItems: 'center', justifyContent: 'center' },
  infoLabel: { fontSize: 11.5, color: REC.muted, marginBottom: 2 },
  infoValue: { fontSize: 14, fontWeight: '600', color: REC.ink, lineHeight: 19 },
  infoEmpty: { fontWeight: '500', color: '#9AA8B5', fontStyle: 'italic' },
  infoLink: { color: REC.primary },
  gap: { marginTop: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  titleIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: REC.ink },
  subtitle: { fontSize: 12, color: REC.muted, marginTop: 2 },
  field: { marginBottom: 12 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: REC.muted, marginBottom: 6 },
  passwordInput: { height: 46, borderWidth: 1, borderColor: '#D8E1E8', borderRadius: 9, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 },
  input: { flex: 1, fontSize: 14, color: REC.ink, paddingVertical: 0 },
  rules: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 8, padding: 12, borderRadius: 8, backgroundColor: '#F8FAFB' },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ruleText: { fontSize: 11, color: '#98A7B2' },
  ruleMet: { color: '#298D69', fontWeight: '600' },
  hint: { fontSize: 12, color: REC.muted, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
