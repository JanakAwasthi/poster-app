import type { RealtimeChannel } from "@supabase/supabase-js";

import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChatView } from "@app/components/chat-view";
import { useAuth } from "@app/lib/auth-context";
import { resolveAvatar } from "@app/lib/image";
import {
  deleteMessage,
  deleteMessageLabel,
  loadMessagesSince,
  loadOlderMessages,
  loadThread,
  sendMessage,
  toggleMessageReaction,
  SEND_MESSAGES,
  type ThreadPayload,
} from "@app/lib/messages-client";
import { makeStyles } from "@app/lib/theme-context";
import {
  forgetChannel,
  freshChannel,
  sharedChannel,
} from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";
import {
  applyReactionGroup,
  messageClock,
  MESSAGE_PAGE_SIZE,
  patchReaction,
  QUICK_REACTIONS,
  type MessageView,
} from "@/lib/messages";

/**
 * Chat thread (spec §43–45, §109): message bubbles over an inverted list,
 * optimistic reactions reconciled by the socket and the server read-back,
 * a two-step delete, typing presence on its own topic, reconnect catch-up
 * through `loadMessagesSince`, and older pages prepended without losing
 * position (an inverted list keeps the visual anchor when items are
 * prepended at its far end).
 *
 * Realtime is an enhancement: our own sends append from the action result,
 * and the `chat:{id}` channel catches the other member's messages, soft
 * deletes and reaction toggles. Dedupes by id either way. On reconnect (a
 * later SUBSCRIBED than the first) we tail-fetch whatever the socket missed.
 */
const TYPING_TRACK_MS = 1200;
const TYPING_IDLE_MS = 2500;
/** Message menu geometry: fixed width; height is measured once mounted. */
const MENU_W = 236;
const MENU_H_EST = 88;
const MENU_GAP = 8;

type Status = "loading" | "ready" | "missing";
/** Window-space rect of the bubble a menu is anchored to. */
type AnchorRect = { x: number; y: number; w: number; h: number };

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Back always lands on the inbox: a thread can arrive from a push or
 * deeplink with no history behind it, where a plain `back()` would strand
 * the user on Home.
 */
function backToMessages() {
  if (router.canGoBack()) router.back();
  else router.replace("/messages");
}

