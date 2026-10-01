import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { FeedTab } from "@/lib/feed";
import { FeedList } from "@app/components/feed-list";
import { NotificationBell } from "@app/components/notification-bell";
import { useAuth } from "@app/lib/auth-context";
import { requestDeviceFix, type DeviceFix } from "@app/lib/location";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * The wall. Tab switch, pull-to-refresh and keyset infinite scroll over the
 * client-side port of the web feed — same rows, cursors and ranking as
 * `poster/src/lib/actions/feed.ts`.
 *
 * The default filter is *none*: `tab` starts null (no pill active) and the
 * wall shows Latest under the shuffled, follows-first presentation — random
 * on every refresh, followed creators' notices on top, like Facebook's feed.
 * Tapping the active pill deselects back to the default wall; any other pill
 * pins its own (unshuffled) tab.
 *
 * Header: the Poster title + search + bell stay pinned at the top; the
 * filter ribbon (Latest/Trending/Nearby/For You) collapses upward while
 * scrolling down and slides back in on scroll-up or at the top — a pure
 * Animated height/opacity driven by the list's raw scroll events, no
 * re-renders. City no longer has a pill here — it lives on Explore's
 * location chip and in Settings (Location), and returning to this screen
 * re-checks `profiles.city`, remounting For You only when it actually
 * changed. Saved/Liked moved to Profile as pushed screens over the same
 * queries.
 *
 * `nearby` asks for a device fix on demand (§32) — only when the user
 * chooses the tab, never on launch. The fix is kept in a ref so refreshes
 * and pagination reuse it without re-prompting; denied/blocked/unavailable
 * surface as notices (web collapses every failure to one "unavailable"
 * state — mobile splits permission-off from fix-failed, per §32).
 */
const TABS: { key: FeedTab; label: string }[] = [
  { key: "latest", label: "Latest" },
  { key: "trending", label: "Trending" },
  { key: "nearby", label: "Nearby" },
  { key: "foryou", label: "For You" },
];

/** Ribbon track height: pill (14px padding + ~16px line) plus slack. */
const RIBBON_HEIGHT = 32;
/** Scroll deltas smaller than this are treated as jitter. */
const SCROLL_DEADZONE = 6;

