import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as canvas_mod
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "Project Defense & Documentation Kit.pdf"

INK = colors.HexColor("#12151C")
NAVY = colors.HexColor("#1F3350")
STEEL = colors.HexColor("#3E5C82")
RULE = colors.HexColor("#C9CFD8")
BAND = colors.HexColor("#F4F6F9")
ACCENT = colors.HexColor("#B03A2E")

PAGE_W, PAGE_H = A4
MARGIN = 20 * mm
CONTENT_W = PAGE_W - 2 * MARGIN

TITLE = "Project Defense & Documentation Kit"
PROJECT = "Poster - Hyper-Local Noticeboard Ecosystem"

styles = {
    "cover_over": ParagraphStyle(
        "cover_over", fontName="Helvetica-Bold", fontSize=10, leading=14,
        alignment=TA_CENTER, textColor=STEEL, spaceAfter=6, wordSpace=3,
    ),
    "cover_title": ParagraphStyle(
        "cover_title", fontName="Times-Bold", fontSize=40, leading=46,
        alignment=TA_CENTER, textColor=INK, spaceAfter=4,
    ),
    "cover_sub": ParagraphStyle(
        "cover_sub", fontName="Times-Bold", fontSize=17, leading=22,
        alignment=TA_CENTER, textColor=NAVY, spaceAfter=6,
    ),
    "cover_tag": ParagraphStyle(
        "cover_tag", fontName="Times-Italic", fontSize=11.5, leading=16,
        alignment=TA_CENTER, textColor=colors.HexColor("#4A5261"), spaceAfter=4,
    ),
    "h1": ParagraphStyle(
        "h1", fontName="Times-Bold", fontSize=15, leading=19, textColor=colors.white,
        spaceBefore=16, spaceAfter=10, backColor=NAVY, borderPadding=(6, 8, 6, 8),
    ),
    "h2": ParagraphStyle(
        "h2", fontName="Times-Bold", fontSize=12, leading=15, textColor=NAVY,
        spaceBefore=12, spaceAfter=5,
    ),
    "h3": ParagraphStyle(
        "h3", fontName="Times-BoldOblique", fontSize=10.5, leading=14,
        textColor=STEEL, spaceBefore=8, spaceAfter=3,
    ),
    "body": ParagraphStyle(
        "body", fontName="Times-Roman", fontSize=10.5, leading=15,
        alignment=TA_JUSTIFY, textColor=INK, spaceAfter=7,
    ),
    "bullet": ParagraphStyle(
        "bullet", fontName="Times-Roman", fontSize=10.5, leading=14.5,
        alignment=TA_JUSTIFY, textColor=INK, leftIndent=16, bulletIndent=4,
        spaceAfter=4,
    ),
    "num": ParagraphStyle(
        "num", fontName="Times-Roman", fontSize=10.5, leading=14.5,
        alignment=TA_JUSTIFY, textColor=INK, leftIndent=22, bulletIndent=4,
        spaceAfter=4,
    ),
    "q": ParagraphStyle(
        "q", fontName="Helvetica-Bold", fontSize=10.5, leading=14,
        textColor=NAVY, spaceBefore=9, spaceAfter=3, backColor=BAND,
        borderPadding=(5, 6, 5, 6),
    ),
    "a": ParagraphStyle(
        "a", fontName="Times-Roman", fontSize=10.5, leading=15,
        alignment=TA_JUSTIFY, textColor=INK, spaceAfter=6,
    ),
    "th": ParagraphStyle(
        "th", fontName="Helvetica-Bold", fontSize=7.8, leading=9.6,
        textColor=colors.white,
    ),
    "td": ParagraphStyle(
        "td", fontName="Helvetica", fontSize=7.4, leading=9.4, textColor=INK,
    ),
    "meta_l": ParagraphStyle(
        "meta_l", fontName="Helvetica-Bold", fontSize=9, leading=12.5, textColor=NAVY,
    ),
    "meta_v": ParagraphStyle(
        "meta_v", fontName="Helvetica", fontSize=9, leading=12.5, textColor=INK,
    ),
    "toc": ParagraphStyle(
        "toc", fontName="Times-Roman", fontSize=11, leading=19, textColor=INK,
        leftIndent=10,
    ),
    "note": ParagraphStyle(
        "note", fontName="Times-Italic", fontSize=9.5, leading=13,
        alignment=TA_CENTER, textColor=colors.HexColor("#4A5261"), spaceBefore=4,
    ),
    "foot": ParagraphStyle(
        "foot", fontName="Times-Italic", fontSize=8.5, leading=12,
        alignment=TA_JUSTIFY, textColor=colors.HexColor("#4A5261"),
    ),
}


def fmt(text):
    t = escape(str(text))
    t = t.replace("\n", "<br/>")
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t, flags=re.S)


def P(text, style="body"):
    return Paragraph(fmt(text), styles[style])


def B(text, style="bullet", mark="\u2022"):
    return Paragraph(fmt(text), styles[style], bulletText=mark)


def N(text, i):
    return Paragraph(fmt(text), styles["num"], bulletText=f"{i}.")


def heading(text, level=1):
    if level == 1:
        return Paragraph(fmt(text), styles["h1"])
    if level == 2:
        return Paragraph(fmt(text), styles["h2"])
    return Paragraph(fmt(text), styles["h3"])


def table(header, rows, widths, zebra=True):
    data = [[Paragraph(fmt(h), styles["th"]) for h in header]]
    for row in rows:
        data.append([Paragraph(fmt(c), styles["td"]) for c in row])
    t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    style_cmds = [
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.4, RULE),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, NAVY),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    if zebra:
        style_cmds.append(
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BAND])
        )
    t.setStyle(TableStyle(style_cmds))
    return t


def meta_table(rows, widths=(115, CONTENT_W - 115)):
    data = [
        [Paragraph(fmt(a), styles["meta_l"]), Paragraph(fmt(b), styles["meta_v"])]
        for a, b in rows
    ]
    t = Table(data, colWidths=list(widths), hAlign="CENTER")
    t.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE),
                ("LINEABOVE", (0, 0), (-1, 0), 0.8, NAVY),
                ("BACKGROUND", (0, 0), (0, -1), BAND),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    return t


class KitDoc(BaseDocTemplate):
    def __init__(self, filename):
        super().__init__(
            filename,
            pagesize=A4,
            leftMargin=MARGIN,
            rightMargin=MARGIN,
            topMargin=MARGIN,
            bottomMargin=18 * mm,
            title=TITLE,
            author="[Student Name] - Poster Final Year Project",
            subject="Final Year University College Project - Documentation & Defense Kit",
        )
        cover_frame = Frame(MARGIN, 18 * mm, CONTENT_W, PAGE_H - 2 * MARGIN, id="cover")
        body_frame = Frame(
            MARGIN, 18 * mm, CONTENT_W, PAGE_H - 2 * MARGIN - 14 * mm, id="body"
        )
        self.addPageTemplates(
            [
                PageTemplate(id="Cover", frames=[cover_frame], onPage=self._cover_page),
                PageTemplate(id="Body", frames=[body_frame], onPage=self._body_page),
            ]
        )

    @staticmethod
    def _cover_page(c, doc):
        c.saveState()
        c.setStrokeColor(NAVY)
        c.setLineWidth(2.4)
        c.rect(MARGIN - 6, PAGE_H - MARGIN - 6, CONTENT_W + 12, 12 * mm + 6)
        c.setLineWidth(1.2)
        c.rect(MARGIN - 6, 12 * mm, CONTENT_W + 12, 10 * mm)
        c.restoreState()

    @staticmethod
    def _body_page(c, doc):
        c.saveState()
        c.setFont("Helvetica", 7.6)
        c.setFillColor(colors.HexColor("#6B7280"))
        c.drawString(MARGIN, PAGE_H - MARGIN + 6, "POSTER  |  " + TITLE)
        c.drawRightString(
            PAGE_W - MARGIN, PAGE_H - MARGIN + 6, "Final Year University College Project"
        )
        c.setStrokeColor(RULE)
        c.setLineWidth(0.6)
        c.line(MARGIN, PAGE_H - MARGIN + 2, PAGE_W - MARGIN, PAGE_H - MARGIN + 2)
        c.line(MARGIN, 13 * mm, PAGE_W - MARGIN, 13 * mm)
        c.setFont("Times-Italic", 8.2)
        c.setFillColor(colors.HexColor("#6B7280"))
        c.drawString(MARGIN, 9.4 * mm, "v1.0.5  |  Supabase + Expo EAS")
        c.drawCentredString(PAGE_W / 2, 9.4 * mm, f"Page {c.getPageNumber()}")
        c.drawRightString(PAGE_W - MARGIN, 9.4 * mm, "github.com/JanakAwasthi/poster-app")
        c.restoreState()


