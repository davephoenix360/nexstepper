import {
  pgTable,
  text,
  timestamp,
  boolean,
  jsonb,
  index,
  uniqueIndex,
  integer,
  primaryKey
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import type { ResumeData } from '@/lib/resume-schema';

// --- Better Auth core tables (singular, per Better Auth convention) ---

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  /**
   * True once the user unsubscribes from lifecycle email (welcome +
   * activation nudges, `lib/email/lifecycle/`). Not a Better Auth
   * field: Better Auth never writes it, and the DB default fills it on
   * signup. Account email (password reset) ignores it.
   */
  lifecycleEmailsOptOut: boolean('lifecycle_emails_opt_out')
    .notNull()
    .default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});

/**
 * Idempotency log for Stripe webhook events.
 *
 * Stripe webhooks are at-least-once. The same `customer.subscription.updated`
 * can land multiple times in quick succession and double-update the local
 * row (or double-charge the retry counter, etc.). We dedupe by recording
 * every processed event ID here; the webhook route checks this table
 * before doing any work and writes a row after success.
 *
 * Rows are append-only; we never delete. A periodic cleanup job can
 * prune old rows (e.g. > 30 days) if the table grows. Indexed on
 * event_type for ad-hoc inspection ("how many invoice.* events
 * did we drop today?").
 */
export const stripeEventsProcessed = pgTable(
  'stripe_events_processed',
  {
    /** Stripe event.id (e.g. 'evt_1ABC...'). Primary key — deduplication anchor. */
    eventId: text('event_id').primaryKey(),
    /** Stripe event.type — recorded for debugging + future cleanup jobs. */
    eventType: text('event_type').notNull(),
    /** Server-side timestamp; useful for the periodic prune. */
    processedAt: timestamp('processed_at').notNull().defaultNow()
  },
  (table) => [
    index('stripe_events_processed_type_idx').on(table.eventType)
  ]
);

export type StripeEventProcessed = typeof stripeEventsProcessed.$inferSelect;
export type NewStripeEventProcessed = typeof stripeEventsProcessed.$inferInsert;

// --- Nextep domain tables ---

/**
 * Stripe-synced subscription mirror. One row per user (solo-only v1).
 * `plan` is the canonical plan identifier we use in code: 'free' | 'pro'.
 * `status` mirrors Stripe's subscription.status verbatim.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' })
      .unique(),
    stripeCustomerId: text('stripe_customer_id').unique(),
    stripeSubscriptionId: text('stripe_subscription_id').unique(),
    stripePriceId: text('stripe_price_id'),
    plan: text('plan').notNull().default('free'), // 'free' | 'pro'
    status: text('status').notNull().default('inactive'), // mirrors Stripe status
    currentPeriodEnd: timestamp('current_period_end'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [index('subscriptions_user_idx').on(table.userId)]
);

// --- Inferred types ---

export type User = typeof user.$inferSelect;
export type NewUser = typeof user.$inferInsert;
export type Session = typeof session.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;

/**
 * Plan constants — referenced by code paths that gate features
 * (e.g. chat rate limiting, Optimize tool availability).
 *
 * ## Why Pro has BOTH an unlimited turn count and a token cap
 *
 * `chatMessagesPerDay: Infinity` used to be the whole story. It is
 * not, because a turn is not a cost: every chat turn re-sends the
 * whole resume, so turn count and spend are only loosely related.
 * A user with a long resume on a 6-step agentic turn can spend ~20x
 * what a short one does.
 *
 * At the Pro price point (~$5/mo) and the chat model's list price
 * (~$0.10 in / $0.50 out per 1M, verified 2026-10-21), the projected
 * usage profiles are roughly:
 *
 * | profile | tokens/mo | AI cost/mo |
 * |---|---|---|
 * | moderate | ~3.0M | ~$0.45 |
 * | heavy | ~12.0M | ~$1.72 |
 *
 * Both fit inside $5. What does NOT fit is an *uncapped* user — one
 * runaway agent loop, one pasted 40-page resume, or one scripted
 * caller could exceed a full month of subscription revenue on their
 * own. The token cap is the floor under the margin; the turn limit
 * is the product decision.
 *
 * `chatTokensPerDay` is deliberately generous — roughly 12x a
 * moderate user's daily burn and slightly above a heavy user's — so
 * that normal use never touches it and it only ever engages for
 * genuine abuse or runaway cost.
 *
 * It is a SOFT cap: `addChatTokens` runs after the stream drains, so
 * the gate sees the previous turn's total. A user can overshoot by
 * roughly one turn. That is acceptable — the purpose is bounding
 * worst-case spend, not exact metering.
 */
