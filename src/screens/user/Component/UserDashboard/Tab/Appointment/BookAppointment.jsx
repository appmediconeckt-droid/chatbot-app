// CounselorRequestChat.js - React Native Version
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  TouchableOpacity,
  FlatList,
  Image,
  Modal,
  ScrollView,
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  Alert,
  Platform,
  useWindowDimensions,
  Animated,
  Keyboard,
} from 'react-native';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import TranslatedMessageBubble from '../../../../../../components/TranslatedMessageBubble';
import api, { API_BASE_URL } from '../../../../../../axiosConfig';
import LinearGradient from 'react-native-linear-gradient';
import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from 'react-native-vector-icons/Ionicons';
import PATIENT from '../../../../../../theme/palette';
import PatientGradientButton from '../../../../../../components/common/PatientGradientButton';
import { displayLocalAlertNotification } from '../../../../../../services/notificationService';
import DoctorBookingModal from './DoctorBookingModal';
import ConsultantProfileSheet from '../ChatBox/ConsultantProfileSheet';
import ZoomableImageViewer from '../../../../../../components/common/ZoomableImageViewer';
import { toImageUri } from '../../../../../../utils/imageUri';
import { getCachedLocationSummary } from '../../../../../../utils/locationHelper';
import {
  formatDistance,
  getDistanceToProfessional,
  getUserCoords,
  isNearby,
} from '../../../../../../utils/nearby';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import socketService from '../../../../../../services/socketService';
import useLiveRefresh from '../../../../../../hooks/useLiveRefresh';
import { feeCurrencyOf } from '../../../../../../utils/consultationCurrency';
import {
  availabilitySubscriptionErrorMessage,
  getAvailabilitySubscription,
  isAvailabilitySubscriptionUnsupported,
  setAvailabilitySubscription,
} from '../../../../../../services/availabilitySubscriptions';
import displayLocale from '../../../../../../utils/displayLocale';

// Same gradient and direction as the wallet balance card.
const WALLET_GRADIENT = ['#006B2C', '#01CE54'];
// Lets an inactive pill keep its own background behind an identically sized
// gradient layer, so selecting a chip cannot change its width.
const TRANSPARENT_GRADIENT = ['transparent', 'transparent'];
const GRADIENT_START = { x: 0, y: 0.5 };
const GRADIENT_END = { x: 1, y: 0.5 };
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUICK_BOOKING_DAYS = 7;
const DAY_CHIP_STRIDE = 64; // styles.dayChip width (56) + styles.dayStrip gap (8)
const isSameDay = (a, b) => a.getFullYear() === b.getFullYear()
  && a.getMonth() === b.getMonth()
  && a.getDate() === b.getDate();

const CounselorListSkeleton = () => {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 850, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 850, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] });
  return (
    <View style={counselorSkel.wrap}>
      <View style={counselorSkel.searchBox}>
        <Animated.View style={[counselorSkel.searchInner, { opacity }]} />
      </View>
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <View key={i} style={counselorSkel.card}>
          <Animated.View style={[counselorSkel.avatar, { opacity }]} />
          <View style={counselorSkel.body}>
            <Animated.View style={[counselorSkel.lineLg, { opacity }]} />
            <Animated.View style={[counselorSkel.lineMd, { opacity }]} />
            <View style={counselorSkel.metaRow}>
              <Animated.View style={[counselorSkel.metaChip, { opacity }]} />
              <Animated.View style={[counselorSkel.metaChip, { opacity }]} />
            </View>
          </View>
          <Animated.View style={[counselorSkel.button, { opacity }]} />
        </View>
      ))}
    </View>
  );
};

const counselorSkel = {
  wrap: { flex: 1, width: '100%', paddingHorizontal: 16, paddingTop: 12 },
  searchBox: { width: '100%', marginBottom: 14 },
  searchInner: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    backgroundColor: '#e2e8f0',
  },
  card: {
    width: '100%',
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: '#eef2f7',
    alignItems: 'center',
  },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#e2e8f0' },
  body: { flex: 1, minWidth: 0, gap: 7 },
  lineLg: { width: '70%', height: 13, borderRadius: 4, backgroundColor: '#e2e8f0' },
  lineMd: { width: '50%', height: 11, borderRadius: 4, backgroundColor: '#edf1f5' },
  metaRow: { flexDirection: 'row', gap: 6, marginTop: 2 },
  metaChip: { width: 50, height: 16, borderRadius: 999, backgroundColor: '#edf1f5' },
  button: { width: 60, height: 30, borderRadius: 15, backgroundColor: '#e2e8f0' },
};
const resolveOnlineStatus = (person) => {
  const explicitOnline = person?.isOnline ?? person?.online;
  if (typeof explicitOnline === 'boolean') return explicitOnline;
  if (typeof explicitOnline === 'string') return ['online','true','1','yes'].includes(String(explicitOnline).toLowerCase());
  return false;
};

// Same location fallback order as the web appointment directory.
const getProfessionalLocation = (professional = {}) => {
  if (typeof professional.location === 'string' && professional.location.trim()) {
    return professional.location.trim();
  }
  if (professional.locationData?.current?.address) {
    return String(professional.locationData.current.address).trim();
  }

  const address = professional.address || {};
  return [address.line1, address.line2, address.city, address.state, address.country]
    .filter(Boolean)
    .join(', ');
};

