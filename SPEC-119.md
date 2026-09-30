# POSTER â€” NATIVE ANDROID CLIENT

## Build a real React Native + Expo Android application for the existing Poster platform

You are now responsible for adding a **genuinely native Android application** to the existing Poster project.

This is NOT a WebView.

This is NOT a website wrapped inside an APK.

This is NOT a browser shortcut.

Build a real React Native Android application with native mobile navigation, screens, gestures, permissions, keyboard handling, maps, media handling, notifications, Android back behavior, deep links and Android system integration.

The existing web application is valuable production work and MUST remain functional.

---

# 1. EXISTING PROJECT â€” SOURCE OF TRUTH

The existing repository is:

`poster/`

The web application is currently:

* Next.js 16.3.6
* App Router
* React 19.2.8
* TypeScript
* Tailwind CSS v4
* Supabase
* Leaflet + OpenStreetMap
* React Hook Form
* Zod
* Framer Motion
* date-fns
* Resend
* Vitest

The existing application is a full-stack Next.js application.

There is no separate backend service.

The actual backend authority is:

* Supabase Postgres
* RLS
* database triggers
* SECURITY DEFINER functions
* RPCs
* Supabase Auth
* Supabase Storage
* Supabase Realtime
* pg_cron

Next.js Server Actions and HTTP route handlers provide web-specific server behavior.

Do NOT rebuild the backend unnecessarily.

Do NOT create a second database.

Do NOT create a second user system.

Do NOT create a separate mobile Poster ecosystem.

The Android application must be another client of the SAME Poster platform.

---

# 2. FIRST â€” INSPECT AGAIN

Even though this handoff describes the repository, DO NOT blindly trust it.

Before modifying anything:

Inspect the current repository again.

The website may have changed since the audit was produced.

Verify:

* package.json
* package-lock.json
* src/
* src/app/
* src/components/
* src/lib/
* src/lib/actions/
* src/lib/supabase/
* supabase/migrations/
* scripts/
* .env.example
* AGENTS.md
* current database types
* current routes
* current authentication
* current realtime
* current upload/image routes

Trust current code over this prompt if the repository has evolved.

However, preserve all stable product requirements from this document unless the actual code clearly changed them.

---

# 3. NEVER BREAK THE WEB APPLICATION

The existing Next.js application must remain operational.

Do not:

* replace Next.js
* move or delete web routes unnecessarily
* replace authentication
* replace the database
* rewrite all server actions
* delete migrations
* remove RLS
* remove cron jobs
* replace the existing storage layout
* remove web Google authentication
* break existing public URLs
* break the Hermes Agent API
* expose server secrets

When the mobile app needs backend support, make **small, additive and backward-compatible** changes.

Every backend change must be tested against the existing website.

---

# 4. PROJECT STRUCTURE

First determine whether the safest structure is:

```text
poster/
â”œâ”€â”€ existing Next.js application
â””â”€â”€ mobile/
    â””â”€â”€ React Native + Expo application
```

Prefer this initially.

Do NOT immediately convert the whole repository into a complicated monorepo.

Only introduce shared workspace/packages when there is a demonstrated benefit and the extraction can be done without changing web behavior.

Potential future structure:

```text
poster/
â”œâ”€â”€ web code
â”œâ”€â”€ mobile/
â””â”€â”€ packages/
    â”œâ”€â”€ types/
    â”œâ”€â”€ validation/
    â”œâ”€â”€ domain/
    â””â”€â”€ constants/
```

---

# 5. RECOMMENDED MOBILE STACK

Use React Native + Expo.

Use the current Expo version that is compatible with this project and current Android/Google Play requirements.

Prefer:

* Expo
* React Native
* TypeScript
* Expo Router
* Supabase JS
* secure native auth session storage
* React Native Reanimated where appropriate
* react-native-maps
* expo-image-manipulator
* expo-image-picker
* expo-camera where needed
* expo-location
* expo-notifications
* native Android sharing
* lucide-react-native or an equivalent native icon implementation

Verify package compatibility before installation.

Do not blindly install versions from old tutorials.

Use current official documentation where package versions/configuration are uncertain.

---

# 6. WHY EXPO

This particular Poster architecture is suited to React Native + Expo because:

* Backend is Supabase.
* Database rules are primarily enforced in Postgres/RLS/triggers.
* Domain types are TypeScript.
* Validation is Zod.
* Realtime uses Supabase JS.
* The platform needs native camera/gallery/location/push/deep linking.
* Existing web UI does not need to be reused directly.

Do NOT choose Flutter unless repository inspection discovers a strong reason.

Do NOT choose Kotlin unless repository inspection discovers a specific Android-native requirement that materially outweighs the TypeScript/shared-logic benefits.

---

# 7. IMPORTANT PRODUCT MODEL

Poster currently contains:

### Anonymous visitor

Can:

* browse public posters
* view poster details
* view public profiles
* search
* access public pages

### Authenticated member

Can currently:

* browse
* create posters
* like
* save
* comment
* follow
* message
* report
* manage settings
* receive notifications
* complete onboarding

### Contributor / Poster

`poster_profiles` represents the contributor/trust layer.

### Staff

Roles:

* moderator
* admin

### Agent bot

Hermes Wire uses:

`POST /api/agent/notices`

with server-side credentials.

The mobile app MUST NOT use the agent API.

---

# 8. IMPORTANT PRODUCT/PERMISSION DISCREPANCY

The historical product requirement was:

"Normal users browse; Posters publish."

BUT the current database implementation allows any authenticated user to INSERT a poster after migration 0011.

Poster Mode currently functions primarily as a trust/contributor identity layer.

Do NOT silently change this behavior in Android only.

The native app must remain consistent with the current backend.

If you believe product requirements should be changed so that only approved Poster users can publish:

STOP and document this as a deliberate cross-platform product/backend decision.

Do not implement a mobile-only restriction that causes web and Android to disagree.

---

# 9. SUPABASE

Reuse the existing Supabase project.

Use:

* same database
* same Auth users
* same tables
* same RLS
* same triggers
* same RPCs
* same Realtime
* same storage

The native client uses the public Supabase URL and public/anon/publishable client key.

NEVER bundle:

* SUPABASE_SERVICE_ROLE_KEY
* database passwords
* AGENT_API_KEY
* Resend secret
* privileged admin tokens

Anything bundled into the Android application must be treated as potentially inspectable.

---

# 10. MOBILE SUPABASE SESSION

The web uses cookies and `@supabase/ssr`.

Android must NOT use the web cookie model.

Create a native Supabase client using an appropriate secure persistent storage mechanism.

Prefer secure native storage for authentication credentials.

Requirements:

* session persistence
* auto refresh
* logout
* token expiry handling
* session restoration after app restart
* network failure handling

Test:

login â†’ close app â†’ reopen â†’ session remains valid.

---

# 11. AUTHENTICATION

Rebuild the following natively:

* Login
* Signup
* Forgot password
* Logout
* Session restoration
* Email confirmation behavior
* Google login

Mirror the current web authentication semantics.

Do not use Next.js `proxy.ts` in mobile.

Do not use `@supabase/ssr`.

Do not use server actions for login.

---

# 12. GOOGLE SIGN-IN

Implement genuine native Google authentication.

Preferred architecture:

```text
Android Google Sign-In
       â†“
Google ID token
       â†“
Supabase Auth
       â†“
existing Poster user
```

Use the currently supported Expo/React Native native Google Sign-In approach.

Evaluate `react-native-nitro-google-signin` first because current Expo documentation supports it and it uses modern Android Credential Manager APIs.

Native Google Sign-In requires a development build.

Do NOT implement Google login using WebView.

Do NOT create a second Google user identity.

The Android Google account must map to the existing Supabase account.

---

# 13. GOOGLE CLOUD CONFIGURATION

Do not guess credentials.

When manual configuration is required, guide me.

Use:

## ACTION REQUIRED â€” GOOGLE CLOUD

Explain exactly:

1. Open the official Google Cloud Console.
2. Open/select the correct existing Poster project.
3. Find the current OAuth/Google Auth configuration.
4. Create the required Android OAuth credential.
5. Use the final confirmed Android package/application ID.
6. Obtain the correct SHA-1 fingerprint from the selected Android signing configuration.
7. Add the required credential.
8. Keep the existing web OAuth client intact.
9. Verify both web and Android clients coexist.

Do not invent:

* package ID
* client ID
* SHA-1
* SHA-256
* secrets

If the signing fingerprint needs to be generated first, tell me exactly how to obtain it with CLI/EAS.

---

# 14. SUPABASE GOOGLE CONFIGURATION

Inspect the existing Google provider configuration first.

Do not overwrite the web configuration.

If Android requires additional redirect/deep-link entries:

guide me through the current Supabase Dashboard.

Explain:

* exact page
* exact setting
* exact redirect value
* why it is needed
* whether it is public or secret
* how to verify it

---

# 15. DEEP LINKING

Use Expo Router deep linking.

The mobile application must support opening specific content.

At minimum:

```text
poster/[id]
profile/[id]
messages/[id]
notifications
```

Also support authentication callbacks where the selected native OAuth flow needs them.

Do not invent the final scheme before deciding the final Android package identity.

---

# 16. HTTPS APP LINKS

Preserve existing web URLs.

When a user receives:

```text
https://<existing-poster-domain>/poster/<id>
```

the desired behavior is:

### App installed

Open native Android poster detail.

### App not installed

Open existing web poster page.

Do not break:

* SEO
* web sharing
* existing links
* WhatsApp sharing

Implement Android App Links once the production domain and application ID are confirmed.

Configure:

* Android intent filters
* website association
* assetlinks.json
* production signing fingerprint

---

# 17. MOBILE ENVIRONMENT VARIABLES

Do not copy the entire web `.env`.

Create:

```text
mobile/.env.example
```

Use mobile-safe variables only.

For Expo runtime configuration, use the correct current environment-variable approach.

Separate:

### Mobile-safe

* Supabase project URL
* Supabase anon/publishable key
* public application configuration
* public map configuration

### Server-only

Never put in Android:

* SUPABASE_SERVICE_ROLE_KEY
* AGENT_API_KEY
* RESEND_API_KEY
* database passwords
* privileged credentials

Document this.

---

# 18. SHARED TYPE STRATEGY

Identify and extract safely:

```text
src/lib/db-types.ts
src/lib/supabase/database.types.ts
src/lib/feed.ts
src/lib/comments.ts
src/lib/messages.ts
src/lib/reports.ts
src/lib/format.ts
```

and appropriate constants.

Do not duplicate database types manually.

If database types are regenerated:

use the existing:

`npm run db:types`

workflow.

Do not hand-edit generated database types.

Any extraction must preserve web behavior.

---

# 19. SHARED VALIDATION

The existing Zod schemas are currently colocated inside server actions.

Extract portable validation into shared modules where appropriate.

Do NOT blindly copy server actions into mobile.

Create shared schemas for:

* poster creation
* poster editing
* applications
* settings
* comments
* messages
* reports
* reactions

Important:

Align validation with the ACTUAL database constraints.

Known current mismatches include:

* poster title DB minimum = 5
* profile bio DB maximum = 300
* application phone = 7â€“20
* application reason = 20â€“1500

Do not reproduce the existing looser client validation.

Prefer validation that matches the actual DB constraints.

---

# 20. SERVER ACTIONS

The existing 39 Next.js server actions are NOT directly reusable from React Native.

Do not import:

