import type { PropsWithChildren } from "react";
import { KeyboardAvoidingView, StyleSheet } from "react-native";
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
        // `padding` on both platforms: Android's windowSoftInputMode alone
        // left the composer under the keyboard, so iOS and Android both get
        // the explicit bottom padding (same as the location sheet, which
        // ships `padding` everywhere).
        <KeyboardAvoidingView behavior="padding" style={styles.flex}>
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
