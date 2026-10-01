import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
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
 * Own profile (spec §64) — the Profile tab. Header card + account rows
 * (Edit profile → /profile/edit, Notifications, Saved → /saved, Liked → /liked,
 * Settings → /settings, Poster Mode → /applications, Creator Studio → /studio,
 * Sign out) over
 * this creator's wall, which RLS lets the owner see with drafts included.
 */
type Status = "loading" | "ready" | "error";

export default function ProfileScreen() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [data, setData] = useState<ProfileResult | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const { styles } = useStyles();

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

  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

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
        <CreatorFeed
          creatorId={userId}
          emptyMessage="You have not posted anything yet — create your first notice."
          header={
            <>
              <ProfileCard
                profile={data.profile}
                followerCount={data.followerCount}
                followingCount={data.followingCount}
                actions={
                  <Pressable
                    style={styles.primaryButton}
                    onPress={() => router.push("/profile/edit")}
                  >
                    <Text style={styles.primaryButtonText}>Edit profile</Text>
                  </Pressable>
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
              <Text style={styles.sectionTitle}>Your notices</Text>
            </>
          }
        />
      )}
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
      sectionTitle: {
        marginTop: 18,
        marginHorizontal: 16,
        fontSize: 13,
        fontWeight: "700",
        letterSpacing: 0.8,
        textTransform: "uppercase",
        color: palette.stone,
      },
    }),
);
