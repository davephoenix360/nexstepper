import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetSession = vi.fn();
const mockCreate = vi.fn();
const mockUpdate = vi.fn();
const mockOwns = vi.fn();
const mockTrack = vi.fn();
const mockRevalidate = vi.fn();

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: (...a: unknown[]) => mockGetSession(...a) } }
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({
  revalidatePath: (...a: unknown[]) => mockRevalidate(...a)
}));
vi.mock('@/lib/db/queries', () => ({
  createApplication: (...a: unknown[]) => mockCreate(...a),
  updateApplication: (...a: unknown[]) => mockUpdate(...a),
  deleteApplication: vi.fn(),
  resumeBelongsToUser: (...a: unknown[]) => mockOwns(...a)
}));
vi.mock('@/lib/jd-parser', async () => {
  const schema = await import('@/lib/jd-parser/schema');
  return { ...schema, parseJd: vi.fn() };
});
vi.mock('@/lib/posthog/server', () => ({
  trackServer: (...a: unknown[]) => mockTrack(...a)
}));

import {
  trackApplicationAction,
  updateTrackedApplicationAction
} from '@/app/(dashboard)/dashboard/applications/actions';

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockCreate.mockResolvedValue({ id: 'app-1' });
  mockUpdate.mockResolvedValue(true);
  mockOwns.mockResolvedValue(true);
});

describe('trackApplicationAction', () => {
  it('requires a session', async () => {
    mockGetSession.mockResolvedValueOnce(null);
    expect(await trackApplicationAction({ jobTitle: 'x' })).toEqual({
      ok: false,
      error: 'Not signed in'
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('returns field errors for bad input', async () => {
    const r = await trackApplicationAction({ jobTitle: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors?.jobTitle).toBeTruthy();
  });

  it('creates a saved job without calling the JD parser', async () => {
    const r = await trackApplicationAction({ jobTitle: 'Engineer', company: 'Acme' });
    expect(r).toEqual({ ok: true, data: { id: 'app-1' } });
    const [userId, input] = mockCreate.mock.calls[0];
    expect(userId).toBe('user-1');
    expect(input).toMatchObject({
      jobTitle: 'Engineer',
      company: 'Acme',
      jdText: '',
      jdParsed: null,
      status: 'draft',
      appliedAt: null,
      followUpAt: null
    });
    expect(mockRevalidate).toHaveBeenCalledWith('/dashboard/applications');
  });

  it('stamps appliedAt and a one-week follow-up when added as applied', async () => {
    await trackApplicationAction({ jobTitle: 'Engineer', status: 'applied' });
    const input = mockCreate.mock.calls[0][1];
    expect(input.appliedAt).toBeInstanceOf(Date);
    const days =
      (input.followUpAt.getTime() - input.appliedAt.getTime()) / 86_400_000;
    expect(days).toBe(7);
  });

  it('refuses to link a resume the user does not own', async () => {
    mockOwns.mockResolvedValueOnce(false);
    const r = await trackApplicationAction({ jobTitle: 'x', resumeId: 'theirs' });
    expect(r).toEqual({ ok: false, error: 'Resume not found' });
    expect(mockOwns).toHaveBeenCalledWith('theirs', 'user-1');
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('updateTrackedApplicationAction', () => {
  it('passes only the fields that were sent', async () => {
    await updateTrackedApplicationAction({ applicationId: 'app-1', status: 'interviewing' });
    expect(mockUpdate).toHaveBeenCalledWith('app-1', 'user-1', { status: 'interviewing' });
    expect(mockTrack).toHaveBeenCalledWith(
      'user-1',
      'application_status_changed',
      { applicationId: 'app-1', status: 'interviewing' }
    );
  });

  it('clears the follow-up date with an empty value', async () => {
    await updateTrackedApplicationAction({ applicationId: 'app-1', followUpAt: '' });
    expect(mockUpdate).toHaveBeenCalledWith('app-1', 'user-1', { followUpAt: null });
  });

  it('reports a missing or foreign application', async () => {
    mockUpdate.mockResolvedValueOnce(false);
    expect(
      await updateTrackedApplicationAction({ applicationId: 'nope', notes: 'x' })
    ).toEqual({ ok: false, error: 'Application not found' });
  });

  it('checks ownership of a newly linked resume', async () => {
    mockOwns.mockResolvedValueOnce(false);
    const r = await updateTrackedApplicationAction({ applicationId: 'app-1', resumeId: 'r9' });
    expect(r).toEqual({ ok: false, error: 'Resume not found' });
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
