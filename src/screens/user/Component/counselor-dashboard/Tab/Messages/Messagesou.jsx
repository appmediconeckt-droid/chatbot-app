import React, { useState, useEffect, useCallback, useRef } from 'react';
import { resetToLoginScreen } from '../../../../../../navigationRef';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import usePullToRefresh from '../../../../../../hooks/usePullToRefresh';
import TranslatedMessageBubble from '../../../../../../components/TranslatedMessageBubble';
import {
  View,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Animated,
  Image,
  Modal,
  ActivityIndicator,
} from 'react-native';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {

  getAnonymousParticipantId,

  getAnonymousUserAvatar,

  getAnonymousUserDisplay,

  getDefaultAvatarUrl,

} from '../../../../../../utils/anonymousUser'; 
import GradientFill from '../../../../../../components/common/GradientFill';
import socketService from '../../../../../../services/socketService';
import { API_BASE_URL } from '../../../../../../axiosConfig';
import CounselorGradientButton from '../../../../../../components/common/CounselorGradientButton';
import { readScreenCache, writeScreenCache } from '../../../../../../utils/screenCache';
import { blockNoticeKind } from '../../../../../../utils/chatSafety';

// Patient photos looked up by user id (one request per person per session).
const knownAvatars = new Map();

// ─── Skeleton ────────────────────────────────────────────────────────────────
const SkeletonItem = () => {
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(shimmerAnim, { toValue: 0, duration: 800, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  const opacity = shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.7] });

  return (
    <View style={styles.skeletonRow}>
      <Animated.View style={[styles.skeletonAvatar, { opacity }]} />
      <View style={styles.skeletonContent}>
        <Animated.View style={[styles.skeletonTitle, { opacity }]} />
        <Animated.View style={[styles.skeletonText, { opacity }]} />
      </View>
      <Animated.View style={[styles.skeletonTime, { opacity }]} />
    </View>
  );
};

// ─── Avatar with photo + onError fallback ─────────────────────────────────────
// Every avatar sits on the same soft-blue circle, with or without a photo
// (the fallback used to take a random colour from the name).
const AVATAR_BG = '#CFE8FB';

const ChatListAvatar = ({ avatarUrl, avatar, name, gender, seed }) => {
  const [failed, setFailed] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);

  if (avatarUrl && !failed) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        style={avatarStyles.img}
        onError={() => setFailed(true)}
      />
    );
  }

  // No avatar of their own: a cartoon avatar in the same style as the rest.
  if (!defaultFailed) {
    return (
      <Image
        source={{ uri: getDefaultAvatarUrl({ seed: seed || name, gender }) }}
        style={avatarStyles.img}
        onError={() => setDefaultFailed(true)}
      />
    );
  }

  return (
    <View
      style={[
        avatarStyles.fallback,
        { backgroundColor: AVATAR_BG },
      ]}
    >
      <Text style={avatarStyles.fallbackText}>
        {avatar || getAnonymousUserAvatar({ name })}
      </Text>
    </View>
  );
};

const avatarStyles = StyleSheet.create({
  // The photo sits inside a soft-blue ring (avatarWrapper): cartoon avatars
  // with a white background otherwise had no visible circle at all.
  img: { width: 46, height: 46, borderRadius: 23, resizeMode: 'cover', backgroundColor: '#FFFFFF' },
  fallback: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  fallbackText: { fontSize: 26 },
});

