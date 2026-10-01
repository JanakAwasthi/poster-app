import Constants from "expo-constants";
import { GoogleMaps } from "expo-maps";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { FeedItem } from "@/lib/feed";
import { compactCount, placeLabel, relativeTime } from "@/lib/format";
import { useCategories } from "@app/lib/use-categories";
import { requestDeviceFix, type DeviceFix } from "@app/lib/location";
import { loadFeedPage } from "@app/lib/feed-client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Map (spec §54/§108): a first-class native map. Google Maps via expo-maps;
 * `nearby_posters` supplies distance-ordered, redacted rows (§35) through
 * the same client-side feed port — no second location query system. The
 * device fix is requested on demand (§32), only when the user opens the
 * tab, never on launch; denied, blocked and unavailable surface as notices.
 *
 * Markers cluster in memory: grid cells sized by the camera zoom collapse
 * dense areas into counted markers until the camera zooms in. A marker
 * click opens the poster preview; the preview opens the detail screen.
 */
const SEARCH_DEBOUNCE_MS = 350;
/** Map rests on the capital until a fix arrives. */
const DEFAULT_CENTER = { latitude: 27.7172, longitude: 85.324 };

const mapsApiKey =
  (
    Constants.expoConfig?.android as
      | { config?: { googleMaps?: { apiKey?: string } } }
      | undefined
  )?.config?.googleMaps?.apiKey?.trim() ?? "";
const mapsEnabled = mapsApiKey.length > 0;

/**
 * Nearby rows are full poster rows (the RPC returns `PostersRow[]`), so
 * they carry coordinates at runtime even though the shared `FeedItem`
 * type omits them — this only re-asserts that fact, the same way the web
 * re-asserts `RawRow`.
 */
type MapRow = FeedItem & { lat: number | null; lng: number | null };

type MapStatus =
  | "locating"
  | "loading"
  | "ready"
  | "error"
  | "denied"
  | "blocked"
  | "unavailable";

type Cluster = {
  key: string;
  lat: number;
  lng: number;
  count: number;
  ids: string[];
  title: string;
  place: string;
};

/** Grid-cell size shrinks as the camera zooms in; clusters follow. */
function cellForZoom(zoom: number): number {
  if (zoom >= 14) return 0.002;
  if (zoom >= 12) return 0.01;
  return 0.05;
}

function clusterRows(rows: MapRow[], cell: number): Cluster[] {
  const cells = new Map<
    string,
    { sumLat: number; sumLng: number; count: number; ids: string[]; row: FeedItem }
  >();
  for (const row of rows) {
    if (typeof row.lat !== "number" || typeof row.lng !== "number") continue;
    const key = `${Math.round(row.lat / cell)}:${Math.round(row.lng / cell)}`;
    const entry = cells.get(key);
    if (entry) {
      entry.sumLat += row.lat;
      entry.sumLng += row.lng;
      entry.count += 1;
      entry.ids.push(row.id);
    } else {
      cells.set(key, {
        sumLat: row.lat,
        sumLng: row.lng,
        count: 1,
        ids: [row.id],
        row,
      });
    }
  }
  return [...cells.entries()].map(([key, entry]) => ({
    key,
    lat: entry.sumLat / entry.count,
    lng: entry.sumLng / entry.count,
    count: entry.count,
    ids: entry.ids,
    title:
      entry.count === 1
        ? entry.row.title
        : `${entry.count} notices`,
    place:
      entry.count === 1
        ? placeLabel([
            entry.row.location_label,
            entry.row.municipality ?? entry.row.city,
          ]) ?? ""
        : "Tap to zoom in",
  }));
}

