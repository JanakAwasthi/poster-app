/**
 * The web app's theme tokens (`poster/src/app/globals.css`), mirrored as
 * literals so the app matches Poster's brand without shipping CSS vars.
 * Keep in sync when the web palette changes.
 *
 * Screens must not import a palette constant — theme changes at runtime
 * (light/dark/system, spec §79), so components read the active palette
 * through `usePalette()` / `useStyles()` from `@app/lib/theme-context`.
 */
export type Palette = {
  wall: string;
  card: string;
  ink: string;
  inkSoft: string;
  stone: string;
  line: string;
  crimson: string;
  moss: string;
  amber: string;
  board: string;
};

/** Light tokens (globals.css `:root`). */
export const lightPalette: Palette = {
  wall: "#dcdee2",
  card: "#ffffff",
  ink: "#14161a",
  inkSoft: "#3d434b",
  stone: "#6f757e",
  line: "#c9ccd2",
  crimson: "#e5484d",
  moss: "#0d8a5f",
  amber: "#ffb020",
  board: "#14161a",
};

/** Dark tokens (globals.css `.dark`). */
export const darkPalette: Palette = {
  wall: "#101216",
  card: "#1b1e24",
  ink: "#e9eaec",
  inkSoft: "#b7bcc4",
  stone: "#868d97",
  line: "#2d313a",
  crimson: "#ff6369",
  moss: "#2fce8f",
  amber: "#ffc233",
  board: "#0d0f13",
};

/**
 * Bundled font families (spec §80): `sans` for body text (Mukta, includes
 * Devanagari), `display` for wordmarks/headings (Barlow Condensed). Registered
 * natively through the expo-font config plugin — no network fonts. Android
 * falls back to the system font per glyph for scripts the family lacks
 * (Barlow has no Devanagari), mirroring the web's `font-display` stack.
 */
export const fonts = {
  sans: "Mukta",
  display: "Barlow Condensed",
} as const;
