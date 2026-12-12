/**
 * Cover letter server actions.
 * Plan: docs/plans/cover-letters.md
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetSession = vi.fn();
const mockGetResume = vi.fn();
const mockGetCoverLetter = vi.fn();
const mockUpsert = vi.fn();
const mockGenerate = vi.fn();
const mockTrack = vi.fn();

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: (...a: unknown[]) => mockGetSession(...a) } }
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/db/queries', () => ({
  getResume: (...a: unknown[]) => mockGetResume(...a),
  getCoverLetter: (...a: unknown[]) => mockGetCoverLetter(...a),
  upsertCoverLetter: (...a: unknown[]) => mockUpsert(...a)
}));
vi.mock('@/lib/cover-letter/generate', () => ({
  generateCoverLetter: (...a: unknown[]) => mockGenerate(...a)
}));
vi.mock('@/lib/chat/first-session-analysis', () => ({
  hashJobDescription: (s: string) => `hash:${s.length}`
}));
vi.mock('@/lib/posthog/server', () => ({
  trackServer: (...a: unknown[]) => mockTrack(...a)
}));

import {
  generateCoverLetterAction,
  saveCoverLetterAction
} from '@/app/(dashboard)/dashboard/resumes/[id]/cover-letter/actions';

const variant = (description = 'A real job description') => ({
  resume: { id: 'r1', isMaster: false },
  data: { jobContext: { description, title: 'Engineer', company: 'Acme' } }
});

const row = (body: string) => ({
  body,
  generatedAt: new Date('2026-12-12T10:00:00Z'),
  updatedAt: new Date('2026-12-12T10:00:00Z')
});

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSession.mockResolvedValue({ user: { id: 'u1' } });
  mockGetResume.mockResolvedValue(variant());
  mockGetCoverLetter.mockResolvedValue(null);
  mockUpsert.mockImplementation(async ({ body }: { body: string }) => row(body));
  mockGenerate.mockResolvedValue({ ok: true, body: 'Dear team,\n\nHi.', modelUsed: 'm' });
});

describe('saveCoverLetterAction', () => {
  it('requires a session', async () => {
    mockGetSession.mockResolvedValueOnce(null);
    expect(await saveCoverLetterAction({ resumeId: 'r1', body: 'x' })).toEqual({
      ok: false,
      error: 'Not signed in'
    });
  });

  it('refuses a resume the user does not own', async () => {
    mockGetResume.mockResolvedValueOnce(null);
    const res = await saveCoverLetterAction({ resumeId: 'r1', body: 'x' });
    expect(res).toEqual({ ok: false, error: 'Resume not found' });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('refuses a master resume', async () => {
    mockGetResume.mockResolvedValueOnce({ resume: { id: 'r1', isMaster: true }, data: {} });
    const res = await saveCoverLetterAction({ resumeId: 'r1', body: 'x' });
    expect(res.ok).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('saves without marking the letter as generated', async () => {
    const res = await saveCoverLetterAction({ resumeId: 'r1', body: 'Edited' });
    expect(res.ok).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith({ resumeId: 'r1', userId: 'u1', body: 'Edited' });
  });
});

describe('generateCoverLetterAction', () => {
  it('asks for a job description first when the variant has none', async () => {
    mockGetResume.mockResolvedValueOnce(variant('  '));
    const res = await generateCoverLetterAction({ resumeId: 'r1' });
    expect(res.ok).toBe(false);
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('enforces the per-letter cooldown', async () => {
    mockGetCoverLetter.mockResolvedValueOnce({ generatedAt: new Date() });
    const res = await generateCoverLetterAction({ resumeId: 'r1' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/more second/);
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('generates, saves with the JD hash, and tracks the event', async () => {
    const res = await generateCoverLetterAction({ resumeId: 'r1' });
    expect(res).toMatchObject({ ok: true, body: 'Dear team,\n\nHi.' });
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        jobDescription: 'A real job description',
        jobTitle: 'Engineer',
        company: 'Acme',
        instructions: '',
        currentBody: ''
      })
    );
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ generated: { jdHash: 'hash:22' } })
    );
    expect(mockTrack).toHaveBeenCalledWith(
      'u1',
      'cover_letter_generated',
      expect.objectContaining({ resumeId: 'r1', mode: 'fresh' })
    );
  });

  it('passes the note and draft through for a revision', async () => {
    await generateCoverLetterAction({
      resumeId: 'r1',
      instructions: 'Shorter',
      currentBody: 'Old draft'
    });
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: 'Shorter', currentBody: 'Old draft' })
    );
    expect(mockTrack).toHaveBeenCalledWith(
      'u1',
      'cover_letter_generated',
      expect.objectContaining({ mode: 'revise' })
    );
  });

  it('shows a friendly message on an AI failure and saves nothing', async () => {
    mockGenerate.mockResolvedValueOnce({ ok: false, code: 'ai_failure', error: '503 upstream' });
    const res = await generateCoverLetterAction({ resumeId: 'r1' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).not.toContain('503');
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});
