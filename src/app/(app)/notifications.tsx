import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { relativeTime } from "@/lib/format";
import { openNotificationTarget } from "@app/lib/push";
import { makeStyles } from "@app/lib/theme-context";
import { freshChannel } from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";

/**
 * Notifications (spec §47): the web notifications page as a native screen —
 * same newest-first 50 rows, the same sentences and icons, optimistic
 * mark-read (row + mark-all) and realtime INSERT/UPDATE refetches. A tap
 * marks the row read, then routes through the same resolver the push tap
 * uses (§49) — comments open the poster's comment sheet, messages the
 * conversation; profile/application targets wait for Phase 8.
 */

type NotificationActor = {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
};

type NotificationRow = {
  id: string;
  type: string;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
  data: { poster_id?: string | null } | null;
  actor: NotificationActor | null;
};

/** type → icon + sentence (web `notifications-list.tsx` COPY, ported). */
const COPY: Record<
  string,
  { icon: keyof typeof Ionicons.glyphMap; text: (actor: string) => string }
> = {
  like: { icon: "heart", text: (a) => `${a} liked your notice` },
  comment: {
    icon: "chatbubble-ellipses",
    text: (a) => `${a} commented on your notice`,
  },
  reply: { icon: "chatbubble-ellipses", text: (a) => `${a} replied to your comment` },
  save: { icon: "bookmark", text: (a) => `${a} saved your notice` },
  follow: { icon: "person-add", text: (a) => `${a} started following you` },
  message: { icon: "mail", text: (a) => `${a} sent you a message` },
  poster_approved: {
    icon: "checkmark-circle",
    text: () => "Your notice was approved and is live",
  },
  poster_rejected: { icon: "close-circle", text: () => "Your notice was rejected" },
  poster_suspended: { icon: "shield-checkmark", text: () => "Your notice was suspended" },
  moderation_hidden: { icon: "eye-off", text: () => "A moderator hid your notice" },
  moderation_restored: { icon: "refresh", text: () => "Your notice is visible again" },
  moderation_removed: { icon: "shield", text: () => "A moderator removed your notice" },
  expiring_soon: { icon: "time", text: () => "Your notice expires soon" },
  expired: { icon: "time", text: () => "Your notice has expired" },
  badge_awarded: { icon: "ribbon", text: () => "You earned a badge" },
  report_resolved: { icon: "checkmark-done", text: () => "Your report has been reviewed" },
  application_update: {
    icon: "at",
    text: () => "Your community application was updated",
  },
};

const SELECT =
  "id, type, entity_type, entity_id, read_at, created_at, data, actor:notifications_actor_id_fkey(id, username, full_name, avatar_url)";

