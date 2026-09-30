/**
 * §91 — comments: thread assembly, the author-only edit contract, rate-limit
 * translation, and the SECURITY DEFINER delete RPC. Nesting depth and rate
 * limits live in the database (triggers), so the client tests assert the
 * exact error-code mapping both platforms surface.
 */
import { COMMENT_BODY_MAX, type CommentView } from "@/lib/comments";
import * as client from "@app/lib/supabase/client";
import { addComment, deleteComment, editComment, loadThreads } from "@app/lib/comments-client";
import { controlsOf, type ChainCall } from "@app/test-utils/supabase-mock";

jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);

const USER = "00000000-0000-4000-8000-0000000000aa";
const POSTER = "00000000-0000-4000-8000-0000000000bb";
const ROOT = "00000000-0000-4000-8000-0000000000cc";
const REPLY = "00000000-0000-4000-8000-0000000000dd";
const CREATED = "2026-01-01T10:00:00.000Z";

const AUTHOR = {
  id: USER,
  username: "ada",
  full_name: "Ada Lovelace",
  avatar_url: null,
  is_verified: false,
};

function makeComment(overrides: Partial<CommentView> & { id: string }): CommentView {
  return {
    poster_id: POSTER,
    parent_id: null,
    body: "a comment",
    like_count: 0,
    reply_count: 0,
    edited_at: null,
    created_at: CREATED,
    author: AUTHOR,
    liked: false,
    ...overrides,
  };
}

function hasMethod(chain: ChainCall[], method: string): boolean {
  return chain.some((call) => call.method === method);
}

function insertEcho(chain: ChainCall[]) {
  const insert = chain.find((call) => call.method === "insert");
  const payload = insert?.args[0] as {
    poster_id: string;
    user_id: string;
    parent_id: string | null;
    body: string;
  };
  return {
    data: makeComment({
      id: ROOT,
      poster_id: payload.poster_id,
      parent_id: payload.parent_id,
      body: payload.body,
    }),
    error: null,
  };
}

function configureThreads(): void {
  mock.configure({
    session: { user: { id: USER } },
    tables: {
      comments: (chain) => {
        if (hasMethod(chain, "insert")) return insertEcho(chain);
        if (hasMethod(chain, "update")) {
          return { data: makeComment({ id: ROOT, body: "edited" }), error: null };
        }
        if (hasMethod(chain, "is")) return { data: [makeComment({ id: ROOT, reply_count: 1 })] };
        if (hasMethod(chain, "not")) {
          return { data: [makeComment({ id: REPLY, parent_id: ROOT })] };
        }
        return { data: null, error: null };
      },
      comment_likes: { data: [{ comment_id: ROOT }] },
    },
    rpcs: {
      soft_delete_comment: { data: null, error: null },
    },
  });
}

beforeEach(() => {
  mock.reset();
});

describe("loadThreads", () => {
  it("nests replies under their root and marks the viewer's likes", async () => {
    configureThreads();

    const result = await loadThreads(POSTER);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.viewerId).toBe(USER);
    expect(result.threads).toHaveLength(1);
    const thread = result.threads[0];
    expect(thread.id).toBe(ROOT);
    expect(thread.liked).toBe(true);
    expect(thread.replies).toHaveLength(1);
    expect(thread.replies[0].id).toBe(REPLY);
    expect(thread.replies[0].liked).toBe(false);
    expect(thread.replies[0].parent_id).toBe(ROOT);
  });

  it("fails with bad_id for a malformed poster id", async () => {
    mock.configure({ session: null });

    expect(await loadThreads("nope")).toEqual({ ok: false, error: "bad_id" });
    expect(mock.callsTo("comments")).toHaveLength(0);
  });
});

