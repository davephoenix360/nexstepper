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
const mockGetSub = vi.fn();
const mockCountAi = vi.fn();

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: (...a: unknown[]) => mockGetSession(...a) } }
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/db/queries', () => ({
  getResume: (...a: unknown[]) => mockGetResume(...a),
  getCoverLetter: (...a: unknown[]) => mockGetCoverLetter(...a),
  upsertCoverLetter: (...a: unknown[]) => mockUpsert(...a),
  getSubscriptionByUserId: (...a: unknown[]) => mockGetSub(...a),
  countAiCoverLetters: (...a: unknown[]) => mockCountAi(...a)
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

import { defaultCoverLetterContent } from '@/lib/cover-letter/document';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';
import {
  generateCoverLetterAction,
  saveCoverLetterAction
} from '@/app/(dashboard)/dashboard/resumes/[id]/cover-letter/actions';

const variant = (description = 'A real job description') => ({
  resume: { id: 'r1', isMaster: false },
  data: {
    template: 'classic',
    sections: gallerySampleResumeData.sections,
    jobContext: { description, title: 'Engineer', company: 'Acme' }
  }
});

const content = (body = 'Edited') =>
  defaultCoverLetterContent({
    basics: gallerySampleResumeData.sections.basics,
    company: 'Acme',
    body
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
  mockGenerate.mockResolvedValue({
    ok: true,
    body: 'Dear team,\n\nHi.\n\nSincerely,\nAlex',
    modelUsed: 'm'
  });
  mockGetSub.mockResolvedValue({ plan: 'free', status: 'inactive' });
  mockCountAi.mockResolvedValue(0);
});

describe('generateCoverLetterAction plan gating', () => {
  const input = () => ({ resumeId: 'r1', instructions: '', content: content(''), todayLabel: 'December 12, 2026' });

  it('lets a Free user write their first AI letter', async () => {
    const res = await generateCoverLetterAction(input());
    expect(res.ok).toBe(true);
  });

  it('blocks a Free user over the allowance before calling the AI', async () => {
    mockCountAi.mockResolvedValue(1);
    const res = await generateCoverLetterAction(input());
    expect(res).toMatchObject({ ok: false, code: 'pro_required' });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('lets a Free user revise the letter they already generated', async () => {
    mockCountAi.mockResolvedValue(1);
    mockGetCoverLetter.mockResolvedValue({
      body: 'Old',
      generatedAt: new Date('2020-01-01T00:00:00Z')
    });
    const res = await generateCoverLetterAction(input());
    expect(res.ok).toBe(true);
  });

  it('treats a user with no subscription row as Free', async () => {
    mockGetSub.mockResolvedValue(null);
    mockCountAi.mockResolvedValue(1);
    const res = await generateCoverLetterAction(input());
    expect(res).toMatchObject({ ok: false, code: 'pro_required' });
  });

  it('never limits an active Pro user', async () => {
    mockGetSub.mockResolvedValue({ plan: 'pro', status: 'active' });
    mockCountAi.mockResolvedValue(40);
    const res = await generateCoverLetterAction(input());
    expect(res.ok).toBe(true);
    expect(mockCountAi).not.toHaveBeenCalled();
  });

  it('limits a past-due Pro user like Free', async () => {
    mockGetSub.mockResolvedValue({ plan: 'pro', status: 'past_due' });
    mockCountAi.mockResolvedValue(1);
    const res = await generateCoverLetterAction(input());
    expect(res).toMatchObject({ ok: false, code: 'pro_required' });
  });

  it('never gates saving a letter', async () => {
    mockCountAi.mockResolvedValue(9);
    const res = await saveCoverLetterAction({ resumeId: 'r1', content: content('My own words') });
    expect(res.ok).toBe(true);
  });
});

describe('saveCoverLetterAction', () => {
  it('requires a session', async () => {
    mockGetSession.mockResolvedValueOnce(null);
    expect(await saveCoverLetterAction({ resumeId: 'r1', content: content() })).toEqual({
      ok: false,
      error: 'Not signed in'
    });
  });

  it('refuses a resume the user does not own', async () => {
    mockGetResume.mockResolvedValueOnce(null);
    const res = await saveCoverLetterAction({ resumeId: 'r1', content: content() });
    expect(res).toEqual({ ok: false, error: 'Resume not found' });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('refuses a master resume', async () => {
    mockGetResume.mockResolvedValueOnce({ resume: { id: 'r1', isMaster: true }, data: {} });
    const res = await saveCoverLetterAction({ resumeId: 'r1', content: content() });
    expect(res.ok).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('rejects content that does not match the letter structure', async () => {
    const res = await saveCoverLetterAction({ resumeId: 'r1', content: { body: 'x' } });
    expect(res.ok).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('saves the structure plus a plain-text copy, without marking it generated', async () => {
    const c = content();
    const res = await saveCoverLetterAction({ resumeId: 'r1', content: c, todayLabel: 'Dec 12' });
    expect(res).toMatchObject({ ok: true, content: c });
    const arg = mockUpsert.mock.calls[0][0];
    expect(arg).toMatchObject({ resumeId: 'r1', userId: 'u1', content: c });
    expect(arg.generated).toBeUndefined();
    expect(arg.body).toContain('Dec 12');
    expect(arg.body).toContain('Edited');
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

  it('generates, splits greeting from body, saves with the JD hash, and tracks the event', async () => {
    const res = await generateCoverLetterAction({ resumeId: 'r1' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.content.greeting).toBe('Dear team,');
      expect(res.content.body).toBe('Hi.');
      expect(res.content.closing.signOff).toBe('Sincerely,');
    }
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

  it('keeps the user letterhead and closing when the AI rewrites the body', async () => {
    const c = content('Old draft');
    c.closing.signOff = 'Cheers,';
    c.letterhead.lines = [{ id: 'x', text: 'Custom head', style: 'name' }];
    const res = await generateCoverLetterAction({ resumeId: 'r1', content: c });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.content.closing.signOff).toBe('Cheers,');
      expect(res.content.letterhead.lines[0].text).toBe('Custom head');
      expect(res.content.body).toBe('Hi.');
    }
  });

  it('passes the note and draft (greeting + body) through for a revision', async () => {
    await generateCoverLetterAction({
      resumeId: 'r1',
      instructions: 'Shorter',
      content: content('Old draft')
    });
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: 'Shorter',
        currentBody: 'Dear Acme Hiring Team,\n\nOld draft'
      })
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
