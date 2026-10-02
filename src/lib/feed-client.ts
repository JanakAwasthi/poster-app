import {
  FEED_PAGE_SIZE,
  type FeedCategory,
  type FeedCreator,
  type FeedItem,
  type FeedPage,
  type FeedQuery,
} from "@/lib/feed";
import { supabase } from "@app/lib/supabase/client";

/**
 * Client-side feed loader — the mobile twin of
 * `poster/src/lib/actions/feed.ts`.
 *
 * React Native cannot call Next.js Server Functions, so the same queries run
 * here against the same Supabase project through the shared typed client:
 * identical COLUMNS select, identical keyset/offset cursors, identical
 * trending rank and nearby radius, all under the same RLS. Only the
 * transport differs (direct PostgREST instead of a Server Function POST).
 * No mobile-only business rules — when the web's feed logic changes, port
 * the change here in the same commit. The single deliberate exception is
 * the presentation pass in `loadFeedPage({ ..., }, { shuffle, foryouOrder })`:
 * the owner asked for the Home wall to look different on every refresh, so
 * the *display* order of a page can be randomised — the For You wall
 * buckets fresh posts from followed (or your own) creators first, then
 * fresh posts from everyone else, then anything already viewed — while the
 * query, cursor and server order stay byte-identical to web.
 */

const COLUMNS = `
  id, creator_id, category_id, title, description,
  image_path, image_width, image_height, image_paths,
  location_label, city, municipality, area,
  status, expires_at, created_at,
  like_count, comment_count, save_count, view_count,
  creator:profiles!posters_creator_id_fkey(
    id, username, full_name, avatar_url, is_verified
  ),
  category:categories!posters_category_id_fkey(
    id, slug, name, icon, color
  )
`.replace(/\s+/g, " ");

/** Trending looks back this far; newer posts compete on velocity only. */
const TRENDING_WINDOW_MS = 48 * 60 * 60 * 1000;
/** Hard ceiling on candidates ranked in memory per trending request. */
const CANDIDATE_LIMIT = 100;
/** Nearby search radius for the device-fix tab. */
const NEARBY_RADIUS_M = 25_000;

type PageResult = { rows: unknown[]; nextCursor: string | null };
type Cursor = { createdAt: string; id: string };

/**
 * Rows from a custom select string. postgrest-js cannot parse the timestamp
 * columns of a non-literal select, so it types them as GenericStringError —
 * at runtime they are plain ISO strings. This only re-asserts that fact.
 */
type RawRow = { id: string; created_at: string } & Record<string, unknown>;

// Mirrors poster/src/lib/auth.ts UUID_PATTERN (that module pulls in Next.js
// server-only imports, so the pattern is duplicated rather than imported).
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function encodeCursor(row: { created_at: string; id: string }): string {
  return `${row.created_at}|${row.id}`;
}

function decodeCursor(cursor: string | null | undefined): Cursor | null {
  if (!cursor) return null;
  const splitAt = cursor.lastIndexOf("|");
  if (splitAt <= 0) return null;
  const createdAt = cursor.slice(0, splitAt);
  const id = cursor.slice(splitAt + 1);
  return isUuid(id) && createdAt ? { createdAt, id } : null;
}

