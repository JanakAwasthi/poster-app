import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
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

import { relativeTime } from "@/lib/format";
import {
  applicationErrorLabel,
  loadApplicationState,
  submitApplication,
  type ApplicationState,
} from "@app/lib/applications-client";
import { plainError } from "@app/lib/errors";
import { makeStyles } from "@app/lib/theme-context";

/**
 * Poster Mode (spec §50): the native /applications — contributor card when
 * approved, in-review card when pending, otherwise the apply form, plus
 * the last six applications with reviewer notes. Reads and writes ride the
 * existing backend (poster_profiles / poster_applications / Bearer POST),
 * no contributor table of our own.
 */
type Status = "loading" | "ready" | "error";

const STATUS_COPY: Record<ApplicationState["applications"][number]["status"], string> = {
  pending: "In review",
  approved: "Approved",
  rejected: "Not approved",
  suspended: "Suspended",
};

const FORM_FIELDS = [
  { key: "fullName", label: "Full name", max: 80, required: true },
  { key: "phone", label: "Phone", max: 20, required: true, placeholder: "98XXXXXXXX" },
  { key: "city", label: "City", max: 60, required: true },
  { key: "municipality", label: "Municipality", max: 60, required: true },
  { key: "organization", label: "Organization (optional)", max: 100 },
  { key: "occupation", label: "Occupation (optional)", max: 100 },
] as const;

