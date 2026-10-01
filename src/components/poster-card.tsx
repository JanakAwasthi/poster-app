import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Image, Pressable, Share, StyleSheet, Text, View } from "react-native";

import type { FeedItem } from "@/lib/feed";
import { clampText, compactCount, placeLabel, relativeTime } from "@/lib/format";
import { useAuth } from "@app/lib/auth-context";
import { SITE_URL } from "@app/lib/env";
import { setFollow, setLike, setSave } from "@app/lib/interactions-client";
import { imageUrl, resolveAvatar } from "@app/lib/image";
import { CategoryIcon } from "@app/components/category-icon";
import { ImageGallery } from "@app/components/image-gallery";
import { makeStyles } from "@app/lib/theme-context";

/** Web's row error labels, verbatim (`poster/src/components/poster-row.tsx`). */
function actionLabel(error: string): string {
  if (error === "auth") return "Log in to do that";
  if (error === "bad_id") return "That notice is not available";
  return "Could not save your change";
}

/** Friendly follow errors, mirroring the web button's copy. */
function followErrorLabel(error: string): string {
  if (error.includes("auth") || error === "auth") return "Log in to follow people";
  if (error === "self") return "You cannot follow yourself";
  if (error === "bad_id") return "That account is not available";
  return "Could not follow right now. Try again.";
}

/**
 * One notice as a sheet in the list feed — the mobile counterpart of
 * `poster/src/components/poster-row.tsx`: a horizontal author header
 * (avatar, name, verification with the category/place/time meta beneath,
 * all left-aligned; a Follow pill on the right), title, clamped preview,
 * photo, then an icon-only counts rail (heart, comments, share, bookmark).
 * Counts of zero render icon-only — no "0" clutter on fresh notices.
 *
 * The meta line leads with the category's Ionicon (the mobile twin of the
 * web's lucide CategoryIcon) before the category name; category identity
 * renders as soft neutral text, never a solid colour block. Share and
 * Report live on the rail and the detail screen respectively — the card
 * itself carries no ••• menu.
 *
 * Tap the photo to open the full-screen gallery (swipe between photos,
 * counter + close overlay); tap anywhere else on the body opens the detail
 * screen; like/save flip
 * locally first and reconcile with the server exactly like the web row
 * (optimistic upsert, rollback + label on failure); comments opens the
 * comments modal; Share hands the link to the OS share sheet — the web
 * row does not log a share event from here either, only the detail
 * page's Share action does.
 */
