/**
 * Shared poster-application validation (contributor / Poster Mode).
 *
 * Used by the web Server Function (`actions/applications.ts`) and by the
 * Android app's apply flow. Bounds mirror the CHECK constraints on
 * `public.poster_applications` (migrations/0001_core.sql): `full_name` 2–80,
 * `phone` 7–20, `reason` 20–1500, `organization`/`occupation` ≤ 120,
 * `public_info` ≤ 600. `reason` and the optional fields stay deliberately
 * stricter than the DB (1000 / 100 / 500) — stricter is safe, looser is not.
 *
 * Pure module: only zod. Safe to import from React Native.
 */
import { z } from "zod";

export const applicationSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Tell us your name.")
    .max(80, "Names are capped at 80 characters."),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a valid phone number.")
    .max(20, "That phone number is too long."),
  city: z.string().trim().min(1, "Which city are you posting from?").max(60),
  municipality: z
    .string()
    .trim()
    .min(1, "Which municipality are you in?")
    .max(60),
  organization: z.string().trim().max(100).optional(),
  occupation: z.string().trim().max(100).optional(),
  reason: z
    .string()
    .trim()
    .min(20, "Tell us a little more — at least 20 characters.")
    .max(1000, "Keep it under 1000 characters."),
  publicInfo: z.string().trim().max(500).optional(),
});

export type ApplicationInput = z.input<typeof applicationSchema>;
