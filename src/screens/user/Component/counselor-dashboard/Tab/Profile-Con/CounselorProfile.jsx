import { useMemo as useResponsiveStylesMemo } from 'react';
import { useWindowDimensions as useResponsiveWindowDimensions } from 'react-native';
// CounselorProfile.jsx - Modern Full Width Design
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  View,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
    Animated,
} from 'react-native';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import useKeyboardAwareScroll from '../../../../../../hooks/useKeyboardAwareScroll';
import usePullToRefresh from '../../../../../../hooks/usePullToRefresh';
import TranslatedMessageBubble from '../../../../../../components/TranslatedMessageBubble';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { launchImageLibrary } from 'react-native-image-picker';
import { pick } from '@react-native-documents/picker';
import DateOfBirthPicker from '../../../../../../components/common/DateOfBirthPicker';
import Icon from 'react-native-vector-icons/MaterialIcons';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import safeVibrate from '../../../../../../utils/safeVibrate';
import { API_BASE_URL } from '../../../../../../axiosConfig';
import { getCounselorRating } from '../../../../../../services/ratingService';
import useLiveCounselorRating from '../../../../../../hooks/useLiveCounselorRating';
import { isPsychiatristSpecialization } from '../../../../../../components/common/PsychiatristDirectory';
import CountryPhoneInput from '../../../../../../components/common/CountryPhoneInput';
import CountryStateSelect from '../../../../../../components/common/CountryStateSelect';
import OptionSelect, { OptionSelectSheet } from '../../../../../../components/common/OptionSelect';
import { CONSULTANT_QUALIFICATIONS, CONSULTANT_SPECIALIZATIONS } from '../../../../../../constants/professionalOptions';
import { useToast } from '../../../../../../components/common/ToastProvider';
import { DOCTOR } from '../../../../../../theme/palette';
import toImageUri from '../../../../../../utils/imageUri';
import {
  isValidMobileNumber,
  phoneNumberError,
  formatPhoneNumber,
  normalizeLocalPhoneNumber,
  splitInternationalPhoneNumber,
} from '../../../../../../utils/countryCodes';
import {
  calculateAgeFromDateOfBirth,
  formatDateOfBirthDisplay,
  getDatePickerValue,
  toDateOnlyString,
} from '../../../../../../utils/dateOfBirth';
import displayLocale from '../../../../../../utils/displayLocale';
import SignaturePad from '../../../../../../components/SignaturePad';

// Certificate date limits for the calendars: the expiry is after the issue
// date and not in the past; the issue date is up to today and before the expiry.
const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};
const earliestExpiryDate = (issueDate) => {
  const today = startOfToday();
  if (!issueDate) return today;
  const issue = getDatePickerValue(issueDate);
  const dayAfter = new Date(issue.getFullYear(), issue.getMonth(), issue.getDate() + 1);
  return dayAfter > today ? dayAfter : today;
};
const latestIssueDate = (expiryDate) => {
  const today = startOfToday();
  if (!expiryDate) return today;
  const expiry = getDatePickerValue(expiryDate);
  const dayBefore = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate() - 1);
  return dayBefore < today ? dayBefore : today;
};
import { saveMySignature } from '../../../../../../utils/consultantSignature';



// Document upload specifications (same as web)
const MAX_CERTIFICATION_DOCUMENTS = 5;
const VERIFICATION_DOCUMENT_OPTIONS = [
  'Medical / Professional Registration Certificate',
  'Degree or Qualification Certificate',
  'Internship / Training Completion Certificate',
  'Government ID Proof',
  'Clinic / Hospital Affiliation Proof'
];
const DATE_PICKER_FIELDS = {
  issueDate: 'issueDate',
  expiryDate: 'expiryDate',
};

const createBlankEmailChange = () => ({
  sending: false,
  sent: false,
  verifying: false,
  verified: false,
  sentValue: null,
  verifiedValue: null,
  otp: '',
  error: '',
});

const normalizeGender = (value) => {
  if (!value) return '';
  const v = String(value).trim().toLowerCase();
  if (v === 'm' || v === 'male') return 'male';
  if (v === 'f' || v === 'female') return 'female';
  if (v === 'o' || v === 'other') return 'other';
  return v;
};

const SESSION_VALIDATION_PATH = `${API_BASE_URL}/api/auth/me`;

const parseStoredJson = async (key) => {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const readCounsellorId = (profile, allowDocumentId = true) =>
  String(
    profile?.counsellorId ||
      profile?.counselorId ||
      profile?.counsellorProfileId ||
      profile?.counselorProfileId ||
      (allowDocumentId ? profile?._id || profile?.id : '') ||
      '',
  ).trim();

const getStoredCounsellorId = async () => {
  const directId =
    (await AsyncStorage.getItem('counsellorId')) ||
    (await AsyncStorage.getItem('counselorId'));

  if (directId) return directId;

  const storedProfile =
    (await parseStoredJson('counselor')) ||
    (await parseStoredJson('counsellor'));
  const storedProfileId = readCounsellorId(storedProfile);
  if (storedProfileId) {
    await Promise.all([
      AsyncStorage.setItem('counsellorId', storedProfileId),
      AsyncStorage.setItem('counselorId', storedProfileId),
    ]);
    return storedProfileId;
  }

  const storedUserProfile =
    (await parseStoredJson('userData')) ||
    (await parseStoredJson('user'));
  const storedUserCounsellorId = readCounsellorId(storedUserProfile, false);
  if (storedUserCounsellorId) {
    await Promise.all([
      AsyncStorage.setItem('counsellorId', storedUserCounsellorId),
      AsyncStorage.setItem('counselorId', storedUserCounsellorId),
    ]);
    return storedUserCounsellorId;
  }

  return '';
};

const extractCounselorProfile = (raw = {}) => {
  const candidates = [
    raw?.counsellor,
    raw?.counselor,
    raw?.profile,
    raw?.data?.counsellor,
    raw?.data?.counselor,
    raw?.data?.profile,
    raw?.data?.user?.counsellor,
    raw?.data?.user?.counselor,
    raw?.user?.counsellor,
    raw?.user?.counselor,
    raw?.user,
    raw?.data,
    raw,
  ];

  return (
    candidates.find(candidate => {
      if (!candidate || typeof candidate !== 'object') return false;
      return Boolean(
        candidate.counsellorId ||
          candidate.counselorId ||
          candidate.counsellorProfileId ||
          candidate.counselorProfileId ||
          candidate.specialization ||
          candidate.consultationMode ||
          candidate.qualification ||
          candidate.uniqueCode ||
          candidate.experience ||
          candidate.aboutMe ||
          candidate.role === 'counsellor' ||
          candidate.role === 'counselor',
      );
    }) || null
  );
};

const extractCounselorList = (raw = {}) => {
  const candidates = [
    raw?.counsellors,
    raw?.counselors,
    raw?.data?.counsellors,
    raw?.data?.counselors,
    raw?.data,
    raw,
  ];

  return candidates.find(Array.isArray) || [];
};

const normalizeArrayField = (value) => {
  if (Array.isArray(value)) {
    return value.map(item => String(item || '').trim()).filter(Boolean);
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return normalizeArrayField(parsed);
    } catch {
      return value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
    }
  }

  return [];
};

const resolveAssetUrl = (asset) => {
  const imageUri = toImageUri(asset);
  const candidate =
    imageUri ||
    (typeof asset === 'string'
      ? asset
      : asset?.secure_url || asset?.url || asset?.uri || asset?.path || '');

  if (!candidate) return '';
  if (/^(https?:|file:|content:|data:)/i.test(candidate)) return candidate;

  const baseUrl = API_BASE_URL.endsWith('/')
    ? API_BASE_URL.slice(0, -1)
    : API_BASE_URL;
  const assetPath = candidate.startsWith('/') ? candidate : `/${candidate}`;
  return `${baseUrl}${assetPath}`;
};

const getAuthResponseCounsellorId = (raw = {}) =>
  readCounsellorId(raw?.counsellor || raw?.counselor || raw?.user || raw?.data || raw);

