import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed, no-login unsubscribe tokens for lifecycle email.
 *
 * Token = `<userId>.<base64url(HMAC-SHA256(secret, "lifecycle-unsub:" + userId))>`
 *
 * - No expiry on purpose: an unsubscribe link in a months-old email
 *   must still work (CASL requires the mechanism to keep working for
 *   at least 60 days; "forever" is simpler and harmless).
 * - The only thing a token can do is turn lifecycle email OFF for one
 *   user. Leaking one lets a stranger stop that user's tips — nothing
 *   else — so a long-lived token is an acceptable trade.
 * - The secret is `BETTER_AUTH_SECRET`, already required in every
 *   environment, domain-separated by the "lifecycle-unsub:" prefix so
 *   the MAC can never be confused with anything Better Auth signs.
 *
 * Secret is a parameter so tests never read the environment.
 */

const PREFIX = 'lifecycle-unsub:';

function mac(secret: string, userId: string): string {
  return createHmac('sha256', secret)
    .update(PREFIX + userId, 'utf8')
    .digest()
    .toString('base64url');
}

export function createUnsubscribeToken(userId: string, secret: string): string {
  if (!userId) throw new Error('createUnsubscribeToken: userId is required');
  if (!secret) throw new Error('createUnsubscribeToken: secret is required');
  return `${userId}.${mac(secret, userId)}`;
}

/** Returns the user id the token was minted for, or null if it is not valid. */
export function verifyUnsubscribeToken(
  token: string | null | undefined,
  secret: string
): string | null {
  if (!token || !secret || token.length > 512) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;

  const userId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), 'utf8');
  const expected = Buffer.from(mac(secret, userId), 'utf8');
  if (given.length !== expected.length) return null;
  return timingSafeEqual(given, expected) ? userId : null;
}
