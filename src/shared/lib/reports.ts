/**
 * Report vocabulary shared by the Server Function in `actions/reports.ts`,
 * the dialog component, and the moderation console. Lives outside the
 * `"use server"` module because that may only export async functions.
 */

/** 1000 mirrors the CHECK constraint on `reports.details`. */
export const REPORT_DETAILS_MAX = 1000;

/**
 * Mirrors the `report_reason` enum — keep in sync with
 * `migrations/0004_notifications_moderation.sql`.
 */
export const REPORT_REASONS = [
  "scam",
  "fraud",
  "fake_information",
  "spam",
  "harassment",
  "illegal_activity",
  "misleading",
  "duplicate",
  "inappropriate",
  "wrong_category",
  "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export type ReportTargetType = "poster" | "comment" | "user";

/** "fake_information" -> "Fake information" */
export function reasonLabel(reason: string): string {
  const text = reason.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
