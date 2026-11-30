import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import Text from '../../../../../../components/TranslatedText';
import MobileTermsAndConditions from '../../../../../../components/common/MobileTermsAndConditions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Ionicons from 'react-native-vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import { PATIENT, DOCTOR } from '../../../../../../theme/palette';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const SUPPORT_EMAIL = 'support@humaeli.com';

// ─── Static content (mirrors the Figma) ───────────────────────────────────────
const PROTECTED_FEATURES = [
  { icon: 'lock-closed', label: 'Secure\nconnections' },
  { icon: 'shield-checkmark', label: 'GDPR certified\naccess' },
  { icon: 'eye-off', label: 'Anonymous\nconsultation' },
  { icon: 'card', label: 'Secure wallet\ntransactions' },
];

const DATA_GROUPS = [
  {
    id: 'profile',
    icon: 'person-outline',
    title: 'Personal Profile',
    collects: ['Name, age and gender', 'Contact details', 'Health preferences'],
    purpose: ['Personalise your care experience', 'Match you with the right consultant'],
  },
  {
    id: 'chats',
    icon: 'chatbubbles-outline',
    title: 'Chats & Calls',
    collects: ['Messages and quick replies', 'Chat status and attachments', 'Accepted chat sessions'],
    purpose: ['Provide continuous conversation history', 'Enable consultant support during sessions'],
  },
  {
    id: 'appointments',
    icon: 'calendar-outline',
    title: 'Appointments',
    collects: ['Booking date and time', 'Selected consultant', 'Session notes'],
    purpose: ['Manage your upcoming sessions', 'Send timely reminders'],
  },
  {
    id: 'wallet',
    icon: 'wallet-outline',
    title: 'Wallet & Transactions',
    collects: ['Recharge and payment history', 'Refund records', 'Transaction receipts'],
    purpose: ['Process payments securely', 'Maintain accurate billing history'],
  },
];

// A privacy policy has to say what rights you have, who else sees the data and
// how long it is kept. Those three were missing - the page only described what
// gets collected.
const RIGHTS = [
  {
    icon: 'eye-outline',
    id: 'access',
    title: 'Access Your Data',
    desc: 'Learn how to view your personal information',
  },
  {
    icon: 'create-outline',
    id: 'correct',
    title: 'Correct Your Data',
    desc: 'Update your information from your profile',
  },
  {
    icon: 'trash-outline',
    id: 'delete',
    title: 'Delete Account',
    desc: 'Learn how to permanently delete your account',
  },
  {
    icon: 'megaphone-outline',
    id: 'grievance',
    title: 'Raise a Grievance',
    desc: 'Report an issue or contact Humaeli Support',
  },
  {
    icon: 'wallet-outline',
    id: 'refund',
    title: 'Refund',
    desc: 'Learn how refund requests are processed',
  },
];

const RIGHT_DETAILS = {
  access: {
    paragraphs: [
      'You have the right to access the personal information associated with your Humaeli account.',
      'You can view most of your personal information directly from your Profile section. This may include your name and profile information, email address, mobile number, profile photo, account-related information, app preferences, appointment-related information, and other personal information available in your profile.',
    ],
    steps: ['Open the Humaeli app.', 'Go to the Profile section.', 'View the personal information associated with your account.'],
    action: 'Go to Profile',
  },
  correct: {
    paragraphs: [
      'You have the right to correct or update inaccurate or outdated personal information associated with your Humaeli account.',
      'Please ensure that the information you provide is accurate and up to date.',
    ],
    steps: ['Open your Profile.', 'Tap the Edit or Edit Profile button.', 'Update the required information.', 'Review your changes.', 'Tap Save or Update to save the updated information.'],
    action: 'Go to Profile',
  },
  delete: {
    paragraphs: [
      'You have the right to request deletion of your Humaeli account and associated personal data.',
    ],
    steps: ['Open the Humaeli app.', 'Go to Settings.', 'Find the Delete Account option.', 'Tap Delete Account.', 'Read the deletion warning carefully.', 'Confirm that you want to permanently delete your account.'],
    warning: 'Deleting your account is permanent. You may lose access to the account and your profile information may be deleted according to Humaeli\'s data deletion policy. Records that Humaeli must retain for legal, financial, security, fraud-prevention, or regulatory reasons may be kept for the required period. Review active services, appointments, wallet, refund requests, and other pending activities first.',
    action: 'Go to Settings',
  },
  grievance: {
    paragraphs: [
      'If you have a concern, complaint, privacy-related issue, account problem, payment issue, technical problem, or any other concern regarding Humaeli, you can raise a grievance through our Help & Support section.',
    ],
    steps: ['Open the Humaeli app.', 'Go to Help & Support.', 'Tap Report an Issue.', 'Select or describe your issue.', 'Add the required details.', 'Submit your request.'],
    footer: `Our support team will review your request and assist you. You can also contact us at ${SUPPORT_EMAIL}.`,
    action: 'Go to Help & Support',
    secondaryAction: 'Email Support',
  },
  refund: {
    paragraphs: [
      'If you are eligible for a refund, you can submit a refund request through Humaeli.',
      'Refund eligibility may depend on the service or payment status and Humaeli\'s refund policy. Submitting a refund request does not automatically guarantee approval.',
    ],
    steps: ['Submit a refund request from the payment/refund section of the Humaeli app.', 'Provide the required refund details.', 'Your refund request will be sent to the Humaeli Admin for review.', 'The Admin will verify the request.', 'Once approved, the refundable amount will be credited to your Humaeli Wallet.', 'The approved refund should normally be processed to the Humaeli Wallet within approximately 24 hours after approval.'],
    flow: 'Refund Request  →  Admin Review  →  Admin Approval  →  Refund Processed  →  Amount Added to Humaeli Wallet',
    footer: 'Contact Help & Support if you have any issue with your refund.',
    action: 'Request Refund',
  },
};

