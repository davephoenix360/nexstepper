import { headers } from 'next/headers';
import { and, desc, eq, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import { db } from './drizzle';
import {
  applications,
  chatMessages,
  chatSessions,
  chatUsage,
  coverLetters,
  feedback,
  resumes,
  resumeAnalyses,
  resumeRevisions,
  resumeVariants,
  scoreSnapshots,
  stripeEventsProcessed,
  subscriptions,
  user,
  type Application,
  type ChatMessage,
  type ChatSession,
  type ChatUsage,
  type CoverLetter,
  type Feedback,
  type NewChatMessage,
  type NewChatSession,
  type NewChatUsage,
  type NewFeedback,
  type Resume,
  type ResumeRevision,
  type ResumeVariant,
  type ScoreSnapshot,
  type Subscription,
  type User
} from './schema';
import { buildRevisionGuard, RevisionConflictError } from './revision-guard';
import { auth } from '@/lib/auth';
import {
  blankResumeData,
  jobPostingSchema,
  resumeDataSchema,
  type JobPosting,
  type ResumeData,
  type ResumeSections
} from '@/lib/resume-schema';
import { parsedJdSchema, type ParsedJd } from '@/lib/jd-parser';
import {
  FOLLOW_UP_STATUSES,
  resolveFollowUpPatch
} from '@/lib/applications/tracker';
import type { ApplicationStatus } from '@/lib/jd-parser';
import { coercePrintSettings } from '@/lib/print-settings';
import { deriveShareToken } from '@/lib/share';

/**
 * Get the current user from the Better Auth session, joined with the user row.
 * Returns null if not signed in.
 *
 * Used by server components / actions. For client-side reads, use `useSession`
 * from `lib/auth-client.ts` instead.
 */
export async function getUser(): Promise<User | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  const rows = await db
    .select()
    .from(user)
    .where(eq(user.id, session.user.id))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Get the current user's subscription. Returns a default free-tier row if no
 * subscription record exists yet (everyone is on Free until they upgrade).
 */
export async function getSubscription(): Promise<Subscription> {
  const u = await getUser();
  if (!u) {
    // Unauthenticated callers get the free plan as a safe default
    return makeFreeSubscription('anonymous');
  }

  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, u.id))
    .limit(1);

  if (rows[0]) return rows[0];

  // Auto-create a free-tier row so downstream code can always read one.
  // ON CONFLICT DO NOTHING keeps this safe under concurrent renders
  // (Next.js dev double-render, layout + page Promise.all, parallel page
  // navigation hits): whichever request loses the race re-selects the row
  // that won, instead of throwing a unique-constraint violation.
  const [created] = await db
    .insert(subscriptions)
    .values({ id: crypto.randomUUID(), userId: u.id, plan: 'free', status: 'inactive' })
    .onConflictDoNothing({ target: subscriptions.userId })
    .returning();

  if (created) return created;

  // A concurrent request inserted it first — fetch the row they wrote.
  const [existing] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, u.id))
    .limit(1);

  return existing ?? makeFreeSubscription(u.id);
}

function makeFreeSubscription(userId: string): Subscription {
  return {
    id: 'anonymous',
    userId,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    stripePriceId: null,
    plan: 'free',
    status: 'inactive',
    currentPeriodEnd: null,
    createdAt: new Date(),
    updatedAt: new Date()
  };
}

export async function getSubscriptionByStripeCustomerId(customerId: string) {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.stripeCustomerId, customerId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Get the subscription row for an explicit userId (no session required).
 *
 * Companion to `getSubscription()`, which reads the current session.
 * The `getSubscription()` helper is for UI code; this one is for
 * server actions / orchestrators that already have the userId in hand
 * (e.g. the GDPR purge flow, which needs to look up the user's Stripe
 * linkage before deleting the local user row).
 *
 * Returns `null` if the user has never had a subscription row — which
 * is fine; the caller treats it as "nothing to do on Stripe".
 */
export async function getSubscriptionByUserId(
  userId: string
): Promise<Subscription | null> {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertSubscription(
  userId: string,
  data: Partial<Omit<Subscription, 'id' | 'userId' | 'createdAt'>>
) {
  await db
    .insert(subscriptions)
    .values({ id: crypto.randomUUID(), userId, ...data })
    .onConflictDoUpdate({
      target: subscriptions.userId,
      set: { ...data, updatedAt: new Date() }
    });
}

// ─── Stripe webhook idempotency ───────────────────────────────────────────

/**
 * Returns true if this Stripe event ID has already been processed.
 * Used by the webhook route to short-circuit at-least-once duplicate
 * deliveries. The lookup is a single btree hit on the primary key.
 */
export async function wasStripeEventProcessed(eventId: string): Promise<boolean> {
  const row = await db
    .select({ id: stripeEventsProcessed.eventId })
    .from(stripeEventsProcessed)
    .where(eq(stripeEventsProcessed.eventId, eventId))
    .limit(1);
  return row.length > 0;
}

/**
 * Mark a Stripe event as processed. Safe to call concurrently —
 * `onConflictDoNothing` makes the second writer a no-op. We never
 * throw on the unique-constraint path; the row exists, which is
 * the only invariant we care about.
 */
export async function markStripeEventProcessed(
  eventId: string,
  eventType: string
): Promise<void> {
  await db
    .insert(stripeEventsProcessed)
    .values({ eventId, eventType })
    .onConflictDoNothing();
}

// ─── Resume queries ─────────────────────────────────────────────────────────

/** A master resume + its variants, for the list view. */
export type ResumeFamily = {
  master: Resume;
  variants: Resume[];
  /**
   * Per-variant ATS score (0-100) — the SAME number the variant's own
   * page shows on its scorecard.
   *
   * It is the breakdown the last Recompute persisted; only a variant
   * that has never been scored falls back to computing a fresh one.
   * `null` when the variant has no JD attached (a master never has
   * one, so the variant-level null is the common case for fresh
   * variants).
   *
   * Powers the badge on the variant row in `resume-list.tsx`.
   * Plan: docs/plans/ats-scoring.md §"User-visible behavior".
   */
  variantScores: Record<string, number | null>;
};

/**
 * List all of a user's resumes grouped as master → variants.
 *
 * Masters come first (sorted by most recently updated). Variants are nested
 * under their parent. Variants without a master (orphaned) are filtered out.
 *
 * Per plan §"User-visible behavior" #11: each variant's ATS score is
 * resolved server-side and returned alongside the row, so the variant
 * card can render the score badge without a per-row fetch. Variants
 * without a JD (the common case for fresh variants) return null in
 * the `variantScores` map.
 *
 * The score is the one the variant's own page shows: the breakdown
 * the last Recompute persisted, and only a never-scored variant
 * falls back to computing a fresh one. See
 * `lib/scoring/snapshot-breakdown.ts` for why the two surfaces must
 * use the same rule rather than two implementations that happen to
 * agree.
 *
 * Implementation:
 *   1. One `SELECT * FROM resumes WHERE user_id = ?` to get the
 *      rows (master + variant metadata).
 *   2. One `SELECT * FROM resume_revisions WHERE id IN (...)` to get
 *      every variant's current revision's data (batched — one query
 *      for all variants, not one-per-row).
 *   3. One `SELECT DISTINCT ON (resume_id)` over `score_snapshots` to
 *      get the latest snapshot per variant (batched, one row each).
 *   4. Resolve the score per variant with a JD attached, and return
 *      the assembled families + scores.
 */
export async function listResumes(userId: string): Promise<ResumeFamily[]> {
  // One round trip: pull all the user's resumes, then group in memory.
  const rows = await db
    .select()
    .from(resumes)
    .where(eq(resumes.userId, userId))
    .orderBy(desc(resumes.updatedAt));

  const masters = rows.filter((r) => r.isMaster);
  const variantsByParent = new Map<string, Resume[]>();
  for (const r of rows) {
    if (!r.isMaster && r.parentResumeId) {
      const arr = variantsByParent.get(r.parentResumeId) ?? [];
      arr.push(r);
      variantsByParent.set(r.parentResumeId, arr);
    }
  }

  // Assemble the families first; the score map starts empty.
  const families = masters.map((master) => {
    const variants = (variantsByParent.get(master.id) ?? []).sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
    );
    const variantScores: Record<string, number | null> = {};
    for (const v of variants) variantScores[v.id] = null;
    return { master, variants, variantScores };
  });

  // Batch-fetch every variant's current revision in one query.
  // `inArray` translates to `WHERE id IN (...)` which is a single
  // round trip. Without this we'd N+1 — one query per variant.
  const allVariants = families.flatMap((f) => f.variants);
  const revisionIds = allVariants
    .map((v) => v.currentRevisionId)
    .filter((id): id is string => id !== null && id !== undefined);

  if (revisionIds.length === 0) return families;

  const { inArray } = await import('drizzle-orm');
  const { resumeRevisions } = await import('./schema');
  const revisions = await db
    .select()
    .from(resumeRevisions)
    .where(inArray(resumeRevisions.id, revisionIds));

  const dataByRevision = new Map<string, ResumeData>();
  for (const rev of revisions) {
    dataByRevision.set(rev.id, rev.data);
  }

  // The score the badge shows MUST be the same score the scorecard
  // on the variant's own page shows. The page reads the breakdown the
  // last Recompute persisted and only computes a fresh one when there
  // is no snapshot yet — and this list used to compute a fresh score
  // for EVERY row, with the SYNC engine.
  //
  // So the two surfaces disagreed: the page showed the enhanced (Jev)
  // score, the badge showed the older token-based one, and a Recompute
  // moved the scorecard's number while the badge sat still. The badge
  // was showing a number the user had never seen.
  //
  // Same rule as the page, same helper — so they agree by
  // construction rather than by two implementations happening to
  // match.
  const snapshots = await getLatestScoreSnapshots(
    allVariants.map((v) => v.id)
  );

  // Lazy-import the scoring engine so the queries module doesn't
  // pull it into every consumer (some test setups mock queries).
  const { scoreResumeFromEnvelope } = await import('@/lib/scoring');
  const { resolveRenderedBreakdown } = await import(
    '@/lib/scoring/snapshot-breakdown'
  );

  for (const variant of allVariants) {
    const data =
      variant.currentRevisionId !== null
        ? dataByRevision.get(variant.currentRevisionId)
        : undefined;
    if (!data || !data.jobContext) continue;
    try {
      const family = families.find((f) =>
        f.variants.some((v) => v.id === variant.id)
      );
      if (family) {
        const breakdown = resolveRenderedBreakdown({
          persisted: snapshots.get(variant.id)?.breakdown ?? null,
          compute: () =>
            scoreResumeFromEnvelope(data, data.jobContext!, new Date())
        });
        family.variantScores[variant.id] = breakdown.overallScore;
      }
    } catch {
      // Never let a scoring failure break the list render — the
      // variant card simply shows no badge.
    }
  }

  return families;
}

/**
 * Fetch a single resume + its current revision's data. Returns null if the
 * resume doesn't exist OR doesn't belong to the given user (don't leak
 * existence to non-owners).
 *
 * The returned `data` is the parsed `ResumeData` (JSONB validated by Zod).
 * If the JSONB blob is somehow corrupted (failed migration, manual edit),
 * we return null and surface a recovery UI on the edit page.
 */
export async function getResume(
  resumeId: string,
  userId: string
): Promise<{ resume: Resume; data: ResumeData } | null> {
  const [row] = await db
    .select()
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);

  if (!row) return null;

  const data = await getCurrentRevisionData(row);
  if (!data) return null;

  return { resume: row, data };
}

