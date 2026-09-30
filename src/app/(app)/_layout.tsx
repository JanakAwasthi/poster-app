import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { fonts, makeStyles } from "@app/lib/theme-context";

/**
 * Main tab shell (spec §47): four footer tabs — Home, Create, Messages,
 * Profile. Explore is pushed from Home's search bar and Map from Explore,
 * so both stay inside the shell with `href: null`, as do Saved/Liked and
 * every other pushed detail route (settings, Poster Mode, Creator Studio,
 * other profiles, message threads, notifications). Colors follow the
 * active theme.
 */
export default function AppLayout() {
  const { styles } = useStyles();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: styles.tabActive.color,
        tabBarInactiveTintColor: styles.tabInactive.color,
        tabBarStyle: {
          backgroundColor: styles.tabBar.backgroundColor,
          borderTopColor: styles.tabBar.borderTopColor,
        },
        // Tab labels render outside StyleSheet.create, so the body-font
        // injection in theme-context never reaches them — set Mukta here
        // or they fall back to the system font.
        tabBarLabelStyle: { fontFamily: fonts.sans },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color, size }) => <Ionicons name="newspaper" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          href: null,
          title: "Explore",
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          href: null,
          title: "Map",
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: "Create",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="add-circle" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Messages",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="chatbubbles" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile/index"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => <Ionicons name="person" color={color} size={size} />,
        }}
      />
      {/* Pushed routes: inside the shell, never tabs. */}
      <Tabs.Screen
        name="profile/[id]"
        options={{ href: null, title: "Profile" }}
      />
      <Tabs.Screen
        name="profile/edit"
        options={{ href: null, title: "Edit Profile" }}
      />
      <Tabs.Screen
        name="notifications"
        options={{ href: null, title: "Notifications" }}
      />
      <Tabs.Screen name="settings" options={{ href: null, title: "Settings" }} />
      <Tabs.Screen name="saved" options={{ href: null, title: "Saved" }} />
      <Tabs.Screen name="liked" options={{ href: null, title: "Liked" }} />
      <Tabs.Screen
        name="applications"
        options={{ href: null, title: "Poster Mode" }}
      />
      <Tabs.Screen name="studio" options={{ href: null, title: "Creator Studio" }} />
      <Tabs.Screen
        name="messages/[id]"
        options={{ href: null, title: "Conversation" }}
      />
    </Tabs>
  );
}

const useStyles = makeStyles((palette) => ({
  tabActive: { color: palette.ink },
  tabInactive: { color: palette.stone },
  tabBar: { backgroundColor: palette.card, borderTopColor: palette.line },
}));