// ─── Main Component ──────────────────────────────────────────────────────────
const SMSList = ({ counselorData, notifCount = 0, onBellPress, onCompleteProfile }) => {
  const { t } = useLanguageRender();

  const counselorPhoto = counselorData?.profilePhoto || counselorData?.profilePhotoUrl || null;
  const counselorAddress = counselorData?.address || {};
  const hasText = (value) => String(value || '').trim().length > 0;
  const hasArrayItems = (value) => Array.isArray(value) && value.length > 0;
  const hasArrayItemsOrText = (value) => hasArrayItems(value) || hasText(value);
  const addressComplete =
    hasText(counselorAddress.line1) &&
    hasText(counselorAddress.city) &&
    hasText(counselorAddress.state) &&
    hasText(counselorAddress.pincode) &&
    hasText(counselorAddress.country);
  const profileTasks = [
    { label: 'Profile photo', complete: !!counselorPhoto },
    { label: 'Date of birth', complete: !!counselorData?.dateOfBirth },
    { label: 'Gender', complete: !!counselorData?.gender },
    { label: 'Phone', complete: !!counselorData?.phoneNumber },
    { label: 'Specialization', complete: hasArrayItemsOrText(counselorData?.specialization) || hasArrayItems(counselorData?.specializations) },
    { label: 'Qualification', complete: hasText(counselorData?.qualification) || hasText(counselorData?.education) },
    { label: 'Experience', complete: Number(counselorData?.experience) > 0 },
    { label: 'About me', complete: hasText(counselorData?.aboutMe) },
    { label: 'Consultation mode', complete: hasArrayItemsOrText(counselorData?.consultationMode) },
    { label: 'Address', complete: addressComplete },
    { label: 'Certification', complete: hasArrayItems(counselorData?.certifications) },
    { label: 'Languages', complete: hasArrayItemsOrText(counselorData?.languages) },
  ];
  const allProfileTasksComplete = profileTasks.every((task) => task.complete);
  const profileIncomplete = counselorData?.profileCompleted !== true && !allProfileTasksComplete;
  const [searchTerm, setSearchTerm] = useState('');
  const [users, setUsers] = useState([]);
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [chatToDelete, setChatToDelete] = useState(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const navigation = useNavigation();
  const socketRef = useRef(null);
  const suppressChatPress = useRef(false);

  const handleCompleteProfilePress = useCallback(() => {
    if (typeof onCompleteProfile === 'function') {
      onCompleteProfile();
      return;
    }

    navigation.navigate('CounselorDashboard', {
      initialTab: 'profile',
      profileStartEditing: true,
      profileIntentAt: Date.now(),
    });
  }, [navigation, onCompleteProfile]);

  const handleSessionExpired = useCallback(() => {
    AsyncStorage.multiRemove(['token', 'accessToken', 'userData']);
    resetToLoginScreen(navigation);
  }, [navigation]);

  const formatTime = (timeString) => {
    if (!timeString) return '';
    try {
      const messageTime = new Date(timeString);
      const now = new Date();
      const diffDays = Math.floor((now - messageTime) / 86400000);
      if (diffDays === 0) return messageTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      if (diffDays === 1) return 'Yesterday';
      return messageTime.toLocaleDateString([], { month: '2-digit', day: '2-digit' });
    } catch { return ''; }
  };

  const resolveOnlineStatus = (person) => {
    const v = person?.isOnline ?? person?.online;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return ['online', 'true', '1', 'yes'].includes(v.toLowerCase());
    return false;
  };

  // const resolveProfilePhoto = (otherParty) => {
  //   // Try every field name the backend might use for a user's photo
  //   const p =
  //     otherParty.profilePhoto ||
  //     otherParty.avatarUrl ||
  //     otherParty.avatar ||
  //     otherParty.profilePic ||
  //     otherParty.photo ||
  //     otherParty.image ||
  //     otherParty.picture ||
  //     null;
  //   if (!p) return null;
  //   // p can be a Cloudinary object { secure_url, url } or a plain string
  //   const raw = (typeof p === 'object')
  //     ? (p.secure_url || p.url || null)
  //     : p;
  //   if (!raw || typeof raw !== 'string') return null;
  //   if (raw.includes('ui-avatars.com') || raw.includes('dicebear') || raw.includes('gravatar')) return null;
  //   if (raw.startsWith('http')) return raw;
  //   if (raw.startsWith('/')) return `${API_BASE_URL}${raw}`;
  //   return null;
  // };

  // WhatsApp-style: the last saved list shows at once; refreshes run quietly
  // and the loader only appears when there is nothing to show yet.
  const hasRowsRef = useRef(false);
  useEffect(() => { hasRowsRef.current = users.length > 0; }, [users]);
  useEffect(() => {
    readScreenCache('counselor-chat-list').then((cached) => {
      if (!Array.isArray(cached) || !cached.length || hasRowsRef.current) return;
      cached.forEach((item) => { if (item.userId && item.avatarUrl) knownAvatars.set(item.userId, item.avatarUrl); });
      setUsers(cached);
      setLoading(false);
    });
  }, []);

  const fetchChats = useCallback(async () => {
    const token = await AsyncStorage.getItem('token') || await AsyncStorage.getItem('accessToken');
    if (!token) return handleSessionExpired();
    try {
      if (!hasRowsRef.current) setLoading(true);
      const response = await fetch(`${API_BASE_URL}/api/chat/chats`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) return handleSessionExpired();
      const data = await response.json();

   const transformed = (data.chats || []).map((chat) => {
  const otherParty = chat.otherParty || {};

  const anonymousUser =
    getAnonymousUserDisplay(otherParty);

  const actualUserId =
    getAnonymousParticipantId({
      ...otherParty,
      userId: chat.userId,
    }) || chat.userId;

  const lastMessageTime =
    chat.lastMessage?.createdAt ||
    chat.updatedAt ||
    chat.startedAt;

  return {
    id: chat.chatId,
    chatId: chat.chatId,

    userId: actualUserId,
    receiverId: actualUserId,

    name: anonymousUser.name,
    gender: anonymousUser.gender,

    age: otherParty.age || otherParty.ageYears || null,
    // Session topic, if the API attaches one to the chat.
    topic:
      chat.topic ||
      chat.reason ||
      chat.lastAppointment?.reason ||
      otherParty.condition ||
      otherParty.concern ||
      null,

    avatar: anonymousUser.avatar,
    avatarUrl: anonymousUser.avatarUrl,

    // The patient's hidden block / unblock notice never shows as the preview.
    lastMessage: blockNoticeKind(chat.lastMessage?.content)
      ? ''
      : chat.lastMessage?.content || t('messages:noMessages'),

    time: formatTime(lastMessageTime),

    lastActivityAt: lastMessageTime,

    unread: chat.unreadCount || 0,

    status: String(
      chat.status || 'pending'
    ).toLowerCase(),

    online: resolveOnlineStatus(otherParty),

    lastSeen: otherParty.lastSeen || null,
  };
});

      // Photos already looked up this session are reused, not fetched again.
      transformed.forEach((item) => {
        if (!item.avatarUrl && knownAvatars.get(item.userId)) item.avatarUrl = knownAvatars.get(item.userId);
      });
      const rowsMissingAvatar = transformed.filter((item) => !item.avatarUrl && item.userId && !knownAvatars.has(item.userId));
      if (rowsMissingAvatar.length > 0) {
        const liveAvatars = await Promise.all(
          rowsMissingAvatar.map(async (item) => {
            try {
              const res = await fetch(`${API_BASE_URL}/api/auth/getUser/${item.userId}`, {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (!res.ok) return [item.userId, ''];
              const json = await res.json();
              const live = getAnonymousUserDisplay(json?.user || {});
              return [item.userId, live.avatarUrl || ''];
            } catch {
              return [item.userId, ''];
            }
          })
        );

        // Remember every answer (an empty one too) so the same person is not
        // requested again on the next visit.
        liveAvatars.forEach(([userId, url]) => knownAvatars.set(userId, url));
        const avatarByUserId = new Map(liveAvatars.filter(([, url]) => !!url));
        if (avatarByUserId.size > 0) {
          transformed.forEach((item) => {
            if (avatarByUserId.has(item.userId)) {
              item.avatarUrl = avatarByUserId.get(item.userId);
            }
          });
        }
      }

      transformed.sort((a, b) => new Date(b.lastActivityAt) - new Date(a.lastActivityAt));
      setUsers(transformed);
      writeScreenCache('counselor-chat-list', transformed);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [handleSessionExpired]);

  useFocusEffect(useCallback(() => { fetchChats(); }, [fetchChats]));

  // Presence socket — update online status in real-time
  useEffect(() => {
    let refreshTimer = null;
    const setupSocket = async () => {
      const unsubscribers = [];
      try {
        const token = await AsyncStorage.getItem('token') || await AsyncStorage.getItem('accessToken');
        if (!token) return;

        const socket = await socketService.connect();
        socketRef.current = socket;

        unsubscribers.push(await socketService.on('presence-update', ({ userId, isOnline, lastSeen }) => {
          setUsers((prev) => prev.map((item) =>
            String(item.userId || item.receiverId || item.id) === String(userId)
              ? { ...item, online: !!isOnline, lastSeen: lastSeen || item.lastSeen || null }
              : item
          ));
        }));

        // The backend sends chat-list-update for normal sends, while some
        // message delivery paths only emit the message/notification event.
        // Refresh the inbox for all of them so preview, time and unread count
        // update without leaving the consultant Messages screen.
        const refreshChatList = () => {
          if (refreshTimer) return;
          refreshTimer = setTimeout(() => {
            refreshTimer = null;
            fetchChats();
          }, 100);
        };
        unsubscribers.push(await socketService.on('chat-list-update', refreshChatList));
        unsubscribers.push(await socketService.on('profile:updated', refreshChatList));
        unsubscribers.push(await socketService.on('new-message', refreshChatList));
        unsubscribers.push(await socketService.on('message-notification', refreshChatList));

        unsubscribers.push(await socketService.on('disconnect', () => { socketRef.current = null; }));
        socketRef.current._unsubscribers = unsubscribers;
      } catch (err) {
        console.error('Messages presence socket error:', err);
      }
    };

    setupSocket();

    return () => {
      try {
        const unsub = socketRef.current?._unsubscribers || [];
        unsub.forEach(fn => { try { fn(); } catch {} });
      } catch (_) {}
      if (refreshTimer) clearTimeout(refreshTimer);
      socketRef.current = null;
    };
  }, []);

  // ─── Filter chips ───────────────────────────────────────────────────────────
  const [activeFilter, setActiveFilter] = useState('all');
  const filterChips = [
    { id: 'all', label: t('common:all', 'All') },
    { id: 'online', label: t('common:online', 'Online') },
    { id: 'unread', label: t('messages:unread', 'Unread') },
    { id: 'recent', label: t('messages:recent', 'Recent') },
  ];


  const getCategory = (item) => {
    if (item.status === 'pending') {
      return { label: t('messages:newRequest', 'NEW REQUEST'), color: '#1D4ED8', bg: '#EFF6FF' };
    }
    if (item.status === 'rejected' || item.status === 'cancelled' || item.status === 'canceled') {
      return { label: t('messages:closed', 'CLOSED'), color: '#64748B', bg: '#F1F5F9' };
    }
    return null;
  };

  // "28, F • Anxiety Follow-up" - each part appears only if the API sent it, so
  // no age or clinical label is ever invented. Falls back to presence.
  const metaLine = (item) => {
    const who = [item.age, item.gender].filter(Boolean).join(', ');
    const tail = item.topic || (item.online ? t('common:online', 'Online') : '');
    return [who, tail].filter(Boolean).join('  •  ');
  };

  const searchMatched = users.filter((u) =>
    u.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredUsers = searchMatched.filter((u) => {
    if (activeFilter === 'online') return u.online;
    if (activeFilter === 'unread') return u.unread > 0;
    return true; // 'all' and 'recent' (already sorted by recency)
  });

  const handleUserClick = (user) => {
    if (suppressChatPress.current || chatToDelete) {
      suppressChatPress.current = false;
      return;
    }
    setSelectedChatId(user.chatId);
    navigation.navigate('SMSInput', { selectedUser: user, chatId: user.chatId, chatData: user });
  };

  const closeDeleteModal = () => {
    if (deletingChat) return;
    suppressChatPress.current = false;
    setChatToDelete(null);
  };

  const confirmDeleteChat = useCallback(async () => {
    if (!chatToDelete?.chatId || deletingChat) return;

    setDeletingChat(true);
    try {
      const token = await AsyncStorage.getItem('token') || await AsyncStorage.getItem('accessToken');
      if (!token) {
        handleSessionExpired();
        return;
      }

      const response = await fetch(
        `${API_BASE_URL}/api/chat/chat/${encodeURIComponent(chatToDelete.chatId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (response.status === 401) {
        handleSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(`Unable to delete chat (${response.status})`);

      setUsers((currentUsers) => {
        const remainingUsers = currentUsers.filter(
          (item) => String(item.chatId) !== String(chatToDelete.chatId)
        );
        writeScreenCache('counselor-chat-list', remainingUsers);
        return remainingUsers;
      });
      if (String(selectedChatId) === String(chatToDelete.chatId)) {
        setSelectedChatId(null);
      }
      suppressChatPress.current = false;
      setChatToDelete(null);
    } catch (deleteError) {
      console.error('Error deleting consultant chat:', deleteError);
      setError(deleteError.message);
    } finally {
      setDeletingChat(false);
    }
  }, [chatToDelete, deletingChat, handleSessionExpired, selectedChatId]);

  const renderUserItem = ({ item }) => {
    const category = getCategory(item);
    return (
      <TouchableOpacity
        style={[styles.chatCard, selectedChatId === item.chatId && styles.chatRowSelected]}
        onPress={() => handleUserClick(item)}
        onLongPress={() => {
          suppressChatPress.current = true;
          setChatToDelete(item);
        }}
        delayLongPress={500}
        activeOpacity={0.75}
      >
        {/* avatarOuter has no overflow:hidden so the online badge is not clipped */}
        <View style={styles.avatarOuter}>
          <View style={styles.avatarWrapper}>
            <ChatListAvatar
              avatarUrl={item.avatarUrl}
              avatar={item.avatar}
              name={item.name}
              gender={item.gender}
              seed={item.userId}
            />
          </View>
          <View style={[styles.onlineBadge, { backgroundColor: item.online ? '#22c55e' : '#9CA3AF' }]} />
        </View>

        <View style={styles.rowContent}>
          <Text style={styles.nameText} numberOfLines={1}>{t(item.name)}</Text>

          {/* Category badge + meta line */}
          <View style={styles.metaRow}>
            {category ? (
              <View style={[styles.categoryBadge, { backgroundColor: category.bg }]}>
                <Text style={[styles.categoryText, { color: category.color }]}>{t(category.label)}</Text>
              </View>
            ) : null}
            <Text style={styles.metaText} numberOfLines={1}>
              {metaLine(item)}
            </Text>
          </View>

          <View style={styles.rowFooter}>
            <TranslatedMessageBubble
              text={item.lastMessage || ''}
              style={[styles.messageText, item.unread > 0 && styles.messageUnread]}
              numberOfLines={1}
            />
          </View>
        </View>

        {/* Right column: timestamp above the unread count, as in the design. */}
        <View style={styles.rowAside}>
          <Text style={[styles.timeText, item.unread > 0 && styles.timeActive]}>{item.time}</Text>
          {item.unread > 0 ? (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>
                {item.unread > 99 ? '99+' : item.unread}
              </Text>
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  // Render via `ListHeaderComponent={renderListHeader()}` - passing the function
  // makes VirtualizedList treat it as a component *type*, and this arrow is new
  // every render, so the header (search TextInput included) remounted on each
  // keystroke and lost focus after one character.
  // Pull down on the chat list to reload it.
  const { refreshControl } = usePullToRefresh(fetchChats, { color: '#004AC6' });

  const renderListHeader = () => (
    <>
      {/* Filter chips */}
      <View style={styles.chipSection}>
        <FlatList
          data={filterChips}
          keyExtractor={(c) => c.id}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          renderItem={({ item: chip }) => {
            const isActive = activeFilter === chip.id;
            return (
              // GradientFill is an absolute layer, so both states keep the same
              // tree and metrics - selecting a chip can't resize it or shift the row.
              <TouchableOpacity
                style={[styles.chip, isActive && styles.chipActive]}
                onPress={() => setActiveFilter(chip.id)}
                activeOpacity={0.8}
              >
                {isActive ? <GradientFill /> : null}
                <Text style={[styles.chipText, isActive && styles.chipTextActive]}>{t(chip.label)}</Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>
    </>
  );

  const renderEmptyState = () => {
    if (profileIncomplete) {
      return (
        <View style={styles.onboardingCard}>
          <View style={styles.onboardingIcon}>
            <Ionicons name="person-add-outline" size={30} color="#2563EB" />
          </View>
          <Text style={styles.onboardingEyebrow}>WELCOME TO HUMAELI</Text>
          <Text style={styles.onboardingTitle}>Complete your professional profile</Text>
          <Text style={styles.onboardingDescription}>
            Complete your profile to appear in the consultant directory and start receiving consultation requests.
          </Text>

          <View style={styles.profileChecklist}>
            {profileTasks.map((task) => (
              <View key={task.label} style={styles.checklistRow}>
                <Ionicons
                  name={task.complete ? 'checkmark-circle' : 'ellipse-outline'}
                  size={19}
                  color={task.complete ? '#16A34A' : '#94A3B8'}
                />
                <Text style={[styles.checklistText, task.complete && styles.checklistTextDone]}>
                  {task.label}
                </Text>
              </View>
            ))}
          </View>

          <CounselorGradientButton onPress={handleCompleteProfilePress} style={styles.completeProfileBtn}>
            <Text style={styles.completeProfileText}>Complete Profile</Text>
            <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
          </CounselorGradientButton>
        </View>
      );
    }

    if (users.length > 0) {
      return (
        <View style={styles.emptyStateCard}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="search-outline" size={28} color="#64748B" />
          </View>
          <Text style={styles.emptyTitle}>No matching conversations</Text>
          <Text style={styles.emptyDescription}>Try changing your search or filter.</Text>
        </View>
      );
    }

    return (
      <View style={styles.emptyStateCard}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="chatbubbles-outline" size={30} color="#2563EB" />
        </View>
        <Text style={styles.emptyTitle}>No conversations yet</Text>
        <Text style={styles.emptyDescription}>
          Your profile is live. New patient conversations and consultation requests will appear here.
        </Text>
        <TouchableOpacity style={styles.refreshEmptyBtn} onPress={fetchChats} activeOpacity={0.8}>
          <Ionicons name="refresh" size={17} color="#2563EB" />
          <Text style={styles.refreshEmptyText}>Refresh</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {!profileIncomplete && (
        <View style={styles.searchSection}>
          <View style={styles.searchContainer}>
            <View style={styles.searchIconWrap}>
              <Ionicons name="search-outline" size={18} color="#2563EB" />
            </View>
            <TextInput
              style={styles.searchInput}
              placeholder={t('messages:searchMessages')}
              placeholderTextColor="#9CA3AF"
              value={searchTerm}
              onChangeText={setSearchTerm}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {searchTerm.length > 0 && (
              <TouchableOpacity
                style={styles.searchClearButton}
                onPress={() => setSearchTerm('')}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={14} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {loading && users.length === 0 && !profileIncomplete ? (
        <View style={styles.shimmerContainer}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <SkeletonItem key={i} />)}
        </View>
      ) : error && users.length === 0 && !profileIncomplete ? (
        <View style={styles.empty}>
          <Ionicons name="alert-circle-outline" size={40} color="#94A3B8" />
          <Text style={styles.emptyText}>{t('messages:failedToLoad')}</Text>
          <CounselorGradientButton onPress={fetchChats} style={styles.retryBtn}>
            <Text style={styles.retryText}>{t('common:retry')}</Text>
          </CounselorGradientButton>
        </View>
      ) : (
        <FlatList
          data={profileIncomplete ? [] : filteredUsers}
          keyExtractor={(item) => item.id}
          renderItem={renderUserItem}
          ListHeaderComponent={profileIncomplete ? null : renderListHeader()}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.list, profileIncomplete && styles.profileGateList, !profileIncomplete && filteredUsers.length === 0 && styles.listGrow]}
          ListEmptyComponent={renderEmptyState()}
          refreshControl={refreshControl}
        />
      )}

      <Modal
        visible={!!chatToDelete}
        transparent
        animationType="fade"
        onRequestClose={closeDeleteModal}
      >
        <View style={styles.deleteModalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeDeleteModal}
            accessibilityLabel={t('common:cancel', 'Cancel')}
          />
          <View style={styles.deleteModalCard}>
            <View style={styles.deleteModalHeader}>
              <View style={styles.deleteModalIcon}>
                <Ionicons name="trash-outline" size={23} color="#DC2626" />
              </View>
              <Text style={styles.deleteModalTitle}>
                {t('messages:deleteChat', 'Delete Chat')}
              </Text>
            </View>

            {chatToDelete ? (
              <View style={styles.deletePatientCard}>
                <View style={styles.deletePatientAvatar}>
                  <ChatListAvatar
                    avatarUrl={chatToDelete.avatarUrl}
                    avatar={chatToDelete.avatar}
                    name={chatToDelete.name}
                    gender={chatToDelete.gender}
                    seed={chatToDelete.userId}
                  />
                </View>
                <View style={styles.deletePatientInfo}>
                  <Text style={styles.deletePatientName} numberOfLines={1}>
                    {t(chatToDelete.name)}
                  </Text>
                  <Text style={styles.deletePatientMeta} numberOfLines={1}>
                    {metaLine(chatToDelete) || t('messages:conversation', 'Patient conversation')}
                  </Text>
                </View>
              </View>
            ) : null}

            <Text style={styles.deleteModalMessage}>
              {t('messages:deleteUserChatConfirm', 'Are you sure you want to delete this user chat?')}
            </Text>
            <Text style={styles.deleteModalWarning}>
              {t('messages:deleteChatWarning', 'This removes the current history from your view. New messages will restore the conversation.')}
            </Text>

            <View style={styles.deleteModalActions}>
              <TouchableOpacity
                style={[styles.deleteModalButton, styles.deleteCancelButton]}
                onPress={closeDeleteModal}
                disabled={deletingChat}
              >
                <Text style={styles.deleteCancelText}>{t('common:cancel', 'Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.deleteModalButton, styles.deleteConfirmButton]}
                onPress={confirmDeleteChat}
                disabled={deletingChat}
              >
                {deletingChat ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="trash-outline" size={17} color="#FFFFFF" />
                    <Text style={styles.deleteConfirmText}>
                      {t('messages:deleteChat', 'Delete Chat')}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: '#F1F5F9',
  },

  // ─── Greeting header ────────────────────────────────────────────────────────
  greetingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
  },
  greetingLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  greetingAvatar: { width: 42, height: 42, borderRadius: 21 },
  greetingAvatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingAvatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  greetingTextWrap: { flex: 1 },
  greetingWelcome: { fontSize: 12, color: '#94A3B8', fontWeight: '500' },
  greetingName: { fontSize: 16, color: '#0F172A', fontWeight: '800', marginTop: 1 },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute', top: 2, right: 2, minWidth: 17, height: 17, borderRadius: 9,
    paddingHorizontal: 4, backgroundColor: '#EF4444', borderWidth: 1.5, borderColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  bellBadgeText: { color: '#ffffff', fontSize: 9.5, fontWeight: '800' },

  // ─── Search ───────────────────────────────────────────────────────────────
  searchSection: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 3,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    paddingHorizontal: 10,
    height: 46,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  searchIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: '#1E293B',
    paddingVertical: 0,
    backgroundColor: 'transparent',
  },
  searchClearButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E2E8F0',
  },

  // ─── Filter chips ─────────────────────────────────────────────────────────
  chipSection: { backgroundColor: '#F1F5F9', paddingTop: 12, paddingBottom: 4 },
  chipRow: { paddingHorizontal: 14, gap: 8 },
  chip: {
    paddingHorizontal: 16,
    height: 34,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipActive: { borderColor: '#003A9B' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  chipTextActive: { color: '#FFFFFF' },

  // ─── List ─────────────────────────────────────────────────────────────────
  list: { width: '100%', paddingBottom: 100, backgroundColor: '#F1F5F9' },
  profileGateList: { flexGrow: 1, paddingTop: 16, paddingBottom: 28 },
  chatCard: {
    flexDirection: 'row',
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'flex-start',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6EBF2',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  chatRowSelected: { backgroundColor: '#EFF6FF' },

  // ─── Avatar ───────────────────────────────────────────────────────────────
  // avatarOuter: no overflow:hidden so the online badge corner dot is NOT clipped
  avatarOuter: {
    position: 'relative',
    width: 52,
    height: 52,
    marginRight: 13,
  },
  // avatarWrapper: clips the photo/gradient to a circle
  avatarWrapper: {
    width: 52,
    height: 52,
    borderRadius: 26,
    overflow: 'hidden',
    backgroundColor: '#CFE8FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineBadge: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#22c55e',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },

  // ─── Row content ──────────────────────────────────────────────────────────
  rowContent: { flex: 1, justifyContent: 'center' },
  rowAside: { alignItems: 'flex-end', gap: 7, marginLeft: 8 },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  nameText: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  timeText: { fontSize: 11, color: '#94A3B8', textAlign: 'right' },
  timeActive: { color: '#1D4ED8', fontWeight: '700' },

  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, marginBottom: 4 },
  categoryBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5 },
  categoryText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3 },
  metaText: { fontSize: 11.5, color: '#94A3B8', fontWeight: '500', flex: 1 },

  rowFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  messageText: { fontSize: 13, color: '#64748B', flex: 1, marginRight: 8 },
  messageUnread: { color: '#1E293B', fontWeight: '600' },

  // ─── Skeleton ─────────────────────────────────────────────────────────────
  shimmerContainer: { flex: 1, width: '100%' },
  skeletonRow: {
    flexDirection: 'row',
    width: '100%',
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  skeletonAvatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#E2E8F0' },
  skeletonContent: { flex: 1, marginLeft: 13, gap: 8 },
  skeletonTitle: { width: '40%', height: 13, borderRadius: 6, backgroundColor: '#DBEAFE' },
  skeletonText: { width: '70%', height: 10, borderRadius: 6, backgroundColor: '#E2E8F0' },
  skeletonTime: { width: 38, height: 10, borderRadius: 6, backgroundColor: '#E2E8F0' },

  // ─── Empty / Error ────────────────────────────────────────────────────────
  empty: { flex: 1, alignItems: 'center', marginTop: 100, gap: 12 },
  emptyText: { fontSize: 15, color: '#94A3B8', fontWeight: '500' },
  onboardingCard: {
    alignSelf: 'center', width: '92%', maxWidth: 560, marginTop: 24, marginBottom: 120,
    backgroundColor: '#FFFFFF', borderRadius: 24, padding: 22, alignItems: 'center',
    borderWidth: 1, borderColor: '#DBEAFE', shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.08, shadowRadius: 20, elevation: 4,
  },
  onboardingIcon: { width: 58, height: 58, borderRadius: 18, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  onboardingEyebrow: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.4, color: '#2563EB' },
  onboardingTitle: { fontSize: 21, fontWeight: '800', color: '#0F172A', textAlign: 'center', marginTop: 7 },
  onboardingDescription: { fontSize: 13.5, lineHeight: 20, color: '#64748B', textAlign: 'center', marginTop: 9 },
  profileChecklist: { width: '100%', marginTop: 18, gap: 10 },
  checklistRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  checklistText: { fontSize: 13, color: '#475569', fontWeight: '600' },
  checklistTextDone: { color: '#16A34A' },
  completeProfileBtn: { width: '100%', minHeight: 48, marginTop: 22, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  completeProfileText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  // Open (no box), centred in the free space under the search bar.
  emptyStateCard: { flex: 1, alignSelf: 'center', width: '92%', maxWidth: 520, paddingHorizontal: 20, paddingBottom: 60, alignItems: 'center', justifyContent: 'center' },
  listGrow: { flexGrow: 1 },
  emptyIconCircle: { width: 60, height: 60, borderRadius: 20, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 19, fontWeight: '800', color: '#0F172A', textAlign: 'center' },
  emptyDescription: { fontSize: 13.5, lineHeight: 20, color: '#64748B', textAlign: 'center', marginTop: 8 },
  refreshEmptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 18, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12, backgroundColor: '#EFF6FF' },
  refreshEmptyText: { color: '#2563EB', fontSize: 13.5, fontWeight: '700' },
  retryBtn: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
  },
  retryText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
  deleteModalOverlay: {
    flex: 1,
    paddingHorizontal: 22,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteModalCard: {
    width: '100%',
    maxWidth: 440,
    padding: 20,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 12,
  },
  deleteModalHeader: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  deleteModalIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteModalTitle: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  deletePatientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  deletePatientAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    overflow: 'hidden',
    backgroundColor: '#CFE8FB',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deletePatientInfo: { flex: 1 },
  deletePatientName: { fontSize: 15.5, fontWeight: '700', color: '#0F172A' },
  deletePatientMeta: { marginTop: 4, fontSize: 12.5, color: '#64748B' },
  deleteModalMessage: { marginTop: 18, fontSize: 15, lineHeight: 21, color: '#1E293B' },
  deleteModalWarning: { marginTop: 8, fontSize: 12.5, lineHeight: 18, color: '#B45309' },
  deleteModalActions: { flexDirection: 'row', gap: 10, marginTop: 22 },
  deleteModalButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  deleteCancelButton: { backgroundColor: '#F1F5F9' },
  deleteCancelText: { color: '#475569', fontSize: 14, fontWeight: '700' },
  deleteConfirmButton: { backgroundColor: '#DC2626' },
  deleteConfirmText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});

export default SMSList;
