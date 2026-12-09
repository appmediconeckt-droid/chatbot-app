import React, { useState, useEffect, useRef, useCallback } from "react";
import { ResponsiveContent, useContentDimensions } from '../../../../../components/common/ResponsiveLayout';
import { resetToLoginScreen } from '../../../../../navigationRef';
import { useTranslation } from 'react-i18next';
import useLanguageRender from '../../../../../hooks/useLanguageRender';
import {
  View,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  TouchableWithoutFeedback,
  Keyboard,
  LayoutAnimation,
  Platform,
  StyleSheet,
  useWindowDimensions,
  Dimensions,
  Animated,
  Easing,
  StatusBar,
  Pressable,
  BackHandler,
} from "react-native";
import TextInput from '../../../../../components/TranslatedTextInput';
import Text from '../../../../../components/TranslatedText';
import ZoomableImageViewer from '../../../../../components/common/ZoomableImageViewer';
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useNavigation, useIsFocused, useRoute } from "@react-navigation/native";
import axios from "axios";
import axiosInstance, { API_BASE_URL } from "../../../../../axiosConfig";
import DateTimePicker from '@react-native-community/datetimepicker';
import DateOfBirthPicker from '../../../../../components/common/DateOfBirthPicker';
import socketService from "../../../../../services/socketService";
import { createIncomingCallPollGate, createPollGate } from "../../../../../utils/incomingCallPollGate";
import { readScreenCache, writeScreenCache } from "../../../../../utils/screenCache";
import usePullToRefresh from "../../../../../hooks/usePullToRefresh";
import { loadLocalWalkins, mergeLocalWalkins, onWalkinBooked, repairLocalWalkins } from "../../../../../utils/localWalkinAppointments";
import Icon from "react-native-vector-icons/FontAwesome5";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import Ionicons from "react-native-vector-icons/Ionicons";
import LinearGradient from 'react-native-linear-gradient';
import { BlurView } from "@react-native-community/blur";
import safeVibrate from "../../../../../utils/safeVibrate";
import { getKeyboardCoverage, MIN_REAL_KEYBOARD_DP } from "../../../../../utils/keyboardCoverage";
import { addNativeKeyboardListener, getNativeKeyboardTop, isSettledKeyboard } from "../../../../../utils/nativeKeyboard";
import {
  INCOMING_RING_TIMEOUT_MS,
  forceStopRingtone,
  startIncomingRingtone,
} from "../../../../../hooks/useRingtone";
import { isGlobalCallUiActive } from "../../../../../services/callNotificationBridge";
import { displayMissedCallNotification, stopPushForSignedOutDevice } from "../../../../../services/notificationService";
import { DeviceEventEmitter } from 'react-native';
import {
  LOCAL_NOTIFICATION_EVENT,
  getLocalNotifications,
  isLocalNotificationId,
  markLocalNotificationRead,
  mergeWithLocalNotifications,
} from "../../../../../services/localNotifications";
import { useToast } from "../../../../../components/common/ToastProvider";
import { formatWaitMinutes } from '../../../../../utils/waitTime';
import ChatInterface from "../Tab/chatbot/ChatInterface";
import CounselorTable from "../Tab/Appointment/BookAppointment";
import { ProviderFollowUpsCard } from "../Tab/Appointment/MyFollowUps";
import { fetchMyFollowUps, followUpTab } from '../../../../../services/followUps';
import WalletDashboard from "../Tab/Wallet/WalletDashboard";
import CallHistory from "../Tab/Callls/CallHistory";
import PatientProfile from "../../PatientProfile/PatientProfile";
import AvatarPicker from "../../PatientProfile/AvatarPicker";
import RatingPrompt from '../../../../../components/RatingPrompt';
import RatingModal from '../../../../../components/RatingModal';
import UpdateReminderModal from '../../../../../components/UpdateReminderModal';
import { loadUserLanguage } from '../../../../../i18n';
import AutoTranslatedText from '../../../../../components/AutoTranslatedText';
import { translationService } from '../../../../../i18n/translationService';
import PATIENT from '../../../../../theme/palette';
import LanguageSelector from '../../../../../components/common/LanguageSelector';
import RealVideoCallModal from "../Tab/CallModal/VideoCallModal";
import RealVoiceCallModal from "../Tab/CallModal/VoiceCallModal";
import HelpSupport from "../Tab/HelpSupport/HelpSupport";
import PrivacyPolicy from "../Tab/PrivacyPolicy/PrivacyPolicy";
import NotificationScreen from "../Tab/Notifications/NotificationScreen";
import NotificationPreviewCard from '../../../../../components/common/NotificationPreviewCard';
import { isOrdinaryChatMessageNotification } from '../../../../../utils/bellNotifications';
import QrScannerScreen from "../Tab/QrScanner/QrScannerScreen";
import WalkInBookingScreen from "../Tab/QrScanner/WalkInBookingScreen";
import { parseWalkInQr } from "../Tab/QrScanner/walkInQr";
import UserAccountSettings from "../Tab/UserAccountSettings";
import PrescriptionScreen from "../Tab/Prescription/PrescriptionScreen";
import TokenStatusScreen from "../Tab/Token/TokenStatusScreen";
import AppointmentVitalsSheet from "../../../../../components/AppointmentVitalsSheet";
import { hasAppointmentVitals } from "../../../../../utils/appointmentVitals";
import { toImageUri } from "../../../../../utils/imageUri";
import { clearAccountLocalData, clearAllExceptDevicePreferences } from "../../../../../utils/authSession";
import { isProfessionalAccountDeleted } from "../../../../../utils/deletedAccount";
import AiMicButton from "../../../../../components/AiMicButton";
import HumaeliAiButton, { HumaeliAiAvatar } from "./HumaeliAiButton";
import { useSpeechToText } from "../../../../../hooks/useSpeechToText";
import useLiveRefresh from '../../../../../hooks/useLiveRefresh';
import {
  getCallInitiationErrorMessage,
  getNotificationOnlyCallMessage,
  getPendingCallResponseData,
  isNotificationOnlyCallResponse,
} from "../../../../../utils/callRequestStatus";
import displayLocale from '../../../../../utils/displayLocale';

// Time for a Modal to finish dismissing. RN can only transition one Modal at a
// time, so opening the next one any sooner gets silently dropped.
// When the signed-in account was created (ms), or 0 when unknown.
const readAccountCreatedMs = async () => {
  try {
    const user = JSON.parse((await AsyncStorage.getItem('userData')) || '{}') || {};
    const value = user.createdAt || user.created_at || user.user?.createdAt || user.user?.created_at;
    return Date.parse(value) || 0;
  } catch {
    return 0;
  }
};

// A booking made before this account existed belongs to an earlier account
// with the same email / phone (e.g. one that was deleted). Unknown dates keep the row.
const bookedBeforeAccount = (apt, accountCreatedMs) => {
  if (!accountCreatedMs) return false;
  const bookedMs = Date.parse(apt?.createdAt || apt?.created_at || '');
  return Boolean(bookedMs) && bookedMs < accountCreatedMs;
};

const MODAL_DISMISS_MS = 320;
const TERMINAL_CALL_STATUSES = new Set([
  'ended',
  'rejected',
  'missed',
  'completed',
  'cancelled',
  'canceled',
  'expired',
  'timeout',
  'timed_out',
  'no_answer',
]);

const getCallStatus = (payload) => String(
  payload?.call?.status ||
  payload?.status ||
  payload?.data?.status ||
  ''
).trim().toLowerCase();

const getStreamRoomId = (...sources) => {
  for (const source of sources) {
    const roomId =
      source?.streamCallId ||
      source?.stream_call_id ||
      source?.streamId ||
      source?.roomId ||
      source?.room_id ||
      source?.channelId ||
      source?.call?.streamCallId ||
      source?.call?.roomId ||
      source?.data?.streamCallId ||
      source?.data?.roomId ||
      source?.callData?.streamCallId ||
      source?.callData?.roomId;
    if (roomId) return roomId;
  }
  return '';
};

// The AI surface uses the same green pair as the wallet card, so the assistant
// reads as part of the patient-side brand.
const AI_GRADIENT = ['#006B2C', '#01CE54'];

// The assistant's name. Product name stays 'Humaelio' and the descriptor keeps
// the popup clearly text-chat focused.
const AI_NAME = 'Humaelio';
const AI_CHAT_TITLE_SUFFIX = 'AI Assistant';

const AI_WELCOME_MESSAGE = "Hello, I'm Humaelio AI. How are you feeling today?";
const AI_OPENING_EVENT = "__humaelio_ai_opening__";
// The text of an AI-chat reply that carries no answer: the server's own
// explanation (e.g. the free-message limit), wherever it put it.
const aiServerMessage = (body) => {
  const inner = body?.data && typeof body.data === 'object' ? body.data : {};
  return [
    inner.aiResponse, inner.response, inner.reply, inner.message, inner.error,
    body?.aiResponse, body?.message, body?.error, body?.msg,
  ].find((value) => typeof value === 'string' && value.trim()) || '';
};
const INCOMING_CALL_POLL_TABS = new Set(["Chat", "Counselor", "Appointment"]);

const getUserRecord = (source) => (
  source?.user ||
  source?.data?.user ||
  source?.profile ||
  source?.data?.profile ||
  source ||
  {}
);

const normalizeUserSidebarData = (source = {}) => {
  const user = getUserRecord(source);
  const composedName = [
    user.firstName || user.first_name,
    user.lastName || user.last_name,
  ].filter(Boolean).join(' ').trim();
  const email = user.email || user.emailAddress || '';
  return {
    name:
      user.fullName ||
      user.full_name ||
      user.name ||
      user.displayName ||
      user.username ||
      user.userName ||
      composedName ||
      (email ? email.split('@')[0] : ''),
    email,
    phone: user.phoneNumber || user.phone || user.mobile || '',
    // Accept uploaded Cloudinary photos as well as generated avatars. The old
    // generated-only filter made a valid profile photo disappear in the drawer.
    profilePhoto:
      toImageUri(user.profilePhoto) ||
      toImageUri(user.profilePic) ||
      toImageUri(user.profileImage) ||
      toImageUri(user.profile_image) ||
      toImageUri(user.avatar) ||
      toImageUri(user.photo) ||
      toImageUri(user.image) ||
      toImageUri(user.imageUrl) ||
      '',
  };
};

// Improved ChatPopup Component
const ChatPopup = ({
  messages,
  newMessage,
  setNewMessage,
  sendMessage,
  isLoading,
  onClose,
  onReset,
  showResetConfirm,
  onCancelReset,
  onConfirmReset,
  onCounselorPress,
  selectedLang,
  userPhoto,
}) => {
  const { t } = useLanguageRender();
  const { i18n } = useTranslation();
  const { width, height } = useWindowDimensions();
  const [speakingId, setSpeakingId] = useState(null);
  const [aiInputPlaceholder, setAiInputPlaceholder] = useState('Type your question');
  
  // Speech-to-text hook
  const {
    isListening,
    transcript,
    error: speechError,
    isAvailable: speechAvailable,
    startListening,
    stopListening,
    clearTranscript,
  } = useSpeechToText({ language: selectedLang });
  const speechInputBaseRef = useRef('');
  const latestMessageRef = useRef(newMessage || '');

  useEffect(() => {
    latestMessageRef.current = newMessage || '';
  }, [newMessage]);

  const handleMessageChange = useCallback((text) => {
    latestMessageRef.current = text;
    setNewMessage(text);
  }, [setNewMessage]);

  const handleAiSend = useCallback(() => {
    const text = String(latestMessageRef.current || '').trim();
    if (!text || isLoading) return;
    latestMessageRef.current = '';
    sendMessage(text, null);
    requestAnimationFrame(() => inputRef.current?.focus());
    setTimeout(() => inputRef.current?.focus(), 80);
    setTimeout(() => inputRef.current?.focus(), 220);
  }, [isLoading, sendMessage]);

  useEffect(() => {
    let isMounted = true;

    const translatePlaceholder = async () => {
      try {
        const translated = await translationService.translate(
          'Type your question',
          selectedLang || 'en-US',
          'en-US'
        );
        if (isMounted) {
          setAiInputPlaceholder(translated || 'Type your question');
        }
      } catch (_) {
        if (isMounted) {
          setAiInputPlaceholder('Type your question');
        }
      }
    };

    translatePlaceholder();

    return () => {
      isMounted = false;
    };
  }, [selectedLang]);

  useEffect(() => {
    const spokenText = String(transcript || '').trim();
    if (spokenText) {
      const baseText = speechInputBaseRef.current;
      const spacer = baseText && !/\s$/.test(baseText) ? ' ' : '';
      const nextText = `${baseText}${spacer}${spokenText}`;
      latestMessageRef.current = nextText;
      setNewMessage(nextText);
    }
  }, [transcript, setNewMessage]);

  useEffect(() => {
    if (speechError) {
      console.warn('[AI Speech-to-Text] error:', speechError);
    }
  }, [speechError]);

  const handleMicPress = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      speechInputBaseRef.current = latestMessageRef.current || '';
      clearTranscript();
      inputRef.current?.focus();
      startListening(selectedLang);
    }
  }, [clearTranscript, isListening, selectedLang, startListening, stopListening]);

  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const [keyboardInset, setKeyboardInset] = useState(0);
  
  const [overlayHeight, setOverlayHeight] = useState(height);
  const syncKeyboardMetrics = useCallback(() => {
   
    if (Platform.OS !== 'android') return;
    if (Keyboard.metrics?.()) setKeyboardVisible(true);
  }, []);
  // Keep the popup clear of the status bar / notch.
  const insets = useSafeAreaInsets();
  
  const topSafeInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0,
  );
  const popupTopGap = topSafeInset + 8;
  const availHeight = Math.max(0, overlayHeight - popupTopGap - keyboardInset);
  const screenHeight = Dimensions.get('screen').height;
  const androidBottomInsetFallback = Platform.OS === 'android' && !keyboardVisible
    ? Math.max(0, Math.min(80, screenHeight - height - topSafeInset))
    : 0;
  const bottomSafeInset = Math.max(insets.bottom, androidBottomInsetFallback, 12);

  const bottomSafeInsetKeyboardOpen = keyboardInset > 0 ? 0 : Math.max(insets.bottom, 0);

  const popupAvailableHeight = Math.max(
    0,
    availHeight - (keyboardVisible ? bottomSafeInsetKeyboardOpen + 12 : bottomSafeInset + 12),
  );

  // Detect tablet: width >= 600 is typically tablet range
  const isTablet = width >= 600;

  const popupBaseHeight = isTablet ? 750 : 630;
  const chatPopupFooterKeyboardStyle = {
    paddingBottom: keyboardVisible ? Math.max(bottomSafeInsetKeyboardOpen, 8) : bottomSafeInset + 8,
  };
  const inputRef = useRef(null);
  const scrollViewRef = useRef(null);

  
  const overlayHeightRef = useRef(height);
  overlayHeightRef.current = overlayHeight;
  // Measured keyboard lift (Android), like KeyboardSpacer in ChatBox: the
  // first value is a guess that assumes the popup's window starts at the top
  // of the screen and hasn't been resized; it is then corrected from where the
  // popup's frame really ends on screen. That covers phones whose window
  // starts below the status bar (vivo) — the guess was short by the status
  // bar, leaving the input under the keyboard — and phones / ROMs that DO
  // shrink the window for the keyboard after the event, where the guess
  // counted the keyboard twice (gap above it).
  const frameRef = useRef(null);
  const keyboardTopRef = useRef(null);
  const keyboardInsetRef = useRef(0);
  const settleTimersRef = useRef([]);
  const settleKeyboardInset = useCallback(() => {
    const keyboardTop = keyboardTopRef.current;
    if (keyboardTop == null) return;
    frameRef.current?.measure?.((x, y, w, h, pageX, pageY) => {
      if (keyboardTopRef.current == null || !Number.isFinite(pageY) || !(h > 0)) return;
      const next = Math.max(0, Math.round(pageY + h - keyboardTopRef.current));
      if (Math.abs(next - keyboardInsetRef.current) > 2) {
        keyboardInsetRef.current = next;
        setKeyboardInset(next);
      }
    });
  }, []);
  const handleOverlayLayout = useCallback((e) => {
    const h = e?.nativeEvent?.layout?.height || 0;
    if (!h) return;
    setOverlayHeight(h);
    // The window resized while the keyboard is open (adjustResize ROMs).
    if (keyboardTopRef.current != null) setTimeout(settleKeyboardInset, 40);
  }, [settleKeyboardInset]);
  useEffect(() => {
    // iOS fires keyboardWillShow; Android only reliably fires keyboardDidShow.
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const animate = () => LayoutAnimation.configureNext(
      LayoutAnimation.create(180, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity),
    );
    const clearSettle = () => {
      settleTimersRef.current.forEach(clearTimeout);
      settleTimersRef.current = [];
    };
    const show = Keyboard.addListener(showEvt, (event) => {
      if (Platform.OS === 'android') {
        clearSettle();
        // Keyboard top in screen dp; a mid-slide report (first open after
        // launch) falls back to the remembered keyboard size.
        const kbHeight = event?.endCoordinates?.height || 0;
        const screenY = event?.endCoordinates?.screenY;
        // The native module's settled value beats RN's one-off (often mid-slide) report.
        const keyboardTop = getNativeKeyboardTop()
          ?? (kbHeight >= MIN_REAL_KEYBOARD_DP && Number.isFinite(screenY) && screenY > 0
            ? screenY
            : Dimensions.get('screen').height - getKeyboardCoverage(event));
        keyboardTopRef.current = keyboardTop;
        const guess = Math.max(0, Math.round(overlayHeightRef.current - keyboardTop));
        animate();
        keyboardInsetRef.current = guess;
        setKeyboardInset(guess);
        settleTimersRef.current = [120, 360].map((ms) => setTimeout(settleKeyboardInset, ms));
      }
      setKeyboardVisible(true);
    });
    const hide = Keyboard.addListener(hideEvt, () => {
      if (Platform.OS === 'android') {
        clearSettle();
        keyboardTopRef.current = null;
        keyboardInsetRef.current = 0;
        setKeyboardInset(0);
      }
      setKeyboardVisible(false);
    });
    // Settled keyboard position from Android (after the slide-in, and when its
    // height changes while open): re-place the popup above it.
    const removeNative = addNativeKeyboardListener((frame) => {
      if (keyboardTopRef.current == null || !isSettledKeyboard(frame)) return;
      keyboardTopRef.current = frame.top;
      settleKeyboardInset();
    });
    return () => { clearSettle(); show.remove(); hide.remove(); removeNative(); };
  }, [settleKeyboardInset]);

  useEffect(() => {
    const id = setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(id);
  }, [messages, isLoading, keyboardVisible]);

  useEffect(() => {
    const Speech = require('../../../../../utils/SpeechBridge');
    const unsubTts = Speech.onTtsDone(() => setSpeakingId(null));
    Speech.initTts();

    return () => {
      unsubTts();
      Speech.stopSpeaking().catch(() => {});
    };
  }, []);

  const speakRequestRef = useRef(0);
  const stopSpeaking = useCallback(() => {
    const Speech = require('../../../../../utils/SpeechBridge');
    speakRequestRef.current += 1;
    Speech.stopSpeaking().catch(() => {});
    setSpeakingId(null);
  }, []);

  const speakMessage = useCallback(async (messageId, text) => {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    if (speakingId === messageId) {
      stopSpeaking();
      return;
    }

    stopSpeaking();
    const Speech = require('../../../../../utils/SpeechBridge');
    setSpeakingId(messageId);
    const requestId = speakRequestRef.current;
    try {
      // AI bubbles render through AutoTranslatedText, so speak that same
      // translation (same language and cache) instead of the English source.
      const displayLang = i18n.language || selectedLang || 'en-US';
      let spokenText = cleanText;
      if (displayLang !== 'en-US' && displayLang !== 'en') {
        spokenText = (await translationService.translate(cleanText, displayLang, 'en-US').catch(() => null)) || cleanText;
      }
      // Stopped (or another message tapped) while translating.
      if (speakRequestRef.current !== requestId) return;
      await Speech.speakText(spokenText, displayLang);
    } catch (err) {
      if (speakRequestRef.current !== requestId) return;
      console.warn('[TTS] error:', err?.message ?? err);
      setSpeakingId(null);
      const message = err?.message || 'Unable to play this response. Please try again.';
      if (err?.code === 'TTS_LANGUAGE_UNAVAILABLE') {
        Alert.alert('Voice unavailable', message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open settings', onPress: () => Speech.openTtsSettings().catch(() => {}) },
        ]);
      } else {
        Alert.alert('Voice unavailable', message);
      }
    }
  }, [i18n, selectedLang, speakingId, stopSpeaking]);

  return (
  <Modal statusBarTranslucent navigationBarTranslucent
    animationType="slide"
    transparent={true}
    visible={true}
    onRequestClose={() => {
      // Close the reset confirmation first if it's showing, so back unwinds one
      // layer at a time rather than dismissing the whole assistant.
      if (showResetConfirm) {
        onCancelReset?.();
        return;
      }
      onClose?.();
    }}
  >
    {/* The popup's full window frame, measured to place it exactly above the keyboard. */}
    <View ref={frameRef} collapsable={false} style={{ flex: 1 }}>
    <KeyboardAvoidingView
      style={[
        styles.chatPopupOverlay,
        { paddingTop: popupTopGap, paddingBottom: keyboardInset },
      ]}
      // The app's AndroidManifest already sets windowSoftInputMode
      // "adjustResize" — the Activity window (and this Modal's content area
      // with it) shrinks by the keyboard's height on its own. Also enabling
      // KeyboardAvoidingView's own compensation on Android (behavior="height")
      // made it shrink AGAIN on top of that already-shrunk area — a known
      // RN/Android clash between adjustResize and KeyboardAvoidingView — and
      // that double-shrink is exactly the gap that showed up above the
      // keyboard. So KAV stays iOS-only; on Android, `overlayHeight` (via
      // onLayout below) already reflects the adjustResize-shrunk area with no
      // extra compensation needed.
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      enabled={Platform.OS === 'ios'}
      keyboardVerticalOffset={0}
      onLayout={handleOverlayLayout}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <View style={styles.chatPopupBackdrop} />
      </TouchableWithoutFeedback>
      <View style={[styles.chatPopup, {
        height: Math.min(popupBaseHeight, popupAvailableHeight),
      }]}>
        {/* While the keyboard slides away the popup is still lifted until
            keyboardDidHide; this white strip fills the space the keyboard is
            leaving, so it reads as the composer's background instead of a
            black gap of dimmed dashboard. */}
        {keyboardInset > 0 && <View pointerEvents="none" style={[styles.chatPopupKeyboardFill, { height: keyboardInset }]} />}
      <View style={styles.chatPopupClip}>
        <LinearGradient
          colors={AI_GRADIENT}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.chatPopupHeader}
        >
          <View style={styles.chatHeaderInfo}>
            <HumaeliAiAvatar size={44} blink />
            {/* flex:1 + numberOfLines so a longer name shrinks/ellipsizes here
                instead of running underneath the header icons. */}
            <View style={styles.chatHeaderText}>
              <Text style={styles.chatHeaderTitle} numberOfLines={1}>
                {AI_NAME} - <AutoTranslatedText style={styles.chatHeaderTitle}>{AI_CHAT_TITLE_SUFFIX}</AutoTranslatedText>
              </Text>
              <View style={styles.chatStatusRow}>
                <View style={styles.chatStatusDot} />
                <AutoTranslatedText style={styles.chatStatus} numberOfLines={1}>
                  Online • Secure
                </AutoTranslatedText>
              </View>
            </View>
          </View>
          <View style={styles.chatHeaderActions}>
            {onReset && (
              <TouchableOpacity
                onPress={onReset}
                style={[styles.chatIconBtn, isLoading && styles.chatIconBtnDisabled]}
                disabled={isLoading}
                accessibilityLabel="Reset chat"
              >
                <MaterialIcons name="refresh" size={20} color="white" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={onClose}
              style={styles.chatIconBtn}
              accessibilityLabel="Close chat"
            >
              <MaterialIcons name="close" size={20} color="white" />
            </TouchableOpacity>
          </View>
        </LinearGradient>

        <ScrollView
          ref={scrollViewRef}
          style={styles.chatPopupBody}
          contentContainerStyle={styles.chatPopupBodyContent}
        >
          {messages.map((message) => {
            const textParts = String(message.text || "").split(/(\[.*?\])/g);
            const isAiMsg = message.sender === "ai";
            const isSpeaking = speakingId === message.id;

            return (
              <View
                key={message.id}
                style={[
                  styles.chatMessageWrapper,
                  message.sender === "user" && styles.chatMessageWrapperUser,
                ]}
              >
                {isAiMsg && <HumaeliAiAvatar size={32} />}
                <View
                  style={[
                    styles.chatBubbleColumn,
                    message.sender === "user" && styles.chatBubbleColumnUser,
                  ]}
                >
                  <View
                    style={[
                      styles.chatBubble,
                      message.sender === "user" && styles.chatBubbleUser,
                    ]}
                  >
                    {!!toImageUri(message.image) && (
                      <Image
                        source={{ uri: toImageUri(message.image) }}
                        style={styles.chatBubbleImage}
                        resizeMode="cover"
                      />
                    )}
                    {!!message.text && (
                      message.sender === 'ai' ? (
                        <AutoTranslatedText
                          style={[
                            styles.chatBubbleText,
                            message.sender === "user" && styles.chatBubbleTextUser,
                          ]}
                        >
                          {message.text}
                        </AutoTranslatedText>
                      ) : (
                        <Text
                          style={[
                            styles.chatBubbleText,
                            message.sender === "user" && styles.chatBubbleTextUser,
                          ]}
                        >
                          {textParts.map((part, index) => {
                            if (part.startsWith("[") && part.endsWith("]")) {
                              const counselorName = part.slice(1, -1).trim();
                              return (
                                <Text
                                  key={`${message.id}_${index}`}
                                  style={styles.chatCounselorMention}
                                  onPress={() => onCounselorPress?.(counselorName)}
                                >
                                  {counselorName}
                                </Text>
                              );
                            }
                            return <Text key={`${message.id}_${index}`}>{part}</Text>;
                          })}
                        </Text>
                      )
                    )}
                  </View>
                  {isAiMsg && !!message.text && (
                    <TouchableOpacity
                      style={[
                        styles.speakBtn,
                        isSpeaking && styles.speakBtnActive,
                      ]}
                      onPress={() => speakMessage(message.id, message.text)}
                      activeOpacity={0.75}
                      accessibilityLabel={isSpeaking ? 'Stop AI response audio' : 'Listen to AI response'}
                    >
                      <MaterialIcons
                        name={isSpeaking ? "stop-circle" : "volume-up"}
                        size={14}
                        color={isSpeaking ? "#ef4444" : "#006B2C"}
                      />
                      <Text style={[styles.speakBtnText, isSpeaking && styles.speakBtnTextActive]}>
                        {isSpeaking ? "Stop" : "Listen"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {message.sender === "user" && (
                  <View style={[styles.chatAvatar, styles.chatAvatarSmall, styles.userAvatar]}>
                    {toImageUri(userPhoto) ? (
                      <Image source={{ uri: toImageUri(userPhoto) }} style={{ width: '100%', height: '100%', borderRadius: 999 }} />
                    ) : (
                      <Ionicons name="person-circle" size={18} color="#006B2C" />
                    )}
                  </View>
                )}
              </View>
            );
          })}
          {isLoading && (
            <View style={[styles.chatMessageWrapper, styles.chatMessageWrapperAi]}>
              <HumaeliAiAvatar size={32} />
              <View style={styles.chatBubble}>
                <View style={styles.loadingDots}>
                  <View style={styles.loadingDot} />
                  <View style={styles.loadingDot} />
                  <View style={styles.loadingDot} />
                </View>
              </View>
            </View>
          )}
        </ScrollView>

        <View
          style={[
            styles.chatPopupFooter,
            chatPopupFooterKeyboardStyle,
          ]}
        >
          {/* Input pill: text + mic */}
          <View style={styles.chatInputPill}>
            <TextInput
              ref={inputRef}
              style={styles.chatInput}
              placeholder={aiInputPlaceholder}
              placeholderTextColor="#94a3b8"
              value={newMessage}
              onChangeText={handleMessageChange}
              onSubmitEditing={handleAiSend}
              returnKeyType="send"
              multiline
              blurOnSubmit={false}
              // Grows with the text, then scrolls - so a long question stays
              // readable instead of running off the end of one line.
              maxLength={2000}
              textAlignVertical="top"
              onFocus={syncKeyboardMetrics}
            />
            <AiMicButton
              isListening={isListening}
              isLoading={false}
              onPress={handleMicPress}
              disabled={isLoading || !speechAvailable}
              style={styles.chatInputMicBtn}
            />
          </View>

          <TouchableOpacity
            style={[
              styles.sendBtn,
              !newMessage.trim() && styles.sendBtnDisabled,
            ]}
            onPressIn={() => inputRef.current?.focus()}
            onPress={handleAiSend}
            disabled={isLoading || !newMessage.trim()}
            activeOpacity={0.85}
          >
            <MaterialIcons name="send" size={19} color="white" />
          </TouchableOpacity>
        </View>
        {showResetConfirm && (
          <View style={styles.resetConfirmOverlay}>
            <View style={styles.resetConfirmCard}>
              <LinearGradient
                colors={AI_GRADIENT}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.resetConfirmIcon}
              >
                <MaterialIcons name="refresh" size={26} color="#ffffff" />
              </LinearGradient>
              <Text style={styles.resetConfirmTitle}>
                {t('common:resetChatTitle', 'Start a fresh chat?')}
              </Text>
              <Text style={styles.resetConfirmText}>
                {t(
                  'common:resetChatMessage',
                  'This clears the current AI chat and starts again with the welcome mood options.'
                )}
              </Text>
              <View style={styles.resetConfirmActions}>
                <TouchableOpacity
                  style={[styles.resetConfirmBtn, styles.resetCancelBtn]}
                  onPress={onCancelReset}
                  disabled={isLoading}
                  activeOpacity={0.8}
                >
                  <Text style={styles.resetCancelText}>{t('common:cancel', 'Cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.resetConfirmBtn, styles.resetStartBtn, isLoading && styles.resetBtnDisabled]}
                  onPress={onConfirmReset}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  <Text style={styles.resetStartText}>
                    {isLoading
                      ? t('common:startingFresh', 'Starting...')
                      : t('common:startFresh', 'Start Fresh')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </View>
      </View>
    </KeyboardAvoidingView>
    </View>
  </Modal>
  );
};

// Call Modal Component
const CallModal = ({
  isOpen,
  onClose,
  callType,
  callerName,
  callerImage,
  callData,
  onAcceptCall,
  onRejectCall,
}) => {
  const { t } = useLanguageRender();
  const [isAccepting, setIsAccepting] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  // Animations: spring scale-in for card, pulse on avatar, three expanding
  // wave rings around the avatar, gentle float on the card, button press scale.
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const ring3 = useRef(new Animated.Value(0)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (isOpen) {
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 65, friction: 8 }).start();
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.08, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
        ])
      ).start();
      Animated.loop(
        Animated.sequence([
          Animated.timing(floatAnim, { toValue: 1, duration: 2200, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
          Animated.timing(floatAnim, { toValue: 0, duration: 2200, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
        ])
      ).start();
      const ringLoop = (val, delay) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(val, { toValue: 1, duration: 1800, useNativeDriver: true, easing: Easing.out(Easing.ease) }),
            Animated.timing(val, { toValue: 0, duration: 0, useNativeDriver: true }),
          ])
        );
      ringLoop(ring1, 0).start();
      ringLoop(ring2, 600).start();
      ringLoop(ring3, 1200).start();
    } else {
      scaleAnim.setValue(0);
      pulseAnim.setValue(1);
      floatAnim.setValue(0);
      ring1.setValue(0); ring2.setValue(0); ring3.setValue(0);
    }
  }, [isOpen, scaleAnim, pulseAnim, floatAnim, ring1, ring2, ring3]);

  const pressIn = () => Animated.spring(buttonScale, { toValue: 0.92, useNativeDriver: true, tension: 120, friction: 6 }).start();
  const pressOut = () => Animated.spring(buttonScale, { toValue: 1, useNativeDriver: true, tension: 120, friction: 6 }).start();

  const handleAccept = async () => {
    if (isAccepting) return;
    setIsAccepting(true);
    try {
      if (onAcceptCall && callData) {
        await onAcceptCall(callData.callId);
      }
    } catch (error) {
      console.error("Error accepting call:", error);
    } finally {
      setIsAccepting(false);
    }
  };

  const handleReject = async () => {
    if (isRejecting) return;
    setIsRejecting(true);
    if (onRejectCall && callData) {
      await onRejectCall(callData.callId);
      onClose();
    }
    setIsRejecting(false);
  };

  if (!isOpen) return null;

  const displayName = callData?.from?.fullName || callerName || "Counselor";
  const profilePhoto = toImageUri(callData?.from?.profilePhoto) || toImageUri(callerImage);
  const displayInitial = (displayName?.charAt(0) || "C").toUpperCase();
  const isVideo = callType === "video";

  // Expanding ripple rings around the avatar
  const ringStyle = (val) => ({
    transform: [{ scale: val.interpolate({ inputRange: [0, 1], outputRange: [1, 1.85] }) }],
    opacity: val.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.5, 0] }),
  });
  const floatY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const callerLocation = callData?.from?.location || callData?.from?.city || null;

  return (
    <Modal statusBarTranslucent navigationBarTranslucent transparent={false} visible={isOpen} animationType="fade" onRequestClose={onClose}>
      <View style={styles.callScreen}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />

        {/* Top — INCOMING CALL / name / location */}
        <Animated.View
          style={[styles.callHeadWrap, { transform: [{ translateY: floatY }] }]}
        >
          <Text style={styles.callKicker}>
            {isVideo ? t('call:incomingVideoCall', 'INCOMING VIDEO CALL') : t('call:incomingCall', 'INCOMING CALL')}
          </Text>
          <Text style={styles.callName} numberOfLines={1}>{displayName}</Text>
          {!!callerLocation && (
            <View style={styles.callLocRow}>
              <Ionicons name="location-outline" size={13} color="#94A3B8" />
              <Text style={styles.callLocText} numberOfLines={1}>{callerLocation}</Text>
            </View>
          )}
        </Animated.View>

        {/* Middle — avatar with ripple rings + ENCRYPTED badge */}
        <View style={styles.callAvatarZone}>
          <Animated.View style={[styles.callRing, ringStyle(ring1)]} />
          <Animated.View style={[styles.callRing, ringStyle(ring2)]} />
          <Animated.View style={[styles.callRing, ringStyle(ring3)]} />

          <Animated.View style={[styles.callAvatarOuter, { transform: [{ scale: pulseAnim }] }]}>
            <View style={styles.callAvatar}>
              {profilePhoto ? (
                <Image source={{ uri: profilePhoto }} style={styles.callAvatarImg} />
              ) : (
                <View style={styles.callAvatarFallback}>
                  <Text style={styles.callAvatarInitial}>{displayInitial}</Text>
                </View>
              )}
            </View>
          </Animated.View>

          <View style={styles.encryptedBadge}>
            <Ionicons name="lock-closed" size={11} color="#006B2C" />
            <Text style={styles.encryptedText}>ENCRYPTED</Text>
          </View>
        </View>

        {/* Bottom — Decline / Accept */}
        <View style={styles.callActionsRow}>
          <View style={styles.callActionCol}>
            <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
              <TouchableOpacity
                onPress={handleReject}
                onPressIn={pressIn}
                onPressOut={pressOut}
                activeOpacity={0.85}
                disabled={isRejecting}
                style={[styles.callFab, styles.callFabDecline]}
              >
                {isRejecting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Ionicons name="call" size={26} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
                )}
              </TouchableOpacity>
            </Animated.View>
            <Text style={styles.callActionLabel}>
              {isRejecting ? t('common:loading') : t('call:reject', 'Decline')}
            </Text>
          </View>

          <View style={styles.callActionCol}>
            <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
              <TouchableOpacity
                onPress={handleAccept}
                onPressIn={pressIn}
                onPressOut={pressOut}
                activeOpacity={0.9}
                disabled={isAccepting}
                style={[styles.callFab, styles.callFabAccept]}
              >
                {isAccepting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Ionicons name={isVideo ? "videocam" : "call"} size={26} color="#fff" />
                )}
              </TouchableOpacity>
            </Animated.View>
            <Text style={styles.callActionLabel}>
              {isAccepting ? t('call:connecting') : t('call:accept', 'Accept')}
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
};



