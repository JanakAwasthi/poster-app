/**
 * Test-env defaults (spec §91). The app reads EXPO_PUBLIC_* at import time
 * (`src/lib/env.ts` throws when one is missing), so the three required
 * values are seeded before any test module loads. Real values never go
 * here — nothing in this file talks to a live backend.
 *
 * EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is deliberately left unset so the
 * default state exercises the "Google button hidden" path; the
 * google-signin tests set it per-case with jest.resetModules().
 */
process.env.EXPO_PUBLIC_SUPABASE_URL ??= "https://unit-tests.supabase.co";
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??= "anon-unit-test-key";
process.env.EXPO_PUBLIC_SITE_URL ??= "http://localhost:3000";
