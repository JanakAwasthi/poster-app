/**
 * §91 — feed data mapping. `loadFeedPage` is the mobile twin of the web
 * feed Server Function: same keyset/offset cursors, same viewer-state
 * enrichment, same "stale category is a failed match" rule — verified here
 * against a chainable PostgREST mock.
 */
import { FEED_PAGE_SIZE, type FeedQuery } from "@/lib/feed";
import * as client from "@app/lib/supabase/client";
import { loadCreatorFeedPage, loadFeedPage } from "@app/lib/feed-client";
import { controlsOf, type ChainCall } from "@app/test-utils/supabase-mock";

jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

const mock = controlsOf(client);

const VIEWER = "00000000-0000-4000-8000-0000000000aa";

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function makeRow(n: number) {
  const creatorId = uuid(900_000 + n);
  const categoryId = uuid(1);
  return {
    id: uuid(n),
    creator_id: creatorId,
    category_id: categoryId,
    title: `Notice ${n}`,
    description: null,
    image_path: null,
    image_width: null,
    image_height: null,
    image_paths: [],
    location_label: null,
    city: "Testville",
    municipality: null,
    area: null,
    status: "active",
    expires_at: null,
    created_at: `2026-01-01T00:00:${String(n).padStart(2, "0")}.000Z`,
    like_count: 0,
    comment_count: 0,
    save_count: 0,
    view_count: 0,
    creator: {
      id: creatorId,
      username: `creator${n}`,
      full_name: `Creator ${n}`,
      avatar_url: null,
      is_verified: false,
    },
    category: {
      id: categoryId,
      slug: "general",
      name: "General",
      icon: "star",
      color: "#ffffff",
    },
  };
}

function rows(count: number, offset = 0) {
  return Array.from({ length: count }, (_, i) => makeRow(offset + i + 1));
}

function chainHas(chain: ChainCall[], method: string): boolean {
  return chain.some((call) => call.method === method);
}

beforeEach(() => {
  mock.reset();
});

describe("loadFeedPage — latest wall", () => {
  const latest: FeedQuery = { tab: "latest" };

  it("maps a full page and hands back the keyset cursor (signed out)", async () => {
    const all = rows(FEED_PAGE_SIZE + 1);
    mock.configure({ session: null, tables: { posters: { data: all } } });

    const page = await loadFeedPage(latest);

    expect(page.items).toHaveLength(FEED_PAGE_SIZE);
    expect(page.nextCursor).toBe(`${all[FEED_PAGE_SIZE - 1].created_at}|${all[FEED_PAGE_SIZE - 1].id}`);
    for (const item of page.items) {
      expect(item.liked).toBe(false);
      expect(item.saved).toBe(false);
      expect(item.is_following).toBe(false);
      expect(item.creator?.username).toMatch(/^creator\d+$/);
      expect(item.category?.slug).toBe("general");
    }
    const limits = mock.callsTo("posters").filter((call) => call.method === "limit");
    expect(limits.at(-1)?.args[0]).toBe(FEED_PAGE_SIZE + 1);
    // Signed out: no viewer-state enrichment queries at all.
    expect(mock.callsTo("poster_likes")).toHaveLength(0);
  });

  it("returns no cursor when the wall fits one page", async () => {
    mock.configure({ session: null, tables: { posters: { data: rows(5) } } });

    const page = await loadFeedPage(latest);

    expect(page.items).toHaveLength(5);
    expect(page.nextCursor).toBeNull();
  });

  it("applies the cursor as lte(created_at) + neq(id) and serves the next page", async () => {
    const pageOne = rows(FEED_PAGE_SIZE + 1);
    const pageTwo = rows(3, 100);
    mock.configure({
      session: null,
      tables: {
        posters: (chain) =>
          chainHas(chain, "lte") ? { data: pageTwo } : { data: pageOne },
      },
    });

    const first = await loadFeedPage(latest);
    expect(first.nextCursor).not.toBeNull();

    mock.configure({
      session: null,
      tables: {
        posters: (chain) =>
          chainHas(chain, "lte") ? { data: pageTwo } : { data: pageOne },
      },
    });
    const second = await loadFeedPage({ ...latest, cursor: first.nextCursor });

    expect(second.items.map((item) => item.id)).toEqual(pageTwo.map((row) => row.id));
    const lte = mock
      .callsTo("posters")
      .find((call) => call.method === "lte" && call.args[0] === "created_at");
    const neq = mock
      .callsTo("posters")
      .find((call) => call.method === "neq" && call.args[0] === "id");
    expect(lte?.args[1]).toBe(pageOne[FEED_PAGE_SIZE - 1].created_at);
    expect(neq?.args[1]).toBe(pageOne[FEED_PAGE_SIZE - 1].id);
  });

  it("treats a stale category slug as a failed match, not a wider wall", async () => {
    mock.configure({
      session: null,
      tables: {
        categories: { data: null },
        posters: { data: rows(3) },
      },
    });

    const page = await loadFeedPage({ tab: "latest", cat: "ghost" });

    expect(page.items).toEqual([]);
    expect(page.nextCursor).toBeNull();
    expect(mock.callsTo("posters")).toHaveLength(0);
  });
});

