/**
 * §65 — recoverable account deletion: the metadata marker drives the whole
 * state machine (none → restorable → expired), so the pure readers get the
 * edge cases and the writers are checked for session gating + payload.
 */
import type { User } from "@supabase/supabase-js";

import * as client from "@app/lib/supabase/client";
import {
  DELETION_GRACE_DAYS,
  deletionRequestedAt,
  deletionScheduledFor,
  restoreAccountDeletion,
  scheduleAccountDeletion,
} from "@app/lib/account-client";
import { controlsOf } from "@app/test-utils/supabase-mock";

jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);

const USER_ID = "00000000-0000-4000-8000-0000000000aa";
const KEY = "account_deletion_requested_at";

function userWith(metadata: Record<string, unknown>): User {
  return { id: USER_ID, user_metadata: metadata } as User;
}

beforeEach(() => {
  mock.reset();
});

describe("deletionRequestedAt", () => {
  it("is null without a user, without the key, or with a non-string", () => {
    expect(deletionRequestedAt(null)).toBeNull();
    expect(deletionRequestedAt(userWith({}))).toBeNull();
    expect(deletionRequestedAt(userWith({ [KEY]: 42 }))).toBeNull();
    expect(deletionRequestedAt(userWith({ [KEY]: null }))).toBeNull();
    expect(deletionRequestedAt(userWith({ [KEY]: "" }))).toBeNull();
  });

  it("rejects a string that does not parse as a date", () => {
    expect(deletionRequestedAt(userWith({ [KEY]: "not-a-date" }))).toBeNull();
  });

  it("returns the stored ISO string when valid", () => {
    expect(deletionRequestedAt(userWith({ [KEY]: "2026-10-01T09:00:00.000Z" }))).toBe(
      "2026-10-01T09:00:00.000Z",
    );
  });
});

describe("deletionScheduledFor", () => {
  it("is null when nothing was requested", () => {
    expect(deletionScheduledFor(null)).toBeNull();
    expect(deletionScheduledFor(userWith({}))).toBeNull();
  });

  it("adds the 30-day grace to the request time", () => {
    const scheduled = deletionScheduledFor(
      userWith({ [KEY]: "2026-10-01T09:00:00.000Z" }),
    );
    expect(scheduled).toBe("2026-10-31T09:00:00.000Z");
    expect(DELETION_GRACE_DAYS).toBe(30);
  });
});

describe("scheduleAccountDeletion", () => {
  it("refuses without a live session", async () => {
    mock.configure({ session: null });

    await expect(scheduleAccountDeletion()).resolves.toEqual({
      ok: false,
      error: "auth",
    });
    expect(mock.callsTo("updateUser")).toHaveLength(0);
  });

  it("writes the marker as the current time", async () => {
    mock.configure({ session: { user: { id: USER_ID }, access_token: "t" } });
    const before = Date.now();

    await expect(scheduleAccountDeletion()).resolves.toEqual({ ok: true });

    const [call] = mock.callsTo("updateUser");
    expect(call.source).toBe("auth");
    const data = (call.args[0] as { data: Record<string, string> }).data;
    expect(Object.keys(data)).toEqual([KEY]);
    const written = Date.parse(data[KEY]);
    expect(written).toBeGreaterThanOrEqual(before);
    expect(written).toBeLessThanOrEqual(Date.now());
  });

  it("surfaces the server error message", async () => {
    mock.configure({
      session: { user: { id: USER_ID }, access_token: "t" },
      updateUser: () => Promise.resolve({ error: { message: "rls denied" } }),
    });

    await expect(scheduleAccountDeletion()).resolves.toEqual({
      ok: false,
      error: "rls denied",
    });
  });
});

describe("restoreAccountDeletion", () => {
  it("refuses without a live session", async () => {
    mock.configure({ session: null });

    await expect(restoreAccountDeletion()).resolves.toEqual({
      ok: false,
      error: "auth",
    });
    expect(mock.callsTo("updateUser")).toHaveLength(0);
  });

  it("clears the marker with an explicit null", async () => {
    mock.configure({ session: { user: { id: USER_ID }, access_token: "t" } });

    await expect(restoreAccountDeletion()).resolves.toEqual({ ok: true });
    const [call] = mock.callsTo("updateUser");
    expect(call.args[0]).toEqual({ data: { [KEY]: null } });
  });

  it("surfaces the server error message", async () => {
    mock.configure({
      session: { user: { id: USER_ID }, access_token: "t" },
      updateUser: () => Promise.resolve({ error: { message: "network" } }),
    });

    await expect(restoreAccountDeletion()).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });
});