export default function NotificationsScreen() {
  const { palette, styles } = useStyles();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [marking, setMarking] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("notifications")
        .select(SELECT)
        .order("created_at", { ascending: false })
        .limit(50);
      if (!mountedRef.current) return;
      if (error) {
        setStatus("error");
        return;
      }
      const rows = (data ?? []) as unknown as NotificationRow[];
      setItems(rows);
      // Server rows seed the optimistic set: a row read on another device
      // (or via realtime) arrives with read_at set and must not re-dot.
      setReadIds((prev) => {
        const next = new Set(prev);
        for (const row of rows) {
          if (row.read_at) next.add(row.id);
        }
        return next;
      });
      setStatus("ready");
    } catch {
      if (mountedRef.current) setStatus("error");
    }
  }, []);

  // The load is a nested async IIFE so the setStates stay out of the
  // effect body.
  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

  // Live list (spec §47): realtime respects notifications RLS, so only this
  // viewer's rows ever arrive; INSERT = new row, UPDATE = read elsewhere.
  useEffect(() => {
    const channel = freshChannel("notifications:list")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications" },
        () => {
          void (async () => {
            await run();
          })();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notifications" },
        () => {
          void (async () => {
            await run();
          })();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [run]);

  async function markRead(ids: string[]) {
    if (ids.length === 0) return;
    // Optimistic: the dot goes now; a failed write puts it back.
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", ids)
      .is("read_at", null);
    if (!mountedRef.current) return;
    if (error) {
      setReadIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      Alert.alert("Could not mark notifications read");
    }
  }

  const anyUnread = items.some((item) => !readIds.has(item.id));
  const unreadCount = items.filter((item) => !readIds.has(item.id)).length;

  function markAll() {
    if (marking || !anyUnread) return;
    const ids = items
      .filter((item) => !readIds.has(item.id))
      .map((item) => item.id);
    setMarking(true);
    void (async () => {
      await markRead(ids);
      if (mountedRef.current) setMarking(false);
    })();
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  function confirmDelete(item: NotificationRow) {
    Alert.alert(
      "Delete this notification?",
      "It disappears from this list. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            const previous = items;
            setItems((current) => current.filter((row) => row.id !== item.id));
            void (async () => {
              const { error } = await supabase
                .from("notifications")
                .delete()
                .eq("id", item.id);
              if (!mountedRef.current) return;
              if (error) {
                setItems(previous);
                Alert.alert("Could not delete that notification.");
              }
            })();
          },
        },
      ],
    );
  }

  function openItem(item: NotificationRow) {
    const unread = !item.read_at && !readIds.has(item.id);
    if (unread) void markRead([item.id]);
    void openNotificationTarget({
      type: item.type,
      entity_type: item.entity_type,
      entity_id: item.entity_id,
      actor_id: item.actor?.id ?? null,
      poster_id: item.data?.poster_id ?? null,
    });
  }

  function onRefresh() {
    setRefreshing(true);
    void (async () => {
      await run();
      if (mountedRef.current) setRefreshing(false);
    })();
  }

  function onRetry() {
    setStatus("loading");
    void (async () => {
      await run();
    })();
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={styles.topRow}>
          <Pressable
            onPress={goBack}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={palette.inkSoft} />
          </Pressable>
          <Text style={styles.wordmark}>Notifications</Text>
          <Pressable
            onPress={markAll}
            disabled={marking || !anyUnread}
            style={[
              styles.iconBtn,
              (marking || !anyUnread) && styles.iconBtnOff,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Mark all notifications as read"
          >
            <Ionicons name="checkmark-done" size={20} color={palette.inkSoft} />
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          {unreadCount > 0
            ? `${unreadCount} unread · Reactions to your notices, new followers, and moderator decisions.`
            : "Reactions to your notices, new followers, and moderator decisions."}
        </Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => {
          const entry = COPY[item.type];
          const icon: keyof typeof Ionicons.glyphMap = entry?.icon ?? "notifications";
          const actor =
            item.actor?.full_name?.trim() || item.actor?.username || "Someone";
          const read = readIds.has(item.id);
          const last = index === items.length - 1;
          const sentence = entry
            ? entry.text(actor)
            : item.type.replace(/_/g, " ");
          return (
            <Pressable
              onPress={() => openItem(item)}
              onLongPress={() => confirmDelete(item)}
              style={[
                styles.row,
                !read && styles.rowUnread,
                last && styles.rowLast,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                read ? sentence : `${sentence}, unread`
              }
              accessibilityHint="Long-press to delete this notification"
            >
              <View style={[styles.iconBox, read ? styles.iconRead : styles.iconUnread]}>
                <Ionicons
                  name={icon}
                  size={17}
                  color={read ? palette.stone : palette.crimson}
                />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowText, !read && styles.rowTextUnread]}>
                  {sentence}
                </Text>
                <Text style={styles.rowTime}>{relativeTime(item.created_at)}</Text>
              </View>
              {!read ? <View style={styles.dot} /> : null}
              <Ionicons
                name="chevron-forward"
                size={16}
                color={palette.stone}
                style={styles.chevron}
              />
            </Pressable>
          );
        }}
        contentContainerStyle={
          items.length === 0 ? styles.emptyContent : styles.sheet
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.stone}
          />
        }
        ListEmptyComponent={
          <View style={styles.stateBox}>
            {status === "loading" ? (
              <ActivityIndicator size="large" color={palette.inkSoft} />
            ) : status === "error" ? (
              <>
                <Ionicons
                  name="notifications-off-outline"
                  size={30}
                  color={palette.stone}
                />
                <Text style={styles.stateText}>Could not load your notifications.</Text>
                <Pressable onPress={onRetry} style={styles.retry}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Ionicons name="notifications" size={26} color={palette.stone} />
                <Text style={styles.stateText}>
                  Nothing yet — likes, replies and mod decisions land here.
                </Text>
              </>
            )}
          </View>
        }
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    header: {
      backgroundColor: palette.card,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
      gap: 2,
    },
    topRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    iconBtn: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      marginLeft: -8,
    },
    iconBtnOff: { opacity: 0.35 },
    wordmark: { flex: 1, fontSize: 24, fontWeight: "800", color: palette.ink },
    subtitle: { fontSize: 13, color: palette.stone },
    // One hairline-framed sheet hugging its rows, exactly how the web
    // renders the list inside a `.notice` card.
    sheet: {
      marginHorizontal: 16,
      marginTop: 12,
      marginBottom: 24,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    emptyContent: { flexGrow: 1, justifyContent: "center" },
    row: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    rowUnread: { backgroundColor: `${palette.amber}1a` },
    rowLast: { borderBottomWidth: 0 },
    iconBox: {
      width: 36,
      height: 36,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: "center",
      justifyContent: "center",
    },
    iconRead: {
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    iconUnread: {
      borderColor: `${palette.crimson}4d`,
      backgroundColor: `${palette.crimson}1a`,
    },
    rowBody: { flex: 1, gap: 2 },
    rowText: { fontSize: 14, fontWeight: "500", color: palette.inkSoft },
    rowTextUnread: { fontWeight: "700", color: palette.ink },
    rowTime: { fontSize: 12, color: palette.stone },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: palette.crimson,
      marginTop: 6,
    },
    chevron: { opacity: 0.7, marginTop: 6 },
    stateBox: { alignItems: "center", padding: 32, gap: 12 },
    stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  }),
);
