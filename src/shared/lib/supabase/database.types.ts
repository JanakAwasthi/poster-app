/**
 * Database type contract for Postgres, mirrored 1:1 from
 * `supabase/migrations/*.sql`.
 *
 * Regenerate this file from the live database once the project is linked:
 *
 *   npm run db:types
 *
 * Until then keep it in sync by hand whenever a migration adds/renames a
 * column. Insert follows the same rule as `supabase gen types`: a column is
 * REQUIRED only when it is `not null` AND has no default.
 *
 * `Relationships` lists both directions of every foreign key so PostgREST
 * embedding (`select("*, profiles(*)")`) type-checks. Entries are named after
 * Postgres' default constraint names (`{table}_{column}_fkey`).
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/** Mirrors `postgrest-js`'s `GenericRelationship`. */
type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

type Table<
  TRow extends Record<string, unknown>,
  TInsert extends Record<string, unknown>,
  TRels extends Relationship[]> = {
  Row: TRow;
  Insert: TInsert;
  Update: Partial<TRow>;
  Relationships: TRels;
};

/** Postgres enum types (0001_core.sql). */
export type Enums = {
  user_role: "user" | "moderator" | "admin";
  application_status: "pending" | "approved" | "rejected" | "suspended";
  location_privacy: "exact" | "approximate" | "area";
  poster_status:
    | "draft"
    | "active"
    | "hidden"
    | "removed"
    | "archived"
    | "expired";
  poster_visibility: "public" | "unlisted";
  report_status: "open" | "reviewing" | "actioned" | "dismissed";
  report_target: "poster" | "comment" | "user";
  report_reason:
    | "scam"
    | "fraud"
    | "fake_information"
    | "spam"
    | "harassment"
    | "illegal_activity"
    | "misleading"
    | "duplicate"
    | "inappropriate"
    | "wrong_category"
    | "other";
  interaction_kind:
    | "view"
    | "like"
    | "unlike"
    | "save"
    | "unsave"
    | "comment"
    | "share"
    | "call"
    | "whatsapp"
    | "message"
    | "map_open"
    | "contact_reveal";
  notification_type:
    | "like"
    | "comment"
    | "reply"
    | "save"
    | "follow"
    | "message"
    | "poster_approved"
    | "poster_rejected"
    | "poster_suspended"
    | "moderation_hidden"
    | "moderation_restored"
    | "moderation_removed"
    | "expiring_soon"
    | "expired"
    | "badge_awarded"
    | "report_resolved"
    | "application_update";
  message_kind: "text" | "system";
  message_policy: "everyone" | "following" | "nobody";
  theme_pref: "light" | "dark" | "system";
};

