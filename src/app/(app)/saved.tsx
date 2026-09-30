import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { FeedList } from "@app/components/feed-list";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Saved wall — moved out of the home chips per the UI pass. Same
 * `savedPage` query the web parks on /saved, over the shared FeedList.
 */
export default function SavedScreen() {
  const { styles } = useStyles();
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(app)"))}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={styles.title.color} />
        </Pressable>
        <Text style={styles.title}>Saved</Text>
      </View>
      <FeedList
        tab="saved"
        fix={null}
        geo={null}
        locating={false}
        onRetryFix={() => {}}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: palette.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    title: { flex: 1, fontSize: 20, fontWeight: "800", color: palette.ink },
  }),
);
