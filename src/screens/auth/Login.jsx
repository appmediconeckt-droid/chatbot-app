import { KeyboardSafeArea, KeyboardSafeScroll } from '../../components/common/KeyboardSafeForm';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Platform,
  Modal,
  useWindowDimensions,
  Image,
  Animated,
  findNodeHandle,
  BackHandler,
  StatusBar,
  Keyboard,
} from 'react-native';
import TextInput from '../../components/TranslatedTextInput';
import Text from '../../components/TranslatedText';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveLoginMethod } from '../../utils/loginMethod';
import axios from 'axios';
import { useFocusEffect } from '@react-navigation/native';
import { API_BASE_URL } from '../../axiosConfig';
import Ionicons from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import socketService from '../../services/socketService';
import { BRAND, BRAND_GRADIENT } from '../../theme/palette';
import AuthBackground from '../../theme/AuthBackground';
import roleSelectorLogo from '../../image/HumaeliRoleSelector.png';
import useLanguageRender from '../../hooks/useLanguageRender';
import useKeyboardAwareScroll from '../../hooks/useKeyboardAwareScroll';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../components/common/ToastProvider';
import { STRONG_PASSWORD_HINT, validateStrongPassword } from '../../utils/passwordPolicy';
import PasswordRequirementChecklist from '../../components/common/PasswordRequirementChecklist';
import { syncPushNotificationToken } from '../../services/notificationService';
import { enterAuthenticatedRoute } from '../../utils/authSession';
import LanguageSelector from '../../components/common/LanguageSelector';
import { LANGUAGES } from '../../i18n';
import { useLanguageContext } from '../../contexts/LanguageContext';
import { isCounselorLikeRole, resolveAuthRole, routeForAuthRole } from './resolveAuthRole';
import {
  getApiErrorMessage,
  isOtpRequestSuccessful,
  isOtpVerificationSuccessful,
  postPublicAuthEndpoint,
} from './authUtils';

// Vertical inset of the login scroll content.
const SCROLL_PAD_V = 24;
const LOGIN_FORM_PAD_BOTTOM = 4;

