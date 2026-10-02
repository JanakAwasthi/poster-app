import { SITE_URL } from "@app/lib/env";
import { fail, isUuid, type ActionResult } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";
import { messageBodySchema, reactionEmojiSchema } from "@/lib/validation/messages";
import {
  attachReactions,
  MESSAGE_PAGE_SIZE,
  messageExcerpt,
  type MessageReaction,
  type MessageReactionRow,
  type MessageRowView,
  type MessageView,
} from "@/lib/messages";
import { relativeTime } from "@/lib/format";

/**
 * Chat client — the direct port of `poster/src/lib/actions/messages.ts`.
 * RN cannot POST to Next.js Server Functions, so every action runs against
 * PostgREST under the same RLS through the shared typed client; all the
 * hard rules (blocks, "no DMs from strangers", rate limits, self-chat
 * protection) live in the SECURITY DEFINER RPCs and the insert trigger —
 * we just translate their errors, exactly like the web does.
 *
 * The one exception is `deleteConversation`: the web action deletes through
 * a service-role admin client that must never exist in an APK, so this
 * calls the Bearer endpoint Phase 1e added for exactly that flow
 * (`DELETE /api/mobile/conversations/[id]` — 401/400/404/500).
 *
 * Debt rule: any change to web `actions/messages.ts` must update this file
 * in the same commit.
 */

const MESSAGE_COLUMNS =
  "id, conversation_id, sender_id, body, kind, edited_at, deleted_at, created_at";

type ConversationRow = {
  id: string;
  user_a: string;
  user_b: string;
  subject_poster_id: string | null;
  last_message_at: string | null;
  created_at: string;
};

type ParticipantRow = {
  conversation_id: string;
  unread_count: number;
};

type ProfileBrief = {
  id: string;
  username: string;
  full_name: string | null;
  is_verified: boolean;
};

/** One inbox row as the web's `ConversationListItem` shapes it. */
export type ConversationListItem = {
  id: string;
  otherUserId: string;
  name: string;
  username: string | null;
  initial: string;
  isVerified: boolean;
  subjectTitle: string | null;
  preview: string;
  time: string;
  unread: number;
};

export type ConversationPeer = {
  id: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  isVerified: boolean;
};

export type ThreadPayload = {
  conversationId: string;
  selfId: string;
  peer: ConversationPeer;
  subject: { id: string; title: string } | null;
  messages: MessageView[];
  hasMore: boolean;
};

async function loadReactionRows(
  messageIds: string[],
): Promise<MessageReactionRow[]> {
  if (messageIds.length === 0) return [];
  const { data } = await supabase
    .from("message_reactions")
    .select("message_id, user_id, emoji")
    .in("message_id", messageIds);
  return (data ?? []) as MessageReactionRow[];
}

/**
 * Find (or create) the 1:1 conversation with another member — optionally
 * anchored to the poster being asked about. Error mapping is verbatim from
 * the web `openConversation`.
 */
export async function openConversation(
  otherId: string,
  posterId?: string | null,
): Promise<ActionResult<{ conversationId: string }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(otherId)) return fail("bad_id");
  if (posterId != null && !isUuid(posterId)) return fail("bad_id");

  const { data, error } = await supabase.rpc("get_or_create_conversation", {
    p_other: otherId,
    p_poster_id: posterId ?? null,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("blocked")) return fail("blocked");
    if (message.includes("messages_disabled")) return fail("messages_disabled");
    if (message.includes("cannot_message_self")) return fail("self");
    if (message.includes("user_not_found")) return fail("not_found");
    return fail("error");
  }

  return { ok: true, conversationId: data as string };
}

/** Friendly labels for `openConversation`, verbatim from the web button. */
export function conversationStartLabel(error: string): string {
  if (error === "auth") return "Log in to send messages";
  if (error === "blocked") return "You cannot message this person";
  if (error === "messages_disabled")
    return "This person is not accepting messages";
  if (error === "self") return "That is your own notice";
  if (error === "not_found") return "That account is not available";
  if (error === "bad_id") return "That notice is not available";
  return "Could not start a conversation";
}

