/**
 * "Is this signup obviously junk?" — a deliberately conservative guard
 * so lifecycle emails don't go to bot accounts.
 *
 * Context (Dec 2026): ~130 bot accounts were created before Turnstile
 * guarded sign-up. They used Gmail "dot trick" addresses
 * (`a.b.cd.ef.g@gmail.com` — Gmail ignores dots, so one inbox yields
 * thousands of "different" addresses) and random-letter names. Mailing
 * them costs Resend quota (Free tier: 100/day) and sender reputation,
 * because those inboxes never open anything.
 *
 * The rule is: a false NEGATIVE (a bot gets an email) costs one email;
 * a false POSITIVE (a real person never gets their welcome) costs a
 * user. So each signal here is one a real person almost never trips.
 * When in doubt, return `false`.
 *
 * Pure: no env, no DB. Existing accounts never receive lifecycle email
 * anyway (the sequence only starts on a NEW signup), so this only
 * matters for bots that get past Turnstile.
 */

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * Three or more dots in a Gmail local part. "first.last" (1 dot) and
 * "first.m.last" (2) are common real patterns; 3+ is almost exclusively
 * the dot trick.
 */
const MAX_REAL_GMAIL_DOTS = 2;

export type JunkSignupInput = {
  email: string;
  name: string | null | undefined;
};

export type JunkVerdict = { junk: false } | { junk: true; reason: string };

export function classifySignup({ email, name }: JunkSignupInput): JunkVerdict {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) {
    return { junk: true, reason: 'malformed-email' };
  }
  const domain = email.slice(at + 1).toLowerCase();
  const local = email.slice(0, at).split('+')[0] ?? '';

  if (GMAIL_DOMAINS.has(domain)) {
    const dots = (local.match(/\./g) ?? []).length;
    if (dots > MAX_REAL_GMAIL_DOTS) {
      return { junk: true, reason: 'gmail-dot-trick' };
    }
  }

  if (name && looksLikeRandomName(name)) {
    return { junk: true, reason: 'random-name' };
  }

  return { junk: false };
}

export function isLikelyJunkSignup(input: JunkSignupInput): boolean {
  return classifySignup(input).junk;
}

/**
 * A single token of 10+ letters with case flips in the middle, e.g.
 * "kHgTrEwQpL". Real names have spaces, or one leading capital
 * ("Christopher"), or a small number of internal capitals
 * ("McDonald", "DeAndre") — those stay under the threshold.
 */
function looksLikeRandomName(raw: string): boolean {
  const name = raw.trim();
  if (name.length < 10 || /\s/.test(name) || !/^[A-Za-z]+$/.test(name)) {
    return false;
  }
  const internalCapitals = (name.slice(1).match(/[A-Z]/g) ?? []).length;
  return internalCapitals >= 3;
}