export function PosterCard({ item }: { item: FeedItem }) {
  const { palette, styles } = useStyles();
  const { user } = useAuth();
  const [liked, setLiked] = useState(item.liked);
  const [saved, setSaved] = useState(item.saved);
  const [likeCount, setLikeCount] = useState(item.like_count);
  const [saveCount, setSaveCount] = useState(item.save_count);
  const [following, setFollowing] = useState(item.is_following);
  const [followBusy, setFollowBusy] = useState(false);
  const [busy, setBusy] = useState<"like" | "save" | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  const own = user?.id === item.creator_id;
  const place = placeLabel([item.location_label, item.municipality ?? item.city]);
  const creatorName = item.creator?.full_name || item.creator?.username || "Someone";
  const avatarSrc = resolveAvatar(item.creator?.avatar_url);
  const initial = creatorName.trim().charAt(0).toUpperCase() || "?";
  const meta = `${item.category?.name ?? "Notice"}${place ? ` · ${place}` : ""}`;
  const aspect =
    item.image_width && item.image_height && item.image_height > 0
      ? Math.min(2, Math.max(0.6, item.image_width / item.image_height))
      : 1.5;
  const galleryPaths = item.image_paths?.length
    ? item.image_paths
    : item.image_path
      ? [item.image_path]
      : [];
  const galleryUris = galleryPaths.map((path) => imageUrl("posters", path));
  const extraPhotos = galleryPaths.length > 1 ? galleryPaths.length - 1 : 0;

  function openDetail() {
    router.push({ pathname: "/poster/[id]", params: { id: item.id } });
  }

  function openComments() {
    router.push({ pathname: "/poster/[id]/comments", params: { id: item.id } });
  }

  function openProfile() {
    router.push({ pathname: "/profile/[id]", params: { id: item.creator_id } });
  }

  async function toggleLike() {
    if (busy) return;
    const next = !liked;
    const previous = { liked, count: likeCount };
    setLiked(next);
    setLikeCount((count) => Math.max(0, count + (next ? 1 : -1)));
    setBusy("like");

    const result = await setLike(item.id, next);
    setBusy(null);

    if (!result.ok) {
      setLiked(previous.liked);
      setLikeCount(previous.count);
      Alert.alert(actionLabel(result.error));
      return;
    }
    setLiked(result.liked);
    setLikeCount(result.likeCount);
  }

  async function toggleSave() {
    if (busy) return;
    const next = !saved;
    const previous = { saved, count: saveCount };
    setSaved(next);
    setSaveCount((count) => Math.max(0, count + (next ? 1 : -1)));
    setBusy("save");

    const result = await setSave(item.id, next);
    setBusy(null);

    if (!result.ok) {
      setSaved(previous.saved);
      setSaveCount(previous.count);
      Alert.alert(actionLabel(result.error));
      return;
    }
    setSaved(result.saved);
    setSaveCount(result.saveCount);
  }

  async function toggleFollow() {
    if (followBusy) return;
    const next = !following;
    const previous = following;
    setFollowing(next);
    setFollowBusy(true);

    const result = await setFollow(item.creator_id, next);
    setFollowBusy(false);

    if (!result.ok) {
      setFollowing(previous);
      Alert.alert(followErrorLabel(result.error));
      return;
    }
    setFollowing(result.following);
  }

  async function share() {
    const url = `${SITE_URL}/poster/${item.id}`;
    try {
      await Share.share({ title: item.title, message: `${item.title}\n${url}` });
    } catch {
      // A dismissed share sheet throws too; nothing to nag about.
    }
  }

  return (
    <View style={styles.card}>
      {/* Header: author block left, Follow pill right. */}
      <View style={styles.header}>
        <Pressable
          onPress={openProfile}
          style={styles.author}
          accessibilityRole="button"
          accessibilityLabel={`View ${creatorName}'s profile`}
        >
          {avatarSrc ? (
            <Image source={{ uri: avatarSrc }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitial}>{initial}</Text>
            </View>
          )}
          <View style={styles.authorText}>
            <View style={styles.nameRow}>
              <Text style={styles.creatorName} numberOfLines={1}>
                {creatorName}
              </Text>
              {item.creator?.is_verified ? (
                <Ionicons name="checkmark-circle" size={15} color={palette.moss} />
              ) : null}
            </View>
            <View style={styles.metaRow}>
              <CategoryIcon
                name={item.category?.icon}
                size={12}
                color={palette.stone}
              />
              <Text style={styles.metaText} numberOfLines={1}>
                {meta}
              </Text>
              <Text style={styles.metaTime}>
                {relativeTime(item.created_at)}
              </Text>
            </View>
          </View>
        </Pressable>

        {!own ? (
          <Pressable
            onPress={() => void toggleFollow()}
            disabled={followBusy}
            style={[
              styles.followPill,
              following && styles.followingPill,
              followBusy && styles.busy,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: following, disabled: followBusy }}
            accessibilityLabel={
              following ? `Unfollow ${creatorName}` : `Follow ${creatorName}`
            }
          >
            <Text
              style={[styles.followText, following && styles.followingText]}
            >
              {following ? "Following" : "Follow"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Pressable onPress={openDetail} style={styles.body}>
        <Text style={styles.title}>{item.title}</Text>
        {item.description ? (
          <Text style={styles.description}>{clampText(item.description)}</Text>
        ) : null}

        {galleryPaths.length > 0 ? (
          <Pressable
            onPress={() => setGalleryIndex(0)}
            style={styles.imageWrap}
            accessibilityRole="image"
            accessibilityLabel={`View photos of ${item.title}`}
          >
            <Image
              source={{ uri: galleryUris[0] }}
              style={[styles.image, { aspectRatio: aspect }]}
              resizeMode="contain"
              accessibilityLabel={item.title}
            />
            {extraPhotos > 0 ? (
              <View style={styles.galleryBadge}>
                <Text style={styles.galleryBadgeText}>+{extraPhotos}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </Pressable>

      {/* Icon-only rail: zero counts render icon-only, no "0" clutter. */}
      <View style={styles.rail}>
        <Pressable
          onPress={() => void toggleLike()}
          disabled={busy === "like"}
          style={styles.railItem}
          accessibilityRole="button"
          accessibilityState={{ selected: liked, disabled: busy === "like" }}
          accessibilityLabel={
            liked ? `Remove like, ${likeCount} likes` : `Like this notice, ${likeCount} likes`
          }
        >
          <Ionicons
            name={liked ? "heart" : "heart-outline"}
            size={19}
            color={liked ? palette.crimson : palette.inkSoft}
          />
          {likeCount > 0 ? (
            <Text style={[styles.railCount, liked && styles.railCountLiked]}>
              {compactCount(likeCount)}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          onPress={openComments}
          style={styles.railItem}
          accessibilityRole="button"
          accessibilityLabel={`Open comments, ${item.comment_count} comments`}
        >
          <Ionicons name="chatbubble-outline" size={18} color={palette.inkSoft} />
          {item.comment_count > 0 ? (
            <Text style={styles.railCount}>
              {compactCount(item.comment_count)}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => void share()}
          style={styles.railItem}
          accessibilityRole="button"
          accessibilityLabel="Share this notice"
        >
          <Ionicons name="share-outline" size={18} color={palette.inkSoft} />
        </Pressable>

        <Pressable
          onPress={() => void toggleSave()}
          disabled={busy === "save"}
          style={styles.railItem}
          accessibilityRole="button"
          accessibilityState={{ selected: saved, disabled: busy === "save" }}
          accessibilityLabel={
            saved ? `Remove from saved, ${saveCount} saves` : `Save this notice, ${saveCount} saves`
          }
        >
          <Ionicons
            name={saved ? "bookmark" : "bookmark-outline"}
            size={18}
            color={saved ? palette.moss : palette.inkSoft}
          />
          {saveCount > 0 ? (
            <Text style={[styles.railCount, saved && styles.railCountSaved]}>
              {compactCount(saveCount)}
            </Text>
          ) : null}
        </Pressable>
      </View>

      {galleryIndex !== null ? (
        <ImageGallery
          uris={galleryUris}
          initialIndex={galleryIndex}
          onClose={() => setGalleryIndex(null)}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    card: {
      backgroundColor: palette.card,
      borderRadius: 16,
      marginHorizontal: 16,
      marginBottom: 10,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      shadowColor: "#000000",
      shadowOpacity: 0.08,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      elevation: 2,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 10,
    },
    author: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
    authorText: { flex: 1 },
    nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    metaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 1,
    },
    metaText: { flexShrink: 1, fontSize: 12, color: palette.stone },
    metaTime: {
      marginLeft: "auto",
      flexShrink: 0,
      fontSize: 12,
      color: palette.stone,
    },
    followPill: {
      marginLeft: "auto",
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: palette.ink,
    },
    followingPill: {
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    followText: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
    followingText: { color: palette.ink },
    busy: { opacity: 0.5 },
    body: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 2 },
    title: {
      marginTop: 4,
      fontSize: 17,
      fontWeight: "700",
      color: palette.ink,
      lineHeight: 23,
    },
    description: {
      marginTop: 5,
      fontSize: 14,
      lineHeight: 20,
      color: palette.stone,
    },
    imageWrap: {
      marginTop: 10,
      borderRadius: 10,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    image: { width: "100%" },
    galleryBadge: {
      position: "absolute",
      right: 8,
      bottom: 8,
      backgroundColor: palette.card,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    galleryBadgeText: { color: palette.ink, fontSize: 12, fontWeight: "700" },
    avatar: { width: 32, height: 32, borderRadius: 16 },
    avatarFallback: {
      backgroundColor: palette.wall,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: { fontSize: 13, fontWeight: "700", color: palette.inkSoft },
    creatorName: { flexShrink: 1, fontSize: 14, fontWeight: "700", color: palette.ink },
    rail: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
      paddingHorizontal: 4,
      paddingTop: 4,
      paddingBottom: 4,
      marginTop: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
    },
    railItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    railCount: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    railCountLiked: { color: palette.crimson },
    railCountSaved: { color: palette.moss },
  }),
);
