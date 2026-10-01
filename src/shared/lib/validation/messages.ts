/**
 * Shared direct-message validation.
 *
 * Used by the web Server Functions (`actions/messages.ts`) and by the
 * Android chat screen. Bounds mirror the CHECK constraints on
 * `public.messages.body` (1–2000) and `public.message_reactions.emoji`
 * (1–8) — migrations/0003_social.sql and 0010_message_reactions.sql.
 *
 * Pure module: only zod. Safe to import from React Native.
 */
import { z } from "zod";

export const messageBodySchema = z
  .string()
  .trim()
  .min(1, "Write something first.")
  .max(2000, "Messages are capped at 2000 characters.");

export const reactionEmojiSchema = z.string().trim().min(1).max(8);
