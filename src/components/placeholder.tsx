import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { makeStyles } from "@app/lib/theme-context";

export function Placeholder({ title, note }: { title: string; note: string }) {
  const { styles } = useStyles();
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((palette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: palette.wall },
    container: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
    title: { fontSize: 24, fontWeight: "700", color: palette.ink },
    note: { fontSize: 15, color: palette.inkSoft, marginTop: 8, textAlign: "center" },
  }),
);