export default function ApplicationsScreen() {
  const { palette, styles } = useStyles();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<ApplicationState | null>(null);

  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    city: "",
    municipality: "",
    organization: "",
    occupation: "",
    reason: "",
    publicInfo: "",
  });
  const [submitting, setSubmitting] = useState(false);

  const run = useCallback(async () => {
    try {
      const result = await loadApplicationState();
      if (!result.ok) {
        setError(result.error === "auth" ? "Sign in to apply." : "Could not load Poster Mode.");
        setStatus("error");
        return;
      }
      const loaded: ApplicationState = result;
      setState(loaded);
      setForm((current) => ({
        ...current,
        fullName: loaded.defaults.fullName || current.fullName,
        city: loaded.defaults.city || current.city,
        municipality: loaded.defaults.municipality || current.municipality,
      }));
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, "Could not load Poster Mode."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

  function setField(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit() {
    if (submitting) return;
    setSubmitting(true);
    const result = await submitApplication({
      fullName: form.fullName.trim(),
      phone: form.phone.trim(),
      city: form.city.trim(),
      municipality: form.municipality.trim(),
      organization: form.organization.trim() || undefined,
      occupation: form.occupation.trim() || undefined,
      reason: form.reason.trim(),
      publicInfo: form.publicInfo.trim() || undefined,
    });
    setSubmitting(false);
    if (result.ok) {
      Alert.alert("Application submitted");
      setStatus("loading");
      void run();
    } else {
      Alert.alert("Could not submit", applicationErrorLabel(result.error));
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/profile");
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={palette.ink} />
        </Pressable>
        <Text style={styles.title}>Poster Mode</Text>
      </View>

      {status === "error" ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>{error ?? "Something went wrong."}</Text>
          <Pressable
            onPress={() => {
              setStatus("loading");
              setError(null);
              void run();
            }}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : status === "loading" || !state ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={palette.inkSoft} />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <Text style={styles.eyebrow}>Contributor application</Text>
            <Text style={styles.heading}>
              {state.approved ? "You can post" : "Apply to post"}
            </Text>
            <Text style={styles.lede}>
              Apply once, post after a quick review — up to 20 notices a day as a
              contributor.
            </Text>

            {state.approved ? (
              <View style={styles.card}>
                <View style={styles.cardIconRow}>
                  <Ionicons name="checkmark-circle" size={22} color={palette.moss} />
                  <Text style={styles.cardTitle}>Approved as a contributor</Text>
                </View>
                <Text style={styles.cardBody}>
                  Your contributor card shows as{" "}
                  <Text style={styles.cardStrong}>
                    {state.approved.displayName || "your display name"}
                  </Text>
                  . You can publish up to 20 posters a day.
                </Text>
                <Pressable style={styles.primaryButton} onPress={() => router.push("/create")}>
                  <Text style={styles.primaryButtonText}>Create a poster</Text>
                </Pressable>
              </View>
            ) : state.hasPending ? (
              <View style={styles.card}>
                <View style={styles.cardIconRow}>
                  <Ionicons name="shield-checkmark" size={20} color={palette.amber} />
                  <Text style={styles.cardTitle}>Your application is in review</Text>
                </View>
                <Text style={styles.cardBody}>
                  A moderator will look it over — usually within a day. You will get a
                  notification either way.
                </Text>
              </View>
            ) : (
              <View style={styles.card}>
                {FORM_FIELDS.map((field) => (
                  <View key={field.key} style={styles.field}>
                    <Text style={styles.label}>{field.label}</Text>
                    <TextInput
                      value={form[field.key]}
                      onChangeText={(value) => setField(field.key, value)}
                      maxLength={field.max}
                      keyboardType={field.key === "phone" ? "phone-pad" : "default"}
                      autoComplete={field.key === "phone" ? "tel" : "name"}
                      placeholder={"placeholder" in field ? field.placeholder : undefined}
                      placeholderTextColor={palette.stone}
                      style={styles.input}
                    />
                  </View>
                ))}
                <View style={styles.field}>
                  <Text style={styles.label}>Why do you want to post?</Text>
                  <TextInput
                    value={form.reason}
                    onChangeText={(value) => setField("reason", value)}
                    maxLength={1000}
                    multiline
                    placeholder="What kinds of notices will you share, and for which community?"
                    placeholderTextColor={palette.stone}
                    style={[styles.input, styles.inputMultiline]}
                  />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>Anything reviewers should know? (optional)</Text>
                  <TextInput
                    value={form.publicInfo}
                    onChangeText={(value) => setField("publicInfo", value)}
                    maxLength={500}
                    placeholderTextColor={palette.stone}
                    style={styles.input}
                  />
                </View>
                <Pressable
                  onPress={() => void onSubmit()}
                  disabled={submitting}
                  style={[styles.primaryButton, submitting && styles.busy]}
                >
                  <Text style={styles.primaryButtonText}>
                    {submitting ? "Submitting…" : "Submit application"}
                  </Text>
                </Pressable>
              </View>
            )}

            {state.applications.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>History</Text>
                <View style={styles.historyList}>
                  {state.applications.map((row) => (
                    <View key={row.id} style={styles.historyRow}>
                      <View style={styles.historyTop}>
                        <View style={[styles.chip, styles[`chip_${row.status}`]]}>
                          <Text style={[styles.chipText, styles[`chipText_${row.status}`]]}>
                            {STATUS_COPY[row.status]}
                          </Text>
                        </View>
                        <Text style={styles.historyMeta}>
                          submitted {relativeTime(row.created_at)}
                        </Text>
                      </View>
                      {row.review_note ? (
                        <Text style={styles.reviewNote}>“{row.review_note}”</Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(
  (palette) =>
    StyleSheet.create({
      safe: { flex: 1, backgroundColor: palette.wall },
      header: {
        backgroundColor: palette.card,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: palette.line,
      },
      title: { flex: 1, fontSize: 20, fontWeight: "800", color: palette.ink },
      flex: { flex: 1 },
      stateBox: { alignItems: "center", padding: 32, gap: 12 },
      stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
      retry: {
        backgroundColor: palette.ink,
        borderRadius: 8,
        paddingHorizontal: 20,
        paddingVertical: 10,
      },
      retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
      scroll: { padding: 16, paddingBottom: 40, gap: 8 },
      eyebrow: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 1,
        textTransform: "uppercase",
        color: palette.crimson,
      },
      heading: { fontSize: 30, fontWeight: "800", color: palette.ink },
      lede: { fontSize: 15, lineHeight: 22, color: palette.inkSoft, marginBottom: 8 },
      card: {
        backgroundColor: palette.card,
        borderRadius: 16,
        padding: 16,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        gap: 12,
      },
      cardIconRow: { flexDirection: "row", alignItems: "center", gap: 8 },
      cardTitle: { fontSize: 17, fontWeight: "800", color: palette.ink },
      cardBody: { fontSize: 14, lineHeight: 21, color: palette.inkSoft },
      cardStrong: { fontWeight: "700", color: palette.ink },
      field: { gap: 0 },
      label: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.8,
        textTransform: "uppercase",
        color: palette.stone,
        marginBottom: 6,
      },
      input: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        backgroundColor: palette.wall,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 15,
        color: palette.ink,
      },
      inputMultiline: { minHeight: 96, textAlignVertical: "top" },
      primaryButton: {
        backgroundColor: palette.ink,
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
      },
      primaryButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
      busy: { opacity: 0.5 },
      historyList: { gap: 12 },
      historyRow: {
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: palette.line,
        paddingTop: 10,
        gap: 4,
      },
      historyTop: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
      chip: {
        borderRadius: 999,
        borderWidth: StyleSheet.hairlineWidth,
        paddingHorizontal: 10,
        paddingVertical: 3,
      },
      chip_pending: { borderColor: palette.amber },
      chip_approved: { borderColor: palette.moss },
      chip_rejected: { borderColor: palette.line },
      chip_suspended: { borderColor: palette.crimson },
      chipText: { fontSize: 11, fontWeight: "700" },
      chipText_pending: { color: palette.amber },
      chipText_approved: { color: palette.moss },
      chipText_rejected: { color: palette.stone },
      chipText_suspended: { color: palette.crimson },
      historyMeta: { fontSize: 13, color: palette.stone },
      reviewNote: { fontSize: 14, color: palette.inkSoft, fontStyle: "italic" },
    }),
);
