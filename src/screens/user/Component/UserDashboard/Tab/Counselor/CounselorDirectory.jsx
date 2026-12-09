import { useMemo as useResponsiveStylesMemo } from 'react';
import { useWindowDimensions as useResponsiveWindowDimensions } from 'react-native';
// CounselorDirectoryScreen.js
import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  View,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  StatusBar,
  Modal,
  ScrollView,
    StyleSheet,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from "react-native";
import Ionicons from 'react-native-vector-icons/Ionicons';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import { useContentDimensions } from '../../../../../../components/common/ResponsiveLayout';
import useLanguageRender from "../../../../../../hooks/useLanguageRender";
import TranslatedMessageBubble from "../../../../../../components/TranslatedMessageBubble";
import AsyncStorage from "@react-native-async-storage/async-storage";
import socketService from "../../../../../../services/socketService";
import { createPollGate } from "../../../../../../utils/incomingCallPollGate";
import { readScreenCache, writeScreenCache } from "../../../../../../utils/screenCache";
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import DateOfBirthPicker from '../../../../../../components/common/DateOfBirthPicker';
import api, { API_BASE_URL } from "../../../../../../axiosConfig";
import StarRating from "../../../../../../components/StarRating";
import { useAutoTranslate } from "../../../../../../hooks/useAutoTranslate";
import LinearGradient from "react-native-linear-gradient";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DOCTOR, PATIENT } from '../../../../../../theme/palette';
import { getCachedLocationSummary } from '../../../../../../utils/locationHelper';
import {
  formatDistance,
  getDistanceToProfessional,
  getUserCoords,
  isNearby,
} from '../../../../../../utils/nearby';
import { nextSlotTime } from '../../../../../../utils/appointmentTime';
import { isPsychiatristSpecialization } from '../../../../../../components/common/PsychiatristDirectory';
import ConsultantProfileSheet from '../ChatBox/ConsultantProfileSheet';
import DoctorBookingModal from '../Appointment/DoctorBookingModal';
import ZoomableImageViewer from '../../../../../../components/common/ZoomableImageViewer';

// Same gradient and direction as the wallet balance card.
const WALLET_GRADIENT = ["#006B2C", "#01CE54"];
// Lets an inactive pill keep its own background behind an identically sized
// gradient layer, so selecting a chip cannot change its width.
const TRANSPARENT_GRADIENT = ["transparent", "transparent"];
const GRADIENT_START = { x: 0, y: 0.5 };
const GRADIENT_END = { x: 1, y: 0.5 };

/**
 * Filter pill. Active state is the wallet gradient rather than a flat fill.
 * Both states render the same tree with the same metrics - only the gradient
 * stops and text colour change - so selecting a chip never resizes the row.
 */
const FilterChip = ({ label, active, onPress }) => {
  const { styles } = useResponsiveScreenStyles();
  return (<TouchableOpacity onPress={onPress} activeOpacity={0.85} style={styles.filterChipWrap}>
    <LinearGradient
      colors={active ? WALLET_GRADIENT : TRANSPARENT_GRADIENT}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[styles.filterChip, active && styles.filterChipActive]}
    >
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
    </LinearGradient>
  </TouchableOpacity>);
};

const isDoctorRole = (person) =>
  isPsychiatristSpecialization(person?.specialization);

const RoleBadge = ({ isDoctor }) => {
  const { styles } = useResponsiveScreenStyles();
  return (<View style={[styles.roleBadge, isDoctor ? styles.roleBadgeDoctor : styles.roleBadgeConsultant]}>
    <Text style={[styles.roleBadgeText, isDoctor ? styles.roleBadgeTextDoctor : styles.roleBadgeTextConsultant]}>
      {isDoctor ? 'Doctor' : 'Consultant'}
    </Text>
  </View>);
};



const AVAIL_STATUS_META = {
  online:  { color: "#10B981", label: "Online" },
  busy:    { color: "#EF4444", label: "Busy" },
  away:    { color: "#F59E0B", label: "Away" },
  offline: { color: "#94A3B8", label: "Offline" },
};

// Utility Functions
const getInitials = (name = "Consultant") =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "CO";

const normalizeArray = (value) => {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
};

const isCompletedCounselorProfile = (counselor) => {
  const specializations = normalizeArray(counselor?.specialization);
  return (
    counselor?.profileCompleted === true &&
    specializations.length > 0 &&
    Number(counselor?.experience || 0) > 0 &&
    Boolean(counselor?.location) &&
    Boolean(counselor?.qualification || counselor?.education)
  );
};

const getProfilePhotoUrl = (counselor) => {
  if (!counselor) return null;
  
  if (counselor.profilePhoto) {
    if (typeof counselor.profilePhoto === "string") {
      if (counselor.profilePhoto.startsWith("http")) {
        return counselor.profilePhoto;
      }
      return `${API_BASE_URL}${counselor.profilePhoto}`;
    }
    if (counselor.profilePhoto.url) {
      if (counselor.profilePhoto.url.startsWith("http")) {
        return counselor.profilePhoto.url;
      }
      return `${API_BASE_URL}${counselor.profilePhoto.url}`;
    }
  }
  
  if (counselor.avatar) {
    if (counselor.avatar.startsWith("http")) {
      return counselor.avatar;
    }
    return `${API_BASE_URL}${counselor.avatar}`;
  }
  
  return null;
};

