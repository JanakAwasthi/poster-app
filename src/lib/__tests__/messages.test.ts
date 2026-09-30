/**
 * §91 — chat: conversation open/send/delete flows, the Bearer delete
 * endpoint, keyset history loads, reactions, the inbox mapping and the
 * thread opening payload. Error strings stay verbatim from the web action.
 */
import { SITE_URL } from "@app/lib/env";
import * as client from "@app/lib/supabase/client";
import {
  conversationStartLabel,
  deleteConversation,
  deleteConversationLabel,
  deleteMessage,
  deleteMessageLabel,
  loadConversationRows,
  loadMessagesSince,
  loadThread,
  openConversation,
  sendMessage,
  SEND_MESSAGES,
  toggleMessageReaction,
} from "@app/lib/messages-client";
import { controlsOf, type ChainCall } from "@app/test-utils/supabase-mock";

jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);

const USER = "00000000-0000-4000-8000-0000000000aa";
const PEER = "00000000-0000-4000-8000-0000000000bb";
const CONV = "00000000-0000-4000-8000-0000000000cc";
const MSG = "00000000-0000-4000-8000-0000000000dd";
const POSTER = "00000000-0000-4000-8000-0000000000ee";

const SESSION = { user: { id: USER }, access_token: "unit-test-token" };

function hasMethod(chain: ChainCall[], method: string): boolean {
  return chain.some((call) => call.method === method);
}

function makeMessageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: MSG,
    conversation_id: CONV,
    sender_id: PEER,
    body: "hello",
    kind: "text",
    edited_at: null,
    deleted_at: null,
    created_at: "2026-01-02T10:00:00.000Z",
    ...overrides,
  };
}

function configureSignedIn(): void {
  mock.configure({ session: SESSION });
}

beforeEach(() => {
  mock.reset();
});

describe("openConversation", () => {
  it("returns the RPC's conversation id with the poster anchor", async () => {
    mock.configure({
      session: SESSION,
      rpcs: { get_or_create_conversation: { data: CONV, error: null } },
    });

    const result = await openConversation(PEER, POSTER);

    expect(result).toEqual({ ok: true, conversationId: CONV });
    const rpc = mock.calls.find((call) => call.source === "rpc");
    expect(rpc?.name).toBe("get_or_create_conversation");
    expect(rpc?.args[0]).toEqual({ p_other: PEER, p_poster_id: POSTER });
  });

  it("sends null when there is no poster anchor", async () => {
    mock.configure({
      session: SESSION,
      rpcs: { get_or_create_conversation: { data: CONV, error: null } },
    });

    await openConversation(PEER);

    expect(mock.calls.find((call) => call.source === "rpc")?.args[0]).toEqual({
      p_other: PEER,
      p_poster_id: null,
    });
  });

  it("fails on auth and malformed ids before the RPC", async () => {
    mock.configure({ session: null });
    expect(await openConversation(PEER)).toEqual({ ok: false, error: "auth" });

    configureSignedIn();
    expect(await openConversation("nope")).toEqual({ ok: false, error: "bad_id" });
    expect(await openConversation(PEER, "nope")).toEqual({ ok: false, error: "bad_id" });
    expect(mock.calls.filter((call) => call.source === "rpc")).toHaveLength(0);
  });

  it.each([
    ["blocked", "blocked"],
    ["messages_disabled", "messages_disabled"],
    ["cannot_message_self", "self"],
    ["user_not_found", "not_found"],
    ["something else", "error"],
  ])("maps the %s RPC error", async (message, expected) => {
    mock.configure({
      session: SESSION,
      rpcs: {
        get_or_create_conversation: { data: null, error: { message } },
      },
    });

    expect(await openConversation(PEER)).toEqual({ ok: false, error: expected });
  });
});

describe("start/send labels", () => {
  it("keeps the web copy verbatim", () => {
    expect(conversationStartLabel("auth")).toBe("Log in to send messages");
    expect(conversationStartLabel("blocked")).toBe("You cannot message this person");
    expect(conversationStartLabel("whatever")).toBe("Could not start a conversation");
    expect(SEND_MESSAGES.rate_limited).toBe(
      "You're sending messages too quickly — wait a moment.",
    );
    expect(deleteMessageLabel("forbidden")).toBe("You can only delete your own messages.");
    expect(deleteConversationLabel("not_found")).toBe(
      "That conversation is no longer available",
    );
  });
});

