import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { compactCount, relativeTime } from "@/lib/format";
import { plainError } from "@app/lib/errors";
import {
  loadStudioPosters,
  loadStudioStats,
  type StudioPoster,
  type StudioStats,
} from "@app/lib/studio-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Creator Studio (spec §52): personal analytics over the creator's own
 * notices — active vs expired/archived counts, summed engagement counters
 * (views/likes/saves/comments/shares/calls/WhatsApp/messages), map opens,
 * and the ten most recent notices with their live metrics. Real data only;
 * no inferred engagement scores.
 */
type Status = "loading" | "ready" | "error";

type TileData = { label: string; value: number };

const COUNTER_LABELS: { key: keyof StudioStats["counters"]; label: string }[] = [
  { key: "views", label: "Views" },
  { key: "likes", label: "Likes" },
  { key: "saves", label: "Saves" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
  { key: "calls", label: "Calls" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "messages", label: "Messages" },
];

const STATUS_LABEL: Record<StudioPoster["status"], string> = {
  draft: "Draft",
  active: "Active",
  hidden: "Hidden",
  removed: "Removed",
  archived: "Archived",
  expired: "Expired",
};

export default function StudioScreen() {
  const { styles } = useStyles();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<StudioStats | null>(null);
  const [posts, setPosts] = useState<StudioPoster[]>([]);

  const run = useCallback(async () => {
    try {
      const [statsResult, postsResult] = await Promise.all([
        loadStudioStats(),
        loadStudioPosters(),
      ]);
      if (!statsResult.ok) {
        setError(
          statsResult.error === "auth"
            ? "Sign in to see your studio."
            : "Could not load your studio.",
        );
        setStatus("error");
        return;
      }
      setStats(statsResult);
      if (postsResult.ok) setPosts(postsResult.posts);
      setStatus("ready");
    } catch (cause) {
        setError(plainError(cause, "Could not load your studio."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

  const overviewTiles: TileData[] = stats
    ? [
        { label: "Active", value: stats.active },
        { label: "Expired / archived", value: stats.expiredArchived },
        { label: "Total notices", value: stats.total },
        { label: "Map opens", value: stats.mapOpens },
      ]
    : [];
  const counterTiles: TileData[] = stats
    ? COUNTER_LABELS.map(({ key, label }) => ({ label, value: stats.counters[key] }))
    : [];

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/profile");
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={styles.headerTitle.color} />
        </Pressable>
        <Text style={styles.headerTitle}>Creator Studio</Text>
      </View>

      {status === "error" ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>{error ?? "Something went wrong."}</Text>
          <Pressable
            onPress={() => {
              setStatus("loading");
              setError(null);
              void run();
            }}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : status === "loading" || !stats ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={styles.stateText.color} />
        </View>
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.scroll}
          ListHeaderComponent={
            <View style={styles.headerBlock}>
              <Text style={styles.eyebrow}>Your numbers</Text>
              <Text style={styles.heading}>At a glance</Text>
              <View style={styles.tileGrid}>
                {overviewTiles.map((tile) => (
                  <View key={tile.label} style={styles.tile}>
                    <Text style={styles.tileValue}>{compactCount(tile.value)}</Text>
                    <Text style={styles.tileLabel}>{tile.label}</Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.heading, styles.subHeading]}>Engagement</Text>
              <View style={styles.tileGrid}>
                {counterTiles.map((tile) => (
                  <View key={tile.label} style={styles.tile}>
                    <Text style={styles.tileValue}>{compactCount(tile.value)}</Text>
                    <Text style={styles.tileLabel}>{tile.label}</Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.heading, styles.subHeading]}>Recent notices</Text>
            </View>
          }
          ListEmptyComponent={
            <Text style={styles.empty}>No notices yet — publish one to see metrics.</Text>
          }
          renderItem={({ item }) => (
            <Pressable style={styles.postRow} onPress={() => router.push(`/poster/${item.id}`)}>
              <View style={styles.postTop}>
                <Text style={styles.postTitle} numberOfLines={2}>
                  {item.title}
                </Text>
                <View
                  style={[
                    styles.chip,
                    item.status === "active" && styles.chipActive,
                    item.status === "expired" && styles.chipExpired,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      item.status === "active" && styles.chipTextActive,
                      item.status === "expired" && styles.chipTextExpired,
                    ]}
                  >
                    {STATUS_LABEL[item.status]}
                  </Text>
                </View>
              </View>
              <Text style={styles.postMeta}>
                {compactCount(item.view_count)} views · {compactCount(item.like_count)} likes ·{" "}
                {compactCount(item.save_count)} saves · {compactCount(item.comment_count)}{" "}
                comments · {relativeTime(item.created_at)}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(
  (palette) =>
    StyleSheet.create({
      safe: { flex: 1, backgroundColor: palette.wall },
      header: {
        backgroundColor: palette.card,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: palette.line,
      },
      headerTitle: { flex: 1, fontSize: 20, fontWeight: "800", color: palette.ink },
      stateBox: { alignItems: "center", padding: 32, gap: 12 },
      stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
      retry: {
        backgroundColor: palette.ink,
        borderRadius: 8,
        paddingHorizontal: 20,
        paddingVertical: 10,
      },
      retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
      scroll: { padding: 16, paddingBottom: 40, gap: 10 },
      headerBlock: { gap: 8, marginBottom: 4 },
      eyebrow: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 1,
        textTransform: "uppercase",
        color: palette.crimson,
      },
      heading: { fontSize: 24, fontWeight: "800", color: palette.ink },
      subHeading: { fontSize: 18, marginTop: 12 },
      tileGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
      tile: {
        backgroundColor: palette.card,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        paddingVertical: 14,
        paddingHorizontal: 12,
        width: "47%",
        flexGrow: 1,
        gap: 2,
      },
      tileValue: { fontSize: 24, fontWeight: "800", color: palette.ink },
      tileLabel: { fontSize: 12, color: palette.stone },
      empty: { fontSize: 14, color: palette.stone, textAlign: "center", paddingVertical: 16 },
      postRow: {
        backgroundColor: palette.card,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        padding: 14,
        gap: 6,
      },
      postTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
      postTitle: { flex: 1, fontSize: 15, fontWeight: "700", color: palette.ink },
      chip: {
        borderRadius: 999,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        paddingHorizontal: 10,
        paddingVertical: 3,
      },
      chipActive: { borderColor: palette.moss },
      chipExpired: { borderColor: palette.stone },
      chipText: { fontSize: 11, fontWeight: "700", color: palette.stone },
      chipTextActive: { color: palette.moss },
      chipTextExpired: { color: palette.stone },
      postMeta: { fontSize: 13, color: palette.inkSoft },
    }),
);
