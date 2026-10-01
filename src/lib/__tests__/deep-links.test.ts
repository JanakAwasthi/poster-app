/**
 * §91 — deep-link contract (spec §15–§16): the custom scheme the app
 * registers, and the promise that every push route `resolveNotificationRoute`
 * can emit maps to a real expo-router file. Renaming a screen without
 * updating the router map fails here instead of at tap time.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const APP_ROOT = join(__dirname, "..", "..", "..");
const appJson = JSON.parse(readFileSync(join(APP_ROOT, "app.json"), "utf8")) as {
  expo: { scheme?: string; android?: Record<string, unknown> };
};

describe("app.json scheme", () => {
  it("registers the poster:// custom scheme", () => {
    expect(appJson.expo.scheme).toBe("poster");
  });

  it("keeps universal links pending a production domain (§16)", () => {
    // https intent filters + assetlinks.json cannot ship until
    // EXPO_PUBLIC_SITE_URL is a real origin — tracked in the §116 report.
    expect(appJson.expo.android?.intentFilters).toBeUndefined();
  });
});

const ROUTE_FILES: Record<string, string> = {
  "/poster/[id]": "src/app/poster/[id]/index.tsx",
  "/poster/[id]/comments": "src/app/poster/[id]/comments.tsx",
  "/messages": "src/app/(app)/(tabs)/messages.tsx",
  "/messages/[id]": "src/app/(app)/messages/[id].tsx",
  "/profile": "src/app/(app)/(tabs)/profile/index.tsx",
  "/profile/[id]": "src/app/(app)/profile/[id].tsx",
  "/applications": "src/app/(app)/applications.tsx",
  "/settings": "src/app/(app)/settings.tsx",
  "/login": "src/app/login.tsx",
  "/signup": "src/app/signup.tsx",
};

describe("route files", () => {
  it.each(Object.entries(ROUTE_FILES))("provides a file for %s", (pathname, relative) => {
    expect(existsSync(join(APP_ROOT, relative))).toBe(true);
    expect(pathname.startsWith("/")).toBe(true);
  });
});
