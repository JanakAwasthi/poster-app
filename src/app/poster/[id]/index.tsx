import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { FeedCategory, FeedCreator } from "@/lib/feed";
import { compactCount, placeLabel, relativeTime } from "@/lib/format";
import { imageUrl, resolveAvatar } from "@app/lib/image";
import { ContactBar } from "@app/components/contact-bar";
import { ImageGallery } from "@app/components/image-gallery";
import { ReportModal } from "@app/components/report-modal";
import {
  logInteraction,
  markViewed,
  setFollow,
  setLike,
  setSave,
} from "@app/lib/interactions-client";
import { deletePoster } from "@app/lib/posters-client";
import {
  conversationStartLabel,
  openConversation,
} from "@app/lib/messages-client";
import { useAuth } from "@app/lib/auth-context";
import { SITE_URL } from "@app/lib/env";
import { makeStyles } from "@app/lib/theme-context";
import { freshChannel } from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";

/**
 * Native poster detail (spec §37): gallery, creator, trust state, title,
 * description, category, tags, location, expiry, engagement, comments and
 * related posters — one RLS-filtered select (same POSTER_COLUMNS as the web
 * detail page), optimistic like/save reconciled by a dedicated stats topic,
 * a view counted once per mount through `record_poster_view`, and related
 * notices as same-category active rows (limit 6, self excluded).
 *
 * Message defers to Phase 6 (messaging); the native map to Phase 5 — the
 * location card links out to Google Maps until then.
 */

const POSTER_COLUMNS = `
  id, creator_id, category_id, title, description, custom_category, tags,
  image_path, image_width, image_height, image_paths,
  lat, lng, location_label, city, municipality, area,
  contact_phone, contact_whatsapp, contact_url,
  visibility, status, expires_at, published_at,
  created_at, updated_at,
  like_count, comment_count, save_count, view_count, share_count,
  creator:profiles!posters_creator_id_fkey(
    id, username, full_name, avatar_url, is_verified
  ),
  category:categories!posters_category_id_fkey(
    id, slug, name, icon, color
  )
`.replace(/\s+/g, " ");

type DetailPoster = {
  id: string;
  creator_id: string;
  category_id: string;
  title: string;
  description: string;
  custom_category: string | null;
  tags: string[];
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  image_paths: string[] | null;
  lat: number | null;
  lng: number | null;
  location_label: string | null;
  city: string | null;
  municipality: string | null;
  area: string | null;
  contact_phone: string | null;
  contact_whatsapp: string | null;
  contact_url: string | null;
  visibility: string;
  status: string;
  expires_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  like_count: number;
  comment_count: number;
  save_count: number;
  view_count: number;
  share_count: number;
  creator: FeedCreator | null;
  category: FeedCategory | null;
};

type RelatedRow = {
  id: string;
  title: string;
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  created_at: string;
  location_label: string | null;
  city: string | null;
  municipality: string | null;
};

type ViewerState = {
  viewerId: string | null;
  liked: boolean;
  saved: boolean;
  following: boolean;
};

type Status = "loading" | "ready" | "missing" | "error";

function actionLabel(error: string): string {
  if (error === "auth") return "Log in to do that";
  if (error === "bad_id") return "That notice is not available";
  return "Could not save your change";
}

function statusLabel(status: string): string {
  if (status === "expired") return "expired";
  if (status === "hidden") return "hidden";
  if (status === "removed") return "removed";
  if (status === "archived") return "archived";
  return status;
}

async function loadViewerState(posterId: string): Promise<ViewerState> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return { viewerId: null, liked: false, saved: false, following: false };

  const [likes, saves] = await Promise.all([
    supabase
      .from("poster_likes")
      .select("poster_id", { count: "exact", head: true })
      .eq("poster_id", posterId)
      .eq("user_id", userId),
    supabase
      .from("saved_posters")
      .select("poster_id", { count: "exact", head: true })
      .eq("poster_id", posterId)
      .eq("user_id", userId),
  ]);
  return {
    viewerId: userId,
    liked: (likes.count ?? 0) > 0,
    saved: (saves.count ?? 0) > 0,
    following: false,
  };
}