/** Send labels, verbatim from the web conversation view. */
export const SEND_MESSAGES: Record<string, string> = {
  rate_limited: "You're sending messages too quickly — wait a moment.",
  forbidden: "You cannot post in this conversation.",
  bad_id: "That conversation is no longer available.",
  messages_disabled: "This member isn't accepting messages.",
  blocked: "You can't message this member.",
  error: "Message could not be sent. Try again.",
};

/**
 * Send one message. The insert trigger enforces the 60/minute rate limit
 * and bumps the recipient's unread counter; the stored row comes back so
 * the client can append it without waiting for a realtime echo.
 */
export async function sendMessage(
  conversationId: string,
  body: string,
): Promise<ActionResult<{ message: MessageView }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(conversationId)) return fail("bad_id");

  const parsed = messageBodySchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "invalid");
  }

  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: userId,
      body: parsed.data,
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (error) {
    const message = error.message ?? "";
    if (message.includes("rate_limited")) return fail("rate_limited");
    if (error.code === "42501") return fail("forbidden");
    if (error.code === "23503") return fail("bad_id");
    return fail("error");
  }

  const message = { ...(data as MessageRowView), reactions: [] };
  return { ok: true, message };
}

/**
 * Delete one of your own messages — a soft delete: `deleted_at` is stamped
 * so both sides see the tombstone while the row stays put. RLS only lets
 * the sender update the row, and the `deleted_at is null` guard turns a
 * double click into `not_found`.
 */
export async function deleteMessage(
  messageId: string,
): Promise<ActionResult<{ message: MessageView }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(messageId)) return fail("bad_id");

  const { data, error } = await supabase
    .from("messages")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", messageId)
    .eq("sender_id", userId)
    .is("deleted_at", null)
    .select(MESSAGE_COLUMNS)
    .single();

  if (error) {
    if (error.code === "42501") return fail("forbidden");
    if (error.code === "PGRST116") return fail("not_found");
    return fail("error");
  }

  const message = { ...(data as MessageRowView), reactions: [] };
  return { ok: true, message };
}

/** Labels for the delete flows, verbatim from the web conversation view. */
export function deleteMessageLabel(error: string): string {
  if (error === "forbidden") return "You can only delete your own messages.";
  return "Could not delete that message.";
}

/**
 * Delete one of the viewer's conversations through the Bearer endpoint
 * (the web's admin-client delete must never ship in an APK). Errors map to
 * the same codes the web conversation-list shows.
 */
