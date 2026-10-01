#!/usr/bin/env node
/**
 * Sync shared web code into the mobile repo.
 *
 * The mobile app used to import these files straight from the sibling
 * ../poster checkout via tsconfig paths - but EAS Build only uploads THIS
 * git repo, so cloud bundles (preview/production) failed with ENOENT on
 * ../poster. The files now live in src/shared/ and must be refreshed from
 * the web repo whenever web-side shared code changes.
 *
 * Usage:  node scripts/sync-shared.mjs        (from poster-mobile/)
 *
 * src/shared/lib/supabase/server.ts is a MOBILE-ONLY SHIM and is never
 * overwritten - update it by hand if the web ServerSupabase type changes.
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const webSrc = resolve(mobileRoot, "..", "poster", "src");
const sharedRoot = join(mobileRoot, "src", "shared");

const FILES = [
  "lib/feed.ts",
  "lib/format.ts",
  "lib/comments.ts",
  "lib/messages.ts",
  "lib/reports.ts",
  "lib/image.ts",
  "lib/db-types.ts",
  "lib/disposable-domains.ts",
  "lib/validation/auth.ts",
  "lib/validation/posters.ts",
  "lib/validation/profiles.ts",
  "lib/validation/messages.ts",
  "lib/validation/reports.ts",
  "lib/validation/applications.ts",
  "lib/supabase/database.types.ts",
];

if (!existsSync(webSrc)) {
  console.error(`Web checkout not found at ${webSrc} - cannot sync.`);
  process.exit(1);
}

let copied = 0;
for (const rel of FILES) {
  const from = join(webSrc, rel);
  const to = join(sharedRoot, rel);
  if (!existsSync(from)) {
    console.error(`MISSING in web repo: ${rel}`);
    process.exitCode = 1;
    continue;
  }
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  copied += 1;
}
console.log(`Synced ${copied}/${FILES.length} files from ../poster/src into src/shared/.`);
console.log("Note: src/shared/lib/supabase/server.ts (mobile shim) was left untouched.");
console.log("Re-run gates before building: npx tsc --noEmit && npx expo lint && npx jest --silent");
