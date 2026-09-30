import { Ionicons } from "@expo/vector-icons";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { logInteraction } from "@app/lib/interactions-client";
import { makeStyles } from "@app/lib/theme-context";

type Props = {
  posterId: string;
  phone: string | null;
  whatsapp: string | null;
  url: string | null;
};

/**
 * Contact row: tap-to-call, WhatsApp chat, or the notice's own link — the
 * native counterpart of `poster/src/components/contact-bar.tsx`. Each tap
 * records an interaction for the creator's analytics (fire-and-forget) and
 * then hands the URL to the platform handler, so it works without JS state
 * and survives double taps.
 */
export function ContactBar({ posterId, phone, whatsapp, url }: Props) {
  const { palette, styles } = useStyles();
  if (!phone && !whatsapp && !url) return null;

  const telHref = phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : null;
  const waHref = whatsapp
    ? /wa\.me|https?:/i.test(whatsapp)
      ? whatsapp
      : `https://wa.me/${whatsapp.replace(/\D/g, "")}`
    : null;

  function open(href: string, kind: "call" | "whatsapp" | "contact_reveal") {
    void logInteraction(posterId, kind);
    void Linking.openURL(href).catch(() => {
      // No handler (e.g. WhatsApp missing): nothing to do — the row stays.
    });
  }

  return (
    <View style={styles.row}>
      {telHref ? (
        <Pressable
          onPress={() => open(telHref, "call")}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel="Call"
        >
          <Ionicons name="call-outline" size={16} color={palette.ink} />
          <Text style={styles.buttonText}>Call</Text>
        </Pressable>
      ) : null}
      {waHref ? (
        <Pressable
          onPress={() => open(waHref, "whatsapp")}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel="WhatsApp"
        >
          <Ionicons name="logo-whatsapp" size={16} color={palette.ink} />
          <Text style={styles.buttonText}>WhatsApp</Text>
        </Pressable>
      ) : null}
      {url ? (
        <Pressable
          onPress={() => open(url, "contact_reveal")}
          style={styles.button}
          accessibilityRole="link"
          accessibilityLabel="Visit link"
        >
          <Ionicons name="globe-outline" size={16} color={palette.ink} />
          <Text style={styles.buttonText}>Visit link</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.line,
    },
    button: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: palette.line,
      backgroundColor: palette.wall,
    },
    buttonText: { fontSize: 14, fontWeight: "600", color: palette.ink },
  }),
);