describe("addComment", () => {
  it("inserts the trimmed body and echoes the created comment", async () => {
    configureThreads();

    const result = await addComment(POSTER, "  hello there  ");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.comment.liked).toBe(false);
    expect(result.comment.body).toBe("hello there");
    expect(result.comment.id).toBe(ROOT);
    const insert = mock.callsTo("comments").find((call) => call.method === "insert");
    expect(insert?.args[0]).toEqual({
      poster_id: POSTER,
      user_id: USER,
      parent_id: null,
      body: "hello there",
    });
  });

  it("maps validation and auth failures without a query", async () => {
    mock.configure({ session: { user: { id: USER } } });

    expect(await addComment(POSTER, "   ")).toEqual({ ok: false, error: "empty" });
    expect(await addComment(POSTER, "x".repeat(COMMENT_BODY_MAX + 1))).toEqual({
      ok: false,
      error: "too_long",
    });
    expect(await addComment("bad", "hi")).toEqual({ ok: false, error: "bad_id" });
    expect(await addComment(POSTER, "hi", "bad")).toEqual({ ok: false, error: "bad_id" });
    expect(mock.callsTo("comments")).toHaveLength(0);

    mock.reset();
    mock.configure({ session: null });
    expect(await addComment(POSTER, "hi")).toEqual({ ok: false, error: "auth" });
  });

  it("translates the rate-limit trigger into rate_limited", async () => {
    mock.configure({
      session: { user: { id: USER } },
      tables: { comments: { error: { message: "comment rate_limited: try later" } } },
    });

    expect(await addComment(POSTER, "hi")).toEqual({ ok: false, error: "rate_limited" });
  });

  it("maps every other database failure to a generic error", async () => {
    mock.configure({
      session: { user: { id: USER } },
      tables: { comments: { error: { message: "insert rejected", code: "42501" } } },
    });

    expect(await addComment(POSTER, "hi")).toEqual({ ok: false, error: "error" });
  });

  it("treats a silent no-row insert as an error", async () => {
    mock.configure({
      session: { user: { id: USER } },
      tables: { comments: { data: null, error: null } },
    });

    expect(await addComment(POSTER, "hi")).toEqual({ ok: false, error: "error" });
  });
});

describe("editComment", () => {
  it("patches the author's own body and stamps edited_at upstream", async () => {
    configureThreads();

    const result = await editComment(ROOT, "  revised  ");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.comment.body).toBe("edited");
    expect(result.comment.liked).toBe(false);
    const update = mock.callsTo("comments").find((call) => call.method === "update");
    expect(update?.args[0]).toEqual({ body: "revised" });
  });

  it("rejects empty edits and non-uuid ids before writing", async () => {
    mock.configure({ session: { user: { id: USER } } });

    expect(await editComment(ROOT, "   ")).toEqual({ ok: false, error: "empty" });
    expect(await editComment("nope", "hi")).toEqual({ ok: false, error: "bad_id" });
    expect(mock.callsTo("comments")).toHaveLength(0);
  });

  it("returns not_found when the policy hid the row", async () => {
    mock.configure({
      session: { user: { id: USER } },
      tables: { comments: { data: null, error: null } },
    });

    expect(await editComment(ROOT, "hi")).toEqual({ ok: false, error: "not_found" });
  });
});

describe("deleteComment", () => {
  it("goes through the soft-delete RPC", async () => {
    configureThreads();

    expect(await deleteComment(ROOT)).toEqual({ ok: true });
    const rpc = mock.calls.find((call) => call.source === "rpc");
    expect(rpc?.name).toBe("soft_delete_comment");
    expect(rpc?.args[0]).toEqual({ p_comment_id: ROOT });
  });

  it("fails closed on auth, bad ids and RPC errors", async () => {
    mock.configure({ session: null });
    expect(await deleteComment(ROOT)).toEqual({ ok: false, error: "auth" });

    mock.configure({ session: { user: { id: USER } } });
    expect(await deleteComment("nope")).toEqual({ ok: false, error: "bad_id" });
    expect(mock.calls.filter((call) => call.source === "rpc")).toHaveLength(0);

    mock.configure({
      session: { user: { id: USER } },
      rpcs: { soft_delete_comment: { data: null, error: { message: "denied" } } },
    });
    expect(await deleteComment(ROOT)).toEqual({ ok: false, error: "error" });
  });
});
