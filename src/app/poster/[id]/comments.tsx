import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  COMMENT_BODY_MAX,
  COMMENT_COLUMNS,
  countComments,
  type CommentThread,
  type CommentView,
} from "@/lib/comments";
import { relativeTime } from "@/lib/format";
import { ReportModal } from "@app/components/report-modal";
import {
  addComment,
  deleteComment,
  editComment,
  loadThreads,
} from "@app/lib/comments-client";
import { setCommentLike } from "@app/lib/interactions-client";
import { makeStyles } from "@app/lib/theme-context";
import { freshChannel } from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";

/**
 * Threaded comments as a dedicated native modal (spec §62): roots plus one
 * reply level (the database's own cap), the composer doubling as the reply
 * target. Realtime rides the poster's own topic — postgres bindings freeze
 * at subscribe, so every event re-reads or patches in place, exactly like
 * `poster/src/components/comments-section.tsx`. Own counts travel back to
 * the detail screen through its focus refetch and its stats channel.
 */

function postErrorLabel(error: string): string {
  if (error === "auth") return "Log in to comment";
  if (error === "rate_limited")
    return "You're posting quickly — wait a minute and try again";
  if (error === "too_long") return `Keep it under ${COMMENT_BODY_MAX} characters`;
  if (error === "empty") return "Write something first";
  if (error === "bad_id") return "That notice is no longer available";
  if (error === "not_found") return "That comment is no longer available";
  return "Could not post your comment";
}

function withoutComment(current: CommentThread[], id: string): CommentThread[] {
  return current
    .filter((thread) => thread.id !== id)
    .map((thread) => ({
      ...thread,
      replies: thread.replies.filter((reply) => reply.id !== id),
    }));
}

function withLike(
  current: CommentThread[],
  id: string,
  liked: boolean,
  likeCount: number,
): CommentThread[] {
  return current.map((thread) => {
    if (thread.id === id) return { ...thread, liked, like_count: likeCount };
    if (thread.replies.some((reply) => reply.id === id)) {
      return {
        ...thread,
        replies: thread.replies.map((reply) =>
          reply.id === id ? { ...reply, liked, like_count: likeCount } : reply,
        ),
      };
    }
    return thread;
  });
}

function patchBody(
  current: CommentThread[],
  id: string,
  body: string,
  editedAt: string,
): CommentThread[] {
  const patch = <T extends CommentView>(comment: T): T => ({
    ...comment,
    body,
    edited_at: editedAt,
  });
  return current.map((thread) => {
    if (thread.id === id) return patch(thread);
    if (thread.replies.some((reply) => reply.id === id)) {
      return {
        ...thread,
        replies: thread.replies.map((reply) =>
          reply.id === id ? patch(reply) : reply,
        ),
      };
    }
    return thread;
  });
}

type Status = "loading" | "ready" | "error";