`src/lib/actions/*`

into mobile.

For each operation determine:

### Direct PostgREST/RPC

when RLS/triggers safely implement the complete operation.

### Existing HTTP API

when server-only behavior is required.

### New thin HTTP endpoint

when mobile needs secure server-side behavior that currently exists only inside a Server Action.

Do not duplicate privileged logic inside the device.

---

# 21. SAFE DIRECT OPERATIONS

Where database rules already guarantee correctness, mobile can use direct Supabase access.

Examples:

* likes
* saves
* comments where supported
* follows
* normal poster reads
* reports
* normal messages
* search RPC
* nearby RPC
* view tracking RPC
* interaction RPC
* conversation creation RPC

Respect RLS.

Do not bypass RLS.

---

# 22. PRIVILEGED OPERATIONS

Keep server-side:

* service-role operations
* admin moderation bypasses
* member deletion
* verification actions requiring service role
* agent publishing
* privileged storage access
* privileged email
* future moderation APIs

Never ship the service-role key.

---

# 23. STORAGE

Existing storage:

```text
posters
avatars
evidence
```

All three are private.

Existing web upload:

```text
POST /api/upload
```

Existing web image serving:

```text
GET /api/image?bucket=&path=
```

Current routes authenticate through cookies.

This is NOT directly compatible with the native client.

---

# 24. MOBILE STORAGE STRATEGY

Prefer an additive backward-compatible change:

Modify `/api/upload` so it can authenticate either:

### Existing web path

Cookie session.

### Native path

Bearer Supabase access token.

Do NOT remove cookie authentication.

Likewise evaluate `/api/image`.

Implement a secure native-compatible path such as:

* Bearer-authenticated access
* or appropriately authorized signed URLs

Do NOT make private buckets public merely to simplify mobile.

Do NOT expose service-role credentials.

---

# 25. UPLOAD VALIDATION

The existing upload endpoint performs important validation:

* allowed bucket
* size limit
* MIME allow-list
* magic-byte validation
* unique user path

Preserve these protections.

Mobile must not bypass them.

Native image processing should happen before upload.

Use:

`expo-image-manipulator`

or the current suitable native image-processing module.

---

# 26. IMAGE PICKING

Native Poster creation should support:

* gallery/photo picker
* camera where useful
* multiple photos
* preview
* compression
* upload progress
* retry
* cancellation
* invalid image handling

Preserve the backend structure:

```text
image_paths[]
image_path
image_width
image_height
```

where applicable.

---

# 27. POSTER DATA MODEL

Reuse the existing `posters` schema.

Important fields include:

* creator_id
* title
* description
* category_id
* custom_category
* tags
* image_path
* image_paths
* image dimensions
* lat/lng
* location_label
* location_privacy
* city
* municipality
* area
* contact_phone
* contact_whatsapp
* contact_url
* visibility
* status
* expires_at
* published_at
* counters

Do not invent a different mobile poster model.

---

# 28. POSTER CREATION

Build a native multi-step composer.

Recommended steps:

1. Images
2. Information
3. Category
4. Custom category
5. Contact
6. Location
7. Location privacy
8. Expiration
9. Preview
10. Publish

Preserve the current backend field rules.

Prevent duplicate submissions.

Handle network failure.

Show upload progress.

Keep entered data when moving backward between steps.

---

# 29. CATEGORIES

Use the actual categories table.

The existing seed contains categories including:

* jobs
* rooms-flats
* property
* education
* tuition
* events
* business
* services
* buy-sell
* lost-found
* community
* announcements
* emergency
* offers
* vehicles
* food
* sports
* technology
* travel
* opportunities
* government
* organizations
* other
* news

Do not hardcode a reduced five-category list.

Support custom categories as the existing backend does.

---

# 30. LOCATION

Use the existing location architecture.

Existing map:

* OpenStreetMap raster tiles
* Leaflet on web
* no map API key required
* user-entered location labels
* database coordinate privacy redaction

Native map should use a suitable React Native map implementation.

Prefer:

`react-native-maps`

with appropriate OSM configuration if compatible with the current product/legal usage.

Do not expose another user's exact coordinates.

---

# 31. LOCATION PRIVACY

The database currently implements:

```text
exact
approximate
area
```

Behavior:

* exact â†’ exact public coordinates
* approximate â†’ deterministic 150â€“450m offset
* area â†’ approximately 0.01Â° grid
* exact original â†’ private `poster_locations`

The native app should treat `posters.lat/lng` received from normal queries as display coordinates.

NEVER request or expose another poster's exact `poster_locations`.

Do not reproduce/redesign the redaction algorithm in mobile.

---

# 32. CURRENT LOCATION

When the user chooses:

**Use my current location**

request location permission only then.

Handle:

* granted
* denied
* permanently denied
* GPS disabled
* timeout
* low accuracy
* network failure

Do not request location immediately on app launch.

---

# 33. FEED

Recreate the current feed natively.

Existing tabs:

```text
Latest
Trending
Nearby
For You
Saved
Liked
```

Current constants:

* page size 12
* candidate window 100
* nearby radius 25km
* trending window 48 hours

The exact ranking recipe currently combines database scoring and TypeScript/server-action logic.

Do not invent a completely new ranking algorithm.

Port/reimplement the existing FeedQuery/FeedPage contract using the same backend behavior.

Use cursor/keyset pagination.

Implement:

* infinite scroll
* pull-to-refresh
* skeleton loading
* optimistic like/save
* realtime reconciliation

---

# 34. SEARCH

Use the existing:

`search_posters`

RPC.

Search covers:

* title
* description
* category
* city
* municipality
* area
* tags
* username
* full_name

Preserve blocked-user filtering.

The current search uses ILIKE/trigram rather than tsvector full-text search.

Do not silently invent a different search semantics on mobile.

---

# 35. NEARBY

