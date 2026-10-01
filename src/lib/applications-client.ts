import { applicationSchema, type ApplicationInput } from "@/lib/validation/applications";
import { ApiError, apiFetch } from "@app/lib/api";
import { plainError } from "@app/lib/errors";
import { fail, type ActionResult } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";

/**
 * Poster Mode (spec §50) — application state + submission for the native
 * apply flow. Reads mirror the web `/applications` page
 * (`poster/src/app/(app)/applications/page.tsx`): approved contributor
 * card, latest six applications, and profile defaults for the form.
 * Submission goes through the Bearer endpoint
 * `POST /api/mobile/applications`, the mobile twin of the web
 * `submitApplication` Server Function — same shared schema, same error
 * codes, no second table and no mobile-only rules.
 */
export type ApplicationRow = {
  id: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  review_note: string | null;
  created_at: string;
};

export type ApplicationState = {
  approved: { displayName: string | null } | null;
  applications: ApplicationRow[];
  hasPending: boolean;
  defaults: { fullName: string; city: string; municipality: string };
};

export async function loadApplicationState(): Promise<ActionResult<ApplicationState>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const [contributor, applicationsResult, profile] = await Promise.all([
    supabase
      .from("poster_profiles")
      .select("display_name, joined_at")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("poster_applications")
      .select("id, status, review_note, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("profiles")
      .select("full_name, city, municipality")
      .eq("id", userId)
      .maybeSingle(),
  ]);
  if (applicationsResult.error) return fail("error");

  const applications = (applicationsResult.data ?? []) as ApplicationRow[];
  return {
    ok: true,
    approved: contributor.data
      ? { displayName: contributor.data.display_name ?? null }
      : null,
    applications,
    hasPending: applications.some((row) => row.status === "pending"),
    defaults: {
      fullName: profile.data?.full_name ?? "",
      city: profile.data?.city ?? "",
      municipality: profile.data?.municipality ?? "",
    },
  };
}

/** Validate with the shared schema, then POST — web copy on failure. */
export async function submitApplication(
  input: ApplicationInput,
): Promise<ActionResult<{ applicationId: string }>> {
  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "invalid");
  }

  try {
    const body = await apiFetch<{ applicationId: string }>(
      "/api/mobile/applications",
      { method: "POST", body: JSON.stringify(parsed.data) },
    );
    return { ok: true, applicationId: body.applicationId };
  } catch (cause) {
    if (cause instanceof ApiError) {
      return fail(cause.status === 401 ? "auth" : cause.message);
    }
    return fail("error");
  }
}

/** Verbatim from the web application form's toast map. */
export function applicationErrorLabel(error: string): string {
  const messages: Record<string, string> = {
    pending: "You already have an application in review.",
    rate_limited:
      "You have reached the application limit (3 per day). Try again tomorrow.",
    already_contributor: "You are already approved to post.",
    unauthorized: "Your session expired. Sign in and try again.",
    auth: "Sign in to apply.",
  };
  if (messages[error]) return messages[error];
  // Human sentences (zod issues, sanitised engine errors) pass through;
  // anything still smelling like internals falls back to the generic label.
  if (/\s/.test(error)) {
    return plainError(error, "Could not submit your application. Try again.");
  }
  return "Could not submit your application. Try again.";
}