export default function PosterDetailScreen() {
  const { palette, styles } = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const posterId = typeof id === "string" ? id : "";
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;

  const [status, setStatus] = useState<Status>("loading");
  const [poster, setPoster] = useState<DetailPoster | null>(null);
  const [related, setRelated] = useState<RelatedRow[]>([]);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [following, setFollowing] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [saveCount, setSaveCount] = useState(0);
  const [commentCount, setCommentCount] = useState(0);
  const [viewCount, setViewCount] = useState(0);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState<"like" | "save" | "follow" | null>(null);
  const [reportTarget, setReportTarget] = useState<"poster" | "user" | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [messageBusy, setMessageBusy] = useState(false);

  const loadedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The async body only mutates a local snapshot; every setState happens in
  // one flush behind the mountedRef guard below. That keeps each setState
  // control-dependent on a ref-derived branch (react-hooks/set-state-in-effect
  // exempts ref-controlled setState in effects).
  const load = useCallback(async () => {
    const snapshot = {
      status: "error" as Status,
      poster: null as DetailPoster | null,
      liked: false,
      saved: false,
      following: false,
      likeCount: 0,
      saveCount: 0,
      commentCount: 0,
      viewCount: 0,
      related: [] as RelatedRow[],
      expired: false,
    };
    try {
      if (posterId) {
        const { data, error } = await supabase
          .from("posters")
          .select(POSTER_COLUMNS)
          .eq("id", posterId)
          .maybeSingle();
        if (error && error.code !== "PGRST116") throw error;
        if (!data) {
          snapshot.status = "missing";
        } else {
          const row = data as unknown as DetailPoster;
          const viewer = await loadViewerState(posterId);

          // Following rides the creator, not the poster — same query shape the
          // web follow button issues (RLS exposes only one's own follow rows).
          let isFollowing = false;
          if (viewer.viewerId && row.creator_id !== viewer.viewerId) {
            const { count: followCount } = await supabase
              .from("follows")
              .select("followee_id", { count: "exact", head: true })
              .eq("follower_id", viewer.viewerId)
              .eq("followee_id", row.creator_id);
            isFollowing = (followCount ?? 0) > 0;
          }

          const relatedResult = row.category_id
            ? await supabase
                .from("posters")
                .select(
                  "id, title, image_path, image_width, image_height, created_at, location_label, city, municipality",
                )
                .eq("category_id", row.category_id)
                .eq("status", "active")
                .eq("visibility", "public")
                .neq("id", row.id)
                .order("created_at", { ascending: false })
                .limit(6)
            : { data: [] as RelatedRow[] };

          snapshot.status = "ready";
          snapshot.poster = row;
          snapshot.liked = viewer.liked;
          snapshot.saved = viewer.saved;
          snapshot.following = isFollowing;
          snapshot.likeCount = row.like_count;
          snapshot.saveCount = row.save_count;
          snapshot.commentCount = row.comment_count;
          snapshot.viewCount = row.view_count;
          snapshot.related = (relatedResult.data ?? []) as RelatedRow[];
          snapshot.expired =
            row.expires_at !== null && Date.parse(row.expires_at) < Date.now();
        }
      } else {
        snapshot.status = "missing";
      }
    } catch {
      snapshot.status = "error";
    }
    if (!mountedRef.current) return;
    setPoster(snapshot.poster);
    setLiked(snapshot.liked);
    setSaved(snapshot.saved);
    setFollowing(snapshot.following);
    setLikeCount(snapshot.likeCount);
    setSaveCount(snapshot.saveCount);
    setCommentCount(snapshot.commentCount);
    setViewCount(snapshot.viewCount);
    setRelated(snapshot.related);
    setExpired(snapshot.expired);
    setStatus(snapshot.status);

    if (posterId && snapshot.status === "ready" && loadedRef.current !== posterId) {
      loadedRef.current = posterId;
      void markViewed(posterId);
    }
  }, [posterId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live counters: this screen owns its own stats topic — a channel's
  // postgres bindings freeze at subscribe(), so it cannot share the
  // comments modal's topic. Any posts UPDATE re-states the stored counters
  // (the server wins over the optimistic guess).
  useEffect(() => {
    if (!posterId) return;
    const channel = freshChannel(`poster:${posterId}:stats`, {
      config: { postgres_changes_options: { wait: true } },
    })
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "posters",
          filter: `id=eq.${posterId}`,
        },
        (payload) => {
          const row = payload.new as {
            like_count: number;
            save_count: number;
            comment_count: number;
            view_count: number;
          };
          setLikeCount(row.like_count);
          setSaveCount(row.save_count);
          setCommentCount(row.comment_count);
          setViewCount(row.view_count);
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [posterId]);

  // Returning from the comments modal (or any push) re-states engagement —
  // the focus refetch is the fallback when realtime is not yet attached.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const { data } = await supabase
          .from("posters")
          .select("like_count, save_count, comment_count, view_count")
          .eq("id", posterId)
          .maybeSingle();
        if (!active || !data) return;
        setLikeCount(data.like_count);
        setSaveCount(data.save_count);
        setCommentCount(data.comment_count);
        setViewCount(data.view_count);
      })();
      return () => {
        active = false;
      };
    }, [posterId]),
  );

  async function toggleLike() {
    if (busy || !poster) return;
    const next = !liked;
    const previous = { liked, count: likeCount };
    setLiked(next);
    setLikeCount((count) => Math.max(0, count + (next ? 1 : -1)));
    setBusy("like");

    const result = await setLike(poster.id, next);
    setBusy(null);
    if (!mountedRef.current) return;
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
    if (busy || !poster) return;
    const next = !saved;
    const previous = { saved, count: saveCount };
    setSaved(next);
    setSaveCount((count) => Math.max(0, count + (next ? 1 : -1)));
    setBusy("save");

    const result = await setSave(poster.id, next);
    setBusy(null);
    if (!mountedRef.current) return;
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
    if (busy || !poster) return;
    const next = !following;
    setFollowing(next);
    setBusy("follow");
    const result = await setFollow(poster.creator_id, next);
    setBusy(null);
    if (!mountedRef.current) return;
    if (!result.ok) {
      setFollowing(!next);
      if (result.error !== "auth") Alert.alert(actionLabel(result.error));
      return;
    }
    setFollowing(result.following);
  }

  async function share() {
    if (!poster) return;
    try {
      const result = await Share.share({
        title: poster.title,
        message: `${poster.title}\n${SITE_URL}/poster/${poster.id}`,
      });
      if (result.action === Share.dismissedAction) return;
      void logInteraction(poster.id, "share");
    } catch {
      // A dismissed share sheet can reject; nothing to nag about.
    }
  }

  // Entry point to a 1:1 conversation (spec §37 Message, §42) — opens (or
  // reuses) the thread through the `get_or_create_conversation` RPC, the
  // same path the inbox empty state promises. Error labels are the web
  // button's, verbatim.
  async function startConversation() {
    if (!poster || messageBusy) return;
    setMessageBusy(true);
    const result = await openConversation(poster.creator_id, poster.id);
    setMessageBusy(false);
    if (!mountedRef.current) return;
    if (!result.ok) {
      Alert.alert(conversationStartLabel(result.error));
      return;
    }
    router.push({
      pathname: "/messages/[id]",
      params: { id: result.conversationId },
    });
  }

  function openMaps() {
    if (!poster) return;
    void logInteraction(poster.id, "map_open");
    const query =
      poster.lat !== null && poster.lng !== null
        ? `${poster.lat},${poster.lng}`
        : encodeURIComponent(
            placeLabel([poster.location_label, poster.municipality ?? poster.city]) ||
              poster.title,
          );
    void Linking.openURL(`https://www.google.com/maps?q=${query}`).catch(() => {
      Alert.alert("Could not open maps");
    });
  }

  function confirmDelete() {
    if (!poster) return;
    Alert.alert(
      "Delete this notice?",
      "It will be removed from the wall for everyone. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              const result = await deletePoster(poster.id);
              if (!mountedRef.current) return;
              if (!result.ok) {
                Alert.alert("Could not delete that notice");
                return;
              }
              if (router.canGoBack()) router.back();
              else router.replace("/");
            })();
          },
        },
      ],
    );
  }

  if (status === "loading") {
    return (
      <SafeAreaView style={styles.stateScreen} edges={["top"]}>
        <Header />
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={palette.inkSoft} />
        </View>
      </SafeAreaView>
    );
  }

  if (status === "missing" || !poster) {
    return (
      <SafeAreaView style={styles.stateScreen} edges={["top"]}>
        <Header />
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>
            {status === "error"
              ? "Could not load this notice."
              : "This notice is no longer available."}
          </Text>
          <Pressable
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace("/");
            }}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const isOwner = viewerId !== null && viewerId === poster.creator_id;
  const creatorName = poster.creator?.full_name || poster.creator?.username || "Someone";
  const avatarSrc = resolveAvatar(poster.creator?.avatar_url);
  const initial = creatorName.trim().charAt(0).toUpperCase() || "?";
  const place = placeLabel([poster.location_label, poster.municipality ?? poster.city]);
  const categoryName = poster.category?.name ?? poster.custom_category;
  const paragraphs = poster.description
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  const galleryPaths = poster.image_paths?.length
    ? poster.image_paths
    : poster.image_path
      ? [poster.image_path]
      : [];
  const galleryUris = galleryPaths.map((path) => imageUrl("posters", path));
  const coverAspect =
    poster.image_width && poster.image_height && poster.image_height > 0
      ? Math.min(2, Math.max(0.6, poster.image_width / poster.image_height))
      : 1.5;
  const mapsReady = poster.lat !== null && poster.lng !== null;
  const contentWidth = width - 32;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Header />
      <ScrollView contentContainerStyle={styles.scroll}>
        {poster.status !== "active" ? (
          <View style={[styles.banner, styles.bannerNeutral]}>
            <Text style={styles.bannerText}>
              This notice is{" "}
              <Text style={styles.bannerStrong}>{statusLabel(poster.status)}</Text>{" "}
              and is not shown on the wall.
            </Text>
          </View>
        ) : expired ? (
          <View style={[styles.banner, styles.bannerWarn]}>
            <Text style={styles.bannerText}>
              This notice expired {relativeTime(poster.expires_at as string)} — it
              may no longer be valid.
            </Text>
          </View>
        ) : null}

        <View style={styles.card}>
          {/* Author first, matching the redesigned feed card. */}
          <View style={styles.bylineRow}>
            <View style={styles.avatar}>
              {avatarSrc ? (
                <Image source={{ uri: avatarSrc }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarInitial}>{initial}</Text>
              )}
            </View>
            <View style={styles.bylineText}>
              <View style={styles.nameRow}>
                <Text style={styles.creatorName} numberOfLines={1}>
                  {creatorName}
                </Text>
                {poster.creator?.is_verified ? (
                  <Ionicons name="checkmark-circle" size={14} color={palette.moss} />
                ) : null}
              </View>
              {place ? <Text style={styles.place}>{place}</Text> : null}
            </View>
            {!isOwner ? (
              <Pressable
                onPress={() => void toggleFollow()}
                disabled={busy === "follow"}
                style={[styles.followBtn, following && styles.followingBtn]}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.followText,
                    following && styles.followingText,
                  ]}
                >
                  {following ? "Following" : "Follow"}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.metaRow}>
            {categoryName ? (
              <View
                style={[
                  styles.chip,
                  poster.category?.color
                    ? { borderColor: poster.category.color }
                    : null,
                ]}
              >
                <View
                  style={[
                    styles.chipDot,
                    { backgroundColor: poster.category?.color ?? palette.inkSoft },
                  ]}
                />
                <Text style={styles.chipText}>{categoryName}</Text>
              </View>
            ) : null}
            <Text style={styles.metaTime}>{relativeTime(poster.created_at)}</Text>
          </View>

          <Text style={styles.title}>{poster.title}</Text>

          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Ionicons name="eye-outline" size={14} color={palette.stone} />
              <Text style={styles.statText}>{compactCount(viewCount)} views</Text>
            </View>
            {poster.published_at ? (
              <View style={styles.stat}>
                <Ionicons name="time-outline" size={14} color={palette.stone} />
                <Text style={styles.statText}>
                  posted {relativeTime(poster.published_at)}
                </Text>
              </View>
            ) : null}
            <View style={styles.stat}>
              <Ionicons name="hourglass-outline" size={14} color={palette.stone} />
              <Text style={styles.statText}>
                {poster.expires_at
                  ? `expires ${relativeTime(poster.expires_at)}`
                  : "no expiry"}
              </Text>
            </View>
          </View>

          {galleryPaths.length > 0 ? (
            <View>
              <Pressable
                onPress={() => setGalleryIndex(0)}
                style={[styles.coverWrap, { aspectRatio: coverAspect }]}
                accessibilityRole="image"
                accessibilityLabel={`View photos of ${poster.title}`}
              >
                <Image
                  source={{ uri: galleryUris[0] }}
                  style={styles.cover}
                  resizeMode="contain"
                  accessibilityLabel={poster.title}
                />
              </Pressable>
              {galleryPaths.length > 1 ? (
                <FlatList
                  data={galleryPaths.slice(1)}
                  horizontal
                  keyExtractor={(path, index) => `${path}-${index}`}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.strip}
                  renderItem={({ item, index }) => (
                    <Pressable
                      onPress={() => setGalleryIndex(index + 1)}
                      style={[styles.stripTile, { width: contentWidth / 3 }]}
                      accessibilityRole="image"
                      accessibilityLabel={`View photo ${index + 2} of ${galleryPaths.length}`}
                    >
                      <Image
                        source={{ uri: imageUrl("posters", item) }}
                        style={styles.stripImg}
                        resizeMode="cover"
                        accessibilityLabel={`${poster.title} — photo`}
                      />
                    </Pressable>
                  )}
                />
              ) : null}
            </View>
          ) : null}

          {paragraphs.length > 0 ? (
            <View style={styles.description}>
              {paragraphs.map((paragraph, index) => (
                <Text key={index} style={styles.paragraph}>
                  {paragraph}
                </Text>
              ))}
            </View>
          ) : null}

          {poster.tags.length > 0 ? (
            <View style={styles.tags}>
              {poster.tags.map((tag) => (
                <View key={tag} style={styles.tag}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <ContactBar
            posterId={poster.id}
            phone={poster.contact_phone}
            whatsapp={poster.contact_whatsapp}
            url={poster.contact_url}
          />

          {/* Action rail — same plain icon+count treatment as the feed
              card's rail (space-around, no chips), with a pressed tint so
              every button reads as tappable. */}
          <View style={styles.actions}>
            <Pressable
              onPress={() => void toggleLike()}
              disabled={busy === "like"}
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: liked, disabled: busy === "like" }}
              accessibilityLabel={liked ? "Remove like" : "Like this notice"}
            >
              <Ionicons
                name={liked ? "heart" : "heart-outline"}
                size={19}
                color={liked ? palette.crimson : palette.inkSoft}
              />
              {likeCount > 0 ? (
                <Text style={[styles.actionText, liked && styles.actionTextLiked]}>
                  {compactCount(likeCount)}
                </Text>
              ) : null}
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({ pathname: "/poster/[id]/comments", params: { id: poster.id } })
              }
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              accessibilityRole="button"
              accessibilityLabel="Jump to comments"
            >
              <Ionicons name="chatbubble-outline" size={18} color={palette.inkSoft} />
              {commentCount > 0 ? (
                <Text style={styles.actionText}>{compactCount(commentCount)}</Text>
              ) : null}
            </Pressable>

            <Pressable
              onPress={() => void toggleSave()}
              disabled={busy === "save"}
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: saved, disabled: busy === "save" }}
              accessibilityLabel={saved ? "Remove from saved" : "Save this notice"}
            >
              <Ionicons
                name={saved ? "bookmark" : "bookmark-outline"}
                size={18}
                color={saved ? palette.moss : palette.inkSoft}
              />
              {saveCount > 0 ? (
                <Text style={[styles.actionText, saved && styles.actionTextSaved]}>
                  {compactCount(saveCount)}
                </Text>
              ) : null}
            </Pressable>

            <Pressable
              onPress={() => void share()}
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              accessibilityRole="button"
              accessibilityLabel="Share this notice"
            >
              <Ionicons name="share-outline" size={18} color={palette.inkSoft} />
            </Pressable>
          </View>

          {!isOwner ? (
              <Pressable
                onPress={() => void startConversation()}
                disabled={messageBusy}
                style={styles.messageBtn}
                accessibilityRole="button"
                accessibilityLabel="Message the poster"
              >
              {messageBusy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="chatbubble-ellipses" size={16} color="#ffffff" />
              )}
              <Text style={styles.messageBtnText}>Message</Text>
            </Pressable>
          ) : null}

          {isOwner ? (
            <View style={styles.ownerRow}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/(app)/(tabs)/create",
                    params: { edit: poster.id },
                  })
                }
                style={styles.ownerBtn}
              >
                <Ionicons name="create-outline" size={16} color={palette.ink} />
                <Text style={styles.ownerBtnText}>Edit</Text>
              </Pressable>
              <Pressable onPress={confirmDelete} style={styles.ownerBtn}>
                <Ionicons name="trash-outline" size={16} color={palette.crimson} />
                <Text style={[styles.ownerBtnText, { color: palette.crimson }]}>
                  Delete
                </Text>
              </Pressable>
            </View>
          ) : viewerId !== null ? (
            <View style={styles.reportRow}>
              <Pressable onPress={() => setReportTarget("poster")}>
                <Text style={styles.reportLink}>Report notice</Text>
              </Pressable>
              <Pressable onPress={() => setReportTarget("user")}>
                <Text style={styles.reportLink}>Report member</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionEyebrow}>Location · स्थान</Text>
          <View style={styles.locationHead}>
            <Ionicons name="location" size={16} color={palette.crimson} />
            <Text style={styles.locationName}>{place ?? "Kathmandu, Nepal"}</Text>
          </View>
          <Text style={styles.locationNote}>
            {mapsReady
              ? "The published point is redacted to the precision the owner chose."
              : "The exact spot stays private on this notice — search the place name above to find it on any map."}
          </Text>
          <Pressable onPress={openMaps} style={styles.mapsBtn}>
            <Text style={styles.mapsBtnText}>Open in maps →</Text>
          </Pressable>
        </View>

        {related.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionEyebrow}>Related notices</Text>
            <FlatList
              data={related}
              horizontal
              keyExtractor={(row) => row.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.strip}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.relatedTile}
                  onPress={() =>
                    router.push({ pathname: "/poster/[id]", params: { id: item.id } })
                  }
                >
                  <View style={styles.relatedImgWrap}>
                    {item.image_path ? (
                      <Image
                        source={{ uri: imageUrl("posters", item.image_path) }}
                        style={styles.relatedImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={[styles.relatedImg, styles.relatedFallback]}>
                        <Ionicons name="document-text-outline" size={22} color={palette.stone} />
                      </View>
                    )}
                  </View>
                  <Text style={styles.relatedTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.relatedMeta} numberOfLines={1}>
                    {relativeTime(item.created_at)}
                    {placeLabel([item.location_label, item.municipality ?? item.city])
                      ? ` · ${placeLabel([item.location_label, item.municipality ?? item.city])}`
                      : ""}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        ) : null}
      </ScrollView>

      <ReportModal
        visible={reportTarget !== null}
        targetType={reportTarget ?? "poster"}
        targetId={
          reportTarget === "user" ? poster.creator_id : poster.id
        }
        label={reportTarget === "user" ? creatorName : "this notice"}
        onClose={() => setReportTarget(null)}
      />

      {galleryIndex !== null ? (
        <ImageGallery
          uris={galleryUris}
          initialIndex={galleryIndex}
          onClose={() => setGalleryIndex(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function Header() {
  const { palette, styles } = useStyles();
  return (
    <View style={styles.header}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        style={styles.back}
        accessibilityLabel="Back"
      >
        <Ionicons name="arrow-back" size={20} color={palette.ink} />
      </Pressable>
      {/* No "Notice" label — the post itself is the title (UI pass). */}
      <View style={styles.back} />
    </View>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    stateScreen: { flex: 1, backgroundColor: palette.wall },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 8,
      paddingVertical: 6,
      backgroundColor: palette.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    back: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    stateBox: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 14,
      padding: 32,
    },
    stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 18,
      paddingVertical: 9,
    },
    retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
    scroll: { padding: 16, paddingBottom: 32 },
    banner: {
      borderRadius: 10,
      padding: 12,
      marginBottom: 12,
      borderWidth: StyleSheet.hairlineWidth,
    },
    bannerNeutral: { backgroundColor: palette.wall, borderColor: palette.line },
    bannerWarn: { backgroundColor: palette.amber, borderColor: palette.line },
    bannerText: { fontSize: 13, lineHeight: 19, color: palette.ink },
    bannerStrong: { fontWeight: "700" },
    card: {
      backgroundColor: palette.card,
      borderRadius: 16,
      padding: 16,
      marginBottom: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    chipDot: { width: 8, height: 8, borderRadius: 4 },
    chipText: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.6,
      textTransform: "uppercase",
      color: palette.ink,
    },
    metaTime: { marginLeft: "auto", fontSize: 11, color: palette.stone },
    title: {
      marginTop: 8,
      fontSize: 23,
      lineHeight: 29,
      fontWeight: "800",
      color: palette.ink,
    },
    bylineRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    avatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: palette.wall,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    avatarImg: { width: 36, height: 36 },
    avatarInitial: { fontSize: 14, fontWeight: "700", color: palette.inkSoft },
    bylineText: { flex: 1 },
    nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
    creatorName: { fontSize: 15, fontWeight: "700", color: palette.ink },
    place: { fontSize: 12, color: palette.stone, marginTop: 1 },
    followBtn: {
      minHeight: 34,
      justifyContent: "center",
      paddingHorizontal: 14,
      borderRadius: 8,
      backgroundColor: palette.ink,
    },
    followingBtn: {
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    followText: { fontSize: 13, fontWeight: "700", color: "#ffffff" },
    followingText: { color: palette.inkSoft },
    statsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 14,
      marginTop: 12,
    },
    stat: { flexDirection: "row", alignItems: "center", gap: 4 },
    statText: { fontSize: 12, color: palette.stone },
    coverWrap: {
      marginTop: 14,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    cover: { width: "100%", height: "100%" },
    strip: { gap: 8, marginTop: 8, paddingRight: 4 },
    stripTile: {
      aspectRatio: 1,
      borderRadius: 8,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    stripImg: { width: "100%", height: "100%" },
    description: { marginTop: 14, gap: 10 },
    paragraph: { fontSize: 15, lineHeight: 23, color: palette.inkSoft },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
    tag: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    tagText: { fontSize: 12, color: palette.stone },
    actions: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
      marginTop: 16,
      paddingTop: 8,
      paddingBottom: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
    },
    action: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 40,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 10,
    },
    actionPressed: { backgroundColor: palette.wall },
    actionText: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    actionTextLiked: { color: palette.crimson },
    actionTextSaved: { color: palette.moss },
    ownerRow: {
      flexDirection: "row",
      gap: 10,
      marginTop: 14,
    },
    ownerBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    ownerBtnText: { fontSize: 14, fontWeight: "600", color: palette.ink },
    messageBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: palette.crimson,
      borderRadius: 10,
      paddingVertical: 12,
      marginTop: 12,
    },
    messageBtnText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
    reportRow: {
      flexDirection: "row",
      gap: 20,
      marginTop: 14,
    },
    reportLink: { fontSize: 12, fontWeight: "600", color: palette.stone },
    sectionEyebrow: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      textTransform: "uppercase",
      color: palette.stone,
    },
    locationHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 10,
    },
    locationName: { fontSize: 15, fontWeight: "700", color: palette.ink, flexShrink: 1 },
    locationNote: {
      fontSize: 12,
      lineHeight: 18,
      color: palette.stone,
      marginTop: 8,
    },
    mapsBtn: {
      marginTop: 12,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    mapsBtnText: { fontSize: 14, fontWeight: "600", color: palette.ink },
    relatedTile: { width: 150 },
    relatedImgWrap: {
      aspectRatio: 1.4,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    relatedImg: { width: "100%", height: "100%" },
    relatedFallback: { alignItems: "center", justifyContent: "center" },
    relatedTitle: {
      fontSize: 13,
      fontWeight: "600",
      color: palette.ink,
      marginTop: 6,
      lineHeight: 18,
    },
    relatedMeta: { fontSize: 11, color: palette.stone, marginTop: 2 },
  }),
);