Use:

`nearby_posters`

RPC.

Respect:

* active/public state
* blocked-user filtering
* redacted coordinates

Do not create a second location query system.

---

# 36. TRENDING

Use the actual existing `trending_score()` behavior or the mobile-equivalent of the existing server-side feed logic.

Do not make up popularity numbers.

---

# 37. POSTER DETAILS

Build a native Poster detail screen with:

* image gallery
* creator
* trust/contributor state
* title
* description
* category
* tags
* location
* expiry
* engagement
* comments
* related posters

Actions:

* Like
* Save
* Comment
* Share
* Message
* Call
* WhatsApp
* Report

---

# 38. LIKES

Reuse:

`poster_likes`

with the same database triggers.

Implement:

* optimistic UI
* persistence
* realtime reconciliation
* correct state after reload
* duplicate prevention

Do not manipulate only a local counter.

---

# 39. SAVES

Reuse:

`saved_posters`

Implement:

* save
* unsave
* persistence
* realtime/refresh synchronization
* Saved screen

---

# 40. COMMENTS

Use:

`comments`

and:

`comment_likes`

Respect the current two-level nesting behavior.

Support:

* create
* replies
* like
* edit
* delete
* report
* realtime updates

---

# 41. IMPORTANT DATABASE DEFECT â€” COMMENT DELETE

The repository calls:

`soft_delete_comment`

but the audited migration set does not define it.

Before relying on comment deletion in mobile:

1. Verify whether the live database contains the RPC outside tracked migrations.
2. If missing, create a proper tracked migration for it.
3. Make the change backward compatible.
4. Regenerate database types.
5. Test web comment deletion.
6. Test Android comment deletion.

Do not work around this by weakening security.

---

# 42. CHAT

Reuse:

* `conversations`
* `conversation_participants`
* `messages`
* `message_reactions`

Use:

`get_or_create_conversation`

for conversation creation.

Respect:

* block relationships
* self-chat protection
* message policy
* RLS
* rate limits

---

# 43. CHAT REALTIME

Use Supabase Realtime.

Existing web channels include:

```text
chat:{conversationId}
chat:{conversationId}:typing
```

Messages use postgres_changes.

Typing uses broadcast.

Follow the same conceptual model.

Implement:

* realtime message delivery
* typing
* read receipts
* unread count
* reactions
* catch-up after reconnect
* message pagination
* duplicate prevention

Do not trust realtime events as the only source of truth.

Use them to reconcile/fetch authoritative rows.

---

# 44. IMPORTANT CHAT REALTIME DEFECT

Current migration 0008 publishes:

* messages
* notifications
* comments
* posters

but does NOT publish:

* conversations
* conversation_participants

even though current chat code subscribes to them.

Before depending on those realtime events:

1. Inspect current live publication.
2. Confirm the gap.
3. If needed create an additive migration adding the required tables.
4. Do not remove existing publication entries.
5. Test web chat after migration.
6. Test Android chat.
7. Test web â†” Android chat.

Do NOT claim realtime is fixed without cross-session testing.

---

# 45. CHAT CATCH-UP

When the Android app reconnects:

Use the equivalent of:

`loadMessagesSince(conversationId, afterTimestamp)`

to catch messages missed while the socket was disconnected.

Existing web logic treats realtime as a synchronization signal and then reconciles from authoritative server data.

Follow that principle.

---

# 46. CHAT MESSAGE POLICY

Inspect current:

`allow_messages_from`

and:

`message_policy`

implementation.

There is currently an enum value:

`following`

that is not fully enforced by the conversation RPC.

Do NOT invent behavior.

Document it and preserve current behavior unless you implement a deliberate cross-platform fix.

---

# 47. NOTIFICATIONS

Reuse the existing `notifications` table and notification types.

Existing notifications are generated for:

* likes
* comments
* replies
* saves
* follows
* messages
* contributor approval/rejection
* moderation
* expiry
* badges
* reports
* applications

Implement native in-app notification screens with realtime updates.

---

# 48. PUSH NOTIFICATIONS

Push is currently NOT implemented.

Implement this as a new mobile/backend capability.

Recommended architecture:

```text
Existing Poster notification event
             â†“
Server-side push dispatch
             â†“
device registration
             â†“
FCM / Expo push infrastructure
             â†“
Android
```

Do not put push server credentials in the Android app.

Create a proper device-token model supporting multiple devices/user.

Handle:

* token registration
* token refresh
* logout
* invalid token removal
* notification tap
* foreground behavior
* background behavior
* deep-link routing

---

# 49. NOTIFICATION DEEP LINKS

Examples:

Like notification:

â†’ poster detail

Comment notification:

â†’ poster + comment

Message notification:

â†’ conversation

Poster approval:

â†’ Poster Mode status

Moderation notification:

â†’ appropriate authorized screen

Do not send every notification to Home.

---

# 50. POSTER MODE

Recreate the current application flow.

Existing fields include:

* full_name
* phone
* photo
* city
* municipality
* organization
* occupation
* reason
* public_info

Current states:

```text
pending
approved
rejected
suspended
```

Use the existing backend.

Do not create another contributor table.

---

# 51. CREATOR / POSTER PROFILE

Reuse:

`poster_profiles`

and:

`profiles`

Show:

* contributor information
* trust state
* posters
* public metrics
* profile

Do not expose private verification information.

---

# 52. CREATOR STUDIO

The current web app does not have a dedicated `/studio` route.

Its creator surfaces are mainly:

* `/profile/[id]`
* stat tiles
* creator feed

Analytics are based on real database counters and `poster_interactions`.

Mobile should improve this into a true native Creator Studio.

Show:

* active posters
* expired/archived posters
* views
* likes
* saves
* comments
* shares
* calls
* WhatsApp
* messages
* map interactions

Only use real data.

