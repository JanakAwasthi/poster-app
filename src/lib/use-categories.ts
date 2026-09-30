import { useEffect, useState } from "react";

import type { FeedCategory } from "@/lib/feed";
import { supabase } from "@app/lib/supabase/client";

/**
 * The category rail's source (spec §54/§63): the same ordered select the
 * web wall orders by (`sort_order`). Chips are a filter nicety — the
 * search and the wall still work when this fails.
 */
export function useCategories(): FeedCategory[] {
  const [categories, setCategories] = useState<FeedCategory[]>([]);
  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase
          .from("categories")
          .select("slug, name, icon")
          .order("sort_order");
        setCategories((data ?? []) as unknown as FeedCategory[]);
      } catch {
        // Chips are a nicety — search works without them.
      }
    })();
  }, []);
  return categories;
}
