/**
 * Shared auth form validation (login, signup, password reset).
 *
 * Used by the web auth card (`src/components/auth-card.tsx`) and by the
 * Android app's auth screens, so both enforce the same rules: password ≥ 8
 * characters, full name ≥ 2 characters, and no disposable email domains at
 * signup (the blocklist in `src/lib/disposable-domains.ts` is pure data).
 * Server-side, Supabase enforces its own password policy as well — these
 * schemas exist so the user hears the rule before the network round trip.
 *
 * Pure module: only zod + ../disposable-domains. Safe to import from
 * React Native.
 */
import { z } from "zod";

import { isDisposableEmail } from "../disposable-domains";

export const signInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export const signUpSchema = z.object({
  email: z
    .email("Enter a valid email address.")
    .refine(
      (value) => !isDisposableEmail(value),
      "Temporary email addresses aren't accepted — please use a permanent one.",
    ),
  password: z.string().min(8, "At least 8 characters."),
  fullName: z.string().min(2, "Tell us what to call you."),
});

export const forgotSchema = z.object({
  email: z.email("Enter a valid email address."),
});

export type SignInInput = z.input<typeof signInSchema>;
export type SignUpInput = z.input<typeof signUpSchema>;
export type ForgotInput = z.input<typeof forgotSchema>;
