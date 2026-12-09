import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  FlatList,
  Image,
  Modal,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  StatusBar,
  StyleSheet,
  Linking,
  useWindowDimensions,
  AppState,
} from "react-native";
import TextInput from '../../../../../../components/TranslatedTextInput';
import KeyboardSpacer from '../../../../../../components/common/KeyboardSpacer';
import Text from '../../../../../../components/TranslatedText';
import socketService from '../../../../../../services/socketService';
import axios from "axios";
import { API_BASE_URL } from "../../../../../../axiosConfig";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { useNavigation, useRoute, useFocusEffect } from "@react-navigation/native";
import { pick } from "@react-native-documents/picker";
import { SafeAreaView } from "react-native-safe-area-context";
import LinearGradient from "react-native-linear-gradient";
import Ionicons from "react-native-vector-icons/Ionicons";
import PATIENT from "../../../../../../theme/palette";
import ZoomableImageViewer from "../../../../../../components/common/ZoomableImageViewer";
import MicButton from "../../../../../../components/MicButton";
import ConsultantProfileSheet from "./ConsultantProfileSheet";
import ReportConsultantSheet from "./ReportConsultantSheet";
import {
  blockNoticeKind,
  emailConsultantReport,
  fetchChatBlockStatus,
  getBlockEntry,
  isBlockActive,
  isHiddenByBlock,
  setConsultantBlocked,
} from "../../../../../../utils/chatSafety";
import { useSpeechToText } from "../../../../../../hooks/useSpeechToText";

// Patient green theme (from Figma).
const BRAND_GRADIENT = [PATIENT.gradientFrom, PATIENT.gradientTo];
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

const isNetworkFailure = (error) => {
  if (!error) return false;
  if (error.response) return false;
  return Boolean(
    error.request ||
    ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(error.code) ||
    /network request failed|network error|timeout/i.test(String(error.message || ""))
  );
};

