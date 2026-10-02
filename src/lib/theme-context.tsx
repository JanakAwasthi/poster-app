import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, useColorScheme } from "react-native";

import { useAuth } from "@app/lib/auth-context";
import { supabase } from "@app/lib/supabase/client";
import { darkPalette, fonts, lightPalette, type Palette } from "@app/lib/theme";

export { fonts } from "@app/lib/theme";

/**
 * Runtime theme (spec §79): light / dark / system, mirrored from the web's
 * `user_preferences.theme` column (`theme_pref`). The resolved scheme drives
 * the palette handed to every screen; "system" follows the OS setting live.
 * New installs default to dark; any stored choice (local or server) still wins.
 *
 * Persistence: the choice is written to AsyncStorage (instant, survives
 * relaunch, works signed-out) and to `user_preferences.theme` when signed in
 * (server copy wins on next launch so the preference follows the account —
 * the web reads the same column).
 */
export type ThemePref = "light" | "dark" | "system";
export type ThemeScheme = "light" | "dark";

const STORAGE_KEY = "poster.theme";

type ThemeState = {
  palette: Palette;
  scheme: ThemeScheme;
  pref: ThemePref;
  setPref: (next: ThemePref) => void;
};

const ThemeContext = createContext<ThemeState | null>(null);

function isThemePref(value: unknown): value is ThemePref {
  return value === "light" || value === "dark" || value === "system";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const systemScheme = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>("dark");
  const userId = user?.id ?? null;

  // Local cache first so the right palette paints before any network hop.
  useEffect(() => {
    void (async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (isThemePref(raw)) setPrefState(raw);
    })();
  }, []);

  // The signed-in account's copy then wins (settings can differ per device).
  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const { data } = await supabase
        .from("user_preferences")
        .select("theme")
        .eq("user_id", userId)
        .maybeSingle();
      if (data && isThemePref(data.theme)) {
        setPrefState((prev) => (prev === data.theme ? prev : data.theme));
      }
    })();
  }, [userId]);

  const setPref = useCallback(
    (next: ThemePref) => {
      setPrefState(next);
      void AsyncStorage.setItem(STORAGE_KEY, next);
      if (userId) {
        // Best-effort sync — the local cache already carries the choice.
        // Awaited inside the IIFE: a bare builder is lazy and would never
        // reach the network; the RPC-style upsert never rejects anyway.
        void (async () => {
          await supabase
            .from("user_preferences")
            .upsert({ user_id: userId, theme: next }, { onConflict: "user_id" });
        })();
      }
    },
    [userId],
  );

  const scheme: ThemeScheme =
    pref === "system" ? (systemScheme === "dark" ? "dark" : "light") : pref;

  const value = useMemo<ThemeState>(
    () => ({
      palette: scheme === "dark" ? darkPalette : lightPalette,
      scheme,
      pref,
      setPref,
    }),
    [scheme, pref, setPref],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used within ThemeProvider");
  return value;
}

/** The active palette. Same object identity while the scheme is unchanged. */
export function usePalette(): Palette {
  return useTheme().palette;
}

/**
 * Applies the bundled body font (spec §80) to every style that does not
 * declare its own `fontFamily`, so all screens pick up Mukta without
 * per-file edits. Styles that already set `fontFamily` (display-font spots
 * such as wordmarks) keep theirs. This runs on the factory result before it
 * is cached: RN's `StyleSheet.create` freezes styles in dev, so fonts cannot
 * be injected afterwards.
 */
function withBodyFont<T extends StyleSheet.NamedStyles<T>>(styles: T): T {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(styles)) {
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      !("fontFamily" in value)
    ) {
      next[key] = { ...value, fontFamily: fonts.sans };
    } else {
      next[key] = value;
    }
  }
  return next as T;
}

/**
 * Styles keyed to the active palette:
 *
 * ```ts
 * const useStyles = makeStyles((palette) => StyleSheet.create({ ... }));
 * function Screen() {
 *   const { palette, styles } = useStyles(); // both in one call
 * }
 * ```
 *
 * The factory result is cached per palette object, so re-renders with an
 * unchanged scheme never rebuild the StyleSheet (RN StyleSheet.create is
 * not free). Components that only need `styles` can destructure just that.
 */
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(
  factory: (palette: Palette) => T,
): () => { palette: Palette; styles: T } {
  return function useStyles(): { palette: Palette; styles: T } {
    const palette = usePalette();
    const cache = useRef<{ palette: Palette; styles: T } | null>(null);
    if (cache.current === null || cache.current.palette !== palette) {
      cache.current = { palette, styles: withBodyFont(factory(palette)) };
    }
    return { palette, styles: cache.current.styles };
  };
}
