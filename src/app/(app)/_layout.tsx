import { Stack } from "expo-router";

/**
 * App shell (spec §47, §56): the four footer tabs — Home, Create,
 * Messages, Profile — live in the swipeable (tabs) group, while Explore,
 * Map and every pushed detail route (settings, Poster Mode, Creator
 * Studio, other profiles, message threads, notifications) stack on top
 * of it with the footer hidden. Every screen draws its own header.
 */
export default function AppLayout() {
  return (
    <Stack initialRouteName="(tabs)" screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="explore" options={{ title: "Explore" }} />
      <Stack.Screen name="map" options={{ title: "Map" }} />
      <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
      <Stack.Screen name="settings" options={{ title: "Settings" }} />
      <Stack.Screen name="saved" options={{ title: "Saved" }} />
      <Stack.Screen name="liked" options={{ title: "Liked" }} />
      <Stack.Screen name="followers" options={{ title: "Followers" }} />
      <Stack.Screen name="following" options={{ title: "Following" }} />
      <Stack.Screen name="applications" options={{ title: "Poster Mode" }} />
      <Stack.Screen name="studio" options={{ title: "Creator Studio" }} />
      <Stack.Screen name="messages/[id]" options={{ title: "Conversation" }} />
      <Stack.Screen name="profile/[id]" options={{ title: "Profile" }} />
      <Stack.Screen name="profile/edit" options={{ title: "Edit Profile" }} />
    </Stack>
  );
}
