/**
 * Shared report validation (abuse reports on posters, comments, users).
 *
 * Used by the web Server Function (`actions/reports.ts`) and by the Android
 * app. The vocabulary lives in `src/lib/reports.ts` (pure) and mirrors the
 * `report_reason` enum; `REPORT_DETAILS_MAX` mirrors the CHECK on
 * `reports.details` (≤ 1000). The hard rules — unique reporter+target,
 * self-report, 10/hour — are enforced by the table and its trigger, not here.
 *
 * Pure module: only zod + ../reports. Safe to import from React Native.
 */
import { z } from "zod";

import { REPORT_DETAILS_MAX, REPORT_REASONS } from "../reports";

export const reportSchema = z.object({
  targetType: z.enum(["poster", "comment", "user"]),
  targetId: z.uuid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX),
});

export type ReportInput = z.input<typeof reportSchema>;
