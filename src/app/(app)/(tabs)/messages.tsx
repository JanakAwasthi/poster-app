import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { ConversationListItem } from "@app/lib/messages-client";
import {
  deleteConversation,
  deleteConversationLabel,
  loadConversationRows,
  markConversationRead,
} from "@app/lib/messages-client";
import { makeStyles } from "@app/lib/theme-context";
import { freshChannel } from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";

/**
 * Messages (spec §42, §109): the inbox. The same four-part load the web
 * messages page runs — conversation rows, unread counts, peer profiles,
 * latest-message previews and subject titles side-loaded in parallel.
 *
 * Realtime INSERTs/UPDATEs/DELETEs on `messages` (RLS only emits rows we
 * may read) refetch the inbox — the conversation tables are not published
 * (D9), so the list reconciles from the messages stream, never from
 * conversation events. Unread badges are per row; mark-read fires at tap
 * time here and again inside the thread. Tapping a row's avatar opens that
 * member's profile instead of the thread.
 *
 * Presentation mirrors the web's `conversation-list.tsx`: rows flush inside
 * one hairline-framed sheet on the wall, square initial avatars, an amber
 * tint on unread rows, a VERIFIED stamp, and a name search above the list.
 * Long-press deletes (mobile-native; the web hides it behind a hover
 * button).
 */