// AI assistant disclosure — wording as approved for the app.
const AI_PROVIDER = 'OpenAI';
const AI_POLICY_SECTIONS = [
  {
    icon: 'share-social-outline',
    title: 'Information Shared with OpenAI',
    text: 'Your AI messages, up to 20 prior conversation messages, language, mood and safety context, anonymous handle, age, gender, city/location, surroundings and company may be sent through Humaeli’s backend to OpenAI. Counselor directory details may be included to suggest support. Messages may contain personal or mental-wellness information you choose to share.',
  },
  {
    icon: 'mic-outline',
    title: 'Voice and photo features',
    text: 'AI voice calls send microphone audio directly to OpenAI after Humaeli creates the connection. OpenAI transcribes the audio and generates spoken replies. Voice sessions also include your account role and the profile and counselor context described above. Device speech recognition may process dictated text using Apple or Google services. AI photo avatars send your selected photo or avatar, appearance analysis (when enabled) and customization choices to OpenAI. Text selected for AI speech is sent to OpenAI.',
  },
  {
    icon: 'business-outline',
    title: 'Third-Party Provider',
    text: 'Provider: OpenAI. Purpose: AI response generation and processing of the text, audio and images you submit for AI features.',
  },
  {
    icon: 'server-outline',
    title: 'Data Privacy',
    text: 'Humaeli stores AI chat history in its backend database until you delete it; no automatic expiry is configured. Use AI Chat’s Fresh Chat control to clear saved AI history, or contact support@humaeli.com for deletion requests. Consent records contain timestamps and policy versions, not chat text. OpenAI API data is not used for training by default unless the API customer opts in. OpenAI may retain abuse-monitoring data for up to 30 days, with legal/safety exceptions and endpoint-specific handling. Uploaded images may be retained for safety review when flagged. This is not zero retention.',
  },
  {
    icon: 'hand-left-outline',
    title: 'Your choice',
    text: 'Declining does not prevent use of unrelated Humaeli features. Withdraw consent in Privacy → AI Privacy & Data Sharing to stop future AI processing and end active AI calls. Withdrawal does not automatically erase data already processed. Read the Privacy Policy for collection, sharing, retention and deletion details.',
  },
];
const AI_LINK_COLOR = '#2563EB';
// The user's AI consent is kept on this device, per account. AI features are
// on by default, so nothing recorded reads as Enabled; only an explicit
// withdrawal turns it off.
const aiConsentKey = (userId) => `humaeliAiConsent:${userId || 'guest'}`;
const saveAiConsent = async (value) => {
  const userId = await AsyncStorage.getItem('userId');
  await AsyncStorage.setItem(aiConsentKey(userId), value);
};

const SHARING = [
  'Counselors you book see only what a session needs — your name (or anonymous label), age, gender and the chat history of that session.',
  'We do not sell your data, and we do not share it for advertising.',
  'Data may be disclosed if required by law or to protect someone from serious harm.',
];

const RETENTION = [
  'Chats, calls and appointment records are kept while your account is active so your history stays available.',
  'Wallet and transaction records are kept as long as tax and accounting rules require.',
  'After you delete your account, personal data is removed except where law requires us to keep it.',
];

const CHECKLIST = [
  'Never share OTP with anyone',
  'Enable App Lock in settings',
  'Keep emergency contact updated',
  'Review device permissions regularly',
];

const LAST_UPDATED = 'July 2026';