def cover():
    story = [
        Spacer(1, 16 * mm),
        Paragraph("FINAL YEAR UNIVERSITY COLLEGE PROJECT", styles["cover_over"]),
        Spacer(1, 3 * mm),
        Paragraph("POSTER", styles["cover_title"]),
        Paragraph(TITLE, styles["cover_sub"]),
        Paragraph("A Cross-Platform Hyper-Local Noticeboard Ecosystem", styles["cover_tag"]),
        Paragraph(
            "React Native (Expo)  |  Next.js Web  |  Supabase Backend-as-a-Service",
            styles["cover_tag"],
        ),
        Spacer(1, 12 * mm),
        meta_table(
            [
                ("Document", "Project Defense & Documentation Kit (Formal Academic Report)"),
                ("Project", PROJECT),
                ("Problem domain", "Hyper-local community noticeboards for Nepal"),
                (
                    "Mobile client",
                    "React Native 0.86 / Expo SDK 57 - Android standalone build v1.0.5 "
                    "(package com.janakawasthi.poster)",
                ),
                ("Web client", "Next.js 16 App Router / React 19 / TypeScript"),
                (
                    "Backend",
                    "Supabase BaaS - PostgreSQL, Auth, Realtime, Storage, pg_cron "
                    "(Row Level Security on every table)",
                ),
                (
                    "Build pipeline",
                    "Expo Application Services (EAS) - preview APK (internal) / "
                    "production AAB (Play Store)",
                ),
                ("Repository", "https://github.com/JanakAwasthi/poster-app"),
                ("Submitted by", "[Student Name]"),
                ("Enrollment no.", "[Enrollment / Roll Number]"),
                ("Institution", "[College / University Name]"),
                ("Department", "[Department of Computer Science / IT]"),
                ("Faculty guide", "[Faculty Guide Name]"),
                ("Academic session", "[2025 - 2026]"),
            ]
        ),
        Spacer(1, 10 * mm),
        Paragraph(
            "Prepared for academic evaluation. All technical claims in this document are "
            "traceable to the project repository, its Supabase migration files, and the "
            "EAS build records.",
            styles["note"],
        ),
        NextPageTemplate("Body"),
        PageBreak(),
    ]
    return story


def contents():
    rows = [
        ("1.", "Project Abstract & System Overview"),
        ("2.", "Database Architecture & Schema Specification"),
        ("3.", "Tech Stack Rationale (Justification for the Panel)"),
        ("4.", "Master Defense Viva: Top 10 Expected Questions & Answers"),
        ("5.", "Engineering Mitigation Statement - The Map Issue"),
        ("", "Appendix A - Verbatim Disclaimer / Footnote"),
    ]
    story = [heading("CONTENTS", 1)]
    for n, t in rows:
        story.append(Paragraph(f"<b>{n}</b>&nbsp;&nbsp;{fmt(t)}", styles["toc"]))
    story.append(PageBreak())
    return story


def section_one():
    s = [heading("1. PROJECT ABSTRACT & SYSTEM OVERVIEW", 1)]
    s.append(heading("1.1 Abstract", 2))
    s.append(
        P(
            "Nepal's neighbourhoods still rely on physical noticeboards, word of mouth and "
            "fragmented social-media groups to exchange hyper-local information such as jobs, "
            "rentals, lost-and-found notices and community announcements. These channels lack "
            "geographic relevance, chronological structure, moderation and any guarantee of "
            "authenticity. This project presents Poster, a cross-platform digital noticeboard "
            "ecosystem that consolidates location-scoped notices into a single moderated, "
            "real-time feed. The system comprises a React Native (Expo SDK 57) Android client, "
            "a Next.js 16 web client, and a unified Supabase Backend-as-a-Service layer hosting "
            "PostgreSQL with Row Level Security, Authentication, Realtime and Storage. The "
            "architecture follows a database-first security model in which authorisation, rate "
            "limiting, counter synchronisation and content-lifecycle rules execute inside the "
            "database through 27 tables, more than 70 Row Level Security policies, 31 triggers "
            "and 21 stored procedures, rendering the client a non-authoritative convenience "
            "layer. Both clients share a single Zod validation and TypeScript type layer to "
            "guarantee behavioural parity. Results: a standalone Android build (v1.0.5) "
            "produced through Expo Application Services, a production web deployment, realtime "
            "messaging and notification delivery, and deliberate graceful degradation of "
            "platform-dependent features. The methodology demonstrates that a managed backend "
            "with in-database authorisation can deliver a defensible, testable full-stack system "
            "without a bespoke API server."
        )
    )
    s.append(heading("1.2 System Architecture", 2))
    s.append(
        P(
            "The system is a two-client, one-backend topology. Both clients speak the same "
            "PostgREST wire protocol through supabase-js; neither client owns a private data "
            "model. The web client adds a server tier (Next.js Server Actions and Route "
            "Handlers) for privileged operations such as image upload, moderation and push "
            "dispatch, while the mobile client performs most reads and writes directly against "
            "PostgREST under the signed-in user's JWT."
        )
    )
    s.append(
        table(
            ["Component", "Technology", "Architectural role"],
            [
                [
                    "Mobile client",
                    "React Native 0.86, Expo SDK 57, expo-router, Hermes",
                    "Android/iOS application. Session persisted in AsyncStorage (PKCE flow). "
                    "Renders feeds, composer, chat, notifications; subscribes to Realtime "
                    "channels; registers Expo push tokens.",
                ],
                [
                    "Web client",
                    "Next.js 16 App Router, React 19, Server Actions, Tailwind v4",
                    "Server Components read data; Server Actions perform gated, Zod-validated "
                    "writes; middleware (proxy) refreshes HTTP-only cookie sessions on every "
                    "matched request.",
                ],
                [
                    "Shared code layer",
                    "TypeScript, Zod 4 schemas, generated database.types.ts",
                    "Single source of truth for input validation, formatting, feed/comment "
                    "logic and DB row types; vendored into the mobile repo by "
                    "scripts/sync-shared.mjs because EAS cloud builds archive one repository.",
                ],
                [
                    "Backend-as-a-Service",
                    "Supabase - Postgres, Auth, Realtime, Storage, pg_cron",
                    "Hosts 27 tables with RLS on every table, 31 triggers, 21 RPC functions, "
                    "4 scheduled pg_cron jobs, logical-replication Realtime and private "
                    "storage buckets.",
                ],
                [
                    "Build & delivery",
                    "Expo Application Services (EAS)",
                    "Cloud compilation, managed signing keystore, per-environment EXPO_PUBLIC_* "
                    "inlining, artifact generation (preview APK, production AAB).",
                ],
                [
                    "Edge / web tier",
                    "Vercel (web) + Route Handlers",
                    "/api/upload, /api/image, /api/push/dispatch, /api/mobile/*, /api/agent/* "
                    "- server-side authz, MIME re-validation and service-role storage access.",
                ],
            ],
            [78, 128, CONTENT_W - 206],
        )
    )
    s.append(heading("1.3 Data Flow", 2))
    s.append(
        P(
            "A single write traverses a deterministic path; every stage is observable and "
            "independently testable:"
        )
    )
    steps = [
        "**Bundle-time configuration.** Metro inlines the EXPO_PUBLIC_* variables (Supabase "
        "URL, anon key, site URL, Google client id) into the JS bundle at build time; env.ts "
        "fails fast with a typed error if any required key is absent.",
        "**Session establishment.** Email/password or Google (native idToken + SHA-256 nonce "
        "on mobile, OAuth redirect on web) yields a Supabase JWT. Mobile persists it in "
        "AsyncStorage; web persists it in an HTTP-only cookie.",
        "**Read path (PostgREST).** A typed query is issued with the user's JWT. PostgREST "
        "compiles the relevant SELECT policies into a row filter, so the result set is already "
        "authorisation-safe; the client never receives rows it may not see.",
        "**Write path.** Input is validated by the shared Zod schema (safeParse, never trust), "
        "then written via supabase-js or a web Server Action. BEFORE triggers re-check "
        "spoofing, rate limits, coordinate redaction and publication state.",
        "**Derivation path.** AFTER triggers maintain counters (like/save/comment/view/tap), "
        "write append-only analytics rows and raise notifications through notify(), which "
        "honours blocks and per-type preferences.",
        "**Realtime fan-out.** Postgres WAL is streamed to the Realtime service, which "
        "re-evaluates each table's SELECT policies for the subscriber before emitting. Clients "
        "on chat:{id}, notifications:{uid}, poster:{id} and feed topics patch their local view.",
        "**Client reconciliation.** UI applies an optimistic mutation immediately, then "
        "reconciles with the server result ('server wins'); resubscription refetches whatever "
        "was missed while the socket was down.",
    ]
    for i, t in enumerate(steps, 1):
        s.append(N(t, i))
    s.append(
        table(
            ["Channel topic", "Transport", "Direction / filter"],
            [
                ["chat:{conversationId}", "postgres_changes (wait: true)", "messages INSERT + UPDATE, conversation_id = eq.{id}"],
                ["chat:{id}:typing", "presence + broadcast", "per-conversation typing/online state"],
                ["inbox:{profileId}", "postgres_changes", "messages INSERT (RLS scopes the inbox)"],
                ["notifications:{profileId}", "postgres_changes", "notifications INSERT + UPDATE, user_id = eq.{id}"],
                ["poster:{posterId}", "postgres_changes", "comments INSERT/UPDATE/DELETE, poster_id = eq.{id}"],
                ["poster:{posterId}:stats", "postgres_changes", "posters UPDATE, id = eq.{id} (live counters)"],
                ["feed / feed:{creatorId}", "postgres_changes", "posters INSERT (status = active) + UPDATE"],
            ],
            [128, 138, CONTENT_W - 266],
        )
    )
    s.append(PageBreak())
    return s


