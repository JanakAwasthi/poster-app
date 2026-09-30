/**
 * §91 — push plumbing: payload flattening, tap routing (strictly stricter
 * than the web list, incl. the comment→poster fallback read), and best-effort
 * token registration against the RLS `push_tokens` table.
 */
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import * as client from "@app/lib/supabase/client";
import {
  notificationDataFromPayload,
  openNotificationTarget,
  registerPushToken,
  removePushToken,
  resolveNotificationRoute,
} from "@app/lib/push";
import { controlsOf } from "@app/test-utils/supabase-mock";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-notifications", () => ({
  IosAuthorizationStatus: { PROVISIONAL: 2 },
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);
const pushMock = jest.mocked(router.push);
const getPermissions = jest.mocked(Notifications.getPermissionsAsync);
const requestPermissions = jest.mocked(Notifications.requestPermissionsAsync);
const getToken = jest.mocked(Notifications.getExpoPushTokenAsync);

const USER = "00000000-0000-4000-8000-0000000000aa";
const POSTER = "00000000-0000-4000-8000-0000000000bb";
const COMMENT = "00000000-0000-4000-8000-0000000000cc";

beforeEach(() => {
  mock.reset();
});

describe("notificationDataFromPayload", () => {
  it("flattens a string payload and drops junk", () => {
    expect(
      notificationDataFromPayload({
        type: "like",
        entity_type: "poster",
        entity_id: POSTER,
        actor_id: 42,
        poster_id: "",
        extra: "ignored",
      }),
    ).toEqual({
      type: "like",
      entity_type: "poster",
      entity_id: POSTER,
      actor_id: null,
      poster_id: null,
    });
  });

  it("survives a non-object payload", () => {
    expect(notificationDataFromPayload("boom")).toEqual({
      type: null,
      entity_type: null,
      entity_id: null,
      actor_id: null,
      poster_id: null,
    });
  });
});

describe("resolveNotificationRoute", () => {
  it("routes like/save/expiry to the poster detail", async () => {
    await expect(
      resolveNotificationRoute({
        type: "save",
        entity_type: "poster",
        entity_id: POSTER,
      }),
    ).resolves.toEqual({ ok: true, pathname: "/poster/[id]", params: { id: POSTER } });

    await expect(
      resolveNotificationRoute({ type: "expired", poster_id: POSTER }),
    ).resolves.toEqual({ ok: true, pathname: "/poster/[id]", params: { id: POSTER } });
  });

  it("refuses a like that carries no poster at all", async () => {
    await expect(resolveNotificationRoute({ type: "like" })).resolves.toEqual({
      ok: false,
    });
  });

  it("sends comment-shaped triggers to the poster's comment sheet", async () => {
    await expect(
      resolveNotificationRoute({
        type: "comment",
        entity_type: "comment",
        entity_id: COMMENT,
        poster_id: POSTER,
      }),
    ).resolves.toEqual({
      ok: true,
      pathname: "/poster/[id]/comments",
      params: { id: POSTER },
    });
  });

  it("falls back to one comments lookup when only the comment id arrived", async () => {
    mock.configure({ tables: { comments: { data: { poster_id: POSTER } } } });

    await expect(
      resolveNotificationRoute({
        type: "moderation_removed",
        entity_type: "comment",
        entity_id: COMMENT,
      }),
    ).resolves.toEqual({
      ok: true,
      pathname: "/poster/[id]/comments",
      params: { id: POSTER },
    });
    expect(
      mock.callsTo("comments").filter((call) => call.method === "maybeSingle"),
    ).toHaveLength(1);
  });

  it("gives up when the comment lookup finds nothing", async () => {
    mock.configure({ tables: { comments: { data: null } } });

    await expect(
      resolveNotificationRoute({
        type: "reply",
        entity_type: "comment",
        entity_id: COMMENT,
      }),
    ).resolves.toEqual({ ok: false });
  });

  it("routes messages to the conversation or the inbox", async () => {
    await expect(
      resolveNotificationRoute({
        type: "message",
        entity_type: "conversation",
        entity_id: POSTER,
      }),
    ).resolves.toEqual({ ok: true, pathname: "/messages/[id]", params: { id: POSTER } });

    await expect(resolveNotificationRoute({ type: "message" })).resolves.toEqual({
      ok: true,
      pathname: "/messages",
    });
  });

  it("routes follows to the actor, or the viewer's own profile", async () => {
    await expect(
      resolveNotificationRoute({ type: "follow", actor_id: USER }),
    ).resolves.toEqual({ ok: true, pathname: "/profile/[id]", params: { id: USER } });

    await expect(resolveNotificationRoute({ type: "follow" })).resolves.toEqual({
      ok: true,
      pathname: "/profile",
    });
  });

  it("routes Poster Mode decisions to applications and badges to the profile", async () => {
    for (const type of ["poster_approved", "poster_rejected", "poster_suspended"]) {
      await expect(resolveNotificationRoute({ type })).resolves.toEqual({
        ok: true,
        pathname: "/applications",
      });
    }
    await expect(resolveNotificationRoute({ type: "badge_awarded" })).resolves.toEqual({
      ok: true,
      pathname: "/profile",
    });
  });

  it("refuses unknown or unmappable payloads", async () => {
    await expect(resolveNotificationRoute({ type: "mystery" })).resolves.toEqual({
      ok: false,
    });
    await expect(resolveNotificationRoute({})).resolves.toEqual({ ok: false });
  });
});

