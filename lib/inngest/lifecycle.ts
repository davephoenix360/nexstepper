import 'server-only';

import { absoluteUrl } from '@/lib/site';
import { sendEmail } from '@/lib/email/resend';
import { loadLifecycleSnapshot } from '@/lib/email/lifecycle/queries';
import { runLifecycleStep, type LifecycleStepDeps } from '@/lib/email/lifecycle/run';
import { trackServer } from '@/lib/posthog/server';

import { inngest } from './client';
import { userSignedUp } from './events';

/**
 * Activation sequence, started once per new signup:
 *
 *   t+0   welcome     — always (unless junk / opted out)
 *   t+1d  no-resume   — only if they still have no master resume
 *   t+3d  no-score    — only if they have a resume but no scored variant
 *
 * Each step re-reads the user's state when it runs, so the nudges stop
 * as soon as the user does the thing. Deleted users are skipped.
 *
 * Safety: nothing is actually sent unless LIFECYCLE_EMAILS_MODE=send
 * (see lib/email/lifecycle/delivery.ts).
 */

function deps(): LifecycleStepDeps {
  return {
    loadSnapshot: loadLifecycleSnapshot,
    send: (input) => sendEmail(input),
    log: (m) => console.info(m),
    env: {
      LIFECYCLE_EMAILS_MODE: process.env.LIFECYCLE_EMAILS_MODE,
      LIFECYCLE_EMAILS_REDIRECT_TO: process.env.LIFECYCLE_EMAILS_REDIRECT_TO,
      NODE_ENV: process.env.NODE_ENV
    },
    unsubscribeSecret: process.env.BETTER_AUTH_SECRET ?? '',
    absoluteUrl
  };
}

export const lifecycleOnboarding = inngest.createFunction(
  {
    id: 'lifecycle-onboarding',
    triggers: [userSignedUp],
    // One sequence per user, even if the event is ever sent twice.
    idempotency: 'event.data.userId'
  },
  async ({ event, step }) => {
    const { userId } = event.data;

    const run = async (kind: 'welcome' | 'no-resume' | 'no-score') => {
      const result = await runLifecycleStep(kind, userId, deps());
      trackServer(userId, 'lifecycle_email', {
        kind,
        status: result.status,
        reason: 'reason' in result ? result.reason : undefined
      });
      return result;
    };

    const welcome = await step.run('send-welcome', () => run('welcome'));

    await step.sleep('wait-1d', '1d');
    const noResume = await step.run('nudge-no-resume', () => run('no-resume'));

    await step.sleep('wait-2d-more', '2d');
    const noScore = await step.run('nudge-no-score', () => run('no-score'));

    return { welcome, noResume, noScore };
  }
);
