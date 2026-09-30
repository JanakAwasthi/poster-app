/**
 * Result helpers ported from `poster/src/lib/auth.ts`.
 *
 * That module pulls in Next.js server-only imports (`next/navigation`,
 * cookie-bound Supabase), so React Native cannot import it. The shapes below
 * are exact mirrors — keep them in sync with the web module; when the web
 * changes these, change them here in the same commit.
 */

/** Mirrors `ActionResult` in poster/src/lib/auth.ts. */
export type ActionResult<T = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

export function fail(error: string): ActionResult<never> {
  return { ok: false, error };
}

/** Mirrors `UUID_PATTERN` / `isUuid` in poster/src/lib/auth.ts. */
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
