import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams } from "expo-router";

import { Ionicons } from "@expo/vector-icons";

import type { FeedItem } from "@/lib/feed";
import { CategoryIcon } from "@app/components/category-icon";
import { LocationSheet } from "@app/components/location-sheet";
import { PosterCard } from "@app/components/poster-card";
import { useAuth } from "@app/lib/auth-context";
import { plainError } from "@app/lib/errors";
import { loadFeedPage } from "@app/lib/feed-client";
import { requestDeviceFix } from "@app/lib/location";
import { supabase } from "@app/lib/supabase/client";
import { useCategories } from "@app/lib/use-categories";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Explore (spec §34/§63): one focused search screen. Results run through
 * the client-side feed port — `latest` + `q` hits the `search_posters` RPC
 * exactly like the web wall's header input, so the search semantics (title,
 * description, place, tags, category, creator names; blocked-user filtering)
 * are the server's, never reinvented on mobile.
 *
 * The input settles into `deferred` after a debounce; recents persist in
 * AsyncStorage and show as suggestions while the input is empty. Categories
 * live in a collapsed dropdown that opens on tap (spec §63 rail as an
 * accordion — the row is not shown until asked for) and order by the same
 * query the web wall orders by (`sort_order`). "Use my location" in the
 * location sheet asks for the foreground permission (spec §32, on demand)
 * and switches the search to the `nearby` tab over the resulting fix —
 * a pill shows the mode and clears it. The city chip still owns the
 * profile city (the field For You ranks by and Settings also owns).
 *
 * After an explicit apply (submit, a recent, a category, the location fix)
 * the search box and filters collapse into a summary bar — chips for what
 * is applied, one Clear that resets everything and re-expands, and a tap
 * anywhere else that re-opens the input. Never collapsed on blur: blur
 * would unmount the recents row and dropdown before their press lands.
 */
const RECENTS_KEY = "poster.explore.recents";
const RECENTS_MAX = 5;
const SEARCH_DEBOUNCE_MS = 350;

type Status = "loading" | "ready" | "error";
type Mode = "reset" | "refresh" | "more";

function mergeItems(prev: FeedItem[], next: FeedItem[]): FeedItem[] {
  const seen = new Set(prev.map((item) => item.id));
  return [...prev, ...next.filter((item) => !seen.has(item.id))];
}

