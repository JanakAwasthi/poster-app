/**
 * Human-facing formatting helpers. Pure and synchronous so they can be unit
 * tested with vitest and shared between Server and Client components.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "just now" → "12m" → "3h" → "2d" → "14 Mar" → "14 Mar 2024"
 *
 * `now` is injectable so tests do not depend on the clock.
 */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";

  const delta = now - then;
  if (delta < MINUTE) return "just now";
  if (delta < HOUR) return `${Math.floor(delta / MINUTE)}m`;
  if (delta < DAY) return `${Math.floor(delta / HOUR)}h`;
  if (delta < 7 * DAY) return `${Math.floor(delta / DAY)}d`;

  const date = new Date(then);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  const day = date.getDate();
  const month = date.toLocaleString("en-GB", { month: "short" });
  return sameYear
    ? `${day} ${month}`
    : `${day} ${month} ${date.getFullYear()}`;
}

/**
 * Tooltip timestamp: "14 Mar 2024, 09:32 UTC".
 *
 * Built from getUTC* parts — never toLocaleString — so the Server render and
 * the Client hydration produce byte-identical text regardless of the machine's
 * locale or timezone. Hydration-safe by construction.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

/** 1_234 → "1.2k", 999 → "999". Used for like/comment/save counts. */
export function compactCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  if (value < 1_000) return String(value);
  if (value < 1_000_000) {
    const scaled = value / 1_000;
    return `${scaled >= 100 ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, "")}k`;
  }
  const scaled = value / 1_000_000;
  return `${scaled.toFixed(1).replace(/\.0$/, "")}M`;
}

/** "Kathmandu · Baneshwar" — a one-line place label for cards. */
export function placeLabel(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(" · ");
}

/** First sentence-ish slice for card previews, always ending on a word. */
export function clampText(text: string, max = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max)}…`;
}