const AppointmentsSkeleton = () => {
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
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.78] });
  const S = aptSkelStyles;
  return (
    <View style={S.wrap}>
      {[1, 2, 3].map((i) => (
        <View key={i} style={S.card}>
          {/* accent bar — matches aptCardAccent: height 4, width 100% */}
          <Animated.View style={[S.accentBar, { opacity }]} />

          {/* header row — matches appointmentCardHeader */}
          <View style={S.header}>
            {/* avatar — matches aptAvatarWrap 54×54, borderRadius 16 */}
            <Animated.View style={[S.avatar, { opacity }]} />
            {/* name + specialization — matches appointmentMetaColumn */}
            <View style={S.meta}>
              <Animated.View style={[S.lineLg, { opacity }]} />
              <Animated.View style={[S.lineMd, { opacity }]} />
            </View>
            {/* status pill — matches aptStatusPill */}
            <Animated.View style={[S.statusPill, { opacity }]} />
          </View>

          {/* divider — matches aptDivider */}
          <View style={S.divider} />

          {/* date row — matches appointmentDateRow */}
          <View style={S.dateRow}>
            <Animated.View style={[S.iconBox, { opacity }]} />
            <Animated.View style={[S.dateLine, { opacity }]} />
            <Animated.View style={[S.dot, { opacity }]} />
            <Animated.View style={[S.iconBox, { opacity }]} />
            <Animated.View style={[S.timeLine, { opacity }]} />
          </View>

          {/* action row — matches appointmentActionRow */}
          <View style={S.actionRow}>
            <Animated.View style={[S.btnLeft, { opacity }]} />
            <Animated.View style={[S.btnRight, { opacity }]} />
          </View>
        </View>
      ))}
    </View>
  );
};

const aptSkelStyles = StyleSheet.create({
  wrap: { width: '100%', gap: 12 },
  card: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.09,
    shadowRadius: 18,
    elevation: 4,
  },
  accentBar: { height: 4, width: '100%', backgroundColor: '#e2e8f0' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14 },
  avatar: { width: 54, height: 54, borderRadius: 16, backgroundColor: '#e2e8f0' },
  meta: { flex: 1, gap: 8 },
  lineLg: { width: '65%', height: 14, borderRadius: 4, backgroundColor: '#e2e8f0' },
  lineMd: { width: '45%', height: 11, borderRadius: 4, backgroundColor: '#edf1f5' },
  statusPill: { width: 62, height: 24, borderRadius: 999, backgroundColor: '#edf1f5' },
  divider: { height: 1, backgroundColor: '#f1f5f9', marginHorizontal: 16, marginTop: 14 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, paddingVertical: 12 },
  iconBox: { width: 24, height: 24, borderRadius: 8, backgroundColor: '#edf1f5' },
  dateLine: { width: 80, height: 12, borderRadius: 4, backgroundColor: '#e2e8f0' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#e2e8f0', marginHorizontal: 4 },
  timeLine: { width: 44, height: 12, borderRadius: 4, backgroundColor: '#e2e8f0' },
  actionRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingBottom: 16 },
  btnLeft: { flex: 1, height: 42, borderRadius: 13, backgroundColor: '#edf1f5' },
  btnRight: { flex: 1, height: 42, borderRadius: 13, backgroundColor: '#e2e8f0' },
});

// Counselor names are often stored with the title already on them, so blindly
// prefixing produced "Dr. Dr. Naina Sharma".
const TERMINAL_APT_STATUSES = new Set(["completed", "cancelled", "rejected", "no-show", "no_show"]);
const normalizeAptStatus = (value) => String(value || "pending").trim().toLowerCase().replace(/^canceled$/, "cancelled");
// Emergency request the clinic hasn't given a time yet (web emergencyBooking.js).
const isUnscheduledEmergency = (apt) =>
  String(apt?.priority || "").toLowerCase() === "emergency" && !apt?.appointment_time;

const isEmergencyAppointment = (apt) =>
  String(apt?.priority || apt?.appointment_priority || '').toLowerCase() === 'emergency'
  || apt?.is_emergency === true || apt?.isEmergency === true || String(apt?.is_emergency).toLowerCase() === 'true';

