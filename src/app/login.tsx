import { Ionicons } from "@expo/vector-icons";
import { Link } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { forgotSchema, signInSchema } from "@/lib/validation/auth";
import { SITE_URL } from "@app/lib/env";
import { plainError } from "@app/lib/errors";
import { signInWithGoogle } from "@app/lib/google-signin";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

export default function LoginScreen() {
  const { styles } = useStyles();
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  async function onSubmit() {
    if (mode === "forgot") {
      const parsed = forgotSchema.safeParse({ email: email.trim() });
      if (!parsed.success) {
        Alert.alert(parsed.error.issues[0]?.message ?? "Check the form and try again.");
        return;
      }
      setSubmitting(true);
      // The emailed link completes recovery on the web, same as the site
      // (auth-card.tsx forgot mode redirects to /settings).
      const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
        redirectTo: `${SITE_URL}/settings`,
      });
      setSubmitting(false);
      if (error) {
        Alert.alert(
          "Reset failed",
          plainError(error, "Could not send the reset email. Try again shortly."),
        );
        return;
      }
      setSent(true);
      return;
    }
    const parsed = signInSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      Alert.alert(parsed.error.issues[0]?.message ?? "Check the form and try again.");
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    setSubmitting(false);
    if (error) {
      Alert.alert(
        "Sign-in failed",
        plainError(error, "Could not sign you in. Try again."),
      );
    }
    // On success the auth listener flips the root guard, which routes to (app).
  }

  async function onGoogle() {
    if (googleBusy) return;
    setGoogleBusy(true);
    const result = await signInWithGoogle();
    setGoogleBusy(false);
    if (result.ok) return;
    if (result.error === "cancelled") return;
    const base =
      result.error === "missing_config"
        ? "Google sign-in is not configured on this build yet."
        : "Could not sign in with Google. Try again.";
    const detail = result.detail ? plainError(result.detail, "") : "";
    Alert.alert("Google sign-in failed", detail ? `${base}\n\n${detail}` : base);
  }

  if (sent) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.sentContainer}>
          <View style={styles.sentIcon}>
            <Ionicons name="mail-open-outline" size={30} color={styles.title.color} />
          </View>
          <Text style={styles.title}>Check your email</Text>
          <Text style={styles.sentBody}>
            We sent a password reset link to{" "}
            <Text style={styles.sentEmail}>{email}</Text>. It is valid for a
            short while.
          </Text>
          <Pressable
            style={[styles.button, styles.sentButton]}
            onPress={() => setMode("login")}
          >
            <Text style={styles.buttonText}>Back to log in</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const isForgot = mode === "forgot";

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>{isForgot ? "Reset your password" : "Poster"}</Text>
          <Text style={styles.subtitle}>
            {isForgot ? "We will send you a link." : "Sign in to continue."}
          </Text>

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={styles.placeholder.color}
          />

          {!isForgot && (
            <>
              <Text style={styles.label}>Password</Text>
              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, styles.inputInWrap]}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoComplete="password"
                  placeholder="Your password"
                  placeholderTextColor={styles.placeholder.color}
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={8}
                  style={styles.eye}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                >
                  <Ionicons
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={20}
                    color={styles.placeholder.color}
                  />
                </Pressable>
              </View>
            </>
          )}

          <Pressable
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={() => void onSubmit()}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={styles.buttonText.color} />
            ) : (
              <Text style={styles.buttonText}>{isForgot ? "Send reset link" : "Sign in"}</Text>
            )}
          </Pressable>

          {!isForgot ? (
            <View style={styles.googleBlock}>
              <View style={styles.dividerRow}>
                <View style={styles.divider} />
                <Text style={styles.dividerText}>or</Text>
                <View style={styles.divider} />
              </View>
              <Pressable
                style={[styles.googleButton, googleBusy && styles.buttonDisabled]}
                onPress={() => void onGoogle()}
                disabled={googleBusy}
              >
                {googleBusy ? (
                  <ActivityIndicator color={styles.googleText.color} />
                ) : (
                  <>
                    <Ionicons name="logo-google" size={18} color={styles.googleText.color} />
                    <Text style={styles.googleText}>Continue with Google</Text>
                  </>
                )}
              </Pressable>
            </View>
          ) : null}

          {isForgot ? (
            <View style={styles.footer}>
              <Text style={styles.muted}>Remembered it? </Text>
              <Pressable onPress={() => setMode("login")} hitSlop={8}>
                <Text style={styles.link}>Log in</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.subFooter}>
                <Pressable onPress={() => setMode("forgot")} hitSlop={8}>
                  <Text style={styles.link}>Forgot your password?</Text>
                </Pressable>
              </View>
              <View style={styles.footer}>
                <Text style={styles.muted}>New here? </Text>
                <Link href="/signup" style={styles.link}>
                  Create an account
                </Link>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    flex: { flex: 1 },
    container: { flexGrow: 1, justifyContent: "center", padding: 24 },
    title: { fontSize: 32, fontWeight: "700", color: palette.ink },
    subtitle: { fontSize: 16, color: palette.inkSoft, marginTop: 4, marginBottom: 24 },
    label: { fontSize: 14, fontWeight: "600", color: palette.ink, marginBottom: 6 },
    input: {
      borderWidth: 1,
      borderColor: palette.line,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      color: palette.ink,
      marginBottom: 16,
    },
    placeholder: { color: palette.stone },
    inputWrap: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: palette.line,
      borderRadius: 8,
      backgroundColor: palette.card,
      marginBottom: 16,
    },
    inputInWrap: {
      flex: 1,
      borderWidth: 0,
      backgroundColor: "transparent",
      marginBottom: 0,
    },
    eye: { paddingHorizontal: 12 },
    button: {
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingVertical: 14,
      alignItems: "center",
      marginTop: 8,
    },
    buttonDisabled: { opacity: 0.6 },
    buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
    googleBlock: { marginTop: 16, gap: 14 },
    dividerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    divider: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
    dividerText: { fontSize: 13, color: palette.stone },
    googleButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: palette.line,
      backgroundColor: palette.card,
      borderRadius: 8,
      paddingVertical: 13,
    },
    googleText: { color: palette.ink, fontSize: 16, fontWeight: "600" },
    subFooter: { flexDirection: "row", justifyContent: "center", marginTop: 20 },
    footer: { flexDirection: "row", justifyContent: "center", marginTop: 24 },
    muted: { color: palette.stone, fontSize: 14 },
    link: { color: palette.ink, fontSize: 14, fontWeight: "600" },
    sentContainer: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 24,
    },
    sentIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 18,
    },
    sentBody: {
      fontSize: 16,
      lineHeight: 23,
      color: palette.inkSoft,
      marginTop: 4,
      marginBottom: 24,
      textAlign: "center",
    },
    sentEmail: { fontWeight: "700", color: palette.ink },
    sentButton: { alignSelf: "stretch" },
  }),
);
