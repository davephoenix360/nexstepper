import { eventType } from 'inngest';
import { z } from 'zod';

/**
 * Typed Inngest events. Kept free of app imports so both the sender
 * (`lib/auth.ts`) and the functions can import it without a cycle.
 *
 * Payloads carry ids only, never an email address or name: Inngest
 * stores event payloads, and the function re-reads the user from our
 * database at send time anyway.
 */
export const userSignedUp = eventType('app/user.signed-up', {
  schema: z.object({ userId: z.string().min(1) })
});
