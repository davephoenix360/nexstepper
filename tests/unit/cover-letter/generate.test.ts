/**
 * The generator must never save a fragment as a letter.
 * Founder report 2026-12-12: a model hit its output cap and the app
 * saved a 304-character "letter" that stopped mid-sentence.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mockGenerateText = vi.fn();
vi.mock('ai', async (orig) => ({
  ...(await orig<typeof import('ai')>()),
  generateText: (...a: unknown[]) => mockGenerateText(...a)
}));

import {
  MIN_LETTER_WORDS,
  generateCoverLetter,
  rejectIncompleteLetter
} from '@/lib/cover-letter/generate';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ') + '.';

describe('rejectIncompleteLetter', () => {
  it('rejects output cut off by the token cap', () => {
    expect(rejectIncompleteLetter({ text: words(300), finishReason: 'length' })).toMatch(/cap/);
  });

  it('rejects a fragment far shorter than a letter', () => {
    const fragment =
      'Dear Float Hiring Team,\n\nThe Software Developer role matches the work I have done. As an intern, I shipped features on a large-scale WordPress';
    expect(rejectIncompleteLetter({ text: fragment, finishReason: 'stop' })).toMatch(/words/);
  });

  it('accepts a full letter, and a short one when the threshold is lowered for a revision', () => {
    expect(rejectIncompleteLetter({ text: words(MIN_LETTER_WORDS + 5), finishReason: 'stop' })).toBeNull();
    expect(rejectIncompleteLetter({ text: words(60), finishReason: 'stop' }, 40)).toBeNull();
  });
});

describe('generateCoverLetter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AI_GATEWAY_API_KEY = 'test';
  });

  it('skips a truncated reply and uses the next model in the chain', async () => {
    mockGenerateText
      .mockResolvedValueOnce({ text: 'Dear team,\n\nI shipped features on a large-scale', finishReason: 'length', usage: {} })
      .mockResolvedValueOnce({ text: `Dear team,\n\n${words(250)}`, finishReason: 'stop', usage: {} });
    const res = await generateCoverLetter({
      resume: gallerySampleResumeData,
      jobDescription: 'A real job description for an engineer.'
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.body.split(/\s+/).length).toBeGreaterThan(200);
    expect(mockGenerateText).toHaveBeenCalledTimes(2);
  });
});