const CounselorRequestChat = ({
  initialSearchQuery = '',
  initialOpenRequestName = '',
  onInitialOpenHandled,
  onOpenWallet,
}) => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { t } = useLanguageRender();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isSmallPhone = screenWidth < 420;
  const listBottomSpace = isSmallPhone ? 120 : 100;

  // State for counselors list
  const [counselors, setCounselors] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [acceptedChatsByCounselorId, setAcceptedChatsByCounselorId] = useState({});
  const [availabilitySubscriptions, setAvailabilitySubscriptions] = useState({});
  // False when the server has no online-notification route (404) — hide the bell.
  const [availabilityBellSupported, setAvailabilityBellSupported] = useState(true);
  const [availabilityUpdating, setAvailabilityUpdating] = useState({});
  const availabilityRequestsRef = useRef(new Set());
  const availabilityVersionsRef = useRef({});
  const [userAnonymous, setUserAnonymous] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);
  const [selectedCounselorForRequest, setSelectedCounselorForRequest] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [showLocationSearch, setShowLocationSearch] = useState(false);
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  // Location suggestions close with the keyboard (Android back hides the
  // keyboard without blurring the field).
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => setShowLocationDropdown(false));
    return () => sub.remove();
  }, []);
  // 'consultant' | 'doctor' — the two-way switch at the top of the list.
  const [activeFilter, setActiveFilter] = useState('consultant');
  // The user's own coordinates, so "nearby" can mean an actual distance.
  const [userCoords, setUserCoords] = useState(null);
  const isFocused = useIsFocused();
  const [showBookingModal, setShowBookingModal] = useState(false);
  // Doctors book through the web's clinic / slot flow (DoctorBookingModal).
  const [doctorForBooking, setDoctorForBooking] = useState(null);
  const [profileForView, setProfileForView] = useState(null);
  const [photoViewerUri, setPhotoViewerUri] = useState(null);
  const [bookingDateTime, setBookingDateTime] = useState(() => {
    const nextSlot = new Date();
    const roundedMinutes = Math.ceil(nextSlot.getMinutes() / 15) * 15;
    nextSlot.setMinutes(roundedMinutes, 0, 0);
    nextSlot.setHours(nextSlot.getHours() + 1);
    return nextSlot;
  });
  const dayStripRef = useRef(null);
  // Android: the booking popup had no keyboard handling, so the Clinical
  // Notes box opened behind the keyboard (seen on 3-button-navigation
  // phones). The overlay is padded by exactly the part of it the keyboard
  // covers, measured in screen coordinates (pageY vs the keyboard's screenY)
  // so the window's own offset can't skew it; where the system already made
  // room for the keyboard that overlap is 0 and nothing moves.
  const bookingOverlayRef = useRef(null);
  const bookingScrollRef = useRef(null);
  const [bookingKeyboardPad, setBookingKeyboardPad] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android' || !showBookingModal) {
      setBookingKeyboardPad(0);
      return undefined;
    }
    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      const keyboardTop = event?.endCoordinates?.screenY;
      const overlay = bookingOverlayRef.current;
      if (!keyboardTop || !overlay?.measure) return;
      overlay.measure((_x, _y, _width, height, _pageX, pageY) => {
        setBookingKeyboardPad(Math.max(0, Math.round(pageY + height - keyboardTop)));
        // Notes sits near the end of the card: bring it and the buttons up.
        setTimeout(() => bookingScrollRef.current?.scrollToEnd({ animated: true }), 120);
      });
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setBookingKeyboardPad(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [showBookingModal]);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [bookingNotes, setBookingNotes] = useState('');
  // Alerts raised while the booking popup is open. The app's toast is drawn
  // on the screen behind a Modal, so it was hidden by this popup's card; this
  // one is drawn inside the popup, above the card.
  const [bookingAlert, setBookingAlert] = useState(null);
  useEffect(() => {
    if (!bookingAlert) return undefined;
    const timer = setTimeout(() => setBookingAlert(null), 3500);
    return () => clearTimeout(timer);
  }, [bookingAlert]);
  useEffect(() => {
    if (!showBookingModal) setBookingAlert(null);
  }, [showBookingModal]);
  const [paymentConfig, setPaymentConfig] = useState({
    enabled: false,
    fees: { chat: 100, voice: 200, video: 300 },
    durationMinutes: 30,
    requestExpiryHours: 24,
  });
  const handledInitialOpenRef = useRef('');

  useEffect(() => {
    const nextSearch = String(initialSearchQuery || '').trim();
    // The switch follows the search to whichever side has the match (below).
    if (nextSearch) setSearchQuery(nextSearch);
  }, [initialSearchQuery]);

  useEffect(() => {
    const target = String(initialOpenRequestName || '').trim().toLowerCase();
    if (!target) {
      handledInitialOpenRef.current = '';
      return;
    }
    if (counselors.length === 0) return;
    if (handledInitialOpenRef.current === target) return;

    const match = counselors.find((counselor) => {
      const name = String(counselor.name || '').toLowerCase();
      return name === target || name.includes(target) || target.includes(name);
    });

    if (!match) return;
    handledInitialOpenRef.current = target;
    setSelectedCounselorForRequest(match);
    setShowUserModal(true);
    onInitialOpenHandled?.();
  }, [counselors, initialOpenRequestName, onInitialOpenHandled]);
  const [walletBalance, setWalletBalance] = useState(null);

  // Get user ID and token from AsyncStorage
  const [userId, setUserId] = useState(null);
  const [token, setToken] = useState(null);

  useEffect(() => {
    loadUserData();
    fetchAcceptedChats();
  }, []);

  useEffect(() => {
    if (typeof initialSearchQuery === 'string' && initialSearchQuery.trim()) {
      setSearchQuery(initialSearchQuery.trim());
    }
  }, [initialSearchQuery]);

  useEffect(() => {
    fetchPaymentConfig();
  }, [token]);

  const loadUserData = async () => {
    try {
      const storedUserId = await AsyncStorage.getItem('userId');
      const storedToken = await AsyncStorage.getItem('token') || await AsyncStorage.getItem('accessToken');
      setUserId(storedUserId);
      setToken(storedToken);
    } catch (error) {
      console.error('Error loading user data:', error);
    }
  };

  const getAuthToken = async () => {
    const storedToken = await AsyncStorage.getItem('token');
    const storedAccessToken = await AsyncStorage.getItem('accessToken');
    return storedToken || storedAccessToken || token;
  };

  const fetchPaymentConfig = async () => {
    try {
      const authToken = await getAuthToken();
      if (!authToken) return;

      const headers = { Authorization: `Bearer ${authToken}` };
      const [configRes, walletRes] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/chat/payment-config`, { headers }),
        axios.get(`${API_BASE_URL}/api/wallet/data`, { headers }),
      ]);

      setPaymentConfig((prev) => ({ ...prev, ...(configRes?.data || {}) }));
      setWalletBalance(Number(walletRes?.data?.balance || 0));
    } catch (error) {
      console.warn('Payment config unavailable:', error?.response?.data || error?.message);
    }
  };

  const fetchAcceptedChats = async () => {
    try {
      const authToken = await getAuthToken();
      if (!authToken) {
        setAcceptedChatsByCounselorId({});
        return;
      }

      const response = await axios.get(`${API_BASE_URL}/api/chat/chats`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const chats = Array.isArray(response?.data?.chats) ? response.data.chats : [];
      const acceptedMap = {};

      chats.forEach((chat) => {
        const status = String(chat?.status || '').toLowerCase();
        const counselorId = chat?.otherParty?.id;
        const chatId = chat?.chatId || chat?.id;

        // Track pending requests too. The status is what the card branches on:
        // pending keeps the request state, accepted/active unlocks scheduling.
        if ((status === 'pending' || status === 'accepted' || status === 'active') && counselorId && chatId) {
          acceptedMap[String(counselorId)] = {
            chatId: String(chatId),
            status,
          };
        }
      });

      setAcceptedChatsByCounselorId(acceptedMap);
    } catch (error) {
      console.error('Error loading accepted chats:', error);
      setAcceptedChatsByCounselorId({});
    }
  };

  const openChatBox = (counselor, acceptedChat) => {
    // The photo has to travel with the counselor. Without these fields ChatBox
    // had nothing to resolve and fell back to the green initials avatar.
    // Resolved to a string here on purpose: `counselor.avatar` holds *initials*
    // when there is no photo, and ChatBox would turn that into a bogus
    // `${API_BASE_URL}/AM` image URL.
    const photoUri = toImageUri(counselor.profilePhoto) ||
      (counselor.avatarType === 'image' ? toImageUri(counselor.avatar) : null);

    navigation.navigate('ChatBox', {
      chatId: acceptedChat.chatId,
      counselor: {
        id: counselor.id,
        name: counselor.name,
        specialization: counselor.specialization,
        online: counselor.online ?? counselor.available,
        profilePhoto: photoUri,
        avatar: photoUri,
        avatarType: photoUri ? 'image' : 'text',
      },
    });
  };

  // Only checked `.url`, so Cloudinary objects carrying just `secure_url` (and
  // plain string URLs) resolved to null and the card showed initials instead.
  const getProfilePhotoUrl = (counselor) => toImageUri(counselor?.profilePhoto);

  // Function to get initials for avatar fallback
  const getInitials = (name) => {
    if (!name) return '?';
    return name
      .split(' ')
      .map(word => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  // Fetch counselors from API
  const fetchCounselors = async (silent = false) => {
    try {
      if (!silent) setRefreshing(true);
      // Same endpoint the web appointment tab uses: counsellors AND doctors.
      const response = await api.get('/api/auth/counsellors', {
        headers: { 'Cache-Control': 'no-cache' },
      });

      const list = response.data?.counselors || response.data?.counsellors || [];
      const formattedCounselors = list.map((c) => ({
        id: c._id,
        _id: c._id,
        role: String(c.role || '').trim().toLowerCase(),
        name: c.fullName,
        specialization: Array.isArray(c.specialization) ? c.specialization.join(' , ') : (c.specialization || 'General'),
        experience: `${c.experience || 0} years`,
        // 0 when the backend has no rating yet. It used to default to 4.5, which
        // both faked a 4.5-star score for every unrated counselor and broke the
        // "Top Rated" filter (threshold is also 4.5).
        rating: Number(c.rating) > 0 ? Number(c.rating) : 0,
        online: resolveOnlineStatus(c),
        available: resolveOnlineStatus(c),
        avatar: getProfilePhotoUrl(c) || getInitials(c.fullName),
        avatarType: getProfilePhotoUrl(c) ? 'image' : 'text',
        responseTime: '< 10 seconds',
        profilePhoto: c.profilePhoto,
        email: c.email,
        phone: c.phoneNumber,
        location: getProfessionalLocation(c),
        languages: c.languages,
        consultationFee: c.consultationFee ?? c.fee ?? c.consultation_fee,
        // The currency the doctor charges in (set from their profile country).
        consultationCurrency: feeCurrencyOf(c),
        // 'online' | 'upi' | 'cash', from the doctor's Payment Settings.
        acceptedPaymentMethods: c.acceptedPaymentMethods,
        videoConsultationFee: c.videoConsultationFee ?? c.video_consultation_fee,
        voiceConsultationFee: c.voiceConsultationFee ?? c.voice_consultation_fee,
        qualification: c.qualification,
        // Carried through so the Nearby filter can measure a real distance; the
        // directory payload keeps the coordinates under locationData.current.
        locationData: c.locationData,
      }));

      setCounselors(formattedCounselors);
      await fetchAcceptedChats();
    } catch (error) {
      console.error("Error fetching counselors:", error);
    } finally {
      if (!silent) setRefreshing(false);
    }
  };

  useLiveRefresh(() => fetchCounselors(true), [
    'presence-update', 'chat-list-update', 'chat-status-update', 'counselor-directory-updated',
  ]);

  // Read the location the app already captured for this user (locationHelper
  // caches it after /api/location/update). Re-read on focus so a location set
  // elsewhere starts driving the Nearby filter without a restart.
  useEffect(() => {
    let active = true;
    getCachedLocationSummary()
      .then((summary) => { if (active) setUserCoords(getUserCoords(summary)); })
      .catch(() => { /* nearby simply stays unavailable */ });
    return () => { active = false; };
  }, [isFocused]);

  useEffect(() => {
    let active = true;
    let unsubscribePresence;

    const setupPresence = async () => {
      try {
        await socketService.connect();
        if (!active) return;
        unsubscribePresence = await socketService.on('presence-update', ({ userId: counselorId, isOnline, lastSeen }) => {
          setCounselors((previous) => previous.map((counselor) => (
            String(counselor.id) === String(counselorId)
              ? { ...counselor, online: !!isOnline, available: !!isOnline, lastSeen }
              : counselor
          )));
        });
      } catch (error) {
        console.warn('Consultant presence unavailable:', error?.message || error);
      }
    };

    setupPresence();
    return () => {
      active = false;
      unsubscribePresence?.();
    };
  }, []);

  useEffect(() => {
    let active = true;
    counselors.forEach((counselor) => {
      const key = String(counselor._id);
      if (!counselor._id || availabilityRequestsRef.current.has(key)) return;
      const version = availabilityVersionsRef.current[key] || 0;
      getAvailabilitySubscription(counselor._id)
        .then((subscribed) => {
          if (!active || availabilityRequestsRef.current.has(key) ||
              (availabilityVersionsRef.current[key] || 0) !== version) return;
          setAvailabilitySubscriptions((previous) => ({ ...previous, [key]: subscribed }));
        })
        .catch((error) => {
          if (isAvailabilitySubscriptionUnsupported(error)) {
            if (active) setAvailabilityBellSupported(false);
            return;
          }
          console.warn('Could not load availability notification:', error?.message);
        });
    });
    return () => { active = false; };
  }, [counselors]);

  const toggleAvailabilityNotification = async (counselor) => {
    const counselorId = counselor?._id;
    if (!counselorId) return;
    const key = String(counselorId);
    if (availabilityRequestsRef.current.has(key)) return;
    availabilityRequestsRef.current.add(key);
    availabilityVersionsRef.current[key] = (availabilityVersionsRef.current[key] || 0) + 1;
    const known = availabilitySubscriptions[key];
    let previousState = known;

    try {
      // Only ask the server first when this card's state isn't known yet.
      // The shared API client supplies and refreshes the logged-in user's token.
      if (typeof known !== 'boolean') {
        setAvailabilityUpdating((previous) => ({ ...previous, [key]: true }));
        previousState = await getAvailabilitySubscription(counselorId);
      }
      const requested = !previousState;
      // Flip the bell straight away; the server confirms in the background and
      // a failure puts it back.
      setAvailabilitySubscriptions((previous) => ({ ...previous, [key]: requested }));
      setAvailabilityUpdating((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      const saved = await setAvailabilitySubscription(counselorId, requested);
      setAvailabilitySubscriptions((previous) => ({ ...previous, [key]: saved }));
      if (saved !== requested) {
        throw new Error('The server did not save the requested notification status');
      }
    } catch (error) {
      if (typeof previousState === 'boolean') {
        setAvailabilitySubscriptions((previous) => ({ ...previous, [key]: previousState }));
      }
      if (isAvailabilitySubscriptionUnsupported(error)) {
        setAvailabilityBellSupported(false);
        Alert.alert(
          t('appointment:availabilityNotificationTitle', 'Online notifications'),
          t('appointment:availabilityNotificationUnsupported', 'Online notifications are not available yet. Please check back later.')
        );
        return;
      }
      console.warn('Availability notification update failed:', error?.response?.status, error?.message,
        JSON.stringify(error?.response?.data || {}).slice(0, 200));
      // Say why when the server told us (e.g. "Counselor not found").
      const reason = availabilitySubscriptionErrorMessage(error);
      Alert.alert(
        t('appointment:availabilityNotificationTitle', 'Online notifications'),
        reason || t('appointment:availabilityNotificationFailed', 'Could not update the availability notification. Please try again.')
      );
    } finally {
      availabilityRequestsRef.current.delete(key);
      setAvailabilityUpdating((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
    }
  };

  // Fetch user data when modal opens
  const fetchUserData = async () => {
    if (!userId) {
      const anonymousName = `Anonymous_${Math.floor(Math.random() * 10000)}`;
      setUserAnonymous(anonymousName);
      return;
    }

    try {
      setIsLoading(true);
      const response = await axios.get(
        `${API_BASE_URL}/api/auth/getUser/${userId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        }
      );

      if (response.data.success) {
        const user = response.data.user;
        const anonymousName = user.anonymous || user.fullName || user.name || "";
        setUserAnonymous(anonymousName);
      } else {
        const anonymousName = `Anonymous_${Math.floor(Math.random() * 10000)}`;
        setUserAnonymous(anonymousName);
      }
    } catch (error) {
      console.error("Error fetching user data:", error);
      const anonymousName = `Anonymous_${Math.floor(Math.random() * 10000)}`;
      setUserAnonymous(anonymousName);
    } finally {
      setIsLoading(false);
    }
  };

  // Show notification
  const addNotification = (type, title, message, counselorId = null, chatId = null) => {
    const newNotification = {
      id: Date.now(),
      type,
      title,
      message,
      counselorId,
      chatId,
      timestamp: new Date().toLocaleTimeString(),
      read: false
    };
    setNotifications(prev => [newNotification, ...prev]);

    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== newNotification.id));
    }, 5000);
  };

  // Handle Chat Now click
  const handleChatNow = (counselor) => {
    // If a chat/request already exists (pending or accepted), open the thread
    // directly — regardless of the counselor's online status.
    const existingChat = acceptedChatsByCounselorId[String(counselor.id)];
    if (existingChat?.chatId) {
      openChatBox(counselor, existingChat);
      return;
    }

    // No existing request yet — sending a NEW one needs the counselor available.
    if (!counselor.online && !counselor.available) {
      Alert.alert(
        t('appointment:counselorUnavailable'),
        `${counselor.name} ${t('appointment:notAvailableNow')}`
      );
      return;
    }

    setSelectedCounselorForRequest(counselor);
    setShowUserModal(true);
    fetchUserData();
  };

  const handleBookAppointment = (counselor) => {
    if (counselor.role === 'doctor') {
      setDoctorForBooking(counselor);
      return;
    }
    setSelectedCounselorForRequest(counselor);
    const nextSlot = new Date();
    const roundedMinutes = Math.ceil(nextSlot.getMinutes() / 15) * 15;
    nextSlot.setMinutes(roundedMinutes, 0, 0);
    nextSlot.setHours(nextSlot.getHours() + 1);
    setBookingDateTime(nextSlot);
    setShowTimePicker(false);
    setShowBookingModal(true);
  };

  const openProfile = (counselor) => setProfileForView(counselor);

  const closeProfileThen = (action) => {
    const counselor = profileForView;
    setProfileForView(null);
    setTimeout(() => {
      if (counselor) action(counselor);
    }, 280);
  };

  const bookingDateLabel = bookingDateTime.toLocaleDateString(displayLocale('en-US'), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const bookingTimeLabel = bookingDateTime.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  // Next 7 days as one-tap date chips; any later date goes through "More"
  // (the native calendar). Rebuilt each render so it never goes stale.
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const quickBookingDays = Array.from({ length: QUICK_BOOKING_DAYS }, (_, index) => {
    const day = new Date(todayStart);
    day.setDate(todayStart.getDate() + index);
    return day;
  });
  // Android opened the strip scrolled to its end, hiding the selected date —
  // bring the selected chip into view instead.
  const scrollDayStripToSelected = () => {
    const selectedIndex = quickBookingDays.findIndex((day) => isSameDay(day, bookingDateTime));
    const index = Math.max(0, selectedIndex);
    dayStripRef.current?.scrollTo({ x: Math.max(0, (index - 1) * DAY_CHIP_STRIDE), animated: false });
  };

  const handleDateChange = (event, selectedDate) => {
    if (event?.type === 'dismissed' || !selectedDate) {
      return;
    }

    setBookingDateTime((prev) => {
      const next = new Date(prev);
      next.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
      return next;
    });
  };

  const handleTimeChange = (event, selectedTime) => {
    if (Platform.OS === 'android') {
      setShowTimePicker(false);
    }

    if (event?.type === 'dismissed' || !selectedTime) {
      return;
    }

    setBookingDateTime((prev) => {
      const next = new Date(prev);
      next.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
      return next;
    });
  };

  // Send chat request
  const sendChatRequest = async () => {
    // Declared at function scope (not inside try) so the catch block below can
    // also read it — otherwise referencing it on error throws
    // "ReferenceError: Property 'counselorId' doesn't exist".
    const counselorId = selectedCounselorForRequest?.id;
    try {
      setIsLoading(true);

      const existingAcceptedChat = acceptedChatsByCounselorId[String(counselorId)];

      if (!counselorId) {
        Alert.alert(t('appointment:counselorNotSelected'), t('appointment:counselorNotSelectedMessage'));
        return;
      }

      if (existingAcceptedChat?.chatId) {
        setShowUserModal(false);
        openChatBox(selectedCounselorForRequest, existingAcceptedChat);
        return;
      }

      const authToken = await getAuthToken();

      if (paymentConfig.enabled) {
        const chatFee = Number(paymentConfig.fees?.chat || 100);
        const durationMinutes = Number(paymentConfig.durationMinutes || 30);
        const amount = Number((chatFee / Math.max(1, durationMinutes)).toFixed(2));
        const currentBalance = Number(walletBalance || 0);

        if (currentBalance < amount) {
          const shortfall = Number((amount - currentBalance).toFixed(2));
          Alert.alert(
            'Insufficient wallet balance',
            `Please add ₹${shortfall} to continue.`
          );
          return;
        }
      }

      const response = await axios.post(
        `${API_BASE_URL}/api/chat/start`,
        {
          counselorId: counselorId,
          sessionType: 'chat',
        },
        {
          headers: {
            Authorization: `Bearer ${authToken}`,
            "Content-Type": "application/json",
          },
        }
      );

      const chatId = response?.data?.chat?.chatId || response?.data?.chatId || null;
      const chatStatus = String(response?.data?.chat?.status || '').toLowerCase();
      if (typeof response?.data?.chat?.walletBalance === 'number') {
        setWalletBalance(response.data.chat.walletBalance);
      }

      if ((chatStatus === 'accepted' || chatStatus === 'active') && chatId) {
        const acceptedChat = { chatId: String(chatId), status: chatStatus };
        setAcceptedChatsByCounselorId((prev) => ({
          ...prev,
          [String(counselorId)]: acceptedChat,
        }));
        setShowUserModal(false);
        openChatBox(selectedCounselorForRequest, acceptedChat);
        return;
      }

      if (response.data.success) {
        // Reflect the new pending request right away so the card shows "Chat Now".
        const newChatId = response?.data?.chat?.chatId || response?.data?.chat?.id;
        if (newChatId) {
          setAcceptedChatsByCounselorId((prev) => ({
            ...prev,
            [String(counselorId)]: { chatId: String(newChatId), status: 'pending' },
          }));
        }
        Alert.alert(t('appointment:sessionRequestSent'), t('appointment:sessionRequestMessage'));
        setShowUserModal(false);
      }
    } catch (error) {
      console.error("Error:", error);

      const statusCode = error?.response?.status;
      const apiErrorMessage = error?.response?.data?.error || error?.response?.data?.message || 'Failed to send request';
      const existingChatId = error?.response?.data?.chatId || null;
      // The backend returns 400 with a `status` when a chat/request already
      // exists. Branch on that status instead of error-message text:
      //   accepted/active → open the existing chat
      //   pending         → request already sent, just wait (not an error)
      const apiStatus = String(error?.response?.data?.status || '').toLowerCase();

      if (statusCode === 400 && existingChatId && (apiStatus === 'accepted' || apiStatus === 'active')) {
        const acceptedChat = { chatId: String(existingChatId), status: apiStatus };
        setAcceptedChatsByCounselorId((prev) => ({
          ...prev,
          [String(counselorId)]: acceptedChat,
        }));
        setShowUserModal(false);
        if (selectedCounselorForRequest) {
          openChatBox(selectedCounselorForRequest, acceptedChat);
        }
        return;
      }

      if (statusCode === 400 && apiStatus === 'pending') {
        setShowUserModal(false);
        Alert.alert(
          t('appointment:sessionRequestSent'),
          'Your request was already sent. Please wait for the consultant to accept.'
        );
        return;
      }

      Alert.alert(t('common:error'), apiErrorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmBooking = async () => {
    if (!bookingDateTime || Number.isNaN(bookingDateTime.getTime())) {
      setBookingAlert({ title: t('appointment:invalidDate'), message: t('appointment:pleaseChooseValidDateTime') });
      return;
    }

    if (bookingDateTime.getTime() <= Date.now()) {
      setBookingAlert({ title: t('appointment:invalidTime'), message: t('appointment:pleaseChooseFutureDateTime') });
      return;
    }

    if (!bookingNotes.trim()) {
      setBookingAlert({ title: t('appointment:clinicalNotesRequired'), message: t('appointment:pleaseAddReasonForBooking') });
      return;
    }

    try {
      setIsLoading(true);

      const authToken = await getAuthToken();

      await axios.post(
        `${API_BASE_URL}/api/appointments`,
        {
          counselorId: selectedCounselorForRequest?.id,
          date: bookingDateTime.toISOString(),
          notes: bookingNotes.trim(),
        },
        {
          headers: {
            Authorization: `Bearer ${authToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      Alert.alert(
        t('appointment:bookedSuccessfully', 'Booked Successfully'),
        t('appointment:appointmentRequestSent', 'Appointment request sent. The consultant has been notified.'),
      );
      displayLocalAlertNotification({
        title: t('appointment:bookedSuccessfully', 'Booked Successfully'),
        body: t('appointment:appointmentRequestSent', 'Appointment request sent. The consultant has been notified.'),
      });
      setShowBookingModal(false);
      setBookingNotes('');
    } catch (error) {
      console.error('Error booking appointment:', error);
      setBookingAlert({ title: t('appointment:bookingFailed'), message: error?.response?.data?.message || t('appointment:failedToBook') });
    } finally {
      setIsLoading(false);
    }
  };

  const renderStarRating = (rating) => {
    const normalized = Math.max(0, Math.min(5, Number(rating) || 0));
    const fullStars = Math.floor(normalized);
    const hasHalfStar = normalized - fullStars >= 0.5;

    return (
      <View style={styles.starRow}>
        {[0, 1, 2, 3, 4].map((idx) => {
          if (idx < fullStars) {
            return <Ionicons key={`star-${idx}`} name="star" size={12} color="#f59e0b" />;
          }
          if (idx === fullStars && hasHalfStar) {
            return <Ionicons key={`star-${idx}`} name="star-half" size={12} color="#f59e0b" />;
          }
          return <Ionicons key={`star-${idx}`} name="star-outline" size={12} color="#cbd5e1" />;
        })}
      </View>
    );
  };

  const renderCounselorCard = (item) => {
    // Scheduling doesn't need a chat connection. The chat state only decides
    // the second button: Chat Now once accepted, Send Request before that.
    const existingChat = acceptedChatsByCounselorId[String(item.id)];
    const chatStatus = String(existingChat?.status || '').toLowerCase();
    const isAccepted = !!existingChat?.chatId && (chatStatus === 'accepted' || chatStatus === 'active');
    const isPending = !!existingChat?.chatId && chatStatus === 'pending';
    const online = !!item.available;

    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.cardAvatarWrap}>
            {item.avatarType === 'image' ? (
              <TouchableOpacity activeOpacity={0.8} onPress={() => openProfile(item)} accessibilityLabel={`View ${item.name} profile`}>
                <Image source={{ uri: toImageUri(item.avatar) }} style={styles.cardAvatar} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity activeOpacity={0.8} onPress={() => openProfile(item)} accessibilityLabel={`View ${item.name} profile`}>
                <LinearGradient
                  colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
                  style={styles.cardAvatarPlaceholder}
                >
                  <Text style={styles.cardAvatarText}>{item.avatar}</Text>
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.cardInfo}
            onPress={() => openProfile(item)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`View ${item.name} profile`}
          >
              <View style={styles.cardNameRow}>
                <Text style={[styles.cardName, { flexShrink: 1 }]} numberOfLines={1}>{t(item.name)}</Text>
                <View style={[styles.roleBadge, item.role === 'doctor' ? styles.roleBadgeDoctor : styles.roleBadgeConsultant]}>
                  <Text style={[styles.roleBadgeText, item.role === 'doctor' ? styles.roleBadgeTextDoctor : styles.roleBadgeTextConsultant]}>
                    {item.role === 'doctor' ? 'Doctor' : 'Consultant'}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardSpec} numberOfLines={1}>{item.specialization}</Text>
              <View style={styles.cardMetaRow}>
                <Ionicons name="briefcase-outline" size={12.5} color={PATIENT.textSecondary} />
                <Text style={styles.cardMetaText}>{item.experience}</Text>
                {/* Unrated counselors show no rating rather than 0.0. */}
                {Number(item.rating) > 0 && (
                  <>
                    <Ionicons name="star" size={12.5} color="#F5A623" style={{ marginLeft: 12 }} />
                    <Text style={styles.cardMetaText}>{Number(item.rating).toFixed(1)}</Text>
                  </>
                )}
              </View>
          </TouchableOpacity>

          <View style={styles.cardStatusActions}>
            <View style={[styles.statusPill, online ? styles.statusPillOn : styles.statusPillOff]}>
              <View style={[styles.statusPillDot, { backgroundColor: online ? PATIENT.online : '#9CA3AF' }]} />
              <Text style={[styles.statusPillText, { color: online ? PATIENT.primary : '#6B7280' }]}>
                {online ? t('counselor:available', 'AVAILABLE') : t('common:offline', 'OFFLINE')}
              </Text>
            </View>
            {/* "Notify me when online" is for consultants only: doctor cards
                are booking-only (no chat), so the bell is hidden there. */}
            {availabilityBellSupported && item.role !== 'doctor' && (
            <TouchableOpacity
              style={[styles.btnBellSm, availabilitySubscriptions[String(item.id)] && styles.btnBellSmActive]}
              onPress={() => toggleAvailabilityNotification(item)}
              disabled={!!availabilityUpdating[String(item.id)]}
              activeOpacity={0.8}
              accessibilityRole="switch"
              accessibilityState={{
                checked: !!availabilitySubscriptions[String(item.id)],
                disabled: !!availabilityUpdating[String(item.id)],
                busy: !!availabilityUpdating[String(item.id)],
              }}
              accessibilityLabel={`${item.name}: ${availabilitySubscriptions[String(item.id)]
                ? t('appointment:disableAvailabilityNotification', 'Turn off online notification')
                : t('appointment:enableAvailabilityNotification', 'Notify me when consultant is online')}`}
            >
              {availabilityUpdating[String(item.id)] ? (
                <ActivityIndicator size="small" color={availabilitySubscriptions[String(item.id)] ? '#ffffff' : PATIENT.primary} />
              ) : (
                <Ionicons
                  name={availabilitySubscriptions[String(item.id)] ? 'notifications' : 'notifications-outline'}
                  size={20}
                  color={availabilitySubscriptions[String(item.id)] ? '#ffffff' : PATIENT.primary}
                />
              )}
            </TouchableOpacity>
            )}
          </View>
        </View>

        {item.role === 'doctor' ? (
          // Doctors: chat is not allowed (same as web) — only clinic / slot booking.
          <View style={styles.cardActions}>
            <PatientGradientButton
              style={styles.btnPrimary}
              onPress={() => handleBookAppointment(item)}
              activeOpacity={0.85}
            >
              <Text style={styles.btnPrimaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                {t('appointment:bookAppointment', 'Book Appointment')}
              </Text>
            </PatientGradientButton>
          </View>
        ) : (
          // Consultants: Schedule Appointment is always offered - the backend
          // books straight away and the consultant confirms it. The second
          // button depends on the chat connection and needs them online.
          <>
            {isPending ? (
              <View style={styles.btnPendingRow}>
                <Ionicons name="time-outline" size={15} color="#B45309" />
                <Text style={styles.btnPendingText} numberOfLines={1}>
                  {t('appointment:requestPending', 'Request pending — waiting for consultant to accept')}
                </Text>
              </View>
            ) : !online ? (
              <View style={styles.cardOfflineRow}>
                <Text style={styles.nextAvailText} numberOfLines={1}>
                  {item.nextAvailable
                    ? `${t('appointment:nextAvailable', 'Next Available')} ${item.nextAvailable}`
                    : t('appointment:currentlyUnavailable', 'Currently unavailable')}
                </Text>
              </View>
            ) : null}
            <View style={styles.cardActions}>
              <PatientGradientButton
                style={styles.btnPrimary}
                onPress={() => handleBookAppointment(item)}
                activeOpacity={0.85}
              >
                <Text style={styles.btnPrimaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                  {t('appointment:scheduleAppointment', 'Schedule Appointment')}
                </Text>
              </PatientGradientButton>
              {online && !isPending && (
                <TouchableOpacity
                  style={styles.btnOutline}
                  onPress={() => handleChatNow(item)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.btnOutlineText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                    {isAccepted ? t('appointment:chatNow') : t('appointment:sendRequest', 'Send Request')}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </View>
    );
  };

  const renderCounselorRow = ({ item }) => renderCounselorCard(item);

  const renderNotification = ({ item }) => (
    <TouchableOpacity
      style={[styles.notificationItem, styles[item.type]]}
      onPress={() => {
        if (item.chatId && selectedCounselorForRequest) {
          navigation.navigate('ChatBox', {
            chatId: item.chatId,
            counselor: {
              id: selectedCounselorForRequest.id,
              name: selectedCounselorForRequest.name,
              specialization: selectedCounselorForRequest.specialization,
              online: selectedCounselorForRequest.available,
            },
          });
        }
      }}
    >
      <Text style={styles.notificationIcon}>
        {item.type === 'success' && '✅'}
        {item.type === 'error' && '❌'}
        {item.type === 'message' && '💬'}
      </Text>
      <View style={styles.notificationContent}>
        <Text style={styles.notificationTitle}>{t(item.title)}</Text>
        <Text style={styles.notificationMessage}>{item.message}</Text>
        <Text style={styles.notificationTime}>{item.timestamp}</Text>
      </View>
    </TouchableOpacity>
  );

  // Real distance from the user to each professional, attached once so the
  // search, the Nearby chip and the card badge all agree.
  const counselorsWithDistance = useMemo(
    () => counselors.map((counselor) => {
      const distanceKmValue = getDistanceToProfessional(userCoords, counselor);
      return {
        ...counselor,
        distanceKm: distanceKmValue,
        distanceLabel: formatDistance(distanceKmValue),
        isNearby: isNearby(distanceKmValue),
      };
    }),
    [counselors, userCoords],
  );

  const filteredCounselors = counselorsWithDistance.filter((counselor) => {
    const q = searchQuery.trim().toLowerCase();
    const locationQuery = searchLocation.trim().toLowerCase();

    const searchableText = [
      counselor.name,
      counselor.specialization,
      counselor.location,
      counselor.experience,
      Number(counselor.rating) > 0 ? `${counselor.rating} rating` : '',
      Number(counselor.rating) >= 4.5 ? 'top rated' : '',
      // Only an actually-close professional answers to "nearby" now.
      counselor.isNearby ? `nearby ${counselor.distanceLabel}` : '',
      counselor.available ? 'online available' : 'offline unavailable',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const matchesSearch = !q || searchableText.includes(q);
    const matchesLocation = !locationQuery
      || String(counselor.location || '').toLowerCase().includes(locationQuery);
    return matchesSearch && matchesLocation;
  });

  const uniqueLocations = useMemo(() => (
    [...new Set(counselors
      .map((counselor) => String(counselor.location || '').trim())
      .filter(Boolean))]
      .sort((a, b) => a.localeCompare(b))
  ), [counselors]);

  // Suggestions only for what is being typed: none for an empty field, and
  // none once the field holds a location picked from the list.
  const typedLocation = searchLocation.trim().toLowerCase();
  const matchingLocations = !typedLocation || uniqueLocations.some((location) => location.toLowerCase() === typedLocation)
    ? []
    : uniqueLocations.filter((location) => location.toLowerCase().includes(typedLocation));

  // Consultants on the left, Doctors on the right — status, specialty and
  // location remain independent search filters, just like the web directory.
  const isDoctor = (c) => c.role === 'doctor';
  const segmentMatches = {
    consultant: filteredCounselors.filter((c) => !isDoctor(c)),
    doctor: filteredCounselors.filter(isDoctor),
  };
  const segments = [
    { id: 'consultant', label: t('appointment:consultants', 'Consultants'), icon: 'chatbubbles-outline', count: segmentMatches.consultant.length },
    { id: 'doctor', label: t('appointment:doctors', 'Doctors'), icon: 'medkit-outline', count: segmentMatches.doctor.length },
  ];
  const otherSegment = activeFilter === 'doctor' ? 'consultant' : 'doctor';

  // A search with no hit on this side but some on the other switches over, so
  // a name typed (or passed in) is never hidden behind the wrong side.
  useEffect(() => {
    if (!searchQuery.trim() && !searchLocation.trim()) return;
    if (!segmentMatches[activeFilter]?.length && segmentMatches[otherSegment].length) setActiveFilter(otherSegment);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, searchLocation, segmentMatches.consultant.length, segmentMatches.doctor.length]);

  const clearFilters = () => {
    setSearchQuery('');
    setSearchLocation('');
    setShowLocationDropdown(false);
  };

  const chipFiltered = segmentMatches[activeFilter] || segmentMatches.consultant;

  const sortedCounselors = [...chipFiltered].sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    return (Number(b.rating) || 0) - (Number(a.rating) || 0);
  });

  // Top pick shown in "Recommended for you"; the rest fill the list below.
  const recommended = sortedCounselors[0] || null;
  const restCounselors = recommended ? sortedCounselors.slice(1) : sortedCounselors;

  // Render this via `ListHeaderComponent={renderListHeader()}` - passing the
  // function itself makes VirtualizedList treat it as a component *type*, and
  // this arrow is a new function every render, so the whole header (search
  // TextInput included) remounted on each keystroke and lost focus after one
  // character.
  const renderListHeader = () => (
    <>
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={18} color={PATIENT.textMuted} style={styles.searchIcon} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          // Follows the switch, and says what can be searched.
          placeholder={activeFilter === 'doctor'
            ? t('appointment:searchDoctorsPlaceholder', 'Search doctors')
            : t('appointment:searchConsultantsPlaceholder', 'Search consultants')}
          placeholderTextColor={PATIENT.textMuted}
          style={styles.searchInput}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} activeOpacity={0.7}>
            <Ionicons name="close-circle" size={16} color={PATIENT.textMuted} />
          </TouchableOpacity>
        )}
        <View style={styles.searchDivider} />
        <TouchableOpacity
          onPress={() => {
            setShowLocationSearch((visible) => !visible);
            setShowLocationDropdown(false);
          }}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Filter by location"
          style={[styles.locationToggleWrap, showLocationSearch && styles.locationToggleWrapActive]}
        >
          <LinearGradient
            colors={['#006B2C', '#01CE54']}
            start={GRADIENT_START}
            end={GRADIENT_END}
            style={styles.locationToggle}
          >
            <Ionicons name="location" size={15} color="#FFFFFF" />
            <Text style={styles.locationToggleText}>Nearby</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {showLocationSearch ? (
        <View style={styles.locationSearchSection}>
          <View style={[styles.locationSearchContainer, showLocationDropdown && styles.locationSearchContainerFocused]}>
            <Ionicons name="location-outline" size={18} color={PATIENT.primary} />
            <TextInput
              value={searchLocation}
              onChangeText={(value) => {
                setSearchLocation(value);
                setShowLocationDropdown(true);
              }}
              onFocus={() => setShowLocationDropdown(true)}
              onBlur={() => setShowLocationDropdown(false)}
              placeholder="Search location..."
              placeholderTextColor={PATIENT.textMuted}
              style={styles.locationSearchInput}
            />
            {searchLocation.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setSearchLocation('');
                  setShowLocationDropdown(true);
                }}
                activeOpacity={0.7}
                accessibilityLabel="Clear location"
              >
                <Ionicons name="close-circle" size={17} color={PATIENT.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {showLocationDropdown && matchingLocations.length > 0 ? (
            <ScrollView
              style={styles.locationDropdown}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {matchingLocations.map((location, index) => (
                <TouchableOpacity
                  key={location}
                  onPress={() => {
                    setSearchLocation(location);
                    setShowLocationDropdown(false);
                    Keyboard.dismiss();
                  }}
                  activeOpacity={0.75}
                  style={[styles.locationOption, index === matchingLocations.length - 1 && styles.locationOptionLast]}
                >
                  <Ionicons name="location" size={15} color={PATIENT.primary} />
                  <Text style={styles.locationOptionText} numberOfLines={2}>{location}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          {searchQuery.trim() || searchLocation.trim() ? (
            <View style={styles.filterStats}>
              <Text style={styles.filterStatsText}>
                Found {sortedCounselors.length} {activeFilter === 'doctor' ? 'doctors' : 'consultants'}
              </Text>
              <TouchableOpacity onPress={clearFilters} activeOpacity={0.75}>
                <Text style={styles.clearFiltersText}>Clear filters</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Two-way switch: Consultants (left) | Doctors (right). */}
      <View style={styles.segmentWrap} accessibilityRole="tablist">
        {segments.map((seg) => {
          const isActive = activeFilter === seg.id;
          return (
            <TouchableOpacity
              key={seg.id}
              style={styles.segmentItem}
              onPress={() => setActiveFilter(seg.id)}
              activeOpacity={0.85}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
            >
              <LinearGradient
                colors={isActive ? WALLET_GRADIENT : TRANSPARENT_GRADIENT}
                start={GRADIENT_START}
                end={GRADIENT_END}
                style={[styles.segment, isActive && styles.segmentActive]}
              >
                <Ionicons name={seg.icon} size={16} color={isActive ? '#FFFFFF' : PATIENT.textSecondary} />
                <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} numberOfLines={1}>
                  {seg.label}
                </Text>
                <View style={[styles.segmentCount, isActive && styles.segmentCountActive]}>
                  <Text style={[styles.segmentCountText, isActive && styles.segmentCountTextActive]}>{seg.count}</Text>
                </View>
              </LinearGradient>
            </TouchableOpacity>
          );
        })}
      </View>

      {notifications.length > 0 ? (
        <View style={styles.notificationsPanel}>
          <FlatList
            data={notifications.slice(0, 3)}
            renderItem={renderNotification}
            keyExtractor={(item) => item.id.toString()}
            horizontal
            showsHorizontalScrollIndicator={false}
          />
        </View>
      ) : null}

      {recommended ? (
        <>
          <Text style={styles.sectionTitle}>
            {t('appointment:recommendedForYou', 'Recommended for you')}
          </Text>
          {renderCounselorCard(recommended)}
        </>
      ) : null}

      {restCounselors.length > 0 ? (
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitleInline}>
            {activeFilter === 'doctor'
              ? t('appointment:availableDoctors', 'Available Doctors')
              : t('appointment:availableConsultants', 'Available Consultants')}
          </Text>
        </View>
      ) : null}
    </>
  );

  const showInitialSkeleton = refreshing && counselors.length === 0;

  if (showInitialSkeleton) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={PATIENT.backgroundTint} />
        <CounselorListSkeleton />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={PATIENT.backgroundTint} />

      {/* Counselors List */}
      <FlatList
        key="table-list"
        data={restCounselors}
        renderItem={renderCounselorRow}
        keyExtractor={(item) => item.id}
        numColumns={1}
        ListHeaderComponent={renderListHeader()}
        contentContainerStyle={[styles.listContainer, { paddingBottom: listBottomSpace }]}
        ListFooterComponent={<View style={{ height: listBottomSpace }} />}
        showsVerticalScrollIndicator={false}
        refreshing={refreshing}
        onRefresh={() => fetchCounselors()}
        // `data` is restCounselors, i.e. the matches *minus* the recommended
        // one, so it empties both when a filter matches nothing AND when it
        // matches exactly one (already shown above). Only the first case is
        // empty. And a spinner reading "Loading counselors..." used to show
        // whenever a filter returned nothing, which is why Online looked broken
        // instead of simply having no results.
        ListEmptyComponent={
          sortedCounselors.length > 0 ? null : counselors.length === 0 ? (
            <View style={styles.emptyContainer}>
              <ActivityIndicator size="large" color="#00652C" />
              <Text style={styles.emptyText}>Loading consultants...</Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name={activeFilter === 'doctor' ? 'medkit-outline' : 'chatbubbles-outline'} size={26} color={PATIENT.textMuted} />
              <Text style={styles.emptyText}>
                {searchQuery.trim() || searchLocation.trim()
                  ? `No ${activeFilter === 'doctor' ? 'doctors' : 'consultants'} match your search or location.`
                  : `No ${activeFilter === 'doctor' ? 'doctors' : 'consultants'} available right now.`}
              </Text>
              {searchQuery.trim() || searchLocation.trim() ? (
                <TouchableOpacity onPress={clearFilters} activeOpacity={0.8} style={styles.emptyResetBtn}>
                  <Text style={styles.emptyResetText}>Clear filters</Text>
                </TouchableOpacity>
              ) : segmentMatches[otherSegment].length > 0 ? (
                <TouchableOpacity onPress={() => setActiveFilter(otherSegment)} activeOpacity={0.8} style={styles.emptyResetBtn}>
                  <Text style={styles.emptyResetText}>
                    {otherSegment === 'doctor' ? 'View doctors' : 'View consultants'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )
        }
      />

      {/* User Info Modal */}
      <Modal
        visible={showUserModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowUserModal(false)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setShowUserModal(false)}
          />
          <View style={[styles.reqSheet, { maxHeight: screenHeight * 0.88, paddingBottom: Math.max(insets.bottom, 22) }]}>
            <View style={styles.sheetHandle} />

            <View style={styles.reqHeader}>
              <Text style={styles.reqTitle} numberOfLines={1}>
                {t('appointment:startChatWith', 'Start Chat with')} {selectedCounselorForRequest?.name}
              </Text>
              <TouchableOpacity
                onPress={() => setShowUserModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
              {/* Anonymous card — green gradient */}
              <LinearGradient
                colors={['#006B2C', '#01CE54']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.anonCard}
              >
                <Ionicons
                  name="lock-closed"
                  size={92}
                  color="rgba(255,255,255,0.10)"
                  style={styles.anonWatermark}
                />
                <View style={styles.anonTopRow}>
                  <Ionicons name="lock-closed" size={17} color="#ffffff" />
                  <Text style={styles.anonTitle}>
                    {t('appointment:chatting', "You're chatting anonymously")}
                  </Text>
                </View>

                <View style={styles.anonPill}>
                  <Ionicons name="person" size={14} color={PATIENT.primary} />
                  <Text style={styles.anonPillText} numberOfLines={1}>
                    {isLoading ? t('common:loading') : userAnonymous || t('common:loading')}
                  </Text>
                </View>

                <Text style={styles.anonNote}>
                  {t('appointment:anonNote', 'Your real identity remains hidden. Only your anonymous name is visible to the consultant.')}
                </Text>
              </LinearGradient>

              {/* Counselor preview card */}
              {selectedCounselorForRequest && (
                <View style={styles.reqCounselorCard}>
                  <View style={styles.reqAvatarWrap}>
                    {selectedCounselorForRequest.avatarType === 'image' ? (
                      <Image
                        source={{ uri: toImageUri(selectedCounselorForRequest.avatar) }}
                        style={styles.reqAvatarImg}
                      />
                    ) : (
                      <LinearGradient
                        colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
                        style={styles.reqAvatarFallback}
                      >
                        <Text style={styles.reqAvatarText}>
                          {selectedCounselorForRequest.avatar}
                        </Text>
                      </LinearGradient>
                    )}
                  </View>

                  <View style={styles.reqCounselorInfo}>
                    <View style={styles.reqNameRow}>
                      <Text style={styles.reqName} numberOfLines={1}>
                        {selectedCounselorForRequest.name}
                      </Text>
                    </View>
                    <Text style={styles.reqSpec} numberOfLines={1}>
                      {selectedCounselorForRequest.specialization}
                    </Text>
                    <View style={styles.reqMetaRow}>
                      <Ionicons name="briefcase-outline" size={12} color={PATIENT.textSecondary} />
                      <Text style={styles.reqMetaText}>{selectedCounselorForRequest.experience}</Text>
                      {Number(selectedCounselorForRequest.rating) > 0 && (
                        <>
                          <Ionicons name="star" size={12} color="#F5A623" style={{ marginLeft: 10 }} />
                          <Text style={styles.reqMetaText}>
                            {Number(selectedCounselorForRequest.rating).toFixed(1)}
                          </Text>
                        </>
                      )}
                    </View>
                  </View>

                  <View style={styles.reqStatusPill}>
                    <View
                      style={[
                        styles.reqStatusDot,
                        { backgroundColor: selectedCounselorForRequest.available ? PATIENT.online : '#9CA3AF' },
                      ]}
                    />
                    <Text
                      style={[
                        styles.reqStatusText,
                        { color: selectedCounselorForRequest.available ? PATIENT.primary : '#6B7280' },
                      ]}
                    >
                      {selectedCounselorForRequest.available
                        ? t('counselor:available', 'AVAILABLE')
                        : t('common:offline', 'OFFLINE')}
                    </Text>
                  </View>
                </View>
              )}

              {/* Info rows */}
              <View style={styles.reqInfoList}>
                <View style={styles.reqInfoRow}>
                  <Ionicons name="information-circle-outline" size={17} color="#94A3B8" />
                  <Text style={styles.reqInfoText}>
                    {selectedCounselorForRequest && acceptedChatsByCounselorId[String(selectedCounselorForRequest.id)]?.chatId
                      ? t('appointment:tapChatNowToContinue')
                      : t('appointment:youCanChatOnceAccepts')}
                  </Text>
                </View>
                <View style={styles.reqInfoRow}>
                  <Ionicons name="shield-checkmark-outline" size={17} color="#94A3B8" />
                  <Text style={styles.reqInfoText}>
                    {t('appointment:privacyNote', 'You are chatting anonymously. Your real identity is protected.')}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.reqSubmitBtn, isLoading && { opacity: 0.7 }]}
                onPress={sendChatRequest}
                disabled={isLoading}
                activeOpacity={0.88}
              >
                {isLoading ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.reqSubmitText}>
                    {selectedCounselorForRequest && acceptedChatsByCounselorId[String(selectedCounselorForRequest.id)]?.chatId
                      ? t('appointment:chatNow')
                      : t('appointment:sendRequest', 'Send Request')}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ConsultantProfileSheet
        visible={Boolean(profileForView)}
        consultant={profileForView}
        online={Boolean(profileForView?.available)}
        isDoctor={profileForView?.role === 'doctor'}
        scheduleLabel={profileForView?.role === 'doctor' ? 'Book Appointment' : 'Schedule Appointment'}
        canChat={Boolean(profileForView && (profileForView.available || acceptedChatsByCounselorId[String(profileForView.id)]?.chatId))}
        canSchedule
        onClose={() => setProfileForView(null)}
        onViewPhoto={(uri) => {
          setProfileForView(null);
          if (uri) setPhotoViewerUri(uri);
        }}
        onChatNow={profileForView?.role === 'doctor' ? undefined : () => closeProfileThen(handleChatNow)}
        onSchedule={() => closeProfileThen(handleBookAppointment)}
      />

      <DoctorBookingModal
        visible={Boolean(doctorForBooking)}
        doctorData={doctorForBooking}
        onClose={() => setDoctorForBooking(null)}
        onAddMoney={onOpenWallet}
      />

      <ZoomableImageViewer visible={!!photoViewerUri} uri={photoViewerUri} onClose={() => setPhotoViewerUri(null)} />

      <Modal
        visible={showBookingModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowBookingModal(false)}
      >
        <View
          ref={bookingOverlayRef}
          collapsable={false}
          style={[
            styles.modalOverlay,
            // keyboard open: the card fills the space left, so keep it clear of the status bar too
            bookingKeyboardPad > 0 && { paddingBottom: bookingKeyboardPad, paddingTop: insets.top + 8 },
          ]}
        >
          <View style={[styles.modalContent, styles.modalContentShrink, { width: Math.min(screenWidth * 0.92, 520), maxHeight: screenHeight * 0.82 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitleSmall}>Book Appointment with</Text>
                <Text style={styles.modalTitleName} numberOfLines={1}>
                  {selectedCounselorForRequest?.name}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowBookingModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <ScrollView ref={bookingScrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalInfo}>
                <Text style={styles.modalSectionTitle}>{t('appointment:appointmentDate', 'Appointment Date & Time')}</Text>
                <View style={styles.dateTimeBlock}>
                  <View style={styles.dateTimeLabelRow}>
                    <Ionicons name="calendar-outline" size={14} color={PATIENT.primary} />
                    <Text style={styles.dateTimeLabel}>{t('appointment:date', 'Date')}</Text>
                  </View>
                  <ScrollView
                    ref={dayStripRef}
                    horizontal
                    nestedScrollEnabled
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.dayStrip}
                    onContentSizeChange={scrollDayStripToSelected}
                  >
                    {quickBookingDays.map((day, index) => {
                      const active = isSameDay(day, bookingDateTime);
                      return (
                        <TouchableOpacity
                          key={day.toDateString()}
                          style={[styles.dayChip, active && styles.dayChipActive]}
                          onPress={() => handleDateChange({ type: 'set' }, day)}
                          activeOpacity={0.85}
                        >
                          <Text style={[styles.dayChipWeek, active && styles.dayChipTextActive]}>
                            {index === 0 ? 'Today' : WEEKDAY_SHORT[day.getDay()]}
                          </Text>
                          <Text translate={false} style={[styles.dayChipDate, active && styles.dayChipTextActive]}>
                            {day.getDate()}
                          </Text>
                          <Text style={[styles.dayChipMonth, active && styles.dayChipTextActive]}>
                            {MONTH_SHORT[day.getMonth()]}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <View style={[styles.dateTimeLabelRow, styles.timeLabelRow]}>
                    <Ionicons name="time-outline" size={14} color={PATIENT.primary} />
                    <Text style={styles.dateTimeLabel}>{t('appointment:time', 'Time')}</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.timeCard, showTimePicker && styles.timeCardActive]}
                    onPress={() => {
                      setShowTimePicker((prev) => !prev);
                    }}
                    activeOpacity={0.85}
                  >
                    <View style={styles.timeIcon}>
                      <Ionicons name="time-outline" size={18} color={PATIENT.primary} />
                    </View>
                    <Text style={styles.timeValue}>{bookingTimeLabel}</Text>
                    <Text style={styles.timeChange}>Change</Text>
                    <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                  </TouchableOpacity>

                  <View style={styles.bookingSummary}>
                    <Ionicons name="checkmark-circle" size={16} color={PATIENT.primary} />
                    <Text style={styles.bookingSummaryText}>
                      {bookingDateLabel} · {bookingTimeLabel}
                    </Text>
                  </View>
                </View>

                {showTimePicker && Platform.OS === 'ios' ? (
                  <View style={styles.pickerWrap}>
                    {showTimePicker ? (
                      <DateTimePicker
                        value={bookingDateTime}
                        mode="time"
                        display="spinner"
                        onChange={handleTimeChange}
                      />
                    ) : null}
                  </View>
                ) : null}

                {showTimePicker && Platform.OS === 'android' ? (
                  <DateTimePicker
                    value={bookingDateTime}
                    mode="time"
                    display="default"
                    onChange={handleTimeChange}
                  />
                ) : null}

                <Text style={[styles.modalSectionTitle, { marginTop: 14 }]}>{t('appointment:clinicalNotes')}</Text>
                <TextInput
                  style={styles.modalTextArea}
                  multiline
                  numberOfLines={4}
                  value={bookingNotes}
                  onChangeText={setBookingNotes}
                  placeholder={t('appointment:sessionReasonPlaceholder', 'Share what you want to discuss in this session...')}
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.privacyNote}>
                  Sent to the consultant for confirmation.
                </Text>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setShowBookingModal(false)}
                  disabled={isLoading}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>{t('common:cancel', 'Cancel')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalConfirmBtnWrap}
                  onPress={handleConfirmBooking}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  <LinearGradient
                    colors={WALLET_GRADIENT}
                    start={GRADIENT_START}
                    end={GRADIENT_END}
                    style={styles.modalConfirmBtn}
                  >
                    {isLoading ? (
                      <ActivityIndicator color="#ffffff" size="small" />
                    ) : (
                      <Text style={styles.modalConfirmText}>{t('common:confirm', 'Confirm')}</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
          {bookingAlert ? (
            <TouchableOpacity
              style={[styles.bookingAlert, { top: insets.top + 10 }]}
              onPress={() => setBookingAlert(null)}
              activeOpacity={0.9}
              accessibilityRole="alert"
            >
              <Ionicons name="alert-circle" size={22} color="#B45309" />
              <View style={styles.bookingAlertBody}>
                <Text style={styles.bookingAlertTitle} numberOfLines={2}>{bookingAlert.title}</Text>
                {bookingAlert.message ? (
                  <Text style={styles.bookingAlertMessage} numberOfLines={3}>{bookingAlert.message}</Text>
                ) : null}
              </View>
            </TouchableOpacity>
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = {
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: PATIENT.backgroundTint,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#edf0f3',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1e3a8a',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#334155',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 17,
  },
  statusInfoBox: {
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 6,
    backgroundColor: '#E6F6EC',
    borderColor: '#c7d2fe',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  statusInfoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#3730a3',
    marginBottom: 4,
  },
  statusInfoText: {
    fontSize: 12,
    color: '#00652C',
    marginBottom: 2,
  },
  searchContainer: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 0,
    backgroundColor: PATIENT.surface,
    borderWidth: 1,
    borderColor: PATIENT.border,
    borderRadius: 999,
    paddingHorizontal: 16,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    color: PATIENT.text,
    fontSize: 14.5,
  },
  searchActionButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchDivider: {
    width: 1,
    height: 24,
    marginLeft: 10,
    marginRight: 8,
    backgroundColor: '#E5EAF1',
  },
  locationToggleWrap: {
    height: 32,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#006B2C',
    shadowColor: '#006B2C',
    shadowOpacity: 0.18,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  locationToggleWrapActive: {
    shadowOpacity: 0.3,
    elevation: 4,
  },
  locationToggle: {
    height: 32,
    paddingHorizontal: 10,
    backgroundColor: '#006B2C',
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationToggleText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
    includeFontPadding: false,
  },
  locationSearchSection: {
    marginHorizontal: 16,
    marginTop: 8,
  },
  locationSearchContainer: {
    height: 46,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PATIENT.border,
    backgroundColor: PATIENT.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  locationSearchContainerFocused: {
    borderColor: PATIENT.primary,
  },
  locationSearchInput: {
    flex: 1,
    paddingVertical: 0,
    color: PATIENT.text,
    fontSize: 14,
  },
  locationDropdown: {
    maxHeight: 220,
    marginTop: 5,
    borderWidth: 1,
    borderColor: '#DFE7F0',
    borderRadius: 14,
    backgroundColor: PATIENT.surface,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  locationOption: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  locationOptionLast: {
    borderBottomWidth: 0,
  },
  locationOptionText: {
    flex: 1,
    color: PATIENT.text,
    fontSize: 13,
    lineHeight: 18,
  },
  filterStats: {
    marginTop: 8,
    paddingHorizontal: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  filterStatsText: {
    color: PATIENT.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  clearFiltersText: {
    color: PATIENT.primary,
    fontSize: 12,
    fontWeight: '700',
  },

  // ─── Consultants | Doctors switch ─────────────────────────────────────────
  segmentWrap: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 4,
    padding: 4,
    gap: 4,
    borderRadius: 16,
    backgroundColor: PATIENT.surface,
    borderWidth: 1,
    borderColor: PATIENT.chipBorder,
  },
  segmentItem: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  segment: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
  },
  segmentActive: {
    shadowColor: '#006B2C',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
    color: PATIENT.textSecondary,
    includeFontPadding: false,
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  segmentCount: {
    minWidth: 22,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEF2F6',
  },
  segmentCountActive: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  segmentCountText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: PATIENT.textSecondary,
  },
  segmentCountTextActive: {
    color: '#FFFFFF',
  },

  // ─── Figma chips / sections / cards ───────────────────────────────────────
  chipRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 16,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PATIENT.chipBorder,
    backgroundColor: PATIENT.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipWrap: {
    borderRadius: 999,
    overflow: 'hidden',
    // Without this the wrapper stretches to the row's cross-axis height.
    alignSelf: 'flex-start',
  },
  chipActive: {
    borderColor: '#006B2C',
  },
  // Weight stays fixed across states - bumping it on select widened the pill.
  chipText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
    color: PATIENT.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  chipTextActive: {
    color: '#ffffff',
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: PATIENT.text,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 10,
  },
  sectionTitleInline: {
    fontSize: 13.5,
    fontWeight: '700',
    color: PATIENT.text,
  },
  seeAll: {
    fontSize: 12.5,
    fontWeight: '600',
    color: PATIENT.primary,
  },
  card: {
    backgroundColor: PATIENT.surface,
    borderRadius: 18,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  cardAvatarWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    overflow: 'hidden',
  },
  cardAvatar: {
    width: '100%',
    height: '100%',
  },
  cardAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardAvatarText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
  },
  cardInfo: {
    flex: 1,
    paddingTop: 2,
  },
  cardNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cardName: {
    fontSize: 15,
    fontWeight: '700',
    color: PATIENT.text,
    flexShrink: 1,
  },
  roleBadge: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  roleBadgeDoctor: { backgroundColor: '#E5EDFF' },
  roleBadgeConsultant: { backgroundColor: '#E1F5EA' },
  roleBadgeText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3 },
  roleBadgeTextDoctor: { color: '#2F54EB' },
  roleBadgeTextConsultant: { color: '#0A8A43' },
  cardSpec: {
    fontSize: 12,
    color: PATIENT.textSecondary,
    marginTop: 2,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  cardMetaText: {
    fontSize: 12,
    color: PATIENT.textSecondary,
    fontWeight: '500',
  },
  // Distance pill, shown only when the professional is actually within range.
  nearbyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 12,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: PATIENT.backgroundTint,
    borderWidth: 1,
    borderColor: '#D6EEDC',
  },
  nearbyBadgeText: {
    fontSize: 10.5,
    color: PATIENT.primary,
    fontWeight: '700',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: 999,
  },
  cardStatusActions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  statusPillOn: {
    backgroundColor: '#E6F6EC',
  },
  statusPillOff: {
    backgroundColor: '#F1F2F4',
  },
  statusPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  // ─── Chat-request bottom sheet (Figma) ────────────────────────────────────
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15,23,42,0.45)',
  },
  reqSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 22,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    marginBottom: 14,
  },
  reqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 12,
  },
  reqTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },
  anonCard: {
    borderRadius: 18,
    padding: 18,
    overflow: 'hidden',
  },
  anonWatermark: {
    position: 'absolute',
    right: -8,
    top: 6,
  },
  anonTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  anonTitle: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '700',
  },
  anonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
    backgroundColor: '#ffffff',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 14,
    maxWidth: '80%',
  },
  anonPillText: {
    color: '#0f172a',
    fontSize: 13.5,
    fontWeight: '700',
  },
  anonNote: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 14,
  },
  reqCounselorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#F7FCF9',
    borderWidth: 1,
    borderColor: '#E4EFE8',
    borderRadius: 16,
    padding: 12,
    marginTop: 14,
  },
  reqAvatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
  },
  reqAvatarImg: { width: '100%', height: '100%' },
  reqAvatarFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reqAvatarText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  reqCounselorInfo: { flex: 1, paddingTop: 1 },
  reqNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  reqName: { fontSize: 14.5, fontWeight: '700', color: PATIENT.text, flexShrink: 1 },
  reqSpec: { fontSize: 11.5, color: PATIENT.textSecondary, marginTop: 2 },
  reqMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  reqMetaText: { fontSize: 11.5, color: PATIENT.textSecondary, fontWeight: '500' },
  reqStatusPill: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  reqStatusDot: { width: 6, height: 6, borderRadius: 3 },
  reqStatusText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3 },
  reqInfoList: { marginTop: 18, gap: 14 },
  reqInfoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  reqInfoText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: '#64748B' },
  reqSubmitBtn: {
    backgroundColor: PATIENT.primary,
    borderRadius: 12,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
  },
  reqSubmitText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },

  cardActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  // flex 1.6 vs 1 — "Schedule Appointment" is a long label and was cramped
  // against a same-width "Request" button. Padding + shrink keep it on one line
  // on small screens instead of wrapping.
  btnPrimary: {
    flex: 1.6,
    borderRadius: 10,
    height: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnPrimaryText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  btnOutline: {
    flex: 1,
    borderWidth: 1.4,
    borderColor: PATIENT.primary,
    borderRadius: 10,
    height: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PATIENT.surface,
  },
  btnOutlineSm: {
    borderWidth: 1.4,
    borderColor: PATIENT.primary,
    borderRadius: 10,
    height: 38,
    paddingHorizontal: 22,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PATIENT.surface,
  },
  // Full-width variant used before a request exists — "Send Request" is the
  // only action available, so it takes the whole row.
  btnPrimaryFull: {
    borderRadius: 10,
    height: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 14,
  },
  btnPendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 14,
  },
  btnPendingText: {
    flex: 1,
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
  },
  // Unavailable counselors can't receive new requests — shown inert rather than
  // hidden so the reason stays visible next to the availability text.
  btnDisabledSm: {
    borderWidth: 1.4,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    height: 38,
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
  },
  btnDisabledSmText: {
    color: '#9CA3AF',
    fontSize: 13,
    fontWeight: '700',
  },
  btnBellSm: {
    width: 44,
    height: 44,
    borderWidth: 1.4,
    borderColor: PATIENT.primary,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PATIENT.surface,
  },
  btnBellSmActive: {
    backgroundColor: PATIENT.gradientTo,
    borderColor: PATIENT.gradientTo,
  },
  btnOutlineText: {
    color: PATIENT.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  cardOfflineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 14,
  },
  nextAvailText: {
    flex: 1,
    fontSize: 11.5,
    color: PATIENT.textSecondary,
  },
  searchHelpText: {
    marginHorizontal: 14,
    marginTop: -4,
    marginBottom: 8,
    fontSize: 11,
    color: '#6b7280',
  },
  sortRow: {
    marginHorizontal: 12,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  sortLabel: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
    marginRight: 2,
  },
  sortChip: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#ffffff',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  sortChipContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sortChipActive: {
    backgroundColor: '#E6F6EC',
    borderColor: '#00652C',
  },
  sortChipText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  sortChipTextActive: {
    color: '#00652C',
  },
  listContainer: {
    paddingHorizontal: 0,
    paddingBottom: 24,
    flexGrow: 1,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
  },
  row: {
    justifyContent: 'space-between',
  },
  counselorRowTable: {
    width: '100%',
    minHeight: 96,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  rowLeftWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  rowAvatarWrap: {
    position: 'relative',
    marginRight: 10,
  },
  rowAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  rowAvatarPlaceholder: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowAvatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
  },
  rowInfoWrap: {
    flex: 1,
  },
  rowTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  rowName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginRight: 6,
  },
  rowMeta: {
    marginTop: 2,
    fontSize: 12,
    color: '#636b75',
  },
  rowBottomLine: {
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowExperience: {
    fontSize: 11,
    color: '#4b5563',
  },
  rowActionWrap: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 8,
    minWidth: 124,
  },
  statusContainerCompact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#f3f4f6',
  },
  acceptedBadgeInline: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#16a34a',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  counselorCard: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  counselorCardSingle: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  acceptedBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 5,
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#16a34a',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  acceptedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#166534',
  },
  unavailableCard: {},
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarContainer: {
    position: 'relative',
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '600',
    color: '#ffffff',
  },
  statusDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  online: {
    backgroundColor: '#10b981',
  },
  offline: {
    backgroundColor: '#9ca3af',
  },
  statusContainer: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#f0f0f0',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  onlineText: {
    color: '#10b981',
  },
  offlineText: {
    color: '#ef4444',
  },
  counselorName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1a1a',
    marginBottom: 4,
  },
  locationText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  specialization: {
    fontSize: 12,
    color: '#00652C',
    fontWeight: '500',
    marginBottom: 4,
  },
  experience: {
    fontSize: 12,
    color: '#666',
    marginBottom: 8,
  },
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  stars: {
    flexDirection: 'row',
    marginRight: 8,
  },
  star: {
    fontSize: 12,
    color: '#ddd',
  },
  starFilled: {
    color: '#FFD700',
  },
  ratingText: {
    fontSize: 12,
    color: '#666',
  },
  responseTime: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
  },
  chatButton: {
    minWidth: 96,
    borderRadius: 8,
    overflow: 'hidden',
  },
  chatButtonDisabled: {
    opacity: 0.7,
  },
  chatButtonGradient: {
    paddingVertical: 7,
    paddingHorizontal: 9,
    alignItems: 'center',
    borderRadius: 8,
  },
  chatButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  bookButton: {
    minWidth: 96,
    borderRadius: 8,
    overflow: 'hidden',
  },
  bookButtonGradient: {
    paddingVertical: 7,
    paddingHorizontal: 9,
    alignItems: 'center',
    borderRadius: 8,
  },
  bookButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  notificationsPanel: {
    marginHorizontal: 4,
    marginBottom: 12,
  },
  notificationItem: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    marginRight: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    width: 280,
  },
  notificationIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  notificationContent: {
    flex: 1,
  },
  notificationTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1a1a',
  },
  notificationMessage: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  notificationTime: {
    fontSize: 10,
    color: '#999',
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Lets the booking card give up height when the keyboard pads the overlay.
  modalContentShrink: {
    flexShrink: 1,
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    width: '92%',
    maxWidth: 520,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
  },
  modalTitleSmall: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748b',
    marginBottom: 3,
  },
  modalTitleName: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1a1a',
    flex: 1,
  },
  modalClose: {
    fontSize: 24,
    color: '#666',
  },
  userInfoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    margin: 16,
    borderRadius: 12,
  },
  userInfoIcon: {
    fontSize: 32,
    marginRight: 12,
  },
  userInfoDetails: {
    flex: 1,
  },
  userInfoLabel: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.8)',
    marginBottom: 4,
  },
  userInfoName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 4,
  },
  userInfoNote: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.7)',
  },
  counselorPreview: {
    margin: 16,
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewAvatar: {
    marginRight: 12,
  },
  previewAvatarImage: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },
  previewAvatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewAvatarText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
  },
  previewInfo: {
    flex: 1,
  },
  previewName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1a1a',
    marginBottom: 2,
  },
  previewSpecialization: {
    fontSize: 12,
    color: '#00652C',
  },
  paidSessionPreview: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  paidSessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 8,
  },
  paidSessionLabel: {
    color: '#1e3a8a',
    fontSize: 13,
    fontWeight: '600',
  },
  paidSessionValue: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'right',
  },
  paidSessionNote: {
    color: '#475569',
    fontSize: 12,
    lineHeight: 17,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#bfdbfe',
  },
  modalInfo: {
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  modalInfoText: {
    fontSize: 13,
    color: '#666',
    marginBottom: 8,
  },
  modalSectionTitle: {
    fontSize: 13,
    color: '#0f172a',
    fontWeight: '700',
    marginBottom: 10,
  },
  dateTimeBlock: {
    borderWidth: 1,
    borderColor: '#e6ebf1',
    borderRadius: 16,
    padding: 12,
    backgroundColor: '#f8fafc',
  },
  dateTimeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  timeLabelRow: {
    marginTop: 14,
  },
  dateTimeLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  dayStrip: {
    gap: 8,
    paddingRight: 4,
  },
  dayChip: {
    width: 56,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dayChipActive: {
    backgroundColor: PATIENT.primary,
    borderColor: PATIENT.primary,
  },
  dayChipWeek: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  dayChipDate: {
    fontSize: 18,
    lineHeight: 22,
    color: '#0f172a',
    fontWeight: '800',
  },
  dayChipMonth: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  dayChipTextActive: {
    color: '#ffffff',
  },
  timeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  timeCardActive: {
    borderColor: PATIENT.primary,
  },
  timeIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#e8f7ee',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeValue: {
    flex: 1,
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '800',
  },
  timeChange: {
    fontSize: 13,
    color: PATIENT.primary,
    fontWeight: '700',
  },
  bookingSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#e8f7ee',
  },
  bookingSummaryText: {
    flex: 1,
    fontSize: 12.5,
    color: '#14532d',
    fontWeight: '600',
  },
  pickerWrap: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#dbe4ee',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  modalTextArea: {
    borderWidth: 1,
    borderColor: '#e6ebf1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    minHeight: 100,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 20,
  },
  modalCancelBtn: {
    flex: 1,
    minHeight: 50,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e6ebf1',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  // Wrapper owns flex + clips the gradient to the rounded corners.
  modalConfirmBtnWrap: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    overflow: 'hidden',
  },
  modalConfirmBtn: {
    flex: 1,
    minHeight: 50,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookingAlert: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFBEB',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 14,
    zIndex: 50,
  },
  bookingAlertBody: {
    flex: 1,
  },
  bookingAlertTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#92400E',
  },
  bookingAlertMessage: {
    fontSize: 13,
    fontWeight: '500',
    color: '#78350F',
    marginTop: 2,
    lineHeight: 18,
  },
  modalConfirmText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  privacyNote: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '500',
    marginTop: 16,
  },
  submitButton: {
    margin: 16,
    borderRadius: 10,
    overflow: 'hidden',
  },
  submitButtonGradient: {
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 50,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
  },
  emptyResetBtn: {
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1.4,
    borderColor: '#C9EBD6',
    backgroundColor: '#F4FBF7',
  },
  emptyResetText: {
    color: '#0F5132',
    fontSize: 13,
    fontWeight: '700',
  },
};

export default CounselorRequestChat;