export default function ConversationThreadScreen() {
  const { palette, styles } = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = typeof id === "string" ? id : "";
  const { session } = useAuth();
  const selfId = session?.user.id ?? null;
  const insets = useSafeAreaInsets();
  const { width: windowW, height: windowH } = useWindowDimensions();

  const [status, setStatus] = useState<Status>("loading");
  const [payload, setPayload] = useState<ThreadPayload | null>(null);
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  /** Open message menu: the message id plus the bubble's window-space rect. */
  const [menu, setMenu] = useState<{ id: string; anchor: AnchorRect } | null>(
    null,
  );
  /** Measured menu height — vertical placement depends on it. */
  const [menuHeight, setMenuHeight] = useState(MENU_H_EST);
  /** Measured overlay size — clamping depends on it (window until then). */
  const [menuArea, setMenuArea] = useState<{ w: number; h: number } | null>(
    null,
  );
  /** Message id whose body was just copied (swap Copy → Copied briefly). */
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** Floating "jump to latest" while the reader is scrolled away. */
  const [showJump, setShowJump] = useState(false);

  const listRef = useRef<FlatList<MessageView> | null>(null);
  // Bubble views by message id — the menu measures its own bubble through
  // these, so the anchor follows the row wherever the list put it.
  const bubbleRefs = useRef(new Map<string, View>());
  // Timestamp of the newest message we hold — the reconnect catch-up keys on it.
  const lastSeen = useRef<string | null>(null);
  // Presence plumbing lives in the channel's closure; the composer only ever
  // calls through this handle (or a no-op before the channel mounts).
  const setTyping = useRef<(typing: boolean) => void>(() => {});
  const typingIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const snapshot = {
      status: "missing" as Status,
      payload: null as ThreadPayload | null,
    };
    try {
      const result = await loadThread(conversationId);
      if (result.ok) {
        snapshot.payload = result;
        snapshot.status = "ready";
      }
    } catch {
      snapshot.status = "missing";
    }
    if (!mountedRef.current) return;
    // One mounted-gate so every setState below is ref-controlled (the
    // effects rule exempts setState behind a ref-derived branch) — no
    // branches between the gate and the flush, only ternaries.
    const ready = snapshot.payload;
    setPayload(ready);
    setMessages(ready ? ready.messages : []);
    setHasMore(ready ? ready.hasMore : false);
    setStatus(snapshot.status);
    if (ready) {
      void supabase.rpc("mark_conversation_read", {
        p_conversation: conversationId,
      });
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const newest = messages[messages.length - 1];
    if (newest) lastSeen.current = newest.created_at;
  }, [messages]);

  // Realtime: the channel is this component's alone — a channel's postgres
  // bindings are frozen at subscribe(), so it cannot share one. On reconnect
  // (a later SUBSCRIBED than the first) we tail-fetch whatever the socket
  // missed while down. Reactions are unfiltered at the socket — RLS only
  // emits rows we may read — then patched locally; unknown message ids are
  // a no-op.
  useEffect(() => {
    if (!conversationId) return;
    let joined = false;
    const channel = freshChannel(`chat:${conversationId}`, {
      // Hold SUBSCRIBED until the server confirms replication: the
      // catch-up below then covers every row up to that instant.
      config: { postgres_changes_options: { wait: true } },
    })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as unknown as Omit<MessageView, "reactions">;
          setMessages((current) =>
            current.some((m) => m.id === row.id)
              ? current
              : [...current, { ...row, reactions: [] }],
          );
          // The thread is open, so we are reading this conversation now —
          // clear its inbox badge (idempotent; covers the peer's send).
          void supabase.rpc("mark_conversation_read", {
            p_conversation: conversationId,
          });
        },
      )
      // A soft delete lands as a row UPDATE: stamp it locally, keeping the
      // reactions we already hold (the tombstone shows none anyway).
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as unknown as Omit<MessageView, "reactions">;
          setMessages((current) =>
            current.map((m) =>
              m.id === row.id ? { ...row, reactions: m.reactions } : m,
            ),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_reactions" },
        (payload) => {
          const row = payload.new as unknown as {
            message_id: string;
            user_id: string;
            emoji: string;
          };
          setMessages((current) =>
            patchReaction(current, row.message_id, row.emoji, row.user_id, true),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "message_reactions" },
        (payload) => {
          // DELETE payloads carry only the primary key columns in `old`.
          const row = payload.old as unknown as {
            message_id: string;
            user_id: string;
            emoji: string;
          };
          setMessages((current) =>
            patchReaction(current, row.message_id, row.emoji, row.user_id, false),
          );
        },
      )
      .subscribe((subscribed) => {
        if (subscribed !== "SUBSCRIBED") return;
        if (!joined) {
          joined = true;
          return;
        }
        const after = lastSeen.current;
        if (!after) return;
        void loadMessagesSince(conversationId, after)
          .then((result) => {
            if (!result.ok) return;
            setMessages((current) => {
              const seen = new Set(current.map((m) => m.id));
              const missed = result.messages.filter((row) => !seen.has(row.id));
              return missed.length ? [...current, ...missed] : current;
            });
          })
          // Offline mid-fetch: the next event or reload reconciles.
          .catch(() => undefined);
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId]);

  // Presence: its own topic (typing meta must not ride a postgres channel).
  // Each side broadcasts itself with track(); we read the peer from the flat
  // state — presence keys are opaque server-side, so we filter on the
  // user_id we wrote into the meta instead of trusting the key.
  const peerId = payload?.peer.id ?? null;
  useEffect(() => {
    if (!conversationId || !selfId) return;
    type PresenceMeta = { user_id: string; online_at: number; typing: boolean };
    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    // The topic must stay deterministic — both peers join the same room — so
    // unlike the postgres channels this one waits out any previous
    // subscription's in-flight leave before binding (see sharedChannel).
    void (async () => {
      const resolved = await sharedChannel(`chat:${conversationId}:typing`, {
        config: { presence: { enabled: true } },
      });
      if (cancelled) {
        forgetChannel(resolved);
        return;
      }
      channel = resolved
        .on("presence", { event: "sync" }, () => {
          const metas = Object.values(
            resolved.presenceState<PresenceMeta>(),
          ).flat();
          const peerMetas = metas.filter((meta) => meta.user_id === peerId);
          setPeerOnline(peerMetas.length > 0);
          setPeerTyping(peerMetas.some((meta) => meta.typing === true));
        })
        .subscribe((subscribed) => {
          if (subscribed !== "SUBSCRIBED") return;
          void resolved
            .track({ user_id: selfId, online_at: Date.now(), typing: false })
            // Track is best-effort: presence failing must never break the chat.
            .catch(() => undefined);
        });
    })();

    let trackedAt = 0;
    setTyping.current = (typing: boolean) => {
      const active = channel;
      if (!active) return;
      const now = Date.now();
      if (typingIdle.current) {
        clearTimeout(typingIdle.current);
        typingIdle.current = null;
      }
      if (typing) {
        if (now - trackedAt < TYPING_TRACK_MS) return;
        trackedAt = now;
        void active
          .track({ user_id: selfId, online_at: now, typing: true })
          .catch(() => undefined);
        typingIdle.current = setTimeout(() => {
          typingIdle.current = null;
          trackedAt = 0;
          void active
            .track({ user_id: selfId, online_at: Date.now(), typing: false })
            .catch(() => undefined);
        }, TYPING_IDLE_MS);
        return;
      }
      trackedAt = 0;
      void active
        .track({ user_id: selfId, online_at: now, typing: false })
        .catch(() => undefined);
    };

    return () => {
      cancelled = true;
      setTyping.current = () => {};
      if (typingIdle.current) {
        clearTimeout(typingIdle.current);
        typingIdle.current = null;
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, [conversationId, peerId, selfId]);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  async function copyMessage(message: MessageView) {
    if (message.deleted_at) return;
    try {
      await Clipboard.setStringAsync(message.body);
      setCopiedId(message.id);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedId(null), 1500);
    } catch {
      Alert.alert("Could not copy that message.");
    }
  }

  /**
   * Opens the action menu anchored to this message's own bubble (tap or
   * long-press, WhatsApp/Messenger style): the bubble's window rect drives
   * placement, so the menu can never land somewhere it is clipped.
   */
  function openActions(message: MessageView) {
    if (message.deleted_at) return;
    const node = bubbleRefs.current.get(message.id);
    if (!node) return;
    node.measureInWindow((x, y, w, h) => {
      if (!mountedRef.current) return;
      setMenu({ id: message.id, anchor: { x, y, w, h } });
    });
  }

  /**
   * Two-step delete: the confirm dialog plays the web's "arm then confirm"
   * role. The action result carries the tombstoned row, so both our copy
   * and the realtime UPDATE echo reconcile to the same state.
   */
  function confirmDelete(message: MessageView) {
    if (!payload || message.deleted_at || message.sender_id !== payload.selfId) {
      return;
    }
    setMenu(null);
    Alert.alert(
      "Delete this message?",
      "Both members will see it as removed. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              const result = await deleteMessage(message.id);
              if (!mountedRef.current) return;
              if (result.ok) {
                setMessages((current) =>
                  current.map((row) =>
                    row.id === message.id
                      ? { ...row, deleted_at: result.message.deleted_at }
                      : row,
                  ),
                );
              } else if (result.error === "not_found") {
                setMessages((current) =>
                  current.map((row) =>
                    row.id === message.id
                      ? { ...row, deleted_at: new Date().toISOString() }
                      : row,
                  ),
                );
              } else {
                Alert.alert(deleteMessageLabel(result.error));
              }
            })();
          },
        },
      ],
    );
  }

  /**
   * Toggle one emoji for the viewer: optimistic patch first (the socket
   * will also echo our own write, which the patch de-dupes), then reconcile
   * with the server's read-back of the whole emoji group. A failure rolls
   * the optimistic row back.
   */
  async function toggleReaction(messageId: string, emoji: string) {
    if (!payload) return;
    const message = messages.find((m) => m.id === messageId);
    if (!message || message.deleted_at) return;
    const next = !message.reactions.some(
      (r) => r.emoji === emoji && r.userIds.includes(payload.selfId),
    );
    setMenu(null);
    setMessages((current) => patchReaction(current, messageId, emoji, payload.selfId, next));

    const result = await toggleMessageReaction(messageId, emoji, next);
    if (result.ok) {
      setMessages((current) => applyReactionGroup(current, messageId, result.reaction));
    } else {
      setMessages((current) => patchReaction(current, messageId, emoji, payload.selfId, !next));
      Alert.alert("Could not update that reaction.");
    }
  }

  async function sendDraft() {
    if (!payload) return;
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    const result = await sendMessage(payload.conversationId, body);
    if (result.ok) {
      setDraft("");
      setTyping.current(false);
      const row = result.message;
      setMessages((current) =>
        current.some((m) => m.id === row.id) ? current : [...current, row],
      );
    } else {
      Alert.alert(
        SEND_MESSAGES[result.error] ?? "Message could not be sent. Try again.",
      );
    }
    setSending(false);
  }

  async function loadOlder() {
    if (!payload || !hasMore || olderLoading || messages.length === 0) return;
    setOlderLoading(true);
    const before = messages[0].created_at;
    const result = await loadOlderMessages(payload.conversationId, before);
    if (result.ok) {
      setHasMore(result.messages.length === MESSAGE_PAGE_SIZE);
      const older = result.messages.filter(
        (row) => !messages.some((m) => m.id === row.id),
      );
      setMessages((current) => [...older, ...current]);
    } else {
      Alert.alert("Could not load earlier messages.");
    }
    setOlderLoading(false);
  }

  // Newest-first for the inverted list — index 0 renders at the visual
  // bottom, so the newest message sits where the composer is.
  const timeline = useMemo(() => [...messages].reverse(), [messages]);
  const actionMessage = menu
    ? messages.find((m) => m.id === menu.id) ?? null
    : null;

  // Menu placement in the overlay's own coordinates (its origin sits inside
  // the safe-area padding, so window rects are shifted by the insets).
  // Prefer above the bubble, flip below when clipped, then clamp to the
  // overlay — the menu can hug the message but never leave the screen.
  let menuLeft = MENU_GAP;
  let menuTop = MENU_GAP;
  if (menu && actionMessage) {
    const localX = menu.anchor.x - insets.left;
    const localY = menu.anchor.y - insets.top;
    const areaW = menuArea?.w ?? windowW;
    const areaH = menuArea?.h ?? windowH - insets.top - insets.bottom;
    menuLeft = clamp(localX, MENU_GAP, areaW - MENU_W - MENU_GAP);
    menuTop = localY - menuHeight - MENU_GAP;
    if (menuTop < MENU_GAP) menuTop = localY + menu.anchor.h + MENU_GAP;
    menuTop = clamp(menuTop, MENU_GAP, areaH - menuHeight - MENU_GAP);
  }
  const peerName = payload
    ? payload.peer.fullName || payload.peer.username
    : "member";
  const peerAvatar = payload ? resolveAvatar(payload.peer.avatarUrl) : null;
  const subject = payload ? payload.subject : null;

  if (status === "loading") {
    return (
      <ChatView style={styles.safe}>
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={palette.inkSoft} />
        </View>
      </ChatView>
    );
  }

  if (status === "missing" || !payload) {
    return (
      <ChatView style={styles.safe}>
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>
            That conversation is no longer available.
          </Text>
          <Pressable onPress={backToMessages} style={styles.retry}>
            <Text style={styles.retryText}>Go back</Text>
          </Pressable>
        </View>
      </ChatView>
    );
  }

  return (
    <ChatView style={styles.safe} keyboard>
      <View style={styles.header}>
        <Pressable
          onPress={backToMessages}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to messages"
        >
          <Ionicons name="chevron-back" size={22} color={palette.inkSoft} />
        </Pressable>
        <Pressable
          onPress={() =>
            router.push({
              pathname: "/profile/[id]",
              params: { id: payload.peer.id },
            })
          }
          style={styles.peerBtn}
          accessibilityRole="button"
          accessibilityLabel={`Open ${peerName}'s profile`}
        >
          <View style={styles.avatar}>
            {peerAvatar ? (
              <Image source={{ uri: peerAvatar }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarInitial}>
                {peerName.charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.headerBody}>
            <View style={styles.nameRow}>
              <Text style={styles.peerName} numberOfLines={1}>
                {peerName}
              </Text>
              {payload.peer.isVerified ? (
                <Ionicons name="checkmark-circle" size={13} color={palette.moss} />
              ) : null}
            </View>
            {subject ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/poster/[id]",
                    params: { id: subject.id },
                  })
                }
              >
                <Text style={styles.subject} numberOfLines={1}>
                  Re: {subject.title}
                </Text>
              </Pressable>
            ) : (
              <Text style={styles.handle}>@{payload.peer.username}</Text>
            )}
          </View>
        </Pressable>
      </View>

      <View style={styles.stage}>
        <FlatList
          ref={listRef}
          data={timeline}
          keyExtractor={(item) => item.id}
          inverted
          renderItem={({ item }) => {
            if (item.kind === "system") {
              return (
                <View style={styles.systemRow}>
                  <Text style={styles.systemText}>{item.body}</Text>
                </View>
              );
            }
            const mine = item.sender_id === selfId;
            return (
              <View style={[styles.bubbleRow, mine ? styles.rowMine : null]}>
                <View style={styles.bubbleWrap}>
                  <Pressable
                    ref={(node) => {
                      if (node) bubbleRefs.current.set(item.id, node);
                      else bubbleRefs.current.delete(item.id);
                    }}
                    onPress={() => openActions(item)}
                    onLongPress={() => openActions(item)}
                    delayLongPress={350}
                    style={[
                      styles.bubble,
                      mine ? styles.bubbleMine : styles.bubbleTheirs,
                    ]}
                  >
                    {item.deleted_at ? (
                      <Text
                        style={[
                          styles.bodyText,
                          styles.bodyRemoved,
                          mine ? styles.bodyRemovedMine : null,
                        ]}
                      >
                        Message removed
                      </Text>
                    ) : (
                      <Text
                        style={[
                          styles.bodyText,
                          mine ? styles.bodyTextMine : null,
                        ]}
                      >
                        {item.body}
                      </Text>
                    )}
                    <Text
                      style={[
                        styles.clock,
                        mine ? styles.clockMine : null,
                      ]}
                    >
                      {messageClock(item.created_at)}
                    </Text>
                  </Pressable>

                  {item.deleted_at ? null : (
                    <View
                      style={[
                        styles.reactionRow,
                        mine ? styles.rowMine : null,
                      ]}
                    >
                      {item.reactions.map((reaction) => {
                        const own = reaction.userIds.includes(payload.selfId);
                        return (
                          <Pressable
                            key={reaction.emoji}
                            onPress={() => void toggleReaction(item.id, reaction.emoji)}
                            style={[
                              styles.reactionPill,
                              own ? styles.reactionPillOwn : null,
                            ]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: own }}
                            accessibilityLabel={`${reaction.emoji} reaction, ${reaction.count}${own ? ", reacted by you" : ""}`}
                          >
                            <Text style={styles.reactionEmoji}>
                              {reaction.emoji}
                            </Text>
                            <Text style={styles.reactionCount}>
                              {reaction.count}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            );
          }}
          contentContainerStyle={styles.listContent}
          onEndReachedThreshold={0.6}
          onEndReached={() => void loadOlder()}
          onScroll={(event) => {
            setShowJump(event.nativeEvent.contentOffset.y > 200);
          }}
          onScrollBeginDrag={() => {
            if (menu) setMenu(null);
          }}
          onMomentumScrollBegin={() => {
            if (menu) setMenu(null);
          }}
          scrollEventThrottle={120}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            olderLoading ? (
              <View style={styles.olderFooter}>
                <ActivityIndicator color={palette.inkSoft} />
              </View>
            ) : null
          }
          ListFooterComponent={
            <View style={styles.startNote}>
              <Text style={styles.startNoteText}>Start of the conversation</Text>
            </View>
          }
        />

        {showJump ? (
          <Pressable
            onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
            style={styles.jumpBtn}
            accessibilityRole="button"
          >
            <Ionicons name="arrow-down" size={14} color={palette.ink} />
            <Text style={styles.jumpText}>Jump to latest</Text>
          </Pressable>
        ) : null}

        <View style={styles.composer}>
          <Text style={styles.presenceLine} numberOfLines={1}>
            {peerTyping
              ? `${peerName} is typing…`
              : peerOnline
                ? `${peerName} is online`
                : ""}
          </Text>
          <View style={styles.composerRow}>
            <TextInput
              value={draft}
              onChangeText={(value) => {
                setDraft(value);
                setTyping.current(true);
              }}
              maxLength={2000}
              multiline
              placeholder={`Message ${peerName}…`}
              placeholderTextColor={palette.stone}
              style={styles.composerInput}
              accessibilityLabel="Message"
            />
            <Pressable
              onPress={() => void sendDraft()}
              disabled={sending || draft.trim().length === 0}
              style={[
                styles.sendBtn,
                (sending || draft.trim().length === 0) && styles.sendBtnOff,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              {sending ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="send" size={18} color="#ffffff" />
              )}
            </Pressable>
          </View>
        </View>
      </View>

      {menu && actionMessage ? (
        <View
          style={styles.menuOverlay}
          onLayout={(event) =>
            setMenuArea({
              w: event.nativeEvent.layout.width,
              h: event.nativeEvent.layout.height,
            })
          }
          pointerEvents="box-none"
        >
          <Pressable
            onPress={() => setMenu(null)}
            style={styles.backdrop}
            accessibilityLabel="Close message actions"
          />
          <View
            onLayout={(event) => setMenuHeight(event.nativeEvent.layout.height)}
            style={[styles.actionsCard, { left: menuLeft, top: menuTop }]}
          >
            <View style={styles.menuReactions}>
              {QUICK_REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  onPress={() => void toggleReaction(actionMessage.id, emoji)}
                  style={styles.actionEmojiBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`React with ${emoji}`}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            <View
              style={[
                styles.menuActions,
                actionMessage.sender_id !== selfId && styles.menuActionsSingle,
              ]}
            >
              <Pressable
                onPress={() => void copyMessage(actionMessage)}
                style={styles.actionTextBtn}
                accessibilityRole="button"
              >
                <Text style={styles.actionTextBtnLabel}>
                  {copiedId === actionMessage.id ? "Copied" : "Copy"}
                </Text>
              </Pressable>
              {actionMessage.sender_id === selfId ? (
                <Pressable
                  onPress={() => confirmDelete(actionMessage)}
                  style={styles.actionTextBtn}
                  accessibilityRole="button"
                >
                  <Text style={[styles.actionTextBtnLabel, styles.actionDelete]}>
                    Delete
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}
    </ChatView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    stateBox: { alignItems: "center", justifyContent: "center", flex: 1, gap: 12 },
    stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
    header: {
      backgroundColor: palette.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    backBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    peerBtn: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
    avatar: {
      width: 36,
      height: 36,
      borderRadius: 999,
      backgroundColor: palette.board,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
    avatarImage: { width: 36, height: 36, borderRadius: 999 },
    headerBody: { flex: 1, gap: 1 },
    nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    peerName: { fontSize: 15, fontWeight: "700", color: palette.ink },
    subject: { fontSize: 12, color: palette.crimson },
    handle: { fontSize: 12, color: palette.stone },
    stage: { flex: 1 },
    listContent: { paddingVertical: 12, paddingHorizontal: 12 },
    systemRow: { paddingVertical: 6, alignItems: "center" },
    systemText: { fontSize: 12, color: palette.stone, textAlign: "center" },
    bubbleRow: { flexDirection: "row", justifyContent: "flex-start", marginVertical: 3 },
    rowMine: { justifyContent: "flex-end" },
    bubbleWrap: { maxWidth: "82%" },
    bubble: {
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    bubbleMine: {
      backgroundColor: palette.crimson,
      borderBottomRightRadius: 5,
    },
    bubbleTheirs: {
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderBottomLeftRadius: 5,
    },
    bodyText: { fontSize: 15, lineHeight: 21, color: palette.ink },
    bodyTextMine: { color: "#ffffff" },
    bodyRemoved: { fontStyle: "italic", color: palette.stone },
    bodyRemovedMine: { color: "rgba(255, 255, 255, 0.85)" },
    clock: { fontSize: 10, color: palette.stone, textAlign: "right", marginTop: 3 },
    clockMine: { color: "rgba(255, 255, 255, 0.7)" },
    reactionRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 4,
      marginTop: 4,
    },
    reactionPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.card,
      borderRadius: 999,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    reactionPillOwn: { borderColor: palette.crimson, backgroundColor: "rgba(220, 38, 38, 0.08)" },
    reactionEmoji: { fontSize: 13 },
    reactionCount: { fontSize: 11, fontWeight: "700", color: palette.inkSoft },
    // The menu layer rides the last child of the chat view: full-screen,
    // above the list, header and composer by sibling order plus zIndex —
    // it can never render behind a message row.
    menuOverlay: {
      ...StyleSheet.absoluteFill,
      zIndex: 1000,
      elevation: 12,
    },
    backdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: "transparent",
    },
    actionsCard: {
      position: "absolute",
      width: MENU_W,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 14,
      paddingHorizontal: 6,
      paddingVertical: 4,
      shadowColor: "#000",
      shadowOpacity: 0.18,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
      elevation: 12,
    },
    menuReactions: {
      flexDirection: "row",
      justifyContent: "center",
      gap: 2,
      paddingVertical: 4,
    },
    menuActions: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
      marginTop: 2,
      paddingHorizontal: 4,
    },
    menuActionsSingle: { justifyContent: "center" },
    actionEmojiBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    actionTextBtn: {
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    actionTextBtnLabel: { fontSize: 13, fontWeight: "600", color: palette.ink },
    actionDelete: { color: palette.crimson },
    olderFooter: { paddingVertical: 10, alignItems: "center" },
    startNote: { paddingVertical: 8, alignItems: "center" },
    startNoteText: { fontSize: 12, color: palette.stone },
    jumpBtn: {
      position: "absolute",
      bottom: 84,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    jumpText: { fontSize: 12, fontWeight: "600", color: palette.ink },
    composer: {
      backgroundColor: palette.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
      paddingHorizontal: 12,
      paddingTop: 4,
      paddingBottom: 10,
    },
    presenceLine: { fontSize: 11, color: palette.stone, height: 14 },
    composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    composerInput: {
      flex: 1,
      maxHeight: 110,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingTop: 9,
      paddingBottom: 9,
      fontSize: 15,
      color: palette.ink,
    },
    sendBtn: {
      width: 40,
      height: 40,
      borderRadius: 999,
      backgroundColor: palette.crimson,
      alignItems: "center",
      justifyContent: "center",
    },
    sendBtnOff: { opacity: 0.4 },
  }),
);
