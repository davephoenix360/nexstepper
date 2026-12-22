import { describe, expect, it, vi } from 'vitest';

import type { LifecycleUserSnapshot } from '@/lib/email/lifecycle/decide';
import { runLifecycleStep, UNSUBSCRIBE_PATH, type LifecycleStepDeps } from '@/lib/email/lifecycle/run';
import { verifyUnsubscribeToken } from '@/lib/email/lifecycle/unsubscribe-token';

const SECRET = 'secret';
const REAL: LifecycleUserSnapshot = {
  user: { id: 'u1', email: 'jane@example.com', name: 'Jane', lifecycleEmailsOptOut: false },
  masterResumeCount: 0,
  scoredVariantCount: 0
};

function deps(over: Partial<LifecycleStepDeps> = {}) {
  const send = vi.fn().mockResolvedValue({ data: { id: 'e1' }, error: null });
  const log = vi.fn();
  const d: LifecycleStepDeps = {
    loadSnapshot: vi.fn().mockResolvedValue(REAL),
    send,
    log,
    env: { LIFECYCLE_EMAILS_MODE: 'send', NODE_ENV: 'production' },
    unsubscribeSecret: SECRET,
    absoluteUrl: (p) => `https://site.test${p}`,
    ...over
  };
  return { d, send, log };
}

describe('runLifecycleStep', () => {
  it('sends with a working unsubscribe link, header and idempotency key', async () => {
    const { d, send } = deps();
    await expect(runLifecycleStep('welcome', 'u1', d)).resolves.toEqual({ status: 'sent', kind: 'welcome' });
    expect(send).toHaveBeenCalledTimes(1);
    const arg = send.mock.calls[0]![0];
    expect(arg.to).toBe('jane@example.com');
    expect(arg.idempotencyKey).toBe('lifecycle:welcome:u1');

    const m = /^<(.+)>$/.exec(arg.headers['List-Unsubscribe'])!;
    const url = new URL(m[1]!);
    expect(url.origin + url.pathname).toBe(`https://site.test${UNSUBSCRIBE_PATH}`);
    expect(verifyUnsubscribeToken(url.searchParams.get('token'), SECRET)).toBe('u1');
    expect(arg.html).toContain(m[1]!.replace(/&/g, '&amp;'));
  });

  it('logs instead of sending in the default mode, without the address', async () => {
    const { d, send, log } = deps({ env: { NODE_ENV: 'production' } });
    await expect(runLifecycleStep('welcome', 'u1', d)).resolves.toMatchObject({ status: 'logged' });
    expect(send).not.toHaveBeenCalled();
    expect(log.mock.calls[0]![0]).not.toContain('jane@example.com');
  });

  it('never sends to a real address in development', async () => {
    const { d, send } = deps({ env: { LIFECYCLE_EMAILS_MODE: 'send', NODE_ENV: 'development' } });
    await runLifecycleStep('welcome', 'u1', d);
    expect(send).not.toHaveBeenCalled();
  });

  it('skips without rendering when the decision says no', async () => {
    const { d, send } = deps({ loadSnapshot: vi.fn().mockResolvedValue({ ...REAL, masterResumeCount: 1 }) });
    await expect(runLifecycleStep('no-resume', 'u1', d)).resolves.toEqual({ status: 'skipped', kind: 'no-resume', reason: 'already-has-resume' });
    expect(send).not.toHaveBeenCalled();
  });

  it('throws when Resend reports an error so Inngest retries', async () => {
    const { d } = deps({ send: vi.fn().mockResolvedValue({ data: null, error: { message: 'rate limited' } }) });
    await expect(runLifecycleStep('welcome', 'u1', d)).rejects.toThrow(/rate limited/);
  });
});