export default function MapScreen() {
  const { palette, styles } = useStyles();
  const categories = useCategories();
  const [query, setQuery] = useState("");
  const [deferred, setDeferred] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [status, setStatus] = useState<MapStatus>("locating");
  const [fix, setFix] = useState<DeviceFix | null>(null);
  const [rows, setRows] = useState<MapRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  const mapRef = useRef<GoogleMaps.MapView | null>(null);
  const zoomRef = useRef(11);
  const fixRef = useRef<DeviceFix | null>(null);
  const [cell, setCell] = useState(0.05);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Search input settles into `deferred` after the debounce; the timer
  // callback owns the setState so it stays out of the effect body.
  useEffect(() => {
    const t = setTimeout(() => {
      setDeferred(query.trim().slice(0, 80));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(async () => {
    const snapshot = {
      status: "locating" as MapStatus,
      fix: null as DeviceFix | null,
      rows: [] as MapRow[],
    };
    let located = fixRef.current;
    if (located === null) {
      located = await requestDeviceFix();
      fixRef.current = located;
    }
    snapshot.fix = located;
    if (located.ok) {
      snapshot.status = "loading";
      try {
        const page = await loadFeedPage({
          tab: "nearby",
          lat: located.lat,
          lng: located.lng,
          q: deferred || undefined,
          cat: cat ?? undefined,
        });
        snapshot.rows = page.items as MapRow[];
        snapshot.status = "ready";
      } catch {
        snapshot.status = "error";
      }
    } else {
      snapshot.status = located.reason;
    }
    if (!mountedRef.current) return;
    setFix(snapshot.fix);
    setRows(snapshot.rows);
    setStatus(snapshot.status);
  }, [deferred, cat]);

  // First load, and every filter change.
  useEffect(() => {
    if (!mapsEnabled) return;
    void load();
  }, [load]);

  function onRetry() {
    // A denied/blocked retry re-asks; an error retry re-locates quietly.
    fixRef.current = null;
    setStatus("locating");
    void load();
  }

  const clusters = useMemo(() => clusterRows(rows, cell), [rows, cell]);
  const markers = useMemo<GoogleMaps.Marker[]>(
    () =>
      clusters.map((cluster) => ({
        id: cluster.count === 1 ? cluster.ids[0] : `cluster:${cluster.key}`,
        coordinates: { latitude: cluster.lat, longitude: cluster.lng },
        title: cluster.title,
        snippet: cluster.place,
        showCallout: false,
      })),
    [clusters],
  );
  const selectedRow = useMemo(
    () => rows.find((row) => row.id === selected) ?? null,
    [rows, selected],
  );

  const cameraPosition =
    fix?.ok === true
      ? { coordinates: { latitude: fix.lat, longitude: fix.lng }, zoom: 11 }
      : { coordinates: DEFAULT_CENTER, zoom: 11 };

  function onMarkerClick(event: GoogleMaps.Marker) {
    const id = event.id ?? null;
    if (id === null) return;
    if (id.startsWith("cluster:")) {
      const cluster = clusters.find((entry) => `cluster:${entry.key}` === id);
      if (!cluster) return;
      mapRef.current?.setCameraPosition({
        coordinates: { latitude: cluster.lat, longitude: cluster.lng },
        zoom: Math.min(17, zoomRef.current + 2),
        duration: 300,
      });
      return;
    }
    setSelected(id);
  }

  const statusLine =
    status === "denied"
      ? "Location permission is off, so Nearby cannot load."
      : status === "blocked"
        ? "Location permission is blocked for Poster — enable it in Android Settings to load Nearby."
        : status === "unavailable"
          ? "Your location is unavailable, so the Nearby wall cannot load."
          : status === "error"
            ? "Could not load nearby posters."
            : null;

  if (!mapsEnabled) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.disabledWrap}>
          <Text style={styles.previewTitle}>Map is unavailable</Text>
          <Text style={styles.disabledBody}>
            Google Maps is not configured for this build yet. Nearby posters
            are still available from the home feed.
          </Text>
          <Pressable
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/");
              }
            }}
            style={styles.previewBtn}
            accessibilityRole="button"
          >
            <Text style={styles.previewBtnText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.stage}>
        <GoogleMaps.View
          ref={mapRef}
          style={styles.map}
          cameraPosition={cameraPosition}
          markers={markers}
          properties={{ isMyLocationEnabled: fix?.ok === true }}
          colorScheme={GoogleMaps.MapColorScheme.LIGHT}
          onMarkerClick={onMarkerClick}
          onMapClick={() => setSelected(null)}
          onCameraMove={(event) => {
            zoomRef.current = event.zoom;
            const next = cellForZoom(event.zoom);
            setCell((current) => (current === next ? current : next));
          }}
        />

        <View style={styles.overlayTop} pointerEvents="box-none">
          <View style={styles.searchCard}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search nearby notices"
              placeholderTextColor={palette.stone}
              style={styles.input}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Search nearby posters"
            />
            {categories.length > 0 ? (
              <View style={styles.chips}>
                {categories.map((category) => {
                  const active = cat === category.slug;
                  return (
                    <Pressable
                      key={category.slug}
                      onPress={() => setCat(active ? null : category.slug)}
                      style={[styles.chip, active && styles.chipActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text
                        style={[styles.chipText, active && styles.chipTextActive]}
                      >
                        {category.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
          {statusLine !== null ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>{statusLine}</Text>
              {status === "loading" || status === "locating" ? (
                <ActivityIndicator color={palette.inkSoft} />
              ) : (
                <Pressable
                  onPress={
                    status === "blocked"
                      ? () => void Linking.openSettings()
                      : onRetry
                  }
                  style={styles.bannerBtn}
                >
                  <Text style={styles.bannerBtnText}>
                    {status === "blocked" ? "Open settings" : "Try again"}
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}
        </View>

        {selectedRow ? (
          <View style={styles.preview}>
            <Text style={styles.previewTitle} numberOfLines={2}>
              {selectedRow.title}
            </Text>
            <Text style={styles.previewMeta}>
              {placeLabel([
                selectedRow.location_label,
                selectedRow.municipality ?? selectedRow.city,
              ]) ?? "Somewhere in Nepal"}
              {" · "}
              {relativeTime(selectedRow.created_at)}
            </Text>
            <View style={styles.previewRow}>
              <Text style={styles.previewCounts}>
                {compactCount(selectedRow.like_count)} likes ·{" "}
                {compactCount(selectedRow.comment_count)} comments
              </Text>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/poster/[id]",
                    params: { id: selectedRow.id },
                  })
                }
                style={styles.previewBtn}
              >
                <Text style={styles.previewBtnText}>Open detail</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    stage: { flex: 1 },
    map: { flex: 1 },
    disabledWrap: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
      gap: 10,
    },
    disabledBody: {
      fontSize: 14,
      color: palette.stone,
      textAlign: "center",
      maxWidth: 320,
    },
    overlayTop: {
      position: "absolute",
      top: 12,
      right: 16,
      left: 16,
      gap: 8,
    },
    searchCard: {
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 12,
      padding: 10,
      gap: 8,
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
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    chip: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
      backgroundColor: palette.wall,
    },
    chipActive: { backgroundColor: palette.board, borderColor: palette.board },
    chipText: { fontSize: 12, fontWeight: "600", color: palette.inkSoft },
    chipTextActive: { color: "#ffffff" },
    banner: {
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 12,
      padding: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    bannerText: { flex: 1, fontSize: 13, color: palette.stone },
    bannerBtn: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    bannerBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },
    preview: {
      position: "absolute",
      bottom: 16,
      right: 16,
      left: 16,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 14,
      padding: 14,
      gap: 6,
    },
    previewTitle: { fontSize: 16, fontWeight: "700", color: palette.ink },
    previewMeta: { fontSize: 12, color: palette.stone },
    previewRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 4,
    },
    previewCounts: { fontSize: 13, color: palette.inkSoft },
    previewBtn: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    previewBtnText: { color: "#ffffff", fontSize: 13, fontWeight: "600" },
  }),
);