describe("openNotificationTarget", () => {
  it("pushes param routes with their params", async () => {
    await expect(
      openNotificationTarget({ type: "like", poster_id: POSTER }),
    ).resolves.toBe(true);
    expect(pushMock).toHaveBeenCalledWith({
      pathname: "/poster/[id]",
      params: { id: POSTER },
    });
  });

  it("pushes plain pathnames as strings", async () => {
    await expect(openNotificationTarget({ type: "badge_awarded" })).resolves.toBe(true);
    expect(pushMock).toHaveBeenCalledWith("/profile");
  });

  it("never throws — unroutable or failing navigation just returns false", async () => {
    await expect(openNotificationTarget({ type: "mystery" })).resolves.toBe(false);
    expect(pushMock).not.toHaveBeenCalled();

    pushMock.mockImplementationOnce(() => {
      throw new Error("navigator not ready");
    });
    await expect(
      openNotificationTarget({ type: "badge_awarded" }),
    ).resolves.toBe(false);
  });
});

describe("registerPushToken", () => {
  function configureToken(options: {
    granted?: boolean;
    provisional?: boolean;
    requestGranted?: boolean;
    token?: string | null;
    session?: boolean;
    upsertError?: { message: string } | null;
  }): void {
    const {
      granted = true,
      provisional = false,
      requestGranted = false,
      token = "ExponentPushToken[unit]",
      session = true,
      upsertError = null,
    } = options;

    getPermissions.mockResolvedValue({
      granted,
      ios: provisional ? { status: Notifications.IosAuthorizationStatus.PROVISIONAL } : { status: 3 },
    } as unknown as Notifications.PermissionResponse);
    requestPermissions.mockResolvedValue({ granted: requestGranted } as Notifications.PermissionResponse);
    if (token === null) {
      getToken.mockRejectedValue(new Error("Expo projectId missing"));
    } else {
      getToken.mockResolvedValue({ data: token } as Notifications.ExpoPushToken);
    }

    mock.configure({
      session: session ? { user: { id: USER }, access_token: "unit-test-token" } : null,
      tables: { push_tokens: { error: upsertError } },
    });
  }

  it("registers the token once permission is granted", async () => {
    configureToken({});

    await expect(registerPushToken()).resolves.toBe(true);
    expect(getPermissions).toHaveBeenCalled();
    expect(requestPermissions).not.toHaveBeenCalled();
    const upsert = mock.callsTo("push_tokens")[0];
    expect(upsert.method).toBe("upsert");
    expect(upsert.args).toEqual([
      { user_id: USER, token: "ExponentPushToken[unit]", platform: "android" },
      { onConflict: "user_id,token" },
    ]);
  });

  it("accepts iOS provisional permission without a second prompt", async () => {
    configureToken({ granted: false, provisional: true });

    await expect(registerPushToken()).resolves.toBe(true);
    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it("prompts when not yet granted, and fails when the prompt is refused", async () => {
    configureToken({ granted: false, requestGranted: false });

    await expect(registerPushToken()).resolves.toBe(false);
    expect(requestPermissions).toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
    expect(mock.callsTo("push_tokens")).toHaveLength(0);
  });

  it("fails closed when no EAS project id is configured", async () => {
    configureToken({ token: null });

    await expect(registerPushToken()).resolves.toBe(false);
    expect(mock.callsTo("push_tokens")).toHaveLength(0);
  });

  it("fails closed when signed out or when the upsert errors", async () => {
    configureToken({ session: false });
    await expect(registerPushToken()).resolves.toBe(false);
    expect(mock.callsTo("push_tokens")).toHaveLength(0);

    configureToken({ upsertError: { message: "rls denied" } });
    await expect(registerPushToken()).resolves.toBe(false);
  });

  it("stays quiet when the permission probe itself throws", async () => {
    configureToken({});
    getPermissions.mockRejectedValue(new Error("notifications unavailable"));

    await expect(registerPushToken()).resolves.toBe(false);
  });
});

describe("removePushToken", () => {
  it("deletes the device's row by token while the session lives", async () => {
    getToken.mockResolvedValue({ data: "ExponentPushToken[unit]" } as Notifications.ExpoPushToken);
    mock.configure({
      session: { user: { id: USER }, access_token: "unit-test-token" },
      tables: { push_tokens: { error: null } },
    });

    await removePushToken();

    const deletion = mock.callsTo("push_tokens").find((call) => call.method === "delete");
    expect(deletion).toBeDefined();
    expect(mock.callsTo("push_tokens").some((call) => call.method === "eq" && call.args[0] === "token")).toBe(true);
  });

  it("swallows every failure — sign-out must not break", async () => {
    getToken.mockRejectedValue(new Error("no project"));
    mock.configure({ session: null });

    await expect(removePushToken()).resolves.toBeUndefined();
    expect(mock.callsTo("push_tokens")).toHaveLength(0);
  });
});