export const PLANS = {
  free: {
    id: 'free' as const,
    name: 'Free',
    chatMessagesPerDay: 20,
    /**
     * Safety net, not a UX limit. Free's first 20 turns/day use the Pro
     * chain (~20.8K measured tokens/turn ≈ 416K), then the $0 chain
     * (~13K/turn). 600K leaves roughly a dozen fallback turns of
     * headroom while still bounding worst-case spend. It is a SOFT cap
     * (see the header comment): `addChatTokens` runs after the stream
     * drains, so a user can overshoot by about one turn.
     */
    chatTokensPerDay: 600_000,
    canOptimize: false,
    canCollab: false,
    /**
     * Pro packaging (Dec 2026, docs/plans/pro-packaging.md). Free can
     * AI-write cover letters for this many variants, so the feature is
     * tried before it is sold. Hand-writing and editing a letter stay
     * free on every variant; only AI generation counts.
     */
    aiCoverLetters: 1,
    /** Word (.docx) download. Plain text and print-to-PDF stay free. */
    wordExport: false,
    /** Interview prep (not built yet). The gate exists so it ships Pro. */
    interviewPrep: false
  },
  pro: {
    id: 'pro' as const,
    name: 'Pro',
    chatMessagesPerDay: Infinity,
    /**
     * Worst case at $0.10/$0.50 per 1M is ~$0.07/day ≈ $2.10/mo,
     * i.e. ~42% of a $5 subscription. See the header comment for
     * why this number and not a turn limit is what protects margin.
     */
    chatTokensPerDay: 500_000,
    canOptimize: true,
    canCollab: true,
    aiCoverLetters: Infinity,
    wordExport: true,
    interviewPrep: true
  }
} as const;

export type PlanId = keyof typeof PLANS;

// --- Resume domain tables (Phase 1) ---

/**
 * A resume — either a master (the user's "source of truth" resume) or a
 * variant (a tailored derivative, e.g. for a specific job posting).
 *
 * `currentRevisionId` points to the row in `resume_revisions` that should be
 * rendered. Variants point at their master via `parentResumeId`.
 *
 * The full resume content (sections + envelope) lives in `resume_revisions.data`
 * (JSONB). Queryable metadata — id, owner, family, status — stays as columns
 * so we never need to parse JSONB for list views.
 */