function decodeOffset(cursor: string | null | undefined): number {
  if (!cursor?.startsWith("off:")) return 0;
  const value = Number.parseInt(cursor.slice(4), 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Trimmed search text, or null when the query is empty. */
function normalizedQ(q: string | undefined): string | null {
  const trimmed = q?.trim();
  return trimmed ? trimmed.slice(0, 80) : null;
}

/**
 * Resolves a category slug to its id. An unknown slug is a failed match, not
 * "no filter" — the wall must not silently widen when a stale link names a
 * category that no longer exists.
 */
async function resolveCategoryId(
  cat: string | undefined,
): Promise<{ matched: boolean; id: string | null }> {
  const slug = cat?.trim();
  if (!slug) return { matched: true, id: null };
  const { data, error } = await supabase
    .from("categories")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return { matched: data !== null, id: data?.id ?? null };
}

/**
 * In-memory text match for rows that arrive from an RPC (they bypass the
 * `search_posters` SQL). Mirrors its columns: title, body, place, tags.
 */
function matchesQuery(row: RawRow, q: string): boolean {
  const needle = q.toLowerCase();
  const parts: string[] = [];
  for (const key of [
    "title",
    "description",
    "city",
    "municipality",
    "area",
    "location_label",
    "custom_category",
  ]) {
    const value = row[key];
    if (typeof value === "string") parts.push(value);
  }
  if (Array.isArray(row.tags)) {
    parts.push(...row.tags.filter((tag): tag is string => typeof tag === "string"));
  }
  return parts.join(" ").toLowerCase().includes(needle);
}

function activePublic() {
  return supabase
    .from("posters")
    .select(COLUMNS)
    .eq("status", "active")
    .eq("visibility", "public");
}

async function selectPage(
  query: FeedQuery,
  userId: string | null,
  pageSize: number,
): Promise<PageResult> {
  const q = normalizedQ(query.q);
  const category = await resolveCategoryId(query.cat);
  if (!category.matched) return { rows: [], nextCursor: null };

  switch (query.tab) {
    case "trending":
      return trendingPage(query, q, category.id, pageSize);
    case "nearby":
      return nearbyPage(query, q, category.id, pageSize);
    case "foryou":
      // The default wall holds every active public post — personalisation
      // lives in the presentation pass (fresh-followed-first bucketing +
      // pool reshuffle), never as a query filter, so the wall can never
      // shrink to the viewer's follows or city.
      return latestPage(query, q, category.id, pageSize);
    case "saved":
      return savedPage(query, userId, pageSize);
    case "liked":
      return likedPage(query, userId, pageSize);
    case "latest":
    default:
      return latestPage(query, q, category.id, pageSize);
  }
}

/**
 * The viewer's own shelf, newest save first. Keyset runs on the
 * `saved_posters.created_at` (when it was saved), not the poster's — the
 * cursor carries the save time so re-saving an item cannot loop the page.
 * Embedded poster rows come back null when RLS hides them; those are dropped.
 */
async function savedPage(
  query: FeedQuery,
  userId: string | null,
  pageSize: number,
): Promise<PageResult> {
  if (!userId) return { rows: [], nextCursor: null };

  const cursor = decodeCursor(query.cursor);
  let builder = supabase
    .from("saved_posters")
    .select(
      `poster_id, saved_at:created_at, poster:posters!saved_posters_poster_id_fkey(${COLUMNS})`.replace(
        /\s+/g,
        " ",
      ),
    )
    .eq("user_id", userId);
  if (cursor) {
    builder = builder.lte("created_at", cursor.createdAt).neq("poster_id", cursor.id);
  }

  const { data, error } = await builder
    .order("created_at", { ascending: false })
    .order("poster_id", { ascending: false })
    .limit(pageSize + 1);
  if (error) throw error;

  type SavedRow = RawRow & { saved_at: string; poster: RawRow | null };
  const rows = ((data ?? []) as unknown as SavedRow[])
    .filter((row) => row.poster !== null)
    .map((row) => ({ ...row.poster, saved_at: row.saved_at }) as SavedRow);

  return paginate(rows, (row) => `${row.saved_at}|${row.id}`, 0, pageSize);
}

/**
 * The notices the viewer has liked, newest like first. Same shape as
 * `savedPage` but sourced from `poster_likes` — the keyset rides the like's
 * `created_at` (when they liked it), not the poster's, and hidden/removed
 * embedded posters drop out when RLS nulls them.
 */
async function likedPage(
  query: FeedQuery,
  userId: string | null,
  pageSize: number,
): Promise<PageResult> {
  if (!userId) return { rows: [], nextCursor: null };

  const cursor = decodeCursor(query.cursor);
  let builder = supabase
    .from("poster_likes")
    .select(
      `poster_id, liked_at:created_at, poster:posters!poster_likes_poster_id_fkey(${COLUMNS})`.replace(
        /\s+/g,
        " ",
      ),
    )
    .eq("user_id", userId);
  if (cursor) {
    builder = builder.lte("created_at", cursor.createdAt).neq("poster_id", cursor.id);
  }

  const { data, error } = await builder
    .order("created_at", { ascending: false })
    .order("poster_id", { ascending: false })
    .limit(pageSize + 1);
  if (error) throw error;

  type LikedRow = RawRow & { liked_at: string; poster: RawRow | null };
  const rows = ((data ?? []) as unknown as LikedRow[])
    .filter((row) => row.poster !== null)
    .map((row) => ({ ...row.poster, liked_at: row.liked_at }) as LikedRow);

  return paginate(rows, (row) => `${row.liked_at}|${row.id}`, 0, pageSize);
}

/** `created_at desc`, cut at the cursor and excluding the cursor row itself. */
async function latestPage(
  query: FeedQuery,
  q: string | null,
  categoryId: string | null,
  pageSize: number,
): Promise<PageResult> {
  // Search goes through the `search_posters` RPC (it matches title, body,
  // place, tags, category and creator names — things an `.ilike` chain
  // cannot reach). Its rows are newest-first but capped at 50, so paging
  // uses the offset cursor, same as trending.
  if (q) {
    const { data, error } = await supabase.rpc("search_posters", {
      p_query: q,
      p_limit: 50,
    });
    if (error) throw error;
    const rows = ((data ?? []) as unknown as RawRow[]).filter(
      (row) => !categoryId || row.category_id === categoryId,
    );
    return paginate(
      rows,
      (_row, index) => `off:${index + 1}`,
      decodeOffset(query.cursor),
      pageSize,
    );
  }

  const cursor = decodeCursor(query.cursor);

  // `lte` + `neq` (rather than a composite `or`) keeps every row that shares
  // the cursor's timestamp, then drops only the row we already handed over.
  // Filters must run before `order`/`limit`: those return a transform
  // builder, which can no longer be filtered.
  let builder = activePublic();
  if (categoryId) builder = builder.eq("category_id", categoryId);
  if (cursor) {
    builder = builder.lte("created_at", cursor.createdAt).neq("id", cursor.id);
  }

  const { data, error } = await builder
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(pageSize + 1);
  if (error) throw error;

  return paginate(
    (data ?? []) as unknown as RawRow[],
    (row) => encodeCursor(row),
    0,
    pageSize,
  );
}

/**
 * Engagement divided by hours since posting, over the last 48h. Ranked in
 * memory from a bounded candidate window: the score is not a column, so it
 * cannot be ordered by PostgREST, and paging stays inside that window.
 */
async function trendingPage(
  query: FeedQuery,
  q: string | null,
  categoryId: string | null,
  pageSize: number,
): Promise<PageResult> {
  const since = new Date(Date.now() - TRENDING_WINDOW_MS).toISOString();

  let candidates: RawRow[];
  if (q) {
    const { data, error } = await supabase.rpc("search_posters", {
      p_query: q,
      p_limit: 50,
    });
    if (error) throw error;
    const sinceMs = Date.parse(since);
    candidates = ((data ?? []) as unknown as RawRow[]).filter(
      (row) =>
        Date.parse(row.created_at) >= sinceMs &&
        (!categoryId || row.category_id === categoryId),
    );
  } else {
    let builder = activePublic();
    if (categoryId) builder = builder.eq("category_id", categoryId);
    const { data, error } = await builder
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(CANDIDATE_LIMIT);
    if (error) throw error;
    candidates = (data ?? []) as unknown as RawRow[];
  }

  const ranked = candidates
    .map((row) => ({ row, score: trendingScore(row) }))
    .sort((a, b) => b.score - a.score)
    .map(({ row }) => row);

  const offset = decodeOffset(query.cursor);
  return paginate(ranked, (_row, index) => `off:${index + 1}`, offset, pageSize);
}

function trendingScore(row: RawRow): number {
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;

  const posted = Date.parse(row.created_at);
  const hours = Number.isNaN(posted)
    ? 1
    : Math.max(1, (Date.now() - posted) / 3_600_000);
  const engagement =
    num(row.like_count) * 3 +
    num(row.comment_count) * 5 +
    num(row.save_count) * 4 +
    num(row.view_count) * 0.1;
  return engagement / hours;
}

/** Distance-ordered rows from the `nearby_posters` RPC (it has no joins). */
async function nearbyPage(
  query: FeedQuery,
  q: string | null,
  categoryId: string | null,
  pageSize: number,
): Promise<PageResult> {
  const { lat, lng } = query;
  if (typeof lat !== "number" || typeof lng !== "number") {
    return { rows: [], nextCursor: null };
  }

  const { data, error } = await supabase.rpc("nearby_posters", {
    p_lat: lat,
    p_lng: lng,
    p_radius_m: NEARBY_RADIUS_M,
    p_limit: CANDIDATE_LIMIT,
  });
  if (error) throw error;

  // The RPC returns full poster rows, so category and text filters apply in
  // memory — distance order is preserved (≤100 rows, one bounded pass).
  const rows = ((data ?? []) as unknown as RawRow[]).filter(
    (row) =>
      (!categoryId || row.category_id === categoryId) &&
      (!q || matchesQuery(row, q)),
  );

  const offset = decodeOffset(query.cursor);
  return paginate(rows, (_row, index) => `off:${index + 1}`, offset, pageSize);
}

/**
 * Splits a candidate list at `offset`, hands back one page of `pageSize`
 * rows (the randomised tabs request several pages at once so their
 * presentation pass has a pool to reshuffle), and returns the cursor for
 * the page after it. `cursorOf` receives the index in the full list so
 * offset cursors keep counting across requests.
 */
function paginate<T extends { id: string; created_at: string }>(
  rows: T[],
  cursorOf: (row: T, index: number) => string,
  offset = 0,
  pageSize = FEED_PAGE_SIZE,
): PageResult {
  const window = offset > 0 ? rows.slice(offset) : rows;
  const page = window.slice(0, pageSize);
  const last = page.at(-1);
  return {
    rows: page,
    nextCursor:
      window.length > pageSize && last
        ? cursorOf(last, offset + page.length - 1)
        : null,
  };
}

/** Joins are eager for `latest`/`foryou`; RPC rows need a manual fetch. */
async function attachMeta(items: FeedItem[]): Promise<void> {
  const creatorIds = [
    ...new Set(items.filter((item) => !item.creator).map((item) => item.creator_id)),
  ];
  const categoryIds = [
    ...new Set(items.filter((item) => !item.category).map((item) => item.category_id)),
  ];

  const creators: FeedCreator[] = [];
  if (creatorIds.length > 0) {
    const { data } = await supabase
      .from("profiles")
      .select("id, username, full_name, avatar_url, is_verified")
      .in("id", creatorIds);
    creators.push(...(data ?? []));
  }

  const categories: FeedCategory[] = [];
  if (categoryIds.length > 0) {
    const { data } = await supabase
      .from("categories")
      .select("id, slug, name, icon, color")
      .in("id", categoryIds);
    categories.push(...(data ?? []));
  }

  const creatorById = new Map<string, FeedCreator>(
    creators.map((row) => [row.id, row]),
  );
  const categoryById = new Map<string, FeedCategory>(
    categories.map((row) => [row.id, row]),
  );

  for (const item of items) {
    if (!item.creator) item.creator = creatorById.get(item.creator_id) ?? null;
    if (!item.category) {
      item.category = categoryById.get(item.category_id) ?? null;
    }
  }
}

/** Marks what this viewer has already liked or saved. */
async function attachViewerState(
  userId: string | null,
  items: FeedItem[],
): Promise<void> {
  if (!userId || items.length === 0) return;
  const ids = items.map((item) => item.id);
  const creatorIds = [...new Set(items.map((item) => item.creator_id))];

  const [likes, saves, follows] = await Promise.all([
    supabase
      .from("poster_likes")
      .select("poster_id")
      .eq("user_id", userId)
      .in("poster_id", ids),
    supabase
      .from("saved_posters")
      .select("poster_id")
      .eq("user_id", userId)
      .in("poster_id", ids),
    supabase
      .from("follows")
      .select("followee_id")
      .eq("follower_id", userId)
      .in("followee_id", creatorIds),
  ]);

  const liked = new Set((likes.data ?? []).map((row) => row.poster_id));
  const saved = new Set((saves.data ?? []).map((row) => row.poster_id));
  const following = new Set(
    (follows.data ?? []).map((row) => row.followee_id),
  );
  for (const item of items) {
    item.liked = liked.has(item.id);
    item.saved = saved.has(item.id);
    item.is_following = following.has(item.creator_id);
  }
}

/**
 * One creator's wall (profile page). Visibility is left entirely to RLS:
 * `posters_select` already narrows to active+public posts for everyone
 * except the owner and staff, so the profile owner sees their own drafts
 * here while visitors see only what the feed would show them. Ported from
 * `poster/src/lib/actions/feed.ts` (`loadCreatorFeedPage`) — same keyset
 * cursor, same COLUMNS, same meta/viewer-state attachment.
 */
export async function loadCreatorFeedPage(
  creatorId: string,
  cursor?: string | null,
): Promise<FeedPage> {
  if (!isUuid(creatorId)) return { items: [], nextCursor: null };
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;

  const after = decodeCursor(cursor);
  let builder = supabase
    .from("posters")
    .select(COLUMNS)
    .eq("creator_id", creatorId);
  if (after) {
    builder = builder.lte("created_at", after.createdAt).neq("id", after.id);
  }

  const { data, error } = await builder
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(FEED_PAGE_SIZE + 1);
  if (error) throw error;

  const { rows, nextCursor } = paginate(
    (data ?? []) as unknown as RawRow[],
    (row) => encodeCursor(row),
  );
  const items = rows.map((row) => ({
    ...(row as FeedItem),
    liked: false,
    saved: false,
    is_following: false,
  }));

  await attachMeta(items);
  await attachViewerState(userId, items);

  return { items, nextCursor };
}

/** Fisher–Yates, in place, so callers keep array identity. */
function shuffleInPlace<T>(rows: T[]): void {
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
}

export async function loadFeedPage(
  query: FeedQuery,
  opts?: { shuffle?: boolean; foryouOrder?: boolean; poolPages?: number },
): Promise<FeedPage> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;

  // One request fetches `poolPages` pages of rows, so the presentation pass
  // reshuffles a deep pool: a single canonical page can only reorder
  // itself, which reads as "refresh did nothing" on a stable ranking.
  const pageSize = FEED_PAGE_SIZE * Math.max(1, opts?.poolPages ?? 1);

  const { rows, nextCursor } = await selectPage(query, userId, pageSize);

  let items = rows.map((row) => ({
    ...(row as FeedItem),
    liked: false,
    saved: false,
    is_following: false,
  }));

  // Presentation-only randomisation: `nextCursor` above was derived from the
  // unshuffled, canonical page, so keyset/offset paging keeps working — only
  // the order the items are shown in changes, and only per load.
  if (opts?.foryouOrder && userId && items.length > 1) {
    items = await presentForYou(items, userId);
  } else if (opts?.shuffle) {
    shuffleInPlace(items);
  }

  await attachMeta(items);
  await attachViewerState(userId, items);

  return { items, nextCursor };
}

/**
 * The For You wall's "Facebook-like" presentation: three shuffled buckets,
 * concatenated in order —
 *
 * 1. fresh (never viewed) posts from creators the viewer follows, or that
 *    the viewer themselves posted;
 * 2. fresh posts from everyone else;
 * 3. posts the viewer already opened (a `poster_views` row — views are
 *    recorded when a poster detail mounts, never on feed scroll, so a post
 *    sinks only after it was actually read).
 *
 * Cursor-independent (the cursor came from the unshuffled canonical page),
 * so it stays display-only. Partitioning runs per fetched pool (each load
 * covers `poolPages` pages), so a viewed row on page 2 can still sort ahead
 * of page 1's viewed rows — accepted, the wall is a presentation surface,
 * not a ranked query. Degradation: a failed follows lookup falls back to a
 * plain shuffle (losing the order rather than the randomness); a failed
 * views lookup is treated as "nothing viewed", so the follows-first order
 * still applies.
 */
async function presentForYou(items: FeedItem[], userId: string): Promise<FeedItem[]> {
  const creatorIds = [...new Set(items.map((item) => item.creator_id))];
  const poolIds = items.map((item) => item.id);

  const followed = new Set<string>();
  try {
    // Scoped to just the creators in this pool — one small query either way.
    const { data, error } = await supabase
      .from("follows")
      .select("followee_id")
      .eq("follower_id", userId)
      .in("followee_id", creatorIds);
    if (error) throw error;
    for (const row of data ?? []) followed.add(row.followee_id);
  } catch {
    const shuffled = [...items];
    shuffleInPlace(shuffled);
    return shuffled;
  }

  const viewed = new Set<string>();
  try {
    // Scoped to this pool too. RLS (`views_select`) already narrows rows to
    // `viewer_id = auth.uid()`; the eq() just documents the intent.
    const { data, error } = await supabase
      .from("poster_views")
      .select("poster_id")
      .eq("viewer_id", userId)
      .in("poster_id", poolIds);
    if (error) throw error;
    for (const row of data ?? []) viewed.add(row.poster_id);
  } catch {
    // Treated as "nothing viewed" — the follows-first order still applies.
  }

  const mineOrFollowed = (item: FeedItem): boolean =>
    item.creator_id === userId || followed.has(item.creator_id);
  const freshFollowed = items.filter((item) => mineOrFollowed(item) && !viewed.has(item.id));
  const freshRest = items.filter((item) => !mineOrFollowed(item) && !viewed.has(item.id));
  const seen = items.filter((item) => viewed.has(item.id));
  shuffleInPlace(freshFollowed);
  shuffleInPlace(freshRest);
  shuffleInPlace(seen);
  return [...freshFollowed, ...freshRest, ...seen];
}