Do not fabricate charts.

---

# 53. EXPIRATION

Preserve existing server-side expiration.

Current jobs include:

* expire/archive posters every 15 minutes
* expiring-soon warnings hourly
* notification pruning
* badge job

Do not implement a separate Android expiration mechanism.

The Android app should reflect database state.

---

# 54. MAP EXPERIENCE

Create native:

`MapScreen`

with:

* current location
* nearby posters
* search
* marker clustering
* filters
* poster preview
* open detail
* privacy-safe coordinates

Do not try to embed the Leaflet DOM implementation.

---

# 55. NATIVE UI

The app should preserve Poster identity:

* Barlow Condensed-style display typography
* Mukta/Noto Sans Devanagari-compatible body typography
* bilingual EN/NE support
* category color coding
* card-based notice feed
* light/dark/system themes
* restrained animation

But DO NOT copy web CSS.

Web-specific behaviors such as:

* hover
* browser scroll tricks
* Leaflet popup behavior
* web clipboard
* Web Share
* DOM animation

must be redesigned for Android.

---

# 56. MOBILE NAVIGATION

Use Expo Router.

Create a sensible structure such as:

```text
mobile/
â”œâ”€â”€ app/
â”‚   â”œâ”€â”€ (auth)/
â”‚   â”‚   â”œâ”€â”€ login
â”‚   â”‚   â”œâ”€â”€ signup
â”‚   â”‚   â””â”€â”€ forgot-password
â”‚   â”‚
â”‚   â”œâ”€â”€ (tabs)/
â”‚   â”‚   â”œâ”€â”€ home
â”‚   â”‚   â”œâ”€â”€ explore
â”‚   â”‚   â”œâ”€â”€ map
â”‚   â”‚   â”œâ”€â”€ create
â”‚   â”‚   â”œâ”€â”€ messages
â”‚   â”‚   â””â”€â”€ profile
â”‚   â”‚
â”‚   â”œâ”€â”€ poster/
â”‚   â”‚   â””â”€â”€ [id]
â”‚   â”‚
â”‚   â”œâ”€â”€ profile/
â”‚   â”‚   â””â”€â”€ [id]
â”‚   â”‚
â”‚   â”œâ”€â”€ messages/
â”‚   â”‚   â””â”€â”€ [id]
â”‚   â”‚
â”‚   â”œâ”€â”€ notifications
â”‚   â”œâ”€â”€ saved
â”‚   â”œâ”€â”€ settings
â”‚   â”œâ”€â”€ poster-mode
â”‚   â””â”€â”€ creator-studio
```

Adapt this to the actual final navigation structure.

Do not create needless routes.

---

# 57. MOBILE BOTTOM NAVIGATION

Primary mobile navigation should be:

* Home
* Explore
* Map
* Create
* Messages
* Profile

Do not overload it.

Notifications can remain accessible through the header.

Saved can be inside Profile/navigation where appropriate.

---

# 58. ANDROID BACK BUTTON

Explicitly implement:

* page back
* nested routes
* modal dismissal
* bottom-sheet dismissal
* keyboard dismissal
* chat back navigation
* image-viewer dismissal

Test physical/system back and Android gesture navigation.

---

# 59. KEYBOARD

Chat and forms must handle the keyboard correctly.

Ensure:

* composer remains visible
* fields aren't hidden
* automatic scroll is sensible
* keyboard dismissal behaves naturally
* Android back first handles keyboard/modal state where appropriate

---

# 60. IMAGE VIEWER

Implement native:

* full-screen poster image
* pinch zoom
* swipe/gesture behavior where appropriate
* multiple image navigation
* proper Android back handling

---

# 61. NATIVE SHARING

Use Android's native share sheet.

A shared Poster URL should use the canonical web URL so the link works even when the recipient doesn't have the app.

When the recipient has Android app installed, App Links should open the native poster screen.

---

# 62. COMMENTS UI

Prefer a native:

* bottom sheet
* modal screen
* or dedicated comments route

Choose the approach that gives the best Android experience.

Do not reproduce the desktop comments layout.

---

# 63. SEARCH UI

Use a mobile-focused search experience:

* focused search screen
* keyboard
* suggestions
* recent searches
* category filter
* location filter
* sort

Use debounce.

Avoid excessive queries.

---

# 64. USER PROFILE

Native profile:

* avatar
* name
* username
* bio
* location
* contributor status
* posters
* activity

Do not expose private settings/profile data.

---

# 65. SETTINGS

Implement:

* Account
* Privacy
* Notifications
* Appearance
* Location
* Security
* Poster Mode

Support:

* light/dark/system
* notification preferences
* message preferences
* phone visibility
* logout
* account deletion if supported by current product

---

# 66. BLOCKING

Preserve:

`user_blocks`

and:

`is_blocked_between`

semantics.

Every mobile query involving another user must respect blocking where the web does.

Do not create mobile-only block behavior.

---

# 67. REPORTING

Native report form must include:

* target
* reason
* details
* optional evidence

Use the existing:

`reports`

system.

Preserve:

* authenticated reporter
* unique reporter/target
* rate limits
* weighted scoring
* human moderation queue

Do NOT implement:

"five flags = delete".

The actual backend intentionally does NOT use automatic deletion based on report count.

---

# 68. MODERATION

Inspect whether staff mobile moderation is actually useful.

If the existing web moderation console remains the intended administrative interface, do not unnecessarily rebuild the entire moderation desk.

If implementing mobile staff capabilities:

* preserve staff authorization
* use secure server-side operations where necessary
* never put service-role credentials in Android
* maintain audit logs

Normal users must NEVER access moderation capabilities.

---

# 69. DATABASE SECURITY

All ordinary mobile operations must use:

* authenticated Supabase session
* PostgREST
* RPC
* RLS

Never:

