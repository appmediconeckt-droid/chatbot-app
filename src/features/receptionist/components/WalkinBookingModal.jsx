import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../components/TranslatedText';
import TextInput from '../../../components/TranslatedTextInput';
import DateOfBirthPicker from '../../../components/common/DateOfBirthPicker';
import { REC } from '../receptionistUi';
import {
  apiError,
  bookStaffWalkinAppointment,
  fetchStaffWalkinSlots,
  matchStaffFollowUps,
} from '../receptionistApi';
import { indiaToday } from '../receptionistUtils';
import { followUpStatusLabel, formatFollowUpDate, isBookableFollowUp } from '../../../services/followUps';

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function WalkinBookingModal({ visible, onClose, onBooked }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [date, setDate] = useState(indiaToday);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [slots, setSlots] = useState([]);
  const [slotLoading, setSlotLoading] = useState(false);
  const [time, setTime] = useState('');
  const [matches, setMatches] = useState([]);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState('');
  const [selectedFollowUpId, setSelectedFollowUpId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const matchRequest = useRef(0);

  const availableMatches = useMemo(() => matches.filter(isBookableFollowUp), [matches]);

  useEffect(() => {
    if (!visible) return;
    setName('');
    setPhone('');
    setSymptoms('');
    setDate(indiaToday());
    setTime('');
    setMatches([]);
    setSelectedFollowUpId(null);
    setError('');
    setMatchError('');
  }, [visible]);

  useEffect(() => {
    if (!visible || !date) return undefined;
    let cancelled = false;
    setSlotLoading(true);
    setTime('');
    fetchStaffWalkinSlots(date)
      .then((rows) => { if (!cancelled) setSlots([...new Set(rows)]); })
      .catch((err) => { if (!cancelled) { setSlots([]); setError(apiError(err, 'Available slots could not be loaded.')); } })
      .finally(() => { if (!cancelled) setSlotLoading(false); });
    return () => { cancelled = true; };
  }, [visible, date]);

  useEffect(() => {
    setSelectedFollowUpId(null);
    setMatches([]);
    setMatchError('');
    const cleanName = name.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    if (!visible || cleanName.length < 2 || cleanPhone.length < 6) {
      setMatching(false);
      return undefined;
    }
    const requestId = ++matchRequest.current;
    setMatching(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await matchStaffFollowUps(cleanName, cleanPhone);
        if (requestId === matchRequest.current) setMatches(rows);
      } catch (err) {
        if (requestId === matchRequest.current) setMatchError(apiError(err, 'Follow-up check failed. You can still make a normal booking.'));
      } finally {
        if (requestId === matchRequest.current) setMatching(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [visible, name, phone]);

  const submit = async () => {
    const cleanName = name.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanName || cleanPhone.length < 10 || !date || !time) {
      setError('Enter patient name, a valid phone number, date and time.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await bookStaffWalkinAppointment({
        name: cleanName,
        phone: cleanPhone,
        symptoms: symptoms.trim() || (selectedFollowUpId ? 'Follow-up consultation' : 'Walk-in consultation'),
        date,
        time,
        ...(selectedFollowUpId ? { followUpId: selectedFollowUpId } : {}),
      });
      onBooked?.();
      onClose?.();
    } catch (err) {
      setError(apiError(err, 'Walk-in appointment could not be booked.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.header}>
          <Pressable onPress={onClose} style={s.headerButton}><Ionicons name="close" size={23} color="#334155" /></Pressable>
          <View style={s.flex}><Text style={s.title}>Book walk-in</Text><Text style={s.subtitle}>Check follow-up before booking</Text></View>
          <View style={s.headerButton} />
        </View>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Field label="PATIENT NAME">
            <TextInput value={name} onChangeText={setName} placeholder="Patient name" placeholderTextColor="#94A3B8" style={s.input} />
          </Field>
          <Field label="PHONE NUMBER">
            <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={15} placeholder="9876543210" placeholderTextColor="#94A3B8" style={s.input} />
          </Field>

          <View style={s.section}>
            <Text style={s.sectionTitle}>Appointment type</Text>
            <Pressable style={[s.choice, !selectedFollowUpId && s.choiceActive]} onPress={() => setSelectedFollowUpId(null)}>
              <Ionicons name="calendar-outline" size={19} color={REC.primary} />
              <View style={s.flex}><Text style={s.choiceTitle}>Normal appointment</Text><Text style={s.choiceSub}>Create a regular walk-in</Text></View>
              <Ionicons name={!selectedFollowUpId ? 'checkmark-circle' : 'ellipse-outline'} size={21} color={!selectedFollowUpId ? REC.primary : '#CBD5E1'} />
            </Pressable>
            {matching && <View style={s.checking}><ActivityIndicator size="small" color={REC.primary} /><Text style={s.choiceSub}>Checking matching follow-ups...</Text></View>}
            {!!matchError && <Text style={s.warning}>{matchError}</Text>}
            {!matching && name.trim().length >= 2 && phone.replace(/\D/g, '').length >= 6 && !availableMatches.length && !matchError && (
              <Text style={s.noMatch}>No available matching follow-up found.</Text>
            )}
            {availableMatches.map((followUp) => {
              const active = String(selectedFollowUpId) === String(followUp.id);
              return (
                <Pressable key={String(followUp.id)} style={[s.choice, active && s.choiceActive]} onPress={() => setSelectedFollowUpId(followUp.id)}>
                  <Ionicons name="refresh-outline" size={19} color={REC.primary} />
                  <View style={s.flex}>
                    <Text style={s.choiceTitle}>{followUp.reason}</Text>
                    <Text style={s.choiceSub}>{formatFollowUpDate(followUp.followUpDate)} · {followUpStatusLabel(followUp.status)}</Text>
                  </View>
                  <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={21} color={active ? REC.primary : '#CBD5E1'} />
                </Pressable>
              );
            })}
          </View>

          <Field label="SYMPTOMS / REASON">
            <TextInput value={symptoms} onChangeText={setSymptoms} placeholder="Follow-up consultation" placeholderTextColor="#94A3B8" multiline textAlignVertical="top" style={[s.input, s.notes]} />
          </Field>
          <Field label="DATE">
            <Pressable style={s.select} onPress={() => setShowDatePicker(true)}>
              <Ionicons name="calendar-outline" size={18} color={REC.primary} /><Text translate={false} style={s.selectText}>{date}</Text>
            </Pressable>
          </Field>
          {showDatePicker && (
            <DateOfBirthPicker
              value={new Date(`${date}T00:00:00`)}
              title="Walk-in date"
              minimumDate={new Date(`${indiaToday()}T00:00:00`)}
              maximumDate={new Date(new Date().getFullYear() + 1, 11, 31)}
              onChange={(event, value) => { if (event?.type === 'set' && value) setDate(dateKey(value)); }}
              onClose={() => setShowDatePicker(false)}
            />
          )}
          <View style={s.section}>
            <Text style={s.sectionTitle}>Available time</Text>
            {slotLoading ? <ActivityIndicator color={REC.primary} /> : slots.length ? (
              <View style={s.slots}>{slots.map((slot) => (
                <Pressable key={slot} onPress={() => setTime(slot)} style={[s.slot, time === slot && s.slotActive]}>
                  <Text translate={false} style={[s.slotText, time === slot && s.slotTextActive]}>{slot}</Text>
                </Pressable>
              ))}</View>
            ) : <Text style={s.noMatch}>No slots available for this date.</Text>}
          </View>
          {!!error && <View style={s.error}><Text style={s.errorText}>{error}</Text></View>}
        </ScrollView>
        <View style={s.footer}>
          <Pressable disabled={submitting} onPress={submit} style={[s.submit, submitting && s.disabled]}>
            {submitting ? <ActivityIndicator color="#FFFFFF" /> : <><Ionicons name="add-circle-outline" size={18} color="#FFFFFF" /><Text style={s.submitText}>Book walk-in appointment</Text></>}
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Field({ label, children }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text>{children}</View>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  flex: { flex: 1 },
  header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A', textAlign: 'center' },
  subtitle: { marginTop: 1, fontSize: 11, color: '#64748B', textAlign: 'center' },
  content: { padding: 14, paddingBottom: 28 },
  field: { marginBottom: 13 },
  label: { marginBottom: 6, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, color: '#64748B' },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 12, fontSize: 14, color: '#0F172A' },
  notes: { height: 82, paddingTop: 11 },
  section: { marginBottom: 13, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14, backgroundColor: '#FFFFFF' },
  sectionTitle: { marginBottom: 8, fontSize: 14, fontWeight: '800', color: '#0F172A' },
  choice: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginTop: 7, borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 12 },
  choiceActive: { borderColor: REC.primary, backgroundColor: '#F0FDFA' },
  choiceTitle: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  choiceSub: { marginTop: 2, fontSize: 11.5, color: '#64748B' },
  checking: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 11 },
  warning: { marginTop: 8, fontSize: 11.5, lineHeight: 17, color: '#B45309' },
  noMatch: { paddingVertical: 10, fontSize: 12, color: '#64748B', textAlign: 'center' },
  select: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, backgroundColor: '#FFFFFF' },
  selectText: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { minWidth: 76, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, alignItems: 'center' },
  slotActive: { borderColor: REC.primary, backgroundColor: REC.primary },
  slotText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  slotTextActive: { color: '#FFFFFF' },
  error: { padding: 11, borderRadius: 10, backgroundColor: '#FEF2F2' },
  errorText: { fontSize: 12, color: '#B91C1C' },
  footer: { padding: 12, borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  submit: { height: 50, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: REC.primary },
  submitText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  disabled: { opacity: 0.6 },
});
