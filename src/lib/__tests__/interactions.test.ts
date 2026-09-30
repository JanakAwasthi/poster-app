/**
 * §91 — like/save/follow/comment-like toggles and analytics RPCs.
 * Every mutation path is verified against the same PostgREST contract the
 * web actions use: upsert/delete guarded by auth + uuid, then trigger-owned
 * counters read back for the viewer.
 */
import * as client from "@app/lib/supabase/client";
import { logInteraction, markViewed, setCommentLike, setFollow, setLike, setSave } from "@app/lib/interactions-client";
import { controlsOf, type ChainCall } from "@app/test-utils/supabase-mock";

jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);

const USER = "00000000-0000-4000-8000-0000000000aa";
const OTHER = "00000000-0000-4000-8000-0000000000bb";
const POSTER = "00000000-0000-4000-8000-0000000000cc";
const COMMENT = "00000000-0000-4000-8000-0000000000dd";

const MUTATING = ["upsert", "delete"];

function hasMethod(chain: ChainCall[], method: string): boolean {
  return chain.some((call) => call.method === method);
}

function hasEq(chain: ChainCall[], column: string): boolean {
  return chain.some((call) => call.method === "eq" && call.args[0] === column);
}

function okMutation(chain: ChainCall[]): boolean {
  return MUTATING.some((method) => hasMethod(chain, method));
}

/** Count queries: the viewer's row when filtered by user_id, else total. */
function counted(viewerCount: number, totalCount: number) {
  return (chain: ChainCall[]) => ({
    data: [],
    error: null,
    count: hasEq(chain, "user_id") ? viewerCount : totalCount,
  });
}

function configureBase(): void {
  mock.configure({
    session: { user: { id: USER }, access_token: "unit-test-token" },
    tables: {
      poster_likes: (chain) =>
        okMutation(chain) ? { error: null } : counted(1, 3)(chain),
      saved_posters: (chain) =>
        okMutation(chain) ? { error: null } : counted(1, 2)(chain),
      posters: { data: { like_count: 3, save_count: 2 } },
      comment_likes: (chain) =>
        okMutation(chain) ? { error: null } : counted(1, 1)(chain),
      comments: { data: { like_count: 7 } },
      follows: (chain) => {
        if (okMutation(chain)) return { error: null };
        return { data: [], error: null, count: hasEq(chain, "follower_id") ? 1 : 4 };
      },
    },
    rpcs: {
      record_interaction: { data: null, error: null },
      record_poster_view: { data: null, error: null },
    },
  });
}

beforeEach(() => {
  mock.reset();
});

describe("setLike", () => {
  it("upserts the like and returns fresh counts with viewer flags", async () => {
    configureBase();

    const result = await setLike(POSTER, true);

    expect(result).toEqual({ ok: true, liked: true, saved: true, likeCount: 3, saveCount: 2 });
    const upsert = mock.callsTo("poster_likes").find((call) => call.method === "upsert");
    expect(upsert?.args).toEqual([
      { user_id: USER, poster_id: POSTER },
      { onConflict: "user_id,poster_id", ignoreDuplicates: true },
    ]);
  });

  it("deletes the like when toggling off", async () => {
    configureBase();

    const result = await setLike(POSTER, false);

    expect(result).toMatchObject({ ok: true, liked: true });
    expect(mock.callsTo("poster_likes")[0]?.method).toBe("delete");
    expect(mock.callsTo("poster_likes").some((call) => call.method === "upsert")).toBe(false);
  });

  it("fails with auth when signed out, before any write", async () => {
    mock.configure({ session: null });

    expect(await setLike(POSTER, true)).toEqual({ ok: false, error: "auth" });
    expect(mock.callsTo("poster_likes")).toHaveLength(0);
  });

  it("fails with bad_id for a non-uuid poster", async () => {
    mock.configure({ session: { user: { id: USER } } });

    expect(await setLike("nope", true)).toEqual({ ok: false, error: "bad_id" });
    expect(mock.callsTo("poster_likes")).toHaveLength(0);
  });

  it("surfaces the database error verbatim", async () => {
    mock.configure({
      session: { user: { id: USER } },
      tables: { poster_likes: { error: { message: "boom" } } },
    });

    expect(await setLike(POSTER, true)).toEqual({ ok: false, error: "boom" });
  });
});

describe("setSave", () => {
  it("upserts the save against the shared on-conflict target", async () => {
    configureBase();

    const result = await setSave(POSTER, true);

    expect(result).toEqual({ ok: true, liked: true, saved: true, likeCount: 3, saveCount: 2 });
    const upsert = mock.callsTo("saved_posters").find((call) => call.method === "upsert");
    expect(upsert?.args).toEqual([
      { user_id: USER, poster_id: POSTER },
      { onConflict: "user_id,poster_id", ignoreDuplicates: true },
    ]);
  });
});

describe("setCommentLike", () => {
  it("upserts the like and reads the comment's counter back", async () => {
    configureBase();

    const result = await setCommentLike(COMMENT, true);

    expect(result).toEqual({ ok: true, liked: true, likeCount: 7 });
    const upsert = mock.callsTo("comment_likes").find((call) => call.method === "upsert");
    expect(upsert?.args).toEqual([
      { user_id: USER, comment_id: COMMENT },
      { onConflict: "comment_id,user_id", ignoreDuplicates: true },
    ]);
  });

  it("fails closed without a session", async () => {
    mock.configure({ session: null });

    expect(await setCommentLike(COMMENT, true)).toEqual({ ok: false, error: "auth" });
    expect(mock.callsTo("comment_likes")).toHaveLength(0);
  });
});

describe("setFollow", () => {
  it("upserts the edge and reports the followee's follower count", async () => {
    configureBase();

    const result = await setFollow(OTHER, true);

    expect(result).toEqual({ ok: true, following: true, followerCount: 4 });
    const upsert = mock.callsTo("follows").find((call) => call.method === "upsert");
    expect(upsert?.args).toEqual([
      { follower_id: USER, followee_id: OTHER },
      { onConflict: "follower_id,followee_id", ignoreDuplicates: true },
    ]);
  });

  it("refuses a self-follow without touching the database", async () => {
    mock.configure({ session: { user: { id: USER } } });

    expect(await setFollow(USER, true)).toEqual({ ok: false, error: "self" });
    expect(mock.callsTo("follows")).toHaveLength(0);
  });
});

describe("analytics RPCs", () => {
  it("records an interaction for a valid uuid", async () => {
    configureBase();

    expect(await logInteraction(POSTER, "like")).toEqual({ ok: true });
    const rpc = mock.calls.find((call) => call.source === "rpc");
    expect(rpc?.name).toBe("record_interaction");
    expect(rpc?.args[0]).toMatchObject({ p_poster: POSTER, p_kind: "like" });
  });

  it("marks a poster viewed", async () => {
    configureBase();

    expect(await markViewed(POSTER)).toEqual({ ok: true });
    expect(mock.calls.find((call) => call.name === "record_poster_view")?.args[0]).toEqual({
      p_poster: POSTER,
    });
  });

  it("skips the RPC for a malformed id", async () => {
    mock.configure({ session: null });

    expect(await logInteraction("bad", "view")).toEqual({ ok: false });
    expect(await markViewed("bad")).toEqual({ ok: false });
    expect(mock.calls.filter((call) => call.source === "rpc")).toHaveLength(0);
  });
});
