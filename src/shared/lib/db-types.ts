import type { Database } from "./supabase/database.types";

/**
 * Short aliases into the generated schema so route and action files do not
 * repeat the full `Database["public"]["Tables"][...]` path every time.
 * These are types only — the generated file itself stays machine-owned.
 */

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type ProfileRow = Tables["profiles"]["Row"];
export type ProfileInsert = Tables["profiles"]["Insert"];
export type PosterRow = Tables["posters"]["Row"];
export type PosterInsert = Tables["posters"]["Insert"];
export type CategoryRow = Tables["categories"]["Row"];
export type CommentRow = Tables["comments"]["Row"];
export type NotificationRow = Tables["notifications"]["Row"];
export type ConversationRow = Tables["conversations"]["Row"];
export type MessageRow = Tables["messages"]["Row"];
export type ReportRow = Tables["reports"]["Row"];
export type SavedPosterRow = Tables["saved_posters"]["Row"];
export type PosterApplicationRow = Tables["poster_applications"]["Row"];

export type PosterStatus = Enums["poster_status"];
export type PosterVisibility = Enums["poster_visibility"];
export type LocationPrivacy = Enums["location_privacy"];
export type UserBadgeRow = Tables["user_badges"]["Row"];
export type UserPreferencesRow = Tables["user_preferences"]["Row"];
