import React, { useEffect, useRef } from 'react';
import {
  Animated,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import Text from '../../components/TranslatedText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import HumaeliHeroVideo from '../../components/common/HumaeliHeroVideo';

const VIDEO_BACKGROUND_COLOR = '#04181B';
const PORTRAIT_BLEND_COLOR = '#18332F';

const Landing = ({ navigation }) => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(18)).current;

  const isTinyPhone = height < 650 || width < 360;
  const isCompactPhone = height < 760;
  const isLandscape = width > height;
  const isShortLandscape = isLandscape && height < 500;
  // Tablets: contentBottomPadding already clears the (tall) taskbar inset, so
  // the SafeAreaView must not add it a second time — that left a big empty
  // band under Get Started. Phones keep their current spacing.
  const isTablet = Math.min(width, height) >= 600;
  const heroTextWidth = isLandscape
    ? Math.min(width - 64, 600)
    : Math.min(width - 44, Math.min(width, height) >= 600 ? 600 : 360);
  const isTabletLayout = Math.min(width, height) >= 600;
  const ContentContainer = isLandscape ? View : Animated.View;
  const landscapeHeroHeight = width * (1390 / 1080);
  const contentBottomPadding = isTabletLayout
    ? insets.bottom + 40
    : isTinyPhone ? 18 : 30;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 520,
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0,
        friction: 9,
        tension: 70,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const handleGetStarted = () => {
    // Get Started now leads to the single common Login page (not straight to
    // role selection) — Login's own "Sign Up" link is what takes a new user
    // to RoleSelector. Existing/returning users log in directly from here.
    navigation?.navigate?.('Login');
  };

  return (
    <View style={[styles.root, !isLandscape && styles.rootPortrait]}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {!isLandscape ? (
        <>
          <View
            pointerEvents="none"
            style={[styles.portraitHeroFrame, { height: landscapeHeroHeight }]}
          >
            <HumaeliHeroVideo
              key="landing-portrait"
              style={StyleSheet.absoluteFill}
              muted
              resizeMode="fitwidth"
              focusX={0.5}
              focusY={0}
              zoomScale={1}
              bottomFadeColor={PORTRAIT_BLEND_COLOR}
              bottomFadeStart={0.7}
            />
          </View>
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0, 0, 0, 0.34)', 'rgba(0, 0, 0, 0)']}
            locations={[0, 0.45]}
            style={[styles.topShade, { height: Math.max(insets.top + 82, 120) }]}
          />
        </>
      ) : null}

      <SafeAreaView
        edges={isLandscape ? ['bottom'] : isTablet ? ['left', 'right'] : ['left', 'right', 'bottom']}
        style={styles.safeArea}
      >
        <View style={styles.pageLayout}>
          {isLandscape ? (
            <ScrollView
              style={[StyleSheet.absoluteFill, styles.landscapeAnimationScroll]}
              contentInsetAdjustmentBehavior="never"
              nestedScrollEnabled
              persistentScrollbar
              showsVerticalScrollIndicator
              alwaysBounceVertical
              overScrollMode="always"
            >
              <View pointerEvents="none" style={[styles.landscapeHero, { height: landscapeHeroHeight }]}>
                <HumaeliHeroVideo
                  key="landing-landscape"
                  style={StyleSheet.absoluteFill}
                  muted
                  resizeMode="fitwidth"
                  focusX={0.5}
                  focusY={0}
                  zoomScale={1}
                />
              </View>
            </ScrollView>
          ) : null}

          <View
            pointerEvents={isLandscape ? 'box-none' : 'auto'}
            style={[
              styles.contentShell,
              {
                paddingBottom: isLandscape ? Math.max(insets.bottom + 24, 32) : contentBottomPadding,
              },
              isTinyPhone ? styles.contentShellTiny : styles.contentShellRegular,
              isLandscape && styles.contentShellLandscape,
            ]}
          >
            <ContentContainer
              style={[
                styles.content,
                { width: heroTextWidth },
                !isLandscape && {
                  opacity: fadeAnim,
                  transform: [{ translateY: slideAnim }],
                },
              ]}
            >
            <Text
              maxFontSizeMultiplier={1}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.kicker,
                isTinyPhone ? styles.kickerTiny : styles.kickerRegular,
                isTablet && styles.kickerTablet,
                isShortLandscape && styles.kickerLandscape,
              ]}
            >
              HUMAELI - YOUR MENTAL WELLNESS
            </Text>
            <Text
              maxFontSizeMultiplier={1}
              style={[
                styles.title,
                isTinyPhone
                  ? styles.titleTiny
                  : isCompactPhone
                    ? styles.titleCompact
                    : styles.titleRegular,
                isTablet && styles.titleTablet,
                isShortLandscape && styles.titleLandscape,
              ]}
            >
              Human Empowered{'\n'}Mental Wellness Support
            </Text>
            <View style={[styles.divider, isShortLandscape && styles.dividerLandscape]} />
            <Text
              maxFontSizeMultiplier={1}
              style={[
                styles.description,
                isTinyPhone
                  ? styles.descriptionTiny
                  : isCompactPhone
                    ? styles.descriptionCompact
                    : styles.descriptionRegular,
                isTablet && styles.descriptionTablet,
                isShortLandscape && styles.descriptionLandscape,
              ]}
            >
              In your difficult time of mental health to connect with consultants, psychologists,
              psychological wellness practitioners & psychiatrists
            </Text>

            <TouchableOpacity
              activeOpacity={0.88}
              style={[
                styles.ctaShadow,
                isTinyPhone ? styles.ctaShadowTiny : styles.ctaShadowRegular,
                isTablet && styles.ctaShadowTablet,
                isShortLandscape && styles.ctaShadowLandscape,
              ]}
              onPress={handleGetStarted}
            >
              <LinearGradient
                colors={['#24c184', '#277d9c']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[
                  styles.cta,
                  isTinyPhone ? styles.ctaTiny : styles.ctaRegular,
                  isTablet && styles.ctaTablet,
                  isShortLandscape && styles.ctaLandscape,
                ]}
              >
                <Text maxFontSizeMultiplier={1} style={[styles.ctaText, isTablet && styles.ctaTextTablet]}>Get Started</Text>
              </LinearGradient>
            </TouchableOpacity>
            </ContentContainer>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    backgroundColor: VIDEO_BACKGROUND_COLOR,
    flex: 1,
  },
  rootPortrait: {
    backgroundColor: PORTRAIT_BLEND_COLOR,
  },
  topShade: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  safeArea: {
    flex: 1,
  },
  pageLayout: {
    flex: 1,
  },
  portraitHeroFrame: {
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  landscapeAnimationScroll: {
    backgroundColor: 'transparent',
  },
  contentShell: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 22,
  },
  contentShellTiny: {
    paddingHorizontal: 18,
  },
  contentShellRegular: {
    paddingHorizontal: 24,
  },
  contentShellLandscape: {
    backgroundColor: 'transparent',
    bottom: 0,
    flexGrow: 0,
    justifyContent: 'flex-start',
    left: 0,
    paddingTop: 14,
    position: 'absolute',
    right: 0,
    zIndex: 1,
  },
  landscapeHero: {
    backgroundColor: VIDEO_BACKGROUND_COLOR,
    overflow: 'hidden',
    position: 'relative',
  },
  content: {
    alignSelf: 'center',
    alignItems: 'center',
  },
  kicker: {
    color: '#F4FFF9',
    fontWeight: '800',
    letterSpacing: 0,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.34)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  kickerTiny: {
    fontSize: 9,
    lineHeight: 13,
    marginBottom: 8,
  },
  kickerRegular: {
    fontSize: 10,
    lineHeight: 14,
    marginBottom: 10,
  },
  kickerLandscape: {
    fontSize: 9,
    lineHeight: 12,
    marginBottom: 6,
  },
  title: {
    color: '#ffffff',
    fontWeight: '900',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.38)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  titleTiny: {
    fontSize: 27,
    lineHeight: 31,
  },
  titleCompact: {
    fontSize: 31,
    lineHeight: 35,
  },
  titleRegular: {
    fontSize: 34,
    lineHeight: 38,
  },
  titleLandscape: {
    fontSize: 24,
    lineHeight: 27,
  },
  divider: {
    alignSelf: 'stretch',
    backgroundColor: 'rgba(223, 247, 239, 0.8)',
    height: StyleSheet.hairlineWidth,
    marginBottom: 13,
    marginTop: 14,
  },
  dividerLandscape: {
    marginBottom: 9,
    marginTop: 10,
  },
  description: {
    color: '#ECFFFA',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 25,
  },
  descriptionTiny: {
    fontSize: 11,
    lineHeight: 15,
  },
  descriptionCompact: {
    fontSize: 12,
    lineHeight: 17,
  },
  descriptionRegular: {
    fontSize: 13,
    lineHeight: 18,
  },
  descriptionLandscape: {
    fontSize: 10,
    lineHeight: 14,
    marginBottom: 14,
  },
  ctaShadow: {
    width: '100%',
    maxWidth: 292,
    shadowColor: '#0AAE8F',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  ctaShadowTiny: {
    borderRadius: 28,
  },
  ctaShadowRegular: {
    borderRadius: 32,
  },
  ctaShadowLandscape: {
    maxWidth: 260,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTiny: {
    height: 48,
    borderRadius: 24,
  },
  ctaRegular: {
    height: 54,
    borderRadius: 28,
  },
  ctaLandscape: {
    height: 44,
    borderRadius: 22,
  },
  ctaText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0,
  },
  // Tablet (shortest side >= 600dp): wider text block, larger type and CTA.
  kickerTablet: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  titleTablet: {
    fontSize: 46,
    lineHeight: 52,
  },
  descriptionTablet: {
    fontSize: 17,
    lineHeight: 25,
    marginBottom: 32,
  },
  ctaShadowTablet: {
    maxWidth: 440,
    borderRadius: 34,
  },
  ctaTablet: {
    height: 62,
    borderRadius: 31,
  },
  ctaTextTablet: {
    fontSize: 18,
  },
});

export default Landing;