/**
 * Fetch just the current revision data for a resume (assumes ownership already
 * checked). Used internally by `getResume` and exposed for the edit page
 * after we've authorized.
 */
export async function getCurrentRevisionData(
  resume: Pick<Resume, 'currentRevisionId'>
): Promise<ResumeData | null> {
  if (!resume.currentRevisionId) return null;

  const [rev] = await db
    .select()
    .from(resumeRevisions)
    .where(eq(resumeRevisions.id, resume.currentRevisionId))
    .limit(1);

  if (!rev) return null;

  // Belt-and-suspenders: even though we type the column as ResumeData, the
  // JSONB could be stale from a prior schema version. Re-validate on read.
  const parsed = resumeDataSchema.safeParse(rev.data);
  if (!parsed.success) {
    console.error(
      `[resumes] revision ${rev.id} failed validation:`,
      parsed.error.flatten()
    );
    return null;
  }
  return parsed.data;
}

/**
 * Create a master resume + its first revision in a single transaction.
 *
 * Always creates a `draft` master. Variants are created separately via
 * `createVariant` so we never accidentally produce an orphan variant.
 *
 * Pass `sections` to seed the first revision with imported / AI-parsed
 * content (used by the resume import flow). Without `sections` the
 * first revision is a `blankResumeData()` envelope — the create-from-
 * scratch path.
 */
export async function createMasterResume(
  userId: string,
  name: string,
  sections?: ResumeSections
): Promise<Resume> {
  const data = blankResumeData();
  // Honor the requested name; otherwise keep the blank default.
  if (name.trim()) data.name = name.trim();
  // Seed the first revision with caller-provided sections when given.
  if (sections) data.sections = sections;

  return db.transaction(async (tx) => {
    const resumeId = crypto.randomUUID();
    const revisionId = crypto.randomUUID();

    // Insert the parent row BEFORE the child. Postgres checks FKs
    // immediately by default (NOT DEFERRABLE), so the resume_revisions
    // insert trips the resume_id FK if we try it the other way around.
    const [created] = await tx
      .insert(resumes)
      .values({
        id: resumeId,
        userId,
        name: data.name,
        isMaster: true,
        parentResumeId: null,
        currentRevisionId: revisionId,
        status: 'draft',
        template: data.template
      })
      .returning();

    if (!created) throw new Error('Failed to create master resume');

    await tx.insert(resumeRevisions).values({
      id: revisionId,
      resumeId,
      data
    });

    return created;
  });
}

/**
 * Create a variant of a master resume. The variant starts as a deep copy of
 * the master's current data so the user can tweak without losing the source.
 *
 * Phase 3 will pass an optional `jobContext` when tailoring to a JD.
 */
export async function createVariant(
  userId: string,
  parentResumeId: string,
  options?: { jobContext?: ResumeData['jobContext'] }
): Promise<Resume | null> {
  const master = await getResume(parentResumeId, userId);
  if (!master) return null;

  return db.transaction(async (tx) => {
    const variantId = crypto.randomUUID();
    const revisionId = crypto.randomUUID();

    const variantData: ResumeData = {
      ...structuredClone(master.data),
      // Default the variant's name to "<Master name> — Variant" so it's
      // obvious in the list. The user can rename after creation.
      name: `${master.data.name} — Variant`,
      ...(options?.jobContext !== undefined
        ? { jobContext: options.jobContext }
        : {})
    };

    // Parent first, child second — same FK ordering as createMasterResume.
    const [created] = await tx
      .insert(resumes)
      .values({
        id: variantId,
        userId,
        name: variantData.name,
        isMaster: false,
        parentResumeId: master.resume.id,
        currentRevisionId: revisionId,
        status: 'draft',
        template: variantData.template,
        note: variantData.note
      })
      .returning();

    if (!created) return null;

    await tx.insert(resumeRevisions).values({
      id: revisionId,
      resumeId: variantId,
      data: variantData
    });

    return created;
  });
}

/**
 * Save a new revision for a resume. Validates the data with the Zod schema
 * (server-side, never trust the client) and bumps `currentRevisionId`.
 *
 * Returns the new revision on success. Throws on validation failure so the
 * calling Server Action can surface a structured error.
 */
export async function saveResumeRevision(
  resumeId: string,
  userId: string,
  rawData: unknown,
  options?: { message?: string; expectedRevisionId?: string | null }
): Promise<ResumeRevision> {
  // Validate BEFORE touching the DB — fail fast on bad input.
  const parsed = resumeDataSchema.parse(rawData);

  // Ownership check (also covers the resume-existing case).
  const [row] = await db
    .select({ id: resumes.id, currentRevisionId: resumes.currentRevisionId })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);

  if (!row) {
    throw new Error(`Resume ${resumeId} not found or not owned by user`);
  }

  if (
    options?.expectedRevisionId !== undefined &&
    row.currentRevisionId !== options.expectedRevisionId
  ) {
    throw new RevisionConflictError();
  }

  return db.transaction(async (tx) => {
    // Re-check under a row write lock. The first read is outside the
    // transaction, so a candidate's own save can land between it and the
    // insert below — without this guard the AI would overwrite that edit.
    if (options?.expectedRevisionId !== undefined) {
      const [guard] = await tx
        .update(resumes)
        .set({ updatedAt: new Date() })
        .where(
          buildRevisionGuard({
            resumeId,
            userId,
            expectedRevisionId: options.expectedRevisionId
          })
        )
        .returning({ id: resumes.id });
      if (!guard) throw new RevisionConflictError();
    }

    const revisionId = crypto.randomUUID();

    const [rev] = await tx
      .insert(resumeRevisions)
      .values({
        id: revisionId,
        resumeId,
        data: parsed,
        message: options?.message ?? null
      })
      .returning();

    if (!rev) throw new Error('Failed to insert revision');

    await tx
      .update(resumes)
      .set({
        currentRevisionId: revisionId,
        name: parsed.name,
        note: parsed.note,
        status: parsed.status,
        template: parsed.template,
        updatedAt: new Date()
      })
      .where(eq(resumes.id, resumeId));

    return rev;
  });
}

/**
 * Autosave: update the CURRENT revision's data in place.
 *
 * ## Why this does not go through `saveResumeRevision`
 *
 * `saveResumeRevision` inserts a new `resume_revisions` row on every call.
 * That is right for an explicit Save — the revision list is the user's
 * history — and catastrophically wrong for autosave, which fires every
 * few seconds of typing. One editing session would bury the real history
 * under hundreds of near-identical rows.
 *
 * So the two have deliberately different contracts:
 *
 *   - autosave → mutate the working copy (`data` on the current revision)
 *     and bump `updatedAt`. No new row, no history entry.
 *   - explicit → append a revision, the user's undo/audit trail.
 *
 * User-visible consequence: closing the tab mid-edit loses nothing, but
 * the revision list shows checkpoints the user actually saved rather
 * than every debounce tick.
 *
 * ## Why it does NOT touch `resumes.name` / `note` / `status` / `template`
 *
 * Those derived columns are owned by explicit operations — the inline
 * rename control and `saveResumeRevision`. If autosave also wrote them
 * from form state, the form becomes a second writer for the same column
 * and a stale value could clobber a rename that had just succeeded (the
 * exact bug fixed in `renameResume` above). Keeping autosave to `data`
 * alone leaves one writer per column.
 *
 * Returns false when the resume isn't owned or has no current revision
 * (legacy rows) — there is nothing to autosave into in that case.
 */