* service role
* admin key
* direct database password
* privileged HTTP endpoint without proper authorization

Treat all device input as hostile.

---

# 70. KNOWN SECURITY DETAIL

The exact location is already protected by database redaction.

Do NOT accidentally undermine this by adding a mobile API that selects:

`poster_locations`

for ordinary users.

Only owner/staff should access exact coordinates.

---

# 71. FOLLOWERS

There is an existing potential follower-count issue.

Verify the current `setFollow` implementation and `profiles` protection trigger before depending on:

* follower_count
* following_count

Do not display fabricated counts.

If the existing count mechanism is actually broken:

document it and make a backward-compatible fix if necessary.

Test both web and mobile.

---

# 72. VALIDATION ERROR MAPPING

The web has an `ActionResult` style of errors.

Mobile must create an equivalent UX.

Map relevant backend errors such as:

```text
23505 â†’ duplicate/already exists
42501 â†’ forbidden
23503 â†’ invalid reference
23514 â†’ validation error
rate_limited â†’ quota/rate limit
blocked â†’ blocked
messages_disabled â†’ messaging disabled
cannot_message_self â†’ invalid action
```

Do not expose SQLSTATE codes directly to users.

---

# 73. REALTIME PRINCIPLE

Realtime messages are NOT automatically authoritative.

When receiving a realtime event:

1. Update/reconcile the local UI.
2. Use authoritative database/API data when necessary.
3. Deduplicate by row/message ID.
4. Handle reconnect.
5. Clean up channels.

Avoid duplicate subscriptions when navigating between screens.

---

# 74. REALTIME CHANNEL CLEANUP

Every screen that subscribes must clean up subscriptions.

Examples:

```text
poster stats
comments
feed
notifications
chat
typing
```

When the screen disappears, remove the channel/listener.

Prevent memory leaks.

---

# 75. NETWORK RESILIENCE

Support:

* offline state
* reconnect
* retry
* stale data
* failed image uploads
* failed messages
* failed likes/saves
* realtime reconnection

Never trap users on a blank screen.

---

# 76. LOADING STATES

Implement skeleton/loading states for:

* home
* explore
* map
* poster detail
* comments
* chat
* notifications
* profile
* Creator Studio

---

# 77. ERROR STATES

Every network action needs:

* loading
* success
* error
* retry

Do not display raw server/database errors.

---

# 78. ACCESSIBILITY

Support:

* accessible labels
* screen readers
* good contrast
* reasonable text scaling
* adequate touch targets
* reduced motion

---

# 79. THEMING

Preserve the existing user preference:

`theme_pref`

with:

```text
light
dark
system
```

The Android theme should synchronize with the same preference model.

---

# 80. TYPOGRAPHY

Preserve Poster bilingual support.

The web uses:

* Barlow Condensed for display
* Mukta for body
* Noto Sans Devanagari fallback

Determine the most appropriate locally bundled/native font setup for Android.

Do not depend on network font loading for critical UI.

---

# 81. APP ICON / BRANDING

Create proper native:

* app icon
* adaptive icon
* splash screen
* notification icon

Use Poster branding.

Do not leave Expo placeholders.

---

# 82. PUSH NOTIFICATION SETUP

If push requires Firebase/FCM configuration:

DO NOT replace Supabase with Firebase.

Use Firebase only for the Android push infrastructure if necessary.

Guide me step-by-step.

Example:

## ACTION REQUIRED â€” FIREBASE / FCM

1. Open the official console.
2. Select/create the appropriate Poster project.
3. Add the Android application.
4. Enter the confirmed package name.
5. Configure required Android credentials.
6. Explain the required `google-services.json` handling.
7. Explain whether it belongs in EAS secrets or repository according to its actual sensitivity.
8. Configure EAS.
9. Build development APK.
10. Test device token.
11. Test push.
12. Test notification tap/deep link.

Never ask me to put private server credentials into the mobile bundle.

---

# 83. EXTERNAL SETUP PRINCIPLE

Whenever I need to perform an external action:

DO NOT say:

"Configure this yourself."

Give exact steps.

Use:

## ACTION REQUIRED

### Service

### Open

Official URL.

### Click

Exact navigation.

### Enter

Exact fields.

### Copy

Exact value needed.

### Put it here

Exact local/configuration location.

### Security

Tell me what is secret.

### Verify

Explain how we know it worked.

Do this for:

* Google Cloud
* Supabase
* Firebase/FCM if required
* EAS
* maps if required
* Play Console
* domain/DNS if needed

---

# 84. EAS BUILD

Configure build profiles for:

### development

Installable development APK.

### preview

Internal tester APK.

### production

Google Play AAB.

Use current EAS practices.

Expo's current Android development workflow uses an APK for development builds, while AAB is the normal Play distribution format.

---

# 85. DEVELOPMENT COMMANDS

Document exact commands for:

* install
* start development server
* build development APK
* install APK through adb
* preview build
* production AAB

Inspect actual dependencies and choose commands accordingly.

---

# 86. ANDROID DEVICE DEVELOPMENT

I primarily want to work using:

* OpenCode
* terminal
* adb
* physical Android phone
* EAS

Do NOT make Android Studio a required daily IDE.

Use it only when Android SDK/emulator/native tooling genuinely requires it.

---

# 87. APP IDENTIFIER

Choose the final Android package/application ID deliberately.

Before locking it:

1. Inspect repository.
2. Check whether an Android ID already exists.
3. Check whether a previous Poster app identifier exists.
4. Select the production-safe identifier.
5. Document it.

The identifier becomes important for:

* Google OAuth
* FCM
* signing
* deep links
* Play Console

Do not casually change it later.

---

# 88. SIGNING

Configure development/preview/production signing safely.

Never commit:

* keystores
* passwords
* signing secrets
* private credentials

Account for:

* development certificate
* EAS production certificate
* Google Play App Signing certificate

Document which fingerprint belongs to which configuration.

---

# 89. PLAY STORE

Prepare:

* AAB
* versioning
* application ID
* app icon
* screenshots
* privacy policy
* data safety
* content rating
* store metadata
* signing

Before implementation/submission, check Google's CURRENT Play requirements rather than trusting old tutorials.

---

# 90. WEB REGRESSION TESTING

After any backend/schema change:

run the web application's:

```text
npm run lint
npm run typecheck
npm run build
npm test
```

and appropriate diagnostic probes.

The current repository has only two formal unit test files and no Playwright/Cypress suite, so do not mistake the existing test suite for comprehensive coverage.

---

# 91. CREATE MOBILE TESTS

Add appropriate mobile tests for:

* validation
* auth
* feed data mapping
* likes
* saves
* comments
* chat
* notification routing
* location privacy handling
* deep links
* permission states

---

# 92. TWO-CLIENT TESTING

Mandatory.

Use:

### Web browser

and

### Android application

Test:

Web like â†’ Android update.

Android like â†’ Web update.

Web comment â†’ Android.

Android comment â†’ Web.

Web chat â†’ Android.

Android chat â†’ Web.

Web notification event â†’ Android push.

Android-created poster â†’ Web.

Web-created poster â†’ Android.

---

# 93. GOOGLE AUTH CROSS-PLATFORM TEST

Test:

1. Existing account.
2. Android Google login.
3. Same Supabase user.
4. Same profile.
5. Same posters.
6. Same saved content.
7. Same notifications.
8. Same conversations.
9. Logout.
10. Login again.
11. Web login.
12. Confirm same identity.

Do not accidentally create duplicate accounts.

---

# 94. LOCATION PRIVACY TEST

Create posters using:

* exact
* approximate
* area

Then verify:

### Owner

can see their permitted exact location.

### Other user

never receives another user's private exact coordinates.

### Web

still behaves correctly.

### Android

matches web privacy behavior.

---

# 95. CHAT TEST

Test:

* new conversation
* existing conversation
* message delivery
* typing
* read state
* reaction
* reconnect
* duplicate prevention
* blocked users
* messaging disabled
* Android back
* background/foreground
* notification tap

---

# 96. UPLOAD TEST

Test:

* gallery
* camera
* multiple images
* compression
* upload
* large image
* invalid image
* retry
* network interruption
* private image access
* unauthorized access

---

# 97. DEEP LINK TEST

Test:

* browser URL
* WhatsApp link
* adb link
* notification tap
* cold app launch
* warm app launch

Verify:

```text
Poster link â†’ PosterDetail screen
Profile link â†’ Profile screen
Message link â†’ Conversation screen
Notification â†’ relevant destination
```

---

# 98. MOBILE SECURITY AUDIT

Before completion verify:

* service role not bundled
* agent key not bundled
* Resend key not bundled
* database password not bundled
* privileged endpoints protected
* RLS active
* private coordinates protected
* private messages protected
* private storage protected
* user-generated content validated

---

# 99. DO NOT MAKE MOBILE-ONLY BUSINESS RULES

Whenever a business rule already exists in the database:

prefer the backend as the authority.

Do not duplicate:

* counters
* report weights
* rate limits
* poster status rules
* location redaction
* notification generation
* expiration

The mobile UI can reflect the rules but should not replace the backend authority.

---

# 100. CURRENT KNOWN DEBT TO TRACK

Create/update:

`MOBILE_STATUS.md`

with these items:

```text
D1 â€” soft_delete_comment missing from tracked migrations

D2 â€” poster UPDATEâ†’active contributor check inconsistent
     with open INSERT posting

D3 â€” Zod/DB validation length mismatches

D4 â€” stale project documentation

D6 â€” follower count path needs verification

D9 â€” conversations/conversation_participants realtime
     publication gap

D11 â€” push notifications not implemented

D12 â€” storage orphan cleanup missing

D13 â€” email currently triggered only from server actions
```

Do not silently "fix" every debt.

Classify each:

* required for mobile
* optional
* web technical debt
* cross-platform product decision

---

# 101. FIXES REQUIRED BEFORE DEPENDING ON THEM

At minimum investigate:

### D1

Comment delete RPC.

### D9

Chat realtime publication.

### D3

Shared mobile validation must follow DB constraints.

### Upload/image

Bearer-native authentication support.

### Push

New architecture.

Do not change unrelated systems unnecessarily.

---

# 102. SHARED DOMAIN EXTRACTION

When safe, extract pure modules.

Potential:

```text
packages/shared/
â”œâ”€â”€ types/
â”œâ”€â”€ validation/
â”œâ”€â”€ constants/
â””â”€â”€ domain/
```

Do NOT move:

* Next.js server actions
* DOM components
* proxy
* server Supabase clients
* service-role code
* email sender

---

# 103. UI/WEB SEPARATION

The native app should NOT import:

```text
src/components/*
src/app/*
```

as UI.

It should implement its own UI.

Shared data/domain logic may be extracted carefully.

---

# 104. MOBILE DESIGN

The Android application should feel like Poster rather than a generic Expo application.

Preserve:

* typography
* branding
* category identity
* bilingual experience
* cards
* restrained motion
* light/dark
* community feeling

But design interactions specifically for mobile.

---

# 105. MOBILE HOME

Build:

* greeting/header
* location/context
* feed tabs
* poster feed
* pull to refresh
* infinite scroll
* notification access
* quick search

Keep it visually clean.

---

# 106. EXPLORE

Build:

* search
* categories
* trending
* nearby
* latest
* popular
* events
* jobs
* community

---

# 107. CREATE

Make Create prominent but only available according to the actual current authorization/product decision.

If currently open posting remains:

authenticated users can create according to backend.