def section_two():
    s = [heading("2. DATABASE ARCHITECTURE & SCHEMA SPECIFICATION", 1)]
    s.append(
        P(
            "The production database is versioned as 15 idempotent SQL migrations "
            "(0001_core through 0016_advertisement_category; 0007 is an accepted numbering "
            "gap). The live schema contains 27 tables in the public schema, 13 enumerated "
            "types, 31 triggers, 21 RPC functions, 4 pg_cron jobs, more than 60 explicit "
            "indexes and Row Level Security enabled on every table. RLS is enabled but not "
            "forced, which deliberately allows SECURITY DEFINER functions owned by postgres "
            "to act on behalf of a user while all ordinary traffic remains policy-bound."
        )
    )
    s.append(heading("2.1 Schema Inventory - Core & Identity", 2))
    s.append(
        table(
            ["Table", "Columns (name : type)", "Primary key", "Foreign key", "Constraints / defaults"],
            [
                [
                    "**profiles**",
                    "id uuid; username citext; full_name text; avatar_url text; bio text; "
                    "city/municipality/area text; role user_role; is_verified boolean; "
                    "post_count int; follower_count int; following_count int; "
                    "created_at/updated_at timestamptz",
                    "id",
                    "id -> auth.users(id) ON DELETE CASCADE (1:1 shadow)",
                    "UNIQUE username; CHECK username ~ '^[a-z0-9_]{3,30}$'; bio <= 300; "
                    "role DEFAULT 'user'; counters DEFAULT 0",
                ],
                [
                    "**user_preferences**",
                    "user_id uuid; theme theme_pref; city/municipality/area text; "
                    "notification_prefs jsonb; feed_prefs jsonb; show_phone boolean; "
                    "allow_messages_from message_policy; timestamps",
                    "user_id",
                    "user_id -> profiles(id) CASCADE",
                    "theme DEFAULT 'system'; notification_prefs DEFAULT '{}'; "
                    "show_phone DEFAULT true; policy DEFAULT 'everyone'",
                ],
                [
                    "**user_blocks**",
                    "blocker_id uuid; blocked_id uuid; created_at timestamptz",
                    "(blocker_id, blocked_id)",
                    "both -> profiles(id) CASCADE",
                    "CHECK blocker_id <> blocked_id; idx_user_blocks_blocked",
                ],
                [
                    "**recent_searches**",
                    "user_id uuid; query text; created_at timestamptz",
                    "(user_id, query)",
                    "user_id -> profiles(id) CASCADE",
                    "CHECK char_length(query) BETWEEN 1 AND 120",
                ],
                [
                    "**user_badges**",
                    "id uuid; user_id uuid; badge_key text; awarded_at timestamptz; reason text",
                    "id",
                    "user_id -> profiles(id) CASCADE",
                    "UNIQUE (user_id, badge_key); CHECK badge_key IN (7 award keys); "
                    "system-write only (no client INSERT policy)",
                ],
                [
                    "**poster_applications**",
                    "id uuid; user_id uuid; full_name text; phone text; photo_path text; "
                    "city/municipality text; organization/occupation text; reason text; "
                    "public_info text; status application_status; review_note text; "
                    "reviewed_by uuid; reviewed_at; timestamps",
                    "id",
                    "user_id -> profiles(id) CASCADE; reviewed_by -> profiles(id) SET NULL",
                    "status DEFAULT 'pending'; CHECK lengths; partial UNIQUE (user_id) "
                    "WHERE status = 'pending'",
                ],
                [
                    "**poster_profiles**",
                    "user_id uuid; display_name text; photo_path text; city/municipality "
                    "text; organization/occupation text; verified boolean; "
                    "trust_score numeric(6,2); poster_count int; joined_at/updated_at",
                    "user_id",
                    "user_id -> profiles(id) CASCADE",
                    "Row materialised only while the contributor application is approved; "
                    "public SELECT, no client write policies",
                ],
                [
                    "**categories**",
                    "id uuid; slug text; name text; name_ne text; icon text; color text; "
                    "sort_order int; is_system boolean; owner_id uuid; created_at",
                    "id",
                    "owner_id -> profiles(id) CASCADE (nullable)",
                    "UNIQUE slug, UNIQUE name; 25 seeded rows (jobs ... other + news + "
                    "advertisement); staff-only writes",
                ],
            ],
            [56, 150, 56, 104, CONTENT_W - 366],
        )
    )
    s.append(heading("2.2 Schema Inventory - Content & Engagement", 2))
    s.append(
        table(
            ["Table", "Columns (name : type)", "Primary key", "Foreign key", "Constraints / defaults"],
            [
                [
                    "**posters**",
                    "id uuid; creator_id uuid; title text; description text; category_id uuid; "
                    "custom_category text; tags text[]; image_path text; image_width/height "
                    "int; image_paths text[]; lat/lng double precision; location_label text; "
                    "location_privacy enum; city/municipality/area text; "
                    "contact_phone/whatsapp/url text; visibility enum; status enum; "
                    "published_at/expires_at timestamptz; view/like/comment/save/share/call/"
                    "whatsapp/message_count int; timestamps",
                    "id",
                    "creator_id -> profiles(id) RESTRICT; category_id -> categories(id) RESTRICT",
                    "CHECK title 5-120, description <= 4000, tags <= 8, lat/lng ranges; "
                    "status DEFAULT 'active'; visibility DEFAULT 'public'; "
                    "location_privacy DEFAULT 'exact'; expires_at = now() + 30 days "
                    "(publish guard)",
                ],
                [
                    "**poster_locations**",
                    "poster_id uuid; exact_lat double precision; exact_lng double precision; "
                    "created_at/updated_at",
                    "poster_id",
                    "poster_id -> posters(id) CASCADE, DEFERRABLE INITIALLY DEFERRED",
                    "True coordinates isolated from public rows; SELECT/INSERT/UPDATE "
                    "restricted to owner or staff; populated by BEFORE INSERT/UPDATE trigger",
                ],
                [
                    "**poster_likes**",
                    "poster_id uuid; user_id uuid; created_at timestamptz",
                    "(poster_id, user_id)",
                    "posters CASCADE; profiles CASCADE",
                    "Composite PK makes double-liking structurally impossible",
                ],
                [
                    "**saved_posters**",
                    "poster_id uuid; user_id uuid; created_at timestamptz",
                    "(poster_id, user_id)",
                    "posters CASCADE; profiles CASCADE",
                    "Mirror of poster_likes for bookmarks",
                ],
                [
                    "**poster_views**",
                    "id uuid; poster_id uuid; viewer_id uuid (nullable); viewer_hash text; "
                    "day date; created_at",
                    "id",
                    "posters CASCADE; profiles SET NULL",
                    "UNIQUE (poster_id, viewer_hash, day) - one counted view per viewer per "
                    "day; hash = md5(uid|poster|date)",
                ],
                [
                    "**poster_interactions**",
                    "id uuid; poster_id uuid; user_id uuid (nullable); kind "
                    "interaction_kind; meta jsonb; created_at",
                    "id",
                    "posters CASCADE; profiles SET NULL",
                    "Append-only analytics fact table; source for Creator Studio; written "
                    "by RPC record_interaction()",
                ],
                [
                    "**follows**",
                    "follower_id uuid; followee_id uuid; created_at timestamptz",
                    "(follower_id, followee_id)",
                    "both -> profiles(id) CASCADE",
                    "CHECK follower_id <> followee_id; public SELECT",
                ],
            ],
            [56, 150, 56, 104, CONTENT_W - 366],
        )
    )
    s.append(heading("2.3 Schema Inventory - Social & Messaging", 2))
    s.append(
        table(
            ["Table", "Columns (name : type)", "Primary key", "Foreign key", "Constraints / defaults"],
            [
                [
                    "**comments**",
                    "id uuid; poster_id uuid; user_id uuid; parent_id uuid (nullable); "
                    "body text; like_count int; reply_count int; edited_at timestamptz; "
                    "deleted_at timestamptz (soft delete); timestamps",
                    "id",
                    "posters CASCADE; profiles CASCADE; parent_id -> comments(id) RESTRICT",
                    "CHECK body 1-1200; nesting flattened to depth 2 by "
                    "trg_comments_reparent; 30 comments / 600 s rate limit inside trigger",
                ],
                [
                    "**comment_likes**",
                    "comment_id uuid; user_id uuid; created_at timestamptz",
                    "(comment_id, user_id)",
                    "comments CASCADE; profiles CASCADE",
                    "Maintains comments.like_count via trigger",
                ],
                [
                    "**conversations**",
                    "id uuid; user_a uuid; user_b uuid; subject_poster_id uuid (nullable); "
                    "last_message_at timestamptz; created_at",
                    "id",
                    "user_a/user_b -> profiles(id) CASCADE; subject_poster_id -> posters(id) "
                    "SET NULL",
                    "CHECK user_a < user_b (canonical order) and user_a <> user_b; "
                    "UNIQUE (user_a, user_b, coalesce(subject_poster_id, zero-uuid))",
                ],
                [
                    "**conversation_participants**",
                    "conversation_id uuid; user_id uuid; last_read_at timestamptz; "
                    "unread_count int; joined_at timestamptz; muted boolean",
                    "(conversation_id, user_id)",
                    "conversations CASCADE; profiles CASCADE",
                    "unread_count DEFAULT 0; only the DB increments it "
                    "(trg_participants_protect reverts client attempts)",
                ],
                [
                    "**messages**",
                    "id uuid; conversation_id uuid; sender_id uuid; body text; kind "
                    "message_kind; edited_at; deleted_at (soft); created_at",
                    "id",
                    "conversations CASCADE; profiles CASCADE",
                    "CHECK body 1-2000; kind DEFAULT 'text'; AFTER INSERT trigger applies "
                    "60 msg / 60 s limit, stamps last_message_at, bumps unread_count, notifies",
                ],
                [
                    "**message_reactions**",
                    "message_id uuid; user_id uuid; emoji text; created_at timestamptz",
                    "(message_id, user_id, emoji)",
                    "messages CASCADE; profiles CASCADE",
                    "CHECK char_length(emoji) BETWEEN 1 AND 8; published to Realtime",
                ],
            ],
            [56, 150, 56, 104, CONTENT_W - 366],
        )
    )
    s.append(heading("2.4 Schema Inventory - System, Moderation & Device", 2))
    s.append(
        table(
            ["Table", "Columns (name : type)", "Primary key", "Foreign key", "Constraints / defaults"],
            [
                [
                    "**notifications**",
                    "id uuid; user_id uuid; actor_id uuid (nullable); type "
                    "notification_type; entity_type text; entity_id uuid; data jsonb; "
                    "read_at timestamptz; created_at",
                    "id",
                    "user_id -> profiles(id) CASCADE; actor_id -> profiles(id) SET NULL",
                    "read_at NULL = unread; 17 enum types; insert-only through notify() "
                    "which self-skips, honours blocks and prefs",
                ],
                [
                    "**reports**",
                    "id uuid; reporter_id uuid; target_type report_target; target_id uuid; "
                    "reason report_reason; details text; evidence_path text; weight "
                    "numeric(5,2); status report_status; resolution_note text; reviewed_by "
                    "uuid; reviewed_at; created_at",
                    "id",
                    "reporter_id -> profiles(id) CASCADE; reviewed_by -> profiles(id) "
                    "SET NULL",
                    "Polymorphic target (no FK); UNIQUE (reporter_id, target_type, "
                    "target_id); CHECK no self-report; weight 0.1-3.0 computed by trigger; "
                    "no DELETE policy (evidence preserved)",
                ],
                [
                    "**moderation_actions**",
                    "id uuid; moderator_id uuid; action text; target_type text; target_id "
                    "uuid; reason text; metadata jsonb; created_at",
                    "id",
                    "moderator_id -> profiles(id) RESTRICT",
                    "Append-only audit log: trg_moderation_no_update raises "
                    "'moderation_actions is append_only' on UPDATE/DELETE",
                ],
                [
                    "**action_throttle**",
                    "user_id uuid; action text; window_start timestamptz; count int",
                    "(user_id, action, window_start)",
                    "user_id -> profiles(id) CASCADE",
                    "Fixed-window bucket consumed by check_rate_limit() inside RLS "
                    "policies and triggers",
                ],
                [
                    "**verification_requests**",
                    "id uuid; user_id uuid; note text; status application_status; "
                    "review_note text; reviewed_by uuid; reviewed_at; timestamps",
                    "id",
                    "user_id -> profiles(id) CASCADE; reviewed_by -> profiles(id) SET NULL",
                    "CHECK note 20-1000; partial UNIQUE (user_id) WHERE status = 'pending'",
                ],
                [
                    "**push_tokens**",
                    "id uuid; user_id uuid; token text; platform text; created_at/updated_at",
                    "id",
                    "user_id -> profiles(id) CASCADE",
                    "UNIQUE (user_id, token); CHECK platform IN ('android','ios','web'); "
                    "registered/deleted by the client under RLS",
                ],
            ],
            [56, 150, 56, 104, CONTENT_W - 366],
        )
    )
    s.append(heading("2.5 Enumerated Types", 2))
    s.append(
        table(
            ["Enum type", "Values"],
            [
                ["user_role", "user, moderator, admin"],
                ["theme_pref", "system, light, dark"],
                ["message_policy", "everyone, followers, nobody"],
                ["application_status", "pending, approved, rejected, suspended"],
                ["location_privacy", "exact, area, approximate"],
                ["poster_visibility", "public, ... (visibility classes)"],
                ["poster_status", "active, draft, archived, expired, suspended"],
                ["interaction_kind", "view, like, save, share, call, whatsapp, comment, follow, message"],
                ["message_kind", "text, system"],
                ["notification_type", "like, comment, reply, save, follow, message, poster_approved, "
                "poster_rejected, poster_suspended, moderation_hidden, moderation_restored, "
                "moderation_removed, expiring_soon, expired, badge_awarded, report_resolved, "
                "application_update"],
                ["report_target", "poster, comment, user"],
                ["report_reason", "spam, scam, harassment, hate, nudity, violence, "
                "misinformation, illegal, personal_info, other"],
                ["report_status", "open, reviewing, actioned, dismissed"],
            ],
            [110, CONTENT_W - 110],
        )
    )
    s.append(heading("2.6 Row Level Security Specification", 2))
    s.append(
        P(
            "Migration 0006 enables RLS on every public table; tables added later opt in "
            "explicitly. The system implements approximately 70 policies. Authorisation is "
            "therefore evaluated per row, per statement, inside Postgres - a leaked anon key "
            "only ever exposes rows the policies permit for the current JWT."
        )
    )
    s.append(
        table(
            ["Table", "Policies", "Policy specification (command: rule)"],
            [
                ["profiles", "4", "SELECT: USING (true) - public read. INSERT: WITH CHECK (id = auth.uid()). UPDATE/DELETE: owner only (id = auth.uid())."],
                ["user_preferences / recent_searches", "2", "ALL: USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())."],
                ["user_blocks", "3", "SELECT: blocker or blocked is me. INSERT: WITH CHECK (blocker = me). DELETE: blocker = me."],
                ["user_badges", "1", "SELECT: USING (true). No write policies - SECURITY DEFINER jobs only."],
                ["poster_applications", "4", "SELECT: owner or staff. INSERT: owner AND check_rate_limit('application_create', 3, 86400) - rate limit inside a policy. UPDATE: staff. DELETE: owner while pending."],
                ["poster_profiles", "1", "SELECT: USING (true). Written only by the approval workflow."],
                ["categories", "4", "SELECT: true. INSERT/UPDATE: is_staff(). DELETE: is_admin()."],
                ["posters", "4", "SELECT: (active AND public AND not blocked-between) OR creator OR staff. INSERT: WITH CHECK (creator_id = auth.uid()) - open posting (0011). UPDATE: creator or staff. DELETE: admin."],
                ["poster_locations", "3", "SELECT/INSERT/UPDATE: staff, or owner of the parent poster. No DELETE policy."],
                ["poster_likes / saved_posters", "3 each", "SELECT/INSERT/DELETE scoped to user_id = auth.uid()."],
                ["poster_views", "2", "INSERT: viewer NULL or self. SELECT: own rows only."],
                ["poster_interactions", "2", "INSERT: user NULL or self. SELECT: self, staff, or parent-poster creator (analytics)."],
                ["follows", "3", "SELECT: true. INSERT/DELETE: follower_id = auth.uid()."],
                ["comments", "4", "SELECT: deleted_at IS NULL and parent poster exists (transitively RLS-filtered). INSERT: author and poster exists. UPDATE: author. DELETE: author or staff."],
                ["comment_likes", "3", "SELECT/INSERT/DELETE: user_id = auth.uid()."],
                ["conversations", "3", "SELECT/INSERT/UPDATE: auth.uid() IN (user_a, user_b). No user DELETE."],
                ["conversation_participants", "3", "SELECT: self, or member of the parent conversation. INSERT/UPDATE: self."],
                ["messages", "4", "SELECT: parent conversation visible (transitive filter). INSERT: sender = me and conversation visible. UPDATE/DELETE: sender = me."],
                ["message_reactions", "3", "SELECT/INSERT: parent message visible (transitive). DELETE: self."],
                ["notifications", "4", "SELECT/INSERT/UPDATE/DELETE: user_id = auth.uid()."],
                ["reports", "3", "SELECT: reporter or staff. INSERT: WITH CHECK (reporter = me). UPDATE: staff. No DELETE."],
                ["action_throttle", "1", "SELECT own bucket only - counters are write-protected."],
                ["moderation_actions", "2", "SELECT: is_staff(). INSERT: staff and moderator_id = me. UPDATE/DELETE blocked by trigger."],
                ["verification_requests", "4", "SELECT: owner or staff. INSERT: owner. UPDATE: staff. DELETE: owner while pending."],
                ["push_tokens", "4", "SELECT/INSERT/UPDATE/DELETE: user_id = auth.uid()."],
            ],
            [96, 44, CONTENT_W - 140],
        )
    )
    s.append(heading("2.7 Triggers, Functions & Scheduled Jobs", 2))
    s.append(
        table(
            ["Trigger / job", "Table & timing", "Function and effect"],
            [
                ["on_auth_user_created", "auth.users AFTER INSERT", "handle_new_user() (DEFINER): creates profile + preferences, sanitises username, idempotent backfill."],
                ["trg_posters_location", "posters BEFORE INSERT/UPDATE OF lat, lng", "Stores true coordinates in poster_locations and publishes redacted coordinates (redact_coords: exact / 0.01-deg grid / md5-derived offset) to posters."],
                ["trg_posters_publish_guard", "posters BEFORE INSERT", "Spoof check (creator = auth.uid() unless trusted writer), rate limit 20/86400 s, sets published_at and expires_at = now() + 30 days."],
                ["trg_*_count (6 counters)", "poster_likes, saved_posters, comments, comment_likes, poster_views AFTER INSERT/DELETE", "Maintains like_count, save_count, comment_count, reply_count, like_count, view_count with greatest(...,0) floors - counters are never client-authoritative."],
                ["trg_poster_tap_counters", "poster_interactions AFTER INSERT", "Mirrors share/call/whatsapp kinds into posters counters."],
                ["trg_*_protect (4)", "profiles, posters, comments, conversation_participants BEFORE UPDATE", "Field-protection: pins roles, ids, timestamps and all counters; reverts unauthorised client writes; stamps edited_at; forces deleted_at on comment edits."],
                ["trg_comments_reparent", "comments BEFORE INSERT", "Flattens reply depth beyond 2 to the root comment; rate limit 30 comments / 600 s."],
                ["trg_*_notify (4)", "likes, saves, comments, messages AFTER INSERT", "Writes poster_interactions and calls notify(), which skips self, blocked pairs and preference-disabled types; message trigger also stamps last_message_at and unread_count."],
                ["trg_reports_before_insert", "reports BEFORE INSERT", "Rate limit 10/3600 s; computes weighted score 0.1-3.0 from account age and prior report history; never auto-actioned."],
                ["trg_applications_reviewed", "poster_applications AFTER UPDATE OF status", "Approval materialises poster_profiles, sets is_verified, notifies; suspension removes the card and un-verifies."],
                ["trg_moderation_no_update", "moderation_actions BEFORE UPDATE/DELETE", "Raises 'moderation_actions is append_only' - the audit log is immutable."],
                ["trg_*_touch (9)", "all mutable tables BEFORE UPDATE", "set_updated_at() keeps updated_at monotonic."],
                ["pg_cron: poster-archive-expired", "*/15 * * * *", "job_archive_expired_posters(): flips expired active posters and notifies owners."],
                ["pg_cron: poster-warn-expiring", "0 * * * *", "job_warn_expiring_posters(): 48-hour expiry warnings (batch 500, 4-day dedupe)."],
                ["pg_cron: poster-prune-notifications", "30 3 * * *", "job_prune_notifications(): deletes read rows older than 90 days."],
                ["pg_cron: poster-badges", "0 4 * * *", "job_badges(): awards the 7 badge keys by deterministic rules."],
            ],
            [110, 118, CONTENT_W - 228],
        )
    )
    s.append(heading("2.8 RPC Surface (Stored Procedures)", 2))
    s.append(
        P(
            "Set-based work is executed next to the data rather than fetched to the client: "
            "nearby_posters(lat, lng, radius, limit) uses an earthdistance bounding box with "
            "blocked-creator exclusion; search_posters(query) performs ILIKE matching across "
            "title, description, category, area and creator name with a hard limit; "
            "get_or_create_conversation() enforces self-message, blocking and policy errors "
            "as SQL exceptions; record_poster_view()/record_interaction() deduplicate and "
            "log analytics; soft_delete_comment() raises 42501 unless the caller owns the "
            "row; check_rate_limit() powers fixed-window throttles both inside policies and "
            "inside triggers. All are exposed through PostgREST /rpc and typed in "
            "database.types.ts."
        )
    )
    s.append(heading("2.9 Realtime Publication & Indexing Strategy", 2))
    s.append(
        table(
            ["Published table", "Realtime operations", "Client topic"],
            [
                ["messages", "INSERT, UPDATE", "chat:{id}, inbox:{uid}"],
                ["notifications", "INSERT, UPDATE", "notifications:{uid}"],
                ["comments", "INSERT, UPDATE, DELETE", "poster:{id}"],
                ["posters", "INSERT, UPDATE", "feed, feed:{creatorId}, poster:{id}:stats"],
                ["message_reactions", "INSERT, DELETE", "chat:{id}"],
            ],
            [110, 150, CONTENT_W - 260],
        )
    )
    s.append(Spacer(1, 5))
    s.append(
        table(
            ["Index", "Table & columns", "Serves"],
            [
                ["idx_posters_feed", "posters (status, created_at DESC)", "Keyset pagination of the home wall"],
                ["idx_posters_category / _city / _creator", "posters (dimension, status, created_at DESC)", "Filtered feeds"],
                ["idx_posters_trending", "posters (status, created_at DESC, like_count DESC, comment_count DESC)", "Trending tab ordering"],
                ["idx_posters_tags", "USING GIN (tags)", "Array containment on tag search"],
                ["idx_posters_title_trgm / _desc_trgm", "USING GIN (title|description gin_trgm_ops)", "Fuzzy ILIKE search"],
                ["idx_posters_geo", "USING GIST (ll_to_earth(coalesce(lat,0), coalesce(lng,0)))", "Nearby radius queries"],
                ["idx_posters_expiry", "posters (expires_at) WHERE status = 'active'", "Partial index for the archive cron"],
                ["idx_notifications_unread", "notifications (user_id) WHERE read_at IS NULL", "Unread badge"],
                ["idx_participants_unread", "conversation_participants (user_id) WHERE unread_count > 0", "Inbox badge"],
                ["idx_messages_conversation", "messages (conversation_id, created_at DESC)", "Chat history pages"],
                ["uq_conversations_pair", "conversations (user_a, user_b, coalesce(subject_poster_id, ...))", "Duplicate-conversation prevention"],
                ["uq_applications_one_pending", "poster_applications (user_id) WHERE status = 'pending'", "One open application per user"],
            ],
            [140, 208, CONTENT_W - 348],
        )
    )
    s.append(PageBreak())
    return s


