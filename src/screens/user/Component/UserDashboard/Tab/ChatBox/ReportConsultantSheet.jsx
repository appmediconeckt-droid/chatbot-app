// "Report consultant": the patient picks a reason, may add details, and can
// block the consultant at the same time. Sending opens the mail app with the
// report to Humaeli support filled in (see utils/chatSafety).
import React, { useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Text from '../../../../../../components/TranslatedText';
import TextInput from '../../../../../../components/TranslatedTextInput';
import {
  KeyboardSheet,
  KeyboardSheetOverlay,
  KeyboardSheetScroll,
} from '../../../../../../components/common/KeyboardSheet';
import { REPORT_REASONS } from '../../../../../../utils/chatSafety';
import { SUPPORT_EMAIL } from '../../../../../../config';
import PATIENT from '../../../../../../theme/palette';

const GREEN = PATIENT.primary;

export default function ReportConsultantSheet({ visible, consultantName, alreadyBlocked, onClose, onSubmit }) {
  const [reasonId, setReasonId] = useState('');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setReasonId('');
    setDetails('');
    setAlsoBlock(false);
    setSending(false);
  }, [visible]);

  const needsDetails = reasonId === 'other' && !details.trim();
  const canSend = Boolean(reasonId) && !needsDetails && !sending;

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await onSubmit({ reasonId, details, alsoBlock: alsoBlock && !alreadyBlocked });
    } catch (error) {
      Alert.alert('Report', error?.message || `Please email ${SUPPORT_EMAIL} with your report.`);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSheetOverlay style={styles.overlay}>
        <KeyboardSheet style={styles.sheet} bottomPadding={14}>
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="flag" size={18} color="#B45309" />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>Report consultant</Text>
              <Text translate={false} style={styles.subtitle} numberOfLines={1}>{consultantName}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Ionicons name="close" size={24} color="#475569" />
            </TouchableOpacity>
          </View>

          <KeyboardSheetScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>What went wrong?</Text>
            {REPORT_REASONS.map((reason) => {
              const selected = reason.id === reasonId;
              return (
                <TouchableOpacity
                  key={reason.id}
                  style={[styles.reason, selected && styles.reasonSelected]}
                  onPress={() => setReasonId(reason.id)}
                  activeOpacity={0.85}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? GREEN : '#94A3B8'} />
                  <Text style={[styles.reasonText, selected && styles.reasonTextSelected]}>{reason.label}</Text>
                </TouchableOpacity>
              );
            })}

            <Text style={[styles.label, styles.labelGap]}>
              {reasonId === 'other' ? 'Tell us what happened *' : 'Details (optional)'}
            </Text>
            <TextInput
              value={details}
              onChangeText={setDetails}
              placeholder="Describe what happened"
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={1000}
              style={styles.input}
            />

            {!alreadyBlocked && (
              <TouchableOpacity style={styles.blockRow} onPress={() => setAlsoBlock((value) => !value)} activeOpacity={0.85}>
                <Ionicons name={alsoBlock ? 'checkbox' : 'square-outline'} size={22} color={alsoBlock ? '#DC2626' : '#94A3B8'} />
                <View style={styles.blockText}>
                  <Text style={styles.blockTitle}>Also block this consultant</Text>
                  <Text style={styles.blockHint}>You won't be able to message or call them until you unblock.</Text>
                </View>
              </TouchableOpacity>
            )}

            <View style={styles.note}>
              <Ionicons name="mail-outline" size={16} color="#475569" />
              <Text style={styles.noteText}>
                Your email app will open with this report to {SUPPORT_EMAIL}. Tap send there — our team reviews every report.
              </Text>
            </View>
          </KeyboardSheetScroll>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancel} onPress={onClose} disabled={sending}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.send, !canSend && styles.sendDisabled]} onPress={submit} disabled={!canSend}>
              <Ionicons name="send" size={16} color="#FFFFFF" />
              <Text style={styles.sendText}>Send report</Text>
            </TouchableOpacity>
          </View>
        </KeyboardSheet>
      </KeyboardSheetOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { flexShrink: 1, maxHeight: '90%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  headerIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FEF3C7' },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12.5, color: '#64748B', marginTop: 1 },
  body: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6 },
  label: { fontSize: 13, fontWeight: '800', color: '#334155', marginBottom: 8 },
  labelGap: { marginTop: 8 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 7 },
  reasonSelected: { borderColor: GREEN, backgroundColor: '#F0FDF4' },
  reasonText: { flex: 1, fontSize: 14, color: '#1E293B' },
  reasonTextSelected: { fontWeight: '700', color: GREEN },
  input: { minHeight: 84, maxHeight: 160, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#0F172A', textAlignVertical: 'top' },
  blockRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2' },
  blockText: { flex: 1 },
  blockTitle: { fontSize: 14, fontWeight: '800', color: '#991B1B' },
  blockHint: { fontSize: 12, color: '#7F1D1D', marginTop: 2 },
  note: { flexDirection: 'row', gap: 8, marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: '#F8FAFC' },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, color: '#475569' },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  cancel: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 13, borderRadius: 12, backgroundColor: '#F1F5F9' },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#334155' },
  send: { flex: 1.4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 12, backgroundColor: '#B45309' },
  sendDisabled: { opacity: 0.45 },
  sendText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
});
