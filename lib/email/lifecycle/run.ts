import { decideLifecycleEmail, type LifecycleUserSnapshot, type SkipReason } from './decide';
import { planLifecycleDelivery, type DeliveryEnv } from './delivery';
import { buildLifecycleEmail, type LifecycleEmailKind } from './templates';
import { createUnsubscribeToken } from './unsubscribe-token';

/**
 * One lifecycle step: load state → decide → render → deliver.
 *
 * Every dependency is injected so the whole step is testable without a
 * database, Resend, or env. `lib/inngest/lifecycle.ts` wires the real
 * ones in.
 */

export type SendFn = (input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  idempotencyKey: string;
}) => Promise<{ error?: { message: string } | null } | unknown>;

export type LifecycleStepDeps = {
  loadSnapshot: (userId: string) => Promise<LifecycleUserSnapshot>;
  send: SendFn;
  log: (message: string) => void;
  env: DeliveryEnv;
  unsubscribeSecret: string;
  /** Builds an absolute URL on this site, e.g. `absoluteUrl`. */
  absoluteUrl: (path: string) => string;
};

export type LifecycleStepResult =
  | { status: 'sent'; kind: LifecycleEmailKind }
  | { status: 'logged'; kind: LifecycleEmailKind; reason: string }
  | { status: 'skipped'; kind: LifecycleEmailKind; reason: SkipReason | 'mode-off' };

/** Where each email's button goes. */
const CTA_PATH: Record<LifecycleEmailKind, string> = {
  welcome: '/dashboard/resumes',
  'no-resume': '/dashboard/resumes',
  'no-score': '/dashboard/resumes'
};

/** Path of the unsubscribe endpoint inside Better Auth (see auth-plugin.ts). */
export const UNSUBSCRIBE_ENDPOINT = '/lifecycle-email/unsubscribe';
/** Better Auth is mounted at /api/auth (app/api/auth/[...all]/route.ts). */
export const UNSUBSCRIBE_PATH = `/api/auth${UNSUBSCRIBE_ENDPOINT}`;
/** Static page the endpoint redirects to. */
export const UNSUBSCRIBED_PAGE = '/email-unsubscribed';

export async function runLifecycleStep(
  kind: LifecycleEmailKind,
  userId: string,
  deps: LifecycleStepDeps
): Promise<LifecycleStepResult> {
  const snapshot = await deps.loadSnapshot(userId);
  const decision = decideLifecycleEmail(kind, snapshot);
  if (!decision.send || !snapshot.user) {
    return {
      status: 'skipped',
      kind,
      reason: decision.send ? 'user-deleted' : decision.reason
    };
  }

  const { user } = snapshot;
  const plan = planLifecycleDelivery(user.email, deps.env);
  if (plan.action === 'skip') {
    return { status: 'skipped', kind, reason: plan.reason };
  }

  const token = createUnsubscribeToken(user.id, deps.unsubscribeSecret);
  const unsubscribeUrl = deps.absoluteUrl(
    `${UNSUBSCRIBE_PATH}?token=${encodeURIComponent(token)}`
  );
  const email = buildLifecycleEmail(kind, {
    name: user.name,
    ctaUrl: deps.absoluteUrl(CTA_PATH[kind]),
    unsubscribeUrl
  });

  if (plan.action === 'log') {
    // No address or token in logs: the user id is enough to find it.
    deps.log(
      `[lifecycle-email] ${plan.reason}: would send "${email.subject}" (${kind}) to user ${user.id}`
    );
    return { status: 'logged', kind, reason: plan.reason };
  }

  const result = await deps.send({
    to: plan.to,
    subject: plan.subjectPrefix + email.subject,
    html: email.html,
    text: email.text,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` },
    idempotencyKey: `lifecycle:${kind}:${user.id}`
  });

  // Resend reports API failures in the return value, not by throwing.
  // Throw so Inngest retries the step.
  const error =
    result && typeof result === 'object' && 'error' in result
      ? (result as { error?: { message: string } | null }).error
      : null;
  if (error) {
    throw new Error(`[lifecycle-email] Resend rejected ${kind}: ${error.message}`);
  }

  return { status: 'sent', kind };
}
