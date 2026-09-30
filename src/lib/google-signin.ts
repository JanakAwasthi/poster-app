import {
  GoogleOneTapSignIn,
  isCancelledResponse,
  isErrorWithCode,
  isNoSavedCredentialFoundResponse,
  isSuccessResponse,
  statusCodes,
} from "react-native-nitro-google-signin";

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
 * Requires a development build (native module) and
 * `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (an EXPO_PUBLIC_* value is inlined
 * when Metro bundles — restart Metro after editing .env). Without the env
 * var every call returns `missing_config`, which the login/sign-up screens
 * surface as an explicit alert rather than hiding the button silently.
 *
 * Failures carry `detail` — the underlying message (Play Services, Google
 * credential, or Supabase exchange) — so the screens can show what actually
 * went wrong instead of a generic sentence.
 */
export const GOOGLE_WEB_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? ""
).trim();

export const googleSignInAvailable = GOOGLE_WEB_CLIENT_ID.length > 0;

let configured = false;

function ensureConfigured(): void {
  if (configured) return;
  GoogleOneTapSignIn.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  configured = true;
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
    ensureConfigured();
    await GoogleOneTapSignIn.checkPlayServices();

    let response = await GoogleOneTapSignIn.signIn();
    if (isNoSavedCredentialFoundResponse(response)) {
      response = await GoogleOneTapSignIn.createAccount();
    }
    if (isCancelledResponse(response)) return { ok: false, error: "cancelled" };
    if (!isSuccessResponse(response)) {
      return { ok: false, error: "error", detail: describe(response) };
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
