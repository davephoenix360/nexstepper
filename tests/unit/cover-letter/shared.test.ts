import { describe, expect, it } from 'vitest';

import {
  COVER_LETTER_COOLDOWN_MS,
  COVER_LETTER_MAX_CHARS,
  cleanCoverLetterOutput,
  cooldownSecondsLeft,
  generateCoverLetterSchema,
  saveCoverLetterSchema,
  splitCoverLetterParagraphs
} from '@/lib/cover-letter/shared';

/**
 * Pure helpers for cover letters. Plan: docs/plans/cover-letters.md
 */

describe('splitCoverLetterParagraphs', () => {
  it('splits on blank lines and keeps single newlines inside a paragraph', () => {
    const body = 'Dear Hiring Manager,\n\nFirst para.\n\nSincerely,\nAlex Morgan';
    expect(splitCoverLetterParagraphs(body)).toEqual([
      'Dear Hiring Manager,',
      'First para.',
      'Sincerely,\nAlex Morgan'
    ]);
  });

  it('treats whitespace-only lines and CRLF as paragraph breaks', () => {
    expect(splitCoverLetterParagraphs('One\r\n  \r\nTwo\n\n\n\nThree')).toEqual([
      'One',
      'Two',
      'Three'
    ]);
  });

  it('returns no paragraphs for an empty body', () => {
    expect(splitCoverLetterParagraphs('   \n\n ')).toEqual([]);
  });
});

describe('cleanCoverLetterOutput', () => {
  it('returns null for empty output', () => {
    expect(cleanCoverLetterOutput('   ')).toBeNull();
  });

  it('strips a wrapping code fence', () => {
    expect(cleanCoverLetterOutput('```text\nDear team,\n\nHello.\n```')).toBe(
      'Dear team,\n\nHello.'
    );
  });

  it('strips a chatty preamble line', () => {
    expect(
      cleanCoverLetterOutput("Here's your cover letter:\n\nDear team,\n\nHello.")
    ).toBe('Dear team,\n\nHello.');
  });

  it('keeps a first line that is the greeting', () => {
    expect(cleanCoverLetterOutput('Dear Hiring Manager,\n\nHello.')).toBe(
      'Dear Hiring Manager,\n\nHello.'
    );
  });

  it('removes Markdown emphasis and headings so nothing prints as asterisks', () => {
    expect(
      cleanCoverLetterOutput('# Letter\n\nI led **three** launches and *shipped* fast.')
    ).toBe('Letter\n\nI led three launches and shipped fast.');
  });

  it('collapses runs of blank lines', () => {
    expect(cleanCoverLetterOutput('A\n\n\n\nB')).toBe('A\n\nB');
  });

  it('caps the length', () => {
    const out = cleanCoverLetterOutput('x'.repeat(COVER_LETTER_MAX_CHARS + 500));
    expect(out?.length).toBe(COVER_LETTER_MAX_CHARS);
  });
});

describe('cooldownSecondsLeft', () => {
  const now = new Date('2026-12-12T10:00:00.000Z');

  it('is 0 when the letter was never generated', () => {
    expect(cooldownSecondsLeft(null, now)).toBe(0);
  });

  it('counts down inside the window', () => {
    const at = new Date(now.getTime() - 3_000);
    expect(cooldownSecondsLeft(at, now)).toBe(
      Math.ceil((COVER_LETTER_COOLDOWN_MS - 3_000) / 1000)
    );
  });

  it('is 0 once the window has passed', () => {
    const at = new Date(now.getTime() - COVER_LETTER_COOLDOWN_MS);
    expect(cooldownSecondsLeft(at, now)).toBe(0);
  });

  it('ignores a timestamp in the future (clock skew) rather than locking the user out', () => {
    expect(cooldownSecondsLeft(new Date(now.getTime() + 60_000), now)).toBe(0);
  });
});

describe('input schemas', () => {
  it('requires a resume id and caps the date label', () => {
    expect(saveCoverLetterSchema.safeParse({ content: {} }).success).toBe(false);
    expect(
      saveCoverLetterSchema.safeParse({ resumeId: 'r1', content: {}, todayLabel: 'x'.repeat(61) })
        .success
    ).toBe(false);
  });

  it('defaults instructions and the date label to empty strings', () => {
    const parsed = generateCoverLetterSchema.parse({ resumeId: 'r1' });
    expect(parsed.instructions).toBe('');
    expect(parsed.todayLabel).toBe('');
  });

  it('rejects an over-long note', () => {
    expect(
      generateCoverLetterSchema.safeParse({ resumeId: 'r1', instructions: 'x'.repeat(501) })
        .success
    ).toBe(false);
  });
});