// Doctor appointments have no chat (web MyAppointments getProfessionalRole).
// GET /api/appointments only populates the professional's name/photo, so the
// role comes from the appointment if present, else the counsellors list.
const isDoctorAppointment = (apt, doctorIds) => {
  const rawRole = String(apt?.counselor?.role || apt?.doctor?.role || apt?.role || '').trim().toLowerCase();
  if (rawRole) return rawRole === 'doctor';
  const id = apt?.counselor?._id || apt?.counselor?.id || apt?.counselorId || apt?.counselor;
  return !!id && doctorIds.has(String(id));
};
const getAppointmentIdentity = (apt) => String(
  apt?._id || apt?.id || apt?.appointmentId || apt?.appointment_id || '',
);
const getProviderIdentity = (apt) => {
  const counselor = apt?.counselor || apt?.doctor || {};
  const id = counselor?._id || counselor?.id || apt?.counselorId || apt?.doctorId;
  if (id) return `provider:${id}`;
  return `name:${String(counselor?.fullName || counselor?.name || 'provider').trim().toLowerCase()}`;
};
const getAppointmentDateKey = (apt) => {
  const source = apt?.appointment_date || apt?.appointmentDate || apt?.date;
  const timestamp = Date.parse(source);
  if (!Number.isFinite(timestamp)) return '';
  // Appointment days belong to the India clinic/user flow, regardless of the
  // phone's current time zone.
  return new Date(timestamp + 330 * 60 * 1000).toISOString().slice(0, 10);
};
const dateKeyToDate = (key) => {
  const parsed = new Date(`${key}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};
const pickerDateKey = (date) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
);

const PROVIDER_STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'in-progress', label: 'In progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'no-show', label: 'No-show' },
];

// Appointment and queue APIs use a few different words for the same patient-
// facing state. Keep the filter stable even for older bookings.
const getProviderAppointmentStatus = (apt) => {
  const values = [apt?.status, apt?.appointment_status, apt?.appointmentStatus, apt?.queue_status, apt?.queueStatus]
    .map((value) => normalizeAptStatus(value).replace(/[ _]+/g, '-'));
  if (values.some((value) => ['cancelled', 'rejected'].includes(value))) return 'cancelled';
  if (values.some((value) => ['no-show', 'noshow'].includes(value))) return 'no-show';
  if (values.some((value) => ['completed', 'complete', 'done'].includes(value))) return 'completed';
  if (values.some((value) => ['in-progress', 'in-consultation', 'consulting', 'called'].includes(value))) return 'in-progress';
  if (values.some((value) => ['confirmed', 'accepted', 'approved', 'booked', 'scheduled'].includes(value))) return 'confirmed';
  return 'pending';
};

// In-clinic (OPD / walk-in / emergency) doctor visits happen in person, so they
// get the live token queue instead of video / voice / chat. DoctorBookingModal
// sends consultation_mode 'in-clinic' | 'video' | 'voice'; older rows may only
// carry a clinic or token, so those count as clinic visits unless a remote mode
// is named.
const getAptConsultMode = (apt) => String(
  apt?.consultation_mode || apt?.consultationMode || apt?.mode || apt?.sessionType
  || apt?.appointment_type || apt?.visit_type || ''
).trim().toLowerCase();

const isClinicVisitAppointment = (apt) => {
  if (!apt) return false;
  const mode = getAptConsultMode(apt);
  if (/clinic|opd|in[-_ ]?person|offline|walk[-_ ]?in/.test(mode)) return true;
  if (/video|voice|audio|call|online|chat/.test(mode)) return false;
  return Boolean(
    apt.clinic_id || apt.clinicId || apt.clinic
    || apt.token_number != null || apt.tokenNumber != null || apt.queue_token != null
  );
};

// A counselor's specializations as a clean list. The server sends an array
// (sometimes a JSON or comma string); String(array) ran them together as
// "Adult psychiatry,Cognitive behavioral therapy,…" with no spaces.
const getSpecializationList = (value) => {
  let list = value;
  if (typeof list === 'string') {
    const text = list.trim();
    if (text.startsWith('[')) {
      try { list = JSON.parse(text); } catch { list = text; }
    }
    if (typeof list === 'string') list = list.split(',');
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => String((item && typeof item === 'object' ? item.name || item.title : item) ?? '').trim())
    .filter((item, index, all) => item && all.indexOf(item) === index);
};

// The clinic an appointment was booked at (id may come as a string or a
// populated object). Only these appointments can rate a clinic.
const getAptClinicId = (apt) => {
  const clinic = apt?.clinic_id || apt?.clinicId || apt?.clinic;
  if (!clinic) return '';
  return typeof clinic === 'object' ? String(clinic._id || clinic.id || '') : String(clinic);
};
const getAptClinicName = (apt) => {
  const clinic = [apt?.clinic, apt?.clinic_id].find((value) => value && typeof value === 'object');
  return String(clinic?.clinic_name || clinic?.name || apt?.clinic_name || apt?.clinicName || '').trim();
};

// "Rate Doctor" / "Rate Clinic" on a completed appointment; after rating it
// locks and shows the stars given.
const RateButton = ({ label, icon = 'star', rated, onPress, t }) => (
  <TouchableOpacity
    style={[styles.aptRateBtn, rated && styles.aptRateBtnDone]}
    onPress={onPress}
    disabled={Boolean(rated)}
    activeOpacity={0.8}
  >
    <Ionicons name={rated ? 'checkmark-circle' : icon} size={15} color={rated ? PATIENT.primary : '#D97706'} />
    <Text style={[styles.aptRateText, rated && styles.aptRateTextDone]} numberOfLines={1}>
      {rated ? `${t('Rated')} (${Number(rated.stars ?? rated.rating) || 0}/5)` : label}
    </Text>
  </TouchableOpacity>
);

// "Doctor" / "Consultant" tag, so the two kinds of appointment are easy to
// tell apart in the list.
const RoleBadge = ({ doctor, t, style }) => (
  <View style={[styles.roleBadge, style]}>
    <View style={[styles.roleBadgeDot, doctor ? styles.roleBadgeDotDoctor : styles.roleBadgeDotConsultant]} />
    <Text style={styles.roleBadgeText} numberOfLines={1}>
      {doctor ? t('Doctor') : t('Consultant')}
    </Text>
  </View>
);

const canCancelUserAppointment = (appointment) => {
  if (!appointment) return false;
  const status = String(appointment.appointment_status || appointment.status || '').toLowerCase();
  const queue = String(appointment.queue_status || appointment.queueStatus || '').toLowerCase();
  let timing = appointment.consultation_timing || appointment.consultationTiming || appointment.timing || {};
  if (typeof timing === 'string') {
    try { timing = JSON.parse(timing); } catch { return false; }
  }
  return ['pending', 'confirmed', 'booked', 'accepted'].includes(status)
    && !['in_progress', 'in-progress', 'completed', 'canceled', 'cancelled'].includes(queue)
    && !appointment.consultation_started_at && !appointment.consultation_ended_at
    && !timing?.startedAt && !timing?.started_at && !timing?.endedAt && !timing?.ended_at;
};

function PatientEmergencyModal({ visible, appointment, busy, error, onClose, onSubmit }) {
  const { t } = useLanguageRender();
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (visible) setReason('');
  }, [visible, appointment]);

  const trimmed = reason.trim();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.emergencyModalOverlay}>
        <View style={styles.emergencyModalCard}>
          <View style={styles.emergencyModalHeader}>
            <View style={styles.emergencyModalIcon}><Ionicons name="warning" size={20} color="#B42318" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.emergencyModalTitle}>{t('Emergency request')}</Text>
              <Text style={styles.emergencyModalSubtitle}>{t('Send an urgent alert to your doctor and clinic.')}</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={10}>
              <MaterialIcons name="close" size={21} color="#64748B" />
            </TouchableOpacity>
          </View>
          <TextInput
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={1000}
            editable={!busy}
            placeholder={t('What is happening?')}
            placeholderTextColor="#94A3B8"
            style={styles.emergencyReasonInput}
          />
          <Text style={styles.emergencyHint}>{trimmed.length}/1000 · {t('At least 10 characters')}</Text>
          {!!error && <Text style={styles.emergencyError}>{error}</Text>}
          <View style={styles.emergencyModalActions}>
            <TouchableOpacity style={styles.emergencyCancelBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.emergencyCancelText}>{t('Cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.emergencySendBtn, (busy || trimmed.length < 10) && styles.emergencySendDisabled]}
              onPress={() => onSubmit(trimmed)}
              disabled={busy || trimmed.length < 10}
            >
              {busy ? <ActivityIndicator color="#FFF" size="small" /> : <Ionicons name="alert-circle-outline" size={17} color="#FFF" />}
              <Text style={styles.emergencySendText}>{busy ? t('Sending...') : t('Send Emergency')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const getAptId = (apt) => String(apt?._id || apt?.id || apt?.appointmentId || apt?.appointment_id || '');
const getTokenItemAptId = (item) => String(
  item?.appointment?.appointmentId || item?.appointment?._id || item?.appointment?.id || item?._id || item?.id || ''
);
const showQueueValue = (value, suffix = '') => (value != null && value !== '' ? `${value}${suffix}` : '--');
const CLINIC_QUEUE_POLL_MS = 10000;

// Live queue for one clinic-visit appointment, from the same endpoint and
// `queueUpdated` socket event as the My Token screen. Only runs while enabled
// (the details sheet is open on a clinic visit).
const useClinicQueue = (apt, enabled) => {
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [clockOffset, setClockOffset] = useState(0);
  const aptId = getAptId(apt);
  const aptToken = apt?.token_number ?? apt?.tokenNumber ?? apt?.queue_token ?? apt?.token;

  useEffect(() => {
    if (!enabled) {
      setItem(null);
      return undefined;
    }
    let cancelled = false;
    let unsubscribe = null;
    let debounceId = null;
    setNow(Date.now());

    const load = async (silent) => {
      try {
        if (!silent) setLoading(true);
        const res = await axiosInstance.get('/api/appointments/my-token-status', { headers: { 'Cache-Control': 'no-cache' } });
        if (cancelled) return;
        const list = Array.isArray(res.data?.appointments) ? res.data.appointments : [];
        const match = list.find((entry) => aptId && getTokenItemAptId(entry) === aptId)
          || (aptToken != null ? list.find((entry) => String(entry?.token?.myToken) === String(aptToken)) : null)
          || null;
        setItem(match);
        const serverTime = Date.parse(match?.current?.serverTime);
        if (Number.isFinite(serverTime)) setClockOffset(serverTime - Date.now());
      } catch (err) {
        console.warn('Failed to load clinic queue:', err?.response?.data || err?.message);
      } finally {
        if (!cancelled && !silent) setLoading(false);
      }
    };

    load(false);
    // `queueUpdated` (below) refreshes at once; the timer is only the backup.
    const shouldPoll = createPollGate(60000, { primed: true });
    const pollId = setInterval(() => { if (shouldPoll()) load(true); }, CLINIC_QUEUE_POLL_MS);
    const tickId = setInterval(() => setNow(Date.now()), 1000);
    (async () => {
      try {
        await socketService.connect();
        const off = await socketService.on('queueUpdated', () => {
          clearTimeout(debounceId);
          debounceId = setTimeout(() => load(true), 500);
        });
        if (cancelled) off?.(); else unsubscribe = off;
      } catch (e) { /* polling still keeps it fresh */ }
    })();

    return () => {
      cancelled = true;
      clearInterval(pollId);
      clearInterval(tickId);
      clearTimeout(debounceId);
      try { unsubscribe?.(); } catch (e) { /* ignore */ }
    };
  }, [enabled, aptId, aptToken]);

  return { item, loading, now: now + clockOffset, fallbackToken: aptToken };
};

const counselorDisplayName = (apt) => {
  const name = String(apt?.counselor?.fullName || '').trim() || 'Counselor';
  return /^(dr\.?|doctor)\s/i.test(name) ? name : `Dr. ${name}`;
};

// How long the consultation actually ran, from the fields the API really sends.
// This used to read camelCase names (actualDuration / talkTime / startTime …)
// that the payload never contains, so every lookup missed and it fell through to
// a hard-coded "45". Pauses are subtracted so the figure is real talk time.
const getActualDurationMinutes = (apt) => {
  const timing = apt?.consultation_timing || apt?.consultationTiming || {};
  const startedAt = apt?.consultation_started_at ?? apt?.consultationStartedAt
    ?? apt?.actual_start_at ?? apt?.actualStartAt ?? timing.startedAt;
  const endedAt = apt?.consultation_ended_at ?? apt?.consultationEndedAt
    ?? apt?.actual_end_at ?? apt?.actualEndAt ?? timing.endedAt;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const pausedMs = (Array.isArray(timing.pauses) ? timing.pauses : []).reduce((sum, pause) => {
    const from = Date.parse(pause?.startedAt ?? pause?.pausedAt ?? pause?.from);
    const to = Date.parse(pause?.endedAt ?? pause?.resumedAt ?? pause?.to);
    return Number.isFinite(from) && Number.isFinite(to) && to > from ? sum + (to - from) : sum;
  }, 0);
  return Math.max(0, end - start - pausedMs) / 60000;
};

// Clock time the consultation actually ended. The "Ended" stamp used to print
// the appointment's scheduled time, so a 14:45 booking that really ran until
// 14:57 still read "Ended 14:45".
const getActualEndDate = (apt) => {
  const timing = apt?.consultation_timing || apt?.consultationTiming || {};
  const endedAt = apt?.consultation_ended_at ?? apt?.consultationEndedAt
    ?? apt?.actual_end_at ?? apt?.actualEndAt ?? timing.endedAt;
  const ms = Date.parse(endedAt);
  return Number.isFinite(ms) ? new Date(ms) : null;
};

// The slot the doctor gave — what to show before the consultation has happened.
const getScheduledDurationMinutes = (apt) => {
  const explicit = Number(
    apt?.expected_duration_minutes ?? apt?.expectedDurationMinutes
    ?? apt?.slot_duration_minutes ?? apt?.slotDurationMinutes ?? apt?.duration,
  );
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const start = Date.parse(apt?.estimated_start_at ?? apt?.estimatedStartAt ?? apt?.scheduledTime);
  const end = Date.parse(apt?.estimated_end_at ?? apt?.estimatedEndAt);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) return (end - start) / 60000;
  return null;
};

// "10 minutes" / "1 minute" / "40 sec" / "1 hour 5 min" — and a dash rather than
// an invented number when the data genuinely isn't there.
const formatDurationLabel = (minutes) => {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} sec`;
  const total = Math.round(minutes);
  if (total < 60) return `${total} ${total === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const hourLabel = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return rest ? `${hourLabel} ${rest} min` : hourLabel;
};

// Experience can arrive as a bare number (4) or a string ("4 years"). Always
// render it with the unit (TranslatedText localizes the word), and return '' —
// not a fake fallback — when it's missing.
const formatExperience = (value) => {
  if (value == null || value === '') return '';
  const str = String(value).trim();
  if (/year|yr|साल|वर्ष/i.test(str)) return str; // already carries a unit
  const n = parseFloat(str);
  if (!Number.isFinite(n)) return str;
  return `${n} ${n === 1 ? 'year' : 'years'}`;
};

const sheetStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'flex-end' },
  backdrop: { flex: 1 },
  sheet: { width: '100%', backgroundColor: '#ffffff', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', shadowColor: '#0f172a', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.12, shadowRadius: 16, elevation: 8 },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#cbd5e1', alignSelf: 'center', marginTop: 10, marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 13.5, fontWeight: '500', color: '#64748b', marginTop: 4 },
  closeBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  scrollView: { width: '100%' },
  scroll: { paddingHorizontal: 18, paddingTop: 10, gap: 10 },
  docCard: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', backgroundColor: PATIENT.backgroundTint, borderRadius: 12, padding: 10 },
  docAvatar: { width: 44, height: 44, borderRadius: 10, backgroundColor: '#e2e8f0' },
  docNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 1 },
  docName: { fontSize: 14, fontWeight: '700', color: '#0f172a', flex: 1 },
  docSpec: { fontSize: 12, fontWeight: '500', color: '#64748b', marginBottom: 4 },
  docSpecChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 3, marginBottom: 6 },
  docSpecChip: { maxWidth: '100%', backgroundColor: '#ECFDF5', borderColor: '#BBF7D0', borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  docSpecChipText: { fontSize: 11.5, fontWeight: '600', color: PATIENT.primary },
  docMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  docMetaText: { fontSize: 11, fontWeight: '500', color: '#64748b' },
  // flexShrink 0: the name column beside it is flex:1, so without this a long
  // counselor name or a longer translated status squashed the pill.
  confirmPill: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: PATIENT.primary, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  confirmDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#ffffff' },
  confirmText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  countBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: PATIENT.backgroundTint, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#E6F6EC' },
  countIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  countLabel: { fontSize: 11, fontWeight: '500', color: '#64748b' },
  countValue: { fontSize: 17, fontWeight: '800', color: PATIENT.primary, marginTop: 1 },
  countDay: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  countTime: { fontSize: 11, fontWeight: '600', color: '#64748b', marginTop: 1 },
  pastBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#ecfdf5', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#a7f3d0' },
  pastIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pastLabel: { fontSize: 11, fontWeight: '500', color: '#059669' },
  pastValue: { fontSize: 15, fontWeight: '800', color: '#10b981', marginTop: 1 },
  pastDay: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  pastTime: { fontSize: 11, fontWeight: '600', color: '#64748b', marginTop: 1 },
  gridRow: { flexDirection: 'row', gap: 10 },
  gridCell: { flex: 1, alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, padding: 8 },
  gridIcon: { width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginBottom: 5 },
  gridLabel: { fontSize: 10.5, fontWeight: '700', color: '#94a3b8', letterSpacing: 0.5, marginBottom: 3 },
  gridValue: { fontSize: 13, fontWeight: '700', color: '#0f172a', textAlign: 'center' },
  inlineFooter: { paddingTop: 4 },
  // Wrapper clips the gradient to the rounded corners.
  closePastBtnWrap: { borderRadius: 12, overflow: 'hidden' },
  closePastBtn: { paddingVertical: 12, alignItems: 'center' },
  closePastText: { fontSize: 14, fontWeight: '800', color: '#ffffff' },
  queueCard: { backgroundColor: PATIENT.backgroundTint, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#E6F6EC', gap: 10 },
  queueTokenTile: { width: 58, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  queueTokenTileLabel: { fontSize: 9, fontWeight: '800', color: 'rgba(255,255,255,0.85)', letterSpacing: 0.8 },
  queueTokenTileValue: { fontSize: 22, fontWeight: '900', color: '#ffffff', marginTop: 1 },
  queueCountdownRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#ffffff', borderRadius: 12, padding: 10 },
  queueStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ffffff', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  queueStatusRowTurn: { backgroundColor: PATIENT.primary },
  queueStatusText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#0f172a' },
  queueStatusTextTurn: { color: '#ffffff', fontWeight: '800' },
  queueStatsRow: { flexDirection: 'row', gap: 8 },
  queueStat: { flex: 1, alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 10, paddingVertical: 8 },
  queueStatValue: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  queueStatLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748b', marginTop: 2, textAlign: 'center' },
  queueNote: { fontSize: 11.5, fontWeight: '500', color: '#64748b', textAlign: 'center' },
  queueClinicRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  queueClinicText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#64748b' },
  joinBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 14, paddingVertical: 12, marginBottom: 10 },
  joinBtnDisabled: { opacity: 0.55 },
  joinText: { fontSize: 15, fontWeight: '800', color: '#ffffff' },
  secRow: { flexDirection: 'row', gap: 12 },
  secBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: PATIENT.backgroundTint, borderRadius: 12, paddingVertical: 10, borderWidth: 1.5, borderColor: '#E6F6EC' },
  secText: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
});

const MyAppointmentsPanel = ({ onBookPress, onVideoCall, onVoiceCall, onChat }) => {
  const { t } = useLanguageRender();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [appointments, setAppointments] = useState([]);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [myFollowUps, setMyFollowUps] = useState([]);
  const [loadingFollowUps, setLoadingFollowUps] = useState(true);
  const [followUpsError, setFollowUpsError] = useState('');
  const [activeTab, setActiveTab] = useState("All");
  const [appointmentSearch, setAppointmentSearch] = useState("");
  const [selectedApt, setSelectedApt] = useState(null);
  const [selectedProviderKey, setSelectedProviderKey] = useState(null);
  const [providerDate, setProviderDate] = useState('');
  const [providerStatus, setProviderStatus] = useState('all');
  const [providerStatusOpen, setProviderStatusOpen] = useState(false);
  const providerStatusAnchorRef = useRef(null);
  // Date filter of the appointment table: one day (providerDate) OR a
  // From → To range (either end may be open). The calendar that is open:
  // false | 'single' | 'from' | 'to'. Picking From goes straight on to To.
  const [providerRange, setProviderRange] = useState({ from: '', to: '' });
  const [providerDatePicker, setProviderDatePicker] = useState(false);
  const providerPickerChainRef = useRef(false);
  // Appointment table (inside a doctor / consultant): the Excel-style header
  // menu that is open ('date' | 'status'), where it sits, the sort, and the
  // row whose actions are showing.
  const [providerMenu, setProviderMenu] = useState(null);
  const [providerMenuPos, setProviderMenuPos] = useState({ left: 16, top: 160, width: 220 });
  const [providerSort, setProviderSort] = useState({ column: 'date', dir: 'desc' });
  const providerDateHeaderRef = useRef(null);
  // Ten appointments a page; back to page 1 when the list being shown changes.
  const [providerPage, setProviderPage] = useState(1);
  // Rows per page, chosen under the pager (10 / 20 / 50).
  const [providerPageSize, setProviderPageSize] = useState(10);
  useEffect(() => {
    setProviderPage(1);
  }, [selectedProviderKey, providerDate, providerRange, providerStatus, providerSort, providerPageSize]);
  // Sideways scroll position of the appointment list, for the hint under it.
  const [aptScroll, setAptScroll] = useState({ x: 0, content: 0, view: 0 });
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  // Doctor / consultant photo opened full screen (WhatsApp-style).
  const [photoViewerUri, setPhotoViewerUri] = useState(null);
  // The appointment whose recorded vitals are open ("View Vitals").
  const [vitalsApt, setVitalsApt] = useState(null);
  const [countdown, setCountdown] = useState("");
  const [actionLoading, setActionLoading] = useState(null);
  const [emergencyAppointment, setEmergencyAppointment] = useState(null);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [emergencyError, setEmergencyError] = useState('');
  const [doctorIds, setDoctorIds] = useState(() => new Set());
  // The doctor / consultant directory and the latest fetchAppointments, for
  // completing walk-ins saved on this device (see localWalkinAppointments).
  const providerDirectoryRef = useRef([]);
  const fetchAppointmentsRef = useRef(null);
  // Average rating per doctor / consultant id (only those with one).
  const [providerRatings, setProviderRatings] = useState({});
  const providerRatingOf = (apt) => {
    const own = Number(apt?.counselor?.rating);
    if (own > 0) return own;
    const id = apt?.counselor && typeof apt.counselor === 'object'
      ? apt.counselor._id || apt.counselor.id
      : apt?.counselor || apt?.counselorId || apt?.doctor_id;
    return providerRatings[String(id || '')] || 0;
  };
  const socketRef = useRef(null);
  // Web MyAppointments "Rate Doctor" / "Rate Clinic": a completed doctor
  // appointment can rate the doctor and its clinic once each —
  // POST /api/appointments/:id/doctor-rating | clinic-rating { rating, review }.
  // The clinic's average shows on the doctor's Clinic Profile.
  const [ratingApt, setRatingApt] = useState(null);
  const [ratingKind, setRatingKind] = useState("doctor");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState("");
  const [ratingSuccess, setRatingSuccess] = useState(false);
  const openRating = (apt, kind) => {
    setRatingError("");
    setRatingSuccess(false);
    setRatingKind(kind);
    setRatingApt(apt);
  };
  const submitRating = async ({ rating, review }) => {
    const appointmentId = getAppointmentIdentity(ratingApt);
    if (ratingBusy || !appointmentId) return;
    const field = ratingKind === "clinic" ? "clinicRating" : "doctorRating";
    setRatingBusy(true);
    setRatingError("");
    try {
      const { data } = await axiosInstance.post(
        `/api/appointments/${encodeURIComponent(appointmentId)}/${ratingKind === "clinic" ? "clinic-rating" : "doctor-rating"}`,
        { rating, review: String(review || "").trim() },
        { timeout: 15000 },
      );
      const saved = data?.[field] || { stars: rating, review };
      setAppointments((rows) => rows.map((row) => (
        getAppointmentIdentity(row) === appointmentId ? { ...row, [field]: saved } : row
      )));
      // The thank-you screen closes itself (or on Done) via onDone.
      setRatingSuccess(true);
    } catch (err) {
      const status = err?.response?.status;
      // Already rated (e.g. from another device): mark it so the button locks.
      if (status === 409) {
        setAppointments((rows) => rows.map((row) => (
          getAppointmentIdentity(row) === appointmentId && !row[field] ? { ...row, [field]: { stars: rating } } : row
        )));
      }
      setRatingError(status === 404
        ? t('Rating is not available on the server yet. Please try again later.')
        : err?.response?.data?.error || err?.response?.data?.message || t('Rating could not be saved. Please try again.'));
    } finally {
      setRatingBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    axiosInstance.get('/api/auth/counsellors')
      .then((res) => {
        const list = res.data?.counsellors || res.data?.data || (Array.isArray(res.data) ? res.data : []);
        if (cancelled) return;
        // Saved walk-ins get the doctor's real name / photo from the directory.
        providerDirectoryRef.current = list;
        repairLocalWalkins(list).then((changed) => { if (changed && !cancelled) fetchAppointmentsRef.current?.(true); });
        setDoctorIds(new Set(list
          .filter((c) => String(c?.role || '').toLowerCase() === 'doctor')
          .map((c) => String(c._id || c.id))));
        // The appointment's own counselor object carries no rating, so the
        // cards read it from the directory instead.
        setProviderRatings(Object.fromEntries(list
          .map((c) => [String(c._id || c.id), Number(c.rating) || 0])
          .filter(([, rating]) => rating > 0)));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // Only a doctor appointment booked as a clinic visit drops the calls for the
  // live token queue; consultant appointments always keep video/voice/chat.
  const isDoctorClinicVisit = (apt) => isDoctorAppointment(apt, doctorIds) && isClinicVisitAppointment(apt);
  // The details sheet is a Modal, so it sits OUTSIDE the screen's SafeAreaView
  // and nothing was compensating for the device's bottom inset. On a phone with
  // gesture navigation the footer's Chat / Call row ran under the system bar.
  const sheetInsets = useSafeAreaInsets();

  // Live countdown to the session start while the details sheet is open.
  useEffect(() => {
    if (!showDetailsModal || !selectedApt?.date) return;
    console.log('📌 SELECTED APPOINTMENT (View Details opened):', JSON.stringify(selectedApt, null, 2));
    const target = new Date(selectedApt.date).getTime();
    const pad = (n) => String(n).padStart(2, "0");
    const tick = () => {
      const diff = target - Date.now();
      if (diff <= 0) {
        setCountdown("00:00:00");
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setCountdown(`${pad(h)}:${pad(m)}:${pad(s)}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [showDetailsModal, selectedApt]);

  // Tablet detection for responsive modal
  const isTablet = screenWidth >= 600;
  const sheetMaxHeight = Math.min(screenHeight * (isTablet ? 0.82 : 0.86), isTablet ? 720 : 680);
  const sheetScrollMaxHeight = Math.max(360, sheetMaxHeight - 90);

  // Show the last saved appointments at once (no loader); the fetch below then
  // replaces them and saves the new copy.
  const appointmentsFetchedRef = useRef(false);
  useEffect(() => {
    readScreenCache('patient-appointments').then((cached) => {
      if (!Array.isArray(cached) || appointmentsFetchedRef.current) return;
      setAppointments(cached);
      setLoadingAppointments(false);
    });
  }, []);

  const fetchAppointments = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoadingAppointments(true);
      const [response, localWalkins] = await Promise.all([
        axiosInstance.get('/api/appointments'),
        loadLocalWalkins(),
      ]);
      // The server matches appointments by email / phone, so an account made
      // again with the email of a deleted one got all the deleted account's
      // appointments (online ones and walk-ins). Nothing booked before this
      // account existed can be its own: those rows are left out.
      const accountCreatedMs = await readAccountCreatedMs();
      const rawApts = (Array.isArray(response.data) ? response.data : [])
        .filter((apt) => !bookedBeforeAccount(apt, accountCreatedMs));
      // A deleted consultant/doctor account leaves its appointments behind with
      // no professional record, so they rendered as a nameless placeholder card.
      // Walk-ins booked by QR are not in the server list, so the copies saved
      // on this device are added (see localWalkinAppointments).
      const apts = mergeLocalWalkins(
        rawApts.filter((apt) => !isProfessionalAccountDeleted(apt)),
        localWalkins,
      );
      appointmentsFetchedRef.current = true;
      setAppointments(apts);
      writeScreenCache('patient-appointments', apts);
    } catch (err) {
      // Keep whatever is on screen (the saved copy) instead of emptying it.
      console.error("Error fetching appointments:", err);
    } finally {
      setLoadingAppointments(false);
    }
  }, []);

  const loadMyFollowUps = useCallback(async () => {
    try {
      const rows = await fetchMyFollowUps();
      setMyFollowUps(rows);
      setFollowUpsError('');
    } catch (error) {
      setFollowUpsError(error?.response?.data?.message || error?.message || t('Follow-ups could not be loaded.'));
    } finally {
      setLoadingFollowUps(false);
    }
  }, [t]);

  const cancelAppointment = async (appointment) => {
    const appointmentId = getAppointmentIdentity(appointment);
    if (actionLoading || !appointmentId || !canCancelUserAppointment(appointment)) return;
    Alert.alert(t('Cancel appointment'), t('Cancel this appointment?'), [
      { text: t('Keep'), style: 'cancel' },
      {
        text: t('Cancel appointment'),
        style: 'destructive',
        onPress: async () => {
          setActionLoading(`cancel-${appointmentId}`);
          try {
            await axiosInstance.patch(`/api/appointments/${encodeURIComponent(appointmentId)}/cancel`, { source: 'online' });
            setAppointments((rows) => rows.map((row) => getAppointmentIdentity(row) === appointmentId
              ? { ...row, status: 'canceled', queue_status: 'canceled' } : row));
            setSelectedApt((current) => current && getAppointmentIdentity(current) === appointmentId
              ? { ...current, status: 'canceled', queue_status: 'canceled' } : current);
            setShowDetailsModal(false);
          } catch (error) {
            Alert.alert(t('Cancel appointment'), error?.response?.data?.message || t('Appointment could not be cancelled. Please try again.'));
            if (error?.response?.status === 409) await fetchAppointments(true);
          } finally {
            setActionLoading(null);
          }
        },
      },
    ]);
  };

  const submitEmergency = async (reason) => {
    const appointmentId = getAppointmentIdentity(emergencyAppointment);
    if (emergencyBusy || !appointmentId || reason.length < 10) return;
    setEmergencyBusy(true);
    setEmergencyError('');
    try {
      await axiosInstance.patch(`/api/appointments/${encodeURIComponent(appointmentId)}/emergency`, {
        reason,
        is_emergency: true,
      });
      setAppointments((rows) => rows.map((row) => getAppointmentIdentity(row) === appointmentId
        ? { ...row, priority: 'emergency', emergency_reason: reason, is_emergency: true } : row));
      setSelectedApt((current) => current && getAppointmentIdentity(current) === appointmentId
        ? { ...current, priority: 'emergency', emergency_reason: reason, is_emergency: true } : current);
      setEmergencyAppointment(null);
    } catch (error) {
      setEmergencyError(error?.response?.data?.message || error?.response?.data?.error || t('Emergency request could not be sent. Please try again.'));
    } finally {
      setEmergencyBusy(false);
    }
  };

  // A walk-in just booked from the QR scanner shows up straight away, with the
  // doctor's profile completed from the directory first.
  fetchAppointmentsRef.current = fetchAppointments;
  // Pull down on the list to reload it.
  const { refreshControl: appointmentsRefreshControl } = usePullToRefresh(
    () => Promise.all([fetchAppointments(true), loadMyFollowUps()]),
    { color: PATIENT.primary },
  );
  useEffect(() => onWalkinBooked(() => {
    repairLocalWalkins(providerDirectoryRef.current).finally(() => fetchAppointments(true));
  }), [fetchAppointments]);

  // Queue / appointment changes refresh at once; the timer is only a backup.
  useLiveRefresh(() => fetchAppointments(true), [
    'queueUpdated', 'appointment-updated', 'appointment-status-changed', 'appointment-cancelled',
  ]);
  useLiveRefresh(loadMyFollowUps, ['followups:updated'], 30000, 60000);

  useEffect(() => {
    const connectSocket = async () => {
      const token = (await AsyncStorage.getItem("token")) || (await AsyncStorage.getItem("accessToken"));
      const userId = await AsyncStorage.getItem("userId");
      if (!token) return;

      const unsubscribers = [];
      try {
        const socket = await socketService.connect();
        socketRef.current = socket;

        if (userId) socket.emit('join-user-room', { userId });

        const refresh = () => fetchAppointments();
        unsubscribers.push(await socketService.on('appointment-booked', refresh));
        unsubscribers.push(await socketService.on('appointment-updated', refresh));
        unsubscribers.push(await socketService.on('appointment-confirmed', refresh));
        unsubscribers.push(await socketService.on('appointment-cancelled', refresh));
        unsubscribers.push(await socketService.on('appointment-status-changed', refresh));
        unsubscribers.push(await socketService.on('appointment-call-initiated', refresh));
        unsubscribers.push(await socketService.on('appointment-status-updated', refresh));

        socketRef.current._unsubscribers = unsubscribers;
      } catch (err) {
        console.error('Failed to connect shared socket for appointments:', err);
      }
    };

    connectSocket();

    return () => {
      try {
        const unsub = socketRef.current?._unsubscribers || [];
        unsub.forEach(fn => { try { fn(); } catch {} });
      } catch (e) {}
      socketRef.current = null;
    };
  }, [fetchAppointments]);

  // Same rules as the web (appointmentFilters.js). An emergency request with
  // no time yet has no valid date, so a plain date check dropped it from both
  // Upcoming and Past — it stays in Upcoming until it's completed/cancelled.
  const nowMs = Date.now();
  const aptTimestamp = (apt) => Date.parse(apt?.date) || 0;
  const periodApts = appointments.filter((apt) => {
    const value = normalizeAptStatus(apt.status);
    const pendingEmergency = isUnscheduledEmergency(apt) && !TERMINAL_APT_STATUSES.has(value);
    if (activeTab === "Upcoming") return !TERMINAL_APT_STATUSES.has(value) && (pendingEmergency || aptTimestamp(apt) > nowMs);
    // Past is the visit history, so cancelled bookings stay out of it.
    if (activeTab === "Past") {
      const cancelled = value === "cancelled" || normalizeAptStatus(apt.queue_status || apt.queueStatus) === "cancelled";
      return !cancelled && (TERMINAL_APT_STATUSES.has(value) || (!pendingEmergency && aptTimestamp(apt) <= nowMs));
    }
    return true;
  }).sort((a, b) => (Date.parse(b.createdAt || b.created_at) || aptTimestamp(b)) - (Date.parse(a.createdAt || a.created_at) || aptTimestamp(a)));

  const normalizedAppointmentSearch = appointmentSearch.trim().toLowerCase();
  const displayApts = normalizedAppointmentSearch
    ? periodApts.filter((appointment) => {
      const provider = appointment?.counselor || appointment?.doctor || {};
      const appointmentDate = Number.isFinite(Date.parse(appointment?.date))
        ? new Date(appointment.date)
        : null;
      const searchValues = [
        getAppointmentIdentity(appointment),
        provider?.fullName,
        provider?.name,
        isDoctorAppointment(appointment, doctorIds) ? 'doctor' : 'consultant counselor',
        ...getSpecializationList(provider?.specialization),
        appointment?.status,
        appointment?.appointment_status,
        appointment?.queue_status,
        getAptConsultMode(appointment),
        getAptClinicName(appointment),
        appointment?.clinic?.address,
        appointment?.clinic?.location,
        appointment?.clinic_address,
        appointment?.location,
        appointment?.date,
        appointmentDate?.toLocaleDateString(displayLocale('en-US'), {
          weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
        }),
        appointmentDate?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        appointment?.token_number,
        appointment?.tokenNumber,
        appointment?.queue_token,
      ];
      return searchValues
        .filter((value) => value !== undefined && value !== null && value !== '')
        .join(' ')
        .toLowerCase()
        .includes(normalizedAppointmentSearch);
    })
    : periodApts;

  const appointmentProviderGroups = Object.values(displayApts.reduce((groups, appointment) => {
    const key = getProviderIdentity(appointment);
    if (!groups[key]) groups[key] = { key, latest: appointment, appointments: [] };
    groups[key].appointments.push(appointment);
    return groups;
  }, {}));
  const allProviderGroups = Object.values(appointments.reduce((groups, appointment) => {
    const key = getProviderIdentity(appointment);
    if (!groups[key]) groups[key] = { key, latest: appointment, appointments: [] };
    groups[key].appointments.push(appointment);
    return groups;
  }, {}));
  // A due/missed follow-up is itself relevant to Upcoming/Past. Keep that
  // doctor's card visible even when there is no appointment row in the tab.
  const providerGroups = [...appointmentProviderGroups];
  if (!normalizedAppointmentSearch && activeTab !== 'All') {
    const followUpDoctorIds = new Set(myFollowUps
      .filter((followUp) => followUpTab(followUp) === activeTab)
      .map((followUp) => String(followUp.doctorId || ''))
      .filter(Boolean));
    allProviderGroups.forEach((group) => {
      const sample = group.latest;
      const providerId = sample?.counselor?._id || sample?.counselor?.id
        || sample?.counselorId || sample?.doctorId;
      if (!followUpDoctorIds.has(String(providerId || ''))
        || providerGroups.some((current) => current.key === group.key)) return;
      providerGroups.push({
        ...group,
        appointments: [],
        totalAppointments: group.appointments.length,
      });
    });
  }
  // Keep the opened doctor available while switching All / Upcoming / Past,
  // even if that doctor has no appointment row in the newly selected tab.
  const selectedProviderForCurrentTab = providerGroups.find((group) => group.key === selectedProviderKey);
  const selectedProviderFallback = allProviderGroups.find((group) => group.key === selectedProviderKey);
  const selectedProvider = selectedProviderForCurrentTab || selectedProviderFallback || null;
  const selectedProviderExists = Boolean(selectedProvider);
  const selectedProviderSample = selectedProvider?.latest;
  const selectedProviderId = selectedProviderSample?.counselor?._id
    || selectedProviderSample?.counselor?.id
    || selectedProviderSample?.counselorId
    || selectedProviderSample?.doctorId;
  const selectedProviderName = selectedProviderSample?.counselor?.fullName
    || selectedProviderSample?.doctor?.fullName
    || '';
  const selectedProviderFollowUps = myFollowUps.filter((followUp) => {
    const sameDoctor = selectedProviderId
      ? String(followUp.doctorId || '') === String(selectedProviderId)
      : String(followUp.doctorName || '').trim().toLowerCase() === String(selectedProviderName).trim().toLowerCase();
    if (!sameDoctor) return false;
    return activeTab === 'All' || followUpTab(followUp) === activeTab;
  });
  const selectedProviderAppointmentsAll = selectedProviderForCurrentTab?.appointments || [];
  const selectedProviderAppointments = selectedProviderAppointmentsAll.filter((appointment) => {
    const key = getAppointmentDateKey(appointment);
    if (providerDate && key !== providerDate) return false;
    // Keys are YYYY-MM-DD, so plain string comparison orders them by date.
    if (providerRange.from && (!key || key < providerRange.from)) return false;
    if (providerRange.to && (!key || key > providerRange.to)) return false;
    if (providerStatus !== 'all' && getProviderAppointmentStatus(appointment) !== providerStatus) return false;
    return true;
  });
  const hasProviderDateFilter = Boolean(providerDate || providerRange.from || providerRange.to);
  const hasProviderFilters = Boolean(hasProviderDateFilter || providerStatus !== 'all');
  // Header menus list only what this provider's appointments actually contain.
  const providerDateOptions = [...new Set(selectedProviderAppointmentsAll.map(getAppointmentDateKey).filter(Boolean))]
    .sort()
    .reverse();
  const providerStatusOptions = PROVIDER_STATUS_FILTERS.filter((option) => option.key === 'all'
    || selectedProviderAppointmentsAll.some((appointment) => getProviderAppointmentStatus(appointment) === option.key));
  const formatProviderDateKey = (key) => dateKeyToDate(key)
    .toLocaleDateString(displayLocale('en-US'), { day: 'numeric', month: 'short', year: 'numeric' });
  // Plain comparisons: Hermes has no usable localeCompare.
  const sortedProviderAppointments = [...selectedProviderAppointments].sort((a, b) => {
    const direction = providerSort.dir === 'asc' ? 1 : -1;
    if (providerSort.column === 'status') {
      const first = getProviderAppointmentStatus(a);
      const second = getProviderAppointmentStatus(b);
      if (first !== second) return (first < second ? -1 : 1) * direction;
      return aptTimestamp(b) - aptTimestamp(a);
    }
    return (aptTimestamp(a) - aptTimestamp(b)) * direction;
  });
  const PROVIDER_PAGE_SIZE = providerPageSize;
  const PROVIDER_PAGE_SIZE_OPTIONS = [10, 20, 50];
  const providerTotal = sortedProviderAppointments.length;
  const providerPageCount = Math.max(1, Math.ceil(providerTotal / PROVIDER_PAGE_SIZE));
  const providerPageSafe = Math.min(providerPage, providerPageCount);
  const providerPageStart = (providerPageSafe - 1) * PROVIDER_PAGE_SIZE;
  const pagedProviderAppointments = sortedProviderAppointments.slice(providerPageStart, providerPageStart + PROVIDER_PAGE_SIZE);
  // 1 … 4 5 6 … 12: first, last and the pages around the current one.
  const providerPageItems = [...new Set([1, providerPageSafe - 1, providerPageSafe, providerPageSafe + 1, providerPageCount])]
    .filter((page) => page >= 1 && page <= providerPageCount)
    .sort((a, b) => a - b)
    .reduce((items, page) => {
      const previous = items[items.length - 1];
      if (typeof previous === 'number' && page - previous > 1) items.push(`gap-${page}`);
      items.push(page);
      return items;
    }, []);
  const aptScrollMax = Math.max(0, aptScroll.content - aptScroll.view);
  const aptScrollX = Math.min(Math.max(aptScroll.x, 0), aptScrollMax);
  const aptScrollAtEnd = aptScrollMax > 0 && aptScrollX >= aptScrollMax - 4;
  const providerMenuSortOptions = providerMenu === 'status'
    ? [{ dir: 'asc', label: 'Sort A to Z', icon: 'arrow-down' }, { dir: 'desc', label: 'Sort Z to A', icon: 'arrow-up' }]
    : [{ dir: 'desc', label: 'Newest first', icon: 'arrow-down' }, { dir: 'asc', label: 'Oldest first', icon: 'arrow-up' }];
  const providerMenuFilterOptions = providerMenu === 'status'
    ? providerStatusOptions.map((option) => ({ key: option.key, label: option.label, translate: true }))
    : [
      { key: '', label: 'All dates', translate: true },
      ...providerDateOptions.map((key) => ({ key, label: formatProviderDateKey(key), translate: false })),
    ];
  const providerMenuValue = providerMenu === 'status' ? providerStatus : providerDate;
  const selectProviderMenuFilter = (key) => {
    if (providerMenu === 'status') setProviderStatus(key);
    else setProviderDate(key);
    setProviderMenu(null);
  };

  // Calendar bounds: free browsing well around this provider's appointments —
  // 5 years back from the first one (or today) to the end of next year after
  // the last one (or today). Clamping to the first appointment day greyed out
  // every earlier date and the previous-month arrow.
  const providerToday = new Date();
  const providerFirstApt = providerDateOptions.length
    ? dateKeyToDate(providerDateOptions[providerDateOptions.length - 1])
    : providerToday;
  const providerPickerMaxRaw = providerDateOptions.length ? dateKeyToDate(providerDateOptions[0]) : providerToday;
  const providerPickerMin = new Date(
    Math.min(providerFirstApt.getFullYear(), providerToday.getFullYear()) - 5, 0, 1,
  );
  const providerPickerMax = new Date(
    Math.max(providerPickerMaxRaw.getFullYear(), providerToday.getFullYear()) + 1, 11, 31,
  );
  // From / To boxes show dd-mm-yyyy (placeholder until a date is picked).
  const formatRangeDateKey = (key) => {
    const [year, month, day] = String(key).split('-');
    return year && month && day ? `${day}-${month}-${year}` : '';
  };
  const clearProviderDateFilter = () => {
    setProviderDate('');
    setProviderRange({ from: '', to: '' });
  };
  const selectAppointmentPeriod = (tab) => {
    setActiveTab(tab);
    // Period filters belong to the provider list. Leaving a provider's detail
    // table selected made All / Upcoming / Past appear stuck until Back was
    // pressed manually.
    setSelectedProviderKey(null);
    setAppointmentSearch('');
    clearProviderDateFilter();
    setProviderStatus('all');
    setProviderStatusOpen(false);
    setProviderDatePicker(false);
    setProviderMenu(null);
    providerPickerChainRef.current = false;
  };
  const openProviderDatePicker = (mode) => {
    providerPickerChainRef.current = mode === 'from';
    setProviderMenu(null);
    setProviderDatePicker(mode);
  };
  const handleProviderDatePicked = (event, date) => {
    if (event?.type !== 'set' || !date) {
      providerPickerChainRef.current = false;
      return;
    }
    const key = pickerDateKey(date);
    if (providerDatePicker === 'single') {
      setProviderDate(key);
      setProviderRange({ from: '', to: '' });
    } else if (providerDatePicker === 'from') {
      setProviderDate('');
      setProviderRange((range) => ({ from: key, to: range.to && range.to >= key ? range.to : '' }));
    } else if (providerDatePicker === 'to') {
      setProviderDate('');
      setProviderRange((range) => ({ from: range.from && range.from <= key ? range.from : '', to: key }));
    }
  };
  const closeProviderDatePicker = () => {
    if (providerDatePicker === 'from' && providerPickerChainRef.current) {
      providerPickerChainRef.current = false;
      setProviderDatePicker('to');
      return;
    }
    setProviderDatePicker(false);
  };
  const providerPickerValue = providerDatePicker === 'single'
    ? (providerDate ? dateKeyToDate(providerDate) : providerPickerMaxRaw)
    : providerDatePicker === 'from'
      ? (providerRange.from ? dateKeyToDate(providerRange.from) : providerFirstApt)
      : (providerRange.to ? dateKeyToDate(providerRange.to) : providerPickerMaxRaw);
  const providerPickerMinForMode = providerDatePicker === 'to' && providerRange.from
    ? dateKeyToDate(providerRange.from)
    : providerPickerMin;

  const openProviderMenu = (column) => {
    const anchor = (column === 'status' ? providerStatusAnchorRef : providerDateHeaderRef).current;
    const optionCount = column === 'status' ? providerStatusOptions.length : 3;
    const menuWidth = Math.min(column === 'date' ? 270 : 230, screenWidth - 32);
    const menuHeight = (2 + Math.min(optionCount, 6)) * 44 + 34;
    if (!anchor?.measureInWindow) {
      setProviderMenu(column);
      return;
    }
    anchor.measureInWindow((x, y, width, height) => {
      const left = Math.min(Math.max(16, x), screenWidth - menuWidth - 16);
      const below = y + height + 4;
      const top = below + menuHeight <= screenHeight - 16 ? below : Math.max(16, y - menuHeight - 4);
      setProviderMenuPos({ left, top, width: menuWidth });
      setProviderMenu(column);
    });
  };

  useEffect(() => {
    if (selectedProviderKey && !selectedProviderExists) setSelectedProviderKey(null);
  }, [selectedProviderKey, selectedProviderExists]);

  const isCanceledStatus = (status) => status === "canceled" || status === "cancelled";

  const getStatusStyle = (status) => {
    if (status === "confirmed") return styles.aptStatusConfirmed;
    if (status === "completed") return styles.aptStatusCompleted;
    if (isCanceledStatus(status)) return styles.aptStatusCanceled;
    return styles.aptStatusPending;
  };

  const getStatusTextColor = (status) => {
    if (status === "confirmed") return PATIENT.primary;
    if (status === "completed") return PATIENT.primary;
    if (isCanceledStatus(status)) return "#B91C1C";
    return "#C2410C";
  };

  const getStatusIcon = (status) => {
    if (status === "confirmed") return "checkmark-circle";
    if (status === "completed") return "checkmark-done-circle";
    if (isCanceledStatus(status)) return "close-circle";
    return "time";
  };

  const getAvatarSrc = (apt) => {
    const photo = apt?.counselor?.profilePhoto;
    if (photo) {
      return typeof photo === "string" ? photo : photo.url;
    }

    const name = apt?.counselor?.fullName || "Counselor";
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0f172a&color=ffffff&bold=true`;
  };
  // Only a real uploaded photo opens full screen — not the generated initials.
  const getRealPhoto = (apt) => {
    const photo = apt?.counselor?.profilePhoto;
    return (typeof photo === "string" ? photo : photo?.url) || null;
  };
  const renderTappableAvatar = (apt, style) => {
    const photo = getRealPhoto(apt);
    return (
      <TouchableOpacity activeOpacity={0.8} disabled={!photo} onPress={() => setPhotoViewerUri(photo)} accessibilityLabel={t('View profile photo')}>
        <Image source={{ uri: getAvatarSrc(apt) }} style={style} />
      </TouchableOpacity>
    );
  };

  // ---- Derived values for the details sheet ----
  const aptDate = Number.isFinite(Date.parse(selectedApt?.date)) ? new Date(selectedApt.date) : null;
  const isToday = aptDate ? aptDate.toDateString() === new Date().toDateString() : false;
  const dayLabel = aptDate ? (isToday ? "Today" : aptDate.toLocaleDateString(displayLocale('en-US'), { weekday: "short" })) : "";
  const timeLabel = aptDate ? aptDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "-";
  const dateLabel = aptDate ? aptDate.toLocaleDateString(displayLocale('en-US'), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "-";
  const statusRaw = selectedApt?.status || "pending";
  const statusLower = String(statusRaw).toLowerCase().replace(/^canceled$/, 'cancelled');
  const statusCap = statusLower.charAt(0).toUpperCase() + statusLower.slice(1);
  const selectedIsClinicVisit = isDoctorClinicVisit(selectedApt);
  const modeLabel = selectedIsClinicVisit
    ? t('In-Clinic Visit')
    : selectedApt?.mode || selectedApt?.sessionType || "Video Call";
  const actualDurationMinutes = getActualDurationMinutes(selectedApt);
  const slotDurationMinutes = getScheduledDurationMinutes(selectedApt);
  const isCompletedApt = statusLower === 'completed';
  // Once it's done, show how long it actually ran; before that, show the slot
  // length the doctor gave. Never a hard-coded figure.
  const durationMinutes = isCompletedApt
    ? (actualDurationMinutes ?? slotDurationMinutes)
    : slotDurationMinutes;
  const durationLabel = formatDurationLabel(durationMinutes);
  const aptTime = aptDate?.getTime?.() ?? NaN;
  const hasValidAptTime = Number.isFinite(aptTime);
  const sessionHasStarted = hasValidAptTime && aptTime <= Date.now();
  // A clinic visit runs on the token queue, not the booked minute: the patient
  // can still be waiting after that time, so only a final status ends it.
  const isPast = TERMINAL_APT_STATUSES.has(normalizeAptStatus(statusLower))
    || (!selectedIsClinicVisit && sessionHasStarted && !isUnscheduledEmergency(selectedApt));
  const isJoinDisabled = !sessionHasStarted || statusLower === "completed" || statusLower === "canceled";
  // Real talk time for the "Session Completed" banner.
  const talkTimeLabel = formatDurationLabel(actualDurationMinutes ?? slotDurationMinutes);
  // Only claim "Ended" when a real end time exists; otherwise say what the time
  // actually is (the booked slot) instead of mislabelling it as the end.
  const actualEndDate = getActualEndDate(selectedApt);
  const endedTimeLabel = actualEndDate
    ? actualEndDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : timeLabel;

  // ---- Live token queue (clinic visits only) ----
  const clinicQueue = useClinicQueue(selectedApt, showDetailsModal && selectedIsClinicVisit && !isPast);
  const queueToken = clinicQueue.item?.token || {};
  const queueCurrent = clinicQueue.item?.current || {};
  const queueInfo = clinicQueue.item?.queue || {};
  const myTokenNo = queueToken.myToken ?? clinicQueue.fallbackToken;
  const queueStatusText = queueCurrent.isYourTurn
    ? t("It's your turn! Please go to the doctor's cabin.")
    : queueCurrent.doctorStatus === 'consulting'
      ? t('Doctor is consulting. Please wait for your token.')
      : queueCurrent.doctorStatus === 'paused' || queueCurrent.doctorStatus === 'break'
        ? t('Doctor is on a short break. The queue will resume soon.')
        : t('Consultation has not started yet.');
  // Live "your turn in" countdown (HH:MM:SS, ticks every second on server
  // time). The queue ETA moves as patients are seen, but a turn never comes
  // before the booked time, so the later of the two is counted down to.
  const queueEtaMs = Date.parse(queueInfo.estimatedTurnTime);
  const turnTargetMs = Math.max(
    hasValidAptTime ? aptTime : -Infinity,
    Number.isFinite(queueEtaMs) ? queueEtaMs : -Infinity,
  );
  const turnLeftSec = Number.isFinite(turnTargetMs)
    ? Math.max(0, Math.floor((turnTargetMs - clinicQueue.now) / 1000))
    : null;
  const turnCountdown = turnLeftSec == null
    ? '--:--:--'
    : [Math.floor(turnLeftSec / 3600), Math.floor((turnLeftSec % 3600) / 60), turnLeftSec % 60]
      .map((n) => String(n).padStart(2, '0')).join(':');
  // The countdown, "Est. wait" and "Expected turn" all read this one target
  // time, so the three never disagree (the booked time stays under BOOKED TIME).
  const turnTimeLabel = Number.isFinite(turnTargetMs)
    ? new Date(turnTargetMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '--';
  const queueWait = queueCurrent.isYourTurn
    ? t('Now')
    : turnLeftSec != null ? (turnLeftSec < 60 ? t('< 1 min') : formatWaitMinutes(turnLeftSec / 60)) : formatWaitMinutes(queueInfo.estimatedWaitMinutes);
  const turnCountdownLabel = queueCurrent.isYourTurn
    ? t("It's your turn now")
    : turnLeftSec === 0
      ? t('Your turn is coming up any moment')
      : t('Your turn in');
  const selectedSpecs = getSpecializationList(selectedApt?.counselor?.specialization);
  const clinicName = selectedApt?.clinic?.name || selectedApt?.clinic?.clinic_name
    || (typeof selectedApt?.clinic === 'string' ? selectedApt.clinic : '') || selectedApt?.clinic_name || '';

  return (
    <View style={styles.appointmentsRoot}>
      {/* Tabs + Filter bar */}
      <View style={styles.appointmentsTopBar}>
        <View style={styles.appointmentsTabRow}>
          {["All", "Upcoming", "Past"].map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => selectAppointmentPeriod(tab)}
              style={[styles.aptTabBtn, activeTab === tab && styles.aptTabBtnActive]}
            >
              {activeTab === tab && (
                <LinearGradient
                  colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFillObject}
                />
              )}
              <Text style={[styles.aptTabText, activeTab === tab && styles.aptTabTextActive]}>{t(tab)}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {!selectedProviderKey && (
          <View style={styles.appointmentSearchBox}>
            <Ionicons name="search-outline" size={19} color={PATIENT.textSecondary} />
            <TextInput
              value={appointmentSearch}
              onChangeText={setAppointmentSearch}
              placeholder={t('Search by name, status, date or mode')}
              placeholderTextColor="#94A3B8"
              style={styles.appointmentSearchInput}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {!!appointmentSearch && (
              <TouchableOpacity
                onPress={() => setAppointmentSearch('')}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('Clear search')}
              >
                <Ionicons name="close-circle" size={20} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.appointmentsList}
        showsVerticalScrollIndicator={false}
        refreshControl={appointmentsRefreshControl}
      >
        {loadingAppointments ? (
          <AppointmentsSkeleton />
        ) : displayApts.length === 0 ? (
          <View style={styles.appointmentEmptyCard}>
            <MaterialIcons name={normalizedAppointmentSearch ? "search-off" : "event-busy"} size={40} color="#A7E3BE" />
            <Text style={styles.appointmentEmptyTitle}>
              {normalizedAppointmentSearch ? t('No matching appointments') : t('No appointments found')}
            </Text>
            <Text style={styles.appointmentEmptySubtitle}>
              {normalizedAppointmentSearch
                ? t('Try another name, status, date, specialization or consultation mode.')
                : t('Try changing filters or book a new session with a consultant.')}
            </Text>
          </View>
        ) : (
          <>
          {selectedProviderKey && selectedProvider && (
            <View style={styles.providerHistoryHeader}>
              <TouchableOpacity style={styles.providerBackBtn} onPress={() => { setSelectedProviderKey(null); clearProviderDateFilter(); setProviderStatus('all'); setProviderStatusOpen(false); setProviderDatePicker(false); }}>
                <Ionicons name="arrow-back" size={17} color={PATIENT.primary} />
                <Text style={styles.providerBackText}>{t('Back to doctors & consultants')}</Text>
              </TouchableOpacity>
              <View style={styles.providerHistoryPerson}>
                {renderTappableAvatar(selectedProvider.latest, styles.providerHistoryAvatar)}
                <View style={{ flex: 1 }}>
                  <Text style={styles.providerHistoryName} numberOfLines={1}>{selectedProvider.latest?.counselor?.fullName || t('Provider unavailable')}</Text>
                  <Text style={styles.providerHistoryMeta}>
                    {hasProviderFilters ? `${selectedProviderAppointments.length} of ${selectedProviderAppointmentsAll.length}` : selectedProviderAppointments.length}{' '}
                    {(hasProviderFilters ? selectedProviderAppointmentsAll.length : selectedProviderAppointments.length) === 1 ? t('appointment') : t('appointments')}
                  </Text>
                </View>
              </View>
              {isDoctorAppointment(selectedProvider.latest, doctorIds) && (
                <ProviderFollowUpsCard
                  doctor={selectedProvider.latest?.counselor || selectedProvider.latest?.doctor}
                  items={selectedProviderFollowUps}
                  loading={loadingFollowUps}
                  error={followUpsError}
                  period={activeTab}
                  onRetry={loadMyFollowUps}
                  onAppointmentBooked={() => Promise.all([fetchAppointments(true), loadMyFollowUps()])}
                />
              )}
            </View>
          )}
          {!selectedProviderKey ? providerGroups.map((provider) => {
            const sample = provider.latest;
            const name = sample?.counselor?.fullName || t('Provider unavailable');
            const completed = provider.appointments.filter((appointment) => String(appointment.status).toLowerCase() === 'completed').length;
            const appointmentCount = provider.totalAppointments ?? provider.appointments.length;
            const providerIsDoctor = isDoctorAppointment(sample, doctorIds);
            return (
              <View key={provider.key} style={styles.providerCard}>
                <TouchableOpacity
                  style={styles.providerCardMain}
                  onPress={() => { setAppointmentSearch(''); clearProviderDateFilter(); setProviderStatus('all'); setProviderStatusOpen(false); setProviderDatePicker(false); setSelectedProviderKey(provider.key); }}
                  activeOpacity={0.85}
                >
                  {renderTappableAvatar(sample, styles.providerCardAvatar)}
                  <View style={styles.providerCardBody}>
                    <View style={styles.providerNameRow}>
                      <Text style={[styles.providerCardName, styles.providerNameText]} numberOfLines={1}>{name}</Text>
                      {!!sample?.counselor && <RoleBadge doctor={providerIsDoctor} t={t} />}
                    </View>
                    <Text style={styles.providerCardSpec} numberOfLines={1}>
                      {getSpecializationList(sample?.counselor?.specialization).join(', ') || t('Medical specialist')}
                    </Text>
                    <View style={styles.providerCardStats}>
                      <Text style={styles.providerCardStat}>{appointmentCount} {appointmentCount === 1 ? t('appointment') : t('appointments')}</Text>
                      <Text style={styles.providerCardStat}>{completed} {t('completed')}</Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={PATIENT.primary} />
                </TouchableOpacity>
              </View>
            );
          }) : (
            <>
            <View style={styles.aptTable}>
              {hasProviderFilters && (
                <View style={styles.aptTableFilterBar}>
                  <Text style={styles.aptTableFilterText} numberOfLines={1}>
                    {`${selectedProviderAppointments.length} / ${selectedProviderAppointmentsAll.length}`} {t('shown')}
                  </Text>
                  <TouchableOpacity
                    onPress={() => { clearProviderDateFilter(); setProviderStatus('all'); }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={t('Clear filters')}
                  >
                    <Text style={styles.providerClearFiltersText}>{t('Clear filters')}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {/* Wide table, scrolled sideways like the web appointment list. */}
              <ScrollView
                horizontal
                nestedScrollEnabled
                showsHorizontalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(event) => {
                  const x = event.nativeEvent.contentOffset.x;
                  setAptScroll((current) => ({ ...current, x }));
                }}
                onContentSizeChange={(width) => setAptScroll((current) => (current.content === width ? current : { ...current, content: width }))}
                onLayout={(event) => {
                  const width = event.nativeEvent.layout.width;
                  setAptScroll((current) => (current.view === width ? current : { ...current, view: width }));
                }}
              >
                <View>
                  <View style={styles.aptTableHeader}>
                    <View style={[styles.aptTableHeadCell, styles.aptColSerial]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>#</Text>
                    </View>
                    <TouchableOpacity
                      ref={providerDateHeaderRef}
                      style={[styles.aptTableHeadCell, styles.aptColDate]}
                      onPress={() => openProviderMenu('date')}
                      accessibilityRole="button"
                      accessibilityLabel={t('Sort or filter by date')}
                    >
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Date')}</Text>
                      <View style={styles.aptTableArrow}>
                        <Ionicons name={hasProviderDateFilter ? 'funnel' : 'caret-down'} size={10} color={PATIENT.primary} />
                      </View>
                    </TouchableOpacity>
                    <View style={[styles.aptTableHeadCell, styles.aptColTime]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Time')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColToken]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Token')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColType]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Type')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColClinic]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Clinic')}</Text>
                    </View>
                    <TouchableOpacity
                      ref={providerStatusAnchorRef}
                      style={[styles.aptTableHeadCell, styles.aptColStatus]}
                      onPress={() => openProviderMenu('status')}
                      accessibilityRole="button"
                      accessibilityLabel={t('Sort or filter by status')}
                    >
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Status')}</Text>
                      <View style={styles.aptTableArrow}>
                        <Ionicons name={providerStatus !== 'all' ? 'funnel' : 'caret-down'} size={10} color={PATIENT.primary} />
                      </View>
                    </TouchableOpacity>
                    <View style={[styles.aptTableHeadCell, styles.aptColVitals]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Vitals')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColReview]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Doctor Review')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColReview]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Clinic Review')}</Text>
                    </View>
                    <View style={[styles.aptTableHeadCell, styles.aptColActions, styles.aptTableLastCell]}>
                      <Text style={styles.aptTableHeadText} numberOfLines={1}>{t('Actions')}</Text>
                    </View>
                  </View>
                  {pagedProviderAppointments.map((apt, rowIndex) => {
                    const aptStatus = String(apt.status || 'pending').toLowerCase();
                    const doctorAppointment = isDoctorAppointment(apt, doctorIds);
                    // A walk-in saved on this device has no /api/appointments record, so
                    // cancel / emergency (which call that API) are not offered for it.
                    const doctorActionable = doctorAppointment && !apt.isLocalWalkin
                      && !TERMINAL_APT_STATUSES.has(normalizeAptStatus(aptStatus));
                    const aptHasDate = Number.isFinite(Date.parse(apt.date));
                    const aptDateObj = aptHasDate ? new Date(apt.date) : null;
                    const aptToken = apt?.token_number ?? apt?.tokenNumber ?? apt?.queue_token ?? apt?.token;
                    const aptMode = getAptConsultMode(apt);
                    const aptType = isClinicVisitAppointment(apt)
                      ? t('Clinic visit')
                      : /video/.test(aptMode) ? t('Video')
                        : /voice|audio/.test(aptMode) ? t('Voice')
                          : /chat/.test(aptMode) ? t('Chat') : t('Online');
                    // Given rating as a small badge: the number and one star ("5 ★").
                    const ratingStars = (rated) => {
                      const raw = typeof rated === 'object' && rated !== null
                        ? (rated.stars ?? rated.rating ?? rated.value)
                        : rated;
                      const value = Math.max(0, Math.min(5, Math.round(Number(raw) || 0)));
                      return (
                        <View style={styles.aptTableStars} accessible accessibilityLabel={`${value} / 5`}>
                          <Text translate={false} style={styles.aptTableRatedText}>{value}</Text>
                          <Ionicons name="star" size={13} color="#D97706" />
                        </View>
                      );
                    };
                    const openDetails = () => { setSelectedApt(apt); setShowDetailsModal(true); };
                    return (
                      <TouchableOpacity
                        key={apt._id}
                        style={[styles.aptTableRow, styles.aptTableRowMain]}
                        activeOpacity={0.85}
                        onPress={openDetails}
                        accessibilityRole="button"
                      >
                        <View style={[styles.aptTableCell, styles.aptColSerial]}>
                          <Text translate={false} style={styles.aptTableSerialText}>{providerPageStart + rowIndex + 1}</Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColDate]}>
                          <Text style={styles.aptTableCellText} numberOfLines={1}>
                            {aptDateObj
                              ? aptDateObj.toLocaleDateString(displayLocale('en-US'), { day: '2-digit', month: 'short', year: 'numeric' })
                              : t('Emergency')}
                          </Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColTime]}>
                          <Text style={styles.aptTableCellText} numberOfLines={1}>
                            {isUnscheduledEmergency(apt) || !aptHasDate
                              ? '—'
                              : new Date(apt.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColToken]}>
                          <Text translate={false} style={styles.aptTableCellText} numberOfLines={1}>
                            {aptToken !== undefined && aptToken !== null && aptToken !== '' ? String(aptToken) : '—'}
                          </Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColType]}>
                          <Text style={styles.aptTableCellText} numberOfLines={1}>{aptType}</Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColClinic]}>
                          <Text translate={false} style={styles.aptTableCellText} numberOfLines={1}>
                            {getAptClinicName(apt) || '—'}
                          </Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColStatus]}>
                          <View style={[styles.aptTableStatusDot, { backgroundColor: getStatusTextColor(aptStatus) }]} />
                          <Text style={[styles.aptTableStatusText, { color: getStatusTextColor(aptStatus) }]} numberOfLines={1}>
                            {aptStatus}
                          </Text>
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColVitals]}>
                          {hasAppointmentVitals(apt) ? (
                            <TouchableOpacity style={styles.aptTableLinkBtn} onPress={() => setVitalsApt(apt)} accessibilityRole="button" accessibilityLabel="View Vitals">
                              <Ionicons name="pulse-outline" size={14} color={PATIENT.primary} />
                              <Text style={styles.aptTableLinkText}>{t('View')}</Text>
                            </TouchableOpacity>
                          ) : (
                            <Text style={styles.aptTableMutedText} numberOfLines={1}>{t('Not recorded')}</Text>
                          )}
                        </View>
                        {/* Review cells only show a rating that was given; otherwise "—". */}
                        <View style={[styles.aptTableCell, styles.aptColReview]}>
                          {apt.doctorRating
                            ? ratingStars(apt.doctorRating)
                            : <Text translate={false} style={styles.aptTableMutedText}>{'—'}</Text>}
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColReview]}>
                          {apt.clinicRating
                            ? ratingStars(apt.clinicRating)
                            : <Text translate={false} style={styles.aptTableMutedText}>{'—'}</Text>}
                        </View>
                        <View style={[styles.aptTableCell, styles.aptColActions, styles.aptTableLastCell]}>
                          <TouchableOpacity style={styles.aptTableActionBtn} onPress={openDetails} accessibilityRole="button">
                            <Ionicons name="eye-outline" size={14} color={PATIENT.primary} />
                            <Text style={styles.aptTableLinkText}>{t('Details')}</Text>
                          </TouchableOpacity>
                          {doctorActionable && canCancelUserAppointment(apt) && (
                            <TouchableOpacity
                              style={[styles.aptTableActionBtn, styles.aptTableActionDanger, actionLoading && styles.actionDisabled]}
                              onPress={() => cancelAppointment(apt)}
                              disabled={Boolean(actionLoading)}
                              accessibilityRole="button"
                            >
                              <Ionicons name="close-circle-outline" size={14} color="#B42318" />
                              <Text style={styles.aptTableDangerText}>
                                {actionLoading === `cancel-${getAppointmentIdentity(apt)}` ? t('Cancelling...') : t('Cancel')}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {doctorActionable && (
                            <TouchableOpacity
                              style={[styles.aptTableActionBtn, styles.aptTableActionDanger]}
                              onPress={() => { setEmergencyError(''); setEmergencyAppointment(apt); }}
                              disabled={isEmergencyAppointment(apt) || Boolean(actionLoading)}
                              accessibilityRole="button"
                            >
                              <Ionicons name={isEmergencyAppointment(apt) ? 'checkmark-circle' : 'warning-outline'} size={14} color="#B42318" />
                              <Text style={styles.aptTableDangerText}>
                                {isEmergencyAppointment(apt) ? t('Emergency sent') : t('Emergency')}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
              {/* Shows there is more to the right, and how far along it is. */}
              {aptScrollMax > 4 && (
                <View style={styles.aptScrollHint}>
                  <View style={styles.aptScrollTrack}>
                    <View
                      style={[
                        styles.aptScrollThumb,
                        {
                          width: `${(aptScroll.view / aptScroll.content) * 100}%`,
                          left: `${(aptScrollX / aptScroll.content) * 100}%`,
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.aptScrollHintLabel}>
                    {aptScrollAtEnd && <Ionicons name="arrow-back" size={13} color={PATIENT.primary} />}
                    <Text style={styles.aptScrollHintText}>{aptScrollAtEnd ? t('Swipe back') : t('Swipe for more')}</Text>
                    {!aptScrollAtEnd && <Ionicons name="arrow-forward" size={13} color={PATIENT.primary} />}
                  </View>
                </View>
              )}
              {providerTotal > 0 && (
                <View style={styles.aptPager}>
                  <Text translate={false} style={styles.aptPagerInfo} numberOfLines={1}>
                    {`${providerPageStart + 1}–${Math.min(providerPageStart + PROVIDER_PAGE_SIZE, providerTotal)} ${t('of')} ${providerTotal}`}
                  </Text>
                  {providerPageCount > 1 && (
                    <View style={styles.aptPagerControls}>
                      <TouchableOpacity
                        style={[styles.aptPagerBtn, providerPageSafe === 1 && styles.aptPagerBtnDisabled]}
                        onPress={() => setProviderPage(providerPageSafe - 1)}
                        disabled={providerPageSafe === 1}
                        accessibilityRole="button"
                        accessibilityLabel={t('Previous page')}
                      >
                        <Ionicons name="chevron-back" size={16} color={providerPageSafe === 1 ? '#CBD5E1' : '#334155'} />
                      </TouchableOpacity>
                      {providerPageItems.map((item) => (typeof item === 'number' ? (
                        <TouchableOpacity
                          key={item}
                          style={[styles.aptPagerBtn, item === providerPageSafe && styles.aptPagerBtnActive]}
                          onPress={() => setProviderPage(item)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: item === providerPageSafe }}
                        >
                          <Text translate={false} style={[styles.aptPagerBtnText, item === providerPageSafe && styles.aptPagerBtnTextActive]}>{item}</Text>
                        </TouchableOpacity>
                      ) : (
                        <Text key={item} translate={false} style={styles.aptPagerGap}>{'…'}</Text>
                      )))}
                      <TouchableOpacity
                        style={[styles.aptPagerBtn, providerPageSafe === providerPageCount && styles.aptPagerBtnDisabled]}
                        onPress={() => setProviderPage(providerPageSafe + 1)}
                        disabled={providerPageSafe === providerPageCount}
                        accessibilityRole="button"
                        accessibilityLabel={t('Next page')}
                      >
                        <Ionicons name="chevron-forward" size={16} color={providerPageSafe === providerPageCount ? '#CBD5E1' : '#334155'} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
              {/* Page size: only worth offering once there is more than one small page. */}
              {providerTotal > PROVIDER_PAGE_SIZE_OPTIONS[0] && (
                <View style={styles.aptPageSizeRow}>
                  <Text style={styles.aptPageSizeLabel}>{t('Rows per page')}</Text>
                  <View style={styles.aptPagerControls}>
                    {PROVIDER_PAGE_SIZE_OPTIONS.map((size) => {
                      const active = size === providerPageSize;
                      return (
                        <TouchableOpacity
                          key={size}
                          style={[styles.aptPagerBtn, active && styles.aptPagerBtnActive]}
                          onPress={() => setProviderPageSize(size)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`${size} ${t('Rows per page')}`}
                        >
                          <Text translate={false} style={[styles.aptPagerBtnText, active && styles.aptPagerBtnTextActive]}>{size}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
            {sortedProviderAppointments.length === 0 && (
              <View style={styles.appointmentEmptyCard}>
                <MaterialIcons name="event-busy" size={40} color="#A7E3BE" />
                <Text style={styles.appointmentEmptyTitle}>{t('No appointments match these filters')}</Text>
                <Text style={styles.appointmentEmptySubtitle}>{t('Choose another date or status, or clear the filters.')}</Text>
                <TouchableOpacity style={styles.providerDateEmptyClear} onPress={() => { clearProviderDateFilter(); setProviderStatus('all'); }}>
                  <Text style={styles.providerDateEmptyClearText}>{t('Clear filters')}</Text>
                </TouchableOpacity>
              </View>
            )}
            </>
          )}
          <Modal
            visible={Boolean(providerMenu)}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={() => setProviderMenu(null)}
          >
            <Pressable style={styles.providerStatusOverlay} onPress={() => setProviderMenu(null)}>
              <Pressable
                style={[styles.providerStatusDropdown, providerMenuPos]}
                onPress={(event) => event.stopPropagation()}
              >
                {providerMenu === 'date' ? (
                  <>
                    <TouchableOpacity
                      style={[styles.providerStatusOption, !hasProviderDateFilter && styles.providerStatusOptionActive]}
                      onPress={() => { clearProviderDateFilter(); setProviderMenu(null); }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !hasProviderDateFilter }}
                    >
                      <View style={styles.aptMenuSortLabel}>
                        <Ionicons name="albums-outline" size={15} color={!hasProviderDateFilter ? PATIENT.primary : PATIENT.textSecondary} />
                        <Text style={[styles.providerStatusOptionText, !hasProviderDateFilter && styles.providerStatusOptionTextActive]}>{t('All dates')}</Text>
                      </View>
                      {!hasProviderDateFilter && <Ionicons name="checkmark" size={19} color={PATIENT.primary} />}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.providerStatusOption, !!providerDate && styles.providerStatusOptionActive]}
                      onPress={() => openProviderDatePicker('single')}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !!providerDate }}
                    >
                      <View style={[styles.aptMenuSortLabel, styles.aptMenuDateLabel]}>
                        <Ionicons name="calendar-outline" size={15} color={providerDate ? PATIENT.primary : PATIENT.textSecondary} />
                        <Text style={[styles.providerStatusOptionText, !!providerDate && styles.providerStatusOptionTextActive]}>{t('Select date')}</Text>
                      </View>
                      {providerDate ? (
                        <Text translate={false} style={styles.aptMenuDateValue} numberOfLines={1}>{formatProviderDateKey(providerDate)}</Text>
                      ) : (
                        <Ionicons name="chevron-forward" size={16} color={PATIENT.textSecondary} />
                      )}
                    </TouchableOpacity>
                    <View style={styles.aptMenuDivider} />
                    <Text style={styles.aptMenuSectionLabel}>{t('Date range')}</Text>
                    <View style={styles.aptRangeRow}>
                      <TouchableOpacity
                        style={[styles.aptRangeField, !!providerRange.from && styles.aptRangeFieldActive]}
                        onPress={() => openProviderDatePicker('from')}
                        accessibilityRole="button"
                        accessibilityLabel={t('From date')}
                      >
                        <Text style={styles.aptRangeFieldLabel}>{t('From')}</Text>
                        <Text
                          translate={false}
                          style={[styles.aptRangeFieldValue, !providerRange.from && styles.aptRangeFieldPlaceholder]}
                          numberOfLines={1}
                        >
                          {providerRange.from ? formatRangeDateKey(providerRange.from) : 'dd-mm-yyyy'}
                        </Text>
                      </TouchableOpacity>
                      <Ionicons name="arrow-forward" size={14} color={PATIENT.textSecondary} />
                      <TouchableOpacity
                        style={[styles.aptRangeField, !!providerRange.to && styles.aptRangeFieldActive]}
                        onPress={() => openProviderDatePicker('to')}
                        accessibilityRole="button"
                        accessibilityLabel={t('To date')}
                      >
                        <Text style={styles.aptRangeFieldLabel}>{t('To')}</Text>
                        <Text
                          translate={false}
                          style={[styles.aptRangeFieldValue, !providerRange.to && styles.aptRangeFieldPlaceholder]}
                          numberOfLines={1}
                        >
                          {providerRange.to ? formatRangeDateKey(providerRange.to) : 'dd-mm-yyyy'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                <>
                {providerMenuSortOptions.map((option) => {
                  const active = providerSort.column === providerMenu && providerSort.dir === option.dir;
                  return (
                    <TouchableOpacity
                      key={option.dir}
                      style={[styles.providerStatusOption, active && styles.providerStatusOptionActive]}
                      onPress={() => { setProviderSort({ column: providerMenu, dir: option.dir }); setProviderMenu(null); }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <View style={styles.aptMenuSortLabel}>
                        <Ionicons name={option.icon} size={15} color={active ? PATIENT.primary : PATIENT.textSecondary} />
                        <Text style={[styles.providerStatusOptionText, active && styles.providerStatusOptionTextActive]}>{t(option.label)}</Text>
                      </View>
                      {active && <Ionicons name="checkmark" size={19} color={PATIENT.primary} />}
                    </TouchableOpacity>
                  );
                })}
                <View style={styles.aptMenuDivider} />
                <Text style={styles.aptMenuSectionLabel}>{t('Filter')}</Text>
                <ScrollView style={styles.aptMenuFilterList} showsVerticalScrollIndicator nestedScrollEnabled>
                  {providerMenuFilterOptions.map((option) => {
                    const active = providerMenuValue === option.key;
                    return (
                      <TouchableOpacity
                        key={option.key || 'all'}
                        style={[styles.providerStatusOption, active && styles.providerStatusOptionActive]}
                        onPress={() => selectProviderMenuFilter(option.key)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text
                          translate={option.translate ? undefined : false}
                          style={[styles.providerStatusOptionText, active && styles.providerStatusOptionTextActive]}
                        >
                          {option.translate ? t(option.label) : option.label}
                        </Text>
                        {active && <Ionicons name="checkmark" size={19} color={PATIENT.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                </>
                )}
              </Pressable>
            </Pressable>
          </Modal>
          {/* Calendar for the date filter (one day, or From then To). */}
          {providerDatePicker ? (
            <DateOfBirthPicker
              key={providerDatePicker}
              title={providerDatePicker === 'from' ? 'From date' : providerDatePicker === 'to' ? 'To date' : 'Select date'}
              value={providerPickerValue}
              minimumDate={providerPickerMinForMode}
              maximumDate={providerPickerMax}
              accentColor={PATIENT.primary}
              onChange={handleProviderDatePicked}
              onClose={closeProviderDatePicker}
            />
          ) : null}
          </>
        )}
      </ScrollView>

      {ratingApt && (
        <RatingModal
          key={`${ratingKind}-${getAppointmentIdentity(ratingApt)}`}
          visible
          professionalType={ratingKind}
          counselorName={ratingKind === 'clinic'
            ? getAptClinicName(ratingApt) || t('this clinic')
            : ratingApt?.counselor?.fullName || ratingApt?.counselor?.name || ratingApt?.doctor?.fullName || ratingApt?.doctor?.name || t('your doctor')}
          counselorPhoto={ratingKind === 'clinic' ? null : ratingApt?.counselor?.profilePhoto || ratingApt?.doctor?.profilePhoto}
          submitting={ratingBusy}
          success={ratingSuccess}
          error={ratingError}
          onSubmit={submitRating}
          onClose={() => { if (!ratingBusy) setRatingApt(null); }}
          onDone={() => setRatingApt(null)}
        />
      )}

      <PatientEmergencyModal
        visible={Boolean(emergencyAppointment)}
        appointment={emergencyAppointment}
        busy={emergencyBusy}
        error={emergencyError}
        onClose={() => { if (!emergencyBusy) setEmergencyAppointment(null); }}
        onSubmit={submitEmergency}
      />

      <AppointmentVitalsSheet
        appointment={vitalsApt}
        doctorName={vitalsApt ? counselorDisplayName(vitalsApt) : ''}
        clinicName={vitalsApt?.clinic?.name || vitalsApt?.clinic?.clinic_name
          || (typeof vitalsApt?.clinic === 'string' ? vitalsApt.clinic : '') || vitalsApt?.clinic_name || ''}
        onClose={() => setVitalsApt(null)}
      />

      <Modal statusBarTranslucent navigationBarTranslucent
        transparent={true}
        visible={showDetailsModal}
        animationType="slide"
        onRequestClose={() => setShowDetailsModal(false)}
      >
        <View style={sheetStyles.overlay}>
          <View style={[sheetStyles.backdrop, { paddingTop: Math.max(sheetInsets.top, 24) }]}>
            <TouchableWithoutFeedback onPress={() => setShowDetailsModal(false)}>
              <View style={{ flex: 1 }} />
            </TouchableWithoutFeedback>
          </View>

          <View style={[sheetStyles.sheet, { maxHeight: sheetMaxHeight }]}>
            <View style={sheetStyles.grabber} />

            {/* Header */}
            <View style={sheetStyles.header}>
              <View style={{ flex: 1 }}>
                <Text style={sheetStyles.title}>{t('Appointment Details')}</Text>
                <Text style={sheetStyles.subtitle}>{t('View your session information')}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowDetailsModal(false)}
                style={sheetStyles.closeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialIcons name="close" size={20} color="#334155" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={[sheetStyles.scrollView, { maxHeight: sheetScrollMaxHeight }]}
              contentContainerStyle={[
                sheetStyles.scroll,
                { paddingBottom: Math.max(sheetInsets.bottom, 12) + 12 },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              bounces={false}
            >
              {/* Counselor card */}
              <View style={sheetStyles.docCard}>
                {renderTappableAvatar(selectedApt, sheetStyles.docAvatar)}
                <View style={{ flex: 1 }}>
                  <View style={sheetStyles.docNameRow}>
                    <Text style={sheetStyles.docName} numberOfLines={1}>
                      {counselorDisplayName(selectedApt)}
                    </Text>
                  </View>
                  {/* Every specialization as its own chip, wrapping as needed. */}
                  {selectedSpecs.length ? (
                    <View style={sheetStyles.docSpecChips}>
                      {selectedSpecs.map((spec) => (
                        <View key={spec} style={sheetStyles.docSpecChip}>
                          <Text style={sheetStyles.docSpecChipText} numberOfLines={1}>{spec}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={sheetStyles.docSpec} numberOfLines={1}>{t('Mental Wellness Specialist')}</Text>
                  )}
                  <View style={sheetStyles.docMetaRow}>
                    {!!formatExperience(selectedApt?.counselor?.experience) && (
                      <>
                        <Ionicons name="briefcase-outline" size={12} color={PATIENT.textSecondary} />
                        <Text style={sheetStyles.docMetaText}>
                          {formatExperience(selectedApt?.counselor?.experience)}
                        </Text>
                      </>
                    )}
                    {providerRatingOf(selectedApt) > 0 && (
                      <View
                        style={[
                          styles.ratingPill,
                          !formatExperience(selectedApt?.counselor?.experience) && styles.newRatingBadgeFirst,
                        ]}
                      >
                        <Ionicons name="star" size={11} color="#F59E0B" />
                        <Text style={styles.ratingPillText}>{providerRatingOf(selectedApt).toFixed(1)}</Text>
                      </View>
                    )}
                  </View>
                </View>
                <View style={sheetStyles.confirmPill}>
                  <View style={sheetStyles.confirmDot} />
                  <Text style={sheetStyles.confirmText}>{statusCap}</Text>
                </View>
              </View>

              {/* Live token queue (clinic visit) OR Countdown banner (upcoming)
                  OR Session summary (past) */}
              {!isPast && selectedIsClinicVisit ? (
                <View style={sheetStyles.queueCard}>
                  {/* Token, turn countdown and turn time on one row. */}
                  <View style={sheetStyles.queueCountdownRow}>
                    <LinearGradient
                      colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
                      style={sheetStyles.queueTokenTile}
                    >
                      <Text style={sheetStyles.queueTokenTileLabel}>{t('TOKEN')}</Text>
                      <Text translate={false} style={sheetStyles.queueTokenTileValue} numberOfLines={1} adjustsFontSizeToFit>
                        {myTokenNo != null ? `#${myTokenNo}` : '--'}
                      </Text>
                    </LinearGradient>
                    <View style={{ flex: 1 }}>
                      <Text style={sheetStyles.countLabel}>{turnCountdownLabel}</Text>
                      <Text style={sheetStyles.countValue}>
                        {queueCurrent.isYourTurn ? '00:00:00' : turnCountdown}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={sheetStyles.countDay}>{dayLabel}</Text>
                      <Text style={sheetStyles.countTime}>{turnTimeLabel}</Text>
                    </View>
                  </View>

                  <View style={[sheetStyles.queueStatusRow, queueCurrent.isYourTurn && sheetStyles.queueStatusRowTurn]}>
                    {clinicQueue.loading && !clinicQueue.item ? (
                      <ActivityIndicator size="small" color={PATIENT.primary} />
                    ) : (
                      <Ionicons
                        name={queueCurrent.isYourTurn ? 'notifications' : 'hourglass-outline'}
                        size={16}
                        color={queueCurrent.isYourTurn ? '#ffffff' : PATIENT.primary}
                      />
                    )}
                    <Text style={[sheetStyles.queueStatusText, queueCurrent.isYourTurn && sheetStyles.queueStatusTextTurn]}>
                      {clinicQueue.loading && !clinicQueue.item ? t('Loading live queue...') : queueStatusText}
                    </Text>
                  </View>

                  <View style={sheetStyles.queueStatsRow}>
                    <View style={sheetStyles.queueStat}>
                      <Text style={sheetStyles.queueStatValue}>{showQueueValue(queueInfo.patientsAhead)}</Text>
                      <Text style={sheetStyles.queueStatLabel}>{t('People ahead')}</Text>
                    </View>
                    <View style={sheetStyles.queueStat}>
                      <Text style={sheetStyles.queueStatValue}>{queueWait}</Text>
                      <Text style={sheetStyles.queueStatLabel}>{t('Est. wait')}</Text>
                    </View>
                    <View style={sheetStyles.queueStat}>
                      <Text style={sheetStyles.queueStatValue}>{queueCurrent.isYourTurn ? t('Now') : turnTimeLabel}</Text>
                      <Text style={sheetStyles.queueStatLabel}>{t('Expected turn')}</Text>
                    </View>
                  </View>

                  {!clinicQueue.loading && !clinicQueue.item && (
                    <Text style={sheetStyles.queueNote}>
                      {t('Live queue starts on your appointment day once the clinic opens.')}
                    </Text>
                  )}
                  {!!clinicName && (
                    <View style={sheetStyles.queueClinicRow}>
                      <Ionicons name="business-outline" size={13} color="#64748b" />
                      <Text style={sheetStyles.queueClinicText} numberOfLines={1}>{clinicName}</Text>
                    </View>
                  )}
                </View>
              ) : !isPast ? (
                <View style={sheetStyles.countBanner}>
                  <LinearGradient
                    colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
                    style={sheetStyles.countIcon}
                  >
                    <Ionicons name="time-outline" size={22} color="#ffffff" />
                  </LinearGradient>
                  <View style={{ flex: 1 }}>
                    <Text style={sheetStyles.countLabel}>{t('Session starts in')}</Text>
                    <Text style={sheetStyles.countValue}>{countdown || "--:--:--"}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={sheetStyles.countDay}>{dayLabel}</Text>
                    <Text style={sheetStyles.countTime}>{timeLabel}</Text>
                  </View>
                </View>
              ) : (
                <View style={sheetStyles.pastBanner}>
                  <LinearGradient
                    colors={["#10b98133", "#34d39933"]}
                    style={sheetStyles.pastIcon}
                  >
                    <Ionicons name="checkmark-circle" size={22} color="#10b981" />
                  </LinearGradient>
                  <View style={{ flex: 1 }}>
                    <Text style={sheetStyles.pastLabel}>
                      {selectedIsClinicVisit ? t('Visit') : t('Session Completed')}
                    </Text>
                    <Text style={sheetStyles.pastValue}>
                      {selectedIsClinicVisit ? statusCap : `${t('Talk time')}: ${talkTimeLabel}`}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={sheetStyles.pastDay}>
                      {actualEndDate ? t('Ended') : t('Scheduled')}
                    </Text>
                    <Text style={sheetStyles.pastTime}>{endedTimeLabel}</Text>
                  </View>
                </View>
              )}

              {/* Info grid */}
              <View style={sheetStyles.gridRow}>
                <View style={sheetStyles.gridCell}>
                  <View style={[sheetStyles.gridIcon, { backgroundColor: "#E7EEFE" }]}>
                    <MaterialIcons name="event" size={18} color="#2563EB" />
                  </View>
                  <Text style={sheetStyles.gridLabel}>{t('DATE')}</Text>
                  <Text style={sheetStyles.gridValue} numberOfLines={2}>{dateLabel}</Text>
                </View>
                <View style={sheetStyles.gridCell}>
                  <View style={[sheetStyles.gridIcon, { backgroundColor: "#E6F6EC" }]}>
                    <MaterialIcons name="schedule" size={18} color={PATIENT.primary} />
                  </View>
                  <Text style={sheetStyles.gridLabel}>{selectedIsClinicVisit ? t('BOOKED TIME') : t('TIME')}</Text>
                  <Text style={sheetStyles.gridValue} numberOfLines={2}>{timeLabel}</Text>
                </View>
              </View>

              <View style={sheetStyles.gridRow}>
                <View style={sheetStyles.gridCell}>
                  <View style={[sheetStyles.gridIcon, { backgroundColor: "#F1EAFE" }]}>
                    <MaterialIcons name="laptop-mac" size={18} color="#7C3AED" />
                  </View>
                  <Text style={sheetStyles.gridLabel}>{t('MODE')}</Text>
                  <Text style={sheetStyles.gridValue} numberOfLines={2}>{modeLabel}</Text>
                </View>
                <View style={sheetStyles.gridCell}>
                  <View style={[sheetStyles.gridIcon, { backgroundColor: "#FEF3E2" }]}>
                    <MaterialIcons name="timer" size={18} color="#F59E0B" />
                  </View>
                  <Text style={sheetStyles.gridLabel}>
                    {isCompletedApt ? t('DURATION') : t('SLOT DURATION')}
                  </Text>
                  <Text style={sheetStyles.gridValue} numberOfLines={2}>{durationLabel}</Text>
                </View>
              </View>

              {!isPast && !selectedIsClinicVisit ? (
                <View style={sheetStyles.inlineFooter}>
                  <TouchableOpacity
                    activeOpacity={isJoinDisabled ? 1 : 0.9}
                    disabled={isJoinDisabled}
                    onPress={() => {
                      if (isJoinDisabled) return;
                      const apt = selectedApt;
                      setShowDetailsModal(false);
                      setTimeout(() => onVideoCall && onVideoCall(apt), MODAL_DISMISS_MS);
                    }}
                  >
                    <LinearGradient
                      colors={isJoinDisabled ? ['#94a3b8', '#cbd5e1'] : [PATIENT.gradientFrom, PATIENT.gradientTo]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[sheetStyles.joinBtn, isJoinDisabled && sheetStyles.joinBtnDisabled]}
                    >
                      <Ionicons name="videocam" size={20} color="#ffffff" />
                      <Text style={sheetStyles.joinText}>{t('Join Video Session')}</Text>
                    </LinearGradient>
                  </TouchableOpacity>

                  <View style={sheetStyles.secRow}>
                    {!isDoctorAppointment(selectedApt, doctorIds) && (
                      <TouchableOpacity
                        style={sheetStyles.secBtn}
                        activeOpacity={0.85}
                        onPress={() => {
                          const apt = selectedApt;
                          setShowDetailsModal(false);
                          setTimeout(() => onChat && onChat(apt), MODAL_DISMISS_MS);
                        }}
                      >
                        <Ionicons name="chatbubble-ellipses" size={17} color="#F59E0B" />
                        <Text style={sheetStyles.secText}>{t('Chat')}</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={sheetStyles.secBtn}
                      activeOpacity={0.85}
                      onPress={() => {
                        const apt = selectedApt;
                        setShowDetailsModal(false);
                        setTimeout(() => onVoiceCall && onVoiceCall(apt), MODAL_DISMISS_MS);
                      }}
                    >
                      <Ionicons name="call" size={17} color={PATIENT.primary} />
                      <Text style={sheetStyles.secText}>{t('Call')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={sheetStyles.inlineFooter}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => setShowDetailsModal(false)}
                    style={sheetStyles.closePastBtnWrap}
                  >
                    <LinearGradient
                      colors={['#006B2C', '#01CE54']}
                      start={{ x: 0, y: 0.5 }}
                      end={{ x: 1, y: 0.5 }}
                      style={sheetStyles.closePastBtn}
                    >
                      <Text style={sheetStyles.closePastText}>{t('Close')}</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              )}

            </ScrollView>
          </View>
        </View>
        {/* Inside the sheet's Modal so it opens above the sheet. */}
        <ZoomableImageViewer visible={showDetailsModal && !!photoViewerUri} uri={photoViewerUri} onClose={() => setPhotoViewerUri(null)} />
      </Modal>
      <ZoomableImageViewer visible={!showDetailsModal && !!photoViewerUri} uri={photoViewerUri} onClose={() => setPhotoViewerUri(null)} />
    </View>
  );
};