export const resumes = pgTable(
  'resumes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Display name (shown in lists and PDF headers). */
    name: text('name').notNull(),
    /** Free-form note ("for FAANG", "targeting staff eng roles", etc.). */
    note: text('note').notNull().default(''),
    /** Lifecycle status. 'completed' gates Phase 4 features (AI Optimize etc.). */
    status: text('status').notNull().default('draft'), // 'draft' | 'completed'
    /** Template ID to render with. Phase 1 ships just 'classic'. */
    template: text('template').notNull().default('classic'),
    /** True for the user's master resume; false for a tailored variant. */
    isMaster: boolean('is_master').notNull().default(false),
    /** For variants: points back at the master. Null for masters. */
    parentResumeId: text('parent_resume_id'),
    /** The revision that should be rendered / edited. */
    currentRevisionId: text('current_revision_id'),

    // ─── Public sharing (Phase 2.5; deterministic since Phase 2.5b) ─
    /**
     * The public-share token. Stored verbatim — there is no lookup
     * hash on top, because the token itself is a derivation rather
     * than a secret: `deriveShareToken(resumeId)` returns the same
     * value on every server.
     *
     * Why we can store a lookup-equality column safely:
     *   - The token is `HMAC-SHA256(SHARE_LINK_SECRET, resume_id)`,
     *     truncated to 16 bytes and base64url-encoded (~22 chars).
     *   - The HMAC key (`SHARE_LINK_SECRET`) lives in the environment,
     *     not the database — so a stolen DB dump does NOT yield usable
     *     URLs, the same property the prior hash-only design gave us.
     *   - Without rotating the secret you can never change a token,
     *     which is the point: enable is idempotent, the same resume
     *     always renders at the same URL, and the owner can re-read
     *     it forever by recomputing `derive(resume_id)`.
     *
     * Nullable: NULL = never been shared. The full unique partial
     * index is declared in the migration (`0011_*`) because drizzle's
     * `index().on()` builder doesn't expose a partial WHERE clause.
     * See `lib/share/deterministic-token.ts`.
     */
    shareToken: text('share_token'),
    /** Master switch for public access. False = link returns 404. */
    shareEnabled: boolean('share_enabled').notNull().default(false),
    /** Increments on every successful public render. */
    shareViewCount: integer('share_view_count').notNull().default(0),
    /** Last time someone hit the public route. */
    shareLastViewedAt: timestamp('share_last_viewed_at'),
    /** When sharing was first enabled — for the "shared X days ago" UI. */
    shareCreatedAt: timestamp('share_created_at'),

    // ─── Print settings (Oct 2026) ──────────────────────────────────────
    /**
     * Per-resume print formatting knobs — margin, line height, font
     * size, section spacing. JSONB so the shape can evolve without
     * further migrations. Validated on read via `coercePrintSettings`
     * (see `lib/print-settings.ts`); old / corrupt values fall back
     * to defaults rather than crashing the editor.
     *
     * Per-resume (not per-user): variants can print differently from
     * their master — useful when one role wants a 2-page variant and
     * another wants a single-page compact variant from the same
     * master content.
     */
    printSettings: jsonb('print_settings').$type<
      import('@/lib/print-settings').PrintSettings
    >(),

    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('resumes_user_idx').on(table.userId),
    index('resumes_parent_idx').on(table.parentResumeId),
    // Lookup-by-token: a single partial-unique btree index on
    // `share_token`. The index is UNIQUE and PARTIAL (`WHERE NOT NULL`),
    // matching migration 0011.
    //
    // This was previously declared as a plain `index(...).on(...)`, on the
    // belief that "drizzle's `index().on()` builder doesn't expose
    // `.where()`". It does. The consequence was a schema/DB drift: the
    // database had a UNIQUE partial index while the schema said plain,
    // so the next `db:generate` produced a migration that DROPPED the
    // unique partial index and replaced it with a plain one — silently
    // discarding the uniqueness guarantee on the public share token the
    // moment the migration ran. Declaring it the way it actually exists
    // makes the diff empty, so migrations leave it alone.
    uniqueIndex('resumes_share_token_idx')
      .on(table.shareToken)
      .where(sql`${table.shareToken} IS NOT NULL`)
  ]
);

/**
 * Append-only revision history. Every save inserts a new row; `resumes.currentRevisionId`
 * is bumped to point at the latest. This is the foundation for:
 *   - Undo / restore previous versions
 *   - Phase 5 real-time collab (Yjs operates on top of these snapshots)
 *   - Audit / "who changed what when"
 *
 * The `data` column is JSONB (typed as `ResumeData` so queries get the right
 * shape back). We validate with the Zod `resumeDataSchema` on every write —
 * never trust the JSONB blob to be well-formed at read time either; if it's
 * not, we treat the resume as corrupted and surface a recovery UI.
 */