export async function deleteConversation(
  conversationId: string,
): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token ?? null;
  if (!token) return fail("auth");
  if (!isUuid(conversationId)) return fail("bad_id");

  try {
    const response = await fetch(
      `${SITE_URL}/api/mobile/conversations/${conversationId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status === 401) return fail("auth");
    if (response.status === 400) return fail("bad_id");
    if (response.status === 404) return fail("not_found");
    if (response.status >= 500) return fail("error");
    if (response.status >= 200 && response.status < 300) return { ok: true };
    return fail("error");
  } catch {
    return fail("error");
  }
}

/** Labels for `deleteConversation`, verbatim from the web list. */
export function deleteConversationLabel(error: string): string {
  if (error === "auth") return "Log in to do that";
  if (error === "not_found") return "That conversation is no longer available";
  return "Could not delete the conversation";
}

/**
 * Zero the viewer's `conversation_participants` row for one thread
 * (`last_read_at = now()`, `unread_count = 0`). PostgREST builders are
 * lazy — the request only fires once awaited — so every mark-read site
 * must go through this helper: a bare `void supabase.rpc(...)` never
 * reaches the network. The RPC resolves with `{ error }`, never rejects,
 * so callers may fire-and-forget the helper itself.
 */
export async function markConversationRead(conversationId: string): Promise<void> {
  await supabase.rpc("mark_conversation_read", { p_conversation: conversationId });
}

/**
 * Tail of a conversation missed while the socket was down. Keyset on
 * `created_at > after` (strict); ascending, append-ready.
 */
export async function loadMessagesSince(
  conversationId: string,
  after: string,
): Promise<ActionResult<{ messages: MessageView[] }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(conversationId)) return fail("bad_id");
  if (Number.isNaN(Date.parse(after))) return fail("bad_cursor");

  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .gt("created_at", after)
    .order("created_at", { ascending: true })
    .limit(MESSAGE_PAGE_SIZE);

  if (error) return fail("error");

  const rows = (data ?? []) as MessageRowView[];
  const reactionRows = await loadReactionRows(rows.map((row) => row.id));
  return { ok: true, messages: attachReactions(rows, reactionRows) };
}

/**
 * Older page of a conversation, ascending rows prepended directly. Keyset
 * on `created_at < before` (strict), no overlap with what the page holds.
 */
export async function loadOlderMessages(
  conversationId: string,
  before: string,
): Promise<ActionResult<{ messages: MessageView[] }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(conversationId)) return fail("bad_id");
  if (Number.isNaN(Date.parse(before))) return fail("bad_cursor");

  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .lt("created_at", before)
    .order("created_at", { ascending: false })
    .limit(MESSAGE_PAGE_SIZE);

  if (error) return fail("error");

  const rows = (data ?? []) as MessageRowView[];
  rows.reverse();
  const reactionRows = await loadReactionRows(rows.map((row) => row.id));
  return { ok: true, messages: attachReactions(rows, reactionRows) };
}

/**
 * Toggle one emoji reaction on one message, then read the whole emoji
 * group back so the client renders the server's count and participants —
 * not just the local guess.
 */
export async function toggleMessageReaction(
  messageId: string,
  emoji: string,
  next: boolean,
): Promise<ActionResult<{ reaction: MessageReaction }>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(messageId)) return fail("bad_id");

  const parsed = reactionEmojiSchema.safeParse(emoji);
  if (!parsed.success) return fail("invalid");

  if (next) {
    const { error } = await supabase.from("message_reactions").insert({
      message_id: messageId,
      user_id: userId,
      emoji: parsed.data,
    });
    // 23505 = a double-click raced its own insert; the read-back settles it.
    if (error && error.code !== "23505") {
      if (error.code === "42501") return fail("forbidden");
      if (error.code === "23503") return fail("bad_id");
      return fail("error");
    }
  } else {
    const { error } = await supabase
      .from("message_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .eq("emoji", parsed.data);
    if (error) {
      if (error.code === "42501") return fail("forbidden");
      return fail("error");
    }
  }

  const { data, error } = await supabase
    .from("message_reactions")
    .select("user_id")
    .eq("message_id", messageId)
    .eq("emoji", parsed.data);
  if (error) return fail("error");

  const userIds = (data ?? []).map((row) => row.user_id);
  return {
    ok: true,
    reaction: { emoji: parsed.data, count: userIds.length, userIds },
  };
}

/**
 * The inbox (spec §42, §109): the same four-part load the web messages page
 * runs — conversation rows, unread counts, peer profiles, latest-message
 * previews (plus subject titles) side-loaded in parallel.
 */
export async function loadConversationRows(): Promise<
  ActionResult<{ rows: ConversationListItem[] }>
> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const { data } = await supabase
    .from("conversations")
    .select("id, user_a, user_b, subject_poster_id, last_message_at, created_at")
    .or(`user_a.eq.${userId},user_b.eq.${userId}`)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(40);

  const conversations = (data ?? []) as ConversationRow[];
  if (conversations.length === 0) return { ok: true, rows: [] };

  const otherIds = conversations.map((row) =>
    row.user_a === userId ? row.user_b : row.user_a,
  );
  const conversationIds = conversations.map((row) => row.id);
  const subjectIds = conversations
    .map((row) => row.subject_poster_id)
    .filter((id): id is string => Boolean(id));

  const [participantsRes, profilesRes, previewsRes, subjectsRes] =
    await Promise.all([
      supabase
        .from("conversation_participants")
        .select("conversation_id, unread_count")
        .eq("user_id", userId)
        .in("conversation_id", conversationIds),
      supabase
        .from("profiles")
        .select("id, username, full_name, is_verified")
        .in("id", otherIds),
      supabase
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: false })
        .limit(400),
      subjectIds.length > 0
        ? supabase.from("posters").select("id, title").in("id", subjectIds)
        : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ]);

  const unread = new Map<string, number>();
  for (const row of (participantsRes.data ?? []) as ParticipantRow[]) {
    unread.set(row.conversation_id, row.unread_count);
  }

  const profiles = new Map<string, ProfileBrief>();
  for (const row of (profilesRes.data ?? []) as ProfileBrief[]) {
    profiles.set(row.id, row);
  }

  const subjects = new Map<string, string>();
  for (const row of (subjectsRes.data ?? []) as { id: string; title: string }[]) {
    subjects.set(row.id, row.title);
  }

  // Newest-first stream — first row per conversation is its latest message.
  const latest = new Map<string, MessageView>();
  for (const row of (previewsRes.data ?? []) as MessageView[]) {
    if (!latest.has(row.conversation_id)) latest.set(row.conversation_id, row);
  }

  const rows: ConversationListItem[] = conversations.map((row) => {
    const otherId = row.user_a === userId ? row.user_b : row.user_a;
    const other = profiles.get(otherId);
    const preview = latest.get(row.id);
    const name = other?.full_name || other?.username || "Unknown member";
    const subjectTitle = row.subject_poster_id
      ? subjects.get(row.subject_poster_id) ?? null
      : null;

    return {
      id: row.id,
      otherUserId: otherId,
      name,
      username: other?.username ?? null,
      initial: name.charAt(0).toUpperCase(),
      isVerified: other?.is_verified ?? false,
      subjectTitle,
      preview: preview ? messageExcerpt(preview) : "No messages yet",
      time: relativeTime(
        row.last_message_at ?? preview?.created_at ?? row.created_at,
      ),
      unread: unread.get(row.id) ?? 0,
    };
  });

  return { ok: true, rows };
}

/**
 * One thread's opening payload: the conversation (RLS nulls non-members —
 * the web lands them on 404), the peer profile, the newest page of messages
 * reversed to ascending with reactions attached, and whether older pages
 * exist. Mark-read is the caller's job (the web page runs the same RPC
 * server-side after loading).
 */
export async function loadThread(
  conversationId: string,
): Promise<ActionResult<ThreadPayload>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");
  if (!isUuid(conversationId)) return fail("bad_id");

  const { data: conversation } = await supabase
    .from("conversations")
    .select("id, user_a, user_b, subject_poster_id")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conversation) return fail("bad_id");
  const row = conversation as {
    id: string;
    user_a: string;
    user_b: string;
    subject_poster_id: string | null;
  };

  const otherId = row.user_a === userId ? row.user_b : row.user_a;

  const [profileRes, messagesRes, subjectRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, username, full_name, avatar_url, is_verified")
      .eq("id", otherId)
      .maybeSingle(),
    supabase
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("conversation_id", row.id)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE),
    row.subject_poster_id
      ? supabase
          .from("posters")
          .select("id, title")
          .eq("id", row.subject_poster_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const fetched = (messagesRes.data ?? []) as MessageRowView[];

  let reactionRows: MessageReactionRow[] = [];
  if (fetched.length > 0) {
    reactionRows = await loadReactionRows(fetched.map((m) => m.id));
  }
  const messages = attachReactions([...fetched].reverse(), reactionRows);

  const profile = profileRes.data as
    | {
        id: string;
        username: string;
        full_name: string | null;
        avatar_url: string | null;
        is_verified: boolean;
      }
    | null;
  const peer: ConversationPeer = {
    id: otherId,
    username: profile?.username ?? "member",
    fullName: profile?.full_name ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    isVerified: profile?.is_verified ?? false,
  };

  const subject = subjectRes.data
    ? {
        id: (subjectRes.data as { id: string }).id,
        title: (subjectRes.data as { title: string }).title,
      }
    : null;

  return {
    ok: true,
    conversationId: row.id,
    selfId: userId,
    peer,
    subject,
    messages,
    hasMore: fetched.length === MESSAGE_PAGE_SIZE,
  };
}
