import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

type IoniconName = ComponentProps<typeof Ionicons>["name"];

/**
 * `categories.icon` stores lucide names as text ("calendar-days") from the
 * 0001 seed — this is the mobile twin of `poster/src/components/category-icon.tsx`
 * mapping the same set onto Ionicons (lucide components cannot render in RN).
 * Unknown names fall back to a tag glyph, mirroring the web's Tag fallback.
 */
const CATEGORY_ICONS: Record<string, IoniconName> = {
  ad: "volume-high",
  briefcase: "briefcase",
  home: "home",
  building: "business",
  "graduation-cap": "school",
  "book-open": "book",
  "calendar-days": "calendar",
  store: "storefront",
  wrench: "construct",
  "shopping-bag": "bag-handle",
  search: "search",
  users: "people",
  megaphone: "megaphone",
  siren: "alarm",
  "badge-percent": "pricetags",
  car: "car",
  utensils: "restaurant",
  trophy: "trophy",
  cpu: "hardware-chip",
  plane: "airplane",
  rocket: "rocket",
  landmark: "globe",
  "heart-handshake": "people-circle",
  newspaper: "newspaper",
  tag: "pricetag",
};

export function categoryIonicon(icon?: string | null): IoniconName {
  return (icon ? CATEGORY_ICONS[icon] : null) ?? "pricetag";
}

export function CategoryIcon({
  name,
  size = 13,
  color,
}: {
  name?: string | null;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={categoryIonicon(name)} size={size} color={color} />;
}
