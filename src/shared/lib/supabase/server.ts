// Mobile shim for the web repo's src/lib/supabase/server.ts (read-only there).
// The web file imports next/headers and @supabase/ssr (server-only); the mobile
// app only needs the ServerSupabase type (used by shared comments.ts).
// scripts/sync-shared.mjs deliberately skips this file - if the web file's
// ServerSupabase type ever changes, update this shim to match.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

export type ServerSupabase = SupabaseClient<Database, "public">;