export async function autosaveResumeData(
  resumeId: string,
  userId: string,
  rawData: unknown
): Promise<boolean> {
  const parsed = resumeDataSchema.parse(rawData);

  const [row] = await db
    .select({
      id: resumes.id,
      currentRevisionId: resumes.currentRevisionId
    })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);

  if (!row?.currentRevisionId) return false;

  // Hoisted out of the transaction callback: TS does not narrow a
  // possibly-null property across a closure boundary, even though the
  // guard above already returned.
  const revisionId = row.currentRevisionId;

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(resumeRevisions)
      .set({ data: parsed })
      .where(eq(resumeRevisions.id, revisionId))
      .returning({ id: resumeRevisions.id });

    if (!updated.length) return false;

    await tx
      .update(resumes)
      .set({ updatedAt: new Date() })
      .where(eq(resumes.id, resumeId));

    return true;
  });
}

/**
 * Restore a resume to a previous revision. Reads the target revision, inserts
 * a NEW revision with its data (preserving append-only history), and bumps
 * `currentRevisionId`.
 */
export async function restoreRevision(
  resumeId: string,
  userId: string,
  targetRevisionId: string,
  message = 'Restored from previous revision'
): Promise<ResumeRevision | null> {
  const [target] = await db
    .select()
    .from(resumeRevisions)
    .where(
      and(
        eq(resumeRevisions.id, targetRevisionId),
        eq(resumeRevisions.resumeId, resumeId)
      )
    )
    .limit(1);

  if (!target) return null;

  // Re-validate the target's data before restoring — if it's corrupted, bail.
  const parsed = resumeDataSchema.safeParse(target.data);
  if (!parsed.success) return null;

  return saveResumeRevision(resumeId, userId, parsed.data, { message });
}

/**
 * List past revisions for a resume (most recent first). Excludes the JSONB
 * blob for the list view — only metadata. Caller can fetch the full data
 * per row if needed (e.g., for a "preview this revision" hover).
 */
export async function listRevisions(
  resumeId: string,
  userId: string
): Promise<
  Array<Pick<ResumeRevision, 'id' | 'message' | 'createdAt'>>
> {
  // Ownership check via the resumes table.
  const [owns] = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);
  if (!owns) return [];

  return db
    .select({
      id: resumeRevisions.id,
      message: resumeRevisions.message,
      createdAt: resumeRevisions.createdAt
    })
    .from(resumeRevisions)
    .where(eq(resumeRevisions.resumeId, resumeId))
    .orderBy(desc(resumeRevisions.createdAt));
}

/**
 * Hard-delete a resume + cascade its revisions. Variants are also deleted
 * (the parent-resumeId FK is plain — no ON DELETE behavior — so we cascade
 * manually for clarity).
 *
 * Returns true on success, false if the resume didn't exist or wasn't owned.
 */
export async function deleteResume(
  resumeId: string,
  userId: string
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
      .limit(1);
    if (!row) return false;

    // Variants first (they reference this resume via parentResumeId, no CASCADE).
    await tx
      .delete(resumes)
      .where(and(eq(resumes.parentResumeId, resumeId), eq(resumes.userId, userId)));

    // Then the resume itself — this CASCADEs to resume_revisions.
    await tx.delete(resumes).where(eq(resumes.id, resumeId));

    return true;
  });
}

/**
 * Count a master's variants — used by the editor page to surface
 * "Delete master and N variants" copy in the destructive-action
 * dialog without the user having to scroll through the variant list.
 *
 * Returns 0 when the master has no variants OR when the master
 * doesn't belong to the user (we filter by userId as the implicit
 * ownership check; non-owned masters return 0 to avoid leaking
 * existence).
 */
export async function countVariantsByMasterId(
  masterResumeId: string,
  userId: string
): Promise<number> {
  const [row] = await db
    .select({
      count: sql<number>`cast(count(*) as integer)`
    })
    .from(resumes)
    .where(
      and(
        eq(resumes.parentResumeId, masterResumeId),
        eq(resumes.userId, userId),
        eq(resumes.isMaster, false)
      )
    );
  return row?.count ?? 0;
}

/**
 * Rename a resume (master or variant).
 *
 * ## Why this writes TWO places, not one
 *
 * A resume carries two copies of its name:
 *
 *   - `resumes.name` — the column (what list views read)
 *   - `resume_revisions.data->>'name'` — the value inside the current
 *     revision's JSONB (what the editor form initializes from)
 *
 * They were previously left to drift, and that is exactly how "I
 * renamed the variant and it kept coming back" happened:
 *
 *   1. `renameResume` updated only the column.
 *   2. The editor's react-hook-form still held the OLD `data.name`,
 *      because `InlineRename` is a standalone control that never
 *      touches form state.
 *   3. The next content save called `saveResumeRevision`, which writes
 *      `name: parsed.name` back onto the row (the update right after
 *      the revision insert).
 *   4. The column reverted to "<Master> — Variant". Forever.
 *
 * So we update the current revision's `data.name` in the same
 * transaction. Column and revision agree, and a later
 * `saveResumeRevision` round-trips the new name instead of clobbering it.
 *
 * Older revisions are deliberately left alone — the revision log is
 * append-only history, and rewriting it would make history lie about
 * what the resume was called at the time.
 *
 * Returns true on success. Returns false when the resume doesn't exist
 * OR doesn't belong to the user (the `and(eq(id), eq(userId))` is the
 * ownership check — same pattern as the other write helpers).
 */
export async function renameResume(
  resumeId: string,
  userId: string,
  name: string
): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed) return false;

  return db.transaction(async (tx) => {
    const result = await tx
      .update(resumes)
      .set({ name: trimmed, updatedAt: new Date() })
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
      .returning({
        id: resumes.id,
        currentRevisionId: resumes.currentRevisionId
      });

    const row = result[0];
    if (!row) return false;

    // Keep the revision the editor reads in sync. Without this the
    // rename survives exactly until the next content save undoes it.
    if (row.currentRevisionId) {
      await tx
        .update(resumeRevisions)
        .set({
          data: sql`jsonb_set(data, '{name}', to_jsonb(${trimmed}::text))`
        })
        .where(eq(resumeRevisions.id, row.currentRevisionId));
    }

    return true;
  });
}

/**
 * Update the per-resume print settings (margin / line height / font
 * size / section spacing).
 *
 * The server action `updatePrintSettingsAction` (see `app/.../actions.ts`)
 * validates input shape with the Zod `printSettingsSchema` BEFORE
 * reaching this query — so we trust `settings` to be well-formed here
 * (no second Zod pass needed). We DO validate it with `coercePrintSettings`
 * defensively in case a future caller forgets the schema check.
 *
 * Returns the persisted `PrintSettings` on success, `null` when the
 * resume doesn't exist / isn't owned. We don't throw on the missing
 * case — the action turns `null` into a user-facing error.
 */
export async function updatePrintSettings(
  resumeId: string,
  userId: string,
  settings: import('@/lib/print-settings').PrintSettings
): Promise<import('@/lib/print-settings').PrintSettings | null> {
  const safe = coercePrintSettings(settings);

  const result = await db
    .update(resumes)
    .set({ printSettings: safe, updatedAt: new Date() })
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .returning({ id: resumes.id });

  return result.length > 0 ? safe : null;
}

// ─── Feedback (Oct 2026) ───────────────────────────────────────────────────────
//
// One row per `submitFeedbackAction` call. The action layer
// (`app/actions/feedback.ts`) handles Zod validation, rate limiting,
// and the best-effort GitHub sync; this query is just the persistence
// boundary so the action file doesn't have to import the schema.

/**
 * Insert a feedback row. `userId` is nullable so anonymous footer
 * submissions land in the same table as authed dashboard ones.
 *
 * The caller is responsible for:
 *   - Validating the message/category/email shape (use
 *     `lib/feedback/schema.ts > feedbackInputSchema`).
 *   - Rate-limiting by IP (use `lib/feedback/rate-limit.ts`).
 *   - Optional post-write GitHub sync (use
 *     `lib/feedback/github.ts > createFeedbackIssue`).
 *
 * Returns the persisted row so the action can return the new id to
 * the client (used in the PostHog event and in any future "thanks,
 * we got it" confirmation that links to the issue).
 */
export async function insertFeedback(
  input: NewFeedback
): Promise<Feedback> {
  const [row] = await db.insert(feedback).values(input).returning();
  if (!row) {
    // Drizzle's `.returning()` on an INSERT returns the new row(s)
    // unconditionally. The only way `row` is undefined is if the
    // returning clause yielded zero rows — i.e. the insert silently
    // no-op'd, which `db.insert(...).values(...)` does not do, but
    // the type system doesn't know that. Surface as a real error so
    // the action returns a clear failure to the client.
    throw new Error('insertFeedback: insert returned no rows');
  }
  return row;
}

/**
 * Backfill the GitHub sync result onto a feedback row. Called from
 * the action after `createFeedbackIssue` returns; passing `null` for
 * both fields is a no-op (the action simply skips the call when
 * the issue creation returns `null`).
 */
export async function markFeedbackSyncedToGitHub(
  feedbackId: string,
  issue: { url: string; number: number }
): Promise<void> {
  await db
    .update(feedback)
    .set({
      githubIssueUrl: issue.url,
      githubIssueNumber: issue.number
    })
    .where(eq(feedback.id, feedbackId));
}

