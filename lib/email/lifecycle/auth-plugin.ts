import 'server-only';

import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
import { z } from 'zod';

import { setLifecycleEmailsOptOut } from './queries';
import { UNSUBSCRIBE_ENDPOINT, UNSUBSCRIBED_PAGE } from './run';
import { verifyUnsubscribeToken } from './unsubscribe-token';

/**
 * One-click unsubscribe, served by the EXISTING Better Auth route
 * (`/api/auth/lifecycle-email/unsubscribe`) instead of a new API route.
 *
 * Why here: Vercel Hobby caps a deployment at 12 Serverless Functions
 * and the app has sat on that ceiling before (AGENTS.md principle 9).
 * A new `app/api/.../route.ts` is a new function; an endpoint on the
 * auth catch-all is not.
 *
 * GET with a signed token (no login needed — CASL wants an opt-out
 * that works without signing in), then redirect to the static
 * `/email-unsubscribed` page. An invalid token redirects there too,
 * with `?status=invalid`, so a mangled link still lands somewhere
 * readable rather than on a JSON error.
 */

export function lifecycleEmailPlugin(): BetterAuthPlugin {
  return {
    id: 'lifecycle-email',
    endpoints: {
      lifecycleEmailUnsubscribe: createAuthEndpoint(
        UNSUBSCRIBE_ENDPOINT,
        {
          method: 'GET',
          query: z.object({ token: z.string().max(512).optional() })
        },
        async (ctx) => {
          const secret = process.env.BETTER_AUTH_SECRET ?? '';
          const userId = verifyUnsubscribeToken(ctx.query?.token, secret);
          if (!userId) {
            throw ctx.redirect(`${UNSUBSCRIBED_PAGE}?status=invalid`);
          }
          // A deleted user is fine: there is nothing left to email.
          await setLifecycleEmailsOptOut(userId, true);
          throw ctx.redirect(UNSUBSCRIBED_PAGE);
        }
      )
    }
  };
}
