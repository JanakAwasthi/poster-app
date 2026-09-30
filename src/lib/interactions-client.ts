import type { Database } from "@/lib/supabase/database.types";
import { supabase } from "@app/lib/supabase/client";
import { isUuid } from "@app/lib/results";

/**
 * Client twin of `poster/src/lib/actions/interactions.ts`.
 *
 * React Native cannot call Next.js Server Functions, so the same mutations
 * run here against the same Supabase project under the same RLS: optimistic
 * like/save/follow upserts with trigger-owned counters read back fresh, and
 * the analytics RPCs. No mobile-only business rules — port web changes here
 * in the same commit.
 */

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export type ToggleResult =
  | {
      ok: true;
      liked: boolean;
      saved: boolean;
      likeCount: number;
      saveCount: number;
    }
  | { ok: false; error: string };

type ToggleTable = "poster_likes" | "saved_posters";

async function currentViewerState(
  posterId: string,
  userId: string,
): Promise<{ liked: boolean; saved: boolean }> {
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

  return { liked: (likes.count ?? 0) > 0, saved: (saves.count ?? 0) > 0 };
}

async function toggle(
  table: ToggleTable,
  posterId: string,
  next: boolean,
): Promise<ToggleResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "auth" };
  if (!isUuid(posterId)) return { ok: false, error: "bad_id" };

  if (next) {
    const { error } = await supabase.from(table).upsert(
      { user_id: userId, poster_id: posterId },
      { onConflict: "user_id,poster_id", ignoreDuplicates: true },
    );
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from(table)
      .delete()
      .eq("user_id", userId)
      .eq("poster_id", posterId);
    if (error) return { ok: false, error: error.message };
  }

  const [likes, saves, poster] = await Promise.all([
    supabase
      .from("poster_likes")
      .select("poster_id", { count: "exact", head: true })
      .eq("poster_id", posterId),
    supabase
      .from("saved_posters")
      .select("poster_id", { count: "exact", head: true })
      .eq("poster_id", posterId),
    supabase
      .from("posters")
      .select("like_count, save_count")
      .eq("id", posterId)
      .maybeSingle(),
  ]);

  const likeCount = likes.count ?? poster.data?.like_count ?? 0;
  const saveCount = saves.count ?? poster.data?.save_count ?? 0;
  const { liked, saved } = await currentViewerState(posterId, userId);

  return { ok: true, liked, saved, likeCount, saveCount };
}

export function setLike(posterId: string, next: boolean): Promise<ToggleResult> {
  return toggle("poster_likes", posterId, next);
}

export function setSave(posterId: string, next: boolean): Promise<ToggleResult> {
  return toggle("saved_posters", posterId, next);
}

export type CommentLikeResult =
  | { ok: true; liked: boolean; likeCount: number }
  | { ok: false; error: string };

export async function setCommentLike(
  commentId: string,
  next: boolean,
): Promise<CommentLikeResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "auth" };
  if (!isUuid(commentId)) return { ok: false, error: "bad_id" };

  if (next) {
    const { error } = await supabase.from("comment_likes").upsert(
      { user_id: userId, comment_id: commentId },
      { onConflict: "comment_id,user_id", ignoreDuplicates: true },
    );
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("comment_likes")
      .delete()
      .eq("user_id", userId)
      .eq("comment_id", commentId);
    if (error) return { ok: false, error: error.message };
  }

  const [comment, mine] = await Promise.all([
    supabase
      .from("comments")
      .select("like_count")
      .eq("id", commentId)
      .maybeSingle(),
    supabase
      .from("comment_likes")
      .select("comment_id", { count: "exact", head: true })
      .eq("comment_id", commentId)
      .eq("user_id", userId),
  ]);

  return {
    ok: true,
    liked: (mine.count ?? 0) > 0,
    likeCount: comment.data?.like_count ?? 0,
  };
}

export type FollowResult =
  | { ok: true; following: boolean; followerCount: number }
  | { ok: false; error: string };

export async function setFollow(
  followeeId: string,
  next: boolean,
): Promise<FollowResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "auth" };
  if (!isUuid(followeeId)) return { ok: false, error: "bad_id" };
  if (followeeId === userId) return { ok: false, error: "self" };

  if (next) {
    const { error } = await supabase.from("follows").upsert(
      { follower_id: userId, followee_id: followeeId },
      { onConflict: "follower_id,followee_id", ignoreDuplicates: true },
    );
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("follows")
      .delete()
      .eq("follower_id", userId)
      .eq("followee_id", followeeId);
    if (error) return { ok: false, error: error.message };
  }

  const [followers, mine] = await Promise.all([
    supabase
      .from("follows")
      .select("followee_id", { count: "exact", head: true })
      .eq("followee_id", followeeId),
    supabase
      .from("follows")
      .select("followee_id", { count: "exact", head: true })
      .eq("follower_id", userId)
      .eq("followee_id", followeeId),
  ]);

  return {
    ok: true,
    following: (mine.count ?? 0) > 0,
    followerCount: followers.count ?? 0,
  };
}

export type InteractionKind =
  Database["public"]["Enums"]["interaction_kind"];

export async function logInteraction(
  posterId: string,
  kind: InteractionKind,
): Promise<{ ok: boolean }> {
  if (!isUuid(posterId)) return { ok: false };
  const { error } = await supabase.rpc("record_interaction", {
    p_poster: posterId,
    p_kind: kind,
    p_meta: {},
  });
  return { ok: !error };
}

export async function markViewed(posterId: string): Promise<{ ok: boolean }> {
  if (!isUuid(posterId)) return { ok: false };
  const { error } = await supabase.rpc("record_poster_view", {
    p_poster: posterId,
  });
  return { ok: !error };
}
