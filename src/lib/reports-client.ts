import type { ReportReason, ReportTargetType } from "@/lib/reports";
import { reportSchema } from "@/lib/validation/reports";
import { supabase } from "@app/lib/supabase/client";
import { fail, type ActionResult } from "@app/lib/results";

/**
 * Client twin of `poster/src/lib/actions/reports.ts`: one insert, guard
 * rails split between here and the database. The hard rules (unique
 * reporter+target, self-report check, 10 reports/hour) are enforced by the
 * table and `trg_reports_before_insert`; the friendly pre-checks and error
 * translation mirror the web action exactly.
 */

export async function submitReport(input: {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details?: string;
}): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) return fail("auth");

  const parsed = reportSchema.safeParse({
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason,
    details: input.details ?? "",
  });
  if (!parsed.success) return fail("bad_input");

  const { targetType, targetId, reason, details } = parsed.data;

  if (targetType === "user" && targetId === userId) return fail("self");

  if (targetType === "poster") {
    const { data } = await supabase
      .from("posters")
      .select("id, creator_id")
      .eq("id", targetId)
      .maybeSingle();
    if (!data) return fail("not_found");
    if (data.creator_id === userId) return fail("self");
  } else if (targetType === "comment") {
    const { data } = await supabase
      .from("comments")
      .select("id, user_id")
      .eq("id", targetId)
      .maybeSingle();
    if (!data) return fail("not_found");
    if (data.user_id === userId) return fail("self");
  } else {
    const { data } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", targetId)
      .maybeSingle();
    if (!data) return fail("not_found");
  }

  const { error } = await supabase.from("reports").insert({
    reporter_id: userId,
    target_type: targetType,
    target_id: targetId,
    reason,
    details: details.length > 0 ? details : null,
  });

  if (error) {
    if (error.code === "23505") return fail("already_reported");
    if (error.message.includes("rate_limited")) return fail("rate_limited");
    if (error.message.includes("report_not_self")) return fail("self");
    return fail("error");
  }

  return { ok: true };
}
