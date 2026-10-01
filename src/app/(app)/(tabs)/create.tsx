import { Ionicons } from "@expo/vector-icons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { formatDateTime, placeLabel } from "@/lib/format";
import { imageUrl } from "@/lib/image";
import { plainError } from "@app/lib/errors";
import { supabase } from "@app/lib/supabase/client";
import {
  createPoster,
  updatePoster,
  type CreatePosterInput,
} from "@app/lib/posters-client";
import { isUuid } from "@app/lib/results";
import { makeStyles } from "@app/lib/theme-context";
import { uploadErrorMessage, uploadImage } from "@app/lib/upload-client";

/**
 * The composer — mobile twin of `poster/src/components/poster-composer.tsx`
 * plus the create page's data loading (`poster/src/app/(app)/create/page.tsx`).
 *
 * Same fields, same zod schema (`@/lib/validation/posters`), same upload
 * route, same success/error copy as the web form; only the shell differs:
 * web lays the sections out in one scroll, mobile walks them as four steps
 * (The notice → Place → Contact → Publish) so each fits a phone screen —
 * photos, title, details and category share the first step, and photos stay
 * optional so a text-only notice publishes. All field state lives in this
 * one component, so moving back and forth between steps never loses what was
 * typed.
 *
 * Photos compress on-device (`expo-image-manipulator`, ≤1600 px longest
 * side, JPEG) before `POST /api/upload`, with real per-photo progress from
 * the XHR client, cancel on remove and Retry on failure — the browser flow
 * used `browser-image-compression` for the same job.
 */

type CategoryOption = {
  id: string;
  name: string;
  name_ne: string | null;
  icon: string | null;
  color: string | null;
};

/** Everything the composer needs to prefill when revising an own notice. */
type EditPosterData = {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  imagePaths: string[];
  imageWidth: number | null;
  imageHeight: number | null;
  lat: number | null;
  lng: number | null;
  locationLabel: string | null;
  locationPrivacy: "exact" | "approximate" | "area";
  city: string | null;
  municipality: string | null;
  area: string | null;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  contactUrl: string | null;
  visibility: "public" | "unlisted";
  expiresAt: string | null;
};

type PhotoItem = {
  key: string;
  /** Local file (new) or remote URL (edit prefill) shown in the tile. */
  previewUrl: string;
  path: string | null;
  width: number | null;
  height: number | null;
  status: "uploading" | "done" | "error";
  /** XHR fraction 0..1; null until bytes start moving. */
  progress: number | null;
  /** Original picker/camera file — retry re-runs compression from here. */
  rawUri: string | null;
  sourceWidth: number;
  sourceHeight: number;
  errorMessage: string | null;
};

type Privacy = "exact" | "approximate" | "area";
type Visibility = "public" | "unlisted";

type Banner = { tone: "error" | "ok"; text: string } | null;

const MAX_PHOTOS = 8;
const COMPRESSION_LIMIT = 1600;

const STEPS = [
  {
    title: "The notice",
    hint: `Title, details, photos and category in one go. Photos are optional — a text-only notice is fine. Up to ${MAX_PHOTOS}, compressed on your device before upload.`,
  },
  {
    title: "Place",
    hint: "Attach a point only if it helps people find this. Your exact location is never stored with the poster.",
  },
  { title: "Contact", hint: "How people reach you. Leave blank to hide." },
  { title: "Publish", hint: "Who sees it, and for how long." },
];

const PRIVACY_OPTIONS: { value: Privacy; label: string }[] = [
  { value: "area", label: "Rough area" },
  { value: "approximate", label: "About 1 km" },
  { value: "exact", label: "Exact point" },
];

const VISIBILITY_OPTIONS: { value: Visibility; label: string }[] = [
  { value: "public", label: "On the wall" },
  { value: "unlisted", label: "Link only" },
];

const EXPIRY_OPTIONS: { value: number; label: string }[] = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
];

/**
 * Compress to JPEG like the web's `browser-image-compression` call
 * (maxWidthOrHeight 1600): only downscale — never enlarge — and always
 * re-encode so HEIC/whatever the camera produced leaves as JPEG.
 */
