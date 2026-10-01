import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useAuth } from "@app/lib/auth-context";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles } from "@app/lib/theme-context";

/**
 * The location switcher sheet, hosted by Explore's location chip (the same
 * pill the home header used to show).
 *
 * "City" is the viewer's `profiles.city` — the exact field the web settings
 * form and onboarding edit, and the one `For You` ranks by; this sheet is
 * mobile parity for editing it, never a new feed rule. The second row hands
 * off to a one-shot device fix (permission on demand, §32); the host
 * then runs its search near that fix (Explore filters its results in
 * place).
 *
 * The draft lives in component state; hosts remount the sheet per open
 * (a `key` that flips with visibility) so each open starts from `initialCity`
 * without an effect syncing state.
 */
export function LocationSheet({
  visible,
  initialCity,
  onClose,
  onCitySaved,
  onUseLocation,
}: {
  visible: boolean;
  initialCity: string | null;
  onClose: () => void;
  onCitySaved: (city: string) => void;
  onUseLocation: () => void;
}) {
  const { user } = useAuth();
  const { styles } = useStyles();
  const [value, setValue] = useState(initialCity ?? "");
  const [saving, setSaving] = useState(false);

  async function saveCity() {
    if (!user || saving) return;
    const city = value.trim();
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ city: city || null })
      .eq("id", user.id);
    setSaving(false);
    if (error) return;
    onCitySaved(city);
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Dismiss">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.kav}
        >
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.handle} />

            <Text style={styles.title}>Location</Text>

            <Text style={styles.label}>Your city</Text>
            <TextInput
              style={styles.input}
              value={value}
              onChangeText={setValue}
              placeholder="Kathmandu"
              placeholderTextColor={styles.placeholder.color}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => void saveCity()}
              accessibilityLabel="Your city"
            />
            <Text style={styles.hint}>
              Your city personalises For You — the same field the web settings edit.
            </Text>

            <Pressable
              style={[styles.save, saving && styles.busy]}
              onPress={() => void saveCity()}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.saveText}>Save</Text>
              )}
            </Pressable>

            <Pressable
              style={styles.locateRow}
              onPress={() => {
                onClose();
                onUseLocation();
              }}
              accessibilityRole="button"
            >
              <Ionicons name="navigate" size={17} color={styles.locateIcon.color} />
              <View style={styles.locateText}>
                <Text style={styles.locateTitle}>Use my location</Text>
                <Text style={styles.locateSub}>Search posts around me</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={styles.chevron.color} />
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    kav: { width: "100%" },
    sheet: {
      backgroundColor: palette.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 28,
      gap: 8,
    },
    handle: {
      alignSelf: "center",
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: palette.line,
      marginBottom: 8,
    },
    title: { fontSize: 18, fontWeight: "800", color: palette.ink, marginBottom: 6 },
    label: { fontSize: 13, fontWeight: "700", color: palette.inkSoft },
    input: {
      borderWidth: 1,
      borderColor: palette.line,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 16,
      color: palette.ink,
      backgroundColor: palette.wall,
    },
    placeholder: { color: palette.stone },
    hint: { fontSize: 12, lineHeight: 17, color: palette.stone },
    save: {
      backgroundColor: palette.ink,
      borderRadius: 10,
      paddingVertical: 13,
      alignItems: "center",
      marginTop: 6,
    },
    busy: { opacity: 0.6 },
    saveText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
    locateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginTop: 14,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
    },
    locateIcon: { color: palette.crimson },
    locateText: { flex: 1 },
    locateTitle: { fontSize: 15, fontWeight: "700", color: palette.ink },
    locateSub: { fontSize: 12, color: palette.stone, marginTop: 1 },
    chevron: { color: palette.stone },
  }),
);