type PostersRow = {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  category_id: string;
  custom_category: string | null;
  tags: string[];
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  image_paths: string[];
  lat: number | null;
  lng: number | null;
  location_label: string | null;
  location_privacy: Enums["location_privacy"];
  city: string | null;
  municipality: string | null;
  area: string | null;
  contact_phone: string | null;
  contact_whatsapp: string | null;
  contact_url: string | null;
  visibility: Enums["poster_visibility"];
  status: Enums["poster_status"];
  expires_at: string | null;
  published_at: string | null;
  view_count: number;
  like_count: number;
  comment_count: number;
  save_count: number;
  share_count: number;
  call_count: number;
  whatsapp_count: number;
  message_count: number;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        {
          id: string;
          username: string | null;
          full_name: string | null;
          avatar_url: string | null;
          bio: string | null;
          city: string | null;
          municipality: string | null;
          area: string | null;
          role: Enums["user_role"];
          is_verified: boolean;
          post_count: number;
          follower_count: number;
          following_count: number;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          username?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
          bio?: string | null;
          city?: string | null;
          municipality?: string | null;
          area?: string | null;
          role?: Enums["user_role"];
          is_verified?: boolean;
          post_count?: number;
          follower_count?: number;
          following_count?: number;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "user_preferences_user_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "user_preferences";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey";
            columns: ["id"];
            referencedRelation: "user_blocks";
            referencedColumns: ["blocker_id"];
          },
          {
            foreignKeyName: "user_blocks_blocked_id_fkey";
            columns: ["id"];
            referencedRelation: "user_blocks";
            referencedColumns: ["blocked_id"];
          },
          {
            foreignKeyName: "recent_searches_user_id_fkey";
            columns: ["id"];
            referencedRelation: "recent_searches";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "user_badges_user_id_fkey";
            columns: ["id"];
            referencedRelation: "user_badges";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "poster_applications_user_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_applications";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "poster_applications_reviewed_by_fkey";
            columns: ["id"];
            referencedRelation: "poster_applications";
            referencedColumns: ["reviewed_by"];
          },
          {
            foreignKeyName: "poster_profiles_user_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "poster_profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "categories_owner_id_fkey";
            columns: ["id"];
            referencedRelation: "categories";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "posters_creator_id_fkey";
            columns: ["id"];
            referencedRelation: "posters";
            referencedColumns: ["creator_id"];
          },
          {
            foreignKeyName: "poster_likes_user_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_likes";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "saved_posters_user_id_fkey";
            columns: ["id"];
            referencedRelation: "saved_posters";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "poster_views_viewer_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_views";
            referencedColumns: ["viewer_id"];
          },
          {
            foreignKeyName: "poster_interactions_user_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_interactions";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "follows_follower_id_fkey";
            columns: ["id"];
            referencedRelation: "follows";
            referencedColumns: ["follower_id"];
          },
          {
            foreignKeyName: "follows_followee_id_fkey";
            columns: ["id"];
            referencedRelation: "follows";
            referencedColumns: ["followee_id"];
          },
          {
            foreignKeyName: "comments_user_id_fkey";
            columns: ["id"];
            referencedRelation: "comments";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "comment_likes_user_id_fkey";
            columns: ["id"];
            referencedRelation: "comment_likes";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "conversations_user_a_fkey";
            columns: ["id"];
            referencedRelation: "conversations";
            referencedColumns: ["user_a"];
          },
          {
            foreignKeyName: "conversations_user_b_fkey";
            columns: ["id"];
            referencedRelation: "conversations";
            referencedColumns: ["user_b"];
          },
          {
            foreignKeyName: "conversation_participants_user_id_fkey";
            columns: ["id"];
            referencedRelation: "conversation_participants";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "messages_sender_id_fkey";
            columns: ["id"];
            referencedRelation: "messages";
            referencedColumns: ["sender_id"];
          },
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["id"];
            referencedRelation: "notifications";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notifications_actor_id_fkey";
            columns: ["id"];
            referencedRelation: "notifications";
            referencedColumns: ["actor_id"];
          },
          {
            foreignKeyName: "reports_reporter_id_fkey";
            columns: ["id"];
            referencedRelation: "reports";
            referencedColumns: ["reporter_id"];
          },
          {
            foreignKeyName: "reports_reviewed_by_fkey";
            columns: ["id"];
            referencedRelation: "reports";
            referencedColumns: ["reviewed_by"];
          },
          {
            foreignKeyName: "moderation_actions_moderator_id_fkey";
            columns: ["id"];
            referencedRelation: "moderation_actions";
            referencedColumns: ["moderator_id"];
          },
          {
            foreignKeyName: "action_throttle_user_id_fkey";
            columns: ["id"];
            referencedRelation: "action_throttle";
            referencedColumns: ["user_id"];
          },
        ]>;
      user_preferences: Table<
        {
          user_id: string;
          theme: Enums["theme_pref"];
          city: string | null;
          municipality: string | null;
          area: string | null;
          notification_prefs: Json;
          feed_prefs: Json;
          show_phone: boolean;
          allow_messages_from: Enums["message_policy"];
          created_at: string;
          updated_at: string;
        },
        {
          user_id: string;
          theme?: Enums["theme_pref"];
          city?: string | null;
          municipality?: string | null;
          area?: string | null;
          notification_prefs?: Json;
          feed_prefs?: Json;
          show_phone?: boolean;
          allow_messages_from?: Enums["message_policy"];
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "user_preferences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      user_blocks: Table<
        {
          blocker_id: string;
          blocked_id: string;
          created_at: string;
        },
        {
          blocker_id: string;
          blocked_id: string;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "user_blocks_blocker_id_fkey";
            columns: ["blocker_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_blocks_blocked_id_fkey";
            columns: ["blocked_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      recent_searches: Table<
        { user_id: string; query: string; created_at: string },
        { user_id: string; query: string; created_at?: string },
        [
          {
            foreignKeyName: "recent_searches_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      user_badges: Table<
        {
          id: string;
          user_id: string;
          badge_key: string;
          awarded_at: string;
          reason: string | null;
        },
        {
          id?: string;
          user_id: string;
          badge_key: string;
          awarded_at?: string;
          reason?: string | null;
        },
        [
          {
            foreignKeyName: "user_badges_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      poster_applications: Table<
        {
          id: string;
          user_id: string;
          full_name: string;
          phone: string;
          photo_path: string | null;
          city: string;
          municipality: string;
          organization: string | null;
          occupation: string | null;
          reason: string;
          public_info: string | null;
          status: Enums["application_status"];
          review_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          user_id: string;
          full_name: string;
          phone: string;
          photo_path?: string | null;
          city: string;
          municipality: string;
          organization?: string | null;
          occupation?: string | null;
          reason: string;
          public_info?: string | null;
          status?: Enums["application_status"];
          review_note?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "poster_applications_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "poster_applications_reviewed_by_fkey";
            columns: ["reviewed_by"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      poster_profiles: Table<
        {
          user_id: string;
          display_name: string;
          photo_path: string | null;
          city: string | null;
          municipality: string | null;
          organization: string | null;
          occupation: string | null;
          verified: boolean;
          trust_score: number;
          poster_count: number;
          joined_at: string;
          updated_at: string;
        },
        {
          user_id: string;
          display_name: string;
          photo_path?: string | null;
          city?: string | null;
          municipality?: string | null;
          organization?: string | null;
          occupation?: string | null;
          verified?: boolean;
          trust_score?: number;
          poster_count?: number;
          joined_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "poster_profiles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      categories: Table<
        {
          id: string;
          slug: string;
          name: string;
          name_ne: string | null;
          icon: string;
          color: string;
          sort_order: number;
          is_system: boolean;
          owner_id: string | null;
          created_at: string;
        },
        {
          id?: string;
          slug: string;
          name: string;
          name_ne?: string | null;
          icon?: string;
          color?: string;
          sort_order?: number;
          is_system?: boolean;
          owner_id?: string | null;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "categories_owner_id_fkey";
            columns: ["owner_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "posters_category_id_fkey";
            columns: ["id"];
            referencedRelation: "posters";
            referencedColumns: ["category_id"];
          },
        ]>;
      posters: Table<
        PostersRow,
        {
          id?: string;
          creator_id: string;
          title: string;
          description?: string;
          category_id: string;
          custom_category?: string | null;
          tags?: string[];
          image_path?: string | null;
          image_width?: number | null;
          image_height?: number | null;
          image_paths?: string[];
          lat?: number | null;
          lng?: number | null;
          location_label?: string | null;
          location_privacy?: Enums["location_privacy"];
          city?: string | null;
          municipality?: string | null;
          area?: string | null;
          contact_phone?: string | null;
          contact_whatsapp?: string | null;
          contact_url?: string | null;
          visibility?: Enums["poster_visibility"];
          status?: Enums["poster_status"];
          expires_at?: string | null;
          published_at?: string | null;
          view_count?: number;
          like_count?: number;
          comment_count?: number;
          save_count?: number;
          share_count?: number;
          call_count?: number;
          whatsapp_count?: number;
          message_count?: number;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "posters_creator_id_fkey";
            columns: ["creator_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "posters_category_id_fkey";
            columns: ["category_id"];
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "poster_locations_poster_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "poster_locations";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "poster_likes_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_likes";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "saved_posters_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "saved_posters";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "poster_views_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_views";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "poster_interactions_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "poster_interactions";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "comments_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "comments";
            referencedColumns: ["poster_id"];
          },
          {
            foreignKeyName: "conversations_subject_poster_id_fkey";
            columns: ["id"];
            referencedRelation: "conversations";
            referencedColumns: ["subject_poster_id"];
          },
        ]>;
      poster_locations: Table<
        {
          poster_id: string;
          exact_lat: number;
          exact_lng: number;
          created_at: string;
          updated_at: string;
        },
        {
          poster_id: string;
          exact_lat: number;
          exact_lng: number;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "poster_locations_poster_id_fkey";
            columns: ["poster_id"];
            isOneToOne: true;
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
        ]>;
      poster_likes: Table<
        { poster_id: string; user_id: string; created_at: string },
        { poster_id: string; user_id: string; created_at?: string },
        [
          {
            foreignKeyName: "poster_likes_poster_id_fkey";
            columns: ["poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "poster_likes_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      saved_posters: Table<
        { poster_id: string; user_id: string; created_at: string },
        { poster_id: string; user_id: string; created_at?: string },
        [
          {
            foreignKeyName: "saved_posters_poster_id_fkey";
            columns: ["poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "saved_posters_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      poster_views: Table<
        {
          id: string;
          poster_id: string;
          viewer_id: string | null;
          viewer_hash: string;
          day: string;
          created_at: string;
        },
        {
          id?: string;
          poster_id: string;
          viewer_id?: string | null;
          viewer_hash: string;
          day?: string;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "poster_views_poster_id_fkey";
            columns: ["poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "poster_views_viewer_id_fkey";
            columns: ["viewer_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      poster_interactions: Table<
        {
          id: string;
          poster_id: string;
          user_id: string | null;
          kind: Enums["interaction_kind"];
          meta: Json;
          created_at: string;
        },
        {
          id?: string;
          poster_id: string;
          user_id?: string | null;
          kind: Enums["interaction_kind"];
          meta?: Json;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "poster_interactions_poster_id_fkey";
            columns: ["poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "poster_interactions_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      follows: Table<
        { follower_id: string; followee_id: string; created_at: string },
        { follower_id: string; followee_id: string; created_at?: string },
        [
          {
            foreignKeyName: "follows_follower_id_fkey";
            columns: ["follower_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "follows_followee_id_fkey";
            columns: ["followee_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      comments: Table<
        {
          id: string;
          poster_id: string;
          user_id: string;
          parent_id: string | null;
          body: string;
          like_count: number;
          reply_count: number;
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          poster_id: string;
          user_id: string;
          parent_id?: string | null;
          body: string;
          like_count?: number;
          reply_count?: number;
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "comments_poster_id_fkey";
            columns: ["poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_parent_id_fkey";
            columns: ["parent_id"];
            referencedRelation: "comments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comment_likes_comment_id_fkey";
            columns: ["id"];
            referencedRelation: "comment_likes";
            referencedColumns: ["comment_id"];
          },
        ]>;
      comment_likes: Table<
        { comment_id: string; user_id: string; created_at: string },
        { comment_id: string; user_id: string; created_at?: string },
        [
          {
            foreignKeyName: "comment_likes_comment_id_fkey";
            columns: ["comment_id"];
            referencedRelation: "comments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comment_likes_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      conversations: Table<
        {
          id: string;
          user_a: string;
          user_b: string;
          subject_poster_id: string | null;
          last_message_at: string | null;
          created_at: string;
        },
        {
          id?: string;
          user_a: string;
          user_b: string;
          subject_poster_id?: string | null;
          last_message_at?: string | null;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "conversations_user_a_fkey";
            columns: ["user_a"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversations_user_b_fkey";
            columns: ["user_b"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversations_subject_poster_id_fkey";
            columns: ["subject_poster_id"];
            referencedRelation: "posters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversation_participants_conversation_id_fkey";
            columns: ["id"];
            referencedRelation: "conversation_participants";
            referencedColumns: ["conversation_id"];
          },
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["id"];
            referencedRelation: "messages";
            referencedColumns: ["conversation_id"];
          },
        ]>;
      conversation_participants: Table<
        {
          conversation_id: string;
          user_id: string;
          last_read_at: string | null;
          unread_count: number;
          joined_at: string;
          muted: boolean;
        },
        {
          conversation_id: string;
          user_id: string;
          last_read_at?: string | null;
          unread_count?: number;
          joined_at?: string;
          muted?: boolean;
        },
        [
          {
            foreignKeyName: "conversation_participants_conversation_id_fkey";
            columns: ["conversation_id"];
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversation_participants_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      message_reactions: Table<
        { message_id: string; user_id: string; emoji: string; created_at: string },
        { message_id: string; user_id: string; emoji: string; created_at?: string },
        [
          {
            foreignKeyName: "message_reactions_message_id_fkey";
            columns: ["message_id"];
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      messages: Table<
        {
          id: string;
          conversation_id: string;
          sender_id: string;
          body: string;
          kind: Enums["message_kind"];
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
        },
        {
          id?: string;
          conversation_id: string;
          sender_id: string;
          body: string;
          kind?: Enums["message_kind"];
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["conversation_id"];
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messages_sender_id_fkey";
            columns: ["sender_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_reactions_message_id_fkey";
            columns: ["id"];
            referencedRelation: "message_reactions";
            referencedColumns: ["message_id"];
          },
        ]>;
      notifications: Table<
        {
          id: string;
          user_id: string;
          actor_id: string | null;
          type: Enums["notification_type"];
          entity_type: string | null;
          entity_id: string | null;
          data: Json;
          read_at: string | null;
          created_at: string;
        },
        {
          id?: string;
          user_id: string;
          actor_id?: string | null;
          type: Enums["notification_type"];
          entity_type?: string | null;
          entity_id?: string | null;
          data?: Json;
          read_at?: string | null;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_actor_id_fkey";
            columns: ["actor_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      reports: Table<
        {
          id: string;
          reporter_id: string;
          target_type: Enums["report_target"];
          target_id: string;
          reason: Enums["report_reason"];
          details: string | null;
          evidence_path: string | null;
          weight: number;
          status: Enums["report_status"];
          resolution_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
        },
        {
          id?: string;
          reporter_id: string;
          target_type: Enums["report_target"];
          target_id: string;
          reason: Enums["report_reason"];
          details?: string | null;
          evidence_path?: string | null;
          weight?: number;
          status?: Enums["report_status"];
          resolution_note?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "reports_reporter_id_fkey";
            columns: ["reporter_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reports_reviewed_by_fkey";
            columns: ["reviewed_by"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      moderation_actions: Table<
        {
          id: string;
          moderator_id: string;
          action: string;
          target_type: string;
          target_id: string;
          reason: string | null;
          metadata: Json;
          created_at: string;
        },
        {
          id?: string;
          moderator_id: string;
          action: string;
          target_type: string;
          target_id: string;
          reason?: string | null;
          metadata?: Json;
          created_at?: string;
        },
        [
          {
            foreignKeyName: "moderation_actions_moderator_id_fkey";
            columns: ["moderator_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      action_throttle: Table<
        {
          user_id: string;
          action: string;
          window_start: string;
          count: number;
        },
        {
          user_id: string;
          action: string;
          window_start: string;
          count?: number;
        },
        [
          {
            foreignKeyName: "action_throttle_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      verification_requests: Table<
        {
          id: string;
          user_id: string;
          note: string;
          status: Enums["application_status"];
          review_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          user_id: string;
          note: string;
          status?: Enums["application_status"];
          review_note?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "verification_requests_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "verification_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
      push_tokens: Table<
        {
          id: string;
          user_id: string;
          token: string;
          platform: string;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          user_id: string;
          token: string;
          platform?: string;
          created_at?: string;
          updated_at?: string;
        },
        [
          {
            foreignKeyName: "push_tokens_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]>;
    };
    Views: { [_ in never]: never };
    Functions: {
      nearby_posters: {
        Args: {
          p_lat: number;
          p_lng: number;
          p_radius_m?: number;
          p_limit?: number;
        };
        Returns: PostersRow[];
      };
      search_posters: {
        Args: { p_query: string; p_limit?: number };
        Returns: PostersRow[];
      };
      trending_score: {
        Args: { p: PostersRow };
        Returns: number;
      };
      record_poster_view: {
        Args: { p_poster: string };
        Returns: boolean;
      };
      record_interaction: {
        Args: {
          p_poster: string;
          p_kind: Enums["interaction_kind"];
          p_meta?: Json;
        };
        Returns: undefined;
      };
      soft_delete_comment: {
        Args: { p_comment_id: string };
        Returns: undefined;
      };
      get_or_create_conversation: {
        Args: { p_other: string; p_poster_id?: string | null };
        Returns: string;
      };
      mark_conversation_read: {
        Args: { p_conversation: string };
        Returns: undefined;
      };
      notify: {
        Args: {
          p_user_id: string;
          p_type: Enums["notification_type"];
          p_actor_id?: string | null;
          p_entity_type?: string | null;
          p_entity_id?: string | null;
          p_data?: Json;
        };
        Returns: undefined;
      };
      check_rate_limit: {
        Args: { p_action: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      award_badge: {
        Args: { p_user: string; p_key: string; p_reason: string };
        Returns: undefined;
      };
      is_contributor: {
        Args: { p_user_id?: string | null };
        Returns: boolean;
      };
      is_blocked_between: { Args: { a: string; b: string }; Returns: boolean };
      is_staff: { Args: Record<string, never>; Returns: boolean };
      is_admin: { Args: Record<string, never>; Returns: boolean };
      is_trusted_writer: { Args: Record<string, never>; Returns: boolean };
      profile_role: { Args: Record<string, never>; Returns: string };
      job_badges: { Args: Record<string, never>; Returns: undefined };
      job_archive_expired_posters: {
        Args: Record<string, never>;
        Returns: number;
      };
      job_warn_expiring_posters: {
        Args: Record<string, never>;
        Returns: number;
      };
      job_prune_notifications: { Args: Record<string, never>; Returns: number };
    };
    Enums: Enums;
    CompositeTypes: { [_ in never]: never };
  };
};
