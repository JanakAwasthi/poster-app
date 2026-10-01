import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { FeedItem } from "@/lib/feed";
import { PosterCard } from "@app/components/poster-card";
import { plainError } from "@app/lib/errors";
import { loadCreatorFeedPage } from "@app/lib/feed-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * One creator's wall as a native list — the profile page's feed half.
 * Same keyset paging, rows and empty/error states as the home `FeedList`
 * (`(app)/index.tsx`), over `loadCreatorFeedPage` (the ported
 * `poster/src/lib/actions/feed.ts` query), so RLS decides visibility: a
 * profile owner sees their own drafts, visitors only active+public posts.
 */
type Status = "loading" | "ready" | "error";
type Mode = "reset" | "refresh" | "more";

function mergeItems(prev: FeedItem[], next: FeedItem[]): FeedItem[] {
  const seen = new Set(prev.map((item) => item.id));
  return [...prev, ...next.filter((item) => !seen.has(item.id))];
}

export function CreatorFeed({
  creatorId,
  emptyMessage,
  header,
}: {
  creatorId: string;
  emptyMessage: string;
  header?: ReactNode;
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
        const page = await loadCreatorFeedPage(
          creatorId,
          mode === "more" ? cursorRef.current : null,
        );
        if (requestId !== requestRef.current) return;
        cursorRef.current = page.nextCursor;
        setHasMore(page.nextCursor !== null);
        setItems((prev) => (mode === "more" ? mergeItems(prev, page.items) : page.items));
        setStatus("ready");
      } catch (cause) {
        if (requestId !== requestRef.current) return;
        setError(plainError(cause, "Could not load notices."));
        setStatus("error");
      } finally {
        // Unconditional: a superseded request still has spinners to release.
        setRefreshing(false);
        setLoadingMore(false);
        moreInFlight.current = false;
      }
    },
    [creatorId],
  );

  // First load for this creator (a creator change re-runs `run`).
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
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.stone} />
      }
      onEndReachedThreshold={0.5}
      onEndReached={onEndReached}
      ListHeaderComponent={header ? <>{header}</> : null}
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
          ) : (
            <Text style={styles.stateText}>{emptyMessage}</Text>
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
