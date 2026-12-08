import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../TranslatedText';

const relativeTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 7
    ? `${days}d ago`
    : date.toLocaleDateString([], { day: '2-digit', month: 'short' });
};

const iconFor = (type = '') => {
  const value = String(type).toLowerCase();
  if (/appointment|booking|session/.test(value)) return 'calendar-outline';
  if (/payment|wallet|earning|payout|withdraw/.test(value)) return 'wallet-outline';
  if (/message|chat|request/.test(value)) return 'chatbubble-outline';
  if (/call|voice|video/.test(value)) return 'call-outline';
  return 'notifications-outline';
};

const normalize = (item = {}, index) => ({
  id: String(item.id || item._id || item.notificationId || `preview-${index}`),
  title: item.title || item.heading || 'Notification',
  body: item.body || item.message || item.content || item.text || '',
  type: item.type || item.category || item.data?.type || 'system',
  createdAt: item.createdAt || item.time || item.timestamp,
  read: Boolean(item.read ?? item.isRead ?? false),
  raw: item.raw || item,
});

export default function NotificationPreviewCard({
  visible,
  onClose,
  onViewAll,
  onItemPress,
  items = [],
  loading = false,
  accentColor = '#2563EB',
  title = 'Notifications',
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const preview = items.slice(0, 4).map(normalize);
  const cardWidth = Math.min(390, Math.max(280, width - 24));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.overlay, { paddingTop: Math.max(insets.top + 16, 76) }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close notifications preview" />
        <View style={[styles.card, { width: cardWidth, borderTopColor: accentColor }]}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>Recent updates</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.close} hitSlop={8} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color="#475569" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.empty}>
              <ActivityIndicator color={accentColor} />
            </View>
          ) : preview.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="notifications-off-outline" size={25} color="#94A3B8" />
              <Text style={styles.emptyText}>No notifications yet</Text>
            </View>
          ) : (
            preview.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={styles.row}
                activeOpacity={0.72}
                onPress={() => onItemPress?.(item.raw)}
              >
                <View style={[styles.icon, { backgroundColor: `${accentColor}14` }]}>
                  <Ionicons name={iconFor(item.type)} size={18} color={accentColor} />
                </View>
                <View style={styles.copy}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
                    {!item.read && <View style={[styles.unread, { backgroundColor: accentColor }]} />}
                  </View>
                  {!!item.body && <Text style={styles.body} numberOfLines={2}>{item.body}</Text>}
                  <Text style={styles.time}>{relativeTime(item.createdAt)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#CBD5E1" />
              </TouchableOpacity>
            ))
          )}

          <TouchableOpacity
            style={[styles.viewAll, { borderTopColor: `${accentColor}24` }]}
            activeOpacity={0.75}
            onPress={onViewAll}
          >
            <Text style={[styles.viewAllText, { color: accentColor }]}>View all notifications</Text>
            <Ionicons name="arrow-forward" size={17} color={accentColor} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'flex-end',
    paddingTop: Platform.OS === 'android' ? 62 : 72,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.18)',
  },
  card: {
    maxHeight: '78%',
    overflow: 'hidden',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderTopWidth: 3,
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F7',
  },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: '#0F172A' },
  subtitle: { marginTop: 1, fontSize: 11, lineHeight: 15, color: '#64748B' },
  close: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  empty: { minHeight: 116, alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { fontSize: 13, color: '#64748B' },
  row: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rowTitle: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#0F172A' },
  unread: { width: 7, height: 7, borderRadius: 4 },
  body: { marginTop: 2, fontSize: 11.5, lineHeight: 16, color: '#64748B' },
  time: { marginTop: 3, fontSize: 10.5, lineHeight: 14, color: '#94A3B8' },
  viewAll: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderTopWidth: 1,
    backgroundColor: '#F8FAFC',
  },
  viewAllText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
});
