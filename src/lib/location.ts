import * as Location from "expo-location";

export type DeviceFix =
  | { ok: true; lat: number; lng: number }
  | { ok: false; reason: "denied" | "blocked" | "unavailable" };

/**
 * One device fix, requested on demand (spec §32) — never on app launch.
 * The caller chooses to locate; the permission dialog and the Android
 * "enable improved accuracy" dialog (GPS disabled) are both surfaced by
 * the system. A fix is good for one mount — callers keep it in a ref so
 * pull-to-refresh and filter changes reuse it without re-prompting.
 *
 * Denied (canAskAgain) can be retried; blocked (permanently denied) needs
 * the OS settings screen; GPS disabled, timeout and network failure all
 * collapse to `unavailable` (the same single state the web wall shows).
 */
export async function requestDeviceFix(): Promise<DeviceFix> {
  const { granted, canAskAgain } =
    await Location.requestForegroundPermissionsAsync();
  if (!granted) {
    return { ok: false, reason: canAskAgain ? "denied" : "blocked" };
  }
  try {
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const { latitude, longitude } = position.coords;
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, lat: latitude, lng: longitude };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
