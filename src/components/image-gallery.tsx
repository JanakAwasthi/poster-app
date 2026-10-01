import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import PagerView from "react-native-pager-view";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_SCALE = 2;

/**
 * One gallery page with double-tap/pinch zoom and pan. The pan only claims
 * the touch once the image is zoomed (manual activation), so single-finger
 * swipes keep paging until the viewer zooms; the host disables the pager
 * entirely while zoomed so the pan never fights it.
 */
function ZoomableImage({
  uri,
  width,
  height,
  label,
  onZoomChange,
}: {
  uri: string;
  width: number;
  height: number;
  label: string;
  onZoomChange: (zoomed: boolean) => void;
}) {
  const scale = useSharedValue(MIN_SCALE);
  const savedScale = useSharedValue(MIN_SCALE);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const zoomed = useSharedValue(false);

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = savedScale.value * event.scale;
      const next = scale.value > 1.02;
      if (zoomed.value !== next && Math.abs(scale.value - savedScale.value) > 0.05) {
        zoomed.value = next;
        runOnJS(onZoomChange)(next);
      }
    })
    .onEnd(() => {
      const next = Math.min(Math.max(scale.value, MIN_SCALE), MAX_SCALE);
      savedScale.value = next;
      scale.value = withTiming(next);
      const maxX = ((next - 1) * width) / 2;
      const maxY = ((next - 1) * height) / 2;
      savedX.value = Math.min(Math.max(translateX.value, -maxX), maxX);
      savedY.value = Math.min(Math.max(translateY.value, -maxY), maxY);
      translateX.value = withTiming(savedX.value);
      translateY.value = withTiming(savedY.value);
      const isZoomed = next > 1.01;
      if (zoomed.value !== isZoomed) {
        zoomed.value = isZoomed;
        runOnJS(onZoomChange)(isZoomed);
      }
    });

  const pan = Gesture.Pan()
    .maxPointers(1)
    .manualActivation(true)
    .onTouchesMove((_event, state) => {
      if (scale.value > 1.02) state.activate();
      else state.fail();
    })
    .onUpdate((event) => {
      translateX.value = savedX.value + event.translationX;
      translateY.value = savedY.value + event.translationY;
    })
    .onEnd((_event, success) => {
      if (!success) return;
      const maxX = ((scale.value - 1) * width) / 2;
      const maxY = ((scale.value - 1) * height) / 2;
      savedX.value = Math.min(Math.max(translateX.value, -maxX), maxX);
      savedY.value = Math.min(Math.max(translateY.value, -maxY), maxY);
      translateX.value = withTiming(savedX.value);
      translateY.value = withTiming(savedY.value);
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((_event, success) => {
      if (!success) return;
      if (scale.value > 1.01) {
        savedScale.value = MIN_SCALE;
        scale.value = withTiming(MIN_SCALE);
        savedX.value = 0;
        savedY.value = 0;
        translateX.value = withTiming(0);
        translateY.value = withTiming(0);
        if (zoomed.value) {
          zoomed.value = false;
          runOnJS(onZoomChange)(false);
        }
      } else {
        savedScale.value = DOUBLE_SCALE;
        scale.value = withTiming(DOUBLE_SCALE);
        if (!zoomed.value) {
          zoomed.value = true;
          runOnJS(onZoomChange)(true);
        }
      }
    });

  const gesture = Gesture.Simultaneous(pinch, pan, doubleTap);
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.Image
        source={{ uri }}
        style={[{ width, height }, zoomStyle]}
        resizeMode="contain"
        accessibilityLabel={label}
      />
    </GestureDetector>
  );
}

/**
 * Facebook-style full-screen photo viewer: black backdrop, the tapped photo
 * shown contain-fitted, horizontal swipe (react-native-pager-view) moving to
 * the next/previous photo, an "n / total" counter and a close button over
 * the top safe area. Android back closes it (`onRequestClose`). Double-tap
 * and pinch zoom each page; while zoomed the pager pauses so pan wins.
 *
 * Mount it conditionally — `initialIndex` is read on mount, so one instance
 * per open keeps the counter and starting page in sync:
 *
 *   {index !== null ? (
 *     <ImageGallery uris={uris} initialIndex={index} onClose={() => setIndex(null)} />
 *   ) : null}
 */
export function ImageGallery({
  uris,
  initialIndex,
  onClose,
}: {
  uris: string[];
  initialIndex: number;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const start = Math.min(Math.max(initialIndex, 0), Math.max(uris.length - 1, 0));
  const [page, setPage] = useState(start);
  const [zoomed, setZoomed] = useState(false);

  if (uris.length === 0) return null;

  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <View style={styles.root}>
          <PagerView
            style={styles.pager}
            initialPage={start}
            scrollEnabled={!zoomed}
            onPageSelected={(event) => setPage(event.nativeEvent.position)}
          >
            {uris.map((uri, index) => (
              <View key={`${uri}-${index}`} style={styles.page}>
                <ZoomableImage
                  uri={uri}
                  width={width}
                  height={height}
                  label={`Photo ${index + 1} of ${uris.length}`}
                  onZoomChange={setZoomed}
                />
              </View>
            ))}
          </PagerView>

          <SafeAreaView edges={["top"]} style={styles.chrome} pointerEvents="box-none">
            <Text style={styles.counter}>
              {page + 1} / {uris.length}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={styles.close}
              accessibilityRole="button"
              accessibilityLabel="Close photo viewer"
            >
              <Ionicons name="close" size={26} color="#ffffff" />
            </Pressable>
          </SafeAreaView>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000000" },
  pager: { flex: 1 },
  page: { flex: 1, alignItems: "center", justifyContent: "center" },
  chrome: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  counter: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  close: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
});