export default function ExploreScreen() {
  const { palette, styles } = useStyles();
  const categories = useCategories();
  const { user } = useAuth();
  // Home's search bar pushes with focus=1 so the keyboard opens on arrival.
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const [query, setQuery] = useState("");
  const [deferred, setDeferred] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [city, setCity] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Set by "Use my location" only — state (not a ref) so the re-run picks
  // it up; never requested on mount.
  const [nearbyFix, setNearbyFix] = useState<{ lat: number; lng: number } | null>(null);
  // Search box + filters visibility; collapses after an explicit apply so
  // the results get the screen, summary bar brings it back.
  const [filtersOpen, setFiltersOpen] = useState(true);
  // Keyboard on arrival (focus=1 from the home header) and on every
  // re-expand — the input only ever mounts with this true.
  const [focusInput, setFocusInput] = useState(focus === "1");

  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const cursorRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const moreInFlight = useRef(false);
  const recentsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Recents persist in AsyncStorage; the load is a nested async IIFE so the
  // setStates stay out of the effect body. Storage blocked or empty —
  // recents simply start fresh.
  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(RECENTS_KEY);
        if (!mountedRef.current) return;
        const list: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          setRecents(
            list
              .filter((item): item is string => typeof item === "string")
              .slice(0, RECENTS_MAX),
          );
        }
      } catch {
        // Recents are a nicety — search works without them.
      }
    })();
  }, []);

  // The viewer's own city for the location chip — same row the sheet edits.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void supabase
      .from("profiles")
      .select("city")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setCity(data?.city ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // The input settles into `deferred` after the debounce; the timer
  // callback owns the setState so it stays out of the effect body.
  useEffect(() => {
    const t = setTimeout(() => {
      setDeferred(query.trim().slice(0, 80));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  const run = useCallback(
    async (mode: Mode) => {
      const requestId = ++requestRef.current;
      try {
        const page = await loadFeedPage({
          // With a device fix the search runs over `nearby`, the same
          // server query the home Nearby tab uses; otherwise latest.
          tab: nearbyFix ? "nearby" : "latest",
          cursor: mode === "more" ? cursorRef.current : null,
          q: deferred || undefined,
          cat: cat ?? undefined,
          lat: nearbyFix?.lat,
          lng: nearbyFix?.lng,
        });
        if (requestId !== requestRef.current) return;
        cursorRef.current = page.nextCursor;
        setHasMore(page.nextCursor !== null);
        setItems((prev) => (mode === "more" ? mergeItems(prev, page.items) : page.items));
        setStatus("ready");
        // A finished search remembers itself (§63): resets only, so
        // pagination does not re-stash; the mirror ref keeps the list
        // without re-creating this callback.
        if (mode === "reset" && deferred) {
          const next = [
            deferred,
            ...recentsRef.current.filter((item) => item !== deferred),
          ].slice(0, RECENTS_MAX);
          recentsRef.current = next;
          setRecents(next);
          void AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next)).catch(
            () => {},
          );
        }
      } catch (cause) {
        if (requestId !== requestRef.current) return;
        setError(plainError(cause, "Could not load the results."));
        setStatus("error");
      } finally {
        setRefreshing(false);
        setLoadingMore(false);
        moreInFlight.current = false;
      }
    },
    [deferred, cat, nearbyFix],
  );

  // Debounced trigger (§63): every filter change re-runs the search after
  // the delay; the timer callback owns the call.
  useEffect(() => {
    const t = setTimeout(() => {
      void run("reset");
    }, deferred ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
  }, [deferred, cat, run]);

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

  // "Use my location" from the sheet: one permission prompt, one fix, then
  // the search re-runs over `nearby` (the run callback's dependency). A
  // refusal never re-runs anything — the current results stay put.
  async function onUseLocation() {
    const fix = await requestDeviceFix();
    if (!fix.ok) {
      Alert.alert(
        "Location unavailable",
        fix.reason === "denied"
          ? "Location permission is off. Allow it in your phone's settings to search near you."
          : fix.reason === "blocked"
            ? "Location access is blocked for this app. Turn it on in your phone's settings to search near you."
            : "We could not get your current location. Try again somewhere with a clear view of the sky.",
      );
      return;
    }
    setNearbyFix({ lat: fix.lat, lng: fix.lng });
    Keyboard.dismiss();
    setFiltersOpen(false);
  }

  function pickRecent(recent: string) {
    setQuery(recent);
    Keyboard.dismiss();
    setFiltersOpen(false);
  }

  function clearRecents() {
    recentsRef.current = [];
    setRecents([]);
    void AsyncStorage.removeItem(RECENTS_KEY).catch(() => {});
  }

  // Submit: dismiss the keyboard and collapse — but only when something is
  // actually applied; an empty submit just closes the keyboard.
  function applySearch() {
    Keyboard.dismiss();
    setCatOpen(false);
    if (query.trim() || cat || nearbyFix) setFiltersOpen(false);
  }

  // Every filter-clear resets the query too (the debounce effect re-runs
  // the search) and re-expands so the empty input is ready to type in.
  function clearFilters() {
    setQuery("");
    setDeferred("");
    setCat(null);
    setCatOpen(false);
    setNearbyFix(null);
    setFiltersOpen(true);
  }

  const showRecents = query === "" && recents.length > 0;
  const catCategory =
    (cat ? categories.find((category) => category.slug === cat) : null) ?? null;

  function chooseCategory(slug: string | null) {
    setCat(slug);
    setCatOpen(false);
    // Picking "All categories" with nothing else applied stays open.
    if (slug || query.trim() || nearbyFix) setFiltersOpen(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.wordmark}>Explore</Text>
          <View style={styles.titleActions}>
            {/* The city switcher moved here from the home header (spec §63);
                it also stands in for the removed Map button. */}
            <Pressable
              onPress={() => setSheetOpen(true)}
              style={styles.locationChip}
              accessibilityRole="button"
              accessibilityLabel={`Location: ${city ?? "set your city"}`}
            >
              <Ionicons name="location-sharp" size={14} color={palette.crimson} />
              <Text style={styles.locationText} numberOfLines={1}>
                {city ?? "Set city"}
              </Text>
              <Ionicons name="chevron-down" size={13} color={palette.stone} />
            </Pressable>
          </View>
        </View>
        {filtersOpen ? (
          <>
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={applySearch}
              placeholder="Search notices, places, people"
              placeholderTextColor={palette.stone}
              style={styles.input}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              autoFocus={focusInput}
              accessibilityLabel="Search posters"
            />
            {showRecents ? (
              <View style={styles.recentRow}>
                <Text style={styles.recentLabel}>Recent</Text>
                <View style={styles.recentChips}>
                  {recents.map((recent) => (
                    <Pressable
                      key={recent}
                      onPress={() => pickRecent(recent)}
                      style={styles.recentChip}
                      accessibilityRole="button"
                    >
                      <Text style={styles.recentChipText} numberOfLines={1}>
                        {recent}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable onPress={clearRecents} accessibilityRole="button">
                  <Text style={styles.clearText}>Clear</Text>
                </Pressable>
              </View>
            ) : null}
            {categories.length > 0 ? (
              <View>
                <Pressable
                  onPress={() => setCatOpen((open) => !open)}
                  style={styles.dropdownTrigger}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: catOpen }}
                >
                  <CategoryIcon
                    name={catCategory?.icon}
                    size={14}
                    color={catCategory ? palette.ink : palette.stone}
                  />
                  <Text
                    style={[
                      styles.dropdownText,
                      catCategory && styles.dropdownTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {catCategory?.name ?? "All categories"}
                  </Text>
                  <Ionicons
                    name={catOpen ? "chevron-up" : "chevron-down"}
                    size={14}
                    color={palette.stone}
                  />
                </Pressable>
                {catOpen ? (
                  <View style={styles.dropdown}>
                    <ScrollView
                      style={styles.dropdownScroll}
                      showsVerticalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                    >
                      <Pressable
                        onPress={() => chooseCategory(null)}
                        style={[
                          styles.dropdownRow,
                          cat === null && styles.dropdownRowActive,
                        ]}
                        accessibilityRole="button"
                      >
                        <Ionicons
                          name="apps-outline"
                          size={14}
                          color={palette.stone}
                        />
                        <Text
                          style={[
                            styles.dropdownRowText,
                            cat === null && styles.dropdownRowTextActive,
                          ]}
                        >
                          All categories
                        </Text>
                      </Pressable>
                      {categories.map((category) => {
                        const active = cat === category.slug;
                        return (
                          <Pressable
                            key={category.slug}
                            onPress={() => chooseCategory(category.slug)}
                            style={[
                              styles.dropdownRow,
                              active && styles.dropdownRowActive,
                            ]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                          >
                            <CategoryIcon
                              name={category.icon}
                              size={14}
                              color={active ? palette.ink : palette.stone}
                            />
                            <Text
                              style={[
                                styles.dropdownRowText,
                                active && styles.dropdownRowTextActive,
                              ]}
                            >
                              {category.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            ) : null}
            {nearbyFix ? (
              <Pressable
                onPress={() => setNearbyFix(null)}
                style={styles.nearbyPill}
                accessibilityRole="button"
                accessibilityLabel="Searching near you. Clear to search everywhere."
              >
                <Ionicons name="navigate" size={13} color={palette.crimson} />
                <Text style={styles.nearbyText}>Posts near you</Text>
                <Text style={styles.nearbyClear}>Clear</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          // Collapsed: one bar carries what is applied. Tapping it (or the
          // Clear inside it, which resets first) brings the input back.
          <Pressable
            onPress={() => {
              setFiltersOpen(true);
              setFocusInput(true);
            }}
            style={styles.summaryBar}
            accessibilityRole="button"
            accessibilityLabel="Show search and filters"
          >
            <Ionicons name="search" size={16} color={palette.stone} />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.summaryChips}
            >
              {query.trim() ? (
                <View style={styles.summaryChip}>
                  <Text style={styles.summaryChipText} numberOfLines={1}>
                    {query.trim()}
                  </Text>
                </View>
              ) : null}
              {catCategory ? (
                <View style={styles.summaryChip}>
                  <CategoryIcon
                    name={catCategory.icon}
                    size={12}
                    color={palette.ink}
                  />
                  <Text style={styles.summaryChipText} numberOfLines={1}>
                    {catCategory.name}
                  </Text>
                </View>
              ) : null}
              {nearbyFix ? (
                <View style={styles.summaryChip}>
                  <Ionicons name="navigate" size={12} color={palette.crimson} />
                  <Text style={styles.summaryChipText} numberOfLines={1}>
                    Posts near you
                  </Text>
                </View>
              ) : null}
            </ScrollView>
            <Pressable
              onPress={clearFilters}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search and filters"
            >
              <Text style={styles.clearText}>Clear</Text>
            </Pressable>
          </Pressable>
        )}
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <PosterCard item={item} />}
        contentContainerStyle={
          status === "ready" && items.length === 0
            ? styles.emptyContent
            : styles.listContent
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.stone}
          />
        }
        onEndReachedThreshold={0.5}
        onEndReached={onEndReached}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.stateBox}>
            {status === "loading" ? (
              <ActivityIndicator size="large" color={palette.inkSoft} />
            ) : status === "error" ? (
              <>
                <Text style={styles.stateText}>
                  {error ?? "Something went wrong."}
                </Text>
                <Pressable onPress={onRetry} style={styles.retry}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <Text style={styles.stateText}>
                {deferred
                  ? `No notices match “${deferred}”.`
                  : cat
                    ? "No notices in this category yet."
                    : nearbyFix
                      ? "Nothing posted near you yet."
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

      <LocationSheet
        key={sheetOpen ? "open" : "closed"}
        visible={sheetOpen}
        initialCity={city}
        onClose={() => setSheetOpen(false)}
        onCitySaved={(next) => setCity(next || null)}
        onUseLocation={() => void onUseLocation()}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    header: {
      backgroundColor: palette.card,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
      gap: 10,
    },
    wordmark: { fontSize: 24, fontWeight: "800", color: palette.ink },
    titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    titleActions: { flexDirection: "row", alignItems: "center", gap: 8 },
    locationChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      maxWidth: 150,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    locationText: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.ink,
      flexShrink: 1,
    },
    input: {
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      color: palette.ink,
    },
    // Collapsed header: a single tappable bar showing what is applied.
    summaryBar: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 10,
      paddingHorizontal: 12,
      minHeight: 40,
    },
    summaryChips: { flexDirection: "row", alignItems: "center", gap: 6 },
    summaryChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
      maxWidth: 160,
    },
    summaryChipText: {
      fontSize: 12,
      fontWeight: "700",
      color: palette.ink,
      flexShrink: 1,
    },
    recentRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    recentLabel: { fontSize: 12, fontWeight: "700", color: palette.stone },
    recentChips: { flexDirection: "row", flexWrap: "wrap", gap: 6, flex: 1 },
    recentChip: {
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
      maxWidth: 160,
    },
    recentChipText: { fontSize: 12, color: palette.inkSoft },
    clearText: { fontSize: 12, fontWeight: "600", color: palette.crimson },
    dropdownTrigger: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    dropdownText: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    dropdownTextActive: { color: palette.ink, fontWeight: "700" },
    nearbyPill: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.crimson,
    },
    nearbyText: { fontSize: 13, fontWeight: "700", color: palette.ink },
    nearbyClear: { fontSize: 13, fontWeight: "600", color: palette.crimson },
    dropdown: {
      marginTop: 6,
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.card,
      overflow: "hidden",
    },
    dropdownScroll: { maxHeight: 260 },
    dropdownRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    dropdownRowActive: { backgroundColor: palette.wall },
    dropdownRowText: { fontSize: 14, color: palette.inkSoft, fontWeight: "600" },
    dropdownRowTextActive: { color: palette.ink, fontWeight: "700" },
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
