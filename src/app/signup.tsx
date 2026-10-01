import { Ionicons } from "@expo/vector-icons";
import * as IntentLauncher from "expo-intent-launcher";
import { Link, router } from "expo-router";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { signUpSchema } from "@/lib/validation/auth";
import { plainError } from "@app/lib/errors";
import { signInWithGoogle } from "@app/lib/google-signin";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Sign-up (spec §11): the Supabase "Confirm signup" template is link-based
 * (`{{ .ConfirmationURL }}`), so the flow is form → "check your email" →
 * the link returns to `poster://auth?code=…`, which exchanges the PKCE
 * code on this device. The classic 6-digit code stage stays reachable in
 * case the template ever carries a token. An email that already has an
 * account (Supabase reports it with an empty identities list, or an
 * "already registered" error) offers sign-in instead of a dead end.
 */

/** Deep-link target the confirmation link redirects back to (`/auth`). */
const CONFIRM_REDIRECT = "poster://auth";

export default function SignupScreen() {
  const { palette, styles } = useStyles();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState<"form" | "sent" | "code">("form");
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  // Guards against a double-tap racing the activity that openEmailApp launches
  // (expo-intent-launcher throws ActivityAlreadyStartedException otherwise).
  const emailAppBusy = useRef(false);

  function offerSignIn() {
    Alert.alert(
      "Already registered",
      "That email already has a Poster account. Sign in instead.",
      [
        { text: "Sign in", onPress: () => router.replace("/login") },
        { text: "Cancel", style: "cancel" },
      ],
    );
  }

  async function onSubmit() {
    const parsed = signUpSchema.safeParse({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
    });
    if (!parsed.success) {
      Alert.alert(parsed.error.issues[0]?.message ?? "Check the form and try again.");
      return;
    }
    setSubmitting(true);
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: { full_name: parsed.data.fullName },
        emailRedirectTo: CONFIRM_REDIRECT,
      },
    });
    setSubmitting(false);
    if (error) {
      if (/already (been )?registered/i.test(error.message)) {
        offerSignIn();
        return;
      }
      Alert.alert(
        "Sign-up failed",
        plainError(error, "Could not create your account. Try again."),
      );
      return;
    }
    // An email that already exists comes back as a "success" with an empty
    // identities list (Supabase avoids saying so out loud).
    if (data.user && (data.user.identities?.length ?? 1) === 0) {
      offerSignIn();
      return;
    }
    if (!data.session) {
      // Confirmation is on: the link in the email activates the account.
      setStage("sent");
    }
    // With a session (confirmation disabled), the root guard routes to (app).
  }

  async function onVerify() {
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) {
      Alert.alert("Enter the 6-digit code from your email.");
      return;
    }
    if (verifying) return;
    setVerifying(true);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token,
      type: "signup",
    });
    setVerifying(false);
    if (error) {
      Alert.alert(
        "Could not verify the code",
        plainError(error, "That code could not be verified. Check it and try again."),
      );
      return;
    }
    // Session created — the root guard swaps signup for the app.
  }

  async function onResend() {
    if (resending) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: CONFIRM_REDIRECT },
    });
    setResending(false);
    if (error) {
      Alert.alert(
        "Could not send again",
        plainError(error, "Could not resend the code. Try again shortly."),
      );
      return;
    }
    Alert.alert(
      "Check your email",
      `We sent a new confirmation message to ${email.trim()}.`,
    );
  }

  /**
   * Opens the user's mail app at its MAIN UI (inbox). An empty `mailto:` URI
   * instead launches the compose screen, which hides the confirmation link.
   * Android: MAIN + CATEGORY_APP_EMAIL resolves the default mail app's inbox
   * (no `<queries>` needed — starting an activity ignores package visibility).
   * If nothing handles it, fall back to launching Gmail by package, then alert.
   * iOS: `message://` opens Apple Mail's inbox; `mailto:` compose is a last
   * resort before the manual-open alert.
   */
  async function openEmailApp() {
    if (emailAppBusy.current) return;
    emailAppBusy.current = true;
    try {
      if (Platform.OS === "android") {
        try {
          // Resolves when the user comes back to this app; harmless either way.
          await IntentLauncher.startActivityAsync("android.intent.action.MAIN", {
            category: "android.intent.category.APP_EMAIL",
          });
          return;
        } catch {
          // No activity handles APP_EMAIL (or none is installed) — next try.
        }
        try {
          IntentLauncher.openApplication("com.google.android.gm");
          return;
        } catch {
          // Gmail not installed / not visible to package queries.
        }
      } else {
        try {
          await Linking.openURL("message://");
          return;
        } catch {
          // Apple Mail not installed.
        }
        try {
          await Linking.openURL("mailto:");
          return;
        } catch {
          // No mail handler at all.
        }
      }
      Alert.alert(
        "No email app found",
        "Open your email app manually and tap the Poster confirmation link.",
      );
    } finally {
      emailAppBusy.current = false;
    }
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

  if (stage === "sent") {
    return (
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <View style={styles.sentContainer}>
            <View style={styles.sentIcon}>
              <Ionicons name="mail-outline" size={30} color={palette.ink} />
            </View>
            <Text style={styles.title}>Check your email</Text>
            <Text style={styles.sentBody}>
              We sent a confirmation link to{" "}
              <Text style={styles.sentEmail}>{email.trim()}</Text>. Tap it to
              activate your account — it opens right back in this app.
            </Text>
            <Pressable style={[styles.button, styles.sentButton]} onPress={openEmailApp}>
              <Text style={styles.buttonText}>Open email app</Text>
            </Pressable>
            <View style={styles.codeFooter}>
              <Pressable onPress={() => void onResend()} disabled={resending} hitSlop={8}>
                <Text style={styles.linkText}>
                  {resending ? "Sending…" : "Resend link"}
                </Text>
              </Pressable>
              <Pressable onPress={() => setStage("form")} hitSlop={8}>
                <Text style={styles.linkText}>Use a different email</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setStage("code")} hitSlop={8} style={styles.altWrap}>
              <Text style={styles.linkText}>Have a 6-digit code instead?</Text>
            </Pressable>
            <Text style={styles.sentHint}>
              Open the link on this device. Check spam if it does not arrive —
              a few sign-ups in the same hour can delay it by up to an hour.
            </Text>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  if (stage === "code") {
    return (
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <View style={styles.sentContainer}>
            <View style={styles.sentIcon}>
              <Ionicons name="keypad-outline" size={30} color={palette.ink} />
            </View>
            <Text style={styles.title}>Enter your code</Text>
            <Text style={styles.sentBody}>
              We sent a 6-digit code to{" "}
              <Text style={styles.sentEmail}>{email.trim()}</Text>. Enter it
              below to activate your account.
            </Text>
            <TextInput
              style={styles.codeInput}
              value={code}
              onChangeText={(next) => setCode(next.replace(/[^\d]/g, "").slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              placeholder="000000"
              placeholderTextColor={palette.stone}
              maxLength={6}
              accessibilityLabel="Confirmation code"
            />
            <Pressable
              style={[styles.button, styles.sentButton, verifying && styles.buttonDisabled]}
              onPress={() => void onVerify()}
              disabled={verifying}
            >
              {verifying ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.buttonText}>Verify and continue</Text>
              )}
            </Pressable>
            <View style={styles.codeFooter}>
              <Pressable onPress={() => void onResend()} disabled={resending} hitSlop={8}>
                <Text style={styles.linkText}>
                  {resending ? "Sending…" : "Send a new code"}
                </Text>
              </Pressable>
              <Pressable onPress={() => setStage("form")} hitSlop={8}>
                <Text style={styles.linkText}>Use a different email</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setStage("sent")} hitSlop={8} style={styles.altWrap}>
              <Text style={styles.linkText}>Use the email link instead</Text>
            </Pressable>
            <Text style={styles.sentHint}>
              Check spam if it does not arrive. Codes expire after a few minutes.
            </Text>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Create your account</Text>
          <Text style={styles.subtitle}>One account for web and mobile.</Text>

          <Text style={styles.label}>Full name</Text>
          <TextInput
            style={styles.input}
            value={fullName}
            onChangeText={setFullName}
            autoComplete="name"
            placeholder="What should we call you?"
            placeholderTextColor={palette.stone}
          />

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={palette.stone}
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.inputWrap}>
            <TextInput
              style={[styles.input, styles.inputInWrap]}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              placeholderTextColor={palette.stone}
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
                color={palette.stone}
              />
            </Pressable>
          </View>

          <Pressable
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={onSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>Create account</Text>
            )}
          </Pressable>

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

          <View style={styles.footer}>
            <Text style={styles.muted}>Already have an account? </Text>
            <Link href="/login" style={styles.link}>
              Sign in
            </Link>
          </View>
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
    sentHint: { fontSize: 13, color: palette.stone, marginTop: 16, textAlign: "center" },
    sentButton: { alignSelf: "stretch" },
    altWrap: { alignSelf: "center", marginTop: 14 },
    codeInput: {
      alignSelf: "stretch",
      borderWidth: 1,
      borderColor: palette.line,
      borderRadius: 8,
      backgroundColor: palette.card,
      paddingHorizontal: 12,
      paddingVertical: 14,
      fontSize: 26,
      fontWeight: "700",
      letterSpacing: 10,
      textAlign: "center",
      color: palette.ink,
      marginBottom: 4,
    },
    codeFooter: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignSelf: "stretch",
      marginTop: 18,
    },
    linkText: { fontSize: 14, fontWeight: "600", color: palette.ink },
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
    footer: { flexDirection: "row", justifyContent: "center", marginTop: 24 },
    muted: { color: palette.stone, fontSize: 14 },
    link: { color: palette.ink, fontSize: 14, fontWeight: "600" },
  }),
);
