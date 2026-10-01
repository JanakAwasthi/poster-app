import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@app/lib/auth-context";
import { plainError } from "@app/lib/errors";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Email-confirmation landing (link flow, spec §11): the Supabase
 * "Confirm signup" template (`{{ .ConfirmationURL }}`) redirects here as
 * `poster://auth?code=…` after verifying the token on Supabase's side.
 *
 * This device ran the signUp, so the PKCE verifier is in its AsyncStorage —
 * exchanging the code mints the session locally, the auth state flips, and
 * the root guard lifts into the wall. Failures (expired link, link opened
 * on another device, server refusal) land on a plain message with a way
 * back to sign-in; the signup screen can always send a fresh link.
 */
export default function AuthConfirmScreen() {
  const { palette, styles } = useStyles();
  const { session } = useAuth();
  const params = useLocalSearchParams<{
    code?: string;
    error?: string;
    error_description?: string;
  }>();
  const code = typeof params.code === "string" ? params.code : "";
  const oauthError = typeof params.error === "string" ? params.error : "";
  const oauthDescription =
    typeof params.error_description === "string" ? params.error_description : "";

  const [status, setStatus] = useState<"working" | "failed">("working");
  const [message, setMessage] = useState("Activating your account…");
  const attemptedRef = useRef(false);

  useEffect(() => {
    // Already signed in (link tapped twice, or a live session): leave the
    // confirm screen — the guard keeps the app mounted behind it.
    if (session) {
      router.replace("/");
      return;
    }
    if (attemptedRef.current) return;
    attemptedRef.current = true;

    // The load is a nested async IIFE so the setStates stay out of the
    // effect body.
    void (async () => {
      if (oauthError) {
        setMessage(
          oauthDescription ||
            "The confirmation link was rejected. Request a new email and try again.",
        );
        setStatus("failed");
        return;
      }
      if (!code) {
        setMessage(
          "This confirmation link is missing its code. Request a new email from the sign-up screen.",
        );
        setStatus("failed");
        return;
      }
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        setMessage(
          plainError(
            error,
            "The confirmation link is invalid or has expired. Request a new one.",
          ),
        );
        setStatus("failed");
        return;
      }
      router.replace("/");
    })();
  }, [session, code, oauthError, oauthDescription]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.box}>
        {status === "working" ? (
          <>
            <ActivityIndicator size="large" color={palette.inkSoft} />
            <Text style={styles.title}>Activating your account</Text>
            <Text style={styles.body}>
              One moment — your confirmation link is being checked.
            </Text>
          </>
        ) : (
          <>
            <View style={styles.failIcon}>
              <Text style={styles.failMark}>!</Text>
            </View>
            <Text style={styles.title}>Could not activate</Text>
            <Text style={styles.body}>{message}</Text>
            <Pressable
              style={styles.button}
              onPress={() => router.replace("/login")}
              accessibilityRole="button"
            >
              <Text style={styles.buttonText}>Back to sign in</Text>
            </Pressable>
            <Pressable
              onPress={() => router.replace("/signup")}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={styles.link}>Send a new confirmation email</Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    box: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
      gap: 10,
    },
    title: { fontSize: 22, fontWeight: "700", color: palette.ink, marginTop: 6 },
    body: {
      fontSize: 15,
      lineHeight: 22,
      color: palette.inkSoft,
      textAlign: "center",
      maxWidth: 320,
    },
    failIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: `${palette.crimson}1a`,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: `${palette.crimson}4d`,
      alignItems: "center",
      justifyContent: "center",
    },
    failMark: { fontSize: 26, fontWeight: "800", color: palette.crimson },
    button: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 24,
      paddingVertical: 13,
      alignItems: "center",
      marginTop: 14,
    },
    buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
    link: { fontSize: 14, fontWeight: "600", color: palette.ink, marginTop: 8 },
  }),
);
