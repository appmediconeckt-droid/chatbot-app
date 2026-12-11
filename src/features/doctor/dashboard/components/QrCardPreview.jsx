import React from 'react';
import { Image, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../../../../components/TranslatedText';
import { createDoctorStyles } from '../theme';
import { TUNNEL_HEADERS } from '../../../../axiosConfig';

// Small preview of the clinic QR card that gets shared — the same layout the
// native PdfFileOpener.shareQrCard draws on its 1080×1600 canvas, scaled to
// `width`. All sizes below are in that canvas's pixels × k.
const CARD_W = 1080;
const CARD_H = 1600;
const HEADER_H = 548;
const BOX_SIZE = 800;
const BOX_TOP = 402;
const FOOTER_TOP = CARD_H - 80;

export default function QrCardPreview({
  width = 170,
  qrUri,
  logoUri,
  clinicName,
  doctorName,
  caption,
  hint,
  footer,
  gradient = ['#0F766E', '#2DD4BF'],
}) {
  const k = width / CARD_W;
  const px = (n) => n * k;
  const accent = gradient[0];
  const t = (size, extra) => ({ fontSize: px(size), lineHeight: px(size * 1.25), ...extra });

  return (
    <View style={[s.card, { width, height: px(CARD_H), borderRadius: px(48) }]}>
      <LinearGradient colors={gradient} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[s.header, { height: px(HEADER_H) }]}>
        {!!logoUri && <Image source={{ uri: logoUri, headers: TUNNEL_HEADERS }} style={[s.headerLogo, { width: px(216), height: px(160), top: px(36), borderRadius: px(24), padding: px(10) }]} resizeMode="contain" />}
        <Text allowFontScaling={false} translate={false} style={[s.title, t(62, { top: px(220), left: px(70), right: px(70), position: 'absolute' })]} numberOfLines={2}>
          {clinicName}
        </Text>
        {!!doctorName && (
          <Text allowFontScaling={false} translate={false} style={[s.sub, t(38, { top: px(314), left: px(70), right: px(70), position: 'absolute' })]} numberOfLines={1}>
            {doctorName}
          </Text>
        )}
      </LinearGradient>

      <View style={[s.box, { left: px(140), top: px(BOX_TOP), width: px(BOX_SIZE), height: px(BOX_SIZE), borderRadius: px(44) }]}>
        <View style={[s.frame, { margin: px(26), borderRadius: px(30), borderColor: accent }]}>
          {!!qrUri && <Image source={{ uri: qrUri }} style={{ width: px(680), height: px(680) }} resizeMode="contain" />}
        </View>
      </View>

      <View style={[s.below, { top: px(BOX_TOP + BOX_SIZE + 48), paddingHorizontal: px(70) }]}>
        {!!caption && (
          <Text allowFontScaling={false} style={[s.caption, t(48)]} numberOfLines={2}>{caption}</Text>
        )}
        {!!hint && (
          <Text allowFontScaling={false} style={[s.hint, t(34, { marginTop: px(14) })]} numberOfLines={2}>{hint}</Text>
        )}
      </View>

      {!!footer && (
        <View style={[s.footer, { top: px(FOOTER_TOP), left: px(80), right: px(80), paddingTop: px(28) }]}>
          <Text allowFontScaling={false} style={[s.hint, t(30)]} numberOfLines={1}>{footer}</Text>
        </View>
      )}
    </View>
  );
}

const s = createDoctorStyles({
  card: { backgroundColor: '#F1F5F9', overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0' },
  header: { alignItems: 'center', position: 'relative' },
  headerLogo: { backgroundColor: '#FFFFFF' },
  title: { color: '#FFF', fontWeight: '800', textAlign: 'center' },
  sub: { color: 'rgba(255,255,255,0.9)', textAlign: 'center' },
  box: { position: 'absolute', backgroundColor: '#FFF', elevation: 3, shadowColor: '#0F172A', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  frame: { flex: 1, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  below: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  caption: { color: '#0F172A', fontWeight: '800', textAlign: 'center' },
  hint: { color: '#64748B', textAlign: 'center' },
  footer: { position: 'absolute', borderTopWidth: 1, borderTopColor: '#E2E8F0', alignItems: 'center' },
});
