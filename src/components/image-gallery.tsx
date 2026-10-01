import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import PagerView from "react-native-pager-view";
import { SafeAreaView } from "react-native-safe-area-context";

/**
 * Facebook-style full-screen photo viewer: black backdrop, the tapped photo
 * shown contain-fitted, horizontal swipe (react-native-pager-view) moving to
 * the next/previous photo, an "n / total" counter and a close button over
 * the top safe area. Android back closes it (`onRequestClose`).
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

  if (uris.length === 0) return null;

  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <PagerView
          style={styles.pager}
          initialPage={start}
          onPageSelected={(event) => setPage(event.nativeEvent.position)}
        >
          {uris.map((uri, index) => (
            <View key={`${uri}-${index}`} style={styles.page}>
              <Image
                source={{ uri }}
                style={{ width, height }}
                resizeMode="contain"
                accessibilityLabel={`Photo ${index + 1} of ${uris.length}`}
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
