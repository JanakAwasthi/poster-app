import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@app/lib/env";

export const supabase = createClient<Database, "public">(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // PKCE (web parity): the email confirmation link carries `?code=`, and
    // the verifier this client stored at signUp lives in AsyncStorage — the
    // /auth screen exchanges it on-device. The email template is link-based
    // ({{ .ConfirmationURL }}), so no OTP code ever exists to type in.
    flowType: "pkce",
  },
});
