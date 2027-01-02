import type { CategoryRow, ProfileRow } from "@/lib/db-types";

/**
 * Feed vocabulary shared by the Server Function in `actions/feed.ts`, the
 * pages that render a feed, and the client components that page through it.
 * Types and constants live here (not in the `"use server"` file) because a
 * server-action module may only export async functions.
 */

export const FEED_TABS = ["foryou", "latest", "trending", "nearby"] as const;
/**
 * `saved` and `liked` are FeedTabs too, but they never appear in the wall's
 * tab bars — each owns its own route (/saved, tabs "Saved | Liked") and is
 * validated here so URL-driven callers accept them.
 */
export type FeedTab = (typeof FEED_TABS)[number] | "saved" | "liked";

export function isFeedTab(value: unknown): value is FeedTab {
  return (
    typeof value === "string" &&
    ((FEED_TABS as readonly string[]).includes(value) ||
      value === "saved" ||
      value === "liked")
  );
}

export const FEED_PAGE_SIZE = 12;

/** What each tab needs from the caller. `nearby` needs a fix; the rest do not. */
export type FeedQuery = {
  tab: FeedTab;
  /** Opaque cursor from the previous page. */
  cursor?: string | null;
  /** Device fix, required only for `nearby`. */
  lat?: number;
  lng?: number;
  /**
   * Explore search text. Honoured by `latest`, `trending` and `nearby`
   * (the explore tabs); other tabs ignore it.
   */
  q?: string;
  /** Explore category slug filter, same tab coverage as `q`. */
  cat?: string;
};

export type FeedCreator = Pick<
  ProfileRow,
  "id" | "username" | "full_name" | "avatar_url" | "is_verified"
>;

export type FeedCategory = Pick<CategoryRow, "id" | "slug" | "name" | "icon" | "color">;

export type FeedItem = {
  id: string;
  creator_id: string;
  category_id: string;
  title: string;
  description: string;
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  image_paths: string[];
  location_label: string | null;
  city: string | null;
  municipality: string | null;
  area: string | null;
  status: string;
  expires_at: string | null;
  created_at: string;
  like_count: number;
  comment_count: number;
  save_count: number;
  view_count: number;
  creator: FeedCreator | null;
  category: FeedCategory | null;
  /** Enriched for the signed-in viewer only. */
  liked: boolean;
  saved: boolean;
  /** Whether the viewer follows this notice's creator. */
  is_following: boolean;
};

export type FeedPage = {
  items: FeedItem[];
  nextCursor: string | null;
  /** For-you shuffle seed for this load (also carried in the cursor), so
   *  clients can key scroll-restores to one refresh's ordering. */
  seed?: string | null;
};

/**
 * Builds a tab/filter link inside a feed route, carrying the active search
 * text and category so switching tabs never silently drops the current
 * search. Shared by the tab switchboard and the explore filter rail.
 */
export function feedHref(
  basePath: string,
  tab: FeedTab,
  keep: { q?: string | undefined; cat?: string | undefined } = {},
): string {
  const params = new URLSearchParams();
  if (tab !== "latest") params.set("tab", tab);
  if (keep.q) params.set("q", keep.q);
  if (keep.cat) params.set("cat", keep.cat);
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
