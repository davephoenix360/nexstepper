import { classifySignup } from './junk';
import type { LifecycleEmailKind } from './templates';

/**
 * The one place that decides whether a lifecycle email goes out.
 *
 * Pure: the Inngest function loads a snapshot of the user's state at
 * the moment the step runs (not at signup), then asks this function.
 * Re-reading at send time is the point — a user who imported a resume
 * an hour after signing up must NOT get the "you haven't added a
 * resume" nudge the next day.
 */

export type LifecycleUserSnapshot = {
  user: {
    id: string;
    email: string;
    name: string | null;
    lifecycleEmailsOptOut: boolean;
  } | null;
  /** Master resumes the user owns. */
  masterResumeCount: number;
  /** Tailored variants with a match score (i.e. the user saw an ATS score). */
  scoredVariantCount: number;
};

export type LifecycleDecision =
  | { send: true }
  | { send: false; reason: SkipReason };

export type SkipReason =
  | 'user-deleted'
  | 'opted-out'
  | 'junk-signup'
  | 'already-has-resume'
  | 'no-resume-yet'
  | 'already-scored';

export function decideLifecycleEmail(
  kind: LifecycleEmailKind,
  snapshot: LifecycleUserSnapshot
): LifecycleDecision {
  const { user } = snapshot;
  if (!user) return { send: false, reason: 'user-deleted' };
  if (user.lifecycleEmailsOptOut) return { send: false, reason: 'opted-out' };
  if (classifySignup({ email: user.email, name: user.name }).junk) {
    return { send: false, reason: 'junk-signup' };
  }

  switch (kind) {
    case 'welcome':
      return { send: true };
    case 'no-resume':
      return snapshot.masterResumeCount > 0
        ? { send: false, reason: 'already-has-resume' }
        : { send: true };
    case 'no-score':
      // Only nudge toward scoring once they have something to score.
      // Someone with no resume by day 3 already got the day-1 nudge;
      // a second "you haven't…" email is nagging.
      if (snapshot.masterResumeCount === 0) {
        return { send: false, reason: 'no-resume-yet' };
      }
      return snapshot.scoredVariantCount > 0
        ? { send: false, reason: 'already-scored' }
        : { send: true };
  }
}
