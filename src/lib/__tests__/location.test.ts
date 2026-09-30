/**
 * §91 — on-demand device fix (spec §32): never located on launch, permission
 * outcomes mapped to the three wall states, and a hard catch around the
 * position call (GPS off / timeout / network all collapse to `unavailable`).
 */
import * as Location from "expo-location";
import { requestDeviceFix } from "@app/lib/location";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

const requestPermission = jest.mocked(Location.requestForegroundPermissionsAsync);
const getPosition = jest.mocked(Location.getCurrentPositionAsync);

beforeEach(() => {
  jest.clearAllMocks();
});

function permission(granted: boolean, canAskAgain: boolean): void {
  requestPermission.mockResolvedValue({
    granted,
    canAskAgain,
    status: granted ? "granted" : "denied",
  } as Location.LocationPermissionResponse);
}

describe("requestDeviceFix", () => {
  it("returns denied without touching the GPS when the prompt is refused", async () => {
    permission(false, true);

    await expect(requestDeviceFix()).resolves.toEqual({ ok: false, reason: "denied" });
    expect(getPosition).not.toHaveBeenCalled();
  });

  it("returns blocked when the permission can no longer be asked for", async () => {
    permission(false, false);

    await expect(requestDeviceFix()).resolves.toEqual({ ok: false, reason: "blocked" });
    await expect(requestDeviceFix()).resolves.toEqual({ ok: false, reason: "blocked" });
    expect(getPosition).not.toHaveBeenCalled();
  });

  it("returns the fix at balanced accuracy once granted", async () => {
    permission(true, true);
    getPosition.mockResolvedValue({
      coords: { latitude: 12.9716, longitude: 77.5946 },
    } as Location.LocationObject);

    await expect(requestDeviceFix()).resolves.toEqual({
      ok: true,
      lat: 12.9716,
      lng: 77.5946,
    });
    expect(getPosition).toHaveBeenCalledWith({ accuracy: Location.Accuracy.Balanced });
  });

  it("collapses GPS-off, timeout and network failure to unavailable", async () => {
    permission(true, true);
    getPosition.mockRejectedValue(new Error("location unavailable"));

    await expect(requestDeviceFix()).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("treats malformed coordinates as unavailable", async () => {
    permission(true, true);
    getPosition.mockResolvedValue({ coords: {} } as Location.LocationObject);

    await expect(requestDeviceFix()).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
