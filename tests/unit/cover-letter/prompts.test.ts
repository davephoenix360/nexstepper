import { describe, expect, it } from 'vitest';

import {
  COVER_LETTER_SYSTEM_PROMPT,
  buildCoverLetterUserPrompt
} from '@/lib/cover-letter/prompts';

/**
 * The honesty rules are the product: a letter that invents a metric
 * is worse than no letter. Pin that they are in the prompt.
 */
describe('COVER_LETTER_SYSTEM_PROMPT', () => {
  it('forbids inventing facts', () => {
    expect(COVER_LETTER_SYSTEM_PROMPT).toMatch(/Use ONLY facts stated in the resume/);
    expect(COVER_LETTER_SYSTEM_PROMPT).toMatch(/Never invent a metric/);
  });

  it('asks for plain text without Markdown', () => {
    expect(COVER_LETTER_SYSTEM_PROMPT).toMatch(/Plain text only/);
  });
});

describe('buildCoverLetterUserPrompt', () => {
  const base = {
    resumeText: 'ALEX MORGAN\nEXPERIENCE\n- Led migration',
    jobDescription: 'We need a senior engineer.'
  };

  it('wraps the resume and JD and asks for a fresh letter by default', () => {
    const prompt = buildCoverLetterUserPrompt({
      ...base,
      jobTitle: 'Senior Engineer',
      company: 'Acme',
      candidateName: 'Alex Morgan'
    });
    expect(prompt).toContain('<resume>\nALEX MORGAN');
    expect(prompt).toContain('<job_description>\nWe need a senior engineer.');
    expect(prompt).toContain('Role: Senior Engineer');
    expect(prompt).toContain('Company: Acme');
    expect(prompt).toContain('Candidate name: Alex Morgan');
    expect(prompt).not.toContain('<current_letter>');
    expect(prompt.trim().endsWith('Write the cover letter.')).toBe(true);
  });

  it('revises the current draft when given a note and a draft', () => {
    const prompt = buildCoverLetterUserPrompt({
      ...base,
      instructions: 'Make it shorter',
      currentBody: 'Dear team,\n\nOld draft.'
    });
    expect(prompt).toContain('<current_letter>\nDear team,');
    expect(prompt).toContain('<user_note>\nMake it shorter');
    expect(prompt).toMatch(/Revise the current letter/);
  });

  it('writes a fresh letter with the note when there is no draft', () => {
    const prompt = buildCoverLetterUserPrompt({
      ...base,
      instructions: 'Mention relocation',
      currentBody: '   '
    });
    expect(prompt).not.toContain('<current_letter>');
    expect(prompt).toContain('<user_note>\nMention relocation');
  });

  it('omits empty role and company lines', () => {
    const prompt = buildCoverLetterUserPrompt({ ...base, jobTitle: ' ', company: '' });
    expect(prompt).not.toContain('Role:');
    expect(prompt).not.toContain('Company:');
  });
});