export default function CommentsModal() {
  const { palette, styles } = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const posterId = typeof id === "string" ? id : "";

  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [editing, setEditing] = useState<CommentView | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<CommentView | null>(null);

  const inputRef = useRef<TextInput>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Async body only writes a local; setStates flush behind the mountedRef
  // guard so each call is ref-controlled (react-hooks/set-state-in-effect
  // exempts setState behind a ref-derived branch in effects).
  const run = useCallback(async () => {
    let outcome: Awaited<ReturnType<typeof loadThreads>> | null = null;
    try {
      outcome = await loadThreads(posterId);
    } catch {
      outcome = null;
    }
    if (!mountedRef.current) return;
    setThreads((prev) => (outcome?.ok ? outcome.threads : prev));
    setViewerId((prev) => (outcome?.ok ? outcome.viewerId : prev));
    setStatus(outcome?.ok ? "ready" : "error");
  }, [posterId]);

  useEffect(() => {
    void run();
  }, [run]);

  // Live comments on this poster's topic (its own channel: postgres bindings
  // freeze at subscribe). INSERTs re-read the row — the author join can't be
  // built from the payload alone. UPDATEs patch body/counts/edited, or drop
  // the row on soft delete (our own deletes already applied optimistically,
  // so both paths dedupe).
  useEffect(() => {
    const channel = freshChannel(`poster:${posterId}`, {
      config: { postgres_changes_options: { wait: true } },
    })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "comments",
          filter: `poster_id=eq.${posterId}`,
        },
        (payload) => {
          const incoming = payload.new as { id: string };
          void (async () => {
            try {
              const { data, error: loadError } = await supabase
                .from("comments")
                .select(COMMENT_COLUMNS)
                .eq("id", incoming.id)
                .maybeSingle();
              if (loadError || !data) return;
              const comment = data as unknown as CommentView;
              if (!mountedRef.current) return;
              setThreads((current) => {
                const seen = current.some(
                  (thread) =>
                    thread.id === comment.id ||
                    thread.replies.some((reply) => reply.id === comment.id),
                );
                if (seen) return current;
                if (!comment.parent_id) {
                  return [...current, { ...comment, liked: false, replies: [] }];
                }
                return current.map((thread) =>
                  thread.id === comment.parent_id
                    ? {
                        ...thread,
                        replies: [
                          ...thread.replies,
                          { ...comment, liked: false },
                        ],
                      }
                    : thread,
                );
              });
            } catch {
              // Transient fetch failure: the thread catches up on reload.
            }
          })();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "comments",
          filter: `poster_id=eq.${posterId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            body: string;
            edited_at: string | null;
            deleted_at: string | null;
            like_count: number;
            reply_count: number;
          };
          const patch = <T extends CommentView>(comment: T): T => ({
            ...comment,
            body: row.body,
            edited_at: row.edited_at,
            like_count: row.like_count,
            reply_count: row.reply_count,
          });
          setThreads((current) => {
            if (row.deleted_at) return withoutComment(current, row.id);
            return current.map((thread) => {
              if (thread.id === row.id) return patch(thread);
              if (thread.replies.some((reply) => reply.id === row.id)) {
                return {
                  ...thread,
                  replies: thread.replies.map((reply) =>
                    reply.id === row.id ? patch(reply) : reply,
                  ),
                };
              }
              return thread;
            });
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "comments",
          filter: `poster_id=eq.${posterId}`,
        },
        (payload) => {
          const old = payload.old as { id: string };
          setThreads((current) => withoutComment(current, old.id));
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [posterId]);

  const count = countComments(threads);
  const canSubmit = draft.trim().length > 0 && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const target = replyTo;
    const result = await addComment(posterId, draft, target?.id ?? null);
    setBusy(false);
    if (!mountedRef.current) return;

    if (!result.ok) {
      setError(postErrorLabel(result.error));
      return;
    }

    const posted = result.comment;
    setThreads((current) => {
      if (target) {
        return current.map((thread) =>
          thread.id === target.id
            ? { ...thread, replies: [...thread.replies, posted] }
            : thread,
        );
      }
      return [...current, { ...posted, replies: [] }];
    });
    setDraft("");
    setReplyTo(null);
  }

  async function submitEdit() {
    if (!editing || busy) return;
    setBusy(true);
    setError(null);
    const result = await editComment(editing.id, editDraft);
    setBusy(false);
    if (!mountedRef.current) return;

    if (!result.ok) {
      setError(postErrorLabel(result.error));
      return;
    }
    const updated = result.comment;
    setThreads((current) =>
      patchBody(current, updated.id, updated.body, updated.edited_at ?? ""),
    );
    setEditing(null);
    setEditDraft("");
  }

  async function remove(comment: CommentView, rootId: string | null) {
    const result = await deleteComment(comment.id);
    if (!mountedRef.current) return;
    if (!result.ok) {
      setError("Could not delete that comment");
      return;
    }
    setThreads((current) =>
      rootId
        ? current.map((thread) =>
            thread.id === rootId
              ? {
                  ...thread,
                  replies: thread.replies.filter((r) => r.id !== comment.id),
                }
              : thread,
          )
        : current.filter((thread) => thread.id !== comment.id),
    );
    if (replyTo?.id === comment.id || replyTo?.id === rootId) setReplyTo(null);
  }

  async function toggleLike(comment: CommentView) {
    const next = !comment.liked;
    const previous = comment.like_count;
    // Optimistic: flip the heart and move the count the way the trigger will.
    setThreads((current) =>
      withLike(
        current,
        comment.id,
        next,
        next ? previous + 1 : Math.max(0, previous - 1),
      ),
    );

    const result = await setCommentLike(comment.id, next);
    if (!mountedRef.current) return;
    if (!result.ok) {
      setThreads((current) => withLike(current, comment.id, !next, previous));
      setError("Could not update that like");
      return;
    }
    setThreads((current) =>
      withLike(current, comment.id, result.liked, result.likeCount),
    );
  }

  function renderComment(comment: CommentView, rootId: string | null) {
    const mine = viewerId !== null && comment.author?.id === viewerId;
    const name = comment.author?.full_name || comment.author?.username || "Someone";
    const initial = name.trim().charAt(0).toUpperCase() || "?";
    const edited =
      comment.edited_at &&
      Math.abs(Date.parse(comment.edited_at) - Date.parse(comment.created_at)) >
        60_000;
    const isEditing = editing?.id === comment.id;

    return (
      <View key={comment.id} style={[styles.comment, rootId !== null && styles.reply]}>
        <View style={styles.avatar}>
          <Text style={styles.avatarInitial}>{initial}</Text>
        </View>
        <View style={styles.commentBody}>
          <View style={styles.commentHead}>
            <Text style={styles.commentAuthor} numberOfLines={1}>
              {name}
            </Text>
            {comment.author?.is_verified ? (
              <Ionicons name="checkmark-circle" size={13} color={palette.moss} />
            ) : null}
            <Text style={styles.commentTime}>{relativeTime(comment.created_at)}</Text>
            {edited ? <Text style={styles.commentTime}>· edited</Text> : null}
          </View>

          {isEditing ? (
            <View style={styles.editBox}>
              <TextInput
                value={editDraft}
                onChangeText={setEditDraft}
                maxLength={COMMENT_BODY_MAX}
                multiline
                style={styles.editInput}
                autoFocus
                placeholderTextColor={palette.stone}
              />
              <View style={styles.editActions}>
                <Pressable
                  onPress={() => {
                    setEditing(null);
                    setEditDraft("");
                  }}
                  style={styles.editCancel}
                >
                  <Text style={styles.editCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void submitEdit()}
                  disabled={busy || editDraft.trim().length === 0}
                  style={[
                    styles.editSave,
                    (busy || editDraft.trim().length === 0) && styles.editSaveDisabled,
                  ]}
                >
                  <Text style={styles.editSaveText}>
                    {busy ? "Saving…" : "Save"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text style={styles.commentText}>{comment.body}</Text>
          )}

          {!isEditing ? (
            <View style={styles.commentActions}>
              <Pressable
                onPress={() => void toggleLike(comment)}
                style={styles.commentAction}
                accessibilityLabel={
                  comment.liked ? "Unlike this comment" : "Like this comment"
                }
              >
                <Ionicons
                  name={comment.liked ? "heart" : "heart-outline"}
                  size={14}
                  color={comment.liked ? palette.crimson : palette.stone}
                />
                <Text
                  style={[
                    styles.commentActionText,
                    comment.liked && { color: palette.crimson },
                  ]}
                >
                  {comment.like_count > 0 ? comment.like_count : "Like"}
                </Text>
              </Pressable>

              {rootId === null ? (
                <Pressable
                  onPress={() => {
                    setReplyTo(comment);
                    inputRef.current?.focus();
                  }}
                  style={styles.commentAction}
                >
                  <Text style={styles.commentActionText}>Reply</Text>
                </Pressable>
              ) : null}

              {mine ? (
                <>
                  <Pressable
                    onPress={() => {
                      setEditing(comment);
                      setEditDraft(comment.body);
                    }}
                    style={styles.commentAction}
                  >
                    <Text style={styles.commentActionText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void remove(comment, rootId)}
                    style={styles.commentAction}
                  >
                    <Text style={[styles.commentActionText, styles.dangerText]}>
                      Delete
                    </Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  onPress={() => setReporting(comment)}
                  style={styles.commentAction}
                >
                  <Text style={styles.commentActionText}>Report</Text>
                </Pressable>
              )}
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  function renderThread({ item }: { item: CommentThread }) {
    return (
      <View style={styles.thread}>
        {renderComment(item, null)}
        {item.replies.length > 0 ? (
          <View style={styles.replyList}>
            {item.replies.map((reply) => renderComment(reply, item.id))}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Comments</Text>
        <Text style={styles.count}>{count}</Text>
        <Pressable
          onPress={() => router.back()}
          style={styles.close}
          accessibilityLabel="Close comments"
        >
          <Ionicons name="close" size={20} color={palette.inkSoft} />
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {status === "loading" ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={palette.inkSoft} />
          </View>
        ) : status === "error" ? (
          <View style={styles.stateBox}>
            <Text style={styles.stateText}>Could not load comments.</Text>
            <Pressable onPress={() => void run()} style={styles.retry}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={threads}
            keyExtractor={(thread) => thread.id}
            renderItem={renderThread}
            contentContainerStyle={
              threads.length === 0 ? styles.emptyList : styles.list
            }
            keyboardDismissMode="on-drag"
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No comments yet — start the conversation.
              </Text>
            }
          />
        )}

        <View style={styles.composer}>
          {replyTo ? (
            <View style={styles.replyBanner}>
              <Ionicons name="link" size={13} color={palette.stone} />
              <Text style={styles.replyBannerText} numberOfLines={1}>
                Replying to{" "}
                {replyTo.author?.full_name ||
                  replyTo.author?.username ||
                  "someone"}
              </Text>
              <Pressable onPress={() => setReplyTo(null)}>
                <Text style={styles.replyCancel}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.composerRow}>
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                if (error) setError(null);
              }}
              maxLength={COMMENT_BODY_MAX}
              multiline
              placeholder={
                replyTo ? "Write a reply…" : "Add to the conversation…"
              }
              placeholderTextColor={palette.stone}
              style={styles.composerInput}
            />
            <Pressable
              onPress={() => void submit()}
              disabled={!canSubmit}
              style={[styles.send, !canSubmit && styles.sendDisabled]}
              accessibilityLabel="Post comment"
            >
              {busy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="arrow-up" size={18} color="#ffffff" />
              )}
            </Pressable>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {draft.length > COMMENT_BODY_MAX - 200 ? (
            <Text style={styles.counter}>
              {draft.length}/{COMMENT_BODY_MAX}
            </Text>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <ReportModal
        visible={reporting !== null}
        targetType="comment"
        targetId={reporting?.id ?? ""}
        label={reporting?.author?.full_name || reporting?.author?.username || "this comment"}
        onClose={() => setReporting(null)}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.card },
    flex: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    title: { fontSize: 17, fontWeight: "700", color: palette.ink },
    count: { fontSize: 13, color: palette.stone, flex: 1 },
    close: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.wall,
    },
    list: { padding: 16, paddingBottom: 24 },
    emptyList: { flexGrow: 1, justifyContent: "center", padding: 32 },
    emptyText: { fontSize: 14, color: palette.stone, textAlign: "center" },
    thread: { marginBottom: 22 },
    comment: { flexDirection: "row", gap: 10 },
    reply: { marginTop: 14 },
    replyList: {
      marginTop: 12,
      marginLeft: 18,
      paddingLeft: 12,
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: palette.line,
      gap: 14,
    },
    avatar: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: palette.wall,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: { fontSize: 12, fontWeight: "700", color: palette.inkSoft },
    commentBody: { flex: 1 },
    commentHead: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 6,
      flexWrap: "wrap",
    },
    commentAuthor: { fontSize: 14, fontWeight: "600", color: palette.ink },
    commentTime: { fontSize: 11, color: palette.stone },
    commentText: {
      fontSize: 14,
      lineHeight: 20,
      color: palette.inkSoft,
      marginTop: 3,
    },
    commentActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      marginTop: 7,
    },
    commentAction: { flexDirection: "row", alignItems: "center", gap: 4 },
    commentActionText: { fontSize: 12, fontWeight: "600", color: palette.stone },
    dangerText: { color: palette.crimson },
    editBox: { marginTop: 5 },
    editInput: {
      minHeight: 64,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 8,
      padding: 8,
      fontSize: 14,
      color: palette.ink,
      backgroundColor: palette.wall,
      textAlignVertical: "top",
    },
    editActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 8,
      marginTop: 8,
    },
    editCancel: { paddingHorizontal: 12, paddingVertical: 8 },
    editCancelText: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    editSave: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: palette.ink,
    },
    editSaveDisabled: { opacity: 0.5 },
    editSaveText: { fontSize: 13, fontWeight: "700", color: "#ffffff" },
    composer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 8,
      backgroundColor: palette.card,
    },
    replyBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingBottom: 8,
    },
    replyBannerText: {
      flex: 1,
      fontSize: 12,
      color: palette.inkSoft,
      fontWeight: "600",
    },
    replyCancel: { fontSize: 12, fontWeight: "600", color: palette.crimson },
    composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    composerInput: {
      flex: 1,
      minHeight: 42,
      maxHeight: 120,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 14,
      color: palette.ink,
      backgroundColor: palette.wall,
    },
    send: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: palette.crimson,
      alignItems: "center",
      justifyContent: "center",
    },
    sendDisabled: { opacity: 0.4 },
    error: { fontSize: 12, color: palette.crimson, marginTop: 6 },
    counter: { fontSize: 11, color: palette.stone, marginTop: 4, alignSelf: "flex-end" },
    stateBox: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      padding: 32,
    },
    stateText: { fontSize: 14, color: palette.stone },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 18,
      paddingVertical: 9,
    },
    retryText: { color: "#ffffff", fontSize: 13, fontWeight: "600" },
  }),
);
