import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Modal,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
} from "react-native";
import TextInput from './TranslatedTextInput';
import Text from './TranslatedText';
import LinearGradient from "react-native-linear-gradient";
import Ionicons from "react-native-vector-icons/Ionicons";
import StarRating from "./StarRating";
import { toImageUri } from '../utils/imageUri';
import useLanguageRender from '../hooks/useLanguageRender';
import { KeyboardSheetOverlay } from './common/KeyboardSheet';

// Short helper labels shown under the stars to make the choice feel rewarding.
const STAR_LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];
const REVIEW_MAX = 500;
// The thank-you screen closes itself after this long (Done closes it sooner).
const SUCCESS_AUTO_CLOSE_MS = 4000;

// Same gradient and direction as the wallet balance card - this modal only ever
// renders on the user side (RatingPrompt is mounted in UserDashboard).
const GREEN_GRADIENT = ["#006B2C", "#01CE54"];
const GREEN_GRADIENT_MUTED = ["#A8C9B5", "#C4E3D0"];
const GRADIENT_START = { x: 0, y: 0.5 };
const GRADIENT_END = { x: 1, y: 0.5 };

/**
 * RatingModal
 *
 * Eligibility-driven rating popup. Lets the user pick 1-5 stars and leave an
 * optional review. Three actions:
 *   - Submit rating        → onSubmit({ rating, review })
 *   - Remind me later      → onRemindLater()    (backend hides for 7 days)
 *   - Never ask again      → onNeverAskAgain()   (backend hides permanently)
 *
 * The parent should pass a fresh `key` per open so star/review reset.
 *
 * Props:
 *   visible          bool
 *   counselorName    string
 *   counselorPhoto   string|null
 *   submitting       bool
 *   success          bool      show the thank-you screen after submit
 *   onSubmit         ({ rating, review }) => void
 *   onRemindLater    () => void
 *   onNeverAskAgain  () => void
 *   onClose          () => void   (X / back = remind later by default)
 *   onDone           () => void   closes the thank-you screen (Done, back, or
 *                                  by itself after a few seconds)
 *   professionalType 'consultant' | 'doctor' | 'clinic'   (title wording)
 *   error            string    shown above Submit (e.g. the server refused)
 * Remind later / Never ask again only show when their handlers are passed —
 * the doctor rating (web MyAppointments "Rate Doctor") has neither.
 */
const RatingModal = ({
  visible,
  counselorName = "your consultant",
  counselorPhoto,
  submitting = false,
  success = false,
  onSubmit,
  onRemindLater,
  onNeverAskAgain,
  onClose,
  onDone,
  professionalType = "consultant",
  error = "",
}) => {
  const { t } = useLanguageRender();
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");
  const [reviewFocused, setReviewFocused] = useState(false);
  const isClinic = professionalType === "clinic";

  // Resolve once: the raw value may be a Cloudinary object with no usable URL,
  // in which case we must fall through to the initials avatar.
  const photoUri = isClinic ? null : toImageUri(counselorPhoto);

  const initials = (counselorName || "C")
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const busy = submitting;

  const handleSubmit = () => {
    if (rating < 1 || busy) return;
    onSubmit?.({ rating, review });
  };

  const handleBack = () => {
    if (busy) return;
    if (success) onDone?.();
    else onClose?.();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleBack}
    >
      {/* Lifts the dialog above the keyboard (edge-to-edge modals don't resize). */}
        <KeyboardSheetOverlay style={styles.overlay}>
        <View style={styles.card}>
          {success ? (
            <ThankYou
              t={t}
              rating={rating}
              review={review.trim()}
              name={counselorName}
              isClinic={isClinic}
              onDone={onDone}
            />
          ) : (
            <>
              {/* Close = remind later */}
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => !busy && onClose?.()}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel={t('Close')}
              >
                <Ionicons name="close" size={22} color="#9AA5B1" />
              </TouchableOpacity>

              {/* Avatar (a clinic has no photo: its building icon instead) */}
              <View style={styles.avatarWrap}>
                {photoUri ? (
                  <Image source={{ uri: photoUri }} style={styles.avatar} />
                ) : (
                  <LinearGradient
                    colors={GREEN_GRADIENT}
                    start={GRADIENT_START}
                    end={GRADIENT_END}
                    style={[styles.avatar, styles.avatarFallback]}
                  >
                    {isClinic ? (
                      <Ionicons name="business" size={28} color="#fff" />
                    ) : (
                      <Text style={styles.avatarText}>{initials}</Text>
                    )}
                  </LinearGradient>
                )}
              </View>

              <Text style={styles.title}>
                {isClinic
                  ? t('Rate the clinic')
                  : professionalType === "doctor" ? t('Rate your doctor') : t('Rate your consultant')}
              </Text>
              <Text style={styles.subtitle}>
                How was your experience with{" "}
                <Text style={styles.counselorName}>{counselorName}</Text>?
              </Text>

              {/* Stars */}
              <View style={styles.starsRow}>
                <StarRating
                  rating={rating}
                  onChange={setRating}
                  size={40}
                  showValue={false}
                />
              </View>
              <Text style={styles.starLabel}>
                {STAR_LABELS[rating] || "Tap a star to rate"}
              </Text>

              {/* Optional review */}
              <TextInput
                style={[styles.input, reviewFocused && styles.inputFocused]}
                placeholder={t('Add a review (optional)')}
                placeholderTextColor="#9AA5B1"
                value={review}
                onChangeText={setReview}
                onFocus={() => setReviewFocused(true)}
                onBlur={() => setReviewFocused(false)}
                multiline
                maxLength={REVIEW_MAX}
                textAlignVertical="top"
                editable={!busy}
              />
              <Text translate={false} style={styles.counter}>{review.length}/{REVIEW_MAX}</Text>

              {!!error && <Text style={styles.errorText}>{error}</Text>}

              {/* Submit */}
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleSubmit}
                disabled={rating < 1 || busy}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={rating < 1 || busy ? GREEN_GRADIENT_MUTED : GREEN_GRADIENT}
                  start={GRADIENT_START}
                  end={GRADIENT_END}
                  style={styles.submitInner}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.submitText}>{t('Submit rating')}</Text>
                  )}
                </LinearGradient>
              </TouchableOpacity>

              {/* Remind me later */}
              {!!onRemindLater && (
                <TouchableOpacity
                  style={styles.laterBtn}
                  onPress={() => !busy && onRemindLater?.()}
                  disabled={busy}
                >
                  <Text style={styles.laterText}>{t('Remind me later')}</Text>
                </TouchableOpacity>
              )}

              {/* Never ask again */}
              {!!onNeverAskAgain && (
                <TouchableOpacity
                  style={styles.neverBtn}
                  onPress={() => !busy && onNeverAskAgain?.()}
                  disabled={busy}
                >
                  <Text style={styles.neverText}>{t('Never ask again')}</Text>
                </TouchableOpacity>
              )}
              {!onRemindLater && !onNeverAskAgain && <View style={styles.bottomSpacer} />}
            </>
          )}
        </View>
      </KeyboardSheetOverlay>
    </Modal>
  );
};

