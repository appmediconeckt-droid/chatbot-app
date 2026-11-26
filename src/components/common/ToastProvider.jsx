import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import Text from '../TranslatedText';
import { translatePhrase } from '../../hooks/useSmartT';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import LinearGradient from 'react-native-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CLINICIAN, CLINICIAN_GRADIENT, DOCTOR_GRADIENT } from '../../theme/palette';
import { normalizeRole } from '../../features/roles/utils/normalizeRole';

const ToastContext = createContext(null);
// Where the toast is drawn. A React Native <Modal> is its own window above the
// app, so a toast drawn at the app root sits behind any open popup. A popup
// that can raise toasts (e.g. a form whose validation uses Alert.alert) puts a
// <ToastHost /> inside itself; while it is mounted the toast is drawn there.
const ToastHostContext = createContext(null);
let toastHostSeq = 0;

const TOAST_THEME = {
  success: {
    accent: "#16a34a",
    bg: "#f0fdf4",
    border: "#bbf7d0",
    title: "Success",
    icon: "OK",
  },
  error: {
    accent: "#dc2626",
    bg: "#fef2f2",
    border: "#fecaca",
    title: "Something went wrong",
    icon: "!",
  },
  info: {
    accent: "#0284c7",
    bg: "#f0f9ff",
    border: "#bae6fd",
    title: "Info",
    icon: "i",
  },
  warning: {
    accent: "#d97706",
    bg: "#fffbeb",
    border: "#fde68a",
    title: "Warning",
    icon: "!",
  },
};

const isConsultantRole = (role) => {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'counselor' || normalized === 'counsellor' || normalized === 'consultant';
};

// Doctor and clinic staff/admin roles: everything that is neither a patient
// nor a consultant. They get the doctor dashboard's teal.
const isClinicianRole = (role) => {
  const normalized = normalizeRole(role);
  return Boolean(normalized) && normalized !== 'user' && !isConsultantRole(role) && normalized !== 'counselor';
};

const applyRoleTheme = (toast, role) => {
  const activeRole = toast?.role || role;
  // Errors stay red on the doctor side so a failure is never missed.
  if (isClinicianRole(activeRole) && toast?.type !== 'error') {
    return {
      ...toast,
      accent: toast?.accent || '#FFFFFF',
      border: toast?.border || CLINICIAN.gradientTo,
      gradientColors: toast?.gradientColors || CLINICIAN_GRADIENT,
      iconBg: toast?.iconBg || 'rgba(255,255,255,0.2)',
      titleColor: toast?.titleColor || '#FFFFFF',
      messageColor: toast?.messageColor || '#E6FFFA',
    };
  }
  if (!isConsultantRole(activeRole)) return toast;

  return {
    ...toast,
    accent: toast?.accent || '#FFFFFF',
    border: toast?.border || DOCTOR_GRADIENT[1],
    gradientColors: toast?.gradientColors || DOCTOR_GRADIENT,
    iconBg: toast?.iconBg || 'rgba(255,255,255,0.18)',
    titleColor: toast?.titleColor || '#FFFFFF',
    messageColor: toast?.messageColor || '#EAF4FF',
  };
};

