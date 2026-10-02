import type { User } from "@supabase/supabase-js";

import { fail, type ActionResult } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";

/**
 * Recoverable account deletion (spec §65, TikTok/Facebook style): the
 * Security section schedules it behind re-verification, and the root guard
 * blocks the app until the grace ends or the user restores it.
 *
 * The marker lives in `auth.user_metadata` — server-persisted, so it
 * survives sign-out and reaches every device, and `updateUser` shallow-merges
 * it so nothing else in the metadata is touched. The mobile app itself can
 * only hard-block (there is no self-service purge RPC; the only deleter is
 * the staff web console), so this flag doubles as the queue signal a backend
 * job would consume to actually purge after the grace period.
 */

/** Days between "delete scheduled" and the irreversible purge. */
export const DELETION_GRACE_DAYS = 30;

const REQUEST_KEY = "account_deletion_requested_at";

const DAY_MS = 86_400_000;

/** When the request was made (ISO), or null when nothing is scheduled. */
export function deletionRequestedAt(user: User | null): string | null {
  const raw = user?.user_metadata?.[REQUEST_KEY];
  if (typeof raw !== "string" || !raw) return null;
  return Number.isNaN(Date.parse(raw)) ? null : raw;
}

/**
 * When the account becomes permanently deletable (request + grace), or null
 * when nothing is scheduled. The gate derives both states from this one
 * date: future → restorable, past → expired.
 */
export function deletionScheduledFor(user: User | null): string | null {
  const requestedAt = deletionRequestedAt(user);
  if (!requestedAt) return null;
  return new Date(Date.parse(requestedAt) + DELETION_GRACE_DAYS * DAY_MS).toISOString();
}

/**
 * Flag the account for deletion. Returns `auth` when the session is gone
 * (the caller just shows the error — the app is already blocked by the root
 * guard in every other path).
 */
export async function scheduleAccountDeletion(): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return fail("auth");

  const { error } = await supabase.auth.updateUser({
    data: { [REQUEST_KEY]: new Date().toISOString() },
  });
  if (error) return fail(error.message || "Could not schedule the deletion.");
  return { ok: true };
}

/** Cancel a pending deletion — clears the marker; `USER_UPDATED` re-renders the gate away. */
export async function restoreAccountDeletion(): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return fail("auth");

  const { error } = await supabase.auth.updateUser({
    data: { [REQUEST_KEY]: null },
  });
  if (error) return fail(error.message || "Could not restore the account.");
  return { ok: true };
}