// The thank-you screen: an animated tick, who was rated, the stars and review
// that were sent, and Done. A thin bar counts down the automatic close.
function ThankYou({ t, rating, review, name, isClinic, onDone }) {
  const badge = useRef(new Animated.Value(0)).current;
  const content = useRef(new Animated.Value(0)).current;
  const countdown = useRef(new Animated.Value(1)).current;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    // Tick and details together: a sequence waited for the spring to fully
    // settle (1–2 s) before the details faded in, so only the tick showed.
    Animated.parallel([
      Animated.spring(badge, { toValue: 1, friction: 7, tension: 140, useNativeDriver: true }),
      Animated.timing(content, { toValue: 1, duration: 220, delay: 60, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    const bar = Animated.timing(countdown, {
      toValue: 0,
      duration: SUCCESS_AUTO_CLOSE_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    bar.start();
    const timer = setTimeout(() => doneRef.current?.(), SUCCESS_AUTO_CLOSE_MS);
    return () => { clearTimeout(timer); bar.stop(); };
  }, [badge, content, countdown]);

  const rise = content.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const label = STAR_LABELS[rating] || '';

  return (
    <View style={styles.successWrap}>
      {/* Tick with two soft rings */}
      <Animated.View style={[styles.successHalo, { transform: [{ scale: badge }], opacity: badge }]}>
        <View style={styles.successHaloInner}>
          <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.successBadge}>
            <Ionicons name="checkmark" size={38} color="#fff" />
          </LinearGradient>
        </View>
      </Animated.View>

      <Animated.View style={[styles.successBody, { opacity: content, transform: [{ translateY: rise }] }]}>
        <Text style={styles.successTitle}>{t('Thank you for your feedback!')}</Text>
        <Text style={styles.successSubtitle}>
          {t('Your rating for')}{" "}
          <Text translate={false} style={styles.counselorName}>{name}</Text>
          {" "}{t('has been submitted.')}
        </Text>

        {/* What was sent */}
        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>{t('YOUR RATING')}</Text>
          <View style={styles.summaryStars}>
            <StarRating rating={rating} size={26} showValue={false} />
          </View>
          {!!label && (
            <View style={styles.summaryChip}>
              <Text style={styles.summaryChipText}>{t(label)}</Text>
              <Text translate={false} style={styles.summaryChipScore}>{`  ·  ${rating}/5`}</Text>
            </View>
          )}
          {!!review && (
            <View style={styles.quote}>
              <Ionicons name="chatbox-ellipses-outline" size={15} color="#4B7A5C" style={styles.quoteIcon} />
              <Text translate={false} style={styles.quoteText} numberOfLines={3}>{`“${review}”`}</Text>
            </View>
          )}
        </View>

        <View style={styles.helpRow}>
          <Ionicons name="heart-outline" size={14} color="#64748B" />
          <Text style={styles.helpText}>
            {isClinic
              ? t('Your feedback helps the clinic improve and helps other patients choose with confidence.')
              : t('Your feedback helps improve care and helps other patients choose with confidence.')}
          </Text>
        </View>

        <TouchableOpacity style={styles.submitBtn} onPress={() => onDone?.()} activeOpacity={0.85} accessibilityLabel={t('Done')}>
          <LinearGradient colors={GREEN_GRADIENT} start={GRADIENT_START} end={GRADIENT_END} style={styles.submitInner}>
            <Text style={styles.submitText}>{t('Done')}</Text>
          </LinearGradient>
        </TouchableOpacity>

        {/* Auto-close countdown */}
        <View style={styles.countdownTrack}>
          <Animated.View
            style={[styles.countdownBar, { width: countdown.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
          />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: "#fff",
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 18,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  closeBtn: {
    position: "absolute",
    top: 12,
    right: 12,
    zIndex: 2,
  },
  avatarWrap: {
    marginBottom: 14,
    padding: 3,
    borderRadius: 38,
    backgroundColor: "#E6F6EC",
    borderWidth: 1,
    borderColor: "#C9EBD6",
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  avatarFallback: {
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "700",
  },
  title: {
    fontSize: 19,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: "#526071",
    textAlign: "center",
    marginBottom: 18,
  },
  counselorName: {
    fontWeight: "700",
    color: "#006B2C",
  },
  starsRow: {
    marginBottom: 8,
  },
  starLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#F5A623",
    minHeight: 20,
    marginBottom: 16,
  },
  input: {
    width: "100%",
    minHeight: 72,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#1F2937",
    backgroundColor: "#F8FAFB",
  },
  inputFocused: {
    borderColor: "#01CE54",
    backgroundColor: "#fff",
  },
  counter: {
    alignSelf: "flex-end",
    fontSize: 11,
    color: "#9AA5B1",
    marginTop: 4,
    marginBottom: 12,
  },
  errorText: {
    width: "100%",
    color: "#B42318",
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 10,
  },
  bottomSpacer: {
    height: 6,
  },
  submitBtn: {
    width: "100%",
    borderRadius: 12,
    // Clips the gradient to the rounded corners.
    overflow: "hidden",
  },
  submitInner: {
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
  },
  submitText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
  },
  laterBtn: {
    paddingVertical: 12,
    marginTop: 4,
  },
  laterText: {
    color: "#9AA5B1",
    fontSize: 14,
    fontWeight: "600",
  },
  neverBtn: {
    paddingVertical: 8,
  },
  neverText: {
    color: "#C0392B",
    fontSize: 13,
    fontWeight: "600",
  },

  // Thank-you screen
  successWrap: {
    width: "100%",
    alignItems: "center",
    paddingTop: 4,
  },
  successHalo: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: "#EAF8EF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  successHaloInner: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: "#D3F1DE",
    alignItems: "center",
    justifyContent: "center",
  },
  successBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#006B2C",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  successBody: {
    width: "100%",
    alignItems: "center",
  },
  successTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
    marginBottom: 6,
  },
  successSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: "#526071",
    textAlign: "center",
    marginBottom: 16,
  },
  summary: {
    width: "100%",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#F6FBF8",
    borderWidth: 1,
    borderColor: "#DCEFE3",
    marginBottom: 14,
  },
  summaryLabel: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: "#4B7A5C",
    marginBottom: 8,
  },
  summaryStars: {
    marginBottom: 8,
  },
  summaryChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#FFF7E6",
    borderWidth: 1,
    borderColor: "#FDE3A7",
  },
  summaryChipText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#B7791F",
  },
  summaryChipScore: {
    fontSize: 13,
    fontWeight: "700",
    color: "#B7791F",
  },
  quote: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#DCEFE3",
  },
  quoteIcon: {
    marginTop: 2,
  },
  quoteText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontStyle: "italic",
    color: "#334155",
  },
  helpRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 16,
    paddingHorizontal: 2,
  },
  helpText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: "#64748B",
  },
  countdownTrack: {
    width: "100%",
    height: 3,
    borderRadius: 2,
    backgroundColor: "#EEF2F6",
    marginTop: 12,
    overflow: "hidden",
  },
  countdownBar: {
    height: 3,
    borderRadius: 2,
    backgroundColor: "#01CE54",
  },
});

export default RatingModal;