function ToastViewport({ toast, onHide, topOffset, role }) {
  const anim = useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (!toast) return undefined;

    Animated.timing(anim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    const duration = Math.max(1500, toast.duration || 3200);
    const timer = setTimeout(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(onHide);
    }, duration);

    return () => clearTimeout(timer);
  }, [anim, onHide, toast]);

  if (!toast) return null;

  const themedToast = applyRoleTheme(toast, role);
  const baseConfig = TOAST_THEME[themedToast.type] || TOAST_THEME.info;
  const config = {
    ...baseConfig,
    accent: themedToast.accent || baseConfig.accent,
    bg: themedToast.bg || baseConfig.bg,
    border: themedToast.border || baseConfig.border,
    icon: themedToast.icon || baseConfig.icon,
    gradientColors: themedToast.gradientColors,
    iconBg: themedToast.iconBg,
    titleColor: themedToast.titleColor,
    messageColor: themedToast.messageColor,
  };
  const Surface = config.gradientColors ? LinearGradient : View;
  const surfaceProps = config.gradientColors
    ? { colors: config.gradientColors, start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } }
    : {};
  const titleColor = config.titleColor || config.accent;
  const messageColor = config.messageColor || "#0f172a";
  const iconBg = config.iconBg || config.accent;
  const message = String(themedToast.message || "");
  const isLongMessage = message.length > 86;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        {
          top: topOffset,
          opacity: anim,
          transform: [
            {
              translateY: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [-16, 0],
              }),
            },
            {
              scale: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [0.98, 1],
              }),
            },
          ],
        },
      ]}
    >
      <Pressable onPress={onHide} style={styles.cardWrap}>
        <Surface
          {...surfaceProps}
          style={[
            styles.card,
            isLongMessage && styles.cardMultiline,
            {
              backgroundColor: config.gradientColors ? undefined : config.bg,
              borderColor: config.border,
            },
          ]}
        >
          <View style={[styles.leadingIcon, isLongMessage && styles.leadingIconMultiline, { backgroundColor: iconBg }]}>
            <Text translate={themedToast.translate !== false} style={styles.leadingIconText}>{config.icon}</Text>
          </View>

          <View style={styles.content}>
            <Text translate={themedToast.translate !== false} style={[styles.title, { color: titleColor }]} numberOfLines={2}>
              {themedToast.title || config.title}
            </Text>
            <Text translate={themedToast.translate !== false} style={[styles.message, { color: messageColor }]} numberOfLines={isLongMessage ? 6 : 3}>
              {message}
            </Text>
          </View>

          <View style={[styles.sideAccent, { backgroundColor: config.accent }]} />
        </Surface>
      </Pressable>
    </Animated.View>
  );
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const [toastRole, setToastRole] = useState(null);
  const insets = useSafeAreaInsets();
  // Mounted <ToastHost>s, newest last; the newest one draws the toast.
  const [hosts, setHosts] = useState([]);
  const registerHost = useCallback((id) => setHosts((list) => [...list, id]), []);
  const unregisterHost = useCallback((id) => setHosts((list) => list.filter((x) => x !== id)), []);

  const hideToast = useCallback(() => {
    setToast(null);
  }, []);

  const refreshStoredRole = useCallback(async () => {
    try {
      const role = await AsyncStorage.getItem('userRole');
      setToastRole(role);
    } catch (_) {
      setToastRole(null);
    }
  }, []);

  const showToast = useCallback((payload, typeOrOptions) => {
    if (typeof payload === "string") {
      const options = typeof typeOrOptions === "object" && typeOrOptions !== null ? typeOrOptions : {};
      setToast({
        message: payload,
        type: typeof typeOrOptions === "string" ? typeOrOptions : options.type || "info",
        title: options.title,
        duration: options.duration,
        translate: options.translate,
      });
      return;
    }

    setToast({
      message: payload?.message || "",
      title: payload?.title,
      type: payload?.type || "info",
      duration: payload?.duration,
      accent: payload?.accent,
      bg: payload?.bg,
      border: payload?.border,
      icon: payload?.icon,
      gradientColors: payload?.gradientColors,
      iconBg: payload?.iconBg,
      titleColor: payload?.titleColor,
      messageColor: payload?.messageColor,
      role: payload?.role,
      translate: payload?.translate,
    });
  }, []);

  const api = useMemo(
    () => ({ showToast, hideToast, setToastRole }),
    [hideToast, showToast, setToastRole],
  );

  React.useEffect(() => {
    refreshStoredRole();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshStoredRole();
    });
    return () => subscription.remove();
  }, [refreshStoredRole]);

  React.useEffect(() => {
    const originalAlert = Alert.alert;

    const inferToastType = (title = "", message = "") => {
      const sample = `${title} ${message}`.toLowerCase();
      if (/error|failed|denied|invalid|unauthor|unable/.test(sample)) return "error";
      if (/success|sent|done|completed|accepted|saved/.test(sample)) return "success";
      if (/warning|required|pending|wait|expired/.test(sample)) return "warning";
      return "info";
    };

    Alert.alert = (title, message, buttons, options) => {
      const hasActionButtons = Array.isArray(buttons) && buttons.length > 1;

      // Keep true confirmation dialogs native because they require actions;
      // their text goes through the app dictionary like every screen.
      if (hasActionButtons) {
        return originalAlert(
          translatePhrase(title),
          translatePhrase(message),
          buttons.map((button) => (button?.text ? { ...button, text: translatePhrase(button.text) } : button)),
          options,
        );
      }

      const titleText = typeof title === "string" ? title.trim() : "";
      const messageText = typeof message === "string" ? message.trim() : "";

      setToast({
        message: messageText || titleText || "Notification",
        title: messageText ? titleText || undefined : undefined,
        type: inferToastType(titleText, messageText),
      });
    };

    return () => {
      Alert.alert = originalAlert;
    };
  }, [toastRole]);

  const topOffset = Math.max(10, insets.top + 6);
  const hostValue = useMemo(
    () => ({
      toast, hideToast, topOffset, role: toastRole,
      topHostId: hosts[hosts.length - 1] || null,
      registerHost, unregisterHost,
    }),
    [toast, hideToast, topOffset, toastRole, hosts, registerHost, unregisterHost],
  );

  return (
    <ToastContext.Provider value={api}>
      <ToastHostContext.Provider value={hostValue}>
        {children}
        {hosts.length === 0 && (
          <ToastViewport toast={toast} onHide={hideToast} topOffset={topOffset} role={toastRole} />
        )}
      </ToastHostContext.Provider>
    </ToastContext.Provider>
  );
}

// Put inside a <Modal>'s root view (as its last child) so toasts and
// Alert.alert messages show on top of that popup instead of behind it.
export function ToastHost({ topOffset }) {
  const ctx = useContext(ToastHostContext);
  const idRef = useRef(null);
  if (!idRef.current) {
    toastHostSeq += 1;
    idRef.current = `toast-host-${toastHostSeq}`;
  }
  const register = ctx?.registerHost;
  const unregister = ctx?.unregisterHost;
  React.useEffect(() => {
    if (!register || !unregister) return undefined;
    const id = idRef.current;
    register(id);
    return () => unregister(id);
  }, [register, unregister]);

  if (!ctx || ctx.topHostId !== idRef.current) return null;
  return (
    <ToastViewport
      toast={ctx.toast}
      onHide={ctx.hideToast}
      topOffset={topOffset ?? ctx.topOffset}
      role={ctx.role}
    />
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return ctx;
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    left: 12,
    right: 12,
    zIndex: 9999,
  },
  cardWrap: {
    borderRadius: 18,
    overflow: "hidden",
  },
  card: {
    minHeight: 72,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingLeft: 10,
    paddingRight: 14,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 8,
  },
  cardMultiline: {
    alignItems: "flex-start",
    paddingVertical: 14,
  },
  leadingIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  leadingIconMultiline: {
    marginTop: 2,
  },
  leadingIconText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
  },
  content: {
    flex: 1,
    flexShrink: 1,
    paddingRight: 10,
  },
  title: {
    fontSize: 13,
    fontWeight: "800",
    marginBottom: 2,
    lineHeight: 17,
  },
  message: {
    color: "#0f172a",
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
    flexShrink: 1,
  },
  sideAccent: {
    width: 4,
    alignSelf: "stretch",
    borderRadius: 999,
  },
});
