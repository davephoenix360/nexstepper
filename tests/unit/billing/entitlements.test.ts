/**
 * Pro packaging entitlements. Plan: docs/plans/pro-packaging.md
 */
import { describe, expect, it } from 'vitest';

import {
  canGenerateCoverLetter,
  coverLetterUpgradeMessage,
  entitlementsFor
} from '@/lib/billing/entitlements';

describe('entitlementsFor', () => {
  it('gives Pro unlimited cover letters, Word export and interview prep', () => {
    expect(entitlementsFor('pro')).toEqual({
      aiCoverLetters: Infinity,
      wordExport: true,
      interviewPrep: true
    });
  });

  it('gives Free one AI cover letter and no Word export', () => {
    expect(entitlementsFor('free')).toEqual({
      aiCoverLetters: 1,
      wordExport: false,
      interviewPrep: false
    });
  });
});

describe('canGenerateCoverLetter', () => {
  it('lets Free write a first AI letter', () => {
    expect(
      canGenerateCoverLetter({ plan: 'free', aiLettersUsed: 0, thisLetterGenerated: false })
    ).toBe(true);
  });

  it('lets Free keep revising the letter it already generated', () => {
    expect(
      canGenerateCoverLetter({ plan: 'free', aiLettersUsed: 1, thisLetterGenerated: true })
    ).toBe(true);
  });

  it('blocks Free from a second variant', () => {
    expect(
      canGenerateCoverLetter({ plan: 'free', aiLettersUsed: 1, thisLetterGenerated: false })
    ).toBe(false);
  });

  it('never blocks Pro', () => {
    expect(
      canGenerateCoverLetter({ plan: 'pro', aiLettersUsed: 500, thisLetterGenerated: false })
    ).toBe(true);
  });
});

describe('coverLetterUpgradeMessage', () => {
  it('names the Free allowance and the hand-written fallback', () => {
    const msg = coverLetterUpgradeMessage('free');
    expect(msg).toContain('1 AI-written cover letter.');
    expect(msg).toContain('by hand');
  });
});
