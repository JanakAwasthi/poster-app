import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { User } from "@supabase/supabase-js";

import {
  DELETION_GRACE_DAYS,
  deletionScheduledFor,
  restoreAccountDeletion,
} from "@app/lib/account-client";
import { plainError } from "@app/lib/errors";
import { formatDateTime } from "@app/shared/lib/format";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Recoverable-deletion guard (spec §65): replaces the whole app shell
 * whenever the signed-in user carries a pending deletion flag, so every
 * route — including the auth screens — stays unreachable while the flag
 * lives. Two states off one date (`deletionScheduledFor`): still inside
 * the 30-day grace → Restore + Sign out; past it → the purge is due (a
 * backend job does the actual delete — the app can only hard-block), so
 * only Sign out remains. No `router` calls on purpose: no navigator is
 * mounted while this screen is up.
 */
export function AccountDeletionGate({
  user,
  children,
}: {
  user: User;
  children?: ReactNode;
}) {
  const { styles } = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scheduledFor = deletionScheduledFor(user);
  // Sampled once on mount (the date never changes while mounted). The lazy
  // initializer keeps `Date.now` out of the render path on re-renders, and
  // the gate mounts before any interaction is possible — no restorable-state
  // flash for an expired account.
  const [expired] = useState(
    () => scheduledFor !== null && Date.parse(scheduledFor) <= Date.now(),
  );

  if (!scheduledFor) return <>{children}</>;

  const scheduledLabel = formatDateTime(scheduledFor).split(",")[0];

  async function onRestore() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await restoreAccountDeletion();
    setBusy(false);
    if (result.ok) {
      // `USER_UPDATED` refreshes the auth context → the gate re-renders
      // away and the Stack below mounts back on the last route.
      return;
    }
    setError(plainError(result.error, "Could not restore the account. Try again."));
  }

  async function onSignOut() {
    if (busy) return;
    setBusy(true);
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      setBusy(false);
      setError(plainError(signOutError, "Could not sign out. Try again."));
    }
    // On success the root guard flips back to the auth screens.
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.box}>
        <Ionicons
          name={expired ? "lock-closed-outline" : "time-outline"}
          size={44}
          color={styles.icon.color}
        />
        <Text style={styles.title}>
          {expired ? "This account was deleted" : "This account is scheduled for deletion"}
        </Text>
        <Text style={styles.body}>
          {expired
            ? `The ${DELETION_GRACE_DAYS}-day recovery window has ended. There is nothing left to restore on this device.`
            : `Deletion is scheduled for ${scheduledLabel}. Until then you can still cancel it — after that, your profile, notices and messages are permanently removed.`}
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!expired ? (
          <Pressable
            onPress={() => void onRestore()}
            disabled={busy}
            style={[styles.restoreButton, busy && styles.busy]}
            accessibilityRole="button"
            accessibilityLabel="Restore account"
          >
            <Text style={styles.restoreText}>Restore account</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => void onSignOut()}
          disabled={busy}
          style={[styles.signOutButton, busy && styles.busy]}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
        >
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
        {busy ? <ActivityIndicator color={styles.spinner.color} /> : null}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(
  (palette) =>
    StyleSheet.create({
      safe: { flex: 1, backgroundColor: palette.wall },
      box: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        paddingHorizontal: 32,
      },
      icon: { color: palette.crimson },
      title: { fontSize: 20, fontWeight: "800", color: palette.ink, textAlign: "center" },
      body: { fontSize: 15, lineHeight: 22, color: palette.inkSoft, textAlign: "center" },
      error: { fontSize: 14, color: palette.crimson, textAlign: "center" },
      restoreButton: {
        alignSelf: "stretch",
        backgroundColor: palette.ink,
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
      },
      restoreText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
      signOutButton: {
        alignSelf: "stretch",
        borderRadius: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        paddingVertical: 14,
        alignItems: "center",
      },
      signOutText: { color: palette.ink, fontSize: 16, fontWeight: "700" },
      busy: { opacity: 0.5 },
      spinner: { color: palette.stone },
    }),
);