describe("sendMessage", () => {
  it("inserts the trimmed body and appends the stored row", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        messages: (chain) => {
          if (hasMethod(chain, "insert")) {
            const payload = chain.find((call) => call.method === "insert")?.args[0] as {
              conversation_id: string;
              sender_id: string;
              body: string;
            };
            return { data: makeMessageRow({ sender_id: payload.sender_id, body: payload.body }) };
          }
          return { data: null };
        },
      },
    });

    const result = await sendMessage(CONV, "  hi there  ");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.message.body).toBe("hi there");
    expect(result.message.reactions).toEqual([]);
    const insert = mock.callsTo("messages").find((call) => call.method === "insert");
    expect(insert?.args[0]).toEqual({
      conversation_id: CONV,
      sender_id: USER,
      body: "hi there",
    });
  });

  it("fails on auth, bad ids and an empty body without writing", async () => {
    mock.configure({ session: null });
    expect(await sendMessage(CONV, "hi")).toEqual({ ok: false, error: "auth" });

    configureSignedIn();
    expect(await sendMessage("nope", "hi")).toEqual({ ok: false, error: "bad_id" });
    expect(await sendMessage(CONV, "")).toEqual({
      ok: false,
      error: "Write something first.",
    });
    expect(mock.callsTo("messages")).toHaveLength(0);
  });

  it("maps trigger and policy errors", async () => {
    configureSignedIn();
    mock.configure({
      session: SESSION,
      tables: { messages: { error: { message: "rate_limited hit" } } },
    });
    expect(await sendMessage(CONV, "hi")).toEqual({ ok: false, error: "rate_limited" });

    mock.configure({
      session: SESSION,
      tables: { messages: { error: { message: "denied", code: "42501" } } },
    });
    expect(await sendMessage(CONV, "hi")).toEqual({ ok: false, error: "forbidden" });

    mock.configure({
      session: SESSION,
      tables: { messages: { error: { message: "missing fk", code: "23503" } } },
    });
    expect(await sendMessage(CONV, "hi")).toEqual({ ok: false, error: "bad_id" });
  });
});

describe("deleteMessage", () => {
  it("stamps the tombstone through the sender-guarded update", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        messages: (chain) => {
          if (hasMethod(chain, "update")) {
            return { data: makeMessageRow({ deleted_at: "2026-01-03T00:00:00.000Z" }) };
          }
          return { data: null };
        },
      },
    });

    const result = await deleteMessage(MSG);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.message.deleted_at).toBe("2026-01-03T00:00:00.000Z");
    expect(result.message.reactions).toEqual([]);
  });

  it("maps double-delete and policy rejection", async () => {
    configureSignedIn();
    mock.configure({
      session: SESSION,
      tables: { messages: { error: { message: "no row", code: "PGRST116" } } },
    });
    expect(await deleteMessage(MSG)).toEqual({ ok: false, error: "not_found" });

    mock.configure({
      session: SESSION,
      tables: { messages: { error: { message: "denied", code: "42501" } } },
    });
    expect(await deleteMessage(MSG)).toEqual({ ok: false, error: "forbidden" });
  });
});