export default function UserDashboard() {
  const { width: windowWidth, height: windowHeight } = useContentDimensions();
  const [avatarFailed, setAvatarFailed] = useState(false);
  // The bottom tab bar had a fixed paddingBottom (6 on Android), so on a phone
  // with gesture navigation its labels were clipped by the gesture bar.
  const navInsets = useSafeAreaInsets();
  const androidStatusInset = Platform.OS === 'android'
    ? Math.max(navInsets.top, StatusBar.currentHeight || 0)
    : 0;
  const androidVisibleBottomInset = Platform.OS === 'android'
    ? Math.max(0, Dimensions.get('screen').height - windowHeight - androidStatusInset)
    : 0;
  const androidNavInsetFallback = Platform.OS === 'android'
    ? (androidVisibleBottomInset <= 80 ? androidVisibleBottomInset : 0)
    : 0;
  const androidStableBottomInset = Platform.OS === 'android'
    ? (navInsets.bottom <= 80 ? navInsets.bottom : 0)
    : navInsets.bottom;
  const dashboardBottomInset = Math.max(androidStableBottomInset, androidNavInsetFallback, 0);
  const sidebarTopInset = Platform.OS === 'android' ? androidStatusInset : navInsets.top;
  const bottomNavHeight = (Platform.OS === 'ios' ? 84 : 68) + dashboardBottomInset;
  const bottomNavPaddingBottom = (Platform.OS === 'ios' ? 20 : 6) + dashboardBottomInset;
  const aiButtonBottom = (Platform.OS === "ios" ? 42 : 28) + dashboardBottomInset;
  const { i18n } = useTranslation();
  const { t } = useLanguageRender();
  const { setToastRole } = useToast();
  const navigation = useNavigation();
  const route = useRoute();
  const isFocused = useIsFocused();

  useEffect(() => {
    setToastRole('user');
  }, [setToastRole]);

  const [active, setActive] = useState("Chat");
  const [chatOpen, setChatOpen] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [targetCounselor, setTargetCounselor] = useState("");
  const [openCounselorRequestTarget, setOpenCounselorRequestTarget] = useState("");
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);
  const isMobile = windowWidth <= 768;
  const [isLoading, setIsLoading] = useState(false);
  const aiSendInFlightRef = useRef(false);
  const [aiSessionId, setAiSessionId] = useState(null);
  const [showMoreModal, setShowMoreModal] = useState(false);
  // Which sidebar entry to highlight when that entry opens a modal instead of a
  // tab. Profile / Call history / Settings can just read `active`, but Help and
  // Privacy have no tab of their own, so their selection is remembered here.
  const [sidebarSection, setSidebarSection] = useState(null);
  // Visited tabs, most recent last. Drives back navigation between tabs.
  const tabHistoryRef = useRef([]);
  // True while a screen opened from the sidebar is showing.
  const cameFromSidebarRef = useRef(false);
  // True when the sidebar is on screen only because a back press re-opened it.
  // The screen sitting behind it is then the one the user just backed out of,
  // so the next back must skip past it instead of landing on it again.
  const sidebarViaBackRef = useRef(false);
  const [showHelpSupport, setShowHelpSupport] = useState(false);
  const [walletInitialTab, setWalletInitialTab] = useState('add-money');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showNotificationPreview, setShowNotificationPreview] = useState(false);
  const [notificationPreviewItems, setNotificationPreviewItems] = useState([]);
  const [notificationPreviewLoading, setNotificationPreviewLoading] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  // A scanned doctor QR opens the walk-in booking form directly (instead of
  // just showing the link). { doctorId, source } | null
  const [walkInBooking, setWalkInBooking] = useState(null);
  const handleQrScanned = useCallback((value) => {
    const walkIn = parseWalkInQr(value);
    setShowQrScanner(false);
    const showScanError = (title, message) => setTimeout(() => {
      Alert.alert(title, message, [
        { text: t('Close'), style: 'cancel' },
        { text: t('Scan Again'), onPress: () => setShowQrScanner(true) },
      ]);
    }, MODAL_DISMISS_MS);

    // Clinic walk-in QR (https://…/walkin/<doctorClinicId>): look up which
    // doctor and clinic it belongs to, then open the same booking form.
    if (walkIn?.doctorClinicId) {
      axios.get(`${API_BASE_URL}/api/qr/walkin/${encodeURIComponent(walkIn.doctorClinicId)}`)
        .then(({ data }) => {
          const info = data?.data || {};
          const doctorId = info.doctorId || info.doctor?.id;
          if (!doctorId) throw new Error('missing doctor');
          // The QR belongs to ONE clinic — book there, never at another one.
          const clinicId = info.clinicId || info.clinic_id || info.clinic?._id || info.clinic?.id;
          setWalkInBooking({
            doctorId: String(doctorId),
            clinicId: clinicId ? String(clinicId) : null,
            clinicName: String(info.clinicName || info.clinic?.name || info.clinic?.clinic_name || ''),
            source: 'qr',
          });
        })
        .catch(() => showScanError(
          t('QR not active'),
          t("This clinic's walk-in QR is no longer active. Please ask the clinic reception."),
        ));
      return;
    }
    if (walkIn) {
      // Let the scanner modal finish closing before the form slides in.
      setTimeout(() => setWalkInBooking(walkIn), MODAL_DISMISS_MS);
      return;
    }
    showScanError(
      t('Not a Humaeli QR code'),
      t("Scan the QR code shown at your doctor's clinic to book a walk-in visit."),
    );
  }, [t]);
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // Unread NOTIFICATION count for the header bell (separate from AI-chat unread).
  const [notifUnread, setNotifUnread] = useState(0);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showResetChatConfirm, setShowResetChatConfirm] = useState(false);
  // Direct booking modal state (opened from appointment "Book Now" button)
  const [showDirectBookingModal, setShowDirectBookingModal] = useState(false);
  const [directBookCounselor, setDirectBookCounselor] = useState(null);
  const [directBookDateTime, setDirectBookDateTime] = useState(new Date());
  const [directBookNotes, setDirectBookNotes] = useState("");
  const [directBookLoading, setDirectBookLoading] = useState(false);
  const [showDirectDatePicker, setShowDirectDatePicker] = useState(false);
  const [showDirectTimePicker, setShowDirectTimePicker] = useState(false);

  // Call Modal States
  const [showCallModal, setShowCallModal] = useState(false);
  const [callType, setCallType] = useState("video");
  const [callerInfo, setCallerInfo] = useState({
    name: "",
    image: null,
    userId: "",
    userName: "",
    callId: "",
    roomId: "",
    waitingDuration: 0,
  });
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [selectedCall, setSelectedCall] = useState(null);

  const [userId, setUserId] = useState(null);
  const chatBodyRef = useRef(null);
  const headerAnim = useRef(new Animated.Value(0)).current;

  const [userData, setUserData] = useState({
    name: "",
    email: "",
    phone: "",
    profilePhoto: "",
  });

  const [chatMessages, setChatMessages] = useState([]);
  // AI chat language — seeded from the app language so replies match the
  // dashboard language by default.
  const [selectedLang, setSelectedLang] = useState(i18n.language || 'en-IN');
  const [showAvatarChooser, setShowAvatarChooser] = useState(false);
  const [showAvatarBuilder, setShowAvatarBuilder] = useState(false);

  const handleAIContactClick = (name) => {
    setTargetCounselor(name);
    setOpenCounselorRequestTarget("");
    switchDashboardTab("Counselor");
    setChatOpen(false);
  };

  useEffect(() => {
    const params = route?.params || {};
    if (params.openTab !== 'Counselor' || !params.targetCounselor) return;

    const target = String(params.targetCounselor).trim();
    if (!target) return;
    setTargetCounselor(target);
    setOpenCounselorRequestTarget(params.openCounselorRequest ? target : "");
    switchDashboardTab("Counselor");
  }, [route?.params?.openTab, route?.params?.targetCounselor, route?.params?.openCounselorRequest]);

  useEffect(() => {
    fetchUserData();
    Animated.timing(headerAnim, {
      toValue: 1,
      duration: 800,
      useNativeDriver: true,
    }).start();
  }, []);

  // Reload user's language whenever this dashboard gains focus
  useEffect(() => {
    if (isFocused && userId) loadUserLanguage(userId, 'user');
  }, [isFocused, userId]);

  useEffect(() => {
    if (chatOpen) {
      setUnreadCount(0);
    }
  }, [chatOpen]);

  // ── Notification bell: unread count (API) + real-time updates ──
  const fetchNotifUnread = useCallback(async () => {
    try {
      // Count the visible bell entries instead of trusting an older backend's
      // unread total, which can still include ordinary chat messages.
      const res = await axiosInstance.get('/api/notifications', {
        params: { page: 1, limit: 100 },
      });
      const serverNotifications = Array.isArray(res.data)
        ? res.data
        : res.data?.notifications || res.data?.data || [];
      const c = serverNotifications.filter(
        (notification) =>
          !isOrdinaryChatMessageNotification(notification) &&
          !(notification.isRead ?? notification.read ?? false),
      ).length;
      // Plus this device's own unread entries (e.g. "appointment booked").
      const localUnread = (await getLocalNotifications()).filter((n) => !n.isRead).length;
      setNotifUnread((Number(c) || 0) + localUnread);
    } catch (e) {
      // silent — bell just won't show a badge
    }
  }, []);

  const fetchNotificationPreview = useCallback(async () => {
    setNotificationPreviewLoading(true);
    try {
      const res = await axiosInstance.get('/api/notifications', {
        params: { page: 1, limit: 20 },
      });
      const serverNotifications = Array.isArray(res.data)
        ? res.data
        : res.data?.notifications || res.data?.data || [];
      const merged = await mergeWithLocalNotifications(serverNotifications);
      const visible = merged
        .filter((notification) => !isOrdinaryChatMessageNotification(notification))
        .sort((left, right) => new Date(right.createdAt || right.time || 0) - new Date(left.createdAt || left.time || 0));
      setNotificationPreviewItems(visible);
    } catch (error) {
      console.warn('Notification preview failed:', error?.message || error);
      setNotificationPreviewItems([]);
    } finally {
      setNotificationPreviewLoading(false);
    }
  }, []);

  const openNotificationPreview = useCallback(() => {
    setShowNotificationPreview(true);
    fetchNotificationPreview();
  }, [fetchNotificationPreview]);

  useEffect(() => {
    fetchNotifUnread();
  }, [fetchNotifUnread]);

  // Re-sync the count whenever the notifications panel closes (marks read there).
  useEffect(() => {
    if (!showNotifications) fetchNotifUnread();
  }, [showNotifications, fetchNotifUnread]);

  // Device push and the in-app bell are separate. Chat messages still show as
  // device pushes, but never create or increment a bell notification.
  useEffect(() => {
    let unsubs = [];
    let mounted = true;
    const onPush = (payload) => {
      if (!mounted) return;
      const notification = payload?.notification || payload || {};
      if (isOrdinaryChatMessageNotification(notification)) return;
      setNotifUnread((c) => c + 1);
    };
    (async () => {
      try {
        for (const evt of ['notification', 'new-notification', 'notification:new', 'notification-new']) {
          unsubs.push(await socketService.on(evt, onPush));
        }
      } catch (e) { /* socket optional */ }
    })();
    const localSub = DeviceEventEmitter.addListener(LOCAL_NOTIFICATION_EVENT, () => {
      if (mounted) fetchNotifUnread();
    });
    return () => {
      mounted = false;
      localSub.remove();
      unsubs.forEach((off) => { try { off(); } catch {} });
    };
  }, [fetchNotifUnread]);

  const startAiChat = useCallback(async (lang) => {
    setIsLoading(true);
    try {
      const response = await axiosInstance.post(
        '/api/ai-chat/send-message',
        {
          message: AI_OPENING_EVENT,
          kind: "opening",
          history: [],
          language: lang,
        }
      );
 
      if (response.data?.success) {
        const responsePayload = response.data?.data || response.data || {};
        if (responsePayload?.sessionId) {
          setAiSessionId(responsePayload.sessionId);
        }

        setChatMessages([
          {
            id: Date.now(),
            // Keep the opening message app-owned so the assistant name remains
            // consistent even if the API is still configured with an older brand.
            text: AI_WELCOME_MESSAGE,
            system: 'welcome',
            sender: "ai",
          },
        ]);
      } else {
        throw new Error("Invalid AI kickoff response");
      }
    } catch (err) {
      console.warn("[AI-CHAT] kickoff failed:", err.message);
      setChatMessages([
        {
          id: Date.now(),
          text: AI_WELCOME_MESSAGE,
          system: 'welcome',
          sender: "ai",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!chatOpen) return;
    if (chatMessages.length > 0) return;
    if (isLoading) return;

    void startAiChat(selectedLang);
  }, [chatOpen, chatMessages.length, isLoading, startAiChat, selectedLang]);

  const handleResetChat = useCallback(() => {
    if (isLoading) return;
    setShowResetChatConfirm(true);
  }, [isLoading]);

  const cancelResetChat = useCallback(() => {
    if (isLoading) return;
    setShowResetChatConfirm(false);
  }, [isLoading]);

  const confirmResetChat = useCallback(async () => {
    if (isLoading) return;

    setShowResetChatConfirm(false);
    setIsLoading(true);
    // Reset starts a fresh conversation on screen. It does not clear the
    // server's history: the server counts the free AI messages from it, so
    // clearing it here gave 5 more messages on every reset.
    setAiSessionId(null);
    setNewMessage("");
    setChatMessages([]);
    await startAiChat(selectedLang);
  }, [isLoading, startAiChat]);

  // A language change restarts the conversation on screen in the new language
  // but must NOT clear the server's history: the server counts the free AI
  // messages from that history, so clearing it handed out a fresh allowance
  // (5 more messages) for every language switched to.
  const handleLangChange = useCallback(async (newLang) => {
    if (isLoading) return;
    setIsLoading(true);
    setAiSessionId(null);
    setNewMessage("");
    setChatMessages([]);
    await startAiChat(newLang);
  }, [isLoading, startAiChat]);

  // ── Keep the AI language in sync with the app (dashboard) language ──────────
  // When the user switches the app language, the AI automatically follows: it
  // restarts and replies in that language. No need to use the in-chat picker.
  const syncedAppLangRef = useRef(i18n.language);
  useEffect(() => {
    const syncAiLanguage = (appLang) => {
      if (!appLang || appLang === syncedAppLangRef.current) return;
      syncedAppLangRef.current = appLang;
      setSelectedLang(appLang);
      // If an AI conversation is already open/active, restart it in the new
      // language; otherwise it will start in the new language when next opened.
      if (chatOpen || chatMessages.length > 0) {
        void handleLangChange(appLang);
      }
    };

    i18n.on('languageChanged', syncAiLanguage);
    syncAiLanguage(i18n.language);
    return () => i18n.off('languageChanged', syncAiLanguage);
  }, [i18n, chatOpen, chatMessages.length, handleLangChange]);

  // Track call IDs already handled so the same call never rings twice
  const handledCallIdsRef = useRef(new Set());
  const launchedFromCallPushRef = useRef(false);
  // After a call ends, block polling for 6s so the backend clears the call first
  const pollBlockedUntilRef = useRef(0);
  // Refs so the polling interval never needs to restart when modal state changes
  const showCallModalRef = useRef(false);
  const isVideoModalOpenRef = useRef(false);
  const isVoiceModalOpenRef = useRef(false);
  const activeRef = useRef(active);
  const isFocusedRef = useRef(isFocused);
  // Ref mirror for callerInfo so "still pending" check has stable access
  const callerInfoRef = useRef({ callId: '' });

  // Keep refs in sync with state
  useEffect(() => { showCallModalRef.current = showCallModal; }, [showCallModal]);
  useEffect(() => { isVideoModalOpenRef.current = isVideoModalOpen; }, [isVideoModalOpen]);
  useEffect(() => { isVoiceModalOpenRef.current = isVoiceModalOpen; }, [isVoiceModalOpen]);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { isFocusedRef.current = isFocused; }, [isFocused]);
  useEffect(() => { callerInfoRef.current = callerInfo; }, [callerInfo]);

  // Poll for incoming calls from counselor — single stable interval, never restarts
  useEffect(() => {
    let isMounted = true;
    const shouldPoll = createIncomingCallPollGate();

    const fetchIncomingCalls = async () => {
      try {
        if (!isFocusedRef.current) return;
        if (!INCOMING_CALL_POLL_TABS.has(activeRef.current)) return;
        if (Date.now() < pollBlockedUntilRef.current) return;
        if (showCallModalRef.current || isVideoModalOpenRef.current || isVoiceModalOpenRef.current) return;
        if (isGlobalCallUiActive()) return;
        if (!shouldPoll()) return;

        const storedUserId = await AsyncStorage.getItem('userId');
        if (!storedUserId) return;

        const response = await axiosInstance.get(`/api/video/calls/pending/${storedUserId}`);
        if (!isMounted) return;
        if (isGlobalCallUiActive()) return;

        const callsList = response.data.pendingRequests || [];
        if (response.data.success && callsList.length > 0) {
          const waitingCall = callsList[0];
          const callId = waitingCall.callId || waitingCall._id || waitingCall.id;

          // Skip calls we already handled or dismissed
          if (handledCallIdsRef.current.has(callId)) return;

          const fromData = waitingCall.from || {};
          const counselorName =
            fromData.fullName ||
            fromData.name ||
            fromData.displayName ||
            waitingCall.counselorName ||
            waitingCall.counsellorName ||
            'Counselor';

          handledCallIdsRef.current.add(callId);

          // Doctors send 'voice' (web), counselors 'audio'.
          const resolvedCallType =
            ['audio', 'voice'].includes(String(waitingCall.callType || 'video').toLowerCase())
              ? 'voice'
              : 'video';

          setCallerInfo({
            callId,
        roomId: getStreamRoomId(waitingCall),
        streamCallId: getStreamRoomId(waitingCall),
            name: counselorName,
            userName: counselorName,
            image: fromData.profilePhoto || fromData.image || null,
            userId: fromData._id || fromData.id || '',
            callType: resolvedCallType,
            from: fromData,
          });
          setCallType(resolvedCallType);
          startIncomingRingtone(true);
          setShowCallModal(true);
          launchedFromCallPushRef.current = Boolean(
            await AsyncStorage.getItem('pendingIncomingCallPush'),
          );
        }
      } catch (_) {}
    };

    // A full-screen push may have just launched the app; show the incoming
    // call modal immediately instead of waiting for the first 5-second tick.
    fetchIncomingCalls();
    const intervalId = setInterval(fetchIncomingCalls, 5000);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, []);

  // If the counselor cancels/ends the outgoing call while the user's incoming
  // call modal is open, detect that the call is gone and close the modal + stop ring.
  useEffect(() => {
    if (!showCallModal || !callerInfo.callId) return;

    const timeoutId = setTimeout(async () => {
      const shouldExitAfterCall = launchedFromCallPushRef.current;
      launchedFromCallPushRef.current = false;
      forceStopRingtone();
      pollBlockedUntilRef.current = Date.now() + 6000;
      setShowCallModal(false);
      setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
      await displayMissedCallNotification(callerInfo, 'missed');
      await AsyncStorage.removeItem('pendingIncomingCallPush');
      if (shouldExitAfterCall && Platform.OS === 'android') {
        setTimeout(() => BackHandler.exitApp(), 100);
      }
    }, INCOMING_RING_TIMEOUT_MS);

    return () => clearTimeout(timeoutId);
  }, [showCallModal, callerInfo.callId]);

  useEffect(() => {
    if (!showCallModal || !callerInfo.callId) return;

    let cancelled = false;

    const checkCallEnded = async () => {
      try {
        const storedUserId = await AsyncStorage.getItem('userId');
        if (!storedUserId || cancelled) return;

        const response = await axiosInstance.get(
          `/api/video/calls/${callerInfoRef.current.callId}/details`,
          { params: { userId: storedUserId, userType: 'user' } },
        );
        if (cancelled) return;

        const status = getCallStatus(response.data);
        if (TERMINAL_CALL_STATUSES.has(status)) {
          const shouldExitAfterCall = launchedFromCallPushRef.current;
          launchedFromCallPushRef.current = false;
          forceStopRingtone();
          pollBlockedUntilRef.current = Date.now() + 6000;
          setShowCallModal(false);
          setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
          await displayMissedCallNotification(
            callerInfoRef.current,
            status === 'ended' ? 'ended' : 'missed',
          );
          await AsyncStorage.removeItem('pendingIncomingCallPush');
          if (shouldExitAfterCall && Platform.OS === 'android') {
            setTimeout(() => BackHandler.exitApp(), 100);
          }
        }
      } catch (_) {}
    };

    const intervalId = setInterval(checkCallEnded, 2000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [showCallModal, callerInfo.callId]);

  const fetchUserData = async () => {
    const applySidebarUser = (source) => {
      const normalized = normalizeUserSidebarData(source);
      if (!normalized.name && !normalized.email && !normalized.phone && !normalized.profilePhoto) return;
      setUserData((previous) => ({
        ...previous,
        ...normalized,
        name: normalized.name || previous.name,
        email: normalized.email || previous.email,
        phone: normalized.phone || previous.phone,
        profilePhoto: normalized.profilePhoto || previous.profilePhoto,
      }));
    };

    try {
      // Clear any previous image-load failure so a freshly uploaded photo gets
      // a fair attempt instead of staying on initials.
      setAvatarFailed(false);
      const [storedUserId, storedUserRaw] = await Promise.all([
        AsyncStorage.getItem("userId"),
        AsyncStorage.getItem("userData"),
      ]);

      // Hydrate the drawer immediately from the login cache. This keeps the
      // name/avatar visible during API startup and when the phone is offline.
      let storedUser = null;
      if (storedUserRaw) {
        try {
          storedUser = JSON.parse(storedUserRaw);
          applySidebarUser(storedUser);
        } catch (_) {
          // The API response below can still repair the sidebar state.
        }
      }

      const resolvedUserId =
        storedUserId ||
        getUserRecord(storedUser)?._id ||
        getUserRecord(storedUser)?.id ||
        null;
      if (!resolvedUserId) return;

      setUserId(resolvedUserId);

      const response = await axiosInstance.get(`/api/auth/getUser/${resolvedUserId}`);

      if (response.data.success) {
        const user = getUserRecord(response.data);
        applySidebarUser(user);
        // Keep the latest profile fields available for the next offline boot.
        await AsyncStorage.setItem('userData', JSON.stringify(user));
      }
    } catch (error) {
      // Cached profile data is already rendered; a network failure should not
      // blank the sidebar or turn it into a generic anonymous user.
      console.info("User profile refresh skipped:", error?.message || error);
    }
  };

  // Pulls a usable counselor id out of an appointment, whatever shape the
  // backend used: apt.counselor can be a populated object ({_id}/{id}), a raw
  // ObjectId string, or the id can live directly on the appointment
  // (counselorId / counsellorId). Returns a string id or null.
  const extractCounselorId = (apt) => {
    const c = apt?.counselor ?? apt?.counsellor;
    let id =
      (typeof c === "object" && c ? (c._id || c.id) : c) ||
      apt?.counselorId ||
      apt?.counsellorId ||
      apt?.receiverId;
    return id ? String(id) : null;
  };

  const initiateAptCall = async (apt, callType, failLabel) => {
    try {
      const counselor = normalizeAptCounselor(apt);
      const token = await AsyncStorage.getItem("token") || await AsyncStorage.getItem("accessToken");
      const currentUserId = userId || await AsyncStorage.getItem("userId");
      const counselorId = extractCounselorId(apt);

      if (!currentUserId || !counselorId) {
        console.warn("Call aborted — missing ids:", { currentUserId, counselorId, apt });
        Alert.alert("Error", "Missing user or consultant information");
        return;
      }

      const payload = {
        initiatorId: String(currentUserId),
        initiatorType: "user",
        receiverId: counselorId,
        receiverType: "counsellor",
        callType,
      };
      console.log("📞 Initiating call:", payload);

      let response;
      try {
        response = await axios.post(
          `${API_BASE_URL}/api/video/calls/initiate`,
          payload,
          { headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } }
        );
      } catch (error) {
        const pending = getPendingCallResponseData(error);
        if (!pending) throw error;
        response = { data: pending };
      }

      // Backends vary: some return { success, callData }, others return the
      // call object directly. Treat any 2xx with call data as success.
      const callData = response.data?.callData || response.data?.call || response.data;
      if (isNotificationOnlyCallResponse(response.data)) {
        Alert.alert(
          "Call request sent",
          getNotificationOnlyCallMessage(response.data, counselor?.name || "Consultant"),
        );
        return;
      }

      if (response.data?.success !== false && callData) {
        navigation.navigate("ChatBox", {
          chatId: null,
          counselor,
          callType: callType === "audio" ? "voice" : "video",
          callData: {
            ...callData,
            roomId: getStreamRoomId(response.data, callData),
            streamCallId: getStreamRoomId(response.data, callData),
          },
        });
      } else {
        Alert.alert("Error", response.data?.message || `${failLabel} failed. Please try again.`);
      }
    } catch (error) {
      // Surface the real reason instead of a generic message.
      console.error(`${failLabel} error:`, error?.response?.status, error?.response?.data || error);
      Alert.alert('Call unavailable', getCallInitiationErrorMessage(error, `${failLabel}. Please try again.`));
    }
  };

  // Handler for appointment video call
  const handleAptVideoCall = (apt) => initiateAptCall(apt, "video", "Failed to initiate video call");

  // Handler for appointment voice call
  const handleAptVoiceCall = (apt) => initiateAptCall(apt, "audio", "Failed to initiate voice call");

  // Handler for appointment chat
  // An appointment's counselor carries `fullName` and possibly a Cloudinary photo
  // object, while ChatBox and the call modals read `name` / `profilePhoto`. Passing
  // the raw object through is why the call header and the chat header showed a
  // placeholder name and no avatar. Used by every appointment -> chat/call route.
  const normalizeAptCounselor = (apt) => {
    const raw = (typeof apt?.counselor === "object" && apt.counselor) || {};
    const photo = toImageUri(raw.profilePhoto) || toImageUri(raw.avatar);
    const id = extractCounselorId(apt) || raw._id || raw.id || null;
    return {
      ...raw,
      id,
      _id: raw._id || id,
      name: raw.fullName || raw.name || "Counselor",
      fullName: raw.fullName || raw.name || "Counselor",
      specialization: raw.specialization || "",
      profilePhoto: photo,
      avatar: photo,
      avatarType: photo ? "image" : "text",
      phoneNumber: raw.phoneNumber || raw.phone || null,
      online: Boolean(raw.isOnline ?? raw.online ?? false),
    };
  };

  const handleAptChat = async (apt) => {
    try {
      const counselor = normalizeAptCounselor(apt);

      navigation.navigate("ChatBox", {
        chatId: null,
        counselor,
        user: userData,
      });
    } catch (error) {
      Alert.alert("Error", "Failed to open chat");
      console.error("Chat error:", error);
    }
  };

  // Save a generated avatar from the header/profile drawer.
  const uploadHeaderPhoto = async (formData, optimisticUri) => {
    try {
      const token =
        (await AsyncStorage.getItem("accessToken")) ||
        (await AsyncStorage.getItem("token"));
      const storedUserId = await AsyncStorage.getItem("userId");
      const response = await axios.patch(
        `${API_BASE_URL}/api/auth/update/${storedUserId}`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        }
      );
      if (response.data?.success) {
        if (optimisticUri) setUserData((prev) => ({ ...prev, profilePhoto: optimisticUri }));
        fetchUserData();
      }
    } catch (e) {
      console.error("Header photo upload failed:", e);
    }
  };

  // Generated avatar selected → save it.
  const handleHeaderAvatarSelect = async (avatarUrl) => {
    setShowAvatarBuilder(false);
    const formData = new FormData();
    formData.append("avatarUrl", avatarUrl);
    await uploadHeaderPhoto(formData, avatarUrl);
  };

  const sendMessage = async (messageText = newMessage, imageUri = null) => {
    if (isLoading || aiSendInFlightRef.current) return;
    const sourceText = typeof messageText === "string" ? messageText : newMessage;
    const trimmedMessage = sourceText.trim();
    if (!trimmedMessage && !imageUri) return;

    // Snapshot and clear synchronously. Translation is asynchronous; clearing
    // after it finished used to erase the next message typed while the current
    // one was being prepared (for example, "No" after sending "OK").
    aiSendInFlightRef.current = true;
    setNewMessage("");
    setIsLoading(true);
    const userMessage = {
      id: Date.now(),
      text: trimmedMessage,
      sender: "user",
      image: imageUri || null,
    };
    setChatMessages((prev) => [...prev, userMessage]);

    let outgoingText = trimmedMessage;
    if (trimmedMessage && selectedLang && !['en', 'en-US', 'en-IN', 'en-GB'].includes(selectedLang)) {
      try {
        const translated = await translationService.translate(trimmedMessage, selectedLang, 'en-US');
        if (translated && translated.trim()) {
          outgoingText = translated.trim();
        }
      } catch (error) {
        console.warn('[AI-CHAT] outgoing translate failed:', error?.message || error);
      }
    }

    try {
      const outgoingPayloadText = outgoingText || "I've shared a photo — please take a look.";
      const history = chatMessages.slice(-10).map((msg) => ({
        role: msg.sender === "user" ? "user" : "assistant",
        content: msg.text,
      }));

      const response = await axiosInstance.post('/api/ai-chat/send-message', {
        message: outgoingPayloadText,
        history,
        sessionId: aiSessionId,
        language: selectedLang,
      });

      if (response.data?.success !== false) {
        const responsePayload = response.data?.data || response.data || {};
        const aiResponse =
          responsePayload.aiResponse ||
          responsePayload.response ||
          responsePayload.reply ||
          responsePayload.message ||
          response.data?.aiResponse;

        if (!aiResponse) {
          throw new Error("Invalid AI response");
        }

        const nextSessionId = responsePayload.sessionId || response.data?.sessionId;
        if (nextSessionId) {
          setAiSessionId(nextSessionId);
        }

        const aiMessage = {
          id: Date.now() + 1,
          text: aiResponse,
          sender: "ai",
        };
        setChatMessages((prev) => [...prev, aiMessage]);
      } else {
        // The server answered but refused (for example the free-message limit,
        // which it counts across languages): show what it said.
        const refusal = aiServerMessage(response.data);
        if (!refusal) throw new Error("Invalid AI response");
        setChatMessages((prev) => [...prev, { id: Date.now() + 1, text: refusal, sender: "ai" }]);
      }
    } catch (error) {
      console.error("AI Chat error:", error);

      // A 4xx reply is the server declining the message (limit reached, not
      // allowed…), not a connection problem, so its own message is shown.
      // Only a real failure gets the "trouble connecting" text.
      const status = Number(error?.response?.status) || 0;
      const refusal = status >= 400 && status < 500 && status !== 401 && status !== 404
        ? aiServerMessage(error?.response?.data)
        : '';
      const aiMessage = {
        id: Date.now() + 1,
        text: refusal || "I'm sorry, I'm having trouble connecting to the medical server. Please try again later.",
        sender: "ai",
      };
      setChatMessages((prev) => [...prev, aiMessage]);
    } finally {
      aiSendInFlightRef.current = false;
      setIsLoading(false);
      if (!chatOpen) {
        setUnreadCount((prev) => prev + 1);
      }
    }
  };

  const handleMenuItemClick = (id) => {
    setShowMoreModal(false);
    setShowProfileMenu(false);
    switchDashboardTab(id);
  };

  const handleProfileClick = () => {
    setShowProfileMenu(false);
    switchDashboardTab("profile");
  };

  // Android hardware back had no handler here, so on any tab other than Chat -
  // Settings, Profile, Wallet, Call history - it fell straight through to the
  // navigator, where this screen is the initial route, and closed the app.
  // Unwind the visible layer instead: overlay first, then tab, then let it exit.
  useEffect(() => {
    // Only while this screen is on top. A screen pushed above it (ChatBox,
    // CounselorTable...) must get the back press itself, otherwise back would
    // silently switch this dashboard's tab instead of popping the stack.
    if (!isFocused) return undefined;

    const onBackPress = () => {
      // Topmost first, roughly in z-order.
      if (chatOpen) { setChatOpen(false); return true; }
      if (showLogoutConfirm) { setShowLogoutConfirm(false); return true; }
      if (showAvatarBuilder) { setShowAvatarBuilder(false); return true; }
      if (showAvatarChooser) { setShowAvatarChooser(false); return true; }
      if (showDirectBookingModal) { setShowDirectBookingModal(false); return true; }
      if (showPrivacyPolicy) { closeSidebarChild(() => setShowPrivacyPolicy(false)); return true; }
      if (showHelpSupport) { closeSidebarChild(() => setShowHelpSupport(false)); return true; }
      if (showNotificationPreview) { setShowNotificationPreview(false); return true; }
      if (showNotifications) { setShowNotifications(false); return true; }
      if (showMoreModal) return handleSidebarBack();

      // Came here from the sidebar - go back to the sidebar.
      if (cameFromSidebarRef.current) {
        cameFromSidebarRef.current = false;
        sidebarViaBackRef.current = true;
        setShowMoreModal(true);
        return true;
      }

      // Otherwise retrace the tab history one step at a time. Jumping straight
      // to the home tab loses everything in between, which is what made back
      // feel like it went "home" instead of back.
      return handleDashboardBack();
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [
    isFocused,
    active,
    chatOpen,
    showLogoutConfirm,
    showAvatarBuilder,
    showAvatarChooser,
    showDirectBookingModal,
    showPrivacyPolicy,
    showHelpSupport,
    showNotificationPreview,
    showNotifications,
    showMoreModal,
  ]);

  // One step back through the tab history. Used by the hardware/system back and
  // by in-screen back arrows so both behave the same.
  const handleDashboardBack = () => {
    setSidebarSection(null);
    if (tabHistoryRef.current.length > 0) {
      setActive(tabHistoryRef.current.pop());
      return true;
    }
    if (active !== 'Chat') {
      setActive('Chat');
      return true;
    }
    return false;
  };

  // Back press while the sidebar is open. This has to be shared: the sidebar is
  // a Modal, and a Modal's onRequestClose consumes the Android back press before
  // the screen-level BackHandler ever sees it - so putting the logic only in the
  // BackHandler did nothing at all while the drawer was up.
  const handleSidebarBack = () => {
    setShowMoreModal(false);
    // Re-opened BY a back press means the screen behind it is the one already
    // backed out of (Settings / Profile / Call history). Keep retracing so the
    // user lands on the tab they came from instead of bouncing back into it.
    if (sidebarViaBackRef.current) {
      sidebarViaBackRef.current = false;
      handleDashboardBack();
    }
    return true;
  };

  const switchDashboardTab = (tabId) => {
    // Cleared before the early return: picking a tab always drops the sidebar's
    // modal-section highlight, even if that tab was already active.
    setSidebarSection(null);
    cameFromSidebarRef.current = false;
    setShowMoreModal(false);
    if (active === tabId) return;
    safeVibrate(100);
    // Remember where we came from so back retraces the path rather than jumping
    // straight to the home tab.
    tabHistoryRef.current.push(active);
    setActive(tabId);
  };

  const openUserNotification = async (notification = {}) => {
    setShowNotificationPreview(false);
    const id = String(notification._id || notification.id || notification.notificationId || '');
    const isRead = Boolean(notification.isRead ?? notification.read ?? false);
    if (id && !isRead) {
      try {
        if (isLocalNotificationId(id)) await markLocalNotificationRead(id);
        else await axiosInstance.patch(`/api/notifications/${id}/read`);
      } catch (_) { /* navigation should still proceed */ }
    }
    const data = notification.data || notification.metadata || notification.meta || {};
    const target = `${notification.type || ''} ${data.type || ''} ${notification.actionUrl || ''} ${notification.title || ''}`.toLowerCase();
    if (/payment|wallet|refund/.test(target)) switchDashboardTab('Wallet');
    else if (/appointment|booking|walk[_ -]?in|queue/.test(target)) switchDashboardTab('Appointment');
    else if (/message|chat|counsel/.test(target)) switchDashboardTab('Chat');
    else if (/call|voice|video/.test(target)) switchDashboardTab('Video');
    else setTimeout(() => setShowNotifications(true), MODAL_DISMISS_MS);
    fetchNotifUnread();
  };

  const handleLogout = async () => {
    // The logout request is a network round-trip; without this guard a second
    // tap fires it again and can race the sign-out wipe below.
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const refreshToken = await AsyncStorage.getItem("refreshToken");
      await stopPushForSignedOutDevice();
      try {
        await axiosInstance.post('/api/auth/logout', { refreshToken });
      } catch (apiError) {
        console.error("Backend logout error:", apiError);
      }

      // Close this account's socket, as the doctor and staff logouts do: the
      // next account must not inherit it (its calls would be refused).
      try { socketService.disconnect(); } catch { /* ignore */ }
      await clearAllExceptDevicePreferences();
      setShowLogoutConfirm(false);
      resetToLoginScreen(navigation);
    } catch (error) {
      console.error("Logout error:", error);
      await stopPushForSignedOutDevice();
      try { socketService.disconnect(); } catch { /* ignore */ }
      await clearAllExceptDevicePreferences();
      setShowLogoutConfirm(false);
      resetToLoginScreen(navigation);
    } finally {
      setLoggingOut(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (deletingAccount) return;
    safeVibrate([220, 100, 220]);
    setDeletingAccount(true);
    try {
      await axiosInstance.delete('/api/auth/delete');
      await stopPushForSignedOutDevice();
      await clearAccountLocalData();
      setShowDeleteConfirm(false);
      setDeleteSuccess(true);
      setTimeout(() => {
        navigation.replace("RoleSelector");
      }, 1500);
    } catch (error) {
      console.error("Delete account error:", error);
      Alert.alert(
        "Delete failed",
        error?.response?.data?.message || "Could not delete your account. Please try again.",
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleAcceptCall = async (callId) => {
    launchedFromCallPushRef.current = false;
    await AsyncStorage.removeItem('pendingIncomingCallPush');
    forceStopRingtone();
    pollBlockedUntilRef.current = Date.now() + 6000;
    try {
      const storedUserId = await AsyncStorage.getItem('userId');
      if (!storedUserId) throw new Error('User ID missing');

      const acceptRes = await axiosInstance.put(
        '/api/video/calls/' + callId + '/accept',
        { acceptorId: storedUserId, acceptorType: 'user' }
      );
      if (!acceptRes.data?.success) {
        throw new Error(acceptRes.data?.error || acceptRes.data?.message || 'Failed to accept call');
      }

      const acceptedPayload =
        acceptRes.data?.call ||
        acceptRes.data?.callData ||
        acceptRes.data?.data?.call ||
        acceptRes.data?.data?.callData ||
        null;

      const incomingType = String(callerInfo.callType || callType || 'video').toLowerCase();
      const modalType = incomingType === 'audio' ? 'voice' : incomingType;
      const remoteParticipant = acceptedPayload?.initiator || callerInfo?.from || {};

      const acceptedCallData = {
        id: acceptedPayload?.id || acceptedPayload?._id || callId,
        callId,
        roomId: getStreamRoomId(acceptRes.data, acceptedPayload, callerInfo),
        streamCallId: getStreamRoomId(acceptRes.data, acceptedPayload, callerInfo),
        name: remoteParticipant?.fullName || remoteParticipant?.displayName || callerInfo.name || 'Counselor',
        type: modalType,
        callType: modalType,
        status: acceptRes.data?.status || acceptedPayload?.status || 'active',
        profilePic: remoteParticipant?.profilePhoto || callerInfo.image || null,
        phoneNumber: remoteParticipant?.phoneNumber || '',
        apiCallData: acceptedPayload,
        initiator: acceptedPayload?.initiator || callerInfo?.from,
        receiver: acceptedPayload?.receiver,
        initiatorId: acceptedPayload?.initiator?.id || acceptedPayload?.initiator?._id,
        receiverId: acceptedPayload?.receiver?.id || acceptedPayload?.receiver?._id,
        currentUserId: storedUserId,
        currentUserType: 'user',
        isIncoming: true,
      };

      setSelectedCall(acceptedCallData);
      if (modalType === 'video') setIsVideoModalOpen(true);
      else setIsVoiceModalOpen(true);
      setShowCallModal(false);
      setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
    } catch (error) {
      console.error('Error accepting call:', error);
      setShowCallModal(true);
      startIncomingRingtone(true);
    }
  };

  const handleRejectCall = async (callId) => {
    const shouldExitAfterReject = launchedFromCallPushRef.current;
    launchedFromCallPushRef.current = false;
    forceStopRingtone();
    setShowCallModal(false);
    setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
    // Block polling so the backend has time to process the reject before we poll again
    pollBlockedUntilRef.current = Date.now() + 6000;
    try {
      const storedUserId = await AsyncStorage.getItem('userId');
      if (storedUserId && callId) {
        await axiosInstance.put(
          '/api/video/calls/' + callId + '/reject',
          { userId: storedUserId, reason: 'declined' }
        ).catch(() => {});
      }
    } catch (_) {}
    await AsyncStorage.removeItem('pendingIncomingCallPush');
    if (shouldExitAfterReject && Platform.OS === 'android') {
      setTimeout(() => BackHandler.exitApp(), 100);
    }
  };

  const allMenuItems = [
    { id: "Chat", icon: "chat", label: t('dashboard:chat'), type: "material" },
    { id: "Counselor", icon: "psychology", label: t('dashboard:consultants', 'Consultants'), type: "material" },
    { id: "Appointment", icon: "event-available", label: t('dashboard:appointments', 'Appointments'), type: "material" },
    { id: "Prescription", icon: "receipt-long", label: "Prescription", type: "material" },
    { id: "Wallet", icon: "account-balance-wallet", label: t('dashboard:wallet'), type: "material" },
    { id: "Video", icon: "history", label: t('dashboard:callHistory'), type: "material" },
  ];

  const handleDirectDateChange = (event, selectedDate) => {
    if (selectedDate) {
      const newDate = new Date(directBookDateTime);
      newDate.setFullYear(selectedDate.getFullYear());
      newDate.setMonth(selectedDate.getMonth());
      newDate.setDate(selectedDate.getDate());
      setDirectBookDateTime(newDate);
    }
    if (Platform.OS === 'android') {
      setShowDirectDatePicker(false);
    }
  };

  const handleDirectTimeChange = (event, selectedTime) => {
    if (selectedTime) {
      const newDate = new Date(directBookDateTime);
      newDate.setHours(selectedTime.getHours());
      newDate.setMinutes(selectedTime.getMinutes());
      setDirectBookDateTime(newDate);
    }
    if (Platform.OS === 'android') {
      setShowDirectTimePicker(false);
    }
  };

  const handleDirectBooking = async () => {
    if (!directBookCounselor) return;
    if (!directBookDateTime || directBookDateTime.getTime() <= Date.now()) {
      Alert.alert(t('appointment:invalidTime', 'Invalid time'), t('appointment:pleaseChooseFutureDateTime', 'Please choose a future date and time.'));
      return;
    }

    try {
      setDirectBookLoading(true);
      const counselorId = directBookCounselor._id || directBookCounselor.id || directBookCounselor.counselorId;

      await axiosInstance.post('/api/appointments', {
        counselorId,
        date: directBookDateTime.toISOString(),
        notes: directBookNotes.trim(),
      });

      Alert.alert(
        t('appointment:bookedSuccessfully', 'Appointment Booked'),
        `Your appointment request was sent to ${directBookCounselor.fullName || directBookCounselor.name || 'the consultant'}.`
      );
      setShowDirectBookingModal(false);
      setDirectBookNotes('');
      setDirectBookDateTime(new Date());
    } catch (error) {
      console.error('Error booking appointment:', error);
      Alert.alert(
        t('appointment:bookingFailed', 'Booking Failed'),
        error?.response?.data?.message || t('appointment:failedToBook', 'Failed to book appointment')
      );
    } finally {
      setDirectBookLoading(false);
    }
  };

  // Profile / Call history / Settings only flip `active`, so they work straight
  // away. Help & Support and Privacy Policy are separate <Modal statusBarTranslucent navigationBarTranslucent>s, and React
  // Native will not mount a second Modal while the sidebar Modal is still
  // dismissing - the open call was simply swallowed. Let the sidebar finish
  // fading out first.
  const closeSidebarThen = (open) => {
    sidebarViaBackRef.current = false;
    // Sidebar stays open behind the child. Nothing is dismissing, so the child
    // Modal mounts immediately - and closing it reveals the sidebar with no gap.
    cameFromSidebarRef.current = true;
    open();
  };

  // Dismissing a screen opened from the sidebar just uncovers the sidebar.
  const closeSidebarChild = (close) => {
    close();
    cameFromSidebarRef.current = false;
    // Drop the section highlight too. Without this the sidebar still showed
    // Help/Privacy as the active row after returning, and because every tab row
    // is gated on `!sidebarSection` none of them could light up either.
    setSidebarSection(null);
  };


  // Opening a tab from the sidebar records the sidebar as the origin, so back
  // returns there rather than to the tab that happened to be underneath.
  const openTabFromSidebar = (tabId, go) => {
    sidebarViaBackRef.current = false;
    setShowMoreModal(false);
    (go || switchDashboardTab)(tabId);
    // Set after the switch: switchDashboardTab clears this flag for ordinary
    // tab changes, and this one is not ordinary.
    cameFromSidebarRef.current = true;
  };

  const sidebarItems = [
    {
      id: 'profile',
      icon: 'person-outline',
      iconActive: 'person',
      label: t('settings:myProfile'),
      // `!sidebarSection` so a tab and a modal section are never both lit.
      isActive: !sidebarSection && active === 'profile',
      onPress: () => openTabFromSidebar('profile'),
    },
    {
      id: 'Prescription',
      icon: 'document-text-outline',
      iconActive: 'document-text',
      label: 'Prescription',
      isActive: !sidebarSection && active === 'Prescription',
      onPress: () => openTabFromSidebar('Prescription', handleMenuItemClick),
    },
    {
      id: 'Video',
      icon: 'call-outline',
      iconActive: 'call',
      label: t('dashboard:callHistory'),
      isActive: !sidebarSection && active === 'Video',
      onPress: () => openTabFromSidebar('Video', handleMenuItemClick),
    },
    {
      id: 'Token',
      icon: 'ticket-outline',
      iconActive: 'ticket',
      label: t('dashboard:myToken', 'My Token'),
      isActive: !sidebarSection && active === 'Token',
      onPress: () => openTabFromSidebar('Token', handleMenuItemClick),
    },
    {
      id: 'settings',
      icon: 'settings-outline',
      iconActive: 'settings',
      label: t('settings:settings'),
      isActive: !sidebarSection && active === 'settings',
      // Routed through switchDashboardTab so it clears sidebarSection too.
      onPress: () => openTabFromSidebar('settings'),
    },
    {
      id: 'help',
      icon: 'help-circle-outline',
      iconActive: 'help-circle',
      label: t('settings:helpSupport'),
      isActive: sidebarSection === 'help',
      onPress: () => {
        setSidebarSection('help');
        closeSidebarThen(() => setShowHelpSupport(true));
      },
    },
    {
      id: 'privacy',
      icon: 'shield-checkmark-outline',
      iconActive: 'shield-checkmark',
      label: t('settings:privacyPolicy'),
      isActive: sidebarSection === 'privacy',
      onPress: () => {
        setSidebarSection('privacy');
        closeSidebarThen(() => setShowPrivacyPolicy(true));
      },
    },
  ];

  const renderContent = () => {
    switch (active) {
      case "Chat":
        return <ChatInterface setActiveTab={switchDashboardTab} onOpenCounselor={handleAIContactClick} />;
      case "Counselor":
        return (
          <CounselorTable
            initialSearchQuery={targetCounselor}
            initialOpenRequestName={openCounselorRequestTarget}
            onInitialOpenHandled={() => setOpenCounselorRequestTarget("")}
            onOpenWallet={() => {
              setWalletInitialTab('add-money');
              switchDashboardTab('Wallet');
            }}
          />
        );
      case "Appointment":
        return (
          <MyAppointmentsPanel
            onBookPress={(apt) => {
              const c = apt?.counselor || apt;
              setDirectBookCounselor(c);
              const nextSlot = new Date();
              nextSlot.setHours(nextSlot.getHours() + 1);
              setDirectBookDateTime(nextSlot);
              setDirectBookNotes("");
              setShowDirectBookingModal(true);
            }}
            onVideoCall={handleAptVideoCall}
            onVoiceCall={handleAptVoiceCall}
            onChat={handleAptChat}
          />
        );
      case "Prescription":
        return <PrescriptionScreen />;
      case "Wallet":
        return <WalletDashboard userData={userData} navigation={navigation} initialTab={walletInitialTab} />;
      case "Video":
        return <CallHistory />;
      case "Token":
        return (
          <TokenStatusScreen
            onFindDoctor={() => switchDashboardTab('Counselor')}
            onOpenAppointments={() => switchDashboardTab('Appointment')}
          />
        );
      case "profile":
        // The dashboard reads userData once on mount, so a photo changed inside
        // the profile tab left the sidebar avatar (and the header) showing the
        // old one until the app restarted. PatientProfile already fires this
        // callback after a successful save - it just was never wired up.
        return <PatientProfile onProfileUpdate={fetchUserData} />;
      case "settings":
        return (
          <UserAccountSettings
            onNavigateBack={() => handleDashboardBack()}
            onDeleteAccount={() => setShowDeleteConfirm(true)}
          />
        );
      default:
        return <ChatInterface />;
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={PATIENT.surface}
        translucent={false}
      />
      <RatingPrompt triggerKey={active} />
      <UpdateReminderModal variant="patient" />

      <CallModal
        isOpen={showCallModal}
        onClose={() => {
          forceStopRingtone();
          setShowCallModal(false);
          setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
          pollBlockedUntilRef.current = Date.now() + 6000;
        }}
        callType={callType}
        callerName={callerInfo.userName || callerInfo.name}
        callerImage={callerInfo.image}
        callData={callerInfo}
        onAcceptCall={handleAcceptCall}
        onRejectCall={handleRejectCall}
      />

      <RealVideoCallModal
        isOpen={isVideoModalOpen}
        onClose={() => {
          pollBlockedUntilRef.current = Date.now() + 6000;
          setIsVideoModalOpen(false);
          setSelectedCall(null);
          setShowCallModal(false);
          setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
        }}
        callData={selectedCall}
        onEndCall={async (callId) => {
          try {
            const storedUserId = await AsyncStorage.getItem('userId');
            if (storedUserId && callId) {
              await axiosInstance.put(
                '/api/video/calls/' + callId + '/end',
                { userId: storedUserId, endedBy: 'user' }
              ).catch(() => {});
            }
          } catch (_) {}
        }}
      />

      <RealVoiceCallModal
        isOpen={isVoiceModalOpen}
        onClose={() => {
          pollBlockedUntilRef.current = Date.now() + 6000;
          setIsVoiceModalOpen(false);
          setSelectedCall(null);
          setShowCallModal(false);
          setCallerInfo({ name: '', image: null, userId: '', userName: '', callId: '', roomId: '', waitingDuration: 0 });
        }}
        callData={selectedCall}
        onEndCall={async (callId) => {
          try {
            const storedUserId = await AsyncStorage.getItem('userId');
            if (storedUserId && callId) {
              await axiosInstance.put(
                '/api/video/calls/' + callId + '/end',
                { userId: storedUserId, endedBy: 'user' }
              ).catch(() => {});
            }
          } catch (_) {}
        }}
      />

      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.menuBtnWrapper}
          onPress={() => { sidebarViaBackRef.current = false; setShowMoreModal(true); }}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessible={true}
          accessibilityLabel="Menu"
        >
          <View style={styles.menuBtn}>
            <View style={[styles.menuLine, { width: 22 }]} />
            <View style={[styles.menuLine, { width: 22 }]} />
            <View style={[styles.menuLine, { width: 14 }]} />
          </View>
        </TouchableOpacity>

        <View style={styles.headerLeft}>
          <Text style={styles.headerName} numberOfLines={1}>
            {(() => {
              const firstName = (userData.name || 'User').split(' ')[0];
              return firstName.charAt(0).toUpperCase() + firstName.slice(1);
            })()}
          </Text>
        </View>

        <TouchableOpacity style={styles.bellBtn} activeOpacity={0.7} onPress={() => setShowQrScanner(true)}>
          <Ionicons name="qr-code-outline" size={22} color={PATIENT.primary} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.bellBtn} activeOpacity={0.7} onPress={openNotificationPreview}>
          <Ionicons name="notifications-outline" size={22} color={PATIENT.primary} />
          {notifUnread > 0 && (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>{notifUnread > 99 ? '99+' : notifUnread}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <QrScannerScreen visible={showQrScanner} onClose={() => setShowQrScanner(false)} onScanned={handleQrScanned} />
      <WalkInBookingScreen
        visible={Boolean(walkInBooking)}
        doctorId={walkInBooking?.doctorId}
        clinicId={walkInBooking?.clinicId}
        clinicName={walkInBooking?.clinicName}
        source={walkInBooking?.source}
        onClose={() => setWalkInBooking(null)}
      />

      <NotificationPreviewCard
        visible={showNotificationPreview}
        onClose={() => setShowNotificationPreview(false)}
        items={notificationPreviewItems}
        loading={notificationPreviewLoading}
        accentColor={PATIENT.primary}
        onItemPress={openUserNotification}
        onViewAll={() => {
          setShowNotificationPreview(false);
          setTimeout(() => setShowNotifications(true), MODAL_DISMISS_MS);
        }}
      />

      {/* MAIN CONTENT */}
      <View style={[styles.contentContainer, { marginBottom: bottomNavHeight }]}>
        <ResponsiveContent>{renderContent()}</ResponsiveContent>
      </View>

      {/* CHAT POPUP */}
      {chatOpen && (
        <ChatPopup
          messages={chatMessages}
          newMessage={newMessage}
          setNewMessage={setNewMessage}
          sendMessage={sendMessage}
          isLoading={isLoading}
          onClose={() => {
            setShowResetChatConfirm(false);
            setChatOpen(false);
          }}
          onReset={handleResetChat}
          showResetConfirm={showResetChatConfirm}
          onCancelReset={cancelResetChat}
          onConfirmReset={confirmResetChat}
          onCounselorPress={handleAIContactClick}
          selectedLang={selectedLang}
          userPhoto={userData.profilePhoto}
        />
      )}

      {/* BOTTOM NAVIGATION */}
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomNav,
          {
            height: bottomNavHeight,
            paddingBottom: bottomNavPaddingBottom,
          },
        ]}
      >
        {[
          { id: 'Chat', icon: 'chatbubble-ellipses-outline', iconActive: 'chatbubble-ellipses', label: t('dashboard:chat') },
          // Same doctor-with-stethoscope glyph as the web's Consultants tab.
          { id: 'Counselor', fa5: 'user-md', label: t('dashboard:consultants', 'Consultants') },
        ].map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={styles.navItem}
            onPress={() => handleMenuItemClick(tab.id)}
            activeOpacity={0.7}
          >
            {tab.fa5 ? (
              <Icon
                name={tab.fa5}
                solid
                size={20}
                color={active === tab.id ? PATIENT.primary : PATIENT.textMuted}
              />
            ) : (
              <Ionicons
                name={active === tab.id ? tab.iconActive : tab.icon}
                size={22}
                color={active === tab.id ? PATIENT.primary : PATIENT.textMuted}
              />
            )}
            <Text
              style={[styles.navLabel, active === tab.id && styles.navLabelActive]}
              numberOfLines={2}
              maxFontSizeMultiplier={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}

        {/* Spacer for the centre AI button */}
        <View style={styles.navCenterSpacer} />

        {[
          { id: 'Appointment', icon: 'calendar-outline', iconActive: 'calendar', label: t('dashboard:appointments', 'Appointments') },
          { id: 'Wallet', icon: 'wallet-outline', iconActive: 'wallet', label: t('dashboard:wallet') },
        ].map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={styles.navItem}
            onPress={() => handleMenuItemClick(tab.id)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={active === tab.id ? tab.iconActive : tab.icon}
              size={22}
              color={active === tab.id ? PATIENT.primary : PATIENT.textMuted}
            />
            <Text
              style={[styles.navLabel, active === tab.id && styles.navLabelActive]}
              numberOfLines={2}
              maxFontSizeMultiplier={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* AI FLOATING BUTTON — centred above the bottom nav */}
      <HumaeliAiButton
        style={[styles.aiButton, { bottom: aiButtonBottom }]}
        onPress={() => setChatOpen(true)}
        unreadCount={unreadCount}
        showBadge={!chatOpen}
      />

      {/* SIDEBAR DRAWER */}
      <Modal statusBarTranslucent navigationBarTranslucent
        transparent
        visible={showMoreModal}
        animationType="fade"
        onRequestClose={handleSidebarBack}
      >
        <View style={styles.sidebarRoot} pointerEvents="auto">
          {/* Explicit insets instead of SafeAreaView: inside this translucent
              Modal (its own Android window) SafeAreaView reported a 0 top
              inset, so the user card sat under the status bar icons. */}
          <View
            style={[
              styles.sidebar,
              {
                paddingTop: sidebarTopInset + 12,
                paddingBottom: dashboardBottomInset + 12,
                paddingLeft: navInsets.left + 14,
              },
            ]}
          >
            {/* User card — green gradient */}
            <LinearGradient
              colors={['#006B2C', '#01CE54']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.sbUserCard}
            >
              <TouchableOpacity
                style={styles.sbUserMain}
                activeOpacity={0.85}
                onPress={() => { setShowMoreModal(false); switchDashboardTab('profile'); }}
              >
                <View style={styles.sbAvatarWrap}>
                  {userData.profilePhoto && !avatarFailed ? (
                    <Image
                      source={{ uri: userData.profilePhoto }}
                      style={styles.sbAvatar}
                      // A dead URL used to leave an empty circle. Show initials.
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    <View style={styles.sbAvatarPlaceholder}>
                      <Text style={styles.sbAvatarText}>
                        {userData.name?.charAt(0)?.toUpperCase() || 'U'}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={styles.sbUserInfo}>
                  <Text style={styles.sbUserName} numberOfLines={1}>
                    {(() => {
                      const name = userData.name || 'User';
                      return name.length > 15 ? `${name.slice(0, 15)}...` : name;
                    })()}
                  </Text>
                  <Text style={styles.sbUserRole} numberOfLines={1}>{t('auth:userRole', 'Patient')}</Text>
                </View>
              </TouchableOpacity>
            </LinearGradient>

            {/* Menu — scrolls on short (e.g. 640dp, 3-button) phones, where it
                used to run under the navigation bar and hide Logout. flexGrow
                keeps Language/Logout pinned to the bottom on taller phones. */}
            <ScrollView
              style={styles.sbScroll}
              contentContainerStyle={styles.sbScrollContent}
              showsVerticalScrollIndicator={false}
            >
            <View style={styles.sbMenu}>
              {/* Pressable, not TouchableOpacity: opacity alone gave no visible
                  feedback, so Help and Privacy looked dead when tapped. */}
              {sidebarItems.map((item) => {
                return (
                  <Pressable
                    key={item.id}
                    style={({ pressed }) => [
                      styles.sbItem,
                      item.isActive && styles.sbItemActive,
                      pressed && styles.sbItemPressed,
                    ]}
                    onPress={item.onPress}
                    android_ripple={{ color: '#D7F0E1', borderless: false }}
                  >
                    <View style={[styles.sbIconChip, item.isActive && styles.sbIconChipActive]}>
                      <Ionicons
                        name={item.isActive ? item.iconActive : item.icon}
                        size={19}
                        color={item.isActive ? '#ffffff' : PATIENT.primary}
                      />
                    </View>
                    <Text style={[styles.sbItemText, item.isActive && styles.sbItemTextActive]}>
                      {item.label}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={17}
                      color={item.isActive ? PATIENT.primary : '#CBD5E1'}
                    />
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.sbBottomActions}>
              {/* Opens the shared language sheet; saved per user. */}
              <LanguageSelector
                userId={userId}
                role="user"
                brand={PATIENT.primary}
                triggerStyle={styles.sbItem}
              >
                <View style={styles.sbIconChip}>
                  <Ionicons name="globe-outline" size={19} color={PATIENT.primary} />
                </View>
                <Text style={styles.sbItemText}>{t('settings:language', 'Language')}</Text>
                <Ionicons name="chevron-forward" size={17} color="#CBD5E1" />
              </LanguageSelector>

              <TouchableOpacity
                style={styles.sbLogout}
                activeOpacity={0.85}
                onPress={() => { setShowMoreModal(false); setShowLogoutConfirm(true); }}
              >
                <LinearGradient
                  colors={['#DC2626', '#F87171']}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFillObject}
                />
                <View style={styles.sbLogoutIcon}>
                  <Ionicons name="log-out-outline" size={19} color="#ffffff" />
                </View>
                <Text style={styles.sbLogoutText}>{t('auth:logout')}</Text>
                <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.85)" />
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>

          <TouchableOpacity
            style={styles.sidebarBackdrop}
            activeOpacity={1}
            onPress={() => setShowMoreModal(false)}
          />
        </View>
      </Modal>

      {/* Notifications full-screen modal */}
      <Modal statusBarTranslucent navigationBarTranslucent visible={showNotifications} animationType="slide" transparent={false} onRequestClose={() => setShowNotifications(false)}>
        <NotificationScreen
          onClose={() => setShowNotifications(false)}
          onAction={(n) => {
            setShowNotifications(false);
            // n.group: the chip the card sits under (any appointment
            // notification, whatever its exact type); payments open Wallet.
            if (n.type === 'payment' || n.type === 'wallet') switchDashboardTab('Wallet');
            else if (n.group === 'appointment') switchDashboardTab('Appointment');
            else if (n.group === 'message') switchDashboardTab('Chat');
          }}
        />
      </Modal>

      {/* LOGOUT CONFIRM MODAL */}
      {/* Help & Support full-screen modal */}
      <Modal statusBarTranslucent navigationBarTranslucent visible={showHelpSupport} animationType="slide" transparent={false} onRequestClose={() => closeSidebarChild(() => setShowHelpSupport(false))}>
        <HelpSupport
          onClose={() => closeSidebarChild(() => setShowHelpSupport(false))}
          onOpenTab={switchDashboardTab}
          onOpenAiChat={() => { setShowHelpSupport(false); setChatOpen(true); }}
        />
      </Modal>

      {/* Privacy Policy full-screen modal */}
      <Modal statusBarTranslucent navigationBarTranslucent visible={showPrivacyPolicy} animationType="slide" transparent={false} onRequestClose={() => closeSidebarChild(() => setShowPrivacyPolicy(false))}>
        <PrivacyPolicy
          onClose={() => closeSidebarChild(() => setShowPrivacyPolicy(false))}
          onOpenTab={switchDashboardTab}
          onOpenHelpSupport={() => {
            setSidebarSection('help');
            setShowHelpSupport(true);
          }}
          onOpenRefund={() => {
            setWalletInitialTab('refund');
            switchDashboardTab('Wallet');
          }}
        />
      </Modal>

      <Modal statusBarTranslucent navigationBarTranslucent
        transparent={true}
        visible={showLogoutConfirm}
        animationType="fade"
        onRequestClose={() => !loggingOut && setShowLogoutConfirm(false)}
      >
        {/* Backdrop tap and Android back both dismiss, matching the rest of the
            app's sheets. Both are blocked mid-logout so the screen can't be
            dismissed while the session is being torn down. */}
        <Pressable
          style={styles.logoutOverlay}
          onPress={() => !loggingOut && setShowLogoutConfirm(false)}
        >
          <Pressable style={styles.logoutCard} onPress={() => {}}>
            <View style={styles.logoutIconRing}>
              <LinearGradient
                colors={['#006B2C', '#01CE54']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.logoutIconBadge}
              >
                <Ionicons name="log-out-outline" size={26} color="#ffffff" />
              </LinearGradient>
            </View>

            <Text style={styles.logoutTitle}>{t('settings:confirmLogout')}</Text>
            <Text style={styles.logoutMessage}>{t('settings:logoutConfirm')}</Text>

            <View style={styles.logoutActions}>
              <TouchableOpacity
                style={styles.logoutCancelBtn}
                onPress={() => setShowLogoutConfirm(false)}
                disabled={loggingOut}
                activeOpacity={0.85}
              >
                <Text style={styles.logoutCancelText}>{t('common:cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.logoutConfirmBtn, loggingOut && styles.logoutBtnBusy]}
                onPress={handleLogout}
                disabled={loggingOut}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={['#006B2C', '#01CE54']}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={styles.logoutConfirmInner}
                >
                  {loggingOut ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Ionicons name="log-out-outline" size={17} color="#ffffff" />
                      <Text style={styles.logoutConfirmText}>{t('auth:logout')}</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* DELETE CONFIRM MODAL */}
      <Modal statusBarTranslucent navigationBarTranslucent transparent={true} visible={showDeleteConfirm} animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModal}>
            <View style={styles.confirmModalHeader}>
              <Text style={styles.confirmModalTitle}>{t('settings:deleteAccount')}</Text>
            </View>
            <View style={styles.confirmModalBody}>
              <Text style={styles.confirmModalText}>{t('settings:deleteWarning')}</Text>
              <Text style={styles.confirmModalText}>Payment history will be kept.</Text>
            </View>
            <View style={styles.confirmModalFooter}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                onPress={() => setShowDeleteConfirm(false)}
                disabled={deletingAccount}
              >
                <Text style={styles.cancelBtnText}>{t('common:cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.deleteBtn, deletingAccount && styles.deleteBtnBusy]}
                onPress={handleDeleteConfirm}
                disabled={deletingAccount}
              >
                {deletingAccount ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.deleteBtnText}>{t('settings:deleteAccount')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* DELETE SUCCESS MODAL */}
      <Modal statusBarTranslucent navigationBarTranslucent transparent={true} visible={deleteSuccess} animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.confirmModal, styles.successModal]}>
            <View style={styles.confirmModalHeader}>
              <Text style={[styles.confirmModalTitle, styles.successTitle]}>
                <MaterialIcons name="check-circle" size={20} color="#10b981" /> Account Deleted!
              </Text>
            </View>
            <View style={styles.confirmModalBody}>
              <Text style={styles.confirmModalText}>Your account has been successfully deleted.</Text>
              <Text style={styles.confirmModalText}>Redirecting...</Text>
            </View>
          </View>
        </View>
      </Modal>

      {/* Avatar action chooser (from header popup) */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showAvatarChooser}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAvatarChooser(false)}
      >
        <TouchableOpacity
          style={styles.avatarChooserOverlay}
          activeOpacity={1}
          onPress={() => setShowAvatarChooser(false)}
        >
          <View style={styles.avatarChooserSheet}>
            <View style={styles.avatarChooserHandle} />
            <Text style={styles.avatarChooserTitle}>{t('profile:updateAvatar', 'Update Avatar')}</Text>

            <TouchableOpacity
              style={styles.avatarChooserOption}
              onPress={() => { setShowAvatarChooser(false); setShowAvatarBuilder(true); }}
              activeOpacity={0.8}
            >
              <View style={[styles.avatarChooserIcon, { backgroundColor: '#E6F6EC' }]}>
                <MaterialIcons name="face" size={22} color="#6366f1" />
              </View>
              <View style={styles.avatarChooserTextWrap}>
                <Text style={styles.avatarChooserOptionTitle}>{t('profile:updateAvatar', 'Update Avatar')}</Text>
                <Text style={styles.avatarChooserOptionSub}>{t('profile:createAvatarSub', 'Build a custom cartoon avatar')}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={20} color="#cbd5e1" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.avatarChooserCancel}
              onPress={() => setShowAvatarChooser(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.avatarChooserCancelText}>{t('common:cancel', 'Cancel')}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <AvatarPicker
        visible={showAvatarBuilder}
        userGender={userData?.gender}
        currentAvatarUrl={userData?.profilePhoto}
        onSelect={handleHeaderAvatarSelect}
        onClose={() => setShowAvatarBuilder(false)}
      />

      {/* Direct Booking Modal - opened from appointment "Book Now" button */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showDirectBookingModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowDirectBookingModal(false)}
      >
        <View style={styles.directBookingOverlay}>
          <View style={styles.directBookingContent}>
            <View style={styles.directBookingHeader}>
              <Text style={styles.directBookingTitle}>
                {directBookCounselor ? `Book with Dr. ${directBookCounselor.fullName || directBookCounselor.name}` : "Book Appointment"}
              </Text>
              <TouchableOpacity onPress={() => setShowDirectBookingModal(false)}>
                <Text style={styles.directBookingClose}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={styles.directBookingScroll}>
              <Text style={styles.directBookingLabel}>Date</Text>
              <TouchableOpacity
                style={styles.directBookingInput}
                onPress={() => {
                  setShowDirectDatePicker(true);
                  if (Platform.OS === 'ios') {
                    setShowDirectTimePicker(false);
                  }
                }}
              >
                <Text>{directBookDateTime.toLocaleDateString(displayLocale('en-US'), { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
              </TouchableOpacity>

              <Text style={styles.directBookingLabel}>Time</Text>
              <TouchableOpacity
                style={styles.directBookingInput}
                onPress={() => {
                  setShowDirectTimePicker(true);
                  if (Platform.OS === 'ios') {
                    setShowDirectDatePicker(false);
                  }
                }}
              >
                <Text>{directBookDateTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
              </TouchableOpacity>

              {showDirectTimePicker && Platform.OS === 'ios' && (
                <View style={styles.directBookingPickerWrap}>
                  {showDirectTimePicker && (
                    <DateTimePicker
                      value={directBookDateTime}
                      mode="time"
                      display="spinner"
                      onChange={handleDirectTimeChange}
                    />
                  )}
                </View>
              )}

              {/* The app's own calendar (month + year dropdowns), the same one
                  used for date of birth at signup. */}
              {showDirectDatePicker && (
                <DateOfBirthPicker
                  title="Select date"
                  value={directBookDateTime}
                  minimumDate={new Date()}
                  accentColor={PATIENT.primary}
                  onChange={handleDirectDateChange}
                  onClose={() => setShowDirectDatePicker(false)}
                />
              )}

              {showDirectTimePicker && Platform.OS === 'android' && (
                <DateTimePicker
                  value={directBookDateTime}
                  mode="time"
                  display="default"
                  onChange={handleDirectTimeChange}
                />
              )}

              <Text style={styles.directBookingLabel}>Notes</Text>
              <TextInput
                style={styles.directBookingTextArea}
                multiline
                numberOfLines={4}
                value={directBookNotes}
                onChangeText={setDirectBookNotes}
                placeholder="Share what you want to discuss..."
                placeholderTextColor="#94a3b8"
              />

              <Text style={styles.directBookingHint}>Sent to the consultant for confirmation.</Text>
            </ScrollView>

            <View style={styles.directBookingActions}>
              <TouchableOpacity
                style={styles.directBookingCancelBtn}
                onPress={() => setShowDirectBookingModal(false)}
              >
                <Text style={styles.directBookingCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.directBookingSendBtn, directBookLoading && styles.directBookingSendBtnDisabled]}
                onPress={handleDirectBooking}
                disabled={directBookLoading}
              >
                <Text style={styles.directBookingSendText}>
                  {directBookLoading ? 'Sending...' : 'Send Request'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PATIENT.backgroundTint,
  },

  // ─── SIDEBAR DRAWER (Figma) ───────────────────────────────────────────────
  sidebarRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebar: {
    width: 276,
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    borderWidth: 1,
    borderColor: '#E6E7EC',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sidebarBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.35)',
  },
  sbUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    shadowColor: PATIENT.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 6,
  },
  sbUserMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sbAvatarWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  sbAvatar: {
    width: '100%',
    height: '100%',
  },
  sbAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sbAvatarText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
  },
  sbUserInfo: {
    flex: 1,
  },
  sbUserName: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#ffffff',
  },
  sbUserRole: {
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.75)',
    marginTop: 1,
  },
  sbScroll: {
    flex: 1,
  },
  sbScrollContent: {
    flexGrow: 1,
  },
  sbMenu: {
    marginTop: 22,
    gap: 4,
  },
  sbItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  sbIconChip: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#E6F6EC',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sbIconChipActive: {
    backgroundColor: PATIENT.primary,
  },
  sbItemActive: {
    backgroundColor: '#F4FAF6',
  },
  // Touch feedback for every row, including ones that never become active.
  sbItemPressed: {
    backgroundColor: '#E6F6EC',
  },
  sbItemText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: '#1F2937',
  },
  sbItemTextActive: {
    color: PATIENT.primary,
    fontWeight: '700',
  },
  sbBottomActions: {
    marginTop: 'auto',
    gap: 10,
  },
  sbLogout: {
    width: '100%',
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    overflow: 'hidden',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  sbLogoutIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  sbLogoutText: {
    flex: 1,
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 10 : 12,
    paddingBottom: 14,
    backgroundColor: PATIENT.surface,
    zIndex: 100,
  },
  menuBtnWrapper: {
    paddingVertical: 8,
    paddingHorizontal: 8,
    marginRight: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuBtn: {
    justifyContent: 'center',
    gap: 4,
  },
  menuLine: {
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#111827',
  },
  headerLeft: {
    flex: 1,
    justifyContent: 'center',
  },
  headerName: {
    fontSize: 16.5,
    fontWeight: '700',
    color: PATIENT.text,
  },
  bellBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: PATIENT.danger,
    borderWidth: 1.5,
    borderColor: PATIENT.surface,
  },
  bellBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: PATIENT.danger,
    borderWidth: 1.5,
    borderColor: PATIENT.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '800',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  // Profile Image
  profileImageWrapper: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: '#2563EB',
    backgroundColor: '#E6F6EC',
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileImageHeader: {
    width: '100%',
    height: '100%',
    borderRadius: 23,
  },
  profileImagePlaceholderHeader: {
    width: '100%',
    height: '100%',
    borderRadius: 23,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInitialsHeader: {
    fontSize: 17,
    fontWeight: '700',
    color: '#ffffff',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: '#22c55e',
    borderWidth: 2.5,
    borderColor: '#ffffff',
  },

  // Dim backdrop behind the full-width dropdown (tap to close)
  dropdownBackdrop: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 66 : 70,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    zIndex: 200,
    elevation: 20,
  },
  // Profile Dropdown - full width, with a small gap below the navbar
  profileDropdown: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 70 : 72,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 14,
    elevation: 21,
    zIndex: 201,
    borderWidth: 1,
    borderColor: '#eef2f7',
  },
  dropdownHeader: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    backgroundColor: '#f8fafc',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#eef2f7',
  },
  avatarChooserOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  avatarChooserSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
  },
  avatarChooserHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#e2e8f0',
    marginBottom: 16,
  },
  avatarChooserTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 16,
  },
  avatarChooserOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  avatarChooserIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarChooserTextWrap: {
    flex: 1,
  },
  avatarChooserOptionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  avatarChooserOptionSub: {
    fontSize: 12.5,
    color: '#94a3b8',
    marginTop: 2,
  },
  avatarChooserCancel: {
    marginTop: 14,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  avatarChooserCancelText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#64748b',
  },
  dropdownAvatarWrap: {
    position: 'relative',
  },
  dropdownAvatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  dropdownAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#2563EB',
  },
  dropdownAvatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#2563EB',
  },
  dropdownAvatarText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  dropdownUserInfo: {
    flex: 1,
  },
  dropdownUserName: {
    color: '#1e293b',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },
  dropdownUserEmail: {
    color: '#64748b',
    fontSize: 12,
  },
  dropdownItems: {
    width: '100%',
    paddingVertical: 6,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 20,
  },
  dropdownItemText: {
    flex: 1,
    fontSize: 15,
    color: '#1e293b',
    fontWeight: '500',
  },
  dropdownDivider: {
    height: 1,
    backgroundColor: '#f0f0f0',
    marginVertical: 4,
  },
  logoutDropdownItem: {
    backgroundColor: '#fff5f5',
  },
  logoutText: {
    color: '#ef4444',
  },
  
  // Main Content
  contentContainer: {
    flex: 1,
  },

  appointmentsRoot: {
    flex: 1,
    backgroundColor: PATIENT.backgroundTint,
  },

  // Top bar: tabs + filters
  appointmentsTopBar: {
    backgroundColor: PATIENT.backgroundTint,
    paddingTop: 12,
    paddingBottom: 4,
  },
  appointmentsTabRow: {
    flexDirection: "row",
    backgroundColor: PATIENT.surface,
    borderRadius: 12,
    padding: 4,
    marginBottom: 4,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: PATIENT.border,
  },
  appointmentSearchBox: {
    minHeight: 46,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PATIENT.border,
    backgroundColor: PATIENT.surface,
  },
  appointmentSearchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    color: PATIENT.text,
    fontSize: 14,
  },
  aptTabBtn: {
    flex: 1,
    borderRadius: 9,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  aptTabBtnActive: {
    backgroundColor: "transparent",
  },
  aptTabText: {
    color: PATIENT.textSecondary,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  aptTabTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  // List
  appointmentsList: {
    paddingHorizontal: 16,
    // Clears the bottom nav at its tallest (68 + a ~48px gesture inset).
    paddingBottom: 130,
    paddingTop: 14,
    gap: 12,
  },
  appointmentLoaderWrap: {
    alignItems: "center",
    paddingVertical: 60,
    gap: 12,
  },
  appointmentLoaderText: {
    color: "#6b7280",
    fontSize: 13,
    fontWeight: "500",
  },
  appointmentEmptyCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    paddingVertical: 48,
    paddingHorizontal: 24,
    alignItems: "center",
    shadowColor: "#4f46e5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 16,
    elevation: 3,
  },
  appointmentEmptyTitle: {
    marginTop: 14,
    color: "#0f172a",
    fontSize: 17,
    fontWeight: "700",
  },
  appointmentEmptySubtitle: {
    marginTop: 6,
    color: "#94a3b8",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 20,
  },
  providerHistoryHeader: {
    backgroundColor: PATIENT.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#D8EEE0",
    padding: 14,
    marginBottom: 2,
  },
  providerBackBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    marginBottom: 12,
  },
  providerBackText: {
    color: PATIENT.primary,
    fontSize: 12.5,
    fontWeight: "800",
  },
  providerHistoryPerson: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  providerHistoryAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#E6F6EC",
  },
  providerHistoryName: {
    color: PATIENT.text,
    fontSize: 17,
    fontWeight: "800",
  },
  providerHistoryMeta: {
    color: PATIENT.textSecondary,
    fontSize: 12.5,
    marginTop: 3,
  },
  providerAppointmentFilters: {
    backgroundColor: PATIENT.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D8EEE0',
    padding: 12,
    gap: 9,
  },
  providerDateFilterTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  providerDateFilterTitle: {
    color: PATIENT.text,
    fontSize: 13.5,
    fontWeight: '800',
  },
  providerClearFiltersText: {
    color: PATIENT.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  providerDateFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  providerDateField: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: PATIENT.border,
    backgroundColor: '#F8FCFA',
  },
  providerDateFieldActive: {
    borderColor: PATIENT.primary,
    backgroundColor: '#EEF9F2',
  },
  providerDateLabel: {
    color: PATIENT.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  providerDateValue: {
    color: PATIENT.text,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  providerStatusValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  providerStatusOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.12)',
  },
  providerStatusDropdown: {
    position: 'absolute',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PATIENT.border,
    backgroundColor: PATIENT.surface,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 12,
  },
  providerStatusOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  providerStatusOptionActive: {
    backgroundColor: '#EEF9F2',
  },
  providerStatusOptionText: {
    color: PATIENT.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  providerStatusOptionTextActive: {
    color: PATIENT.primary,
    fontWeight: '800',
  },
  // Appointment list inside a doctor / consultant: columns line up like a
  // table, but with no grid — a soft header and hairline row dividers.
  aptTable: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E8F1EC',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    shadowColor: '#0B3B1F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  aptTableHeader: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
  },
  aptTableHeadCell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  aptTableLastCell: {},
  aptTableHeadText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  aptTableArrow: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aptTableFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: '#F2FAF5',
    borderBottomWidth: 1,
    borderBottomColor: '#E8F1EC',
  },
  aptTableFilterText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  aptTableRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  aptTableRowMain: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 54,
  },
  aptTableCell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  aptTableCellText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#1E293B',
    textAlign: 'center',
  },
  aptTableSerialText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
  aptTableStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 6,
  },
  aptTableStatusText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  aptColSerial: { width: 44, paddingHorizontal: 2 },
  aptColDate: { width: 126 },
  aptColTime: { width: 96 },
  aptColToken: { width: 76 },
  aptColType: { width: 108 },
  aptColClinic: { width: 150 },
  aptColStatus: { width: 128 },
  aptColVitals: { width: 108 },
  aptColReview: { width: 122 },
  aptColActions: { width: 306, gap: 6 },
  aptScrollHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
  },
  aptScrollTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  aptScrollThumb: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 2,
    backgroundColor: PATIENT.primary,
  },
  aptScrollHintLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  aptScrollHintText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: PATIENT.primary,
  },
  aptPager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  aptPagerInfo: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  aptPagerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  aptPagerBtn: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aptPagerBtnActive: {
    backgroundColor: PATIENT.primary,
    borderColor: PATIENT.primary,
  },
  aptPagerBtnDisabled: {
    backgroundColor: '#F8FAFC',
  },
  aptPagerBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  aptPagerBtnTextActive: {
    color: '#FFFFFF',
  },
  aptPageSizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  aptPageSizeLabel: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  aptPagerGap: {
    fontSize: 13,
    fontWeight: '700',
    color: '#94A3B8',
    paddingHorizontal: 2,
  },
  aptTableMutedText: {
    fontSize: 12.5,
    color: '#94A3B8',
  },
  aptTableStars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FEF3C7',
  },
  aptTableRatedText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#B45309',
  },
  aptTableLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
  },
  aptTableLinkText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: PATIENT.primary,
  },
  aptTableRateText: {
    color: '#B45309',
  },
  // "Rate" is an action, so an outlined button — a bare star next to it read
  // like a 1-star rating.
  aptTableRateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFFFF',
  },
  aptTableActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 9,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFE3CC',
    backgroundColor: '#F2FAF5',
  },
  aptTableActionDanger: {
    borderColor: '#F5C2BD',
    backgroundColor: '#FEF3F2',
  },
  aptTableDangerText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#B42318',
  },
  aptTableRowActions: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#F1F5F9',
  },
  aptMenuSortLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aptMenuDivider: {
    height: 1,
    backgroundColor: PATIENT.border,
    marginVertical: 6,
  },
  aptMenuDateLabel: {
    flexShrink: 1,
  },
  aptMenuDateValue: {
    flexShrink: 1,
    marginLeft: 8,
    fontSize: 12,
    fontWeight: '700',
    color: PATIENT.primary,
  },
  aptRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 6,
  },
  aptRangeField: {
    flex: 1,
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PATIENT.border,
    backgroundColor: '#F8FAFC',
  },
  aptRangeFieldActive: {
    borderColor: PATIENT.primary,
    backgroundColor: '#EEF9F2',
  },
  aptRangeFieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: PATIENT.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  aptRangeFieldValue: {
    marginTop: 2,
    fontSize: 12.5,
    fontWeight: '700',
    color: PATIENT.primary,
  },
  aptRangeFieldPlaceholder: {
    color: '#94A3B8',
  },
  aptMenuSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: PATIENT.textSecondary,
    paddingHorizontal: 12,
    paddingVertical: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  aptMenuFilterList: {
    maxHeight: 264,
  },
  providerDateEmptyClear: {
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#EEF9F2',
    borderWidth: 1,
    borderColor: '#B9E4C8',
  },
  providerDateEmptyClearText: {
    color: PATIENT.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  providerCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#D8EEE0",
    backgroundColor: PATIENT.surface,
    overflow: 'hidden',
    shadowColor: "#0B3B1F",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  providerCardMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 92,
    padding: 14,
  },
  providerCardAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "#E6F6EC",
  },
  providerCardBody: {
    flex: 1,
    minWidth: 0,
  },
  providerCardName: {
    color: PATIENT.text,
    fontSize: 15.5,
    fontWeight: "800",
  },
  providerCardSpec: {
    color: PATIENT.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  providerCardStats: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  providerCardStat: {
    color: PATIENT.primary,
    fontSize: 11.5,
    fontWeight: "700",
    backgroundColor: "#F0FAF4",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },

  // Card
  appointmentCard: {
    backgroundColor: PATIENT.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E8F1EC",
    overflow: "hidden",
    shadowColor: "#0B3B1F",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 3,
  },
  // Thin status-coloured strip on the card's left edge.
  // Soft tinted strip holding the date and time.
  aptInfoStrip: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 18,
    marginRight: 14,
    marginTop: 14,
    marginBottom: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "#F3FBF6",
    borderWidth: 1,
    borderColor: "#E1F4E8",
  },
  aptInfoItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  aptInfoTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  aptInfoLabel: {
    fontSize: 10.5,
    color: PATIENT.textMuted,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 1,
  },
  aptInfoDivider: {
    width: 1,
    alignSelf: "stretch",
    backgroundColor: "#D7EFE0",
    marginHorizontal: 10,
  },
  appointmentCardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingLeft: 18,
    paddingRight: 14,
    paddingTop: 16,
  },
  aptAvatarWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
    backgroundColor: "#E6F6EC",
    borderWidth: 2,
    borderColor: "#DCF5E6",
  },
  appointmentAvatar: {
    width: "100%",
    height: "100%",
  },
  appointmentMetaColumn: {
    flex: 1,
    paddingTop: 2,
  },
  aptNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  appointmentDoctorName: {
    color: PATIENT.text,
    fontSize: 15.5,
    fontWeight: "800",
    flexShrink: 1,
  },
  appointmentSpecialization: {
    color: PATIENT.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
    fontWeight: "500",
  },
  aptSpecRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  aptSpecText: {
    flexShrink: 1,
  },
  aptSpecMore: {
    marginTop: 2,
    borderRadius: 9,
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  aptSpecMoreText: {
    fontSize: 11,
    fontWeight: "800",
    color: PATIENT.primary,
  },
  aptMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 4,
    rowGap: 6,
    marginTop: 6,
  },
  // "Doctor" / "Consultant" tag on provider and appointment cards.
  // Kept quiet on purpose: a neutral chip with a small coloured dot, so it
  // labels the card without competing with the name or the status pill.
  roleBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
  },
  roleBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  roleBadgeDotDoctor: {
    backgroundColor: "#0D9488",
  },
  roleBadgeDotConsultant: {
    backgroundColor: "#2563EB",
  },
  roleBadgeText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#475569",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  roleBadgeInMeta: {
    marginRight: 6,
  },
  providerNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  providerNameText: {
    flexShrink: 1,
  },
  aptMetaText: {
    fontSize: 12,
    color: PATIENT.textSecondary,
    fontWeight: "500",
  },
  // Small amber "⭐ 4.2" pill — only for a doctor / consultant who has a rating.
  ratingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginLeft: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  // No experience before it: sit flush with the row start.
  newRatingBadgeFirst: {
    marginLeft: 0,
  },
  ratingPillText: {
    fontSize: 11,
    color: "#92400E",
    fontWeight: "800",
  },
  aptStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 999,
    borderWidth: 1,
  },
  aptStatusText: {
    fontSize: 11,
    textTransform: "capitalize",
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  aptStatusPending: {
    backgroundColor: "#FFF7ED",
    borderColor: "#FED7AA",
  },
  aptStatusConfirmed: {
    backgroundColor: "#ECFDF3",
    borderColor: "#BBF7D0",
  },
  aptStatusCompleted: {
    backgroundColor: "#E6F6EC",
    borderColor: "#C6EBD4",
  },
  aptStatusCanceled: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },

  aptDivider: {
    height: 1,
    backgroundColor: PATIENT.border,
    marginHorizontal: 14,
    marginTop: 14,
  },
  appointmentDateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  aptDateIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  aptTimeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: PATIENT.chipBorder,
    marginHorizontal: 6,
  },
  appointmentDateText: {
    color: PATIENT.text,
    fontSize: 12.5,
    fontWeight: "700",
  },
  appointmentActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 18,
    paddingRight: 14,
    paddingBottom: 16,
  },
  doctorAppointmentActionRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  doctorCancelBtn: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#F4C7C3",
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    backgroundColor: "#FFF5F4",
  },
  doctorCancelText: {
    color: "#B42318",
    fontSize: 12,
    fontWeight: "800",
  },
  doctorEmergencyBtn: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#F3A6B8",
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    backgroundColor: "#FFF1F2",
  },
  doctorEmergencySent: {
    borderColor: "#FDA4AF",
    backgroundColor: "#FFE4E6",
  },
  doctorEmergencyText: {
    color: "#B42318",
    fontSize: 12,
    fontWeight: "800",
  },
  doctorEmergencySentText: {
    color: "#9F1239",
  },
  actionDisabled: {
    opacity: 0.55,
  },
  emergencyModalOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
  },
  emergencyModalCard: {
    width: "100%",
    maxWidth: 430,
    borderRadius: 20,
    padding: 18,
    backgroundColor: "#FFFFFF",
  },
  emergencyModalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 14,
  },
  emergencyModalIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFF1F2",
  },
  emergencyModalTitle: {
    color: "#17243A",
    fontSize: 17,
    fontWeight: "800",
  },
  emergencyModalSubtitle: {
    color: "#64748B",
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 3,
  },
  emergencyReasonInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#17243A",
    fontSize: 14,
    textAlignVertical: "top",
  },
  emergencyHint: {
    color: "#64748B",
    fontSize: 11.5,
    marginTop: 6,
  },
  emergencyError: {
    color: "#B42318",
    fontSize: 12,
    marginTop: 8,
  },
  emergencyModalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 9,
    marginTop: 16,
  },
  emergencyCancelBtn: {
    minHeight: 42,
    paddingHorizontal: 15,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
  },
  emergencyCancelText: {
    color: "#475569",
    fontSize: 13,
    fontWeight: "700",
  },
  emergencySendBtn: {
    minHeight: 42,
    paddingHorizontal: 15,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    borderRadius: 10,
    backgroundColor: "#B42318",
  },
  emergencySendDisabled: {
    opacity: 0.55,
  },
  emergencySendText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  appointmentDetailsBtn: {
    flex: 1,
    height: 42,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#BFE9CF",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#F0FAF4",
  },
  appointmentDetailsText: {
    color: PATIENT.primary,
    fontSize: 13.5,
    fontWeight: "800",
  },
  appointmentBookBtn: {
    flex: 1,
    backgroundColor: "#4f46e5",
    borderRadius: 13,
    paddingVertical: 11,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    shadowColor: "#4f46e5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  appointmentBookText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  aptRateBtn: {
    flex: 1,
    height: 42,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#FCD9A8",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#FFF8EC",
  },
  aptRateBtnDone: {
    borderColor: "#BFE9CF",
    backgroundColor: "#F0FAF4",
  },
  aptRateText: {
    color: "#B45309",
    fontSize: 13.5,
    fontWeight: "800",
  },
  aptRateTextDone: {
    color: PATIENT.primary,
  },
  aptRateRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 16,
    marginTop: -6,
  },
  appointmentDetailsModal: {
    backgroundColor: "#ffffff",
    borderRadius: 24,
    overflow: "hidden",
    width: "88%",
    maxWidth: 420,
    maxHeight: "80%",
  },
  detailsModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f0f4f8",
    backgroundColor: "#ffffff",
  },
  detailsModalTitle: {
    color: "#0f172a",
    fontSize: 18,
    fontWeight: "800",
  },
  detailsCloseBtn: {
    backgroundColor: "#f1f5f9",
    borderRadius: 20,
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  detailsModalContent: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  detailsSectionCounselor: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f0f4f8",
  },
  detailsCounselorAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: "hidden",
    marginRight: 14,
    backgroundColor: "#f0f4f8",
  },
  detailsCounselorImage: {
    width: "100%",
    height: "100%",
  },
  detailsCounselorInfo: {
    flex: 1,
  },
  detailsCounselorName: {
    color: "#0f172a",
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 4,
  },
  detailsCounselorSpec: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "500",
  },
  detailsStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    marginBottom: 18,
    alignSelf: "flex-start",
  },
  detailsStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  detailsStatusLabel: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  detailsSection: {
    marginBottom: 18,
  },
  detailsItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: "#f9fafb",
    borderRadius: 14,
  },
  detailsItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#E6F6EC",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  detailsItemContent: {
    flex: 1,
  },
  detailsItemLabel: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 4,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  detailsItemValue: {
    color: "#0f172a",
    fontSize: 14,
    fontWeight: "600",
  },
  detailsActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#f0f4f8",
  },
  detailsActionBtn: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: "#f9fafb",
    gap: 6,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  detailsActionBtnText: {
    color: "#0f172a",
    fontSize: 12,
    fontWeight: "700",
  },
  appointmentDetailsTitle: {
    color: "#0f172a",
    fontSize: 20,
    fontWeight: "800",
    marginBottom: 16,
  },
  appointmentDetailsLine: {
    color: "#475569",
    fontSize: 14,
    marginBottom: 10,
    lineHeight: 22,
  },

  // AI FLOATING BUTTON
  // Position only — the look (and its round shadow) lives in HumaeliAiButton.
  // No elevation here: on this background-less wrapper Android drew it as a
  // faint square around the button.
  aiButton: {
    position: "absolute",
    bottom: Platform.OS === "ios" ? 42 : 28,
    left: "50%",
    marginLeft: -30,
    zIndex: 999,
  },

  // BOTTOM NAVIGATION — Figma
  bottomNav: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: PATIENT.surface,
    flexDirection: "row",
    alignItems: "center",
    height: Platform.OS === "ios" ? 84 : 68,
    borderTopWidth: 1,
    borderTopColor: PATIENT.border,
    paddingBottom: Platform.OS === "ios" ? 20 : 6,
    paddingHorizontal: 4,
    zIndex: 998,
  },
  navItem: {
    flex: 1,
    minWidth: 0,
    height: 54,
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 2,
  },
  navCenterSpacer: {
    width: 64,
    flexShrink: 0,
  },
  navLabel: {
    width: "100%",
    minHeight: 24,
    fontSize: 10,
    lineHeight: 12,
    fontWeight: "600",
    color: PATIENT.textMuted,
    textAlign: "center",
    includeFontPadding: false,
  },
  navLabelActive: {
    color: PATIENT.primary,
    fontWeight: "700",
  },

  // Chat Popup Styles
  chatPopupOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    // Padding is applied on THIS view (to reserve room for the keyboard) and
    // padding renders inside the element's own background, so putting the
    // scrim color here (not just on chatPopupBackdrop) also dims that
    // reserved strip below the popup card instead of leaving it a bare gap.
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  chatPopupBackdrop: {
    flex: 1,
    minHeight: 0,
    // No scrim of its own: chatPopupOverlay already dims the whole screen.
    // A second 50% layer here made the area above the popup darker than the
    // strip beside its rounded corners, so a lighter square showed around
    // both top corners.
  },
  chatPopupKeyboardFill: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
  },
  chatPopup: {
    width: '100%',
    maxHeight: '100%',
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    // NOT `overflow: 'hidden'` here — combining that with `elevation` on
    // Android draws the elevation shadow as a plain rectangle instead of
    // following the rounded corners, so a square outline pokes out past the
    // rounded top edges. The rounded shadow itself doesn't need clipping;
    // only the header/content inside does, so clipping moved to
    // chatPopupClip below.
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    // No elevation shadow on Android: with only the TOP corners rounded,
    // Android draws it square, leaving a thin dark edge outside both rounded
    // corners. The scrim behind already separates the popup; iOS keeps its
    // shadow.
    elevation: Platform.OS === 'android' ? 0 : 12,
  },
  chatPopupClip: {
    flex: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  chatPopupHeader: {
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  // flex:1 lets this column give way to the action icons; without it the title
  // kept its intrinsic width and overlapped the reset/close buttons.
  chatHeaderInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  chatHeaderText: {
    flex: 1,
  },
  chatAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  chatAvatarSmall: {
    width: 32,
    height: 32,
  },
  userAvatar: {
    backgroundColor: "transparent",
  },
  chatHeaderTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#ffffff",
    letterSpacing: -0.2,
  },
  chatStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 3,
  },
  chatStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#4ADE80",
  },
  chatStatus: {
    fontSize: 11,
    color: "rgba(255,255,255,0.9)",
    fontWeight: "500",
  },
  chatHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  chatIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  chatIconBtnDisabled: {
    opacity: 0.45,
  },
  chatPopupBody: {
    flex: 1,
    padding: 16,
    backgroundColor: "#f8f9fa",
  },
  chatPopupBodyContent: {
    paddingBottom: 8,
  },
  chatMessageWrapper: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 12,
    maxWidth: "85%",
  },
  chatMessageWrapperUser: {
    alignSelf: "flex-end",
    flexDirection: "row-reverse",
  },
  chatMessageWrapperAi: {
    alignSelf: "flex-start",
  },
  // Column holding the bubble. flexShrink lets it size to the bubble's content
  // instead of stretching to fill the row.
  chatBubbleColumn: {
    flexShrink: 1,
    alignItems: "flex-start",
  },
  chatBubbleColumnUser: {
    alignItems: "flex-end",
  },
  chatBubble: {
    padding: 10,
    borderRadius: 18,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#eaeaea",
    flexShrink: 1,
  },
  chatBubbleUser: {
    backgroundColor: "#006B2C",
    borderColor: "#006B2C",
  },
  chatBubbleText: {
    fontSize: 14,
    color: "#333",
    lineHeight: 20,
  },
  chatBubbleImage: {
    width: 180,
    height: 140,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: "#e2e8f0",
  },
  chatCounselorMention: {
    color: "#1d4ed8",
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  chatBubbleTextUser: {
    color: "#ffffff",
  },
  speakBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 5,
    marginLeft: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#E6F6EC",
    alignSelf: "flex-start",
  },
  speakBtnActive: {
    backgroundColor: "#FEE2E2",
  },
  speakBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#006B2C",
  },
  speakBtnTextActive: {
    color: "#ef4444",
  },
  resetConfirmOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    justifyContent: "center",
    alignItems: "center",
    padding: 22,
    backgroundColor: "rgba(15, 23, 42, 0.48)",
  },
  resetConfirmCard: {
    width: "100%",
    maxWidth: 330,
    borderRadius: 22,
    padding: 20,
    backgroundColor: "#ffffff",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(226, 232, 240, 0.9)",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 18,
  },
  resetConfirmIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  resetConfirmTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
  },
  resetConfirmText: {
    marginTop: 8,
    color: "#64748b",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  resetConfirmActions: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  resetConfirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  resetCancelBtn: {
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  resetStartBtn: {
    backgroundColor: "#006B2C",
  },
  resetBtnDisabled: {
    opacity: 0.6,
  },
  resetCancelText: {
    color: "#475569",
    fontSize: 14,
    fontWeight: "700",
  },
  resetStartText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
  },
  chatPopupFooter: {
    padding: 12,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#eaeaea",
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  chatInputPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "#F1F5F9",
    borderRadius: 22,
    paddingLeft: 16,
    paddingRight: 48,
    // minHeight rather than height, so the pill expands as the input wraps.
    minHeight: 44,
    paddingVertical: 4,
    position: "relative",
  },
  chatInput: {
    flex: 1,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 0,
    fontSize: 14,
    lineHeight: 20,
    color: "#0f172a",
    // ~4 lines before it starts scrolling internally.
    maxHeight: 96,
    minHeight: 36,
  },
  chatInputMicBtn: {
    position: "absolute",
    right: 5,
    bottom: 4,
    marginLeft: 0,
  },
  sendBtn: {
    width: 44,
    height: 44,
    backgroundColor: "#006B2C",
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "flex-end",
    shadowColor: "#006B2C",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },

  loadingDots: {
    flexDirection: "row",
    gap: 6,
  },
  loadingDot: {
    width: 8,
    height: 8,
    backgroundColor: "#006B2C",
    borderRadius: 4,
  },

  // Call Modal Styles
  // ─── Glass incoming-call popup (rich animations) ──────────────────────────
  // ─── Incoming call screen (Figma: clean white, ripple rings) ──────────────
  callScreen: {
    flex: 1,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 70,
    paddingBottom: 56,
    paddingHorizontal: 24,
  },
  callHeadWrap: {
    alignItems: "center",
  },
  callKicker: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.6,
    color: "#94A3B8",
    textTransform: "uppercase",
  },
  callName: {
    fontSize: 30,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 12,
    textAlign: "center",
  },
  callLocRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
  },
  callLocText: {
    fontSize: 13.5,
    color: "#94A3B8",
    fontWeight: "500",
  },
  callAvatarZone: {
    width: 240,
    height: 240,
    alignItems: "center",
    justifyContent: "center",
  },
  callRing: {
    position: "absolute",
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
  },
  callAvatarOuter: {
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  callAvatar: {
    width: 118,
    height: 118,
    borderRadius: 59,
    overflow: "hidden",
  },
  callAvatarImg: {
    width: "100%",
    height: "100%",
  },
  callAvatarFallback: {
    width: "100%",
    height: "100%",
    backgroundColor: PATIENT.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  callAvatarInitial: {
    color: "#ffffff",
    fontSize: 44,
    fontWeight: "700",
  },
  encryptedBadge: {
    position: "absolute",
    bottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#EAF6FF",
    borderWidth: 1,
    borderColor: "#D3E9F7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  encryptedText: {
    fontSize: 9.5,
    fontWeight: "800",
    color: "#0E7552",
    letterSpacing: 0.6,
  },
  callActionsRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 56,
  },
  callActionCol: {
    alignItems: "center",
    gap: 10,
  },
  callFab: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: "center",
    justifyContent: "center",
  },
  callFabDecline: {
    backgroundColor: "#EF4444",
    shadowColor: "#EF4444",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.32,
    shadowRadius: 10,
    elevation: 7,
  },
  callFabAccept: {
    backgroundColor: "#00875A",
    shadowColor: "#00875A",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.32,
    shadowRadius: 10,
    elevation: 7,
  },
  callActionLabel: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#64748B",
  },

  callBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  callBackdropTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(20, 12, 40, 0.45)",
  },
  glassCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.45,
    shadowRadius: 30,
    elevation: 20,
  },
  glassCardGradient: {
    paddingHorizontal: 26,
    paddingTop: 22,
    paddingBottom: 28,
    alignItems: "center",
  },
  callTopRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginBottom: 18,
  },
  callTopPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  callTopPillText: {
    color: "#fdf4ff",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  avatarWrap: {
    width: 150,
    height: 150,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  waveRing: {
    position: "absolute",
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.55)",
  },
  avatarGradient: {
    width: 110,
    height: 110,
    borderRadius: 55,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.35)",
    overflow: "hidden",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
    borderRadius: 55,
  },
  avatarInitial: {
    fontSize: 44,
    fontWeight: "800",
    color: "#ffffff",
    letterSpacing: 0.5,
  },
  callerName: {
    fontSize: 24,
    fontWeight: "700",
    color: "#ffffff",
    letterSpacing: 0.3,
    marginBottom: 6,
    textAlign: "center",
  },
  ringingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 26,
  },
  ringingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#fda4af",
  },
  ringingText: {
    color: "rgba(253, 244, 255, 0.85)",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    width: "100%",
    paddingHorizontal: 16,
    marginTop: 4,
  },
  actionCol: {
    alignItems: "center",
    gap: 10,
  },
  fab: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 10,
  },
  fabReject: {
    backgroundColor: "#ef4444",
  },
  fabAccept: {},
  actionLabel: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.4,
  },

  // Video Call Modal Styles
  videoCallModalOverlay: {
    flex: 1,
    backgroundColor: "#000000",
  },
  videoCallModal: {
    flex: 1,
    backgroundColor: "#000000",
  },
  videoBackground: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  remoteVideoPlaceholder: {
    alignItems: "center",
  },
  remoteAvatar: {
    width: 120,
    height: 120,
    borderRadius: 60,
    marginBottom: 20,
  },
  remoteName: {
    color: "#ffffff",
    fontSize: 24,
    fontWeight: "600",
    marginBottom: 10,
  },
  videoLoading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  videoLoadingText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 14,
  },
  localVideoPreview: {
    position: "absolute",
    bottom: 20,
    right: 20,
    width: 100,
    height: 140,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#2A8A51",
  },
  localVideoPlaceholder: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  localVideoText: {
    color: "#ffffff",
    fontSize: 12,
    marginTop: 4,
  },
  videoCallControls: {
    position: "absolute",
    bottom: 30,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  videoCallBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
  },
  endCallBtn: {
    backgroundColor: "#ef4444",
  },

  // Voice Call Modal Styles
  voiceCallModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.95)",
    justifyContent: "center",
    alignItems: "center",
  },
  voiceCallModal: {
    backgroundColor: "#1a1a2e",
    borderRadius: 32,
    padding: 40,
    width: "85%",
    maxWidth: 400,
  },
  voiceCallContent: {
    alignItems: "center",
  },
  voiceCallerAvatar: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: "#2A8A51",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  voiceAvatar: {
    width: "100%",
    height: "100%",
    borderRadius: 60,
  },
  voiceCallerName: {
    fontSize: 24,
    fontWeight: "600",
    color: "#ffffff",
    marginBottom: 8,
  },
  voiceCallStatus: {
    fontSize: 14,
    color: "#2A8A51",
    marginBottom: 32,
  },
  voiceCallBtn: {
    width: 70,
    height: 70,
    borderRadius: 35,
    justifyContent: "center",
    alignItems: "center",
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  // Premium More Modal Styles
  premiumMoreModal: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    width: "100%",
    height: "75%",
    position: 'absolute',
    bottom: 0,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 25,
  },
  premiumMoreHeader: {
    padding: 24,
    paddingTop: 12,
    alignItems: "center",
  },
  premiumHeaderLine: {
    width: 40,
    height: 4,
    backgroundColor: "rgba(255,255,255,0.3)",
    borderRadius: 2,
    marginBottom: 20,
  },
  premiumHeaderTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
  },
  premiumMoreTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#ffffff",
    letterSpacing: 0.5,
  },
  premiumCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
  },
  premiumMoreBody: {
    flex: 1,
    padding: 24,
    backgroundColor: "#ffffff",
  },
  premiumMoreSection: {
    marginBottom: 28,
  },
  premiumSectionTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#94a3b8",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 16,
    marginLeft: 4,
  },
  premiumGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  premiumListItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    padding: 12,
    borderRadius: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#f1f5f9",
  },
  premiumListIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 16,
  },
  premiumListText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: "#334155",
  },
  premiumLogoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ef4444",
    padding: 16,
    borderRadius: 16,
    gap: 12,
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  premiumLogoutText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "700",
  },
  premiumDeleteBtn: {
    alignItems: "center",
    padding: 16,
    marginTop: 8,
  },
  premiumDeleteText: {
    color: "#94a3b8",
    fontSize: 13,
    fontWeight: "600",
    textDecorationLine: "underline",
  },

  confirmModal: {
    backgroundColor: "#ffffff",
    borderRadius: 24,
    width: "85%",
    maxWidth: 400,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  confirmModalHeader: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    alignItems: "center",
  },
  confirmModalTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#1e293b",
  },
  confirmModalBody: {
    padding: 24,
    alignItems: "center",
  },
  confirmModalText: {
    color: "#64748b",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  confirmModalFooter: {
    padding: 16,
    flexDirection: "row",
    gap: 12,
    justifyContent: "center",
    backgroundColor: "#f8fafc",
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  cancelBtn: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cancelBtnText: {
    color: "#475569",
    fontWeight: "700",
    fontSize: 14,
  },
  confirmLogoutBtn: {
    backgroundColor: "#ef4444",
  },
  confirmLogoutBtnText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 14,
  },

  // ── Logout confirmation ──────────────────────────────────────────────────
  // Uses the PATIENT palette and the same 20px-radius card + soft icon badge
  // language as the rest of the user-side sheets, instead of the generic
  // slate dialog with a divider header and grey footer bar.
  logoutOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
  },
  logoutCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: PATIENT.surface,
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 18,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  // Soft green halo around the gradient badge - reads as brand, not as an alarm.
  // Logging out is reversible, so the old red danger treatment overstated it.
  logoutIconRing: {
    padding: 5,
    borderRadius: 34,
    backgroundColor: "#E6F6EC",
    marginBottom: 16,
  },
  logoutIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  logoutTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: PATIENT.text,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  logoutMessage: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 21,
    color: PATIENT.textSecondary,
    textAlign: "center",
    paddingHorizontal: 4,
  },
  logoutActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 22,
    width: "100%",
  },
  logoutCancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.4,
    // Tinted rather than plain grey so the pair reads as one set.
    borderColor: "#C9EBD6",
    backgroundColor: "#F4FBF7",
    alignItems: "center",
    justifyContent: "center",
  },
  logoutCancelText: {
    color: "#0F5132",
    fontWeight: "700",
    fontSize: 14.5,
  },
  logoutConfirmBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    // Clips the gradient to the rounded corners.
    overflow: "hidden",
  },
  logoutConfirmInner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  logoutBtnBusy: {
    opacity: 0.75,
  },
  logoutConfirmText: {
    color: "#ffffff",
    fontWeight: "800",
    fontSize: 14.5,
  },
  deleteBtn: {
    backgroundColor: "#ef4444",
  },
  deleteBtnBusy: {
    opacity: 0.75,
  },
  deleteBtnText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 14,
  },
  successModal: {
    borderTopWidth: 4,
    borderTopColor: "#10b981",
  },
  successTitle: {
    color: "#10b981",
  },
  directBookingOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
  },
  directBookingContent: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "90%",
    paddingBottom: 20,
  },
  directBookingHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  directBookingTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#081625",
    flex: 1,
  },
  directBookingClose: {
    fontSize: 28,
    color: "#64748b",
    paddingLeft: 10,
  },
  directBookingScroll: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  directBookingPickerWrap: {
    marginVertical: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  directBookingLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
    marginBottom: 8,
    marginTop: 12,
  },
  directBookingInput: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: "center",
  },
  directBookingTextArea: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontFamily: Platform.OS === "ios" ? "Manrope" : "System",
    fontSize: 14,
    color: "#081625",
    textAlignVertical: "top",
    minHeight: 100,
  },
  directBookingHint: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 16,
    fontStyle: "italic",
  },
  directBookingActions: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  directBookingCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    alignItems: "center",
  },
  directBookingCancelText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#475569",
  },
  directBookingSendBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#2c50cd",
    alignItems: "center",
  },
  directBookingSendBtnDisabled: {
    backgroundColor: "#cbd5e1",
  },
  directBookingSendText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#ffffff",
  },
});
