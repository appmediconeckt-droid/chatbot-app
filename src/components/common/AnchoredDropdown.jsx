import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SCREEN_GUTTER = 12;
const BOUNDARY_GUTTER = 8;
const ANCHOR_OVERLAP = 1;
const DEFAULT_MAX_HEIGHT = 340;
const MIN_USABLE_HEIGHT = 72;

const DropdownBoundaryContext = createContext(null);

// Signup screens provide their card ref once here instead of threading it
// through every select. Dropdowns elsewhere continue to use the viewport.
export function DropdownBoundaryProvider({ boundaryRef, children }) {
  return (
    <DropdownBoundaryContext.Provider value={boundaryRef}>
      {children}
    </DropdownBoundaryContext.Provider>
  );
}

// A native dropdown surface anchored to the field that opened it. It keeps
// the screen behind it visible, closes on an outside tap / Android back, and
// flips above the field when there is not enough room below.
export default function AnchoredDropdown({
  visible,
  onClose,
  anchorRef,
  children,
  maxHeight = DEFAULT_MAX_HEIGHT,
  minWidth = 240,
  contentStyle,
  boundaryRef: boundaryRefProp,
  centered = false,
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const contextualBoundaryRef = useContext(DropdownBoundaryContext);
  const boundaryRef = boundaryRefProp || contextualBoundaryRef;
  const [anchor, setAnchor] = useState(null);
  const [boundary, setBoundary] = useState(null);
  const [keyboardTop, setKeyboardTop] = useState(screenHeight - insets.bottom);

  useEffect(() => {
    setKeyboardTop(screenHeight - insets.bottom);
  }, [screenHeight, insets.bottom]);

  const measureAnchor = useCallback(() => {
    const node = anchorRef?.current;
    if (!node?.measureInWindow) return;
    node.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) setAnchor({ x, y, width, height });
    });
  }, [anchorRef]);

  const measureBoundary = useCallback(() => {
    const node = boundaryRef?.current;
    if (!node?.measureInWindow) {
      setBoundary(null);
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) setBoundary({ x, y, width, height });
    });
  }, [boundaryRef]);

  const measure = useCallback(() => {
    measureAnchor();
    measureBoundary();
  }, [measureAnchor, measureBoundary]);

  useEffect(() => {
    if (!visible) {
      setAnchor(null);
      setBoundary(null);
      return undefined;
    }

    // A second measurement after the Modal window mounts avoids the occasional
    // Android zero-size result during a ScrollView/Animated layout frame.
    const frame = requestAnimationFrame(measure);
    const retry = setTimeout(measure, 80);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(retry);
    };
  }, [visible, measure, screenWidth, screenHeight]);

  useEffect(() => {
    if (!visible) return undefined;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardTop(event?.endCoordinates?.screenY || screenHeight - insets.bottom);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardTop(screenHeight - insets.bottom);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, screenHeight, insets.bottom]);

  const placement = useMemo(() => {
    if (!anchor) return null;

    // On Android, measureInWindow uses full-screen coordinates while a
    // translucent native Modal positions absolute children from below the
    // status bar. Compensate for that different origin so the rendered seam
    // lands on the field edge rather than over the field.
    const modalYOffset = Platform.OS === 'android' ? insets.top : 0;

    const viewportLeft = SCREEN_GUTTER;
    const viewportRight = screenWidth - SCREEN_GUTTER;
    const viewportTop = insets.top + SCREEN_GUTTER;
    const viewportBottom = Math.min(keyboardTop, screenHeight - insets.bottom) - SCREEN_GUTTER;
    // The optional boundary is the visible signup card. Intersecting it with
    // the safe viewport guarantees that neither a small card nor the keyboard
    // can be crossed.
    const usableLeft = Math.max(viewportLeft, boundary ? boundary.x + BOUNDARY_GUTTER : viewportLeft);
    const usableRight = Math.min(viewportRight, boundary ? boundary.x + boundary.width - BOUNDARY_GUTTER : viewportRight);
    const usableTop = Math.max(viewportTop, boundary ? boundary.y + BOUNDARY_GUTTER : viewportTop);
    const usableBottom = Math.min(viewportBottom, boundary ? boundary.y + boundary.height - BOUNDARY_GUTTER : viewportBottom);
    const below = Math.max(0, usableBottom - (anchor.y + anchor.height - ANCHOR_OVERLAP));
    const above = Math.max(0, anchor.y - usableTop + ANCHOR_OVERLAP);

    // Prefer the familiar downward direction while the requested panel fits.
    // If it does not, use a full-height space above; otherwise choose whichever
    // side has more room. This keeps fields near the bottom opening upward and
    // fields near the top opening downward without ever crossing the viewport.
    const viewportHeight = Math.max(0, usableBottom - usableTop);
    const preferredHeight = Math.min(maxHeight, viewportHeight * 0.48);
    const openAbove = below >= preferredHeight
      ? false
      : above >= preferredHeight || above > below;
    const availableHeight = openAbove ? above : below;
    // Never force a minimum taller than the available space. A forced minimum
    // was what allowed a dropdown to escape the visible card/screen edge.
    const dropdownMaxHeight = Math.max(
      Math.min(MIN_USABLE_HEIGHT, availableHeight),
      Math.min(preferredHeight, availableHeight),
    );

    const availableWidth = Math.max(0, usableRight - usableLeft);
    const desiredWidth = Math.max(anchor.width, minWidth);
    const dropdownWidth = Math.min(desiredWidth, availableWidth);
    const left = Math.min(
      Math.max(usableLeft, anchor.x),
      usableRight - dropdownWidth,
    );

    return {
      openAbove,
      position: {
        left,
        width: dropdownWidth,
        maxHeight: dropdownMaxHeight,
        ...(openAbove
          ? { bottom: screenHeight - anchor.y - ANCHOR_OVERLAP - modalYOffset }
          : { top: anchor.y + anchor.height - ANCHOR_OVERLAP + modalYOffset }),
      },
    };
  }, [anchor, boundary, keyboardTop, maxHeight, minWidth, screenHeight, screenWidth, insets.bottom, insets.top]);

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onShow={measure}
    >
      <View style={[styles.root, centered && styles.centeredRoot]}>
        <Pressable
          style={[StyleSheet.absoluteFill, centered && styles.centeredBackdrop]}
          onPress={onClose}
          accessibilityLabel="Close dropdown"
        />
        {centered ? (
          <View
            style={[
              styles.dropdown,
              styles.centeredDropdown,
              {
                width: Math.min(380, screenWidth - (SCREEN_GUTTER * 2)),
                maxHeight: Math.min(maxHeight, screenHeight - insets.top - insets.bottom - (SCREEN_GUTTER * 2)),
              },
              contentStyle,
            ]}
          >
            {children}
          </View>
        ) : placement ? (
          <View
            style={[
              styles.dropdown,
              placement.openAbove ? styles.attachedAbove : styles.attachedBelow,
              placement.position,
              contentStyle,
            ]}
          >
            {children}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centeredRoot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  centeredBackdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
  },
  dropdown: {
    position: 'absolute',
    overflow: 'hidden',
    padding: 10,
    borderWidth: 1,
    borderColor: '#D9DEDB',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 10,
  },
  centeredDropdown: {
    position: 'relative',
    width: '100%',
    borderRadius: 20,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 18,
  },
  attachedAbove: {
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  attachedBelow: {
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
});
