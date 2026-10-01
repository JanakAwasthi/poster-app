import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@app/lib/auth-context";
import { freshChannel } from "@app/lib/supabase/channels";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Home header bell (spec §47): the web header's unread badge, in the app's
 * right corner. One RLS-scoped count over the same rows the list shows,
 * refetched on realtime INSERT/UPDATE — a tap opens the list screen.
 */
export function NotificationBell() {
  const { palette, styles } = useStyles();
  const { user } = useAuth();
  const [unread, setUnread] = useState(0);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .is("read_at", null);
      if (!mountedRef.current || error) return;
      if (count !== null) setUnread(count);
    } catch {
      // The badge keeps its last value; the list still loads on its own.
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      await run();
    })();
  }, [run, user]);

  useEffect(() => {
    if (!user) return;
    const channel = freshChannel(`notifications:bell:${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void (async () => {
            await run();
          })();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void (async () => {
            await run();
          })();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [run, user]);

  return (
    <Pressable
      onPress={() => router.push("/notifications")}
      style={styles.bell}
      accessibilityRole="button"
      accessibilityLabel={
        unread > 0 ? `Notifications, ${unread} unread` : "Notifications"
      }
    >
      <Ionicons name="notifications" size={22} color={palette.ink} />
      {unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? "99+" : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    bell: {
      minWidth: 36,
      minHeight: 36,
      alignItems: "center",
      justifyContent: "center",
    },
    badge: {
      position: "absolute",
      top: -2,
      right: -6,
      minWidth: 16,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: palette.card,
      backgroundColor: palette.crimson,
      paddingHorizontal: 4,
      paddingVertical: 1,
      alignItems: "center",
    },
    badgeText: { fontSize: 9, fontWeight: "700", color: "#ffffff" },
  }),
);
