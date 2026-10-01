import {
  GoogleOneTapSignIn,
  isCancelledResponse,
  isErrorWithCode,
  isNoSavedCredentialFoundResponse,
  isSuccessResponse,
  statusCodes,
} from "react-native-nitro-google-signin";

import { randomNonce, sha256Hex } from "@app/lib/nonce";
import { supabase } from "@app/lib/supabase/client";

/**
 * Google Sign-In (spec §12): `react-native-nitro-google-signin` (the Expo
 * docs' recommended library — Android Credential Manager) hands us a
 * Google-issued `idToken`, which we exchange through Supabase's
 * `signInWithIdToken` — same auth.users as email/password, no second
 * account system. Supabase verifies the token against the same Web OAuth
 * client id that the native client uses (`aud` claim), so the env var must
 * match the one configured in the Supabase dashboard.
 *
 * The exchange also verifies a nonce: Google stamps the value given to
 * `configure({ nonce })` into the ID token's `nonce` claim verbatim, and
 * GoTrue requires `sha256(what we send) === claim`. Every attempt therefore
 * mints a fresh raw nonce, configures the native client with its SHA-256,
 * and hands the raw value back to Supabase (`@app/lib/nonce`). Omitting it
 * would leave the library's own auto-generated nonce opaque to us, which
 * Supabase would reject.
 *
 * Requires a development build (native module) and
 * `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (an EXPO_PUBLIC_* value is inlined
 * when Metro bundles — restart Metro after editing .env). Without the env
 * var every call returns `missing_config`, which the login/sign-up screens
 * surface as an explicit alert rather than hiding the button silently.
 *
 * Failures carry `detail` — the underlying message (Play Services, Google
 * credential, or Supabase exchange) — so the screens can show what actually
 * went wrong instead of a generic sentence. The native steps follow the
 * library's documented ladder: `signIn()` (silent) → `createAccount()`
 * (account list) → `presentExplicitSignIn()` (Sign in with Google dialog);
 * a device that still has no usable Google account gets a plain-language
 * hint instead of the raw response type.
 */
export const GOOGLE_WEB_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? ""
).trim();

export const googleSignInAvailable = GOOGLE_WEB_CLIENT_ID.length > 0;

/** Final-rung failure: nothing on the device could produce a Google credential. */
const NO_CREDENTIAL_DETAIL =
  "No Google account could sign in on this device. Add a Google account in Settings, update Google Play Services, and make sure this build's SHA-1 and package com.janakawasthi.poster are registered in Google Cloud Console.";

/**
 * Prepare the native client for a single attempt. Re-running this every time
 * is required, not wasteful: the raw nonce is fresh per sign-in, so the
 * digest handed to Google has to be too (`configure` echoes it into the ID
 * token's `nonce` claim).
 */
function configureForAttempt(rawNonce: string): void {
  GoogleOneTapSignIn.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    nonce: sha256Hex(rawNonce),
  });
}

export type GoogleSignInResult =
  | { ok: true }
  | {
      ok: false;
      error: "missing_config" | "cancelled" | "error";
      detail?: string;
    };

/** Best-effort human-readable text for an unknown thrown value. */
function describe(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (isErrorWithCode(value)) {
    return value.message ?? `Google error ${value.code}`;
  }
  if (typeof value === "string" && value) return value;
  try {
    const text = JSON.stringify(value);
    if (text && text !== "{}") return text.slice(0, 300);
  } catch {
    // Circular or exotic value — fall through to the generic line.
  }
  return "No further details.";
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!googleSignInAvailable) return { ok: false, error: "missing_config" };
  try {
    const rawNonce = randomNonce();
    configureForAttempt(rawNonce);
    await GoogleOneTapSignIn.checkPlayServices();

    let response = await GoogleOneTapSignIn.signIn();
    if (isNoSavedCredentialFoundResponse(response)) {
      response = await GoogleOneTapSignIn.createAccount();
    }
    if (isNoSavedCredentialFoundResponse(response)) {
      response = await GoogleOneTapSignIn.presentExplicitSignIn();
    }
    if (isCancelledResponse(response)) return { ok: false, error: "cancelled" };
    if (!isSuccessResponse(response)) {
      return {
        ok: false,
        error: "error",
        detail: isNoSavedCredentialFoundResponse(response)
          ? NO_CREDENTIAL_DETAIL
          : describe(response),
      };
    }

    const { idToken } = response.data;
    if (!idToken) {
      return {
        ok: false,
        error: "error",
        detail: "Google returned no ID token.",
      };
    }

    const { error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
      nonce: rawNonce,
    });
    if (error) {
      return { ok: false, error: "error", detail: error.message };
    }
    return { ok: true };
  } catch (cause) {
    if (isErrorWithCode(cause) && cause.code === statusCodes.SIGN_IN_CANCELLED) {
      return { ok: false, error: "cancelled" };
    }
    return { ok: false, error: "error", detail: describe(cause) };
  }
}