describe("loadFeedPage — For You default wall", () => {
  it("serves every active public post, with no follows/city filter", async () => {
    const all = rows(6);
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [] },
        saved_posters: { data: [] },
        follows: { data: [{ followee_id: all[0].creator_id }] },
      },
    });

    const page = await loadFeedPage({ tab: "foryou" });

    expect(page.items.map((item) => item.id)).toEqual(all.map((row) => row.id));
    // The old query filtered to follows OR city; the wall no longer does.
    expect(mock.callsTo("posters").some((call) => call.method === "or")).toBe(false);
    // …and no profile-city lookup feeds it either.
    expect(mock.callsTo("profiles")).toHaveLength(0);
  });

  it("keeps followed creators ahead of the rest under foryouOrder", async () => {
    const all = rows(6);
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [] },
        saved_posters: { data: [] },
        follows: { data: [{ followee_id: all[0].creator_id }] },
      },
    });

    const page = await loadFeedPage(
      { tab: "foryou" },
      { shuffle: true, foryouOrder: true },
    );

    expect(page.items).toHaveLength(all.length);
    expect(page.items[0].id).toBe(all[0].id);
    expect(page.items.map((item) => item.id).sort()).toEqual(
      all.map((row) => row.id).sort(),
    );
  });

  it("sinks already-viewed posts to the end under foryouOrder", async () => {
    const all = rows(4);
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [] },
        saved_posters: { data: [] },
        follows: {
          data: [
            { followee_id: all[0].creator_id },
            { followee_id: all[1].creator_id },
          ],
        },
        poster_views: { data: [{ poster_id: all[0].id }] },
      },
    });

    const page = await loadFeedPage(
      { tab: "foryou" },
      { shuffle: true, foryouOrder: true },
    );

    const ids = page.items.map((item) => item.id);
    // all[0] is followed but already viewed → last bucket; fresh all[1] leads.
    expect(ids[0]).toBe(all[1].id);
    expect(ids[ids.length - 1]).toBe(all[0].id);
    // The fresh unfollowed pair fills the middle bucket (shuffled inside).
    expect(ids.slice(1, 3).sort()).toEqual([all[2].id, all[3].id].sort());
    // Views are read for this pool only, scoped to the viewer.
    const viewerEq = mock
      .callsTo("poster_views")
      .find((call) => call.method === "eq" && call.args[0] === "viewer_id");
    expect(viewerEq?.args[1]).toBe(VIEWER);
    const poolIn = mock
      .callsTo("poster_views")
      .find((call) => call.method === "in" && call.args[0] === "poster_id");
    expect(poolIn?.args[1]).toEqual(all.map((row) => row.id));
  });

  it("leads with fresh unfollowed posts when every followed post was viewed", async () => {
    const all = rows(4);
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [] },
        saved_posters: { data: [] },
        follows: { data: [{ followee_id: all[0].creator_id }] },
        poster_views: { data: [{ poster_id: all[0].id }] },
      },
    });

    const page = await loadFeedPage(
      { tab: "foryou" },
      { shuffle: true, foryouOrder: true },
    );

    const ids = page.items.map((item) => item.id);
    // Bucket 1 is empty, so the fresh unfollowed trio leads; viewed is last.
    expect(ids.slice(0, 3).sort()).toEqual([all[1].id, all[2].id, all[3].id].sort());
    expect(ids[3]).toBe(all[0].id);
  });

  it("treats the viewer's own posts as followed-tier even when they follow nobody", async () => {
    const own = {
      ...makeRow(50),
      creator_id: VIEWER,
      creator: {
        id: VIEWER,
        username: "me",
        full_name: "Me",
        avatar_url: null,
        is_verified: false,
      },
    };
    const others = rows(2, 60);
    const all = [own, ...others];
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [] },
        saved_posters: { data: [] },
        follows: { data: [] },
        poster_views: { data: [] },
      },
    });

    const page = await loadFeedPage(
      { tab: "foryou" },
      { shuffle: true, foryouOrder: true },
    );

    expect(page.items[0].id).toBe(own.id);
    expect(page.items).toHaveLength(all.length);
  });

  it("fetches a multi-page pool when opts ask for one", async () => {
    const all = rows(FEED_PAGE_SIZE * 3 + 5);
    mock.configure({ session: null, tables: { posters: { data: all } } });

    const page = await loadFeedPage({ tab: "foryou" }, { poolPages: 3 });

    expect(page.items).toHaveLength(FEED_PAGE_SIZE * 3);
    const limits = mock.callsTo("posters").filter((call) => call.method === "limit");
    expect(limits.at(-1)?.args[0]).toBe(FEED_PAGE_SIZE * 3 + 1);
    expect(page.nextCursor).not.toBeNull();
  });
});

