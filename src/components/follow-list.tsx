import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { plainError } from "@app/lib/errors";
import { resolveAvatar } from "@app/lib/image";
import { loadFollowList, type FollowListRow } from "@app/lib/profile-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Followers / Following list behind the profile stats (spec §64) — one
 * component, two routes (`/followers`, `/following`, both taking `?id=` of
 * the profile being viewed). Newest relation first (per `loadFollowList`),
 * each row deep-links to `/profile/[id]`. Re-fetches on focus so a
 * follow/unfollow done on the profile behind it shows up on return.
 */
type Status = "loading" | "ready" | "error";

export function FollowList({ direction }: { direction: "followers" | "following" }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [rows, setRows] = useState<FollowListRow[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const { styles } = useStyles();

  const isFollowers = direction === "followers";
  const title = isFollowers ? "Followers" : "Following";
  const emptyMessage = isFollowers
    ? "No followers yet."
    : "Not following anyone yet.";

  const run = useCallback(async () => {
    if (!id) {
      setError("That profile is not available.");
      setStatus("error");
      return;
    }
    try {
      const result = await loadFollowList(id, direction);
      setRows(result);
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, `Could not load ${title.toLowerCase()}.`));
      setStatus("error");
    }
  }, [id, direction, title]);

  useFocusEffect(
    useCallback(() => {
      void run();
    }, [run]),
  );

  function onRetry() {
    setStatus("loading");
    setError(null);
    void run();
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={styles.title.color} />
        </Pressable>
        <Text style={styles.title}>{title}</Text>
      </View>

      {status === "error" ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>{error ?? "Something went wrong."}</Text>
          <Pressable onPress={onRetry} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : status === "loading" ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={styles.stateText.color} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.id}
          contentContainerStyle={
            rows.length === 0 ? styles.emptyWrap : styles.listContent
          }
          ListEmptyComponent={<Text style={styles.stateText}>{emptyMessage}</Text>}
          renderItem={({ item }) => <PersonRow row={item} />}
        />
      )}
    </SafeAreaView>
  );
}

/** One tappable person: avatar (or initial), name, @username, verified. */
function PersonRow({ row }: { row: FollowListRow }) {
  const { styles } = useStyles();

  const displayName = row.full_name || row.username || "Profile";
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";
  const avatarSrc = resolveAvatar(row.avatar_url);

  return (
    <Pressable
      style={styles.personRow}
      onPress={() => router.push(`/profile/${row.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${displayName}'s profile`}
    >
      {avatarSrc ? (
        <Image source={{ uri: avatarSrc }} style={styles.personAvatar} />
      ) : (
        <View style={[styles.personAvatar, styles.personAvatarFallback]}>
          <Text style={styles.personInitial}>{initial}</Text>
        </View>
      )}
      <View style={styles.personIdentity}>
        <View style={styles.personNameRow}>
          <Text style={styles.personName} numberOfLines={1}>
            {displayName}
          </Text>
          {row.is_verified ? (
            <Ionicons name="checkmark-circle" size={15} color={styles.verified.color} />
          ) : null}
        </View>
        <Text style={styles.personUsername} numberOfLines={1}>
          @{row.username}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={styles.chevron.color} />
    </Pressable>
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
    listContent: { paddingVertical: 4 },
    emptyWrap: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 32 },
    stateBox: { alignItems: "center", padding: 32, gap: 12 },
    stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
    personRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
      backgroundColor: palette.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    personAvatar: { width: 44, height: 44, borderRadius: 22 },
    personAvatarFallback: {
      backgroundColor: palette.wall,
      alignItems: "center",
      justifyContent: "center",
    },
    personInitial: { fontSize: 17, fontWeight: "700", color: palette.inkSoft },
    personIdentity: { flex: 1, minWidth: 0, gap: 1 },
    personNameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
    personName: { flexShrink: 1, fontSize: 15, fontWeight: "700", color: palette.ink },
    verified: { color: palette.moss },
    personUsername: { fontSize: 13, color: palette.stone },
    chevron: { color: palette.stone },
  }),
);
