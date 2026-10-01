/**
 * Plain-language errors for the whole app.
 *
 * The engine hands us whatever string it has — Supabase auth sentences,
 * zod issues, React Native's "Network request failed", Android's
 * `java.net.UnknownHostException: Unable to resolve host ...`, iOS's
 * "The Internet connection appears to be offline" — and only some of
 * those are safe to show a person. `plainError` is the single gate every
 * alert and inline error passes through:
 *
 *  1. Transport failures collapse to one offline sentence.
 *  2. Recognised auth failures get the friendly copy users expect.
 *  3. Anything still smelling of internals (stack traces, SQL, URLs,
 *     ALL_CAPS codes, JSON blobs, oversized text) falls back to the
 *     caller's generic label.
 *  4. Clean human sentences (zod issues, mapped copy) pass through
 *     untouched, so good messages stay good.
 *
 * Pass `fallback` as `""` to drop anything unrecognised (used where the
 * caller can only append a detail line to a message it already has).
 */
export function plainError(error: unknown, fallback: string): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const message = raw.trim();
  if (!message) return fallback;
  const lower = message.toLowerCase();

  // 1. Transport / connectivity — Android DNS failures, iOS offline, RN fetch.
  if (
    /network request failed|unable to resolve host|unknownhostexception|getaddrinfo|enotfound|econnrefused|econnreset|etimedout|epipe|socketexception|connection (refused|reset|aborted|timed out)|failed to connect|internet connection|network is unreachable|network error|fetch failed|operation timed out|request timed out|timed? out|timeout/i.test(
      lower,
    )
  ) {
    return "You're offline. Check your internet connection and try again.";
  }

  // 2. Recognised Supabase auth failures.
  if (lower.includes("invalid login credentials")) {
    return "Wrong email or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Confirm your email address first, then try signing in.";
  }
  if (
    lower.includes("already registered") ||
    lower.includes("already been registered") ||
    lower.includes("user_already_exists")
  ) {
    return "That email already has an account — try signing in instead.";
  }
  if (/signups? (are )?disabled|signups not allowed/.test(lower)) {
    return "Sign-ups are currently closed on this server.";
  }
  if (/rate limit|too many requests|rate_limited/.test(lower)) {
    return "Too many attempts — wait a minute and try again.";
  }
  if (
    /invalid refresh token|refresh_token_not_found|invalid jwt|jwt expired|token (has|is) expired/.test(
      lower,
    )
  ) {
    return "Your session expired — sign in again.";
  }
  if (
    /otp_expired|otp has expired|link is invalid or has expired|token has expired or is invalid/.test(
      lower,
    )
  ) {
    return "That code or link has expired — request a new one.";
  }

  // 3. Still smells like internals — never show it.
  if (
    message.length > 140 ||
    message.includes("\n") ||
    message.startsWith("{") ||
    message.startsWith("[") ||
    /^[A-Z0-9_]{6,}$/.test(message) ||
    /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(message) ||
    /exception|error: |\bat [\w.$<>]+\(|https?:\/\/|\/[\w.-]+\.(?:js|ts|tsx|mjs):\d+|:\d{2,5}\b|select .* from |insert into|delete from|postgres|sqlite|syntax error|database error|unexpected error|internal error|column |relation |supabase|aborted/i.test(
      message,
    )
  ) {
    return fallback;
  }

  // 4. A clean human sentence — show it as is.
  return message;
}
