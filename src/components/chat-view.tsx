import type { PropsWithChildren } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type ChatViewProps = PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  keyboard?: boolean;
}>;

export function ChatView({ children, style, keyboard }: ChatViewProps) {
  return (
    <SafeAreaView style={style} edges={["top", "bottom"]}>
      {keyboard ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          {children}
        </KeyboardAvoidingView>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
