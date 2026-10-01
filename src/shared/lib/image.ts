export type ImageBucket = "posters" | "avatars" | "evidence";

/**
 * Storage paths are private; every rendered image goes through /api/image,
 * which checks visibility and streams the bytes (next/image cannot follow a
 * redirect from its internal fetch).
 */
export function imageUrl(bucket: ImageBucket, path: string): string {
  const params = new URLSearchParams({ bucket, path });
  return `/api/image?${params.toString()}`;
}

/**
 * profiles.avatar_url is either an external URL (Google sign-in) or a
 * private `avatars` storage path — resolve it to something renderable.
 */
export function resolveAvatar(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("http") ? url : imageUrl("avatars", url);
}
