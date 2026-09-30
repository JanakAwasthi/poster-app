import type { Database } from "@/lib/supabase/database.types";
import {
  createPosterSchema,
  type CreatePosterInput,
} from "@/lib/validation/posters";
import { supabase } from "@app/lib/supabase/client";
import { fail, isUuid, type ActionResult } from "@app/lib/results";

/**
 * Client twin of `poster/src/lib/actions/posters.ts` (create/update/delete).
 *
 * Counter columns and the location-redaction write are trigger-owned; this
 * only supplies content fields. Validation runs the shared zod schema before
 * the write, image paths are deduped and must be namespaced under the
 * caller's id, and the database's `rate_limited` (20/day) is translated to
 * the same error code the web returns.
 */

type PosterUpdate = Database["public"]["Tables"]["posters"]["Update"];

export type { CreatePosterInput };

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function createPoster(
  input: CreatePosterInput,
): Promise<ActionResult<{ posterId: string }>> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");

  const parsed = createPosterSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "invalid");
  }
  const v = parsed.data;
  const imagePaths = [...new Set(v.imagePaths ?? [])];

  if (imagePaths.some((path) => !path.startsWith(`${userId}/`))) {
    return fail("invalid_image");
  }

  const { data, error } = await supabase
    .from("posters")
    .insert({
      creator_id: userId,
      title: v.title,
      description: v.description ?? "",
      category_id: v.categoryId,
      image_path: imagePaths[0] ?? null,
      image_paths: imagePaths,
      image_width: v.imageWidth ?? null,
      image_height: v.imageHeight ?? null,
      lat: v.lat ?? null,
      lng: v.lng ?? null,
      location_label: v.locationLabel || null,
      location_privacy: v.locationPrivacy,
      city: v.city || null,
      municipality: v.municipality || null,
      area: v.area || null,
      contact_phone: v.contactPhone || null,
      contact_whatsapp: v.contactWhatsapp || null,
      contact_url: v.contactUrl || null,
      visibility: v.visibility,
      expires_at: v.expiresInDays
        ? new Date(Date.now() + v.expiresInDays * 86_400_000).toISOString()
        : null,
      status: "active",
      published_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    if (error.message.includes("rate_limited")) return fail("rate_limited");
    if (error.code === "23503") return fail("invalid_category");
    return fail("error");
  }

  return { ok: true, posterId: data.id };
}

export async function updatePoster(
  posterId: string,
  input: CreatePosterInput,
): Promise<ActionResult<{ posterId: string }>> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");

  if (!isUuid(posterId)) return fail("bad_id");

  const parsed = createPosterSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "invalid");
  }
  const v = parsed.data;
  const imagePaths = [...new Set(v.imagePaths ?? [])];

  if (imagePaths.some((path) => !path.startsWith(`${userId}/`))) {
    return fail("invalid_image");
  }

  const patch: PosterUpdate = {
    title: v.title,
    description: v.description ?? "",
    category_id: v.categoryId,
    image_path: imagePaths[0] ?? null,
    image_paths: imagePaths,
    image_width: v.imageWidth ?? null,
    image_height: v.imageHeight ?? null,
    lat: v.lat ?? null,
    lng: v.lng ?? null,
    location_label: v.locationLabel || null,
    location_privacy: v.locationPrivacy,
    city: v.city || null,
    municipality: v.municipality || null,
    area: v.area || null,
    contact_phone: v.contactPhone || null,
    contact_whatsapp: v.contactWhatsapp || null,
    contact_url: v.contactUrl || null,
    visibility: v.visibility,
  };
  if (v.expiresInDays !== undefined) {
    patch.expires_at = new Date(
      Date.now() + v.expiresInDays * 86_400_000,
    ).toISOString();
  }

  const { data, error } = await supabase
    .from("posters")
    .update(patch)
    .eq("id", posterId)
    .eq("creator_id", userId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23503") return fail("invalid_category");
    return fail("error");
  }
  if (!data) return fail("not_found");

  return { ok: true, posterId: data.id };
}

export async function deletePoster(posterId: string): Promise<ActionResult> {
  const userId = await currentUserId();
  if (!userId) return fail("auth");

  if (!isUuid(posterId)) return fail("bad_id");

  const { data, error } = await supabase
    .from("posters")
    .delete()
    .eq("id", posterId)
    .eq("creator_id", userId)
    .select("id")
    .maybeSingle();

  if (error) return fail("error");
  if (!data) return fail("not_found");

  return { ok: true };
}
