import { describe, expect, it } from 'vitest';

import {
  createUnsubscribeToken,
  verifyUnsubscribeToken
} from '@/lib/email/lifecycle/unsubscribe-token';

const SECRET = 'test-secret-please-ignore';

describe('unsubscribe token', () => {
  it('round-trips the user id', () => {
    const t = createUnsubscribeToken('user-123', SECRET);
    expect(verifyUnsubscribeToken(t, SECRET)).toBe('user-123');
  });

  it('handles ids that contain dots', () => {
    const t = createUnsubscribeToken('a.b.c', SECRET);
    expect(verifyUnsubscribeToken(t, SECRET)).toBe('a.b.c');
  });

  it('rejects a token for another user (swapped id)', () => {
    const t = createUnsubscribeToken('user-123', SECRET);
    const forged = 'user-456' + t.slice(t.lastIndexOf('.'));
    expect(verifyUnsubscribeToken(forged, SECRET)).toBeNull();
  });

  it('rejects a token signed with another secret', () => {
    const t = createUnsubscribeToken('user-123', 'other');
    expect(verifyUnsubscribeToken(t, SECRET)).toBeNull();
  });

  it.each([undefined, null, '', 'nodot', '.mac', 'id.', 'x'.repeat(600)])(
    'rejects malformed input %#',
    (t) => {
      expect(verifyUnsubscribeToken(t as string, SECRET)).toBeNull();
    }
  );

  it('rejects everything when the secret is empty', () => {
    const t = createUnsubscribeToken('user-123', SECRET);
    expect(verifyUnsubscribeToken(t, '')).toBeNull();
    expect(() => createUnsubscribeToken('user-123', '')).toThrow();
  });
});
