import React, { useState } from 'react';
import {
  LayoutAnimation,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';

const TERMS_SECTIONS = [
  {
    title: 'About Humaeli and these Terms',
    paragraphs: [
      'Humaeli Mental Wellness (“Humaeli”) is operated by MindCrawller Global Private Limited (“we”, “us” or “our”). Our website is https://humaeli.com. You can contact us at support@humaeli.com.',
      'These Terms cover the Humaeli mobile application and the services made available within the applicable version. They do not automatically cover separate website, employer, clinic or other platform arrangements. A separate written agreement with a consultant or organization may impose additional obligations; it cannot remove rights that applicable law protects.',
      'Before creating an account, you should be able to open and read these Terms and the separate Privacy Policy. Registration requires an affirmative acceptance action. Opening a document, viewing a link, or receiving a device permission prompt is not acceptance of these Terms. Privacy choices that require separate consent remain separate from agreement to these Terms.',
    ],
  },
  {
    title: 'Eligibility and account information',
    paragraphs: [
      'You must be at least 18 years old and legally able to enter into an agreement to create an account under these Terms. These Terms do not establish a service for minors or a parent/guardian consent process.',
      'Provide accurate registration and contact information and keep it reasonably up to date. Where the app permits an anonymous display name, that name does not make the account anonymous to Humaeli or remove the need for accurate account or professional information. Do not impersonate another person or misrepresent your age, role, identity or qualifications.',
      'Keep your password and account access secure. Do not share passwords or one-time passwords. Contact support if you believe an unauthorized person has accessed your account. You are responsible for your own use of the service; this does not make you responsible for a security incident caused by us or remove protections provided by law.',
    ],
  },
  {
    title: 'Services and feature availability',
    paragraphs: [
      'Humaeli provides access to the features shown in the applicable app version, which may include consultant discovery, appointments, text conversations, profile information, selected file sharing and an in-app notification inbox.',
      'Features vary by platform, release and service availability. Your installed Humaeli release determines which features are available, and may include text conversations, audio/video calls, QR scanning, location, push notifications, biometric App Lock, selected file or document sharing, AI chat and wallet or payment flows. A feature shown on another platform or release may not be available in yours.',
      'Do not assume that a feature advertised for the website or another Humaeli service is available in your mobile release. AI functionality is available only where it is shown and enabled in the installed release, with its applicable disclosures and permissions. These Terms do not authorize undisclosed AI processing of your conversations.',
      'We do not guarantee continuous availability, an immediate consultant response, a particular appointment slot, or a specific wellness outcome. We will take reasonable care in providing the service. Material service changes should be communicated where appropriate, and any rights you have under applicable law remain unaffected.',
    ],
  },
  {
    title: 'Wellness information and professional services',
    paragraphs: [
      'General wellness information and platform content are for information and support. They do not, by themselves, establish a diagnosis, prescribe treatment, or replace an assessment by an appropriately qualified professional. Do not delay seeking appropriate care because of app content or a message that has not yet received a professional response.',
      'A consultant must identify their professional role accurately and act within their qualifications, permissions and applicable professional requirements. Availability of a profile is not a guarantee of suitability, a particular credential, or a treatment outcome. Ask the consultant about their role, qualifications and the scope of the proposed service when needed.',
      'Whether a particular interaction constitutes regulated medical care depends on the professional, the actual service and applicable law. These Terms do not authorize a person to provide services they are not qualified or legally permitted to provide, and do not replace professional informed-consent or record-keeping requirements.',
      'Nothing in these Terms excludes a duty of care or responsibility that cannot lawfully be excluded.',
    ],
  },
  {
    title: 'Emergencies and urgent risk',
    paragraphs: [
      'Humaeli is not an emergency response service. Messages, support emails and reports may not be monitored immediately. If you or someone else is in immediate danger, contact local emergency services or seek urgent assistance from an appropriate local professional. Do not rely on an app conversation or support email for an emergency response.',
    ],
  },
  {
    title: 'Appointments, fees and cancellations',
    paragraphs: [
      'In the current mobile service, appointment booking and ordinary user chat are free unless the app clearly shows a paid service before you confirm it. Where wallet, earnings, payment or withdrawal features are enabled, the app displays the applicable amount, status and terms. Booking does not create a charge or an entitlement to earnings by itself.',
      'Any test or demonstration balances or transactions shown outside these public mobile workflows have no monetary value and cannot be withdrawn or redeemed. Historical records do not establish that a payment service is currently available.',
      'Confirm the appointment details shown in the app and use available controls to cancel, reject or update an appointment when your plans change. An appointment request is not confirmation of acceptance until the app indicates the applicable status. Contact support if a status appears incorrect.',
      'These Terms do not introduce a cancellation fee or subscription. Any future paid service must present its price, applicable payment terms and required acceptance before a charge is incurred, and must comply with the relevant app-store rules and applicable law. We do not obtain authorization to charge you merely through acceptance of these Terms.',
    ],
  },
  {
    title: 'Consultant responsibilities',
    paragraphs: [
      'Consultants must provide accurate professional information and keep qualifications and permissions current. Do not claim to hold a licence, registration, specialization or affiliation that you do not hold. Provide services only within your competence and applicable professional scope.',
      'Protect information received through the service. Access and use another person\'s information only as necessary for the authorized interaction and lawful professional obligations. Do not disclose private messages, attachments or identifiable health information to unauthorized persons. Professional confidentiality may be subject to lawful exceptions; these Terms do not promise absolute confidentiality in every circumstance.',
      'Do not use the platform for exploitation, discrimination, improper solicitation, unauthorized recording or services prohibited by law. Follow applicable professional requirements concerning consent, safeguarding, documentation and urgent risk. These Terms do not establish employment status, remuneration, revenue sharing or a separate professional-services contract.',
    ],
  },
  {
    title: 'Acceptable use and conversation safety',
    paragraphs: ['Treat other people respectfully. Do not use Humaeli to:'],
    bullets: [
      'Harass, threaten, stalk, discriminate against or exploit another person.',
      'Share child sexual abuse material, non-consensual intimate content, unlawful sexual content or other unlawful material.',
      'Publish another person\'s private information without authority, or upload content you do not have the right to share.',
      'Impersonate a professional, falsify qualifications, manipulate reviews, send spam or make fraudulent claims.',
      'Distribute malware, attempt unauthorized access, bypass account or safety controls, or interfere with the service.',
    ],
    afterBullets: [
      'Use the in-app report and block controls for inappropriate interactions and contact support for concerns. Blocking limits supported future interactions; it does not recall copies already received or erase all existing records. Safety reporting is separate from emergency assistance and account deletion.',
      'We may review reported content and take proportionate action, including restricting content or access, where reasonably necessary for safety, security, these Terms or legal obligations. Where appropriate and legally permitted, we will explain a restriction and provide a way to contact support about a mistake. We do not promise that every item of content is reviewed before it appears.',
    ],
  },
  {
    title: 'Your content and limited permission to operate the service',
    paragraphs: [
      'You retain any rights you hold in messages, photos, documents and other content you submit. Share only content you are entitled to provide, and consider whether a file contains information about another person.',
      'You give us a limited, non-exclusive permission to store, transmit, display to intended recipients and otherwise process that content only as needed to provide the requested service, operate its safety and support functions, and meet applicable legal obligations. This is not a sale of your content or a licence to use private health information in advertising.',
      'A recipient may already have seen or retained information you shared. Available message deletion, blocking and account deletion controls have different effects. Our use and retention of personal data are described in the separate Privacy Policy. This content permission does not replace any consent or other lawful basis required for processing personal data.',
    ],
  },
  {
    title: 'Privacy and security',
    paragraphs: [
      'Read the Humaeli mobile Privacy Policy separately from these Terms. The currently published mobile policy is available at https://chatbot-backend-production-82fb.up.railway.app/privacy/ios. The Privacy Policy explains the personal information, health-related information, conversations and selected files processed to provide the service and the relevant provider and retention practices.',
      'The absence of camera, microphone, location or notification permission prompts does not mean that the app collects no personal data. App-store privacy disclosures must remain accurate for the actual release and its SDKs.',
      'Use of HTTPS and secure account-token storage does not mean that stored conversations are end-to-end encrypted. No internet service can promise absolute security. Report suspected security or privacy issues to support@humaeli.com. Withdrawing a device permission or uninstalling the app does not itself delete your account or existing server records.',
    ],
  },
  {
    title: 'Account closure, retention and deletion',
    paragraphs: [
      'You can request account deletion through Settings > Delete Account. If you cannot access your account, contact support@humaeli.com. We may need to verify ownership to protect you from an unauthorized request. Never send your password or a one-time password to support.',
      'After you confirm deletion, we disable account access, revoke supported active sessions and attempt to erase your account and related live database records during the request, with no waiting period. Deletion is permanent. A known active legal hold or a processing failure can delay erasure; failed processing is retried.',
      'We confirm account deletion only after live database erasure is verified. Third-party provider copies, legacy uploads and backups require separate cleanup verification; the app reports when this confirmation is pending. A limited deletion-job record and cleanup references remain while outstanding work is processed. Contact support@humaeli.com for progress, applicable delays and completion confirmation.',
      'Applicable legal retention obligations and known active legal holds take priority for affected records. This clause does not permit destruction of records that the law requires us to retain.',
    ],
  },
  {
    title: 'Our intellectual property and third-party services',
    paragraphs: [
      'Humaeli\'s branding, application software and other materials supplied by us remain owned by us or the relevant rights holder. Subject to these Terms, you may use the app for its intended purposes. This does not give you ownership of Humaeli\'s name, software or other proprietary materials. Rights provided by applicable law are not restricted.',
      'The app may use third-party authentication, storage, delivery or other services. Where separate third-party terms apply to a service you choose, those terms should be made available as appropriate. Third-party availability is outside our complete control, but using a provider does not remove our responsibilities under applicable law. Do not share another service\'s credentials with Humaeli support.',
    ],
  },
  {
    title: 'Suspension, ending use and changes to these Terms',
    paragraphs: [
      'You may stop using Humaeli at any time. Stopping use does not itself erase your account; use the deletion process if you want to request account-data removal.',
      'We may suspend or end access where reasonably necessary to address a serious breach, fraud, security risk, risk of harm or legal obligation. Restrictions should be proportionate, and support should be available to review an apparent error where appropriate. Suspending an account is not a substitute for processing a valid deletion request.',
      'If these Terms materially change, we will identify the updated version and effective date and communicate the change as appropriate. Where fresh acceptance or separate consent is required, we will obtain it rather than treating the mere opening of the app as consent to every change. Changes do not retrospectively remove rights that have already accrued.',
    ],
  },
  {
    title: 'Responsibility and protected rights',
    paragraphs: [
      'Each party remains responsible for its own conduct and for obligations imposed by applicable law. We do not promise that the app will produce a particular clinical or personal outcome. This does not exclude liability for fraud, deliberate misconduct, unlawful data handling, professional negligence or any other responsibility that cannot lawfully be excluded.',
      'These Terms do not impose an arbitrary liability cap, a broad user indemnity, mandatory arbitration or a waiver of consumer rights. Any later additional limitation must be lawful, fair and disclosed in an updated version of these Terms.',
    ],
  },
  {
    title: 'Complaints, applicable law and contact',
    paragraphs: [
      'Contact support@humaeli.com for service, account, privacy or Terms questions. Describe the issue and provide only the information needed to identify your request. Do not include passwords or one-time passwords.',
      'These Terms are governed by Indian law, subject to any mandatory protections and remedies applicable to the user. Nothing in these Terms prevents a person from approaching a competent court, consumer forum, regulator or other authority where the law permits. These Terms do not choose an exclusive court, require arbitration or remove statutory complaint rights.',
      'Contact support@humaeli.com for the applicable complaint or escalation contact. This contact channel does not limit any statutory complaint rights.',
    ],
  },
];

// Keep every clause from the 15-section legal document, while presenting it
// as 10 clear, expandable points.
const TERM_SLIDES = [
  { title: 'Account & agreement', sections: [0, 1] },
  { title: 'Service availability', sections: [2] },
  { title: 'Wellness & urgent safety', sections: [3, 4] },
  { title: 'Appointments & fees', sections: [5] },
  { title: 'Consultant responsibilities', sections: [6] },
  { title: 'Acceptable use', sections: [7] },
  { title: 'Content & privacy', sections: [8, 9] },
  { title: 'Account deletion', sections: [10] },
  { title: 'Ownership & service changes', sections: [11, 12] },
  { title: 'Responsibility & complaints', sections: [13, 14] },
];

const MobileTermsAndConditions = ({
  accentColor = '#2563EB',
  accentTint = '#EFF6FF',
  onOpenPrivacy,
}) => {
  const [expandedPoint, setExpandedPoint] = useState(null);
  const openWebsite = () => Linking.openURL('https://humaeli.com').catch(() => {});
  const emailSupport = () => Linking.openURL('mailto:support@humaeli.com').catch(() => {});
  const togglePoint = (index) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedPoint((current) => (current === index ? null : index));
  };

  return (
    <View>
      <View style={[styles.hero, { backgroundColor: accentTint, borderColor: `${accentColor}30` }]}>
        <View style={[styles.heroIcon, { backgroundColor: accentColor }]}>
          <Ionicons name="document-text-outline" size={24} color="#fff" />
        </View>
        <Text style={styles.title}>Terms &amp; Conditions</Text>
        <Text style={styles.subtitle}>
          Mobile app Terms · Same document used for User and Consultant signup
        </Text>
        <View style={styles.metaRow}>
          <View style={[styles.metaPill, { backgroundColor: accentColor }]}>
            <Text style={styles.metaPillText}>Version 1.1</Text>
          </View>
          <Text style={styles.effectiveDate}>Effective date: 17 November 2026</Text>
        </View>
      </View>

      <Text style={styles.intro}>
        These Terms &amp; Conditions describe the use of the Humaeli mobile application by individual users and consultants. Read them together with the separate Privacy Policy before creating an account.
      </Text>

      <View style={styles.pointsHeading}>
        <Text style={styles.pointsHeadingTitle}>TERMS IN 10 POINTS</Text>
        <Text style={styles.pointsHeadingSub}>Tap a point to read its complete terms</Text>
      </View>

      <View style={styles.accordion}>
        {TERM_SLIDES.map((slide, slideIndex) => {
          const open = expandedPoint === slideIndex;
          return (
            <View key={slide.title} style={[styles.accordionCard, open && { borderColor: `${accentColor}55` }]}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                activeOpacity={0.78}
                onPress={() => togglePoint(slideIndex)}
                style={styles.accordionHeader}
              >
                <View style={[styles.accordionNumber, { backgroundColor: open ? accentColor : accentTint }]}>
                  <Text style={[styles.accordionNumberText, { color: open ? '#fff' : accentColor }]}>
                    {slideIndex + 1}
                  </Text>
                </View>
                <View style={styles.accordionTitleWrap}>
                  <Text style={styles.pointTitle}>{slide.title}</Text>
                  <Text style={styles.pointSummary}>
                    {slide.sections.map((index) => TERMS_SECTIONS[index].title).join(' · ')}
                  </Text>
                </View>
                <View style={[styles.chevronWrap, { backgroundColor: open ? accentTint : '#F8FAFC' }]}>
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={open ? accentColor : '#64748B'}
                  />
                </View>
              </TouchableOpacity>

              {open ? (
                <View style={styles.accordionBody}>
                  {slide.sections.map((sectionIndex, itemIndex) => {
                    const section = TERMS_SECTIONS[sectionIndex];
                    return (
                      <View
                        key={section.title}
                        style={[styles.slideSection, itemIndex > 0 && styles.slideSectionDivider]}
                      >
                        <View style={styles.sectionHeader}>
                          <View style={[styles.sectionNumber, { backgroundColor: accentTint }]}>
                            <Text style={[styles.sectionNumberText, { color: accentColor }]}>{sectionIndex + 1}</Text>
                          </View>
                          <Text style={styles.sectionTitle}>{section.title}</Text>
                        </View>

                        {section.paragraphs.map((paragraph) => (
                          <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>
                        ))}

                        {section.bullets?.map((bullet) => (
                          <View key={bullet} style={styles.bulletRow}>
                            <View style={[styles.bullet, { backgroundColor: accentColor }]} />
                            <Text style={styles.bulletText}>{bullet}</Text>
                          </View>
                        ))}

                        {section.afterBullets?.map((paragraph) => (
                          <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>
                        ))}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={[styles.contactCard, { backgroundColor: accentTint }]}>
        <Ionicons name="help-circle-outline" size={24} color={accentColor} />
        <View style={styles.contactBody}>
          <Text style={styles.contactTitle}>Questions about these Terms?</Text>
          <View style={styles.contactActions}>
            <TouchableOpacity onPress={emailSupport} activeOpacity={0.75}>
              <Text style={[styles.contactLink, { color: accentColor }]}>support@humaeli.com</Text>
            </TouchableOpacity>
            <Text style={styles.contactSeparator}>·</Text>
            <TouchableOpacity onPress={openWebsite} activeOpacity={0.75}>
              <Text style={[styles.contactLink, { color: accentColor }]}>humaeli.com</Text>
            </TouchableOpacity>
          </View>
          {onOpenPrivacy ? (
            <TouchableOpacity style={styles.privacyLink} onPress={onOpenPrivacy} activeOpacity={0.75}>
              <Text style={[styles.contactLink, { color: accentColor }]}>Read the separate Privacy Policy</Text>
              <Ionicons name="arrow-forward" size={15} color={accentColor} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
  },
  heroIcon: {
    alignItems: 'center',
    borderRadius: 14,
    height: 48,
    justifyContent: 'center',
    marginBottom: 12,
    width: 48,
  },
  title: { color: '#0F172A', fontSize: 22, fontWeight: '900', textAlign: 'center' },
  subtitle: { color: '#475569', fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: 'center' },
  metaRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 14 },
  metaPill: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  metaPillText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  effectiveDate: { color: '#475569', fontSize: 11.5, fontWeight: '700' },
  intro: { color: '#334155', fontSize: 14, lineHeight: 21, marginHorizontal: 2, marginVertical: 18 },
  pointsHeading: { marginBottom: 12, paddingHorizontal: 2 },
  pointsHeadingTitle: { color: '#64748B', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  pointsHeadingSub: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  accordion: { gap: 10 },
  accordionCard: {
    backgroundColor: '#fff',
    borderColor: '#E8EDF3',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  accordionHeader: { alignItems: 'center', flexDirection: 'row', gap: 11, padding: 14 },
  accordionNumber: { alignItems: 'center', borderRadius: 11, height: 38, justifyContent: 'center', width: 38 },
  accordionNumberText: { fontSize: 14, fontWeight: '900' },
  accordionTitleWrap: { flex: 1 },
  pointTitle: { color: '#0F172A', fontSize: 14.5, fontWeight: '900', lineHeight: 20 },
  pointSummary: { color: '#94A3B8', fontSize: 11.5, lineHeight: 16, marginTop: 2 },
  chevronWrap: { alignItems: 'center', borderRadius: 10, height: 32, justifyContent: 'center', width: 32 },
  accordionBody: { borderTopColor: '#EEF2F7', borderTopWidth: 1, paddingBottom: 8, paddingHorizontal: 16, paddingTop: 16 },
  slideSection: { width: '100%' },
  slideSectionDivider: { borderTopColor: '#E8EDF3', borderTopWidth: 1, marginTop: 6, paddingTop: 16 },
  sectionHeader: { alignItems: 'flex-start', flexDirection: 'row', gap: 10, marginBottom: 10 },
  sectionNumber: { alignItems: 'center', borderRadius: 11, height: 30, justifyContent: 'center', width: 30 },
  sectionNumberText: { fontSize: 13, fontWeight: '900' },
  sectionTitle: { color: '#0F172A', flex: 1, fontSize: 15.5, fontWeight: '900', lineHeight: 21, paddingTop: 4 },
  paragraph: { color: '#475569', fontSize: 13, lineHeight: 20, marginBottom: 10 },
  bulletRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 9, paddingBottom: 8 },
  bullet: { borderRadius: 3, height: 6, marginTop: 7, width: 6 },
  bulletText: { color: '#475569', flex: 1, fontSize: 13, lineHeight: 20 },
  contactCard: { alignItems: 'flex-start', borderRadius: 16, flexDirection: 'row', gap: 12, marginTop: 4, padding: 16 },
  contactBody: { flex: 1 },
  contactTitle: { color: '#0F172A', fontSize: 14, fontWeight: '900' },
  contactActions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
  contactLink: { fontSize: 12.5, fontWeight: '800' },
  contactSeparator: { color: '#94A3B8', fontSize: 13 },
  privacyLink: { alignItems: 'center', alignSelf: 'flex-start', flexDirection: 'row', gap: 5, marginTop: 10 },
});

export default MobileTermsAndConditions;
