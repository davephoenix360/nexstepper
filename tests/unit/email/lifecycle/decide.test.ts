import { describe, expect, it } from 'vitest';

import { decideLifecycleEmail, type LifecycleUserSnapshot } from '@/lib/email/lifecycle/decide';

function snap(over: Partial<LifecycleUserSnapshot> = {}, user: Partial<NonNullable<LifecycleUserSnapshot['user']>> = {}): LifecycleUserSnapshot {
  return {
    user: { id: 'u1', email: 'jane.doe@gmail.com', name: 'Jane Doe', lifecycleEmailsOptOut: false, ...user },
    masterResumeCount: 0,
    scoredVariantCount: 0,
    ...over
  };
}

describe('decideLifecycleEmail', () => {
  it('sends the welcome to a fresh real user', () => {
    expect(decideLifecycleEmail('welcome', snap())).toEqual({ send: true });
  });

  it.each(['welcome', 'no-resume', 'no-score'] as const)('%s: skips deleted, opted-out and junk users', (kind) => {
    expect(decideLifecycleEmail(kind, { ...snap(), user: null })).toEqual({ send: false, reason: 'user-deleted' });
    expect(decideLifecycleEmail(kind, snap({}, { lifecycleEmailsOptOut: true }))).toEqual({ send: false, reason: 'opted-out' });
    expect(decideLifecycleEmail(kind, snap({}, { email: 'a.b.c.d@gmail.com' }))).toEqual({ send: false, reason: 'junk-signup' });
  });

  it('no-resume: only when they still have no master resume', () => {
    expect(decideLifecycleEmail('no-resume', snap())).toEqual({ send: true });
    expect(decideLifecycleEmail('no-resume', snap({ masterResumeCount: 1 }))).toEqual({ send: false, reason: 'already-has-resume' });
  });

  it('no-score: only with a resume and no scored variant', () => {
    expect(decideLifecycleEmail('no-score', snap({ masterResumeCount: 1 }))).toEqual({ send: true });
    expect(decideLifecycleEmail('no-score', snap({ masterResumeCount: 1, scoredVariantCount: 2 }))).toEqual({ send: false, reason: 'already-scored' });
    expect(decideLifecycleEmail('no-score', snap())).toEqual({ send: false, reason: 'no-resume-yet' });
  });
});
