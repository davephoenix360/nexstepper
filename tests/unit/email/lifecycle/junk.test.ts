import { describe, expect, it } from 'vitest';

import { classifySignup, isLikelyJunkSignup } from '@/lib/email/lifecycle/junk';

describe('classifySignup', () => {
  it.each([
    ['jane.doe@gmail.com', 'Jane Doe'],
    ['jane.m.doe@gmail.com', 'Jane Doe'],
    ['jane.m.doe+jobs@gmail.com', 'Jane'],
    ['a.b.c.d.e@company.com', 'Ann Lee'], // dots only matter on Gmail
    ['someone@outlook.com', 'Christopher'],
    ['x@y.io', 'McDonald'],
    ['x@y.io', 'DeAndre'],
    ['x@y.io', 'MacKenzieO'], // 2 internal capitals
    ['x@y.io', null]
  ])('treats %s / %s as real', (email, name) => {
    expect(isLikelyJunkSignup({ email, name })).toBe(false);
  });

  it('flags the Gmail dot trick (3+ dots)', () => {
    expect(classifySignup({ email: 'j.a.n.e@gmail.com', name: 'Jane' })).toEqual({
      junk: true,
      reason: 'gmail-dot-trick'
    });
    expect(isLikelyJunkSignup({ email: 'ab.cd.ef.gh@googlemail.com', name: 'X' })).toBe(true);
  });

  it('ignores dots after a + tag', () => {
    expect(isLikelyJunkSignup({ email: 'jane+a.b.c.d@gmail.com', name: 'Jane' })).toBe(false);
  });

  it('flags random-case single-token names', () => {
    expect(classifySignup({ email: 'x@y.io', name: 'kHgTrEwQpL' })).toEqual({
      junk: true,
      reason: 'random-name'
    });
  });

  it('flags malformed emails', () => {
    expect(isLikelyJunkSignup({ email: 'nope', name: 'A' })).toBe(true);
    expect(isLikelyJunkSignup({ email: '@x.com', name: 'A' })).toBe(true);
  });
});
