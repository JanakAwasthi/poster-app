import type { ProfileRow } from "@/lib/db-types";
import type { ServerSupabase } from "@/lib/supabase/server";

/**
 * Comment vocabulary shared by the Server Functions in `actions/comments.ts`,
 * the detail page that renders the first thread, and the client composer.
 * Lives outside the `"use server"` module because that may only export
 * async functions (this file also holds runtime helpers and constants).
 */

export const COMMENT_BODY_MAX = 1000;
/** Root comments rendered per detail page; replies fetched alongside. */
export const COMMENT_PAGE_SIZE = 100;

/** Select string for one comment plus its author — used by actions and page. */
export const COMMENT_COLUMNS = `
  id, poster_id, parent_id, body, like_count, reply_count,
  edited_at, created_at,
  author:profiles!comments_user_id_fkey(
    id, username, full_name, avatar_url, is_verified
  )
`.replace(/\s+/g, " ");

export type CommentAuthor = Pick<
  ProfileRow,
  "id" | "username" | "full_name" | "avatar_url" | "is_verified"
>;

export type CommentView = {
  id: string;
  poster_id: string;
  parent_id: string | null;
  body: string;
  like_count: number;
  reply_count: number;
  edited_at: string | null;
  created_at: string;
  author: CommentAuthor | null;
  /** Enriched for the signed-in viewer only (never a column on the row). */
  liked: boolean;
};

/** A root comment with its one allowed level of replies nested underneath. */
export type CommentThread = CommentView & { replies: CommentView[] };

/**
 * Groups flat rows into root threads. The database caps nesting at two
 * levels (`trg_comment_reparent` flattens deeper replies onto the root), so
 * every reply belongs to some root in this list.
 */
export function buildThreads(
  roots: CommentView[],
  replies: CommentView[],
): CommentThread[] {
  const byRoot = new Map<string, CommentView[]>();
  for (const reply of replies) {
    if (!reply.parent_id) continue;
    const bucket = byRoot.get(reply.parent_id);
    if (bucket) bucket.push(reply);
    else byRoot.set(reply.parent_id, [reply]);
  }
  const withLiked = (row: CommentView): CommentView => ({
    ...row,
    liked: row.liked ?? false,
  });
  return roots.map((root) => ({
    ...withLiked(root),
    replies: (byRoot.get(root.id) ?? []).map(withLiked),
  }));
}

/**
 * Marks which of these comments the viewer has liked. The `comment_likes`
 * select policy returns only the viewer's own rows, so one bounded query
 * annotates every thread; rows nobody liked stay `false`.
 */
export async function attachCommentLikes(
  supabase: ServerSupabase,
  userId: string | null,
  threads: CommentThread[],
): Promise<void> {
  if (!userId || threads.length === 0) return;
  const ids = threads.flatMap((thread) => [
    thread.id,
    ...thread.replies.map((reply) => reply.id),
  ]);

  const { data } = await supabase
    .from("comment_likes")
    .select("comment_id")
    .eq("user_id", userId)
    .in("comment_id", ids);
  const liked = new Set((data ?? []).map((row) => row.comment_id));

  for (const thread of threads) {
    thread.liked = liked.has(thread.id);
    for (const reply of thread.replies) reply.liked = liked.has(reply.id);
  }
}

/** Total comments currently rendered inside a thread list. */
export function countComments(threads: CommentThread[]): number {
  return threads.reduce((total, thread) => total + 1 + thread.replies.length, 0);
}
