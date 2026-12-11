import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, FlatList, Image, Linking, Modal, NativeModules, Platform, Pressable, Share, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../../../../components/TranslatedText';
import RNFS from 'react-native-fs';
import LinearGradient from 'react-native-linear-gradient';
import { saveQrCard } from '../../../../utils/saveQrImage';
import AppIcon from '../icons/AppIcon';
import ShareTargetSheet from './ShareTargetSheet';
import QrCardPreview from './QrCardPreview';
import { useToast } from '../../../../components/common/ToastProvider';
import { createDoctorStyles } from '../theme';
import { CLINICIAN_GRADIENT } from '../../../../theme/palette';
import axiosInstance, { API_BASE_URL, TUNNEL_HEADERS } from '../../../../axiosConfig';
import { getStoredDoctorUser } from '../api/doctorAppointments';
import { clinicPhotoUrl, loadDoctorClinics } from '../api/doctorClinics';
import { PUBLIC_WEB_APP_URL } from '../../../../config';

const SERVER_ROOT = API_BASE_URL.replace(/\/+$/, '').replace(/\/api$/, '');

// The dev server builds walk-in links on its own frontend origin
// (http://localhost:5173/walkin/…), which no patient's phone can open. Share /
// open those on the public web app instead; real public links pass through.
const publicWalkinUrl = (url) => {
  const value = String(url || '');
  const match = /^https?:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2)(?::\d+)?(\/.*)?$/i.exec(value);
  return match ? `${PUBLIC_WEB_APP_URL.replace(/\/+$/, '')}${match[1] || ''}` : value;
};
// Text on the shared QR card (native shareQrCard) and its in-sheet preview.
const QR_CARD_TEXT = {
  caption: "Scan to join today's queue",
  hint: 'Open your phone camera or any QR scanner and point it at the code.',
  footer: 'Walk-in booking  |  Provided by Humaeli',
};
// The LED page refreshes every 3s; the in-app preview only needs to look live.
const PREVIEW_POLL_MS = 5000;