/**
 * Update only the title on a variant's attached job context — a
 * lighter-weight alternative to `setVariantJobContextAction` (which
 * re-runs the Markdown formatter + intent extractor). The user can
 * rename the role inline; we don't want to trigger a full re-extraction.
 *
 * Returns the updated `JobPosting` on success, `null` when the
 * resume doesn't exist / isn't owned / isn't a variant. We also
 * bail when there's no `jobContext` to update (the user can attach
 * a JD first, then rename).
 */
export async function updateVariantJobContextTitle(
  resumeId: string,
  userId: string,
  title: string
): Promise<JobPosting | null> {
  const trimmed = title.trim();

  const existing = await getResume(resumeId, userId);
  if (!existing) return null;
  if (existing.resume.isMaster) return null;
  if (!existing.data.jobContext) return null;

  const nextJobContext: JobPosting = {
    ...existing.data.jobContext,
    title: trimmed
  };

  // Validate the merged shape before persisting — defense-in-depth.
  const parsed = jobPostingSchema.safeParse(nextJobContext);
  if (!parsed.success) return null;

  const nextData: ResumeData = resumeDataSchema.parse({
    ...existing.data,
    jobContext: parsed.data
  });

  const saved = await saveResumeRevision(
    resumeId,
    userId,
    nextData,
    { message: 'Renamed the job title' }
  );
  return saved ? parsed.data : null;
}

// ─── Share-link queries (Phase 2.5; deterministic since 2.5b) ───────────────

/**
 * A shareable-link summary — the bits the owner UI needs to show
 * "Sharing is on, X views" / "Stop sharing".
 *
 * Deliberately omits the deterministic token (`token`): that value
 * never leaves the server except through the owner-only actions
 * that derive it for display. Dashboard pages consume the same
 * shape but project out the four UI fields they actually render.
 *
 * Post-Phase-2.5b there is no separate hash or encrypted envelope
 * to track — the deterministic token is itself the lookup key.
 */
export type ShareStatus = {
  enabled: boolean;
  viewCount: number;
  lastViewedAt: Date | null;
  createdAt: Date | null;
  /**
   * The deterministic token currently stored on the row, verbatim.
   * May be `null` for a row that has never been enabled (and
   * therefore never had a token computed). Re-enable idempotently
   * rewrites the same value, so a row that toggles off and back on
   * keeps its `share_token` populated even though sharing is off
   * between toggles.
   */
  token: string | null;
};
export async function getShareStatus(
  resumeId: string,
  userId: string
): Promise<ShareStatus | null> {
  const [row] = await db
    .select({
      shareEnabled: resumes.shareEnabled,
      shareViewCount: resumes.shareViewCount,
      shareLastViewedAt: resumes.shareLastViewedAt,
      shareCreatedAt: resumes.shareCreatedAt,
      shareToken: resumes.shareToken
    })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);

  if (!row) return null;

  return {
    enabled: row.shareEnabled,
    viewCount: row.shareViewCount,
    lastViewedAt: row.shareLastViewedAt,
    createdAt: row.shareCreatedAt,
    token: row.shareToken
  };
}

/**
 * Enable sharing on a resume. The deterministic token is derived
 * here from `(resumeId, SHARE_LINK_SECRET)` — the caller does NOT
 * generate or pass one. Re-enables are idempotent: re-running this
 * for a row that already has sharing on writes the same token
 * (the derivation is a pure function) and preserves
 * `shareCreatedAt`.
 *
 * Idempotency is intentional: the whole point of the deterministic
 * design is that a single resume always has the same URL. Flipping
 * the toggle off and on does not generate a new URL.
 *
 * Returns the new (or existing) token on success so the action can
 * hand the owner the URL immediately without a second round-trip.
 * Returns `null` if the resume doesn't exist or isn't owned by
 * this user.
 */
export async function enableShare(
  resumeId: string,
  userId: string
): Promise<{ token: string; createdAt: Date } | null> {
  const token = deriveShareToken(resumeId);

  // Idempotency: if sharing is already on with the same token,
  // this UPDATE is a no-op for the state we care about. We still
  // bump `updatedAt` to reflect the owner's "re-enable" click
  // without affecting shareCreatedAt (it's preserved below).
  // `shareLastViewedAt` is intentionally NOT reset here — owner
  // metric, not view metric; clearing it on every toggle would
  // erase context the dialog renders.
  const result = await db
    .update(resumes)
    .set({
      shareToken: token,
      shareEnabled: true
    })
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .returning({
      shareCreatedAt: resumes.shareCreatedAt
    });

  if (result.length === 0) return null;
  // Lazy stamp of shareCreatedAt on the first-ever enable.
  // Pre-existing rows carried a non-null value over from the prior
  // design, so this is a no-op for them.
  const createdAt = result[0].shareCreatedAt ?? new Date();
  if (result[0].shareCreatedAt === null) {
    await db
      .update(resumes)
      .set({ shareCreatedAt: createdAt, updatedAt: new Date() })
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)));
  }
  return { token, createdAt };
}

/**
 * Disable sharing on a resume. Anyone with the existing URL gets
 * 404 from now on. We KEEP `share_token` because the deterministic
 * token is safe (it's an HMAC, not a secret) and re-enable gives
 * the same URL back without burning a DB column write.
 *
 * Returns true on success, false if not found / not owned.
 */
export async function disableShare(
  resumeId: string,
  userId: string
): Promise<boolean> {
  const result = await db
    .update(resumes)
    .set({
      shareEnabled: false,
      updatedAt: new Date()
    })
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .returning({ id: resumes.id });

  return result.length > 0;
}

/**
 * Look up a resume by its deterministic share token. No auth — the
 * URL is the capability. Returns null if:
 *   - The token doesn't match any row
 *   - Sharing is disabled (shareEnabled = false)
 *   - The row has no token (never been shared, or migrated column
 *     waiting for first re-enable)
 *
 * Does NOT validate the JSONB revision data here — the route handler
 * does that as a defense-in-depth check before rendering.
 *
 * Note: this used to be `getResumeByShareToken(tokenHash)` where
 * `tokenHash` was a SHA-256 hex digest of the random token. After
 * Phase 2.5b the token stored on the row IS the URL-facing value
 * (deterministic HMAC), so the lookup is direct equality on
 * `share_token`. Renaming would be churn for downstream callers;
 * the parameter name in route handlers still reads "token" and
 * that's what we pass in.
 */
export async function getResumeByShareToken(token: string): Promise<{
  resume: Resume;
  data: ResumeData;
} | null> {
  const [row] = await db
    .select()
    .from(resumes)
    .where(
      and(
        eq(resumes.shareToken, token),
        eq(resumes.shareEnabled, true)
      )
    )
    .limit(1);

  if (!row) return null;

  const data = await getCurrentRevisionData(row);
  if (!data) return null;

  return { resume: row, data };
}

/**
 * Increment the view counter + stamp the last-viewed timestamp. Best-
 * effort — we don't fail the render if the increment fails. The
 * `fire-and-forget` semantics are intentional: the public route
 * already returned the HTML by the time this runs.
 *
 * Race conditions are fine — two concurrent viewers incrementing to
 * the same value is a non-event (the counter is a stat, not a
 * billing signal).
 */
export async function recordShareView(resumeId: string): Promise<void> {
  try {
    await db
      .update(resumes)
      .set({
        shareViewCount: sql`${resumes.shareViewCount} + 1`,
        shareLastViewedAt: new Date()
      })
      .where(eq(resumes.id, resumeId));
  } catch (err) {
    // Log + swallow. The public render already succeeded.
    console.error('[recordShareView] failed:', err);
  }
}

/**
 * Count a user's master resumes. Used to enforce a "one master per user" rule
 * (or, more permissively, to surface a "you already have a master" warning).
 *
 * For Phase 1 we don't enforce the rule — multiple masters are fine. This
 * helper exists so the UI can show "Add another master resume?" affordance
 * only when relevant.
 */
export async function countMasterResumes(userId: string): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(resumes)
    .where(and(eq(resumes.userId, userId), eq(resumes.isMaster, true)));
  return result?.count ?? 0;
}

// ─── Application queries (Phase 2.4a) ───────────────────────────────────────

/**
 * A single Application + its validated ParsedJd shape.
 *
 * `jdParsed` is re-validated on every read (the JSONB could be stale
 * from a prior schema version). If validation fails we log + return
 * null so the caller can surface a "re-parse this application" UI
 * instead of crashing.
 */
export type ApplicationWithParsed = {
  application: Application;
  jdParsed: ParsedJd;
};

/**
 * List a user's applications, most recent first. Excludes the heavy
 * jdText + jdParsed columns for the list view — caller fetches the
 * detail row when it needs the full JD.
 */
export async function listApplications(
  userId: string
): Promise<Array<Omit<Application, 'jdText' | 'jdParsed'>>> {
  return db
    .select({
      id: applications.id,
      userId: applications.userId,
      jobTitle: applications.jobTitle,
      company: applications.company,
      sourceUrl: applications.sourceUrl,
      sourceBoard: applications.sourceBoard,
      status: applications.status,
      appliedAt: applications.appliedAt,
      notes: applications.notes,
      resumeId: applications.resumeId,
      followUpAt: applications.followUpAt,
      followUpRemindedAt: applications.followUpRemindedAt,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt
    })
    .from(applications)
    .where(eq(applications.userId, userId))
    .orderBy(desc(applications.updatedAt));
}

/**
 * Get a single application + its validated parsed shape. Returns null
 * if the application doesn't exist OR isn't owned by the given user
 * (don't leak existence to non-owners).
 */
