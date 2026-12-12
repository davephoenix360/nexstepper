import { beforeEach, describe, expect, it, vi } from 'vitest';

const setOptOut = vi.fn();
vi.mock('@/lib/email/lifecycle/queries', () => ({
  setLifecycleEmailsOptOut: (...args: unknown[]) => setOptOut(...args)
}));

import { lifecycleEmailPlugin } from '@/lib/email/lifecycle/auth-plugin';
import { createUnsubscribeToken } from '@/lib/email/lifecycle/unsubscribe-token';
import { UNSUBSCRIBE_ENDPOINT, UNSUBSCRIBE_PATH, UNSUBSCRIBED_PAGE } from '@/lib/email/lifecycle/run';
import { existsSync } from 'node:fs';
import path from 'node:path';

const SECRET = 'plugin-test-secret';

type Endpoint = ((ctx: { query: Record<string, string> }) => Promise<unknown>) & { path: string };

function endpoint(): Endpoint {
  return lifecycleEmailPlugin().endpoints!.lifecycleEmailUnsubscribe as unknown as Endpoint;
}

async function call(token?: string): Promise<{ status?: number; location?: string | null }> {
  try {
    await endpoint()({ query: token === undefined ? {} : { token } });
    return {};
  } catch (err) {
    const e = err as { statusCode?: number; status?: string; headers?: Headers };
    return { status: e.statusCode, location: e.headers?.get('location') ?? null };
  }
}

describe('lifecycle unsubscribe endpoint', () => {
  beforeEach(() => {
    setOptOut.mockReset();
    process.env.BETTER_AUTH_SECRET = SECRET;
  });

  it('lives under Better Auth at the path the emails link to', () => {
    expect(endpoint().path).toBe(UNSUBSCRIBE_ENDPOINT);
    expect(UNSUBSCRIBE_PATH).toBe('/api/auth/lifecycle-email/unsubscribe');
  });

  it('opts the user out and redirects to the confirmation page', async () => {
    const res = await call(createUnsubscribeToken('u1', SECRET));
    expect(setOptOut).toHaveBeenCalledWith('u1', true);
    expect(res.status).toBe(302);
    expect(res.location).toBe(UNSUBSCRIBED_PAGE);
  });

  it('changes nothing for a bad token and says so', async () => {
    for (const t of [undefined, 'garbage', createUnsubscribeToken('u1', 'wrong')]) {
      const res = await call(t);
      expect(res.location).toBe(`${UNSUBSCRIBED_PAGE}?status=invalid`);
    }
    expect(setOptOut).not.toHaveBeenCalled();
  });

  it('redirects to a page that exists', () => {
    const page = path.resolve(__dirname, '../../../../app/(legal)', `.${UNSUBSCRIBED_PAGE}`, 'page.tsx');
    expect(existsSync(page)).toBe(true);
  });
});