const PrivacyPolicy = ({ onClose, onOpenTab, onOpenHelpSupport, onOpenRefund }) => {
  // Explicit insets: this screen opens inside a Modal, where SafeAreaView can
  // report 0 on Android and leave content under the status/navigation bars.
  const insets = useSafeAreaInsets();
  const { t } = useLanguageRender();
  const [C, setC] = useState(PATIENT);
  const [role, setRole] = useState('user');
  const [documentTab, setDocumentTab] = useState('privacy');
  // Every card starts closed; the user opens the one they want.
  const [expanded, setExpanded] = useState(null);
  const [expandedRight, setExpandedRight] = useState(null);
  // 'sharing' | 'processing' | null — the two AI accordions.
  const [aiExpanded, setAiExpanded] = useState(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [aiConsentChecking, setAiConsentChecking] = useState(false);

  const readAiConsent = useCallback(async () => {
    const userId = await AsyncStorage.getItem('userId');
    const value = await AsyncStorage.getItem(aiConsentKey(userId));
    const granted = value !== 'withdrawn';
    setAiConsent(granted);
    return granted;
  }, []);

  useEffect(() => { readAiConsent().catch(() => {}); }, [readAiConsent]);

  const refreshAiConsent = async () => {
    setAiConsentChecking(true);
    try {
      const granted = await readAiConsent();
      Alert.alert(t('AI Consent'), granted ? t('AI consent is enabled.') : t('AI consent is disabled.'));
    } catch {
      Alert.alert(t('AI Consent'), t('Consent status could not be checked. Please try again.'));
    } finally {
      setAiConsentChecking(false);
    }
  };

  const withdrawAiConsent = () => {
    const failed = () => Alert.alert(t('AI Consent'), t('Consent could not be updated. Please try again.'));
    if (!aiConsent) {
      // Already withdrawn: offer the way back instead of a dead end.
      Alert.alert(
        t('AI Consent'),
        t('AI consent is already withdrawn. Do you want to enable it again?'),
        [
          { text: t('Cancel'), style: 'cancel' },
          {
            text: t('Enable'),
            onPress: () => saveAiConsent('granted')
              .then(() => {
                setAiConsent(true);
                Alert.alert(t('AI Consent'), t('AI consent is enabled.'));
              })
              .catch(failed),
          },
        ],
      );
      return;
    }
    Alert.alert(
      t('Withdraw AI Consent'),
      t('Future AI processing will stop. Data already processed is not erased automatically.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Withdraw'),
          style: 'destructive',
          onPress: () => saveAiConsent('withdrawn')
            .then(() => {
              setAiConsent(false);
              Alert.alert(t('AI Consent'), t('AI consent has been withdrawn.'));
            })
            .catch(failed),
        },
      ],
    );
  };

  useEffect(() => {
    (async () => {
      const [userRole, roleKey, userType] = await Promise.all([
        AsyncStorage.getItem('userRole'),
        AsyncStorage.getItem('role'),
        AsyncStorage.getItem('userType'),
      ]);
      const norm = (v) => String(v || '').trim().toLowerCase();
      const isCounselor = [userRole, roleKey, userType]
        .map(norm)
        .some((v) => v === 'counselor' || v === 'counsellor');
      setRole(isCounselor ? 'counselor' : 'user');
      setC(isCounselor ? DOCTOR : PATIENT);
    })();
  }, []);

  const toggle = (id) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((cur) => (cur === id ? null : id));
  };

  const openTab = (tab) => {
    if (typeof onOpenTab === 'function') {
      onClose?.();
      onOpenTab(tab);
    }
  };

  const toggleAi = (id) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setAiExpanded((cur) => (cur === id ? null : id));
  };

  const openRight = (right) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedRight((current) => (current === right.id ? null : right.id));
  };

  const handleRightAction = (rightId, action) => {
    if (action === 'Go to Profile') openTab('profile');
    else if (action === 'Go to Settings') openTab('settings');
    else if (action === 'Go to Help & Support') {
      onClose?.();
      onOpenHelpSupport?.();
    } else if (action === 'Email Support') openSupport('Humaeli Support / Grievance Request');
    else if (action === 'Request Refund') {
      onClose?.();
      onOpenRefund?.();
    }
  };

  const renderRightDetails = (rightId) => {
    const details = RIGHT_DETAILS[rightId];
    if (!details) return null;
    return (
      <View style={s.rightDetails}>
        {details.paragraphs.map((paragraph) => (
          <Text key={paragraph} style={s.rightDetailText}>{t(paragraph)}</Text>
        ))}
        {details.steps && (
          <View style={s.rightSteps}>
            {details.steps.map((step, index) => (
              <View key={step} style={s.rightStep}>
                <View style={[s.stepNumber, { backgroundColor: C.primary }]}>
                  <Text style={s.stepNumberText}>{index + 1}</Text>
                </View>
                <Text style={s.rightDetailText}>{t(step)}</Text>
              </View>
            ))}
          </View>
        )}
        {details.warning && (
          <View style={s.rightWarning}>
            <Ionicons name="warning-outline" size={17} color="#B45309" />
            <Text style={s.rightWarningText}>{t(details.warning)}</Text>
          </View>
        )}
        {details.flow && <Text style={[s.rightFlow, { color: C.primary }]}>{t(details.flow)}</Text>}
        {details.footer && <Text style={s.rightDetailText}>{t(details.footer)}</Text>}
        <View style={s.rightActions}>
          <TouchableOpacity
            style={[s.rightPrimaryAction, { backgroundColor: C.primary }]}
            onPress={() => handleRightAction(rightId, details.action)}
            activeOpacity={0.85}
          >
            <Text style={s.rightPrimaryActionText}>{t(details.action)}</Text>
          </TouchableOpacity>
          {details.secondaryAction && (
            <TouchableOpacity style={s.rightSecondaryAction} onPress={() => handleRightAction(rightId, details.secondaryAction)} activeOpacity={0.85}>
              <Text style={[s.rightSecondaryActionText, { color: C.primary }]}>{t(details.secondaryAction)}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  // Opens a privacy-specific support email directly. This button used to call
  // openTab('support'), which matched no dashboard tab and quietly dumped the
  // user on the chat list. Contacting support about privacy shouldn't detour
  // through the whole help screen either - the subject is pre-filled so the
  // question lands in the right place.
  const openSupport = (subjectText = 'Privacy question - Humaeli') => {
    const subject = encodeURIComponent(subjectText);
    const body = encodeURIComponent(
      'Please describe your privacy or data question below:\n\n',
    );
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`).catch(() => {
      Alert.alert('Contact Support', `Please email us at ${SUPPORT_EMAIL}`);
    });
  };

  const QUICK_ACTIONS = [
    { icon: 'person-outline', title: 'Manage Profile', sub: 'Update details', onPress: () => openTab('profile') },
    { icon: 'shield-checkmark-outline', title: 'Security Settings', sub: 'Passwords & OTP', onPress: () => openTab('settings') },
    // { icon: 'trash-outline', title: 'Delete Account', sub: 'Remove data', danger: true, onPress: () => openTab('settings') },
  ];

  return (
    <View style={[s.root, { backgroundColor: C.backgroundTint }]}>
      <StatusBar barStyle="dark-content" backgroundColor={C.backgroundTint} />
      <View style={[s.headerSafe, { paddingTop: insets.top }]}>
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} style={s.headerBtn} hitSlop={12}>
            <Ionicons name="chevron-back" size={24} color="#0f172a" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.headerTitle}>
              {t(documentTab === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions')}
            </Text>
            <Text style={s.headerSub}>
              {t(documentTab === 'privacy'
                ? 'Learn how Humaeli collects, uses, and protects your personal information'
                : 'Mobile app terms for Users and Consultants')}
            </Text>
          </View>
        </View>
      </View>

      <View style={s.documentTabsWrap}>
        <View style={s.documentTabs}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setDocumentTab('privacy')}
            style={[s.documentTab, documentTab === 'privacy' && { backgroundColor: C.primary }]}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={16}
              color={documentTab === 'privacy' ? '#fff' : '#64748B'}
            />
            <Text style={[s.documentTabText, documentTab === 'privacy' && s.documentTabTextActive]}>
              {t('Privacy Policy')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setDocumentTab('terms')}
            style={[s.documentTab, documentTab === 'terms' && { backgroundColor: C.primary }]}
          >
            <Ionicons
              name="document-text-outline"
              size={16}
              color={documentTab === 'terms' ? '#fff' : '#64748B'}
            />
            <Text style={[s.documentTabText, documentTab === 'terms' && s.documentTabTextActive]}>
              {t('Terms & Conditions')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={[s.content, { paddingBottom: 42 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        {documentTab === 'terms' ? (
          <MobileTermsAndConditions
            accentColor={C.primary}
            accentTint={C.secondaryTint}
            onOpenPrivacy={() => setDocumentTab('privacy')}
          />
        ) : (
          <>
        {/* ── Protected hero ──────────────────────────────────────────────── */}
        <LinearGradient
          colors={[C.gradientFrom, C.gradientTo]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.hero}
        >
          <View style={s.heroTop}>
            <View style={s.heroShield}>
              <Ionicons name="shield-checkmark" size={26} color="#fff" />
            </View>
            <View>
              <Text style={s.heroTitle}>{t('Protected')}</Text>
              <Text style={s.heroSub}>{t('Your data is secure')}</Text>
            </View>
          </View>
          <View style={s.heroGrid}>
            {PROTECTED_FEATURES.map((f) => (
              <View key={f.icon} style={s.heroFeature}>
                <Ionicons name={f.icon} size={16} color="#fff" />
                <Text style={s.heroFeatureText}>{t(f.label)}</Text>
              </View>
            ))}
          </View>
        </LinearGradient>

        {/* ── Quick actions ───────────────────────────────────────────────── */}
        {/* Full-width rows, not a 2-column grid: the grid only lined up at an
            even number of cards, and a lone card on the last row stretched to
            full width because of flexGrow. */}
        <Text style={s.sectionTitle}>{t('QUICK ACTIONS')}</Text>
        <View style={s.card}>
          {QUICK_ACTIONS.map((a, idx) => (
            <TouchableOpacity
              key={a.title}
              style={[s.actionRow, idx === QUICK_ACTIONS.length - 1 && s.rowLast]}
              activeOpacity={0.7}
              onPress={a.onPress}
            >
              <View style={[s.rowIcon, { backgroundColor: a.danger ? '#FEECEC' : C.secondaryTint }]}>
                <Ionicons name={a.icon} size={19} color={a.danger ? C.danger : C.primary} />
              </View>
              <View style={s.rowBody}>
                <Text style={[s.rowTitle, a.danger && { color: C.danger }]}>{t(a.title)}</Text>
                <Text style={s.rowSub}>{t(a.sub)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#CBD5E1" />
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Data collection accordion ───────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('DATA COLLECTION')}</Text>
        <View style={s.accordion}>
          {DATA_GROUPS.map((g) => {
            const open = expanded === g.id;
            return (
              <View key={g.id} style={s.accItem}>
                <TouchableOpacity style={s.accHead} activeOpacity={0.8} onPress={() => toggle(g.id)}>
                  <View style={[s.accIcon, { backgroundColor: C.secondaryTint }]}>
                    <Ionicons name={g.icon} size={19} color={C.primary} />
                  </View>
                  <Text style={s.accTitle}>{t(g.title)}</Text>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color="#94A3B8" />
                </TouchableOpacity>

                {open && (
                  <View style={s.accBody}>
                    <Text style={s.accLabel}>What Humaeli Collects:</Text>
                    {g.collects.map((c) => (
                      <View key={c} style={s.bulletRow}>
                        <View style={[s.bulletDot, { backgroundColor: C.primary }]} />
                        <Text style={s.bulletText}>{t(c)}</Text>
                      </View>
                    ))}

                    <Text style={[s.accLabel, { marginTop: 14 }]}>Purpose:</Text>
                    {g.purpose.map((p) => (
                      <View key={p} style={s.bulletRow}>
                        <View style={[s.bulletDot, { backgroundColor: C.primary }]} />
                        <Text style={s.bulletText}>{t(p)}</Text>
                      </View>
                    ))}

                    <View style={[s.infoBox, { backgroundColor: C.secondaryTint, borderColor: C.border }]}>
                      <Ionicons name="lock-closed" size={15} color={C.primary} />
                      <Text style={[s.infoText, { color: C.primary }]}>
                        All interactions are sent over secure, encrypted connections.
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* ── AI privacy ──────────────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('AI PRIVACY')}</Text>
        <View style={s.accordion}>
          <View style={s.accItem}>
            <TouchableOpacity style={s.accHead} activeOpacity={0.8} onPress={() => toggleAi('sharing')}>
              <Text style={s.accTitle}>{t('AI Privacy & Data Sharing')}</Text>
              <Ionicons name={aiExpanded === 'sharing' ? 'chevron-up' : 'chevron-down'} size={20} color="#94A3B8" />
            </TouchableOpacity>
            {aiExpanded === 'sharing' && (
              <View style={s.aiBody}>
                <View style={s.aiInfoCard}>
                  <View style={s.aiInfoRow}>
                    <Text style={s.aiInfoLabel}>{t('AI Provider')}</Text>
                    <View style={s.aiProviderPill}>
                      <Text style={s.aiProviderText}>{AI_PROVIDER}</Text>
                    </View>
                  </View>
                  <View style={[s.aiInfoRow, s.aiInfoRowLast]}>
                    <Text style={s.aiInfoLabel}>{t('Current Consent')}</Text>
                    <View style={[s.aiStatus, aiConsent ? s.aiStatusOn : s.aiStatusOff]}>
                      <View style={[s.aiStatusDot, { backgroundColor: aiConsent ? '#16A34A' : '#94A3B8' }]} />
                      <Text style={[s.aiStatusText, { color: aiConsent ? '#15803D' : '#475569' }]}>
                        {aiConsent ? t('Enabled') : t('Disabled')}
                      </Text>
                    </View>
                  </View>
                </View>

                {[
                  {
                    key: 'refresh',
                    icon: 'refresh-outline',
                    label: 'Refresh consent status',
                    onPress: refreshAiConsent,
                    busy: aiConsentChecking,
                  },
                  { key: 'policy', icon: 'document-text-outline', label: 'View Privacy Policy', onPress: () => toggleAi('processing') },
                  { key: 'withdraw', icon: 'remove-circle-outline', label: 'Withdraw AI Consent', onPress: withdrawAiConsent },
                  {
                    key: 'delete',
                    icon: 'trash-outline',
                    label: 'Request chat / account data deletion',
                    onPress: () => openSupport('Request chat / account data deletion'),
                  },
                ].map((action, index, all) => (
                  <TouchableOpacity
                    key={action.key}
                    onPress={action.onPress}
                    disabled={action.busy}
                    activeOpacity={0.7}
                    style={[s.aiActionRow, index === all.length - 1 && s.aiActionRowLast]}
                    accessibilityRole="button"
                  >
                    <View style={s.aiActionIcon}>
                      {action.busy
                        ? <ActivityIndicator size="small" color={AI_LINK_COLOR} />
                        : <Ionicons name={action.icon} size={17} color={AI_LINK_COLOR} />}
                    </View>
                    <Text style={s.aiLink}>{t(action.label)}</Text>
                    <Ionicons name="chevron-forward" size={16} color="#B8C4D6" />
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          <View style={s.accItem}>
            <TouchableOpacity style={s.accHead} activeOpacity={0.8} onPress={() => toggleAi('processing')}>
              <Text style={s.accTitle}>{t('AI Assistant and OpenAI Data Processing')}</Text>
              <Ionicons name={aiExpanded === 'processing' ? 'chevron-up' : 'chevron-down'} size={20} color="#94A3B8" />
            </TouchableOpacity>
            {aiExpanded === 'processing' && (
              <View style={s.aiPolicyBody}>
                {AI_POLICY_SECTIONS.map((section, index) => (
                  <View
                    key={section.title}
                    style={[s.aiSection, index === AI_POLICY_SECTIONS.length - 1 && s.aiSectionLast]}
                  >
                    <View style={s.aiSectionHead}>
                      <View style={[s.aiSectionIcon, { backgroundColor: C.secondaryTint }]}>
                        <Ionicons name={section.icon} size={16} color={C.primary} />
                      </View>
                      <Text style={s.aiHeading}>{t(section.title)}</Text>
                    </View>
                    <Text style={s.aiText}>{t(section.text)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>

        {/* ── Your rights ─────────────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('YOUR RIGHTS')}</Text>
        <View style={s.card}>
          {RIGHTS.map((r, idx) => (
            <View key={r.title} style={[s.rightItem, idx === RIGHTS.length - 1 && s.rowLast]}>
              <TouchableOpacity
                style={s.actionRow}
                activeOpacity={0.7}
                onPress={() => openRight(r)}
                accessibilityRole="button"
                accessibilityLabel={t(r.title)}
              >
              <View style={[s.rowIcon, { backgroundColor: C.secondaryTint }]}>
                <Ionicons name={r.icon} size={19} color={C.primary} />
              </View>
              <View style={s.rowBody}>
                <Text style={s.rowTitle}>{t(r.title)}</Text>
                <Text style={s.rowSub}>{t(r.desc)}</Text>
              </View>
              <Ionicons name={expandedRight === r.id ? 'chevron-up' : 'chevron-forward'} size={18} color="#CBD5E1" />
              </TouchableOpacity>
              {expandedRight === r.id && renderRightDetails(r.id)}
            </View>
          ))}
        </View>

        {/* ── Who your data reaches ───────────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('DATA SHARING')}</Text>
        <View style={[s.card, s.policyList]}>
          {SHARING.map((line) => (
            <View key={line} style={s.policyRow}>
              <View style={[s.policyDot, { backgroundColor: C.primary }]} />
              <Text style={s.policyText}>{t(line)}</Text>
            </View>
          ))}
        </View>

        {/* ── How long it is kept ─────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('DATA RETENTION')}</Text>
        <View style={[s.card, s.policyList]}>
          {RETENTION.map((line) => (
            <View key={line} style={s.policyRow}>
              <View style={[s.policyDot, { backgroundColor: C.primary }]} />
              <Text style={s.policyText}>{t(line)}</Text>
            </View>
          ))}
        </View>

        {/* ── Privacy checklist ───────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>{t('YOUR PRIVACY CHECKLIST')}</Text>
        <View style={[s.card, s.policyList]}>
          {CHECKLIST.map((item) => (
            <View key={item} style={s.checkRow}>
              <Ionicons name="checkmark-circle" size={20} color={C.online} />
              <Text style={s.checkText}>{t(item)}</Text>
            </View>
          ))}
        </View>

        {/* ── Help card ───────────────────────────────────────────────────── */}
        <LinearGradient
          colors={[C.gradientFrom, C.gradientTo]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.helpCard}
        >
          <View style={s.helpIcon}>
            <Ionicons name="help-buoy-outline" size={24} color="#fff" />
          </View>
          <Text style={s.helpTitle}>{t('Need help with privacy?')}</Text>
          <Text style={s.helpText}>
            Our support team is here to answer any questions about your data security.
          </Text>
          <TouchableOpacity style={s.helpPrimary} activeOpacity={0.85} onPress={openSupport}>
            <Text style={[s.helpPrimaryText, { color: C.primary }]}>{t('Contact Support')}</Text>
          </TouchableOpacity>
          {/* <TouchableOpacity style={s.helpSecondary} activeOpacity={0.85} onPress={() => openTab('settings')}>
            <Text style={s.helpSecondaryText}>{t('Privacy Settings')}</Text>
          </TouchableOpacity> */}
        </LinearGradient>

        {/* A policy with no effective date can't be relied on. */}
        {/* <Text style={s.stamp}>Last updated: {LAST_UPDATED}</Text> */}
          </>
        )}
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  root: { flex: 1 },
  header: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderBottomColor: '#EEF0F5',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingBottom: 14,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === 'android' ? 10 : 4,
  },
  headerBtn: { alignItems: 'center', height: 40, justifyContent: 'center', width: 36 },
  headerTitle: { color: '#0f172a', fontSize: 18, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 11.5, lineHeight: 15, marginTop: 2, paddingRight: 20 },
  documentTabsWrap: { backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 10 },
  documentTabs: { backgroundColor: '#F1F5F9', borderRadius: 12, flexDirection: 'row', padding: 4 },
  documentTab: {
    alignItems: 'center',
    borderRadius: 9,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    paddingHorizontal: 7,
    paddingVertical: 9,
  },
  documentTabText: { color: '#64748B', fontSize: 12, fontWeight: '800' },
  documentTabTextActive: { color: '#fff' },
  scroll: { flex: 1 },
  headerSafe: { backgroundColor: '#fff' },
  content: { padding: 16, paddingBottom: 42 },

  // Hero
  hero: { borderRadius: 22, padding: 18 },
  heroTop: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  heroShield: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 14,
    height: 46,
    justifyContent: 'center',
    width: 46,
  },
  heroTitle: { color: '#fff', fontSize: 20, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 1 },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 18 },
  heroFeature: { alignItems: 'flex-start', flexDirection: 'row', gap: 8, paddingVertical: 8, width: '50%' },
  heroFeatureText: { color: '#fff', fontSize: 12.5, fontWeight: '600', lineHeight: 16 },

  // Section
  sectionTitle: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 24,
  },

  // Quick actions
  // One card shell reused by Quick actions / Rights / Sharing / Retention so the
  // sections line up with each other instead of each inventing its own box.
  card: {
    backgroundColor: '#fff',
    borderColor: '#EEF0F5',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  actionRow: {
    alignItems: 'center',
    borderBottomColor: '#F1F5F9',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 13,
  },
  rightItem: { borderBottomColor: '#F1F5F9', borderBottomWidth: 1 },
  rightDetails: { paddingBottom: 16, paddingHorizontal: 14 },
  rightDetailText: { color: '#64748B', fontSize: 13, lineHeight: 19, marginBottom: 9 },
  rightSteps: { marginBottom: 5, marginTop: 2 },
  rightStep: { alignItems: 'flex-start', flexDirection: 'row', gap: 9, marginBottom: 8 },
  stepNumber: { alignItems: 'center', borderRadius: 10, height: 20, justifyContent: 'center', width: 20 },
  stepNumberText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  rightWarning: { alignItems: 'flex-start', backgroundColor: '#FFF7ED', borderColor: '#FED7AA', borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 8, marginBottom: 10, padding: 11 },
  rightWarningText: { color: '#92400E', flex: 1, fontSize: 12, lineHeight: 18 },
  rightFlow: { fontSize: 12, fontWeight: '800', lineHeight: 18, marginBottom: 10 },
  rightActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 3 },
  rightPrimaryAction: { alignItems: 'center', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  rightPrimaryActionText: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  rightSecondaryAction: { alignItems: 'center', borderColor: '#D8E8DE', borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  rightSecondaryActionText: { fontSize: 12.5, fontWeight: '800' },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: {
    alignItems: 'center',
    borderRadius: 11,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  // flex:1 so the title/description column takes the leftover width and the
  // chevron stays pinned right on every row.
  rowBody: { flex: 1 },
  rowTitle: { color: '#0f172a', fontSize: 14, fontWeight: '800' },
  rowSub: { color: '#94A3B8', fontSize: 12, lineHeight: 17, marginTop: 2 },
  stamp: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 18,
    textAlign: 'center',
  },

  // Accordion
  accordion: { gap: 10 },
  accItem: {
    backgroundColor: '#fff',
    borderColor: '#EEF0F5',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  accHead: { alignItems: 'center', flexDirection: 'row', gap: 12, padding: 14 },
  accIcon: { alignItems: 'center', borderRadius: 11, height: 38, justifyContent: 'center', width: 38 },
  accTitle: { color: '#0f172a', flex: 1, fontSize: 15, fontWeight: '800' },
  accBody: { paddingBottom: 16, paddingHorizontal: 16, paddingTop: 2 },
  accLabel: { color: '#334155', fontSize: 12.5, fontWeight: '800', marginBottom: 8 },
  bulletRow: { alignItems: 'center', flexDirection: 'row', gap: 9, paddingVertical: 3 },
  bulletDot: { borderRadius: 3, height: 6, width: 6 },
  bulletText: { color: '#64748B', flex: 1, fontSize: 13, lineHeight: 18 },

  // AI privacy accordions.
  aiBody: { paddingBottom: 8, paddingHorizontal: 14, paddingTop: 2 },
  aiInfoCard: {
    backgroundColor: '#F8FAFC', borderColor: '#EEF2F7', borderRadius: 12, borderWidth: 1,
    marginBottom: 6, paddingHorizontal: 12,
  },
  aiInfoRow: {
    alignItems: 'center', borderBottomColor: '#EEF2F7', borderBottomWidth: 1,
    flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 11,
  },
  aiInfoRowLast: { borderBottomWidth: 0 },
  aiInfoLabel: { color: '#334155', fontSize: 13.5, fontWeight: '600' },
  aiProviderPill: {
    alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#E2E8F0', borderRadius: 999,
    borderWidth: 1, paddingHorizontal: 12, paddingVertical: 4,
  },
  aiProviderText: { color: '#0f172a', fontSize: 12.5, fontWeight: '700' },
  aiStatus: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingVertical: 4 },
  aiStatusOn: { backgroundColor: '#DCFCE7' },
  aiStatusOff: { backgroundColor: '#F1F5F9' },
  aiStatusDot: { borderRadius: 4, height: 7, width: 7 },
  aiStatusText: { fontSize: 12.5, fontWeight: '700' },
  aiActionRow: {
    alignItems: 'center', borderBottomColor: '#F1F5F9', borderBottomWidth: 1,
    flexDirection: 'row', gap: 10, paddingVertical: 13,
  },
  aiActionRowLast: { borderBottomWidth: 0 },
  aiActionIcon: { alignItems: 'center', backgroundColor: '#EFF6FF', borderRadius: 9, height: 30, justifyContent: 'center', width: 30 },
  aiLink: { color: AI_LINK_COLOR, flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 19 },
  aiPolicyBody: { paddingBottom: 6, paddingHorizontal: 14 },
  aiSection: { borderBottomColor: '#F1F5F9', borderBottomWidth: 1, paddingVertical: 12 },
  aiSectionLast: { borderBottomWidth: 0 },
  aiSectionHead: { alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 7 },
  aiSectionIcon: { alignItems: 'center', borderRadius: 9, height: 30, justifyContent: 'center', width: 30 },
  aiHeading: { color: '#0f172a', flex: 1, fontSize: 14.5, fontWeight: '800', lineHeight: 20 },
  aiText: { color: '#64748B', fontSize: 13, lineHeight: 20 },

  // Long-form bullets (sharing / retention). Unlike bulletRow above these wrap
  // to several lines, so the dot is pinned to the first line rather than
  // centred against the whole paragraph.
  policyList: { paddingVertical: 12 },
  policyRow: { flexDirection: 'row', gap: 10, paddingVertical: 5 },
  policyDot: { borderRadius: 3, height: 6, marginTop: 7, width: 6 },
  policyText: { color: '#64748B', flex: 1, fontSize: 13, lineHeight: 19 },
  infoBox: {
    alignItems: 'flex-start',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    padding: 12,
  },
  infoText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },

  // Checklist
  checkRow: { alignItems: 'center', flexDirection: 'row', gap: 11, paddingVertical: 8 },
  checkText: { color: '#334155', flex: 1, fontSize: 13.5, fontWeight: '600' },

  // Help
  helpCard: { alignItems: 'center', borderRadius: 22, marginTop: 24, padding: 22 },
  helpIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 16,
    height: 50,
    justifyContent: 'center',
    marginBottom: 12,
    width: 50,
  },
  helpTitle: { color: '#fff', fontSize: 17, fontWeight: '900' },
  helpText: { color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: 'center' },
  helpPrimary: {
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: '#fff',
    borderRadius: 14,
    marginTop: 18,
    paddingVertical: 13,
  },
  helpPrimaryText: { fontSize: 14.5, fontWeight: '800' },
  helpSecondary: {
    alignItems: 'center',
    alignSelf: 'stretch',
    borderColor: 'rgba(255,255,255,0.6)',
    borderRadius: 14,
    borderWidth: 1.5,
    marginTop: 10,
    paddingVertical: 13,
  },
  helpSecondaryText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
});

export default PrivacyPolicy;