async function compressPhoto(
  rawUri: string,
  sourceWidth: number,
  sourceHeight: number,
): Promise<{ uri: string; width: number; height: number }> {
  const context = ImageManipulator.manipulate(rawUri);
  if (sourceWidth > 0 && sourceHeight > 0) {
    if (sourceWidth >= sourceHeight) {
      if (sourceWidth > COMPRESSION_LIMIT) context.resize({ width: COMPRESSION_LIMIT });
    } else if (sourceHeight > COMPRESSION_LIMIT) {
      context.resize({ height: COMPRESSION_LIMIT });
    }
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.8,
  });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

/** Web's inline toast map for create/update failures, verbatim, plus zod sentences. */
function publishErrorMessage(error: string, isEdit: boolean): string {
  const messages: Record<string, string> = {
    auth: "Sign in to publish your poster.",
    rate_limited:
      "You have reached today's posting limit (20 per day). Try again tomorrow.",
    invalid_category: "Pick one of the available categories.",
    invalid_image: "Those photos were not uploaded from this device.",
    not_found: "That notice is no longer on the wall.",
    bad_id: "That notice is not available.",
  };
  const known = messages[error];
  if (known) return known;
  // Zod schema issues and sanitised engine errors surface as human
  // sentences (they contain spaces) and pass through; bare snake_case
  // codes fall through to the generic label like the web, and anything
  // still smelling like internals is replaced by `plainError`.
  if (/\s/.test(error)) {
    return plainError(
      error,
      isEdit
        ? "Could not save your changes. Try again."
        : "Could not publish your poster. Try again.",
    );
  }
  return isEdit ? "Could not save your changes. Try again." : "Could not publish your poster. Try again.";
}

function DefaultLabel({ label, required }: { label: string; required?: boolean }) {
  const { styles } = useStyles();
  return (
    <Text style={styles.label}>
      {label}
      {required ? <Text style={styles.labelRequired}> *</Text> : null}
    </Text>
  );
}

function Field({
  label,
  required,
  ...props
}: { label: string; required?: boolean } & TextInputProps) {
  const { palette, styles } = useStyles();
  return (
    <View style={styles.field}>
      <DefaultLabel label={label} required={required} />
      <TextInput
        placeholderTextColor={palette.stone}
        style={styles.input}
        {...props}
      />
    </View>
  );
}