export default function MessagesScreen() {
  const { palette, styles } = useStyles();
  const [rows, setRows] = useState<ConversationListItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    try {
      const result = await loadConversationRows();
      if (!mountedRef.current) return;
      if (result.ok) {
        setRows(result.rows);
        setStatus("ready");
      } else {
        setStatus("error");
      }
    } catch {
      if (mountedRef.current) setStatus("error");
    }
  }, []);

  // Refetch on every focus (mount included): mark-read inside the thread
  // updates conversation_participants, which emits no messages event — the
  // badges reconcile from the focus query, never from the socket alone.
  useFocusEffect(
    useCallback(() => {
      void run();
    }, [run]),
  );

  // Live inbox: any messages event refetches (one cheap query) — the
  // server decides what RLS lets this viewer read.
  useEffect(() => {
    const channel = freshChannel("messages:inbox")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => {
        void (async () => {
          await run();
        })();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, () => {
        void (async () => {
          await run();
        })();
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, () => {
        void (async () => {
          await run();
        })();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [run]);

  function onRefresh() {
    setRefreshing(true);
    void (async () => {
      await run();
      setRefreshing(false);
    })();
  }

  function onRetry() {
    setStatus("loading");
    void (async () => {
      await run();
    })();
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  function openThread(row: ConversationListItem) {
    // Optimistic: opening a thread reads it; the badge drops now and the
    // focus refetch confirms it on the way back.
    setRows((current) =>
      current.map((item) => (item.id === row.id ? { ...item, unread: 0 } : item)),
    );
    // Belt-and-braces: zero the server-side counter at tap time, not only
    // inside the thread — closes the window where the badge lingers if the
    // thread screen's own call races or the push is interrupted. The RPC
    // resolves with `{ error }`, never rejects, so fire-and-forget the
    // helper (a bare `supabase.rpc(...)` builder would never fire at all).
    void markConversationRead(row.id);
    router.push({ pathname: "/messages/[id]", params: { id: row.id } });
  }

  function confirmDelete(row: ConversationListItem) {
    Alert.alert(
      "Delete this conversation?",
      "Every message in it disappears for both members. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              const result = await deleteConversation(row.id);
              if (!mountedRef.current) return;
              if (!result.ok) {
                Alert.alert(deleteConversationLabel(result.error));
                return;
              }
              await run();
            })();
          },
        },
      ],
    );
  }

  // Search by name or @username, the way the web list filters.
  const term = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(term) ||
        (row.username?.toLowerCase().includes(term) ?? false),
    );
  }, [rows, term]);

  const totalUnread = rows.reduce((sum, row) => sum + row.unread, 0);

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
          <Text style={styles.wordmark}>Messages</Text>
          <Pressable
            onPress={() => {
              if (searchOpen) setQuery("");
              setSearchOpen((open) => !open);
            }}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? "Close search" : "Search conversations"}
          >
            <Ionicons
              name={searchOpen ? "close" : "search"}
              size={20}
              color={palette.inkSoft}
            />
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          {totalUnread > 0
            ? `${totalUnread} unread · Notes between neighbours · सन्देश`
            : "Notes between neighbours · सन्देश"}
        </Text>
        {searchOpen ? (
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={16} color={palette.stone} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search by name"
              placeholderTextColor={palette.stone}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search conversations by name"
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={17} color={palette.stone} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => {
          const unread = item.unread > 0;
          const last = index === visible.length - 1;
          return (
            <Pressable
              onPress={() => openThread(item)}
              onLongPress={() => confirmDelete(item)}
              style={[
                styles.row,
                unread && styles.rowUnread,
                last && styles.rowLast,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                unread
                  ? `${item.name}, ${item.unread} unread messages`
                  : item.name
              }
              accessibilityHint="Long-press to delete this conversation"
            >
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/profile/[id]",
                    params: { id: item.otherUserId },
                  })
                }
                hitSlop={6}
                style={styles.avatar}
                accessibilityRole="button"
                accessibilityLabel={`View ${item.name}'s profile`}
              >
                <Text style={styles.avatarInitial}>{item.initial}</Text>
              </Pressable>
              <View style={styles.rowBody}>
                <View style={styles.nameRow}>
                  <Text
                    style={[styles.name, unread && styles.nameUnread]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  {item.isVerified ? (
                    <Text style={styles.stamp}>VERIFIED</Text>
                  ) : null}
                  <Text style={styles.time}>{item.time}</Text>
                </View>
                {item.subjectTitle ? (
                  <Text style={styles.subject} numberOfLines={1}>
                    Re: {item.subjectTitle}
                  </Text>
                ) : null}
                <View style={styles.previewRow}>
                  <Text
                    style={[styles.preview, unread && styles.previewUnread]}
                    numberOfLines={1}
                  >
                    {item.preview}
                  </Text>
                  {unread ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>
                        {item.unread > 9 ? "9+" : item.unread}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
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
          visible.length === 0 ? styles.emptyContent : styles.sheet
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
                  name="chatbubble-ellipses-outline"
                  size={30}
                  color={palette.stone}
                />
                <Text style={styles.stateText}>Could not load your messages.</Text>
                <Pressable onPress={onRetry} style={styles.retry}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </>
            ) : rows.length === 0 ? (
              <>
                <Ionicons name="chatbubbles-outline" size={30} color={palette.stone} />
                <Text style={styles.stateTitle}>No conversations yet</Text>
                <Text style={styles.stateText}>
                  Open any poster and tap Message to start a chat with its
                  creator.
                </Text>
              </>
            ) : (
              <>
                <Ionicons name="search-outline" size={30} color={palette.stone} />
                <Text style={styles.stateTitle}>No matches</Text>
                <Text style={styles.stateText}>
                  Nobody in your conversations is named “
                  {query.trim()}”.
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
      paddingBottom: 12,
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
    wordmark: { flex: 1, fontSize: 24, fontWeight: "800", color: palette.ink },
    subtitle: { fontSize: 13, color: palette.stone },
    searchWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: palette.wall,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      paddingHorizontal: 10,
      height: 40,
      marginTop: 8,
    },
    searchInput: {
      flex: 1,
      fontSize: 15,
      color: palette.ink,
      paddingVertical: 0,
    },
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
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    rowUnread: { backgroundColor: `${palette.amber}1a` },
    rowLast: { borderBottomWidth: 0 },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: { fontSize: 15, fontWeight: "700", color: palette.stone },
    rowBody: { flex: 1, gap: 2 },
    nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    name: { fontSize: 15, fontWeight: "600", color: palette.ink, flexShrink: 1 },
    nameUnread: { fontWeight: "800" },
    stamp: {
      fontSize: 9,
      fontWeight: "700",
      color: palette.crimson,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.crimson,
      backgroundColor: `${palette.crimson}17`,
      borderRadius: 4,
      paddingHorizontal: 5,
      paddingVertical: 1,
      letterSpacing: 1,
      overflow: "hidden",
    },
    time: { fontSize: 11, color: palette.stone, marginLeft: "auto" },
    subject: { fontSize: 12, color: palette.crimson },
    previewRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    preview: { fontSize: 13, color: palette.stone, flex: 1 },
    previewUnread: { color: palette.ink, fontWeight: "700" },
    badge: {
      backgroundColor: palette.crimson,
      borderRadius: 4,
      minWidth: 18,
      paddingHorizontal: 5,
      paddingVertical: 1,
      alignItems: "center",
    },
    badgeText: { fontSize: 10, fontWeight: "700", color: "#ffffff" },
    chevron: { opacity: 0.7 },
    stateBox: { alignItems: "center", padding: 32, gap: 12 },
    stateTitle: { fontSize: 16, fontWeight: "700", color: palette.ink },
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