describe("loadFeedPage — viewer enrichment", () => {
  it("attaches liked/saved/follow flags for the signed-in viewer", async () => {
    const all = rows(1);
    mock.configure({
      session: { user: { id: VIEWER } },
      tables: {
        posters: { data: all },
        poster_likes: { data: [{ poster_id: all[0].id }] },
        saved_posters: { data: [] },
        follows: { data: [] },
      },
    });

    const page = await loadFeedPage({ tab: "latest" });

    expect(page.items[0].liked).toBe(true);
    expect(page.items[0].saved).toBe(false);
    expect(page.items[0].is_following).toBe(false);
    expect(mock.callsTo("poster_likes").some((call) => call.method === "in")).toBe(true);
  });

  it("keeps the saved shelf empty when signed out without querying it", async () => {
    mock.configure({ session: null, tables: { saved_posters: { data: rows(9) } } });

    const page = await loadFeedPage({ tab: "saved" });

    expect(page.items).toEqual([]);
    expect(mock.callsTo("saved_posters")).toHaveLength(0);
  });
});

describe("loadFeedPage — nearby", () => {
  it("needs a device fix and never fires the RPC without one", async () => {
    mock.configure({ session: null, rpcs: { nearby_posters: { data: rows(3) } } });

    const page = await loadFeedPage({ tab: "nearby" });

    expect(page.items).toEqual([]);
    expect(mock.calls.filter((call) => call.source === "rpc")).toHaveLength(0);
  });

  it("serves distance-ordered rows when a fix is present", async () => {
    const near = rows(2);
    mock.configure({ session: null, rpcs: { nearby_posters: { data: near } } });

    const page = await loadFeedPage({ tab: "nearby", lat: 12.97, lng: 77.59 });

    expect(page.items.map((item) => item.id)).toEqual(near.map((row) => row.id));
    const rpc = mock.calls.find((call) => call.source === "rpc");
    expect(rpc?.name).toBe("nearby_posters");
    expect(rpc?.args[0]).toMatchObject({ p_lat: 12.97, p_lng: 77.59 });
  });
});

describe("loadCreatorFeedPage", () => {
  it("rejects a non-uuid creator id without touching the database", async () => {
    mock.configure({ session: null });

    const empty = await loadCreatorFeedPage("not-a-uuid");

    expect(empty.items).toEqual([]);
    expect(empty.nextCursor).toBeNull();
    expect(mock.calls).toHaveLength(0);
  });
});