export async function getApplication(
  applicationId: string,
  userId: string
): Promise<ApplicationWithParsed | null> {
  const [row] = await db
    .select()
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.userId, userId)
      )
    )
    .limit(1);

  if (!row) return null;

  // Re-validate the parsed shape (defense in depth — a prior schema
  // version may have stored an incompatible shape).
  const parsed = parsedJdSchema.safeParse(row.jdParsed);
  if (!parsed.success) {
    console.error(
      `[applications] row ${row.id} jd_parsed failed validation:`,
      parsed.error.flatten()
    );
    return null;
  }

  return { application: row, jdParsed: parsed.data };
}

/**
 * Create an Application row. The caller is responsible for parsing
 * the JD first (via `parseJd()`) and passing the validated shape in.
 *
 * Returns the new row id. Throws on DB failure (the caller's
 * Server Action should catch + surface as `ai_failure` or similar).
 */
export async function createApplication(
  userId: string,
  input: {
    jobTitle: string;
    company?: string | null;
    /** '' for a job tracked without a pasted JD (the tracker's quick add). */
    jdText: string;
    /** Null when the JD has not been parsed (tracker quick add). */
    jdParsed: ParsedJd | null;
    sourceUrl?: string | null;
    sourceBoard?: string | null;
    notes?: string;
    status?: ApplicationStatus;
    appliedAt?: Date | null;
    resumeId?: string | null;
    followUpAt?: Date | null;
  }
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  await db.insert(applications).values({
    id,
    userId,
    jobTitle: input.jobTitle,
    company: input.company ?? null,
    jdText: input.jdText,
    jdParsed: input.jdParsed,
    sourceUrl: input.sourceUrl ?? null,
    sourceBoard: input.sourceBoard ?? null,
    notes: input.notes ?? '',
    status: input.status ?? 'draft',
    appliedAt: input.appliedAt ?? null,
    resumeId: input.resumeId ?? null,
    followUpAt: input.followUpAt ?? null
  });
  return { id };
}

/**
 * True when `resumeId` exists and belongs to `userId`. The tracker
 * calls this before linking a variant, so a user can never attach
 * someone else's resume id to their application.
 */
export async function resumeBelongsToUser(
  resumeId: string,
  userId: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);
  return Boolean(row);
}

/** A follow-up reminder that is due, with what the email needs. */
export type DueFollowUp = {
  applicationId: string;
  jobTitle: string;
  company: string | null;
  status: string;
  appliedAt: Date | null;
  followUpAt: Date;
  userId: string;
  userEmail: string;
  userName: string;
};

/**
 * Applications whose follow-up date has passed and whose reminder
 * email has not gone out yet, oldest first. Only jobs still in a
 * follow-up status (applied → offer) are returned. Cross-user by
 * design: the only caller is the reminder job.
 */
export async function listDueFollowUps(
  now: Date,
  limit = 200
): Promise<DueFollowUp[]> {
  const rows = await db
    .select({
      applicationId: applications.id,
      jobTitle: applications.jobTitle,
      company: applications.company,
      status: applications.status,
      appliedAt: applications.appliedAt,
      followUpAt: applications.followUpAt,
      userId: applications.userId,
      userEmail: user.email,
      userName: user.name
    })
    .from(applications)
    .innerJoin(user, eq(user.id, applications.userId))
    .where(
      and(
        lte(applications.followUpAt, now),
        isNull(applications.followUpRemindedAt),
        inArray(applications.status, [...FOLLOW_UP_STATUSES])
      )
    )
    .orderBy(applications.followUpAt)
    .limit(limit);
  return rows.flatMap((r) =>
    r.followUpAt ? [{ ...r, followUpAt: r.followUpAt }] : []
  );
}

/**
 * Record that the reminder for these applications went out. Guarded on
 * `follow_up_reminded_at IS NULL` so a retried job step cannot stamp
 * a row twice.
 */
export async function markFollowUpsReminded(
  applicationIds: string[],
  at: Date
): Promise<void> {
  if (applicationIds.length === 0) return;
  await db
    .update(applications)
    .set({ followUpRemindedAt: at })
    .where(
      and(
        inArray(applications.id, applicationIds),
        isNull(applications.followUpRemindedAt)
      )
    );
}

/**
 * Update an Application. All fields are optional (PATCH semantics);
 * `status` and `appliedAt` get special handling — when status moves
 * to 'applied' we auto-set appliedAt unless the caller passes one.
 *
 * Returns true on success, false if the row didn't exist or wasn't
 * owned by the user.
 */
export async function updateApplication(
  applicationId: string,
  userId: string,
  patch: {
    jobTitle?: string;
    company?: string | null;
    jdText?: string;
    jdParsed?: ParsedJd;
    sourceUrl?: string | null;
    sourceBoard?: string | null;
    status?: ApplicationStatus;
    appliedAt?: Date | null;
    notes?: string;
    resumeId?: string | null;
    followUpAt?: Date | null;
  },
  now: Date = new Date()
): Promise<boolean> {
  // Ownership check + read the current row in one query.
  const [existing] = await db
    .select({
      id: applications.id,
      status: applications.status,
      appliedAt: applications.appliedAt,
      followUpAt: applications.followUpAt
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.userId, userId)
      )
    )
    .limit(1);
  if (!existing) return false;

  // Build the update payload, dropping undefined fields so Drizzle
  // doesn't try to set columns to undefined.
  const updates: Partial<typeof applications.$inferInsert> = {
    updatedAt: new Date()
  };
  if (patch.jobTitle !== undefined) updates.jobTitle = patch.jobTitle;
  if (patch.company !== undefined) updates.company = patch.company;
  if (patch.jdText !== undefined) updates.jdText = patch.jdText;
  if (patch.jdParsed !== undefined) updates.jdParsed = patch.jdParsed;
  if (patch.sourceUrl !== undefined) updates.sourceUrl = patch.sourceUrl;
  if (patch.sourceBoard !== undefined)
    updates.sourceBoard = patch.sourceBoard;
  if (patch.notes !== undefined) updates.notes = patch.notes;
  if (patch.status !== undefined) {
    updates.status = patch.status;
    // Auto-set appliedAt the first time status moves to 'applied'.
    if (patch.status === 'applied' && !existing.appliedAt) {
      updates.appliedAt = patch.appliedAt ?? new Date();
    }
  }
  if (patch.appliedAt !== undefined) updates.appliedAt = patch.appliedAt;
  if (patch.resumeId !== undefined) updates.resumeId = patch.resumeId;

  // Follow-up rules live in one pure helper (lib/applications/tracker.ts):
  // closing a job clears its reminder, moving to 'applied' schedules the
  // default one, and any date change re-arms the email.
  Object.assign(
    updates,
    resolveFollowUpPatch(
      { followUpAt: existing.followUpAt },
      {
        status: patch.status,
        followUpAt: patch.followUpAt,
        appliedAt: updates.appliedAt ?? existing.appliedAt
      },
      now
    )
  );

  await db
    .update(applications)
    .set(updates)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.userId, userId)
      )
    );

  return true;
}

/**
 * Hard-delete an Application. Cascades to resumeVariants (the variants
 * aren't useful without the JD they were tailored for).
 *
 * Returns true on success, false if the row didn't exist or wasn't owned.
 */
export async function deleteApplication(
  applicationId: string,
  userId: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.userId, userId)
      )
    )
    .limit(1);
  if (!row) return false;

  // resumeVariants cascades via FK. So one delete is enough.
  await db.delete(applications).where(eq(applications.id, applicationId));
  return true;
}

// ─── Resume-variant queries (Phase 2.4a) ────────────────────────────────────

/**
 * Per-axis breakdown of how a particular resume scored against a JD.
 *
 * Each entry says "this resume leaf contributed X% weight to the
 * Y sub-criterion". The shape is intentionally minimal — the
 * inline-issue surface (lib/inline-issue/) reads it to drive the
 * inline tips + scroll targets. The DB column stays a JSONB
 * blob so the shape can evolve without a migration; only the
 * in-process TypeScript shape is tightened here.
 *
 * Adding a new field is a backward-compatible change because
 * every consumer already treats unknown keys as a no-op (the
 * typed `unknown[]` pattern lets us add/remove without breaking
 * callers in either direction).
 *
 * Plan: docs/plans/inline-issue-surface.md §"What you'll build" #9.
 * ADR: docs/decisions/0006-inline-issue-surface.md (the "MatchBreakdown
 * becomes a real shape" decision).
 */
export type MatchBreakdown = Array<{
  /** RHF path to the EditableText leaf this entry targets. */
  path: string;
  /** 0..1 — how much this leaf contributes to the overall score. */
  weight: number;
  /** Sub-criterion the entry is scored against. */
  criterion: SubCriterionKeyForBreakdown;
  /**
   * Whether the rewrite prompt should frame this as "weave a missing
   * skill in" (`gap`) or "sharpen the existing bullet" (`rewrite`).
   * Mirrors `lib/inline-issue/types.TipKind` but kept distinct so
   * this module doesn't pull a feature-only dep.
   */
  tipKind: 'gap' | 'rewrite';
}>;

/**
 * Subset of `SubCriterionKey` that the breakdown can carry. Matches
 * the keys the inline-issue surface maps to a leaf — the breakdown
 * is the source of truth that the scorecard + popover read from.
 */
/**
 * Exported so server-side builders (e.g.
 * `lib/inline-issue/build-match-breakdown.ts`) can produce
 * MatchBreakdown rows that match the column's expected shape.
 * Kept as a closed union to keep the writer honest — adding a
 * new sub-criterion here without updating the dim-bar maps
 * would surface as a typecheck error in the writer.
 */
