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
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  DELETION_GRACE_DAYS,
  scheduleAccountDeletion,
} from "@app/lib/account-client";
import { useAuth } from "@app/lib/auth-context";
import { plainError } from "@app/lib/errors";
import { googleSignInAvailable, signInWithGoogle } from "@app/lib/google-signin";
import { resolveAvatar } from "@app/lib/image";
import { removePushToken } from "@app/lib/push";
import {
  changePassword,
  loadSettings,
  removeAvatar,
  saveNotificationPrefs,
  saveSettings,
  setAvatar,
  type AllowMessagesFrom,
  type SettingsDefaults,
} from "@app/lib/settings-client";
import { supabase } from "@app/lib/supabase/client";
import { makeStyles, useTheme, type ThemePref } from "@app/lib/theme-context";
import { uploadErrorMessage, uploadImage } from "@app/lib/upload-client";

/**
 * Settings (spec §65): Account, Privacy, Notifications, Appearance,
 * Location, Security and Poster Mode over the same columns the web form
 * writes. Profile + privacy save together via "Save settings" (one round
 * trip, web parity); notification opt-outs save the moment a switch flips;
 * Appearance writes `user_preferences.theme` through theme-context.
 * Account deletion follows the recoverable pattern: the Security section
 * schedules it behind re-verification (password, or Google for Google
 * sign-ups), the root guard then blocks the app with a Restore button
 * until the 30-day grace ends — the purge itself stays with the backend.
 */
type Status = "loading" | "ready" | "error";

const NOTIF_GROUPS: { key: string; label: string; types: string[] }[] = [
  { key: "likes", label: "Likes & saves", types: ["like", "save"] },
  { key: "comments", label: "Comments & replies", types: ["comment", "reply"] },
  { key: "messages", label: "Messages", types: ["message"] },
  { key: "follows", label: "New followers", types: ["follow"] },
  {
    key: "poster_status",
    label: "Poster status",
    types: [
      "poster_approved",
      "poster_rejected",
      "poster_suspended",
      "expiring_soon",
      "expired",
    ],
  },
  {
    key: "moderation",
    label: "Moderation & reports",
    types: [
      "moderation_hidden",
      "moderation_restored",
      "moderation_removed",
      "report_resolved",
    ],
  },
  { key: "badges", label: "Badges", types: ["badge_awarded"] },
];

const MESSAGE_OPTIONS: { value: AllowMessagesFrom; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "following", label: "People I follow" },
  { value: "nobody", label: "No one" },
];

const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const AVATAR_LIMIT = 512;