export default function HomeScreen() {
  const { user } = useAuth();
  const { styles } = useStyles();
  const [tab, setTab] = useState<FeedTab | null>(null);
  const [fix, setFix] = useState<DeviceFix | null>(null);
  const [geo, setGeo] = useState<"ok" | "denied" | "blocked" | "unavailable" | null>(
    null,
  );
  const [locating, setLocating] = useState(false);
  const [cityVersion, setCityVersion] = useState(0);

  const fixRef = useRef<DeviceFix | null>(null);
  const locatingRef = useRef(false);
  // The last profile city we saw — focus re-reads it and bumps the feed
  // version only when the value actually changed.
  const cityRef = useRef<string | null>(null);
  const cityLoadedRef = useRef(false);

  // Ribbon collapse: 1 = shown, 0 = hidden. Driven purely by scroll
  // direction through Animated (JS driver — height needs it), so scrolling
  // never re-renders the header. Lazy useState keeps a stable Animated.Value
  // without reading a ref during render (react-hooks/refs).
  const [ribbon] = useState(() => new Animated.Value(1));
  const ribbonAnim = useRef<Animated.CompositeAnimation | null>(null);
  const ribbonHiddenRef = useRef(false);
  const lastYRef = useRef(0);

  function setRibbonHidden(hidden: boolean) {
    if (ribbonHiddenRef.current === hidden) return;
    ribbonHiddenRef.current = hidden;
    ribbonAnim.current?.stop();
    ribbonAnim.current = Animated.timing(ribbon, {
      toValue: hidden ? 0 : 1,
      duration: 160,
      useNativeDriver: false,
    });
    ribbonAnim.current.start();
  }

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = event.nativeEvent.contentOffset.y;
    const dy = y - lastYRef.current;
    lastYRef.current = y;
    if (y <= 4) {
      setRibbonHidden(false);
      return;
    }
    if (dy > SCROLL_DEADZONE) setRibbonHidden(true);
    else if (dy < -SCROLL_DEADZONE) setRibbonHidden(false);
  }

  // The viewer's own city (the same row Explore's sheet and web settings
  // edit), re-checked every time the wall regains focus so a change made
  // elsewhere remounts For You immediately instead of waiting for a restart.
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let cancelled = false;
      void supabase
        .from("profiles")
        .select("city")
        .eq("id", user.id)
        .maybeSingle()
        .then(({ data }) => {
          if (cancelled) return;
          const next = data?.city ?? null;
          const first = !cityLoadedRef.current;
          const changed = cityRef.current !== next;
          cityLoadedRef.current = true;
          cityRef.current = next;
          if (!first && changed) {
            setCityVersion((n) => n + 1);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [user]),
  );

  // §32: the fix is requested exactly when the user chooses Nearby — a tap,
  // never on launch. It lives up here so it survives the FeedList remount a
  // tab switch performs, and refreshes and pagination reuse it without
  // re-prompting. Denied (canAskAgain) can be retried; blocked (permanently
  // denied) needs the OS settings screen; GPS disabled, timeout and network
  // failure all collapse to `unavailable`.
  async function ensureFix() {
    if (fixRef.current !== null || locatingRef.current) return;
    locatingRef.current = true;
    setLocating(true);
    const located = await requestDeviceFix();
    locatingRef.current = false;
    fixRef.current = located;
    setFix(located);
    setGeo(located.ok ? "ok" : located.reason);
    setLocating(false);
  }

  function chooseTab(key: FeedTab) {
    // Tap the active pill to deselect back to the default (shuffled) wall.
    const next = tab === key ? null : key;
    setTab(next);
    if (next === "nearby") void ensureFix();
  }

  function retryFix() {
    fixRef.current = null;
    setFix(null);
    setGeo(null);
    void ensureFix();
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.wordmark}>Poster</Text>
          <View style={styles.titleActions}>
            <Pressable
              onPress={() =>
                router.push({ pathname: "/explore", params: { focus: "1" } })
              }
              style={styles.searchButton}
              accessibilityRole="search"
              accessibilityLabel="Search"
            >
              <Ionicons name="search" size={18} color={styles.searchIcon.color} />
            </Pressable>
            <NotificationBell />
          </View>
        </View>

        <Animated.View
          style={[
            styles.ribbonWrap,
            {
              height: ribbon.interpolate({
                inputRange: [0, 1],
                outputRange: [0, RIBBON_HEIGHT],
              }),
              opacity: ribbon,
            },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}
            style={styles.ribbonScroll}
          >
            {TABS.map(({ key, label }) => {
              const active = key === tab;
              return (
                <Pressable
                  key={key}
                  onPress={() => chooseTab(key)}
                  style={[styles.tab, active && styles.tabActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>

      <FeedList
        key={`${tab ?? "default"}:${cityVersion}`}
        tab={tab}
        fix={fix}
        geo={geo}
        locating={locating}
        onRetryFix={retryFix}
        onScroll={handleScroll}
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
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
    },
    ribbonWrap: { marginTop: 10, overflow: "hidden" },
    ribbonScroll: { height: RIBBON_HEIGHT },
    titleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    wordmark: { fontSize: 24, fontWeight: "800", color: palette.ink },
    titleActions: { flexDirection: "row", alignItems: "center", gap: 10 },
    searchButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.wall,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    searchIcon: { color: palette.stone },
    tabs: { gap: 8, paddingRight: 8 },
    tab: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    tabActive: { backgroundColor: palette.board, borderColor: palette.board },
    tabLabel: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    tabLabelActive: { color: "#ffffff" },
  }),
);
