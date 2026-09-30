import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  reasonLabel,
  type ReportReason,
  type ReportTargetType,
} from "@/lib/reports";
import { submitReport } from "@app/lib/reports-client";
import { makeStyles } from "@app/lib/theme-context";

type Props = {
  visible: boolean;
  targetType: ReportTargetType;
  targetId: string;
  /** Heading fragment: "this notice" for a poster, a name for a member/comment. */
  label: string;
  onClose: () => void;
  onReported?: () => void;
};

/** Same translations as `poster/src/components/report-dialog.tsx`. */
function reportErrorLabel(error: string): string {
  if (error === "auth") return "Log in to send a report";
  if (error === "self") return "You can't report your own content";
  if (error === "already_reported")
    return "You already reported this — thanks, it's in the queue";
  if (error === "rate_limited")
    return "You've sent a few reports recently — try again later";
  if (error === "not_found") return "That no longer exists";
  if (error === "bad_input") return "Check the form and try again";
  return "Could not send the report";
}

/**
 * Flag sheet (§67). Nothing here posts directly: `submitReport` owns all
 * validation and the database keeps the audit trail (rate limit, unique
 * report, self-report). Shown as a native modal — the reason list is rows
 * rather than a dropdown because RN has no cross-platform select.
 */
export function ReportModal({
  visible,
  targetType,
  targetId,
  label,
  onClose,
  onReported,
}: Props) {
  const { palette, styles } = useStyles();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    if (busy) return;
    setReason(null);
    setDetails("");
    setError(null);
    onClose();
  }

  async function submit() {
    if (busy || reason === null) return;
    setBusy(true);
    setError(null);
    const result = await submitReport({
      targetType,
      targetId,
      reason,
      details: details.trim(),
    });
    setBusy(false);

    if (!result.ok) {
      setError(reportErrorLabel(result.error));
      return;
    }
    setReason(null);
    setDetails("");
    onClose();
    onReported?.();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
      accessibilityViewIsModal
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        <SafeAreaView edges={["bottom"]} style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>Report</Text>
            <Text style={styles.title}>{label}</Text>
          </View>

          <Text style={styles.intro}>
            A moderator reviews every report — nothing is removed automatically.
          </Text>

          <ScrollView style={styles.reasonList} bounces={false}>
            <Text style={styles.fieldLabel}>Reason</Text>
            {REPORT_REASONS.map((value) => {
              const active = reason === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => setReason(value)}
                  style={[styles.reasonRow, active && styles.reasonRowActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <View style={[styles.radio, active && styles.radioActive]} />
                  <Text style={[styles.reasonText, active && styles.reasonTextActive]}>
                    {reasonLabel(value)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={styles.fieldLabel}>Details (optional)</Text>
          <TextInput
            value={details}
            onChangeText={setDetails}
            maxLength={REPORT_DETAILS_MAX}
            multiline
            placeholder="Anything a moderator should know…"
            placeholderTextColor={palette.stone}
            style={styles.input}
          />
          {details.length > REPORT_DETAILS_MAX - 200 ? (
            <Text style={styles.counter}>
              {details.length}/{REPORT_DETAILS_MAX}
            </Text>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.actions}>
            <Pressable onPress={close} style={styles.cancel} disabled={busy}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void submit()}
              style={[styles.submit, (busy || reason === null) && styles.submitDisabled]}
              disabled={busy || reason === null}
              accessibilityRole="button"
            >
              {busy ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.submitText}>Send report</Text>
              )}
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: "rgba(24, 24, 22, 0.45)",
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: palette.card,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 12,
      maxHeight: "85%",
    },
    header: { flexDirection: "row", alignItems: "baseline", gap: 8 },
    eyebrow: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      textTransform: "uppercase",
      color: palette.stone,
    },
    title: { fontSize: 20, fontWeight: "700", color: palette.ink, flexShrink: 1 },
    intro: { fontSize: 13, lineHeight: 19, color: palette.inkSoft, marginTop: 8 },
    reasonList: { marginTop: 12, flexGrow: 0 },
    fieldLabel: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      textTransform: "uppercase",
      color: palette.stone,
      marginTop: 14,
      marginBottom: 6,
    },
    reasonRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 11,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      marginBottom: 6,
      backgroundColor: palette.wall,
    },
    reasonRowActive: { borderColor: palette.ink, backgroundColor: palette.card },
    radio: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: palette.stone,
    },
    radioActive: { borderColor: palette.crimson, backgroundColor: palette.crimson },
    reasonText: { fontSize: 14, color: palette.inkSoft },
    reasonTextActive: { color: palette.ink, fontWeight: "600" },
    input: {
      minHeight: 72,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 8,
      padding: 10,
      fontSize: 14,
      color: palette.ink,
      backgroundColor: palette.wall,
      textAlignVertical: "top",
    },
    counter: { fontSize: 11, color: palette.stone, alignSelf: "flex-end", marginTop: 4 },
    error: { fontSize: 13, color: palette.crimson, marginTop: 10 },
    actions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 10,
      marginTop: 16,
    },
    cancel: {
      minHeight: 42,
      justifyContent: "center",
      paddingHorizontal: 16,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    cancelText: { fontSize: 14, fontWeight: "600", color: palette.inkSoft },
    submit: {
      minHeight: 42,
      minWidth: 120,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 18,
      borderRadius: 8,
      backgroundColor: palette.crimson,
    },
    submitDisabled: { opacity: 0.5 },
    submitText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
  }),
);