export const resumeRevisions = pgTable(
  'resume_revisions',
  {
    id: text('id').primaryKey(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    /** Full `resumeDataSchema` shape. Validated on write. */
    data: jsonb('data').$type<ResumeData>().notNull(),
    /** Optional commit-message-style note ("rewrote work section for Stripe role"). */
    message: text('message'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('resume_revisions_resume_idx').on(table.resumeId, table.createdAt)
  ]
);

// --- Inferred row types ---
export type Resume = typeof resumes.$inferSelect;
export type NewResume = typeof resumes.$inferInsert;
export type ResumeRevision = typeof resumeRevisions.$inferSelect;
export type NewResumeRevision = typeof resumeRevisions.$inferInsert;

// --- Application domain tables (Phase 2.4a) ---

/**
 * Application — one JD the user is (or was) applying to.
 *
 * The raw JD lives in `jdText` (immutable, never edited by the AI — it's the
 * user's source of truth). The structured parsed shape lives in `jdParsed`
 * (jsonb, produced by the JD parser; can be re-parsed on demand).
 *
 * `sourceBoard` is the platform the JD came from ('linkedin', 'greenhouse',
 * 'lever', 'workday', 'ashby', 'manual', 'extension', etc.). The browser
 * extension populates this when it captures a JD from a job board. The
 * `sourceUrl` is the canonical job-posting URL (handy for "open the original
 * posting" + analytics later).
 *
 * `status` is a free-text enum — we don't strictly enforce it at the DB
 * level (cheaper to evolve the lifecycle in code than to ship a migration
 * every time we add a state). The Zod input schema validates it.
 */
export const applications = pgTable(
  'applications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Job title (e.g. "Senior Software Engineer"). Required. */
    jobTitle: text('job_title').notNull(),
    /** Company name. Nullable — some JDs don't surface a company. */
    company: text('company'),
    /** The raw JD the user pasted. Never edited; the source of truth. */
    jdText: text('jd_text').notNull(),
    /**
     * The structured Zod-validated parsed shape. Nullable: the parser runs
     * on-demand (during creation) and the row can be re-parsed later if the
     * schema evolves. We re-validate on read (see queries.ts).
     */
    jdParsed: jsonb('jd_parsed').$type<unknown>(),
    /** Where the JD came from (e.g. a LinkedIn job URL). Nullable. */
    sourceUrl: text('source_url'),
    /** Job-board identifier (e.g. 'linkedin', 'greenhouse', 'manual'). */
    sourceBoard: text('source_board'),
    /** Lifecycle. 'draft' (just created) → 'applied' → ... */
    status: text('status').notNull().default('draft'),
    /** When the user marked this application as submitted. Nullable. */
    appliedAt: timestamp('applied_at'),
    /** User notes — phone screen dates, recruiter name, follow-ups, etc. */
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('applications_user_created_idx').on(
      table.userId,
      table.createdAt
    ),
    index('applications_user_status_idx').on(table.userId, table.status)
  ]
);

/**
 * Resume variant (Application-tailored) — the join between an Application
 * and the resume row that was tailored for it, plus the match score.
 *
 * The tailored resume data itself lives in `resumes` + `resume_revisions`
 * (a variant is just a regular resume with `isMaster = false` and
 * `parentResumeId` set to the master). This table is the "this resume
 * was tailored for this Application" link + the score.
 *
 * `matchScore` is a 0-100 single number (the headline). `matchBreakdown`
 * is the structured Zod-validated breakdown (skills / experience / keyword
 * subscores) so the UI can show a detail panel.
 */
export const resumeVariants = pgTable(
  'resume_variants',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    /** The resume row that was tailored (isMaster = false, parentResumeId = master). */
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    /** Headline 0-100 match percentage. */
    matchScore: integer('match_score').notNull(),
    /** Structured breakdown: skills / experience / keyword subscores. */
    matchBreakdown: jsonb('match_breakdown').$type<unknown>(),
    /** AI-generated summary of what was changed + why. UI surfaces this. */
    tailoringNotes: text('tailoring_notes').notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('resume_variants_application_idx').on(
      table.applicationId,
      table.createdAt
    ),
    index('resume_variants_resume_idx').on(table.resumeId)
  ]
);