const CounselorProfile = ({ startEditing = false, onProfileSaved }) => {
  const { styles } = useResponsiveScreenStyles();
  const navigation = useNavigation();
  const {
    scrollRef: kbScrollRef,
    frameInset: kbInset,
    scrollFocusedInputIntoView: kbFocus,
    handleKeyboardAwareScroll: kbOnScroll,
    handleKeyboardAwareScrollLayout: kbOnLayout,
  } = useKeyboardAwareScroll({ frameIsScroll: true });
  const { t: tLanguage } = useTranslation();
  const { t } = useLanguageRender();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [activeTab, setActiveTab] = useState('professional');

  const [counselor, setCounselor] = useState({
    _id: '',
    uniqueCode: '',
    fullName: '',
    specialization: [],
    experience: 0,
    education: '',
    email: '',
    phoneNumber: '',
    phoneCountryCode: '+91',
    location: '',
    languages: [],
    profilePhoto: null,
    profilePhotoUrl: '',
    prescriptionSignature: null,
    prescriptionSignatureUrl: '',
    prescriptionSeal: null,
    prescriptionSealUrl: '',
    certifications: [],
    aboutMe: '',
    rating: 0,
    totalSessions: 0,
    activeClients: 0,
    qualification: '',
    consultationMode: [],
    isActive: false,
    profileCompleted: false,
    age: null,
    gender: '',
    dateOfBirth: null,
    address: {
      line1: '',
      line2: '',
      city: '',
      state: '',
      pincode: '',
      country: 'India'
    },
    emergencyContact: {
      name: '',
      relation: '',
      phone: ''
    },
    medicalInfo: {
      height: '',
      weight: '',
      allergies: [],
      chronicConditions: [],
      currentMedications: []
    }
  });

  // A new rating from a user shows up here without reopening the profile.
  useLiveCounselorRating(counselor._id, ({ rating, totalRatings }) => {
    setCounselor((prev) => (prev.rating === rating && prev.totalRatings === totalRatings
      ? prev
      : { ...prev, rating, totalRatings }));
  });

  const [isEditing, setIsEditing] = useState(startEditing);
  const [editedData, setEditedData] = useState(counselor);
  const [clientsCount, setClientsCount] = useState(0);
  // null until the call history has loaded — shown as '–' instead of a
  // misleading 0 that later jumps to the real number.
  const [sessionsCount, setSessionsCount] = useState(null);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [newLanguage, setNewLanguage] = useState('');
  const [newSpecialization, setNewSpecialization] = useState('');
  const [specializationPickerOpen, setSpecializationPickerOpen] = useState(false);
  const [newConsultationMode, setNewConsultationMode] = useState('');
  const [showDateOfBirthPicker, setShowDateOfBirthPicker] = useState(false);
  const [newCertification, setNewCertification] = useState({
    name: '',
    issueDate: '',
    expiryDate: '',
    issuedBy: '',
    document: null,
    documentName: ''
  });

  const [emailChange, setEmailChange] = useState(createBlankEmailChange);
  const [showRemainingAfterSave, setShowRemainingAfterSave] = useState(false);
  const [certDatePickerField, setCertDatePickerField] = useState(null);

  useEffect(() => {
    fetchCounselorProfile();
    fetchStatsData();
  }, []);

  useEffect(() => {
    if (startEditing) setIsEditing(true);
  }, [startEditing]);

  const normalizedEditedEmail = String(editedData?.email || '').trim().toLowerCase();
  const normalizedCurrentEmail = String(counselor?.email || '').trim().toLowerCase();
  const isEmailDirty = () => normalizedEditedEmail !== normalizedCurrentEmail;
  const emailReady =
    !isEmailDirty() ||
    (emailChange.verified && emailChange.verifiedValue === normalizedEditedEmail);

  const showErrorPopup = (message, title = 'Error') => {
    setError(message);
    Alert.alert(title, message);
  };

  useEffect(() => {
    if (!isEditing) {
      setEmailChange(createBlankEmailChange());
      return;
    }

    if (
      (emailChange.sent && emailChange.sentValue !== normalizedEditedEmail) ||
      (emailChange.verified && emailChange.verifiedValue !== normalizedEditedEmail)
    ) {
      setEmailChange(createBlankEmailChange());
    }
  }, [
    emailChange.sent,
    emailChange.sentValue,
    emailChange.verified,
    emailChange.verifiedValue,
    isEditing,
    normalizedEditedEmail,
  ]);

  const fetchStatsData = async () => {
    try {
      const counsellorId = await AsyncStorage.getItem('counsellorId');
      const token = await AsyncStorage.getItem('accessToken') || await AsyncStorage.getItem('token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      // Clients = accepted chats
      const chatsRes = await axios.get(`${API_BASE_URL}/api/chat/chats`, { headers });
      const chats = chatsRes.data?.chats || [];
      const accepted = chats.filter(c => String(c.status || '').toLowerCase() === 'accepted').length;
      setClientsCount(accepted);

      // Sessions = completed video calls
      try {
        const callsRes = await axios.get(`${API_BASE_URL}/api/video/calls/history/${counsellorId}`, { headers });
        const calls = callsRes.data?.calls || callsRes.data?.history || [];
        // The history is paginated ({ history, total, page, totalPages }), so
        // the page length undercounts — prefer the server's total.
        const total = Number(callsRes.data?.total);
        setSessionsCount(Number.isFinite(total) ? total : Array.isArray(calls) ? calls.length : 0);
      } catch {
        setSessionsCount(0); // endpoint may not exist
      }
    } catch (e) {
      // non-critical
      setSessionsCount((current) => current ?? 0);
    }
  };

  const getProfileChecklist = (data) => {
    const hasText = (value) => String(value || '').trim().length > 0;
    const hasArrayItems = (value) => Array.isArray(value) && value.length > 0;
    const address = data?.address || {};
    return [
      { label: 'Profile photo', done: hasText(data?.profilePhotoUrl) || !!data?.profilePhoto },
      { label: 'Full name', done: hasText(data?.fullName) },
      { label: 'Email address', done: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data?.email || '').trim()) },
      { label: 'Phone number', done: isValidMobileNumber(data?.phoneNumber, data?.phoneCountryCode) },
      { label: 'Date of birth', done: hasText(data?.dateOfBirth) && calculateAgeFromDateOfBirth(data?.dateOfBirth) !== null },
      { label: 'Gender', done: hasText(data?.gender) },
      { label: 'Specialization', done: hasArrayItems(data?.specialization) },
      { label: 'Experience', done: Number(data?.experience) > 0 },
      { label: 'Education / qualification', done: hasText(data?.qualification) || hasText(data?.education) },
      { label: 'About me', done: hasText(data?.aboutMe) },
      { label: 'Languages', done: hasArrayItems(data?.languages) },
      { label: 'Consultation mode', done: hasArrayItems(data?.consultationMode) },
      { label: 'Address line', done: hasText(address.line1) },
      { label: 'City', done: hasText(address.city) },
      { label: 'State', done: hasText(address.state) },
      { label: 'Pincode', done: hasText(address.pincode) },
      { label: 'Country', done: hasText(address.country) },
      // Documents live under Licenses & certificates only (no separate
      // verification-document upload any more).
      { label: 'Licenses & certificates', done: hasArrayItems(data?.certifications) },
    ];
  };

  const getMissingProfileItems = (data) =>
    getProfileChecklist(data)
      .filter(item => !item.done)
      .map(item => item.label);

  const calcProfileCompletion = (data) => {
    const fields = getProfileChecklist(data);
    const filled = fields.filter(item => item.done).length;
    return Math.round((filled / fields.length) * 100);
  };

  // Pull down on the profile to reload it. Off while editing, so a refresh
  // cannot replace what is being typed.
  const { refreshControl } = usePullToRefresh(
    () => Promise.all([fetchCounselorProfile(true), fetchStatsData()]),
    { color: DOCTOR.primary, enabled: !isEditing },
  );

  // `silent` (pull-to-refresh) reloads without the full-page loader.
  const fetchCounselorProfile = async (silent) => {
    try {
      if (silent !== true) setLoading(true);
      setError('');
      const token =
        (await AsyncStorage.getItem('accessToken')) ||
        (await AsyncStorage.getItem('token'));
      let counsellorId = await getStoredCounsellorId();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      let response = null;
      let userData = null;
      let lastError = null;

      const fetchProfileFromPath = async (path) => {
        const res = await axios.get(path, {
          headers,
          timeout: 15000,
        });
        if (res.data?.success === false) {
          throw new Error(res.data?.message || 'Failed to load profile data');
        }
        return { res, profile: extractCounselorProfile(res.data) };
      };

      const attempts = [
        ...(counsellorId
          ? [`${API_BASE_URL}/api/auth/counsellors/${encodeURIComponent(counsellorId)}`]
          : []),
        `${API_BASE_URL}/api/counsellor/profile`,
        SESSION_VALIDATION_PATH,
      ];

      for (const path of attempts) {
        try {
          const result = await fetchProfileFromPath(path);
          if (result.profile) {
            response = result.res;
            userData = result.profile;
            break;
          }
        } catch (requestError) {
          lastError = requestError;
          if (
            path.includes('/api/auth/counsellors/') &&
            requestError?.response?.status === 404
          ) {
            await Promise.all([
              AsyncStorage.removeItem('counsellorId'),
              AsyncStorage.removeItem('counselorId'),
            ]);
            counsellorId = '';
          }
        }
      }

      if (!userData) {
        const storedEmail =
          (await AsyncStorage.getItem('userEmail')) ||
          (await parseStoredJson('counselor'))?.email ||
          (await parseStoredJson('counsellor'))?.email ||
          (await parseStoredJson('userData'))?.email ||
          (await parseStoredJson('user'))?.email ||
          '';

        if (storedEmail) {
          try {
            const directoryResponse = await axios.get(
              `${API_BASE_URL}/api/auth/counsellors`,
              { timeout: 15000 },
            );
            const match = extractCounselorList(directoryResponse.data).find(
              item =>
                String(item?.email || '').toLowerCase() ===
                String(storedEmail).toLowerCase(),
            );
            if (match) {
              response = directoryResponse;
              userData = match;
            }
          } catch (directoryError) {
            lastError = directoryError;
          }
        }
      }

      if (!userData) {
        const storedProfile =
          (await parseStoredJson('counselor')) ||
          (await parseStoredJson('counsellor')) ||
          extractCounselorProfile(await parseStoredJson('userData')) ||
          extractCounselorProfile(await parseStoredJson('user'));
        if (storedProfile) {
          userData = storedProfile;
        }
      }

      if (userData) {
        const resolvedId =
          readCounsellorId(userData) ||
          getAuthResponseCounsellorId(response?.data) ||
          counsellorId;

        // Real aggregate rating. The profile payload itself does not include it,
        // so this used to render a dummy 0.0; pull the actual average + count.
        let ratingInfo = { averageRating: 0, totalRatings: 0 };
        try {
          if (resolvedId) ratingInfo = await getCounselorRating(resolvedId);
        } catch (e) {
          // non-critical - keep zeros (rating stays hidden)
        }

        const profilePhotoUrl = resolveAssetUrl(
          userData.profilePhoto ||
            userData.profilePhotoUrl ||
            userData.avatar ||
            userData.image,
        );
        const prescriptionSignatureUrl = resolveAssetUrl(
          userData.prescriptionSignatureUrl ||
            userData.prescriptionSignature ||
            userData.signature ||
            userData.signatureImage ||
            userData.doctorSignature,
        );
        const prescriptionSealUrl = resolveAssetUrl(
          userData.prescriptionSeal ||
            userData.seal ||
            userData.stamp ||
            userData.clinicSeal,
        );

        const phone = splitInternationalPhoneNumber(
          userData.phoneNumber || userData.phoneNum || userData.phone || '',
          userData.phoneCountryCode || '+91',
        );
        const dateOfBirth = userData.dateOfBirth
          ? String(userData.dateOfBirth).split('T')[0]
          : '';
        const ageFromDateOfBirth = calculateAgeFromDateOfBirth(dateOfBirth);

        const formattedData = {
          _id: resolvedId || userData._id || userData.id || '',
          uniqueCode: userData.uniqueCode || `CNS-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
          fullName: userData.fullName || userData.name || '',
          specialization: normalizeArrayField(userData.specialization),
          experience: userData.experience || 0,
          education: userData.education || '',
          email: userData.email || '',
          phoneNumber: phone.phoneNumber,
          phoneCountryCode: phone.countryCode,
          location: userData.location || '',
          languages: normalizeArrayField(userData.languages),
          profilePhoto: null,
          profilePhotoUrl: profilePhotoUrl,
          prescriptionSignature: null,
          prescriptionSignatureUrl,
          prescriptionSeal: null,
          prescriptionSealUrl,
          certifications: Array.isArray(userData.certifications) ? userData.certifications : [],
          aboutMe: userData.aboutMe || userData.bio || '',
          rating: Number(ratingInfo?.averageRating) || 0,
          totalRatings: Number(ratingInfo?.totalRatings) || 0,
          totalSessions: userData.totalSessions || 0,
          activeClients: userData.activeClients || 0,
          qualification: userData.qualification || '',
          consultationMode: normalizeArrayField(userData.consultationMode),
          isActive:
            userData.isActive === true ||
            userData.isOnline === true ||
            userData.online === true ||
            String(userData.status || '').toLowerCase() === 'online',
          profileCompleted: userData.profileCompleted || false,
          age: ageFromDateOfBirth ?? userData.age ?? null,
          gender: normalizeGender(userData.gender),
          dateOfBirth,
          address: userData.address || {
            line1: '', line2: '', city: '', state: '', pincode: '', country: 'India'
          },
          emergencyContact: userData.emergencyContact || { name: '', relation: '', phone: '' },
          medicalInfo: userData.medicalInfo || {
            height: '', weight: '', allergies: [], chronicConditions: [], currentMedications: []
          }
        };

        setCounselor(formattedData);
        setEditedData(formattedData);
        await Promise.all([
          AsyncStorage.setItem('counselor', JSON.stringify(userData)),
          resolvedId
            ? AsyncStorage.setItem('counsellorId', String(resolvedId))
            : Promise.resolve(),
          resolvedId
            ? AsyncStorage.setItem('counselorId', String(resolvedId))
            : Promise.resolve(),
        ]);
        const pct = calcProfileCompletion(formattedData);
        Animated.timing(progressAnim, {
          toValue: pct / 100,
          duration: 900,
          useNativeDriver: false,
        }).start();
      } else {
        setError(
          lastError?.response?.data?.message ||
            lastError?.response?.data?.error ||
            lastError?.message ||
            'Failed to load profile data',
        );
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          'Failed to load profile data. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const uploadProfilePhoto = async (photoUri, photoType, photoName) => {
    try {
      const counsellorId =
        (await AsyncStorage.getItem('counsellorId')) ||
        (await AsyncStorage.getItem('counselorId')) ||
        counselor?._id;
      const accessToken =
        (await AsyncStorage.getItem('accessToken')) ||
        (await AsyncStorage.getItem('token'));

      if (!counsellorId || !accessToken) {
        throw new Error('Your session is incomplete. Please sign in again.');
      }

      console.log('Starting photo upload:', {
        photoUri,
        photoType,
        photoName,
        counsellorId,
      });

      // Create FormData with proper React Native file structure
      const photoFormData = new FormData();

      // Append photo with proper React Native format
      photoFormData.append('profilePhoto', {
        uri: photoUri,
        type: photoType || 'image/jpeg',
        name: photoName || 'profile_photo.jpg',
      });

      // Use fetch API for better React Native compatibility
      const response = await fetch(
        `${API_BASE_URL}/api/auth/update/${counsellorId}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            // Let FormData set Content-Type automatically
          },
          body: photoFormData,
        }
      );

      console.log('Photo upload response status:', response.status);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('Photo upload error response:', errorData);
        throw new Error(errorData.message || `Photo upload failed with status ${response.status}`);
      }

      const result = await response.json();
      console.log('Photo upload success:', result);
      return result;
    } catch (error) {
      console.error('Photo upload error:', error);
      throw error;
    }
  };

  const updateCounselorProfile = async (formData) => {
    const counsellorId =
      (await AsyncStorage.getItem('counsellorId')) ||
      (await AsyncStorage.getItem('counselorId')) ||
      counselor?._id;
    const accessToken =
      (await AsyncStorage.getItem('accessToken')) ||
      (await AsyncStorage.getItem('token'));

    if (!counsellorId || !accessToken) {
      throw new Error('Your session is incomplete. Please sign in again.');
    }

    try {
      // React Native Axios can surface a generic "Network Error" for PATCH
      // multipart bodies before the request reaches the server. Native fetch
      // handles FormData consistently; do not set Content-Type manually because
      // it must add the multipart boundary itself.
      const result = await fetch(`${API_BASE_URL}/api/auth/update/${counsellorId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      });
      const data = await result.json().catch(() => ({}));

      if (!result.ok) {
        const requestError = new Error(data.message || `Profile update failed (${result.status})`);
        requestError.response = { status: result.status, data };
        throw requestError;
      }

      return { data };
    } catch (error) {
      console.error('Update profile error:', error);
      throw error;
    }
  };

  const getAuthHeaders = async () => {
    const accessToken =
      (await AsyncStorage.getItem('accessToken')) ||
      (await AsyncStorage.getItem('token'));
    return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  };

  const sendEmailChangeOtp = async () => {
    const newValue = normalizedEditedEmail;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newValue)) {
      const msg = 'Please enter a valid email address';
      setEmailChange(prev => ({ ...prev, error: msg }));
      setError(msg);
      return;
    }

    setEmailChange(prev => ({ ...prev, sending: true, error: '' }));
    setError('');
    setSuccessMessage('');
    
    try {
      const headers = await getAuthHeaders();
      const response = await axios.post(
        `${API_BASE_URL}/api/auth/profile-change/send-otp`,
        { field: 'email', newValue },
        { headers, timeout: 15000 },
      );

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Failed to send verification OTP');
      }

      setEmailChange({
        sending: false,
        sent: true,
        verifying: false,
        verified: false,
        sentValue: newValue,
        verifiedValue: null,
        otp: '',
        error: '',
      });
      setSuccessMessage(response.data?.message || `OTP sent to ${newValue}`);
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to send verification OTP';
      setEmailChange(prev => ({ ...prev, sending: false, error: msg }));
      setError(msg);
      Alert.alert('Verification Error', msg);
    }
  };

  const verifyEmailChangeOtp = async () => {
    const newValue = normalizedEditedEmail;
    const otp = String(emailChange.otp || '').trim();
    if (otp.length < 4) {
      const msg = 'Please enter the OTP first';
      setEmailChange(prev => ({ ...prev, error: msg }));
      return;
    }

    setEmailChange(prev => ({ ...prev, verifying: true, error: '' }));
    setError('');

    try {
      const headers = await getAuthHeaders();
      const response = await axios.post(
        `${API_BASE_URL}/api/auth/profile-change/verify-otp`,
        { field: 'email', newValue, otp },
        { headers },
      );

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Email verification failed');
      }

      setEmailChange({
        sending: false,
        sent: false,
        verifying: false,
        verified: true,
        sentValue: null,
        verifiedValue: newValue,
        otp: '',
        error: '',
      });
      setSuccessMessage('Email verified. Tap Save to update your profile.');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Email verification failed';
      setEmailChange(prev => ({ ...prev, verifying: false, error: msg }));
      setError(msg);
      Alert.alert('Verification Error', msg);
    }
  };

  const handleInputChange = (field, value) => {
    if (field === 'dateOfBirth') {
      const dateOfBirth = toDateOnlyString(value);
      const calculatedAge = calculateAgeFromDateOfBirth(dateOfBirth);
      setEditedData(prev => ({
        ...prev,
        dateOfBirth,
        age: calculatedAge !== null ? calculatedAge : '',
      }));
      return;
    }

    setEditedData(prev => ({ ...prev, [field]: value }));
  };

  const handleDateOfBirthChange = (_event, selectedDate) => {
    if (Platform.OS === 'android') {
      setShowDateOfBirthPicker(false);
    }
    if (!selectedDate) return;
    handleInputChange('dateOfBirth', selectedDate);
  };

  const handleCertificationDateChange = (_event, selectedDate) => {
    if (Platform.OS === 'android') {
      setCertDatePickerField(null);
    }
    if (!selectedDate || !certDatePickerField) return;
    const field = certDatePickerField;
    setNewCertification(prev => ({
      ...prev,
      [field]: toDateOnlyString(selectedDate),
    }));
  };

  const handleTabPress = (tabKey) => {
    if (activeTab === tabKey) return;
    safeVibrate(80);
    setActiveTab(tabKey);
  };

  const handleNestedInputChange = (parentField, field, value) => {
    setEditedData(prev => ({
      ...prev,
      [parentField]: { ...prev[parentField], [field]: value }
    }));
  };

  const handleProfilePhotoUpload = async () => {
    const options = {
      mediaType: 'photo',
      includeBase64: false,
      quality: 0.7,
      storageOptions: { skipBackup: true, path: 'images' }
    };

    launchImageLibrary(options, (response) => {
      if (response.didCancel) {
        return;
      }

      if (response.errorCode) {
        Alert.alert('Error', 'Failed to pick image. Please try again.');
        return;
      }

      if (response.assets && response.assets[0]) {
        const asset = response.assets[0];

        // Validate file size (max 10MB)
        if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) {
          Alert.alert('File Too Large', 'Profile photo must be less than 10MB');
          return;
        }

        // Validate file type
        const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
        if (!allowedTypes.includes(asset.type)) {
          Alert.alert('Invalid Format', 'Only JPG, PNG, GIF, and WEBP images are allowed');
          return;
        }

        // Set the photo
        setEditedData(prev => ({
          ...prev,
          profilePhoto: {
            uri: asset.uri,
            type: asset.type || 'image/jpeg',
            name: asset.fileName || 'profile_photo.jpg'
          },
          profilePhotoUrl: asset.uri
        }));

        Alert.alert('Success', 'Photo selected. It will be uploaded when you save.');
      }
    });
  };

  // The prescription signature is saved to the profile straight away (drawn
  // or uploaded, in or out of edit mode): every prescription the consultant
  // approves is then signed with it automatically.
  const [signaturePadVisible, setSignaturePadVisible] = useState(false);
  const [savingSignature, setSavingSignature] = useState(false);
  const saveSignature = async (file) => {
    setSignaturePadVisible(false);
    setSavingSignature(true);
    try {
      const url = await saveMySignature(file, counselor._id || undefined);
      setCounselor(prev => ({ ...prev, prescriptionSignatureUrl: url }));
      setEditedData(prev => ({ ...prev, prescriptionSignature: null, prescriptionSignatureUrl: url }));
      showToast({
        title: 'Signature saved',
        message: 'It will be added automatically when you approve a prescription.',
        type: 'success',
        accent: DOCTOR.primary,
        bg: '#EFF6FF',
        border: '#BFDBFE',
        icon: 'OK',
        translate: false,
        duration: 2800,
      });
    } catch (error) {
      Alert.alert(
        'Signature',
        error?.response?.data?.message || error?.response?.data?.error || error?.message || 'Could not save the signature.',
      );
    } finally {
      setSavingSignature(false);
    }
  };

  const handlePrescriptionAssetUpload = (kind) => {
    const isSignature = kind === 'signature';
    const options = {
      mediaType: 'photo',
      includeBase64: false,
      quality: 0.9,
      selectionLimit: 1,
      storageOptions: { skipBackup: true, path: 'images' }
    };

    launchImageLibrary(options, (response) => {
      if (response.didCancel) return;

      if (response.errorCode) {
        Alert.alert('Error', 'Failed to pick image. Please try again.');
        return;
      }

      const asset = response.assets?.[0];
      if (!asset?.uri) {
        Alert.alert('Error', 'Unable to read selected image.');
        return;
      }

      if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
        Alert.alert('File Too Large', 'Signature or seal image must be less than 5MB.');
        return;
      }

      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!allowedTypes.includes(asset.type)) {
        Alert.alert('Invalid Format', 'Only JPG, PNG, and WEBP images are allowed.');
        return;
      }

      const file = {
        uri: asset.uri,
        type: asset.type || 'image/png',
        name: asset.fileName || `${isSignature ? 'signature' : 'seal'}.png`,
      };

      if (isSignature) {
        saveSignature(file);
        return;
      }

      setEditedData(prev => ({
        ...prev,
        [isSignature ? 'prescriptionSignature' : 'prescriptionSeal']: file,
        [isSignature ? 'prescriptionSignatureUrl' : 'prescriptionSealUrl']: asset.uri,
      }));
    });
  };

  const handleAddLanguage = () => {
    if (newLanguage.trim() && !editedData.languages.includes(newLanguage.trim())) {
      setEditedData(prev => ({ ...prev, languages: [...prev.languages, newLanguage.trim()] }));
      setNewLanguage('');
    }
  };

  const handleRemoveLanguage = (lang) => {
    setEditedData(prev => ({ ...prev, languages: prev.languages.filter(l => l !== lang) }));
  };

  const handleAddSpecialization = () => {
    if (newSpecialization.trim() && !editedData.specialization.includes(newSpecialization.trim())) {
      setEditedData(prev => ({ ...prev, specialization: [...prev.specialization, newSpecialization.trim()] }));
      setNewSpecialization('');
    }
  };

  const handleRemoveSpecialization = (spec) => {
    setEditedData(prev => ({ ...prev, specialization: prev.specialization.filter(s => s !== spec) }));
  };

  const handleAddConsultationMode = () => {
    const modes = ['online', 'offline', 'both'];
    if (newConsultationMode && modes.includes(newConsultationMode) && !editedData.consultationMode.includes(newConsultationMode)) {
      setEditedData(prev => ({ ...prev, consultationMode: [...prev.consultationMode, newConsultationMode] }));
      setNewConsultationMode('');
    }
  };

  const handleRemoveConsultationMode = (mode) => {
    setEditedData(prev => ({ ...prev, consultationMode: prev.consultationMode.filter(m => m !== mode) }));
  };

  const handleSelectDocumentType = (documentType) => {
    setNewCertification(prev => ({ ...prev, name: documentType }));
  };

  const handleUploadCertificationDocument = async () => {
    try {
      const [selectedDocument] = await pick();
      if (!selectedDocument?.uri) {
        Alert.alert('Error', 'Unable to read selected document.');
        return;
      }

      const fileName = selectedDocument.name || `verification-document-${Date.now()}`;
      setNewCertification(prev => ({
        ...prev,
        document: {
          uri: selectedDocument.uri,
          type: selectedDocument.type || 'application/octet-stream',
          name: fileName
        },
        documentName: fileName
      }));
    } catch (error) {
      if (error?.code === 'OPERATION_CANCELED') return;
      Alert.alert('Error', 'Unable to pick a document. Please try again.');
    }
  };

  const handleAddCertification = () => {
    // Every field is required: name what is missing in one alert.
    const missing = [
      !newCertification.name.trim() && 'Certificate type',
      !String(newCertification.issuedBy || '').trim() && 'Issued by',
      !newCertification.issueDate && 'Issue date',
      !newCertification.expiryDate && 'Expiry date',
      !newCertification.document?.uri && 'Document',
    ].filter(Boolean);
    if (missing.length) {
      Alert.alert(
        "Can't add certification",
        `Please add the ${missing.length === 1 ? 'missing detail' : 'missing details'}: ${missing.join(', ')}.`,
      );
      return;
    }

    if ((editedData.certifications || []).length >= MAX_CERTIFICATION_DOCUMENTS) {
      Alert.alert('Error', `You can add up to ${MAX_CERTIFICATION_DOCUMENTS} certification documents.`);
      return;
    }

    // Date rules: the expiry is after the issue date (never the same day) and
    // not in the past — an expired certificate can't be added.
    const issueKey = String(newCertification.issueDate).slice(0, 10);
    const expiryKey = String(newCertification.expiryDate).slice(0, 10);
    if (expiryKey <= issueKey) {
      Alert.alert("Can't add certification", 'Expiry date must be after the issue date.');
      return;
    }
    if (expiryKey < toDateOnlyString(new Date())) {
      Alert.alert("Can't add certification", 'This certificate has already expired. Expiry date cannot be in the past.');
      return;
    }

    const newCert = {
      _id: `temp_${Date.now()}`,
      name: newCertification.name,
      document: newCertification.document,
      documentName: newCertification.documentName,
      documentUrl: newCertification.document ? newCertification.document.uri : '',
      issueDate: newCertification.issueDate,
      expiryDate: newCertification.expiryDate,
      issuedBy: newCertification.issuedBy
    };
    setEditedData(prev => ({ ...prev, certifications: [...prev.certifications, newCert] }));
    setNewCertification({ name: '', issueDate: '', expiryDate: '', issuedBy: '', document: null, documentName: '' });
    setCertDatePickerField(null);
  };

  // Swap the file of an already-added certificate. The new file is sent on
  // Save in that certificate's [document] slot (with its _id), so the server
  // replaces the old document instead of creating a new certificate.
  const handleReplaceCertificationDocument = async (certIndex) => {
    try {
      const [selectedDocument] = await pick();
      if (!selectedDocument?.uri) {
        Alert.alert('Error', 'Unable to read selected document.');
        return;
      }
      const fileName = selectedDocument.name || `certificate-${Date.now()}`;
      setEditedData(prev => ({
        ...prev,
        certifications: (prev.certifications || []).map((cert, i) => (
          i === certIndex
            ? {
              ...cert,
              document: {
                uri: selectedDocument.uri,
                type: selectedDocument.type || 'application/octet-stream',
                name: fileName,
              },
              documentName: fileName,
              documentUrl: selectedDocument.uri,
              documentPublicId: undefined,
              documentReplaced: true,
            }
            : cert
        )),
      }));
    } catch (error) {
      if (error?.code === 'OPERATION_CANCELED') return;
      Alert.alert('Error', 'Unable to pick a document. Please try again.');
    }
  };

  const handleRemoveCertification = (certId) => {
    setEditedData(prev => ({ ...prev, certifications: prev.certifications.filter(cert => cert._id !== certId) }));
  };

  const handleSave = async () => {
    const dateOfBirth = toDateOnlyString(editedData.dateOfBirth);
    const calculatedAge = calculateAgeFromDateOfBirth(dateOfBirth);

    if (dateOfBirth && calculatedAge === null) {
      showErrorPopup('Select a valid date of birth', 'Invalid Date of Birth');
      return;
    }

    const normalizedPhone = normalizeLocalPhoneNumber(
      editedData.phoneNumber || '',
      editedData.phoneCountryCode,
    );
    if (!isValidMobileNumber(normalizedPhone, editedData.phoneCountryCode)) {
      showErrorPopup(phoneNumberError(normalizedPhone, editedData.phoneCountryCode), 'Invalid Phone Number');
      return;
    }

    if (!emailReady) {
      const msg = emailChange.sent
        ? 'Please enter and confirm the OTP sent to your new email before saving.'
        : 'Please verify your new email before saving.';
      showErrorPopup(msg, 'Email Verification Required');
      return;
    }

    try {
      setLoading(true);
      setError('');
      setSuccessMessage('');


      const formData = new FormData();
      formData.append('fullName', editedData.fullName);
      formData.append('email', editedData.email);
      formData.append('phoneNumber', normalizedPhone);
      formData.append('phoneCountryCode', editedData.phoneCountryCode || '+91');
      formData.append('qualification', editedData.qualification || editedData.education);
      formData.append('experience', editedData.experience.toString());
      formData.append('aboutMe', editedData.aboutMe);
      formData.append('education', editedData.education);

      if (dateOfBirth) {
        formData.append('dateOfBirth', dateOfBirth);
        formData.append('age', calculatedAge.toString());
      } else if (editedData.age) {
        formData.append('age', editedData.age.toString());
      }
      if (editedData.gender) formData.append('gender', editedData.gender);
      if (editedData.address) {
        // One JSON field, not address[line1] / address[city] / ... fields.
        // The server's multipart parser turns bracket fields into an object
        // with no prototype, and its profile-completion check runs
        // String(address) on it once experience > 0, which crashed the save
        // with "Cannot convert object to primitive value" (500). The server
        // JSON.parses a string address into a normal object.
        formData.append('address', JSON.stringify({
          line1: editedData.address.line1 || '',
          line2: editedData.address.line2 || '',
          city: editedData.address.city || '',
          state: editedData.address.state || '',
          pincode: editedData.address.pincode || '',
          country: editedData.address.country || 'India',
        }));
      }

      if (editedData.languages && editedData.languages.length > 0) {
        editedData.languages.forEach((lang, index) => formData.append(`languages[${index}]`, lang));
      }
      if (editedData.specialization && editedData.specialization.length > 0) {
        editedData.specialization.forEach((spec, index) => formData.append(`specialization[${index}]`, spec));
      }
      if (editedData.consultationMode && editedData.consultationMode.length > 0) {
        editedData.consultationMode.forEach((mode, index) => formData.append(`consultationMode[${index}]`, mode));
      }
      if (editedData.prescriptionSignatureUrl && !editedData.prescriptionSignature?.uri) {
        formData.append('prescriptionSignatureUrl', editedData.prescriptionSignatureUrl);
      }
      if (editedData.prescriptionSealUrl && !editedData.prescriptionSeal?.uri) {
        formData.append('prescriptionSealUrl', editedData.prescriptionSealUrl);
      }
      if (editedData.prescriptionSignature?.uri) {
        formData.append('prescriptionSignature', {
          uri: editedData.prescriptionSignature.uri,
          type: editedData.prescriptionSignature.type || 'image/png',
          name: editedData.prescriptionSignature.name || 'prescription-signature.png'
        });
      }
      if (editedData.prescriptionSeal?.uri) {
        formData.append('prescriptionSeal', {
          uri: editedData.prescriptionSeal.uri,
          type: editedData.prescriptionSeal.type || 'image/png',
          name: editedData.prescriptionSeal.name || 'prescription-seal.png'
        });
      }

      // Upload photo separately if it exists
      if (editedData.profilePhoto && editedData.profilePhoto.uri) {
        try {
          const photoUri = editedData.profilePhoto.uri;
          const fileName = editedData.profilePhoto.name || 'profile_photo.jpg';
          const mimeType = editedData.profilePhoto.type || 'image/jpeg';

          console.log('Uploading photo:', { photoUri, fileName, mimeType });

          setSuccessMessage('Uploading photo...');
          await uploadProfilePhoto(photoUri, mimeType, fileName);
          console.log('Photo uploaded successfully');
          setSuccessMessage('Photo uploaded successfully!');
          setTimeout(() => setSuccessMessage(''), 3000);
        } catch (photoErr) {
          console.error('Photo upload error:', photoErr);
          const photoErrorMsg = photoErr.message || 'Photo upload failed. Please try again with a different image.';

          // Show specific error for photo
          Alert.alert('Photo Upload Issue', photoErrorMsg);

          // Don't block profile update if photo fails
        }
      }

      // Certifications go field by field, exactly like the web profile
      // (certifications[i][name], [issuedBy], ..., file in [document]).
      // Sending them as one JSON `certifications` string next to
      // `certifications[i][document]` files made the server fail with
      // "Cannot convert object to primitive value".
      // (The server has no separate verification-documents field — every
      // document is a certification.)
      const certificationItems = (editedData.certifications || []).filter(cert => cert && (cert._id || cert.name));

      certificationItems.forEach((cert, index) => {
        const key = `certifications[${index}]`;
        formData.append(`${key}[name]`, cert.name || '');
        formData.append(`${key}[issuedBy]`, cert.issuedBy || '');
        if (cert.issueDate) formData.append(`${key}[issueDate]`, String(cert.issueDate));
        if (cert.expiryDate) formData.append(`${key}[expiryDate]`, String(cert.expiryDate));
        if (cert._id && !String(cert._id).startsWith('temp_')) formData.append(`${key}[_id]`, String(cert._id));

        if (cert.document?.uri) {
          formData.append(`${key}[document]`, {
            uri: cert.document.uri,
            type: cert.document.type || 'image/jpeg',
            name: cert.document.name || cert.documentName || `certificate-${index + 1}.jpg`
          });
        } else if (cert.documentUrl) {
          // Already uploaded: keep the stored file.
          formData.append(`${key}[documentUrl]`, cert.documentUrl);
          formData.append(`${key}[documentName]`, cert.documentName || '');
          if (cert.documentPublicId) formData.append(`${key}[documentPublicId]`, cert.documentPublicId);
        }
      });

      const response = await updateCounselorProfile(formData);
      if (response.data.success) {
        showToast({
          title: 'Success',
          message: 'Consultant profile updated successfully!',
          type: 'success',
          accent: '#FFFFFF',
          border: DOCTOR.gradientTo,
          gradientColors: [DOCTOR.gradientFrom, DOCTOR.gradientTo],
          iconBg: 'rgba(255,255,255,0.18)',
          titleColor: '#FFFFFF',
          messageColor: '#EAF4FF',
          icon: 'OK',
          translate: false,
          duration: 3200,
        });
        setEmailChange(createBlankEmailChange());
        await fetchCounselorProfile();
        await onProfileSaved?.();
        setShowRemainingAfterSave(true);
        setIsEditing(false);
      } else {
        showErrorPopup(response.data.message || 'Failed to update profile');
      }
    } catch (err) {
      console.error('Error updating profile:', err);

      // Handle specific errors
      let errorMsg = 'Failed to update profile';

      if (err.response?.status === 400) {
        errorMsg = err.response?.data?.message || 'Invalid data. Please check your inputs.';
      } else if (err.response?.status === 413) {
        errorMsg = 'Profile photo is too large. Please use a smaller image.';
      } else if (err.response?.status === 422) {
        errorMsg = 'Please fill in all required fields correctly.';
      } else if (err.message === 'Network Error') {
        errorMsg = 'Network error. Please check your connection and try again.';
      } else if (err.response?.data?.message?.includes('photo')) {
        errorMsg = 'Error uploading photo. Please try again with a different image.';
      } else {
        errorMsg = err.response?.data?.message || err.message || 'Failed to update profile';
      }

      showErrorPopup(errorMsg);
      setTimeout(() => setError(''), 5000);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setEditedData(counselor);
    setNewLanguage('');
    setNewSpecialization('');
    setNewConsultationMode('');
    setShowDateOfBirthPicker(false);
    setCertDatePickerField(null);
    setNewCertification({ name: '', issueDate: '', expiryDate: '', issuedBy: '', document: null, documentName: '' });
    setEmailChange(createBlankEmailChange());
    setShowRemainingAfterSave(false);
    setIsEditing(false);
    setError('');
    setSuccessMessage('');
  };

  const formatDate = (dateString) => {
    if (!dateString) return t('profile:notSpecified');
    return new Date(dateString).toLocaleDateString(displayLocale('en-US'), {
      year: 'numeric', month: 'long', day: 'numeric'
    });
  };

  const StarRating = ({ rating, size = 14 }) => {
    const stars = [];
    for (let i = 1; i <= 5; i++) {
      const filled = i <= Math.round(rating);
      stars.push(
        <View key={i} style={{ position: 'relative', width: size + 2, height: size + 2, alignItems: 'center', justifyContent: 'center' }}>
          {filled ? (
            <Icon name="star" size={size} color="#2563EB" />
          ) : (
            <>
              <Icon name="star" size={size} color="#ffffff" />
              <Icon name="star-border" size={size} color="#2563EB" style={{ position: 'absolute' }} />
            </>
          )}
        </View>
      );
    }
    return <View style={styles.starRow}>{stars}</View>;
  };

  if (loading && !counselor._id) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color="#94A3B8" />
        <Text style={styles.loadingText}>{t('profile:loadingYourProfile')}</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container} 
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={kbScrollRef}
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        // Signup-style keyboard handling on Android too (KeyboardAvoidingView
        // above is iOS-only): the form scrolls above the keyboard and the
        // focused field is scrolled into view.
        contentContainerStyle={[
          styles.scrollContent,
          isEditing && styles.scrollContentEditing,
          Platform.OS === 'android' && kbInset > 0 && { paddingBottom: kbInset + 24 },
        ]}
        onScroll={kbOnScroll}
        onLayout={kbOnLayout}
        onFocusCapture={kbFocus}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
      >
        {/* FULL WIDTH - NO SIDE SPACING */}
        <View style={styles.fullWidth}>
        
        {/* Notification Banner - Full Width */}
        {successMessage && (
          <View style={[styles.banner, styles.successBanner]}>
            <Icon name="check-circle" size={20} color="#fff" />
            <Text style={styles.bannerText}>{successMessage}</Text>
          </View>
        )}

        {/* Profile Header — blue gradient card matching the app design */}
        <LinearGradient
          colors={['#003A9B', '#1490FF']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.heroCard}
        >
          <View style={styles.heroTopRow}>
            <TouchableOpacity
              activeOpacity={isEditing ? 0.7 : 1}
              onPress={isEditing ? handleProfilePhotoUpload : undefined}
            >
              {editedData?.profilePhotoUrl ? (
                <Image source={{ uri: String(editedData.profilePhotoUrl) }} style={styles.heroAvatar} />
              ) : (
                <View style={styles.heroAvatarFallback}>
                  <Text style={styles.heroAvatarText}>
                    {counselor?.fullName?.charAt(0)?.toUpperCase() || 'C'}
                  </Text>
                </View>
              )}
              {isEditing && (
                <View style={styles.heroCamBadge}>
                  <Icon name="camera-alt" size={13} color="#2563EB" />
                </View>
              )}
            </TouchableOpacity>

            <View style={styles.heroInfo}>
              {isEditing ? (
                <TextInput
                  style={styles.heroNameInput}
                  value={editedData.fullName || ''}
                  onChangeText={(value) => handleInputChange('fullName', value)}
                  placeholder="Your Full Name"
                  placeholderTextColor="rgba(255,255,255,0.6)"
                />
              ) : (
                <Text style={styles.heroName} numberOfLines={1}>
                  {counselor.fullName || 'Your Name'}
                </Text>
              )}
              <Text style={styles.heroRole} numberOfLines={1}>
                {counselor.specialization?.[0] || t('counselor:psychologist', 'Psychologist')}
              </Text>
              <Text style={styles.heroEmail} numberOfLines={1}>{counselor.email || ''}</Text>
            </View>

            {!isEditing && (
              <TouchableOpacity onPress={() => setIsEditing(true)} style={styles.heroEditBtn} activeOpacity={0.85}>
                <Icon name="edit" size={12} color="#2563EB" />
                <Text style={styles.heroEditText}>{t('common:edit')}</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Stats strip */}
          <View style={styles.heroStats}>
            {/* Rating shows once a user has actually rated (no "New" placeholder). */}
            {counselor.totalRatings > 0 && Number(counselor.rating) > 0 && (
              <>
                <View style={styles.heroStatItem}>
                  <Text style={styles.heroStatNum}>{Number(counselor.rating).toFixed(1)} ★</Text>
                  <Text style={styles.heroStatLabel}>
                    {t('profile:rating')} ({counselor.totalRatings})
                  </Text>
                </View>
                <View style={styles.heroStatDivider} />
              </>
            )}
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatNum}>{sessionsCount ?? '–'}</Text>
              <Text style={styles.heroStatLabel}>{t('profile:sessions')}</Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatNum}>{clientsCount}</Text>
              <Text style={styles.heroStatLabel}>{t('profile:clients')}</Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatNum}>{counselor.experience || 0}y</Text>
              <Text style={styles.heroStatLabel}>{t('profile:experience')}</Text>
            </View>
          </View>
        </LinearGradient>

        {/* Profile Completion Card */}
        {(() => {
          const pct = calcProfileCompletion(counselor);
          if (pct >= 100) return null;
          const barColor = '#2563EB';
          const bgColor = '#EFF6FF';
          const borderColor = '#DBEAFE';
          return (
            <View style={[styles.completionWrap, { backgroundColor: bgColor, borderColor }]}>
              <View style={styles.completionHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name={pct === 100 ? 'check-circle' : 'person'} size={16} color={barColor} />
                  <Text style={styles.completionLabel}>{t('profile:profileCompletion')}</Text>
                </View>
                <Text style={[styles.completionPct, { color: barColor }]}>{pct}%</Text>
              </View>
              <View style={styles.completionTrack}>
                <Animated.View style={[styles.completionFill, {
                  backgroundColor: barColor,
                  width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                }]} />
              </View>
              {pct < 100 && (
                <Text style={styles.completionHint}>
                  {pct < 50 ? 'Add your professional details to get discovered' :
                   pct < 80 ? t('Almost there! Fill remaining fields to appear in search') : t('Just a few fields left to complete your profile')}
                </Text>
              )}
            </View>
          );
        })()}

        {/* All profile content — no tabs */}
        <View style={styles.tabContent}>
          {/* Personal info card - DOB, age, gender, email, phone, address */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="person-outline" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Personal Information')}</Text>
            </View>
            <View style={styles.detailRow}>
              <Icon name="event" size={18} color="#2563EB" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:dateOfBirth')}</Text>
                {isEditing ? (
                  <>
                    <TouchableOpacity
                      style={styles.datePickerButton}
                      onPress={() => setShowDateOfBirthPicker(true)}
                      activeOpacity={0.85}
                    >
                      <Icon name="calendar-today" size={18} color="#2563EB" />
                      <Text
                        style={[
                          styles.datePickerText,
                          !editedData.dateOfBirth && styles.datePickerPlaceholder,
                        ]}
                      >
                        {formatDateOfBirthDisplay(
                          editedData.dateOfBirth,
                          'Select date of birth',
                        )}
                      </Text>
                      <Icon name="expand-more" size={20} color="#94A3B8" />
                    </TouchableOpacity>
                    {showDateOfBirthPicker && (
                      <DateOfBirthPicker
                        value={getDatePickerValue(editedData.dateOfBirth)}
                        maximumDate={new Date()}
                        accentColor={DOCTOR.primary}
                        onChange={handleDateOfBirthChange}
                        onClose={() => setShowDateOfBirthPicker(false)}
                      />
                    )}
                  </>
                ) : (
                  <Text style={styles.detailValue}>
                    {formatDateOfBirthDisplay(
                      counselor.dateOfBirth,
                      t('profile:notSpecified'),
                    )}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.detailRow}>
              <Icon name="cake" size={18} color="#2563EB" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:age')}</Text>
                {isEditing ? (
                  <TextInput
                    style={[styles.input, styles.readonlyInput]}
                    value={editedData.age?.toString() || ''}
                    editable={false}
                    placeholder="Age will be calculated"
                    placeholderTextColor="#9CA3AF"
                  />
                ) : (
                  <Text style={styles.detailValue}>{counselor.age || t('profile:notSpecified')}</Text>
                )}
              </View>
            </View>

            <View style={styles.detailRow}>
              <Icon name="wc" size={18} color="#7C3AED" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:gender')}</Text>
                {isEditing ? (
                  <View style={styles.genderSelector}>
                    {['male', 'female', 'other'].map(g => (
                      <TouchableOpacity key={g} onPress={() => handleInputChange('gender', g)} style={[styles.genderOption, editedData.gender === g && styles.genderOptionActive]}>
                        <Text style={[styles.genderText, editedData.gender === g && styles.genderTextActive]}>{g.charAt(0).toUpperCase() + g.slice(1)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.detailValue}>{counselor.gender ? counselor.gender.charAt(0).toUpperCase() + counselor.gender.slice(1) : t('profile:notSpecified')}</Text>
                )}
              </View>
            </View>

            <View style={styles.detailRow}>
              <Icon name="email" size={18} color="#2563EB" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('auth:email')}</Text>
                {isEditing ? (
                  <>
                    <View style={styles.verifyRow}>
                      <TextInput
                        style={[styles.input, styles.verifyInput]}
                        value={editedData.email || ''}
                        onChangeText={(v) => handleInputChange('email', v)}
                        placeholder="Your email"
                        placeholderTextColor="#9CA3AF"
                        keyboardType="email-address"
                        autoCapitalize="none"
                      />
                      {isEmailDirty() && !emailChange.verified && (
                        <TouchableOpacity
                          onPress={sendEmailChangeOtp}
                          style={[
                            styles.verifyBtn,
                            emailChange.sending && styles.verifyBtnDisabled,
                          ]}
                          disabled={emailChange.sending}
                          activeOpacity={0.85}
                        >
                          {emailChange.sending ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={styles.verifyBtnText}>
                              {emailChange.sent ? t('profile:resend', 'Resend') : t('profile:verify', 'Verify')}
                            </Text>
                          )}
                        </TouchableOpacity>
                      )}
                      {emailChange.verified && (
                        <View style={styles.verifiedBadge}>
                          <Icon name="check-circle" size={18} color="#2563EB" />
                          <Text style={styles.verifiedText}>{t('Verified')}</Text>
                        </View>
                      )}
                    </View>
                    {emailChange.sent && !emailChange.verified && (
                      <View style={styles.otpRow}>
                        <TextInput
                          style={[styles.input, styles.otpInput]}
                          value={emailChange.otp}
                          onChangeText={(value) =>
                            setEmailChange(prev => ({
                              ...prev,
                              otp: value.replace(/\D/g, '').slice(0, 6),
                            }))
                          }
                          keyboardType="number-pad"
                          maxLength={6}
                          placeholder={t('6-digit OTP')}
                          placeholderTextColor="#94A3B8"
                        />
                        <TouchableOpacity
                          onPress={verifyEmailChangeOtp}
                          style={[
                            styles.verifyBtn,
                            styles.confirmBtn,
                            (emailChange.verifying || emailChange.otp.length < 4) && styles.verifyBtnDisabled,
                          ]}
                          disabled={emailChange.verifying || emailChange.otp.length < 4}
                          activeOpacity={0.85}
                        >
                          {emailChange.verifying ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={styles.verifyBtnText}>{t('common:confirm')}</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                    {!!emailChange.error && (
                      <Text style={styles.fieldErrorText}>{emailChange.error}</Text>
                    )}
                  </>
                ) : (
                  <Text style={styles.detailValue}>{counselor.email || t('profile:notSpecified')}</Text>
                )}
              </View>
            </View>

            <View style={styles.detailRow}>
              <Icon name="phone" size={18} color="#3B82F6" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('auth:phone')}</Text>
                {isEditing ? (
                  <CountryPhoneInput
                    value={editedData.phoneNumber || ''}
                    countryCode={editedData.phoneCountryCode || '+91'}
                    onChangePhoneNumber={(v) => handleInputChange('phoneNumber', v)}
                    onChangeCountryCode={(code) => handleInputChange('phoneCountryCode', code)}
                    placeholder="Phone number"
                    placeholderTextColor="#9CA3AF"
                    accentColor="#004AC6"
                    containerStyle={styles.phoneInputWrapper}
                    showIcon={false}
                  />
                ) : (
                  <Text translate={false} style={styles.detailValue}>
                    {formatPhoneNumber(counselor.phoneNumber, counselor.phoneCountryCode) || t('profile:notSpecified')}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.detailRow}>
              <Icon name="home" size={18} color="#D97706" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:address')}</Text>
                {isEditing ? (
                  <View style={styles.addressForm}>
                    <TextInput style={styles.input} value={editedData.address?.line1 || ''} onChangeText={(v) => handleNestedInputChange('address', 'line1', v)} placeholder="Line 1" placeholderTextColor="#9CA3AF" />
                    <TextInput style={styles.input} value={editedData.address?.line2 || ''} onChangeText={(v) => handleNestedInputChange('address', 'line2', v)} placeholder="Line 2" placeholderTextColor="#9CA3AF" />
                    <View style={styles.dateRow}>
                      <View style={styles.flexInput}>
                        <CountryStateSelect
                          kind="country"
                          style={styles.input}
                          textStyle={styles.selectText}
                          value={editedData.address?.country || ''}
                          onChange={(country) => setEditedData((prev) => ({
                            ...prev,
                            address: { ...prev.address, country, state: '', city: '' },
                          }))}
                          placeholder="Country"
                          placeholderTextColor="#9CA3AF"
                          accentColor="#D97706"
                        />
                      </View>
                      <View style={styles.flexInput}>
                        <CountryStateSelect
                          kind="state"
                          style={styles.input}
                          textStyle={styles.selectText}
                          country={editedData.address?.country || ''}
                          value={editedData.address?.state || ''}
                          onChange={(state, fromList) => setEditedData((prev) => ({
                            ...prev,
                            address: { ...prev.address, state, city: fromList ? '' : prev.address?.city || '' },
                          }))}
                          placeholder="State"
                          placeholderTextColor="#9CA3AF"
                          accentColor="#D97706"
                        />
                      </View>
                    </View>
                    <View style={styles.dateRow}>
                      <View style={styles.flexInput}>
                        <CountryStateSelect
                          kind="city"
                          style={styles.input}
                          textStyle={styles.selectText}
                          country={editedData.address?.country || ''}
                          state={editedData.address?.state || ''}
                          value={editedData.address?.city || ''}
                          onChange={(v) => handleNestedInputChange('address', 'city', v)}
                          placeholder="City"
                          placeholderTextColor="#9CA3AF"
                          accentColor="#D97706"
                        />
                      </View>
                      <TextInput style={[styles.input, styles.flexInput]} value={editedData.address?.pincode || ''} onChangeText={(v) => handleNestedInputChange('address', 'pincode', v)} placeholder="Pincode" placeholderTextColor="#9CA3AF" keyboardType="numeric" />
                    </View>
                  </View>
                ) : (
                  <Text style={styles.detailValue}>
                    {counselor.address?.line1 ? [counselor.address.line1, counselor.address.city, counselor.address.state, counselor.address.country].filter(Boolean).join(', ') : t('profile:notSpecified')}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* Bio */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="info-outline" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('About Me')}</Text>
            </View>
            {isEditing ? (
              <TextInput style={[styles.input, styles.textArea]} value={editedData.aboutMe || ''} onChangeText={(v) => handleInputChange('aboutMe', v)} placeholder="Share your professional journey and expertise..." placeholderTextColor="#9CA3AF" multiline numberOfLines={5} />
            ) : (
              <>
                {counselor.aboutMe ? (
                  <TranslatedMessageBubble
                    text={counselor.aboutMe}
                    style={styles.bodyText}
                  />
                ) : (
                  <Text style={styles.bodyText}>✨ No bio added yet.</Text>
                )}
              </>
            )}
          </View>

          {/* Specializations */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="psychology" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Specializations')}</Text>
            </View>
            <View style={styles.chipContainer}>
              {(isEditing ? editedData.specialization : counselor.specialization).map((spec, i) => (
                <View key={i} style={styles.chip}>
                  <Text style={styles.chipText}>{spec}</Text>
                  {isEditing && <TouchableOpacity onPress={() => handleRemoveSpecialization(spec)}><Icon name="close" size={14} color="#94A3B8" /></TouchableOpacity>}
                </View>
              ))}
            </View>
            {isEditing && (
              <>
                {/* A dropdown of specializations (several can be ticked), with
                    "Other" for one that isn't listed. */}
                <TouchableOpacity
                  onPress={() => setSpecializationPickerOpen(true)}
                  // Gap under the added chips so the box doesn't touch them.
                  style={[styles.input, styles.selectTrigger, editedData.specialization?.length > 0 && styles.selectTriggerSpaced]}
                  activeOpacity={0.8}
                >
                  <Text style={styles.selectTriggerText} numberOfLines={1}>{t('Select specialization')}</Text>
                  <Icon name="expand-more" size={20} color="#94A3B8" />
                </TouchableOpacity>
                <OptionSelectSheet
                  visible={specializationPickerOpen}
                  onClose={() => setSpecializationPickerOpen(false)}
                  title={t('Specialization')}
                  options={CONSULTANT_SPECIALIZATIONS}
                  value={editedData.specialization}
                  onChange={(list) => setEditedData((prev) => ({ ...prev, specialization: list }))}
                  multiple
                  accentColor={DOCTOR.primary}
                />
              </>
            )}
          </View>

          {/* Education & Experience */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="school" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Education & Experience')}</Text>
            </View>
            <View style={styles.detailRow}>
              <Icon name="menu-book" size={18} color="#7C3AED" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:education')}</Text>
                {isEditing ? (
                  <OptionSelect
                    title={t('Qualification')}
                    placeholder={t('Select qualification')}
                    options={CONSULTANT_QUALIFICATIONS}
                    value={editedData.education || ''}
                    onChange={(v) => handleInputChange('education', v)}
                    style={styles.input}
                    accentColor={DOCTOR.primary}
                    placeholderTextColor="#9CA3AF"
                  />
                ) : (
                  <Text style={styles.detailValue}>{counselor.education || t('profile:notSpecified')}</Text>
                )}
              </View>
            </View>
            <View style={styles.detailRow}>
              <Icon name="work" size={18} color="#D97706" />
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('profile:experience')}</Text>
                {isEditing ? (
                  <TextInput style={styles.input} value={editedData.experience?.toString() || ''} onChangeText={(v) => handleInputChange('experience', parseInt(v) || 0)} placeholder="Years" placeholderTextColor="#9CA3AF" keyboardType="numeric" />
                ) : (
                  <Text style={styles.detailValue}>{counselor.experience} {t('profile:years')}</Text>
                )}
              </View>
            </View>
          </View>

          {/* Only psychiatrists issue prescriptions, so only they need a
              signature on file — everyone else never sees this card.
              Prescriptions carry no seal / stamp. */}
          {isPsychiatristSpecialization(
            isEditing ? editedData.specialization : counselor.specialization,
          ) && (
            <View style={styles.card}>
              <View style={styles.sectionHead}>
                <Icon name="draw" size={18} color="#004AC6" />
                <Text style={styles.cardTitle}>{t('Prescription Signature')}</Text>
              </View>
              <Text style={styles.signatureHelpText}>
                {t('Save your signature once — it is added automatically to every prescription you approve.')}
              </Text>
              {/* Signature: drawn or uploaded, saved to the profile at once. */}
              <View style={styles.signatureCardBox}>
                {savingSignature ? (
                  <ActivityIndicator color="#2563EB" style={styles.signatureCardImage} />
                ) : counselor.prescriptionSignatureUrl ? (
                  <Image
                    source={{ uri: String(counselor.prescriptionSignatureUrl) }}
                    style={styles.signatureCardImage}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={[styles.signatureCardImage, styles.signatureCardEmpty]}>
                    <Icon name="gesture" size={26} color="#93C5FD" />
                    <Text style={styles.signatureCardEmptyText}>{t('No signature saved yet')}</Text>
                  </View>
                )}
                <View style={styles.signatureCardLine} />
                <Text style={styles.prescriptionAssetTitle} translate={false}>
                  {counselor.fullName || t('Signature')}
                </Text>
                <View style={styles.signatureCardActions}>
                  <TouchableOpacity
                    style={[styles.signatureCardButton, styles.signatureCardButtonPrimary]}
                    onPress={() => setSignaturePadVisible(true)}
                    disabled={savingSignature}
                    activeOpacity={0.85}
                  >
                    <Icon name="draw" size={16} color="#FFFFFF" />
                    <Text style={[styles.signatureCardButtonText, styles.signatureCardButtonTextPrimary]}>
                      {counselor.prescriptionSignatureUrl ? t('Draw new') : t('Draw signature')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.signatureCardButton}
                    onPress={() => handlePrescriptionAssetUpload('signature')}
                    disabled={savingSignature}
                    activeOpacity={0.85}
                  >
                    <Icon name="file-upload" size={16} color="#2563EB" />
                    <Text style={styles.signatureCardButtonText}>{t('Upload image')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <SignaturePad
                visible={signaturePadVisible}
                signerName={counselor.fullName}
                onCancel={() => setSignaturePadVisible(false)}
                onDone={saveSignature}
              />
            </View>
          )}

          {/* Consultation Mode */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="devices" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Consultation Mode')}</Text>
            </View>
            <View style={styles.chipContainer}>
              {(isEditing ? editedData.consultationMode : counselor.consultationMode).map((mode, i) => (
                <View key={i} style={[styles.chip, styles.modeChip]}>
                  <Icon name={mode === 'online' ? 'wifi' : mode === 'offline' ? 'location-on' : 'sync'} size={14} color="#2563EB" />
                  <Text style={styles.modeChipText}>{mode.charAt(0).toUpperCase() + mode.slice(1)}</Text>
                  {isEditing && <TouchableOpacity onPress={() => handleRemoveConsultationMode(mode)}><Icon name="close" size={14} color="#2563EB" /></TouchableOpacity>}
                </View>
              ))}
            </View>
            {isEditing && (
              <View style={styles.modeSelector}>
                {['online', 'offline', 'both'].map(mode => (
                  <TouchableOpacity key={mode} onPress={() => setNewConsultationMode(mode)} style={[styles.modeOption, newConsultationMode === mode && styles.modeOptionActive]}>
                    <Text style={[styles.modeOptionText, newConsultationMode === mode && styles.modeOptionTextActive]}>{mode.charAt(0).toUpperCase() + mode.slice(1)}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity onPress={handleAddConsultationMode} style={styles.smallAddBtn}><Icon name="add" size={18} color="#fff" /></TouchableOpacity>
              </View>
            )}
          </View>

          {/* Languages */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="translate" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Languages')}</Text>
            </View>
            <View style={styles.chipContainer}>
              {(isEditing ? editedData.languages : counselor.languages).map((lang, i) => (
                <View key={i} style={[styles.chip, styles.langChip]}>
                  <Text style={styles.langChipText}>{lang}</Text>
                  {isEditing && <TouchableOpacity onPress={() => handleRemoveLanguage(lang)}><Icon name="close" size={14} color="#2563EB" /></TouchableOpacity>}
                </View>
              ))}
            </View>
            {isEditing && (
              <View style={styles.addRow}>
                <TextInput style={[styles.input, styles.flexInput]} value={newLanguage} onChangeText={setNewLanguage} placeholder="Add language..." placeholderTextColor="#9CA3AF" onSubmitEditing={handleAddLanguage} />
                <TouchableOpacity onPress={handleAddLanguage} style={styles.addBtn}><Icon name="add" size={20} color="#fff" /></TouchableOpacity>
              </View>
            )}
          </View>

          {/* Licenses & certificates — the one place for documents. (A separate
              "Verification Documents" upload offered the same document types
              and was saved as certifications anyway, so it was removed.) */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Icon name="workspace-premium" size={18} color="#004AC6" />
              <Text style={styles.cardTitle}>{t('Licenses & Certificates')}</Text>
            </View>
            {/* While editing, the "Add new certification" form comes first and
                the saved licences & certificates are listed below it. */}
            {isEditing && (
              <View style={styles.addCertForm}>
                <Text style={styles.addCertTitle}>{t('profile:addNewCertification')}</Text>
                <Text style={styles.documentListHint}>Select document type, then upload its file. You can add 1 to 5 documents.</Text>
                <View style={styles.documentOptionList}>
                  {VERIFICATION_DOCUMENT_OPTIONS.map((documentType) => (
                    <TouchableOpacity
                      key={documentType}
                      onPress={() => handleSelectDocumentType(documentType)}
                      style={[
                        styles.documentOption,
                        newCertification.name === documentType && styles.documentOptionActive
                      ]}
                    >
                      <Icon
                        name={newCertification.name === documentType ? 'radio-button-checked' : 'radio-button-unchecked'}
                        size={18}
                        color={newCertification.name === documentType ? '#1D4ED8' : '#9CA3AF'}
                      />
                      <Text style={[
                        styles.documentOptionText,
                        newCertification.name === documentType && styles.documentOptionTextActive
                      ]}>
                        {documentType}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput style={styles.input} value={newCertification.issuedBy} onChangeText={(v) => setNewCertification(prev => ({ ...prev, issuedBy: v }))} placeholder="Issued by" placeholderTextColor="#9CA3AF" />
                <View style={styles.dateRow}>
                  <TouchableOpacity
                    style={[styles.datePickerButton, styles.datePickerFlex]}
                    onPress={() => setCertDatePickerField(DATE_PICKER_FIELDS.issueDate)}
                    activeOpacity={0.85}
                  >
                    <Icon name="calendar-today" size={17} color="#2563EB" />
                    <Text
                      style={[
                        styles.datePickerText,
                        !newCertification.issueDate && styles.datePickerPlaceholder,
                      ]}
                      numberOfLines={1}
                    >
                      {newCertification.issueDate ? formatDate(newCertification.issueDate) : 'Issue date'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.datePickerButton, styles.datePickerFlex]}
                    onPress={() => setCertDatePickerField(DATE_PICKER_FIELDS.expiryDate)}
                    activeOpacity={0.85}
                  >
                    <Icon name="event-available" size={17} color="#2563EB" />
                    <Text
                      style={[
                        styles.datePickerText,
                        !newCertification.expiryDate && styles.datePickerPlaceholder,
                      ]}
                      numberOfLines={1}
                    >
                      {newCertification.expiryDate ? formatDate(newCertification.expiryDate) : 'Expiry date'}
                    </Text>
                  </TouchableOpacity>
                </View>
                {/* App calendar with Month / Year dropdowns. Issue date: up to
                    today (and before the expiry). Expiry: after the issue date
                    and not in the past, up to 30 years ahead. */}
                {certDatePickerField && (
                  <DateOfBirthPicker
                    value={getDatePickerValue(newCertification[certDatePickerField])}
                    title={certDatePickerField === DATE_PICKER_FIELDS.issueDate ? 'Issue date' : 'Expiry date'}
                    accentColor="#2563EB"
                    maximumDate={
                      certDatePickerField === DATE_PICKER_FIELDS.issueDate
                        ? latestIssueDate(newCertification.expiryDate)
                        : new Date(new Date().getFullYear() + 30, 11, 31)
                    }
                    minimumDate={
                      certDatePickerField === DATE_PICKER_FIELDS.expiryDate
                        ? earliestExpiryDate(newCertification.issueDate)
                        : new Date(new Date().getFullYear() - 60, 0, 1)
                    }
                    onChange={handleCertificationDateChange}
                    onClose={() => setCertDatePickerField(null)}
                  />
                )}
                <TouchableOpacity onPress={handleUploadCertificationDocument} style={styles.uploadDocBtn}>
                  <Text style={styles.uploadDocBtnText}>{newCertification.documentName ? `Document: ${newCertification.documentName}` : 'Upload Document *'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleAddCertification}
                  // Always pressable: a missing field shows the "Can't add certification" alert.
                  style={[styles.addCertBtn, !newCertification.document && styles.addCertBtnDisabled]}
                >
                  <Text style={[styles.addCertBtnText, !newCertification.document && styles.addCertBtnTextDisabled]}>
                    Add Certification
                  </Text>
                </TouchableOpacity>
                {!newCertification.document && (
                  <Text style={styles.certRequiredNote}>* Upload certification document first</Text>
                )}
              </View>
            )}
            {(isEditing ? editedData.certifications : counselor.certifications).map((cert, i) => (
              <View key={cert._id || i} style={styles.certCard}>
                <View style={styles.certHeader}>
                  <Icon name="workspace-premium" size={18} color="#D97706" />
                  <Text style={styles.certName}>{t(cert.name)}</Text>
                  {isEditing && <TouchableOpacity onPress={() => handleRemoveCertification(cert._id)}><Icon name="delete-outline" size={18} color="#EF4444" /></TouchableOpacity>}
                </View>
                <View style={styles.certDetails}>
                  <Text style={styles.certDetail}>{t('profile:issuedBy')}: {cert.issuedBy || 'N/A'}</Text>
                  <Text style={styles.certDetail}>{t('profile:issueDate')}: {cert.issueDate ? formatDate(cert.issueDate) : 'N/A'}</Text>
                  <Text style={styles.certDetail}>{t('profile:expiryDate')}: {cert.expiryDate ? formatDate(cert.expiryDate) : 'N/A'}</Text>
                </View>
                {isEditing && (
                  <View style={styles.certDocRow}>
                    <Icon
                      name={cert.documentReplaced ? 'check-circle' : 'description'}
                      size={16}
                      color={cert.documentReplaced ? '#16A34A' : '#6B7280'}
                    />
                    <Text
                      style={[styles.certDocName, cert.documentReplaced && styles.certDocNameNew]}
                      numberOfLines={1}
                    >
                      {cert.documentReplaced
                        ? `New: ${cert.documentName || 'document'} (save to apply)`
                        : (cert.documentName || 'Document uploaded')}
                    </Text>
                    <TouchableOpacity
                      onPress={() => handleReplaceCertificationDocument(i)}
                      style={styles.certReplaceBtn}
                      activeOpacity={0.85}
                    >
                      <Icon name="upload-file" size={15} color="#2563EB" />
                      <Text style={styles.certReplaceText}>Update</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </View>

          {showRemainingAfterSave && (() => {
            const missingItems = getMissingProfileItems(counselor);
            return (
              <View style={styles.remainingCard}>
                <View style={styles.remainingHeader}>
                  <Icon
                    name={missingItems.length ? 'playlist-add-check' : 'verified'}
                    size={20}
                    color="#2563EB"
                  />
                  <View style={styles.remainingHeaderText}>
                    <Text style={styles.remainingTitle}>
                      {missingItems.length ? 'Remaining profile updates' : 'Profile is complete'}
                    </Text>
                    <Text style={styles.remainingSubtitle}>
                      {missingItems.length
                        ? `${missingItems.length} item${missingItems.length > 1 ? 's' : ''} left to complete`
                        : 'All important consultant profile details are filled.'}
                    </Text>
                  </View>
                </View>
                {missingItems.length > 0 && (
                  <View style={styles.remainingList}>
                    {missingItems.slice(0, 6).map((item) => (
                      <View key={item} style={styles.remainingItem}>
                        <Icon name="radio-button-unchecked" size={15} color="#2563EB" />
                        <Text style={styles.remainingItemText}>{item}</Text>
                      </View>
                    ))}
                    {missingItems.length > 6 && (
                      <Text style={styles.remainingMoreText}>
                        +{missingItems.length - 6} more
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })()}

        </View>

        {/* Bottom Spacing */}
        <View style={{ height: 40 }} />
        </View>
      </ScrollView>
      {isEditing && (
        <View style={styles.bottomEditActions}>
          <TouchableOpacity onPress={handleCancel} style={styles.bottomCancelBtn} activeOpacity={0.85}>
            <Text style={styles.bottomCancelText}>{t('common:cancel')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleSave}
            style={[
              styles.bottomSaveBtn,
              (loading || !emailReady) && styles.bottomSaveBtnDisabled,
            ]}
            disabled={loading || !emailReady}
            activeOpacity={0.9}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <Icon name="check" size={16} color="#ffffff" />
                <Text style={styles.bottomSaveText}>{t('common:save')}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
};

const makeResponsiveScreenStyles = (width) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
    paddingTop: 0,
  },
  scrollContentEditing: {
    paddingBottom: 124,
  },
  fullWidth: {
    width: '100%',
  },
  loadingScreen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: '#2563EB',
    fontWeight: '600',
  },

  // Banner
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 20,
    marginHorizontal: 16,
    marginBottom: 12,
    marginTop: 12,
    borderRadius: 14,
  },
  successBanner: {
    backgroundColor: '#2563EB',
  },
  bannerText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },

  /* ── Hero card (matches app design language) ── */
  heroCard: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 18,
    padding: 16,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center' },
  heroAvatar: {
    width: 56, height: 56, borderRadius: 28,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)',
  },
  heroAvatarFallback: {
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  heroAvatarText: { color: '#ffffff', fontSize: 23, fontWeight: '800' },
  heroCamBadge: {
    position: 'absolute', bottom: -2, right: -2,
    width: 22, height: 22, borderRadius: 11, backgroundColor: '#ffffff',
    alignItems: 'center', justifyContent: 'center',
  },
  heroInfo: { flex: 1, marginLeft: 12 },
  heroName: { fontSize: 16.5, fontWeight: '800', color: '#ffffff' },
  heroNameInput: {
    fontSize: 16.5, fontWeight: '800', color: '#ffffff',
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.5)',
    paddingVertical: 2,
  },
  heroRole: { fontSize: 12.5, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 3 },
  heroEmail: { fontSize: 11.5, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  heroEditBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#ffffff', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
  },
  heroEditText: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  bottomEditActions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 20 : 14,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 10,
  },
  bottomCancelBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  bottomCancelText: {
    color: '#334155',
    fontSize: 14,
    fontWeight: '800',
  },
  bottomSaveBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 6,
    elevation: 4,
  },
  bottomSaveBtnDisabled: {
    backgroundColor: '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
  bottomSaveText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  heroStats: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.16)', borderRadius: 14,
    paddingVertical: 12, paddingHorizontal: 6, marginTop: 16,
  },
  heroStatItem: { flex: 1, alignItems: 'center' },
  heroStatNum: { fontSize: 17, fontWeight: '900', color: '#ffffff' },
  heroStatLabel: {
    fontSize: 9.5, color: 'rgba(255,255,255,0.85)', fontWeight: '700',
    letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 3,
  },
  heroStatDivider: { width: 1, height: 26, backgroundColor: 'rgba(255,255,255,0.22)' },

  // Profile Header — dark teal background
  profileHeader: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 0,
    marginTop: 0,
    borderRadius: 0,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 6,
  },
  headerContent: {
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarWrapper: {
    position: 'relative',
    marginBottom: 10,
  },
  avatarImage: {
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 4,
    borderColor: '#2563EB',
  },
  avatarPlaceholder: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.5)',
    shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  avatarLetter: {
    fontSize: 44,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  editPhotoBtn: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#2563EB',
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#1D4ED8',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  activeDot: {
    backgroundColor: '#22c55e',
  },
  inactiveDot: {
    backgroundColor: '#f59e0b',
  },
  statusText: {
    color: '#1E3A8A',
    fontSize: 12,
    fontWeight: '600',
  },

  // Info Section
  infoSection: {
    alignItems: 'center',
    marginBottom: 16,
  },
  counselorName: {
    fontSize: 26,
    fontWeight: '800',
    color: '#1E3A8A',
    marginBottom: 6,
    textAlign: 'center',
    paddingHorizontal: 8,
    flexShrink: 1,
  },
  nameInput: {
    fontSize: 22,
    fontWeight: '700',
    color: '#111827',
    borderBottomWidth: 2,
    borderBottomColor: '#2563EB',
    paddingVertical: 4,
    textAlign: 'center',
    marginBottom: 4,
    alignSelf: 'stretch',
    paddingHorizontal: 8,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  counselorCode: {
    fontSize: 12,
    color: '#64748B',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  selectTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectTriggerSpaced: { marginTop: 14 },
  selectTriggerText: { flex: 1, color: '#9CA3AF', fontSize: 14 },
  specializationRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'center',
  },
  specBadge: {
    backgroundColor: 'rgba(37,99,235,0.1)',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  specBadgeText: {
    color: '#1E3A8A',
    fontSize: 12,
    fontWeight: '600',
  },

  // Edit Section
  editSection: {
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 0,
    alignSelf: 'stretch',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 28,
    paddingVertical: 11,
    borderRadius: 12,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
    alignSelf: 'center',
    justifyContent: 'center',
  },
  editBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  editActions: {
    flexDirection: 'row',
    gap: 10,
    alignSelf: 'stretch',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
    flex: 1,
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
    flex: 1,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: {
    color: '#475569',
    fontSize: 14,
    fontWeight: '600',
  },

  // Stats Row
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  statItem: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1E3A8A',
  },
  statLabel: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statDivider: {
    width: 1,
    backgroundColor: '#E2E8F0',
  },
  starRow: {
    flexDirection: 'row',
    gap: 2,
  },

  // Tabs
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderBottomWidth: 0,
    marginHorizontal: 0,
    marginTop: 14,
    marginBottom: 6,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 4,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  activeTab: {
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 0,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  activeTabText: {
    color: '#2563EB',
  },

  // Tab Content
  tabContent: {
    paddingHorizontal: 0,
    paddingVertical: 12,
  },
  securityCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#EFF6FF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  securityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  securityIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  securityTextWrap: {
    flex: 1,
  },
  securityTitle: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '800',
  },
  securitySubtitle: {
    color: '#6B7280',
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  securityActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  securityButtonSecondary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  securityButtonSecondaryText: {
    color: '#2563EB',
    fontSize: 13,
    fontWeight: '800',
  },
  securityButtonPrimary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  securityButtonPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },

  // Cards
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
    marginBottom: 14,
   
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  // Shared heading row for every profile section.
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF1F5',
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#1F2937',
  },

  // Typography
  bodyText: {
    fontSize: 14,
    color: '#6B7280',
    lineHeight: 22,
  },
  signatureHelpText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
    marginBottom: 12,
  },
  prescriptionAssetGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  signatureCardBox: {
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 14,
    backgroundColor: '#F8FBFF',
    paddingVertical: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  signatureCardImage: { width: '100%', height: 70, justifyContent: 'center' },
  signatureCardEmpty: { alignItems: 'center', gap: 4 },
  signatureCardEmptyText: { color: '#64748B', fontSize: 12, fontWeight: '600' },
  signatureCardLine: { alignSelf: 'stretch', marginHorizontal: 30, borderTopWidth: 1, borderTopColor: '#94A3B8', marginTop: 2, marginBottom: 6 },
  signatureCardActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  signatureCardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#FFFFFF',
  },
  signatureCardButtonPrimary: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  signatureCardButtonText: { color: '#2563EB', fontSize: 13, fontWeight: '800' },
  signatureCardButtonTextPrimary: { color: '#FFFFFF' },
  prescriptionAssetTile: {
    flex: 1,
    minHeight: 126,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 14,
    backgroundColor: '#F8FBFF',
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prescriptionAssetImage: {
    width: '100%',
    height: 56,
    marginBottom: 8,
  },
  prescriptionAssetPlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  prescriptionAssetTitle: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  prescriptionAssetAction: {
    color: '#2563EB',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 4,
    textAlign: 'center',
  },

  // Inputs
  input: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    backgroundColor: '#FFFFFF',
    color: '#1F2937',
  },
  selectText: {
    fontSize: 14,
    color: '#1F2937',
  },
  readonlyInput: {
    backgroundColor: '#F8FAFC',
    color: '#64748B',
  },
  datePickerButton: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 13,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  datePickerFlex: {
    flex: 1,
  },
  datePickerText: {
    flex: 1,
    fontSize: 14,
    color: '#1F2937',
    fontWeight: '600',
  },
  datePickerPlaceholder: {
    color: '#9CA3AF',
    fontWeight: '400',
  },
  phoneInputWrapper: {
    height: 50,
    borderRadius: 10,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  flexInput: {
    flex: 1,
  },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  verifyInput: {
    flex: 1,
  },
  verifyBtn: {
    minHeight: 44,
    minWidth: 86,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  confirmBtn: {
    backgroundColor: '#1D4ED8',
  },
  verifyBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  verifiedBadge: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  verifiedText: {
    color: '#2563EB',
    fontSize: 12,
    fontWeight: '800',
  },
  otpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  otpInput: {
    flex: 1,
    textAlign: 'center',
    letterSpacing: 4,
    fontWeight: '800',
  },
  fieldErrorText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
    lineHeight: 16,
  },

  // Chips
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    maxWidth: '100%',
  },
  chipText: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  modeChip: {
    backgroundColor: '#EFF6FF',
    borderColor: '#DBEAFE',
  },
  modeChipText: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  langChip: {
    backgroundColor: '#F3E8FF',
    borderColor: '#E9D5FF',
  },
  langChipText: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
    flexShrink: 1,
    flexWrap: 'wrap',
  },

  // Add Row
  addRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
  },
  addBtn: {
    backgroundColor: '#2563EB',
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallAddBtn: {
    backgroundColor: '#2563EB',
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Detail Row
  detailRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 18,
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '700',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  detailValue: {
    fontSize: 15,
    color: '#1F2937',
    fontWeight: '600',
    flexShrink: 1,
    flexWrap: 'wrap',
  },

  // Mode Selector
  modeSelector: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    flexWrap: 'wrap',
  },
  modeOption: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#fff',
  },
  modeOptionActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  modeOptionText: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  modeOptionTextActive: {
    color: '#fff',
  },

  // Gender Selector
  genderSelector: {
    flexDirection: 'row',
    gap: 10,
  },
  genderOption: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#fff',
  },
  genderOptionActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  genderText: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  genderTextActive: {
    color: '#fff',
  },

  // Address
  addressForm: {
    gap: 12,
  },
  addressLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  addressText: {
    fontSize: 14,
    color: '#374151',
    flex: 1,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
  },

  // Certifications
  certCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#2563EB',
  },
  certHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  certName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    flex: 1,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  certDetails: {
    marginTop: 10,
    gap: 3,
    paddingLeft: 28,
  },
  certDetail: {
    fontSize: 12,
    color: '#6B7280',
  },
  certDocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EEF1F5',
  },
  certDocName: {
    flex: 1,
    fontSize: 12,
    color: '#4B5563',
  },
  certDocNameNew: {
    color: '#15803D',
    fontWeight: '600',
  },
  certReplaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  certReplaceText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  addCertForm: {
    gap: 12,
    marginBottom: 14,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#DBEAFE',
  },
  addCertTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 6,
  },
  documentListHint: {
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 17,
    marginTop: -4,
  },
  documentOptionList: {
    gap: 8,
  },
  documentOption: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  documentOptionActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  documentOptionText: {
    flex: 1,
    color: '#374151',
    fontSize: 13,
    fontWeight: '600',
  },
  documentOptionTextActive: {
    color: '#1D4ED8',
  },
  uploadDocBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  uploadDocBtnText: {
    color: '#1D4ED8',
    fontSize: 14,
    fontWeight: '700',
  },
  addCertBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  addCertBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  addCertBtnDisabled: {
    backgroundColor: '#E2E8F0',
  },
  addCertBtnTextDisabled: {
    color: '#9CA3AF',
  },
  certRequiredNote: {
    fontSize: 12,
    color: '#EF4444',
    fontStyle: 'italic',
    marginTop: 8,
    textAlign: 'center',
  },
  remainingCard: {
    marginTop: 14,
    padding: 16,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 14,
  },
  remainingHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  remainingHeaderText: {
    flex: 1,
  },
  remainingTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1E3A8A',
  },
  remainingSubtitle: {
    marginTop: 3,
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  remainingList: {
    marginTop: 12,
    gap: 8,
  },
  remainingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  remainingItemText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#1F2937',
  },
  remainingMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },

  // Card section icon box
  cardIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },

  // ─── Profile Completion ───────────────────────────────────────────────────
  completionWrap: {
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 0,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
  },
  completionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  completionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E3A8A',
  },
  completionPct: {
    fontSize: 15,
    fontWeight: '800',
    color: '#2563EB',
  },
  completionTrack: {
    height: 8,
    backgroundColor: '#E2E8F0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  completionFill: {
    height: '100%',
    borderRadius: 4,
  },
  completionHint: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 6,
    lineHeight: 15,
  },

  // ─── Verification Documents ───────────────────────────────────────────────
  documentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  documentTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    flex: 1,
  },
  documentCount: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2563EB',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  documentTypeSection: {
    marginBottom: 16,
  },
  documentTypeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 10,
  },
  documentTypeList: {
    gap: 8,
    marginBottom: 12,
  },
  documentTypeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#E2E8F0',
  },
  documentTypeOptionActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  documentTypeNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#CBD5E1',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  documentTypeNumberActive: {
    backgroundColor: '#2563EB',
  },
  documentTypeNumberText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  documentTypeNumberTextActive: {
    color: '#FFFFFF',
  },
  documentTypeName: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748B',
    flex: 1,
  },
  documentTypeNameActive: {
    color: '#2563EB',
    fontWeight: '600',
  },

  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#2563EB',
    borderRadius: 8,
    marginTop: 8,
  },
  uploadBtnDisabled: {
    backgroundColor: '#E2E8F0',
  },
  uploadBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  uploadBtnTextDisabled: {
    color: '#9CA3AF',
  },

  documentsList: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  documentsListTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 10,
  },
  documentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    marginBottom: 8,
  },
  documentItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
  },
  documentItemInfo: {
    flex: 1,
  },
  documentItemType: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  documentItemName: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  removeDocBtn: {
    padding: 8,
  },

  noDocumentsText: {
    fontSize: 13,
    color: '#94A3B8',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 16,
  },

});

export default CounselorProfile;

function useResponsiveScreenStyles() {
  const { width } = useResponsiveWindowDimensions();
  const styles = useResponsiveStylesMemo(() => makeResponsiveScreenStyles(width), [width]);
  return { width, styles };
}