const CounselorDirectoryScreen = ({ navigation }) => {
  const { styles } = useResponsiveScreenStyles();
  const { width: contentWidth } = useContentDimensions();
  const columns = contentWidth >= 900 ? 2 : 1;
  const insets = useSafeAreaInsets();
  const { t } = useLanguageRender();
  const [searchTerm, setSearchTerm] = useState("");
  const [searchLocation, setSearchLocation] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  // The user's own coordinates, so "Nearby" is a real distance and not a guess
  // from the free-text location box above it.
  const [userCoords, setUserCoords] = useState(null);
  const [sortBy, setSortBy] = useState("online");
  const [counselorsData, setCounselorsData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [selectedCounselor, setSelectedCounselor] = useState(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [zoomImageUrl, setZoomImageUrl] = useState(null);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [showChatModal, setShowChatModal] = useState(false);
  const [showDoctorBookingModal, setShowDoctorBookingModal] = useState(false);
  // Offered booking time starts on a clean slot (:00/:15/:30/:45) about an
  // hour ahead, not "now" — that saved odd times like 14:33.
  const [bookingDate, setBookingDate] = useState(() => nextSlotTime(60));
  // 'date' → the app calendar (Month / Year dropdowns); 'time' → iOS time
  // spinner (Android opens the system time dialog directly).
  const [bookingPicker, setBookingPicker] = useState(null);
  const openBookingTime = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: bookingDate,
        mode: 'time',
        is24Hour: false,
        onChange: (event, selected) => {
          if (event?.type !== 'set' || !selected) return;
          setBookingDate((current) => {
            const next = new Date(current);
            next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
            return next;
          });
        },
      });
      return;
    }
    setBookingPicker('time');
  };
  const [bookingNotes, setBookingNotes] = useState("");
  const [bookingValidationError, setBookingValidationError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [userAnonymous, setUserAnonymous] = useState("");
  const [uniqueLocations, setUniqueLocations] = useState([]);
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  // Location suggestions close with the keyboard (Android back hides the
  // keyboard without blurring the field).
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => setShowLocationDropdown(false));
    return () => sub.remove();
  }, []);
  const [imageErrors, setImageErrors] = useState({});
  const socketRef = useRef(null);

  // Get user data
  useEffect(() => {
    const getUserData = async () => {
      try {
        const storedAnonymous = await AsyncStorage.getItem("userAnonymousName");
        if (storedAnonymous) {
          setUserAnonymous(storedAnonymous);
        } else {
          const userId = await AsyncStorage.getItem("userId");
          if (userId) {
            try {
              const response = await api.get(`/api/auth/getUser/${userId}`);
              if (response.data.success && response.data.user) {
                const anonymousName = response.data.user.anonymous || response.data.user.fullName || response.data.user.name || `Anonymous_${Math.floor(Math.random() * 10000)}`;
                setUserAnonymous(anonymousName);
                await AsyncStorage.setItem("userAnonymousName", anonymousName);
                return;
              }
            } catch (err) {
              console.error("Error fetching user:", err);
            }
          }
          const anonymousName = `Anonymous_${Math.floor(Math.random() * 10000)}`;
          setUserAnonymous(anonymousName);
          await AsyncStorage.setItem("userAnonymousName", anonymousName);
        }
      } catch (error) {
        console.error("Error getting user data:", error);
        const anonymousName = `Anonymous_${Math.floor(Math.random() * 10000)}`;
        setUserAnonymous(anonymousName);
      }
    };
    getUserData();
  }, []);

  // Fetch counselors using the api instance
  const fetchCounselors = useCallback(async (showLoader = true) => {
    try {
      if (showLoader) {
        setError("");
        setIsLoading(true);
      }

      // Same endpoint the web directory uses. It returns counsellors AND
      // doctors (role === 'doctor') with live socket presence.
      const response = await api.get("/api/auth/counsellors", {
        headers: { 'Cache-Control': 'no-cache' },
      });

      let counselors = [];
      if (response.data?.counselors) {
        counselors = response.data.counselors;
      } else if (response.data?.counsellors) {
        counselors = response.data.counsellors;
      } else if (Array.isArray(response.data)) {
        counselors = response.data;
      }
      
      console.log("Number of counselors fetched:", counselors.length);
      
      // Doctors are listed as the backend returns them (same as web); the
      // completed-profile rule only applies to counselors.
      const visibleCounselors = counselors.filter(
        (c) => isDoctorRole(c) || isCompletedCounselorProfile(c),
      );

      const formattedCounselors = visibleCounselors.map((c, index) => {
        const profilePhotoUrl = getProfilePhotoUrl(c);
        
        return {
          id: c._id || c.id || index.toString(),
          role: String(c.role || '').trim().toLowerCase(),
          isDoctor: isDoctorRole(c),
          name: c.fullName || c.name || "Consultant",
          specialization: Array.isArray(c.specialization) ? c.specialization.join(", ") : (c.specialization || "General"),
          experience: c.experience || 0,
          // Real aggregate rating from the backend (0 when not yet rated).
          rating: Number(c.rating ?? c.averageRating ?? 0),
          ratingCount: Number(c.ratingCount ?? c.totalRatings ?? c.reviewsCount ?? 0),
          online: Boolean(c.isOnline),
          active: Boolean(c.isActive),
          available: Boolean(c.isOnline) && Boolean(c.isActive),
          canSchedule: true,
          // Counselor's self-set availability. Only meaningful while online;
          // when socket-offline we show 'offline' regardless.
          availabilityStatus: Boolean(c.isOnline)
            ? (c.availabilityStatus || 'online')
            : 'offline',
          lastSeen: c.lastSeen || null,
          profilePhoto: profilePhotoUrl,
          avatarType: profilePhotoUrl ? "image" : "text",
          expertise: Array.isArray(c.specialization) ? c.specialization : (c.specialization ? [c.specialization] : []),
          responseTime: c.responseTime || "< 10 seconds",
          email: c.email,
          phone: c.phoneNumber,
          location: c.location || "Online",
          // Carried through so Nearby can measure an actual distance; the
          // directory payload keeps coordinates under locationData.current.
          locationData: c.locationData,
          languages: c.languages || [],
          aboutMe: c.aboutMe,
          qualification: c.qualification,
          totalSessions: c.totalSessions || 0,
          profileCompleted: c.profileCompleted === true,
        };
      });
      
      setCounselorsData(formattedCounselors);
      writeScreenCache('patient-consultants', formattedCounselors);

      const locations = [...new Set(
        formattedCounselors
          .map(c => c.location)
          .filter(l => l && l !== "Online" && l.trim())
      )];
      // Use server-provided fields only: isOnline for live presence, isActive for availability setting.
      // Chat requires both. Scheduling remains available for later even when a consultant is offline.
      setUniqueLocations(locations);
      if (!showLoader) setError("");

    } catch (err) {
      console.error("Failed to fetch counselors:", err);
      if (showLoader) {
        setError(err.response?.data?.message || "Unable to load consultants right now. Please check your connection.");
      }
    } finally {
      if (showLoader) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // The last saved list shows at once; the request then refreshes it quietly.
    let cancelled = false;
    readScreenCache('patient-consultants').then((cached) => {
      if (cancelled) return;
      const hasCopy = Array.isArray(cached) && cached.length > 0;
      if (hasCopy) {
        setCounselorsData(cached);
        setUniqueLocations([...new Set(
          cached.map((c) => c.location).filter((l) => l && l !== "Online" && l.trim())
        )]);
        setIsLoading(false);
      }
      fetchCounselors(!hasCopy);
    });

    // Changes arrive as socket events (counselor-directory-updated,
    // presence-update, reconnect — below); the 15s re-fetch is only the backup:
    // every tick while the socket is down, at most every 2 min while connected.
    const shouldPoll = createPollGate(120000, { primed: true });
    const timer = setInterval(() => { if (shouldPoll()) fetchCounselors(false); }, 15000);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchCounselors(false);
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appStateSub?.remove?.();
    };
  }, [fetchCounselors]);

  // Socket connection for real-time updates
  useEffect(() => {
    let socket = null;
    
    const setupSocket = async () => {
      const unsubscribers = [];
      try {
        const token = await AsyncStorage.getItem("accessToken") || await AsyncStorage.getItem("token");
        if (!token) {
          console.log("No token found, skipping socket connection");
          return;
        }

        const socket = await socketService.connect();
        socketRef.current = socket;

        unsubscribers.push(await socketService.on('connect', () => console.log('Socket connected successfully')));
        unsubscribers.push(await socketService.on('presence-update', ({ userId, isOnline, lastSeen }) => {
          console.log('[presence] event userId=', userId, 'isOnline=', isOnline);
          setCounselorsData((prev) => {
            const matched = prev.find((c) => String(c.id) === String(userId));
            if (!matched) {
              console.log('[presence] event for unknown counselor:', userId, 'have:', prev.map((c) => c.id));
            }
            return prev.map((counselor) => String(counselor.id) === String(userId)
              ? {
                  ...counselor,
                  online: isOnline,
                  available: Boolean(isOnline) && counselor.active !== false,
                  // Going offline forces 'offline'; coming online keeps the
                  // counselor's manual status if known, else defaults to online.
                  availabilityStatus: isOnline
                    ? (counselor.availabilityStatus && counselor.availabilityStatus !== 'offline'
                        ? counselor.availabilityStatus
                        : 'online')
                    : 'offline',
                  lastSeen,
                }
              : counselor);
          });
        }));

        // Backend emits this when the directory changes (same event the web uses).
        unsubscribers.push(await socketService.on('counselor-directory-updated', () => fetchCounselors(false)));
        unsubscribers.push(await socketService.on('connect', () => fetchCounselors(false)));

        unsubscribers.push(await socketService.on('connect_error', (err) => console.error('Socket connection error:', err?.message || err)));

        socketRef.current._unsubscribers = unsubscribers;
      } catch (error) {
        console.error('Error setting up socket:', error);
      }
    };

    setupSocket();

    return () => {
      try { const unsub = socketRef.current?._unsubscribers || []; unsub.forEach(fn => { try { fn(); } catch {} }); } catch (e) {}
      if (socketRef.current) socketRef.current = null;
    };
  }, [fetchCounselors]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchCounselors();
    setRefreshing(false);
  }, [fetchCounselors]);

  // Location the app already captured for this user (cached by locationHelper
  // after /api/location/update).
  useEffect(() => {
    let active = true;
    getCachedLocationSummary()
      .then((summary) => { if (active) setUserCoords(getUserCoords(summary)); })
      .catch(() => { /* Nearby just stays unavailable */ });
    return () => { active = false; };
  }, []);

  // Real distance per professional, attached once so the chip, the sort and the
  // card badge all read the same number.
  const counselorsWithDistance = useMemo(
    () => counselorsData.map((counselor) => {
      const km = getDistanceToProfessional(userCoords, counselor);
      return { ...counselor, distanceKm: km, distanceLabel: formatDistance(km), isNearby: isNearby(km) };
    }),
    [counselorsData, userCoords],
  );

  // Only offer Nearby when we know where the user is and someone is in range.
  const hasNearbyAvailable = Boolean(userCoords) && counselorsWithDistance.some((c) => c.isNearby);

  // If Nearby stops being available while it's selected its chip disappears,
  // which would leave an empty list and no chip to switch off. Fall back to All.
  useEffect(() => {
    if (selectedCategory === 'nearby' && !hasNearbyAvailable) setSelectedCategory('all');
  }, [selectedCategory, hasNearbyAvailable]);

  const statusFilterChips = useMemo(() => ([
    { id: 'all', label: t('common:all', 'All') },
    ...(hasNearbyAvailable ? [{ id: 'nearby', label: t('common:nearby', 'Nearby') }] : []),
    { id: 'online', label: t('common:online', 'Online') },
    { id: 'offline', label: t('common:offline', 'Offline') },
    { id: 'doctor', label: t('common:doctor', 'Doctor') },
    { id: 'consultant', label: t('common:consultant', 'Consultant') },
  ]), [t, hasNearbyAvailable]);

  const filteredAndSortedCounselors = useMemo(() => {
    let filtered = counselorsWithDistance.filter((counselor) => {
      const name = (counselor.name || "").toLowerCase();
      const specialization = (counselor.specialization || "").toLowerCase();
      const aboutMe = (counselor.aboutMe || "").toLowerCase();
      const location = (counselor.location || "").toLowerCase();
      const languages = (counselor.languages || []).join(" ").toLowerCase();
      const expertise = (counselor.expertise || []).join(" ").toLowerCase();
      const qualification = (counselor.qualification || "").toLowerCase();
      const status = counselor.online ? "online available" : "offline unavailable";
      
      const searchableText = `${name} ${specialization} ${aboutMe} ${location} ${languages} ${expertise} ${qualification} ${status}`;
      const matchesSearch = searchTerm === "" || searchableText.includes(searchTerm.toLowerCase());
      
      const matchesLocation = searchLocation === "" || location.includes(searchLocation.toLowerCase());
      
      const matchesCategory =
        selectedCategory === "all" ||
        (selectedCategory === "nearby" && counselor.isNearby) ||
        (selectedCategory === "online" && counselor.online) ||
        (selectedCategory === "offline" && !counselor.online) ||
        (selectedCategory === "doctor" && counselor.isDoctor) ||
        (selectedCategory === "consultant" && !counselor.isDoctor);

      return matchesSearch && matchesLocation && matchesCategory;
    });

    filtered.sort((a, b) => {
      // Under Nearby, closest first regardless of the chosen sort — that is
      // what the filter is for.
      if (selectedCategory === "nearby") {
        const byDistance = (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
        if (byDistance) return byDistance;
      }
      if (sortBy === "online") return Number(b.online) - Number(a.online);
      if (sortBy === "rating") return (b.rating || 0) - (a.rating || 0);
      if (sortBy === "experience") return (b.experience || 0) - (a.experience || 0);
      if (sortBy === "name") return (a.name || "").localeCompare(b.name || "");
      return 0;
    });

    return filtered;
  }, [counselorsWithDistance, searchTerm, searchLocation, selectedCategory, sortBy]);

  const handleImageError = (counselorId) => {
    setImageErrors(prev => ({ ...prev, [counselorId]: true }));
  };

  // Send chat request - Handle existing chat gracefully
  const handleSendChatRequest = async () => {
    if (!selectedCounselor) return;
    if (!selectedCounselor.profileCompleted) {
      Alert.alert("Consultant Unavailable", "This consultant profile is not complete yet.");
      setShowChatModal(false);
      resetChatForm();
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await AsyncStorage.getItem("accessToken") || await AsyncStorage.getItem("token");
      if (!token) {
        Alert.alert("Error", "Please login to start a chat");
        setIsSubmitting(false);
        return;
      }

      const response = await api.post("/api/chat/start", {
        counselorId: selectedCounselor.id,
      });

      console.log("Chat request response:", response.data);

      // Handle existing chat case
      if (response.data.error === "Chat already active. Please continue your conversation." || 
          response.data.status === "accepted" ||
          response.data.chatId) {
        
        const chatId = response.data.chatId;
        Alert.alert(
          "Chat Available",
          `You already have an active chat with ${selectedCounselor.name}. Would you like to continue?`,
          [
            { 
              text: "Cancel", 
              style: "cancel",
              onPress: () => {
                setShowChatModal(false);
                resetChatForm();
              }
            },
            { 
              text: "Continue Chat", 
              onPress: () => {
                setShowChatModal(false);
                resetChatForm();
                navigation.navigate("Chat", {
                  chatId: chatId,
                  counselorId: selectedCounselor.id,
                  counselor: selectedCounselor,
                  userAnonymous: userAnonymous,
                });
              }
            }
          ]
        );
      } 
      // Handle successful new chat request
      else if (response.data.success || response.data.message === "Chat request sent successfully") {
        Alert.alert(
          "Success",
          `Chat request sent to ${selectedCounselor.name}! You'll be notified when they accept.`,
          [{ 
            text: "OK", 
            onPress: () => {
              setShowChatModal(false);
              resetChatForm();
            }
          }]
        );
      } 
      else {
        Alert.alert("Error", response.data?.message || "Failed to send chat request");
      }
    } catch (error) {
      console.error("Chat request error:", error);
      console.error("Error response:", error.response?.data);
      
      // Handle error response from server
      if (error.response?.data?.error === "Chat already active. Please continue your conversation." ||
          error.response?.data?.status === "accepted" ||
          error.response?.data?.status === "active") {

        const chatId = error.response?.data?.chatId;
        Alert.alert(
          "Chat Available",
          `You already have an active chat with ${selectedCounselor.name}. Would you like to continue?`,
          [
            { 
              text: "Cancel", 
              style: "cancel",
              onPress: () => {
                setShowChatModal(false);
                resetChatForm();
              }
            },
            { 
              text: "Continue Chat", 
              onPress: () => {
                setShowChatModal(false);
                resetChatForm();
                navigation.navigate("Chat", {
                  chatId: chatId,
                  counselorId: selectedCounselor.id,
                  counselor: selectedCounselor,
                  userAnonymous: userAnonymous,
                });
              }
            }
          ]
        );
      } else if (error.response?.data?.reason === "counselor_unavailable") {
        // Counselor has marked themselves Busy or Offline.
        Alert.alert(
          "Consultant Unavailable",
          error.response.data.error ||
            "This consultant is not available right now. Please try again later."
        );
      } else if (error.response?.data?.status === "pending") {
        // Request already sent and waiting for the counselor to accept — not an error.
        Alert.alert(
          "Request Sent",
          `Your request to ${selectedCounselor.name} was already sent. Please wait for them to accept.`,
          [{ text: "OK", onPress: () => { setShowChatModal(false); resetChatForm(); } }]
        );
      } else {
        let errorMessage = "Failed to send chat request";
        if (error.response?.status === 401) {
          errorMessage = "Please login again to chat";
        } else if (error.response?.data?.message || error.response?.data?.error) {
          errorMessage = error.response.data.message || error.response.data.error;
        }
        Alert.alert("Error", errorMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Book appointment - Handle success properly
  const handleConfirmBooking = async () => {
    if (!selectedCounselor?.profileCompleted) {
      Alert.alert("Consultant Unavailable", "This consultant profile is not complete yet.");
      setShowBookingModal(false);
      resetBookingForm();
      return;
    }
    if (!bookingDate) {
      Alert.alert("Error", "Please select a date and time");
      return;
    }
    if (!bookingNotes.trim()) {
      Keyboard.dismiss();
      setBookingValidationError("Clinical notes are required before confirming the appointment.");
      return;
    }

    setBookingValidationError("");
    setIsSubmitting(true);
    try {
      const token = await AsyncStorage.getItem("accessToken") || await AsyncStorage.getItem("token");
      if (!token) {
        Alert.alert("Error", "Please login to book an appointment");
        setIsSubmitting(false);
        return;
      }

      const formattedDate = bookingDate.toISOString();
      
      const response = await api.post("/api/appointments", {
        counselorId: selectedCounselor.id,
        date: formattedDate,
        notes: bookingNotes,
      });

      console.log("Booking response:", response.data);

      // Check if appointment was created successfully
      if (response.data._id || response.data.success || response.data.message === "Appointment booked successfully") {
        Alert.alert(
          "Success",
          "Appointment booked successfully! The consultant has been notified.",
          [{ 
            text: "OK", 
            onPress: () => {
              setShowBookingModal(false);
              resetBookingForm();
            }
          }]
        );
      } else {
        Alert.alert("Error", response.data?.message || "Failed to book appointment");
      }
    } catch (error) {
      console.error("Booking error:", error);
      
      let errorMessage = "Failed to book appointment";
      if (error.response?.status === 401) {
        errorMessage = "Please login again to book";
      } else if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      }
      
      Alert.alert("Error", errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetBookingForm = () => {
    setBookingDate(nextSlotTime(60));
    setBookingNotes("");
    setBookingValidationError("");
    setSelectedCounselor(null);
  };

  const resetChatForm = () => {
    setSelectedCounselor(null);
  };

  const openCounselorProfile = (counselor) => {
    setSelectedCounselor(counselor);
    setShowProfileModal(true);
  };

  const closeProfileThen = (action) => {
    const counselor = selectedCounselor;
    setShowProfileModal(false);
    setTimeout(() => {
      if (!counselor) return;
      setSelectedCounselor(counselor);
      action(counselor);
    }, 320);
  };

  const openChatFromProfile = () => closeProfileThen(() => setShowChatModal(true));

  const openScheduleFromProfile = () => closeProfileThen((counselor) => {
    if (counselor.isDoctor) setShowDoctorBookingModal(true);
    else setShowBookingModal(true);
  });

  const openDoctorBooking = (counselor) => {
    setSelectedCounselor(counselor);
    setShowDoctorBookingModal(true);
  };

  const renderCounselorCard = ({ item: counselor }) => {
    const name = counselor.name || "Consultant";
    const location = counselor.location || "Online";
    const hasImageError = imageErrors[counselor.id];
    const profilePhotoUrl = !hasImageError ? counselor.profilePhoto : null;
    const statusMeta =
      AVAIL_STATUS_META[counselor.availabilityStatus] || AVAIL_STATUS_META.offline;
    const canChatNow = Boolean(counselor.available);
    const canSchedule = counselor.canSchedule !== false;

    return (
      <View style={styles.card}>
        <TouchableOpacity
          style={styles.cardHeader}
          onPress={() => openCounselorProfile(counselor)}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={`View ${name} profile`}
        >
          <View style={styles.avatarContainer}>
            {profilePhotoUrl ? (
              <Image 
                source={{ uri: profilePhotoUrl }} 
                style={styles.avatar}
                onError={() => handleImageError(counselor.id)}
              />
            ) : (
              <View style={styles.avatarInitials}>
                <Text style={styles.initialsText}>{getInitials(name)}</Text>
              </View>
            )}
            <View style={[styles.presenceDot, { backgroundColor: statusMeta.color }]} />
          </View>
          
          <View style={styles.counselorInfo}>
            <View style={styles.nameRow}>
              <Text style={styles.counselorName}>{name}</Text>
              <RoleBadge isDoctor={counselor.isDoctor} />
            </View>
            <Text style={styles.specialization} numberOfLines={1}>
              {counselor.specialization}
            </Text>
            {counselor.ratingCount > 0 && (
              <StarRating
                rating={counselor.rating}
                count={counselor.ratingCount}
                size={14}
                style={styles.ratingRow}
              />
            )}
            <View style={styles.locationRow}>
              {location !== "Online" && (
                <Text style={styles.locationText}>📍 {location}</Text>
              )}
              {counselor.isNearby && (
                <View style={styles.nearbyBadge}>
                  <Text style={styles.nearbyBadgeText}>{counselor.distanceLabel} away</Text>
                </View>
              )}
            </View>
          </View>

          <View style={[styles.statusPill, { backgroundColor: `${statusMeta.color}1A` }]}>
            <View style={[styles.statusPillDot, { backgroundColor: statusMeta.color }]} />
            <Text style={[styles.statusPillText, { color: statusMeta.color }]}>
              {statusMeta.label}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.tagsContainer}>
          {counselor.expertise && counselor.expertise.slice(0, 3).map((spec, idx) => (
            <View key={idx} style={styles.tag}>
              <Text style={styles.tagText}>{spec}</Text>
            </View>
          ))}
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statItem}>
            <TranslatedMessageBubble text={t('profile:rating')} style={styles.statLabel} />
            <Text style={styles.statValue}>
              {counselor.ratingCount > 0 ? `★ ${counselor.rating.toFixed(1)}` : t('profile:notSpecified')}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>{t('profile:experience')}</Text>
            <Text style={styles.statValue}>{counselor.experience || 0}y</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.languagesContainer}>
            {counselor.languages && counselor.languages.slice(0, 2).map((lang, idx) => (
              <Text key={idx} style={styles.language}>{lang}</Text>
            ))}
          </View>
          <View style={styles.actionButtons}>
            {counselor.isDoctor ? (
              <TouchableOpacity
                style={[styles.actionBtn, styles.bookBtn]}
                onPress={() => openDoctorBooking(counselor)}
              >
                <Text style={styles.actionBtnText}>📅 Book</Text>
              </TouchableOpacity>
            ) : (
              <>
            <TouchableOpacity
              style={[styles.actionBtn, styles.chatBtn, !canChatNow && styles.disabledBtn]}
              onPress={() => {
                setSelectedCounselor(counselor);
                setShowChatModal(true);
              }}
              disabled={!canChatNow}
            >
              <Text style={styles.actionBtnText}>
                {counselor.available ? "💬 " + t('appointment:chatNow') : "🔴 " + t('counselor:available')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, styles.bookBtn, !canSchedule && styles.disabledBtn]}
              onPress={() => {
                setSelectedCounselor(counselor);
                setShowBookingModal(true);
              }}
              disabled={!canSchedule}
            >
              <Text style={styles.actionBtnText}>Schedule</Text>
            </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </View>
    );
  };

  if (isLoading && !refreshing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={PATIENT.primary} />
        <Text style={styles.loadingText}>Loading consultants...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" />

      <FlatList
        key={`consultants-${columns}`}
        keyboardShouldPersistTaps="handled"
        numColumns={columns}
        data={filteredAndSortedCounselors}
        renderItem={(item) => <View style={{ flex: 1, maxWidth: `${100 / columns}%` }}>{renderCounselorCard(item)}</View>}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        ListHeaderComponent={
          <>
            {/* Search Section */}
            <View style={styles.searchSection}>
              <View style={styles.searchWrapper}>
                <Text style={styles.searchIcon}>🔍</Text>
                <TextInput
                  style={styles.searchInput}
                  placeholder={t('messages:searchCounselors')}
                  placeholderTextColor="#94A3B8"
                  value={searchTerm}
                  onChangeText={setSearchTerm}
                />
                {searchTerm.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchTerm("")}>
                    <Text style={styles.searchClear}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.locationWrapper}>
                <Text style={styles.locationIcon}>📍</Text>
                <TextInput
                  style={styles.locationInput}
                  placeholder="Search by location..."
                  placeholderTextColor="#94A3B8"
                  value={searchLocation}
                  onChangeText={(text) => {
                    setSearchLocation(text);
                    setShowLocationDropdown(true);
                  }}
                  onFocus={() => setShowLocationDropdown(true)}
                  onBlur={() => setShowLocationDropdown(false)}
                />
                {searchLocation.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchLocation("")}>
                    <Text style={styles.searchClear}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Location Dropdown */}
              {showLocationDropdown && uniqueLocations.length > 0 && searchLocation.length > 0 && (
                <View style={styles.locationDropdown}>
                  <ScrollView style={styles.dropdownScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                    {uniqueLocations
                      .filter(location => 
                        location.toLowerCase().includes(searchLocation.toLowerCase())
                      )
                      .map((location, index) => (
                        <TouchableOpacity
                          key={index}
                          style={styles.locationOption}
                          onPress={() => {
                            setSearchLocation(location);
                            setShowLocationDropdown(false);
                            Keyboard.dismiss();
                          }}
                        >
                          <Text>📍 {location}</Text>
                        </TouchableOpacity>
                      ))}
                  </ScrollView>
                </View>
              )}

              {/* Filter Stats */}
              {(searchTerm || searchLocation || selectedCategory !== "all") && (
                <View style={styles.filterStats}>
                  <Text style={styles.filterCount}>
                    Found {filteredAndSortedCounselors.length} consultant(s)
                  </Text>
                  <TouchableOpacity onPress={() => {
                    setSearchTerm("");
                    setSearchLocation("");
                    setSelectedCategory("all");
                  }}>
                    <Text style={styles.clearFilters}>Clear Filters</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Filter Chips */}
            <View style={styles.filtersContainer}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {statusFilterChips.map((chip) => (
                  <FilterChip
                    key={chip.id}
                    label={chip.label}
                    active={selectedCategory === chip.id}
                    onPress={() => setSelectedCategory(chip.id)}
                  />
                ))}
              </ScrollView>
            </View>

            {/* Sort Bar */}
            <View style={styles.sortBar}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {["online", "name", "rating", "experience"].map((sort) => (
                  <TouchableOpacity
                    key={sort}
                    style={[styles.sortBtn, sortBy === sort && styles.sortBtnActive]}
                    onPress={() => setSortBy(sort)}
                  >
                    <Text style={[styles.sortBtnText, sortBy === sort && styles.sortBtnTextActive]}>
                      {sort.charAt(0).toUpperCase() + sort.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {error && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity style={styles.retryButton} onPress={fetchCounselors}>
                  <Text style={styles.retryButtonText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {filteredAndSortedCounselors.length === 0 && !error && (
              <View style={styles.emptyState}>
                <Text style={styles.emptyIcon}>🔍</Text>
                <Text style={styles.emptyTitle}>No consultants found</Text>
                <Text style={styles.emptyText}>Try adjusting your search or filter</Text>
                <TouchableOpacity style={styles.resetButton} onPress={() => {
                  setSearchTerm("");
                  setSearchLocation("");
                  setSelectedCategory("all");
                }}>
                  <Text style={styles.resetButtonText}>Clear all filters</Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        }
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />

      <ConsultantProfileSheet
        visible={showProfileModal}
        consultant={selectedCounselor}
        online={Boolean(selectedCounselor?.online)}
        isDoctor={Boolean(selectedCounselor?.isDoctor)}
        scheduleLabel={selectedCounselor?.isDoctor ? 'Book Appointment' : 'Schedule Appointment'}
        canChat={Boolean(selectedCounselor?.available)}
        canSchedule={selectedCounselor?.canSchedule !== false}
        onClose={() => {
          setShowProfileModal(false);
          setSelectedCounselor(null);
        }}
        onViewPhoto={(uri) => {
          setShowProfileModal(false);
          if (uri) setZoomImageUrl(uri);
        }}
        onChatNow={selectedCounselor?.isDoctor ? undefined : openChatFromProfile}
        onSchedule={openScheduleFromProfile}
      />

      <ZoomableImageViewer
        visible={Boolean(zoomImageUrl)}
        uri={zoomImageUrl}
        onClose={() => setZoomImageUrl(null)}
      />

      <DoctorBookingModal
        visible={showDoctorBookingModal}
        doctorData={selectedCounselor ? {
          ...selectedCounselor,
          avatar: selectedCounselor.profilePhoto,
          fullName: selectedCounselor.name,
          specialty: selectedCounselor.specialization,
        } : null}
        onClose={() => {
          setShowDoctorBookingModal(false);
          setSelectedCounselor(null);
        }}
        onBooked={() => {
          setShowDoctorBookingModal(false);
          setSelectedCounselor(null);
          fetchCounselors(false);
        }}
      />

      {/* Booking Modal */}
      <Modal
        visible={showBookingModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setShowBookingModal(false);
          resetBookingForm();
        }}
      >
        <KeyboardAvoidingView behavior="height" style={styles.modalOverlay}>
          <View style={[styles.modalContent, styles.bookingModalContent]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Book Appointment with {selectedCounselor?.name}</Text>
              <TouchableOpacity onPress={() => {
                setShowBookingModal(false);
                resetBookingForm();
              }}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            {!!bookingValidationError && (
              <View style={styles.bookingValidationBanner} accessibilityRole="alert">
                <View style={styles.bookingValidationIcon}>
                  <Text style={styles.bookingValidationIconText}>!</Text>
                </View>
                <Text style={styles.bookingValidationText}>{bookingValidationError}</Text>
              </View>
            )}

            <ScrollView
              style={styles.bookingScroll}
              contentContainerStyle={styles.bookingScrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Select Date and Time</Text>
                <View style={styles.bookingPickRow}>
                  <TouchableOpacity style={styles.bookingPickBtn} onPress={() => setBookingPicker('date')} activeOpacity={0.85}>
                    <Text style={styles.bookingPickLabel}>Date</Text>
                    <Text translate={false} style={styles.bookingPickValue}>
                      {bookingDate.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.bookingPickBtn} onPress={openBookingTime} activeOpacity={0.85}>
                    <Text style={styles.bookingPickLabel}>Time</Text>
                    <Text translate={false} style={styles.bookingPickValue}>
                      {bookingDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </TouchableOpacity>
                </View>
                {bookingPicker === 'date' && (
                  <DateOfBirthPicker
                    value={bookingDate}
                    title="Appointment date"
                    accentColor={PATIENT.primary}
                    minimumDate={new Date()}
                    onChange={(event, selected) => {
                      if (event?.type !== 'set' || !selected) return;
                      setBookingDate((current) => {
                        const next = new Date(selected);
                        next.setHours(current.getHours(), current.getMinutes(), 0, 0);
                        return next;
                      });
                    }}
                    onClose={() => setBookingPicker(null)}
                  />
                )}
                {bookingPicker === 'time' && Platform.OS === 'ios' && (
                  <DateTimePicker
                    value={bookingDate}
                    mode="time"
                    display="spinner"
                    onChange={(_event, selected) => {
                      if (!selected) return;
                      setBookingDate((current) => {
                        const next = new Date(current);
                        next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
                        return next;
                      });
                    }}
                  />
                )}
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Clinical Notes / Reason (Required)</Text>
                <TextInput
                  style={styles.textArea}
                  placeholder="Share what you'd like to discuss..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={4}
                  value={bookingNotes}
                  onChangeText={(value) => {
                    setBookingNotes(value);
                    if (value.trim()) setBookingValidationError("");
                  }}
                />
              </View>

              <View style={styles.infoBox}>
                {selectedCounselor && !selectedCounselor.online && (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoIcon}>i</Text>
                    <Text style={styles.infoText}>This consultant is offline right now, but you can still schedule an appointment for confirmation.</Text>
                  </View>
                )}
                <View style={styles.infoRow}>
                  <Text style={styles.infoIcon}>⏳</Text>
                  <Text style={styles.infoText}>Appointment will be sent for confirmation</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoIcon}>✅</Text>
                  <Text style={styles.infoText}>Consultant will be notified instantly</Text>
                </View>
              </View>
            </ScrollView>

            <View style={[styles.bookingFooter, { paddingBottom: Math.max(insets.bottom, 20) }]}>
              <TouchableOpacity
                style={[styles.submitButton, styles.bookingSubmitButton, isSubmitting && styles.submitButtonDisabled]}
                onPress={handleConfirmBooking}
                disabled={isSubmitting}
              >
                <Text style={styles.submitButtonText}>
                  {isSubmitting ? "Booking..." : "Confirm Appointment"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Chat Request Modal */}
      <Modal
        visible={showChatModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setShowChatModal(false);
          resetChatForm();
        }}
      >
        <KeyboardAvoidingView behavior="height" style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Start Chat with {selectedCounselor?.name}</Text>
              <TouchableOpacity onPress={() => {
                setShowChatModal(false);
                resetChatForm();
              }}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.userInfoCard}>
                <Text style={styles.userInfoIcon}>🔒</Text>
                <View style={styles.userInfoDetails}>
                  <Text style={styles.userInfoLabel}>You are chatting anonymously as:</Text>
                  <Text style={styles.userInfoName}>{userAnonymous || "Anonymous"}</Text>
                  <Text style={styles.userInfoNote}>This anonymous name will be shown to the consultant</Text>
                </View>
              </View>

              {selectedCounselor && (
                <View style={styles.counselorPreview}>
                  <View style={styles.counselorPreviewHeader}>
                    <View style={styles.counselorPreviewAvatar}>
                      {selectedCounselor.profilePhoto && !imageErrors[selectedCounselor.id] ? (
                        <Image 
                          source={{ uri: selectedCounselor.profilePhoto }} 
                          style={styles.previewAvatarImage}
                          onError={() => handleImageError(selectedCounselor.id)}
                        />
                      ) : (
                        <View style={styles.previewAvatarText}>
                          <Text>{getInitials(selectedCounselor.name)}</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.counselorPreviewInfo}>
                      <View style={styles.nameRow}>
                        <Text style={styles.counselorPreviewName}>{t(selectedCounselor.name)}</Text>
                        <RoleBadge isDoctor={selectedCounselor.isDoctor} />
                      </View>
                      <Text style={styles.counselorPreviewSpecialization}>{selectedCounselor.specialization}</Text>
                      {selectedCounselor.ratingCount > 0 && (
                        <StarRating
                          rating={selectedCounselor.rating}
                          count={selectedCounselor.ratingCount}
                          size={14}
                          showValue={true}
                        />
                      )}
                      {selectedCounselor.location && selectedCounselor.location !== "Online" && (
                        <Text style={styles.counselorPreviewLocation}>📍 {selectedCounselor.location}</Text>
                      )}
                    </View>
                  </View>
                </View>
              )}

              <View style={styles.infoBox}>
                <View style={styles.infoRow}>
                  <Text style={styles.infoIcon}>⏳</Text>
                  <Text style={styles.infoText}>Sends a request to the consultant</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoIcon}>✅</Text>
                  <Text style={styles.infoText}>You'll be notified when they accept</Text>
                </View>
                <View style={[styles.infoRow, styles.privacyRow]}>
                  <Text style={styles.infoIcon}>🔒</Text>
                  <Text style={[styles.infoText, styles.privacyNote]}>You are chatting anonymously. Your real identity is protected.</Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.submitButton, isSubmitting && styles.submitButtonDisabled]}
                onPress={handleSendChatRequest}
                disabled={isSubmitting}
              >
                <Text style={styles.submitButtonText}>
                  {isSubmitting ? "Sending..." : "Send Request"}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const makeResponsiveScreenStyles = (width, height) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: "#64748B",
  },
  listContent: {
    paddingBottom: 20,
  },
  searchSection: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  searchWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 12,
  },
  locationWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    position: "relative",
  },
  searchIcon: {
    fontSize: 20,
    marginRight: 10,
    color: "#94A3B8",
  },
  locationIcon: {
    fontSize: 18,
    marginRight: 8,
    color: "#94A3B8",
  },
  searchInput: {
    flex: 1,
    height: 48,
    fontSize: 16,
    color: "#0F172A",
    paddingVertical: 8,
  },
  locationInput: {
    flex: 1,
    height: 48,
    fontSize: 16,
    color: "#0F172A",
    paddingVertical: 8,
  },
  searchClear: {
    fontSize: 18,
    color: "#94A3B8",
    fontWeight: "600",
    padding: 6,
  },
  locationDropdown: {
    position: "absolute",
    top: 110,
    left: 20,
    right: 20,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    maxHeight: 200,
    zIndex: 1000,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  dropdownScroll: {
    maxHeight: 200,
  },
  locationOption: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  filterStats: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  filterCount: {
    fontSize: 13,
    color: "#64748B",
  },
  clearFilters: {
    fontSize: 13,
    color: "#6366F1",
    fontWeight: "600",
  },
  filtersContainer: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#F1F5F9",
  },
  // Clips the gradient to the pill's rounded corners and owns the row spacing -
  // a margin on the inner chip would sit inside the clip as dead space.
  filterChipWrap: {
    borderRadius: 20,
    overflow: "hidden",
    marginRight: 8,
    alignSelf: "flex-start",
  },
  filterChipActive: {
    backgroundColor: "transparent",
  },
  // Weight stays fixed across states - bumping it on select widened the pill.
  filterChipText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#475569",
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  sortBar: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  sortBtn: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
    marginRight: 8,
  },
  sortBtnActive: {
    backgroundColor: "#6366F1",
  },
  sortBtnText: {
    fontSize: 13,
    color: "#475569",
  },
  sortBtnTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    marginHorizontal: 16,
    marginVertical: 8,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  avatarContainer: {
    position: "relative",
    marginRight: 12,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#E2E8F0",
  },
  avatarInitials: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#6366F1",
    justifyContent: "center",
    alignItems: "center",
  },
  initialsText: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  presenceDot: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  online: {
    backgroundColor: "#10B981",
  },
  offline: {
    backgroundColor: "#94A3B8",
  },
  counselorInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  counselorName: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#0F172A",
    marginBottom: 2,
  },
  roleBadge: {
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginBottom: 2,
  },
  roleBadgeDoctor: {
    backgroundColor: "#E5EDFF",
  },
  roleBadgeConsultant: {
    backgroundColor: "#E1F5EA",
  },
  roleBadgeText: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  roleBadgeTextDoctor: {
    color: DOCTOR.primary,
  },
  roleBadgeTextConsultant: {
    color: PATIENT.primary,
  },
  specialization: {
    fontSize: 13,
    color: "#64748B",
  },
  ratingRow: {
    marginTop: 4,
  },
  locationText: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  // Distance pill, only rendered when the professional is actually within range.
  nearbyBadge: {
    marginTop: 2,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: PATIENT.backgroundTint,
    borderWidth: 1,
    borderColor: "#D6EEDC",
  },
  nearbyBadgeText: {
    fontSize: 10.5,
    color: PATIENT.primary,
    fontWeight: "700",
  },
  availabilityBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
  },
  availabilityOnline: {
    backgroundColor: "#D1FAE5",
  },
  availabilityText: {
    fontSize: 11,
    fontWeight: "500",
    color: "#475569",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: "flex-start",
  },
  statusPillDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  tagsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 12,
    gap: 6,
  },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "#EEF2FF",
  },
  tagText: {
    fontSize: 11,
    color: "#6366F1",
  },
  statsGrid: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginBottom: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  statItem: {
    alignItems: "center",
  },
  statLabel: {
    fontSize: 11,
    color: "#94A3B8",
    marginBottom: 4,
  },
  statValue: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  languagesContainer: {
    flexDirection: "row",
    gap: 8,
    flexShrink: 1,
    flexWrap: "wrap",
  },
  language: {
    fontSize: 11,
    color: "#64748B",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  actionButtons: {
    flexDirection: "row",
    gap: 8,
    flexShrink: 0,
  },
  actionBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    minWidth: 86,
    alignItems: "center",
  },
  chatBtn: {
    backgroundColor: "#10B981",
  },
  bookBtn: {
    backgroundColor: "#6366F1",
  },
  disabledBtn: {
    backgroundColor: "#94A3B8",
    opacity: 0.6,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#0F172A",
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    marginBottom: 16,
  },
  resetButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: "#6366F1",
    borderRadius: 8,
  },
  resetButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  errorContainer: {
    padding: 20,
    alignItems: "center",
  },
  errorText: {
    color: "#EF4444",
    fontSize: 14,
    marginBottom: 12,
    textAlign: "center",
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: PATIENT.primary,
    borderRadius: 8,
  },
  retryButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  modalContent: {
    maxWidth: 720,
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    width: "100%",
    maxHeight: width > 480 ? height * 0.95 : height * 0.85,
    padding: 0,
    paddingBottom: 20,
  },
  bookingModalContent: {
    paddingBottom: 0,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    minHeight: 56,
  },
  modalTitle: {
    fontSize: width > 480 ? 20 : 16,
    fontWeight: "bold",
    color: "#0F172A",
    flex: 1,
    flexWrap: "wrap",
  },
  modalClose: {
    fontSize: 28,
    color: "#94A3B8",
    fontWeight: "500",
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    textAlign: "center",
    textAlignVertical: "center",
  },
  bookingValidationBanner: {
    zIndex: 2,
    elevation: 3,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: width > 480 ? 28 : 20,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    backgroundColor: "#FEF2F2",
  },
  bookingValidationIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    marginRight: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DC2626",
  },
  bookingValidationIconText: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  bookingValidationText: {
    flex: 1,
    color: "#B91C1C",
    fontSize: width > 480 ? 14 : 13,
    lineHeight: 19,
    fontWeight: "600",
  },
  bookingScroll: {
    flexShrink: 1,
  },
  bookingScrollContent: {
    paddingTop: width > 480 ? 24 : 20,
    paddingBottom: 4,
  },
  inputGroup: {
    marginBottom: width > 480 ? 24 : 20,
    paddingHorizontal: width > 480 ? 28 : 20,
  },
  inputLabel: {
    fontSize: width > 480 ? 15 : 13,
    fontWeight: "600",
    color: "#0F172A",
    marginBottom: 10,
  },
  bookingPickRow: { flexDirection: "row", gap: 10 },
  bookingPickBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
  },
  bookingPickLabel: { fontSize: 11.5, fontWeight: "600", color: "#64748B" },
  bookingPickValue: { fontSize: 15, fontWeight: "700", color: "#0F172A", marginTop: 3 },
  textArea: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: width > 480 ? 16 : 14,
    fontSize: 14,
    color: "#0F172A",
    minHeight: width > 480 ? 140 : 110,
    textAlignVertical: "top",
    backgroundColor: "#FFFFFF",
  },
  infoBox: {
    marginHorizontal: width > 480 ? 28 : 20,
    marginVertical: width > 480 ? 16 : 12,
    padding: width > 480 ? 20 : 16,
    backgroundColor: "#F0F4FF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E0E7FF",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  privacyRow: {
    marginBottom: 0,
  },
  infoIcon: {
    fontSize: width > 480 ? 18 : 16,
    marginRight: 12,
    marginTop: 2,
  },
  infoText: {
    fontSize: width > 480 ? 14 : 13,
    color: "#475569",
    flex: 1,
    lineHeight: 20,
  },
  privacyNote: {
    color: "#6366F1",
    fontWeight: "600",
  },
  submitButton: {
    backgroundColor: "#6366F1",
    paddingVertical: width > 480 ? 18 : 16,
    paddingHorizontal: width > 480 ? 28 : 20,
    borderRadius: 12,
    marginHorizontal: width > 480 ? 28 : 20,
    marginVertical: width > 480 ? 16 : 12,
    alignItems: "center",
    minHeight: width > 480 ? 56 : 52,
    justifyContent: "center",
  },
  bookingFooter: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    paddingTop: 12,
    paddingHorizontal: width > 480 ? 28 : 20,
  },
  bookingSubmitButton: {
    marginHorizontal: 0,
    marginVertical: 0,
  },
  submitButtonDisabled: {
    backgroundColor: "#94A3B8",
  },
  submitButtonText: {
    fontSize: width > 480 ? 18 : 16,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  userInfoCard: {
    flexDirection: "row",
    marginHorizontal: width > 480 ? 28 : 20,
    marginVertical: width > 480 ? 18 : 16,
    paddingHorizontal: width > 480 ? 20 : 16,
    paddingVertical: width > 480 ? 16 : 14,
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
  },
  userInfoIcon: {
    fontSize: width > 480 ? 36 : 32,
    marginRight: 14,
    minWidth: 40,
  },
  userInfoDetails: {
    flex: 1,
  },
  userInfoLabel: {
    fontSize: width > 480 ? 13 : 12,
    color: "#64748B",
    marginBottom: 6,
  },
  userInfoName: {
    fontSize: width > 480 ? 18 : 16,
    fontWeight: "bold",
    color: "#6366F1",
    marginBottom: 4,
  },
  userInfoNote: {
    fontSize: width > 480 ? 12 : 11,
    color: "#94A3B8",
    fontStyle: "italic",
  },
  counselorPreview: {
    marginHorizontal: width > 480 ? 28 : 20,
    marginVertical: width > 480 ? 16 : 12,
    paddingHorizontal: width > 480 ? 20 : 16,
    paddingVertical: width > 480 ? 16 : 14,
    backgroundColor: "#EEF2FF",
    borderRadius: 12,
  },
  counselorPreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  counselorPreviewAvatar: {
    marginRight: 14,
  },
  previewAvatarImage: {
    width: width > 480 ? 56 : 50,
    height: width > 480 ? 56 : 50,
    borderRadius: width > 480 ? 28 : 25,
  },
  previewAvatarText: {
    width: width > 480 ? 56 : 50,
    height: width > 480 ? 56 : 50,
    borderRadius: width > 480 ? 28 : 25,
    backgroundColor: "#6366F1",
    justifyContent: "center",
    alignItems: "center",
    fontSize: width > 480 ? 18 : 16,
  },
  counselorPreviewInfo: {
    flex: 1,
  },
  counselorPreviewName: {
    fontSize: width > 480 ? 18 : 16,
    fontWeight: "bold",
    color: "#0F172A",
    marginBottom: 4,
  },
  counselorPreviewSpecialization: {
    fontSize: width > 480 ? 14 : 13,
    color: "#6366F1",
    marginBottom: 4,
  },
  counselorPreviewLocation: {
    fontSize: width > 480 ? 13 : 12,
    color: "#64748B",
  },
});

// Export for Android only - single default export
export default CounselorDirectoryScreen;

function useResponsiveScreenStyles() {
  const { width, height } = useResponsiveWindowDimensions();
  const styles = useResponsiveStylesMemo(() => makeResponsiveScreenStyles(width, height), [width, height]);
  return { width, height, styles };
}