export type SubCriterionKeyForBreakdown =
  | 'ATS Keyword Match'
  | 'ATS Similarity'
  | 'Intent Coverage'
  | 'Section Completeness'
  | 'Optimal Length'
  | 'Accomplishment Focus'
  | 'Action Verb Usage'
  | 'Tailoring'
  | 'Unique Value'
  | 'Soft Skills'
  | 'Role Fit'
  | 'Seniority Fit';

/**
 * List the resume variants for an Application, most recent first.
 * Variants are the tailored resume snapshots the AI produced for
 * this JD. The UI uses this for the Application detail page's
 * "Variants" tab.
 *
 * Ownership: caller must have already checked the Application
 * belongs to the user; the resume_variants table has no userId
 * column (ownership is via the Application).
 */
export async function listResumeVariants(
  applicationId: string
): Promise<ResumeVariant[]> {
  return db
    .select()
    .from(resumeVariants)
    .where(eq(resumeVariants.applicationId, applicationId))
    .orderBy(desc(resumeVariants.createdAt));
}

/**
 * Create a resume variant (Application × tailored resume link + score).
 * The actual tailored resume data lives in `resumes` + `resume_revisions`
 * — this is just the join + the score.
 */
export async function createResumeVariant(
  applicationId: string,
  resumeId: string,
  score: number,
  breakdown: MatchBreakdown,
  tailoringNotes = ''
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  await db.insert(resumeVariants).values({
    id,
    applicationId,
    resumeId,
    matchScore: score,
    matchBreakdown: breakdown,
    tailoringNotes
  });
  return { id };
}

// ─── Score-snapshot queries (Phase 3.5) ──────────────────────────────────────
//
// The inline-issue surface reads `matchBreakdown` server-side via
// `getLatestScoreSnapshot()` on every variant page load. The
// recompute flow writes a fresh snapshot via
// `recordScoreSnapshot()` — keeping the persisted state
// authoritative for the per-leaf popover anchors without forcing
// the page to re-run the scoring engine on every cold load.

/**
 * Insert a new score snapshot for a resume. Called from the
 * `recomputeScoreAction` Server Action after the score + tips +
 * matchBreakdown are computed. Returns the inserted row's id.
 *
 * We don't do an UPSERT here because the snapshots are append-
 * only — the "latest" is always the most-recent `createdAt`.
 * Older snapshots are retained for the future "score trajectory"
 * feature (docs/drift/2026-09-21-inline-issue-surface-shipped.md
 * §"MatchBreakdown writer is not wired" follow-up #1).
 *
 * Throws on ownership-violation: callers MUST pass a `userId`
 * (typically the session user) and we re-verify via a `resumes`
 * join before writing. Returns `null` when the resume is
 * missing or not owned by `userId` — callers can treat that as
 * "silently skip the write" without surfacing an error to the
 * user (the recompute still returned the score, just didn't
 * persist it).
 */
export async function recordScoreSnapshot(
  resumeId: string,
  userId: string,
  snapshot: {
    matchScore: number;
    matchBreakdown: unknown;
    dynamicTips: unknown;
    computedInMs: number;
    /**
     * The full score breakdown, so the page render shows the SAME score
     * the recompute produced.
     *
     * Without this the page recomputed the score with the sync engine on
     * every render, so the enhanced score flashed on screen and was then
     * replaced by the older one — the user watched the number change
     * twice.
     */
    breakdown?: unknown;
  }
): Promise<{ id: string } | null> {
  // Ownership guard — silently no-op when the resume isn't
  // owned. Cheaper than throwing because the recompute flow
  // already validated ownership at the top.
  const owned = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);
  if (owned.length === 0) return null;

  const id = crypto.randomUUID();
  await db.insert(scoreSnapshots).values({
    id,
    resumeId,
    // `match_score` / `computed_in_ms` are `integer` columns but the input
    // type is `number`, so TypeScript cannot catch a float. A fractional
    // `computedInMs` (straight out of `performance.now()`) previously made
    // Postgres reject the whole INSERT with
    // `invalid input syntax for type integer` and the recompute surfaced to
    // the user as "Scoring failed".
    //
    // `score.ts` already rounds both at the source; this is the boundary
    // guard so a future caller can't reintroduce a runtime-only failure
    // that unit tests would never see.
    matchScore: Math.round(snapshot.matchScore),
    matchBreakdown: snapshot.matchBreakdown,
    dynamicTips: snapshot.dynamicTips,
    breakdown: snapshot.breakdown ?? null,
    computedInMs: Math.round(snapshot.computedInMs)
  });
  return { id };
}

/**
 * Store the first-session analysis for a (resume, JD) pair.
 *
 * Upserts on `(resume_id, jd_hash)`: re-running the analysis for the same
 * JD REPLACES the previous critique rather than accumulating rows. The
 * old one is superseded by definition — it described the same resume
 * against the same job description.
 */
export async function recordResumeAnalysis(
  resumeId: string,
  userId: string,
  jdHash: string,
  analysis: unknown
): Promise<{ id: string } | null> {
  const owned = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
    .limit(1);
  if (owned.length === 0) return null;

  const id = crypto.randomUUID();
  await db
    .insert(resumeAnalyses)
    .values({ id, resumeId, userId, jdHash, analysis })
    .onConflictDoUpdate({
      target: [resumeAnalyses.resumeId, resumeAnalyses.jdHash],
      set: { analysis, createdAt: new Date() }
    });
  return { id };
}

/**
 * The cached analysis for a (resume, JD) pair, or null.
 *
 * The JD hash is the cache key, so changing the job description
 * invalidates the analysis automatically — there is no invalidation
 * logic anywhere that could get it wrong.
 */
export async function getLatestResumeAnalysis(
  resumeId: string,
  jdHash: string
): Promise<unknown | null> {
  const rows = await db
    .select({ analysis: resumeAnalyses.analysis })
    .from(resumeAnalyses)
    .where(
      and(
        eq(resumeAnalyses.resumeId, resumeId),
        eq(resumeAnalyses.jdHash, jdHash)
      )
    )
    .orderBy(desc(resumeAnalyses.createdAt))
    .limit(1);

  return rows[0]?.analysis ?? null;
}

/**
 * Read the most-recent score snapshot for a resume. Returns
 * `null` when no snapshot has ever been written (legacy rows +
 * never-recomputed variants). Used by the variant page RSC to
 * hydrate the scorecard's `initialMatchBreakdown` on first
 * render — without this, the inline-issue surface would have to
 * fall back to the `defaultPathForCriterion` heuristic on every
 * click until the user manually hits Recompute.
 *
 * Index hit: `score_snapshots_resume_created_idx` (composite
 * on `resumeId` ASC + `createdAt` DESC). The ORDER BY + LIMIT 1
 * is satisfied by a single index scan.
 */
export async function getLatestScoreSnapshot(
  resumeId: string
): Promise<ScoreSnapshot | null> {
  const rows = await db
    .select()
    .from(scoreSnapshots)
    .where(eq(scoreSnapshots.resumeId, resumeId))
    .orderBy(desc(scoreSnapshots.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The parts of a score snapshot the variant list needs.
 *
 * Narrower than `ScoreSnapshot` on purpose — the list only needs the
 * headline and the persisted breakdown, and naming the columns
 * explicitly means a row that came back without them is a bug rather
 * than a silently-undefined field.
 */
export type LatestScoreSnapshot = {
  resumeId: string;
  matchScore: number;
  breakdown: unknown;
};

/**
 * The latest score snapshot for EACH of several resumes, in ONE query.
 *
 * ## Why this exists
 *
 * The variant list shows a score badge per row, and that badge has to
 * agree with the scorecard on the variant's own page. The page reads
 * the PERSISTED breakdown (the one the last Recompute produced) and
 * only computes a fresh score when there is no snapshot yet — see
 * `lib/scoring/snapshot-breakdown.ts`. The list used to
 * compute a fresh score for every row instead, which meant the badge
 * and the scorecard were two different numbers computed by two
 * different engines.
 *
 * Calling `getLatestScoreSnapshot` per row would be N+1, so this
 * uses `SELECT DISTINCT ON (resume_id)` — one row per resume, the most
 * recent, in a single index scan on
 * `score_snapshots_resume_created_idx`.
 *
 * Returns a map keyed by resume id. Resumes with no snapshot are
 * simply absent from it.
 */
export async function getLatestScoreSnapshots(
  resumeIds: string[]
): Promise<Map<string, LatestScoreSnapshot>> {
  const out = new Map<string, LatestScoreSnapshot>();
  if (resumeIds.length === 0) return out;

  const { inArray } = await import('drizzle-orm');
  // The fields are named EXPLICITLY rather than relying on
  // select-all. If the column list were implicit, a row that came
  // back without `resumeId` would be keyed under `undefined` and
  // the map would come back empty — which would silently drop the
  // badge back to the old number instead of failing loudly.
  const rows = await db
    .selectDistinctOn([scoreSnapshots.resumeId], {
      resumeId: scoreSnapshots.resumeId,
      matchScore: scoreSnapshots.matchScore,
      breakdown: scoreSnapshots.breakdown
    })
    .from(scoreSnapshots)
    .where(inArray(scoreSnapshots.resumeId, resumeIds))
    .orderBy(scoreSnapshots.resumeId, desc(scoreSnapshots.createdAt));

  for (const row of rows) {
    out.set(row.resumeId, row);
  }
  return out;
}

// ─── Chat queries (Phase 4) ────────────────────────────────────────────────────

/**
 * Create a new chat session for a user + resume.
 * A user can have multiple sessions per resume (one per "conversation thread").
 */
export async function createChatSession(
  userId: string,
  resumeId: string,
  title = 'New conversation'
): Promise<ChatSession> {
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(chatSessions)
    .values({ id, userId, resumeId, title })
    .returning();
  return row;
}

/**
 * List a user's chat sessions for a resume, most recent first.
 * Used by the chat sidebar.
 */
export async function listChatSessions(
  userId: string,
  resumeId: string
): Promise<ChatSession[]> {
  return db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.userId, userId), eq(chatSessions.resumeId, resumeId)))
    .orderBy(desc(chatSessions.updatedAt));
}

