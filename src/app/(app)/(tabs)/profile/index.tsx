import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CreatorFeed } from "@app/components/creator-feed";
import { ProfileCard } from "@app/components/profile-card";
import { useAuth } from "@app/lib/auth-context";
import { plainError } from "@app/lib/errors";
import { loadProfile, type ProfileResult } from "@app/lib/profile-client";
import { removePushToken } from "@app/lib/push";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Own profile (spec §64) — the Profile tab. Header card (Your Posts +
 * Edit profile side by side) + account rows (Notifications, Saved → /saved,
 * Liked → /liked, Settings → /settings, Poster Mode → /applications,
 * Creator Studio → /studio, Sign out). The wall itself moved behind the
 * "Your Posts" button: a full-screen Modal hosts `CreatorFeed`, which
 * re-mounts (and so re-fetches) on every open. Stats are buttons (spec §64):
 * Posts opens that modal, Followers/Following their list screens. The
 * profile refetches on every focus — so a post deleted on the detail screen
 * behind you drops out of the live counts — and again when the modal closes
 * (a Modal never loses navigation focus, so the focus effect alone would
 * not see modal-internal deletes).
 */
type Status = "loading" | "ready" | "error";

export default function ProfileScreen() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [data, setData] = useState<ProfileResult | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [postsOpen, setPostsOpen] = useState(false);
  const { palette, styles } = useStyles();

  const run = useCallback(async () => {
    if (!userId) return;
    try {
      const result = await loadProfile(userId);
      setData(result);
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, "Could not load your profile."));
      setStatus("error");
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void run();
    }, [run]),
  );

  function onStatPress(stat: "posts" | "followers" | "following") {
    if (stat === "posts") {
      setPostsOpen(true);
      return;
    }
    router.push({
      pathname: stat === "followers" ? "/followers" : "/following",
      params: { id: userId },
    });
  }

  function closePosts() {
    setPostsOpen(false);
    // Refetch on close: deleting behind the modal must drop the post out of
    // the live stats above.
    void run();
  }

  async function onSignOut() {
    // Drop this device's push token while the session still authorizes the
    // RLS delete (spec §48) — after signOut the row is unreachable.
    await removePushToken();
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      Alert.alert(
        "Sign-out failed",
        plainError(signOutError, "Could not sign out. Try again."),
      );
    }
    // On success the root guard flips back to the auth screens.
  }

  function onRetry() {
    setStatus("loading");
    setError(null);
    void run();
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.wordmark}>Profile</Text>
      </View>

      {status === "error" ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>{error ?? "Something went wrong."}</Text>
          <Pressable onPress={onRetry} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : data === null && status === "loading" ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={styles.stateText.color} />
        </View>
      ) : data === null ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>Profile not found.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <ProfileCard
            profile={data.profile}
            postCount={data.postCount}
            followerCount={data.followerCount}
            followingCount={data.followingCount}
            onStatPress={onStatPress}
            actions={
              <>
                <Pressable
                  style={styles.secondaryButton}
                  onPress={() => setPostsOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Your posts"
                >
                  <Text style={styles.secondaryButtonText}>Your Posts</Text>
                </Pressable>
                <Pressable
                  style={styles.primaryButton}
                  onPress={() => router.push("/profile/edit")}
                  accessibilityRole="button"
                  accessibilityLabel="Edit profile"
                >
                  <Text style={styles.primaryButtonText}>Edit profile</Text>
                </Pressable>
              </>
            }
          />
          <View style={styles.rows}>
            <NavRow
              icon="notifications-outline"
              label="Notifications"
              onPress={() => router.push("/notifications")}
            />
            <NavRow
              icon="bookmark-outline"
              label="Saved"
              onPress={() => router.push("/saved")}
            />
            <NavRow
              icon="heart-outline"
              label="Liked"
              onPress={() => router.push("/liked")}
            />
            <NavRow
              icon="settings-outline"
              label="Settings"
              onPress={() => router.push("/settings")}
            />
            <NavRow
              icon="megaphone-outline"
              label="Poster Mode"
              onPress={() => router.push("/applications")}
            />
            <NavRow
              icon="stats-chart-outline"
              label="Creator Studio"
              onPress={() => router.push("/studio")}
            />
            <NavRow
              icon="log-out-outline"
              label="Sign out"
              destructive
              onPress={() => void onSignOut()}
            />
          </View>
        </ScrollView>
      )}

      {/* The wall behind a button: children mount on open, so every visit
          re-fetches (new drafts included). */}
      <Modal
        visible={postsOpen}
        animationType="slide"
        onRequestClose={closePosts}
      >
        <SafeAreaView style={styles.safe} edges={["top"]}>
          <View style={styles.header}>
            <View style={styles.topRow}>
              <Pressable
                onPress={closePosts}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close your posts"
              >
                <Ionicons name="close" size={22} color={palette.inkSoft} />
              </Pressable>
              <Text style={styles.wordmark}>Your posts</Text>
            </View>
          </View>
          <CreatorFeed
            creatorId={userId}
            emptyMessage="You have not posted anything yet — create your first notice."
          />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function NavRow({
  icon,
  label,
  onPress,
  destructive,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  const { styles } = useStyles();
  return (
    <Pressable
      style={styles.row}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons
        name={icon}
        size={18}
        color={destructive ? styles.destructiveLabel.color : styles.rowLabel.color}
      />
      <Text style={[styles.rowLabel, destructive && styles.destructiveLabel]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={styles.chevron.color} />
    </Pressable>
  );
}

const useStyles = makeStyles(
  (palette) =>
    StyleSheet.create({
      safe: { flex: 1, backgroundColor: palette.wall },
      header: {
        backgroundColor: palette.card,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: palette.line,
      },
      wordmark: { fontSize: 24, fontWeight: "800", color: palette.ink },
      topRow: { flexDirection: "row", alignItems: "center", gap: 6 },
      closeBtn: {
        width: 34,
        height: 34,
        alignItems: "center",
        justifyContent: "center",
        marginLeft: -8,
      },
      body: { paddingBottom: 24 },
      stateBox: { alignItems: "center", padding: 32, gap: 12 },
      stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
      retry: {
        backgroundColor: palette.ink,
        borderRadius: 8,
        paddingHorizontal: 20,
        paddingVertical: 10,
      },
      retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
      primaryButton: {
        flex: 1,
        backgroundColor: palette.ink,
        borderRadius: 10,
        paddingVertical: 11,
        alignItems: "center",
      },
      primaryButtonText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
      secondaryButton: {
        flex: 1,
        backgroundColor: palette.wall,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        borderRadius: 10,
        paddingVertical: 11,
        alignItems: "center",
      },
      secondaryButtonText: { color: palette.ink, fontSize: 14, fontWeight: "700" },
      rows: {
        backgroundColor: palette.card,
        marginHorizontal: 16,
        marginTop: 12,
        borderRadius: 16,
        overflow: "hidden",
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: palette.line,
      },
      rowLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: palette.ink },
      destructiveLabel: { color: palette.crimson },
      chevron: { color: palette.stone },
    }),
);
