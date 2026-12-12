import { z } from 'zod';

import {
  APPLICATION_STATUSES,
  applicationStatusSchema,
  type ApplicationStatus
} from '@/lib/jd-parser/schema';

/**
 * Job application tracker — the pure half (no DB, no React).
 *
 * The board, the Server Actions, and the reminder job all read the
 * lifecycle rules from here, so "which column is this in?" and "is a
 * follow-up due?" have one answer (AGENTS.md principle #10).
 *
 * Plan: docs/plans/job-application-tracker.md
 */

// ─── Board columns ───────────────────────────────────────────────────────────

/**
 * The board's columns. `draft` is shown as "Saved" (a job the user is
 * considering). The three end states share one "Closed" column so the
 * board stays five columns wide.
 */
export const BOARD_COLUMNS = [
  { id: 'saved', label: 'Saved', statuses: ['draft'] },
  { id: 'applied', label: 'Applied', statuses: ['applied'] },
  {
    id: 'interviewing',
    label: 'Interviewing',
    statuses: ['screening', 'interviewing']
  },
  { id: 'offer', label: 'Offer', statuses: ['offer'] },
  {
    id: 'closed',
    label: 'Closed',
    statuses: ['accepted', 'rejected', 'withdrawn']
  }
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  statuses: readonly ApplicationStatus[];
}>;

export type BoardColumnId = (typeof BOARD_COLUMNS)[number]['id'];

/** Human labels for every status (the status picker + card badges). */
export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Saved',
  applied: 'Applied',
  screening: 'Screening',
  interviewing: 'Interviewing',
  offer: 'Offer',
  accepted: 'Accepted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn'
};

/** Statuses where a follow-up nudge still makes sense. */
export const FOLLOW_UP_STATUSES = [
  'applied',
  'screening',
  'interviewing',
  'offer'
] as const satisfies readonly ApplicationStatus[];

/** Statuses that end the search for this job: reminders are cleared. */
export const CLOSED_STATUSES = [
  'accepted',
  'rejected',
  'withdrawn'
] as const satisfies readonly ApplicationStatus[];

/** Coerce a stored (free-text) status to a known one. */
export function asApplicationStatus(status: string): ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(status)
    ? (status as ApplicationStatus)
    : 'draft';
}

export function columnForStatus(status: string): BoardColumnId {
  const s = asApplicationStatus(status);
  const col = BOARD_COLUMNS.find((c) =>
    (c.statuses as readonly string[]).includes(s)
  );
  return col?.id ?? 'saved';
}

/** Group rows into board columns, keeping each column's input order. */
export function groupByColumn<T extends { status: string }>(
  rows: readonly T[]
): Record<BoardColumnId, T[]> {
  const out = Object.fromEntries(
    BOARD_COLUMNS.map((c) => [c.id, [] as T[]])
  ) as Record<BoardColumnId, T[]>;
  for (const row of rows) out[columnForStatus(row.status)].push(row);
  return out;
}

// ─── Follow-ups ──────────────────────────────────────────────────────────────

/** Default gap between applying and the first follow-up nudge. */
export const DEFAULT_FOLLOW_UP_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function defaultFollowUpAt(appliedAt: Date): Date {
  return addDays(appliedAt, DEFAULT_FOLLOW_UP_DAYS);
}

export type FollowUpState = 'none' | 'upcoming' | 'due';

/**
 * Is a follow-up due for this row? `due` once the date has passed and
 * the job is still in a follow-up status; closed or saved jobs never
 * nag.
 */
export function followUpState(
  row: { status: string; followUpAt: Date | null },
  now: Date
): FollowUpState {
  if (!row.followUpAt) return 'none';
  if (!(FOLLOW_UP_STATUSES as readonly string[]).includes(row.status)) {
    return 'none';
  }
  return row.followUpAt.getTime() <= now.getTime() ? 'due' : 'upcoming';
}

/**
 * The follow-up fields an update should write, given the row as it is
 * and the patch. Rules, in order:
 *   1. A closed status clears the reminder.
 *   2. An explicit `followUpAt` (a date or null) wins.
 *   3. Moving to `applied` with no reminder set schedules the default.
 * Any change to the date re-arms the email (`followUpRemindedAt: null`).
 * Returns `{}` when nothing changes.
 */
export function resolveFollowUpPatch(
  existing: { followUpAt: Date | null },
  patch: {
    status?: ApplicationStatus;
    followUpAt?: Date | null;
    appliedAt?: Date | null;
  },
  now: Date
): { followUpAt?: Date | null; followUpRemindedAt?: null } {
  let next: Date | null | undefined;
  if (
    patch.status &&
    (CLOSED_STATUSES as readonly string[]).includes(patch.status)
  ) {
    next = null;
  } else if (patch.followUpAt !== undefined) {
    next = patch.followUpAt;
  } else if (patch.status === 'applied' && !existing.followUpAt) {
    next = defaultFollowUpAt(patch.appliedAt ?? now);
  }
  if (next === undefined) return {};
  const same =
    (next === null && existing.followUpAt === null) ||
    (next !== null &&
      existing.followUpAt !== null &&
      next.getTime() === existing.followUpAt.getTime());
  if (same) return {};
  return { followUpAt: next, followUpRemindedAt: null };
}

// ─── Input schemas (Server Action trust boundary) ────────────────────────────

/** '' from a cleared form field means "no value". */
const emptyToNull = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? null : v;

const optionalUrl = z.preprocess(
  emptyToNull,
  z.string().trim().url().max(2_000).nullable()
);

/**
 * A date from an `<input type="date">` ("2026-12-19") or an ISO string.
 * A bare date is read as noon UTC so it lands on the same calendar day
 * in every time zone the reminder job could run in.
 */
const optionalDate = z.preprocess((v) => {
  const e = emptyToNull(v);
  if (typeof e === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e)) {
    return `${e}T12:00:00.000Z`;
  }
  return e;
}, z.coerce.date().nullable());

export const trackApplicationInputSchema = z.object({
  jobTitle: z.string().trim().min(1, 'Add the job title').max(200),
  company: z.preprocess(emptyToNull, z.string().trim().max(200).nullable())
    .optional(),
  sourceUrl: optionalUrl.optional(),
  status: applicationStatusSchema.default('draft'),
  resumeId: z.preprocess(emptyToNull, z.string().max(100).nullable())
    .optional(),
  appliedAt: optionalDate.optional(),
  followUpAt: optionalDate.optional(),
  notes: z.string().max(5_000).optional()
});

export type TrackApplicationInput = z.infer<
  typeof trackApplicationInputSchema
>;

export const updateTrackedApplicationInputSchema = z.object({
  applicationId: z.string().min(1).max(100),
  jobTitle: z.string().trim().min(1, 'Add the job title').max(200).optional(),
  company: z.preprocess(emptyToNull, z.string().trim().max(200).nullable())
    .optional(),
  sourceUrl: optionalUrl.optional(),
  status: applicationStatusSchema.optional(),
  resumeId: z.preprocess(emptyToNull, z.string().max(100).nullable())
    .optional(),
  appliedAt: optionalDate.optional(),
  followUpAt: optionalDate.optional(),
  notes: z.string().max(5_000).optional()
});

export type UpdateTrackedApplicationInput = z.infer<
  typeof updateTrackedApplicationInputSchema
>;