// --- Inferred row types ---
export type Application = typeof applications.$inferSelect;
export type NewApplication = typeof applications.$inferInsert;
export type ResumeVariant = typeof resumeVariants.$inferSelect;
export type NewResumeVariant = typeof resumeVariants.$inferInsert;

/**
 * `score_snapshots` — point-in-time capture of an ATS scoring
 * pass for a single resume variant.
 *
 * One row per `recomputeScoreAction` invocation. The page RSC
 * reads the LATEST snapshot for the resume and uses it to:
 *
 *   1. Hydrate the scorecard's `initialMatchBreakdown` so the
 *      inline-issue surface knows the right per-leaf paths
 *      without re-deriving them from a heuristic on every click.
 *   2. (Future) Track score trajectory across edits — "you
 *      went from 72 → 78 after rewriting the Stripe bullet".
 *
 * The table is intentionally narrow. It does NOT duplicate the
 * full `ScoreBreakdown` (which is deterministically
 * recomputable from `resumes.revisions.data + jobContext`); it
 * only persists what the score pass PRODUCED that the next page
 * load needs to surface WITHOUT recomputing — primarily the
 * MatchBreakdown, plus the headline score + tips so the
 * scorecard can short-circuit the recompute on cold loads.
 *
 * Drift: this table was added in `feat/inline-issue-surface`
 * (commit a7e9c91-era) when the MatchBreakdown writer was
 * promoted from a returned-only value to a persisted snapshot.
 * See `docs/drift/2026-09-21-inline-issue-surface-shipped.md`
 * §"MatchBreakdown writer is not wired" (action item closed).
 */
