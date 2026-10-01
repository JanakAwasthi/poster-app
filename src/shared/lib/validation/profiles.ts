/**
 * Shared profile validation: the settings form and the onboarding form.
 *
 * Used by the web Server Functions (`actions/settings.ts`,
 * `actions/onboarding.ts`) and by the Android app. Bounds mirror the CHECK
 * constraints on `public.profiles` (migrations/0001_core.sql) — `full_name`
 * is 0–80 and `bio` is at most 300 characters.
 *
 * Pure module: only zod. Safe to import from React Native.
 */
import { z } from "zod";

export const settingsSchema = z.object({
  fullName: z.string().trim().max(80, "That name is too long.").optional(),
  bio: z
    .string()
    .trim()
    .max(300, "Keep your bio under 300 characters.")
    .optional(),
  city: z.string().trim().max(60, "That city name is too long.").optional(),
  municipality: z
    .string()
    .trim()
    .max(60, "That municipality name is too long.")
    .optional(),
  area: z.string().trim().max(60, "That area name is too long.").optional(),
  showPhone: z.boolean(),
  allowMessagesFrom: z.enum(["everyone", "following", "nobody"]),
});

export type SettingsInput = z.input<typeof settingsSchema>;

export const onboardingSchema = z.object({
  fullName: z.string().trim().max(80, "That name is too long.").optional(),
  city: z.string().trim().max(60, "That city name is too long.").optional(),
  area: z.string().trim().max(60, "That area name is too long.").optional(),
  interests: z
    .array(z.uuid("Interest ids must be category ids."))
    .max(12, "Pick at most 12 interests.")
    .optional(),
});

export type OnboardingInput = z.input<typeof onboardingSchema>;
