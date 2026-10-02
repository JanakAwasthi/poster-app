import * as Notifications from "expo-notifications";
import { Stack, useNavigationContainerRef } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AccountDeletionGate } from "@app/components/account-deletion";
import { deletionScheduledFor } from "@app/lib/account-client";
import { AuthProvider, useAuth } from "@app/lib/auth-context";
import {
  notificationDataFromPayload,
  openNotificationTarget,
  registerPushToken,
} from "@app/lib/push";
import { ThemeProvider, useTheme } from "@app/lib/theme-context";

// Foreground presentation (spec §48): banner + list entry + sound — the
// sound must be on, or Android suppresses the heads-up alert. Badges stay
// off: the in-app header badge counts unread rows itself.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <AuthProvider>
          <ThemeProvider>
            <RootNavigator />
          </ThemeProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const { isLoading, session, user } = useAuth();
  const { scheme, palette } = useTheme();

  return (
    <View style={styles.flex}>
      {/* Status-bar tint follows the resolved theme (spec §79). */}
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      {/* A pending recoverable deletion replaces the whole shell — no
          route (not even login) is reachable until it is restored or the
          30-day grace has passed (spec §65). */}
      {!isLoading && session && user && deletionScheduledFor(user) ? (
        <AccountDeletionGate user={user} />
      ) : (
        <Stack>
          <Stack.Protected guard={!!session}>
            <Stack.Screen name="(app)" options={{ headerShown: false }} />
            {/* Detail lives outside the tab navigator so the gallery takes the
                full screen and back pops to wherever the sheet was opened from. */}
            <Stack.Screen name="poster/[id]/index" options={{ headerShown: false }} />
            <Stack.Screen
              name="poster/[id]/comments"
              options={{ presentation: "modal", headerShown: false }}
            />
            {/* The chat thread renders inside the (app) group so the tab bar
                stays reachable; its own header carries the peer. */}
            <Stack.Screen name="messages/[id]" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="login" options={{ headerShown: false }} />
            <Stack.Screen name="signup" options={{ headerShown: false }} />
          </Stack.Protected>
          {/* Email confirmation lands here from either auth state — the deep
              link may arrive before or after the exchange mints a session. */}
          <Stack.Screen name="auth" options={{ headerShown: false }} />
        </Stack>
      )}
      <PushRegistrar />
      {isLoading ? (
        <View style={[styles.loading, { backgroundColor: palette.wall }]}>
          <ActivityIndicator />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Push registration + tap routing (spec §48–49). Renders nothing:
 * - registers this device's Expo token under its own RLS when a user is
 *   signed in (best-effort — never blocks or fails the app); sign-out
 *   removal is wired in the profile screen, where the session still
 *   authorizes the delete;
 * - routes the last notification response exactly once (keyed by the
 *   request id), waiting for the navigation container to be ready before
 *   pushing so a cold-start tap doesn't fall into an unmounted navigator.
 */
function PushRegistrar() {
  const { isLoading, user } = useAuth();
  const container = useNavigationContainerRef();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef<Set<string>>(new Set());
  const userId = user?.id ?? null;

  useEffect(() => {
    if (isLoading || !userId) return;
    void registerPushToken();
  }, [isLoading, userId]);

  useEffect(() => {
    if (isLoading || !userId || !lastResponse) return;
    if (lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
      return;
    }
    const requestId = lastResponse.notification.request.identifier;
    if (handledRef.current.has(requestId)) return;
    handledRef.current.add(requestId);
    const data = notificationDataFromPayload(
      lastResponse.notification.request.content.data,
    );

    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      if (cancelled) return;
      if (container.isReady()) {
        void openNotificationTarget(data);
        return;
      }
      tries += 1;
      if (tries > 50) return;
      timer = setTimeout(attempt, 100);
    };
    timer = setTimeout(attempt, 0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isLoading, userId, lastResponse, container]);

  return null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: {
    alignItems: "center",
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
});
