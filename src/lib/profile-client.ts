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
 * the web counts them here).
 */
export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

export type ProfileResult = {
  profile: ProfileRow;
  viewerId: string | null;
  isFollowing: boolean;
  followerCount: number;
  followingCount: number;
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

  const [followers, following] = await Promise.all([
    supabase
      .from("follows")
      .select("followee_id", { count: "exact", head: true })
      .eq("followee_id", profile.id),
    supabase
      .from("follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("follower_id", profile.id),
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
  };
}