def section_three():
    s = [heading("3. TECH STACK RATIONALE", 1)]
    s.append(
        P(
            "Each major technology decision is recorded here in the form a review panel "
            "expects: the alternative considered, the criterion of choice, and the trade-off "
            "accepted."
        )
    )
    s.append(heading("3.1 React Native + Expo versus Native Android (Kotlin)", 2))
    s.append(
        P(
            "The product requirement was a cross-platform ecosystem - Android application plus "
            "a web presence - delivered by a single student team within one academic session. "
            "Native Kotlin with Jetpack Compose would have produced an excellent Android "
            "client but would have duplicated the entire domain layer (feed composition, "
            "validation, chat logic, pagination) for a second platform, and would have left "
            "iOS unbuilt. React Native with Expo keeps one typed domain layer that is shared "
            "with the Next.js web client through the vendored src/shared module (Zod schemas, "
            "feed/comment/message helpers, generated database.types.ts). Expo further removes "
            "the highest-risk student-project work: native toolchain and signing. EAS compiles "
            "the APK in the cloud, manages the upload keystore, and injects per-environment "
            "configuration, so no local Android Studio installation or secret handling is "
            "required. Where platform-native capability was unavoidable we integrated native "
            "modules rather than re-implementing them - react-native-nitro-google-signin for "
            "the Google identity provider (SHA-256 nonce, signInWithIdToken) and expo-maps for "
            "the native map view. The accepted trade-off is a bridge/JSI boundary instead of "
            "fully native rendering; measured against the app's workload (list virtualisation, "
            "image grids, chat) this is not a bottleneck, and Hermes bytecode compilation keeps "
            "startup within budget."
        )
    )
    s.append(
        table(
            ["Criterion", "React Native + Expo (chosen)", "Native Android / Kotlin (considered)"],
            [
                ["Platform coverage", "One codebase, Android first, iOS reachable with the same source", "Android only unless a second project is written"],
                ["Domain code reuse", "Shared Zod/validation/types layer with the web client", "Domain layer rewritten for web (or vice versa)"],
                ["Build & signing", "EAS cloud build, managed keystore, no local toolchain", "Local Gradle/Android Studio, manual keystore custody"],
                ["Native capability", "Native modules where it matters (Google Sign-In, Maps, Notifications)", "Everything native by definition"],
                ["Iteration speed", "Fast Refresh, OTA-capable releases (EAS Update), preview APK per change", "Full compile/install cycle; store review for distribution"],
                ["Risk accepted", "Bridge overhead and dependency on Expo's native module ecosystem", "Higher per-feature cost, smaller team throughput"],
            ],
            [92, (CONTENT_W - 92) / 2, (CONTENT_W - 92) / 2],
        )
    )
    s.append(heading("3.2 Supabase (PostgreSQL + Realtime) versus a Hand-Built REST API", 2))
    s.append(
        P(
            "The decisive argument is where authorisation runs. With a conventional REST API, "
            "every endpoint must re-implement ownership checks; a single missed middleware is "
            "an IDOR vulnerability. Supabase inverts this: RLS policies compile into the SQL "
            "itself, so the database returns only rows the caller's JWT is entitled to, and "
            "the same policies automatically govern the Realtime stream. Our stated invariant "
            "is that the UI is a convenience layer and never the authority. Beyond security, "
            "the Realtime engine consumes the Postgres write-ahead log and re-evaluates each "
            "subscriber's SELECT policies before emitting - a push mechanism that a bespoke "
            "API would have had to design, build and operate (WebSocket hub, fan-out, replay). "
            "Auth, storage with signed access, generated TypeScript row types and pg_cron "
            "scheduling arrive as managed services, converting backend engineering effort into "
            "schema and trigger engineering, which is the part this project can defend in "
            "detail. Complex operations remain in SQL as 21 stored procedures (earthdistance "
            "proximity search, trigram search, conversation creation, throttling) so that "
            "set-based work happens next to the data instead of over the wire. The accepted "
            "trade-off is platform dependency; it is mitigated by using standard PostgreSQL, "
            "plain-SQL migrations that can be replayed on any Postgres, and an open-source, "
            "self-hostable backend."
        )
    )
    s.append(
        table(
            ["Criterion", "Supabase BaaS (chosen)", "Custom REST API (Node/Express, considered)"],
            [
                ["Authorisation", "RLS in-database, per row per statement; policies reused by Realtime", "Hand-written middleware per endpoint; easy to forget one"],
                ["Realtime", "WAL-based change streaming with policy re-evaluation included", "WebSocket hub, replay and fan-out built and operated by us"],
                ["Auth & sessions", "Managed email/password + Google OAuth, JWTs, refresh rotation", "Implemented, hardened and maintained from scratch"],
                ["Type safety", "database.types.ts generated from the live schema", "Hand-maintained DTOs drifting from migrations"],
                ["Schema logic", "21 RPCs, 31 triggers, 4 cron jobs inside Postgres", "Logic spread across app code and background workers"],
                ["Cost to deliver", "Schema-first; backend effort concentrated where it is testable", "Large fixed effort before the first feature ships"],
                ["Accepted risk", "Vendor dependency (mitigated: standard Postgres, replayable SQL, self-hostable)", "Full control, full operational burden"],
            ],
            [92, (CONTENT_W - 92) / 2, (CONTENT_W - 92) / 2],
        )
    )
    s.append(heading("3.3 EAS Standalone Bundling: APK Generation versus AAB Constraints", 2)
    )
    s.append(
        P(
            "Expo Application Services compiles the project in the cloud from the git "
            "repository, so the artefact is reproducible independently of the developer "
            "machine. Three profiles encode the release topology. The development profile "
            "produces a dev-client APK that still requires Metro and is never distributed. "
            "The preview profile (distribution: internal) produces a self-contained Android "
            "Package Kit in which the JavaScript bundle is baked in - this is the artefact "
            "used for the v1.0.5 standalone build under test. The production profile emits an "
            "Android App Bundle because Google Play accepts only AAB for normal releases; an "
            "AAB cannot be sideloaded, and Play will not accept an APK for a production track. "
            "Two further EAS behaviours matter academically: (a) configuration injection - "
            "eas.json pins an environment per profile and Metro statically inlines "
            "EXPO_PUBLIC_* values at bundle time, which is why a missing variable fails fast "
            "in env.ts rather than silently at runtime; and (b) versionCode is managed "
            "remotely (appVersionSource: remote) with autoIncrement on the production profile, "
            "removing a classic source of release errors."
        )
    )
    s.append(
        table(
            ["Profile", "Artefact", "Distribution", "Purpose & constraint"],
            [
                ["development", "APK (dev client)", "internal", "Requires Metro; debugging only; must not be handed to users"],
                ["preview", "APK", "internal (EAS link / adb)", "Standalone test build with bundled JS - v1.0.5; sideloadable, EAS-keystore signed"],
                ["production", "AAB (app-bundle)", "Google Play", "Play requires AAB; not sideloadable; autoIncrement versionCode"],
            ],
            [76, 92, 108, CONTENT_W - 276],
        )
    )
    s.append(PageBreak())
    return s


