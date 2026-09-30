import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { supabase } from "@app/lib/supabase/client";

/**
 * Push plumbing (spec §48–49): the Android app registers its Expo push
 * token under its own RLS (`push_tokens`, one row per device, upserted on
 * sign-in, deleted at sign-out while the session still authorizes the
 * write) — no push credentials in the bundle; the server-side dispatch
 * endpoint reads tokens with the service role.
 *
 * Tap routing is shared by push responses and the in-app list (spec §49),
 * deliberately stricter than the web list's `targetFor`, which sends
 * comments to `/poster/{comment.id}` and has no target for application
 * decisions:
 * - like/save/expired/expiring_soon → the poster detail
 * - comment/reply → the poster's comment sheet (`data.poster_id`, falling
 *   back to one comment lookup when a row carries only the comment id)
 * - message → the conversation, or the inbox when it has no id
 * - follow → the actor's profile (own profile when no actor id arrived);
 *   poster_approved/rejected/suspended → Poster Mode (`/applications`);
 *   badge_awarded → the profile. Report rows have no standalone screen
 *   (reporting lives on the poster's report sheet), so they don't navigate
 */

export type NotificationData = {
  type?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  actor_id?: string | null;
  /** `data.poster_id` — comment-shaped triggers carry the poster id here. */
  poster_id?: string | null;
};

type NotificationRoute =
  | {
      ok: true;
      pathname:
        | "/poster/[id]"
        | "/poster/[id]/comments"
        | "/messages/[id]"
        | "/profile/[id]";
      params: { id: string };
    }
  | { ok: true; pathname: "/messages" | "/applications" | "/profile" }
  | { ok: false };

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Flatten a push `data` payload: Android extras arrive as strings, and a
 * malformed payload must still produce a routable (possibly empty) shape.
 */
export function notificationDataFromPayload(raw: unknown): NotificationData {
  const source = (
    typeof raw === "object" && raw !== null ? raw : {}
  ) as Record<string, unknown>;
  return {
    type: text(source.type),
    entity_type: text(source.entity_type),
    entity_id: text(source.entity_id),
    actor_id: text(source.actor_id),
    poster_id: text(source.poster_id),
  };
}

function posterRoute(
  data: NotificationData,
  entity: string | null,
  entityId: string | null,
): NotificationRoute {
  const target = text(data.poster_id) ?? (entity === "poster" ? entityId : null);
  return target
    ? { ok: true, pathname: "/poster/[id]", params: { id: target } }
    : { ok: false };
}

/** Comment moderation rows carry only the comment id — one read finds the poster. */
async function commentPosterId(commentId: string): Promise<string | null> {
  const { data: row } = await supabase
    .from("comments")
    .select("poster_id")
    .eq("id", commentId)
    .maybeSingle();
  return text(row?.poster_id);
}

async function commentsRoute(
  data: NotificationData,
  entityId: string,
): Promise<NotificationRoute> {
  const target = text(data.poster_id) ?? (await commentPosterId(entityId));
  return target
    ? { ok: true, pathname: "/poster/[id]/comments", params: { id: target } }
    : { ok: false };
}

export async function resolveNotificationRoute(
  data: NotificationData,
): Promise<NotificationRoute> {
  const entity = text(data.entity_type);
  const entityId = text(data.entity_id);

  switch (data.type) {
    case "like":
    case "save":
    case "expired":
    case "expiring_soon":
      return posterRoute(data, entity, entityId);

    case "comment":
    case "reply":
    case "moderation_hidden":
    case "moderation_restored":
    case "moderation_removed":
      if (entity === "comment" && entityId) return commentsRoute(data, entityId);
      return posterRoute(data, entity, entityId);

    case "message":
      return entity === "conversation" && entityId
        ? { ok: true, pathname: "/messages/[id]", params: { id: entityId } }
        : { ok: true, pathname: "/messages" };

    case "follow": {
      const actor = text(data.actor_id);
      return actor
        ? { ok: true, pathname: "/profile/[id]", params: { id: actor } }
        : { ok: true, pathname: "/profile" };
    }

    case "poster_approved":
    case "poster_rejected":
    case "poster_suspended":
      return { ok: true, pathname: "/applications" };

    case "badge_awarded":
      return { ok: true, pathname: "/profile" };

    default:
      return { ok: false };
  }
}

/**
 * Open a notification's target. Never throws: an unknown or unresolvable
 * notification simply doesn't navigate (the row is still listed).
 */
export async function openNotificationTarget(
  data: NotificationData,
): Promise<boolean> {
  try {
    const target = await resolveNotificationRoute(data);
    if (!target.ok) return false;
    if ("params" in target) router.push({ pathname: target.pathname, params: target.params });
    else router.push(target.pathname);
    return true;
  } catch {
    return false;
  }
}

/**
 * Register this device: request the OS permission, fetch the Expo push
 * token and upsert it into `push_tokens` (unique per user+token, so a
 * re-registration refreshes `updated_at` instead of duplicating). Returns
 * false when the permission is denied, no EAS project id is configured yet,
 * or the write fails — registration is best-effort and must never block
 * the app.
 */
export async function registerPushToken(): Promise<boolean> {
  try {
    const settings = await Notifications.getPermissionsAsync();
    let granted =
      settings.granted ||
      settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!granted) {
      const request = await Notifications.requestPermissionsAsync();
      granted = request.granted;
    }
    if (!granted) return false;

    let expoToken: string | null = null;
    try {
      // Without an EAS project id configured yet this throws — registration
      // is best-effort and must never break the app.
      const token = await Notifications.getExpoPushTokenAsync();
      expoToken = token.data;
    } catch {
      return false;
    }
    if (!expoToken) return false;

    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return false;

    const { error } = await supabase.from("push_tokens").upsert(
      { user_id: userId, token: expoToken, platform: "android" },
      { onConflict: "user_id,token" },
    );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Sign-out: drop this device's token so the dispatcher stops sending here.
 * Called while the session still exists — the RLS delete is scoped to
 * `auth.uid()`, so after signOut the row would be unreachable. Best-effort:
 * a network failure loses the cleanup, not the logout.
 */
export async function removePushToken(): Promise<void> {
  try {
    const token = await Notifications.getExpoPushTokenAsync();
    if (!token.data) return;
    await supabase.from("push_tokens").delete().eq("token", token.data);
  } catch {
    // Nothing to clean up locally.
  }
}
