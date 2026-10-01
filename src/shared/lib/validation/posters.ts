/**
 * Shared create/update poster validation.
 *
 * Used by the web Server Function (`src/lib/actions/posters.ts`) and by the
 * Android app, which inserts its posters through PostgREST directly. Bounds
 * mirror the CHECK constraints on `public.posters`
 * (migrations/0002_posters.sql) — the database is the source of truth, so
 * when a migration widens a bound this file must follow (a few product
 * limits here are deliberately *stricter* than the DB, never looser: a
 * looser limit passes validation and then fails at the database with an
 * opaque error).
 *
 * Pure module: only zod. Safe to import from React Native.
 */
import { z } from "zod";

export const createPosterSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5, "Give your notice a title of at least 5 characters.")
    .max(120, "Titles are capped at 120 characters."),
  description: z
    .string()
    .trim()
    .max(4000, "Keep the description under 4000 characters.")
    .optional(),
  categoryId: z.uuid("Pick a category."),
  imagePaths: z
    .array(z.string().trim().max(300))
    .max(8, "A notice can carry up to 8 photos.")
    .optional(),
  imageWidth: z.number().int().min(1).max(20000).optional(),
  imageHeight: z.number().int().min(1).max(20000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  locationLabel: z.string().trim().max(200).optional(),
  locationPrivacy: z.enum(["exact", "approximate", "area"]),
  city: z.string().trim().max(60).optional(),
  municipality: z.string().trim().max(60).optional(),
  area: z.string().trim().max(60).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  contactWhatsapp: z.string().trim().max(30).optional(),
  contactUrl: z.string().trim().max(300).optional(),
  visibility: z.enum(["public", "unlisted"]),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export type CreatePosterInput = z.input<typeof createPosterSchema>;