QA = [
    (
        "Q1. Authentication: how do the two clients establish and maintain a session, and "
        "where is the trust anchor?",
        "Both clients ultimately hold the same artefact - a Supabase JWT - but persist it "
        "differently by platform. The web client uses @supabase/ssr with an HTTP-only cookie; "
        "middleware (src/proxy.ts) refreshes and rotates it on every matched request, "
        "exchanges PKCE ?code= links for email confirmation/reset/OAuth, and redirects users "
        "by auth state; each Server Action still re-checks getUser() because middleware alone "
        "is not an authorisation boundary. The mobile client uses createClient with "
        "AsyncStorage, persistSession: true, detectSessionInUrl: false and flowType: 'pkce', "
        "and the auth screen exchanges the email-confirmation code on-device via the "
        "poster:// scheme. Google sign-in is deliberately platform-native: mobile obtains a "
        "fresh SHA-256 nonce, takes the Google idToken from react-native-nitro-google-signin "
        "and calls signInWithIdToken({provider:'google', token, nonce}); web uses the "
        "signInWithOAuth browser redirect. The trust anchor is not the client at all: it is "
        "the JWT signature verified by PostgREST and re-checked per row by RLS. The anon key "
        "is public by design and confers no privilege beyond what the policies grant the "
        "authenticated subject.",
    ),
    (
        "Q2. Security: the anon key ships inside the APK. What stops a determined attacker "
        "from reading every row or wiping the database?",
        "Four independent layers. (1) The anon key is a publishable identifier, not a "
        "credential; every request carries the caller's user JWT and RLS evaluates policies "
        "per row, per statement. (2) Migration 0006 enables RLS on all 27 tables with roughly "
        "70 policies; writes are constrained by WITH CHECK, and destructive tables simply have "
        "no DELETE policy (reports and moderation_actions are immutable evidence). (3) Grants "
        "to the anon role are revoked on all sensitive tables (messages, conversations, "
        "preferences, notifications, poster_locations, throttle counters), so even an "
        "unauthenticated caller cannot address them. (4) Field-protection triggers "
        "(trg_profiles_protect, trg_posters_protect, trg_comments_protect, "
        "trg_participants_protect) run as ordinary triggers - not SECURITY DEFINER - so they "
        "observe the true current_user and silently revert client attempts to forge role, "
        "is_verified or any of the eight counters. The service-role key never leaves the "
        "server; it is imported only by server-only modules for upload, push dispatch and "
        "moderation. Our stated model: the UI is a convenience layer, the database is the "
        "authority - a leaked anon key exposes only what the policy permits for that JWT.",
    ),
    (
        "Q3. Realtime: how do messages stay synchronised, and what guarantees do you make "
        "about delivery, ordering and duplicates?",
        "We do not claim exactly-once delivery; we claim convergence, which is the correct "
        "guarantee for this class of system. Writes are single-writer Postgres statements, so "
        "ordering inside a conversation is total (created_at with an id tiebreak) and "
        "durability is the database's, not the socket's. The Realtime service streams WAL "
        "events and re-evaluates each table's SELECT policies for that subscriber before "
        "emitting, so a client can never be shown a row it could not have fetched over "
        "PostgREST. On top of that: each mounted screen joins a uniquely suffixed channel "
        "(freshChannel) to avoid React Native's 'cannot add after subscribe' failure; "
        "chat:{id} subscribes with wait:true so postgres_changes is registered before the "
        "initial history render; typing uses a presence topic rather than the table stream to "
        "keep ephemeral state out of durable rows; messages are deduplicated by primary key on "
        "arrival (our own sends append from the action result, the socket may deliver the same "
        "row later); and on any resubscription we refetch whatever was missed, because a "
        "reconnect proves the socket was down. Optimistic UI updates are reconciled "
        "'server-wins' against the authoritative response.",
    ),
    (
        "Q4. State management: this project has no Redux or Zustand. Justify that decision.",
        "Because almost all application state is server state, and server state should be "
        "fetched, not stored twice. The repository contains exactly two React contexts - "
        "AuthProvider and ThemeProvider - both genuinely global and both low-frequency "
        "(session transitions, palette switch). Everything else is component-local: the feed "
        "holds a keyset cursor and a mutable array, the chat thread holds its message list, "
        "the composer holds its draft. Mutations are written as optimistic patches followed by "
        "server reconciliation, with Supabase Realtime acting as the invalidation channel - "
        "which is effectively a cache-invalidation architecture without pulling in a caching "
        "library. Adding a global store would have created a second source of truth that must "
        "be kept consistent with Postgres, and would have duplicated the very correctness "
        "guarantees RLS already provides. Cross-screen data that genuinely needs sharing "
        "(categories, auth session) is served by small hooks and contexts close to the "
        "consumer. The trade-off accepted is that we do not get time-travel debugging or "
        "normalised entity caches; for a client of this size, the reduced surface area and "
        "the absence of store/schema drift are worth more.",
    ),
    (
        "Q5. Database indexing: show how the feed query is served and how you would prove it.",
        "Every hot query is matched to a composite or partial index that covers its filter, "
        "its ordering and its pagination in one shape. The home wall issues "
        "status = 'active' ORDER BY created_at DESC keyset-paginated, served exactly by "
        "idx_posters_feed (status, created_at DESC). Category, city and creator tabs are the "
        "same pattern with the dimension prefixed: idx_posters_category (category_id, status, "
        "created_at DESC). Trending adds the ranking columns to the index - "
        "idx_posters_trending (status, created_at DESC, like_count DESC, comment_count DESC) - "
        "so ordering is an index scan rather than a sort. Discovery uses three specialised "
        "access paths: GIN over the tags array (idx_posters_tags), trigram GIN on title and "
        "description for fuzzy ILIKE (idx_posters_title_trgm, idx_posters_desc_trgm), and a "
        "GiST earthdistance index (idx_posters_geo) backing the nearby_posters bounding-box "
        "RPC. Unread counts use partial indexes (WHERE read_at IS NULL / unread_count > 0) so "
        "the badge query touches only live rows. Ephemeral rows are excluded the same way "
        "(idx_posters_expiry WHERE status = 'active'). Verification is by EXPLAIN (ANALYZE, "
        "BUFFERS) on representative data plus pg_stat_user_indexes to confirm each index is "
        "actually scanned; the seed dataset and row counts are reproducible from seed.sql.",
    ),
    (
        "Q6. Cross-platform consistency: what prevents the Android app and the web app from "
        "drifting into two different products?",
        "Consistency is engineered at three layers. First, data semantics: both clients hit "
        "one database, so business rules exist exactly once - in constraints, triggers, RLS "
        "policies and the 21 RPC functions; neither client can invent a rule the other lacks. "
        "Second, input and pure logic: Zod schemas and the feed/comment/message/report helpers "
        "live in a single source tree (poster/src/lib/validation and poster/src/lib) and are "
        "vendored into the mobile repository by scripts/sync-shared.mjs; mobile imports them "
        "as @/lib/validation/* and never re-declares a rule, so a length bound changed in the "
        "web repo is the same bound enforced in the app. The sync script deliberately never "
        "overwrites the mobile-only server shim, because EAS cloud builds archive a single "
        "repository and cannot reach ../poster. Third, types: database.types.ts is generated "
        "from the live schema and shared by both clients, and mobile enable typed routes, so "
        "a schema change surfaces as a compile error rather than a runtime surprise. Remaining "
        "drift is caught by parallel test suites (jest-expo on mobile, vitest on web) over the "
        "same validation cases.",
    ),
    (
        "Q7. Integrity: like_count and other counters are on the posts table. How are they "
        "kept correct under concurrent writes?",
        "Counters are derived state and are never accepted from a client. Every increment is "
        "performed by an AFTER INSERT/DELETE trigger on the join table - trg_likes_count, "
        "trg_saves_count, trg_comments_count, trg_comment_likes_count, trg_views_count - with "
        "greatest(..., 0) floors so a race cannot drive a counter negative. The join tables "
        "themselves carry composite primary keys ((poster_id, user_id)), which makes duplicate "
        "likes structurally impossible rather than merely discouraged. The converse is equally "
        "enforced: trg_posters_protect pins all eight counters (and creator_id, created_at, "
        "published_at) on BEFORE UPDATE, so an UPDATE issued by an attacker that tries to set "
        "like_count = 999999 is reverted inside the database. Because Postgres serialises the "
        "trigger's UPDATE on the single posts row, concurrent transactions serialise their "
        "increments rather than lost-updating. The analytics side is kept separate: raw events "
        "go append-only into poster_interactions, so a miscount can be audited against the "
        "fact table instead of being trusted blindly.",
    ),
    (
        "Q8. Abuse and rate limiting: where is throttling enforced, and why there?",
        "Throttling is enforced in the database for the same reason authorisation is: policy "
        "logic that lives in an app can be bypassed by any client that speaks PostgREST "
        "directly. A generic fixed-window bucket table, action_throttle "
        "(user_id, action, window_start) with a count, is consumed by check_rate_limit(action, "
        "max, window_seconds), which both increments and decides. It is invoked from two "
        "places: inside RLS WITH CHECK clauses (poster_applications INSERT allows 3 per 24 h "
        "directly in the policy) and inside BEFORE INSERT triggers (posters 20/24 h, comments "
        "30/600 s, reports 10/3600 s) where the row context is known. A separate AFTER INSERT "
        "trigger throttles message_send at 60 per 60 s and raises a rate_limited exception the "
        "client surfaces as a normal error. Reports additionally carry a computed weight "
        "(0.1-3.0) derived from reporter account age and prior report outcomes, so an "
        "instrumentalised reporter degrades rather than dominates; reports are never "
        "auto-actioned. Because the counters table has no client INSERT/UPDATE policy, users "
        "cannot reset their own buckets.",
    ),
    (
        "Q9. Location and privacy: how do you expose 'nearby' posts without leaking precise "
        "coordinates?",
        "Through physical separation plus a redaction function. True coordinates never live on "
        "the public row: a BEFORE INSERT/UPDATE trigger on posters copies exact_lat/exact_lng "
        "into poster_locations, which has no public SELECT policy (owner or staff only), and "
        "writes a redacted pair back onto posters. redact_coords() implements three modes "
        "selected by the location_privacy enum: 'exact' leaves the value, 'area' quantises to "
        "a 0.01-degree grid (roughly 1.1 km), and 'approximate' applies a deterministic "
        "md5-derived offset of 150-450 m so the same poster is stable across reloads while "
        "remaining non-reversible. Coordinate ranges are guarded by CHECK constraints, and "
        "profiles deliberately store only coarse place names - city, municipality, area - with "
        "no latitude or longitude column at all. Proximity is computed server-side by the "
        "nearby_posters RPC against the redacted values with a bounding box and a limit <= 100, "
        "and it excludes blocked creators. Client-side, permission handling is a typed "
        "three-state union (denied, blocked, unavailable) so that a denied permission never "
        "becomes a crash or a silent empty screen.",
    ),
    (
        "Q10. Scalability and limitations: what breaks first at 100,000 users, and what is "
        "your roadmap?",
        "Honest answer in three parts. (1) Read path: the feed is already keyset-paginated and "
        "index-covered, so it degrades gracefully; the first real cost is the count/filter "
        "work on hot categories, mitigated by the composite indexes and by keeping counters "
        "precomputed instead of counted at read time. (2) Realtime: each connected client is a "
        "WAL-derived subscription; at scale we would narrow topics (already filtered by "
        "conversation_id and user_id), move typing/presence entirely to broadcast channels, "
        "and shard the busiest rooms. (3) The genuine bottlenecks are Postgres connection "
        "count per Realtime subscriber, storage egress for images, and notification fan-out on "
        "viral posts - mitigations are Supabase's connection pooler, the existing "
        "compress-then-upload pipeline with an image proxy, and batching notify() per event "
        "type. Known limitations we document rather than hide: a single-region database, no "
        "offline write queue (reads are cached by the OS, writes fail loudly), counters "
        "eventually consistent only within a transaction (never across a broken trigger), and "
        "the Maps feature intentionally gated pending billing configuration (Section 5). The "
        "vertical roadmap is read replicas, partitioning poster_interactions by month, and a "
        "CDN in front of /api/image.",
    ),
]


