import { SITE_URL } from "@app/lib/env";

export type ImageBucket = "posters" | "avatars" | "evidence";

/**
 * Storage paths are private; every rendered image goes through the web app's
 * `/api/image`, which checks visibility and streams the bytes. The shared
 * `poster/src/lib/image.ts` builds root-relative URLs for the browser — the
 * app needs an absolute origin, so the same contract is rebuilt here.
 *
 * Feed and avatar reads are public (active+public posters, avatars are open),
 * so no Authorization header is required for the URIs this produces.
 */
export function imageUrl(bucket: ImageBucket, path: string): string {
  return `${SITE_URL}/api/image?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}`;
}

/**
 * `profiles.avatar_url` is either an external URL (Google sign-in) or a
 * private `avatars` storage path — resolve it to something renderable.
 */
export function resolveAvatar(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("http") ? url : imageUrl("avatars", url);
}
