import { fail, type ActionResult } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";

/**
 * Creator Studio (spec §52): aggregated metrics across the signed-in
 * creator's own posters — real counter columns from `posters`, plus a
 * count of `poster_interactions` of kind `map_open` on those posters
 * (RLS `interactions_select` lets a creator read interactions on own
 * posters). No fabricated charts, no second analytics store.
 */
export type StudioStats = {
  active: number;
  expiredArchived: number;
  total: number;
  counters: {
    views: number;
    likes: number;
    saves: number;
    comments: number;
    shares: number;
    calls: number;
    whatsapp: number;
    messages: number;
  };
  mapOpens: number;
};

export type StudioPoster = {
  id: string;
  title: string;
  status: "draft" | "active" | "hidden" | "removed" | "archived" | "expired";
  view_count: number;
  like_count: number;
  save_count: number;
  comment_count: number;
  created_at: string;
};

type CounterRow = Pick<
  StudioPoster,
  "status" | "view_count" | "like_count" | "save_count" | "comment_count"
> & {
  share_count: number;
  call_count: number;
  whatsapp_count: number;
  message_count: number;
};

/** Chunked `.in()` so URL length stays well under PostgREST limits. */
const IN_CHUNK = 100;

async function countMapOpens(posterIds: string[]): Promise<number> {
  let total = 0;
  for (let start = 0; start < posterIds.length; start += IN_CHUNK) {
    const chunk = posterIds.slice(start, start + IN_CHUNK);
    const { count, error } = await supabase
      .from("poster_interactions")
      .select("id", { count: "exact", head: true })
      .eq("kind", "map_open")
      .in("poster_id", chunk);
    if (error) return total;
    total += count ?? 0;
  }
  return total;
}

export async function loadStudioStats(): Promise<ActionResult<StudioStats>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const { data, error } = await supabase
    .from("posters")
    .select(
      "id, status, view_count, like_count, save_count, comment_count, share_count, call_count, whatsapp_count, message_count",
    )
    .eq("creator_id", userId);
  if (error) return fail("error");

  const rows = (data ?? []) as (CounterRow & { id: string })[];
  const counters = {
    views: 0,
    likes: 0,
    saves: 0,
    comments: 0,
    shares: 0,
    calls: 0,
    whatsapp: 0,
    messages: 0,
  };
  let active = 0;
  let expiredArchived = 0;
  for (const row of rows) {
    counters.views += row.view_count;
    counters.likes += row.like_count;
    counters.saves += row.save_count;
    counters.comments += row.comment_count;
    counters.shares += row.share_count;
    counters.calls += row.call_count;
    counters.whatsapp += row.whatsapp_count;
    counters.messages += row.message_count;
    if (row.status === "active") active += 1;
    if (row.status === "expired" || row.status === "archived") expiredArchived += 1;
  }

  const mapOpens = rows.length > 0 ? await countMapOpens(rows.map((row) => row.id)) : 0;

  return { ok: true, active, expiredArchived, total: rows.length, counters, mapOpens };
}

export async function loadStudioPosters(): Promise<
  ActionResult<{ posts: StudioPoster[] }>
> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const { data, error } = await supabase
    .from("posters")
    .select("id, title, status, view_count, like_count, save_count, comment_count, created_at")
    .eq("creator_id", userId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) return fail("error");
  return { ok: true, posts: (data ?? []) as StudioPoster[] };
}
