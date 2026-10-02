import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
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
import { setFollow } from "@app/lib/interactions-client";
import { conversationStartLabel, openConversation } from "@app/lib/messages-client";
import { loadProfile, type ProfileResult } from "@app/lib/profile-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Another member's profile (spec §64) — /profile/[id], reached from the
 * poster-card byline, notifications and messages. Resolves a uuid or an
 * `@username` like the web page; own id redirects to the Profile tab.
 * Follow/Moderate follow the web buttons: `setFollow` mirrors the web
 * follow button, Message goes through `openConversation` with its verbatim
 * friendly errors (blocked / not accepting messages / rate limits). The
 * Followers/Following stats open their list screens (spec §64).
 */
type Status = "loading" | "ready" | "error";

export default function ProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [data, setData] = useState<ProfileResult | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [busy, setBusy] = useState(false);
  const { styles } = useStyles();

  const run = useCallback(async () => {
    if (!id) return;
    try {
      const result = await loadProfile(id);
      setData(result);
      if (result) {
        setFollowing(result.isFollowing);
        setFollowers(result.followerCount);
      }
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, "Could not load this profile."));
      setStatus("error");
    }
  }, [id]);

  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

  // Own id → the Profile tab already renders this content.
  useEffect(() => {
    if (data && user && data.profile.id === user.id) {
      router.replace("/profile");
    }
  }, [data, user]);

  async function onFollow() {
    if (!data || busy) return;
    setBusy(true);
    const result = await setFollow(data.profile.id, !following);
    if (result.ok) {
      setFollowing(result.following);
      setFollowers(result.followerCount);
    } else {
      Alert.alert("Could not follow", followErrorLabel(result.error));
    }
    setBusy(false);
  }

  async function onMessage() {
    if (!data || busy) return;
    setBusy(true);
    const result = await openConversation(data.profile.id);
    if (result.ok) {
      router.push(`/messages/${result.conversationId}`);
    } else {
      Alert.alert("Could not start a conversation", conversationStartLabel(result.error));
    }
    setBusy(false);
  }

  function onRetry() {
    setStatus("loading");
    setError(null);
    void run();
  }

  // Spec §64: Followers/Following open their list screens; "posts" is a
  // no-op here because the wall below already lists every post.
  function onStatPress(stat: "posts" | "followers" | "following") {
    if (!data || stat === "posts") return;
    router.push({
      pathname: stat === "followers" ? "/followers" : "/following",
      params: { id: data.profile.id },
    });
  }

  const isSelf = data !== null && user !== null && data.profile.id === user.id;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/");
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={styles.wordmark.color} />
        </Pressable>
        <Text style={styles.wordmark} numberOfLines={1}>
          {data ? `@${data.profile.username}` : "Profile"}
        </Text>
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
          creatorId={data.profile.id}
          emptyMessage="No notices here yet."
          header={
            <ProfileCard
              profile={data.profile}
              postCount={data.postCount}
              followerCount={followers}
              followingCount={data.followingCount}
              onStatPress={onStatPress}
              actions={
                isSelf ? undefined : (
                  <>
                    <Pressable
                      style={[
                        styles.followButton,
                        following && styles.followingButton,
                        busy && styles.buttonBusy,
                      ]}
                      onPress={() => void onFollow()}
                      disabled={busy}
                    >
                      <Text
                        style={[styles.followText, following && styles.followingText]}
                      >
                        {following ? "Following" : "Follow"}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.messageButton, busy && styles.buttonBusy]}
                      onPress={() => void onMessage()}
                      disabled={busy}
                    >
                      <Text style={styles.messageText}>Message</Text>
                    </Pressable>
                  </>
                )
              }
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

/** Friendly follow errors, mirroring the web button's copy. */
function followErrorLabel(error: string): string {
  if (error.includes("auth") || error === "auth") return "Log in to follow people";
  if (error === "self") return "You cannot follow yourself";
  if (error === "bad_id") return "That account is not available";
  return "Could not follow right now. Try again.";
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
      wordmark: { flex: 1, fontSize: 20, fontWeight: "800", color: palette.ink },
      stateBox: { alignItems: "center", padding: 32, gap: 12 },
      stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
      retry: {
        backgroundColor: palette.ink,
        borderRadius: 8,
        paddingHorizontal: 20,
        paddingVertical: 10,
      },
      retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
      followButton: {
        flex: 1,
        backgroundColor: palette.ink,
        borderRadius: 10,
        paddingVertical: 11,
        alignItems: "center",
      },
      followingButton: {
        backgroundColor: palette.wall,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      followText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
      followingText: { color: palette.ink },
      messageButton: {
        flex: 1,
        backgroundColor: palette.wall,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        borderRadius: 10,
        paddingVertical: 11,
        alignItems: "center",
      },
      messageText: { color: palette.ink, fontSize: 14, fontWeight: "700" },
      buttonBusy: { opacity: 0.5 },
    }),
);