const Login = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { language: appLanguage } = useLanguageContext();
  const currentLanguageName = LANGUAGES.find((lang) => lang.code === appLanguage)?.name || 'English';
  const { t } = useLanguageRender();
  const { showToast, setToastRole } = useToast();
  // Login is the single common entry point for every role now, so it always
  // uses the real Humaeli brand colour (sampled from the app icon/logo)
  // rather than any one role's palette — a role param, if one is ever
  // passed, no longer changes how this screen looks.
  const C = BRAND;
  const buttonGradient = BRAND_GRADIENT;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Same keyboard-avoidance the role Signup screens already use: scrolls
  // only the focused input into view (plus a small gap) instead of
  // reserving the keyboard's full height and revealing everything below —
  // which is what previously dragged the whole card (and its logo) up past
  // the fixed back button. The header and every section below it can now
  // stay full-size and visible at all times.
  // The form scrolls inside the card (like Signup); frameInset is only the
  // part of that form the keyboard actually covers.
  const loginFormFrameRef = useRef(null);
  const [loginFormHeight, setLoginFormHeight] = useState(0);
  const {
    scrollRef,
    frameInset,
    scrollFocusedInputIntoView,
    handleKeyboardAwareScroll,
    handleKeyboardAwareScrollLayout,
  } = useKeyboardAwareScroll({ frameRef: loginFormFrameRef });
  // Password is the last field before the Login button — bringing only the
  // password field into view left the button itself sitting under the
  // keyboard. Focusing password scrolls to this ref instead (see its
  // onFocus below), which brings both into view together since the button
  // sits immediately below the field.
  const loginButtonRef = useRef(null);
  // ...but on a short phone both don't fit above the keyboard: the password
  // field is then kept in view (keepTop) and the button sits just below.
  const passwordFieldRef = useRef(null);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Presentation only — which input is focused, so its border can pick up
  // the role color like every other auth screen already does.
  const [focusedField, setFocusedField] = useState(null);
  
  // Conflict modal states - MATCHING WEB VERSION EXACTLY
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  // The session-conflict card sits right above the keyboard while it is open
  // (OTP entry) and centred on screen otherwise.
  const [conflictKeyboardOpen, setConflictKeyboardOpen] = useState(false);
  useEffect(() => {
    if (!showConflictModal) return undefined;
    const subs = [
      Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setConflictKeyboardOpen(true)),
      Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setConflictKeyboardOpen(false)),
    ];
    return () => { subs.forEach((sub) => sub.remove()); setConflictKeyboardOpen(false); };
  }, [showConflictModal]);
  // Role the server accepted for this email during handleLogin (e.g. 'billing'
  // for clinic staff), reused by the logout-other-devices / OTP step.
  const confirmedRoleRef = useRef('');
  const [conflictOtpResendTimer, setConflictOtpResendTimer] = useState(0);
  const [conflictOtpResending, setConflictOtpResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Forgot Password Modal States
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [fpEmail, setFpEmail] = useState('');
  const [fpLoading, setFpLoading] = useState(false);
  const [fpResending, setFpResending] = useState(false);
  const [fpError, setFpError] = useState('');
  const [fpSuccess, setFpSuccess] = useState('');
  const [fpStep, setFpStep] = useState('email'); // 'email', 'otp', 'reset'
  const [fpOtp, setFpOtp] = useState('');
  const [fpNewPassword, setFpNewPassword] = useState('');
  const [fpConfirmPassword, setFpConfirmPassword] = useState('');
  const [fpShowPassword, setFpShowPassword] = useState(false);
  const [fpShowConfirmPassword, setFpShowConfirmPassword] = useState(false);
  const [fpResendTimer, setFpResendTimer] = useState(60);

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isTablet = windowWidth >= 600;
  const isCompact = windowWidth < 360 || windowHeight < 700;

  // Entrance polish only — same fade/slide/logo-scale pattern used on
  // RoleSelector and the role Signup screens, so Login matches their feel.
  // Colors are untouched; this is purely presentational.
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(22)).current;
  const logoScale = useRef(new Animated.Value(0.9)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: true }),
      Animated.spring(logoScale, { toValue: 1, tension: 60, friction: 9, useNativeDriver: true }),
    ]).start();
  }, []);

  const normalizeRole = (role) => {
    const value = String(role || '').trim().toLowerCase();
    if (!value) return '';
    return value === 'counsellor' ? 'counselor' : value;
  };

  const buildBackendRoleCandidates = (role) => {
    // Always try all known patient/doctor/counselor candidates, regardless of
    // any role hint (route param or
    // a leftover AsyncStorage 'role' from a visit to RoleSelector that never
    // finished signup) — a hint only decides which one is tried first. This
    // is what makes login "auto-detect the account's real role by email":
    // whichever candidate the backend accepts wins, and a stale/irrelevant
    // hint can never make a real account fail to log in.
    if (role === 'doctor') return ['doctor', 'counsellor', 'user'];
    if (role === 'counselor') return ['counsellor', 'doctor', 'user'];
    return ['user', 'doctor', 'counsellor'];
  };

  const resolveSelectedRole = async () => {
    const roleFromRoute = normalizeRole(route?.params?.role);
    const storedRoleRaw = normalizeRole(await AsyncStorage.getItem('role'));
    return roleFromRoute || storedRoleRaw || 'user';
  };

  useEffect(() => {
    loadRememberedUser();
  }, []);



  // Forgot Password OTP resend countdown timer (matches web — 60s)
  useEffect(() => {
    if (fpStep === 'otp' && fpResendTimer > 0) {
      const timer = setInterval(() => {
        setFpResendTimer((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [fpStep, fpResendTimer]);

  useEffect(() => {
    if (!showConflictModal || !otpSent || conflictOtpResendTimer <= 0) return undefined;

    const timer = setInterval(() => {
      setConflictOtpResendTimer((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [showConflictModal, otpSent, conflictOtpResendTimer]);

  const formatOtpTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const getRoleLabel = (role) => {
    const normalized = normalizeRole(role);
    if (normalized === 'doctor') return 'Doctor';
    return normalized === 'counselor' ? 'Consultant' : 'User';
  };

  // Short, professional copy: which account type this is and what to do next.
  const buildRoleMismatchMessage = (actualRole) => {
    if (!actualRole) return 'This account uses a different login type. Please choose the correct role.';
    const actualLabel = getRoleLabel(actualRole);
    const article = /^[AEIOU]/.test(actualLabel) ? 'an' : 'a';
    return `This account is registered as ${article} ${actualLabel}. Please sign in as ${actualLabel}.`;
  };

  const isOneDeviceConflict = (error) => {
    const data = error?.response?.data || {};
    const message = String(data?.message || data?.msg || data?.error || '').toLowerCase();
    const needLogout = data?.needLogout === true || String(data?.needLogout).toLowerCase() === 'true';
    const conflictCode = String(data?.code || '').toLowerCase();

    return Boolean(
      error?.isOneDeviceConflict ||
      (error?.response?.status === 409 && (
        needLogout ||
        conflictCode === 'session_active' ||
        conflictCode === 'one_device_conflict' ||
        message.includes('already login') ||
        message.includes('already logged in') ||
        message.includes('active session') ||
        message.includes('logged in on another device')
      ))
    );
  };

  const showLoginError = (message, title = 'Login failed', duration = 8000) => {
    const safeMessage = String(message || 'Login failed').trim() || 'Login failed';
    setErrorMessage(safeMessage);
    showToast({
      type: 'error',
      title,
      message: safeMessage,
      duration,
      translate: false,
    });
    if (duration > 0) {
      setTimeout(() => {
        setErrorMessage((current) => (current === safeMessage ? '' : current));
      }, duration);
    }
  };

  const continueAfterAuth = async (role, delay = 800) => {
    const destination = routeForAuthRole(role);

    // App Lock PIN is opt-in only — set up voluntarily from Settings
    // (AppLockSettings already does `navigate('PinSetup', { forced: false })`).
    // Login must never force it on someone who hasn't asked for it.
    setTimeout(() => {
      enterAuthenticatedRoute(navigation, 'LocationGate', { destination });
    }, delay);
  };

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation.canGoBack()) return false;
        navigation.replace('Landing');
        return true;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  const loadRememberedUser = async () => {
    try {
      const rememberedUserId = await AsyncStorage.getItem('rememberedUserId');
      if (rememberedUserId) {
        setEmail(rememberedUserId);
        setRememberMe(true);
      }
    } catch (error) {
      console.error('Error loading remembered user:', error);
    }
  };

  const validateEmail = () => {
    if (!email) {
      setErrorMessage(t('auth:enterEmail'));
      return false;
    }
    const emailRegex = /\S+@\S+\.\S+/;
    if (!emailRegex.test(email)) {
      setErrorMessage(t('auth:enterEmail'));
      return false;
    }
    return true;
  };

  const handleLogin = async () => {
    if (!validateEmail()) return;
    if (!password) {
      setErrorMessage(t('auth:enterPassword'));
      return;
    }

    setErrorMessage('');
    setSuccessMessage('');
    setIsLoading(true);

    let selectedRole = '';
    confirmedRoleRef.current = '';
    try {
      const roleFromRoute = normalizeRole(route?.params?.role);
      const storedRoleRaw = normalizeRole(await AsyncStorage.getItem('role'));
      selectedRole = roleFromRoute || storedRoleRaw;
      const roleCandidates = buildBackendRoleCandidates(selectedRole);

      let response;
      for (let index = 0; index < Math.max(roleCandidates.length, 1); index += 1) {
        const candidateRole = roleCandidates[index];
        try {
          response = await axios.post(
            `${API_BASE_URL}/api/auth/login`,
            {
              email,
              password,
              ...(candidateRole ? { role: candidateRole } : {}),
            },
            { withCredentials: true }
          );
          break;
        } catch (error) {
          const responseData = error?.response?.data || {};
          const message = String(responseData?.message || '').toLowerCase();
          const isRoleMismatch =
            responseData?.roleMismatch === true ||
            responseData?.code === 'ROLE_MISMATCH' ||
            error?.response?.status === 403 ||
            message.includes('role mismatch') ||
            message.includes('registered as a counsellor') ||
            message.includes('registered as a counselor') ||
            message.includes('registered as a user') ||
            message.includes('please use counsellor login') ||
            message.includes('please use counselor login') ||
            message.includes('please use user login');
          // Clinic staff (billing, nurse, receptionist, …) aren't among the
          // candidates above. On a mismatch the server names the account's
          // real role, so try that one next instead of failing the login.
          const rawActualRole = String(responseData?.actualRole || '').trim().toLowerCase();
          const actualRole = rawActualRole === 'counselor' ? 'counsellor' : rawActualRole;
          if (isRoleMismatch && actualRole && !roleCandidates.includes(actualRole)) {
            roleCandidates.splice(index + 1, 0, actualRole);
          }
          // Signed in elsewhere: remember which role the server accepted so
          // the logout-other-devices / OTP step sends that role, not 'user'.
          if (error?.response?.status === 409) {
            confirmedRoleRef.current = candidateRole;
            error.isOneDeviceConflict = true;
          }
          const isLastAttempt = index === Math.max(roleCandidates.length, 1) - 1;
          if (!isRoleMismatch || isLastAttempt) {
            throw error;
          }
        }
      }

      // Trust whichever role the backend actually confirmed for this email —
      // that's what "one login, auto-routed by account" means. There's no
      // client-side check against `selectedRole` here on purpose: a leftover
      // role hint (route param or stale AsyncStorage 'role') must never block
      // or misreport a real login.
      const normalizedUserRole = resolveAuthRole(response.data, 'user');
      const isCounselorAccount = isCounselorLikeRole(normalizedUserRole);

      const token = response.data?.accessToken || response.data?.token;
      if (token) {
        await AsyncStorage.setItem('accessToken', token);
        await AsyncStorage.setItem('token', token);
        await saveLoginMethod('password');
      }
      if (response.data?.refreshToken) {
        await AsyncStorage.setItem('refreshToken', response.data.refreshToken);
      }

      await AsyncStorage.setItem('userRole', normalizedUserRole);
      await AsyncStorage.setItem('userType', normalizedUserRole);
      await AsyncStorage.setItem('isAuthenticated', 'true');
      await AsyncStorage.setItem('userEmail', email);
      if (!isCounselorAccount) {
        await AsyncStorage.multiRemove(['counsellorId', 'counselorId']);
      }

      const user = response.data?.user || response.data;
      const storedUser = {
        ...(user || {}),
        role: normalizedUserRole,
        userRole: normalizedUserRole,
        userType: normalizedUserRole,
        email: user?.email || email,
      };
      await AsyncStorage.setItem('userData', JSON.stringify(storedUser));
      if (user) {
        const id = user._id || user.id;
        if (id) {
          await AsyncStorage.setItem('userId', id);
          if (isCounselorAccount) {
            await AsyncStorage.setItem('counsellorId', id);
            await AsyncStorage.setItem('counselorId', id);
          }
        }
      }

      // Remove temporary selected role
      await AsyncStorage.removeItem('role');

      if (rememberMe) {
        await AsyncStorage.setItem('rememberedUserId', email);
      } else {
        await AsyncStorage.removeItem('rememberedUserId');
      }

      // The toast colour follows the role (consultant blue, doctor/staff teal,
      // patient green); the provider's stored role is still the previous
      // session's here, so pass the role that just signed in.
      setToastRole(normalizedUserRole);
      showToast({ type: 'success', title: t('auth:login'), message: t('common:success'), role: normalizedUserRole });

      await socketService.connect().catch(() => {});
      syncPushNotificationToken().catch(error => {
        console.warn('[Push] Token sync after login failed:', error?.message || error);
      });

      // The PIN is device-local, so a new phone has none. Require setup before
      // entering the app, otherwise this first session would be unlocked.
      await continueAfterAuth(normalizedUserRole);
    } catch (err) {
      // CRITICAL: Check for both conditions exactly like web version
      if (isOneDeviceConflict(err)) {
        setShowConflictModal(true);
        setOtpSent(false);
        setOtp('');
        setConflictOtpResendTimer(0);
        setConflictOtpResending(false);
        return;
      }

      const responseData = err?.response?.data || {};
      const responseMessage = String(responseData?.message || '').toLowerCase();
      const isRoleMismatch =
        responseData?.roleMismatch === true ||
        responseData?.code === 'ROLE_MISMATCH' ||
        responseMessage.includes('role mismatch') ||
        responseMessage.includes('registered as a counsellor') ||
        responseMessage.includes('registered as a counselor') ||
        responseMessage.includes('registered as a user');
      const msg = isRoleMismatch
        ? buildRoleMismatchMessage(responseData?.actualRole)
        : err?.response?.data?.message || err?.message || 'Login failed';

      showLoginError(msg, isRoleMismatch ? 'Wrong account type' : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogoutOtherDevices = async () => {
    setLogoutLoading(true);
    setErrorMessage('');

    try {
      const selectedRole = confirmedRoleRef.current || await resolveSelectedRole();
      const response = await postPublicAuthEndpoint('logout-other-devices', {
        email,
        role: selectedRole,
      });

      if (response.data?.success) {
        setOtpSent(true);
        setOtp('');
        setConflictOtpResendTimer(60);
        setSuccessMessage('OTP sent to your email.');
        // Auto-clear success message
        setTimeout(() => setSuccessMessage(''), 3000);
      } else {
        setErrorMessage(response.data?.message || 'Failed to send OTP');
        setTimeout(() => setErrorMessage(''), 3000);
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to send OTP';
      setErrorMessage(msg);
      setTimeout(() => setErrorMessage(''), 3000);
    } finally {
      setLogoutLoading(false);
    }
  };

  const handleResendConflictOtp = async () => {
    if (conflictOtpResending || conflictOtpResendTimer > 0) return;

    setConflictOtpResending(true);
    setErrorMessage('');
    setOtp('');

    try {
      const response = await axios.post(
        `${API_BASE_URL}/api/auth/logout-other-devices`,
        { email },
        { withCredentials: true }
      );

      if (response.data?.success) {
        setConflictOtpResendTimer(60);
        setSuccessMessage('OTP resent to your email.');
        setTimeout(() => setSuccessMessage(''), 3000);
      } else {
        setErrorMessage(response.data?.message || 'Failed to resend OTP');
        setTimeout(() => setErrorMessage(''), 3000);
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to resend OTP';
      setErrorMessage(msg);
      setTimeout(() => setErrorMessage(''), 3000);
    } finally {
      setConflictOtpResending(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otp || otp.length !== 6) {
      setErrorMessage('Please enter a valid 6-digit OTP');
      setTimeout(() => setErrorMessage(''), 3000);
      return;
    }

    setOtpLoading(true);
    setErrorMessage('');

    try {
      const selectedRole = confirmedRoleRef.current || await resolveSelectedRole();
      const response = await postPublicAuthEndpoint('verify-login-otp', {
        email,
        otp,
        logoutOthers: true,
        role: selectedRole,
      });

      const token = response.data?.accessToken || response.data?.token;
      if (token) {
        await AsyncStorage.setItem('accessToken', token);
        await AsyncStorage.setItem('token', token);
        await saveLoginMethod('password');
      }
      if (response.data?.refreshToken) {
        await AsyncStorage.setItem('refreshToken', response.data.refreshToken);
      }

      const resolvedRole = resolveAuthRole(response.data, selectedRole);
      const otpIsCounselor = isCounselorLikeRole(resolvedRole);
      await AsyncStorage.setItem('userRole', resolvedRole);
      await AsyncStorage.setItem('userType', resolvedRole);
      await AsyncStorage.setItem('isAuthenticated', 'true');
      await AsyncStorage.setItem('userEmail', email);
      if (!otpIsCounselor) {
        await AsyncStorage.multiRemove(['counsellorId', 'counselorId']);
      }

      const user = response.data?.user || response.data;
      const storedUser = {
        ...(user || {}),
        role: resolvedRole,
        userRole: resolvedRole,
        userType: resolvedRole,
        email: user?.email || email,
      };
      await AsyncStorage.setItem('userData', JSON.stringify(storedUser));
      if (user) {
        const id = user._id || user.id;
        if (id) {
          await AsyncStorage.setItem('userId', id);
          if (otpIsCounselor) {
            await AsyncStorage.setItem('counsellorId', id);
            await AsyncStorage.setItem('counselorId', id);
          }
        }
      }

      await AsyncStorage.removeItem('role');

      closeConflictModal();
      setSuccessMessage('OTP verified! Redirecting...');

      await socketService.connect().catch(() => {});
      syncPushNotificationToken().catch(error => {
        console.warn('[Push] Token sync after OTP login failed:', error?.message || error);
      });

      const destination = routeForAuthRole(resolvedRole);
      setTimeout(() => {
        enterAuthenticatedRoute(navigation, 'LocationGate', { destination });
      }, 800);
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'OTP verification failed';
      setErrorMessage(msg);
      setTimeout(() => setErrorMessage(''), 3000);
    } finally {
      setOtpLoading(false);
    }
  };

  const closeConflictModal = () => {
    setShowConflictModal(false);
    setOtpSent(false);
    setOtp('');
    setConflictOtpResendTimer(0);
    setConflictOtpResending(false);
  };

  // ========== FORGOT PASSWORD HANDLERS (mirrors web chatbot exactly) ==========

  // STEP 1 — Send OTP (web: ForgotPassword.jsx handleSubmit)
  const handleForgotPasswordSendOTP = async () => {
    setFpError('');

    const cleanEmail = fpEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setFpError('Please enter your email address');
      return;
    }

    if (!/\S+@\S+\.\S+/.test(cleanEmail)) {
      setFpError('Please enter a valid email address');
      return;
    }

    try {
      setFpLoading(true);
      const response = await postPublicAuthEndpoint('send-forgot-password-otp', {
        email: cleanEmail,
      });

      if (isOtpRequestSuccessful(response)) {
        setFpEmail(cleanEmail);
        setFpOtp('');
        setFpResendTimer(60);
        setFpStep('otp');
      } else {
        setFpError(response.data?.message || 'Failed to send OTP');
      }
    } catch (err) {
      setFpError(getApiErrorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setFpLoading(false);
    }
  };

  // STEP 2 — Verify OTP (web: ForgotPasswordOTP.jsx handleVerify)
  const handleForgotPasswordVerifyOTP = async () => {
    setFpError('');

    if (!fpOtp || fpOtp.length !== 6) {
      setFpError('Please enter a valid 6-digit OTP');
      return;
    }

    try {
      setFpLoading(true);
      const response = await postPublicAuthEndpoint('verify-forgot-password-otp', {
        email: fpEmail.trim().toLowerCase(),
        otp: fpOtp,
      });

      if (isOtpVerificationSuccessful(response)) {
        setFpSuccess('OTP verified successfully! Redirecting...');
        setTimeout(() => {
          setFpSuccess('');
          setFpNewPassword('');
          setFpConfirmPassword('');
          setFpStep('reset');
        }, 1200);
      } else {
        setFpError(response.data?.message || 'Invalid OTP');
      }
    } catch (err) {
      setFpError(getApiErrorMessage(err, 'Verification failed. Please try again.'));
    } finally {
      setFpLoading(false);
    }
  };

  // STEP 2 — Resend OTP (web: ForgotPasswordOTP.jsx handleResend)
  const handleForgotPasswordResendOTP = async () => {
    setFpError('');
    try {
      setFpResending(true);
      const response = await postPublicAuthEndpoint('send-forgot-password-otp', {
        email: fpEmail.trim().toLowerCase(),
      });

      if (isOtpRequestSuccessful(response)) {
        setFpResendTimer(60);
      } else {
        setFpError(response.data?.message || 'Failed to resend OTP');
      }
    } catch (err) {
      setFpError(getApiErrorMessage(err, 'Failed to resend OTP. Please try again.'));
    } finally {
      setFpResending(false);
    }
  };

  // STEP 3 — Reset Password (web: ResetPassword.jsx handleSubmit)
  const handleForgotPasswordReset = async () => {
    setFpError('');

    if (!fpNewPassword) {
      setFpError('Please enter a new password');
      return;
    }

    const passwordCheck = validateStrongPassword(fpNewPassword);
    if (!passwordCheck.isValid) {
      setFpError(passwordCheck.message);
      return;
    }

    if (fpNewPassword !== fpConfirmPassword) {
      setFpError('Passwords do not match');
      return;
    }

    try {
      setFpLoading(true);
      const response = await postPublicAuthEndpoint('reset-password', {
        email: fpEmail.trim().toLowerCase(),
        newPassword: fpNewPassword,
        confirmPassword: fpConfirmPassword,
      });

      if (response.data.success) {
        setFpSuccess('Password reset successfully! Redirecting to login...');
        setTimeout(() => {
          closeForgotPasswordModal();
        }, 1500);
      } else {
        setFpError(response.data?.message || 'Failed to reset password');
      }
    } catch (err) {
      setFpError(getApiErrorMessage(err, 'Failed to reset password. Please try again.'));
    } finally {
      setFpLoading(false);
    }
  };

  const closeForgotPasswordModal = () => {
    setShowForgotPasswordModal(false);
    setFpStep('email');
    setFpEmail('');
    setFpOtp('');
    setFpNewPassword('');
    setFpConfirmPassword('');
    setFpError('');
    setFpSuccess('');
    setFpShowPassword(false);
    setFpShowConfirmPassword(false);
    setFpResendTimer(60);
  };

  // Centred on screen like RoleSelector's card (same side padding and width
  // cap), so both auth screens put their card in the same place on every
  // phone. The top and bottom gaps are equal, so the card sits at the true
  // centre, and big enough to always clear the back / language buttons and
  // the bottom navigation bar.
  //
  // The card never moves with the keyboard: the form scrolls inside it
  // (like Signup), so the back button's clearance is never touched.
  const topButtonsBottom = Math.max(insets.top, 12) + 6 + 42 + 10;
  const loginCardPadV = Math.max(topButtonsBottom, insets.bottom + SCROLL_PAD_V);
  const scrollContainerStyle = {
    ...styles.scrollContainer,
    paddingVertical: loginCardPadV,
  };
  // Keeps the whole card on screen on short phones — the form inside then
  // scrolls instead of the card running off the bottom.
  const loginCardMaxHeight = Math.max(280, windowHeight - loginCardPadV * 2);
  // Same width cap as RoleSelector's panel.
  const loginCardStyle = [styles.loginCard, { maxWidth: isTablet ? 460 : 420 }];
  // Match RoleSelector's responsive combined logo exactly.
  const brandLogo = isTablet ? 210 : isCompact ? 155 : 175;

  // Teal/aqua mesh throughout — the closest existing AuthBackground mode to
  // the real logo gradient, and used unconditionally now that Login is one
  // common brand-colored screen rather than something styled per role.
  return (
    <AuthBackground role="doctor" variant="green-white">
    <View style={[styles.container, { backgroundColor: 'transparent' }]}>
      {/* Language — before signing in the choice is saved app-wide; each
          dashboard then applies the account's own saved language, if any. */}
      <View style={[styles.langWrap, { top: Math.max(insets.top, 12) + 6 }]}>
        <LanguageSelector brand={BRAND.primary} triggerStyle={styles.langPill}>
          <Ionicons name="globe-outline" size={17} color={BRAND.primary} />
          <Text style={styles.langText} numberOfLines={1} translate="never">{currentLanguageName}</Text>
          <Ionicons name="chevron-down" size={14} color={BRAND.primary} />
        </LanguageSelector>
      </View>
      <ScrollView
        contentContainerStyle={scrollContainerStyle}
        // Without this the first tap while the keyboard is open only dismisses
        // it, so Login and the footer actions needed two taps.
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        // The form scrolls inside the card (like Signup), not the page.
        scrollEnabled={false}
      >
        <Animated.View style={[loginCardStyle, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          {/* Form Section — floating white card holding the brand header and
              the whole form, so the inputs stay crisp and readable against
              the colored mesh background. */}
          <View style={[styles.formCard, { maxHeight: loginCardMaxHeight }]}>
            {/* Header — combined logo and subtitle, always full-size and
                visible. Keyboard avoidance below only ever scrolls the
                focused input into view, so this never needs to shrink or
                hide to make room, and the back button is never at risk of
                being scrolled past. */}
            <View style={styles.headerSection}>
              <Animated.View
                style={[
                  styles.brandLogoWrap,
                  {
                    width: brandLogo,
                    height: brandLogo * 0.34,
                    transform: [{ scale: logoScale }],
                  },
                ]}
              >
                <Image
                  source={roleSelectorLogo}
                  resizeMode="contain"
                  style={[
                    styles.logoImage,
                    {
                      width: brandLogo,
                      height: brandLogo,
                      top: -brandLogo * 0.33,
                    },
                  ]}
                />
              </Animated.View>
              <Text style={styles.subtitle}>{t('Sign in to continue')}</Text>
            </View>
            {/* Same as Signup: the header stays fixed and the form scrolls
                inside the card. The frame keeps a fixed height, so the
                keyboard padding only grows the scroll content — the card
                itself never moves or resizes when the keyboard opens. */}
            <View
              ref={loginFormFrameRef}
              collapsable={false}
              style={[styles.loginFormFrame, loginFormHeight > 0 && { height: loginFormHeight }]}
            >
              <ScrollView
                ref={scrollRef}
                contentContainerStyle={[
                  styles.loginFormContent,
                  frameInset > 0 && { paddingBottom: LOGIN_FORM_PAD_BOTTOM + frameInset },
                ]}
                onLayout={handleKeyboardAwareScrollLayout}
                onScroll={handleKeyboardAwareScroll}
                onContentSizeChange={(_width, contentHeight) => {
                  if (frameInset > 0) return;
                  const next = Math.ceil(contentHeight);
                  setLoginFormHeight((prev) => (Math.abs(prev - next) > 1 ? next : prev));
                }}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator
              >
                {/* Email Input */}
                <View style={[styles.inputWrapper, focusedField === 'email' && { borderColor: C.primary }]}>
                  <Ionicons
                    name="mail"
                    size={20}
                    color="#263238"
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder={t('auth:enterEmail')}
                    placeholderTextColor="#8B8F8D"
                    value={email}
                    onChangeText={(text) => {
                      setEmail(text);
                      setErrorMessage('');
                    }}
                    onFocus={(event) => {
                      setFocusedField('email');
                      scrollFocusedInputIntoView(event);
                    }}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    editable={!isLoading}
                  />
                </View>

                {/* Password Input */}
                <View ref={passwordFieldRef} collapsable={false} style={[styles.inputWrapper, styles.inputWrapperSpaced, focusedField === 'password' && { borderColor: C.primary }]}>
                  <Ionicons
                    name="lock-closed"
                    size={20}
                    color="#263238"
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={[styles.input, styles.passwordInput]}
                    placeholder={t('auth:enterPassword')}
                    placeholderTextColor="#8B8F8D"
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text);
                      setErrorMessage('');
                    }}
                    onFocus={() => {
                      setFocusedField('password');
                      // Target the Login button, not this field itself — see
                      // the loginButtonRef comment above.
                      const handle = findNodeHandle(loginButtonRef.current);
                      if (handle) scrollFocusedInputIntoView({ target: handle, keepTop: passwordFieldRef.current });
                    }}
                    onBlur={() => setFocusedField(null)}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    editable={!isLoading}
                  />
                  <TouchableOpacity
                    style={styles.eyeIcon}
                    onPress={() => setShowPassword(!showPassword)}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color="#263238"
                    />
                  </TouchableOpacity>
                </View>

                {/* Options */}
                <View style={styles.optionsContainer}>
                  <TouchableOpacity
                    style={styles.checkboxContainer}
                    onPress={() => setRememberMe(!rememberMe)}
                  >
                    <View style={[
                      styles.checkbox,
                      rememberMe && styles.checkboxChecked,
                      rememberMe && { backgroundColor: C.primary, borderColor: C.primary },
                    ]}>
                      {rememberMe && <Text style={styles.checkmark}>✓</Text>}
                    </View>
                    <Text style={styles.checkboxLabel}>{t('Remember me')}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      console.log('FORGOT PASSWORD TAPPED - opening modal');
                      setShowForgotPasswordModal(true);
                    }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    activeOpacity={0.6}
                  >
                    <Text style={[styles.forgotPassword, { color: C.primary }]}>{t('auth:forgotPassword')}</Text>
                  </TouchableOpacity>
                </View>

                {/* Login Button — brand gradient, matching the Humaeli icon's blue. */}
                <TouchableOpacity
                  ref={loginButtonRef}
                  style={[
                    styles.loginButtonWrap,
                    { shadowColor: C.primary },
                    (!email || !password || isLoading) && styles.loginButtonDisabled,
                  ]}
                  onPress={handleLogin}
                  disabled={!email || !password || isLoading}
                  activeOpacity={0.88}
                >
                  <LinearGradient
                    colors={(!email || !password || isLoading) ? ['#cbd1dc', '#b7bfcc'] : buttonGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.loginButton}
                  >
                    {isLoading ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.loginButtonText}>{t('auth:login')}</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                {/* Error Message */}
                {errorMessage ? (
                  <View style={[styles.errorContainer, { marginTop: 16 }]}>
                    <Ionicons name="alert-circle" size={18} color="#DC2626" style={styles.errorIcon} />
                    <Text translate={false} style={styles.errorText}>{errorMessage}</Text>
                  </View>
                ) : null}

                {/* Success Message */}
                {successMessage ? (
                  <View style={styles.successContainer}>
                    <Text style={styles.successText}>{successMessage}</Text>
                  </View>
                ) : null}

                {/* Sign Up Link */}
                <View style={styles.footer}>
                  <Text style={styles.footerText}>{t('auth:dontHaveAccount')} </Text>
                  <TouchableOpacity onPress={() => navigation.navigate('RoleSelector')}>
                    <Text style={[styles.signUpLink, { color: C.primary }]}> {t('auth:signup')}</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        </Animated.View>

        {/* Conflict Resolution Modal - EXACT MATCH TO WEB VERSION */}
        <Modal
          visible={showConflictModal}
          transparent={true}
          animationType="fade"
          statusBarTranslucent
          // Full-screen like the rest of the (edge-to-edge) app. Without it
          // Android shrank the popup window by the keyboard AND the nav bar,
          // leaving an undimmed strip between the card and the keyboard.
          navigationBarTranslucent
          onRequestClose={closeConflictModal}
        >
          {/* KeyboardSafeArea pads the top by the status bar and the bottom by
              the keyboard. Closed: equal gaps keep the card at the true centre
              (clear of the nav bar). Open: the card sits just above the keyboard. */}
          <KeyboardSafeArea
            style={[
              styles.modalOverlay,
              { paddingBottom: conflictKeyboardOpen ? 12 : Math.max(insets.top, insets.bottom) + 8 },
            ]}
          >
            {/* A ScrollView fills the overlay, so the card has to be placed
                inside its content — centring the overlay alone left it at the
                top. It scrolls only when the card doesn't fit. */}
            <KeyboardSafeScroll
              style={styles.cfScroll}
              contentContainerStyle={[styles.cfScrollContent, conflictKeyboardOpen && styles.cfScrollContentKeyboard]}
            >
            <View style={styles.cfCard}>
              <View style={[styles.cfIconWrap, { backgroundColor: C.backgroundTint }]}>
                <Ionicons
                  name={otpSent ? 'mail-open-outline' : 'phone-portrait-outline'}
                  size={28}
                  color={C.primary}
                />
              </View>

              <Text style={styles.cfTitle}>
                {otpSent ? t('Verify it is you') : t('Session Conflict Detected')}
              </Text>
              <Text style={styles.cfText}>
                {otpSent
                  ? 'We sent a 6-digit code to your registered email. Enter it below to sign out your other devices and continue.'
                  : 'You are already logged in on another device. Sign it out to continue on this one.'}
              </Text>

              {/* Step 1: send OTP */}
              {!otpSent && (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleLogoutOtherDevices}
                  disabled={logoutLoading}
                  style={styles.cfBtnWrap}
                >
                  <LinearGradient
                    colors={logoutLoading ? ['#94A3B8', '#94A3B8'] : BRAND_GRADIENT}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.cfBtn}
                  >
                    {logoutLoading ? (
                      <>
                        <ActivityIndicator color="#fff" size="small" />
                        <Text style={styles.cfBtnText}>Sending OTP...</Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="log-out-outline" size={19} color="#fff" />
                        <Text style={styles.cfBtnText}>Logout other devices & send OTP</Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              )}

              {/* Step 2: enter OTP (6 boxes over one hidden input) */}
              {otpSent && (
                <View style={styles.cfOtpSection}>
                  <View style={styles.cfOtpRow}>
                    {[0, 1, 2, 3, 4, 5].map((i) => {
                      const digit = otp[i] || '';
                      const isActive = i === Math.min(otp.length, 5);
                      return (
                        <View
                          key={i}
                          style={[
                            styles.cfOtpBox,
                            digit ? { borderColor: C.primary, backgroundColor: C.backgroundTint } : null,
                            isActive && { borderColor: C.primary, borderWidth: 2 },
                            !!errorMessage && styles.cfOtpBoxError,
                          ]}
                        >
                          <Text style={styles.cfOtpDigit}>{digit}</Text>
                        </View>
                      );
                    })}
                    <TextInput
                      style={styles.cfHiddenInput}
                      value={otp}
                      onChangeText={(text) => {
                        const cleaned = text.replace(/\D/g, '').slice(0, 6);
                        setOtp(cleaned);
                        setErrorMessage('');
                      }}
                      keyboardType="number-pad"
                      maxLength={6}
                      autoFocus
                      caretHidden
                      textContentType="oneTimeCode"
                      autoComplete="sms-otp"
                      accessibilityLabel="Enter the 6-digit OTP"
                    />
                  </View>

                  {!!errorMessage && (
                    <View style={styles.cfErrorRow}>
                      <Ionicons name="alert-circle" size={15} color="#DC2626" />
                      <Text style={styles.cfErrorText}>{errorMessage}</Text>
                    </View>
                  )}

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handleVerifyOtp}
                    disabled={otpLoading || otp.length < 6}
                    style={styles.cfBtnWrap}
                  >
                    <LinearGradient
                      colors={otpLoading || otp.length < 6 ? ['#94A3B8', '#94A3B8'] : BRAND_GRADIENT}
                      start={{ x: 0, y: 0.5 }}
                      end={{ x: 1, y: 0.5 }}
                      style={styles.cfBtn}
                    >
                      {otpLoading ? (
                        <>
                          <ActivityIndicator color="#fff" size="small" />
                          <Text style={styles.cfBtnText}>Verifying...</Text>
                        </>
                      ) : (
                        <Text style={styles.cfBtnText}>{t('Verify OTP')}</Text>
                      )}
                    </LinearGradient>
                  </TouchableOpacity>

                  <View style={styles.otpResendRow}>
                    {conflictOtpResendTimer > 0 ? (
                      <Text style={styles.otpTimerText}>
                        Resend OTP in {formatOtpTimer(conflictOtpResendTimer)}
                      </Text>
                    ) : (
                      <Text style={styles.otpTimerText}>Didn't receive code?</Text>
                    )}
                    <TouchableOpacity
                      onPress={handleResendConflictOtp}
                      disabled={conflictOtpResending || conflictOtpResendTimer > 0}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text
                        style={[
                          styles.otpResendText,
                          { color: C.primary },
                          (conflictOtpResending || conflictOtpResendTimer > 0) && styles.otpResendTextDisabled,
                        ]}
                      >
                        {conflictOtpResending ? 'Sending...' : 'Resend OTP'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <TouchableOpacity onPress={closeConflictModal} style={styles.modalCancelButton}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
            </KeyboardSafeScroll>
          </KeyboardSafeArea>
        </Modal>

        {/* ========== FORGOT PASSWORD MODAL ========== */}
        <Modal
          visible={showForgotPasswordModal}
          transparent={true}
          animationType="slide"
          onRequestClose={closeForgotPasswordModal}
        >
          {/* Safe area on top: with the keyboard open the sheet grows/scrolls
              up, but must stop below the status bar (time / battery icons). */}
          <KeyboardSafeArea
            style={[
              styles.fpModalOverlay,
              { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0) + 8 },
            ]}
          >
            <KeyboardSafeScroll
              contentContainerStyle={[
                styles.fpModalScroll,
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <View style={[styles.fpModalContent, { paddingBottom: Math.max(insets.bottom, 36) }]}>
                {/* Close Button */}
                <TouchableOpacity
                  style={styles.fpCloseBtn}
                  onPress={closeForgotPasswordModal}
                >
                  <Text style={styles.fpCloseBtnText}>×</Text>
                </TouchableOpacity>

                {/* ===== STEP 1: EMAIL ===== */}
                {fpStep === 'email' && (
                  <View style={styles.fpStep}>
                    <View style={[styles.fpIconWrap, { backgroundColor: C.secondaryTint }]}>
                      <Text style={styles.fpIcon}>✉️</Text>
                    </View>
                    <Text style={styles.fpTitle}>{t('Forgot Password')}</Text>
                    <Text style={styles.fpSubtitle}>
                      Enter your registered email to receive a password reset OTP
                    </Text>

                    {fpError ? <Text style={styles.fpError}>⚠️ {fpError}</Text> : null}

                    <Text style={styles.fpLabel}>{t('Email Address *')}</Text>
                    <TextInput
                      style={styles.fpInput}
                      placeholder={t('Enter your registered email')}
                      placeholderTextColor="#94a3b8"
                      value={fpEmail}
                      onChangeText={(text) => {
                        setFpEmail(text);
                        setFpError('');
                      }}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      editable={!fpLoading}

                    />

                    <TouchableOpacity
                      style={[styles.fpButton, { backgroundColor: C.primary, shadowColor: C.primary }, fpLoading && styles.fpButtonDisabled]}
                      onPress={handleForgotPasswordSendOTP}
                      disabled={fpLoading}
                    >
                      <Text style={styles.fpButtonText}>
                        {fpLoading ? t('Sending OTP...') : t('Send Reset OTP')}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.fpFooter}>
                      <Text style={styles.fpFooterText}>{t('Remember your password?')}</Text>
                      <TouchableOpacity onPress={closeForgotPasswordModal}>
                        <Text style={[styles.fpFooterLink, { color: C.primary }]}>{t('Back to Login')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* ===== STEP 2: OTP VERIFICATION ===== */}
                {fpStep === 'otp' && (
                  <View style={styles.fpStep}>
                    <View style={[styles.fpIconWrap, { backgroundColor: C.secondaryTint }]}>
                      <Text style={styles.fpIcon}>✉️</Text>
                    </View>
                    <Text style={styles.fpTitle}>{t('Verify OTP')}</Text>
                    <Text style={styles.fpSubtitle}>{t('Enter the 6-digit code sent to')}</Text>
                    <Text style={[styles.fpEmailDisplay, { color: C.primary }]}>{fpEmail}</Text>

                    {fpError ? <Text style={styles.fpError}>⚠️ {fpError}</Text> : null}
                    {fpSuccess ? <Text style={styles.fpSuccess}>✓ {fpSuccess}</Text> : null}

                    <Text style={styles.fpLabel}>{t('OTP Code *')}</Text>
                    <TextInput
                      style={[styles.fpInput, styles.fpOtpInput]}
                      placeholder={t('000000')}
                      placeholderTextColor="#cbd5e1"
                      value={fpOtp}
                      onChangeText={(text) => {
                        setFpOtp(text.replace(/[^0-9]/g, '').slice(0, 6));
                        setFpError('');
                      }}
                      keyboardType="number-pad"
                      maxLength={6}
                      editable={!fpLoading && !fpSuccess}

                    />

                    <TouchableOpacity
                      style={[styles.fpButton, { backgroundColor: C.primary, shadowColor: C.primary }, (fpLoading || !fpOtp) && styles.fpButtonDisabled]}
                      onPress={handleForgotPasswordVerifyOTP}
                      disabled={!!(fpLoading || fpSuccess || !fpOtp)}
                    >
                      <Text style={styles.fpButtonText}>
                        {fpLoading ? 'Verifying...' : 'Verify OTP'}
                      </Text>
                    </TouchableOpacity>

                    {/* Resend OTP with 60s timer (matches web) */}
                    <TouchableOpacity
                      style={styles.fpResendBtn}
                      onPress={handleForgotPasswordResendOTP}
                      disabled={!!(fpResending || fpResendTimer > 0 || fpSuccess)}
                    >
                      <Text
                        style={[
                          styles.fpResendText,
                          { color: C.primary },
                          (fpResendTimer > 0 || fpResending) && styles.fpResendTextDisabled,
                        ]}
                      >
                        {fpResending
                          ? 'Sending...'
                          : fpResendTimer > 0
                          ? `Resend in ${fpResendTimer}s`
                          : 'Resend OTP'}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.fpFooter}>
                      <Text style={styles.fpFooterText}>{t('Wrong email?')}</Text>
                      <TouchableOpacity onPress={() => { setFpStep('email'); setFpError(''); }}>
                        <Text style={[styles.fpFooterLink, { color: C.primary }]}>{t('Go back')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* ===== STEP 3: RESET PASSWORD ===== */}
                {fpStep === 'reset' && (
                  <View style={styles.fpStep}>
                    <View style={[styles.fpIconWrap, { backgroundColor: C.secondaryTint }]}>
                      <Text style={styles.fpIcon}>🔒</Text>
                    </View>
                    <Text style={styles.fpTitle}>{t('Reset Password')}</Text>
                    <Text style={styles.fpSubtitle}>{t('Create a new password for your account')}</Text>
                    <Text style={[styles.fpEmailDisplay, { color: C.primary }]}>{fpEmail}</Text>

                    {fpError ? <Text style={styles.fpError}>⚠️ {fpError}</Text> : null}
                    {fpSuccess ? <Text style={styles.fpSuccess}>✓ {fpSuccess}</Text> : null}

                    {/* New Password */}
                    <Text style={styles.fpLabel}>{t('New Password *')}</Text>
                    <View style={styles.fpPasswordWrapper}>
                      <TextInput
                        style={styles.fpPasswordInput}
                        placeholder={t('Enter new password')}
                        placeholderTextColor="#94a3b8"
                        value={fpNewPassword}
                        onChangeText={(text) => {
                          setFpNewPassword(text);
                          setFpError('');
                        }}
                        secureTextEntry={!fpShowPassword}
                        editable={!fpLoading && !fpSuccess}

                      />
                      <TouchableOpacity
                        style={styles.fpEyeBtn}
                        onPress={() => setFpShowPassword(!fpShowPassword)}
                        accessibilityRole="button"
                        accessibilityLabel={fpShowPassword ? 'Hide password' : 'Show password'}
	                      >
	                        <Ionicons
	                          name={fpShowPassword ? 'eye-off-outline' : 'eye-outline'}
	                          size={22}
	                          color="#64748b"
	                        />
	                      </TouchableOpacity>
	                    </View>
	                    <Text style={styles.fpPasswordHint}>{t(STRONG_PASSWORD_HINT)}</Text>
	                    <PasswordRequirementChecklist password={fpNewPassword} style={styles.fpPasswordChecklist} />

	                    {/* Confirm Password */}
                    <Text style={styles.fpLabel}>{t('Confirm Password *')}</Text>
                    <View style={styles.fpPasswordWrapper}>
                      <TextInput
                        style={styles.fpPasswordInput}
                        placeholder={t('Confirm new password')}
                        placeholderTextColor="#94a3b8"
                        value={fpConfirmPassword}
                        onChangeText={(text) => {
                          setFpConfirmPassword(text);
                          setFpError('');
                        }}
                        secureTextEntry={!fpShowConfirmPassword}
                        editable={!fpLoading && !fpSuccess}

                      />
                      <TouchableOpacity
                        style={styles.fpEyeBtn}
                        onPress={() => setFpShowConfirmPassword(!fpShowConfirmPassword)}
                        accessibilityRole="button"
                        accessibilityLabel={fpShowConfirmPassword ? 'Hide password' : 'Show password'}
                      >
                        <Ionicons
                          name={fpShowConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={22}
                          color="#64748b"
                        />
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                      style={[styles.fpButton, { backgroundColor: C.primary, shadowColor: C.primary }, (fpLoading || fpSuccess) && styles.fpButtonDisabled]}
                      onPress={handleForgotPasswordReset}
                      disabled={!!(fpLoading || fpSuccess)}
                    >
                      <Text style={styles.fpButtonText}>
                        {fpLoading ? t('Resetting Password...') : t('Reset Password')}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.fpFooter}>
                      <Text style={styles.fpFooterText}>{t('Remember your password?')}</Text>
                      <TouchableOpacity onPress={closeForgotPasswordModal}>
                        <Text style={[styles.fpFooterLink, { color: C.primary }]}>{t('Back to Login')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            </KeyboardSafeScroll>
          </KeyboardSafeArea>
        </Modal>
      </ScrollView>
    </View>
    </AuthBackground>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    // Same side gutter as RoleSelector.
    paddingHorizontal: 24,
    // Keeps the card off the keyboard edge once the viewport shrinks, and gives
    // it room to scroll instead of sitting flush against the top/bottom.
    paddingVertical: SCROLL_PAD_V,
  },
  // No background/border/shadow of its own anymore — the pills and button
  // each carry their own shadow, so the group floats on the mesh instead of
  // sitting inside a boxed card.
  loginCard: {
    width: '100%',
    alignSelf: 'center',
  },
  headerSection: {
    alignItems: 'center',
    marginBottom: 16,
  },
  // Crops the transparent square asset to its visible horizontal artwork.
  brandLogoWrap: {
    alignItems: 'center',
    overflow: 'hidden',
    marginBottom: 14,
  },
  logoImage: {
    position: 'absolute',
    left: 0,
    alignSelf: 'center',
  },
  langWrap: {
    position: 'absolute',
    right: 16,
    zIndex: 100,
  },
  langPill: {
    height: 42,
    maxWidth: 170,
    paddingHorizontal: 13,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(15,138,157,0.25)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langText: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#5b6472',
    textAlign: 'center',
    lineHeight: 19,
  },
  // Floating white card that holds the whole form — gives the screen a
  // professional, grounded focal point against the colored mesh backdrop.
  // A crisp hairline border plus a stronger, tighter shadow keeps its edge
  // well-defined against the light blue mesh (a soft shadow alone all but
  // disappeared against that background).
  formCard: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.06)',
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 18,
    shadowColor: '#0b1e4d',
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 5,
  },
  // Scroll area for the form inside the card. Pulled out to the card's edges
  // (content padded back in) so input focus glows aren't clipped at the sides.
  loginFormFrame: {
    flexShrink: 1,
    minHeight: 0,
    marginHorizontal: -22,
  },
  loginFormContent: {
    paddingHorizontal: 22,
    paddingTop: 4,
    paddingBottom: LOGIN_FORM_PAD_BOTTOM,
  },
  // Soft pill inputs living inside the card — subtle border by default,
  // brand-colored glow on focus for a premium feel.
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderWidth: 1,
    borderColor: '#006B2C',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    paddingLeft: 14,
  },
  inputWrapperSpaced: {
    marginTop: 12,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    paddingVertical: 13,
    paddingRight: 16,
    fontSize: 15,
    fontWeight: '400',
    color: '#263238',
  },
  passwordInput: {
    paddingRight: 44,
  },
  eyeIcon: {
    padding: 10,
    position: 'absolute',
    right: 8,
  },
  optionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // Breathing room from the password pill above — without this the row sat
    // flush against it, making "Remember me" look glued to the field.
    marginTop: 16,
    marginBottom: 18,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderWidth: 2,
    // Neutral by default (only the role color, via C.primary, when checked) —
    // avoids a hardcoded blue clashing with a green/user-themed login.
    borderColor: '#cbd5e1',
    borderRadius: 5,
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#007AFF',
  },
  checkmark: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  checkboxLabel: {
    fontSize: 14,
    color: '#64748b',
  },
  forgotPassword: {
    fontSize: 14,
    fontWeight: '700',
    color: '#007AFF',
  },
  // Outer wrapper carries the colored glow shadow (color set inline via
  // C.primary); the gradient fill lives on the inner LinearGradient below so
  // the rounded corners clip the gradient cleanly on both platforms.
  loginButtonWrap: {
    borderRadius: 6,
    marginTop: 4,
    marginBottom: 14,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.32,
    shadowRadius: 16,
    elevation: 6,
  },
  loginButton: {
    minHeight: 56,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginButtonDisabled: {
    shadowOpacity: 0,
    elevation: 0,
  },
  loginButtonText: {
    color: '#fff',
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderLeftWidth: 3,
    borderLeftColor: '#DC2626',
  },
  errorIcon: {
    marginTop: 1,
    marginRight: 8,
  },
  errorText: {
    flex: 1,
    color: '#991B1B',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
  },
  successContainer: {
    backgroundColor: '#e8f5e9',
    padding: 14,
    borderRadius: 12,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#c8e6c9',
  },
  successText: {
    color: '#2e7d32',
    fontSize: 14,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 14,
  },
  footerText: {
    fontSize: 14,
    color: '#666',
  },
  signUpLink: {
    fontSize: 14,
    color: '#007AFF',
    fontWeight: 'bold',
  },
  cfScroll: { width: '100%' },
  cfScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 24,
  },
  cfScrollContentKeyboard: { justifyContent: 'flex-end', paddingVertical: 0 },
  cfCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 14,
    width: '90%',
    maxWidth: 400,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 12,
  },
  cfIconWrap: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  cfTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  cfText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 20,
  },
  cfBtnWrap: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
  },
  cfBtn: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  cfBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  cfOtpSection: {
    width: '100%',
  },
  cfOtpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },
  cfOtpBox: {
    flex: 1,
    height: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#DDE3EA',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cfOtpBoxError: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  cfOtpDigit: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  cfHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
    // A faint copy of the typed digits still showed over the first box.
    fontSize: 1,
  },
  cfErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 12,
  },
  cfErrorText: {
    flexShrink: 1,
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 25,
    width: '85%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 10,
    textAlign: 'center',
  },
  modalText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 20,
    textAlign: 'center',
  },
  modalButton: {
    backgroundColor: '#007AFF',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  modalButtonDisabled: {
    backgroundColor: '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  verifyButton: {
    backgroundColor: '#4CAF50',
  },
  otpSection: {
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 15,
  },
  otpLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  otpInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    textAlign: 'center',
    letterSpacing: 2,
    marginBottom: 12,
  },
  otpResendRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  otpTimerText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  otpResendText: {
    fontSize: 13,
    fontWeight: '900',
  },
  otpResendTextDisabled: {
    color: '#94A3B8',
  },
  modalCancelButton: {
    width: '100%',
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  modalCancelText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '700',
  },
  buttonLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ========== FORGOT PASSWORD MODAL STYLES ==========
  fpModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  fpModalScroll: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  fpModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 36,
  },
  fpCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f0f0f0',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-end',
    marginBottom: 8,
  },
  fpCloseBtnText: {
    fontSize: 28,
    color: '#666',
    fontWeight: '300',
    lineHeight: 30,
  },
  fpStep: {
    paddingBottom: 10,
    alignItems: 'center',
  },
  fpIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#f0f4ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  fpIcon: {
    fontSize: 32,
  },
  fpTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#081625',
    marginBottom: 8,
    textAlign: 'center',
  },
  fpSubtitle: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 6,
    textAlign: 'center',
    lineHeight: 20,
  },
  fpEmailDisplay: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2c50cd',
    marginBottom: 16,
    textAlign: 'center',
  },
  fpError: {
    color: '#dc2626',
    backgroundColor: '#fef2f2',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#ef4444',
    fontSize: 13,
    fontWeight: '500',
    alignSelf: 'stretch',
  },
  fpSuccess: {
    color: '#16a34a',
    backgroundColor: '#f0fdf4',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#22c55e',
    fontSize: 13,
    fontWeight: '500',
    alignSelf: 'stretch',
  },
  fpLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  fpInput: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    marginBottom: 16,
    color: '#1e293b',
    backgroundColor: '#f8fafc',
    alignSelf: 'stretch',
  },
  fpOtpInput: {
    textAlign: 'center',
    fontSize: 24,
    letterSpacing: 8,
    fontWeight: '700',
  },
  fpPasswordWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    marginBottom: 6,
    alignSelf: 'stretch',
  },
  fpPasswordInput: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    color: '#1e293b',
  },
  fpEyeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fpPasswordHint: {
    alignSelf: 'stretch',
    color: '#64748b',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 4,
  },
  fpPasswordChecklist: {
    alignSelf: 'stretch',
    marginBottom: 10,
  },
  fpButton: {
    backgroundColor: '#2c50cd',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 12,
    alignSelf: 'stretch',
    elevation: 2,
    shadowColor: '#2c50cd',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  fpButtonDisabled: {
    opacity: 0.6,
  },
  fpButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  fpResendBtn: {
    paddingVertical: 8,
    marginBottom: 8,
  },
  fpResendText: {
    color: '#2c50cd',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  fpResendTextDisabled: {
    color: '#94a3b8',
  },
  fpFooter: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  fpFooterText: {
    fontSize: 14,
    color: '#64748b',
  },
  fpFooterLink: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c50cd',
    marginLeft: 4,
  },
});

export default Login;