def section_four():
    s = [heading("4. MASTER DEFENSE VIVA: TOP 10 EXPECTED QUESTIONS & ANSWERS", 1)]
    s.append(
        P(
            "The questions below are ordered by the difficulty with which panels typically "
            "raise them. Each answer is written to be spoken: claim first, mechanism second, "
            "trade-off third."
        )
    )
    for q, a in QA:
        s.append(KeepTogether([Paragraph(fmt(q), styles["q"]), Paragraph(fmt(a), styles["a"])]))
    s.append(PageBreak())
    return s


def section_five():
    s = [heading("5. ENGINEERING MITIGATION STATEMENT - THE MAP ISSUE", 1)]
    s.append(heading("5.1 Statement", 2))
    s.append(
        P(
            "The Android build of Poster presents a screen that reads \"Map is unavailable\" "
            "with the explanatory body \"Google Maps is not configured for this build yet. "
            "Nearby posters are still available from the home feed.\" This document records "
            "that the condition is a deliberate, configuration-driven capability gate "
            "implemented as an architectural pattern for high fault tolerance - not a runtime "
            "failure, not a regression, and not an unhandled exception."
        )
    )
    s.append(heading("5.2 Context: external dependency and payment-gateway constraint", 2))
    s.append(
        P(
            "The mobile client uses Google's native Maps SDK through expo-maps. Activation "
            "requires a Google Cloud Platform project with the Maps SDK for Android enabled, "
            "which in turn requires a billing account and an accepted payment instrument. "
            "Regional payment-gateway limitations have prevented provisioning that billing "
            "account for this project at the time of submission. The constraint is therefore "
            "external to the software: the application code is complete, but the third-party "
            "credential that authorises tile delivery cannot be minted. Engineering practice "
            "demands that such an external dependency degrade predictably rather than "
            "degrade silently or crash."
        )
    )
    s.append(heading("5.3 Design of the mitigation", 2))
    s.append(
        P(
            "The Maps capability is gated by a single build-time constant read from the Expo "
            "manifest: android.config.googleMaps.apiKey in app.json, currently an empty "
            "string. At module scope the screen derives mapsEnabled = apiKey.trim().length > 0 "
            "and enforces it twice: the data effect short-circuits before any location request "
            "is issued, and the renderer returns a designed placeholder state instead of "
            "mounting the native map view. Because the expression is evaluated against a "
            "static config value, the branch is decided at bundle time - there is no race, no "
            "network-dependent flicker and no path in which a half-initialised native view can "
            "be observed. This is the same pattern applied elsewhere in the product for "
            "missing credentials: Google sign-in reports \"Google sign-in is not configured on "
            "this build yet\" rather than failing mid-flow. Formally, the screen upholds a "
            "fail-closed-to-a-legible-state invariant: for every input, the user receives "
            "either a working map or an explicit, actionable notice plus a navigation control "
            "(\"Go back\") - never an exception dialog or a blank surface."
        )
    )
    s.append(heading("5.4 Fault-isolation analysis", 2))
    s.append(
        table(
            ["Concern", "Status under the mitigation"],
            [
                ["Process integrity", "No exception is thrown; the guard prevents the native GoogleMaps.View from ever mounting without credentials."],
                ["Location pipeline", "Isolated. The data effect returns before requestDeviceFix(), so no permission prompt, no GPS read and no Android accuracy dialog can be triggered by opening this screen."],
                ["Core product functionality", "Unaffected. The home feed's Nearby, Latest, Trending and For You tabs, search (search_posters RPC) and Explore continue to operate; the notice text directs the user to them."],
                ["Permission UX", "Location remains on-demand elsewhere with a typed three-state result (denied / blocked / unavailable), each with its own recovery path including a deep link to Android Settings."],
                ["Web parity", "The web client renders maps with Leaflet over OpenStreetMap raster tiles (no API key, no billing), so the feature is demonstrable on the platform where the dependency is satisfiable."],
                ["Cost control", "Fail-closed gating guarantees zero unauthorised Maps API spend, which is the correct posture while billing cannot be provisioned."],
                ["Reversibility", "Single configuration change: populate android.config.googleMaps.apiKey and rebuild. No code path, schema or API change is required."],
            ],
            [118, CONTENT_W - 118],
        )
    )
    s.append(heading("5.5 Evidence and remediation path", 2))
    s.append(
        P(
            "The behaviour is auditable in the repository: the guard and placeholder were "
            "introduced in commit 223dc03 (\"inline EXPO_PUBLIC_* env on EAS builds, stub map "
            "without API key, v1.0.5\") together with the bump to version 1.0.5, and are "
            "carried by the deployed EAS preview build. The remediation is documented in the "
            "project's forward plan: provision GCP billing, populate the key, rebuild the "
            "preview profile, and verify tile delivery; until then the Maps entry point remains "
            "in this intentionally-disabled state. Graded as an engineering outcome, the "
            "mitigation satisfies the four properties a review panel should expect of any "
            "externally-dependent feature: deterministic behaviour, explicit user "
            "communication, complete isolation of the failure domain, and a one-step path back "
            "to full capability."
        )
    )
    s.append(Spacer(1, 8))
    s.append(heading("APPENDIX A - VERBATIM DISCLAIMER / FOOTNOTE", 1))
    s.append(
        table(
            ["Appendix A - Disclaimer (reproduced verbatim as required)"],
            [[
                "**This is for informational purposes only. For medical advice or diagnosis, "
                "consult a professional. AI responses may include mistakes.**"
            ]],
            [CONTENT_W],
            zebra=False,
        )
    )
    s.append(Spacer(1, 6))
    s.append(
        Paragraph(
            "End of document. Generated from the project repository "
            "(supabase/migrations, src/, eas.json, app.json) by scripts/generate_defense_kit.py.",
            styles["foot"],
        )
    )
    return s


def build():
    story = []
    story += cover()
    story += contents()
    story += section_one()
    story += section_two()
    story += section_three()
    story += section_four()
    story += section_five()
    doc = KitDoc(str(OUTPUT))
    story.insert(0, Spacer(1, 0))
    doc.build(story)
    return OUTPUT


if __name__ == "__main__":
    path = build()
    print(f"PDF written: {path}")
