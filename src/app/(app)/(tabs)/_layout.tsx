import { Ionicons } from "@expo/vector-icons";
import { StyleSheet } from "react-native";
import type { ColorValue } from "react-native";
import { TopTabs } from "expo-router/js-top-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, makeStyles } from "@app/lib/theme-context";

/**
 * Swipeable footer (spec §56–§57): Home, Create, Messages and Profile as
 * one horizontally paged group with the bar pinned to the bottom — the
 * TikTok-style footer. Detail routes are pushed by the (app) Stack above
 * this group, so the bar exists only on these four screens. tab-view lays
 * each item out as an icon over its label in equal-width columns, matching
 * the previous JS bottom tabs.
 */
export default function TabsLayout() {
  const { styles } = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <TopTabs
      initialRouteName="index"
      backBehavior="firstRoute"
      // Navigator-level prop (not a screenOption): moves the bar from
      // material-top-tabs' default top position to the bottom.
      tabBarPosition="bottom"
      screenOptions={{
        // Tab labels render outside StyleSheet.create, so the body-font
        // injection in theme-context never reaches them — set Mukta here
        // or they fall back to the system font.
        tabBarLabelStyle: { fontFamily: fonts.sans },
        tabBarActiveTintColor: styles.tabActive.color,
        tabBarInactiveTintColor: styles.tabInactive.color,
        tabBarStyle: [
          styles.tabBar,
          // The vendored material-top-tabs never pads for the Android
          // gesture bar (edge-to-edge), so add the bottom inset by hand.
          { paddingBottom: insets.bottom },
        ],
        // The default primary-coloured swipe indicator was never part of
        // the old footer — keep it invisible.
        tabBarIndicatorStyle: { backgroundColor: "transparent" },
        // Each scene's default background is the React Navigation theme's
        // (always light) — repaint it so paging never flashes white in
        // dark mode. The screens paint over it with their own colors.
        sceneStyle: styles.scene,
      }}
    >
      <TopTabs.Screen
        name="index"
        options={{
          title: "Home",
          // TopTabs.Screen is typed via the generic `Screen<TOptions>`, so
          // the literal is inferred before it is contextually typed — the
          // icon params need an explicit annotation to keep TS7031 quiet.
          tabBarIcon: ({ color }: { color: ColorValue }) => (
            <Ionicons name="newspaper" color={color} size={24} />
          ),
        }}
      />
      <TopTabs.Screen
        name="create"
        options={{
          title: "Create",
          tabBarIcon: ({ color }: { color: ColorValue }) => (
            <Ionicons name="add-circle" color={color} size={24} />
          ),
        }}
      />
      <TopTabs.Screen
        name="messages"
        options={{
          title: "Messages",
          tabBarIcon: ({ color }: { color: ColorValue }) => (
            <Ionicons name="chatbubbles" color={color} size={24} />
          ),
        }}
      />
      <TopTabs.Screen
        name="profile/index"
        options={{
          title: "Profile",
          tabBarIcon: ({ color }: { color: ColorValue }) => (
            <Ionicons name="person" color={color} size={24} />
          ),
        }}
      />
    </TopTabs>
  );
}

const useStyles = makeStyles((palette) => ({
  tabActive: { color: palette.ink },
  tabInactive: { color: palette.stone },
  tabBar: {
    backgroundColor: palette.card,
    borderTopColor: palette.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  scene: { backgroundColor: palette.wall },
}));