const clinicLogoUrl = (value) => clinicPhotoUrl(value);
const clinicLogoValue = (item) => (
  item?.clinic?.logo
  || item?.clinic?.clinic_logo
  || item?.clinic?.clinicLogo
  || item?.clinic?.clinic_logo_url
  || item?.clinic?.clinicLogoUrl
  || item?.clinic?.logo_url
  || item?.clinic?.logoUrl
  || item?.logo
  || item?.clinic_logo
  || item?.clinicLogo
  || item?.clinic_logo_url
  || item?.clinicLogoUrl
  || item?.logo_url
  || item?.logoUrl
  || ''
);
const cacheClinicLogo = async (value, fileName) => {
  const url = clinicLogoUrl(value);
  if (!url) return '';
  if (/^(file:|content:|data:)/i.test(url)) return url.replace(/^file:\/\//i, '');
  const target = `${RNFS.CachesDirectoryPath}/${fileName}`;
  await RNFS.downloadFile({ fromUrl: url, toFile: target, headers: TUNNEL_HEADERS }).promise;
  return target;
};

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;

// The backend only serves the signed-in doctor's own clinics, keyed by their
// Mongo _id (anything else is a 403 that hid this whole section). Stored user
// data can also carry a different `doctor_id`, so prefer an ObjectId.
const OBJECT_ID = /^[a-f0-9]{24}$/i;
const resolveDoctorId = (user, fallback) => {
  const candidates = [
    user?.id, user?._id, user?.user?._id, user?.user?.id, user?.data?.user?._id, user?.data?._id,
    user?.doctor_id, user?.doctorId, user?.user_id, user?.userId, fallback,
  ].filter((v) => v !== undefined && v !== null && String(v).trim() !== '').map(String);
  return candidates.find((v) => OBJECT_ID.test(v)) || candidates[0] || '';
};

export default function ClinicQrLedSection({ doctorId: doctorIdProp }) {
  const { showToast } = useToast();
  const [doctorId, setDoctorId] = useState('');
  const [idChecked, setIdChecked] = useState(false);
  useEffect(() => {
    let active = true;
    getStoredDoctorUser().then((user) => {
      if (!active) return;
      setDoctorId(resolveDoctorId(user, doctorIdProp));
      setIdChecked(true);
    });
    return () => { active = false; };
  }, [doctorIdProp]);
  const [clinics, setClinics] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [room, setRoom] = useState('');
  const [savingRoom, setSavingRoom] = useState(false);
  const [roomNotice, setRoomNotice] = useState(null);
  // In-app share sheet (apps open full screen; see ShareTargetSheet).
  const [shareSheet, setShareSheet] = useState({ visible: false, loading: false, targets: [] });
  const [queue, setQueue] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const loadClinics = useCallback(async () => {
    if (!doctorId) return;
    setLoading(true);
    setError('');
    try {
      const response = await axiosInstance.get(`/api/qr/doctors/${encodeURIComponent(doctorId)}/clinics`);
      const items = response.data?.data?.clinics || [];
      // Some Railway deployments return the QR mapping before the newer logo
      // field is included in that response. Merge the canonical clinic list as
      // a fallback so the logo still reaches the QR preview and native card.
      let clinicLogoFallback = [];
      try {
        const clinicRows = await loadDoctorClinics(doctorId);
        clinicLogoFallback = clinicRows.filter((clinic) => clinic.logo);
      } catch {
        // The QR endpoint remains the source of truth if the fallback call is unavailable.
      }
      const mergedItems = items.map((item) => {
        const clinicId = item?.clinic?.id
          || item?.clinic?._id
          || item?.clinic?.clinic_id
          || item?.clinic?.clinicId
          || item?.clinicId
          || item?.doctorClinicId;
        const clinicName = String(
          item?.clinic?.name
          || item?.clinic?.clinic_name
          || item?.clinic?.clinicName
          || '',
        ).trim().toLowerCase();
        const fallbackClinic = clinicLogoFallback.find((clinic) => (
          String(clinic.id) === String(clinicId)
          || (clinicName && String(clinic.name || '').trim().toLowerCase() === clinicName)
        ));
        const fallbackLogo = fallbackClinic?.logo;
        return fallbackLogo
          ? { ...item, clinic: { ...item.clinic, logo: fallbackLogo } }
          : item;
      });
      setClinics(mergedItems);
      setSelectedId((current) =>
        mergedItems.some((c) => c.doctorClinicId === current) ? current : mergedItems[0]?.doctorClinicId || '');
    } catch (err) {
      setClinics([]);
      setError(errorMessage(err, 'Unable to load clinics. Please retry.'));
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => { loadClinics(); }, [loadClinics]);
  useEffect(() => {
    if (idChecked && !doctorId) {
      setLoading(false);
      setError('Doctor ID not found. Please sign in again.');
    }
  }, [idChecked, doctorId]);

  const selected = clinics.find((c) => c.doctorClinicId === selectedId);
  const selectedLogoUrl = clinicLogoUrl(clinicLogoValue(selected));
  const ledUrl = selected?.ledPath ? `${SERVER_ROOT}${selected.ledPath}` : '';

  useEffect(() => {
    setRoom(selected?.clinic?.room || '');
    setRoomNotice(null);
  }, [selectedId, selected?.clinic?.room]);

  // Live mini LED preview — polls the same queue feed as the LED page, only
  // while the app is in the foreground.
  const queueRequest = useRef(0);
  useEffect(() => {
    setQueue(null);
    if (!selectedId) return undefined;
    let cancelled = false;
    const poll = async () => {
      if (AppState.currentState !== 'active') return;
      const requestNo = ++queueRequest.current;
      try {
        const response = await axiosInstance.get(`/api/qr/walkin/${encodeURIComponent(selectedId)}/queue`);
        if (!cancelled && requestNo === queueRequest.current) setQueue(response.data || null);
      } catch {
        // The preview is decorative; the LED page keeps working regardless.
      }
    };
    poll();
    const timer = setInterval(poll, PREVIEW_POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [selectedId]);

  const saveRoom = async () => {
    if (!selected || savingRoom) return;
    const value = room.trim();
    if (!value || value.length > 100) {
      setRoomNotice({ error: true, text: 'Enter a room number between 1 and 100 characters' });
      return;
    }
    const targetId = selected.doctorClinicId;
    setSavingRoom(true);
    setRoomNotice(null);
    try {
      const response = await axiosInstance.patch(
        `/api/qr/walkin/${encodeURIComponent(targetId)}/room`, { roomNumber: value });
      const saved = response.data?.data?.roomNumber ?? value;
      setClinics((items) => items.map((c) =>
        c.doctorClinicId === targetId ? { ...c, clinic: { ...c.clinic, room: saved } } : c));
      setRoomNotice({ error: false, text: 'Room saved. The connected LED will update automatically.' });
    } catch (err) {
      setRoomNotice({ error: true, text: errorMessage(err, 'Unable to save room. Please retry.') });
    } finally {
      setSavingRoom(false);
    }
  };

  // walkinQrCode is a PNG data URL generated by the backend. Saved to
  // Downloads with a "Download complete" notification that opens it.
  const downloadQr = async () => {
    if (!String(selected?.walkinQrCode || '').includes(',')) return;
    const safeName = String(selected.clinic?.name || 'clinic').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    try {
      const { clinicName, link } = shareMessage();
      const logoPath = selectedLogoUrl
        ? await cacheClinicLogo(clinicLogoValue(selected), `${safeName}-logo.png`)
        : '';
      await saveQrCard(selected.walkinQrCode, `${safeName}-walkin-qr`, {
        clinicName,
        doctorName: selected.doctor?.name || '',
        caption: QR_CARD_TEXT.caption,
        hint: QR_CARD_TEXT.hint,
        footer: QR_CARD_TEXT.footer,
        logoPath,
        gradientFrom: CLINICIAN_GRADIENT[0],
        gradientTo: CLINICIAN_GRADIENT[1],
        message: `Scan this QR to book your walk-in token at ${clinicName}.${link ? `\nOr open: ${link}` : ''}`,
      });
      showToast(Platform.OS === 'android' ? 'QR saved to Downloads' : 'QR saved');
    } catch (err) {
      console.warn('Clinic QR download error:', err?.message);
      showToast('Could not save QR. Please share the link instead.');
    }
  };

  // Shares the QR as an image card (clinic name, QR, "scan" caption), the way
  // payment apps share a QR — WhatsApp gets the picture with the link as its
  // caption. Opens the in-app share sheet first: the picked app is launched
  // directly (full screen; the system sheet opens it as a floating window on
  // ColorOS). Older native builds fall back to the system sheet / the link.
  const shareMessage = () => {
    const clinicName = selected?.clinic?.name || 'Clinic';
    const link = selected?.walkinQrUrl ? publicWalkinUrl(selected.walkinQrUrl) : '';
    return { clinicName, link, message: `Scan this QR to book your walk-in token at ${clinicName}.${link ? `\nOr open: ${link}` : ''}` };
  };

  const shareLink = () => {
    const { clinicName, link, message } = shareMessage();
    if (!link) return;
    Share.share({ title: clinicName, message }).catch(() => {});
  };

  // target: { packageName, className } from the sheet, or null for the system sheet.
  const shareQrCardTo = async (target) => {
    if (!selected) return;
    const { clinicName, message } = shareMessage();
    const base64 = String(selected.walkinQrCode || '').split(',')[1];
    const native = NativeModules.PdfFileOpener;
    if (Platform.OS !== 'android' || !base64 || !native?.shareQrCard) {
      shareLink();
      return;
    }
    try {
      const safeName = String(clinicName).replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'clinic';
      const qrPath = `${RNFS.CachesDirectoryPath}/${safeName}-qr-raw.png`;
      await RNFS.writeFile(qrPath, base64, 'base64');
      const logoPath = selectedLogoUrl
        ? await cacheClinicLogo(clinicLogoValue(selected), `${safeName}-logo.png`)
        : '';
      await native.shareQrCard({
        qrPath,
        clinicName,
        doctorName: selected.doctor?.name || '',
        caption: QR_CARD_TEXT.caption,
        hint: QR_CARD_TEXT.hint,
        footer: QR_CARD_TEXT.footer,
        logoPath,
        gradientFrom: CLINICIAN_GRADIENT[0],
        gradientTo: CLINICIAN_GRADIENT[1],
        fileName: `${safeName}-walkin-qr`,
        title: 'Share clinic QR',
        message,
        targetPackage: target?.packageName || '',
        targetClass: target?.className || '',
      });
    } catch (err) {
      console.warn('Clinic QR share error:', err?.message);
      if (target) showToast('Could not open that app. Try another one.');
      else shareLink();
    }
  };

  const shareQr = async () => {
    if (!selected) return;
    const native = NativeModules.PdfFileOpener;
    if (Platform.OS !== 'android' || !native?.getShareTargets || !String(selected.walkinQrCode || '').includes(',')) {
      shareQrCardTo(null);
      return;
    }
    setShareSheet({ visible: true, loading: true, targets: [] });
    try {
      const targets = await native.getShareTargets('image/png');
      setShareSheet({ visible: true, loading: false, targets: Array.isArray(targets) ? targets : [] });
    } catch (err) {
      console.warn('Share targets error:', err?.message);
      setShareSheet({ visible: false, loading: false, targets: [] });
      shareQrCardTo(null);
    }
  };

  const closeShareSheet = () => setShareSheet((v) => ({ ...v, visible: false }));
  const pickShareTarget = (target) => { closeShareSheet(); shareQrCardTo(target); };
  const shareViaSystemSheet = () => { closeShareSheet(); shareQrCardTo(null); };

  const openUrl = (url) => {
    if (!url) return;
    Linking.openURL(url).catch(() => showToast('Could not open link'));
  };

  // No clipboard module in this app — the share sheet offers "Copy".
  const shareLedLink = () => {
    if (!ledUrl) return;
    Share.share({
      title: 'Clinic LED display',
      message: `Open this on the computer or smart TV connected to the clinic LED:\n${ledUrl}`,
    }).catch(() => {});
  };

  return (
    <View style={s.wrap}>
      <View style={s.sectionHead}>
        <View style={s.sectionIcon}><AppIcon name="qr" size={17} color="#0D9488" /></View>
        <View style={s.flex}>
          <Text style={s.sectionTitle}>Clinic QR Code</Text>
          <Text style={s.sectionSub}>Select a clinic to view its appointment QR and live LED display.</Text>
        </View>
        <Pressable
          onPress={loadClinics}
          disabled={loading || savingRoom}
          hitSlop={8}
          style={({ pressed }) => [s.refresh, pressed && s.pressed]}
          accessibilityLabel="Refresh clinics"
        >
          <AppIcon name="refresh" size={17} color="#0D9488" />
        </Pressable>
      </View>

      {loading && (
        <View style={s.stateBox}><ActivityIndicator color="#0D9488" /><Text style={s.stateText}>Fetching clinics...</Text></View>
      )}
      {!loading && !!error && (
        <View style={s.stateBox}>
          <Text style={s.errorText}>{error}</Text>
          <Outline icon="refresh" text="Retry" onPress={loadClinics} />
        </View>
      )}
      {/* Rendered for any clinic count (it sat inside the multi-clinic block before). */}
      <ShareTargetSheet
        visible={shareSheet.visible}
        title="Share clinic QR"
        preview={selected ? (
          <QrCardPreview
            width={150}
            qrUri={selected.walkinQrCode}
            logoUri={selectedLogoUrl}
            clinicName={selected.clinic?.name || 'Clinic'}
            doctorName={selected.doctor?.name || ''}
            caption={QR_CARD_TEXT.caption}
            hint={QR_CARD_TEXT.hint}
            footer={QR_CARD_TEXT.footer}
            gradient={CLINICIAN_GRADIENT}
          />
        ) : null}
        loading={shareSheet.loading}
        targets={shareSheet.targets}
        onPick={pickShareTarget}
        onMore={shareViaSystemSheet}
        onClose={closeShareSheet}
      />

      {!loading && !error && !clinics.length && (
        <View style={s.stateBox}>
          <AppIcon name="pin" size={22} color="#98A2B3" />
          <Text style={s.stateText}>Add a clinic in Clinic Settings to view its QR.</Text>
        </View>
      )}

      {/* One "Select Clinic" dropdown instead of a row of chips, which didn't
          scale once a doctor has many clinics. */}
      {!loading && !error && clinics.length > 1 && (
        <>
          <Pressable
            disabled={savingRoom}
            onPress={() => setPickerOpen(true)}
            style={({ pressed }) => [s.dropdown, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Select clinic"
          >
            <View style={s.dropdownIcon}><AppIcon name="pin" size={16} color="#0D9488" /></View>
            <View style={s.flex}>
              <Text style={s.dropdownLabel}>Select Clinic · {clinics.length}</Text>
              <Text translate={false} style={s.dropdownValue} numberOfLines={1}>{selected?.clinic?.name || 'Choose a clinic'}</Text>
            </View>
            <AppIcon name="chevron-down" size={16} color="#475467" strokeWidth={2.4} />
          </Pressable>
          <ClinicPickerModal
            visible={pickerOpen}
            clinics={clinics}
            selectedId={selectedId}
            onSelect={(id) => { setSelectedId(id); setPickerOpen(false); }}
            onClose={() => setPickerOpen(false)}
          />
        </>
      )}

      {!loading && !error && !!selected && (
        <>
          <View style={s.qrCard}>
            <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.qrHeader}>
              {!!selectedLogoUrl && <Image source={{ uri: selectedLogoUrl, headers: TUNNEL_HEADERS }} style={s.qrLogo} resizeMode="contain" />}
              <Text translate={false} style={s.clinicName} numberOfLines={2}>{selected.clinic?.name}</Text>
              <Text translate={false} style={s.doctorName}>{selected.doctor?.name}</Text>
              {!!selected.clinic?.room && (
                <View style={s.roomBadge}><Text style={s.roomBadgeText}>Room <Text translate={false}>{selected.clinic.room}</Text></Text></View>
              )}
            </LinearGradient>
            <View style={s.qrBody}>
              <View style={s.qrFrame}>
                {selected.walkinQrCode ? (
                  <Image source={{ uri: selected.walkinQrCode }} style={s.qrImage} resizeMode="contain" />
                ) : (
                  <ActivityIndicator color="#0D9488" />
                )}
              </View>
              <Text style={s.scanText}>Scan to join today's queue at <Text translate={false}>{selected.clinic?.name}</Text>.</Text>
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.cardLabel}>QR MANAGEMENT</Text>
            <Pressable style={s.primaryWrap} onPress={downloadQr}>
              <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.primary}>
                <AppIcon name="download" size={17} color="#FFF" />
                <Text style={s.primaryText}>Download QR</Text>
              </LinearGradient>
            </Pressable>
            <View style={s.two}>
              <Outline icon="send" text="Share QR" onPress={shareQr} />
              <Outline icon="globe" text="Open Page" onPress={() => openUrl(publicWalkinUrl(selected.walkinQrUrl))} />
            </View>
          </View>

          <View style={s.card}>
            <View style={s.ledHead}>
              <AppIcon name="laptop" size={18} color="#0D9488" />
              <Text style={[s.cardLabel, s.ledTitle]}>CLINIC LED DISPLAY</Text>
              <View style={s.livePill}><View style={s.liveDot} /><Text style={s.liveText}>LIVE</Text></View>
            </View>
            <Text style={s.helper}>Shows this doctor's current and waiting tokens at <Text translate={false}>{selected.clinic?.name}</Text>.</Text>

            <LedPreview queue={queue} room={selected.clinic?.room} />

            <Text style={s.inputLabel}>Doctor room number at this clinic</Text>
            <View style={s.roomRow}>
              <TextInput
                value={room}
                onChangeText={setRoom}
                maxLength={100}
                editable={!savingRoom}
                placeholder="e.g. 101 or OPD-2"
                placeholderTextColor="#98A2B3"
                returnKeyType="done"
                onSubmitEditing={saveRoom}
                style={s.roomInput}
              />
              <Pressable onPress={saveRoom} disabled={savingRoom} style={[s.saveBtn, savingRoom && s.disabled]}>
                {savingRoom ? <ActivityIndicator color="#FFF" size="small" /> : <Text style={s.saveText}>Save</Text>}
              </Pressable>
            </View>
            {!!roomNotice && (
              <Text style={[s.notice, roomNotice.error && s.noticeError]}>{roomNotice.text}</Text>
            )}

            <Pressable style={[s.primaryWrap, s.ledOpen]} onPress={() => openUrl(ledUrl)}>
              <LinearGradient colors={CLINICIAN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.primary}>
                <AppIcon name="laptop" size={17} color="#FFF" />
                <Text style={s.primaryText}>Open LED Screen</Text>
              </LinearGradient>
            </Pressable>
            {/* The link itself isn't printed: "Share LED Link" sends it
                (WhatsApp, email, copy…) and "Open LED Screen" opens it. */}
            <View style={s.two}>
              <Outline icon="send" text="Share LED Link" onPress={shareLedLink} />
            </View>

            <Text style={s.stepsTitle}>How to connect the LED screen</Text>
            <Step n="1" text="Share the LED link to the laptop or smart TV connected to the outside LED (WhatsApp, email)." />
            <Step n="2" text="Open the link there and press F11 for full screen." />
            <Step n="3" text="Keep that device awake and connected to the internet." />
            <Step n="4" text="The LED refreshes every 3 seconds. Room changes saved here show up automatically." last />
          </View>
        </>
      )}

      {!selected && (
        <View style={s.card}>
          <View style={s.ledHead}>
            <AppIcon name="laptop" size={18} color="#0D9488" />
            <Text style={[s.cardLabel, s.ledTitle]}>CLINIC LED DISPLAY</Text>
          </View>
          <Text style={s.helper}>
            {loading
              ? 'Loading your clinics...'
              : error
                ? 'The LED display is set up per clinic. Load your clinics to connect it.'
                : 'Add a clinic in Clinic Settings, then connect its LED display here.'}
          </Text>
          <LedPreview queue={null} room="" />
          {!loading && !!error && (
            <View style={s.two}><Outline icon="refresh" text="Retry" onPress={loadClinics} /></View>
          )}
        </View>
      )}
    </View>
  );
}

function LedPreview({ queue, room }) {
  const current = queue?.current?.token;
  const next = queue?.nextTokens || [];
  return (
    <View style={s.led}>
      <View style={s.ledTop}>
        <Text style={s.ledCaption}>NOW SERVING</Text>
        {!!room && <Text translate={false} style={s.ledRoom}>ROOM {room}</Text>}
      </View>
      <Text translate={false} style={s.ledToken}>{current ?? '--'}</Text>
      <View style={s.ledNextRow}>
        <Text style={s.ledCaption}>NEXT</Text>
        {next.length ? next.map((token) => (
          <View key={String(token)} style={s.ledNextChip}>
            <Text translate={false} style={s.ledNextText}>{token}</Text>
          </View>
        )) : <Text style={s.ledMuted}>No one waiting</Text>}
      </View>
      <View style={s.ledStats}>
        <LedStat label="Waiting" value={queue?.waitingCount} />
        <LedStat label="Done" value={queue?.completedCount} />
        <LedStat label="Total" value={queue?.totalPatients} />
      </View>
    </View>
  );
}

function LedStat({ label, value }) {
  return (
    <View style={s.ledStat}>
      <Text translate={false} style={s.ledStatValue}>{value ?? 0}</Text>
      <Text style={s.ledStatLabel}>{label}</Text>
    </View>
  );
}

function Step({ n, text, last }) {
  return (
    <View style={[s.step, last && s.stepLast]}>
      <View style={s.stepNo}><Text translate={false} style={s.stepNoText}>{n}</Text></View>
      <Text style={s.stepText}>{text}</Text>
    </View>
  );
}

function Outline({ icon, text, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.outline, pressed && s.pressed]}>
      {!!icon && <AppIcon name={icon} size={15} color="#0D9488" />}
      <Text style={s.outlineText}>{text}</Text>
    </Pressable>
  );
}

// Bottom sheet listing the doctor's clinics (name + address); search appears
// once the list is long.
function ClinicPickerModal({ visible, clinics, selectedId, onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const showSearch = clinics.length > 6;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clinics;
    return clinics.filter((c) =>
      `${c.clinic?.name || ''} ${c.clinic?.address || ''}`.toLowerCase().includes(q));
  }, [clinics, query]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onShow={() => setQuery('')}
    >
      <View style={s.pickerBackdrop}>
        <Pressable style={s.pickerBackdropTap} onPress={onClose} />
        <View style={[s.pickerSheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={s.pickerHandle} />
          <View style={s.pickerHeader}>
            <Text style={s.pickerTitle}>Select Clinic</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <AppIcon name="x" size={20} color="#475467" strokeWidth={2.2} />
            </Pressable>
          </View>
          {showSearch && (
            <View style={s.pickerSearch}>
              <AppIcon name="search" size={16} color="#7B8493" strokeWidth={1.9} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search clinic"
                placeholderTextColor="#94A3B8"
                style={s.pickerSearchInput}
                autoCorrect={false}
              />
            </View>
          )}
          <FlatList
            data={rows}
            keyExtractor={(item) => String(item.doctorClinicId)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={s.pickerEmpty}>No clinic found</Text>}
            renderItem={({ item }) => {
              const active = item.doctorClinicId === selectedId;
              return (
                <Pressable
                  onPress={() => onSelect(item.doctorClinicId)}
                  style={({ pressed }) => [s.pickerRow, active && s.pickerRowActive, pressed && s.pickerRowPressed]}
                >
                  <View style={[s.pickerRowIcon, active && s.pickerRowIconActive]}>
                    <AppIcon name="pin" size={15} color={active ? '#0D9488' : '#667085'} />
                  </View>
                  <View style={s.flex}>
                    <Text translate={false} style={[s.pickerRowName, active && s.pickerRowNameActive]} numberOfLines={1}>
                      {item.clinic?.name || 'Clinic'}
                    </Text>
                    {!!item.clinic?.address && (
                      <Text translate={false} style={s.pickerRowSub} numberOfLines={1}>
                        {item.clinic.address}{item.clinic.room ? ` · Room ${item.clinic.room}` : ''}
                      </Text>
                    )}
                  </View>
                  {active && <AppIcon name="check" size={17} color="#0D9488" strokeWidth={2.6} />}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const s = createDoctorStyles({
  wrap: { marginBottom: 22 },
  flex: { flex: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  sectionIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#CCFBF1', alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: '#17243A' },
  sectionSub: { fontSize: 12.5, lineHeight: 17, color: '#667085', marginTop: 2 },
  refresh: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: '#B7E4DF', backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  stateBox: { alignItems: 'center', gap: 10, paddingVertical: 26, backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#D8E3EA' },
  stateText: { fontSize: 14, color: '#526078', textAlign: 'center', paddingHorizontal: 16 },
  errorText: { fontSize: 14, color: '#D92D20', textAlign: 'center', paddingHorizontal: 16 },
  dropdown: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#B7E4DF', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12 },
  dropdownIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#E6F7F5', alignItems: 'center', justifyContent: 'center' },
  dropdownLabel: { fontSize: 11.5, fontWeight: '700', color: '#667085' },
  dropdownValue: { fontSize: 14.5, fontWeight: '800', color: '#17243A', marginTop: 1 },
  pickerBackdrop: { flex: 1, backgroundColor: 'rgba(16,33,63,0.35)', justifyContent: 'flex-end' },
  pickerBackdropTap: { flex: 1 },
  pickerSheet: { maxHeight: '75%', backgroundColor: '#FFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 8 },
  pickerHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#D0D5DD', marginBottom: 10 },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  pickerTitle: { fontSize: 16.5, fontWeight: '800', color: '#17243A' },
  pickerSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderWidth: 1, borderColor: '#D5DAE3', borderRadius: 12, paddingHorizontal: 12, marginBottom: 8 },
  pickerSearchInput: { flex: 1, fontSize: 14, color: '#17243A', paddingVertical: 0 },
  pickerEmpty: { textAlign: 'center', color: '#667085', fontSize: 13, paddingVertical: 24 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12 },
  pickerRowActive: { backgroundColor: '#F0FDFA' },
  pickerRowPressed: { backgroundColor: '#F2F4F7' },
  pickerRowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#F2F4F7', alignItems: 'center', justifyContent: 'center' },
  pickerRowIconActive: { backgroundColor: '#CCFBF1' },
  pickerRowName: { fontSize: 14.5, fontWeight: '700', color: '#17243A' },
  pickerRowNameActive: { color: '#0F766E' },
  pickerRowSub: { fontSize: 12, color: '#667085', marginTop: 1 },
  qrCard: { backgroundColor: '#FFF', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#C8D1DF', shadowColor: '#17243A', shadowOpacity: 0.08, shadowRadius: 8, elevation: 3 },
  qrHeader: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18, alignItems: 'center' },
  qrLogo: { width: 58, height: 58, borderRadius: 12, backgroundColor: '#FFFFFF', padding: 5, marginBottom: 8 },
  clinicName: { fontSize: 19, fontWeight: '800', color: '#FFF', textAlign: 'center' },
  doctorName: { fontSize: 14, color: 'rgba(255,255,255,0.9)', marginTop: 3 },
  roomBadge: { marginTop: 10, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.22)' },
  roomBadgeText: { fontSize: 13, fontWeight: '700', color: '#FFF' },
  qrBody: { alignItems: 'center', padding: 18 },
  qrFrame: { width: 214, height: 214, padding: 8, borderRadius: 14, backgroundColor: '#FFF', borderWidth: 2, borderColor: '#99F6E4', alignItems: 'center', justifyContent: 'center', marginTop: -2 },
  qrImage: { width: 194, height: 194 },
  scanText: { fontSize: 13.5, color: '#526078', marginTop: 14, textAlign: 'center' },
  card: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#C8D1DF', borderRadius: 12, padding: 15, marginTop: 14, shadowColor: '#17243A', shadowOpacity: 0.04, shadowRadius: 4, elevation: 1 },
  cardLabel: { fontSize: 13.5, fontWeight: '700', letterSpacing: 0.7, color: '#344054', marginBottom: 12 },
  primaryWrap: { borderRadius: 9, shadowColor: '#2DD4BF', shadowOpacity: 0.2, shadowRadius: 4, elevation: 2 },
  primary: { height: 48, borderRadius: 9, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700', color: '#FFF' },
  two: { flexDirection: 'row', gap: 10, marginTop: 10 },
  outline: { flex: 1, height: 44, flexDirection: 'row', gap: 7, borderWidth: 1, borderColor: '#B7E4DF', borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7FDFC' },
  outlineText: { fontSize: 14, fontWeight: '600', color: '#0F766E' },
  ledHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  ledTitle: { marginBottom: 0, flex: 1 },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: '#DCFCE7' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#16A34A' },
  liveText: { fontSize: 11, fontWeight: '800', color: '#15803D', letterSpacing: 0.6 },
  helper: { fontSize: 13, lineHeight: 18, color: '#667085', marginBottom: 12 },
  led: { backgroundColor: '#04181B', borderRadius: 12, padding: 14, borderWidth: 2, borderColor: '#0F3B3F' },
  ledTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ledCaption: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: '#5EEAD4' },
  ledRoom: { fontSize: 12, fontWeight: '800', color: '#FDE68A', letterSpacing: 0.8 },
  ledToken: { fontSize: 46, fontWeight: '900', color: '#FDE047', textAlign: 'center', marginVertical: 6, letterSpacing: 2 },
  ledNextRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  ledNextChip: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6, backgroundColor: '#0F3B3F' },
  ledNextText: { fontSize: 14, fontWeight: '800', color: '#E6FFFA' },
  ledMuted: { fontSize: 12.5, color: '#7FA8A4' },
  ledStats: { flexDirection: 'row', marginTop: 12, borderTopWidth: 1, borderTopColor: '#0F3B3F', paddingTop: 10 },
  ledStat: { flex: 1, alignItems: 'center' },
  ledStatValue: { fontSize: 17, fontWeight: '800', color: '#FFF' },
  ledStatLabel: { fontSize: 11, color: '#7FA8A4', marginTop: 1 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: '#344054', marginTop: 16, marginBottom: 7 },
  roomRow: { flexDirection: 'row', gap: 8 },
  roomInput: { flex: 1, height: 46, borderWidth: 1, borderColor: '#C8D1DF', borderRadius: 9, paddingHorizontal: 12, fontSize: 15, color: '#17243A', backgroundColor: '#FFF' },
  saveBtn: { width: 82, height: 46, borderRadius: 9, backgroundColor: '#0D9488', alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.6 },
  saveText: { fontSize: 14.5, fontWeight: '700', color: '#FFF' },
  notice: { fontSize: 12.5, color: '#15803D', marginTop: 7 },
  noticeError: { color: '#D92D20' },
  ledOpen: { marginTop: 16 },
  stepsTitle: { fontSize: 13.5, fontWeight: '700', color: '#344054', marginTop: 16, marginBottom: 6 },
  step: { flexDirection: 'row', gap: 10, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#EEF2F6' },
  stepLast: { borderBottomWidth: 0 },
  stepNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#CCFBF1', alignItems: 'center', justifyContent: 'center' },
  stepNoText: { fontSize: 12, fontWeight: '800', color: '#0F766E' },
  stepText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#475467' },
});