export const scoreSnapshots = pgTable(
  'score_snapshots',
  {
    id: text('id').primaryKey(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    /** Headline 0-100 match percentage at this snapshot. */
    matchScore: integer('match_score').notNull(),
    /**
     * Per-leaf MatchBreakdown JSONB the inline-issue surface
     * reads to anchor its popovers. Shape pinned at
     * `lib/db/queries.ts > MatchBreakdown`.
     */
    matchBreakdown: jsonb('match_breakdown').$type<unknown>(),
    /**
     * The full ATS score breakdown — every dimension, every criterion,
     * the eligibility notes, the measured requirement list.
     *
     * Stored so the page render shows the SAME score the recompute
     * produced. It used to recompute the score with the sync engine on
     * every render, which meant the enhanced (Jev) score flashed on
     * screen for a split second and was then replaced by the older
     * token-based one — the persisted headline and the rendered headline
     * disagreed, and the user saw the number change twice.
     *
     * Nullable: snapshots written before this column have none, and the
     * page falls back to computing the score itself.
     */
    breakdown: jsonb('breakdown').$type<unknown>(),
    /**
     * Dynamic improvement tips computed in the same pass as
     * `matchScore`. Server-rendered map (Partial<Record<key,
     * ReactNode>) used by `<DynamicTipInline />`. Stored as
     * `unknown` JSONB because the ReactNode shape serializes
     * cleanly but isn't a value type we want to model in SQL.
     */
    dynamicTips: jsonb('dynamic_tips').$type<unknown>(),
    /** Engine latency in milliseconds — for the "Computed in X ms" footer. */
    computedInMs: integer('computed_in_ms').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    // "Latest snapshot per resume" lookups — used by the page
    // RSC on every cold load. DESC match supports
    // `ORDER BY created_at DESC LIMIT 1` without a sort step.
    index('score_snapshots_resume_created_idx').on(
      table.resumeId,
      table.createdAt.desc()
    )
  ]
);

export type ScoreSnapshot = typeof scoreSnapshots.$inferSelect;
export type NewScoreSnapshot = typeof scoreSnapshots.$inferInsert;

/**
 * First-session analysis — the deep "review my resume against this job
 * description" pass, run ONCE per (resume, JD) pair.
 *
 * ## Why a table
 *
 * The analysis is expensive relative to the other derived artifacts (one
 * model call, ~11K input tokens, ~3K output — about $0.003). It must
 * NOT run on every chat turn, and it must not re-run when the user
 * edits their resume: the critique is about the resume-vs-JD GAP, which
 * changes only when the JD changes or the user asks for a fresh look.
 *
 * So it is keyed on `(resume_id, jd_hash)`:
 *
 *   - `jd_hash` is a digest of the job description text. Editing the
 *     JD changes the hash, which invalidates the cached analysis
 *     automatically — no explicit invalidation logic to get wrong.
 *   - The resume is deliberately NOT part of the key beyond `resume_id`.
 *     The critique stays valid across resume edits; the agent re-measures
 *     the ATS score separately, and that IS recomputed per turn.
 *
 * ## Why not a column on `resumes`
 *
 * The analysis is a conversation artifact, not resume content. Putting
 * it in `resume_revisions.data` would mean every content save carried it
 * along, and every resume revision would carry AI output the user never
 * wrote. This table keeps the user's document and the assistant's
 * commentary separate.
 *
 * Rows are append-only; a new analysis for the same (resume, jd_hash)
 * replaces the old one by virtue of `ORDER BY created_at DESC`.
 */
export const resumeAnalyses = pgTable(
  'resume_analyses',
  {
    id: text('id').primaryKey(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /**
     * Digest of the job description text. Change the JD and the hash
     * changes, which is what invalidates the cached analysis.
     */
    jdHash: text('jd_hash').notNull(),
    /**
     * The structured critique. Shape pinned by
     * `lib/chat/first-session-analysis.ts`.
     */
    analysis: jsonb('analysis').$type<unknown>(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    // "Latest analysis for this resume + JD" lookup — the only read
    // pattern. DESC created_at supports ORDER BY … LIMIT 1 without a
    // sort step.
    index('resume_analyses_resume_jd_created_idx').on(
      table.resumeId,
      table.jdHash,
      table.createdAt.desc()
    ),
    // One analysis per (resume, JD) at a time. `recordResumeAnalysis`
    // upserts on this pair, so the constraint is what makes the upsert
    // work — without it the second write for the same JD would insert
    // a duplicate row instead of replacing the stale critique.
    uniqueIndex('resume_analyses_resume_jd_uniq').on(
      table.resumeId,
      table.jdHash
    )
  ]
);

/**
 * Cover letter — one per tailored variant (Dec 2026, lifts the v1
 * "cover letter builder" non-goal; plan: docs/plans/cover-letters.md).
 *
 * ## Why a table, not a field in `resume_revisions.data`
 *
 * The letter is a separate document the user submits next to the
 * resume. Keeping it out of the revision JSONB means a resume save
 * never carries the letter along, the ATS scorer and the chat agent
 * never see it as resume content, and editing the letter never
 * creates a resume revision.
 *
 * ## Shape
 *
 * `content` is the structured letter (see the column comment); `body`
 * is its plain-text rendering. The letterhead starts from the variant's
 * `basics` but is the user's to edit once the letter exists.
 *
 * `jdHash` records which job description the last generation read
 * (same digest as `resume_analyses.jd_hash`). When the variant's JD
 * changes, the page can say "this letter was written for an earlier
 * version of the job description" without any invalidation logic.
 *
 * `generatedAt` is the last AI generation (null for a letter the user
 * typed from scratch). It also drives the short per-letter cooldown in
 * the generate action.
 *
 * One row per resume, enforced by the unique index, so the save and
 * generate paths both upsert.
 */
export const coverLetters = pgTable(
  'cover_letters',
  {
    id: text('id').primaryKey(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    body: text('body').notNull().default(''),
    /**
     * The structured letter (letterhead, date, recipient, subject,
     * greeting, body, closing, P.S.) — shape pinned by
     * `coverLetterContentSchema` in `lib/cover-letter/document.ts` and
     * re-validated on read. When present it is the source of truth and
     * `body` holds its plain-text rendering (for the data export). Null
     * for letters saved before the structured editor (migration 0015);
     * those are upgraded from `body` on first open.
     */
    content: jsonb('content').$type<unknown>(),
    jdHash: text('jd_hash'),
    generatedAt: timestamp('generated_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('cover_letters_resume_uniq').on(table.resumeId),
    index('cover_letters_user_idx').on(table.userId)
  ]
);

export type CoverLetter = typeof coverLetters.$inferSelect;
export type NewCoverLetter = typeof coverLetters.$inferInsert;

export type ResumeAnalysisRow = typeof resumeAnalyses.$inferSelect;
export type NewResumeAnalysisRow = typeof resumeAnalyses.$inferInsert;

// ─── Chat tables (Phase 4) ────────────────────────────────────────────────────

/**
 * One conversation thread per user per resume.
 *
 * `updated_at` is bumped on every new message so the sidebar can sort
 * "most recent first" without touching `chat_messages`.
 */
export const chatSessions = pgTable(
  'chat_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('New conversation'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('chat_sessions_user_idx').on(table.userId, table.updatedAt.desc())
  ]
);

/**
 * Append-only per-session message history. One row per turn.
 *
 * `tool_calls` + `tool_result` let us reconstruct a full multi-turn
 * conversation for re-streaming or audit. `tokens_in` / `tokens_out`
 * are written by the API route after the stream finishes.
 */
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => chatSessions.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'user' | 'assistant'
    content: text('content').notNull(),
    /**
     * AI SDK tool-call payload.  Shape:
     *   Array<{ id: string; name: string; args: Record<string, unknown> }>
     * Only populated on assistant rows that invoked at least one tool.
     */
    toolCalls: jsonb('tool_calls').$type<
      Array<{ id: string; name: string; args: Record<string, unknown> }>
    >(),
    /**
     * Serialized return value of the tool invocation.
     * Shape: `{ id: string; result: unknown }` per tool.
     */
    toolResult: jsonb('tool_result').$type<unknown>(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('chat_messages_session_idx').on(table.sessionId, table.createdAt.asc())
  ]
);

/**
 * Daily token-usage tracker for Free-tier rate limiting.
 *
 * PRIMARY KEY (userId, date) makes the upsert in `tryConsumeChatTurn`
 * and `addChatTokens` atomic:
 *   INSERT ... ON CONFLICT (user_id, date)
 *     DO UPDATE SET tokens_used = tokens_used + EXCLUDED.tokens_used,
 *                  turns_used  = turns_used  + 1
 * Without the PK, Postgres rejects `ON CONFLICT (user_id, date)`
 * with SQLSTATE 42P10 ("there is no unique or exclusion constraint
 * matching the ON CONFLICT specification") — so the composite PK
 * is load-bearing for the quota gate, not just an optimisation.
 * The quota check uses `turns_used` (not `tokens_used`) so a user
 * sending a single giant message still counts as one turn.
 */
export const chatUsage = pgTable(
  'chat_usage',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // ISO date string 'YYYY-MM-DD'
    tokensUsed: integer('tokens_used').notNull().default(0),
    turnsUsed: integer('turns_used').notNull().default(0)
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.date] })
  ]
);

