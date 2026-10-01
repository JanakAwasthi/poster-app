import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@app/lib/auth-context";
import { plainError } from "@app/lib/errors";
import { resolveAvatar } from "@app/lib/image";
import {
  loadSettings,
  removeAvatar,
  saveSettings,
  setAvatar,
  type SettingsDefaults,
} from "@app/lib/settings-client";
import { makeStyles } from "@app/lib/theme-context";
import { uploadErrorMessage, uploadImage } from "@app/lib/upload-client";

/**
 * Edit profile (spec §64/§65) — the profile tab's "Edit profile" button
 * lands here instead of the full settings screen. Saves exactly the same
 * `settingsSchema` columns the web profile edit and the settings Account
 * section write (display name + bio, with the location/privacy fields
 * round-tripped unchanged), plus the shared 512px avatar pipeline.
 */
type Status = "loading" | "ready" | "error";

const AVATAR_LIMIT = 512;

export default function EditProfileScreen() {
  const { user } = useAuth();
  const { palette, styles } = useStyles();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  // Kept from loadSettings so saveSettings always gets a full valid
  // settingsSchema payload (showPhone/allowMessagesFrom are required).
  const [loaded, setLoaded] = useState<SettingsDefaults | null>(null);
  const [fullName, setFullName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const run = useCallback(async () => {
    try {
      const result = await loadSettings();
      if (!result.ok) {
        setError(
          result.error === "auth"
            ? "Sign in to edit your profile."
            : "Could not load your profile.",
        );
        setStatus("error");
        return;
      }
      const defaults: SettingsDefaults = result;
      setLoaded(defaults);
      setFullName(defaults.fullName);
      setBio(defaults.bio);
      setAvatarSrc(resolveAvatar(defaults.avatarUrl));
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, "Could not load your profile."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await run();
    })();
  }, [run]);

  /** Compress like the web's 512px avatar pipeline, then upload + save. */
  async function onPickAvatar() {
    if (avatarBusy) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Allow photo access to change your picture.");
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset) return;

    setAvatarBusy(true);
    try {
      const context = ImageManipulator.manipulate(asset.uri);
      const width = asset.width ?? 0;
      const height = asset.height ?? 0;
      if (width > 0 && height > 0) {
        if (width >= height && width > AVATAR_LIMIT) {
          context.resize({ width: AVATAR_LIMIT });
        } else if (height > AVATAR_LIMIT) {
          context.resize({ height: AVATAR_LIMIT });
        }
      }
      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.85,
      });

      const ticket = uploadImage("avatars", saved.uri, {
        filename: "avatar.jpg",
        mimeType: "image/jpeg",
      });
      const uploaded = await ticket.result;
      if (!uploaded.ok) throw new Error(uploaded.error);
      const savedPath = await setAvatar(uploaded.path);
      if (!savedPath.ok) throw new Error(savedPath.error);
      setAvatarSrc(resolveAvatar(uploaded.path));
    } catch (cause) {
      const friendly = plainError(cause, "");
      Alert.alert(
        "Could not upload that photo",
        friendly ||
          uploadErrorMessage(cause instanceof Error ? cause.message : ""),
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function onRemoveAvatar() {
    if (avatarBusy) return;
    setAvatarBusy(true);
    const result = await removeAvatar();
    setAvatarBusy(false);
    if (result.ok) {
      setAvatarSrc(null);
    } else {
      Alert.alert("Could not remove the photo. Please try again.");
    }
  }

  async function onSave() {
    if (!loaded || saving) return;
    if (bio.trim().length > 300) {
      Alert.alert("Keep your bio under 300 characters.");
      return;
    }
    setSaving(true);
    const result = await saveSettings({
      fullName: fullName.trim(),
      bio: bio.trim(),
      city: loaded.city,
      municipality: loaded.municipality,
      area: loaded.area,
      showPhone: loaded.showPhone,
      allowMessagesFrom: loaded.allowMessagesFrom,
    });
    setSaving(false);
    if (result.ok) {
      if (router.canGoBack()) router.back();
      else router.replace("/profile");
    } else {
      Alert.alert(
        "Could not save your profile",
        result.error === "auth"
          ? "Sign in and try again."
          : "Check the fields and try once more.",
      );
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
        <Text style={styles.title}>Edit profile</Text>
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
      ) : status === "loading" ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={palette.inkSoft} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.avatarRow}>
              {avatarSrc ? (
                <Image source={{ uri: avatarSrc }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitial}>
                    {fullName.trim().charAt(0).toUpperCase() ||
                      user?.email?.charAt(0).toUpperCase() ||
                      "?"}
                  </Text>
                </View>
              )}
              <View style={styles.avatarActions}>
                <View style={styles.inlineButtons}>
                  <Pressable
                    onPress={() => void onPickAvatar()}
                    disabled={avatarBusy}
                    style={[styles.ghostButton, avatarBusy && styles.busy]}
                  >
                    <Text style={styles.ghostButtonText}>
                      {avatarSrc ? "Change photo" : "Add a photo"}
                    </Text>
                  </Pressable>
                  {avatarSrc ? (
                    <Pressable
                      onPress={() => void onRemoveAvatar()}
                      disabled={avatarBusy}
                      style={[styles.ghostButton, avatarBusy && styles.busy]}
                    >
                      <Text style={styles.ghostButtonText}>Remove</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.hint}>JPG, PNG or WebP — up to 2 MB.</Text>
              </View>
            </View>

            <Field
              label="Display name"
              value={fullName}
              onChangeText={setFullName}
              maxLength={80}
            />
            <View>
              <Field
                label="Bio"
                value={bio}
                onChangeText={setBio}
                maxLength={300}
                multiline
                placeholder="Shopkeeper in Baneshwar. Lost-and-found regular."
              />
              <Text style={styles.counter}>{bio.length}/300</Text>
            </View>
            <View>
              <Text style={styles.label}>Email</Text>
              <Text style={styles.mono}>{user?.email ?? "—"}</Text>
            </View>
          </View>

          <Pressable
            onPress={() => void onSave()}
            disabled={saving}
            style={[styles.primaryButton, saving && styles.busy]}
          >
            <Text style={styles.primaryButtonText}>
              {saving ? "Saving…" : "Save profile"}
            </Text>
          </Pressable>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Field({ label, ...props }: { label: string } & TextInputProps) {
  const { palette, styles } = useStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.stone}
        style={[styles.input, props.multiline && styles.inputMultiline]}
        {...props}
      />
    </View>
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
      stateBox: { alignItems: "center", padding: 32, gap: 12 },
      stateText: { fontSize: 15, color: palette.stone, textAlign: "center" },
      retry: {
        backgroundColor: palette.ink,
        borderRadius: 8,
        paddingHorizontal: 20,
        paddingVertical: 10,
      },
      retryText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
      scroll: { padding: 16, paddingBottom: 40, gap: 14 },
      card: {
        backgroundColor: palette.card,
        borderRadius: 16,
        padding: 16,
        gap: 14,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      hint: { fontSize: 13, color: palette.inkSoft, marginTop: 2 },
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
      inputMultiline: { minHeight: 84, textAlignVertical: "top" },
      counter: { fontSize: 12, color: palette.stone, textAlign: "right", marginTop: 4 },
      mono: { fontSize: 14, color: palette.ink },
      field: { gap: 0 },
      avatarRow: { flexDirection: "row", alignItems: "center", gap: 14 },
      avatar: { width: 72, height: 72, borderRadius: 36 },
      avatarFallback: {
        backgroundColor: palette.wall,
        alignItems: "center",
        justifyContent: "center",
      },
      avatarInitial: { fontSize: 28, fontWeight: "700", color: palette.inkSoft },
      avatarActions: { flex: 1, gap: 6 },
      inlineButtons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
      ghostButton: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
        backgroundColor: palette.wall,
        borderRadius: 10,
        paddingHorizontal: 16,
        paddingVertical: 10,
        alignSelf: "flex-start",
      },
      ghostButtonText: { fontSize: 14, fontWeight: "700", color: palette.ink },
      busy: { opacity: 0.5 },
      primaryButton: {
        backgroundColor: palette.ink,
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
      },
      primaryButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
    }),
);
