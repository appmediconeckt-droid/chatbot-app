import React from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../../../components/TranslatedText';
import AppIcon from '../icons/AppIcon';
import { createDoctorStyles } from '../theme';

// In-app share sheet (PhonePe-style): a preview of what is shared, then one
// sideways-scrolling row of the phone's share apps (PdfFileOpener.getShareTargets).
// Picking one opens that app directly — full screen. Apps picked in the system
// share sheet open as a small floating window on ColorOS (OPPO / realme).
// "More" still opens the system share sheet.
export default function ShareTargetSheet({ visible, title = 'Share', preview, targets, loading, onPick, onMore, onClose }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={[s.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => {}}>
          <View style={s.handle} />
          <View style={s.head}>
            <Text style={s.title}>{title}</Text>
            <Pressable hitSlop={10} style={s.close} onPress={onClose}>
              <AppIcon name="x" size={18} color="#64748B" strokeWidth={2.2} />
            </Pressable>
          </View>

          {!!preview && <View style={s.preview}>{preview}</View>}

          <Text style={s.shareVia}>Share via</Text>
          {loading ? (
            <View style={s.loading}><ActivityIndicator color="#0D9488" /></View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
              {(targets || []).map((t) => {
                // Instagram etc. list several entries ("Chats", "Feed") — show the app name under them.
                const sub = t.appLabel && t.appLabel !== t.label ? t.appLabel : '';
                return (
                  <Pressable
                    key={`${t.packageName}/${t.className}`}
                    style={({ pressed }) => [s.item, pressed && s.pressed]}
                    onPress={() => onPick(t)}
                  >
                    <Image source={{ uri: t.icon }} style={s.icon} />
                    <Text translate={false} style={s.label} numberOfLines={1}>{t.label}</Text>
                    {!!sub && <Text translate={false} style={s.sub} numberOfLines={1}>{sub}</Text>}
                  </Pressable>
                );
              })}
              <Pressable style={({ pressed }) => [s.item, pressed && s.pressed]} onPress={onMore}>
                <View style={s.moreIcon}><AppIcon name="more" size={22} color="#475569" strokeWidth={2.2} /></View>
                <Text style={s.label} numberOfLines={1}>More</Text>
              </Pressable>
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = createDoctorStyles({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#E2E8F0', marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, marginBottom: 4 },
  title: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9' },
  preview: { alignItems: 'center', paddingVertical: 10, marginHorizontal: 16, borderRadius: 16, backgroundColor: '#F8FAFC' },
  shareVia: { fontSize: 12.5, fontWeight: '700', color: '#64748B', paddingHorizontal: 18, marginTop: 12, marginBottom: 2 },
  loading: { height: 92, alignItems: 'center', justifyContent: 'center' },
  row: { paddingHorizontal: 10, paddingVertical: 6 },
  item: { width: 76, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12 },
  pressed: { backgroundColor: '#F1F5F9' },
  icon: { width: 48, height: 48 },
  moreIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 6, fontSize: 12, fontWeight: '600', color: '#1E293B', textAlign: 'center' },
  sub: { fontSize: 10.5, color: '#94A3B8', textAlign: 'center' },
});