// ─── GDPR Art. 17 erasure log ──────────────────────────────────────────────────
//
// Append-only audit trail proving an erasure request was honored. One row
// per `purgeUserAccount()` call. We hash the user_id at write time so:
//   - The row is non-reversible (you can't derive the original user_id
//     from `user_hash` without brute-forcing SHA-256).
//   - We can still demonstrate "yes, we erased a specific user at a
//     specific timestamp" without putting PII into the log.
//
// `processors_notified` records which third parties we called during the
// purge (stripe, posthog, etc.) — also as plain strings, no PII.

export const erasureLog = pgTable(
  'erasure_log',
  {
    id: text('id').primaryKey(),
    /** SHA-256 of user_id at the moment of erasure. Stable, non-reversible. */
    userHash: text('user_hash').notNull(),
    /** When the purge action ran (UTC). */
    erasedAt: timestamp('erased_at').notNull().defaultNow(),
    /** Which third-party processors were notified, e.g. `["stripe","posthog"]`. */
    processorsNotified: jsonb('processors_notified')
      .$type<string[]>()
      .notNull()
      .default([])
  },
  (table) => [index('erasure_log_erased_at_idx').on(table.erasedAt)]
);

// ─── User feedback (Oct 2026) ──────────────────────────────────────────────────
//
// Source-of-truth row for every piece of feedback a user submits, whether
// from the marketing-site footer, the dashboard user-menu, or the floating
// "Feedback" pill. The GitHub issue is the operator-facing surface; THIS
// table is the durable record.
//
// Why a local row at all when GitHub already stores the issue?
//   - Spam / abuse review without GitHub API rate-limit pressure.
//   - We can join feedback to user accounts (`user_id`) for the "what has
//     this user told us before?" view.
//   - The GitHub sync is best-effort and may fail (rate limit, missing
//     token, outage). Losing the GitHub issue is recoverable from this
//     row; losing this row is not.
//   - GDPR Art. 17 — `user_id` is `on delete set null` so a user can be
//     fully erased while the feedback row stays as anonymized history
//     (the message + category remain; the link back to a now-deleted
//     user is severed). The `user_id` column is the only piece of PII
//     that needs to be nulled on erasure.
//
// `github_issue_url` and `github_issue_number` are populated only after
// a successful sync. Both are nullable — feedback that never reached
// GitHub (token missing, GitHub down) is still in this table.

