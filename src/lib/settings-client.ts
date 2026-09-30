import type { Database } from "@/lib/supabase/database.types";
import { settingsSchema, type SettingsInput } from "@/lib/validation/profiles";
import { fail, type ActionResult } from "@app/lib/results";
import { supabase } from "@app/lib/supabase/client";

/**
 * Settings reads/writes for the native settings screen (spec §65) — the
 * client-side twin of `poster/src/lib/actions/settings.ts`. The web runs
 * those on Server Functions; RLS lets the signed-in client write the same
 * columns directly, so the mutations mirror the server logic exactly
 * (profiles first, preferences upsert second, same validation).
 *
 * Notification preferences: `user_preferences.notification_prefs` is a
 * jsonb map of notification_type → boolean; the `notify()` trigger treats a
 * missing key as "on" and the literal `false` as opt-out
 * (migrations/0005_functions_triggers.sql). Theme is owned by
 * theme-context.tsx (`setPref`), never by `saveSettings`.
 */
export type { SettingsInput };
export type AllowMessagesFrom = "everyone" | "following" | "nobody";

type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];
type PrefsInsert = Database["public"]["Tables"]["user_preferences"]["Insert"];

export type SettingsDefaults = {
  fullName: string;
  bio: string;
  city: string;
  municipality: string;
  area: string;
  showPhone: boolean;
  allowMessagesFrom: AllowMessagesFrom;
  avatarUrl: string | null;
  notificationPrefs: Record<string, boolean>;
};

/** Current account settings, or a failing result when signed out. */
export async function loadSettings(): Promise<ActionResult<SettingsDefaults>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const [{ data: profile, error: profileError }, { data: prefs }] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase
        .from("user_preferences")
        .select("show_phone, allow_messages_from, notification_prefs")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
  if (profileError) return fail("error");

  const notificationPrefs: Record<string, boolean> = {};
  const raw = prefs?.notification_prefs;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "boolean") notificationPrefs[key] = value;
    }
  }

  return {
    ok: true,
    fullName: profile?.full_name ?? "",
    bio: profile?.bio ?? "",
    city: profile?.city ?? "",
    municipality: profile?.municipality ?? "",
    area: profile?.area ?? "",
    showPhone: prefs?.show_phone ?? true,
    allowMessagesFrom: (prefs?.allow_messages_from as AllowMessagesFrom | null) ?? "everyone",
    avatarUrl: profile?.avatar_url ?? null,
    notificationPrefs,
  };
}

/**
 * Profile fields + privacy controls in one save, same as the web form.
 * Text fields treat `""` as "cleared" (null) so nullable columns round-trip.
 */
export async function saveSettings(input: SettingsInput): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "invalid");
  }
  const values = parsed.data;

  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const profileUpdate: ProfileUpdate = {
    full_name: values.fullName || null,
    bio: values.bio || null,
    city: values.city || null,
    municipality: values.municipality || null,
    area: values.area || null,
  };
  const { error: profileError } = await supabase
    .from("profiles")
    .update(profileUpdate)
    .eq("id", userId);
  if (profileError) return fail("error");

  const prefs: PrefsInsert = {
    user_id: userId,
    show_phone: values.showPhone,
    allow_messages_from: values.allowMessagesFrom,
  };
  const { error: prefsError } = await supabase
    .from("user_preferences")
    .upsert(prefs, { onConflict: "user_id" });
  if (prefsError) return fail("error");

  return { ok: true };
}

/** Persist the per-type notification opt-outs (missing/true = on). */
export async function saveNotificationPrefs(
  notificationPrefs: Record<string, boolean>,
): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const { error } = await supabase
    .from("user_preferences")
    .upsert(
      { user_id: userId, notification_prefs: notificationPrefs },
      { onConflict: "user_id" },
    );
  if (error) return fail("error");
  return { ok: true };
}

/**
 * Point profiles.avatar_url at a freshly uploaded `avatars` path — path
 * must sit in the caller's own namespace, exactly like the web action.
 */
export async function setAvatar(path: string): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const trimmed = path.trim();
  if (!trimmed.startsWith(`${userId}/`) || trimmed.includes("..")) {
    return fail("invalid_path");
  }
  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: trimmed })
    .eq("id", userId);
  if (error) return fail("error");
  return { ok: true };
}

export async function removeAvatar(): Promise<ActionResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id ?? null;
  if (!userId) return fail("auth");

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", userId);
  if (error) return fail("error");
  return { ok: true };
}

/** Password change via auth.updateUser — same checks as the web action. */
export async function changePassword(input: {
  password: string;
  confirm: string;
}): Promise<ActionResult> {
  if (input.password !== input.confirm) return fail("Passwords do not match.");
  if (input.password.length < 8) return fail("Use at least 8 characters.");
  if (input.password.length > 72) return fail("That password is too long.");

  const { error } = await supabase.auth.updateUser({ password: input.password });
  if (error) return fail(error.message || "Could not update the password.");
  return { ok: true };
}
