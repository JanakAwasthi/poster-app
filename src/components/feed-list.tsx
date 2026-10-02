import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";

import type { FeedItem, FeedTab } from "@/lib/feed";
import { PosterCard } from "@app/components/poster-card";
import { plainError } from "@app/lib/errors";
import { loadFeedPage } from "@app/lib/feed-client";
import type { DeviceFix } from "@app/lib/location";
import { makeStyles } from "@app/lib/theme-context";

/**
 * The wall's list half — keyset infinite scroll, pull-to-refresh and the
 * per-tab empty/error states, shared by the Home chips (For You/Latest/
 * Trending/Nearby) and the Profile-opened Saved/Liked screens.
 *
 * The list lives in a child remounted with `key={tab}` so switching tabs
 * resets items, cursors and status to their initial values by
 * construction — no setState inside effects, no stale rows from the
 * previous tab.
 *
 * Pull-to-refresh is offered on every tab except `latest` — the one filter
 * the Home spec excludes from refresh. The randomised tabs (For You,
 * Trending, Nearby) fetch a multi-page pool per request and reshuffle it
 * on every load, so a pull surfaces different posts instead of the
 * canonical page in a new order; For You additionally buckets fresh posts
 * from followed (or your own) creators first, then fresh from everyone
 * else, with already-viewed posts at the end.
 *
 * `nearby` receives the device fix the host requested on demand (§32) —
 * only when the user chose that tab, never on launch. The fix is kept in a
 * ref upstream so refreshes and pagination reuse it without re-prompting;
 * denied/blocked/unavailable surface as notices (web collapses every
 * failure to one "unavailable" state — mobile splits permission-off from
 * fix-failed, per §32).
 *
 * `onScroll` forwards the raw list scroll events so a host can animate a
 * collapsing header (the Home ribbon) without the list knowing about it.
 */
type Status = "loading" | "ready" | "error";
type Mode = "reset" | "refresh" | "more";

/** Pages fetched per request on the randomised tabs — the reshuffle pool. */
const POOL_PAGES = 3;

function mergeItems(prev: FeedItem[], next: FeedItem[]): FeedItem[] {
  const seen = new Set(prev.map((item) => item.id));
  return [...prev, ...next.filter((item) => !seen.has(item.id))];
}

export function FeedList({
  tab,
  fix,
  geo,
  locating,
  onRetryFix,
  onScroll,
}: {
  /** The active Home chip (`foryou` is the default wall) or a Saved/Liked screen. */
  tab: FeedTab;
  fix: DeviceFix | null;
  geo: "denied" | "blocked" | "unavailable" | "ok" | null;
  locating: boolean;
  onRetryFix: () => void;
  /** Raw list scroll events, for hosts animating a collapsing header. */
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const { palette, styles } = useStyles();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const cursorRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const moreInFlight = useRef(false);

  const run = useCallback(
    async (mode: Mode) => {
      const requestId = ++requestRef.current;
      try {
        const page = await loadFeedPage(
          {
            tab,
            cursor: mode === "more" ? cursorRef.current : null,
            lat: fix?.ok === true ? fix.lat : undefined,
            lng: fix?.ok === true ? fix.lng : undefined,
          },
          // Randomised walls pull a deep pool and reshuffle it on every
          // load, so a refresh shows different posts; For You additionally
          // orders the pool fresh-from-followed first, then fresh from
          // everyone else, with viewed posts at the end.
          tab === "foryou"
            ? { shuffle: true, foryouOrder: true, poolPages: POOL_PAGES }
            : tab === "trending" || tab === "nearby"
              ? { shuffle: true, poolPages: POOL_PAGES }
              : undefined,
        );
        if (requestId !== requestRef.current) return;
        cursorRef.current = page.nextCursor;
        setHasMore(page.nextCursor !== null);
        setItems((prev) => (mode === "more" ? mergeItems(prev, page.items) : page.items));
        setStatus("ready");
      } catch (cause) {
        if (requestId !== requestRef.current) return;
        setError(plainError(cause, "Could not load the feed."));
        setStatus("error");
      } finally {
        // Unconditional: a superseded request still has spinners to release.
        setRefreshing(false);
        setLoadingMore(false);
        moreInFlight.current = false;
      }
    },
    [tab, fix],
  );

  // First load for this tab (every tab change remounts this component).
  useEffect(() => {
    void run("reset");
  }, [run]);

  function onRefresh() {
    setRefreshing(true);
    void run("refresh");
  }

  function onEndReached() {
    if (!hasMore || status !== "ready" || moreInFlight.current) return;
    moreInFlight.current = true;
    setLoadingMore(true);
    void run("more");
  }

  function onRetry() {
    setStatus("loading");
    setError(null);
    void run("reset");
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <PosterCard item={item} />}
      contentContainerStyle={
        status === "ready" && items.length === 0 ? styles.emptyContent : styles.listContent
      }
      refreshControl={
        tab === "latest" ? undefined : (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.stone}
          />
        )
      }
      onEndReachedThreshold={0.5}
      onEndReached={onEndReached}
      onScroll={onScroll}
      scrollEventThrottle={16}
      ListEmptyComponent={
        <View style={styles.stateBox}>
          {status === "loading" ? (
            <ActivityIndicator size="large" color={palette.inkSoft} />
          ) : status === "error" ? (
            <>
              <Text style={styles.stateText}>{error ?? "Something went wrong."}</Text>
              <Pressable onPress={onRetry} style={styles.retry}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </>
          ) : tab === "nearby" && locating ? (
            <ActivityIndicator size="large" color={palette.inkSoft} />
          ) : tab === "nearby" && geo !== null && geo !== "ok" ? (
            <>
              <Text style={styles.stateText}>
                {geo === "denied"
                  ? "Location permission is off, so Nearby cannot load."
                  : geo === "blocked"
                    ? "Location permission is blocked for Poster — enable it in Android Settings to load Nearby."
                    : "Your location is unavailable, so the Nearby wall cannot load. Try Latest instead."}
              </Text>
              {geo === "blocked" ? (
                <Pressable
                  onPress={() => void Linking.openSettings()}
                  style={styles.retry}
                >
                  <Text style={styles.retryText}>Open settings</Text>
                </Pressable>
              ) : (
                <Pressable onPress={onRetryFix} style={styles.retry}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              )}
            </>
          ) : (
            <Text style={styles.stateText}>
              {tab === "saved"
                ? "Nothing saved yet — tap the bookmark on any notice."
                : tab === "liked"
                  ? "Nothing liked yet — tap the heart on any notice."
                  : "Nothing posted here yet."}
            </Text>
          )}
        </View>
      }
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footer}>
            <ActivityIndicator color={palette.inkSoft} />
          </View>
        ) : null
      }
    />
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    listContent: { paddingTop: 12, paddingBottom: 24 },
    emptyContent: { flexGrow: 1, justifyContent: "center" },
    stateBox: { alignItems: "center", padding: 32, gap: 12 },
    stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
    retry: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
    footer: { paddingVertical: 20 },
  }),
);