/**
 * Get a single chat session. Ownership-checked. Returns null if
 * the session doesn't exist or isn't owned by this user.
 */
export async function getChatSession(
  sessionId: string,
  userId: string
): Promise<ChatSession | null> {
  const [row] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)))
    .limit(1);
  return row ?? null;
}

/**
 * Update a session's title. Ownership-checked via the userId filter.
 * Returns the updated row, or null if the session didn't exist / wasn't owned.
 *
 * Used by the chat route to auto-title a brand-new session with a preview
 * of the first user message (instead of leaving it as "New conversation").
 */
export async function updateChatSessionTitle(
  sessionId: string,
  userId: string,
  title: string
): Promise<ChatSession | null> {
  const [row] = await db
    .update(chatSessions)
    .set({ title, updatedAt: new Date() })
    .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)))
    .returning();
  return row ?? null;
}

/**
 * Normalise the `tool_calls` JSONB column back into an
 * `Array<{ id?, name, args }>` shape the client / model prompt expect.
 *
 * The DB column is declared as `jsonb`, but Drizzle + `postgres-js`
 * round-trips it through a string for some adapter / driver combos,
 * so callers may see either `string` or already-parsed value. Be
 * defensive: JSON.parse if it's a string, type-guard the result,
 * and return `undefined` on any failure (corrupt JSON, wrong root
 * type, missing field). Callers should treat `undefined` as
 * "no tool calls for this row" rather than an error.
 *
 * `id` is the SDK-assigned `toolCallId`. It is optional because rows
 * written before 2026-10-01 did not persist it; the chat route falls back
 * to a deterministic synthetic id for those. Persisting it is what lets a
 * tool-result message be paired with its tool-call on a later turn — a
 * random id per request (as the route used to do) breaks that pairing.
 */
export function parseChatToolCalls(
  raw: unknown
): Array<{ id?: string; name: string; args: unknown }> | undefined {
  if (raw === null || raw === undefined) return undefined;
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(value)) return undefined;
    return value as Array<{ id?: string; name: string; args: unknown }>;
  } catch {
    return undefined;
  }
}

/**
 * Fetch all messages for a session, in chronological order.
 * Used to reconstruct conversation history for display or re-streaming.
 */
export async function getChatMessages(
  sessionId: string
): Promise<ChatMessage[]> {
  return db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(chatMessages.createdAt);
}

/**
 * Append a message to a session + bump the session's `updated_at`.
 * `toolCalls` and `toolResult` are optional — only populated when
 * the assistant row invoked at least one tool.
 */
export async function appendChatMessage(
  sessionId: string,
  input: {
    role: 'user' | 'assistant';
    content: string;
    toolCalls?: NewChatMessage['toolCalls'];
    toolResult?: NewChatMessage['toolResult'];
    tokensIn?: number;
    tokensOut?: number;
  }
): Promise<ChatMessage> {
  const [row] = await db
    .insert(chatMessages)
    .values({
      id: crypto.randomUUID(),
      sessionId,
      role: input.role,
      content: input.content,
      toolCalls: input.toolCalls ?? null,
      toolResult: input.toolResult ?? null,
      tokensIn: input.tokensIn ?? 0,
      tokensOut: input.tokensOut ?? 0
    })
    .returning();

  // Bump session updated_at so sidebar sort stays correct.
  await db
    .update(chatSessions)
    .set({ updatedAt: new Date() })
    .where(eq(chatSessions.id, sessionId));

  return row;
}

/**
 * Atomically consume one chat turn, enforcing the quota in the
 * same statement. Returns the updated row on success, or `null`
 * when the user is at / over the limit.
 *
 * WHY THIS EXISTS (plan: docs/plans/chat-hardening-and-cta.md §Q1)
 *   The previous implementation read `turns_used` with a SELECT,
 *   compared it to the limit in application code, and only
 *   incremented afterwards inside the SSE stream's `finally` block.
 *   That is a textbook time-of-check / time-of-use race: N
 *   concurrent requests all read the same pre-increment value and
 *   all pass the gate, so a user could fire 50 parallel requests
 *   against a limit of 20 and get 50 turns.
 *
 *   Collapsing the read-check-write into one statement makes the
 *   gate atomic at the database level. Postgres serialises the
 *   conflicting UPDATE for the same `(user_id, date)` row, so the
 *   `WHERE turns_used < limit` predicate is evaluated against the
 *   post-increment value of whoever got the lock first. Exactly
 *   `limit` requests succeed; the rest get zero rows back.
 *
 * SEMANTICS
 *   The turn is consumed BEFORE the model call, not after. A turn
 *   that fails mid-stream, or that the user abandons, still costs
 *   a turn — which matches the actual cost, since the tokens were
 *   already spent. Token accounting happens separately in
 *   `addChatTokens` once the stream reports its usage.
 *
 * @param userId Authenticated user.
 * @param limit  Max turns allowed in the current window. Pass
 *               `Infinity` for unlimited plans — the `WHERE`
 *               clause is then omitted entirely rather than
 *               comparing against `Infinity` (which Postgres
 *               can't represent).
 * @param tokenLimit Max tokens allowed in the current window. Same
 *               `Infinity` handling as `limit`. Omit or pass
 *               `Infinity` to gate on turns only.
 *
 * WHY THE TOKEN GATE LIVES HERE AND NOT IN THE ROUTE
 *   A turn is not a cost — every chat turn re-sends the whole
 *   resume, so the same number of turns can cost 20x more on a
 *   long resume than a short one. Gating tokens in application
 *   code reintroduces exactly the TOCTOU race this function
 *   exists to prevent: N concurrent requests would all read the
 *   same `tokens_used` and all pass. Keeping both predicates in
 *   the single `ON CONFLICT ... DO UPDATE ... WHERE` means
 *   Postgres evaluates them against the post-lock state, so
 *   overshoot is bounded by one in-flight turn rather than by
 *   the number of simultaneous requests.
 *
 * LIMITATION — this is a SOFT cap by construction. `tokens_used` is
 * only updated by `addChatTokens`, which runs *after* the stream
 * drains. The predicate therefore reads the PREVIOUS turn's total.
 * A user can overshoot the cap by approximately one turn. That is
 * the deliberate trade: bounding worst-case spend without holding
 * the row lock open across a multi-second model call.
 */
export async function tryConsumeChatTurn(
  userId: string,
  limit: number,
  tokenLimit: number = Infinity
): Promise<ChatUsage | null> {
  const today = new Date().toISOString().slice(0, 10);
  const unlimited = !Number.isFinite(limit);
  const tokenUnlimited = !Number.isFinite(tokenLimit);

  // Both gates are omitted independently so an unlimited plan never
  // asks Postgres to evaluate a comparison against `Infinity`.
  const conditions = [];
  if (!unlimited) conditions.push(lt(chatUsage.turnsUsed, limit));
  if (!tokenUnlimited) conditions.push(lt(chatUsage.tokensUsed, tokenLimit));

  const [row] = await db
    .insert(chatUsage)
    .values({
      userId,
      date: today,
      tokensUsed: 0,
      turnsUsed: 1
    })
    .onConflictDoUpdate({
      target: [chatUsage.userId, chatUsage.date],
      set: {
        turnsUsed: sql`${chatUsage.turnsUsed} + 1`
      },
      // The gate. Only bump the counter if the pre-increment value
      // is still under the limit. When this predicate is false,
      // Postgres updates zero rows and the `.returning()` below
      // yields an empty array → we return `null` → caller 429s.
      // Omitted for unlimited plans so the always-true comparison
      // doesn't have to be evaluated.
      ...(conditions.length === 0 ? {} : { setWhere: and(...conditions) })
    })
    .returning();

  return row ?? null;
}

/**
 * Read today's `chat_usage` row for a user without consuming a turn.
 *
 * WHY THIS EXISTS (2026-10-21)
 *   `tryConsumeChatTurn` returns `null` both when the turn limit is
 *   hit AND when the token cap is hit. A user who runs out of daily
 *   tokens on an unlimited-turn Pro plan would otherwise see
 *   "Daily limit reached" with `limit: null`, which reads as a bug.
 *
 *   The route calls this ONLY on the rejection path, which is rare,
 *   so the extra round-trip does not touch the hot path.
 */
export async function getTodayChatUsage(
  userId: string
): Promise<ChatUsage | null> {
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await db
    .select()
    .from(chatUsage)
    .where(and(eq(chatUsage.userId, userId), eq(chatUsage.date, today)))
    .limit(1);
  return row ?? null;
}