describe("deleteConversation", () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  function session(status: number): void {
    fetchMock.mockResolvedValue({ status } as Response);
  }

  it("calls the Bearer endpoint with the access token", async () => {
    configureSignedIn();
    session(200);

    expect(await deleteConversation(CONV)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      `${SITE_URL}/api/mobile/conversations/${CONV}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer unit-test-token" },
      },
    );
  });

  it("maps endpoint statuses onto the web error codes", async () => {
    configureSignedIn();
    for (const [status, error] of [
      [401, "auth"],
      [400, "bad_id"],
      [404, "not_found"],
      [500, "error"],
      [418, "error"],
    ] as const) {
      session(status);
      expect(await deleteConversation(CONV)).toEqual({ ok: false, error });
    }
  });

  it("fails closed without a token and on network failure", async () => {
    mock.configure({ session: { user: { id: USER } } });
    expect(await deleteConversation(CONV)).toEqual({ ok: false, error: "auth" });

    configureSignedIn();
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await deleteConversation(CONV)).toEqual({ ok: false, error: "error" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("loadMessagesSince", () => {
  it("appends the tail with reactions attached", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        messages: { data: [makeMessageRow()] },
        message_reactions: {
          data: [{ message_id: MSG, user_id: PEER, emoji: "👍" }],
        },
      },
    });

    const result = await loadMessagesSince(CONV, "2026-01-01T00:00:00.000Z");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].reactions).toEqual([
      { emoji: "👍", count: 1, userIds: [PEER] },
    ]);
    const gt = mock.callsTo("messages").find((call) => call.method === "gt");
    expect(gt?.args).toEqual(["created_at", "2026-01-01T00:00:00.000Z"]);
  });

  it("rejects malformed cursors without querying", async () => {
    configureSignedIn();

    expect(await loadMessagesSince(CONV, "not-a-date")).toEqual({
      ok: false,
      error: "bad_cursor",
    });
    expect(await loadMessagesSince("nope", "2026-01-01T00:00:00.000Z")).toEqual({
      ok: false,
      error: "bad_id",
    });
    expect(mock.callsTo("messages")).toHaveLength(0);
  });
});

describe("toggleMessageReaction", () => {
  it("inserts then reads the whole emoji group back", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        message_reactions: (chain) => {
          if (hasMethod(chain, "insert") || hasMethod(chain, "delete")) {
            return { error: null };
          }
          return { data: [{ user_id: USER }, { user_id: PEER }] };
        },
      },
    });

    const result = await toggleMessageReaction(MSG, "👍", true);

    expect(result).toEqual({
      ok: true,
      reaction: { emoji: "👍", count: 2, userIds: [USER, PEER] },
    });
  });

  it("tolerates a raced duplicate insert (23505)", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        message_reactions: (chain) => {
          if (hasMethod(chain, "insert")) {
            return { error: { message: "duplicate", code: "23505" } };
          }
          if (hasMethod(chain, "delete")) return { error: null };
          return { data: [{ user_id: USER }] };
        },
      },
    });

    const result = await toggleMessageReaction(MSG, "👍", true);

    expect(result).toEqual({
      ok: true,
      reaction: { emoji: "👍", count: 1, userIds: [USER] },
    });
  });

  it("rejects an overlong emoji before writing", async () => {
    configureSignedIn();

    expect(await toggleMessageReaction(MSG, "x".repeat(9), true)).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(mock.callsTo("message_reactions")).toHaveLength(0);
  });
});

describe("loadConversationRows", () => {
  it("shapes the inbox row from the four side-loaded queries", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        conversations: {
          data: [
            {
              id: CONV,
              user_a: USER,
              user_b: PEER,
              subject_poster_id: null,
              last_message_at: "2026-01-02T10:00:00.000Z",
              created_at: "2026-01-01T10:00:00.000Z",
            },
          ],
        },
        conversation_participants: {
          data: [{ conversation_id: CONV, unread_count: 3 }],
        },
        profiles: {
          data: [
            {
              id: PEER,
              username: "peer",
              full_name: "Peer Name",
              is_verified: true,
            },
          ],
        },
        messages: {
          data: [makeMessageRow({ body: "  hello\nworld  " })],
        },
      },
    });

    const result = await loadConversationRows();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row).toMatchObject({
      id: CONV,
      name: "Peer Name",
      username: "peer",
      initial: "P",
      isVerified: true,
      subjectTitle: null,
      preview: "hello world",
      unread: 3,
    });
    expect(typeof row.time).toBe("string");
    expect(mock.callsTo("posters")).toHaveLength(0);
  });

  it("returns an empty shelf for a signed-out viewer", async () => {
    mock.configure({ session: null });

    expect(await loadConversationRows()).toEqual({ ok: false, error: "auth" });
    expect(mock.callsTo("conversations")).toHaveLength(0);
  });
});

describe("loadThread", () => {
  it("opens the conversation with the peer, ascending messages and hasMore", async () => {
    mock.configure({
      session: SESSION,
      tables: {
        conversations: { data: { id: CONV, user_a: USER, user_b: PEER, subject_poster_id: null } },
        profiles: {
          data: {
            id: PEER,
            username: "peer",
            full_name: "Peer Name",
            avatar_url: null,
            is_verified: false,
          },
        },
        messages: {
          data: [
            makeMessageRow({ id: MSG, created_at: "2026-01-02T10:00:00.000Z" }),
            makeMessageRow({
              id: "00000000-0000-4000-8000-0000000000ff",
              body: "earlier",
              created_at: "2026-01-01T10:00:00.000Z",
            }),
          ],
        },
        message_reactions: { data: [] },
      },
    });

    const result = await loadThread(CONV);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.conversationId).toBe(CONV);
    expect(result.selfId).toBe(USER);
    expect(result.peer.username).toBe("peer");
    expect(result.peer.fullName).toBe("Peer Name");
    expect(result.subject).toBeNull();
    expect(result.hasMore).toBe(false);
    expect(result.messages.map((message) => message.created_at)).toEqual([
      "2026-01-01T10:00:00.000Z",
      "2026-01-02T10:00:00.000Z",
    ]);
  });

  it("maps a conversation RLS-nulls away to bad_id", async () => {
    mock.configure({
      session: SESSION,
      tables: { conversations: { data: null } },
    });

    expect(await loadThread(CONV)).toEqual({ ok: false, error: "bad_id" });
  });
});
