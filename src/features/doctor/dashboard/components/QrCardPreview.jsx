import React from 'react';
import { Image, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../../../../components/TranslatedText';
import { createDoctorStyles } from '../theme';

// Small preview of the clinic QR card that gets shared — the same layout the
// native PdfFileOpener.shareQrCard draws on its 1080×1560 canvas, scaled to
// `width`. All sizes below are in that canvas's pixels × k.
const CARD_W = 1080;
const CARD_H = 1560;

export default function QrCardPreview({
  width = 170,
  qrUri,
  clinicName,
  doctorName,
  room,
  brand = 'Humaeli',
  caption,
  hint,
  footer,
  gradient = ['#0F766E', '#14B8A6'],
}) {
  const k = width / CARD_W;
  const px = (n) => n * k;
  const accent = gradient[0];
  const t = (size, extra) => ({ fontSize: px(size), lineHeight: px(size * 1.25), ...extra });

  return (
    <View style={[s.card, { width, height: px(CARD_H), borderRadius: px(48) }]}>
      <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.header, { height: px(470), paddingTop: px(70), paddingHorizontal: px(80) }]}>
        <Text allowFontScaling={false} translate={false} style={[s.brand, t(34, { letterSpacing: px(10) })]} numberOfLines={1}>
          {String(brand).toUpperCase()}
        </Text>
        <Text allowFontScaling={false} translate={false} style={[s.title, t(62, { marginTop: px(26) })]} numberOfLines={2}>
          {clinicName}
        </Text>
        {!!doctorName && (
          <Text allowFontScaling={false} translate={false} style={[s.sub, t(38, { marginTop: px(14) })]} numberOfLines={1}>
            {doctorName}
          </Text>
        )}
      </LinearGradient>

      <View style={[s.box, { left: px(140), top: px(330), width: px(800), height: px(800), borderRadius: px(44) }]}>
        <View style={[s.frame, { margin: px(26), borderRadius: px(30), borderColor: accent }]}>
          {!!qrUri && <Image source={{ uri: qrUri }} style={{ width: px(680), height: px(680) }} resizeMode="contain" />}
        </View>
      </View>

      <View style={[s.below, { top: px(1130 + 48), paddingHorizontal: px(70) }]}>
        {!!room && (
          <View style={[s.pill, { height: px(64), borderRadius: px(32), paddingHorizontal: px(34), marginBottom: px(34), backgroundColor: `${accent}1C` }]}>
            <Text allowFontScaling={false} translate={false} style={[s.pillText, t(36, { color: accent })]}>Room {room}</Text>
          </View>
        )}
        {!!caption && (
          <Text allowFontScaling={false} style={[s.caption, t(48)]} numberOfLines={2}>{caption}</Text>
        )}
        {!!hint && (
          <Text allowFontScaling={false} style={[s.hint, t(34, { marginTop: px(14) })]} numberOfLines={2}>{hint}</Text>
        )}
      </View>

      {!!footer && (
        <View style={[s.footer, { top: px(CARD_H - 96), left: px(80), right: px(80), paddingTop: px(28) }]}>
          <Text allowFontScaling={false} style={[s.hint, t(30)]} numberOfLines={1}>{footer}</Text>
        </View>
      )}
    </View>
  );
}

const s = createDoctorStyles({
  card: { backgroundColor: '#F1F5F9', overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0' },
  header: { alignItems: 'center' },
  brand: { color: 'rgba(255,255,255,0.86)', fontWeight: '700', textAlign: 'center' },
  title: { color: '#FFF', fontWeight: '800', textAlign: 'center' },
  sub: { color: 'rgba(255,255,255,0.9)', textAlign: 'center' },
  box: { position: 'absolute', backgroundColor: '#FFF', elevation: 3, shadowColor: '#0F172A', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  frame: { flex: 1, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  below: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { justifyContent: 'center' },
  pillText: { fontWeight: '700' },
  caption: { color: '#0F172A', fontWeight: '800', textAlign: 'center' },
  hint: { color: '#64748B', textAlign: 'center' },
  footer: { position: 'absolute', borderTopWidth: 1, borderTopColor: '#E2E8F0', alignItems: 'center' },
});
