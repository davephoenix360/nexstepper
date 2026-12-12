import { describe, expect, it } from 'vitest';

import { planLifecycleDelivery } from '@/lib/email/lifecycle/delivery';

const TO = 'jane@example.com';

describe('planLifecycleDelivery', () => {
  it('defaults to logging when the mode is unset (merge never emails anyone)', () => {
    expect(planLifecycleDelivery(TO, { NODE_ENV: 'production' })).toEqual({ action: 'log', reason: 'mode-log' });
  });

  it('treats unknown modes as log', () => {
    expect(planLifecycleDelivery(TO, { LIFECYCLE_EMAILS_MODE: 'yes', NODE_ENV: 'production' }).action).toBe('log');
  });

  it('skips when off', () => {
    expect(planLifecycleDelivery(TO, { LIFECYCLE_EMAILS_MODE: 'off' })).toEqual({ action: 'skip', reason: 'mode-off' });
  });

  it('sends to the real recipient only in production', () => {
    expect(planLifecycleDelivery(TO, { LIFECYCLE_EMAILS_MODE: 'send', NODE_ENV: 'production' })).toEqual({ action: 'send', to: TO, subjectPrefix: '' });
  });

  it.each(['development', 'test', undefined])('refuses real recipients outside production (%s)', (NODE_ENV) => {
    expect(planLifecycleDelivery(TO, { LIFECYCLE_EMAILS_MODE: 'send', NODE_ENV })).toEqual({ action: 'log', reason: 'dev-without-redirect' });
  });

  it('redirects every send when a redirect address is set, in any env', () => {
    for (const NODE_ENV of ['development', 'production']) {
      const plan = planLifecycleDelivery(TO, { LIFECYCLE_EMAILS_MODE: 'SEND', LIFECYCLE_EMAILS_REDIRECT_TO: ' me@test.dev ', NODE_ENV });
      expect(plan).toEqual({ action: 'send', to: 'me@test.dev', subjectPrefix: `[test → ${TO}] ` });
    }
  });
});