If the product rule is deliberately changed:

implement the cross-platform backend rule, not a mobile-only rule.

---

# 108. MAP

Make map a first-class native experience.

Provide:

* category filters
* search
* current location
* nearby
* marker cluster
* marker preview
* poster detail

---

# 109. MESSAGES

Make the mobile chat one of the strongest experiences.

Use:

* native conversation list
* unread badges
* message bubbles
* typing
* reactions
* read status
* keyboard-aware composer
* reconnect
* retry

---

# 110. PROFILE

Native social profile.

Do not turn it into an admin page.

Use appropriate tabs.

---

# 111. NOTIFICATIONS

Native notification center plus push.

Keep the existing notification types.

---

# 112. CREATOR STUDIO

Native creator dashboard.

Use compact cards rather than desktop tables.

---

# 113. PERFORMANCE

Optimize for real Android hardware.

Especially:

* 4GB RAM devices
* slower networks
* mid-range CPUs
* large image posters
* map rendering
* chat lists

Use:

* virtualized lists
* pagination
* image caching
* image compression
* lazy loading
* memoization only where justified
* limited realtime subscriptions

---

# 114. APP LIFECYCLE

Handle:

* cold start
* warm start
* background
* foreground
* logout
* expired session
* network reconnect
* deep-link launch
* notification tap

---

# 115. FINAL ARCHITECTURE

The end-state must look conceptually like:

```text
                    POSTER PLATFORM
                          â”‚
             â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
             â”‚                         â”‚
       NEXT.JS WEB              REACT NATIVE
       APPLICATION              ANDROID APP
             â”‚                         â”‚
             â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                          â”‚
                   SHARED BACKEND
                          â”‚
          â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
          â”‚               â”‚                â”‚
       SUPABASE          API            REALTIME
       DATABASE        ROUTES            EVENTS
          â”‚
      RLS/TRIGGERS/
      RPC/CRON
```

The two clients share the same platform.

---

# 116. FINAL DEFINITION OF DONE

Do not consider the Android application complete until all applicable items work:

## Core

* [ ] Native React Native application
* [ ] No WebView
* [ ] Expo Router
* [ ] Native Android navigation
* [ ] Android back handling
* [ ] Safe areas
* [ ] keyboard handling

## Authentication

* [ ] Login
* [ ] Signup
* [ ] Logout
* [ ] Session restore
* [ ] Password recovery
* [ ] Google native login

## Social

* [ ] Feed
* [ ] Search
* [ ] Likes
* [ ] Saves
* [ ] Comments
* [ ] Replies
* [ ] Follow
* [ ] Share

## Posters

* [ ] Poster creation
* [ ] Multiple images
* [ ] Compression
* [ ] Location
* [ ] Location privacy
* [ ] Expiration
* [ ] Poster detail
* [ ] Poster editing/management

## Chat

* [ ] Conversations
* [ ] Realtime messages
* [ ] Typing
* [ ] Read state
* [ ] Reactions
* [ ] Reconnect/catch-up
* [ ] Cross-platform webâ†”Android test

## Notifications

* [ ] In-app notification list
* [ ] Realtime notifications
* [ ] Push tokens
* [ ] Push delivery
* [ ] Notification tap
* [ ] Deep link routing

## Native

* [ ] Gallery
* [ ] Camera where appropriate
* [ ] Native map
* [ ] Native share
* [ ] Location permission
* [ ] Push permission
* [ ] Deep links
* [ ] App Links

## Security

* [ ] No service role key in APK
* [ ] No database password
* [ ] No agent key
* [ ] RLS respected
* [ ] Private location protected
* [ ] Private messages protected
* [ ] Private storage protected

## Builds

* [ ] Development APK
* [ ] Preview APK
* [ ] Production AAB

## Regression

* [ ] Web app still builds
* [ ] Web app still authenticates
* [ ] Web Google login works
* [ ] Web posters work
* [ ] Web chat works
* [ ] Web realtime works
* [ ] Web moderation works

---

# 117. EXTERNAL SETUP GUIDANCE

Whenever a configuration step cannot be automated:

STOP and guide me.

Do NOT continue with guessed values.

Use:

## ACTION REQUIRED

**Service:** ...

**Open:** official current URL

**Click path:**

1. ...
2. ...
3. ...

**Enter:**

* ...
* ...

**Copy:**

* ...

**Store as:**

```text
VARIABLE_NAME
```

**Security:**

Explain whether it is public or secret.

**Verify:**

Give an exact test.

Then continue after I confirm completion.

---

# 118. FINAL REPORT

When implementation is complete provide:

## Architecture

What was created.

## Web changes

Every modification made to the existing web app.

## Backend changes

Every migration/API change.

## Mobile

Screens/routes/components.

## Shared code

What was extracted.

## Authentication

Exact Android auth flow.

## Google OAuth

Exact configuration required.

## Push

Exact architecture.

## Deep links

Exact configuration.

## Environment

Variable names only.

## Builds

Exact commands.

## Testing

What was actually tested.

## Remaining manual setup

Only genuine manual tasks.

## Known limitations

Only real limitations.

Never claim something works unless verified.

---

# 119. MOST IMPORTANT WORKING PRINCIPLE

Follow:

**Inspect â†’ Plan â†’ Harden backend where genuinely required â†’ Create mobile foundation â†’ Authenticate â†’ Build core UI â†’ Integrate backend â†’ Add realtime â†’ Add native capabilities â†’ Test cross-platform â†’ Fix â†’ Polish â†’ Build â†’ Document**

Do not rush.

Do not create fake functionality.

Do not create duplicate backend systems.

Do not replace working web functionality.

Do not silently change product rules.

Build Poster Android as a real second client of the existing Poster platform.

The final result must feel like:

**Poster Web + Poster Android = one Poster product.** 