/**
 * Add a turn's token consumption to today's `tokens_used` without
 * touching `turns_used` (the turn itself was already consumed
 * atomically by `tryConsumeChatTurn`).
 *
 * WHY (plan: docs/plans/chat-hardening-and-cta.md §Q2)
 *   The route used to call `upsertChatUsage(userId, 0)` — a
 *   hardcoded zero delta — so `tokens_used` was permanently 0 and
 *   the whole column was dead weight. The AI SDK exposes real
 *   usage after the stream drains; we now write it.
 *
 * No-ops on an empty delta so a turn that produced no token
 * accounting (e.g. an aborted stream) doesn't create a spurious
 * row for a user who somehow has no usage record yet.
 */
export async function addChatTokens(
  userId: string,
  tokensDelta: number
): Promise<void> {
  if (!Number.isFinite(tokensDelta) || tokensDelta <= 0) return;

  const today = new Date().toISOString().slice(0, 10);
  await db
    .insert(chatUsage)
    .values({
      userId,
      date: today,
      tokensUsed: Math.round(tokensDelta),
      turnsUsed: 0
    })
    .onConflictDoUpdate({
      target: [chatUsage.userId, chatUsage.date],
      set: {
        tokensUsed: sql`${chatUsage.tokensUsed} + ${Math.round(tokensDelta)}`
      }
    });
}

// ─── GDPR Art. 20 export bundle ───────────────────────────────────────────────
//
// Single-query orchestrator that fetches every user-owned row into a
// shape ready for `lib/data-rights/export-user.ts` to package into
// the JSON bundle. Owned by queries.ts (not the action) because:
//   - It's all Drizzle selects
//   - It's testable in isolation against a real DB
//   - Keeps the action file focused on Zod assembly + auth

/**
 * Raw data fetched for an export bundle, grouped by table. The action
 * in `lib/data-rights/export-user.ts` maps this into the Zod-validated
 * bundle the user downloads.
 */
export type UserExportBundle = {
  user: User | null;
  subscriptions: Subscription[];
  resumes: Array<Resume & { revisions: ResumeRevision[] }>;
  applications: Application[];
  scoreSnapshots: ScoreSnapshot[];
  coverLetters: CoverLetter[];
  chatSessions: Array<ChatSession & { messages: ChatMessage[] }>;
  chatUsage: ChatUsage[];
  /**
   * Feedback rows authored by this user. Anonymous footer
   * submissions carry `userId = null` and so are NOT in this list.
   */
  feedback: Feedback[];
  shares: Array<{
    resumeId: string;
    resumeName: string;
    shareViewCount: number;
    shareLastViewedAt: Date | null;
    shareCreatedAt: Date | null;
  }>;
};

/**
 * Fetch every user-owned row across the platform. Used by the data
 * export action. Excludes (by design, per `lib/data-rights/schema.ts`):
 *   - `stripe_events_processed` — internal idempotency log
 *   - Better Auth `account.access_token` / `refresh_token` — credentials
 *   - ephemeral `session` rows
 *
 * Performs N+1 selects per relationship. Acceptable for a once-per-
 * export operation; the action runs at most a few times per user per
 * year, not on a hot path. If this becomes a perf concern (e.g. a user
 * with 10,000 chat messages), switch to a streaming approach.
 */
export async function getUserExportBundle(userId: string): Promise<UserExportBundle> {
  // 1. User row
  const [userRow] = await db
    .select()
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  // 2. Subscriptions (typically 0 or 1; the schema enforces 1-per-user)
  const subscriptionRows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId));

  // 3. Resumes + their revisions
  const resumeRows = await db
    .select()
    .from(resumes)
    .where(eq(resumes.userId, userId));

  const revisionsByResume = new Map<string, ResumeRevision[]>();
  if (resumeRows.length > 0) {
    // `inArray`, not a hand-rolled `sql`${col} IN ${sql.join(...)}`.
    //
    // `sql.join` does NOT wrap the list in parentheses, so it emitted
    //   "resume_revisions"."resume_id" IN $1, $2, $3
    // which Postgres rejects with `42601: syntax error at or near "$1"` —
    // it parses `IN $1` as a legal single-element IN, then falls over on
    // the comma. This only ever failed with **2+ rows**, so an account
    // with one resume exported fine and the bug hid in plain sight.
    // `inArray` emits the correct `in ($1, $2, $3)`.
    const allRevisions = await db
      .select()
      .from(resumeRevisions)
      .where(inArray(resumeRevisions.resumeId, resumeRows.map((r) => r.id)))
      .orderBy(resumeRevisions.createdAt);
    for (const rev of allRevisions) {
      const list = revisionsByResume.get(rev.resumeId) ?? [];
      list.push(rev);
      revisionsByResume.set(rev.resumeId, list);
    }
  }
  const resumesWithRevisions = resumeRows.map((r) => ({
    ...r,
    revisions: revisionsByResume.get(r.id) ?? []
  }));

  // 4. Applications
  const applicationRows = await db
    .select()
    .from(applications)
    .where(eq(applications.userId, userId));

  // 4b. Feedback rows authored by this user. `on delete set null`
  // on the FK means an erased user no longer owns these rows, so
  // they won't show up here post-erasure — exactly the desired
  // Art. 20 behaviour.
  const feedbackRows = await db
    .select()
    .from(feedback)
    .where(eq(feedback.userId, userId));

  // 5. Score snapshots — across all the user's resumes
  const scoreRows =
    resumeRows.length === 0
      ? []
      : await db
          .select()
          .from(scoreSnapshots)
          .where(inArray(scoreSnapshots.resumeId, resumeRows.map((r) => r.id)))
          .orderBy(scoreSnapshots.createdAt);

  // 5b. Cover letters — the user wrote (or approved) these, so they
  // belong in the export like the resumes they accompany.
  const coverLetterRows = await db
    .select()
    .from(coverLetters)
    .where(eq(coverLetters.userId, userId))
    .orderBy(coverLetters.createdAt);

  // 6. Chat sessions + their messages
  const chatSessionRows = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.userId, userId))
    .orderBy(chatSessions.updatedAt);

  const messagesBySession = new Map<string, ChatMessage[]>();
  if (chatSessionRows.length > 0) {
    const allMessages = await db
      .select()
      .from(chatMessages)
      .where(inArray(chatMessages.sessionId, chatSessionRows.map((s) => s.id)))
      .orderBy(chatMessages.createdAt);
    for (const msg of allMessages) {
      const list = messagesBySession.get(msg.sessionId) ?? [];
      list.push(msg);
      messagesBySession.set(msg.sessionId, list);
    }
  }
  const sessionsWithMessages = chatSessionRows.map((s) => ({
    ...s,
    messages: messagesBySession.get(s.id) ?? []
  }));

  // 7. Chat usage
  const usageRows = await db
    .select()
    .from(chatUsage)
    .where(eq(chatUsage.userId, userId))
    .orderBy(chatUsage.date);

  // 8. Shares — derived from resumes where shareEnabled = true
  const shareEntries = resumeRows
    .filter((r) => r.shareEnabled)
    .map((r) => ({
      resumeId: r.id,
      resumeName: r.name,
      shareViewCount: r.shareViewCount,
      shareLastViewedAt: r.shareLastViewedAt,
      shareCreatedAt: r.shareCreatedAt
    }));

  return {
    user: userRow ?? null,
    subscriptions: subscriptionRows,
    resumes: resumesWithRevisions,
    applications: applicationRows,
    scoreSnapshots: scoreRows,
    coverLetters: coverLetterRows,
    chatSessions: sessionsWithMessages,
    chatUsage: usageRows,
    feedback: feedbackRows,
    shares: shareEntries
  };
}
// --- Cover letters (Dec 2026; plan: docs/plans/cover-letters.md) ---

/**
 * The cover letter for one resume, or null. Scoped by `userId` so a
 * guessed resume id never returns another user's letter.
 */
export async function getCoverLetter(
  resumeId: string,
  userId: string
): Promise<CoverLetter | null> {
  const rows = await db
    .select()
    .from(coverLetters)
    .where(
      and(eq(coverLetters.resumeId, resumeId), eq(coverLetters.userId, userId))
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Insert or replace the letter for a resume. The caller must already
 * have checked that `userId` owns `resumeId` (the actions do, through
 * `getResume`); the upsert's WHERE clause keeps a conflicting row that
 * belongs to someone else untouched regardless.
 *
 * `generated` is set by the AI path: it records the JD the letter was
 * written against and stamps `generatedAt`. A plain save leaves both
 * as they were, so a hand edit does not reset the cooldown or the
 * "written for an earlier JD" notice.
 */
export async function upsertCoverLetter({
  resumeId,
  userId,
  body,
  content,
  generated
}: {
  resumeId: string;
  userId: string;
  /** Plain-text rendering of the whole letter. */
  body: string;
  /** The structured letter (`CoverLetterContent`), validated by the caller. */
  content: unknown;
  generated?: { jdHash: string };
}): Promise<CoverLetter | null> {
  const now = new Date();
  const set: Partial<typeof coverLetters.$inferInsert> = {
    body,
    content,
    updatedAt: now
  };
  if (generated) {
    set.jdHash = generated.jdHash;
    set.generatedAt = now;
  }

  const rows = await db
    .insert(coverLetters)
    .values({
      id: crypto.randomUUID(),
      resumeId,
      userId,
      body,
      content,
      jdHash: generated?.jdHash ?? null,
      generatedAt: generated ? now : null
    })
    .onConflictDoUpdate({
      target: coverLetters.resumeId,
      set,
      setWhere: eq(coverLetters.userId, userId)
    })
    .returning();
  return rows[0] ?? null;
}