export default function SettingsScreen() {
  const { user } = useAuth();
  const { pref, setPref } = useTheme();
  const { palette, styles } = useStyles();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    fullName: "",
    bio: "",
    city: "",
    municipality: "",
    area: "",
  });
  const [showPhone, setShowPhone] = useState(true);
  const [allowMessagesFrom, setAllowMessagesFrom] =
    useState<AllowMessagesFrom>("everyone");
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean>>({});
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  const run = useCallback(async () => {
    try {
      const result = await loadSettings();
      if (!result.ok) {
        setError(result.error === "auth" ? "Sign in to edit settings." : "Could not load your settings.");
        setStatus("error");
        return;
      }
      const defaults: SettingsDefaults = result;
      setForm({
        fullName: defaults.fullName,
        bio: defaults.bio,
        city: defaults.city,
        municipality: defaults.municipality,
        area: defaults.area,
      });
      setShowPhone(defaults.showPhone);
      setAllowMessagesFrom(defaults.allowMessagesFrom);
      setNotifPrefs(defaults.notificationPrefs);
      setAvatarSrc(resolveAvatar(defaults.avatarUrl));
      setStatus("ready");
    } catch (cause) {
      setError(plainError(cause, "Could not load your settings."));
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

  async function onSave() {
    setSaving(true);
    const result = await saveSettings({ ...form, showPhone, allowMessagesFrom });
    setSaving(false);
    if (result.ok) {
      Alert.alert("Settings saved");
    } else if (/\s/.test(result.error)) {
      Alert.alert(
        "Could not save settings",
        plainError(result.error, "Could not save your settings. Try again."),
      );
    } else {
      Alert.alert("Could not save settings. Please try again.");
    }
  }

  async function onChangePassword() {
    if (newPassword !== confirmPassword) {
      Alert.alert("Passwords do not match.");
      return;
    }
    if (!currentPassword) {
      Alert.alert("Enter your current password first.");
      return;
    }
    setPasswordBusy(true);
    // Confirm the current password before the change (web parity: the
    // update itself never re-verifies, so we do it explicitly here).
    if (user?.email) {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verifyError) {
        setPasswordBusy(false);
        Alert.alert("Current password is incorrect.");
        return;
      }
    }
    const result = await changePassword({
      password: newPassword,
      confirm: confirmPassword,
    });
    setPasswordBusy(false);
    if (result.ok) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      Alert.alert("Password updated");
    } else {
      Alert.alert(
        "Could not update password",
        plainError(result.error, "Could not update the password. Try again."),
      );
    }
  }

  /**
   * Delete-account verification (spec §65): re-prove the identity before
   * the flag is written — password first, Google for Google sign-ups —
   * then flag, drop the push token and sign out. The root guard takes
   * over from there (Restore stays available for 30 days).
   */
  const deleteWithGoogle =
    user?.app_metadata?.provider === "google" && googleSignInAvailable;

  async function onDeleteAccount() {
    if (deleteBusy) return;
    if (!deletePassword) {
      Alert.alert("Enter your password first.");
      return;
    }
    setDeleteBusy(true);
    // Confirm the password against the same session (web parity with the
    // password change above): a wrong password never schedules anything.
    // No email means no password to confirm against — refuse rather than
    // schedule an unverified deletion.
    if (!user?.email) {
      setDeleteBusy(false);
      Alert.alert(
        "Cannot verify this account",
        "This account has no password to confirm with. Sign in with Google to verify the deletion.",
      );
      return;
    }
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: deletePassword,
    });
    if (verifyError) {
      setDeleteBusy(false);
      Alert.alert("Password is incorrect.");
      return;
    }
    await finishDeletion();
  }

  async function onDeleteAccountGoogle() {
    if (deleteBusy) return;
    setDeleteBusy(true);
    const result = await signInWithGoogle();
    if (!result.ok) {
      setDeleteBusy(false);
      if (result.error === "cancelled") return;
      Alert.alert(
        "Could not verify with Google",
        plainError(
          result.detail ?? "Google verification failed.",
          "Could not verify with Google. Try again.",
        ),
      );
      return;
    }
    // Never schedule a deletion for a session that isn't the account being
    // deleted: a different Google account on this device signs us out
    // instead (its own flag must be scheduled from its own session).
    const { data } = await supabase.auth.getSession();
    if (data.session?.user.id !== user?.id) {
      setDeleteBusy(false);
      Alert.alert(
        "Different Google account",
        "That Google account isn't the one you're signed in with. You have been signed out — sign in again to delete this account.",
      );
      await supabase.auth.signOut();
      return;
    }
    await finishDeletion();
  }

  async function finishDeletion() {
    // The push token dies with the account — remove it while this session
    // still authorizes the RLS delete (spec §48).
    await removePushToken();
    const result = await scheduleAccountDeletion();
    if (!result.ok) {
      setDeleteBusy(false);
      Alert.alert(
        "Could not delete the account",
        plainError(result.error, "Could not schedule the deletion. Try again."),
      );
      return;
    }
    const { error: signOutError } = await supabase.auth.signOut();
    setDeleteBusy(false);
    if (signOutError) {
      // The flag already persisted server-side — the recovery gate shows
      // once the session actually ends.
      Alert.alert(
        "Deletion scheduled",
        plainError(
          signOutError,
          "Your account is scheduled for deletion. Sign out and sign back in to reach the recovery screen.",
        ),
      );
      return;
    }
    // On success the root guard flips to the login screens; signing back
    // in during the grace period lands on the recovery gate.
  }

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
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });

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

  async function onSignOut() {
    // Drop the push token while the session can still authorize the delete.
    await removePushToken();
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      Alert.alert(
        "Sign-out failed",
        plainError(signOutError, "Could not sign out. Try again."),
      );
    }
  }

  const groupOn = (types: string[]) => !types.some((type) => notifPrefs[type] === false);

  async function toggleGroup(types: string[], next: boolean) {
    const previous = notifPrefs;
    const updated = { ...previous };
    for (const type of types) updated[type] = next;
    setNotifPrefs(updated);
    const result = await saveNotificationPrefs(updated);
    if (!result.ok) {
      setNotifPrefs(previous);
      Alert.alert("Could not save notification preferences. Please try again.");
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
        <Text style={styles.title}>Settings</Text>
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
          <Section title="Account" hint="How you appear on the wall.">
            <View style={styles.avatarRow}>
              {avatarSrc ? (
                <Image source={{ uri: avatarSrc }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitial}>
                    {form.fullName.trim().charAt(0).toUpperCase() ||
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
              value={form.fullName}
              onChangeText={(value) => setField("fullName", value)}
              maxLength={80}
            />
            <View>
              <Field
                label="Bio"
                value={form.bio}
                onChangeText={(value) => setField("bio", value)}
                maxLength={300}
                multiline
                placeholder="Shopkeeper in Baneshwar. Lost-and-found regular."
              />
              <Text style={styles.counter}>{form.bio.length}/300</Text>
            </View>

            <View>
              <Text style={styles.label}>Email</Text>
              <Text style={styles.mono}>{user?.email ?? "—"}</Text>
            </View>

            <Pressable onPress={() => void onSignOut()} style={styles.dangerButton}>
              <Text style={styles.dangerButtonText}>Sign out</Text>
            </Pressable>
          </Section>

          <Section title="Location" hint="Where your notices appear and how neighbours find you.">
            <Field
              label="City"
              value={form.city}
              onChangeText={(value) => setField("city", value)}
              maxLength={60}
            />
            <Field
              label="Municipality"
              value={form.municipality}
              onChangeText={(value) => setField("municipality", value)}
              maxLength={60}
            />
            <Field
              label="Area or neighbourhood"
              value={form.area}
              onChangeText={(value) => setField("area", value)}
              maxLength={60}
            />
          </Section>

          <Section title="Privacy" hint="Decide who sees your number and who can start a chat.">
            <ToggleRow
              label="Show my phone"
              hint="Your number appears on notices you publish."
              value={showPhone}
              onValueChange={setShowPhone}
            />
            <View>
              <Text style={styles.label}>Who can message you</Text>
              <Segmented
                options={MESSAGE_OPTIONS}
                value={allowMessagesFrom}
                onChange={setAllowMessagesFrom}
              />
            </View>
          </Section>

          <Section
            title="Notifications"
            hint="Choose what reaches this account. Applied when notices are created."
          >
            {NOTIF_GROUPS.map((group) => (
              <ToggleRow
                key={group.key}
                label={group.label}
                value={groupOn(group.types)}
                onValueChange={(next) => void toggleGroup(group.types, next)}
              />
            ))}
          </Section>

          <Section title="Appearance" hint="Light, dark, or follow your phone.">
            <Segmented options={THEME_OPTIONS} value={pref} onChange={setPref} />
          </Section>

          <Section title="Security" hint="At least 8 characters.">
            <Field
              label="Current password"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              maxLength={72}
              secureTextEntry
              autoComplete="password"
            />
            <Field
              label="New password"
              value={newPassword}
              onChangeText={setNewPassword}
              maxLength={72}
              secureTextEntry
              autoComplete="new-password"
            />
            <Field
              label="Confirm password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              maxLength={72}
              secureTextEntry
              autoComplete="new-password"
            />
            <Pressable
              onPress={() => void onChangePassword()}
              disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}
              style={[
                styles.ghostButton,
                (passwordBusy || !currentPassword || !newPassword || !confirmPassword) &&
                  styles.busy,
              ]}
            >
              <Text style={styles.ghostButtonText}>Update password</Text>
            </Pressable>

            {deleting ? (
              <View style={styles.deleteBox}>
                <Text style={styles.deleteTitle}>Delete your account?</Text>
                <Text style={styles.hint}>
                  The account is scheduled for permanent deletion in {DELETION_GRACE_DAYS}{" "}
                  days. Sign in again any time before then to restore it — after that
                  your profile, notices and messages are removed for good.
                </Text>
                {deleteWithGoogle ? (
                  <Pressable
                    onPress={() => void onDeleteAccountGoogle()}
                    disabled={deleteBusy}
                    style={[styles.dangerButton, deleteBusy && styles.busy]}
                    accessibilityRole="button"
                    accessibilityLabel="Confirm with Google and delete account"
                  >
                    <Text style={styles.dangerButtonText}>
                      {deleteBusy ? "Deleting…" : "Confirm with Google & delete"}
                    </Text>
                  </Pressable>
                ) : (
                  <>
                    <Field
                      label="Confirm your password"
                      value={deletePassword}
                      onChangeText={setDeletePassword}
                      maxLength={72}
                      secureTextEntry
                      autoComplete="password"
                      placeholder="Password"
                    />
                    <Pressable
                      onPress={() => void onDeleteAccount()}
                      disabled={deleteBusy || !deletePassword}
                      style={[
                        styles.dangerButton,
                        (deleteBusy || !deletePassword) && styles.busy,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Delete account"
                    >
                      <Text style={styles.dangerButtonText}>
                        {deleteBusy ? "Deleting…" : "Delete account"}
                      </Text>
                    </Pressable>
                  </>
                )}
                <Pressable
                  onPress={() => {
                    setDeleting(false);
                    setDeletePassword("");
                  }}
                  disabled={deleteBusy}
                  style={[styles.ghostButton, deleteBusy && styles.busy]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel account deletion"
                >
                  <Text style={styles.ghostButtonText}>Cancel</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={() => setDeleting(true)}
                style={styles.dangerButton}
                accessibilityRole="button"
                accessibilityLabel="Delete account"
              >
                <Text style={styles.dangerButtonText}>Delete account</Text>
              </Pressable>
            )}
          </Section>

          <Section title="Poster Mode" hint="Apply once to publish notices as a contributor.">
            <Pressable style={styles.row} onPress={() => router.push("/applications")}>
              <Ionicons name="megaphone-outline" size={18} color={palette.ink} />
              <Text style={styles.rowLabel}>Open Poster Mode</Text>
              <Ionicons name="chevron-forward" size={16} color={palette.stone} />
            </Pressable>
          </Section>

          <Pressable
            onPress={() => void onSave()}
            disabled={saving}
            style={[styles.primaryButton, saving && styles.busy]}
          >
            <Text style={styles.primaryButtonText}>
              {saving ? "Saving…" : "Save settings"}
            </Text>
          </Pressable>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const { palette, styles } = useStyles();
  // Collapsed to a title row; tapping expands (settings accordion).
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.section}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        style={styles.sectionHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
      >
        <Text style={styles.sectionTitle}>{title}</Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={palette.stone}
        />
      </Pressable>
      {open && hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {open ? <View style={styles.sectionBody}>{children}</View> : null}
    </View>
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

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { styles } = useStyles();
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}) {
  const { palette, styles } = useStyles();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleText}>
        <Text style={styles.toggleLabel}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: palette.line, true: palette.crimson }}
        thumbColor="#ffffff"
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
      section: {
        backgroundColor: palette.card,
        borderRadius: 16,
        padding: 16,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      sectionTitle: { fontSize: 17, fontWeight: "800", color: palette.ink },
      sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: 24,
      },
      hint: { fontSize: 13, color: palette.inkSoft, marginTop: 2 },
      sectionBody: { marginTop: 12, gap: 14 },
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
      toggleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 4,
      },
      toggleText: { flex: 1, gap: 2 },
      toggleLabel: { fontSize: 15, fontWeight: "600", color: palette.ink },
      segmented: {
        flexDirection: "row",
        backgroundColor: palette.wall,
        borderRadius: 10,
        padding: 3,
        gap: 3,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      segment: { flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: 8 },
      segmentActive: { backgroundColor: palette.board },
      segmentLabel: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
      segmentLabelActive: { color: "#ffffff" },
      row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: palette.wall,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 13,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.line,
      },
      rowLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: palette.ink },
      primaryButton: {
        backgroundColor: palette.ink,
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
      },
      primaryButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
      dangerButton: {
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.crimson,
        paddingVertical: 12,
        alignItems: "center",
      },
      dangerButtonText: { color: palette.crimson, fontSize: 15, fontWeight: "700" },
      deleteBox: {
        gap: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.crimson,
        borderRadius: 12,
        padding: 12,
      },
      deleteTitle: { fontSize: 15, fontWeight: "800", color: palette.crimson },
    }),
);
