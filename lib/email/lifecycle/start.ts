import 'server-only';

import { inngest } from '@/lib/inngest/client';
import { userSignedUp } from '@/lib/inngest/events';

/**
 * Fire the `app/user.signed-up` event. Swallows every error: a missing
 * INNGEST_EVENT_KEY, a stopped local dev server or an Inngest outage
 * must never break sign-up. The cost of a lost event is one user who
 * doesn't get the welcome email.
 */
export async function startLifecycleSequence(userId: string): Promise<void> {
  try {
    await inngest.send(userSignedUp.create({ userId }));
  } catch (err) {
    console.warn(
      `[lifecycle-email] could not start sequence for user ${userId}:`,
      err instanceof Error ? err.message : err
    );
  }
}
