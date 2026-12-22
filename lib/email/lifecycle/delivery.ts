/**
 * Delivery mode for lifecycle email — the safety switch.
 *
 * `LIFECYCLE_EMAILS_MODE`:
 *   - unset / `log` (default) → nothing is sent; the email is logged.
 *     This is the state after merge until someone turns it on, so
 *     deploying the code never emails anyone by itself.
 *   - `send` → real sends via Resend.
 *   - `off` → skipped silently.
 *
 * `LIFECYCLE_EMAILS_REDIRECT_TO`: when set, EVERY lifecycle email is
 * delivered to this address instead of the user's (subject prefixed
 * with the intended recipient). Use it to test locally against your
 * own inbox.
 *
 * Guard: outside production (`NODE_ENV !== 'production'`), `send` is
 * only honoured together with a redirect address. A local database
 * copy can hold real users' addresses, and "I was testing" is not a
 * defence for emailing them.
 */

export type LifecycleDeliveryPlan =
  | { action: 'skip'; reason: 'mode-off' }
  | { action: 'log'; reason: 'mode-log' | 'dev-without-redirect' }
  | { action: 'send'; to: string; subjectPrefix: string };

export type DeliveryEnv = {
  LIFECYCLE_EMAILS_MODE?: string;
  LIFECYCLE_EMAILS_REDIRECT_TO?: string;
  NODE_ENV?: string;
};

export function planLifecycleDelivery(
  recipient: string,
  env: DeliveryEnv
): LifecycleDeliveryPlan {
  const mode = (env.LIFECYCLE_EMAILS_MODE ?? 'log').trim().toLowerCase();
  if (mode === 'off') return { action: 'skip', reason: 'mode-off' };
  if (mode !== 'send') return { action: 'log', reason: 'mode-log' };

  const redirect = env.LIFECYCLE_EMAILS_REDIRECT_TO?.trim();
  if (redirect) {
    return {
      action: 'send',
      to: redirect,
      subjectPrefix: `[test → ${recipient}] `
    };
  }
  if (env.NODE_ENV !== 'production') {
    return { action: 'log', reason: 'dev-without-redirect' };
  }
  return { action: 'send', to: recipient, subjectPrefix: '' };
}