export const feedback = pgTable(
  'feedback',
  {
    id: text('id').primaryKey(),
    /**
     * The submitting user, if signed in. `on delete set null` so a GDPR
     * erasure removes the link to the user without losing the message.
     * Anonymous feedback (footer submission) leaves this null.
     */
    userId: text('user_id').references(() => user.id, {
      onDelete: 'set null'
    }),
    /** The user-typed message. Required, capped (see lib/feedback/schema.ts). */
    message: text('message').notNull(),
    /** Coarse category. Constrained at the application layer (Zod). */
    category: text('category').notNull(), // 'bug' | 'idea' | 'other'
    /**
     * Optional reply-to email. Stored only when the user provides it
     * (the form marks it clearly as optional). Never required.
     */
    email: text('email'),
    /** The page the user was on when they hit submit. For triage context. */
    pageUrl: text('page_url'),
    /** Best-effort browser fingerprint for cross-referencing logs. */
    userAgent: text('user_agent'),
    /** Originating IP, captured server-side. Used for rate limiting only. */
    ipAddress: text('ip_address'),
    /** Populated by the post-write GitHub sync. Null until sync runs. */
    githubIssueUrl: text('github_issue_url'),
    /** Populated by the post-write GitHub sync. Null until sync runs. */
    githubIssueNumber: integer('github_issue_number'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    // "Latest feedback" lookups for the (eventual) admin view.
    index('feedback_created_idx').on(table.createdAt.desc()),
    // "All feedback from a user" — used during GDPR data-export.
    index('feedback_user_idx').on(table.userId)
  ]
);

export type Feedback = typeof feedback.$inferSelect;
export type NewFeedback = typeof feedback.$inferInsert;

// ─── Inferred types ────────────────────────────────────────────────────────────

export type ChatSession = typeof chatSessions.$inferSelect;
export type NewChatSession = typeof chatSessions.$inferInsert;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type NewChatMessage = typeof chatMessages.$inferInsert;
export type ChatUsage = typeof chatUsage.$inferSelect;
export type NewChatUsage = typeof chatUsage.$inferInsert;
export type ErasureLog = typeof erasureLog.$inferSelect;
export type NewErasureLog = typeof erasureLog.$inferInsert;