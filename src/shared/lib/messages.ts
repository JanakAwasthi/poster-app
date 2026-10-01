import type { Database } from "@/lib/supabase/database.types";
import { clampText } from "@/lib/format";

/**
 * Shared messaging shapes and helpers. Lives outside the "use server" action
 * module because server-action files may only export async functions — the
 * client view imports these types freely.
 */

type MessageRow = Database["public"]["Tables"]["messages"]["Row"];

/**
 * One emoji's tally on one message. `userIds` carries every reactor (RLS
 * exposes them only to conversation members) so the viewer can see whether
 * *their* reaction is the one lighting the pill.
 */
export type MessageReaction = {
  emoji: string;
  count: number;
  userIds: string[];
};

/** Raw message columns as they come back from the `messages` table. */
export type MessageRowView = Pick<
  MessageRow,
  "id" | "conversation_id" | "sender_id" | "body" | "kind" | "edited_at" | "deleted_at" | "created_at"
>;

export type MessageView = MessageRowView & {
  /** Side-loaded enrichment — never a column on `messages`. */
  reactions: MessageReaction[];
};

/** Raw rows of `message_reactions` before grouping. */
export type MessageReactionRow = {
  message_id: string;
  user_id: string;
  emoji: string;
};

/** The six quick reactions offered in the composer bubble menu. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

function sortGroups(groups: MessageReaction[]): MessageReaction[] {
  return [...groups].sort((a, b) => a.emoji.localeCompare(b.emoji));
}

/**
 * Group raw reaction rows onto their messages in one pass — the load paths
 * fetch messages first, then `where message_id in (...)`, so the grouping
 * runs client-side over at most a page of rows.
 */
export function attachReactions(
  messages: MessageRowView[],
  rows: MessageReactionRow[],
): MessageView[] {
  const byMessage = new Map<string, { emoji: string; userIds: string[] }[]>();

  for (const row of rows) {
    let groups = byMessage.get(row.message_id);
    if (!groups) {
      groups = [];
      byMessage.set(row.message_id, groups);
    }
    let group = groups.find((g) => g.emoji === row.emoji);
    if (!group) {
      group = { emoji: row.emoji, userIds: [] };
      groups.push(group);
    }
    if (!group.userIds.includes(row.user_id)) group.userIds.push(row.user_id);
  }

  return messages.map((message) => ({
    ...message,
    reactions: sortGroups(
      (byMessage.get(message.id) ?? []).map((g) => ({
        emoji: g.emoji,
        count: g.userIds.length,
        userIds: g.userIds,
      })),
    ),
  }));
}

/**
 * Add or remove one user's reaction on one message, returning the updated
 * list (or the same reference when nothing changed). Shared by the optimistic
 * toggle, its rollback, and the realtime INSERT/DELETE handlers.
 */
export function patchReaction(
  messages: MessageView[],
  messageId: string,
  emoji: string,
  userId: string,
  add: boolean,
): MessageView[] {
  return messages.map((message) => {
    if (message.id !== messageId) return message;
    const groups = [...message.reactions];
    const index = groups.findIndex((g) => g.emoji === emoji);

    if (add) {
      if (index >= 0 && groups[index].userIds.includes(userId)) return message;
      if (index >= 0) {
        const userIds = [...groups[index].userIds, userId];
        groups[index] = { emoji, userIds, count: userIds.length };
      } else {
        groups.push({ emoji, userIds: [userId], count: 1 });
      }
    } else {
      if (index < 0) return message;
      const userIds = groups[index].userIds.filter((u) => u !== userId);
      if (userIds.length === 0) groups.splice(index, 1);
      else groups[index] = { emoji, userIds, count: userIds.length };
    }

    return { ...message, reactions: sortGroups(groups) };
  });
}

/**
 * Replace one emoji's tally with the server's read-back (count 0 drops the
 * pill). Used after the toggle action returns so counts stay trigger-truth.
 */
export function applyReactionGroup(
  messages: MessageView[],
  messageId: string,
  group: MessageReaction,
): MessageView[] {
  return messages.map((message) => {
    if (message.id !== messageId) return message;
    const others = message.reactions.filter((g) => g.emoji !== group.emoji);
    const reactions =
      group.count > 0
        ? sortGroups([...others, { ...group, userIds: [...group.userIds] }])
        : others;
    return { ...message, reactions };
  });
}

/** Rows fetched per page for the conversation timeline. */
export const MESSAGE_PAGE_SIZE = 50;

/** Inbox preview line: never leak a removed message's body. */
export function messageExcerpt(message: MessageView): string {
  if (message.deleted_at) return "Message removed";
  return clampText(message.body.replace(/\s+/g, " ").trim(), 90);
}

export function messageClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
