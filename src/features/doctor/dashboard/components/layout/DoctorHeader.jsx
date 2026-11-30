// Ported from MediconecktApp's src/doctor/components/layout/DoctorHeader.tsx.
// Adaptation: the header reads the real (mock) doctor name from
// AsyncStorage instead of the source's hardcoded "Dr. Sharma".
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import axiosInstance from '../../../../../axiosConfig';
import DoctorAvatar from './DoctorAvatar';
import Text from '../../../../../components/TranslatedText';
import NotificationPreviewCard from '../../../../../components/common/NotificationPreviewCard';
import { colors, typography, createDoctorStyles } from '../../theme';
import AppIcon from '../../icons/AppIcon';
import { formatDoctorDisplayName, loadDoctorDisplayProfile } from '../../api/doctorAppointments';
import { fetchNotificationList, subscribeToNewNotifications } from '../../api/doctorNotifications';
import { toDoctorNotifications } from '../NotificationsScreen';
import {
  isLocalNotificationId,
  markLocalNotificationRead,
} from '../../../../../services/localNotifications';

// Fallback refresh for the bell when the socket isn't delivering events.
const UNREAD_POLL_MS = 60000;

export default function DoctorHeader({
  onMenuPress,
  onProfilePress,
  onNotificationsPress,
  onNotificationOpen,
}) {
  const [doctorName, setDoctorName] = useState('Doctor');
  // Unread notifications (same list and rules as the Notifications screen).
  // The red badge used to be drawn always, whether or not anything was unread.
  const [unread, setUnread] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    loadDoctorDisplayProfile().then(({ name }) => setDoctorName(name));
  }, []);

  useEffect(() => {
    let mounted = true;
    const refresh = () => fetchNotificationList()
      .then((list) => {
        if (!mounted) return;
        const normalized = toDoctorNotifications(list);
        setNotifications(normalized);
        setUnread(normalized.filter((n) => !n.read).length);
      })
      .catch(() => { /* keep the last count */ });
    refresh();
    const timer = setInterval(refresh, UNREAD_POLL_MS);
    const unsubscribe = subscribeToNewNotifications(refresh);
    return () => { mounted = false; clearInterval(timer); unsubscribe(); };
  }, []);

  const displayName = formatDoctorDisplayName(doctorName);

  const openPreview = async () => {
    setPreviewVisible(true);
    setPreviewLoading(true);
    try {
      const normalized = toDoctorNotifications(await fetchNotificationList());
      setNotifications(normalized);
      setUnread(normalized.filter((item) => !item.read).length);
    } catch (_) { /* retain the last successful preview */ }
    finally { setPreviewLoading(false); }
  };

  const openNotification = async (item) => {
    setPreviewVisible(false);
    setNotifications((current) => current.map((entry) => (
      entry.id === item.id ? { ...entry, read: true } : entry
    )));
    setUnread((count) => item.read ? count : Math.max(0, count - 1));
    if (!item.read) {
      try {
        if (isLocalNotificationId(item.id)) await markLocalNotificationRead(item.id);
        else await axiosInstance.patch(`/api/notifications/${item.id}/read`);
      } catch (_) { /* destination should still open */ }
    }
    if (item.target) onNotificationOpen?.(item.target, item.appointmentId || null);
    else onNotificationsPress?.();
  };

  return (
    <>
      <View style={styles.header}>
      <Pressable accessibilityLabel="Open menu" style={styles.menu} onPress={onMenuPress}>
        <AppIcon name="menu" size={24} strokeWidth={2} color={colors.ink} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View doctor profile"
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
        style={({ pressed }) => [styles.titleArea, pressed && styles.profilePressed]}
        onPress={() => onProfilePress?.()}
      >
        <Text translate={false} style={styles.doctor} numberOfLines={1} ellipsizeMode="tail">{displayName}</Text>
      </Pressable>
      {/* No Settings gear here: Settings is in the sidebar. */}
      <View style={styles.actions}>
        <Pressable
          accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          style={[styles.actionButton, styles.bell]}
          onPress={openPreview}
        >
          <AppIcon name="bell" size={17} strokeWidth={1.9} color="#20242C" />
          {unread > 0 && (
            <View style={styles.badge}>
              <Text translate={false} style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Doctor profile"
          hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
          style={({ pressed }) => [styles.avatarButton, pressed && styles.profilePressed]}
          onPress={() => onProfilePress?.()}
        >
          <DoctorAvatar size={30} />
        </Pressable>
      </View>
      </View>
      <NotificationPreviewCard
        visible={previewVisible}
        onClose={() => setPreviewVisible(false)}
        items={notifications}
        loading={previewLoading}
        accentColor={colors.blue}
        onItemPress={openNotification}
        onViewAll={() => {
          setPreviewVisible(false);
          onNotificationsPress?.();
        }}
      />
    </>
  );
}

const styles = createDoctorStyles({
  header: { height: 54, paddingHorizontal: 12, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: '#E4E7EC', flexDirection: 'row', alignItems: 'center' },
  menu: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
  titleArea: { flex: 1, minWidth: 0, justifyContent: 'center', paddingRight: 8 },
  doctor: { ...typography.subtitle, fontSize: 16, lineHeight: 20, color: colors.ink },
  profilePressed: { opacity: 0.62 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  actionButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  bell: { position: 'relative' },
  badge: { position: 'absolute', right: 0, top: 1, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.surface },
  badgeText: { fontSize: 9.5, lineHeight: 12, fontWeight: '800', color: '#FFF' },
  avatarButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
});
