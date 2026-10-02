import type { Database } from "@/lib/supabase/database.types";
import { isUuid } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";

/**
 * Profile lookup for the native profile screens (spec §64) — the mobile
 * twin of the web's `loadProfile` in
 * `poster/src/app/(public)/profile/[id]/page.tsx`.
 *
 * Same resolution rules: uuid first, `@username` (or bare username) after;
 * `profiles` is open-select under RLS so an anon viewer reads the same row;
 * follower/following totals are counted live (no trigger maintains the
 * profiles counters, so the stored columns are always zero — same reason
 * the web counts them here). The post total is counted live too: the
 * stored `post_count` is trigger-maintained but the delete trigger fires
 * unconditionally, so deleting a *draft* (never counted on insert) would
 * over-decrement it — recomputing active posts on every load keeps the
 * stat correct after deletions, drafts included.
 */
export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

export type ProfileResult = {
  profile: ProfileRow;
  viewerId: string | null;
  isFollowing: boolean;
  followerCount: number;
  followingCount: number;
  postCount: number;
};

export async function loadProfile(
  idOrUsername: string,
): Promise<ProfileResult | null> {
  const key = idOrUsername.trim().replace(/^@/, "");
  if (!key) return null;

  const { data: sessionData } = await supabase.auth.getSession();
  const viewerId = sessionData.session?.user.id ?? null;

  let query = supabase.from("profiles").select("*");
  query = isUuid(key) ? query.eq("id", key) : query.eq("username", key);
  const { data, error } = await query.maybeSingle();
  if (error && error.code !== "PGRST116") throw error;
  if (!data) return null;
  const profile = data as ProfileRow;

  const [followers, following, posts] = await Promise.all([
    supabase
      .from("follows")
      .select("followee_id", { count: "exact", head: true })
      .eq("followee_id", profile.id),
    supabase
      .from("follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("follower_id", profile.id),
    // Active posts only — drafts never showed in the stat, and RLS still
    // decides visibility (an unlisted post counts for its owner, as on web).
    supabase
      .from("posters")
      .select("id", { count: "exact", head: true })
      .eq("creator_id", profile.id)
      .eq("status", "active"),
  ]);

  let isFollowing = false;
  if (viewerId && viewerId !== profile.id) {
    const { count } = await supabase
      .from("follows")
      .select("followee_id", { count: "exact", head: true })
      .eq("follower_id", viewerId)
      .eq("followee_id", profile.id);
    isFollowing = (count ?? 0) > 0;
  }

  return {
    profile,
    viewerId,
    isFollowing,
    followerCount: followers.count ?? 0,
    followingCount: following.count ?? 0,
    postCount: posts.count ?? 0,
  };
}

/** One row of a followers/following list — the embedded profile, trimmed. */
export type FollowListRow = {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  is_verified: boolean;
};

/**
 * The followers/following behind the profile stats (spec §64): newest
 * relation first, with the embedded profile row — RLS decides what each
 * viewer may see, and a relation whose profile row is gone embeds as null
 * and drops out. Capped at 200 per list: the stats display `compactCount`
 * anyway, and a member-to-member deep link covers the "find one person"
 * case the web paginates for.
 */
export async function loadFollowList(
  profileId: string,
  direction: "followers" | "following",
  limit = 200,
): Promise<FollowListRow[]> {
  if (!isUuid(profileId)) return [];
  const embed =
    direction === "followers"
      ? "profile:profiles!follows_follower_id_fkey(id, username, full_name, avatar_url, is_verified)"
      : "profile:profiles!follows_followee_id_fkey(id, username, full_name, avatar_url, is_verified)";
  const { data, error } = await supabase
    .from("follows")
    .select(`created_at, ${embed}`)
    .eq(direction === "followers" ? "followee_id" : "follower_id", profileId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;

  return ((data ?? []) as unknown as { profile: FollowListRow | null }[])
    .map((row) => row.profile)
    .filter((row): row is FollowListRow => row !== null);
}
