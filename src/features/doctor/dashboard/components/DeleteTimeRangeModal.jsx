import React from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import { createDoctorStyles } from '../theme';

export default function DeleteTimeRangeModal({ visible, timeLabel = '', targetLabel = '', deleting = false, onCancel, onConfirm }) {
  const close = () => !deleting && onCancel?.();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <View style={s.backdrop}>
        <Pressable style={s.backdropTap} onPress={close} />
        <View style={s.card}>
          <View style={s.iconCircle}><AppIcon name="trash" size={25} color="#DC2626" strokeWidth={2.2} /></View>
          <Text style={s.title}>Delete time range?</Text>
          <Text style={s.subtitle}>This availability slot will be removed permanently.</Text>
          <View style={s.rangeBox}>
            <View style={s.rangeIcon}><AppIcon name="clock" size={18} color="#0D9488" strokeWidth={2.2} /></View>
            <View style={s.rangeContent}>
              <Text translate={false} style={s.timeLabel} numberOfLines={1}>{timeLabel}</Text>
              <Text translate={false} style={s.targetLabel} numberOfLines={1}>{targetLabel}</Text>
            </View>
          </View>
          <View style={s.warning}>
            <AppIcon name="info" size={14} color="#9A3412" strokeWidth={2.2} />
            <Text style={s.warningText}>Existing appointments are not cancelled.</Text>
          </View>
          <View style={s.actions}>
            <Pressable style={({ pressed }) => [s.cancelBtn, pressed && s.pressed]} onPress={close} disabled={deleting}>
              <Text style={s.cancelText}>Keep range</Text>
            </Pressable>
            <Pressable style={({ pressed }) => [s.deleteBtn, pressed && s.pressed, deleting && s.busy]} onPress={onConfirm} disabled={deleting}>
              {deleting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <AppIcon name="trash" size={15} color="#FFFFFF" strokeWidth={2.4} />}
              <Text style={s.deleteText}>{deleting ? 'Deleting…' : 'Delete range'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = createDoctorStyles({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  backdropTap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  card: { width: '100%', maxWidth: 390, backgroundColor: '#FFFFFF', borderRadius: 22, padding: 18, shadowColor: '#0F172A', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  iconCircle: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FEE2E2', alignSelf: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A', textAlign: 'center', marginTop: 14 },
  subtitle: { fontSize: 13, lineHeight: 18, color: '#64748B', textAlign: 'center', marginTop: 5 },
  rangeBox: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 17, padding: 12, borderRadius: 14, backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4' },
  rangeIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#CCFBF1' },
  rangeContent: { flex: 1, minWidth: 0 },
  timeLabel: { fontSize: 16, fontWeight: '800', color: '#134E4A' },
  targetLabel: { fontSize: 12, color: '#0F766E', marginTop: 3 },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFF7ED' },
  warningText: { flex: 1, fontSize: 12, lineHeight: 17, color: '#9A3412' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  cancelBtn: { flex: 1, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0' },
  cancelText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  deleteBtn: { flex: 1.15, height: 46, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#DC2626' },
  deleteText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  busy: { opacity: 0.75 },
  pressed: { opacity: 0.8 },
});
