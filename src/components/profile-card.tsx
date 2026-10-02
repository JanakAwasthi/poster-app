import { Ionicons } from "@expo/vector-icons";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import type { ReactNode } from "react";

import { compactCount, formatDateTime } from "@/lib/format";
import { resolveAvatar } from "@app/lib/image";
import type { ProfileRow } from "@app/lib/profile-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * The profile header card (spec §64) — the native counterpart of the web
 * profile page's `poster/src/app/(public)/profile/[id]/page.tsx` section:
 * avatar (private path or Google URL), name + verified check, @username,
 * city, joined date, bio and the live Post/Follower/Following stats.
 * `postCount` is passed in (counted live by `loadProfile`, not read from
 * the trigger-maintained `post_count` column) like the follow totals.
 * Each stat becomes a button when the host passes `onStatPress` (spec §64:
 * Posts opens the posts modal, Followers/Following their list screens).
 * Buttons (Edit profile / Follow / Message) are passed in as `actions`
 * because only the screen owns that state.
 */
export function ProfileCard({
  profile,
  postCount,
  followerCount,
  followingCount,
  actions,
  onStatPress,
}: {
  profile: ProfileRow;
  postCount: number;
  followerCount: number;
  followingCount: number;
  actions?: ReactNode;
  onStatPress?: (stat: "posts" | "followers" | "following") => void;
}) {
  const { styles } = useStyles();

  const displayName = profile.full_name || profile.username || "Profile";
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";
  const avatarSrc = resolveAvatar(profile.avatar_url);
  const joined = formatDateTime(profile.created_at).split(",")[0];

  const stats = [
    { key: "posts", label: "Posts", value: postCount },
    { key: "followers", label: "Followers", value: followerCount },
    { key: "following", label: "Following", value: followingCount },
  ] as const;

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        {avatarSrc ? (
          <Image source={{ uri: avatarSrc }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarInitial}>{initial}</Text>
          </View>
        )}

        <View style={styles.identity}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {displayName}
            </Text>
            {profile.is_verified ? (
              <Ionicons name="checkmark-circle" size={18} color={styles.verified.color} />
            ) : null}
          </View>
          {profile.username ? (
            <Text style={styles.username} numberOfLines={1}>
              @{profile.username}
            </Text>
          ) : null}
          <View style={styles.metaRow}>
            {profile.city ? (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={13} color={styles.metaText.color} />
                <Text style={styles.metaText} numberOfLines={1}>
                  {profile.city}
                </Text>
              </View>
            ) : null}
            <View style={styles.metaItem}>
              <Ionicons name="calendar-outline" size={13} color={styles.metaText.color} />
              <Text style={styles.metaText}>Joined {joined}</Text>
            </View>
          </View>
        </View>
      </View>

      {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}

      <View style={styles.statsRow}>
        {stats.map((stat) => {
          const body = (
            <>
              <Text style={styles.statValue}>{compactCount(stat.value)}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </>
          );
          return onStatPress ? (
            <Pressable
              key={stat.key}
              style={styles.stat}
              onPress={() => onStatPress(stat.key)}
              accessibilityRole="button"
              accessibilityLabel={`${stat.label}: ${compactCount(stat.value)}`}
              hitSlop={6}
            >
              {body}
            </Pressable>
          ) : (
            <View key={stat.key} style={styles.stat}>
              {body}
            </View>
          );
        })}
      </View>

      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const useStyles = makeStyles(
  (palette) =>
    StyleSheet.create({
      card: {
        backgroundColor: palette.card,
        marginHorizontal: 16,
        marginTop: 12,
        borderRadius: 16,
        padding: 16,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      topRow: { flexDirection: "row", gap: 14 },
      avatar: { width: 64, height: 64, borderRadius: 32 },
      avatarFallback: {
        backgroundColor: palette.wall,
        alignItems: "center",
        justifyContent: "center",
      },
      avatarInitial: { fontSize: 26, fontWeight: "700", color: palette.inkSoft },
      identity: { flex: 1, minWidth: 0, gap: 2 },
      nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
      name: { flexShrink: 1, fontSize: 20, fontWeight: "800", color: palette.ink },
      verified: { color: palette.moss },
      username: { fontSize: 13, color: palette.stone },
      metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 4 },
      metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
      metaText: { fontSize: 12, color: palette.stone, maxWidth: 160 },
      bio: { marginTop: 12, fontSize: 14, lineHeight: 20, color: palette.inkSoft },
      statsRow: {
        flexDirection: "row",
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: palette.line,
        gap: 24,
      },
      stat: { gap: 1 },
      statValue: { fontSize: 17, fontWeight: "700", color: palette.ink },
      statLabel: {
        fontSize: 11,
        fontWeight: "600",
        letterSpacing: 0.6,
        textTransform: "uppercase",
        color: palette.stone,
      },
      actions: { flexDirection: "row", gap: 10, marginTop: 14 },
    }),
);