const toDisplayMessage = (sentMsg, fallback = {}) => ({
  id: sentMsg?.id || sentMsg?._id || fallback.id,
  messageId: sentMsg?.messageId,
  text: sentMsg?.content ?? fallback.text ?? fallback.messageContent ?? "",
  sender: "user",
  senderRole: "user",
  time: new Date(sentMsg?.createdAt || fallback.createdAt || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  fullTime: sentMsg?.createdAt || fallback.createdAt,
  contentType: sentMsg?.contentType || fallback.contentType,
  attachmentType: sentMsg?.attachmentType || sentMsg?.contentType || fallback.attachmentType || null,
  attachmentUrl: sentMsg?.attachmentUrl || fallback.attachmentUrl || null,
  attachmentName: sentMsg?.attachmentName || fallback.attachmentName || null,
  isRead: sentMsg?.isRead,
  status: "sent",
});

const normalizePhotoUrl = (photo) => {
  const raw = typeof photo === 'object' && photo
    ? photo.secure_url || photo.url || photo.path || null
    : photo;
  if (!raw || typeof raw !== 'string') return null;
  if (raw.includes('ui-avatars.com') || raw.includes('dicebear') || raw.includes('gravatar.com')) {
    return null;
  }
  if (/^(https?:|data:|file:|content:)/i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${API_BASE_URL}${raw}`;
  return `${API_BASE_URL}/${raw}`;
};

const normalizeCounselorForChat = (raw = {}) => {
  if (!raw) return null;
  const id = raw.id || raw._id || raw.counselorId || raw.userId || null;
  const name = raw.name || raw.fullName || raw.displayName || raw.counselorName || '';
  const photo = normalizePhotoUrl(
    raw.profilePhoto || raw.avatar || raw.avatarUrl || raw.profilePic || raw.photo || raw.counselorPhoto,
  );

  if (!id && !name && !photo) return null;

  return {
    ...raw,
    id,
    _id: raw._id || id,
    name: name || 'Consultant',
    fullName: raw.fullName || name || 'Consultant',
    specialization: raw.specialization || raw.specializations || '',
    online: Boolean(raw.isOnline ?? raw.online ?? false),
    isOnline: Boolean(raw.isOnline ?? raw.online ?? false),
    avatar: photo,
    avatarUrl: photo,
    avatarType: photo ? 'image' : 'text',
    profilePhoto: photo,
    phoneNumber: raw.phoneNumber || raw.phone || null,
  };
};

const getChatSearchText = (item = {}) => [
  item.text,
  item.content,
  item.message,
  item.translatedText,
  item.attachmentName,
  item.fileName,
  item.attachment?.name,
  item.type,
  item.status,
]
  .filter(Boolean)
  .join(' ')
  .toLowerCase();

const parseBlockedStatusValue = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && (value === 0 || value === 1)) return Boolean(value);
  if (typeof value !== 'string') return null;

  const normalized = value.trim().toLowerCase();
  if (['blocked', 'block', 'true', '1'].includes(normalized)) return true;
  if (['unblocked', 'unblock', 'false', '0'].includes(normalized)) return false;
  return null;
};

// Only explicit block fields are read during ordinary chat refreshes. Chat's
// generic `status` is a separate lifecycle value and must never re-block call
// buttons after the block API has successfully unblocked the conversation.
const resolveBlockedStatus = (...sources) => {
  const queue = sources.filter(Boolean);
  const visited = new Set();

  while (queue.length) {
    const source = queue.shift();
    if (!source || typeof source !== 'object' || visited.has(source)) continue;
    visited.add(source);

    const values = [
      source.isBlocked,
      source.blocked,
      source.isBlockedByCurrentUser,
      source.blockedByCurrentUser,
      source.isBlockedByUser,
      source.blockedByUser,
      source.blockStatus,
      source.blockedStatus,
    ];
    for (const value of values) {
      const parsed = parseBlockedStatusValue(value);
      if (parsed !== null) return parsed;
    }

    queue.push(source.data, source.chat, source.result);
  }

  return null;
};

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
// Conditionally import RNFS only on native platforms
let RNFS;
if (Platform.OS !== 'web') {
  RNFS = require('react-native-fs');
}
import VideoCallModal from "../CallModal/VideoCallModal";
import VoiceCallModal from "../CallModal/VoiceCallModal";
import useRingtone from "../../../../../../hooks/useRingtone";
import useScreenshotPrevent from "../../../../../../utils/useScreenshotPrevent";
import TranslatedMessageBubble from "../../../../../../components/TranslatedMessageBubble";
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import ChatSkeleton from "../../../../../../components/common/ChatSkeleton";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  describeCall,
} from "../../../../../../utils/chatCallHistory";
import {
  getCallInitiationErrorMessage,
  getNotificationOnlyCallMessage,
  getPendingCallResponseData,
  isNotificationOnlyCallResponse,
} from "../../../../../../utils/callRequestStatus";
import {
  clearCachedChatMessages,
  enqueueChatMessage,
  getCachedChatMessages,
  getPendingChatMessages,
  removePendingChatMessage,
  saveCachedChatMessages,
} from "../../../../../../utils/chatOfflineStore";

// Professional Incoming Call Modal Component with Serenity design
const IncomingCallModal = ({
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
  const { width: winWidth } = useWindowDimensions();
  const [isAccepting, setIsAccepting] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  const handleAccept = async () => {
    if (isAccepting) return;
    setIsAccepting(true);
    if (onAcceptCall && callData) {
      try {
        await onAcceptCall(callData.callId);
      } catch (error) {
        console.error("Error accepting call:", error);
      } finally {
        setIsAccepting(false);
      }
    } else {
      onClose();
      setIsAccepting(false);
    }
  };

  const handleReject = async () => {
    if (isRejecting) return;
    setIsRejecting(true);
    if (onRejectCall && callData) {
      try {
        await onRejectCall(callData.callId);
        onClose();
      } catch (error) {
        console.error("Error rejecting call:", error);
      } finally {
        setIsRejecting(false);
      }
    } else {
      onClose();
      setIsRejecting(false);
    }
  };

  if (!isOpen) return null;

  const displayName = callData?.from?.displayName || callData?.from?.fullName || callerName || "Consultant";
  const profilePhoto = callData?.from?.profilePhoto || callerImage;

  const formatRequestTime = (dateString) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const requestedTime = callData?.requestedAt ? formatRequestTime(callData.requestedAt) : "";

  return (
    <Modal transparent visible={isOpen} animationType="fade">
      <View style={styles.incomingModalOverlay}>
        <View
          style={[
            styles.incomingModal,
            callType === "video" ? styles.videoCallModal : styles.voiceCallModal,
            { width: Math.min(winWidth * 0.88, 380) },
          ]}
        >
          <View style={styles.incomingModalContent}>
            <View style={styles.incomingCallerInfo}>
              <View style={styles.incomingCallerAvatar}>
                {profilePhoto ? (
                  <Image source={{ uri: profilePhoto }} style={styles.incomingAvatarImage} />
                ) : (
                  <View style={styles.incomingAvatarPlaceholder}>
                    <Text style={styles.incomingAvatarText}>👤</Text>
                  </View>
                )}
              </View>
              <Text style={styles.incomingCallerName}>{displayName}</Text>
              <Text style={styles.launchCallType}>
                {callType === "video" ? "📹 Video Call" : "📞 Voice Call"}
              </Text>
              {requestedTime ? (
                <Text style={styles.incomingCallTime}>Received at {requestedTime}</Text>
              ) : null}
              <Text style={styles.incomingCallMessage}>
                {callData?.requestMessage || `Incoming ${callType} call...`}
              </Text>
            </View>

            <View style={styles.incomingCallControls}>
              <TouchableOpacity
                style={[styles.incomingCallBtn, styles.rejectCallBtn]}
                onPress={handleReject}
                disabled={isRejecting}
              >
                {isRejecting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.incomingCallBtnText}>{t('Decline')}</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.incomingCallBtn, styles.acceptCallBtn]}
                onPress={handleAccept}
                disabled={isAccepting}
              >
                {isAccepting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.incomingCallBtnText}>{t('Accept')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// Reusable confirm modal to replace native Alert.confirm
const ConfirmModal = ({ visible, title, message, onConfirm, onCancel, confirmText = 'Delete', cancelText = 'Cancel', destructive = false, success = false }) => {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={styles.confirmOverlay}>
        <TouchableOpacity style={styles.confirmBackdrop} activeOpacity={1} onPress={onCancel} />
        <View style={styles.confirmBox}>
          <Text style={styles.confirmTitle}>{title}</Text>
          <Text style={styles.confirmMessage}>{message}</Text>
          <View style={styles.confirmButtonsRow}>
            <TouchableOpacity style={[styles.confirmBtn, styles.confirmBtnCancel]} onPress={onCancel}>
              <Text style={styles.confirmBtnText}>{cancelText}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, !success && styles.confirmBtnConfirm, success && styles.confirmBtnGradient, destructive && styles.confirmDestructive]}
              onPress={onConfirm}
            >
              {success ? (
                <LinearGradient colors={BRAND_GRADIENT} start={GRADIENT_START} end={GRADIENT_END} style={styles.confirmGradientFill}>
                  <Text style={[styles.confirmBtnText, { color: '#fff' }]}>{confirmText}</Text>
                </LinearGradient>
              ) : (
                <Text style={[styles.confirmBtnText, destructive && { color: '#fff' }]}>{confirmText}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const ChatBox = () => {
  const insets = useSafeAreaInsets();
  const { t } = useLanguageRender();
  useScreenshotPrevent();
  const navigation = useNavigation();
  const route = useRoute();
  const { width: windowWidth } = useWindowDimensions();
  // Responsive bubble width, mirroring the web CSS breakpoints:
  // <375px → 85%, phones → 80%, tablets (≥768) → 70%.
  const bubbleMaxWidth = windowWidth >= 768 ? '70%' : windowWidth < 375 ? '85%' : '80%';
  const { id: counselorId } = route.params || {};
  const {
    chatId,
    chatMongoId,
    counselor: initialCounselor,
    user: initialUser,
    callType: launchCallType,
    callData: launchCallData,
  } = route.params || {};

  // State for current chat
  const [currentChat, setCurrentChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [callHistory, setCallHistory] = useState([]);

  const [currentCounselor, setCurrentCounselor] = useState(() => {
    if (initialCounselor) {
      return normalizeCounselorForChat(initialCounselor) || initialCounselor;
    }
    return counselorId ? normalizeCounselorForChat({ id: counselorId }) : null;
  });

  const handleMentionPress = useCallback((name) => {
    const cleanName = String(name || '').replace(/^@/, '').trim();
    if (!cleanName) return;
    navigation.navigate('UserDashboard', {
      openTab: 'Counselor',
      targetCounselor: cleanName,
      openCounselorRequest: true,
    });
  }, [navigation]);

  // Launched from the appointment tab: the call already exists server-side, so
  // just open the matching modal. Guarded by a ref so a re-render can't reopen a
  // call the user has already hung up.
  const launchedCallRef = useRef(false);
  useEffect(() => {
    if (launchedCallRef.current) return;
    if (!launchCallType || !launchCallData) return;
    launchedCallRef.current = true;

    const receiver = launchCallData?.receiver;
    const photo =
      getProfilePhotoUrl(receiver) ||
      getProfilePhotoUrl(currentCounselor) ||
      null;
    const streamRoomId = getStreamRoomId(launchCallData);

    setSelectedCall({
      id: launchCallData?.id || launchCallData?._id,
      callId: launchCallData?.callId || launchCallData?.id || launchCallData?._id,
      roomId: streamRoomId,
      streamCallId: streamRoomId,
      name: receiver?.name || currentCounselor?.name || "Consultant",
      type: launchCallType,
      callType: launchCallType,
      profilePic: photo,
      phoneNumber: currentCounselor?.phoneNumber,
      status: launchCallData?.status || "ringing",
      date: "Today",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      apiCallData: launchCallData,
      initiator: launchCallData?.initiator,
      receiver,
      currentUserType: "user",
    });

    if (launchCallType === "video") setIsVideoModalOpen(true);
    else setIsVoiceModalOpen(true);
  }, [launchCallType, launchCallData, currentCounselor]);

  // Call modal states
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [selectedCall, setSelectedCall] = useState(null);
  const [isInitiatingCall, setIsInitiatingCall] = useState(false);
  const [callError, setCallError] = useState(null);

  // Receiving Call States
  const [showIncomingModal, setShowIncomingModal] = useState(false);
  const [incomingCallData, setIncomingCallData] = useState({
    name: "",
    image: null,
    callId: "",
    roomId: "",
    callType: "video",
  });

  const { startRinging: startIncomingRing, stopRinging: stopIncomingRing } = useRingtone();

  useEffect(() => {
    if (showIncomingModal) {
      startIncomingRing(true);
    } else {
      stopIncomingRing();
    }
  }, [showIncomingModal, startIncomingRing, stopIncomingRing]);

  const [newMessage, setNewMessage] = useState("");
  const {
    isListening: isVoiceTyping,
    transcript: voiceTranscript,
    error: voiceTypingError,
    isAvailable: voiceTypingAvailable,
    startListening: startVoiceTyping,
    stopListening: stopVoiceTyping,
    clearTranscript: clearVoiceTranscript,
  } = useSpeechToText();
  const [showOptions, setShowOptions] = useState(false);
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');
  const [confirmState, setConfirmState] = useState({ visible: false, title: '', message: '', onConfirm: null, onCancel: null, destructive: false });
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [remoteIsTyping, setRemoteIsTyping] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  // Messages and call history are two separate requests. The spinner used to
  // clear the moment the MESSAGES landed, so the thread rendered and the call
  // bubbles dropped in seconds later and shoved everything around. Hold the
  // first render until both have settled.
  const [timelineReady, setTimelineReady] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [counselorAvatarFailed, setCounselorAvatarFailed] = useState(false);
  // This consultant's block entry on this phone (utils/chatSafety): while
  // blocked — and for anything sent during an earlier block — their messages
  // are hidden here, since the server still delivers them.
  const [blockEntry, setBlockEntry] = useState(null);
  const [serverBlockedStatus, setServerBlockedStatus] = useState(null);
  const [isBlockUpdating, setIsBlockUpdating] = useState(false);
  const isBlocked = serverBlockedStatus ?? isBlockActive(blockEntry);
  const isBlockedRef = useRef(isBlocked);
  isBlockedRef.current = isBlocked;
  // Fresh server block status (GET /api/chat/chat/{chatId}/block, shared with
  // the website). Set further down, once the chat ids are known; resolves
  // true / false, or null when the server couldn't be asked.
  const refreshServerBlockRef = useRef(async () => null);
  const blockedCallAlertRef = useRef(() => {});
  const [chatStatus, setChatStatus] = useState(null);
  const [deletingMessageId, setDeletingMessageId] = useState(null);
  // Track deleted message IDs persistently so they stay deleted across navigation/refresh
  const [deletedMessageIds, setDeletedMessageIds] = useState(new Set());
  // Track selected message for action menu
  const [selectedMessageId, setSelectedMessageId] = useState(null);
  const [failedImageUrls, setFailedImageUrls] = useState(new Set());
  // Photo opened full-screen for pinch-zoom; null when the viewer is closed.
  const [zoomImageUrl, setZoomImageUrl] = useState(null);

  const flatListRef = useRef(null);
  const messageInputRef = useRef(null);
  const messageSearchInputRef = useRef(null);
  const voiceTypingBaseRef = useRef("");
  const keyboardVisibleRef = useRef(false);
  const sendFocusGuardRef = useRef(false);
  const focusRestoreTimersRef = useRef([]);
  const chatSocketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const fallbackChatIdRef = useRef(chatId || null);
  // Scroll model mirrors the counselor screen (SMSInput) exactly: a single
  // "should I stay pinned to newest" flag plus a "have I done the first scroll"
  // flag. No suppress-timers / drag-handlers — those caused the jitter.
  const initialLoadDoneRef = useRef(false);
  const shouldAutoScrollRef = useRef(true);
  // Block the 45-second poll for 5 seconds after a delete, so the server has
  // time to confirm before a background refetch tries to re-add the deleted msg.
  const deletedRecentlyRef = useRef(false);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const isSendingRef = useRef(false);
  const isOnlineRef = useRef(true);
  const pendingSyncRef = useRef(false);

  // Get current user from AsyncStorage
  const getCurrentUser = async () => {
    try {
      const storedUserData = await AsyncStorage.getItem("userData") || await AsyncStorage.getItem("user");
      if (!storedUserData) return null;
      return JSON.parse(storedUserData);
    } catch (e) {
      return null;
    }
  };

  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    getCurrentUser().then(setCurrentUser);
  }, []);

  const getAuthToken = useCallback(async () => (
    await AsyncStorage.getItem("token") ||
    await AsyncStorage.getItem("accessToken")
  ), []);

  const resolveCurrentUserId = useCallback(() => currentUser?.id || currentUser?._id || null, [currentUser]);
  
  const resolveCounselorId = useCallback(() => {
    const id =
      currentCounselor?.id?.toString() ||
      currentCounselor?._id?.toString() ||
      counselorId ||
      initialCounselor?.id?.toString() ||
      initialCounselor?._id?.toString() ||
      initialCounselor?.counselorId?.toString() ||
      initialCounselor?.counsellorId?.toString() ||
      currentChat?.counselorId?.toString() ||
      null;

    if (!id) {
      console.warn("❌ resolveCounselorId: No counselor ID found!");
    }
    return id;
  }, [currentCounselor, counselorId, initialCounselor, currentChat]);

  // The socket listeners read the ids through refs, so a new currentChat /
  // currentCounselor object does not tear down and reconnect the socket.
  const resolveCounselorIdRef = useRef(resolveCounselorId);
  resolveCounselorIdRef.current = resolveCounselorId;
  const resolveCurrentUserIdRef = useRef(resolveCurrentUserId);
  resolveCurrentUserIdRef.current = resolveCurrentUserId;

  const isRealPhoto = (url) => {
    if (!url || typeof url !== 'string') return false;
    if (url.includes('ui-avatars.com')) return false;
    if (url.includes('dicebear')) return false;
    if (url.includes('gravatar.com')) return false;
    return true;
  };

  const getProfilePhotoUrl = (person) => {
    if (!person) return null;

    const photo = person.profilePhoto || person.avatar || person.profilePic || person.photo;

    if (!photo) return null;

    if (photo.url) return isRealPhoto(photo.url) ? photo.url : null;

    if (typeof photo === "string") {
      if (photo.startsWith("http")) return isRealPhoto(photo) ? photo : null;
      if (photo.startsWith("data:")) return photo;
      if (photo.length > 0) {
        if (photo.startsWith("/")) return `${API_BASE_URL}${photo}`;
        return `${API_BASE_URL}/${photo}`;
      }
    }
    
    return null;
  };

  const resolveOnlineStatus = (person) => {
    const explicitOnline = person?.isOnline ?? person?.online;
    if (typeof explicitOnline === 'boolean') return explicitOnline;
    if (typeof explicitOnline === 'string') return ['online', 'true', '1', 'yes'].includes(explicitOnline.toLowerCase());
    return false;
  };

  const getAttachmentUrl = (item) => {
    const rawUrl = item?.attachmentUrl || item?.attachment || "";
    if (!rawUrl || typeof rawUrl !== "string") return "";
    if (/^(https?:|file:|content:|data:)/i.test(rawUrl)) return rawUrl;
    if (rawUrl.startsWith("/")) return `${API_BASE_URL}${rawUrl}`;
    return `${API_BASE_URL}/${rawUrl}`;
  };

  const isImageAttachment = (item) => {
    const url = getAttachmentUrl(item);
    const name = String(item?.attachmentName || "");
    const contentType = String(item?.attachmentType || item?.contentType || "").toLowerCase();
    return (
      contentType.startsWith("image/") ||
      /\.(png|jpg|jpeg|gif|webp|heic|heif)(\?|$)/i.test(url) ||
      /\.(png|jpg|jpeg|gif|webp|heic|heif)$/i.test(name) ||
      /screenshot|photo|image/i.test(name)
    );
  };

  const openAttachment = useCallback(async (uri) => {
    if (!uri || !RNFS) {
      // Fallback: try to open directly
      try {
        await Linking.openURL(uri);
      } catch (_) {
        Alert.alert('Cannot Open File', 'No app found to open this file.', [{ text: 'OK' }]);
      }
      return;
    }
    
    try {
      if (Platform.OS === 'android') {
        const fileName = uri.split('/').pop().split('?')[0] || `attachment_${Date.now()}.pdf`;
        const destPath = `${RNFS.CachesDirectoryPath}/${fileName}`;
        const fileExists = await RNFS.exists(destPath);
        if (!fileExists) {
          const result = await RNFS.downloadFile({ fromUrl: uri, toFile: destPath }).promise;
          if (result.statusCode !== 200) throw new Error('Download failed');
        }
        const intentUrl = `intent://${destPath.replace('file://', '')}#Intent;action=android.intent.action.VIEW;type=application/pdf;scheme=file;end`;
        const canOpen = await Linking.canOpenURL(intentUrl);
        if (canOpen) {
          await Linking.openURL(intentUrl);
        } else {
          await Linking.openURL(uri);
        }
      } else {
        await Linking.openURL(uri);
      }
    } catch (error) {
      console.error('Error opening attachment:', error);
      try { await Linking.openURL(uri); } catch (_) {
        Alert.alert('Cannot Open File', 'No app found to open this file. Please install a PDF viewer app.', [{ text: 'OK' }]);
      }
    }
  }, []);

  const getInitials = (name) => {
    if (!name) return "?";
    return name.split(" ").map(word => word[0]).join("").toUpperCase().slice(0, 2);
  };

  const scrollToBottom = useCallback((animated = true) => {
    flatListRef.current?.scrollToOffset({ offset: 0, animated });
  }, []);

  const preserveComposerFocusForSend = useCallback(() => {
    sendFocusGuardRef.current = true;
    focusRestoreTimersRef.current.forEach(clearTimeout);
    focusRestoreTimersRef.current = [0, 60, 160, 320].map((delay) =>
      setTimeout(() => {
        if (sendFocusGuardRef.current) messageInputRef.current?.focus();
      }, delay),
    );
  }, []);

  const finishComposerFocusForSend = useCallback(() => {
    focusRestoreTimersRef.current.forEach(clearTimeout);
    focusRestoreTimersRef.current = [0, 80, 180].map((delay) =>
      setTimeout(() => {
        if (sendFocusGuardRef.current) messageInputRef.current?.focus();
      }, delay),
    );
    focusRestoreTimersRef.current.push(
      setTimeout(() => {
        sendFocusGuardRef.current = false;
      }, 260),
    );
  }, []);

  useEffect(() => () => {
    focusRestoreTimersRef.current.forEach(clearTimeout);
    focusRestoreTimersRef.current = [];
  }, []);

  useEffect(() => {
    // Android uses adjustNothing for the activity, so lift the composer by the
    // measured keyboard height instead of relying on a full-window resize.
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvt, (event) => {
      keyboardVisibleRef.current = true;
      if (shouldAutoScrollRef.current) {
        requestAnimationFrame(() => scrollToBottom(true));
        setTimeout(() => scrollToBottom(true), 120);
      }
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      keyboardVisibleRef.current = false;
      if (sendFocusGuardRef.current) {
        requestAnimationFrame(() => messageInputRef.current?.focus());
        return;
      }
    });

    return () => { showSub.remove(); hideSub.remove(); };
  }, [insets.bottom, scrollToBottom]);

  // The listener drives the same measured overlap used by the AI Assistant and
  // also keeps the newest message visible.

  // Call entries the user has deleted (hidden) from this thread. Persisted
  // locally because there is no server API to delete a call record.
  const [hiddenCallIds, setHiddenCallIds] = useState([]);
  const messagesCountRef = useRef(0);

  useEffect(() => {
    messagesCountRef.current = messages.length;
  }, [messages.length]);

  const messagesForList = useMemo(() => {
    const now = Date.now();
    const getSortableTime = (item) => {
      const raw = item?.fullTime || item?.createdAt || item?.timestamp;
      const time = raw ? new Date(raw).getTime() : NaN;
      return Number.isNaN(time) ? now : time;
    };
    return [...(messages || [])]
      .filter((item) => !item?.isCall)
      // The consultant's messages sent while they were blocked never show.
      .filter((item) => item?.sender === 'user' || !isHiddenByBlock(blockEntry, item?.fullTime || item?.createdAt || item?.timestamp))
      .sort((a, b) => getSortableTime(a) - getSortableTime(b))
      .reverse();
  }, [messages, blockEntry]);

  const searchableMessagesForList = useMemo(() => {
    const term = messageSearch.trim().toLowerCase();
    if (!term) return messagesForList;
    return messagesForList.filter((item) => !item?.isDaySeparator && getChatSearchText(item).includes(term));
  }, [messageSearch, messagesForList]);

  const closeMessageSearch = useCallback(() => {
    setMessageSearch('');
    setShowMessageSearch(false);
    Keyboard.dismiss();
  }, []);

  // Scroll handling — identical model to the counselor screen (SMSInput).
  // While the user scrolls, remember whether they are near the newest message
  // (inverted list: offset 0 = newest). Content-size changes only re-pin when
  // that flag is set, so scrolling up never yanks the view back down.
  const handleMessagesScroll = useCallback((event) => {
    const { contentOffset } = event.nativeEvent;
    shouldAutoScrollRef.current = contentOffset.y <= 48;
  }, []);

  const handleMessagesContentSizeChange = useCallback(() => {
    if (shouldAutoScrollRef.current) scrollToBottom(false);
    initialLoadDoneRef.current = true;
  }, [scrollToBottom]);

  const getChatIdForAPI = useCallback(() => {
    if (chatId) return chatId;
    if (currentChat?.chatId) return currentChat.chatId;

    if (!fallbackChatIdRef.current) {
      const stableUserId = resolveCurrentUserId() || "user";
      const stableCounselorId = resolveCounselorId() || "counselor";
      fallbackChatIdRef.current = `chat_${stableUserId}_${stableCounselorId}`.replace(/\s+/g, "_");
    }

    return fallbackChatIdRef.current;
  }, [chatId, currentChat, resolveCurrentUserId, resolveCounselorId]);

  // A thread can be opened with its public chat id, Mongo id, or the local
  // activeChats id depending on which screen launched it. Keep all of those
  // aliases tied to the same offline cache so going offline never loses the
  // older transcript just because the route used a different id.
  const getChatStorageIds = useCallback(() => (
    Array.from(new Set([
      getChatIdForAPI(),
      chatId,
      chatMongoId,
      currentChat?.chatId,
      currentChat?._id,
      currentChat?.id,
      currentChat?.counselorId,
      initialCounselor?.id,
      initialCounselor?._id,
      initialCounselor?.counselorId,
      initialCounselor?.counsellorId,
    ].filter((value) => value !== null && value !== undefined && String(value) !== '').map(String)))
  ), [chatId, chatMongoId, currentChat, initialCounselor, getChatIdForAPI]);

  const getChatIdForClearAPI = useCallback(() => (
    chatMongoId ||
    currentChat?._id ||
    currentChat?.id ||
    chatId ||
    currentChat?.chatId ||
    getChatIdForAPI()
  ), [chatMongoId, currentChat, chatId, getChatIdForAPI]);

  // Call API actions
  const handleAcceptCall = async (callId) => {
    try {
      const token = await getAuthToken();
      const userId = resolveCurrentUserId();
      if (!userId) throw new Error("User ID missing");

      const response = await axios.put(`${API_BASE_URL}/api/video/calls/${callId}/accept`, {
        acceptorId: userId,
        acceptorType: "user",
      }, { headers: { Authorization: `Bearer ${token}` } });

      if (!response.data?.success) throw new Error(response.data?.error || "Failed to accept call");

      const acceptedPayload =
        response.data?.call ||
        response.data?.callData ||
        response.data?.data?.call ||
        response.data?.data?.callData ||
        null;

      const incomingType = String(incomingCallData.callType || "video").toLowerCase();
      const modalType = incomingType === "audio" ? "voice" : incomingType;

      const streamRoomId = getStreamRoomId(response.data, acceptedPayload, incomingCallData);
      const initiator = acceptedPayload?.initiator || incomingCallData?.from || {};
      const acceptedCallData = {
        id: acceptedPayload?.id || acceptedPayload?._id || callId,
        callId,
        roomId: streamRoomId,
        streamCallId: streamRoomId,
        name: initiator?.displayName || initiator?.fullName || incomingCallData.name || "Consultant",
        displayName: initiator?.displayName || initiator?.fullName || incomingCallData.name || "Consultant",
        type: modalType,
        callType: modalType,
        profilePic: initiator?.profilePhoto || incomingCallData.image || null,
        phoneNumber: initiator?.phoneNumber || "",
        status: response.data.status || acceptedPayload?.status || "active",
        apiCallData: acceptedPayload,
        initiator: acceptedPayload?.initiator || incomingCallData?.from,
        receiver: acceptedPayload?.receiver,
        currentUserId: userId,
        currentUserType: "user",
        isIncoming: true,
      };

      setSelectedCall(acceptedCallData);
      if (modalType === "video") setIsVideoModalOpen(true);
      else setIsVoiceModalOpen(true);
      setShowIncomingModal(false);

      return response.data;
    } catch (error) {
      console.error("Error accepting call:", error);
      throw error;
    }
  };

  const handleRejectCall = async (callId) => {
    try {
      const token = await getAuthToken();
      const userId = resolveCurrentUserId();
      if (!userId) throw new Error("User ID missing");
      await axios.put(`${API_BASE_URL}/api/video/calls/${callId}/reject`, {
        userId,
        reason: "declined",
      }, { headers: { Authorization: `Bearer ${token}` } });
      return true;
    } catch (error) {
      console.error("Error rejecting call:", error);
      return false;
    }
  };

  const handleEndCall = async (callId) => {
    try {
      const token = await getAuthToken();
      const userId = resolveCurrentUserId();
      if (!userId) throw new Error("User ID missing");
      await axios.put(`${API_BASE_URL}/api/video/calls/${callId}/end`, {
        userId: userId,
        endedBy: "user",
      }, { headers: { Authorization: `Bearer ${token}` } });
      return true;
    } catch (error) {
      console.error("Error ending call:", error);
      return false;
    }
  };

  // Set by the conversation-safety code below: checks the messages the server
  // returned still carry this patient's block notice (a cleared chat loses it).
  const afterServerMessagesRef = useRef(null);

  // Fetch messages from API
  const fetchMessagesFromAPI = useCallback(async (silent = false) => {
    try {
      const apiChatId = getChatIdForAPI();
      const token = await getAuthToken();
      
      if (!silent && messagesCountRef.current === 0) setIsLoadingMessages(true);

      const response = await axios.get(`${API_BASE_URL}/api/chat/chat/${apiChatId}/messages`, {
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });

      const responseChat =
        response.data?.chat ||
        response.data?.data?.chat ||
        null;
      const blockedStatus = resolveBlockedStatus(response.data, responseChat);
      if (blockedStatus !== null) setServerBlockedStatus(blockedStatus);
      if (responseChat) {
        setCurrentChat((prev) => ({
          ...(prev || {}),
          id: responseChat.id || responseChat._id || prev?.id,
          _id: responseChat._id || responseChat.id || prev?._id,
          chatId: responseChat.chatId || apiChatId,
          status: responseChat.status || prev?.status,
          counselorId:
            responseChat.counselorId ||
            responseChat.counselor?.id ||
            responseChat.counselor?._id ||
            prev?.counselorId,
          counselor: responseChat.counselor || prev?.counselor,
          user: responseChat.user || prev?.user,
        }));
        const serverCounselor = normalizeCounselorForChat(responseChat.counselor);
        if (serverCounselor) {
          setCurrentCounselor(serverCounselor);
        }
      }

      const messagesArray =
        response.data?.messages ||
        response.data?.data?.messages ||
        (Array.isArray(response.data) ? response.data : []);
      const responseChatStatus = response.data?.chatStatus || response.data?.data?.chatStatus;

      if (Array.isArray(messagesArray)) {
        if (responseChatStatus) setChatStatus(responseChatStatus);

        // Deduplicate system messages (e.g., "Sending a new request" that appears 6-7 times)
        // Keep only the FIRST occurrence of duplicate system messages
        const seenSystemTexts = new Set();
        const deduplicatedMessages = messagesArray.filter(msg => {
          const isSystemMessage = msg.content?.includes('Sending a new request') ||
                                  msg.content?.includes('expires in');
          if (isSystemMessage) {
            const key = msg.content;
            if (seenSystemTexts.has(key)) return false; // Skip duplicate
            seenSystemTexts.add(key);
          }
          return true;
        });

        const transformedMessages = deduplicatedMessages.map((msg, index) => ({
          id: msg.id || msg._id || index,
          messageId: msg.messageId,
          text: msg.content,
          sender: msg.senderRole === "user" ? "user" : "counselor",
          senderRole: msg.senderRole,
          time: new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          fullTime: msg.createdAt,
          contentType: msg.contentType,
          attachmentType: msg.attachmentType || msg.contentType || null,
          attachmentUrl: msg.attachmentUrl || null,
          attachmentName: msg.attachmentName || null,
          isRead: msg.isRead,
          status: "sent",
        }));

        // Only re-pin to the newest message on the FIRST (non-silent) load.
        // A silent background refresh (30s poll / manual refresh) must NOT yank
        // the user's scroll position or force a re-scroll — that was the
        // "reloading" jump after deleting. The web keeps scroll on refresh
        // because the browser preserves it; we replicate that here.
        if (!silent) {
          initialLoadDoneRef.current = false;
          shouldAutoScrollRef.current = true;
        }

        setMessages(prev => {
          // Preserve any optimistic (still-sending) bubble so a poll that lands
          // mid-send doesn't make it disappear. Server messages win once they
          // carry the same id.
          const pending = prev.filter(m => m.isTemporary);
          // Filter out any message that the server returns if we already deleted it
          // (tracked in deletedMessageIds). This prevents the "flicker" where a
          // deleted message reappears if the server-side delete is still in progress.
          const filtered = transformedMessages.filter(
            m => !deletedMessageIds.has(String(m.messageId || m.id))
          );
          if (!pending.length) return filtered;
          const serverIds = new Set(
            filtered.map(m => String(m.messageId || m.id))
          );
          const keptPending = pending.filter(
            m => !serverIds.has(String(m.messageId || m.id))
          );
          return [...filtered, ...keptPending];
        });

        afterServerMessagesRef.current?.(transformedMessages);
        return transformedMessages;
      }
    } catch (error) {
      if (isNetworkFailure(error)) {
        console.info("[Chat offline] Messages fetch skipped; showing local cache.");
      } else {
        console.error("Error fetching messages from API:", error);
      }
      // Always retry local hydration after an offline/API failure. The route
      // can be opened with a different id alias than the one used by the
      // outbox/cache, and the loader now resolves all aliases safely. It only
      // updates the UI when it actually finds messages, so this cannot clear a
      // thread that is already visible.
      await loadMessagesFromLocalStorage();
    } finally {
      setIsLoadingMessages(false);
    }
  }, [getAuthToken, getChatIdForAPI, loadMessagesFromLocalStorage, deletedMessageIds]);

  const loadCallHistory = useCallback(async (overrides = {}) => {
    setCallHistory([]);
  }, []);

  const hiddenCallsStorageKey = useCallback(() => `hiddenCallEntries_${getChatIdForAPI()}`, [getChatIdForAPI]);

  // Load the locally-hidden call entries for this thread.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(hiddenCallsStorageKey());
        if (active && stored) setHiddenCallIds(JSON.parse(stored) || []);
      } catch (_) { /* ignore */ }
    })();
    return () => { active = false; };
  }, [hiddenCallsStorageKey]);

  // "Delete" a call bubble = hide it locally + remember the choice.
  const hideCallEntry = useCallback(async (callItemId) => {
    if (!callItemId) return;
    setHiddenCallIds((prev) => {
      const next = Array.from(new Set([...prev, String(callItemId)]));
      AsyncStorage.setItem(hiddenCallsStorageKey(), JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, [hiddenCallsStorageKey]);

  const loadMessagesFromLocalStorage = useCallback(async () => {
    try {
      const savedChats = JSON.parse(await AsyncStorage.getItem("activeChats") || "[]");
      const requestedChatId = chatId || currentChat?.chatId || null;
      const requestedCounselorId =
        counselorId ||
        initialCounselor?.id ||
        initialCounselor?._id ||
        initialCounselor?.counselorId ||
        initialCounselor?.counsellorId ||
        null;
      const chat = savedChats.find(c => requestedChatId && String(c.chatId) === String(requestedChatId)) ||
        savedChats.find(c => currentChat?.id && String(c.id) === String(currentChat.id) || chatMongoId && (String(c.id) === String(chatMongoId) || String(c._id) === String(chatMongoId))) ||
        savedChats.find(c => requestedCounselorId && (
          String(c.counselorId) === String(requestedCounselorId) ||
          String(c.counselor?._id) === String(requestedCounselorId) ||
          String(c.counselor?.id) === String(requestedCounselorId)
        ));
      // When the route only has the Mongo id, prefer the persisted public
      // chat id so it matches the key used by send/fetch and the outbox.
      const apiChatId = chat?.chatId || requestedChatId || getChatIdForAPI();
      const storageIds = Array.from(new Set([
        apiChatId,
        chatId,
        chatMongoId,
        chat?.chatId,
        chat?._id,
        chat?.id,
        currentChat?.chatId,
        currentChat?._id,
        currentChat?.id,
        requestedCounselorId,
      ].filter((value) => value !== null && value !== undefined && String(value) !== '').map(String)));
      const [cachedLists, pendingLists] = await Promise.all([
        Promise.all(storageIds.map((id) => getCachedChatMessages(id))),
        Promise.all(storageIds.map((id) => getPendingChatMessages(id))),
      ]);
      const cachedMessages = cachedLists.flat().filter((message, index, all) => {
        const key = String(message?.messageId || message?.id || `${message?.createdAt || ''}:${message?.text || ''}`);
        return all.findIndex((candidate) => String(candidate?.messageId || candidate?.id || `${candidate?.createdAt || ''}:${candidate?.text || ''}`) === key) === index;
      });
      const pendingQueue = pendingLists.flat().filter((item, index, all) => (
        all.findIndex((candidate) => String(candidate?.id) === String(item?.id)) === index
      ));
      const baseMessages = cachedMessages.length > 0 ? cachedMessages : (chat?.messages || []);
      const existingIds = new Set(baseMessages.map((message) => String(message.id || message.messageId)));
      const queuedMessages = pendingQueue
        .filter((item) => !existingIds.has(String(item.id)))
        .map((item) => ({
          id: item.id,
          text: item.messageContent || "",
          sender: "user",
          senderRole: "user",
          time: new Date(item.createdAt || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          createdAt: item.createdAt || new Date().toISOString(),
          fullTime: item.createdAt || new Date().toISOString(),
          status: "queued",
          isTemporary: true,
          isQueued: true,
          attachmentName: item.attachmentName || null,
          attachmentUrl: item.attachmentUrl || null,
          attachmentType: item.attachmentType || null,
        }));
      const localMessages = [...baseMessages, ...queuedMessages];
      if (localMessages.length > 0) {
        initialLoadDoneRef.current = false;
        shouldAutoScrollRef.current = true;
        setMessages(localMessages);
      }
      return localMessages;
    } catch (error) {
      console.error("Error loading messages from localStorage:", error);
      return [];
    }
  }, [chatId, chatMongoId, counselorId, currentChat, initialCounselor, getChatIdForAPI]);

  const sendMessageToAPI = useCallback(async ({ messageContent = "", file = null }) => {
    try {
      const apiChatId = getChatIdForAPI();
      const token = await getAuthToken();
      let response;

      const inferMimeType = (name = "") => {
        const lowerName = String(name).toLowerCase();
        if (lowerName.endsWith(".png")) return "image/png";
        if (lowerName.endsWith(".webp")) return "image/webp";
        if (lowerName.endsWith(".gif")) return "image/gif";
        if (lowerName.endsWith(".heic")) return "image/heic";
        if (lowerName.endsWith(".heif")) return "image/heif";
        return "image/jpeg";
      };

      if (file) {
        const formData = new FormData();
        const attachmentName = file.name || file.fileName || `attachment_${Date.now()}.jpg`;
        const attachmentType = file.type && file.type !== "application/octet-stream"
          ? file.type
          : inferMimeType(attachmentName);

        if (messageContent.trim()) formData.append("content", messageContent.trim());
        formData.append("attachment", {
          uri: file.uri,
          name: attachmentName,
          type: attachmentType,
        });
        response = await axios.post(`${API_BASE_URL}/api/chat/chat/${apiChatId}/message`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        });
      } else {
        response = await axios.post(`${API_BASE_URL}/api/chat/chat/${apiChatId}/message`, {
          content: messageContent,
        }, { headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } });
      }

      if (response.data && response.data.success) return response.data.message;
      else throw new Error("Invalid API response");
    } catch (error) {
      if (isNetworkFailure(error)) {
        console.info("[Chat offline] Message kept in the local outbox.");
      } else {
        console.error("Error sending message to API:", error);
      }
      const backendError =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        error?.message ||
        "Failed to send message";
      throw new Error(backendError);
    }
  }, [getAuthToken, getChatIdForAPI]);

  const refreshPendingMessageCount = useCallback(async () => {
    const queue = await getPendingChatMessages(getChatIdForAPI());
    return queue;
  }, [getChatIdForAPI]);

  const processPendingMessages = useCallback(async () => {
    if (!isOnlineRef.current || pendingSyncRef.current) return;

    const apiChatId = getChatIdForAPI();
    if (!apiChatId) return;

    pendingSyncRef.current = true;
    try {
      const queue = await refreshPendingMessageCount();
      for (const queuedMessage of queue) {
        if (!isOnlineRef.current) break;

        try {
          const sentMsg = await sendMessageToAPI({
            messageContent: queuedMessage.messageContent,
            file: queuedMessage.file || null,
          });
          await removePendingChatMessage(apiChatId, queuedMessage.id);

          setMessages((prev) => {
            const sent = toDisplayMessage(sentMsg, queuedMessage);
            const index = prev.findIndex((item) => String(item.id) === String(queuedMessage.id));
            if (index === -1) return [...prev, sent];
            const next = [...prev];
            next[index] = sent;
            return next;
          });
        } catch (error) {
          // Keep the message in the outbox. A server response error is also
          // kept because the request may have reached the server before the
          // connection dropped and silently retrying could create a duplicate.
          if (isNetworkFailure(error)) {
            isOnlineRef.current = false;
            console.info("[Chat offline] Retry paused until the network is back.");
          } else {
            console.error("Error syncing queued chat message:", error);
          }
          break;
        }
      }
    } finally {
      pendingSyncRef.current = false;
      await refreshPendingMessageCount();
    }
  }, [getChatIdForAPI, refreshPendingMessageCount, sendMessageToAPI]);

  // NetInfo is the trigger for the outbox. Messages are still shown from the
  // local cache immediately, even when this listener reports no connection.
  useEffect(() => {
    const applyNetworkState = (state) => {
      const online = Boolean(state?.isConnected && state?.isInternetReachable !== false);
      isOnlineRef.current = online;
      if (online) processPendingMessages();
    };

    NetInfo.fetch().then(applyNetworkState).catch(() => {});
    const unsubscribe = NetInfo.addEventListener(applyNetworkState);
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") NetInfo.fetch().then(applyNetworkState).catch(() => {});
    });
    return () => {
      unsubscribe();
      appStateSubscription.remove();
    };
  }, [processPendingMessages]);

  useEffect(() => {
    refreshPendingMessageCount();
  }, [refreshPendingMessageCount]);

  const handleSendMessage = useCallback(async () => {
    if ((newMessage.trim() === "" && !pendingAttachment) || isSending || isSendingRef.current) return;

    const keepComposerFocused = Boolean(
      keyboardVisibleRef.current || messageInputRef.current?.isFocused?.(),
    );
    const messageText = newMessage.trim();
    const attachmentToSend = pendingAttachment;
    const queuedOffline = !isOnlineRef.current;
    const createdAt = new Date().toISOString();
    const tempUserMessage = {
      id: `temp_${Date.now()}`,
      text: messageText || "",
      sender: "user",
      senderRole: "user",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      createdAt,
      fullTime: createdAt,
      status: queuedOffline ? "queued" : "sending",
      isTemporary: true,
      isQueued: queuedOffline,
      attachmentName: attachmentToSend?.name || null,
      attachmentUrl: attachmentToSend?.uri || null,
      attachmentType: attachmentToSend?.type || null,
    };

    isSendingRef.current = true;
    setIsSending(true);
    
    // Sending your own message always pins to newest; onContentSizeChange
    // performs the actual scroll (same as the counselor screen).
    shouldAutoScrollRef.current = true;
    setMessages(prev => [...prev, tempUserMessage]);
    setNewMessage("");
    setPendingAttachment(null);
    setShowEmojiPicker(false);
    // Keep the composer active after Send so several messages can be typed in
    // one continuous keyboard session (native chat-app behavior).
    if (keepComposerFocused) preserveComposerFocusForSend();

    const pendingMessage = {
      id: tempUserMessage.id,
      messageContent: messageText,
      createdAt,
      attachmentName: tempUserMessage.attachmentName,
      attachmentUrl: tempUserMessage.attachmentUrl,
      attachmentType: tempUserMessage.attachmentType,
      file: attachmentToSend
        ? {
            uri: attachmentToSend.uri,
            name: attachmentToSend.name || attachmentToSend.fileName,
            fileName: attachmentToSend.fileName,
            type: attachmentToSend.type,
          }
        : null,
    };

    try {
      if (queuedOffline) {
        await enqueueChatMessage(getChatIdForAPI(), pendingMessage);
        await refreshPendingMessageCount();
        return;
      }

      const sentMsg = await sendMessageToAPI({ messageContent: messageText, file: attachmentToSend });
      setMessages(prev => {
        const sent = toDisplayMessage(sentMsg, tempUserMessage);
        const index = prev.findIndex((item) => item.id === tempUserMessage.id);
        if (index === -1) return [...prev, sent];
        const next = [...prev];
        next[index] = sent;
        return next;
      });
    } catch (err) {
      if (!isNetworkFailure(err)) console.error("Error in message sending flow:", err);
      if (isNetworkFailure(err) || !isOnlineRef.current) {
        isOnlineRef.current = false;
        await enqueueChatMessage(getChatIdForAPI(), pendingMessage);
        await refreshPendingMessageCount();
        setMessages(prev => prev.map(msg => (
          msg.id === tempUserMessage.id
            ? { ...msg, status: "queued", isQueued: true, error: undefined }
            : msg
        )));
      } else {
        setMessages(prev => prev.map(msg => msg.id === tempUserMessage.id ? { ...msg, status: "error", error: "Failed to send message" } : msg));
      }
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
      finishComposerFocusForSend();
    }
  }, [newMessage, pendingAttachment, isSending, sendMessageToAPI, getChatIdForAPI, refreshPendingMessageCount, preserveComposerFocusForSend, finishComposerFocusForSend]);

  // Delete any persisted message, matching the web chat behavior.
  const deleteMessage = useCallback(async (messageId) => {
    if (!messageId) {
      Alert.alert("Error", "Message ID not found");
      return false;
    }
    
    // Find the message to delete
    const messageToDelete = messages.find(m => 
      String(m.id) === String(messageId) || 
      String(m.messageId) === String(messageId)
    );
    
    if (!messageToDelete) {
      Alert.alert("Error", "Message not found");
      return false;
    }
    if (messageToDelete.isTemporary) {
      Alert.alert("Error", "Cannot delete message while sending");
      return false;
    }
    
    const apiChatId = getChatIdForAPI();
    const deleteId = messageToDelete.id || messageToDelete.messageId;
    const remainingMessages = messages.filter(m =>
      String(m.id) !== String(messageId) &&
      String(m.messageId) !== String(messageId)
    );

    // Optimistic delete: add to deletedMessageIds (persistent) and hide immediately.
    // When the server returns from a fetch, we filter out any message with an ID
    // in deletedMessageIds, preventing the "flicker" if the server delete is in progress.
    setDeletedMessageIds(prev => new Set([...prev, String(messageId), String(messageToDelete.messageId)]));
    setMessages(prev => prev.filter(m =>
      String(m.id) !== String(messageId) &&
      String(m.messageId) !== String(messageId)
    ));

    // Block all refetches for 10 seconds. The message is marked as deleted in state,
    // so if a fetch happens and the server hasn't confirmed yet, we filter it out.
    // But most importantly: without this grace period, multiple deletes or refetches
    // can race and cause the flicker. This gives the server safe time to confirm.
    deletedRecentlyRef.current = true;
    setTimeout(() => {
      deletedRecentlyRef.current = false;
    }, 10000);

    // Update local storage cache in the background (non-blocking).
    (async () => {
      try {
        const savedChats = JSON.parse(await AsyncStorage.getItem("activeChats") || "[]");
        const updatedChats = savedChats.map(c => {
          if (c.chatId === apiChatId || String(c.id) === String(currentChat?.id)) {
            return {
              ...c,
              messages: (c.messages || []).filter(m =>
                String(m.id) !== String(messageId) &&
                String(m.messageId) !== String(messageId)
              )
            };
          }
          return c;
        });
        await AsyncStorage.setItem("activeChats", JSON.stringify(updatedChats));
        if (remainingMessages.length === 0) {
          await Promise.all(getChatStorageIds().map((id) => clearCachedChatMessages(id)));
        }
      } catch (e) {
        // ignore storage errors
      }
    })();

    try {
      const token = await getAuthToken();
      await axios.delete(
        `${API_BASE_URL}/api/chat/message/${encodeURIComponent(deleteId)}`,
        {
          headers: { Authorization: token ? `Bearer ${token}` : undefined },
        }
      );
      return true;
    } catch (err) {
      console.error("Delete message failed:", err?.response?.data || err.message || err);
      // Roll back: put the message back where it was.
      setMessages(prev => {
        if (prev.some(m => String(m.id) === String(messageToDelete.id))) return prev;
        const restored = [...prev, messageToDelete];
        restored.sort((a, b) => {
          const ta = a.fullTime ? new Date(a.fullTime).getTime() : Date.now();
          const tb = b.fullTime ? new Date(b.fullTime).getTime() : Date.now();
          return ta - tb;
        });
        return restored;
      });
      const serverMsg = err?.response?.data?.message || err?.response?.data?.error || "Unknown server error";
      Alert.alert(
        "Delete Failed",
        `Could not delete message from server: ${serverMsg}. Please try again.`
      );
      return false;
    } finally {
      setDeletingMessageId(null);
    }
  }, [getAuthToken, getChatIdForAPI, getChatStorageIds, currentChat, messages]);

  // Set by the conversation-safety code below: after the chat is cleared,
  // re-posts the block notice if this consultant is blocked (clearing deleted
  // it, and a consultant who hadn't seen it yet would no longer know).
  const afterChatClearedRef = useRef(null);

  const deleteWholeChat = useCallback(async () => {
    const apiChatId = getChatIdForClearAPI();
    const localChatId = getChatIdForAPI();

    setConfirmState({
      visible: true,
      title: 'Delete Chat',
      message: 'Are you sure you want to delete all messages? You can start a new conversation after.',
      destructive: true,
      onCancel: () => setConfirmState(s => ({ ...s, visible: false })),
      onConfirm: async () => {
        setConfirmState(s => ({ ...s, visible: false }));
        try {
          const token = await getAuthToken();

          if (!apiChatId) {
            Alert.alert("Error", "Chat ID not found");
            return false;
          }

          await axios.delete(
            `${API_BASE_URL}/api/chat/clear/${apiChatId}`,
            {
              headers: {
                Authorization: token ? `Bearer ${token}` : undefined,
                'Content-Type': 'application/json',
              },
            }
          );

          setMessages([]);
          await Promise.all(getChatStorageIds().map((id) => clearCachedChatMessages(id)));
          setCallHistory([]);
          setNewMessage('');
          setChatStatus('active');
          afterChatClearedRef.current?.();

          try {
            const savedChats = JSON.parse(
              await AsyncStorage.getItem("activeChats") || "[]"
            );
            const updatedChats = savedChats.map(c =>
              (
                c.chatId === apiChatId ||
                c.chatId === localChatId ||
                String(c.id) === String(apiChatId) ||
                String(c.id) === String(localChatId) ||
                String(c._id) === String(apiChatId) ||
                String(c._id) === String(localChatId) ||
                String(c.id) === String(currentChat?.id)
              )
                ? {
                    ...c,
                    messages: [],
                    unread: 0,
                    status: 'active',
                    lastMessage: null,
                    lastMessageAt: null
                  }
                : c
            );
            await AsyncStorage.setItem("activeChats", JSON.stringify(updatedChats));
          } catch (storageErr) {
            console.error("Storage update error:", storageErr);
          }

          setCurrentChat(prev => prev ? {
            ...prev,
            messages: [],
            status: 'active',
            lastMessage: null,
            lastMessageAt: null
          } : null);

          setShowOptions(false);
          Alert.alert("Success", "Chat cleared! You can now start a new conversation.");
          return true;

        } catch (error) {
          console.error("❌ Delete chat failed:", error?.response?.data || error.message);
          Alert.alert(
            "Error",
            `Could not clear chat: ${error?.response?.data?.error || error.message || "Failed to clear chat on server"}`
          );
          return false;
        }
      }
    });
  }, [getAuthToken, getChatIdForAPI, getChatIdForClearAPI, getChatStorageIds, currentChat]);

  const handlePickAttachment = useCallback(async () => {
    if (isSending) return;

    try {
      const [picked] = await pick();
      if (!picked?.uri) {
        Alert.alert("Attachment", "Unable to read selected file.");
        return;
      }

      setPendingAttachment({
        uri: picked.uri,
        name: picked.name || `file_${Date.now()}`,
        type: picked.type || picked.mimeType || "application/octet-stream",
        size: picked.size || picked.fileSize || 0,
      });
    } catch (error) {
      if (error?.code === "OPERATION_CANCELED") return;
      console.error("Attachment pick error:", error);
      Alert.alert("Attachment", "Failed to pick file. Please try again.");
    }
  }, [isSending]);

  const initiateVideoCall = useCallback(async () => {
    if (!currentCounselor) {
      setCallError("Consultant information not available");
      return;
    }

    setIsInitiatingCall(true);
    setCallError(null);

    try {
      const token = await getAuthToken();
      const initiatorId = resolveCurrentUserId();
      const receiverId = resolveCounselorId();

      if (!initiatorId || !receiverId) throw new Error("Unable to start call. Missing user/consultant ID.");

      let response;
      try {
        response = await axios.post(`${API_BASE_URL}/api/video/calls/initiate`, {
          initiatorId, initiatorType: "user", receiverId, receiverType: "counsellor", callType: "video",
        }, { headers: { "Content-Type": "application/json", Authorization: token ? `Bearer ${token}` : "" } });
      } catch (error) {
        const pending = getPendingCallResponseData(error);
        if (!pending) throw error;
        response = { data: pending };
      }

      if (response.data && response.data.success) {
        if (isNotificationOnlyCallResponse(response.data)) {
          const message = getNotificationOnlyCallMessage(response.data, currentCounselor?.name || "Consultant");
          setCallError(null);
          Alert.alert("Call request sent", message);
          return;
        }

        const receiverProfilePhoto = response.data.callData?.receiver?.profilePhoto || getProfilePhotoUrl(currentCounselor) || currentCounselor?.avatar || currentCounselor?.name?.charAt(0) || "👤";
        const streamRoomId = getStreamRoomId(response.data, response.data.callData);
        const callData = {
          id: response.data.callData?.id,
          callId: response.data.callId,
          roomId: streamRoomId,
          streamCallId: streamRoomId,
          name: response.data.callData?.receiver?.name || currentCounselor.name || "Consultant",
          type: "video",
          callType: "video",
          profilePic: receiverProfilePhoto,
          phoneNumber: currentCounselor?.phoneNumber,
          status: response.data.status || "ringing",
          date: "Today",
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          apiCallData: response.data.callData,
          initiator: response.data.callData?.initiator,
          receiver: response.data.callData?.receiver,
          currentUserId: initiatorId,
          currentUserType: "user",
        };
        setSelectedCall(callData);
        setIsVideoModalOpen(true);
      } else {
        throw new Error(response.data?.message || "Failed to initiate video call");
      }
    } catch (error) {
      console.error("Error initiating video call:", error);
      setCallError(getCallInitiationErrorMessage(error, 'Failed to initiate video call. Please try again.'));
    } finally {
      setIsInitiatingCall(false);
    }
  }, [currentCounselor, getAuthToken, resolveCurrentUserId, resolveCounselorId]);

  const initiateVoiceCall = useCallback(async () => {
    if (!currentCounselor) {
      setCallError("Consultant information not available");
      return;
    }

    setIsInitiatingCall(true);
    setCallError(null);

    try {
      const token = await getAuthToken();
      const initiatorId = resolveCurrentUserId();
      const receiverId = resolveCounselorId();

      if (!initiatorId || !receiverId) throw new Error("Unable to start call. Missing user/consultant ID.");

      let response;
      try {
        response = await axios.post(`${API_BASE_URL}/api/video/calls/initiate`, {
          initiatorId, initiatorType: "user", receiverId, receiverType: "counsellor", callType: "audio",
        }, { headers: { "Content-Type": "application/json", Authorization: token ? `Bearer ${token}` : "" } });
      } catch (error) {
        const pending = getPendingCallResponseData(error);
        if (!pending) throw error;
        response = { data: pending };
      }

      if (response.data && response.data.success) {
        if (isNotificationOnlyCallResponse(response.data)) {
          const message = getNotificationOnlyCallMessage(response.data, currentCounselor?.name || "Consultant");
          setCallError(null);
          Alert.alert("Call request sent", message);
          return;
        }

        const receiverProfilePhoto = response.data.callData?.receiver?.profilePhoto || getProfilePhotoUrl(currentCounselor) || currentCounselor?.avatar || currentCounselor?.name?.charAt(0) || "👤";
        const streamRoomId = getStreamRoomId(response.data, response.data.callData);
        const callData = {
          id: response.data.callData?.id,
          callId: response.data.callId,
          roomId: streamRoomId,
          streamCallId: streamRoomId,
          name: response.data.callData?.receiver?.name || currentCounselor.name || "Consultant",
          type: "voice",
          callType: "audio",
          profilePic: receiverProfilePhoto,
          phoneNumber: currentCounselor?.phoneNumber,
          status: response.data.status || "ringing",
          date: "Today",
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          apiCallData: response.data.callData,
          initiator: response.data.callData?.initiator,
          receiver: response.data.callData?.receiver,
          currentUserId: initiatorId,
          currentUserType: "user",
        };
        setSelectedCall(callData);
        setIsVoiceModalOpen(true);
      } else {
        throw new Error(response.data?.message || "Failed to initiate voice call");
      }
    } catch (error) {
      console.error("Error initiating voice call:", error);
      setCallError(getCallInitiationErrorMessage(error, 'Failed to initiate voice call. Please try again.'));
    } finally {
      setIsInitiatingCall(false);
    }
  }, [currentCounselor, getAuthToken, resolveCurrentUserId, resolveCounselorId]);

  // Ask the server right before calling — an unblock on the website must work
  // at once, and a stale "blocked" on this phone must not stop the call.
  const handleVideoCall = useCallback(async () => {
    const fresh = await refreshServerBlockRef.current();
    if (fresh ?? isBlockedRef.current) { blockedCallAlertRef.current(); return; }
    initiateVideoCall();
  }, [initiateVideoCall]);
  const handleVoiceCall = useCallback(async () => {
    const fresh = await refreshServerBlockRef.current();
    if (fresh ?? isBlockedRef.current) { blockedCallAlertRef.current(); return; }
    initiateVoiceCall();
  }, [initiateVoiceCall]);
  
  const handleCloseModal = useCallback(() => {
    setIsVideoModalOpen(false);
    setIsVoiceModalOpen(false);
    setSelectedCall(null);
    setCallError(null);
    loadCallHistory();

    // Opened purely to host a call started elsewhere (My Appointments): go back
    // there instead of leaving the user sitting in a chat they didn't open.
    if (launchedCallRef.current) {
      launchedCallRef.current = false;
      if (navigation.canGoBack()) navigation.goBack();
    }
  }, [loadCallHistory, navigation]);

  // Initialize chat and fetch messages
  useEffect(() => {
    const initializeChat = async () => {
      try {
        const savedChats = JSON.parse(await AsyncStorage.getItem("activeChats") || "[]");
        const routeCounselorId =
          counselorId ||
          initialCounselor?.id ||
          initialCounselor?._id ||
          initialCounselor?.counselorId ||
          initialCounselor?.counsellorId ||
          null;
        let chat = savedChats.find(c => chatId && String(c.chatId) === String(chatId)) ||
          savedChats.find(c => chatMongoId && (
            String(c.id) === String(chatMongoId) ||
            String(c._id) === String(chatMongoId) ||
            String(c.chatId) === String(chatMongoId)
          )) ||
          savedChats.find(c => routeCounselorId && (
            String(c.counselorId) === String(routeCounselorId) ||
            String(c.counselor?._id) === String(routeCounselorId) ||
            String(c.counselor?.id) === String(routeCounselorId)
          ));

        if (chat) {
          setCurrentChat(chat);
          if (chat.counselor) {
            setCurrentCounselor(normalizeCounselorForChat(chat.counselor) || chat.counselor);
          }
          if (chat.messages && chat.messages.length > 0) {
            initialLoadDoneRef.current = false;
            shouldAutoScrollRef.current = true;
            setMessages(chat.messages);
            setTimelineReady(true);
          }
          
          if (chat.unread) {
            const updatedChats = savedChats.map(c => c.id === chat.id ? { ...c, unread: false } : c);
            await AsyncStorage.setItem("activeChats", JSON.stringify(updatedChats));
          }
        } else if (initialCounselor || counselorId || chatId) {
          const newChat = {
            id: Date.now(),
            // Keep the local chat id stable so cache/outbox keys remain the
            // same when the screen is reopened without a server chat id.
            chatId: chatId || getChatIdForAPI(),
            counselorId: counselorId || initialCounselor?.id || initialCounselor?._id || null,
            counselor: normalizeCounselorForChat(initialCounselor || { id: counselorId }) || initialCounselor || { id: counselorId },
            user: initialUser || { name: "User", email: "user@example.com" },
            messages: [],
            unread: false,
            startedAt: new Date().toISOString(),
          };
          setCurrentChat(newChat);
          const updatedChats = [...savedChats, newChat];
          await AsyncStorage.setItem("activeChats", JSON.stringify(updatedChats));
        }

        // Hydrate from the dedicated per-chat cache before attempting the API.
        // This makes the thread usable immediately in airplane mode instead of
        // waiting for the failed request timeout.
        const localMessages = await loadMessagesFromLocalStorage();
        if (localMessages.length > 0) setTimelineReady(true);
        const silentFetch = localMessages.length > 0 || messagesCountRef.current > 0 || (chat && chat.messages && chat.messages.length > 0);
        await fetchMessagesFromAPI(silentFetch);
        setTimelineReady(true);
        
      } catch (error) {
        console.error("Error loading chat:", error);
        // Never leave the thread stuck behind the spinner because one of the
        // two requests failed.
        setTimelineReady(true);
      }
    };

    initializeChat();
    // Safety net: if either request hangs, show whatever we have rather than
    // spinning forever.
    const readyGuard = setTimeout(() => setTimelineReady(true), 6000);
    // NOTE: deliberately NOT depending on fetchMessagesFromAPI / loadCallHistory.
    // Those callbacks change identity whenever currentChat changes, and this
    // effect calls setCurrentChat() — so including them created an infinite
    // init→setCurrentChat→callback-identity-change→re-init loop that refetched
    // the whole thread constantly (messages "reloaded" on every send, and a
    // just-deleted message kept reappearing/flickering until the server delete
    // finished). The web ChatBox depends only on these four values too.
    return () => clearTimeout(readyGuard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counselorId, chatId, chatMongoId, initialCounselor, initialUser]);

  // Save messages to AsyncStorage
  useEffect(() => {
    const saveMessages = async () => {
      // Do not let the first render overwrite an existing offline cache with
      // an empty array before initializeChat has hydrated it.
      if (!timelineReady) return;

      const apiChatId = getChatIdForAPI();
      if (!apiChatId) return;

      try {
        const storageIds = getChatStorageIds();
        // A failed/offline bootstrap can briefly render an empty state before
        // hydration completes. Never replace a known transcript with [] in
        // that race; explicit delete actions clear the cache themselves.
        if (messages.length === 0) {
          const existingCaches = await Promise.all(storageIds.map((id) => getCachedChatMessages(id)));
          if (existingCaches.some((cached) => cached.length > 0)) return;
        }
        await Promise.all(storageIds.map((id) => saveCachedChatMessages(id, messages)));

        if (!currentChat) return;

        const savedChats = JSON.parse(await AsyncStorage.getItem("activeChats") || "[]");
        const updatedChats = savedChats.map(chat => {
          if (
            chat.id === currentChat.id ||
            String(chat.chatId) === String(apiChatId) ||
            String(chat._id) === String(apiChatId)
          ) {
            return {
              ...chat,
              messages,
              lastMessage: messages[messages.length - 1]?.text || null,
              lastMessageTime: messages[messages.length - 1]?.time || null,
              unread: false,
              chatStatus,
            };
          }
          return chat;
        });
        await AsyncStorage.setItem("activeChats", JSON.stringify(updatedChats));
      } catch (error) {
        console.error("Error saving messages:", error);
      }
    };
    saveMessages();
  }, [messages, currentChat, chatStatus, timelineReady, getChatIdForAPI, getChatStorageIds]);

  // Socket connection for real-time chat
  useEffect(() => {
    const apiChatId = chatId || currentChat?.chatId;
    if (!apiChatId) return;

    const setupSocket = async () => {
      const token = await getAuthToken();
      if (!token) return;

      const unsubscribers = [];
      try {
        const socket = await socketService.connect();
        chatSocketRef.current = socket;
        setIsSocketConnected(!!socket?.connected);
        const currentChatIds = [
          apiChatId,
          currentChat?.chatId,
          currentChat?.id,
          currentChat?._id,
        ]
          .filter(Boolean)
          .map((id) => String(id));

        const isCurrentChatEvent = (payload = {}) => {
          const payloadChatIds = [
            payload.publicChatId,
            payload.chatId,
            payload._id,
            payload.id,
          ]
            .filter(Boolean)
            .map((id) => String(id));

          return payloadChatIds.some((id) => currentChatIds.includes(id));
        };

        const onConnect = () => {
          setIsSocketConnected(true);
          socket.emit("join-chat", { chatId: apiChatId });
          // Reconnected: the block may have changed (e.g. on the website).
          refreshServerBlockRef.current();
        };

        unsubscribers.push(await socketService.on('connect', onConnect));
        if (socket.connected) onConnect();
        // A block / unblock (app or website) updates the chat on the server.
        unsubscribers.push(await socketService.on('chats:updated', () => refreshServerBlockRef.current()));
        unsubscribers.push(await socketService.on('disconnect', () => setIsSocketConnected(false)));

        unsubscribers.push(await socketService.on('presence-update', ({ userId, isOnline: presenceOnline, lastSeen }) => {
          const counselorKey = resolveCounselorIdRef.current();
          if (!counselorKey || String(userId) !== String(counselorKey)) return;
          setCurrentCounselor((prev) => prev ? { ...prev, online: !!presenceOnline, status: presenceOnline ? 'online' : 'offline', lastSeen: lastSeen || prev.lastSeen || null } : prev);
        }));

        unsubscribers.push(await socketService.on('new-message', (messageData) => {
          if (!isCurrentChatEvent(messageData)) return;
          const userId = resolveCurrentUserIdRef.current();
          const isOwn = messageData.senderRole === 'user' && String(messageData.senderId) === String(userId);
          const transformedMessage = {
            id: messageData.id || messageData.messageId || `rt_${Date.now()}`,
            messageId: messageData.messageId,
            text: messageData.content,
            sender: isOwn ? 'user' : 'counselor',
            senderRole: messageData.senderRole,
            time: new Date(messageData.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            fullTime: messageData.createdAt,
            contentType: messageData.contentType,
            attachmentType: messageData.attachmentType || messageData.contentType || null,
            attachmentUrl: messageData.attachmentUrl || null,
            attachmentName: messageData.attachmentName || null,
            isRead: messageData.isRead,
            status: 'sent',
          };
          // Match the counselor screen: a new message pins to newest and the
          // content-size change performs the scroll.
          shouldAutoScrollRef.current = true;
          setMessages(prev => {
            // We already have this exact message (e.g. our POST response landed
            // first) — nothing to do.
            if (prev.some(msg => msg.messageId && messageData.messageId && msg.messageId === messageData.messageId)) return prev;
            // Our own echo: swap the optimistic "sending" bubble in place so it
            // never flickers/disappears. (Previously it was removed and only
            // re-added by the HTTP response, so the bubble blinked out.)
            if (isOwn) {
              const tempIndex = prev.findIndex(m => m.isTemporary);
              if (tempIndex !== -1) {
                const next = [...prev];
                next[tempIndex] = transformedMessage;
                return next;
              }
            }
            return [...prev, transformedMessage];
          });
        }));

        unsubscribers.push(await socketService.on('user-typing', ({ userRole, isTyping: typing }) => {
          if (userRole !== 'user') setRemoteIsTyping(typing);
        }));

        unsubscribers.push(await socketService.on('messages-read', (payload) => {
          if (!isCurrentChatEvent(payload)) return;
          setMessages(prev => prev.map(msg => msg.sender === 'user' ? { ...msg, isRead: true } : msg));
        }));

        unsubscribers.push(await socketService.on('chat-status-update', (payload) => {
          const { status } = payload || {};
          if (isCurrentChatEvent(payload)) {
            setChatStatus(status);
            setCurrentChat(prev => prev ? { ...prev, status } : prev);
          }
        }));

        unsubscribers.push(await socketService.on('connect_error', (err) => {
          setIsSocketConnected(false);
          console.error('Chat shared socket connection error:', err?.message || err);
        }));

        chatSocketRef.current._unsubscribers = unsubscribers;
      } catch (err) {
        console.error('Failed to setup shared chat socket:', err);
      }
    };

    setupSocket();

    return () => {
      try {
        const unsub = chatSocketRef.current?._unsubscribers || [];
        unsub.forEach(fn => { try { fn(); } catch {} });
      } catch (e) {}
      chatSocketRef.current = null;
      setIsSocketConnected(false);
    };
  }, [chatId, currentChat?.chatId, currentChat?.id, currentChat?._id, getAuthToken]);

  const handleTypingIndicator = useCallback(() => {
    const apiChatId = chatId || currentChat?.chatId;
    if (!chatSocketRef.current || !apiChatId) return;

    chatSocketRef.current.emit("typing", { chatId: apiChatId, isTyping: true });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (chatSocketRef.current) {
        chatSocketRef.current.emit("typing", { chatId: apiChatId, isTyping: false });
      }
    }, 2000);
  }, [chatId, currentChat?.chatId]);

  // Latest values for the timers and focus refresh below. Each fetch stores a
  // new currentChat object (and so a new fetchMessagesFromAPI); depending on
  // them directly re-ran the focus refresh after every fetch — an endless
  // fetch → re-render loop that kept the JS thread busy (the keyboard lagged).
  const currentChatRef = useRef(currentChat);
  currentChatRef.current = currentChat;
  const fetchMessagesRef = useRef(fetchMessagesFromAPI);
  fetchMessagesRef.current = fetchMessagesFromAPI;

  // Fallback polling
  useEffect(() => {
    const interval = setInterval(() => {
      // Silent = background refresh that must not disturb the user's scroll.
      // Skip if we just deleted a message — the server needs 5 seconds to confirm
      // before a refetch tries to re-add it (avoid the delete flicker).
      if (!isSocketConnected && currentChatRef.current && !deletedRecentlyRef.current) {
        fetchMessagesRef.current(true);
      }
    }, 45000);
    return () => clearInterval(interval);
  }, [isSocketConnected]);

  // Auto-refresh when the user comes back to this screen. The first load is
  // done by the mount effect above, while currentChat is still empty here.
  useFocusEffect(
    useCallback(() => {
      if (currentChatRef.current && !deletedRecentlyRef.current) {
        fetchMessagesRef.current(true);
      }
    }, [])
  );

  const handleInputChange = (text) => {
    setNewMessage(text);
    if (text.trim() !== "") handleTypingIndicator();
  };

  useEffect(() => {
    const spokenText = String(voiceTranscript || "").trim();
    if (!spokenText) return;

    const baseText = voiceTypingBaseRef.current;
    const spacer = baseText && !/\s$/.test(baseText) ? " " : "";
    setNewMessage(`${baseText}${spacer}${spokenText}`);
    handleTypingIndicator();
  }, [voiceTranscript, handleTypingIndicator]);

  useEffect(() => {
    if (voiceTypingError) {
      console.warn("[Chat Speech-to-Text] error:", voiceTypingError);
    }
  }, [voiceTypingError]);

  const handleVoiceTypingPress = useCallback(() => {
    if (isVoiceTyping) {
      stopVoiceTyping();
      return;
    }

    voiceTypingBaseRef.current = newMessage || "";
    clearVoiceTranscript();
    messageInputRef.current?.focus();
    startVoiceTyping();
  }, [clearVoiceTranscript, isVoiceTyping, newMessage, startVoiceTyping, stopVoiceTyping]);

  const confirmDeleteCall = useCallback((item) => {
    setConfirmState({
      visible: true,
      title: 'Delete Call',
      message: `Remove this ${item.type === 'video' ? 'video' : 'voice'} call from the chat?\n\nThis action cannot be undone.`,
      destructive: true,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      onCancel: () => setConfirmState(s => ({ ...s, visible: false })),
      onConfirm: async () => {
        setConfirmState(s => ({ ...s, visible: false }));
        await hideCallEntry(item.id);
      },
    });
  }, [hideCallEntry]);

  // Counselor identity — declared before renderMessage so its deps are in scope.
  const counselorName = currentCounselor?.displayName || currentCounselor?.name || "Consultant";
  const counselorOnline = resolveOnlineStatus(currentCounselor);
  const counselorProfilePhoto = getProfilePhotoUrl(currentCounselor);
  // Phones: the header shows a short handle (max 8 chars) so long names don't
  // crowd the bar. Tablets / wide windows have room for the full name; the
  // Text's numberOfLines={1} still ends it with "…" if it ever runs out.
  const counselorShortName = windowWidth >= 600 || counselorName.length <= 8
    ? counselorName
    : `${counselorName.slice(0, 8)}…`;

  // ── Conversation safety ────────────────────────────────────────────────
  // Profile sheet (tap the consultant's name / photo), report to support by
  // email, and server-backed block/unblock. A blocked consultant can't be
  // messaged or called from this chat until unblocked.
  const [showProfile, setShowProfile] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const safetyConsultantId = currentCounselor?.id?.toString() || currentCounselor?._id?.toString() || counselorId || '';

  // A reused ChatBox screen must not carry the previous conversation's server
  // status while the new chat is loading.
  useEffect(() => {
    setServerBlockedStatus(null);
  }, [safetyConsultantId, chatId]);

  // The server's status wins over this phone's saved copy, which is brought in
  // line with it (that copy also hides messages / pushes and marks the chat
  // list), so an unblock on the website lifts the block here too.
  refreshServerBlockRef.current = async () => {
    const apiChatId = getChatIdForAPI();
    if (!apiChatId) return null;
    try {
      const { blockedByUser } = await fetchChatBlockStatus(apiChatId);
      if (blockedByUser === null) return null;
      setServerBlockedStatus(blockedByUser);
      if (!blockedByUser) setCallError(null);
      if (safetyConsultantId) {
        const saved = await getBlockEntry(safetyConsultantId);
        if (isBlockActive(saved) !== blockedByUser && (saved || blockedByUser)) {
          const next = await setConsultantBlocked(safetyConsultantId, blockedByUser, {
            name: counselorName,
            chatIds: [apiChatId, chatId, chatMongoId, currentChat?.chatId, currentChat?._id, currentChat?.id],
          });
          setBlockEntry(next);
        }
      }
      return blockedByUser;
    } catch (error) {
      console.warn('[Chat] block status check failed:', error?.response?.status || error?.message);
      return null;
    }
  };

  // On chat open, and whenever the app returns to the foreground.
  useEffect(() => {
    refreshServerBlockRef.current();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshServerBlockRef.current();
    });
    return () => sub.remove();
  }, [safetyConsultantId, chatId, currentChat?.chatId]);

  useEffect(() => {
    let active = true;
    getBlockEntry(safetyConsultantId).then(async (entry) => {
      // A block saved before chat ids were kept: add this chat's ids so the
      // chat list and pushes recognise it too (the block itself is unchanged).
      if (isBlockActive(entry) && !(entry.chatIds || []).length) {
        entry = await setConsultantBlocked(safetyConsultantId, true, {
          chatIds: [getChatIdForAPI(), chatId, chatMongoId, currentChat?.chatId, currentChat?._id, currentChat?.id],
        });
      }
      if (active) setBlockEntry(entry);
    });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safetyConsultantId, currentChat?.chatId]);

  // No "typing…" from a blocked consultant either.
  useEffect(() => {
    if (isBlocked) setRemoteIsTyping(false);
  }, [isBlocked, remoteIsTyping]);

  // Block state now lives on the server; clearing messages must not recreate a
  // block/unblock status as an ordinary chat message.
  afterChatClearedRef.current = null;

  afterServerMessagesRef.current = null;

  const applyBlock = useCallback(async (blocked) => {
    const apiChatId = getChatIdForAPI();
    if (!safetyConsultantId || !apiChatId || isBlockUpdating) return false;

    setIsBlockUpdating(true);
    try {
      const token = await getAuthToken();
      const response = await axios.patch(
        `${API_BASE_URL}/api/chat/chat/${encodeURIComponent(apiChatId)}/block`,
        { blocked },
        { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } },
      );
      // The mutation endpoint may return a top-level action status such as
      // `status: "unblocked"`; unlike message refreshes, that status belongs to
      // this block operation and is safe to consume.
      const nextBlockedStatus =
        resolveBlockedStatus(response.data) ??
        parseBlockedStatusValue(response.data?.status) ??
        parseBlockedStatusValue(response.data?.data?.status) ??
        blocked;
      const entry = await setConsultantBlocked(safetyConsultantId, nextBlockedStatus, {
        name: counselorName,
        // Every id this chat goes by, so the chat list and pushes match it too.
        chatIds: [apiChatId, chatId, chatMongoId, currentChat?.chatId, currentChat?._id, currentChat?.id],
      });

      setServerBlockedStatus(nextBlockedStatus);
      setBlockEntry(entry);
      if (nextBlockedStatus) {
        messageInputRef.current?.blur();
        setNewMessage('');
        setPendingAttachment(null);
      } else {
        // Remove any stale "call unavailable/blocked" error immediately so
        // both voice and video actions are usable after a successful unblock.
        setCallError(null);
      }

      return true;
    } catch (error) {
      console.error('Failed to update chat block status:', error?.response?.data || error);
      Alert.alert(
        blocked ? 'Could not block consultant' : 'Could not unblock consultant',
        error?.response?.data?.message ||
          error?.response?.data?.error ||
          'Please check your connection and try again.',
      );
      return false;
    } finally {
      setIsBlockUpdating(false);
    }
  }, [safetyConsultantId, counselorName, chatId, chatMongoId, currentChat, getAuthToken, getChatIdForAPI, isBlockUpdating]);

  const toggleBlock = useCallback(() => {
    if (isBlockUpdating) return;
    setShowOptions(false);
    setShowProfile(false);
    if (isBlocked) {
      setConfirmState({
        visible: true,
        title: `Unblock ${counselorName}?`,
        message: 'You will be able to message and call them again.',
        destructive: false,
        success: true,
        confirmText: 'Unblock',
        onCancel: () => setConfirmState(s => ({ ...s, visible: false })),
        onConfirm: async () => {
          setConfirmState(s => ({ ...s, visible: false }));
          await applyBlock(false);
        },
      });
      return;
    }
    setConfirmState({
      visible: true,
      title: `Block ${counselorName}?`,
      message: 'You won\'t be able to message or call them from this chat until you unblock. Your chat history stays. To tell our team what happened, use Report.',
      destructive: true,
      confirmText: 'Block',
      onCancel: () => setConfirmState(s => ({ ...s, visible: false })),
      onConfirm: async () => {
        setConfirmState(s => ({ ...s, visible: false }));
        await applyBlock(true);
      },
    });
  }, [isBlocked, isBlockUpdating, counselorName, applyBlock]);

  const openReport = useCallback(() => {
    setShowOptions(false);
    setShowProfile(false);
    setShowReport(true);
  }, []);

  const submitReport = useCallback(async ({ reasonId, details, alsoBlock }) => {
    await emailConsultantReport({
      reasonId,
      details,
      consultant: { ...currentCounselor, id: safetyConsultantId, name: counselorName },
      chatId: getChatIdForAPI() || '',
      userId: resolveCurrentUserId() || '',
      alsoBlocked: alsoBlock || isBlocked,
    });
    if (alsoBlock) await applyBlock(true);
    setShowReport(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCounselor, safetyConsultantId, counselorName, resolveCurrentUserId, isBlocked, applyBlock]);

  const blockedCallAlert = useCallback(() => {
    Alert.alert('Consultant blocked', `Unblock ${counselorName} to call them.`);
  }, [counselorName]);
  blockedCallAlertRef.current = blockedCallAlert;

  const renderCallItem = useCallback((item) => {
    const { isOutgoing, isAlert, statusLabel, durationText } = describeCall(item);
    const isSelected = selectedMessageId === item.id;

    return (
      <>
        <TouchableOpacity
          activeOpacity={0.85}
          onLongPress={() => setSelectedMessageId(item.id)}
          style={[styles.messageRow, isOutgoing ? styles.messageRowRight : styles.messageRowLeft]}
        >
          <View style={[styles.callBubble, isOutgoing ? styles.callBubbleOut : styles.callBubbleIn]}>
            <View style={styles.callIconCircle}>
              <Ionicons
                name={item.type === "video" ? "videocam" : "call"}
                size={18}
                color="#00652C"
              />
            </View>
            <View style={styles.callTextWrap}>
              <Text style={styles.callTitle}>
                {isOutgoing ? "Outgoing" : "Incoming"} {item.type === "video" ? "Video" : "Voice"} Call
              </Text>
              <View style={styles.callMetaRow}>
                <Ionicons
                  name={isAlert ? "arrow-down-outline" : isOutgoing ? "arrow-up-outline" : "arrow-down-outline"}
                  size={12}
                  color={isAlert ? "#ef4444" : "#64748b"}
                />
                <Text style={[styles.callMeta, isAlert && styles.callMetaAlert]}>
                  {statusLabel}{durationText ? ` · ${durationText}` : ""}
                </Text>
              </View>
            </View>
            <Text style={styles.callTime}>{item.time}</Text>
          </View>
        </TouchableOpacity>
        {/* Call delete menu - Only Delete option */}
        <Modal transparent visible={isSelected} animationType="fade" onRequestClose={() => setSelectedMessageId(null)}>
          <TouchableOpacity style={styles.actionMenuOverlay} activeOpacity={1} onPress={() => setSelectedMessageId(null)}>
            <View style={styles.actionMenuBox}>
              <Text style={styles.actionMenuTitle}>{item.type === 'video' ? t('Video Call') : t('Voice Call')}</Text>
              <View style={styles.actionMenuDivider} />
              <TouchableOpacity
                style={styles.actionMenuItem}
                onPress={() => {
                  setSelectedMessageId(null);
                  confirmDeleteCall(item);
                }}
              >
                <Ionicons name="trash-outline" size={20} color="#dc2626" />
                <Text style={[styles.actionMenuItemText, { color: '#dc2626', fontWeight: '600' }]}>{t('Delete Call')}</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>
      </>
    );
  }, [confirmDeleteCall, selectedMessageId]);

  const renderMessage = useCallback(({ item }) => {
    if (item.isCall) return renderCallItem(item);

    // The block / unblock notice this app posted for the consultant: a small
    // centred note here, not a chat bubble.
    const noticeKind = blockNoticeKind(item.text);
    if (noticeKind && item.sender === 'user') {
      return (
        <View style={styles.blockNoticeRow}>
          <View style={[styles.blockNoticeChip, noticeKind === 'unblocked' && styles.unblockNoticeChip]}>
            <Ionicons
              name={noticeKind === 'blocked' ? 'ban-outline' : 'lock-open-outline'}
              size={13}
              color={noticeKind === 'blocked' ? '#B91C1C' : PATIENT.primary}
            />
            <Text style={[styles.blockNoticeText, noticeKind === 'unblocked' && styles.unblockNoticeText]}>
              {noticeKind === 'blocked' ? t('You blocked this consultant') : t('You unblocked this consultant')}
            </Text>
          </View>
        </View>
      );
    }

    if (item.isDaySeparator) {
      return (
        <View style={styles.daySeparatorRow}>
          <View style={styles.daySeparatorLine} />
          <Text style={styles.daySeparatorLabel}>{t(item.label)}</Text>
          <View style={styles.daySeparatorLine} />
        </View>
      );
    }

    const isUser = item.sender === "user";
    const isDeleting = String(deletingMessageId) === String(item.id) ||
                       String(deletingMessageId) === String(item.messageId);
    const canDelete = !item.isTemporary && item.status !== "sending" && item.status !== "error";

    // Check if this is an image-only message (image with no text)
    const hasAttachment = item.attachmentName || item.attachmentUrl || item.attachment;
    const url = hasAttachment ? getAttachmentUrl(item) : '';
    const isImage = hasAttachment ? isImageAttachment(item) : false;

    // The API keeps an attachment's URL/filename in `content`, which the message
    // mapper assigns to `text` - so a picture arrived with its own URL (or
    // "screenshot.png") printed above it. Suppressed only when the text really
    // duplicates the attachment, so a genuine caption sent with an image stays.
    const rawText = String(item.text || '').trim();
    const textDuplicatesAttachment =
      !!hasAttachment &&
      !!rawText &&
      (rawText === url.trim() ||
        rawText === String(item.attachmentName || '').trim() ||
        rawText === url.split('/').pop());
    const hasText = !!rawText && !textDuplicatesAttachment;

    const isImageOnly = hasAttachment && !hasText && isImage && url && !failedImageUrls.has(url);

    const handleDeleteMessage = async () => {
      if (!canDelete) return;
      Alert.alert(
        "Delete Message",
        "Delete this message? This action cannot be undone.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: async () => {
              await deleteMessage(item.id);
            },
          },
        ],
      );
    };

    // Bubble inner content — shared by the gradient (sent) and plain (received)
    // wrappers so both look identical apart from the background.
    const inner = (
      <>
        {hasText && (
          <TranslatedMessageBubble
            text={item.text}
            isUser={isUser}
            style={[styles.messageText, isUser ? styles.userMessageText : styles.counselorMessageText]}
            onMentionPress={handleMentionPress}
          />
        )}
        {(item.attachmentName || item.attachmentUrl) && (() => {
          const url = getAttachmentUrl(item);
          const name = item.attachmentName || '';
          const isImage = isImageAttachment(item);
          const imageFailedToLoad = failedImageUrls.has(url);

          if (isImage && url && !imageFailedToLoad) {
            return (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => setZoomImageUrl(url)}
                style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: '#f0f0f0' }}
              >
                <Image
                  source={{ uri: url }}
                  style={styles.attachmentImage}
                  resizeMode="cover"
                  onError={() => {
                    setFailedImageUrls(prev => new Set([...prev, url]));
                  }}
                />
              </TouchableOpacity>
            );
          }
          return (
            <TouchableOpacity activeOpacity={0.85} onPress={() => openAttachment(url)}>
              <View style={[styles.attachmentBubble, isUser ? styles.userAttachmentBubble : styles.counselorAttachmentBubble]}>
                <Ionicons name="document-text-outline" size={16} color={isUser ? '#ffffff' : '#6366f1'} />
                <Text
                  style={[styles.attachmentBubbleText, isUser ? styles.userAttachmentBubbleText : styles.counselorAttachmentBubbleText]}
                  numberOfLines={1}
                >
                  📎 {name || 'Attachment'}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })()}
      </>
    );

    // Time + read-receipt row — sits BELOW the bubble (per design).
    const metaRow = (
      <View style={[styles.metaRow, isUser && styles.metaRowRight]}>
        <Text style={styles.metaTime}>{item.time}</Text>
        {isUser && (item.status === "sending" || item.status === "queued") && (
          <Ionicons name="time-outline" size={14} color="#64748B" />
        )}
        {isUser && item.status === "sent" && (
          <Ionicons
            name={item.isRead ? "checkmark-done" : "checkmark"}
            size={15}
            // #94a3b8 on the light chat background was 2.3:1 - below the 3:1
            // minimum for icons, hence "visible on my phone, not on others".
            color={item.isRead ? "#1687D9" : "#64748B"}
          />
        )}
        {isUser && item.status === "error" && (
          <Ionicons name="alert-circle-outline" size={15} color="#EF4444" />
        )}
      </View>
    );

    return (
      <TouchableOpacity
        activeOpacity={1}
        onLongPress={() => canDelete && handleDeleteMessage()}
        style={[styles.messageRow, isUser ? styles.messageRowRight : styles.messageRowLeft]}
      >
        <View style={[styles.messageBubble, { maxWidth: bubbleMaxWidth }, isUser ? styles.messageRight : styles.messageLeft]}>
          {isUser ? (
            <LinearGradient
              colors={BRAND_GRADIENT}
              start={GRADIENT_START}
              end={GRADIENT_END}
              style={[styles.messageContent, styles.userMessageContent, { alignSelf: "flex-end" }, isDeleting && styles.messageDeleting]}
            >
              {inner}
            </LinearGradient>
          ) : (
            <View style={[styles.messageContent, styles.counselorMessageContent, { alignSelf: "flex-start" }, isDeleting && styles.messageDeleting]}>
              {inner}
            </View>
          )}

          {metaRow}
        </View>
      </TouchableOpacity>
    );
  }, [renderCallItem, deleteMessage, openAttachment, deletingMessageId, bubbleMaxWidth, failedImageUrls]);

  const renderChatStatusBanner = () => {
    if (!chatStatus || chatStatus === "accepted") return null;

    let statusText = "";
    let statusStyle = {};
    switch (chatStatus) {
      case "pending":
        statusText = "⏳ Waiting for consultant to accept...";
        statusStyle = styles.statusPending;
        break;
      case "ended":
        statusText = "🔒 Session ended";
        statusStyle = styles.statusEnded;
        break;
      default: return null;
    }
    return (
      <View style={[styles.chatStatusBanner, statusStyle]}>
        <Text style={styles.chatStatusText}>{statusText}</Text>
      </View>
    );
  };

  useEffect(() => {
    setCounselorAvatarFailed(false);
  }, [counselorProfilePhoto]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoid}
        contentContainerStyle={styles.keyboardAvoidContent}
        enabled={Platform.OS === 'ios'}
        keyboardVerticalOffset={0}
      >
        <View style={styles.chatBoxMain}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                <Ionicons name="arrow-back" size={22} color="#081625" />
              </TouchableOpacity>
              {/* Tap the consultant's photo or name for their profile (the
                  photo opens full screen from there). */}
              <TouchableOpacity
                style={styles.userDetails}
                activeOpacity={0.75}
                onPress={() => setShowProfile(true)}
                accessibilityRole="button"
                accessibilityLabel={`View ${counselorName}'s profile`}
              >
                <View style={styles.profilePic}>
                  {counselorProfilePhoto && !counselorAvatarFailed ? (
                    <Image
                      source={{ uri: counselorProfilePhoto }}
                      style={styles.profileAvatarImage}
                      onError={() => setCounselorAvatarFailed(true)}
                    />
                  ) : (
                    <LinearGradient
                      colors={BRAND_GRADIENT}
                      start={GRADIENT_START}
                      end={GRADIENT_END}
                      style={styles.profileAvatar}
                    >
                      <Text style={styles.profileInitials}>{getInitials(counselorName)}</Text>
                    </LinearGradient>
                  )}
                  <View style={[styles.activeDot, counselorOnline ? styles.onlineDot : styles.offlineDot]} />
                </View>
                <View style={styles.profileInfo}>
                  <Text style={styles.profileName} numberOfLines={1} ellipsizeMode="tail">
                    {counselorShortName}
                  </Text>
                  <View style={styles.profileStatusRow}>
                    {remoteIsTyping ? (
                      <Text style={styles.typingText}>{t('Typing...')}</Text>
                    ) : (
                      <>
                        <View style={[styles.statusDot, counselorOnline ? styles.statusDotOnline : styles.statusDotOffline]} />
                        <Text style={[
                          styles.statusText,
                          counselorOnline && styles.statusTextOnline,
                        ]}>
                          {counselorOnline ? "Online" : "Offline"}
                        </Text>
                      </>
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            </View>

            <View style={styles.headerRight}>
              {/* Blocked: the call buttons stay but are greyed and explain why. */}
              <TouchableOpacity style={[styles.actionBtn, (isInitiatingCall || isBlocked) && styles.disabledBtn]} onPress={handleVideoCall} disabled={isInitiatingCall}>
                <Ionicons name="videocam" size={21} color={PATIENT.primary} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, (isInitiatingCall || isBlocked) && styles.disabledBtn]} onPress={handleVoiceCall} disabled={isInitiatingCall}>
                <Ionicons name="call" size={19} color={PATIENT.primary} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={() => setShowOptions(!showOptions)}>
                <Ionicons name="ellipsis-vertical" size={18} color={PATIENT.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {showMessageSearch && (
            <View style={styles.messageSearchBar}>
              <Ionicons name="search-outline" size={18} color="#111827" />
              <TextInput
                autoFocus
                ref={messageSearchInputRef}
                style={styles.messageSearchInput}
                value={messageSearch}
                onChangeText={setMessageSearch}
                placeholder="Search messages..."
                placeholderTextColor="#94A3B8"
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {messageSearch.length > 0 && (
                <Text style={styles.messageSearchCount}>
                  {searchableMessagesForList.length} {searchableMessagesForList.length === 1 ? 'result' : 'results'}
                </Text>
              )}
              <TouchableOpacity onPress={closeMessageSearch} style={styles.messageSearchClose} accessibilityLabel="Close message search">
                <Ionicons name="close-circle" size={19} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          )}

          {/* Options Modal */}
          <Modal transparent visible={showOptions} animationType="fade" onRequestClose={() => setShowOptions(false)}>
            <TouchableOpacity style={styles.optionsOverlay} activeOpacity={1} onPress={() => setShowOptions(false)}>
              <View style={styles.optionsMenu}>
                <Text style={styles.optionSection}>{t('Conversation')}</Text>
                <TouchableOpacity style={styles.optionItem} onPress={() => { setShowOptions(false); setShowMessageSearch(true); }}>
                  <Ionicons name="search-outline" size={18} color="#111827" />
                  <Text style={styles.optionText}>{t('Search Messages')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.optionItem} onPress={() => { setShowOptions(false); setShowProfile(true); }}>
                  <Ionicons name="person-circle-outline" size={18} color="#526071" />
                  <Text style={styles.optionText}>{t('View Profile')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.optionItem} onPress={() => { processPendingMessages(); fetchMessagesFromAPI(); setShowOptions(false); }}>
                  <Ionicons name="refresh" size={18} color="#526071" />
                  <Text style={styles.optionText}>{t('Refresh Messages')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.optionItem} onPress={() => { setShowOptions(false); deleteWholeChat(); }}>
                  <Ionicons name="trash-outline" size={18} color="#526071" />
                  <Text style={styles.optionText}>{t('Delete Chat')}</Text>
                </TouchableOpacity>
                <Text style={[styles.optionSection, styles.optionSectionGap]}>{t('Safety')}</Text>
                <TouchableOpacity style={styles.optionItem} onPress={openReport}>
                  <Ionicons name="flag-outline" size={18} color="#B45309" />
                  <Text style={[styles.optionText, styles.optionTextWarn]}>{t('Report Consultant')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.optionItem, styles.optionItemLast]} onPress={toggleBlock}>
                  <Ionicons name={isBlocked ? 'lock-open-outline' : 'ban-outline'} size={18} color={isBlocked ? PATIENT.primary : '#dc2626'} />
                  <Text style={[styles.optionText, isBlocked ? styles.optionTextSafe : styles.optionTextDanger]}>
                    {isBlocked ? t('Unblock Consultant') : t('Block Consultant')}
                  </Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>

          {renderChatStatusBanner()}

          {callError && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={20} color="#ba1a1a" />
              <Text style={styles.errorText}>{callError}</Text>
              <TouchableOpacity onPress={() => setCallError(null)}>
                <Ionicons name="close" size={20} color="#ba1a1a" />
              </TouchableOpacity>
            </View>
          )}

          {!timelineReady ? (
            <ChatSkeleton role="user" />
          ) : (
            <FlatList
              ref={flatListRef}
              style={styles.messagesArea}
              data={searchableMessagesForList}
              keyExtractor={(item, index) => item.id?.toString() || index.toString()}
              renderItem={renderMessage}
              contentContainerStyle={styles.messagesList}
              onContentSizeChange={handleMessagesContentSizeChange}
              onScroll={handleMessagesScroll}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
              inverted
              ListHeaderComponent={
                remoteIsTyping ? (
                  <View style={styles.typingContainer}>
                    <View style={styles.typingDots}>
                      <View style={styles.typingDot} />
                      <View style={[styles.typingDot, styles.typingDotDelay1]} />
                      <View style={[styles.typingDot, styles.typingDotDelay2]} />
                    </View>
                    <Text style={styles.typingLabel}>{counselorName} is typing...</Text>
                  </View>
                ) : null
              }
              ListFooterComponent={
                <View style={styles.welcomeCard}>
                  <View style={styles.welcomeAvatar}>
                    <Text style={styles.welcomeInitials}>{getInitials(counselorName)}</Text>
                  </View>
                  <View style={styles.welcomeMsg}>
                    <Text style={styles.welcomeTitle}>Welcome to your session with {counselorName}</Text>
                    <Text style={styles.welcomeDesc}>
                      This is a safe space to share your thoughts and feelings. Everything discussed here is confidential.
                    </Text>
                    <Text style={styles.welcomeTime}>
                      {new Date().toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })} at {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
              }
              ListEmptyComponent={messageSearch.trim() ? (
                <View style={styles.searchEmptyState}>
                  <View style={styles.searchEmptyIcon}>
                    <Ionicons name="search-outline" size={24} color="#111827" />
                  </View>
                  <Text style={styles.searchEmptyTitle}>No messages found</Text>
                  <Text style={styles.searchEmptyText}>Try another keyword in this conversation.</Text>
                </View>
              ) : null}
            />
          )}

          {/* Emoji Picker Modal */}
          <Modal transparent visible={showEmojiPicker} animationType="slide" onRequestClose={() => setShowEmojiPicker(false)}>
            <TouchableOpacity style={styles.emojiOverlay} activeOpacity={1} onPress={() => setShowEmojiPicker(false)}>
              <View style={[styles.emojiPicker, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                <View style={styles.emojiHeader}>
                  <Text style={styles.emojiTitle}>{t('Emojis')}</Text>
                  <TouchableOpacity onPress={() => setShowEmojiPicker(false)}>
                    <Ionicons name="close" size={24} color="#74777c" />
                  </TouchableOpacity>
                </View>
                <View style={styles.emojiGrid}>
                  {["😊", "😂", "❤️", "👍", "🔥", "🎉", "🙏", "💯"].map((emoji, index) => (
                    <TouchableOpacity key={index} style={styles.emojiItem} onPress={() => {
                      setNewMessage(prev => prev + emoji);
                      setShowEmojiPicker(false);
                      messageInputRef.current?.focus();
                    }}>
                      <Text style={styles.emojiText}>{emoji}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </TouchableOpacity>
          </Modal>

          <ConfirmModal
            visible={confirmState.visible}
            title={confirmState.title}
            message={confirmState.message}
            destructive={confirmState.destructive}
            success={confirmState.success}
            onCancel={confirmState.onCancel || (() => setConfirmState(s => ({ ...s, visible: false })))}
            onConfirm={confirmState.onConfirm || (() => setConfirmState(s => ({ ...s, visible: false })))}
            confirmText={confirmState.confirmText}
            cancelText={confirmState.cancelText}
          />

          {/* Input Area */}
          <View style={[
            styles.inputArea,
            {
              // SafeAreaView owns the bottom system inset; on Android the
              // KeyboardSpacer below lifts the composer above the keyboard.
              paddingBottom: 8,
            },
          ]}>
            {isBlocked ? (
              <View style={styles.blockedBar}>
                <Ionicons name="ban-outline" size={20} color="#DC2626" />
                <Text style={styles.blockedBarText}>
                  {t('You blocked')} <Text translate={false} style={styles.blockedBarBold}>{counselorName}</Text>. {t('Unblock to send messages or call.')}
                </Text>
                <TouchableOpacity style={styles.unblockBtn} onPress={toggleBlock} activeOpacity={0.85}>
                  <LinearGradient colors={BRAND_GRADIENT} start={GRADIENT_START} end={GRADIENT_END} style={styles.unblockBtnGradient}>
                    <Text style={styles.unblockBtnText}>{t('Unblock')}</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            ) : (
            <View style={styles.inputAreaInner}>
            {pendingAttachment && (
              <View style={styles.attachmentPreview}>
                <Ionicons name="attach" size={16} color={PATIENT.primary} />
                <Text style={styles.attachmentPreviewText} numberOfLines={1}>
                  {pendingAttachment.name}
                </Text>
                <TouchableOpacity onPress={() => setPendingAttachment(null)}>
                  <Ionicons name="close-circle" size={18} color="#74777c" />
                </TouchableOpacity>
              </View>
            )}
            <View style={styles.inputGroup}>
              <TouchableOpacity style={styles.attachBtn} onPress={handlePickAttachment} disabled={isSending}>
                <Ionicons name="attach" size={22} color={PATIENT.textSecondary} />
              </TouchableOpacity>
              <View style={styles.inputWrapper}>
                <TextInput
                  ref={messageInputRef}
                  style={styles.textInput}
                  value={newMessage}
                  onChangeText={handleInputChange}
                  placeholder={t('Type a message...')}
                  placeholderTextColor="#9CA3AF"
                  multiline
                  blurOnSubmit={false}
                  showSoftInputOnFocus
                  enablesReturnKeyAutomatically
                  onBlur={() => {
                    if (sendFocusGuardRef.current) {
                      requestAnimationFrame(() => messageInputRef.current?.focus());
                    }
                  }}
                />
                <MicButton
                  isListening={isVoiceTyping}
                  onPress={handleVoiceTypingPress}
                  disabled={isSending || !voiceTypingAvailable}
                  color={PATIENT.primary}
                  backgroundColor="#E8F8EE"
                  size={34}
                  iconSize={18}
                  style={styles.inputMicBtn}
                />
              </View>
              <TouchableOpacity
                onPressIn={() => {
                  if ((newMessage.trim() || pendingAttachment) && !isSending) {
                    preserveComposerFocusForSend();
                  } else {
                    messageInputRef.current?.focus();
                  }
                }}
                onPress={handleSendMessage}
                activeOpacity={0.8}
                style={[
                  styles.sendBtn,
                  { backgroundColor: (newMessage.trim() === "" && !pendingAttachment) ? "#A7D3B7" : PATIENT.primary },
                ]}
              >
                <Ionicons name="send" size={19} color="#ffffff" />
              </TouchableOpacity>
            </View>
            </View>
            )}
          </View>
          <KeyboardSpacer insetsBottom={insets.bottom} />
        </View>
      </KeyboardAvoidingView>

      <VideoCallModal
        isOpen={isVideoModalOpen}
        onClose={handleCloseModal}
        callData={selectedCall}
        currentUser={currentUser}
        onEndCall={handleEndCall}
      />

      <VoiceCallModal
        isOpen={isVoiceModalOpen}
        onClose={handleCloseModal}
        callData={selectedCall}
        currentUser={currentUser}
        onEndCall={handleEndCall}
      />

      <ZoomableImageViewer
        visible={!!zoomImageUrl}
        uri={zoomImageUrl}
        onClose={() => setZoomImageUrl(null)}
      />

      {/* Consultant profile (header tap) and the report form. One Modal at a
          time: the profile closes before the photo viewer or report opens. */}
      <ConsultantProfileSheet
        visible={showProfile}
        consultant={currentCounselor}
        online={counselorOnline}
        blocked={isBlocked}
        onClose={() => setShowProfile(false)}
        onViewPhoto={(uri) => {
          setShowProfile(false);
          if (uri) setZoomImageUrl(uri);
        }}
        onReport={openReport}
        onToggleBlock={toggleBlock}
      />
      <ReportConsultantSheet
        visible={showReport}
        consultantName={counselorName}
        alreadyBlocked={isBlocked}
        onClose={() => setShowReport(false)}
        onSubmit={submitReport}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: PATIENT.backgroundTint,
  },
  keyboardAvoid: {
    flex: 1,
  },
  keyboardAvoidContent: {
    flex: 1,
  },
  chatBoxMain: {
    flex: 1,
    width: '100%',
    backgroundColor: PATIENT.backgroundTint,
  },
  // Header Styles - Balanced
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#eef2f6",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  userDetails: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  profilePic: {
    position: "relative",
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#eef2ff",
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  profileAvatar: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  profileAvatarImage: {
    width: "100%",
    height: "100%",
  },
  profileInitials: {
    fontSize: 16,
    fontWeight: "700",
    color: "#ffffff",
    textTransform: "uppercase",
  },
  activeDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#ffffff",
  },
  onlineDot: {
    backgroundColor: PATIENT.online,
  },
  offlineDot: {
    backgroundColor: "#94a3b8",
  },
  profileInfo: {
    flex: 1,
    flexDirection: "column",
    minWidth: 0,
  },
  profileName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0f172a",
    fontFamily: Platform.OS === "ios" ? "Manrope" : "System",
  },
  profileStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDotOnline: {
    backgroundColor: PATIENT.online,
  },
  statusDotOffline: {
    backgroundColor: "#94a3b8",
  },
  statusText: {
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "500",
  },
  statusTextOnline: {
    color: PATIENT.online,
  },
  typingText: {
    fontSize: 12,
    color: PATIENT.primary,
    fontWeight: "600",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  actionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: "center",
    alignItems: "center",
  },
  actionIcon: {
    fontSize: 19,
    lineHeight: 19,
    includeFontPadding: false,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  messageSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#F4F8F5',
    borderWidth: 1,
    borderColor: '#DCEFE2',
  },
  messageSearchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
    color: '#1F2937',
    fontSize: 14,
  },
  messageSearchCount: {
    color: PATIENT.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  messageSearchClose: {
    padding: 2,
  },
  searchEmptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 56,
  },
  searchEmptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F8EE',
    marginBottom: 12,
  },
  searchEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 4,
  },
  searchEmptyText: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  // Options Modal
  optionsOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-start",
    alignItems: "flex-end",
    paddingTop: 80,
    paddingRight: 16,
  },
  optionsMenu: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    minWidth: 200,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  optionItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f2f4f6",
  },
  optionItemLast: {
    borderBottomWidth: 0,
  },
  // "Conversation" / "Safety" group labels in the ⋮ menu.
  optionSection: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: "#94A3B8",
  },
  optionSectionGap: {
    marginTop: 2,
    borderTopWidth: 6,
    borderTopColor: "#F8FAFC",
  },
  optionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#191c1e",
  },
  optionTextDanger: {
    color: "#dc2626",
    fontWeight: "700",
  },
  optionTextWarn: {
    color: "#B45309",
    fontWeight: "700",
  },
  optionTextSafe: {
    color: PATIENT.primary,
    fontWeight: "700",
  },
  // Block / unblock notice in the thread (centred, not a bubble).
  blockNoticeRow: {
    alignItems: "center",
    marginVertical: 8,
  },
  blockNoticeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#FEF2F2",
  },
  unblockNoticeChip: {
    backgroundColor: "#E6F6EC",
  },
  blockNoticeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#B91C1C",
  },
  unblockNoticeText: {
    color: PATIENT.primary,
  },
  // Shown in place of the composer while the consultant is blocked.
  blockedBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  blockedBarText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: "#7F1D1D",
  },
  blockedBarBold: {
    fontWeight: "800",
  },
  unblockBtn: {
    borderRadius: 999,
    overflow: 'hidden',
  },
  unblockBtnGradient: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unblockBtnText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ffffff",
  },
  // Chat Status Banner
  chatStatusBanner: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: "center",
    backgroundColor: "#e8f5e9",
    borderBottomWidth: 1,
    borderBottomColor: "#c8e6c9",
  },
  statusPending: {
    backgroundColor: "#f1f8e9",
    borderBottomColor: "#dcedc8",
  },
  statusEnded: {
    backgroundColor: "#ffebee",
    borderBottomColor: "#ffcdd2",
  },
  chatStatusText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#2e7d32",
  },
  // Error Banner
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffdad6",
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: "#93000a",
    fontSize: 13,
    fontWeight: "500",
  },
  // Loading
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: "#74777c",
  },
  // Messages List
  // A fixed flex viewport makes the composer a bottom-anchored sibling. Without
  // this, FlatList can briefly retain its pre-keyboard measured height and only
  // release space after its content/layout pass, making the input appear late.
  messagesArea: {
    flex: 1,
    width: '100%',
    backgroundColor: "#ffffff",
  },
  messagesList: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 16,
    gap: 10,
    flexGrow: 1,
  },
  daySeparatorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: 12 },
  daySeparatorLine: { width: 0, height: 0 },
  daySeparatorLabel: { fontSize: 11, fontWeight: '600', color: PATIENT.textSecondary, backgroundColor: '#EDEFF3', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  callBubbleRight: { alignSelf: 'flex-end', backgroundColor: '#e8eaff', borderColor: '#c7d2fe' },
  callBubbleLeft: { alignSelf: 'flex-start', backgroundColor: '#f8fafc', borderColor: '#e2e8f0' },
  callBubbleText: { flex: 1, fontSize: 13, color: '#334155' },
  callBubbleMeta: { fontSize: 11, color: '#64748b', marginLeft: 6 },
  welcomeCard: {
    flexDirection: "row",
    backgroundColor: "#eef2ff",
    borderRadius: 24,
    padding: 16,
    marginBottom: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: "#e0e7ff",
  },
  welcomeAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#6366f1",
    justifyContent: "center",
    alignItems: "center",
  },
  welcomeInitials: {
    fontSize: 24,
    fontWeight: "700",
    color: "#ffffff",
    textTransform: "uppercase",
  },
  welcomeMsg: {
    flex: 1,
  },
  welcomeTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#081625",
    marginBottom: 4,
  },
  welcomeDesc: {
    fontSize: 12,
    color: "#44474c",
    marginBottom: 6,
    lineHeight: 16,
  },
  welcomeTime: {
    fontSize: 10,
    color: "#74777c",
  },
  // Message Bubbles - Serenity Design
  messageRow: {
    flexDirection: "row",
    marginBottom: 8,
    width: "100%",
    paddingHorizontal: 0,
  },
  messageRowLeft: {
    justifyContent: "flex-start",
    paddingRight: 0,
  },
  messageRowRight: {
    justifyContent: "flex-end",
    paddingLeft: 0,
  },
  messageAvatarContainer: {
    width: 36,
    height: 36,
    marginRight: 8,
    alignSelf: "flex-end",
  },
  messageAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#d5e4f8",
  },
  messageAvatarPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#d5e4f8",
    justifyContent: "center",
    alignItems: "center",
  },
  messageAvatarInitials: {
    fontSize: 12,
    fontWeight: "700",
    color: "#081625",
  },
  messageAvatarSpacer: {
    width: 32,
    height: 32,
  },
  messageBubble: {
    maxWidth: "80%",
    flexShrink: 1,
  },
  messageRight: {
    alignSelf: "flex-end",
  },
  messageLeft: {
    alignSelf: "flex-start",
  },
  // Call entry bubble
  callBubble: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 215,
    maxWidth: "82%",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e6e8ea",
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  callBubbleOut: {
    backgroundColor: "#ffffff",
    borderColor: "#e6e8ea",
    borderBottomRightRadius: 4,
  },
  callBubbleIn: {
    borderBottomLeftRadius: 4,
  },
  callIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#E6F6EC",
    justifyContent: "center",
    alignItems: "center",
  },
  callIconCircleAlert: {
    backgroundColor: "#E6F6EC",
  },
  // NOTE: must be flexShrink (not flex:1) — callBubble sizes to its content,
  // so flex:1 here collapses the text to zero width.
  callTextWrap: {
    flexShrink: 1,
  },
  callTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0f172a",
  },
  callMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  callMeta: {
    fontSize: 12,
    color: "#64748b",
  },
  callMetaAlert: {
    color: "#ef4444",
    fontWeight: "600",
  },
  callTime: {
    fontSize: 11,
    color: "#94a3b8",
    alignSelf: "flex-start",
    marginLeft: "auto",
    paddingLeft: 8,
  },
  callDeleteBtn: {
    alignSelf: "flex-start",
    padding: 2,
  },
  // Bubble now holds only text/image (time moved below), so it gets real padding.
  messageContent: {
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
  },
  userMessageContent: {
    shadowColor: PATIENT.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 2,
  },
  counselorMessageContent: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#EDF0F4",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  messageDeleting: {
    opacity: 0.5,
  },
  // Time + ticks row BELOW the bubble
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  metaRowRight: {
    alignSelf: "flex-end",
  },
  metaTime: {
    fontSize: 11,
    color: "#94a3b8",
    fontWeight: "500",
  },
  incomingMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  msgAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    overflow: "hidden",
  },
  msgAvatarImg: {
    width: "100%",
    height: "100%",
  },
  msgAvatarFallback: {
    width: "100%",
    height: "100%",
    backgroundColor: PATIENT.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  msgAvatarText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "700",
  },
  messageText: {
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: Platform.OS === "ios" ? "Manrope" : "System",
    flexShrink: 1,
  },
  userMessageText: {
    color: "#ffffff",
  },
  counselorMessageText: {
    color: "#1F2937",
  },
  attachmentImage: {
    width: 224,
    height: 168,
    borderRadius: 10,
    marginTop: 10,
    overflow: 'hidden',
  },
  attachmentBubble: {
    marginTop: 8,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  userAttachmentBubble: {
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  counselorAttachmentBubble: {
    backgroundColor: "#f1f5f9",
  },
  attachmentBubbleText: {
    fontSize: 12,
    fontWeight: "600",
  },
  userAttachmentBubbleText: {
    color: "#ffffff",
  },
  counselorAttachmentBubbleText: {
    color: "#526071",
  },
  messageFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginLeft: 8,
    paddingBottom: 1,
  },
  messageTime: {
    fontSize: 11,
    color: "#94a3b8",
    fontWeight: "500",
  },
  messageTimeMine: {
    color: "#cbd5e1",
  },
  messageStatusSending: {
    fontSize: 10,
    color: "#f59e0b",
  },
  messageStatusIconWrap: {
    width: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  messageStatusSent: {
    fontSize: 10,
    color: "#94a3b8",
  },
  messageStatusRead: {
    fontSize: 10,
    color: "#34B7F1",
  },
  messageStatusError: {
    fontSize: 10,
    color: "#f44336",
  },
  deleteIconBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
    marginLeft: 4,
  },
  // Typing Indicator
  typingContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    marginBottom: 10,
    paddingHorizontal: 8,
    paddingVertical: 10,
    backgroundColor: "#ffffff",
    alignSelf: "flex-start",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#eef2f6",
  },
  typingDots: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  typingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#6366f1",
    opacity: 0.6,
  },
  typingDotDelay1: {
    opacity: 0.4,
  },
  typingDotDelay2: {
    opacity: 0.2,
  },
  typingLabel: {
    fontSize: 12,
    color: "#526071",
    fontStyle: "italic",
  },
  // Input Area
  inputArea: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    backgroundColor: "#ffffff",
  },
  inputAreaInner: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  inputGroupDisabled: {
    opacity: 0.8,
    backgroundColor: "#f8f9fa",
  },
  attachmentPreview: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eef2ff",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: "#e0e7ff",
  },
  attachmentPreviewText: {
    flex: 1,
    color: "#081625",
    fontSize: 12,
    fontWeight: "500",
  },
  inputGroup: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    backgroundColor: "#EEF1FA",
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "#E4E8F4",
  },
  attachBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: "center",
    alignItems: "center",
  },
  inputWrapper: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    position: "relative",
    minHeight: 40,
  },
  textInput: {
    flex: 1,
    paddingTop: 8,
    paddingBottom: 8,
    paddingRight: 42,
    paddingLeft: 6,
    fontSize: 15,
    lineHeight: 20,
    color: "#081625",
    maxHeight: 120,
    minHeight: 40,
    textAlignVertical: "top",
  },
  inputMicBtn: {
    position: "absolute",
    right: 2,
    bottom: 3,
  },
  emojiBtn: {
    position: "absolute",
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "flex-end",
    shadowColor: PATIENT.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  sendBtnDisabled: {
    opacity: 0.7,
  },
  // Emoji Picker Modal
  emojiOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  emojiPicker: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: Platform.OS === "ios" ? 34 : 20,
    maxHeight: 220, },
  emojiHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f2f4f6",
  },
  emojiTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#081625",
  },
  emojiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    justifyContent: "space-around",
  },
  emojiItem: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#f2f4f6",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  emojiText: {
    fontSize: 24,
  },
  // Confirm Modal Styles
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  confirmBox: {
    width: '88%',
    maxWidth: 420,
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 12,
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#081625',
    marginBottom: 7,
  },
  confirmMessage: {
    fontSize: 13.5,
    color: '#526071',
    marginBottom: 22,
    lineHeight: 20,
  },
  confirmButtonsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  confirmBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBtnCancel: {
    backgroundColor: '#f2f4f6',
  },
  confirmBtnConfirm: {
    backgroundColor: '#6366f1',
  },
  confirmBtnGradient: {
    padding: 0,
    overflow: 'hidden',
  },
  confirmGradientFill: {
    flex: 1,
    width: '100%',
    paddingHorizontal: 14,
    minHeight: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#081625',
  },
  confirmDestructive: {
    backgroundColor: '#ba1a1a',
  },
  // Incoming Call Modal Styles
  incomingModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    justifyContent: "center",
    alignItems: "center",
  },
  incomingModal: {
    backgroundColor: "#ffffff",
    borderRadius: 28,
    overflow: "hidden",
  },
  videoCallModal: {
    borderTopWidth: 4,
    borderTopColor: "#6366f1",
  },
  voiceCallModal: {
    borderTopWidth: 4,
    borderTopColor: "#10b981",
  },
  incomingModalContent: {
    padding: 24,
  },
  incomingCallerInfo: {
    alignItems: "center",
    marginBottom: 24,
  },
  incomingCallerAvatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#d5e4f8",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
    overflow: "hidden",
  },
  incomingAvatarImage: {
    width: "100%",
    height: "100%",
  },
  incomingAvatarPlaceholder: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  incomingAvatarText: {
    fontSize: 48,
  },
  incomingCallerName: {
    fontSize: 22,
    fontWeight: "700",
    color: "#081625",
    marginBottom: 4,
  },
  incomingCallType: {
    fontSize: 14,
    color: "#526071",
    marginBottom: 4,
  },
  incomingCallTime: {
    fontSize: 12,
    color: "#8492a5",
    marginBottom: 8,
  },
  incomingCallMessage: {
    fontSize: 13,
    color: "#74777c",
    fontStyle: "italic",
  },
  incomingCallControls: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 14,
  },
  incomingCallBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 40,
    alignItems: "center",
  },
  acceptCallBtn: {
    backgroundColor: "#10b981",
  },
  rejectCallBtn: {
    backgroundColor: "#ba1a1a",
  },
  incomingCallBtnText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "600",
  },
  actionMenuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionMenuBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingVertical: 8,
    minWidth: 240,
    maxWidth: 280,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  actionMenuTitle: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 13,
    color: '#8892a5',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  actionMenuDivider: {
    height: 1,
    backgroundColor: '#f0f3f8',
    marginVertical: 4,
  },
  actionMenuItem: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 12,
  },
  actionMenuItemText: {
    fontSize: 15,
    fontWeight: '500',
  },
});

export default ChatBox;
