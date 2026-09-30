import {
  COMMENT_BODY_MAX,
  COMMENT_COLUMNS,
  COMMENT_PAGE_SIZE,
  attachCommentLikes,
  buildThreads,
  type CommentThread,
  type CommentView,
} from "@/lib/comments";
import { supabase } from "@app/lib/supabase/client";
import { fail, isUuid, type ActionResult } from "@app/lib/results";

/**
 * Client twin of `poster/src/lib/actions/comments.ts`.
 *
 * Nesting (max two levels) and the rate limit (30 comments / 10 minutes)
 * are enforced by database triggers, so they are never re-implemented here —
 * every call only translates whatever the database replies into a friendly
 * error code. `editComment` has no web twin (the web has no edit button) but
 * runs the same direct PostgREST PATCH the `comments_update` author policy
 * and `trg_comments_protect` were written to accept.
 */

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function loadThreads(
  posterId: string,
): Promise<
  ActionResult<{ threads: CommentThread[]; viewerId: string | null }>
> {
  if (!isUuid(posterId)) return fail("bad_id");
  const userId = await currentUserId();

  const [roots, replies] = await Promise.all([
    supabase
      .from("comments")
      .select(COMMENT_COLUMNS)
      .eq("poster_id", posterId)
      .is("parent_id", null)
      .order("created_at", { ascending: true })
      .limit(COMMENT_PAGE_SIZE),
    supabase
      .from("comments")
      .select(COMMENT_COLUMNS)
      .eq("poster_id", posterId)
      .not("parent_id", "is", null)
      .order("created_at", { ascending: true })
      .limit(COMMENT_PAGE_SIZE * 3),
  ]);

  if (roots.error) return { ok: true, threads: [], viewerId: userId };

  const threads = buildThreads(
    (roots.data ?? []) as unknown as CommentView[],
    (replies.data ?? []) as unknown as CommentView[],
  );
  await attachCommentLikes(supabase, userId, threads);
  return { ok: true, threads, viewerId: userId };
}

export async function addComment(
  posterId: string,
  body: string,
  parentId: string | null = null,
): Promise<ActionResult<{ comment: CommentView }>> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");
  if (!isUuid(posterId)) return fail("bad_id");
  if (parentId !== null && !isUuid(parentId)) return fail("bad_id");

  const text = typeof body === "string" ? body.trim() : "";
  if (text.length === 0) return fail("empty");
  if (text.length > COMMENT_BODY_MAX) return fail("too_long");

  const { data, error } = await supabase
    .from("comments")
    .insert({
      poster_id: posterId,
      user_id: userId,
      parent_id: parentId,
      body: text,
    })
    .select(COMMENT_COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.message.includes("rate_limited")) return fail("rate_limited");
    return fail("error");
  }
  if (!data) return fail("error");

  const comment = data as unknown as CommentView;
  return { ok: true, comment: { ...comment, liked: false } };
}

/**
 * Edit one's own comment body. The `comments_update` policy allows the
 * author only, and `trg_comments_protect` stamps `edited_at` while freezing
 * counters, parent and ids — a direct PATCH is the whole contract.
 */
export async function editComment(
  commentId: string,
  body: string,
): Promise<ActionResult<{ comment: CommentView }>> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");
  if (!isUuid(commentId)) return fail("bad_id");

  const text = typeof body === "string" ? body.trim() : "";
  if (text.length === 0) return fail("empty");
  if (text.length > COMMENT_BODY_MAX) return fail("too_long");

  const { data, error } = await supabase
    .from("comments")
    .update({ body: text })
    .eq("id", commentId)
    .eq("user_id", userId)
    .select(COMMENT_COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.message.includes("rate_limited")) return fail("rate_limited");
    return fail("error");
  }
  if (!data) return fail("not_found");

  const comment = data as unknown as CommentView;
  return { ok: true, comment: { ...comment, liked: false } };
}

/**
 * Soft delete through the SECURITY DEFINER RPC — a direct PATCH is rejected
 * because the select policy's `deleted_at IS NULL` is enforced against the
 * new row (see poster/src/lib/actions/comments.ts for the full rationale).
 */
export async function deleteComment(commentId: string): Promise<ActionResult> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");
  if (!isUuid(commentId)) return fail("bad_id");

  const { error } = await supabase.rpc("soft_delete_comment", {
    p_comment_id: commentId,
  });

  if (error) return fail("error");
  return { ok: true };
}