function Options<T extends string | number>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  hint?: string;
}) {
  const { styles } = useStyles();
  return (
    <View style={styles.field}>
      <DefaultLabel label={label} />
      <View style={styles.optionsRow}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              onPress={() => onChange(option.value)}
              style={[styles.option, active && styles.optionActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.optionText, active && styles.optionTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export default function CreateScreen() {
  const { palette, styles } = useStyles();
  const params = useLocalSearchParams<{ edit?: string }>();
  const editId = typeof params.edit === "string" && isUuid(params.edit) ? params.edit : null;
  const isEdit = editId !== null;

  const [booting, setBooting] = useState(true);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [edit, setEdit] = useState<EditPosterData | null>(null);

  const [step, setStep] = useState(0);
  const [banner, setBanner] = useState<Banner>(null);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [city, setCity] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [area, setArea] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [privacy, setPrivacy] = useState<Privacy>("area");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [url, setUrl] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("public");
  // 0 = "leave expiry as is" (edit mode default); create mode starts at 30.
  const [expiresInDays, setExpiresInDays] = useState(0);

  const cancelsRef = useRef(new Map<string, () => void>());
  const submittingRef = useRef(false);
  const publishedIdRef = useRef<string | null>(null);

  const uploading = photos.some((photo) => photo.status === "uploading");
  const hasFailedPhotos = photos.some((photo) => photo.status === "error");
  const readyPhotos = photos.filter(
    (photo): photo is PhotoItem & { path: string } =>
      photo.status === "done" && photo.path !== null,
  );

  // Boot: categories + preference defaults (+ the own notice when editing).
  // Everything reads after an await, so no setState lands pre-await here.
  useEffect(() => {
    let active = true;
    void (async () => {
      const userId = (await supabase.auth.getSession()).data.session?.user.id ?? null;
      const [categoryResult, prefsResult, profileResult] = await Promise.all([
        supabase
          .from("categories")
          .select("id, name, name_ne, icon, color")
          .order("sort_order"),
        userId
          ? supabase
              .from("user_preferences")
              .select("city, municipality, area")
              .eq("user_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        userId
          ? supabase
              .from("profiles")
              .select("city, municipality, area")
              .eq("id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (!active) return;

      const prefs = prefsResult.data;
      const profile = profileResult.data;
      const defaults = {
        city: prefs?.city ?? profile?.city ?? "",
        municipality: prefs?.municipality ?? profile?.municipality ?? "",
        area: prefs?.area ?? profile?.area ?? "",
      };
      setCategories((categoryResult.data ?? []) as CategoryOption[]);
      setCity(defaults.city);
      setMunicipality(defaults.municipality);
      setArea(defaults.area);

      if (editId) {
        // RLS already restricts the select to one's own rows; the explicit
        // creator filter makes a foreign id a straight miss instead of a
        // silent empty prefill (the web responds with notFound()).
        const { data } = await supabase
          .from("posters")
          .select(
            "id, title, description, category_id, image_path, image_width, image_height, image_paths, lat, lng, location_label, location_privacy, city, municipality, area, contact_phone, contact_whatsapp, contact_url, visibility, expires_at",
          )
          .eq("id", editId)
          .eq("creator_id", userId ?? "")
          .maybeSingle();
        if (!active) return;
        if (!data) {
          setBooting(false);
          Alert.alert("Notice not found", "That notice is not on the wall.", [
            { text: "OK", onPress: leave },
          ]);
          return;
        }
        const imagePaths = data.image_paths?.length
          ? data.image_paths
          : data.image_path
            ? [data.image_path]
            : [];
        setEdit({
          id: data.id,
          title: data.title,
          description: data.description ?? "",
          categoryId: data.category_id,
          imagePaths,
          imageWidth: data.image_width,
          imageHeight: data.image_height,
          lat: data.lat,
          lng: data.lng,
          locationLabel: data.location_label,
          locationPrivacy: data.location_privacy,
          city: data.city,
          municipality: data.municipality,
          area: data.area,
          contactPhone: data.contact_phone,
          contactWhatsapp: data.contact_whatsapp,
          contactUrl: data.contact_url,
          visibility: data.visibility,
          expiresAt: data.expires_at,
        });
        setTitle(data.title);
        setDescription(data.description ?? "");
        setCategoryId(data.category_id);
        setPhotos(
          imagePaths.map((path, index) => ({
            key: `edit-${index}`,
            previewUrl: imageUrl("posters", path),
            path,
            width: index === 0 ? data.image_width : null,
            height: index === 0 ? data.image_height : null,
            status: "done" as const,
            progress: null,
            rawUri: null,
            sourceWidth: 0,
            sourceHeight: 0,
            errorMessage: null,
          })),
        );
        setCity(data.city ?? defaults.city);
        setMunicipality(data.municipality ?? defaults.municipality);
        setArea(data.area ?? defaults.area);
        setLocationLabel(data.location_label ?? "");
        setLat(data.lat);
        setLng(data.lng);
        setPrivacy(data.location_privacy);
        setPhone(data.contact_phone ?? "");
        setWhatsapp(data.contact_whatsapp ?? "");
        setUrl(data.contact_url ?? "");
        setVisibility(data.visibility);
        setExpiresInDays(0);
      }
      setBooting(false);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  // Any upload still in flight is aborted when the screen goes away.
  useEffect(() => {
    const cancels = cancelsRef.current;
    return () => {
      for (const cancel of cancels.values()) cancel();
      cancels.clear();
    };
  }, []);

  function showError(text: string) {
    setBanner({ tone: "error", text });
  }

  function showNotice(text: string) {
    setBanner({ tone: "ok", text });
  }

  function leave() {
    if (publishedIdRef.current) {
      router.replace({
        pathname: "/poster/[id]",
        params: { id: publishedIdRef.current },
      });
      return;
    }
    if (edit) {
      router.replace({ pathname: "/poster/[id]", params: { id: edit.id } });
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  async function runUpload(key: string, rawUri: string, sourceWidth: number, sourceHeight: number) {
    try {
      const compressed = await compressPhoto(rawUri, sourceWidth, sourceHeight);
      setPhotos((current) =>
        current.map((photo) =>
          photo.key === key
            ? {
                ...photo,
                previewUrl: compressed.uri,
                width: compressed.width,
                height: compressed.height,
                progress: 0,
              }
            : photo,
        ),
      );
      const ticket = uploadImage("posters", compressed.uri, {
        mimeType: "image/jpeg",
        filename: `${key}.jpg`,
        onProgress: (fraction) =>
          setPhotos((current) =>
            current.map((photo) =>
              photo.key === key ? { ...photo, progress: fraction } : photo,
            ),
          ),
      });
      cancelsRef.current.set(key, ticket.cancel);
      const result = await ticket.result;
      cancelsRef.current.delete(key);
      if (result.ok) {
        setPhotos((current) =>
          current.map((photo) =>
            photo.key === key
              ? { ...photo, path: result.path, status: "done", progress: 1 }
              : photo,
          ),
        );
        return;
      }
      setPhotos((current) =>
        current.map((photo) =>
          photo.key === key
            ? {
                ...photo,
                status: "error",
                progress: null,
                errorMessage: uploadErrorMessage(result.error),
              }
            : photo,
        ),
      );
    } catch {
      setPhotos((current) =>
        current.map((photo) =>
          photo.key === key
            ? {
                ...photo,
                status: "error",
                progress: null,
                errorMessage: "Upload failed. Check your connection and try again.",
              }
            : photo,
        ),
      );
    }
  }

  function addPhoto(rawUri: string, sourceWidth: number, sourceHeight: number) {
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setPhotos((current) => [
      ...current,
      {
        key,
        previewUrl: rawUri,
        path: null,
        width: null,
        height: null,
        status: "uploading",
        progress: null,
        rawUri,
        sourceWidth,
        sourceHeight,
        errorMessage: null,
      },
    ]);
    void runUpload(key, rawUri, sourceWidth, sourceHeight);
  }

  function removePhoto(key: string) {
    cancelsRef.current.get(key)?.();
    cancelsRef.current.delete(key);
    setPhotos((current) => current.filter((photo) => photo.key !== key));
  }

  function retryPhoto(key: string) {
    const target = photos.find((photo) => photo.key === key);
    if (!target?.rawUri) return;
    setPhotos((current) =>
      current.map((photo) =>
        photo.key === key
          ? { ...photo, status: "uploading", progress: null, errorMessage: null }
          : photo,
      ),
    );
    void runUpload(key, target.rawUri, target.sourceWidth, target.sourceHeight);
  }

  async function pickFromLibrary() {
    setBanner(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showError("Photo library permission is needed to add photos.");
      return;
    }
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      showError(`A notice can carry up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 1,
    });
    if (result.canceled) return;
    if (result.assets.length > room) {
      showError(`A notice can carry up to ${MAX_PHOTOS} photos — extra picks were skipped.`);
    }
    for (const asset of result.assets.slice(0, room)) {
      addPhoto(asset.uri, asset.width ?? 0, asset.height ?? 0);
    }
  }

  async function takePhoto() {
    setBanner(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showError("Camera permission is needed to take a photo.");
      return;
    }
    if (photos.length >= MAX_PHOTOS) {
      showError(`A notice can carry up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 1 });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (asset) addPhoto(asset.uri, asset.width ?? 0, asset.height ?? 0);
  }

  async function locateMe() {
    setBanner(null);
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        showError("Location permission is off. You can still add a place.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLat(position.coords.latitude);
      setLng(position.coords.longitude);
      showNotice("Location attached");
    } catch {
      showError("Could not read your location. You can still add a place.");
    } finally {
      setLocating(false);
    }
  }

  function onBack() {
    setBanner(null);
    setStep((current) => Math.max(0, current - 1));
  }

  function onContinue() {
    if (publishedIdRef.current) {
      leave();
      return;
    }
    setBanner(null);
    if (step === 0 && title.trim().length < 5) {
      showError("Give your notice a title of at least 5 characters.");
      return;
    }
    if (step === 0 && !categoryId) {
      showError("Please add a category first.");
      return;
    }
    setStep((current) => Math.min(STEPS.length - 1, current + 1));
  }

  async function onSubmit() {
    if (publishedIdRef.current) {
      leave();
      return;
    }
    if (submittingRef.current) return;
    setBanner(null);

    const missing: string[] = [];
    if (title.trim().length < 3) missing.push("a title");
    if (!categoryId) missing.push("a category");
    if (uploading) missing.push("the photos to finish uploading");
    if (missing.length > 0) {
      showError(`Please add ${missing.join(", ")} first.`);
      return;
    }
    if (hasFailedPhotos) {
      showError("Some photos failed to upload — retry or remove them.");
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const payload: CreatePosterInput = {
        title: title.trim(),
        description: description.trim() || undefined,
        categoryId,
        imagePaths: readyPhotos.length
          ? readyPhotos.map((photo) => photo.path)
          : undefined,
        imageWidth: readyPhotos[0]?.width ?? undefined,
        imageHeight: readyPhotos[0]?.height ?? undefined,
        lat: lat ?? undefined,
        lng: lng ?? undefined,
        locationLabel: locationLabel.trim() || undefined,
        locationPrivacy: privacy,
        city: city.trim() || undefined,
        municipality: municipality.trim() || undefined,
        area: area.trim() || undefined,
        contactPhone: phone.trim() || undefined,
        contactWhatsapp: whatsapp.trim() || undefined,
        contactUrl: url.trim() || undefined,
        visibility,
        // 0 means "leave expiry as is" — omit the key so the column is untouched.
        expiresInDays: expiresInDays > 0 ? expiresInDays : undefined,
      };
      const result = edit
        ? await updatePoster(edit.id, payload)
        : await createPoster(payload);

      if (result.ok) {
        publishedIdRef.current = result.posterId;
        submittingRef.current = false;
        setSubmitting(false);
        Alert.alert(edit ? "Changes saved" : "Poster published", undefined, [
          {
            text: "OK",
            onPress: () =>
              router.replace({
                pathname: "/poster/[id]",
                params: { id: result.posterId },
              }),
          },
        ]);
        return;
      }
      showError(publishErrorMessage(result.error, isEdit));
      submittingRef.current = false;
      setSubmitting(false);
    } catch {
      showError(
        edit
          ? "Could not save your changes. Try again."
          : "Could not publish your poster. Try again.",
      );
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.booting}>
          <ActivityIndicator size="large" color={palette.inkSoft} />
        </View>
      </SafeAreaView>
    );
  }

  const stepMeta = STEPS[step];
  const category = categories.find((item) => item.id === categoryId) ?? null;
  const summaryPlace = placeLabel([
    locationLabel.trim() || null,
    area.trim() || null,
    municipality.trim() || null,
    city.trim() || null,
  ]);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <Text style={styles.headerTitle}>{isEdit ? "Edit notice" : "New poster"}</Text>
            <Pressable onPress={leave} hitSlop={8} accessibilityRole="button">
              <Text style={styles.headerCancel}>Cancel</Text>
            </Pressable>
          </View>
          <Text style={styles.headerStep}>
            {`Step ${step + 1} of ${STEPS.length} · ${stepMeta.title}`}
          </Text>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionTitle}>{stepMeta.title}</Text>
          <Text style={styles.sectionHint}>{stepMeta.hint}</Text>

          {banner ? (
            <View
              style={[
                styles.banner,
                { backgroundColor: banner.tone === "error" ? "#fdecec" : "#e7f6ef" },
              ]}
            >
              <Text
                style={[
                  styles.bannerText,
                  { color: banner.tone === "error" ? "#a4161a" : "#0a6b47" },
                ]}
              >
                {banner.text}
              </Text>
            </View>
          ) : null}

          {step === 0 ? (
            <View style={styles.stepBlock}>
              {photos.length > 0 ? (
                <View style={styles.photoGrid}>
                  {photos.map((photo, index) => (
                    <View key={photo.key} style={styles.photoTile}>
                      <Image
                        source={{ uri: photo.previewUrl }}
                        style={styles.photoImage}
                        resizeMode="cover"
                      />
                      {index === 0 ? (
                        <View style={styles.coverBadge}>
                          <Text style={styles.coverBadgeText}>Cover</Text>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => removePhoto(photo.key)}
                        style={styles.removeButton}
                        hitSlop={6}
                        accessibilityLabel={`Remove photo ${index + 1}`}
                      >
                        <Ionicons name="close" size={16} color={palette.ink} />
                      </Pressable>

                      {photo.status === "uploading" ? (
                        <View style={styles.photoOverlay}>
                          {photo.progress !== null ? (
                            <View style={styles.progressWrap}>
                              <View
                                style={[
                                  styles.progressFill,
                                  { width: `${Math.round(photo.progress * 100)}%` },
                                ]}
                              />
                              <Text style={styles.progressText}>
                                {`${Math.round(photo.progress * 100)}%`}
                              </Text>
                            </View>
                          ) : (
                            <ActivityIndicator color={palette.crimson} />
                          )}
                        </View>
                      ) : null}

                      {photo.status === "error" ? (
                        <View style={styles.photoOverlay}>
                          <Text style={styles.photoErrorText}>
                            {photo.errorMessage ?? "Upload failed."}
                          </Text>
                          {photo.rawUri ? (
                            <Pressable
                              onPress={() => retryPhoto(photo.key)}
                              style={styles.retryButton}
                              accessibilityRole="button"
                            >
                              <Ionicons name="refresh" size={15} color={palette.ink} />
                              <Text style={styles.retryText}>Retry upload</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.dropzone}>
                  <Ionicons name="images-outline" size={28} color={palette.inkSoft} />
                  <Text style={styles.dropzoneTitle}>Add photos</Text>
                  <Text style={styles.dropzoneHint}>
                    {`JPEG, PNG, HEIC — up to ${MAX_PHOTOS} photos, 8 MB each`}
                  </Text>
                </View>
              )}

              <View style={styles.photoActions}>
                {photos.length < MAX_PHOTOS ? (
                  <>
                    <Pressable
                      onPress={() => void pickFromLibrary()}
                      style={styles.primarySmall}
                      accessibilityRole="button"
                    >
                      <Ionicons name="images-outline" size={16} color="#ffffff" />
                      <Text style={styles.primarySmallText}>
                        {photos.length > 0
                          ? `Add more (${MAX_PHOTOS - photos.length} left)`
                          : "Choose from library"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void takePhoto()}
                      style={styles.secondarySmall}
                      accessibilityRole="button"
                    >
                      <Ionicons name="camera-outline" size={16} color={palette.ink} />
                      <Text style={styles.secondarySmallText}>Camera</Text>
                    </Pressable>
                  </>
                ) : null}
              </View>

              {photos.length > 0 && photos.every((photo) => photo.status === "done") ? (
                <Text style={styles.readyText}>
                  {`Ready — ${photos.length} photo${photos.length === 1 ? "" : "s"}.`}
                </Text>
              ) : null}
            </View>
          ) : null}

          {step === 0 ? (
            <View style={styles.stepBlock}>
              <Field
                label="Title"
                required
                value={title}
                onChangeText={setTitle}
                placeholder="Two-bedroom flat near Ratna Park"
                maxLength={120}
                autoCapitalize="sentences"
              />
              <View style={styles.field}>
                <DefaultLabel label="Details" />
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Dates, timings, contact hours — anything people need to know."
                  placeholderTextColor={palette.stone}
                  maxLength={4000}
                  multiline
                  style={[styles.input, styles.textarea]}
                />
              </View>
            </View>
          ) : null}

          {step === 0 ? (
            <View style={styles.stepBlock}>
              <DefaultLabel label="Category" required />
              <View style={styles.chipWrap}>
                {categories.map((item) => {
                  const active = item.id === categoryId;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => setCategoryId(item.id)}
                      style={[styles.chip, active && styles.chipActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <View
                        style={[
                          styles.chipDot,
                          { backgroundColor: item.color ?? palette.inkSoft },
                        ]}
                      />
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.name}
                      </Text>
                      {item.name_ne ? (
                        <Text style={[styles.chipAlt, active && styles.chipTextActive]}>
                          {item.name_ne}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {step === 1 ? (
            <View style={styles.stepBlock}>
              <Field
                label="City"
                value={city}
                onChangeText={setCity}
                maxLength={60}
              />
              <Field
                label="Municipality"
                value={municipality}
                onChangeText={setMunicipality}
                maxLength={60}
              />
              <Field
                label="Area or neighbourhood"
                value={area}
                onChangeText={setArea}
                placeholder="Baneshwar, Kathmandu"
                maxLength={60}
              />
              <Field
                label="Place name (shown publicly)"
                value={locationLabel}
                onChangeText={setLocationLabel}
                placeholder="Near Ratna Park"
                maxLength={200}
              />

              <View style={styles.locationRow}>
                  <Pressable
                    onPress={() => void locateMe()}
                    disabled={locating}
                    style={styles.secondarySmall}
                    accessibilityRole="button"
                    accessibilityLabel="Use my current location"
                  >
                  {locating ? (
                    <ActivityIndicator size="small" color={palette.ink} />
                  ) : (
                    <Ionicons name="locate-outline" size={16} color={palette.ink} />
                  )}
                  <Text style={styles.secondarySmallText}>
                    {lat !== null ? "Location attached" : "Use my location"}
                  </Text>
                </Pressable>
                {lat !== null ? (
                  <Pressable
                    onPress={() => {
                      setLat(null);
                      setLng(null);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.linkText}>Remove point</Text>
                  </Pressable>
                ) : null}
              </View>

              <Options
                label="How precise should the published point be?"
                value={privacy}
                options={PRIVACY_OPTIONS}
                onChange={setPrivacy}
                hint={
                  lat !== null
                    ? "The true point is stored separately; only the redacted version goes on the poster."
                    : "Add a point with \u201cUse my location\u201d to control map precision."
                }
              />
            </View>
          ) : null}

          {step === 2 ? (
            <View style={styles.stepBlock}>
              <Field
                label="Phone"
                value={phone}
                onChangeText={setPhone}
                placeholder="98XXXXXXXX"
                maxLength={30}
                keyboardType="phone-pad"
              />
              <Field
                label="WhatsApp"
                value={whatsapp}
                onChangeText={setWhatsapp}
                placeholder="98XXXXXXXX"
                maxLength={30}
                keyboardType="phone-pad"
              />
              <Field
                label="Website or link"
                value={url}
                onChangeText={setUrl}
                placeholder="https://…"
                maxLength={300}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          ) : null}

          {step === 3 ? (
            <View style={styles.stepBlock}>
              <Options
                label="Visibility"
                value={visibility}
                options={VISIBILITY_OPTIONS}
                onChange={setVisibility}
              />
              <Options
                label="Expires after"
                value={expiresInDays === 0 && !isEdit ? 30 : expiresInDays}
                options={
                  isEdit ? [{ value: 0, label: "Leave as is" }, ...EXPIRY_OPTIONS] : EXPIRY_OPTIONS
                }
                onChange={setExpiresInDays}
                hint={
                  isEdit
                    ? edit?.expiresAt
                      ? `Currently expires ${formatDateTime(edit.expiresAt).split(",")[0]} — pick a new duration to reset it.`
                      : "This notice has no expiry; leave as is to keep it that way."
                    : undefined
                }
              />

              <View style={styles.summary}>
                <Text style={styles.summaryTitle} numberOfLines={2}>
                  {title.trim() || "Untitled notice"}
                </Text>
                <Text style={styles.summaryRow}>
                  {[category?.name ?? "No category", summaryPlace]
                    .filter((part) => part)
                    .join(" · ")}
                </Text>
                <Text style={styles.summaryRow}>
                  {`${readyPhotos.length} photo${readyPhotos.length === 1 ? "" : "s"} · ${
                    visibility === "public" ? "On the wall" : "Link only"
                  } · ${
                    expiresInDays > 0 ? `expires in ${expiresInDays} days` : isEdit ? "expiry unchanged" : "no expiry"
                  }`}
                </Text>
                <Text style={styles.summaryRow}>
                  {[
                    phone.trim() ? "Phone" : null,
                    whatsapp.trim() ? "WhatsApp" : null,
                    url.trim() ? "Link" : null,
                  ]
                    .filter((part) => part)
                    .join(" · ") || "No contact"}
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          {step > 0 ? (
            <Pressable
              onPress={onBack}
              disabled={submitting}
              style={styles.footerBack}
              accessibilityRole="button"
            >
              <Ionicons name="chevron-back" size={18} color={palette.ink} />
              <Text style={styles.footerBackText}>Back</Text>
            </Pressable>
          ) : null}

          {step < STEPS.length - 1 ? (
            <Pressable
              onPress={onContinue}
              disabled={submitting}
              style={styles.footerPrimary}
              accessibilityRole="button"
            >
              <Text style={styles.footerPrimaryText}>Continue</Text>
              <Ionicons name="chevron-forward" size={18} color="#ffffff" />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void onSubmit()}
              disabled={submitting || uploading}
              style={[styles.footerPrimary, (submitting || uploading) && styles.footerDisabled]}
              accessibilityRole="button"
            >
              {submitting ? <ActivityIndicator size="small" color="#ffffff" /> : null}
              <Text style={styles.footerPrimaryText}>
                {submitting
                  ? "Saving…"
                  : edit
                    ? "Save changes"
                    : "Publish poster"}
              </Text>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    safe: { flex: 1, backgroundColor: palette.card },
    booting: { flex: 1, alignItems: "center", justifyContent: "center" },
    header: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.line,
      backgroundColor: palette.card,
    },
    headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    headerTitle: { fontSize: 20, fontWeight: "800", color: palette.ink },
    headerCancel: { fontSize: 15, fontWeight: "600", color: palette.inkSoft },
    headerStep: { marginTop: 4, fontSize: 12, fontWeight: "600", color: palette.stone },
    content: { padding: 16, paddingBottom: 32 },
    sectionTitle: { fontSize: 24, fontWeight: "800", color: palette.ink },
    sectionHint: { marginTop: 4, fontSize: 14, lineHeight: 20, color: palette.inkSoft },
    banner: {
      marginTop: 12,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    bannerText: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
    stepBlock: { marginTop: 16, gap: 14 },
    field: { gap: 6 },
    label: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      textTransform: "uppercase",
      color: palette.stone,
    },
    labelRequired: { color: palette.crimson },
    input: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      borderRadius: 8,
      backgroundColor: palette.card,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      color: palette.ink,
    },
    textarea: { minHeight: 120, textAlignVertical: "top" },
    hint: { fontSize: 12, lineHeight: 17, color: palette.stone },
    optionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    option: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    optionActive: { backgroundColor: palette.board, borderColor: palette.board },
    optionText: { fontSize: 13, fontWeight: "600", color: palette.inkSoft },
    optionTextActive: { color: "#ffffff" },
    dropzone: {
      alignItems: "center",
      gap: 6,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: palette.line,
      backgroundColor: palette.wall,
      paddingVertical: 32,
      paddingHorizontal: 16,
    },
    dropzoneTitle: { fontSize: 15, fontWeight: "700", color: palette.inkSoft },
    dropzoneHint: { fontSize: 12, color: palette.stone, textAlign: "center" },
    photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    photoTile: {
      width: "48%",
      aspectRatio: 1.5,
      borderRadius: 10,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    photoImage: { width: "100%", height: "100%" },
    coverBadge: {
      position: "absolute",
      top: 6,
      left: 6,
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    coverBadgeText: {
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 0.8,
      textTransform: "uppercase",
      color: palette.ink,
    },
    removeButton: {
      position: "absolute",
      top: 6,
      right: 6,
      width: 26,
      height: 26,
      borderRadius: 4,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
    },
    photoOverlay: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: "rgba(255,255,255,0.82)",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 8,
    },
    progressWrap: { width: "70%", alignItems: "center", gap: 4 },
    progressFill: { height: 4, borderRadius: 2, backgroundColor: palette.crimson },
    progressText: { fontSize: 12, fontWeight: "700", color: palette.ink },
    photoErrorText: { fontSize: 12, lineHeight: 17, color: palette.inkSoft, textAlign: "center" },
    retryButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.card,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    retryText: { fontSize: 13, fontWeight: "600", color: palette.ink },
    photoActions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    primarySmall: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: palette.ink,
      borderRadius: 8,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    primarySmallText: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
    secondarySmall: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.card,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    secondarySmallText: { fontSize: 14, fontWeight: "600", color: palette.ink },
    readyText: { fontSize: 12, fontWeight: "600", color: palette.moss },
    locationRow: { flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" },
    linkText: { fontSize: 14, fontWeight: "600", color: palette.inkSoft, textDecorationLine: "underline" },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.card,
    },
    chipActive: { borderWidth: 1.5, borderColor: palette.ink },
    chipDot: { width: 10, height: 10, borderRadius: 3 },
    chipText: { fontSize: 14, fontWeight: "600", color: palette.inkSoft },
    chipTextActive: { color: palette.ink },
    chipAlt: { fontSize: 13, color: palette.stone },
    summary: {
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
      padding: 14,
      gap: 4,
    },
    summaryTitle: { fontSize: 16, fontWeight: "700", color: palette.ink },
    summaryRow: { fontSize: 13, lineHeight: 19, color: palette.inkSoft },
    footer: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
      backgroundColor: palette.card,
    },
    footerBack: {
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
      paddingHorizontal: 10,
      paddingVertical: 10,
    },
    footerBackText: { fontSize: 15, fontWeight: "600", color: palette.ink },
    footerPrimary: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      marginLeft: "auto",
      backgroundColor: palette.ink,
      borderRadius: 10,
      paddingHorizontal: 22,
      paddingVertical: 13,
      minWidth: 150,
    },
    footerDisabled: { opacity: 0.6 },
    footerPrimaryText: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
  }),
);
